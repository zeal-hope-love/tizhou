import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ArrowUpFromLine,
  ChevronsRight,
  DatabaseZap,
  Focus,
  ListChecks,
  Moon,
  MoveHorizontal,
  Monitor,
  Palette,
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
import { folderPathName } from '../lib/folders'
import { tapFeedback } from '../lib/haptics'
import { clearAllData } from '../storage'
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
  onBack: () => void
}

const DEMO_QUESTIONS = [
  { title: '示例题 1 / 3', text: '左右滑动卡片，试试当前档位。' },
  { title: '示例题 2 / 3', text: '滑得够远就切换，不够会提示还差多少。' },
  { title: '示例题 3 / 3', text: '换个档位，再滑一次试试。' },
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
        <span className="muted small">当前档位 {threshold}px</span>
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
      <p className="swipe-demo-hint">{hint || '左右滑动试试'}</p>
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
  onBack,
}: Props) {
  const toast = useToast()
  const [clearOpen, setClearOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportIds, setExportIds] = useState<Set<string>>(new Set())
  const [exportRecords, setExportRecords] = useState(true)

  const instantJudge = settings.instantJudge !== false
  const toggleInstantJudge = () => {
    const next = !instantJudge
    onSave({ ...settings, instantJudge: next })
  }
  const autoNextOnCorrect = settings.autoNextOnCorrect !== false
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
            <p className="muted small">跟随系统，或手动选择浅色 / 深色。</p>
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
              当前系统：{resolvedTheme === 'dark' ? '深色' : '浅色'}。
            </p>
          )}

          <div className="pref-row focus-setting">
            <div className="pref-text">
              <strong>
                <Focus size={16} /> 专注模式
              </strong>
              <p className="muted small">
                切换为黑白配色，去掉彩色和渐变，减少干扰。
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
            <p className="muted small">调整答题时的判分与切题方式。</p>
          </div>
          <div className="pref-row">
            <div className="pref-text">
              <strong>单选 / 判断题选中即判分</strong>
              <p className="muted small">
                开启后，选中选项立即判分并显示解析；关闭后需点「提交答案」。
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
                答对后自动进入下一题；答错或查看答案时仍停在本题。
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
              <p className="muted small">选中选项、判分时轻震，需设备支持。</p>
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
              <p className="muted small">题目卡片左右滑动切题，距离越短越灵敏。</p>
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


        <section className="card settings-card">
          <div className="settings-head">
            <h2>
              <DatabaseZap size={18} /> 数据备份
            </h2>
            <p className="muted small">
              导出备份；恢复请到「导入」页拖入 JSON。
            </p>
          </div>

          <div className="settings-actions">
            <button className="btn btn-primary" onClick={openExport}>
              <ArrowUpFromLine size={16} /> 导出备份
            </button>
          </div>

          <ul className="notice-list">
            <li>
              <ShieldCheck size={15} />
              可勾选题库，并选择是否带上答题与练习记录；不包含 Token。
            </li>
            <li>
              <DatabaseZap size={15} />
              恢复：在「导入」页拖入 JSON，按 ID 与更新时间合并，不删除本机独有题目。
            </li>
          </ul>
        </section>

        <section className="card settings-card danger-zone">
          <div className="settings-head">
            <h2>
              <Trash2 size={18} /> 数据管理
            </h2>
            <p className="muted small">
              题库、练习记录和设置都保存在本机，清除后无法恢复。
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
        <p>将删除全部题库、题目、练习记录和本机设置，不可恢复。</p>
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
        <p>未勾选的题库不会写入备份。</p>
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
            const folderName = folderPathName(folders, bank.folderId)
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
                    {folderName ? `${folderName} · ` : ''}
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
                包含当前进度、逐次作答和练习记录；关闭后只导出题库和题目。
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
