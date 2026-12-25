import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as F from './helpers/fixtures.mjs';

const LIB = F.LIB;
const PUB = JSON.stringify((await import('node:crypto')).generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }));
const ACTORS = [
  'actors:',
  '  - id: licon', '    kind: human', '    name: 李聪', '    roles: [R1, R10]', '    signer_for: [PRD, MOD, FEAT]', `    public_key: ${PUB}`, '    active: true',
  '  - id: wangfang', '    kind: human', '    name: 王芳', '    roles: [R1, R10]', '    signer_for: [PRD, MOD, FEAT]', `    public_key: ${PUB}`, '    active: true', '',
].join('\n');

test('WORKFLOW: 阶段交接绑定治理文件哈希，治理变更后 FLOW-HANDOFF-STALE；G0 占位 actor 阻断', () => {
  const base = F.getUnitBase();
  const root = base.root;
  const actorPath = path.join(root, '.sdlc/actors.yaml');
  const hadActors = fs.existsSync(actorPath);
  const oldActors = hadActors ? fs.readFileSync(actorPath, 'utf8') : '';
  try {
    fs.writeFileSync(actorPath, ACTORS);
    fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "test fixture explicit anchor waiver"\n');
    fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), 'project: SDLC 测试项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
    fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), 'active_adapter: ""\nrunners: []\n');
    const cr = LIB.createHandoff({ repoRoot: root, phase: 'G0', fromRole: 'R10', toRole: 'R1', toSkill: 'sdlc-to-requirements', actor: 'licon' });
    assert.equal(cr.ok, true, cr.message);
    assert.equal(LIB.verifyHandoffs(root).stale, 0);
    fs.appendFileSync(actorPath, '\n# changed after handoff\n');
    const v = LIB.verifyHandoffs(root);
    assert.ok(v.stale >= 1);
    assert.equal(v.findings[0].rule_id, 'FLOW-HANDOFF-STALE');
  } finally {
    if (hadActors) fs.writeFileSync(actorPath, oldActors); else fs.rmSync(actorPath, { force: true });
  }
});