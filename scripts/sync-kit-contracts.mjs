#!/usr/bin/env node
/**
 * kit 契约镜像同步（v3.0.0）。
 *
 * 背景：sdlc-install/assets/kit/contracts 是仓库 contracts/ 的只读镜像（kit-policy replacePrefixes 含 contracts/），
 * scripts/verify-kit.ps1 会双向比对哈希；历史上只能手工复制，容易漂移。本脚本提供唯一同步入口。
 *
 * 用法：
 *   node scripts/sync-kit-contracts.mjs           # 同步（仓库 contracts/ → kit contracts/），打印变更清单
 *   node scripts/sync-kit-contracts.mjs --check   # 只比对不写盘，存在差异 exit 1
 *   node scripts/sync-kit-contracts.mjs --json    # 结构化输出（可与 --check 组合）
 *
 * 约束：
 *   - 只写 sdlc-install/assets/kit/contracts/，绝不反向修改仓库 contracts/。
 *   - 不删除 kit 中存在但仓库缺失的文件（删除属破坏性操作，交由人工确认后处理），仅报告。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(rootDir, 'contracts');
const dstRoot = path.join(rootDir, 'sdlc-install', 'assets', 'kit', 'contracts');
const args = new Set(process.argv.slice(2));
const checkOnly = args.has('--check');
const jsonMode = args.has('--json');

for (const a of args) {
  if (!['--check', '--json'].includes(a)) {
    process.stderr.write(`未知参数：${a}\n用法：node scripts/sync-kit-contracts.mjs [--check] [--json]\n`);
    process.exit(2);
  }
}
if (!fs.existsSync(srcRoot) || !fs.existsSync(dstRoot)) {
  process.stderr.write(`缺少目录：${!fs.existsSync(srcRoot) ? srcRoot : dstRoot}\n`);
  process.exit(2);
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const srcFiles = walk(srcRoot).map((p) => path.relative(srcRoot, p).replace(/\\/g, '/')).sort();
const dstFiles = walk(dstRoot).map((p) => path.relative(dstRoot, p).replace(/\\/g, '/')).sort();
const dstSet = new Set(dstFiles);

const missingInKit = srcFiles.filter((f) => !dstSet.has(f));
const orphanInKit = dstFiles.filter((f) => !srcFiles.includes(f));
const changed = [];
const identical = [];

for (const rel of srcFiles) {
  const s = path.join(srcRoot, rel);
  const d = path.join(dstRoot, rel);
  if (!fs.existsSync(d)) { changed.push(rel); continue; }
  const a = fs.readFileSync(s);
  const b = fs.readFileSync(d);
  if (a.equals(b)) identical.push(rel);
  else changed.push(rel);
}

const result = {
  ok: changed.length === 0 && orphanInKit.length === 0,
  mode: checkOnly ? 'check' : 'write',
  total: srcFiles.length,
  identical: identical.length,
  changed,
  missingInKit,
  orphanInKit,
};

if (!checkOnly && changed.length) {
  for (const rel of changed) {
    const s = path.join(srcRoot, rel);
    const d = path.join(dstRoot, rel);
    fs.mkdirSync(path.dirname(d), { recursive: true });
    fs.copyFileSync(s, d);
  }
}

if (jsonMode) {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else {
  process.stdout.write(`[sync-kit-contracts] mode=${result.mode} 仓库 ${result.total} 个 / 一致 ${result.identical} / 待同步 ${changed.length}\n`);
  for (const rel of changed) process.stdout.write(`  ${checkOnly ? 'DIFF' : 'SYNC'} ${rel}\n`);
  if (orphanInKit.length) {
    process.stdout.write(`kit 中存在但仓库 contracts/ 缺失（不自动删除，需人工确认）：${orphanInKit.length}\n`);
    for (const rel of orphanInKit) process.stdout.write(`  ORPHAN ${rel}\n`);
  }
  process.stdout.write(result.ok || !checkOnly ? 'KIT-CONTRACTS OK\n' : 'KIT-CONTRACTS DRIFT\n');
}

process.exit(checkOnly && !result.ok ? 1 : 0);
