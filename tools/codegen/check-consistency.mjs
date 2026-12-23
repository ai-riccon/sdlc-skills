#!/usr/bin/env node
/**
 * 契约与规范正文一致性独立 CLI（CI 门禁与本地一键核查共用）。
 * 运行内容：
 *   1. Codegen --check（59 个生成产物零漂移）
 *   2. collectContractConsistencyViolations（规范正文与 contracts/ 单一事实源交叉核对，含标题唯一性、生成块配对、禁用命名/分页写法等）
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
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
