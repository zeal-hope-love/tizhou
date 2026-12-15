import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  PenLine,
  X,
} from 'lucide-react'
import type { Bank, PracticeConfig, QOption, Question } from '../types'
import { answerDisplay, gradeAnswer, isObjective, shuffle } from '../lib/utils'
import { tapFeedback } from '../lib/haptics'
import { TypeBadge, AIBadge, Progress, EmptyState } from '../components/ui'

interface Props {
  bank: Bank
  /** 单选/判断题选中后是否立即判分 */
  instantJudge: boolean
  config: PracticeConfig
  initial?: { queueIds: string[]; index: number }
  onExit: () => void
  onApplyResults: (results: { id: string; correct: boolean }[]) => void
  onProgress?: (mode: 'answer' | 'recite', queueIds: string[], index: number) => void
  onFinish?: () => void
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

function buildDisplayOptions(options: QOption[], shuffleOptions: boolean): DisplayOption[] {
  const ordered = shuffleOptions ? shuffle(options) : options
  return ordered.map((o, i) => ({
    key: String.fromCharCode(65 + i),
    text: o.text,
    originalKey: o.key,
  }))
}

export function PracticePage(props: Props) {
  const [session, setSession] = useState(0)
  return <PracticeSession key={session} {...props} onRestart={() => setSession((s) => s + 1)} />
}

function PracticeSession({
  bank,
  instantJudge,
  config,
  initial,
  onExit,
  onApplyResults,
  onProgress,
  onFinish,
  onRestart,
}: Props & { onRestart: () => void }) {
  const [queue] = useState<Question[]>(() => {
    if (initial?.queueIds.length) {
      const map = new Map(bank.questions.map((q) => [q.id, q]))
      const restored = initial.queueIds
        .map((id) => map.get(id))
        .filter((q): q is Question => Boolean(q))
      if (restored.length) return restored
    }
    return buildPool(bank, config)
  })
  const [viewMode, setViewMode] = useState<'answer' | 'recite'>(
    config.mode === 'recite' ? 'recite' : 'answer',
  )
  const recite = viewMode === 'recite'

  const optionMap = useMemo(
    () =>
      new Map(
        queue.map((q) => [
          q.id,
          buildDisplayOptions(q.options, config.shuffleOptions),
        ]),
      ),
    [queue, config.shuffleOptions],
  )

  const [index, setIndex] = useState(() => {
    if (!initial) return 0
    return Math.min(Math.max(0, initial.index), Math.max(0, queue.length - 1))
  })
  const [selected, setSelected] = useState('')
  const [multiSel, setMultiSel] = useState<string[]>([])
  const [input, setInput] = useState('')
  const [phase, setPhase] = useState<'answering' | 'selfgrade' | 'revealed'>('answering')
  const [answered, setAnswered] = useState(false)
  const [correctFlag, setCorrectFlag] = useState(false)
  const [stats, setStats] = useState({ done: 0, correct: 0 })
  const [finished, setFinished] = useState(false)
  const [hideAnswer, setHideAnswer] = useState(false)
  // 切题动画方向：留出时为 next/prev，新卡片入场同样按方向滑入
  const [slideDir, setSlideDir] = useState<'next' | 'prev' | null>(null)
  const [enterDir, setEnterDir] = useState<'next' | 'prev'>('next')
  const slideTimer = useRef<number | null>(null)

  const current = queue[index]

  useEffect(() => {
    return () => {
      if (slideTimer.current !== null) window.clearTimeout(slideTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!queue.length || finished) return
    onProgress?.(
      viewMode,
      queue.map((q) => q.id),
      index,
    )
  }, [index, viewMode, finished, queue])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [index, viewMode])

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
  const cardSlideClass = slideDir
    ? `q-slide-leave-${slideDir}`
    : `q-slide-enter-${enterDir}`
  const isCorrectOption = (opt: DisplayOption) => current.answer.includes(opt.originalKey)

  const resetInteraction = () => {
    setSelected('')
    setMultiSel([])
    setInput('')
    setPhase('answering')
    setAnswered(false)
    setCorrectFlag(false)
  }

  const switchView = (next: 'answer' | 'recite') => {
    if (next === viewMode) return
    setViewMode(next)
    if (next === 'recite') {
      setHideAnswer(false)
    } else {
      resetInteraction()
    }
  }

  const slideOut = (dir: 'next' | 'prev', after: () => void) => {
    tapFeedback()
    setSlideDir(dir)
    slideTimer.current = window.setTimeout(() => {
      slideTimer.current = null
      setSlideDir(null)
      setEnterDir(dir)
      after()
    }, 150)
  }

  const switchQuestion = (dir: 'next' | 'prev') => {
    if (slideDir || finished) return
    if (dir === 'prev' && index === 0) return
    if (dir === 'next' && index + 1 >= queue.length) return
    slideOut(dir, () => {
      setIndex(index + (dir === 'next' ? 1 : -1))
      resetInteraction()
    })
  }

  const goNext = () => {
    if (slideDir) return
    if (index + 1 >= queue.length) {
      slideOut('next', () => {
        setFinished(true)
        onFinish?.()
      })
      return
    }
    switchQuestion('next')
  }

  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select')) {
      touchStart.current = null
      return
    }
    const t = e.touches[0]
    touchStart.current = { x: t.clientX, y: t.clientY }
  }

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return
    switchQuestion(dx < 0 ? 'next' : 'prev')
  }

  const handleTouchCancel = () => {
    touchStart.current = null
  }

  const record = (correct: boolean) => {
    if (!current) return
    onApplyResults([{ id: current.id, correct }])
    setStats((s) => ({ done: s.done + 1, correct: s.correct + (correct ? 1 : 0) }))
    setAnswered(true)
    setCorrectFlag(correct)
    setPhase('revealed')
  }

  const userAnswer =
    current.type === 'multiple'
      ? multiSel.join('')
      : current.type === 'fill' || current.type === 'short'
        ? input
        : selected

  const toOriginalAnswer = (displayAnswer: string): string => {
    if (current.type !== 'single' && current.type !== 'multiple') return displayAnswer
    const letters = new Set<string>()
    displayAnswer.split('').forEach((key) => {
      const opt = currentOptions.find((o) => o.key === key)
      if (opt) letters.add(opt.originalKey)
    })
    return Array.from(letters).sort().join('')
  }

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
    tapFeedback()
    if (isObjective(current.type)) {
      record(gradeAnswer(current, toOriginalAnswer(userAnswer)))
    } else {
      setPhase('selfgrade')
      setAnswered(true)
    }
  }

  // 单选题、判断题：开启「选中即判分」时直接出答案，否则只记录选择
  const chooseSingle = (key: string) => {
    if (!current || phase !== 'answering' || answered) return
    tapFeedback()
    setSelected(key)
    if (instantJudge) record(gradeAnswer(current, toOriginalAnswer(key)))
  }

  const chooseJudge = (value: string) => {
    if (!current || phase !== 'answering' || answered) return
    tapFeedback()
    setSelected(value)
    if (instantJudge) record(gradeAnswer(current, value))
  }

  const toggleMulti = (key: string) => {
    if (phase !== 'answering') return
    tapFeedback()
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
            <span className="result-num">{recite ? queue.length : accuracy}</span>
            <span className="result-unit">{recite ? '题已浏览' : '%'}</span>
          </div>
          {!recite && (
            <p className="result-line">
              答对 {stats.correct} 题 · 共 {stats.done} 题
            </p>
          )}
          <div className="result-actions">
            <button className="btn btn-soft" onClick={onRestart}>
              再来一轮
            </button>
            <button className="btn btn-primary" onClick={onExit}>
              返回题库
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ---------- 背题模式 ----------
  if (recite) {
    const answerShown = !hideAnswer
    return (
      <div className="page practice-page">
        <div className="page-head practice-head">
          <button className="btn btn-ghost" onClick={onExit}>
            <ArrowLeft size={16} /> 退出
          </button>
          <h1>背题模式</h1>
          <div className="practice-head-actions">
            <div className="mode-switch">
              <button onClick={() => switchView('answer')}>
                <PenLine size={14} /> 答题
              </button>
              <button className="active" onClick={() => switchView('recite')}>
                <BookOpen size={14} /> 背题
              </button>
            </div>
            <span className="counter">
              {index + 1} / {queue.length}
            </span>
          </div>
        </div>
        <Progress value={((index + 1) / queue.length) * 100} />
        <div
          className={`card question-card ${cardSlideClass}`}
          key={current.id}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
        >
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
        <div className="practice-nav">
          <button
            className="btn btn-ghost"
            disabled={index === 0}
            onClick={() => switchQuestion('prev')}
          >
            <ChevronLeft size={16} /> 上一题
          </button>
          <button className="btn btn-primary" onClick={goNext}>
            {index + 1 >= queue.length ? '完成背题' : '下一题'}
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    )
  }

  // ---------- 答题模式 ----------
  return (
    <div className="page practice-page">
      <div className="page-head practice-head">
        <button className="btn btn-ghost" onClick={onExit}>
          <ArrowLeft size={16} /> 退出
        </button>
        <h1>答题练习</h1>
        <div className="practice-head-actions">
          <div className="mode-switch">
            <button className="active" onClick={() => switchView('answer')}>
              <PenLine size={14} /> 答题
            </button>
            <button onClick={() => switchView('recite')}>
              <BookOpen size={14} /> 背题
            </button>
          </div>
          <div className="practice-meta">
            <span className="counter">
              {index + 1} / {queue.length} · 正确 {stats.correct}
            </span>
            <div className="question-nav">
              <button
                disabled={index === 0}
                onClick={() => switchQuestion('prev')}
                aria-label="上一题"
              >
                <ChevronLeft size={17} />
              </button>
              <button
                disabled={index + 1 >= queue.length}
                onClick={() => switchQuestion('next')}
                aria-label="下一题"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </div>
      </div>
      <Progress value={((index + 1) / queue.length) * 100} />

      <div
        className={`card question-card ${cardSlideClass}`}
        key={current.id}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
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
                  {phase === 'revealed' && answered && isCorrectOption(o) && (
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
                if (phase === 'revealed' && answered && isRight) classes.push('option-right')
                if (phase === 'revealed' && answered && chosen && !isRight) classes.push('option-wrong')
                return (
                  <button
                    key={v}
                    className={classes.join(' ')}
                    disabled={phase !== 'answering'}
                    onClick={() => chooseJudge(v)}
                  >
                    {v}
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
            {(!instantJudge || (current.type !== 'single' && current.type !== 'judge')) && (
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
      <div className="practice-nav">
        <button
          className="btn btn-ghost"
          disabled={index === 0}
          onClick={() => switchQuestion('prev')}
        >
          <ChevronLeft size={16} /> 上一题
        </button>
        <button className="btn btn-primary" onClick={goNext}>
          {index + 1 >= queue.length ? '查看结果' : '下一题'}
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
