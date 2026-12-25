import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  GitBranch,
  Minus,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import type { Bank, PracticeRecord, PracticeRecordItem, Question, RecordFilter } from '../types'
import { answerDisplay, formatDateTime, formatShortDateTime } from '../lib/utils'
import { formatClockDuration } from '../lib/study'
import {
  RECORD_MODE_LABEL,
  isWrongReplay,
  recordBranchText,
  recordConfigText,
  recordCounts,
  recordFilters,
  recordPrimaryDisplay,
  recordShortSummary,
  recordStatusLabel,
} from '../lib/records'
import { Modal } from '../components/Modal'
import { TypeBadge, AIBadge } from '../components/ui'
import { useToast } from '../components/Toast'

interface Props {
  bank: Bank
  record: PracticeRecord
  initialFilter?: RecordFilter
  /** 由「错题再练」分支产生时的原练习记录；原记录已删除时为 null */
  parentRecord?: PracticeRecord | null
  /** 由本轮错题再练产生的子记录 */
  childRecords?: PracticeRecord[]
  onOpenRecord?: (recordId: string) => void
  onBack: () => void
  onPracticeAgain: () => void
  onPracticeWrong?: () => void
  /** 这一轮正停在半路、现场还在：可以从上次的位置接着继续 */
  resumable?: boolean
  onResumeRecord?: () => void
  onDelete: () => void
}

function StatusIcon({ status }: { status: PracticeRecordItem['status'] }) {
  if (status === 'correct') return <Check size={14} strokeWidth={3} />
  if (status === 'wrong') return <X size={14} strokeWidth={3} />
  if (status === 'viewed') return <Eye size={14} />
  return <Minus size={14} />
}

function userAnswerLabel(q: Question, item: PracticeRecordItem): string {
  if (!item.userAnswer.trim()) {
    if (item.status === 'viewed') return '未作答（看过答案）'
    return '未作答'
  }
  return answerDisplay({ type: q.type, options: q.options, answer: item.userAnswer })
}

/** 点开一道错题 / 任意题后的单独查看弹窗内容 */
function QuestionReview({
  bank,
  record,
  item,
}: {
  bank: Bank
  record: PracticeRecord
  item: PracticeRecordItem
}) {
  const q = bank.questions.find((question) => question.id === item.questionId)
  if (!q) {
    return (
      <div className="record-missing">
        <p>这道题已从题库中删除，无法查看题目内容。</p>
      </div>
    )
  }
  const isChoice = q.type === 'single' || q.type === 'multiple'
  return (
    <div className="review-body">
      <div className="question-meta">
        <span className="draft-index">第 {item.number} 题</span>
        <TypeBadge type={q.type} />
        {q.aiGenerated && q.answer && <AIBadge />}
        <span className={`record-q-status record-q-status-${item.status}`}>
          <StatusIcon status={item.status} />
          {recordStatusLabel(item.status, record.mode)}
        </span>
      </div>
      <p className="question-stem">{q.stem}</p>
      {isChoice && q.options.length > 0 && (
        <ul className="option-list">
          {q.options.map((o) => {
            const right = q.answer.includes(o.key)
            const chosen = item.userAnswer.includes(o.key)
            const className = `option-line${right ? ' right' : ''}${chosen && !right ? ' wrong' : ''}`
            return (
              <li key={o.key} className={className}>
                <span className="option-key">{o.key}</span>
                <span>{o.text}</span>
                {right && <Check size={16} />}
                {chosen && !right && <X size={16} />}
              </li>
            )
          })}
        </ul>
      )}
      <div className="answer-block review-answer-block">
        <p className="review-answer-row">
          <span className="label">你的答案</span>
          <span
            className={
              item.status === 'correct'
                ? 'text-ok'
                : item.status === 'wrong'
                  ? 'text-err'
                  : item.status === 'viewed'
                    ? 'text-warn'
                    : ''
            }
          >
            {userAnswerLabel(q, item)}
          </span>
        </p>
        <p className="review-answer-row">
          <span className="label">正确答案</span>
          <span>{answerDisplay(q)}</span>
        </p>
        {q.explanation && (
          <div className="explanation">
            <span className="label">解析</span>
            <p>{q.explanation}</p>
          </div>
        )}
        {q.tip && (
          <div className="explanation">
            <span className="label">记忆技巧</span>
            <p>{q.tip}</p>
          </div>
        )}
        {q.aiGenerated && <p className="ai-hint">本题由 AI 整理，仅供参考，请自行核对。</p>}
      </div>
    </div>
  )
}

export function RecordDetailPage({
  bank,
  record,
  initialFilter,
  parentRecord = null,
  childRecords = [],
  onOpenRecord,
  onBack,
  onPracticeAgain,
  onPracticeWrong,
  resumable,
  onResumeRecord,
  onDelete,
}: Props) {
  const toast = useToast()
  const counts = useMemo(() => recordCounts(record), [record])
  const filters = useMemo(() => recordFilters(record, counts), [record, counts])
  const [filter, setFilter] = useState<RecordFilter>(initialFilter ?? 'all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useEffect(() => {
    setFilter(initialFilter ?? 'all')
    setOpenId(null)
  }, [initialFilter, record.id])

  const activeFilter = filters.some((f) => f.key === filter) ? filter : 'all'
  const visibleItems = useMemo(
    () =>
      record.items.filter(
        (item) => activeFilter === 'all' || item.status === activeFilter,
      ),
    [record.items, activeFilter],
  )
  const questionMap = useMemo(
    () => new Map(bank.questions.map((q) => [q.id, q])),
    [bank.questions],
  )
  const branchChildren = useMemo(
    () => childRecords.slice().sort((a, b) => b.finishedAt - a.finishedAt),
    [childRecords],
  )
  const openItem = openId
    ? record.items.find((item) => item.questionId === openId) ?? null
    : null
  const openIndex = openItem
    ? visibleItems.findIndex((item) => item.questionId === openItem.questionId)
    : -1

  const primary = recordPrimaryDisplay(record)
  const breakdown: string[] = []
  if (record.mode === 'recite') {
    breakdown.push(`共 ${counts.total} 题`, `已看 ${counts.viewed} 题`, `未看 ${counts.skipped} 题`)
  } else {
    breakdown.push(`答对 ${counts.correct} 题`, `答错 ${counts.wrong} 题`)
    if (counts.viewed) breakdown.push(`看过答案 ${counts.viewed} 题`)
    if (counts.skipped) breakdown.push(`未答 ${counts.skipped} 题`)
  }

  const chooseFilter = (next: RecordFilter) => {
    setFilter(next)
    setOpenId(null)
  }

  return (
    <div className="page record-detail-page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回题库
        </button>
        <h1>答题情况</h1>
        <div className="head-actions">
          {resumable && onResumeRecord && (
            <button
              className="btn btn-soft btn-sm record-continue-btn"
              onClick={onResumeRecord}
              title="接着上次停下的位置继续这一轮"
            >
              <Play size={15} /> 继续
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onPracticeAgain}>
            <RotateCcw size={15} /> 再练一次
          </button>
          {counts.wrong > 0 && (
            <button
              className="btn btn-primary btn-sm record-replay-btn"
              onClick={() => onPracticeWrong?.()}
              title={`把本轮的 ${counts.wrong} 道错题再练一遍`}
            >
              <GitBranch size={15} /> 错题再练 {counts.wrong}
            </button>
          )}
          <button
            className="icon-btn danger"
            onClick={() => setDeleteOpen(true)}
            aria-label="删除这条练习记录"
            title="删除这条练习记录"
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>

      <section className={`card record-hero record-hero-${record.mode}`}>
        <div className="record-hero-top">
          <span className={`record-mode-badge record-mode-${record.mode}`}>
            {RECORD_MODE_LABEL[record.mode]}
          </span>
          <span className="muted small">{formatDateTime(record.finishedAt)}</span>
        </div>
        <div className="record-hero-main">
          <div className="record-hero-score">
            <span className="record-hero-num">{primary.value}</span>
            <span className="record-hero-unit">{primary.unit}</span>
            <span className="record-hero-label">{primary.label}</span>
          </div>
          <div className="record-hero-info">
            <p>{breakdown.join(' · ')}</p>
            <p className="muted small">
              用时 {formatClockDuration(record.duration)} · {recordConfigText(record)}
            </p>
          </div>
        </div>
      </section>

      {(isWrongReplay(record) || branchChildren.length > 0) && (
        <section className="card record-branch-card">
          {isWrongReplay(record) && (
            <div className="record-branch-line">
              <span className="record-branch-icon" aria-hidden="true">
                <GitBranch size={15} />
              </span>
              <span className="record-branch-text">
                {recordBranchText(record, parentRecord)}
              </span>
              {parentRecord && (
                <button
                  type="button"
                  className="record-branch-link"
                  onClick={() => onOpenRecord?.(parentRecord.id)}
                >
                  查看原练习
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {branchChildren.length > 0 && (
            <div className="record-children">
              <div className="record-children-head">
                <GitBranch size={14} aria-hidden="true" />
                <span>由本轮错题再练（{branchChildren.length}）</span>
              </div>
              <div className="record-children-list">
                {branchChildren.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    className="record-child-row"
                    onClick={() => onOpenRecord?.(child.id)}
                  >
                    <span className="record-child-time">
                      {formatShortDateTime(child.finishedAt)}
                    </span>
                    <span className="record-child-summary">{recordShortSummary(child)}</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="record-filters" role="tablist" aria-label="按作答结果筛选">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={activeFilter === f.key}
            className={`record-filter${activeFilter === f.key ? ' active' : ''}${f.key === 'wrong' ? ' record-filter-wrong' : ''}`}
            onClick={() => chooseFilter(f.key)}
          >
            {f.label}
            <span>{f.count}</span>
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <div className="card record-empty-filter">
          <p>{activeFilter === 'wrong' ? '这一轮没有错题，真棒！' : '没有符合条件的题目'}</p>
          {activeFilter !== 'all' && (
            <button className="btn btn-ghost btn-sm" onClick={() => chooseFilter('all')}>
              查看全部题目
            </button>
          )}
        </div>
      ) : (
        <div className="record-question-list">
          {visibleItems.map((item) => {
            const q = questionMap.get(item.questionId)
            return (
              <div
                key={item.questionId}
                className="card record-question-row"
                role="button"
                tabIndex={0}
                onClick={() => setOpenId(item.questionId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setOpenId(item.questionId)
                  }
                }}
              >
                <span className={`record-q-index record-q-${item.status}`}>{item.number}</span>
                <span className="record-q-body">
                  <span className="record-q-tags">
                    {q && <TypeBadge type={q.type} />}
                    {q?.aiGenerated && q.answer && <AIBadge compact />}
                    <span className={`record-q-status record-q-status-${item.status}`}>
                      <StatusIcon status={item.status} />
                      {recordStatusLabel(item.status, record.mode)}
                    </span>
                  </span>
                  <span className="record-q-stem">
                    {q ? q.stem : '这道题已从题库中删除'}
                  </span>
                  {q && (
                    <span className="record-q-sub muted small">
                      你的答案：{userAnswerLabel(q, item)} · 正确答案：{answerDisplay(q)}
                    </span>
                  )}
                </span>
                <ChevronRight size={16} className="record-q-arrow" aria-hidden="true" />
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={openItem !== null}
        title={
          openItem
            ? `第 ${openItem.number} 题 · ${recordStatusLabel(openItem.status, record.mode)}`
            : ''
        }
        onClose={() => setOpenId(null)}
        wide
        footer={
          openItem ? (
            <>
              <button
                className="btn btn-ghost"
                disabled={openIndex <= 0}
                onClick={() => setOpenId(visibleItems[openIndex - 1].questionId)}
              >
                <ChevronLeft size={16} /> 上一题
              </button>
              <button
                className="btn btn-ghost"
                disabled={openIndex < 0 || openIndex >= visibleItems.length - 1}
                onClick={() => setOpenId(visibleItems[openIndex + 1].questionId)}
              >
                下一题 <ChevronRight size={16} />
              </button>
              <button className="btn btn-primary" onClick={() => setOpenId(null)}>
                关闭
              </button>
            </>
          ) : undefined
        }
      >
        {openItem && <QuestionReview bank={bank} record={record} item={openItem} />}
      </Modal>

      <Modal
        open={deleteOpen}
        title="删除练习记录"
        onClose={() => setDeleteOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                setDeleteOpen(false)
                onDelete()
                toast('已删除这条练习记录', 'ok')
              }}
            >
              删除记录
            </button>
          </>
        }
      >
        <p>删除后无法恢复，确定删除这条练习记录吗？</p>
      </Modal>
    </div>
  )
}
