import type {
  AnswerRecord,
  AppSettings,
  Bank,
  Folder,
  PracticeProgress,
  PracticeRecord,
  Question,
} from './types'
import { createDemoBank } from './data/demo'
import { normalizePracticeRecord } from './lib/records'
import { sanitizeFolders } from './lib/folders'

const BANKS_KEY = 'tizhou.banks.v1'
const SETTINGS_KEY = 'tizhou.settings.v1'
/** 迁移标记：写过一次新版设置后，就不再拿「旧默认快照」去覆盖用户的选择 */
const SETTINGS_MIGRATED_KEY = 'tizhou.settings.v1.migrated'
const PROGRESS_KEY = 'tizhou.progress.v1'
const FOLDERS_KEY = 'tizhou.folders.v1'
const HISTORY_KEY = 'tizhou.history.v1'
const RECORDS_KEY = 'tizhou.records.v1'

export const DEFAULT_SETTINGS: AppSettings = {
  agentEnabled: true,
  instantJudge: true,
  autoNextOnCorrect: true,
  swipeDistance: 'short',
  hapticsEnabled: true,
  syncEnabled: false,
  focusMode: false,
}

/**
 * 旧版本把 DEFAULT_SETTINGS 原样写进 localStorage，所以老用户盘里躺着的是
 * 「上一版的默认值」而不是「用户亲自选的」。升级到 1.6.0 时，如果整份设置
 * 恰好等于旧默认快照，就认为用户从未改过，按新默认处理（答对自动下一题 = 开）。
 * 只要用户动过任意一项，就不动他的选择。
 */
const LEGACY_DEFAULT_SETTINGS: AppSettings = {
  agentEnabled: true,
  instantJudge: true,
  autoNextOnCorrect: false,
  swipeDistance: 'short',
  hapticsEnabled: true,
  syncEnabled: false,
  focusMode: false,
}

function isLegacyDefaultSettings(value: AppSettings): boolean {
  return (
    value.agentEnabled === LEGACY_DEFAULT_SETTINGS.agentEnabled &&
    value.instantJudge === LEGACY_DEFAULT_SETTINGS.instantJudge &&
    value.autoNextOnCorrect === LEGACY_DEFAULT_SETTINGS.autoNextOnCorrect &&
    value.swipeDistance === LEGACY_DEFAULT_SETTINGS.swipeDistance &&
    value.hapticsEnabled === LEGACY_DEFAULT_SETTINGS.hapticsEnabled &&
    value.syncEnabled === LEGACY_DEFAULT_SETTINGS.syncEnabled &&
    value.focusMode === LEGACY_DEFAULT_SETTINGS.focusMode
  )
}

export function normalizeQuestion(raw: Partial<Question>): Question {
  return {
    id: raw.id ?? `${Math.random().toString(36).slice(2)}`,
    type: raw.type ?? 'single',
    stem: raw.stem ?? '',
    options: Array.isArray(raw.options)
      ? raw.options.map((o) => ({ key: String(o.key), text: String(o.text) }))
      : [],
    answer: raw.answer ?? '',
    explanation: raw.explanation ?? '',
    tip: raw.tip ?? '',
    aiGenerated: Boolean(raw.aiGenerated),
    seenCount: raw.seenCount ?? 0,
    correctCount: raw.correctCount ?? 0,
    wrong: Boolean(raw.wrong),
  }
}

export function normalizeBank(raw: Partial<Bank>): Bank {
  return {
    id: raw.id ?? `${Math.random().toString(36).slice(2)}`,
    name: raw.name ?? '未命名题库',
    createdAt: raw.createdAt ?? Date.now(),
    updatedAt: raw.updatedAt ?? Date.now(),
    folderId: typeof raw.folderId === 'string' && raw.folderId ? raw.folderId : undefined,
    questions: Array.isArray(raw.questions)
      ? raw.questions.map(normalizeQuestion)
      : [],
  }
}

export function loadBanks(): Bank[] {
  try {
    const raw = localStorage.getItem(BANKS_KEY)
    if (!raw) {
      const demo = [createDemoBank()]
      localStorage.setItem(BANKS_KEY, JSON.stringify(demo))
      return demo
    }
    const parsed = JSON.parse(raw) as Partial<Bank>[]
    if (!Array.isArray(parsed)) return []
    return parsed.map(normalizeBank)
  } catch {
    return []
  }
}

export function saveBanks(banks: Bank[]): void {
  try {
    localStorage.setItem(BANKS_KEY, JSON.stringify(banks))
  } catch {
    // 存储空间不足时静默失败，页面内数据仍然可用
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    // 旧版本留下的 AI 接口字段直接忽略，只读取当前有效设置
    const settings: AppSettings = {
      agentEnabled: parsed.agentEnabled !== false,
      instantJudge: parsed.instantJudge !== false,
      // 默认开启：老数据里没有这个字段时也按「开」处理，只有显式关掉才保持关
      autoNextOnCorrect: parsed.autoNextOnCorrect !== false,
      swipeDistance:
        parsed.swipeDistance === 'medium' || parsed.swipeDistance === 'long'
          ? parsed.swipeDistance
          : 'short',
      hapticsEnabled: parsed.hapticsEnabled !== false,
      syncEnabled: parsed.syncEnabled === true,
      focusMode: parsed.focusMode === true,
    }
    // 盘里那份恰好是上一版默认值、且还没迁移过 → 用户没改过，跟随新默认。
    // 迁移只做一次：之后用户再手动关掉，也不会被再次覆盖成「开」。
    const migrated = localStorage.getItem(SETTINGS_MIGRATED_KEY) === '1'
    if (!migrated && isLegacyDefaultSettings(settings)) {
      localStorage.setItem(SETTINGS_MIGRATED_KEY, '1')
      return { ...DEFAULT_SETTINGS }
    }
    if (!migrated) localStorage.setItem(SETTINGS_MIGRATED_KEY, '1')
    return settings
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
    localStorage.setItem(SETTINGS_MIGRATED_KEY, '1')
  } catch {
    // ignore
  }
}

export function loadProgress(): Record<string, PracticeProgress> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, PracticeProgress>
    if (!parsed || typeof parsed !== 'object') return {}
    return parsed
  } catch {
    return {}
  }
}

export function saveProgress(progress: Record<string, PracticeProgress>): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress))
  } catch {
    // ignore
  }
}

export function loadFolders(): Folder[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Folder[]
    if (!Array.isArray(parsed)) return []
    return sanitizeFolders(
      parsed
        .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
        .map((f) => ({
          id: f.id,
          name: f.name,
          createdAt: f.createdAt ?? Date.now(),
          ...(typeof f.parentId === 'string' && f.parentId ? { parentId: f.parentId } : {}),
        })),
    )
  } catch {
    return []
  }
}

export function saveFolders(folders: Folder[]): void {
  try {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders))
  } catch {
    // ignore
  }
}

export function loadHistory(): AnswerRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AnswerRecord[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (r) =>
          Boolean(r) &&
          typeof r.id === 'string' &&
          typeof r.bankId === 'string' &&
          typeof r.questionId === 'string' &&
          typeof r.correct === 'boolean' &&
          typeof r.createdAt === 'number',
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
  } catch {
    return []
  }
}

export function saveHistory(history: AnswerRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
  } catch {
    // ignore
  }
}

export function loadRecords(): PracticeRecord[] {
  try {
    const raw = localStorage.getItem(RECORDS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((item) => normalizePracticeRecord(item))
      .filter((record): record is PracticeRecord => Boolean(record))
  } catch {
    return []
  }
}

export function saveRecords(records: PracticeRecord[]): void {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records))
  } catch {
    // ignore
  }
}

export function clearAllData(): void {
  localStorage.removeItem(BANKS_KEY)
  localStorage.removeItem(SETTINGS_KEY)
  localStorage.removeItem(PROGRESS_KEY)
  localStorage.removeItem(FOLDERS_KEY)
  localStorage.removeItem(HISTORY_KEY)
  localStorage.removeItem(RECORDS_KEY)
  localStorage.removeItem('tizhou.browseOrder.v1')
}
