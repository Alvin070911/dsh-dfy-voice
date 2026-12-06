import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import {
  SidecarManager,
  appendLog,
  cleanLogChunk,
  isProgressLine,
  readFileTail,
  summarizeError,
  tailLog,
} from '../lib/services.js';
import { cleanup, fakeSystem, seedVoiceFiles, tempRoot, testConfig } from './helpers.mjs';

function setupManager(options = {}, configOverrides = {}) {
  const root = tempRoot();
  const { cfg } = testConfig(root, configOverrides);
  seedVoiceFiles(cfg);
  const sys = fakeSystem(options);
  const manager = new SidecarManager(cfg, sys.deps);
  return { root, cfg, sys, manager };
}

test('4.1 单活跃引擎：切到 gpt 前先杀掉 rvc', async () => {
  const { root, sys, manager } = setupManager();
  const events = [];
  const deps = manager.deps;
  const realKill = deps.kill;
  const realSpawn = deps.spawn;
  deps.kill = async (pid) => {
    events.push(`kill:${pid}`);
    return realKill(pid);
  };
  deps.spawn = (cmd, args, opts) => {
    events.push(`spawn:${path.basename(cmd)}`);
    return realSpawn(cmd, args, opts);
  };

  const rvc = await manager.ensure('rvc');
  assert.equal(rvc.state, 'ready');
  assert.equal(rvc.owned, true);
  assert.ok(rvc.pid);
  const rvcPid = rvc.pid;

  const gpt = await manager.ensure('gpt');
  assert.equal(gpt.state, 'port-only', '端口通了但还没跑过 /tts，只能算 port-only');
  assert.equal(manager.engines.rvc.state, 'stopped');
  assert.ok(sys.killed.includes(rvcPid), 'rvc 必须被停掉');

  assert.deepEqual(events, [`spawn:python.exe`, `kill:${rvcPid}`, 'spawn:gpt-python.exe']);
  assert.ok(manager.lastSwitch);
  assert.equal(manager.lastSwitch.from, 'rvc');
  assert.equal(manager.lastSwitch.to, 'gpt');
  cleanup(root);
});

test('已就绪的引擎不会被重复启动', async () => {
  const { root, sys, manager } = setupManager();
  await manager.ensure('rvc');
  const count = sys.spawned.length;
  await manager.ensure('rvc');
  await manager.ensure('rvc');
  assert.equal(sys.spawned.length, count);
  cleanup(root);
});

test('外部实例：allowExternal=false 时拒绝复用', async () => {
  const root = tempRoot();
  const { cfg } = testConfig(root, { rvc: { studioRoot: path.join(root, 'studio'), voicesFile: path.join(root, 'voices.json'), allowExternal: false } });
  seedVoiceFiles(cfg);
  const sys = fakeSystem({ health: () => true });
  const manager = new SidecarManager(cfg, sys.deps);
  await assert.rejects(() => manager.ensure('rvc'), (error) => {
    assert.equal(error.code, 'SIDECAR_EXTERNAL_DENIED');
    return true;
  });
  cleanup(root);
});

test('外部实例：allowExternal=true 时复用但不杀', async () => {
  const { root, sys, manager } = setupManager({ health: () => true });
  const state = await manager.ensure('rvc');
  assert.equal(state.state, 'ready');
  assert.equal(state.owned, false);
  assert.equal(sys.spawned.length, 0);
  const result = await manager.stop('rvc', { graceMs: 10 });
  assert.equal(result.stopped, false);
  assert.equal(sys.killed.length, 0);
  cleanup(root);
});

test('缺文件时给出可读错误', async () => {
  const { root, cfg, sys } = setupManager();
  const manager = new SidecarManager({ ...cfg, rvc: { ...cfg.rvc, studioRoot: path.join(root, 'nope') } }, sys.deps);
  await assert.rejects(() => manager.ensure('rvc'), (error) => {
    assert.equal(error.code, 'SIDECAR_MISSING_FILES');
    assert.match(error.message, /run\.py|python\.exe/);
    return true;
  });
  cleanup(root);
});

test('启动超时会有明确错误并带上日志尾部', async () => {
  const { root, sys, manager } = setupManager({ health: () => false });
  manager.cfg = { ...manager.cfg, rvc: { ...manager.cfg.rvc, startTimeoutMs: 5000 } };
  // 认领探测也必须是失败的，否则会走复用分支
  manager.deps.fetchJson = async () => {
    throw new Error('ECONNREFUSED');
  };
  await assert.rejects(() => manager.ensure('rvc'), (error) => {
    assert.equal(error.code, 'SIDECAR_START_TIMEOUT');
    return true;
  });
  assert.equal(sys.killed.length, 0);
  cleanup(root);
});

test('dispose 会杀掉自己启动的进程', async () => {
  const { root, sys, manager } = setupManager();
  const state = await manager.ensure('rvc');
  const pid = state.pid;
  await manager.dispose();
  assert.ok(sys.killed.includes(pid));
  assert.equal(manager.engines.rvc.state, 'stopped');
  cleanup(root);
});

test('空闲到点自动停止（4.1 的兜底）', async () => {
  const { root, sys, manager } = setupManager();
  await manager.ensure('rvc');
  sys.advance(11 * 60 * 1000);
  const results = await manager.sweepIdle();
  assert.equal(results.length, 1);
  assert.equal(results[0].engine, 'rvc');
  assert.equal(manager.engines.rvc.state, 'stopped');
  cleanup(root);
});

test('describe 报告活跃引擎与另一侧状态', async () => {
  const { root, manager } = setupManager();
  await manager.ensure('rvc');
  const status = await manager.describe();
  assert.equal(status.activeEngine, 'rvc');
  assert.equal(status.otherStopped, true);
  assert.equal(status.engines.rvc.state, 'ready');
  assert.equal(status.engines.gpt.state, 'stopped');
  assert.equal(status.engines.rvc.rssMB, 512);
  assert.ok(status.engines.rvc.log.endsWith('rvc.log'));
  cleanup(root);
});

test('4.3 进度条被识别并丢弃', () => {
  assert.equal(isProgressLine('47%|██▏  | 21/1500 [00:01<01:02, 23.71it/s]'), true);
  assert.equal(isProgressLine('100%|██████████| 1/1 [00:07<00:00,  7.94s/it]'), true);
  assert.equal(isProgressLine('28.14it/s'), true);
  assert.equal(isProgressLine('INFO:     Uvicorn running on http://127.0.0.1:9880'), false);
  assert.equal(isProgressLine('Traceback (most recent call last):'), false);
});

test('4.3 cleanLogChunk：\r 刷新只留最后一段，进度条整行丢弃', () => {
  const chunk = 'INFO: ready\n0%|          | 0/1500 [00:00<?, ?it/s]\r 1%|▏  | 8/1500 [00:00<01:33, 15.96it/s]';
  const { lines } = cleanLogChunk(chunk);
  assert.deepEqual(lines, ['INFO: ready']);
});

test('4.3 tailLog 按 UTF-8 读并过滤进度条', () => {
  const root = tempRoot();
  const file = path.join(root, 'gpt.log');
  writeFileSync(file, [
    'INFO: 合成音频',
    '0%|          | 0/1500 [00:00<?, ?it/s]',
    '前端处理后的文本(每句): [\'你好\']',
    '47/1500 [00:01<00:50, 29.50it/s]',
    'INFO: 200 OK',
  ].join('\n'), 'utf8');
  const lines = tailLog(file, {});
  assert.ok(lines.includes('INFO: 合成音频'));
  assert.ok(lines.includes("前端处理后的文本(每句): ['你好']"));
  assert.equal(lines.some((line) => line.includes('it/s')), false);
  cleanup(root);
});

test('4.3 summarizeError 抓到 traceback 而不是进度条', () => {
  const root = tempRoot();
  const file = path.join(root, 'gpt.log');
  const noise = Array.from({ length: 50 }, (_, i) => `${i}%|█  | ${i}/1500 [00:00<09:00, ${i}.00it/s]`).join('\n');
  const body = [
    noise,
    'INFO: 开始合成',
    'Traceback (most recent call last):',
    '  File "api_v2.py", line 123, in tts_handle',
    "ModuleNotFoundError: No module named 'opencc'",
  ].join('\n');
  writeFileSync(file, body, 'utf8');
  const summary = summarizeError(file, { contextLines: 20 });
  assert.match(summary, /Traceback/);
  assert.match(summary, /ModuleNotFoundError/);
  assert.equal(summary.includes('it/s'), false);
  cleanup(root);
});

test('4.3 日志按上限轮转，不无限增长', () => {
  const root = tempRoot();
  const file = path.join(root, 'rvc.log');
  appendLog(file, 'a'.repeat(200), 100);
  appendLog(file, 'b'.repeat(200), 100);
  appendLog(file, 'c'.repeat(50), 100);
  const tail = readFileTail(file, 4096);
  assert.ok(tail.includes('c'.repeat(50)));
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 2.1 外部实例重叠必须硬拦
// ---------------------------------------------------------------------------

test('2.1 外部 RVC 还活着时，默认拒绝启动 gpt', async () => {
  const { root, manager, sys } = setupManager({ health: () => true });
  const rvc = await manager.ensure('rvc');
  assert.equal(rvc.state, 'ready');
  assert.equal(rvc.owned, false, '外部实例不该被认领');

  await assert.rejects(() => manager.ensure('gpt'), (error) => {
    assert.equal(error.code, 'SIDECAR_EXTERNAL_OVERLAP');
    assert.match(error.message, /外部启动的 rvc/);
    assert.match(error.message, /allowExternalOverlap/);
    return true;
  });
  assert.equal(sys.spawned.length, 0, '拒绝时不能起 gpt 进程');
  assert.equal(manager.engines.gpt.state, 'stopped');
  cleanup(root);
});

test('2.1 allowExternalOverlap=true 才放行，并留下 warning', async () => {
  const { root, manager } = setupManager(
    { health: () => true },
    { engine: { switchGraceMs: 60000, allowExternalOverlap: true } },
  );
  await manager.ensure('rvc');
  const gpt = await manager.ensure('gpt');
  assert.equal(gpt.state, 'port-only');
  assert.ok(
    manager.engines.gpt.warnings.some((text) => text.includes('外部启动的 rvc')),
    '放行时必须留下 warning',
  );

  const status = await manager.describe({ deep: true });
  assert.equal(status.overlapRisk, true);
  assert.equal(status.engines.rvc.listening, true);
  assert.equal(status.engines.gpt.listening, true);
  assert.ok(status.warnings.some((text) => text.includes('overlapRisk')));
  cleanup(root);
});

test('2.1 自己的 rvc 宽限后仍活着，也要拒绝启动 gpt', async () => {
  const { root, manager, sys } = setupManager();
  // 让 kill 变成空操作：进程"杀不死"
  manager.deps.kill = async () => {};
  const rvc = await manager.ensure('rvc');
  assert.equal(rvc.owned, true);

  await assert.rejects(() => manager.ensure('gpt'), (error) => {
    assert.equal(error.code, 'SIDECAR_STOP_TIMEOUT');
    assert.match(error.message, /没有退出/);
    return true;
  });
  assert.equal(manager.engines.rvc.state, 'stopping');
  assert.equal(sys.spawned.length, 1, '只应有最初的 rvc');
  cleanup(root);
});

test('2.1 port-only 的 GPT 也会被空闲回收（否则 4.3 GB 泄漏）', async () => {
  const { root, sys, manager } = setupManager();
  const state = await manager.ensure('gpt');
  assert.equal(state.state, 'port-only');
  assert.ok(state.lastUsedAt, 'port-only 也要记 lastUsedAt');

  const before = await manager.describe();
  assert.ok(before.engines.gpt.idleForSec !== null, 'status 里 port-only 要有 idleForSec');

  sys.advance(11 * 60 * 1000);
  const results = await manager.sweepIdle();
  assert.equal(results.length, 1);
  assert.equal(results[0].engine, 'gpt');
  assert.equal(manager.engines.gpt.state, 'stopped');
  assert.equal(sys.killed.length, 1);
  cleanup(root);
});

test('2.1 verified 的 GPT 同样会被回收', async () => {
  const { root, sys, manager } = setupManager();
  await manager.ensure('gpt');
  manager.markVerified('gpt', { profile: 'yu01-gpt', profileKey: 'k' });
  assert.equal(manager.engines.gpt.state, 'ready');
  sys.advance(11 * 60 * 1000);
  const results = await manager.sweepIdle();
  assert.equal(results.length, 1);
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 2.2 非对称规则：外部 GPT 不挡 RVC
// ---------------------------------------------------------------------------

test('2.2 外部 GPT 占着 9880 时，RVC 仍然能起（只 warning 不拦）', async () => {
  const { root, sys, manager } = setupManager();
  sys.openPorts.set(9880, 9999); // 外部 GPT 残留

  const rvc = await manager.ensure('rvc');
  assert.equal(rvc.state, 'ready', 'RVC 用 7801，不该被 9880 的残留挡掉');
  assert.equal(sys.spawned.length, 1);
  assert.ok(
    manager.engines.rvc.warnings.some((text) => text.includes('外部 GPT')),
    '要留下提醒',
  );
  cleanup(root);
});

test('2.2 外部 GPT 占着 9880 时，mode=gpt 仍然被硬拦', async () => {
  const { root, sys, manager } = setupManager();
  sys.openPorts.set(9880, 9999);
  await assert.rejects(() => manager.ensure('gpt'), (error) => {
    assert.equal(error.code, 'GPT_PORT_OCCUPIED');
    return true;
  });
  cleanup(root);
});

test('2.2 外部 RVC 占着 7801 时，GPT 仍然被硬拦（内存要求）', async () => {
  const { root, manager } = setupManager({ health: () => true });
  await manager.ensure('rvc'); // 外部复用
  await assert.rejects(() => manager.ensure('gpt'), (error) => {
    assert.equal(error.code, 'SIDECAR_EXTERNAL_OVERLAP');
    return true;
  });
  cleanup(root);
});

test('2.2 status.overlapRisk 能反映"外部 GPT + 自启 RVC"', async () => {
  const { root, sys, manager } = setupManager();
  sys.openPorts.set(9880, 9999);
  await manager.ensure('rvc');
  const status = await manager.describe({ deep: true });
  assert.equal(status.overlapRisk, true);
  assert.equal(status.activeEngine, 'rvc');
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 2.3 长任务进行中不能被空闲回收
// ---------------------------------------------------------------------------

test('2.3 busy 期间超过 idleMinutes 也不能回收，结束后才回收', async () => {
  const { root, sys, manager } = setupManager();
  await manager.ensure('rvc');

  manager.beginBusy('rvc');
  sys.advance(20 * 60 * 1000); // 2000 字 RVC 大概要 15 分钟
  const during = await manager.sweepIdle();
  assert.equal(during.length, 0, '跑任务期间不能被回收');
  assert.equal(manager.engines.rvc.state, 'ready');

  manager.endBusy('rvc');
  sys.advance(11 * 60 * 1000);
  const after = await manager.sweepIdle();
  assert.equal(after.length, 1);
  assert.equal(manager.engines.rvc.state, 'stopped');
  cleanup(root);
});

test('2.3 beginBusy/endBusy 可嵌套，计数归零前都不回收', async () => {
  const { root, sys, manager } = setupManager();
  await manager.ensure('rvc');

  manager.beginBusy('rvc');
  manager.beginBusy('rvc');
  assert.equal(manager.engines.rvc.busy, 2);

  manager.endBusy('rvc');
  sys.advance(20 * 60 * 1000);
  assert.equal((await manager.sweepIdle()).length, 0, '还有一个任务在跑');

  manager.endBusy('rvc');
  assert.equal(manager.engines.rvc.busy, 0);
  sys.advance(11 * 60 * 1000);
  assert.equal((await manager.sweepIdle()).length, 1);
  cleanup(root);
});

test('2.3 busy 的 port-only GPT 也不会被回收', async () => {
  const { root, sys, manager } = setupManager();
  await manager.ensure('gpt');
  assert.equal(manager.engines.gpt.state, 'port-only');

  manager.beginBusy('gpt');
  sys.advance(20 * 60 * 1000);
  assert.equal((await manager.sweepIdle()).length, 0);

  manager.endBusy('gpt');
  sys.advance(11 * 60 * 1000);
  assert.equal((await manager.sweepIdle()).length, 1);
  cleanup(root);
});

test('2.3 status 里能看到 busy 计数', async () => {
  const { root, manager } = setupManager();
  await manager.ensure('rvc');
  manager.beginBusy('rvc');
  const status = await manager.describe();
  assert.equal(status.engines.rvc.busy, 1);
  cleanup(root);
});

test('2.1 没有重叠时 status.overlapRisk=false', async () => {
  const { root, manager } = setupManager();
  await manager.ensure('rvc');
  const status = await manager.describe({ deep: false });
  assert.equal(status.overlapRisk, false);
  cleanup(root);
});

// ---------------------------------------------------------------------------
// 2.3 allowExternal=false 不能第二次被绕过
// ---------------------------------------------------------------------------

test('2.3 allowExternal=false 连续两次都拒绝，state 不能变成 ready', async () => {
  const root = tempRoot();
  const { cfg } = testConfig(root, {
    rvc: {
      studioRoot: path.join(root, 'studio'),
      voicesFile: path.join(root, 'voices.json'),
      allowExternal: false,
    },
  });
  seedVoiceFiles(cfg);
  const sys = fakeSystem({ health: () => true });
  const manager = new SidecarManager(cfg, sys.deps);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await assert.rejects(() => manager.ensure('rvc'), (error) => {
      assert.equal(error.code, 'SIDECAR_EXTERNAL_DENIED');
      return true;
    });
    assert.equal(manager.engines.rvc.state, 'stopped', `第 ${attempt + 1} 次拒绝后 state 必须还是 stopped`);
    assert.equal(manager.engines.rvc.owned, false);
    assert.equal(manager.engines.rvc.pid, null);
  }
  assert.equal(sys.spawned.length, 0);
  cleanup(root);
});

test('2.3 allowExternal=true 时仍然正常复用', async () => {
  const { root, manager } = setupManager({ health: () => true });
  const state = await manager.ensure('rvc');
  assert.equal(state.state, 'ready');
  assert.equal(state.owned, false);
  cleanup(root);
});

// ---------------------------------------------------------------------------
// GPT 外部复用规则（v1：绝不复用外部 GPT 服务）
// ---------------------------------------------------------------------------

test('GPT 端口被外部服务占用时直接拒绝，不偷偷起第二个', async () => {
  const { root, sys, manager } = setupManager();
  sys.openPorts.set(9880, 9999); // 别人的 GPT 已占着 9880
  await assert.rejects(() => manager.ensure('gpt'), (error) => {
    assert.equal(error.code, 'GPT_PORT_OCCUPIED');
    assert.match(error.message, /不复用外部 GPT/);
    assert.match(error.message, /gpt\.port/);
    return true;
  });
  assert.equal(sys.spawned.length, 0, '拒绝时不能起自己的 GPT');
  assert.equal(manager.engines.gpt.state, 'stopped');
  cleanup(root);
});

test('本插件自己启动的 GPT 实例可以按 marker 复用', async () => {
  const { root, cfg, sys, manager } = setupManager();
  const first = await manager.ensure('gpt');
  assert.equal(first.state, 'port-only');
  const spawnedCount = sys.spawned.length;

  const second = new SidecarManager(cfg, sys.deps);
  const adopted = await second.ensure('gpt');
  assert.equal(adopted.state, 'port-only', '认领回来没验证过 /tts，仍是 port-only');
  assert.equal(adopted.owned, true, 'marker 匹配上就该认领');
  assert.equal(sys.spawned.length, spawnedCount, '不该再起一个');
  cleanup(root);
});

test('marker 指向的进程已死时，不会误认领', async () => {
  const { root, cfg, sys, manager } = setupManager();
  await manager.ensure('gpt');
  const pid = manager.engines.gpt.pid;
  // 进程死了，但端口还占着（模拟残留）
  sys.procs.get(pid).alive = false;
  const second = new SidecarManager(cfg, sys.deps);
  await assert.rejects(() => second.ensure('gpt'), (error) => {
    assert.equal(error.code, 'GPT_PORT_OCCUPIED');
    return true;
  });
  cleanup(root);
});