import { useEffect, useRef, useState } from 'react'
import { BookOpen, FolderPlus, Plus } from 'lucide-react'

interface Props {
  onNewBank: () => void
  onNewFolder: () => void
}

/** 文件夹（含根目录）头部的「＋」图标按钮：点开选择新建题库 / 新建文件夹 */
export function CreateMenu({ onNewBank, onNewFolder }: Props) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="create-menu" ref={rootRef}>
      <button
        type="button"
        className="icon-btn create-menu-btn"
        aria-label="新建"
        aria-haspopup="menu"
        aria-expanded={open}
        title="新建"
        onClick={() => setOpen((value) => !value)}
      >
        <Plus size={20} />
      </button>
      {open && (
        <div className="create-menu-pop" role="menu" aria-label="新建">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onNewBank()
            }}
          >
            <BookOpen size={16} /> 新建题库
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onNewFolder()
            }}
          >
            <FolderPlus size={16} /> 新建文件夹
          </button>
        </div>
      )}
    </div>
  )
}
