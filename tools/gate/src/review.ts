import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import reviewJson from '../../../contracts/review/review.json';
import { META } from './contracts';
import { computeContentHash, sha256Hex, stripHashPrefix } from './normalize';
import { buildRepoContext, Doc, parseDocFromRaw } from './doc-model';
import { finding } from './finding';
import type { Finding } from './types';
import { atomicWriteText } from './docpack';
import { collectDeliveryEvidence, hashCanonicalJson } from './evidence';
import { loadReviewPolicy, policySnapshot, ReviewPolicy } from './review-policy';

export const REVIEW_CONTRACT = reviewJson as any;

const STANDARDS_VERDICTS = ['compliant', 'deviation', 'not-applicable'];

function normalizeForMatch(s: string): string {
  return String(s || '').replace(/\s+/g, '').toLowerCase();
}

function resolveRepoRelPath(repoRoot: string, raw: string): { abs: string; rel: string } | null {
  const rel = toPosix(raw);
  if (!rel || rel.startsWith('/') || /^[a-z]:/i.test(rel)) return null;
  if (rel.split('/').some(seg => seg === '..')) return null;
  const rootAbs = path.resolve(repoRoot);
  const abs = path.resolve(rootAbs, rel);
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) return null;
  return { abs, rel };
}

export interface CriticSessionEvidence {
  author_session: string | null;
  critic_session: string | null;
  isolated: boolean;
}

export interface CriticStandardEvidence {
  standard: string;
  clause: string;
  verdict: string;
  evidence: string;
}

export interface CriticVerificationRun {
  command: string;
  exit_code: number;
  summary: string;
}

export interface CriticManualReview {
  reviewer: string;
  reviewed_at: string;
  verdict: string;
  note?: string;
}

export interface CriticIntegrity {
  findings: Finding[];
  session: CriticSessionEvidence | null;
  standards: CriticStandardEvidence[];
  verification_runs: CriticVerificationRun[];
  manual_review: CriticManualReview | null;
}

/**
 * 证据可信度校验（v4.1 新增）：把“独立 Critic 会话隔离 / 规范条款实际核对 / 抽样复跑 / 人类复核”
 * 从报告里的声明变成可机器校验的字段。任一策略要求不满足即返回阻断 finding，submit 不写记录。
 */
export function validateCriticIntegrity(
  report: any,
  opts: { repoRoot: string; anchor: string; authorSession?: string; docType?: string | null; policy: ReviewPolicy },
): CriticIntegrity {
  const out: CriticIntegrity = { findings: [], session: null, standards: [], verification_runs: [], manual_review: null };
  const policy = opts.policy;
  const anchor = opts.anchor;
  const authorSession = String(opts.authorSession || '').trim();
  const rawSession = isPlainObj(report?.critic_session) ? report.critic_session : null;
  const criticId = rawSession && typeof rawSession.session_id === 'string' ? rawSession.session_id.trim() : '';
  const isolated = rawSession ? rawSession.isolated === true : false;

  if (policy.sessionIsolation === 'enforce') {
    if (!authorSession) {
      out.findings.push(finding('REVIEW-SESSION-MISSING', anchor, 1,
        '缺少作者会话标识：review pack/submit 必须传 --author-session <id>（或设置环境变量 SDLC_AUTHOR_SESSION），否则无法校验 Critic 会话隔离'));
    }
    if (!criticId) {
      out.findings.push(finding('REVIEW-SESSION-MISSING', anchor, 1,
        'Critic 报告缺少 critic_session.session_id：独立 Critic 必须在与作者会话隔离的只读子会话中产出报告并记录会话标识'));
    } else if (!isolated) {
      out.findings.push(finding('REVIEW-SESSION-MISSING', anchor, 1,
        `critic_session.isolated 必须为 true（实际=${String(rawSession?.isolated)}）：Critic 会话必须与作者会话隔离`));
    } else if (authorSession && criticId.toLowerCase() === authorSession.toLowerCase()) {
      out.findings.push(finding('REVIEW-SESSION-NOT-ISOLATED', anchor, 1,
        `Critic 会话与作者会话相同（${criticId}）：审查必须在独立隔离会话中完成，不得由作者会话自审`));
    }
    out.session = { author_session: authorSession || null, critic_session: criticId || null, isolated };
  } else if (rawSession || authorSession) {
    out.session = { author_session: authorSession || null, critic_session: criticId || null, isolated };
  }

  const rawStandards = Array.isArray(report?.standards_checked) ? report.standards_checked : null;
  if (policy.requireStandardsEvidence && (!rawStandards || rawStandards.length === 0)) {
    out.findings.push(finding('REVIEW-STANDARDS-EVIDENCE-INVALID', anchor, 1,
      'standards_checked 缺失或为空：须逐条记录本次实际核对的规范条款（standard=仓库内规范文件路径、clause=该文件内真实存在的条款标题、verdict=compliant|deviation|not-applicable、evidence=可核对依据）'));
  }
  if (rawStandards) {
    const textCache = new Map<string, string | null>();
    rawStandards.forEach((item: any, idx: number) => {
      if (!isPlainObj(item)) {
        if (policy.requireStandardsEvidence) {
          out.findings.push(finding('REVIEW-STANDARDS-EVIDENCE-INVALID', anchor, 1, `standards_checked[${idx}] 必须是对象`));
        }
        return;
      }
      const stdRaw = typeof item.standard === 'string' ? item.standard.trim() : '';
      const clause = typeof item.clause === 'string' ? item.clause.trim() : '';
      const verdict = typeof item.verdict === 'string' ? item.verdict.trim().toLowerCase() : '';
      const evidence = typeof item.evidence === 'string' ? item.evidence.trim() : '';
      const errs: string[] = [];
      if (!stdRaw) errs.push('standard 缺失');
      if (!clause) errs.push('clause 缺失');
      if (!STANDARDS_VERDICTS.includes(verdict)) errs.push(`verdict 非法（${String(item.verdict)}，允许 ${STANDARDS_VERDICTS.join('/')}）`);
      if (!evidence) errs.push('evidence 缺失或为空');
      let rel = stdRaw;
      if (stdRaw) {
        const resolved = resolveRepoRelPath(opts.repoRoot, stdRaw);
        if (!resolved) {
          errs.push(`standard 必须是仓库内相对路径（实际=${stdRaw}）`);
        } else {
          rel = resolved.rel;
          let text = textCache.get(resolved.abs);
          if (text === undefined) {
            try { text = fs.readFileSync(resolved.abs, 'utf8'); } catch { text = null; }
            textCache.set(resolved.abs, text);
          }
          if (text === null) {
            errs.push(`standard 指向的规范文件不存在：${rel}`);
          } else if (clause && !normalizeForMatch(text).includes(normalizeForMatch(clause))) {
            errs.push(`clause 在 ${rel} 中无法命中（须引用该文件内真实存在的条款标题）：${clause}`);
          }
        }
      }
      if (errs.length > 0) {
        if (policy.requireStandardsEvidence) {
          out.findings.push(finding('REVIEW-STANDARDS-EVIDENCE-INVALID', anchor, 1, `standards_checked[${idx}] 无效：${errs.join('；')}`));
        }
        return;
      }
      out.standards.push({ standard: rel, clause, verdict, evidence });
    });
  }

  const rawRuns = Array.isArray(report?.verification_runs) ? report.verification_runs : null;
  const requireRuns = policy.requireVerificationRuns && opts.docType === 'DELIVERY';
  if (requireRuns && (!rawRuns || rawRuns.length === 0)) {
    out.findings.push(finding('REVIEW-VERIFICATION-RUNS-MISSING', anchor, 1,
      'verification_runs 缺失或为空：DELIVERY 审查须记录至少 1 条抽样复跑（command=实际执行的命令、exit_code=0、summary=结果摘要）'));
  }
  if (rawRuns) {
    rawRuns.forEach((item: any, idx: number) => {
      const errs: string[] = [];
      if (!isPlainObj(item)) {
        errs.push('必须是对象');
      } else {
        const command = typeof item.command === 'string' ? item.command.trim() : '';
        const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
        const exitCode = typeof item.exit_code === 'number' && Number.isFinite(item.exit_code) ? item.exit_code : null;
        if (!command) errs.push('command 缺失或为空');
        if (exitCode === null) errs.push('exit_code 必须是数字');
        else if (exitCode !== 0) errs.push(`exit_code 必须为 0（实际=${exitCode}）：抽样复跑未通过不得判 pass`);
        if (!summary) errs.push('summary 缺失或为空');
        if (errs.length === 0) {
          out.verification_runs.push({ command, exit_code: exitCode as number, summary });
          return;
        }
      }
      if (requireRuns) {
        out.findings.push(finding('REVIEW-VERIFICATION-RUNS-MISSING', anchor, 1, `verification_runs[${idx}] 无效：${errs.join('；')}`));
      }
    });
  }

  const rawManual = isPlainObj(report?.manual_review) ? report.manual_review : null;
  if (policy.requireManualReview) {
    const errs: string[] = [];
    if (!rawManual) {
      errs.push('manual_review 缺失');
    } else {
      const reviewer = typeof rawManual.reviewer === 'string' ? rawManual.reviewer.trim() : '';
      const reviewedAt = typeof rawManual.reviewed_at === 'string' ? rawManual.reviewed_at.trim() : '';
      const verdict = typeof rawManual.verdict === 'string' ? rawManual.verdict.trim().toLowerCase() : '';
      if (!reviewer) errs.push('reviewer 缺失或为空');
      if (!reviewedAt || Number.isNaN(Date.parse(reviewedAt))) errs.push('reviewed_at 缺失或不是合法时间（ISO 8601）');
      if (verdict !== 'pass') errs.push(`verdict 必须为 pass（实际=${String(rawManual.verdict)}）`);
      if (errs.length === 0) {
        out.manual_review = {
          reviewer,
          reviewed_at: reviewedAt,
          verdict,
          ...(typeof rawManual.note === 'string' && rawManual.note.trim() ? { note: rawManual.note.trim() } : {}),
        };
      }
    }
    if (errs.length > 0) {
      out.findings.push(finding('REVIEW-MANUAL-MISSING', anchor, 1, `manual_review 不满足策略要求：${errs.join('；')}`));
    }
  } else if (rawManual) {
    const reviewer = typeof rawManual.reviewer === 'string' ? rawManual.reviewer.trim() : '';
    const reviewedAt = typeof rawManual.reviewed_at === 'string' ? rawManual.reviewed_at.trim() : '';
    const verdict = typeof rawManual.verdict === 'string' ? rawManual.verdict.trim().toLowerCase() : '';
    if (reviewer && reviewedAt && verdict) out.manual_review = { reviewer, reviewed_at: reviewedAt, verdict };
  }

  return out;
}

/** 记录哈希链：record_hash 覆盖除自身外的整条记录；prev_record_hash 保留被覆盖前一份记录的内容哈希作为审计线索 */
export function withRecordHash(record: Record<string, any>, prevRecordHash: string | null): Record<string, any> {
  const copy: Record<string, any> = { ...record, prev_record_hash: prevRecordHash };
  delete copy.record_hash;
  return { ...copy, record_hash: hashCanonicalJson(copy) };
}

export function recomputeRecordHash(record: any): string | null {
  if (!isPlainObj(record)) return null;
  const copy: Record<string, any> = { ...record };
  delete copy.record_hash;
  try {
    return hashCanonicalJson(copy);
  } catch {
    return null;
  }
}

function pickReportCoverage(report: any, target?: string): Record<string, any> | null {
  const raw = isPlainObj(report?.coverage) ? report.coverage : null;
  if (!raw) return null;
  if (!target) return raw;
  if (isPlainObj(raw[target])) return raw[target];
  if (isPlainObj(raw.targets) && isPlainObj(raw.targets[target])) return raw.targets[target];
  if (isPlainObj(raw.target_coverage) && isPlainObj(raw.target_coverage[target])) return raw.target_coverage[target];
  return null;
}

function toPosix(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function isPlainObj(v: any): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function resolveInputPath(p: string, repoRoot: string, cwd: string): string {
  if (path.isAbsolute(p)) return path.resolve(p);
  const fromCwd = path.resolve(cwd, p);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(repoRoot, p);
}

interface LoadError {
  exitCode: number;
  rule_id: string;
  message: string;
  findings: Finding[];
}

function loadTargetDoc(repoRoot: string, fileArg: string, cwd: string): { ctx: ReturnType<typeof buildRepoContext>; doc?: Doc; error?: LoadError } {
  const ctx = buildRepoContext({ repoRoot, cwd });
  const abs = resolveInputPath(fileArg, repoRoot, cwd);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    const message = `目标文档不存在：${fileArg}`;
    return { ctx, error: { exitCode: 2, rule_id: 'GATE-ENV-NO-DOCS', message, findings: [finding('GATE-ENV-NO-DOCS', fileArg, 1, message)] } };
  }
  let doc = ctx.docs.find(d => path.resolve(d.absPath) === abs);
  if (!doc) {
    const raw = fs.readFileSync(abs, 'utf8');
    doc = parseDocFromRaw(abs, raw, repoRoot);
  }
  if (doc.unrecognized || !doc.type) {
    const message = `目标文档无法识别文档类型：${fileArg}（不在 22 类受治理文档契约内）`;
    return { ctx, error: { exitCode: 2, rule_id: 'GATE-ENV-UNRECOGNIZED', message, findings: [finding('GATE-ENV-UNRECOGNIZED', doc.relPath, 1, message)] } };
  }
  return { ctx, doc };
}

function loadTargetDocs(repoRoot: string, files: string[], cwd: string): { docs?: Doc[]; error?: LoadError } {
  const docs: Doc[] = [];
  const seen = new Set<string>();
  for (const fileArg of files) {
    const loaded = loadTargetDoc(repoRoot, fileArg, cwd);
    if (loaded.error) return { error: loaded.error };
    const doc = loaded.doc!;
    const rel = toPosix(doc.relPath);
    if (seen.has(rel)) {
      const message = `批量审查目标重复：${rel}`;
      return { error: { exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message, findings: [finding('GATE-ARGS-UNKNOWN', rel, 1, message)] } };
    }
    seen.add(rel);
    docs.push(doc);
  }
  return { docs };
}

function docTitle(doc: Doc): string {
  return String(doc.frontmatter?.title || doc.parsed.allHeadings.find(h => h.level === 1)?.title || path.basename(doc.relPath));
}

export interface ReviewAttempt {
  target_hash: string;
  verdict: 'pass' | 'revise';
  blocking_count: number;
  finding_count: number;
}

export interface ReviewPackOutput {
  ok: boolean;
  exitCode: number;
  command: 'review pack';
  target?: string;
  target_hash?: string;
  doc_type?: string | null;
  title?: string;
  mode?: 'initial' | 'recheck' | 'bundle';
  review_budget?: any;
  previous_target_hash?: string;
  previous_findings?: any[];
  instructions?: string[];
  dimensions?: any[];
  severities?: string[];
  blocking_severities?: string[];
  report_schema?: any;
  report_template?: any;
  author_session?: string | null;
  review_policy?: any;
  target_content?: string;
  delivery_evidence?: any;
  evidence_hash?: string;
  bundle_hash?: string;
  targets?: ReviewBundleTarget[];
  rule_id?: string;
  message: string;
  findings: Finding[];
}

function integrityTemplateFields(policy: ReviewPolicy, docType?: string | null): Record<string, any> {
  const fields: Record<string, any> = {};
  if (policy.sessionIsolation === 'enforce') {
    fields.critic_session = { session_id: '<与作者会话隔离的只读子会话标识>', isolated: true };
  }
  if (policy.requireStandardsEvidence) {
    fields.standards_checked = [
      {
        standard: 'docs/standards/<本次实际核对的规范文件>.md',
        clause: '<该文件内真实存在的条款标题>',
        verdict: 'compliant | deviation | not-applicable',
        evidence: '<可核对依据：引用原文/命令输出>',
      },
    ];
  }
  if (policy.requireVerificationRuns && docType === 'DELIVERY') {
    fields.verification_runs = [
      { command: '<实际执行的抽样复跑命令>', exit_code: 0, summary: '<结果摘要>' },
    ];
  }
  if (policy.requireManualReview) {
    fields.manual_review = { reviewer: '<复核人标识>', reviewed_at: '<ISO 8601 时间>', verdict: 'pass', note: '<可选说明>' };
  }
  return fields;
}

function integrityInstructions(policy: ReviewPolicy, docType?: string | null): string[] {
  const out: string[] = [];
  if (policy.sessionIsolation === 'enforce') {
    out.push('会话隔离（策略强制）：本报告必须由与作者会话隔离的只读子会话产出，并在 critic_session 中填写该子会话标识与 isolated=true；critic_session.session_id 不得等于作者会话标识（review pack/submit 的 --author-session）。');
  }
  if (policy.requireStandardsEvidence) {
    out.push('规范条款证据（策略强制）：standards_checked 必须逐条记录本次实际打开并核对的规范条款；standard 须为仓库内真实存在的规范文件路径，clause 须能在该文件内命中，verdict 取 compliant|deviation|not-applicable，evidence 须给出可核对依据。未实际核对不得填写。');
  }
  if (policy.requireVerificationRuns && docType === 'DELIVERY') {
    out.push('抽样复跑（策略强制）：verification_runs 必须记录本次审查中实际执行过的抽样复跑命令、退出码（必须为 0）与结果摘要；未执行不得填写。');
  }
  if (policy.requireManualReview) {
    out.push('人类复核（策略强制）：manual_review 必须记录复核人标识、ISO 8601 复核时间与 verdict=pass。');
  }
  for (const w of policy.warnings) out.push(`策略提示：${w}`);
  return out;
}

export function reportTemplateFor(targetRel: string, targetHash: string, evidenceHash?: string, opts?: { policy?: ReviewPolicy; docType?: string | null }): any {
  const template: any = {
    schema_version: REVIEW_CONTRACT.reportSchema.schema_version,
    target: targetRel,
    target_hash: targetHash,
    verdict: 'pass | revise',
    findings: [
      {
        severity: 'blocker | major | minor',
        dimension: (REVIEW_CONTRACT.dimensions || []).map((d: any) => d.id).join(' | '),
        location: '文件:行 或 章节',
        summary: '具体正确性问题摘要',
        evidence: '可核对证据（引用原文/命令输出）',
        suggestion: '可执行修复建议'
      }
    ]
  };
  if (evidenceHash) template.evidence_hash = evidenceHash;
  if (opts?.policy) Object.assign(template, integrityTemplateFields(opts.policy, opts.docType));
  return template;
}

function loadStoredReviewData(repoRoot: string, relPath: string): any | null {
  const resultAbs = reviewResultPath(repoRoot, relPath);
  if (!fs.existsSync(resultAbs)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(resultAbs, 'utf8'));
    if (!isPlainObj(data) || data.schema_version !== 'critic-result/v1') return null;
    if (typeof data.target === 'string' && toPosix(data.target) !== toPosix(relPath)) return null;
    return data;
  } catch {
    return null;
  }
}

export function readStoredReviewRecord(repoRoot: string, relPath: string): any | null {
  return loadStoredReviewData(repoRoot, relPath);
}

function normalizeAttempt(raw: any): ReviewAttempt | null {
  if (!isPlainObj(raw)) return null;
  if (typeof raw.target_hash !== 'string' || !raw.target_hash) return null;
  const verdict = raw.verdict === 'pass' ? 'pass' : raw.verdict === 'revise' ? 'revise' : null;
  if (!verdict) return null;
  if (typeof raw.blocking_count !== 'number' || !Number.isFinite(raw.blocking_count)) return null;
  const findingCount = typeof raw.finding_count === 'number' && Number.isFinite(raw.finding_count) ? raw.finding_count : 0;
  return { target_hash: raw.target_hash, verdict, blocking_count: raw.blocking_count, finding_count: findingCount };
}

function previousCycleAttempts(repoRoot: string, relPath: string): ReviewAttempt[] {
  const data = loadStoredReviewData(repoRoot, relPath);
  if (!data) return [];
  // 上次结果 pass 后，下一次有效提交开启新周期。
  if (data.verdict === 'pass') return [];
  const attempts = Array.isArray(data.attempts)
    ? data.attempts.map(normalizeAttempt).filter((x: ReviewAttempt | null): x is ReviewAttempt => x !== null)
    : [];
  if (attempts.length > 0) return attempts;
  const legacy = normalizeAttempt(data);
  return legacy ? [legacy] : [];
}

function sha256FileHex(abs: string): string | null {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  } catch {
    return null;
  }
}

function collectReviewProvenance(repoRoot: string): Record<string, any> {
  let bundleSha: string | null = null;
  const installed = path.join(path.resolve(repoRoot), 'docs', '00-governance', 'scripts', 'sdlc-gate.cjs');
  if (fs.existsSync(installed) && fs.statSync(installed).isFile()) bundleSha = sha256FileHex(installed);
  if (!bundleSha) {
    const argv1 = process.argv[1] || '';
    if (argv1 && /sdlc-gate\.cjs$/i.test(path.basename(argv1)) && fs.existsSync(argv1)) bundleSha = sha256FileHex(argv1);
  }
  return {
    pack_version: META.packVersion,
    kit_version: META.kitVersion,
    template_version: META.templateVersion,
    gate_bundle_sha256: bundleSha,
    node_version: process.version,
    timestamp: new Date().toISOString(),
  };
}

export function runReviewPack(opts: { repoRoot: string; file: string; cwd?: string; recheck?: boolean; authorSession?: string }): ReviewPackOutput {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  const loaded = loadTargetDoc(repoRoot, opts.file, cwd);
  if (loaded.error) {
    return { ok: false, exitCode: loaded.error.exitCode, command: 'review pack', rule_id: loaded.error.rule_id, message: loaded.error.message, findings: loaded.error.findings };
  }
  const doc = loaded.doc!;
  const targetHash = computeContentHash(doc.raw);
  const title = docTitle(doc);
  const mode: 'initial' | 'recheck' = opts.recheck ? 'recheck' : 'initial';
  const policy = loadReviewPolicy(repoRoot);
  const authorSession = String(opts.authorSession || '').trim();
  let deliveryEvidence: any;
  let evidenceHash: string | undefined;
  let instructions = [...(REVIEW_CONTRACT.instructions || [])];
  if (doc.type === 'DELIVERY') {
    const ev = collectDeliveryEvidence(repoRoot, doc);
    deliveryEvidence = ev.evidence;
    evidenceHash = ev.evidence_hash;
    instructions.push('DELIVERY 审查报告必须原样包含 evidence_hash（当前交付证据哈希）；review submit 校验 report.evidence_hash 与当前交付证据一致，代码/JUnit/计划变化后须重新 pack 并审查。');
  }
  instructions.push(...integrityInstructions(policy, doc.type));
  const base: any = {
    ok: true,
    exitCode: 0,
    command: 'review pack' as const,
    target: doc.relPath,
    target_hash: targetHash,
    doc_type: doc.type,
    title,
    mode,
    review_budget: REVIEW_CONTRACT.reviewBudget || null,
    dimensions: REVIEW_CONTRACT.dimensions || [],
    severities: REVIEW_CONTRACT.severities || [],
    blocking_severities: REVIEW_CONTRACT.blockingSeverities || [],
    report_schema: REVIEW_CONTRACT.reportSchema,
    report_template: reportTemplateFor(doc.relPath, targetHash, evidenceHash, { policy, docType: doc.type }),
    author_session: authorSession || null,
    review_policy: policySnapshot(policy),
    target_content: doc.raw,
  };
  if (deliveryEvidence) {
    base.delivery_evidence = deliveryEvidence;
    base.evidence_hash = evidenceHash;
  }
  if (!opts.recheck) {
    return {
      ...base,
      instructions,
      message: `已生成独立 Critic 审查材料：${doc.relPath}`,
      findings: []
    };
  }
  const stored = loadStoredReviewData(repoRoot, doc.relPath);
  const resultRel = path.relative(repoRoot, reviewResultPath(repoRoot, doc.relPath)).replace(/\\/g, '/');
  if (!stored) {
    const message = `复检需要既有审查记录 ${resultRel}（不存在、无法解析或与目标不一致）`;
    return { ok: false, exitCode: 2, command: 'review pack', target: doc.relPath, target_hash: targetHash, rule_id: 'GATE-ENV-NO-DOCS', message, findings: [finding('GATE-ENV-NO-DOCS', doc.relPath, 1, message)] };
  }
  const blockingSeverities: string[] = REVIEW_CONTRACT.blockingSeverities || [];
  const previousFindingList = Array.isArray(stored.findings) ? stored.findings : [];
  const previousFindings = previousFindingList.filter((f: any) => isPlainObj(f) && blockingSeverities.includes(String(f.severity)));
  if (Number(stored.blocking_count || 0) <= 0 || previousFindings.length === 0) {
    const message = `复检需要上一轮存在阻断 findings：${resultRel} 记录 verdict=${String(stored.verdict || '')}、blocking_count=${Number(stored.blocking_count || 0)}`;
    return { ok: false, exitCode: 2, command: 'review pack', target: doc.relPath, target_hash: targetHash, rule_id: 'GATE-ENV-NO-DOCS', message, findings: [finding('GATE-ENV-NO-DOCS', doc.relPath, 1, message)] };
  }
  const recheckInstruction = '复检模式：逐条核对 previous_findings 中每个原阻断 finding 是否已关闭并给出证据；同时检查修复改动区与受影响关联项是否引入新回归或阻断；原阻断全部关闭且无新阻断方可 pass；原阻断未关闭即判 revise。';
  return {
    ...base,
    previous_target_hash: String(stored.target_hash || ''),
    previous_findings: previousFindings,
    instructions: [...instructions, recheckInstruction],
    message: `已生成复检材料（上一轮 ${previousFindings.length} 个阻断 finding）：${doc.relPath}`,
    findings: []
  };
}

function validateFindingFields(f: any, idx: number, errors: string[], blocking: any[]): void {
  const schema = REVIEW_CONTRACT.reportSchema || {};
  const severities: string[] = REVIEW_CONTRACT.severities || [];
  const blockingSeverities: string[] = REVIEW_CONTRACT.blockingSeverities || [];
  const dimensionIds = (REVIEW_CONTRACT.dimensions || []).map((d: any) => String(d.id));
  const findingReq: string[] = schema.finding?.required || REVIEW_CONTRACT.findingRequiredFields || [];
  if (!isPlainObj(f)) { errors.push(`findings[${idx}] 必须是对象`); return; }
  for (const k of findingReq) {
    if (typeof f[k] !== 'string' || !f[k].trim()) errors.push(`findings[${idx}].${k} 缺失或为空`);
  }
  if (typeof f.severity !== 'string' || !severities.includes(f.severity)) {
    errors.push(`findings[${idx}].severity 非法：${String(f.severity)}（允许 ${severities.join('/')}）`);
  } else if (blockingSeverities.includes(f.severity)) {
    blocking.push(f);
  }
  if (f.dimension !== undefined && (typeof f.dimension !== 'string' || !dimensionIds.includes(f.dimension))) {
    errors.push(`findings[${idx}].dimension 非法：${String(f.dimension)}（允许 ${dimensionIds.join('/')}）`);
  }
  if (f.location !== undefined && typeof f.location !== 'string') errors.push(`findings[${idx}].location 必须为字符串`);
}

export function validateCriticReport(report: any, doc: Doc, currentHash: string, opts?: { evidenceHash?: string }): { errors: string[]; blocking: any[]; expectedVerdict: 'pass' | 'revise' } {
  const errors: string[] = [];
  const schema = REVIEW_CONTRACT.reportSchema || {};
  const blocking: any[] = [];
  if (!isPlainObj(report)) return { errors: ['Critic 报告必须是 JSON 对象'], blocking: [], expectedVerdict: 'pass' };
  if (report.schema_version !== schema.schema_version) errors.push(`schema_version 必须为 ${schema.schema_version}，实际=${String(report.schema_version)}`);
  if (typeof report.target !== 'string' || toPosix(report.target) !== toPosix(doc.relPath)) {
    errors.push(`target 与目标文档不一致：报告=${String(report.target)}，实际=${doc.relPath}`);
  }
  if (typeof report.target_hash !== 'string' || !new RegExp(schema.targetHashPattern || '^(sha256:)?[0-9a-f]{64}$').test(report.target_hash)) {
    errors.push('target_hash 缺失或不是合法 sha256 值');
  } else if (stripHashPrefix(report.target_hash) !== stripHashPrefix(currentHash)) {
    errors.push(`target_hash 与当前文档内容不一致（报告=${report.target_hash}，当前=${currentHash}）；报告已过期，须重新 pack 并审查`);
  }
  if (doc.type === 'DELIVERY' && opts?.evidenceHash) {
    if (typeof report.evidence_hash !== 'string' || !report.evidence_hash.trim()) {
      errors.push('evidence_hash 缺失（DELIVERY 审查报告必须绑定当前交付证据哈希）');
    } else if (stripHashPrefix(report.evidence_hash) !== stripHashPrefix(opts.evidenceHash)) {
      errors.push(`evidence_hash 与当前交付证据不一致（报告=${report.evidence_hash}，当前=${opts.evidenceHash}）；证据已变化，须重新 pack 并审查`);
    }
  }
  if (!(schema.verdictEnum || ['pass', 'revise']).includes(report.verdict)) {
    errors.push(`verdict 非法：${String(report.verdict)}（允许 ${(schema.verdictEnum || ['pass', 'revise']).join('/')}）`);
  }
  const findings = Array.isArray(report.findings) ? report.findings : null;
  if (!findings) errors.push('findings 必须为数组');
  if (findings) {
    findings.forEach((f: any, idx: number) => validateFindingFields(f, idx, errors, blocking));
  }
  const expectedVerdict: 'pass' | 'revise' = blocking.length > 0 ? 'revise' : 'pass';
  if (errors.length === 0 && report.verdict !== expectedVerdict) {
    errors.push(`verdict=${String(report.verdict)} 与 findings 不一致：存在 ${blocking.length} 个阻断 finding，应为 ${expectedVerdict}`);
  }
  return { errors, blocking, expectedVerdict };
}

export function reviewResultPath(repoRoot: string, relPath: string): string {
  const key = sha256Hex(toPosix(relPath)).slice(0, 16);
  return path.join(path.resolve(repoRoot), '.sdlc', 'reviews', `${key}.json`);
}

export interface ReviewSubmitOutput {
  ok: boolean;
  exitCode: number;
  command: 'review submit';
  target?: string;
  target_hash?: string;
  verdict?: string;
  blocking_count?: number;
  finding_count?: number;
  attempt?: number;
  result_path?: string;
  evidence_hash?: string;
  rule_id?: string;
  message: string;
  findings: Finding[];
  review_findings?: any[];
}

export function runReviewSubmit(opts: { repoRoot: string; file: string; report: string; cwd?: string; authorSession?: string }): ReviewSubmitOutput {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  const loaded = loadTargetDoc(repoRoot, opts.file, cwd);
  if (loaded.error) {
    return { ok: false, exitCode: loaded.error.exitCode, command: 'review submit', rule_id: loaded.error.rule_id, message: loaded.error.message, findings: loaded.error.findings };
  }
  const doc = loaded.doc!;
  const currentHash = computeContentHash(doc.raw);
  let currentEvidence: any;
  let evidenceHash: string | undefined;
  if (doc.type === 'DELIVERY') {
    const ev = collectDeliveryEvidence(repoRoot, doc);
    currentEvidence = ev.evidence;
    evidenceHash = ev.evidence_hash;
  }
  const reportAbs = resolveInputPath(opts.report, repoRoot, cwd);
  if (!fs.existsSync(reportAbs) || !fs.statSync(reportAbs).isFile()) {
    const message = `Critic 报告文件不存在：${opts.report}`;
    return { ok: false, exitCode: 2, command: 'review submit', target: doc.relPath, target_hash: currentHash, rule_id: 'GATE-ENV-NO-DOCS', message, findings: [finding('GATE-ENV-NO-DOCS', opts.report, 1, message)] };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(reportAbs, 'utf8'));
  } catch (e: any) {
    const message = `Critic 报告 JSON 解析失败：${e.message}`;
    return { ok: false, exitCode: 1, command: 'review submit', target: doc.relPath, target_hash: currentHash, rule_id: 'REVIEW-SCHEMA-INVALID', message, findings: [finding('REVIEW-SCHEMA-INVALID', doc.relPath, 1, message)] };
  }
  const checked = validateCriticReport(parsed, doc, currentHash, evidenceHash ? { evidenceHash } : undefined);
  if (checked.errors.length > 0) {
    const findings = checked.errors.map(msg => finding('REVIEW-SCHEMA-INVALID', doc.relPath, 1, msg));
    const message = `Critic 报告校验失败：${checked.errors.join('；')}`;
    return { ok: false, exitCode: 1, command: 'review submit', target: doc.relPath, target_hash: currentHash, rule_id: 'REVIEW-SCHEMA-INVALID', message, findings };
  }

  const policy = loadReviewPolicy(repoRoot);
  const integrity = validateCriticIntegrity(parsed, {
    repoRoot,
    anchor: doc.relPath,
    authorSession: opts.authorSession,
    docType: doc.type,
    policy,
  });
  if (integrity.findings.length > 0) {
    const message = `Critic 证据可信度校验未通过（未写入审查记录）：${integrity.findings.map(f => f.message).join('；')}`;
    return {
      ok: false, exitCode: 1, command: 'review submit',
      target: doc.relPath, target_hash: currentHash,
      rule_id: integrity.findings[0].rule_id, message, findings: integrity.findings,
    };
  }

  const resultAbs = reviewResultPath(repoRoot, doc.relPath);
  const resultRel = path.relative(repoRoot, resultAbs).replace(/\\/g, '/');
  const prevRecordHash = sha256FileHex(resultAbs);
  const findingCount = Array.isArray(parsed.findings) ? parsed.findings.length : 0;
  const attempt: ReviewAttempt = {
    target_hash: currentHash,
    verdict: checked.expectedVerdict,
    blocking_count: checked.blocking.length,
    finding_count: findingCount
  };
  const attempts = [...previousCycleAttempts(repoRoot, doc.relPath), attempt];
  const storedBase: any = {
    schema_version: 'critic-result/v1',
    target: doc.relPath,
    target_hash: currentHash,
    verdict: checked.expectedVerdict,
    blocking_count: checked.blocking.length,
    finding_count: findingCount,
    findings: parsed.findings || [],
    attempts,
    provenance: collectReviewProvenance(repoRoot),
    review_policy: policySnapshot(policy),
    session: integrity.session,
    standards_checked: integrity.standards,
    verification_runs: integrity.verification_runs,
    manual_review: integrity.manual_review,
  };
  if (doc.type === 'DELIVERY' && currentEvidence) {
    storedBase.evidence = currentEvidence;
    storedBase.evidence_hash = evidenceHash;
  }
  const reportCoverage = pickReportCoverage(parsed);
  if (reportCoverage) storedBase.coverage = reportCoverage;
  const stored = withRecordHash(storedBase, prevRecordHash ? `sha256:${prevRecordHash}` : null);
  atomicWriteText(resultAbs, JSON.stringify(stored, null, 2) + '\n');
  if (checked.blocking.length > 0) {
    const sample = checked.blocking.slice(0, 5).map((f: any) => `${f.severity}:${String(f.summary || '').slice(0, 80)}`).join('；');
    const message = `Critic 审查存在 ${checked.blocking.length} 个阻断 finding（${sample}）；修复后使用 review pack --recheck 复检`;
    const gateFinding = finding('REVIEW-BLOCKING-FINDINGS', doc.relPath, 1, message);
    return {
      ok: false, exitCode: 1, command: 'review submit',
      target: doc.relPath, target_hash: currentHash, verdict: checked.expectedVerdict,
      blocking_count: checked.blocking.length, finding_count: findingCount, attempt: attempts.length,
      result_path: resultRel, evidence_hash: evidenceHash, rule_id: 'REVIEW-BLOCKING-FINDINGS', message,
      findings: [gateFinding], review_findings: parsed.findings || []
    };
  }
  const message = `Critic 审查通过（无阻断 finding），结果已记录：${resultRel}`;
  return {
    ok: true, exitCode: 0, command: 'review submit',
    target: doc.relPath, target_hash: currentHash, verdict: checked.expectedVerdict,
    blocking_count: 0, finding_count: findingCount, attempt: attempts.length,
    result_path: resultRel, evidence_hash: evidenceHash, message, findings: [], review_findings: parsed.findings || []
  };
}

export interface ReviewBundleTarget {
  target: string;
  target_hash: string;
  doc_type: string | null;
  title: string;
  content: string;
  delivery_evidence?: any;
  evidence_hash?: string;
}

export interface ReviewPackBundleOutput {
  ok: boolean;
  exitCode: number;
  command: 'review pack';
  mode?: 'bundle';
  bundle_hash?: string;
  targets?: ReviewBundleTarget[];
  review_budget?: any;
  dimensions?: any[];
  severities?: string[];
  blocking_severities?: string[];
  report_schema?: any;
  report_template?: any;
  author_session?: string | null;
  review_policy?: any;
  instructions?: string[];
  rule_id?: string;
  message: string;
  findings: Finding[];
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function computeBundleHash(targets: Array<{ target: string; target_hash: string }>): string {
  const normalized = targets
    .map((t) => ({ target: toPosix(t.target), target_hash: String(t.target_hash || '') }))
    .sort((a, b) => compareStrings(a.target, b.target));
  return hashCanonicalJson(normalized);
}

function buildBundleTarget(repoRoot: string, doc: Doc): ReviewBundleTarget {
  const targetHash = computeContentHash(doc.raw);
  const target: ReviewBundleTarget = {
    target: doc.relPath,
    target_hash: targetHash,
    doc_type: doc.type,
    title: docTitle(doc),
    content: doc.raw,
  };
  if (doc.type === 'DELIVERY') {
    const ev = collectDeliveryEvidence(repoRoot, doc);
    target.delivery_evidence = ev.evidence;
    target.evidence_hash = ev.evidence_hash;
  }
  return target;
}

function bundleReportTemplateFor(bundleHash: string, targets: ReviewBundleTarget[], policy?: ReviewPolicy): any {
  const schema = REVIEW_CONTRACT.bundleReportSchema || {};
  const template: any = {
    schema_version: schema.schema_version || 'critic-report-bundle/v1',
    bundle_hash: bundleHash,
    targets: targets.map((t) => ({ target: t.target, target_hash: t.target_hash })),
    verdict: 'pass | revise',
    findings: [
      {
        target: targets.map((t) => t.target).join(' | ') || '目标文档路径（须匹配 targets）',
        severity: 'blocker | major | minor',
        dimension: (REVIEW_CONTRACT.dimensions || []).map((d: any) => d.id).join(' | '),
        location: '文件:行 或 章节',
        summary: '具体正确性问题摘要',
        evidence: '可核对证据（引用原文/命令输出）',
        suggestion: '可执行修复建议'
      }
    ]
  };
  const evidenceHashes: Record<string, string> = {};
  for (const t of targets) {
    if (t.evidence_hash) evidenceHashes[t.target] = t.evidence_hash;
  }
  if (Object.keys(evidenceHashes).length > 0) template.evidence_hashes = evidenceHashes;
  if (policy) {
    const hasDelivery = targets.some((t) => t.doc_type === 'DELIVERY');
    Object.assign(template, integrityTemplateFields(policy, hasDelivery ? 'DELIVERY' : null));
  }
  return template;
}

export function runReviewPackBundle(opts: { repoRoot: string; files: string[]; cwd?: string; authorSession?: string }): ReviewPackBundleOutput {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  if (!Array.isArray(opts.files) || opts.files.length === 0) {
    const message = 'review pack --files 需要至少 1 个目标文档';
    return { ok: false, exitCode: 2, command: 'review pack', rule_id: 'GATE-ARGS-UNKNOWN', message, findings: [finding('GATE-ARGS-UNKNOWN', 'review', 1, message)] };
  }
  const loaded = loadTargetDocs(repoRoot, opts.files, cwd);
  if (loaded.error) {
    return { ok: false, exitCode: loaded.error.exitCode, command: 'review pack', rule_id: loaded.error.rule_id, message: loaded.error.message, findings: loaded.error.findings };
  }
  const docs = loaded.docs!;
  const targets = docs.map((doc) => buildBundleTarget(repoRoot, doc));
  const bundleHash = computeBundleHash(targets);
  const policy = loadReviewPolicy(repoRoot);
  const authorSession = String(opts.authorSession || '').trim();
  const hasDelivery = docs.some((d) => d.type === 'DELIVERY');
  const bundleInstruction = '批量审查（critic-report-bundle/v1）：逐个目标按相同维度审查；每条 finding 必须带 target（必须是 targets 中的目标路径）；verdict 与全部 findings 自洽（存在 blocker/major 则 revise）；使用 review submit --files <...> --report <bundle-report.json> 校验并提交，结果按目标写入 .sdlc/reviews/<hash16>.json。';
  const instructions = [
    ...(REVIEW_CONTRACT.instructions || []),
    bundleInstruction,
    ...integrityInstructions(policy, hasDelivery ? 'DELIVERY' : null),
  ];
  return {
    ok: true,
    exitCode: 0,
    command: 'review pack',
    mode: 'bundle',
    bundle_hash: bundleHash,
    targets,
    review_budget: REVIEW_CONTRACT.reviewBudget || null,
    dimensions: REVIEW_CONTRACT.dimensions || [],
    severities: REVIEW_CONTRACT.severities || [],
    blocking_severities: REVIEW_CONTRACT.blockingSeverities || [],
    report_schema: REVIEW_CONTRACT.bundleReportSchema || null,
    report_template: bundleReportTemplateFor(bundleHash, targets, policy),
    author_session: authorSession || null,
    review_policy: policySnapshot(policy),
    instructions,
    message: `已生成批量独立 Critic 审查材料：${targets.length} 个目标（bundle_hash=${bundleHash}）`,
    findings: []
  };
}

export interface CriticBundleValidation {
  errors: string[];
  blocking: any[];
  expectedVerdict: 'pass' | 'revise';
  findingsByTarget: Map<string, any[]>;
  blockingByTarget: Map<string, any[]>;
}

export function validateCriticBundleReport(
  report: any,
  targets: Array<{ target: string; target_hash: string; evidence_hash?: string }>,
  currentBundleHash: string,
): CriticBundleValidation {
  const errors: string[] = [];
  const blocking: any[] = [];
  const findingsByTarget = new Map<string, any[]>();
  const blockingByTarget = new Map<string, any[]>();
  const targetByKey = new Map<string, { target: string; target_hash: string; evidence_hash?: string }>();
  for (const t of targets) {
    const key = toPosix(t.target);
    targetByKey.set(key, t);
    findingsByTarget.set(key, []);
    blockingByTarget.set(key, []);
  }
  const schema = REVIEW_CONTRACT.bundleReportSchema || {};
  const schemaVersion = schema.schema_version || 'critic-report-bundle/v1';
  const blockingSeverities: string[] = REVIEW_CONTRACT.blockingSeverities || [];
  if (!isPlainObj(report)) {
    return { errors: ['Critic 批量报告必须是 JSON 对象'], blocking: [], expectedVerdict: 'pass', findingsByTarget, blockingByTarget };
  }
  if (report.schema_version !== schemaVersion) errors.push(`schema_version 必须为 ${schemaVersion}，实际=${String(report.schema_version)}`);
  const hashPattern = new RegExp(schema.bundleHashPattern || schema.targetHashPattern || '^(sha256:)?[0-9a-f]{64}$');
  if (typeof report.bundle_hash !== 'string' || !hashPattern.test(report.bundle_hash)) {
    errors.push('bundle_hash 缺失或不是合法 sha256 值');
  } else if (stripHashPrefix(report.bundle_hash) !== stripHashPrefix(currentBundleHash)) {
    errors.push(`bundle_hash 与当前目标集合不一致（报告=${report.bundle_hash}，当前=${currentBundleHash}）；目标已变更，须重新 pack 并审查`);
  }
  if (report.targets !== undefined) {
    if (!Array.isArray(report.targets)) {
      errors.push('targets 必须为数组');
    } else {
      const seen = new Set<string>();
      report.targets.forEach((item: any, idx: number) => {
        if (!isPlainObj(item)) { errors.push(`targets[${idx}] 必须是对象`); return; }
        const key = typeof item.target === 'string' ? toPosix(item.target) : '';
        const current = key ? targetByKey.get(key) : undefined;
        if (!current) { errors.push(`targets[${idx}].target 不属于本 bundle 目标：${String(item.target)}`); return; }
        if (seen.has(key)) errors.push(`targets[${idx}].target 重复：${item.target}`);
        seen.add(key);
        if (typeof item.target_hash !== 'string' || !hashPattern.test(item.target_hash)) {
          errors.push(`targets[${idx}].target_hash 缺失或不是合法 sha256 值`);
        } else if (stripHashPrefix(item.target_hash) !== stripHashPrefix(current.target_hash)) {
          errors.push(`targets[${idx}].target_hash 与当前文档内容不一致（target=${item.target}，报告=${item.target_hash}，当前=${current.target_hash}）；报告已过期`);
        }
      });
      for (const key of targetByKey.keys()) {
        if (!seen.has(key)) errors.push(`targets 缺少目标：${key}`);
      }
    }
  }
  if (report.evidence_hashes !== undefined) {
    if (!isPlainObj(report.evidence_hashes)) {
      errors.push('evidence_hashes 必须为对象');
    } else {
      for (const [rawKey, val] of Object.entries(report.evidence_hashes)) {
        const key = toPosix(rawKey);
        const current = targetByKey.get(key);
        if (!current) { errors.push(`evidence_hashes 含未知目标：${rawKey}`); continue; }
        if (typeof val !== 'string' || !hashPattern.test(val)) { errors.push(`evidence_hashes.${rawKey} 缺失或不是合法 sha256 值`); continue; }
        if (!current.evidence_hash) { errors.push(`evidence_hashes 含非 DELIVERY 目标：${rawKey}`); continue; }
        if (stripHashPrefix(val) !== stripHashPrefix(current.evidence_hash)) {
          errors.push(`evidence_hashes.${rawKey} 与当前交付证据不一致（报告=${val}，当前=${current.evidence_hash}）；证据已变化，须重新 pack`);
        }
      }
    }
  }
  if (!(REVIEW_CONTRACT.reportSchema?.verdictEnum || ['pass', 'revise']).includes(report.verdict)) {
    errors.push(`verdict 非法：${String(report.verdict)}（允许 pass/revise）`);
  }
  const findings = Array.isArray(report.findings) ? report.findings : null;
  if (!findings) errors.push('findings 必须为数组');
  if (findings) {
    findings.forEach((f: any, idx: number) => {
      if (!isPlainObj(f)) {
        validateFindingFields(f, idx, errors, blocking);
        return;
      }
      const rawTarget = typeof f.target === 'string' ? f.target.trim() : '';
      const key = rawTarget ? toPosix(rawTarget) : '';
      const owner = key ? targetByKey.get(key) : undefined;
      if (!rawTarget) {
        errors.push(`findings[${idx}].target 缺失或不属于本 bundle 目标：${String(f.target)}`);
      } else if (!owner) {
        errors.push(`findings[${idx}].target 不属于本 bundle 目标：${rawTarget}`);
      }
      validateFindingFields(f, idx, errors, blocking);
      if (owner) {
        findingsByTarget.get(key)!.push(f);
        if (typeof f.severity === 'string' && blockingSeverities.includes(f.severity)) {
          blockingByTarget.get(key)!.push(f);
        }
      }
    });
  }
  const expectedVerdict: 'pass' | 'revise' = blocking.length > 0 ? 'revise' : 'pass';
  if (errors.length === 0 && report.verdict !== expectedVerdict) {
    errors.push(`verdict=${String(report.verdict)} 与 findings 不一致：存在 ${blocking.length} 个阻断 finding，应为 ${expectedVerdict}`);
  }
  return { errors, blocking, expectedVerdict, findingsByTarget, blockingByTarget };
}

export interface ReviewSubmitBundleOutput {
  ok: boolean;
  exitCode: number;
  command: 'review submit';
  mode?: 'bundle';
  bundle_hash?: string;
  verdict?: string;
  blocking_count?: number;
  finding_count?: number;
  results?: any[];
  result_paths?: Record<string, string>;
  rule_id?: string;
  message: string;
  findings: Finding[];
  review_findings?: any[];
}

export function runReviewSubmitBundle(opts: { repoRoot: string; files: string[]; report: string; cwd?: string; authorSession?: string }): ReviewSubmitBundleOutput {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  if (!Array.isArray(opts.files) || opts.files.length === 0) {
    const message = 'review submit --files 需要至少 1 个目标文档';
    return { ok: false, exitCode: 2, command: 'review submit', rule_id: 'GATE-ARGS-UNKNOWN', message, findings: [finding('GATE-ARGS-UNKNOWN', 'review', 1, message)] };
  }
  const loaded = loadTargetDocs(repoRoot, opts.files, cwd);
  if (loaded.error) {
    return { ok: false, exitCode: loaded.error.exitCode, command: 'review submit', rule_id: loaded.error.rule_id, message: loaded.error.message, findings: loaded.error.findings };
  }
  const docs = loaded.docs!;
  const currentTargets = docs.map((doc) => buildBundleTarget(repoRoot, doc));
  const bundleHash = computeBundleHash(currentTargets);
  const reportAbs = resolveInputPath(opts.report, repoRoot, cwd);
  if (!fs.existsSync(reportAbs) || !fs.statSync(reportAbs).isFile()) {
    const message = `Critic 报告文件不存在：${opts.report}`;
    return { ok: false, exitCode: 2, command: 'review submit', bundle_hash: bundleHash, rule_id: 'GATE-ENV-NO-DOCS', message, findings: [finding('GATE-ENV-NO-DOCS', opts.report, 1, message)] };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(reportAbs, 'utf8'));
  } catch (e: any) {
    const message = `Critic 报告 JSON 解析失败：${e.message}`;
    return { ok: false, exitCode: 1, command: 'review submit', bundle_hash: bundleHash, rule_id: 'REVIEW-SCHEMA-INVALID', message, findings: [finding('REVIEW-SCHEMA-INVALID', docs[0].relPath, 1, message)] };
  }
  const checked = validateCriticBundleReport(parsed, currentTargets, bundleHash);
  if (checked.errors.length > 0) {
    const anchor = docs[0].relPath;
    const findings = checked.errors.map(msg => finding('REVIEW-SCHEMA-INVALID', anchor, 1, msg));
    const message = `Critic 批量报告校验失败：${checked.errors.join('；')}`;
    return { ok: false, exitCode: 1, command: 'review submit', bundle_hash: bundleHash, rule_id: 'REVIEW-SCHEMA-INVALID', message, findings };
  }

  const policy = loadReviewPolicy(repoRoot);
  const hasDelivery = docs.some((d) => d.type === 'DELIVERY');
  const integrity = validateCriticIntegrity(parsed, {
    repoRoot,
    anchor: docs[0].relPath,
    authorSession: opts.authorSession,
    docType: hasDelivery ? 'DELIVERY' : null,
    policy,
  });
  if (integrity.findings.length > 0) {
    const message = `Critic 证据可信度校验未通过（未写入审查记录）：${integrity.findings.map(f => f.message).join('；')}`;
    return {
      ok: false, exitCode: 1, command: 'review submit', mode: 'bundle', bundle_hash: bundleHash,
      rule_id: integrity.findings[0].rule_id, message, findings: integrity.findings,
    };
  }

  const provenance = collectReviewProvenance(repoRoot);
  const policySnap = policySnapshot(policy);
  const results: any[] = [];
  const resultPaths: Record<string, string> = {};
  let totalBlocking = 0;
  let totalFindings = 0;
  const blockedTargets: string[] = [];
  for (const doc of docs) {
    const key = toPosix(doc.relPath);
    const target = currentTargets.find((t) => toPosix(t.target) === key)!;
    const tFindings = checked.findingsByTarget.get(key) || [];
    const tBlocking = checked.blockingByTarget.get(key) || [];
    const verdict: 'pass' | 'revise' = tBlocking.length > 0 ? 'revise' : 'pass';
    const attempt: ReviewAttempt = {
      target_hash: target.target_hash,
      verdict,
      blocking_count: tBlocking.length,
      finding_count: tFindings.length
    };
    const attempts = [...previousCycleAttempts(repoRoot, doc.relPath), attempt];
    const storedBase: any = {
      schema_version: 'critic-result/v1',
      target: doc.relPath,
      target_hash: target.target_hash,
      verdict,
      blocking_count: tBlocking.length,
      finding_count: tFindings.length,
      findings: tFindings,
      attempts,
      provenance,
      bundle_hash: bundleHash,
      bundle_size: docs.length,
      bundle_targets: docs.map((d) => d.relPath),
      review_policy: policySnap,
      session: integrity.session,
      standards_checked: integrity.standards,
      verification_runs: integrity.verification_runs,
      manual_review: integrity.manual_review,
    };
    if (doc.type === 'DELIVERY') {
      storedBase.evidence = target.delivery_evidence;
      storedBase.evidence_hash = target.evidence_hash;
    }
    const reportCoverage = pickReportCoverage(parsed, key);
    if (reportCoverage) storedBase.coverage = reportCoverage;
    const resultAbs = reviewResultPath(repoRoot, doc.relPath);
    const resultRel = path.relative(repoRoot, resultAbs).replace(/\\/g, '/');
    const prevRecordHash = sha256FileHex(resultAbs);
    const stored = withRecordHash(storedBase, prevRecordHash ? `sha256:${prevRecordHash}` : null);
    atomicWriteText(resultAbs, JSON.stringify(stored, null, 2) + '\n');
    resultPaths[doc.relPath] = resultRel;
    totalBlocking += tBlocking.length;
    totalFindings += tFindings.length;
    if (tBlocking.length > 0) blockedTargets.push(doc.relPath);
    results.push({
      target: doc.relPath,
      target_hash: target.target_hash,
      verdict,
      blocking_count: tBlocking.length,
      finding_count: tFindings.length,
      attempt: attempts.length,
      result_path: resultRel,
      ...(doc.type === 'DELIVERY' ? { evidence_hash: target.evidence_hash } : {}),
    });
  }
  if (totalBlocking > 0) {
    const message = `Critic 批量审查存在 ${totalBlocking} 个阻断 finding（涉及目标：${blockedTargets.join('、')}）；修复后使用 review pack --recheck --file <文档> 复检`;
    const gateFinding = finding('REVIEW-BLOCKING-FINDINGS', blockedTargets[0] || docs[0].relPath, 1, message);
    return {
      ok: false, exitCode: 1, command: 'review submit', mode: 'bundle', bundle_hash: bundleHash,
      verdict: checked.expectedVerdict, blocking_count: totalBlocking, finding_count: totalFindings,
      results, result_paths: resultPaths, rule_id: 'REVIEW-BLOCKING-FINDINGS', message,
      findings: [gateFinding], review_findings: parsed.findings || []
    };
  }
  const message = `批量 Critic 审查通过（${docs.length} 个目标，无阻断 finding），结果已记录：${docs.map((d) => resultPaths[d.relPath]).join(', ')}`;
  return {
    ok: true, exitCode: 0, command: 'review submit', mode: 'bundle', bundle_hash: bundleHash,
    verdict: checked.expectedVerdict, blocking_count: 0, finding_count: totalFindings,
    results, result_paths: resultPaths, message, findings: [], review_findings: parsed.findings || []
  };
}

export interface StoredReviewCheck {
  exists: boolean;
  pathRel: string;
  ok: boolean;
  findings: Finding[];
  message: string;
  blocking_count?: number;
}

export function inspectStoredReview(repoRoot: string, doc: Doc): StoredReviewCheck {
  const resultAbs = reviewResultPath(repoRoot, doc.relPath);
  const pathRel = path.relative(path.resolve(repoRoot), resultAbs).replace(/\\/g, '/');
  if (!fs.existsSync(resultAbs)) {
    return { exists: false, pathRel, ok: false, findings: [], message: `未找到 Critic 审查结果 ${pathRel}` };
  }
  let data: any;
  try {
    data = JSON.parse(fs.readFileSync(resultAbs, 'utf8'));
  } catch (e: any) {
    const msg = `Critic 审查结果 JSON 解析失败（${pathRel}）：${e.message}`;
    return { exists: true, pathRel, ok: false, findings: [finding('REVIEW-SCHEMA-INVALID', doc.relPath, 1, msg)], message: msg };
  }
  if (!isPlainObj(data) || data.schema_version !== 'critic-result/v1' || typeof data.target !== 'string' || typeof data.target_hash !== 'string' || typeof data.blocking_count !== 'number') {
    const msg = `Critic 审查结果结构非法（${pathRel}）`;
    return { exists: true, pathRel, ok: false, findings: [finding('REVIEW-SCHEMA-INVALID', doc.relPath, 1, msg)], message: msg };
  }
  if (toPosix(data.target) !== toPosix(doc.relPath)) {
    const msg = `Critic 审查结果 target=${data.target} 与当前文档 ${doc.relPath} 不一致`;
    return { exists: true, pathRel, ok: false, findings: [finding('REVIEW-SCHEMA-INVALID', doc.relPath, 1, msg)], message: msg };
  }
  const currentHash = computeContentHash(doc.raw);
  if (stripHashPrefix(data.target_hash) !== stripHashPrefix(currentHash)) {
    const msg = `Critic 审查结果已过期：记录哈希=${data.target_hash}，当前文档哈希=${currentHash}；须重新 review pack 并审查`;
    return { exists: true, pathRel, ok: false, findings: [finding('REVIEW-RESULT-STALE', doc.relPath, 1, msg)], message: msg };
  }
  const policy = loadReviewPolicy(repoRoot);
  const integrityFindings: Finding[] = [];
  const session = isPlainObj(data.session) ? data.session : null;
  if (policy.sessionIsolation === 'enforce') {
    const criticId = session && typeof session.critic_session === 'string' ? session.critic_session.trim() : '';
    if (!criticId || session?.isolated !== true) {
      integrityFindings.push(finding('REVIEW-SESSION-MISSING', doc.relPath, 1,
        `审查记录缺少会话隔离证据（${pathRel}）：session.critic_session 缺失或 isolated 不为 true；须用当前门禁重新 review pack/submit 生成记录`));
    }
  }
  if (policy.requireStandardsEvidence && (!Array.isArray(data.standards_checked) || data.standards_checked.length === 0)) {
    integrityFindings.push(finding('REVIEW-STANDARDS-EVIDENCE-INVALID', doc.relPath, 1,
      `审查记录缺少规范条款核对证据（${pathRel}）：standards_checked 为空`));
  }
  if (policy.requireVerificationRuns && doc.type === 'DELIVERY' && (!Array.isArray(data.verification_runs) || data.verification_runs.length === 0)) {
    integrityFindings.push(finding('REVIEW-VERIFICATION-RUNS-MISSING', doc.relPath, 1,
      `DELIVERY 审查记录缺少抽样复跑证据（${pathRel}）：verification_runs 为空`));
  }
  if (policy.requireManualReview && !isPlainObj(data.manual_review)) {
    integrityFindings.push(finding('REVIEW-MANUAL-MISSING', doc.relPath, 1,
      `审查记录缺少人类复核记录（${pathRel}）：manual_review 缺失`));
  }
  if (typeof data.record_hash === 'string' && data.record_hash) {
    const recomputed = recomputeRecordHash(data);
    if (!recomputed || recomputed !== data.record_hash) {
      integrityFindings.push(finding('REVIEW-RECORD-TAMPERED', doc.relPath, 1,
        `审查记录哈希校验失败（${pathRel}）：record_hash 与记录内容不一致，记录可能被手工改写；须重新 review pack/submit`));
    }
  }
  if (integrityFindings.length > 0) {
    return {
      exists: true, pathRel, ok: false, findings: integrityFindings,
      message: `Critic 审查记录证据可信度校验未通过（${pathRel}）：${integrityFindings.map(f => f.message).join('；')}`,
    };
  }
  if (data.blocking_count > 0) {
    const msg = `Critic 审查结果包含 ${data.blocking_count} 个阻断 finding（${pathRel}）；必须修复后重新审查`;
    return { exists: true, pathRel, ok: false, blocking_count: data.blocking_count, findings: [finding('REVIEW-BLOCKING-FINDINGS', doc.relPath, 1, msg)], message: msg };
  }
  return { exists: true, pathRel, ok: true, findings: [], message: `Critic 审查结果通过（${pathRel}）` };
}
