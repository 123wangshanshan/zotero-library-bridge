# 安装与迁移 SOP

## 1. 适用范围

`myfhs.zotero-library-bridge` 是标准 VS Code 扩展，可安装到 Visual Studio Code、Antigravity IDE 和兼容 VS Code Extension API 的桌面编辑器。

扩展只读取同机 Zotero 本地 API。远程 SSH、容器或浏览器版编辑器不能直接访问桌面 Zotero 的 `127.0.0.1:23119`。

## 2. 新安装

1. 安装 `zotero-library-bridge-1.4.0.vsix`。
2. 重新加载编辑器窗口。
3. 启动 Zotero。
4. 执行“Zotero 文献库：配置向导”。
5. 选择“自动检测并应用”。
6. 执行“Zotero 文献库：诊断连接”，确认 API、程序和数据目录状态。
7. 执行“刷新 Zotero 文库”。
8. 选择一篇含 PDF、Excel、Word、TXT 或 HTML 的文献，验证详情、复制附件地址和两种打开方式。

## 3. 从 1.2.0 迁移

旧扩展标识：

`myfhs.antigravity-zotero-library`

新扩展标识：

`myfhs.zotero-library-bridge`

内部命令和设置键仍为 `antigravityZotero.*`，已有用户设置不需要改名。由于两个扩展贡献相同视图与命令，不能同时启用。

迁移顺序：

1. 安装新 VSIX。
2. 卸载旧扩展 `myfhs.antigravity-zotero-library`。
3. 重新加载窗口。
4. 运行配置向导和诊断。
5. 刷新文库并验证 PDF。

Visual Studio Code：

```powershell
code --install-extension ".\zotero-library-bridge-1.4.0.vsix" --force
code --uninstall-extension myfhs.antigravity-zotero-library
```

Antigravity IDE：

```powershell
antigravity-ide --install-extension ".\zotero-library-bridge-1.4.0.vsix" --force
antigravity-ide --uninstall-extension myfhs.antigravity-zotero-library
```

## 4. 迁移到另一台电脑

仅需要复制 VSIX，不要复制：

- `zoteroExecutablePath`
- `zoteroStyleDataPath`
- 编辑器 `globalStorage`
- Zotero 数据目录或 PDF

目标电脑安装后运行配置向导。扩展从目标电脑的 Zotero profile、注册表和标准目录重新发现路径。

## 5. 验收清单

- 活动栏显示“Zotero 文献库”。
- 树中显示多级文献集和虚拟目录。
- 中文译题和译文摘要与 Zotero 一致。
- 英文原题和原摘要仍可查看、搜索。
- 标题下显示可用的 IF、Q 区和 SCI 升级版分区。
- PDF 路径复制结果为实际本地文件。
- PDF 在当前编辑器标签页打开。
- Zotero 新增或移动条目后 20 秒内更新。
- Zotero 关闭后离线树仍存在。

## 6. 卸载

卸载扩展不会修改 Zotero 数据、任何附件、标签、翻译字段、笔记或批注。需要清除离线缓存时，再删除对应编辑器用户目录中的扩展 `globalStorage/myfhs.zotero-library-bridge`。
