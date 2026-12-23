import type { Folder } from '../types'
import { folderOptions } from '../lib/folders'

export interface FolderSelectProps {
  folders: Folder[]
  value: string
  onChange: (value: string) => void
  /** 空值选项文案；传 null 则不渲染空值选项 */
  emptyLabel?: string | null
  excludeIds?: Set<string>
  className?: string
  ariaLabel?: string
  disabled?: boolean
}

/**
 * 嵌套文件夹下拉选择：按 folderOptions 的深度优先顺序渲染，
 * 用全角空格缩进直观表示层级；value 是文件夹 id，空串表示「空值选项」。
 */
export function FolderSelect({
  folders,
  value,
  onChange,
  emptyLabel = '根目录',
  excludeIds,
  className,
  ariaLabel,
  disabled = false,
}: FolderSelectProps) {
  const options = folderOptions(folders, { excludeIds })
  return (
    <select
      className={className}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={ariaLabel}
      disabled={disabled}
    >
      {emptyLabel !== null && <option value="">{emptyLabel ?? '根目录'}</option>}
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {'　'.repeat(option.depth) + option.name}
        </option>
      ))}
    </select>
  )
}

export default FolderSelect
