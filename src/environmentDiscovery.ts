// environmentDiscovery.ts | 自动发现 Zotero 程序、数据目录与期刊指标文件 | Codex | 2026-07-26
import { execFile } from "node:child_process"; // 引入子进程 API；业务=读取 Windows 注册表和 PATH，范围=系统只读查询命令，默认=无，影响=不启动 Zotero。
import { access, readFile, readdir } from "node:fs/promises"; // 引入文件 API；业务=验证候选路径和读取 prefs.js，范围=只读访问，默认=无，影响=不修改 Zotero 配置。
import { homedir } from "node:os"; // 引入用户目录 API；业务=构建跨账户默认路径，范围=当前用户，默认=系统账户目录，影响=不硬编码用户名。
import { basename, dirname, join, normalize } from "node:path"; // 引入路径 API；业务=组合和规范 Windows 路径，范围=本机路径，默认=平台分隔符，影响=兼容空格与中文。
import { promisify } from "node:util"; // 引入 Promise 转换器；业务=把 execFile 纳入异步发现流程，范围=Node 回调函数，默认=无，影响=错误可统一降级。

const execFileAsync = promisify(execFile); // 创建异步命令执行器；业务=顺序查询注册表与 PATH，范围=execFile，默认=无，影响=不经过 shell 解释。

export interface DiscoveryInput {
  configuredExecutablePath?: string;
  configuredStyleDataPath?: string;
  platform?: NodeJS.Platform;
  environment?: NodeJS.ProcessEnv;
  homeDirectory?: string;
  registryCommands?: readonly string[];
  pathCommands?: readonly string[];
}

export interface DiscoveredEnvironment {
  zoteroExecutablePath?: string;
  zoteroDataDirectory?: string;
  zoteroStyleDataPath?: string;
  executableSource?: string;
  dataDirectorySource?: string;
  styleDataSource?: string;
}

export interface ZoteroPreferenceValues {
  dataDirectory?: string;
  useDataDirectory: boolean;
}

function uniqueNonEmpty(values: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>(); // 建立去重集合；业务=避免同一路径重复访问，范围=规范路径小写键，默认=空，影响=候选顺序保持不变。
  const result: string[] = []; // 建立输出数组；业务=保留优先级，范围=字符串数组，默认=[]，影响=首个存在路径胜出。
  for (const value of values) {
    const trimmed = value?.trim(); // 清理候选；业务=排除配置空白，范围=字符串/undefined，默认=undefined，影响=不访问空路径。
    if (!trimmed) {
      continue; // 跳过空值；业务=减少无效 I/O，范围=当前循环，默认=无，影响=不改变后续顺序。
    }
    const normalized = normalize(trimmed); // 规范路径；业务=统一斜杠和相对片段，范围=本机路径，默认=无，影响=不解析符号链接。
    const key = process.platform === "win32" ? normalized.toLocaleLowerCase() : normalized; // 生成去重键；业务=Windows 路径不区分大小写，范围=字符串，默认=原路径，影响=不合并不同 Linux 大小写路径。
    if (!seen.has(key)) {
      seen.add(key); // 记录路径；业务=阻止重复访问，范围=字符串键，默认=无，影响=后续相同候选被跳过。
      result.push(normalized); // 保留候选；业务=维持来源优先级，范围=绝对或配置路径，默认=无，影响=发现函数按顺序测试。
    }
  }
  return result; // 返回候选；业务=供程序和指标路径复用，范围=字符串数组，默认=[]，影响=不检查存在性。
}

async function firstExistingFile(candidates: readonly string[]): Promise<string | undefined> {
  for (const candidate of candidates) {
    try {
      await access(candidate); // 检查候选；业务=确认文件可访问，范围=只读路径，默认=存在检查，影响=不打开或锁定文件。
      return candidate; // 返回首个命中；业务=遵循显式配置优先，范围=字符串，默认=无，影响=停止后续磁盘访问。
    } catch {
      // 候选缺失时继续；业务=兼容不同安装布局，范围=当前路径，默认=无，影响=不把正常未命中写成错误。
    }
  }
  return undefined; // 返回未发现；业务=调用方使用 URI 协议或提示配置，范围=undefined，默认=无，影响=不抛出。
}

export function parseZoteroPreferences(source: string): ZoteroPreferenceValues {
  const dataMatch = source.match(/user_pref\("extensions\.zotero\.dataDir",\s*("(?:\\.|[^"\\])*")\s*\);/u); // 匹配数据目录；业务=读取 Zotero 自有首选项，范围=合法 JS 字符串，默认=不命中，影响=不执行 prefs.js。
  const useMatch = source.match(/user_pref\("extensions\.zotero\.useDataDir",\s*(true|false)\s*\);/u); // 匹配启用开关；业务=避免采用已停用的旧目录，范围=true/false，默认=不命中，影响=仅显式 true 时使用。
  let dataDirectory: string | undefined; // 保存解码目录；业务=向发现器传递 Unicode 路径，范围=字符串/undefined，默认=undefined，影响=解析失败时安全降级。
  if (dataMatch?.[1]) {
    try {
      dataDirectory = JSON.parse(dataMatch[1]) as string; // 解码 JS/JSON 字符串；业务=还原双反斜杠和 Unicode，范围=引号字符串，默认=无，影响=不使用 eval。
    } catch {
      dataDirectory = undefined; // 丢弃损坏值；业务=防止异常阻断扩展，范围=undefined，默认=无，影响=继续检查默认数据目录。
    }
  }
  return { dataDirectory, useDataDirectory: useMatch?.[1] === "true" }; // 返回首选项；业务=仅启用自定义目录时采纳，范围=结构化对象，默认=false，影响=不修改配置。
}

async function discoverDataDirectory(environment: NodeJS.ProcessEnv): Promise<{ path?: string; source?: string }> {
  const appData = environment.APPDATA; // 读取 roaming 目录；业务=定位 Zotero profiles，范围=环境变量，默认=undefined，影响=缺失时跳过配置发现。
  if (!appData) {
    return {}; // 无 APPDATA；业务=兼容非 Windows 环境，范围=空对象，默认=无，影响=后续使用默认候选。
  }
  const profileRoots = [join(appData, "Zotero", "Zotero", "Profiles"), join(appData, "Zotero", "Profiles")]; // 定义配置根；业务=兼容 Zotero 常见布局，范围=两个固定目录，默认=无，影响=不递归扫描用户目录。
  for (const root of profileRoots) {
    try {
      const entries = await readdir(root, { withFileTypes: true }); // 列出 profiles；参数业务=定位 prefs.js，范围=一层目录，默认=名称数组，影响=withFileTypes 避免额外 stat。
      const profiles = entries.filter((entry) => entry.isDirectory()).sort((left, right) => left.name.localeCompare(right.name, "en")); // 排序配置目录；业务=结果可重复，范围=目录项，默认=[]，影响=多个 profile 时按名称稳定选择首个有效值。
      for (const profile of profiles) {
        const preferencesPath = join(root, profile.name, "prefs.js"); // 构建配置路径；业务=读取当前 profile 数据目录，范围=固定文件名，默认=无，影响=不遍历子目录。
        try {
          const preferences = parseZoteroPreferences(await readFile(preferencesPath, "utf8")); // 读取并解析；参数业务=发现自定义数据目录，范围=UTF-8文本，默认=无，影响=只读一次小文件。
          if (preferences.useDataDirectory && preferences.dataDirectory) {
            return { path: normalize(preferences.dataDirectory), source: preferencesPath }; // 返回启用目录；业务=优先于默认 Zotero 数据目录，范围=绝对路径，默认=无，影响=供 zoterostyle.json 定位。
          }
        } catch {
          // 单个 profile 不可读时继续；业务=兼容旧配置和权限问题，范围=当前 prefs.js，默认=无，影响=不影响其他 profile。
        }
      }
    } catch {
      // profile 根不存在时继续；业务=兼容安装布局，范围=当前根目录，默认=无，影响=不弹错误。
    }
  }
  return {}; // 返回未发现；业务=调用方继续默认目录，范围=空对象，默认=无，影响=无副作用。
}

export function parseExecutableFromCommand(command: string): string | undefined {
  const trimmed = command.trim(); // 清理命令；业务=处理注册表末尾空白，范围=任意字符串，默认=""，影响=空值返回 undefined。
  if (!trimmed) {
    return undefined; // 空命令；业务=避免错误 basename，范围=undefined，默认=无，影响=继续其他候选。
  }
  const quoted = trimmed.match(/"([^"]+zotero\.exe)"/iu); // 匹配带引号程序；业务=支持注册表输出前带字段名和安装路径含空格，范围=首个引号内 exe，默认=不命中，影响=不采纳后续参数。
  const unquoted = trimmed.match(/(?:^|\s)([A-Za-z]:\\[^\r\n"]*?zotero\.exe)(?:\s|$)/iu); // 匹配无引号程序；业务=支持简单注册值和 where 输出，范围=Windows绝对路径，默认=不命中，影响=惰性截止到 zotero.exe。
  return quoted?.[1] ?? unquoted?.[1]?.trim(); // 返回程序路径；业务=供存在检查，范围=字符串/undefined，默认=undefined，影响=不执行命令内容。
}

async function queryWindowsExecutable(): Promise<{ paths: string[]; sources: string[] }> {
  const registryKeys = ["HKCU\\Software\\Classes\\zotero\\shell\\open\\command", "HKCR\\zotero\\shell\\open\\command"]; // 定义协议键；业务=覆盖用户级和系统级安装，范围=两个只读键，默认=无，影响=不修改注册表。
  const paths: string[] = []; // 保存注册表候选；业务=按用户级优先，范围=字符串数组，默认=[]，影响=后续执行存在检查。
  const sources: string[] = []; // 保存来源说明；业务=诊断自动发现过程，范围=字符串数组，默认=[]，影响=不含密钥或正文。
  for (const key of registryKeys) {
    try {
      const result = await execFileAsync("reg.exe", ["query", key, "/ve"], { windowsHide: true, encoding: "utf8" }); // 查询协议命令；参数业务=发现自定义安装，范围=reg query/默认值，默认=无，影响=只读且隐藏窗口。
      const lines = result.stdout.split(/\r?\n/u); // 拆分输出；业务=定位包含 zotero.exe 的值，范围=文本行，默认=[]，影响=兼容中英文 reg 输出。
      const path = lines.map(parseExecutableFromCommand).find(Boolean); // 解析首个程序；业务=忽略字段名差异，范围=字符串/undefined，默认=undefined，影响=只采纳 zotero.exe。
      if (path) {
        paths.push(path); // 添加候选；业务=保留注册表优先级，范围=绝对路径，默认=无，影响=稍后验证存在。
        sources.push(`Windows 注册表 ${key}`); // 记录来源；业务=诊断报告解释路径，范围=非敏感文本，默认=无，影响=不写配置。
      }
    } catch {
      // 键不存在时继续；业务=兼容便携版和非 Windows，范围=当前查询，默认=无，影响=不记录噪声。
    }
  }
  try {
    const result = await execFileAsync("where.exe", ["zotero.exe"], { windowsHide: true, encoding: "utf8" }); // 查询 PATH；参数业务=支持便携安装，范围=where 单文件，默认=无，影响=只读 PATH。
    for (const line of result.stdout.split(/\r?\n/u)) {
      const path = parseExecutableFromCommand(line); // 解析 where 行；业务=排除额外文本，范围=字符串，默认=undefined，影响=仅接受 zotero.exe。
      if (path) {
        paths.push(path); // 添加 PATH 候选；业务=低于注册表优先级，范围=绝对路径，默认=无，影响=稍后去重。
        sources.push("PATH"); // 记录来源；业务=诊断说明，范围=固定文本，默认=无，影响=无隐私正文。
      }
    }
  } catch {
    // PATH 未配置 Zotero 时继续；业务=标准安装仍由固定候选覆盖，范围=当前查询，默认=无，影响=不报错。
  }
  return { paths, sources }; // 返回候选及来源；业务=供主发现流程合并，范围=并行数组，默认=空，影响=索引顺序一致。
}

export async function discoverZoteroEnvironment(input: DiscoveryInput = {}): Promise<DiscoveredEnvironment> {
  const platform = input.platform ?? process.platform; // 读取平台；业务=Windows 使用注册表，范围=Node 平台枚举，默认=当前平台，影响=测试可覆盖。
  const environment = input.environment ?? process.env; // 读取环境变量；业务=构建标准候选，范围=当前进程环境，默认=process.env，影响=测试可隔离。
  const homeDirectory = input.homeDirectory ?? homedir(); // 读取主目录；业务=默认 Zotero 数据目录，范围=绝对路径，默认=系统值，影响=不硬编码账户。
  const dataDiscovery = await discoverDataDirectory(environment); // 发现数据目录；参数业务=读取 prefs.js，范围=环境变量，默认=无，影响=只读有限配置路径。
  const defaultDataDirectory = join(homeDirectory, "Zotero"); // 构建默认数据目录；业务=覆盖未自定义 Zotero，范围=用户主目录，默认=无，影响=仅作为低优先候选。
  const registry = platform === "win32" ? await queryWindowsExecutable() : { paths: [], sources: [] }; // 查询 Windows 安装；业务=发现自定义 exe，范围=当前平台，默认=空，影响=非 Windows 不执行系统命令。
  const programFiles = environment.ProgramFiles; // 读取 64 位程序目录；业务=标准安装候选，范围=环境变量，默认=undefined，影响=缺失时跳过。
  const programFilesX86 = environment["ProgramFiles(x86)"]; // 读取 32 位程序目录；业务=旧版安装候选，范围=环境变量，默认=undefined，影响=缺失时跳过。
  const localAppData = environment.LOCALAPPDATA; // 读取用户程序目录；业务=用户级安装候选，范围=环境变量，默认=undefined，影响=缺失时跳过。
  const executableCandidates = uniqueNonEmpty([ // 业务目标=按显式设置、注册表、标准位置排列程序；关键参数与默认=空值自动跳过；替换示例=用户配置覆盖所有自动候选。
    input.configuredExecutablePath, // 显式程序路径；业务=最高优先级，范围=绝对路径/空，默认=undefined，影响=存在时不采用其他安装。
    ...registry.paths, // 协议注册路径；业务=覆盖自定义安装，范围=0–2个路径，默认=[]，影响=高于标准目录。
    programFiles ? join(programFiles, "Zotero", "zotero.exe") : undefined, // 标准64位路径；业务=默认安装，范围=绝对路径/undefined，默认=undefined，影响=仅检查存在。
    programFilesX86 ? join(programFilesX86, "Zotero", "zotero.exe") : undefined, // 标准32位路径；业务=兼容旧安装，范围=绝对路径/undefined，默认=undefined，影响=低优先级。
    localAppData ? join(localAppData, "Programs", "Zotero", "zotero.exe") : undefined // 用户级路径；业务=无管理员安装，范围=绝对路径/undefined，默认=undefined，影响=低优先级。
  ]);
  const executablePath = await firstExistingFile(executableCandidates); // 选择程序；参数业务=只采纳实际存在路径，范围=候选数组，默认=[]，影响=未发现时使用 zotero URI。
  const executableIndex = executablePath ? executableCandidates.indexOf(executablePath) : -1; // 定位候选索引；业务=生成诊断来源，范围=-1或非负数，默认=-1，影响=不改变选择。
  const executableSource = executablePath === normalize(input.configuredExecutablePath?.trim() || "") ? "用户设置" : executableIndex >= 0 && executableIndex <= registry.paths.length ? registry.sources[Math.max(0, executableIndex - (input.configuredExecutablePath ? 1 : 0))] ?? "自动检测" : executablePath ? "标准安装目录" : undefined; // 解释程序来源；业务=诊断透明，范围=文本/undefined，默认=undefined，影响=不写系统信息。
  const dataDirectory = dataDiscovery.path ?? (await firstExistingFile([defaultDataDirectory])); // 选择数据目录；参数业务=自定义目录优先，范围=路径/undefined，默认=undefined，影响=仅用于查找指标文件。
  const styleCandidates = uniqueNonEmpty([ // 业务目标=按显式设置和数据目录寻找 zoterostyle.json；关键参数与默认=空值跳过；替换示例=插件未安装时保持 undefined。
    input.configuredStyleDataPath, // 显式指标路径；业务=最高优先级，范围=绝对JSON路径/空，默认=undefined，影响=存在时覆盖自动发现。
    dataDirectory ? join(dataDirectory, "zoterostyle.json") : undefined, // 数据目录根文件；业务=Zotero Style 默认缓存，范围=绝对路径，默认=undefined，影响=当前机器可直接命中。
    executablePath ? join(dirname(executablePath), "zoterostyle.json") : undefined, // 程序同级文件；业务=兼容便携布局，范围=绝对路径，默认=undefined，影响=低优先级。
    executablePath ? join(dirname(executablePath), "my_zotero_data", "zoterostyle.json") : undefined, // 便携数据子目录；业务=兼容自包含分发，范围=绝对路径，默认=undefined，影响=不递归搜索。
    join(defaultDataDirectory, "zoterostyle.json") // 默认数据目录文件；业务=标准安装兜底，范围=绝对路径，默认=无，影响=最后检查。
  ]);
  const styleDataPath = await firstExistingFile(styleCandidates); // 选择指标文件；参数业务=仅使用存在 JSON，范围=候选数组，默认=[]，影响=缺失时仍正常显示文献。
  const styleSource = styleDataPath === normalize(input.configuredStyleDataPath?.trim() || "") ? "用户设置" : styleDataPath && dataDirectory && dirname(styleDataPath).toLocaleLowerCase() === normalize(dataDirectory).toLocaleLowerCase() ? "Zotero 数据目录" : styleDataPath ? "自动检测" : undefined; // 解释指标来源；业务=诊断透明，范围=文本/undefined，默认=undefined，影响=不改变指标内容。
  return { // 返回发现结果；业务=激活流程统一消费，范围=结构化路径与来源，默认=字段可缺失，影响=不持久化用户设置。
    zoteroExecutablePath: executablePath, // 程序路径；业务=启动 Zotero，范围=绝对路径/undefined，默认=undefined，影响=未发现回退协议。
    zoteroDataDirectory: dataDirectory, // 数据目录；业务=诊断和指标发现，范围=绝对路径/undefined，默认=undefined，影响=不访问 zotero.sqlite。
    zoteroStyleDataPath: styleDataPath, // 指标路径；业务=显示 IF/Q/SCI 分区，范围=绝对JSON/undefined，默认=undefined，影响=只读。
    executableSource, // 程序来源；业务=诊断，范围=文本/undefined，默认=undefined，影响=无。
    dataDirectorySource: dataDiscovery.source ?? (dataDirectory ? "默认 Zotero 数据目录" : undefined), // 数据来源；业务=诊断，范围=配置路径/文本，默认=undefined，影响=无。
    styleDataSource: styleSource // 指标来源；业务=诊断，范围=文本/undefined，默认=undefined，影响=无。
  };
}

export function isZoteroExecutable(path: string): boolean {
  return basename(path).toLocaleLowerCase() === "zotero.exe"; // 校验程序名；业务=配置向导防止误选其他 exe，范围=Windows 文件名，默认=false，影响=不检查签名或执行文件。
}
