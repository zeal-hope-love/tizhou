import type { QOption, QType, QuestionDraft } from '../../types'
import { sanitizeAnswer } from '../utils'

const QUESTION_START =
  /^\s*(?:第\s*\d{1,3}\s*题[.、．:：]?|\d{1,3}\s*[.、．)）:：]|[（(]\s*\d{1,3}\s*[)）])\s*/
const SECTION_START = /^\s*[一二三四五六七八九十]{1,3}\s*[、.．]/
const ANSWER_LINE = /^(?:参考|正确)?答案\s*[:：]?\s*(.*)$/
const EXPLAIN_LINE = /^(?:答案)?解析\s*[:：]?\s*(.*)$/

export function mapTypeLabel(raw: string): QType | '' {
  const s = raw.trim()
  if (!s) return ''
  if (s.includes('多选') || s.includes('多项')) return 'multiple'
  if (s.includes('单选') || s.includes('单项')) return 'single'
  if (s.includes('判断')) return 'judge'
  if (s.includes('填空')) return 'fill'
  if (/简答|问答|论述|名词解释|计算|分析|案例/.test(s)) return 'short'
  return ''
}

export function splitOptions(text: string): { stem: string; options: QOption[] } {
  const re = /(?:^|[\s（(])([A-H])\s*[.、．)）]\s*/g
  const matches = Array.from(text.matchAll(re))
  if (matches.length < 2) return { stem: text, options: [] }
  const options: QOption[] = []
  const firstKeyIdx = matches[0].index! + matches[0][0].search(/[A-H]/)
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i]
    const key = m[1]
    const contentStart = m.index! + m[0].length
    const next = matches[i + 1]
    const nextKeyIdx = next
      ? next.index! + next[0].search(/[A-H]/)
      : text.length
    const content = text
      .slice(contentStart, nextKeyIdx)
      .trim()
      .replace(/\s+/g, ' ')
    if (content) options.push({ key, text: content })
  }
  if (options.length < 2) return { stem: text, options: [] }
  return { stem: text.slice(0, firstKeyIdx).trim(), options }
}

export function inferType(stem: string, options: QOption[], answer: string): QType {
  const ans = answer.trim()
  if (options.length >= 2) {
    const letters = ans.toUpperCase().match(/[A-H]/g)
    if (letters && new Set(letters).size > 1) return 'multiple'
    return 'single'
  }
  // 答案看起来是判断词时优先按判断题处理，容忍括号、标点和「正确的」这类写法
  const bare = ans
    .replace(/^[（(【\[]\s*/, '')
    .replace(/\s*[）)】\]]$/, '')
    .replace(/[。.，,；;！!？?\s]+$/, '')
  const judgeAnswer = /^(?:正确|错误|对|错|√|×|✓|✗|是|否|T|F|true|false|yes|no|y|n)(?:的|了)?$/i
  if (bare.length <= 4 && judgeAnswer.test(bare)) return 'judge'
  // 题干明确是判断题（含「判断」「是否正确」等提示），答案缺失或很短时也按判断题处理
  if (/判断|是否正确|对错/.test(stem) && bare.length <= 4) return 'judge'
  if (/_{2,}|（\s*）|\(\s*\)/.test(stem)) return 'fill'
  if (ans && ans.length <= 16) return 'fill'
  return 'short'
}

function parseBlock(lines: string[]): QuestionDraft {
  let answer = ''
  let explanation = ''
  const stemLines: string[] = []
  let mode: 'stem' | 'explanation' = 'stem'
  let expectAnswerNext = false

  for (const line of lines) {
    if (!line) continue
    if (expectAnswerNext) {
      answer = line.trim()
      expectAnswerNext = false
      continue
    }
    const clean = line.replace(/^[【\[]\s*/, '').replace(/\s*[】\]]\s*$/, '')
    const ansMatch = clean.match(ANSWER_LINE)
    const expMatch = clean.match(EXPLAIN_LINE)

    if (ansMatch && mode === 'stem') {
      answer = ansMatch[1].trim()
      if (!answer) expectAnswerNext = true
      continue
    }
    if (expMatch && mode !== 'explanation') {
      mode = 'explanation'
      explanation = expMatch[1].trim()
      continue
    }
    if (mode === 'explanation') {
      explanation += (explanation ? '\n' : '') + line
      continue
    }
    stemLines.push(line)
  }

  let blockText = stemLines.join('\n').trim()
  if (!answer) {
    const inline = blockText.match(/答案\s*[:：]\s*([A-H]{1,8}|对|错|正确|错误|√|×)\s*$/)
    if (inline) {
      answer = inline[1]
      blockText = blockText.slice(0, inline.index).trim()
    }
  }

  const split = splitOptions(blockText)
  const stem = (split.options.length ? split.stem : blockText).trim()
  const options = split.options
  const type = inferType(stem, options, answer)

  return {
    type,
    stem,
    options,
    answer: sanitizeAnswer(answer, type),
    explanation,
  }
}

export function parseTextQuestions(input: string): QuestionDraft[] {
  const text = input.replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ')
  const lines = text.split('\n')
  const blocks: string[][] = []
  let current: string[] = []

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) {
      if (current.length) current.push('')
      continue
    }
    if (QUESTION_START.test(line)) {
      if (current.length) blocks.push(current)
      current = [line.replace(QUESTION_START, '')]
      continue
    }
    if (SECTION_START.test(line)) {
      if (current.length) blocks.push(current)
      current = []
      continue
    }
    if (current.length) current.push(line)
  }
  if (current.length) blocks.push(current)

  return blocks
    .map(parseBlock)
    .filter((item) => item.stem.length >= 2)
}
