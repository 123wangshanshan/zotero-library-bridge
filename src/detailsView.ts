// detailsView.ts | 在 VS Code兼容侧边栏展示文献元数据、附件、笔记和批注 | Codex | 2026-07-26
import { randomBytes } from "node:crypto"; // 引入随机数 API；业务=生成 Webview CSP nonce，范围=密码学随机字节，默认=无，影响=阻止未授权内联脚本执行。
import * as vscode from "vscode"; // 引入扩展宿主 API；业务=注册 Webview View 和处理消息，范围=VS Code兼容 API，默认=无，影响=仅在扩展宿主运行。
import { attachmentDisplayName, attachmentKind, attachmentTypeLabel, isPdfAttachment } from "./attachmentModel"; // 引入附件识别函数；业务=全部格式统一命名、分类和 PDF 批注筛选，范围=内部纯函数，默认=无，影响=非 PDF 不再隐藏。
import type { AttachmentService } from "./attachmentService"; // 引入附件服务类型；业务=解析、打开和系统应用回退，范围=类型导入，默认=无，影响=详情不直接访问文件。
import { creatorText, itemAbstract, itemOriginalAbstract, itemOriginalTitle, itemPublication, itemTitle, itemTranslatedAbstract, itemTranslatedTitle, itemYear } from "./libraryModel"; // 引入展示函数；业务=统一中英文标题摘要与其他元数据，范围=内部模块，默认=无，影响=树和详情采用同一翻译优先规则。
import type { JournalMetricsService } from "./journalMetrics"; // 引入期刊指标服务；业务=读取 Zotero Style 只读缓存，范围=类型导入，默认=无，影响=运行时由构造参数注入。
import type { LibraryRepository } from "./libraryRepository"; // 引入仓库类型；业务=读取条目子项，范围=类型导入，默认=无，影响=运行时由构造参数注入。
import type { ItemDetails, ResolvedAttachment, ZoteroItem } from "./types"; // 引入详情数据类型；业务=约束渲染输入，范围=类型导入，默认=无，影响=编译期安全。

interface DetailsMessage {
  type: "openAttachment" | "openAttachmentExternal" | "copyAttachmentPath" | "openInZotero" | "openDoi" | "openAnnotation";
  attachmentKey?: string;
  annotationKey?: string;
  page?: string;
}

export class DetailsViewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private currentItem?: ZoteroItem;
  private renderToken = 0;

  public constructor( // 业务目标=提供只读文献详情；关键参数与默认=repository/attachmentService 必填；替换示例=测试可分别注入仓库和文件服务。
    private readonly repository: LibraryRepository, // 业务=读取文献、附件、笔记与批注，范围=LibraryRepository，默认=无，影响=不直接访问数据库。
    private readonly attachmentService: AttachmentService, // 业务=解析并打开全部附件，范围=AttachmentService，默认=无，影响=统一编辑器与系统应用降级。
    private readonly journalMetrics: JournalMetricsService // 业务=读取 IF/Q区/SCI升级版，范围=只读 JSON 服务，默认=无，影响=文件异常时仅隐藏指标。
  ) {}

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView; // 保存视图；业务=后续选择文献更新 HTML，范围=WebviewView，默认=undefined，影响=仅保留当前宿主实例。
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [] }; // 配置 Webview；参数业务=只启用消息脚本且禁止本地资源，范围=options，默认=脚本 false，影响=无文件读取权限。
    webviewView.webview.html = this.renderPlaceholder("在上方文献库中选择一篇文献。"); // 设置初始内容；参数业务=提示交互，范围=安全文本，默认=无，影响=不发网络请求。
    webviewView.webview.onDidReceiveMessage((message: DetailsMessage) => void this.handleMessage(message)); // 监听按钮；参数业务=把 Webview 操作路由到扩展宿主，范围=结构化消息，默认=无，影响=不允许 Webview 直接访问文件。
    if (this.currentItem) {
      void this.showItem(this.currentItem); // 恢复当前详情；参数业务=视图重建后保持选择，范围=ZoteroItem，默认=无，影响=重新验证附件状态。
    }
  }

  public get selectedItem(): ZoteroItem | undefined {
    return this.currentItem; // 返回当前文献；业务=命令面板无树参数时使用，范围=ZoteroItem/undefined，默认=undefined，影响=只读引用。
  }

  public async showItem(item: ZoteroItem): Promise<void> {
    this.currentItem = item; // 记录选择；业务=详情按钮定位当前条目，范围=ZoteroItem，默认=无，影响=后续命令以此为上下文。
    const token = ++this.renderToken; // 生成渲染令牌；业务=防止快速切换时旧请求覆盖新文献，范围=递增整数，默认=0，影响=每次选择加1。
    if (this.view) {
      this.view.webview.html = this.renderPlaceholder(`正在读取：${itemTitle(item)}`); // 显示加载状态；参数业务=反馈附件/批注请求，范围=安全标题，默认=无，影响=不阻塞树选择。
    }

    const attachmentItems = [...this.repository.getAttachments(item.key)]; // 读取全部附件；业务=显示 Excel、Word、TXT、HTML、媒体和未知文件，范围=附件数组，默认=[]，影响=每个本地附件最多一次路径解析。
    const pdfItems = attachmentItems.filter(isPdfAttachment); // 筛选 PDF；参数业务=批注仅属于 PDF，范围=全部附件，默认=[]，影响=不把其他格式请求为批注父项。
    const [resolvedAttachments, journalMetricBadges] = await Promise.all([ // 并行读取附件和指标；业务=降低详情等待时间，范围=两个只读任务，默认=无，影响=总耗时取较慢任务。
      Promise.all(attachmentItems.map((attachment) => this.attachmentService.resolveAttachment(attachment))), // 解析地址；参数业务=显示全部附件路径、URL、大小和状态，范围=附件数组，默认=[]，影响=同篇附件并行请求本机 API。
      this.journalMetrics.getBadges(itemPublication(item)) // 读取指标；参数业务=按期刊名查本地JSON，范围=期刊字符串，默认=[]，影响=不访问网络和数据库。
    ]);
    let notes: ZoteroItem[] = []; // 初始化笔记；业务=离线时保持空数组，范围=ZoteroItem[]，默认=[]，影响=不显示错误占位。
    let annotations: ZoteroItem[] = []; // 初始化批注；业务=离线时保持空数组，范围=ZoteroItem[]，默认=[]，影响=不影响 PDF 打开。

    if (this.repository.state.connected) {
      try {
        const children = await this.repository.getChildren(item.key); // 读取文献子项；参数业务=提取 Zotero 笔记，范围=item key，默认缓存优先，影响=首次选择一个分页请求。
        notes = children.filter((child) => child.data.itemType === "note"); // 过滤笔记；参数业务=排除附件，范围=子项数组，默认=[]，影响=保留全部子笔记。
        const annotationGroups = await Promise.all(pdfItems.map(async (attachment) => { // 并行读取 PDF 子项；业务=提取批注，范围=PDF 附件数组，默认=[]，影响=每个 PDF 首次一个本机请求。
          try {
            return await this.repository.getChildren(attachment.key); // 读取附件子项；参数业务=得到 annotation，范围=attachment key，默认缓存优先，影响=失败由内部 catch 隔离。
          } catch {
            return []; // 单附件失败回退空；业务=不阻断其他附件详情，范围=空数组，默认=无，影响=该附件批注暂不显示。
          }
        }));
        annotations = annotationGroups.flat().filter((child) => child.data.itemType === "annotation"); // 合并批注；参数业务=显示所有 PDF 批注，范围=二维数组，默认=[]，影响=保持附件顺序。
      } catch {
        notes = []; // 文献子项失败清空笔记；业务=详情仍可展示元数据和 PDF，范围=[]，默认=无，影响=不抛出全页错误。
      }
    }

    if (token !== this.renderToken || !this.view) {
      return; // 丢弃过期渲染；业务=快速切换保持新文献，范围=当前异步任务，默认=无，影响=旧数据不进入 Webview。
    }

    const details: ItemDetails = { item, attachments: resolvedAttachments, notes, annotations, journalMetrics: journalMetricBadges, offline: !this.repository.state.connected }; // 组装详情；业务=单一渲染输入，范围=ItemDetails，默认=无，影响=不包含可写句柄。
    this.view.webview.html = this.renderDetails(details); // 更新 Webview；参数业务=显示完整只读详情，范围=安全 HTML，默认=无，影响=替换前一文献内容。
  }

  public async refreshCurrent(): Promise<void> {
    if (this.currentItem) {
      const freshItem = this.repository.getItem(this.currentItem.key) ?? this.currentItem; // 读取刷新后对象；参数业务=反映 Zotero 元数据变化，范围=ZoteroItem，默认=旧对象，影响=条目删除时仍保留最后详情。
      await this.showItem(freshItem); // 重绘详情；参数业务=更新附件笔记批注，范围=ZoteroItem，默认=无，影响=触发必要的本机请求。
    }
  }

  private async handleMessage(message: DetailsMessage): Promise<void> {
    const item = this.currentItem; // 读取当前上下文；业务=所有按钮限定所选文献，范围=ZoteroItem/undefined，默认=undefined，影响=视图未选时忽略。
    if (!item) {
      return; // 无选择退出；业务=避免构造空 URI，范围=当前函数，默认=无，影响=无提示噪声。
    }

    if (message.type === "openAttachment" && message.attachmentKey) {
      const attachment = this.repository.getAttachments(item.key).find((candidate) => candidate.key === message.attachmentKey); // 查找所属附件；参数业务=防止 Webview 传任意 key，范围=当前文献附件，默认=undefined，影响=只允许已加载对象。
      if (attachment) {
        await this.attachmentService.openAttachment(attachment); // 打开指定附件；参数业务=尊重用户选择，范围=ZoteroItem，默认=无，影响=在当前编辑器或网页中打开。
      }
      return; // 结束消息；业务=避免继续匹配其他动作，范围=当前函数，默认=无，影响=一次点击只执行一次。
    }

    if (message.type === "openAttachmentExternal" && message.attachmentKey) {
      const attachment = this.repository.getAttachments(item.key).find((candidate) => candidate.key === message.attachmentKey); // 查找所属附件；参数业务=防止 Webview 传任意 key，范围=当前文献附件，默认=undefined，影响=只允许当前条目附件。
      if (attachment) {
        await this.attachmentService.openAttachmentExternal(attachment); // 使用系统应用；参数业务=Office或视频明确交给 Windows 关联程序，范围=ZoteroItem，默认=无，影响=启动外部应用。
      }
      return; // 结束消息；业务=一次点击只执行系统打开，范围=当前函数，默认=无，影响=不会同时创建编辑器标签页。
    }

    if (message.type === "copyAttachmentPath" && message.attachmentKey) {
      const attachment = this.repository.getAttachments(item.key).find((candidate) => candidate.key === message.attachmentKey); // 查找当前附件；参数业务=限制复制范围，范围=当前文献附件，默认=undefined，影响=Webview不能指定任意文件。
      if (!attachment) {
        return; // 非当前文献附件；业务=拒绝不可信 key，范围=当前函数，默认=无，影响=不访问路径。
      }
      const resolved = await this.attachmentService.resolveAttachment(attachment); // 重新验证地址；参数业务=复制最新本地路径或网页 URL，范围=ZoteroItem，默认=无，影响=只读 API/stat 并复用缓存。
      const targetAddress = resolved.filePath || resolved.externalUrl; // 选择可复制地址；业务=本地文件优先，范围=绝对路径/URL/undefined，默认=undefined，影响=链接附件也可复制。
      if (!targetAddress) {
        void vscode.window.showWarningMessage("该附件尚未解析出本地路径或网页地址。"); // 提示失败；参数业务=解释按钮结果，范围=固定字符串，默认=无，影响=不写剪贴板。
        return; // 无路径退出；业务=防止复制空文本，范围=当前函数，默认=无，影响=保留原剪贴板。
      }
      await vscode.env.clipboard.writeText(targetAddress); // 写入剪贴板；参数业务=复制 Windows 绝对路径或 http URL，范围=已验证地址，默认=无，影响=替换系统剪贴板文本。
      void vscode.window.showInformationMessage("附件地址已复制。"); // 提示成功；参数业务=确认剪贴板写入，范围=固定字符串，默认=无，影响=一次性通知。
      return; // 结束消息；业务=一次点击只复制地址，范围=当前函数，默认=无，影响=不会同时打开附件。
    }

    if (message.type === "openInZotero") {
      await vscode.commands.executeCommand("antigravityZotero.openInZotero", item); // 调用统一命令；参数业务=定位文献，范围=命令 ID/ZoteroItem，默认=无，影响=启动或聚焦 Zotero。
      return; // 结束消息；业务=单动作，范围=当前函数，默认=无，影响=不继续处理。
    }

    if (message.type === "openDoi") {
      await vscode.commands.executeCommand("antigravityZotero.openDoi", item); // 调用统一 DOI 命令；参数业务=打开论文网页，范围=命令 ID/ZoteroItem，默认=无，影响=使用系统浏览器。
      return; // 结束消息；业务=单动作，范围=当前函数，默认=无，影响=不继续处理。
    }

    if (message.type === "openAnnotation" && message.attachmentKey) {
      await vscode.commands.executeCommand("antigravityZotero.openAnnotation", { attachmentKey: message.attachmentKey, annotationKey: message.annotationKey, page: message.page }); // 调用批注命令；参数业务=精确定位页码和批注，范围=结构化对象，默认=无，影响=在 Zotero PDF 阅读器定位。
    }
  }

  private renderPlaceholder(message: string): string {
    const nonce = randomBytes(16).toString("hex"); // 生成 nonce；参数业务=满足 CSP，范围=16随机字节/hex，默认=无，影响=每次渲染值不同。
    return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'"><meta name="viewport" content="width=device-width,initial-scale=1"><style nonce="${nonce}">body{padding:14px;color:var(--vscode-foreground);font-family:var(--vscode-font-family);font-size:var(--vscode-font-size)}.placeholder{color:var(--vscode-descriptionForeground);line-height:1.6}</style></head><body><p class="placeholder">${this.escapeHtml(message)}</p></body></html>`; // 返回占位页；业务=无脚本安全提示，范围=完整 HTML，默认=无，影响=只使用主题颜色。
  }

  private renderDetails(details: ItemDetails): string {
    const nonce = randomBytes(16).toString("hex"); // 生成 CSP nonce；参数业务=授权本次样式和脚本，范围=16随机字节/hex，默认=无，影响=其他内联代码被阻止。
    const item = details.item; // 缩短条目引用；业务=减少模板重复，范围=ZoteroItem，默认=无，影响=只读。
    const title = this.escapeHtml(itemTitle(item)); // 转义标题；参数业务=防止 HTML 注入，范围=任意字符串，默认=无，影响=原字符安全显示。
    const translatedTitle = itemTranslatedTitle(item); // 读取中文译题；业务=判断当前主标题是否来自 Extra，范围=字符串，默认=""，影响=有译题时显示原文副标题。
    const originalTitle = itemOriginalTitle(item); // 读取原文标题；业务=保留 Zotero API title，范围=字符串，默认=无标题，影响=译题存在时仍可核对英文题名。
    const originalTitleHtml = translatedTitle && translatedTitle !== originalTitle ? `<div class="original"><span>原文标题：</span>${this.escapeHtml(originalTitle)}</div>` : ""; // 生成原文副标题；业务=中英文同屏且中文为主，范围=安全 HTML，默认=""，影响=未翻译条目不重复显示。
    const authors = this.escapeHtml(creatorText(item) || "未记录作者"); // 转义作者；参数业务=显示完整作者，范围=字符串，默认=未记录作者，影响=不执行标签。
    const publication = this.escapeHtml(itemPublication(item) || "未记录期刊"); // 转义期刊；参数业务=显示来源，范围=字符串，默认=未记录期刊，影响=安全显示。
    const year = this.escapeHtml(itemYear(item) || "未记录年份"); // 转义年份；参数业务=显示日期信息，范围=字符串，默认=未记录年份，影响=无排序作用。
    const bibliographicLine = [item.data.volume && `卷 ${item.data.volume}`, item.data.issue && `期 ${item.data.issue}`, item.data.pages && `页 ${item.data.pages}`].filter(Boolean).join(" · "); // 组合卷期页；参数业务=紧凑展示，范围=字符串数组，默认=""，影响=缺失字段自动跳过。
    const tagsHtml = (item.data.tags ?? []).length > 0 ? (item.data.tags ?? []).map((tag) => `<span class="tag">${this.escapeHtml(tag.tag)}</span>`).join("") : '<span class="muted">无标签</span>'; // 渲染标签；参数业务=快速浏览，范围=安全 span，默认=无标签，影响=只读不可编辑。
    const abstractText = itemAbstract(item) || "未记录摘要。"; // 读取主摘要；业务=中文译文优先且自动回退原文，范围=字符串，默认=未记录摘要，影响=与 Zotero 翻译界面一致。
    const translatedAbstract = itemTranslatedAbstract(item); // 读取中文摘要；业务=判断是否需要保留原文折叠区，范围=字符串，默认=""，影响=未翻译时不重复渲染。
    const originalAbstract = itemOriginalAbstract(item); // 读取原文摘要；业务=支持核对英文术语，范围=字符串，默认=""，影响=不覆盖中文主摘要。
    const originalAbstractHtml = translatedAbstract && originalAbstract && translatedAbstract !== originalAbstract ? `<details><summary>查看原文摘要</summary><div class="abstract original-abstract">${this.escapeHtml(originalAbstract)}</div></details>` : ""; // 生成原文摘要折叠区；业务=默认突出中文并按需查看英文，范围=安全 HTML，默认=""，影响=减少侧栏冗长。
    const journalMetricsHtml = details.journalMetrics.length > 0 ? `<div class="journal-metrics">${details.journalMetrics.map((badge) => `<span class="metric metric-${badge.tone}">${this.escapeHtml(badge.label)}</span>`).join("")}</div>` : ""; // 渲染期刊指标；业务=标题下显示IF/Q区/SCI升级版，范围=安全标签，默认=""，影响=无数据时不留空白。
    const attachmentHtml = this.renderAttachments(details.attachments); // 渲染附件；参数业务=显示全部类型、地址和打开按钮，范围=ResolvedAttachment[]，默认=空提示，影响=按钮传 attachment key。
    const notesHtml = this.renderNotes(details.notes); // 渲染笔记；参数业务=显示纯文本摘要，范围=ZoteroItem[]，默认=空提示，影响=不执行笔记 HTML。
    const annotationsHtml = this.renderAnnotations(details.annotations); // 渲染批注；参数业务=显示页码和摘录，范围=ZoteroItem[]，默认=空提示，影响=按钮定位 Zotero。
    const offlineBanner = details.offline ? '<div class="banner">当前为离线缓存；已解析路径的附件仍可打开，笔记和批注可能不是最新版本。</div>' : ""; // 渲染离线提示；业务=避免把缓存误认为实时，范围=安全固定 HTML，默认=""，影响=在线时不占空间。
    const doiButton = item.data.DOI || item.data.url ? '<button class="secondary" data-action="openDoi">打开 DOI / 网页</button>' : ""; // 渲染外链按钮；业务=无本地附件时提供替代，范围=固定 HTML，默认=""，影响=仅有 DOI/URL 时显示。

    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style nonce="${nonce}">
    :root{color-scheme:light dark}body{padding:0 12px 18px;color:var(--vscode-foreground);font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);line-height:1.5}h1{font-size:16px;line-height:1.35;margin:12px 0 4px;letter-spacing:0}h2{font-size:13px;margin:18px 0 7px;padding-top:8px;border-top:1px solid var(--vscode-panel-border);letter-spacing:0}.meta,.muted,.original{color:var(--vscode-descriptionForeground)}.meta{margin:3px 0}.original{margin:0 0 8px;font-size:12px;line-height:1.45;overflow-wrap:anywhere}.original span{font-weight:600}.journal-metrics{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0 10px}.metric{display:inline-block;padding:2px 6px;border-radius:3px;font-size:12px;line-height:1.45}.metric-high{color:#b42318;background:#fee4e2}.metric-medium{color:#6941c6;background:#f0e7fe}.metric-low{color:#287d3c;background:#dff3e4}.metric-neutral{color:#a34f00;background:#ffead5}.actions{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}.banner{padding:7px 9px;margin:10px 0;border-left:3px solid var(--vscode-editorWarning-foreground);background:var(--vscode-textBlockQuote-background)}button{border:1px solid transparent;padding:5px 9px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);cursor:pointer;font:inherit}button:hover{background:var(--vscode-button-hoverBackground)}button.secondary{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}button.secondary:hover{background:var(--vscode-button-secondaryHoverBackground)}button:disabled{cursor:not-allowed;opacity:.55}.tag{display:inline-block;margin:2px 4px 2px 0;padding:1px 5px;border:1px solid var(--vscode-widget-border);font-size:12px}.entry{padding:7px 0;border-bottom:1px solid var(--vscode-panel-border)}.entry:last-child{border-bottom:0}.entry-title{font-weight:600;overflow-wrap:anywhere}.entry-path{font-size:12px;color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}.abstract{white-space:pre-wrap;overflow-wrap:anywhere}.error{color:var(--vscode-errorForeground)}.annotation{padding-left:8px;border-left:2px solid var(--vscode-textLink-foreground)}details{margin-top:10px;border-top:1px dashed var(--vscode-panel-border);padding-top:8px}summary{cursor:pointer;color:var(--vscode-textLink-foreground)}.original-abstract{margin-top:8px;color:var(--vscode-descriptionForeground)}
  </style>
</head>
<body>
  ${offlineBanner}
  <h1>${title}</h1>
  ${originalTitleHtml}
  ${journalMetricsHtml}
  <h2>${translatedAbstract ? "中文摘要" : "摘要"}</h2><div class="abstract">${this.escapeHtml(abstractText)}</div>${originalAbstractHtml}
  <h2>附件（${details.attachments.length}）</h2>${attachmentHtml}
  <h2>文献信息</h2>
  <div class="meta">${authors}</div>
  <div class="meta">${publication} · ${year}${bibliographicLine ? ` · ${this.escapeHtml(bibliographicLine)}` : ""}</div>
  <div class="actions"><button data-action="openInZotero">在 Zotero 中定位</button>${doiButton}</div>
  <h2>标签</h2><div>${tagsHtml}</div>
  <h2>笔记（${details.notes.length}）</h2>${notesHtml}
  <h2>批注（${details.annotations.length}）</h2>${annotationsHtml}
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.addEventListener("click", (event) => {
      const target = event.target instanceof HTMLElement ? event.target.closest("button[data-action]") : null;
      if (!target) return;
      vscode.postMessage({
        type: target.dataset.action,
        attachmentKey: target.dataset.attachmentKey,
        annotationKey: target.dataset.annotationKey,
        page: target.dataset.page
      });
    });
  </script>
</body>
</html>`; // 返回详情页；业务=完整只读 UI，范围=带 nonce 的 HTML，默认=无，影响=消息只能触发白名单命令。
  }

  private renderAttachments(attachments: readonly ResolvedAttachment[]): string {
    if (attachments.length === 0) {
      return '<p class="muted">该文献没有附件。</p>'; // 返回空提示；业务=明确无附件，范围=固定 HTML，默认=无，影响=用户可使用 DOI/Zotero。
    }
    return attachments.map((attachment, index) => { // 遍历附件；业务=全部格式分别操作，范围=ResolvedAttachment[]，默认=[]，影响=每项最多三个按钮。
      const title = this.escapeHtml(attachmentDisplayName(attachment.item, index)); // 生成附件名；参数业务=区分格式和版本，范围=字符串，默认=类型序号，影响=不显示空标题。
      const typeLabel = this.escapeHtml(attachmentTypeLabel(attachment.item)); // 生成类型标签；参数业务=将 xlsx 显示为 Excel，范围=安全字符串，默认=附件，影响=快速识别。
      const mimeType = this.escapeHtml(attachment.item.data.contentType || "未知 MIME"); // 生成 MIME；参数业务=诊断 Zotero 识别结果，范围=安全字符串，默认=未知 MIME，影响=不决定路径。
      const targetAddress = attachment.filePath || attachment.externalUrl; // 选择显示地址；业务=本地绝对路径优先，范围=路径/URL/undefined，默认=undefined，影响=链接附件也有地址。
      const pathText = targetAddress ? this.escapeHtml(targetAddress) : "尚未解析本地路径或网页地址"; // 生成地址文本；业务=路径完整可见，范围=安全字符串，默认=提示，影响=不创建可执行 file 链接。
      const sizeText = typeof attachment.fileSize === "number" ? this.formatBytes(attachment.fileSize) : ""; // 格式化大小；业务=区分多个文件，范围=字节数/空，默认=""，影响=不读取文件内容。
      const canOpen = attachment.exists || Boolean(attachment.externalUrl); // 判断可打开；业务=本地存在或网页 URL 都允许，范围=布尔值，默认=false，影响=无效附件禁用按钮。
      const stateHtml = canOpen ? `<span class="muted">${this.escapeHtml(sizeText)}</span>` : `<span class="error">${this.escapeHtml(attachment.error || "附件不可用")}</span>`; // 渲染状态；业务=打开前明确有效性，范围=安全 HTML，默认=附件不可用，影响=错误不阻断其他项。
      const disabled = canOpen ? "" : " disabled"; // 生成禁用属性；业务=防止重复失败，范围=空串/disabled，默认=disabled，影响=无目标不可点击。
      const copyDisabled = targetAddress ? "" : " disabled"; // 生成复制禁用属性；业务=只复制已解析地址，范围=空串/disabled，默认=disabled，影响=不写空剪贴板。
      const kind = attachmentKind(attachment.item); // 读取类别；业务=网页只显示一次打开按钮，范围=AttachmentKind，默认=other，影响=本地文件保留编辑器和系统两种入口。
      const primaryButtonLabel = kind === "link" ? "打开网页" : "在编辑器中打开"; // 生成主按钮文案；业务=避免网页误称编辑器打开，范围=两个固定字符串，默认=编辑器中打开，影响=只改显示。
      const externalButton = kind === "link" ? "" : `<button class="secondary" data-action="openAttachmentExternal" data-attachment-key="${this.escapeHtml(attachment.item.key)}"${disabled}>系统应用打开</button>`; // 生成系统按钮；业务=本地文件明确选择 Windows 关联程序，范围=安全 HTML/空，默认=空，影响=网页不出现重复按钮。
      return `<div class="entry"><div class="entry-title"><span class="tag">${typeLabel}</span>${title}</div><div class="muted">${mimeType}</div><div class="entry-path">${pathText}</div><div class="actions"><button data-action="openAttachment" data-attachment-key="${this.escapeHtml(attachment.item.key)}"${disabled}>${primaryButtonLabel}</button>${externalButton}<button class="secondary" data-action="copyAttachmentPath" data-attachment-key="${this.escapeHtml(attachment.item.key)}"${copyDisabled}>复制附件地址</button>${stateHtml}</div></div>`; // 返回附件行；业务=类型、MIME、地址、打开和复制同屏，范围=安全 HTML，默认=无，影响=附件 key 经转义传回。
    }).join(""); // 合并附件；参数业务=形成连续列表，范围=HTML 数组，默认=""，影响=保持 Zotero 附件顺序。
  }

  private renderNotes(notes: readonly ZoteroItem[]): string {
    if (notes.length === 0) {
      return '<p class="muted">没有子笔记，或当前处于离线模式。</p>'; // 返回空提示；业务=解释缓存限制，范围=固定 HTML，默认=无，影响=不误报 API 故障。
    }
    return notes.map((note) => `<div class="entry">${this.escapeHtml(this.stripHtml(note.data.note || "空笔记").slice(0, 800))}</div>`).join(""); // 渲染纯文本笔记；参数业务=防止执行 Zotero HTML，范围=每条最多800字符，默认=空笔记，影响=控制侧栏长度。
  }

  private renderAnnotations(annotations: readonly ZoteroItem[]): string {
    if (annotations.length === 0) {
      return '<p class="muted">没有 PDF 批注，或当前处于离线模式。</p>'; // 返回空提示；业务=解释无数据，范围=固定 HTML，默认=无，影响=不阻断 PDF 阅读。
    }
    return annotations.map((annotation) => { // 遍历批注；业务=逐条显示摘录和定位，范围=ZoteroItem[]，默认=[]，影响=按 Zotero 顺序。
      const text = annotation.data.annotationText || annotation.data.annotationComment || annotation.data.annotationType || "批注"; // 选择可见内容；业务=优先摘录，其次评论，范围=字符串，默认=批注，影响=空批注仍可定位。
      const page = annotation.data.annotationPageLabel || ""; // 读取页码；业务=生成定位 URI，范围=页标签字符串，默认=""，影响=空页码仍可按 annotation key 定位。
      const attachmentKey = annotation.data.parentItem || ""; // 读取父 PDF；业务=构造 open-pdf URI，范围=附件 key，默认=""，影响=无父键按钮禁用。
      const disabled = attachmentKey ? "" : " disabled"; // 生成禁用属性；业务=防止无附件批注错误跳转，范围=空串/disabled，默认=disabled，影响=不改变显示。
      return `<div class="entry annotation"><div>${this.escapeHtml(text.slice(0, 600))}</div><div class="actions"><button class="secondary" data-action="openAnnotation" data-attachment-key="${this.escapeHtml(attachmentKey)}" data-annotation-key="${this.escapeHtml(annotation.key)}" data-page="${this.escapeHtml(page)}"${disabled}>在 Zotero 中定位${page ? ` · 第 ${this.escapeHtml(page)} 页` : ""}</button></div></div>`; // 返回批注行；业务=精确跳转，范围=安全 HTML，默认=无，影响=参数通过 dataset 传回。
    }).join(""); // 合并批注；参数业务=形成列表，范围=HTML 数组，默认=""，影响=不嵌套卡片。
  }

  private stripHtml(value: string): string {
    return value.replace(/<style[\s\S]*?<\/style>/giu, " ").replace(/<script[\s\S]*?<\/script>/giu, " ").replace(/<[^>]+>/gu, " ").replace(/&nbsp;/giu, " ").replace(/\s+/gu, " ").trim(); // 去除 HTML；参数业务=笔记只读纯文本，范围=任意字符串，默认=无，影响=不执行脚本且压缩空白。
  }

  private escapeHtml(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"); // 转义 HTML；参数业务=阻止元数据注入，范围=任意字符串，默认=无，影响=保持可见字符语义。
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`; // 返回字节；业务=小文件精确显示，范围=0–1023，默认=无，影响=不四舍五入。
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`; // 返回 KB；业务=常见小附件，范围=1KB–1MB，默认=无，影响=保留1位小数。
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; // 返回 MB；业务=PDF 大小展示，范围=>=1MB，默认=无，影响=保留1位小数。
  }
}
