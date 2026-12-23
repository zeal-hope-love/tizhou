declare const __APP_VERSION__: string

type DesktopUpdateResult =
  | {
      ok: true
      data: {
        version: string
        notes?: string
        publishedAt?: string
        downloadUrl?: string
      }
    }
  | { ok: false; error: string }

// 鸿蒙原生读取备份文件后的回传内容
interface HarmonyBackupPayload {
  ok: boolean
  text: string
  canceled?: boolean
  error?: string
}

// 主进程转到页面的 Agent 请求：数据仍由渲染进程执行
interface AgentBridgeRequest {
  id: string
  action: string
  payload?: Record<string, unknown>
}

interface AgentBridgeResponse {
  ok: boolean
  data?: unknown
  error?: string
}

interface AgentStatus {
  supported: boolean
  enabled: boolean
  port?: number
  token?: string
  url?: string
  error?: string
}

interface AgentActivityEvent {
  id: string
  at: number
  agentKey: string
  agent: string
  /** 请求头 X-Tizhou-Model 上报的模型名，可缺省 */
  model?: string
  method: string
  path: string
  action: string
  ok: boolean
  status: number
  durationMs: number
}

interface AgentActivityAgent {
  key: string
  name: string
  userAgent?: string
  /** 最近一次请求上报的模型名，可缺省 */
  model?: string
  firstAt: number
  lastAt: number
  total: number
  okCount: number
  failCount: number
  lastAction: string
  online: boolean
}

interface AgentActivitySnapshot {
  supported: boolean
  agents: AgentActivityAgent[]
  events: AgentActivityEvent[]
  activeCount: number
  windowMs: number
}

// 鸿蒙原生回传的 Agent 接口状态
interface HarmonyAgentStatusPayload {
  requestId: string
  ok: boolean
  enabled: boolean
  port?: number
  token?: string
  url?: string
  error?: string
}

// 鸿蒙原生回传的 Agent 活动快照
interface HarmonyAgentActivityPayload {
  requestId: string
  ok: boolean
  data?: AgentActivitySnapshot
  error?: string
}

// 鸿蒙原生扫码结果
interface HarmonyScanPayload {
  ok: boolean
  text: string
  error?: string
}

interface Window {
  tizhouDesktop?: {
    platform: string
    setTitlebarTheme: (theme: 'light' | 'dark') => void
    checkUpdate: () => Promise<DesktopUpdateResult>
    /** 计算机名，用于局域网设备列表显示 */
    hostname?: () => Promise<string>
    /** 本机局域网 IPv4 地址，写进连接二维码供扫码方单播回传 */
    lanAddresses?: () => Promise<string[]>
    udpStart?: () => void
    udpStop?: () => void
    udpAdvertise?: (payloads: string[]) => void
    udpSend?: (address: string, payload: string) => void
    onUdpMessage?: (cb: (msg: { data: string; address: string }) => void) => () => void
    /** 启停本地 Agent 接口，返回当前端口与 Token */
    agentConfigure?: (options: { enabled: boolean }) => Promise<AgentStatus>
    agentStatus?: () => Promise<AgentStatus>
    /** Agent 活动快照（最近 2 分钟在线窗口，events 最新在前） */
    agentActivity?: (limit?: number) => Promise<AgentActivitySnapshot>
    agentActivityClear?: () => Promise<AgentActivitySnapshot>
    agentRegenerateToken?: () => Promise<AgentStatus>
    onAgentRequest?: (cb: (request: AgentBridgeRequest) => void) => () => void
    agentResponse?: (id: string, result: AgentBridgeResponse) => void
  }
  tizhouHarmony?: {
    setTheme: (theme: 'light' | 'dark') => void
    /** 同步“当前页面是否有上一级”：'1' 有，'0' 无；鸿蒙系统返回键据此决定层级回退还是双击退出 */
    setBackAvailable?: (value: string) => void
    openExternal?: (url: string) => void
    vibrate?: (duration?: number) => void
    saveBackup?: (content: string, fileName: string) => void
    pickBackup?: () => void
    startScan?: () => void
    /** 本机局域网 IPv4 地址（JSON 数组），写进连接二维码供扫码方单播回传 */
    getLanAddresses?: () => string
    startUdp?: () => void
    stopUdp?: () => void
    udpAdvertise?: (payloadsJson: string) => void
    udpSend?: (address: string, payload: string) => void
    /** 鸿蒙局域网 Agent 接口：启停、查询状态、重置 Token、活动快照 */
    agentStatus?: (requestId: string) => void
    agentConfigure?: (requestId: string, enabled: string) => void
    agentResetToken?: (requestId: string) => void
    agentActivity?: (requestId: string) => void
  }
  __tizhouScanResult?: (payload: HarmonyScanPayload) => void
  __tizhouBackupStart?: () => void
  __tizhouBackupChunk?: (chunk: string) => void
  __tizhouBackupText?: (payload: HarmonyBackupPayload) => void
  __tizhouUdpMessage?: (payload: { data: string; address: string }) => void
  /** 原生壳 → 页面：代理网页端发来的 /api/sync/* HTTP 请求（返回 JSON 字符串） */
  __tizhouSyncHttp?: (requestJson: string) => string
  /** 鸿蒙原生 → 页面：把局域网 HTTP 请求转成一次 Agent 调用 */
  __tizhouAgentBegin?: (action: string, metaJson: string) => void
  __tizhouAgentChunk?: (chunk: string) => void
  __tizhouAgentRun?: () => string
  /** 页面 → 鸿蒙原生：回传 Agent 接口状态 */
  __tizhouAgentStatus?: (payload: HarmonyAgentStatusPayload) => void
  /** 鸿蒙原生 → 页面：回传 Agent 活动快照 */
  __tizhouAgentActivity?: (payload: HarmonyAgentActivityPayload) => void
}
