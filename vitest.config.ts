// vitest.config.ts | 配置 Zotero 文献库扩展的 Node 单元与集成测试 | Codex | 2026-07-26
import { defineConfig } from "vitest/config"; // 引入 Vitest 配置 API；业务=类型安全定义测试，范围=当前安装版本，默认=无，影响=只作用测试命令。

export default defineConfig({ // 导出测试配置；业务=统一测试环境，范围=UserConfig，默认=Vitest 默认值，影响=不改变扩展运行时。
  test: { // 定义测试参数；业务=控制发现与超时，范围=TestConfig，默认=Vitest 默认值，影响=提高 Windows 稳定性。
    environment: "node", // 测试环境；业务=提供 http/fs，范围=node/jsdom/happy-dom，默认=node，影响=不模拟浏览器。
    include: ["test/**/*.test.ts"], // 测试文件；业务=只运行明确测试，范围=glob，默认=广泛匹配，影响=避免把源码当测试。
    testTimeout: 10_000, // 单测试超时；业务=允许真实 Zotero 本机请求，范围=正整数 ms，默认=5000，影响=故障最多等待10秒。
    hookTimeout: 10_000, // 钩子超时；业务=允许 Windows 启停假服务，范围=正整数 ms，默认=10000，影响=不改变测试逻辑。
    reporters: ["default"] // 报告器；业务=输出失败详情，范围=Vitest reporter，默认=default，影响=控制终端文本。
  }
}); // 结束测试配置。
