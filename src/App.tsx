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
  Info,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
} from 'lucide-react'
import type {
  AppSettings,
  Bank,
  Folder,
  PracticeConfig,
  PracticeProgress,
  QuestionDraft,
  View,
} from './types'
import {
  loadBanks,
  loadFolders,
  loadProgress,
  loadSettings,
  saveBanks,
  saveFolders,
  saveProgress,
  saveSettings,
} from './storage'
import { applyResultsToBank, uid } from './lib/utils'
import { mergeBackup, parseBackup } from './lib/backup'
import { BanksPage } from './pages/BanksPage'
import { BankDetailPage } from './pages/BankDetailPage'
import { ImportPage } from './pages/ImportPage'
import { PracticePage } from './pages/PracticePage'
import { ExamPage } from './pages/ExamPage'
import { SettingsPage } from './pages/SettingsPage'
import { SyncPage } from './pages/SyncPage'
import { SyncSessionProvider } from './components/SyncSessionProvider'
import { AboutPage } from './pages/AboutPage'
import { WelcomeIntro } from './components/WelcomeIntro'
import {
  agentQuestionView,
  applyAgentImport,
  parseAgentImport,
  summariseImport,
  type ParsedAgentImport,
} from './lib/agent'
import { installAgentBridge } from './lib/agentBridge'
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

export function App() {
  const toast = useToast()
  const [banks, setBanks] = useState<Bank[]>(loadBanks)
  const [folders, setFolders] = useState<Folder[]>(loadFolders)
  const [settings, setSettings] = useState<AppSettings>(loadSettings)
  const [progress, setProgress] = useState<Record<string, PracticeProgress>>(loadProgress)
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

  const secondaryView =
    view.name === 'bank' ||
    view.name === 'practice' ||
    view.name === 'sync' ||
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

  // 桌面端按设置启停本地 Agent 接口；网页与鸿蒙没有这个能力
  useEffect(() => {
    const desktop = window.tizhouDesktop
    if (!desktop?.agentConfigure) return
    void desktop
      .agentConfigure({ enabled: settings.agentEnabled !== false })
      .catch(() => {})
  }, [settings.agentEnabled])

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
        })),
        total: banksRef.current.length,
      }),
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
      importQuestions: (payload) => applyAgentPayload(parseAgentImport(payload), false),
    })
    return dispose
  }, [])

  useEffect(() => {
    saveFolders(folders)
  }, [folders])

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    saveProgress(progress)
  }, [progress])

  const recordProgress = (
    bankId: string,
    config: PracticeConfig,
    mode: 'answer' | 'recite' | 'exam',
    queueIds: string[],
    index: number,
    extra?: { answers?: Record<string, string>; remainingSeconds?: number },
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
      },
    })
  }

  const applyMergedData = (result: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
  }) => {
    setBanks(result.banks)
    setFolders(result.folders)
    setProgress(result.progress)
  }

  // 导入页拖入备份 JSON：按 ID 合并题库、文件夹与练习进度
  const restoreBackupText = (text: string) => {
    const backup = parseBackup(text)
    const merged = mergeBackup(banks, folders, progress, backup)
    setBanks(merged.banks)
    setFolders(merged.folders)
    setProgress(merged.progress)
    const { addedBanks, mergedBanks, addedQuestions, progressUpdated } = merged.summary
    toast(
      `备份已恢复：新增 ${addedBanks} 个题库，合并 ${mergedBanks} 个，新增 ${addedQuestions} 题${
        progressUpdated ? `，更新 ${progressUpdated} 条进度` : ''
      }`,
      'ok',
    )
    setView({ name: 'banks' })
    return merged.summary
  }

  // Agent（本地接口或 JSON 文件）写入题库：合并后立即落盘
  const applyAgentPayload = (parsed: ParsedAgentImport, navigate = true) => {
    const { banks: next, summary } = applyAgentImport(banksRef.current, parsed)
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

  const applyResults = (bankId: string, results: { id: string; correct: boolean }[]) => {
    setBanks((prev) =>
      prev.map((b) => (b.id === bankId ? applyResultsToBank(b, results) : b)),
    )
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
    setView({ name: 'banks' })
    toast('题库已删除', 'ok')
  }

  const startPractice = (bankId: string, config: PracticeConfig) => {
    setView({ name: 'practice', bankId, config })
  }

  const activeBank =
    view.name === 'bank' || view.name === 'import' || view.name === 'practice'
      ? banks.find((b) => b.id === view.bankId)
      : undefined

  useEffect(() => {
    if (
      (view.name === 'bank' || view.name === 'practice') &&
      !banks.some((b) => b.id === view.bankId)
    ) {
      setView({ name: 'banks' })
    }
  }, [banks, view])

  let page: ReactNode = null

  if (view.name === 'banks') {
    page = (
      <BanksPage
        banks={banks}
        folders={folders}
        onOpenBank={(id) => setView({ name: 'bank', bankId: id })}
        onOpenImport={() => setView({ name: 'import' })}
        onNewBank={createEmptyBank}
        onNewFolder={createFolder}
        onRenameFolder={renameFolder}
        onDeleteFolder={deleteFolder}
        onMoveBank={moveBank}
      />
    )
  } else if (view.name === 'bank' && activeBank) {
    page = (
      <BankDetailPage
        bank={activeBank}
        progress={progress[activeBank.id]}
        onBack={() => setView({ name: 'banks' })}
        onStart={(config) => startPractice(activeBank.id, config)}
        onResume={() => resumePractice(activeBank)}
        onClearProgress={() => clearProgress(activeBank.id)}
        onImportAppend={() => setView({ name: 'import', bankId: activeBank.id })}
        onUpdateBank={updateBank}
        onDeleteBank={() => deleteBank(activeBank.id)}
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
        onAgentImport={applyAgentPayload}
        onRestoreBackup={restoreBackupText}
      />
    )
  } else if (view.name === 'practice' && activeBank) {
    if (view.config.mode === 'exam') {
      page = (
        <ExamPage
          bank={activeBank}
          config={view.config}
          initial={view.resume}
          onExit={() => setView({ name: 'bank', bankId: activeBank.id })}
          onApplyResults={(results) => applyResults(activeBank.id, results)}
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
          config={view.config}
          initial={view.resume}
          onExit={() => setView({ name: 'bank', bankId: activeBank.id })}
          onApplyResults={(results) => applyResults(activeBank.id, results)}
          onProgress={(mode, queueIds, index) =>
            recordProgress(activeBank.id, view.config, mode, queueIds, index)
          }
          onFinish={() => clearProgress(activeBank.id)}
        />
      )
    }
  } else if (view.name === 'settings') {
    page = (
      <SettingsPage
        settings={settings}
        banks={banks}
        folders={folders}
        progress={progress}
        theme={theme}
        resolvedTheme={resolvedTheme}
        onSave={setSettings}
        onThemeChange={setTheme}
        onOpenSync={() => setView({ name: 'sync' })}
        onBack={() => setView({ name: 'banks' })}
      />
    )
  } else if (view.name === 'sync') {
    page = (
      <SyncPage banks={banks} onBack={() => setView({ name: 'settings' })} />
    )
  } else if (view.name === 'about') {
    page = (
      <AboutPage
        banks={banks}
        onBack={() => setView({ name: 'banks' })}
        onShowIntro={() => setIntroOpen(true)}
      />
    )
  }

  const banksActive =
    view.name === 'banks' || view.name === 'bank' || view.name === 'practice'
  const activeTab =
    view.name === 'settings' || view.name === 'sync'
      ? 2
      : view.name === 'about'
        ? 3
        : view.name === 'import'
          ? 1
          : 0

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
            className={`nav-item${view.name === 'settings' || view.name === 'sync' ? ' active' : ''}`}
            onClick={() => setView({ name: 'settings' })}
            title={sidebarCollapsed ? '设置' : undefined}
          >
            <SettingsIcon size={18} />
            <span className="nav-text">设置</span>
          </button>
          <button
            className={`nav-item nav-about-mobile${view.name === 'about' ? ' active' : ''}`}
            onClick={() => setView({ name: 'about' })}
          >
            <Info size={18} />
            <span className="nav-text">关于</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <button
            className={`nav-item${view.name === 'about' ? ' active' : ''}`}
            onClick={() => setView({ name: 'about' })}
            title={sidebarCollapsed ? '关于' : undefined}
          >
            <Info size={18} />
            <span className="nav-text">关于</span>
          </button>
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
