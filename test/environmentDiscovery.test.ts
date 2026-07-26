// environmentDiscovery.test.ts | 验证 Zotero 程序命令、首选项与指标文件自动发现 | Codex | 2026-07-26
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"; // 引入临时文件 API；业务=构造隔离 Zotero profile，范围=系统临时目录，默认=无，影响=测试结束递归清理。
import { tmpdir } from "node:os"; // 引入临时目录；业务=避免污染项目和用户 Zotero，范围=系统临时路径，默认=操作系统值，影响=无持久文件。
import { join } from "node:path"; // 引入路径组合；业务=构建跨平台测试目录，范围=临时路径，默认=平台分隔符，影响=Windows测试稳定。
import { describe, expect, it } from "vitest"; // 引入测试 API；业务=组织自动发现断言，范围=Vitest，默认=无，影响=仅测试环境。
import { discoverZoteroEnvironment, isZoteroExecutable, parseExecutableFromCommand, parseZoteroPreferences } from "../src/environmentDiscovery"; // 引入纯函数和发现器；业务=验证共享安装关键路径，范围=内部模块，默认=无，影响=不访问真实 Zotero。

describe("environmentDiscovery", () => { // 定义发现测试组；业务=覆盖配置解析和有限候选发现，范围=同步与异步回调，默认=无，影响=不启动任何程序。
  it("解析 Zotero prefs.js 中启用的中文自定义数据目录", () => { // 定义首选项用例；业务=验证双反斜杠与Unicode目录，范围=同步回调，默认=无，影响=不执行JavaScript。
    const source = 'user_pref("extensions.zotero.dataDir", "D:\\\\资料\\\\Zotero 数据");\nuser_pref("extensions.zotero.useDataDir", true);'; // 构造配置；业务=模拟真实 prefs.js，范围=两行文本，默认=无，影响=无文件I/O。
    expect(parseZoteroPreferences(source)).toEqual({ dataDirectory: "D:\\资料\\Zotero 数据", useDataDirectory: true }); // 断言解析；参数业务=还原路径并识别开关，范围=结构化对象，默认=无，影响=防止分享后漏掉自定义数据目录。
  });

  it("忽略未启用或损坏的数据目录配置", () => { // 定义降级用例；业务=避免采用旧路径，范围=同步回调，默认=无，影响=不访问文件。
    expect(parseZoteroPreferences('user_pref("extensions.zotero.dataDir", "D:\\\\Old");\nuser_pref("extensions.zotero.useDataDir", false);')).toEqual({ dataDirectory: "D:\\Old", useDataDirectory: false }); // 断言停用状态；参数业务=目录可解析但调用方不得采用，范围=结构化对象，默认=无，影响=数据开关语义保留。
    expect(parseZoteroPreferences('user_pref("extensions.zotero.dataDir", "\\q");')).toEqual({ dataDirectory: undefined, useDataDirectory: false }); // 断言损坏转义；参数业务=JSON解析失败安全降级，范围=结构化对象，默认=无，影响=扩展不因坏配置崩溃。
  });

  it("从注册表和 PATH 风格命令中提取 Zotero 程序", () => { // 定义命令解析用例；业务=覆盖自定义安装和标准where输出，范围=同步回调，默认=无，影响=不调用reg.exe。
    expect(parseExecutableFromCommand('    (默认)    REG_SZ    "D:\\Baidu Sync\\Zotero\\zotero.exe" -url "%1"')).toBe("D:\\Baidu Sync\\Zotero\\zotero.exe"); // 断言注册表行；参数业务=忽略字段名和参数，范围=字符串，默认=无，影响=路径含空格可用。
    expect(parseExecutableFromCommand("D:\\Tools\\Zotero\\zotero.exe")).toBe("D:\\Tools\\Zotero\\zotero.exe"); // 断言where行；参数业务=直接绝对路径，范围=字符串，默认=无，影响=便携安装可发现。
    expect(parseExecutableFromCommand("C:\\Windows\\notepad.exe")).toBeUndefined(); // 断言拒绝其他程序；参数业务=防止误启动，范围=undefined，默认=无，影响=仅接受zotero.exe。
  });

  it("从隔离 profile 自动发现数据目录和 zoterostyle.json", async () => { // 定义端到端发现用例；业务=模拟分享用户无需手填指标路径，范围=异步回调，默认=无，影响=仅临时目录I/O。
    const root = await mkdtemp(join(tmpdir(), "zotero-library-bridge-")); // 创建根目录；参数业务=隔离APPDATA和HOME，范围=系统临时目录/前缀，默认=无，影响=生成唯一目录。
    try {
      const appData = join(root, "Roaming"); // 构建APPDATA；业务=模拟Windows用户配置，范围=临时路径，默认=无，影响=不读真实配置。
      const profile = join(appData, "Zotero", "Zotero", "Profiles", "test.default"); // 构建profile；业务=匹配发现器固定布局，范围=临时路径，默认=无，影响=不需递归扫描。
      const dataDirectory = join(root, "ZoteroData"); // 构建数据目录；业务=模拟自定义数据路径，范围=临时路径，默认=无，影响=可含平台分隔符。
      await mkdir(profile, { recursive: true }); // 创建profile；参数业务=准备prefs.js，范围=目录/递归，默认=false，影响=仅临时目录。
      await mkdir(dataDirectory, { recursive: true }); // 创建数据目录；参数业务=准备指标文件，范围=目录/递归，默认=false，影响=仅临时目录。
      const escapedDataDirectory = JSON.stringify(dataDirectory); // 编码路径；业务=模拟 Zotero JS 字符串，范围=绝对路径，默认=无，影响=Windows反斜杠双写。
      await writeFile(join(profile, "prefs.js"), `user_pref("extensions.zotero.dataDir", ${escapedDataDirectory});\nuser_pref("extensions.zotero.useDataDir", true);\n`, "utf8"); // 写首选项；参数业务=启用自定义目录，范围=文件/文本/UTF-8，默认=utf8，影响=仅测试。
      const stylePath = join(dataDirectory, "zoterostyle.json"); // 构建指标文件；业务=匹配Zotero Style缓存名，范围=临时路径，默认=无，影响=无。
      await writeFile(stylePath, "{}", "utf8"); // 写最小JSON；参数业务=满足存在检查，范围=文件/文本/UTF-8，默认=utf8，影响=不需要解析内容。
      const discovered = await discoverZoteroEnvironment({ platform: "linux", environment: { APPDATA: appData }, homeDirectory: join(root, "Home") }); // 执行发现；参数业务=跳过真实Windows注册表并注入隔离环境，范围=DiscoveryInput，默认=无，影响=只访问临时目录。
      expect(discovered.zoteroDataDirectory).toBe(dataDirectory); // 断言数据目录；参数业务=采用启用的prefs值，范围=绝对路径，默认=无，影响=不回退HOME。
      expect(discovered.zoteroStyleDataPath).toBe(stylePath); // 断言指标路径；参数业务=自动命中数据目录根文件，范围=绝对路径，默认=无，影响=分享用户无需手填。
      expect(discovered.styleDataSource).toBe("Zotero 数据目录"); // 断言来源；参数业务=诊断报告可解释，范围=固定文本，默认=无，影响=无。
    } finally {
      await rm(root, { recursive: true, force: true }); // 清理临时目录；参数业务=测试无残留，范围=已验证系统临时子目录，默认=不递归不强制，影响=只删除本用例创建内容。
    }
  });

  it("只接受 zotero.exe 作为手动程序文件", () => { // 定义文件名校验；业务=向导避免误选任意程序，范围=同步回调，默认=无，影响=不访问磁盘。
    expect(isZoteroExecutable("D:\\Apps\\Zotero\\zotero.exe")).toBe(true); // 断言正确程序；参数业务=大小写规范名，范围=Windows路径，默认=无，影响=允许保存。
    expect(isZoteroExecutable("D:\\Apps\\Zotero\\ZOTERO.EXE")).toBe(true); // 断言大小写兼容；参数业务=Windows文件系统语义，范围=Windows路径，默认=无，影响=便携版可用。
    expect(isZoteroExecutable("D:\\Apps\\Zotero\\updater.exe")).toBe(false); // 断言拒绝更新器；参数业务=防止启动错误进程，范围=Windows路径，默认=无，影响=不保存设置。
  });
});
