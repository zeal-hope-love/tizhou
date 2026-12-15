export type QType = 'single' | 'multiple' | 'judge' | 'fill' | 'short'

/** 主题偏好：跟随系统 / 浅色 / 深色 */
export type ThemeMode = 'light' | 'dark' | 'system'

export interface QOption {
  key: string
  text: string
}

export interface QuestionDraft {
  type: QType
  stem: string
  options: QOption[]
  answer: string
  explanation: string
  /** 记忆技巧，可由 Agent 生成，也可以手动补充 */
  tip?: string
}

export interface Question extends QuestionDraft {
  id: string
  aiGenerated: boolean
  tip: string
  seenCount: number
  correctCount: number
  wrong: boolean
}

export interface Bank {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  folderId?: string
  questions: Question[]
}

export interface Folder {
  id: string
  name: string
  createdAt: number
}

export interface AppSettings {
  /** 桌面版本地 Agent 接口是否启用（默认开启） */
  agentEnabled: boolean
  /** 答题练习中，单选/判断题选中后是否立即判分（默认开启） */
  instantJudge: boolean
  /** 局域网同步总开关（默认关闭） */
  syncEnabled: boolean
}

export interface PracticeConfig {
  mode: 'answer' | 'recite' | 'exam'
  order: 'seq' | 'random'
  scope: 'all' | 'unseen' | 'wrong'
  shuffleOptions: boolean
  examCount: number
  examMinutes: number
}

export interface PracticeProgress {
  bankId: string
  mode: 'answer' | 'recite' | 'exam'
  config: PracticeConfig
  queueIds: string[]
  index: number
  updatedAt: number
  answers?: Record<string, string>
  remainingSeconds?: number
}

export type View =
  | { name: 'banks' }
  | { name: 'bank'; bankId: string }
  | { name: 'import'; bankId?: string }
  | {
      name: 'practice'
      bankId: string
      config: PracticeConfig
      resume?: {
        queueIds: string[]
        index: number
        answers?: Record<string, string>
        remainingSeconds?: number
      }
    }
  | { name: 'settings' }
  | { name: 'sync' }
  | { name: 'about' }
