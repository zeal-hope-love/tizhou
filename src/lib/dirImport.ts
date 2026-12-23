export interface PickedFile {
  file: File
  path: string[]
}

/** 从 webkitRelativePath / entry.fullPath 之类的路径里取「所在目录」的段落（去掉最后一段文件名） */
function dirSegments(pathLike: string): string[] {
  const parts = pathLike.split(/[\\/]+/).filter(Boolean)
  if (parts.length <= 1) return []
  return parts.slice(0, -1)
}

/** <input webkitdirectory> / 多选文件得到的 FileList → PickedFile[]（path 含最外层文件夹名） */
export function filesFromInput(files: FileList | File[]): PickedFile[] {
  return Array.from(files).map((file) => ({
    file,
    path: dirSegments(
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '',
    ),
  }))
}

function readEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    reader.readEntries(resolve, reject)
  })
}

async function readAllEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = []
  for (;;) {
    const batch = await readEntries(reader)
    if (!batch.length) break
    entries.push(...batch)
  }
  return entries
}

async function walkEntry(entry: FileSystemEntry): Promise<PickedFile[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject)
    })
    return [{ file, path: dirSegments(entry.fullPath) }]
  }
  if (entry.isDirectory) {
    const directory = entry as FileSystemDirectoryEntry
    const children = await readAllEntries(directory.createReader())
    const picked: PickedFile[] = []
    for (const child of children) picked.push(...(await walkEntry(child)))
    return picked
  }
  return []
}

/**
 * 拖入文件 / 文件夹：优先用 webkitGetAsEntry 递归目录（readEntries 循环读到空），
 * 不支持 entry 时回退 DataTransfer.files（path 为空）。
 */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<PickedFile[]> {
  const items = dt?.items ? Array.from(dt.items) : []
  // 必须在事件回调的同步阶段把所有 entry 取出；await 之后 DataTransfer 可能失效
  const roots: FileSystemEntry[] = []
  for (const item of items) {
    if (item.kind !== 'file' || typeof item.webkitGetAsEntry !== 'function') continue
    try {
      const entry = item.webkitGetAsEntry()
      if (entry) roots.push(entry)
    } catch {
      // 个别环境调用会抛错，走下方 dt.files 回退
    }
  }
  if (roots.length) {
    const picked: PickedFile[] = []
    for (const root of roots) picked.push(...(await walkEntry(root)))
    return picked
  }
  return Array.from(dt?.files ?? []).map((file) => ({ file, path: [] }))
}
