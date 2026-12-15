const http = require('node:http')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_PORT = 17870
const PORT_TRIES = 10
const BODY_LIMIT = 32 * 1024 * 1024
const RENDER_TIMEOUT = 120 * 1000
const AGENT_PROTOCOL = 1

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-tizhou-token',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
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

      if (req.method === 'GET' && pathname === '/api/agent/banks') {
        const data = await requestRenderer('banks.list')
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
          'GET /api/agent/banks',
          'GET /api/agent/banks/:id/questions',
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

  return {
    start,
    stop,
    status,
    regenerateToken,
    resolveRequest,
    get token() {
      return token
    },
  }
}

module.exports = { createAgentServer, DEFAULT_PORT }
