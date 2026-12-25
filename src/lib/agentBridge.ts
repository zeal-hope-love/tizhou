import { getAgentHelp } from './agentHelp'

export interface AgentBridgeHandlers {
  /** 题库列表（含题量），供 Agent 定位目标题库 */
  listBanks: () => unknown
  /** 单个题库的题目列表，带 id 与指纹，供 Agent 检查答案 */
  listQuestions: (bankId: string, options: { limit: number; offset: number }) => unknown
  /** 向题库追加题目；payload 可以是单题、题目数组或 { questions: [...] } */
  addQuestions: (bankId: string, payload: unknown) => unknown
  /** 修改单题的题型 / 题干 / 选项 / 答案 / 解析 / 记忆技巧 */
  updateQuestion: (bankId: string, questionId: string, patch: unknown) => unknown
  /** 删除一道或多道题目 */
  deleteQuestions: (bankId: string, ids: string[]) => unknown
  /** 当前正在做的题：当前题目、模式与本次队列状态 */
  getCurrent: () => unknown
  /** 所有题库的答题记录与答题统计 */
  listProgress: () => unknown
  /** 答题记录：当前进度 + 逐次作答的统一入口 */
  listRecords: (options: {
    limit: number
    offset: number
    bankId?: string
    questionId?: string
    wrongOnly?: boolean
  }) => unknown
  /** 逐次作答，支持按题库、题目与错题筛选 */
  listHistory: (options: {
    limit: number
    offset: number
    bankId?: string
    questionId?: string
    wrongOnly?: boolean
  }) => unknown
  /** 接收 Agent 的导入 / 回写请求 */
  importQuestions: (payload: unknown) => unknown
  /** 删除题库，供 Agent 清理测试数据 */
  deleteBank: (bankId: string) => unknown
  /** 文件夹（分类）列表 */
  listFolders: () => unknown
  /** 新建文件夹；parentId 可选，表示在该文件夹下新建子文件夹 */
  createFolder: (name: string, parentId?: string | null) => unknown
  /** 重命名文件夹 */
  renameFolder: (id: string, name: string) => unknown
  /** 删除文件夹（其中题库回到根目录） */
  deleteFolder: (id: string) => unknown
  /** 把题库放进文件夹；folderId 为 null 表示移出到根目录 */
  moveBankToFolder: (bankId: string, folderId: string | null) => unknown
  /** 移动文件夹：parentId 为 null 表示移到顶级 */
  moveFolder: (id: string, parentId: string | null) => unknown
  /** 每轮练习记录（含错题再练分支） */
  listPracticeRecords: (options: {
    limit: number
    offset: number
    bankId?: string
    mode?: string
  }) => unknown
  /** 单条练习记录详情（逐题结果） */
  getPracticeRecord: (id: string) => unknown
  /** 从一条练习记录的错题创建一条「错题再练」分支记录 */
  createWrongReplay: (recordId: string) => unknown
  /** 删除一条练习记录 */
  deletePracticeRecord: (id: string) => unknown
}

function dispatch(
  action: string,
  payload: unknown,
  handlers: AgentBridgeHandlers,
): unknown {
  if (action === 'help.get') return getAgentHelp()
  if (action === 'banks.list') return handlers.listBanks()
  if (action === 'questions.list') {
    const record =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>)
        : {}
    return handlers.listQuestions(String(record.bankId ?? ''), {
      limit: Number(record.limit ?? 500),
      offset: Number(record.offset ?? 0),
    })
  }
  if (action === 'practice.current') return handlers.getCurrent()
  if (action === 'progress.list') return handlers.listProgress()
  if (action === 'records.list') {
    const record =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>)
        : {}
    return handlers.listRecords({
      limit: Number(record.limit ?? 200),
      offset: Number(record.offset ?? 0),
      bankId:
        typeof record.bankId === 'string' && record.bankId ? record.bankId : undefined,
      questionId:
        typeof record.questionId === 'string' && record.questionId
          ? record.questionId
          : undefined,
      wrongOnly: record.wrongOnly === true,
    })
  }
  if (action === 'history.list') {
    const record =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>)
        : {}
    return handlers.listHistory({
      limit: Number(record.limit ?? 200),
      offset: Number(record.offset ?? 0),
      bankId:
        typeof record.bankId === 'string' && record.bankId ? record.bankId : undefined,
      questionId:
        typeof record.questionId === 'string' && record.questionId
          ? record.questionId
          : undefined,
      wrongOnly: record.wrongOnly === true,
    })
  }
  if (action === 'folders.list') return handlers.listFolders()
  if (action === 'folder.create') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const parentId =
      typeof record.parentId === 'string' && record.parentId ? record.parentId : null
    return handlers.createFolder(String(record.name ?? ''), parentId)
  }
  if (action === 'folder.rename') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    return handlers.renameFolder(String(record.id ?? ''), String(record.name ?? ''))
  }
  if (action === 'folder.delete') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    return handlers.deleteFolder(String(record.id ?? ''))
  }
  if (action === 'bank.moveFolder') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const raw = record.folderId
    return handlers.moveBankToFolder(
      String(record.bankId ?? ''),
      typeof raw === 'string' && raw ? raw : null,
    )
  }
  if (action === 'folder.move') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const raw = record.parentId
    return handlers.moveFolder(
      String(record.id ?? ''),
      typeof raw === 'string' && raw ? raw : null,
    )
  }
  if (action === 'practiceRecords.list') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    return handlers.listPracticeRecords({
      limit: Number(record.limit ?? 200),
      offset: Number(record.offset ?? 0),
      bankId: typeof record.bankId === 'string' && record.bankId ? record.bankId : undefined,
      mode: typeof record.mode === 'string' && record.mode ? record.mode : undefined,
    })
  }
  if (action === 'practiceRecords.get') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    return handlers.getPracticeRecord(String(record.id ?? ''))
  }
  if (action === 'practiceRecords.wrongReplay') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    return handlers.createWrongReplay(String(record.id ?? record.recordId ?? ''))
  }
  if (action === 'practiceRecords.delete') {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    return handlers.deletePracticeRecord(String(record.id ?? ''))
  }
  if (action === 'bank.import') return handlers.importQuestions(payload)
  if (action === 'question.add') {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const raw = record.payload ?? record.questions ?? record.question ?? payload
    return handlers.addQuestions(String(record.bankId ?? ''), raw)
  }
  if (action === 'question.update') {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const rawPatch = record.patch ?? record.question ?? record
    return handlers.updateQuestion(
      String(record.bankId ?? ''),
      String(record.questionId ?? record.id ?? ''),
      rawPatch,
    )
  }
  if (action === 'question.delete') {
    const record =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const rawIds =
      record.ids ?? (record.questionId ? [record.questionId] : record.id ? [record.id] : [])
    const ids = Array.isArray(rawIds)
      ? rawIds.map((item) => String(item)).filter(Boolean)
      : []
    return handlers.deleteQuestions(String(record.bankId ?? ''), ids)
  }
  if (action === 'bank.delete') {
    const record =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>)
        : {}
    return handlers.deleteBank(String(record.bankId ?? ''))
  }
  throw new Error(`未知操作：${action}`)
}

/**
 * 桌面端：主进程收到本地 HTTP 请求后通过 IPC 转到页面里执行。
 * 鸿蒙端：ArkTS 壳收到局域网 HTTP 请求后通过 runJavaScript 调用页面全局函数。
 * 两端的题库数据都只由渲染进程读写 localStorage。
 */
export function installAgentBridge(handlers: AgentBridgeHandlers): () => void {
  const disposers: Array<() => void> = []

  const desktop = window.tizhouDesktop
  if (desktop?.onAgentRequest && desktop.agentResponse) {
    disposers.push(
      desktop.onAgentRequest((request) => {
        const respond = (result: AgentBridgeResponse) => {
          desktop.agentResponse?.(request.id, result)
        }
        try {
          const data = dispatch(request.action, request.payload, handlers)
          respond({ ok: true, data: data ?? null })
        } catch (err) {
          respond({ ok: false, error: err instanceof Error ? err.message : String(err) })
        }
      }),
    )
  }

  if (window.tizhouHarmony) {
    let action = ''
    let metaText = '{}'
    let bodyText = ''

    const begin = (nextAction: string, metaJson: string) => {
      action = nextAction
      metaText = metaJson || '{}'
      bodyText = ''
    }
    const chunk = (text: string) => {
      bodyText += text
    }
    const run = (): string => {
      try {
        let payload: unknown = JSON.parse(metaText || '{}')
        if (action === 'bank.import') {
          payload = JSON.parse(bodyText || '{}')
        } else if (action === 'question.add' || action === 'question.update') {
          // 鸿蒙端：元信息（bankId / questionId）在 meta，题目内容在 body，合并后交给 dispatch
          const meta = JSON.parse(metaText || '{}') as Record<string, unknown>
          const body = JSON.parse(bodyText || '{}')
          if (Array.isArray(body)) {
            payload = { ...meta, questions: body }
          } else if (body && typeof body === 'object') {
            payload = { ...meta, ...(body as Record<string, unknown>) }
          } else {
            payload = body
          }
        }
        const data = dispatch(action, payload, handlers)
        // 与桌面主进程保持同一响应结构：字段平铺在顶层
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          return JSON.stringify({ ok: true, ...(data as Record<string, unknown>) })
        }
        return JSON.stringify({ ok: true, data: data ?? null })
      } catch (err) {
        return JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    window.__tizhouAgentBegin = begin
    window.__tizhouAgentChunk = chunk
    window.__tizhouAgentRun = run

    disposers.push(() => {
      if (window.__tizhouAgentBegin === begin) window.__tizhouAgentBegin = undefined
      if (window.__tizhouAgentChunk === chunk) window.__tizhouAgentChunk = undefined
      if (window.__tizhouAgentRun === run) window.__tizhouAgentRun = undefined
    })
  }

  return () => {
    for (const dispose of disposers) dispose()
  }
}
