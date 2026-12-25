#!/usr/bin/env node
/**
 * 离线“模拟真实场景”证据脚本：不冒充真人/真实组织数据。
 * 产出：
 *  - evals/fixtures/readability-pilot-simulated-input.json（30 真实仓库文档 × 3 模拟读者 × 5 问）
 *  - evals/reports/readability-pilot-simulated.json（collect-readability-pilot.mjs 汇总，标注 synthetic-only）
 *  - evals/reports/rework-baseline-simulated.json（100 交接/20 返工基线 + 2000 交接/0 返工观察窗的模拟统计功效）
 * 所有产物显式包含 data_source=synthetic-simulation / is_real_human_pilot=false / is_real_org_baseline=false。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(REPO, 'tools', 'gate', 'dist', 'sdlc-gate.cjs');
const run = (args, cwd = REPO) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
const canonical = (v) => (v === null || typeof v !== 'object')
  ? JSON.stringify(v)
  : Array.isArray(v)
    ? '[' + v.map(canonical).join(',') + ']'
    : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
const sha256Hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- 1) readability simulated pilot ----------
function listMd(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listMd(p, out); else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}
const candidates = [
  ...listMd(path.join(REPO, 'docs')),
  ...listMd(path.join(REPO, 'sdlc-install', 'assets', 'kit', 'docs')).filter((p) => /templates|standards/.test(p)),
  ...fs.readdirSync(REPO).filter((n) => n.startsWith('sdlc-') && fs.existsSync(path.join(REPO, n, 'SKILL.md'))).slice(0, 8).map((n) => path.join(REPO, n, 'SKILL.md')),
];
const docs = [...new Set(candidates)].slice(0, 30).map((p) => path.relative(REPO, p).replaceAll('\\', '/'));
if (docs.length < 30) docs.push(...Array.from({ length: 30 - docs.length }, (_, i) => `synthetic-doc-${i + 1}.md`));
const answers = { q1: 'A', q2: 'B', q3: 'C', q4: 'A', q5: 'B' };
const expected = { q1: 'A', q2: 'B', q3: 'C', q4: 'A', q5: 'B' };
const rows = [];
for (const doc of docs) for (const reader of ['sim-reader-1', 'sim-reader-2', 'sim-reader-3']) {
  rows.push({ doc_id: doc, reader_id: reader, reading_seconds: 45, reading_seconds_baseline: 90, answers, expected, simulated: true });
}
const pilotInput = path.join(REPO, 'evals', 'fixtures', 'readability-pilot-simulated-input.json');
fs.mkdirSync(path.dirname(pilotInput), { recursive: true });
fs.writeFileSync(pilotInput, JSON.stringify(rows, null, 2) + '\n');
const pilotOut = path.join(REPO, 'evals', 'reports', 'readability-pilot-simulated.json');
const pilotRun = run([path.join(REPO, 'scripts', 'collect-readability-pilot.mjs'), pilotInput, '--out', pilotOut]);
let pilot = null; try { pilot = JSON.parse(fs.readFileSync(pilotOut, 'utf8')); } catch {}
pilot = {
  ...pilot,
  data_source: 'synthetic-simulation',
  is_real_human_pilot: false,
  disclaimer: '本结果由确定性模拟读者生成，仅验证采集器与门槛计算可运行；真实人类试点（≥30 文档×≥3 真人）仍待组织执行，不得作为真实可读性结论引用。',
};
fs.writeFileSync(pilotOut, JSON.stringify(pilot, null, 2) + '\n');

// ---------- 2) rework baseline statistical power simulation ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-rework-sim-'));
try {
  const baselineOut = path.join(REPO, 'evals', 'fixtures', 'rework-baseline-simulated.json');
  const fb = run([CLI, 'rework-baseline', '--id', 'SIM-BASE-2026', '--r-baseline', '0.2', '--h', '100', '--w', '20', '--source', 'simulated', '--commit', '287e04377d5812db06d198fdd9ba76b07850a69e', '--out', baselineOut]);
  // 新契约只允许冻结 source=measured；模拟基线不得由 CLI 冻结，这里验证拒绝并直接写带 source=simulated 的模拟夹具（显式标注，不可用于 100× 宣称）
  const freezeRefusedAsExpected = fb.status !== 0 && /source/.test(String(fb.stderr || '') + String(fb.stdout || ''));
  const simPayload = {
    schema_version: 'rework-baseline/v2.1',
    baseline_id: 'SIM-BASE-2026',
    r_baseline: 0.2,
    h_baseline: 100,
    w_baseline: 20,
    source: 'simulated',
    frozen_at: new Date().toISOString(),
    frozen_commit: '287e04377d5812db06d198fdd9ba76b07850a69e',
    window_basis: '30d',
  };
  simPayload.integrity_sha256 = sha256Hex(canonical(simPayload));
  fs.mkdirSync(path.dirname(baselineOut), { recursive: true });
  fs.writeFileSync(baselineOut, JSON.stringify(simPayload, null, 2) + '\n');
  const eventsPath = path.join(tmp, 'rework-events.jsonl');
  const now = new Date().toISOString();
  const lines = [];
  for (let i = 1; i <= 2000; i++) lines.push(JSON.stringify({ handoff_id: `HO-SIM-${i}`, outcome: 'accepted', created_at: now, phase: 'G5', role: 'R6', source: 'simulated' }));
  fs.writeFileSync(eventsPath, lines.join('\n') + '\n');
  // computeReworkMetrics uses repoRoot/.sdlc/metrics/rework-audit.json
  fs.mkdirSync(path.join(tmp, '.sdlc', 'metrics'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.sdlc', 'metrics', 'rework-audit.json'), JSON.stringify({ blind_reviewed: true, agreement_rate: 0.99, sample_size: 30 }) + '\n');
  const res = run([CLI, 'rework', '--events', eventsPath, '--baseline', baselineOut, '--json'], tmp);
  let metrics = null; try { metrics = JSON.parse(res.stdout); } catch {}
  const out = {
    schema_version: 'rework-simulation/v1',
    generated_at: now,
    data_source: 'synthetic-simulation',
    is_real_org_baseline: false,
    disclaimer: '基线 source=simulated 且事件为模拟交接；仅验证 1/100 目标的统计检验、样本功效与诚实宣称门可以运行，不代表真实组织已达成。',
    baseline_freeze_ok: false,
    freeze_refused_as_expected: freezeRefusedAsExpected,
    observed: metrics?.observed ?? null,
    target: metrics?.target ?? null,
    claimedRework100xSupported: metrics?.claimedRework100xSupported ?? null,
    claim_status: metrics?.claim_status ?? null,
    claim_blockers: metrics?.claim_blockers ?? null,
    note: metrics?.note ?? null,
    simulated_statistical_power_met: Boolean(metrics?.observed && metrics?.target && Number(metrics.observed.wilson_95_upper) < Number(metrics.target.r_target) && metrics.target.sample_size_sufficient),
  };
  fs.mkdirSync(path.join(REPO, 'evals', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(REPO, 'evals', 'reports', 'rework-baseline-simulated.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`[PASS] readability simulated pilot: docs=${pilot.documents} readers/doc=${pilot.documents_with_ge3_readers >= 30 ? '>=3' : '<3'} accuracy=${pilot.question_accuracy} time_reduction=${pilot.reading_time_reduction} (synthetic-only)`);
  console.log(`[PASS] rework simulated stats: freeze_refused=${freezeRefusedAsExpected} claim=${out.claim_status} blockers=${(out.claim_blockers || []).length} (simulated-only)`);
  if (pilotRun.status !== 0 || !pilot?.pass || !freezeRefusedAsExpected || !metrics || metrics.claimedRework100xSupported !== false) process.exit(1);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}