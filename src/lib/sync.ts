import type { AnswerRecord, Bank, Folder, PracticeProgress, PracticeRecord } from '../types'
import {
  mergeBackup,
  parseBackup,
  type BackupFile,
  type MergeResult,
} from './backup'
import { normalizeBank } from '../storage'
import { collectFolderClosure, folderPathName } from './folders'
import { detectPlatform } from './update'

export interface LocalSnapshot {
  deviceName: string
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  history: AnswerRecord[]
  records: PracticeRecord[]
}

export type LinkState = 'connecting' | 'connected' | 'failed' | 'closed'

export interface PeerFolderInfo {
  id: string
  name: string
  parentId?: string
}

export interface PeerBankInfo {
  id: string
  name: string
  questionCount: number
  updatedAt: number
  folderName?: string
  folderId?: string
}

export interface SyncCallbacks {
  onLinkState: (state: LinkState, detail?: string) => void
  onPeer: (info: { name: string; platform?: string }) => void
  onManifest: (banks: PeerBankInfo[], folders?: PeerFolderInfo[]) => void
  onTransfer: (done: number, total: number) => void
  /** 开始传输：send 表示本机在发送，recv 表示本机在接收 */
  onTransferStart: (dir: 'send' | 'recv') => void
  onTransferEnd: (dir: 'send' | 'recv') => void
  onMerged: (result: MergeResult, importedBanks: number, importedQuestions: number) => void
  onError: (message: string) => void
  /** 对端主动断开配对 */
  onBye: () => void
}

type WireMessage =
  | { t: 'hello'; device: string; platform?: string; app: string; version: string; at: number }
  | { t: 'manifest'; banks: PeerBankInfo[]; folders?: PeerFolderInfo[]; at: number }
  | { t: 'want'; bankIds: string[]; includeHistory?: boolean }
  | { t: 'snap-begin'; id: string; bytes: number; chunks: number }
  | { t: 'snap-chunk'; id: string; i: number; data: string }
  | { t: 'snap-done'; id: string }
  | { t: 'bye' }

interface SignalPayload {
  v: 1
  t: 'offer' | 'answer'
  sdp: string
}

const CODE_PREFIX = 'TZ1'
const CHUNK_SIZE = 12000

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

/** 从 SDP 中提取本地候选的 IPv4 地址（给二维码里的扫码方做 UDP 单播用） */
export function extractSdpAddresses(sdp: string): string[] {
  const out = new Set<string>()
  for (const line of sdp.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('a=candidate:')) continue
    const parts = trimmed.slice(2).split(/\s+/)
    const address = parts[4] || ''
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(address)) continue
    if (address === '0.0.0.0' || address.startsWith('127.')) continue
    out.add(address)
  }
  return [...out]
}

/** 手机开热点/多网卡时浏览器可能只把蜂窝地址写进候选；把真实局域网 IP 补成 host 候选 */
export function addSdpHostAddresses(sdp: string, addrs: string[]): string {
  const valid = addrs.filter((item) => /^(\d{1,3}\.){3}\d{1,3}$/.test(item) && !item.startsWith('127.'))
  if (!valid.length) return sdp
  const lines = sdp.split(/\r?\n/)
  const existing = new Set<string>()
  const extras: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('a=candidate:')) continue
    const parts = trimmed.split(/\s+/)
    if (parts.length < 8 || (parts[2] || '').toLowerCase() !== 'udp' || parts[7] !== 'host') continue
    existing.add(parts[4] || '')
  }
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('a=candidate:')) continue
    const parts = trimmed.split(/\s+/)
    if (parts.length < 8 || (parts[2] || '').toLowerCase() !== 'udp' || parts[7] !== 'host') continue
    valid.forEach((addr, index) => {
      if (existing.has(addr)) return
      const copy = parts.slice()
      // foundation 只能含字母数字（不能有 '-'），否则浏览器会忽略整条候选
      copy[0] = `a=candidate:${parts[0].slice('a=candidate:'.length)}L${index}`
      copy[4] = addr
      extras.push(copy.join(' '))
    })
  }
  if (!extras.length) return sdp
  // 必须插在 media section 结束的空行之前，否则候选会落在 SDP 段外被忽略
  let insertAt = lines.length
  while (insertAt > 0 && lines[insertAt - 1].trim() === '') insertAt -= 1
  lines.splice(insertAt, 0, ...extras)
  return lines.join('\r\n')
}

export async function addHostAddressesToCode(code: string, addrs: string[]): Promise<string> {
  const payload = await decodeCode(code)
  const sdp = addSdpHostAddresses(payload.sdp, addrs)
  if (sdp === payload.sdp) return code
  return encodeCode({ ...payload, sdp })
}

// 只解析连接码类型，不建立连接：便于用一个输入框同时接收创建码与应答码
export async function peekSignalType(code: string): Promise<'offer' | 'answer'> {
  const payload = await decodeCode(code)
  return payload.t
}

export class SyncPeer {
  private pc: RTCPeerConnection | null = null
  private channel: RTCDataChannel | null = null
  private callbacks: SyncCallbacks
  private getLocal: () => LocalSnapshot
  private incoming = new Map<string, { total: number; parts: string[] }>()
  private closed = false
  private closing = false

  constructor(getLocal: () => LocalSnapshot, callbacks: SyncCallbacks) {
    this.getLocal = getLocal
    this.callbacks = callbacks
  }

  private ensurePeer(initiator: boolean): RTCPeerConnection {
    if (this.pc) return this.pc
    const pc = new RTCPeerConnection()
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
      // 主动断开时关闭通道也会触发 error，不再提示失败
      if (this.closed || this.closing) return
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

  /** 本地 offer SDP 里的局域网 IPv4 地址 */
  localAddresses(): string[] {
    return extractSdpAddresses(this.pc?.localDescription?.sdp ?? '')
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
      platform: detectPlatform(),
      app: 'tizhou',
      version: '1',
      at: Date.now(),
    })
    this.sendManifest()
  }

  // 只发题库清单，等对方勾选后再传具体内容
  private sendManifest(): void {
    const snapshot = this.getLocal()
    const banks: PeerBankInfo[] = snapshot.banks.map((bank) => ({
      id: bank.id,
      name: bank.name,
      questionCount: bank.questions.length,
      updatedAt: bank.updatedAt,
      folderId: bank.folderId,
      folderName: bank.folderId
        ? folderPathName(snapshot.folders, bank.folderId)
        : undefined,
    }))
    const folders: PeerFolderInfo[] = snapshot.folders.map((folder) => ({
      id: folder.id,
      name: folder.name,
      ...(folder.parentId ? { parentId: folder.parentId } : {}),
    }))
    this.send({ t: 'manifest', banks, folders, at: Date.now() })
  }

  // 请求对方的指定题库，空数组表示全部
  requestBanks(bankIds: string[], includeHistory = false): void {
    this.send({ t: 'want', bankIds, includeHistory })
  }

  private async sendSnapshot(bankIds: string[], includeHistory = false): Promise<void> {
    const snapshot = this.getLocal()
    const wanted =
      bankIds.length > 0
        ? snapshot.banks.filter((bank) => bankIds.includes(bank.id))
        : snapshot.banks
    if (!wanted.length) {
      this.callbacks.onError('没有可发送的题库')
      return
    }
    const folderIds = collectFolderClosure(
      snapshot.folders,
      wanted.map((bank) => bank.folderId).filter((id): id is string => Boolean(id)),
    )
    const payload: BackupFile = {
      app: 'tizhou',
      version: 1,
      exportedAt: Date.now(),
      banks: wanted,
      folders: snapshot.folders.filter((folder) => folderIds.has(folder.id)),
      progress: Object.values(snapshot.progress).filter((p) =>
        wanted.some((bank) => bank.id === p.bankId),
      ),
      ...(includeHistory
        ? {
            history: snapshot.history.filter((r) => wanted.some((bank) => bank.id === r.bankId)),
            records: snapshot.records.filter((r) =>
              wanted.some((bank) => bank.id === r.bankId),
            ),
          }
        : {}),
    }
    const json = JSON.stringify(payload)
    const data = toBase64Url(new TextEncoder().encode(json))
    const chunks = Math.max(1, Math.ceil(data.length / CHUNK_SIZE))
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    this.callbacks.onTransferStart('send')
    try {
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
    } finally {
      this.callbacks.onTransferEnd('send')
    }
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
        platform: typeof message.platform === 'string' ? message.platform : undefined,
      })
      return
    }

    if (message.t === 'bye') {
      this.callbacks.onBye()
      return
    }

    if (message.t === 'manifest') {
      this.callbacks.onManifest(
        Array.isArray(message.banks) ? message.banks : [],
        Array.isArray(message.folders) ? message.folders : undefined,
      )
      return
    }

    if (message.t === 'want') {
      void this.sendSnapshot(
        Array.isArray(message.bankIds) ? message.bankIds : [],
        message.includeHistory === true,
      )
      return
    }

    if (message.t === 'snap-begin') {
      this.callbacks.onTransferStart('recv')
      this.incoming.set(message.id, {
        total: Math.max(1, Number(message.chunks) || 1),
        parts: [],
      })
      return
    }

    if (message.t === 'snap-chunk') {
      const entry = this.incoming.get(message.id)
      if (!entry) return
      entry.parts[message.i] = message.data
      const received = entry.parts.filter((part) => typeof part === 'string').length
      this.callbacks.onTransfer(
        Math.min(99, Math.round((received / entry.total) * 100)),
        100,
      )
      return
    }

    if (message.t === 'snap-done') {
      const entry = this.incoming.get(message.id)
      this.incoming.delete(message.id)
      if (!entry) return
      void this.applySnapshot(entry.parts.join('')).finally(() => {
        this.callbacks.onTransferEnd('recv')
      })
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
      const result = mergeBackup(
        local.banks,
        local.folders,
        local.progress,
        local.history,
        backup,
        {},
        local.records,
      )
      const importedQuestions = backup.banks.reduce(
        (sum, bank) => sum + bank.questions.length,
        0,
      )
      this.callbacks.onMerged(result, backup.banks.length, importedQuestions)
      this.callbacks.onTransfer(100, 100)
    } catch (err) {
      this.callbacks.onError(
        err instanceof Error ? `同步数据处理失败：${err.message}` : '同步数据处理失败',
      )
    }
  }

  // 只发送断开通知，不关闭连接；用于关掉同步开关等需要立刻通知对端的场景
  sendBye(): void {
    this.send({ t: 'bye' })
  }

  // 主动断开：先告诉对端，对端可以立即回到搜索状态
  disconnect(): void {
    this.sendBye()
    this.closing = true
    // 留一点时间把 bye 发出去，再关闭通道
    window.setTimeout(() => this.close(), 300)
  }

  close(): void {
    this.closed = true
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
