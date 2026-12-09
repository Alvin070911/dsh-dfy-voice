// dsh-voice-studio · Web routes used by the in-app UI
//
// The UI is a client plugin. It cannot call the agent tool directly, so the
// host plugin exposes a tiny same-origin JSON API for:
//   GET  /plugins/dsh-voice-studio/meta
//   GET  /plugins/dsh-voice-studio/voices
//   GET  /plugins/dsh-voice-studio/status
//   POST /plugins/dsh-voice-studio/synthesize
//   POST /plugins/dsh-voice-studio/reveal
//   GET  /plugins/dsh-voice-studio/file?path=...
//
// All paths are local-only; the web server is localhost. The routes never
// accept arbitrary commands and never expose anything outside cfg.outDir.

import { createReadStream, createWriteStream, existsSync, mkdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { uvrModels } from './cover.js';
import { capabilities as remoteCapabilities, remoteConfigured } from './remote.js';

export const ROUTE_PREFIX = '/plugins/dsh-voice-studio';
const MAX_BODY_BYTES = 256 * 1024;
const REVEAL_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'reveal.ps1');

function revealInExplorer(file) {
  return new Promise((resolve, reject) => {
    if (!existsSync(REVEAL_SCRIPT)) {
      const child = spawn('explorer.exe', ['/select,', file], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', reject);
      child.unref?.();
      return resolve();
    }
    execFile('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy', 'Bypass',
      '-File', REVEAL_SCRIPT,
      '-Path', file,
    ], { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || stdout || error.message || '').trim();
        return reject(new Error(detail || 'Explorer 未能定位文件'));
      }
      resolve();
    });
  });
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, error, status) {
  const code = error?.code || 'VOICE_UI_ERROR';
  const message = String(error?.message || error || '未知错误').slice(0, 4000);
  const resolvedStatus = status || (code === 'INPUT_TOO_LARGE' ? 413 : String(code).startsWith('INPUT_') || String(code).startsWith('VOICE_') ? 400 : 500);
  sendJson(res, resolvedStatus, {
    ok: false,
    error: { code, message },
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { code: 'INPUT_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        const value = JSON.parse(text);
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('body 必须是 JSON 对象');
        resolve(value);
      } catch (error) {
        reject(Object.assign(new Error('请求 JSON 不合法：' + error.message), { code: 'INPUT_BAD_JSON' }));
      }
    });
    req.on('error', reject);
  });
}

function saveRawBody(req, target, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const out = createWriteStream(target);
    const fail = (error) => {
      if (settled) return;
      settled = true;
      try { req.unpipe(out); } catch {}
      out.destroy();
      reject(error);
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        fail(Object.assign(new Error('音频文件过大（上限 ' + Math.round(maxBytes / 1024 / 1024) + ' MB）'), { code: 'INPUT_TOO_LARGE' }));
        req.resume();
      }
    });
    req.on('aborted', () => fail(Object.assign(new Error('上传中断'), { code: 'INPUT_UPLOAD_ABORTED' })));
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve(size);
    });
    req.pipe(out);
  });
}

function uploadExt(name) {
  const match = /\.(wav|mp3|flac|m4a|ogg)$/i.exec(String(name || ''));
  return match ? '.' + match[1].toLowerCase() : '.wav';
}

function uploadDir(cfg) {
  const dir = path.join(path.dirname(cfg.outDir), 'uploads');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function inside(root, file) {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function resolveGeneratedFile(cfg, raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw Object.assign(new Error('缺少 file'), { code: 'INPUT_NO_FILE' });
  }
  const real = realpathSync(String(raw));
  const outRoot = realpathSync(cfg.outDir);
  if (!inside(outRoot, real)) {
    throw Object.assign(new Error('只能访问插件输出目录里的文件'), { code: 'INPUT_OUTSIDE_ROOTS' });
  }
  if (!existsSync(real) || !statSync(real).isFile()) {
    throw Object.assign(new Error('文件不存在'), { code: 'INPUT_NO_FILE' });
  }
  return real;
}

function withAdmission(route, getAdmission) {
  return {
    ...route,
    handler: (req, res) => {
      let rejection;
      try {
        rejection = getAdmission()?.(req);
      } catch {
        rejection = 503;
      }
      if (rejection !== undefined) {
        sendJson(res, rejection, { ok: false, error: { code: rejection === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN', message: '请求未被 DSH 连接允许' } });
        return;
      }
      return route.handler(req, res);
    },
  };
}

export function registerDfyRoutes(ctx, { cfg, orchestrator, attribution }) {
  // Unit tests and older hosts may provide a minimal ctx without inject().
  // The UI routes are optional; the voice_studio tool must still work there.
  if (!ctx || typeof ctx.inject !== 'function') return;
  let admission;
  // Cover jobs are asynchronous: the browser gets a job id immediately and
  // polls /cover/status, so the host web server never has to keep a multi-minute
  // request open.
  const mediaJobs = new Map();

  function sweepMediaJobs() {
    const now = Date.now();
    for (const [id, job] of mediaJobs) {
      if (job.finishedAt && now - job.finishedAt > 3600000) mediaJobs.delete(id);
    }
  }

  function jobError(error) {
    return { code: error?.code || 'JOB_FAILED', message: String(error?.message || error || '任务失败') };
  }

  function publicMediaJob(job) {
    const end = job.finishedAt || Date.now();
    const begin = job.startedAt || job.createdAt;
    const value = {
      ok: true,
      id: job.id,
      kind: job.kind,
      label: job.label,
      state: job.state,
      progress: job.progress,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      elapsed: Math.max(0, Math.round((end - begin) / 1000)),
    };
    if (job.state === 'error') value.error = job.error;
    if (job.state === 'done') value.result = job.result;
    return value;
  }

  function setProgress(job, progress) {
    if (!progress || typeof progress !== 'object') return;
    const percent = Number(progress.percent);
    job.progress = {
      stage: String(progress.stage || job.progress.stage || '进行中'),
      percent: Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : job.progress.percent,
    };
    job.updatedAt = Date.now();
  }

  async function runMediaJob(job) {
    job.state = 'running';
    job.startedAt = Date.now();
    setProgress(job, { stage: '准备引擎', percent: 1 });
    try {
      job.result = await orchestrator.dispatch(job.action, job.args, {
        onProgress: (progress) => setProgress(job, progress),
      });
      job.state = 'done';
      setProgress(job, { stage: '完成', percent: 100 });
    } catch (error) {
      job.state = 'error';
      job.error = jobError(error);
    } finally {
      job.finishedAt = Date.now();
      job.args = null;
      if (job.upload) {
        try { rmSync(job.upload, { force: true }); } catch {}
        job.upload = null;
      }
    }
  }

  function startMediaJob(action, args, label, upload) {
    sweepMediaJobs();
    const job = {
      id: randomUUID(),
      action,
      kind: action,
      label: String(label || action),
      state: 'queued',
      progress: { stage: '排队中', percent: 0 },
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      args,
      upload: upload || null,
      result: null,
      error: null,
    };
    mediaJobs.set(job.id, job);
    setImmediate(() => { void runMediaJob(job); });
    return job;
  }

  ctx.inject(['connection'], (connectionCtx) => {
    const connection = connectionCtx.connection;
    if (typeof connection?.requestRejection === 'function') {
      admission = (req) => connection.requestRejection(req);
    }
  });

  ctx.inject(['webServer'], (webCtx) => {
    const register = (route) => webCtx.webServer.register(withAdmission(route, () => admission));
    const add = (routePath, handler, label) => webCtx.effect(
      () => register({ kind: 'exact', path: routePath, handler }),
      'dsh-voice-studio: ' + label,
    );

    add(ROUTE_PREFIX + '/meta', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        sendJson(res, 200, {
          ok: true,
          outDir: cfg.outDir,
          cacheDir: cfg.cacheDir,
          maxInputMB: cfg.maxInputMB,
          defaultMode: cfg.mode,
          modes: ['rvc', 'gpt'],
          remoteEnabled: remoteConfigured(cfg),
          remoteVoice: cfg.remote.voice || '',
          remoteStyle: cfg.remote.style || '',
          formats: ['wav', 'mp3'],
          attribution,
        });
      } catch (error) {
        sendError(res, error);
      }
    }, 'meta');

    add(ROUTE_PREFIX + '/voices', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        sendJson(res, 200, await orchestrator.dispatch('voices', {}, {}));
      } catch (error) {
        sendError(res, error);
      }
    }, 'voices');

    add(ROUTE_PREFIX + '/status', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        sendJson(res, 200, await orchestrator.dispatch('status', {}, {}));
      } catch (error) {
        sendError(res, error);
      }
    }, 'status');

    add(ROUTE_PREFIX + '/uvr/models', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        sendJson(res, 200, await uvrModels(cfg));
      } catch (error) {
        sendError(res, error);
      }
    }, 'uvr-models');

    add(ROUTE_PREFIX + '/remote/capabilities', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        if (!remoteConfigured(cfg)) {
          return sendJson(res, 200, { ok: true, enabled: false, outDir: cfg.outDir, tts: [], rvc: [], singing: { available: false } });
        }
        const caps = await remoteCapabilities(cfg);
        sendJson(res, 200, { ok: true, enabled: true, outDir: cfg.outDir, ...caps });
      } catch (error) {
        sendError(res, error);
      }
    }, 'remote-capabilities');

    add(ROUTE_PREFIX + '/remote/speak', async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST only' } });
        if (!remoteConfigured(cfg)) return sendJson(res, 503, { ok: false, error: { code: 'REMOTE_DISABLED', message: '远程语音服务未启用或缺少 API Key' } });
        const body = await readBody(req);
        const label = String(body.text || '').replace(/\s+/g, ' ').trim() || '远程语音';
        const job = startMediaJob('remote_speak', {
          text: body.text,
          style: body.style || cfg.remote.style || undefined,
          format: body.format || 'wav',
        }, label, null);
        sendJson(res, 202, { ok: true, jobId: job.id, state: job.state });
      } catch (error) {
        sendError(res, error);
      }
    }, 'remote-speak');

    add(ROUTE_PREFIX + '/remote/convert', async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST only' } });
        if (!remoteConfigured(cfg)) return sendJson(res, 503, { ok: false, error: { code: 'REMOTE_DISABLED', message: '远程语音服务未启用或缺少 API Key' } });
        const body = await readBody(req);
        const label = path.basename(String(body.audioPath || '')) || '远程换声';
        const job = startMediaJob('remote_convert', {
          audioPath: body.audioPath,
          format: body.format || 'wav',
        }, label, null);
        sendJson(res, 202, { ok: true, jobId: job.id, state: job.state });
      } catch (error) {
        sendError(res, error);
      }
    }, 'remote-convert');

    add(ROUTE_PREFIX + '/remote/sing', async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST only' } });
        if (!remoteConfigured(cfg)) return sendJson(res, 503, { ok: false, error: { code: 'REMOTE_DISABLED', message: '远程语音服务未启用或缺少 API Key' } });
        const body = await readBody(req);
        const label = path.basename(String(body.scorePath || '')) || '按谱唱歌';
        const job = startMediaJob('remote_sing', {
          scorePath: body.scorePath,
          lyrics: body.lyrics,
          transpose: body.transpose,
          format: body.format || 'wav',
        }, label, null);
        sendJson(res, 202, { ok: true, jobId: job.id, state: job.state });
      } catch (error) {
        sendError(res, error);
      }
    }, 'remote-sing');

    add(ROUTE_PREFIX + '/cover', async (req, res) => {
      let upload = null;
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST only' } });
        if (typeof req.setTimeout === 'function') req.setTimeout(0);
        if (typeof res.setTimeout === 'function') res.setTimeout(0);
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const q = url.searchParams;
        const number = (key) => (q.get(key) === null || q.get(key) === '' ? undefined : Number(q.get(key)));
        const options = {
          voice: q.get('voice') || undefined,
          pitch: number('pitch'),
          format: q.get('format') || 'wav',
          uvrModel: q.get('uvrModel') || undefined,
          agg: number('agg'),
          vocalGain: number('vocalGain'),
          instrumentalGain: number('instrumentalGain'),
        };

        // Large local files can skip the browser upload entirely. The path is
        // still checked by resolveInputAudio against allowedInputRoots.
        const direct = q.get('audioPath');
        if (direct) {
          const job = startMediaJob('cover', { ...options, audioPath: direct }, path.basename(direct), null);
          sendJson(res, 202, { ok: true, jobId: job.id, state: job.state });
          return;
        }

        const maxBytes = Math.max(1, Number(cfg.maxInputMB) || 512) * 1024 * 1024;
        const encodedName = String(req.headers['x-file-name'] || 'upload.wav');
        let name = encodedName;
        try { name = decodeURIComponent(encodedName); } catch {}
        upload = path.join(uploadDir(cfg), randomUUID() + uploadExt(name));
        const size = await saveRawBody(req, upload, maxBytes);
        if (!size) return sendJson(res, 400, { ok: false, error: { code: 'INPUT_EMPTY_AUDIO', message: '没有收到音频文件' } });
        const job = startMediaJob('cover', { ...options, audioPath: upload }, name || path.basename(upload), upload);
        upload = null;
        sendJson(res, 202, { ok: true, jobId: job.id, state: job.state });
      } catch (error) {
        sendError(res, error, 500);
      } finally {
        if (upload) { try { rmSync(upload, { force: true }); } catch {} }
      }
    }, 'cover');

    add(ROUTE_PREFIX + '/cover/status', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const id = url.searchParams.get('id');
        if (!id) return sendJson(res, 400, { ok: false, error: { code: 'INPUT_NO_JOB', message: '缺少 id' } });
        const job = mediaJobs.get(id);
        if (!job) return sendJson(res, 404, { ok: false, error: { code: 'COVER_JOB_NOT_FOUND', message: '任务不存在或已过期' } });
        sendJson(res, 200, publicMediaJob(job));
      } catch (error) {
        sendError(res, error);
      }
    }, 'cover-status');

    add(ROUTE_PREFIX + '/synthesize', async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST only' } });
        const body = await readBody(req);
        const args = {
          text: body.text,
          mode: body.mode,
          voice: body.voice,
          pitch: body.pitch,
          speed: body.speed,
          format: body.format,
          language: body.language,
          force: body.force === true,
        };
        const label = String(body.text || '').replace(/\s+/g, ' ').trim() || '语音合成';
        const job = startMediaJob('synthesize', args, label, null);
        sendJson(res, 202, { ok: true, jobId: job.id, state: job.state });
      } catch (error) {
        sendError(res, error);
      }
    }, 'synthesize');

    add(ROUTE_PREFIX + '/synthesize/status', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const id = url.searchParams.get('id');
        if (!id) return sendJson(res, 400, { ok: false, error: { code: 'INPUT_NO_JOB', message: '缺少 id' } });
        const job = mediaJobs.get(id);
        if (!job) return sendJson(res, 404, { ok: false, error: { code: 'JOB_NOT_FOUND', message: '任务不存在或已过期' } });
        sendJson(res, 200, publicMediaJob(job));
      } catch (error) {
        sendError(res, error);
      }
    }, 'synthesize-status');

    add(ROUTE_PREFIX + '/jobs', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        sweepMediaJobs();
        const jobs = [...mediaJobs.values()]
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(publicMediaJob);
        sendJson(res, 200, { ok: true, jobs });
      } catch (error) {
        sendError(res, error);
      }
    }, 'jobs');

    add(ROUTE_PREFIX + '/reveal', async (req, res) => {
      try {
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST only' } });
        const body = await readBody(req);
        const file = resolveGeneratedFile(cfg, body.file);
        await revealInExplorer(file);
        sendJson(res, 200, { ok: true, file, method: 'shell-select' });
      } catch (error) {
        sendError(res, error, 400);
      }
    }, 'reveal');

    add(ROUTE_PREFIX + '/file', async (req, res) => {
      try {
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const raw = url.searchParams.get('path');
        const file = resolveGeneratedFile(cfg, raw ? decodeURIComponent(raw) : '');
        const stat = statSync(file);
        const type = file.toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : file.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'application/octet-stream';
        res.writeHead(200, {
          'content-type': type,
          'content-length': stat.size,
          'cache-control': 'no-store',
          'accept-ranges': 'none',
        });
        const stream = createReadStream(file);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      } catch (error) {
        sendError(res, error, 404);
      }
    }, 'file');
  });
}
