import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TransitionEvent as ReactTransitionEvent,
} from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GitBranch,
  PenLine,
  X,
} from 'lucide-react'
import type {
  AppSettings,
  Bank,
  PracticeConfig,
  PracticeRecordDraft,
  PracticeRecordItem,
  PracticeSessionState,
  QOption,
  Question,
  QuestionPhase,
  QuestionRun,
  RecordFilter,
  SwipeDistance,
} from '../types'
import { answerDisplay, gradeAnswer, isObjective, shuffle } from '../lib/utils'
import { tapFeedback } from '../lib/haptics'
import { swipeThresholdPx } from '../lib/swipe'
import { formatClockDuration, useSessionSeconds, useStudyTimer } from '../lib/study'
import { TypeBadge, AIBadge, Progress, EmptyState } from '../components/ui'
import { QuestionOverviewSheet } from '../components/QuestionOverviewSheet'
import { PracticeInfoSheet } from '../components/PracticeInfoSheet'

interface Props {
  bank: Bank
  /** 单选/判断题选中后是否立即判分 */
  instantJudge: boolean
  /** 答题练习中答对后是否自动进入下一题 */
  autoNextOnCorrect: boolean
  /** 左右滑动切题的距离档位 */
  swipeDistance: SwipeDistance
  /** 答题反馈震动是否开启 */
  hapticsEnabled: boolean
  /** 专注模式是否开启 */
  focusMode: boolean
  config: PracticeConfig
  initial?: {
    queueIds: string[]
    index: number
    practice?: PracticeSessionState
    /** 从记录里「继续」时带上原记录 id，续写同一条记录而不是新建一条 */
    recordId?: string
  }
  onExit: () => void
  onApplyResults: (
    results: { id: string; correct: boolean; userAnswer?: string }[],
    mode: 'answer' | 'recite',
  ) => void
  /** 进入练习即创建记录，作答中持续更新；返回记录 id 用于「查看答题情况」 */
  onRecord: (draft: PracticeRecordDraft, recordId?: string) => string
  /** 打开本轮练习的答题情况页 */
  onViewRecord?: (recordId: string, filter?: RecordFilter) => void
  /** 直接把这轮错题再练一遍（新开一条分支记录） */
  onWrongReplay?: (recordId: string) => void
  onProgress?: (
    mode: 'answer' | 'recite',
    queueIds: string[],
    index: number,
    state: PracticeSessionState,
  ) => void
  onFinish?: () => void
  /** 在练习概览弹窗里修改答题偏好：写入全局设置并即时生效 */
  onUpdateSettings: (patch: Partial<AppSettings>) => void
}

interface DisplayOption {
  key: string
  text: string
  originalKey: string
}

function buildPool(bank: Bank, config: PracticeConfig): Question[] {
  let pool = bank.questions
  if (config.scope === 'unseen') pool = pool.filter((q) => q.seenCount === 0)
  if (config.scope === 'wrong') pool = pool.filter((q) => q.wrong)
  if (config.order === 'random') pool = shuffle(pool)
  return pool
}

function buildDisplayOptions(
  options: QOption[],
  shuffleOptions: boolean,
  savedOrder?: string[],
): DisplayOption[] {
  let ordered = options
  if (savedOrder?.length) {
    // 继续练习时沿用上次的选项顺序，已选答案才能和选项一一对应
    const byKey = new Map(options.map((o) => [o.key, o]))
    const restored = savedOrder
      .map((key) => byKey.get(key))
      .filter((o): o is QOption => Boolean(o))
    const used = new Set(restored.map((o) => o.key))
    ordered = [...restored, ...options.filter((o) => !used.has(o.key))]
  } else if (shuffleOptions) {
    ordered = shuffle(options)
  }
  return ordered.map((o, i) => ({
    key: String.fromCharCode(65 + i),
    text: o.text,
    originalKey: o.key,
  }))
}

const SLIDE_GAP = 12
const SLIDE_DURATION = 320
const REVERT_DURATION = 260
const AXIS_LOCK = 10
/** 答对后停留多久再自动进入下一题（毫秒） */
const AUTO_NEXT_DELAY = 500

type SlidingDirection = 'next' | 'prev'
type MotionKind = 'snap' | 'revert'
type PendingMotion =
  | { type: 'step'; target: number }
  | { type: 'finish' }
  | { type: 'revert'; baseHeight: number }

interface DragState {
  pointerId: number | null
  startX: number
  startY: number
  mode: 'idle' | 'pending' | 'horizontal' | 'vertical'
  baseHeight: number
}

const EMPTY_RUN: QuestionRun = {
  selected: '',
  multiSel: [],
  input: '',
  phase: 'answering',
  answered: false,
  correctFlag: false,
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

function questionAnswerText(q: Question, options: DisplayOption[]): string {
  if (q.type === 'single' || q.type === 'multiple') {
    const letters = options
      .filter((o) => q.answer.includes(o.originalKey))
      .map((o) => o.key)
      .join('')
    return answerDisplay({
      type: q.type,
      options: options.map((o) => ({ key: o.key, text: o.text })),
      answer: letters || q.answer,
    })
  }
  return answerDisplay(q)
}

/** 相邻题目的静态预览卡：拖动时紧接着当前题出现，不抢当前题的操作状态。 */
function QuestionPreviewCard({
  question: q,
  options,
  recite,
  hideAnswer,
  instantJudge,
}: {
  question: Question
  options: DisplayOption[]
  recite: boolean
  hideAnswer: boolean
  instantJudge: boolean
}) {
  const answerShown = recite && !hideAnswer
  const correctText = questionAnswerText(q, options)
  const isRight = (opt: DisplayOption) => q.answer.includes(opt.originalKey)

  if (recite) {
    return (
      <div className="card question-card question-preview">
        <div className="question-meta">
          <TypeBadge type={q.type} />
          {q.aiGenerated && q.answer && <AIBadge />}
          <span className="link-btn ml-auto">
            {answerShown ? (
              <>
                <EyeOff size={14} /> 隐藏答案
              </>
            ) : (
              <>
                <Eye size={14} /> 显示答案
              </>
            )}
          </span>
        </div>
        <p className="question-stem">{q.stem}</p>
        {options.length > 0 && (
          <ul className="option-list">
            {options.map((o) => (
              <li key={o.key} className={answerShown && isRight(o) ? 'option-line right' : 'option-line'}>
                <span className="option-key">{o.key}</span>
                <span>{o.text}</span>
                {answerShown && isRight(o) && <Check size={16} />}
              </li>
            ))}
          </ul>
        )}
        {answerShown ? (
          <div className="answer-block">
            <span className="label">答案</span>
            <p>{q.answer ? correctText : '暂无答案'}</p>
            {q.explanation && (
              <div className="explanation">
                <span className="label">解析</span>
                <p>{q.explanation}</p>
              </div>
            )}
            {q.tip && (
              <div className="explanation">
                <span className="label">记忆技巧</span>
                <p>{q.tip}</p>
              </div>
            )}
            {q.aiGenerated && (
              <p className="ai-hint">本题由 AI 整理，仅供参考，请自行核对。</p>
            )}
          </div>
        ) : (
          <div className="answer-hidden">答案已隐藏，试着回忆一下</div>
        )}
      </div>
    )
  }

  const showHint =
    q.type === 'multiple' ||
    ((q.type === 'single' || q.type === 'judge') && instantJudge)
  const showSubmit = !instantJudge || (q.type !== 'single' && q.type !== 'judge')

  return (
    <div className="card question-card question-preview">
      <div className="question-meta">
        <TypeBadge type={q.type} />
        {q.aiGenerated && q.answer && <AIBadge />}
        <span className="muted ml-auto">已练 {q.seenCount} 次</span>
      </div>
      <p className="question-stem">{q.stem}</p>
      {q.type === 'single' || q.type === 'multiple' ? (
        <div className="option-stack">
          {options.map((o) => (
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
      {showHint && (
        <p className="muted small">
          {q.type === 'multiple' ? '多选题，选择全部正确选项后提交' : '选择后立即显示答案'}
        </p>
      )}
      <div className="practice-actions">
        <span className="btn btn-ghost">不会，看答案</span>
        {showSubmit && <span className="btn btn-primary">提交答案</span>}
      </div>
    </div>
  )
}

export function PracticePage(props: Props) {
  const [session, setSession] = useState(0)
  return <PracticeSession key={session} {...props} onRestart={() => setSession((s) => s + 1)} />
}

function PracticeSession({
  bank,
  instantJudge,
  autoNextOnCorrect,
  swipeDistance,
  hapticsEnabled,
  focusMode,
  config,
  initial,
  onExit,
  onApplyResults,
  onRecord,
  onViewRecord,
  onWrongReplay,
  onProgress,
  onFinish,
  onRestart,
  onUpdateSettings,
}: Props & { onRestart: () => void }) {
  useStudyTimer()
  // 本次练习已进行的时长：仅页面可见时累计；继续练习时接着上次的累计值
  const sessionSeconds = useSessionSeconds(initial?.practice?.elapsedSeconds ?? 0)

  const feedback = () => {
    if (hapticsEnabled) tapFeedback()
  }

  const [queueIds] = useState<string[]>(() => {
    if (initial?.queueIds.length) {
      const existing = new Set(bank.questions.map((q) => q.id))
      const restored = initial.queueIds.filter((id) => existing.has(id))
      if (restored.length) return restored
    }
    return buildPool(bank, config).map((q) => q.id)
  })
  // 题目对象始终从最新题库读取：作答后 seenCount 等统计立即反映到卡片上
  const queue = useMemo(() => {
    const map = new Map(bank.questions.map((q) => [q.id, q]))
    return queueIds
      .map((id) => map.get(id))
      .filter((q): q is Question => Boolean(q))
  }, [bank.questions, queueIds])
  const [viewMode, setViewMode] = useState<'answer' | 'recite'>(
    config.mode === 'recite' ? 'recite' : 'answer',
  )
  const recite = viewMode === 'recite'

  const [optionOrders] = useState<Record<string, string[]>>(() => {
    const saved = initial?.practice?.optionOrders
    const orders: Record<string, string[]> = {}
    for (const q of queue) {
      orders[q.id] = buildDisplayOptions(q.options, config.shuffleOptions, saved?.[q.id]).map(
        (o) => o.originalKey,
      )
    }
    return orders
  })
  const optionMap = useMemo(
    () =>
      new Map(
        queue.map((q) => [
          q.id,
          buildDisplayOptions(q.options, config.shuffleOptions, optionOrders[q.id]),
        ]),
      ),
    [queue, optionOrders, config.shuffleOptions],
  )

  const [index, setIndex] = useState(() => {
    if (!initial) return 0
    return Math.min(Math.max(0, initial.index), Math.max(0, queue.length - 1))
  })
  const [runs, setRuns] = useState<Record<string, QuestionRun>>(() => ({
    ...(initial?.practice?.runs ?? {}),
  }))
  const [visited, setVisited] = useState<Record<string, true>>(() => ({
    ...(initial?.practice?.visited ?? {}),
  }))
  const [stats, setStats] = useState(() => ({
    ...(initial?.practice?.stats ?? { done: 0, correct: 0 }),
  }))
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [outcomes, setOutcomes] = useState<Record<string, boolean>>(() => ({
    ...(initial?.practice?.outcomes ?? {}),
  }))
  const [finished, setFinished] = useState(false)
  /** 本轮结束后写入的练习记录 id，用于结果页的「查看答题情况」；从记录继续时沿用原 id */
  const [savedRecordId, setSavedRecordId] = useState<string | null>(initial?.recordId ?? null)
  const recordIdRef = useRef<string | null>(initial?.recordId ?? null)
  const [hideAnswer, setHideAnswer] = useState(() => initial?.practice?.hideAnswer === true)
  const [autoNextPending, setAutoNextPending] = useState(false)
  // 切题是一条可拖动的横向卡片轨道：dragX 跟手，index 在动画落位后才更新
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [transitioning, setTransitioning] = useState<MotionKind | null>(null)
  const [jumpDir, setJumpDir] = useState<SlidingDirection | null>(null)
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
  const autoNextTimer = useRef<number | null>(null)
  const suppressClick = useRef(false)
  const deckRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const slideStep = deckWidth + SLIDE_GAP
  const onProgressRef = useRef(onProgress)
  onProgressRef.current = onProgress
  const progressSnapshot = useRef({
    viewMode,
    index,
    finished,
    state: {
      runs,
      visited,
      outcomes,
      stats,
      hideAnswer,
      optionOrders,
      elapsedSeconds: sessionSeconds,
    } as PracticeSessionState,
  })
  progressSnapshot.current = {
    viewMode,
    index,
    finished,
    state: {
      runs,
      visited,
      outcomes,
      stats,
      hideAnswer,
      optionOrders,
      elapsedSeconds: sessionSeconds,
    },
  }

  const current = queue[index]

  const flushProgress = () => {
    const snap = progressSnapshot.current
    if (snap.finished || !queueIds.length) return
    onProgressRef.current?.(snap.viewMode, queueIds, snap.index, snap.state)
  }

  const exitPractice = () => {
    flushProgress()
    onExit()
  }

  const clearAutoNext = () => {
    if (autoNextTimer.current !== null) {
      window.clearTimeout(autoNextTimer.current)
      autoNextTimer.current = null
    }
    setAutoNextPending(false)
  }

  useEffect(() => {
    return () => {
      if (finishTimer.current !== null) window.clearTimeout(finishTimer.current)
      if (autoNextTimer.current !== null) window.clearTimeout(autoNextTimer.current)
    }
  }, [])

  // 换题、切换模式或结束练习时，取消尚未触发的自动下一题
  useEffect(() => {
    clearAutoNext()
  }, [index, viewMode, finished])

  useEffect(() => {
    if (overviewOpen || infoOpen) clearAutoNext()
  }, [overviewOpen, infoOpen])

  useLayoutEffect(() => {
    const el = deckRef.current
    if (!el) return
    const sync = () => setDeckWidth(el.clientWidth)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [viewMode, finished, queue.length])

  // 轨道高度跟着当前题的实际高度走，避免相邻题比当前题高时把下方按钮顶开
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
  }, [index, viewMode, queue.length, finished])

  useEffect(() => {
    if (!jumpDir) return
    const timer = window.setTimeout(() => setJumpDir(null), 280)
    return () => window.clearTimeout(timer)
  }, [jumpDir])

  // 每次作答、输入、切题或切换视图后立即保存练习现场；退出后再点“继续上次”即可完整恢复
  useEffect(() => {
    if (!queueIds.length || finished) return
    onProgressRef.current?.(viewMode, queueIds, index, {
      runs,
      visited,
      outcomes,
      stats,
      hideAnswer,
      optionOrders,
      elapsedSeconds: sessionSeconds,
    })
  }, [
    viewMode,
    queueIds,
    index,
    runs,
    visited,
    outcomes,
    stats,
    hideAnswer,
    optionOrders,
    finished,
  ])

  useEffect(() => {
    const id = queue[index]?.id
    if (!id) return
    setVisited((prev) => (prev[id] ? prev : { ...prev, [id]: true }))
  }, [index, queue])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [index, viewMode])

  // 本轮结束（看完最后一题 / 完成背题）时，把整轮作答整理成一条练习记录并持久化。
  // 用 effect 读取 finished 渲染后的最新 state，避免自动下一题时闭包里的统计慢一拍。
  const buildRecordDraft = (): PracticeRecordDraft => {
    const items: PracticeRecordItem[] = queue.map((q, i) => {
      let status: PracticeRecordItem['status'] = 'skipped'
      if (outcomes[q.id] === true) status = 'correct'
      else if (outcomes[q.id] === false) status = 'wrong'
      else if (viewMode === 'recite' ? visited[q.id] : runs[q.id]?.phase === 'revealed') {
        status = 'viewed'
      }

      const run = runs[q.id]
      let userAnswer = ''
      if (run) {
        if (q.type === 'multiple') userAnswer = originalAnswerOf(q, run.multiSel.join(''))
        else if (q.type === 'single') userAnswer = originalAnswerOf(q, run.selected)
        else if (q.type === 'judge') userAnswer = run.selected
        else userAnswer = run.input
      }
      return { questionId: q.id, number: i + 1, status, userAnswer }
    })
    const finishedAt = Date.now()
    return {
      mode: viewMode,
      startedAt: finishedAt - sessionSeconds * 1000,
      finishedAt,
      duration: sessionSeconds,
      config: { ...config, mode: viewMode },
      items,
    }
  }

  // 一进入本轮练习就生成一条记录（不用等做完）；之后作答过程中的状态变化持续更新这条记录
  useEffect(() => {
    if (recordIdRef.current || !queue.length) return
    const id = onRecord(buildRecordDraft())
    recordIdRef.current = id
    setSavedRecordId(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const id = recordIdRef.current
    if (!id) return
    onRecord(buildRecordDraft(), id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, viewMode, runs, visited, outcomes, stats, sessionSeconds, finished])

  if (!queue.length) {
    return (
      <div className="page">
        <div className="page-head">
          <button className="btn btn-ghost" onClick={onExit}>
            <ArrowLeft size={16} /> 返回题库
          </button>
        </div>
        <EmptyState
          icon={<Eye size={28} />}
          title="没有可练习的题目"
          desc={config.scope === 'wrong' ? '错题本是空的，先去做几道题吧' : '当前筛选条件下没有题目'}
          action={
            <button className="btn btn-primary" onClick={onExit}>
              返回题库
            </button>
          }
        />
      </div>
    )
  }

  const currentOptions = optionMap.get(current.id) ?? []
  const isCorrectOption = (opt: DisplayOption) => current.answer.includes(opt.originalKey)
  const currentRun = runs[current.id] ?? EMPTY_RUN
  const { selected, multiSel, input, phase, answered, correctFlag } = currentRun

  const patchCurrentRun = (patch: (run: QuestionRun) => QuestionRun) => {
    setRuns((prev) => {
      const previous = prev[current.id] ?? EMPTY_RUN
      const next = patch(previous)
      if (next === previous) return prev
      return { ...prev, [current.id]: next }
    })
  }

  const setSelected = (value: string) =>
    patchCurrentRun((run) => (run.selected === value ? run : { ...run, selected: value }))

  const setMultiSel = (value: string[] | ((prev: string[]) => string[])) =>
    patchCurrentRun((run) => {
      const next = typeof value === 'function' ? value(run.multiSel) : value
      return next === run.multiSel ? run : { ...run, multiSel: next }
    })

  const setInput = (value: string) =>
    patchCurrentRun((run) => (run.input === value ? run : { ...run, input: value }))

  const setPhase = (value: QuestionPhase) =>
    patchCurrentRun((run) => (run.phase === value ? run : { ...run, phase: value }))

  const setAnswered = (value: boolean) =>
    patchCurrentRun((run) => (run.answered === value ? run : { ...run, answered: value }))

  const setCorrectFlag = (value: boolean) =>
    patchCurrentRun((run) => (run.correctFlag === value ? run : { ...run, correctFlag: value }))

  const switchView = (next: 'answer' | 'recite') => {
    if (next === viewMode || transitioning || dragging) return
    clearAutoNext()
    setViewMode(next)
    if (next === 'recite') setHideAnswer(false)
  }

  /** 顶栏模式切换：点当前模式打开该模式的概览弹窗，点另一项就切换过去 */
  const handleModeClick = (next: 'answer' | 'recite') => {
    if (next === viewMode) setInfoOpen(true)
    else switchView(next)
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
    } else if (pending.type === 'finish') {
      setDragX(0)
      setFinished(true)
      onFinish?.()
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
    feedback()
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
    clearAutoNext()
    setOverviewOpen(false)
    if (target === index || transitioning || pendingRef.current) return
    if (dragRef.current.mode === 'horizontal') return
    if (Math.abs(target - index) === 1) {
      startStep(target)
      return
    }
    feedback()
    setJumpDir(target > index ? 'next' : 'prev')
    setIndex(target)
    setDragX(0)
  }

  const goNext = () => {
    if (transitioning || pendingRef.current || dragRef.current.mode === 'horizontal') return
    if (index + 1 >= queue.length) {
      if (!slideStep) {
        setFinished(true)
        onFinish?.()
        return
      }
      feedback()
      pendingRef.current = { type: 'finish' }
      setDragging(false)
      setTransitioning('snap')
      setDragX(-slideStep)
      scheduleFinish('snap')
      return
    }
    switchQuestion('next')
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
    clearAutoNext()
    if (transitioning || pendingRef.current || finished || overviewOpen || infoOpen) return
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
                {i === index ? (
                  currentCard
                ) : (
                  <QuestionPreviewCard
                    question={q}
                    options={optionMap.get(q.id) ?? []}
                    recite={recite}
                    hideAnswer={hideAnswer}
                    instantJudge={instantJudge}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  const practicePageClass = `page practice-page${dragging ? ' is-swiping' : ''}`
  const swipeRootProps = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
    onClickCapture: handleClickCapture,
  }

  const record = (correct: boolean, answerOverride?: string) => {
    if (!current) return
    onApplyResults(
      [
        {
          id: current.id,
          correct,
          userAnswer: answerOverride ?? toOriginalAnswer(userAnswer),
        },
      ],
      viewMode,
    )
    setStats((s) => ({ done: s.done + 1, correct: s.correct + (correct ? 1 : 0) }))
    setOutcomes((prev) => ({ ...prev, [current.id]: correct }))
    setAnswered(true)
    setCorrectFlag(correct)
    setPhase('revealed')
    if (correct && autoNextOnCorrect && viewMode === 'answer') {
      clearAutoNext()
      setAutoNextPending(true)
      autoNextTimer.current = window.setTimeout(() => {
        autoNextTimer.current = null
        setAutoNextPending(false)
        goNext()
      }, AUTO_NEXT_DELAY)
    }
  }

  const userAnswer =
    current.type === 'multiple'
      ? multiSel.join('')
      : current.type === 'fill' || current.type === 'short'
        ? input
        : selected

  /** 把展示用的选项 key（打乱编号后的 A/B/C/D）还原成题库里的原始 key */
  const originalAnswerOf = (q: Question, displayAnswer: string): string => {
    if (q.type !== 'single' && q.type !== 'multiple') return displayAnswer
    const opts = optionMap.get(q.id) ?? []
    const letters = new Set<string>()
    displayAnswer.split('').forEach((key) => {
      const opt = opts.find((o) => o.key === key)
      if (opt) letters.add(opt.originalKey)
    })
    return Array.from(letters).sort().join('')
  }

  const toOriginalAnswer = (displayAnswer: string): string =>
    originalAnswerOf(current, displayAnswer)

  const correctDisplayLetters = currentOptions
    .filter((o) => isCorrectOption(o))
    .map((o) => o.key)
    .join('')

  const correctAnswerText =
    current.type === 'single' || current.type === 'multiple'
      ? answerDisplay({
          type: current.type,
          options: currentOptions.map((o) => ({ key: o.key, text: o.text })),
          answer: correctDisplayLetters || current.answer,
        })
      : answerDisplay(current)

  const userAnswerText =
    current.type === 'single' || current.type === 'multiple'
      ? answerDisplay({
          type: current.type,
          options: currentOptions.map((o) => ({ key: o.key, text: o.text })),
          answer: userAnswer,
        })
      : userAnswer

  const canSubmit = Boolean(userAnswer.trim())

  const handleSubmit = () => {
    if (!current || !canSubmit) return
    feedback()
    if (isObjective(current.type)) {
      record(gradeAnswer(current, toOriginalAnswer(userAnswer)), toOriginalAnswer(userAnswer))
    } else {
      setPhase('selfgrade')
      setAnswered(true)
    }
  }

  // 单选题、判断题：开启「选中即判分」时直接出答案，否则只记录选择
  const chooseSingle = (key: string) => {
    if (!current || phase !== 'answering' || answered) return
    feedback()
    setSelected(key)
    if (instantJudge) record(gradeAnswer(current, toOriginalAnswer(key)), toOriginalAnswer(key))
  }

  const chooseJudge = (value: string) => {
    if (!current || phase !== 'answering' || answered) return
    feedback()
    setSelected(value)
    if (instantJudge) record(gradeAnswer(current, value), value)
  }

  const toggleMulti = (key: string) => {
    if (phase !== 'answering') return
    feedback()
    setMultiSel((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    )
  }

  const optionClass = (opt: DisplayOption): string => {
    const classes = ['option-btn']
    const chosen =
      current.type === 'multiple' ? multiSel.includes(opt.key) : selected === opt.key
    if (chosen) classes.push('option-chosen')
    if (phase === 'revealed' && answered) {
      if (isCorrectOption(opt)) classes.push('option-right')
      else if (chosen) classes.push('option-wrong')
    }
    if (phase === 'revealed' && !answered && isCorrectOption(opt)) {
      classes.push('option-right')
    }
    return classes.join(' ')
  }

  // ---------- 结算 ----------
  if (finished) {
    const accuracy = stats.done ? Math.round((stats.correct / stats.done) * 100) : 0
    const wrongCount = Math.max(0, stats.done - stats.correct)
    const viewedCount = queue.filter(
      (q) => outcomes[q.id] === undefined && runs[q.id]?.phase === 'revealed',
    ).length
    const skippedCount = Math.max(0, queue.length - stats.done - viewedCount)
    const reciteViewed = queue.filter((q) => visited[q.id]).length
    return (
      <div className="page">
        <div className="page-head">
          <button className="btn btn-ghost" onClick={onExit}>
            <ArrowLeft size={16} /> 返回题库
          </button>
          <h1>{recite ? '背题完成' : '练习结果'}</h1>
        </div>
        <div className="card result-card">
          <div className="result-score">
            <span className="result-num">{recite ? reciteViewed : accuracy}</span>
            <span className="result-unit">{recite ? `/ ${queue.length} 题已看` : '%'}</span>
          </div>
          {!recite ? (
            <p className="result-line">
              答对 {stats.correct} 题 · 答错 {wrongCount} 题
              {viewedCount ? ` · 看过答案 ${viewedCount} 题` : ''}
              {skippedCount ? ` · 未答 ${skippedCount} 题` : ''}
            </p>
          ) : (
            <p className="result-line">
              共 {queue.length} 题 · 已看 {reciteViewed} 题
            </p>
          )}
          <p className="muted small">用时 {formatClockDuration(sessionSeconds)}</p>
          <div className="result-actions">
            {savedRecordId && (
              <button className="btn btn-primary" onClick={() => onViewRecord?.(savedRecordId)}>
                查看答题情况
              </button>
            )}
            <button className="btn btn-soft" onClick={onRestart}>
              再来一轮
            </button>
            <button className="btn btn-ghost" onClick={onExit}>
              返回题库
            </button>
          </div>
          {!recite && wrongCount > 0 && savedRecordId && (
            <div className="result-wrong-actions">
              {onWrongReplay && (
                <button
                  className="btn btn-primary result-replay-btn"
                  onClick={() => onWrongReplay(savedRecordId)}
                >
                  <GitBranch size={15} /> 错题再练 {wrongCount}
                </button>
              )}
              <button
                className="link-btn result-wrong-link"
                onClick={() => onViewRecord?.(savedRecordId, 'wrong')}
              >
                直接查看错题（{wrongCount}）
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ---------- 背题模式 ----------
  if (recite) {
    const answerShown = !hideAnswer
    return (
      <div className={practicePageClass} {...swipeRootProps}>
        <div className="page-head practice-head quiz-head">
          <button
            type="button"
            className="btn btn-ghost practice-exit-btn"
            onClick={exitPractice}
            aria-label="退出背题"
            title="退出"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="mode-switch">
            <button
              type="button"
              className="active"
              onClick={() => handleModeClick('recite')}
              aria-haspopup="dialog"
              aria-expanded={infoOpen}
              aria-label="背题：查看背题概览与答题设置"
              title="查看背题概览与答题设置"
            >
              <BookOpen size={14} /> 背题
            </button>
            <button type="button" onClick={() => handleModeClick('answer')}>
              <PenLine size={14} /> 答题
            </button>
          </div>
          <button
            type="button"
            className="counter counter-btn"
            onClick={() => setOverviewOpen(true)}
            aria-label="打开答题卡"
          >
            {index + 1} / {queue.length}
          </button>
        </div>
        <Progress value={((index + 1) / queue.length) * 100} />
        {renderDeck(
          <div className="card question-card">
            <div className="question-meta">
              <TypeBadge type={current.type} />
              {current.aiGenerated && current.answer && <AIBadge />}
              <button className="link-btn ml-auto" onClick={() => setHideAnswer((v) => !v)}>
                {answerShown ? (
                  <>
                    <EyeOff size={14} /> 隐藏答案
                  </>
                ) : (
                  <>
                    <Eye size={14} /> 显示答案
                  </>
                )}
              </button>
            </div>
            <p className="question-stem">{current.stem}</p>
            {currentOptions.length > 0 && (
              <ul className="option-list">
                {currentOptions.map((o) => (
                  <li
                    key={o.key}
                    className={
                      answerShown && isCorrectOption(o) ? 'option-line right' : 'option-line'
                    }
                  >
                    <span className="option-key">{o.key}</span>
                    <span>{o.text}</span>
                    {answerShown && isCorrectOption(o) && <Check size={16} />}
                  </li>
                ))}
              </ul>
            )}
            {answerShown ? (
              <div className="answer-block">
                <span className="label">答案</span>
                <p>{current.answer ? correctAnswerText : '暂无答案'}</p>
                {current.explanation && (
                  <div className="explanation">
                    <span className="label">解析</span>
                    <p>{current.explanation}</p>
                  </div>
                )}
                {current.tip && (
                  <div className="explanation">
                    <span className="label">记忆技巧</span>
                    <p>{current.tip}</p>
                  </div>
                )}
                {current.aiGenerated && (
                  <p className="ai-hint">本题由 AI 整理，仅供参考，请自行核对。</p>
                )}
              </div>
            ) : (
              <div className="answer-hidden">答案已隐藏，试着回忆一下</div>
            )}
          </div>
        )}
        <div className="practice-nav">
          <button
            className="btn btn-ghost"
            disabled={index === 0}
            onClick={() => switchQuestion('prev')}
          >
            <ChevronLeft size={16} /> 上一题
          </button>
          <button className="btn btn-primary practice-next-btn" onClick={goNext}>
            {index + 1 >= queue.length ? '完成背题' : '下一题'}
            <ChevronRight size={16} />
          </button>
        </div>
        <QuestionOverviewSheet
          open={overviewOpen}
          onClose={() => setOverviewOpen(false)}
          title="背题概览"
          current={index + 1}
          total={queue.length}
          stats={[
            { label: '共', value: queue.length },
            { label: '已看', value: queue.filter((q) => visited[q.id]).length },
            { label: '还剩', value: queue.filter((q) => !visited[q.id]).length },
          ]}
          items={queue.map((q, i) => ({
            label: i + 1,
            status: visited[q.id] ? 'answered' : 'unanswered',
            current: i === index,
            onClick: () => jumpTo(i),
          }))}
        />
        <PracticeInfoSheet
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          mode="recite"
          bankName={bank.name}
          seconds={sessionSeconds}
          prefs={{ instantJudge, autoNextOnCorrect, hapticsEnabled, focusMode }}
          onChangePrefs={onUpdateSettings}
        />
      </div>
    )
  }

  // ---------- 答题模式 ----------
  return (
    <div className={practicePageClass} {...swipeRootProps}>
      <div className="page-head practice-head quiz-head">
        <button
          type="button"
          className="btn btn-ghost practice-exit-btn"
          onClick={exitPractice}
          aria-label="退出答题"
          title="退出"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="mode-switch">
          <button type="button" onClick={() => handleModeClick('recite')}>
            <BookOpen size={14} /> 背题
          </button>
          <button
            type="button"
            className="active"
            onClick={() => handleModeClick('answer')}
            aria-haspopup="dialog"
            aria-expanded={infoOpen}
            aria-label="答题：查看练习概览与答题设置"
            title="查看练习概览与答题设置"
          >
            <PenLine size={14} /> 答题
          </button>
        </div>
        <button
          type="button"
          className="counter counter-btn"
          onClick={() => setOverviewOpen(true)}
          aria-label="打开答题卡"
        >
          {index + 1} / {queue.length} · 正确 {stats.correct}
        </button>
      </div>
      <Progress value={((index + 1) / queue.length) * 100} />

      {renderDeck(
        <div className="card question-card">
          <div className="question-meta">
            <TypeBadge type={current.type} />
            {current.aiGenerated && current.answer && <AIBadge />}
            <span className="muted ml-auto">已练 {current.seenCount} 次</span>
          </div>
          <p className="question-stem">{current.stem}</p>

          {current.type === 'single' || current.type === 'multiple' ? (
            <>
              <div className="option-stack">
                {currentOptions.map((o) => (
                  <button
                    key={o.key}
                    className={optionClass(o)}
                    disabled={phase !== 'answering'}
                    onClick={() => {
                      if (current.type === 'single') chooseSingle(o.key)
                      else toggleMulti(o.key)
                    }}
                  >
                    <span className="option-key">{o.key}</span>
                    <span className="option-text">{o.text}</span>
                    {phase === 'revealed' && isCorrectOption(o) && (
                      <Check size={18} className="mark-right" />
                    )}
                    {phase === 'revealed' &&
                      answered &&
                      !isCorrectOption(o) &&
                      (current.type === 'multiple'
                        ? multiSel.includes(o.key)
                        : selected === o.key) && (
                        <X size={18} className="mark-wrong" />
                      )}
                  </button>
                ))}
              </div>
              {current.type === 'multiple' && phase === 'answering' && (
                <p className="muted small">多选题，选择全部正确选项后提交</p>
              )}
              {current.type === 'single' && phase === 'answering' && instantJudge && (
                <p className="muted small">选择后立即显示答案</p>
              )}
            </>
          ) : current.type === 'judge' ? (
            <>
              <div className="judge-row">
                {['对', '错'].map((v) => {
                  const chosen = selected === v
                  const isRight = current.answer === v
                  const classes = ['judge-btn']
                  if (chosen) classes.push('option-chosen')
                  if (phase === 'revealed' && isRight) classes.push('option-right')
                  if (phase === 'revealed' && answered && chosen && !isRight) classes.push('option-wrong')
                  return (
                    <button
                      key={v}
                      className={classes.join(' ')}
                      disabled={phase !== 'answering'}
                      onClick={() => chooseJudge(v)}
                    >
                      {v}
                      {phase === 'revealed' && isRight && (
                        <Check size={18} className="mark-right" />
                      )}
                      {phase === 'revealed' && answered && chosen && !isRight && (
                        <X size={18} className="mark-wrong" />
                      )}
                    </button>
                  )
                })}
              </div>
              {phase === 'answering' && instantJudge && (
                <p className="muted small">选择后立即显示答案</p>
              )}
            </>
          ) : current.type === 'fill' ? (
            <input
              className="answer-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="填写答案"
              disabled={phase !== 'answering'}
            />
          ) : (
            <textarea
              className="answer-input"
              rows={4}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="写下你的答案"
              disabled={phase !== 'answering'}
            />
          )}

          {phase === 'answering' && (
            <div className="practice-actions">
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setAnswered(false)
                  setCorrectFlag(false)
                  setPhase('revealed')
                }}
              >
                不会，看答案
              </button>
              {(!instantJudge ||
                (current.type !== 'single' && current.type !== 'judge') ||
                // 弹窗里刚打开「选中即判分」时，已选但未判分的题仍可手动提交
                (Boolean(selected) && !answered)) && (
                <button className="btn btn-primary" onClick={handleSubmit} disabled={!canSubmit}>
                  提交答案
                </button>
              )}
            </div>
          )}

          {phase === 'selfgrade' && (
            <div className="selfgrade">
              <div className="compare">
                <div>
                  <span className="label">你的答案</span>
                  <p>{userAnswerText || '（空）'}</p>
                </div>
                <div>
                  <span className="label">参考答案</span>
                  <p>{correctAnswerText}</p>
                </div>
              </div>
              <p className="muted small">填空题/简答题请自行对照参考答案判分</p>
              <div className="practice-actions">
                <button className="btn btn-danger" onClick={() => record(false)}>
                  我答错了
                </button>
                <button className="btn btn-success" onClick={() => record(true)}>
                  我答对了
                </button>
              </div>
            </div>
          )}

          {phase === 'revealed' && (
            <div className="feedback">
              {answered ? (
                <div className={`feedback-banner ${correctFlag ? 'ok' : 'err'}`}>
                  {correctFlag ? <Check size={18} /> : <X size={18} />}
                  {correctFlag ? '回答正确' : '回答错误'}
                  {autoNextPending && (
                    <span className="feedback-next">即将自动进入下一题…</span>
                  )}
                </div>
              ) : (
                <div className="feedback-banner info">已查看答案</div>
              )}
              <div className="answer-block">
                <span className="label">正确答案</span>
                <p>{correctAnswerText}</p>
                {current.explanation && (
                  <div className="explanation">
                    <span className="label">解析</span>
                    <p>{current.explanation}</p>
                  </div>
                )}
                {current.tip && (
                  <div className="explanation">
                    <span className="label">记忆技巧</span>
                    <p>{current.tip}</p>
                  </div>
                )}
                {current.aiGenerated && (
                  <p className="ai-hint">本题由 AI 整理，仅供参考，请自行核对。</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="practice-nav">
        <button
          className="btn btn-ghost"
          disabled={index === 0}
          onClick={() => switchQuestion('prev')}
        >
          <ChevronLeft size={16} /> 上一题
        </button>
        <button className="btn btn-primary practice-next-btn" onClick={goNext}>
          {index + 1 >= queue.length ? '查看结果' : '下一题'}
          <ChevronRight size={16} />
        </button>
      </div>
      <QuestionOverviewSheet
        open={overviewOpen}
        onClose={() => setOverviewOpen(false)}
        title="答题卡"
        current={index + 1}
        total={queue.length}
        accuracy={{
          value: stats.done ? Math.round((stats.correct / stats.done) * 100) : null,
          hint: stats.done ? `答对 ${stats.correct} / 已答 ${stats.done}` : '暂无作答',
        }}
        stats={[
          { label: '共', value: queue.length },
          { label: '已答', value: Object.keys(outcomes).length },
          {
            label: '答对',
            value: Object.values(outcomes).filter(Boolean).length,
            tone: 'ok',
          },
          {
            label: '答错',
            value: Object.values(outcomes).filter((v) => !v).length,
            tone: 'err',
          },
          { label: '未答', value: queue.length - Object.keys(outcomes).length },
        ]}
        items={queue.map((q, i) => ({
          label: i + 1,
          status:
            outcomes[q.id] === true
              ? 'correct'
              : outcomes[q.id] === false
                ? 'wrong'
                : 'unanswered',
          current: i === index,
          onClick: () => jumpTo(i),
        }))}
      />
      <PracticeInfoSheet
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        mode="answer"
        bankName={bank.name}
        seconds={sessionSeconds}
        prefs={{ instantJudge, autoNextOnCorrect, hapticsEnabled, focusMode }}
        onChangePrefs={onUpdateSettings}
      />
    </div>
  )
}
