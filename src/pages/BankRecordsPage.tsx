import { ArrowLeft, ChevronRight, Eye, GitBranch, PenLine, Play, Timer } from 'lucide-react'
import type { Bank, PracticeRecord, RecordFilter } from '../types'
import { formatShortDateTime } from '../lib/utils'
import { formatClockDuration } from '../lib/study'
import {
  RECORD_MODE_LABEL,
  isWrongReplay,
  recordBranchText,
  recordConfigText,
  recordCounts,
  recordShortSummary,
} from '../lib/records'

interface Props {
  bank: Bank
  records: PracticeRecord[]
  onOpenRecord: (record: PracticeRecord, filter?: RecordFilter) => void
  /** 把这一轮的错题直接再练一遍（新开一条分支记录） */
  onWrongReplay?: (record: PracticeRecord) => void
  /** 正停在半路的那条答题 / 背题记录：接着上次的位置继续 */
  resumableRecordId?: string | null
  onResumeRecord?: (record: PracticeRecord) => void
  onBack: () => void
}

export function BankRecordsPage({
  bank,
  records,
  onOpenRecord,
  onWrongReplay,
  resumableRecordId,
  onResumeRecord,
  onBack,
}: Props) {
  const bankRecords = records
    .filter((record) => record.bankId === bank.id)
    .slice()
    .sort((a, b) => b.finishedAt - a.finishedAt)
  const recordById = new Map(records.map((record) => [record.id, record]))

  return (
    <div className="page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回题库
        </button>
        <h1>练习记录</h1>
        <span className="muted small bank-head-name">{bank.name}</span>
      </div>

      <div className="section-title-row">
        <h2>全部记录</h2>
        <span className="muted small">
          {bankRecords.length
            ? `共 ${bankRecords.length} 轮 · 点击任一记录查看答题情况`
            : '点进练习就会留下记录'}
        </span>
      </div>

      {bankRecords.length === 0 ? (
        <div className="card record-empty">还没有练习记录，去开始一次练习吧。</div>
      ) : (
        <div className="record-list">
          {bankRecords.map((record) => {
            const counts = recordCounts(record)
            const wrongCount = record.mode === 'recite' ? 0 : counts.wrong
            const parentRecord = record.parentRecordId
              ? recordById.get(record.parentRecordId) ?? null
              : null
            return (
              <div
                key={record.id}
                className="card record-row"
                role="button"
                tabIndex={0}
                onClick={() => onOpenRecord(record)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onOpenRecord(record)
                  }
                }}
              >
                <span className={`record-mode-badge record-mode-${record.mode}`}>
                  {record.mode === 'answer' ? (
                    <PenLine size={13} />
                  ) : record.mode === 'recite' ? (
                    <Eye size={13} />
                  ) : (
                    <Timer size={13} />
                  )}
                  {RECORD_MODE_LABEL[record.mode]}
                </span>
                <span className="record-row-main">
                  <span className="record-row-title-row">
                    <span className="record-row-title">{recordShortSummary(record)}</span>
                    {isWrongReplay(record) && (
                      <span className="record-branch-tag" title="由「错题再练」分支产生">
                        <GitBranch size={11} aria-hidden="true" />
                        {recordBranchText(record, parentRecord)}
                      </span>
                    )}
                  </span>
                  <span className="record-row-sub muted small">
                    {formatShortDateTime(record.finishedAt)} · 用时{' '}
                    {formatClockDuration(record.duration)} · {recordConfigText(record)}
                  </span>
                </span>
                <span className="record-row-side">
                  {onResumeRecord && resumableRecordId === record.id && (
                    <button
                      type="button"
                      className="record-continue-chip"
                      title="接着上次停下的位置继续这一轮"
                      onClick={(e) => {
                        e.stopPropagation()
                        onResumeRecord(record)
                      }}
                    >
                      <Play size={11} aria-hidden="true" />
                      继续
                    </button>
                  )}
                  {wrongCount > 0 && (
                    <button
                      type="button"
                      className="badge badge-wrong record-wrong-btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenRecord(record, 'wrong')
                      }}
                    >
                      错题 {wrongCount}
                    </button>
                  )}
                  {wrongCount > 0 && onWrongReplay && (
                    <button
                      type="button"
                      className="record-replay-chip"
                      title={`把这一轮的 ${wrongCount} 道错题再练一遍`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onWrongReplay(record)
                      }}
                    >
                      <GitBranch size={12} aria-hidden="true" />
                      再练
                    </button>
                  )}
                  <ChevronRight size={16} className="record-chevron" aria-hidden="true" />
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
