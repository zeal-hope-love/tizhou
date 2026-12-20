import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpFromLine,
  ChevronsRight,
  Copy,
  DatabaseZap,
  Focus,
  ListChecks,
  Moon,
  MoveHorizontal,
  Monitor,
  Palette,
  Plug,
  RefreshCw,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
  Vibrate,
} from 'lucide-react'
import type {
  AnswerRecord,
  AppSettings,
  Bank,
  Folder,
  PracticeProgress,
  PracticeRecord,
  SwipeDistance,
  ThemeMode,
} from '../types'
import { SWIPE_DISTANCE_OPTIONS, swipeThresholdPx } from '../lib/swipe'
import { buildBackup, downloadBackup } from '../lib/backup'
import { tapFeedback } from '../lib/haptics'
import { clearAllData } from '../storage'
import {
  harmonyAgentConfigure,
  harmonyAgentResetToken,
  harmonyAgentStatus,
} from '../lib/harmonyAgent'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'

interface Props {
  settings: AppSettings
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  history: AnswerRecord[]
  records: PracticeRecord[]
  theme: ThemeMode
  resolvedTheme: 'light' | 'dark'
  onSave: (settings: AppSettings) => void
  onThemeChange: (theme: ThemeMode) => void
  onOpenSync: () => void
  onBack: () => void
}

const DEMO_QUESTIONS = [
  { title: '示例题 1 / 3', text: '在卡片上左右滑动，感受当前档位的触发距离。' },
  { title: '示例题 2 / 3', text: '滑得够远就会切换，不够远会告诉你还差多少。' },
  { title: '示例题 3 / 3', text: '换到上面的档位，再回来滑一下试试。' },
]

function SwipeDemoCard({ threshold }: { threshold: number }) {
  const [index, setIndex] = useState(0)
  const [drag, setDrag] = useState(0)
  const [hint, setHint] = useState('')
  const start = useRef<number | null>(null)

  useEffect(() => {
    setHint('')
  }, [threshold])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    start.current = e.clientX
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
    setHint('')
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return
    setDrag(e.clientX - start.current)
  }

  const finish = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current === null) return
    const dx = e.clientX - start.current
    start.current = null
    setDrag(0)
    if (Math.abs(dx) < threshold) {
      setHint(`未触发：还差 ${Math.max(1, Math.ceil(threshold - Math.abs(dx)))}px`)
      return
    }
    const delta = dx < 0 ? 1 : -1
    setIndex((i) => (i + delta + DEMO_QUESTIONS.length) % DEMO_QUESTIONS.length)
    setHint(dx < 0 ? '已触发 → 下一题' : '已触发 → 上一题')
  }

  const onPointerCancel = () => {
    start.current = null
    setDrag(0)
  }

  return (
    <div className="swipe-demo">
      <div className="swipe-demo-head">
        <span className="label">滑动示例</span>
        <span className="muted small">当前档位 {threshold}px · 左右滑动试试</span>
      </div>
      <div
        className="swipe-demo-card"
        style={{ transform: `translateX(${drag}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={onPointerCancel}
        role="group"
        aria-label="滑动示例卡片"
      >
        <span className="swipe-demo-no">{DEMO_QUESTIONS[index].title}</span>
        <p>{DEMO_QUESTIONS[index].text}</p>
      </div>
      <p className="swipe-demo-hint">{hint || '向左或向右滑一下'}</p>
    </div>
  )
}

export function SettingsPage({
  settings,
  banks,
  folders,
  progress,
  history,
  records,
  theme,
  resolvedTheme,
  onSave,
  onThemeChange,
  onOpenSync,
  onBack,
}: Props) {
  const toast = useToast()
  const [agent, setAgent] = useState<AgentStatus | null>(null)
  const [agentBusy, setAgentBusy] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportIds, setExportIds] = useState<Set<string>>(new Set())
  const [exportRecords, setExportRecords] = useState(true)

  const agentSupported = Boolean(
    window.tizhouDesktop?.agentStatus || window.tizhouHarmony?.agentStatus,
  )
  const agentIsDesktop = Boolean(window.tizhouDesktop?.agentConfigure)
  const agentEnabled = settings.agentEnabled !== false
  const agentOn = agent ? agent.enabled : agentEnabled

  useEffect(() => {
    const desktop = window.tizhouDesktop
    const harmony = window.tizhouHarmony
    let alive = true
    const apply = (status: AgentStatus) => {
      if (alive) setAgent(status)
    }
    if (desktop?.agentStatus) {
      desktop
        .agentStatus()
        .then(apply)
        .catch(() => {})
    } else if (harmony?.agentStatus) {
      harmonyAgentStatus()
        .then(apply)
        .catch(() => {})
    }
    return () => {
      alive = false
    }
  }, [])

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    toast(`${label}已复制`, 'ok')
  }

  const toggleAgent = async () => {
    const desktop = window.tizhouDesktop
    const next = !agentOn
    setAgentBusy(true)
    try {
      const status = desktop?.agentConfigure
        ? await desktop.agentConfigure({ enabled: next })
        : await harmonyAgentConfigure(next)
      setAgent(status)
      if (desktop?.agentConfigure) onSave({ ...settings, agentEnabled: next })
      if (!next) {
        toast('Agent 接口已关闭', 'info')
      } else if (status.enabled) {
        toast(`Agent 接口已开启：${status.url}`, 'ok')
      } else {
        toast(status.error || 'Agent 接口启动失败', 'err')
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'err')
    } finally {
      setAgentBusy(false)
    }
  }

  const regenerateToken = async () => {
    const desktop = window.tizhouDesktop
    try {
      const status = desktop?.agentRegenerateToken
        ? await desktop.agentRegenerateToken()
        : await harmonyAgentResetToken()
      setAgent(status)
      toast('Token 已重置，旧 Token 立即失效', 'ok')
    } catch (err) {
      toast(err instanceof Error ? err.message : '重置失败', 'err')
    }
  }

  const instantJudge = settings.instantJudge !== false
  const toggleInstantJudge = () => {
    const next = !instantJudge
    onSave({ ...settings, instantJudge: next })
  }
  const autoNextOnCorrect = settings.autoNextOnCorrect === true
  const toggleAutoNextOnCorrect = () =>
    onSave({ ...settings, autoNextOnCorrect: !autoNextOnCorrect })
  const hapticsEnabled = settings.hapticsEnabled !== false
  const toggleHaptics = () => {
    const next = !hapticsEnabled
    onSave({ ...settings, hapticsEnabled: next })
    // 打开开关的瞬间立刻震一下，让用户马上知道震动反馈已生效
    if (next) tapFeedback()
  }
  const focusMode = settings.focusMode === true
  const toggleFocusMode = () => onSave({ ...settings, focusMode: !focusMode })
  const swipeDistance = settings.swipeDistance
  const selectSwipeDistance = (next: SwipeDistance) => onSave({ ...settings, swipeDistance: next })

  const handleClear = () => {
    clearAllData()
    location.reload()
  }

  const openExport = () => {
    setExportIds(new Set(banks.map((b) => b.id)))
    setExportRecords(true)
    setExportOpen(true)
  }

  const toggleExportId = (id: string) => {
    setExportIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const confirmExport = () => {
    const ids = Array.from(exportIds)
    if (!ids.length) {
      toast('请至少选择一个题库', 'err')
      return
    }
    const backup = buildBackup(
      banks,
      folders,
      progress,
      history,
      {
        bankIds: ids,
        includeProgress: exportRecords,
        includeHistory: exportRecords,
      },
      records,
    )
    downloadBackup(backup)
    setExportOpen(false)
    toast(`已导出 ${ids.length} 个题库`, 'ok')
  }

  const agentPrompt =
    agent?.enabled && agent.url && agent.token
      ? `你是 AI Agent。请通过题舟接口帮我管理题库：接口地址 ${agent.url}，请求头 Authorization: Bearer ${agent.token}。先 GET ${agent.url}/ping 确认连通，再 GET ${agent.url}/help 查看全部功能和用法。`
      : ''

  return (
    <div className="page">
      <div className="page-head">
        <button className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> 返回
        </button>
        <h1>设置</h1>
      </div>

      <div className="settings-wrap">
        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <Palette size={18} /> 外观
            </h2>
            <p className="muted small">跟随系统外观，或手动选择浅色 / 深色，设置会保存在本机。</p>
          </div>
          <div className="theme-options theme-options-3">
            <button
              className={`theme-option${theme === 'system' ? ' active' : ''}`}
              onClick={() => onThemeChange('system')}
            >
              <Monitor size={18} />
              <span>跟随系统</span>
            </button>
            <button
              className={`theme-option${theme === 'light' ? ' active' : ''}`}
              onClick={() => onThemeChange('light')}
            >
              <Sun size={18} />
              <span>浅色主题</span>
            </button>
            <button
              className={`theme-option${theme === 'dark' ? ' active' : ''}`}
              onClick={() => onThemeChange('dark')}
            >
              <Moon size={18} />
              <span>深色主题</span>
            </button>
          </div>
          {theme === 'system' && (
            <p className="muted small">
              已跟随系统，当前系统为{resolvedTheme === 'dark' ? '深色' : '浅色'}。
            </p>
          )}

          <div className="pref-row focus-setting">
            <div className="pref-text">
              <strong>
                <Focus size={16} /> 专注模式
              </strong>
              <p className="muted small">
                切换为高级黑白配色，去掉彩色与装饰性渐变，弱化视觉干扰，把注意力放回题目本身。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={focusMode}
              aria-label="专注模式"
              className={`switch${focusMode ? ' on' : ''}`}
              onClick={toggleFocusMode}
            >
              <span className="switch-dot" />
            </button>
          </div>
        </section>

        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <ListChecks size={18} /> 答题偏好
            </h2>
            <p className="muted small">控制答题练习的判分节奏，设置保存在本机。</p>
          </div>
          <div className="pref-row">
            <div className="pref-text">
              <strong>单选 / 判断题选中即判分</strong>
              <p className="muted small">
                开启后，选中选项立即显示对错与解析；关闭后需点「提交答案」。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={instantJudge}
              aria-label="单选和判断题选中即判分"
              className={`switch${instantJudge ? ' on' : ''}`}
              onClick={toggleInstantJudge}
            >
              <span className="switch-dot" />
            </button>
          </div>

          <div className="pref-row">
            <div className="pref-text">
              <strong><ChevronsRight size={16} /> 答对自动下一题</strong>
              <p className="muted small">
                答题练习中答对后短暂停留，随后自动进入下一题；答错或查看答案时仍停在本题。默认关闭。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoNextOnCorrect}
              aria-label="答对自动下一题"
              className={`switch${autoNextOnCorrect ? ' on' : ''}`}
              onClick={toggleAutoNextOnCorrect}
            >
              <span className="switch-dot" />
            </button>
          </div>

          <div className="pref-row">
            <div className="pref-text">
              <strong><Vibrate size={16} /> 答题震动反馈</strong>
              <p className="muted small">选中选项、判分时轻震一下，需要设备支持，默认开启。</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hapticsEnabled}
              aria-label="答题震动反馈"
              className={`switch${hapticsEnabled ? ' on' : ''}`}
              onClick={toggleHaptics}
            >
              <span className="switch-dot" />
            </button>
          </div>

          <div className="swipe-setting">
            <div className="pref-text">
              <strong><MoveHorizontal size={16} /> 左右滑动切题</strong>
              <p className="muted small">在题目卡片上左右滑动可切换上一题 / 下一题，距离越短越灵敏。</p>
            </div>
            <div className="swipe-levels" role="radiogroup" aria-label="左右滑动切题距离">
              {SWIPE_DISTANCE_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={swipeDistance === option.key}
                  className={`swipe-level${swipeDistance === option.key ? ' active' : ''}`}
                  onClick={() => selectSwipeDistance(option.key)}
                >
                  <strong>{option.label}</strong>
                  <span>{option.description}</span>
                </button>
              ))}
            </div>
            <SwipeDemoCard threshold={swipeThresholdPx(swipeDistance)} />
          </div>
        </section>

        {agentSupported && (
          <section className="card settings-card">
            <div className="settings-head">
              <h2>
                <Plug size={18} /> Agent 接口
              </h2>
              <p className="muted small">
                {agentIsDesktop
                  ? '开启后，你自己的 AI Agent 可以通过本地 HTTP 接口直接读写题库：检查答案、补解析、写记忆技巧，也可以整库导入；还能查看当前正在做的题、答题记录和答题统计。'
                  : '开启后，同一 Wi-Fi 下的电脑可以让 AI Agent 通过局域网接口直接读写题库：检查答案、补解析、写记忆技巧，也可以整库导入；还能查看当前正在做的题、答题记录和答题统计。'}
              </p>
            </div>

            <div className="pref-row">
              <div className="pref-text">
                <strong>{agentIsDesktop ? '启用本地接口' : '启用局域网接口'}</strong>
                <p className="muted small">
                  {agentIsDesktop
                    ? '只监听 127.0.0.1，不经过网络；每次调用都需要引导语里的 Token。'
                    : '只监听局域网，不经过云端；每次调用都需要引导语里的 Token。'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={agentOn}
                aria-label="启用本地 Agent 接口"
                className={`switch${agentOn ? ' on' : ''}`}
                onClick={() => void toggleAgent()}
                disabled={agentBusy || agent === null}
              >
                <span className="switch-dot" />
              </button>
            </div>

            {agent?.enabled ? (
              <>
                <div className="agent-prompt">
                  <div className="agent-prompt-head">
                    <strong>复制给 AI 的引导语（已含地址和 Token）</strong>
                    <span className="muted small">
                      点右下角「复制给 AI 的话」，整段粘贴给 Claude Code、Codex、Cursor 等 AI；它会先连上接口，再自己查询可用功能。
                    </span>
                  </div>
                  {agentPrompt ? (
                    <>
                      <textarea
                        readOnly
                        rows={3}
                        value={agentPrompt}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label="给 AI 的引导语"
                      />
                      <div className="settings-actions">
                        <button
                          className="btn btn-primary"
                          onClick={() => void copyText(agentPrompt, '给 AI 的引导语')}
                        >
                          <Copy size={16} /> 复制给 AI 的话
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="alert alert-info">
                      暂时没有获取到局域网地址，还没有生成引导语。连接 Wi-Fi 后这里会自动出现可复制的按钮。
                    </div>
                  )}
                </div>

                <div className="settings-actions">
                  <button className="btn btn-ghost" onClick={() => void regenerateToken()}>
                    <RefreshCw size={16} /> 重置 Token
                  </button>
                </div>
              </>
            ) : (
              <div className="alert alert-info">
                {agent === null
                  ? '正在读取接口状态…'
                  : agent.error || '接口未启动，开启开关后 Agent 才能直接写入题库。'}
              </div>
            )}

            <ul className="notice-list">
              <li>
                <ShieldCheck size={15} />
                Token 保存在本机，等同于题库写权限，不要发给别人；重置后旧 Token 立即失效。
              </li>
              <li>
                <Server size={15} />
                {agentIsDesktop
                  ? '网页版没有本地接口，可在「导入」页直接拖入 Agent 导出的 JSON。'
                  : '接口只在同一 Wi-Fi 下可访问；电脑或 Agent 换网络后地址可能变化，请以这里显示的为准。'}
              </li>
              <li>
                <ListChecks size={15} />
                引导语里已经包含接口地址和 Token，复制后直接发给 AI 即可；重置 Token 后需要重新复制。
              </li>
            </ul>
          </section>
        )}

        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <DatabaseZap size={18} /> 数据备份与同步
            </h2>
            <p className="muted small">
              同一 Wi-Fi 下优先用局域网直连同步；备份从这里导出，恢复时到「导入」页拖入 JSON。
            </p>
          </div>

          <div className="settings-actions">
            <button className="btn btn-primary" onClick={onOpenSync}>
              <ArrowRightLeft size={16} /> 局域网设备同步
            </button>
            <button className="btn btn-ghost" onClick={openExport}>
              <ArrowUpFromLine size={16} /> 导出备份
            </button>
          </div>

          <ul className="notice-list">
            <li>
              <ArrowRightLeft size={15} />
              打开「设备同步」开关后会自动广播本机并搜索附近设备，点击设备配对即可选择性导入对方题库。
            </li>
            <li>
              <ShieldCheck size={15} />
              导出时可勾选需要备份的题库，可选择是否带上答题记录与练习记录；备份不包含 Token。
            </li>
            <li>
              <DatabaseZap size={15} />
              恢复备份请到「导入」页拖入 JSON，按 ID 与更新时间合并，不删除本机独有题目。
            </li>
          </ul>
        </section>

        <section className="card settings-card danger-zone">
          <div className="settings-head">
            <h2>
              <Trash2 size={18} /> 数据管理
            </h2>
            <p className="muted small">
              题库、练习记录和本机设置都保存在本机浏览器中。清除后无法恢复。
            </p>
          </div>
          <button className="btn btn-danger" onClick={() => setClearOpen(true)}>
            清空所有本地数据
          </button>
        </section>
      </div>

      <Modal
        open={clearOpen}
        title="清空所有本地数据"
        onClose={() => setClearOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setClearOpen(false)}>
              取消
            </button>
            <button className="btn btn-danger" onClick={handleClear}>
              确认清空
            </button>
          </>
        }
      >
        <p>所有题库、题目、练习记录和本机设置都会从本机删除，操作不可恢复。</p>
      </Modal>

      <Modal
        open={exportOpen}
        title="导出备份"
        onClose={() => setExportOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setExportOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={confirmExport}
              disabled={!exportIds.size}
            >
              导出所选题库
            </button>
          </>
        }
      >
        <p>取消勾选的题库不会写入备份文件。</p>
        <div className="pick-toolbar">
          <span className="muted small">
            已选 {exportIds.size} / {banks.length} 个题库
          </span>
          <div className="pick-bulk">
            <button onClick={() => setExportIds(new Set(banks.map((b) => b.id)))}>
              全选
            </button>
            <button onClick={() => setExportIds(new Set())}>全不选</button>
          </div>
        </div>
        <ul className="pick-list">
          {banks.map((bank) => {
            const folder = bank.folderId
              ? folders.find((f) => f.id === bank.folderId)
              : undefined
            return (
              <li key={bank.id}>
                <label className="pick-item">
                  <input
                    type="checkbox"
                    checked={exportIds.has(bank.id)}
                    onChange={() => toggleExportId(bank.id)}
                  />
                  <span className="pick-name">{bank.name}</span>
                  <span className="pick-meta">
                    {folder ? `${folder.name} · ` : ''}
                    {bank.questions.length} 题
                  </span>
                </label>
              </li>
            )
          })}
        </ul>

        <div className="pick-toggles">
          <div className="pref-row">
            <div className="pref-text">
              <strong>答题记录与练习记录</strong>
              <p className="muted small">
                各题库的答题记录（当前进度、逐次作答与每轮练习记录，可选），不打开只导出题库和题目
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={exportRecords}
              aria-label="导出答题记录"
              className={`switch${exportRecords ? ' on' : ''}`}
              onClick={() => setExportRecords((v) => !v)}
            >
              <span className="switch-dot" />
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
