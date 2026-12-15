interface HarmonyAgentPending {
  resolve: (status: AgentStatus) => void
  reject: (error: Error) => void
  timer: number
}

const pending = new Map<string, HarmonyAgentPending>()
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
