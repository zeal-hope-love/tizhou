<div align="center">

<img src="docs/icon.png" width="96" alt="题舟图标" />

# 题舟

**上传题库，交给你的 AI Agent 整理，三种模式高效复习的本地优先学习工具**

[作品介绍](https://37pfcv8y1ujb9loz0en.traesite.cn) · [在线体验](https://37p8rybltiub2vleof7.traesite.cn) · [下载 Windows 版](https://github.com/zeal-hope-love/tizhou/releases/latest) · [鸿蒙版仓库](https://github.com/zeal-hope-love/tizhou-harmony)

**鸿蒙手机用户**：[点此打开华为应用市场下载页](https://appgallery.huawei.com/app/detail?id=com.tizhou.app)（或在应用市场内搜索「题舟」）

</div>

![题舟主界面](docs/preview-home.jpg)

## 这是什么

题舟是一款**本地优先**的题库复习助手：把老师发的 Excel、Word、PDF、CSV 或纯文本题库直接导入，自动识别题干、选项与答案；题库整理交给你自己的 AI Agent——检查答案、补解析、写记忆技巧，甚至直接识别图片和扫描件后写入应用；然后用答题、背题、模拟考试三种模式复习，所有数据只保存在本机。

- **面向谁**：准备期末考试、考证、考研刷题的学生，以及需要整理内部题库的老师。
- **解决什么**：题库格式混乱、答案缺失、刷题工具要联网要注册、换设备数据搬不走。
- **怎么用**：导入 → 交给 Agent 整理 → 选择模式练习 → 导出备份。

## 在线体验

直接打开：<https://37p8rybltiub2vleof7.traesite.cn>

产品介绍页（功能、截图与下载入口）：<https://37pfcv8y1ujb9loz0en.traesite.cn>

网页版无需安装，数据保存在浏览器本地（localStorage），关闭页面不丢失；换设备时用「设置 → 数据备份」导出 JSON，再到新设备合并导入。

## 下载

| 平台 | 安装包 | 说明 |
|---|---|---|
| Windows | [便携版 / 安装包](https://github.com/zeal-hope-love/tizhou/releases/latest) | 免安装可直接运行；未签名，系统可能提示“未知发布者” |
| HarmonyOS | **[华为应用市场下载](https://appgallery.huawei.com/app/detail?id=com.tizhou.app)** | 已上架，点链接直接打开应用市场详情页下载；也可在应用市场内搜索「题舟」。若提示「暂不支持在当前设备安装」，请确认系统为 **HarmonyOS 6.1.0（API 23）** 及以上、设备为手机／平板。[源码仓库](https://github.com/zeal-hope-love/tizhou-harmony) |
| Web | [在线体验](https://37p8rybltiub2vleof7.traesite.cn) | 始终最新版，无需更新 |

## 功能

- **多格式导入**：Excel（.xlsx/.xls）、Word（.docx）、PDF（文字版）、CSV、TXT、Markdown、JSON，自动识别题型与答案列；点一下或把文件 / 整个文件夹拖进来即可，拖文件夹时按目录层级自动创建文件夹（每个文件一个题库）。导入页只列出「支持 / 不支持」两栏，不再放模板下载和多余的按钮。
- **Agent 整理题库**：桌面版与鸿蒙版在「互联」页的「Agent 接口」开启后，任意能跑命令的 AI Agent 可按 [Skill 说明](docs/agent-skill/SKILL.md) 直接读写题库——导入、校对答案、补解析、写记忆技巧，也能查看当前正在做的题、答题记录和答题统计、管理多级文件夹和每轮练习记录（含「错题再练」分支，可创建错题再练记录）（`GET /help` 可让 Agent 自查全部用法）；同一个 Token 可被多个 Agent 同时使用，「Agent 活动」面板会列出最近活跃的 Agent 并保留操作记录；桌面走本机接口，鸿蒙走同一 Wi-Fi 下的局域网接口。**支持单题增删改**：加题、改题干 / 选项 / 题型 / 答案 / 解析 / 记忆技巧、删单题或批量删题，不用为几道题整库重建。
- **JSON 直导**：网页版可把 Agent 导出的 JSON 拖进导入页，直接写入题库。
- **三种复习模式**：答题（即时判分）、背题（先看解析）、模拟考试（计时、交卷、错题统计）。
- **练习记录**：每完成一轮答题、背题或模拟考试都会自动保存一条记录，可随时回看正确率、用时与每道题的对错；点开一轮可以筛出错题，逐题查看题干、你的答案、正确答案与解析；还能「错题再练」把本轮错题另起一条记录，并标明来自哪一轮。半路停下的那一轮记录带「继续」按钮，点一下在原有记录上接着做。
- **答题偏好**：设置里可开关「单选 / 判断题选中即判分」「答对自动下一题」（默认开启）「答题震动反馈」，并可调左右滑动切题的距离档位；答题、背题、考试页点击顶部标题还会弹出练习概览半屏面板，随时查看当前练习时长、进度与正确率，并就地修改这些设置。
- **断点续练 / 断点续考**：中途退出自动保存题号、队列、答案与剩余时间，下次继续。
- **目录式题库管理**：首页「我的题库」与文件夹页统一为目录列表，图标区分文件夹 / 题库，行尾 ⋯ 弹出与「＋」同款的锚定小气泡，在其中重命名、移动、删除；长按后原地松手进入批量选择（可批量移动 / 删除），长按后上下拖动才是调整顺序（长期保存）；「未分类」改为「根目录」；文件夹页左上角区分「返回上一级」与「返回根目录」，题库页同样适用（系统返回键逐级回退）；首页题库概览可折叠并记住状态。
- **题库备份**：设置页一键导出包含题库、文件夹的 JSON，可选带上答题记录与每轮练习记录，到「导入」页拖入即可合并恢复（按文件夹路径匹配，同路径文件夹不会重复），不覆盖已有题库；备份不包含 Agent Token。
- **统一 JSON 格式**：备份、导入页和 Agent 使用同一份 `banks[]` 结构，都是「题库 + 题目」，不再夹杂设置或主题。
- **局域网直连同步**：同一 Wi-Fi 下两台设备用连接码或扫二维码建立 WebRTC 点对点通道，扫码即配对、自动双向合并（可选同步答题记录）；网页版可用新版 Chrome 扫码或输入 IP 直连（需授予本地网络访问权限）；导入清单按文件夹树展示，可按整棵子树勾选；默认保留对方的文件夹层级，也可选择全部放进一个文件夹。连接码只含加密协商信息，题库不经过任何服务器。
- **本地优先**：无账号、无云端；应用本身不发起任何模型请求。
- **深色 / 浅色主题**：默认浅色，跟随手动切换。
- **专注模式**：设置里一键切换高级黑白配色，图标改用描边，减少色彩干扰，专注题目本身。

## 三端覆盖

| 端 | 形态 | 状态 |
|---|---|---|
| Web | Vite + React 单页应用 | 已上线 |
| Windows | Electron 桌面版（便携 + 安装包） | 已发布 |
| HarmonyOS | ArkTS WebView 壳，内置同一份前端产物 | 已上架华为应用市场（[下载](https://appgallery.huawei.com/app/detail?id=com.tizhou.app)） |

三端共用同一套 localStorage 数据键与备份文件格式，可通过备份包在端之间迁移；同一 Wi-Fi 下也可在「互联」页的「局域网同步」中直接互传。

## 技术栈

- React 18 + TypeScript + Vite
- Electron 45（桌面壳、原生更新检查、标题栏主题同步）
- xlsx / mammoth / pdfjs-dist（题库解析）
- ArkTS + ArkWeb（鸿蒙壳、沉浸式状态栏、原生下载与更新通道）
- 单文件构建（vite-plugin-singlefile）用于桌面与鸿蒙内置页面

## 本地开发

```bash
npm install
npm run dev            # 网页开发
npm run build          # 网页构建（dist/）
npm run build:single   # 单文件构建（dist-single/，供桌面与鸿蒙使用）
npm run electron:dev   # 桌面开发
npm run electron:build # 桌面打包（release/）
```

桌面版在「互联」页的「Agent 接口」开启本地接口后，会把地址（默认 `http://127.0.0.1:17870/api/agent`）和 Token 显示出来；鸿蒙版在同一 Wi-Fi 下监听局域网端口（默认 `17871`），设置页会显示手机地址。把这个地址、Token 和 [Skill 说明](docs/agent-skill/SKILL.md) 交给你的 Agent 即可。网页版没有接口，使用导入页的 JSON 导入。

## 数据与隐私

- 题库、进度、设置全部存于本机 `localStorage`（键前缀 `tizhou.`）。
- 备份文件不包含 Agent Token。
- 桌面版 Agent 接口只监听 `127.0.0.1`，鸿蒙版只监听局域网且需要 Token；应用本身不向任何服务器上传数据。
- Agent 活动只记录请求的动作、路径与成败，不保存请求内容。

## 参赛信息

TRAE AI 全国大学生创造力大赛 · 学习科研赛道参赛作品。

## 相关仓库

- [tizhou-harmony](https://github.com/zeal-hope-love/tizhou-harmony) — HarmonyOS ArkTS WebView 外壳
