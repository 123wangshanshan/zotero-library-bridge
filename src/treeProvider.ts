// treeProvider.ts | 将 Zotero 文献集、虚拟目录和文献呈现为 VS Code兼容 TreeView | Codex | 2026-07-26
import * as vscode from "vscode"; // 引入扩展宿主 API；业务=创建树节点和事件，范围=VS Code兼容 API，默认=无，影响=仅在扩展宿主运行。
import { isPdfAttachment } from "./attachmentModel"; // 引入 PDF 识别函数；业务=悬停提示区分总附件与 PDF，范围=内部纯函数，默认=无，影响=非 PDF 也计入总数。
import { creatorText, itemOriginalTitle, itemPublication, itemTitle, itemTranslatedTitle, itemYear } from "./libraryModel"; // 引入展示函数；业务=统一中文主标题、英文原文及其他元数据，范围=内部模块，默认=无，影响=树与详情口径一致。
import type { LibraryRepository } from "./libraryRepository"; // 引入仓库类型；业务=读取文库状态，范围=类型导入，默认=无，影响=运行时由构造参数注入。
import type { FilterState, SortMode, ZoteroCollection, ZoteroItem } from "./types"; // 引入数据类型；业务=约束节点与筛选，范围=类型导入，默认=无，影响=编译期安全。

export interface TreePreferences {
  showItemsWithoutPdf: boolean;
  sortMode: SortMode;
}

export type VirtualKind = "all" | "recent" | "unfiled" | "filtered";

export type ZoteroTreeNode =
  | { kind: "root"; id: string }
  | { kind: "status"; id: string; label: string; description?: string; icon: string }
  | { kind: "virtual"; id: string; virtualKind: VirtualKind; label: string; description?: string }
  | { kind: "collection"; id: string; collection: ZoteroCollection }
  | { kind: "item"; id: string; item: ZoteroItem; parentId: string };

export class ZoteroTreeProvider implements vscode.TreeDataProvider<ZoteroTreeNode> {
  private readonly changeEmitter = new vscode.EventEmitter<ZoteroTreeNode | undefined | null | void>(); // 创建刷新事件；业务=通知当前编辑器重取节点，范围=TreeDataProvider 事件，默认=无，影响=不重建扩展实例。
  public readonly onDidChangeTreeData = this.changeEmitter.event; // 暴露刷新事件；业务=满足 TreeDataProvider 接口，范围=vscode.Event，默认=无，影响=宿主监听后刷新。
  private filters: FilterState = { query: "", tags: [] };

  public constructor( // 业务目标=把仓库映射为树；关键参数与默认=repository 必填、preferences 动态读取；替换示例=测试可传固定偏好回调。
    private readonly repository: LibraryRepository, // 业务=文库数据源，范围=LibraryRepository，默认=无，影响=所有节点来自同一快照。
    private readonly preferences: () => TreePreferences // 业务=实时读取排序和 PDF 开关，范围=无参函数，默认=无，影响=设置变更后无需重建 provider。
  ) {
    this.repository.onDidChange(() => this.refresh()); // 监听仓库；参数业务=在线刷新后重绘，范围=回调，默认=无，影响=每个仓库变化触发一次树刷新。
  }

  public refresh(): void {
    this.changeEmitter.fire(); // 发出全树刷新；参数=无，默认=无，影响=当前编辑器重新调用 getChildren/getTreeItem。
  }

  public get filterState(): Readonly<FilterState> {
    return this.filters; // 返回只读筛选；业务=命令预填当前条件，范围=FilterState，默认=空，影响=调用方不能通过类型直接修改。
  }

  public setSearch(query: string): void {
    this.filters = { ...this.filters, query: query.trim() }; // 更新查询；业务=保留标签条件，范围=字符串，默认=""，影响=连续短语搜索立即生效。
    this.refresh(); // 刷新树；参数=无，默认=无，影响=显示筛选结果虚拟目录。
  }

  public setTags(tags: string[]): void {
    this.filters = { ...this.filters, tags: [...tags] }; // 更新标签；业务=保留文本查询，范围=字符串数组，默认=[]，影响=采用 AND 逻辑。
    this.refresh(); // 刷新树；参数=无，默认=无，影响=目录和虚拟结果同时过滤。
  }

  public clearFilters(): void {
    this.filters = { query: "", tags: [] }; // 清空条件；业务=恢复完整文库，范围=固定空状态，默认=无，影响=移除筛选结果虚拟目录。
    this.refresh(); // 刷新树；参数=无，默认=无，影响=立即恢复所有条目。
  }

  public hasFilters(): boolean {
    return this.filters.query.length > 0 || this.filters.tags.length > 0; // 判断筛选状态；业务=控制清除按钮和结果节点，范围=布尔值，默认=false，影响=不改变数据。
  }

  public getTreeItem(element: ZoteroTreeNode): vscode.TreeItem {
    if (element.kind === "root") {
      const item = new vscode.TreeItem("我的文库", vscode.TreeItemCollapsibleState.Expanded); // 创建根节点；参数业务=显示个人库，范围=标签/展开状态，默认=Collapsed，影响=首次进入直接看到目录。
      item.id = element.id; // 设置稳定 ID；业务=保持展开状态，范围=字符串，默认=自动，影响=刷新后根节点不抖动。
      item.iconPath = new vscode.ThemeIcon("library"); // 使用主题图标；参数业务=适配深浅主题，范围=Codicon ID，默认=无，影响=不引入彩色资源。
      item.description = `${this.repository.allItems.length} 篇`; // 显示条目数；业务=快速核对库规模，范围=字符串，默认=无，影响=当前基线应为261。
      item.tooltip = this.repository.state.connected ? "Zotero 本地 API 已连接" : `离线缓存${this.repository.state.lastError ? `：${this.repository.state.lastError}` : ""}`; // 显示连接状态；业务=不占用树行，范围=字符串，默认=缓存状态，影响=便于诊断。
      return item; // 返回根节点；业务=交给当前编辑器渲染，范围=TreeItem，默认=无，影响=无命令绑定。
    }

    if (element.kind === "status") {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.None); // 创建状态节点；参数业务=展示离线或筛选信息，范围=标签/不可展开，默认=无，影响=不参与详情选择。
      item.id = element.id; // 设置稳定 ID；业务=避免状态行闪烁，范围=字符串，默认=自动，影响=刷新保持选择。
      item.description = element.description; // 设置状态补充；业务=显示错误摘要，范围=字符串/undefined，默认=undefined，影响=长文本不占主标签。
      item.iconPath = new vscode.ThemeIcon(element.icon); // 设置主题图标；参数业务=区分 warning/info，范围=Codicon ID，默认=无，影响=随主题着色。
      item.contextValue = "zoteroStatus"; // 设置上下文；业务=避免显示文献菜单，范围=固定字符串，默认=无，影响=菜单 when 条件不会命中。
      return item; // 返回状态节点；业务=渲染提示，范围=TreeItem，默认=无，影响=无命令。
    }

    if (element.kind === "virtual") {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.Collapsed); // 创建虚拟目录；参数业务=全部/最近/未分类/筛选结果，范围=标签/折叠，默认=Collapsed，影响=避免启动渲染数百条。
      item.id = element.id; // 设置稳定 ID；业务=刷新保留展开，范围=字符串，默认=自动，影响=四类节点互不冲突。
      item.description = element.description; // 显示命中数；业务=筛选前预览规模，范围=字符串，默认=undefined，影响=不额外展开计算。
      item.iconPath = new vscode.ThemeIcon(element.virtualKind === "recent" ? "history" : element.virtualKind === "unfiled" ? "archive" : element.virtualKind === "filtered" ? "filter" : "references"); // 选择图标；参数业务=区分虚拟语义，范围=Codicon ID，默认=references，影响=不改变数据。
      item.contextValue = "zoteroVirtual"; // 设置上下文；业务=不显示文献操作，范围=固定字符串，默认=无，影响=菜单隔离。
      return item; // 返回虚拟节点；业务=渲染目录，范围=TreeItem，默认=无，影响=展开时再生成条目节点。
    }

    if (element.kind === "collection") {
      const item = new vscode.TreeItem(element.collection.data.name, vscode.TreeItemCollapsibleState.Collapsed); // 创建文献集节点；参数业务=呈现 Zotero 目录，范围=原始名称/折叠，默认=Collapsed，影响=支持任意嵌套。
      item.id = element.id; // 设置集合 ID；业务=刷新保留展开，范围=collection key，默认=自动，影响=目录重命名不改变身份。
      item.description = typeof element.collection.meta.numItems === "number" ? `${element.collection.meta.numItems} 项` : undefined; // 显示 Zotero 统计；业务=核对目录规模，范围=数字/undefined，默认=undefined，影响=不触发额外请求。
      item.iconPath = new vscode.ThemeIcon("folder-library"); // 使用目录图标；参数业务=表明文献集，范围=Codicon ID，默认=无，影响=适配主题。
      item.contextValue = "zoteroCollection"; // 设置上下文；业务=隔离文献菜单，范围=固定字符串，默认=无，影响=不显示打开附件。
      item.tooltip = element.collection.data.name; // 显示完整名称；业务=窄侧栏可读，范围=字符串，默认=无，影响=悬停可见未截断文本。
      return item; // 返回集合节点；业务=渲染多级目录，范围=TreeItem，默认=无，影响=无点击命令。
    }

    const title = itemTitle(element.item); // 读取标题；业务=文献主标签，范围=非空字符串，默认=无标题，影响=翻译存在时优先显示中文。
    const year = itemYear(element.item); // 读取年份；业务=树描述，范围=四位年份/空，默认=""，影响=无年份不显示占位。
    const publication = itemPublication(element.item); // 读取期刊；业务=树描述，范围=字符串，默认=""，影响=完整刊名优先。
    const description = [year, publication].filter(Boolean).join(" · "); // 拼接描述；参数业务=紧凑展示，范围=字符串数组，默认=""，影响=不遮挡标题。
    const item = new vscode.TreeItem(title, vscode.TreeItemCollapsibleState.None); // 创建文献节点；参数业务=单击只选中详情，范围=标题/不可展开，默认=无，影响=未绑定 command 因此不会直接打开。
    item.id = element.id; // 设置节点 ID；业务=允许同一文献在多个目录重复，范围=父节点+item key，默认=自动，影响=不同目录选择互不覆盖。
    item.description = description || undefined; // 设置描述；业务=显示年份期刊，范围=字符串/undefined，默认=undefined，影响=缺失时不留空点。
    item.iconPath = new vscode.ThemeIcon("book"); // 使用文献图标；参数业务=与目录区分，范围=Codicon ID，默认=无，影响=主题自适应。
    item.contextValue = "zoteroItem"; // 设置上下文；业务=启用附件/Zotero/DOI 菜单，范围=固定字符串，默认=无，影响=package when 条件命中。
    item.tooltip = this.createItemTooltip(element.item); // 生成完整提示；参数业务=窄侧栏查看元数据，范围=ZoteroItem，默认=无，影响=不发网络请求。
    return item; // 返回文献节点；业务=供树渲染与选择，范围=TreeItem，默认=无，影响=详情由 selection 事件更新。
  }

  public async getChildren(element?: ZoteroTreeNode): Promise<ZoteroTreeNode[]> {
    if (!element) {
      return this.repository.hasData ? [{ kind: "root", id: "root:personal" }] : []; // 返回根；业务=有缓存或在线数据才显示，范围=单节点/空，默认=[]，影响=无数据时触发 viewsWelcome。
    }

    if (element.kind === "root") {
      const nodes: ZoteroTreeNode[] = []; // 创建根子节点；业务=组合状态、虚拟目录和顶级集合，范围=节点数组，默认=[]，影响=顺序即界面顺序。
      if (!this.repository.state.connected) {
        nodes.push({ kind: "status", id: "status:offline", label: "当前使用离线缓存", description: this.repository.state.lastError, icon: "warning" }); // 添加离线提示；参数业务=明确数据来源，范围=状态节点，默认=无，影响=不阻止浏览缓存。
      }
      if (this.hasFilters()) {
        const count = this.getVirtualItems("filtered").length; // 计算筛选数；业务=显示命中规模，范围=非负整数，默认=0，影响=单次 O(n)。
        nodes.push({ kind: "virtual", id: "virtual:filtered", virtualKind: "filtered", label: "筛选结果", description: `${count} 篇` }); // 添加筛选目录；参数业务=集中查看跨目录结果，范围=节点，默认=无，影响=文献仍在原目录按条件过滤。
      }
      nodes.push({ kind: "virtual", id: "virtual:all", virtualKind: "all", label: "全部文献", description: `${this.getVirtualItems("all").length} 篇` }); // 添加全部；参数业务=全库入口，范围=虚拟节点，默认=无，影响=受当前筛选条件约束。
      nodes.push({ kind: "virtual", id: "virtual:recent", virtualKind: "recent", label: "最近添加", description: `${this.getVirtualItems("recent").length} 篇` }); // 添加最近；参数业务=显示最多50篇，范围=虚拟节点，默认=无，影响=按 dateAdded 降序。
      nodes.push({ kind: "virtual", id: "virtual:unfiled", virtualKind: "unfiled", label: "未分类文献", description: `${this.getVirtualItems("unfiled").length} 篇` }); // 添加未分类；参数业务=发现未入文献集条目，范围=虚拟节点，默认=无，影响=collections 为空才进入。
      nodes.push(...this.repository.getTopCollections().map((collection) => ({ kind: "collection" as const, id: `collection:${collection.key}`, collection }))); // 添加顶级集合；参数业务=保持 Zotero 层级，范围=集合映射，默认=[]，影响=集合排序已由模型处理。
      return nodes; // 返回根子节点；业务=渲染完整导航，范围=节点数组，默认=[]，影响=状态始终排首位。
    }

    if (element.kind === "collection") {
      const collectionNodes = this.repository.getChildCollections(element.collection.key).map((collection) => ({ kind: "collection" as const, id: `collection:${collection.key}`, collection })); // 构造子文献集；参数业务=目录优先展示，范围=集合数组，默认=[]，影响=任意深度递归。
      const itemNodes = this.repository.getItemsForCollection(element.collection.key, this.filters, this.preferences().showItemsWithoutPdf, this.preferences().sortMode).map((item) => ({ kind: "item" as const, id: `item:${element.id}:${item.key}`, item, parentId: element.id })); // 构造直接文献；参数业务=不冒泡子集条目，范围=过滤排序数组，默认=[]，影响=同一 item 可在不同 collection 生成不同 ID。
      return [...collectionNodes, ...itemNodes]; // 合并子节点；业务=目录先于文献，范围=节点数组，默认=[]，影响=符合 Zotero 导航习惯。
    }

    if (element.kind === "virtual") {
      return this.getVirtualItems(element.virtualKind).map((item) => ({ kind: "item" as const, id: `item:${element.id}:${item.key}`, item, parentId: element.id })); // 返回虚拟文献；参数业务=按统一过滤排序，范围=条目映射，默认=[]，影响=节点 ID 在虚拟目录内唯一。
    }

    return []; // 叶节点无子项；业务=文献和状态不可展开，范围=空数组，默认=[]，影响=TreeView 不显示展开箭头。
  }

  private getVirtualItems(kind: VirtualKind): ZoteroItem[] {
    return this.repository.getVirtualItems(kind, this.filters, this.preferences().showItemsWithoutPdf, this.preferences().sortMode); // 委托仓库；参数业务=统一虚拟目录语义，范围=类型/筛选/偏好，默认=无，影响=返回新数组。
  }

  private createItemTooltip(item: ZoteroItem): vscode.MarkdownString {
    const tooltip = new vscode.MarkdownString(undefined, true); // 创建可信度受控的提示；参数业务=支持换行，范围=MarkdownString，默认=空，影响=isTrusted 未启用命令。
    tooltip.supportHtml = false; // 禁止 HTML；业务=避免 Zotero 字段注入，范围=true/false，默认=false，影响=只渲染 Markdown 文本。
    tooltip.appendMarkdown(`**${this.escapeMarkdown(itemTitle(item))}**\n\n`); // 添加标题；参数业务=突出文献名，范围=转义文本，默认=无，影响=不会执行 Markdown 特殊字符。
    const translatedTitle = itemTranslatedTitle(item); // 读取译题；业务=判断主标题是否为中文翻译，范围=字符串，默认=""，影响=有翻译时追加原文。
    const originalTitle = itemOriginalTitle(item); // 读取原题；业务=悬停时保留英文核对，范围=字符串，默认=无标题，影响=不改变树主标签。
    if (translatedTitle && translatedTitle !== originalTitle) {
      tooltip.appendMarkdown(`原文：${this.escapeMarkdown(originalTitle)}\n\n`); // 添加原文题名；参数业务=双语核对，范围=转义文本，默认=无，影响=只在译题与原文不同时显示。
    }
    const author = creatorText(item); // 获取作者；业务=提示详情，范围=字符串，默认=""，影响=无作者时跳过。
    if (author) {
      tooltip.appendMarkdown(`作者：${this.escapeMarkdown(author)}\n\n`); // 添加作者；参数业务=完整作者列表，范围=转义文本，默认=无，影响=窄侧栏悬停可读。
    }
    const publication = itemPublication(item); // 获取期刊；业务=提示详情，范围=字符串，默认=""，影响=无期刊时跳过。
    if (publication) {
      tooltip.appendMarkdown(`期刊：${this.escapeMarkdown(publication)}\n\n`); // 添加期刊；参数业务=显示来源，范围=转义文本，默认=无，影响=不占树行。
    }
    if (item.data.DOI) {
      tooltip.appendMarkdown(`DOI：${this.escapeMarkdown(item.data.DOI)}\n\n`); // 添加 DOI；参数业务=唯一标识核对，范围=转义文本，默认=无，影响=不自动生成链接。
    }
    const attachments = this.repository.getAttachments(item.key); // 读取附件；业务=悬停显示全部格式总数，范围=附件数组，默认=[]，影响=使用已加载索引不发请求。
    const pdfCount = attachments.filter(isPdfAttachment).length; // 统计 PDF；业务=保留论文阅读预判，范围=非负整数，默认=0，影响=其他格式仍计入总数。
    tooltip.appendMarkdown(`附件：${attachments.length} 个${pdfCount > 0 ? `（其中 PDF ${pdfCount} 个）` : ""}`); // 添加附件数量；参数业务=同时显示总数和 PDF 数，范围=Markdown文本，默认=0个，影响=打开前即可判断。
    return tooltip; // 返回提示；业务=TreeItem 渲染，范围=MarkdownString，默认=无，影响=无网络请求。
  }

  private escapeMarkdown(value: string): string {
    return value.replace(/[\\`*_{}[\]()#+\-.!|>]/gu, "\\$&"); // 转义 Markdown；参数业务=显示 Zotero 原始文本，范围=任意字符串，默认=无，影响=特殊字符不改变格式。
  }
}

export function itemFromTreeArgument(argument: ZoteroTreeNode | ZoteroItem | undefined): ZoteroItem | undefined {
  if (!argument) {
    return undefined; // 无参数；业务=命令可由命令面板触发，范围=undefined，默认=无，影响=调用方再读取当前详情。
  }
  if ("kind" in argument) {
    return argument.kind === "item" ? argument.item : undefined; // 从树节点提取；业务=上下文菜单传节点，范围=联合类型，默认=undefined，影响=非文献节点不误操作。
  }
  return argument; // 直接返回文献；业务=详情视图命令可传 item，范围=ZoteroItem，默认=无，影响=无需二次查找。
}
