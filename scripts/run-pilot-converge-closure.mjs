#!/usr/bin/env node
// WP-11 试点收敛闭环：同一 TASK 先 converge 检出缺口 → 修复代码/测试/证据 → 再 converge 0 缺口。
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(REPO, 'tools', 'gate', 'dist', 'sdlc-gate.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-pilot-converge-'));
const write = (rel, content) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); };
const taskRel = 'docs/tasks/TASK-PILOT-01-demo.md';
const run = () => spawnSync(process.execPath, [CLI, 'converge', '--file', taskRel, '--files', 'src/demo.ts,tests/demo.test.ts', '--json'], { cwd: root, encoding: 'utf8' });
let report = { schemaVersion: 'pilot-converge-closure/v1', generatedAt: new Date().toISOString(), mode: 'sandbox-real-cli-run', ok: false };
try {
  write(taskRel, ['---', 'code: TASK-PILOT-01', 'status: draft', 'template_version: v2.1', 'title: 试点收敛闭环', 'write_scope:', '  - "src/**"', '  - "tests/**"', '---', '', '# 试点收敛闭环', '', '## 完成判据', '', '- [x] 金额使用 BIGINT 分', '- [x] 提供自动化测试', ''].join('\n'));
  write('src/demo.ts', '// TODO: implement\nexport const amount = 0;\n');
  write('tests/demo.test.ts', '// TODO: add test\n');
  const first = run(); let j1 = null; try { j1 = JSON.parse(first.stdout); } catch {}
  const gaps = j1?.gaps || [];
  report.first = { exit: first.status, ok: j1?.ok, rule_id: j1?.rule_id, gap_count: gaps.length, classes: [...new Set(gaps.map((g) => g.class))], repair_tasks: j1?.repair_tasks || [] };
  // Fix the pilot implementation and test evidence, then rerun converge on the same TASK.
  write('src/demo.ts', 'export const amount = 100; // minimal currency unit\n');
  write('tests/demo.test.ts', 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { amount } from "../src/demo.ts";\ntest("amount is integer minor unit", () => assert.equal(amount, 100));\n');
  // Update TASK completion evidence to point to the real test command output.
  write(taskRel, ['---', 'code: TASK-PILOT-01', 'status: draft', 'template_version: v2.1', 'title: 试点收敛闭环', 'write_scope:', '  - "src/**"', '  - "tests/**"', '---', '', '# 试点收敛闭环', '', '## 完成判据', '', '- [x] 金额使用 BIGINT 分', '- [x] 提供自动化测试（node --test tests/demo.test.ts 通过）', ''].join('\n'));
  const second = run(); let j2 = null; try { j2 = JSON.parse(second.stdout); } catch {}
  report.second = { exit: second.status, ok: j2?.ok, rule_id: j2?.rule_id, gap_count: j2?.gap_count ?? (j2?.gaps || []).length, gaps: j2?.gaps || [] };
  report.ok = first.status !== 0 && (j1?.ok === false) && gaps.length > 0 && second.status === 0 && j2?.ok === true && (report.second.gap_count === 0);
} catch (e) { report.error = String(e?.stack || e); }
finally { fs.rmSync(root, { recursive: true, force: true }); }
const out = path.join(REPO, 'evals', 'reports', 'pilot-converge-closure.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
console.log(`[pilot-converge] ${report.ok ? 'PASS' : 'FAIL'} first_gaps=${report.first?.gap_count ?? 'n/a'} second_ok=${report.second?.ok}`);
process.exit(report.ok ? 0 : 1);