import { useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpFromLine,
  DatabaseZap,
  Eye,
  EyeOff,
  Moon,
  Palette,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react'
import type { AISettings, Bank, Folder, PracticeProgress } from '../types'
import { testAIConnection } from '../lib/ai'
import {
  buildBackup,
  downloadBackup,
  mergeBackup,
  parseBackup,
  type MergeResult,
} from '../lib/backup'
import { clearAllData } from '../storage'
import { APP_VERSION } from '../lib/update'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  settings: AISettings
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  theme: 'light' | 'dark'
  onSave: (settings: AISettings) => void
  onRestore: (result: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
    settings?: Partial<AISettings>
  }) => void
  onThemeChange: (theme: 'light' | 'dark') => void
  onShowIntro: () => void
  onOpenSync: () => void
  onBack: () => void
}

const PRESETS: { name: string; baseUrl: string; model: string }[] = [
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  {
    name: '豆包 · 火山方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-seed-1-6-250615',
  },
  {
    name: '通义千问 · 百炼',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  { name: 'Moonshot', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { name: '内置代理（/api/ai）', baseUrl: '/api/ai', model: 'deepseek-chat' },
]

export function SettingsPage({
  settings,
  banks,
  folders,
  progress,
  theme,
  onSave,
  onRestore,
  onThemeChange,
  onShowIntro,
  onOpenSync,
  onBack,
}: Props) {
  const toast = useToast()
  const [draft, setDraft] = useState<AISettings>({ ...settings })
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [preview, setPreview] = useState<{
    exportedAt: number
    bankCount: number
    merged: MergeResult
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const update = (patch: Partial<AISettings>) => setDraft((d) => ({ ...d, ...patch }))

  const handleSave = () => {
    onSave({
      ...draft,
      baseUrl: draft.baseUrl.trim(),
      model: draft.model.trim(),
      apiKey: draft.apiKey.trim(),
      batchSize: Math.max(1, Math.min(20, draft.batchSize || 8)),
    })
    toast('AI 设置已保存', 'ok')
  }

  const handleTest = async () => {
    setTesting(true)
    try {
      const reply = await testAIConnection(draft)
      toast(`连接成功，模型回复：${reply.slice(0, 20)}`, 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : '连接失败', 'err')
    } finally {
      setTesting(false)
    }
  }

  const handleClear = () => {
    clearAllData()
    location.reload()
  }

  const handleExport = () => {
    const backup = buildBackup(banks, folders, settings, theme, progress)
    downloadBackup(backup)
    toast('备份已导出', 'ok')
  }

  const handleImportFile = async (file: File) => {
    setImporting(true)
    try {
      const text = await file.text()
      const backup = parseBackup(text)
      const merged = mergeBackup(banks, folders, progress, backup)
      setPreview({
        exportedAt: backup.exportedAt,
        bankCount: backup.banks.length,
        merged,
      })
    } catch (err) {
      toast(err instanceof Error ? err.message : '备份文件解析失败', 'err')
    } finally {
      setImporting(false)
    }
  }

  const confirmImport = () => {
    if (!preview) return
    onRestore({
      banks: preview.merged.banks,
      folders: preview.merged.folders,
      progress: preview.merged.progress,
      settings: preview.merged.settings,
    })
    setPreview(null)
  }

  return (
    <div className="page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回
        </button>
        <h1>设置</h1>
      </div>

      <div className="settings-wrap">
        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <Palette size={18} /> 外观
            </h2>
            <p className="muted small">选择浅色或深色主题，设置会保存在本机。</p>
          </div>
          <div className="theme-options">
            <button
              className={`theme-option${theme === 'light' ? ' active' : ''}`}
              onClick={() => onThemeChange('light')}
            >
              <Sun size={18} />
              <span>浅色主题</span>
            </button>
            <button
              className={`theme-option${theme === 'dark' ? ' active' : ''}`}
              onClick={() => onThemeChange('dark')}
            >
              <Moon size={18} />
              <span>深色主题</span>
            </button>
          </div>
        </section>

        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <Sparkles size={18} /> AI 服务
            </h2>
            <p className="muted small">
              配置兼容 OpenAI 协议的模型服务，用于自动识别和补全缺失答案。没有答案的题目也可以手动编辑。
            </p>
          </div>

          <div className="preset-row">
            {PRESETS.map((p) => (
              <button
                key={p.name}
                className={`preset-chip${
                  draft.baseUrl === p.baseUrl ? ' preset-active' : ''
                }`}
                onClick={() => update({ baseUrl: p.baseUrl, model: p.model })}
              >
                {p.name}
              </button>
            ))}
          </div>

          <label className="field">
            <span>接口地址（Base URL）</span>
            <input
              value={draft.baseUrl}
              onChange={(e) => update({ baseUrl: e.target.value })}
              placeholder="https://api.deepseek.com/v1"
            />
          </label>

          <div className="form-row form-row-2">
            <label className="field">
              <span>模型名称</span>
              <input
                value={draft.model}
                onChange={(e) => update({ model: e.target.value })}
                placeholder="deepseek-chat"
              />
            </label>
            <label className="field">
              <span>每批题目数</span>
              <input
                type="number"
                min={1}
                max={20}
                value={draft.batchSize}
                onChange={(e) => update({ batchSize: Number(e.target.value) || 8 })}
              />
            </label>
          </div>

          <label className="field">
            <span>API Key</span>
            <div className="key-row">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => update({ apiKey: e.target.value })}
                placeholder="sk-..."
                autoComplete="off"
              />
              <button
                className="icon-btn"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              >
                {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

          <div className="settings-actions">
            <button className="btn btn-soft" onClick={handleTest} disabled={testing}>
              <Zap size={16} /> {testing ? '测试中…' : '测试连接'}
            </button>
            <button className="btn btn-primary" onClick={handleSave}>
              <Save size={16} /> 保存设置
            </button>
          </div>

          <ul className="notice-list">
            <li>
              <ShieldCheck size={15} />
              API Key 只保存在本机浏览器 localStorage，不会上传到任何服务器。
            </li>
            <li>
              <Server size={15} />
              浏览器直连需要模型服务支持 CORS；如遇跨域限制，可运行内置代理（npm run proxy），并把接口地址设为 /api/ai。
            </li>
            <li>
              <Sparkles size={15} />
              AI 生成的答案会标注「AI 生成 · 仅供参考」，请以教材和老师讲解为准。
            </li>
          </ul>
        </section>

        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <DatabaseZap size={18} /> 数据备份与同步
            </h2>
            <p className="muted small">
              题库、做题统计和练习进度只保存在本机。导出备份后可以在网页、Electron、鸿蒙端之间合并同步。
            </p>
          </div>

          <div className="settings-actions">
            <button className="btn btn-soft" onClick={handleExport}>
              <ArrowUpFromLine size={16} /> 导出全量备份
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
            >
              <ArrowDownToLine size={16} /> {importing ? '解析中…' : '导入备份并合并'}
            </button>
            <button className="btn btn-ghost" onClick={onOpenSync}>
              <ArrowRightLeft size={16} /> 局域网设备同步
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleImportFile(file)
                e.target.value = ''
              }}
            />
          </div>

          <ul className="notice-list">
            <li>
              <ShieldCheck size={15} />
              备份包含题库、做题统计和练习进度，默认不包含 API Key。
            </li>
            <li>
              <DatabaseZap size={15} />
              合并按 ID 对齐：内容取更新时间较新的一方，做题次数取最大值，错题取并集，不删除本机独有题目。
            </li>
            <li>
              <ArrowRightLeft size={15} />
              同一 Wi-Fi 下可两台设备直连同步，无需导出文件；数据点对点传输，不经过服务器。
            </li>
          </ul>
        </section>

        <section className="card settings-card danger-zone">
          <div className="settings-head">
            <h2>
              <Trash2 size={18} /> 数据管理
            </h2>
            <p className="muted small">
              题库、练习记录和 AI 设置都保存在本机浏览器中。清除后无法恢复。
            </p>
          </div>
          <button className="btn btn-danger" onClick={() => setClearOpen(true)}>
            清空所有本地数据
          </button>
        </section>

        <section className="card settings-card about-card">
          <h2>关于题舟</h2>
          <p className="muted small">
            题舟 v{APP_VERSION} · TRAE AI 全国大学生创造力大赛参赛作品 · 学习科研赛道
          </p>
          <p className="muted small">
            上传题库 → 自动识别题目与答案 → AI 补全缺失答案 → 答题 / 背题 / 模拟考试。
          </p>
          <div className="settings-actions">
            <button className="btn btn-ghost btn-sm" onClick={onShowIntro}>
              <Sparkles size={15} /> 查看功能介绍
            </button>
          </div>
        </section>
      </div>

      <Modal
        open={clearOpen}
        title="清空所有本地数据"
        onClose={() => setClearOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setClearOpen(false)}>
              取消
            </button>
            <button className="btn btn-danger" onClick={handleClear}>
              确认清空
            </button>
          </>
        }
      >
        <p>所有题库、题目、练习记录和 AI 设置都会从本机删除，操作不可恢复。</p>
      </Modal>

      <Modal
        open={preview !== null}
        title="确认合并导入"
        onClose={() => setPreview(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setPreview(null)}>
              取消
            </button>
            <button className="btn btn-primary" onClick={confirmImport}>
              合并导入
            </button>
          </>
        }
      >
        {preview && (
          <div className="import-preview">
            <p>
              备份包含 {preview.bankCount} 个题库 · 导出时间{' '}
              {new Date(preview.exportedAt).toLocaleString('zh-CN')}
            </p>
            <ul className="preview-list">
              <li>新增题库：{preview.merged.summary.addedBanks}</li>
              <li>合并题库：{preview.merged.summary.mergedBanks}</li>
              <li>新增题目：{preview.merged.summary.addedQuestions}</li>
              <li>更新题目：{preview.merged.summary.mergedQuestions}</li>
              <li>新增文件夹：{preview.merged.summary.addedFolders}</li>
              <li>更新练习进度：{preview.merged.summary.progressUpdated}</li>
            </ul>
            <p className="muted small">
              不会删除本机现有题库，也不会用空值覆盖你的 API Key。
            </p>
          </div>
        )}
      </Modal>
    </div>
  )
}
