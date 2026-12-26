#!/usr/bin/env node
/**
 * 契约、模板与技能一致性独立 CLI（v4.0）。
 * 运行内容：
 *   1. Codegen --check（21 模板 + 模板 README + 16 SKILL.md + 版本元数据零漂移）
 *   2. collectContractConsistencyViolations（契约结构 / 模板字段与正文 / SKILL 引用 / 版本与 ID 一致性）
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadContracts } from './generate.mjs';
import { collectContractConsistencyViolations } from './lib/contract-consistency.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const gen = spawnSync(process.execPath, [path.join(rootDir, 'tools/codegen/generate.mjs'), '--check'], { cwd: rootDir, encoding: 'utf8' });
if (gen.status !== 0) {
  process.stdout.write(gen.stdout || '');
  process.stderr.write(gen.stderr || '');
  process.exit(gen.status || 1);
}

const contracts = loadContracts(rootDir);
const violations = collectContractConsistencyViolations(rootDir, contracts, new Map());
if (violations.length > 0) {
  process.stdout.write(JSON.stringify({ ok: false, codegenCheck: true, violationCount: violations.length, violations }, null, 2) + '\n');
  process.exit(1);
}
process.stdout.write(JSON.stringify({ ok: true, codegenCheck: true, violationCount: 0, violations: [] }, null, 2) + '\n');
