#!/usr/bin/env node
/**
 * 契约字段消费率检查：contracts/roles/permissions.json 中每个治理字段必须要么在 tools/gate/src 有实现读取点，
 * 要么在 permissions.json#enforcement.declarativeOnly 显式标注 enforced:false（declarative-only，2.1.x 不强制）。
 * 用法：node scripts/check-contract-enforcement.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const permPath = path.join(ROOT, 'contracts', 'roles', 'permissions.json');
const srcDir = path.join(ROOT, 'tools', 'gate', 'src');
const perms = JSON.parse(fs.readFileSync(permPath, 'utf8'));

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
};
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const source = walk(srcDir).sort().map((f) => stripComments(fs.readFileSync(f, 'utf8'))).join('\n');

const fields = [];
const add = (scope, key) => { const id = `${scope}.${key}`; if (!fields.some((f) => f.id === id)) fields.push({ id, key }); };
for (const k of ['protectedPaths', 'agentForbidden']) add('top', k);
for (const k of Object.keys(perms.signature || {})) add('signature', k);
for (const scope of ['roles', 'skills', 'docTypes']) {
  const seen = new Set();
  for (const obj of Object.values(perms[scope] || {})) {
    if (!obj || typeof obj !== 'object') continue;
    for (const k of Object.keys(obj)) {
      if (seen.has(k)) continue;
      seen.add(k);
      add(scope, k);
    }
  }
}

const declarative = perms.enforcement?.declarativeOnly || {};
const violations = [];
const results = [];
for (const f of fields) {
  const decl = declarative[f.id];
  if (decl) {
    if (decl.enforced !== false) violations.push(`${f.id}: declarativeOnly 条目必须显式 enforced:false`);
    else if (!String(decl.note || decl.reason || '').trim()) violations.push(`${f.id}: enforced:false 必须附带 note/reason 说明`);
    results.push({ field: f.id, enforced: false, mechanism: 'declarative-only', note: decl.note || decl.reason || '' });
    continue;
  }
  const re = new RegExp(`(^|[^A-Za-z0-9_$])${f.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_$]|$)`);
  if (re.test(source)) results.push({ field: f.id, enforced: true, mechanism: 'runtime-read' });
  else { results.push({ field: f.id, enforced: false, mechanism: 'missing' }); violations.push(`${f.id}: 无实现读取点且未标注 enforced:false`); }
}
for (const id of Object.keys(declarative)) {
  if (!fields.some((f) => f.id === id)) violations.push(`${id}: declarativeOnly 引用了不存在的契约字段路径`);
}

const enforcedCount = results.filter((r) => r.enforced).length;
const declarativeCount = results.filter((r) => r.mechanism === 'declarative-only').length;
const report = {
  ok: violations.length === 0,
  totalFields: fields.length,
  enforcedCount,
  declarativeOnlyCount: declarativeCount,
  accountedRate: fields.length ? Number(((enforcedCount + declarativeCount) / fields.length).toFixed(4)) : 1,
  runtimeReadRate: fields.length ? Number((enforcedCount / fields.length).toFixed(4)) : 1,
  violations,
  results,
};
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  console.log(`[contract-enforcement] ${report.ok ? 'OK' : 'FAIL'}：字段 ${report.totalFields}，运行时强制 ${enforcedCount}，声明性(enforced:false) ${declarativeCount}，未交代 ${violations.length}`);
  for (const v of violations) console.log(`  - ${v}`);
  if (!report.ok) {
    console.log('字段清单：' + results.filter((r) => r.mechanism === 'missing').map((r) => r.field).join(', '));
  }
}
process.exit(report.ok ? 0 : 1);
