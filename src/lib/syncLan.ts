import type { Bank, Folder, PracticeProgress } from '../types'
import type { MergeSummary } from './backup'
import type { Platform } from './update'
import { detectPlatform, PLATFORM_LABEL } from './update'
import {
  detectDeviceName,
  isWebRTCSupported,
  peekSignalType,
  SyncPeer,
  type PeerBankInfo,
} from './sync'
import {
  createLanBridge,
  lanSupported,
  randomInst,
  splitText,
  type LanBridge,
  type LanDevice,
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
  answerCode: string
  incoming: IncomingRequest | null
  request: PairRequest | null
}

export interface SyncApplyResult {
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
}

type ToastKind = 'ok' | 'err' | 'info'

interface SessionHandlers {
  onApply: (result: SyncApplyResult) => void
  toast: (text: string, kind?: ToastKind) => void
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
  answerCode: '',
  incoming: null,
  request: null,
}

const ACK_TIMEOUT = 8000
const CONNECT_TIMEOUT = 25000
const DEVICE_TTL = 6000

function platformLabel(value: string): string {
  if (value && value in PLATFORM_LABEL) return PLATFORM_LABEL[value as Platform]
  return ''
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
  } = { banks: [], folders: [], progress: {} }
  private handlers: SessionHandlers = { onApply: () => {}, toast: () => {} }
  private enabled = false
  private inst = randomInst()
  private name = ''
  private plat = detectPlatform()
  private room = ''
  private offerCode = ''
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
  private ackTimer: number | null = null
  private waitTimer: number | null = null
  private incomingTimer: number | null = null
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
      void this.start()
    } else {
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

  private clearIncoming(): void {
    this.clearIncomingTimer()
    this.incomingAnswer = null
    this.chunks.forEach((_, key) => {
      if (key.startsWith('j-')) this.chunks.delete(key)
    })
    this.setIncoming(null)
  }

  // ---------- 连接后的数据导入 ----------

  importBanks(bankIds: string[]): void {
    if (!this.activePeer || this.state.importing) return
    this.patch({ importing: true, transfer: 0, imported: null })
    this.activePeer.requestBanks(bankIds)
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

  /** 手动连接码：一个输入框同时接受创建码与应答码 */
  async submitCode(text: string): Promise<void> {
    const code = text.trim()
    if (!code) return
    this.patch({ error: '' })
    let type: 'offer' | 'answer'
    try {
      type = await peekSignalType(code)
    } catch (err) {
      this.patch({ error: err instanceof Error ? err.message : '连接码无法识别' })
      return
    }
    if (type === 'answer') {
      if (!this.offerPeer) {
        await this.start()
      }
      const peer = this.offerPeer
      if (!peer) return
      this.stopTimers()
      this.bridge?.stop()
      this.patch({ linkState: 'connecting' })
      try {
        await peer.acceptAnswer(code)
        this.armWaitTimer()
      } catch (err) {
        this.patch({
          error: err instanceof Error ? err.message : '连接失败，请检查应答码',
          linkState: 'idle',
        })
        if (this.enabled) void this.start()
      }
      return
    }

    // 对方是创建方：停止广播，生成应答码交给对方粘贴
    this.stopTimers()
    this.bridge?.stop()
    this.offerPeer?.close()
    this.offerPeer = null
    const peer = this.makePeer('join')
    this.patch({ linkState: 'connecting', answerCode: '' })
    try {
      const answer = await peer.acceptOffer(code)
      this.patch({ answerCode: answer })
      this.armWaitTimer()
    } catch (err) {
      this.patch({
        error: err instanceof Error ? err.message : '加入配对失败',
        linkState: 'idle',
      })
      if (this.enabled) void this.start()
    }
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
    this.stopTimers()
    this.closePeers()
    this.incoming = null
    this.setIncoming(null)
    this.setRequest(null)
    this.answerPromise = null
    this.offerCode = ''
    this.announce = []
    this.announceName = ''
    this.chunks.clear()
    this.patch({
      devices: [],
      localCode: '',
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
    })
    if (!isWebRTCSupported()) {
      this.patch({ error: '当前环境不支持 WebRTC，无法建立直连' })
      return
    }
    const peer = this.makePeer('offer')
    try {
      const code = await peer.createOffer()
      if (token !== this.sessionToken || !this.enabled) return
      this.offerCode = code
      this.room = Math.random().toString(36).slice(2, 10)
      this.announce = this.buildAnnounce()
      this.patch({ localCode: code })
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

  private teardown(): void {
    this.sessionToken += 1
    this.stopTimers()
    this.closePeers()
    this.bridge?.stop()
    this.incoming = null
    this.pairRequest = null
    this.answerPromise = null
    this.offerCode = ''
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

  private armWaitTimer(): void {
    this.clearWaitTimer()
    this.waitTimer = window.setTimeout(() => {
      this.waitTimer = null
      if (this.state.linkState === 'connected') return
      this.patch({ error: '连接已超时，请让两台设备连同一个 Wi-Fi 后重试', linkState: 'idle' })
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
      const request = this.incoming
      const requester = msg.inst || ''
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
          this.handlers.onApply({
            banks: result.banks,
            folders: result.folders,
            progress: result.progress,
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
