// editorSetup.ts | 提供首次配置向导、跨编辑器诊断和自动发现状态管理 | Codex | 2026-07-26
import { access } from "node:fs/promises"; // 引入文件检查；业务=验证诊断报告中的本地路径，范围=只读 access，默认=无，影响=不修改 Zotero 文件。
import { basename } from "node:path"; // 引入路径工具；业务=验证 zoterostyle.json 文件名，范围=本机路径，默认=平台规则，影响=不读取文件内容。
import * as vscode from "vscode"; // 引入扩展宿主 API；业务=配置向导、文件选择和输出通道，范围=VS Code兼容 API，默认=无，影响=Antigravity与VS Code通用。
import { discoverZoteroEnvironment, isZoteroExecutable, type DiscoveredEnvironment } from "./environmentDiscovery"; // 引入自动发现；业务=解析 Zotero 本机环境，范围=内部只读模块，默认=无，影响=不扫描整块磁盘。
import type { ZoteroLocalApiClient } from "./zoteroApi"; // 引入 API 类型；业务=诊断本地连接，范围=类型导入，默认=无，影响=不增加运行时代码。

const CONFIG_SECTION = "antigravityZotero"; // 保留历史配置节；业务=升级时复用现有用户设置，范围=固定字符串，默认=无，影响=新旧编辑器配置兼容。
const SETUP_STATE_KEY = "zoteroLibraryBridge.setupVersion"; // 定义向导状态键；业务=避免每次启动弹窗，范围=globalState，默认=未设置，影响=每个编辑器用户目录独立记录。

export interface EnvironmentState {
  discovered: DiscoveredEnvironment;
}

export interface SetupDependencies {
  context: vscode.ExtensionContext;
  output: vscode.OutputChannel;
  api: ZoteroLocalApiClient;
  environmentState: EnvironmentState;
}

function configuration(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(CONFIG_SECTION); // 读取配置节；参数业务=始终取得最新用户设置，范围=工作区配置 API，默认=无，影响=显式设置优先于自动发现。
}

async function exists(path: string | undefined): Promise<boolean> {
  if (!path) {
    return false; // 空路径；业务=诊断显示未发现，范围=false，默认=无，影响=不调用文件系统。
  }
  try {
    await access(path); // 检查路径；参数业务=判断程序或JSON可用，范围=只读 access，默认=存在检查，影响=不锁定文件。
    return true; // 返回存在；业务=诊断状态，范围=true，默认=无，影响=无副作用。
  } catch {
    return false; // 返回缺失；业务=配置向导可提示重选，范围=false，默认=无，影响=不抛异常。
  }
}

export async function refreshDiscoveredEnvironment(state: EnvironmentState): Promise<DiscoveredEnvironment> {
  const current = configuration(); // 读取当前设置；业务=显式路径进入候选首位，范围=WorkspaceConfiguration，默认=无，影响=设置修改后立即重新发现。
  state.discovered = await discoverZoteroEnvironment({ // 业务目标=刷新运行时路径；关键参数与默认=配置空时自动发现；替换示例=手选路径后将优先命中。
    configuredExecutablePath: current.get<string>("zoteroExecutablePath", ""), // 程序配置；业务=用户覆盖自动检测，范围=绝对路径/空，默认=""，影响=仅存在时生效。
    configuredStyleDataPath: current.get<string>("zoteroStyleDataPath", "") // 指标配置；业务=用户覆盖数据目录文件，范围=绝对JSON/空，默认=""，影响=仅存在时生效。
  });
  return state.discovered; // 返回新状态；业务=调用方可立即更新服务，范围=DiscoveredEnvironment，默认=无，影响=状态对象原位更新。
}

export function effectiveExecutablePath(state: EnvironmentState): string {
  const configured = configuration().get<string>("zoteroExecutablePath", "").trim(); // 读取显式程序；业务=用户配置最高优先，范围=字符串，默认=""，影响=无效路径仍由启动命令报告。
  return configured || state.discovered.zoteroExecutablePath || ""; // 返回有效候选；业务=未配置时自动发现，范围=绝对路径/空，默认=""，影响=空值时回退 zotero URI。
}

export function effectiveStyleDataPath(state: EnvironmentState): string {
  const configured = configuration().get<string>("zoteroStyleDataPath", "").trim(); // 读取显式指标；业务=用户配置最高优先，范围=字符串，默认=""，影响=无效路径由指标服务降级。
  return configured || state.discovered.zoteroStyleDataPath || ""; // 返回有效候选；业务=未配置时自动发现，范围=绝对JSON/空，默认=""，影响=空值时不显示期刊标签。
}

async function applyDetectedPaths(state: EnvironmentState): Promise<void> {
  const discovered = await refreshDiscoveredEnvironment(state); // 刷新发现；参数业务=避免写入过期路径，范围=状态对象，默认=无，影响=执行有限只读检查。
  const current = configuration(); // 读取配置；业务=写入用户级设置，范围=WorkspaceConfiguration，默认=无，影响=所有工作区共享。
  if (discovered.zoteroExecutablePath) {
    await current.update("zoteroExecutablePath", discovered.zoteroExecutablePath, vscode.ConfigurationTarget.Global); // 保存程序路径；参数业务=启动命令稳定，范围=键/绝对路径/用户级，默认=无，影响=跨工作区生效。
  }
  if (discovered.zoteroStyleDataPath) {
    await current.update("zoteroStyleDataPath", discovered.zoteroStyleDataPath, vscode.ConfigurationTarget.Global); // 保存指标路径；参数业务=详情稳定显示IF，范围=键/绝对路径/用户级，默认=无，影响=不复制JSON。
  }
  if (!discovered.zoteroExecutablePath && !discovered.zoteroStyleDataPath) {
    void vscode.window.showWarningMessage("未自动发现 Zotero 程序或 zoterostyle.json；可在配置向导中手动选择。"); // 提示未命中；参数业务=给出下一步，范围=字符串，默认=无，影响=文库API仍可独立使用。
    return; // 结束；业务=不显示虚假成功，范围=当前函数，默认=无，影响=不写空设置。
  }
  void vscode.window.showInformationMessage(`自动配置完成：${discovered.zoteroExecutablePath ? "已发现 Zotero" : "未发现 Zotero 程序"}；${discovered.zoteroStyleDataPath ? "已发现期刊指标" : "未发现期刊指标文件"}。`); // 显示结果；参数业务=明确部分成功，范围=字符串，默认=无，影响=无。
}

async function chooseExecutable(state: EnvironmentState): Promise<void> {
  const selected = await vscode.window.showOpenDialog({ // 业务目标=手动选择 Zotero 程序；关键参数与默认=单文件选择；替换示例=便携版选择其 zotero.exe。
    title: "选择 Zotero 可执行文件", // 标题；业务=明确选择目标，范围=字符串，默认=系统标题，影响=无。
    canSelectFiles: true, // 文件开关；业务=允许选择 exe，范围=布尔值，默认=true，影响=保留。
    canSelectFolders: false, // 目录开关；业务=避免保存安装目录，范围=布尔值，默认=false，影响=只返回文件 URI。
    canSelectMany: false, // 多选开关；业务=程序路径唯一，范围=布尔值，默认=false，影响=最多一个 URI。
    filters: { "Zotero 程序": ["exe"], "所有文件": ["*"] } // 文件过滤；业务=突出 exe，范围=扩展名映射，默认=全部，影响=仍允许便携异常扩展检查。
  });
  const path = selected?.[0]?.fsPath; // 读取路径；业务=用户取消时 undefined，范围=绝对路径/undefined，默认=undefined，影响=取消无修改。
  if (!path) {
    return; // 用户取消；业务=保留原设置，范围=当前函数，默认=无，影响=无副作用。
  }
  if (!isZoteroExecutable(path)) {
    void vscode.window.showErrorMessage(`所选文件不是 zotero.exe：${basename(path)}`); // 拒绝错误程序；参数业务=防止启动任意 exe，范围=文件名，默认=无，影响=不写设置。
    return; // 结束；业务=避免危险配置，范围=当前函数，默认=无，影响=无副作用。
  }
  await configuration().update("zoteroExecutablePath", path, vscode.ConfigurationTarget.Global); // 保存程序；参数业务=用户级跨工作区使用，范围=键/路径/Global，默认=无，影响=后续启动直接使用。
  await refreshDiscoveredEnvironment(state); // 刷新状态；参数业务=详情诊断立即反映，范围=状态对象，默认=无，影响=只读发现。
  void vscode.window.showInformationMessage("Zotero 程序路径已保存。"); // 显示成功；参数业务=确认落盘，范围=字符串，默认=无，影响=无。
}

async function chooseStyleData(state: EnvironmentState): Promise<void> {
  const selected = await vscode.window.showOpenDialog({ // 业务目标=手动选择期刊指标缓存；关键参数与默认=单JSON选择；替换示例=选择Zotero数据目录下zoterostyle.json。
    title: "选择 zoterostyle.json", // 标题；业务=明确文件，范围=字符串，默认=系统标题，影响=无。
    canSelectFiles: true, // 文件开关；业务=允许选择JSON，范围=布尔值，默认=true，影响=保留。
    canSelectFolders: false, // 目录开关；业务=避免保存模糊目录，范围=布尔值，默认=false，影响=只返回文件。
    canSelectMany: false, // 多选开关；业务=指标源唯一，范围=布尔值，默认=false，影响=最多一个 URI。
    filters: { "Zotero Style 数据": ["json"], "所有文件": ["*"] } // 文件过滤；业务=突出JSON，范围=扩展名映射，默认=全部，影响=仍在选后校验文件名。
  });
  const path = selected?.[0]?.fsPath; // 读取路径；业务=用户取消时 undefined，范围=绝对路径/undefined，默认=undefined，影响=取消无修改。
  if (!path) {
    return; // 用户取消；业务=保留原设置，范围=当前函数，默认=无，影响=无副作用。
  }
  if (basename(path).toLocaleLowerCase() !== "zoterostyle.json") {
    void vscode.window.showErrorMessage("请选择名为 zoterostyle.json 的 Zotero Style 数据文件。"); // 拒绝其他JSON；参数业务=避免错误格式反复报错，范围=字符串，默认=无，影响=不写设置。
    return; // 结束；业务=保留原路径，范围=当前函数，默认=无，影响=无副作用。
  }
  await configuration().update("zoteroStyleDataPath", path, vscode.ConfigurationTarget.Global); // 保存指标；参数业务=用户级跨工作区使用，范围=键/路径/Global，默认=无，影响=详情下次渲染生效。
  await refreshDiscoveredEnvironment(state); // 刷新状态；参数业务=诊断立即反映，范围=状态对象，默认=无，影响=只读发现。
  void vscode.window.showInformationMessage("Zotero Style 指标文件路径已保存。"); // 显示成功；参数业务=确认落盘，范围=字符串，默认=无，影响=无。
}

export async function runSetupWizard(dependencies: SetupDependencies): Promise<void> {
  const choice = await vscode.window.showQuickPick([ // 业务目标=提供可重复执行的配置入口；关键参数与默认=单选；替换示例=自动检测失败后选手动路径。
    { label: "$(wand) 自动检测并应用", description: "推荐：发现 Zotero、数据目录和 zoterostyle.json", action: "auto" },
    { label: "$(file-binary) 选择 Zotero 程序", description: "便携版或自定义安装位置", action: "exe" },
    { label: "$(json) 选择 zoterostyle.json", description: "用于 IF、Q 区和 SCI 升级版分区", action: "style" },
    { label: "$(settings-view-bar-icon) 打开扩展设置", description: "调整刷新、排序和 PDF 查看器", action: "settings" },
    { label: "$(trash) 清除本机路径设置", description: "恢复自动检测，不删除 Zotero 文件", action: "clear" },
    { label: "$(output) 查看诊断报告", description: "检查连接、路径、宿主和 PDF 扩展", action: "diagnostics" }
  ], { title: "Zotero 文献库配置向导", placeHolder: "选择一个配置操作", matchOnDescription: true }); // 显示向导；参数业务=解释每项作用，范围=QuickPick选项/options，默认=无，影响=取消无修改。
  if (!choice) {
    return; // 用户取消；业务=保留配置，范围=当前函数，默认=无，影响=无副作用。
  }
  if (choice.action === "auto") {
    await applyDetectedPaths(dependencies.environmentState); // 自动应用；参数业务=持久化已发现路径，范围=状态对象，默认=无，影响=只写扩展用户设置。
  } else if (choice.action === "exe") {
    await chooseExecutable(dependencies.environmentState); // 手选程序；参数业务=覆盖程序路径，范围=状态对象，默认=无，影响=只写设置。
  } else if (choice.action === "style") {
    await chooseStyleData(dependencies.environmentState); // 手选指标；参数业务=覆盖JSON路径，范围=状态对象，默认=无，影响=只写设置。
  } else if (choice.action === "settings") {
    await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:myfhs.zotero-library-bridge"); // 打开设置；参数业务=定位本扩展，范围=内置命令/搜索串，默认=无，影响=旧宿主不支持过滤时仍打开设置。
  } else if (choice.action === "clear") {
    const current = configuration(); // 读取配置；业务=清除两个用户级路径，范围=WorkspaceConfiguration，默认=无，影响=不清除刷新和排序设置。
    await current.update("zoteroExecutablePath", undefined, vscode.ConfigurationTarget.Global); // 清除程序；参数业务=恢复自动发现，范围=键/undefined/Global，默认=无，影响=不删除 exe。
    await current.update("zoteroStyleDataPath", undefined, vscode.ConfigurationTarget.Global); // 清除指标；参数业务=恢复自动发现，范围=键/undefined/Global，默认=无，影响=不删除 JSON。
    await refreshDiscoveredEnvironment(dependencies.environmentState); // 重跑发现；参数业务=运行时立即恢复自动路径，范围=状态对象，默认=无，影响=只读。
    void vscode.window.showInformationMessage("已清除本机路径设置，扩展将继续使用自动检测结果。"); // 显示成功；参数业务=防止误解为删除文件，范围=字符串，默认=无，影响=无。
  } else {
    await showDiagnostics(dependencies); // 显示诊断；参数业务=复用命令实现，范围=依赖对象，默认=无，影响=只读。
  }
  await dependencies.context.globalState.update(SETUP_STATE_KEY, dependencies.context.extension.packageJSON.version as string); // 记录已配置版本；参数业务=停止首次提示，范围=globalState键/版本，默认=无，影响=不写工作区。
}

export async function showDiagnostics(dependencies: SetupDependencies): Promise<void> {
  const discovered = await refreshDiscoveredEnvironment(dependencies.environmentState); // 刷新环境；参数业务=报告当前实际路径，范围=状态对象，默认=无，影响=有限只读检查。
  const executablePath = effectiveExecutablePath(dependencies.environmentState); // 读取有效程序；业务=显示设置或自动路径，范围=字符串，默认=""，影响=不启动。
  const stylePath = effectiveStyleDataPath(dependencies.environmentState); // 读取有效指标；业务=显示设置或自动路径，范围=字符串，默认=""，影响=不读取正文。
  let apiStatus = "不可连接"; // 初始化API状态；业务=连接失败仍生成完整报告，范围=文本，默认=不可连接，影响=不抛异常。
  try {
    const response = await dependencies.api.healthCheck(); // 检查API；参数业务=验证Zotero正在运行，范围=一次loopback GET，默认=无，影响=不读取文献数据。
    apiStatus = `可连接（${response || "HTTP 200"}）`; // 记录成功；业务=展示根响应，范围=短文本，默认=HTTP 200，影响=不含文献正文。
  } catch (error) {
    apiStatus = `不可连接（${error instanceof Error ? error.message : String(error)}）`; // 记录失败；业务=区分拒绝/超时，范围=错误文本，默认=无，影响=不终止报告。
  }
  const pdfExtension = vscode.extensions.getExtension("mathematic.vscode-pdf"); // 查询 PDF 扩展；参数业务=判断默认 pdf.view 提供者，范围=扩展ID，默认=undefined，影响=不安装或启用扩展。
  const current = configuration(); // 读取设置；业务=报告基础连接和查看器，范围=WorkspaceConfiguration，默认=无，影响=不修改。
  const lines = [ // 业务目标=输出可复制诊断；关键参数与默认=路径缺失显示未发现；替换示例=发给维护者时无需附文献内容。
    "===== Zotero Library Bridge 诊断 =====",
    `时间：${new Date().toISOString()}`,
    `编辑器：${vscode.env.appName} ${vscode.version}`,
    `扩展：${dependencies.context.extension.id}@${String(dependencies.context.extension.packageJSON.version)}`,
    `平台：${process.platform} ${process.arch}`,
    `Zotero API：${apiStatus}`,
    `baseUrl：${current.get<string>("baseUrl", "http://127.0.0.1:23119/api")}`,
    `Zotero 程序：${executablePath || "未发现"}`,
    `程序存在：${await exists(executablePath) ? "是" : "否"}`,
    `程序来源：${discovered.executableSource || "无"}`,
    `Zotero 数据目录：${discovered.zoteroDataDirectory || "未发现"}`,
    `数据目录来源：${discovered.dataDirectorySource || "无"}`,
    `zoterostyle.json：${stylePath || "未发现"}`,
    `指标文件存在：${await exists(stylePath) ? "是" : "否"}`,
    `指标来源：${discovered.styleDataSource || "无"}`,
    `PDF viewType：${current.get<string>("pdfViewType", "pdf.view")}`,
    `mathematic.vscode-pdf：${pdfExtension ? `${pdfExtension.packageJSON.version ?? "已安装"}${pdfExtension.isActive ? "（已激活）" : "（未激活）"}` : "未安装"}`,
    `自动刷新：${current.get<number>("autoRefreshSeconds", 20)} 秒`,
    "权限边界：仅 GET Zotero 本地 API；不读写 zotero.sqlite；不复制或修改任何附件。"
  ];
  dependencies.output.appendLine(""); // 插入空行；业务=分隔历史日志，范围=空字符串，默认=无，影响=无。
  dependencies.output.appendLine(lines.join("\n")); // 写入报告；参数业务=便于复制排障，范围=多行文本，默认=无，影响=包含本机路径但不含文献正文或密钥。
  dependencies.output.show(true); // 显示输出；参数业务=保留编辑器焦点，范围=preserveFocus布尔值，默认=false，影响=true不抢走当前文献标签页。
}

export async function offerFirstRunSetup(dependencies: SetupDependencies): Promise<void> {
  const installedVersion = String(dependencies.context.extension.packageJSON.version); // 读取版本；业务=新用户或大版本迁移时判断，范围=字符串，默认=无，影响=不依赖硬编码版本。
  const completedVersion = dependencies.context.globalState.get<string>(SETUP_STATE_KEY); // 读取向导状态；业务=避免重复提示，范围=字符串/undefined，默认=undefined，影响=同版本只检查一次。
  if (completedVersion === installedVersion) {
    return; // 已完成；业务=静默启动，范围=当前函数，默认=无，影响=不发额外API请求。
  }
  try {
    await dependencies.api.healthCheck(); // 验证现成连接；参数业务=Zotero运行时无需打扰用户，范围=一次loopback GET，默认=无，影响=成功即记录完成。
    await dependencies.context.globalState.update(SETUP_STATE_KEY, installedVersion); // 记录完成；参数业务=自动配置可用，范围=globalState，默认=无，影响=后续不弹窗。
    return; // 结束；业务=在线用户无干扰，范围=当前函数，默认=无，影响=无。
  } catch {
    // 离线时提供明确入口；业务=新安装可选择启动或配置，范围=首次运行，默认=无，影响=不把正常未启动写成异常。
  }
  const selected = await vscode.window.showInformationMessage("Zotero 文献库尚未连接。可启动 Zotero，或运行配置向导检查本机环境。", "启动 Zotero", "配置向导", "稍后"); // 显示首次提示；参数业务=给出三种非破坏操作，范围=消息和按钮，默认=关闭，影响=仅当前版本一次。
  if (selected === "启动 Zotero") {
    await vscode.commands.executeCommand("antigravityZotero.startZotero"); // 启动命令；参数业务=复用自动发现和连接重试，范围=命令ID，默认=无，影响=启动本机Zotero。
  } else if (selected === "配置向导") {
    await runSetupWizard(dependencies); // 运行向导；参数业务=自动或手选路径，范围=依赖对象，默认=无，影响=可能写扩展用户设置。
  }
  await dependencies.context.globalState.update(SETUP_STATE_KEY, installedVersion); // 记录已提示；参数业务=用户选择稍后也不反复打扰，范围=globalState，默认=无，影响=仍可从命令面板手动运行。
}
