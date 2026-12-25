import { useEffect, useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { Modal } from './Modal'
import { harmonyAgentActivity } from '../lib/harmonyAgent'

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function formatClock(at: number): string {
  const date = new Date(at)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

function formatDate(at: number): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return '—'
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`
  return date.getFullYear() === new Date().getFullYear()
    ? monthDay
    : `${date.getFullYear()}年${monthDay}`
}

function formatDateTime(at: number): string {
  return `${formatDate(at)} ${formatClock(at)}`
}

function relativeTime(at: number): string {
  const diff = Date.now() - at
  if (!Number.isFinite(diff) || diff < 5000) return '刚刚'
  if (diff < 60_000) return `${Math.floor(diff / 1000)} 秒前`
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return formatDate(at)
}

export function AgentActivityPanel() {
  const hasDesktop = Boolean(window.tizhouDesktop?.agentActivity)
  const hasHarmony = Boolean(window.tizhouHarmony?.agentActivity)
  const supported = hasDesktop || hasHarmony
  const canClear = Boolean(window.tizhouDesktop?.agentActivityClear)
  const [snapshot, setSnapshot] = useState<AgentActivitySnapshot | null>(null)
  const [error, setError] = useState('')
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [clearing, setClearing] = useState(false)
  // 「N 分钟前」只在重渲染时才会重算：快照没变化（Agent 停止请求）时数字会停在原地，
  // 看起来像时钟坏了。这里每 20 秒强制走一次渲染，让相对时间始终保持真实。
  const [, setTick] = useState(0)

  const loadSnapshot = async () => {
    if (!supported) return
    try {
      const desktopApi = window.tizhouDesktop?.agentActivity
      const next = desktopApi ? await desktopApi(200) : await harmonyAgentActivity(200)
      setSnapshot(next)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取 Agent 活动失败')
    }
  }

  useEffect(() => {
    if (!supported) return
    void loadSnapshot()
    const timer = window.setInterval(() => {
      void loadSnapshot()
    }, 3000)
    const ticker = window.setInterval(() => {
      setTick((value) => value + 1)
    }, 20000)
    return () => {
      window.clearInterval(timer)
      window.clearInterval(ticker)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported])

  const refresh = async () => {
    setRefreshing(true)
    try {
      await loadSnapshot()
    } finally {
      setRefreshing(false)
    }
  }

  const clearActivity = async () => {
    if (clearing) return
    const clearApi = window.tizhouDesktop?.agentActivityClear
    if (!clearApi) return
    if (!window.confirm('确定清空全部 Agent 活动记录吗？')) return
    setClearing(true)
    try {
      await clearApi()
      await loadSnapshot()
      setActiveKey(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '清空 Agent 活动记录失败')
    } finally {
      setClearing(false)
    }
  }

  if (!supported) return null

  const agents = snapshot?.agents ?? []
  const events = snapshot?.events ?? []
  const activeCount = snapshot?.activeCount ?? 0
  const activeAgent =
    activeKey !== null ? (agents.find((agent) => agent.key === activeKey) ?? null) : null
  const activeEvents = activeAgent
    ? events.filter((event) => event.agentKey === activeAgent.key).slice(0, 50)
    : []

  return (
    <>
      <section className="card settings-card agent-activity">
        <div className="agent-activity-head">
          <div className="settings-head">
            <h2>Agent 活动</h2>
          </div>
          <div className="agent-activity-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : undefined} /> 刷新
            </button>
            {canClear && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void clearActivity()}
                disabled={clearing || snapshot === null}
              >
                清空记录
              </button>
            )}
          </div>
        </div>

        <p className="agent-activity-overview">
          当前在线 {activeCount} 个 Agent · 共记录 {events.length} 次操作
        </p>

        {snapshot === null ? (
          <div className="agent-activity-empty">正在读取 Agent 活动…</div>
        ) : agents.length === 0 ? (
          <div className="agent-activity-empty">
            还没有调用记录。把引导语复制给 AI，首次请求后会出现在这里。
          </div>
        ) : (
          <div className="agent-activity-list">
            {agents.map((agent) => (
              <button
                key={agent.key}
                type="button"
                className="agent-activity-row"
                onClick={() => setActiveKey(agent.key)}
              >
                <span
                  className={`agent-activity-dot${agent.online ? ' online' : ''}`}
                  role="img"
                  aria-label={agent.online ? '在线' : '离线'}
                />
                <span className="agent-activity-body">
                  <span className="agent-activity-name" title={agent.userAgent || undefined}>
                    {agent.name}
                  </span>
                  {agent.model && (
                    <span className="agent-activity-model" title="上报的模型名">
                      {agent.model}
                    </span>
                  )}
                  <span className="agent-activity-meta">
                    最近活跃 {relativeTime(agent.lastAt)}
                  </span>
                  <span className="agent-activity-meta">
                    {agent.total} 次操作 · 最近：{agent.lastAction}
                  </span>
                </span>
                <ChevronRight size={16} className="agent-activity-chevron" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        {error && <p className="agent-activity-error">读取 Agent 活动失败：{error}</p>}
      </section>

      {activeAgent && (
        <Modal open title={activeAgent.name} onClose={() => setActiveKey(null)}>
          <div className="agent-activity-detail">
            <dl className="agent-activity-detail-grid">
              <div className="agent-activity-detail-wide">
                <dt>User-Agent</dt>
                <dd>{activeAgent.userAgent || '—'}</dd>
              </div>
              <div>
                <dt>模型</dt>
                <dd>{activeAgent.model || '—'}</dd>
              </div>
              <div>
                <dt>首次活跃时间</dt>
                <dd>{formatDateTime(activeAgent.firstAt)}</dd>
              </div>
              <div>
                <dt>最近活跃时间</dt>
                <dd>{formatDateTime(activeAgent.lastAt)}</dd>
              </div>
              <div>
                <dt>成功/失败次数</dt>
                <dd>
                  <span className="agent-activity-ok">成功 {activeAgent.okCount}</span>
                  <span className="agent-activity-sep"> / </span>
                  <span className="agent-activity-fail">失败 {activeAgent.failCount}</span>
                </dd>
              </div>
            </dl>

            <div className="agent-activity-detail-section">
              <h4>最近操作</h4>
              {activeEvents.length === 0 ? (
                <p className="agent-activity-detail-empty">暂无操作记录</p>
              ) : (
                <ul className="agent-activity-events">
                  {activeEvents.map((event) => (
                    <li key={event.id} className="agent-activity-event">
                      <span className="agent-activity-event-time">{formatClock(event.at)}</span>
                      <span className="agent-activity-event-action">{event.action}</span>
                      <span className="agent-activity-event-path">
                        {event.method} {event.path}
                      </span>
                      <span
                        className={`agent-activity-event-state ${event.ok ? 'ok' : 'fail'}`}
                      >
                        {event.ok ? '成功' : '失败'}
                      </span>
                      <span className="agent-activity-event-ms">{event.durationMs}ms</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
