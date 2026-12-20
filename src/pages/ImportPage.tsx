import { useRef, useState } from 'react'
import {
  ArrowLeft,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Pencil,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import type { Bank, Folder, QuestionDraft } from '../types'
import { answerDisplay, TYPE_LABEL, truncate, uid } from '../lib/utils'
import { parseFile } from '../lib/parse'
import { parseAgentImport, type ParsedAgentImport } from '../lib/agent'
import { looksLikeBackup } from '../lib/backup'
import { QuestionEditor } from '../components/QuestionEditor'
import { TypeBadge, MissingBadge } from '../components/ui'
import { useToast } from '../components/Toast'

interface DraftItem extends QuestionDraft {
  id: string
  sourceName: string
}

interface Props {
  bank?: Bank
  folders: Folder[]
  onBack: () => void
  onSaveNew: (
    name: string,
    questions: (QuestionDraft & { aiGenerated?: boolean })[],
    folderId?: string,
  ) => void
  onAppend: (bankId: string, questions: (QuestionDraft & { aiGenerated?: boolean })[]) => void
  onSaveBatch: (
    items: { name: string; questions: (QuestionDraft & { aiGenerated?: boolean })[] }[],
    folderId?: string,
  ) => void
  /** Agent 导出的 JSON：直接写入题库，不走预览 */
  onAgentImport: (payload: ParsedAgentImport, folderId?: string) => unknown
  /** 题库备份 JSON：合并恢复题库、文件夹与答题记录 */
  onRestoreBackup: (text: string) => unknown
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
  folders,
  onBack,
  onSaveNew,
  onAppend,
  onSaveBatch,
  onAgentImport,
  onRestoreBackup,
}: Props) {
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [parsing, setParsing] = useState(false)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<DraftItem[]>([])
  const [bankName, setBankName] = useState(bank?.name ?? '')
  const [folderId, setFolderId] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [perFile, setPerFile] = useState(true)

  const missingCount = drafts.filter((d) => !d.answer).length
  const inReview = drafts.length > 0
  const sourceNames = Array.from(new Set(drafts.map((d) => d.sourceName)))
  const multipleSources = sourceNames.length > 1
  const perFileMode = !bank && multipleSources && perFile

  const stripExt = (name: string) => name.replace(/\.[^.]+$/, '')

  const handleFiles = async (files: File[]) => {
    const jsonFiles = files.filter((f) => /\.json$/i.test(f.name))
    if (jsonFiles.length) {
      // Agent 导出的 JSON 直接写入题库，不进入预览
      setParsing(true)
      setError('')
      try {
        for (const file of jsonFiles) {
          const text = await file.text()
          let raw: unknown
          try {
            raw = JSON.parse(text)
          } catch {
            throw new Error('JSON 格式不正确，请检查文件内容')
          }
          if (looksLikeBackup(raw)) {
            // 题库备份：合并恢复题库、文件夹与答题记录
            onRestoreBackup(text)
          } else {
            onAgentImport(parseAgentImport(raw), folderId || undefined)
          }
        }
        if (files.length > jsonFiles.length) {
          toast('JSON 已直接写入题库，其余文件请单独拖入', 'info')
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'JSON 解析失败')
      } finally {
        setParsing(false)
      }
      return
    }

    const list = files.filter((f) => /\.(xlsx|xls|csv|docx|pdf|txt|md)$/i.test(f.name))
    if (!list.length) {
      setError('请选择 Excel、Word、PDF、CSV、TXT、Markdown 或 Agent 导出的 JSON 文件')
      return
    }
    setParsing(true)
    setError('')
    const items: DraftItem[] = []
    const failed: string[] = []
    const failedDetails: { name: string; reason: string }[] = []
    for (const file of list) {
      try {
        const result = await parseFile(file)
        const sourceName = result.sourceName || file.name
        items.push(
          ...result.questions.map((q) => ({
            ...q,
            id: uid(),
            sourceName,
          })),
        )
        if (result.warnings.length) toast(result.warnings.join('；'), 'info')
      } catch (err) {
        failed.push(file.name)
        const reason = err instanceof Error ? err.message.trim() : ''
        if (reason) failedDetails.push({ name: file.name, reason })
      }
    }
    if (items.length) {
      setDrafts(items)
      const names = Array.from(new Set(items.map((item) => item.sourceName)))
      if (!bank && !bankName.trim()) {
        setBankName(names.length === 1 ? stripExt(names[0]) : `批量导入 ${names.length} 个题库`)
      }
      setPerFile(names.length > 1)
      toast(
        `已识别 ${items.length} 道题${names.length > 1 ? `（${names.length} 个文件）` : ''}`,
        'ok',
      )
    } else {
      setError(
        failedDetails.length
          ? failedDetails.length === 1 && failed.length === 1
            ? failedDetails[0].reason
            : `解析失败：${failedDetails.map((d) => `${d.name}：${d.reason}`).join('；')}`
          : failed.length
            ? `解析失败：${failed.join('、')}`
            : '没有识别到题目，请检查文件格式',
      )
    }
    if (failed.length && items.length) {
      toast(`${failed.length} 个文件解析失败：${failed.join('、')}`, 'err')
    }
    setParsing(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const files = Array.from(e.dataTransfer.files ?? [])
    if (files.length) void handleFiles(files)
  }

  const toQuestions = (list: DraftItem[]) =>
    list.map((d) => ({
      type: d.type,
      stem: d.stem,
      options: d.options,
      answer: d.answer,
      explanation: d.explanation,
      tip: d.tip ?? '',
      aiGenerated: false,
    }))

  const handleSave = () => {
    if (!drafts.length) return
    if (bank) {
      onAppend(bank.id, toQuestions(drafts))
      return
    }
    if (perFileMode) {
      const used = new Set<string>()
      const groups = sourceNames.map((sourceName) => {
        const base = stripExt(sourceName) || '未命名题库'
        let name = base
        let suffix = 2
        while (used.has(name)) {
          name = `${base}（${suffix}）`
          suffix += 1
        }
        used.add(name)
        return {
          name,
          questions: toQuestions(drafts.filter((d) => d.sourceName === sourceName)),
        }
      })
      onSaveBatch(groups, folderId || undefined)
      return
    }
    if (!bankName.trim()) {
      toast('请填写题库名称', 'err')
      return
    }
    onSaveNew(bankName.trim(), toQuestions(drafts), folderId || undefined)
  }

  return (
    <div className="page">
      {bank && (
        <div className="page-head">
          <button className="btn btn-ghost" onClick={onBack}>
            <ArrowLeft size={16} /> 返回
          </button>
          <h1>{`追加导入 · ${bank.name}`}</h1>
        </div>
      )}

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
              accept=".xlsx,.xls,.csv,.docx,.pdf,.txt,.md,.json"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                if (files.length) void handleFiles(files)
                e.target.value = ''
              }}
            />
            <div className="dropzone-icon">
              {parsing ? <UploadCloud size={30} /> : <FileSpreadsheet size={30} />}
            </div>
            <h3>{parsing ? '正在解析文件…' : '拖拽文件到这里，或点击选择（可多选）'}</h3>
            <p>支持 Excel、Word、PDF、TXT、Markdown、JSON</p>
            <p className="dropzone-hint">
              PDF 只识别文字层，没有识别到文字时可能是图片 PDF
            </p>
          </div>

          {error && <div className="alert alert-err">{error}</div>}

          {!bank && (
            <div className="form-row">
              <label className="field">
                <span>导入到文件夹</span>
                <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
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

          <div className="import-tips">
            <div className="import-tip">
              <FileText size={18} />
              <div>
                <strong>题目格式</strong>
                <p>每道题以「1.」「2、」等编号开头，答案行以「答案：」或「参考答案：」开头。</p>
              </div>
            </div>
            <div className="import-tip">
              <FileJson size={18} />
              <div>
                <strong>JSON 导入</strong>
                <p>
                  备份文件会合并恢复题库与答题记录；Agent 导出的题库 JSON 会直接写入。
                </p>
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
              {!bank && multipleSources && (
                <label className="batch-mode">
                  <input
                    type="checkbox"
                    checked={perFile}
                    onChange={(e) => setPerFile(e.target.checked)}
                  />
                  <span>
                    <strong>每个文件生成一个独立题库</strong>
                    <p className="muted small">
                      关闭后会把这些文件里的 {drafts.length} 道题合并到一个题库。
                    </p>
                  </span>
                </label>
              )}
              {!bank && (
                <div className="form-row form-row-2">
                  {!perFileMode && (
                    <label className="field">
                      <span>题库名称</span>
                      <input
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="给这个题库起个名字"
                      />
                    </label>
                  )}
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
                {multipleSources && (
                  <span className="stat-pill">{sourceNames.length} 个文件</span>
                )}
                {missingCount > 0 ? (
                  <span className="stat-pill stat-warn">{missingCount} 题缺答案</span>
                ) : (
                  <span className="stat-pill stat-ok">答案齐全</span>
                )}
              </div>
              {multipleSources && (
                <div className="batch-files">
                  {sourceNames.map((name) => (
                    <span className="stat-pill" key={name}>
                      {stripExt(name)} · {drafts.filter((d) => d.sourceName === name).length} 题
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="review-actions">
              <button className="btn btn-ghost" onClick={() => setDrafts([])}>
                重新选择文件
              </button>
              <button className="btn btn-primary" onClick={handleSave}>
                {perFileMode ? `保存为 ${sourceNames.length} 个题库` : '保存到题库'}
              </button>
            </div>
          </div>

          {missingCount > 0 && (
            <div className="alert alert-info">
              有 {missingCount} 道题缺少答案，可逐题编辑补充；也可以在 Agent 里整理好答案后重新导出 JSON。
            </div>
          )}

          <div className="draft-list">
            {drafts.map((d, index) => (
              <div className="card draft-item" key={d.id}>
                <div className="draft-head">
                  <div className="draft-badges">
                    <span className="draft-index">{index + 1}</span>
                    <TypeBadge type={d.type} />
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
          onClose={() => setEditingIndex(null)}
          onSave={(draft) => {
            setDrafts((prev) =>
              prev.map((d, i) => (i === editingIndex ? { ...d, ...draft } : d)),
            )
            setEditingIndex(null)
          }}
        />
      )}

      {inReview && (
        <p className="footnote">
          当前共 {drafts.length} 题
          {multipleSources ? `，来自 ${sourceNames.length} 个文件` : ''}，题型：
          {Array.from(new Set(drafts.map((d) => TYPE_LABEL[d.type]))).join(' / ')}
        </p>
      )}
    </div>
  )
}
