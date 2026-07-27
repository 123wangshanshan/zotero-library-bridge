// fixtures.ts | 为纯模型测试构造最小 Zotero 文献集与条目对象 | Codex | 2026-07-26
import type { ZoteroCollection, ZoteroItem, ZoteroItemData } from "../src/types"; // 引入契约；业务=生成类型正确夹具，范围=类型导入，默认=无，影响=运行时零依赖。

export function makeCollection(key: string, name: string, parentCollection: string | false = false): ZoteroCollection {
  return { key, version: 1, library: { type: "user", id: 0, name: "我的文库" }, links: {}, meta: {}, data: { key, version: 1, name, parentCollection } }; // 构造文献集；业务=测试层级，范围=key/name/parent，默认=顶级，影响=只生成内存对象。
}

export function makeItem(key: string, overrides: Partial<ZoteroItemData> = {}): ZoteroItem {
  const data: ZoteroItemData = { key, version: 1, itemType: "journalArticle", title: `文献 ${key}`, creators: [], tags: [], collections: [], dateAdded: "2026-01-01T00:00:00Z", dateModified: "2026-01-01T00:00:00Z", ...overrides }; // 合并条目字段；业务=测试可只覆盖关注属性，范围=Partial，默认=标准期刊文献，影响=同名覆盖值优先。
  return { key, version: 1, library: { type: "user", id: 0, name: "我的文库" }, links: {}, meta: {}, data }; // 构造 API 对象；业务=满足模型输入，范围=ZoteroItem，默认=无，影响=不访问网络。
}

export function makePdf(key: string, parentItem: string, filename = `${key}.pdf`): ZoteroItem {
  return makeItem(key, { itemType: "attachment", title: filename, filename, parentItem, contentType: "application/pdf", collections: [] }); // 构造 PDF；业务=测试附件索引，范围=key/parent/filename，默认=key.pdf，影响=父项决定有 PDF 判断。
}

export function makeAttachment(key: string, parentItem: string, filename: string, contentType: string, linkMode = "imported_file"): ZoteroItem {
  return makeItem(key, { itemType: "attachment", title: filename, filename, parentItem, contentType, linkMode, collections: [] }); // 构造通用附件；业务=测试 Office、文本、HTML 和媒体识别，范围=key/父键/文件名/MIME/链接模式，默认=导入文件，影响=只生成内存对象。
}
