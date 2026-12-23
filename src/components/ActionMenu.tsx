import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** 触发菜单的锚点：按钮 / 行的视口坐标快照，以及可选的触发元素。 */
export interface ActionMenuAnchor {
  rect: DOMRect
  /** 触发按钮；在它上面按下 pointerdown 时不算「点击外部」，交给按钮自身做 toggle */
  el?: HTMLElement | null
}

export interface ActionMenuItem {
  key: string
  label: string
  icon?: ReactNode
  danger?: boolean
  /** 右侧附加内容（当前文件夹名、展开箭头等） */
  trailing?: ReactNode
  onSelect: () => void
}

interface Props {
  anchor: ActionMenuAnchor
  onClose: () => void
  ariaLabel?: string
  /** 数据驱动菜单项；不传 items 时渲染 children（自定义内容，如「移动到文件夹」二级视图） */
  items?: ActionMenuItem[]
  children?: ReactNode
}

/** 气泡与锚点之间的间距 */
const GAP = 6
/** 气泡与视口边缘的最小距离 */
const EDGE = 8

/**
 * 锚定在触发按钮旁的小气泡菜单（与 CreateMenu 同款）：
 * createPortal 到 document.body，position: fixed；默认贴锚点下方 6px 并右对齐，
 * 下方空间不足翻到上方，左右方向 clamp 在视口内 8px。
 */
export function ActionMenu({ anchor, onClose, ariaLabel, items, children }: Props) {
  const menuRef = useRef<HTMLDivElement | null>(null)

  // 先测量实际尺寸再写 top/left：在浏览器绘制前完成，不会先闪在左上角
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    const place = () => {
      const { rect } = anchor
      const vw = document.documentElement.clientWidth || window.innerWidth
      const vh = window.innerHeight

      menu.style.maxHeight = ''
      const width = menu.offsetWidth
      const naturalHeight = menu.offsetHeight
      const spaceBelow = vh - rect.bottom - GAP - EDGE
      const spaceAbove = rect.top - GAP - EDGE
      const flip =
        naturalHeight > spaceBelow && (naturalHeight <= spaceAbove || spaceAbove > spaceBelow)
      const room = Math.max(48, flip ? spaceAbove : spaceBelow)
      menu.style.maxHeight = `${Math.min(naturalHeight, room)}px`
      const height = menu.offsetHeight

      let top = flip ? rect.top - GAP - height : rect.bottom + GAP
      top = Math.max(EDGE, Math.min(top, vh - EDGE - height))
      let left = rect.right - width
      left = Math.max(EDGE, Math.min(left, vw - EDGE - width))

      menu.style.top = `${Math.round(top)}px`
      menu.style.left = `${Math.round(left)}px`
      menu.style.visibility = 'visible'
    }

    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(menu)
    return () => {
      observer?.disconnect()
    }
  })

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (anchor.el?.contains(target)) return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    const onScroll = (event: Event) => {
      const target = event.target as Node | null
      // 菜单内部（文件夹列表）滚动不关闭，只关页面滚动
      if (target && menuRef.current?.contains(target)) return
      onClose()
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [anchor, onClose])

  return createPortal(
    <div ref={menuRef} className="action-menu" role="menu" aria-label={ariaLabel}>
      {items
        ? items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className={`action-menu-item${item.danger ? ' danger' : ''}`}
              onClick={item.onSelect}
            >
              {item.icon}
              <span className="action-menu-label">{item.label}</span>
              {item.trailing}
            </button>
          ))
        : children}
    </div>,
    document.body,
  )
}
