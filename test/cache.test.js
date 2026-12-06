import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { Cache, cacheKey, fileStamp, sha256File, stableStringify } from '../lib/cache.js';
import { cleanup, tempRoot, touch } from './helpers.mjs';

test('stableStringify 与键顺序无关', () => {
  const a = stableStringify({ b: 2, a: { d: 4, c: 3 } });
  const b = stableStringify({ a: { c: 3, d: 4 }, b: 2 });
  assert.equal(a, b);
});

test('缓存键：同输入同键，改一个字就变', () => {
  const base = { mode: 'rvc', text: '你好', pitch: 0, speed: 1, params: { indexRate: 0.75 } };
  const same = { params: { indexRate: 0.75 }, speed: 1, pitch: 0, text: '你好', mode: 'rvc' };
  assert.equal(cacheKey(base), cacheKey(same));
  assert.notEqual(cacheKey(base), cacheKey({ ...base, text: '你好！' }));
  assert.notEqual(cacheKey(base), cacheKey({ ...base, pitch: 1 }));
  assert.equal(cacheKey(base).length, 64);
});

test('缓存未命中返回 null', () => {
  const root = tempRoot();
  const cache = new Cache(path.join(root, 'cache'));
  assert.equal(cache.lookup('deadbeef'), null);
  cleanup(root);
});

test('store 把文件收进缓存，lookup 返回同一个文件', () => {
  const root = tempRoot();
  const cache = new Cache(path.join(root, 'cache'));
  const source = touch(path.join(root, 'out', 'a.wav'), 'RIFFxxxx');
  const key = cacheKey({ text: '你好' });
  const stored = cache.store(key, source, { sampleRate: 40000 });
  assert.ok(existsSync(stored.file));
  assert.equal(path.dirname(stored.file), cache.dir);
  assert.equal(path.extname(stored.file), '.wav');
  assert.equal(readFileSync(stored.file, 'utf8'), 'RIFFxxxx');
  assert.equal(existsSync(source), false, '原文件应该被移进缓存，不是复制');

  const hit = cache.lookup(key);
  assert.equal(hit.file, stored.file);
  assert.equal(hit.meta.sampleRate, 40000);
  cleanup(root);
});

test('缓存条目文件被删后视为未命中', () => {
  const root = tempRoot();
  const cache = new Cache(path.join(root, 'cache'));
  const source = touch(path.join(root, 'out', 'b.wav'), 'data');
  const key = cacheKey({ text: 'x' });
  const stored = cache.store(key, source, {});
  cleanup(stored.file);
  assert.equal(cache.lookup(key), null);
  cleanup(root);
});

test('sweep 能清掉全部过期条目', () => {
  const root = tempRoot();
  const cache = new Cache(path.join(root, 'cache'));
  const first = touch(path.join(root, 'out', 'old.wav'), 'old');
  const second = touch(path.join(root, 'out', 'new.wav'), 'new');
  const firstKey = cacheKey({ text: 'old' });
  const secondKey = cacheKey({ text: 'new' });
  cache.store(firstKey, first, {});
  cache.store(secondKey, second, {});
  // 用容量上限强制淘汰，比 maxAgeDays:0 更稳定（mtime 可能比 Date.now() 大 1ms）
  const result = cache.sweep({ maxAgeDays: 3650, maxBytes: 1 });
  assert.ok(result.removed >= 2);
  assert.equal(cache.lookup(firstKey), null);
  assert.equal(cache.lookup(secondKey), null);
  cleanup(root);
});

test('clear 清空全部条目', () => {
  const root = tempRoot();
  const cache = new Cache(path.join(root, 'cache'));
  const file = touch(path.join(root, 'out', 'a.wav'), 'data');
  const key = cacheKey({ text: 'a' });
  cache.store(key, file, {});
  const result = cache.clear();
  assert.ok(result.removed >= 2);
  assert.equal(cache.lookup(key), null);
  cleanup(root);
});

test('fileStamp 记录大小与 mtime，缺文件返回 null', () => {
  const root = tempRoot();
  const file = touch(path.join(root, 'x.wav'), '12345');
  const stamp = fileStamp(file);
  assert.equal(stamp.size, 5);
  assert.ok(stamp.mtimeMs > 0);
  assert.equal(fileStamp(path.join(root, 'nope.wav')), null);
  cleanup(root);
});

test('sha256File 与已知摘要一致，缺文件返回 null', () => {
  const root = tempRoot();
  const file = touch(path.join(root, 'a.txt'), 'abc');
  // echo -n abc | sha256sum
  assert.equal(sha256File(file), 'BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD');
  assert.equal(sha256File(path.join(root, 'nope.txt')), null);
  cleanup(root);
});

test('keepSource 的缓存：成品留在 outDir，缓存只是副本', () => {
  const root = tempRoot();
  const cache = new Cache(path.join(root, 'cache'));
  const source = touch(path.join(root, 'out', 'keep.wav'), 'RIFFkeep');
  const key = cacheKey({ text: 'keep' });
  const stored = cache.store(key, source, {}, { keepSource: true });
  assert.equal(stored.file, source);
  assert.ok(existsSync(source), '源文件必须还在');
  assert.ok(existsSync(stored.meta.cacheFile), '缓存副本必须存在');
  assert.notEqual(stored.meta.cacheFile, source);

  // 成品被删掉时，命中回落到缓存副本
  cleanup(source);
  const hit = cache.lookup(key);
  assert.ok(hit);
  assert.equal(hit.fromCache, true);
  assert.equal(hit.file, stored.meta.cacheFile);
  cleanup(root);
});
