import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { colIndex, ID_PATTERNS, matchesIdKind, STATUS, asStringList, PERMISSIONS } from '../contracts';
import { readSimpleYaml, leaseFingerprint, findLeaseIssuanceAudit } from './role-access';
import { verifyAuditLog } from '../audit';
import { Doc, RepoContext, isExceptionValid } from '../doc-model';
import { validateExceptionRecord } from '../exceptions';
import { finding } from '../finding';
import type { Finding } from '../types';
import { isPlaceholderText, nonAllDashRows, proseTextNodes } from '../rule-utils';

export function globToRegex(glob: string): RegExp {
  let g = String(glob || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  let out = '^';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*') {
      if (g[i + 1] === '*') {
        i++; // consume second *
        if (g[i + 1] === '/') { i++; out += '(?:.*/)?'; }
        else out += '.*';
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('.+^${}()|[]\\'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += '$';
  // 跨平台（Windows/macOS 大小写不敏感文件系统）统一大小写无关匹配，防大小写变体绕过受保护路径/写域。
  return new RegExp(out, 'iu');
}

export function matchAnyGlob(fileRel: string, globs: string[]): boolean {
  const raw = String(fileRel || '');
  // 首尾空白路径不得被 glob 归一/吞入写域（防止 "src/x " 等被 ** 通配吞掉）；按真实路径判为越界。
  if (!raw || raw !== raw.trim()) return false;
  const norm = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  return globs.some(g => globToRegex(g).test(norm));
}

/**
 * 解析 --base 等基线参数为真实 commit hash（fail-closed）：
 * 拒绝空值/选项型值（以 '-' 开头）/空白控制字符；使用 rev-parse --verify --end-of-options 解析，
 * 调用方只可把返回的 hash 传给 git diff/show，绝不透传原始输入（防 --output/--diff-filter 等选项注入）。
 */
export function resolveCommitRef(repoRoot: string, raw: string): { ok: true; sha: string } | { ok: false; message: string } {
  const base = String(raw ?? '').trim();
  if (!base) return { ok: false, message: '--base 不能为空' };
  if (base.startsWith('-')) return { ok: false, message: `--base 不得为选项型值：${base}` };
  if (/[\s\u0000-\u001f\u007f]/.test(base)) return { ok: false, message: `--base 含非法空白/控制字符：${base}` };
  try {
    const out = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 });
    const sha = String(out || '').trim();
    if (!/^[0-9a-f]{40,64}$/i.test(sha)) return { ok: false, message: `--base 无法解析为 commit：${base}` };
    return { ok: true, sha };
  } catch (e: any) {
    return { ok: false, message: `--base 无法解析为 commit（${base}）：${String(e?.message || e).split(/\r?\n/)[0]}` };
  }
}

/** 受保护治理路径唯一事实源：contracts/roles/permissions.json#protectedPaths（+ 少量非业务托管文件）。 */
export function protectedPathGlobs(): string[] {
  const p = (PERMISSIONS as any).protectedPaths;
  return Array.isArray(p) ? p.map(String) : [];
}

const EXTRA_PROTECTED_RE = [
  /^AGENTS\.md$/i,
  /^\.git\//i,
  /^\.sdlc\/owners\.yaml$/i,
];

export function isProtectedGovernancePath(fileRel: string): boolean {
  const f = String(fileRel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (EXTRA_PROTECTED_RE.some(re => re.test(f))) return true;
  return protectedPathGlobs().some(g => globToRegex(g).test(f));
}

// gate 自身工具产物目录（租约/评审/交接/证据/指标/审计/收敛/例外/评审包/MCP 缓存）：默认变更集与 converge 均视为合法产物
const TOOL_ARTIFACT_RE = /^\.sdlc\/(?:runs|reviews|handoffs|evidence|metrics|audit|converge|exceptions|review-packs|cache\/mcp)\//i;

export function isToolArtifactPath(relPath: string): boolean {
  const f = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  return TOOL_ARTIFACT_RE.test(f) || f.toLowerCase() === '.sdlc/approval-audit.jsonl';
}

/** gate 连续失败重试账本：自身写入不得计入 scope 违规与重试计数。 */
export function isGateInternalLedgerPath(relPath: string): boolean {
  const f = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  return f.toLowerCase() === '.sdlc/metrics/gate-failures.jsonl';
}

function isUnchangedKitBaselineFile(repoRoot: string, relPath: string, cache: Map<string, Record<string, any> | null>): boolean {
  const f = String(relPath || '').replace(/\\/g, '/');
  let files: Record<string, any> | null;
  const cached = cache.get(repoRoot);
  if (cached !== undefined) {
    files = cached;
  } else {
    files = null;
    try {
      const manifestAbs = path.join(repoRoot, 'docs/00-governance/kit-manifest.json');
      if (fs.existsSync(manifestAbs)) {
        const parsed = JSON.parse(fs.readFileSync(manifestAbs, 'utf8'));
        if (parsed && parsed.files && typeof parsed.files === 'object') files = parsed.files;
      }
    } catch { files = null; }
    cache.set(repoRoot, files);
  }
  if (!files) return false;
  let entry = files[f];
  if (!entry) {
    const lf = f.toLowerCase();
    const key = Object.keys(files).find((k) => k.toLowerCase() === lf);
    if (key) entry = files[key];
  }
  if (!entry || !entry.kitSha256) return false;
  try {
    const abs = path.join(repoRoot, f);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return false;
    const sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    return String(entry.kitSha256).toLowerCase() === sha;
  } catch { return false; }
}

const KIT_BASELINE_CACHE = new Map<string, Record<string, any> | null>();

// 治理种子（install-kit init / governance-seeds 模板）未改动时可豁免默认 scope 噪声；
// 一旦填写/修改（如补真实公钥、改 strict）即不再豁免，必须先由人类提交基线。
const GOVERNANCE_SEED_TEMPLATES: Record<string, string> = {
  '.sdlc/actors.yaml': 'actors.yaml.template',
  '.sdlc/constitution.yaml': 'constitution.yaml.template',
  '.sdlc/runners.yaml': 'runners.yaml.template',
  '.sdlc/config.yaml': 'config.yaml.template',
};

const INIT_DEFAULT_CONFIG_TEXT = [
  '# 由 install-kit.ps1 init 生成：新项目默认严格研发模式（strict: true）。',
  '# legacy 逃生口：仅当 R10 书面确认并填写 strict_reason 时才可改为 strict: false（缺 reason 时仍按 strict 处理）。',
  'strict: true',
  'audit_anchor: external',
  'review:',
  '  mode: auto_if_verified',
  '  max_rounds: 3',
  '  human_final_approval: required',
  'high_risk:',
  '  human_independent_verification: true',
  '  second_review_or_dual_sign: false',
].join('\n');

function normalizeSeedText(text: string): string {
  return String(text || '').replace(/\r\n/g, '\n').trim();
}

export function isUnchangedGovernanceSeed(repoRoot: string, relPath: string): boolean {
  const f = String(relPath || '').replace(/\\/g, '/');
  const fl = f.toLowerCase();
  const seedKey = Object.keys(GOVERNANCE_SEED_TEMPLATES).find((k) => k.toLowerCase() === fl);
  const tplName = seedKey ? GOVERNANCE_SEED_TEMPLATES[seedKey] : '';
  if (!tplName) return false;
  const abs = path.join(repoRoot, f);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return false;
  let actual: string;
  try { actual = normalizeSeedText(fs.readFileSync(abs, 'utf8')); } catch { return false; }
  const candidates: string[] = [normalizeSeedText(INIT_DEFAULT_CONFIG_TEXT)];
  const tplCandidates = [
    path.join(repoRoot, 'docs', '00-governance', 'governance-seeds', tplName),
    path.join(repoRoot, 'docs', '00-governance', 'governance-seeds', tplName.replace(/\.template$/, '')),
  ];
  for (const p of tplCandidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) candidates.push(normalizeSeedText(fs.readFileSync(p, 'utf8')));
    } catch { /* ignore unreadable template */ }
  }
  return candidates.some(c => c.length > 0 && c === actual);
}

type GitRefCache = Map<string, string | null>;

function gitRefFileText(repoRoot: string, ref: string, rel: string, cache: GitRefCache): string | null {
  const key = `${ref}\u0000${rel}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  let text: string | null = null;
  try {
    const out = execFileSync('git', ['show', `${ref}:${rel}`], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 });
    text = out;
  } catch { text = null; }
  cache.set(key, text);
  return text;
}

function isAppendOnlyText(first: string, second: string): boolean {
  const a = first.replace(/\r\n/g, '\n').split('\n').filter(l => l.trim());
  const b = second.replace(/\r\n/g, '\n').split('\n').filter(l => l.trim());
  if (a.length === 0) return true;
  if (b.length < a.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isLeaseFileConsistentWithAudit(repoRoot: string, rel: string): { ok: boolean; reason?: string } {
  const m = /^\.sdlc\/runs\/([^/]+)\.yaml$/i.exec(rel);
  if (!m) return { ok: false, reason: '非租约文件写入 .sdlc/runs（受保护工具产物目录）' };
  const runId = m[1];
  const lease = readSimpleYaml(path.join(repoRoot, rel));
  if (!lease) return { ok: false, reason: `租约文件 ${rel} 无法解析` };
  if (String(lease.run_id || '') !== runId) return { ok: false, reason: `租约 run_id=${lease.run_id || '(空)'} 与文件名不一致` };
  const ev = findLeaseIssuanceAudit(repoRoot, runId);
  if (!ev) return { ok: false, reason: `租约 ${runId} 缺少对应的审计签发/状态迁移事件（来源不明或审计被删改）` };
  if (String(ev.lease_fingerprint || '') !== leaseFingerprint(lease)) {
    return { ok: false, reason: `租约 ${runId} 指纹与最新审计事件不一致（租约被篡改/状态被回改）` };
  }
  return { ok: true };
}

interface ToolArtifactVerdict { exempt: boolean; reason?: string }

function verifyToolArtifactChange(
  repoRoot: string,
  rel: string,
  opts: { newFile: boolean; ref?: string; auditCache: { value?: any }; gitRefCache: GitRefCache },
): ToolArtifactVerdict {
  const f = rel.replace(/\\/g, '/');
  const fl = f.toLowerCase();
  if (isGateInternalLedgerPath(f)) return { exempt: true };
  const getAudit = () => {
    if (!opts.auditCache.value) opts.auditCache.value = verifyAuditLog(repoRoot);
    return opts.auditCache.value;
  };
  // 例外目录不再按 newFile 无条件豁免：新增/修改都必须通过记录字段 + 登记 R10 公钥签名 + 补偿任务校验。
  if (fl.startsWith('.sdlc/exceptions/')) {
    if (!/^\.sdlc\/exceptions\/[^/]+\.json$/i.test(f)) {
      return { exempt: false, reason: '例外目录仅允许经签名的例外记录 JSON（.sdlc/exceptions/EX-*.json）' };
    }
    const abs = path.join(repoRoot, f);
    if (!fs.existsSync(abs)) return { exempt: false, reason: '例外记录文件不存在或无法校验' };
    const vr = validateExceptionRecord(repoRoot, abs);
    if (!vr.ok) return { exempt: false, reason: `例外记录校验失败（${vr.rule_id || 'EXCEPTION-INVALID'}）：${vr.message}` };
    return { exempt: true };
  }
  if (fl === '.sdlc/approval-audit.jsonl') {
    if (opts.newFile) return { exempt: true };
    const abs = path.join(repoRoot, f);
    if (!fs.existsSync(abs)) return { exempt: true };
    const baseText = gitRefFileText(repoRoot, opts.ref || 'HEAD', f, opts.gitRefCache);
    if (baseText !== null && !isAppendOnlyText(baseText, fs.readFileSync(abs, 'utf8'))) {
      return { exempt: false, reason: '批准审计日志相对基线非追加式修改（被重写/截断）' };
    }
    return { exempt: true };
  }
  if (fl === '.sdlc/audit/events.jsonl') {
    const audit = getAudit();
    if (!audit.ok) return { exempt: false, reason: `审计链/锚点校验失败：${audit.message}` };
    if (!opts.newFile) {
      const abs = path.join(repoRoot, f);
      const baseText = gitRefFileText(repoRoot, opts.ref || 'HEAD', f, opts.gitRefCache);
      if (baseText !== null && fs.existsSync(abs) && !isAppendOnlyText(baseText, fs.readFileSync(abs, 'utf8'))) {
        return { exempt: false, reason: '审计日志相对基线非追加式修改（历史事件被重写/截断）' };
      }
    }
    return { exempt: true };
  }
  if (fl.startsWith('.sdlc/audit/')) {
    const audit = getAudit();
    if (!audit.ok) return { exempt: false, reason: `审计链/锚点校验失败：${audit.message}` };
    if (!opts.newFile) return { exempt: false, reason: '已跟踪审计产物被修改（工作区与基线不一致）' };
    return { exempt: true };
  }
  if (fl.startsWith('.sdlc/runs/')) {
    const audit = getAudit();
    if (!audit.ok) return { exempt: false, reason: `审计链/锚点校验失败：${audit.message}` };
    const leaseRes = isLeaseFileConsistentWithAudit(repoRoot, f);
    if (!leaseRes.ok) return { exempt: false, reason: leaseRes.reason };
    return { exempt: true };
  }
  // MCP 缓存：新缓存文件（相对 git status/基线为新增）默认豁免 scope，但不得进入 TASK write_scope；
  // 已跟踪缓存被修改仍按篡改处理（缓存目录不应纳入版本控制，也不作为事实来源）。
  if (fl.startsWith('.sdlc/cache/mcp/')) {
    if (opts.newFile) return { exempt: true };
    const baseText = gitRefFileText(repoRoot, opts.ref || 'HEAD', f, opts.gitRefCache);
    if (baseText === null) return { exempt: true };
    return { exempt: false, reason: '已跟踪 MCP 缓存文件被修改（缓存目录应加入 .gitignore，不得作为事实来源提交）' };
  }
  // 账本类 *.jsonl 产物（metrics/rework-events.jsonl 等）：统一采用 append-only 判定，避免 gate 正常追加误报
  if (/\.jsonl$/i.test(f)) {
    if (opts.newFile) return { exempt: true };
    const abs = path.join(repoRoot, f);
    if (!fs.existsSync(abs)) return { exempt: true };
    const baseText = gitRefFileText(repoRoot, opts.ref || 'HEAD', f, opts.gitRefCache);
    if (baseText !== null && !isAppendOnlyText(baseText, fs.readFileSync(abs, 'utf8'))) {
      return { exempt: false, reason: '已跟踪工具产物 jsonl 账本相对基线非追加式修改（历史记录被重写/截断）' };
    }
    return { exempt: true };
  }
  // 其余工具产物目录（reviews/handoffs/evidence/metrics/converge/exceptions/review-packs）
  if (opts.newFile) return { exempt: true };
  return { exempt: false, reason: '已跟踪工具产物被修改（建议将 .sdlc/ 加入 .gitignore；若纳入版本控制，gate 合法写入后需先提交再跑 preflight，否则可能为篡改）' };
}

function protectedPathSamples(): string[] {
  const samples = ['AGENTS.md', '.git/config', '.sdlc/owners.yaml'];
  for (const g of protectedPathGlobs()) {
    samples.push(String(g).replace(/\*\*/g, 'probe').replace(/\*/g, 'probe').replace(/\?/g, 'x'));
  }
  return Array.from(new Set(samples));
}

function scopeGlobOverlapsProtected(declaredGlob: string): string | null {
  let re: RegExp;
  try { re = globToRegex(declaredGlob); } catch { return null; }
  for (const s of protectedPathSamples()) if (re.test(s)) return s;
  return null;
}

export function escapeAttributionIssues(d: Doc, kind: 'cr' | 'bug'): string[] {
  const msgs: string[] = [];
  const fm = d.frontmatter || {};
  const stageKeys = ['root_cause_stage', 'escaped_upstream_doc', 'should_gate_have_caught'];
  for (const k of stageKeys) {
    if (!(k in fm) || fm[k] === null || String(fm[k]).trim() === '') {
      msgs.push(`【逃逸归因必填】frontmatter 缺少必填字段 ${k}（P3 逃逸归因与 48h 规则回流要求）`);
    }
  }
  const concl = kind === 'cr'
    ? String(d.kv['结论'] || d.fields['结论'] || '').trim()
    : String(d.fields['当前状态'] || d.kv['当前状态'] || '').trim();
  const isClosed = kind === 'cr' ? concl === '已完成' : ['已关闭', 'closed', '已解决'].includes(concl);
  if (!isClosed) return msgs; // 未关闭时允许“待归因”，但字段必须存在

  const validStages = ['requirement', 'design', 'contract', 'task_pack', 'implementation', 'test', 'ops'];
  const stage = String(fm.root_cause_stage || '').trim();
  if (!validStages.includes(stage)) {
    msgs.push(`【逃逸归因必填】${kind.toUpperCase()} 关闭前 root_cause_stage 必须为 ${validStages.join('|')}，当前=${stage || '(空)'}`);
  }
  const upstream = String(fm.escaped_upstream_doc || '').trim();
  if (['requirement', 'design', 'contract', 'task_pack'].includes(stage)) {
    if (!upstream || upstream === '—' || upstream === '无' || !/(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK)-[A-Za-z0-9-]+/.test(upstream)) {
      msgs.push(`【逃逸归因必填】上游阶段根因（${stage}）关闭前 escaped_upstream_doc 必须填写根因所在的上游文档编号，当前=${upstream || '(空)'}`);
    }
  }
  const caught = String(fm.should_gate_have_caught || '').trim();
  if (!['yes', 'semantic', 'novel'].includes(caught)) {
    msgs.push(`【逃逸归因必填】关闭前 should_gate_have_caught 必须为 yes|semantic|novel，当前=${caught || '(空)'}`);
  }
  if (caught === 'yes' || caught === 'semantic') {
    const imp = String(fm.gate_improvement_ref || fm['门禁改进项'] || '').trim();
    if (!imp || imp === '—' || imp === '无') {
      msgs.push(`【48h 规则回流】should_gate_have_caught=${caught} 的${kind.toUpperCase()}关闭前必须在 gate_improvement_ref 关联门禁改进项（yes→新增规则+变异用例编号/PR；semantic→新增 Rubric+Golden Eval 案例 PR），当前=${imp || '(空)'}`);
    }
  }
  return msgs;
}

export function computeCrImpact(ctx: RepoContext, crDoc: Doc): { direct: string[]; indirect: Array<{ code: string; via: string; depth: number; relPath: string }> } {
  const targetsRaw = Array.isArray(crDoc.fields['目标文档']) ? crDoc.fields['目标文档'].join(' ') : String(crDoc.fields['目标文档'] || '');
  const direct = Array.from(new Set((targetsRaw.match(/(PRD|MOD|FEAT|TD|API|DB|UIUX|ADR|TASK)-[A-Za-z0-9-]+/g) || [])));
  const docId = (d: Doc): string => String(d.code || '').trim();
  const refsOf = (d: Doc): string[] => {
    const text = `${d.body || ''}\n${Object.values(d.fields || {}).map(v => Array.isArray(v) ? v.join(' ') : String(v || '')).join('\n')}\n${(d.tables || []).flatMap(t => (t.rows || []).map(r => (r.cells || []).join(' '))).join('\n')}`;
    return (text.match(/(PRD|MOD|FEAT|TD|API|DB|UIUX|ADR|TASK)-[A-Za-z0-9-]+/g) || []);
  };
  const reverse = new Map<string, Doc[]>();
  for (const d of ctx.docs) {
    if (d.type === 'CR' || !docId(d)) continue;
    for (const id of new Set(refsOf(d))) {
      if (id === docId(d)) continue;
      if (!reverse.has(id)) reverse.set(id, []);
      reverse.get(id)!.push(d);
    }
  }
  const directDocs: Doc[] = [];
  for (const id of direct) {
    const list = ctx.docsByCode.get(id) || [];
    for (const d of list) if (d.type !== 'CR' && docId(d) && !directDocs.some(x => x.relPath === d.relPath)) directDocs.push(d);
  }
  const seen = new Set<string>([crDoc.relPath, ...directDocs.map(d => d.relPath)]);
  const indirect: Array<{ code: string; via: string; depth: number; relPath: string }> = [];
  let frontier: Array<{ code: string; doc: Doc; depth: number }> = directDocs.map(d => ({ code: docId(d), doc: d, depth: 0 }));
  // Direct target codes that resolve only by code (e.g. referenced but not present in docs) still seed BFS.
  for (const id of direct) if (!frontier.some(f => f.code === id)) frontier.push({ code: id, doc: null as any, depth: 0 });
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const cur of frontier) {
      const dependents = reverse.get(cur.code) || [];
      for (const dep of dependents) {
        if (dep.type === 'CR' || seen.has(dep.relPath) || !docId(dep)) continue;
        seen.add(dep.relPath);
        indirect.push({ code: docId(dep), via: cur.code, depth: cur.depth + 1, relPath: dep.relPath });
        next.push({ code: docId(dep), doc: dep, depth: cur.depth + 1 });
      }
    }
    frontier = next;
  }
  return { direct, indirect };
}

export function runCrGateRules(ctx: RepoContext, opts: { taskCode?: string; onlyUnsettled?: boolean; blockUnsettled?: boolean } = {}): Finding[] {
  const out: Finding[] = [];
  const crDocs = ctx.docs.filter(d => d.type === 'CR');

  // Determine scope codes from task if provided
  let scopedTargetCodes: Set<string> | null = null;
  if (opts.taskCode) {
    const taskDoc = (ctx.docsByCode.get(opts.taskCode) || []).find(d => d.type === 'TASK');
    if (taskDoc) {
      scopedTargetCodes = new Set<string>([opts.taskCode]);
      for (const fld of ['所属特性', '所属模块', '所属总纲']) {
        const v = String(taskDoc.fields[fld] || '');
        for (const m of v.matchAll(/(FEAT|MOD|PRD)-[A-Za-z0-9-]+/g)) scopedTargetCodes.add(m[0]);
      }
      for (const r of taskDoc.tables.flatMap(t => t.rows)) {
        const joined = r.cells.join(' ');
        for (const m of joined.matchAll(/(PRD|MOD|FEAT|TD|API|DB)-[A-Za-z0-9-]+/g)) scopedTargetCodes.add(m[0]);
      }
    }
  }

  for (const d of crDocs) {
    const crSpec = STATUS.cr;
    const conclRaw = String(d.kv['结论'] || d.fields['结论'] || d.frontmatter['结论'] || '').trim();
    const confirmRaw = String(d.kv['提出方确认'] || d.fields['提出方确认'] || d.frontmatter['提出方确认'] || '').trim();

    if (!(crSpec.conclusionEnum as string[]).includes(conclRaw)) {
      out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR 结论必须为受控状态机枚举（${crSpec.conclusionEnum.join('/')}），实际=${conclRaw || '(空)'}（禁止保留模板斜杠选项“接受 / 部分接受 / 不接受”）`));
    }
    if (!(crSpec.confirmEnum as string[]).includes(confirmRaw)) {
      out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('提出方确认'), `CR 提出方确认必须为（${crSpec.confirmEnum.join('/')}），实际=${confirmRaw || '(空)'}`));
    }

    // 逃逸归因三字段（48h 规则回流 SLA）：字段必须存在；关闭态必须填写真实枚举并关联门禁改进项
    const ea = escapeAttributionIssues(d, 'cr');
    for (const msg of ea) out.push(finding('EXEC-CR-GATE', d, 1, msg));

    // Unsettled test per status-machines.json contract
    const inUnsettled = (crSpec.unsettledConclusions as string[]).includes(conclRaw);
    const extraUnsettled = (crSpec.unsettledExtraWhenConfirmPending as string[]).includes(conclRaw) && confirmRaw !== '已确认';
    const unsettled = inUnsettled || extraUnsettled;

    if (unsettled && opts.blockUnsettled !== false) {
      const impact = computeCrImpact(ctx, d);
      const affectedCodes = new Set<string>([...impact.direct, ...impact.indirect.map(i => i.code)]);
      // Determine whether this CR is in scope (direct target or transitive reference dependents)
      let inScope = true;
      let scopeBasis = '全局（未指定任务包）';
      if (scopedTargetCodes) {
        const hitDirect = impact.direct.filter(id => scopedTargetCodes!.has(id));
        const hitIndirect = impact.indirect.filter(i => scopedTargetCodes!.has(i.code));
        const targetIds = impact.direct;
        if (targetIds.length === 0) { inScope = true; scopeBasis = 'CR 未声明目标文档，按全局阻断'; }
        else if (hitDirect.length) { inScope = true; scopeBasis = `直接目标 ${hitDirect.join('、')}`; }
        else if (hitIndirect.length) { inScope = true; scopeBasis = `间接引用传播 ${hitIndirect.map(i => `${i.code}←${i.via}`).join('、')}`; }
        else { inScope = false; scopeBasis = '无关任务包'; }
      }
      if (inScope) {
        const affectedDesc = impact.indirect.length
          ? `；受影响文档=${Array.from(affectedCodes).map(c => impact.direct.includes(c) ? c : c + '(间接)').join('、')}`
          : (impact.direct.length ? `；受影响文档=${impact.direct.join('、')}` : '');
        out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR ${d.code || d.relPath} 尚未结清（结论=${conclRaw}，提出方确认=${confirmRaw}）：禁止在受影响的未决变更上放行任务执行/合并（阻断依据：${scopeBasis}${affectedDesc}）。处置完成后须将结论置为“已完成/已拒绝”并由提出方确认“已确认”`));
      }
    }

    // Closure evidence: a closed CR must contain verifiable landing evidence (or rejection rationale), not just a status flip.
    if ((conclRaw === '已完成' || conclRaw === '已拒绝') && confirmRaw === '已确认') {
      const dispositionSec = (d as any).sections?.find((s: any) => /处置/.test(s.title || s.heading || ''));
      const evidenceText = `${String(d.fields['结清证据'] || '')}\n${String(d.fields['验证结果'] || '')}\n${dispositionSec?.body || dispositionSec?.content || ''}\n${d.body || ''}`;
      if (conclRaw === '已完成') {
        if (!/(commit\s*[:：]?\s*[0-9a-f]{7,40}|(PR|MR)\s*[#!]?\d+|https?:\/\/\S+|\bJUnit\b|测试报告\s*[:：]?\s*TR-|证据\s*[:：])/i.test(evidenceText)) {
          out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR ${d.code || d.relPath} 标记“已完成”但 §4 处置/结清证据缺少可核对落地证据（commit/MR/流水线/JUnit/TR 证据链）；禁止仅改状态结清`));
        }
        // Transitive impact closure: each affected document must link back to this CR, or the CR evidence must name it with explicit verification evidence.
        const impact = computeCrImpact(ctx, d);
        const affected = [
          ...impact.direct.map(code => ({ code, relPath: (ctx.docsByCode.get(code) || []).find(x => x.type !== 'CR')?.relPath || '' })),
          ...impact.indirect.map(i => ({ code: i.code, relPath: i.relPath })),
        ].filter(x => x.relPath && x.code !== d.code);
        for (const a of affected) {
          const targetDoc = ctx.docs.find(x => x.relPath === a.relPath);
          if (!targetDoc) continue;
          const linkedInDoc = new RegExp(String(d.code || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(`${targetDoc.body || ''}\n${targetDoc.frontmatter ? JSON.stringify(targetDoc.frontmatter) : ''}`);
          const citedInEvidence = evidenceText.includes(a.code) && /(已核对|已更新|commit|证据|JUnit|验证)/i.test(evidenceText);
          if (!linkedInDoc && !citedInEvidence) {
            out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR ${d.code || d.relPath} 关闭时受影响文档 ${a.code}（${a.relPath}）未建立 CR 关联（正文/frontmatter 未引用 ${d.code}），CR 结清证据也未写明已核对 ${a.code} 的落地证据；禁止遗漏传播影响`));
          }
        }
      } else if (!/(理由|原因|不接受|重复|无法复现|范围外)/.test(evidenceText)) {
        out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR ${d.code || d.relPath} 标记“已拒绝”但缺少可核对拒绝理由`));
      }
    }
  }

  return out;
}

export function runBranchGateRules(ctx: RepoContext, opts: { branch?: string; taskCode?: string; explicitPaths?: string[]; checkBranchName?: boolean } = {}): Finding[] {
  const out: Finding[] = [];
  const push = (d: Doc | string, line: number, msg: string) => out.push(finding('EXEC-BRANCH-GATE', d, line, msg));
  const branchRe = new RegExp(STATUS.branchPattern);

  const explicitBranchCheck = Boolean(opts.checkBranchName || opts.branch || opts.taskCode);
  if (explicitBranchCheck) {
  let branch = opts.branch || process.env.GITHUB_HEAD_REF || process.env.CI_COMMIT_REF_NAME || '';
  if (!branch) {
    try {
      branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ctx.repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { branch = ''; }
  }

  const branchRe = new RegExp(STATUS.branchPattern);
  const protectedBranches = ['main', 'master', 'develop', 'development', 'staging', 'production', 'prod'];
  if (branch && protectedBranches.includes(branch.toLowerCase())) {
    push('AGENTS.md', 1, `禁止直接在受保护主干分支（${branch}）上执行开发任务；必须切到 ${STATUS.branchExample} 格式分支`);
  }

  if (branch && !protectedBranches.includes(branch.toLowerCase())) {
    const m = branchRe.exec(branch);
    if (!m) {
      push('AGENTS.md', 1, `分支名不符合 ${STATUS.branchPattern}（示例 ${STATUS.branchExample}）：实际=${branch}`);
    } else {
      const taskId = m[2];
      const segDomain = branch.split('/')[1].toLowerCase();
      const taskDomain = taskId.split('-')[1].toLowerCase();
      if (segDomain !== taskDomain) {
        push('AGENTS.md', 1, `分支域目录【${segDomain}】与 TASK 编号域【${taskDomain}】不一致：${branch}`);
      }
      const tasks = ctx.docsByCode.get(taskId) || [];
      if (tasks.length === 0) {
        push('AGENTS.md', 1, `分支绑定的任务包 ${taskId} 在 docs/tasks 中不存在`);
      }
    }
  }
  }

  // DELIVERY 分支字段 + TASK/DELIVERY body branch literals check (always active in branch/exec check)
  const docsToCheck = ctx.explicitPathsGiven ? ctx.targetDocs : ctx.docs;
  for (const d of docsToCheck) {
    if (d.type === 'DELIVERY') {
      const b = String(d.fields['分支'] || '').trim();
      if (b) {
        const m = branchRe.exec(b);
        if (!m) {
          push(d, d.lineOfKey('分支'), `DELIVERY 分支字段不符合规范格式（期望 ${STATUS.branchPattern}）：实际=${b}`);
        } else {
          const taskRef = String(d.fields['任务包'] || '');
          if (taskRef && !taskRef.includes(m[2])) {
            push(d, d.lineOfKey('分支'), `DELIVERY 分支中的任务编号 ${m[2]} 与“任务包”字段 ${taskRef} 不一致`);
          }
        }
      }
    }
    if (d.type === 'TASK' || d.type === 'DELIVERY') {
      const sources: Array<{ text: string; line: number }> = proseTextNodes(d).map((p: any) => ({ text: p.text, line: p.line }));
      for (const tb of d.tables) {
        if (/变更记录/.test(tb.section)) continue;
        tb.rows.forEach((r, ri) => sources.push({ text: r.cells.join(' | '), line: tb.startLine + 2 + ri }));
      }
      for (const p of sources) {
        const m = p.text.match(/feature\/TASK-[A-Za-z0-9-]+/g);
        if (m) {
          push(d, p.line, `文档仍包含已废弃的分支前缀 feature/TASK-...（2.0 统一为 feat/<域>/TASK-... 或 fix/<域>/TASK-...）：${m[0]}`);
        }
      }
    }
  }

  return out;
}

export function runScopeGateRules(ctx: RepoContext, opts: { taskCode?: string; changedFiles?: string[]; base?: string } = {}): Finding[] {
  const out: Finding[] = [];
  const push = (d: Doc | string, line: number, msg: string) => out.push(finding('EXEC-SCOPE-GATE', d, line, msg));

  let taskDoc: Doc | undefined;
  if (opts.taskCode) {
    const tcArg: string = opts.taskCode || ''; const cands = ctx.docsByCode.get(tcArg) || [];
    taskDoc = cands.find(d => d.type === 'TASK');
    if (!taskDoc) {
      // Search by relPath substring or file path
      taskDoc = ctx.docs.find(d => d.type === 'TASK' && (d.relPath === opts.taskCode || path.resolve(ctx.repoRoot, d.relPath) === path.resolve(ctx.repoRoot, tcArg)));
    }
  } else {
    // Fail-closed: never guess the first TASK in the repo (multi-task repos would silently check the wrong write scope).
    push(ctx.docs.find(d => d.type === 'TASK') || 'docs/tasks', 1, 'EXEC-SCOPE-GATE 必须通过 --task 显式指定任务包编号或路径（存在多个任务包时禁止默认取第一个 TASK）');
    return out;
  }
  if (!taskDoc) {
    const anchor = ctx.docs[0] || 'docs/tasks';
    push(anchor, 1, `EXEC-SCOPE-GATE 无法定位任务包（taskCode=${opts.taskCode || '(未传)'} 在仓库中不存在）`);
    return out;
  }

  // Gather scopes from frontmatter write_scope + §5 write-scope table
  const fmScopes: string[] = Array.isArray(taskDoc.frontmatter.write_scope)
    ? taskDoc.frontmatter.write_scope.map(String).map(s => s.trim()).filter(Boolean)
    : [];
  const tableScopes: string[] = [];
  for (const t of taskDoc.tables) {
    if (t.anchor === 'write-scope' || colIndex(t.headers, '允许写入路径（glob）') >= 0 || colIndex(t.headers, '允许写入路径') >= 0) {
      const gi = colIndex(t.headers, '允许写入路径');
      if (gi >= 0) {
        for (const r of nonAllDashRows(t)) {
          const g = (r.cells[gi] || '').trim().replace(/`/g, '');
          if (g && g !== '—') tableScopes.push(g);
        }
      }
    }
  }

  const normalizeGlobSet = (arr: string[]) => Array.from(new Set(arr.map(g => g.replace(/\\/g, '/').replace(/^\.\//, '').trim()))).sort();
  const fmN = normalizeGlobSet(fmScopes);
  const tbN = normalizeGlobSet(tableScopes);
  const globSetKey = (arr: string[]) => JSON.stringify(arr.map((g) => g.toLowerCase()).sort());

  if (fmN.length === 0 || tbN.length === 0) {
    push(taskDoc, 1, '任务包必须同时提供非空 frontmatter write_scope 数组与 §5 允许写入范围表（禁止无写权限边界执行）');
  } else if (globSetKey(fmN) !== globSetKey(tbN)) {
    push(taskDoc, 1, `frontmatter write_scope（${fmN.join(', ')}）与 §5 写权限表（${tbN.join(', ')}）不一致（需由生成器/起草者保持同步）`);
  }

  const allowedGlobs = fmN.length > 0 ? fmN : tbN;
  const docScopesRaw = taskDoc.frontmatter.doc_scope;
  const docScopes: string[] = Array.isArray(docScopesRaw) ? docScopesRaw.map((x: any) => String(x).trim().replace(/^\.\//, '')).filter(Boolean) : [];
  // 声明层面即拒绝把受保护治理/审计/工具产物路径纳入 TASK 写域（默认变更集为空时也生效）。
  for (const g of [...allowedGlobs, ...docScopes]) {
    const overlap = scopeGlobOverlapsProtected(g);
    if (overlap) {
      push(taskDoc, 1, `TASK 声明的写入范围【${g}】覆盖受保护治理/工具产物路径（示例 ${overlap}），禁止将 .sdlc/**、contracts/**、治理脚本/模板/规范纳入 write_scope 或 doc_scope`);
    }
  }
  const allowedCommandsRaw = taskDoc.frontmatter.allowed_commands;
  const deniedActionsRaw = taskDoc.frontmatter.denied_actions;
  const envRaw = taskDoc.frontmatter.environment;
  const strictShape = fs.existsSync(path.join(ctx.repoRoot, '.sdlc', 'actors.yaml'));
  if (strictShape) {
    if (docScopes.length === 0) push(taskDoc, 1, 'TASK 缺少非空 frontmatter doc_scope（允许写入的文档 glob，例如 docs/tasks/**）；文档写入同样受约束');
    for (const g of docScopes) {
      if (!/^docs\//i.test(g)) push(taskDoc, 1, `doc_scope 仅允许指向 docs/ 下的文档路径，非法 glob：${g}`);
    }
    if (!Array.isArray(allowedCommandsRaw) || allowedCommandsRaw.length === 0) push(taskDoc, 1, 'TASK 缺少非空 allowed_commands（允许执行命令白名单/前缀，例如 npm test、node --test）');
    if (!Array.isArray(deniedActionsRaw) || deniedActionsRaw.length === 0) push(taskDoc, 1, 'TASK 缺少非空 denied_actions（禁止动作清单，例如 production-deploy、credential-access）');
    if (typeof envRaw !== 'string' || !envRaw.trim()) push(taskDoc, 1, 'TASK 缺少 environment（执行环境声明，例如 local-dev-container）；禁止在未声明的生产环境执行任务');
    if (!(Array.isArray(deniedActionsRaw) ? deniedActionsRaw : []).map((x: unknown) => String(x)).some(x => /deploy|production|prod/i.test(x))) {
      push(taskDoc, 1, 'denied_actions 必须显式禁止生产部署/发布动作（至少包含 production-deploy 或 deploy）');
    }
  }

  // Gather changed files. CLI passes absolute paths; normalize every path relative to repoRoot before glob matching.
  // 完整变更集来源（fail-closed，互不遮蔽）：
  //  1) 显式 --files 列表；
  //  2) 显式 --base 的 git diff（含 rename/copy 源与目标两侧路径，--name-status -z --find-renames）；
  //  3) 始终合并当前工作区 git status（--porcelain=v1 -z --untracked-files=all，含 rename/copy 源与目标、全部未跟踪文件）。
  const changedSet = new Set<string>();
  const tamperReasons = new Map<string, string>();
  const auditCache: { value?: any } = {};
  const gitRefCache: GitRefCache = new Map();
  const relPosix = (abs: string): string => {
    const relRaw = path.relative(ctx.repoRoot, abs);
    return path.sep === '\\' ? relRaw.replace(/\\/g, '/') : relRaw;
  };
  const addChanged = (raw: string) => {
    // 显式路径保留原始字节（含首尾空白），禁止 trim 把越界路径归一为写域内路径。
    const rawStr = String(raw ?? '');
    if (rawStr === '') return;
    const abs = path.isAbsolute(rawStr) ? path.resolve(rawStr) : path.resolve(ctx.repoRoot, rawStr);
    const rel = relPosix(abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      push(taskDoc!, 1, `改动文件【${rawStr}】不在项目仓库内（拒绝越界路径匹配）`);
      return;
    }
    changedSet.add(rel);
  };
  const recordDiscoveredPath = (rawPath: string, opts: { source: 'status' | 'base'; statusCode?: string; baseRef?: string; isNewFile: boolean; untracked?: boolean }) => {
    // Git -z 输出真实路径（不做 C-style 引号转义，也保留首尾空格/控制字符）：禁止 trim 或 JSON 去引号，否则造成路径绕过。
    const f0 = String(rawPath ?? '');
    if (!f0) return;
    const abs = path.resolve(ctx.repoRoot, f0);
    const rel = relPosix(abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      push(taskDoc!, 1, `改动文件【${rawPath}】不在项目仓库内（拒绝越界路径匹配）`);
      return;
    }
    const f = rel;
    if (opts.source === 'status') {
      // 未跟踪的治理种子仅在内容仍等于安装模板/init 默认值（即未被任务改写）时豁免；
      // 已填写真实身份/公钥或修改 strict 的治理配置必须由人类提交基线。
      if (opts.untracked && isUnchangedGovernanceSeed(ctx.repoRoot, f)) return;
      if (isToolArtifactPath(f)) {
        // 工具产物不再按路径无条件豁免：仅「与审计签发记录/基线一致」的产物豁免，篡改/伪造仍进入受保护校验。
        const verdict = verifyToolArtifactChange(ctx.repoRoot, f, { newFile: opts.isNewFile, auditCache, gitRefCache });
        if (verdict.exempt) return;
        tamperReasons.set(f, verdict.reason || '与审计/签发记录或基线不一致');
        changedSet.add(f);
        return;
      }
      if (isGateInternalLedgerPath(f)) return;
      if (opts.untracked && isUnchangedKitBaselineFile(ctx.repoRoot, f, KIT_BASELINE_CACHE)) return;
      changedSet.add(f);
      return;
    }
    // --base 基线 diff 路径：工具产物同样需通过审计/基线一致性校验
    if (isToolArtifactPath(f)) {
      const verdict = verifyToolArtifactChange(ctx.repoRoot, f, { newFile: opts.isNewFile, ref: opts.baseRef, auditCache, gitRefCache });
      if (verdict.exempt) return;
      tamperReasons.set(f, verdict.reason || '与审计/签发记录或基线不一致');
      changedSet.add(f);
      return;
    }
    if (isGateInternalLedgerPath(f)) return;
    changedSet.add(f);
  };
  for (const f of opts.changedFiles || []) addChanged(f);

  if (opts.base !== undefined) {
    const resolvedBase = resolveCommitRef(ctx.repoRoot, opts.base);
    if (!resolvedBase.ok) {
      // 绝不将未经解析的 base 传给 git diff：拒绝选项注入/非法 ref，fail-closed。
      push(taskDoc, 1, `EXEC-SCOPE-GATE --base 校验失败（fail-closed）：${resolvedBase.message}`);
    } else {
      const baseSha = resolvedBase.sha;
      try {
        const outTxt = execFileSync('git', ['diff', '--name-status', '-z', '--find-renames', baseSha], { cwd: ctx.repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
        const tokens = String(outTxt || '').split('\0');
        for (let i = 0; i < tokens.length;) {
          const statusTok = tokens[i++];
          if (!statusTok) continue;
          const code = statusTok[0];
          const p1 = tokens[i++] || '';
          if (code === 'R' || code === 'C') {
            // --name-status -z 顺序：状态 \0 旧路径 \0 新路径 \0（rename/copy 源与目标两侧都必须进入变更集）
            // 旧路径是已跟踪文件（newFile=false）；新路径为新增文件（newFile=true，供工具产物校验正确豁免合法新产物）。
            const p2 = tokens[i++] || '';
            if (p1) recordDiscoveredPath(p1, { source: 'base', baseRef: baseSha, statusCode: statusTok, isNewFile: false });
            if (p2) recordDiscoveredPath(p2, { source: 'base', baseRef: baseSha, statusCode: statusTok, isNewFile: true });
          } else if (p1) {
            // A=新增（newFile=true）；M/D 等已跟踪修改/删除保持 false，避免豁免被篡改的已跟踪工具产物。
            recordDiscoveredPath(p1, { source: 'base', baseRef: baseSha, statusCode: statusTok, isNewFile: code === 'A' });
          }
        }
      } catch (e: any) {
        push(taskDoc, 1, `git diff --name-status -z --find-renames 执行失败（base=${baseSha}）：${e.message}`);
      }
    }
  }

  // 始终合并当前工作区 git status（含未跟踪与 rename/copy 两侧），--files/--base 均不得遮蔽工作区其他改动。
  try {
    const outTxt = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: ctx.repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
    const tokens = String(outTxt || '').split('\0');
    for (let i = 0; i < tokens.length;) {
      const entry = tokens[i++];
      if (!entry) continue;
      const statusCode = entry.slice(0, 2);
      const rawPath = entry.slice(3);
      if (!rawPath) continue;
      const isRenameCopy = statusCode.includes('R') || statusCode.includes('C');
      const oldPath = isRenameCopy ? (tokens[i++] || '') : '';
      const isNewFile = statusCode === '??' || statusCode.startsWith('A');
      // --porcelain=v1 -z rename/copy 顺序：XY 新路径 \0 旧路径 \0
      recordDiscoveredPath(rawPath, { source: 'status', statusCode, isNewFile, untracked: statusCode === '??' });
      if (oldPath) recordDiscoveredPath(oldPath, { source: 'status', statusCode, isNewFile: false, untracked: false });
    }
  } catch (e: any) {
    // 非 git / 丢失 .git / git 不可用：即使显式传入 --files/--base 也无法确认工作区完整改动范围，一律 fail-closed。
    push(taskDoc, 1, '无法读取 git status 工作区改动；fail-closed 拒绝在无法确认改动范围时放行 preflight（即使提供 --files/--base 也不得豁免；请修复 Git 元数据）');
  }



  // Upstream effective referenced paths from TASK §2 定位 column
  const upstreamPaths = new Set<string>();
  for (const t of taskDoc.tables) {
    if (t.anchor === 'task-refs' || colIndex(t.headers, '定位') >= 0) {
      const li = colIndex(t.headers, '定位');
      if (li < 0) continue;
      for (const r of t.rows) {
        const loc = (r.cells[li] || '').trim().replace(/`/g, '').split(/[（(]/)[0].trim();
        const locNorm = loc.replace(/\\/g, '/');
        if (/^docs\//i.test(locNorm) || /^src\//i.test(locNorm)) upstreamPaths.add(path.normalize(locNorm).replace(/\\/g, '/').toLowerCase());
      }
    }
  }

  for (const f of Array.from(changedSet).sort()) {
    const fl = f.toLowerCase();
    if (isGateInternalLedgerPath(f)) continue;
    if (tamperReasons.has(f)) {
      push(taskDoc, 1, `改动文件【${f}】属于受保护工具产物/审计目录（禁改区）且未通过一致性校验（${tamperReasons.get(f)}），禁止任务写入或篡改`);
      continue;
    }
    if (fl.startsWith('.sdlc/cache/mcp/')) {
      // 未纳入版本控制的新缓存文件豁免；已跟踪缓存被修改则继续按受保护路径拦截。
      let tracked = false;
      try {
        execFileSync('git', ['ls-files', '--error-unmatch', f], { cwd: ctx.repoRoot, stdio: 'ignore' });
        tracked = true;
      } catch { tracked = false; }
      if (!tracked) continue;
    }
    if (fl.startsWith('.sdlc/exceptions/')) {
      const abs = path.join(ctx.repoRoot, f);
      const vr = fs.existsSync(abs)
        ? validateExceptionRecord(ctx.repoRoot, abs)
        : { ok: false, rule_id: 'EXCEPTION-INVALID', message: '例外记录文件不存在' };
      if (vr.ok) continue;
      push(taskDoc, 1, `改动文件【${f}】属于受保护例外目录且未通过异常记录校验（${vr.rule_id || 'EXCEPTION-INVALID'}：${vr.message}），禁止任务写入或篡改`);
      continue;
    }
    if (isProtectedGovernancePath(f)) {
      push(taskDoc, 1, `改动文件【${f}】属于门禁/身份/治理契约托管禁改区（AGENTS.md、contracts/**、.sdlc 治理与工具产物目录、脚本、模板、规范、kit-manifest 等），任何任务包均不得写入`);
      continue;
    }
    if (isToolArtifactPath(f)) {
      push(taskDoc, 1, `改动文件【${f}】属于受保护工具产物/审计目录（默认变更集仅豁免与审计/签发记录一致的产物），任务包不得写入或篡改`);
      continue;
    }
    if (upstreamPaths.has(path.normalize(f).replace(/\\/g, '/').toLowerCase())) {
      const upDoc = ctx.docs.find(u => u.relPath.toLowerCase() === f.toLowerCase());
      if (upDoc && upDoc.status === 'effective') {
        push(taskDoc, 1, `任务执行期间禁止直接修改已生效上游文档【${f}】（须通过 CR 变更请求审批后由签发器修改）`);
      }
    }
    if (matchAnyGlob(f, allowedGlobs)) continue;
    if (docScopes.length > 0 && matchAnyGlob(f, docScopes)) continue;
    push(taskDoc, 1, `改动文件【${f}】超出任务包声明的允许写入范围（write_scope：${allowedGlobs.join(' , ')}；doc_scope：${docScopes.join(' , ') || '无'}）`);
  }

  return out;
}

/**
 * EXEC-CMD-DENIED: command-level guard derived from TASK.allowed_commands / denied_actions.
 * Fail-closed: strict projects without policy fields have already been rejected by scope gate.
 */
export function checkCommandPolicy(ctx: RepoContext, opts: { taskCode: string; command: string }): Finding[] {
  const out: Finding[] = [];
  const push = (d: Doc | string, line: number, msg: string) => {
    const file = typeof d === 'string' ? d : d.relPath;
    const f = finding('EXEC-CMD-DENIED', file, line, msg);
    f.fix = '仅执行 TASK.allowed_commands 列出的命令；denied_actions 或未声明命令一律阻断，不得绕过门禁直接执行';
    out.push(f);
  };
  const taskDoc = ctx.docs.find(d => d.type === 'TASK' && (d.code === opts.taskCode || d.relPath === opts.taskCode));
  if (!taskDoc) { push('docs/tasks', 1, `EXEC-CMD-DENIED：无法定位任务包 ${opts.taskCode || '(空)'}`); return out; }
  const cmd = String(opts.command || '').trim();
  if (!cmd) { push(taskDoc, 1, 'EXEC-CMD-DENIED：缺少待检查命令（--command）'); return out; }
  const allowed = Array.isArray(taskDoc.frontmatter.allowed_commands) ? taskDoc.frontmatter.allowed_commands.map(String).map(s => s.trim()).filter(Boolean) : [];
  const denied = Array.isArray(taskDoc.frontmatter.denied_actions) ? taskDoc.frontmatter.denied_actions.map(String).map(s => s.trim()).filter(Boolean) : [];
  const env = String(taskDoc.frontmatter.environment || '').trim();
  if (!allowed.length) { push(taskDoc, 1, 'EXEC-CMD-DENIED：TASK.allowed_commands 为空，任何命令均不允许执行'); return out; }
  const normalized = cmd.replace(/\s+/g, ' ');
  // Denied action patterns are logical capability names; map common shell verbs to them.
  const capabilityHints: Array<[RegExp, RegExp]> = [
    [/production-deploy|prod-deploy|deploy/i, /\b(deploy|kubectl\s+apply|helm\s+(upgrade|install)|terraform\s+apply|ssh\s+prod)\b/i],
    [/credential-access|secret/i, /(cat|print|echo).*(\.env|id_rsa|credentials|secret)|security\s+find-(generic|internet)-password/i],
    [/force-push/i, /git\s+push.*(--force|-f\b)/i],
    [/db-destructive|drop|delete-production/i, /\b(drop\s+(database|table)|truncate\s+table|rm\s+-rf\s+\/(?!tmp))/i],
    [/network|external/i, /\b(curl|wget|ssh|scp)\b/i],
    [/protected-path/i, /(docs\/00-governance|\.sdlc\/(actors|config|constitution|runners)\.yaml)/i],
    [/env-prod|production-env/i, /\b(NODE_ENV|SPRING_PROFILES_ACTIVE)=prod(uction)?\b/i],
  ];
  for (const action of denied) {
    const hit = capabilityHints.find(([re]) => re.test(action));
    if (hit && hit[1].test(normalized)) {
      push(taskDoc, 1, `EXEC-CMD-DENIED：命令【${cmd}】命中 denied_actions 禁止动作【${action}】`);
      return out;
    }
  }
  if (/prod(uction)?\b/i.test(env) && !/prod/i.test(env.replace(/no[-_ ]?prod|non[-_ ]?prod/gi, ''))) {
    push(taskDoc, 1, `EXEC-CMD-DENIED：任务 environment=${env} 未声明允许生产命令执行；禁止在 production 环境运行任务`);
    return out;
  }
  const matched = allowed.some(prefix => normalized === prefix || normalized.startsWith(prefix + ' ') || (prefix.endsWith('*') && normalized.startsWith(prefix.slice(0, -1))));
  if (!matched) push(taskDoc, 1, `EXEC-CMD-DENIED：命令【${cmd}】不在 TASK.allowed_commands 白名单内（允许前缀：${allowed.join(' | ')}）`);
  return out;
}

export function runTaskBlockedByRule(ctx: RepoContext, taskDoc: Doc): Finding[] {
  const out: Finding[] = [];
  const raw = taskDoc.frontmatter?.blocked_by;
  const deps = asStringList(raw).map(s => s.trim()).filter(Boolean);
  const runsDir = path.join(ctx.repoRoot, '.sdlc', 'runs');
  const leases = fs.existsSync(runsDir)
    ? fs.readdirSync(runsDir).filter(f => f.endsWith('.yaml')).map(f => readSimpleYaml(path.join(runsDir, f))).filter(Boolean)
    : [];
  for (const dep of deps) {
    if (!matchesIdKind(dep, 'TASK')) {
      out.push(finding('EXEC-TASK-BLOCKED', taskDoc, taskDoc.lineOfKey('blocked_by'), `blocked_by 含非法 TASK 编号：${dep}`));
      continue;
    }
    if (dep === taskDoc.code) {
      out.push(finding('EXEC-TASK-BLOCKED', taskDoc, taskDoc.lineOfKey('blocked_by'), `blocked_by 不得引用自身：${dep}`));
      continue;
    }
    const targetDocs = (ctx.docsByCode.get(dep) || []).filter(d => d.type === 'TASK');
    if (!targetDocs.length) {
      out.push(finding('EXEC-TASK-BLOCKED', taskDoc, taskDoc.lineOfKey('blocked_by'), `blocked_by 引用的前置任务包不存在：${dep}`));
      continue;
    }
    if (!targetDocs.some(d => d.status === 'effective')) {
      out.push(finding('EXEC-TASK-BLOCKED', taskDoc, taskDoc.lineOfKey('blocked_by'), `blocked_by 引用的前置任务包 ${dep} 尚未生效（effective），不得开工`));
      continue;
    }
    const done = leases.some(l => l.status === 'completed' && String(l.role || '').toUpperCase() === 'R6' && String(l.task || '') === dep);
    if (!done) {
      out.push(finding('EXEC-TASK-BLOCKED', taskDoc, taskDoc.lineOfKey('blocked_by'), `blocked_by 引用的前置任务包 ${dep} 尚未完成 R6 实现（缺少 completed Run Lease），不得开工`));
    }
  }
  return out;
}
