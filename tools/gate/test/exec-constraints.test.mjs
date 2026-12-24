import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as F from './helpers/fixtures.mjs';

const LIB = F.LIB;

function templateRaw(root) {
  return fs.readFileSync(path.join(root, 'docs/00-governance/templates/task-pack-template.md'), 'utf8');
}

test('EXEC-CONSTRAINTS: 严格项目 TASK 缺 doc_scope/allowed_commands/denied_actions/environment 被 EXEC-SCOPE-GATE 拦截', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-exec-constraints-' });
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), 'actors: []\n');
  const stripped = templateRaw(root)
    .replace(/^doc_scope:\n(?:  - .*\n)+/m, '')
    .replace(/^allowed_commands:\n(?:  - .*\n)+/m, '')
    .replace(/^denied_actions:\n(?:  - .*\n)+/m, '')
    .replace(/^environment:.*\n/m, '');
  const abs = path.join(root, 'docs/tasks/auth-task-constraints.md');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, stripped, 'utf8');
  const doc = LIB.parseDocFromRaw(abs, stripped, root);
  const ctx = { repoRoot: root, docs: [doc], docsByCode: new Map([[doc.code, [doc]]]) };
  const findings = LIB.runScopeGateRules(ctx, { taskCode: doc.code });
  const msgs = findings.map(f => f.message).join('\n');
  assert.match(msgs, /doc_scope/);
  assert.match(msgs, /allowed_commands/);
  assert.match(msgs, /denied_actions/);
  assert.match(msgs, /environment/);
});

test('EXEC-CONSTRAINTS: TASK blocked_by 引用不存在/自身/未完成前置任务均报 EXEC-TASK-BLOCKED', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-blocked-by-' });
  const raw = templateRaw(root).replace(/^blocked_by:.*$/m, 'blocked_by:\n  - TASK-AUTH-09-99');
  const abs = path.join(root, 'docs/tasks/auth-task-blocked.md');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, raw, 'utf8');
  const doc = LIB.parseDocFromRaw(abs, raw, root);
  const ctx = { repoRoot: root, docs: [doc], docsByCode: new Map([[doc.code, [doc]]]) };
  const bad = LIB.runTaskBlockedByRule(ctx, doc);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].rule_id, 'EXEC-TASK-BLOCKED');
  assert.match(bad[0].message, /不存在/);

  const selfRaw = templateRaw(root).replace(/^blocked_by:.*$/m, `blocked_by:\n  - ${doc.code}`);
  fs.writeFileSync(abs, selfRaw, 'utf8');
  const selfDoc = LIB.parseDocFromRaw(abs, selfRaw, root);
  const selfBad = LIB.runTaskBlockedByRule({ ...ctx, docs: [selfDoc], docsByCode: new Map([[selfDoc.code, [selfDoc]]]) }, selfDoc);
  assert.ok(selfBad.some(f => /自身/.test(f.message)));
});

test('EXEC-CONSTRAINTS: 严格项目缺少非空 constitution.yaml 时 preflight 报 EXEC-CONSTITUTION-CHECK', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-constitution-' });
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), 'actors: []\n');
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "test fixture explicit anchor waiver"\n');
  fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), '# only comment\n');
  const r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--json']);
  assert.match(JSON.stringify(r.json), /EXEC-CONSTITUTION-CHECK/);
});