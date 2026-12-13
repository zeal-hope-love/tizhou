import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  DatabaseZap,
  Link2,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react'
import type { AISettings, Bank, Folder, PracticeProgress } from '../types'
import type { MergeSummary } from '../lib/backup'
import { detectDeviceName, isWebRTCSupported, SyncPeer, type LinkState } from '../lib/sync'

interface Props {
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  onBack: () => void
  onApply: (result: {
    banks: Bank[]
    folders: Folder[]
    progress: Record<string, PracticeProgress>
    settings?: Partial<AISettings>
  }) => void
}

type Stage = 'idle' | 'host' | 'join' | 'answer' | 'linked' | 'done'

export function SyncPage({ banks, folders, progress, onBack, onApply }: Props) {
  const [stage, setStage] = useState<Stage>('idle')
  const [linkState, setLinkState] = useState<LinkState | 'idle'>('idle')
  const [offerCode, setOfferCode] = useState('')
  const [answerCode, setAnswerCode] = useState('')
  const [joinInput, setJoinInput] = useState('')
  const [answerInput, setAnswerInput] = useState('')
  const [copied, setCopied] = useState('')
  const [peerName, setPeerName] = useState('')
  const [peerCount, setPeerCount] = useState<{ banks: number; questions: number } | null>(null)
  const [transfer, setTransfer] = useState(0)
  const [summary, setSummary] = useState<MergeSummary | null>(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  const peerRef = useRef<SyncPeer | null>(null)
  const localRef = useRef({ banks, folders, progress })
  localRef.current = { banks, folders, progress }

  const questionCount = banks.reduce((sum, bank) => sum + bank.questions.length, 0)

  const closePeer = () => {
    peerRef.current?.close()
    peerRef.current = null
  }

  useEffect(() => () => closePeer(), [])

  const resetAll = () => {
    closePeer()
    setStage('idle')
    setLinkState('idle')
    setOfferCode('')
    setAnswerCode('')
    setJoinInput('')
    setAnswerInput('')
    setPeerName('')
    setPeerCount(null)
    setTransfer(0)
    setSummary(null)
    setError('')
  }

  const createPeer = () => {
    closePeer()
    const peer = new SyncPeer(
      () => ({
        deviceName: detectDeviceName(),
        banks: localRef.current.banks,
        folders: localRef.current.folders,
        progress: localRef.current.progress,
      }),
      {
        onLinkState: (state, detail) => {
          setLinkState(state)
          if (state === 'failed' && detail) setError(detail)
          if (state === 'connected') {
            setStage((prev) => (prev === 'done' ? prev : 'linked'))
          }
        },
        onPeer: (info) => {
          if (info.name) setPeerName(info.name)
          if (info.banks || info.questions) {
            setPeerCount({ banks: info.banks, questions: info.questions })
          }
        },
        onTransfer: (done) => setTransfer(done),
        onMerged: (result) => {
          onApply({
            banks: result.banks,
            folders: result.folders,
            progress: result.progress,
            settings: result.settings,
          })
          setSummary(result.summary)
          setStage('done')
        },
        onError: (message) => setError(message),
      },
    )
    peerRef.current = peer
    return peer
  }

  const startHost = async () => {
    if (!isWebRTCSupported()) {
      setError('当前环境不支持 WebRTC，无法建立直连')
      return
    }
    setError('')
    setSummary(null)
    setTransfer(0)
    setLinkState('idle')
    setStage('host')
    setWorking(true)
    const peer = createPeer()
    try {
      setOfferCode(await peer.createOffer())
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建连接码失败')
    } finally {
      setWorking(false)
    }
  }

  const startJoin = () => {
    if (!isWebRTCSupported()) {
      setError('当前环境不支持 WebRTC，无法建立直连')
      return
    }
    closePeer()
    setError('')
    setSummary(null)
    setTransfer(0)
    setLinkState('idle')
    setStage('join')
    setJoinInput('')
    setAnswerCode('')
  }

  const handleMakeAnswer = async () => {
    if (!joinInput.trim()) {
      setError('请先粘贴对方发来的连接码')
      return
    }
    setError('')
    setWorking(true)
    const peer = createPeer()
    try {
      const answer = await peer.acceptOffer(joinInput)
      setAnswerCode(answer)
      setLinkState('connecting')
      setStage('answer')
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成应答码失败')
      setLinkState('idle')
    } finally {
      setWorking(false)
    }
  }

  const handleHostConnect = async () => {
    if (!answerInput.trim()) {
      setError('请先粘贴对方的应答码')
      return
    }
    setError('')
    setLinkState('connecting')
    setWorking(true)
    try {
      await peerRef.current?.acceptAnswer(answerInput)
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接失败，请检查应答码')
      setLinkState('idle')
    } finally {
      setWorking(false)
    }
  }

  const copyText = async (text: string, tag: string) => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      document.body.removeChild(area)
    }
    setCopied(tag)
    window.setTimeout(() => setCopied(''), 1600)
  }

  const pasteInto = async (setter: (value: string) => void) => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setter(text.trim())
    } catch {
      setError('无法读取剪贴板，请长按输入框手动粘贴')
    }
  }

  const linked = stage === 'linked' || stage === 'done'

  return (
    <div className="page sync-page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回
        </button>
        <h1>设备同步</h1>
      </div>

      <section className="card settings-card">
        <div className="settings-head">
          <h2>
            <ArrowRightLeft size={18} /> 局域网直连同步
          </h2>
          <p className="muted small">
            两台设备在同一 Wi-Fi 下点对点传输，题库不经过任何服务器；连接码只包含加密协商信息。
          </p>
        </div>
        <ul className="notice-list">
          <li>
            <ShieldCheck size={15} />
            WebRTC 端到端加密，数据只在本机之间流动
          </li>
          <li>
            <DatabaseZap size={15} />
            合并规则与备份导入一致：不删除本机题目，做题次数取较大值，错题取并集
          </li>
          <li>
            <Smartphone size={15} />
            网页、Windows 桌面版、鸿蒙版使用同一套连接码
          </li>
        </ul>
        <div className="sync-local-meta">
          <span className="sync-chip">
            <Monitor size={14} /> {detectDeviceName()}
          </span>
          <span className="muted small">
            本机：{banks.length} 个题库 · {questionCount} 道题
          </span>
        </div>
      </section>

      {error && (
        <section className="card settings-card sync-error">
          <p>
            <AlertCircle size={16} /> {error}
          </p>
          <div className="settings-actions">
            <button className="btn btn-ghost btn-sm" onClick={resetAll}>
              <RefreshCw size={15} /> 重新开始
            </button>
          </div>
        </section>
      )}

      {stage === 'idle' && (
        <div className="sync-choices">
          <button className="card sync-choice" onClick={() => void startHost()}>
            <span className="sync-choice-icon">
              <Wifi size={22} />
            </span>
            <strong>创建连接</strong>
            <span className="muted small">在本机生成连接码，让另一台设备加入</span>
          </button>
          <button className="card sync-choice" onClick={startJoin}>
            <span className="sync-choice-icon">
              <Link2 size={22} />
            </span>
            <strong>加入连接</strong>
            <span className="muted small">粘贴另一台设备生成的连接码</span>
          </button>
        </div>
      )}

      {stage === 'host' && (
        <section className="card settings-card">
          <div className="sync-step">
            <h3>1. 把连接码发给另一台设备</h3>
            <p className="muted small">
              复制后通过微信、文件传输或任意方式发送到另一台设备，然后在对方设备选择「加入连接」。
            </p>
            <textarea
              className="sync-code"
              readOnly
              value={offerCode}
              placeholder="正在生成连接码…"
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className="settings-actions">
              <button
                className="btn btn-soft btn-sm"
                onClick={() => void copyText(offerCode, 'offer')}
                disabled={!offerCode}
              >
                <Copy size={15} /> {copied === 'offer' ? '已复制' : '复制连接码'}
              </button>
            </div>
          </div>

          <div className="sync-step">
            <h3>2. 粘贴对方的应答码</h3>
            <p className="muted small">对方生成应答码后发回给你，粘贴到这里完成连接。</p>
            <textarea
              className="sync-code"
              value={answerInput}
              onChange={(event) => setAnswerInput(event.target.value)}
              placeholder="粘贴以 TZ1 开头的应答码"
            />
            <div className="settings-actions">
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => void pasteInto(setAnswerInput)}
                disabled={working}
              >
                <ClipboardPaste size={15} /> 从剪贴板粘贴
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => void handleHostConnect()}
                disabled={working || !answerInput.trim()}
              >
                {working ? '连接中…' : '完成连接'}
              </button>
            </div>
          </div>

          <p className="sync-hint muted small">
            {linkState === 'connecting'
              ? '等待对方操作…连接建立后会自动开始同步。'
              : '连接建立后会自动互相同步，无需额外操作。'}
          </p>
        </section>
      )}

      {stage === 'join' && (
        <section className="card settings-card">
          <h3>粘贴对方发来的连接码</h3>
          <p className="muted small">连接码以 TZ1 开头，复制后粘贴到这里。</p>
          <textarea
            className="sync-code"
            value={joinInput}
            onChange={(event) => setJoinInput(event.target.value)}
            placeholder="粘贴创建方的连接码"
          />
          <div className="settings-actions">
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => void pasteInto(setJoinInput)}
            >
              <ClipboardPaste size={15} /> 从剪贴板粘贴
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => void handleMakeAnswer()}
              disabled={working || !joinInput.trim()}
            >
              {working ? '生成中…' : '生成应答码'}
            </button>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={resetAll}>
            取消
          </button>
        </section>
      )}

      {stage === 'answer' && (
        <section className="card settings-card">
          <h3>把应答码发回创建方</h3>
          <p className="muted small">
            复制这段应答码，发回给创建连接的设备；对方粘贴并点击「完成连接」后会自动同步。
          </p>
          <textarea
            className="sync-code"
            readOnly
            value={answerCode}
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className="settings-actions">
            <button
              className="btn btn-soft btn-sm"
              onClick={() => void copyText(answerCode, 'answer')}
            >
              <Copy size={15} /> {copied === 'answer' ? '已复制' : '复制应答码'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={resetAll}>
              取消
            </button>
          </div>
          <p className="sync-hint muted small">等待创建方完成连接…</p>
        </section>
      )}

      {linked && (
        <section className="card settings-card sync-result">
          <div className="sync-status-row">
            <span className={`sync-chip ${stage === 'done' ? 'ok' : ''}`}>
              {stage === 'done' ? (
                <>
                  <CheckCircle2 size={15} /> 同步完成
                </>
              ) : (
                <>
                  <Wifi size={15} /> 已连接
                </>
              )}
            </span>
            {peerName && <span className="muted small">对方：{peerName}</span>}
            {peerCount && (
              <span className="muted small">
                对方数据：{peerCount.banks} 个题库 · {peerCount.questions} 道题
              </span>
            )}
          </div>

          {stage !== 'done' && (
            <>
              <div className="sync-bar">
                <span style={{ width: `${Math.min(100, Math.max(4, transfer))}%` }} />
              </div>
              <p className="muted small">正在交换数据… {transfer}%</p>
            </>
          )}

          {summary && (
            <ul className="sync-summary">
              <li>
                <strong>{summary.addedBanks}</strong> 个新题库
              </li>
              <li>
                <strong>{summary.mergedBanks}</strong> 个题库已合并
              </li>
              <li>
                <strong>{summary.addedQuestions}</strong> 道新题目
              </li>
              <li>
                <strong>{summary.mergedQuestions}</strong> 道题目统计已更新
              </li>
              <li>
                <strong>{summary.progressUpdated}</strong> 条练习进度已更新
              </li>
            </ul>
          )}

          <div className="settings-actions">
            <button className="btn btn-ghost btn-sm" onClick={resetAll}>
              <RefreshCw size={15} /> 再同步一次
            </button>
            <button className="btn btn-primary btn-sm" onClick={onBack}>
              返回
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
