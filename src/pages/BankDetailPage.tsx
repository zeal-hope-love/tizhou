import { useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpFromLine,
  ChevronRight,
  Eye,
  GitBranch,
  History,
  House,
  ListChecks,
  Pencil,
  PenLine,
  Play,
  Timer,
  Trash2,
} from 'lucide-react'
import type {
  Bank,
  PracticeConfig,
  PracticeProgress,
  PracticeRecord,
  RecordFilter,
} from '../types'
import { accuracyOf, formatDate, formatShortDateTime, isObjective } from '../lib/utils'
import {
  RECORD_MODE_LABEL,
  isWrongReplay,
  recordBranchText,
  recordCounts,
  recordShortSummary,
} from '../lib/records'
import { Modal } from '../components/Modal'

interface Props {
  bank: Bank
  progress?: PracticeProgress
  /** 该题库的练习记录（按完成时间倒序） */
  records: PracticeRecord[]
  onOpenRecord: (record: PracticeRecord, filter?: RecordFilter) => void
  /** 把这一轮的错题直接再练一遍（新开一条分支记录） */
  onWrongReplay?: (record: PracticeRecord) => void
  /** 正停在半路的那条答题 / 背题记录：接着上次的位置继续 */
  resumableRecordId?: string | null
  onResumeRecord?: (record: PracticeRecord) => void
  onOpenRecords: () => void
  onOpenQuestions: () => void
  onBack: () => void
  /** 直接回到根目录（我的题库） */
  onHome: () => void
  onStart: (config: PracticeConfig) => void
  onResume: () => void
  onClearProgress: () => void
  onUpdateBank: (bank: Bank) => void
  onDeleteBank: () => void
}

type Mode = 'answer' | 'recite' | 'exam'
type Scope = 'all' | 'unseen' | 'wrong'

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function BankDetailPage({
  bank,
  progress,
  records,
  onOpenRecord,
  onWrongReplay,
  resumableRecordId,
  onResumeRecord,
  onOpenRecords,
  onOpenQuestions,
  onBack,
  onHome,
  onStart,
  onResume,
  onClearProgress,
  onUpdateBank,
  onDeleteBank,
}: Props) {
  const [mode, setMode] = useState<Mode | null>(null)
  const [scope, setScope] = useState<Scope>('all')
  const [order, setOrder] = useState<'seq' | 'random'>('seq')
  const [shuffleOptions, setShuffleOptions] = useState(true)
  const [examCount, setExamCount] = useState(20)
  const [examMinutes, setExamMinutes] = useState(30)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(bank.name)
  const [deleteBankOpen, setDeleteBankOpen] = useState(false)

  const total = bank.questions.length
  const seen = bank.questions.filter((q) => q.seenCount > 0).length
  const wrong = bank.questions.filter((q) => q.wrong).length
  const aiCount = bank.questions.filter((q) => q.aiGenerated).length
  const objectiveCount = bank.questions.filter((q) => isObjective(q.type)).length
  const progressPct = total ? Math.round((seen / total) * 100) : 0
  const bankRecords = records
    .filter((record) => record.bankId === bank.id)
    .slice()
    .sort((a, b) => b.finishedAt - a.finishedAt)
  const shownRecords = bankRecords.slice(0, 2)
  const recordById = new Map(records.map((record) => [record.id, record]))
  const wrongCountOf = (record: PracticeRecord) =>
    record.mode === 'recite' ? 0 : recordCounts(record).wrong

  const resumeTotal = progress
    ? progress.queueIds.filter((id) => bank.questions.some((q) => q.id === id)).length
    : 0
  const resumeIndex = progress
    ? Math.min(progress.index + 1, Math.max(1, resumeTotal))
    : 0

  const scopeCount = (s: Scope): number =>
    s === 'all'
      ? total
      : s === 'unseen'
        ? bank.questions.filter((q) => q.seenCount === 0).length
        : wrong

  const openMode = (m: Mode) => {
    setMode(m)
    setScope('all')
    setOrder(m === 'exam' ? 'random' : 'seq')
    setShuffleOptions(m === 'answer')
    setExamCount(Math.max(1, Math.min(20, total)))
    setExamMinutes(30)
  }

  const start = () => {
    if (!mode) return
    const config: PracticeConfig = {
      mode,
      order,
      scope,
      shuffleOptions,
      examCount: Math.min(examCount, Math.max(1, total)),
      examMinutes,
    }
    setMode(null)
    onStart(config)
  }

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(bank, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${bank.name}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const modeCards: { key: Mode; title: string; desc: string; icon: ReactNode }[] = [
    {
      key: 'recite',
      title: '背题模式',
      desc: '答案直接展示，逐题过一遍，支持隐藏自测',
      icon: <Eye size={20} />,
    },
    {
      key: 'answer',
      title: '答题练习',
      desc: '顺序或随机刷题，即时判分，自动收录错题',
      icon: <PenLine size={20} />,
    },
    {
      key: 'exam',
      title: '模拟考试',
      desc: '随机抽题打乱顺序，限时作答，自动评分',
      icon: <Timer size={20} />,
    },
  ]

  return (
    <div className="page">
      <div className="page-head bank-detail-head">
        <div className="bank-detail-nav">
          <button className="btn btn-ghost" onClick={onBack}>
            <ArrowLeft size={16} /> 返回上一级
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onHome}
            aria-label="返回我的题库（根目录）"
            title="返回我的题库（根目录）"
          >
            <House size={17} />
          </button>
        </div>
        <h1 className="bank-detail-title">{bank.name}</h1>
        <div className="head-actions">
          <button className="icon-btn" onClick={() => setRenameOpen(true)} aria-label="重命名">
            <Pencil size={17} />
          </button>
          <button className="icon-btn" onClick={exportJson} aria-label="导出 JSON">
            <ArrowUpFromLine size={17} />
          </button>
          <button
            className="icon-btn danger"
            onClick={() => setDeleteBankOpen(true)}
            aria-label="删除题库"
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>

      <section className="card bank-overview">
        <div className="bank-overview-main">
          <div
            className="bank-ring"
            style={{
              background: `conic-gradient(var(--accent) ${progressPct}%, var(--ring-track) 0)`,
            }}
            aria-hidden="true"
          >
            <div className="bank-ring-inner">
              <strong>{progressPct}%</strong>
              <span>已练</span>
            </div>
          </div>
          <div className="bank-overview-text">
            <span className="bank-overview-kicker">练习进度</span>
            <strong className="bank-overview-count">
              {seen}
              <em> / {total} 题</em>
            </strong>
            <p className="muted small">
              还剩 {Math.max(0, total - seen)} 题 · 客观题 {objectiveCount} 题 · 更新于{' '}
              {formatDate(bank.updatedAt)}
            </p>
          </div>
          <div className="bank-overview-metrics">
            <div className="bank-metric">
              <strong>{accuracyOf(bank.questions)}%</strong>
              <span>正确率</span>
            </div>
            <div className="bank-metric">
              <strong className="text-err">{wrong}</strong>
              <span>错题</span>
            </div>
            <div className="bank-metric">
              <strong className="text-ai">{aiCount}</strong>
              <span>AI 整理</span>
            </div>
          </div>
        </div>
      </section>

      {progress && resumeTotal > 0 && (
        <div className="card resume-card">
          <div className="resume-main">
            <span className="resume-icon">
              <History size={18} />
            </span>
            <div>
              <strong>
                继续上次
                {progress.mode === 'recite'
                  ? '背题'
                  : progress.mode === 'exam'
                    ? '模拟考试'
                    : '答题'}
              </strong>
              <p className="muted small">
                上次到第 {resumeIndex} / {resumeTotal} 题 · {formatDate(progress.updatedAt)}
                {progress.mode === 'exam' &&
                  progress.config.examMinutes > 0 &&
                  progress.remainingSeconds !== undefined && (
                    <> · 剩余 {formatClock(progress.remainingSeconds)}</>
                  )}
              </p>
            </div>
          </div>
          <div className="result-actions">
            <button className="btn btn-ghost btn-sm" onClick={onClearProgress}>
              忽略
            </button>
            <button className="btn btn-primary btn-sm" onClick={onResume}>
              继续练习
            </button>
          </div>
        </div>
      )}

      <div className="mode-grid">
        {modeCards.map((card) => (
          <button
            key={card.key}
            className="card mode-card"
            onClick={() => openMode(card.key)}
            disabled={!total}
          >
            <span className="mode-icon">{card.icon}</span>
            <h3>{card.title}</h3>
            <p>{card.desc}</p>
            <span className="mode-go">开始 →</span>
          </button>
        ))}
      </div>

      <section className="record-section" id="bank-records">
        <div className="section-title-row">
          <h2>练习记录</h2>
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
            {shownRecords.map((record) => {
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
                      {formatShortDateTime(record.finishedAt)}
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
                    {wrongCountOf(record) > 0 && onWrongReplay && (
                      <button
                        type="button"
                        className="record-replay-chip"
                        title={`把这一轮的 ${wrongCountOf(record)} 道错题再练一遍`}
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
            <button className="btn btn-ghost btn-block bank-records-more" onClick={onOpenRecords}>
              显示更多（共 {bankRecords.length} 条）
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </section>

      <button className="card bank-questions-entry" onClick={onOpenQuestions}>
        <span className="bank-questions-entry-icon">
          <ListChecks size={18} />
        </span>
        <span className="bank-questions-entry-text">
          <strong>题目管理</strong>
          <span className="muted small">共 {total} 题 · 搜索、添加、编辑、导入</span>
        </span>
        <ChevronRight size={17} className="bank-questions-entry-go" aria-hidden="true" />
      </button>

      {/* 模式配置 */}
      <Modal
        open={mode !== null}
        title={
          mode === 'answer' ? '开始答题练习' : mode === 'recite' ? '开始背题' : '开始模拟考试'
        }
        onClose={() => setMode(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setMode(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={start}
              disabled={
                total === 0 ||
                (mode !== 'exam' && scopeCount(scope) === 0) ||
                (mode === 'exam' && examCount < 1)
              }
            >
              开始
            </button>
          </>
        }
      >
        {mode === 'answer' && (
          <div className="modal-form">
            <div className="field">
              <span>练习范围</span>
              <div className="radio-row">
                {(
                  [
                    ['all', `全部题目（${scopeCount('all')}）`],
                    ['unseen', `未练题（${scopeCount('unseen')}）`],
                    ['wrong', `错题（${scopeCount('wrong')}）`],
                  ] as [Scope, string][]
                ).map(([value, label]) => (
                  <label key={value} className="radio">
                    <input
                      type="radio"
                      checked={scope === value}
                      onChange={() => setScope(value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
            <div className="field">
              <span>题目顺序</span>
              <div className="radio-row">
                <label className="radio">
                  <input
                    type="radio"
                    checked={order === 'seq'}
                    onChange={() => setOrder('seq')}
                  />
                  按题库顺序
                </label>
                <label className="radio">
                  <input
                    type="radio"
                    checked={order === 'random'}
                    onChange={() => setOrder('random')}
                  />
                  随机打乱题目
                </label>
              </div>
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
              />
              打乱选项顺序（选项会重新编号 A/B/C/D）
            </label>
            {scopeCount(scope) === 0 && (
              <p className="text-err small">当前范围没有题目，请切换范围</p>
            )}
          </div>
        )}

        {mode === 'recite' && (
          <div className="modal-form">
            <div className="field">
              <span>浏览顺序</span>
              <div className="radio-row">
                <label className="radio">
                  <input
                    type="radio"
                    checked={order === 'seq'}
                    onChange={() => setOrder('seq')}
                  />
                  按顺序
                </label>
                <label className="radio">
                  <input
                    type="radio"
                    checked={order === 'random'}
                    onChange={() => setOrder('random')}
                  />
                  随机顺序
                </label>
              </div>
            </div>
            <p className="muted small">共 {total} 题，答案会直接显示，可随时隐藏自测。</p>
          </div>
        )}

        {mode === 'exam' && (
          <div className="modal-form">
            <div className="form-row form-row-2">
              <label className="field">
                <span>抽题数量（最多 {Math.max(1, total)} 题）</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, total)}
                  value={examCount}
                  onChange={(e) => setExamCount(Number(e.target.value) || 1)}
                />
              </label>
              <label className="field">
                <span>考试时长</span>
                <select
                  value={examMinutes}
                  onChange={(e) => setExamMinutes(Number(e.target.value))}
                >
                  <option value={10}>10 分钟</option>
                  <option value={30}>30 分钟</option>
                  <option value={60}>60 分钟</option>
                  <option value={0}>不限时</option>
                </select>
              </label>
            </div>
            <p className="muted small">
              题目将从题库中随机抽取并打乱顺序，交卷后自动评分并记录错题。
            </p>
          </div>
        )}
      </Modal>

      {/* 重命名 */}
      <Modal
        open={renameOpen}
        title="重命名题库"
        onClose={() => setRenameOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRenameOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!renameValue.trim()}
              onClick={() => {
                onUpdateBank({ ...bank, name: renameValue.trim(), updatedAt: Date.now() })
                setRenameOpen(false)
              }}
            >
              保存
            </button>
          </>
        }
      >
        <label className="field">
          <span>题库名称</span>
          <input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
          />
        </label>
      </Modal>

      {/* 删除题库 */}
      <Modal
        open={deleteBankOpen}
        title="删除题库"
        onClose={() => setDeleteBankOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteBankOpen(false)}>
              取消
            </button>
            <button className="btn btn-danger" onClick={onDeleteBank}>
              删除题库
            </button>
          </>
        }
      >
        <p>
          确定删除「{bank.name}」吗？题库中的 {total} 道题和练习记录都会被清空，且无法恢复。
        </p>
      </Modal>
    </div>
  )
}
