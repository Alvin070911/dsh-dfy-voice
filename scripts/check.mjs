#!/usr/bin/env node
// dsh-voice-studio · 语法检查：node --check 覆盖 lib / scripts / test / index.js
//
//   node scripts/check.mjs

import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dirs = ['lib', 'scripts', 'test'];
const skip = new Set(['node_modules', '.git']);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (skip.has(entry)) continue;
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walk(full));
    else if (/\.(js|mjs)$/.test(entry)) out.push(full);
  }
  return out;
}

const files = [path.join(root, 'index.js')];
for (const dir of dirs) {
  try {
    files.push(...walk(path.join(root, dir)));
  } catch {
    // 目录还没建（后续阶段补）
  }
}

let failed = 0;
for (const file of files.sort()) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  const rel = path.relative(root, file);
  if (result.status === 0) {
    console.log(`ok   ${rel}`);
    continue;
  }
  failed += 1;
  console.error(`FAIL ${rel}`);
  console.error(result.stderr?.trim() || result.stdout?.trim() || '');
}

console.log(`\n${files.length - failed}/${files.length} 个文件语法通过`);
process.exit(failed ? 1 : 0);
