import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { ToastProvider } from './components/Toast'
import appIcon from './assets/app-icon.png'
import './styles.css'
import './styles-settings-extra.css'
import './styles-quiz-extra.css'
import './styles-folder-extra.css'
import './styles-directory.css'
import './styles-record-extra.css'

// 用应用图标替换 favicon（由打包器内联，保持单文件构建自包含）
const favicon = document.getElementById('app-favicon')
if (favicon) {
  favicon.setAttribute('href', appIcon)
  favicon.setAttribute('type', 'image/png')
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </React.StrictMode>,
)
