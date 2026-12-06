import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  buildSynthesizeCacheKey,
  estimateSynthesizeSeconds,
  mergeRvcVoiceParams,
  profileLoadKey,
} from '../lib/orchestrator.js';
import { cleanup, seedVoiceFiles, tempRoot, testConfig, touch } from './helpers.mjs';

function setup(overrides = {}) {
  const root = tempRoot();
  const { cfg } = testConfig(root, overrides);
  seedVoiceFiles(cfg);
  return { root, cfg };
}

// ---------------------------------------------------------------------------
// 3.2 per-voice 参数：传了用传的，没传保留旧值，再退全局
// ---------------------------------------------------------------------------

test('3.2 注册时传 pitch/indexRate 就用传的值', () => {
  const { root, cfg } = setup();
  const merged = mergeRvcVoiceParams({ args: { pitch: 5, indexRate: 0.5 }, existing: null, cfg });
  assert.equal(merged.pitch, 5);
  assert.equal(merged.indexRate, 0.5);
  assert.equal(merged.protect, cfg.rvc.protect);
  assert.equal(merged.rmsMixRate, cfg.rvc.rmsMixRate);
  assert.equal(merged.f0Method, cfg.rvc.f0Method);
  cleanup(root);
});

test('3.2 再注册同名且不传参数时，旧值保持不变', () => {
  const { root, cfg } = setup();
  const first = mergeRvcVoiceParams({ args: { pitch: 5, indexRate: 0.5, protect: 0.2 }, existing: null, cfg });
  const entry = { engine: 'rvc', name: 'x', rvc: { model: 'x', ...first } };
  const second = mergeRvcVoiceParams({ args: { name: 'x' }, existing: entry, cfg });
  assert.deepEqual(second, first, '不传参数不能把用户调好的值冲掉');
  cleanup(root);
});

test('3.2 只改一个参数时，其它保持不变', () => {
  const { root, cfg } = setup();
  const existing = { engine: 'rvc', rvc: { model: 'x', pitch: 5, indexRate: 0.5, protect: 0.2, rmsMixRate: 0.3, f0Method: 'rmvpe' } };
  const merged = mergeRvcVoiceParams({ args: { indexRate: 0.9 }, existing, cfg });
  assert.equal(merged.indexRate, 0.9);
  assert.equal(merged.pitch, 5);
  assert.equal(merged.protect, 0.2);
  cleanup(root);
});

test('3.2 参数越界/为空都报可读错误', () => {
  const { root, cfg } = setup();
  assert.throws(() => mergeRvcVoiceParams({ args: { pitch: 99 }, existing: null, cfg }), /pitch/);
  assert.throws(() => mergeRvcVoiceParams({ args: { indexRate: 2 }, existing: null, cfg }), /indexRate/);
  assert.throws(() => mergeRvcVoiceParams({ args: { protect: 0.9 }, existing: null, cfg }), /protect/);
  assert.throws(() => mergeRvcVoiceParams({ args: { f0Method: '  ' }, existing: null, cfg }), /f0Method/);
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 5.1 缓存键必须包含 Edge 配置
// ---------------------------------------------------------------------------

const baseKeyArgs = (cfg, extra = {}) => ({
  cfg,
  voiceId: 'yu01',
  params: { model: 'yu01', f0Method: 'rmvpe', indexRate: 0.75, protect: 0.33, rmsMixRate: 0.25, sid: 0 },
  modelFile: path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'yu01.pth'),
  indexFile: null,
  text: '你好，我是大肥鱼。',
  pitch: 0,
  speed: 1,
  format: 'wav',
  ...extra,
});

test('5.1 同文本换了 Edge 音色 → 缓存键不同', () => {
  const { root, cfg } = setup();
  const a = buildSynthesizeCacheKey(baseKeyArgs(cfg));
  const withOtherVoice = {
    ...cfg,
    edge: { ...cfg.edge, voice: 'zh-CN-YunxiNeural' },
  };
  const b = buildSynthesizeCacheKey(baseKeyArgs(cfg, { cfg: withOtherVoice }));
  assert.notEqual(a, b, '换了 Edge 音色必须算不同产物');
  cleanup(root);
});

test('5.1 同文本换了 Edge 基础语速 → 缓存键不同', () => {
  const { root, cfg } = setup();
  const a = buildSynthesizeCacheKey(baseKeyArgs(cfg));
  const slower = { ...cfg, edge: { ...cfg.edge, rate: '-20%' } };
  const b = buildSynthesizeCacheKey(baseKeyArgs(cfg, { cfg: slower }));
  assert.notEqual(a, b);
  cleanup(root);
});

test('5.1 输入完全相同时缓存键稳定', () => {
  const { root, cfg } = setup();
  const a = buildSynthesizeCacheKey(baseKeyArgs(cfg));
  const b = buildSynthesizeCacheKey(baseKeyArgs(cfg));
  assert.equal(a, b);
  assert.equal(a.length, 64);
  cleanup(root);
});

test('5.1 文本 / pitch / format 变化都会改键', () => {
  const { root, cfg } = setup();
  const base = buildSynthesizeCacheKey(baseKeyArgs(cfg));
  assert.notEqual(base, buildSynthesizeCacheKey(baseKeyArgs(cfg, { text: '你好' })));
  assert.notEqual(base, buildSynthesizeCacheKey(baseKeyArgs(cfg, { pitch: 2 })));
  assert.notEqual(base, buildSynthesizeCacheKey(baseKeyArgs(cfg, { format: 'mp3' })));
  cleanup(root);
});

test('5.8 长文本估算与实测同量级', () => {
  assert.equal(estimateSynthesizeSeconds(9), 12);
  assert.equal(estimateSynthesizeSeconds(504), 235);
  assert.ok(estimateSynthesizeSeconds(348) > 150);
});

test('5.8 GPT 的估算用更高的固定开销', () => {
  assert.equal(estimateSynthesizeSeconds(11, 'gpt'), 26);
  assert.ok(estimateSynthesizeSeconds(11, 'gpt') > estimateSynthesizeSeconds(11, 'rvc'));
});

// ---------------------------------------------------------------------------
// 2.3 同一个 profile 换了权重必须重载
// ---------------------------------------------------------------------------

test('2.3 profile 指纹包含 id 与两个权重的 stamp', () => {
  const { root, cfg } = setup();
  const gptWeights = path.join(cfg.gpt.root, 'GPT_weights', 'yu_kaiyuan3-e15.ckpt');
  const sovitsWeights = path.join(cfg.gpt.root, 'SoVITS_weights', 'yu_kaiyuan3_e5_s690_l32.pth');
  const base = profileLoadKey({ id: 'yu01-gpt', gptWeights, sovitsWeights });
  assert.match(base, /^yu01-gpt\|/);
  // 同一个 id、文件没变 → 键一致（不会重复加载）
  assert.equal(base, profileLoadKey({ id: 'yu01-gpt', gptWeights, sovitsWeights }));
  // id 变了
  assert.notEqual(base, profileLoadKey({ id: 'other', gptWeights, sovitsWeights }));
  // GPT 权重变了（同 id）
  const biggerGpt = touch(gptWeights, 'x'.repeat(64));
  assert.notEqual(base, profileLoadKey({ id: 'yu01-gpt', gptWeights: biggerGpt, sovitsWeights }));
  cleanup(root);
});

test('2.3 只换 SoVITS 权重也会让指纹变化', () => {
  const { root, cfg } = setup();
  const gptWeights = path.join(cfg.gpt.root, 'GPT_weights', 'yu_kaiyuan3-e15.ckpt');
  const sovitsWeights = path.join(cfg.gpt.root, 'SoVITS_weights', 'yu_kaiyuan3_e5_s690_l32.pth');
  const base = profileLoadKey({ id: 'yu01-gpt', gptWeights, sovitsWeights });
  touch(sovitsWeights, 'y'.repeat(32));
  assert.notEqual(base, profileLoadKey({ id: 'yu01-gpt', gptWeights, sovitsWeights }));
  cleanup(root);
});

test('2.3 权重文件缺失时指纹是 missing，不会和正常值混淆', () => {
  const { root, cfg } = setup();
  const gptWeights = path.join(cfg.gpt.root, 'GPT_weights', 'nope.ckpt');
  const sovitsWeights = path.join(cfg.gpt.root, 'SoVITS_weights', 'nope.pth');
  const key = profileLoadKey({ id: 'x', gptWeights, sovitsWeights });
  assert.match(key, /missing\|missing$/);
  cleanup(root);
});
