import type { Bank, Folder, PracticeProgress } from '../types'
import {
  mergeBackup,
  parseBackup,
  type BackupFile,
  type MergeResult,
} from './backup'
import { normalizeBank } from '../storage'

export interface LocalSnapshot {
  deviceName: string
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
}

export type LinkState = 'connecting' | 'connected' | 'failed' | 'closed'

export interface SyncCallbacks {
  onLinkState: (state: LinkState, detail?: string) => void
  onPeer: (info: { name: string; banks: number; questions: number }) => void
  onTransfer: (done: number, total: number) => void
  onMerged: (result: MergeResult) => void
  onError: (message: string) => void
}

type WireMessage =
  | { t: 'hello'; device: string; app: string; version: string; at: number }
  | { t: 'snap-begin'; id: string; bytes: number; chunks: number }
  | { t: 'snap-chunk'; id: string; i: number; data: string }
  | { t: 'snap-done'; id: string }

interface SignalPayload {
  v: 1
  t: 'offer' | 'answer'
  sdp: string
}

const CODE_PREFIX = 'TZ1'
const CHUNK_SIZE = 12000
const EXCHANGE_TIMEOUT = 30_000

// 仅用于辅助穿透；同一局域网下会优先使用主机候选地址
const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
]

export function detectDeviceName(): string {
  if (window.tizhouDesktop) return 'Windows 桌面版'
  if (window.tizhouHarmony) return '鸿蒙设备'
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'Android 设备'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS 设备'
  if (/Macintosh/i.test(ua)) return 'Mac 浏览器'
  return '网页浏览器'
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function encodeCode(payload: SignalPayload): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  const packed = await deflateRaw(bytes)
  if (packed) return `${CODE_PREFIX}z.${toBase64Url(packed)}`
  return `${CODE_PREFIX}j.${toBase64Url(bytes)}`
}

async function decodeCode(code: string): Promise<SignalPayload> {
  const text = code.trim().replace(/\s+/g, '')
  if (!text.startsWith(`${CODE_PREFIX}`)) {
    throw new Error('连接码格式不正确，请重新复制')
  }
  const body = text.slice(CODE_PREFIX.length)
  const mode = body.charAt(0)
  const data = body.slice(2)
  if (!data) throw new Error('连接码内容为空')
  let bytes: Uint8Array
  if (mode === 'z') {
    bytes = await inflateRaw(fromBase64Url(data))
  } else if (mode === 'j') {
    bytes = fromBase64Url(data)
  } else {
    throw new Error('连接码格式不正确，请重新复制')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error('连接码已损坏，请重新复制')
  }
  const payload = parsed as Partial<SignalPayload>
  if (payload.v !== 1 || (payload.t !== 'offer' && payload.t !== 'answer') || typeof payload.sdp !== 'string') {
    throw new Error('连接码内容无法识别')
  }
  return payload as SignalPayload
}

function waitIceComplete(pc: RTCPeerConnection, timeoutMs = 4000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      pc.removeEventListener('icegatheringstatechange', handleChange)
      window.clearTimeout(timer)
      resolve()
    }
    const handleChange = () => {
      if (pc.iceGatheringState === 'complete') finish()
    }
    pc.addEventListener('icegatheringstatechange', handleChange)
    const timer = window.setTimeout(finish, timeoutMs)
  })
}

export function isWebRTCSupported(): boolean {
  return typeof window.RTCPeerConnection === 'function'
}

export class SyncPeer {
  private pc: RTCPeerConnection | null = null
  private channel: RTCDataChannel | null = null
  private callbacks: SyncCallbacks
  private getLocal: () => LocalSnapshot
  private incoming = new Map<string, string[]>()
  private exchangeTimer: number | null = null
  private received: string | null = null
  private closed = false

  constructor(getLocal: () => LocalSnapshot, callbacks: SyncCallbacks) {
    this.getLocal = getLocal
    this.callbacks = callbacks
  }

  private ensurePeer(initiator: boolean): RTCPeerConnection {
    if (this.pc) return this.pc
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    pc.onconnectionstatechange = () => {
      console.info(`[tizhou-sync] connection ${pc.connectionState}`)
      if (this.closed) return
      const state = pc.connectionState
      if (state === 'connected') {
        this.callbacks.onLinkState('connected')
      } else if (state === 'failed') {
        this.callbacks.onLinkState('failed', '连接失败：请让两台设备连接同一个 Wi-Fi（手机开热点时建议改用路由 Wi-Fi）')
      } else if (state === 'disconnected') {
        this.callbacks.onLinkState('connecting', '连接中断，正在尝试恢复…')
      } else if (state === 'closed') {
        this.callbacks.onLinkState('closed')
      }
    }
    pc.ondatachannel = (event) => {
      this.attachChannel(event.channel)
    }
    if (initiator) {
      this.attachChannel(pc.createDataChannel('tizhou-sync', { ordered: true }))
    }
    this.pc = pc
    return pc
  }

  private attachChannel(channel: RTCDataChannel): void {
    this.channel = channel
    channel.binaryType = 'arraybuffer'
    channel.onopen = () => {
      console.info('[tizhou-sync] data channel open')
      this.callbacks.onLinkState('connected')
      this.startExchange()
    }
    channel.onmessage = (event) => {
      this.handleMessage(String(event.data))
    }
    channel.onerror = () => {
      this.callbacks.onError('数据传输失败，请重试')
    }
  }

  async createOffer(): Promise<string> {
    const pc = this.ensurePeer(true)
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await waitIceComplete(pc)
    if (!pc.localDescription) throw new Error('本地连接信息生成失败')
    return encodeCode({ v: 1, t: 'offer', sdp: pc.localDescription.sdp })
  }

  async acceptOffer(code: string): Promise<string> {
    const payload = await decodeCode(code)
    if (payload.t !== 'offer') throw new Error('这是应答码，请粘贴创建方的连接码')
    const pc = this.ensurePeer(false)
    await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp })
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    await waitIceComplete(pc)
    if (!pc.localDescription) throw new Error('应答信息生成失败')
    return encodeCode({ v: 1, t: 'answer', sdp: pc.localDescription.sdp })
  }

  async acceptAnswer(code: string): Promise<void> {
    const payload = await decodeCode(code)
    if (payload.t !== 'answer') throw new Error('这是创建码，请粘贴对方的应答码')
    if (!this.pc) throw new Error('请先生成创建码')
    await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp })
  }

  private startExchange(): void {
    const snapshot = this.getLocal()
    this.send({
      t: 'hello',
      device: snapshot.deviceName,
      app: 'tizhou',
      version: '1',
      at: Date.now(),
    })
    void this.sendSnapshot()
    this.exchangeTimer = window.setTimeout(() => {
      if (!this.received && !this.closed) {
        this.callbacks.onError('等待对方数据超时，请重新连接')
      }
    }, EXCHANGE_TIMEOUT)
  }

  private async sendSnapshot(): Promise<void> {
    const snapshot = this.getLocal()
    const payload: BackupFile = {
      app: 'tizhou',
      version: 1,
      exportedAt: Date.now(),
      banks: snapshot.banks,
      folders: snapshot.folders,
      progress: Object.values(snapshot.progress),
    }
    const json = JSON.stringify(payload)
    const data = toBase64Url(new TextEncoder().encode(json))
    const chunks = Math.max(1, Math.ceil(data.length / CHUNK_SIZE))
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    this.send({ t: 'snap-begin', id, bytes: data.length, chunks })
    for (let i = 0; i < chunks; i += 1) {
      await this.waitForBuffer()
      this.send({
        t: 'snap-chunk',
        id,
        i,
        data: data.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      })
      this.callbacks.onTransfer(Math.round(((i + 1) / chunks) * 100), 100)
    }
    this.send({ t: 'snap-done', id })
  }

  private async waitForBuffer(): Promise<void> {
    const channel = this.channel
    if (!channel || channel.bufferedAmount < 512 * 1024) return
    channel.bufferedAmountLowThreshold = 256 * 1024
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        channel.removeEventListener('bufferedamountlow', finish)
        resolve()
      }
      channel.addEventListener('bufferedamountlow', finish)
      window.setTimeout(finish, 3000)
    })
  }

  private send(message: WireMessage): void {
    const channel = this.channel
    if (!channel || channel.readyState !== 'open') return
    channel.send(JSON.stringify(message))
  }

  private handleMessage(raw: string): void {
    let message: WireMessage
    try {
      message = JSON.parse(raw) as WireMessage
    } catch {
      return
    }

    if (message.t === 'hello') {
      this.callbacks.onPeer({
        name: message.device || '另一台设备',
        banks: 0,
        questions: 0,
      })
      return
    }

    if (message.t === 'snap-begin') {
      this.incoming.set(message.id, [])
      return
    }

    if (message.t === 'snap-chunk') {
      const list = this.incoming.get(message.id)
      if (list) list[message.i] = message.data
      return
    }

    if (message.t === 'snap-done') {
      const list = this.incoming.get(message.id)
      this.incoming.delete(message.id)
      if (!list) return
      void this.applySnapshot(list.join(''))
    }
  }

  private async applySnapshot(base64: string): Promise<void> {
    try {
      const text = new TextDecoder().decode(fromBase64Url(base64))
      let backup: BackupFile
      try {
        backup = parseBackup(text)
      } catch (err) {
        const message = err instanceof Error ? err.message : ''
        if (!message.includes('没有题库')) throw err
        backup = { app: 'tizhou', version: 1, exportedAt: Date.now(), banks: [] }
      }
      backup.banks = backup.banks.map((bank) => normalizeBank(bank))
      const local = this.getLocal()
      const result = mergeBackup(local.banks, local.folders, local.progress, backup)
      this.received = base64
      if (this.exchangeTimer) {
        window.clearTimeout(this.exchangeTimer)
        this.exchangeTimer = null
      }
      this.callbacks.onPeer({
        name: '',
        banks: backup.banks.length,
        questions: backup.banks.reduce((sum, b) => sum + b.questions.length, 0),
      })
      this.callbacks.onMerged(result)
      this.callbacks.onTransfer(100, 100)
    } catch (err) {
      this.callbacks.onError(
        err instanceof Error ? `同步数据处理失败：${err.message}` : '同步数据处理失败',
      )
    }
  }

  close(): void {
    this.closed = true
    if (this.exchangeTimer) {
      window.clearTimeout(this.exchangeTimer)
      this.exchangeTimer = null
    }
    try {
      this.channel?.close()
    } catch {
      // ignore
    }
    try {
      this.pc?.close()
    } catch {
      // ignore
    }
    this.channel = null
    this.pc = null
  }
}
