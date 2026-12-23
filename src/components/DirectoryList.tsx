import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, Check, Folder as FolderIcon, MoreHorizontal } from 'lucide-react'
import type { DirEntry } from '../lib/browseOrder'
import type { ActionMenuAnchor } from './ActionMenu'
import { entryKey, moveToken } from '../lib/browseOrder'
import type { Folder } from '../types'
import { folderDescendantIds } from '../lib/folders'
import { tapFeedback } from '../lib/haptics'
import { FolderSelect } from './FolderSelect'
import { Modal } from './Modal'

interface Props {
  entries: DirEntry[]
  folders: Folder[]
  onOpen: (entry: DirEntry) => void
  onMore: (entry: DirEntry, anchor: ActionMenuAnchor) => void
  /** 拖拽结束后新的条目 key 顺序 */
  onReorder: (tokens: string[]) => void
  onBatchMove: (entries: DirEntry[], targetFolderId: string | null) => void
  onBatchDelete: (entries: DirEntry[]) => void
  emptyText?: ReactNode
}

interface PointerInfo {
  key: string
  index: number
  x: number
  y: number
  pointerId: number
}

/** 长按多久进入可拖拽状态（ms） */
const ARM_DELAY = 420
/** 按住后纵向移动超过这个距离才算拖动排序；小于它松手 = 原地长按，进入批量选择（px） */
const DRAG_SLOP = 10

/**
 * 文件夹 / 题库统一目录列表：
 * - 行 = 图标 + 名称 + 最右 ⋯；
 * - 长按后原地松手（允许轻微抖动）= 选中当前项并进入批量操作；
 * - 长按后上下拖动 = 调整顺序（松手后回调 onReorder，由调用方持久化）。
 */
export function DirectoryList({
  entries,
  folders,
  onOpen,
  onMore,
  onReorder,
  onBatchMove,
  onBatchDelete,
  emptyText,
}: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batchActive, setBatchActive] = useState(false)
  const [armedKey, setArmedKey] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ key: string; from: number; over: number } | null>(null)
  const [batchMoveOpen, setBatchMoveOpen] = useState(false)
  const [batchTarget, setBatchTarget] = useState('')
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)

  const listRef = useRef<HTMLUListElement | null>(null)
  const pointerRef = useRef<PointerInfo | null>(null)
  const pressTimer = useRef<number | null>(null)
  const suppressUntil = useRef(0)
  const dragCenters = useRef<number[]>([])
  /** 手势阶段：长按计时中 / 已按住待定 / 拖动排序中；用 ref 保证 pointermove 高频触发时读到最新值 */
  const gestureRef = useRef<'idle' | 'armed' | 'drag'>('idle')
  const dragRef = useRef<{ key: string; from: number; over: number } | null>(null)

  const clearTimers = () => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
  }

  useEffect(() => clearTimers, [])

  const gestureActive = armedKey !== null || drag !== null
  useEffect(() => {
    if (!gestureActive) return
    // 长按后浏览器已经认定可能滚动：用非 passive 的 touchmove 阻止页面滚动
    const onTouchMove = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault()
    }
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => window.removeEventListener('touchmove', onTouchMove)
  }, [gestureActive])

  const toggleSelected = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const exitBatch = () => {
    gestureRef.current = 'idle'
    setBatchActive(false)
    setSelected(new Set())
    setBatchMoveOpen(false)
    setBatchDeleteOpen(false)
  }

  const enterBatch = (key: string) => {
    gestureRef.current = 'idle'
    dragRef.current = null
    setDrag(null)
    setArmedKey(null)
    setBatchActive(true)
    setSelected(new Set([key]))
    suppressUntil.current = Date.now() + 500
    tapFeedback(15)
  }

  const beginArm = (key: string) => {
    gestureRef.current = 'armed'
    setArmedKey(key)
    suppressUntil.current = Date.now() + 800
    tapFeedback(15)
  }

  const computeOver = (clientY: number): number => {
    const centers = dragCenters.current
    if (!centers.length) return 0
    // 取离手指最近的行中心：越过相邻两行的中线才换位，避免刚拖动就跳一格
    let over = 0
    let best = Number.POSITIVE_INFINITY
    centers.forEach((center, index) => {
      const delta = Math.abs(clientY - center)
      if (delta < best) {
        best = delta
        over = index
      }
    })
    return over
  }

  const startDrag = (info: PointerInfo, clientY: number) => {
    gestureRef.current = 'drag'
    setArmedKey(null)
    const rows = listRef.current
      ? Array.from(listRef.current.querySelectorAll<HTMLElement>('.dir-row'))
      : []
    dragCenters.current = rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return rect.top + rect.height / 2
    })
    // 用当前手指位置直接算出落点：快速一甩只有一次 move 事件时也不会漏掉换位
    const over = computeOver(clientY)
    const next = { key: info.key, from: info.index, over }
    dragRef.current = next
    setDrag(next)
  }

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    key: string,
    index: number,
  ) => {
    if (batchActive) return
    // 只认第一根手指：多指同时按不会打断 / 重置正在进行的长按
    if (!event.isPrimary) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as Element).closest('button')) return
    suppressUntil.current = 0
    gestureRef.current = 'idle'
    dragRef.current = null
    pointerRef.current = {
      key,
      index,
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 个别 WebView 不支持 pointer capture，忽略
    }
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null
      beginArm(key)
    }, ARM_DELAY)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const info = pointerRef.current
    if (!info || batchActive) return
    if (event.pointerId !== info.pointerId) return
    const distance = Math.hypot(event.clientX - info.x, event.clientY - info.y)
    if (gestureRef.current === 'armed') {
      if (Math.abs(event.clientY - info.y) > DRAG_SLOP) startDrag(info, event.clientY)
      return
    }
    if (gestureRef.current === 'drag') {
      const current = dragRef.current
      if (!current) return
      const over = computeOver(event.clientY)
      if (over !== current.over) {
        const next = { ...current, over }
        dragRef.current = next
        setDrag(next)
      }
      return
    }
    if (distance > 8) {
      clearTimers()
      pointerRef.current = null
      suppressUntil.current = Date.now() + 300
    }
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const info = pointerRef.current
    if (info && event.pointerId !== info.pointerId) return
    const mode = gestureRef.current
    if (mode === 'drag') {
      const finished = dragRef.current
      gestureRef.current = 'idle'
      dragRef.current = null
      setDrag(null)
      pointerRef.current = null
      clearTimers()
      // 拖过就不当成点击，避免松手后触发行点击
      suppressUntil.current = Date.now() + 500
      if (finished && finished.over !== finished.from) {
        const base = entries.map((entry) => entryKey(entry.kind, entry.id))
        onReorder(moveToken(base, finished.from, finished.over))
      } else if (finished) {
        // 抖了一下又落回原来那一行：等同于原地长按松手，进入批量选择
        enterBatch(finished.key)
      }
      return
    }
    if (mode === 'armed') {
      const key = info?.key ?? armedKey
      pointerRef.current = null
      clearTimers()
      if (key) enterBatch(key)
      return
    }
    clearTimers()
    pointerRef.current = null
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    const info = pointerRef.current
    if (info && event.pointerId !== info.pointerId) return
    clearTimers()
    pointerRef.current = null
    gestureRef.current = 'idle'
    dragRef.current = null
    setArmedKey(null)
    setDrag(null)
    suppressUntil.current = 0
  }

  const displayEntries = drag ? moveToken(entries, drag.from, drag.over) : entries
  const selectedEntries = entries.filter((entry) =>
    selected.has(entryKey(entry.kind, entry.id)),
  )
  const allSelected = entries.length > 0 && selected.size === entries.length
  const toggleAll = () => {
    if (allSelected) setSelected(new Set())
    else setSelected(new Set(entries.map((entry) => entryKey(entry.kind, entry.id))))
  }
  const batchExcludeIds = new Set<string>()
  for (const entry of selectedEntries) {
    if (entry.kind !== 'folder') continue
    for (const id of folderDescendantIds(folders, entry.id)) batchExcludeIds.add(id)
  }

  return (
    <>
      {entries.length === 0 ? (
        <div className="dir-empty">{emptyText ?? '这里还没有内容'}</div>
      ) : (
        <ul
          ref={listRef}
          className={`dir-list${batchActive ? ' dir-batch' : ''}`}
        >
          {displayEntries.map((entry, index) => {
            const key = entryKey(entry.kind, entry.id)
            const isSelected = selected.has(key)
            const isDragging = drag?.key === key
            return (
              <li key={key} className="dir-item">
                <div
                  className={`dir-row${isDragging ? ' dragging' : ''}${
                    armedKey === key ? ' armed' : ''
                  }${batchActive && isSelected ? ' selected' : ''}`}
                  data-dir-key={key}
                  role={batchActive ? 'checkbox' : 'button'}
                  aria-checked={batchActive ? isSelected : undefined}
                  aria-label={batchActive ? undefined : `${entry.kind === 'folder' ? '文件夹' : '题库'}：${entry.name}`}
                  tabIndex={0}
                  onClick={() => {
                    if (Date.now() < suppressUntil.current) return
                    if (batchActive) toggleSelected(key)
                    else onOpen(entry)
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    if (batchActive) toggleSelected(key)
                    else onOpen(entry)
                  }}
                  onPointerDown={(event) => handlePointerDown(event, key, index)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerCancel}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    // 触屏长按也会触发 contextmenu：按压中不弹菜单，避免打断长按拖拽 / 批量选择
                    if (!batchActive && pointerRef.current === null) {
                      onMore(entry, { rect: event.currentTarget.getBoundingClientRect() })
                    }
                  }}
                >
                  {batchActive && (
                    <span
                      className={`dir-check${isSelected ? ' on' : ''}`}
                      aria-hidden="true"
                    >
                      {isSelected && <Check size={13} strokeWidth={3} />}
                    </span>
                  )}
                  <span className={`dir-row-icon ${entry.kind}`} aria-hidden="true">
                    {entry.kind === 'folder' ? <FolderIcon size={18} /> : <BookOpen size={18} />}
                  </span>
                  <span className="dir-row-name">{entry.name}</span>
                  {!batchActive && (
                    <button
                      type="button"
                      className="dir-row-more icon-btn"
                      aria-haspopup="menu"
                      aria-label={`${entry.kind === 'folder' ? '文件夹' : '题库'}操作：${entry.name}`}
                      title="更多"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation()
                        onMore(entry, {
                          rect: event.currentTarget.getBoundingClientRect(),
                          el: event.currentTarget,
                        })
                      }}
                    >
                      <MoreHorizontal size={18} />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {batchActive &&
        createPortal(
          <div className="dir-batch-bar" role="region" aria-label="批量操作">
            <span className="dir-batch-count">已选 {selected.size} 项</span>
            <div className="dir-batch-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
                {allSelected ? '取消全选' : '全选'}
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={!selected.size}
                onClick={() => {
                  setBatchTarget('')
                  setBatchMoveOpen(true)
                }}
              >
                移动
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={!selected.size}
                onClick={() => setBatchDeleteOpen(true)}
              >
                删除
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={exitBatch}>
                取消
              </button>
            </div>
          </div>,
          document.body,
        )}

      <Modal
        open={batchMoveOpen}
        title="移动到文件夹"
        onClose={() => setBatchMoveOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setBatchMoveOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!selected.size}
              onClick={() => {
                onBatchMove(selectedEntries, batchTarget || null)
                setBatchMoveOpen(false)
                exitBatch()
              }}
            >
              移动
            </button>
          </>
        }
      >
        <label className="field">
          <span>目标文件夹</span>
          <FolderSelect
            folders={folders}
            value={batchTarget}
            onChange={setBatchTarget}
            emptyLabel="根目录"
            ariaLabel="目标文件夹"
            excludeIds={batchExcludeIds}
          />
        </label>
      </Modal>

      <Modal
        open={batchDeleteOpen}
        title="删除所选"
        onClose={() => setBatchDeleteOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setBatchDeleteOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                onBatchDelete(selectedEntries)
                setBatchDeleteOpen(false)
                exitBatch()
              }}
            >
              删除 {selected.size} 项
            </button>
          </>
        }
      >
        <p>确定删除选中的 {selected.size} 项吗？删除后无法恢复。</p>
        <p className="muted small">
          文件夹里的题库会移到根目录，子文件夹会移到上一级。
        </p>
      </Modal>
    </>
  )
}
