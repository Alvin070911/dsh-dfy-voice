// Language selection for local TTS.
//
// RVC mode uses Edge TTS for the dry voice; GPT-SoVITS accepts a
// text language independently from the reference prompt language.

const ALIASES = {
  zh: ['zh', 'cn', 'zh-cn', 'chinese', '中文', '汉语', '普通话'],
  en: ['en', 'eng', 'en-us', 'en-gb', 'english', '英文', '英语'],
  ja: ['ja', 'jp', 'ja-jp', 'japanese', '日本語', '日文', '日语'],
};

export const LANGUAGE_LABELS = { zh: '中文', en: 'English', ja: '日本語' };

const DEFAULT_EDGE_VOICES = {
  zh: 'zh-CN-XiaoxiaoNeural',
  en: 'en-US-AriaNeural',
  ja: 'ja-JP-NanamiNeural',
};

export function normalizeLanguage(value, fallback = 'zh') {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  for (const [code, aliases] of Object.entries(ALIASES)) {
    if (aliases.includes(raw)) return code;
  }
  throw new Error('language 只支持 zh / en / ja（中文 / English / 日本語），实际是「' + value + '」');
}

export function edgeVoiceFallbacks(language, cfg) {
  const code = normalizeLanguage(language);
  const preferred = cfg?.edge?.voices?.[code];
  if (code === 'ja') return [preferred, 'ja-JP-KeitaNeural', 'ja-JP-NanamiNeural'].filter(Boolean);
  if (code === 'en') return [preferred, 'en-US-JennyNeural', 'en-US-AriaNeural'].filter(Boolean);
  return [preferred, 'zh-CN-XiaoxiaoNeural', 'zh-CN-XiaoyiNeural'].filter(Boolean);
}

export function edgeVoiceFor(language, cfg) {
  const code = normalizeLanguage(language);
  const configured = cfg?.edge?.voices?.[code];
  if (configured) return configured;
  if (code === 'zh' && cfg?.edge?.voice) return cfg.edge.voice;
  return DEFAULT_EDGE_VOICES[code];
}
