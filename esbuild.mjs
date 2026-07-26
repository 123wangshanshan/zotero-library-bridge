// esbuild.mjs | 将 TypeScript 扩展打包为 VS Code兼容宿主可加载的 CommonJS 文件 | Codex | 2026-07-26
import * as esbuild from "esbuild"; // 引入 esbuild 构建 API；业务=打包扩展，范围=当前安装版本，默认=无，影响=决定输出兼容性。

const watchMode = process.argv.includes("--watch"); // 读取监听开关；业务=开发时增量构建，范围=true/false，默认=false，影响=true 时持续占用一个构建进程。

const buildOptions = { // 定义统一构建参数；业务=确保VS Code兼容扩展宿主可加载，范围=esbuild BuildOptions，默认=各字段由 esbuild 决定，影响=控制包体与调试体验。
  entryPoints: ["src/extension.ts"], // 入口文件；业务=扩展激活模块，范围=现有 TypeScript 文件，默认=无，影响=缺失时构建直接失败。
  bundle: true, // 合并内部模块；业务=生成单一扩展文件，范围=true/false，默认=false，影响=true 可减少部署遗漏。
  external: ["vscode"], // 排除宿主 API；业务=运行时由当前编辑器注入 vscode，范围=包名数组，默认=[]，影响=未排除会导致运行时装载错误。
  format: "cjs", // 输出模块制式；业务=匹配扩展宿主 Node 加载器，范围=cjs/esm/iife，默认=esm，影响=cjs 兼容 engines.vscode 1.84。
  platform: "node", // 目标平台；业务=启用 Node 内置模块，范围=node/browser/neutral，默认=browser，影响=node 允许使用 http/fs。
  target: "node18", // 最低 Node 语法；业务=兼容 VS Code 1.84 扩展宿主，范围=esbuild target，默认=esnext，影响=node18 避免输出过新的语法。
  outfile: "dist/extension.js", // 输出路径；业务=对应 package.json main，范围=工作区相对路径，默认=无，影响=路径不一致会使扩展无法激活。
  sourcemap: true, // 生成源码映射；业务=定位运行时错误，范围=true/false，默认=false，影响=增加少量包体但显著改善诊断。
  minify: false, // 保留可读输出；业务=便于共享与排错，范围=true/false，默认=false，影响=false 仅增加少量包体。
  logLevel: "info" // 构建日志级别；业务=显示错误和产物信息，范围=silent/error/warning/info/debug/verbose，默认=info，影响=不改变产物。
}; // 结束构建参数对象。

if (watchMode) { // 判断是否进入监听模式；业务=区分开发与一次性构建，范围=布尔值，默认=false，影响=true 时不自动退出。
  const context = await esbuild.context(buildOptions); // 创建增量构建上下文；参数业务=复用上述配置，范围=BuildOptions，默认=无，影响=减少重复构建耗时。
  await context.watch(); // 启动文件监听；参数=无，默认=无，影响=源码变化后自动重建。
  console.log("正在监听 Zotero 文献库扩展源码变化。"); // 输出状态；参数业务=人类可读提示，范围=字符串，默认=无，影响=不改变构建结果。
} else {
  await esbuild.build(buildOptions); // 执行单次构建；参数业务=生成 dist/extension.js，范围=BuildOptions，默认=无，影响=错误时以非零状态退出。
}
