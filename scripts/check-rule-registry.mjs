#!/usr/bin/env node
/**
 * 规则登记完整性门禁（v3.0.0 / K3）。
 *
 * 校验目标：引擎与治理脚本实际发射（emit）的每一个 rule_id 都必须在 contracts/rules.json 登记，
 * 防止「引擎报错但契约查不到规则」「--rules 无法过滤」「规则卡片缺失」三类漂移。
 *
 * 登记来源（任一命中即视为已登记）：
 *   - contracts/rules.json: rules[]（38 条机器规则电池基线）
 *   - contracts/rules.json: e2eRules[]（E2E/场景规则）
 *   - contracts/rules.json: processRules[]（流程/签发/例外/环境类规则，v3.0.0 新增）
 *   - contracts/rules.json: ruleAliases[]（id 与 canonicalRuleId）
 *
 * 发射来源：tools/gate/src 下的 .ts 与 scripts 下的 .mjs 中出现在规则发射上下文里的 ID 字面量。
 *
 * 用法：
 *   node scripts/check-rule-registry.mjs            # 校验，违规 exit 1
 *   node scripts/check-rule-registry.mjs --json     # 输出结构化结果
 *   node scripts/check-rule-registry.mjs --list     # 仅列出未登记 ID（用于补登）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

const ID_RE = /['"]([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)['"]/g;
// 规则发射上下文：finding()/push()/err()/warn()/record()/rule_id/ruleId 等
const EMIT_CONTEXT_RE = /\bfinding\s*\(|\bpush\s*\(|\bpushOn\s*\(|\berr\s*\(|\bwarn\s*\(|\brecord\s*\(|rule_id|ruleId|ruleIds|emitRule|ruleIdsToCheck|\bRULES?\b/;
// 明显不是规则 ID 的常量白名单（协议/标准/载荷标识/示例编号）
const IGNORE_IDS = new Set([
  'SHA-256', 'SHA-1', 'UTF-8', 'UTF-16', 'ISO-8601', 'RFC-3339', 'HTTP-404', 'HTTP-409', 'HTTP-500',
  'SDLC-APPROVAL', 'SDLC-REVIEW-RESULT', 'SDLC-KIT', 'PROJECT-CUSTOM', 'OPENAPI-3', 'JSON-SCHEMA',
  'SSH-ED25519', 'OPENPGP', 'BASE64', 'GIT-HEAD', 'NODE-MAJOR', 'API-ITEM', 'NON-P0', 'P0-P1',
  'ADR-NNNN', // lint.ts 报错文案中的编号格式示例，非规则 ID
  'REVIEW-SC-001', // verify-supply-chain 自检载荷的 review_id，非规则 ID
]);

function walk(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, predicate, out);
    else if (predicate(p)) out.push(p);
  }
  return out;
}

export function loadRegistry() {
  const rulesPath = path.join(rootDir, 'contracts', 'rules.json');
  const rulesJson = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  const registered = new Map();
  const add = (id, source) => {
    if (!id) return;
    if (!registered.has(String(id))) registered.set(String(id), source);
  };
  for (const r of rulesJson.rules || []) add(r.id, 'rules');
  for (const r of rulesJson.e2eRules || []) add(r.id, 'e2eRules');
  for (const r of rulesJson.processRules || []) add(r.id, 'processRules');
  for (const r of rulesJson.ruleAliases || []) {
    add(r.id, 'ruleAliases');
    add(r.canonicalRuleId, 'ruleAliases.canonical');
  }
  return { rulesJson, registered };
}

export function collectEmitted() {
  const scan = (files) => {
    const emitted = new Map();
    for (const abs of files) {
      const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
      const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (!EMIT_CONTEXT_RE.test(line)) return;
        for (const m of line.matchAll(ID_RE)) {
          const id = m[1];
          if (IGNORE_IDS.has(id)) continue;
          if (!emitted.has(id)) emitted.set(id, []);
          emitted.get(id).push(`${rel}:${idx + 1}`);
        }
      });
    }
    return emitted;
  };
  const engineFiles = walk(path.join(rootDir, 'tools', 'gate', 'src'), (p) => p.endsWith('.ts')).sort();
  const scriptFiles = walk(path.join(rootDir, 'scripts'), (p) => p.endsWith('.mjs')).sort();
  return { engine: scan(engineFiles), scripts: scan(scriptFiles) };
}

const { registered } = loadRegistry();
const emitted = collectEmitted();
const engineEmitted = emitted.engine;
const scriptEmitted = emitted.scripts;
const unregistered = [...engineEmitted.keys()].filter((id) => !registered.has(id)).sort();
const scriptOnly = [...scriptEmitted.keys()].filter((id) => !registered.has(id) && !engineEmitted.has(id)).sort();
const registeredNotEmitted = [...registered.entries()]
  .filter(([id, source]) => !engineEmitted.has(id) && source !== 'ruleAliases' && source !== 'ruleAliases.canonical')
  .map(([id, source]) => ({ id, source }))
  .sort((a, b) => a.id.localeCompare(b.id, 'en'));

const result = {
  ok: unregistered.length === 0,
  registeredCount: registered.size,
  engineEmittedCount: engineEmitted.size,
  unregistered,
  unregisteredSites: Object.fromEntries(unregistered.map((id) => [id, engineEmitted.get(id).slice(0, 3)])),
  registeredNotEmitted,
  // 治理脚本自检码（PILOT-READINESS-* / PROMOTION-EVIDENCE-* / REPORT-VERSION-STALE 等）不属于门禁规则体系：
  // 不参与 --rules 过滤、规则卡片与变异基线，仅在此列出以便发现新增漂移。
  scriptCheckIds: scriptOnly,
};

if (args.has('--list')) {
  process.stdout.write(unregistered.join('\n') + (unregistered.length ? '\n' : ''));
  process.exit(0);
}
if (args.has('--json')) {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else {
  process.stdout.write(`规则登记校验：登记 ${result.registeredCount} 个 / 引擎发射 ${result.engineEmittedCount} 个\n`);
  if (unregistered.length) {
    process.stdout.write(`引擎发射但未登记的 ID（${unregistered.length}）：\n`);
    for (const id of unregistered) process.stdout.write(`  - ${id}  ← ${result.unregisteredSites[id].join(', ')}\n`);
  }
  if (registeredNotEmitted.length) {
    process.stdout.write(`已登记但未在引擎发射上下文出现（${registeredNotEmitted.length}，仅提示）：\n`);
    for (const x of registeredNotEmitted) process.stdout.write(`  - ${x.id}（${x.source}）\n`);
  }
  if (scriptOnly.length) {
    process.stdout.write(`治理脚本自检码（${scriptOnly.length}，不纳入门禁规则体系，仅提示）：\n`);
    for (const id of scriptOnly) process.stdout.write(`  - ${id}\n`);
  }
  process.stdout.write(result.ok ? 'RULE-REGISTRY OK\n' : 'RULE-REGISTRY FAILED\n');
}
process.exit(result.ok ? 0 : 1);
