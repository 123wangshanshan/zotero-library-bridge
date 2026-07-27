// liveZotero.test.ts | 对本机 Zotero 9 实例执行只读端到端 API 与多格式附件验收 | Codex | 2026-07-27
import { fileURLToPath } from "node:url"; // 引入 file URL 转换；业务=验证 Zotero 返回的中文路径，范围=Node URL，默认=无，影响=不依赖 Antigravity vscode.Uri。
import { stat } from "node:fs/promises"; // 引入文件检查；业务=确认样本 PDF 存在，范围=只读 stat，默认=无，影响=不打开或修改文件。
import { describe, expect, it } from "vitest"; // 引入测试 API；业务=显式启用真实验收，范围=Vitest，默认=无，影响=仅 RUN_LIVE_ZOTERO=1 时运行。
import { attachmentKind, isPdfAttachment } from "../src/attachmentModel"; // 引入附件识别；业务=从真实索引选择 Office/文本/HTML/媒体，范围=内部纯函数，默认=无，影响=不读取文件。
import { discoverZoteroEnvironment } from "../src/environmentDiscovery"; // 引入环境发现；业务=验证分享版无需写死本机路径，范围=内部只读模块，默认=无，影响=仅检查有限候选与注册表。
import { itemAbstract, itemTitle, matchesFilters } from "../src/libraryModel"; // 引入翻译展示模型；业务=验证真实 Extra 字段能生成中文并保留英文检索，范围=内部纯函数，默认=无，影响=不增加写操作。
import type { ZoteroCollection, ZoteroItem } from "../src/types"; // 引入契约；业务=解析真实响应，范围=类型导入，默认=无，影响=运行时零依赖。
import { ZoteroLocalApiClient } from "../src/zoteroApi"; // 引入客户端；业务=走与扩展相同网络路径，范围=内部模块，默认=无，影响=只读 GET。

const runLive = process.env.RUN_LIVE_ZOTERO === "1"; // 读取开关；业务=默认测试不依赖桌面进程，范围=true/false，默认=false，影响=true 才访问23119。

describe.skipIf(!runLive)("本机 Zotero 只读验收", () => { // 条件测试组；业务=验证当前真实环境，范围=回调，默认=跳过，影响=显式运行时要求 Zotero 已启动。
  const client = new ZoteroLocalApiClient("http://127.0.0.1:23119/api", 5_000); // 创建真实客户端；参数业务=当前 Zotero API，范围=loopback/5000ms，默认=无，影响=不使用系统代理。

  it("读取 API 状态、文献集和顶层文献", async () => { // 定义规模验收；业务=核对插件主数据源，范围=异步回调，默认=无，影响=仅 GET。
    await expect(client.healthCheck()).resolves.toMatch(/\S+/u); // 断言服务返回非空文本；参数业务=确认进程和 API，范围=Promise 正则，默认=无，影响=兼容 Zotero 9 的“Nothing to see here.”响应。
    const [collections, items] = await Promise.all([client.getAll<ZoteroCollection>("/users/0/collections"), client.getAll<ZoteroItem>("/users/0/items/top")]); // 并行全量读取；参数业务=复现扩展刷新，范围=两个分页请求，默认页长100，影响=当前约4次GET。
    expect(collections.data.length).toBeGreaterThanOrEqual(20); // 断言文献集基线；参数业务=当前确认至少20，范围=整数，默认=无，影响=以后新增仍通过。
    expect(items.data.length).toBeGreaterThanOrEqual(261); // 断言文献基线；参数业务=当前确认至少261，范围=整数，默认=无，影响=以后新增仍通过。
    expect(items.libraryVersion).toBeGreaterThan(0); // 断言版本；参数业务=自动刷新依据，范围=正整数，默认=0，影响=验证响应头存在。
  });

  it("样本文献 6U53WCGY 的 QISI5IRS PDF 可解析为存在的本地文件", async () => { // 定义附件验收；业务=验证完整打开前链路，范围=异步回调，默认=无，影响=仅 GET/stat。
    const children = await client.getAll<ZoteroItem>("/users/0/items/6U53WCGY/children"); // 读取样本子项；参数业务=找到指定 PDF，范围=item key endpoint，默认页长100，影响=一个本机GET。
    const attachment = children.data.find((child) => child.key === "QISI5IRS" && child.data.contentType === "application/pdf"); // 查找样本；参数业务=验证 key 与 MIME，范围=子项数组，默认=undefined，影响=未找到时断言失败。
    expect(attachment).toBeDefined(); // 断言附件存在；参数业务=确认索引样本未删除，范围=对象/undefined，默认=无，影响=后续非空断言安全。
    const response = await client.getText("/users/0/items/QISI5IRS/file/view/url"); // 获取路径；参数业务=复现 AttachmentService，范围=attachment endpoint，默认=无，影响=一个本机GET。
    expect(response.data.startsWith("file:///")).toBe(true); // 断言 file URI；参数业务=确保可交给编辑器，范围=布尔值，默认=false，影响=排除远程地址。
    const filePath = fileURLToPath(response.data); // 转换路径；参数业务=正确解码中文和空格，范围=file URL，默认=无，影响=得到 Windows 绝对路径。
    const fileStat = await stat(filePath); // 检查文件；参数业务=确认附件同步完整，范围=绝对路径，默认=无，影响=只读元数据。
    expect(fileStat.isFile()).toBe(true); // 断言普通文件；参数业务=避免目录误判，范围=布尔值，默认=false，影响=可由 PDF 编辑器打开。
    expect(fileStat.size).toBeGreaterThan(0); // 断言非空；参数业务=排除损坏占位文件，范围=字节数，默认=0，影响=不读取全文。
  });

  it("任一非 PDF 本地附件可解析为存在的真实文件", async () => {
    const response = await client.getAll<ZoteroItem>("/users/0/items?itemType=attachment"); // 读取完整附件索引；参数业务=寻找 Office/文本/HTML/媒体样本，范围=分页 GET，默认=每页100，影响=不读取附件内容。
    const preferredKinds = new Set(["office", "text", "html", "image", "audio", "video", "archive", "data", "other"]); // 建立本地类别集合；业务=排除 PDF 和 linked_url，范围=AttachmentKind字符串，默认=无，影响=优先验证用户新增格式。
    const localCandidates = response.data.filter((candidate) => Boolean(candidate.data.filename) && !isPdfAttachment(candidate) && preferredKinds.has(attachmentKind(candidate))); // 收集候选；参数业务=要求有 filename 的非PDF附件，范围=ZoteroItem[]，默认=[]，影响=不硬编码个人条目 key。
    const attachment = localCandidates.find((candidate) => attachmentKind(candidate) === "office") ?? localCandidates[0]; // 选择样本；业务=优先验证 Excel/Word，缺少时回退其他本地格式，范围=ZoteroItem/undefined，默认=undefined，影响=当前文库将命中 XLSX。
    expect(attachment).toBeDefined(); // 断言样本存在；参数业务=当前文库已包含 Excel 等附件，范围=对象/undefined，默认=无，影响=附件删除后提示重新选择样本。
    const pathResponse = await client.getText(`/users/0/items/${encodeURIComponent(attachment!.key)}/file/view/url`); // 获取真实地址；参数业务=验证通用端点，范围=安全编码附件 key，默认=无，影响=一个本机 GET。
    expect(pathResponse.data.startsWith("file:///")).toBe(true); // 断言本地 URI；参数业务=确保可复制 Windows 地址，范围=布尔值，默认=false，影响=网页链接不会误入。
    const filePath = fileURLToPath(pathResponse.data); // 转换路径；参数业务=正确解码中文和空格，范围=file URL，默认=无，影响=不记录路径到测试输出。
    const fileStat = await stat(filePath); // 检查文件；参数业务=验证地址有效，范围=绝对路径，默认=无，影响=只读取元数据。
    expect(fileStat.isFile()).toBe(true); // 断言普通文件；参数业务=编辑器或系统应用可打开，范围=布尔值，默认=false，影响=目录快照不会误报。
    expect(fileStat.size).toBeGreaterThan(0); // 断言非空；参数业务=排除损坏占位文件，范围=字节数，默认=0，影响=不读取文件正文。
  });

  it("样本文献 6U53WCGY 同步显示中文译题和译文摘要并保留英文检索", async () => { // 定义翻译验收；业务=与 Zotero 中文界面保持一致，范围=异步回调，默认=无，影响=仅一个本机 GET。
    const response = await client.getJson<ZoteroItem>("/users/0/items/6U53WCGY"); // 读取真实条目；参数业务=取得 title/abstractNote/extra，范围=item key endpoint，默认=无，影响=不读取附件内容。
    expect(itemTitle(response.data)).toBe("长春瑞滨治疗乳腺癌的系统评价"); // 断言译题；参数业务=树主标签中文化，范围=字符串，默认=无，影响=字段格式改变时立即失败。
    expect(itemAbstract(response.data)).toContain("本研究旨在探讨长春瑞滨化疗"); // 断言译文摘要；参数业务=详情中文化，范围=中文前缀，默认=无，影响=避免只验证字段存在。
    expect(matchesFilters(response.data, { query: "长春瑞滨治疗乳腺癌", tags: [] })).toBe(true); // 断言中文搜索；参数业务=按译题召回，范围=FilterState，默认=无，影响=验证中文进入索引。
    expect(matchesFilters(response.data, { query: "systematic review of vinorelbine", tags: [] })).toBe(true); // 断言英文搜索；参数业务=按原题连续短语召回，范围=FilterState，默认=无，影响=中文显示不牺牲英文检索。
  });

  it("自动发现当前 Zotero 程序、数据目录和期刊指标文件", async () => { // 定义环境验收；业务=证明VS Code独立设置中无需复制个人路径，范围=异步回调，默认=无，影响=只读prefs、注册表和文件存在性。
    const discovered = await discoverZoteroEnvironment(); // 执行发现；参数=空对象默认当前系统，业务=使用真实环境，范围=有限候选，默认=process环境，影响=不扫描磁盘。
    expect(discovered.zoteroExecutablePath).toMatch(/zotero\.exe$/iu); // 断言程序；参数业务=注册表或标准目录命中，范围=绝对路径，默认=无，影响=启动命令可用。
    expect(discovered.zoteroDataDirectory).toMatch(/my_zotero_data$/iu); // 断言数据目录；参数业务=prefs.js自定义目录命中，范围=绝对路径，默认=无，影响=不读sqlite。
    expect(discovered.zoteroStyleDataPath).toMatch(/zoterostyle\.json$/iu); // 断言指标文件；参数业务=数据目录根缓存命中，范围=绝对路径，默认=无，影响=IF/Q/SCI标签可用。
  });
});
