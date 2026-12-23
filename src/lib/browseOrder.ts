import type { Bank, Folder } from '../types'

export type DirKind = 'folder' | 'bank'

export interface DirEntry {
  kind: DirKind
  id: string
  name: string
}

/** 每个目录（根目录用 __root__）→ 条目 key 的顺序数组；key 形如 f:<folderId> / b:<bankId> */
export type OrderMap = Record<string, string[]>

export const BROWSE_ORDER_KEY = 'tizhou.browseOrder.v1'
export const ROOT_DIR_KEY = '__root__'

export function entryKey(kind: DirKind, id: string): string {
  return (kind === 'folder' ? 'f:' : 'b:') + id
}

export function parseEntryKey(key: string): { kind: DirKind; id: string } | null {
  if (key.startsWith('f:')) return { kind: 'folder', id: key.slice(2) }
  if (key.startsWith('b:')) return { kind: 'bank', id: key.slice(2) }
  return null
}

export function dirOrderKey(folderId: string | null): string {
  return folderId ?? ROOT_DIR_KEY
}

export function loadOrderMap(): OrderMap {
  try {
    const raw = window.localStorage.getItem(BROWSE_ORDER_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: OrderMap = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue
      result[key] = value.filter((item): item is string => typeof item === 'string')
    }
    return result
  } catch {
    return {}
  }
}

export function saveOrderMap(map: OrderMap): void {
  try {
    window.localStorage.setItem(BROWSE_ORDER_KEY, JSON.stringify(map))
  } catch {
    // localStorage 不可用时忽略，本次会话内仍按内存顺序显示
  }
}

/** 把 from 位置的元素挪到 to 位置，返回新数组（不修改原数组） */
export function moveToken<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) {
    return list.slice()
  }
  const next = list.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/**
 * 当前层级的条目：直接子文件夹 + 直属题库（根目录还包括 folderId 失效的题库）。
 * 有保存过的顺序就按保存的顺序；没保存过的条目排在保存过的条目之后，保持输入顺序（文件夹在前）。
 */
export function listDirEntries(
  folders: Folder[],
  banks: Bank[],
  folderId: string | null,
  orderMap: OrderMap,
): DirEntry[] {
  const folderIds = new Set(folders.map((folder) => folder.id))
  const entries: DirEntry[] = []
  for (const folder of folders) {
    if ((folder.parentId ?? null) === folderId) {
      entries.push({ kind: 'folder', id: folder.id, name: folder.name })
    }
  }
  for (const bank of banks) {
    const belongs =
      folderId === null
        ? !bank.folderId || !folderIds.has(bank.folderId)
        : bank.folderId === folderId
    if (belongs) entries.push({ kind: 'bank', id: bank.id, name: bank.name })
  }
  const order = orderMap[dirOrderKey(folderId)] ?? []
  if (!order.length) return entries
  const rank = new Map<string, number>()
  order.forEach((key, index) => {
    if (!rank.has(key)) rank.set(key, index)
  })
  const indexed = entries.map((entry, index) => ({ entry, index }))
  indexed.sort((a, b) => {
    const ra = rank.get(entryKey(a.entry.kind, a.entry.id))
    const rb = rank.get(entryKey(b.entry.kind, b.entry.id))
    if (ra === undefined && rb === undefined) return a.index - b.index
    if (ra === undefined) return 1
    if (rb === undefined) return -1
    return ra - rb
  })
  return indexed.map((item) => item.entry)
}
