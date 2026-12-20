import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpFromLine,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderInput,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import type { Bank, Folder } from '../types'
import { accuracyOf } from '../lib/utils'

interface Props {
  bank: Bank | null
  folders: Folder[]
  onClose: () => void
  onRename: () => void
  onMove: (folderId: string | null) => void
  onExport: () => void
  onDelete: () => void
}

/**
 * 题库操作面板：手机端长按题库卡（或点卡片右上角 ⋯）弹出。
 * 第一层是常用操作，点「移动到文件夹」切到第二层选文件夹。
 */
export function BankActionSheet({
  bank,
  folders,
  onClose,
  onRename,
  onMove,
  onExport,
  onDelete,
}: Props) {
  const [view, setView] = useState<'actions' | 'folders'>('actions')

  useEffect(() => {
    setView('actions')
  }, [bank])

  useEffect(() => {
    if (!bank) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bank, onClose])

  // 半屏弹窗打开时锁住页面滚动，避免滑动穿透到后面的内容
  useEffect(() => {
    if (!bank) return
    const prevBody = document.body.style.overflow
    const prevHtml = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevBody
      document.documentElement.style.overflow = prevHtml
    }
  }, [bank])

  if (!bank) return null

  const total = bank.questions.length
  const seen = bank.questions.filter((q) => q.seenCount > 0).length
  const effectiveFolderId =
    bank.folderId && folders.some((f) => f.id === bank.folderId) ? bank.folderId : ''
  const currentFolder = effectiveFolderId
    ? (folders.find((f) => f.id === effectiveFolderId)?.name ?? '未分类')
    : '未分类'

  return createPortal(
    <div
      className="answer-sheet-backdrop bank-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="answer-sheet-sheet bank-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`题库操作：${bank.name}`}
      >
        <div className="answer-sheet-grip" aria-hidden="true" />
        <div className="answer-sheet-sheet-head bank-sheet-head">
          <div className="bank-sheet-head-text">
            <h3>{bank.name}</h3>
            <p className="muted small">
              {total} 道题 · 已练 {seen} · 正确率 {accuracyOf(bank.questions)}%
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        {view === 'actions' ? (
          <div className="bank-sheet-actions">
            <button className="bank-sheet-item" onClick={onRename}>
              <Pencil size={18} />
              <span>重命名</span>
            </button>
            <button className="bank-sheet-item" onClick={() => setView('folders')}>
              <FolderInput size={18} />
              <span>移动到文件夹</span>
              <span className="bank-sheet-current">{currentFolder}</span>
              <ChevronRight size={16} />
            </button>
            <button className="bank-sheet-item" onClick={onExport}>
              <ArrowUpFromLine size={18} />
              <span>导出 JSON</span>
            </button>
            <button className="bank-sheet-item danger" onClick={onDelete}>
              <Trash2 size={18} />
              <span>删除题库</span>
            </button>
          </div>
        ) : (
          <div className="bank-sheet-folders">
            <button className="bank-sheet-back" onClick={() => setView('actions')}>
              <ChevronLeft size={16} />
              移动到文件夹
            </button>
            <div className="bank-sheet-folder-list">
              <button
                className={`bank-sheet-item${effectiveFolderId === '' ? ' active' : ''}`}
                onClick={() => onMove(null)}
              >
                <span>未分类</span>
                {effectiveFolderId === '' && <Check size={16} className="bank-sheet-check" />}
              </button>
              {folders.map((f) => (
                <button
                  key={f.id}
                  className={`bank-sheet-item${effectiveFolderId === f.id ? ' active' : ''}`}
                  onClick={() => onMove(f.id)}
                >
                  <span>{f.name}</span>
                  {effectiveFolderId === f.id && (
                    <Check size={16} className="bank-sheet-check" />
                  )}
                </button>
              ))}
              {folders.length === 0 && (
                <p className="muted small bank-sheet-empty">
                  还没有文件夹，先在「新建文件夹」里建一个。
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
