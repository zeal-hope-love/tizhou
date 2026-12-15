import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpFromLine,
  Copy,
  DatabaseZap,
  ListChecks,
  Moon,
  Monitor,
  Palette,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react'
import type { AppSettings, Bank, Folder, PracticeProgress, ThemeMode } from '../types'
import { buildBackup, downloadBackup } from '../lib/backup'
import { clearAllData } from '../storage'
import {
  harmonyAgentConfigure,
  harmonyAgentResetToken,
  harmonyAgentStatus,
} from '../lib/harmonyAgent'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  settings: AppSettings
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  theme: ThemeMode
  resolvedTheme: 'light' | 'dark'
  onSave: (settings: AppSettings) => void
  onThemeChange: (theme: ThemeMode) => void
  onOpenSync: () => void
  onBack: () => void
}

export function SettingsPage({
  settings,
  banks,
  folders,
  progress,
  theme,
  resolvedTheme,
  onSave,
  onThemeChange,
  onOpenSync,
  onBack,
}: Props) {
  const toast = useToast()
  const [agent, setAgent] = useState<AgentStatus | null>(null)
  const [agentBusy, setAgentBusy] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportIds, setExportIds] = useState<Set<string>>(new Set())
  const [exportProgress, setExportProgress] = useState(true)

  const agentSupported = Boolean(
    window.tizhouDesktop?.agentStatus || window.tizhouHarmony?.agentStatus,
  )
  const agentIsDesktop = Boolean(window.tizhouDesktop?.agentConfigure)
  const agentEnabled = settings.agentEnabled !== false
  const agentOn = agent ? agent.enabled : agentEnabled

  useEffect(() => {
    const desktop = window.tizhouDesktop
    const harmony = window.tizhouHarmony
    let alive = true
    const apply = (status: AgentStatus) => {
      if (alive) setAgent(status)
    }
    if (desktop?.agentStatus) {
      desktop
        .agentStatus()
        .then(apply)
        .catch(() => {})
    } else if (harmony?.agentStatus) {
      harmonyAgentStatus()
        .then(apply)
        .catch(() => {})
    }
    return () => {
      alive = false
    }
  }, [])

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    toast(`${label}已复制`, 'ok')
  }

  const toggleAgent = async () => {
    const desktop = window.tizhouDesktop
    const next = !agentOn
    setAgentBusy(true)
    try {
      const status = desktop?.agentConfigure
        ? await desktop.agentConfigure({ enabled: next })
        : await harmonyAgentConfigure(next)
      setAgent(status)
      if (desktop?.agentConfigure) onSave({ ...settings, agentEnabled: next })
      if (!next) {
        toast('Agent 接口已关闭', 'info')
      } else if (status.enabled) {
        toast(`Agent 接口已开启：${status.url}`, 'ok')
      } else {
        toast(status.error || 'Agent 接口启动失败', 'err')
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'err')
    } finally {
      setAgentBusy(false)
    }
  }

  const regenerateToken = async () => {
    const desktop = window.tizhouDesktop
    try {
      const status = desktop?.agentRegenerateToken
        ? await desktop.agentRegenerateToken()
        : await harmonyAgentResetToken()
      setAgent(status)
      toast('Token 已重置，旧 Token 立即失效', 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : '重置失败', 'err')
    }
  }

  const instantJudge = settings.instantJudge !== false
  const toggleInstantJudge = () => {
    const next = !instantJudge
    onSave({ ...settings, instantJudge: next })
  }

  const handleClear = () => {
    clearAllData()
    location.reload()
  }

  const openExport = () => {
    setExportIds(new Set(banks.map((b) => b.id)))
    setExportProgress(true)
    setExportOpen(true)
  }

  const toggleExportId = (id: string) => {
    setExportIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const confirmExport = () => {
    const ids = Array.from(exportIds)
    if (!ids.length) {
      toast('请至少选择一个题库', 'err')
      return
    }
    const backup = buildBackup(banks, folders, progress, {
      bankIds: ids,
      includeProgress: exportProgress,
    })
    downloadBackup(backup)
    setExportOpen(false)
    toast(`已导出 ${ids.length} 个题库`, 'ok')
  }

  const agentPrompt =
    agent?.enabled && agent.url && agent.token
      ? `请通过题舟接口帮我管理题库：接口地址 ${agent.url}，请求头 Authorization: Bearer ${agent.token}。先 GET ${agent.url}/ping 确认连通、GET ${agent.url}/banks 查看题库、GET ${agent.url}/banks/{id}/questions 读取题目；写回用 POST ${agent.url}/import，请求体为 {"app":"tizhou","version":2,"mode":"append|update|replace","banks":[{"name":"题库名","questions":[{"stem":"题干","options":["选项A","选项B"],"answer":"A","explanation":"解析","tip":"记忆技巧"}]}]}（append 追加去重，update 按 id 或 fingerprint 回写答案/解析，replace 整库替换），完成后把结果告诉我。`
      : ''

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
            <p className="muted small">跟随系统外观，或手动选择浅色 / 深色，设置会保存在本机。</p>
          </div>
          <div className="theme-options theme-options-3">
            <button
              className={`theme-option${theme === 'system' ? ' active' : ''}`}
              onClick={() => onThemeChange('system')}
            >
              <Monitor size={18} />
              <span>跟随系统</span>
            </button>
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
          {theme === 'system' && (
            <p className="muted small">
              已跟随系统，当前系统为{resolvedTheme === 'dark' ? '深色' : '浅色'}。
            </p>
          )}
        </section>

        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <ListChecks size={18} /> 答题偏好
            </h2>
            <p className="muted small">控制答题练习的判分节奏，设置保存在本机。</p>
          </div>
          <div className="pref-row">
            <div className="pref-text">
              <strong>单选 / 判断题选中即判分</strong>
              <p className="muted small">
                开启后，选中选项立即显示对错与解析；关闭后需点「提交答案」。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={instantJudge}
              aria-label="单选和判断题选中即判分"
              className={`switch${instantJudge ? ' on' : ''}`}
              onClick={toggleInstantJudge}
            >
              <span className="switch-dot" />
            </button>
          </div>
        </section>

        {agentSupported && (
          <section className="card settings-card">
            <div className="settings-head">
              <h2>
                <Plug size={18} /> Agent 接口
              </h2>
              <p className="muted small">
                {agentIsDesktop
                  ? '开启后，你自己的 AI Agent 可以通过本地 HTTP 接口直接读写题库：检查答案、补解析、写记忆技巧，也可以整库导入。'
                  : '开启后，同一 Wi-Fi 下的电脑可以让 AI Agent 通过局域网接口直接读写题库：检查答案、补解析、写记忆技巧，也可以整库导入。'}
              </p>
            </div>

            <div className="pref-row">
              <div className="pref-text">
                <strong>{agentIsDesktop ? '启用本地接口' : '启用局域网接口'}</strong>
                <p className="muted small">
                  {agentIsDesktop
                    ? '只监听 127.0.0.1，不经过网络；每次调用都需要引导语里的 Token。'
                    : '只监听局域网，不经过云端；每次调用都需要引导语里的 Token。'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={agentOn}
                aria-label="启用本地 Agent 接口"
                className={`switch${agentOn ? ' on' : ''}`}
                onClick={() => void toggleAgent()}
                disabled={agentBusy || agent === null}
              >
                <span className="switch-dot" />
              </button>
            </div>

            {agent?.enabled ? (
              <>
                <div className="agent-prompt">
                  <div className="agent-prompt-head">
                    <strong>复制给 AI 的引导语（已含地址和 Token）</strong>
                    <span className="muted small">
                      点右下角「复制给 AI 的话」，整段粘贴给 Claude Code、Codex、Cursor 等 AI，它会按接口读写题库。
                    </span>
                  </div>
                  {agentPrompt ? (
                    <>
                      <textarea
                        readOnly
                        rows={5}
                        value={agentPrompt}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label="给 AI 的引导语"
                      />
                      <div className="settings-actions">
                        <button
                          className="btn btn-primary"
                          onClick={() => void copyText(agentPrompt, '给 AI 的引导语')}
                        >
                          <Copy size={16} /> 复制给 AI 的话
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="alert alert-info">
                      暂时没有获取到局域网地址，还没有生成引导语。连接 Wi-Fi 后这里会自动出现可复制的按钮。
                    </div>
                  )}
                </div>

                <div className="settings-actions">
                  <button className="btn btn-ghost" onClick={() => void regenerateToken()}>
                    <RefreshCw size={16} /> 重置 Token
                  </button>
                </div>
              </>
            ) : (
              <div className="alert alert-info">
                {agent === null
                  ? '正在读取接口状态…'
                  : agent.error || '接口未启动，开启开关后 Agent 才能直接写入题库。'}
              </div>
            )}

            <ul className="notice-list">
              <li>
                <ShieldCheck size={15} />
                Token 保存在本机，等同于题库写权限，不要发给别人；重置后旧 Token 立即失效。
              </li>
              <li>
                <Server size={15} />
                {agentIsDesktop
                  ? '网页版没有本地接口，可在「导入」页直接拖入 Agent 导出的 JSON。'
                  : '接口只在同一 Wi-Fi 下可访问；电脑或 Agent 换网络后地址可能变化，请以这里显示的为准。'}
              </li>
              <li>
                <ListChecks size={15} />
                引导语里已经包含接口地址和 Token，复制后直接发给 AI 即可；重置 Token 后需要重新复制。
              </li>
            </ul>
          </section>
        )}

        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <DatabaseZap size={18} /> 数据备份与同步
            </h2>
            <p className="muted small">
              同一 Wi-Fi 下优先用局域网直连同步；备份从这里导出，恢复时到「导入」页拖入 JSON。
            </p>
          </div>

          <div className="settings-actions">
            <button className="btn btn-primary" onClick={onOpenSync}>
              <ArrowRightLeft size={16} /> 局域网设备同步
            </button>
            <button className="btn btn-ghost" onClick={openExport}>
              <ArrowUpFromLine size={16} /> 导出备份
            </button>
          </div>

          <ul className="notice-list">
            <li>
              <ArrowRightLeft size={15} />
              打开「设备同步」开关后会自动广播本机并搜索附近设备，点击设备配对即可选择性导入对方题库。
            </li>
            <li>
              <ShieldCheck size={15} />
              导出时可勾选需要备份的题库，可选择是否带上练习进度；备份不包含 Token。
            </li>
            <li>
              <DatabaseZap size={15} />
              恢复备份请到「导入」页拖入 JSON，按 ID 与更新时间合并，不删除本机独有题目。
            </li>
          </ul>
        </section>

        <section className="card settings-card danger-zone">
          <div className="settings-head">
            <h2>
              <Trash2 size={18} /> 数据管理
            </h2>
            <p className="muted small">
              题库、练习记录和本机设置都保存在本机浏览器中。清除后无法恢复。
            </p>
          </div>
          <button className="btn btn-danger" onClick={() => setClearOpen(true)}>
            清空所有本地数据
          </button>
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
        <p>所有题库、题目、练习记录和本机设置都会从本机删除，操作不可恢复。</p>
      </Modal>

      <Modal
        open={exportOpen}
        title="导出备份"
        onClose={() => setExportOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setExportOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={confirmExport}
              disabled={!exportIds.size}
            >
              导出所选题库
            </button>
          </>
        }
      >
        <p>取消勾选的题库不会写入备份文件。</p>
        <div className="pick-toolbar">
          <span className="muted small">
            已选 {exportIds.size} / {banks.length} 个题库
          </span>
          <div className="pick-bulk">
            <button onClick={() => setExportIds(new Set(banks.map((b) => b.id)))}>
              全选
            </button>
            <button onClick={() => setExportIds(new Set())}>全不选</button>
          </div>
        </div>
        <ul className="pick-list">
          {banks.map((bank) => {
            const folder = bank.folderId
              ? folders.find((f) => f.id === bank.folderId)
              : undefined
            return (
              <li key={bank.id}>
                <label className="pick-item">
                  <input
                    type="checkbox"
                    checked={exportIds.has(bank.id)}
                    onChange={() => toggleExportId(bank.id)}
                  />
                  <span className="pick-name">{bank.name}</span>
                  <span className="pick-meta">
                    {folder ? `${folder.name} · ` : ''}
                    {bank.questions.length} 题
                  </span>
                </label>
              </li>
            )
          })}
        </ul>

        <div className="pick-toggles">
          <div className="pref-row">
            <div className="pref-text">
              <strong>练习进度</strong>
              <p className="muted small">上次练到第几题、考试作答与剩余时间</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={exportProgress}
              aria-label="导出练习进度"
              className={`switch${exportProgress ? ' on' : ''}`}
              onClick={() => setExportProgress((v) => !v)}
            >
              <span className="switch-dot" />
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
