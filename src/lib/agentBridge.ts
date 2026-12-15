export interface AgentBridgeHandlers {
  /** 题库列表（含题量），供 Agent 定位目标题库 */
  listBanks: () => unknown
  /** 单个题库的题目列表，带 id 与指纹，供 Agent 检查答案 */
  listQuestions: (bankId: string, options: { limit: number; offset: number }) => unknown
  /** 接收 Agent 的导入 / 回写请求 */
  importQuestions: (payload: unknown) => unknown
}

function dispatch(
  action: string,
  payload: unknown,
  handlers: AgentBridgeHandlers,
): unknown {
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
  if (action === 'bank.import') return handlers.importQuestions(payload)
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
        const payload =
          action === 'bank.import'
            ? JSON.parse(bodyText || '{}')
            : JSON.parse(metaText || '{}')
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
