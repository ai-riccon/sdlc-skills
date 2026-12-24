import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';

test('READABILITY: 结构维度=6 且干净基线文档零 DOC-READABILITY', () => {
  const base = F.getUnitBase();
  const ctx = F.LIB.buildRepoContext({ repoRoot: base.root });
  const prd = ctx.docs.find(d => d.type === 'PRD' && d.status === 'effective');
  assert.ok(prd, '基线应包含已生效 PRD');
  const findings = F.LIB.runReadabilityRules(ctx, [prd]);
  assert.deepEqual(findings.filter(f => f.rule_id === 'DOC-READABILITY'), []);
  assert.equal((F.LIB.READABILITY.structuralChecks || []).length, 6);
});