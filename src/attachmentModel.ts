// attachmentModel.ts | 识别 Zotero 附件格式并生成跨编辑器展示信息 | Codex | 2026-07-27
import { extname } from "node:path"; // 引入路径扩展名解析；业务=从中文或空格文件名识别格式，范围=Node path，默认=无，影响=不访问文件系统。
import type { ZoteroItem } from "./types"; // 引入 Zotero 条目类型；业务=约束附件输入，范围=类型导入，默认=无，影响=运行时零依赖。

export type AttachmentKind = "pdf" | "office" | "text" | "html" | "image" | "audio" | "video" | "archive" | "data" | "other" | "link";

const EXTENSION_LABELS: Readonly<Record<string, string>> = { // 建立常见扩展名标签；业务=侧栏显示用户熟悉的文件类型，范围=小写扩展名，默认=后续 MIME 回退，影响=不决定打开程序。
  ".pdf": "PDF",
  ".doc": "Word",
  ".docx": "Word",
  ".xls": "Excel",
  ".xlsx": "Excel",
  ".ppt": "PowerPoint",
  ".pptx": "PowerPoint",
  ".txt": "TXT",
  ".rtf": "RTF",
  ".md": "Markdown",
  ".csv": "CSV",
  ".tsv": "TSV",
  ".html": "HTML",
  ".htm": "HTML",
  ".mp4": "MP4",
  ".mov": "MOV",
  ".avi": "AVI",
  ".mkv": "MKV",
  ".mp3": "MP3",
  ".wav": "WAV",
  ".zip": "ZIP",
  ".7z": "7Z",
  ".rar": "RAR"
};

export function attachmentExtension(attachment: ZoteroItem): string {
  const filename = attachment.data.filename || attachment.data.title || ""; // 选择文件名；业务=filename 缺失时仍可从标题识别，范围=字符串，默认=""，影响=不修改 Zotero 字段。
  return extname(filename).toLocaleLowerCase(); // 提取小写扩展名；参数业务=统一 DOCX/docx，范围=含点扩展名/空，默认=""，影响=多点文件只取最后一段。
}

export function isPdfAttachment(attachment: ZoteroItem): boolean {
  return attachment.data.contentType?.toLocaleLowerCase() === "application/pdf" || attachmentExtension(attachment) === ".pdf"; // 联合 MIME 与扩展名；业务=兼容 Zotero 缺 MIME 的 PDF，范围=布尔值，默认=false，影响=仅决定专用查看器和批注。
}

export function attachmentKind(attachment: ZoteroItem): AttachmentKind {
  const contentType = attachment.data.contentType?.toLocaleLowerCase() ?? ""; // 规范 MIME；业务=忽略大小写，范围=字符串，默认=""，影响=后续前缀匹配。
  const extension = attachmentExtension(attachment); // 读取扩展名；业务=MIME 缺失时回退，范围=含点字符串，默认=""，影响=不访问磁盘。
  const linkMode = attachment.data.linkMode?.toLocaleLowerCase() ?? ""; // 规范链接模式；业务=识别 linked_url，范围=字符串，默认=""，影响=网页附件不误报本地文件。
  if (linkMode === "linked_url" || (!attachment.data.filename && /^https?:\/\//iu.test(String(attachment.data.url ?? "")))) {
    return "link"; // 返回网页链接；业务=允许复制和浏览器打开，范围=固定枚举，默认=无，影响=不请求本地文件。
  }
  if (isPdfAttachment(attachment)) {
    return "pdf"; // 返回 PDF；业务=保留 pdf.view 行为，范围=固定枚举，默认=无，影响=支持 Zotero 批注入口。
  }
  if ([".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp"].includes(extension) || /^(application\/(?:msword|vnd\.ms-|vnd\.openxmlformats-officedocument|vnd\.oasis\.opendocument))/u.test(contentType)) {
    return "office"; // 返回办公文档；业务=Antigravity 先开、失败交系统应用，范围=固定枚举，默认=无，影响=不解析二进制内容。
  }
  if ([".html", ".htm", ".xhtml"].includes(extension) || contentType === "text/html" || contentType === "application/xhtml+xml") {
    return "html"; // 返回 HTML；业务=可在编辑器查看源码，范围=固定枚举，默认=无，影响=不执行归档脚本。
  }
  if (contentType.startsWith("text/") || [".txt", ".rtf", ".md", ".tex", ".log"].includes(extension)) {
    return "text"; // 返回文本；业务=使用默认文本编辑器，范围=固定枚举，默认=无，影响=支持直接阅读修改但扩展不回写 Zotero 元数据。
  }
  if (contentType.startsWith("image/") || [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tif", ".tiff", ".svg"].includes(extension)) {
    return "image"; // 返回图片；业务=使用编辑器图片预览，范围=固定枚举，默认=无，影响=不解码原文件。
  }
  if (contentType.startsWith("audio/") || [".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg"].includes(extension)) {
    return "audio"; // 返回音频；业务=允许宿主或系统应用打开，范围=固定枚举，默认=无，影响=不保证内置播放。
  }
  if (contentType.startsWith("video/") || [".mp4", ".mov", ".avi", ".mkv", ".webm", ".wmv"].includes(extension)) {
    return "video"; // 返回视频；业务=允许尝试打开，范围=固定枚举，默认=无，影响=不保证 Antigravity 内置播放。
  }
  if ([".zip", ".7z", ".rar", ".tar", ".gz", ".bz2"].includes(extension) || /^(application\/(?:zip|x-7z-compressed|x-rar-compressed|x-tar|gzip))/u.test(contentType)) {
    return "archive"; // 返回压缩包；业务=显示路径并交给可用查看器，范围=固定枚举，默认=无，影响=扩展不自动解压。
  }
  if ([".csv", ".tsv", ".json", ".xml", ".yaml", ".yml", ".ris", ".bib"].includes(extension) || /^(application\/(?:json|xml|x-bibtex))/u.test(contentType)) {
    return "data"; // 返回结构化数据；业务=使用编辑器直接打开，范围=固定枚举，默认=无，影响=不解析或改写内容。
  }
  return "other"; // 返回其他格式；业务=仍显示、复制并尝试打开，范围=固定枚举，默认=无，影响=未知类型不被隐藏。
}

export function attachmentTypeLabel(attachment: ZoteroItem): string {
  const extension = attachmentExtension(attachment); // 读取扩展名；业务=优先显示具体格式，范围=含点字符串，默认=""，影响=不访问文件。
  const extensionLabel = EXTENSION_LABELS[extension]; // 查询友好标签；业务=将 xlsx 显示为 Excel，范围=字符串/undefined，默认=undefined，影响=仅界面文案。
  if (extensionLabel) {
    return extensionLabel; // 返回已知格式；业务=用户快速识别，范围=短标签，默认=无，影响=不改变打开策略。
  }
  const kindLabels: Readonly<Record<AttachmentKind, string>> = { pdf: "PDF", office: "办公文档", text: "文本", html: "HTML", image: "图片", audio: "音频", video: "视频", archive: "压缩包", data: "数据文件", other: "附件", link: "网页链接" }; // 建立类别回退；业务=MIME 存在但扩展名未知时显示，范围=全枚举映射，默认=无，影响=保证非空。
  return kindLabels[attachmentKind(attachment)]; // 返回类别；参数业务=覆盖全部 AttachmentKind，范围=字符串，默认=附件，影响=未知格式仍可操作。
}

export function attachmentDisplayName(attachment: ZoteroItem, index = 0): string {
  return attachment.data.title || attachment.data.filename || `${attachmentTypeLabel(attachment)} ${index + 1}`; // 选择可见名称；业务=区分多个附件，范围=标题/文件名/序号，默认=序号1，影响=不显示空行。
}
