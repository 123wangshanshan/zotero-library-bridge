# Zotero Library Bridge 1.4.0 测试报告

测试日期：2026-07-27

平台：Windows 11 x64  
Node.js：24.18.0  
Visual Studio Code：1.130.0  
Antigravity IDE：1.107.0  
Zotero：9.0.6

## 1. 静态验证

| 检查 | 结果 |
|---|---|
| `npm install --package-lock-only` | 通过 |
| `npm audit` | 0 个漏洞 |
| `tsc --noEmit` | 通过 |
| esbuild CommonJS 打包 | 通过 |
| VSIX 清单与内容生成 | 通过 |

VSIX 仅包含 10 个发布文件：

- VSIX 内容类型清单
- 扩展 manifest
- package.json
- README
- CHANGELOG
- LICENSE
- SECURITY
- SUPPORT
- `dist/extension.js`
- 活动栏图标

未包含源码、测试、`node_modules`、用户设置或个人路径。

## 2. 自动化测试

默认测试：

- 27 项通过
- 6 项按环境开关跳过

真实 Zotero 只读测试：

- 32 项通过，1 项因未提供独立 Zotero Style 环境变量而跳过
- 6/6 测试文件通过

覆盖范围：

- API 分页、超时、HTTP 错误和 loopback 限制
- 文献集树、虚拟目录、未分类和多目录归属
- 中英文标题、摘要、作者、年份、DOI 和多标签筛选
- `titleTranslation` 与 `abstractTranslation`
- PDF、Excel、Word、TXT、HTML、图片、媒体、压缩包和未知格式识别
- 非 PDF 本地附件路径、Unicode `file://` URL 和本地存在性
- 网页附件 URL、安全协议限制和地址复制模型
- Zotero Style IF、Q 区和 SCI 升级版分区
- `prefs.js` 自定义数据目录解析
- 注册表和 PATH 程序路径解析
- 自动发现 `zoterostyle.json`

## 3. 真实 Zotero 基线

| 指标 | 结果 |
|---|---:|
| 顶层文献 | 262 |
| 文献集 | 21 |
| 附件索引 | 328 |
| Zotero 库版本 | 1559 |

样本文献：

- 文献 key：`6U53WCGY`
- PDF key：`QISI5IRS`
- 中文译题、译文摘要和英文检索均通过
- PDF 文件存在且非空
- 非 PDF 样本优先命中 Office 附件，真实路径存在且文件非空
- 当前附件类型包含 294 个 PDF、2 个 Excel、30 个 HTML、2 张图片

## 4. Visual Studio Code 隔离验收

使用全新的：

- `--user-data-dir`
- `--extensions-dir`
- 空用户设置

结果：

- `myfhs.zotero-library-bridge@1.4.0` 安装成功。
- `onStartupFinished` 自动激活。
- 自动连接 Zotero API。
- 自动写入扩展 `globalStorage` 缓存。
- 缓存 UTF-8 JSON 有效。
- 数据为 262 篇、21 个文献集、328 个附件、版本 1559。
- 中文字段存在。
- 隔离进程全部关闭。

## 5. Antigravity IDE 隔离验收

使用独立于现有用户配置的全新用户目录和扩展目录。

结果：

- `myfhs.zotero-library-bridge@1.4.0` 安装成功。
- 无个人路径设置时自动激活。
- 从 Zotero profile 和注册表发现自定义环境。
- 自动连接 Zotero API并生成缓存。
- 数据为 262 篇、21 个文献集、328 个附件，其中包含 2 个 Excel。
- 中文字段存在。
- 扩展宿主日志确认 `onStartupFinished` 激活，未发现激活错误。
- 9 个隔离子进程全部关闭。

实际 Antigravity 用户扩展目录已升级到 `myfhs.zotero-library-bridge@1.4.0`。

## 6. 已知边界

- 仅支持同机 Zotero 个人文库。
- 远程 SSH、容器和 Web 编辑器不能直接访问桌面 Zotero loopback API。
- Zotero Style 是可选依赖；未安装时不显示期刊指标。
- PDF Custom Editor 缺失时回退编辑器默认打开方式。
- Office、视频等格式能否在编辑器内预览取决于宿主或已安装扩展；可显式交给系统默认应用。
- 首版保持 Zotero 完全只读，不编辑元数据、集合、标签、笔记、批注或附件。
