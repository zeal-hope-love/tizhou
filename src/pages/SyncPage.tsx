import { Fragment, useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
import { FolderSelect } from '../components/FolderSelect'
import { buildPeerFolderTree, type SyncFolderNode } from '../lib/syncTree'
import { ScanDialog } from '../components/ScanDialog'
import { QrCode } from '../components/QrCode'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  banks: Bank[]
  folders: Folder[]
  onBack?: () => void
  /** 嵌入「连接」页时不再显示自己的页头 */
  embedded?: boolean
}

function platformLabel(value: string): string {
  if (value && value in PLATFORM_LABEL) return PLATFORM_LABEL[value as Platform]
  return '未知端'
}

export function SyncPage({ banks, folders, onBack, embedded = false }: Props) {
  const sync = useSyncSession()
  const toast = useToast()
  const [ipInput, setIpInput] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [includeRecords, setIncludeHistory] = useState(false)
  const [importFolderId, setImportFolderId] = useState('')
  const [importMode, setImportMode] = useState<'keep' | 'target'>('keep')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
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
  const busyPairing = sync.linkState === 'connecting'
  const transferring = sync.importing || sync.transferring
  const statusText = transferring
    ? `${sync.transferDir === 'send' ? '正在发送题库' : '正在接收题库'}… ${sync.transfer}%`
    : sync.linkState === 'connecting'
      ? '正在建立直连…'
      : ''

  useEffect(() => {
    setSelected(new Set(sync.peerBanks.map((bank) => bank.id)))
  }, [sync.peerBanks])

  useEffect(() => {
    setCollapsed(new Set())
  }, [sync.peerFolders])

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

  const toggleFolder = (bankIds: string[]) => {
    setSelected((prev) => {
      const next = new Set(prev)
      const all = bankIds.length > 0 && bankIds.every((id) => prev.has(id))
      for (const id of bankIds) {
        if (all) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  const toggleCollapsed = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const peerTree =
    sync.peerFolders.length > 0 ? buildPeerFolderTree(sync.peerBanks, sync.peerFolders) : null
  const visibleFolders: { node: SyncFolderNode; hasChildren: boolean }[] = []
  if (peerTree) {
    let hideDepth = -1
    peerTree.folders.forEach((node, index) => {
      if (hideDepth >= 0 && node.depth > hideDepth) return
      hideDepth = -1
      const hasChildren =
        index + 1 < peerTree.folders.length && peerTree.folders[index + 1].depth > node.depth
      visibleFolders.push({ node, hasChildren })
      if (hasChildren && collapsed.has(node.id)) hideDepth = node.depth
    })
  }

  const handleImport = () => {
    const ids = Array.from(selected)
    if (!ids.length) return
    if (importMode === 'keep') sync.importBanks(ids, includeRecords, undefined)
    else sync.importBanks(ids, includeRecords, importFolderId || null)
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
    <div className={embedded ? 'sync-page sync-page-embedded' : 'page sync-page'}>
      {!embedded && (
        <div className="page-head">
          <button className="btn btn-ghost" onClick={onBack}>
            <ArrowLeft size={16} /> 返回
          </button>
          <h1>设备同步</h1>
        </div>
      )}

      <section className="card settings-card">
        <div className="settings-head sync-switch-head">
          <div>
            <h2>
              <ArrowRightLeft size={18} /> 局域网同步
            </h2>
            <p className="muted small">
              {appMode
                ? '打开开关，自动搜索附近设备配对，或扫码直连。'
                : '扫应用端二维码，或输入应用端 IP 连接。'}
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
        ) : null}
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

          {sync.devices.length === 0 ? (
            <p className="muted small">
              没发现设备：请确认对方已打开「局域网同步」，并连接同一 Wi-Fi。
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
                      点击配对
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
              WebRTC 点对点直连，题库不经过服务器。
            </li>
            <li>
              <Radar size={15} />
              广播只含设备名称、端类型和连接信息，不含题库内容。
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
            扫码方发起连接：应用之间可互扫，也可输入对方 IP。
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
            用 IP 连接时，对方点「允许」即可。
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
            <strong>网页扫应用端。</strong>扫应用端「设备同步」页的二维码即可连接，或输入应用端 IP 让对方点「允许」；网页端不能显示二维码。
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
            首次连接 Chrome 会询问「允许访问本地网络」，点允许即可；Safari / Firefox 暂不支持。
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
            双方都可选择要导入的题库，随时可断开。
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
                <p className="muted small">对方还没有题库，先让对方导入。</p>
              ) : peerTree ? (
                <ul className="sync-bank-list">
                  {visibleFolders.map(({ node, hasChildren }) => {
                    const selectedCount = node.bankIds.reduce(
                      (count, id) => count + (selected.has(id) ? 1 : 0),
                      0,
                    )
                    const all = selectedCount > 0 && selectedCount === node.bankIds.length
                    const some = selectedCount > 0 && selectedCount < node.bankIds.length
                    const collapsedHere = hasChildren && collapsed.has(node.id)
                    const directBanks = sync.peerBanks.filter(
                      (bank) => bank.folderId === node.id,
                    )
                    return (
                      <Fragment key={`folder-${node.id}`}>
                        <li>
                          <div
                            className="sync-bank-item"
                            style={{ paddingLeft: 12 + node.depth * 16 }}
                          >
                            {hasChildren ? (
                              <button
                                type="button"
                                className="link-btn"
                                aria-label={collapsedHere ? '展开文件夹' : '收起文件夹'}
                                aria-expanded={!collapsedHere}
                                onClick={() => toggleCollapsed(node.id)}
                              >
                                {collapsedHere ? (
                                  <ChevronRight size={15} />
                                ) : (
                                  <ChevronDown size={15} />
                                )}
                              </button>
                            ) : (
                              <span style={{ width: 15, flexShrink: 0 }} aria-hidden="true" />
                            )}
                            <label
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                flex: 1,
                                minWidth: 0,
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                ref={(el) => {
                                  if (el) el.indeterminate = some
                                }}
                                checked={all}
                                onChange={() => toggleFolder(node.bankIds)}
                              />
                              <span className="sync-bank-name">{node.name}</span>
                              <span className="muted small">
                                {node.bankCount} 个题库 · {node.questionCount} 题
                              </span>
                            </label>
                          </div>
                        </li>
                        {!collapsedHere &&
                          directBanks.map((bank) => (
                            <li key={bank.id}>
                              <label
                                className="sync-bank-item"
                                style={{ marginLeft: (node.depth + 1) * 16 }}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected.has(bank.id)}
                                  onChange={() => toggleBank(bank.id)}
                                />
                                <span className="sync-bank-name">{bank.name}</span>
                                <span className="muted small">{bank.questionCount} 题</span>
                              </label>
                            </li>
                          ))}
                      </Fragment>
                    )
                  })}
                  {peerTree.unclassified.length > 0 && (
                    <Fragment>
                      <li>
                        <div
                          className="muted small"
                          style={{ padding: '6px 2px 0', fontWeight: 600 }}
                        >
                          根目录 · {peerTree.unclassified.length} 个题库 ·{' '}
                          {peerTree.unclassified.reduce((sum, bank) => sum + bank.questionCount, 0)} 题
                        </div>
                      </li>
                      {peerTree.unclassified.map((bank) => (
                        <li key={bank.id}>
                          <label className="sync-bank-item">
                            <input
                              type="checkbox"
                              checked={selected.has(bank.id)}
                              onChange={() => toggleBank(bank.id)}
                            />
                            <span className="sync-bank-name">{bank.name}</span>
                            <span className="muted small">{bank.questionCount} 题</span>
                          </label>
                        </li>
                      ))}
                    </Fragment>
                  )}
                </ul>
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
                    <p className="muted small">
                      默认保留对方的文件夹层级；也可全部放进本机指定文件夹。
                    </p>
                  </div>
                </div>
                <div className="radio-row" role="radiogroup" aria-label="导入到文件夹方式">
                  <label className="radio">
                    <input
                      type="radio"
                      name="sync-import-folder-mode"
                      checked={importMode === 'keep'}
                      onChange={() => setImportMode('keep')}
                    />
                    保留对方的文件夹层级
                  </label>
                  <label className="radio">
                    <input
                      type="radio"
                      name="sync-import-folder-mode"
                      checked={importMode === 'target'}
                      onChange={() => setImportMode('target')}
                    />
                    全部放进指定文件夹
                  </label>
                </div>
                {importMode === 'target' && (
                  <div className="pref-row">
                    <div className="pref-text">
                      <strong>目标文件夹</strong>
                      <p className="muted small">
                        选中的题库会全部放进该文件夹；选「根目录」则放到根目录。
                      </p>
                    </div>
                    <FolderSelect
                      className="sort-select"
                      ariaLabel="导入到文件夹"
                      folders={folders}
                      value={importFolderId}
                      onChange={setImportFolderId}
                      emptyLabel="根目录"
                    />
                  </div>
                )}
                <div className="pref-row">
                  <div className="pref-text">
                    <strong>同时导入答题记录</strong>
                    <p className="muted small">
                      包含答题进度、作答记录与练习记录；不打开只同步题库。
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
                          {sync.imported.summary.progressUpdated +
                            sync.imported.summary.historyAdded +
                            (sync.imported.summary.recordsAdded ?? 0)}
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
            {onBack && (
              <button className="btn btn-ghost btn-sm" onClick={onBack}>
                返回
              </button>
            )}
          </div>
        </section>
      )}

      {sync.enabled && statusText && (
        <div className="sync-status-bar" role="status" aria-live="polite">
          <Loader2 size={16} className="sync-spin" />
          <span>{statusText}</span>
        </div>
      )}

      <Modal open={qrOpen} title="我的二维码" onClose={() => setQrOpen(false)}>
        <div className="sync-qr-wrap">
          <QrCode text={sync.qrText} size={264} />
          <p className="muted small">
            用另一台应用（或新版 Chrome 网页）扫这个码，扫到即配对；二维码只含本机 IP 与一次性配对令牌。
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
