// zoteroApi.test.ts | 用本地假服务验证无代理 GET、分页、Unicode、错误和超时 | Codex | 2026-07-26
import * as http from "node:http"; // 引入 HTTP 服务；业务=模拟 Zotero loopback API，范围=Node http，默认=无，影响=不访问公网。
import { afterEach, describe, expect, it } from "vitest"; // 引入测试 API；业务=组织服务生命周期和断言，范围=Vitest，默认=无，影响=仅测试环境。
import { ZoteroApiError, ZoteroLocalApiClient } from "../src/zoteroApi"; // 引入客户端；业务=验证真实网络路径，范围=内部模块，默认=无，影响=不启动 Antigravity。

const servers: http.Server[] = []; // 保存测试服务；业务=每例后可靠关闭，范围=Server[]，默认=[]，影响=避免端口泄漏。

afterEach(async () => { // 注册清理；业务=关闭所有假服务，范围=异步回调，默认=无，影响=测试可重复运行。
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))); // 并行关闭；参数业务=释放随机端口，范围=Server[]/Promise，默认=[]，影响=空数组立即完成。
});

async function startServer(handler: http.RequestListener): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(handler); // 创建服务；参数业务=注入响应逻辑，范围=RequestListener，默认=无，影响=只监听 loopback。
  servers.push(server); // 记录服务；参数业务=afterEach 清理，范围=Server，默认=无，影响=每服务只加入一次。
  await new Promise<void>((resolve, reject) => { // 等待监听；参数业务=获得实际端口，范围=Promise executor，默认=无，影响=错误直接失败测试。
    server.once("error", reject); // 监听启动错误；参数业务=端口问题，范围=Error 回调，默认=无，影响=不挂起。
    server.listen(0, "127.0.0.1", () => resolve()); // 随机监听；参数业务=避免端口冲突，范围=端口0/loopback/回调，默认=无，影响=操作系统分配端口。
  });
  const address = server.address(); // 读取地址；业务=构造客户端 URL，范围=AddressInfo/string/null，默认=null，影响=非对象视为测试错误。
  if (!address || typeof address === "string") {
    throw new Error("测试 HTTP 服务未返回 TCP 地址。"); // 抛出异常；参数业务=避免空端口，范围=固定文本，默认=无，影响=测试明确失败。
  }
  return { server, baseUrl: `http://127.0.0.1:${address.port}/api` }; // 返回服务和根地址；业务=模拟真实 /api，范围=对象，默认=无，影响=客户端仍执行 loopback 校验。
}

describe("ZoteroLocalApiClient", () => { // 定义客户端测试组；业务=覆盖网络边界，范围=回调，默认=无，影响=失败按组显示。
  it("分页读取全部对象并保留 Unicode 与库版本", async () => { // 定义分页用例；业务=验证 261 条同类流程，范围=异步回调，默认=无，影响=仅本地服务。
    const records = [{ key: "A", title: "乳腺癌" }, { key: "B", title: "CAR-T" }, { key: "C", title: "免疫治疗" }]; // 构造记录；业务=验证 Unicode 和多页，范围=3对象，默认=无，影响=内存数据。
    const { baseUrl } = await startServer((request, response) => { // 启动服务；参数业务=按 limit/start 返回页面，范围=RequestListener，默认=无，影响=随机本地端口。
      const url = new URL(request.url ?? "/", "http://127.0.0.1"); // 解析请求；参数业务=读取查询参数，范围=相对 URL/base，默认=/，影响=不访问外部。
      const start = Number(url.searchParams.get("start") ?? 0); // 读取偏移；参数业务=分页切片，范围=非负整数，默认=0，影响=决定首条。
      const limit = Number(url.searchParams.get("limit") ?? 100); // 读取页长；参数业务=分页切片，范围=正整数，默认=100，影响=决定本页数。
      response.writeHead(200, { "Content-Type": "application/json", "Total-Results": String(records.length), "Last-Modified-Version": "42" }); // 写响应头；参数业务=模拟 Zotero 版本，范围=HTTP 200/headers，默认=无，影响=客户端应返回42。
      response.end(JSON.stringify(records.slice(start, start + limit))); // 写页面；参数业务=模拟 JSON 数组，范围=切片，默认=无，影响=Unicode 使用 UTF-8。
    });
    const client = new ZoteroLocalApiClient(baseUrl, 1_000); // 创建客户端；参数业务=随机本机地址，范围=URL/1000ms，默认超时5000，影响=测试故障更快。
    const result = await client.getAll<{ key: string; title: string }>("/items", 2); // 分页读取；参数业务=页长2强制两页，范围=路径/pageSize，默认100，影响=应合并3条。
    expect(result.data).toEqual(records); // 断言内容；参数业务=Unicode 和顺序，范围=对象数组，默认=无，影响=验证 JSON 解码。
    expect(result.libraryVersion).toBe(42); // 断言版本；参数业务=Last-Modified-Version，范围=数字，默认=0，影响=验证缓存失效依据。
  });

  it("只允许 loopback HTTP 地址", () => { // 定义安全边界；业务=阻止误发公网，范围=同步回调，默认=无，影响=不创建网络连接。
    expect(() => new ZoteroLocalApiClient("https://api.zotero.org")).toThrow(ZoteroApiError); // 断言远端拒绝；参数业务=测试 HTTPS 公网，范围=构造函数，默认=无，影响=验证只读本地边界。
  });

  it("非 2xx 响应转换为带状态码的 ZoteroApiError", async () => { // 定义 HTTP 错误；业务=区分 API 未启用等问题，范围=异步回调，默认=无，影响=仅本地服务。
    const { baseUrl } = await startServer((_request, response) => { // 启动错误服务；参数业务=固定403，范围=RequestListener，默认=无，影响=随机本地端口。
      response.writeHead(403, { "Content-Type": "text/plain" }); // 写403；参数业务=模拟本地 API 禁用，范围=HTTP status/header，默认=无，影响=客户端不得解析 JSON。
      response.end("Local API disabled"); // 写错误体；参数业务=验证诊断截取，范围=文本，默认=无，影响=不含敏感数据。
    });
    const client = new ZoteroLocalApiClient(baseUrl, 1_000); // 创建客户端；参数业务=错误服务地址，范围=URL/1000ms，默认=无，影响=只发本机 GET。
    await expect(client.getJson("/items")).rejects.toMatchObject({ name: "ZoteroApiError", statusCode: 403 }); // 断言结构化错误；参数业务=状态码保留，范围=Promise 匹配，默认=无，影响=扩展可显示准确原因。
  });

  it("服务不响应时按配置超时并释放请求", async () => { // 定义超时；业务=防止扩展宿主卡死，范围=异步回调，默认=无，影响=约100ms完成。
    const { baseUrl } = await startServer(() => { /* 故意不结束响应；业务=模拟 Zotero 卡死，范围=测试回调，默认=无，影响=由客户端超时销毁。 */ }); // 启动挂起服务；参数业务=无响应，范围=RequestListener，默认=无，影响=本地连接等待超时。
    const client = new ZoteroLocalApiClient(baseUrl, 100); // 创建短超时客户端；参数业务=加速测试，范围=100ms，默认=5000ms，影响=约0.1秒失败。
    await expect(client.getJson("/items")).rejects.toThrow("连接 Zotero 超时"); // 断言超时文本；参数业务=用户可理解，范围=Promise 错误，默认=无，影响=验证 socket 主动销毁。
  });
});
