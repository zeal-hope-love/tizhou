import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
} from 'lucide-react'
import type {
  AnswerRecord,
  AppSettings,
  Bank,
  Folder,
  PracticeConfig,
  PracticeProgress,
  PracticeRecord,
  PracticeRecordDraft,
  PracticeSessionState,
  QuestionDraft,
  RecordFilter,
  View,
} from './types'
import {
  loadBanks,
  loadFolders,
  loadHistory,
  loadProgress,
  loadRecords,
  loadSettings,
  saveBanks,
  saveFolders,
  saveHistory,
  saveProgress,
  saveRecords,
  saveSettings,
} from './storage'
import { applyResultsToBank, uid } from './lib/utils'
import { mergeBackup, parseBackup } from './lib/backup'
import { BanksPage } from './pages/BanksPage'
import { BankDetailPage } from './pages/BankDetailPage'
import { BankRecordsPage } from './pages/BankRecordsPage'
import { BankQuestionsPage } from './pages/BankQuestionsPage'
import { FolderDetailPage } from './pages/FolderDetailPage'
import { ImportPage } from './pages/ImportPage'
import { PracticePage } from './pages/PracticePage'
import { ExamPage } from './pages/ExamPage'
import { RecordDetailPage } from './pages/RecordDetailPage'
import { SettingsPage } from './pages/SettingsPage'
import { SyncPage } from './pages/SyncPage'
import { SyncSessionProvider } from './components/SyncSessionProvider'
import { AboutPage } from './pages/AboutPage'
import { MePage } from './pages/MePage'
import { WelcomeIntro } from './components/WelcomeIntro'
import {
  agentBankSummary,
  agentHistoryView,
  agentProgressView,
  agentQuestionView,
  applyAgentImport,
  parseAgentImport,
  summariseImport,
  type ParsedAgentImport,
} from './lib/agent'
import { installAgentBridge } from './lib/agentBridge'
import { loadStudySeconds } from './lib/study'
import { useToast } from './components/Toast'
import appIcon from './assets/app-icon.png'

type ImportedQuestion = QuestionDraft & { aiGenerated?: boolean }
type Theme = 'light' | 'dark'
type ThemeMode = 'light' | 'dark' | 'system'

const THEME_KEY = 'tizhou.theme.v2'
const INTRO_KEY = 'tizhou.introSeen.v1'
const SIDEBAR_KEY = 'tizhou.sidebar.v1'

const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 340
const SIDEBAR_COLLAPSED = 76

interface SidebarState {
  width: number
  collapsed: boolean
}

function loadSidebar(): SidebarState {
  try {
    const raw = localStorage.getItem(SIDEBAR_KEY)
    if (!raw) return { width: 232, collapsed: false }
    const parsed = JSON.parse(raw) as Partial<SidebarState>
    const width =
      typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        ? Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, parsed.width))
        : 232
    return { width, collapsed: Boolean(parsed.collapsed) }
  } catch {
    return { width: 232, collapsed: false }
  }
}

function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved
  } catch {
    // ignore
  }
  return 'system'
}

function prefersDark(): boolean {
  try {
    return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  } catch {
    return false
  }
}

function shouldShowIntro(): boolean {
  try {
    return localStorage.getItem(INTRO_KEY) !== '1'
  } catch {
    return true
  }
}

// 系统返回键的“上一级”页面：按页面层级回退，而不是浏览器历史
function getParentView(view: View): View | null {
  switch (view.name) {
    case 'bank':
      return { name: 'banks' }
    case 'folder':
      return { name: 'banks' }
    case 'bankRecords':
    case 'bankQuestions':
    case 'practice':
      return { name: 'bank', bankId: view.bankId }
    case 'record':
      return view.from === 'bankRecords'
        ? { name: 'bankRecords', bankId: view.bankId }
        : { name: 'bank', bankId: view.bankId }
    case 'import':
      return view.bankId ? { name: 'bank', bankId: view.bankId } : null
    case 'settings':
    case 'about':
      return { name: 'me' }
    case 'sync':
      return { name: 'settings' }
    case 'banks':
    case 'me':
    default:
      return null
  }
}

export function App() {
  const toast = useToast()
  const [banks, setBanks] = useState<Bank[]>(loadBanks)
  const [folders, setFolders] = useState<Folder[]>(loadFolders)
  const [settings, setSettings] = useState<AppSettings>(loadSettings)
  const [progress, setProgress] = useState<Record<string, PracticeProgress>>(loadProgress)
  const [answerHistory, setAnswerHistory] = useState<AnswerRecord[]>(loadHistory)
  const [practiceRecords, setPracticeRecords] = useState<PracticeRecord[]>(loadRecords)
  const [view, setView] = useState<View>({ name: 'banks' })
  const [theme, setTheme] = useState<ThemeMode>(loadTheme)
  const [systemDark, setSystemDark] = useState<boolean>(prefersDark)
  const resolvedTheme: Theme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
  const [introOpen, setIntroOpen] = useState<boolean>(shouldShowIntro)
  const [sidebar, setSidebar] = useState<SidebarState>(loadSidebar)
  const [resizing, setResizing] = useState(false)
  // 二级页面默认收起侧栏/隐藏底部导航，允许临时展开
  const [secondaryExpanded, setSecondaryExpanded] = useState(false)
  const historyReady = useRef(false)
  const skipHistoryPush = useRef(false)
  const banksRef = useRef<Bank[]>(banks)
  const foldersRef = useRef<Folder[]>(folders)
  const progressRef = useRef(progress)
  const viewRef = useRef(view)
  const answerHistoryRef = useRef<AnswerRecord[]>(answerHistory)

  const secondaryView =
    view.name === 'bank' ||
    view.name === 'folder' ||
    view.name === 'bankRecords' ||
    view.name === 'bankQuestions' ||
    view.name === 'practice' ||
    view.name === 'record' ||
    view.name === 'sync' ||
    view.name === 'settings' ||
    view.name === 'about' ||
    (view.name === 'import' && Boolean(view.bankId))

  // 把页面切换写入浏览器历史，让浏览器/系统返回键可以回到上一页
  useEffect(() => {
    if (skipHistoryPush.current) {
      skipHistoryPush.current = false
      return
    }
    const state = { tizhouView: view }
    if (!historyReady.current) {
      history.replaceState(state, '')
      historyReady.current = true
      return
    }
    history.pushState(state, '')
  }, [view])

  // 进入/离开二级页面时重置临时展开状态
  useEffect(() => {
    setSecondaryExpanded(false)
  }, [view])

  // 切换页面时回到顶部，避免从上一页的滚动位置进入新页面
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [view])

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const next = (event.state as { tizhouView?: View } | null)?.tizhouView
      skipHistoryPush.current = true
      setView(next ?? { name: 'banks' })
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  // 鸿蒙原生壳的系统返回键：把“当前页面是否有上一级”同步给原生，
  // 原生据此决定按页面层级回退还是走双击退出（不依赖 runJavaScript 的返回值）
  useEffect(() => {
    try {
      window.tizhouHarmony?.setBackAvailable?.(getParentView(view) ? '1' : '0')
    } catch {
      // 旧版鸿蒙壳无此桥接方法时忽略
    }
  }, [view])

  // 鸿蒙原生壳的系统返回键：调用 window.__tizhouBack() 按页面层级回退
  useEffect(() => {
    const backHost = window as Window & { __tizhouBack?: () => boolean }
    const handleNativeBack = (): boolean => {
      const parent = getParentView(viewRef.current)
      if (!parent) return false
      setView(parent)
      return true
    }
    backHost.__tizhouBack = handleNativeBack
    return () => {
      if (backHost.__tizhouBack === handleNativeBack) backHost.__tizhouBack = undefined
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, JSON.stringify(sidebar))
    } catch {
      // ignore
    }
  }, [sidebar])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sidebar.width
    setResizing(true)

    const handleMove = (moveEvent: PointerEvent) => {
      const next = Math.min(
        SIDEBAR_MAX,
        Math.max(SIDEBAR_MIN, startWidth + moveEvent.clientX - startX),
      )
      setSidebar((prev) => (prev.width === next ? prev : { ...prev, width: next }))
    }
    const handleUp = () => {
      setResizing(false)
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
  }

  const toggleSidebar = () => {
    if (secondaryView) {
      setSecondaryExpanded((prev) => !prev)
      return
    }
    setSidebar((prev) => ({ ...prev, collapsed: !prev.collapsed }))
  }

  const closeIntro = () => {
    setIntroOpen(false)
    try {
      localStorage.setItem(INTRO_KEY, '1')
    } catch {
      // ignore
    }
  }

  // 跟随系统时监听系统深浅色变化
  useEffect(() => {
    let media: MediaQueryList | null = null
    try {
      media = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null
    } catch {
      media = null
    }
    if (!media) return
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener?.('change', onChange)
    return () => media.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // ignore
    }
  }, [theme, resolvedTheme])

  // 专注模式：把开关状态写到根元素，交给样式表统一降饱和
  useEffect(() => {
    const root = document.documentElement
    if (settings.focusMode) root.dataset.focus = '1'
    else delete root.dataset.focus
  }, [settings.focusMode])

  useEffect(() => {
    const desktop = window.tizhouDesktop
    if (desktop) {
      document.documentElement.dataset.desktop = '1'
      desktop.setTitlebarTheme(resolvedTheme)
    }
    // 鸿蒙 WebView 内容会延伸到状态栏下方，用顶部渐变保证状态栏文字可读
    if (window.tizhouHarmony) {
      document.documentElement.dataset.harmony = '1'
    }
    const syncHarmonyTheme = () => window.tizhouHarmony?.setTheme(resolvedTheme)
    syncHarmonyTheme()
    // 鸿蒙 Web 注入的原生对象可能晚于页面脚本就绪，补同步一次
    const timer = window.setTimeout(syncHarmonyTheme, 800)
    return () => window.clearTimeout(timer)
  }, [resolvedTheme])

  useEffect(() => {
    saveBanks(banks)
    banksRef.current = banks
  }, [banks])

  useEffect(() => {
    answerHistoryRef.current = answerHistory
    saveHistory(answerHistory)
  }, [answerHistory])

  useEffect(() => {
    saveRecords(practiceRecords)
  }, [practiceRecords])

  // 桌面端按设置启停本地 Agent 接口；网页与鸿蒙没有这个能力
  useEffect(() => {
    const desktop = window.tizhouDesktop
    if (!desktop?.agentConfigure) return
    void desktop
      .agentConfigure({ enabled: settings.agentEnabled !== false })
      .catch(() => {})
  }, [settings.agentEnabled])

  const collectAgentProgress = () => {
    const items = Object.values(progressRef.current).flatMap((record) => {
      const bank = banksRef.current.find((b) => b.id === record.bankId)
      return bank ? [agentProgressView(bank, record)] : []
    })
    items.sort((a, b) => b.updatedAt - a.updatedAt)
    return { total: items.length, progress: items, studySeconds: loadStudySeconds() }
  }

  const collectAgentHistory = (options: {
    limit: number
    offset: number
    bankId?: string
    questionId?: string
    wrongOnly?: boolean
  }) => {
    const safeLimit = Math.max(1, Math.min(2000, Number.isFinite(options.limit) ? options.limit : 200))
    const safeOffset = Math.max(0, Number.isFinite(options.offset) ? options.offset : 0)
    const filtered = answerHistoryRef.current
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .filter(
        (record) =>
          (!options.bankId || record.bankId === options.bankId) &&
          (!options.questionId || record.questionId === options.questionId) &&
          (!options.wrongOnly || !record.correct),
      )
    const records = filtered.slice(safeOffset, safeOffset + safeLimit).map((record) => {
      const bank = banksRef.current.find((b) => b.id === record.bankId)
      return agentHistoryView(record, bank)
    })
    return {
      total: filtered.length,
      offset: safeOffset,
      limit: safeLimit,
      records,
      studySeconds: loadStudySeconds(),
    }
  }

  useEffect(() => {
    const dispose = installAgentBridge({
      listBanks: () => ({
        banks: banksRef.current.map((bank) => ({
          id: bank.id,
          name: bank.name,
          questionCount: bank.questions.length,
          createdAt: bank.createdAt,
          updatedAt: bank.updatedAt,
          folderId: bank.folderId,
          ...agentBankSummary(bank),
        })),
        total: banksRef.current.length,
      }),
      listFolders: () => ({
        folders: foldersRef.current.map((folder) => ({
          id: folder.id,
          name: folder.name,
          createdAt: folder.createdAt,
          bankCount: banksRef.current.filter((bank) => bank.folderId === folder.id).length,
        })),
        total: foldersRef.current.length,
        uncategorized: banksRef.current.filter((bank) => !bank.folderId).length,
      }),
      createFolder: (name) => {
        const trimmed = name.trim()
        if (!trimmed) throw new Error('文件夹名称不能为空')
        if (foldersRef.current.some((folder) => folder.name === trimmed)) {
          throw new Error(`已存在同名文件夹：${trimmed}`)
        }
        const folder: Folder = { id: uid(), name: trimmed, createdAt: Date.now() }
        const next = [...foldersRef.current, folder]
        foldersRef.current = next
        setFolders(next)
        return { folder, total: next.length }
      },
      renameFolder: (id, name) => {
        const trimmed = name.trim()
        if (!trimmed) throw new Error('文件夹名称不能为空')
        const current = foldersRef.current.find((folder) => folder.id === id)
        if (!current) throw new Error(`没有找到文件夹：${id}`)
        const next = foldersRef.current.map((folder) =>
          folder.id === id ? { ...folder, name: trimmed } : folder,
        )
        foldersRef.current = next
        setFolders(next)
        return { folder: { ...current, name: trimmed } }
      },
      deleteFolder: (id) => {
        const current = foldersRef.current.find((folder) => folder.id === id)
        if (!current) throw new Error(`没有找到文件夹：${id}`)
        const nextFolders = foldersRef.current.filter((folder) => folder.id !== id)
        foldersRef.current = nextFolders
        setFolders(nextFolders)
        setBanks((prev) => {
          const next = prev.map((bank) =>
            bank.folderId === id ? { ...bank, folderId: undefined, updatedAt: Date.now() } : bank,
          )
          banksRef.current = next
          return next
        })
        return { deleted: true, id, name: current.name }
      },
      moveBankToFolder: (bankId, folderId) => {
        const bank = banksRef.current.find((item) => item.id === bankId)
        if (!bank) throw new Error(`没有找到题库：${bankId}`)
        if (folderId && !foldersRef.current.some((folder) => folder.id === folderId)) {
          throw new Error(`没有找到文件夹：${folderId}`)
        }
        setBanks((prev) => {
          const next = prev.map((item) =>
            item.id === bankId
              ? { ...item, folderId: folderId ?? undefined, updatedAt: Date.now() }
              : item,
          )
          banksRef.current = next
          return next
        })
        return { bankId, bankName: bank.name, folderId: folderId ?? null }
      },
      listQuestions: (bankId, { limit, offset }) => {
        const bank = banksRef.current.find((b) => b.id === bankId)
        if (!bank) throw new Error(`没有找到题库：${bankId}`)
        const start = Math.max(0, offset)
        return {
          bankId: bank.id,
          bankName: bank.name,
          total: bank.questions.length,
          offset: start,
          limit,
          questions: bank.questions.slice(start, start + limit).map(agentQuestionView),
        }
      },
      getCurrent: () => {
        const currentView = viewRef.current
        if (currentView.name !== 'practice') {
          const bank =
            currentView.name === 'bank' || currentView.name === 'import'
              ? banksRef.current.find((b) => b.id === currentView.bankId)
              : undefined
          return {
            active: false,
            view: currentView.name,
            ...(bank ? { bankId: bank.id, bankName: bank.name } : {}),
          }
        }
        const bank = banksRef.current.find((b) => b.id === currentView.bankId)
        if (!bank) return { active: false, view: currentView.name }
        const saved = progressRef.current[bank.id]
        if (saved) {
          return { active: true, view: 'practice', ...agentProgressView(bank, saved) }
        }
        // 进入练习页的第一帧 progress 还没写入，先用 view.resume 兜底
        const resume = currentView.resume
        const fallback: PracticeProgress = {
          bankId: bank.id,
          mode: currentView.config.mode,
          config: currentView.config,
          queueIds: resume?.queueIds ?? [],
          index: resume?.index ?? 0,
          updatedAt: Date.now(),
          ...(resume?.answers ? { answers: resume.answers } : {}),
          ...(resume?.remainingSeconds !== undefined
            ? { remainingSeconds: resume.remainingSeconds }
            : {}),
          ...(resume?.practice ? { practice: resume.practice } : {}),
        }
        return { active: true, view: 'practice', ...agentProgressView(bank, fallback) }
      },
      listProgress: collectAgentProgress,
      listHistory: collectAgentHistory,
      listRecords: (options) => ({
        ...collectAgentHistory(options),
        progress: collectAgentProgress().progress,
      }),
      importQuestions: (payload) => applyAgentPayload(parseAgentImport(payload), false),
      deleteBank: (bankId) => {
        const bank = banksRef.current.find((b) => b.id === bankId)
        if (!bank) throw new Error(`没有找到题库：${bankId}`)
        const next = banksRef.current.filter((b) => b.id !== bankId)
        banksRef.current = next
        setBanks(next)
        saveBanks(next)
        clearProgress(bankId)
        setPracticeRecords((prev) => prev.filter((r) => r.bankId !== bankId))
        return { deleted: true, bankId, bankName: bank.name, remaining: next.length }
      },
    })
    return dispose
  }, [])

  useEffect(() => {
    foldersRef.current = folders
    saveFolders(folders)
  }, [folders])

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    progressRef.current = progress
    saveProgress(progress)
  }, [progress])

  useEffect(() => {
    viewRef.current = view
  }, [view])

  const recordProgress = (
    bankId: string,
    config: PracticeConfig,
    mode: 'answer' | 'recite' | 'exam',
    queueIds: string[],
    index: number,
    extra?: {
      answers?: Record<string, string>
      remainingSeconds?: number
      practice?: PracticeSessionState
    },
  ) => {
    setProgress((prev) => ({
      ...prev,
      [bankId]: {
        bankId,
        mode,
        config: { ...config, mode },
        queueIds,
        index,
        updatedAt: Date.now(),
        ...(extra?.answers ? { answers: extra.answers } : {}),
        ...(extra?.remainingSeconds !== undefined
          ? { remainingSeconds: extra.remainingSeconds }
          : {}),
        ...(extra?.practice ? { practice: extra.practice } : {}),
      },
    }))
  }

  const clearProgress = (bankId: string) => {
    setProgress((prev) => {
      const next = { ...prev }
      delete next[bankId]
      return next
    })
  }

  /** 每完成一轮答题 / 背题 / 模拟考试保存一条记录，同一题库最多保留 60 条 */
  const savePracticeRecord = (
    bankId: string,
    draft: PracticeRecordDraft,
    recordId?: string,
  ): string => {
    if (recordId) {
      setPracticeRecords((prev) =>
        prev.map((r) => (r.id === recordId ? { ...draft, id: recordId, bankId } : r)),
      )
      return recordId
    }
    const record: PracticeRecord = { ...draft, id: uid(), bankId }
    setPracticeRecords((prev) => {
      const next = [record, ...prev]
      const forBank = next.filter((r) => r.bankId === bankId)
      if (forBank.length <= 60) return next
      const drop = new Set(forBank.slice(60).map((r) => r.id))
      return next.filter((r) => !drop.has(r.id))
    })
    return record.id
  }

  const deletePracticeRecord = (recordId: string) => {
    setPracticeRecords((prev) => prev.filter((r) => r.id !== recordId))
  }

  const deleteBankRecords = (bankId: string) => {
    setPracticeRecords((prev) => prev.filter((r) => r.bankId !== bankId))
  }

  const openRecord = (
    bankId: string,
    recordId: string,
    filter?: RecordFilter,
    from?: 'bankRecords',
  ) => {
    setView({
      name: 'record',
      bankId,
      recordId,
      ...(filter ? { filter } : {}),
      ...(from ? { from } : {}),
    })
  }

  const resumePractice = (bank: Bank) => {
    const saved = progress[bank.id]
    if (!saved) return
    const ids = new Set(bank.questions.map((q) => q.id))
    const queueIds = saved.queueIds.filter((id) => ids.has(id))
    if (!queueIds.length) {
      clearProgress(bank.id)
      toast('上次练习的题目已不存在，已清除进度', 'info')
      return
    }
    const index = Math.min(Math.max(0, saved.index), queueIds.length - 1)
    setView({
      name: 'practice',
      bankId: bank.id,
      config: { ...saved.config, mode: saved.mode },
      resume: {
        queueIds,
        index,
        ...(saved.mode === 'exam' && saved.answers
          ? { answers: saved.answers }
          : {}),
        ...(saved.mode === 'exam' && saved.remainingSeconds !== undefined
          ? { remainingSeconds: saved.remainingSeconds }
          : {}),
        ...(saved.practice ? { practice: saved.practice } : {}),
      },
    })
  }

  const applyMergedData = (result: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
    history: AnswerRecord[]
    records?: PracticeRecord[]
  }) => {
    setBanks(result.banks)
    setFolders(result.folders)
    setProgress(result.progress)
    setAnswerHistory(result.history)
    if (result.records) setPracticeRecords(result.records)
  }

  // 导入页拖入备份 JSON：按 ID 合并题库、文件夹与答题记录
  const restoreBackupText = (text: string) => {
    const backup = parseBackup(text)
    const merged = mergeBackup(
      banks,
      folders,
      progress,
      answerHistory,
      backup,
      {},
      practiceRecords,
    )
    setBanks(merged.banks)
    setFolders(merged.folders)
    setProgress(merged.progress)
    setAnswerHistory(merged.history)
    setPracticeRecords(merged.records)
    const {
      addedBanks,
      mergedBanks,
      addedQuestions,
      progressUpdated,
      historyAdded,
      recordsAdded,
    } = merged.summary
    toast(
      `备份已恢复：新增 ${addedBanks} 个题库，合并 ${mergedBanks} 个，新增 ${addedQuestions} 题${
        progressUpdated ? `，更新 ${progressUpdated} 条进度` : ''
      }${historyAdded ? `，导入 ${historyAdded} 条答题记录` : ''}${
        recordsAdded ? `，导入 ${recordsAdded} 条练习记录` : ''
      }`,
      'ok',
    )
    setView({ name: 'banks' })
    return merged.summary
  }

  // Agent（本地接口或 JSON 文件）写入题库：合并后立即落盘
  const applyAgentPayload = (parsed: ParsedAgentImport, navigate = true, folderId?: string) => {
    const { banks: next, summary } = applyAgentImport(banksRef.current, parsed)
    if (folderId) {
      const targets = new Set(summary.banks.map((item) => item.bankId))
      for (let index = 0; index < next.length; index += 1) {
        if (targets.has(next[index].id)) next[index] = { ...next[index], folderId, updatedAt: Date.now() }
      }
    }
    banksRef.current = next
    setBanks(next)
    saveBanks(next)
    const changed = summary.added + summary.updated + (summary.createdBank ? 1 : 0)
    toast(summariseImport(summary), changed ? 'ok' : 'info')
    // 接口写入时不打断正在进行的练习，只提示结果
    if (navigate && summary.bankId) setView({ name: 'bank', bankId: summary.bankId })
    return summary
  }

  const updateBank = (next: Bank) => {
    setBanks((prev) => prev.map((b) => (b.id === next.id ? next : b)))
  }

  const applyResults = (
    bankId: string,
    results: { id: string; correct: boolean; userAnswer?: string }[],
    mode: AnswerRecord['mode'],
  ) => {
    setBanks((prev) =>
      prev.map((b) => (b.id === bankId ? applyResultsToBank(b, results) : b)),
    )
    const createdAt = Date.now()
    setAnswerHistory((prev) => [
      ...prev,
      ...results.map((r) => ({
        id: uid(),
        bankId,
        questionId: r.id,
        mode,
        userAnswer: r.userAnswer ?? '',
        correct: r.correct,
        createdAt,
      })),
    ])
  }

  const buildQuestions = (questions: ImportedQuestion[]) =>
    questions.map((q) => ({
      type: q.type,
      stem: q.stem,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation,
      tip: q.tip ?? '',
      id: uid(),
      aiGenerated: Boolean(q.aiGenerated),
      seenCount: 0,
      correctCount: 0,
      wrong: false,
    }))

  const createBank = (
    name: string,
    questions: ImportedQuestion[],
    folderId?: string,
  ) => {
    const now = Date.now()
    const bank: Bank = {
      id: uid(),
      name,
      createdAt: now,
      updatedAt: now,
      folderId,
      questions: buildQuestions(questions),
    }
    setBanks((prev) => [...prev, bank])
    setView({ name: 'bank', bankId: bank.id })
    toast(`已创建题库「${name}」，共 ${bank.questions.length} 题`, 'ok')
  }

  const createBanks = (
    items: { name: string; questions: ImportedQuestion[] }[],
    folderId?: string,
  ) => {
    if (!items.length) return
    const now = Date.now()
    const created: Bank[] = items.map((item) => ({
      id: uid(),
      name: item.name,
      createdAt: now,
      updatedAt: now,
      folderId,
      questions: buildQuestions(item.questions),
    }))
    setBanks((prev) => [...prev, ...created])
    setView({ name: 'banks' })
    const count = created.reduce((sum, bank) => sum + bank.questions.length, 0)
    toast(`已创建 ${created.length} 个题库，共 ${count} 题`, 'ok')
  }

  const createEmptyBank = (name: string, folderId?: string) => {
    createBank(name, [], folderId)
  }

  const createFolder = (name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    setFolders((prev) => [...prev, { id: uid(), name: trimmed, createdAt: Date.now() }])
    toast(`已创建文件夹「${trimmed}」`, 'ok')
  }

  const renameFolder = (id: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name: trimmed } : f)))
    toast('文件夹已重命名', 'ok')
  }

  const deleteFolder = (id: string) => {
    setFolders((prev) => prev.filter((f) => f.id !== id))
    setBanks((prev) =>
      prev.map((b) => (b.folderId === id ? { ...b, folderId: undefined } : b)),
    )
    toast('文件夹已删除，题库已移到未分类', 'ok')
  }

  const moveBank = (bankId: string, folderId: string | null) => {
    setBanks((prev) =>
      prev.map((b) =>
        b.id === bankId
          ? { ...b, folderId: folderId ?? undefined, updatedAt: Date.now() }
          : b,
      ),
    )
  }

  const renameBank = (id: string, name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    setBanks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, name: trimmed, updatedAt: Date.now() } : b)),
    )
    toast('题库已重命名', 'ok')
  }

  const appendToBank = (bankId: string, questions: ImportedQuestion[]) => {
    setBanks((prev) =>
      prev.map((b) =>
        b.id === bankId
          ? {
              ...b,
              updatedAt: Date.now(),
              questions: [...b.questions, ...buildQuestions(questions)],
            }
          : b,
      ),
    )
    setView({ name: 'bank', bankId })
    toast(`已导入 ${questions.length} 道题`, 'ok')
  }

  const deleteBank = (bankId: string) => {
    setBanks((prev) => prev.filter((b) => b.id !== bankId))
    clearProgress(bankId)
    deleteBankRecords(bankId)
    toast('题库已删除', 'ok')
  }

  const startPractice = (bankId: string, config: PracticeConfig) => {
    setView({ name: 'practice', bankId, config })
  }

  const activeBank =
    view.name === 'bank' ||
    view.name === 'bankRecords' ||
    view.name === 'bankQuestions' ||
    view.name === 'import' ||
    view.name === 'practice' ||
    view.name === 'record'
      ? banks.find((b) => b.id === view.bankId)
      : undefined

  useEffect(() => {
    if (
      (view.name === 'bank' ||
        view.name === 'practice' ||
        view.name === 'bankRecords' ||
        view.name === 'bankQuestions') &&
      !banks.some((b) => b.id === view.bankId)
    ) {
      setView({ name: 'banks' })
    }
  }, [banks, view])

  useEffect(() => {
    if (view.name === 'folder' && view.folderId && !folders.some((f) => f.id === view.folderId)) {
      setView({ name: 'banks' })
    }
  }, [folders, view])

  useEffect(() => {
    if (view.name === 'record' && !practiceRecords.some((r) => r.id === view.recordId)) {
      if (banks.some((b) => b.id === view.bankId)) {
        setView({ name: 'bank', bankId: view.bankId })
      } else {
        setView({ name: 'banks' })
      }
    }
  }, [banks, practiceRecords, view])

  let page: ReactNode = null

  if (view.name === 'banks') {
    page = (
      <BanksPage
        banks={banks}
        folders={folders}
        onOpenBank={(id) => setView({ name: 'bank', bankId: id })}
        onOpenFolder={(folderId) => setView({ name: 'folder', folderId })}
        onOpenImport={() => setView({ name: 'import' })}
        onNewBank={createEmptyBank}
        onNewFolder={createFolder}
        onMoveBank={moveBank}
        onRenameBank={renameBank}
        onDeleteBank={deleteBank}
      />
    )
  } else if (view.name === 'folder') {
    const activeFolder = view.folderId
      ? folders.find((f) => f.id === view.folderId) ?? null
      : null
    if (!view.folderId || activeFolder) {
      const folderBanks = view.folderId
        ? banks.filter((b) => b.folderId === view.folderId)
        : banks.filter((b) => !b.folderId || !folders.some((f) => f.id === b.folderId))
      page = (
        <FolderDetailPage
          folder={activeFolder}
          banks={folderBanks}
          folders={folders}
          onBack={() => setView({ name: 'banks' })}
          onOpenBank={(id) => setView({ name: 'bank', bankId: id })}
          onNewBank={(name) => createEmptyBank(name, view.folderId ?? undefined)}
          onRenameFolder={(name) => {
            if (view.folderId) renameFolder(view.folderId, name)
          }}
          onDeleteFolder={() => {
            if (!view.folderId) return
            deleteFolder(view.folderId)
            setView({ name: 'banks' })
          }}
          onMoveBank={moveBank}
          onRenameBank={renameBank}
          onDeleteBank={deleteBank}
        />
      )
    }
  } else if (view.name === 'bank' && activeBank) {
    page = (
      <BankDetailPage
        bank={activeBank}
        progress={progress[activeBank.id]}
        records={practiceRecords
          .filter((r) => r.bankId === activeBank.id)
          .sort((a, b) => b.finishedAt - a.finishedAt)}
        onOpenRecord={(record, filter) => openRecord(activeBank.id, record.id, filter)}
        onOpenRecords={() => setView({ name: 'bankRecords', bankId: activeBank.id })}
        onOpenQuestions={() => setView({ name: 'bankQuestions', bankId: activeBank.id })}
        onBack={() => setView({ name: 'banks' })}
        onStart={(config) => startPractice(activeBank.id, config)}
        onResume={() => resumePractice(activeBank)}
        onClearProgress={() => clearProgress(activeBank.id)}
        onUpdateBank={updateBank}
        onDeleteBank={() => deleteBank(activeBank.id)}
      />
    )
  } else if (view.name === 'bankRecords' && activeBank) {
    page = (
      <BankRecordsPage
        bank={activeBank}
        records={practiceRecords
          .filter((r) => r.bankId === activeBank.id)
          .sort((a, b) => b.finishedAt - a.finishedAt)}
        onOpenRecord={(record, filter) =>
          openRecord(activeBank.id, record.id, filter, 'bankRecords')
        }
        onBack={() => setView({ name: 'bank', bankId: activeBank.id })}
      />
    )
  } else if (view.name === 'bankQuestions' && activeBank) {
    page = (
      <BankQuestionsPage
        bank={activeBank}
        onBack={() => setView({ name: 'bank', bankId: activeBank.id })}
        onImportAppend={() => setView({ name: 'import', bankId: activeBank.id })}
        onUpdateBank={updateBank}
      />
    )
  } else if (view.name === 'import') {
    page = (
      <ImportPage
        bank={activeBank}
        folders={folders}
        onBack={() =>
          activeBank
            ? setView({ name: 'bank', bankId: activeBank.id })
            : setView({ name: 'banks' })
        }
        onSaveNew={createBank}
        onAppend={appendToBank}
        onSaveBatch={createBanks}
        onAgentImport={(payload, folderId) => applyAgentPayload(payload, false, folderId)}
        onRestoreBackup={restoreBackupText}
      />
    )
  } else if (view.name === 'practice' && activeBank) {
    if (view.config.mode === 'exam') {
      page = (
        <ExamPage
          bank={activeBank}
          config={view.config}
          settings={settings}
          swipeDistance={settings.swipeDistance}
          initial={view.resume}
          onExit={() => setView({ name: 'bank', bankId: activeBank.id })}
          onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
          onApplyResults={(results) => applyResults(activeBank.id, results, 'exam')}
          onRecord={(draft, recordId) => savePracticeRecord(activeBank.id, draft, recordId)}
          onViewRecord={(recordId, filter) =>
            openRecord(activeBank.id, recordId, filter)
          }
          onProgress={(queueIds, index, answers, remainingSeconds) =>
            recordProgress(activeBank.id, view.config, 'exam', queueIds, index, {
              answers,
              remainingSeconds,
            })
          }
          onFinish={() => clearProgress(activeBank.id)}
        />
      )
    } else {
      page = (
        <PracticePage
          bank={activeBank}
          instantJudge={settings.instantJudge !== false}
          autoNextOnCorrect={settings.autoNextOnCorrect === true}
          swipeDistance={settings.swipeDistance}
          hapticsEnabled={settings.hapticsEnabled !== false}
          focusMode={settings.focusMode === true}
          config={view.config}
          initial={view.resume}
          onExit={() => setView({ name: 'bank', bankId: activeBank.id })}
          onApplyResults={(results, mode) => applyResults(activeBank.id, results, mode)}
          onRecord={(draft, recordId) => savePracticeRecord(activeBank.id, draft, recordId)}
          onViewRecord={(recordId, filter) =>
            openRecord(activeBank.id, recordId, filter)
          }
          onProgress={(mode, queueIds, index, practice) =>
            recordProgress(activeBank.id, view.config, mode, queueIds, index, { practice })
          }
          onFinish={() => clearProgress(activeBank.id)}
          onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        />
      )
    }
  } else if (view.name === 'record' && activeBank) {
    const record = practiceRecords.find((r) => r.id === view.recordId)
    if (record) {
      page = (
        <RecordDetailPage
          bank={activeBank}
          record={record}
          initialFilter={view.filter}
          onBack={() => setView({ name: 'bank', bankId: activeBank.id })}
          onPracticeAgain={() =>
            startPractice(activeBank.id, { ...record.config, mode: record.mode })
          }
          onDelete={() => {
            deletePracticeRecord(record.id)
            setView({ name: 'bank', bankId: activeBank.id })
          }}
        />
      )
    }
  } else if (view.name === 'me') {
    page = (
      <MePage
        banks={banks}
        onOpenSettings={() => setView({ name: 'settings' })}
        onOpenAbout={() => setView({ name: 'about' })}
      />
    )
  } else if (view.name === 'settings') {
    page = (
      <SettingsPage
        settings={settings}
        banks={banks}
        folders={folders}
        progress={progress}
        history={answerHistory}
        records={practiceRecords}
        theme={theme}
        resolvedTheme={resolvedTheme}
        onSave={setSettings}
        onThemeChange={setTheme}
        onOpenSync={() => setView({ name: 'sync' })}
        onBack={() => setView({ name: 'me' })}
      />
    )
  } else if (view.name === 'sync') {
    page = (
      <SyncPage banks={banks} folders={folders} onBack={() => setView({ name: 'settings' })} />
    )
  } else if (view.name === 'about') {
    page = (
      <AboutPage
        onBack={() => setView({ name: 'me' })}
        onShowIntro={() => setIntroOpen(true)}
      />
    )
  }

  const banksActive =
    view.name === 'banks' ||
    view.name === 'folder' ||
    view.name === 'bank' ||
    view.name === 'bankRecords' ||
    view.name === 'bankQuestions' ||
    view.name === 'practice' ||
    view.name === 'record'
  const meActive =
    view.name === 'me' ||
    view.name === 'settings' ||
    view.name === 'sync' ||
    view.name === 'about'
  const activeTab = meActive ? 2 : view.name === 'import' ? 1 : 0

  const sidebarCollapsed = sidebar.collapsed || (secondaryView && !secondaryExpanded)
  const sidebarWidth = sidebarCollapsed ? SIDEBAR_COLLAPSED : sidebar.width
  const appStyle = { '--sidebar-w': `${sidebarWidth}px` } as CSSProperties

  return (
    <SyncSessionProvider
      enabled={settings.syncEnabled === true}
      onEnabledChange={(value) => setSettings((prev) => ({ ...prev, syncEnabled: value }))}
      banks={banks}
      folders={folders}
      progress={progress}
      history={answerHistory}
      records={practiceRecords}
      onApply={applyMergedData}
    >
      <div
        className={`app${resizing ? ' resizing' : ''}${secondaryView ? ' secondary' : ''}`}
        style={appStyle}
      >
        <div className="titlebar-drag" aria-hidden="true" />
        <div className="sidebar-topfill" aria-hidden="true" />
        <aside className={`sidebar${sidebarCollapsed ? ' collapsed' : ''}`}>
        <button
          className="brand"
          onClick={() => setView({ name: 'banks' })}
          title={sidebarCollapsed ? '题舟' : undefined}
        >
          <img className="brand-mark" src={appIcon} alt="" draggable={false} />
          <span className="brand-text">
            <strong>题舟</strong>
            <span className="brand-sub">本地优先题库复习助手</span>
          </span>
        </button>

        <nav className="nav">
          <span
            className="nav-indicator"
            style={{ transform: `translateX(${activeTab * 100}%)` }}
            aria-hidden="true"
          />
          <button
            className={`nav-item${banksActive ? ' active' : ''}`}
            onClick={() => setView({ name: 'banks' })}
            title={sidebarCollapsed ? '题库' : undefined}
          >
            <BookOpen size={18} />
            <span className="nav-text">题库</span>
          </button>
          <button
            className={`nav-item${view.name === 'import' ? ' active' : ''}`}
            onClick={() => setView({ name: 'import' })}
            title={sidebarCollapsed ? '导入' : undefined}
          >
            <ArrowDownToLine size={18} />
            <span className="nav-text">导入</span>
          </button>
          <button
            className={`nav-item${meActive ? ' active' : ''}`}
            onClick={() => setView({ name: 'me' })}
            title={sidebarCollapsed ? '我的' : undefined}
          >
            <UserRound size={18} />
            <span className="nav-text">我的</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <button
            className="sidebar-toggle"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
            <span className="nav-text">{sidebarCollapsed ? '展开' : '收起'}</span>
          </button>
          <div className="sidebar-foot">
            <span>TRAE AI 创造力大赛</span>
            <span>学习科研赛道</span>
          </div>
        </div>

        <div
          className="sidebar-resizer"
          onPointerDown={startResize}
          role="separator"
          aria-orientation="vertical"
          aria-label="调整侧栏宽度"
        />
      </aside>

      <main className="main">{page}</main>

      <div className="status-scrim" aria-hidden="true" />

      <WelcomeIntro open={introOpen} onClose={closeIntro} />
      </div>
    </SyncSessionProvider>
  )
}
