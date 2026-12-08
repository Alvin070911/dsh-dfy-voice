// dsh-voice-studio · 结果缓存
//
// 缓存键口径（方案 4.5）：sha256(JSON.stringify({mode, text, pitch, speed, refAudioMtime, refText, modelMtime, params}))
// 命中时直接返回缓存目录里的同一个文件（不复制），并把 cached=true 交给调用方。

import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 稳定序列化：对象键排序，保证同内容同哈希。 */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  const parts = keys
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
  return `{${parts.join(',')}}`;
}

export function cacheKey(parts) {
  return createHash('sha256').update(stableStringify(parts)).digest('hex');
}

/** 大文件哈希（模型 / 参考音频用，不一次性读进内存）。 */
export function sha256File(file) {
  if (!file || !existsSync(file)) return null;
  const hash = createHash('sha256');
  const chunk = Buffer.alloc(1024 * 1024);
  const fd = openSync(file, 'r');
  try {
    let read = 0;
    do {
      read = readSync(fd, chunk, 0, chunk.length, null);
      if (read > 0) hash.update(chunk.subarray(0, read));
    } while (read > 0);
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex').toUpperCase();
}

/** 文件指纹：存在则返回 {size, mtimeMs}，否则 null。 */
export function fileStamp(file) {
  if (!file || !existsSync(file)) return null;
  const stat = statSync(file);
  return { size: stat.size, mtimeMs: Math.trunc(stat.mtimeMs) };
}

export class Cache {
  constructor(dir) {
    this.dir = dir;
  }

  metaFile(key) {
    return path.join(this.dir, `${key}.json`);
  }

  /** @returns {{file: string, meta: object, fromCache: boolean} | null} */
  lookup(key) {
    const metaPath = this.metaFile(key);
    if (!existsSync(metaPath)) return null;
    let meta;
    try {
      meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    } catch {
      return null;
    }
    // 优先返回当初交付给用户的 outDir 文件；它被删了就用缓存副本
    if (meta?.file && existsSync(meta.file)) return { file: meta.file, meta, fromCache: false };
    if (meta?.cacheFile && existsSync(meta.cacheFile)) return { file: meta.cacheFile, meta, fromCache: true };
    return null;
  }

  /**
   * 把已生成的文件收进缓存。
   * keepSource=true 时复制而不是搬走：outDir 里的成品要留给用户，缓存只是副本。
   * @returns {{file: string, meta: object}}
   */
  store(key, sourceFile, meta = {}, { keepSource = false } = {}) {
    mkdirSync(this.dir, { recursive: true });
    const ext = path.extname(sourceFile) || '.wav';
    const target = path.join(this.dir, `${key}${ext}`);
    if (path.resolve(sourceFile) !== path.resolve(target)) {
      if (keepSource) {
        copyFileSync(sourceFile, target);
      } else {
        try {
          renameSync(sourceFile, target);
        } catch {
          copyFileSync(sourceFile, target);
          rmSync(sourceFile, { force: true });
        }
      }
    }
    const record = {
      ...meta,
      file: keepSource ? sourceFile : target,
      cacheFile: target,
      key,
      storedAt: new Date().toISOString(),
    };
    writeFileSync(this.metaFile(key), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    return { file: keepSource ? sourceFile : target, meta: record };
  }

  /** 清空缓存目录里的全部条目（只在缓存目录内，不碰别处）。 */
  clear() {
    if (!existsSync(this.dir)) return { removed: 0, freedBytes: 0 };
    let removed = 0;
    let freedBytes = 0;
    for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.join(this.dir, entry.name);
      try {
        const size = statSync(file).size;
        rmSync(file, { force: true });
        removed += 1;
        freedBytes += size;
      } catch {
        // 文件被占用就跳过
      }
    }
    return { removed, freedBytes };
  }

  /**
   * 按"条目"清理：<key>.json + <key>.<ext> 一起删，避免留半个条目占空间。
   * 只删缓存目录里的东西，不接受任意路径。
   */
  sweep({ maxAgeDays = 30, maxBytes = 2 * 1024 * 1024 * 1024 } = {}) {
    if (!existsSync(this.dir)) return { removed: 0, freedBytes: 0, kept: 0 };
    const now = Date.now();
    const files = readdirSync(this.dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.join(this.dir, entry.name);
        const stat = statSync(file);
        return { file, name: entry.name, size: stat.size, mtimeMs: stat.mtimeMs };
      });

    // 同一个 key 的 json 与音频算一个条目
    const groups = new Map();
    for (const file of files) {
      const key = file.name.replace(/\.[^.]+$/, '');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(file);
    }

    const entries = [...groups.entries()]
      .map(([key, list]) => ({
        key,
        list,
        size: list.reduce((sum, item) => sum + item.size, 0),
        mtimeMs: Math.max(...list.map((item) => item.mtimeMs)),
      }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    let removed = 0;
    let freedBytes = 0;
    let kept = 0;
    let liveBytes = 0;
    for (const entry of entries) {
      // 用 >= ：maxAgeDays=0 表示"全部清掉"，同一毫秒内写入的条目也要算过期
      const tooOld = now - entry.mtimeMs >= maxAgeDays * 86400000;
      const tooBig = liveBytes + entry.size > maxBytes;
      if (tooOld || tooBig) {
        for (const file of entry.list) {
          rmSync(file.file, { force: true });
          removed += 1;
          freedBytes += file.size;
        }
        continue;
      }
      liveBytes += entry.size;
      kept += 1;
    }
    return { removed, freedBytes, kept };
  }
}
