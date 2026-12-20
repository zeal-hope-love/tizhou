import { useState } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { Bank, Question, QuestionDraft } from '../types'
import { answerDisplay, truncate, uid } from '../lib/utils'
import { Modal } from '../components/Modal'
import { QuestionEditor } from '../components/QuestionEditor'
import { TypeBadge, AIBadge, MissingBadge } from '../components/ui'
import { useToast } from '../components/Toast'

interface Props {
  bank: Bank
  onBack: () => void
  onImportAppend: () => void
  onUpdateBank: (bank: Bank) => void
}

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

export function BankQuestionsPage({ bank, onBack, onImportAppend, onUpdateBank }: Props) {
  const toast = useToast()
  const [editing, setEditing] = useState<{ id: string; draft: QuestionDraft } | null>(null)
  const [deleteQid, setDeleteQid] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | Question['type']>('all')

  const total = bank.questions.length
  const aiCount = bank.questions.filter((q) => q.aiGenerated).length

  const filtered = bank.questions.filter((q) => {
    if (typeFilter !== 'all' && q.type !== typeFilter) return false
    if (search.trim() && !q.stem.toLowerCase().includes(search.trim().toLowerCase())) return false
    return true
  })

  const saveQuestion = (draft: QuestionDraft) => {
    if (!editing) return
    if (editing.id === 'new') {
      const q: Question = {
        ...draft,
        tip: draft.tip ?? '',
        id: uid(),
        aiGenerated: false,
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
          q.id === editing.id ? { ...q, ...draft, tip: draft.tip ?? q.tip } : q,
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

  return (
    <div className="page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回题库
        </button>
        <h1>题目管理</h1>
        <div className="head-actions">
          <button className="btn btn-ghost btn-sm" onClick={onImportAppend}>
            <ArrowDownToLine size={15} /> 追加导入
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() =>
              setEditing({
                id: 'new',
                draft: { ...EMPTY_DRAFT, options: EMPTY_DRAFT.options.map((o) => ({ ...o })) },
              })
            }
          >
            <Plus size={15} /> 添加题目
          </button>
        </div>
      </div>

      <p className="muted small bank-subline">
        {bank.name} · 共 {total} 题 · 搜索、添加、编辑、导入
      </p>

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
          <Sparkles size={13} /> 标注「AI」的题目由 Agent 生成或校对，仅供参考，请以教材和老师讲解为准。
        </p>
      )}

      {/* 编辑题目 */}
      {editing && (
        <QuestionEditor
          title={editing.id === 'new' ? '添加题目' : '编辑题目'}
          initial={editing.draft}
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
    </div>
  )
}
