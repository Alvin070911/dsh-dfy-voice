import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { AudioError, isPathInside, resolveInputAudio } from '../lib/audio.js';
import { rateForSpeed } from '../lib/edge.js';
import { cleanup, tempRoot, testConfig, touch } from './helpers.mjs';

function setup() {
  const root = tempRoot();
  const { cfg } = testConfig(root);
  return { root, cfg };
}

test('isPathInside：不允许前缀混淆（C:\\a 不是 C:\\ab 的父目录）', () => {
  if (process.platform !== 'win32') return;
  assert.equal(isPathInside('C:\\a\\b.wav', 'C:\\a'), true);
  assert.equal(isPathInside('C:\\a', 'C:\\a'), true);
  assert.equal(isPathInside('C:\\ab\\c.wav', 'C:\\a'), false);
  assert.equal(isPathInside('D:\\a\\b.wav', 'C:\\a'), false);
});

test('resolveInputAudio：白名单内的文件通过', () => {
  const { root, cfg } = setup();
  const file = touch(path.join(root, 'clip.wav'), 'RIFF');
  const result = resolveInputAudio(cfg, file);
  assert.equal(result.file.toLowerCase(), file.toLowerCase());
  assert.ok(result.roots.length >= 1);
  cleanup(root);
});

test('resolveInputAudio：相对路径按当前目录解析', () => {
  const { root, cfg } = setup();
  const file = touch(path.join(root, 'clip.wav'), 'RIFF');
  const previous = process.cwd();
  process.chdir(root);
  try {
    const result = resolveInputAudio(cfg, 'clip.wav');
    assert.equal(path.basename(result.file), 'clip.wav');
  } finally {
    process.chdir(previous);
  }
  cleanup(root);
});

test('resolveInputAudio：白名单外拒绝并说明怎么加', () => {
  const { root, cfg } = setup();
  const outside = touch(path.join(tempRoot('dfy-outside-'), 'clip.wav'), 'RIFF');
  assert.throws(() => resolveInputAudio(cfg, outside), (error) => {
    assert.ok(error instanceof AudioError);
    assert.equal(error.code, 'INPUT_OUTSIDE_ROOTS');
    assert.match(error.message, /allowedInputRoots/);
    return true;
  });
  cleanup(root);
  cleanup(path.dirname(outside));
});

test('resolveInputAudio：UNC 路径直接拒绝', () => {
  const { root, cfg } = setup();
  assert.throws(() => resolveInputAudio(cfg, '\\\\server\\share\\a.wav'), (error) => {
    assert.equal(error.code, 'INPUT_UNC_DENIED');
    return true;
  });
  assert.throws(() => resolveInputAudio(cfg, '//server/share/a.wav'), (error) => error.code === 'INPUT_UNC_DENIED');
  cleanup(root);
});

test('resolveInputAudio：空路径、不存在、目录、缺参数', () => {
  const { root, cfg } = setup();
  assert.throws(() => resolveInputAudio(cfg, ''), (error) => error.code === 'INPUT_EMPTY');
  assert.throws(() => resolveInputAudio(cfg, undefined), (error) => error.code === 'INPUT_EMPTY');
  assert.throws(() => resolveInputAudio(cfg, path.join(root, 'nope.wav')), (error) => error.code === 'INPUT_NOT_FOUND');
  assert.throws(() => resolveInputAudio(cfg, root), (error) => error.code === 'INPUT_IS_DIRECTORY');
  cleanup(root);
});

test('rateForSpeed：基础 -8% 与 speed 倍率叠加', () => {
  assert.equal(rateForSpeed('-8%', 1), '-8%');
  assert.equal(rateForSpeed('-8%', 1.5), '+42%');
  assert.equal(rateForSpeed('-8%', 0.5), '-58%');
  assert.equal(rateForSpeed('+0%', 1), '+0%');
  // 夹到 ±90%（Edge 对超出范围的值会报错或行为不可预期）
  assert.equal(rateForSpeed('0%', 2), '+90%');
  assert.equal(rateForSpeed('0%', 5), '+90%');
  assert.equal(rateForSpeed('0%', 0.1), '-90%');
  // 非法输入按 0 处理，不抛
  assert.equal(rateForSpeed('abc', 1), '+0%');
});
