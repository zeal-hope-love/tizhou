import type {
  AnswerRecord,
  Bank,
  Folder,
  PracticeProgress,
  PracticeRecord,
  Question,
} from '../types'
import { normalizeBank } from '../storage'
import { normalizePracticeRecord } from './records'
import { collectFolderClosure, mergeFoldersByPath, sanitizeFolders } from './folders'

export interface BackupFile {
  app: 'tizhou'
  version: number
  exportedAt: number
  banks: Bank[]
  folders?: Folder[]
  progress?: PracticeProgress[]
  history?: AnswerRecord[]
  /** 每完成一轮答题 / 背题 / 考试留下的练习记录 */
  records?: PracticeRecord[]
}

export interface MergeSummary {
  addedBanks: number
  mergedBanks: number
  addedQuestions: number
  mergedQuestions: number
  addedFolders: number
  progressUpdated: number
  historyAdded: number
  recordsAdded: number
  totalBanks: number
}

export interface MergeResult {
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  history: AnswerRecord[]
  records: PracticeRecord[]
  summary: MergeSummary
}

/** 导出时的内容选择；答题记录默认不导出，需显式 includeHistory: true */
export interface ExportOptions {
  /** 只导出这些题库；不传表示全部题库 */
  bankIds?: string[]
  includeProgress?: boolean
  /** 是否导出答题记录中的逐次作答（默认不导出） */
  includeHistory?: boolean
}

/** 导入时的内容选择，未传的字段按“全选”处理 */
export interface ImportOptions {
  /** 只导入这些题库；不传表示全部题库 */
  bankIds?: string[]
  includeProgress?: boolean
  /** 是否合并答题记录（默认合并，备份里没有 history 时无影响） */
  includeHistory?: boolean
  /** 是否按路径合并备份里的文件夹（默认 true）；false 时不做任何文件夹合并 */
  mergeFolders?: boolean
}

const CONTENT_KEYS = [
  'type',
  'stem',
  'options',
  'answer',
  'explanation',
  'tip',
  'aiGenerated',
] as const

type Content = Pick<Question, (typeof CONTENT_KEYS)[number]>

function contentOf(q: Question): Content {
  return {
    type: q.type,
    stem: q.stem,
    options: q.options.map((o) => ({ ...o })),
    answer: q.answer,
    explanation: q.explanation,
    tip: q.tip,
    aiGenerated: q.aiGenerated,
  }
}

export function buildBackup(
  banks: Bank[],
  folders: Folder[],
  progress: Record<string, PracticeProgress>,
  history: AnswerRecord[],
  options: ExportOptions = {},
  records: PracticeRecord[] = [],
): BackupFile {
  const idSet = options.bankIds ? new Set(options.bankIds) : null
  const selectedBanks = idSet ? banks.filter((b) => idSet.has(b.id)) : banks
  const selectedIds = new Set(selectedBanks.map((b) => b.id))
  const usedFolderIds = collectFolderClosure(
    folders,
    selectedBanks.map((b) => b.folderId).filter((id): id is string => Boolean(id)),
  )

  const backup: BackupFile = {
    app: 'tizhou',
    version: 2,
    exportedAt: Date.now(),
    banks: selectedBanks,
  }

  if (usedFolderIds.size) {
    backup.folders = folders.filter((f) => usedFolderIds.has(f.id))
  }
  if (options.includeProgress !== false) {
    backup.progress = Object.values(progress).filter((p) => selectedIds.has(p.bankId))
  }
  if (options.includeHistory === true) {
    backup.history = history.filter((r) => selectedIds.has(r.bankId))
    backup.records = records.filter((r) => selectedIds.has(r.bankId))
  }
  return backup
}

export function downloadBackup(backup: BackupFile): void {
  const text = JSON.stringify(backup, null, 2)
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const name = `题舟备份-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate(),
  )}-${pad(now.getHours())}${pad(now.getMinutes())}.json`

  // 鸿蒙 WebView 的 blob 下载不可靠，交给原生直接写文件
  const bridge = window.tizhouHarmony
  if (bridge?.saveBackup) {
    bridge.saveBackup(text, name)
    return
  }

  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // 延迟释放，避免部分 WebView 下载器还没读取就失效
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/** 是否由鸿蒙原生接管备份文件选择（WebView 的 file input 在部分版本不可用） */
export function hasNativeBackupPicker(): boolean {
  return Boolean(window.tizhouHarmony?.pickBackup)
}

/**
 * 鸿蒙端导入：由原生拉起系统文件选择器并读取文件，
 * 返回 null 表示用户取消。正文可能分片回传，这里按顺序拼接。
 */
export function pickBackupText(): Promise<string | null> {
  const bridge = window.tizhouHarmony
  const pick = bridge?.pickBackup
  if (!bridge || !pick) {
    return Promise.reject(new Error('当前环境不支持原生文件选择'))
  }
  return new Promise((resolve, reject) => {
    let chunks: string[] = []
    let timer = 0
    const cleanup = () => {
      window.clearTimeout(timer)
      window.__tizhouBackupStart = undefined
      window.__tizhouBackupChunk = undefined
      window.__tizhouBackupText = undefined
    }
    const finish = (payload: HarmonyBackupPayload) => {
      const text = chunks.join('')
      cleanup()
      if (payload.ok) {
        resolve(text)
      } else if (payload.canceled) {
        resolve(null)
      } else {
        reject(new Error(payload.error || '读取备份文件失败'))
      }
    }
    window.__tizhouBackupStart = () => {
      chunks = []
    }
    window.__tizhouBackupChunk = (chunk: string) => {
      chunks.push(chunk)
    }
    window.__tizhouBackupText = finish
    timer = window.setTimeout(() => {
      cleanup()
      reject(new Error('读取备份超时，请重试'))
    }, 120000)
    try {
      pick.call(bridge)
    } catch (err) {
      cleanup()
      reject(err instanceof Error ? err : new Error('无法打开文件选择器'))
    }
  })
}

/**
 * 判断一个 JSON 是「题库备份」还是「Agent 题库导入」：
 * 备份带进度/文件夹/时间戳/做题统计，走合并恢复；其余走题目追加/回写。
 */
export function looksLikeBackup(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const obj = input as Record<string, unknown>
  if (obj.mode === 'update' || obj.mode === 'replace') return false
  if (Array.isArray(obj.progress) || Array.isArray(obj.folders)) return true
  if (!Array.isArray(obj.banks)) return false
  return obj.banks.some((rawBank) => {
    if (!rawBank || typeof rawBank !== 'object') return false
    const bank = rawBank as Record<string, unknown>
    if (typeof bank.updatedAt === 'number' || typeof bank.createdAt === 'number') {
      return true
    }
    const questions = Array.isArray(bank.questions) ? bank.questions : []
    return questions.some(
      (rawQuestion) =>
        Boolean(rawQuestion) &&
        typeof rawQuestion === 'object' &&
        typeof (rawQuestion as Record<string, unknown>).seenCount === 'number',
    )
  })
}

export function parseBackup(text: string): BackupFile {  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error('文件不是有效的 JSON，请选择题舟导出的备份文件')
  }

  let banksRaw: unknown[] = []
  let folders: Folder[] | undefined
  let progress: PracticeProgress[] | undefined
  let history: AnswerRecord[] | undefined
  let records: PracticeRecord[] | undefined
  let exportedAt = Date.now()

  if (Array.isArray(json)) {
    const first = json[0]
    const firstRecord =
      first && typeof first === 'object' ? (first as Record<string, unknown>) : null
    if (firstRecord && Array.isArray(firstRecord.questions)) {
      banksRaw = json
    } else {
      banksRaw = [{ name: '导入题库', questions: json }]
    }
  } else if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>
    if (Array.isArray(obj.banks)) {
      banksRaw = obj.banks
    } else if (Array.isArray(obj.questions) || Array.isArray(obj.items)) {
      // 兼容 Agent 简写：{ target: { bank }, questions: [...] }
      const target =
        obj.target && typeof obj.target === 'object'
          ? (obj.target as Record<string, unknown>)
          : null
      const name =
        (target && typeof target.bank === 'string' && target.bank.trim()) ||
        (typeof obj.name === 'string' && obj.name.trim()) ||
        '导入题库'
      banksRaw = [
        {
          name,
          questions: Array.isArray(obj.questions) ? obj.questions : obj.items,
        },
      ]
    } else {
      throw new Error('文件格式不正确：未找到题库数据')
    }

    if (typeof obj.exportedAt === 'number') exportedAt = obj.exportedAt
    if (Array.isArray(obj.folders)) {
      folders = sanitizeFolders(
        obj.folders
          .filter(
            (f): f is Folder =>
              Boolean(f) &&
              typeof f === 'object' &&
              typeof (f as Folder).id === 'string' &&
              typeof (f as Folder).name === 'string',
          )
          .map((f) => {
            const folder: Folder = {
              id: f.id,
              name: f.name,
              createdAt: typeof f.createdAt === 'number' ? f.createdAt : Date.now(),
            }
            if (typeof f.parentId === 'string' && f.parentId) folder.parentId = f.parentId
            return folder
          }),
      )
    }
    if (Array.isArray(obj.progress)) {
      progress = obj.progress.filter(
        (p): p is PracticeProgress =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as PracticeProgress).bankId === 'string' &&
          Array.isArray((p as PracticeProgress).queueIds),
      )
    }
    if (Array.isArray(obj.history)) {
      history = obj.history
        .filter(
          (r): r is AnswerRecord =>
            Boolean(r) &&
            typeof r === 'object' &&
            typeof (r as AnswerRecord).id === 'string' &&
            typeof (r as AnswerRecord).bankId === 'string' &&
            typeof (r as AnswerRecord).questionId === 'string' &&
            typeof (r as AnswerRecord).correct === 'boolean' &&
            typeof (r as AnswerRecord).createdAt === 'number',
        )
        .map((r) => ({
          id: r.id,
          bankId: r.bankId,
          questionId: r.questionId,
          mode: r.mode === 'recite' || r.mode === 'exam' ? r.mode : 'answer',
          userAnswer: typeof r.userAnswer === 'string' ? r.userAnswer : '',
          correct: r.correct,
          createdAt: r.createdAt,
        }))
    }
    if (Array.isArray(obj.records)) {
      records = obj.records
        .map((item) => normalizePracticeRecord(item))
        .filter((item): item is PracticeRecord => Boolean(item))
    }
  }

  if (!banksRaw.length) throw new Error('文件里没有题库')
  const banks = banksRaw.map((b) => normalizeBank(b as Partial<Bank>))
  return {
    app: 'tizhou',
    version: 2,
    exportedAt,
    banks,
    folders,
    progress,
    history,
    records,
  }
}

export function mergeBackup(
  currentBanks: Bank[],
  currentFolders: Folder[],
  currentProgress: Record<string, PracticeProgress>,
  currentHistory: AnswerRecord[],
  backup: BackupFile,
  options: ImportOptions = {},
  currentRecords: PracticeRecord[] = [],
): MergeResult {
  const summary: MergeSummary = {
    addedBanks: 0,
    mergedBanks: 0,
    addedQuestions: 0,
    mergedQuestions: 0,
    addedFolders: 0,
    progressUpdated: 0,
    historyAdded: 0,
    recordsAdded: 0,
    totalBanks: 0,
  }

  const idSet = options.bankIds ? new Set(options.bankIds) : null
  const incomingBanks = idSet
    ? backup.banks.filter((b) => idSet.has(b.id))
    : backup.banks
  const incomingIds = new Set(incomingBanks.map((b) => b.id))

  // 只补齐被选中题库真正用到的文件夹（含全部祖先），避免带进无关的空文件夹
  const incomingFolders = backup.folders ?? []
  const usedFolderIds = incomingBanks
    .map((b) => b.folderId)
    .filter((id): id is string => Boolean(id))
  const folderClosure = collectFolderClosure(incomingFolders, usedFolderIds)

  let folders = sanitizeFolders(currentFolders)
  let idMap = new Map<string, string>()
  if (options.mergeFolders !== false) {
    // 按路径身份合并：同路径不同 id 的文件夹复用本地文件夹，incoming bank 的 folderId 随后按 idMap 映射
    const folderMerge = mergeFoldersByPath(
      currentFolders,
      incomingFolders.filter((folder) => folderClosure.has(folder.id)),
    )
    folders = folderMerge.folders
    idMap = folderMerge.idMap
    summary.addedFolders = folderMerge.added
  }

  const bankMap = new Map(currentBanks.map((b) => [b.id, b]))

  for (const raw of incomingBanks) {
    const incoming = normalizeBank(raw)
    const existing = bankMap.get(incoming.id)
    const mappedFolderId = incoming.folderId
      ? idMap.get(incoming.folderId) ?? incoming.folderId
      : undefined

    if (!existing) {
      bankMap.set(incoming.id, { ...incoming, folderId: mappedFolderId })
      summary.addedBanks += 1
      summary.addedQuestions += incoming.questions.length
      continue
    }

    const incomingNewer = incoming.updatedAt > existing.updatedAt
    const incomingQuestions = new Map(incoming.questions.map((q) => [q.id, q]))
    let mergedCount = 0

    const questions = existing.questions.map((q) => {
      const inc = incomingQuestions.get(q.id)
      if (!inc) return q
      mergedCount += 1
      const content = incomingNewer ? contentOf(inc) : {}
      return {
        ...q,
        ...content,
        seenCount: Math.max(q.seenCount, inc.seenCount),
        correctCount: Math.max(q.correctCount, inc.correctCount),
        wrong: q.wrong || inc.wrong,
      }
    })

    const existingIds = new Set(existing.questions.map((q) => q.id))
    const appended = incoming.questions.filter((q) => !existingIds.has(q.id))
    questions.push(...appended)

    summary.mergedBanks += 1
    summary.mergedQuestions += mergedCount
    summary.addedQuestions += appended.length

    bankMap.set(incoming.id, {
      ...existing,
      name: incomingNewer ? incoming.name : existing.name,
      folderId: incomingNewer ? mappedFolderId : existing.folderId,
      updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
      questions,
    })
  }

  const progress: Record<string, PracticeProgress> = { ...currentProgress }
  if (options.includeProgress !== false) {
    for (const p of backup.progress ?? []) {
      if (!incomingIds.has(p.bankId)) continue
      const current = progress[p.bankId]
      if (!current || p.updatedAt > current.updatedAt) {
        progress[p.bankId] = p
        summary.progressUpdated += 1
      }
    }
  }

  const history = currentHistory.slice()
  if (options.includeHistory !== false) {
    const seen = new Set(history.map((record) => record.id))
    for (const record of backup.history ?? []) {
      if (!incomingIds.has(record.bankId) || seen.has(record.id)) continue
      seen.add(record.id)
      history.push(record)
      summary.historyAdded += 1
    }
    if (summary.historyAdded) history.sort((a, b) => a.createdAt - b.createdAt)
  }

  const records = currentRecords.slice()
  if (options.includeHistory !== false) {
    const seenRecords = new Set(records.map((record) => record.id))
    for (const record of backup.records ?? []) {
      if (!incomingIds.has(record.bankId) || seenRecords.has(record.id)) continue
      seenRecords.add(record.id)
      records.push(record)
      summary.recordsAdded += 1
    }
    if (summary.recordsAdded) records.sort((a, b) => b.finishedAt - a.finishedAt)
  }

  return {
    banks: Array.from(bankMap.values()),
    folders,
    progress,
    history,
    records,
    summary,
  }
}
