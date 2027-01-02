import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempDir, writeText, runGate } from './helpers/sandbox.mjs';

test('archive：受控命令把 docs/ 下文件原样移动到 docs/.archive/YYYYMMDD/原相对路径', () => {
  const root = makeTempDir('sdlc-archive-');
  const rel = 'docs/requirements/auth/auth-feat-01-login-session.md';
  const content = '---\nversion: v1.0\n---\n\n# 会话\n\n原始内容\n';
  writeText(root, rel, content);

  const res = runGate(root, ['archive', '--file', rel, '--date', '20270103']);
  assert.equal(res.code, 0, res.out);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.command, 'archive');
  assert.equal(res.json.source, rel);
  assert.equal(res.json.archived, `docs/.archive/20270103/${rel}`);
  assert.equal(res.json.date, '20270103');
  assert.equal(res.json.bytes, Buffer.byteLength(content, 'utf8'));
  assert.match(res.json.sha256, /^sha256:[0-9a-f]{64}$/);
  assert.equal(fs.existsSync(path.join(root, rel)), false);
  assert.equal(fs.readFileSync(path.join(root, res.json.archived), 'utf8'), content);

  const human = runGate(root, ['archive', '--file', rel, '--date', '20270103'], { json: false });
  assert.equal(human.code, 2, human.out);
  assert.match(human.out, /FAIL/);
});

test('archive：缺失源、重复归档、已有目标、非法日期与越界路径 fail-closed exit 2', () => {
  const root = makeTempDir('sdlc-archive-neg-');
  const rel = 'docs/design/auth/auth-api-001-card.openapi.yaml';
  writeText(root, rel, 'openapi: "3.1.0"\n');

  const noFile = runGate(root, ['archive']);
  assert.equal(noFile.code, 2, noFile.out);
  assert.equal(noFile.json.rule_id, 'GATE-ARGS-UNKNOWN');

  const missing = runGate(root, ['archive', '--file', 'docs/design/auth/nope.md', '--date', '20270103']);
  assert.equal(missing.code, 2, missing.out);
  assert.equal(missing.json.rule_id, 'GATE-ENV-NO-DOCS');

  const badDate = runGate(root, ['archive', '--file', rel, '--date', '20271399']);
  assert.equal(badDate.code, 2, badDate.out);
  assert.equal(badDate.json.rule_id, 'GATE-ARGS-UNKNOWN');

  writeText(root, 'README.md', '# readme\n');
  const outside = runGate(root, ['archive', '--file', 'README.md', '--date', '20270103']);
  assert.equal(outside.code, 2, outside.out);
  assert.equal(outside.json.rule_id, 'GATE-ARGS-UNKNOWN');

  const already = runGate(root, ['archive', '--file', 'docs/.archive/20270103/x.md', '--date', '20270103']);
  assert.equal(already.code, 2, already.out);

  const destRel = `docs/.archive/20270103/${rel}`;
  writeText(root, destRel, 'existing archive');
  const conflict = runGate(root, ['archive', '--file', rel, '--date', '20270103']);
  assert.equal(conflict.code, 2, conflict.out);
  assert.match(conflict.json.message, /已存在/);
  assert.equal(fs.readFileSync(path.join(root, destRel), 'utf8'), 'existing archive');
  assert.equal(fs.existsSync(path.join(root, rel)), true);

  fs.rmSync(path.join(root, destRel));
  const first = runGate(root, ['archive', '--file', rel, '--date', '20270103']);
  assert.equal(first.code, 0, first.out);
  const second = runGate(root, ['archive', '--file', rel, '--date', '20270103']);
  assert.equal(second.code, 2, second.out);
});
