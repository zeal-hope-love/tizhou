import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { QOption, QType, QuestionDraft } from '../types'
import { TYPE_LABEL, sanitizeAnswer } from '../lib/utils'
import { Modal } from './Modal'
import { useToast } from './Toast'

interface Props {
  title: string
  initial: QuestionDraft
  onClose: () => void
  onSave: (draft: QuestionDraft) => void
}

const TYPE_OPTIONS: QType[] = ['single', 'multiple', 'judge', 'fill', 'short']

export function QuestionEditor({ title, initial, onClose, onSave }: Props) {
  const toast = useToast()
  const [type, setType] = useState<QType>(initial.type)
  const [stem, setStem] = useState(initial.stem)
  const [options, setOptions] = useState<QOption[]>(initial.options)
  const [answer, setAnswer] = useState(initial.answer)
  const [explanation, setExplanation] = useState(initial.explanation)
  const [tip, setTip] = useState(initial.tip ?? '')

  const isChoice = type === 'single' || type === 'multiple'

  const toggleAnswerKey = (key: string) => {
    if (type === 'single') {
      setAnswer(answer === key ? '' : key)
      return
    }
    const letters = new Set(answer.split(''))
    if (letters.has(key)) letters.delete(key)
    else letters.add(key)
    setAnswer(Array.from(letters).sort().join(''))
  }

  const addOption = () => {
    const used = new Set(options.map((o) => o.key))
    const key = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].find((k) => !used.has(k))
    if (!key) {
      toast('最多支持 8 个选项', 'err')
      return
    }
    setOptions([...options, { key, text: '' }])
  }

  const removeOption = (key: string) => {
    setOptions(options.filter((o) => o.key !== key))
    setAnswer(answer.split('').filter((l) => l !== key).join(''))
  }

  const handleSave = () => {
    const cleanStem = stem.trim()
    if (!cleanStem) {
      toast('题目内容不能为空', 'err')
      return
    }
    const cleanOptions = options
      .map((o) => ({ ...o, text: o.text.trim() }))
      .filter((o) => o.text)
    if (isChoice && cleanOptions.length < 2) {
      toast('选择题至少需要 2 个选项', 'err')
      return
    }
    const cleanAnswer = sanitizeAnswer(answer, type)
    onSave({
      type,
      stem: cleanStem,
      options: cleanOptions,
      answer: cleanAnswer,
      explanation: explanation.trim(),
      tip: tip.trim(),
    })
  }

  return (
    <Modal
      open
      wide
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            保存
          </button>
        </>
      }
    >
      <div className="editor-form">
        <label className="field">
          <span>题型</span>
          <select value={type} onChange={(e) => setType(e.target.value as QType)}>
            {TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>题目</span>
          <textarea
            rows={3}
            value={stem}
            onChange={(e) => setStem(e.target.value)}
            placeholder="请输入题干内容"
          />
        </label>

        {isChoice && (
          <div className="field">
            <span>选项</span>
            <div className="option-editor">
              {options.map((opt) => (
                <div className="option-edit-row" key={opt.key}>
                  <span className="option-key">{opt.key}</span>
                  <input
                    value={opt.text}
                    onChange={(e) =>
                      setOptions(
                        options.map((o) =>
                          o.key === opt.key ? { ...o, text: e.target.value } : o,
                        ),
                      )
                    }
                    placeholder={`选项 ${opt.key}`}
                  />
                  <button
                    className="icon-btn danger"
                    onClick={() => removeOption(opt.key)}
                    aria-label="删除选项"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <button className="btn btn-ghost btn-sm" onClick={addOption}>
                <Plus size={15} /> 添加选项
              </button>
            </div>
          </div>
        )}

        <div className="field">
          <span>答案</span>
          {isChoice ? (
            <div className="chip-row">
              {options.map((opt) => (
                <button
                  key={opt.key}
                  className={`chip ${
                    answer.includes(opt.key) ? 'chip-active' : ''
                  }`}
                  onClick={() => toggleAnswerKey(opt.key)}
                >
                  {opt.key}
                </button>
              ))}
              {!options.length && <span className="muted">请先添加选项</span>}
            </div>
          ) : type === 'judge' ? (
            <div className="chip-row">
              {['对', '错'].map((v) => (
                <button
                  key={v}
                  className={`chip ${answer === v ? 'chip-active' : ''}`}
                  onClick={() => setAnswer(v)}
                >
                  {v}
                </button>
              ))}
            </div>
          ) : type === 'fill' ? (
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="填写参考答案"
            />
          ) : (
            <textarea
              rows={3}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="填写参考答案"
            />
          )}
        </div>

        <label className="field">
          <span>解析（可选）</span>
          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="补充答案解析，帮助理解"
          />
        </label>

        <label className="field">
          <span>记忆技巧（可选）</span>
          <textarea
            rows={2}
            value={tip}
            onChange={(e) => setTip(e.target.value)}
            placeholder="口诀、联想或易错点，背题时会单独展示"
          />
        </label>
      </div>
    </Modal>
  )
}
