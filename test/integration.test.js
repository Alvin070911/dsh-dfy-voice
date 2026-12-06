import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { loadConfig, ensureDirs } from '../lib/config.js';
import { SidecarManager } from '../lib/services.js';
import { createOrchestrator } from '../lib/orchestrator.js';
import { detectSilence, measureVolume, probeAudio } from '../lib/audio.js';

// 集成测试会真的起 sidecar、真的合成，默认关闭：
//   $env:DFY_INTEGRATION='1'                      # 默认只跑 rvc 快速档
//   $env:DFY_INTEGRATION='1'; $env:DFY_SCOPE='gpt'
//   $env:DFY_INTEGRATION='1'; $env:DFY_SCOPE='full'   # 再加长文本多段
const enabled = process.env.DFY_INTEGRATION === '1';
const scope = String(process.env.DFY_SCOPE || 'rvc').toLowerCase();
if (enabled && !['rvc', 'gpt', 'full'].includes(scope)) {
  throw new Error(`DFY_SCOPE 只能是 rvc / gpt / full，实际是 ${scope}`);
}
const runRvc = enabled && (scope === 'rvc' || scope === 'full');
const runGpt = enabled && (scope === 'gpt' || scope === 'full');
const runFull = enabled && scope === 'full';

const offReason = enabled ? `DFY_SCOPE=${scope} 不含这一档` : '设置 DFY_INTEGRATION=1 才跑（会启动模型）';
const rvcOptions = runRvc ? {} : { skip: offReason };
const gptOptions = runGpt ? {} : { skip: offReason };
const fullOptions = runFull ? {} : { skip: offReason };

const cfg = loadConfig({});
ensureDirs(cfg);
const manager = new SidecarManager(cfg);
const orchestrator = createOrchestrator({ cfg, manager });

test.after(async () => {
  await manager.dispose();
});

function assertWave(file) {
  assert.ok(existsSync(file), `输出文件不存在：${file}`);
  const buffer = readFileSync(file);
  assert.equal(buffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(buffer.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.ok(buffer.length > 50 * 1024, `文件太小：${buffer.length} B`);
  assert.ok(statSync(file).size > 50 * 1024);
  return buffer;
}

test('集成：RVC 合成短句（40 kHz）', rvcOptions, async () => {
  const result = await orchestrator.dispatch('synthesize', { text: '你好，我是大肥鱼。', mode: 'rvc' }, {});
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'rvc');
  assert.equal(result.voice, 'yu01');
  assertWave(result.file);

  const info = await probeAudio(cfg, result.file);
  assert.equal(info.sampleRate, 40000);
  assert.equal(info.channels, 1);
  assert.ok(info.duration >= 1 && info.duration <= 15, `时长异常：${info.duration}`);

  const volume = await measureVolume(cfg, result.file);
  assert.ok(volume.meanDb > -40, `像静音：mean ${volume.meanDb} dB`);
  assert.ok(volume.maxDb < 0, `削顶：max ${volume.maxDb} dB`);
});

test('集成：第二次相同请求命中缓存（<1 秒）', rvcOptions, async () => {
  await orchestrator.dispatch('synthesize', { text: '你好，我是大肥鱼。', mode: 'rvc' }, {});
  const started = Date.now();
  const result = await orchestrator.dispatch('synthesize', { text: '你好，我是大肥鱼。', mode: 'rvc' }, {});
  const elapsed = (Date.now() - started) / 1000;
  assert.equal(result.cached, true);
  assert.ok(elapsed < 1, `缓存命中不该超过 1 秒，实际 ${elapsed}s`);
});

test('集成：convert 把外部音频变成 yu01', rvcOptions, async () => {
  const sample = path.join(cfg.rvc.studioRoot, 'assets', 'samples', 'demo_zh_4s.wav');
  assert.ok(existsSync(sample), 'Studio 示例音频不存在');
  const result = await orchestrator.dispatch('convert', { audioPath: sample }, {});
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'convert');
  const info = await probeAudio(cfg, result.file);
  assert.equal(info.sampleRate, 40000);
});

test('集成：voices 至少列出 yu01 与 yu01-gpt', rvcOptions, async () => {
  const listing = await orchestrator.dispatch('voices', {}, {});
  const ids = listing.voices.map((voice) => voice.id);
  assert.ok(ids.includes('yu01'));
  assert.ok(ids.includes('yu01-gpt'));
  assert.equal(listing.defaults.rvc, 'yu01');
  assert.equal(listing.defaults.gpt, 'yu01-gpt');
});

test('集成：未知音色报 VOICE_NOT_FOUND', rvcOptions, async () => {
  await assert.rejects(
    () => orchestrator.dispatch('synthesize', { text: '你好', mode: 'rvc', voice: 'definitely-not-here' }, {}),
    (error) => error.code === 'VOICE_NOT_FOUND',
  );
});

test('集成：GPT 合成短句输出 48 kHz', gptOptions, async () => {
  const result = await orchestrator.dispatch('synthesize', { text: '你好，我是大肥鱼。', mode: 'gpt' }, {});
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'gpt');
  assertWave(result.file);

  const info = await probeAudio(cfg, result.file);
  assert.equal(info.sampleRate, 48000);
  assert.ok(info.duration >= 1 && info.duration <= 15);
  const volume = await measureVolume(cfg, result.file);
  assert.ok(volume.meanDb > -40);
});

test('集成：GPT 转 MP3（44.1 kHz / 192k）', gptOptions, async () => {
  const result = await orchestrator.dispatch('synthesize', { text: '这一句用来验证 MP3 输出。', mode: 'gpt', format: 'mp3' }, {});
  assert.ok(result.mp3, '没有 mp3 产物');
  const wavInfo = await probeAudio(cfg, result.file);
  const mp3Info = await probeAudio(cfg, result.mp3);
  assert.equal(wavInfo.sampleRate, 48000);
  assert.equal(mp3Info.codec, 'mp3');
  assert.equal(mp3Info.sampleRate, 44100);
});

test('集成：长文本多段拼接没有额外空洞', fullOptions, async () => {
  const text = '早上的风有点凉，我泡了一杯茶，坐在窗边看楼下的人来来往往。'.repeat(12);
  const result = await orchestrator.dispatch('synthesize', { text, mode: 'rvc' }, {});
  assert.equal(result.chunks, 2);
  const info = await probeAudio(cfg, result.file);
  const sum = result.segmentDurations.reduce((total, value) => total + (value || 0), 0);
  assert.ok(Math.abs(sum - info.duration) < 0.1, `拼接时长 ${info.duration} 与分段之和 ${sum} 不一致`);

  const silence = await detectSilence(cfg, result.file, { thresholdDb: -45, minSec: 0.4 });
  assert.ok(silence.maxGap < 1.0, `有异常长的静音：${silence.maxGap}s`);
});
