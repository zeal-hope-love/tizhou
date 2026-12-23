import { useEffect, useRef } from 'react'
import { BookOpen, MoreHorizontal, Sparkles } from 'lucide-react'
import type { Bank, Folder } from '../types'
import { accuracyOf, formatDate, truncate } from '../lib/utils'
import { folderOptions } from '../lib/folders'
import { tapFeedback } from '../lib/haptics'
import { Progress } from './ui'

export function BankCard({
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
  const folderChoices = folderOptions(folders)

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
            <option value="">根目录</option>
            {folderChoices.map((option) => (
              <option key={option.id} value={option.id}>
                {'　'.repeat(option.depth) + option.name}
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
