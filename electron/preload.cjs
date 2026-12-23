const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('tizhouDesktop', {
  platform: process.platform,
  setTitlebarTheme: (theme) => ipcRenderer.send('tizhou:titlebar-theme', theme),
  checkUpdate: () => ipcRenderer.invoke('tizhou:check-update'),
  hostname: () => ipcRenderer.invoke('tizhou:hostname'),
  lanAddresses: () => ipcRenderer.invoke('tizhou:lan-addresses'),
  udpStart: () => ipcRenderer.send('tizhou:udp-start'),
  udpStop: () => ipcRenderer.send('tizhou:udp-stop'),
  udpAdvertise: (payloads) => ipcRenderer.send('tizhou:udp-advertise', payloads),
  udpSend: (address, payload) => ipcRenderer.send('tizhou:udp-send', address, payload),
  onUdpMessage: (cb) => {
    const handler = (_event, msg) => cb(msg)
    ipcRenderer.on('tizhou:udp-message', handler)
    return () => ipcRenderer.removeListener('tizhou:udp-message', handler)
  },
  agentConfigure: (options) => ipcRenderer.invoke('tizhou:agent-configure', options),
  agentStatus: () => ipcRenderer.invoke('tizhou:agent-status'),
  agentActivity: (limit) => ipcRenderer.invoke('tizhou:agent-activity', limit),
  agentActivityClear: () => ipcRenderer.invoke('tizhou:agent-activity-clear'),
  agentRegenerateToken: () => ipcRenderer.invoke('tizhou:agent-regenerate-token'),
  onAgentRequest: (cb) => {
    const handler = (_event, request) => cb(request)
    ipcRenderer.on('tizhou:agent-request', handler)
    return () => ipcRenderer.removeListener('tizhou:agent-request', handler)
  },
  agentResponse: (id, result) => ipcRenderer.send('tizhou:agent-response', id, result),
})
