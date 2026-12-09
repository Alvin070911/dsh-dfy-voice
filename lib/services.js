// dsh-voice-studio · sidecar 生命周期 / 日志 / 内存观测
//
// 复核意见 4.1：单活跃引擎。切换 mode 时先停掉另一个 sidecar（最多 60 秒宽限）；
// 只管理自己启动的进程，用户手动开的服务不杀（但会在 status 里报出占用）。
// 复核意见 4.3：日志 UTF-8、过滤 tqdm/CR 进度条、错误只回传真正的 traceback + 上下文。

import { spawn as nodeSpawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export class SidecarError extends Error {
  constructor(message, code = 'SIDECAR_FAILED') {
    super(message);
    this.name = 'SidecarError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// 日志（4.3）
// ---------------------------------------------------------------------------

const PROGRESS_PATTERNS = [
  /^\s*\d+%\s*\|/, // 0%|▏  ...
  /\|\s*\d+\/\d+\s*\[/, // | 47/1500 [00:01...
  /\d+(?:\.\d+)?it\/s/, // 28.14it/s
  /\d+(?:\.\d+)?s\/it/, // 7.94s/it
  /^\s*Loading weights:/,
  /^\s*\d+\/\d+ \[/, // 47/1500 [00:01<...]
];

export function isProgressLine(line) {
  if (line.includes('\r')) return true;
  const text = line.trim();
  if (!text) return true;
  return PROGRESS_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 把一段子进程输出变成"可直接写日志"的行。
 * tqdm 用 \r 刷新同一行：只保留最后一段，丢弃进度条本身。
 */
export function cleanLogChunk(chunk) {
  const text = String(chunk ?? '');
  if (!text) return { lines: [], dropped: 0 };
  const lines = [];
  let dropped = 0;
  for (const rawLine of text.split('\n')) {
    const segments = rawLine.split('\r');
    const candidate = segments[segments.length - 1];
    if (!candidate.trim()) {
      if (segments.length > 1) dropped += 1;
      continue;
    }
    if (isProgressLine(candidate)) {
      dropped += 1;
      continue;
    }
    lines.push(candidate.replace(/\s+$/, ''));
  }
  return { lines, dropped };
}

function rotateIfNeeded(file, maxBytes) {
  try {
    if (existsSync(file) && statSync(file).size > maxBytes) renameSync(file, `${file}.1`);
  } catch {
    // 轮转失败不影响主流程
  }
}

/** 追加一行日志（UTF-8）。 */
export function appendLog(file, text, maxBytes = 20 * 1024 * 1024) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    rotateIfNeeded(file, maxBytes);
    writeFileSync(file, `${text}\n`, { encoding: 'utf8', flag: 'a' });
  } catch {
    // 日志写失败不能打断合成
  }
}

/** 读文件尾部 maxBytes，按 UTF-8 解码。 */
export function readFileTail(file, maxBytes = 256 * 1024) {
  if (!existsSync(file)) return '';
  let fd;
  try {
    fd = openSync(file, 'r');
    const size = statSync(file).size;
    const start = Math.max(0, size - maxBytes);
    const length = size - start;
    if (length <= 0) return '';
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, start);
    const text = buffer.toString('utf8');
    // 起点可能落在多字节字符中间：丢掉第一行残片
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

/** 尾部 N 行真实日志（已过滤进度条）。 */
export function tailLog(file, { maxLines = 80, maxBytes = 512 * 1024 } = {}) {
  const text = readFileTail(file, maxBytes);
  if (!text) return [];
  // 子进程现在直接写文件，所以 \r 进度条和真日志混在一个物理行里：
  // 用 cleanLogChunk 按 \r 切开、丢掉进度条，只留真正的输出行。
  return cleanLogChunk(text).lines.slice(-maxLines);
}

/** 从日志里摘出错误：优先 traceback，其次最后的错误行，再带上文。 */
export function summarizeError(file, { contextLines = 20, maxLines = 400, maxBytes = 512 * 1024 } = {}) {
  const lines = tailLog(file, { maxLines, maxBytes });
  if (!lines.length) return '';
  let start = Math.max(0, lines.length - contextLines);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/^Traceback \(most recent call last\)/.test(lines[i]) || /\bTraceback\b/.test(lines[i])) {
      start = Math.max(0, i - 1);
      break;
    }
    if (/(Error|Exception|error:|failed|失败|错误|refused|timeout)/i.test(lines[i])) {
      start = Math.max(0, i - Math.floor(contextLines / 2));
      break;
    }
  }
  return lines.slice(start).slice(-Math.max(contextLines, 20)).join('\n');
}

// ---------------------------------------------------------------------------
// 默认系统操作
// ---------------------------------------------------------------------------

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function defaultSpawn(command, args, options) {
  return nodeSpawn(command, args, options);
}

async function defaultKill(pid) {
  if (!pid) return;
  await new Promise((resolve) => {
    const child = nodeSpawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    child.on('error', () => resolve());
    child.on('exit', () => resolve());
  });
}

function defaultIsPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** tasklist 取工作集（MB）；取不到返回 null。 */
async function defaultMemoryOf(pid) {
  if (!pid) return null;
  return new Promise((resolve) => {
    const child = nodeSpawn('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true });
    let out = '';
    child.stdout?.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', () => resolve(null));
    child.on('exit', () => {
      const match = out.match(/"[^"]*","[^"]*","[^"]*","[^"]*","([\d.,\s]+)K"/);
      if (!match) return resolve(null);
      const kb = Number(match[1].replace(/[.,\s]/g, ''));
      resolve(Number.isFinite(kb) ? Math.round(kb / 1024) : null);
    });
  });
}

async function defaultPortOpen(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function defaultFetchJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------------------
// 引擎状态机
// ---------------------------------------------------------------------------

const ENGINE_NAMES = ['rvc', 'gpt'];

function freshEngine(name, port) {
  return {
    name,
    state: 'stopped',
    owned: false,
    child: null,
    pid: null,
    port,
    startedAt: null,
    readyAt: null,
    lastUsedAt: null,
    device: null,
    models: null,
    detail: null,
    error: null,
    intentionalStop: false,
    // 正在处理的任务数：busy>0 时绝不回收（2000 字要跑十几分钟）
    busy: 0,
    // GPT 专用：当前加载的是哪个 profile，以及 /tts 是否真的验证过
    loadedProfile: null,
    // profile id + 权重指纹：同一个 id 换了权重也要重载（2.3）
    loadedKey: null,
    verified: false,
    warnings: [],
  };
}

export class SidecarManager {
  /**
   * @param {object} cfg 规范化后的配置
   * @param {object} [deps] 可注入的系统操作（测试用）
   */
  constructor(cfg, deps = {}) {
    this.cfg = cfg;
    this.deps = {
      spawn: deps.spawn || defaultSpawn,
      kill: deps.kill || defaultKill,
      isPidAlive: deps.isPidAlive || defaultIsPidAlive,
      memoryOf: deps.memoryOf || defaultMemoryOf,
      portOpen: deps.portOpen || defaultPortOpen,
      fetchJson: deps.fetchJson || defaultFetchJson,
      now: deps.now || (() => Date.now()),
      sleep: deps.sleep || delay,
      pollMs: deps.pollMs ?? 1000,
    };
    this.engines = {
      rvc: freshEngine('rvc', cfg.rvc.port),
      gpt: freshEngine('gpt', cfg.gpt.port),
    };
    this.logFiles = {
      rvc: path.join(cfg.logDir, 'rvc.log'),
      gpt: path.join(cfg.logDir, 'gpt.log'),
    };
    this.idleTimer = null;
    this.lastSwitch = null;
    this.stopped = false;
  }

  other(engine) {
    if (!ENGINE_NAMES.includes(engine)) throw new SidecarError(`未知引擎 ${engine}`, 'ENGINE_UNKNOWN');
    return engine === 'rvc' ? 'gpt' : 'rvc';
  }

  logFile(engine) {
    return this.logFiles[engine];
  }

  log(engine, message) {
    appendLog(this.logFile(engine), `[${new Date().toISOString()}] ${message}`, this.cfg.log.maxBytes);
  }

  // --- 复用 / 探测 ---------------------------------------------------------

  async probeRvc() {
    const url = `http://${this.cfg.rvc.host}:${this.cfg.rvc.port}/api/v1/health`;
    try {
      const body = await this.deps.fetchJson(url, 3000);
      return { ok: true, body };
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
  }

  async probeGpt(port = this.engines.gpt.port) {
    const open = await this.deps.portOpen(this.cfg.gpt.host, port);
    return { ok: open, port };
  }

  markerFile(engine) {
    return path.join(this.cfg.logDir, `${engine}.pid.json`);
  }

  readMarker(engine) {
    const file = this.markerFile(engine);
    if (!existsSync(file)) return null;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (!parsed?.pid) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  writeMarker(engine, extra = {}) {
    const engineState = this.engines[engine];
    const file = this.markerFile(engine);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({
      pid: engineState.pid,
      port: engineState.port,
      startedAt: engineState.startedAt,
      engine,
      ...extra,
    }, null, 2)}\n`, 'utf8');
  }

  clearMarker(engine) {
    try {
      unlinkSync(this.markerFile(engine));
    } catch {
      // 没有就算了
    }
  }

  adoptFromMarker(engine) {
    const marker = this.readMarker(engine);
    if (!marker?.pid) return false;
    if (!this.deps.isPidAlive(marker.pid)) {
      this.clearMarker(engine);
      return false;
    }
    const state = this.engines[engine];
    state.pid = marker.pid;
    state.port = marker.port || state.port;
    state.startedAt = marker.startedAt || null;
    state.owned = true;
    // 认领回来的 GPT 实例没验证过 /tts，先按 port-only 算
    state.state = engine === 'gpt' ? 'port-only' : 'ready';
    state.readyAt = marker.startedAt || this.deps.now();
    // 认领回来也要有 lastUsedAt，否则 status 的 idleForSec 是 null、空闲回收也从没算过
    state.lastUsedAt = this.deps.now();
    return true;
  }

  /** 一次成功的 /tts 之后才把 GPT 标成真正可用。 */
  markVerified(engine, { profile = null, profileKey = null } = {}) {
    const state = this.engines[engine];
    if (!state) return;
    state.verified = true;
    if (state.state === 'port-only') state.state = 'ready';
    if (profile) state.loadedProfile = profile;
    if (profileKey) state.loadedKey = profileKey;
    state.lastUsedAt = this.deps.now();
    this.writeMarker(engine, { state: state.state, port: state.port, profile });
  }

  // --- 启停 ---------------------------------------------------------------

  specFor(engine) {
    const cfg = this.cfg;
    if (engine === 'rvc') {
      const python = path.join(cfg.rvc.studioRoot, 'rvc', 'runtime', 'python.exe');
      return {
        cmd: python,
        args: ['run.py', '--no-browser', '--host', cfg.rvc.host, '--port', String(this.engines.rvc.port)],
        cwd: cfg.rvc.studioRoot,
        missing: [python, path.join(cfg.rvc.studioRoot, 'run.py')].filter((file) => !existsSync(file)),
      };
    }
    const configPath = path.isAbsolute(cfg.gpt.config)
      ? cfg.gpt.config
      : path.join(cfg.gpt.root, cfg.gpt.config);
    return {
      cmd: cfg.gpt.python,
      args: ['api_v2.py', '-a', cfg.gpt.host, '-p', String(this.engines.gpt.port), '-c', cfg.gpt.config],
      cwd: cfg.gpt.root,
      missing: [cfg.gpt.python, path.join(cfg.gpt.root, 'api_v2.py'), configPath].filter((file) => !existsSync(file)),
    };
  }

  childEnv() {
    const env = {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      PYTHONUNBUFFERED: '1',
    };
    // Japanese G2P only needs a local dictionary; never let pyopenjtalk try
    // to download it on import (slow and fails offline).
    const jtalk = path.join(this.cfg.gpt.root, 'GPT_SoVITS', 'pretrained_models', 'open_jtalk_dic_utf_8-1.11');
    if (existsSync(jtalk)) env.OPEN_JTALK_DICT_DIR = jtalk;
    return env;
  }

  async spawnEngine(engine) {
    const state = this.engines[engine];
    const spec = this.specFor(engine);
    if (spec.missing.length) {
      throw new SidecarError(
        `${engine} 引擎启动缺少文件：${spec.missing.join('、')}`,
        'SIDECAR_MISSING_FILES',
      );
    }
    const logFile = this.logFile(engine);
    mkdirSync(path.dirname(logFile), { recursive: true });
    rotateIfNeeded(logFile, this.cfg.log.maxBytes);
    this.log(engine, `spawn pid=- port=${state.port} cmd=${path.basename(spec.cmd)} ${spec.args.join(' ')}`);

    // 子进程的 stdout/stderr 直接落到日志文件（不用管道）：
    // 管道会在父进程退出时断掉，把 sidecar 写崩；fd 重定向则不受影响。
    const logFd = openSync(logFile, 'a');
    let child;
    try {
      child = this.deps.spawn(spec.cmd, spec.args, {
        cwd: spec.cwd,
        env: this.childEnv(),
        windowsHide: true,
        stdio: ['ignore', logFd, logFd],
      });
    } finally {
      closeSync(logFd);
    }
    // 不等子进程：--keep / 父进程退出时不能被它拖住
    child.unref?.();

    child.on('exit', (code, signal) => {
      this.log(engine, `exit code=${code} signal=${signal}`);
      if (this.engines[engine].child === child) {
        const current = this.engines[engine];
        const intentional = current.intentionalStop === true;
        current.state = 'stopped';
        current.owned = false;
        current.child = null;
        current.pid = null;
        current.readyAt = null;
        // 我们自己 taskkill 掉的进程会以 code=1 退出，那不是错误
        if (!intentional && code !== 0 && code !== null) current.error = `进程退出 code=${code}`;
        current.intentionalStop = false;
        this.clearMarker(engine);
      }
    });
    child.on('error', (error) => {
      this.log(engine, `spawn error: ${error.message}`);
      this.engines[engine].error = error.message;
      this.engines[engine].state = 'failed';
    });

    state.child = child;
    state.pid = child.pid ?? null;
    state.owned = true;
    state.startedAt = this.deps.now();
    state.readyAt = null;
    state.state = 'starting';
    state.error = null;
    state.loadedProfile = null;
    state.loadedKey = null;
    state.verified = false;
    // 这里不清 warnings：stopOther() 刚加的 overlap 提示要留到用户看见
    this.writeMarker(engine, { state: 'starting' });
    return state;
  }

  async waitReady(engine, { timeoutMs, signal } = {}) {
    const state = this.engines[engine];
    const deadline = this.deps.now() + (timeoutMs ?? (engine === 'rvc' ? this.cfg.rvc.startTimeoutMs : this.cfg.gpt.startTimeoutMs));
    while (this.deps.now() < deadline) {
      if (signal?.aborted) throw new SidecarError(`${engine} 启动被取消`, 'SIDECAR_ABORTED');
      if (state.state === 'failed') {
        throw new SidecarError(`${engine} 启动失败：${state.error || '未知错误'}\n${summarizeError(this.logFile(engine), { contextLines: this.cfg.log.contextLines })}`, 'SIDECAR_START_FAILED');
      }
      if (engine === 'rvc') {
        const probe = await this.probeRvc();
        if (probe.ok && probe.body?.status === 'ok') {
          state.state = 'ready';
          state.readyAt = this.deps.now();
          state.device = probe.body?.device?.device ?? null;
          state.models = Array.isArray(probe.body?.models) ? probe.body.models : null;
          this.writeMarker(engine, { state: 'ready', port: state.port });
          this.log(engine, `ready device=${state.device} uptime=${probe.body?.uptime_seconds ?? '?'}s`);
          return state;
        }
      } else {
        const probe = await this.probeGpt(state.port);
        if (probe.ok) {
          // 端口通了只代表进程活着：GPT-SoVITS 没有 health 接口，
          // 真正能不能出声要用一次 /tts 证明，所以先标 port-only。
          state.state = state.verified ? 'ready' : 'port-only';
          state.readyAt = this.deps.now();
          this.writeMarker(engine, { state: state.state, port: state.port });
          this.log(engine, `port ready port=${state.port}（port-only，等首次 /tts 验证）`);
          return state;
        }
      }
      await this.deps.sleep(this.deps.pollMs);
    }
    state.state = 'failed';
    state.error = `${engine} 启动超时（${Math.round((timeoutMs ?? 0) / 1000) || Math.round((engine === 'rvc' ? this.cfg.rvc.startTimeoutMs : this.cfg.gpt.startTimeoutMs) / 1000)} 秒）`;
    this.log(engine, state.error);
    throw new SidecarError(`${state.error}\n${summarizeError(this.logFile(engine), { contextLines: this.cfg.log.contextLines })}`, 'SIDECAR_START_TIMEOUT');
  }

  /** 停掉某引擎（只杀自己启动的进程）。 */
  async stop(engine, { graceMs = 5000, reason = '' } = {}) {
    const state = this.engines[engine];
    if (!state || state.state === 'stopped' || (!state.pid && !state.owned)) {
      state.state = 'stopped';
      state.owned = false;
      state.pid = null;
      return { stopped: false, external: false };
    }
    if (!state.owned) {
      // 外部复用的实例：不杀，但要明确告诉调用方它还占着内存
      state.warnings = [`${engine} 由外部启动（pid=${state.pid}），插件不会杀它；切换引擎时它仍在占用内存`];
      return { stopped: false, external: true, pid: state.pid };
    }
    const pid = state.pid;
    state.intentionalStop = true;
    state.warnings = [];
    state.loadedProfile = null;
    state.loadedKey = null;
    state.verified = false;
    this.log(engine, `stop pid=${pid} reason=${reason}`);
    await this.deps.kill(pid);
    const deadline = this.deps.now() + Math.max(0, graceMs);
    while (this.deps.now() < deadline) {
      if (!this.deps.isPidAlive(pid)) break;
      await this.deps.sleep(Math.min(500, this.deps.pollMs));
    }
    const stillAlive = this.deps.isPidAlive(pid);
    if (stillAlive) {
      state.warnings = [`${engine} 进程 ${pid} 在宽限 ${graceMs}ms 内没有退出`];
    } else {
      // 进程虽然退了，监听端口可能还挂着几十到几百毫秒。
      // 不等它释放，stopOther 会把"残留的自己"误判成"外部实例"并拒绝启动另一个引擎。
      await this.waitPortClosed(state.port, 10000);
    }
    state.child = null;
    state.pid = null;
    state.owned = false;
    state.readyAt = null;
    state.state = stillAlive ? 'stopping' : 'stopped';
    this.clearMarker(engine);
    return { stopped: true, external: false, pid, stillAlive };
  }

  /** 等端口真正释放（最多 timeoutMs）。 */
  async waitPortClosed(port, timeoutMs = 10000) {
    const deadline = this.deps.now() + timeoutMs;
    while (this.deps.now() < deadline) {
      if (!(await this.deps.portOpen(this.cfg.gpt.host, port))) return true;
      await this.deps.sleep(250);
    }
    return false;
  }

  /** 4.1：切到 engine 之前先把另一个停掉（最多 60 秒宽限）。 */
  async stopOther(engine) {
    const other = this.other(engine);
    const state = this.engines[other];
    const running = state.state !== 'stopped' && Boolean(state.pid || state.owned);
    let result = { engine: other, stopped: false, external: false, stillAlive: false };
    if (running) {
      const stopped = await this.stop(other, {
        graceMs: this.cfg.engine.switchGraceMs,
        reason: `switch ${other}->${engine}`,
      });
      result = { ...result, ...stopped };
    }
    // 停完之后再探一次：外部启动的实例不归我们管，杀不掉但必须说出来
    const alive = other === 'rvc'
      ? (await this.probeRvc()).ok
      : await this.deps.portOpen(this.cfg.gpt.host, state.port);
    if (alive && !result.stillAlive) {
      // 自己的进程已经确认退出，端口还开着 → 一定是别人的
      const warning = `外部启动的 ${other} 仍在运行（插件不杀别人的进程），切到 ${engine} 后两侧会同时占内存`;
      const target = this.engines[engine];
      target.warnings = [...new Set([...(target.warnings || []), warning])];
      result = { ...result, stopped: false, external: true };
    }
    this.lastSwitch = {
      from: other,
      to: engine,
      at: new Date(this.deps.now()).toISOString(),
      stopped: result.stopped,
      external: Boolean(result.external),
      stillAlive: Boolean(result.stillAlive),
    };
    return result;
  }

  /**
   * 2.1：另一侧没真正停下就不许起新引擎，否则 16 GB 机器会被两个模型挤爆。
   * 只有 engine.allowExternalOverlap=true 时才降级成 warning。
   *
   * 2.2 的非对称规则：RVC 用不到 GPT 服务，所以外部 GPT 只提醒不拦；
   * 反过来 GPT 要占大内存，外部 RVC 仍然硬拦。
   */
  assertNoOverlap(engine, switched) {
    if (switched?.stillAlive) {
      throw new SidecarError(
        `${switched.engine} 在 ${this.cfg.engine.switchGraceMs}ms 宽限内没有退出，拒绝启动 ${engine}，否则两个模型会同时常驻。`
        + `可以调大 engine.switchGraceMs，或手动确认进程已退出后重试。`,
        'SIDECAR_STOP_TIMEOUT',
      );
    }
    if (!switched?.external) return;

    if (engine === 'rvc' && switched.engine === 'gpt') {
      // RVC 跑在 7801，不需要 GPT 服务：只提醒，不挡
      const target = this.engines.rvc;
      const note = '外部 GPT 服务仍在运行（插件不复用、也停不了它）；RVC 不受影响，但 mode=gpt 会被挡';
      target.warnings = [...new Set([...(target.warnings || []), note])];
      return;
    }
    if (this.cfg.engine.allowExternalOverlap) return;

    throw new SidecarError(
      `外部启动的 ${switched.engine} 还在运行（pid 不由插件管理，插件不会杀它）。`
      + `为保证单活跃引擎，请先手动停掉它；确实要两者同时运行，把 engine.allowExternalOverlap 设为 true。`,
      'SIDECAR_EXTERNAL_OVERLAP',
    );
  }

  /**
   * 保证某引擎可用（4.1：单活跃引擎）。
   * @returns {Promise<object>} 引擎状态
   */
  async ensure(engine, { signal } = {}) {
    if (this.stopped) throw new SidecarError('插件已停止，无法启动 sidecar', 'SIDECAR_DISPOSED');
    const state = this.engines[engine];
    if (state.state === 'ready' || state.state === 'port-only') {
      this.touch(engine);
      return state;
    }

    const switched = await this.stopOther(engine);
    this.assertNoOverlap(engine, switched);

    if (engine === 'rvc') {
      const health = await this.probeRvc();
      if (health.ok && health.body?.status === 'ok') {
        // 2.3：先把 allowExternal 判完再动 state，否则被拒绝后 state 已经是 ready，
        // 下一次调用会直接 return，配置就形同虚设了。
        const owned = this.adoptFromMarker('rvc');
        if (!owned && !this.cfg.rvc.allowExternal) {
          throw new SidecarError(
            `RVC 端口 ${this.cfg.rvc.port} 上已有服务，但 rvc.allowExternal=false 且不是本插件启动的实例`,
            'SIDECAR_EXTERNAL_DENIED',
          );
        }
        state.state = 'ready';
        state.owned = owned;
        state.device = health.body?.device?.device ?? null;
        state.models = Array.isArray(health.body?.models) ? health.body.models : null;
        state.pid = owned ? state.pid : null;
        this.touch('rvc');
        return state;
      }
      if (!this.cfg.rvc.autoStart) {
        throw new SidecarError(`RVC 没在 ${this.cfg.rvc.port} 端口运行，且 rvc.autoStart=false`, 'SIDECAR_NOT_RUNNING');
      }
      await this.spawnEngine('rvc');
      const ready = await this.waitReady('rvc', { signal });
      this.touch('rvc');
      return { ...ready, switched };
    }

    // gpt：只复用本插件启动的实例（PID 标记文件匹配）。
    // v1 的硬规则：**绝不复用外部 GPT 服务**。
    // 原因：GPT-SoVITS 的 /tts 用服务端当前加载的权重，插件无法查询它加载的是哪个 profile；
    // 复用可能用错音色，去调 /set_* 纠正又会改掉别人的服务。所以端口被别人占着就报错。
    const marker = this.readMarker('gpt');
    if (marker && this.deps.isPidAlive(marker.pid)) {
      if (await this.deps.portOpen(this.cfg.gpt.host, marker.port)) {
        this.adoptFromMarker('gpt');
        // adoptFromMarker 已经把状态设成 port-only（没验证过 /tts），这里不要再覆盖
        this.touch('gpt');
        return state;
      }
    }

    if (await this.deps.portOpen(this.cfg.gpt.host, this.cfg.gpt.port)) {
      throw new SidecarError(
        `GPT 端口 ${this.cfg.gpt.port} 上已有不是本插件启动的服务（它可能加载着别的音色）。\n`
        + 'v1 不复用外部 GPT 服务：插件无法确认它加载的是哪个 profile，合成出来可能是别人的声音。\n'
        + '请先手动停掉它，或把 gpt.port 改到别的空闲端口。',
        'GPT_PORT_OCCUPIED',
      );
    }

    if (!this.cfg.gpt.autoStart) {
      throw new SidecarError('GPT 服务没在运行，且 gpt.autoStart=false', 'SIDECAR_NOT_RUNNING');
    }
    state.port = this.cfg.gpt.port;
    await this.spawnEngine('gpt');
    const ready = await this.waitReady('gpt', { signal });
    this.touch('gpt');
    return { ...ready, switched };
  }

  touch(engine) {
    const state = this.engines[engine];
    if (state) state.lastUsedAt = this.deps.now();
  }

  /** 长任务开始：busy>0 期间空闲回收必须让路（2.3）。 */
  beginBusy(engine) {
    const state = this.engines[engine];
    if (!state) return;
    state.busy = (state.busy || 0) + 1;
    state.lastUsedAt = this.deps.now();
  }

  /** 长任务结束。 */
  endBusy(engine) {
    const state = this.engines[engine];
    if (!state) return;
    state.busy = Math.max(0, (state.busy || 0) - 1);
    state.lastUsedAt = this.deps.now();
  }

  // --- 空闲回收 -----------------------------------------------------------

  startIdleWatch() {
    if (this.idleTimer) return;
    this.idleTimer = setInterval(() => {
      this.sweepIdle().catch(() => {});
    }, 30000);
    this.idleTimer.unref?.();
  }

  async sweepIdle() {
    const results = [];
    for (const engine of ENGINE_NAMES) {
      const state = this.engines[engine];
      const idleMinutes = engine === 'rvc' ? this.cfg.rvc.idleMinutes : this.cfg.gpt.idleMinutes;
      // 2.1：port-only 也要回收。GPT 端口通了但 /tts 从没成功过时，
      // 4.3 GB 会一直挂着，ensure 又因为 port-only 直接 return，等于泄漏。
      const collectable = state.state === 'ready' || state.state === 'port-only';
      if (!state.owned || !collectable || !idleMinutes) continue;
      // 2.3：正在跑的长任务不能被回收。2000 字 RVC 约 15 分钟、GPT 约 17 分钟，
      // 都超过默认的 10 分钟空闲阈值。
      if ((state.busy || 0) > 0) continue;
      const last = state.lastUsedAt ?? state.readyAt ?? state.startedAt;
      if (!last) continue;
      const idleMs = this.deps.now() - last;
      if (idleMs < idleMinutes * 60000) continue;
      const stopped = await this.stop(engine, { graceMs: 5000, reason: `idle ${Math.round(idleMs / 60000)}min (${state.state})` });
      results.push({ engine, ...stopped });
    }
    return results;
  }

  // --- 状态 ---------------------------------------------------------------

  async describe({ deep = false } = {}) {
    const warnings = [];
    const engines = {};
    for (const engine of ENGINE_NAMES) {
      const state = this.engines[engine];
      let listening = false;
      if (state.state === 'ready' || deep) {
        listening = engine === 'rvc'
          ? (await this.probeRvc()).ok
          : await this.deps.portOpen(this.cfg.gpt.host, state.port);
      }
      const rssMB = state.pid ? await this.deps.memoryOf(state.pid) : null;
      engines[engine] = {
        state: state.state,
        owned: state.owned,
        pid: state.pid,
        port: state.port,
        listening,
        device: state.device,
        startedAt: state.startedAt ? new Date(state.startedAt).toISOString() : null,
        idleForSec: state.lastUsedAt ? Math.round((this.deps.now() - state.lastUsedAt) / 1000) : null,
        rssMB,
        busy: state.busy || 0,
        error: state.error,
        warnings: state.warnings,
        log: this.logFile(engine),
        // GPT：端口通了 ≠ 能出声；loadedProfile 是插件认为服务端当前加载的 profile
        verified: engine === 'gpt' ? state.verified : null,
        loadedProfile: engine === 'gpt' ? state.loadedProfile : null,
        portOnly: engine === 'gpt' ? state.state === 'port-only' : null,
      };
      warnings.push(...state.warnings.map((text) => `${engine}: ${text}`));
    }

    const active = ENGINE_NAMES.find((engine) => engines[engine].state === 'ready' || engines[engine].state === 'port-only') || null;
    const other = active ? this.other(active) : null;
    const otherFailed = other ? engines[other].state !== 'stopped' : true;
    // 2.1：两侧都在监听就是内存风险，单独给个字段，别让它只混在 warnings 里
    const listeningEngines = ENGINE_NAMES.filter((engine) => engines[engine].listening);
    const overlapRisk = listeningEngines.length > 1;
    if (overlapRisk) {
      warnings.push(`overlapRisk：${listeningEngines.join(' 与 ')} 同时在监听，两个模型会同时占内存`);
    }

    return {
      ok: true,
      activeEngine: active,
      otherStopped: active ? !otherFailed : true,
      overlapRisk,
      lastSwitch: this.lastSwitch,
      engines,
      queue: null,
      warnings,
      cache: { dir: this.cfg.cacheDir },
      outDir: this.cfg.outDir,
    };
  }

  async dispose() {
    this.stopped = true;
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    const results = [];
    for (const engine of ENGINE_NAMES) {
      if (this.engines[engine].owned) {
        results.push({ engine, ...(await this.stop(engine, { graceMs: 5000, reason: 'dispose' })) });
      }
    }
    return results;
  }
}
