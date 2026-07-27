// attachmentModel.test.ts | 验证 Zotero 全格式附件分类、标签和显示名称 | Codex | 2026-07-27
import { describe, expect, it } from "vitest"; // 引入测试 API；业务=组织附件分类断言，范围=Vitest，默认=无，影响=不启动扩展宿主。
import { attachmentDisplayName, attachmentExtension, attachmentKind, attachmentTypeLabel, isPdfAttachment } from "../src/attachmentModel"; // 引入纯函数；业务=验证用户可见格式识别，范围=内部模块，默认=无，影响=无文件系统调用。
import { makeAttachment, makeItem, makePdf } from "./fixtures"; // 引入夹具；业务=构造不同 MIME/扩展名，范围=内存对象，默认=无，影响=不读取真实 Zotero。

describe("attachmentModel", () => {
  it.each([ // 定义格式矩阵；业务=覆盖用户提出的 Excel、Word、TXT、HTML 和 MP4，范围=参数化用例，默认=无，影响=每行独立断言。
    ["table.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "office", "Excel"],
    ["protocol.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "office", "Word"],
    ["notes.txt", "text/plain", "text", "TXT"],
    ["snapshot.html", "text/html", "html", "HTML"],
    ["experiment.mp4", "video/mp4", "video", "MP4"],
    ["dataset.csv", "text/csv", "text", "CSV"],
    ["archive.zip", "application/zip", "archive", "ZIP"]
  ] as const)("将 %s 识别为 %s 类附件", (filename, contentType, expectedKind, expectedLabel) => {
    const attachment = makeAttachment("ATTACH01", "PARENT01", filename, contentType); // 构造附件；参数业务=使用矩阵文件名和MIME，范围=ZoteroItem，默认=导入文件，影响=只存在内存。
    expect(attachmentKind(attachment)).toBe(expectedKind); // 断言类别；参数业务=决定打开策略，范围=AttachmentKind，默认=无，影响=失败暴露格式回归。
    expect(attachmentTypeLabel(attachment)).toBe(expectedLabel); // 断言标签；参数业务=详情页类型徽标，范围=字符串，默认=无，影响=失败暴露用户文案回归。
  });

  it("在 MIME 缺失时仍按扩展名识别 PDF", () => {
    const attachment = makeAttachment("PDFKEY01", "PARENT01", "中文 文献.PDF", ""); // 构造无 MIME PDF；参数业务=模拟旧附件元数据，范围=大写扩展名，默认=无，影响=验证扩展名回退。
    expect(attachmentExtension(attachment)).toBe(".pdf"); // 断言扩展名规范；参数业务=忽略大小写，范围=.pdf，默认=无，影响=PDF策略稳定。
    expect(isPdfAttachment(attachment)).toBe(true); // 断言 PDF；参数业务=启用专用查看器，范围=布尔值，默认=false，影响=不误走通用二进制打开。
  });

  it("识别 Zotero 网页链接并保留标题", () => {
    const attachment = makeItem("LINKKEY1", { itemType: "attachment", title: "项目网页", linkMode: "linked_url", url: "https://example.org/data" }); // 构造 linked_url；参数业务=测试无 filename 网页，范围=http URL，默认=无，影响=不访问网络。
    expect(attachmentKind(attachment)).toBe("link"); // 断言网页类别；参数业务=启用浏览器打开，范围=link，默认=无，影响=不请求本地文件。
    expect(attachmentTypeLabel(attachment)).toBe("网页链接"); // 断言标签；参数业务=用户区分文件和网页，范围=固定字符串，默认=无，影响=详情可读。
    expect(attachmentDisplayName(attachment)).toBe("项目网页"); // 断言名称；参数业务=优先 Zotero 标题，范围=字符串，默认=无，影响=不显示泛化序号。
  });

  it("保留既有 PDF 附件识别", () => {
    const attachment = makePdf("PDFKEY02", "PARENT01"); // 构造标准 PDF；参数业务=确认旧行为兼容，范围=ZoteroItem，默认=key.pdf，影响=不访问真实文件。
    expect(attachmentKind(attachment)).toBe("pdf"); // 断言类别；参数业务=继续使用 pdf.view，范围=pdf，默认=无，影响=阅读体验不退化。
    expect(attachmentTypeLabel(attachment)).toBe("PDF"); // 断言标签；参数业务=详情徽标，范围=PDF，默认=无，影响=用户识别一致。
  });
});
