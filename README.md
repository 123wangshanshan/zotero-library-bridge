# Zotero Library Bridge

在 Visual Studio Code、Antigravity IDE 及其他兼容 VS Code Extension API 的桌面编辑器中，只读浏览 Zotero 个人文库，显示全部附件的真实地址并一键打开。

> 本项目是独立第三方开源项目，与 Zotero 官方及 Corporation for Digital Scholarship 无隶属、授权或合作关系。Zotero 为其权利人的注册商标。

项目采用 [MIT License](LICENSE) 免费开源。源代码、问题反馈和版本下载均位于本仓库。

## 功能

- 显示“我的文库 → 文献集 → 子文献集 → 文献”完整层级。
- 提供“全部文献”“最近添加”“未分类文献”虚拟目录。
- 读取 Zotero `extra` 中的 `titleTranslation` 和 `abstractTranslation`，优先显示中文译题与译文摘要。
- 保留原文标题，原文摘要可折叠查看；中英文内容均可搜索。
- 文献详情顺序固定为“标题 → 期刊指标 → 摘要 → 全部附件 → 其他元数据”。
- 自动发现 Zotero Style 的 `zoterostyle.json`，只读显示 IF、Q 区和 SCI 升级版分区。
- 显示 PDF、Word、Excel、PowerPoint、TXT、Markdown、CSV、HTML、图片、压缩包、音视频及未知格式附件。
- 每个本地附件显示 Zotero 解析出的 Windows 绝对路径、MIME、格式和大小，并支持一键复制。
- 本地附件可选择“在编辑器中打开”或“系统应用打开”；网页附件可复制 URL 并在浏览器打开。
- PDF 继续优先使用配置的 PDF 查看器；其他格式先由编辑器打开，缺少可用查看器时回退 Windows 默认应用。
- 支持标题、摘要、作者、年份、期刊、DOI、URL 和标签搜索。
- 多标签采用 AND 筛选。
- 支持 Zotero 条目定位、DOI/网页打开和 PDF 批注定位。
- 每 20 秒轻量检查库版本；仅在版本变化后重新读取文库。
- Zotero 未运行时显示离线缓存；已解析路径的 PDF 仍可打开。

## 兼容性

| 组件 | 要求 |
|---|---|
| Visual Studio Code | `1.84.0` 或更高 |
| Antigravity IDE | `1.107.0` 已验证 |
| Zotero | 本地 API v3；Zotero 7–9 适用，Zotero 9.0.6 已验证 |
| PDF 查看器 | 推荐 `mathematic.vscode-pdf`；缺失时回退编辑器默认打开方式 |
| Office/媒体 | 是否能在编辑器内预览取决于已安装扩展；始终可尝试交给 Windows 默认应用 |

Zotero 必须与编辑器运行在同一台计算机。扩展不连接 Zotero 云端 API，也不支持远程 SSH 宿主访问本机 Zotero。

## 安装

1. 从 [GitHub Releases](https://github.com/123wangshanshan/zotero-library-bridge/releases/latest) 下载 `zotero-library-bridge-1.4.0.vsix`。
2. 在编辑器的扩展视图中执行“从 VSIX 安装”。
3. 选择下载的 VSIX，安装后重新加载编辑器窗口。

也可在 VSIX 所在目录使用命令行安装。

Visual Studio Code：

```powershell
code --install-extension ".\zotero-library-bridge-1.4.0.vsix" --force
```

Antigravity IDE：

```powershell
antigravity-ide --install-extension ".\zotero-library-bridge-1.4.0.vsix" --force
```

安装后点击活动栏中的“Zotero 文献库”。

## 首次使用

1. 启动 Zotero。
2. 确认 Zotero 设置允许本机其他应用通信。
3. 在命令面板执行“Zotero 文献库：配置向导”。
4. 选择“自动检测并应用”。
5. 执行“刷新 Zotero 文库”。

通常无需手填路径。扩展按以下顺序自动发现：

- Zotero 程序：用户设置 → `zotero://` 注册表协议 → PATH → 标准安装目录。
- Zotero 数据目录：Zotero profile 的 `prefs.js` → 用户目录下的默认 `Zotero` 目录。
- 期刊指标：用户设置 → 数据目录中的 `zoterostyle.json` → 便携安装候选。

未安装 Zotero Style 时，期刊指标区自动隐藏，不影响文献树、翻译字段和附件。

## 主要命令

| 命令 | 用途 |
|---|---|
| `Zotero 文献库：配置向导` | 自动检测或手动选择本机路径 |
| `Zotero 文献库：诊断连接` | 输出宿主、API、路径和 PDF 扩展状态 |
| `刷新 Zotero 文库` | 立即全量刷新并更新缓存 |
| `搜索 Zotero 文献` | 跨中英文元数据检索 |
| `按 Zotero 标签筛选` | 多标签 AND 筛选 |
| `清除 Zotero 筛选` | 恢复完整文库 |
| `打开 Zotero 附件` | 选择任意格式附件并打开 |
| `启动 Zotero` | 使用自动发现路径或 `zotero://` 协议启动 |

## 可选设置

设置键沿用 `antigravityZotero.*`，用于兼容旧版用户配置。

```json
{
  "antigravityZotero.baseUrl": "http://127.0.0.1:23119/api",
  "antigravityZotero.zoteroExecutablePath": "",
  "antigravityZotero.zoteroStyleDataPath": "",
  "antigravityZotero.autoRefreshSeconds": 20,
  "antigravityZotero.defaultSort": "yearDesc",
  "antigravityZotero.showItemsWithoutPdf": true,
  "antigravityZotero.pdfViewType": "pdf.view"
}
```

将两个路径保持为空即可启用自动发现。所有路径均为本机配置，不应写入共享仓库或公开截图。

## 数据安全

- 所有 Zotero API 请求固定为 `GET`。
- `baseUrl` 只允许 loopback 地址。
- Node 原生 HTTP 直连 Zotero，不继承系统代理。
- 不读取或修改 `zotero.sqlite`。
- 不复制、移动、重命名或写入任何附件。
- 不上传文献元数据、摘要、批注或附件。
- 缓存仅保存在当前编辑器的扩展 `globalStorage`。

## 开发与验证

```powershell
npm install
npm run verify
$env:RUN_LIVE_ZOTERO = "1"
$env:ZOTERO_STYLE_DATA_PATH = "C:\path\to\zoterostyle.json"
npm test
npm run package
```

公开贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，安全问题见 [SECURITY.md](SECURITY.md)。迁移、故障排查和测试详情位于源码包的 `docs` 目录。

## 反馈

- Bug：[提交问题](https://github.com/123wangshanshan/zotero-library-bridge/issues/new?template=bug_report.yml)
- 功能建议：[提交建议](https://github.com/123wangshanshan/zotero-library-bridge/issues/new?template=feature_request.yml)
- 已发布版本：[GitHub Releases](https://github.com/123wangshanshan/zotero-library-bridge/releases)
