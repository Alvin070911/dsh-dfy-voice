import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import {
  ConfigError,
  deepMerge,
  defaultConfig,
  ensureDirs,
  loadConfig,
  normalizeConfig,
  resolveHomePath,
  writeUserConfig,
} from '../lib/config.js';
import { cleanup, tempRoot } from './helpers.mjs';

test('默认配置符合方案 4.6', () => {
  const cfg = loadConfig({}, { userConfigFile: null });
  assert.equal(cfg.mode, 'rvc');
  assert.equal(cfg.rvc.port, 7801);
  assert.equal(cfg.rvc.f0Method, 'rmvpe');
  assert.equal(cfg.rvc.indexRate, 0.75);
  assert.equal(cfg.gpt.port, 9880);
  assert.equal(cfg.rvc.allowExternal, true);
  // v1 不复用外部 GPT 服务，所以 gpt 没有 allowExternal / portRange 这两个键
  assert.equal('allowExternal' in cfg.gpt, false);
  assert.equal('portRange' in cfg.gpt, false);
  assert.equal(cfg.maxInputMB, 512);
  assert.equal(cfg.maxTextChars, 2000);
  assert.equal(cfg.text.targetChars, 300);
  assert.equal(cfg.text.hardMaxChars, 500);
  assert.equal(cfg.engine.switchGraceMs, 60000);
  assert.equal(cfg.log.maxBytes, 20971520);
});

test('默认配置是冻结的，避免运行期被改', () => {
  const cfg = loadConfig({}, { userConfigFile: null });
  assert.ok(Object.isFrozen(cfg));
  assert.throws(() => {
    cfg.rvc.port = 1234;
  }, TypeError);
});

test('patch 深合并，只覆盖写到的键', () => {
  const cfg = loadConfig({ rvc: { port: 7802 } }, { userConfigFile: null });
  assert.equal(cfg.rvc.port, 7802);
  assert.equal(cfg.rvc.indexRate, 0.75);
  assert.equal(cfg.rvc.protect, 0.33);
});

test('用户 config.json 覆盖 patch', () => {
  const root = tempRoot();
  const file = path.join(root, 'config.json');
  writeFileSync(file, JSON.stringify({ rvc: { port: 7803, pitch: 5 } }));
  const cfg = loadConfig({ rvc: { port: 7802 } }, { userConfigFile: file });
  assert.equal(cfg.rvc.port, 7803);
  assert.equal(cfg.rvc.pitch, 5);
  cleanup(root);
});

test('用户 config.json 坏掉时报可读错误', () => {
  const root = tempRoot();
  const file = path.join(root, 'config.json');
  writeFileSync(file, '{ not json');
  assert.throws(() => loadConfig({}, { userConfigFile: file }), (error) => {
    assert.ok(error instanceof ConfigError);
    assert.match(error.message, /不是合法 JSON/);
    return true;
  });
  cleanup(root);
});

test('非法 mode 被拒绝', () => {
  assert.throws(() => loadConfig({ mode: 'turbo' }, { userConfigFile: null }), /mode 只能是 rvc 或 gpt/);
});

test('越界参数被拒绝并说明范围', () => {
  assert.throws(() => loadConfig({ rvc: { indexRate: 2 } }, { userConfigFile: null }), /indexRate/);
  assert.throws(() => loadConfig({ rvc: { pitch: 99 } }, { userConfigFile: null }), /pitch/);
  assert.throws(() => loadConfig({ maxTextChars: 5000 }, { userConfigFile: null }), /maxTextChars/);
  assert.throws(() => loadConfig({ text: { targetChars: 400, hardMaxChars: 200 } }, { userConfigFile: null }), /hardMaxChars/);
});

test('2.1 allowExternalOverlap 默认 false，可显式打开', () => {
  const strict = loadConfig({}, { userConfigFile: null });
  assert.equal(strict.engine.allowExternalOverlap, false);
  assert.equal(strict.engine.switchGraceMs, 60000);
  const loose = loadConfig({ engine: { allowExternalOverlap: true } }, { userConfigFile: null });
  assert.equal(loose.engine.allowExternalOverlap, true);
  const fromString = loadConfig({ engine: { allowExternalOverlap: 'true' } }, { userConfigFile: null });
  assert.equal(fromString.engine.allowExternalOverlap, true);
});

test('端口必须是 1..65535 的整数', () => {
  assert.throws(() => loadConfig({ rvc: { port: 70000 } }, { userConfigFile: null }), /rvc\.port/);
  assert.throws(() => loadConfig({ gpt: { port: 0 } }, { userConfigFile: null }), /gpt\.port/);
});

test('maxInputMB 有范围限制', () => {
  assert.throws(() => loadConfig({ maxInputMB: 0 }, { userConfigFile: null }), /maxInputMB/);
  assert.throws(() => loadConfig({ maxInputMB: 99999 }, { userConfigFile: null }), /maxInputMB/);
  assert.equal(loadConfig({ maxInputMB: 256 }, { userConfigFile: null }).maxInputMB, 256);
});

test('~ 与相对路径都会展开成绝对路径', () => {
  const home = resolveHomePath('~/.dsh/dfy-voice/out');
  assert.equal(home, path.join(homedir(), '.dsh', 'dfy-voice', 'out'));
  const rel = resolveHomePath('./x', 'C:/base');
  assert.ok(path.isAbsolute(rel));
  assert.ok(rel.endsWith(`x`));
  const cfg = normalizeConfig(defaultConfig(), 'C:/base');
  assert.ok(path.isAbsolute(cfg.outDir));
  assert.ok(path.isAbsolute(cfg.rvc.voicesFile));
});

test('deepMerge：数组整体替换，对象递归', () => {
  const merged = deepMerge(
    { a: { b: 1, c: 2 }, list: [1, 2, 3] },
    { a: { c: 9 }, list: [4] },
  );
  assert.deepEqual(merged, { a: { b: 1, c: 9 }, list: [4] });
});

test('ensureDirs 会建出所有运行目录', () => {
  const root = tempRoot();
  const cfg = loadConfig({
    rvc: { studioRoot: path.join(root, 'studio'), voicesFile: path.join(root, 'voices.json') },
    gpt: { root: path.join(root, 'gpt') },
    outDir: path.join(root, 'out'),
    cacheDir: path.join(root, 'cache'),
    logDir: path.join(root, 'logs'),
    voicesDir: path.join(root, 'voices'),
  }, { userConfigFile: null });
  ensureDirs(cfg);
  for (const dir of [cfg.outDir, cfg.cacheDir, cfg.logDir, cfg.voicesDir]) {
    assert.ok(existsSync(dir), `${dir} 没建出来`);
  }
  cleanup(root);
});

test('writeUserConfig 默认不覆盖已有文件，force 才写', () => {
  const root = tempRoot();
  const file = path.join(root, 'cfg.json');
  mkdirSync(root, { recursive: true });
  const cfg = loadConfig({}, { userConfigFile: null });
  const first = writeUserConfig(cfg, { file });
  assert.equal(first.written, true);
  assert.ok(existsSync(file));
  const second = writeUserConfig(cfg, { file });
  assert.equal(second.written, false);
  const forced = writeUserConfig(cfg, { file, force: true });
  assert.equal(forced.written, true);
  cleanup(root);
});
