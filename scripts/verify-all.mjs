#!/usr/bin/env node
/**
 * 一键验证聚合脚本（v3.0.0）：
 *   node scripts/verify-all.mjs           静态一致性（codegen/consistency/文档门禁/契约消费/规则登记/供应链/dist-src/verify-kit）
 *   node scripts/verify-all.mjs --full    静态 + typecheck + 全量测试 + golden/v21 离线评测 + demo 全流程
 *   node scripts/verify-all.mjs --release --full 另加 L4 变异测试（刷新入库报告）+ GBK 控制台黑盒 test-pack
 * 任何一步失败即最终 exit 1；步骤失败详情实时打印。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
if (has('--help') || has('-h')) {
  console.log('用法：node scripts/verify-all.mjs [--full] [--release] [--help]');
  process.exit(0);
}
const unknown = argv.filter((a) => !['--full', '--release'].includes(a));
if (unknown.length) { console.error(`未知参数：${unknown.join(' ')}`); process.exit(2); }
const full = has('--full') || has('--release');
const release = has('--release');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-verify-all-'));
const steps = [];
function run(id, cmd, args, cwd = ROOT) {
  process.stdout.write(`\n[verify-all] ▶ ${id}: ${cmd} ${args.join(' ')}\n`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: process.env });
  const ok = r.status === 0;
  steps.push({ id, ok, code: r.status, error: r.error ? r.error.message : null });
  if (!ok) process.stdout.write(`[verify-all] ✖ ${id} FAILED（exit=${r.status}${r.error ? ` ${r.error.message}` : ''}）\n`);
  return ok;
}

// ---- 静态一致性 ----
run('codegen-check', process.execPath, [path.join(ROOT, 'tools', 'codegen', 'generate.mjs'), '--check']);
run('check-consistency', process.execPath, [path.join(ROOT, 'tools', 'codegen', 'check-consistency.mjs')]);
run('check-docs', process.execPath, [path.join(ROOT, 'scripts', 'check-docs.mjs')]);
run('contract-enforcement', process.execPath, [path.join(ROOT, 'scripts', 'check-contract-enforcement.mjs')]);
run('rule-registry', process.execPath, [path.join(ROOT, 'scripts', 'check-rule-registry.mjs')]);
run('kit-contracts-sync', process.execPath, [path.join(ROOT, 'scripts', 'sync-kit-contracts.mjs'), '--check']);
run('supply-chain', process.execPath, [path.join(ROOT, 'scripts', 'verify-supply-chain.mjs')]);
run('verify-dist-src', process.execPath, [path.join(ROOT, 'scripts', 'verify-dist-src.mjs')]);
run('verify-kit', 'pwsh', ['-NoProfile', '-File', path.join(ROOT, 'scripts', 'verify-kit.ps1')]);

if (full) {
  const gateDir = path.join(ROOT, 'tools', 'gate');
  run('typecheck', process.execPath, [path.join(gateDir, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], gateDir);
  const testFiles = fs.readdirSync(path.join(gateDir, 'test')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => path.join('test', f));
  run('tests', process.execPath, ['--test', '--test-concurrency=1', ...testFiles], gateDir);
  run('golden-eval', process.execPath, [path.join(ROOT, 'evals', 'run-golden-eval.mjs'), '--out', path.join(tmp, 'golden-eval.json')]);
  run('v21-eval', process.execPath, [path.join(ROOT, 'evals', 'run-v21-eval.mjs'), '--out', path.join(tmp, 'v21-eval.json')]);
  run('demo-5', process.execPath, [path.join(ROOT, 'examples', '0to1-demo', 'run-demo.mjs')]);
  run('demo-full-flow', process.execPath, [path.join(ROOT, 'examples', '0to1-demo', 'run-full-flow.mjs')]);
}

if (release) {
  const gateDir = path.join(ROOT, 'tools', 'gate');
  run('mutation', process.execPath, [path.join(gateDir, 'test', 'mutation.mjs'), '--out', path.join(ROOT, 'evals', 'reports', 'mutation-report.json')], gateDir);
  run('test-pack', 'pwsh', ['-NoProfile', '-File', path.join(ROOT, 'scripts', 'test-pack.ps1')]);
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
const failed = steps.filter((s) => !s.ok);
console.log(`\n[verify-all] 汇总：${steps.length - failed.length}/${steps.length} 通过` + (failed.length ? `；失败：${failed.map((s) => s.id).join(', ')}` : ''));
process.exit(failed.length ? 1 : 0);
