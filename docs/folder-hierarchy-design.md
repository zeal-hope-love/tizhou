# 导入 / 同步的文件夹层级设计

> 注：1.5.0 起「未分类」已改为「根目录」，界面上的目录浏览也已统一为文件夹 / 文件列表；本文档保留 1.4.0 当时的设计记录。

日期：2026-12-22 · 状态：已实现

## 要解决的问题

1. 备份 / 同步合并用 `folder.id` 认文件夹：两台设备各自建的同名文件夹合并后变成两份；同路径的文件夹不能复用。
2. 同步页把对方题库平铺成一张复选清单，不能按文件夹选择，也看不到对方的文件夹层级；manifest 里每个题库只带一串 `folderName` 文本。
3. 同步的「导入到文件夹」语义含糊：不选时其实会保留原文件夹（文案却写「未分类」），选了则把全部题库平铺进同一个文件夹。
4. 本地导入不能选文件夹：多选文件时全部落在同一个「导入到文件夹」里，不会按目录结构建文件夹。
5. Agent 的 `banks[]` 没有文件夹字段，只能导入后再调 `/banks/:id/folder`。

## 目标 / 验收

- G1 同一路径 = 同一文件夹：同步 / 备份合并后，同路径文件夹不重复，`bank.folderId` 指向本地对应文件夹。
- G2 同步可按文件夹树选择：文件夹 checkbox 三态，可一键选整棵子树；未分类组单列。
- G3 同步默认「保留对方文件夹层级」；另有显式「全部放进指定文件夹」（含未分类）。
- G4 本地导入可拖入文件夹（也可在系统选择框里多选文件），按目录层级建文件夹（每文件一个题库）。
- G5 Agent JSON 的 `banks[].folderPath` 支持 `"A/B"` 或 `["A","B"]`，自动建路径。
- G6 兼容：旧备份（无 folders）、旧对端（manifest 无 folderId/folders）按原行为工作；旧 `feature-test.ts` 的「同 id 父子修正」行为保留。

非目标：不改 `Folder` 结构（id / name / parentId / createdAt）；不做排序、颜色；不自动清理历史重复文件夹；不做重命名 / 移动的冲突解决（同 id 时以本地为准，只按旧行为修正 parentId）。

## 1. 路径身份（src/lib/folders.ts）

新增（全部为纯函数，无 React 依赖，复用已有 `folderPath` / `sanitizeFolders`）：

```ts
export function normalizeFolderName(name: string): string
// NFKC → 连续空白压成一个空格 → trim → toLowerCase
export function folderPathKey(folders: Folder[], id: string | null | undefined): string
// folderPath(folders,id) 的规范名用 "/" 连接；空 / 找不到返回 ""
export function findChildFolder(folders: Folder[], parentId: string | null | undefined, name: string): Folder | undefined
// 同父 + 规范化同名（名字比较都走 normalizeFolderName）
export function ensureFolderPath(folders: Folder[], segments: string[], baseId?: string | null):
  { folders: Folder[]; folderId: string | null; created: number }
// 逐级找或建；baseId 是起点父文件夹；空 segments 返回 folderId = baseId
export interface FolderMergeResult { folders: Folder[]; idMap: Map<string, string>; added: number }
export function mergeFoldersByPath(current: Folder[], incoming: Folder[]): FolderMergeResult
```

### mergeFoldersByPath 判定顺序

输入先各自 `sanitizeFolders`；按深度（`folderPath(incoming,id).length`）升序处理（父先子后）。

1. 本地已有同 `id` 的文件夹 → 复用它（`idMap.set(incoming.id, same.id)`）。若 incoming 有 parentId 且能映射到本地 id，则把本地文件夹的 parentId 改成映射后的父（保留 `feature-test.ts` 的行为）。
2. 否则在「映射后的父」下找规范化同名的本地子文件夹 → 复用（路径身份）。
3. 否则新建：`{...incoming, id: incoming.id 未被本地占用 ? incoming.id : uid(), parentId: 映射后的父}`，`added++`。
4. 本地同路径有多个同名文件夹时取数组第一个；不改本地文件夹的名字。
5. `idMap` 要覆盖所有 incoming（含按路径复用与新建）；缺失 / 非法父级按 `sanitizeFolders` 的结果（顶层）处理。

示例：本地「学习 > 数学(id L1)」，来的是「学习(id X) > 数学(id Y)」→ X→本地学习 id，Y→L1，不新增。

## 2. 备份 / 恢复合并（src/lib/backup.ts）

`ImportOptions` 增加 `mergeFolders?: boolean`（默认 true）。

`mergeBackup` 的文件夹段改为：

- `incomingFolders = backup.folders ?? []`，`closure = collectFolderClosure(incomingFolders, incomingBanks.map(b => b.folderId).filter(Boolean))`。
- `mergeFolders === false` 时跳过整段（idMap 为空）；否则 `mergeFoldersByPath(currentFolders, incomingFolders.filter(f => closure.has(f.id)))`。
- `summary.addedFolders = result.added`；`folders = result.folders`。
- 每个 incoming bank（新增或已存在合并）的 `folderId` 用 `idMap.get(folderId) ?? folderId` 映射：新增 → `{...incoming, folderId: mapped}`；已存在且 incomingNewer → `folderId: mapped`，否则保留 `existing.folderId`。
- `buildBackup` / `parseBackup` 不改。

## 3. 局域网同步：manifest、树选择与模式

### 3.1 协议（src/lib/sync.ts）

```ts
export interface PeerFolderInfo { id: string; name: string; parentId?: string }
export interface PeerBankInfo { ...; folderId?: string } // 新增
// WireMessage manifest: { t:'manifest'; banks: PeerBankInfo[]; folders?: PeerFolderInfo[]; at:number }
SyncCallbacks.onManifest: (banks: PeerBankInfo[], folders?: PeerFolderInfo[]) => void
```

- `sendManifest` 带上 snapshot.folders 全部（id / name / parentId）和 bank.folderId；`folderName` 保留（旧端显示）。
- handler 把 `message.folders` 当数组传；旧对端没有 → undefined。

### 3.2 SyncSession（src/lib/syncLan.ts）

- `SyncSessionState` 新增 `peerFolders: PeerFolderInfo[]`（初始 []），所有清空 peerBanks 的地方一并清空（disconnect / 连接 reset / handleBye 等，grep `peerBanks: []`）。
- `onManifest: (list, folders = []) => this.patch({ peerBanks: list, peerFolders: folders })`。
- `importBanks(bankIds, includeHistory, folderId?: string | null)` 语义三态：
  - `undefined`（默认）= 保留对方层级 → `onMerged` 不动 result；
  - `null` = 全部变未分类 → 所有 importedIds 的 bank.folderId = undefined；
  - `string` = 全部放进该文件夹。
  - 存 `importFolderId: string | null | undefined`，onMerged 后重置为 undefined。
  - 平铺（二、三种）时把本次 merge 新增的文件夹从 result.folders 里去掉（对比导入前 `this.data.folders` 的 id 集合）；复用的旧文件夹保留。
- `SyncSessionProvider.importBanks` 类型已是 `folderId?: string | null`，无需改。

### 3.3 树构建（新文件 src/lib/syncTree.ts）

```ts
export interface SyncFolderNode {
  id: string; name: string; depth: number;
  bankIds: string[]; bankCount: number; questionCount: number;
}
export interface SyncFolderTree { folders: SyncFolderNode[]; unclassified: PeerBankInfo[] }
export function buildPeerFolderTree(banks: PeerBankInfo[], folders: PeerFolderInfo[]): SyncFolderTree
```

- 前序展开（父在子前），只保留「子树里至少有一个题库」的文件夹；
- `unclassified` = folderId 为空或 folderId 不在 folders 里的题库；
- 不依赖 React；可用 .tmp 测试。

### 3.4 SyncPage（src/pages/SyncPage.tsx）

- 有 `sync.peerFolders.length` 时，把「选择要导入的题库」的平铺列表换成文件夹树：
  - 文件夹行：缩进（depth * 16）、展开 / 收起（有子文件夹时）、三态 checkbox（全选该子树 / 取消）、`N 个题库 · M 题`；
  - 展开后其直接子文件夹与直属题库依次列出，题库行保留现在的 checkbox；
  - 最后列「未分类」组（`tree.unclassified`）。
  - 三态：`all` / `some` 从 `selected` 算，`<input ref={el => el && (el.indeterminate = some)} ...>`。
  - 无 peerFolders 时保持现有平铺列表（旧对端）。
- 「导入到文件夹」改成两种模式（radio）：
  - 默认 `保留对方的文件夹层级`（不显示 FolderSelect）；
  - `全部放进指定文件夹` → 显示 FolderSelect（emptyLabel「未分类」）；
  - `handleImport`：keep → `undefined`；target → `importFolderId || null`；
  - 删除文案「不选则保持原样（未分类）」。

## 4. 本地导入：选择 / 拖入文件夹（src/lib/dirImport.ts · src/pages/ImportPage.tsx · src/App.tsx）

### 4.1 dirImport.ts

```ts
export interface PickedFile { file: File; path: string[] } // path 含最外层文件夹名
export function filesFromInput(files: FileList | File[]): PickedFile[] // 用 webkitRelativePath
export async function filesFromDataTransfer(dt: DataTransfer): Promise<PickedFile[]> // webkitGetAsEntry 递归
```

- `webkitRelativePath` 如 `操作系统/第1章/习题.xlsx` → path `["操作系统","第1章"]`（去掉文件名）。
- 拖入目录：`entry.fullPath` 去前导 `/` 后 split，同样去掉文件名；支持多层；`readEntries` 循环读到空；非目录 entry 直接取 file。`DataTransfer` 不支持 entry 时回退 `dt.files`（path = []）。

### 4.2 ImportPage

- `DraftItem` 加 `sourcePath?: string[]`（同文件所有题一致）与 `sourceKey`（path + name，避免不同子目录同名文件被并成一组）。perFile 分组按 sourceKey 分，组名取文件名去扩展名，重名照旧加（2）后缀。
- 拖入文件夹靠 `DataTransferItem.webkitGetAsEntry()` 递归读取；点选走普通多选（`filesFromInput`），1.5.0 已去掉单独的「选择文件夹」按钮，只留一个拖拽区。
- `handleDrop`：先看 `e.dataTransfer.items` 是否有 entry → `filesFromDataTransfer`；否则回退现有 file 流程（path=[]）。
- 统一 `handlePickedFiles(picked)` → parseFile 后给每个 draft 标 `sourcePath`、`sourceKey`。
- 审核页：分组 pill 显示路径「操作系统 / 第1章 · 3 题」；有路径时提示将按目录建文件夹。
- `onSaveBatch` item 加 `folderPath?: string[]`；`groups = ...{ name, questions, folderPath }`。
- 追加模式（bank 有值）不保留 sourcePath，只把题目并进已有题库。

### 4.3 App.createBanks

- 签名 `items: { name; questions; folderPath?: string[] }[]`。
- 对每个 item：`let target = folderId`；若 `item.folderPath?.length` → `const res = ensureFolderPath(nextFolders, item.folderPath, folderId ?? null); nextFolders = res.folders; target = res.folderId ?? folderId`。
- 存在 folderPath 的 item 在所选「保存到文件夹」下面继续建子目录；folderId 为空则从顶级开始。
- 结束时 setFolders(nextFolders)（变了才 set）并 setBanks；toast 可加「（新建 N 个文件夹）」。

## 5. Agent JSON `folderPath`（src/lib/agent.ts · src/App.tsx · docs）

- `ParsedAgentBank` 加 `folderPath?: string[]`。
- 解析：`bank.folderPath`（也接受最外层单题库的 `obj.folderPath`）：string 按 `/` 或 `\` 切；string[] 去空；trim 每段；没有 → undefined。
- App `applyAgentPayload(parsed, navigate, folderId)`：`applyAgentImport` 后，遍历 `parsed.banks[i].folderPath` → `ensureFolderPath(nextFolders, folderPath, null)` → 设给 `summary.banks[i].bankId` 对应 bank 的 folderId；再做原来的 `folderId` 页面参数覆盖（页面选的优先）。最后 setFolders / save。
- `docs/agent-skill/SKILL.md` 字段规则加 `banks[].folderPath` 说明（GET /help 直接读这份文件）。

## 6. 测试与验收

- `.tmp/folder-path-test.ts`：normalize / pathKey / ensureFolderPath（新建、复用、baseId、空段）/ mergeFoldersByPath（同 id、同路径、新建、父先子后、孤儿）。
- `.tmp/backup-folder-merge-test.ts`：本地与备份不同 id 同路径 → 不重复、folderId 重映射；新路径新建计数；`mergeFolders:false` 跳过。
- `.tmp/sync-tree-test.ts`：buildPeerFolderTree 的 depth、剪空文件夹、子树 bankIds、unclassified。
- 既有 `.tmp/feature-test.ts` 仍须通过。
- `npm run build`（tsc --noEmit + vite build）通过。

运行方式（esbuild 已装）：在 `.tmp` 下 `../tizhou/node_modules/.bin/esbuild xxx.ts --bundle --format=esm --outfile=xxx.bundle.mjs --log-level=error && node xxx.bundle.mjs`。

## 7. 任务拆分（子智能体）

- T1 核心：src/lib/folders.ts + .tmp/folder-path-test.ts
- T2 备份：src/lib/backup.ts（依赖 T1）
- T3 同步：src/lib/sync.ts、src/lib/syncLan.ts、src/lib/syncTree.ts、src/pages/SyncPage.tsx（依赖 T1）
- T4 本地目录导入：src/lib/dirImport.ts、src/pages/ImportPage.tsx、src/App.tsx（createBanks）（依赖 T1）
- T5 Agent：src/lib/agent.ts、src/App.tsx（applyAgentPayload）、docs/agent-skill/SKILL.md（依赖 T4）
- T6 文档：README.md（lead 收尾）
