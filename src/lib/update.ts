export const APP_VERSION = __APP_VERSION__

export const APP_SITE_URL = 'https://37p8rybltiub2vleof7.traesite.cn'

export const PRIVACY_URL = 'https://37pfcv8y1ujb9loz0en.traesite.cn/privacy.html'

// 新版发布时只需更新站点根目录的 version.json，客户端即可检测到
export const UPDATE_MANIFEST_URL = `${APP_SITE_URL}/version.json`

export interface RemoteVersion {
  version: string
  notes?: string
  publishedAt?: string
  downloadUrl?: string
}

export type Platform = 'web' | 'desktop' | 'harmony'

export const PLATFORM_LABEL: Record<Platform, string> = {
  web: '网页版',
  desktop: 'Windows 桌面版',
  harmony: 'HarmonyOS 版',
}

export function detectPlatform(): Platform {
  if (window.tizhouDesktop) return 'desktop'
  if (window.tizhouHarmony) return 'harmony'
  return 'web'
}

// 只有桌面版与鸿蒙版需要检查更新，网页版始终自动使用最新版本
export function supportsUpdateCheck(platform: Platform = detectPlatform()): boolean {
  return platform !== 'web'
}

export function compareVersions(a: string, b: string): number {
  const parse = (value: string) =>
    value
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((part) => Number.parseInt(part.replace(/[^\d]/g, ''), 10) || 0)
  const left = parse(a)
  const right = parse(b)
  const length = Math.max(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

function normalize(raw: Partial<RemoteVersion> | null): RemoteVersion {
  if (!raw || typeof raw.version !== 'string' || !raw.version.trim()) {
    throw new Error('版本信息格式不正确')
  }
  return {
    version: raw.version.trim(),
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : undefined,
    downloadUrl: typeof raw.downloadUrl === 'string' ? raw.downloadUrl : undefined,
  }
}

// 鸿蒙版：原生负责请求 version.json，避免本地页面跨域被拦截
function fetchViaHarmony(): Promise<RemoteVersion> {
  return new Promise((resolve, reject) => {
    const bridge = window.tizhouHarmony
    if (!bridge || typeof bridge.checkUpdate !== 'function') {
      reject(new Error('当前环境不支持检查更新'))
      return
    }
    const requestId = `u${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let settled = false

    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      if (window.__tizhouUpdateResult === handler) delete window.__tizhouUpdateResult
      action()
    }

    const handler = (payload: HarmonyUpdatePayload) => {
      if (!payload || payload.id !== requestId) return
      finish(() => {
        if (!payload.ok || !payload.body) {
          reject(new Error(payload.error || '无法连接更新服务器'))
          return
        }
        try {
          resolve(normalize(JSON.parse(payload.body) as Partial<RemoteVersion>))
        } catch {
          reject(new Error('版本信息格式不正确'))
        }
      })
    }

    const timer = window.setTimeout(
      () => finish(() => reject(new Error('请求超时，请稍后重试'))),
      10000,
    )
    window.__tizhouUpdateResult = handler
    try {
      bridge.checkUpdate(requestId)
    } catch {
      finish(() => reject(new Error('无法连接更新服务器')))
    }
  })
}

export async function fetchLatestVersion(): Promise<RemoteVersion> {
  const desktop = window.tizhouDesktop
  if (desktop) {
    const result = await desktop.checkUpdate()
    if (!result.ok) throw new Error(result.error)
    return normalize(result.data)
  }

  if (window.tizhouHarmony) {
    return fetchViaHarmony()
  }

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(`${UPDATE_MANIFEST_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return normalize((await res.json()) as Partial<RemoteVersion>)
  } finally {
    window.clearTimeout(timer)
  }
}
