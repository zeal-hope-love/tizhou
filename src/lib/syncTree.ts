import type { PeerBankInfo, PeerFolderInfo } from './sync'

export interface SyncFolderNode {
  id: string
  name: string
  depth: number
  /** 该文件夹整棵子树的题库 id（含下级文件夹里的题库） */
  bankIds: string[]
  bankCount: number
  questionCount: number
}

export interface SyncFolderTree {
  folders: SyncFolderNode[]
  unclassified: PeerBankInfo[]
}

interface TempFolderNode {
  folder: PeerFolderInfo
  direct: PeerBankInfo[]
  children: TempFolderNode[]
}

/**
 * 把对方的文件夹 / 题库清单整理成可渲染的文件夹树：
 * - folders 按深度优先前序展开（父在子前），depth 从 0 开始；
 * - 子树里没有任何题库的文件夹会被剪掉；
 * - bankIds / bankCount / questionCount 按整棵子树汇总；
 * - unclassified = folderId 为空或指向不存在文件夹的题库。
 */
export function buildPeerFolderTree(
  banks: PeerBankInfo[],
  folders: PeerFolderInfo[],
): SyncFolderTree {
  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const childrenByParent = new Map<string, PeerFolderInfo[]>()
  const roots: PeerFolderInfo[] = []

  for (const folder of folders) {
    const parentId = folder.parentId
    if (parentId && parentId !== folder.id && folderById.has(parentId)) {
      const list = childrenByParent.get(parentId)
      if (list) list.push(folder)
      else childrenByParent.set(parentId, [folder])
    } else {
      roots.push(folder)
    }
  }

  const directByFolder = new Map<string, PeerBankInfo[]>()
  const unclassified: PeerBankInfo[] = []
  for (const bank of banks) {
    const folderId = bank.folderId
    if (folderId && folderById.has(folderId)) {
      const list = directByFolder.get(folderId)
      if (list) list.push(bank)
      else directByFolder.set(folderId, [bank])
    } else {
      unclassified.push(bank)
    }
  }

  const visited = new Set<string>()
  const build = (folder: PeerFolderInfo): TempFolderNode | null => {
    if (visited.has(folder.id)) return null
    visited.add(folder.id)
    const children: TempFolderNode[] = []
    for (const child of childrenByParent.get(folder.id) ?? []) {
      const node = build(child)
      if (node) children.push(node)
    }
    return {
      folder,
      direct: directByFolder.get(folder.id) ?? [],
      children,
    }
  }

  const topNodes: TempFolderNode[] = []
  for (const folder of roots) {
    const node = build(folder)
    if (node) topNodes.push(node)
  }
  // 孤儿 / 环上的文件夹也兜底成根，避免整棵子树丢失（与 folderOptions 的做法一致）
  for (const folder of folders) {
    const node = build(folder)
    if (node) topNodes.push(node)
  }

  const summaries = new Map<TempFolderNode, { ids: string[]; questions: number }>()
  const summarize = (node: TempFolderNode): { ids: string[]; questions: number } => {
    const ids = node.direct.map((bank) => bank.id)
    let questions = node.direct.reduce((sum, bank) => sum + bank.questionCount, 0)
    for (const child of node.children) {
      const sub = summarize(child)
      ids.push(...sub.ids)
      questions += sub.questions
    }
    const result = { ids, questions }
    summaries.set(node, result)
    return result
  }

  const out: SyncFolderNode[] = []
  const emit = (node: TempFolderNode, depth: number): void => {
    const info = summaries.get(node)
    if (!info || info.ids.length === 0) return
    out.push({
      id: node.folder.id,
      name: node.folder.name,
      depth,
      bankIds: info.ids,
      bankCount: info.ids.length,
      questionCount: info.questions,
    })
    for (const child of node.children) emit(child, depth + 1)
  }

  for (const node of topNodes) summarize(node)
  for (const node of topNodes) emit(node, 0)

  return { folders: out, unclassified }
}
