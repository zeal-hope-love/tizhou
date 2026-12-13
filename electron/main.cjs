const { app, BrowserWindow, Menu, ipcMain, net, screen, shell } = require('electron')
const path = require('node:path')

const APP_NAME = '题舟'
const isDev = !app.isPackaged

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

function registerIpc() {
  ipcMain.on('tizhou:titlebar-theme', (event, theme) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed()) return
    const palette = theme === 'dark' ? TITLEBAR_THEME.dark : TITLEBAR_THEME.light
    win.setTitleBarOverlay({ ...palette, height: TITLEBAR_HEIGHT })
  })

  // 主进程请求版本清单，避免 file:// 页面直接 fetch 时的跨域限制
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
  buildMenu()
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
