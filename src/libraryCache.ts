// libraryCache.ts | 在编辑器扩展存储中安全保存只读 Zotero 文库快照 | Codex | 2026-07-26
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"; // 引入异步文件 API；业务=读写扩展缓存，范围=Node fs，默认=无，影响=不接触 Zotero 数据目录。
import * as path from "node:path"; // 引入路径 API；业务=跨 Windows 路径拼接，范围=Node path，默认=无，影响=避免手工分隔符错误。
import type { LibrarySnapshot } from "./types"; // 引入快照类型；业务=约束缓存结构，范围=类型导入，默认=无，影响=运行时零开销。

export class LibraryCache {
  private readonly cachePath: string;

  public constructor(storageDirectory: string) {
    this.cachePath = path.join(storageDirectory, "zotero-library-cache.json"); // 生成缓存路径；参数业务=仅写扩展 globalStorage，范围=绝对目录和固定文件名，默认=无，影响=不会污染工作区或 Zotero。
  }

  public async load(): Promise<LibrarySnapshot | undefined> {
    try {
      const content = await readFile(this.cachePath, "utf8"); // 读取缓存；参数业务=恢复离线树，范围=绝对路径/utf8，默认=无，影响=文件通常小于数 MB。
      const candidate = JSON.parse(content) as Partial<LibrarySnapshot>; // 解析缓存；参数业务=转换为候选快照，范围=合法 JSON，默认=无，影响=损坏文件进入 catch。
      const valid = candidate.schemaVersion === 1 && Array.isArray(candidate.collections) && Array.isArray(candidate.items) && Array.isArray(candidate.attachments); // 校验核心字段；业务=拒绝旧版或半写文件，范围=布尔值，默认=false，影响=无效缓存不会进入界面。
      if (!valid) {
        return undefined; // 忽略无效缓存；业务=回退在线刷新，范围=undefined，默认=无，影响=不抛出阻断扩展。
      }
      return candidate as LibrarySnapshot; // 返回快照；业务=即时显示离线数据，范围=LibrarySnapshot，默认=无，影响=随后仍会校验在线版本。
    } catch {
      return undefined; // 缓存不存在或损坏时静默回退；业务=首装正常启动，范围=undefined，默认=无，影响=不显示误导性错误。
    }
  }

  public async save(snapshot: LibrarySnapshot): Promise<void> {
    const directory = path.dirname(this.cachePath); // 提取存储目录；参数业务=确保父目录存在，范围=绝对路径，默认=无，影响=只定位 globalStorage。
    const temporaryPath = `${this.cachePath}.${process.pid}.tmp`; // 生成临时文件；业务=减少崩溃造成半截 JSON，范围=当前进程唯一，默认=无，影响=同一扩展进程不会冲突。
    await mkdir(directory, { recursive: true }); // 创建目录；参数业务=首次安装准备存储，范围=recursive true/false，默认=false，影响=true 不因父目录存在而报错。
    await writeFile(temporaryPath, JSON.stringify(snapshot), "utf8"); // 写临时快照；参数业务=序列化完整数据，范围=JSON/utf8，默认=无，影响=不格式化以降低体积与写入时间。
    await rm(this.cachePath, { force: true }); // 删除旧缓存；参数业务=兼容 Windows rename 覆盖限制，范围=force true/false，默认=false，影响=true 在文件不存在时不报错。
    await rename(temporaryPath, this.cachePath); // 原子切换新文件；参数业务=避免读到半写内容，范围=同磁盘路径，默认=无，影响=缓存始终是完整版本。
  }
}
