import type { AISettings, Bank, Folder, PracticeProgress, Question } from '../types'
import { normalizeBank } from '../storage'

export interface BackupFile {
  app: 'tizhou'
  version: 1
  exportedAt: number
  banks: Bank[]
  folders?: Folder[]
  settings?: Partial<Omit<AISettings, 'apiKey'>>
  theme?: 'light' | 'dark'
  progress?: PracticeProgress[]
}

export interface MergeSummary {
  addedBanks: number
  mergedBanks: number
  addedQuestions: number
  mergedQuestions: number
  addedFolders: number
  progressUpdated: number
  totalBanks: number
}

export interface MergeResult {
  banks: Bank[]
  folders: Folder[]
  progress: Record<string, PracticeProgress>
  summary: MergeSummary
  settings?: Partial<AISettings>
}

const CONTENT_KEYS = [
  'type',
  'stem',
  'options',
  'answer',
  'explanation',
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
    aiGenerated: q.aiGenerated,
  }
}

export function buildBackup(
  banks: Bank[],
  folders: Folder[],
  settings: AISettings,
  theme: 'light' | 'dark',
  progress: Record<string, PracticeProgress>,
): BackupFile {
  return {
    app: 'tizhou',
    version: 1,
    exportedAt: Date.now(),
    banks,
    folders,
    settings: {
      baseUrl: settings.baseUrl,
      model: settings.model,
      batchSize: settings.batchSize,
    },
    theme,
    progress: Object.values(progress),
  }
}

export function downloadBackup(backup: BackupFile): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const name = `题舟备份-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate(),
  )}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export function parseBackup(text: string): BackupFile {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error('文件不是有效的 JSON，请选择题舟导出的备份文件')
  }

  let banksRaw: unknown[] = []
  let folders: Folder[] | undefined
  let settings: Partial<AISettings> | undefined
  let theme: 'light' | 'dark' | undefined
  let progress: PracticeProgress[] | undefined
  let exportedAt = Date.now()

  if (Array.isArray(json)) {
    banksRaw = json
  } else if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>
    if (Array.isArray(obj.banks)) {
      banksRaw = obj.banks
      if (typeof obj.exportedAt === 'number') exportedAt = obj.exportedAt
      if (Array.isArray(obj.folders)) {
        folders = obj.folders
          .filter(
            (f): f is Folder =>
              Boolean(f) &&
              typeof f === 'object' &&
              typeof (f as Folder).id === 'string' &&
              typeof (f as Folder).name === 'string',
          )
          .map((f) => ({
            id: f.id,
            name: f.name,
            createdAt: typeof f.createdAt === 'number' ? f.createdAt : Date.now(),
          }))
      }
      if (obj.settings && typeof obj.settings === 'object') {
        const s = obj.settings as Record<string, unknown>
        settings = {
          baseUrl: typeof s.baseUrl === 'string' ? s.baseUrl : undefined,
          model: typeof s.model === 'string' ? s.model : undefined,
          batchSize: typeof s.batchSize === 'number' ? s.batchSize : undefined,
        }
      }
      if (obj.theme === 'light' || obj.theme === 'dark') theme = obj.theme
      if (Array.isArray(obj.progress)) {
        progress = obj.progress.filter(
          (p): p is PracticeProgress =>
            Boolean(p) &&
            typeof p === 'object' &&
            typeof (p as PracticeProgress).bankId === 'string' &&
            Array.isArray((p as PracticeProgress).queueIds),
        )
      }
    } else if ('questions' in obj && typeof obj.name === 'string') {
      banksRaw = [obj]
    } else {
      throw new Error('备份文件格式不正确：未找到题库数据')
    }
  }

  if (!banksRaw.length) throw new Error('备份文件里没有题库')
  const banks = banksRaw.map((b) => normalizeBank(b as Partial<Bank>))
  return {
    app: 'tizhou',
    version: 1,
    exportedAt,
    banks,
    folders,
    settings,
    theme,
    progress,
  }
}

export function mergeBackup(
  currentBanks: Bank[],
  currentFolders: Folder[],
  currentProgress: Record<string, PracticeProgress>,
  backup: BackupFile,
): MergeResult {
  const summary: MergeSummary = {
    addedBanks: 0,
    mergedBanks: 0,
    addedQuestions: 0,
    mergedQuestions: 0,
    addedFolders: 0,
    progressUpdated: 0,
    totalBanks: 0,
  }

  const folderMap = new Map(currentFolders.map((f) => [f.id, f]))
  for (const folder of backup.folders ?? []) {
    if (!folderMap.has(folder.id)) {
      folderMap.set(folder.id, folder)
      summary.addedFolders += 1
    }
  }

  const bankMap = new Map(currentBanks.map((b) => [b.id, b]))

  for (const raw of backup.banks) {
    const incoming = normalizeBank(raw)
    const existing = bankMap.get(incoming.id)

    if (!existing) {
      bankMap.set(incoming.id, incoming)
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
      folderId: incomingNewer ? incoming.folderId : existing.folderId,
      updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
      questions,
    })
  }

  const progress: Record<string, PracticeProgress> = { ...currentProgress }
  for (const p of backup.progress ?? []) {
    const current = progress[p.bankId]
    if (!current || p.updatedAt > current.updatedAt) {
      progress[p.bankId] = p
      summary.progressUpdated += 1
    }
  }

  return {
    banks: Array.from(bankMap.values()),
    folders: Array.from(folderMap.values()),
    progress,
    summary,
    settings: backup.settings,
  }
}
