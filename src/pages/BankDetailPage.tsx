import { useState, type ReactNode } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Eye,
  History,
  Pencil,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react'
import type {
  AISettings,
  Bank,
  PracticeConfig,
  PracticeProgress,
  Question,
  QuestionDraft,
} from '../types'
import {
  accuracyOf,
  answerDisplay,
  formatDate,
  isObjective,
  truncate,
  uid,
} from '../lib/utils'
import { fillMissingAnswers } from '../lib/ai'
import { Modal } from '../components/Modal'
import { QuestionEditor } from '../components/QuestionEditor'
import { TypeBadge, AIBadge, MissingBadge, Progress } from '../components/ui'
import { useToast } from '../components/Toast'

interface Props {
  bank: Bank
  settings: AISettings
  progress?: PracticeProgress
  onBack: () => void
  onStart: (config: PracticeConfig) => void
  onResume: () => void
  onClearProgress: () => void
  onImportAppend: () => void
  onUpdateBank: (bank: Bank) => void
  onDeleteBank: () => void
}

type Mode = 'answer' | 'recite' | 'exam'
type Scope = 'all' | 'unseen' | 'wrong'

const EMPTY_DRAFT: QuestionDraft = {
  type: 'single',
  stem: '',
  options: [
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ],
  answer: '',
  explanation: '',
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function BankDetailPage({
  bank,
  settings,
  progress,
  onBack,
  onStart,
  onResume,
  onClearProgress,
  onImportAppend,
  onUpdateBank,
  onDeleteBank,
}: Props) {
  const toast = useToast()
  const [mode, setMode] = useState<Mode | null>(null)
  const [scope, setScope] = useState<Scope>('all')
  const [order, setOrder] = useState<'seq' | 'random'>('seq')
  const [shuffleOptions, setShuffleOptions] = useState(true)
  const [examCount, setExamCount] = useState(20)
  const [examMinutes, setExamMinutes] = useState(30)
  const [editing, setEditing] = useState<{ id: string; draft: QuestionDraft } | null>(null)
  const [deleteQid, setDeleteQid] = useState<string | null>(null)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(bank.name)
  const [deleteBankOpen, setDeleteBankOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | Question['type']>('all')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiProgress, setAiProgress] = useState({ done: 0, total: 0 })

  const total = bank.questions.length
  const seen = bank.questions.filter((q) => q.seenCount > 0).length
  const wrong = bank.questions.filter((q) => q.wrong).length
  const aiCount = bank.questions.filter((q) => q.aiGenerated).length
  const missing = bank.questions.filter((q) => !q.answer)
  const objectiveCount = bank.questions.filter((q) => isObjective(q.type)).length

  const resumeTotal = progress
    ? progress.queueIds.filter((id) => bank.questions.some((q) => q.id === id)).length
    : 0
  const resumeIndex = progress
    ? Math.min(progress.index + 1, Math.max(1, resumeTotal))
    : 0

  const filtered = bank.questions.filter((q) => {
    if (typeFilter !== 'all' && q.type !== typeFilter) return false
    if (search.trim() && !q.stem.toLowerCase().includes(search.trim().toLowerCase())) return false
    return true
  })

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

  const saveQuestion = (draft: QuestionDraft, aiUsed: boolean) => {
    if (!editing) return
    if (editing.id === 'new') {
      const q: Question = {
        ...draft,
        id: uid(),
        aiGenerated: aiUsed,
        seenCount: 0,
        correctCount: 0,
        wrong: false,
      }
      onUpdateBank({ ...bank, questions: [...bank.questions, q], updatedAt: Date.now() })
      toast('已添加题目', 'ok')
    } else {
      onUpdateBank({
        ...bank,
        updatedAt: Date.now(),
        questions: bank.questions.map((q) =>
          q.id === editing.id ? { ...q, ...draft, aiGenerated: aiUsed || q.aiGenerated } : q,
        ),
      })
      toast('已保存修改', 'ok')
    }
    setEditing(null)
  }

  const removeQuestion = () => {
    if (!deleteQid) return
    onUpdateBank({
      ...bank,
      updatedAt: Date.now(),
      questions: bank.questions.filter((q) => q.id !== deleteQid),
    })
    setDeleteQid(null)
    toast('已删除题目', 'ok')
  }

  const handleAIFill = async () => {
    if (!missing.length) return
    setAiBusy(true)
    setAiProgress({ done: 0, total: missing.length })
    try {
      const { results, errors } = await fillMissingAnswers(
        settings,
        missing.map((q) => ({
          id: q.id,
          type: q.type,
          stem: q.stem,
          options: q.options,
          answer: q.answer,
        })),
        (done, totalCount) => setAiProgress({ done, total: totalCount }),
      )
      if (results.length) {
        const byId = new Map(results.map((r) => [r.id, r]))
        const questions = bank.questions.map((q) => {
          const hit = byId.get(q.id)
          if (!hit) return q
          return {
            ...q,
            answer: hit.answer,
            explanation: hit.explanation || q.explanation,
            type: hit.type ?? q.type,
            aiGenerated: true,
          }
        })
        onUpdateBank({ ...bank, questions, updatedAt: Date.now() })
        toast(`AI 已补全 ${results.length} 道题，仅供参考`, 'ok')
      }
      if (errors.length) toast(errors[0], 'err')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI 补全失败', 'err')
    } finally {
      setAiBusy(false)
    }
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
      key: 'answer',
      title: '答题练习',
      desc: '顺序或随机刷题，即时判分，自动收录错题',
      icon: <PenLine size={20} />,
    },
    {
      key: 'recite',
      title: '背题模式',
      desc: '答案直接展示，逐题过一遍，支持隐藏自测',
      icon: <Eye size={20} />,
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
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 全部题库
        </button>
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

      <div className="bank-stat-row">
        <div className="bank-stat card">
          <span className="bank-stat-num">{total}</span>
          <span className="muted small">总题数</span>
        </div>
        <div className="bank-stat card">
          <span className="bank-stat-num">{seen}</span>
          <span className="muted small">已练题数</span>
        </div>
        <div className="bank-stat card">
          <span className="bank-stat-num">{accuracyOf(bank.questions)}%</span>
          <span className="muted small">正确率</span>
        </div>
        <div className="bank-stat card">
          <span className="bank-stat-num text-err">{wrong}</span>
          <span className="muted small">错题</span>
        </div>
        <div className="bank-stat card">
          <span className="bank-stat-num text-ai">{aiCount}</span>
          <span className="muted small">AI 补全</span>
        </div>
      </div>

      <Progress value={total ? (seen / total) * 100 : 0} />
      <p className="muted small">
        进度 {seen} / {total} · 客观题 {objectiveCount} 题 · 更新于 {formatDate(bank.updatedAt)}
      </p>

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

      <div className="section-title-row">
        <h2>题目管理</h2>
        <div className="head-actions">
          {missing.length > 0 && (
            <button className="btn btn-soft btn-sm" onClick={handleAIFill} disabled={aiBusy}>
              <Sparkles size={15} />
              {aiBusy
                ? `AI 补全中 ${aiProgress.done}/${aiProgress.total}`
                : `AI 补全缺答案（${missing.length}）`}
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={onImportAppend}>
            <ArrowDownToLine size={15} /> 追加导入
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setEditing({ id: 'new', draft: { ...EMPTY_DRAFT, options: EMPTY_DRAFT.options.map((o) => ({ ...o })) } })}
          >
            <Plus size={15} /> 添加题目
          </button>
        </div>
      </div>

      <div className="list-toolbar">
        <div className="search-box">
          <Search size={16} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索题目…"
          />
        </div>
        <select
          className="filter-select"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | Question['type'])}
        >
          <option value="all">全部题型</option>
          <option value="single">单选题</option>
          <option value="multiple">多选题</option>
          <option value="judge">判断题</option>
          <option value="fill">填空题</option>
          <option value="short">简答题</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="card empty-bank">
          <p>{total ? '没有匹配的题目' : '题库还是空的，导入或手动添加题目吧'}</p>
        </div>
      ) : (
        <div className="question-list">
          {filtered.map((q, i) => (
            <div className="card question-row" key={q.id}>
              <div className="question-row-main">
                <div className="draft-badges">
                  <span className="draft-index">{i + 1}</span>
                  <TypeBadge type={q.type} />
                  {q.aiGenerated && <AIBadge compact />}
                  {!q.answer && <MissingBadge />}
                  {q.wrong && <span className="badge badge-wrong">错题</span>}
                </div>
                <p className="question-row-stem">{truncate(q.stem, 110)}</p>
                <p className="muted small">
                  答案：{q.answer ? truncate(answerDisplay(q), 80) : '暂无'}
                  {q.seenCount > 0 && ` · 已练 ${q.seenCount} 次 · 答对 ${q.correctCount} 次`}
                </p>
              </div>
              <div className="draft-actions">
                <button
                  className="icon-btn"
                  aria-label="编辑"
                  onClick={() => setEditing({ id: q.id, draft: { ...q } })}
                >
                  <Pencil size={16} />
                </button>
                <button
                  className="icon-btn danger"
                  aria-label="删除"
                  onClick={() => setDeleteQid(q.id)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {aiCount > 0 && (
        <p className="footnote">
          <Sparkles size={13} /> 标注「AI 生成」的答案为模型补全结果，仅供参考，请以教材和老师讲解为准。
        </p>
      )}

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

      {/* 编辑题目 */}
      {editing && (
        <QuestionEditor
          title={editing.id === 'new' ? '添加题目' : '编辑题目'}
          initial={editing.draft}
          settings={settings}
          onClose={() => setEditing(null)}
          onSave={saveQuestion}
        />
      )}

      {/* 删除单题 */}
      <Modal
        open={deleteQid !== null}
        title="删除题目"
        onClose={() => setDeleteQid(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteQid(null)}>
              取消
            </button>
            <button className="btn btn-danger" onClick={removeQuestion}>
              删除
            </button>
          </>
        }
      >
        <p>删除后无法恢复，确定删除这道题吗？</p>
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
