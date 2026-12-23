import { useEffect, useState } from 'react'
import { ArrowRightLeft, Copy, Plug, RefreshCw, Server, ShieldCheck } from 'lucide-react'
import type { AppSettings, Bank, Folder } from '../types'
import {
  harmonyAgentConfigure,
  harmonyAgentResetToken,
  harmonyAgentStatus,
} from '../lib/harmonyAgent'
import { useToast } from '../components/Toast'
import { AgentActivityPanel } from '../components/AgentActivityPanel'
import { SyncPage } from './SyncPage'

interface Props {
  settings: AppSettings
  banks: Bank[]
  folders: Folder[]
  onSave: (settings: AppSettings) => void
}

/** 「互联」：集中放置 Agent 接口与局域网同步 */
export function ConnectPage({ settings, banks, folders, onSave }: Props) {
  const toast = useToast()
  const [agent, setAgent] = useState<AgentStatus | null>(null)
  const [agentBusy, setAgentBusy] = useState(false)

  const agentSupported = Boolean(
    window.tizhouDesktop?.agentStatus || window.tizhouHarmony?.agentStatus,
  )
  const [tab, setTab] = useState<'agent' | 'sync'>(() =>
    agentSupported ? 'agent' : 'sync',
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

  const agentPrompt =
    agent?.enabled && agent.url && agent.token
      ? `你是 AI Agent。请通过题舟接口帮我管理题库：接口地址 ${agent.url}，请求头 Authorization: Bearer ${agent.token}。先 GET ${agent.url}/ping 确认连通，再 GET ${agent.url}/help 查看全部功能和用法。每个请求都请带上两个身份请求头：X-Tizhou-Agent: <你所属的 Agent 名称，如 DSH、Codex、Claude Code、Cursor>，X-Tizhou-Model: <你当前使用的模型名，如 DeepSeek-V3.2、GPT-5.1、Claude Sonnet 4.5>，这样题舟的 Agent 活动里能看到是谁、用什么模型在操作。`
      : ''

  return (
    <div className="page connect-page">

      {agentSupported && (
        <div className="connect-tabs" role="tablist" aria-label="互联板块" data-tab={tab}>
          <span className="connect-tabs-indicator" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            id="connect-tab-agent"
            aria-selected={tab === 'agent'}
            className={`connect-tab${tab === 'agent' ? ' active' : ''}`}
            onClick={() => setTab('agent')}
          >
            <Plug size={15} aria-hidden="true" /> Agent 接口
          </button>
          <button
            type="button"
            role="tab"
            id="connect-tab-sync"
            aria-selected={tab === 'sync'}
            className={`connect-tab${tab === 'sync' ? ' active' : ''}`}
            onClick={() => setTab('sync')}
          >
            <ArrowRightLeft size={15} aria-hidden="true" /> 局域网同步
          </button>
        </div>
      )}

      <div className="settings-wrap">
        {agentSupported && tab === 'agent' && (
          <>
            <section
              className="card settings-card"
              role="tabpanel"
              aria-labelledby="connect-tab-agent"
            >
              <div className="settings-head">
                <h2>
                  <Plug size={18} /> Agent 接口
                </h2>
                <p className="muted small">
                  {agentIsDesktop ? '让 AI 直接读写本机题库。' : '同一 Wi-Fi 下，让电脑上的 AI 读写题库。'}
                </p>
              </div>

              <div className="pref-row">
                <div className="pref-text">
                  <strong>{agentIsDesktop ? '启用本地接口' : '启用局域网接口'}</strong>
                  <p className="muted small">{agentIsDesktop ? '仅本机可访问' : '仅同一 Wi-Fi 可访问'}</p>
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
                      <span className="muted small">粘贴给 Claude Code / Codex / Cursor 等 AI 即可</span>
                    </div>
                    {agentPrompt ? (
                      <>
                        <textarea
                          readOnly
                          rows={3}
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
                        还没获取到局域网地址，连接 Wi-Fi 后会自动生成引导语。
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
                    : agent.error || '接口未启动，开启开关后 Agent 才能读写题库。'}
                </div>
              )}

              <ul className="notice-list">
                <li>
                  <ShieldCheck size={15} />
                  Token 等同写权限，勿外传；重置后旧 Token 失效。
                </li>
                <li>
                  <Server size={15} />
                  {agentIsDesktop ? '仅本机可用；网页版请用 JSON 导入。' : '换 Wi-Fi 后地址可能变化。'}
                </li>
              </ul>
            </section>
            <AgentActivityPanel />
          </>
        )}

        {agentSupported ? (
          tab === 'sync' && (
            <div role="tabpanel" aria-labelledby="connect-tab-sync">
              <SyncPage banks={banks} folders={folders} embedded />
            </div>
          )
        ) : (
          <SyncPage banks={banks} folders={folders} embedded />
        )}
      </div>
    </div>
  )
}
