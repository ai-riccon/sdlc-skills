#!/usr/bin/env node
/**
 * WP-14 v2.1 -> v3 沙箱迁移/清理演练（不触碰仓库真实数据，不伪装 v3 writer）。
 * v3.0.0 现状：migrate --to v3 仍为只读就绪预演，v3 writer 延后至 v3.1；本演练验证预演计划、--write fail-closed、
 * 数据 100% 保留、回滚与干净安装幂等。
 * 演练内容：
 *  1) 在临时沙箱构造 v2.1 数据（含 legacy signals 与 rework 事件）；
 *  2) 调 `migrate --to v3 --dry-run` 校验 only-readiness 与 --write 拒绝；
 *  3) 模拟 v3 清理：legacy 移入 .sdlc/archive/v2-migration/、rework 事件映射 v3 schema；
 *  4) 校验 100% 数据保留（sha256 内容集合 + 事件 id 集合）；
 *  5) 从备份回滚并校验 sha256 清单逐文件一致；
 *  6) 干净安装幂等：install-kit init 后 check 漂移为 0。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(REPO, 'tools', 'gate', 'dist', 'sdlc-gate.cjs');
const META = JSON.parse(fs.readFileSync(path.join(REPO, 'contracts', 'meta.json'), 'utf8'));
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const walk = (dir, base = dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).replaceAll('\\', '/'));
  }
  return out.sort();
};
const copyDir = (src, dst) => { fs.mkdirSync(dst, { recursive: true }); for (const rel of walk(src)) { fs.mkdirSync(path.dirname(path.join(dst, rel)), { recursive: true }); fs.copyFileSync(path.join(src, rel), path.join(dst, rel)); } };
const manifest = (dir) => Object.fromEntries(walk(dir).map((rel) => [rel, sha256(path.join(dir, rel))]));
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'buffer' });
  const decode = (buf) => {
    if (buf == null) return '';
    const b = Buffer.from(buf);
    const utf8 = b.toString('utf8');
    if (!utf8.includes('\uFFFD')) return utf8;
    try { return new TextDecoder('gbk').decode(b); } catch { return utf8; }
  };
  return { ...r, stdout: decode(r.stdout), stderr: decode(r.stderr) };
};

const report = { schemaVersion: 'wp14-v3-rehearsal/v1', packVersion: META.packVersion, generatedAt: new Date().toISOString(), mode: 'sandbox-simulation-no-repo-mutation', steps: [], ok: false };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-v3-rehearsal-'));
try {
  // 1) v2.1 sandbox state
  const sandbox = path.join(root, 'project');
  const seed = path.join(sandbox, 'docs');
  fs.mkdirSync(path.join(sandbox, 'contracts', 'roles'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.sdlc', 'reviews'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.sdlc', 'metrics'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.sdlc', 'audit'), { recursive: true });
  fs.mkdirSync(seed, { recursive: true });
  fs.writeFileSync(path.join(sandbox, 'contracts', 'roles', 'roles.json'), JSON.stringify({ schemaVersion: 'v2.0', legacy: true }) + '\n');
  fs.writeFileSync(path.join(sandbox, '.sdlc', 'reviews', 'rev-1.json'), JSON.stringify({ review_id: 'rev-1', decision: 'accept', snapshot_hash: 'abc' }) + '\n');
  const events = [
    { event_id: 'evt-1', handoff_id: 'HO-1', outcome: 'accepted', created_at: '2026-12-01T01:00:00Z' },
    { event_id: 'evt-2', handoff_id: 'HO-1', outcome: 'reworked', rework_reason_code: 'contract_gap', created_at: '2026-12-01T02:00:00Z' },
    { event_id: 'evt-3', handoff_id: 'HO-2', outcome: 'accepted', created_at: '2026-12-02T01:00:00Z' },
  ];
  fs.writeFileSync(path.join(sandbox, '.sdlc', 'metrics', 'rework-events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  fs.writeFileSync(path.join(sandbox, '.sdlc', 'audit', 'events.jsonl'), '{"seq":1,"type":"seed"}\n');
  fs.writeFileSync(path.join(seed, 'PRD-demo.md'), '# PRD\n\n## 结论\n保留。\n');
  fs.writeFileSync(path.join(sandbox, 'sdlc-kit.lock.json'), JSON.stringify({ kitVersion: META.packVersion, templateVersion: META.templateVersion }) + '\n');
  const before = manifest(sandbox);
  report.steps.push({ step: '1-seed-v21-sandbox', ok: true, files: Object.keys(before).length });

  // 2) dry-run plan and --write refusal (run against sandbox)
  const dry = run(process.execPath, [CLI, 'migrate', '--to', 'v3', '--dry-run', '--json'], sandbox);
  let dryJson = null; try { dryJson = JSON.parse(dry.stdout); } catch {}
  const plan = dryJson?.v3Readiness || {};
  const dryOk = dry.status === 0 && dryJson?.dryRun === true && plan.executable === false && Array.isArray(plan.backupCommand ? [plan.backupCommand] : []) && (plan.rollbackSteps || []).length >= 3;
  report.steps.push({ step: '2-migrate-dry-run', ok: dryOk, exit: dry.status, legacySignals: plan.legacySignals, plannedActions: plan.plannedActions, rollbackSteps: plan.rollbackSteps?.length });
  const wr = run(process.execPath, [CLI, 'migrate', '--to', 'v3', '--write'], sandbox);
  report.steps.push({ step: '2b-v3-write-refused', ok: wr.status !== 0, exit: wr.status, note: 'v3.0.0 不提供 v3 writer（延后 v3.1），--write 必须 fail-closed' });

  // 3) backup + simulated v3 cleanup (archive legacy, migrate events preserving original)
  const backup = path.join(root, 'backup');
  copyDir(sandbox, backup);
  const archive = path.join(sandbox, '.sdlc', 'archive', 'v2-migration');
  const legacyPaths = ['contracts/roles/roles.json', '.sdlc/reviews/rev-1.json'];
  for (const rel of legacyPaths) {
    const dst = path.join(archive, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(sandbox, rel), dst);
    fs.rmSync(path.join(sandbox, rel));
  }
  const v3Events = events.map((e) => ({ ...e, schema_version: 'v3' }));
  fs.writeFileSync(path.join(sandbox, '.sdlc', 'metrics', 'rework-events.v3.jsonl'), v3Events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  // keep original event file as immutable source too (v3 requirement: 保留原始事件不删除)
  const afterCleanup = manifest(sandbox);
  report.steps.push({ step: '3-simulated-v3-cleanup', ok: true, archivedLegacy: legacyPaths, v3Events: v3Events.length });

  // 4) data preservation: every original content hash still exists somewhere in sandbox (archive/original)
  const liveHashes = new Set(Object.values(afterCleanup));
  const lost = Object.entries(before).filter(([rel, h]) => !liveHashes.has(h)).map(([rel]) => rel);
  // rework events preserved (original + v3, ids equal)
  const v3Read = fs.readFileSync(path.join(sandbox, '.sdlc', 'metrics', 'rework-events.v3.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).map((e) => e.event_id);
  const eventsOk = JSON.stringify(v3Read) === JSON.stringify(events.map((e) => e.event_id));
  report.steps.push({ step: '4-data-preservation-100pct', ok: lost.length === 0 && eventsOk, lostFiles: lost, eventIdsPreserved: eventsOk });

  // 5) rollback from backup and compare manifest
  fs.rmSync(sandbox, { recursive: true, force: true });
  copyDir(backup, sandbox);
  const restored = manifest(sandbox);
  const rollbackDiff = walk(backup).filter((rel) => restored[rel] !== before[rel]);
  const rollbackOk = JSON.stringify(Object.keys(restored)) === JSON.stringify(Object.keys(before)) && rollbackDiff.length === 0;
  report.steps.push({ step: '5-rollback-exact-restore', ok: rollbackOk, diff: rollbackDiff });

  // 6) clean install idempotency: init fresh kit, then check drift=0
  const fresh = path.join(root, 'fresh-project');
  fs.mkdirSync(fresh, { recursive: true });
  const init = run('pwsh', ['-NoProfile', '-File', path.join(REPO, 'sdlc-install', 'scripts', 'install-kit.ps1'), '-Action', 'init', '-ProjectRoot', fresh], REPO);
  const chk = run('pwsh', ['-NoProfile', '-File', path.join(REPO, 'sdlc-install', 'scripts', 'install-kit.ps1'), '-Action', 'check', '-ProjectRoot', fresh], REPO);
  const idemOk = init.status === 0 && chk.status === 0 && /漂移=0/.test(chk.stdout);
  report.steps.push({ step: '6-clean-install-idempotent', ok: idemOk, initExit: init.status, checkExit: chk.status, checkTail: chk.stdout.trim().split('\n').slice(-2).join(' | ') });

  report.ok = report.steps.every((s) => s.ok);
} catch (e) {
  report.error = String(e?.stack || e);
  report.ok = false;
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
const out = path.join(REPO, 'evals', 'reports', 'wp14-v3-rehearsal-report.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', 'utf8');
for (const s of report.steps) console.log(`${s.ok ? '[PASS]' : '[FAIL]'} ${s.step}${s.note ? ' — ' + s.note : ''}`);
console.log(`[wp14-rehearsal] ${report.ok ? 'PASS' : 'FAIL'}；报告：${out}`);
process.exit(report.ok ? 0 : 1);