// pdfService.ts | 解析 Zotero 本地附件路径并在 VS Code兼容 PDF 编辑器中打开 | Codex | 2026-07-26
import { stat } from "node:fs/promises"; // 引入文件元数据 API；业务=验证附件存在和大小，范围=本地只读 stat，默认=无，影响=不修改 PDF。
import * as vscode from "vscode"; // 引入扩展宿主 API；业务=解析 file URI、QuickPick 和打开编辑器，范围=VS Code兼容 API，默认=无，影响=仅在宿主运行。
import type { LibraryRepository } from "./libraryRepository"; // 引入仓库类型；业务=读取附件与缓存路径，范围=类型导入，默认=无，影响=运行时由构造参数注入。
import type { ResolvedAttachment, ZoteroItem } from "./types"; // 引入附件类型；业务=约束解析结果，范围=类型导入，默认=无，影响=编译期安全。
import type { ZoteroLocalApiClient } from "./zoteroApi"; // 引入客户端类型；业务=获取 file/view/url，范围=类型导入，默认=无，影响=运行时由构造参数注入。

export class PdfService {
  public constructor( // 业务目标=集中处理 PDF 解析与打开；关键参数与默认=三个回调均必填；替换示例=测试可注入临时路径客户端。
    private readonly api: ZoteroLocalApiClient, // 业务=在线解析附件 URL，范围=loopback GET 客户端，默认=无，影响=Zotero 关闭时回退缓存。
    private readonly repository: LibraryRepository, // 业务=读取附件和路径缓存，范围=仓库实例，默认=无，影响=不复制 PDF。
    private readonly persistCache: () => Promise<void> // 业务=路径解析成功后落盘，范围=异步无参函数，默认=无，影响=提供离线打开能力。
  ) {}

  public async resolveAttachment(attachment: ZoteroItem): Promise<ResolvedAttachment> {
    const cachedPath = this.repository.getCachedAttachmentPath(attachment.key); // 读取缓存路径；业务=减少 API 请求并支持离线，范围=绝对路径/undefined，默认=undefined，影响=先验证存在。
    if (cachedPath) {
      const cachedResult = await this.inspectPath(attachment, cachedPath); // 检查缓存；参数业务=防止文件移动后误报，范围=附件/路径，默认=无，影响=只发本地 stat。
      if (cachedResult.exists) {
        return cachedResult; // 返回有效缓存；业务=即时详情，范围=ResolvedAttachment，默认=无，影响=不访问 Zotero API。
      }
    }

    if (!this.repository.state.connected) {
      return { item: attachment, filePath: cachedPath, exists: false, error: "Zotero 未连接且没有可用的本地路径缓存。" }; // 返回离线结果；业务=详情显示明确原因，范围=ResolvedAttachment，默认=无，影响=不抛出导致整页失败。
    }

    try {
      const response = await this.api.getText(`/users/0/items/${encodeURIComponent(attachment.key)}/file/view/url`); // 获取 file URL；参数业务=由 Zotero 解析导入/链接附件，范围=附件 key，默认=无，影响=不依赖数据目录布局。
      const uri = vscode.Uri.parse(response.data, true); // 严格解析 URI；参数业务=正确处理中文和百分号，范围=file:// URL，默认=strict false，影响=true 拒绝畸形转义。
      if (uri.scheme !== "file") {
        return { item: attachment, exists: false, error: `Zotero 返回的不是本地文件 URI：${uri.scheme}` }; // 拒绝非文件地址；业务=避免交给本地编辑器错误协议，范围=ResolvedAttachment，默认=无，影响=保留其他操作入口。
      }
      const result = await this.inspectPath(attachment, uri.fsPath); // 检查真实文件；参数业务=确认路径存在与大小，范围=绝对路径，默认=无，影响=只读 stat。
      if (result.exists && result.filePath) {
        this.repository.rememberAttachmentPath(attachment.key, result.filePath); // 保存路径；参数业务=离线打开，范围=附件 key/绝对路径，默认=无，影响=仅更新扩展缓存。
        await this.persistCache(); // 持久化快照；参数=无，默认=无，影响=写入 globalStorage JSON，不写 Zotero。
      }
      return result; // 返回解析结果；业务=详情或打开命令使用，范围=ResolvedAttachment，默认=无，影响=包含文件大小。
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error); // 规范错误；参数业务=详情显示，范围=任意异常，默认=无，影响=不泄漏对象结构。
      return { item: attachment, exists: false, error: message }; // 返回失败而非抛出；业务=一个坏附件不阻断其他附件，范围=ResolvedAttachment，默认=无，影响=用户仍可打开 Zotero/DOI。
    }
  }

  public async openItemPdf(item: ZoteroItem): Promise<void> {
    const pdfAttachments = this.repository.getAttachments(item.key).filter((attachment) => attachment.data.contentType === "application/pdf"); // 筛选 PDF；参数业务=排除网页和快照，范围=附件数组，默认=[]，影响=无 PDF 时显示提示。
    if (pdfAttachments.length === 0) {
      void vscode.window.showWarningMessage("该文献没有 PDF 附件，可改用“在 Zotero 中定位”或打开 DOI。"); // 显示提示；参数业务=给出替代操作，范围=字符串，默认=无，影响=不抛异常。
      return; // 结束命令；业务=避免访问不存在附件，范围=当前函数，默认=无，影响=无副作用。
    }

    let selected = pdfAttachments[0]; // 默认首个附件；业务=单 PDF 零额外交互，范围=ZoteroItem/undefined，默认=第一项，影响=多 PDF 时会被 QuickPick 覆盖。
    if (pdfAttachments.length > 1) {
      const options = pdfAttachments.map((attachment) => ({ label: attachment.data.title || attachment.data.filename || "PDF 附件", description: attachment.data.filename, attachment })); // 构建选项；参数业务=区分多个版本，范围=QuickPick 数组，默认=无，影响=显示标题和文件名。
      const picked = await vscode.window.showQuickPick(options, { placeHolder: "选择要在编辑器中打开的 PDF", matchOnDescription: true }); // 显示选择器；参数业务=避免静默选错版本，范围=选项/配置，默认=无，影响=用户取消时不打开。
      selected = picked?.attachment; // 读取选择；业务=确定附件，范围=ZoteroItem/undefined，默认=undefined，影响=取消进入下一分支。
    }
    if (!selected) {
      return; // 用户取消；业务=无副作用退出，范围=当前函数，默认=无，影响=不显示错误。
    }
    await this.openAttachment(selected); // 打开附件；参数业务=复用路径验证和回退，范围=ZoteroItem，默认=无，影响=在编辑器新建 PDF 标签页。
  }

  public async openAttachment(attachment: ZoteroItem): Promise<void> {
    const resolved = await this.resolveAttachment(attachment); // 解析路径；参数业务=支持导入和链接文件，范围=ZoteroItem，默认=无，影响=可能发一个本机 API 请求。
    if (!resolved.exists || !resolved.filePath) {
      void vscode.window.showErrorMessage(`无法打开 PDF：${resolved.error ?? "本地文件不存在"}`); // 显示错误；参数业务=明确文件问题，范围=字符串，默认=无，影响=不触发默认编辑器。
      return; // 结束；业务=避免打开空 URI，范围=当前函数，默认=无，影响=其他功能不受影响。
    }

    const uri = vscode.Uri.file(resolved.filePath); // 创建文件 URI；参数业务=正确编码 Windows 中文路径，范围=绝对路径，默认=无，影响=不手工拼 file://。
    const viewType = vscode.workspace.getConfiguration("antigravityZotero").get<string>("pdfViewType", "pdf.view"); // 读取查看器；参数业务=允许替换 custom editor，范围=字符串，默认=pdf.view，影响=决定 PDF 渲染插件。
    try {
      await vscode.commands.executeCommand("vscode.openWith", uri, viewType, { preview: false }); // 用指定编辑器打开；参数业务=固定 PDF 视图，范围=命令/URI/viewType/options，默认=preview false，影响=创建持久标签页。
    } catch (error) {
      await vscode.commands.executeCommand("vscode.open", uri, { preview: false }); // 回退默认打开；参数业务=PDF 插件缺失仍可阅读，范围=命令/URI/options，默认=preview false，影响=由当前编辑器选择查看器。
      const reason = error instanceof Error ? error.message : String(error); // 规范原错误；参数业务=提示降级原因，范围=任意异常，默认=无，影响=不阻断回退。
      void vscode.window.showWarningMessage(`PDF 查看器“${viewType}”不可用，已使用默认方式打开。原因：${reason}`); // 显示降级提示；参数业务=便于修复配置，范围=字符串，默认=无，影响=PDF 已正常打开。
    }
  }

  private async inspectPath(attachment: ZoteroItem, filePath: string): Promise<ResolvedAttachment> {
    try {
      const fileStat = await stat(filePath); // 读取元数据；参数业务=验证文件和大小，范围=绝对路径，默认=无，影响=只读系统调用。
      const isFile = fileStat.isFile(); // 判断普通文件；业务=拒绝目录路径，范围=布尔值，默认=false，影响=只有文件可交给 PDF 编辑器。
      return { item: attachment, filePath, fileSize: isFile ? fileStat.size : undefined, exists: isFile, error: isFile ? undefined : "附件路径不是文件。" }; // 返回检查结果；业务=详情显示大小与状态，范围=ResolvedAttachment，默认=无，影响=不读取 PDF 内容。
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error); // 规范 stat 错误；参数业务=显示路径失效原因，范围=任意异常，默认=无，影响=不抛出阻断详情。
      return { item: attachment, filePath, exists: false, error: message }; // 返回失效路径；业务=允许用户转到 Zotero 修复，范围=ResolvedAttachment，默认=无，影响=不删除缓存键。
    }
  }
}
