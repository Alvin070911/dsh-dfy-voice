#!/usr/bin/env node
// dsh-voice-studio · 只合成一句就退出的薄包装（给脚本/外部程序用）
//
//   node scripts/voice.mjs "你好，我是默认音色。"
//   node scripts/voice.mjs "你好" --mode gpt --format mp3
//
// 成功时 stdout 只打印输出文件路径，其余信息走 stderr，方便被别的脚本消费。

import { loadConfig, ensureDirs } from '../lib/config.js';
import { SidecarManager } from '../lib/services.js';
import { createOrchestrator } from '../lib/orchestrator.js';

const argv = process.argv.slice(2);
const text = argv.find((item) => !item.startsWith('--'));
const flag = (name, fallback = undefined) => {
  const index = argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = argv[index + 1];
  return value && !value.startsWith('--') ? value : true;
};

if (!text) {
  console.error('用法：node scripts/voice.mjs "要合成的文字" [--mode rvc|gpt] [--voice id] [--format wav|mp3] [--keep]');
  process.exit(2);
}

const cfg = loadConfig({});
ensureDirs(cfg);
const manager = new SidecarManager(cfg);
const orchestrator = createOrchestrator({ cfg, manager });

try {
  const result = await orchestrator.dispatch('synthesize', {
    text,
    mode: flag('mode'),
    voice: flag('voice'),
    format: flag('format'),
    pitch: flag('pitch'),
    speed: flag('speed'),
    force: flag('force') === true,
  }, {});
  console.error(JSON.stringify({
    mode: result.mode,
    voice: result.voice,
    duration: result.duration,
    sampleRate: result.sampleRate,
    elapsed: result.elapsed,
    cached: result.cached,
    warnings: result.warnings,
    attribution: result.attribution,
  }));
  process.stdout.write(`${flag('format') === 'mp3' && result.mp3 ? result.mp3 : result.file}\n`);
} catch (error) {
  console.error(`[${error.code || 'ERROR'}] ${error.message}`);
  process.exitCode = 1;
} finally {
  if (flag('keep') !== true) await manager.dispose();
}
