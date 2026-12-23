import { useEffect, useState, type ReactNode } from 'react'
import { BookOpen, ChevronDown, ChevronUp, Sparkles, Target, XCircle } from 'lucide-react'
import type { Bank, Folder } from '../types'
import type { OrderMap } from '../lib/browseOrder'
import { DirectoryPanel, type DirectoryCallbacks } from '../components/DirectoryPanel'
import { CreateMenu } from '../components/CreateMenu'
import { Modal } from '../components/Modal'

interface Props extends DirectoryCallbacks {
  banks: Bank[]
  folders: Folder[]
  orderMap: OrderMap
  onCreateBank: (name: string, folderId?: string) => void
  onCreateFolder: (name: string, parentId?: string | null) => void
}

const OVERVIEW_COLLAPSED_KEY = 'tizhou.overviewCollapsed.v1'

function readOverviewCollapsed(): boolean {
  try {
    const raw = window.localStorage.getItem(OVERVIEW_COLLAPSED_KEY)
    if (raw === null) return true
    return raw === '1'
  } catch {
    return true
  }
}

function OverviewStat({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode
  label: string
  value: number | string
  tone: 'blue' | 'green' | 'red' | 'violet'
}) {
  return (
    <div className={`home-stat-card tone-${tone}`}>
      <span className="home-stat-icon">{icon}</span>
      <span className="home-stat-body">
        <strong className="home-stat-value">{value}</strong>
        <span className="home-stat-label">{label}</span>
      </span>
    </div>
  )
}

export function BanksPage({
  banks,
  folders,
  orderMap,
  onCreateBank,
  onCreateFolder,
  ...callbacks
}: Props) {
  const [overviewCollapsed, setOverviewCollapsed] = useState(readOverviewCollapsed)
  const [newBankOpen, setNewBankOpen] = useState(false)
  const [bankName, setBankName] = useState('')
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [folderName, setFolderName] = useState('')

  useEffect(() => {
    try {
      window.localStorage.setItem(OVERVIEW_COLLAPSED_KEY, overviewCollapsed ? '1' : '0')
    } catch {
      // localStorage 不可用时仅在本次会话内生效
    }
  }, [overviewCollapsed])

  const totalQuestions = banks.reduce((sum, bank) => sum + bank.questions.length, 0)
  const totalSeen = banks.reduce(
    (sum, bank) => sum + bank.questions.filter((question) => question.seenCount > 0).length,
    0,
  )
  const totalWrong = banks.reduce(
    (sum, bank) => sum + bank.questions.filter((question) => question.wrong).length,
    0,
  )
  const totalAI = banks.reduce(
    (sum, bank) => sum + bank.questions.filter((question) => question.aiGenerated).length,
    0,
  )
  const overallAccuracy = (() => {
    const seen = banks.reduce(
      (sum, bank) => sum + bank.questions.reduce((total, question) => total + question.seenCount, 0),
      0,
    )
    const correct = banks.reduce(
      (sum, bank) => sum + bank.questions.reduce((total, question) => total + question.correctCount, 0),
      0,
    )
    return seen ? Math.round((correct / seen) * 100) : 0
  })()
  const progressPct = totalQuestions ? Math.round((totalSeen / totalQuestions) * 100) : 0

  const handleCreateBank = () => {
    if (!bankName.trim()) return
    onCreateBank(bankName.trim(), undefined)
    setNewBankOpen(false)
    setBankName('')
  }

  const handleCreateFolder = () => {
    if (!folderName.trim()) return
    onCreateFolder(folderName.trim(), null)
    setNewFolderOpen(false)
    setFolderName('')
  }

  return (
    <div className="page">
      <section className={`card overview-card${overviewCollapsed ? ' is-collapsed' : ''}`}>
        <div className="overview-compact">
          <div className="overview-compact-main">
            <span className="hero-kicker">题库概览</span>
            <span className="overview-compact-line">
              {folders.length} 个文件夹 · {banks.length} 个题库 · {totalQuestions} 道题
            </span>
            <span className="muted small overview-compact-sub">
              已练 {totalSeen} / {totalQuestions} · 正确率 {overallAccuracy}% · 错题 {totalWrong}
            </span>
          </div>
          <button
            type="button"
            className="icon-btn overview-toggle"
            aria-label={overviewCollapsed ? '展开题库概览' : '折叠题库概览'}
            aria-expanded={!overviewCollapsed}
            title={overviewCollapsed ? '展开' : '折叠'}
            onClick={() => setOverviewCollapsed((value) => !value)}
          >
            {overviewCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
          </button>
        </div>

        {!overviewCollapsed && (
          <div className="overview-dashboard">
            <div className="overview-progress">
              <div
                className="overview-ring"
                style={{
                  background: `conic-gradient(#6d8dff 0 ${progressPct}%, var(--ring-track) ${progressPct}% 100%)`,
                }}
              >
                <div className="overview-ring-inner">
                  <strong>{progressPct}%</strong>
                  <span>已练</span>
                </div>
              </div>
              <div className="overview-progress-text">
                <span className="overview-progress-label">答题记录</span>
                <strong>
                  {totalSeen}
                  <em> / {totalQuestions} 题</em>
                </strong>
                <p className="muted small">
                  已练 {totalSeen} 题 · 错题 {totalWrong} 道
                </p>
              </div>
            </div>
            <div className="overview-metrics">
              <OverviewStat
                icon={<BookOpen size={17} />}
                label="题目总数"
                value={totalQuestions}
                tone="blue"
              />
              <OverviewStat
                icon={<Target size={17} />}
                label="总正确率"
                value={`${overallAccuracy}%`}
                tone="green"
              />
              <OverviewStat
                icon={<XCircle size={17} />}
                label="错题"
                value={totalWrong}
                tone="red"
              />
              <OverviewStat
                icon={<Sparkles size={17} />}
                label="AI 整理"
                value={totalAI}
                tone="violet"
              />
            </div>
          </div>
        )}
      </section>

      <div className="section-title-row dir-section-head">
        <div className="dir-section-title">
          <h2>我的题库</h2>
          <span className="dir-scope">根目录</span>
        </div>
        <CreateMenu
          onNewBank={() => {
            setBankName('')
            setNewBankOpen(true)
          }}
          onNewFolder={() => {
            setFolderName('')
            setNewFolderOpen(true)
          }}
        />
      </div>

      <DirectoryPanel
        folderId={null}
        banks={banks}
        folders={folders}
        orderMap={orderMap}
        emptyText="这里还没有文件夹或题库，点右上角 ＋ 新建"
        {...callbacks}
      />

      <Modal
        open={newBankOpen}
        title="新建题库"
        onClose={() => setNewBankOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setNewBankOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={handleCreateBank}
              disabled={!bankName.trim()}
            >
              创建
            </button>
          </>
        }
      >
        <label className="field">
          <span>题库名称</span>
          <input
            autoFocus
            value={bankName}
            onChange={(event) => setBankName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleCreateBank()
            }}
            placeholder="例如：线性代数期末复习"
          />
        </label>
      </Modal>

      <Modal
        open={newFolderOpen}
        title="新建文件夹"
        onClose={() => setNewFolderOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setNewFolderOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={handleCreateFolder}
              disabled={!folderName.trim()}
            >
              创建
            </button>
          </>
        }
      >
        <label className="field">
          <span>文件夹名称</span>
          <input
            autoFocus
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleCreateFolder()
            }}
            placeholder="例如：专业课 / 英语 / 考研"
          />
        </label>
      </Modal>
    </div>
  )
}
