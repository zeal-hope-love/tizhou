import type { Folder } from '../types'
import { uid } from './utils'

export interface FolderOption {
  id: string
  name: string
  depth: number
  /** 从顶级到当前的完整路径，如「专业课 / 高等数学」 */
  path: string
}

/** 清理非法 parentId：父文件夹不存在、指向自己或形成环时，归回顶级 */
export function sanitizeFolders(folders: Folder[]): Folder[] {
  const result = folders.map((folder) => ({ ...folder }))
  const byId = new Map(result.map((folder) => [folder.id, folder]))
  for (const folder of result) {
    if (!folder.parentId) continue
    if (folder.parentId === folder.id || !byId.has(folder.parentId)) {
      folder.parentId = undefined
    }
  }
  // 环：沿着 parentId 一直往上走，走回自己就断开当前这条边
  for (const folder of result) {
    if (!folder.parentId) continue
    const seen = new Set<string>([folder.id])
    let cursor: string | undefined = folder.parentId
    while (cursor) {
      if (seen.has(cursor)) {
        folder.parentId = undefined
        break
      }
      seen.add(cursor)
      cursor = byId.get(cursor)?.parentId
    }
  }
  return result
}

/** 直接子文件夹（保持传入顺序） */
export function folderChildren(folders: Folder[], parentId: string | null): Folder[] {
  return folders.filter((folder) => (folder.parentId ?? null) === parentId)
}

/** 从顶级到当前文件夹的路径；找不到或断链时尽量返回已找到的部分 */
export function folderPath(folders: Folder[], id: string): Folder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const path: Folder[] = []
  const seen = new Set<string>()
  let cursor: string | undefined = id
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const folder = byId.get(cursor)
    if (!folder) break
    path.unshift(folder)
    cursor = folder.parentId
  }
  return path
}

/** 文件夹完整路径文案；空 / 根目录返回空串 */
export function folderPathName(folders: Folder[], id: string | null | undefined): string {
  if (!id) return ''
  return folderPath(folders, id)
    .map((folder) => folder.name)
    .join(' / ')
}

/** 包括自身在内的所有子孙文件夹 id */
export function folderDescendantIds(folders: Folder[], id: string): Set<string> {
  const result = new Set<string>([id])
  const queue = [id]
  while (queue.length) {
    const current = queue.shift() as string
    for (const child of folders) {
      if (child.parentId === current && !result.has(child.id)) {
        result.add(child.id)
        queue.push(child.id)
      }
    }
  }
  return result
}

/** 把若干文件夹 id 扩成「自身 + 全部祖先 id」，用于备份 / 同步时带全路径 */
export function collectFolderClosure(folders: Folder[], ids: Iterable<string>): Set<string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const result = new Set<string>()
  for (const id of ids) {
    let cursor: string | undefined = id
    while (cursor && !result.has(cursor)) {
      const folder = byId.get(cursor)
      if (!folder) break
      result.add(cursor)
      cursor = folder.parentId
    }
  }
  return result
}

/** 下拉选择用的深度优先列表（带层级缩进信息） */
export function folderOptions(
  folders: Folder[],
  options: { excludeIds?: Set<string> } = {},
): FolderOption[] {
  const exclude = options.excludeIds
  const result: FolderOption[] = []
  const visited = new Set<string>()
  const byParent = new Map<string | null, Folder[]>()
  for (const folder of folders) {
    const key = folder.parentId ?? null
    const list = byParent.get(key)
    if (list) list.push(folder)
    else byParent.set(key, [folder])
  }
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of byParent.get(parentId) ?? []) {
      if (visited.has(folder.id)) continue
      visited.add(folder.id)
      if (!exclude?.has(folder.id)) {
        result.push({
          id: folder.id,
          name: folder.name,
          depth,
          path: folderPath(folders, folder.id)
            .map((item) => item.name)
            .join(' / '),
        })
      }
      walk(folder.id, depth + 1)
    }
  }
  walk(null, 0)
  // 孤儿（父 id 已不存在）和环上的文件夹也不能丢，补到列表末尾
  for (const folder of folders) {
    if (visited.has(folder.id)) continue
    visited.add(folder.id)
    if (!exclude?.has(folder.id)) {
      result.push({ id: folder.id, name: folder.name, depth: 0, path: folder.name })
    }
    walk(folder.id, 1)
  }
  return result
}

/** 文件夹名规范化（仅用于比较）：NFKC → 连续空白压成一个空格 → 去首尾空白 → 小写 */
export function normalizeFolderName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** 文件夹的路径身份：从顶级到当前的规范名用 "/" 连接；空 / 找不到返回空串 */
export function folderPathKey(folders: Folder[], id: string | null | undefined): string {
  if (!id) return ''
  const path = folderPath(folders, id)
  if (!path.length) return ''
  return path.map((folder) => normalizeFolderName(folder.name)).join('/')
}

/** 同父 + 规范化同名的直接子文件夹（取数组第一个） */
export function findChildFolder(
  folders: Folder[],
  parentId: string | null | undefined,
  name: string,
): Folder | undefined {
  const parent = parentId ?? null
  const target = normalizeFolderName(name)
  return folders.find(
    (folder) =>
      (folder.parentId ?? null) === parent && normalizeFolderName(folder.name) === target,
  )
}

/** 逐级查找或新建文件夹路径；baseId 是起点父文件夹，空 segments 返回 folderId = baseId */
export function ensureFolderPath(
  folders: Folder[],
  segments: string[],
  baseId?: string | null,
): { folders: Folder[]; folderId: string | null; created: number } {
  const next = folders.slice()
  let parentId: string | null = baseId ?? null
  let created = 0
  for (const segment of segments) {
    const name = segment.normalize('NFKC').replace(/\s+/g, ' ').trim()
    if (!name) continue
    const existing = findChildFolder(next, parentId, name)
    if (existing) {
      parentId = existing.id
      continue
    }
    const folder: Folder = {
      id: uid(),
      name,
      createdAt: Date.now(),
      ...(parentId ? { parentId } : {}),
    }
    next.push(folder)
    parentId = folder.id
    created += 1
  }
  return { folders: next, folderId: parentId, created }
}

export interface FolderMergeResult {
  folders: Folder[]
  idMap: Map<string, string>
  added: number
}

/**
 * 按路径身份合并文件夹（先 sanitize 输入，父先子后）：
 * 1. 本地已有同 id → 复用，并在能映射时把本地 parentId 改成映射后的父；
 * 2. 映射后的父下已有规范化同名 → 复用；
 * 3. 否则新建：id 未被占用则沿用 incoming.id，否则 uid()。
 */
export function mergeFoldersByPath(
  current: Folder[],
  incoming: Folder[],
): FolderMergeResult {
  const folders = sanitizeFolders(current)
  const source = sanitizeFolders(incoming)
  const idMap = new Map<string, string>()
  let added = 0

  const ordered = source
    .slice()
    .sort((a, b) => folderPath(source, a.id).length - folderPath(source, b.id).length)

  for (const item of ordered) {
    const same = folders.find((folder) => folder.id === item.id)
    if (same) {
      idMap.set(item.id, same.id)
      if (item.parentId) {
        const mappedParent = idMap.get(item.parentId)
        if (mappedParent) same.parentId = mappedParent
      }
      continue
    }

    const mappedParent = item.parentId ? idMap.get(item.parentId) ?? null : null
    const matched = findChildFolder(folders, mappedParent, item.name)
    if (matched) {
      idMap.set(item.id, matched.id)
      continue
    }

    const id = folders.some((folder) => folder.id === item.id) ? uid() : item.id
    const created: Folder = { ...item, id }
    if (mappedParent) created.parentId = mappedParent
    else delete created.parentId
    folders.push(created)
    idMap.set(item.id, id)
    added += 1
  }

  return { folders: sanitizeFolders(folders), idMap, added }
}
