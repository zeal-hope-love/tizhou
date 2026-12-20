import type { Bank, QType, Question } from '../types'

export const uid = (): string =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const TYPE_LABEL: Record<QType, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  fill: '填空题',
  short: '简答题',
}

export function normalizeChoice(raw: string): string {
  const letters = raw.toUpperCase().match(/[A-H]/g)
  if (!letters) return ''
  return Array.from(new Set(letters)).sort().join('')
}

export function normalizeJudge(raw: string): string {
  const t = raw.trim().toLowerCase()
  if (['对', '正确', '√', '是', 't', 'true', 'yes', 'y', '1'].includes(t)) return '对'
  if (['错', '错误', '×', 'x', '否', 'f', 'false', 'no', 'n', '0'].includes(t)) return '错'
  return ''
}

export function sanitizeAnswer(raw: string, type: QType): string {
  const ans = raw.trim()
  if (!ans) return ''
  if (type === 'single' || type === 'multiple') return normalizeChoice(ans)
  if (type === 'judge') return normalizeJudge(ans) || ans
  return ans
}

export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s\u3000,.，。;；:：!！?？"'“”‘’、()（）[\]【】<>《》\-—_/\\]/g, '')
}

export function isObjective(type: QType): boolean {
  return type === 'single' || type === 'multiple' || type === 'judge'
}

export function gradeAnswer(
  q: Pick<Question, 'type' | 'answer'>,
  userAnswer: string,
): boolean {
  if (!q.answer) return false
  if (q.type === 'single' || q.type === 'multiple') {
    return normalizeChoice(userAnswer) === normalizeChoice(q.answer)
  }
  if (q.type === 'judge') {
    return normalizeJudge(userAnswer) === normalizeJudge(q.answer)
  }
  const a = normalizeText(userAnswer)
  const b = normalizeText(q.answer)
  if (!a || !b) return false
  return a === b || (b.length >= 2 && a.includes(b)) || (a.length >= 2 && b.includes(a))
}

export function shuffle<T>(arr: T[]): T[] {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function formatDate(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`
}

export function formatShortDateTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`
}

export function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

export function applyResultsToBank(
  bank: Bank,
  results: { id: string; correct: boolean }[],
): Bank {
  if (!results.length) return bank
  const map = new Map(results.map((r) => [r.id, r.correct]))
  return {
    ...bank,
    updatedAt: Date.now(),
    questions: bank.questions.map((q) => {
      const correct = map.get(q.id)
      if (correct === undefined) return q
      return {
        ...q,
        seenCount: q.seenCount + 1,
        correctCount: q.correctCount + (correct ? 1 : 0),
        wrong: correct ? false : true,
      }
    }),
  }
}

export function accuracyOf(questions: Question[]): number {
  const seen = questions.reduce((sum, q) => sum + q.seenCount, 0)
  const correct = questions.reduce((sum, q) => sum + q.correctCount, 0)
  return seen ? Math.round((correct / seen) * 100) : 0
}

export function answerDisplay(q: Pick<Question, 'type' | 'options' | 'answer'>): string {
  if (!q.answer) return '暂无答案'
  if (q.type === 'single' || q.type === 'multiple') {
    const letters = q.answer.split('')
    const texts = letters
      .map((l) => q.options.find((o) => o.key === l))
      .filter((o): o is { key: string; text: string } => Boolean(o))
      .map((o) => `${o.key}. ${o.text}`)
    return texts.length ? `${letters.join('')}（${texts.join('；')}）` : q.answer
  }
  return q.answer
}
