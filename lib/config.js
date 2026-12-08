// dsh-voice-studio · 配置加载与规范化
//
// 优先级（后者覆盖前者）：内置默认值 → cordis.patch.yml 的 config → ~/.dsh/voice-studio/config.json
// 深合并普通对象；数组整体替换，不拼接。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const VOICE_HOME = path.join(homedir(), '.dsh', 'voice-studio');
export const USER_CONFIG_PATH = path.join(VOICE_HOME, 'config.json');

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** 深合并：只递归普通对象；数组、null、标量直接替换。 */
export function deepMerge(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(base[key])
      ? deepMerge(base[key], value)
      : value;
  }
  return out;
}

/** 展开 ~ 与 / ，返回带系统分隔符的绝对路径。 */
export function resolveHomePath(input, base = process.cwd()) {
  if (typeof input !== 'string' || !input.trim()) return '';
  let value = input.trim();
  if (value === '~') value = homedir();
  else if (/^~[\\/]/.test(value)) value = path.join(homedir(), value.slice(2));
  const unified = path.sep === '\\' ? value.replace(/\//g, '\\') : value;
  return path.isAbsolute(unified) ? path.normalize(unified) : path.resolve(base, unified);
}

/** 内置默认值。每次调用返回新对象，避免调用方改到共享状态。 */
export function defaultConfig() {
  return {
    mode: 'rvc',
    rvc: {
      studioRoot: 'C:/YuVoice-Studio-1.3.0-win64',
      host: '127.0.0.1',
      port: 7801,
      defaultVoice: 'default',
      voicesFile: '~/.dsh/voice-studio/voices.json',
      f0Method: 'rmvpe',
      indexRate: 0.75,
      protect: 0.33,
      rmsMixRate: 0.25,
      pitch: 0,
      sid: 0,
      autoStart: true,
      allowExternal: true,
      idleMinutes: 10,
      startTimeoutMs: 180000,
    },
    gpt: {
      root: '~/.dsh/gpt-sovits/GPT-SoVITS',
      python: '~/.dsh/gpt-sovits/python/python.exe',
      host: '127.0.0.1',
      port: 9880,
      config: 'GPT_SoVITS/configs/tts_infer_dfy.yaml',
      defaultVoice: 'default-gpt',
      autoStart: true,
      idleMinutes: 10,
      startTimeoutMs: 300000,
    },
    edge: {
      python: '~/.dsh/voice-studio/py/Scripts/python.exe',
      voice: 'zh-CN-XiaoxiaoNeural',
      rate: '-8%',
    },
    remote: {
      enabled: false,
      baseUrl: 'http://127.0.0.1:9881',
      apiKey: '',
      voice: '',
      style: '',
      timeoutMs: 1800000,
    },
    ffmpeg: 'C:/YuVoice-Studio-1.3.0-win64/rvc/ffmpeg.exe',
    outDir: '~/.dsh/voice-studio/out',
    cacheDir: '~/.dsh/voice-studio/cache',
    logDir: '~/.dsh/voice-studio/logs',
    voicesDir: '~/.dsh/voice-studio/voices',
    // convert 的输入白名单：默认工作区 + 插件目录，用户可以在 config.json 里追加
    allowedInputRoots: ['~/.dsh/voice-studio'],
    maxTextChars: 2000,
    // convert / cover 的输入上限（MB）；cover 会先转 192k MP3 再交给 Studio（其上传上限 128 MB）
    maxInputMB: 512,
    text: { targetChars: 300, hardMaxChars: 500 },
    engine: { switchGraceMs: 60000 },
    log: { maxBytes: 20971520, tailLines: 80, contextLines: 20 },
  };
}

export class ConfigError extends Error {
  constructor(message) {
    super(`voice-studio 配置错误：${message}`);
    this.name = 'ConfigError';
    this.code = 'CONFIG_INVALID';
  }
}

function readUserConfig(file = USER_CONFIG_PATH) {
  if (!existsSync(file)) return {};
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    throw new ConfigError(`读不到 ${file}：${error.message}`);
  }
  try {
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) throw new Error('根节点必须是对象');
    return parsed;
  } catch (error) {
    throw new ConfigError(`${file} 不是合法 JSON：${error.message}`);
  }
}

const toNumber = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : NaN;
};

const toBoolean = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const text = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'off'].includes(text)) return false;
  return fallback;
};

function needRange(label, value, min, max) {
  if (!Number.isFinite(value)) throw new ConfigError(`${label} 必须是数字，实际是 ${String(value)}`);
  if (value < min || value > max) throw new ConfigError(`${label} 必须在 ${min}..${max} 之间，实际是 ${value}`);
  return value;
}

function needPort(label, value) {
  if (!Number.isInteger(value)) throw new ConfigError(`${label} 必须是整数端口，实际是 ${String(value)}`);
  if (value < 1 || value > 65535) throw new ConfigError(`${label} 必须在 1..65535 之间，实际是 ${value}`);
  return value;
}

/**
 * 加载并规范化配置。
 * @param {object} patchConfig cordis.patch.yml 里该行的 config
 * @param {{userConfigFile?: string|null, cwd?: string}} [options] userConfigFile 传 null 表示不读用户文件（测试用）
 */
export function loadConfig(patchConfig = {}, options = {}) {
  const { userConfigFile = USER_CONFIG_PATH, cwd = process.cwd() } = options;
  const merged = deepMerge(
    deepMerge(defaultConfig(), isPlainObject(patchConfig) ? patchConfig : {}),
    userConfigFile ? readUserConfig(userConfigFile) : {},
  );
  return normalizeConfig(merged, cwd);
}

/** 校验 + 路径展开。返回冻结对象；不改动入参。 */
export function normalizeConfig(raw, cwd = process.cwd()) {
  if (!isPlainObject(raw)) throw new ConfigError('配置必须是对象');
  const cfg = JSON.parse(JSON.stringify(raw));

  const mode = String(cfg.mode ?? 'rvc').trim().toLowerCase();
  if (!['rvc', 'gpt'].includes(mode)) throw new ConfigError(`mode 只能是 rvc 或 gpt，实际是 ${cfg.mode}`);
  cfg.mode = mode;

  const rvc = isPlainObject(cfg.rvc) ? cfg.rvc : {};
  const gpt = isPlainObject(cfg.gpt) ? cfg.gpt : {};
  const edge = isPlainObject(cfg.edge) ? cfg.edge : {};

  cfg.rvc = {
    studioRoot: resolveHomePath(rvc.studioRoot, cwd),
    host: String(rvc.host ?? '127.0.0.1').trim(),
    port: needPort('rvc.port', toNumber(rvc.port, 7801)),
    defaultVoice: String(rvc.defaultVoice ?? 'default').trim() || 'default',
    voicesFile: resolveHomePath(rvc.voicesFile || path.join(VOICE_HOME, 'voices.json'), cwd),
    f0Method: String(rvc.f0Method ?? 'rmvpe').trim() || 'rmvpe',
    indexRate: needRange('rvc.indexRate', toNumber(rvc.indexRate, 0.75), 0, 1),
    protect: needRange('rvc.protect', toNumber(rvc.protect, 0.33), 0, 0.5),
    rmsMixRate: needRange('rvc.rmsMixRate', toNumber(rvc.rmsMixRate, 0.25), 0, 1),
    pitch: needRange('rvc.pitch', toNumber(rvc.pitch, 0), -24, 24),
    sid: needRange('rvc.sid', toNumber(rvc.sid, 0), 0, 4096),
    autoStart: toBoolean(rvc.autoStart, true),
    allowExternal: toBoolean(rvc.allowExternal, true),
    idleMinutes: needRange('rvc.idleMinutes', toNumber(rvc.idleMinutes, 10), 0, 1440),
    startTimeoutMs: needRange('rvc.startTimeoutMs', toNumber(rvc.startTimeoutMs, 180000), 5000, 1800000),
  };

  cfg.gpt = {
    root: resolveHomePath(gpt.root, cwd),
    python: resolveHomePath(gpt.python, cwd),
    host: String(gpt.host ?? '127.0.0.1').trim(),
    port: needPort('gpt.port', toNumber(gpt.port, 9880)),
    config: String(gpt.config ?? 'GPT_SoVITS/configs/tts_infer_dfy.yaml').trim(),
    defaultVoice: String(gpt.defaultVoice ?? 'default-gpt').trim() || 'default-gpt',
    autoStart: toBoolean(gpt.autoStart, true),
    idleMinutes: needRange('gpt.idleMinutes', toNumber(gpt.idleMinutes, 10), 0, 1440),
    startTimeoutMs: needRange('gpt.startTimeoutMs', toNumber(gpt.startTimeoutMs, 300000), 5000, 3600000),
  };

  cfg.edge = {
    python: resolveHomePath(edge.python, cwd),
    voice: String(edge.voice ?? 'zh-CN-XiaoxiaoNeural').trim() || 'zh-CN-XiaoxiaoNeural',
    rate: String(edge.rate ?? '-8%').trim() || '-8%',
  };

  const remote = isPlainObject(cfg.remote) ? cfg.remote : {};
  cfg.remote = {
    enabled: toBoolean(remote.enabled, false),
    baseUrl: String(remote.baseUrl ?? 'http://127.0.0.1:9881').trim().replace(/\/+$/, ''),
    apiKey: String(remote.apiKey ?? '').trim(),
    voice: String(remote.voice ?? '').trim(),
    style: String(remote.style ?? '').trim(),
    timeoutMs: needRange('remote.timeoutMs', toNumber(remote.timeoutMs, 1800000), 60000, 14400000),
  };

  const ffmpeg = resolveHomePath(cfg.ffmpeg, cwd);
  cfg.ffmpeg = ffmpeg || path.join(cfg.rvc.studioRoot, 'rvc', 'ffmpeg.exe');

  for (const key of ['outDir', 'cacheDir', 'logDir', 'voicesDir']) {
    cfg[key] = resolveHomePath(cfg[key], cwd) || path.join(VOICE_HOME, key.replace(/Dir$/, ''));
  }

  // 输入白名单：逐个展开成绝对路径、去重；至少要有 VOICE 自己的目录兜底
  const rawRoots = Array.isArray(cfg.allowedInputRoots) ? cfg.allowedInputRoots : [cfg.allowedInputRoots];
  const roots = [];
  for (const item of rawRoots) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const resolved = resolveHomePath(item, cwd);
    if (!resolved) continue;
    if (!roots.some((existing) => existing.toLowerCase() === resolved.toLowerCase())) roots.push(resolved);
  }
  if (!roots.some((root) => root.toLowerCase() === VOICE_HOME.toLowerCase())) roots.push(VOICE_HOME);
  if (!roots.length) throw new ConfigError('allowedInputRoots 不能为空');
  cfg.allowedInputRoots = roots;

  cfg.maxTextChars = needRange('maxTextChars', toNumber(cfg.maxTextChars, 2000), 1, 2000);
  cfg.maxInputMB = needRange('maxInputMB', toNumber(cfg.maxInputMB, 512), 1, 2048);

  const text = isPlainObject(cfg.text) ? cfg.text : {};
  const targetChars = needRange('text.targetChars', toNumber(text.targetChars, 300), 50, 500);
  const hardMaxChars = needRange('text.hardMaxChars', toNumber(text.hardMaxChars, 500), targetChars, 2000);
  cfg.text = { targetChars, hardMaxChars };

  const engine = isPlainObject(cfg.engine) ? cfg.engine : {};
  cfg.engine = {
    switchGraceMs: needRange('engine.switchGraceMs', toNumber(engine.switchGraceMs, 60000), 0, 600000),
    // 默认 false：外部实例还活着就拒绝启动另一个引擎（见 2.1）；
    // 只有用户显式接受"两侧同时占内存"才放行。
    allowExternalOverlap: toBoolean(engine.allowExternalOverlap, false),
  };

  const log = isPlainObject(cfg.log) ? cfg.log : {};
  cfg.log = {
    maxBytes: needRange('log.maxBytes', toNumber(log.maxBytes, 20971520), 65536, 1073741824),
    tailLines: needRange('log.tailLines', toNumber(log.tailLines, 80), 1, 5000),
    contextLines: needRange('log.contextLines', toNumber(log.contextLines, 20), 1, 500),
  };

  return deepFreeze(cfg);
}

/** 深冻结：运行期谁也别想悄悄改配置。 */
export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** 建好所有运行目录（幂等）。 */
export function ensureDirs(cfg) {
  const dirs = [cfg.outDir, cfg.cacheDir, cfg.logDir, cfg.voicesDir, path.dirname(cfg.rvc.voicesFile), path.dirname(USER_CONFIG_PATH)];
  for (const dir of dirs) {
    if (dir) mkdirSync(dir, { recursive: true });
  }
  return dirs;
}

/** 把当前生效配置写一份到 ~/.dsh/voice-studio/config.json（setup.ps1 用；已存在且不 force 则跳过）。 */
export function writeUserConfig(cfg, { force = false, file = USER_CONFIG_PATH } = {}) {
  if (!force && existsSync(file)) return { written: false, file };
  const plain = JSON.parse(JSON.stringify(cfg));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(plain, null, 2)}\n`, 'utf8');
  return { written: true, file };
}
