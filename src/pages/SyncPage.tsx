import { useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Monitor,
  QrCode as QrCodeIcon,
  Radar,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unplug,
  Wifi,
} from 'lucide-react'
import type { Bank } from '../types'
import { detectPlatform, PLATFORM_LABEL, type Platform } from '../lib/update'
import { canUseHarmonyScan, scanWithHarmony } from '../lib/harmonyScan'
import { useSyncSession } from '../components/SyncSessionProvider'
import { ScanDialog } from '../components/ScanDialog'
import { QrCode } from '../components/QrCode'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  banks: Bank[]
  onBack: () => void
}

function platformLabel(value: string): string {
  if (value && value in PLATFORM_LABEL) return PLATFORM_LABEL[value as Platform]
  return '未知端'
}

export function SyncPage({ banks, onBack }: Props) {
  const sync = useSyncSession()
  const toast = useToast()
  const [joinCode, setJoinCode] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [copied, setCopied] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const openScan = () => {
    if (!canUseHarmonyScan()) {
      setScanOpen(true)
      return
    }
    // 鸿蒙走系统扫码，网页端继续用摄像头
    void scanWithHarmony()
      .then((text) => {
        setJoinCode(text)
        toast('已读取连接码', 'ok')
      })
      .catch((err) => {
        toast(err instanceof Error ? err.message : '扫码失败', 'err')
      })
  }

  const questionCount = banks.reduce((sum, bank) => sum + bank.questions.length, 0)
  const peerQuestionCount = sync.peerBanks.reduce((sum, bank) => sum + bank.questionCount, 0)
  const connected = sync.linkState === 'connected'
  const incomingPending = sync.incoming !== null
  const busyPairing = Boolean(sync.request) || incomingPending
  const transferring = sync.importing || sync.transferring
  const requestStage = sync.request
    ? !sync.request.acked
      ? `正在通知「${sync.request.device.device}」…`
      : !sync.request.accepted
        ? `等待「${sync.request.device.device}」在设备上点「同意」…`
        : '对方已同意，正在建立直连…'
    : ''
  const incomingStage = sync.incoming
    ? sync.incoming.approved
      ? '已同意配对，正在建立直连…'
      : `「${sync.incoming.from}」请求配对，请处理后继续`
    : ''
  const statusText = transferring
    ? `${sync.transferDir === 'send' ? '正在发送题库' : '正在接收题库'}… ${sync.transfer}%`
    : requestStage ||
      incomingStage ||
      (sync.linkState === 'connecting' ? '正在建立直连…' : '')

  useEffect(() => {
    setSelected(new Set(sync.peerBanks.map((bank) => bank.id)))
  }, [sync.peerBanks])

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

  const toggleBank = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAll = () => setSelected(new Set(sync.peerBanks.map((bank) => bank.id)))
  const clearAll = () => setSelected(new Set())

  const handleImport = () => {
    const ids = Array.from(selected)
    if (!ids.length) return
    sync.importBanks(ids)
  }

  const handleSubmitCode = async () => {
    const text = joinCode.trim()
    if (!text) return
    setSubmitting(true)
    try {
      await sync.submitCode(text)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="page sync-page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回
        </button>
        <h1>设备同步</h1>
      </div>

      <section className="card settings-card">
        <div className="settings-head sync-switch-head">
          <div>
            <h2>
              <ArrowRightLeft size={18} /> 局域网同步
            </h2>
            <p className="muted small">
              打开后自动在局域网广播本机，并搜索附近同样打开的设备。点击设备发起配对，对方点「同意」后即可互相导入题库。
            </p>
          </div>
          <button
            className={`switch${sync.enabled ? ' on' : ''}`}
            role="switch"
            aria-checked={sync.enabled}
            aria-label="局域网同步开关"
            onClick={() => sync.setEnabled(!sync.enabled)}
          >
            <span className="switch-dot" />
          </button>
        </div>

        {sync.enabled ? (
          <div className="sync-local-meta">
            <span className="sync-chip">
              <Monitor size={14} /> {sync.localName}
            </span>
            <span className="sync-chip">{PLATFORM_LABEL[detectPlatform()]}</span>
            <span className="muted small">
              本机：{banks.length} 个题库 · {questionCount} 道题
            </span>
          </div>
        ) : (
          <p className="muted small sync-off-hint">
            打开开关后自动开始广播和搜索；传输只在同一个局域网内进行，不消耗流量。
          </p>
        )}
      </section>

      {sync.enabled && sync.error && (
        <section className="card settings-card sync-error">
          <p>
            <AlertCircle size={16} /> {sync.error}
          </p>
          <div className="settings-actions">
            <button className="btn btn-ghost btn-sm" onClick={sync.clearError}>
              知道了
            </button>
            <button className="btn btn-primary btn-sm" onClick={sync.restart}>
              <RefreshCw size={15} /> 重新开始
            </button>
          </div>
        </section>
      )}

      {sync.enabled && !connected && (
        <section className="card settings-card">
          <div className="sync-bank-head">
            <h3>附近设备</h3>
            <span className="sync-chip">
              <Radar size={14} />
              {sync.lanReady ? '正在广播并搜索…' : '当前环境不支持自动发现'}
            </span>
          </div>

          {incomingPending && (
            <div className="sync-pending-row">
              <span>
                <Wifi size={15} />「{sync.incoming?.from}」请求与本机配对
              </span>
              <div className="sync-pending-actions">
                <button className="link-btn" onClick={sync.approveIncoming}>
                  同意
                </button>
                <button className="link-btn" onClick={sync.rejectIncoming}>
                  拒绝
                </button>
              </div>
            </div>
          )}

          {!sync.lanReady ? (
            <p className="muted small">
              网页版受浏览器限制，无法自动发现设备。请使用下方的连接码或扫码完成配对。
            </p>
          ) : sync.devices.length === 0 ? (
            <p className="muted small">
              还没有发现设备。请确认对方也打开了「局域网同步」，并且两台设备连接同一个 Wi-Fi。
            </p>
          ) : (
            <ul className="sync-bank-list">
              {sync.devices.map((device) => (
                <li key={device.room}>
                  <button
                    className="sync-device"
                    onClick={() => sync.requestPair(device)}
                    disabled={busyPairing}
                  >
                    <span className="sync-choice-icon sync-device-icon">
                      <Smartphone size={18} />
                    </span>
                    <span className="sync-bank-name">{device.device}</span>
                    <span className="sync-plat-chip">{platformLabel(device.plat)}</span>
                    <span className="muted small">
                      {sync.request?.device.room === device.room ? '正在配对…' : '点击配对'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {sync.linkState === 'connecting' && (
            <p className="muted small sync-connecting-hint">
              <Wifi size={14} /> 正在建立直连…
            </p>
          )}

          <ul className="notice-list sync-notice">
            <li>
              <ShieldCheck size={15} />
              WebRTC 点对点直连，题库不经过任何服务器
            </li>
            {sync.lanReady && (
              <li>
                <Radar size={15} />
                广播只包含设备名称、端类型与连接信息，不包含题库内容
              </li>
            )}
          </ul>
        </section>
      )}

      {sync.enabled && connected && (
        <section className="card settings-card sync-result">
          <div className="sync-status-row">
            <span className="sync-chip ok">
              <CheckCircle2 size={15} /> 配对成功
            </span>
            {sync.peerName && (
              <span className="muted small">
                对方：{sync.peerName}
                {sync.peerPlatform ? ` · ${sync.peerPlatform}` : ''}
              </span>
            )}
            <span className="muted small">
              对方题库：{sync.peerBanks.length} 个 · {peerQuestionCount} 道题
            </span>
          </div>
          <p className="muted small">
            双方都可以选择要导入的题库；配对会一直保持，随时可以断开。
          </p>

          {transferring ? (
            <>
              <div className="sync-bar">
                <span style={{ width: `${Math.min(100, Math.max(4, sync.transfer))}%` }} />
              </div>
              <p className="muted small">
                {sync.transferDir === 'send' ? '正在发送题库' : '正在接收题库'}… {sync.transfer}%
              </p>
            </>
          ) : (
            <>
              <div className="sync-bank-head">
                <h3>选择要导入的题库</h3>
                <div className="sync-bank-actions">
                  <button className="link-btn" onClick={selectAll}>
                    全选
                  </button>
                  <button className="link-btn" onClick={clearAll}>
                    清空
                  </button>
                </div>
              </div>
              {sync.peerBanks.length === 0 ? (
                <p className="muted small">对方还没有题库，可以先让对方导入后再同步。</p>
              ) : (
                <ul className="sync-bank-list">
                  {sync.peerBanks.map((bank) => (
                    <li key={bank.id}>
                      <label className="sync-bank-item">
                        <input
                          type="checkbox"
                          checked={selected.has(bank.id)}
                          onChange={() => toggleBank(bank.id)}
                        />
                        <span className="sync-bank-name">
                          {bank.name}
                          {bank.folderName && (
                            <span className="muted small"> · {bank.folderName}</span>
                          )}
                        </span>
                        <span className="muted small">{bank.questionCount} 题</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}

              {sync.imported && (
                <>
                  <p className="muted small">
                    已接收 {sync.imported.banks} 个题库 · {sync.imported.questions} 道题
                  </p>
                  {sync.imported.summary && (
                    <ul className="sync-summary">
                      <li>
                        <strong>{sync.imported.summary.addedBanks}</strong> 个新题库
                      </li>
                      <li>
                        <strong>{sync.imported.summary.mergedBanks}</strong> 个题库已合并
                      </li>
                      <li>
                        <strong>{sync.imported.summary.addedQuestions}</strong> 道新题目
                      </li>
                      <li>
                        <strong>{sync.imported.summary.mergedQuestions}</strong> 道题目统计已更新
                      </li>
                      <li>
                        <strong>{sync.imported.summary.progressUpdated}</strong> 条练习进度已更新
                      </li>
                    </ul>
                  )}
                </>
              )}

              <div className="settings-actions">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={handleImport}
                  disabled={!selected.size}
                >
                  <Download size={15} /> 导入选中的 {selected.size} 个题库
                </button>
              </div>
            </>
          )}

          <div className="settings-actions">
            <button className="btn btn-ghost btn-sm" onClick={sync.disconnect}>
              <Unplug size={15} /> 断开配对
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onBack}>
              返回
            </button>
          </div>
        </section>
      )}

      {sync.enabled && !connected && (
        <section className="card settings-card sync-code-module">
          <div className="sync-bank-head">
            <h3>
              <KeyRound size={16} /> 连接码
            </h3>
            <span className="muted small">自动生成，无法自动发现时使用</span>
          </div>

          <div className="sync-local-code">
            <div className="sync-local-code-main">
              <input
                className="sync-code sync-code-line"
                readOnly
                value={sync.localCode}
                placeholder="正在生成连接码…"
                onFocus={(event) => event.currentTarget.select()}
              />
              <button
                className="btn btn-soft btn-sm"
                onClick={() => void copyText(sync.localCode, 'local')}
                disabled={!sync.localCode}
              >
                <Copy size={14} /> {copied === 'local' ? '已复制' : '复制'}
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setQrOpen(true)}
                disabled={!sync.localCode}
              >
                <QrCodeIcon size={14} /> 二维码
              </button>
            </div>
          </div>

          <div className="sync-code-row">
            <input
              className="sync-code sync-code-line"
              value={joinCode}
              onChange={(event) => setJoinCode(event.target.value)}
              placeholder="粘贴对方的连接码或应答码"
            />
            <button className="btn btn-ghost btn-sm" onClick={openScan}>
              扫码
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => void handleSubmitCode()}
              disabled={submitting || !joinCode.trim()}
            >
              {submitting ? '连接中…' : '连接'}
            </button>
          </div>

          {sync.answerCode && (
            <div className="sync-answer-box">
              <p className="muted small">把下面的应答码发给对方，对方粘贴后即可完成连接：</p>
              <div className="sync-code-row">
                <input
                  className="sync-code sync-code-line"
                  readOnly
                  value={sync.answerCode}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button
                  className="btn btn-soft btn-sm"
                  onClick={() => void copyText(sync.answerCode, 'answer')}
                >
                  <Copy size={14} /> {copied === 'answer' ? '已复制' : '复制'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {sync.enabled && statusText && (
        <div className="sync-status-bar" role="status" aria-live="polite">
          <Loader2 size={16} className="sync-spin" />
          <span>{statusText}</span>
          {sync.request && !sync.request.accepted && (
            <button className="link-btn" onClick={sync.cancelRequest}>
              取消
            </button>
          )}
        </div>
      )}

      <Modal open={qrOpen} title="连接二维码" onClose={() => setQrOpen(false)}>
        <div className="sync-qr-wrap">
          <QrCode text={sync.localCode} size={264} />
          <p className="muted small">用另一台设备的「扫码」按钮扫描</p>
        </div>
      </Modal>

      {scanOpen && (
        <ScanDialog
          onResult={(text) => {
            setJoinCode(text)
            setScanOpen(false)
          }}
          onClose={() => setScanOpen(false)}
        />
      )}
    </div>
  )
}
