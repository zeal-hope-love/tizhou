import type {
  AnswerRecord,
  Bank,
  PracticeProgress,
  PracticeRecord,
  QOption,
  QType,
  Question,
} from '../types'
import { normalizeText, sanitizeAnswer, uid } from './utils'
import { inferType } from './parse/text'
import { recordCounts } from './records'

export const AGENT_IMPORT_VERSION = 1

const VALID_TYPES: QType[] = ['single', 'multiple', 'judge', 'fill', 'short']

export type AgentImportMode = 'append' | 'replace' | 'update'

/** Agent 交给题舟的标准化题目，缺省字段由题舟补齐 */
export interface AgentImportQuestion {
  id?: string
  fingerprint?: string
  type?: QType
  stem: string
  options: QOption[]
  answer?: string
  explanation?: string
  tip?: string
  aiGenerated?: boolean
}

/** 单题部分更新：只传要改的字段，空字符串表示清空 */
export interface AgentQuestionPatch {
  type?: QType
  stem?: string
  options?: QOption[]
  answer?: string
  explanation?: string
  tip?: string
  aiGenerated?: boolean
}

export interface ParsedAgentBank {
  id?: string
  name?: string
  /** 导入后把题库放进这个文件夹路径（从顶级到当前，逐段） */
  folderPath?: string[]
  questions: AgentImportQuestion[]
}

export interface ParsedAgentImport {
  mode: AgentImportMode
  banks: ParsedAgentBank[]
}

export interface AgentBankSummary {
  bankId: string
  bankName: string
  createdBank: boolean
  added: number
  updated: number
  skipped: number
  notFound: number
  total: number
}

export interface AgentImportSummary {
  mode: AgentImportMode
  banks: AgentBankSummary[]
  /** 第一个发生变化的题库，便于导入后跳转 */
  bankId: string
  bankName: string
  createdBank: boolean
  added: number
  updated: number
  skipped: number
  notFound: number
  total: number
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function readText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function readOptions(raw: unknown): QOption[] {
  if (!Array.isArray(raw)) return []
  const options: QOption[] = []
  raw.forEach((item, index) => {
    if (typeof item === 'string') {
      const text = item.trim()
      if (!text) return
      const matched = text.match(/^([A-H])\s*[.、．)）:：]?\s*([\s\S]+)$/i)
      if (matched) {
        options.push({ key: matched[1].toUpperCase(), text: matched[2].trim() })
      } else {
        options.push({ key: String.fromCharCode(65 + index), text })
      }
      return
    }
    const obj = asRecord(item)
    if (!obj) return
    const text = readText(obj.text, obj.content, obj.value, obj.label)
    if (!text) return
    const key =
      readText(obj.key, obj.label).toUpperCase() || String.fromCharCode(65 + index)
    options.push({ key: key.slice(0, 1), text })
  })
  return options
}

function readAnswer(raw: Record<string, unknown>): string {
  const value = raw.answer ?? raw.correctAnswer ?? raw.correct ?? ''
  if (Array.isArray(value)) return value.map((v) => String(v)).join('')
  return typeof value === 'string' ? value.trim() : ''
}

const MAX_FOLDER_SEGMENTS = 20
const MAX_FOLDER_SEGMENT_LENGTH = 120

/**
 * 读取 banks[].folderPath：字符串按 / 或 \ 切成段，字符串数组逐项取；
 * 每段 trim、丢空；没有或全空 → undefined。
 */
function readFolderPath(raw: unknown): string[] | undefined {
  const parts = typeof raw === 'string' ? raw.split(/[\\/]+/) : Array.isArray(raw) ? raw : []
  const segments: string[] = []
  for (const part of parts) {
    if (typeof part !== 'string') continue
    const name = part.trim().slice(0, MAX_FOLDER_SEGMENT_LENGTH)
    if (name) segments.push(name)
    if (segments.length >= MAX_FOLDER_SEGMENTS) break
  }
  return segments.length ? segments : undefined
}

function normalizeMode(raw: unknown): AgentImportMode {
  return raw === 'replace' || raw === 'update' ? raw : 'append'
}

function parseQuestion(raw: unknown): AgentImportQuestion | null {
  if (typeof raw === 'string') {
    const stem = raw.trim()
    return stem ? { stem, options: [] } : null
  }
  const obj = asRecord(raw)
  if (!obj) return null
  const stem = readText(obj.stem, obj.question, obj.title, obj.content)
  const id = readText(obj.id) || undefined
  const fingerprint = readText(obj.fingerprint) || undefined
  // update 模式只需要 id / 指纹就能定位题目，不强制要求题干
  if (!stem && !id && !fingerprint) return null
  const type =
    typeof obj.type === 'string' && VALID_TYPES.includes(obj.type as QType)
      ? (obj.type as QType)
      : undefined
  return {
    id,
    fingerprint,
    type,
    stem,
    options: readOptions(obj.options),
    answer: readAnswer(obj) || undefined,
    explanation: readText(obj.explanation, obj.analysis, obj.analyze) || undefined,
    tip: readText(obj.tip, obj.memoryTip, obj.memo, obj.memory) || undefined,
    aiGenerated: typeof obj.aiGenerated === 'boolean' ? obj.aiGenerated : undefined,
  }
}

function usableQuestions(rawQuestions: unknown[], mode: AgentImportMode): AgentImportQuestion[] {
  const questions = rawQuestions
    .map(parseQuestion)
    .filter((q): q is AgentImportQuestion => Boolean(q))
  // append / replace 必须有题干；update 允许只带 id 或指纹
  return mode === 'update' ? questions : questions.filter((q) => Boolean(q.stem))
}

/**
 * 解析题库 JSON：
 * - 统一格式：{ mode?, banks: [{ id?, name?, questions: [...] }] }
 * - Agent 简写：{ target: { bank, bankId, mode }, questions: [...] }
 * - 单题库：{ name, questions: [...] } 或纯 questions 数组
 */
export function parseAgentImport(input: unknown): ParsedAgentImport {
  let source = input
  if (typeof source === 'string') {
    const text = source.replace(/^\uFEFF/, '').trim()
    try {
      source = JSON.parse(text)
    } catch {
      throw new Error('不是有效的 JSON，请检查 Agent 导出的文件内容')
    }
  }

  const obj = asRecord(source)
  const targetObj = obj ? asRecord(obj.target) : null
  const mode = normalizeMode(targetObj?.mode ?? obj?.mode)
  const bankName = obj
    ? readText(targetObj?.bank, targetObj?.bankName, obj.bank, obj.bankName, obj.name)
    : ''
  const bankId = obj ? readText(targetObj?.bankId, obj.bankId, obj.id) : ''

  const banks: ParsedAgentBank[] = []
  const rawBanks = obj && Array.isArray(obj.banks) ? obj.banks : null

  if (rawBanks) {
    rawBanks.forEach((rawBank) => {
      const bank = asRecord(rawBank)
      if (!bank) return
      const questions = usableQuestions(
        Array.isArray(bank.questions) ? bank.questions : [],
        mode,
      )
      if (!questions.length) return
      banks.push({
        id: readText(bank.id) || undefined,
        name: readText(bank.name, bank.bankName, bank.title) || undefined,
        folderPath: readFolderPath(bank.folderPath),
        questions,
      })
    })
  } else {
    const rawQuestions = Array.isArray(source)
      ? source
      : obj && Array.isArray(obj.questions)
        ? obj.questions
        : obj && Array.isArray(obj.items)
          ? obj.items
          : null
    if (!rawQuestions) {
      throw new Error('JSON 里没有找到 banks / questions 数组')
    }
    const questions = usableQuestions(rawQuestions, mode)
    if (questions.length) {
      banks.push({
        id: bankId || undefined,
        name: bankName || undefined,
        folderPath: readFolderPath(obj?.folderPath) ?? readFolderPath(targetObj?.folderPath),
        questions,
      })
    }
  }

  if (!banks.length) {
    throw new Error(
      mode === 'update'
        ? 'JSON 里没有可更新的题目：每道题至少要有 id、fingerprint 或 stem'
        : 'JSON 里没有可用题目：每道题至少要有 stem（题干）',
    )
  }
  if (mode === 'update') {
    const missingTarget = banks.find((bank) => !bank.id && !bank.name)
    if (missingTarget) {
      throw new Error('update 模式下每个题库都要有 id 或 name，才能定位到已有题库')
    }
  }

  return { mode, banks }
}

/** 解析「加题」请求：单题、题目数组或 { questions: [...] } */
export function parseAgentQuestions(input: unknown): AgentImportQuestion[] {
  let source = input
  if (typeof source === 'string') {
    const text = source.replace(/^\uFEFF/, '').trim()
    if (!text) return []
    try {
      source = JSON.parse(text)
    } catch {
      throw new Error('请求体不是有效的 JSON')
    }
  }
  const obj = asRecord(source)
  let rawList: unknown[] | null = null
  if (Array.isArray(source)) rawList = source
  else if (obj && Array.isArray(obj.questions)) rawList = obj.questions
  else if (obj && Array.isArray(obj.items)) rawList = obj.items
  else if (obj) rawList = [obj]
  if (!rawList) return []
  return rawList
    .map(parseQuestion)
    .filter((q): q is AgentImportQuestion => Boolean(q && q.stem))
}

/** 解析「改题」请求：只读取明确给出的字段，空字符串代表清空 */
export function parseAgentQuestionPatch(input: unknown): AgentQuestionPatch {
  let source = input
  if (typeof source === 'string') {
    const text = source.replace(/^\uFEFF/, '').trim()
    if (!text) throw new Error('请求体为空，请提交要修改的字段')
    try {
      source = JSON.parse(text)
    } catch {
      throw new Error('请求体不是有效的 JSON')
    }
  }
  const obj = asRecord(source)
  if (!obj) throw new Error('请求体不是有效的 JSON 对象')
  const patch: AgentQuestionPatch = {}
  if (obj.type !== undefined) {
    if (typeof obj.type !== 'string' || !VALID_TYPES.includes(obj.type as QType)) {
      throw new Error(`不支持的题型：${String(obj.type)}（可用：${VALID_TYPES.join(' / ')}）`)
    }
    patch.type = obj.type as QType
  }
  if (
    obj.stem !== undefined ||
    obj.question !== undefined ||
    obj.title !== undefined ||
    obj.content !== undefined
  ) {
    const stem = readText(obj.stem, obj.question, obj.title, obj.content)
    if (!stem) throw new Error('题干不能为空')
    patch.stem = stem
  }
  if (obj.options !== undefined) {
    patch.options = readOptions(obj.options)
  }
  if (obj.answer !== undefined || obj.correctAnswer !== undefined || obj.correct !== undefined) {
    patch.answer = readAnswer(obj)
  }
  if (obj.explanation !== undefined || obj.analysis !== undefined || obj.analyze !== undefined) {
    patch.explanation = readText(obj.explanation, obj.analysis, obj.analyze)
  }
  if (
    obj.tip !== undefined ||
    obj.memoryTip !== undefined ||
    obj.memo !== undefined ||
    obj.memory !== undefined
  ) {
    patch.tip = readText(obj.tip, obj.memoryTip, obj.memo, obj.memory)
  }
  if (typeof obj.aiGenerated === 'boolean') patch.aiGenerated = obj.aiGenerated
  if (Object.keys(patch).length === 0) {
    throw new Error('没有可更新的字段：可传 type / stem / options / answer / explanation / tip')
  }
  return patch
}

/** 把部分更新应用到已有题目，校验题型、选项与答案的一致性 */
export function applyAgentQuestionPatch(current: Question, patch: AgentQuestionPatch): Question {
  const nextType = patch.type ?? current.type
  const isChoice = nextType === 'single' || nextType === 'multiple'
  let options = patch.options !== undefined ? patch.options : current.options
  if (!isChoice) options = []
  if (isChoice) {
    if (options.length < 2) throw new Error('选择题至少需要 2 个选项')
    const keys = new Set<string>()
    for (const option of options) {
      if (keys.has(option.key)) throw new Error(`选项 key 重复：${option.key}`)
      keys.add(option.key)
    }
  }
  const rawAnswer = patch.answer !== undefined ? patch.answer : current.answer
  const answer = sanitizeAnswer(rawAnswer, nextType)
  if (isChoice && rawAnswer.trim()) {
    if (!answer) throw new Error('答案只能由选项字母组成（如 A 或 ABD）')
    const keys = new Set(options.map((option) => option.key))
    const missing = answer.split('').filter((letter) => !keys.has(letter))
    if (missing.length) {
      throw new Error(`答案 ${answer} 引用了不存在的选项：${missing.join('、')}`)
    }
    if (nextType === 'single' && answer.length !== 1) {
      throw new Error('单选题答案只能有一个选项')
    }
  }
  if (nextType === 'judge' && rawAnswer.trim() && answer !== '对' && answer !== '错') {
    throw new Error('判断题答案只能是「对」或「错」')
  }
  const stem = patch.stem !== undefined ? patch.stem : current.stem
  if (!stem.trim()) throw new Error('题干不能为空')
  return {
    ...current,
    type: nextType,
    stem,
    options,
    answer,
    explanation: patch.explanation !== undefined ? patch.explanation : current.explanation,
    tip: patch.tip !== undefined ? patch.tip : current.tip,
    aiGenerated: patch.aiGenerated !== undefined ? patch.aiGenerated : current.aiGenerated,
  }
}

/** 题干指纹：去掉空白与标点后的 FNV-1a，用于 Agent 拿不到题目 id 时回写 */
export function fingerprintOf(stem: string): string {
  const text = normalizeText(stem)
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

export function matchQuestion(questions: Question[], item: AgentImportQuestion): Question | undefined {
  if (item.id) {
    const byId = questions.find((q) => q.id === item.id)
    if (byId) return byId
  }
  if (item.fingerprint) {
    const byFingerprint = questions.find((q) => fingerprintOf(q.stem) === item.fingerprint)
    if (byFingerprint) return byFingerprint
  }
  const stemKey = normalizeText(item.stem)
  if (!stemKey) return undefined
  return questions.find((q) => normalizeText(q.stem) === stemKey)
}

export function buildQuestion(item: AgentImportQuestion, fallbackType?: QType): Question {
  const type = item.type ?? fallbackType ?? inferType(item.stem, item.options, item.answer ?? '')
  return {
    id: item.id || uid(),
    type,
    stem: item.stem,
    options: item.options,
    answer: sanitizeAnswer(item.answer ?? '', type),
    explanation: item.explanation ?? '',
    tip: item.tip ?? '',
    aiGenerated: item.aiGenerated ?? true,
    seenCount: 0,
    correctCount: 0,
    wrong: false,
  }
}

function applyOneBank(
  banks: Bank[],
  target: ParsedAgentBank,
  mode: AgentImportMode,
): { banks: Bank[]; summary: AgentBankSummary } {
  const items = target.questions
  let bankIndex = -1
  if (target.id) {
    bankIndex = banks.findIndex((b) => b.id === target.id)
  }
  if (bankIndex < 0 && target.name) {
    bankIndex = banks.findIndex((b) => b.name === target.name)
  }
  if (bankIndex < 0 && target.name) {
    bankIndex = banks.findIndex((b) => b.name.includes(target.name as string))
  }

  if (mode === 'update' && bankIndex < 0) {
    throw new Error(
      `没有找到目标题库${target.name || target.id ? `「${target.name || target.id}」` : ''}，检查答案需要先指定题库 id 或 name`,
    )
  }

  const summary: AgentBankSummary = {
    bankId: '',
    bankName: '',
    createdBank: false,
    added: 0,
    updated: 0,
    skipped: 0,
    notFound: 0,
    total: items.length,
  }

  const now = Date.now()
  const next = banks.slice()

  if (mode === 'update') {
    const bank = next[bankIndex]
    const updatedQuestions = bank.questions.map((q) => ({ ...q }))
    for (const item of items) {
      const hit = matchQuestion(updatedQuestions, item)
      if (!hit) {
        summary.notFound += 1
        continue
      }
      const index = updatedQuestions.findIndex((q) => q.id === hit.id)
      const current = updatedQuestions[index]
      updatedQuestions[index] = {
        ...current,
        answer:
          item.answer !== undefined
            ? sanitizeAnswer(item.answer, current.type)
            : current.answer,
        explanation: item.explanation !== undefined ? item.explanation : current.explanation,
        tip: item.tip !== undefined ? item.tip : current.tip,
        aiGenerated: true,
      }
      summary.updated += 1
    }
    next[bankIndex] = { ...bank, questions: updatedQuestions, updatedAt: now }
    summary.bankId = bank.id
    summary.bankName = bank.name
    return { banks: next, summary }
  }

  if (mode === 'replace') {
    const existing = bankIndex >= 0 ? next[bankIndex] : null
    const usedIds = new Set<string>()
    const questions = items.map((item) => {
      const q = buildQuestion(item)
      if (usedIds.has(q.id)) q.id = uid()
      usedIds.add(q.id)
      return q
    })
    const bank: Bank = existing
      ? {
          ...existing,
          name: target.name?.trim() || existing.name,
          questions,
          updatedAt: now,
        }
      : {
          id: target.id || uid(),
          name: target.name?.trim() || 'AI 导入题库',
          createdAt: now,
          updatedAt: now,
          questions,
        }
    if (existing) next[bankIndex] = bank
    else next.push(bank)
    summary.bankId = bank.id
    summary.bankName = bank.name
    summary.createdBank = !existing
    summary.added = questions.length
    return { banks: next, summary }
  }

  // append
  if (bankIndex >= 0) {
    const bank = next[bankIndex]
    const questions = bank.questions.slice()
    for (const item of items) {
      if (matchQuestion(questions, item)) {
        summary.skipped += 1
        continue
      }
      questions.push(buildQuestion(item))
      summary.added += 1
    }
    next[bankIndex] = { ...bank, questions, updatedAt: now }
    summary.bankId = bank.id
    summary.bankName = bank.name
    return { banks: next, summary }
  }

  const bank: Bank = {
    id: target.id || uid(),
    name: target.name?.trim() || 'AI 导入题库',
    createdAt: now,
    updatedAt: now,
    questions: items.map((item) => buildQuestion(item)),
  }
  next.push(bank)
  summary.bankId = bank.id
  summary.bankName = bank.name
  summary.createdBank = true
  summary.added = bank.questions.length
  return { banks: next, summary }
}

/**
 * 把题库 JSON 合入本地题库，支持一次导入多个题库：
 * - append：新建题库或向已有题库追加，按 id / 指纹 / 题干去重
 * - replace：整库替换（保留题库本身）
 * - update：只回写 answer / explanation / tip，匹配不到计入 notFound
 */
export function applyAgentImport(
  banks: Bank[],
  payload: ParsedAgentImport,
): { banks: Bank[]; summary: AgentImportSummary } {
  let next = banks.slice()
  const details: AgentBankSummary[] = []
  for (const bank of payload.banks) {
    const outcome = applyOneBank(next, bank, payload.mode)
    next = outcome.banks
    details.push(outcome.summary)
  }

  const summary: AgentImportSummary = {
    mode: payload.mode,
    banks: details,
    bankId: '',
    bankName: '',
    createdBank: false,
    added: 0,
    updated: 0,
    skipped: 0,
    notFound: 0,
    total: 0,
  }
  for (const item of details) {
    summary.added += item.added
    summary.updated += item.updated
    summary.skipped += item.skipped
    summary.notFound += item.notFound
    summary.total += item.total
    if (item.createdBank) summary.createdBank = true
    if (!summary.bankId && (item.added || item.updated || item.createdBank)) {
      summary.bankId = item.bankId
      summary.bankName = item.bankName
    }
  }
  if (!summary.bankId && details.length) {
    summary.bankId = details[0].bankId
    summary.bankName = details[0].bankName
  }
  return { banks: next, summary }
}

/** 提供给 Agent 的题目结构，带 id、指纹与学习状态 */
export function agentQuestionView(q: Question) {
  return {
    id: q.id,
    fingerprint: fingerprintOf(q.stem),
    type: q.type,
    stem: q.stem,
    options: q.options,
    answer: q.answer,
    explanation: q.explanation,
    tip: q.tip,
    seenCount: q.seenCount,
    correctCount: q.correctCount,
    wrong: q.wrong,
  }
}

/** 提供给 Agent 的答题记录（当前进度）结构：当前题目 + 本次队列状态 */
export function agentProgressView(bank: Bank, progress: PracticeProgress) {
  const total = progress.queueIds.length
  const index = total ? Math.min(Math.max(0, progress.index), total - 1) : 0
  const questionId = total ? (progress.queueIds[index] ?? null) : null
  const question = questionId
    ? (bank.questions.find((q) => q.id === questionId) ?? null)
    : null
  return {
    bankId: bank.id,
    bankName: bank.name,
    mode: progress.mode,
    config: progress.config,
    index,
    total,
    queueIds: progress.queueIds,
    questionId,
    question: question ? agentQuestionView(question) : null,
    answers: progress.answers ?? {},
    answeredCount: Object.values(progress.answers ?? {}).filter((value) => value.trim()).length,
    remainingSeconds: progress.remainingSeconds ?? null,
    parentRecordId: progress.parentRecordId ?? null,
    updatedAt: progress.updatedAt,
  }
}

/** 提供给 Agent 的题库学习概况 */
export function agentBankSummary(bank: Bank) {
  let seenTotal = 0
  let correctTotal = 0
  let studiedCount = 0
  let wrongCount = 0
  for (const q of bank.questions) {
    seenTotal += q.seenCount
    correctTotal += q.correctCount
    if (q.seenCount > 0) studiedCount += 1
    if (q.wrong) wrongCount += 1
  }
  return {
    studiedCount,
    wrongCount,
    seenTotal,
    correctTotal,
    accuracy: seenTotal ? Math.round((correctTotal / seenTotal) * 100) : 0,
  }
}

export function summariseImport(summary: AgentImportSummary): string {
  const parts: string[] = []
  const created = summary.banks.filter((bank) => bank.createdBank)
  if (summary.banks.length > 1) parts.push(`${summary.banks.length} 个题库`)
  if (created.length === 1) parts.push(`新建「${created[0].bankName}」`)
  else if (created.length > 1) parts.push(`新建 ${created.length} 个题库`)
  if (summary.added) parts.push(`新增 ${summary.added} 题`)
  if (summary.updated) parts.push(`更新 ${summary.updated} 题`)
  if (summary.skipped) parts.push(`跳过重复 ${summary.skipped} 题`)
  if (summary.notFound) parts.push(`未匹配 ${summary.notFound} 题`)
  return parts.length ? parts.join('，') : '没有需要写入的题目'
}

/** 答题记录中的单次作答，附带题目快照（题目已删除时为 null） */
export function agentHistoryView(record: AnswerRecord, bank?: Bank) {
  const question = bank?.questions.find((q) => q.id === record.questionId) ?? null
  return {
    id: record.id,
    bankId: record.bankId,
    bankName: bank?.name ?? '',
    questionId: record.questionId,
    questionStem: question?.stem ?? null,
    question: question ? agentQuestionView(question) : null,
    mode: record.mode,
    correct: record.correct,
    userAnswer: record.userAnswer,
    createdAt: record.createdAt,
  }
}

/** 一轮练习记录的摘要（Agent 列表用）：含错题再练的分支来源与子记录数 */
export function agentPracticeRecordSummary(
  record: PracticeRecord,
  bank?: Bank,
  allRecords: PracticeRecord[] = [],
) {
  const counts = recordCounts(record)
  const parent = record.parentRecordId
    ? (allRecords.find((item) => item.id === record.parentRecordId) ?? null)
    : null
  return {
    id: record.id,
    bankId: record.bankId,
    bankName: bank?.name ?? '',
    mode: record.mode,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    duration: record.duration,
    total: counts.total,
    correct: counts.correct,
    wrong: counts.wrong,
    viewed: counts.viewed,
    skipped: counts.skipped,
    accuracy: counts.accuracy,
    score: counts.score,
    config: record.config,
    parentRecordId: record.parentRecordId ?? null,
    parent: parent
      ? { id: parent.id, mode: parent.mode, finishedAt: parent.finishedAt }
      : null,
    childCount: allRecords.filter((item) => item.parentRecordId === record.id).length,
  }
}

/** 一轮练习记录的详情（Agent 用）：带逐题结果与题目快照 */
export function agentPracticeRecordDetail(
  record: PracticeRecord,
  bank?: Bank,
  allRecords: PracticeRecord[] = [],
) {
  const questions = new Map((bank?.questions ?? []).map((q) => [q.id, q]))
  const summary = agentPracticeRecordSummary(record, bank, allRecords)
  const children = allRecords
    .filter((item) => item.parentRecordId === record.id)
    .sort((a, b) => b.finishedAt - a.finishedAt)
    .map((item) => {
      const counts = recordCounts(item)
      return {
        id: item.id,
        mode: item.mode,
        finishedAt: item.finishedAt,
        duration: item.duration,
        total: counts.total,
        correct: counts.correct,
        wrong: counts.wrong,
        accuracy: counts.accuracy,
      }
    })
  return {
    ...summary,
    children,
    items: record.items.map((item) => {
      const question = questions.get(item.questionId) ?? null
      return {
        number: item.number,
        questionId: item.questionId,
        status: item.status,
        userAnswer: item.userAnswer,
        questionStem: question?.stem ?? null,
        question: question ? agentQuestionView(question) : null,
      }
    }),
  }
}
