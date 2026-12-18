export const LAN_PORT = 47833
const CHUNK_SIZE = 600

interface LanChunk {
  /** 分片总数 */
  total: number
  /** 当前分片序号 */
  idx: number
  /** 分片内容 */
  data: string
}

export interface LanAnnounceMessage extends LanChunk {
  t: 'tz-announce'
  v: 1
  room: string
  /** 发送方实例 id，用于过滤本机广播与匹配拒绝消息 */
  inst: string
  device: string
  /** 发送方所在端：web / desktop / harmony */
  plat: string
  at: number
}

export interface LanJoinMessage extends LanChunk {
  t: 'tz-join'
  v: 1
  room: string
  inst: string
  device: string
  plat: string
  /** 本次配对的随机标识，用于丢弃上一次已取消请求的残留分片 */
  req: string
}

export interface LanProbeMessage {
  t: 'tz-probe'
  v: 1
  inst: string
  device: string
  at: number
}

/** 请求方单播给被请求方：请对方确认是否配对 */
export interface LanRequestMessage {
  t: 'tz-request'
  v: 1
  room: string
  inst: string
  device: string
  plat: string
  req: string
  at: number
}

/** 被请求方回应：请求已收到，等待本机确认 */
export interface LanAckMessage {
  t: 'tz-ack'
  v: 1
  room: string
  inst: string
  at: number
}

/** 被请求方同意配对；inst 为目标请求方 */
export interface LanAcceptMessage {
  t: 'tz-accept'
  v: 1
  room: string
  inst: string
  at: number
}

/** 被请求方拒绝；inst 为目标请求方 */
export interface LanRejectMessage {
  t: 'tz-reject'
  v: 1
  inst: string
  why: 'busy' | 'deny'
  at: number
}

/** 请求方取消请求；inst 为请求方自身 */
export interface LanAbortMessage {
  t: 'tz-abort'
  v: 1
  room: string
  inst: string
  at: number
}

export type LanMessage =
  | LanAnnounceMessage
  | LanJoinMessage
  | LanProbeMessage
  | LanRequestMessage
  | LanAckMessage
  | LanAcceptMessage
  | LanRejectMessage
  | LanAbortMessage

export interface LanDevice {
  room: string
  inst: string
  device: string
  plat: string
  address: string
  offerCode: string
  updatedAt: number
}

export interface LanBridge {
  start: () => void
  stop: () => void
  advertise: (payloads: string[]) => void
  send: (address: string, payload: string) => void
  onMessage: (cb: (data: string, address: string) => void) => () => void
}

// 浏览器拿不到 UDP，只有鸿蒙原生与桌面版能参与局域网配对
export function lanSupported(): boolean {
  return Boolean(window.tizhouHarmony?.startUdp || window.tizhouDesktop?.udpStart)
}

/** 配对二维码载荷：新版只带本机 IP、端口与一次性令牌；旧版字段仅用于兼容已发出的二维码 */
export interface LanQrPayload {
  v: number
  token: string
  /** 亮码设备的局域网 IPv4 地址（可能同时有 Wi-Fi 与热点地址） */
  addrs: string[]
  /** 配对 HTTP 端口，缺省为 17872 */
  port?: number
  /** 以下为旧版 v1 二维码字段，仅兼容使用 */
  room?: string
  inst?: string
  device?: string
  plat?: string
  code?: string
}

const QR_PREFIX = 'TZQR1.'
const QR_PAIR_PREFIX = 'tizhou://pair?'
export const SYNC_HTTP_PORT = 17872

export function isLanIPv4(value: string): boolean {
  const parts = value.trim().split('.')
  if (parts.length !== 4) return false
  const nums = parts.map((item) => Number(item))
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  if (nums[0] === 0 || nums[0] === 127) return false
  // 169.254.x.x 是链路本地地址，不能用于跨设备访问
  if (nums[0] === 169 && nums[1] === 254) return false
  return true
}

/** 取本机局域网 IPv4（桌面 IPC / 鸿蒙原生 getLanAddresses） */
export async function collectLanAddresses(): Promise<string[]> {
  const out = new Set<string>()
  const add = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (typeof item === 'string' && isLanIPv4(item)) out.add(item)
    }
  }
  try {
    const desktop = window.tizhouDesktop
    if (desktop?.lanAddresses) add(await desktop.lanAddresses())
  } catch {
    // 桌面端拿不到地址时退回广播
  }
  try {
    const harmony = window.tizhouHarmony
    if (harmony?.getLanAddresses) add(JSON.parse(harmony.getLanAddresses() || '[]'))
  } catch {
    // 鸿蒙端拿不到地址时退回广播
  }
  return [...out]
}

function fromBase64UrlUtf8(value: string): string {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

/**
 * 新版二维码只编码 IP、端口和一次性令牌，例如：
 * tizhou://pair?ip=192.168.43.1,192.168.1.5&port=17872&token=ixxx
 * 真正的 WebRTC 协商信息由扫码方通过 HTTP 接口按令牌向亮码方获取。
 */
export function encodeLanQr(payload: {
  token: string
  addrs?: string[]
  port?: number
}): string {
  const addrs = (payload.addrs ?? []).filter(isLanIPv4)
  const port = payload.port && payload.port > 0 ? payload.port : SYNC_HTTP_PORT
  const query = [
    `ip=${addrs.join(',')}`,
    `port=${port}`,
    `token=${encodeURIComponent(payload.token)}`,
  ].join('&')
  return QR_PAIR_PREFIX + query
}

export function decodeLanQr(text: string): LanQrPayload | null {
  const trimmed = text.trim()
  if (trimmed.toLowerCase().startsWith(QR_PAIR_PREFIX)) {
    try {
      const query = trimmed.slice(QR_PAIR_PREFIX.length)
      const params = new URLSearchParams(query)
      const token = params.get('token') || ''
      if (!token) return null
      const rawAddrs = (params.get('ip') || params.get('ips') || '').split(',')
      const addrs = Array.from(
        new Set(rawAddrs.map((item) => item.trim()).filter(isLanIPv4)),
      )
      const rawPort = Number(params.get('port') || '')
      const port =
        Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536
          ? rawPort
          : SYNC_HTTP_PORT
      return { v: 2, token, addrs, port }
    } catch {
      return null
    }
  }
  if (!trimmed.startsWith(QR_PREFIX)) return null
  try {
    const value = JSON.parse(fromBase64UrlUtf8(trimmed.slice(QR_PREFIX.length))) as Partial<LanQrPayload>
    if (
      value.v !== 1 ||
      typeof value.room !== 'string' ||
      typeof value.inst !== 'string' ||
      typeof value.token !== 'string' ||
      typeof value.code !== 'string' ||
      !value.code
    ) {
      return null
    }
    return {
      v: 1,
      room: value.room,
      inst: value.inst,
      device: typeof value.device === 'string' ? value.device : '',
      plat: typeof value.plat === 'string' ? value.plat : '',
      token: value.token,
      code: value.code,
      addrs: Array.isArray(value.addrs)
        ? value.addrs.filter((item): item is string => typeof item === 'string' && isLanIPv4(item))
        : [],
    }
  } catch {
    return null
  }
}

export function isAppPlatform(): boolean {
  return Boolean(window.tizhouHarmony || window.tizhouDesktop)
}

export function randomInst(): string {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function splitText(text: string): string[] {
  const out: string[] = []
  for (let i = 0; i < text.length; i += CHUNK_SIZE) {
    out.push(text.slice(i, i + CHUNK_SIZE))
  }
  return out
}

export function createLanBridge(): LanBridge | null {
  const harmony = window.tizhouHarmony
  if (harmony?.startUdp) {
    return {
      start: () => harmony.startUdp?.(),
      stop: () => harmony.stopUdp?.(),
      advertise: (payloads) => harmony.udpAdvertise?.(JSON.stringify(payloads)),
      send: (address, payload) => harmony.udpSend?.(address, payload),
      onMessage: (cb) => {
        // 鸿蒙原生直接把 { data, address } 对象传进来
        window.__tizhouUdpMessage = (payload: { data: string; address: string }) => {
          if (payload?.data) cb(payload.data, payload.address ?? '')
        }
        return () => {
          window.__tizhouUdpMessage = undefined
        }
      },
    }
  }
  const desktop = window.tizhouDesktop
  if (desktop?.udpStart) {
    return {
      start: () => desktop.udpStart?.(),
      stop: () => desktop.udpStop?.(),
      advertise: (payloads) => desktop.udpAdvertise?.(payloads),
      send: (address, payload) => desktop.udpSend?.(address, payload),
      onMessage: (cb) => {
        const off = desktop.onUdpMessage?.((msg) => {
          if (msg?.data) cb(msg.data, msg.address ?? '')
        })
        return () => off?.()
      },
    }
  }
  return null
}
