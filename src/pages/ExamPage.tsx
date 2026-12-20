import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react'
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
  const [jumpDir, setJumpDir] = useState<'next' | 'prev' | null>(null)
  const [savedRecordId, setSavedRecordId] = useState<string | null>(null)
  const recordIdRef = useRef<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false)
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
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

  const goTo = (target: number) => {
    if (target === index || target < 0 || target >= queue.length) return
    setJumpDir(target > index ? 'next' : 'prev')
    setIndex(target)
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
    if (Math.abs(dx) < swipeThresholdPx(swipeDistance) || Math.abs(dx) < Math.abs(dy) * 1.4) return
    if (dx < 0) {
      if (index + 1 < queue.length) goTo(index + 1)
    } else if (index > 0) {
      goTo(index - 1)
    }
  }

  const handleTouchCancel = () => {
    touchStart.current = null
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

        <p className="footnote">填空题与简答题按文本匹配判分，可能不够精确，请重点查看解析。</p>
      </div>
    )
  }

  // ---------- 考试页 ----------
  const examTypes = Array.from(new Set(queue.map((q) => TYPE_LABEL[q.type]))).join(' / ')

  return (
    <div className="page">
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

      <div className={`exam-stage${jumpDir ? ` q-jump-${jumpDir}` : ''}`}>
          <div
            className="card question-card"
            key={current.id}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
          >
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
                onClick={() => goTo(index - 1)}
              >
                <ChevronLeft size={16} /> 上一题
              </button>
              <button
                className="btn btn-primary practice-next-btn"
                disabled={index + 1 >= queue.length}
                onClick={() => goTo(index + 1)}
              >
                下一题 <ChevronRight size={16} />
              </button>
            </div>
          </div>
      </div>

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
            onClick: () => {
              setOverviewOpen(false)
              goTo(i)
            },
          }
        })}
      />
      <PracticeInfoSheet
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        mode="exam"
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
