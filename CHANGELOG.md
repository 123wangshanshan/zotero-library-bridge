# Changelog

## 1.4.0

- 详情页从“仅 PDF”升级为显示 Zotero 条目下的全部附件。
- 支持 PDF、Office、文本、HTML、图片、压缩包、数据文件、音频、视频和未知格式。
- 每项显示类型、MIME、大小及 Zotero 解析出的本地绝对路径或网页 URL。
- 每项提供“在编辑器中打开”“系统应用打开”和“复制附件地址”。
- PDF 继续优先使用 `pdfViewType`；其他格式由编辑器打开，失败时回退 Windows 默认应用。
- 保留 `antigravityZotero.openPdf` 作为兼容命令，新增 `antigravityZotero.openAttachment`。
- 新增 10 项附件格式单元测试和非 PDF 真实附件只读验收。

## 1.3.0

- 更名为 `myfhs.zotero-library-bridge`，正式支持 Visual Studio Code 与 Antigravity IDE。
- 保留 `antigravityZotero.*` 命令和配置键，兼容 1.2.0 用户设置。
- 自动发现 Zotero 标准安装、自定义安装、协议注册表和 PATH。
- 从 Zotero `prefs.js` 自动发现自定义数据目录。
- 自动发现数据目录中的 `zoterostyle.json`。
- 新增首次配置向导和可复制诊断报告。
- 所有可见 PDF 操作文案改为编辑器中性。
- 新增自动发现单元测试与双宿主隔离验收。

## 1.2.0

- 详情顺序调整为标题、期刊指标、摘要、PDF 和其他信息。
- 新增 PDF 附件地址复制。
- 新增 Zotero Style 的 IF、Q 区和 SCI 升级版分区。
- 同步显示 Zotero 中文译题和译文摘要。

## 1.0.0

- 多级个人文库树、虚拟目录、搜索与标签筛选。
- PDF 打开、Zotero 定位、DOI 和批注入口。
- 离线缓存与版本轮询。
