import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ChevronsRight, MoveHorizontal, SlidersHorizontal, Vibrate, X } from 'lucide-react'
import type { SwipeDistance } from '../types'
import { SWIPE_DISTANCE_OPTIONS } from '../lib/swipe'
import { formatClockDuration } from '../lib/study'

export type PracticeSheetMode = 'answer' | 'recite' | 'exam'

/** 弹窗里可即时修改的答题偏好，与设置页「答题偏好」一一对应 */
export interface PracticePrefs {
  instantJudge: boolean
  autoNextOnCorrect: boolean
  hapticsEnabled: boolean
  swipeDistance: SwipeDistance
}

interface Props {
  open: boolean
  onClose: () => void
  mode: PracticeSheetMode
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

/**
 * 练习概览半屏弹窗：从底部弹出，复用答题卡的底部抽屉样式。
 * 顶部只展示本次练习时长，并可即时修改答题偏好。
 */
export function PracticeInfoSheet({
  open,
  onClose,
  mode,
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

  if (!open) return null

  const isExam = mode === 'exam'
  const isRecite = mode === 'recite'
  const title = isExam ? '考试概览' : '练习概览'
  const durationLabel = isExam ? '当前考试时长' : '当前练习时长'
  const activeSwipe =
    SWIPE_DISTANCE_OPTIONS.find((option) => option.key === prefs.swipeDistance) ??
    SWIPE_DISTANCE_OPTIONS[0]

  // 通过 Portal 挂到 body：底部抽屉相对视口定位，不受页面入场动画的 transform 与 overflow 裁切影响
  return createPortal(
    <div
      className="answer-sheet-backdrop study-sheet-backdrop"
      onMouseDown={(e) => {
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
                <div className="study-pref">
                  <div className="study-pref-text">
                    <strong>单选 / 判断题选中即判分</strong>
                    <p className="muted small">
                      开启后选中即显示对错与解析；关闭后需点「提交答案」。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.instantJudge}
                    aria-label="单选和判断题选中即判分"
                    className={`switch${prefs.instantJudge ? ' on' : ''}`}
                    onClick={() => onChangePrefs({ instantJudge: !prefs.instantJudge })}
                  >
                    <span className="switch-dot" />
                  </button>
                </div>

                <div className="study-pref">
                  <div className="study-pref-text">
                    <strong>
                      <ChevronsRight size={15} /> 答对自动下一题
                    </strong>
                    <p className="muted small">
                      答对后短暂停留并自动进入下一题；答错或查看答案时仍停在本题。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.autoNextOnCorrect}
                    aria-label="答对自动下一题"
                    className={`switch${prefs.autoNextOnCorrect ? ' on' : ''}`}
                    onClick={() =>
                      onChangePrefs({ autoNextOnCorrect: !prefs.autoNextOnCorrect })
                    }
                  >
                    <span className="switch-dot" />
                  </button>
                </div>

                <div className="study-pref">
                  <div className="study-pref-text">
                    <strong>
                      <Vibrate size={15} /> 答题震动反馈
                    </strong>
                    <p className="muted small">选中选项、判分时轻震一下，需要设备支持。</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.hapticsEnabled}
                    aria-label="答题震动反馈"
                    className={`switch${prefs.hapticsEnabled ? ' on' : ''}`}
                    onClick={() => onChangePrefs({ hapticsEnabled: !prefs.hapticsEnabled })}
                  >
                    <span className="switch-dot" />
                  </button>
                </div>
              </>
            )}

            <div className="study-pref study-pref-swipe">
              <div className="study-pref-text">
                <strong>
                  <MoveHorizontal size={15} /> 左右滑动切题
                </strong>
                <p className="muted small">
                  在题目卡片上左右滑动切换上一题 / 下一题，距离越短越灵敏。
                </p>
              </div>
              <div className="study-swipe-options" role="radiogroup" aria-label="左右滑动切题距离">
                {SWIPE_DISTANCE_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={prefs.swipeDistance === option.key}
                    className={`study-swipe-option${prefs.swipeDistance === option.key ? ' active' : ''}`}
                    title={option.description}
                    onClick={() => onChangePrefs({ swipeDistance: option.key })}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="muted small study-swipe-hint">
                当前：{activeSwipe.label}档 · {activeSwipe.description}
              </p>
            </div>
          </div>
          {isRecite && (
            <p className="study-sheet-note muted small">
              判分、自动下一题与震动反馈作用于「答题」模式；背题模式使用滑动切题档位。
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
