import type { AnswerRecord, Bank, Folder, PracticeProgress } from '../types'
import type { MergeSummary } from './backup'
import type { Platform } from './update'
import { detectPlatform, PLATFORM_LABEL } from './update'
import {
  addHostAddressesToCode,
  detectDeviceName,
  isWebRTCSupported,
  SyncPeer,
  type PeerBankInfo,
} from './sync'
import {
  collectLanAddresses,
  createLanBridge,
  decodeLanQr,
  encodeLanQr,
  isLanIPv4,
  lanSupported,
  randomInst,
  splitText,
  SYNC_HTTP_PORT,
  type LanBridge,
  type LanDevice,
  type LanQrPayload,
} from './lan'

export interface ImportedInfo {
  banks: number
  questions: number
  summary: MergeSummary | null
}

/** 被请求端的待处理配对请求：本机点同意后才建立连接 */
export interface IncomingRequest {
  inst: string
  from: string
  plat: string
  address: string
  room: string
  /** 请求的一次性标识 */
  token: string
  /** 已点同意，正在等对端的连接信息 */
  approved: boolean
}

/** 网页端发来的连接请求（通过本机 HTTP 接口） */
export interface WebSyncRequest {
  id: string
  from: string
  status: 'pending' | 'approved' | 'rejected'
}

/** 请求端的配对状态 */
export interface PairRequest {
  device: LanDevice
  error: string
  /** 连接信息已发出 */
  sent: boolean
  /** 对方已收到请求 */
  acked: boolean
  /** 对方已同意 */
  accepted: boolean
}

export interface SyncSessionState {
  devices: LanDevice[]
  linkState: 'idle' | 'connecting' | 'connected'
  /** 本机在配对中对外显示的名称（桌面端优先使用计算机名） */
  localName: string
  peerName: string
  peerPlatform: string
  peerBanks: PeerBankInfo[]
  importing: boolean
  /** 正在传输题库（发送或接收） */
  transferring: boolean
  transferDir: 'send' | 'recv' | ''
  transfer: number
  imported: ImportedInfo | null
  error: string
  localCode: string
  /** 连接二维码内容：桌面/鸿蒙端带扫码回传令牌，网页端退回原始连接码 */
  qrText: string
  /** 本机局域网 IPv4 地址（应用端展示给用户手动输入用） */
  localAddrs: string[]
  answerCode: string
  incoming: IncomingRequest | null
  request: PairRequest | null
  webRequest: WebSyncRequest | null
}

export interface SyncApplyResult {
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  history: AnswerRecord[]
}

type ToastKind = 'ok' | 'err' | 'info'

interface SessionHandlers {
  onApply: (result: SyncApplyResult) => void
  toast: (text: string, kind?: ToastKind) => void
  /** 10 分钟未连接自动关闭后，通知外层把设置开关也关掉 */
  onAutoDisabled: () => void
}

interface SyncHttpRequest {
  path?: string
  query?: string
  method?: string
  body?: string
  address?: string
}

interface LanPacket {
  t?: string
  room?: string
  inst?: string
  device?: string
  plat?: string
  req?: string
  why?: string
  total?: number
  idx?: number
  data?: string
}

const EMPTY_STATE: SyncSessionState = {
  devices: [],
  linkState: 'idle',
  localName: '',
  peerName: '',
  peerPlatform: '',
  peerBanks: [],
  importing: false,
  transferring: false,
  transferDir: '',
  transfer: 0,
  imported: null,
  error: '',
  localCode: '',
  qrText: '',
  localAddrs: [],
  answerCode: '',
  incoming: null,
  request: null,
  webRequest: null,
}

const ACK_TIMEOUT = 8000
const CONNECT_TIMEOUT = 25000
const DEVICE_TTL = 6000

function platformLabel(value: string): string {
  if (value && value in PLATFORM_LABEL) return PLATFORM_LABEL[value as Platform]
  return ''
}

// 局域网同步的 HTTP 配对接口端口（桌面端与鸿蒙端统一）：和 Agent 接口（17871）分开
const SYNC_HTTP_PORTS = [SYNC_HTTP_PORT]

type SyncHttpReply = Record<string, unknown> & { ok?: boolean; error?: string }

/** 把 IP（可带 :port）展开成要尝试的 HTTP 地址；不带端口时统一试 17872 */
function syncHttpUrls(hosts: string[]): string[] {
  const urls: string[] = []
  for (const raw of hosts) {
    const value = raw.trim()
    if (!value) continue
    if (value.includes(':') || value.startsWith('http://') || value.startsWith('https://')) {
      urls.push(/^https?:\/\//.test(value) ? value.replace(/\/+$/, '') : `http://${value}`)
    } else {
      for (const port of SYNC_HTTP_PORTS) urls.push(`http://${value}:${port}`)
    }
  }
  return urls
}

/** 新版二维码只带 IP / 端口 / 令牌：按二维码里的地址生成 HTTP 基址 */
function syncHttpUrlsForQr(qr: LanQrPayload): string[] {
  const port = qr.port && qr.port > 0 ? qr.port : SYNC_HTTP_PORT
  const urls: string[] = []
  for (const addr of qr.addrs ?? []) {
    if (isLanIPv4(addr)) urls.push(`http://${addr}:${port}`)
  }
  return urls
}

async function syncHttpJson(
  url: string,
  init?: { method?: string; body?: string; timeoutMs?: number },
): Promise<SyncHttpReply | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), init?.timeoutMs ?? 1500)
  try {
    const requestInit: RequestInit & { targetAddressSpace?: string } = {
      method: init?.method ?? 'GET',
      body: init?.body,
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      signal: controller.signal,
      mode: 'cors',
      credentials: 'omit',
    }
    requestInit.targetAddressSpace = 'local'
    const response = await fetch(url, requestInit)
    const data = (await response.json()) as SyncHttpReply
    return data && typeof data === 'object' ? data : null
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

async function syncHttpJsonAny(
  urls: string[],
  init?: { method?: string; body?: string; timeoutMs?: number },
): Promise<SyncHttpReply | null> {
  if (!urls.length) return null
  const results = await Promise.all(
    urls.map(async (url) => ({ url, data: await syncHttpJson(url, init) })),
  )
  const found = results.find((item) => item.data?.ok)
  return found ? found.data : null
}

/**
 * 局域网同步会话：开关打开后常驻广播 + 搜索，配对请求可在任意页面弹出。
 * 不依赖 React，UI 通过 subscribe 获取快照。
 */
export class SyncSession {
  private state: SyncSessionState = { ...EMPTY_STATE, localName: detectDeviceName() }
  private listeners = new Set<(state: SyncSessionState) => void>()
  private data: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
    history: AnswerRecord[]
  } = { banks: [], folders: [], progress: {}, history: [] }
  /** 本次局域网导入的目标文件夹与所选题库 id（导入完成后给新题库补 folderId） */
  private importBankIds: string[] = []
  private importFolderId: string | null = null
  private handlers: SessionHandlers = { onApply: () => {}, toast: () => {}, onAutoDisabled: () => {} }
  private enabled = false
  private inst = randomInst()
  private name = ''
  private plat = detectPlatform()
  private room = ''
  private offerCode = ''
  /** 本次展示二维码的一次性回传令牌：扫码方的应答凭它直接完成配对 */
  private qrToken = ''
  private announce: string[] = []
  private announceName = ''
  private bridge: LanBridge | null = null
  private bridgeOff: (() => void) | null = null
  private offerPeer: SyncPeer | null = null
  private joinPeer: SyncPeer | null = null
  private activePeer: SyncPeer | null = null
  private incoming: IncomingRequest | null = null
  private incomingAnswer: string | null = null
  private pairRequest: PairRequest | null = null
  private requestToken = ''
  private chunks = new Map<
    string,
    { total: number; parts: Map<number, string>; address: string }
  >()
  private radioTimer: number | null = null
  private pruneTimer: number | null = null
  private addrTimer: number | null = null
  private ackTimer: number | null = null
  private waitTimer: number | null = null
  private incomingTimer: number | null = null
  private scanTimer: number | null = null
  /** 10 分钟未连接自动关闭的计时器 */
  private idleTimer: number | null = null
  private sessionToken = 0
  private answerPromise: Promise<string> | null = null

  getState(): SyncSessionState {
    return this.state
  }

  subscribe(listener: (state: SyncSessionState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setHandlers(handlers: SessionHandlers): void {
    this.handlers = handlers
  }

  setData(data: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
    history: AnswerRecord[]
  }): void {
    this.data = data
  }

  // 桌面端能拿到计算机名，让附近设备列表更好辨认
  setName(name: string): void {
    const next = name.trim()
    if (!next || next === this.name) return
    this.name = next
    this.patch({ localName: next })
  }

  setEnabled(value: boolean): void {
    if (this.enabled === value) return
    this.enabled = value
    if (value) {
      this.patch({ error: '' })
      this.armIdleTimer()
      void this.start()
    } else {
      this.clearIdleTimer()
      this.activePeer?.sendBye()
      this.teardown()
    }
  }

  restart(): void {
    if (!this.enabled) return
    this.patch({ error: '' })
    void this.start()
  }

  clearError(): void {
    this.patch({ error: '' })
  }

  // ---------- 配对请求（请求端） ----------

  requestPair(device: LanDevice): void {
    if (!this.enabled || this.state.linkState !== 'idle' || this.pairRequest) return
    if (this.incoming) {
      this.handlers.toast('有设备正在请求与本机配对，请先处理', 'info')
      return
    }
    const peer = this.makePeer('join')
    const request: PairRequest = {
      device,
      error: '',
      sent: false,
      acked: false,
      accepted: false,
    }
    const token = randomInst()
    this.requestToken = token
    this.setRequest(request)
    this.patch({ peerName: device.device })
    this.answerPromise = peer.acceptOffer(device.offerCode)
    this.answerPromise.catch(() => {
      // 失败统一在下面处理
    })
    this.sendMessage(device.address, {
      t: 'tz-request',
      v: 1,
      room: device.room,
      inst: this.inst,
      device: this.devName(),
      plat: this.plat,
      req: token,
      at: Date.now(),
    })
    // 连接信息生成后立即发出，对方点同意即可完成连接
    void this.answerPromise
      .then((answer) => this.sendJoin(device, answer, token))
      .catch((err) => {
        const current = this.pairRequest
        if (!current || current.device.inst !== device.inst) return
        this.joinPeer?.close()
        this.joinPeer = null
        this.answerPromise = null
        this.setRequest({
          ...current,
          error: err instanceof Error ? err.message : '生成配对信息失败',
        })
        this.patch({ linkState: 'idle' })
      })
    this.clearAckTimer()
    this.ackTimer = window.setTimeout(() => {
      this.ackTimer = null
      if (this.pairRequest && !this.pairRequest.acked) {
        this.setRequest({
          ...this.pairRequest,
          error: '没有收到对方响应，请确认两台设备在同一 Wi-Fi 后重试',
        })
      }
    }, ACK_TIMEOUT)
  }

  private sendJoin(device: LanDevice, answer: string, token: string): void {
    const current = this.pairRequest
    if (!current || !this.joinPeer || token !== this.requestToken) return
    if (current.device.inst !== device.inst || current.device.room !== device.room) return
    const parts = splitText(answer)
    parts.forEach((data, idx) => {
      this.sendMessage(device.address, {
        t: 'tz-join',
        v: 1,
        room: device.room,
        inst: this.inst,
        device: this.devName(),
        plat: this.plat,
        req: token,
        total: parts.length,
        idx,
        data,
      })
    })
    this.setRequest({ ...current, sent: true, error: '' })
  }

  cancelRequest(notifyPeer = true): void {
    const request = this.pairRequest
    if (notifyPeer && request) {
      this.sendMessage(request.device.address, {
        t: 'tz-abort',
        v: 1,
        room: request.device.room,
        inst: this.inst,
        at: Date.now(),
      })
    }
    this.joinPeer?.close()
    this.joinPeer = null
    this.answerPromise = null
    this.requestToken = ''
    this.clearAckTimer()
    this.clearWaitTimer()
    this.setRequest(null)
    if (this.state.linkState !== 'connected') {
      this.patch({ linkState: 'idle', peerName: '' })
    }
  }

  // ---------- 配对请求（被请求端） ----------

  /** 同意配对：通知请求方，并在收到连接信息后建立直连 */
  approveIncoming(): void {
    const request = this.incoming
    if (!request || request.approved) return
    this.sendMessage(request.address, {
      t: 'tz-accept',
      v: 1,
      room: request.room,
      inst: request.inst,
      at: Date.now(),
    })
    this.setIncoming({ ...request, approved: true })
    this.clearIncomingTimer()
    this.incomingTimer = window.setTimeout(() => {
      this.incomingTimer = null
      if (!this.incoming || this.state.linkState === 'connected') return
      this.clearIncoming()
      this.patch({ error: '没有收到对方的配对信息，请重新发起配对', linkState: 'idle' })
    }, CONNECT_TIMEOUT)
    if (this.incomingAnswer) this.completeIncoming()
  }

  rejectIncoming(): void {
    const request = this.incoming
    if (request) {
      this.sendMessage(request.address, {
        t: 'tz-reject',
        v: 1,
        inst: request.inst,
        why: 'deny',
        at: Date.now(),
      })
    }
    this.clearIncoming()
  }

  private completeIncoming(): void {
    const request = this.incoming
    const answer = this.incomingAnswer
    if (!request || !answer) return
    this.clearIncomingTimer()
    this.incomingAnswer = null
    this.setIncoming(null)
    this.patch({ linkState: 'connecting' })
    this.offerPeer
      ?.acceptAnswer(answer)
      .then(() => this.armWaitTimer())
      .catch((err) => {
        this.patch({
          error: err instanceof Error ? err.message : '配对连接失败',
          linkState: 'idle',
        })
        this.hardReset()
      })
  }

  /** 扫码方已把应答广播回来：本机展示过二维码即视为同意，直接完成配对 */
  private acceptScanAnswer(answer: string, msg: LanPacket): void {
    const peer = this.offerPeer
    if (!peer) return
    this.qrToken = ''
    this.stopTimers()
    this.bridge?.stop()
    this.patch({
      linkState: 'connecting',
      peerName: msg.device || this.state.peerName || '对方设备',
      peerPlatform: platformLabel(msg.plat || ''),
      error: '',
      webRequest: null,
    })
    peer
      .acceptAnswer(answer)
      .then(() => this.armWaitTimer())
      .catch((err) => {
        this.patch({
          error: err instanceof Error ? err.message : '配对连接失败',
          linkState: 'idle',
        })
        this.hardReset()
      })
  }

  private clearIncoming(): void {
    this.clearIncomingTimer()
    this.incomingAnswer = null
    this.chunks.forEach((_, key) => {
      if (key.startsWith('j-')) this.chunks.delete(key)
    })
    this.setIncoming(null)
  }

  // ---------- 连接后的数据导入 ----------

  importBanks(bankIds: string[], includeHistory = false, folderId?: string | null): void {
    if (!this.activePeer || this.state.importing) return
    this.importBankIds = bankIds.slice()
    this.importFolderId = folderId ?? null
    this.patch({ importing: true, transfer: 0, imported: null })
    this.activePeer.requestBanks(bankIds, includeHistory)
  }

  disconnect(): void {
    const peer = this.activePeer
    this.activePeer = null
    this.offerPeer = null
    this.joinPeer = null
    this.stopTimers()
    this.bridge?.stop()
    this.incoming = null
    this.setIncoming(null)
    this.setRequest(null)
    this.patch({
      linkState: 'idle',
      peerName: '',
      peerPlatform: '',
      peerBanks: [],
      importing: false,
      transferring: false,
      transferDir: '',
      transfer: 0,
      imported: null,
      answerCode: '',
      devices: [],
    })
    this.handlers.toast('已断开配对', 'info')
    if (this.enabled) void this.start()
    // 放在最后：先发 bye 再延迟关闭，避免对方收不到断开通知
    peer?.disconnect()
  }

  /** 扫码配对：新版二维码只带 IP + 一次性令牌，扫码方按令牌经 HTTP 取回配对信息并回传应答 */
  async scanPair(text: string): Promise<void> {
    const value = text.trim()
    if (!value) return
    const qr = decodeLanQr(value)
    if (!qr) {
      this.patch({ error: '无法识别这个二维码，请让应用端更新到最新版后重新显示二维码再扫。' })
      return
    }
    if (!this.enabled) return
    if (this.state.linkState !== 'idle' || this.pairRequest || this.incoming) {
      this.handlers.toast('正在配对中，请先完成或取消当前配对', 'info')
      return
    }
    this.patch({ error: '' })
    // 新版二维码（v2）以及网页端：都走 HTTP 配对接口，不再依赖二维码里的 SDP 或 UDP
    if (qr.v >= 2 || !qr.code || !lanSupported()) {
      const viaHttp = await this.scanPairViaHttp(qr)
      if (viaHttp) return
      this.patch({
        error:
          this.plat === 'web'
            ? '网页直连没有成功：请确认对方是已升级到最新版的应用端、在同一 Wi-Fi，并使用新版 Chrome（首次需允许访问本地网络）。'
            : '扫码直连没有成功：请确认对方设备已打开「设备同步」并保持显示二维码，且两台设备在同一 Wi-Fi 或热点下，然后重试。',
        linkState: 'idle',
      })
      return
    }
    // 旧版 v1 二维码（含连接码）：保留原来的应用端 UDP 直连路径
    const bridge = this.ensureBridge()
    if (!bridge) {
      this.patch({ error: '当前环境不支持局域网直连，请改用应用端扫码。' })
      return
    }
    const session = this.sessionToken
    this.stopTimers()
    this.offerPeer?.close()
    this.offerPeer = null
    this.patch({
      linkState: 'connecting',
      peerName: qr.device || '对方设备',
      peerPlatform: platformLabel(qr.plat || ''),
      answerCode: '',
    })
    const peer = this.makePeer('join')
    try {
      const answer = await peer.acceptOffer(qr.code)
      if (session !== this.sessionToken || !this.enabled) return
      const parts = splitText(answer)
      const payloads = parts.map((data, idx) =>
        JSON.stringify({
          t: 'tz-join',
          v: 1,
          room: qr.room,
          inst: this.inst,
          device: this.devName(),
          plat: this.plat,
          req: qr.token,
          total: parts.length,
          idx,
          data,
          at: Date.now(),
        }),
      )
      bridge.start()
      const transmit = () => {
        bridge.advertise(payloads)
        // 广播不通时，按二维码里带的地址逐个单播
        for (const addr of qr.addrs ?? []) {
          for (const payload of payloads) bridge.send(addr, payload)
        }
      }
      transmit()
      this.scanTimer = window.setInterval(transmit, 800)
      this.armWaitTimer()
    } catch (err) {
      this.patch({
        error: err instanceof Error ? err.message : '扫码配对失败，请重试',
        linkState: 'idle',
      })
      this.hardReset()
    }
  }

  /** 扫码/输 IP 的 HTTP 配对：按令牌取回亮码方的连接信息，生成应答后经 HTTP 回传（网页端与应用端通用） */
  private async scanPairViaHttp(qr: LanQrPayload, overrideUrls?: string[]): Promise<boolean> {
    const urls = overrideUrls && overrideUrls.length ? overrideUrls : syncHttpUrlsForQr(qr)
    if (!urls.length) return false
    const session = this.sessionToken
    const peer = this.makePeer('join')
    this.patch({
      linkState: 'connecting',
      peerName: qr.device || '对方设备',
      peerPlatform: platformLabel(qr.plat || ''),
      answerCode: '',
    })
    try {
      // 我是回答方：Chrome 的 host 候选常被 mDNS 隐藏，先让手机告诉我它看到的我的地址
      const info = await syncHttpJsonAny(urls.map((url) => `${url}/api/sync/ping`), {
        timeoutMs: 30000,
      })
      const offer = await this.fetchQrOffer(qr, urls)
      if (session !== this.sessionToken || !this.enabled) return false
      if (!offer || !offer.code || !offer.room) throw new Error('二维码已失效')
      this.patch({
        peerName: offer.device || this.state.peerName || '对方设备',
        peerPlatform: platformLabel(offer.plat || '') || this.state.peerPlatform,
      })
      let answer = await peer.acceptOffer(offer.code)
      if (info?.ok && typeof info.address === 'string' && isLanIPv4(info.address)) {
        answer = await addHostAddressesToCode(answer, [info.address])
      }
      if (session !== this.sessionToken || !this.enabled) return false
      const parts = splitText(answer)
      const messages = parts.map((data, idx) =>
        JSON.stringify({
          t: 'tz-join',
          v: 1,
          room: offer.room,
          inst: this.inst,
          device: this.devName(),
          plat: this.plat,
          req: qr.token,
          total: parts.length,
          idx,
          data,
          at: Date.now(),
        }),
      )
      // 首次请求会触发 Chrome「本地网络访问」授权弹窗，留足时间给用户点允许
      const reply = await syncHttpJsonAny(
        urls.map((url) => `${url}/api/sync/join`),
        { method: 'POST', body: JSON.stringify({ messages }), timeoutMs: 30000 },
      )
      if (!reply?.ok) throw new Error(typeof reply?.error === 'string' ? reply.error : '')
      this.armWaitTimer()
      return true
    } catch {
      this.joinPeer?.close()
      this.joinPeer = null
      this.patch({ linkState: 'idle' })
      return false
    }
  }

  /** 新版二维码不含 SDP：用一次性令牌向亮码方取回连接信息；旧版 v1 直接使用码内信息 */
  private async fetchQrOffer(qr: LanQrPayload, urls: string[]): Promise<LanQrPayload | null> {
    if (qr.code && qr.room) return qr
    const reply = await syncHttpJsonAny(
      urls.map((url) => `${url}/api/sync/offer?token=${encodeURIComponent(qr.token)}`),
      { timeoutMs: 30000 },
    )
    if (!reply?.ok || typeof reply.code !== 'string' || typeof reply.room !== 'string') {
      return null
    }
    return {
      ...qr,
      code: reply.code,
      room: reply.room,
      device: typeof reply.device === 'string' ? reply.device : qr.device,
      plat: typeof reply.plat === 'string' ? reply.plat : qr.plat,
    }
  }

  /** 网页端输入对方 IP：请求对方允许 → 拿到配对二维码内容 → 走扫码同款流程 */
  async connectByIp(text: string): Promise<void> {
    const value = text.trim()
    if (!value) return
    if (this.state.linkState !== 'idle' || this.state.incoming || this.state.webRequest?.status === 'pending') {
      this.handlers.toast('正在配对中，请先完成当前配对', 'info')
      return
    }
    this.patch({ error: '' })
    const urls = syncHttpUrls([value])
    // 首次请求会触发 Chrome「本地网络访问」授权弹窗，留足时间给用户点允许
    const ping = await syncHttpJsonAny(urls.map((url) => `${url}/api/sync/ping`), {
      timeoutMs: 30000,
    })
    if (!ping?.ok) {
      this.patch({ error: '连不上这个地址：请确认对方打开了「设备同步」、和你在同一个 Wi-Fi，并填对 IP 地址。' })
      return
    }
    const created = await syncHttpJsonAny(urls.map((url) => `${url}/api/sync/request`), {
      method: 'POST',
      body: '{}',
      timeoutMs: 2000,
    })
    if (!created?.ok || typeof created.id !== 'string') {
      this.patch({ error: typeof created?.error === 'string' ? created.error : '对方没有响应，请稍后重试' })
      return
    }
    this.handlers.toast('已向对方发送请求，请在对方设备上点「允许」', 'info')
    const id = created.id
    const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 800))
      const reply = await syncHttpJsonAny(
        urls.map((url) => `${url}/api/sync/request/status?id=${encodeURIComponent(id)}`),
      )
      if (!reply) continue
      if (reply.state === 'rejected') {
        this.patch({ error: '对方拒绝了这次连接' })
        return
      }
      if (reply.state === 'missing') {
        this.patch({ error: '连接请求已失效，请重试' })
        return
      }
      if (reply.state === 'approved' && typeof reply.qrText === 'string') {
        // 对方已允许：直接把应答经 HTTP 送回对方（应用端 / 网页端通用，不再依赖 UDP）
        const qr = decodeLanQr(reply.qrText)
        if (!qr) {
          this.patch({ error: '对方的配对信息无效，请重试' })
          return
        }
        const ok = await this.scanPairViaHttp(qr, urls)
        if (!ok) {
          this.patch({
            error: '对方已允许，但直连没有成功：请确认两台设备在同一 Wi-Fi，且对方的防火墙允许 17872 端口。',
            linkState: 'idle',
          })
        }
        return
      }
    }
    this.patch({ error: '等待对方允许超时，请重试' })
  }

  /** 原生壳转到页面的 /api/sync/* 请求（网页端 → 本机 HTTP 接口） */
  handleHttpRequest(raw: string): string {
    let req: SyncHttpRequest
    try {
      req = JSON.parse(raw) as SyncHttpRequest
    } catch {
      return JSON.stringify({ ok: false, error: '请求格式不正确' })
    }
    const path = (req.path || '').replace(/\/+$/, '') || '/'
    const method = (req.method || 'GET').toUpperCase()
    try {
      if (path === '/api/sync/ping') {
        return JSON.stringify({
          ok: true,
          app: 'tizhou',
          name: this.devName(),
          platform: this.plat,
          address: req.address || '',
        })
      }
      if (path === '/api/sync/offer' && method === 'GET') {
        if (!this.enabled) return JSON.stringify({ ok: false, error: '本机没有开启局域网同步' })
        const token = new URLSearchParams(req.query || '').get('token') || ''
        if (!token || !this.qrToken || token !== this.qrToken) {
          return JSON.stringify({ ok: false, error: '二维码已失效，请让对方重新显示二维码后再扫' })
        }
        if (
          !this.offerCode ||
          this.state.linkState !== 'idle' ||
          this.incoming ||
          this.pairRequest ||
          this.state.webRequest?.status === 'pending'
        ) {
          return JSON.stringify({ ok: false, error: '当前正在配对中，请稍后重试' })
        }
        return JSON.stringify({
          ok: true,
          code: this.offerCode,
          room: this.room,
          device: this.devName(),
          plat: this.plat,
        })
      }
      if (path === '/api/sync/join' && method === 'POST') {
        if (!this.enabled) return JSON.stringify({ ok: false, error: '本机没有开启局域网同步' })
        let data: { messages?: unknown } = {}
        try {
          data = JSON.parse(req.body || '{}') as { messages?: unknown }
        } catch {
          // ignore
        }
        const messages = Array.isArray(data.messages)
          ? data.messages.filter((item): item is string => typeof item === 'string')
          : []
        if (!messages.length) return JSON.stringify({ ok: false, error: '没有配对数据' })
        let first: LanPacket | null = null
        try {
          first = JSON.parse(messages[0]) as LanPacket
        } catch {
          first = null
        }
        if (!first || !this.qrToken || first.req !== this.qrToken || first.room !== this.room) {
          return JSON.stringify({ ok: false, error: '配对码已失效，请重新扫码' })
        }
        if (this.state.linkState !== 'idle' || this.incoming) {
          return JSON.stringify({ ok: false, error: '当前正在配对中' })
        }
        for (const message of messages) this.handleMessage(message, req.address || '')
        return JSON.stringify({ ok: true })
      }
      if (path === '/api/sync/request' && method === 'POST') {
        if (!this.enabled) return JSON.stringify({ ok: false, error: '本机没有开启局域网同步' })
        if (this.state.linkState !== 'idle' || this.incoming || this.state.webRequest?.status === 'pending') {
          return JSON.stringify({ ok: false, error: '当前正在配对中，请稍后重试' })
        }
        if (!this.state.qrText) return JSON.stringify({ ok: false, error: '连接码还没生成好，请稍后重试' })
        const id = randomInst()
        const from = req.address ? `局域网设备（${req.address}）` : '局域网设备'
        this.patch({ webRequest: { id, from, status: 'pending' } })
        return JSON.stringify({ ok: true, id })
      }
      if (path === '/api/sync/request/status' && method === 'GET') {
        const id = new URLSearchParams(req.query || '').get('id') || ''
        const current = this.state.webRequest
        if (!current || current.id !== id) return JSON.stringify({ ok: false, state: 'missing' })
        if (current.status === 'pending') return JSON.stringify({ ok: true, state: 'pending' })
        if (current.status === 'rejected') return JSON.stringify({ ok: true, state: 'rejected' })
        return JSON.stringify({ ok: true, state: 'approved', qrText: this.state.qrText })
      }
      return JSON.stringify({ ok: false, error: '接口不存在' })
    } catch (err) {
      return JSON.stringify({ ok: false, error: err instanceof Error ? err.message : '处理失败' })
    }
  }

  approveWebRequest(): void {
    const current = this.state.webRequest
    if (!current || current.status !== 'pending') return
    this.patch({ webRequest: { ...current, status: 'approved' } })
  }

  rejectWebRequest(): void {
    const current = this.state.webRequest
    if (!current || current.status !== 'pending') return
    this.patch({ webRequest: { ...current, status: 'rejected' } })
  }

  dispose(): void {
    // 组件卸载（含开发模式 StrictMode 重挂载）时只停掉当前会话，会话对象仍可再次启用
    this.enabled = false
    this.teardown()
    this.bridgeOff?.()
    this.bridgeOff = null
    this.bridge = null
  }

  // ---------- 内部：广播与搜索 ----------

  private devName(): string {
    return this.name || detectDeviceName()
  }

  private async start(): Promise<void> {
    const token = ++this.sessionToken
    this.armIdleTimer()
    this.stopTimers()
    this.closePeers()
    this.incoming = null
    this.setIncoming(null)
    this.setRequest(null)
    this.answerPromise = null
    this.offerCode = ''
    this.qrToken = ''
    this.announce = []
    this.announceName = ''
    this.chunks.clear()
    this.patch({
      devices: [],
      localCode: '',
      qrText: '',
      localAddrs: [],
      answerCode: '',
      linkState: 'idle',
      peerName: '',
      peerPlatform: '',
      peerBanks: [],
      importing: false,
      transferring: false,
      transferDir: '',
      transfer: 0,
      imported: null,
      webRequest: null,
    })
    if (!isWebRTCSupported()) {
      this.patch({ error: '当前环境不支持 WebRTC，无法建立直连' })
      return
    }
    // 先启动原生 UDP 让网卡地址尽快就绪（二维码里要带本机 IP）
    if (lanSupported()) this.ensureBridge()?.start()
    const peer = this.makePeer('offer')
    try {
      const code = await peer.createOffer()
      if (token !== this.sessionToken || !this.enabled) return
      this.offerCode = code
      this.room = Math.random().toString(36).slice(2, 10)
      this.qrToken = randomInst()
      // 优先使用系统网卡地址（Wi-Fi / 热点）；拿不到时退回 WebRTC 候选地址
      const sdpAddrs = peer.localAddresses().filter(isLanIPv4)
      const nativeAddrs = await collectLanAddresses()
      if (token !== this.sessionToken || !this.enabled) return
      const addrs = this.pickLanAddresses(nativeAddrs, sdpAddrs)
      // 手机开热点时 WebRTC 候选可能只有蜂窝地址：把真实局域网 IP 补进 offer 的 host 候选
      if (addrs.length) this.offerCode = await addHostAddressesToCode(this.offerCode, addrs)
      const qrText = lanSupported() ? this.buildQrText(addrs) : code
      this.announce = this.buildAnnounce()
      this.patch({ localCode: this.offerCode, qrText, localAddrs: addrs })
      if (!lanSupported()) return
      const bridge = this.ensureBridge()
      if (!bridge) return
      bridge.start()
      const pulse = () => {
        bridge.start()
        bridge.advertise(this.buildPulse())
      }
      pulse()
      this.radioTimer = window.setInterval(pulse, 1500)
      // 网络切换（例如打开手机热点）后刷新本机 IP 与二维码里的地址
      this.addrTimer = window.setInterval(() => {
        void this.refreshLocalAddresses(token)
      }, 2000)
      this.pruneTimer = window.setInterval(() => {
        const now = Date.now()
        this.patch({
          devices: this.state.devices.filter((item) => now - item.updatedAt < DEVICE_TTL),
        })
      }, 2000)
    } catch (err) {
      if (token !== this.sessionToken) return
      this.patch({ error: err instanceof Error ? err.message : '创建连接码失败' })
    }
  }

  private buildAnnounce(): string[] {
    const name = this.devName()
    this.announceName = name
    const parts = splitText(this.offerCode)
    return parts.map((data, idx) =>
      JSON.stringify({
        t: 'tz-announce',
        v: 1,
        room: this.room,
        inst: this.inst,
        device: name,
        plat: this.plat,
        total: parts.length,
        idx,
        data,
        at: Date.now(),
      }),
    )
  }

  private buildPulse(): string[] {
    if (this.announceName !== this.devName()) this.announce = this.buildAnnounce()
    return [
      ...this.announce,
      JSON.stringify({
        t: 'tz-probe',
        v: 1,
        inst: this.inst,
        device: this.devName(),
        at: Date.now(),
      }),
    ]
  }

  private ensureBridge(): LanBridge | null {
    if (this.bridge) return this.bridge
    const bridge = createLanBridge()
    if (!bridge) return null
    this.bridgeOff = bridge.onMessage((data, address) => this.handleMessage(data, address))
    this.bridge = bridge
    return bridge
  }

  private pickLanAddresses(nativeAddrs: string[], sdpAddrs: string[]): string[] {
    const source = nativeAddrs.length ? nativeAddrs : sdpAddrs
    return Array.from(new Set(source.filter(isLanIPv4)))
  }

  private buildQrText(addrs: string[]): string {
    if (!this.qrToken || !addrs.length) return ''
    return encodeLanQr({ token: this.qrToken, addrs, port: SYNC_HTTP_PORT })
  }

  private async refreshLocalAddresses(token: number): Promise<void> {
    if (!this.enabled || token !== this.sessionToken || !lanSupported()) return
    const nativeAddrs = await collectLanAddresses()
    if (!this.enabled || token !== this.sessionToken) return
    const sdpAddrs = (this.offerPeer?.localAddresses() ?? []).filter(isLanIPv4)
    const addrs = this.pickLanAddresses(nativeAddrs, sdpAddrs)
    const prev = this.state.localAddrs
    const changed = addrs.length !== prev.length || addrs.some((addr, index) => addr !== prev[index])
    if (!changed) return
    this.patch({ localAddrs: addrs, qrText: this.buildQrText(addrs) })
  }

  private teardown(): void {
    this.sessionToken += 1
    this.clearIdleTimer()
    this.stopTimers()
    this.closePeers()
    this.bridge?.stop()
    this.incoming = null
    this.pairRequest = null
    this.answerPromise = null
    this.offerCode = ''
    this.qrToken = ''
    this.announce = []
    this.announceName = ''
    this.room = ''
    this.chunks.clear()
    this.state = { ...EMPTY_STATE, localName: this.devName() }
    this.emit()
  }

  private stopTimers(): void {
    if (this.radioTimer) {
      window.clearInterval(this.radioTimer)
      this.radioTimer = null
    }
    if (this.pruneTimer) {
      window.clearInterval(this.pruneTimer)
      this.pruneTimer = null
    }
    if (this.addrTimer) {
      window.clearInterval(this.addrTimer)
      this.addrTimer = null
    }
    if (this.scanTimer) {
      window.clearInterval(this.scanTimer)
      this.scanTimer = null
    }
    this.clearAckTimer()
    this.clearWaitTimer()
    this.clearIncomingTimer()
  }

  private clearAckTimer(): void {
    if (this.ackTimer) {
      window.clearTimeout(this.ackTimer)
      this.ackTimer = null
    }
  }

  private clearWaitTimer(): void {
    if (this.waitTimer) {
      window.clearTimeout(this.waitTimer)
      this.waitTimer = null
    }
  }

  private clearIncomingTimer(): void {
    if (this.incomingTimer) {
      window.clearTimeout(this.incomingTimer)
      this.incomingTimer = null
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  /** 打开后 10 分钟仍没连上，就自动关掉同步（并回写设置开关） */
  private armIdleTimer(): void {
    if (!this.enabled || this.idleTimer !== null) return
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null
      if (!this.enabled || this.state.linkState === 'connected') return
      this.enabled = false
      this.activePeer?.sendBye()
      this.teardown()
      this.handlers.toast('局域网同步 10 分钟未连接，已自动关闭', 'info')
      this.handlers.onAutoDisabled()
    }, 10 * 60 * 1000)
  }

  private armWaitTimer(): void {
    this.clearWaitTimer()
    this.waitTimer = window.setTimeout(() => {
      this.waitTimer = null
      if (this.state.linkState === 'connected') return
      this.patch({
        error: '连接已超时：请确认两台设备在同一个 Wi-Fi。若页面下方已显示「应答码」，请让对方用「扫码」扫应答码二维码（或粘贴应答码）。',
        linkState: 'idle',
      })
      this.hardReset()
    }, CONNECT_TIMEOUT)
  }

  // ---------- 内部：UDP 消息 ----------

  private sendMessage(address: string, payload: Record<string, unknown>): void {
    this.bridge?.send(address, JSON.stringify(payload))
  }

  private collect(
    key: string,
    msg: LanPacket,
    address: string,
  ): string | null {
    const total = msg.total ?? 0
    const idx = msg.idx ?? 0
    const data = msg.data ?? ''
    if (total <= 0 || idx < 0 || idx >= total) return null
    const entry = this.chunks.get(key) ?? {
      total,
      parts: new Map<number, string>(),
      address,
    }
    entry.total = total
    entry.parts.set(idx, data)
    entry.address = address
    this.chunks.set(key, entry)
    if (entry.parts.size < total) return null
    const text = Array.from({ length: total }, (_, i) => entry.parts.get(i) ?? '').join('')
    this.chunks.delete(key)
    return text || null
  }

  private handleMessage(raw: string, address: string): void {
    let msg: LanPacket
    try {
      msg = JSON.parse(raw) as LanPacket
    } catch {
      return
    }
    if (!msg || typeof msg.t !== 'string') return

    // ack / reject 里的 inst 指向"本机"，要先处理，避免被下面的自过滤误伤
    if (msg.t === 'tz-ack') {
      if (!this.pairRequest) return
      this.clearAckTimer()
      this.setRequest({ ...this.pairRequest, acked: true, error: '' })
      return
    }

    if (msg.t === 'tz-accept') {
      if (msg.inst !== this.inst || !this.pairRequest) return
      this.clearAckTimer()
      this.setRequest({ ...this.pairRequest, acked: true, accepted: true, error: '' })
      this.patch({ linkState: 'connecting' })
      this.armWaitTimer()
      return
    }

    if (msg.t === 'tz-reject') {
      if (msg.inst !== this.inst || !this.pairRequest) return
      const message = msg.why === 'busy' ? '对方正在与其它设备配对' : '对方拒绝了本次配对'
      this.cancelRequest(false)
      this.handlers.toast(message, 'err')
      return
    }

    // 其余消息的 inst 是发送方：忽略自己发出的广播/单播
    if (msg.inst && msg.inst === this.inst) return

    if (msg.t === 'tz-probe') {
      if (!this.announce.length) return
      this.announce.forEach((payload) => this.bridge?.send(address, payload))
      return
    }

    if (msg.t === 'tz-announce') {
      if (!msg.room || !msg.inst) return
      const room = msg.room
      const offerCode = this.collect(`a-${room}`, msg, address)
      if (!offerCode) return
      const device: LanDevice = {
        room,
        inst: msg.inst,
        device: msg.device || '另一台设备',
        plat: msg.plat || '',
        address,
        offerCode,
        updatedAt: Date.now(),
      }
      this.patch({
        devices: [...this.state.devices.filter((item) => item.room !== room), device],
      })
      return
    }

    if (msg.t === 'tz-request') {
      if (msg.room !== this.room) return
      const requester = msg.inst || ''
      if (!requester) return
      if (this.state.linkState !== 'idle' || this.incoming || this.pairRequest) {
        this.sendMessage(address, {
          t: 'tz-reject',
          v: 1,
          inst: requester,
          why: 'busy',
          at: Date.now(),
        })
        return
      }
      const request: IncomingRequest = {
        inst: requester,
        from: msg.device || '另一台设备',
        plat: msg.plat || '',
        address,
        room: msg.room,
        token: msg.req || randomInst(),
        approved: false,
      }
      this.setIncoming(request)
      this.sendMessage(address, {
        t: 'tz-ack',
        v: 1,
        room: this.room,
        inst: requester,
        at: Date.now(),
      })
      return
    }

    if (msg.t === 'tz-abort') {
      if (this.incoming && this.incoming.inst === msg.inst) this.clearIncoming()
      return
    }

    if (msg.t === 'tz-join') {
      const requester = msg.inst || ''
      if (!requester) return
      // 扫码直连：二维码的一次性令牌匹配＝双方已同意，直接接受对方的应答
      if (
        this.qrToken &&
        msg.req === this.qrToken &&
        msg.room === this.room &&
        this.state.linkState === 'idle' &&
        !this.incoming
      ) {
        const scanAnswer = this.collect(`q-${this.qrToken}`, msg, address)
        if (!scanAnswer) return
        this.acceptScanAnswer(scanAnswer, msg)
        return
      }
      const request = this.incoming
      if (!request || requester !== request.inst) return
      if (msg.room !== this.room || this.state.linkState !== 'idle') return
      // 丢弃上一次已取消请求残留的分片
      if (!msg.req || msg.req !== request.token) return
      const answer = this.collect(`j-${request.token}`, msg, address)
      if (!answer) return
      this.incomingAnswer = answer
      // 对方已同意时立刻建立连接，否则等本机点同意
      if (request.approved) this.completeIncoming()
    }
  }

  // ---------- 内部：连接状态 ----------

  private makePeer(role: 'offer' | 'join'): SyncPeer {
    const peer = new SyncPeer(
      () => ({
        deviceName: this.devName(),
        banks: this.data.banks,
        folders: this.data.folders,
        progress: this.data.progress,
        history: this.data.history,
      }),
      {
        onLinkState: (state, detail) => this.handleLinkState(role, state, detail),
        onPeer: (info) => {
          const patch: Partial<SyncSessionState> = {}
          if (info.name) patch.peerName = info.name
          const label = platformLabel(info.platform ?? '')
          if (label) patch.peerPlatform = label
          this.patch(patch)
        },
        onManifest: (list) => this.patch({ peerBanks: list }),
        onTransfer: (done) => this.patch({ transfer: done }),
        onTransferStart: (dir) => this.patch({ transferring: true, transferDir: dir, transfer: 0 }),
        onTransferEnd: (dir) => {
          if (this.state.transferDir && this.state.transferDir !== dir) return
          this.patch({ transferring: false, transferDir: '', transfer: 0 })
        },
        onMerged: (result, bankCount, questionCount) => {
          const importedIds = new Set(this.importBankIds)
          const targetFolder = this.importFolderId
          const mergedBanks = targetFolder
            ? result.banks.map((bank) =>
                importedIds.has(bank.id)
                  ? { ...bank, folderId: targetFolder, updatedAt: Date.now() }
                  : bank,
              )
            : result.banks
          this.importBankIds = []
          this.importFolderId = null
          this.handlers.onApply({
            banks: mergedBanks,
            folders: result.folders,
            progress: result.progress,
            history: result.history,
          })
          this.patch({
            importing: false,
            transferring: false,
            transferDir: '',
            transfer: 0,
            imported: { banks: bankCount, questions: questionCount, summary: result.summary },
          })
          this.handlers.toast(`已导入 ${bankCount} 个题库 · ${questionCount} 道题`, 'ok')
        },
        onError: (message) =>
          this.patch({ error: message, importing: false, transferring: false, transferDir: '' }),
        onBye: () => this.handleBye(),
      },
    )
    if (role === 'offer') this.offerPeer = peer
    else this.joinPeer = peer
    return peer
  }

  private handleLinkState(
    role: 'offer' | 'join',
    state: 'connecting' | 'connected' | 'failed' | 'closed',
    detail?: string,
  ): void {
    if (state === 'connected') {
      const peer = role === 'offer' ? this.offerPeer : this.joinPeer
      if (!peer) return
      // 数据通道与连接状态都会上报 connected，这里只处理一次
      if (this.activePeer === peer) return
      this.activePeer = peer
      // 只保留真正连上的那一端，另一个候选连接直接释放
      if (role === 'offer' && this.joinPeer) {
        this.joinPeer.close()
        this.joinPeer = null
      }
      if (role === 'join' && this.offerPeer) {
        this.offerPeer.close()
        this.offerPeer = null
      }
      this.clearIdleTimer()
      this.stopTimers()
      this.bridge?.stop()
      this.incoming = null
      this.incomingAnswer = null
      this.pairRequest = null
      this.requestToken = ''
      this.answerPromise = null
      this.clearIncomingTimer()
      this.patch({
        linkState: 'connected',
        incoming: null,
        request: null,
        devices: [],
        answerCode: '',
        importing: false,
        transferring: false,
        transferDir: '',
        transfer: 0,
        imported: null,
        error: '',
      })
      const name = this.state.peerName || '对方设备'
      this.handlers.toast(`已与「${name}」配对成功，可选择要导入的题库`, 'ok')
      return
    }
    if (state === 'connecting') {
      if (this.state.linkState !== 'connected') this.patch({ linkState: 'connecting' })
      return
    }
    if (state === 'failed') {
      this.patch({
        error: detail || '连接失败，请让两台设备连接同一个 Wi-Fi 后重试',
        linkState: 'idle',
      })
      this.hardReset()
    }
  }

  private handleBye(): void {
    const name = this.state.peerName || '对方设备'
    this.hardReset()
    this.handlers.toast(`「${name}」已断开配对`, 'info')
  }

  /** 失败或被动断开后回到搜索状态 */
  private hardReset(): void {
    this.closePeers()
    this.stopTimers()
    this.bridge?.stop()
    this.incoming = null
    this.pairRequest = null
    this.answerPromise = null
    this.setIncoming(null)
    this.setRequest(null)
    this.patch({
      linkState: 'idle',
      peerName: '',
      peerPlatform: '',
      peerBanks: [],
      importing: false,
      transferring: false,
      transferDir: '',
      transfer: 0,
      imported: null,
      answerCode: '',
      devices: [],
    })
    if (this.enabled) void this.start()
  }

  private closePeers(): void {
    const peers = [this.offerPeer, this.joinPeer, this.activePeer]
    this.offerPeer = null
    this.joinPeer = null
    this.activePeer = null
    peers.forEach((peer) => peer?.close())
  }

  // ---------- 内部：状态同步 ----------

  private setIncoming(request: IncomingRequest | null): void {
    if (!request) {
      this.incomingAnswer = null
      this.clearIncomingTimer()
    }
    this.incoming = request
    this.patch({ incoming: request })
  }

  private setRequest(request: PairRequest | null): void {
    this.pairRequest = request
    this.patch({ request })
  }

  private patch(patch: Partial<SyncSessionState>): void {
    this.state = { ...this.state, ...patch }
    this.emit()
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener(this.state))
  }
}
