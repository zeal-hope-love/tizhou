import { useState } from 'react'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Bank, Folder } from '../types'
import { accuracyOf } from '../lib/utils'
import { BankActionSheet } from '../components/BankActionSheet'
import { BankCard } from '../components/BankCard'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  /** null 表示「未分类」 */
  folder: Folder | null
  banks: Bank[]
  folders: Folder[]
  onBack: () => void
  onOpenBank: (id: string) => void
  onNewBank: (name: string) => void
  onRenameFolder: (name: string) => void
  onDeleteFolder: () => void
  onMoveBank: (bankId: string, folderId: string | null) => void
  onRenameBank: (id: string, name: string) => void
  onDeleteBank: (id: string) => void
}

/**
 * 文件夹详情页（二级页面）：点首页的文件夹名称进入。
 * 原来挤在文件夹标题行右侧的三个操作（新建题库 / 重命名 / 删除）都收到这里。
 */
export function FolderDetailPage({
  folder,
  banks,
  folders,
  onBack,
  onOpenBank,
  onNewBank,
  onRenameFolder,
  onDeleteFolder,
  onMoveBank,
  onRenameBank,
  onDeleteBank,
}: Props) {
  const toast = useToast()
  const [newBankOpen, setNewBankOpen] = useState(false)
  const [bankName, setBankName] = useState('')
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(folder?.name ?? '')
  const [deleteFolderOpen, setDeleteFolderOpen] = useState(false)
  const [actionBank, setActionBank] = useState<Bank | null>(null)
  const [renameBank, setRenameBank] = useState<Bank | null>(null)
  const [renameBankName, setRenameBankName] = useState('')
  const [deleteBank, setDeleteBank] = useState<Bank | null>(null)

  const title = folder?.name ?? '未分类'
  const allQuestions = banks.flatMap((b) => b.questions)
  const totalQuestions = allQuestions.length
  const seenQuestions = allQuestions.filter((q) => q.seenCount > 0).length
  const wrongQuestions = allQuestions.filter((q) => q.wrong).length
  const aiQuestions = allQuestions.filter((q) => q.aiGenerated).length

  const openNewBank = () => {
    setBankName('')
    setNewBankOpen(true)
  }

  const handleCreateBank = () => {
    if (!bankName.trim()) return
    onNewBank(bankName.trim())
    setNewBankOpen(false)
    setBankName('')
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

  const handleRenameBank = () => {
    if (!renameBank || !renameBankName.trim()) return
    onRenameBank(renameBank.id, renameBankName.trim())
    setRenameBank(null)
  }

  return (
    <div className="page folder-detail-page">
      <div className="page-head bank-detail-head">
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 全部题库
        </button>
        <h1 className="bank-detail-title">{title}</h1>
        <div className="head-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={openNewBank}
            aria-label="新建题库"
            title="新建题库"
          >
            <Plus size={17} />
          </button>
          {folder && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setRenameValue(folder.name)
                setRenameOpen(true)
              }}
              aria-label="重命名文件夹"
              title="重命名文件夹"
            >
              <Pencil size={17} />
            </button>
          )}
          {folder && (
            <button
              type="button"
              className="icon-btn danger"
              onClick={() => setDeleteFolderOpen(true)}
              aria-label="删除文件夹"
              title="删除文件夹"
            >
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </div>

      <section className="card bank-overview folder-overview">
        <div className="bank-overview-main">
          <div className="bank-overview-text">
            <span className="bank-overview-kicker">文件夹概览</span>
            <strong className="bank-overview-count">
              {banks.length}
              <em> 个题库</em>
            </strong>
            <p className="muted small">
              共 {totalQuestions} 道题 · 已练 {seenQuestions} 题 · 错题 {wrongQuestions} 道
              {aiQuestions > 0 ? ` · AI 整理 ${aiQuestions} 道` : ''}
            </p>
          </div>
          <div className="bank-overview-metrics">
            <div className="bank-metric">
              <strong>{accuracyOf(allQuestions)}%</strong>
              <span>正确率</span>
            </div>
            <div className="bank-metric">
              <strong className="text-err">{wrongQuestions}</strong>
              <span>错题</span>
            </div>
            <div className="bank-metric">
              <strong>{totalQuestions}</strong>
              <span>题目</span>
            </div>
          </div>
        </div>
      </section>

      <div className="section-title-row">
        <h2>题库</h2>
        <span className="muted small">共 {banks.length} 个题库 · 点击进入题库详情</span>
      </div>

      {banks.length ? (
        <div className="bank-grid folder-banks">
          {banks.map((bank) => (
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
        <div className="card record-empty folder-detail-empty">
          <p className="muted">这个文件夹还没有题库。</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNewBank}>
            <Plus size={15} /> 新建题库
          </button>
        </div>
      )}

      <Modal
        open={newBankOpen}
        title="新建空题库"
        onClose={() => setNewBankOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setNewBankOpen(false)}>
              取消
            </button>
            <button
              type="button"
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
          <p className="muted small">将保存到「{title}」</p>
        </div>
      </Modal>

      {folder && (
        <Modal
          open={renameOpen}
          title="重命名文件夹"
          onClose={() => setRenameOpen(false)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setRenameOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!renameValue.trim()}
                onClick={() => {
                  if (!renameValue.trim()) return
                  onRenameFolder(renameValue.trim())
                  setRenameOpen(false)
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
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && renameValue.trim()) {
                  onRenameFolder(renameValue.trim())
                  setRenameOpen(false)
                }
              }}
            />
          </label>
        </Modal>
      )}

      {folder && (
        <Modal
          open={deleteFolderOpen}
          title="删除文件夹"
          onClose={() => setDeleteFolderOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeleteFolderOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setDeleteFolderOpen(false)
                  onDeleteFolder()
                }}
              >
                删除文件夹
              </button>
            </>
          }
        >
          <p>
            确定删除「{folder.name}」吗？文件夹内的 {banks.length}{' '}
            个题库会移到「未分类」，题目和练习记录不会删除。
          </p>
        </Modal>
      )}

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
            <button type="button" className="btn btn-ghost" onClick={() => setRenameBank(null)}>
              取消
            </button>
            <button
              type="button"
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
            <button type="button" className="btn btn-ghost" onClick={() => setDeleteBank(null)}>
              取消
            </button>
            <button
              type="button"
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
