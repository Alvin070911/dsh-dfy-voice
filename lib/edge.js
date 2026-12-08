// dsh-voice-studio · Edge TTS 干声
//
// RVC 天生是"音频 → 音频"，所以文字要先变成中性干声再转音色。
// 用独立 venv 里的 edge-tts（~/.dsh/voice-studio/py），不污染系统 Python。
// 文字通过 --file 传入，避免 Windows 命令行编码问题。

import { spawn } from 'node:child_process';
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export class EdgeError extends Error {
  constructor(message, code = 'EDGE_FAILED') {
    super(message);
    this.name = 'EdgeError';
    this.code = code;
  }
}

/** 把 speed 倍率折算成 Edge 的 rate 百分比，叠加配置里的基础 rate。 */
export function rateForSpeed(baseRate = '-8%', speed = 1) {
  const match = /^([+-]?)(\d+(?:\.\d+)?)\s*%?$/.exec(String(baseRate).trim());
  const base = match ? Number(match[2]) * (match[1] === '-' ? -1 : 1) : 0;
  const factor = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const total = Math.max(-90, Math.min(90, Math.round(base + (factor - 1) * 100)));
  return `${total >= 0 ? '+' : ''}${total}%`;
}

function runEdge(cfg, args, { signal, timeoutMs = 180000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cfg.edge.python, ['-m', 'edge_tts', ...args], { windowsHide: true });
    let stdouterr = '';
    let settled = false;
    const done = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      done(new EdgeError(`edge-tts 超时（${timeoutMs}ms）`, 'EDGE_TIMEOUT'));
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', (chunk) => { stdouterr += chunk; });
    child.stderr?.on('data', (chunk) => { stdouterr += chunk; });
    child.on('error', (error) => {
      done(new EdgeError(`无法运行 edge-tts（${cfg.edge.python}）：${error.message}`, 'EDGE_NO_BINARY'));
    });
    child.on('exit', (code) => {
      if (code === 0) return done(null, { code, output: stdouterr });
      const tail = stdouterr.trim().split('\n').slice(-8).join('\n');
      done(new EdgeError(`edge-tts 退出码 ${code}\n${tail}`, 'EDGE_FAILED'));
    });
    signal?.addEventListener('abort', () => {
      child.kill();
      done(new EdgeError('Edge TTS 被取消', 'EDGE_ABORTED'));
    }, { once: true });
  });
}

/**
 * 合成一段中性干声。
 * @returns {Promise<{file: string, bytes: number, rate: string}>}
 */
export async function synthesizeEdge(cfg, { text, outFile, voice, rate, speed = 1, signal, timeoutMs } = {}) {
  if (!existsSync(cfg.edge.python)) {
    throw new EdgeError(
      `找不到 edge-tts 的 Python：${cfg.edge.python}\n需要先建 venv 并安装 edge-tts（Phase 4 的 setup.ps1 会做）。`,
      'EDGE_MISSING_PYTHON',
    );
  }
  const content = String(text ?? '').trim();
  if (!content) throw new EdgeError('干声文本为空', 'EDGE_EMPTY_TEXT');

  const textFile = `${outFile}.txt`;
  writeFileSync(textFile, content, 'utf8');
  const effectiveRate = rate || rateForSpeed(cfg.edge.rate, speed);
  try {
    await runEdge(cfg, [
      '--file', textFile,
      '--voice', voice || cfg.edge.voice,
      // 必须用 = 形式：'-8%' 看起来像选项，argparse 会把它当成缺参数
      `--rate=${effectiveRate}`,
      '--write-media', outFile,
      '--no-progress',
    ], { signal, timeoutMs });
  } finally {
    rmSync(textFile, { force: true });
  }

  if (!existsSync(outFile)) throw new EdgeError('edge-tts 没有产出音频文件', 'EDGE_NO_OUTPUT');
  const bytes = statSync(outFile).size;
  if (bytes < 512) throw new EdgeError(`edge-tts 产出的文件太小（${bytes} B），大概是空的`, 'EDGE_EMPTY_OUTPUT');
  return { file: outFile, bytes, rate: effectiveRate };
}

/** 生成给 MP3 用的文件名（edge 输出 mp3）。 */
export function edgeOutputName(dir, index) {
  return path.join(dir, `dry-${String(index).padStart(3, '0')}.mp3`);
}
