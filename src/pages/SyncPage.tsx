import { useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Loader2,
  Monitor,
  QrCode as QrCodeIcon,
  Radar,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Unplug,
  Wifi,
} from 'lucide-react'
import type { Bank, Folder } from '../types'
import { detectPlatform, PLATFORM_LABEL, type Platform } from '../lib/update'
import { isAppPlatform } from '../lib/lan'
import { canUseHarmonyScan, scanWithHarmony } from '../lib/harmonyScan'
import { useSyncSession } from '../components/SyncSessionProvider'
import { ScanDialog } from '../components/ScanDialog'
import { QrCode } from '../components/QrCode'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  banks: Bank[]
  folders: Folder[]
  onBack: () => void
}

function platformLabel(value: string): string {
  if (value && value in PLATFORM_LABEL) return PLATFORM_LABEL[value as Platform]
  return '未知端'
}

export function SyncPage({ banks, folders, onBack }: Props) {
  const sync = useSyncSession()
  const toast = useToast()
  const [ipInput, setIpInput] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [includeRecords, setIncludeHistory] = useState(false)
  const [importFolderId, setImportFolderId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const appMode = isAppPlatform()

  // 扫到二维码后立即自动配对，不需要再点任何按钮
  const autoPair = (text: string) => {
    const value = text.trim()
    if (!value) return
    toast('已识别二维码，正在自动配对…', 'ok')
    void sync.scanPair(value)
  }

  const openScan = () => {
    if (!canUseHarmonyScan()) {
      setScanOpen(true)
      return
    }
    // 鸿蒙走系统扫码，网页端继续用摄像头
    void scanWithHarmony()
      .then(autoPair)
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

  // 配对成功后自动收起二维码 / 扫码弹层，直接露出题库选择界面
  useEffect(() => {
    if (sync.linkState === 'connected') {
      setQrOpen(false)
      setScanOpen(false)
    }
  }, [sync.linkState])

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
    sync.importBanks(ids, includeRecords, importFolderId || null)
  }

  const handleIpConnect = async () => {
    const host = ipInput.trim()
    if (!host) return
    setSubmitting(true)
    try {
      await sync.connectByIp(host)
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
              {appMode
                ? '打开后自动在局域网广播本机并搜索附近设备；点附近设备配对，或互相扫二维码直连。'
                : '网页端用「网页直连」：扫应用端的二维码，或输入应用端的 IP，一次连上，不再需要连接码。'}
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
            打开开关后开始搜索与配对；传输只在同一个局域网内进行，不消耗流量。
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

      {sync.enabled && !connected && appMode && (
        <section className="card settings-card sync-nearby-card">
          <div className="sync-bank-head">
            <h3>
              <Radar size={16} /> 附近设备
            </h3>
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

          {sync.devices.length === 0 ? (
            <p className="muted small">
              还没有发现设备。请确认对方也打开了「局域网同步」，并且两台设备连接同一个 Wi-Fi。
            </p>
          ) : (
            <ul className="sync-bank-list">
              {sync.devices.map((device) => (
                <li key={device.room}>
                  <button
                    className="sync-device"
                    onClick={() => void sync.connectByIp(device.address)}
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
            <li>
              <Radar size={15} />
              广播只包含设备名称、端类型与连接信息，不包含题库内容
            </li>
          </ul>
        </section>
      )}

      {sync.enabled && !connected && appMode && (
        <section className="card settings-card sync-direct-card">
          <div className="sync-bank-head">
            <h3>
              <QrCodeIcon size={16} /> 直连配对
            </h3>
            <span className="muted small">扫码或输入 IP</span>
          </div>
          <p className="muted small sync-direct-lead">
            谁发起谁连接：扫码的一方发起；应用之间可互相扫，网页端扫应用端。也可以直接输入对方 IP。
          </p>

          <div className={sync.localAddrs.length ? 'sync-local-ip' : 'sync-local-ip empty'}>
            <span className="sync-local-ip-label">
              <Wifi size={14} /> 本机 IP
            </span>
            {sync.localAddrs.length > 0 ? (
              <>
                <span className="sync-local-ip-list">
                  {sync.localAddrs.map((addr) => (
                    <code key={addr} className="sync-ip-chip">
                      {addr}
                    </code>
                  ))}
                </span>
                <span className="muted small">端口 17872</span>
              </>
            ) : (
              <span className="muted small">未获取到局域网 IP，请确认已连接 Wi-Fi 或开启热点</span>
            )}
          </div>

          <div className="sync-direct-actions">
            <button
              className="btn btn-primary"
              onClick={() => setQrOpen(true)}
              disabled={!sync.qrText}
            >
              <QrCodeIcon size={16} /> 显示我的二维码
            </button>
            <button className="btn btn-soft" onClick={openScan}>
              <ScanLine size={16} /> 扫码
            </button>
          </div>

          <div className="sync-ip-row">
            <input
              className="sync-code sync-code-line"
              value={ipInput}
              onChange={(event) => setIpInput(event.target.value)}
              placeholder="对方 IP，如 192.168.1.5"
              inputMode="decimal"
            />
            <button
              className="btn btn-soft"
              onClick={() => void handleIpConnect()}
              disabled={submitting || !ipInput.trim()}
            >
              {submitting ? '连接中…' : '用 IP 连接'}
            </button>
          </div>
          <p className="muted small sync-direct-foot">
            用 IP 连接时，对方设备会弹出连接请求，点「允许」即可。
          </p>
        </section>
      )}

      {sync.enabled && !connected && !appMode && (
        <section className="card settings-card sync-web-card">
          <div className="sync-bank-head">
            <h3>
              <Wifi size={16} /> 网页直连
            </h3>
            <span className="muted small">新版 Chrome</span>
          </div>
          <p className="muted small">
            <strong>谁扫谁：网页扫应用端。</strong>扫手机 / 桌面端「设备同步」页上的二维码，扫到即连上；也可以输入应用端 IP，由对方点「允许」。网页端不能亮码给别人扫。
          </p>
          <button className="btn btn-primary sync-web-scan" onClick={openScan}>
            <ScanLine size={16} /> 扫码
          </button>
          <div className="sync-ip-row">
            <input
              className="sync-code sync-code-line"
              value={ipInput}
              onChange={(event) => setIpInput(event.target.value)}
              placeholder="应用端 IP，如 192.168.1.5"
              inputMode="decimal"
            />
            <button
              className="btn btn-soft"
              onClick={() => void handleIpConnect()}
              disabled={submitting || !ipInput.trim()}
            >
              {submitting ? '连接中…' : '用 IP 连接'}
            </button>
          </div>
          <p className="muted small">
            首次连接 Chrome 会询问「允许访问本地网络」，点允许即可。Safari / Firefox 暂不支持。
          </p>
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

              <div className="pick-toggles">
                <div className="pref-row">
                  <div className="pref-text">
                    <strong>导入到文件夹</strong>
                    <p className="muted small">选中的题库会放进这个文件夹；不选则保持原样（未分类）</p>
                  </div>
                  <select
                    className="sort-select"
                    aria-label="导入到文件夹"
                    value={importFolderId}
                    onChange={(e) => setImportFolderId(e.target.value)}
                  >
                    <option value="">未分类</option>
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="pref-row">
                  <div className="pref-text">
                    <strong>同时导入答题记录</strong>
                    <p className="muted small">
                      对方的答题记录（当前进度与逐次作答，可选）；不打开只同步题库
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeRecords}
                    aria-label="导入答题记录"
                    className={`switch${includeRecords ? ' on' : ''}`}
                    onClick={() => setIncludeHistory((v) => !v)}
                  >
                    <span className="switch-dot" />
                  </button>
                </div>
              </div>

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
                        <strong>
                          {sync.imported.summary.progressUpdated + sync.imported.summary.historyAdded}
                        </strong>{' '}
                        条答题记录已更新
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

      <Modal open={qrOpen} title="我的二维码" onClose={() => setQrOpen(false)}>
        <div className="sync-qr-wrap">
          <QrCode text={sync.qrText} size={264} />
          <p className="muted small">
            让另一台应用（或新版 Chrome 网页）用「扫码」扫它：二维码只包含本机 IP 与一次性配对令牌，扫到即配对。
          </p>
        </div>
      </Modal>

      {scanOpen && (
        <ScanDialog
          onResult={(text) => {
            setScanOpen(false)
            autoPair(text)
          }}
          onClose={() => setScanOpen(false)}
        />
      )}
    </div>
  )
}
