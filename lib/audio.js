// dsh-voice-studio · ffmpeg / ffprobe 封装 + 输入路径安全
//
// 方案 4.5：audioPath 用 realpath 解析，必须位于允许的根目录之内；
// 拒绝 UNC、目录、符号链接逃逸。

import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export class AudioError extends Error {
  constructor(message, code = 'AUDIO_FAILED') {
    super(message);
    this.name = 'AudioError';
    this.code = code;
  }
}

/** ffprobe 与 ffmpeg 同目录（Studio 自带两个都有）。 */
export function ffprobePath(cfg) {
  const guess = path.join(path.dirname(cfg.ffmpeg), 'ffprobe.exe');
  return existsSync(guess) ? guess : 'ffprobe';
}

function run(command, args, { signal, timeoutMs = 600000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, cwd });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new AudioError(`${path.basename(command)} 超时（${timeoutMs}ms）`, 'AUDIO_TIMEOUT'));
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      finish(new AudioError(`无法运行 ${command}：${error.message}`, 'AUDIO_NO_BINARY'));
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        finish(null, { stdout, stderr, code });
        return;
      }
      const tail = stderr.trim().split('\n').slice(-8).join('\n');
      finish(new AudioError(`${path.basename(command)} 退出码 ${code}\n${tail}`, 'AUDIO_FFMPEG_FAILED'));
    });
    signal?.addEventListener('abort', () => {
      child.kill();
      clearTimeout(timer);
      finish(new AudioError('音频处理被取消', 'AUDIO_ABORTED'));
    }, { once: true });
  });
}

export async function runFfmpeg(cfg, args, options = {}) {
  if (!existsSync(cfg.ffmpeg)) {
    throw new AudioError(`找不到 ffmpeg：${cfg.ffmpeg}`, 'AUDIO_NO_BINARY');
  }
  return run(cfg.ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], options);
}

/** @returns {{ok:boolean, sampleRate:number|null, channels:number|null, duration:number|null, codec:string|null, size:number}} */
export async function probeAudio(cfg, file, options = {}) {
  const result = await run(ffprobePath(cfg), [
    '-v', 'error',
    '-show_entries', 'stream=sample_rate,channels,codec_name,duration',
    '-show_entries', 'format=duration,size',
    '-of', 'json',
    file,
  ], { timeoutMs: 30000, ...options });

  let parsed = {};
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    throw new AudioError(`ffprobe 输出无法解析：${file}`, 'AUDIO_PROBE_FAILED');
  }
  const stream = parsed.streams?.[0] ?? {};
  const duration = Number(stream.duration ?? parsed.format?.duration ?? 0) || null;
  return {
    ok: Boolean(stream.codec_name),
    sampleRate: stream.sample_rate ? Number(stream.sample_rate) : null,
    channels: stream.channels ? Number(stream.channels) : null,
    codec: stream.codec_name ?? null,
    duration,
    size: Number(parsed.format?.size ?? 0) || (existsSync(file) ? statSync(file).size : 0),
  };
}

/** 用 volumedetect 量响度（判非静音用）。 */
export async function measureVolume(cfg, file, options = {}) {
  const result = await runFfmpeg(cfg, ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'], {
    timeoutMs: 120000,
    ...options,
  });
  const mean = result.stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  const max = result.stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  return {
    meanDb: mean ? Number(mean[1]) : null,
    maxDb: max ? Number(max[1]) : null,
  };
}

const normalizePath = (value) => path.resolve(value).replace(/[\\/]+$/, '').toLowerCase();

export function isPathInside(child, parent) {
  const target = normalizePath(child);
  const root = normalizePath(parent);
  return target === root || target.startsWith(`${root}${path.sep}`);
}

/**
 * 解析并校验 convert 的输入音频。
 * @returns {{file: string, roots: string[]}}
 */
export function resolveInputAudio(cfg, inputPath) {
  const raw = String(inputPath ?? '').trim();
  if (!raw) throw new AudioError('audioPath 必填', 'INPUT_EMPTY');
  if (/^\\\\/.test(raw) || /^\/\//.test(raw)) {
    throw new AudioError('不接受 UNC / 网络路径', 'INPUT_UNC_DENIED');
  }
  const absolute = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(raw);
  if (!existsSync(absolute)) throw new AudioError(`文件不存在：${absolute}`, 'INPUT_NOT_FOUND');

  let real;
  try {
    real = realpathSync(absolute);
  } catch (error) {
    throw new AudioError(`无法解析真实路径：${absolute}（${error.message}）`, 'INPUT_REALPATH_FAILED');
  }
  if (statSync(real).isDirectory()) throw new AudioError(`这是一个目录，不是音频文件：${real}`, 'INPUT_IS_DIRECTORY');

  const maxMB = cfg.maxInputMB ?? 512;
  const size = statSync(real).size;
  if (size > maxMB * 1024 * 1024) {
    throw new AudioError(
      `输入音频太大：${(size / 1024 / 1024).toFixed(1)} MB，上限 ${maxMB} MB。`
      + '先剪短或降码率再转，别把内存撑爆。',
      'INPUT_TOO_LARGE',
    );
  }

  const roots = Array.isArray(cfg.allowedInputRoots) && cfg.allowedInputRoots.length
    ? cfg.allowedInputRoots
    : [];
  const allowed = roots.some((root) => isPathInside(real, root));
  if (!allowed) {
    throw new AudioError(
      `audioPath 不在允许的目录内：${real}\n允许的根目录：${roots.join('、') || '（未配置）'}\n`
      + '要转其他目录的音频，把它加进 ~/.dsh/voice-studio/config.json 的 allowedInputRoots。',
      'INPUT_OUTSIDE_ROOTS',
    );
  }
  return { file: real, roots };
}

/**
 * 检测静音空洞（默认 -45 dB / 0.25 秒，和复核用的阈值一致）。
 * @returns {Promise<{gaps: Array<{start:number,end:number,duration:number}>, maxGap: number}>}
 */
export async function detectSilence(cfg, file, { thresholdDb = -45, minSec = 0.25, signal } = {}) {
  const result = await runFfmpeg(cfg, [
    '-i', file,
    '-af', `silencedetect=noise=${thresholdDb}dB:d=${minSec}`,
    '-f', 'null', '-',
  ], { timeoutMs: 300000, signal });

  const gaps = [];
  let start = null;
  for (const line of result.stderr.split('\n')) {
    const startMatch = /silence_start:\s*(-?\d+(?:\.\d+)?)/.exec(line);
    if (startMatch) {
      start = Number(startMatch[1]);
      continue;
    }
    const endMatch = /silence_end:\s*(-?\d+(?:\.\d+)?)/.exec(line);
    if (endMatch && start !== null) {
      const end = Number(endMatch[1]);
      gaps.push({ start, end, duration: Number((end - start).toFixed(3)) });
      start = null;
    }
  }
  return { gaps, maxGap: gaps.reduce((max, gap) => Math.max(max, gap.duration), 0) };
}

/**
 * 把一段音频统一成 40 kHz / 单声道 / 16-bit，并在首尾加短淡入淡出，避免拼接爆音。
 * 段太短（< 2×fade）时跳过淡入淡出。
 */
export async function normalizeSegment(cfg, input, output, { sampleRate = 40000, fadeMs = 30, signal } = {}) {
  const info = await probeAudio(cfg, input, { signal });
  const duration = info.duration ?? 0;
  const fade = fadeMs / 1000;
  const filters = [];
  if (duration > fade * 2.2) {
    const outStart = Math.max(0, duration - fade);
    filters.push(`afade=t=in:st=0:d=${fade}`, `afade=t=out:st=${outStart.toFixed(3)}:d=${fade}`);
  }
  const args = ['-i', input];
  if (filters.length) args.push('-af', filters.join(','));
  args.push('-ar', String(sampleRate), '-ac', '1', '-c:a', 'pcm_s16le', output);
  await runFfmpeg(cfg, args, { signal, timeoutMs: 180000 });
  return { output, duration };
}

/** 同格式 WAV 顺序拼接（统一过 normalizeSegment 之后才能 copy）。 */
export async function concatWavs(cfg, files, output, { signal, sampleRate = 40000 } = {}) {
  if (!files.length) throw new AudioError('没有可拼接的音频段', 'CONCAT_EMPTY');
  if (files.length === 1) {
    // 单段：仍然走一遍 ffmpeg，保证输出格式统一（采样率必须跟随调用方，别把 GPT 的 48k 压成 40k）
    await runFfmpeg(cfg, ['-i', files[0], '-ar', String(sampleRate), '-ac', '1', '-c:a', 'pcm_s16le', output], {
      signal,
      timeoutMs: 180000,
    });
    return output;
  }
  const listFile = `${output}.concat.txt`;
  const body = files.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join('\n');
  writeFileSync(listFile, `${body}\n`, 'utf8');
  try {
    await runFfmpeg(cfg, ['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', output], {
      signal,
      timeoutMs: 180000,
    });
  } finally {
    rmSync(listFile, { force: true });
  }
  return output;
}

/** 转 192k MP3。 */
export async function toMp3(cfg, input, output, { signal, bitrate = '192k' } = {}) {
  await runFfmpeg(cfg, ['-i', input, '-c:a', 'libmp3lame', '-b:a', bitrate, '-ar', '44100', output], {
    signal,
    timeoutMs: 180000,
  });
  return output;
}

/** 裁剪 + 响度归一（prepare_reference 用）。 */
export async function trimAndNormalize(cfg, input, output, { startSec = 0, maxSec = 10, sampleRate = 32000, signal } = {}) {
  const filters = [
    'loudnorm=I=-18:TP=-2:LRA=11',
    `atrim=start=${startSec}:end=${maxSec}`,
    'asetpts=N/SR/TB',
  ];
  await runFfmpeg(cfg, [
    '-i', input,
    '-af', filters.join(','),
    '-ar', String(sampleRate),
    '-ac', '1',
    '-c:a', 'pcm_s16le',
    output,
  ], { signal, timeoutMs: 180000 });
  return output;
}

/** 移动文件；跨卷时退化成复制 + 删除。 */
export function moveFile(source, target) {
  mkdirSync(path.dirname(target), { recursive: true });
  try {
    renameSync(source, target);
  } catch {
    copyFileSync(source, target);
    rmSync(source, { force: true });
  }
  return target;
}

/** 建一个本插件专属的临时工作目录（只在 cacheDir 下，不碰系统 temp）。 */
export function createJobDir(cfg, prefix = 'job') {
  mkdirSync(cfg.cacheDir, { recursive: true });
  const dir = path.join(cfg.cacheDir, `.${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function removeJobDir(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows 上偶尔有文件句柄未释放，留着不影响正确性
  }
}

/** 列出目录里的音频文件（prepare_reference / 测试用）。 */
export function listAudioFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => /\.(wav|mp3|flac|m4a|ogg)$/i.test(name));
}
