import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FolderClosed,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Target,
  XCircle,
  Trash2,
} from 'lucide-react'
import type { Bank, Folder } from '../types'
import { accuracyOf, formatDate, truncate } from '../lib/utils'
import { tapFeedback } from '../lib/haptics'
import { BankActionSheet } from '../components/BankActionSheet'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { Progress } from '../components/ui'

interface Props {
  banks: Bank[]
  folders: Folder[]
  onOpenBank: (id: string) => void
  onOpenImport: () => void
  onNewBank: (name: string, folderId?: string) => void
  onNewFolder: (name: string) => void
  onRenameFolder: (id: string, name: string) => void
  onDeleteFolder: (id: string) => void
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

function BankCard({
  bank,
  folders,
  onOpen,
  onMove,
  onActions,
}: {
  bank: Bank
  folders: Folder[]
  onOpen: () => void
  onMove: (folderId: string | null) => void
  onActions: () => void
}) {
  const total = bank.questions.length
  const seen = bank.questions.filter((q) => q.seenCount > 0).length
  const wrong = bank.questions.filter((q) => q.wrong).length
  const ai = bank.questions.filter((q) => q.aiGenerated).length
  const effectiveFolderId =
    bank.folderId && folders.some((f) => f.id === bank.folderId) ? bank.folderId : ''

  // 触屏长按：按住 500ms 弹操作面板；手指移动超过 10px 视为滚动，取消
  const longPressTimer = useRef<number | null>(null)
  const pressStart = useRef<{ x: number; y: number } | null>(null)
  const longPressFired = useRef(false)
  const suppressClick = useRef(false)

  useEffect(() => {
    return () => {
      if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current)
    }
  }, [])

  const cancelLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
    pressStart.current = null
  }

  return (
    <div
      className="card bank-card"
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if (suppressClick.current) {
          suppressClick.current = false
          e.preventDefault()
          e.stopPropagation()
          return
        }
        onOpen()
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return
        longPressFired.current = false
        pressStart.current = { x: e.clientX, y: e.clientY }
        if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current)
        longPressTimer.current = window.setTimeout(() => {
          longPressTimer.current = null
          longPressFired.current = true
          tapFeedback(15)
          onActions()
        }, 500)
      }}
      onPointerMove={(e) => {
        const start = pressStart.current
        if (!start || longPressTimer.current === null) return
        if (Math.abs(e.clientX - start.x) > 10 || Math.abs(e.clientY - start.y) > 10) {
          cancelLongPress()
        }
      }}
      onPointerUp={() => {
        if (longPressFired.current) suppressClick.current = true
        cancelLongPress()
      }}
      onPointerCancel={cancelLongPress}
      onContextMenu={(e) => {
        e.preventDefault()
        onActions()
      }}
    >
      <div className="bank-card-head">
        <span className="bank-icon">
          <BookOpen size={19} />
        </span>
        <div className="bank-title-wrap">
          <h3>{truncate(bank.name, 26)}</h3>
          <p className="muted small bank-updated">更新于 {formatDate(bank.updatedAt)}</p>
        </div>
        <button
          type="button"
          className="bank-more"
          aria-label={`题库操作：${bank.name}`}
          title="题库操作"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onActions()
          }}
        >
          <MoreHorizontal size={18} />
        </button>
      </div>
      <div className="bank-numbers">
        <span>{total} 题</span>
        <span>已练 {seen}</span>
        {wrong > 0 && <span className="text-err">错题 {wrong}</span>}
        {ai > 0 && (
          <span className="text-ai">
            <Sparkles size={13} /> {ai}
          </span>
        )}
      </div>
      <Progress value={total ? (seen / total) * 100 : 0} />
      <div className="bank-foot">
        <span className="muted small">正确率 {accuracyOf(bank.questions)}%</span>
        <div className="bank-move" onClick={(e) => e.stopPropagation()}>
          <select
            value={effectiveFolderId}
            onChange={(e) => onMove(e.target.value || null)}
            aria-label="移动到文件夹"
            title="移动到文件夹"
          >
            <option value="">未分类</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="bank-mobile-meta">
        <span>{total} 题</span>
        <span>已练 {seen}</span>
        {wrong > 0 && <span className="text-err">错题 {wrong}</span>}
        <span>正确率 {accuracyOf(bank.questions)}%</span>
      </div>
    </div>
  )
}

export function BanksPage({
  banks,
  folders,
  onOpenBank,
  onOpenImport,
  onNewBank,
  onNewFolder,
  onRenameFolder,
  onDeleteFolder,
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
  const [renameFolder, setRenameFolder] = useState<Folder | null>(null)
  const [renameName, setRenameName] = useState('')
  const [deleteFolder, setDeleteFolder] = useState<Folder | null>(null)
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

  const deleteFolderBankCount = deleteFolder
    ? banks.filter((b) => b.folderId === deleteFolder.id).length
    : 0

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
                <button className="folder-title" onClick={() => toggleFolder(folder.id)}>
                  <span className="folder-icon">
                    <FolderClosed size={18} />
                  </span>
                  <span className="folder-name">{folder.name}</span>
                  <span className="muted small">{folderBanks.length} 个题库</span>
                  {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                </button>
                <div className="folder-actions">
                  <button
                    className="icon-btn"
                    onClick={() => openNewBank(folder.id)}
                    aria-label="在此文件夹新建题库"
                    title="在此文件夹新建题库"
                  >
                    <Plus size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    onClick={() => {
                      setRenameFolder(folder)
                      setRenameName(folder.name)
                    }}
                    aria-label="重命名文件夹"
                    title="重命名文件夹"
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-btn danger"
                    onClick={() => setDeleteFolder(folder)}
                    aria-label="删除文件夹"
                    title="删除文件夹"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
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
                  <p className="folder-empty">这个文件夹还没有题库，点右上角 + 新建或导入。</p>
                ))}
            </section>
          )
        })}

        <section className="card folder-section">
          <div className="folder-head">
            <button
              className="folder-title"
              onClick={() => toggleFolder(UNFILED_FOLDER_KEY)}
            >
              <span className="folder-icon">
                <FolderClosed size={18} />
              </span>
              <span className="folder-name">未分类</span>
              <span className="muted small">{unfiledBanks.length} 个题库</span>
              {unfiledCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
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

      <Modal
        open={renameFolder !== null}
        title="重命名文件夹"
        onClose={() => setRenameFolder(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRenameFolder(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!renameName.trim()}
              onClick={() => {
                if (!renameFolder) return
                onRenameFolder(renameFolder.id, renameName.trim())
                setRenameFolder(null)
              }}
            >
              保存
            </button>
          </>
        }
      >
        <label className="field">
          <span>文件夹名称</span>
          <input
            autoFocus
            value={renameName}
            onChange={(e) => setRenameName(e.target.value)}
          />
        </label>
      </Modal>

      <Modal
        open={deleteFolder !== null}
        title="删除文件夹"
        onClose={() => setDeleteFolder(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteFolder(null)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (!deleteFolder) return
                onDeleteFolder(deleteFolder.id)
                setDeleteFolder(null)
              }}
            >
              删除文件夹
            </button>
          </>
        }
      >
        <p>
          确定删除「{deleteFolder?.name}」吗？文件夹内的 {deleteFolderBankCount}{' '}
          个题库会移到「未分类」，题目和练习记录不会删除。
        </p>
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
