export type QType = 'single' | 'multiple' | 'judge' | 'fill' | 'short'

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
}

export interface Question extends QuestionDraft {
  id: string
  aiGenerated: boolean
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

export interface AISettings {
  baseUrl: string
  apiKey: string
  model: string
  batchSize: number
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
