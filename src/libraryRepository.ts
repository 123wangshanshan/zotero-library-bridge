// libraryRepository.ts | 原子加载 Zotero 文库、附件索引与条目子项并维护连接状态 | Codex | 2026-07-26
import { buildCollectionChildren, collectTags, filteredItems } from "./libraryModel"; // 引入纯模型函数；业务=复用层级和筛选规则，范围=内部模块，默认=无，影响=仓库不依赖 UI。
import type { FilterState, LibrarySnapshot, LibraryState, SortMode, ZoteroCollection, ZoteroItem } from "./types"; // 引入数据契约；业务=约束仓库输入输出，范围=类型导入，默认=无，影响=运行时零依赖。
import { ZoteroLocalApiClient } from "./zoteroApi"; // 引入 API 客户端；业务=读取本机 Zotero，范围=loopback GET，默认=无，影响=所有在线数据由此进入。

export type RepositoryListener = () => void;

export class LibraryRepository {
  private collections: ZoteroCollection[] = [];
  private items: ZoteroItem[] = [];
  private attachments: ZoteroItem[] = [];
  private attachmentPaths: Record<string, string> = {};
  private collectionsByParent = new Map<string, ZoteroCollection[]>();
  private attachmentsByParent = new Map<string, ZoteroItem[]>();
  private childCache = new Map<string, ZoteroItem[]>();
  private readonly listeners = new Set<RepositoryListener>();
  private currentState: LibraryState = { libraryVersion: 0, connected: false, source: "none" };

  public constructor(private readonly api: ZoteroLocalApiClient) {}

  public onDidChange(listener: RepositoryListener): () => void {
    this.listeners.add(listener); // 注册监听器；参数业务=通知树和详情刷新，范围=函数，默认=无，影响=每次状态变化调用一次。
    return () => this.listeners.delete(listener); // 返回注销函数；参数业务=扩展释放资源，范围=闭包，默认=无，影响=防止重复监听和内存泄漏。
  }

  public get state(): Readonly<LibraryState> {
    return this.currentState; // 返回只读状态；业务=界面判断在线/缓存，范围=LibraryState，默认=初始 none，影响=调用方不能替换内部引用类型约束。
  }

  public get hasData(): boolean {
    return this.collections.length > 0 || this.items.length > 0; // 判断可展示数据；业务=控制欢迎视图，范围=布尔值，默认=false，影响=空文库仍显示欢迎提示。
  }

  public get allItems(): readonly ZoteroItem[] {
    return this.items; // 暴露只读条目；业务=搜索与标签选项，范围=顶层条目，默认=[]，影响=不包含附件和笔记。
  }

  public get allTags(): string[] {
    return collectTags(this.items); // 计算去重标签；参数业务=构建筛选选项，范围=顶层条目，默认=[]，影响=每次调用 O(n)。
  }

  public hydrate(snapshot: LibrarySnapshot, source: "cache" | "live"): void {
    this.collections = snapshot.collections; // 替换集合；业务=采用完整快照，范围=数组，默认=[]，影响=旧集合一次性失效。
    this.items = snapshot.items; // 替换文献；业务=采用完整快照，范围=数组，默认=[]，影响=树不会看到半刷新数据。
    this.attachments = snapshot.attachments; // 替换附件索引；业务=显示全部文件类型并判断 PDF，范围=附件数组，默认=[]，影响=无须逐篇请求。
    this.attachmentPaths = snapshot.attachmentPaths ?? {}; // 恢复已解析路径；业务=离线打开 PDF，范围=键值表，默认={}，影响=只缓存曾成功解析的路径。
    this.collectionsByParent = buildCollectionChildren(this.collections); // 重建目录映射；参数业务=支持多级树，范围=集合数组，默认=[]，影响=一次 O(n)。
    this.attachmentsByParent = this.indexAttachments(this.attachments); // 重建附件映射；参数业务=O(1) 查询全部附件，范围=附件数组，默认=[]，影响=一次 O(n)。
    this.childCache.clear(); // 清除旧子项；业务=避免笔记/批注版本过期，范围=当前 Map，默认=空，影响=下次选择文献重新请求。
    this.currentState = { libraryVersion: snapshot.libraryVersion, loadedAt: snapshot.savedAt, connected: source === "live", source }; // 更新状态；业务=标识缓存或在线，范围=LibraryState，默认=无，影响=界面显示准确来源。
    this.emitChange(); // 通知视图；参数=无，默认=无，影响=树和详情立即重绘。
  }

  public async refresh(): Promise<LibrarySnapshot> {
    try {
      const [collectionsResponse, itemsResponse, attachmentsResponse] = await Promise.all([ // 并行读取三类资源；业务=降低首次加载时延，范围=三个 GET 分页任务，默认=无，影响=约取最大任务耗时而非总和。
        this.api.getAll<ZoteroCollection>("/users/0/collections"), // 读取全部文献集；参数业务=建立层级，范围=API 路径，默认页长100，影响=当前 20 个只需 1 页。
        this.api.getAll<ZoteroItem>("/users/0/items/top"), // 读取顶层文献；参数业务=建立主索引，范围=API 路径，默认页长100，影响=当前 261 个约 3 页。
        this.api.getAll<ZoteroItem>("/users/0/items?itemType=attachment") // 读取附件；参数业务=索引 PDF、Office、文本、HTML和媒体，范围=attachment 类型，默认页长100，影响=请求数随附件数线性分页。
      ]);
      const libraryVersion = Math.max(collectionsResponse.libraryVersion, itemsResponse.libraryVersion, attachmentsResponse.libraryVersion); // 选择最新版本；参数业务=统一缓存版本，范围=非负整数，默认=0，影响=任一端点更新均触发新版本。
      const snapshot: LibrarySnapshot = { // 构建完整快照；业务=原子替换与落盘，范围=LibrarySnapshot，默认=无，影响=只包含只读元数据和本地路径缓存。
        schemaVersion: 1, // 缓存模式；业务=未来迁移判断，范围=固定1，默认=无，影响=不兼容版本会被忽略。
        libraryVersion, // Zotero 库版本；业务=轮询比较，范围=非负整数，默认=0，影响=相同版本不重复刷新。
        savedAt: new Date().toISOString(), // 保存时间；业务=显示缓存新鲜度，范围=ISO 时间，默认=当前时间，影响=不参与 Zotero 排序。
        collections: collectionsResponse.data, // 文献集；业务=树层级，范围=数组，默认=[]，影响=完整替换。
        items: itemsResponse.data, // 顶层文献；业务=目录与搜索，范围=数组，默认=[]，影响=完整替换。
        attachments: attachmentsResponse.data, // 附件；业务=全部格式索引，范围=数组，默认=[]，影响=完整替换。
        attachmentPaths: this.attachmentPaths // 已解析路径；业务=保留离线打开能力，范围=键值表，默认={}，影响=不会改写附件。
      }; // 结束快照对象。
      this.hydrate(snapshot, "live"); // 应用在线快照；参数业务=一次性刷新 UI，范围=快照/live，默认=无，影响=connected 变为 true。
      return snapshot; // 返回快照；业务=调用方持久化缓存，范围=LibrarySnapshot，默认=无，影响=不再发请求。
    } catch (error) {
      this.markDisconnected(error); // 标记离线；参数业务=保留旧缓存同时报告错误，范围=任意异常，默认=无，影响=不清空已有树。
      throw error; // 继续抛出；业务=让命令显示提示和日志，范围=Error，默认=无，影响=调用方决定是否静默轮询。
    }
  }

  public async checkForChanges(): Promise<boolean> {
    try {
      const response = await this.api.getJson<Record<string, number>>("/users/0/items/top?limit=1&format=versions"); // 轻量读取版本；参数业务=每次最多返回一个键，范围=API 路径，默认=无，影响=20 秒轮询流量极小。
      const liveVersion = Number(response.headers["last-modified-version"] ?? 0); // 解析库版本；参数业务=判断是否刷新，范围=非负整数，默认=0，影响=无版本头时保守返回 false。
      if (!this.currentState.connected) {
        this.currentState = { ...this.currentState, connected: true, source: this.hasData ? this.currentState.source : "none", lastError: undefined }; // 恢复连接状态；业务=清除离线提示，范围=LibraryState，默认=无，影响=不替换现有数据。
        this.emitChange(); // 通知连接恢复；参数=无，默认=无，影响=欢迎和状态节点更新。
      }
      return liveVersion > 0 && liveVersion !== this.currentState.libraryVersion; // 返回变化判断；业务=相同版本跳过全量刷新，范围=布尔值，默认=false，影响=降低无效请求。
    } catch (error) {
      this.markDisconnected(error); // 标记离线；参数业务=轮询失败保留缓存，范围=异常，默认=无，影响=下轮仍会重试。
      return false; // 视为无可刷新变化；业务=避免轮询抛到扩展宿主，范围=false，默认=无，影响=不清空数据。
    }
  }

  public getTopCollections(): readonly ZoteroCollection[] {
    return this.collectionsByParent.get("__root__") ?? []; // 返回顶级目录；业务=树根展示，范围=集合数组，默认=[]，影响=空文库安全。
  }

  public getChildCollections(parentKey: string): readonly ZoteroCollection[] {
    return this.collectionsByParent.get(parentKey) ?? []; // 返回子目录；业务=多级展开，范围=集合数组，默认=[]，影响=不存在父键不报错。
  }

  public getItem(itemKey: string): ZoteroItem | undefined {
    return this.items.find((item) => item.key === itemKey); // 查找文献；参数业务=详情与命令定位，范围=item key，默认=undefined，影响=当前 261 条线性查找可忽略。
  }

  public getAttachments(itemKey: string): readonly ZoteroItem[] {
    return this.attachmentsByParent.get(itemKey) ?? []; // 返回附件；业务=详情和全部格式打开，范围=附件数组，默认=[]，影响=O(1) 查询。
  }

  public getItemsForCollection( // 业务目标=返回目录内过滤排序后的文献；关键参数与默认=由界面状态传入；替换示例=虚拟目录调用 getVirtualItems。
    collectionKey: string, // 业务=目标文献集，范围=8 位 Zotero key，默认=无，影响=只选择直接属于该集的文献。
    filters: FilterState, // 业务=查询和标签，范围=FilterState，默认=空，影响=AND 过滤。
    showWithoutPdf: boolean, // 业务=控制无 PDF，范围=布尔值，默认=true，影响=false 时减少结果。
    sortMode: SortMode // 业务=排序方式，范围=SortMode，默认=yearDesc，影响=仅顺序。
  ): ZoteroItem[] {
    const directItems = this.items.filter((item) => (item.data.collections ?? []).includes(collectionKey)); // 筛选直接成员；参数业务=遵循 Zotero collection 字段，范围=顶层条目，默认=[]，影响=不把子集条目重复冒泡到父集。
    return filteredItems(directItems, filters, this.attachmentsByParent, showWithoutPdf, sortMode); // 统一过滤排序；参数业务=与搜索一致，范围=模型参数，默认=无，影响=返回新数组。
  }

  public getVirtualItems( // 业务目标=生成全部、最近、未分类或筛选结果；关键参数与默认=kind 固定枚举；替换示例=recent 最多 50 条。
    kind: "all" | "recent" | "unfiled" | "filtered", // 业务=虚拟目录类型，范围=四个值，默认=无，影响=决定候选集。
    filters: FilterState, // 业务=查询和标签，范围=FilterState，默认=空，影响=所有虚拟目录均受筛选。
    showWithoutPdf: boolean, // 业务=无 PDF 开关，范围=布尔值，默认=true，影响=false 时仅保留 PDF。
    sortMode: SortMode // 业务=排序模式，范围=SortMode，默认=yearDesc，影响=recent 会强制 dateAddedDesc。
  ): ZoteroItem[] {
    const candidates = kind === "unfiled" ? this.items.filter((item) => (item.data.collections ?? []).length === 0) : this.items; // 选择候选集；参数业务=识别未分类，范围=顶层条目，默认=全部，影响=未分类按 collections 空数组判断。
    const effectiveSort = kind === "recent" ? "dateAddedDesc" : sortMode; // 选择排序；业务=最近添加语义固定，范围=SortMode，默认=传入值，影响=recent 忽略用户默认排序。
    const matched = filteredItems(candidates, filters, this.attachmentsByParent, showWithoutPdf, effectiveSort); // 应用过滤；参数业务=统一行为，范围=模型参数，默认=无，影响=返回新数组。
    return kind === "recent" ? matched.slice(0, 50) : matched; // 限制最近条目；参数业务=避免虚拟目录过长，范围=最多50，默认=无，影响=其他类型不截断。
  }

  public async getChildren(itemKey: string, force = false): Promise<ZoteroItem[]> {
    const cached = this.childCache.get(itemKey); // 读取子项缓存；业务=避免反复选择重复请求，范围=条目 key，默认=undefined，影响=同会话提速。
    if (cached && !force) {
      return cached; // 返回缓存；业务=复用附件/笔记/批注，范围=数组，默认=无，影响=库版本刷新时会清空。
    }
    const response = await this.api.getAll<ZoteroItem>(`/users/0/items/${encodeURIComponent(itemKey)}/children`); // 请求子项；参数业务=读取笔记或批注，范围=安全编码 key，默认页长100，影响=选择条目时最多若干本机请求。
    this.childCache.set(itemKey, response.data); // 写入内存缓存；参数业务=后续即时详情，范围=Map，默认=无，影响=仅当前扩展会话。
    return response.data; // 返回子项；业务=供详情分类，范围=ZoteroItem[]，默认=[]，影响=不改变主快照。
  }

  public getCachedAttachmentPath(attachmentKey: string): string | undefined {
    return this.attachmentPaths[attachmentKey]; // 读取路径；业务=离线打开，范围=绝对路径/undefined，默认=undefined，影响=不检查文件是否仍存在。
  }

  public rememberAttachmentPath(attachmentKey: string, filePath: string): void {
    this.attachmentPaths[attachmentKey] = filePath; // 缓存成功路径；业务=后续离线打开，范围=附件 key/绝对路径，默认=无，影响=下次快照保存时持久化。
  }

  public createSnapshot(): LibrarySnapshot {
    return { schemaVersion: 1, libraryVersion: this.currentState.libraryVersion, savedAt: new Date().toISOString(), collections: this.collections, items: this.items, attachments: this.attachments, attachmentPaths: this.attachmentPaths }; // 创建当前快照；业务=保存新路径或状态，范围=LibrarySnapshot，默认=无，影响=引用数组但 JSON 序列化时复制。
  }

  private indexAttachments(attachments: readonly ZoteroItem[]): Map<string, ZoteroItem[]> {
    const index = new Map<string, ZoteroItem[]>(); // 创建附件索引；业务=父条目 O(1) 查询，范围=Map，默认=空，影响=O(n) 空间。
    for (const attachment of attachments) {
      const parentKey = attachment.data.parentItem; // 读取父键；业务=排除顶层独立附件，范围=字符串/undefined，默认=undefined，影响=无父项不进入文献详情。
      if (!parentKey) {
        continue; // 跳过顶层附件；业务=避免错误归类，范围=当前循环，默认=无，影响=附件仍保留在原始数组。
      }
      const siblings = index.get(parentKey) ?? []; // 读取同父附件；业务=累加多个不同格式文件，范围=数组，默认=[]，影响=首次创建。
      siblings.push(attachment); // 添加附件；参数业务=完整保留，范围=ZoteroItem，默认=无，影响=详情按 API 顺序列出。
      index.set(parentKey, siblings); // 写回索引；参数业务=保存父子关系，范围=Map，默认=无，影响=后续 O(1)。
    }
    return index; // 返回索引；业务=替换当前索引，范围=Map，默认=无，影响=不修改附件对象。
  }

  private markDisconnected(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error); // 规范异常文本；参数业务=状态与日志展示，范围=任意异常，默认=无，影响=避免 [object Object]。
    this.currentState = { ...this.currentState, connected: false, source: this.hasData ? this.currentState.source : "none", lastError: message }; // 更新离线状态；业务=保留缓存来源，范围=LibraryState，默认=无，影响=不清空树。
    this.emitChange(); // 通知界面；参数=无，默认=无，影响=立即显示离线状态。
  }

  private emitChange(): void {
    for (const listener of this.listeners) {
      listener(); // 调用监听器；参数=无，默认=无，影响=每个注册视图刷新一次。
    }
  }
}
