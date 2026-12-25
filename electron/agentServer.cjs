const http = require('node:http')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_PORT = 17870
const PORT_TRIES = 10
const BODY_LIMIT = 32 * 1024 * 1024
const RENDER_TIMEOUT = 120 * 1000
const AGENT_PROTOCOL = 1
const ACTIVITY_FILE_NAME = 'agent-activity.json'
const ACTIVITY_WINDOW_MS = 120 * 1000
const ACTIVITY_MAX_EVENTS = 300
const ACTIVITY_MAX_AGENTS = 30
const ACTIVITY_SAVE_DELAY = 500
const AGENT_NAME_HEADER = 'x-tizhou-agent'
const AGENT_MODEL_HEADER = 'x-tizhou-model'
const AGENT_NAME_MAX = 60
const UNKNOWN_AGENT_NAME = '未知 Agent'

/**
 * 身份头归一化：
 * - 只给 X-Tizhou-Agent 时，允许写成「DSH/DeepSeek-V3.2」「DSH（DeepSeek-V3.2）」或在同一条里带模型；
 * - 单独给了 X-Tizhou-Model 时以它为准。
 */
function splitAgentIdentity(rawName, rawModel) {
  let name = String(rawName || '').trim()
  let model = String(rawModel || '').trim()
  if (name && !model) {
    const slash = name.match(/^(.+?)\s*[/|｜]\s*(.+)$/)
    const paren = name.match(/^(.+?)\s*[（(]\s*(.+?)\s*[)）]$/)
    const hit = slash || paren
    if (hit) {
      name = hit[1].trim()
      model = hit[2].trim()
    }
  }
  return {
    name: name.slice(0, AGENT_NAME_MAX),
    model: model.slice(0, AGENT_NAME_MAX),
  }
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers':
    'authorization, content-type, x-tizhou-token, x-tizhou-agent, x-tizhou-model',
  'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'access-control-max-age': '86400',
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    ...CORS_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
  try {
    if (typeof res.__tizhouAgentActivity === 'function') res.__tizhouAgentActivity(status, body)
  } catch {
    // 活动记录失败不影响接口返回
  }
}

function describeAction(method, path) {
  const m = String(method || '').toUpperCase()
  const p = String(path || '')
  if (p === '/api/agent/ping') return '确认连接'
  if (p === '/api/agent/help') return '查看接口说明'
  if (p === '/api/agent/banks') return m === 'GET' ? '查看题库列表' : `${m} ${p}`
  if (p === '/api/agent/import') return m === 'POST' ? '写入题库' : `${m} ${p}`
  if (p === '/api/agent/current') return '查看当前题目'
  if (p === '/api/agent/records' || p === '/api/agent/history' || p === '/api/agent/progress') return '查看答题记录'
  if (p === '/api/agent/practice-records') return m === 'GET' ? '查看练习记录' : `${m} ${p}`
  if (/^\/api\/agent\/practice-records\/[^/]+\/wrong-replay$/.test(p)) return '错题重练'
  if (/^\/api\/agent\/practice-records\/[^/]+$/.test(p)) {
    if (m === 'GET') return '查看练习记录详情'
    if (m === 'DELETE') return '删除练习记录'
  }
  if (/^\/api\/agent\/banks\/[^/]+\/questions$/.test(p)) {
    if (m === 'GET') return '读取题目'
    if (m === 'POST') return '添加题目'
    return m + ' ' + p
  }
  if (/^\/api\/agent\/banks\/[^/]+\/questions\/delete$/.test(p) && m === 'POST') return '批量删除题目'
  if (/^\/api\/agent\/banks\/[^/]+\/questions\/[^/]+$/.test(p)) {
    if (m === 'PATCH') return '修改题目'
    if (m === 'DELETE') return '删除题目'
  }
  if (/^\/api\/agent\/banks\/[^/]+\/folder$/.test(p)) return '移动题库到文件夹'
  if (/^\/api\/agent\/banks\/[^/]+$/.test(p) && m === 'DELETE') return '删除题库'
  if (p === '/api/agent/folders') {
    if (m === 'GET') return '查看文件夹'
    if (m === 'POST') return '新建文件夹'
  }
  if (/^\/api\/agent\/folders\/[^/]+\/move$/.test(p)) return '移动文件夹'
  if (/^\/api\/agent\/folders\/[^/]+$/.test(p)) {
    if (m === 'PATCH') return '重命名文件夹'
    if (m === 'DELETE') return '删除文件夹'
  }
  return `${m} ${p}`
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(new Error('请求体过大，单次导入请控制在 32MB 以内'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function listen(handler, port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler)
    const onError = (err) => {
      try {
        server.close()
      } catch {
        // ignore
      }
      reject(err)
    }
    server.once('error', onError)
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', onError)
      server.on('error', (err) => console.error('[tizhou] agent server error:', err.message))
      resolve(server)
    })
  })
}

function createAgentServer({ userDataDir, getWindow, version }) {
  const tokenFile = path.join(userDataDir, 'agent-token.json')
  let server = null
  let port = 0
  let token = ''
  let seq = 0
  let generation = 0
  let starting = null
  let startingGen = -1
  const pending = new Map()
  let lastError = ''

  function loadOrCreateToken() {
    try {
      const parsed = JSON.parse(fs.readFileSync(tokenFile, 'utf8'))
      if (parsed && typeof parsed.token === 'string' && parsed.token.length >= 16) {
        return parsed.token
      }
    } catch {
      // 首次运行或文件损坏时重新生成
    }
    const next = crypto.randomBytes(16).toString('hex')
    try {
      fs.mkdirSync(userDataDir, { recursive: true })
      fs.writeFileSync(tokenFile, JSON.stringify({ token: next }), 'utf8')
    } catch (err) {
      console.error('[tizhou] 保存 Agent Token 失败:', err.message)
    }
    return next
  }

  function persistToken(value) {
    try {
      fs.mkdirSync(userDataDir, { recursive: true })
      fs.writeFileSync(tokenFile, JSON.stringify({ token: value }), 'utf8')
    } catch (err) {
      console.error('[tizhou] 保存 Agent Token 失败:', err.message)
    }
  }

  const activityFile = path.join(userDataDir, ACTIVITY_FILE_NAME)
  const activityAgents = new Map()
  const activityEvents = []
  let activitySaveTimer = null

  function loadActivity() {
    try {
      const parsed = JSON.parse(fs.readFileSync(activityFile, 'utf8'))
      if (!parsed || typeof parsed !== 'object') return
      if (Array.isArray(parsed.agents)) {
        for (const item of parsed.agents) {
          if (!item || typeof item !== 'object' || typeof item.key !== 'string' || !item.key) continue
          const lastAt = Number(item.lastAt)
          if (!Number.isFinite(lastAt) || lastAt <= 0) continue
          const record = {
            key: item.key,
            name: typeof item.name === 'string' && item.name ? item.name : UNKNOWN_AGENT_NAME,
            firstAt: Number.isFinite(Number(item.firstAt)) ? Number(item.firstAt) : lastAt,
            lastAt,
            total: Math.max(0, Math.floor(Number(item.total) || 0)),
            okCount: Math.max(0, Math.floor(Number(item.okCount) || 0)),
            failCount: Math.max(0, Math.floor(Number(item.failCount) || 0)),
            lastAction: typeof item.lastAction === 'string' ? item.lastAction : '',
          }
          if (typeof item.userAgent === 'string' && item.userAgent) record.userAgent = item.userAgent
          if (typeof item.model === 'string' && item.model) record.model = item.model
          activityAgents.set(item.key, record)
        }
      }
      if (Array.isArray(parsed.events)) {
        for (const item of parsed.events) {
          if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id) continue
          const at = Number(item.at)
          if (!Number.isFinite(at)) continue
          activityEvents.push({
            id: item.id,
            at,
            agentKey: typeof item.agentKey === 'string' ? item.agentKey : '',
            agent: typeof item.agent === 'string' ? item.agent : UNKNOWN_AGENT_NAME,
            ...(typeof item.model === 'string' && item.model ? { model: item.model } : {}),
            method: typeof item.method === 'string' ? item.method : '',
            path: typeof item.path === 'string' ? item.path : '',
            action: typeof item.action === 'string' ? item.action : '',
            ok: Boolean(item.ok),
            status: Number.isFinite(Number(item.status)) ? Number(item.status) : 0,
            durationMs: Math.max(0, Number(item.durationMs) || 0),
          })
        }
      }
      activityEvents.sort((a, b) => a.at - b.at)
      if (activityEvents.length > ACTIVITY_MAX_EVENTS) {
        activityEvents.splice(0, activityEvents.length - ACTIVITY_MAX_EVENTS)
      }
      if (activityAgents.size > ACTIVITY_MAX_AGENTS) {
        const sorted = [...activityAgents.values()].sort((a, b) => b.lastAt - a.lastAt)
        activityAgents.clear()
        for (const item of sorted.slice(0, ACTIVITY_MAX_AGENTS)) activityAgents.set(item.key, item)
      }
    } catch {
      // 首次运行或文件损坏时从空状态开始
    }
  }

  function persistActivity() {
    try {
      fs.mkdirSync(userDataDir, { recursive: true })
      fs.writeFileSync(
        activityFile,
        JSON.stringify({ agents: [...activityAgents.values()], events: activityEvents }),
        'utf8',
      )
    } catch (err) {
      console.error('[tizhou] 保存 Agent 活动失败:', err.message)
    }
  }

  function scheduleActivityPersist() {
    if (activitySaveTimer) return
    activitySaveTimer = setTimeout(() => {
      activitySaveTimer = null
      persistActivity()
    }, ACTIVITY_SAVE_DELAY)
    if (typeof activitySaveTimer.unref === 'function') activitySaveTimer.unref()
  }

  function flushActivityPersist() {
    if (!activitySaveTimer) return
    clearTimeout(activitySaveTimer)
    activitySaveTimer = null
    persistActivity()
  }

  function recordActivity(req, pathname, startedAt, status, body) {
    try {
      const now = Date.now()
      const rawHeader = req.headers[AGENT_NAME_HEADER]
      const rawName = String(Array.isArray(rawHeader) ? rawHeader[0] || '' : rawHeader || '')
      const rawModel = req.headers[AGENT_MODEL_HEADER]
      const rawModelValue = String(Array.isArray(rawModel) ? rawModel[0] || '' : rawModel || '')
      const identity = splitAgentIdentity(rawName, rawModelValue)
      const headerName = identity.name
      const headerModel = identity.model
      const userAgent = String(req.headers['user-agent'] || '').trim()
      const name = headerName || userAgent || UNKNOWN_AGENT_NAME
      const key = headerName ? 'name:' + headerName.toLowerCase() : 'ua:' + userAgent
      const method = String(req.method || 'GET').toUpperCase()
      const ok = status < 400 && Boolean(body) && body.ok !== false
      const event = {
        id: now.toString(36) + '-' + crypto.randomBytes(4).toString('hex'),
        at: now,
        agentKey: key,
        agent: name,
        model: headerModel || undefined,
        method,
        path: pathname,
        action: describeAction(method, pathname),
        ok,
        status,
        durationMs: Math.max(0, Date.now() - startedAt),
      }
      activityEvents.push(event)
      if (activityEvents.length > ACTIVITY_MAX_EVENTS) {
        activityEvents.splice(0, activityEvents.length - ACTIVITY_MAX_EVENTS)
      }
      let agent = activityAgents.get(key)
      if (!agent) {
        agent = {
          key,
          name,
          firstAt: now,
          lastAt: now,
          total: 0,
          okCount: 0,
          failCount: 0,
          lastAction: '',
        }
        activityAgents.set(key, agent)
      }
      if (userAgent) agent.userAgent = userAgent
      agent.name = name
      if (headerModel) agent.model = headerModel
      agent.lastAt = now
      agent.total += 1
      if (ok) agent.okCount += 1
      else agent.failCount += 1
      agent.lastAction = event.action
      if (activityAgents.size > ACTIVITY_MAX_AGENTS) {
        const sorted = [...activityAgents.values()].sort((a, b) => a.lastAt - b.lastAt)
        for (let i = 0; i < sorted.length - ACTIVITY_MAX_AGENTS; i++) {
          activityAgents.delete(sorted[i].key)
        }
      }
      scheduleActivityPersist()
    } catch {
      // 活动记录失败不影响接口返回
    }
  }

  function status() {
    return {
      supported: true,
      enabled: Boolean(server),
      port: port || undefined,
      token: token || undefined,
      url: server ? `http://127.0.0.1:${port}/api/agent` : undefined,
      error: lastError || undefined,
      version,
    }
  }

  // 合并并发启动请求，避免渲染进程与设置页同时触发时占用两个端口
  function start() {
    if (server) return Promise.resolve(status())
    if (!starting || startingGen !== generation) {
      const gen = generation
      const run = doStart(gen)
      starting = run
      startingGen = gen
      // 只清理自己这一次启动，避免旧启动覆盖新的引用
      void run.finally(() => {
        if (starting === run) {
          starting = null
          startingGen = -1
        }
      })
    }
    return starting
  }

  async function doStart(gen) {
    if (!token) token = loadOrCreateToken()
    lastError = ''
    for (let i = 0; i < PORT_TRIES; i++) {
      const candidate = DEFAULT_PORT + i
      if (gen !== generation) return status()
      try {
        const next = await listen(handleHttp, candidate)
        // 启动过程中收到关闭请求：直接释放刚监听的端口
        if (gen !== generation) {
          try {
            next.close()
          } catch {
            // ignore
          }
          return status()
        }
        server = next
        port = candidate
        console.log(`[tizhou] Agent 接口已启动：http://127.0.0.1:${port}/api/agent`)
        return status()
      } catch (err) {
        if (err && err.code === 'EADDRINUSE') continue
        lastError = `本地接口启动失败：${err && err.message ? err.message : err}`
        break
      }
    }
    server = null
    port = 0
    if (!lastError) lastError = `端口 ${DEFAULT_PORT}-${DEFAULT_PORT + PORT_TRIES - 1} 都被占用`
    console.error('[tizhou]', lastError)
    return status()
  }

  function stop() {
    flushActivityPersist()
    generation += 1
    const current = server
    server = null
    port = 0
    lastError = ''
    if (current) {
      try {
        current.close()
      } catch {
        // ignore
      }
      if (typeof current.closeAllConnections === 'function') current.closeAllConnections()
    }
    for (const item of pending.values()) {
      clearTimeout(item.timer)
      item.reject(new Error('Agent 接口已关闭'))
    }
    pending.clear()
  }

  function regenerateToken() {
    token = crypto.randomBytes(16).toString('hex')
    persistToken(token)
    return status()
  }

  function requestRenderer(action, payload) {
    const win = getWindow()
    if (!win || win.isDestroyed() || !win.webContents) {
      return Promise.reject(new Error('题舟窗口未就绪，请先打开应用窗口再调用'))
    }
    const id = `req-${Date.now()}-${++seq}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('页面处理超时，请确认题舟窗口处于打开且未卡死'))
      }, RENDER_TIMEOUT)
      pending.set(id, { resolve, reject, timer })
      try {
        win.webContents.send('tizhou:agent-request', { id, action, payload })
      } catch (err) {
        clearTimeout(timer)
        pending.delete(id)
        reject(err)
      }
    })
  }

  function resolveRequest(id, result) {
    const item = pending.get(String(id))
    if (!item) return
    pending.delete(String(id))
    clearTimeout(item.timer)
    if (result && result.ok) item.resolve(result.data === undefined ? null : result.data)
    else item.reject(new Error((result && result.error) || '页面处理失败'))
  }

  function authenticated(req) {
    if (!token) return false
    const header = String(req.headers.authorization || '')
    const bearer = header.toLowerCase().startsWith('bearer ')
      ? header.slice(7).trim()
      : ''
    const supplied = bearer || String(req.headers['x-tizhou-token'] || '').trim()
    return Boolean(supplied) && supplied === token
  }

  async function handleHttp(req, res) {
    const startedAt = Date.now()
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS)
      res.end()
      return
    }

    let url
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1')
    } catch {
      sendJson(res, 400, { ok: false, error: '请求地址不合法' })
      return
    }
    const pathname = url.pathname.replace(/\/+$/, '') || '/'

    if (pathname === '/api/agent' || pathname.startsWith('/api/agent/')) {
      res.__tizhouAgentActivity = (status, body) => {
        recordActivity(req, pathname, startedAt, status, body)
      }
    }

    if (!authenticated(req)) {
      sendJson(res, 401, {
        ok: false,
        error: 'Token 不正确，请在题舟「设置 → Agent 接口」里查看或重置',
      })
      return
    }

    try {
      if (req.method === 'GET' && pathname === '/api/agent/ping') {
        sendJson(res, 200, {
          ok: true,
          app: 'tizhou',
          name: '题舟',
          platform: 'desktop',
          protocol: AGENT_PROTOCOL,
          version: version || '',
          port,
        })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/help') {
        const data = await requestRenderer('help.get')
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/banks') {
        const data = await requestRenderer('banks.list')
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/current') {
        const data = await requestRenderer('practice.current')
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/progress') {
        const data = await requestRenderer('progress.list')
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/records') {
        const limitRaw = Number(url.searchParams.get('limit') || 200)
        const offsetRaw = Number(url.searchParams.get('offset') || 0)
        const limit = Math.max(1, Math.min(2000, Number.isFinite(limitRaw) ? limitRaw : 200))
        const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0)
        const wrongRaw = url.searchParams.get('wrong') ?? url.searchParams.get('wrongOnly')
        const data = await requestRenderer('records.list', {
          limit,
          offset,
          bankId: url.searchParams.get('bankId') || '',
          questionId: url.searchParams.get('questionId') || '',
          wrongOnly: wrongRaw === '1' || wrongRaw === 'true',
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/history') {
        const limitRaw = Number(url.searchParams.get('limit') || 200)
        const offsetRaw = Number(url.searchParams.get('offset') || 0)
        const limit = Math.max(1, Math.min(2000, Number.isFinite(limitRaw) ? limitRaw : 200))
        const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0)
        const wrongRaw = url.searchParams.get('wrong') ?? url.searchParams.get('wrongOnly')
        const data = await requestRenderer('history.list', {
          limit,
          offset,
          bankId: url.searchParams.get('bankId') || '',
          questionId: url.searchParams.get('questionId') || '',
          wrongOnly: wrongRaw === '1' || wrongRaw === 'true',
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/practice-records') {
        const limitRaw = Number(url.searchParams.get('limit') || 200)
        const offsetRaw = Number(url.searchParams.get('offset') || 0)
        const limit = Math.max(1, Math.min(2000, Number.isFinite(limitRaw) ? limitRaw : 200))
        const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0)
        const data = await requestRenderer('practiceRecords.list', {
          limit,
          offset,
          bankId: url.searchParams.get('bankId') || '',
          mode: url.searchParams.get('mode') || '',
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const practiceReplayMatch = pathname.match(/^\/api\/agent\/practice-records\/([^/]+)\/wrong-replay$/)
      if (practiceReplayMatch && req.method === 'POST') {
        const data = await requestRenderer('practiceRecords.wrongReplay', {
          id: decodeURIComponent(practiceReplayMatch[1]),
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const practiceRecordMatch = pathname.match(/^\/api\/agent\/practice-records\/([^/]+)$/)
      if (practiceRecordMatch && req.method === 'GET') {
        const data = await requestRenderer('practiceRecords.get', {
          id: decodeURIComponent(practiceRecordMatch[1]),
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }
      if (practiceRecordMatch && req.method === 'DELETE') {
        const data = await requestRenderer('practiceRecords.delete', {
          id: decodeURIComponent(practiceRecordMatch[1]),
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const questionsMatch = pathname.match(/^\/api\/agent\/banks\/([^/]+)\/questions$/)
      if (req.method === 'GET' && questionsMatch) {
        const bankId = decodeURIComponent(questionsMatch[1])
        const limitRaw = Number(url.searchParams.get('limit') || 500)
        const offsetRaw = Number(url.searchParams.get('offset') || 0)
        const limit = Math.max(1, Math.min(2000, Number.isFinite(limitRaw) ? limitRaw : 500))
        const offset = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0)
        const data = await requestRenderer('questions.list', { bankId, limit, offset })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'POST' && questionsMatch) {
        const bankId = decodeURIComponent(questionsMatch[1])
        const text = await readBody(req)
        if (!text.trim()) {
          sendJson(res, 400, { ok: false, error: '请求体为空，请提交题目 JSON' })
          return
        }
        let payload
        try {
          payload = JSON.parse(text)
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体不是有效的 JSON' })
          return
        }
        const data = await requestRenderer('question.add', { bankId, payload })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const questionBatchDeleteMatch = pathname.match(
        /^\/api\/agent\/banks\/([^/]+)\/questions\/delete$/,
      )
      if (req.method === 'POST' && questionBatchDeleteMatch) {
        const bankId = decodeURIComponent(questionBatchDeleteMatch[1])
        const text = await readBody(req)
        let payload = {}
        try {
          payload = text.trim() ? JSON.parse(text) : {}
        } catch {
          payload = {}
        }
        const rawIds = payload && typeof payload === 'object' ? payload.ids : []
        const ids = Array.isArray(rawIds)
          ? rawIds.map((item) => String(item)).filter(Boolean)
          : []
        if (!ids.length) {
          sendJson(res, 400, { ok: false, error: '请求体需要 ids 数组（要删除的题目 id）' })
          return
        }
        const data = await requestRenderer('question.delete', { bankId, ids })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const questionItemMatch = pathname.match(/^\/api\/agent\/banks\/([^/]+)\/questions\/([^/]+)$/)
      if (questionItemMatch && req.method === 'PATCH') {
        const bankId = decodeURIComponent(questionItemMatch[1])
        const questionId = decodeURIComponent(questionItemMatch[2])
        const text = await readBody(req)
        if (!text.trim()) {
          sendJson(res, 400, { ok: false, error: '请求体为空，请提交要修改的字段' })
          return
        }
        let payload
        try {
          payload = JSON.parse(text)
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体不是有效的 JSON' })
          return
        }
        const data = await requestRenderer('question.update', { bankId, questionId, patch: payload })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }
      if (questionItemMatch && req.method === 'DELETE') {
        const bankId = decodeURIComponent(questionItemMatch[1])
        const questionId = decodeURIComponent(questionItemMatch[2])
        const data = await requestRenderer('question.delete', { bankId, ids: [questionId] })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const bankMatch = pathname.match(/^\/api\/agent\/banks\/([^/]+)$/)
      if (req.method === 'DELETE' && bankMatch) {
        const bankId = decodeURIComponent(bankMatch[1])
        const data = await requestRenderer('bank.delete', { bankId })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'GET' && pathname === '/api/agent/folders') {
        const data = await requestRenderer('folders.list')
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (req.method === 'POST' && pathname === '/api/agent/folders') {
        const text = await readBody(req)
        let payload = {}
        try { payload = text.trim() ? JSON.parse(text) : {} } catch {}
        const name = payload && typeof payload === 'object' && typeof payload.name === 'string' ? payload.name : ''
        const parentId =
          payload && typeof payload === 'object' && typeof payload.parentId === 'string' && payload.parentId
            ? payload.parentId
            : undefined
        const data = await requestRenderer(
          'folder.create',
          parentId ? { name, parentId } : { name },
        )
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const folderMatch = pathname.match(/^\/api\/agent\/folders\/([^/]+)$/)
      if (folderMatch && req.method === 'PATCH') {
        const text = await readBody(req)
        let payload = {}
        try { payload = text.trim() ? JSON.parse(text) : {} } catch {}
        const data = await requestRenderer('folder.rename', {
          id: decodeURIComponent(folderMatch[1]),
          name: payload && typeof payload === 'object' && typeof payload.name === 'string' ? payload.name : '',
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }
      if (folderMatch && req.method === 'DELETE') {
        const data = await requestRenderer('folder.delete', { id: decodeURIComponent(folderMatch[1]) })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const folderMoveMatch = pathname.match(/^\/api\/agent\/folders\/([^/]+)\/move$/)
      if (folderMoveMatch && req.method === 'POST') {
        const text = await readBody(req)
        let payload = {}
        try { payload = text.trim() ? JSON.parse(text) : {} } catch {}
        const raw = payload && typeof payload === 'object' ? payload.parentId : null
        const data = await requestRenderer('folder.move', {
          id: decodeURIComponent(folderMoveMatch[1]),
          parentId: typeof raw === 'string' && raw ? raw : null,
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      const bankFolderMatch = pathname.match(/^\/api\/agent\/banks\/([^/]+)\/folder$/)
      if (bankFolderMatch && req.method === 'POST') {
        const text = await readBody(req)
        let payload = {}
        try { payload = text.trim() ? JSON.parse(text) : {} } catch {}
        const raw = payload && typeof payload === 'object' ? payload.folderId : null
        const data = await requestRenderer('bank.moveFolder', {
          bankId: decodeURIComponent(bankFolderMatch[1]),
          folderId: typeof raw === 'string' && raw ? raw : null,
        })
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      if (pathname === '/api/agent/import') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: '导入请使用 POST' })
          return
        }
        const text = await readBody(req)
        if (!text.trim()) {
          sendJson(res, 400, { ok: false, error: '请求体为空，请提交题库 JSON' })
          return
        }
        let payload
        try {
          payload = JSON.parse(text)
        } catch {
          sendJson(res, 400, { ok: false, error: '请求体不是有效的 JSON' })
          return
        }
        const data = await requestRenderer('bank.import', payload)
        sendJson(res, 200, { ok: true, ...(data || {}) })
        return
      }

      sendJson(res, 404, {
        ok: false,
        error: '接口不存在',
        endpoints: [
          'GET /api/agent/ping',
          'GET /api/agent/help',
          'GET /api/agent/banks',
          'GET /api/agent/current',
          'GET /api/agent/progress',
          'GET /api/agent/records',
          'GET /api/agent/history',
          'GET /api/agent/practice-records',
          'GET /api/agent/practice-records/:id',
          'POST /api/agent/practice-records/:id/wrong-replay',
          'DELETE /api/agent/practice-records/:id',
          'GET /api/agent/banks/:id/questions',
          'POST /api/agent/banks/:id/questions',
          'PATCH /api/agent/banks/:id/questions/:questionId',
          'DELETE /api/agent/banks/:id/questions/:questionId',
          'POST /api/agent/banks/:id/questions/delete',
          'DELETE /api/agent/banks/:id',
          'GET /api/agent/folders',
          'POST /api/agent/folders',
          'PATCH /api/agent/folders/:id',
          'DELETE /api/agent/folders/:id',
          'POST /api/agent/folders/:id/move',
          'POST /api/agent/banks/:id/folder',
          'POST /api/agent/import',
        ],
      })
    } catch (err) {
      sendJson(res, 400, {
        ok: false,
        error: err && err.message ? err.message : String(err),
      })
    }
  }

  function activity(limit = 200) {
    const now = Date.now()
    const numeric = Number(limit)
    const max = Number.isFinite(numeric)
      ? Math.max(0, Math.min(ACTIVITY_MAX_EVENTS, Math.floor(numeric)))
      : 200
    const agents = [...activityAgents.values()]
      .sort((a, b) => b.lastAt - a.lastAt)
      .map((item) => ({ ...item, online: now - item.lastAt <= ACTIVITY_WINDOW_MS }))
    const events = (max > 0 ? activityEvents.slice(-max) : [])
      .reverse()
      .map((item) => ({ ...item }))
    return {
      supported: true,
      agents,
      events,
      activeCount: agents.filter((item) => item.online).length,
      windowMs: ACTIVITY_WINDOW_MS,
    }
  }

  function clearActivity() {
    activityAgents.clear()
    activityEvents.length = 0
    if (activitySaveTimer) {
      clearTimeout(activitySaveTimer)
      activitySaveTimer = null
    }
    persistActivity()
    return activity(0)
  }

  loadActivity()

  return {
    start,
    stop,
    status,
    regenerateToken,
    resolveRequest,
    activity,
    clearActivity,
    get token() {
      return token
    },
  }
}

module.exports = { createAgentServer, DEFAULT_PORT, describeAction }
