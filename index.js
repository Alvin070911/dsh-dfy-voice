// dsh-voice-studio · DSH 工具入口
//
// 一个工具 voice_studio，两个本地推理后端：
//   rvc（默认，快）：文字 → Edge TTS 干声 → YuVoice Studio /api/v1/convert → default 音色
//   gpt（质量优先，CPU 慢）：文字 → GPT-SoVITS v5turbo /tts
//   convert：本地音频 → RVC 纯变声（唱歌 / 配音）

import { loadConfig, ensureDirs, USER_CONFIG_PATH } from './lib/config.js';
import { SidecarManager } from './lib/services.js';
import { createOrchestrator, ATTRIBUTION } from './lib/orchestrator.js';
import { ensureRegistry } from './lib/voices.js';
import { ConfigError } from './lib/config.js';
import { registerDfyRoutes } from './lib/routes.js';

export const name = 'dsh-voice-studio';
export const inject = ['tools'];

const TOOL_NAME = 'voice_studio';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['synthesize', 'convert', 'cover', 'remote_speak', 'remote_convert', 'remote_sing', 'voices', 'register_voice', 'status', 'prepare_reference'],
      description: '要做什么。voices/status 只读；synthesize 本地文字转语音；convert 本地音频变声；cover 做翻唱（UVR 伴奏分离 → RVC 人声换音色 → 混音）；remote_speak / remote_convert / remote_sing 调用配置好的远程语音服务；register_voice 注册新音色；prepare_reference 为某个 RVC 音色生成 GPT 参考音频。',
    },
    text: {
      type: 'string',
      description: 'synthesize 必填，1–2000 字。按句切段，可放心传整段中文、英文或日文。',
    },
    language: {
      type: 'string',
      enum: ['zh', 'en', 'ja'],
      description: 'synthesize 用：文本语言。zh=中文，en=English，ja=日本語；默认 zh。RVC 会选对应语言的 Edge 干声，GPT 会传对应 text_lang。',
    },
    mode: {
      type: 'string',
      enum: ['rvc', 'gpt'],
      description: 'rvc=默认，快，日常短句；gpt=质量优先但 CPU 慢（空载约 8–12 秒/请求，机器忙时 25–35 秒；冷启约 35 秒到端口、78 秒出第一句）。省略用配置里的默认模式。',
    },
    voice: {
      type: 'string',
      description: '音色 id。省略时用该模式的默认音色；用 voices 动作查看可选 id。音色必须属于所选 mode 的引擎。',
    },
    audioPath: {
      type: 'string',
      description: 'convert / cover 必填：本地音频绝对路径，必须在工作区或 ~/.dsh/voice-studio 之下。支持 wav/mp3/flac/m4a 等 ffmpeg 能解的格式。',
    },
    engine: {
      type: 'string',
      enum: ['rvc', 'gpt'],
      description: 'register_voice 必填：这个音色属于哪个引擎。',
    },
    id: {
      type: 'string',
      description: 'register_voice 必填：唯一音色 id（字母数字下划线短横线）。',
    },
    name: {
      type: 'string',
      description: 'register_voice 可选：给人看的名字。省略就用 id。',
    },
    pth: {
      type: 'string',
      description: 'RVC 音色：标准 RVC .pth 文件路径（必填）。',
    },
    index: {
      type: 'string',
      description: 'RVC 音色：可选的 .index 检索文件路径。没有索引也能跑，只是 index_rate 效果弱。',
    },
    gptWeights: {
      type: 'string',
      description: 'GPT 音色：GPT 权重 .ckpt 路径（必填）。',
    },
    sovitsWeights: {
      type: 'string',
      description: 'GPT 音色：SoVITS 权重 .pth 路径（必填）。',
    },
    version: {
      type: 'string',
      enum: ['v5turbo', 'v5dev', 'v2ProPlus'],
      description: 'GPT 音色版本。支持 v5turbo / v5dev / v2ProPlus；v2ProPlus 需要 s1v3 + s2Gv2ProPlus 底座。',
    },
    refAudio: {
      type: 'string',
      description: 'GPT 音色：3–15 秒干净干声参考音频（必填）。不要带伴奏、混响、背景音乐。',
    },
    refText: {
      type: 'string',
      description: 'GPT 音色：参考音频的逐字文本，必须与音频内容完全一致（必填）。',
    },
    copy: {
      type: 'boolean',
      description: 'register_voice 是否把文件复制到托管目录，默认 true。',
    },
    pitch: {
      type: 'integer',
      description: '变调半音，默认 0，范围 -24..24。男声素材转 default 可试 +5~+12，女声转低用负数。',
    },
    speed: {
      type: 'number',
      description: '语速倍率，默认 1，范围 0.5..2.0。',
    },
    format: {
      type: 'string',
      enum: ['wav', 'mp3'],
      description: '输出格式，默认 wav。mp3 是 192k。',
    },
    force: {
      type: 'boolean',
      description: '跳过缓存；register_voice 时允许覆盖同名音色。',
    },
    style: {
      type: 'string',
      description: 'remote_speak 用：远程服务提供的说话风格 id（如 cute / gentle，具体以远程 capabilities 为准）。',
    },
    scorePath: {
      type: 'string',
      description: 'remote_sing 必填：本地 .mid/.midi/.abc 主旋律文件路径。',
    },
    lyrics: {
      type: 'string',
      description: 'remote_sing 用：按音符顺序排列的歌词；内嵌歌词的 MIDI 可省略。一字多音用 _。',
    },
    transpose: {
      type: 'integer',
      description: 'remote_sing 用：移调半音 -24..24，默认 0。',
    },
    uvrModel: {
      type: 'string',
      description: 'cover 用：UVR5 分离模型 id，默认 HP2_all_vocals。可先 action=cover 之外用 /api 查，一般不用改。',
    },
    agg: {
      type: 'integer',
      description: 'cover 用：UVR 分离强度 0–20，默认 10；越大越激进。',
    },
    vocalGain: {
      type: 'number',
      description: 'cover 用：混音时人声音量 0–2，默认 1。',
    },
    instrumentalGain: {
      type: 'number',
      description: 'cover 用：混音时伴奏音量 0–2，默认 0.8。',
    },
  },
  required: ['action'],
};

// 只声明"出现时一定是这个类型"的字段。
// mp3 / duration / sampleRate / device 在缓存命中或缺数据时会是 null，
// 声明成 string/number 会被宿主判为 invalid output（实测踩过）。
// 其余字段走 additionalProperties，render 里本来就输出完整 JSON。
const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {
    ok: { type: 'boolean' },
    mode: { type: 'string' },
    engine: { type: 'string' },
    voice: { type: 'string' },
    voiceName: { type: 'string' },
    file: { type: 'string' },
    cached: { type: 'boolean' },
    warnings: { type: 'array', items: { type: 'string' } },
    attribution: { type: 'string' },
  },
};

const DESCRIPTION = [
  '用 默认音色 音色把文字变成语音，或把本地音频变成该音色。',
  'mode=rvc（默认，快，适合日常短句）：文字先走 Edge TTS 出声，再用 YuVoice Studio 转成 default 音色，输出 40 kHz WAV。',
  'mode=gpt（质量优先，但 CPU 很慢）：走 GPT-SoVITS v5turbo 直接合成，输出 48 kHz WAV；空载约 8–12 秒/请求，机器忙时 25–35 秒，首次请求更久。',
  'action=convert 用 RVC 做纯变声，适合唱歌或配音素材。',
  'action=cover 做翻唱：先用 UVR5 分出人声/伴奏，把人声换成配置的 RVC 音色，再和伴奏混音；需要较长时间。',
  'action=remote_speak / remote_convert / remote_sing 使用配置好的远程语音服务，支持说话、换声和按谱唱歌。',
  'voice 可以切换音色（先 action=voices 看有哪些）；省略则用该模式的默认音色。',
  '不承诺实时：一段 10 秒的话，RVC 大概 20–30 秒，GPT 更长。长文本会自动切段再拼接。',
  'gpt 模式切换音色要重新加载权重（CPU 上 1–3 分钟），第一次合成也明显更慢；同一音色不会重复加载。',
  `输出带 CC BY-NC-SA 4.0 署名与非商业限制：${ATTRIBUTION}`,
].join('\n');

export function apply(ctx, config) {
  let cfg;
  let manager;
  let orchestrator;
  let setupError = null;

  try {
    cfg = loadConfig(config, {
      // 测试/多实例时可用 VOICE_STUDIO_CONFIG 指定另一份用户配置
      userConfigFile: process.env.VOICE_STUDIO_CONFIG || USER_CONFIG_PATH,
    });
    ensureDirs(cfg);
    ensureRegistry(cfg);
    manager = new SidecarManager(cfg);
    manager.startIdleWatch();
    orchestrator = createOrchestrator({ cfg, manager });
    registerDfyRoutes(ctx, { cfg, orchestrator, attribution: ATTRIBUTION });
  } catch (error) {
    setupError = error instanceof ConfigError ? error : new Error(String(error?.message || error));
    ctx.logger?.error?.(`[dsh-voice-studio] 初始化失败：${setupError.message}`);
  }

  const execute = async (args = {}, exec = {}) => {
    if (setupError) throw setupError;
    exec.signal?.throwIfAborted();
    const action = String(args.action || '').trim();
    if (!action) throw new Error('action 必填：synthesize / convert / voices / register_voice / status / prepare_reference');
    const result = await orchestrator.dispatch(action, args, exec);
    exec.signal?.throwIfAborted();
    return result;
  };

  const register = () => {
    const tools = ctx.get?.('tools') ?? ctx.tools;
    if (!tools?.register) {
      ctx.logger?.warn?.('[dsh-voice-studio] tools 服务不可用，跳过注册');
      return undefined;
    }
    const dispose = tools.register({
      name: TOOL_NAME,
      description: DESCRIPTION,
      parameters: PARAMETERS,
      output: {
        schema: OUTPUT_SCHEMA,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value).slice(0, 26000) }],
      },
      timeoutMs: 1800000,
      isConcurrencySafe: () => false,
      execute,
    });
    return dispose;
  };

  const dispose = register();
  if (typeof dispose === 'function') ctx.effect(() => dispose);

  ctx.effect(() => () => {
    manager?.dispose().catch(() => {});
  });
}
