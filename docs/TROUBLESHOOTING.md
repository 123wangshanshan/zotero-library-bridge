# 故障排查 SOP

## 1. 首选诊断

在命令面板执行：

`Zotero 文献库：诊断连接`

输出报告应包含：

- 当前编辑器名称和版本
- 扩展版本
- Zotero API 是否可连接
- Zotero 程序、数据目录和 `zoterostyle.json` 的有效路径
- PDF 查看器状态

报告不包含 API Key 或文献正文，可以直接交给维护者。

## 2. 文献树为空

检查顺序：

1. Zotero 是否已启动。
2. Zotero 是否允许本机其他应用通信。
3. `baseUrl` 是否为 `http://127.0.0.1:23119/api`。
4. 浏览器打开 `http://127.0.0.1:23119/api` 是否有响应。
5. 执行“刷新 Zotero 文库”。

若系统代理干扰 `localhost`，保持默认 `127.0.0.1`。扩展本身使用 Node loopback 直连，不经过代理。

## 3. 能显示文献但不能打开 PDF

1. 在详情中查看附件路径是否存在。
2. 点击“复制附件地址”，在文件资源管理器中确认文件。
3. 安装或启用 `mathematic.vscode-pdf`。
4. 保持 `pdfViewType` 为 `pdf.view`。
5. 若自定义查看器不兼容，清空 `pdfViewType` 或使用编辑器默认打开。

扩展不会复制 PDF。Zotero 中附件路径失效时，应在 Zotero 内修复附件。

## 4. 不显示中文译题或译文摘要

扩展读取 Zotero API 返回条目 `extra` 中的：

- `titleTranslation`
- `abstractTranslation`

检查该文献在 Zotero 中是否确实保存了翻译字段，并刷新文库。仅翻译 PDF 文件本身不会改变 Zotero 条目元数据。

## 5. 不显示影响因子标签

1. 确认已安装并同步 Zotero Style。
2. 执行配置向导的“自动检测并应用”。
3. 在诊断报告中确认 `zoterostyle.json` 存在。
4. 若自动发现失败，手动选择该文件。
5. 确认 Zotero 条目期刊名与指标缓存中的期刊名一致。

未安装 Zotero Style 不影响其他功能。

## 6. 自动刷新不生效

- `autoRefreshSeconds = 0` 表示关闭。
- `1–4` 秒会规范为 5 秒。
- 默认值为 20 秒。
- 仅 Zotero 库版本变化时重新拉取全部数据。

手动刷新不受轮询间隔限制。

## 7. 扩展安装后没有活动栏入口

列出扩展：

```powershell
code --list-extensions --show-versions
antigravity-ide --list-extensions --show-versions
```

确认存在：

`myfhs.zotero-library-bridge@1.3.0`

若同时存在 `myfhs.antigravity-zotero-library`，卸载旧扩展后重新加载窗口，避免相同视图 ID 冲突。

## 8. 隐私与权限

扩展仅执行：

- Zotero loopback API `GET`
- `prefs.js` 只读解析
- 注册表协议只读查询
- `zoterostyle.json` 只读解析
- PDF 路径存在性检查和编辑器打开命令

扩展不读取 `zotero.sqlite`，不写 Zotero 数据，不上传文献，不执行 PDF 内容解析。
