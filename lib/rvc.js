// dsh-voice-studio · YuVoice Studio HTTP 客户端
//
// RVC 链路：POST /api/v1/convert（multipart，Studio 自带 ffmpeg 解码，mp3 可以直接喂）
// 事实来源：GET /api/v1/models；注册新音色后 POST /api/v1/models/refresh 再读一遍确认。

import { readFileSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import path from 'node:path';

export class RvcError extends Error {
  constructor(message, code = 'RVC_FAILED') {
    super(message);
    this.name = 'RvcError';
    this.code = code;
  }
}

export function studioBase(cfg) {
  return `http://${cfg.rvc.host}:${cfg.rvc.port}`;
}

function composeSignal(external, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!external) return timeout;
  return AbortSignal.any([external, timeout]);
}

async function readErrorBody(response) {
  const text = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(text);
    return parsed?.detail || parsed?.message || parsed?.error || text.slice(0, 400);
  } catch {
    return text.slice(0, 400);
  }
}

export async function rvcHealth(cfg, { timeoutMs = 3000, signal } = {}) {
  try {
    const response = await fetch(`${studioBase(cfg)}/api/v1/health`, {
      signal: composeSignal(signal, timeoutMs),
    });
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
    return { ok: true, body: await response.json() };
  } catch (error) {
    return { ok: false, error: String(error?.message || error) };
  }
}

export async function rvcModels(cfg, { timeoutMs = 10000, signal } = {}) {
  const response = await fetch(`${studioBase(cfg)}/api/v1/models`, {
    signal: composeSignal(signal, timeoutMs),
  });
  if (!response.ok) {
    throw new RvcError(`读模型列表失败：HTTP ${response.status} ${await readErrorBody(response)}`, 'RVC_MODELS_FAILED');
  }
  const body = await response.json();
  return Array.isArray(body?.models) ? body.models : [];
}

export async function refreshModels(cfg, { timeoutMs = 60000, signal } = {}) {
  const response = await fetch(`${studioBase(cfg)}/api/v1/models/refresh`, {
    method: 'POST',
    signal: composeSignal(signal, timeoutMs),
  });
  if (!response.ok) {
    throw new RvcError(`刷新模型列表失败：HTTP ${response.status} ${await readErrorBody(response)}`, 'RVC_REFRESH_FAILED');
  }
  return response.json().catch(() => ({}));
}

function detailFromBuffer(buffer) {
  const text = buffer.toString('utf8');
  try {
    const parsed = JSON.parse(text);
    return parsed?.detail || parsed?.message || parsed?.error || text.slice(0, 400);
  } catch {
    return text.slice(0, 400);
  }
}

/**
 * Send multipart with node:http. Node's global fetch (undici) has a 5-minute
 * headers timeout, which is shorter than a full-song RVC conversion. A direct
 * http.request has no such implicit deadline; we control timeoutMs.
 */
function postMultipart(cfg, route, fields, file, { timeoutMs = 1800000, signal } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let aborted = false;
    const boundary = '----dfy' + randomUUID().replace(/-/g, '');
    const chunks = [];
    for (const [name, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      chunks.push(Buffer.from(
        '--' + boundary + '\r\n'
        + 'Content-Disposition: form-data; name="' + name + '"\r\n\r\n'
        + String(value) + '\r\n',
      ));
    }
    const fileData = readFileSync(file);
    const fileName = path.basename(file).replace(/"/g, '');
    const fileType = /\.mp3$/i.test(file) ? 'audio/mpeg' : /\.flac$/i.test(file) ? 'audio/flac' : 'audio/wav';
    chunks.push(Buffer.from(
      '--' + boundary + '\r\n'
      + 'Content-Disposition: form-data; name="file"; filename="' + fileName + '"\r\n'
      + 'Content-Type: ' + fileType + '\r\n\r\n',
    ));
    chunks.push(fileData);
    chunks.push(Buffer.from('\r\n--' + boundary + '--\r\n'));
    const body = Buffer.concat(chunks);

    const req = httpRequest({
      host: cfg.rvc.host,
      port: cfg.rvc.port,
      path: route,
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=' + boundary,
        'content-length': body.length,
      },
    }, (res) => {
      const parts = [];
      res.on('data', (chunk) => parts.push(chunk));
      res.on('error', (error) => {
        if (settled) return;
        settled = true;
        reject(new RvcError('读取 Studio 响应失败：' + error.message, 'RVC_RESPONSE_FAILED'));
      });
      res.on('end', () => {
        if (settled) return;
        settled = true;
        const responseBody = Buffer.concat(parts);
        const headers = {};
        for (const [key, value] of Object.entries(res.headers)) {
          headers[key.toLowerCase()] = Array.isArray(value) ? value[0] : value;
        }
        resolve({ statusCode: res.statusCode || 0, headers, body: responseBody });
      });
    });

    req.setTimeout(timeoutMs, () => {
      timedOut = true;
      req.destroy(new RvcError('RVC 转换超时（' + Math.round(timeoutMs / 1000) + 's）', 'RVC_TIMEOUT'));
    });
    if (signal) {
      signal.addEventListener('abort', () => {
        aborted = true;
        req.destroy(new RvcError('RVC 转换被取消（服务端可能仍在跑完当前段）', 'RVC_ABORTED'));
      }, { once: true });
    }
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      if (aborted) reject(new RvcError('RVC 转换被取消（服务端可能仍在跑完当前段）', 'RVC_ABORTED'));
      else if (timedOut) reject(new RvcError('RVC 转换超时（' + Math.round(timeoutMs / 1000) + 's）', 'RVC_TIMEOUT'));
      else reject(new RvcError('连不上 YuVoice Studio（' + studioBase(cfg) + '）：' + error.message, 'RVC_UNREACHABLE'));
    });
    req.end(body);
  });
}

/**
 * 跑一次变声。
 * @returns {Promise<{buffer: Buffer, sampleRate: number, duration: number, elapsed: number, rtf: number,
 *   indexUsed: boolean, warnings: string[], requestId: string|null, segments: number}>}
 */
export async function convertFile(cfg, {
  file,
  model,
  f0Method = cfg.rvc.f0Method,
  indexRate = cfg.rvc.indexRate,
  protect = cfg.rvc.protect,
  rmsMixRate = cfg.rvc.rmsMixRate,
  f0UpKey = cfg.rvc.pitch,
  sid = cfg.rvc.sid,
  outputFormat = 'wav',
  timeoutMs = 1800000,
  signal,
} = {}) {
  if (!file) throw new RvcError('convertFile 需要 file', 'RVC_NO_FILE');
  if (!statSync(file).isFile()) throw new RvcError(`不是普通文件：${file}`, 'RVC_BAD_FILE');

  const response = await postMultipart(cfg, '/api/v1/convert', {
    model: String(model),
    f0_method: String(f0Method),
    index_rate: String(indexRate),
    protect: String(protect),
    rms_mix_rate: String(rmsMixRate),
    f0_up_key: String(f0UpKey),
    sid: String(sid),
    output_format: outputFormat,
  }, file, { timeoutMs, signal });

  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new RvcError('RVC 转换失败：HTTP ' + response.statusCode + ' ' + detailFromBuffer(response.body), 'RVC_CONVERT_FAILED');
  }

  const buffer = response.body;
  const header = (name, fallback = null) => {
    const value = response.headers[name];
    return value === undefined ? fallback : value;
  };
  const warningsRaw = header('x-warnings', '0');
  return {
    buffer,
    sampleRate: Number(header('x-audio-sample-rate', 0)) || null,
    duration: Number(header('x-audio-duration', 0)) || null,
    elapsed: Number(header('x-elapsed', 0)) || null,
    rtf: Number(header('x-rtf', 0)) || null,
    indexUsed: header('x-index-used', '0') === '1',
    warnings: Number(warningsRaw) > 0 ? [`Studio 报了 ${warningsRaw} 条警告`] : [],
    requestId: header('x-request-id'),
    segments: Number(header('x-segments', 0)) || null,
  };
}
