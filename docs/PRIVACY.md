# 隐私与安全说明

## 本地访问

扩展仅连接当前计算机的 Zotero 本地 API：

`http://127.0.0.1:23119/api`

客户端拒绝非 loopback 地址，且使用 Node 原生 HTTP 直连，不继承系统代理。

## 读取的数据

- Zotero 文献集与条目元数据
- 条目子项、附件、笔记和批注
- Zotero 返回的附件本地路径
- Zotero profile 中的数据目录设置
- Zotero Style 的本地期刊指标缓存

## 不执行的操作

- 不调用 POST、PUT、PATCH 或 DELETE
- 不读取或修改 `zotero.sqlite`
- 不复制、移动、重命名或修改 PDF
- 不上传元数据、摘要、标签、笔记、批注或附件
- 不包含遥测、广告或第三方分析 SDK

## 本地缓存

文库快照保存在当前编辑器的扩展 `globalStorage`，用于离线显示。缓存不会自动同步到其他设备。卸载扩展后可手动删除 `globalStorage/myfhs.zotero-library-bridge`。
