import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { QType } from '../types'
import { TYPE_LABEL } from '../lib/utils'

export function TypeBadge({ type }: { type: QType }) {
  return <span className={`badge badge-type badge-${type}`}>{TYPE_LABEL[type]}</span>
}

export function AIBadge({ compact }: { compact?: boolean }) {
  return (
    <span className="badge badge-ai" title="由 AI 生成或校对，仅供参考">
      <Sparkles size={12} />
      {compact ? 'AI' : 'AI 整理 · 仅供参考'}
    </span>
  )
}

export function MissingBadge() {
  return <span className="badge badge-missing">缺答案</span>
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress">
      <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  desc,
  action,
}: {
  icon: ReactNode
  title: string
  desc: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{desc}</p>
      {action}
    </div>
  )
}
