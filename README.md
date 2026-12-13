<div align="center">

<img src="docs/icon.png" width="96" alt="题舟图标" />

# 题舟

**上传题库，AI 补齐答案，三种模式高效复习的本地优先学习工具**

[作品介绍](https://37pfcv8y1ujb9loz0en.traesite.cn) · [在线体验](https://37p8rybltiub2vleof7.traesite.cn) · [下载 Windows 版](https://github.com/zeal-hope-love/tizhou/releases/latest) · [鸿蒙版仓库](https://github.com/zeal-hope-love/tizhou-harmony)

</div>

![题舟主界面](docs/preview-home.jpg)

## 这是什么

题舟是一款**本地优先**的 AI 题库复习助手：把老师发的 Excel、Word、PDF、CSV 或纯文本题库直接导入，自动识别题干、选项与答案；缺失答案可以交给任意 OpenAI 兼容接口的 AI 批量补全；然后用答题、背题、模拟考试三种模式复习，所有数据只保存在本机。

- **面向谁**：准备期末考试、考证、考研刷题的学生，以及需要整理内部题库的老师。
- **解决什么**：题库格式混乱、答案缺失、刷题工具要联网要注册、换设备数据搬不走。
- **怎么用**：导入 → AI 补全 → 选择模式练习 → 导出备份。

## 在线体验

直接打开：<https://37p8rybltiub2vleof7.traesite.cn>

产品介绍页（功能、截图与下载入口）：<https://37pfcv8y1ujb9loz0en.traesite.cn>

网页版无需安装，数据保存在浏览器本地（localStorage），关闭页面不丢失；换设备时用「设置 → 数据备份」导出 JSON，再到新设备合并导入。

## 下载

| 平台 | 安装包 | 说明 |
|---|---|---|
| Windows | [便携版 / 安装包](https://github.com/zeal-hope-love/tizhou/releases/latest) | 免安装可直接运行；未签名，系统可能提示“未知发布者” |
| HarmonyOS | [鸿蒙版仓库](https://github.com/zeal-hope-love/tizhou-harmony) | ArkTS WebView 外壳，复用同一套界面与数据格式 |
| Web | [在线体验](https://37p8rybltiub2vleof7.traesite.cn) | 始终最新版，无需更新 |

## 功能

- **多格式导入**：Excel（.xlsx/.xls）、Word（.docx）、PDF（文字版）、CSV、TXT，自动识别题型与答案列；支持 Excel 模板与拖拽导入。
- **AI 补全缺失答案**：兼容任意 OpenAI 格式接口（DashScope、DeepSeek、Kimi 等），按批补全答案与解析，可逐题重试。
- **三种复习模式**：答题（即时判分）、背题（先看解析）、模拟考试（计时、交卷、错题统计）。
- **断点续练 / 断点续考**：中途退出自动保存题号、队列、答案与剩余时间，下次继续。
- **题库管理**：文件夹分类、批量移动、题目编辑与删除、正确率统计。
- **全量备份**：一键导出包含题库、文件夹、进度、设置的 JSON，合并导入不覆盖已有数据。
- **局域网直连同步**：同一 Wi-Fi 下两台设备用连接码建立 WebRTC 点对点通道，自动双向合并；连接码只含加密协商信息，题库不经过任何服务器。
- **本地优先**：无账号、无云端；AI 请求由浏览器直接发往你自己填写的接口。
- **深色 / 浅色主题**：默认浅色，跟随手动切换。

## 三端覆盖

| 端 | 形态 | 状态 |
|---|---|---|
| Web | Vite + React 单页应用 | 已上线 |
| Windows | Electron 桌面版（便携 + 安装包） | 已发布 |
| HarmonyOS | ArkTS WebView 壳，内置同一份前端产物 | 已构建 |

三端共用同一套 localStorage 数据键与备份文件格式，可通过备份包在端之间迁移；同一 Wi-Fi 下也可在「设置 → 局域网设备同步」中直接互传。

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

AI 接口在应用内「设置」中填写：接口地址（如 `https://dashscope.aliyuncs.com/compatible-mode/v1`）、模型名、API Key。Key 仅保存在本机，不会写入备份文件。

## 数据与隐私

- 题库、进度、设置全部存于本机 `localStorage`（键前缀 `tizhou.`）。
- 备份文件不包含 API Key。
- AI 请求只发往你填写的接口地址，应用本身不上传任何数据。

## 参赛信息

TRAE AI 全国大学生创造力大赛 · 学习科研赛道参赛作品。

## 相关仓库

- [tizhou-harmony](https://github.com/zeal-hope-love/tizhou-harmony) — HarmonyOS ArkTS WebView 外壳
