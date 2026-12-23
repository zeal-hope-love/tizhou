import { Fragment, useState } from 'react'
import { ArrowLeft, ChevronRight, FolderInput, House, Pencil, Trash2 } from 'lucide-react'
import type { Bank, Folder } from '../types'
import type { OrderMap } from '../lib/browseOrder'
import { folderDescendantIds, folderPath } from '../lib/folders'
import { DirectoryPanel, type DirectoryCallbacks } from '../components/DirectoryPanel'
import { CreateMenu } from '../components/CreateMenu'
import { FolderSelect } from '../components/FolderSelect'
import { Modal } from '../components/Modal'

interface Props extends DirectoryCallbacks {
  folder: Folder
  banks: Bank[]
  folders: Folder[]
  orderMap: OrderMap
  onBack: () => void
  /** 直接回到根目录（我的题库） */
  onHome: () => void
  onCreateBank: (name: string, folderId?: string) => void
  onCreateFolder: (name: string, parentId?: string | null) => void
}

export function FolderDetailPage({
  folder,
  banks,
  folders,
  orderMap,
  onBack,
  onHome,
  onCreateBank,
  onCreateFolder,
  ...callbacks
}: Props) {
  const [newBankOpen, setNewBankOpen] = useState(false)
  const [bankName, setBankName] = useState('')
  const [newSubfolderOpen, setNewSubfolderOpen] = useState(false)
  const [subfolderName, setSubfolderName] = useState('')
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(folder.name)
  const [moveOpen, setMoveOpen] = useState(false)
  const [moveTarget, setMoveTarget] = useState(folder.parentId ?? '')
  const [deleteOpen, setDeleteOpen] = useState(false)

  const crumbs = folderPath(folders, folder.id)
  const childFolderCount = folders.filter((item) => item.parentId === folder.id).length
  const directBankCount = banks.filter((bank) => bank.folderId === folder.id).length

  const handleCreateBank = () => {
    if (!bankName.trim()) return
    onCreateBank(bankName.trim(), folder.id)
    setNewBankOpen(false)
    setBankName('')
  }

  const handleCreateSubfolder = () => {
    if (!subfolderName.trim()) return
    onCreateFolder(subfolderName.trim(), folder.id)
    setNewSubfolderOpen(false)
    setSubfolderName('')
  }

  return (
    <div className="page folder-detail-page">
      <div className="dir-header">
        <div className="dir-header-line">
          <div className="dir-nav">
            <button
              type="button"
              className="icon-btn dir-back"
              onClick={onBack}
              aria-label="返回上一级目录"
              title="返回上一级目录"
            >
              <ArrowLeft size={18} />
            </button>
            <button
              type="button"
              className="icon-btn dir-home"
              onClick={onHome}
              aria-label="返回我的题库（根目录）"
              title="返回我的题库（根目录）"
            >
              <House size={18} />
            </button>
          </div>
          <h1 className="dir-title">{folder.name}</h1>
          <span className="dir-summary muted small">
            {childFolderCount} 个文件夹 · {directBankCount} 个题库
          </span>
          <div className="dir-header-actions">
            <CreateMenu
              onNewBank={() => {
                setBankName('')
                setNewBankOpen(true)
              }}
              onNewFolder={() => {
                setSubfolderName('')
                setNewSubfolderOpen(true)
              }}
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setRenameValue(folder.name)
                setRenameOpen(true)
              }}
              aria-label="重命名文件夹"
              title="重命名文件夹"
            >
              <Pencil size={17} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setMoveTarget(folder.parentId ?? '')
                setMoveOpen(true)
              }}
              aria-label="移动文件夹"
              title="移动文件夹"
            >
              <FolderInput size={17} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              onClick={() => setDeleteOpen(true)}
              aria-label="删除文件夹"
              title="删除文件夹"
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>

        <nav className="folder-breadcrumb dir-breadcrumb" aria-label="文件夹路径">
          <div className="folder-crumbs">
            <button type="button" className="folder-crumb" onClick={onHome}>
              我的题库
            </button>
            {crumbs.map((crumb, index) => {
              const isCurrent = index === crumbs.length - 1
              return (
                <Fragment key={crumb.id}>
                  <ChevronRight size={13} className="folder-crumb-sep" aria-hidden="true" />
                  {isCurrent ? (
                    <span className="folder-crumb current" aria-current="page">
                      {crumb.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="folder-crumb"
                      onClick={() => callbacks.onOpenFolder(crumb.id)}
                    >
                      {crumb.name}
                    </button>
                  )}
                </Fragment>
              )
            })}
          </div>
        </nav>
      </div>

      <DirectoryPanel
        folderId={folder.id}
        banks={banks}
        folders={folders}
        orderMap={orderMap}
        emptyText="这个文件夹还是空的，点右上角 ＋ 新建"
        {...callbacks}
      />

      <Modal
        open={newBankOpen}
        title="新建题库"
        onClose={() => setNewBankOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setNewBankOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={handleCreateBank}
              disabled={!bankName.trim()}
            >
              创建
            </button>
          </>
        }
      >
        <div className="modal-form">
          <label className="field">
            <span>题库名称</span>
            <input
              autoFocus
              value={bankName}
              onChange={(event) => setBankName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') handleCreateBank()
              }}
              placeholder="例如：线性代数期末复习"
            />
          </label>
          <p className="muted small">将保存到「{folder.name}」</p>
        </div>
      </Modal>

      <Modal
        open={newSubfolderOpen}
        title="新建文件夹"
        onClose={() => setNewSubfolderOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setNewSubfolderOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={handleCreateSubfolder}
              disabled={!subfolderName.trim()}
            >
              创建
            </button>
          </>
        }
      >
        <div className="modal-form">
          <label className="field">
            <span>文件夹名称</span>
            <input
              autoFocus
              value={subfolderName}
              onChange={(event) => setSubfolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') handleCreateSubfolder()
              }}
              placeholder="例如：高等数学"
            />
          </label>
          <p className="muted small">将创建在「{folder.name}」下</p>
        </div>
      </Modal>

      <Modal
        open={renameOpen}
        title="重命名文件夹"
        onClose={() => setRenameOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRenameOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={!renameValue.trim()}
              onClick={() => {
                if (!renameValue.trim()) return
                callbacks.onRenameFolder(folder.id, renameValue.trim())
                setRenameOpen(false)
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
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && renameValue.trim()) {
                callbacks.onRenameFolder(folder.id, renameValue.trim())
                setRenameOpen(false)
              }
            }}
          />
        </label>
      </Modal>

      <Modal
        open={moveOpen}
        title="移动文件夹"
        onClose={() => setMoveOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setMoveOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              disabled={moveTarget === (folder.parentId ?? '')}
              onClick={() => {
                callbacks.onMoveFolder(folder.id, moveTarget || null)
                setMoveOpen(false)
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
            value={moveTarget}
            onChange={setMoveTarget}
            emptyLabel="根目录"
            ariaLabel="目标上级文件夹"
            excludeIds={folderDescendantIds(folders, folder.id)}
          />
        </label>
      </Modal>

      <Modal
        open={deleteOpen}
        title="删除文件夹"
        onClose={() => setDeleteOpen(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-danger"
              onClick={() => {
                setDeleteOpen(false)
                callbacks.onDeleteFolder(folder.id)
              }}
            >
              删除文件夹
            </button>
          </>
        }
      >
        <p>
          确定删除「{folder.name}」吗？文件夹内的 {directBankCount} 个题库会移到根目录
          {childFolderCount > 0 ? `，${childFolderCount} 个子文件夹会移到上一级` : ''}。
          题目和练习记录不会删除。
        </p>
      </Modal>
    </div>
  )
}

