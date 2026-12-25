import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const REWORK_FORMULA = 'R_rework = W / H（W=观察窗内经确认的返工交接事件数；H=同一观察窗内完成并进入独立评审/人工评审的交接事件总数）';
const Z_95 = 1.959963984540054;

function sha256(s: string | Buffer): string { return crypto.createHash('sha256').update(s).digest('hex'); }
function canonical(v: any): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}

export function wilsonUpper(w: number, n: number, z = Z_95): number {
  if (n <= 0) return 1;
  const p = w / n;
  const d = 1 + z * z / n;
  const center = p + z * z / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n);
  return Math.min(1, (center + margin) / d);
}

export function requiredHandoffsForZeroEvent(baselineRate: number): number {
  const t = baselineRate / 100;
  return Math.ceil((Z_95 * Z_95) * (1 / t - 1));
}

export interface ReworkRecord { handoff_id: string; outcome: 'accepted' | 'reworked'; created_at: string; rework_reason_code?: string; exclusion_code?: string; exclusion_confirmed_by?: string; discovered_at?: string; source?: string; phase?: string; role?: string; severity?: string; }

export function reworkEventsPath(repoRoot: string): string {
  return path.join(path.resolve(repoRoot), '.sdlc', 'metrics', 'rework-events.jsonl');
}

/** Append-only rework ledger writer. Deduplicates an identical tail event for the same handoff (idempotent verification/re-run). */
export function appendReworkEvent(opts: { repoRoot: string; event: ReworkRecord }): { ok: boolean; appended: boolean; path: string; message: string } {
  const abs = reworkEventsPath(opts.repoRoot);
  const e = { ...opts.event, schema_version: 'rework-event/v2.1' };
  if (!e.handoff_id || !['accepted', 'reworked'].includes(e.outcome) || !e.created_at) {
    return { ok: false, appended: false, path: abs, message: 'rework 事件缺少 handoff_id / outcome(accepted|reworked) / created_at' };
  }
  if (e.outcome === 'reworked' && !e.rework_reason_code) return { ok: false, appended: false, path: abs, message: 'reworked 事件必须包含 rework_reason_code（根因分类枚举）' };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (fs.existsSync(abs)) {
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(l => l.trim());
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const prev = JSON.parse(lines[i]);
        if (prev.handoff_id !== e.handoff_id) continue;
        if (prev.outcome === e.outcome && String(prev.rework_reason_code || '') === String(e.rework_reason_code || '')) {
          return { ok: true, appended: false, path: abs, message: `rework 事件已存在，跳过重复追加：${e.handoff_id} ${e.outcome}` };
        }
        break;
      } catch { break; }
    }
  }
  fs.appendFileSync(abs, JSON.stringify(e) + '\n', 'utf8');
  return { ok: true, appended: true, path: abs, message: `rework 事件已追加：${e.handoff_id} ${e.outcome}` };
}

function loadBaseline(abs: string): { ok: boolean; baseline?: any; errors: string[] } {
  if (!fs.existsSync(abs)) return { ok: false, errors: [`基线文件不存在：${abs}`] };
  let b: any;
  try { b = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e: any) { return { ok: false, errors: [`基线 JSON 解析失败：${e.message}`] }; }
  const errors: string[] = [];
  for (const k of ['baseline_id', 'r_baseline', 'source', 'frozen_at', 'frozen_commit', 'h_baseline', 'w_baseline', 'integrity_sha256']) {
    if (b[k] === undefined || b[k] === null || b[k] === '') errors.push(`基线缺少必填字段 ${k}`);
  }
  if (typeof b.r_baseline !== 'number' || !(b.r_baseline > 0 && b.r_baseline <= 1)) errors.push('r_baseline 必须为 (0,1] 之间的小数（例如 0.3 表示 30%）');
  const { integrity_sha256, signature, ...payload } = b;
  const expect = sha256(canonical(payload));
  if (integrity_sha256 && integrity_sha256 !== expect) errors.push('基线 integrity_sha256 校验失败：文件疑似被篡改，禁止用于 100 倍宣称');
  if (b.frozen_at && Number.isNaN(Date.parse(b.frozen_at))) errors.push('基线 frozen_at 不是合法 ISO 时间');
  return { ok: errors.length === 0, baseline: b, errors };
}

function loadEvents(abs: string, windowDays: number): { ok: boolean; events: ReworkRecord[]; errors: string[]; windowStart: string } {
  const now = Date.now();
  const windowStart = new Date(now - windowDays * 86400 * 1000).toISOString();
  if (!fs.existsSync(abs)) return { ok: true, events: [], errors: [], windowStart };
  const events: ReworkRecord[] = [];
  const errors: string[] = [];
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(l => l.trim());
  for (let i = 0; i < lines.length; i++) {
    try {
      const e = JSON.parse(lines[i]);
      if (!e.handoff_id || !['accepted', 'reworked'].includes(e.outcome) || !e.created_at) {
        errors.push(`事件第 ${i + 1} 行缺 handoff_id/outcome(accepted|reworked)/created_at`);
        continue;
      }
      if (e.outcome === 'reworked' && !e.rework_reason_code) errors.push(`事件第 ${i + 1} 行 outcome=reworked 必须有 rework_reason_code`);
      if (Date.parse(e.created_at) >= Date.parse(windowStart) && Date.parse(e.created_at) <= now) events.push(e);
    } catch (e: any) { errors.push(`事件第 ${i + 1} 行 JSON 解析失败：${e.message}`); }
  }
  return { ok: errors.length === 0, events, errors, windowStart };
}

export function computeReworkMetrics(opts: { repoRoot: string; baselinePath?: string; eventsPath?: string; windowDays?: number; exclude?: boolean }): any {
  // (see below) baseline/events loaded from default paths under .sdlc/metrics when not supplied
  const repoRoot = path.resolve(opts.repoRoot);
  const baselineAbs = opts.baselinePath ? path.resolve(opts.baselinePath) : path.join(repoRoot, '.sdlc', 'metrics', 'rework-baseline.json');
  const eventsAbs = opts.eventsPath ? path.resolve(opts.eventsPath) : path.join(repoRoot, '.sdlc', 'metrics', 'rework-events.jsonl');
  const windowDays = Number(opts.windowDays || 30);
  const bRes = loadBaseline(baselineAbs);
  const eRes = loadEvents(eventsAbs, windowDays);
  const errors = [...bRes.errors, ...eRes.errors];
  const baseline = bRes.baseline || {};
  const events = eRes.events;
  // Fold append-only event stream: accepted → reworked updates the same handoff's final outcome; multiple rework loops on
  // the same handoff increment L (correction-loop count) while H/W remain handoff-denominated.
  const groups = new Map<string, ReworkRecord[]>();
  for (const e of events) {
    if (!groups.has(e.handoff_id)) groups.set(e.handoff_id, []);
    groups.get(e.handoff_id)!.push(e);
  }
  const latestByHandoff: ReworkRecord[] = [];
  for (const [, list] of groups) latestByHandoff.push(list[list.length - 1]);
  const H = groups.size;
  const finalReworked = latestByHandoff.filter(e => e.outcome === 'reworked');
  const exclusions = finalReworked.filter(e => e.exclusion_code && e.exclusion_confirmed_by);
  const excludedIds = new Set(exclusions.map(e => e.handoff_id));
  const W_raw = finalReworked.length;
  const W = W_raw - exclusions.length;
  const L = Array.from(groups.entries()).reduce((acc, [id, list]) => {
    if (excludedIds.has(id)) return acc;
    return acc + list.filter(e => e.outcome === 'reworked' && e.rework_reason_code).length;
  }, 0);
  const R_post = H > 0 ? W / H : null;
  const FPY = R_post !== null ? Math.max(0, 1 - R_post) : null;
  const LPH = H > 0 ? L / H : null;
  const rBaseline = typeof baseline.r_baseline === 'number' ? baseline.r_baseline : null;
  const target = rBaseline !== null ? rBaseline / 100 : null;
  const upper = H > 0 && R_post !== null ? wilsonUpper(W, H) : 1;
  const requiredNZero = rBaseline !== null ? requiredHandoffsForZeroEvent(rBaseline) : null;
  const sampleOk = requiredNZero !== null ? H >= requiredNZero : false;
  const ratio = R_post !== null && rBaseline ? (R_post === 0 ? Infinity : rBaseline / R_post) : 0;
  const targetMet = R_post !== null && target !== null && R_post <= target && upper < target && sampleOk && errors.length === 0;

  // Diagnostic FPY_review: first-round independent review accept rate from review-orchestrator state ledger.
  let reviewTotal = 0; let reviewFirstAccept = 0;
  const reviewsRoot = path.join(repoRoot, '.sdlc', 'reviews');
  if (fs.existsSync(reviewsRoot)) {
    for (const k of fs.readdirSync(reviewsRoot)) {
      const sp = path.join(reviewsRoot, k, 'state.json');
      if (!fs.existsSync(sp)) continue;
      try {
        const st = JSON.parse(fs.readFileSync(sp, 'utf8'));
        const rounds = Array.isArray(st.rounds) ? st.rounds : [];
        if (!rounds.length) continue;
        reviewTotal++;
        const first = rounds[0];
        if (String(first.outcome || first.computed_outcome || first.verdict || '') === 'accept') reviewFirstAccept++;
      } catch { /* ignore unreadable review state */ }
    }
  }
  const fpyReview = reviewTotal > 0 ? reviewFirstAccept / reviewTotal : null;
  const dim = (key: 'phase' | 'role' | 'severity') => {
    const out: Record<string, { H: number; W: number; R: number | null }> = {};
    for (const [id, list] of groups) {
      const latest = list[list.length - 1];
      const k = String((latest as any)[key] || 'unknown');
      if (!out[k]) out[k] = { H: 0, W: 0, R: null };
      out[k].H++;
      if (latest.outcome === 'reworked' && !delistExcluded(latest)) out[k].W++;
    }
    for (const k of Object.keys(out)) out[k].R = out[k].H ? out[k].W / out[k].H : null;
    return out;
  };
  function delistExcluded(e: ReworkRecord): boolean { return Boolean(e.exclusion_code && e.exclusion_confirmed_by); }
  const byPhase = dim('phase'); const byRole = dim('role'); const bySeverity = dim('severity');

  // 100x claim requires frozen tamper-evident baseline, measured source, adequate sample, Wilson upper < target, blind audit consistency
  const auditPath = path.join(repoRoot, '.sdlc', 'metrics', 'rework-audit.json');
  let audit: any = null;
  if (fs.existsSync(auditPath)) { try { audit = JSON.parse(fs.readFileSync(auditPath, 'utf8')); } catch { audit = null; } }
  const blindOk = Boolean(audit && audit.blind_reviewed === true && typeof audit.agreement_rate === 'number' && audit.agreement_rate >= 0.9 && Number(audit.sample_size || 0) >= Math.min(H, 30));
  const baselineFrozenOk = Boolean(bRes.ok && baseline.source && baseline.frozen_at && baseline.frozen_commit && baseline.integrity_sha256);
  const claimed = Boolean(baselineFrozenOk && eRes.ok && errors.length === 0 && H > 0 && R_post === 0 && sampleOk && target != null && upper != null && upper < target && blindOk && String(baseline.source) === 'measured');
  const supported = claimed ? 'supported' : 'not_supported';

  const exitCode = supported === 'supported' ? 0 : (errors.length ? 1 : 0);
  return {
    // ok 与 exitCode 严格一致（ok === (exitCode === 0)），避免 CI 按 ok / 按退出码得到相反结论。
    ok: exitCode === 0,
    exitCode,
    formula: REWORK_FORMULA,
    window_days: windowDays, window_start: eRes.windowStart,
    baseline: rBaseline !== null ? { id: baseline.baseline_id, r_baseline: rBaseline, h_baseline: baseline.h_baseline, w_baseline: baseline.w_baseline, frozen_at: baseline.frozen_at, frozen_commit: baseline.frozen_commit, integrity_verified: Boolean(bRes.ok && baseline.integrity_sha256), source: baseline.source } : null,
    observed: {
      H, W_raw, W, L, excluded: exclusions.length, R_post,
      FPY, LPH, LPH_formula: 'L/H（L=观察窗内经确认的纠正循环总数，同一交接可多次返工）',
      FPY_review: fpyReview, FPY_review_n: reviewTotal,
      ratio_baseline_over_post: ratio === Infinity ? '∞' : ratio,
      wilson_95_upper: upper,
      byPhase, byRole, bySeverity,
    },
    target: { r_target: target, required_handoffs_if_zero_events: requiredNZero, sample_size_sufficient: sampleOk, target_met: Boolean(R_post !== null && target !== null && R_post <= target) },
    blind_audit: { required: true, path: '.sdlc/metrics/rework-audit.json', verified: blindOk, detail: audit ? { agreement_rate: audit.agreement_rate, sample_size: audit.sample_size, blind_reviewed: audit.blind_reviewed } : null },
    claimedRework100xSupported: claimed,
    claim_status: supported,
    claim_blockers: claimed ? [] : [
      ...(baselineFrozenOk ? [] : ['基线未冻结/缺失完整性校验（baseline_id/r_baseline/source/frozen_at/frozen_commit/integrity_sha256）']),
      ...(String(baseline.source) === 'measured' ? [] : [`基线来源必须是 measured（当前=${baseline.source || '缺失'}）；模拟/估算基线不得用于 100× 宣称`]),
      ...(errors.length ? errors : []),
      ...(H === 0 ? ['无观察窗事件（H=0）'] : []),
      ...(R_post !== null && target !== null && R_post <= target ? [] : [target !== null ? `R_post=${R_post} 未 ≤ ${target}` : '缺少基线 R_baseline']),
      ...(sampleOk ? [] : [`样本量不足：零事件双侧 95% Wilson 至少需 H>${requiredNZero}`]),
      ...(upper < (target ?? 0) ? [] : [`Wilson 95% 上限 ${upper.toFixed(6)} 未低于目标 ${target}`]),
      ...(blindOk ? [] : ['缺少盲审一致性：.sdlc/metrics/rework-audit.json 需 blind_reviewed=true、agreement_rate>=0.9、sample_size>=min(H,30)']),
    ],
    exclusion_rule: '仅 exclusion_code + exclusion_confirmed_by（非作者独立确认）计入排除；未确认排除一律计入 W',
    note: '未达到全部条件前不得对外宣称返工率降至原水平 1/100；零事件场景用 Wilson 单侧上界防“小样本零返工”假阳性。',
  };
}

export function freezeBaseline(opts: { repoRoot: string; baselineId: string; rBaseline: number; h: number; w: number; source: string; frozenCommit: string; frozenAt?: string; out?: string }): any {
  const repoRoot = path.resolve(opts.repoRoot);
  const errors: string[] = [];
  const baselineId = String(opts.baselineId || '').trim();
  if (!baselineId) errors.push('--id 不能为空');
  if (opts.source !== 'measured') {
    errors.push(`source 必须精确等于 measured（当前=${String(opts.source ?? '') || '空'}）；模拟/估算基线不得冻结用于 100× 宣称`);
  }
  const rBaseline = opts.rBaseline;
  if (typeof rBaseline !== 'number' || !Number.isFinite(rBaseline) || !(rBaseline > 0 && rBaseline <= 1)) {
    errors.push(`r-baseline 必须为 (0,1] 区间数字（当前=${String(rBaseline)}）`);
  }
  const h = opts.h;
  const hOk = typeof h === 'number' && Number.isInteger(h) && h >= 1;
  if (!hOk) errors.push(`h 必须为正整数且 >=1（当前=${String(h)}）`);
  const w = opts.w;
  const wOk = typeof w === 'number' && Number.isInteger(w) && w >= 0;
  if (!wOk) errors.push(`w 必须为非负整数（当前=${String(w)}）`);
  if (hOk && wOk && w > h) errors.push(`w 必须 <= h（当前 w=${w}, h=${h}）`);
  const frozenCommit = String(opts.frozenCommit || '').trim();
  if (!/^[0-9a-f]{7,40}$/i.test(frozenCommit)) {
    errors.push(`--commit 必须为 7-40 位十六进制 git commit（当前=${frozenCommit || '空'}）`);
  }
  if (opts.frozenAt !== undefined) {
    const fa = String(opts.frozenAt || '').trim();
    if (!fa || Number.isNaN(Date.parse(fa))) errors.push(`frozenAt 不是合法 ISO 时间（当前=${fa || '空'}）`);
  }
  if (errors.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      message: `返工基线参数非法（未写入/未覆盖目标文件）：${errors.join('；')}`,
      errors,
    };
  }
  const payload: any = {
    schema_version: 'rework-baseline/v2.1',
    baseline_id: baselineId,
    r_baseline: rBaseline,
    h_baseline: h,
    w_baseline: w,
    source: opts.source,
    frozen_at: opts.frozenAt || new Date().toISOString(),
    frozen_commit: frozenCommit,
    window_basis: '30d',
  };
  payload.integrity_sha256 = sha256(canonical(payload));
  const out = opts.out ? path.resolve(opts.out) : path.join(repoRoot, '.sdlc', 'metrics', 'rework-baseline.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return { ok: true, exitCode: 0, message: `基线已冻结：${path.relative(repoRoot, out).replace(/\\/g, '/')}（integrity_sha256=${payload.integrity_sha256}）`, baseline: payload };
}