// libraryModel.test.ts | 验证层级、Unicode 搜索、标签 AND、PDF 过滤与排序 | Codex | 2026-07-26
import { describe, expect, it } from "vitest"; // 引入测试 API；业务=组织断言，范围=Vitest，默认=无，影响=仅测试环境。
import { buildCollectionChildren, collectTags, filteredItems, itemAbstract, itemOriginalAbstract, itemOriginalTitle, itemTitle, matchesFilters, sortItems } from "../src/libraryModel"; // 引入待测函数；业务=验证层级、翻译、检索与排序，范围=内部模块，默认=无，影响=不启动 Antigravity。
import type { ZoteroItem } from "../src/types"; // 引入条目类型；业务=构造附件映射，范围=类型导入，默认=无，影响=运行时零依赖。
import { makeCollection, makeItem, makePdf } from "./fixtures"; // 引入夹具；业务=减少重复对象，范围=测试模块，默认=无，影响=只在内存。

describe("libraryModel", () => { // 定义模型测试组；业务=集中验证数据语义，范围=回调，默认=无，影响=失败时按组报告。
  it("按 parentCollection 构建任意层级并对同级中文名称排序", () => { // 定义层级用例；业务=对应 Zotero 多级文献集，范围=同步回调，默认=无，影响=不访问 API。
    const rootB = makeCollection("ROOTB", "肿瘤免疫"); // 构造顶级B；参数业务=排序比较，范围=key/name，默认=顶级，影响=内存对象。
    const rootA = makeCollection("ROOTA", "乳腺癌"); // 构造顶级A；参数业务=排序比较，范围=key/name，默认=顶级，影响=内存对象。
    const child = makeCollection("CHILD001", "CAR-T", "ROOTA"); // 构造子集；参数业务=验证父键，范围=key/name/parent，默认=无，影响=内存对象。
    const index = buildCollectionChildren([rootB, child, rootA]); // 构建映射；参数业务=输入乱序，范围=集合数组，默认=无，影响=预期同级排序。
    expect(index.get("__root__")?.map((entry) => entry.key)).toEqual(["ROOTA", "ROOTB"]); // 断言顶级排序；参数业务=比较 key 顺序，范围=数组，默认=无，影响=失败指出层级错误。
    expect(index.get("ROOTA")?.map((entry) => entry.key)).toEqual(["CHILD001"]); // 断言子集归属；参数业务=父键查询，范围=数组，默认=无，影响=验证不冒泡。
  });

  it("支持中文、英文作者、年份、期刊与 DOI 的规范化搜索", () => { // 定义检索用例；业务=覆盖用户常用字段，范围=同步回调，默认=无，影响=不访问 API。
    const item = makeItem("SEARCH01", { title: "乳腺癌 CAR-T 细胞治疗", creators: [{ creatorType: "author", firstName: "Jane", lastName: "Smith" }], date: "2025-06-01", publicationTitle: "Cancer Cell", DOI: "10.1000/ABC", tags: [{ tag: "免疫治疗" }] }); // 构造混合字段；参数业务=验证中英文与大小写，范围=条目覆盖，默认=无，影响=内存对象。
    expect(matchesFilters(item, { query: "car-t", tags: [] })).toBe(true); // 断言英文大小写；参数业务=连续短语命中，范围=FilterState，默认=无，影响=失败说明规范化错误。
    expect(matchesFilters(item, { query: "Jane Smith 2025", tags: [] })).toBe(true); // 断言作者年份组合；参数业务=跨字段拼接，范围=FilterState，默认=无，影响=验证索引覆盖。
    expect(matchesFilters(item, { query: "cancer cell", tags: [] })).toBe(true); // 断言期刊；参数业务=刊名搜索，范围=FilterState，默认=无，影响=验证 publicationTitle。
    expect(matchesFilters(item, { query: "10.1000/abc", tags: [] })).toBe(true); // 断言 DOI 大小写；参数业务=唯一标识搜索，范围=FilterState，默认=无，影响=验证 lower-case。
    expect(matchesFilters(item, { query: "不存在", tags: [] })).toBe(false); // 断言未命中；参数业务=排除无关条目，范围=FilterState，默认=无，影响=避免全库误召回。
  });

  it("优先显示 Extra 中的中文标题和摘要并保留中英文检索", () => { // 定义翻译用例；业务=同步 Zotero 翻译插件显示，范围=同步回调，默认=无，影响=不访问 API。
    const item = makeItem("TRANS001", { title: "Original breast cancer title", abstractNote: "Original immune therapy abstract.", extra: "Citation Key: example2026\ntitleTranslation: 乳腺癌中文标题\nabstractTranslation: 乳腺癌免疫治疗中文摘要" }); // 构造双语条目；参数业务=模拟真实 Extra 格式，范围=原文与翻译字段，默认=无，影响=译文冒号后的内容应完整读取。
    expect(itemTitle(item)).toBe("乳腺癌中文标题"); // 断言中文主标题；参数业务=树显示，范围=字符串，默认=无，影响=失败表示未读取 titleTranslation。
    expect(itemOriginalTitle(item)).toBe("Original breast cancer title"); // 断言保留原题；参数业务=详情副标题，范围=字符串，默认=无，影响=避免翻译覆盖原文。
    expect(itemAbstract(item)).toBe("乳腺癌免疫治疗中文摘要"); // 断言中文主摘要；参数业务=详情显示，范围=字符串，默认=无，影响=失败表示未读取 abstractTranslation。
    expect(itemOriginalAbstract(item)).toBe("Original immune therapy abstract."); // 断言保留原摘要；参数业务=详情折叠原文，范围=字符串，默认=无，影响=避免术语核对信息丢失。
    expect(matchesFilters(item, { query: "乳腺癌中文标题", tags: [] })).toBe(true); // 断言中文标题检索；参数业务=按译题查找，范围=FilterState，默认=无，影响=验证翻译加入索引。
    expect(matchesFilters(item, { query: "original breast cancer", tags: [] })).toBe(true); // 断言英文标题检索；参数业务=按原题查找，范围=FilterState，默认=无，影响=切换中文显示后仍可用英文检索。
    expect(matchesFilters(item, { query: "免疫治疗中文摘要", tags: [] })).toBe(true); // 断言中文摘要检索；参数业务=按译文内容查找，范围=FilterState，默认=无，影响=扩大中文召回。
    expect(matchesFilters(item, { query: "immune therapy abstract", tags: [] })).toBe(true); // 断言英文摘要检索；参数业务=按原摘要查找，范围=FilterState，默认=无，影响=保留原文召回。
  });

  it("多个标签采用 AND 逻辑并保留原始标签去重排序", () => { // 定义标签用例；业务=符合已确认产品选择，范围=同步回调，默认=无，影响=不访问 API。
    const first = makeItem("TAG00001", { tags: [{ tag: "乳腺癌" }, { tag: "免疫治疗" }] }); // 构造双标签；参数业务=AND 命中，范围=覆盖字段，默认=无，影响=内存对象。
    const second = makeItem("TAG00002", { tags: [{ tag: "乳腺癌" }, { tag: "临床研究" }] }); // 构造部分匹配；参数业务=AND 排除，范围=覆盖字段，默认=无，影响=内存对象。
    expect(matchesFilters(first, { query: "", tags: ["乳腺癌", "免疫治疗"] })).toBe(true); // 断言全部标签；参数业务=AND 命中，范围=FilterState，默认=无，影响=验证每个标签存在。
    expect(matchesFilters(second, { query: "", tags: ["乳腺癌", "免疫治疗"] })).toBe(false); // 断言缺一排除；参数业务=AND 语义，范围=FilterState，默认=无，影响=避免 OR 误实现。
    expect(collectTags([first, second])).toEqual(["临床研究", "免疫治疗", "乳腺癌"]); // 断言去重排序；参数业务=QuickPick 标签，范围=条目数组，默认=无，影响=验证中文排序稳定。
  });

  it("关闭无 PDF 显示时仅保留具有 application/pdf 子附件的文献", () => { // 定义附件过滤；业务=验证 showItemsWithoutPdf，范围=同步回调，默认=无，影响=不访问文件。
    const withPdf = makeItem("WITHPDF1", { title: "有 PDF" }); // 构造有附件文献；参数业务=保留候选，范围=覆盖字段，默认=无，影响=内存对象。
    const withoutPdf = makeItem("NOPDF001", { title: "无 PDF" }); // 构造无附件文献；参数业务=过滤候选，范围=覆盖字段，默认=无，影响=内存对象。
    const attachment = makePdf("PDF00001", withPdf.key); // 构造 PDF；参数业务=建立父子关系，范围=key/parent，默认文件名，影响=内存对象。
    const attachments = new Map<string, readonly ZoteroItem[]>([[withPdf.key, [attachment]]]); // 建立索引；参数业务=模拟仓库附件映射，范围=Map，默认=无，影响=O(1) 检查。
    const result = filteredItems([withoutPdf, withPdf], { query: "", tags: [] }, attachments, false, "titleAsc"); // 执行过滤；参数业务=关闭无 PDF，范围=模型参数，默认=无，影响=预期只剩一项。
    expect(result.map(itemTitle)).toEqual(["有 PDF"]); // 断言结果；参数业务=比较可见标题，范围=字符串数组，默认=无，影响=验证 MIME 精确筛选。
  });

  it("年份降序将无年份置后且同年按中文标题排序", () => { // 定义排序用例；业务=匹配默认 yearDesc，范围=同步回调，默认=无，影响=不访问 API。
    const unknown = makeItem("YEAR0000", { title: "无年份", date: "" }); // 构造无年份；参数业务=末尾验证，范围=覆盖字段，默认=无，影响=内存对象。
    const older = makeItem("YEAR2024", { title: "旧文献", date: "2024" }); // 构造旧年份；参数业务=降序验证，范围=覆盖字段，默认=无，影响=内存对象。
    const sameB = makeItem("YEAR25B1", { title: "肿瘤免疫", date: "2025" }); // 构造同年B；参数业务=标题次序，范围=覆盖字段，默认=无，影响=内存对象。
    const sameA = makeItem("YEAR25A1", { title: "乳腺癌", date: "2025" }); // 构造同年A；参数业务=标题次序，范围=覆盖字段，默认=无，影响=内存对象。
    expect(sortItems([unknown, older, sameB, sameA], "yearDesc").map(itemTitle)).toEqual(["乳腺癌", "肿瘤免疫", "旧文献", "无年份"]); // 断言完整顺序；参数业务=年份和标题双关键字，范围=字符串数组，默认=无，影响=验证稳定浏览顺序。
  });
});
