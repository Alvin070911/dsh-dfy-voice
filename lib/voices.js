// dsh-voice-studio · 多音色注册表
//
// 文件：~/.dsh/voice-studio/voices.json
// RVC 的事实来源是 Studio 的模型列表，这里只加别名与每音色默认参数；
// GPT 每个音色是一个 profile（权重 + 版本 + 参考音频 + 逐字文本）。

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const REGISTRY_VERSION = 1;
export const SUPPORTED_GPT_VERSIONS = ['v5turbo', 'v5dev', 'v2ProPlus'];

export class VoiceError extends Error {
  constructor(message, code = 'VOICE_INVALID') {
    super(message);
    this.name = 'VoiceError';
    this.code = code;
  }
}

export const DEFAULT_RVC_VOICE = 'default';
export const DEFAULT_GPT_VOICE = 'default-gpt';
export const DEFAULT_REF_TEXT = '参考音频的逐字文本。';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** 相对路径按 GPT-SoVITS 根目录解析（权重路径写成 GPT_weights/xxx.ckpt 更稳）。 */
export function resolveVoicePath(cfg, value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const raw = value.trim();
  if (raw.startsWith('~')) {
    const rest = raw.slice(1).replace(/^[\\/]/, '');
    return path.join(homedir(), rest.replace(/\//g, '\\'));
  }
  if (/^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('\\\\')) return path.normalize(raw.replace(/\//g, '\\'));
  if (path.isAbsolute(raw)) return path.normalize(raw);
  return path.resolve(cfg.gpt.root, raw.replace(/\//g, '\\'));
}

/** 默认注册表（首次运行时落盘）。 */
export function seedRegistry(cfg) {
  const refDir = path.join(cfg.voicesDir, DEFAULT_GPT_VOICE);
  return {
    version: REGISTRY_VERSION,
    defaults: { rvc: DEFAULT_RVC_VOICE, gpt: DEFAULT_GPT_VOICE },
    voices: {
      [DEFAULT_RVC_VOICE]: {
        engine: 'rvc',
        name: '默认音色',
        rvc: {
          model: DEFAULT_RVC_VOICE,
          pitch: cfg.rvc.pitch,
          indexRate: cfg.rvc.indexRate,
          protect: cfg.rvc.protect,
          rmsMixRate: cfg.rvc.rmsMixRate,
          f0Method: cfg.rvc.f0Method,
        },
      },
      [DEFAULT_GPT_VOICE]: {
        engine: 'gpt',
        name: '默认音色（GPT）',
        gpt: {
          version: 'v5turbo',
          gptWeights: 'GPT_weights/default.ckpt',
          sovitsWeights: 'SoVITS_weights/default.pth',
          refAudio: path.join(refDir, 'ref.wav'),
          refText: path.join(refDir, 'ref.txt'),
        },
      },
    },
  };
}

/** 校验注册表结构；返回错误列表（空数组表示合法）。 */
export function validateRegistry(registry) {
  const errors = [];
  if (!isObject(registry)) return ['根节点必须是对象'];
  if (registry.version !== REGISTRY_VERSION) errors.push(`version 必须是 ${REGISTRY_VERSION}`);
  if (!isObject(registry.defaults)) errors.push('缺少 defaults');
  if (!isObject(registry.voices)) {
    errors.push('缺少 voices');
    return errors;
  }
  for (const [id, entry] of Object.entries(registry.voices)) {
    if (!isObject(entry)) {
      errors.push(`voices.${id} 必须是对象`);
      continue;
    }
    if (!['rvc', 'gpt'].includes(entry.engine)) {
      errors.push(`voices.${id}.engine 只能是 rvc 或 gpt`);
      continue;
    }
    if (entry.engine === 'rvc') {
      if (!isObject(entry.rvc) || !String(entry.rvc.model || '').trim()) {
        errors.push(`voices.${id}.rvc.model 必填`);
      }
      continue;
    }
    const gpt = entry.gpt;
    if (!isObject(gpt)) {
      errors.push(`voices.${id}.gpt 必填`);
      continue;
    }
    if (!SUPPORTED_GPT_VERSIONS.includes(gpt.version)) {
      errors.push(`voices.${id}.gpt.version 只支持 ${SUPPORTED_GPT_VERSIONS.join(' / ')}，实际是 ${gpt.version}`);
    }
    for (const key of ['gptWeights', 'sovitsWeights', 'refAudio', 'refText']) {
      if (!String(gpt[key] || '').trim()) errors.push(`voices.${id}.gpt.${key} 必填`);
    }
  }
  for (const engine of ['rvc', 'gpt']) {
    const id = registry.defaults?.[engine];
    if (typeof id !== 'string' || !id.trim()) {
      errors.push(`defaults.${engine} 必须是音色 id`);
    } else if (!Object.prototype.hasOwnProperty.call(registry.voices, id)) {
      errors.push(`defaults.${engine}=${id} 不在 voices 里`);
    }
  }
  return errors;
}

export function readRegistry(file) {
  if (!existsSync(file)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new VoiceError(`voices.json 不是合法 JSON：${error.message}`, 'REGISTRY_CORRUPT');
  }
  const errors = validateRegistry(parsed);
  if (errors.length) throw new VoiceError(`voices.json 不合法：${errors.join('；')}`, 'REGISTRY_CORRUPT');
  return parsed;
}

export function writeRegistry(file, registry) {
  const errors = validateRegistry(registry);
  if (errors.length) throw new VoiceError(`拒绝写入不合法的注册表：${errors.join('；')}`, 'REGISTRY_INVALID');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');
  return registry;
}

/** 读注册表；不存在就落一份默认的。 */
export function ensureRegistry(cfg, { seedRef = true } = {}) {
  const existing = readRegistry(cfg.rvc.voicesFile);
  if (existing) return { registry: existing, created: false };
  const fresh = seedRegistry(cfg);
  if (seedRef) seedReferencePlaceholder(cfg, fresh);
  writeRegistry(cfg.rvc.voicesFile, fresh);
  return { registry: fresh, created: true };
}

/** 首次运行时把默认 GPT profile 的目录准备好（参考音频正文由 prepare_reference 或部署脚本写入）。 */
function seedReferencePlaceholder(cfg, registry) {
  const entry = registry.voices[DEFAULT_GPT_VOICE];
  if (!entry) return;
  const dir = path.dirname(resolveVoicePath(cfg, entry.gpt.refAudio));
  mkdirSync(dir, { recursive: true });
}

/** Studio 权重目录里实际存在的 .pth（Studio 没跑时的兜底判断）。 */
export function scanStudioWeights(cfg) {
  const dir = path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights');
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith('.pth'))
      .map((name) => ({ id: name.slice(0, -4), file: path.join(dir, name), size: null }));
  } catch {
    return [];
  }
}

/** 索引文件名与模型 id 的边界匹配：yu0 不该命中 default_added_...。 */
function indexMatchesModel(name, id) {
  const lower = name.toLowerCase();
  if (lower === `${id}.index`) return true;
  if (!lower.startsWith(id)) return false;
  return ['_', '-', '.'].includes(lower.charAt(id.length));
}

/** Studio 没跑时，静态去 rvc/logs 与 rvc/assets/indices 找该模型的 .index。 */
export function findIndexFile(cfg, modelId) {
  const id = String(modelId || '').toLowerCase();
  if (!id) return null;
  const dirs = [
    path.join(cfg.rvc.studioRoot, 'rvc', 'logs'),
    path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'indices'),
  ];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    let names = [];
    try {
      names = readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.index'));
    } catch {
      continue;
    }
    const hit = names.find((name) => indexMatchesModel(name, id));
    if (hit) return path.join(dir, hit);
  }
  return null;
}

function describeRvc(cfg, id, entry, studioModels) {
  const rvc = entry?.rvc || {};
  const modelId = String(rvc.model || id);
  const model = Array.isArray(studioModels)
    ? studioModels.find((item) => String(item?.id) === modelId)
    : null;
  const staticFile = path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', `${modelId}.pth`);
  const hasFile = existsSync(staticFile);
  const available = Boolean(model) || hasFile;
  // Studio 在跑就以它的模型列表为准；没跑就静态扫索引目录（2.2）
  const indexFile = model
    ? (model.default_index || (Array.isArray(model.index_files) && model.index_files[0]?.path) || null)
    : findIndexFile(cfg, modelId);
  const hasIndex = model ? Boolean(model.has_index ?? indexFile) : Boolean(indexFile);
  const details = {
    model: modelId,
    f0Method: rvc.f0Method || cfg.rvc.f0Method,
    indexRate: rvc.indexRate ?? cfg.rvc.indexRate,
    protect: rvc.protect ?? cfg.rvc.protect,
    rmsMixRate: rvc.rmsMixRate ?? cfg.rvc.rmsMixRate,
    pitch: rvc.pitch ?? cfg.rvc.pitch,
    sid: rvc.sid ?? cfg.rvc.sid,
    hasIndex,
    indexFile: indexFile || null,
    indexRateEffective: hasIndex ? (rvc.indexRate ?? cfg.rvc.indexRate) : 0,
    speakerCount: model?.speakers ?? null,
    speakerCountKnown: Boolean(model),
    source: model ? 'studio' : hasFile ? 'weights-dir' : 'missing',
  };
  if (!model) details.speakerCountNote = 'Studio 未运行，读不到 speaker 数（不影响合成，只影响展示）';
  if (!available) details.reason = `Studio 权重目录里没有 ${modelId}.pth`;
  return { available, details };
}

function describeGpt(cfg, id, entry) {
  const gpt = entry?.gpt || {};
  const paths = {
    gptWeights: resolveVoicePath(cfg, gpt.gptWeights),
    sovitsWeights: resolveVoicePath(cfg, gpt.sovitsWeights),
    refAudio: resolveVoicePath(cfg, gpt.refAudio),
    refText: resolveVoicePath(cfg, gpt.refText),
  };
  const missing = Object.entries(paths)
    .filter(([, file]) => !file || !existsSync(file))
    .map(([key]) => key);
  const base = path.join(cfg.gpt.root, 'GPT_SoVITS', 'pretrained_models', 'gsv-v5-pretrained');
  const isV5 = gpt.version === 'v5turbo' || gpt.version === 'v5dev';
  const missingBase = isV5
    ? [path.join(base, `s2G${gpt.version}.pth`), path.join(base, 'vocoder.pth')].filter((file) => !existsSync(file))
    : [];
  const details = {
    version: gpt.version || null,
    ...paths,
    missing,
    missingBase,
  };
  if (missing.length) details.reason = `缺文件：${missing.join('、')}`;
  else if (missingBase.length) details.reason = `缺 V5 底座：${missingBase.map((f) => path.basename(f)).join('、')}`;
  else if (!SUPPORTED_GPT_VERSIONS.includes(gpt.version)) details.reason = `版本 ${gpt.version} 需要补底座，v1 不支持`;
  return { available: missing.length === 0 && missingBase.length === 0, details };
}

/**
 * 列出全部音色（Studio 实际模型 + 注册表 profile 合并）。
 * @param {object} cfg
 * @param {{studioModels?: Array<{id: string}>|null, registry?: object}} [options]
 */
export function listVoices(cfg, options = {}) {
  const registry = options.registry || ensureRegistry(cfg).registry;
  const studioModels = Array.isArray(options.studioModels) ? options.studioModels : null;
  const warnings = [];
  const voices = [];
  const seen = new Set();

  for (const [id, entry] of Object.entries(registry.voices)) {
    if (seen.has(id)) throw new VoiceError(`音色 id 重复：${id}`, 'VOICE_DUPLICATE_ID');
    seen.add(id);
    if (entry.engine === 'rvc') {
      const { available, details } = describeRvc(cfg, id, entry, studioModels);
      voices.push({ id, engine: 'rvc', name: entry.name || id, available, details });
    } else {
      const { available, details } = describeGpt(cfg, id, entry);
      voices.push({ id, engine: 'gpt', name: entry.name || id, available, details });
    }
  }

  // Studio 里额外存在的模型 id（不在注册表里）也算 RVC 音色，避免"看得见却选不了"。
  // 已经由某个注册项使用的权重文件只展示一次，避免出现同模型的两个入口。
  const registeredModels = new Set();
  for (const [id, entry] of Object.entries(registry.voices)) {
    if (entry?.engine === 'rvc') registeredModels.add(String(entry.rvc?.model || id).toLowerCase());
  }
  const extra = studioModels ? studioModels : scanStudioWeights(cfg);
  for (const model of extra) {
    const id = String(model?.id || '');
    if (!id) continue;
    if (registeredModels.has(id.toLowerCase())) continue;
    if (seen.has(id)) {
      const existing = registry.voices[id];
      // 同名但一个是 Studio 的 RVC 模型、一个是 GPT profile：无法用 voice id 区分，必须报错
      if (existing && existing.engine === 'gpt') {
        throw new VoiceError(
          `音色 id 冲突：${id} 同时是 Studio 的 RVC 模型和 GPT profile；请给 GPT profile 换个 id`,
          'VOICE_DUPLICATE_ID',
        );
      }
      continue;
    }
    seen.add(id);
    const implicitIndex = findIndexFile(cfg, id);
    voices.push({
      id,
      engine: 'rvc',
      name: id,
      available: true,
      implicit: true,
      details: {
        model: id,
        f0Method: cfg.rvc.f0Method,
        indexRate: cfg.rvc.indexRate,
        protect: cfg.rvc.protect,
        rmsMixRate: cfg.rvc.rmsMixRate,
        pitch: cfg.rvc.pitch,
        sid: cfg.rvc.sid,
        hasIndex: Boolean(implicitIndex),
        indexFile: implicitIndex,
        indexRateEffective: implicitIndex ? cfg.rvc.indexRate : 0,
        speakerCount: model?.speakers ?? null,
        speakerCountKnown: Boolean(model?.speakers),
        source: studioModels ? 'studio' : 'weights-dir',
        note: 'Studio 里存在、注册表没登记：可以直接用（全局默认参数），想单独调参就 register_voice 一次',
      },
    });
  }

  const defaults = { ...registry.defaults };
  for (const engine of ['rvc', 'gpt']) {
    const current = voices.find((voice) => voice.id === defaults[engine] && voice.engine === engine);
    if (current?.available) continue;
    const fallback = voices.find((voice) => voice.engine === engine && voice.available);
    if (fallback) {
      warnings.push(`默认 ${engine} 音色 ${defaults[engine]} ${current ? '不可用' : '不存在'}，已回退到 ${fallback.id}`);
      defaults[engine] = fallback.id;
    } else {
      warnings.push(`${engine} 没有任何可用音色`);
      defaults[engine] = null;
    }
  }

  return { ok: true, voices, defaults, warnings, registryFile: cfg.rvc.voicesFile };
}

/** 解析一次合成要用的音色；找不到就抛出可用列表。 */
export function resolveVoice(cfg, { mode, voice, registry }) {
  const reg = registry || ensureRegistry(cfg).registry;
  const engine = mode || cfg.mode;
  const id = String(voice || (engine === 'gpt' ? reg.defaults.gpt : reg.defaults.rvc) || '').trim();
  if (!id) throw new VoiceError(`${engine} 模式没有默认音色`, 'VOICE_NO_DEFAULT');
  const entry = reg.voices[id];
  if (entry) {
    if (entry.engine !== engine) {
      throw new VoiceError(`音色 ${id} 属于 ${entry.engine} 引擎，不能用于 ${engine} 模式`, 'VOICE_ENGINE_MISMATCH');
    }
    return { id, entry, engine, implicit: false };
  }

  // 3.1：Studio 权重目录里存在同名 .pth 就直接可用（全局默认参数），
  // 不然会出现 "voices 说 available:true，synthesize 却说没有音色" 的矛盾。
  if (engine === 'rvc') {
    const model = scanStudioWeights(cfg).find((item) => String(item.id).toLowerCase() === id.toLowerCase());
    if (model) {
      return {
        id,
        engine: 'rvc',
        implicit: true,
        entry: {
          engine: 'rvc',
          name: id,
          rvc: {
            model: model.id,
            pitch: cfg.rvc.pitch,
            indexRate: cfg.rvc.indexRate,
            protect: cfg.rvc.protect,
            rmsMixRate: cfg.rvc.rmsMixRate,
            f0Method: cfg.rvc.f0Method,
            sid: cfg.rvc.sid,
          },
        },
      };
    }
  }

  const candidates = [
    ...Object.entries(reg.voices).filter(([, value]) => value.engine === engine).map(([key]) => key),
    ...(engine === 'rvc' ? scanStudioWeights(cfg).map((item) => item.id) : []),
  ];
  throw new VoiceError(
    `没有音色 ${id}。${engine} 可用：${candidates.join('、') || '（无）'}`,
    'VOICE_NOT_FOUND',
  );
}
