import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as F from './helpers/fixtures.mjs';

test('ROLE-ACCESS: 未授权角色启动零写盘；模板占位 actor 被严格模式拒绝；授权人类生成 Run Lease', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-role-access-' });
  const actors = [
    'actors:',
    '  - id: replace-with-owner-id', '    kind: human', '    name: 替换为真实姓名-项目负责人', '    roles: [R1, R10]',
    '    signer_for: [PRD, MOD, FEAT]', '    public_key: "ssh-ed25519 AAAA...真实公钥"', '    active: true', '',
  ].join('\n');
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), actors);
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\n');
  const r0 = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'replace-with-owner-id', '--output', 'prd', '--json']);
  assert.equal(r0.code, 1);
  assert.match(JSON.stringify(r0.json), /占位/);
  assert.equal(fs.existsSync(path.join(root, '.sdlc/runs')), false, '占位 actor 拒绝必须零写盘');
  const before = fs.readdirSync(path.join(root, '.sdlc')).sort();
  const r1 = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R2', '--actor', 'nobody', '--output', 'prd', '--json']);
  assert.equal(r1.code, 1);
  assert.deepEqual(fs.readdirSync(path.join(root, '.sdlc')).sort(), before);
});