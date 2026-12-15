import type { AppSettings, Bank, Folder, PracticeProgress, Question } from './types'
import { createDemoBank } from './data/demo'

const BANKS_KEY = 'tizhou.banks.v1'
const SETTINGS_KEY = 'tizhou.settings.v1'
const PROGRESS_KEY = 'tizhou.progress.v1'
const FOLDERS_KEY = 'tizhou.folders.v1'

export const DEFAULT_SETTINGS: AppSettings = {
  agentEnabled: true,
  instantJudge: true,
  syncEnabled: false,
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
    return {
      agentEnabled: parsed.agentEnabled !== false,
      instantJudge: parsed.instantJudge !== false,
      syncEnabled: parsed.syncEnabled === true,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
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
    return parsed
      .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
      .map((f) => ({
        id: f.id,
        name: f.name,
        createdAt: f.createdAt ?? Date.now(),
      }))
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

export function clearAllData(): void {
  localStorage.removeItem(BANKS_KEY)
  localStorage.removeItem(SETTINGS_KEY)
  localStorage.removeItem(PROGRESS_KEY)
  localStorage.removeItem(FOLDERS_KEY)
}
