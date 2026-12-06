// 测试用的小工具：临时目录 + 假文件 + 假进程

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig } from '../lib/config.js';

export function tempRoot(prefix = 'dfy-voice-test-') {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

/** 全部路径都指进临时目录的配置；不读真实用户配置。 */
export function testConfig(root = tempRoot(), overrides = {}) {
  const patch = {
    mode: 'rvc',
    rvc: {
      studioRoot: path.join(root, 'studio'),
      voicesFile: path.join(root, 'voices.json'),
    },
    gpt: {
      root: path.join(root, 'gpt'),
      python: path.join(root, 'gpt-python.exe'),
    },
    edge: { python: path.join(root, 'edge-python.exe') },
    ffmpeg: path.join(root, 'ffmpeg.exe'),
    outDir: path.join(root, 'out'),
    cacheDir: path.join(root, 'cache'),
    logDir: path.join(root, 'logs'),
    voicesDir: path.join(root, 'voices'),
    allowedInputRoots: [root],
    ...overrides,
  };
  const cfg = loadConfig(patch, { userConfigFile: null, cwd: root });
  return { cfg, root };
}

export function touch(file, content = 'x') {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** 造出 Studio / GPT-SoVITS 需要的假文件，让 availability 检查能通过。 */
export function seedVoiceFiles(cfg) {
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'assets', 'weights', 'yu01.pth'));
  touch(path.join(cfg.rvc.studioRoot, 'run.py'), '# stub');
  touch(path.join(cfg.rvc.studioRoot, 'rvc', 'runtime', 'python.exe'), 'stub');
  touch(cfg.ffmpeg, 'stub');
  touch(path.join(cfg.gpt.root, 'api_v2.py'), '# stub');
  touch(path.join(cfg.gpt.root, 'GPT_weights', 'yu_kaiyuan3-e15.ckpt'));
  touch(path.join(cfg.gpt.root, 'SoVITS_weights', 'yu_kaiyuan3_e5_s690_l32.pth'));
  touch(path.join(cfg.gpt.root, 'GPT_SoVITS', 'configs', 'tts_infer_dfy.yaml'), 'custom: {}');
  const base = path.join(cfg.gpt.root, 'GPT_SoVITS', 'pretrained_models', 'gsv-v5-pretrained');
  touch(path.join(base, 's2Gv5turbo.pth'));
  touch(path.join(base, 'vocoder.pth'));
  touch(cfg.gpt.python, 'stub');
  const refDir = path.join(cfg.voicesDir, 'yu01-gpt');
  touch(path.join(refDir, 'ref.wav'), 'RIFF');
  touch(path.join(refDir, 'ref.txt'), '大家好，我是大肥鱼。');
  return cfg;
}

export function cleanup(root) {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // Windows 文件占用时忽略
  }
}

/**
 * 假进程表 + 注入用的 deps。
 * spawn 时会同步打开对应端口、把 RVC 进程登记进 rvcPids，kill 会一并回收，
 * 这样 probeRvc / portOpen / isPidAlive 的行为和真实子进程接近。
 */
export function fakeSystem({ health = null } = {}) {
  const procs = new Map();
  const killed = [];
  const spawned = [];
  const openPorts = new Map(); // port -> pid
  const rvcPids = new Set();
  let nextPid = 4000;
  let clock = 1_700_000_000_000;
  let healthFn = health;

  const portFromArgs = (args) => {
    for (let i = 0; i < args.length; i += 1) {
      if (args[i] === '-p' || args[i] === '--port') return Number(args[i + 1]);
    }
    return null;
  };

  const deps = {
    spawn: (cmd, args, options) => {
      const pid = nextPid;
      nextPid += 1;
      const child = new EventEmitter();
      child.pid = pid;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      procs.set(pid, { cmd, args, options, alive: true });
      spawned.push({ pid, cmd, args });
      const port = portFromArgs(args);
      if (port) openPorts.set(port, pid);
      if (args.includes('run.py')) rvcPids.add(pid);
      return child;
    },
    kill: async (pid) => {
      killed.push(pid);
      const proc = procs.get(pid);
      if (proc) proc.alive = false;
      rvcPids.delete(pid);
      for (const [port, owner] of [...openPorts]) {
        if (owner === pid) openPorts.delete(port);
      }
    },
    isPidAlive: (pid) => Boolean(procs.get(pid)?.alive),
    memoryOf: async () => 512,
    portOpen: async (_host, port) => openPorts.has(port),
    fetchJson: async () => {
      if (healthFn) {
        const ok = healthFn();
        if (!ok) throw new Error('ECONNREFUSED');
      } else {
        const alive = [...rvcPids].some((pid) => procs.get(pid)?.alive);
        if (!alive) throw new Error('ECONNREFUSED');
      }
      return { status: 'ok', device: { device: 'cpu' }, models: [{ id: 'yu01', has_index: true, speakers: 109 }] };
    },
    now: () => clock,
    sleep: async (ms) => {
      clock += Math.max(Number(ms) || 0, 250);
    },
    pollMs: 1,
  };

  return {
    deps,
    procs,
    killed,
    spawned,
    openPorts,
    setHealth(fn) {
      healthFn = fn;
    },
    advance(ms) {
      clock += ms;
    },
    now: () => clock,
  };
}
