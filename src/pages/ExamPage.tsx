import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TransitionEvent as ReactTransitionEvent,
} from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Clock, GitBranch, X } from 'lucide-react'
import type {
  AppSettings,
  Bank,
  PracticeConfig,
  PracticeRecordDraft,
  PracticeRecordItem,
  Question,
  RecordFilter,
  SwipeDistance,
} from '../types'
import { gradeAnswer, shuffle, TYPE_LABEL } from '../lib/utils'
import { swipeThresholdPx } from '../lib/swipe'
import { useSessionSeconds, useStudyTimer } from '../lib/study'
import { TypeBadge, EmptyState } from '../components/ui'
import { Modal } from '../components/Modal'
import { QuestionOverviewSheet } from '../components/QuestionOverviewSheet'
import { PracticeInfoSheet } from '../components/PracticeInfoSheet'

interface Props {
  bank: Bank
  config: PracticeConfig
  /** 全局设置：在考试概览弹窗里读取并修改答题偏好 */
  settings: AppSettings
  /** 左右滑动切题的距离档位 */
  swipeDistance: SwipeDistance
  initial?: {
    queueIds: string[]
    index: number
    answers?: Record<string, string>
    remainingSeconds?: number
  }
  onExit: () => void
  /** 在考试概览弹窗里修改答题偏好：写入全局设置并即时生效 */
  onUpdateSettings: (patch: Partial<AppSettings>) => void
  onApplyResults: (results: { id: string; correct: boolean; userAnswer?: string }[]) => void
  /** 进入考试即创建记录，作答中持续更新；返回记录 id 用于「查看答题情况」 */
  onRecord: (draft: PracticeRecordDraft, recordId?: string) => string
  /** 打开本轮考试的答题情况页 */
  onViewRecord?: (recordId: string, filter?: RecordFilter) => void
  /** 直接把这轮错题再练一遍（新开一条答题分支记录） */
  onWrongReplay?: (recordId: string) => void
  onProgress?: (
    queueIds: string[],
    index: number,
    answers: Record<string, string>,
    remainingSeconds: number,
  ) => void
  onFinish?: () => void
}

interface ExamItem {
  q: Question
  user: string
  correct: boolean
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const SLIDE_GAP = 12
const SLIDE_DURATION = 320
const REVERT_DURATION = 260
const AXIS_LOCK = 10

type SlidingDirection = 'next' | 'prev'
type MotionKind = 'snap' | 'revert'
type PendingMotion =
  | { type: 'step'; target: number }
  | { type: 'revert'; baseHeight: number }

interface DragState {
  pointerId: number | null
  startX: number
  startY: number
  mode: 'idle' | 'pending' | 'horizontal' | 'vertical'
  baseHeight: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 越界时给手指一个逐渐变紧的阻力，而不是硬停住。 */
function rubberBand(dx: number, limit: number): number {
  if (!dx) return 0
  const sign = dx < 0 ? -1 : 1
  const x = Math.abs(dx)
  return sign * limit * (1 - 1 / (1 + (x * 0.55) / limit))
}

/** 相邻题目的静态预览卡：拖动时紧接着当前题出现，不能作答，也不显示答案。 */
function ExamPreviewCard({ question: q }: { question: Question }) {
  return (
    <div
      className="card question-card question-preview"
      aria-hidden="true"
      style={{ pointerEvents: 'none' }}
    >
      <div className="question-meta">
        <TypeBadge type={q.type} />
      </div>
      <p className="question-stem">{q.stem}</p>
      {q.type === 'single' || q.type === 'multiple' ? (
        <div className="option-stack">
          {q.options.map((o) => (
            <div key={o.key} className="option-btn">
              <span className="option-key">{o.key}</span>
              <span className="option-text">{o.text}</span>
            </div>
          ))}
        </div>
      ) : q.type === 'judge' ? (
        <div className="judge-row">
          {['对', '错'].map((v) => (
            <div key={v} className="judge-btn">
              {v}
            </div>
          ))}
        </div>
      ) : q.type === 'fill' ? (
        <input className="answer-input" placeholder="填写答案" readOnly tabIndex={-1} />
      ) : (
        <textarea className="answer-input" rows={4} placeholder="写下你的答案" readOnly tabIndex={-1} />
      )}
    </div>
  )
}

export function ExamPage(props: Props) {
  const [session, setSession] = useState(0)
  return <ExamSession key={session} {...props} onRestart={() => setSession((s) => s + 1)} />
}

function ExamSession({
  bank,
  config,
  settings,
  swipeDistance,
  initial,
  onExit,
  onUpdateSettings,
  onApplyResults,
  onRecord,
  onViewRecord,
  onWrongReplay,
  onProgress,
  onFinish,
  onRestart,
}: Props & { onRestart: () => void }) {
  useStudyTimer()
  // 本次考试已进行的时长：仅页面可见时累计
  const sessionSeconds = useSessionSeconds()

  const [queue] = useState<Question[]>(() => {
    if (initial?.queueIds.length) {
      const map = new Map(bank.questions.map((q) => [q.id, q]))
      const restored = initial.queueIds
        .map((id) => map.get(id))
        .filter((q): q is Question => Boolean(q))
      if (restored.length) return restored
    }
    return shuffle(bank.questions).slice(
      0,
      Math.max(1, Math.min(config.examCount, bank.questions.length)),
    )
  })
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({
    ...(initial?.answers ?? {}),
  }))
  const [index, setIndex] = useState(() => {
    if (!initial) return 0
    return Math.min(Math.max(0, initial.index), Math.max(0, queue.length - 1))
  })
  const [remaining, setRemaining] = useState(() => {
    if (config.examMinutes > 0 && initial?.remainingSeconds !== undefined) {
      return Math.max(0, initial.remainingSeconds)
    }
    return config.examMinutes > 0 ? config.examMinutes * 60 : 0
  })
  const [results, setResults] = useState<ExamItem[] | null>(null)
  const [jumpDir, setJumpDir] = useState<SlidingDirection | null>(null)
  const [savedRecordId, setSavedRecordId] = useState<string | null>(null)
  const recordIdRef = useRef<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false)
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  // 切题是一条可拖动的横向卡片轨道：dragX 跟手，index 在动画落位后才更新
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [transitioning, setTransitioning] = useState<MotionKind | null>(null)
  const [deckWidth, setDeckWidth] = useState(0)
  const [deckHeight, setDeckHeight] = useState<number | null>(null)
  const dragRef = useRef<DragState>({
    pointerId: null,
    startX: 0,
    startY: 0,
    mode: 'idle',
    baseHeight: 0,
  })
  const pendingRef = useRef<PendingMotion | null>(null)
  const finishTimer = useRef<number | null>(null)
  const suppressClick = useRef(false)
  const deckRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const slideStep = deckWidth + SLIDE_GAP
  const submittedRef = useRef(false)
  const onProgressRef = useRef(onProgress)
  onProgressRef.current = onProgress
  const progressSnapshot = useRef({ index, answers, remaining })
  progressSnapshot.current = { index, answers, remaining }

  const current = queue[index]
  const answeredCount = queue.filter((q) => (answers[q.id] ?? '').trim()).length
  const unanswered = queue.length - answeredCount

  const saveProgress = useCallback(() => {
    if (submittedRef.current || results || !queue.length) return
    const snap = progressSnapshot.current
    onProgressRef.current?.(
      queue.map((q) => q.id),
      snap.index,
      snap.answers,
      snap.remaining,
    )
  }, [queue, results])

  useEffect(() => {
    if (submittedRef.current || results || !queue.length) return
    const timer = setTimeout(saveProgress, 800)
    return () => clearTimeout(timer)
  }, [index, answers, saveProgress, results, queue.length])

  useEffect(() => {
    if (submittedRef.current || results || !queue.length) return
    const timer = setInterval(saveProgress, 10_000)
    return () => {
      clearInterval(timer)
      saveProgress()
    }
  }, [saveProgress, results, queue.length])

  useEffect(() => {
    const handler = () => saveProgress()
    window.addEventListener('pagehide', handler)
    return () => window.removeEventListener('pagehide', handler)
  }, [saveProgress])

  const buildExamRecordDraft = (): PracticeRecordDraft => {
    const recordItems: PracticeRecordItem[] = queue.map((q, i) => {
      const user = answers[q.id] ?? ''
      const correct = Boolean(user.trim()) && gradeAnswer(q, user)
      return {
        questionId: q.id,
        number: i + 1,
        status: correct ? 'correct' : user.trim() ? 'wrong' : 'skipped',
        userAnswer: user,
      }
    })
    const usedSeconds =
      config.examMinutes > 0 ? Math.max(0, config.examMinutes * 60 - remaining) : sessionSeconds
    const now = Date.now()
    return {
      mode: 'exam',
      startedAt: now - usedSeconds * 1000,
      finishedAt: now,
      duration: usedSeconds,
      config: { ...config, mode: 'exam' },
      items: recordItems,
    }
  }

  // 一进入考试就生成一条记录（不用等交卷）；作答过程中持续更新
  useEffect(() => {
    if (recordIdRef.current) return
    const id = onRecord(buildExamRecordDraft())
    recordIdRef.current = id
    setSavedRecordId(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const id = recordIdRef.current
    if (!id || submittedRef.current || results) return
    onRecord(buildExamRecordDraft(), id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, index, remaining])

  const doSubmit = useCallback(() => {
    if (submittedRef.current) return
    submittedRef.current = true
    const items: ExamItem[] = queue.map((q) => {
      const user = answers[q.id] ?? ''
      return { q, user, correct: q.answer ? gradeAnswer(q, user) : false }
    })
    onApplyResults(items.map((i) => ({ id: i.q.id, correct: i.correct, userAnswer: i.user })))
    const usedSeconds =
      config.examMinutes > 0 ? Math.max(0, config.examMinutes * 60 - remaining) : sessionSeconds
    const recordItems: PracticeRecordItem[] = items.map((item, i) => ({
      questionId: item.q.id,
      number: i + 1,
      status: item.correct ? 'correct' : item.user.trim() ? 'wrong' : 'skipped',
      userAnswer: item.user,
    }))
    const finishedAt = Date.now()
    const savedId = onRecord(
      {
        mode: 'exam',
        startedAt: finishedAt - usedSeconds * 1000,
        finishedAt,
        duration: usedSeconds,
        config: { ...config, mode: 'exam' },
        items: recordItems,
      },
      recordIdRef.current ?? undefined,
    )
    recordIdRef.current = savedId
    setSavedRecordId(savedId)
    setResults(items)
    setConfirmOpen(false)
    onFinish?.()
  }, [
    answers,
    config,
    onApplyResults,
    onFinish,
    onRecord,
    queue,
    remaining,
    sessionSeconds,
  ])

  useEffect(() => {
    if (!config.examMinutes || results) return
    const timer = setInterval(() => {
      setRemaining((r) => Math.max(0, r - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [config.examMinutes, results])

  useEffect(() => {
    if (config.examMinutes > 0 && !results && remaining === 0) {
      doSubmit()
    }
  }, [remaining, results, config.examMinutes, doSubmit])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [index])

  useLayoutEffect(() => {
    const el = deckRef.current
    if (!el) return
    const sync = () => setDeckWidth(el.clientWidth)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [queue.length, results])

  // 轨道高度跟着当前题的实际高度走，避免相邻题比当前题高时把下方内容顶开
  useLayoutEffect(() => {
    const card = deckRef.current?.querySelector<HTMLElement>(
      `[data-slide-index="${index}"] .question-card`,
    )
    if (!card) return
    const apply = () => {
      if (dragRef.current.mode === 'horizontal' || pendingRef.current) return
      const height = card.getBoundingClientRect().height
      setDeckHeight((prev) => (prev !== null && Math.abs(prev - height) < 0.5 ? prev : height))
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(card)
    return () => observer.disconnect()
  }, [index, queue.length, results])

  useEffect(() => {
    if (!jumpDir) return
    const timer = window.setTimeout(() => setJumpDir(null), 280)
    return () => window.clearTimeout(timer)
  }, [jumpDir])

  useEffect(() => {
    return () => {
      if (finishTimer.current !== null) window.clearTimeout(finishTimer.current)
    }
  }, [])

  if (!queue.length) {
    return (
      <div className="page">
        <div className="page-head">
          <button className="btn btn-ghost" onClick={onExit}>
            <ArrowLeft size={16} /> 返回题库
          </button>
        </div>
        <EmptyState
          icon={<Clock size={28} />}
          title="题库为空"
          desc="先导入一些题目再开始模拟考试"
          action={
            <button className="btn btn-primary" onClick={onExit}>
              返回题库
            </button>
          }
        />
      </div>
    )
  }

  const cardHeightAt = (target: number): number | null => {
    const card = deckRef.current?.querySelector<HTMLElement>(
      `[data-slide-index="${target}"] .question-card`,
    )
    return card ? card.getBoundingClientRect().height : null
  }

  const clearFinishTimer = () => {
    if (finishTimer.current !== null) {
      window.clearTimeout(finishTimer.current)
      finishTimer.current = null
    }
  }

  const finishMotion = () => {
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    clearFinishTimer()
    if (pending.type === 'step') {
      setIndex(pending.target)
      setDragX(0)
    } else {
      setDeckHeight(pending.baseHeight)
      setDragX(0)
    }
    setTransitioning(null)
  }

  const prefersReducedMotion = () => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch {
      return false
    }
  }

  const scheduleFinish = (kind: MotionKind) => {
    clearFinishTimer()
    if (prefersReducedMotion()) {
      finishTimer.current = window.setTimeout(finishMotion, 0)
      return
    }
    finishTimer.current = window.setTimeout(
      finishMotion,
      kind === 'revert' ? REVERT_DURATION + 80 : SLIDE_DURATION + 80,
    )
  }

  /** 把轨道滑到相邻的 target，落位后再切换当前题。 */
  const startStep = (target: number) => {
    if (transitioning || pendingRef.current || dragRef.current.mode === 'horizontal') return false
    if (target < 0 || target >= queue.length || target === index) return false
    if (!slideStep) return false
    const targetHeight = cardHeightAt(target)
    pendingRef.current = { type: 'step', target }
    setDragging(false)
    setTransitioning('snap')
    if (targetHeight !== null) setDeckHeight(targetHeight)
    setDragX(-(target - index) * slideStep)
    scheduleFinish('snap')
    return true
  }

  const switchQuestion = (dir: SlidingDirection) => {
    if (transitioning || pendingRef.current || dragRef.current.mode === 'horizontal') return
    if (dir === 'prev' && index === 0) return
    if (dir === 'next' && index + 1 >= queue.length) return
    startStep(index + (dir === 'next' ? 1 : -1))
  }

  const jumpTo = (target: number) => {
    setOverviewOpen(false)
    if (target === index || transitioning || pendingRef.current) return
    if (dragRef.current.mode === 'horizontal') return
    if (Math.abs(target - index) === 1) {
      startStep(target)
      return
    }
    setJumpDir(target > index ? 'next' : 'prev')
    setIndex(target)
    setDragX(0)
  }

  const resetDrag = () => {
    dragRef.current = { pointerId: null, startX: 0, startY: 0, mode: 'idle', baseHeight: 0 }
  }

  const revertDrag = (baseHeight: number) => {
    pendingRef.current = { type: 'revert', baseHeight }
    setDragging(false)
    setTransitioning('revert')
    setDeckHeight(baseHeight)
    setDragX(0)
    scheduleFinish('revert')
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (transitioning || pendingRef.current) return
    if (overviewOpen || infoOpen || confirmOpen || exitConfirmOpen) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (dragRef.current.pointerId !== null) return
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable="true"], [data-no-swipe]')) return
    // 选项、判断题按钮和卡片里的操作按钮都可以起手滑动；页面其它按钮保留点击。
    const control = target.closest('button, a, [role="button"], label')
    if (control && !control.closest('.question-deck')) return
    suppressClick.current = false
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      mode: 'pending',
      baseHeight: deckRef.current?.getBoundingClientRect().height ?? deckHeight ?? 0,
    }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag.pointerId !== e.pointerId) return
    if (drag.mode === 'idle' || drag.mode === 'vertical') return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (drag.mode === 'pending') {
      const absX = Math.abs(dx)
      const absY = Math.abs(dy)
      if (absX < AXIS_LOCK && absY < AXIS_LOCK) return
      // 先等一个明确方向：手指刚落下时的小幅抖动不算竖向滚动，仍可改判为横滑。
      if (absY > absX * 1.25) {
        drag.mode = 'vertical'
        return
      }
      if (absX < absY * 1.25) return
      drag.mode = 'horizontal'
      setDragging(true)
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // 某些 WebView 不支持 pointer capture，事件冒泡仍然能工作
      }
    }
    e.preventDefault()
    const canNext = index + 1 < queue.length
    const canPrev = index > 0
    const next =
      dx < 0 && !canNext
        ? rubberBand(dx, slideStep * 0.22)
        : dx > 0 && !canPrev
          ? rubberBand(dx, slideStep * 0.22)
          : clamp(dx, -slideStep, slideStep)
    setDragX(next)

    const targetIndex = next < 0 ? index + 1 : index - 1
    const allowed = next < 0 ? canNext : next > 0 ? canPrev : false
    const targetHeight = allowed ? cardHeightAt(targetIndex) : null
    if (targetHeight !== null) {
      const progress = clamp(Math.abs(next) / slideStep, 0, 1)
      setDeckHeight(drag.baseHeight + (targetHeight - drag.baseHeight) * progress)
    } else {
      setDeckHeight(drag.baseHeight)
    }
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag.pointerId !== e.pointerId) return
    resetDrag()
    if (drag.mode !== 'horizontal') return
    suppressClick.current = true
    window.setTimeout(() => {
      suppressClick.current = false
    }, 320)
    const dx = e.clientX - drag.startX
    const threshold = swipeThresholdPx(swipeDistance)
    const canNext = index + 1 < queue.length
    const canPrev = index > 0
    const commitNext = dx <= -threshold && canNext
    const commitPrev = dx >= threshold && canPrev
    if (commitNext || commitPrev) {
      startStep(index + (commitNext ? 1 : -1))
    } else {
      revertDrag(drag.baseHeight)
    }
  }

  const handlePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag.pointerId !== e.pointerId) return
    resetDrag()
    if (drag.mode === 'horizontal') {
      suppressClick.current = true
      window.setTimeout(() => {
        suppressClick.current = false
      }, 320)
      revertDrag(drag.baseHeight)
    }
  }

  const handleClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current) return
    suppressClick.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  const handleTrackTransitionEnd = (e: ReactTransitionEvent<HTMLDivElement>) => {
    if (e.target !== trackRef.current || e.propertyName !== 'transform') return
    finishMotion()
  }

  const renderDeck = (currentCard: ReactNode) => {
    const maxStart = Math.max(0, queue.length - 3)
    const visibleStart = Math.min(Math.max(0, index - 1), maxStart)
    const visibleCount = Math.min(3, queue.length - visibleStart)
    const slot = index - visibleStart
    const trackX = -slot * slideStep + dragX
    const deckClass = [
      'question-deck',
      dragging ? 'is-dragging' : '',
      transitioning === 'snap' ? 'is-snapping' : '',
      transitioning === 'revert' ? 'is-reverting' : '',
      jumpDir ? `q-jump-${jumpDir}` : '',
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <div
        ref={deckRef}
        className={deckClass}
        style={{ height: deckHeight ?? undefined }}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setJumpDir(null)
        }}
      >
        <div
          ref={trackRef}
          className="question-deck-track"
          style={{ gap: SLIDE_GAP, transform: `translate3d(${trackX}px, 0, 0)` }}
          onTransitionEnd={handleTrackTransitionEnd}
        >
          {Array.from({ length: visibleCount }, (_, offset) => {
            const i = visibleStart + offset
            const q = queue[i]
            return (
              <div
                key={q.id}
                className="question-slide"
                data-slide-index={i}
                data-active={i === index || undefined}
                aria-hidden={i !== index || undefined}
              >
                {i === index ? currentCard : <ExamPreviewCard question={q} />}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const examPageClass = `page practice-page${dragging ? ' is-swiping' : ''}`
  const swipeRootProps = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
    onClickCapture: handleClickCapture,
  }

  const setAnswer = (qid: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [qid]: value }))
  }

  const toggleMulti = (qid: string, key: string) => {
    const currentVal = answers[qid] ?? ''
    const letters = new Set(currentVal.split(''))
    if (letters.has(key)) letters.delete(key)
    else letters.add(key)
    setAnswer(qid, Array.from(letters).sort().join(''))
  }

  // ---------- 成绩页 ----------
  if (results) {
    const total = results.length
    const correctCount = results.filter((r) => r.correct).length
    const skippedCount = results.filter((r) => !r.user.trim()).length
    const wrongCount = Math.max(0, total - correctCount - skippedCount)
    const score = total ? Math.round((correctCount / total) * 100) : 0
    const usedSeconds =
      config.examMinutes > 0 ? config.examMinutes * 60 - remaining : sessionSeconds
    return (
      <div className="page">
        <div className="page-head">
          <button className="btn btn-ghost" onClick={onExit}>
            <ArrowLeft size={16} /> 返回题库
          </button>
          <h1>模拟考试结果</h1>
        </div>

        <div className="card exam-result-head">
          <div className="score-ring" style={{ background: `conic-gradient(var(--accent) ${score}%, var(--ring-track) 0)` }}>
            <div className="score-inner">
              <span className="score-num">{score}</span>
              <span className="score-unit">分</span>
            </div>
          </div>
          <div className="exam-result-meta">
            <p>
              答对 <strong>{correctCount}</strong> / {total} 题
            </p>
            <p className="muted">
              用时 {formatTime(usedSeconds)}
              {wrongCount ? ` · 错题 ${wrongCount} 道` : ''}
              {skippedCount ? ` · 未答 ${skippedCount} 道` : ''}
            </p>
            <div className="result-actions">
              {savedRecordId && (
                <button className="btn btn-primary" onClick={() => onViewRecord?.(savedRecordId)}>
                  查看答题情况
                </button>
              )}
              <button className="btn btn-soft" onClick={onRestart}>
                再考一次
              </button>
              <button className="btn btn-ghost" onClick={onExit}>
                返回题库
              </button>
            </div>
          </div>
        </div>

        {(wrongCount > 0 || skippedCount > 0) && savedRecordId && (
          <button
            className="card exam-wrong-card"
            onClick={() => onViewRecord?.(savedRecordId, wrongCount > 0 ? 'wrong' : 'skipped')}
          >
            <span className="exam-wrong-icon">
              <X size={18} />
            </span>
            <span className="exam-wrong-text">
              <strong>
                错题 {wrongCount} 道{skippedCount ? ` · 未答 ${skippedCount} 道` : ''}
              </strong>
              <span className="muted small">点进去逐题查看你的答案、正确答案与解析</span>
            </span>
            <ChevronRight size={18} />
          </button>
        )}

        {wrongCount > 0 && savedRecordId && onWrongReplay && (
          <button
            className="btn btn-primary exam-replay-btn"
            onClick={() => onWrongReplay(savedRecordId)}
          >
            <GitBranch size={15} /> 错题再练 {wrongCount}
          </button>
        )}

        <p className="footnote">填空题与简答题按文本匹配判分，可能不够精确，请重点查看解析。</p>
      </div>
    )
  }

  // ---------- 考试页 ----------
  const examTypes = Array.from(new Set(queue.map((q) => TYPE_LABEL[q.type]))).join(' / ')

  return (
    <div className={examPageClass} {...swipeRootProps}>
      <div className="page-head practice-head quiz-head exam-quiz-head">
        <button
          type="button"
          className="btn btn-ghost practice-exit-btn"
          onClick={() => {
            if (answeredCount > 0) setExitConfirmOpen(true)
            else onExit()
          }}
          aria-label="退出考试"
          title="退出"
        >
          <ArrowLeft size={18} />
        </button>
        <button
          type="button"
          className={`timer timer-btn${config.examMinutes > 0 && remaining <= 60 ? ' timer-warn' : ''}`}
          onClick={() => setInfoOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={infoOpen}
          aria-label="查看考试概览与答题设置"
          title="查看考试概览与答题设置"
        >
          <Clock size={15} /> {config.examMinutes > 0 ? formatTime(remaining) : '不限时'}
        </button>
        <button
          type="button"
          className="counter counter-btn"
          onClick={() => setOverviewOpen(true)}
          aria-label="打开答题卡"
        >
          {index + 1} / {queue.length}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm exam-submit-btn"
          onClick={() => setConfirmOpen(true)}
        >
          交卷
        </button>
      </div>

      {renderDeck(
        <div className="card question-card">
            <div className="question-meta">
              <TypeBadge type={current.type} />
              <span className="muted ml-auto">{examTypes}</span>
            </div>
            <p className="question-stem">{current.stem}</p>

            {current.type === 'single' || current.type === 'multiple' ? (
              <div className="option-stack">
                {current.options.map((o) => {
                  const chosen = (answers[current.id] ?? '').includes(o.key)
                  return (
                    <button
                      key={o.key}
                      className={`option-btn${chosen ? ' option-chosen' : ''}`}
                      onClick={() => {
                        if (current.type === 'single') setAnswer(current.id, o.key)
                        else toggleMulti(current.id, o.key)
                      }}
                    >
                      <span className="option-key">{o.key}</span>
                      <span className="option-text">{o.text}</span>
                    </button>
                  )
                })}
              </div>
            ) : current.type === 'judge' ? (
              <div className="judge-row">
                {['对', '错'].map((v) => (
                  <button
                    key={v}
                    className={`judge-btn${answers[current.id] === v ? ' option-chosen' : ''}`}
                    onClick={() => setAnswer(current.id, v)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            ) : current.type === 'fill' ? (
              <input
                className="answer-input"
                value={answers[current.id] ?? ''}
                onChange={(e) => setAnswer(current.id, e.target.value)}
                placeholder="填写答案"
              />
            ) : (
              <textarea
                className="answer-input"
                rows={4}
                value={answers[current.id] ?? ''}
                onChange={(e) => setAnswer(current.id, e.target.value)}
                placeholder="写下你的答案"
              />
            )}

            <div className="practice-actions">
              <button
                className="btn btn-ghost"
                disabled={index === 0}
                onClick={() => switchQuestion('prev')}
              >
                <ChevronLeft size={16} /> 上一题
              </button>
              <button
                className="btn btn-primary practice-next-btn"
                disabled={index + 1 >= queue.length}
                onClick={() => switchQuestion('next')}
              >
                下一题 <ChevronRight size={16} />
              </button>
            </div>
        </div>,
      )}

      <Modal
        open={confirmOpen}
        title="确认交卷"
        onClose={() => setConfirmOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirmOpen(false)}>
              继续答题
            </button>
            <button className="btn btn-primary" onClick={doSubmit}>
              确认交卷
            </button>
          </>
        }
      >
        <p>
          {unanswered > 0
            ? `还有 ${unanswered} 道题未作答，未作答题目将按错误计入结果。确定交卷吗？`
            : '所有题目已作答，确定交卷吗？'}
        </p>
      </Modal>

      <Modal
        open={exitConfirmOpen}
        title="退出考试"
        onClose={() => setExitConfirmOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setExitConfirmOpen(false)}>
              继续答题
            </button>
            <button className="btn btn-danger" onClick={onExit}>
              退出并保留进度
            </button>
          </>
        }
      >
        <p>考试尚未提交，退出后作答和剩余时间会保留，下次可从题库继续。确定退出吗？</p>
      </Modal>

      <QuestionOverviewSheet
        open={overviewOpen}
        onClose={() => setOverviewOpen(false)}
        title="答题卡"
        current={index + 1}
        total={queue.length}
        items={queue.map((q, i) => {
          const answered = (answers[q.id] ?? '').trim()
          return {
            label: i + 1,
            status: answered
              ? gradeAnswer(q, answers[q.id] ?? '')
                ? 'correct'
                : 'wrong'
              : 'unanswered',
            current: i === index,
            onClick: () => jumpTo(i),
          }
        })}
      />
      <PracticeInfoSheet
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        mode="exam"
        bankName={bank.name}
        seconds={sessionSeconds}
        prefs={{
          instantJudge: settings.instantJudge !== false,
          autoNextOnCorrect: settings.autoNextOnCorrect === true,
          hapticsEnabled: settings.hapticsEnabled !== false,
          focusMode: settings.focusMode === true,
        }}
        onChangePrefs={onUpdateSettings}
      />
    </div>
  )
}
