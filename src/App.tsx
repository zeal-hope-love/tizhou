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
  AISettings,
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
import { BanksPage } from './pages/BanksPage'
import { BankDetailPage } from './pages/BankDetailPage'
import { ImportPage } from './pages/ImportPage'
import { PracticePage } from './pages/PracticePage'
import { ExamPage } from './pages/ExamPage'
import { SettingsPage } from './pages/SettingsPage'
import { SyncPage } from './pages/SyncPage'
import { AboutPage } from './pages/AboutPage'
import { WelcomeIntro } from './components/WelcomeIntro'
import { useToast } from './components/Toast'
import appIcon from './assets/app-icon.png'

type ImportedQuestion = QuestionDraft & { aiGenerated?: boolean }
type Theme = 'light' | 'dark'

const THEME_KEY = 'tizhou.theme.v1'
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

function loadTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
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
  const [settings, setSettings] = useState<AISettings>(loadSettings)
  const [progress, setProgress] = useState<Record<string, PracticeProgress>>(loadProgress)
  const [view, setView] = useState<View>({ name: 'banks' })
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [introOpen, setIntroOpen] = useState<boolean>(shouldShowIntro)
  const [sidebar, setSidebar] = useState<SidebarState>(loadSidebar)
  const [resizing, setResizing] = useState(false)
  const historyReady = useRef(false)
  const skipHistoryPush = useRef(false)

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
    if (sidebar.collapsed) return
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

  const toggleSidebar = () =>
    setSidebar((prev) => ({ ...prev, collapsed: !prev.collapsed }))

  const closeIntro = () => {
    setIntroOpen(false)
    try {
      localStorage.setItem(INTRO_KEY, '1')
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // ignore
    }
  }, [theme])

  useEffect(() => {
    const desktop = window.tizhouDesktop
    if (desktop) {
      document.documentElement.dataset.desktop = '1'
      desktop.setTitlebarTheme(theme)
    }
    const syncHarmonyTheme = () => window.tizhouHarmony?.setTheme(theme)
    syncHarmonyTheme()
    // 鸿蒙 Web 注入的原生对象可能晚于页面脚本就绪，补同步一次
    const timer = window.setTimeout(syncHarmonyTheme, 800)
    return () => window.clearTimeout(timer)
  }, [theme])

  useEffect(() => {
    saveBanks(banks)
  }, [banks])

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
    settings?: Partial<AISettings>
  }) => {
    setBanks(result.banks)
    setFolders(result.folders)
    setProgress(result.progress)
    if (result.settings) {
      const patch = result.settings
      setSettings((prev) => ({
        ...prev,
        baseUrl: patch.baseUrl?.trim() || prev.baseUrl,
        model: patch.model?.trim() || prev.model,
        batchSize: patch.batchSize ?? prev.batchSize,
      }))
    }
  }

  const restoreBackup = (result: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
    settings?: Partial<AISettings>
  }) => {
    applyMergedData(result)
    toast('备份已合并导入', 'ok')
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
        settings={settings}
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
        settings={settings}
        folders={folders}
        onBack={() =>
          activeBank
            ? setView({ name: 'bank', bankId: activeBank.id })
            : setView({ name: 'banks' })
        }
        onSaveNew={createBank}
        onAppend={appendToBank}
        onOpenSettings={() => setView({ name: 'settings' })}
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
        onSave={setSettings}
        onRestore={restoreBackup}
        onThemeChange={setTheme}
        onShowIntro={() => setIntroOpen(true)}
        onOpenSync={() => setView({ name: 'sync' })}
        onBack={() => setView({ name: 'banks' })}
      />
    )
  } else if (view.name === 'sync') {
    page = (
      <SyncPage
        banks={banks}
        folders={folders}
        progress={progress}
        onBack={() => setView({ name: 'settings' })}
        onApply={(result) => {
          applyMergedData(result)
          toast('设备同步完成', 'ok')
        }}
      />
    )
  } else if (view.name === 'about') {
    page = (
      <AboutPage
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

  const sidebarWidth = sidebar.collapsed ? SIDEBAR_COLLAPSED : sidebar.width
  const appStyle = { '--sidebar-w': `${sidebarWidth}px` } as CSSProperties

  return (
    <div className={`app${resizing ? ' resizing' : ''}`} style={appStyle}>
      <div className="titlebar-drag" aria-hidden="true" />
      <div className="sidebar-topfill" aria-hidden="true" />
      <aside className={`sidebar${sidebar.collapsed ? ' collapsed' : ''}`}>
        <button
          className="brand"
          onClick={() => setView({ name: 'banks' })}
          title={sidebar.collapsed ? '题舟' : undefined}
        >
          <img className="brand-mark" src={appIcon} alt="" draggable={false} />
          <span className="brand-text">
            <strong>题舟</strong>
            <span className="brand-sub">AI 题库复习助手</span>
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
            title={sidebar.collapsed ? '题库' : undefined}
          >
            <BookOpen size={18} />
            <span className="nav-text">题库</span>
          </button>
          <button
            className={`nav-item${view.name === 'import' ? ' active' : ''}`}
            onClick={() => setView({ name: 'import' })}
            title={sidebar.collapsed ? '导入' : undefined}
          >
            <ArrowDownToLine size={18} />
            <span className="nav-text">导入</span>
          </button>
          <button
            className={`nav-item${view.name === 'settings' || view.name === 'sync' ? ' active' : ''}`}
            onClick={() => setView({ name: 'settings' })}
            title={sidebar.collapsed ? '设置' : undefined}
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
            title={sidebar.collapsed ? '关于' : undefined}
          >
            <Info size={18} />
            <span className="nav-text">关于</span>
          </button>
          <button
            className="sidebar-toggle"
            onClick={toggleSidebar}
            title={sidebar.collapsed ? '展开侧栏' : '收起侧栏'}
          >
            {sidebar.collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
            <span className="nav-text">{sidebar.collapsed ? '展开' : '收起'}</span>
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

      <WelcomeIntro open={introOpen} onClose={closeIntro} />
    </div>
  )
}
