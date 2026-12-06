import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_GPT_VOICE,
  DEFAULT_RVC_VOICE,
  VoiceError,
  ensureRegistry,
  findIndexFile,
  listVoices,
  readRegistry,
  resolveVoice,
  resolveVoicePath,
  seedRegistry,
  validateRegistry,
  writeRegistry,
} from '../lib/voices.js';
import { cleanup, seedVoiceFiles, tempRoot, testConfig, touch } from './helpers.mjs';

function setup() {
  const root = tempRoot();
  const { cfg } = testConfig(root);
  seedVoiceFiles(cfg);
  const { registry } = ensureRegistry(cfg);
  return { root, cfg, registry };
}

test('首次运行写出默认注册表：yu01 + yu01-gpt', () => {
  const { root, cfg, registry } = setup();
  assert.ok(existsSync(cfg.rvc.voicesFile));
  assert.deepEqual(registry.defaults, { rvc: DEFAULT_RVC_VOICE, gpt: DEFAULT_GPT_VOICE });
  assert.equal(registry.voices[DEFAULT_RVC_VOICE].engine, 'rvc');
  assert.equal(registry.voices[DEFAULT_GPT_VOICE].engine, 'gpt');
  assert.equal(registry.voices[DEFAULT_GPT_VOICE].gpt.version, 'v5turbo');
  cleanup(root);
});

test('默认 GPT profile 的参考音频放在 voices/<id>/ 下', () => {
  const { root, cfg, registry } = setup();
  const refAudio = resolveVoicePath(cfg, registry.voices[DEFAULT_GPT_VOICE].gpt.refAudio);
  assert.equal(path.dirname(refAudio), path.join(cfg.voicesDir, DEFAULT_GPT_VOICE));
  cleanup(root);
});

test('注册表坏了要报 REGISTRY_CORRUPT，而不是静默重建', () => {
  const { root, cfg } = setup();
  writeFileSync(cfg.rvc.voicesFile, JSON.stringify({ version: 1, defaults: {}, voices: {} }));
  assert.throws(() => readRegistry(cfg.rvc.voicesFile), (error) => {
    assert.equal(error.code, 'REGISTRY_CORRUPT');
    return true;
  });
  cleanup(root);
});

test('validateRegistry 抓出版本与必填项问题', () => {
  const ready = { version: 1, defaults: { rvc: 'a', gpt: 'b' }, voices: { a: { engine: 'rvc', rvc: { model: 'a' } }, b: { engine: 'gpt', gpt: { version: 'v2Pro' } } } };
  const errors = validateRegistry(ready);
  assert.ok(errors.some((text) => text.includes('version 只支持')));
  assert.ok(errors.some((text) => text.includes('gptWeights')));
});

test('listVoices 合并注册表与 Studio 实际模型', () => {
  const { root, cfg, registry } = setup();
  const listing = listVoices(cfg, {
    registry,
    studioModels: [{ id: 'yu01', has_index: true, speakers: 109 }],
  });
  const yu01 = listing.voices.find((voice) => voice.id === 'yu01');
  assert.equal(yu01.available, true);
  assert.equal(yu01.details.source, 'studio');
  assert.equal(yu01.details.hasIndex, true);
  assert.equal(yu01.details.speakerCount, 109);
  assert.deepEqual(listing.defaults, { rvc: 'yu01', gpt: 'yu01-gpt' });
  cleanup(root);
});

test('Studio 里多出来的模型也能当音色用（implicit）', () => {
  const { root, cfg, registry } = setup();
  const listing = listVoices(cfg, { registry, studioModels: [{ id: 'yu01' }, { id: 'another-model' }] });
  const extra = listing.voices.find((voice) => voice.id === 'another-model');
  assert.ok(extra);
  assert.equal(extra.implicit, true);
  assert.equal(extra.available, true);
  cleanup(root);
});

test('默认音色不可用时回退到第一个可用音色并给 warning', () => {
  const { root, cfg, registry } = setup();
  unlinkSync(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'yu01.pth'));
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'second.pth'));
  registry.voices.second = { engine: 'rvc', name: '二号', rvc: { model: 'second' } };
  const listing = listVoices(cfg, { registry, studioModels: [] });
  assert.equal(listing.defaults.rvc, 'second');
  assert.ok(listing.warnings.some((text) => text.includes('回退到 second')));
  cleanup(root);
});

test('GPT profile 缺参考音频时 available=false 并说明原因', () => {
  const { root, cfg, registry } = setup();
  const refText = resolveVoicePath(cfg, registry.voices[DEFAULT_GPT_VOICE].gpt.refText);
  unlinkSync(refText);
  const listing = listVoices(cfg, { registry });
  const voice = listing.voices.find((item) => item.id === DEFAULT_GPT_VOICE);
  assert.equal(voice.available, false);
  assert.match(voice.details.reason, /refText/);
  cleanup(root);
});

test('GPT profile 与 Studio 模型同名时报重复 id', () => {
  const { root, cfg, registry } = setup();
  registry.voices['clash'] = {
    engine: 'gpt',
    name: '撞名',
    gpt: {
      version: 'v5turbo',
      gptWeights: 'GPT_weights/yu_kaiyuan3-e15.ckpt',
      sovitsWeights: 'SoVITS_weights/yu_kaiyuan3_e5_s690_l32.pth',
      refAudio: registry.voices[DEFAULT_GPT_VOICE].gpt.refAudio,
      refText: registry.voices[DEFAULT_GPT_VOICE].gpt.refText,
    },
  };
  assert.throws(() => listVoices(cfg, { registry, studioModels: [{ id: 'clash' }] }), (error) => {
    assert.ok(error instanceof VoiceError);
    assert.equal(error.code, 'VOICE_DUPLICATE_ID');
    return true;
  });
  cleanup(root);
});

test('resolveVoice：默认、显式、跨引擎、未知', () => {
  const { root, cfg, registry } = setup();
  assert.equal(resolveVoice(cfg, { mode: 'rvc', registry }).id, 'yu01');
  assert.equal(resolveVoice(cfg, { mode: 'gpt', registry }).id, 'yu01-gpt');
  assert.equal(resolveVoice(cfg, { mode: 'rvc', voice: 'yu01', registry }).id, 'yu01');
  assert.throws(() => resolveVoice(cfg, { mode: 'gpt', voice: 'yu01', registry }), (error) => {
    assert.equal(error.code, 'VOICE_ENGINE_MISMATCH');
    return true;
  });
  assert.throws(() => resolveVoice(cfg, { mode: 'rvc', voice: 'ghost', registry }), (error) => {
    assert.equal(error.code, 'VOICE_NOT_FOUND');
    assert.match(error.message, /yu01/);
    return true;
  });
  cleanup(root);
});

test('resolveVoicePath：相对路径按 GPT 根目录解析', () => {
  const { root, cfg } = setup();
  const resolved = resolveVoicePath(cfg, 'GPT_weights/a.ckpt');
  assert.equal(resolved, path.join(cfg.gpt.root, 'GPT_weights', 'a.ckpt'));
  const absolute = resolveVoicePath(cfg, 'C:/x/y.ckpt');
  assert.equal(absolute, path.normalize('C:/x/y.ckpt'));
  cleanup(root);
});

test('writeRegistry 拒绝写不合法的注册表', () => {
  const { root, cfg } = setup();
  const broken = seedRegistry(cfg);
  broken.voices[DEFAULT_GPT_VOICE].gpt.version = 'v2';
  assert.throws(() => writeRegistry(cfg.rvc.voicesFile, broken), VoiceError);
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 2.2 hasIndex 不能对用户撒谎
// ---------------------------------------------------------------------------

test('2.2 Studio 未运行时静态扫到 rvc/logs 下的索引', () => {
  const { root, cfg, registry } = setup();
  const indexFile = touch(path.join(cfg.rvc.studioRoot, 'rvc', 'logs', 'yu01_added_IVF902_Flat_nprobe_4_yu01_v2.index'));
  const listing = listVoices(cfg, { registry });
  const yu01 = listing.voices.find((voice) => voice.id === 'yu01');
  assert.equal(yu01.details.hasIndex, true, '磁盘上明明有索引');
  assert.equal(yu01.details.indexFile, indexFile);
  assert.ok(existsSync(yu01.details.indexFile));
  assert.equal(yu01.details.indexRateEffective, 0.75);
  assert.equal(yu01.details.source, 'weights-dir');
  assert.equal(yu01.details.speakerCountKnown, false);
  assert.match(yu01.details.speakerCountNote, /Studio 未运行/);
  cleanup(root);
});

test('2.2 Studio 未运行时也能从 rvc/assets/indices 找到索引', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'indices', 'yu01.index'));
  const listing = listVoices(cfg, { registry });
  const yu01 = listing.voices.find((voice) => voice.id === 'yu01');
  assert.equal(yu01.details.hasIndex, true);
  assert.match(yu01.details.indexFile, /assets[\\/]indices/);
  cleanup(root);
});

test('2.2 没有任何索引文件时 hasIndex 才是 false', () => {
  const { root, cfg, registry } = setup();
  const listing = listVoices(cfg, { registry });
  const yu01 = listing.voices.find((voice) => voice.id === 'yu01');
  assert.equal(yu01.details.hasIndex, false);
  assert.equal(yu01.details.indexFile, null);
  assert.equal(yu01.details.indexRateEffective, 0);
  cleanup(root);
});

test('2.2 Studio 在跑时以 /api/v1/models 为准', () => {
  const { root, cfg, registry } = setup();
  // 磁盘上没有 index，但 Studio 说有——以 Studio 为准
  const listing = listVoices(cfg, {
    registry,
    studioModels: [{ id: 'yu01', has_index: true, default_index: 'C:/fake/studio.index', speakers: 109 }],
  });
  const yu01 = listing.voices.find((voice) => voice.id === 'yu01');
  assert.equal(yu01.details.hasIndex, true);
  assert.equal(yu01.details.indexFile, 'C:/fake/studio.index');
  assert.equal(yu01.details.source, 'studio');
  assert.equal(yu01.details.speakerCount, 109);
  assert.equal(yu01.details.speakerCountKnown, true);
  assert.equal(yu01.details.speakerCountNote, undefined);
  cleanup(root);
});

test('2.2 找不到索引但模型路径不匹配时不会误报', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'logs', 'someone_else.index'));
  const listing = listVoices(cfg, { registry });
  const yu01 = listing.voices.find((voice) => voice.id === 'yu01');
  assert.equal(yu01.details.hasIndex, false);
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 3.1 implicit 音色必须真的能用
// ---------------------------------------------------------------------------

test('3.1 Studio 权重目录里多出来的模型可以直接合成（不再 VOICE_NOT_FOUND）', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'extra.pth'));
  const resolved = resolveVoice(cfg, { mode: 'rvc', voice: 'extra', registry });
  assert.equal(resolved.id, 'extra');
  assert.equal(resolved.implicit, true);
  assert.equal(resolved.entry.engine, 'rvc');
  assert.equal(resolved.entry.rvc.model, 'extra');
  // 用全局默认参数
  assert.equal(resolved.entry.rvc.indexRate, cfg.rvc.indexRate);
  assert.equal(resolved.entry.rvc.f0Method, cfg.rvc.f0Method);
  cleanup(root);
});

test('3.1 完全不存在的音色仍然报 VOICE_NOT_FOUND，并列出可用项', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'extra.pth'));
  assert.throws(() => resolveVoice(cfg, { mode: 'rvc', voice: 'ghost', registry }), (error) => {
    assert.equal(error.code, 'VOICE_NOT_FOUND');
    assert.match(error.message, /yu01/);
    assert.match(error.message, /extra/, 'implicit 模型也要出现在候选里');
    return true;
  });
  cleanup(root);
});

test('3.1 implicit 音色大小写不敏感', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'Extra.pth'));
  const resolved = resolveVoice(cfg, { mode: 'rvc', voice: 'extra', registry });
  assert.equal(resolved.implicit, true);
  cleanup(root);
});

test('3.1 GPT 模式不会把 RVC 模型当音色', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'extra.pth'));
  assert.throws(() => resolveVoice(cfg, { mode: 'gpt', voice: 'extra', registry }), (error) => {
    assert.equal(error.code, 'VOICE_NOT_FOUND');
    return true;
  });
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 5.5 implicit 音色的 hasIndex 也要是真的
// ---------------------------------------------------------------------------

test('5.5 implicit 音色带索引时 hasIndex 为 true', () => {
  const { root, cfg, registry } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'extra.pth'));
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'logs', 'extra_added_IVF.index'));
  const listing = listVoices(cfg, { registry });
  const extra = listing.voices.find((voice) => voice.id === 'extra');
  assert.equal(extra.implicit, true);
  assert.equal(extra.details.hasIndex, true);
  assert.match(extra.details.indexFile, /extra_added_IVF\.index$/);
  assert.equal(extra.details.indexRateEffective, cfg.rvc.indexRate);
  cleanup(root);
});

test('5.4 索引前缀匹配要有边界（yu0 不命中 yu01 的索引）', () => {
  const { root, cfg } = setup();
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'logs', 'yu01_added_IVF902.index'));
  assert.equal(findIndexFile(cfg, 'yu0'), null);
  assert.ok(findIndexFile(cfg, 'yu01'));
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'logs', 'yu01x.index'));
  assert.ok(findIndexFile(cfg, 'yu01x'));
  assert.equal(findIndexFile(cfg, 'yu01xx'), null);
  cleanup(root);
});
