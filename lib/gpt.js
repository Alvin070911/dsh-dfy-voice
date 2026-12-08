// dsh-voice-studio · GPT-SoVITS v5turbo 客户端
//
// /tts 返回音频；/set_gpt_weights /set_sovits_weights 切换 profile。
// 服务端用的是它当前加载的权重，插件查不到"现在加载的是谁"，
// 所以 v1 绝不复用外部 GPT 服务（见 services.ensure 的 GPT_PORT_OCCUPIED）。

import path from 'node:path';

export class GptError extends Error {
  constructor(message, code = 'GPT_FAILED') {
    super(message);
    this.name = 'GptError';
    this.code = code;
  }
}

export function gptBase(cfg) {
  return `http://${cfg.gpt.host}:${cfg.gpt.port}`;
}

function composeSignal(external, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return external ? AbortSignal.any([external, timeout]) : timeout;
}

async function errorBody(response) {
  const text = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(text);
    return parsed?.Exception || parsed?.message || parsed?.detail || text.slice(0, 400);
  } catch {
    return text.slice(0, 400);
  }
}

/** TTS 请求体（GET 与 POST 共用同一组字段）。 */
export function ttsParams(cfg, {
  text,
  refAudioPath,
  promptText,
  textLang = 'zh',
  promptLang = 'zh',
  speedFactor = 1,
} = {}) {
  return {
    text,
    text_lang: textLang,
    ref_audio_path: refAudioPath,
    aux_ref_audio_paths: [],
    prompt_text: promptText,
    prompt_lang: promptLang,
    text_split_method: 'cut5',
    batch_size: 1,
    media_type: 'wav',
    streaming_mode: false,
    use_cuda_graph: false,
    parallel_infer: false,
    use_flash_attention: false,
    speed_factor: speedFactor,
    seed: -1,
  };
}

/**
 * 合成一段。
 * 短参数用 GET（方案原文要求）；URL 太长时改用 POST JSON，
 * 避免 300–500 字的中文段把请求行撑爆。
 * @returns {Promise<{buffer: Buffer, method: 'GET'|'POST', contentType: string}>}
 */
export async function gptTts(cfg, {
  text,
  refAudioPath,
  promptText,
  textLang = 'zh',
  promptLang = 'zh',
  speedFactor = 1,
  timeoutMs = 1800000,
  signal,
} = {}) {
  if (!text || !String(text).trim()) throw new GptError('tts 文本为空', 'GPT_EMPTY_TEXT');
  if (!refAudioPath) throw new GptError('缺少参考音频 refAudio', 'GPT_NO_REF_AUDIO');
  if (!String(promptText || '').trim()) {
    throw new GptError('prompt_text 不能为空：必须传 ref.txt 的完整内容', 'GPT_NO_REF_TEXT');
  }

  const params = ttsParams(cfg, { text, refAudioPath, promptText, textLang, promptLang, speedFactor });
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    query.append(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const getUrl = `${gptBase(cfg)}/tts?${query.toString()}`;
  // 经验阈值：h11 对请求行有上限，中文 URL 编码后一字约 9 字符
  const useGet = getUrl.length <= 6000;

  let response;
  try {
    response = await fetch(useGet ? getUrl : `${gptBase(cfg)}/tts`, {
      method: useGet ? 'GET' : 'POST',
      headers: useGet ? undefined : { 'content-type': 'application/json' },
      body: useGet ? undefined : JSON.stringify(params),
      signal: composeSignal(signal, timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new GptError(`GPT 合成超时（${Math.round(timeoutMs / 1000)}s）`, 'GPT_TIMEOUT');
    }
    if (error?.name === 'AbortError') {
      throw new GptError('GPT 合成被取消（服务端可能仍在跑完当前段）', 'GPT_ABORTED');
    }
    throw new GptError(`连不上 GPT-SoVITS（${gptBase(cfg)}）：${error.message}`, 'GPT_UNREACHABLE');
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.startsWith('audio/')) {
    const detail = await errorBody(response);
    throw new GptError(
      `GPT 合成失败：HTTP ${response.status} ${contentType || '（无 content-type）'}\n${detail}`,
      'GPT_TTS_FAILED',
    );
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 512) throw new GptError(`GPT 返回的音频太小（${buffer.length} B）`, 'GPT_EMPTY_OUTPUT');
  return { buffer, method: useGet ? 'GET' : 'POST', contentType };
}

async function callSetter(cfg, endpoint, weightsPath, { timeoutMs = 600000, signal } = {}) {
  if (!weightsPath) throw new GptError(`${endpoint} 需要 weights_path`, 'GPT_NO_WEIGHTS');
  const url = `${gptBase(cfg)}/${endpoint}?weights_path=${encodeURIComponent(weightsPath)}`;
  let response;
  try {
    response = await fetch(url, { signal: composeSignal(signal, timeoutMs) });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new GptError(`切换 ${endpoint} 超时（${Math.round(timeoutMs / 1000)}s）`, 'GPT_SET_TIMEOUT');
    }
    throw new GptError(`连不上 GPT-SoVITS：${error.message}`, 'GPT_UNREACHABLE');
  }
  if (!response.ok) {
    throw new GptError(`切换 ${endpoint} 失败：HTTP ${response.status} ${await errorBody(response)}`, 'GPT_SET_FAILED');
  }
  return response.json().catch(() => ({}));
}

export async function setGptWeights(cfg, weightsPath, options = {}) {
  return callSetter(cfg, 'set_gpt_weights', weightsPath, options);
}

export async function setSovitsWeights(cfg, weightsPath, options = {}) {
  return callSetter(cfg, 'set_sovits_weights', weightsPath, options);
}

/** 给日志用的短路径。 */
export function shortName(file) {
  return path.basename(String(file || ''));
}
