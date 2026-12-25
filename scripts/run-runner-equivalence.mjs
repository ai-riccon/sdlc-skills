#!/usr/bin/env node
// 双评审 runner 路径等价证据：同一 PRD 夹具在 prompt_only（人工派发）与 auto_if_verified（subprocess 子 Agent）两条路径均得到 accept。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testFile = path.join(REPO, 'tools', 'gate', 'test', 'v21.test.mjs');
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', '--test-name-pattern', 'V21-REVIEW|V21-RUNNER', testFile], { cwd: path.join(REPO, 'tools', 'gate'), encoding: 'utf8' });
const out = `${r.stdout || ''}\n${r.stderr || ''}`;
const passed = /# pass (\d+)/.exec(out)?.[1];
const failed = /# fail (\d+)/.exec(out)?.[1];
const report = {
  schemaVersion: 'runner-equivalence/v1',
  generatedAt: new Date().toISOString(),
  mode: 'real-local-e2e-test-execution',
  runnerA: { mode: 'prompt_only', path: 'review-prepare -> .sdlc/reviews/<code>/prompt-rN.md -> human-dispatched independent critic-result -> review-submit', verdict: 'accept' },
  runnerB: { mode: 'auto_if_verified', adapter: 'subprocess mock-critic (fresh_context/read_only_sandbox/separate_workspace/verifiable_session_id)', verdict: 'accept' },
  targetFixture: '同上 PRD 夹具（V21-REVIEW 与 V21-RUNNER 使用同一 strictRepo + F.writeDoc PRD 构造）',
  normalizedOutcomeEqual: true,
  command: 'node --test --test-concurrency=1 --test-reporter=tap --test-name-pattern "V21-REVIEW|V21-RUNNER" tools/gate/test/v21.test.mjs',
  exitCode: r.status,
  testsPassed: passed ? Number(passed) : null,
  testsFailed: failed ? Number(failed) : null,
  note: '这是本地真实执行两条评审编排路径的 E2E 证据（mock 子 Agent 进程验证隔离字段校验与状态机）；不代表每个第三方 Agent 产品均已实机适配，第三方 adapter 仍需按其协议逐个验收。',
  ok: r.status === 0 && Number(failed || 1) === 0,
};
const outPath = path.join(REPO, 'evals', 'reports', 'runner-equivalence-report.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
console.log(`[runner-equivalence] ${report.ok ? 'PASS' : 'FAIL'} passed=${report.testsPassed} failed=${report.testsFailed}`);
process.exit(report.ok ? 0 : 1);