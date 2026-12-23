# Agent 活动与连接显示设计

日期：2026-12-22 · 状态：已实现（桌面端 + 鸿蒙端）

## 背景（先回答「同时可以连几个 Agent」）

- 现在的 Agent 接口是 **Token 认证的本地 HTTP API**：没有握手、会话、连接表。每个请求独立处理。
- 同一个 Token 可以被任意多个 Agent / 进程同时使用，**没有连接数上限**；并发请求各自独立，互不影响。
- 应用现在**看不到**谁在调用、最近有没有调用；`agentStatus()` 只有 enabled / port / token / url / error。
- 因此「有没有连上」只能看它有没有发过请求：把「最近 2 分钟内有请求」定义为在线。

## 目标

- 在「互联 → Agent 接口」里显示 Agent 活动面板：最近活跃的 Agent 列表（名称、在线点、最近活跃时间、操作次数）。
- 点一个 Agent 能看到它的操作历史：时间、中文动作、成败、耗时。
- 概览：当前在线数、总操作数；无记录时提示去复制引导语。
- 只记录 方法 + 路径 + 结果，不记录请求体、不记录 Token。

## 身份约定

- 可选请求头 `X-Tizhou-Agent: <名称>`（最多 60 字符）→ 显示名。
- 可选请求头 `X-Tizhou-Model: <模型名>`（最多 60 字符）→ 面板里显示为名称下方的小标签，列表与详情都能看到；缺省时只显示名称。
- 没有这个头就用 `User-Agent` 作为显示名；都没有 → 「未知 Agent」。
- 分组 key：有自定义头 → `name:<小写名称>`；否则 `ua:<User-Agent>`。
- 在「复制给 AI 的引导语」里加一句：`请求头请带 X-Tizhou-Agent: <你的名字>，方便在题舟的 Agent 活动里显示你。`
- docs/agent-skill/SKILL.md 的「连接题舟」里也写一句这个可选头。

## 数据模型（桌面：electron/agentServer.cjs）

```ts
interface AgentActivityEvent {
  id: string; at: number; agentKey: string; agent: string;
  method: string; path: string; action: string;
  ok: boolean; status: number; durationMs: number;
}
interface AgentActivityAgent {
  key: string; name: string; userAgent?: string;
  firstAt: number; lastAt: number; total: number; okCount: number; failCount: number;
  lastAction: string; online: boolean;
}
interface AgentActivitySnapshot {
  supported: boolean; agents: AgentActivityAgent[]; events: AgentActivityEvent[];
  activeCount: number; windowMs: number;
}
```

- 活动存在 createAgentServer 的闭包里：`{ agents: Map<key, AgentActivityAgent>, events: AgentActivityEvent[] }`；并提供同结构 JSON 持久化到 `userDataDir/agent-activity.json`（启动时读，写入去抖 500ms）。
- 上限：events 300 条（保最近）、agents 30 个（按 lastAt 淘汰）。
- `describeAction(method, path)`：中文化动作，如 `GET /api/agent/ping` → 确认连接、`GET /api/agent/banks` → 查看题库列表、`POST /api/agent/import` → 写入题库、`GET /api/agent/banks/:id/questions` → 读取题目、`GET /api/agent/current` → 查看当前题目、`GET /api/agent/folders` → 查看文件夹 …。未命中给 `${method} ${path}`。
- 记录点：`handleHttp` 一开始创建 `startedAt = Date.now()`，在拿到 pathname 后给 `res` 挂 `res.__tizhouAgentActivity = (status, body) => ...`；`sendJson` 末尾调用它（有则调，try/catch 吞错）。`ok = status < 400 && body?.ok !== false`，`durationMs = Date.now() - startedAt`。
- `createAgentServer` 返回对象新增：`activity(limit = 200)`（snapshot：agents 按 lastAt 倒序含 online=now-lastAt<=120000、events 最新在前截断；activeCount）与 `clearActivity()`（清空内存+文件）。

## IPC 与类型

- electron/main.cjs：`ipcMain.handle('tizhou:agent-activity', (_e, limit) => agentServer ? agentServer.activity(limit) : { supported:false, agents:[], events:[], activeCount:0, windowMs:120000 })`；`ipcMain.handle('tizhou:agent-activity-clear', () => agentServer ? agentServer.clearActivity() : ...)`。
- electron/preload.cjs：`agentActivity: (limit) => ipcRenderer.invoke('tizhou:agent-activity', limit)`；`agentActivityClear: () => ipcRenderer.invoke('tizhou:agent-activity-clear')`。
- src/env.d.ts：加 `AgentActivityEvent` / `AgentActivityAgent` / `AgentActivitySnapshot` 全局接口类型；window.tizhouDesktop 加 `agentActivity?: (limit?: number) => Promise<AgentActivitySnapshot>`、`agentActivityClear?: () => Promise<AgentActivitySnapshot>`。

## UI（src/components/AgentActivityPanel.tsx + ConnectPage Agent tab + styles.css）

- 新组件 `AgentActivityPanel`，在 `window.tizhouDesktop?.agentActivity` 或 `window.tizhouHarmony?.agentActivity` 存在时渲染（桌面 / 鸿蒙都支持）。
- 3 秒轮询：桌面用 `window.tizhouDesktop.agentActivity(200)`，鸿蒙用 `harmonyAgentActivity(200)`；卸载时清 timer；有「刷新」按钮。
- 卡片标题「Agent 活动」+ 说明：「同一个 Token 可被多个 Agent 同时使用，不限数量。最近 2 分钟内有请求视为在线。」
- 概览：`当前在线 N 个 Agent · 共记录 M 次操作`；右上「清空记录」（仅桌面端显示）。
- Agent 行：状态点（在线绿 / 离线灰）、名称、`最近活跃 x 前`（相对时间）、`N 次操作`；点击打开 Modal 详情：名称、User-Agent、首次 / 最近时间、成功 / 失败计数、最近操作列表（时间 HH:mm:ss、中文动作、method path、成功/失败、耗时 ms）。
- 无 Agent 时：提示「还没有 Agent 调用过接口。把上面的引导语复制给 AI，它第一次请求后会出现在这里。」
- 放在 ConnectPage 的 Agent 接口 tab 内（Agent 接口卡片之后），作为独立 `section.card.settings-card`。

## 鸿蒙端

- AgentServer.ets 内存记录（不落盘）：结构与桌面相同（AgentActivitySnapshot），窗口 120000ms，最多 300 条事件 / 30 个 Agent；提供 `getActivity(limit = 200)` / `clearActivity()`，`describeAgentAction` 中文动作同桌面。
- 记录点：`process()` 在 OPTIONS 早退后、Token 校验前写入 activityContexts；`respond()` 最前面 `recordActivity()` 取走 context 并记录；身份头 `X-Tizhou-Agent` 同桌面，CORS 允许该头。
- Index.ets：HarmonyBridge 新增 `agentActivity(requestId)`（javaScriptProxy methodList 同步加入）；`reportAgentActivity` 调 `agent.getActivity(200)`，经 `window.__tizhouAgentActivity` 回传 AgentActivityMessage。
- 前端：src/lib/harmonyAgent.ts 新增 `harmonyAgentActivity(limit = 200)`；AgentActivityPanel 在无桌面 API 时走鸿蒙桥接轮询。
- 清空按钮仅桌面端显示（鸿蒙没有 clear 桥接，先不显示）。

## 不做

- 不改 Token 认证方式；不限制并发连接数。
- 不记录请求体 / 响应体 / Token。

## 任务

- T7 后端：electron/agentServer.cjs、electron/main.cjs、electron/preload.cjs、src/env.d.ts
- T8 前端：src/components/AgentActivityPanel.tsx、src/pages/ConnectPage.tsx、src/styles.css、docs/agent-skill/SKILL.md（引导语在 ConnectPage）
- T9 鸿蒙端：tizhou-harmony/entry/src/main/ets/agent/AgentServer.ets、tizhou-harmony/entry/src/main/ets/pages/Index.ets、src/lib/harmonyAgent.ts、src/env.d.ts、src/components/AgentActivityPanel.tsx
