// extension.ts | 激活 Zotero 文献库扩展并注册视图、命令、缓存和自动刷新 | Codex | 2026-07-26
import { spawn } from "node:child_process"; // 引入进程 API；业务=按用户配置启动 Zotero，范围=本地可执行文件，默认=无，影响=不提升权限。
import { access } from "node:fs/promises"; // 引入路径检查；业务=启动前验证 exe，范围=只读 access，默认=无，影响=不修改文件。
import * as vscode from "vscode"; // 引入扩展宿主 API；业务=注册命令与视图，范围=VS Code兼容 API，默认=无，影响=Antigravity与VS Code共用主入口。
import { AttachmentService } from "./attachmentService"; // 引入附件服务；业务=解析并打开全部 Zotero 附件，范围=内部模块，默认=无，影响=PDF专用与其他格式共用路径缓存。
import { DetailsViewProvider } from "./detailsView"; // 引入详情视图；业务=显示元数据附件笔记批注，范围=内部模块，默认=无，影响=单击树节点更新。
import { effectiveExecutablePath, effectiveStyleDataPath, offerFirstRunSetup, refreshDiscoveredEnvironment, runSetupWizard, showDiagnostics, type EnvironmentState, type SetupDependencies } from "./editorSetup"; // 引入环境控制；业务=自动发现、向导和诊断，范围=内部模块，默认=无，影响=不硬编码用户路径。
import { JournalMetricsService } from "./journalMetrics"; // 引入期刊指标服务；业务=只读解析 Zotero Style JSON，范围=内部模块，默认=无，影响=不访问 zotero.sqlite。
import { LibraryCache } from "./libraryCache"; // 引入缓存；业务=离线启动和路径持久化，范围=globalStorage JSON，默认=无，影响=不写 Zotero。
import { LibraryRepository } from "./libraryRepository"; // 引入仓库；业务=集中管理文库状态，范围=内部模块，默认=无，影响=树与详情共用快照。
import { itemFromTreeArgument, type TreePreferences, type ZoteroTreeNode, ZoteroTreeProvider } from "./treeProvider"; // 引入树与参数转换；业务=导航和命令上下文，范围=内部模块，默认=无，影响=不修改现有 Zotero 插件。
import type { SortMode, ZoteroItem } from "./types"; // 引入条目和排序类型；业务=命令参数安全，范围=类型导入，默认=无，影响=编译期约束。
import { ZoteroLocalApiClient } from "./zoteroApi"; // 引入 loopback 客户端；业务=只读 GET Zotero，范围=内部模块，默认=无，影响=绕过系统代理。

const CONFIG_SECTION = "antigravityZotero"; // 定义配置节；业务=统一读取用户设置，范围=固定字符串，默认=无，影响=与 package.json 属性前缀一致。

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel("Zotero 文献库"); // 创建诊断通道；参数业务=记录 API 和刷新错误，范围=通道名，默认=无，影响=不弹出重复噪声。
  context.subscriptions.push(output); // 注册释放；参数业务=关闭扩展时销毁通道，范围=Disposable，默认=无，影响=避免资源泄漏。
  output.appendLine(`[${new Date().toISOString()}] 正在激活 Zotero 文献库扩展。`); // 写激活日志；参数业务=诊断启动时间，范围=字符串，默认=无，影响=不包含隐私正文。

  const configuration = () => vscode.workspace.getConfiguration(CONFIG_SECTION); // 定义配置读取器；参数业务=每次获得最新设置，范围=无参函数，默认=无，影响=排序和显示开关即时生效。
  const environmentState: EnvironmentState = { discovered: {} }; // 创建环境状态；业务=在设置与自动发现之间共享有效路径，范围=可变状态对象，默认=空发现，影响=不写用户设置。
  await refreshDiscoveredEnvironment(environmentState); // 首次发现环境；参数业务=启动时识别Zotero和指标文件，范围=有限候选路径，默认=无，影响=只读且不扫描整盘。
  const baseUrl = configuration().get<string>("baseUrl", "http://127.0.0.1:23119/api"); // 读取 API 地址；参数业务=连接 Zotero，范围=loopback URL，默认=127.0.0.1:23119/api，影响=扩展激活时固定到重载。
  const api = new ZoteroLocalApiClient(baseUrl); // 创建客户端；参数业务=强制本地无代理，范围=baseUrl，默认=无，影响=非 loopback 配置会拒绝激活。
  const repository = new LibraryRepository(api); // 创建仓库；参数业务=维护原子快照，范围=API 客户端，默认=无，影响=所有视图共享状态。
  const cache = new LibraryCache(context.globalStorageUri.fsPath); // 创建缓存；参数业务=离线树和路径，范围=扩展专属目录，默认=无，影响=不写工作区。
  let cacheWriteQueue = Promise.resolve(); // 创建缓存队列；业务=多个附件并行解析时串行落盘，范围=Promise<void>，默认=已完成，影响=避免竞争同一临时文件。
  const persistCache = (): Promise<void> => { // 定义缓存保存器；业务=统一排队和错误处理，范围=无参函数，默认=无，影响=失败只写日志且不阻断后续任务。
    cacheWriteQueue = cacheWriteQueue.then(async () => { // 追加任务；业务=前一次 rename 完成后再写，范围=异步回调，默认=无，影响=附件越多只增加顺序磁盘写入。
      try {
        await cache.save(repository.createSnapshot()); // 保存快照；参数业务=持久化当前文库和已解析路径，范围=LibrarySnapshot，默认=无，影响=写 globalStorage JSON。
      } catch (error) {
        output.appendLine(`[${new Date().toISOString()}] 缓存保存失败：${error instanceof Error ? error.stack ?? error.message : String(error)}`); // 写缓存错误；参数业务=便于诊断磁盘问题，范围=字符串，默认=无，影响=队列保持可继续执行。
      }
    }); // 结束队列追加；参数业务=只串行缓存任务，范围=Promise链，默认=无，影响=不串行 API 或 stat。
    return cacheWriteQueue; // 返回当前队列尾；业务=调用方等待本次路径落盘，范围=Promise<void>，默认=无，影响=确认后再渲染详情。
  }; // 结束缓存保存器。
  const attachmentService = new AttachmentService(api, repository, persistCache); // 创建附件服务；参数业务=解析全部格式并持久化路径，范围=客户端/仓库/回调，默认=无，影响=不复制附件。
  const preferences = (): TreePreferences => ({ // 定义树偏好；业务=设置变化即时反映，范围=TreePreferences，默认=无，影响=每次取子节点读取配置。
    showItemsWithoutPdf: configuration().get<boolean>("showItemsWithoutPdf", true), // 无 PDF 开关；业务=控制条目可见，范围=布尔值，默认=true，影响=false 时使用附件索引过滤。
    sortMode: configuration().get<SortMode>("defaultSort", "yearDesc") // 排序；业务=控制文献顺序，范围=SortMode，默认=yearDesc，影响=不改变 Zotero。
  }); // 结束偏好对象。
  const treeProvider = new ZoteroTreeProvider(repository, preferences); // 创建树；参数业务=显示多级文库，范围=仓库/偏好，默认=无，影响=不绑定打开命令到单击。
  const journalMetrics = new JournalMetricsService( // 业务目标=按最新设置读取期刊指标；关键参数与默认=空路径禁用指标；替换示例=共享安装时配置各自 zoterostyle.json。
    () => effectiveStyleDataPath(environmentState), // 路径读取器；业务=显式设置优先并自动发现，范围=绝对JSON路径/空，默认=""，影响=每次选文献读取当前有效路径。
    (message) => output.appendLine(`[${new Date().toISOString()}] Zotero Style 指标读取失败：${message}`) // 错误记录器；业务=诊断文件缺失或损坏，范围=字符串，默认=无，影响=只写输出通道不弹窗。
  );
  const detailsProvider = new DetailsViewProvider(repository, attachmentService, journalMetrics); // 创建详情；参数业务=选择后显示摘要、全部附件、指标及其他元数据，范围=仓库/附件/指标服务，默认=无，影响=只读 Webview。

  const detailsRegistration = vscode.window.registerWebviewViewProvider("antigravityZotero.details", detailsProvider, { webviewOptions: { retainContextWhenHidden: true } }); // 注册详情视图；参数业务=活动栏内嵌详情，范围=view ID/provider/options，默认=不保留，影响=true 切换活动栏不丢当前 HTML。
  const treeView = vscode.window.createTreeView<ZoteroTreeNode>("antigravityZotero.library", { treeDataProvider: treeProvider, showCollapseAll: true, canSelectMany: false }); // 注册文库树；参数业务=多级导航，范围=view ID/options，默认=无，影响=单选保证详情上下文唯一。
  context.subscriptions.push(detailsRegistration, treeView); // 注册视图释放；参数业务=停用时清理监听，范围=Disposable，默认=无，影响=不残留 TreeView。
  treeView.onDidChangeSelection((event) => { // 监听选择；参数业务=单击只更新详情，范围=TreeViewSelectionChangeEvent，默认=无，影响=不自动打开 PDF。
    const selected = event.selection[0]; // 读取首个节点；业务=单选上下文，范围=节点/undefined，默认=undefined，影响=空选择不处理。
    if (selected?.kind === "item") {
      void detailsProvider.showItem(selected.item); // 更新详情；参数业务=异步读取附件笔记批注，范围=ZoteroItem，默认=无，影响=快速切换由 token 防覆盖。
    }
  });

  const updateContexts = async (): Promise<void> => { // 定义上下文同步；业务=控制欢迎和清除按钮，范围=无参异步函数，默认=无，影响=每次仓库/筛选变化调用。
    await vscode.commands.executeCommand("setContext", "antigravityZotero.hasData", repository.hasData); // 更新数据标志；参数业务=控制 viewsWelcome，范围=命令/key/布尔值，默认=false，影响=有缓存时隐藏欢迎。
    await vscode.commands.executeCommand("setContext", "antigravityZotero.hasFilters", treeProvider.hasFilters()); // 更新筛选标志；参数业务=控制清除图标，范围=命令/key/布尔值，默认=false，影响=空条件隐藏按钮。
    await vscode.commands.executeCommand("setContext", "antigravityZotero.connected", repository.state.connected); // 更新连接标志；参数业务=扩展诊断菜单，范围=命令/key/布尔值，默认=false，影响=当前未用于数据写入。
  }; // 结束上下文同步。
  const unsubscribeRepository = repository.onDidChange(() => void updateContexts()); // 监听仓库状态；参数业务=在线/离线后更新 UI 条件，范围=回调，默认=无，影响=每次变化三个 setContext。
  context.subscriptions.push({ dispose: unsubscribeRepository }); // 注册注销；参数业务=扩展停用清理监听，范围=Disposable，默认=无，影响=避免重载重复回调。

  const refreshLibrary = async (showNotification: boolean): Promise<boolean> => { // 业务目标=原子刷新并缓存文库；关键参数与默认=showNotification 由手动/后台传入；替换示例=轮询传 false。
    try {
      const runRefresh = async (): Promise<void> => { // 定义实际刷新；业务=复用进度与后台路径，范围=无参异步函数，默认=无，影响=只发 GET。
        const snapshot = await repository.refresh(); // 在线加载；参数业务=并行读取集合/文献/附件，范围=无参，默认=无，影响=成功后原子替换。
        await cache.save(snapshot); // 保存快照；参数业务=离线启动，范围=LibrarySnapshot，默认=无，影响=写扩展存储。
        await detailsProvider.refreshCurrent(); // 更新当前详情；参数业务=反映元数据和附件变化，范围=无参，默认=无，影响=有选择时再读取子项。
      }; // 结束刷新函数。
      if (showNotification) {
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "正在刷新 Zotero 文献库", cancellable: false }, runRefresh); // 显示进度；参数业务=手动刷新反馈，范围=progress options/task，默认=不可取消，影响=完成后自动关闭。
        void vscode.window.showInformationMessage(`Zotero 文献库已更新：${repository.allItems.length} 篇文献，库版本 ${repository.state.libraryVersion}。`); // 显示成功；参数业务=核对数量和版本，范围=字符串，默认=无，影响=仅手动刷新弹出。
      } else {
        await runRefresh(); // 后台刷新；参数业务=不打扰用户，范围=无参函数，默认=无，影响=错误写日志。
      }
      output.appendLine(`[${new Date().toISOString()}] 刷新成功：${repository.allItems.length} 篇，版本 ${repository.state.libraryVersion}。`); // 写成功日志；参数业务=追踪轮询，范围=字符串，默认=无，影响=不包含文献正文。
      return true; // 返回成功；业务=启动 Zotero 后判断，范围=true，默认=无，影响=调用方可停止重试。
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error); // 规范错误；参数业务=日志和提示，范围=任意异常，默认=无，影响=不抛对象文本。
      output.appendLine(`[${new Date().toISOString()}] 刷新失败：${error instanceof Error ? error.stack ?? error.message : message}`); // 写失败日志；参数业务=保留堆栈，范围=字符串，默认=无，影响=不清空缓存。
      if (showNotification) {
        void vscode.window.showErrorMessage(`无法刷新 Zotero 文献库：${message}`); // 手动刷新报错；参数业务=即时反馈，范围=字符串，默认=无，影响=离线缓存仍保留。
      }
      return false; // 返回失败；业务=轮询和启动逻辑继续，范围=false，默认=无，影响=不向扩展宿主抛未处理异常。
    }
  }; // 结束刷新命令。

  const register = (command: string, handler: (...arguments_: unknown[]) => unknown): void => { // 定义命令注册器；业务=统一加入 subscriptions，范围=命令 ID/处理器，默认=无，影响=停用自动释放。
    context.subscriptions.push(vscode.commands.registerCommand(command, handler)); // 注册命令；参数业务=暴露给菜单和 Webview，范围=ID/函数，默认=无，影响=命令 ID 必须唯一。
  }; // 结束注册器。
  const setupDependencies: SetupDependencies = { context, output, api, environmentState }; // 组装配置依赖；业务=向导和诊断复用当前宿主状态，范围=四个只读引用，默认=无，影响=不创建第二个API客户端。

  register("antigravityZotero.refresh", () => refreshLibrary(true)); // 注册刷新；参数业务=手动全量 GET，范围=命令/处理器，默认=无，影响=显示进度与结果。
  register("antigravityZotero.setup", () => runSetupWizard(setupDependencies)); // 注册配置向导；参数业务=自动发现或手选本机路径，范围=命令/处理器，默认=无，影响=仅按用户操作写扩展设置。
  register("antigravityZotero.diagnostics", () => showDiagnostics(setupDependencies)); // 注册诊断；参数业务=输出连接、路径和宿主状态，范围=命令/处理器，默认=无，影响=只读检查。
  register("antigravityZotero.search", async () => { // 注册搜索；参数业务=跨目录检索，范围=异步处理器，默认=无，影响=仅改变内存筛选。
    const query = await vscode.window.showInputBox({ title: "搜索 Zotero 文献", prompt: "搜索标题、作者、年份、期刊、DOI 或标签", value: treeProvider.filterState.query, placeHolder: "例如：CAR-T breast cancer 2025" }); // 显示输入框；参数业务=预填当前查询，范围=InputBoxOptions，默认=无，影响=取消不改变筛选。
    if (query === undefined) {
      return; // 用户取消；业务=保留当前状态，范围=当前处理器，默认=无，影响=不刷新。
    }
    treeProvider.setSearch(query); // 应用查询；参数业务=规范空白并刷新，范围=字符串，默认=""，影响=与标签 AND。
    await updateContexts(); // 更新清除按钮；参数=无，默认=无，影响=有条件时显示。
  });
  register("antigravityZotero.filterTags", async () => { // 注册标签筛选；参数业务=多标签 AND，范围=异步处理器，默认=无，影响=只改变内存状态。
    const currentTags = new Set(treeProvider.filterState.tags); // 建立当前集合；业务=预选现有标签，范围=Set，默认=空，影响=快速调整不必重选全部。
    const options = repository.allTags.map((tag) => ({ label: tag, picked: currentTags.has(tag) })); // 构建选项；参数业务=使用 Zotero 原始标签，范围=QuickPickItem[]，默认=[]，影响=按模型中文排序。
    const selected = await vscode.window.showQuickPick(options, { title: "按 Zotero 标签筛选", placeHolder: "选择多个标签时，文献必须同时包含全部标签", canPickMany: true, matchOnDescription: false }); // 显示多选；参数业务=明确 AND 语义，范围=选项/配置，默认=无，影响=取消不改变。
    if (!selected) {
      return; // 用户取消；业务=保留筛选，范围=当前处理器，默认=无，影响=不刷新。
    }
    treeProvider.setTags(selected.map((entry) => entry.label)); // 应用标签；参数业务=只保存标签文本，范围=QuickPickItem[]，默认=[]，影响=空选择清除标签但保留搜索。
    await updateContexts(); // 更新清除按钮；参数=无，默认=无，影响=状态立即同步。
  });
  register("antigravityZotero.clearFilters", async () => { // 注册清除；参数业务=恢复完整文库，范围=异步处理器，默认=无，影响=不触碰 Zotero。
    treeProvider.clearFilters(); // 清空搜索标签；参数=无，默认=无，影响=树立即刷新。
    await updateContexts(); // 隐藏清除按钮；参数=无，默认=无，影响=上下文变 false。
  });
  register("antigravityZotero.openAttachment", async (argument?: unknown) => { // 注册附件命令；参数业务=树菜单或命令面板打开全部格式，范围=未知参数，默认=undefined，影响=只读本地文件或网页。
    const item = itemFromTreeArgument(argument as ZoteroTreeNode | ZoteroItem | undefined) ?? detailsProvider.selectedItem; // 解析上下文；参数业务=优先菜单条目，其次当前详情，范围=联合类型，默认=undefined，影响=非文献参数不会误开。
    if (!item) {
      void vscode.window.showInformationMessage("请先在 Zotero 文献库中选择一篇文献。"); // 提示选择；参数业务=命令面板无上下文，范围=字符串，默认=无，影响=不报错。
      return; // 结束；业务=避免空附件查询，范围=当前处理器，默认=无，影响=无副作用。
    }
    await attachmentService.openItemAttachment(item); // 打开附件；参数业务=多个附件时显示类型选择，范围=ZoteroItem，默认=无，影响=只读打开。
  });
  register("antigravityZotero.openPdf", async (argument?: unknown) => { // 注册旧 PDF 命令；参数业务=兼容1.3.0快捷键和命令ID，范围=未知参数，默认=undefined，影响=只筛选 PDF。
    const item = itemFromTreeArgument(argument as ZoteroTreeNode | ZoteroItem | undefined) ?? detailsProvider.selectedItem; // 解析上下文；参数业务=优先菜单条目，其次当前详情，范围=联合类型，默认=undefined，影响=非文献参数不会误开。
    if (!item) {
      void vscode.window.showInformationMessage("请先在 Zotero 文献库中选择一篇文献。"); // 提示选择；参数业务=旧命令无上下文时反馈，范围=字符串，默认=无，影响=不报错。
      return; // 结束；业务=避免空 PDF 查询，范围=当前处理器，默认=无，影响=无副作用。
    }
    await attachmentService.openItemPdf(item); // 打开 PDF；参数业务=保持旧行为，范围=ZoteroItem，默认=无，影响=只读打开。
  });
  register("antigravityZotero.openInZotero", async (argument?: unknown) => { // 注册 Zotero 定位；参数业务=聚焦原条目，范围=未知参数，默认=undefined，影响=调用 zotero URI。
    const item = itemFromTreeArgument(argument as ZoteroTreeNode | ZoteroItem | undefined) ?? detailsProvider.selectedItem; // 解析文献；参数业务=菜单或详情，范围=联合类型，默认=undefined，影响=无条目时提示。
    if (!item) {
      void vscode.window.showInformationMessage("请先选择一篇文献。"); // 提示；参数业务=避免空 URI，范围=字符串，默认=无，影响=不启动 Zotero。
      return; // 结束；业务=无副作用，范围=当前处理器，默认=无，影响=无。
    }
    await vscode.env.openExternal(vscode.Uri.parse(`zotero://select/library/items/${encodeURIComponent(item.key)}`)); // 打开 Zotero URI；参数业务=定位个人库条目，范围=8位 key，默认=无，影响=启动或聚焦 Zotero。
  });
  register("antigravityZotero.openDoi", async (argument?: unknown) => { // 注册 DOI；参数业务=打开论文网页，范围=未知参数，默认=undefined，影响=系统浏览器访问公网。
    const item = itemFromTreeArgument(argument as ZoteroTreeNode | ZoteroItem | undefined) ?? detailsProvider.selectedItem; // 解析文献；参数业务=菜单或详情，范围=联合类型，默认=undefined，影响=无条目时提示。
    const target = item?.data.DOI ? `https://doi.org/${item.data.DOI.trim()}` : item?.data.url; // 选择地址；业务=DOI 优先，范围=https URL/undefined，默认=undefined，影响=保留原 DOI 斜杠。
    if (!target) {
      void vscode.window.showInformationMessage("该文献没有 DOI 或原始网页地址。"); // 提示；参数业务=明确不可用，范围=字符串，默认=无，影响=不打开浏览器。
      return; // 结束；业务=避免解析空 URL，范围=当前处理器，默认=无，影响=无副作用。
    }
    await vscode.env.openExternal(vscode.Uri.parse(target, true)); // 打开外部地址；参数业务=交给默认浏览器，范围=严格 URI，默认=strict false，影响=true 拒绝畸形 URL。
  });
  register("antigravityZotero.openAnnotation", async (argument?: unknown) => { // 注册批注定位；参数业务=跳至 Zotero PDF 页码/批注，范围=结构化对象，默认=undefined，影响=不修改批注。
    const value = argument as { attachmentKey?: string; annotationKey?: string; page?: string } | undefined; // 收窄参数；业务=读取 Webview 消息，范围=三个可选字段，默认=undefined，影响=缺 attachmentKey 时忽略。
    if (!value?.attachmentKey) {
      return; // 缺父附件；业务=阻止非法 URI，范围=当前处理器，默认=无，影响=无副作用。
    }
    const pageNumber = value.page?.match(/\d+/u)?.[0]; // 提取页码数字；业务=兼容“12”或页标签文本，范围=数字字符串/undefined，默认=undefined，影响=无页码仍按 annotation 定位。
    const query = new URLSearchParams(); // 创建查询参数；业务=自动编码批注 key，范围=URLSearchParams，默认=空，影响=避免手工 & 注入。
    if (pageNumber) {
      query.set("page", pageNumber); // 设置页码；参数业务=Zotero open-pdf 页码从1开始，范围=正数字符串，默认=无，影响=直接跳页。
    }
    if (value.annotationKey) {
      query.set("annotation", value.annotationKey); // 设置批注；参数业务=精确高亮批注，范围=Zotero key，默认=无，影响=比仅页码更准确。
    }
    const suffix = query.toString() ? `?${query.toString()}` : ""; // 构造查询后缀；业务=无参数时省略问号，范围=字符串，默认=""，影响=URI 保持合法。
    await vscode.env.openExternal(vscode.Uri.parse(`zotero://open-pdf/library/items/${encodeURIComponent(value.attachmentKey)}${suffix}`)); // 打开 Zotero PDF；参数业务=定位个人库附件，范围=zotero URI，默认=无，影响=启动或聚焦 Zotero 阅读器。
  });
  register("antigravityZotero.startZotero", async () => { // 注册启动命令；参数业务=离线时启动桌面端，范围=异步处理器，默认=无，影响=使用当前用户权限。
    await refreshDiscoveredEnvironment(environmentState); // 刷新自动发现；参数业务=安装位置变化后无需重载，范围=环境状态，默认=无，影响=只读有限候选。
    const executablePath = effectiveExecutablePath(environmentState); // 读取路径；参数业务=显式设置优先并自动发现，范围=绝对路径/空，默认=""，影响=空时使用 URI 协议。
    try {
      if (executablePath) {
        await access(executablePath); // 验证路径；参数业务=启动前明确文件存在，范围=绝对路径，默认=无，影响=只读检查。
        const child = spawn(executablePath, [], { detached: true, stdio: "ignore", windowsHide: true }); // 启动 Zotero；参数业务=后台独立进程，范围=exe/空参数/options，默认=继承终端，影响=不弹额外控制台。
        child.unref(); // 分离子进程；参数=无，默认=无，影响=扩展宿主退出不强制关闭 Zotero。
      } else {
        await vscode.env.openExternal(vscode.Uri.parse("zotero://select/library")); // 使用协议启动；参数业务=跨安装位置兼容，范围=zotero URI，默认=无，影响=依赖系统协议注册。
      }
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 500)); // 等待启动；参数业务=每次0.5秒，范围=30轮，默认=无，影响=总上限15秒。
        if (await refreshLibrary(false)) {
          void vscode.window.showInformationMessage("Zotero 已连接，文献库已刷新。"); // 显示成功；参数业务=确认启动完成，范围=字符串，默认=无，影响=循环立即结束。
          return; // 结束重试；业务=避免额外请求，范围=当前处理器，默认=无，影响=最多成功一次。
        }
      }
      void vscode.window.showErrorMessage("Zotero 已尝试启动，但 15 秒内未检测到本地 API。请检查 Zotero 的本地 API 设置。"); // 超时提示；参数业务=给出下一步，范围=字符串，默认=无，影响=缓存仍可浏览。
    } catch (error) {
      void vscode.window.showErrorMessage(`无法启动 Zotero：${error instanceof Error ? error.message : String(error)}`); // 启动失败；参数业务=报告路径/协议问题，范围=字符串，默认=无，影响=不影响离线缓存。
    }
  });

  let refreshTimer: NodeJS.Timeout | undefined; // 保存轮询计时器；业务=配置变化时重建，范围=Timeout/undefined，默认=undefined，影响=始终最多一个计时器。
  const configureTimer = (): void => { // 定义轮询配置；业务=规范秒数并启动检查，范围=无参函数，默认=无，影响=0 时关闭。
    if (refreshTimer) {
      clearInterval(refreshTimer); // 清除旧计时器；参数业务=避免重复轮询，范围=Timeout，默认=无，影响=立即停止旧频率。
      refreshTimer = undefined; // 重置引用；业务=准确表示关闭，范围=undefined，默认=无，影响=后续可新建。
    }
    const configuredSeconds = configuration().get<number>("autoRefreshSeconds", 20); // 读取间隔；参数业务=用户控制频率，范围=0–300，默认=20，影响=越短更新越快。
    const seconds = configuredSeconds === 0 ? 0 : Math.max(5, Math.min(300, Math.trunc(configuredSeconds))); // 规范间隔；参数业务=避免过密请求，范围=0或5–300，默认=20，影响=1–4自动变5。
    if (seconds > 0) {
      refreshTimer = setInterval(() => void (async () => { // 建立轮询；参数业务=版本变化才全量刷新，范围=毫秒回调，默认=无，影响=后台定期一个轻量 GET。
        const changed = await repository.checkForChanges(); // 检查版本；参数业务=比较 Last-Modified-Version，范围=布尔值，默认=false，影响=无变化不读取全库。
        if (changed) {
          await refreshLibrary(false); // 后台刷新；参数业务=同步新增移动重命名，范围=无通知，默认=无，影响=更新树和缓存。
        }
      })(), seconds * 1000); // 设置毫秒；参数业务=秒转毫秒，范围=5000–300000，默认=20000，影响=决定同步延迟。
    }
  }; // 结束计时器配置。
  configureTimer(); // 启动轮询；参数=无，默认=无，影响=按当前设置创建最多一个计时器。
  context.subscriptions.push({ dispose: () => refreshTimer && clearInterval(refreshTimer) }); // 注册计时器释放；参数业务=扩展停用停止轮询，范围=Disposable，默认=无，影响=不残留后台请求。
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((event) => { // 监听设置；参数业务=排序/PDF开关/间隔即时生效，范围=配置事件，默认=无，影响=baseUrl 需重载。
    if (!event.affectsConfiguration(CONFIG_SECTION)) {
      return; // 忽略无关设置；业务=减少刷新，范围=当前回调，默认=无，影响=其他扩展配置不触发。
    }
    if (event.affectsConfiguration(`${CONFIG_SECTION}.autoRefreshSeconds`)) {
      configureTimer(); // 重建轮询；参数=无，默认=无，影响=新间隔立即生效。
    }
    if (event.affectsConfiguration(`${CONFIG_SECTION}.baseUrl`)) {
      void vscode.window.showInformationMessage(`Zotero baseUrl 已更改，请重新加载 ${vscode.env.appName} 窗口使连接生效。`); // 提示重载；参数业务=客户端在激活时构建，范围=字符串，默认=无，影响=适配不同编辑器宿主。
    }
    if (event.affectsConfiguration(`${CONFIG_SECTION}.zoteroExecutablePath`) || event.affectsConfiguration(`${CONFIG_SECTION}.zoteroStyleDataPath`)) {
      void refreshDiscoveredEnvironment(environmentState); // 刷新路径；参数业务=设置修改即时生效，范围=环境状态，默认=无，影响=只读发现且不重载窗口。
    }
    treeProvider.refresh(); // 刷新树；参数=无，默认=无，影响=排序和无 PDF 开关立即生效。
  }));

  const cachedSnapshot = await cache.load(); // 读取缓存；参数=无，默认=无，影响=通常低于500ms，失败返回undefined。
  if (cachedSnapshot) {
    repository.hydrate(cachedSnapshot, "cache"); // 即时展示缓存；参数业务=离线可浏览，范围=快照/cache，默认=无，影响=connected 保持 false。
    output.appendLine(`[${new Date().toISOString()}] 已加载缓存：${cachedSnapshot.items.length} 篇，版本 ${cachedSnapshot.libraryVersion}。`); // 写缓存日志；参数业务=核对启动性能，范围=字符串，默认=无，影响=不弹窗。
  }
  await updateContexts(); // 初始化上下文；参数=无，默认=无，影响=欢迎和菜单状态正确。
  void refreshLibrary(false); // 后台校验在线版本；参数业务=不阻塞扩展激活，范围=showNotification false，默认=无，影响=成功后替换缓存。
  void offerFirstRunSetup(setupDependencies); // 提供首次配置；参数业务=在线时静默、离线时显示一次入口，范围=当前扩展版本，默认=无，影响=不阻塞激活。
}

export function deactivate(): void {
  // VS Code兼容宿主会自动释放 ExtensionContext 中注册的全部资源；这里不执行额外写操作。
}
