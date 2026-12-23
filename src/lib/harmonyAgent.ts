interface HarmonyAgentPending {
  resolve: (status: AgentStatus) => void
  reject: (error: Error) => void
  timer: number
}

interface HarmonyAgentActivityPending {
  resolve: (snapshot: AgentActivitySnapshot) => void
  reject: (error: Error) => void
  timer: number
}

const pending = new Map<string, HarmonyAgentPending>()
const activityPending = new Map<string, HarmonyAgentActivityPending>()
let installed = false

function ensureInstalled(): void {
  if (installed) return
  installed = true
  window.__tizhouAgentStatus = (payload) => {
    const item = pending.get(payload.requestId)
    if (!item) return
    pending.delete(payload.requestId)
    window.clearTimeout(item.timer)
    item.resolve({
      supported: true,
      enabled: Boolean(payload.ok && payload.enabled),
      port: payload.port,
      token: payload.token,
      url: payload.url,
      error: payload.error || undefined,
    })
  }
  window.__tizhouAgentActivity = (payload) => {
    const item = activityPending.get(payload.requestId)
    if (!item) return
    activityPending.delete(payload.requestId)
    window.clearTimeout(item.timer)
    if (!payload.ok) {
      item.reject(new Error(payload.error || '读取 Agent 活动失败'))
      return
    }
    item.resolve(
      payload.data ?? {
        supported: true,
        agents: [],
        events: [],
        activeCount: 0,
        windowMs: 120000,
      },
    )
  }
}

function send(invoke: (requestId: string) => void): Promise<AgentStatus> {
  ensureInstalled()
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('读取 Agent 接口状态超时，请重试'))
    }, 8000)
    pending.set(requestId, { resolve, reject, timer })
    try {
      invoke(requestId)
    } catch (err) {
      window.clearTimeout(timer)
      pending.delete(requestId)
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}

export function harmonyAgentStatus(): Promise<AgentStatus> {
  const bridge = window.tizhouHarmony
  if (!bridge?.agentStatus) {
    return Promise.reject(new Error('当前鸿蒙版本不支持 Agent 接口'))
  }
  return send((id) => bridge.agentStatus?.(id))
}

export function harmonyAgentConfigure(enabled: boolean): Promise<AgentStatus> {
  const bridge = window.tizhouHarmony
  if (!bridge?.agentConfigure) {
    return Promise.reject(new Error('当前鸿蒙版本不支持 Agent 接口'))
  }
  return send((id) => bridge.agentConfigure?.(id, enabled ? '1' : '0'))
}

export function harmonyAgentResetToken(): Promise<AgentStatus> {
  const bridge = window.tizhouHarmony
  if (!bridge?.agentResetToken) {
    return Promise.reject(new Error('当前鸿蒙版本不支持 Agent 接口'))
  }
  return send((id) => bridge.agentResetToken?.(id))
}

export function harmonyAgentActivity(limit = 200): Promise<AgentActivitySnapshot> {
  const bridge = window.tizhouHarmony
  if (!bridge?.agentActivity) {
    return Promise.reject(new Error('当前鸿蒙版本不支持 Agent 活动'))
  }
  ensureInstalled()
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 200
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      activityPending.delete(requestId)
      reject(new Error('读取 Agent 活动超时，请重试'))
    }, 8000)
    activityPending.set(requestId, {
      resolve: (snapshot) => {
        if (snapshot.events.length > max) {
          resolve({ ...snapshot, events: snapshot.events.slice(0, max) })
        } else {
          resolve(snapshot)
        }
      },
      reject,
      timer,
    })
    try {
      bridge.agentActivity?.(requestId)
    } catch (err) {
      window.clearTimeout(timer)
      activityPending.delete(requestId)
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}
