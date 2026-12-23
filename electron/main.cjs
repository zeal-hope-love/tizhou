const { app, BrowserWindow, Menu, ipcMain, net, screen, shell } = require('electron')
const path = require('node:path')
const dgram = require('node:dgram')
const http = require('node:http')
const os = require('node:os')
const { createAgentServer } = require('./agentServer.cjs')
const { version: APP_VERSION } = require('../package.json')

const APP_NAME = '题舟'
const isDev = !app.isPackaged

const UDP_PORT = 47833
const UDP_BROADCAST = '255.255.255.255'
// 网页端（Chrome 本地网络访问）使用的本机 HTTP 配对接口
const SYNC_HTTP_PORT = 17872

/** @type {import('node:dgram').Socket | null} */
let udpSocket = null
let udpReady = false
/** @type {Array<[string, string]>} */
let udpPending = []

const TITLEBAR_HEIGHT = 38
// 透明标题栏覆盖层，让窗口顶部与应用背景自然融合
const TITLEBAR_THEME = {
  light: { color: '#00000000', symbolColor: '#1f2937' },
  dark: { color: '#00000000', symbolColor: '#e6eaf4' },
}

const UPDATE_MANIFEST_URL = 'https://37p8rybltiub2vleof7.traesite.cn/version.json'

app.setName(APP_NAME)

// 局域网同步：使用真实局域网 IP 作为 WebRTC 候选，避免部分网络下 mDNS 无法解析
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

/** @type {BrowserWindow | null} */
let mainWindow = null
/** @type {ReturnType<typeof createAgentServer> | null} */
let agentServer = null

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png')
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1240, Math.max(880, screenWidth - 80))
  const height = Math.min(860, Math.max(620, screenHeight - 80))

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 880,
    minHeight: 620,
    center: true,
    backgroundColor: '#f2f4f9',
    title: APP_NAME,
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      ...TITLEBAR_THEME.light,
      height: TITLEBAR_HEIGHT,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const entry = path.join(__dirname, '..', 'dist-single', 'index.html')
  mainWindow.loadFile(entry)

  // 站内链接保持在应用内，外部链接交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url === mainWindow?.webContents.getURL()) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
  })
}

function buildMenu() {
  const template = [
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        ...(isDev ? [{ role: 'toggleDevTools', label: '开发者工具' }] : []),
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

function broadcastTargets() {
  const targets = new Set([UDP_BROADCAST])
  const interfaces = os.networkInterfaces()
  for (const list of Object.values(interfaces)) {
    for (const item of list || []) {
      if (item.family !== 'IPv4' || item.internal || !item.netmask) continue
      const ip = item.address.split('.').map(Number)
      const mask = item.netmask.split('.').map(Number)
      if (ip.length !== 4 || mask.length !== 4) continue
      const broadcast = ip.map((value, index) => (value & mask[index]) | (~mask[index] & 255))
      targets.add(broadcast.join('.'))
    }
  }
  return [...targets]
}

function startUdp() {
  if (udpSocket) return
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  udpSocket = socket
  udpReady = false
  udpPending = []

  socket.on('error', (err) => {
    console.error('[tizhou] udp error:', err.message)
    try {
      socket.close()
    } catch {
      // ignore
    }
    if (udpSocket === socket) udpSocket = null
  })

  socket.on('message', (msg, rinfo) => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('tizhou:udp-message', {
      data: msg.toString('utf8'),
      address: rinfo.address,
    })
  })

  socket.bind(UDP_PORT, () => {
    try {
      socket.setBroadcast(true)
    } catch (err) {
      console.error('[tizhou] setBroadcast failed:', err.message)
    }
    udpReady = true
    const queued = udpPending
    udpPending = []
    for (const [payload, address] of queued) {
      socket.send(payload, UDP_PORT, address, () => {})
    }
  })
}

function stopUdp() {
  const socket = udpSocket
  udpSocket = null
  udpReady = false
  udpPending = []
  if (!socket) return
  try {
    socket.close()
  } catch {
    // 已关闭时忽略
  }
}

function sendUdpPacket(payload, address) {
  if (!udpSocket) return
  if (!udpReady) {
    udpPending.push([payload, address])
    return
  }
  udpSocket.send(payload, UDP_PORT, address, () => {})
}

/** @type {import('node:http').Server | null} */
let syncHttpServer = null

function startSyncHttpServer() {
  if (syncHttpServer) return
  const server = http.createServer((req, res) => {
    void handleSyncHttpRequest(req, res)
  })
  server.on('error', (err) => console.error('[tizhou] sync http error:', err.message))
  server.listen(SYNC_HTTP_PORT, '0.0.0.0', () => {
    console.log(`[tizhou] sync http listening on ${SYNC_HTTP_PORT}`)
  })
  syncHttpServer = server
}

async function handleSyncHttpRequest(req, res) {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Tizhou-Token',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Private-Network': 'true',
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    res.end()
    return
  }
  let body = ''
  await new Promise((resolve) => {
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      if (body.length < 2 * 1024 * 1024) body += chunk
    })
    req.on('end', resolve)
    req.on('error', resolve)
  })
  const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1')
  const payload = {
    path: parsedUrl.pathname,
    query: parsedUrl.search.startsWith('?') ? parsedUrl.search.slice(1) : parsedUrl.search,
    method: req.method || 'GET',
    body,
    address: (req.socket.remoteAddress || '').replace(/^::ffff:/, ''),
  }
  let text = '{"ok":false,"error":"页面未就绪"}'
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const literal = JSON.stringify(JSON.stringify(payload))
      const expression =
        "window.__tizhouSyncHttp ? window.__tizhouSyncHttp(" + literal + ") : '{\"ok\":false,\"error\":\"页面未就绪\"}'"
      const raw = await mainWindow.webContents.executeJavaScript(expression, true)
      if (typeof raw === 'string' && raw) text = raw
    }
  } catch (err) {
    text = JSON.stringify({ ok: false, error: err instanceof Error ? err.message : '处理失败' })
  }
  res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
  res.end(text)
}

function registerIpc() {
  ipcMain.on('tizhou:titlebar-theme', (event, theme) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed()) return
    const palette = theme === 'dark' ? TITLEBAR_THEME.dark : TITLEBAR_THEME.light
    win.setTitleBarOverlay({ ...palette, height: TITLEBAR_HEIGHT })
  })

  // 局域网配对：主进程持有 UDP socket，网页侧只负责协议编排
  ipcMain.on('tizhou:udp-start', () => startUdp())
  ipcMain.on('tizhou:udp-stop', () => stopUdp())
  ipcMain.on('tizhou:udp-advertise', (_event, payloads) => {
    if (!Array.isArray(payloads)) return
    const targets = broadcastTargets()
    for (const payload of payloads) {
      if (typeof payload !== 'string' || !payload) continue
      for (const target of targets) sendUdpPacket(payload, target)
    }
  })
  ipcMain.on('tizhou:udp-send', (_event, address, payload) => {
    if (typeof address !== 'string' || typeof payload !== 'string') return
    if (!address || !payload) return
    sendUdpPacket(payload, address)
  })

  // 主进程请求版本清单，避免 file:// 页面直接 fetch 时的跨域限制
  ipcMain.handle('tizhou:hostname', () => {
    try {
      return os.hostname()
    } catch {
      return ''
    }
  })

  // 本机局域网 IPv4：写进二维码，供扫码方在广播不通时直接单播
  ipcMain.handle('tizhou:lan-addresses', () => {
    const out = new Set()
    try {
      for (const list of Object.values(os.networkInterfaces())) {
        for (const item of list || []) {
          if (item.family === 'IPv4' && !item.internal) out.add(item.address)
        }
      }
    } catch {
      // 读取网卡失败时返回空数组
    }
    return [...out]
  })

  // 本地 Agent 接口：渲染进程决定启停，数据操作仍由页面执行
  ipcMain.handle('tizhou:agent-configure', async (_event, options) => {
    if (!agentServer) {
      return { supported: false, enabled: false, error: '本地接口未初始化' }
    }
    if (options && options.enabled === false) {
      agentServer.stop()
      return agentServer.status()
    }
    return agentServer.start()
  })
  ipcMain.handle('tizhou:agent-status', () => {
    if (!agentServer) return { supported: false, enabled: false }
    return agentServer.status()
  })
  ipcMain.handle('tizhou:agent-activity', (_event, limit) => {
    if (!agentServer) return { supported: false, agents: [], events: [], activeCount: 0, windowMs: 120000 }
    return agentServer.activity(limit)
  })
  ipcMain.handle('tizhou:agent-activity-clear', () => {
    if (!agentServer) return { supported: false, agents: [], events: [], activeCount: 0, windowMs: 120000 }
    return agentServer.clearActivity()
  })
  ipcMain.handle('tizhou:agent-regenerate-token', () => {
    if (!agentServer) return { supported: false, enabled: false }
    return agentServer.regenerateToken()
  })
  ipcMain.on('tizhou:agent-response', (_event, id, result) => {
    if (agentServer) agentServer.resolveRequest(id, result)
  })

  ipcMain.handle('tizhou:check-update', async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const res = await net.fetch(UPDATE_MANIFEST_URL, {
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!res.ok) return { ok: false, error: `服务器返回 ${res.status}` }
      const data = await res.json()
      if (!data || typeof data.version !== 'string' || !data.version.trim()) {
        return { ok: false, error: '版本信息格式不正确' }
      }
      return {
        ok: true,
        data: {
          version: data.version.trim(),
          notes: typeof data.notes === 'string' ? data.notes : undefined,
          publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : undefined,
          downloadUrl:
            typeof data.downloadUrl === 'string' ? data.downloadUrl : undefined,
        },
      }
    } catch (err) {
      return {
        ok: false,
        error: err && err.name === 'AbortError' ? '请求超时' : '无法连接更新服务器',
      }
    } finally {
      clearTimeout(timer)
    }
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.tizhou.app')
  agentServer = createAgentServer({
    userDataDir: app.getPath('userData'),
    getWindow: () => mainWindow,
    version: APP_VERSION,
  })
  buildMenu()
  registerIpc()
  createWindow()
  startSyncHttpServer()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  if (agentServer) agentServer.stop()
  if (syncHttpServer) {
    try {
      syncHttpServer.close()
    } catch {
      // ignore
    }
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
