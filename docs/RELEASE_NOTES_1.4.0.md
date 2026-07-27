# Zotero Library Bridge 1.4.0

## 核心更新

- 文献详情现在列出全部 Zotero 附件，不再只显示 PDF。
- 支持显示 PDF、Word、Excel、PowerPoint、TXT、Markdown、CSV、HTML、图片、压缩包、音视频及未知格式。
- 每项显示格式、MIME、大小和 Zotero 返回的真实本地路径；网页附件显示 URL。
- 每项支持复制附件地址。
- 每项支持在编辑器中打开；缺少相应查看器时可使用 Windows 默认应用打开。
- PDF 仍优先使用 `antigravityZotero.pdfViewType`。
- MP4 等媒体会尝试由编辑器打开，但不承诺 Antigravity 内置播放；可使用“系统应用打开”。

## 兼容性

- Visual Studio Code `1.84.0` 或更高。
- Antigravity IDE `1.107.0` 已验证。
- Zotero 7–9 本地 API v3。
- 保留 1.3.0 的命令和设置，升级后无需重新配置。

## 安装

下载 `zotero-library-bridge-1.4.0.vsix`，在编辑器扩展视图中执行“从 VSIX 安装”，然后重新加载窗口。
