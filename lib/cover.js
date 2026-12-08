// dsh-voice-studio · cover pipeline (UVR5 separation + RVC + mix)
//
// YuVoice Studio exposes UVR5 through:
//   GET  /api/v1/uvr/models
//   POST /api/v1/uvr/jobs       (multipart, returns job)
//   GET  /api/v1/jobs/{id}      (progress / outputs)
//   GET  /api/v1/jobs/{id}/audio?index=N
//
// We keep this module free of orchestrator state so it is easy to test:
// separation -> converted vocals -> mix is orchestrated in orchestrator.js.

import { openAsBlob, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { runFfmpeg } from './audio.js';
import { studioBase } from './rvc.js';

export class CoverError extends Error {
  constructor(message, code = 'COVER_FAILED') {
    super(message);
    this.name = 'CoverError';
    this.code = code;
  }
}

async function bodyError(response) {
  const text = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(text);
    return parsed?.detail || parsed?.message || parsed?.error || text.slice(0, 500);
  } catch {
    return text.slice(0, 500);
  }
}

function withSignal(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function uvrModels(cfg, { timeoutMs = 10000, signal } = {}) {
  const response = await fetch(studioBase(cfg) + '/api/v1/uvr/models', { signal: withSignal(signal, timeoutMs) });
  if (!response.ok) throw new CoverError('读取 UVR 模型失败：HTTP ' + response.status + ' ' + await bodyError(response), 'UVR_MODELS_FAILED');
  const body = await response.json();
  return { models: Array.isArray(body?.models) ? body.models : [], default: body?.default || null };
}

async function fileBlob(file) {
  if (typeof openAsBlob === 'function') return openAsBlob(file);
  return new Blob([readFileSync(file)]);
}

export async function submitUvrJob(cfg, {
  file,
  model = 'HP2_all_vocals',
  agg = 10,
  outputFormat = 'wav',
  timeoutMs = 900000,
  signal,
} = {}) {
  if (!file) throw new CoverError('缺少输入音频', 'UVR_NO_INPUT');
  if (!statSync(file).isFile()) throw new CoverError('不是普通文件：' + file, 'UVR_BAD_INPUT');
  const form = new FormData();
  form.append('file', await fileBlob(file), path.basename(file));
  form.append('model', String(model));
  form.append('agg', String(agg));
  form.append('output_format', String(outputFormat));

  let response;
  try {
    response = await fetch(studioBase(cfg) + '/api/v1/uvr/jobs', {
      method: 'POST',
      body: form,
      signal: withSignal(signal, timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new CoverError('提交 UVR 任务超时', 'UVR_SUBMIT_TIMEOUT');
    if (error?.name === 'AbortError') throw new CoverError('UVR 任务被取消', 'UVR_ABORTED');
    throw new CoverError('连不上 YuVoice Studio：' + error.message, 'UVR_UNREACHABLE');
  }
  if (!response.ok) throw new CoverError('提交 UVR 任务失败：HTTP ' + response.status + ' ' + await bodyError(response), 'UVR_SUBMIT_FAILED');
  const body = await response.json();
  const job = body?.job || body;
  if (!job?.id) throw new CoverError('UVR 没有返回任务 id', 'UVR_NO_JOB');
  return job;
}

export async function getUvrJob(cfg, id, { timeoutMs = 15000, signal } = {}) {
  const response = await fetch(studioBase(cfg) + '/api/v1/jobs/' + encodeURIComponent(id), {
    signal: withSignal(signal, timeoutMs),
  });
  if (!response.ok) throw new CoverError('读取 UVR 任务失败：HTTP ' + response.status + ' ' + await bodyError(response), 'UVR_JOB_FAILED');
  const body = await response.json();
  return body?.job || body;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CoverError('UVR 任务被取消', 'UVR_ABORTED'));
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CoverError('UVR 任务被取消', 'UVR_ABORTED'));
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

export async function waitUvrJob(cfg, id, {
  timeoutMs = 1800000,
  pollMs = 1500,
  signal,
  onProgress,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await getUvrJob(cfg, id, { signal });
    if (onProgress) {
      try { onProgress(job); } catch {}
    }
    if (job.state === 'succeeded') return job;
    if (job.state === 'failed' || job.state === 'canceled') {
      throw new CoverError('UVR 分离失败：' + (job.error || job.state), 'UVR_SEPARATION_FAILED');
    }
    await sleep(pollMs, signal);
  }
  throw new CoverError('UVR 分离超时（' + Math.round(timeoutMs / 1000) + 's）', 'UVR_TIMEOUT');
}

export async function downloadUvrOutput(cfg, id, index, { timeoutMs = 600000, signal } = {}) {
  const url = studioBase(cfg) + '/api/v1/jobs/' + encodeURIComponent(id) + '/audio?index=' + encodeURIComponent(String(index));
  let response;
  try {
    response = await fetch(url, { signal: withSignal(signal, timeoutMs) });
  } catch (error) {
    throw new CoverError('下载 UVR 输出失败：' + error.message, 'UVR_DOWNLOAD_FAILED');
  }
  if (!response.ok) throw new CoverError('下载 UVR 输出失败：HTTP ' + response.status + ' ' + await bodyError(response), 'UVR_DOWNLOAD_FAILED');
  const type = response.headers.get('content-type') || '';
  if (!type.startsWith('audio/')) throw new CoverError('UVR 返回的不是音频：' + type, 'UVR_BAD_OUTPUT');
  return Buffer.from(await response.arrayBuffer());
}

export async function mixCover(cfg, {
  vocals,
  instrumental,
  output,
  vocalGain = 1,
  instrumentalGain = 0.8,
  sampleRate = 44100,
  signal,
} = {}) {
  if (!vocals || !instrumental || !output) throw new CoverError('mixCover 缺少输入或输出', 'MIX_ARGS');
  // Old bundled ffmpeg has no amix normalize option. Use weighted amix and
  // compensate its 1/n gain with volume=2, then limit peaks.
  const filter = [
    '[0:a]aresample=' + sampleRate + ',volume=' + Number(vocalGain) + '[v]',
    '[1:a]aresample=' + sampleRate + ',volume=' + Number(instrumentalGain) + '[i]',
    '[v][i]amix=inputs=2:duration=longest:dropout_transition=0:weights=1 1,volume=2,alimiter=limit=0.95[out]',
  ].join(';');
  await runFfmpeg(cfg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', vocals,
    '-i', instrumental,
    '-filter_complex', filter,
    '-map', '[out]',
    '-ar', String(sampleRate),
    '-ac', '2',
    '-c:a', 'pcm_s16le',
    output,
  ], { signal, timeoutMs: 1800000 });
  return output;
}
