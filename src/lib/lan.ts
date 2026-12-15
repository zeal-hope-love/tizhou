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
