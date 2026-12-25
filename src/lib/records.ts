import type {
  PracticeConfig,
  PracticeProgress,
  PracticeRecord,
  PracticeRecordItem,
  Question,
  RecordFilter,
} from '../types'
import { formatShortDateTime } from './utils'

export const RECORD_MODE_LABEL: Record<PracticeRecord['mode'], string> = {
  answer: '答题练习',
  recite: '背题模式',
  exam: '模拟考试',
}

export const RECORD_STATUS_LABEL: Record<PracticeRecordItem['status'], string> = {
  correct: '答对',
  wrong: '答错',
  viewed: '看过答案',
  skipped: '未答',
}

export interface RecordCounts {
  total: number
  correct: number
  wrong: number
  viewed: number
  skipped: number
  /** 已作答（答对 + 答错） */
  answered: number
  /** 答题正确率：答对 / 已作答 */
  accuracy: number
  /** 考试得分：答对 / 总题数 */
  score: number
}

export function recordCounts(record: PracticeRecord): RecordCounts {
  let correct = 0
  let wrong = 0
  let viewed = 0
  let skipped = 0
  for (const item of record.items) {
    if (item.status === 'correct') correct += 1
    else if (item.status === 'wrong') wrong += 1
    else if (item.status === 'viewed') viewed += 1
    else skipped += 1
  }
  const total = record.items.length
  const answered = correct + wrong
  return {
    total,
    correct,
    wrong,
    viewed,
    skipped,
    answered,
    accuracy: answered ? Math.round((correct / answered) * 100) : 0,
    score: total ? Math.round((correct / total) * 100) : 0,
  }
}

export function recordStatusLabel(
  status: PracticeRecordItem['status'],
  mode: PracticeRecord['mode'],
): string {
  if (status === 'viewed') return mode === 'recite' ? '已看' : '看过答案'
  if (status === 'skipped') return mode === 'recite' ? '未看' : '未答'
  return RECORD_STATUS_LABEL[status]
}

export function recordItemMatches(item: PracticeRecordItem, filter: RecordFilter): boolean {
  return filter === 'all' || item.status === filter
}

export function recordFilters(
  record: PracticeRecord,
  counts: RecordCounts,
): { key: RecordFilter; label: string; count: number }[] {
  const list: { key: RecordFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: counts.total },
  ]
  if (record.mode !== 'recite') {
    if (counts.correct) list.push({ key: 'correct', label: '答对', count: counts.correct })
    if (counts.wrong) list.push({ key: 'wrong', label: '错题', count: counts.wrong })
  }
  if (counts.viewed) {
    list.push({
      key: 'viewed',
      label: record.mode === 'recite' ? '已看' : '看过答案',
      count: counts.viewed,
    })
  }
  if (counts.skipped) {
    list.push({
      key: 'skipped',
      label: record.mode === 'recite' ? '未看' : '未答',
      count: counts.skipped,
    })
  }
  return list
}

/** 列表里一行的简短结论，如「正确率 90% · 答对 18 / 20 题」 */
export function recordShortSummary(record: PracticeRecord): string {
  const counts = recordCounts(record)
  if (record.mode === 'recite') return `已看 ${counts.viewed} / ${counts.total} 题`
  if (record.mode === 'exam') {
    return `得分 ${counts.score} 分 · 答对 ${counts.correct} / ${counts.total} 题`
  }
  return `正确率 ${counts.accuracy}% · 答对 ${counts.correct} / ${counts.total} 题`
}

/** 本轮使用的配置，用于详情页的一句话说明 */
export function recordConfigText(record: PracticeRecord): string {
  const { config } = record
  const scope =
    config.scope === 'unseen' ? '未练题' : config.scope === 'wrong' ? '错题' : '全部题目'
  if (record.mode === 'exam') {
    return `${config.examMinutes > 0 ? `限时 ${config.examMinutes} 分钟` : '不限时'} · 随机抽 ${record.items.length} 题`
  }
  const order = config.order === 'random' ? '随机顺序' : '按题库顺序'
  if (record.mode === 'recite') return order
  return `${scope} · ${order}${config.shuffleOptions ? ' · 打乱选项' : ''}`
}

/** 详情页顶部的大数字：答题看正确率，考试看得分，背题看已看题数 */
export function recordPrimaryDisplay(record: PracticeRecord): {
  value: string
  unit: string
  label: string
} {
  const counts = recordCounts(record)
  if (record.mode === 'exam') {
    return { value: String(counts.score), unit: '分', label: '本轮得分' }
  }
  if (record.mode === 'recite') {
    return { value: `${counts.viewed}/${counts.total}`, unit: '题已看', label: '浏览进度' }
  }
  return { value: String(counts.accuracy), unit: '%', label: '本轮正确率' }
}

/** 读取 / 备份时的结构校验与兼容处理 */
export function normalizePracticeRecord(raw: unknown): PracticeRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<PracticeRecord>
  if (typeof r.id !== 'string' || !r.id) return null
  if (typeof r.bankId !== 'string' || !r.bankId) return null
  if (!Array.isArray(r.items)) return null

  const mode: PracticeRecord['mode'] =
    r.mode === 'recite' || r.mode === 'exam' ? r.mode : 'answer'
  const rawConfig = (r.config && typeof r.config === 'object'
    ? r.config
    : {}) as Partial<PracticeConfig>

  const items: PracticeRecordItem[] = r.items
    .filter((item) => Boolean(item) && typeof item === 'object')
    .map((item, index) => {
      const rawItem = item as Partial<PracticeRecordItem>
      const status: PracticeRecordItem['status'] =
        rawItem.status === 'correct' ||
        rawItem.status === 'wrong' ||
        rawItem.status === 'viewed'
          ? rawItem.status
          : 'skipped'
      return {
        questionId: typeof rawItem.questionId === 'string' ? rawItem.questionId : '',
        number:
          typeof rawItem.number === 'number' && rawItem.number > 0
            ? rawItem.number
            : index + 1,
        status,
        userAnswer: typeof rawItem.userAnswer === 'string' ? rawItem.userAnswer : '',
      }
    })
    .filter((item) => Boolean(item.questionId))

  const finishedAt =
    typeof r.finishedAt === 'number' && Number.isFinite(r.finishedAt)
      ? r.finishedAt
      : Date.now()
  const duration =
    typeof r.duration === 'number' && Number.isFinite(r.duration)
      ? Math.max(0, Math.round(r.duration))
      : 0

  return {
    id: r.id,
    bankId: r.bankId,
    mode,
    startedAt:
      typeof r.startedAt === 'number' && Number.isFinite(r.startedAt)
        ? r.startedAt
        : finishedAt - duration * 1000,
    finishedAt,
    duration,
    config: {
      mode,
      order: rawConfig.order === 'random' ? 'random' : 'seq',
      scope:
        rawConfig.scope === 'unseen' || rawConfig.scope === 'wrong'
          ? rawConfig.scope
          : 'all',
      shuffleOptions: Boolean(rawConfig.shuffleOptions),
      examCount:
        typeof rawConfig.examCount === 'number' ? rawConfig.examCount : items.length,
      examMinutes:
        typeof rawConfig.examMinutes === 'number' ? rawConfig.examMinutes : 30,
    },
    items,
    ...(typeof r.parentRecordId === 'string' && r.parentRecordId
      ? { parentRecordId: r.parentRecordId }
      : {}),
  }
}

/** 是否由「错题再练」分支产生 */
export function isWrongReplay(record: PracticeRecord): boolean {
  return Boolean(record.parentRecordId)
}

/** 练习记录行里的分支来源文案；普通记录返回空串 */
export function recordBranchText(
  record: PracticeRecord,
  parent?: PracticeRecord | null,
): string {
  if (!record.parentRecordId) return ''
  if (!parent) return '错题再练 · 原练习记录已删除'
  return `错题再练 · 来自 ${formatShortDateTime(parent.finishedAt)} ${RECORD_MODE_LABEL[parent.mode]}`
}

/**
 * 这条记录是不是「停在半路、现场还存着」的那一轮。
 * 只有答题 / 背题会在 progress 里保留中途现场（考试有自己的继续答题入口），
 * 而且要求出题队列与模式都对得上，避免把别的轮次误认成这一条。
 */
export function isRecordResumable(
  record: PracticeRecord,
  progress: PracticeProgress | undefined | null,
  questions: Question[],
): boolean {
  if (!progress) return false
  if (record.mode !== 'answer' && record.mode !== 'recite') return false
  if (progress.mode !== record.mode) return false
  const valid = new Set(questions.map((q) => q.id))
  const saved = progress.queueIds.filter((id) => valid.has(id))
  const recorded = record.items.map((item) => item.questionId).filter((id) => valid.has(id))
  if (!saved.length || saved.length !== recorded.length) return false
  return saved.every((id, index) => id === recorded[index])
}
