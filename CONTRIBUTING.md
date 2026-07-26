# 贡献指南

## 开发环境

- Windows、macOS 或 Linux。
- Node.js 20 或更高版本；当前项目使用 Node.js 24 验证。
- Visual Studio Code 1.84.0 或更高版本。
- 真实环境验收需要本机安装并运行 Zotero。

## 本地验证

```powershell
npm install
npm run verify
```

`npm run verify` 依次执行 TypeScript 类型检查、离线单元测试和 esbuild 打包。提交 Pull Request 前必须全部通过。

真实 Zotero 测试只执行只读 GET 请求，需要手动开启：

```powershell
$env:RUN_LIVE_ZOTERO = "1"
$env:ZOTERO_STYLE_DATA_PATH = "C:\path\to\zoterostyle.json"
npm test
```

## Pull Request

1. 从 `main` 创建功能分支。
2. 保持 Zotero 数据访问只读，不得直接访问或修改 `zotero.sqlite`。
3. 新增行为必须补充对应单元测试。
4. 不得提交个人文库数据、PDF、缓存、API Key、绝对路径或诊断日志。
5. 在 Pull Request 中说明变更目的、验证命令和兼容性影响。

## 代码约束

- TypeScript 源码使用严格类型检查。
- Zotero API 请求仅允许 loopback 地址和 GET 方法。
- Webview 文本必须转义，并维持严格 CSP。
- 不复制、移动、重命名或写入用户 PDF。
- 用户界面同时兼容 VS Code 原生主题和兼容编辑器。
