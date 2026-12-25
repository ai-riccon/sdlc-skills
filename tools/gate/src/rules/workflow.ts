import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildRepoContext, computeContentHash, validateConstitution, type RepoContext, type Doc } from '../doc-model';
import { computeFileBytesHash } from '../normalize';
import { PHASES, PERMISSIONS } from '../contracts';
import { finding } from '../finding';
import { strictActorsEnabled, loadActors, readSimpleYaml, isPlaceholderActor, configOptOutReason, checkLeaseForExec, loadLease, auditAnchorPolicy } from './role-access';
import { appendReworkEvent } from '../metrics/rework';
import { inspectJunitEvidence } from './evidence';
import { isProtectedGovernancePath, isToolArtifactPath } from './exec';
import { validateOrchestratedState } from '../review-chain';

export const PHASE_IDS = (PHASES.phases || []).map((p: any) => p.id);
const DOC_TYPES = new Set(['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'TR', 'RELEASE', 'ITER', 'RUNBOOK', 'DELIVERY', 'SECURITY', 'INCIDENT', 'CR', 'BUG']);

function sha256(s: string): string { return crypto.createHash('sha256').update(s).digest('hex'); }
function nowIso(): string { return new Date().toISOString(); }
function rel(repoRoot: string, p: string): string { return path.relative(repoRoot, p).replace(/\\/g, '/'); }
function handoffDir(repoRoot: string): string { return path.join(repoRoot, '.sdlc', 'handoffs'); }
function policySha(repoRoot: string): string {
  const h = crypto.createHash('sha256');
  for (const r of ['contracts/roles/permissions.json', 'contracts/workflow/phases.json']) {
    const p = path.join(repoRoot, r);
    h.update(fs.existsSync(p) ? fs.readFileSync(p) : '');
  }
  return h.digest('hex');
}
function fileBindingHash(abs: string): string {
  return /\.md$/i.test(abs) ? computeContentHash(fs.readFileSync(abs, 'utf8')) : computeFileBytesHash(fs.readFileSync(abs, 'utf8'));
}
function activeDocs(ctx: RepoContext, type: string): Doc[] { return ctx.docs.filter(d => d.type === type); }
function effectiveDocs(ctx: RepoContext, type: string): Doc[] {
  return activeDocs(ctx, type).filter(d => {
    const st = String(d.status || '').toLowerCase();
    // TC 为登记表锁定模型：只接受独立评审锁定的 reviewed（兼容锁定态 locked）；不接受 in_review/draft。
    if (type === 'TC') {
      if (!(st === 'reviewed' || st === 'locked')) return false;
      // strict 项目：reviewed/locked 必须存在通过人类签名终审卡校验的评审链（目标哈希一致 + card + human_signature）。
      if (strictActorsEnabled(ctx.repoRoot)) {
        const chain = validateOrchestratedState({
          repoRoot: ctx.repoRoot, targetRel: d.relPath, targetType: d.type || null, docCode: d.code || null,
          currentHash: computeContentHash(d.raw), allowedStatuses: ['awaiting_human_review'],
          requireCard: true, requireHumanCardSignature: true, docAuthor: d.author,
        });
        if (!chain.ok) return false;
      }
      return true;
    }
    return st === 'effective' || st === 'approved';
  });
}

function resolveHeadCommit(repoRoot: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch { return null; }
}

/**
 * 出口准则逐项机器证据映射：passed 不再固定 true。
 * - 优先匹配 stage-check 实际 evidence 条目；
 * - 阶段契约 requiredOutputs 中的默认准则在阶段门整体通过时可引用阶段门证据；
 * - 自定义出口准则必须匹配到具体机器证据，否则 passed=false（createHandoff 会拒绝生成交接单）。
 */
export function evaluateExitCriteria(phaseId: string, phaseKey: string, criteria: string[], phaseGate: any): Array<{ criterion: string; passed: boolean; evidence: string; evidence_source: string }> {
  const ev: string[] = Array.isArray(phaseGate?.evidence) ? phaseGate.evidence.map(String) : [];
  const phaseOk = Boolean(phaseGate?.ok);
  const defaultSet = new Set(((PHASES.phases || []).find((p: any) => p.id === phaseKey)?.requiredOutputs || []).map((x: any) => String(x)));
  return criteria.map((rawCriterion) => {
    const criterion = String(rawCriterion || '').trim();
    if (!criterion) return { criterion, passed: false, evidence: '出口准则为空：禁止空准则自动通过', evidence_source: 'none' };
    if (!phaseOk) return { criterion, passed: false, evidence: `stage-check ${phaseId} 未通过，出口准则不可判定为通过`, evidence_source: `stage-check ${phaseId}` };
    let hit = ev.find(e => e === criterion || e.startsWith(`${criterion}:`) || e.includes(criterion));
    if (!hit) {
      const type = criterion.split(/[:\s（(]/)[0].toUpperCase();
      hit = ev.find(e => e.startsWith(`${type}:`));
    }
    if (hit) return { criterion, passed: true, evidence: hit, evidence_source: `stage-check ${phaseId}.evidence` };
    if (defaultSet.has(criterion)) {
      return { criterion, passed: true, evidence: `stage-check ${phaseId} 阶段门通过（${phaseGate.message || 'ok'}）；已核对证据：${ev.slice(0, 6).join('；') || 'ok'}`, evidence_source: `stage-check ${phaseId}.gate` };
    }
    return { criterion, passed: false, evidence: `stage-check ${phaseId} 未产生与自定义出口准则「${criterion}」对应的机器证据（禁止自动盖章 passed=true）`, evidence_source: 'none' };
  });
}

export function verifyHandoffs(repoRoot: string, ctx?: RepoContext): { findings: any[]; total: number; stale: number; latestByPhase: Record<string, any> } {
  const c = ctx || buildRepoContext({ repoRoot });
  const dir = handoffDir(repoRoot);
  const out: any[] = [];
  const latestByPhase: Record<string, any> = {};
  if (!fs.existsSync(dir)) return { findings: out, total: 0, stale: 0, latestByPhase };
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  const required = (PHASES.handoff && PHASES.handoff.requiredFields) || ['handoff_id', 'from', 'to', 'inputs', 'exit_criteria', 'unresolved', 'policy_sha256', 'created_at'];
  // 只校验每个阶段的“最新 handoff”：旧 handoff 是 append-only 历史，重新交接后被取代，不应让全仓永久 stale。
  const loaded: Array<{ f: string; abs: string; h: any }> = [];
  const malformed: string[] = [];
  for (const f of files) {
    const abs = path.join(dir, f);
    try { loaded.push({ f, abs, h: JSON.parse(fs.readFileSync(abs, 'utf8')) }); }
    catch (e: any) { malformed.push(f); out.push(finding('FLOW-HANDOFF-STALE', rel(repoRoot, abs), 1, `handoff JSON 无法解析：${e.message}`)); }
  }
  const latestFileByPhase: Record<string, { f: string; abs: string; h: any }> = {};
  for (const item of loaded) {
    const p = String(item.h.phase || '');
    if (!p) continue;
    const prev = latestFileByPhase[p];
    if (!prev || String(item.h.created_at || '') >= String(prev.h.created_at || '')) latestFileByPhase[p] = item;
  }
  for (const item of loaded) {
    const { f, abs, h } = item;
    const latestForPhase = latestFileByPhase[String(h.phase || '')];
    if (latestForPhase && latestForPhase.f !== f) continue; // superseded by a newer handoff of the same phase
    let bad = '';
    for (const k of required) if (h[k] === undefined || h[k] === null || h[k] === '') { bad = `handoff 缺少必填字段 ${k}`; break; }
    if (!bad && !Array.isArray(h.inputs)) bad = 'handoff.inputs 必须为数组';
    if (!bad && (!Array.isArray(h.exit_criteria) || h.exit_criteria.length === 0)) bad = 'handoff.exit_criteria 必须为非空数组（出口准则不可留空）';
    if (!bad && (!Array.isArray(h.criteria_results) || h.criteria_results.length !== h.exit_criteria.length)) bad = 'handoff 缺少逐项 exit_criteria 验证结果（criteria_results 与 exit_criteria 数量不一致）';
    if (!bad && h.criteria_verified !== true) bad = 'handoff 出口准则未全部验证通过（criteria_verified != true）';
    if (!bad && Array.isArray(h.criteria_results) && h.criteria_results.some((c: any) => c.passed !== true)) bad = 'handoff 存在未满足的退出准则（criteria_results 含 passed!=true）';
    if (!bad && Array.isArray(h.inputs) && h.inputs.length === 0) bad = 'handoff.inputs 不得为空（交接必须绑定上游输入）';
    if (!bad) {
      for (const inp of h.inputs) {
        if (!inp || !inp.path || !inp.content_sha256) { bad = 'handoff.inputs 每项必须含 path 与 content_sha256'; break; }
        const docAbs = path.resolve(repoRoot, inp.path);
        if (!fs.existsSync(docAbs)) { bad = `handoff 绑定对象缺失：${inp.path}`; break; }
        const curHash = fileBindingHash(docAbs);
        if (String(inp.content_sha256) !== curHash) { bad = `FLOW-HANDOFF-STALE：${inp.path} 在上游变更后未重新交接（handoff=${inp.content_sha256}，当前=${curHash}）`; break; }
      }
    }
    if (!bad && h.policy_sha256 && String(h.policy_sha256) !== policySha(repoRoot)) bad = 'handoff 绑定的 policy_sha256 与当前角色/阶段契约不一致（治理基线已变化，须重新交接）';
    if (bad) {
      out.push(finding('FLOW-HANDOFF-STALE', rel(repoRoot, abs), 1, bad));
      const hid = String(h.handoff_id || path.basename(f, '.json'));
      appendReworkEvent({ repoRoot, event: {
        handoff_id: hid, outcome: 'reworked', created_at: nowIso(), discovered_at: nowIso(),
        rework_reason_code: 'handoff_stale', source: 'verifyHandoffs',
        phase: h.phase, role: h.to?.role || h.from?.role, severity: undefined,
      } });
    } else if (h.phase && (!latestByPhase[h.phase] || String(h.created_at || '') >= String(latestByPhase[h.phase].created_at || ''))) {
      latestByPhase[h.phase] = { file: rel(repoRoot, abs), ...h };
    }
  }
  return { findings: out, total: loaded.length + malformed.length, stale: out.length, latestByPhase };
}

export function createHandoff(opts: { repoRoot: string; phase: string; fromRole: string; toRole: string; toSkill?: string; docs?: string[]; task?: string; run?: string; unresolved?: string[]; exitCriteria?: string[]; actor?: string }): any {
  const repoRoot = path.resolve(opts.repoRoot);
  const phaseId = String(opts.phase || '').toUpperCase();
  const phase = (PHASES.phases || []).find((p: any) => p.id === phaseId);
  if (!phase) return { ok: false, exitCode: 2, message: `未知阶段：${opts.phase}（可选 ${PHASE_IDS.join(', ')}）` };
  const roles = (PERMISSIONS as any).roles || {};
  const fromRole = String(opts.fromRole || '').toUpperCase();
  const toRole = String(opts.toRole || '').toUpperCase();
  if (!roles[fromRole]) return { ok: false, exitCode: 1, message: `from-role 未在 permissions.json 登记：${fromRole}` };
  if (!roles[toRole]) return { ok: false, exitCode: 1, message: `to-role 未在 permissions.json 登记：${toRole}` };
  const handoffAllowed = phase.handoffTo || [];
  if (opts.toSkill && handoffAllowed.length && !handoffAllowed.includes(opts.toSkill)) {
    return { ok: false, exitCode: 1, rule_id: 'FLOW-PHASE-GATE', message: `阶段 ${phaseId} 不允许交接给技能 ${opts.toSkill}（允许：${handoffAllowed.join(', ')}）` };
  }
  // 出口准则不得手写勾选：create 前必须真实通过该阶段自动门禁，否则拒绝生成交接单。
  const phaseGate = stageCheck({ repoRoot, phase: phaseId, task: opts.task });
  if (!phaseGate.ok) {
    return { ok: false, exitCode: 1, rule_id: 'FLOW-PHASE-GATE', message: `阶段 ${phaseId} 自动门禁未通过，禁止创建交接单：${(phaseGate.findings || []).map((f: any) => `${f.rule_id}:${f.message}`).slice(0, 8).join('；') || phaseGate.message}`, findings: phaseGate.findings || [] };
  }
  const ctx = buildRepoContext({ repoRoot });
  let docs: Doc[] = [];
  const inputsExtra: Array<{ code: null; type: string; path: string; content_sha256: string }> = [];
  if (Array.isArray(opts.docs) && opts.docs.length) {
    for (const d of opts.docs) {
      const abs = path.resolve(repoRoot, d);
      const hit = ctx.docs.find(x => path.resolve(x.absPath) === abs);
      if (!hit) return { ok: false, exitCode: 1, message: `交接文档不存在或不可识别：${d}` };
      docs.push(hit);
    }
  } else {
    const needTypes = [...(phase.requiredOutputs || []), ...((phase.conditionalOutputs || []))].filter((x: string) => DOC_TYPES.has(x));
    for (const t of needTypes) {
      // DELIVERY/TC 不走 effective 签发状态机，分别以独立评审闭环 / reviewed 锁定为准。
      if (t === 'DELIVERY') docs.push(...activeDocs(ctx, t));
      else docs.push(...effectiveDocs(ctx, t));
    }
    if (opts.task) docs = docs.filter(d => (d.type !== 'TASK' && d.type !== 'DELIVERY') || d.code === opts.task || String(d.fields?.['任务包'] || '') === opts.task);
  }
  if (!docs.length && phaseId === 'G0') {
    const baseFiles = ['.sdlc/actors.yaml', '.sdlc/config.yaml', '.sdlc/constitution.yaml', '.sdlc/runners.yaml'];
    for (const relFile of baseFiles) {
      const abs = path.join(repoRoot, relFile);
      if (fs.existsSync(abs)) inputsExtra.push({ code: null, type: 'GOVERNANCE_FILE', path: relFile, content_sha256: fileBindingHash(abs) });
    }
  }
  if (phaseId === 'G4' || phaseId === 'G5') {
    if (!docs.length) {
      const taskDocs = activeDocs(ctx, 'TASK').filter(d => d.status === 'effective' && (!opts.task || d.code === opts.task));
      docs.push(...taskDocs);
    }
    const runId = String(opts.run || '').trim();
    // 注意：不把可变状态的 Run Lease 文件内容写入 handoff inputs 哈希。租约在 G5 完成时由 active→completed，
    // 若绑定其内容哈希会让 G4 handoff 在正常完工时立刻 stale，导致 G5 永远无法进入。交接证据保留顶层 run_id，
    // 租约有效性由创建 handoff 当时的 stage-check 负责，完工/复用状态由 G5/G6 门禁独立校验。
    const evDir = path.join(repoRoot, '.sdlc', 'evidence');
    if (phaseId === 'G5' && fs.existsSync(evDir)) {
      for (const f of fs.readdirSync(evDir).filter(x => /\.xml$/i.test(x)).sort()) {
        const abs = path.join(evDir, f);
        inputsExtra.push({ code: null, type: 'JUNIT_EVIDENCE', path: `.sdlc/evidence/${f}`, content_sha256: fileBindingHash(abs) });
      }
    }
  }
  if (!docs.length && !inputsExtra.length) return { ok: false, exitCode: 1, rule_id: 'FLOW-PHASE-GATE', message: `阶段 ${phaseId} 没有可绑定的生效交付物；先完成本阶段评审/签发再交接` };
  const dir = handoffDir(repoRoot);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = nowIso().replace(/[-:.TZ]/g, '').slice(0, 14);
  const handoffId = `HO-${phaseId}-${fromRole}-${toRole}-${stamp}-${crypto.randomBytes(2).toString('hex')}`;
  const inputs = [
    ...docs.map(d => ({ code: d.code || null, type: d.type, path: d.relPath, content_sha256: computeContentHash(d.raw) })),
    ...inputsExtra,
  ];
  const exitCriteria = Array.isArray(opts.exitCriteria) && opts.exitCriteria.length ? opts.exitCriteria.map(String) : (phase.requiredOutputs || []).map(String);
  const criteriaResults = evaluateExitCriteria(phaseId, phaseId, exitCriteria, phaseGate);
  const unverified = criteriaResults.filter((c: any) => c.passed !== true);
  if (unverified.length) {
    return {
      ok: false, exitCode: 1, rule_id: 'FLOW-PHASE-GATE',
      message: `出口准则缺少可核对机器证据，禁止创建交接单：${unverified.map((c: any) => `${c.criterion}（${c.evidence}）`).join('；')}`,
      criteria_results: criteriaResults,
    };
  }
  const record: any = {
    schema_version: 'handoff/v2.1', handoff_id: handoffId, phase: phaseId,
    from: { role: fromRole, actor: opts.actor || null }, to: { role: toRole, skill: opts.toSkill || null },
    inputs,
    exit_criteria: exitCriteria,
    criteria_results: criteriaResults,
    criteria_verified: criteriaResults.every((c: any) => c.passed === true),
    unresolved: Array.isArray(opts.unresolved) ? opts.unresolved : [],
    policy_sha256: policySha(repoRoot), created_at: nowIso(),
  };
  const jsonPath = path.join(dir, `${handoffId}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
  const md = [
    `# 阶段交接单 ${handoffId}`, '',
    `- 阶段：${phaseId} ${phase.name}`, `- 交出：${fromRole}${opts.actor ? `（${opts.actor}）` : ''} → 接收：${toRole}${opts.toSkill ? ` / ${opts.toSkill}` : ''}`,
    `- 审阅节点：${phase.reviewNode}`, `- 策略哈希：${record.policy_sha256}`, `- 创建时间：${record.created_at}`, '',
    '## 绑定输入（上游变化即失效）', '', '| 类型 | 编号 | 路径 | 内容哈希 |', '| --- | --- | --- | --- |',
    ...inputs.map((i: any) => `| ${i.type} | ${i.code || '—'} | ${i.path} | ${i.content_sha256} |`), '',
    '## 出口准则', ...record.exit_criteria.map((x: string) => `- [x] ${x}`), '',
    '## 未决项', ...(record.unresolved.length ? record.unresolved.map((x: string) => `- ${x}`) : ['- 无']), '',
    '> 任何绑定输入哈希或策略哈希变化，本交接单自动过期（FLOW-HANDOFF-STALE），必须重新交接，不得沿用。',
  ].join('\n') + '\n';
  const mdPath = path.join(dir, `${handoffId}.md`);
  fs.writeFileSync(mdPath, md, 'utf8');
  // WP-10: handoff 自动埋点（accepted），后续若 verifyHandoffs 判定过期则追加 reworked 事件；metrics 以 handoff 折叠。
  appendReworkEvent({ repoRoot, event: {
    handoff_id: handoffId, outcome: 'accepted', created_at: record.created_at, source: 'handoff:create',
    phase: phaseId, role: toRole,
  } });
  return { ok: true, exitCode: 0, message: `交接单已创建：${rel(repoRoot, jsonPath)}（绑定 ${inputs.length} 份交付物，已写入返工事件账本 accepted）`, handoff: record, jsonPath: rel(repoRoot, jsonPath), mdPath: rel(repoRoot, mdPath) };
}

export function gateFailuresPath(repoRoot: string): string {
  return path.join(path.resolve(repoRoot), '.sdlc', 'metrics', 'gate-failures.jsonl');
}

function readGateEvents(repoRoot: string): any[] {
  const abs = gateFailuresPath(repoRoot);
  if (!fs.existsSync(abs)) return [];
  const out: any[] = [];
  for (const line of fs.readFileSync(abs, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* ignore malformed line (audited separately) */ }
  }
  return out;
}

/** Append a gate failure/success/decision event. Append-only ledger, one JSON per line. */
export function recordGateOutcome(opts: { repoRoot: string; task: string; ruleId: string; outcome: 'failure' | 'success' | 'decision'; evidence?: string; decisionRef?: string; note?: string }): { ok: boolean; path: string; message: string } {
  if (!opts.task || !opts.ruleId || !['failure', 'success', 'decision'].includes(opts.outcome)) return { ok: false, path: gateFailuresPath(opts.repoRoot), message: '记录门禁重试事件需要 task/ruleId/outcome(failure|success|decision)' };
  if (opts.outcome === 'decision' && !String(opts.decisionRef || '').trim()) return { ok: false, path: gateFailuresPath(opts.repoRoot), message: '重试上限升级决策必须提供 decisionRef（新 TASK 或 CR 编号）' };
  const abs = gateFailuresPath(opts.repoRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const ev = { schema_version: 'gate-retry/v2.1', task: opts.task, rule_id: opts.ruleId, outcome: opts.outcome, evidence_hash: opts.evidence ? crypto.createHash('sha256').update(String(opts.evidence)).digest('hex').slice(0, 16) : null, decision_ref: opts.decisionRef || null, note: opts.note || null, created_at: nowIso() };
  fs.appendFileSync(abs, JSON.stringify(ev) + '\n', 'utf8');
  return { ok: true, path: abs, message: `已记录 ${opts.task}/${opts.ruleId} ${opts.outcome}` };
}

/** Consecutive failure streak per task+rule; success or human/lead decision resets it. Threshold default 3. */
export function retryStatus(opts: { repoRoot: string; task?: string; ruleId?: string; threshold?: number }): { blocked: boolean; rule_id?: string; threshold: number; streaks: Array<{ task: string; ruleId: string; failures: number; lastEvidenceHash: string | null; blocked: boolean; decisionRef: string | null }>; message: string } {
  const threshold = Math.max(1, Number(opts.threshold || 3));
  const events = readGateEvents(opts.repoRoot).filter(e => (!opts.task || e.task === opts.task) && (!opts.ruleId || e.rule_id === opts.ruleId));
  const map = new Map<string, { task: string; ruleId: string; failures: number; lastEvidenceHash: string | null; blocked: boolean; decisionRef: string | null }>();
  for (const e of events) {
    const key = `${e.task}|${e.rule_id}`;
    if (!map.has(key)) map.set(key, { task: e.task, ruleId: e.rule_id, failures: 0, lastEvidenceHash: null, blocked: false, decisionRef: null });
    const s = map.get(key)!;
    if (e.outcome === 'failure') {
      s.failures++;
      s.lastEvidenceHash = e.evidence_hash || null;
      if (s.failures >= threshold) s.blocked = true;
    } else if (e.outcome === 'success') {
      s.failures = 0; s.blocked = false; s.lastEvidenceHash = null; s.decisionRef = null;
    } else if (e.outcome === 'decision') {
      s.failures = 0; s.blocked = false; s.decisionRef = e.decision_ref || null;
    }
  }
  const streaks = [...map.values()].filter(s => s.failures > 0 || s.decisionRef);
  const blockedStreak = streaks.find(s => s.blocked);
  return {
    blocked: Boolean(blockedStreak), rule_id: blockedStreak ? 'EXEC-RETRY-LIMIT' : undefined, threshold, streaks,
    message: blockedStreak ? `${blockedStreak.task}/${blockedStreak.ruleId} 连续失败 ${blockedStreak.failures} 次达到上限 ${threshold}：必须由 R2/R6/R10 决策新 TASK 或 CR（sdlc-gate retry resolve --task ... --rule ... --decision <CR|TASK>）后方可重试` : `无任务达到连续失败上限（threshold=${threshold}）`,
  };
}

/** 48h rule-reflow SLA: escaped CR with should_gate_have_caught=yes|semantic must carry gate_improvement_ref and be reviewed within 48h of closure. */
export function reflowSlaReport(opts: { repoRoot: string; now?: string; hours?: number }): { ok: boolean; slaHours: number; checked: number; overdue: Array<{ code: string; relPath: string; reason: string; dueAt: string | null }>; message: string } {
  const repoRoot = path.resolve(opts.repoRoot);
  const ctx = buildRepoContext({ repoRoot });
  const nowMs = opts.now ? Date.parse(opts.now) : Date.now();
  const slaHours = Number(opts.hours || 48);
  const overdue: Array<{ code: string; relPath: string; reason: string; dueAt: string | null }> = [];
  let checked = 0;
  for (const d of ctx.docs) {
    if (d.type !== 'CR') continue;
    const caught = String(d.frontmatter?.should_gate_have_caught ?? d.fields?.['should_gate_have_caught'] ?? '').toLowerCase();
    if (!['yes', 'semantic'].includes(caught)) continue;
    checked++;
    const ref = String(d.frontmatter?.gate_improvement_ref ?? d.fields?.['gate_improvement_ref'] ?? '').trim();
    const closedRaw = String(d.frontmatter?.closed_at ?? d.frontmatter?.date ?? d.fields?.['关闭时间'] ?? d.fields?.['日期'] ?? '').trim();
    const closedMs = closedRaw ? Date.parse(closedRaw) : NaN;
    const dueMs = Number.isFinite(closedMs) ? closedMs + slaHours * 3600 * 1000 : NaN;
    const dueAt = Number.isFinite(dueMs) ? new Date(dueMs).toISOString() : null;
    if (!ref || ref === '—' || ref === '-') {
      if (Number.isFinite(dueMs) && nowMs > dueMs) overdue.push({ code: d.code || d.relPath, relPath: d.relPath, reason: `关闭超过 ${slaHours}h 仍缺 gate_improvement_ref（应为规则+变异用例编号/PR 或 Rubric+Golden 案例 PR）`, dueAt });
      else if (!Number.isFinite(dueMs)) overdue.push({ code: d.code || d.relPath, relPath: d.relPath, reason: '缺 gate_improvement_ref 且无关闭时间，无法证明满足 48h 回流 SLA', dueAt: null });
    }
  }
  return { ok: overdue.length === 0, slaHours, checked, overdue, message: overdue.length ? `${overdue.length} 个逃逸 CR 超期/缺规则回流证据` : `${checked} 个逃逸归因 CR 均满足 ${slaHours}h 规则回流 SLA` };
}

export function stageCheck(opts: { repoRoot: string; phase: string; task?: string; files?: string[] }): any {
  const repoRoot = path.resolve(opts.repoRoot);
  const phaseId = String(opts.phase || '').toUpperCase();
  const phase = (PHASES.phases || []).find((p: any) => p.id === phaseId);
  if (!phase) return { ok: false, exitCode: 2, message: `未知阶段：${opts.phase}（可选 ${PHASE_IDS.join(', ')}）`, findings: [] };
  const ctx = buildRepoContext({ repoRoot });
  const findings: any[] = [];
  const evidence: string[] = [];

  if (phaseId !== 'G0') {
    // Entry handoff must exist, be current, and target this phase's preceding flow
    const hv = verifyHandoffs(repoRoot, ctx);
    findings.push(...hv.findings);
    const prevIds = (PHASES.phases || []).filter((p: any) => (p.nextPhases || []).includes(phaseId)).map((p: any) => p.id);
    const validPrev = prevIds.some((pid: string) => hv.latestByPhase[pid]);
    if (!validPrev) {
      findings.push(finding('FLOW-PHASE-GATE', `stage:${phaseId}`, 1, `缺少来自前置阶段（${prevIds.join('/') || '无'}）的有效 handoff：入口条件未满足；先执行 handoff create 并确保绑定哈希未过期`));
    } else {
      evidence.push(`前置 handoff 有效：${prevIds.filter((pid: string) => hv.latestByPhase[pid]).join('/')}`);
    }
  }

  // G0 governance base
  if (phaseId === 'G0') {
    const strict = strictActorsEnabled(repoRoot);
    if (strict) {
      // 新项目一律严格模式：不再依赖旧 owners.yaml / roles.yaml；要求治理种子四件套齐备且真实可解析。
      const requiredFiles = ['.sdlc/actors.yaml', '.sdlc/config.yaml', '.sdlc/constitution.yaml', '.sdlc/runners.yaml'];
      for (const rf of requiredFiles) {
        if (!fs.existsSync(path.join(repoRoot, rf))) findings.push(finding('FLOW-PHASE-GATE', rf, 1, `G0 要求治理基座文件存在：${rf}（从 docs/00-governance/governance-seeds 复制并填真实值）`));
      }
      const cfg = fs.existsSync(path.join(repoRoot, '.sdlc/config.yaml')) ? readSimpleYaml(path.join(repoRoot, '.sdlc/config.yaml')) : null;
      if (!cfg || cfg.strict !== true) findings.push(finding('FLOW-PHASE-GATE', '.sdlc/config.yaml', 1, 'G0 要求 .sdlc/config.yaml 显式声明 strict: true（严格研发模式）'));
      const anchorPolicy = auditAnchorPolicy(repoRoot);
      if (!anchorPolicy.ok) {
        findings.push(finding('FLOW-PHASE-GATE', '.sdlc/config.yaml', 1, `G0 审计锚点策略未满足：${anchorPolicy.message}`));
      } else if (anchorPolicy.waived) {
        evidence.push(`审计锚点显式豁免（not_configured）：${anchorPolicy.reason}`);
      } else {
        evidence.push(anchorPolicy.message);
      }
      const constitRes = validateConstitution(repoRoot);
      if (!constitRes.ok) {
        findings.push(finding('FLOW-PHASE-GATE', '.sdlc/constitution.yaml', 1, `G0 Constitution Check 未通过：${constitRes.message}`));
      } else {
        evidence.push('G0 Constitution Check 通过（文件结构/非占位）');
      }
      const runners = path.join(repoRoot, '.sdlc/runners.yaml');
      if (fs.existsSync(runners) && !readSimpleYaml(runners)) findings.push(finding('FLOW-PHASE-GATE', '.sdlc/runners.yaml', 1, 'G0 要求 runners.yaml 可解析（无自动派发能力时显式声明 active_adapter: "" 或 prompt_only）'));
      const humans = loadActors(repoRoot).filter(a => a.kind === 'human' && a.active && a.public_key && !isPlaceholderActor(a));
      if (!humans.length) findings.push(finding('FLOW-PHASE-GATE', '.sdlc/actors.yaml', 1, 'G0 要求至少 1 名 active、非模板占位、带真实 public_key 的 kind: human actor 作为人工签发人；Agent 不可签发'));
      evidence.push(`G0 严格治理基座：${requiredFiles.join(', ')}；human actors=${humans.length}`);
    } else {
      const legacyReason = configOptOutReason(repoRoot);
      if (!legacyReason) findings.push(finding('FLOW-PHASE-GATE', '.sdlc/config.yaml', 1, 'G0 仅允许显式 strict:false 且带非空 strict_reason 的 legacy 逃生口；缺少书面理由必须启用 strict: true'));
      const requiredFiles = ['.sdlc/owners.yaml', '.sdlc/roles.yaml'];
      for (const rf of requiredFiles) {
        if (!fs.existsSync(path.join(repoRoot, rf))) findings.push(finding('FLOW-PHASE-GATE', rf, 1, `G0 要求治理基座文件存在：${rf}`));
      }
      evidence.push(`G0 legacy opt-out（strict:false, strict_reason=${legacyReason || '缺失'}）基座文件检查：${requiredFiles.join(', ')}`);
    }
    if (!fs.existsSync(path.join(repoRoot, 'docs/00-governance/templates'))) findings.push(finding('FLOW-PHASE-GATE', 'docs/00-governance/templates', 1, 'G0 缺少 kit 模板基座（先执行 sdlc-install 安装 kit）'));
  }

  // Constitution Check：设计（G2）、任务（G3）、实现开工（G4）门禁统一校验 constitution 文件结构与内容非占位。
  if (['G2', 'G3', 'G4'].includes(phaseId)) {
    const constitRes = validateConstitution(repoRoot);
    if (!constitRes.ok) findings.push(finding('FLOW-PHASE-GATE', '.sdlc/constitution.yaml', 1, `${phaseId} Constitution Check 未通过：${constitRes.message}，禁止进入设计/任务/实现门禁`));
    else evidence.push(`${phaseId} Constitution Check 通过（文件结构/非占位）`);
  }

  const requiredTypes = (phase.requiredOutputs || []).filter((x: string) => DOC_TYPES.has(x) && x !== 'DELIVERY');
  for (const t of requiredTypes) {
    if (t === 'CR' || t === 'BUG') continue;
    const avail = effectiveDocs(ctx, t);
    if (!avail.length) {
      const anyDraft = activeDocs(ctx, t).length > 0;
      findings.push(finding('FLOW-PHASE-GATE', `stage:${phaseId}`, 1, `阶段 ${phaseId} 要求 ${t} 已生效${t === 'TC' ? '/锁定' : ''}${anyDraft ? '（当前仅有草稿/未签发文档）' : '（仓库无该类文档）'}`));
    } else {
      evidence.push(`${t}: ${avail.map(d => `${d.code || d.relPath}@${d.status}`).slice(0, 4).join(', ')}`);
    }
  }
  // conditional outputs: if any draft/effective exist, they must be effective; otherwise require a not-applicable record somewhere
  for (const t of (phase.conditionalOutputs || []).filter((x: string) => DOC_TYPES.has(x))) {
    const any = activeDocs(ctx, t);
    const eff = effectiveDocs(ctx, t);
    if (any.length && !eff.length) findings.push(finding('FLOW-PHASE-GATE', `stage:${phaseId}`, 1, `阶段 ${phaseId} 条件交付物 ${t} 已起草但未生效：要么完成独立评审并签发，要么登记不适用（${(phase.notApplicableRecord?.fields || []).join('/')}）`));
    if (!any.length) {
      const na = ctx.docs.some(d => /不适用/.test(d.raw) && (d.raw.includes(t) || d.type === 'PRD' || d.type === 'TD'));
      if (!na) findings.push(finding('FLOW-PHASE-GATE', `stage:${phaseId}`, 1, `阶段 ${phaseId} 可选/条件交付物 ${t} 既未产出也未发现不适用登记（须由 ${(phase.notApplicableRecord?.requiresRole || ['R2/R10']).join('/')} 记录：${(phase.notApplicableRecord?.fields || []).join('、')}）`));
    } else if (eff.length) evidence.push(`${t}: ${eff.length} 已生效`);
  }
  if (phaseId === 'G4') {
    const runsDir = path.join(repoRoot, '.sdlc', 'runs');
    const leases = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).filter(f => f.endsWith('.yaml')) : [];
    // 与 exec preflight 同一判定：租约必须通过审计 hash-chain + 指纹校验（checkLeaseForExec），不得仅凭 YAML 字段信任。
    const leaseCheck = (id: string, extra: any) => {
      const res = checkLeaseForExec(repoRoot, { run: id, ...extra });
      return res.lease ? res : { ...res, lease: loadLease(repoRoot, id) || undefined };
    };
    const checked = leases.map(f => ({ file: f, id: f.replace(/\.yaml$/, ''), res: leaseCheck(f.replace(/\.yaml$/, ''), { role: 'R6', task: opts.task }) }));
    const valid = checked.filter(x => x.res.ok && x.res.lease
      && x.res.lease.status === 'active'
      && ['R6'].includes(String(x.res.lease.role || '').toUpperCase())
      && ['sdlc-implement', 'sdlc-test-driven-development'].includes(String(x.res.lease.skill))
      && (!opts.task || !x.res.lease.task || String(x.res.lease.task) === opts.task));
    if (!valid.length) {
      const invalidReasons = checked.filter(x => !x.res.ok).map(x => `${x.id}: ${x.res.message}`).slice(0, 3).join('；');
      findings.push(finding('FLOW-PHASE-GATE', 'stage:G4', 1, `G4 开工要求有效的 R6 实现 Run Lease（active、未过期、skill=sdlc-implement、绑定当前 TASK、审计指纹一致）：发现 ${leases.length} 份租约但均无效${invalidReasons ? `（${invalidReasons}）` : ''}；先执行 context build --skill sdlc-implement --role R6 --actor <id> --task <TASK> --output delivery`));
    } else evidence.push(`有效 R6 Run Lease: ${valid.map(x => x.file).join(', ')}`);
    const tasks = opts.task ? activeDocs(ctx, 'TASK').filter(d => d.code === opts.task) : activeDocs(ctx, 'TASK');
    if (!tasks.length) findings.push(finding('FLOW-PHASE-GATE', 'stage:G4', 1, `G4 未找到 TASK${opts.task ? ` ${opts.task}` : ''}`));
    for (const tk of tasks) {
      if (String(tk.status) !== 'effective') findings.push(finding('FLOW-PHASE-GATE', tk.relPath, 1, `G4 要求 TASK ${tk.code} 已生效（当前=${tk.status || 'draft'}）`));
    }
  }
  if (phaseId === 'G5') {
    const deliveries = activeDocs(ctx, 'DELIVERY').filter(d => !opts.task || String(d.fields?.['任务包'] || d.frontmatter?.task || '') === opts.task || d.relPath.includes(opts.task || '@@'));
    const chosen = deliveries[deliveries.length - 1];
    if (!chosen) findings.push(finding('FLOW-PHASE-GATE', 'stage:G5', 1, `G5 要求 DELIVERY 交付说明${opts.task ? `（任务包 ${opts.task}）` : ''}：请基于 delivery 模板保存 docs/tasks/<task>-delivery.md`));
    else {
      // DELIVERY 契约 signerRoles=[]：不得走 effective/approve；必须完成独立评审并由 review-card 形成人类终审卡，
      // 且必须由非作者人类对终审卡载荷离线签名（review-card-payload → review-card-sign）。复用评审链完整性校验
      // （state/result/request/prompt/card/人类签名哈希与目标哈希绑定），防止伪造 state/README 卡/自洽链蒙混通过。
      const docHash = computeContentHash(chosen.raw);
      const chain = validateOrchestratedState({
        repoRoot, targetRel: chosen.relPath, targetType: chosen.type || null, docCode: chosen.code || null,
        currentHash: docHash, allowedStatuses: ['awaiting_human_review'], requireCard: true,
        requireHumanCardSignature: true, docAuthor: chosen.author,
      });
      if (!chain.ok) {
        const baseMsg = chain.message || '评审链校验失败';
        const hint = chain.rule_id === 'REVIEW-RESULT-STALE'
          ? 'G5 的 DELIVERY 独立评审未通过或已过期（目标内容变化需重新评审）'
          : (/尚无独立评审 accept|缺少 .sdlc\/reviews|尚无独立评审 accept|缺少/.test(baseMsg)
            ? 'G5 的 DELIVERY 尚未完成独立评审编排：先 review-self → review-prepare → 独立评审 → review-submit'
            : (/human_signature|人类签名|终审卡签名/.test(baseMsg)
              ? 'G5 的 DELIVERY 人类终审卡缺少有效人类签名（须 review-card → review-card-payload → 非作者人类离线签名 → review-card-sign）'
              : 'G5 的 DELIVERY 人类终审卡缺失/无效/绑定哈希不一致：须由 review-card 在 .sdlc/reviews/<key>/ 生成且与当前哈希匹配'));
        findings.push(finding('FLOW-PHASE-GATE', chosen.relPath, 1, `${hint}：${baseMsg}`));
      } else {
        evidence.push(`DELIVERY 独立评审通过 + 人类签名终审卡：${chain.cardPath}`);
      }
    }
    const runsDir = path.join(repoRoot, '.sdlc', 'runs');
    const leases = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).filter(f => f.endsWith('.yaml')) : [];
    const checkedCompleted = leases.map(f => ({ id: f.replace(/\.yaml$/, ''), res: (() => { const id = f.replace(/\.yaml$/, ''); const res = checkLeaseForExec(repoRoot, { run: id, allowCompleted: true, task: opts.task }); return res.lease ? res : { ...res, lease: loadLease(repoRoot, id) || undefined }; })() }));
    const completedLeases = checkedCompleted.filter(x => x.res.ok && x.res.lease
      && x.res.lease.status === 'completed'
      && String(x.res.lease.role || '').toUpperCase() === 'R6'
      && ['sdlc-implement', 'sdlc-test-driven-development'].includes(String(x.res.lease.skill))
      && (!opts.task || String(x.res.lease.task || '') === opts.task)).map(x => x.res.lease);
    if (!completedLeases.length) {
      const invalidReasons = checkedCompleted.filter(x => !x.res.ok).map(x => `${x.id}: ${x.res.message}`).slice(0, 3).join('；');
      findings.push(finding('FLOW-PHASE-GATE', 'stage:G5', 1, `G5 要求至少一个已完成的 R6 实现 Run Lease（context complete --run ... 成功且审计指纹一致）${invalidReasons ? `：${invalidReasons}` : ''}`));
    } else evidence.push(`已完成 R6 Run Lease: ${completedLeases.map(x => x.run_id).join(', ')}`);
    // CI/JUnit 证据：必须包含 testsuite/testcase、无 failure/error/skipped，且带 commit + ci=true provenance 并匹配当前 HEAD。
    const headCommit = resolveHeadCommit(repoRoot);
    const junit = inspectJunitEvidence(repoRoot, '.sdlc/evidence', { requireProvenance: true, expectedCommit: headCommit, requireCi: true });
    if (!junit.valid.length) {
      const provDetail = junit.invalid_provenance.map(p => `${p.file}:${p.rule_id}:${p.message}`).slice(0, 4).join('；');
      findings.push(finding('FLOW-PHASE-GATE', 'stage:G5', 1, `G5 要求至少一份通过 provenance 校验的 CI/JUnit 证据（commit=${headCommit || '无法解析'} + ci=true，testsuite/testcase 且无 failure/error/skipped）${provDetail ? `：${provDetail}` : ''}`));
    } else evidence.push(`有效 JUnit 证据 ${junit.valid.length} 份（commit/ci provenance 已校验）`);
  }
  if (phaseId === 'G6') {
    const headCommit = resolveHeadCommit(repoRoot);
    const junit = inspectJunitEvidence(repoRoot, '.sdlc/evidence', { requireProvenance: true, expectedCommit: headCommit, requireCi: true });
    if (!junit.valid.length) {
      const provDetail = junit.invalid_provenance.map(p => `${p.file}:${p.rule_id}:${p.message}`).slice(0, 4).join('；');
      findings.push(finding('FLOW-PHASE-GATE', 'stage:G6', 1, `G6 归因要求保留可追溯且通过 provenance 校验的 JUnit/CI 证据文件（.sdlc/evidence/*.xml，commit + ci=true）${provDetail ? `：${provDetail}` : ''}`));
    } else evidence.push(`G6 有效 JUnit 证据文件 ${junit.valid.length} 份（provenance 已校验）`);
  }
  if (phaseId === 'G8') {
    const hasMetrics = fs.existsSync(path.join(repoRoot, '.sdlc', 'metrics')) && fs.readdirSync(path.join(repoRoot, '.sdlc', 'metrics')).length > 0;
    if (!hasMetrics) findings.push(finding('FLOW-PHASE-GATE', 'stage:G8', 1, 'G8 要求 .sdlc/metrics 已更新（返工/门禁改进指标）'));
    else evidence.push('.sdlc/metrics 已更新');
  }

  const ok = findings.every(f => f.severity !== 'error');
  return {
    ok, exitCode: ok ? 0 : 1, phase: phaseId, phase_name: phase.name, review_node: phase.reviewNode,
    rule_id: ok ? undefined : 'FLOW-PHASE-GATE',
    message: ok ? `阶段 ${phaseId} 门禁通过：${phase.reviewNode}` : `阶段 ${phaseId} 门禁未通过：${findings.filter(f => f.severity === 'error').length} 个缺口`,
    evidence, findings,
  };
}

export function convergeCheck(opts: { repoRoot: string; target: string; files?: string[] }): any {
  const repoRoot = path.resolve(opts.repoRoot);
  const targetAbs = path.resolve(repoRoot, opts.target);
  if (!fs.existsSync(targetAbs)) return { ok: false, exitCode: 2, message: `目标不存在：${opts.target}` };
  const relPath = rel(repoRoot, targetAbs);
  const ctx = buildRepoContext({ repoRoot });
  const targetDoc = ctx.docs.find(d => path.resolve(d.absPath) === path.resolve(targetAbs));
  const key = path.basename(relPath, '.md').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 120);
  // find review state (legacy convergence signal; kept alongside semantic audit)
  let state: any = null;
  const reviewsDir = path.join(repoRoot, '.sdlc', 'reviews');
  if (fs.existsSync(reviewsDir)) {
    for (const k of fs.readdirSync(reviewsDir)) {
      const sp = path.join(reviewsDir, k, 'state.json');
      if (!fs.existsSync(sp)) continue;
      try { const s = JSON.parse(fs.readFileSync(sp, 'utf8')); if (s.target === relPath) { state = s; break; } } catch { /* ignore */ }
    }
  }
  const rounds = Array.isArray(state?.rounds) ? state.rounds : [];
  const sigs = rounds.map((r: any) => r.findings_signature).filter(Boolean);
  const repeated = sigs.length - new Set(sigs).size;
  const legacy = state ? {
    status: state.status, rounds: rounds.length, unique_findings_signatures: new Set(sigs).size, repeated_findings: repeated,
    convergence: state.status === 'independent_review_passed' || state.status === 'approved' || state.status === 'awaiting_human_review' ? 'converged' : (state.status === 'round_limit_escalated' ? 'escalated' : 'iterating'),
  } : null;

  // Semantic convergence applies to TASK (implementation vs task contract). For non-TASK docs keep review-state convergence.
  if (targetDoc && targetDoc.type === 'TASK') {
    const gaps: Array<{ class: 'missing' | 'partial' | 'contradicts' | 'unrequested'; item: string; evidence: string; required_fix: string }> = [];
    const body = String(targetDoc.body || '');
    const unresolvedChecks = Array.from(body.matchAll(/^\s*[-*]\s*\[\s\]\s*(.+)$/gm)).map(m => m[1].trim());
    for (const item of unresolvedChecks) gaps.push({ class: 'missing', item: `未完成检查项：${item}`, evidence: `${relPath} checkbox 未勾选`, required_fix: `实现“${item}”并补充可核对证据（命令 + 退出码 + commit/测试标识），复跑 converge` });
    const doneChecks = Array.from(body.matchAll(/^\s*[-*]\s*\[[xX]\]\s*(.+)$/gm)).map(m => m[1].trim());

    // Gather changed files from explicit list first, else git status --porcelain=v1 -z --untracked-files=all（保留真实路径空白）。
    let changed: string[] = [];
    let changeSource = '';
    if (Array.isArray(opts.files) && opts.files.length) {
      changed = opts.files.map(f => rel(repoRoot, path.resolve(repoRoot, f))).filter(Boolean);
      changeSource = 'explicit --files';
    } else {
      try {
        // -z 输出真实路径（不转义/不引号包裹，首尾空格必须保留）；rename/copy 的旧路径同样纳入检查。
        const out = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        const tokens = String(out || '').split('\0');
        const paths: string[] = [];
        for (let i = 0; i < tokens.length;) {
          const entry = tokens[i++];
          if (!entry) continue;
          const statusCode = entry.slice(0, 2);
          const rawPath = entry.slice(3);
          const isRenameCopy = statusCode.includes('R') || statusCode.includes('C');
          const oldPath = isRenameCopy ? (tokens[i++] || '') : '';
          if (rawPath) paths.push(rawPath);
          if (oldPath) paths.push(oldPath);
        }
        changed = paths.map(f => rel(repoRoot, path.resolve(repoRoot, f))).filter(Boolean);
        changeSource = 'git status --porcelain=v1 -z --untracked-files=all';
      } catch { changeSource = 'git 不可用且未提供 --files'; }
    }
    // 工具产物与目标 TASK 自身（docpack refresh 等合法写入）不计入业务实现变更范围，避免 converge 自循环。
    changed = changed.filter((f) => {
      const nf = f.replace(/\\/g, '/');
      if (nf === relPath) return false;
      return !isToolArtifactPath(nf);
    });
    const scopeRaw = (targetDoc.frontmatter?.write_scope ?? targetDoc.fields?.write_scope ?? targetDoc.frontmatter?.writeScope ?? []);
    const scope: string[] = (Array.isArray(scopeRaw) ? scopeRaw : String(scopeRaw || '').split(/[,\s]+/)).map((x: any) => String(x).trim()).filter(Boolean).filter(x => x !== '—' && x !== '[]');
    const matchGlob = (file: string, glob: string): boolean => {
      const g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
      const f = file.replace(/\\/g, '/');
      // 首尾空白路径不得被 glob 通配吞入写域，按真实路径判为越界。
      if (!f || f !== f.trim()) return false;
      const gl = g.toLowerCase();
      const fl = f.toLowerCase();
      if (gl.endsWith('/**')) return fl === gl.slice(0, -3) || fl.startsWith(gl.slice(0, -3) + '/');
      let rx = '^';
      for (let i = 0; i < g.length; i++) {
        const ch = g[i];
        if (ch === '*') {
          if (g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; rx += '(?:.*/)?'; } else rx += '.*'; }
          else rx += '[^/]*';
        } else if (ch === '?') rx += '[^/]';
        else if ('.+^${}()|[]\\'.includes(ch)) rx += '\\' + ch;
        else rx += ch;
      }
      rx += '$';
      try { return new RegExp(rx, 'iu').test(f); } catch { return false; }
    };
    const allowed = scope;
    if (!allowed.length) gaps.push({ class: 'missing', item: 'TASK 缺少 write_scope', evidence: relPath, required_fix: '先在 TASK 中声明 write_scope（允许写入 glob）并重新签发，再执行实现' });
    const protectedPath = (f: string) => isProtectedGovernancePath(f);
    let hasTestChange = false;
    const textCache = new Map<string, string>();
    for (const f of changed) {
      const nf = f.replace(/\\/g, '/');
      if (protectedPath(nf)) gaps.push({ class: 'contradicts', item: `越界修改受保护治理路径 ${nf}`, evidence: `${changeSource}: ${f}`, required_fix: `回滚 ${nf}；受保护路径只能由治理流程/人类签发变更` });
      else if (allowed.length && !allowed.some(g => matchGlob(nf, g))) gaps.push({ class: 'unrequested', item: `未请求的改动文件 ${nf}`, evidence: `${changeSource}: ${f} 不在 write_scope（${allowed.join(' , ')}）`, required_fix: `删除或回滚 ${nf}，或在获得 CR/新 TASK 授权后再改` });
      if (/(^|\/)(__tests__|tests?|spec)\//.test(nf) || /\.(test|spec)\.[A-Za-z0-9]+$/.test(nf)) hasTestChange = true;
      const abs = path.join(repoRoot, nf);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile() && /\.(ts|tsx|js|jsx|mjs|cjs|java|kt|py|sql|go|rs|cs)$/i.test(nf) && fs.statSync(abs).size <= 512 * 1024) {
        textCache.set(nf, fs.readFileSync(abs, 'utf8'));
      }
    }
    for (const [nf, text] of textCache) {
      if (/(TODO|FIXME|not implemented|尚未实现|待实现)/i.test(text)) {
        gaps.push({ class: 'partial', item: `实现中存在未完成/占位标记：${nf}`, evidence: `静态扫描命中 TODO/FIXME/not implemented`, required_fix: `完成 ${nf} 中的未完成逻辑或拆分为新 TASK；不得留占位符交付` });
      }
      if (/\b(DECIMAL|FLOAT|DOUBLE)\b/i.test(text) && /(金额|amount|balance|price|fee|money)/i.test(text)) {
        gaps.push({ class: 'contradicts', item: `金额字段使用了浮点/DECIMAL 语义：${nf}`, evidence: `静态扫描命中 (DECIMAL|FLOAT|DOUBLE) 与金额字段`, required_fix: `按数据库标准改为 BIGINT 最小货币单位（分）并补迁移/测试` });
      }
    }
    const specText = `${body}\n${JSON.stringify(targetDoc.frontmatter || {})}\n${JSON.stringify(targetDoc.fields || {})}`;
    const needsTestEvidence = /(测试|test|TDD|验收|evidence_required|evidenceRequired)/i.test(specText) || doneChecks.some(x => /测试|test|验收/i.test(x));
    if (needsTestEvidence && !hasTestChange) {
      gaps.push({ class: 'missing', item: '缺少与实现同 commit 的测试变更证据', evidence: `${changeSource} 未发现测试文件改动（checkbox 勾选不算证据）`, required_fix: `为新增/修改行为补充自动化测试并提交，产出 JUnit/CI evidence 后复跑 converge` });
    }
    if (!changed.length && (unresolvedChecks.length || doneChecks.length)) {
      gaps.push({ class: 'missing', item: '未发现任何代码改动证据（无 diff / 无 untracked）', evidence: changeSource, required_fix: `实际实现任务并提交代码/测试后再调用 converge；禁止仅勾选 checkbox 宣称完成` });
    }
    // de-duplicate identical gaps
    const seenGap = new Set<string>();
    const uniqueGaps = gaps.filter(g => { const k = `${g.class}|${g.item}`; if (seenGap.has(k)) return false; seenGap.add(k); return true; });
    if (uniqueGaps.length === 0) {
      return {
        ok: state ? state.status !== 'round_limit_escalated' : true,
        exitCode: state && state.status === 'round_limit_escalated' ? 1 : 0,
        rule_id: state && state.status === 'round_limit_escalated' ? 'REVIEW-ROUND-LIMIT' : 'CONVERGE-CLEAN',
        target: relPath, task: targetDoc.code || null, changed_files: changed, change_source: changeSource,
        gaps: [], gap_count: 0, repair_tasks: [], review_state: legacy,
        convergence: 'converged', message: `收敛审计通过：${targetDoc.code || relPath} 无 missing/partial/contradicts/unrequested 缺口（changed=${changed.length}）`,
      };
    }
    // Append-only repair TASK draft: never mutate original TASK; each converge run writes a new immutable artifact.
    const stamp = nowIso().replace(/[-:.TZ]/g, '').slice(0, 14);
    const gapHash = sha256(JSON.stringify(uniqueGaps)).slice(0, 8);
    const dir = path.join(repoRoot, '.sdlc', 'converge');
    fs.mkdirSync(dir, { recursive: true });
    const repairRel = `.sdlc/converge/repair-task-${stamp}-${gapHash}.md`;
    const repairAbs = path.join(repoRoot, repairRel);
    if (!fs.existsSync(repairAbs)) {
      const repairCode = `TASK-CONVERGE-${gapHash.toUpperCase()}`;
      const md = [
        '---', `code: ${repairCode}`, 'status: draft', 'template_version: v2.1', `author: sdlc-gate converge`, `title: converge 修复任务（源任务 ${targetDoc.code || relPath}）`, `source_task: ${targetDoc.code || relPath}`, 'write_scope:', ...(allowed.length ? allowed.map(g => `  - "${g}"`) : ['  - "src/**"', '  - "tests/**"']), 'append_only: true', '---', '',
        `# converge 修复任务（源任务 ${targetDoc.code || relPath}）`, '',
        '**结论**：存在未收敛缺口；本任务由 `sdlc-gate converge` 自动生成（append-only，不修改原任务）。', '',
        '## 缺口清单', '',
        '| 类别 | 缺口 | 证据 | 必须修复动作 |', '| --- | --- | --- | --- |',
        ...uniqueGaps.map(g => `| ${g.class} | ${g.item.replace(/\|/g, '\\|')} | ${g.evidence.replace(/\|/g, '\\|')} | ${g.required_fix.replace(/\|/g, '\\|')} |`),
        '', '## 完成判据', '', '- [ ] 逐项修复上表缺口并补充测试/证据', '- [ ] 复跑 `sdlc-gate converge --file ' + relPath + '` 得到 0 缺口', '',
        `> 来源变更集：${changeSource}；changed=${changed.length}；生成时间=${nowIso()}。`,
      ].join('\n') + '\n';
      fs.writeFileSync(repairAbs, md, 'utf8');
    }
    return {
      ok: false, exitCode: 1, rule_id: 'CONVERGE-GAPS-OPEN', target: relPath, task: targetDoc.code || null,
      changed_files: changed, change_source: changeSource, gaps: uniqueGaps, gap_count: uniqueGaps.length,
      repair_tasks: [repairRel], review_state: legacy, convergence: 'gaps_open',
      message: `收敛审计发现 ${uniqueGaps.length} 个缺口（missing=${uniqueGaps.filter(g => g.class === 'missing').length}, partial=${uniqueGaps.filter(g => g.class === 'partial').length}, contradicts=${uniqueGaps.filter(g => g.class === 'contradicts').length}, unrequested=${uniqueGaps.filter(g => g.class === 'unrequested').length}）；已生成 append-only 修复任务 ${repairRel}`,
    };
  }

  if (!state) return { ok: false, exitCode: 1, rule_id: 'FLOW-PHASE-GATE', message: `未找到 ${relPath} 的评审状态：无法判断收敛` };
  return {
    ok: state.status !== 'round_limit_escalated',
    exitCode: state.status === 'round_limit_escalated' ? 1 : 0,
    rule_id: state.status === 'round_limit_escalated' ? 'REVIEW-ROUND-LIMIT' : undefined,
    target: relPath, status: state.status, rounds: rounds.length, unique_findings_signatures: new Set(sigs).size, repeated_findings: repeated,
    convergence: legacy?.convergence,
    message: state.status === 'round_limit_escalated' ? (state.escalation_reason || '评审轮次超限，升级 R2/R10') : `收敛状态：${state.status}（rounds=${rounds.length}，重复签名=${repeated}）`,
  };
}