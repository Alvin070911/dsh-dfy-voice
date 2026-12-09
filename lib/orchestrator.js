// dsh-voice-studio · 单并发编排
//
// 同一时间只跑一个合成任务：两个后端一起常驻会把这台 16 GB 的机器压死
// （Phase 0 实测：RVC 1.2 GB + GPT 4.3 GB，系统只剩约 1.2 GB）。

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  concatWavs,
  createJobDir,
  measureVolume,
  moveFile,
  runFfmpeg,
  normalizeSegment,
  probeAudio,
  removeJobDir,
  resolveInputAudio,
  toMp3,
  trimAndNormalize,
} from './audio.js';
import { Cache, cacheKey, fileStamp, sha256File } from './cache.js';
import { edgeOutputName, synthesizeEdge } from './edge.js';
import { GptError, gptTts, setGptWeights, setSovitsWeights } from './gpt.js';
import { CoverError, downloadUvrOutput, mixCover, submitUvrJob, waitUvrJob } from './cover.js';
import { RvcError, convertFile, refreshModels, rvcModels } from './rvc.js';
import { RemoteError, convert as remoteConvert, download as remoteDownload, remoteConfigured, sing as remoteSing, speak as remoteSpeak } from './remote.js';
import { previewText, splitText, validateText } from './text.js';
import { edgeVoiceFallbacks, edgeVoiceFor, normalizeLanguage } from './language.js';
import { ensureRegistry, findIndexFile, listVoices, readRegistry, resolveVoice, resolveVoicePath, writeRegistry } from './voices.js';

export const ATTRIBUTION = 'AI 合成；声音模型许可见模型卡';

const VOICE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export class NotImplementedError extends Error {
  constructor(message, code = 'PHASE_PENDING') {
    super(message);
    this.name = 'NotImplementedError';
    this.code = code;
  }
}

/** 串行队列：后到的请求排队，不做并发。 */
export class SerialQueue {
  constructor() {
    this.tail = Promise.resolve();
    this.running = 0;
    this.queued = 0;
    this.label = null;
  }

  stats() {
    return { running: this.running, queued: this.queued, label: this.label };
  }

  enqueue(fn, { signal, label = 'task' } = {}) {
    if (signal?.aborted) return Promise.reject(new Error('任务已取消'));
    this.queued += 1;
    const run = async () => {
      this.queued -= 1;
      if (signal?.aborted) throw new Error('任务在排队期间被取消');
      this.running += 1;
      this.label = label;
      try {
        return await fn();
      } finally {
        this.running -= 1;
        if (this.running === 0) this.label = null;
      }
    };
    const result = this.tail.then(run, run);
    this.tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
}

// ---------------------------------------------------------------------------
// 参数解析
// ---------------------------------------------------------------------------

function numberArg(value, min, max, label, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${label} 必须是数字，实际是 ${String(value)}`);
  if (n < min || n > max) throw new Error(`${label} 必须在 ${min}..${max} 之间，实际是 ${n}`);
  return n;
}

function intArg(value, min, max, label, fallback) {
  const n = numberArg(value, min, max, label, fallback);
  return Math.round(n);
}

function formatArg(value) {
  if (value === undefined || value === null || value === '') return 'wav';
  const text = String(value).toLowerCase();
  if (!['wav', 'mp3'].includes(text)) throw new Error(`format 只能是 wav 或 mp3，实际是 ${value}`);
  return text;
}

function voiceIdArg(value) {
  const id = String(value ?? '').trim();
  if (!VOICE_ID_PATTERN.test(id)) {
    throw new Error(`音色 id 只能用字母、数字、下划线、短横线（1–64 字符），实际是「${id}」`);
  }
  return id;
}

function timestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

const round = (value, digits = 2) => (value === null || value === undefined ? null : Number(Number(value).toFixed(digits)));

function reportProgress(exec, stage, percent) {
  try { exec?.onProgress?.({ stage, percent }); } catch { /* progress is best-effort */ }
}

/**
 * synthesize 的缓存键。
 * 5.1：Edge 的干声配置（voice / rate）也要进键——改了 Edge 音色，同一段文字
 * 的干声就不同了，不能命中旧缓存。
 */
export function buildSynthesizeCacheKey({ cfg, voiceId, params, modelFile, indexFile, text, pitch, speed, format, language = 'zh' }) {
  return cacheKey({
    mode: 'rvc',
    voice: voiceId,
    text,
    pitch,
    speed,
    format,
    language,
    edge: { voice: edgeVoiceFor(language, cfg), rate: cfg.edge.rate },
    params,
    modelMtime: fileStamp(modelFile),
    indexMtime: indexFile ? fileStamp(indexFile) : null,
    refAudioMtime: null,
    refText: null,
  });
}

/** 长文本粗估（热态，本机 CPU）：RVC ≈ 8 + 0.45×字数；GPT 固定开销更高 ≈ 20 + 0.5×字数。 */
export function estimateSynthesizeSeconds(chars, mode = 'rvc') {
  return mode === 'gpt' ? Math.round(20 + chars * 0.5) : Math.round(8 + chars * 0.45);
}

/**
 * 2.3：profile 的"已加载"指纹 = id + 两个权重的 size/mtime。
 * 同一个 id 换了权重（register force 或直接替换磁盘文件）也要重新 /set_*，
 * 只换参考音频不需要重载。
 */
export function profileLoadKey({ id, gptWeights, sovitsWeights }) {
  const stamp = (file) => {
    const value = fileStamp(file);
    return value ? `${value.size}:${value.mtimeMs}` : 'missing';
  };
  return `${id}|${stamp(gptWeights)}|${stamp(sovitsWeights)}`;
}

/**
 * 3.2：per-voice 参数合并规则 —— 传了用传的，没传保留旧值，再退全局默认。
 * 每次注册都把用户调好的参数冲掉是 bug，所以单独抽出来测。
 */
export function mergeRvcVoiceParams({ args = {}, existing = null, cfg }) {
  const pick = (raw, stored, fallback, coerce) => {
    if (raw !== undefined && raw !== null && raw !== '') return coerce(raw);
    if (stored !== undefined && stored !== null) return stored;
    return fallback;
  };
  const stored = existing?.rvc ?? {};
  const pitch = pick(args.pitch, stored.pitch, cfg.rvc.pitch, (v) => intArg(v, -24, 24, 'pitch', cfg.rvc.pitch));
  const indexRate = pick(args.indexRate, stored.indexRate, cfg.rvc.indexRate, (v) => numberArg(v, 0, 1, 'indexRate', cfg.rvc.indexRate));
  const protect = pick(args.protect, stored.protect, cfg.rvc.protect, (v) => numberArg(v, 0, 0.5, 'protect', cfg.rvc.protect));
  const rmsMixRate = pick(args.rmsMixRate, stored.rmsMixRate, cfg.rvc.rmsMixRate, (v) => numberArg(v, 0, 1, 'rmsMixRate', cfg.rvc.rmsMixRate));
  const f0Method = pick(args.f0Method, stored.f0Method, cfg.rvc.f0Method, (v) => String(v).trim());
  if (!f0Method) throw new RvcError('f0Method 不能为空', 'REGISTER_BAD_PARAM');
  return { pitch, indexRate, protect, rmsMixRate, f0Method };
}

// ---------------------------------------------------------------------------

/** Studio 是否在跑；跑着就用它真实的模型列表，没跑就静态扫权重目录。 */
async function studioModelsFor(cfg, manager) {
  const state = manager?.engines?.rvc;
  const ready = state && state.state === 'ready';
  if (!ready) return { models: null, source: 'weights-dir' };
  try {
    const models = await rvcModels(cfg, { timeoutMs: 5000 });
    return { models, source: 'studio-live' };
  } catch {
    return { models: null, source: 'weights-dir' };
  }
}

export function createOrchestrator({ cfg, manager, queue = new SerialQueue() }) {
  const cache = new Cache(cfg.cacheDir);

  async function voicesAction() {
    const { models: live, source } = await studioModelsFor(cfg, manager);
    // 只有 Studio 真的在跑时才把它的模型列表当成事实来源；
    // 否则交给 listVoices 静态扫权重目录（source 标成 weights-dir，不谎称来自 Studio）。
    const studioModels = source === 'studio-live' ? live : null;
    const { registry } = ensureRegistry(cfg);
    const listing = listVoices(cfg, { studioModels, registry });
    return {
      ...listing,
      studioSource: source,
      studioRunning: manager?.engines?.rvc?.state === 'ready',
    };
  }

  async function statusAction() {
    const base = await manager.describe({ deep: true });
    const listing = await voicesAction().catch((error) => ({ ok: false, error: String(error?.message || error) }));
    return {
      ...base,
      queue: queue.stats(),
      mode: cfg.mode,
      voices: {
        defaults: listing.defaults ?? null,
        count: listing.voices?.length ?? 0,
        available: (listing.voices ?? []).filter((voice) => voice.available).map((voice) => voice.id),
        warnings: listing.warnings ?? [],
      },
      config: {
        rvc: { root: cfg.rvc.studioRoot, host: cfg.rvc.host, port: cfg.rvc.port, idleMinutes: cfg.rvc.idleMinutes },
        gpt: { root: cfg.gpt.root, host: cfg.gpt.host, port: cfg.gpt.port, idleMinutes: cfg.gpt.idleMinutes },
        text: cfg.text,
        singleActiveEngine: true,
        cacheDir: cfg.cacheDir,
        outDir: cfg.outDir,
      },
      attribution: ATTRIBUTION,
    };
  }

  // --- synthesize / rvc ----------------------------------------------------

  function rvcVoiceContext(args) {
    const registry = ensureRegistry(cfg).registry;
    const resolved = resolveVoice(cfg, { mode: 'rvc', voice: args.voice, registry });
    const entry = resolved.entry;
    const voiceCfg = entry.rvc || {};
    const modelId = String(voiceCfg.model || resolved.id);
    const indexFile = findIndexFile(cfg, modelId);
    return {
      registry,
      resolved,
      entry,
      voiceName: entry.name || resolved.id,
      voiceCfg,
      modelId,
      indexFile,
      hasIndex: Boolean(indexFile),
      params: {
        model: modelId,
        f0Method: voiceCfg.f0Method || cfg.rvc.f0Method,
        // 没索引就把 index_rate 归零，别让 Studio 报 0.75 却没有索引可用
        indexRate: indexFile ? (voiceCfg.indexRate ?? cfg.rvc.indexRate) : 0,
        protect: voiceCfg.protect ?? cfg.rvc.protect,
        rmsMixRate: voiceCfg.rmsMixRate ?? cfg.rvc.rmsMixRate,
        sid: voiceCfg.sid ?? cfg.rvc.sid,
      },
    };
  }

  async function synthesizeRvc(args, exec) {
    const { text, chars } = validateText(args.text, cfg.maxTextChars);
    const context = rvcVoiceContext(args);
    const pitch = intArg(args.pitch ?? context.voiceCfg.pitch ?? cfg.rvc.pitch, -24, 24, 'pitch', cfg.rvc.pitch);
    const speed = numberArg(args.speed, 0.5, 2, 'speed', 1);
    const format = formatArg(args.format);
    const language = normalizeLanguage(args.language);
    const force = Boolean(args.force);
    const chunks = splitText(text, cfg.text);

    const weightsFile = path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', `${context.modelId}.pth`);
    const key = buildSynthesizeCacheKey({
      cfg,
      voiceId: context.resolved.id,
      params: context.params,
      modelFile: weightsFile,
      indexFile: context.indexFile,
      text,
      pitch,
      speed,
      format,
      language,
    });
    // 5.8：长文本先给个预期，别硬拦
    const longText = chars > 200;
    const estimatedSeconds = estimateSynthesizeSeconds(chars);
    const longTextWarning = longText
      ? `长文本：${chars} 字，热态预计约 ${Math.max(1, Math.round(estimatedSeconds / 60))} 分钟（本机 CPU），别以为卡死了`
      : null;

    const label = `synthesize:rvc:${previewText(text, 12)}`;
    // 2.3：长任务跑起来就 beginBusy，busy>0 期间空闲回收必须让路
    manager.beginBusy('rvc');
    try {
      return await queue.enqueue(async () => {
      const startedAt = Date.now();
      if (!force) {
        const hit = cache.lookup(key);
        if (hit) {
          reportProgress(exec, '缓存命中', 100);
          manager.touch('rvc');
          return {
            ok: true,
            mode: 'rvc',
            engine: 'rvc',
            voice: context.resolved.id,
            voiceName: context.voiceName,
            file: hit.file,
            mp3: hit.meta.mp3 && existsSync(hit.meta.mp3) ? hit.meta.mp3 : null,
            duration: hit.meta.duration ?? null,
            sampleRate: hit.meta.sampleRate ?? null,
            elapsed: round((Date.now() - startedAt) / 1000, 2),
            elapsedSynthesis: null,
            device: hit.meta.device ?? manager.engines.rvc.device ?? null,
            cached: true,
            chunks: hit.meta.chunks ?? chunks.length,
            chars,
            longText,
            estimatedSeconds,
            coldStart: false,
            warnings: [],
            attribution: ATTRIBUTION,
            text: previewText(text, 24),
          };
        }
      }

      const wasReady = manager.engines.rvc.state === 'ready';
      reportProgress(exec, '准备 RVC 引擎', 1);
      const state = await manager.ensure('rvc', { signal: exec.signal });
      const warnings = [];
      const job = createJobDir(cfg, 'rvc');
      try {
        const segments = [];
        const segmentDurations = [];
        const totalChunks = chunks.length;
        for (let index = 0; index < chunks.length; index += 1) {
          exec.signal?.throwIfAborted();
          const dry = edgeOutputName(job, index);
          reportProgress(exec, `第 ${index + 1}/${totalChunks} 段 · Edge 干声`, Math.round((index / totalChunks) * 90) + 1);
          await synthesizeEdge(cfg, { text: chunks[index], outFile: dry, voice: edgeVoiceFor(language, cfg), fallbackVoices: edgeVoiceFallbacks(language, cfg), speed, signal: exec.signal });
          reportProgress(exec, `第 ${index + 1}/${totalChunks} 段 · RVC 换声`, Math.round(((index + 0.45) / totalChunks) * 90) + 1);
          const converted = await convertFile(cfg, {
            file: dry,
            model: context.params.model,
            f0Method: context.params.f0Method,
            indexRate: context.params.indexRate,
            protect: context.params.protect,
            rmsMixRate: context.params.rmsMixRate,
            f0UpKey: pitch,
            sid: context.params.sid,
            outputFormat: 'wav',
            signal: exec.signal,
          });
          const raw = path.join(job, `raw-${index}.wav`);
          writeFileSync(raw, converted.buffer);
          const normalized = path.join(job, `seg-${index}.wav`);
          await normalizeSegment(cfg, raw, normalized, { sampleRate: 40000, fadeMs: 30, signal: exec.signal });
          segmentDurations.push(round((await probeAudio(cfg, normalized, { signal: exec.signal })).duration, 2));
          segments.push(normalized);
          manager.touch('rvc');
          if (converted.warnings?.length) warnings.push(...converted.warnings);
        }

        reportProgress(exec, '拼接音频', 95);
        const joined = path.join(job, 'joined.wav');
        await concatWavs(cfg, segments, joined, { signal: exec.signal });
        const info = await probeAudio(cfg, joined, { signal: exec.signal });
        const volume = await measureVolume(cfg, joined, { signal: exec.signal });

        const outPath = path.join(cfg.outDir, `${timestamp()}-rvc-${context.resolved.id}-${key.slice(0, 6)}.wav`);
        moveFile(joined, outPath);
        let mp3Path = null;
        if (format === 'mp3') {
          mp3Path = outPath.replace(/\.wav$/i, '.mp3');
          await toMp3(cfg, outPath, mp3Path, { signal: exec.signal });
        }
        if (volume.meanDb !== null && volume.meanDb < -40) {
          warnings.push(`输出响度偏低（mean ${volume.meanDb} dB），可能接近静音`);
        }
        if (longTextWarning) warnings.push(longTextWarning);

        cache.store(key, outPath, {
          mode: 'rvc',
          voice: context.resolved.id,
          mp3: mp3Path,
          duration: info.duration,
          sampleRate: info.sampleRate,
          device: state.device ?? null,
          chunks: chunks.length,
          meanDb: volume.meanDb,
          params: context.params,
        }, { keepSource: true });

        reportProgress(exec, '完成', 100);
        const elapsed = round((Date.now() - startedAt) / 1000, 1);
        manager.log('rvc', `synthesize voice=${context.resolved.id} chars=${chars} chunks=${chunks.length} dur=${info.duration}s elapsed=${elapsed}s`);
        return {
          ok: true,
          mode: 'rvc',
          engine: 'rvc',
          voice: context.resolved.id,
          voiceName: context.voiceName,
          file: outPath,
          mp3: mp3Path,
          duration: info.duration,
          sampleRate: info.sampleRate,
          elapsed,
          device: state.device ?? null,
          cached: false,
          chunks: chunks.length,
          chars,
          longText,
          estimatedSeconds,
          segmentDurations,
          meanDb: volume.meanDb,
          coldStart: !wasReady,
          warnings,
          attribution: ATTRIBUTION,
          text: previewText(text, 24),
        };
      } finally {
        removeJobDir(job);
      }
      }, { signal: exec.signal, label });
    } finally {
      manager.endBusy('rvc');
    }
  }

  // --- synthesize / gpt ----------------------------------------------------

  const V5_BASE_DIR = () => path.join(cfg.gpt.root, 'GPT_SoVITS', 'pretrained_models', 'gsv-v5-pretrained');
  const V5_VERSIONS = ['v5turbo', 'v5dev'];
  const GPT_VERSIONS = [...V5_VERSIONS, 'v2ProPlus'];

  function gptBaseFiles(version) {
    return {
      s2: path.join(V5_BASE_DIR(), `s2G${version}.pth`),
      vocoder: path.join(V5_BASE_DIR(), 'vocoder.pth'),
    };
  }

  /** 解析 GPT 音色：profile 路径、参考文本、缺文件。 */
  function gptVoiceContext(args) {
    const registry = ensureRegistry(cfg).registry;
    const resolved = resolveVoice(cfg, { mode: 'gpt', voice: args.voice, registry });
    const gpt = resolved.entry.gpt || {};
    const version = String(gpt.version || '');
    if (!GPT_VERSIONS.includes(version)) {
      throw new GptError(
        `音色 ${resolved.id} 的版本是 ${version || '空'}；只支持 ${GPT_VERSIONS.join(' / ')}。`,
        'GPT_VERSION_UNSUPPORTED',
      );
    }
    const paths = {
      gptWeights: resolveVoicePath(cfg, gpt.gptWeights),
      sovitsWeights: resolveVoicePath(cfg, gpt.sovitsWeights),
      refAudio: args.refAudio ? path.resolve(String(args.refAudio)) : resolveVoicePath(cfg, gpt.refAudio),
      refText: resolveVoicePath(cfg, gpt.refText),
    };
    // 参考文本：命令行传的是"文本本身"；profile 里存的是 .txt 路径
    let promptText = '';
    if (args.refText !== undefined && String(args.refText).trim()) {
      promptText = String(args.refText).trim();
    } else if (paths.refText && existsSync(paths.refText)) {
      promptText = readFileSync(paths.refText, 'utf8').trim();
    }
    const missing = Object.entries({ gptWeights: paths.gptWeights, sovitsWeights: paths.sovitsWeights, refAudio: paths.refAudio })
      .filter(([, file]) => !file || !existsSync(file))
      .map(([key]) => key);
    const base = V5_VERSIONS.includes(version) ? gptBaseFiles(version) : {};
    const missingBase = Object.values(base).filter((file) => !existsSync(file)).map((file) => path.basename(file));
    return { registry, resolved, entry: resolved.entry, gpt, version, paths, promptText, missing, missingBase, base };
  }

  /** 切换 profile：id + 权重指纹都没变才跳过（CPU 重载 1–3 分钟）。 */
  async function ensureGptProfile(state, context, { signal } = {}) {
    const target = context.resolved.id;
    const key = profileLoadKey({
      id: target,
      gptWeights: context.paths.gptWeights,
      sovitsWeights: context.paths.sovitsWeights,
    });
    // 不同 profile 可能共用同一组底模（只换参考音频）：权重指纹相同就不重载。
    const weightsKey = profileLoadKey({
      id: '',
      gptWeights: context.paths.gptWeights,
      sovitsWeights: context.paths.sovitsWeights,
    });
    if (state.loadedKey === key || state.loadedWeightsKey === weightsKey) {
      const switched = Boolean(state.loadedProfile && state.loadedProfile !== target);
      state.loadedProfile = target;
      state.loadedKey = key;
      state.loadedWeightsKey = weightsKey;
      return { reloaded: false, elapsed: 0, switched, key };
    }
    const previousId = state.loadedProfile;
    const started = Date.now();
    await setGptWeights(cfg, context.paths.gptWeights, { signal });
    await setSovitsWeights(cfg, context.paths.sovitsWeights, { signal });
    state.loadedProfile = target;
    state.loadedKey = key;
    state.loadedWeightsKey = weightsKey;
    return {
      reloaded: true,
      elapsed: round((Date.now() - started) / 1000, 1),
      // 进程刚起来时不知道服务端加载的是谁，这一步算"确认加载"，不算"切换"
      switched: Boolean(previousId && previousId !== target),
      key,
    };
  }

  async function synthesizeGpt(args, exec) {
    const { text, chars } = validateText(args.text, cfg.maxTextChars);
    const context = gptVoiceContext(args);
    if (context.missing.length) {
      throw new GptError(
        `音色 ${context.resolved.id} 缺少文件：${context.missing.join('、')}（${context.paths[context.missing[0]] || '路径为空'}）`,
        'GPT_MISSING_FILES',
      );
    }
    if (context.missingBase.length) {
      throw new GptError(
        `缺少 V5 底座：${context.missingBase.join('、')}，放在 ${V5_BASE_DIR()}`,
        'GPT_MISSING_BASE',
      );
    }
    if (!context.promptText) {
      throw new GptError(
        `音色 ${context.resolved.id} 没有可用的参考文本：ref.txt 为空或不存在。`
        + 'prompt_text 不能传空字符串，否则合成会退化。',
        'GPT_NO_REF_TEXT',
      );
    }

    const speed = numberArg(args.speed, 0.5, 2, 'speed', 1);
    const format = formatArg(args.format);
    const language = normalizeLanguage(args.language);
    const promptLang = normalizeLanguage(context.gpt?.promptLang || 'zh', 'zh');
    const force = Boolean(args.force);
    const chunks = splitText(text, cfg.text);
    const longText = chars > 200;
    const estimatedSeconds = estimateSynthesizeSeconds(chars, 'gpt');
    const longTextWarning = longText
      ? `长文本：${chars} 字，热态预计约 ${Math.max(1, Math.round(estimatedSeconds / 60))} 分钟（本机 CPU），别以为卡死了`
      : null;

    const key = cacheKey({
      mode: 'gpt',
      voice: context.resolved.id,
      text,
      speed,
      format,
      language,
      promptLang,
      version: context.version,
      gptWeightsMtime: fileStamp(context.paths.gptWeights),
      sovitsWeightsMtime: fileStamp(context.paths.sovitsWeights),
      refAudioMtime: fileStamp(context.paths.refAudio),
      refText: context.promptText,
    });

    const label = `synthesize:gpt:${previewText(text, 12)}`;
    manager.beginBusy('gpt');
    try {
      return await queue.enqueue(async () => {
      const startedAt = Date.now();
      if (!force) {
        const hit = cache.lookup(key);
        if (hit) {
          manager.touch('gpt');
          return {
            ok: true,
            mode: 'gpt',
            engine: 'gpt',
            voice: context.resolved.id,
            voiceName: context.entry.name || context.resolved.id,
            file: hit.file,
            mp3: hit.meta.mp3 && existsSync(hit.meta.mp3) ? hit.meta.mp3 : null,
            duration: hit.meta.duration ?? null,
            sampleRate: hit.meta.sampleRate ?? null,
            elapsed: round((Date.now() - startedAt) / 1000, 2),
            device: 'cpu',
            cached: true,
            chunks: hit.meta.chunks ?? chunks.length,
            chars,
            longText,
            estimatedSeconds,
            coldStart: false,
            reloaded: false,
            warnings: [],
            attribution: ATTRIBUTION,
            text: previewText(text, 24),
          };
        }
      }

      reportProgress(exec, '准备 GPT 引擎', 1);
      const state = await manager.ensure('gpt', { signal: exec.signal });
      const coldStart = !state.verified;
      const warnings = [];
      const switched = await ensureGptProfile(state, context, { signal: exec.signal });
      if (switched.switched) {
        warnings.push(`切换 profile 到 ${context.resolved.id}：已重新加载权重（${switched.elapsed}s），CPU 上首次加载可能要 1–3 分钟`);
      }
      if (coldStart) warnings.push('GPT 首次合成较慢（CPU 上通常 40 秒以上），之后会快很多');
      if (longTextWarning) warnings.push(longTextWarning);

      const job = createJobDir(cfg, 'gpt');
      try {
        const segments = [];
        const segmentDurations = [];
        let method = null;
        const totalChunks = chunks.length;
        for (let index = 0; index < chunks.length; index += 1) {
          exec.signal?.throwIfAborted();
          reportProgress(exec, `第 ${index + 1}/${totalChunks} 段 · GPT 合成`, Math.round((index / totalChunks) * 90) + 1);
          const result = await gptTts(cfg, {
            text: chunks[index],
            refAudioPath: context.paths.refAudio,
            promptText: context.promptText,
            textLang: language,
            promptLang,
            speedFactor: speed,
            signal: exec.signal,
          });
          method = result.method;
          if (index === 0) {
            // 第一段成功 = /tts 真的能出声，这时才把 port-only 升级成 ready
            manager.markVerified('gpt', { profile: context.resolved.id, profileKey: switched.key });
          }
          const raw = path.join(job, `raw-${index}.wav`);
          writeFileSync(raw, result.buffer);
          const normalized = path.join(job, `seg-${index}.wav`);
          await normalizeSegment(cfg, raw, normalized, { sampleRate: 48000, fadeMs: 30, signal: exec.signal });
          segmentDurations.push(round((await probeAudio(cfg, normalized, { signal: exec.signal })).duration, 2));
          segments.push(normalized);
          manager.touch('gpt');
          reportProgress(exec, `第 ${index + 1}/${totalChunks} 段 · GPT 合成`, Math.round(((index + 1) / totalChunks) * 90) + 1);
        }

        reportProgress(exec, '拼接音频', 95);
        const joined = path.join(job, 'joined.wav');
        await concatWavs(cfg, segments, joined, { signal: exec.signal, sampleRate: 48000 });
        const info = await probeAudio(cfg, joined, { signal: exec.signal });
        const volume = await measureVolume(cfg, joined, { signal: exec.signal });

        const outPath = path.join(cfg.outDir, `${timestamp()}-gpt-${context.resolved.id}-${key.slice(0, 6)}.wav`);
        moveFile(joined, outPath);
        let mp3Path = null;
        if (format === 'mp3') {
          mp3Path = outPath.replace(/\.wav$/i, '.mp3');
          await toMp3(cfg, outPath, mp3Path, { signal: exec.signal });
        }
        if (volume.meanDb !== null && volume.meanDb < -40) {
          warnings.push(`输出响度偏低（mean ${volume.meanDb} dB），可能接近静音`);
        }

        cache.store(key, outPath, {
          mode: 'gpt',
          voice: context.resolved.id,
          mp3: mp3Path,
          duration: info.duration,
          sampleRate: info.sampleRate,
          device: 'cpu',
          chunks: chunks.length,
          meanDb: volume.meanDb,
          version: context.version,
        }, { keepSource: true });

        reportProgress(exec, '完成', 100);
        const elapsed = round((Date.now() - startedAt) / 1000, 1);
        manager.log('gpt', `synthesize voice=${context.resolved.id} chars=${chars} chunks=${chunks.length} dur=${info.duration}s elapsed=${elapsed}s method=${method}`);
        return {
          ok: true,
          mode: 'gpt',
          engine: 'gpt',
          voice: context.resolved.id,
          voiceName: context.entry.name || context.resolved.id,
          file: outPath,
          mp3: mp3Path,
          duration: info.duration,
          sampleRate: info.sampleRate,
          elapsed,
          device: 'cpu',
          cached: false,
          chunks: chunks.length,
          chars,
          longText,
          estimatedSeconds,
          segmentDurations,
          meanDb: volume.meanDb,
          coldStart,
          reloaded: switched.reloaded,
          method,
          warnings,
          attribution: ATTRIBUTION,
          text: previewText(text, 24),
        };
      } finally {
        removeJobDir(job);
      }
      }, { signal: exec.signal, label });
    } finally {
      manager.endBusy('gpt');
    }
  }


  // --- convert -------------------------------------------------------------

  async function convertAction(args, exec) {
    const input = resolveInputAudio(cfg, args.audioPath);
    const context = rvcVoiceContext(args);
    const pitch = intArg(args.pitch ?? context.voiceCfg.pitch ?? cfg.rvc.pitch, -24, 24, 'pitch', cfg.rvc.pitch);
    const format = formatArg(args.format);
    const force = Boolean(args.force);

    const weightsFile = path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', `${context.modelId}.pth`);
    const key = cacheKey({
      mode: 'convert',
      voice: context.resolved.id,
      params: { ...context.params, f0UpKey: pitch },
      format,
      // 5.2：用内容哈希，避免"同大小同 mtime 覆盖"导致误命中
      inputHash: sha256File(input.file),
      modelMtime: fileStamp(weightsFile),
      indexMtime: context.indexFile ? fileStamp(context.indexFile) : null,
    });

    const label = `convert:${path.basename(input.file)}`;
    manager.beginBusy('rvc');
    try {
      return await queue.enqueue(async () => {
      const startedAt = Date.now();
      if (!force) {
        const hit = cache.lookup(key);
        if (hit) {
          manager.touch('rvc');
          return {
            ok: true,
            mode: 'convert',
            engine: 'rvc',
            voice: context.resolved.id,
            voiceName: context.voiceName,
            file: hit.file,
            mp3: hit.meta.mp3 && existsSync(hit.meta.mp3) ? hit.meta.mp3 : null,
            duration: hit.meta.duration ?? null,
            sampleRate: hit.meta.sampleRate ?? null,
            elapsed: round((Date.now() - startedAt) / 1000, 2),
            device: hit.meta.device ?? manager.engines.rvc.device ?? null,
            cached: true,
            input: input.file,
            warnings: [],
            attribution: ATTRIBUTION,
          };
        }
      }

      const wasReady = manager.engines.rvc.state === 'ready';
      const state = await manager.ensure('rvc', { signal: exec.signal });
      const job = createJobDir(cfg, 'convert');
      try {
        const converted = await convertFile(cfg, {
          file: input.file,
          model: context.params.model,
          f0Method: context.params.f0Method,
          indexRate: context.params.indexRate,
          protect: context.params.protect,
          rmsMixRate: context.params.rmsMixRate,
          f0UpKey: pitch,
          sid: context.params.sid,
          outputFormat: 'wav',
          signal: exec.signal,
        });
        const raw = path.join(job, 'converted.wav');
        writeFileSync(raw, converted.buffer);
        const info = await probeAudio(cfg, raw, { signal: exec.signal });
        const outPath = path.join(cfg.outDir, `${timestamp()}-convert-${context.resolved.id}-${key.slice(0, 6)}.wav`);
        moveFile(raw, outPath);
        let mp3Path = null;
        if (format === 'mp3') {
          mp3Path = outPath.replace(/\.wav$/i, '.mp3');
          await toMp3(cfg, outPath, mp3Path, { signal: exec.signal });
        }
        const volume = await measureVolume(cfg, outPath, { signal: exec.signal });
        cache.store(key, outPath, {
          mode: 'convert',
          voice: context.resolved.id,
          mp3: mp3Path,
          duration: info.duration,
          sampleRate: info.sampleRate,
          device: state.device ?? null,
          meanDb: volume.meanDb,
        }, { keepSource: true });

        const elapsed = round((Date.now() - startedAt) / 1000, 1);
        manager.log('rvc', `convert voice=${context.resolved.id} in=${path.basename(input.file)} dur=${info.duration}s elapsed=${elapsed}s`);
        return {
          ok: true,
          mode: 'convert',
          engine: 'rvc',
          voice: context.resolved.id,
          voiceName: context.voiceName,
          file: outPath,
          mp3: mp3Path,
          duration: info.duration,
          sampleRate: info.sampleRate,
          elapsed,
          device: state.device ?? null,
          cached: false,
          input: input.file,
          meanDb: volume.meanDb,
          coldStart: !wasReady,
          warnings: converted.warnings ?? [],
          attribution: ATTRIBUTION,
        };
      } finally {
        removeJobDir(job);
      }
      }, { signal: exec.signal, label });
    } finally {
      manager.endBusy('rvc');
    }
  }

  // --- cover (UVR separation + RVC + mix) ---------------------------------

  async function coverAction(args, exec) {
    const input = resolveInputAudio(cfg, args.audioPath);
    const context = rvcVoiceContext({ ...args, mode: 'rvc' });
    const pitch = intArg(args.pitch ?? context.voiceCfg.pitch ?? cfg.rvc.pitch, -24, 24, 'pitch', cfg.rvc.pitch);
    const format = formatArg(args.format || 'wav');
    const uvrModel = String(args.uvrModel || 'HP2_all_vocals');
    const agg = intArg(args.agg, 0, 20, 'agg', 10);
    const vocalGain = numberArg(args.vocalGain, 0, 2, 'vocalGain', 1);
    const instrumentalGain = numberArg(args.instrumentalGain, 0, 2, 'instrumentalGain', 0.8);
    const base = path.join(cfg.outDir, timestamp() + '-cover-' + context.resolved.id);
    const label = 'cover:' + path.basename(input.file);

    manager.beginBusy('rvc');
    try {
      return await queue.enqueue(async () => {
        const startedAt = Date.now();
        const wasReady = manager.engines.rvc.state === 'ready';
        reportProgress(exec, '准备 RVC 引擎', 1);
        const state = await manager.ensure('rvc', { signal: exec.signal });
        const jobDir = createJobDir(cfg, 'cover');
        let job = null;
        try {
          // Studio's upload limit is 128 MB. A full-song FLAC can be larger, so
          // transcode once to a compact 44.1 kHz / 192k MP3 for UVR. The source
          // file is never modified.
          const uvrInput = path.join(jobDir, 'uvr-input.mp3');
          reportProgress(exec, '转码源音频', 3);
          await runFfmpeg(cfg, [
            '-i', input.file,
            '-vn',
            '-ac', '2',
            '-ar', '44100',
            '-c:a', 'libmp3lame',
            '-b:a', '192k',
            uvrInput,
          ], { signal: exec.signal, timeoutMs: 1800000 });
          reportProgress(exec, '提交 UVR 分离任务', 5);
          const submitted = await submitUvrJob(cfg, {
            file: uvrInput,
            model: uvrModel,
            agg,
            outputFormat: 'wav',
            signal: exec.signal,
          });
          manager.log('rvc', 'cover uvr submitted id=' + submitted.id + ' model=' + uvrModel);
          job = await waitUvrJob(cfg, submitted.id, {
            signal: exec.signal,
            onProgress: (progress) => {
              manager.touch('rvc');
              const ratio = Number(progress && progress.progress) || 0;
              reportProgress(exec, 'UVR 分离 ' + Math.round(ratio * 100) + '%', 5 + Math.round(ratio * 35));
              if (progress && progress.stage) manager.log('rvc', 'cover uvr ' + progress.stage + ' ' + Math.round(ratio * 100) + '%');
            },
          });
          const outputs = Array.isArray(job.outputs) ? job.outputs : [];
          const vocalOut = outputs.find((item) => item.role === 'vocals') || outputs[0];
          const instOut = outputs.find((item) => item.role === 'instrumental') || outputs[1];
          if (!vocalOut || !instOut) throw new CoverError('UVR 输出缺少 vocals/instrumental', 'UVR_OUTPUT_MISSING');
          const vocalIndex = outputs.indexOf(vocalOut);
          const instIndex = outputs.indexOf(instOut);

          reportProgress(exec, '下载分离结果', 42);
          const rawVocals = path.join(jobDir, 'vocals-raw.wav');
          const rawInst = path.join(jobDir, 'instrumental.wav');
          writeFileSync(rawVocals, await downloadUvrOutput(cfg, job.id, vocalIndex, { signal: exec.signal }));
          writeFileSync(rawInst, await downloadUvrOutput(cfg, job.id, instIndex, { signal: exec.signal }));
          manager.touch('rvc');

          reportProgress(exec, 'RVC 换声', 45);
          const converted = await convertFile(cfg, {
            file: rawVocals,
            model: context.params.model,
            f0Method: context.params.f0Method,
            indexRate: context.params.indexRate,
            protect: context.params.protect,
            rmsMixRate: context.params.rmsMixRate,
            f0UpKey: pitch,
            sid: context.params.sid,
            outputFormat: 'wav',
            timeoutMs: 3600000,
            signal: exec.signal,
          });
          const convertedPath = path.join(jobDir, 'vocals-default.wav');
          writeFileSync(convertedPath, converted.buffer);
          manager.touch('rvc');
          reportProgress(exec, '人声换声完成', 82);

          const mixPath = path.join(jobDir, 'mix.wav');
          reportProgress(exec, '混音', 90);
          await mixCover(cfg, {
            vocals: convertedPath,
            instrumental: rawInst,
            output: mixPath,
            vocalGain,
            instrumentalGain,
            sampleRate: 44100,
            signal: exec.signal,
          });

          const outVocals = base + '-vocals-raw.wav';
          const outInst = base + '-instrumental.wav';
          const outConverted = base + '-vocals-default.wav';
          const mixWav = base + '-mix.wav';
          mkdirSync(cfg.outDir, { recursive: true });
          copyFileSync(rawVocals, outVocals);
          copyFileSync(rawInst, outInst);
          copyFileSync(convertedPath, outConverted);
          moveFile(mixPath, mixWav);

          let mp3Path = null;
          if (format === 'mp3') {
            mp3Path = mixWav.replace(/\.wav$/i, '.mp3');
            await toMp3(cfg, mixWav, mp3Path, { signal: exec.signal });
          }
          const info = await probeAudio(cfg, mixWav, { signal: exec.signal });
          const volume = await measureVolume(cfg, mixWav, { signal: exec.signal });
          reportProgress(exec, '完成', 100);
          const elapsed = round((Date.now() - startedAt) / 1000, 1);
          manager.log('rvc', 'cover done voice=' + context.resolved.id + ' dur=' + info.duration + 's elapsed=' + elapsed + 's');
          return {
            ok: true,
            mode: 'cover',
            engine: 'rvc',
            voice: context.resolved.id,
            voiceName: context.voiceName,
            file: mixWav,
            mp3: mp3Path,
            vocals: outVocals,
            instrumental: outInst,
            convertedVocals: outConverted,
            duration: info.duration,
            sampleRate: info.sampleRate,
            elapsed,
            device: state.device ?? null,
            cached: false,
            coldStart: !wasReady,
            separation: {
              model: uvrModel,
              agg,
              elapsed: job.elapsed ?? null,
              outputs: outputs.map((item) => ({ role: item.role, duration: item.duration })),
            },
            mix: { vocalGain, instrumentalGain, sampleRate: 44100 },
            meanDb: volume.meanDb,
            warnings: [...(job.warnings || []), ...(converted.warnings || [])],
            attribution: ATTRIBUTION,
          };
        } finally {
          removeJobDir(jobDir);
        }
      }, { signal: exec.signal, label });
    } finally {
      manager.endBusy('rvc');
    }
  }

  // --- remote HTTP voice service -----------------------------------------

  function remoteVoiceId() {
    return cfg.remote?.voice || 'remote';
  }

  function remoteSafeVoice() {
    return String(remoteVoiceId()).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'remote';
  }

  async function saveRemoteAudio(args, exec, label, action, startedAt) {
    const format = formatArg(args.format);
    return queue.enqueue(async () => {
      const result = await action();
      const wavPath = path.join(cfg.outDir, timestamp() + '-remote-' + remoteSafeVoice() + '-' + String(result.job.id).slice(0, 6) + '.wav');
      await remoteDownload(cfg, result.job.id, wavPath, {
        signal: exec.signal,
        onProgress: (p) => reportProgress(exec, p?.stage || '下载远程音频', p?.percent || 90),
      });
      const info = await probeAudio(cfg, wavPath, { signal: exec.signal });
      let mp3Path = null;
      if (format === 'mp3') {
        mp3Path = wavPath.replace(/\.wav$/i, '.mp3');
        await toMp3(cfg, wavPath, mp3Path, { signal: exec.signal });
      }
      const elapsed = round((Date.now() - startedAt) / 1000, 1);
      return {
        ok: true,
        mode: label,
        engine: 'remote',
        voice: remoteVoiceId(),
        voiceName: remoteVoiceId(),
        file: wavPath,
        mp3: mp3Path,
        duration: info.duration,
        sampleRate: info.sampleRate,
        elapsed,
        cached: false,
        remoteJobId: result.job.id,
        remoteStatus: result.row?.status || 'success',
        warnings: [],
        attribution: ATTRIBUTION,
      };
    }, { signal: exec.signal, label: 'remote:' + label });
  }

  async function remoteSpeakAction(args, exec) {
    if (!remoteConfigured(cfg)) throw new RemoteError('远程语音服务未启用或缺少 API Key', 'REMOTE_DISABLED');
    const parsed = validateText(args.text, cfg.maxTextChars);
    const style = String(args.style || cfg.remote.style || '').trim();
    const startedAt = Date.now();
    reportProgress(exec, '准备远程语音', 1);
    return saveRemoteAudio(args, exec, 'remote', async () => {
      reportProgress(exec, '提交远程语音任务', 5);
      return remoteSpeak(cfg, {
        text: parsed.text,
        style,
        signal: exec.signal,
        onProgress: (p) => reportProgress(exec, p?.stage, p?.percent),
      });
    }, startedAt);
  }

  async function remoteConvertAction(args, exec) {
    if (!remoteConfigured(cfg)) throw new RemoteError('远程语音服务未启用或缺少 API Key', 'REMOTE_DISABLED');
    const input = resolveInputAudio(cfg, args.audioPath);
    const startedAt = Date.now();
    reportProgress(exec, '准备远程换声', 1);
    return saveRemoteAudio(args, exec, 'remote-convert', async () => {
      reportProgress(exec, '上传待换声音频', 3);
      return remoteConvert(cfg, {
        file: input.file,
        signal: exec.signal,
        onProgress: (p) => reportProgress(exec, p?.stage, p?.percent),
      });
    }, startedAt);
  }

  async function remoteSingAction(args, exec) {
    if (!remoteConfigured(cfg)) throw new RemoteError('远程语音服务未启用或缺少 API Key', 'REMOTE_DISABLED');
    const raw = String(args.scorePath || '').trim();
    if (!raw) throw new RemoteError('scorePath 必填（.mid/.midi/.abc）', 'REMOTE_NO_SCORE');
    const score = resolveInputAudio(cfg, raw);
    if (!/\.(mid|midi|abc)$/i.test(score.file)) throw new RemoteError('scorePath 必须是 .mid/.midi/.abc', 'REMOTE_BAD_SCORE');
    const transpose = intArg(args.transpose, -24, 24, 'transpose', 0);
    const startedAt = Date.now();
    reportProgress(exec, '准备按谱唱歌', 1);
    return saveRemoteAudio(args, exec, 'remote-sing', async () => {
      reportProgress(exec, '上传曲谱', 3);
      return remoteSing(cfg, {
        scoreFile: score.file,
        lyrics: args.lyrics,
        transpose,
        signal: exec.signal,
        onProgress: (p) => reportProgress(exec, p?.stage, p?.percent),
      });
    }, startedAt);
  }

  // --- register_voice ------------------------------------------------------

  async function registerRvcVoice(args, exec) {
    const id = voiceIdArg(args.id);
    const rawPth = String(args.pth || '').trim();
    if (!rawPth) throw new RvcError('RVC 音色必须给 pth', 'REGISTER_NO_PTH');
    const pth = path.resolve(rawPth);
    if (!existsSync(pth)) throw new RvcError(`pth 不存在：${pth}`, 'REGISTER_PTH_MISSING');
    if (!/\.pth$/i.test(pth)) throw new RvcError(`pth 必须是 .pth 文件：${pth}`, 'REGISTER_PTH_EXT');

    let indexSource = null;
    if (args.index) {
      indexSource = path.resolve(String(args.index));
      if (!existsSync(indexSource)) throw new RvcError(`index 不存在：${indexSource}`, 'REGISTER_INDEX_MISSING');
      if (!/\.index$/i.test(indexSource)) throw new RvcError(`index 必须是 .index 文件：${indexSource}`, 'REGISTER_INDEX_EXT');
    }

    const weightsDir = path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights');
    const logsDir = path.join(cfg.rvc.studioRoot, 'rvc', 'logs');
    const copy = args.copy !== false;
    const force = Boolean(args.force);

    let modelId = id;
    let destPth;
    if (copy) {
      destPth = path.join(weightsDir, `${id}.pth`);
    } else {
      // copy=false：文件必须已经在 Studio 的权重目录里，模型 id 就是文件名
      const rel = path.relative(weightsDir, pth).toLowerCase();
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new RvcError(`copy=false 时 pth 必须在 ${weightsDir} 下，实际是 ${pth}；或者把 copy 设为 true`, 'REGISTER_NOT_MANAGED');
      }
      modelId = path.basename(pth, path.extname(pth));
      if (modelId !== id) {
        throw new RvcError(`copy=false 时 id 必须等于模型文件名「${modelId}」，实际是「${id}」`, 'REGISTER_ID_MISMATCH');
      }
      destPth = pth;
    }

    const newHash = sha256File(pth);
    if (copy) {
      mkdirSync(weightsDir, { recursive: true });
      if (existsSync(destPth)) {
        const oldHash = sha256File(destPth);
        if (oldHash === newHash) {
          // 同一个文件，重复注册当成幂等
        } else if (!force) {
          throw new RvcError(
            `音色 ${id} 已存在且内容不同（existing ${oldHash?.slice(0, 12)}… / new ${newHash?.slice(0, 12)}…）。`
            + '确认要覆盖就传 force:true。',
            'REGISTER_CONFLICT',
          );
        }
      }
      if (!existsSync(destPth) || sha256File(destPth) !== newHash) {
        copyFileSync(pth, destPth);
      }
    }

    let destIndex = null;
    if (indexSource) {
      mkdirSync(logsDir, { recursive: true });
      const base = path.basename(indexSource);
      // Studio 用「模型 id 前缀」匹配索引，所以文件名必须以 id 开头
      destIndex = path.join(logsDir, base.toLowerCase().startsWith(`${modelId.toLowerCase()}`) ? base : `${modelId}_${base}`);
      const indexHash = sha256File(indexSource);
      if (existsSync(destIndex) && sha256File(destIndex) !== indexHash && !force) {
        throw new RvcError(`索引 ${path.basename(destIndex)} 已存在且内容不同，确认覆盖就传 force:true`, 'REGISTER_INDEX_CONFLICT');
      }
      if (!existsSync(destIndex) || sha256File(destIndex) !== indexHash) {
        copyFileSync(indexSource, destIndex);
      }
    }

    // 让 Studio 真的认识它：refresh 之后再读一遍，不能只写 JSON 就报成功
    await manager.ensure('rvc', { signal: exec.signal });
    await refreshModels(cfg, { signal: exec.signal });
    const models = await rvcModels(cfg, { signal: exec.signal });
    const found = models.find((model) => String(model.id) === modelId);
    if (!found) {
      throw new RvcError(
        `Studio 刷新后仍然没有模型 ${modelId}。确认 ${destPth} 是标准 RVC .pth，`
        + `或者检查 Studio 日志：${manager.logFile('rvc')}`,
        'REGISTER_NOT_VISIBLE',
      );
    }

    const registry = ensureRegistry(cfg).registry;
    const existing = registry.voices[id];
    const params = mergeRvcVoiceParams({ args, existing, cfg });

    registry.voices[id] = {
      engine: 'rvc',
      name: String(args.name || existing?.name || id),
      rvc: {
        model: modelId,
        ...params,
        indexFile: destIndex ? path.basename(destIndex) : existing?.rvc?.indexFile ?? null,
      },
    };
    writeRegistry(cfg.rvc.voicesFile, registry);

    // 再读一遍确认落盘
    const reRead = readRegistry(cfg.rvc.voicesFile);
    if (!reRead?.voices?.[id]) {
      throw new RvcError(`注册表写入后读不回 ${id}`, 'REGISTER_WRITE_FAILED');
    }

    return {
      ok: true,
      action: 'register_voice',
      engine: 'rvc',
      id,
      name: reRead.voices[id].name,
      model: modelId,
      available: true,
      pth: destPth,
      index: destIndex,
      sha256: newHash,
      copied: copy,
      params,
      studio: {
        sampleRate: found.sample_rate ?? null,
        speakers: found.speakers ?? null,
        hasIndex: Boolean(found.has_index),
        version: found.version ?? null,
      },
      registryFile: cfg.rvc.voicesFile,
      warnings: [],
      attribution: ATTRIBUTION,
    };
  }

  // --- register_voice(gpt) / prepare_reference -----------------------------

  async function registerGptVoice(args, exec) {
    const id = voiceIdArg(args.id);
    const version = String(args.version || '').trim();

    const rawWeights = String(args.gptWeights || '').trim();
    const rawSovits = String(args.sovitsWeights || '').trim();
    if (!rawWeights) throw new GptError('GPT 音色必须给 gptWeights（.ckpt）', 'REGISTER_NO_GPT_WEIGHTS');
    if (!rawSovits) throw new GptError('GPT 音色必须给 sovitsWeights（.pth）', 'REGISTER_NO_SOVITS');
    const rawRef = String(args.refAudio || '').trim();
    const refText = String(args.refText || '').trim();
    if (!rawRef) throw new GptError('GPT 音色必须给 refAudio（3–15 秒干净干声）', 'REGISTER_NO_REF_AUDIO');
    if (!refText) throw new GptError('GPT 音色必须给 refText（与参考音频逐字一致的文本）', 'REGISTER_NO_REF_TEXT');

    if (!GPT_VERSIONS.includes(version)) {
      throw new GptError(
        `version 只支持 ${GPT_VERSIONS.join(' / ')}，实际是「${version || '空'}」。`,
        'GPT_VERSION_UNSUPPORTED',
      );
    }

    const gptWeights = path.resolve(rawWeights);
    const sovitsWeights = path.resolve(rawSovits);
    if (!existsSync(gptWeights)) throw new GptError(`gptWeights 不存在：${gptWeights}`, 'REGISTER_GPT_MISSING');
    if (!existsSync(sovitsWeights)) throw new GptError(`sovitsWeights 不存在：${sovitsWeights}`, 'REGISTER_SOVITS_MISSING');
    if (!/\.ckpt$/i.test(gptWeights)) throw new GptError(`gptWeights 应该是 .ckpt：${gptWeights}`, 'REGISTER_GPT_EXT');
    if (!/\.pth$/i.test(sovitsWeights)) throw new GptError(`sovitsWeights 应该是 .pth：${sovitsWeights}`, 'REGISTER_SOVITS_EXT');

    const refAudioSrc = path.resolve(rawRef);
    if (!existsSync(refAudioSrc)) throw new GptError(`refAudio 不存在：${refAudioSrc}`, 'REGISTER_REF_MISSING');

    const probe = await probeAudio(cfg, refAudioSrc);
    if (!probe.duration || probe.duration < 3 || probe.duration > 15) {
      throw new GptError(
        `参考音频要 3–15 秒，实际 ${probe.duration ?? '未知'} 秒。太短音色不稳，太长会拖慢。`,
        'REGISTER_REF_DURATION',
      );
    }
    const volume = await measureVolume(cfg, refAudioSrc);
    if (volume.meanDb === null || volume.meanDb < -45) {
      throw new GptError(`参考音频疑似静音（mean ${volume.meanDb} dB），换一段干净的说话音频`, 'REGISTER_REF_SILENT');
    }

    const base = V5_VERSIONS.includes(version) ? gptBaseFiles(version) : {};
    const missingBase = Object.values(base).filter((file) => !existsSync(file)).map((file) => path.basename(file));
    if (missingBase.length) {
      throw new GptError(
        `缺少 V5 底座：${missingBase.join('、')}。放到 ${V5_BASE_DIR()} 再注册（v5turbo / v5dev 共用这套底座）。`,
        'GPT_MISSING_BASE',
      );
    }

    const registry = ensureRegistry(cfg).registry;
    const existing = registry.voices[id];
    if (existing && existing.engine !== 'gpt') {
      throw new GptError(`音色 id ${id} 已被 ${existing.engine} 引擎占用，换个 id`, 'REGISTER_ID_TAKEN');
    }
    const force = Boolean(args.force);
    const incoming = { gpt: sha256File(gptWeights), sovits: sha256File(sovitsWeights) };
    // GPT 与 SoVITS 两个权重都要查：只换 SoVITS 也该触发冲突保护
    const changed = [];
    for (const [label, key, incomingHash] of [
      ['gptWeights', 'gptWeights', incoming.gpt],
      ['sovitsWeights', 'sovitsWeights', incoming.sovits],
    ]) {
      const oldPath = existing?.gpt?.[key];
      if (!oldPath || !existsSync(oldPath)) continue;
      const oldHash = sha256File(oldPath);
      if (oldHash && oldHash !== incomingHash) {
        changed.push(`${label}（existing ${oldHash.slice(0, 12)}… / new ${incomingHash.slice(0, 12)}…）`);
      }
    }
    if (changed.length && !force) {
      throw new GptError(
        `音色 ${id} 已存在且权重不同：${changed.join('、')}。确认要覆盖就传 force:true。`,
        'REGISTER_CONFLICT',
      );
    }

    const targetDir = path.join(cfg.voicesDir, id);
    mkdirSync(targetDir, { recursive: true });
    const copy = args.copy !== false;
    let gptPath = gptWeights;
    let sovitsPath = sovitsWeights;
    let refPath = refAudioSrc;
    if (copy) {
      gptPath = path.join(targetDir, 'gpt.ckpt');
      sovitsPath = path.join(targetDir, 'sovits.pth');
      refPath = path.join(targetDir, 'ref.wav');
      copyFileSync(gptWeights, gptPath);
      copyFileSync(sovitsWeights, sovitsPath);
      copyFileSync(refAudioSrc, refPath);
    }
    // 参考文本一律落一份 .txt（prompt_text 需要完整内容）
    const refTextPath = path.join(targetDir, 'ref.txt');
    writeFileSync(refTextPath, refText, 'utf8');

    registry.voices[id] = {
      engine: 'gpt',
      name: String(args.name || existing?.name || id),
      gpt: {
        version,
        gptWeights: gptPath,
        sovitsWeights: sovitsPath,
        refAudio: refPath,
        refText: refTextPath,
      },
    };
    writeRegistry(cfg.rvc.voicesFile, registry);
    const reRead = readRegistry(cfg.rvc.voicesFile);
    if (!reRead?.voices?.[id]) throw new GptError(`注册表写入后读不回 ${id}`, 'REGISTER_WRITE_FAILED');

    return {
      ok: true,
      action: 'register_voice',
      engine: 'gpt',
      id,
      name: reRead.voices[id].name,
      available: true,
      version,
      gptWeights: gptPath,
      sovitsWeights: sovitsPath,
      refAudio: refPath,
      refText: refTextPath,
      refDuration: round(probe.duration, 2),
      refMeanDb: volume.meanDb,
      sha256: incoming.gpt,
      sovitsSha256: incoming.sovits,
      copied: copy,
      registryFile: cfg.rvc.voicesFile,
      warnings: [],
      attribution: ATTRIBUTION,
    };
  }

  /** RVC 音色 → 对应 GPT profile（默认 default → default-gpt；只有一个 GPT profile 时就用它）。 */
  function findGptProfileFor(registry, rvcId) {
    const direct = registry.voices[`${rvcId}-gpt`];
    if (direct?.engine === 'gpt') return `${rvcId}-gpt`;
    const gptIds = Object.entries(registry.voices).filter(([, value]) => value.engine === 'gpt').map(([key]) => key);
    return gptIds.length === 1 ? gptIds[0] : null;
  }

  async function prepareReference(args, exec) {
    const registry = ensureRegistry(cfg).registry;
    const rvcId = String(args.voice || registry.defaults.rvc || '').trim();
    if (!rvcId) throw new Error('prepare_reference 需要 voice（RVC 音色 id）');
    const resolved = resolveVoice(cfg, { mode: 'rvc', voice: rvcId, registry });
    const sentence = '大家好，我是默认音色。今天想和你聊聊天，希望你会喜欢我的声音。';

    // 先跑 RVC（单活跃：这一步会把 GPT 停掉）
    const synth = await synthesizeRvc({ text: sentence, voice: resolved.id, format: 'wav', force: true }, exec);

    const profileId = findGptProfileFor(registry, resolved.id);
    const job = createJobDir(cfg, 'ref');
    try {
      const trimmed = path.join(job, 'ref.wav');
      await trimAndNormalize(cfg, synth.file, trimmed, { startSec: 0, maxSec: 10, sampleRate: 32000, signal: exec.signal });
      const probe = await probeAudio(cfg, trimmed, { signal: exec.signal });
      const volume = await measureVolume(cfg, trimmed, { signal: exec.signal });
      const warnings = [];
      if (probe.duration && probe.duration < 3) warnings.push(`参考音频只有 ${probe.duration.toFixed(2)} 秒，偏短`);
      if (volume.meanDb !== null && volume.meanDb < -40) warnings.push(`参考音频响度偏低（mean ${volume.meanDb} dB）`);

      if (!profileId) {
        // 没有 GPT profile 就只交付 RVC 参考，不伪造 profile
        const dir = path.join(cfg.voicesDir, `${resolved.id}-ref`);
        mkdirSync(dir, { recursive: true });
        const refFile = path.join(dir, 'ref.wav');
        copyFileSync(trimmed, refFile);
        const refTextFile = path.join(dir, 'ref.txt');
        writeFileSync(refTextFile, sentence, 'utf8');
        return {
          ok: true,
          action: 'prepare_reference',
          rvcVoice: resolved.id,
          profile: null,
          refFile,
          refTextFile,
          duration: round(probe.duration, 2),
          meanDb: volume.meanDb,
          warnings: [...warnings, `音色 ${resolved.id} 还没有 GPT profile，只产出了 RVC 参考音频；要 GPT 模式请先 register_voice engine=gpt`],
          attribution: ATTRIBUTION,
        };
      }

      const entry = registry.voices[profileId];
      // 先确认这个 profile 真的能用，再动它的参考音频——别把不可用 profile 的 ref 覆盖掉
      const profileWeights = {
        gptWeights: resolveVoicePath(cfg, entry.gpt.gptWeights),
        sovitsWeights: resolveVoicePath(cfg, entry.gpt.sovitsWeights),
      };
      const baseFiles = gptBaseFiles(entry.gpt.version);
      const unusable = [
        ...Object.entries(profileWeights).filter(([, file]) => !file || !existsSync(file)).map(([key]) => key),
        ...Object.values(baseFiles).filter((file) => !existsSync(file)).map((file) => path.basename(file)),
      ];
      if (unusable.length) {
        throw new GptError(
          `profile ${profileId} 当前不可用（缺 ${unusable.join('、')}），没有覆盖它的参考音频。`
          + `刚生成的 RVC 参考还在：${synth.file}`,
          'GPT_PROFILE_UNUSABLE',
        );
      }
      const dir = path.dirname(resolveVoicePath(cfg, entry.gpt.refAudio));
      mkdirSync(dir, { recursive: true });
      const refFile = path.join(dir, 'ref.wav');
      // Q3：覆盖前先备份，用户原来的真人参考不能被无声冲掉
      if (existsSync(refFile)) {
        const backup = `${refFile}.bak-${timestamp()}`;
        copyFileSync(refFile, backup);
        warnings.push(`原参考音频已备份到 ${backup}`);
      }
      copyFileSync(trimmed, refFile);
      const refTextFile = path.join(dir, 'ref.txt');
      writeFileSync(refTextFile, sentence, 'utf8');
      entry.gpt.refAudio = refFile;
      entry.gpt.refText = refTextFile;
      writeRegistry(cfg.rvc.voicesFile, registry);

      manager.log('rvc', `prepare_reference voice=${resolved.id} profile=${profileId} dur=${round(probe.duration, 2)}s`);
      return {
        ok: true,
        action: 'prepare_reference',
        rvcVoice: resolved.id,
        profile: profileId,
        refFile,
        refTextFile,
        duration: round(probe.duration, 2),
        meanDb: volume.meanDb,
        refText: sentence,
        warnings,
        attribution: ATTRIBUTION,
      };
    } finally {
      removeJobDir(job);
    }
  }

  // --- dispatch ------------------------------------------------------------

  const pending = () => new NotImplementedError('这条路径还没实现');

  async function dispatch(action, args = {}, exec = {}) {
    switch (action) {
      case 'voices':
        return voicesAction();
      case 'status':
        return statusAction();
      case 'synthesize': {
        const mode = String(args.mode || cfg.mode).toLowerCase();
        if (!['rvc', 'gpt'].includes(mode)) throw new Error(`mode 只能是 rvc 或 gpt，实际是 ${args.mode}`);
        return mode === 'gpt' ? synthesizeGpt(args, exec) : synthesizeRvc(args, exec);
      }
      case 'convert':
        return convertAction(args, exec);
      case 'cover':
        return coverAction(args, exec);
      case 'remote_speak':
        return remoteSpeakAction(args, exec);
      case 'remote_convert':
        return remoteConvertAction(args, exec);
      case 'remote_sing':
        return remoteSingAction(args, exec);
      case 'register_voice': {
        const engine = String(args.engine || '').trim().toLowerCase();
        if (!engine) throw new Error('register_voice 必须给 engine：rvc 或 gpt');
        if (engine === 'gpt') return registerGptVoice(args, exec);
        if (engine !== 'rvc') throw new Error(`engine 只能是 rvc 或 gpt，实际是 ${args.engine}`);
        return registerRvcVoice(args, exec);
      }
      case 'prepare_reference':
        return prepareReference(args, exec);
      default:
        throw new Error(`未知 action：${action}`);
    }
  }

  return { dispatch, voices: voicesAction, status: statusAction, queue, manager, cache };
}
