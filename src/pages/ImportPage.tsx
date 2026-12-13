import { useRef, useState } from 'react'
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import type { AISettings, Bank, Folder, QuestionDraft } from '../types'
import { answerDisplay, TYPE_LABEL, truncate, uid } from '../lib/utils'
import { parseFile } from '../lib/parse'
import { fillMissingAnswers } from '../lib/ai'
import { QuestionEditor } from '../components/QuestionEditor'
import { TypeBadge, AIBadge, MissingBadge } from '../components/ui'
import { useToast } from '../components/Toast'

interface DraftItem extends QuestionDraft {
  id: string
  aiGenerated: boolean
}

interface Props {
  bank?: Bank
  settings: AISettings
  folders: Folder[]
  onBack: () => void
  onSaveNew: (
    name: string,
    questions: (QuestionDraft & { aiGenerated?: boolean })[],
    folderId?: string,
  ) => void
  onAppend: (bankId: string, questions: (QuestionDraft & { aiGenerated?: boolean })[]) => void
  onOpenSettings: () => void
}

function downloadTemplate() {
  const rows = [
    ['题型', '题目', '选项A', '选项B', '选项C', '选项D', '答案', '解析'],
    ['单选题', '示例：以下哪个是编程语言？', 'Python', 'HTML', 'CSS', 'HTTP', 'A', 'Python 是编程语言。'],
    ['多选题', '示例：以下属于关系型数据库的是？', 'MySQL', 'PostgreSQL', 'MongoDB', 'Redis', 'AB', 'MySQL 与 PostgreSQL 为关系型数据库。'],
    ['判断题', '示例：HTTP 是无状态协议。', '', '', '', '', '对', 'HTTP 本身不保存请求状态。'],
    ['填空题', '示例：IPv4 地址长度为 ____ 位。', '', '', '', '', '32', ''],
    ['简答题', '示例：简述 TCP 三次握手的过程。', '', '', '', '', '客户端发送 SYN，服务器回复 SYN+ACK，客户端回复 ACK。', ''],
  ]
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = [
    { wch: 10 }, { wch: 50 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 40 },
  ]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, '题库')
  XLSX.writeFile(workbook, '题舟-题库导入模板.xlsx')
}

export function ImportPage({
  bank,
  settings,
  folders,
  onBack,
  onSaveNew,
  onAppend,
  onOpenSettings,
}: Props) {
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [parsing, setParsing] = useState(false)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<DraftItem[]>([])
  const [bankName, setBankName] = useState(bank?.name ?? '')
  const [folderId, setFolderId] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiProgress, setAiProgress] = useState({ done: 0, total: 0 })
  const [dragOver, setDragOver] = useState(false)

  const missingCount = drafts.filter((d) => !d.answer).length
  const aiCount = drafts.filter((d) => d.aiGenerated).length
  const inReview = drafts.length > 0

  const handleFile = async (file: File) => {
    setParsing(true)
    setError('')
    try {
      const result = await parseFile(file)
      const items: DraftItem[] = result.questions.map((q) => ({
        ...q,
        id: uid(),
        aiGenerated: false,
      }))
      setDrafts(items)
      if (!bank && !bankName.trim()) {
        setBankName(result.sourceName.replace(/\.[^.]+$/, ''))
      }
      if (result.warnings.length) toast(result.warnings[0], 'info')
      toast(`已识别 ${items.length} 道题`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : '文件解析失败')
    } finally {
      setParsing(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleFile(file)
  }

  const handleAI = async () => {
    const targets = drafts.filter((d) => !d.answer)
    if (!targets.length) {
      toast('所有题目都已有答案', 'info')
      return
    }
    setAiBusy(true)
    setAiProgress({ done: 0, total: targets.length })
    try {
      const { results, errors } = await fillMissingAnswers(
        settings,
        targets.map((d) => ({
          id: d.id,
          type: d.type,
          stem: d.stem,
          options: d.options,
          answer: d.answer,
        })),
        (done, total) => setAiProgress({ done, total }),
      )
      if (results.length) {
        const byId = new Map(results.map((r) => [r.id, r]))
        setDrafts((prev) =>
          prev.map((d) => {
            const hit = byId.get(d.id)
            if (!hit) return d
            return {
              ...d,
              answer: hit.answer,
              explanation: hit.explanation || d.explanation,
              type: hit.type ?? d.type,
              aiGenerated: true,
            }
          }),
        )
        toast(`AI 已补全 ${results.length} 道题的答案，仅供参考`, 'ok')
      }
      if (errors.length && !results.length) {
        toast(errors[0], 'err')
      } else if (errors.length) {
        toast(`${errors.length} 批请求失败：${errors[0]}`, 'err')
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI 补全失败', 'err')
    } finally {
      setAiBusy(false)
    }
  }

  const handleSave = () => {
    if (!drafts.length) return
    if (!bank && !bankName.trim()) {
      toast('请填写题库名称', 'err')
      return
    }
    const questions = drafts.map((d) => ({
      type: d.type,
      stem: d.stem,
      options: d.options,
      answer: d.answer,
      explanation: d.explanation,
      aiGenerated: d.aiGenerated,
    }))
    if (bank) onAppend(bank.id, questions)
    else onSaveNew(bankName.trim(), questions, folderId || undefined)
  }

  return (
    <div className="page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回
        </button>
        <h1>{bank ? `追加导入 · ${bank.name}` : '导入题库'}</h1>
      </div>

      {!inReview && (
        <div className="card import-card">
          <div
            className={`dropzone${dragOver ? ' dropzone-active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click()
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.docx,.pdf,.txt,.md"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleFile(file)
                e.target.value = ''
              }}
            />
            <div className="dropzone-icon">
              {parsing ? <UploadCloud size={30} /> : <FileSpreadsheet size={30} />}
            </div>
            <h3>{parsing ? '正在解析文件…' : '拖拽文件到这里，或点击选择'}</h3>
            <p>支持 Excel（.xlsx / .xls / .csv）、Word（.docx）、PDF（文字版）、TXT</p>
            <p className="muted">PDF 扫描件暂不支持；建议使用 Excel 模板获得最佳识别效果</p>
          </div>

          {error && <div className="alert alert-err">{error}</div>}

          <div className="import-tips">
            <div className="import-tip">
              <FileText size={18} />
              <div>
                <strong>题目格式</strong>
                <p>每道题以「1.」「2、」等编号开头，答案行以「答案：」或「参考答案：」开头。</p>
              </div>
            </div>
            <div className="import-tip">
              <FileSpreadsheet size={18} />
              <div>
                <strong>Excel 模板</strong>
                <p>推荐使用模板：题型、题目、选项 A–D、答案、解析分列填写。</p>
              </div>
            </div>
          </div>

          <div className="import-actions">
            <button className="btn btn-soft" onClick={downloadTemplate}>
              <Download size={16} /> 下载 Excel 模板
            </button>
          </div>
        </div>
      )}

      {inReview && (
        <>
          <div className="card review-summary">
            <div className="review-fields">
              {!bank && (
                <div className="form-row form-row-2">
                  <label className="field">
                    <span>题库名称</span>
                    <input
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="给这个题库起个名字"
                    />
                  </label>
                  <label className="field">
                    <span>保存到文件夹</span>
                    <select
                      value={folderId}
                      onChange={(e) => setFolderId(e.target.value)}
                    >
                      <option value="">未分类</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <div className="review-stats">
                <span className="stat-pill">共 {drafts.length} 题</span>
                {missingCount > 0 ? (
                  <span className="stat-pill stat-warn">{missingCount} 题缺答案</span>
                ) : (
                  <span className="stat-pill stat-ok">答案齐全</span>
                )}
                {aiCount > 0 && <span className="stat-pill stat-ai">{aiCount} 题 AI 补全</span>}
              </div>
            </div>
            <div className="review-actions">
              <button className="btn btn-ghost" onClick={() => setDrafts([])}>
                重新选择文件
              </button>
              {missingCount > 0 && (
                <button className="btn btn-soft" onClick={handleAI} disabled={aiBusy}>
                  <Sparkles size={16} />
                  {aiBusy
                    ? `AI 补全中 ${aiProgress.done}/${aiProgress.total}`
                    : `AI 补全缺失答案（${missingCount}）`}
                </button>
              )}
              <button className="btn btn-primary" onClick={handleSave}>
                保存到题库
              </button>
            </div>
          </div>

          {missingCount > 0 && !aiBusy && (
            <div className="alert alert-info">
              有 {missingCount} 道题缺少答案，可逐题编辑，或使用 AI 自动补全（生成结果会标注「仅供参考」）。
              <button className="link-btn" onClick={onOpenSettings}>
                配置 AI 服务
              </button>
            </div>
          )}

          <div className="draft-list">
            {drafts.map((d, index) => (
              <div className="card draft-item" key={d.id}>
                <div className="draft-head">
                  <div className="draft-badges">
                    <span className="draft-index">{index + 1}</span>
                    <TypeBadge type={d.type} />
                    {d.aiGenerated && <AIBadge />}
                    {!d.answer && <MissingBadge />}
                  </div>
                  <div className="draft-actions">
                    <button className="icon-btn" onClick={() => setEditingIndex(index)} aria-label="编辑">
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon-btn danger"
                      onClick={() => setDrafts(drafts.filter((x) => x.id !== d.id))}
                      aria-label="删除"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <p className="draft-stem">{d.stem}</p>
                {d.options.length > 0 && (
                  <ul className="draft-options">
                    {d.options.map((o) => (
                      <li key={o.key}>
                        <span className="option-key">{o.key}</span>
                        {o.text}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="draft-answer">
                  <span className="label">答案</span>
                  <span className={d.answer ? '' : 'muted'}>
                    {d.answer ? truncate(answerDisplay(d), 120) : '暂无答案'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {editingIndex !== null && drafts[editingIndex] && (
        <QuestionEditor
          title="编辑题目"
          initial={drafts[editingIndex]}
          settings={settings}
          onClose={() => setEditingIndex(null)}
          onSave={(draft, aiUsed) => {
            setDrafts((prev) =>
              prev.map((d, i) =>
                i === editingIndex
                  ? { ...d, ...draft, aiGenerated: aiUsed || d.aiGenerated }
                  : d,
              ),
            )
            setEditingIndex(null)
          }}
        />
      )}

      {inReview && (
        <p className="footnote">
          当前共 {drafts.length} 题，题型：
          {Array.from(new Set(drafts.map((d) => TYPE_LABEL[d.type]))).join(' / ')}
        </p>
      )}
    </div>
  )
}
