# 题舟题库整理 Skill

这个 Skill（也可以通过 `GET /help` 随时从题舟获取）让任意具备「读文件 / 看图 / 发 HTTP 请求」能力的 AI Agent 帮你完成四件事：

1. 把图片、扫描 PDF、Word、Excel 里的题目整理成题舟 JSON；
2. 检查已有题库的答案，补解析、补记忆技巧；
3. 把整理结果直接写入本机的题舟应用（桌面版），或导出 JSON 交给用户拖入导入页；
4. 读取用户当前正在做的题、答题记录和答题统计；
5. 查看每轮练习记录与「错题再练」分支，并把某一轮的错题另起一条错题再练记录；
6. 单题增删改：往题库里加题、改某道题的题干 / 选项 / 答案 / 解析、删掉某道或某批重复题，不用整库重来。

数据始终在本机：题舟不提供云端服务，Agent 只通过 `127.0.0.1` 访问用户自己的应用。

---

## 一、连接题舟

### 桌面版（Windows）

用户需要在题舟「互联」页的「Agent 接口」中：

1. 打开「启用本地接口」；
2. 复制接口地址（形如 `http://127.0.0.1:17870/api/agent`）和 Token。

### 鸿蒙版

1. 手机和运行 Agent 的电脑连同一个 Wi-Fi；
2. 打开题舟鸿蒙版 → 互联 → Agent 接口，打开「启用局域网接口」；
3. 复制显示的局域网地址（形如 `http://192.168.1.23:17871/api/agent`）和 Token；
4. 手机保持题舟在前台，Agent 就能从电脑访问这个地址。

如果地址打不开，先确认两台设备在同一网段，且手机没有被系统限制后台网络。

之后所有请求都带同一个请求头：

```
Authorization: Bearer <TOKEN>
Content-Type: application/json
```

**身份请求头（每次请求都带，题舟「互联 → Agent 接口 → Agent 活动」据此显示是谁在用）**：

```
X-Tizhou-Agent: <Agent 名称>   # 用产品 / 框架名，例如 DSH、Codex、Claude Code、Cursor、Trae
X-Tizhou-Model: <模型名称>     # 例如 DeepSeek-V3.2、GPT-5.1、Claude Sonnet 4.5
```

两个都是可选但强烈建议：不带名称时题舟退回显示你的 User-Agent；不带模型时活动面板只显示 Agent 名称。
**不要把自己的会话名 / 人设名（如「lead」「assistant」）填进去**——这一栏是给人看「是哪个 AI 客户端在操作」，所以填产品名；模型名填当前实际使用的模型，换模型时重新填。

如果用户只有网页版，跳过 HTTP，直接走第四节的「JSON 文件交付」。

### 接口一览

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/ping` | 确认应用在线 |
| GET | `/help` | 获取本说明（Markdown，列出全部接口和用法） |
| GET | `/banks` | 题库列表：id、名称、题量、学习概况 |
| GET | `/banks/:id/questions?limit=500&offset=0` | 读取题目（含 id、指纹、答案、解析、记忆技巧、答题统计） |
| POST | `/banks/:id/questions` | 向题库加题：单题、题目数组或 `{ "questions": [...] }`，按 id / 指纹 / 题干去重 |
| PATCH | `/banks/:id/questions/:questionId` | 改单题：题干、选项、题型、答案、解析、记忆技巧，只传要改的字段 |
| DELETE | `/banks/:id/questions/:questionId` | 删单题（不可恢复） |
| POST | `/banks/:id/questions/delete` | 批量删题：`{ "ids": ["题目 id", ...] }` |
| GET | `/folders` | 文件夹（分类）列表：id、名称、parentId、path 完整路径、题库数 |
| POST | `/folders` | 新建文件夹：`{ "name": "分类名" }`，可选 `parentId` 在指定文件夹下新建子文件夹 |
| PATCH | `/folders/:id` | 重命名文件夹：`{ "name": "新名字" }` |
| DELETE | `/folders/:id` | 删除文件夹（里面的题库回到根目录） |
| POST | `/folders/:id/move` | 移动文件夹：`{ "parentId": "父文件夹 id" }`，`null` 或 `""` 移到顶级 |
| POST | `/banks/:id/folder` | 把题库放进文件夹：`{ "folderId": "文件夹 id" }`，传 `null` 移出 |
| GET | `/current` | 用户此刻正在做的题：当前题目、模式、进度位置与本次队列 |
| GET | `/records?limit=200&offset=0&bankId=&questionId=&wrong=1` | 答题记录：各题库当前进度 + 逐次作答（最新在前） |
| GET | `/practice-records?limit=200&offset=0&bankId=&mode=` | 每轮练习记录（答题 / 背题 / 考试）：正确率、用时、错题数、错题再练分支 |
| GET | `/practice-records/:id` | 单条练习记录详情：逐题结果与分支关系 |
| POST | `/practice-records/:id/wrong-replay` | 把这一轮的错题另起一条「错题再练」分支记录 |
| DELETE | `/practice-records/:id` | 删除一条练习记录 |
| DELETE | `/banks/:id` | 删除题库（清理测试数据时使用，不可恢复） |
| POST | `/import` | 写入题库，支持 append / replace / update |

所有响应均为 `{ "ok": true, ... }`；失败为 `{ "ok": false, "error": "..." }`，并按原因返回 400 / 401 / 404 / 405。

分类（文件夹）：文件夹可嵌套。`GET /folders` 列出全部文件夹，每项含 `parentId` 和 `path` 完整路径（从顶级到当前，如「专业课 / 高等数学」）；`POST /folders` 用 `{ "name": "..." }` 新建，可带可选 `parentId` 在指定文件夹下新建子文件夹，返回的 `folder.id` 就是 `folderId`；`POST /folders/:id/move` 把文件夹移到另一个父文件夹下（`parentId` 传 `null` 或 `""` 移到顶级，不能移到自身或子文件夹下）；再 `POST /banks/:id/folder` 把题库放进去（`GET /banks` 的每个题库已带 `folderId`）。

### 单题增删改（优先用这组，不要为了一道题整库 replace）

题目 `id` 从 `GET /banks/:id/questions` 的 `questions[].id` 取；题库 `id` 从 `GET /banks` 取。桌面版与鸿蒙版能力一致。

**加题** `POST /banks/:id/questions`，请求体可以是单题、题目数组或 `{ "questions": [...] }`，字段与导入 JSON 的题目一致（至少要有 `stem`）：

```json
{
  "questions": [
    {
      "type": "single",
      "stem": "OSI 参考模型共分为几层？",
      "options": [{ "key": "A", "text": "4 层" }, { "key": "B", "text": "5 层" }, { "key": "C", "text": "6 层" }, { "key": "D", "text": "7 层" }],
      "answer": "D",
      "explanation": "自下而上为物理层、数据链路层、网络层、传输层、会话层、表示层、应用层。",
      "tip": "口诀：物数网传会表应"
    }
  ]
}
```

返回 `{ ok: true, bankId, bankName, added, skipped, total, remaining, questions: [新增的完整题目] }`。id / 指纹 / 题干与已有题目相同的会跳过并计入 `skipped`；新题追加在题库末尾，默认 `aiGenerated: true`，答题统计从零开始。

**改题** `PATCH /banks/:id/questions/:questionId`，只传要改的字段（`type` / `stem` / `options` / `answer` / `explanation` / `tip` / `aiGenerated`），没传的不动；`explanation`、`tip` 传空字符串表示清空：

```json
{ "answer": "D", "explanation": "修正后的解析", "tip": "新口诀" }
```

- 选择题至少要 2 个选项，`key` 不能重复；`answer` 只能引用已有选项（如 `"ABD"`），单选题只能有一个字母；
- 判断题 `answer` 只用 `"对"` / `"错"`；改成非选择题时选项自动清空；
- 从非选择题改成选择题时，要在同一个请求里带上新的 `options`；
- 返回 `{ ok: true, bankId, bankName, questionId, question: 更新后的完整题目, remaining }`。该题已有的 `seenCount` / `correctCount` / `wrong` 统计与 id 保持不变，旧作答记录仍指向它。

**删单题** `DELETE /banks/:id/questions/:questionId`。

**批量删题** `POST /banks/:id/questions/delete`：

```json
{ "ids": ["题目 id 1", "题目 id 2"] }
```

两者都返回 `{ ok: true, bankId, bankName, deleted: [被删题目 id], count, remaining }`。删除会同时把这题从当前答题队列里摘掉，并清掉这道题自己的作答统计；每轮练习记录仍保留（记录里的该题显示为已删除）。删除不可恢复，批量删之前先用 `GET /banks/:id/questions` 核对 id 列表。

连上后不知道有什么功能、某个接口怎么用时，直接 `GET /help`，它会返回这份说明。

### 答题记录（只读）

- 每道题的学习状态：`seenCount`（累计作答次数）、`correctCount`（累计答对次数）、`wrong`（最近一次是否答错）。
- `GET /banks` 的每个题库还有：`studiedCount`（做过的题数）、`wrongCount`（错题数）、`seenTotal`、`correctTotal`、`accuracy`（0–100）。
- `GET /current` 在用户正停在答题 / 背题 / 模拟考试页时返回 `active: true`，字段有 `bankId`、`bankName`、`mode`、`config`、`index`（从 0 开始）、`total`、`question`（当前题目的完整对象）、`queueIds`、`answers`、`answeredCount`、`remainingSeconds`、`updatedAt`。不在刷题页时返回 `active: false`、`view`，可能带 `bankId` / `bankName`。
- `GET /records` 返回 `{ "ok": true, "total": N, "offset": 0, "limit": 200, "records": [...], "progress": [...], "studySeconds": N }`：
  - `records` 是逐次作答（最新在前）：每条有 `id`、`bankId`、`bankName`、`questionId`、`questionStem`、`question`（当前题目对象，题目已删除则为 null）、`mode`、`correct`、`userAnswer`、`createdAt`（毫秒时间戳）；`total` 是筛选后的条数。`limit` 默认 200、最大 2000；`bankId`、`questionId` 可筛选；`wrong=1` 只看答错的。
  - `progress` 是各题库的当前答题记录：每项有 `bankId`、`bankName`、`mode`、`config`、`index`、`total`、`queueIds`、`questionId`、`question`、`answers`、`answeredCount`、`remainingSeconds`、`updatedAt`。
  - `studySeconds` 是累计刷题时长（秒）。
- 答题记录从本版本开始在本地记录，每次提交答案存一条（模拟考试交卷时每个题各一条）。旧的 `GET /progress`、`GET /history` 仍兼容，新接入统一用 `GET /records`。
- 这些都是只读数据：不要尝试写回答题记录或答题统计。

### 练习记录（每轮）与错题再练

- `GET /practice-records` 返回 `{ "ok": true, "total": N, "offset": 0, "limit": 200, "records": [...] }`，按完成时间倒序；可用 `bankId`、`mode`（`answer` / `recite` / `exam`）筛选。
- 每条记录字段：`id`、`bankId`、`bankName`、`mode`、`startedAt`、`finishedAt`、`duration`（秒）、`total`、`correct`、`wrong`、`viewed`、`skipped`、`accuracy`（0–100）、`score`（考试得分 0–100）、`config`、`parentRecordId`（错题再练分支的来源记录 id，普通记录为 `null`）、`parent`（来源记录的 `id` / `mode` / `finishedAt`，无则 `null`）、`childCount`（由本轮错题再练产生的子记录数）。
- `GET /practice-records/:id` 额外返回 `items`（逐题：`number`、`questionId`、`status`（`correct` / `wrong` / `viewed` / `skipped`）、`userAnswer`、`questionStem`、`question`）和 `children`（子记录摘要列表）。
- `POST /practice-records/:id/wrong-replay`：取这条记录里的错题（`status` 为 `wrong` 且题目仍在题库里），新建一条与普通记录平行的一轮练习记录，`parentRecordId` 指向原记录，`mode` 为 `answer`，题目就是这些错题（尚未作答）。返回 `{ created: true, recordId, parentRecordId, count, record }`；原记录没有错题时返回 400。
- `DELETE /practice-records/:id` 删除一条练习记录。
- 错题再练记录和普通记录一样出现在「练习记录」列表里，带「错题再练 · 来自 …」标记；它的 `parentRecordId` 就是原记录。

---

## 二、JSON 格式（唯一契约）

题舟的题库备份、导入页 JSON、Agent 输出都用这一份结构：

```json
{
  "app": "tizhou",
  "version": 2,
  "mode": "append",
  "banks": [
    {
      "id": "可选，回写已有题库时使用",
      "name": "计算机网络期末",
      "folderPath": "专业课/高等数学",
      "questions": [
        {
          "id": "可选，回写已有题目时优先使用",
          "fingerprint": "可选，题干指纹",
          "type": "single",
          "stem": "OSI 参考模型共分为几层？",
          "options": [
            { "key": "A", "text": "4 层" },
            { "key": "B", "text": "5 层" },
            { "key": "C", "text": "6 层" },
            { "key": "D", "text": "7 层" }
          ],
          "answer": "D",
          "explanation": "自下而上为物理层、数据链路层、网络层、传输层、会话层、表示层、应用层。",
          "tip": "口诀：物数网传会表应"
        }
      ]
    }
  ]
}
```

- 一份文件可以放多个题库，`banks` 是数组；题库名写在 `banks[].name`。
- `mode` 写在最外层，对整个文件生效。
- 兼容简写：`{ "target": { "bank": "名称", "bankId": "id", "mode": "append" }, "questions": [...] }`，等价于单个题库（`folderPath` 也可写在最外层）。

### 字段规则

- `banks[].name`：题库名称；`update` 模式下可以用 `banks[].id` 代替。
- `banks[].folderPath`：可选。导入后把这个题库放进该文件夹路径：字符串用 `/` 分隔（如 `"专业课/高等数学"`），也可以传字符串数组（如 `["专业课","高等数学"]`）；不存在的文件夹会自动创建。导入页「导入到文件夹」选了文件夹时会覆盖它（以页面选择为准）。
- `type`：`single` 单选、`multiple` 多选、`judge` 判断、`fill` 填空、`short` 简答。**必须给**，不要依赖题舟猜。
- `options`：仅选择题需要；`key` 用大写 A–H，按顺序排列。字符串数组也兼容（`"A. 选项内容"`）。
- `answer`：
  - 单选：`"A"`
  - 多选：连写且升序，如 `"ABD"`
  - 判断：只用 `"对"` 或 `"错"`
  - 填空 / 简答：简洁的参考答案文本
- `explanation`：解析，1–3 句，说清为什么。
- `tip`：记忆技巧，口诀 / 联想 / 易错点，控制在 60 字以内；没有把握时省略该字段。
- `stem` 必填（`update` 回写时可省略，改用 `id` 或 `fingerprint` 定位）；不要带题号（`1.`、`（1）`）和题型标签。
- 不需要写 `progress`、`folders`、设置或主题，Agent 输出只需要题库与题目。

### 三种 mode

- `append`（默认）：向题库追加。题舟会按 id / 指纹 / 题干去重，重复的计入 skipped；`banks[].name` 对应不到已有题库时新建。
- `update`：只回写已有题目的 `answer`、`explanation`、`tip`，其他字段不动。**必须能匹配到题库和题目**，匹配不到计入 notFound。要改题干、选项、题型请用 `PATCH /banks/:id/questions/:questionId`；要在题库里追加新题也可以直接用 `POST /banks/:id/questions`，两者都不用整库 `replace`。
- `replace`：整库替换，会丢弃原有做题统计。只有用户明确要求「重建题库」时才用。

---

## 三、三个标准工作流

### A. 从图片 / PDF / Word 整理新题库

1. 用自己的多模态能力读取用户给的文件（扫描件、拍照都可以）；
2. 按第二节格式生成 JSON，`banks[].name` 用文件名或用户指定的名称，`mode` 用 `append`；
3. 调 `POST /import` 写入；失败或用户只有网页版时，把 JSON 保存成文件交给用户。

### B. 检查已有题库的答案

1. `GET /banks` 找到目标题库，拿到 `id`；
2. `GET /banks/:id/questions?limit=2000` 拉取题目，记下每题的 `id` 与 `fingerprint`；
3. 逐题核对，只输出需要修改的题目。只改答案 / 解析 / 记忆技巧时，可以走 `mode: "update"` 的 `POST /import`（`banks` 里写 `{ "id": "第一步的 id", "questions": [...] }`，回写时优先带 `id`，没有 `id` 时带 `fingerprint`），或逐题 `PATCH /banks/:id/questions/:questionId`；要改题干、选项、题型，只能用 `PATCH`；
4. 汇报改了哪些题（`update` 汇报 updated / notFound 数量）。

校对原则：

- 只改自己确定的题；拿不准的写进汇报，不要硬改；
- 发现题型与选项不匹配时，在汇报里说明，不要擅自 `replace`；
- 不要编造题目、选项或答案来源。

### C. 看用户当前在刷的题

1. `GET /current` 看用户此刻在做的题；`active: true` 时直接读 `question` 的 `stem`、`options`、`answer`、`explanation`、`tip` 讲解，不用让用户再贴一遍题干；
2. 用户问“这道题为什么选 C”一类的问题，用 `question.answer` / `question.explanation` 回答；没有解析时可以帮忙补，再按 `update` 回写；
3. 想看错题或学习情况：`GET /banks/:id/questions` 看每题的 `seenCount` / `correctCount` / `wrong`，`GET /records` 的 `progress` 看上次停在哪个题库、第几题。

### D. 做错题分析和复习建议

1. `GET /banks` 看哪些题库有 `wrongCount`，再 `GET /banks/:id/questions` 找 `wrong: true` 的题；
2. `GET /records?wrong=1&limit=500` 看错题的作答时间、次数与当时写的 `userAnswer`，结合 `seenCount` / `correctCount` 找出反复错的题；
3. 给出错因、易错点和记忆技巧；需要时用 `update` 把新的 `explanation` / `tip` 回写。
4. 想把某一轮的错题单独再练一遍：`GET /practice-records` 找到那一轮，`POST /practice-records/:id/wrong-replay` 生成一条「错题再练」分支记录。

---

## 四、接口不可用时的兜底

把 JSON 保存为文件（如 `题舟导入-计算机网络.json`），提示用户：

> 打开题舟 → 导入 → 把 JSON 拖进页面即可直接写入题库。

网页版只支持这种方式；桌面版与鸿蒙版在接口关闭或应用未启动时同样适用。

---

## 五、安全约束

- Token 等同于题库写权限：不要写入日志、不要提交到仓库、不要展示在公开对话里；
- 不要访问用户提供的地址之外的题舟地址；
- 接口只暴露题库内容与答题记录（当前题、进度、逐次作答、答题统计、每轮练习记录），设置等其他数据仍不可读取；
- 用户没有明确要求时，不要用 `replace`，也不要删除题目。
