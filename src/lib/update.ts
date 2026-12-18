export const APP_VERSION = __APP_VERSION__

export const APP_SITE_URL = 'https://37p8rybltiub2vleof7.traesite.cn'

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

// 只有 Windows 桌面版提供检查更新；网页版始终自动使用最新版本，鸿蒙版不发起任何网络请求
export function supportsUpdateCheck(platform: Platform = detectPlatform()): boolean {
  return platform === 'desktop'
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

export async function fetchLatestVersion(): Promise<RemoteVersion> {
  const desktop = window.tizhouDesktop
  if (!desktop) throw new Error('当前环境不支持检查更新')
  const result = await desktop.checkUpdate()
  if (!result.ok) throw new Error(result.error)
  return normalize(result.data)
}
