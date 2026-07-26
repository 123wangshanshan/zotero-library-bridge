// journalMetrics.test.ts | 验证 Zotero Style 期刊名规范化与指标标签转换 | Codex | 2026-07-26
import { describe, expect, it } from "vitest"; // 引入测试 API；业务=组织期刊指标断言，范围=Vitest，默认=无，影响=仅测试环境。
import { JournalMetricsService, normalizeJournalName, rankToBadges } from "../src/journalMetrics"; // 引入服务与纯函数；业务=验证转换并可选读取真实缓存，范围=内部模块，默认=无，影响=默认测试不依赖本机路径。

describe("journalMetrics", () => { // 定义指标测试组；业务=覆盖IF/Q区/升级版和期刊匹配，范围=回调，默认=无，影响=不读取 Zotero。
  it("将 Zotero Style rank 转为固定顺序的三个标签", () => { // 定义映射用例；业务=复现截图中的期刊标签，范围=同步回调，默认=无，影响=不访问文件。
    const badges = rankToBadges({ sciif: "42.2", sci: "Q1", sciUp: "医学1区", sciif5: "39.7", jci: "5.07" }); // 转换排名；参数业务=模拟Molecular Cancer，范围=rank对象，默认=无，影响=五年IF/JCI应被忽略。
    expect(badges).toEqual([ // 断言完整数组；参数业务=同时核对顺序、文本和颜色层级，范围=3项，默认=无，影响=界面输出稳定。
      { label: "IF 42.2", tone: "high" },
      { label: "Q1", tone: "high" },
      { label: "SCI升级版 医学1区", tone: "high" }
    ]);
  });

  it("规范期刊名并兼容 ESCI Q 区与二区颜色", () => { // 定义兼容用例；业务=处理 API/缓存命名差异和ESCI期刊，范围=同步回调，默认=无，影响=不访问文件。
    expect(normalizeJournalName("  Precision   Clinical Medicine. ")).toBe("precision clinical medicine"); // 断言名称规范；参数业务=去首尾空白/句点并压缩空格，范围=字符串，默认=无，影响=提高精确映射召回。
    expect(rankToBadges({ sciif: "5.0", esci: "Q1", sciUp: "医学2区" })).toEqual([ // 断言ESCI；参数业务=无sci时回退esci，范围=rank对象，默认=无，影响=IF5紫、Q1红、二区紫。
      { label: "IF 5.0", tone: "medium" },
      { label: "Q1", tone: "high" },
      { label: "SCI升级版 医学2区", tone: "medium" }
    ]);
  });
});

const liveStylePath = process.env.ZOTERO_STYLE_DATA_PATH; // 读取真实缓存开关；业务=显式执行本机文件验收，范围=绝对路径/undefined，默认=undefined，影响=未设置时跳过。

describe.skipIf(!liveStylePath)("本机 Zotero Style 只读验收", () => { // 条件测试组；业务=验证当前插件缓存格式，范围=回调，默认=跳过，影响=显式提供路径时只读文件。
  it("读取 Molecular Cancer 的 IF、Q 区和 SCI 升级版分区", async () => { // 定义真实文件用例；业务=核对截图同源指标，范围=异步回调，默认=无，影响=仅stat/readFile。
    const errors: string[] = []; // 收集日志；业务=断言无解析错误，范围=字符串数组，默认=[]，影响=不输出用户路径。
    const service = new JournalMetricsService(() => liveStylePath ?? "", (message) => errors.push(message)); // 创建服务；参数业务=注入真实路径和错误收集，范围=两个回调，默认=无，影响=不写文件。
    await expect(service.getBadges("Molecular Cancer")).resolves.toEqual([ // 断言真实值；参数业务=同步本机Zotero Style数据，范围=Promise标签数组，默认=无，影响=插件字段变化时明确失败。
      { label: "IF 42.2", tone: "high" },
      { label: "Q1", tone: "high" },
      { label: "SCI升级版 医学1区", tone: "high" }
    ]);
    expect(errors).toEqual([]); // 断言无错误；参数业务=验证文件可读且JSON有效，范围=空数组，默认=无，影响=失败时显示服务诊断。
  });
});
