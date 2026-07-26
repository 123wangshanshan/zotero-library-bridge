// journalMetrics.ts | 只读解析 Zotero Style 期刊指标缓存并生成详情标签 | Codex | 2026-07-26
import { readFile, stat } from "node:fs/promises"; // 引入文件只读 API；业务=读取并检查 zoterostyle.json，范围=Node 文件系统，默认=无，影响=不修改 Zotero 或插件数据。
import type { JournalMetricBadge } from "./types"; // 引入展示契约；业务=统一 IF/Q区/SCI分区标签，范围=类型导入，默认=无，影响=运行时零依赖。

interface ZoteroStyleEntry {
  rank?: Record<string, unknown> | string;
}

type ZoteroStyleDatabase = Record<string, ZoteroStyleEntry>;

export function normalizeJournalName(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, " ").trim().replace(/[。.]+$/gu, "").trim(); // 规范期刊名；参数业务=先清理空格再移除末尾句点，范围=任意 Unicode，默认=""，影响=不做模糊猜测以防匹配错刊。
}

export function rankToBadges(rank: Record<string, unknown> | undefined): JournalMetricBadge[] {
  if (!rank) {
    return []; // 无排名数据；业务=不显示空指标区，范围=[]，默认=无，影响=普通详情不受影响。
  }
  const impactFactor = typeof rank.sciif === "string" ? rank.sciif.trim() : ""; // 读取影响因子；业务=对应 Zotero Style 的 IF 列，范围=数字字符串，默认=""，影响=不使用五年 IF 替代。
  const quartile = typeof rank.sci === "string" && rank.sci.trim() ? rank.sci.trim() : typeof rank.esci === "string" ? rank.esci.trim() : ""; // 读取期刊分区；业务=优先 SCI Q 区并兼容 ESCI，范围=Q1–Q4/其他字符串，默认=""，影响=SCI 数据不会被 ESCI 覆盖。
  const upgradedZone = typeof rank.sciUp === "string" ? rank.sciUp.trim() : ""; // 读取中科院升级版大类分区；业务=复现 Zotero Style 可见标签，范围=学科+1–4区，默认=""，影响=不展示更长的小类分区。
  const badges: JournalMetricBadge[] = []; // 创建标签数组；业务=保持 IF→Q区→SCI升级版顺序，范围=最多3项，默认=[]，影响=详情标题下方布局稳定。
  if (impactFactor) {
    const numericImpact = Number.parseFloat(impactFactor); // 解析 IF；参数业务=选择颜色层级，范围=非负数/NaN，默认=NaN，影响=不改变显示的原始精度。
    const tone = Number.isFinite(numericImpact) && numericImpact >= 10 ? "high" : Number.isFinite(numericImpact) && numericImpact >= 5 ? "medium" : "low"; // 计算 IF 色级；业务=高影响快速识别，范围=high/medium/low，默认=low，影响=≥10红、5–9.9紫、<5绿。
    badges.push({ label: `IF ${impactFactor}`, tone }); // 添加 IF；参数业务=显示当前缓存值，范围=标签对象，默认=无，影响=不联网更新指标。
  }
  if (quartile) {
    const normalizedQuartile = quartile.toLocaleUpperCase(); // 规范 Q 区；业务=颜色匹配不受大小写影响，范围=字符串，默认=""，影响=标签仍显示原值。
    const tone = normalizedQuartile === "Q1" ? "high" : normalizedQuartile === "Q2" ? "medium" : "low"; // 计算 Q 区色级；业务=突出 Q1/Q2，范围=high/medium/low，默认=low，影响=Q3/Q4使用低级颜色。
    badges.push({ label: quartile, tone }); // 添加 Q 区；参数业务=显示 SCI/ESCI 值，范围=标签对象，默认=无，影响=不存在时不占位。
  }
  if (upgradedZone) {
    const tone = /1区/u.test(upgradedZone) ? "high" : /2区/u.test(upgradedZone) ? "medium" : /3区/u.test(upgradedZone) ? "low" : "neutral"; // 计算升级版分区色级；业务=按1–4区区分，范围=四种色级，默认=neutral，影响=未知文本使用中性色。
    badges.push({ label: `SCI升级版 ${upgradedZone}`, tone }); // 添加升级版分区；参数业务=明确指标口径，范围=标签对象，默认=无，影响=避免与JCR Q区混淆。
  }
  return badges; // 返回指标；业务=供详情标题下方渲染，范围=0–3项，默认=[]，影响=不包含校级评级和五年IF。
}

export class JournalMetricsService {
  private cachedPath = "";
  private cachedModifiedTime = -1;
  private metricsByJournal = new Map<string, JournalMetricBadge[]>();
  private lastError = "";

  public constructor( // 业务目标=按配置路径加载 Zotero Style 缓存；关键参数与默认=pathProvider 必填、logError 默认由调用方提供；替换示例=测试可直接调用 rankToBadges。
    private readonly pathProvider: () => string, // 业务=动态读取配置路径，范围=绝对 JSON 路径/空串，默认=无，影响=修改设置后无需重装扩展。
    private readonly logError: (message: string) => void // 业务=输出一次诊断错误，范围=字符串回调，默认=无，影响=不弹窗干扰文献阅读。
  ) {}

  public async getBadges(journalName: string): Promise<JournalMetricBadge[]> {
    const configuredPath = this.pathProvider().trim(); // 读取路径；业务=允许用户禁用指标，范围=字符串，默认=""，影响=空路径直接返回无标签。
    if (!configuredPath || !journalName.trim()) {
      return []; // 缺少路径或期刊；业务=保持详情正常，范围=[]，默认=无，影响=不访问文件系统。
    }
    try {
      await this.reloadWhenChanged(configuredPath); // 按修改时间刷新；参数业务=同步 Zotero Style 新数据，范围=绝对路径，默认=无，影响=每次选文献仅一次只读 stat。
      this.lastError = ""; // 清除错误签名；业务=文件恢复后允许未来错误重新记录，范围=""，默认=无，影响=不改变指标。
      return this.metricsByJournal.get(normalizeJournalName(journalName)) ?? []; // 返回期刊指标；参数业务=规范键匹配，范围=标签数组，默认=[]，影响=返回共享只读使用对象。
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error); // 规范错误；业务=记录文件缺失或 JSON 损坏，范围=任意异常，默认=无，影响=不向 Webview 抛出。
      if (message !== this.lastError) {
        this.logError(message); // 记录新错误；参数业务=诊断配置路径，范围=字符串，默认=无，影响=相同错误只记一次。
        this.lastError = message; // 保存错误签名；业务=抑制重复日志，范围=字符串，默认=""，影响=不影响后续重试。
      }
      return []; // 降级无指标；业务=文献详情仍可使用，范围=[]，默认=无，影响=摘要和 PDF 不被阻断。
    }
  }

  private async reloadWhenChanged(configuredPath: string): Promise<void> {
    const fileStat = await stat(configuredPath); // 检查文件；参数业务=读取修改时间，范围=绝对路径，默认=无，影响=只读元数据且文件缺失时抛出。
    if (configuredPath === this.cachedPath && fileStat.mtimeMs === this.cachedModifiedTime) {
      return; // 缓存未变化；业务=避免重复解析58KB JSON，范围=当前调用，默认=无，影响=选文献只执行stat。
    }
    const raw = await readFile(configuredPath, "utf8"); // 读取 JSON；参数业务=取得期刊指标，范围=UTF-8文本，默认=无，影响=不锁定文件且不写入。
    const parsed = JSON.parse(raw) as ZoteroStyleDatabase; // 解析缓存；参数业务=构建期刊映射，范围=JSON对象，默认=无，影响=格式损坏时由上层降级。
    const nextMetrics = new Map<string, JournalMetricBadge[]>(); // 创建新映射；业务=原子替换旧指标，范围=Map，默认=空，影响=解析中途不暴露半成品。
    for (const [journalName, entry] of Object.entries(parsed)) {
      const rank = entry && typeof entry === "object" && entry.rank && typeof entry.rank === "object" ? entry.rank : undefined; // 读取 rank；业务=排除空字符串条目，范围=对象/undefined，默认=undefined，影响=无指标期刊不加入。
      const badges = rankToBadges(rank); // 转换标签；参数业务=只保留IF/Q区/升级版，范围=rank对象，默认=[]，影响=最多3个标签。
      if (badges.length > 0) {
        nextMetrics.set(normalizeJournalName(journalName), badges); // 建立索引；参数业务=按期刊规范名查询，范围=键和标签，默认=无，影响=同名后值覆盖前值。
      }
    }
    this.metricsByJournal = nextMetrics; // 原子替换映射；业务=新文件完整生效，范围=Map，默认=空，影响=下一次详情立即使用。
    this.cachedPath = configuredPath; // 保存路径；业务=识别配置切换，范围=字符串，默认=""，影响=新路径强制重载。
    this.cachedModifiedTime = fileStat.mtimeMs; // 保存修改时间；业务=识别插件数据更新，范围=毫秒数，默认=-1，影响=时间变化时重读。
  }
}
