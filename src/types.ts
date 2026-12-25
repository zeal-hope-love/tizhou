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
  /** 父文件夹 id；不填表示顶级文件夹 */
  parentId?: string
}

/** 左右滑动切题的触发距离档位：短（灵敏）/ 中 / 长（稳重） */
export type SwipeDistance = 'short' | 'medium' | 'long'

export interface AppSettings {
  /** 桌面版本地 Agent 接口是否启用（默认开启） */
  agentEnabled: boolean
  /** 答题练习中，单选/判断题选中后是否立即判分（默认开启） */
  instantJudge: boolean
  /** 答题练习中，答对后是否自动跳到下一题（默认开启） */
  autoNextOnCorrect: boolean
  /** 左右滑动切题的距离档位（默认短） */
  swipeDistance: SwipeDistance
  /** 答题反馈的震动反馈是否启用（默认开启） */
  hapticsEnabled: boolean
  /** 局域网同步总开关（默认关闭） */
  syncEnabled: boolean
  /** 专注模式：切换为黑白配色，弱化装饰性色彩（默认关闭） */
  focusMode: boolean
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
  /** 答题/背题练习中途退出时保存的作答现场，用于“继续上次”完整恢复 */
  practice?: PracticeSessionState
  /** 这次进度来自「错题再练」时，记下原练习记录 id，继续时仍算同一分支 */
  parentRecordId?: string
}

export type QuestionPhase = 'answering' | 'selfgrade' | 'revealed'

/** 同一题在本次练习里的作答现场：切走或退出再回来时原样恢复 */
export interface QuestionRun {
  selected: string
  multiSel: string[]
  input: string
  phase: QuestionPhase
  answered: boolean
  correctFlag: boolean
}

/** 一次答题/背题练习的现场快照，随 PracticeProgress 一起持久化 */
export interface PracticeSessionState {
  runs: Record<string, QuestionRun>
  visited: Record<string, true>
  outcomes: Record<string, boolean>
  stats: { done: number; correct: number }
  hideAnswer: boolean
  /** 每题打乱后的选项原始 key 顺序，保证继续练习时选项和已选答案仍然对应 */
  optionOrders: Record<string, string[]>
  /** 本轮累计用时（秒），继续练习时接着累计 */
  elapsedSeconds?: number
}

/** 练习记录里一道题的结果：答对 / 答错 / 看过答案 / 未答 */
export type RecordItemStatus = 'correct' | 'wrong' | 'viewed' | 'skipped'

export interface PracticeRecordItem {
  questionId: string
  /** 本轮第几题（从 1 开始，按本轮出题顺序） */
  number: number
  status: RecordItemStatus
  /** 用户作答：选择题为原始选项 key（如 A、AC），填空/简答为原文，未作答为空串 */
  userAnswer: string
}

/** 一轮答题 / 背题 / 模拟考试的练习记录：每完成一轮保存一条，随时可回看 */
export interface PracticeRecord {
  id: string
  bankId: string
  mode: 'answer' | 'recite' | 'exam'
  startedAt: number
  finishedAt: number
  /** 本轮用时（秒） */
  duration: number
  /** 本轮使用的练习配置（mode 与最终模式一致） */
  config: PracticeConfig
  items: PracticeRecordItem[]
  /** 由「错题再练」产生时，指向原练习记录 id（从原练习分支出来） */
  parentRecordId?: string
}

/** 新建练习记录时的草稿，id 与 bankId 由 App 统一补上 */
export type PracticeRecordDraft = Omit<PracticeRecord, 'id' | 'bankId'>

/** 打开练习记录详情时使用的筛选项 */
export type RecordFilter = 'all' | 'correct' | 'wrong' | 'viewed' | 'skipped'

/** 答题记录中的一次作答：每提交一次答案记一条，用于错题分析和学习回顾 */
export interface AnswerRecord {
  id: string
  bankId: string
  questionId: string
  mode: 'answer' | 'recite' | 'exam'
  userAnswer: string
  correct: boolean
  createdAt: number
}

export type View =
  | { name: 'banks' }
  | { name: 'folder'; folderId: string }
  | { name: 'bank'; bankId: string }
  | { name: 'bankRecords'; bankId: string }
  | { name: 'bankQuestions'; bankId: string }
  | { name: 'import'; bankId?: string }
  | {
      name: 'practice'
      bankId: string
      config: PracticeConfig
      /** 直接指定本轮题目（错题再练用），不再按 config.scope 取题 */
      queueIds?: string[]
      /** 从某条练习记录分支出来（错题再练） */
      branch?: { parentRecordId: string }
      resume?: {
        queueIds: string[]
        index: number
        /** 接着原来那条练习记录继续（不新建重复记录） */
        recordId?: string
        answers?: Record<string, string>
        remainingSeconds?: number
        practice?: PracticeSessionState
      }
    }
  | {
      name: 'record'
      bankId: string
      recordId: string
      filter?: RecordFilter
      /** 从练习记录列表进入时回退到该列表，其余入口回退到题库详情 */
      from?: 'bankRecords'
    }
  | { name: 'me' }
  | { name: 'connect' }
  | { name: 'settings' }
  | { name: 'about' }
