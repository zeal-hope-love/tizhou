const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('tizhouDesktop', {
  platform: process.platform,
  setTitlebarTheme: (theme) => ipcRenderer.send('tizhou:titlebar-theme', theme),
  checkUpdate: () => ipcRenderer.invoke('tizhou:check-update'),
})
