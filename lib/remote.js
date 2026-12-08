// Generic remote voice-service client.
//
// The wire contract is intentionally service-agnostic:
//   GET  /v1/capabilities
//   POST /v1/assets
//   POST /v1/speech | /v1/voice-conversion | /v1/singing
//   GET  /v1/jobs/{id}
//   GET  /v1/jobs/{id}/audio
//
// Authentication is optional for local setups but normally Bearer <apiKey>.

import { openAsBlob, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export class RemoteError extends Error {
  constructor(message, code = 'REMOTE_FAILED') {
    super(message);
    this.name = 'RemoteError';
    this.code = code;
  }
}

export function remoteConfigured(cfg) {
  return Boolean(cfg?.remote?.enabled && cfg.remote.baseUrl && cfg.remote.apiKey);
}

function base(cfg) {
  if (!cfg?.remote?.baseUrl) throw new RemoteError('远程语音服务地址未配置', 'REMOTE_NO_BASE_URL');
  return String(cfg.remote.baseUrl).replace(/\/+$/, '');
}

function headers(cfg, extra = {}) {
  const result = { ...extra };
  if (cfg?.remote?.apiKey) result.authorization = 'Bearer ' + cfg.remote.apiKey;
  return result;
}

async function jsonRequest(cfg, route, { method = 'GET', body, signal, timeoutMs = 60000 } = {}) {
  if (!cfg?.remote?.enabled) throw new RemoteError('远程语音服务未启用', 'REMOTE_DISABLED');
  let response;
  try {
    response = await fetch(base(cfg) + route, {
      method,
      headers: headers(cfg, body ? { 'content-type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new RemoteError('连不上远程语音服务：' + error.message, 'REMOTE_UNREACHABLE');
  }
  const text = await response.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!response.ok) {
    const detail = data?.detail || data?.error || text.slice(0, 300) || ('HTTP ' + response.status);
    throw new RemoteError('远程语音服务 HTTP ' + response.status + '：' + detail, 'REMOTE_HTTP');
  }
  return data;
}

export async function capabilities(cfg, { signal, timeoutMs = 15000 } = {}) {
  return jsonRequest(cfg, '/v1/capabilities', { signal, timeoutMs });
}

async function upload(cfg, file, { signal, timeoutMs = 300000 } = {}) {
  if (!cfg?.remote?.enabled) throw new RemoteError('远程语音服务未启用', 'REMOTE_DISABLED');
  if (!file || !statSync(file).isFile()) throw new RemoteError('上传文件不存在：' + file, 'REMOTE_NO_FILE');
  const form = new FormData();
  let blob;
  try {
    blob = await openAsBlob(file);
  } catch {
    blob = new Blob([readFileSync(file)]);
  }
  form.append('file', blob, path.basename(file));
  let response;
  try {
    response = await fetch(base(cfg) + '/v1/assets', {
      method: 'POST',
      headers: headers(cfg),
      body: form,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new RemoteError('上传到远程语音服务失败：' + error.message, 'REMOTE_UPLOAD_FAILED');
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new RemoteError('远程语音服务上传失败：HTTP ' + response.status + ' ' + text.slice(0, 300), 'REMOTE_UPLOAD_FAILED');
  }
  const data = await response.json();
  if (!data?.id) throw new RemoteError('远程语音服务没有返回资源 ID', 'REMOTE_BAD_ASSET');
  return data.id;
}

async function submit(cfg, kind, payload, { signal } = {}) {
  const route = kind === 'speech' ? '/v1/speech' : kind === 'conversion' ? '/v1/voice-conversion' : '/v1/singing';
  const data = await jsonRequest(cfg, route, { method: 'POST', body: payload, signal });
  if (!data?.id) throw new RemoteError('远程语音服务没有返回任务 ID', 'REMOTE_BAD_JOB');
  return data;
}

export async function waitJob(cfg, id, { signal, timeoutMs = 1800000, onProgress } = {}) {
  if (!/^[0-9a-f]{32}$/.test(String(id))) throw new RemoteError('远程任务 ID 不合法', 'REMOTE_BAD_JOB');
  const started = Date.now();
  let lastStatus = '';
  while (Date.now() - started < timeoutMs) {
    const row = await jsonRequest(cfg, '/v1/jobs/' + id, { signal, timeoutMs: 15000 });
    const status = String(row?.status || '');
    if (status !== lastStatus) {
      lastStatus = status;
      try {
        onProgress?.({ stage: status === 'queued' ? '远程排队中' : status === 'running' ? '远程处理中' : '远程任务 ' + status, percent: status === 'queued' ? 10 : 35 });
      } catch {}
    }
    if (status === 'success') return row;
    if (status === 'failed' || status === 'interrupted') {
      throw new RemoteError(row?.error || ('远程任务 ' + status), 'REMOTE_JOB_FAILED');
    }
    await new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new RemoteError('远程任务被取消', 'REMOTE_ABORTED'));
      const timer = setTimeout(resolve, 2000);
      signal?.addEventListener?.('abort', () => { clearTimeout(timer); reject(new RemoteError('远程任务被取消', 'REMOTE_ABORTED')); }, { once: true });
    });
  }
  throw new RemoteError('远程任务超时（' + Math.round(timeoutMs / 1000) + 's）', 'REMOTE_TIMEOUT');
}

export async function download(cfg, id, output, { signal } = {}) {
  let response;
  try {
    response = await fetch(base(cfg) + '/v1/jobs/' + id + '/audio', {
      headers: headers(cfg),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(300000)]) : AbortSignal.timeout(300000),
    });
  } catch (error) {
    throw new RemoteError('下载远程音频失败：' + error.message, 'REMOTE_DOWNLOAD_FAILED');
  }
  if (!response.ok) throw new RemoteError('下载远程音频失败：HTTP ' + response.status, 'REMOTE_DOWNLOAD_FAILED');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 44 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new RemoteError('远程服务返回的不是 WAV', 'REMOTE_BAD_AUDIO');
  }
  writeFileSync(output, buffer);
  return output;
}

export async function speak(cfg, { text, style, signal, onProgress } = {}) {
  if (!text || !String(text).trim()) throw new RemoteError('文字不能为空', 'REMOTE_EMPTY_TEXT');
  const payload = { voice: cfg.remote.voice, text: String(text).trim() };
  if (style || cfg.remote.style) payload.style = style || cfg.remote.style;
  try { onProgress?.({ stage: '提交远程语音任务', percent: 5 }); } catch {}
  const job = await submit(cfg, 'speech', payload, { signal });
  const row = await waitJob(cfg, job.id, { signal, timeoutMs: cfg.remote.timeoutMs, onProgress });
  return { job, row };
}

export async function convert(cfg, { file, signal, onProgress } = {}) {
  try { onProgress?.({ stage: '上传待换声音频', percent: 3 }); } catch {}
  const audioId = await upload(cfg, file, { signal });
  const job = await submit(cfg, 'conversion', { voice: cfg.remote.voice, audio_id: audioId }, { signal });
  const row = await waitJob(cfg, job.id, { signal, timeoutMs: cfg.remote.timeoutMs, onProgress });
  return { job, row };
}

export async function sing(cfg, { scoreFile, lyrics, transpose = 0, signal, onProgress } = {}) {
  try { onProgress?.({ stage: '上传曲谱', percent: 3 }); } catch {}
  const scoreId = await upload(cfg, scoreFile, { signal });
  const payload = {
    voice: cfg.remote.voice,
    score_id: scoreId,
    transpose: Number(transpose) || 0,
  };
  if (lyrics && String(lyrics).trim()) payload.lyrics = String(lyrics).trim();
  const job = await submit(cfg, 'singing', payload, { signal });
  const row = await waitJob(cfg, job.id, { signal, timeoutMs: cfg.remote.timeoutMs, onProgress });
  return { job, row };
}

export async function downloadForJob(cfg, jobId, output, { signal, onProgress } = {}) {
  try { onProgress?.({ stage: '下载远程音频', percent: 90 }); } catch {}
  await download(cfg, jobId, output, { signal });
  try { onProgress?.({ stage: '完成', percent: 100 }); } catch {}
  return output;
}
