#!/usr/bin/env node
/**
 * v4.0 一键验证聚合脚本：
 *   node scripts/verify-all.mjs             静态一致性（codegen/consistency/docs/rule-registry/kit-contracts/dist-src/supply-chain/verify-kit）
 *   node scripts/verify-all.mjs --full      静态 + typecheck + 行为测试（tools/gate/test/*.test.mjs）+ 0to1-demo + evals self-test
 *   node scripts/verify-all.mjs --release   --full + test-pack.ps1 黑盒回归
 * 任一失败最终 exit 1；参数未知或 --help 分别 exit 2/0。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
if (has('--help') || has('-h')) {
  console.log('用法：node scripts/verify-all.mjs [--full] [--release] [--help]');
  console.log('  --full     追加 typecheck、tools/gate 行为测试、examples/0to1-demo 与 evals/run-evals.mjs --self-test');
  console.log('  --release  等同 --full 且追加 pwsh scripts/test-pack.ps1');
  process.exit(0);
}
const unknown = argv.filter((a) => !['--full', '--release'].includes(a));
if (unknown.length) { console.error(`未知参数：${unknown.join(' ')}`); process.exit(2); }
const release = has('--release');
const full = has('--full') || release;

const steps = [];
function run(id, cmd, args, cwd = ROOT) {
  const label = `${cmd} ${args.join(' ')}`;
  process.stdout.write(`\n[verify-all] ▶ ${id}: ${label}\n`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: process.env });
  const ok = r.status === 0;
  steps.push({ id, ok, code: r.status, error: r.error ? r.error.message : null });
  if (!ok) {
    process.stdout.write(`[verify-all] ✖ ${id} FAILED（exit=${r.status}${r.error ? ` ${r.error.message}` : ''}）\n`);
  }
  return ok;
}
const nodeExe = process.execPath;
const pwshExe = 'pwsh';

// ---- 静态零漂移与供应链 ----
run('codegen-check', nodeExe, [path.join(ROOT, 'tools', 'codegen', 'generate.mjs'), '--check']);
run('check-consistency', nodeExe, [path.join(ROOT, 'tools', 'codegen', 'check-consistency.mjs')]);
run('check-docs', nodeExe, [path.join(ROOT, 'scripts', 'check-docs.mjs')]);
run('check-rule-registry', nodeExe, [path.join(ROOT, 'scripts', 'check-rule-registry.mjs')]);
run('kit-contracts-sync', nodeExe, [path.join(ROOT, 'scripts', 'sync-kit-contracts.mjs'), '--check']);
run('verify-dist-src', nodeExe, [path.join(ROOT, 'scripts', 'verify-dist-src.mjs')]);
run('verify-supply-chain', nodeExe, [path.join(ROOT, 'scripts', 'verify-supply-chain.mjs')]);
run('verify-kit', pwshExe, ['-NoProfile', '-File', path.join(ROOT, 'scripts', 'verify-kit.ps1')]);

if (full) {
  const gateDir = path.join(ROOT, 'tools', 'gate');
  run('typecheck', nodeExe, [path.join(gateDir, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], gateDir);
  const testFiles = fs.readdirSync(path.join(gateDir, 'test')).filter((f) => f.endsWith('.test.mjs')).sort()
    .map((f) => path.join('test', f));
  run('tests', nodeExe, ['--test', '--test-concurrency=1', ...testFiles], gateDir);
  run('0to1-demo', nodeExe, [path.join(ROOT, 'examples', '0to1-demo', 'run-demo.mjs')]);
  run('evals-self-test', nodeExe, [path.join(ROOT, 'evals', 'run-evals.mjs'), '--self-test']);
}
if (release) {
  run('test-pack', pwshExe, ['-NoProfile', '-File', path.join(ROOT, 'scripts', 'test-pack.ps1')]);
}

const failed = steps.filter((s) => !s.ok);
console.log(`\n[verify-all] 汇总：${steps.length - failed.length}/${steps.length} 通过` + (failed.length ? `；失败：${failed.map((s) => s.id).join(', ')}` : ''));
process.exit(failed.length ? 1 : 0);
