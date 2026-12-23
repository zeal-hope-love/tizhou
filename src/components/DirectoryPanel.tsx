import { useState } from 'react'
import {
  ArrowUpFromLine,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderInput,
  Pencil,
  Trash2,
} from 'lucide-react'
import type { Bank, Folder } from '../types'
import type { DirEntry, OrderMap } from '../lib/browseOrder'
import { listDirEntries } from '../lib/browseOrder'
import { folderDescendantIds, folderOptions, folderPathName } from '../lib/folders'
import { ActionMenu, type ActionMenuItem, type ActionMenuAnchor } from './ActionMenu'
import { DirectoryList } from './DirectoryList'
import { FolderSelect } from './FolderSelect'
import { Modal } from './Modal'
import { useToast } from './Toast'

export interface DirectoryCallbacks {
  onOpenBank: (id: string) => void
  onOpenFolder: (id: string) => void
  onReorder: (folderId: string | null, tokens: string[]) => void
  onRenameBank: (id: string, name: string) => void
  onDeleteBank: (id: string) => void
  onMoveBank: (id: string, folderId: string | null) => void
  onRenameFolder: (id: string, name: string) => void
  onMoveFolder: (id: string, parentId: string | null) => void
  onDeleteFolder: (id: string) => void
  onBatchMove: (entries: DirEntry[], targetFolderId: string | null) => void
  onBatchDelete: (entries: DirEntry[]) => void
}

interface Props extends DirectoryCallbacks {
  folderId: string | null
  banks: Bank[]
  folders: Folder[]
  orderMap: OrderMap
  emptyText: string
}

interface ActionMenuState {
  kind: 'bank' | 'folder'
  id: string
  anchor: ActionMenuAnchor
}

/** 一个目录层级的完整浏览区：目录列表 + 行内 ⋯ 锚定操作气泡 + 重命名 / 移动 / 删除弹窗。 */
export function DirectoryPanel({
  folderId,
  banks,
  folders,
  orderMap,
  emptyText,
  ...callbacks
}: Props) {
  const toast = useToast()
  const entries = listDirEntries(folders, banks, folderId, orderMap)
  const [actionMenu, setActionMenu] = useState<ActionMenuState | null>(null)
  const [bankMenuView, setBankMenuView] = useState<'actions' | 'folders'>('actions')
  const [renameBank, setRenameBank] = useState<{ id: string; name: string } | null>(null)
  const [deleteBankId, setDeleteBankId] = useState<string | null>(null)
  const [renameFolder, setRenameFolder] = useState<{ id: string; name: string } | null>(null)
  const [moveFolderId, setMoveFolderId] = useState<string | null>(null)
  const [moveFolderTarget, setMoveFolderTarget] = useState('')
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null)

  const actionBank =
    actionMenu?.kind === 'bank' ? (banks.find((bank) => bank.id === actionMenu.id) ?? null) : null
  const actionFolder =
    actionMenu?.kind === 'folder'
      ? (folders.find((folder) => folder.id === actionMenu.id) ?? null)
      : null
  const deletingBank = deleteBankId ? (banks.find((bank) => bank.id === deleteBankId) ?? null) : null
  const deletingFolder = deleteFolderId
    ? (folders.find((folder) => folder.id === deleteFolderId) ?? null)
    : null
  const movingFolder = moveFolderId
    ? (folders.find((folder) => folder.id === moveFolderId) ?? null)
    : null

  const exportBankJson = (bank: Bank) => {
    const blob = new Blob([JSON.stringify(bank, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${bank.name}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    toast(`已导出「${bank.name}」`, 'ok')
  }

  const closeActionMenu = () => {
    setActionMenu(null)
    setBankMenuView('actions')
  }

  const effectiveBankFolderId =
    actionBank?.folderId && folders.some((folder) => folder.id === actionBank.folderId)
      ? actionBank.folderId
      : ''
  const bankActionFolderName = effectiveBankFolderId
    ? folderPathName(folders, effectiveBankFolderId) || '根目录'
    : '根目录'
  const bankFolderChoices = folderOptions(folders)

  const moveActionBank = (target: string | null) => {
    if (!actionBank) return
    callbacks.onMoveBank(actionBank.id, target)
    toast(target ? `已移动到「${folderPathName(folders, target)}」` : '已移到根目录', 'ok')
    closeActionMenu()
  }

  const actionBankItems: ActionMenuItem[] = actionBank
    ? [
        {
          key: 'rename',
          label: '重命名',
          icon: <Pencil size={17} />,
          onSelect: () => {
            setRenameBank({ id: actionBank.id, name: actionBank.name })
            closeActionMenu()
          },
        },
        {
          key: 'move',
          label: '移动到文件夹',
          icon: <FolderInput size={17} />,
          trailing: (
            <>
              <span className="action-menu-current">{bankActionFolderName}</span>
              <ChevronRight size={15} className="action-menu-chevron" aria-hidden="true" />
            </>
          ),
          onSelect: () => setBankMenuView('folders'),
        },
        {
          key: 'export',
          label: '导出 JSON',
          icon: <ArrowUpFromLine size={17} />,
          onSelect: () => {
            exportBankJson(actionBank)
            closeActionMenu()
          },
        },
        {
          key: 'delete',
          label: '删除题库',
          icon: <Trash2 size={17} />,
          danger: true,
          onSelect: () => {
            setDeleteBankId(actionBank.id)
            closeActionMenu()
          },
        },
      ]
    : []

  const actionFolderItems: ActionMenuItem[] = actionFolder
    ? [
        {
          key: 'rename',
          label: '重命名',
          icon: <Pencil size={17} />,
          onSelect: () => {
            setRenameFolder({ id: actionFolder.id, name: actionFolder.name })
            closeActionMenu()
          },
        },
        {
          key: 'move',
          label: '移动到文件夹',
          icon: <FolderInput size={17} />,
          onSelect: () => {
            setMoveFolderId(actionFolder.id)
            setMoveFolderTarget(actionFolder.parentId ?? '')
            closeActionMenu()
          },
        },
        {
          key: 'delete',
          label: '删除文件夹',
          icon: <Trash2 size={17} />,
          danger: true,
          onSelect: () => {
            setDeleteFolderId(actionFolder.id)
            closeActionMenu()
          },
        },
      ]
    : []

  return (
    <>
      <DirectoryList
        entries={entries}
        folders={folders}
        emptyText={emptyText}
        onOpen={(entry) => {
          if (entry.kind === 'folder') callbacks.onOpenFolder(entry.id)
          else callbacks.onOpenBank(entry.id)
        }}
        onMore={(entry, anchor) => {
          setActionMenu((prev) =>
            prev && prev.kind === entry.kind && prev.id === entry.id
              ? null
              : { kind: entry.kind, id: entry.id, anchor },
          )
          setBankMenuView('actions')
        }}
        onReorder={(tokens) => callbacks.onReorder(folderId, tokens)}
        onBatchMove={callbacks.onBatchMove}
        onBatchDelete={callbacks.onBatchDelete}
      />

      {actionMenu?.kind === 'bank' && actionBank && (
        <ActionMenu
          anchor={actionMenu.anchor}
          onClose={closeActionMenu}
          ariaLabel={`题库操作：${actionBank.name}`}
          items={bankMenuView === 'actions' ? actionBankItems : undefined}
        >
          {bankMenuView === 'folders' && (
            <>
              <button
                type="button"
                className="action-menu-back"
                onClick={() => setBankMenuView('actions')}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                <span>移动到文件夹</span>
              </button>
              <div className="action-menu-list">
                <button
                  type="button"
                  className={`action-menu-item action-menu-folder-option${
                    effectiveBankFolderId === '' ? ' is-current' : ''
                  }`}
                  onClick={() => moveActionBank(null)}
                >
                  <span className="action-menu-label">根目录</span>
                  {effectiveBankFolderId === '' && (
                    <Check size={16} className="action-menu-check" aria-hidden="true" />
                  )}
                </button>
                {bankFolderChoices.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`action-menu-item action-menu-folder-option${
                      effectiveBankFolderId === option.id ? ' is-current' : ''
                    }`}
                    style={{ paddingLeft: 12 + option.depth * 16 }}
                    onClick={() => moveActionBank(option.id)}
                  >
                    <span className="action-menu-label">{option.name}</span>
                    {effectiveBankFolderId === option.id && (
                      <Check size={16} className="action-menu-check" aria-hidden="true" />
                    )}
                  </button>
                ))}
                {folders.length === 0 && (
                  <p className="action-menu-empty">
                    还没有文件夹，先在「新建文件夹」里建一个。
                  </p>
                )}
              </div>
            </>
          )}
        </ActionMenu>
      )}

      {actionMenu?.kind === 'folder' && actionFolder && (
        <ActionMenu
          anchor={actionMenu.anchor}
          onClose={closeActionMenu}
          ariaLabel={`文件夹操作：${actionFolder.name}`}
          items={actionFolderItems}
        />
      )}
      <Modal
        open={renameBank !== null}
        title="重命名题库"
        onClose={() => setRenameBank(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRenameBank(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!renameBank?.name.trim()}
              onClick={() => {
                if (!renameBank || !renameBank.name.trim()) return
                callbacks.onRenameBank(renameBank.id, renameBank.name.trim())
                setRenameBank(null)
              }}
            >
              保存
            </button>
          </>
        }
      >
        <label className="field">
          <span>题库名称</span>
          <input
            autoFocus
            value={renameBank?.name ?? ''}
            onChange={(event) =>
              setRenameBank((prev) => (prev ? { ...prev, name: event.target.value } : prev))
            }
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !renameBank || !renameBank.name.trim()) return
              callbacks.onRenameBank(renameBank.id, renameBank.name.trim())
              setRenameBank(null)
            }}
          />
        </label>
      </Modal>

      <Modal
        open={deleteBankId !== null}
        title="删除题库"
        onClose={() => setDeleteBankId(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteBankId(null)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (deleteBankId) callbacks.onDeleteBank(deleteBankId)
                setDeleteBankId(null)
              }}
            >
              删除题库
            </button>
          </>
        }
      >
        <p>
          确定删除「{deletingBank?.name}」吗？题库中的 {deletingBank?.questions.length ?? 0}{' '}
          道题和练习记录都会被清空，且无法恢复。
        </p>
      </Modal>

      <Modal
        open={renameFolder !== null}
        title="重命名文件夹"
        onClose={() => setRenameFolder(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRenameFolder(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!renameFolder?.name.trim()}
              onClick={() => {
                if (!renameFolder || !renameFolder.name.trim()) return
                callbacks.onRenameFolder(renameFolder.id, renameFolder.name.trim())
                setRenameFolder(null)
              }}
            >
              保存
            </button>
          </>
        }
      >
        <label className="field">
          <span>文件夹名称</span>
          <input
            autoFocus
            value={renameFolder?.name ?? ''}
            onChange={(event) =>
              setRenameFolder((prev) => (prev ? { ...prev, name: event.target.value } : prev))
            }
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !renameFolder || !renameFolder.name.trim()) return
              callbacks.onRenameFolder(renameFolder.id, renameFolder.name.trim())
              setRenameFolder(null)
            }}
          />
        </label>
      </Modal>

      <Modal
        open={moveFolderId !== null}
        title="移动文件夹"
        onClose={() => setMoveFolderId(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setMoveFolderId(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!movingFolder || moveFolderTarget === (movingFolder.parentId ?? '')}
              onClick={() => {
                if (!movingFolder) return
                callbacks.onMoveFolder(movingFolder.id, moveFolderTarget || null)
                setMoveFolderId(null)
              }}
            >
              移动
            </button>
          </>
        }
      >
        <label className="field">
          <span>目标上级文件夹</span>
          <FolderSelect
            folders={folders}
            value={moveFolderTarget}
            onChange={setMoveFolderTarget}
            emptyLabel="根目录"
            ariaLabel="目标上级文件夹"
            excludeIds={movingFolder ? folderDescendantIds(folders, movingFolder.id) : undefined}
          />
        </label>
      </Modal>

      <Modal
        open={deleteFolderId !== null}
        title="删除文件夹"
        onClose={() => setDeleteFolderId(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteFolderId(null)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                if (deleteFolderId) callbacks.onDeleteFolder(deleteFolderId)
                setDeleteFolderId(null)
              }}
            >
              删除文件夹
            </button>
          </>
        }
      >
        <p>
          确定删除「{deletingFolder?.name}」吗？文件夹内的{' '}
          {deletingFolder ? banks.filter((bank) => bank.folderId === deletingFolder.id).length : 0}{' '}
          个题库会移到根目录，{' '}
          {deletingFolder ? folders.filter((folder) => folder.parentId === deletingFolder.id).length : 0}{' '}
          个子文件夹会移到上一级。题目和练习记录不会删除。
        </p>
      </Modal>
    </>
  )
}
