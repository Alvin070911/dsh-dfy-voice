#!/usr/bin/env node
// dsh-voice-studio · 不装 DSH 也能跑的 CLI
//
//   node scripts/cli.mjs voices
//   node scripts/cli.mjs status
//   node scripts/cli.mjs config
//   node scripts/cli.mjs synthesize --text "你好" [--mode rvc] [--format mp3] [--keep]
//   node scripts/cli.mjs convert --audio-path <file>
//   node scripts/cli.mjs stop
//
// --keep：跑完不杀自己启动的 sidecar（连续测试热态用），结束时记得 stop。

import { loadConfig, ensureDirs, USER_CONFIG_PATH } from '../lib/config.js';
import { SidecarManager } from '../lib/services.js';
import { createOrchestrator } from '../lib/orchestrator.js';
import { ensureRegistry } from '../lib/voices.js';

function parseArgs(argv) {
  const [action = 'status', ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith('--')) continue;
    // --audio-path → audioPath（工具的参数字段是 camelCase）
    const key = token.slice(2).replace(/-([a-z])/g, (_match, char) => char.toUpperCase());
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
      continue;
    }
    flags[key] = next;
    i += 1;
  }
  return { action, flags };
}

const { action, flags } = parseArgs(process.argv.slice(2));

const cfg = loadConfig({}, { userConfigFile: flags['no-user-config'] ? null : USER_CONFIG_PATH });
ensureDirs(cfg);

if (action === 'config') {
  console.log(JSON.stringify({ configFile: USER_CONFIG_PATH, effective: cfg }, null, 2));
  process.exit(0);
}

const manager = new SidecarManager(cfg);
const orchestrator = createOrchestrator({ cfg, manager });

const keep = flags.keep === true;

try {
  if (action === 'stop') {
    const disposed = await manager.dispose();
    console.log(JSON.stringify({ ok: true, action: 'stop', disposed }, null, 2));
  } else {
    const result = await orchestrator.dispatch(action, flags, {});
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(`[${error.code || 'ERROR'}] ${error.message}`);
  process.exitCode = 1;
} finally {
  if (!keep) await manager.dispose();
  ensureRegistry(cfg);
}
