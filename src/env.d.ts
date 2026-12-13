declare const __APP_VERSION__: string

type DesktopUpdateResult =
  | {
      ok: true
      data: {
        version: string
        notes?: string
        publishedAt?: string
        downloadUrl?: string
      }
    }
  | { ok: false; error: string }

// 鸿蒙侧由原生发起网络请求（WebView 页面源于本地，直接 fetch 会被 CORS 拦截）
interface HarmonyUpdatePayload {
  id: string
  ok: boolean
  body?: string
  error?: string
}

interface Window {
  tizhouDesktop?: {
    platform: string
    setTitlebarTheme: (theme: 'light' | 'dark') => void
    checkUpdate: () => Promise<DesktopUpdateResult>
  }
  tizhouHarmony?: {
    setTheme: (theme: 'light' | 'dark') => void
    checkUpdate: (requestId: string) => void
    openExternal?: (url: string) => void
  }
  __tizhouUpdateResult?: (payload: HarmonyUpdatePayload) => void
}
