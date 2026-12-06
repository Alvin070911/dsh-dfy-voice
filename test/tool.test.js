import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { cleanup, seedVoiceFiles, tempRoot, testConfig } from './helpers.mjs';

async function boot(configRoot = null) {
  const root = configRoot || tempRoot();
  const { cfg } = testConfig(root);
  seedVoiceFiles(cfg);
  process.env.DFY_VOICE_CONFIG = path.join(root, 'no-such-config.json');

  const captured = { def: null };
  const effects = [];
  const ctx = {
    get: (key) => (key === 'tools'
      ? { register: (definition) => { captured.def = definition; return () => {}; } }
      : undefined),
    tools: { register: (definition) => { captured.def = definition; return () => {}; } },
    effect: (fn) => { effects.push(fn); return () => {}; },
    logger: { error() {}, warn() {} },
  };

  const { apply } = await import('../index.js');
  apply(ctx, cfg);

  const cleanupAll = async () => {
    for (const fn of effects) {
      const dispose = fn();
      if (typeof dispose === 'function') await dispose();
    }
    delete process.env.DFY_VOICE_CONFIG;
    cleanup(root);
  };

  return { def: captured.def, cfg, cleanupAll, signal: new AbortController().signal };
}

test('apply 注册出 dfy_voice 工具，schema 形状正确', async () => {
  const { def, cleanupAll } = await boot();
  assert.ok(def, '没有注册工具');
  assert.equal(def.name, 'dfy_voice');
  assert.equal(def.timeoutMs, 1800000);
  assert.deepEqual(def.parameters.required, ['action']);
  assert.deepEqual(
    def.parameters.properties.action.enum,
    ['synthesize', 'convert', 'cover', 'voices', 'register_voice', 'status', 'prepare_reference'],
  );
  assert.equal(def.parameters.additionalProperties, false);
  assert.equal(def.output.schema.type, 'object');
  assert.equal(typeof def.output.render, 'function');
  assert.equal(def.isConcurrencySafe(), false);
  assert.equal(typeof def.execute, 'function');
  await cleanupAll();
});

test('工具描述写清了两种模式的取舍和不承诺实时', async () => {
  const { def, cleanupAll } = await boot();
  const text = def.description;
  assert.match(text, /rvc/);
  assert.match(text, /gpt/);
  assert.match(text, /convert/);
  assert.match(text, /不承诺实时/);
  assert.match(text, /CC BY-NC-SA/);
  await cleanupAll();
});

test('action=voices 返回音色表与默认值', async () => {
  const { def, cleanupAll, signal } = await boot();
  const result = await def.execute({ action: 'voices' }, { signal });
  assert.equal(result.ok, true);
  const ids = result.voices.map((voice) => voice.id);
  assert.ok(ids.includes('yu01'));
  assert.ok(ids.includes('yu01-gpt'));
  assert.deepEqual(result.defaults, { rvc: 'yu01', gpt: 'yu01-gpt' });
  assert.equal(result.studioRunning, false);
  assert.equal(result.studioSource, 'weights-dir');
  await cleanupAll();
});

test('action=status 报告活跃引擎、另一侧、队列', async () => {
  const { def, cleanupAll, signal } = await boot();
  const result = await def.execute({ action: 'status' }, { signal });
  assert.equal(result.ok, true);
  assert.equal(result.activeEngine, null);
  assert.equal(result.otherStopped, true);
  assert.equal(result.engines.rvc.state, 'stopped');
  assert.equal(result.engines.gpt.state, 'stopped');
  assert.deepEqual(result.queue, { running: 0, queued: 0, label: null });
  assert.equal(result.mode, 'rvc');
  assert.equal(result.config.singleActiveEngine, true);
  assert.ok(result.voices.defaults);
  await cleanupAll();
});

test('六个 action 都真的接上了，没有 PHASE_PENDING 兜底', async () => {
  const { def, cleanupAll, signal } = await boot();
  const cases = [
    { action: 'synthesize', text: '你好', mode: 'gpt', voice: 'ghost' },
    { action: 'register_voice', engine: 'gpt', id: 'x' },
    { action: 'prepare_reference', voice: 'ghost' },
  ];
  for (const args of cases) {
    await assert.rejects(() => def.execute(args, { signal }), (error) => {
      assert.notEqual(error.code, 'PHASE_PENDING', `${JSON.stringify(args)} 不应再是未实现`);
      return true;
    });
  }
  await cleanupAll();
});

test('GPT 注册缺参数时报具体错误，不是笼统失败', async () => {
  const { def, cleanupAll, signal } = await boot();
  await assert.rejects(
    () => def.execute({ action: 'register_voice', engine: 'gpt', id: 'x' }, { signal }),
    (error) => error.code === 'REGISTER_NO_GPT_WEIGHTS',
  );
  await assert.rejects(
    () => def.execute({
      action: 'register_voice',
      engine: 'gpt',
      id: 'x',
      gptWeights: 'a.ckpt',
      sovitsWeights: 'b.pth',
      refAudio: 'c.wav',
      refText: '一段参考文本',
      version: 'v2Pro',
    }, { signal }),
    (error) => error.code === 'GPT_VERSION_UNSUPPORTED',
  );
  await cleanupAll();
});

test('convert 的参数错误都有可读提示', async () => {
  const { def, cleanupAll, signal } = await boot();
  await assert.rejects(() => def.execute({ action: 'convert' }, { signal }), /audioPath 必填/);
  await assert.rejects(
    () => def.execute({ action: 'convert', audioPath: 'C:/definitely/not/here.wav' }, { signal }),
    (error) => error.code === 'INPUT_NOT_FOUND',
  );
  await cleanupAll();
});

test('register_voice 必须给 engine，缺 pth 有可读错误', async () => {
  const { def, cleanupAll, signal } = await boot();
  await assert.rejects(() => def.execute({ action: 'register_voice', id: 'x' }, { signal }), /必须给 engine/);
  await assert.rejects(
    () => def.execute({ action: 'register_voice', engine: 'rvc', id: 'x' }, { signal }),
    (error) => error.code === 'REGISTER_NO_PTH',
  );
  await cleanupAll();
});

test('缺少 action / 未知 action 都有可读错误', async () => {
  const { def, cleanupAll, signal } = await boot();
  await assert.rejects(() => def.execute({}, { signal }), /action 必填/);
  await assert.rejects(() => def.execute({ action: 'fly' }, { signal }), /未知 action/);
  await cleanupAll();
});

test('synthesize 选错引擎的音色会提前报错', async () => {
  const { def, cleanupAll, signal } = await boot();
  await assert.rejects(
    () => def.execute({ action: 'synthesize', text: '你好', mode: 'rvc', voice: 'yu01-gpt' }, { signal }),
    (error) => error.code === 'VOICE_ENGINE_MISMATCH',
  );
  await cleanupAll();
});

test('已取消的调用立即失败', async () => {
  const { def, cleanupAll } = await boot();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => def.execute({ action: 'voices' }, { signal: controller.signal }));
  await cleanupAll();
});
