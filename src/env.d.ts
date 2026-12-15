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

// 鸿蒙侧由原生发起网络请求（WebView 页面源于本地，直接 fetch 会被 CORS 拦截）
interface HarmonyUpdatePayload {
  id: string
  ok: boolean
  body?: string
  error?: string
}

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
    udpStart?: () => void
    udpStop?: () => void
    udpAdvertise?: (payloads: string[]) => void
    udpSend?: (address: string, payload: string) => void
    onUdpMessage?: (cb: (msg: { data: string; address: string }) => void) => () => void
    /** 启停本地 Agent 接口，返回当前端口与 Token */
    agentConfigure?: (options: { enabled: boolean }) => Promise<AgentStatus>
    agentStatus?: () => Promise<AgentStatus>
    agentRegenerateToken?: () => Promise<AgentStatus>
    onAgentRequest?: (cb: (request: AgentBridgeRequest) => void) => () => void
    agentResponse?: (id: string, result: AgentBridgeResponse) => void
  }
  tizhouHarmony?: {
    setTheme: (theme: 'light' | 'dark') => void
    checkUpdate: (requestId: string) => void
    openExternal?: (url: string) => void
    vibrate?: (duration?: number) => void
    saveBackup?: (content: string, fileName: string) => void
    pickBackup?: () => void
    startScan?: () => void
    startUdp?: () => void
    stopUdp?: () => void
    udpAdvertise?: (payloadsJson: string) => void
    udpSend?: (address: string, payload: string) => void
    /** 鸿蒙局域网 Agent 接口：启停、查询状态、重置 Token */
    agentStatus?: (requestId: string) => void
    agentConfigure?: (requestId: string, enabled: string) => void
    agentResetToken?: (requestId: string) => void
  }
  __tizhouUpdateResult?: (payload: HarmonyUpdatePayload) => void
  __tizhouScanResult?: (payload: HarmonyScanPayload) => void
  __tizhouBackupStart?: () => void
  __tizhouBackupChunk?: (chunk: string) => void
  __tizhouBackupText?: (payload: HarmonyBackupPayload) => void
  __tizhouUdpMessage?: (payload: { data: string; address: string }) => void
  /** 鸿蒙原生 → 页面：把局域网 HTTP 请求转成一次 Agent 调用 */
  __tizhouAgentBegin?: (action: string, metaJson: string) => void
  __tizhouAgentChunk?: (chunk: string) => void
  __tizhouAgentRun?: () => string
  /** 页面 → 鸿蒙原生：回传 Agent 接口状态 */
  __tizhouAgentStatus?: (payload: HarmonyAgentStatusPayload) => void
}
