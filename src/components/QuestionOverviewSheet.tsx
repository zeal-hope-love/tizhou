import { useEffect, useLayoutEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'

export type OverviewStatus = 'correct' | 'wrong' | 'answered' | 'unanswered'

export interface OverviewStat {
  label: string
  value: number | string
  tone?: 'ok' | 'err'
}

export interface OverviewAccuracy {
  /** 正确率百分比；还没作答时为 null */
  value: number | null
  /** 百分比下方的说明，如「答对 3 / 已答 4」 */
  hint: string
}

export interface OverviewItem {
  label: number
  status: OverviewStatus
  current?: boolean
  onClick: () => void
}

const STATUS_LABEL: Record<OverviewStatus, string> = {
  correct: '正确',
  wrong: '错误',
  answered: '已答',
  unanswered: '未答',
}

interface Props {
  open: boolean
  onClose: () => void
  title?: string
  current: number
  total: number
  stats?: OverviewStat[]
  /** 答题 / 考试：在答题卡顶部展示正确率；背题不传 */
  accuracy?: OverviewAccuracy
  items: OverviewItem[]
  hint?: string
}

// 底部弹出的答题卡概览：小方块代表每道题，可点击跳题
export function QuestionOverviewSheet({
  open,
  onClose,
  title = '答题卡',
  current,
  total,
  stats = [],
  accuracy,
  items,
  hint,
}: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // 半屏弹窗打开时锁住页面滚动，避免滑动穿透到后面的内容
  useEffect(() => {
    if (!open) return
    const prevBody = document.body.style.overflow
    const prevHtml = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevBody
      document.documentElement.style.overflow = prevHtml
    }
  }, [open])

  const gridRef = useRef<HTMLDivElement>(null)

  // 打开答题卡时把当前题滚到网格可视区域的中间，避免每次都从开头往下找
  useLayoutEffect(() => {
    if (!open) return
    const grid = gridRef.current
    if (!grid) return
    const cell = grid.querySelector<HTMLElement>('.answer-sheet-cell-current')
    if (!cell) return
    const gridRect = grid.getBoundingClientRect()
    const cellRect = cell.getBoundingClientRect()
    const center = cellRect.top - gridRect.top + grid.scrollTop + cellRect.height / 2
    const maxScroll = Math.max(0, grid.scrollHeight - grid.clientHeight)
    grid.scrollTop = Math.max(0, Math.min(maxScroll, Math.round(center - grid.clientHeight / 2)))
  }, [open, current, total])

  if (!open) return null

  return (
    <div
      className="answer-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="answer-sheet-sheet answer-sheet-overview"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="answer-sheet-grip" aria-hidden="true" />
        <div className="answer-sheet-sheet-head">
          <div>
            <h3>{title}</h3>
            <p className="muted small">
              第 {current} / {total} 题{hint ? ` · ${hint}` : ''}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        {accuracy && (
          <div className={`answer-sheet-accuracy${accuracy.value === null ? ' is-empty' : ''}`}>
            <div
              className="answer-sheet-accuracy-ring"
              style={
                accuracy.value !== null
                  ? {
                      background: `conic-gradient(var(--accent) ${Math.max(0, Math.min(100, accuracy.value)) * 3.6}deg, var(--ring-track) 0deg)`,
                    }
                  : undefined
              }
            >
              <div className="answer-sheet-accuracy-inner">
                <strong>{accuracy.value !== null ? `${accuracy.value}%` : '—'}</strong>
              </div>
            </div>
            <div className="answer-sheet-accuracy-info">
              <strong>正确率</strong>
              <span className="muted small">{accuracy.hint}</span>
            </div>
          </div>
        )}
        {stats.length > 0 && (
          <div className="answer-sheet-stats">
            {stats.map((stat) => (
              <div
                key={stat.label}
                className={`answer-sheet-stat${stat.tone === 'ok' ? ' answer-sheet-stat-ok' : ''}${stat.tone === 'err' ? ' answer-sheet-stat-err' : ''}`}
              >
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
        )}
        <div className="answer-sheet-grid" role="list" ref={gridRef}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="listitem"
              className={`answer-sheet-cell answer-sheet-cell-${item.status}${item.current ? ' answer-sheet-cell-current' : ''}`}
              onClick={item.onClick}
              aria-label={`第 ${item.label} 题，${STATUS_LABEL[item.status]}${item.current ? '，当前题' : ''}`}
            >
              {item.label}
              {item.status === 'correct' && (
                <Check
                  size={11}
                  strokeWidth={3}
                  className="answer-sheet-mark"
                  aria-hidden="true"
                />
              )}
              {item.status === 'wrong' && (
                <X
                  size={11}
                  strokeWidth={3}
                  className="answer-sheet-mark"
                  aria-hidden="true"
                />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
