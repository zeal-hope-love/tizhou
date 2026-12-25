import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, ChevronsRight, Focus, SlidersHorizontal, Vibrate, X } from 'lucide-react'
import { formatClockDuration } from '../lib/study'
import { tapFeedback } from '../lib/haptics'

export type PracticeSheetMode = 'answer' | 'recite' | 'exam'

/** 弹窗里可即时修改的答题偏好，与设置页「答题偏好」一一对应 */
export interface PracticePrefs {
  instantJudge: boolean
  autoNextOnCorrect: boolean
  hapticsEnabled: boolean
  focusMode: boolean
}

interface Props {
  open: boolean
  onClose: () => void
  mode: PracticeSheetMode
  /** 当前正在刷的题库名称 */
  bankName: string
  /** 本次练习已进行的秒数 */
  seconds: number
  prefs: PracticePrefs
  onChangePrefs: (patch: Partial<PracticePrefs>) => void
}

const MODE_LABEL: Record<PracticeSheetMode, string> = {
  answer: '答题练习',
  recite: '背题模式',
  exam: '模拟考试',
}

function PrefSwitch({
  label,
  desc,
  checked,
  ariaLabel,
  onChange,
}: {
  label: ReactNode
  desc: string
  checked: boolean
  ariaLabel: string
  onChange: () => void
}) {
  return (
    <div className="study-pref">
      <div className="study-pref-text">
        <strong>{label}</strong>
        <p className="muted small">{desc}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        className={`switch${checked ? ' on' : ''}`}
        onClick={onChange}
      >
        <span className="switch-dot" />
      </button>
    </div>
  )
}

/**
 * 练习概览半屏弹窗：从底部弹出，复用答题卡的底部抽屉样式。
 * 顶部只展示本次练习时长，并可即时修改答题偏好。
 */
export function PracticeInfoSheet({
  open,
  onClose,
  mode,
  bankName,
  seconds,
  prefs,
  onChangePrefs,
}: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // 半屏弹窗打开时锁住页面滚动，避免滑动穿透到后面的内容
  useEffect(() => {
    if (!open) return
    const prevBody = document.body.style.overflow
    const prevHtml = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevBody
      document.documentElement.style.overflow = prevHtml
    }
  }, [open])

  if (!open) return null

  const isExam = mode === 'exam'
  const isRecite = mode === 'recite'
  const title = isExam ? '考试概览' : '练习概览'
  const durationLabel = isExam ? '当前考试时长' : '当前练习时长'

  // 通过 Portal 挂到 body：底部抽屉相对视口定位，不受页面入场动画的 transform 与 overflow 裁切影响
  return createPortal(
    <div
      className="answer-sheet-backdrop study-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="answer-sheet-sheet study-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="answer-sheet-grip" aria-hidden="true" />
        <div className="answer-sheet-sheet-head">
          <div>
            <h3>{title}</h3>
            <p className="muted small">{MODE_LABEL[mode]}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="study-sheet-bank" title={bankName}>
          <BookOpen size={15} aria-hidden="true" />
          <span className="study-sheet-bank-label">当前题库</span>
          <span className="study-sheet-bank-name">{bankName}</span>
        </div>

        <div className="study-sheet-stats study-sheet-stats-single">
          <div className="study-stat study-stat-time">
            <strong>{formatClockDuration(seconds)}</strong>
            <span>{durationLabel}</span>
          </div>
        </div>

        <div className="study-sheet-section">
          <div className="study-sheet-section-head">
            <h4>
              <SlidersHorizontal size={15} /> 答题设置
            </h4>
            <span className="muted small">即时生效 · 自动保存</span>
          </div>
          <div className="study-pref-list">
            {!isExam && (
              <>
                <PrefSwitch
                  label="单选 / 判断题选中即判分"
                  desc="开启后选中即显示对错与解析；关闭后需点「提交答案」。"
                  checked={prefs.instantJudge}
                  ariaLabel="单选和判断题选中即判分"
                  onChange={() => onChangePrefs({ instantJudge: !prefs.instantJudge })}
                />
                <PrefSwitch
                  label={
                    <>
                      <ChevronsRight size={15} /> 答对自动下一题
                    </>
                  }
                  desc="答对后短暂停留并自动进入下一题；答错或查看答案时仍停在本题。"
                  checked={prefs.autoNextOnCorrect}
                  ariaLabel="答对自动下一题"
                  onChange={() => onChangePrefs({ autoNextOnCorrect: !prefs.autoNextOnCorrect })}
                />
              </>
            )}

            <PrefSwitch
              label={
                <>
                  <Vibrate size={15} /> 答题震动反馈
                </>
              }
              desc="选中选项、判分时轻震一下，需要设备支持。"
              checked={prefs.hapticsEnabled}
              ariaLabel="答题震动反馈"
              onChange={() => {
                const next = !prefs.hapticsEnabled
                onChangePrefs({ hapticsEnabled: next })
                // 打开开关的瞬间立刻震一下，让用户马上知道震动反馈已生效
                if (next) tapFeedback()
              }}
            />

            <PrefSwitch
              label={
                <>
                  <Focus size={15} /> 专注模式
                </>
              }
              desc="切换为高级黑白配色，去掉彩色与装饰性渐变，弱化视觉干扰。"
              checked={prefs.focusMode}
              ariaLabel="专注模式"
              onChange={() => onChangePrefs({ focusMode: !prefs.focusMode })}
            />
          </div>
          {isRecite && (
            <p className="study-sheet-note muted small">
              判分与自动下一题作用于「答题」模式；背题模式逐题浏览答案。
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
