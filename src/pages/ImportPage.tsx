import { useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import type { Bank, Folder, QuestionDraft } from '../types'
import { answerDisplay, TYPE_LABEL, truncate, uid } from '../lib/utils'
import { parseFile } from '../lib/parse'
import { filesFromDataTransfer, filesFromInput, type PickedFile } from '../lib/dirImport'
import { parseAgentImport, type ParsedAgentImport } from '../lib/agent'
import { looksLikeBackup } from '../lib/backup'
import { FolderSelect } from '../components/FolderSelect'
import { QuestionEditor } from '../components/QuestionEditor'
import { TypeBadge, MissingBadge } from '../components/ui'
import { useToast } from '../components/Toast'

interface DraftItem extends QuestionDraft {
  id: string
  sourceName: string
  sourcePath?: string[]
  sourceKey: string
}

interface SourceGroup {
  key: string
  name: string
  path?: string[]
  count: number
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
    items: {
      name: string
      questions: (QuestionDraft & { aiGenerated?: boolean })[]
      folderPath?: string[]
    }[],
    folderId?: string,
  ) => void
  /** Agent 导出的 JSON：直接写入题库，不走预览 */
  onAgentImport: (payload: ParsedAgentImport, folderId?: string) => unknown
  /** 题库备份 JSON：合并恢复题库、文件夹与答题记录 */
  onRestoreBackup: (text: string) => unknown
  /** 跳到「互联」页用 Agent 接口导入 */
  onOpenConnect?: () => void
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
  onOpenConnect,
}: Props) {
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  // 只有桌面 / 鸿蒙端有 Agent 接口；网页版点了也到不了，文案要给另一条出路
  const agentReady = Boolean(window.tizhouDesktop?.agentStatus || window.tizhouHarmony?.agentStatus)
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
  const sourceGroups: SourceGroup[] = []
  const sourceSeen = new Map<string, SourceGroup>()
  for (const draft of drafts) {
    let group = sourceSeen.get(draft.sourceKey)
    if (!group) {
      group = { key: draft.sourceKey, name: draft.sourceName, path: draft.sourcePath, count: 0 }
      sourceSeen.set(draft.sourceKey, group)
      sourceGroups.push(group)
    }
    group.count += 1
  }
  const multipleSources = sourceGroups.length > 1
  const hasSourcePath = sourceGroups.some((group) => group.path?.length)
  const perFileMode = !bank && multipleSources && perFile

  const stripExt = (name: string) => name.replace(/\.[^.]+$/, '')

  const handlePickedFiles = async (picked: PickedFile[]) => {
    const jsonFiles = picked.filter((f) => /\.json$/i.test(f.file.name))
    if (jsonFiles.length) {
      // Agent 导出的 JSON 直接写入题库，不进入预览
      setParsing(true)
      setError('')
      try {
        for (const { file } of jsonFiles) {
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
        if (picked.length > jsonFiles.length) {
          toast('JSON 已直接写入题库，其余文件请单独拖入', 'info')
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'JSON 解析失败')
      } finally {
        setParsing(false)
      }
      return
    }

    const list = picked.filter((f) => /\.(xlsx|xls|csv|docx|pdf|txt|md)$/i.test(f.file.name))
    if (!list.length) {
      setError('请选择支持的格式：Excel、Word、PDF、CSV、TXT、Markdown、JSON')
      return
    }
    setParsing(true)
    setError('')
    const items: DraftItem[] = []
    const failed: string[] = []
    const failedDetails: { name: string; reason: string }[] = []
    for (const entry of list) {
      try {
        const result = await parseFile(entry.file)
        const sourceName = result.sourceName || entry.file.name
        const sourcePath = entry.path.length ? entry.path : undefined
        const sourceKey = [...entry.path, sourceName].join('/')
        items.push(
          ...result.questions.map((q) => ({
            ...q,
            id: uid(),
            sourceName,
            sourcePath,
            sourceKey,
          })),
        )
        if (result.warnings.length) toast(result.warnings.join('；'), 'info')
      } catch (err) {
        failed.push(entry.file.name)
        const reason = err instanceof Error ? err.message.trim() : ''
        if (reason) failedDetails.push({ name: entry.file.name, reason })
      }
    }
    if (items.length) {
      setDrafts(items)
      const keys = Array.from(new Set(items.map((item) => item.sourceKey)))
      if (!bank && !bankName.trim()) {
        setBankName(
          keys.length === 1 ? stripExt(items[0].sourceName) : `批量导入 ${keys.length} 个题库`,
        )
      }
      setPerFile(keys.length > 1)
      toast(
        `已识别 ${items.length} 道题${keys.length > 1 ? `（${keys.length} 个文件）` : ''}`,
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
    const dt = e.dataTransfer
    const items = dt?.items
    const first = items && items.length ? items[0] : null
    if (first && typeof first.webkitGetAsEntry === 'function') {
      void (async () => {
        try {
          const picked = await filesFromDataTransfer(dt)
          if (picked.length) await handlePickedFiles(picked)
        } catch (err) {
          setError(err instanceof Error ? err.message : '读取拖入的文件夹失败')
        }
      })()
      return
    }
    const files = Array.from(dt?.files ?? [])
    if (files.length) void handlePickedFiles(files.map((file) => ({ file, path: [] })))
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
      const groups = sourceGroups.map((group) => {
        const base = stripExt(group.name) || '未命名题库'
        let name = base
        let suffix = 2
        while (used.has(name)) {
          name = `${base}（${suffix}）`
          suffix += 1
        }
        used.add(name)
        return {
          name,
          questions: toQuestions(drafts.filter((d) => d.sourceKey === group.key)),
          folderPath: group.path,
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
          {onOpenConnect && (
            <button type="button" className="import-agent" onClick={onOpenConnect}>
              <span className="import-agent-icon">
                <Sparkles size={16} />
              </span>
              <span className="import-agent-text">让 AI 直接整理题库</span>
              <ChevronRight size={15} className="import-agent-chevron" />
            </button>
          )}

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
                if (files.length) void handlePickedFiles(filesFromInput(files))
                e.target.value = ''
              }}
            />
            <div className="dropzone-icon">
              {parsing ? <UploadCloud size={30} /> : <FileSpreadsheet size={30} />}
            </div>
            <h3>{parsing ? '正在解析…' : '点击或拖入文件 / 文件夹'}</h3>
            <p>Excel · Word · PDF · CSV · TXT · JSON</p>
          </div>

          {error && <div className="alert alert-err">{error}</div>}

          {!bank && (
            <div className="form-row">
              <label className="field">
                <span>导入到文件夹</span>
                <FolderSelect
                  folders={folders}
                  value={folderId}
                  onChange={setFolderId}
                  emptyLabel="根目录"
                />
              </label>
            </div>
          )}

          <div className="import-formats">
            <div className="import-format-group">
              <div className="import-format-title">支持</div>
              <ul className="import-format-list">
                <li className="import-format-item">Excel / CSV · Word · TXT / Markdown</li>
                <li className="import-format-item">PDF（需文字层）</li>
                <li className="import-format-item">JSON 备份（合并恢复）</li>
              </ul>
            </div>
            <div className="import-format-group">
              <div className="import-format-title">不支持</div>
              <ul className="import-format-list">
                <li className="import-format-item">扫描件 / 图片 PDF</li>
                <li className="import-format-item">旧版 .doc</li>
                <li className="import-format-item import-format-hint">
                  {agentReady
                    ? '以上格式可先让 AI 整理，再通过 Agent 接口直接写入题库'
                    : '以上格式可先让 AI 整理成 JSON，再拖进来导入'}
                  {agentReady && onOpenConnect && (
                    <button type="button" className="import-format-link" onClick={onOpenConnect}>
                      去互联
                    </button>
                  )}
                </li>
              </ul>
            </div>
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
                      关闭后合并为一个题库。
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
                        placeholder="输入题库名称"
                      />
                    </label>
                  )}
                  <label className="field">
                    <span>保存到文件夹</span>
                    <FolderSelect
                      folders={folders}
                      value={folderId}
                      onChange={setFolderId}
                      emptyLabel="根目录"
                    />
                  </label>
                </div>
              )}
              <div className="review-stats">
                <span className="stat-pill">共 {drafts.length} 题</span>
                {multipleSources && (
                  <span className="stat-pill">{sourceGroups.length} 个文件</span>
                )}
                {missingCount > 0 ? (
                  <span className="stat-pill stat-warn">{missingCount} 题缺答案</span>
                ) : (
                  <span className="stat-pill stat-ok">答案齐全</span>
                )}
              </div>
              {multipleSources && (
                <div className="batch-files">
                  {sourceGroups.map((group) => {
                    const label = group.path?.length
                      ? `${group.path.join(' / ')} / ${stripExt(group.name)}`
                      : stripExt(group.name)
                    return (
                      <span className="stat-pill" key={group.key}>
                        {label} · {group.count} 题
                      </span>
                    )
                  })}
                </div>
              )}
              {!bank && perFileMode && hasSourcePath && (
                <p className="muted small">将按目录层级新建文件夹</p>
              )}
            </div>
            <div className="review-actions">
              <button className="btn btn-ghost" onClick={() => setDrafts([])}>
                重新选择文件
              </button>
              <button className="btn btn-primary" onClick={handleSave}>
                {perFileMode ? `保存为 ${sourceGroups.length} 个题库` : '保存到题库'}
              </button>
            </div>
          </div>

          {missingCount > 0 && (
            <div className="alert alert-info">
              有 {missingCount} 道题缺答案：可逐题编辑补充，或用 Agent 补全后重新导入。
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
          共 {drafts.length} 题
          {multipleSources ? ` · ${sourceGroups.length} 个文件` : ''} · 题型：
          {Array.from(new Set(drafts.map((d) => TYPE_LABEL[d.type]))).join(' / ')}
        </p>
      )}
    </div>
  )
}
