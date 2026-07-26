// zoteroApi.ts | 通过无代理 loopback HTTP 读取 Zotero 本地只读 API | Codex | 2026-07-26
import * as http from "node:http"; // 引入 Node HTTP；业务=绕过系统代理访问 Zotero，范围=http 协议，默认=无，影响=避免 localhost 被代理劫持。
import type { IncomingHttpHeaders, RequestOptions } from "node:http"; // 引入请求类型；业务=约束响应头和参数，范围=Node 类型，默认=无，影响=仅提高编译期安全。

export interface ApiResponse<T> {
  data: T;
  headers: IncomingHttpHeaders;
  statusCode: number;
}

export interface PagedApiResponse<T> {
  data: T[];
  headers: IncomingHttpHeaders;
  libraryVersion: number;
}

export class ZoteroApiError extends Error {
  public constructor( // 业务目标=保留 HTTP 状态和响应体；关键参数与默认=statusCode 无默认、body 默认空串；替换示例=网络错误可传 undefined。
    message: string, // 业务=人类可读错误，范围=非空字符串，默认=无，影响=直接显示在诊断输出。
    public readonly statusCode?: number, // 业务=HTTP 状态码，范围=100–599 或 undefined，默认=undefined，影响=用于区分未启动与未授权。
    public readonly body = "" // 业务=原始响应体，范围=任意字符串，默认=""，影响=最多用于诊断，不参与数据解析。
  ) {
    super(message); // 调用 Error 构造器；参数业务=设置错误文本，范围=字符串，默认=无，影响=决定日志信息。
    this.name = "ZoteroApiError"; // 固定错误类型名；业务=便于分类，范围=字符串，默认=Error，影响=不改变 HTTP 行为。
  }
}

export class ZoteroLocalApiClient {
  private readonly baseUrl: URL;

  public constructor( // 业务目标=创建只允许 loopback 的 Zotero 客户端；关键参数与默认=baseUrl 由配置提供、timeoutMs 默认 5000；替换示例=测试时传随机本地端口。
    baseUrl: string, // 业务=本地 API 根地址，范围=http://127.0.0.1 或 localhost，默认=配置值，影响=错误地址将无法连接 Zotero。
    private readonly timeoutMs = 5_000 // 业务=单请求超时，范围=500–60000 ms，默认=5000，影响=越小故障反馈越快但慢机更易超时。
  ) {
    this.baseUrl = new URL(baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`); // 规范根地址；参数业务=确保相对 URL 正确拼接，范围=合法 URL，默认=无，影响=末尾斜杠缺失不会吞掉 api 路径。
    this.assertLoopbackUrl(this.baseUrl); // 校验地址；参数业务=阻止把无密钥请求发往远端，范围=URL，默认=无，影响=非 loopback 配置立即报错。
  }

  public async healthCheck(): Promise<string> {
    const response = await this.requestBuffer(""); // 读取 API 根；参数业务=验证 Zotero 进程，范围=空相对路径，默认=无，影响=只发出一个 GET。
    return response.data.toString("utf8").trim(); // 解码状态文本；参数业务=转为 UTF-8，范围=BufferEncoding，默认=utf8，影响=去除尾部换行。
  }

  public async getJson<T>(relativePath: string): Promise<ApiResponse<T>> {
    const response = await this.requestBuffer(relativePath); // 发出 GET；参数业务=读取指定 API 资源，范围=相对路径，默认=无，影响=每次调用产生一个本机请求。
    const text = response.data.toString("utf8"); // 解码 JSON；参数业务=得到可解析文本，范围=utf8，默认=utf8，影响=保留中文内容。
    try {
      const data = JSON.parse(text) as T; // 解析结构化响应；参数业务=转换为 API 类型，范围=合法 JSON，默认=无，影响=非法响应进入明确异常。
      return { data, headers: response.headers, statusCode: response.statusCode }; // 返回数据与版本头；业务=供分页和缓存使用，范围=ApiResponse，默认=无，影响=不丢失 Last-Modified-Version。
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error); // 规范解析错误；参数业务=生成诊断，范围=任意异常，默认=无，影响=不暴露未定义对象。
      throw new ZoteroApiError(`Zotero 返回了无法解析的 JSON：${reason}`, response.statusCode, text.slice(0, 500)); // 抛出结构化异常；参数业务=报告异常响应，范围=状态码与前 500 字符，默认=无，影响=限制日志体积。
    }
  }

  public async getText(relativePath: string): Promise<ApiResponse<string>> {
    const response = await this.requestBuffer(relativePath); // 发出 GET；参数业务=读取纯文本附件 URL，范围=相对路径，默认=无，影响=产生一个本机请求。
    return { data: response.data.toString("utf8").trim(), headers: response.headers, statusCode: response.statusCode }; // 解码并返回；业务=得到 file:// URL，范围=UTF-8 文本，默认=无，影响=去除无意义换行。
  }

  public async getAll<T>( // 业务目标=完整读取分页资源；关键参数与默认=pageSize 默认 100；替换示例=测试可传 2 验证分页。
    relativePath: string, // 业务=集合端点，范围=API 相对路径，默认=无，影响=决定读取 collections/items/attachments。
    pageSize = 100 // 业务=每页对象数，范围=1–100，默认=100，影响=261 条文献只需 3 次请求。
  ): Promise<PagedApiResponse<T>> {
    const safePageSize = Math.max(1, Math.min(100, Math.trunc(pageSize))); // 限制页长；参数业务=符合 Zotero 上限，范围=1–100，默认=100，影响=防止服务端拒绝参数。
    const results: T[] = []; // 创建结果数组；业务=按服务器顺序合并页面，范围=T[]，默认=[]，影响=内存随条目数线性增长。
    let start = 0; // 设置首个偏移；业务=从第一页开始，范围=非负整数，默认=0，影响=错误偏移会漏文献。
    let total = Number.POSITIVE_INFINITY; // 设置未知总数；业务=首次请求前允许循环，范围=正数，默认=Infinity，影响=读取响应头后立即收敛。
    let headers: IncomingHttpHeaders = {}; // 保存最后响应头；业务=返回库版本，范围=HTTP 头，默认={}，影响=无版本头时回退 0。

    while (start < total) {
      const separator = relativePath.includes("?") ? "&" : "?"; // 选择查询分隔符；业务=保留原筛选参数，范围=? 或 &，默认=由路径决定，影响=避免生成非法 URL。
      const pagePath = `${relativePath}${separator}limit=${safePageSize}&start=${start}`; // 生成分页路径；业务=读取当前页，范围=合法查询字符串，默认=无，影响=每轮偏移不重复。
      const response = await this.getJson<T[]>(pagePath); // 请求当前页；参数业务=解析对象数组，范围=API 路径，默认=无，影响=网络错误立即停止，避免半快照落盘。
      headers = response.headers; // 保存响应头；业务=提取版本，范围=IncomingHttpHeaders，默认={}，影响=以最后成功页为准。
      const headerTotal = Number(response.headers["total-results"]); // 读取总数；参数业务=确定循环终点，范围=数字字符串，默认=NaN，影响=缺失时用当前页推断。
      total = Number.isFinite(headerTotal) ? headerTotal : start + response.data.length; // 规范总数；业务=兼容测试服务，范围=非负整数，默认=当前页末尾，影响=防止无限循环。
      results.push(...response.data); // 合并页面；参数业务=保持 API 顺序，范围=T[]，默认=无，影响=结果数增加当前页长度。
      if (response.data.length === 0) {
        break; // 空页终止；业务=防止异常 Total-Results 导致死循环，范围=当前循环，默认=无，影响=最多提前结束而不重复请求。
      }
      start += response.data.length; // 推进偏移；业务=请求下一页，范围=正整数增量，默认=页长，影响=服务端返回不足 100 条时仍正确连续。
    }

    const libraryVersion = Number(headers["last-modified-version"] ?? 0); // 读取库版本；参数业务=缓存失效判断，范围=非负整数，默认=0，影响=0 时仍可使用数据但禁用版本优化。
    return { data: results, headers, libraryVersion }; // 返回完整集合；业务=供仓库原子替换，范围=PagedApiResponse，默认=无，影响=调用方不会看到半页状态。
  }

  private assertLoopbackUrl(url: URL): void {
    const allowedHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]); // 定义允许主机；参数业务=限制本机，范围=loopback 名称，默认=四种常见形式，影响=阻止远端泄漏。
    if (url.protocol !== "http:" || !allowedHosts.has(url.hostname)) {
      throw new ZoteroApiError("Zotero baseUrl 必须是 http://127.0.0.1、http://localhost 或 IPv6 loopback 地址。"); // 拒绝不安全地址；参数业务=明确配置错误，范围=固定文本，默认=无，影响=扩展不会访问公网 API。
    }
  }

  private async requestBuffer(relativePath: string): Promise<ApiResponse<Buffer>> {
    const target = new URL(relativePath.replace(/^\//u, ""), this.baseUrl); // 拼接地址；参数业务=保留 api 根路径，范围=相对 URL，默认=无，影响=前导斜杠不会覆盖 /api/。
    this.assertLoopbackUrl(target); // 二次验证目标；参数业务=防止相对地址跳转远端，范围=URL，默认=无，影响=所有请求均留在本机。
    const options: RequestOptions = { // 定义原生请求；业务=显式绕过代理，范围=RequestOptions，默认=Node 默认值，影响=agent:false 每次直连 Zotero。
      protocol: target.protocol, // 协议；业务=固定本机 HTTP，范围=http:，默认=无，影响=与 Zotero 23119 服务一致。
      hostname: target.hostname, // 主机；业务=loopback 连接，范围=允许列表，默认=无，影响=不经过 DNS 外部解析。
      port: target.port || "23119", // 端口；业务=连接 Zotero，范围=1–65535，默认=23119，影响=测试可传随机端口。
      path: `${target.pathname}${target.search}`, // 请求路径；业务=包含 API 和筛选，范围=URL path，默认=/，影响=决定读取对象。
      method: "GET", // 方法；业务=严格只读，范围=GET，默认=GET，影响=永不写 Zotero。
      headers: { "Zotero-API-Version": "3", Accept: "application/json, text/plain;q=0.9" }, // 请求头；业务=锁定 API v3，范围=HTTP 字符串，默认=无，影响=避免未来默认版本变化。
      agent: false // 连接代理；业务=禁用代理池，范围=false，默认=全局 Agent，影响=绕过 Windows 环境代理并隔离连接。
    }; // 结束请求参数对象。

    return await new Promise<ApiResponse<Buffer>>((resolve, reject) => { // 创建异步请求；参数业务=桥接 Node 回调，范围=Promise executor，默认=无，影响=统一错误传播。
      const request = http.request(options, (response) => { // 发起请求；参数业务=读取响应流，范围=RequestOptions/回调，默认=无，影响=只连接 loopback。
        const chunks: Buffer[] = []; // 创建分块容器；业务=聚合 JSON/文本，范围=Buffer[]，默认=[]，影响=响应通常小于数 MB。
        response.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk))); // 收集分块；参数业务=保留二进制完整性，范围=Buffer，默认=无，影响=每块复制一次。
        response.on("end", () => { // 监听结束；参数业务=仅在完整响应后解析，范围=回调，默认=无，影响=避免半截 JSON。
          const body = Buffer.concat(chunks); // 合并响应；参数业务=生成连续 Buffer，范围=Buffer[]，默认=[]，影响=内存等于响应大小。
          const statusCode = response.statusCode ?? 0; // 规范状态码；参数业务=处理缺失值，范围=0 或 100–599，默认=0，影响=0 按错误处理。
          if (statusCode < 200 || statusCode >= 300) {
            reject(new ZoteroApiError(`Zotero API 请求失败：HTTP ${statusCode}`, statusCode, body.toString("utf8").slice(0, 500))); // 拒绝非成功响应；参数业务=保留前 500 字符，范围=状态码，默认=无，影响=不把错误页当数据。
            return; // 结束回调；业务=避免后续 resolve，范围=当前函数，默认=无，影响=Promise 只完成一次。
          }
          resolve({ data: body, headers: response.headers, statusCode }); // 返回完整响应；参数业务=供 JSON/文本解码，范围=ApiResponse，默认=无，影响=保留版本头。
        });
      });

      request.setTimeout(this.timeoutMs, () => { // 设置超时；参数业务=避免 Zotero 卡死拖住扩展，范围=timeoutMs/回调，默认=5000，影响=超时后主动销毁连接。
        request.destroy(new ZoteroApiError(`连接 Zotero 超时（${this.timeoutMs} ms）。`)); // 销毁请求；参数业务=释放 socket，范围=Error，默认=无，影响=触发 error 分支。
      });
      request.on("error", (error) => reject(error)); // 转发连接错误；参数业务=让调用方进入离线模式，范围=Error，默认=无，影响=不吞掉 ECONNREFUSED/ECONNRESET。
      request.end(); // 发送 GET；参数=无，默认=无，影响=请求正式写入 socket。
    });
  }
}
