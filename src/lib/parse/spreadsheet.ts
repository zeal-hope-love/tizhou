import * as XLSX from 'xlsx'
import type { QOption, QuestionDraft } from '../../types'
import { inferType, mapTypeLabel, splitOptions } from './text'
import { sanitizeAnswer } from '../utils'

interface HeaderMap {
  stem: number
  answer: number
  explanation: number
  type: number
  optionSingle: number
  optionLetters: Partial<Record<string, number>>
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  return String(v).trim()
}

function normHeader(v: unknown): string {
  return cellText(v).replace(/\s/g, '')
}

function findHeaderRow(rows: unknown[][]): number {
  let best = -1
  let bestScore = 0
  const limit = Math.min(rows.length, 8)
  for (let i = 0; i < limit; i++) {
    let score = 0
    for (const cell of rows[i]) {
      const h = normHeader(cell)
      if (!h) continue
      if (/题干|题目|问题|试题/.test(h)) score += 2
      else if (/答案/.test(h)) score += 2
      else if (/解析|解释|速判提示|速判|速记提示|速记|口诀|记忆|技巧/.test(h)) score += 1
      else if (/题型/.test(h)) score += 1
      else if (/^选项[A-H]$/.test(h) || /^[A-H]$/.test(h)) score += 1
      else if (/^选项/.test(h)) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  return bestScore >= 2 ? best : -1
}

function buildHeaderMap(row: unknown[]): HeaderMap {
  const map: HeaderMap = {
    stem: -1,
    answer: -1,
    explanation: -1,
    type: -1,
    optionSingle: -1,
    optionLetters: {},
  }
  row.forEach((cell, index) => {
    const h = normHeader(cell)
    if (!h) return
    if (map.stem < 0 && /题干|题目|问题|试题/.test(h)) {
      map.stem = index
      return
    }
    if (map.answer < 0 && /答案/.test(h)) {
      map.answer = index
      return
    }
    if (map.explanation < 0 && /解析|解释|速判提示|速判|速记提示|速记|口诀|记忆|技巧/.test(h)) {
      map.explanation = index
      return
    }
    if (map.type < 0 && /题型/.test(h)) {
      map.type = index
      return
    }
    const letterMatch = h.match(/^选项?([A-H])$/) || h.match(/^([A-H])$/)
    if (letterMatch) {
      map.optionLetters[letterMatch[1]] = index
      return
    }
    if (map.optionSingle < 0 && /^选项(内容)?$/.test(h)) {
      map.optionSingle = index
    }
  })
  return map
}

function parseRowsWithHeader(rows: unknown[][], headerIdx: number): QuestionDraft[] {
  const map = buildHeaderMap(rows[headerIdx])
  if (map.stem < 0) return []
  // 只有题干列、没有答案/解析/题型/选项的表格是「规律统计」类说明页，不是题库
  const hasQuestionShape =
    map.answer >= 0 ||
    map.explanation >= 0 ||
    map.type >= 0 ||
    map.optionSingle >= 0 ||
    Object.keys(map.optionLetters).length > 0
  if (!hasQuestionShape) return []
  const out: QuestionDraft[] = []
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i]
    const stem = cellText(row[map.stem])
    if (!stem || /^(题目|题干|问题|试题)$/.test(stem)) continue

    let options: QOption[] = []
    for (const key of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) {
      const idx = map.optionLetters[key]
      if (idx === undefined) continue
      const text = cellText(row[idx])
      if (text) options.push({ key, text })
    }
    if (!options.length && map.optionSingle >= 0) {
      const raw = cellText(row[map.optionSingle])
      if (raw) options = splitOptions(raw).options
    }
    let stemText = stem
    if (!options.length) {
      const split = splitOptions(stem)
      if (split.options.length >= 2) {
        options = split.options
        stemText = split.stem
      }
    }

    const typeRaw = map.type >= 0 ? cellText(row[map.type]) : ''
    const explicit = mapTypeLabel(typeRaw)
    const answerRaw = map.answer >= 0 ? cellText(row[map.answer]) : ''
    const explanation = map.explanation >= 0 ? cellText(row[map.explanation]) : ''
    // 答案是字母但整行没有选项文本（例如只给了「正确选项原文」），导入后无法作答，跳过
    if (!options.length && /^[A-H]{1,8}$/i.test(answerRaw)) continue
    const type = explicit || inferType(stemText, options, answerRaw)

    out.push({
      type,
      stem: stemText,
      options,
      answer: sanitizeAnswer(answerRaw, type),
      explanation,
    })
  }
  return out
}

// 无表头：按「题目 / 答案 / 解析」顺序识别
function parseLooseRows(rows: unknown[][]): QuestionDraft[] {
  const questions: QuestionDraft[] = []
  for (const row of rows) {
    const cells = row.map(cellText)
    if (!cells.some(Boolean)) continue
    let stem = cells[0]
    let answer = cells[1] ?? ''
    let explanation = cells[2] ?? ''
    if (/^\d+$/.test(stem) && cells[1]) {
      stem = cells[1]
      answer = cells[2] ?? ''
      explanation = cells[3] ?? ''
    }
    if (!stem || /^(题目|题干|问题|试题)$/.test(stem)) continue
    const split = splitOptions(stem)
    const stemText = split.options.length ? split.stem : stem
    const options = split.options
    const type = inferType(stemText, options, answer)
    questions.push({
      type,
      stem: stemText,
      options,
      answer: sanitizeAnswer(answer, type),
      explanation,
    })
  }
  return questions
}

export function parseSpreadsheet(data: ArrayBuffer): QuestionDraft[] {
  const workbook = XLSX.read(data, { type: 'array' })
  const out: QuestionDraft[] = []
  const looseSheets: unknown[][][] = []
  let hasStructuredSheet = false

  // 遍历全部工作表：背题表这类工作簿会把判断题、多选题分在不同的 sheet
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    })
    if (!rows.length) continue
    const headerIdx = findHeaderRow(rows)
    if (headerIdx >= 0) {
      hasStructuredSheet = true
      out.push(...parseRowsWithHeader(rows, headerIdx))
    } else {
      looseSheets.push(rows)
    }
  }

  // 只有整份文件都没有表头时，才按旧的「题目/答案/解析」位置解析第一页
  if (!hasStructuredSheet && looseSheets.length) {
    out.push(...parseLooseRows(looseSheets[0]))
  }

  const seen = new Set<string>()
  return out.filter((q) => {
    if (!q.stem) return false
    const key = `${q.stem.replace(/\s/g, '')}|${q.answer}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
