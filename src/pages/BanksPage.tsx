import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderPlus,
  Plus,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react'
import type { Bank, Folder } from '../types'
import { BankActionSheet } from '../components/BankActionSheet'
import { BankCard } from '../components/BankCard'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  banks: Bank[]
  folders: Folder[]
  onOpenBank: (id: string) => void
  onOpenFolder: (folderId: string | null) => void
  onOpenImport: () => void
  onNewBank: (name: string, folderId?: string) => void
  onNewFolder: (name: string) => void
  onMoveBank: (bankId: string, folderId: string | null) => void
  onRenameBank: (id: string, name: string) => void
  onDeleteBank: (id: string) => void
}

const COLLAPSED_FOLDERS_KEY = 'tizhou.collapsedFolders.v1'
const UNFILED_FOLDER_KEY = '__unfiled__'

function readCollapsedFolders(): Set<string> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_FOLDERS_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((id): id is string => typeof id === 'string'))
  } catch {
    return new Set()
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
  onOpenBank,
  onOpenFolder,
  onOpenImport,
  onNewBank,
  onNewFolder,
  onMoveBank,
  onRenameBank,
  onDeleteBank,
}: Props) {
  const toast = useToast()
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [newBankOpen, setNewBankOpen] = useState(false)
  const [bankName, setBankName] = useState('')
  const [bankFolderId, setBankFolderId] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsedFolders)
  // 长按 / ⋯ 弹出的题库操作面板，以及从面板里打开的二级弹窗
  const [actionBank, setActionBank] = useState<Bank | null>(null)
  const [renameBank, setRenameBank] = useState<Bank | null>(null)
  const [renameBankName, setRenameBankName] = useState('')
  const [deleteBank, setDeleteBank] = useState<Bank | null>(null)

  // 折叠状态写入 localStorage，刷新或退出重进后仍保留
  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_FOLDERS_KEY, JSON.stringify([...collapsed]))
    } catch {
      // localStorage 不可用时忽略，仅本次会话内生效
    }
  }, [collapsed])

  const totalQuestions = banks.reduce((s, b) => s + b.questions.length, 0)
  const totalSeen = banks.reduce(
    (s, b) => s + b.questions.filter((q) => q.seenCount > 0).length,
    0,
  )
  const totalWrong = banks.reduce((s, b) => s + b.questions.filter((q) => q.wrong).length, 0)
  const totalAI = banks.reduce(
    (s, b) => s + b.questions.filter((q) => q.aiGenerated).length,
    0,
  )
  const overallAccuracy = (() => {
    const seen = banks.reduce((s, b) => s + b.questions.reduce((x, q) => x + q.seenCount, 0), 0)
    const correct = banks.reduce(
      (s, b) => s + b.questions.reduce((x, q) => x + q.correctCount, 0),
      0,
    )
    return seen ? Math.round((correct / seen) * 100) : 0
  })()

  const progressPct = totalQuestions
    ? Math.round((totalSeen / totalQuestions) * 100)
    : 0

  const unfiledBanks = banks.filter(
    (b) => !b.folderId || !folders.some((f) => f.id === b.folderId),
  )
  const unfiledCollapsed = collapsed.has(UNFILED_FOLDER_KEY)

  const openNewBank = (folderId?: string) => {
    setBankFolderId(folderId ?? '')
    setBankName('')
    setNewBankOpen(true)
  }

  const handleCreateBank = () => {
    if (!bankName.trim()) return
    onNewBank(bankName.trim(), bankFolderId || undefined)
    setNewBankOpen(false)
    setBankName('')
  }

  const handleCreateFolder = () => {
    if (!folderName.trim()) return
    onNewFolder(folderName.trim())
    setNewFolderOpen(false)
    setFolderName('')
  }

  const toggleFolder = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleRenameBank = () => {
    if (!renameBank || !renameBankName.trim()) return
    onRenameBank(renameBank.id, renameBankName.trim())
    setRenameBank(null)
  }

  const exportBankJson = (bank: Bank) => {
    const blob = new Blob([JSON.stringify(bank, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${bank.name}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast(`已导出「${bank.name}」`, 'ok')
  }

  const moveBankFromSheet = (bank: Bank, folderId: string | null) => {
    onMoveBank(bank.id, folderId)
    const name = folderId ? folders.find((f) => f.id === folderId)?.name : null
    toast(name ? `已移动到「${name}」` : '已移到未分类', 'ok')
    setActionBank(null)
  }

  return (
    <div className="page">
      <section className="card overview-card">
        <div className="overview-head">
          <div>
            <p className="hero-kicker">题库总览</p>
            <h1>题舟</h1>
            <p className="muted small">
              共 {folders.length} 个文件夹 · {banks.length} 个题库 · {totalQuestions} 道题
            </p>
          </div>
          <div className="overview-actions">
            <button className="btn btn-primary" onClick={onOpenImport}>
              <ArrowDownToLine size={16} /> 导入题库
            </button>
            <button className="btn btn-ghost" onClick={() => openNewBank()}>
              <Plus size={16} /> 新建题库
            </button>
          </div>
        </div>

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
      </section>

      <div className="section-title-row">
        <h2>我的题库</h2>
        <div className="head-actions">
          <button className="btn btn-ghost btn-sm" onClick={() => setNewFolderOpen(true)}>
            <FolderPlus size={15} /> 新建文件夹
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => openNewBank()}>
            <Plus size={15} /> 新建题库
          </button>
        </div>
      </div>

      <div className="folder-list">
        {folders.map((folder) => {
          const folderBanks = banks.filter((b) => b.folderId === folder.id)
          const isCollapsed = collapsed.has(folder.id)
          return (
            <section className="card folder-section" key={folder.id}>
              <div className="folder-head">
                <button
                  type="button"
                  className="folder-title"
                  onClick={() => onOpenFolder(folder.id)}
                  aria-label={`打开文件夹：${folder.name}`}
                >
                  <span className="folder-name">{folder.name}</span>
                  <span className="muted small folder-count">{folderBanks.length} 个题库</span>
                  <ChevronRight size={15} className="folder-go" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-btn folder-toggle"
                  onClick={() => toggleFolder(folder.id)}
                  aria-label={isCollapsed ? `展开文件夹：${folder.name}` : `折叠文件夹：${folder.name}`}
                  title={isCollapsed ? '展开' : '折叠'}
                >
                  {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>
              </div>

              {!isCollapsed &&
                (folderBanks.length ? (
                  <div className="bank-grid folder-banks">
                    {folderBanks.map((bank) => (
                      <BankCard
                        key={bank.id}
                        bank={bank}
                        folders={folders}
                        onOpen={() => onOpenBank(bank.id)}
                        onMove={(folderId) => onMoveBank(bank.id, folderId)}
                        onActions={() => setActionBank(bank)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="folder-empty">这个文件夹还没有题库，点文件夹名称进入后可新建。</p>
                ))}
            </section>
          )
        })}

        <section className="card folder-section">
          <div className="folder-head">
            <button
              type="button"
              className="folder-title"
              onClick={() => onOpenFolder(null)}
              aria-label="打开未分类"
            >
              <span className="folder-name">未分类</span>
              <span className="muted small folder-count">{unfiledBanks.length} 个题库</span>
              <ChevronRight size={15} className="folder-go" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn folder-toggle"
              onClick={() => toggleFolder(UNFILED_FOLDER_KEY)}
              aria-label={unfiledCollapsed ? '展开未分类' : '折叠未分类'}
              title={unfiledCollapsed ? '展开' : '折叠'}
            >
              {unfiledCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            </button>
          </div>
          {!unfiledCollapsed &&
            (unfiledBanks.length ? (
              <div className="bank-grid folder-banks">
                {unfiledBanks.map((bank) => (
                  <BankCard
                    key={bank.id}
                    bank={bank}
                    folders={folders}
                    onOpen={() => onOpenBank(bank.id)}
                    onMove={(folderId) => onMoveBank(bank.id, folderId)}
                    onActions={() => setActionBank(bank)}
                  />
                ))}
              </div>
            ) : (
              <p className="folder-empty">没有未分类题库。</p>
            ))}
        </section>
      </div>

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
            onChange={(e) => setFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateFolder()
            }}
            placeholder="例如：专业课 / 英语 / 考研"
          />
        </label>
      </Modal>

      <Modal
        open={newBankOpen}
        title="新建空题库"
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
        <div className="modal-form">
          <label className="field">
            <span>题库名称</span>
            <input
              autoFocus
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateBank()
              }}
              placeholder="例如：线性代数期末复习"
            />
          </label>
          <label className="field">
            <span>保存到文件夹</span>
            <select value={bankFolderId} onChange={(e) => setBankFolderId(e.target.value)}>
              <option value="">未分类</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Modal>

      <BankActionSheet
        bank={actionBank}
        folders={folders}
        onClose={() => setActionBank(null)}
        onRename={() => {
          if (!actionBank) return
          setRenameBank(actionBank)
          setRenameBankName(actionBank.name)
          setActionBank(null)
        }}
        onMove={(folderId) => {
          if (actionBank) moveBankFromSheet(actionBank, folderId)
        }}
        onExport={() => {
          if (!actionBank) return
          exportBankJson(actionBank)
          setActionBank(null)
        }}
        onDelete={() => {
          if (!actionBank) return
          setDeleteBank(actionBank)
          setActionBank(null)
        }}
      />

      <Modal
        open={renameBank !== null}
        title="重命名题库"
        onClose={() => setRenameBank(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRenameBank(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!renameBankName.trim()}
              onClick={handleRenameBank}
            >
              保存
            </button>
          </>
        }
      >
        <label className="field">
          <span>题库名称</span>
          <input
            autoFocus
            value={renameBankName}
            onChange={(e) => setRenameBankName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRenameBank()
            }}
          />
        </label>
      </Modal>

      <Modal
        open={deleteBank !== null}
        title="删除题库"
        onClose={() => setDeleteBank(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteBank(null)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (!deleteBank) return
                onDeleteBank(deleteBank.id)
                setDeleteBank(null)
              }}
            >
              删除题库
            </button>
          </>
        }
      >
        <p>
          确定删除「{deleteBank?.name}」吗？题库中的 {deleteBank?.questions.length ?? 0}{' '}
          道题和练习记录都会被清空，且无法恢复。
        </p>
      </Modal>
    </div>
  )
}
