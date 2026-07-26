// libraryModel.ts | 构建文献层级并执行排序、全文搜索和标签筛选 | Codex | 2026-07-26
import type { FilterState, SortMode, ZoteroCollection, ZoteroCreator, ZoteroItem } from "./types"; // 引入纯数据类型；业务=保持模型可脱离 Antigravity 测试，范围=类型导入，默认=无，影响=运行时零依赖。

export function displayCreator(creator: ZoteroCreator): string {
  const corporateName = creator.name?.trim(); // 读取机构作者；业务=优先显示单字段作者，范围=字符串/undefined，默认=undefined，影响=机构名不会被拆分。
  if (corporateName) {
    return corporateName; // 返回机构名；业务=形成作者文本，范围=非空字符串，默认=无，影响=跳过个人姓名拼接。
  }
  return [creator.firstName, creator.lastName].filter(Boolean).join(" ").trim(); // 拼接个人姓名；参数业务=去除缺失字段，范围=名字数组，默认=[]，影响=中文/英文姓名均保留原顺序。
}

export function creatorText(item: ZoteroItem): string {
  return (item.data.creators ?? []).map(displayCreator).filter(Boolean).join("; "); // 汇总作者；参数业务=搜索和详情展示，范围=作者数组，默认=[]，影响=作者间用分号分隔。
}

export function itemYear(item: ZoteroItem): string {
  const source = item.meta.parsedDate || item.data.date || ""; // 选择日期来源；业务=优先 Zotero 解析日期，范围=字符串，默认=""，影响=减少复杂日期误判。
  const match = source.match(/\b(18|19|20|21)\d{2}\b/u); // 提取四位年份；参数业务=覆盖常见文献年代，范围=1800–2199，默认=无匹配，影响=无法识别时显示“无年份”。
  return match?.[0] ?? ""; // 返回年份；业务=排序与展示，范围=四位数字或空串，默认=""，影响=空年份排到有年份之后。
}

export function extraField(item: ZoteroItem, fieldName: string): string {
  const extra = typeof item.data.extra === "string" ? item.data.extra : ""; // 读取 Extra；业务=访问翻译插件写入的键值，范围=字符串/其他 API 值，默认=""，影响=非字符串不会误解析。
  const expectedName = fieldName.trim().toLocaleLowerCase(); // 规范目标字段；业务=兼容字段名大小写，范围=非空字段名，默认=""，影响=仅比较冒号左侧名称。
  for (const line of extra.split(/\r?\n/u)) {
    const separatorIndex = line.indexOf(":"); // 查找键值分隔符；业务=允许译文正文继续包含冒号，范围=-1 或字符位置，默认=-1，影响=只切分第一个冒号。
    if (separatorIndex < 0) {
      continue; // 跳过普通 Extra 文本；业务=避免无键内容误命中，范围=当前行，默认=无，影响=继续检查后续行。
    }
    const actualName = line.slice(0, separatorIndex).trim().toLocaleLowerCase(); // 读取字段名；业务=忽略冒号前空格，范围=字符串，默认=""，影响=兼容 Zotero 插件格式差异。
    if (actualName === expectedName) {
      return line.slice(separatorIndex + 1).trim(); // 返回字段值；业务=保留译文中的后续冒号，范围=单行文本，默认=""，影响=与 Zotero 翻译插件当前存储格式一致。
    }
  }
  return ""; // 字段不存在；业务=触发原文回退，范围=空字符串，默认=""，影响=未翻译文献保持原显示。
}

export function itemTranslatedTitle(item: ZoteroItem): string {
  return extraField(item, "titleTranslation"); // 读取译题；参数业务=同步 Zotero PDF Translate 等插件结果，范围=Extra 单行字段，默认=""，影响=存在时作为中文主标题。
}

export function itemOriginalTitle(item: ZoteroItem): string {
  return item.data.title?.trim() || item.data.filename?.trim() || "无标题"; // 读取原始标题；业务=保留 Zotero API 的 title，范围=标题/文件名，默认=无标题，影响=英文检索和详情原文继续可用。
}

export function itemTitle(item: ZoteroItem): string {
  return itemTranslatedTitle(item) || itemOriginalTitle(item); // 选择可见标题；业务=中文译题优先且自动回退原文，范围=字符串，默认=原始标题，影响=树、排序和详情与 Zotero 中文界面一致。
}

export function itemTranslatedAbstract(item: ZoteroItem): string {
  return extraField(item, "abstractTranslation"); // 读取译文摘要；参数业务=同步翻译插件结果，范围=Extra 单行字段，默认=""，影响=存在时详情优先显示中文。
}

export function itemOriginalAbstract(item: ZoteroItem): string {
  return item.data.abstractNote?.trim() || ""; // 读取原始摘要；业务=保留 API abstractNote，范围=字符串，默认=""，影响=可在详情展开并参与英文检索。
}

export function itemAbstract(item: ZoteroItem): string {
  return itemTranslatedAbstract(item) || itemOriginalAbstract(item); // 选择可见摘要；业务=中文优先且未翻译自动回退，范围=字符串，默认=""，影响=不会生成或修改翻译。
}

export function itemPublication(item: ZoteroItem): string {
  return item.data.publicationTitle?.trim() || item.data.journalAbbreviation?.trim() || ""; // 选择期刊名；业务=详情和树描述，范围=字符串，默认=""，影响=优先显示完整刊名。
}

export function normalizeSearchText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, " ").trim(); // 规范检索文本；参数业务=统一全半角和大小写，范围=任意 Unicode，默认=无，影响=提高中英文召回率。
}

export function searchableText(item: ZoteroItem): string {
  const tags = (item.data.tags ?? []).map((tag) => tag.tag).join(" "); // 汇总标签；参数业务=允许标签被普通搜索命中，范围=标签数组，默认=[]，影响=标签文本加入索引一次。
  const values = [itemTranslatedTitle(item), itemOriginalTitle(item), itemTranslatedAbstract(item), itemOriginalAbstract(item), creatorText(item), itemYear(item), itemPublication(item), item.data.DOI ?? "", item.data.url ?? "", tags]; // 组合字段；业务=中英文标题与摘要均可检索，范围=字符串数组，默认=空字段，影响=261条规模下增加索引文本但不增加网络请求。
  return normalizeSearchText(values.join(" ")); // 生成索引文本；参数业务=一次规范全部字段，范围=字符串，默认=无，影响=后续查询只需 includes。
}

export function hasPdfAttachment(item: ZoteroItem, attachmentsByParent: ReadonlyMap<string, readonly ZoteroItem[]>): boolean {
  const attachments = attachmentsByParent.get(item.key) ?? []; // 读取子附件；业务=判断 PDF 可用性，范围=附件数组，默认=[]，影响=未索引附件视为无 PDF。
  return attachments.some((attachment) => attachment.data.contentType === "application/pdf"); // 检查 MIME；参数业务=精确过滤 PDF，范围=布尔值，默认=false，影响=网页快照不会误判。
}

export function matchesFilters(item: ZoteroItem, filters: FilterState): boolean {
  const normalizedQuery = normalizeSearchText(filters.query); // 规范查询；参数业务=与索引同规则比较，范围=字符串，默认=""，影响=空查询命中全部。
  const matchesQuery = normalizedQuery.length === 0 || searchableText(item).includes(normalizedQuery); // 执行全文匹配；参数业务=判断检索命中，范围=布尔值，默认=true，影响=采用连续短语匹配。
  const itemTags = new Set((item.data.tags ?? []).map((tag) => normalizeSearchText(tag.tag))); // 建立标签集合；参数业务=O(1) 检查，范围=规范标签，默认=空集合，影响=同名标签去重。
  const matchesTags = filters.tags.every((tag) => itemTags.has(normalizeSearchText(tag))); // 执行 AND 筛选；参数业务=全部选中标签必须存在，范围=布尔值，默认=true，影响=标签越多结果越少。
  return matchesQuery && matchesTags; // 合并条件；业务=形成最终命中，范围=布尔值，默认=无，影响=搜索与标签同时生效。
}

export function sortItems(items: readonly ZoteroItem[], mode: SortMode): ZoteroItem[] {
  const copy = [...items]; // 复制数组；业务=避免修改仓库原始顺序，范围=ZoteroItem[]，默认=[]，影响=额外 O(n) 内存。
  const titleCompare = (left: ZoteroItem, right: ZoteroItem): number => itemTitle(left).localeCompare(itemTitle(right), "zh-CN", { sensitivity: "base" }); // 定义标题比较；参数业务=中文优先且忽略大小写，范围=两个条目，默认=无，影响=同年排序稳定可读。

  copy.sort((left, right) => { // 执行排序；参数业务=按用户配置重排，范围=比较函数，默认=无，影响=O(n log n)。
    if (mode === "titleAsc") {
      return titleCompare(left, right); // 标题升序；业务=字母/汉字浏览，范围=整数，默认=无，影响=完全忽略日期。
    }
    if (mode === "dateAddedDesc") {
      return (right.data.dateAdded ?? "").localeCompare(left.data.dateAdded ?? "") || titleCompare(left, right); // 添加时间降序；参数业务=最新导入优先，范围=ISO 日期，默认=""，影响=同时间按标题。
    }
    if (mode === "dateModifiedDesc") {
      return (right.data.dateModified ?? "").localeCompare(left.data.dateModified ?? "") || titleCompare(left, right); // 修改时间降序；参数业务=最近维护优先，范围=ISO 日期，默认=""，影响=同时间按标题。
    }
    const yearDifference = Number(itemYear(right) || 0) - Number(itemYear(left) || 0); // 计算年份差；业务=年份降序，范围=整数，默认=0，影响=无年份排在末尾。
    return yearDifference || titleCompare(left, right); // 年份相同按标题；业务=稳定排序，范围=整数，默认=无，影响=避免列表抖动。
  });

  return copy; // 返回新数组；业务=供树和搜索展示，范围=ZoteroItem[]，默认=[]，影响=仓库状态保持不变。
}

export function filteredItems( // 业务目标=统一执行 PDF、文本、标签和排序；关键参数与默认=showWithoutPdf 默认由配置传入；替换示例=搜索结果与目录列表共用。
  items: readonly ZoteroItem[], // 业务=候选文献，范围=顶层条目数组，默认=[]，影响=决定最大结果集。
  filters: FilterState, // 业务=文本与标签条件，范围=FilterState，默认=空条件，影响=AND 组合减少结果。
  attachmentsByParent: ReadonlyMap<string, readonly ZoteroItem[]>, // 业务=PDF 索引，范围=父条目到附件，默认=空映射，影响=关闭无 PDF 显示时使用。
  showWithoutPdf: boolean, // 业务=控制无 PDF 文献，范围=true/false，默认=true，影响=false 时过滤纯元数据条目。
  sortMode: SortMode // 业务=排序方式，范围=四个枚举值，默认=yearDesc，影响=只改变顺序不改变条目。
): ZoteroItem[] {
  const matched = items.filter((item) => (showWithoutPdf || hasPdfAttachment(item, attachmentsByParent)) && matchesFilters(item, filters)); // 执行过滤；参数业务=同时应用全部条件，范围=条目谓词，默认=无，影响=单次 O(n)。
  return sortItems(matched, sortMode); // 排序命中项；参数业务=提供稳定展示，范围=数组和枚举，默认=无，影响=返回新数组。
}

export function buildCollectionChildren(collections: readonly ZoteroCollection[]): Map<string, ZoteroCollection[]> {
  const children = new Map<string, ZoteroCollection[]>(); // 创建父子映射；业务=支持任意层级，范围=Map，默认=空，影响=O(n) 空间。
  for (const collection of collections) {
    const parentKey = collection.data.parentCollection || "__root__"; // 规范根键；业务=把 false 转为固定键，范围=collection key，默认=__root__，影响=顶级目录集中展示。
    const siblings = children.get(parentKey) ?? []; // 读取同级目录；业务=累加子节点，范围=数组，默认=[]，影响=首次出现创建数组。
    siblings.push(collection); // 添加目录；参数业务=保留全部文献集，范围=ZoteroCollection，默认=无，影响=同一目录只加入一次。
    children.set(parentKey, siblings); // 写回映射；参数业务=保存层级，范围=键和数组，默认=无，影响=后续 O(1) 查询。
  }
  for (const siblings of children.values()) {
    siblings.sort((left, right) => left.data.name.localeCompare(right.data.name, "zh-CN", { sensitivity: "base" })); // 排序同级目录；参数业务=中文可读，范围=集合数组，默认=无，影响=不改变父子关系。
  }
  return children; // 返回映射；业务=供树按需取子目录，范围=Map，默认=无，影响=只读使用。
}

export function collectTags(items: readonly ZoteroItem[]): string[] {
  const tags = new Set<string>(); // 创建标签集合；业务=去重 QuickPick 选项，范围=字符串集合，默认=空，影响=标签数决定内存。
  for (const item of items) {
    for (const tag of item.data.tags ?? []) {
      if (tag.tag.trim()) {
        tags.add(tag.tag.trim()); // 收集非空标签；参数业务=保留 Zotero 原始大小写，范围=字符串，默认=无，影响=同名精确去重。
      }
    }
  }
  return [...tags].sort((left, right) => left.localeCompare(right, "zh-CN", { sensitivity: "base" })); // 返回排序标签；参数业务=便于查找，范围=字符串数组，默认=[]，影响=仅改变展示顺序。
}
