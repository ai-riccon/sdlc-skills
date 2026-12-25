import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

test('REWORK-BASELINE: source/r/h/w/commit 强校验，非法参数失败且不写/不覆盖目标文件；CLI 透传 res.exitCode', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-rework-baseline-' });
  const out = path.join(root, 'tmp-rework-baseline.json');
  const sentinel = JSON.stringify({ sentinel: 'must-not-be-overwritten' }) + '\n';
  const base = { repoRoot: root, baselineId: 'BL-001', rBaseline: 0.3, h: 100, w: 30, source: 'measured', frozenCommit: '287e0437', out };
  const invalid = [
    { ...base, source: 'simulated' },
    { ...base, source: 'estimated' },
    { ...base, rBaseline: 2 },
    { ...base, rBaseline: 0 },
    { ...base, rBaseline: -0.1 },
    { ...base, h: 0 },
    { ...base, h: 1.5 },
    { ...base, w: -1 },
    { ...base, w: 101 },
    { ...base, frozenCommit: 'not-a-sha' },
    { ...base, frozenCommit: 'abc12' },
    { ...base, frozenCommit: 'g'.repeat(8) },
  ];
  for (const opts of invalid) {
    fs.writeFileSync(out, sentinel, 'utf8');
    const res = F.LIB.freezeBaseline(opts);
    assert.equal(res.ok, false, `非法参数必须失败：${JSON.stringify(opts)}`);
    assert.equal(res.exitCode, 2, `非法参数 exitCode 应为 2：${JSON.stringify(res)}`);
    assert.equal(fs.readFileSync(out, 'utf8'), sentinel, `非法参数不得写/覆盖目标文件：${JSON.stringify(opts)}`);
  }
  const cliCases = [
    ['--source', 'simulated'],
    ['--r-baseline', '2'],
    ['--h', '0'],
    ['--w', '-1'],
    ['--w', '11', '--h', '10'],
    ['--commit', 'xyz'],
  ];
  for (const extra of cliCases) {
    fs.writeFileSync(out, sentinel, 'utf8');
    const args = ['rework-baseline', '--id', 'BL-001', '--r-baseline', '0.3', '--h', '10', '--w', '3', '--source', 'measured', '--commit', '287e0437', '--out', out, ...extra, '--json'];
    const r = F.runCli(root, args);
    assert.equal(r.code, 2, `非法 CLI 参数必须 exit 2：${extra.join(' ')} -> ${r.code} ${r.stdout.slice(0, 300)}`);
    assert.equal(r.json?.ok, false);
    assert.equal(fs.readFileSync(out, 'utf8'), sentinel, `非法 CLI 参数不得覆盖目标文件：${extra.join(' ')}`);
  }
  // 合法参数仍成功（API + CLI）
  const okRes = F.LIB.freezeBaseline({ ...base, h: 100, w: 30 });
  assert.equal(okRes.ok, true, okRes.message);
  assert.equal(okRes.exitCode, 0);
  const saved = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(saved.source, 'measured');
  assert.equal(saved.r_baseline, 0.3);
  assert.match(saved.integrity_sha256, /^[0-9a-f]{64}$/);
  const out2 = path.join(root, 'tmp-rework-baseline-cli.json');
  const rOk = F.runCli(root, ['rework-baseline', '--id', 'BL-002', '--r-baseline', '0.25', '--h', '120', '--w', '30', '--source', 'measured', '--commit', '287e0437', '--out', out2, '--json']);
  assert.equal(rOk.code, 0, rOk.stdout.slice(0, 600));
  assert.equal(rOk.json.ok, true);
  assert.ok(fs.existsSync(out2));
});
