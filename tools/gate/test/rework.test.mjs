import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from './helpers/fixtures.mjs';

test('REWORK: Wilson 上界公式、零事件样本门槛与未冻结基线不得宣称 100×', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-rework-test-' });
  const need30 = F.LIB.requiredHandoffsForZeroEvent(0.3);
  assert.ok(need30 > 0);
  assert.ok(F.LIB.wilsonUpper(0, need30) < 0.003);
  assert.ok(F.LIB.wilsonUpper(0, need30 - 1) >= 0.003);
  const m = F.LIB.computeReworkMetrics({ repoRoot: root });
  assert.equal(m.claimedRework100xSupported, false);
  assert.ok(Array.isArray(m.claim_blockers) && m.claim_blockers.length > 0);
});