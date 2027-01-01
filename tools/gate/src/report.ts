import fs from 'node:fs';
import path from 'node:path';
import { DOC_TYPES } from './contracts';
import { buildRepoContext, Doc, RepoContext } from './doc-model';
import { computeTaskDocpack, parseGeneratedBlocks, renderGeneratedRegion } from './docpack';
import { deliveryTaskCode, readTaskPlan } from './evidence';
import { sha256Hex } from './normalize';
import { finding } from './finding';
import type { Finding } from './types';
import { loadReviewPolicy } from './review-policy';
import { recomputeRecordHash } from './review';

export const REPORT_SOFT_GENERATED_BYTES = 64 * 1024;
const REVIEW_DIR_REL = '.sdlc/reviews';
const EVAL_SUMMARY_REL = '.sdlc/evals/summary.json';

export interface ReportOptions {
  repoRoot: string;
  cwd?: string;
  json?: boolean;
}

export interface ReviewRecordSummary {
  file: string;
  target: string | null;
  verdict: string;
  passed: boolean;
  blocking_count: number;
  finding_count: number;
  attempts: number;
  bundle_hash: string | null;
  has_evidence_hash: boolean;
  has_session: boolean;
  session_isolated: boolean;
  standards_count: number;
  verification_runs: number;
  has_manual_review: boolean;
  has_coverage: boolean;
  chain_ok: boolean | null;
}

/** 证据可信度完整性统计（只读观测，不新增规则、不阻断） */
export interface ReviewsIntegrity {
  policySource: 'default' | 'file';
  sessionIsolation: string;
  requireStandardsEvidence: boolean;
  requireVerificationRuns: boolean;
  requireManualReview: boolean;
  junitMetadata: string;
  policyWarnings: string[];
  sessionEvidence: number;
  sessionIsolated: number;
  standardsEvidence: number;
  citedClauses: number;
  averageCitedClauses: number | null;
  verificationRuns: number;
  manualReview: number;
  coverageEvidence: number;
  chained: number;
  chainBroken: number;
  unchained: number;
}

export interface ReviewsSection {
  available: boolean;
  error?: string;
  directory: string;
  total: number;
  passed: number;
  blocking: number;
  invalidCount: number;
  totalAttempts: number;
  attemptsHistogram: { '1': number; '2': number; '3+': number };
  passRate: number | null;
  firstPassRate: number | null;
  totalFindings: number;
  findingsByDimension: Record<string, number>;
  findingsBySeverity: Record<string, number>;
  withEvidenceHash: number;
  bundleHashRecords: number;
  uniqueBundleHashes: number;
  integrity: ReviewsIntegrity;
  records: ReviewRecordSummary[];
}

export interface TaskReportItem {
  code: string | null;
  file: string;
  generatedBytes: number;
  totalBytes: number;
  sizeWarning: string | null;
  contextBytesBySource?: Record<string, number>;
  maxSourceCode?: string | null;
  maxSourceKB?: number | null;
  coverageComplete?: boolean | null;
  error?: string;
}

export interface TasksSection {
  available: boolean;
  error?: string;
  count: number;
  averageGeneratedBytes: number;
  maxGeneratedBytes: number;
  over64KB: number;
  /** @deprecated 兼容旧字段，含义同 over64KB（64KB 软预算计数） */
  over200KB: number;
  perTask: TaskReportItem[];
}

export interface DeliveryReportItem {
  code: string | null;
  file: string;
  task: string;
  reviewFile: string | null;
  reviewedPassed: boolean;
  hasEvidenceHash: boolean;
  planExists: boolean;
  planPath: string | null;
}

export interface DeliveriesSection {
  available: boolean;
  error?: string;
  count: number;
  reviewedPassed: number;
  withEvidenceHash: number;
  withPlan: number;
  perDelivery: DeliveryReportItem[];
}

export interface DocumentsSection {
  available: boolean;
  error?: string;
  total: number;
  unrecognized: number;
  byType: Record<string, number>;
  cr: number;
  tr: number;
  bug: number;
}

export interface EvalsSection {
  available: boolean;
  path: string;
  schema_version?: string | null;
  passRate?: number | null;
  ok?: boolean | null;
  generatedAt?: string | null;
  summary?: any;
  reason?: string;
}

export interface ReportSummary {
  reviews: {
    total: number;
    passed: number;
    blocking: number;
    invalidCount: number;
    totalAttempts: number;
    passRate: number | null;
    firstPassRate: number | null;
    findingCount: number;
    findingsByDimension: Record<string, number>;
    findingsBySeverity: Record<string, number>;
    withEvidenceHash: number;
    bundleHashRecords: number;
    integrity: ReviewsIntegrity;
  };
  tasks: {
    available: boolean;
    count: number;
    averageGeneratedBytes: number;
    maxGeneratedBytes: number;
    over64KB: number;
    over200KB: number;
  };
  deliveries: {
    count: number;
    reviewedPassed: number;
    withEvidenceHash: number;
    withPlan: number;
  };
  documents: {
    total: number;
    byType: Record<string, number>;
    cr: number;
    tr: number;
    bug: number;
  };
  evals: {
    available: boolean;
    schema_version: string | null;
    passRate: number | null;
    ok: boolean | null;
  };
}

export interface ReportResult {
  ok: boolean;
  exitCode: number;
  command: 'report';
  readOnly: true;
  repoRoot: string;
  durationMs: number;
  findings: Finding[];
  reviews: ReviewsSection;
  tasks: TasksSection;
  deliveries: DeliveriesSection;
  documents: DocumentsSection;
  evals: EvalsSection;
  summary: ReportSummary;
}

export interface ReportEnvError {
  ok: false;
  exitCode: number;
  command: 'report';
  readOnly: true;
  repoRoot?: string;
  rule_id: string;
  message: string;
  findings: Finding[];
  durationMs: number;
}

export type ReportOutput = ReportResult | ReportEnvError;

function isPlainObj(v: any): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function toPosix(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function sortRecord(obj: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(obj).sort((a, b) => a.localeCompare(b, 'en'))) out[key] = obj[key];
  return out;
}

function errorMessage(e: any): string {
  return e && e.message ? String(e.message) : String(e);
}

interface DerivedReview {
  target: string | null;
  verdict: string;
  passed: boolean;
  blocking_count: number;
  finding_count: number;
  attempts: number;
  findings: any[];
  bundle_hash: string | null;
  has_evidence_hash: boolean;
}

interface RecordIntegrity {
  has_session: boolean;
  session_isolated: boolean;
  standards_count: number;
  verification_runs: number;
  has_manual_review: boolean;
  has_coverage: boolean;
  chain_ok: boolean | null;
}

function recordIntegrity(data: any): RecordIntegrity {
  const session = isPlainObj(data.session) ? data.session : null;
  const criticId = session && typeof session.critic_session === 'string' ? session.critic_session.trim() : '';
  const standards = Array.isArray(data.standards_checked) ? data.standards_checked.length : 0;
  const runs = Array.isArray(data.verification_runs) ? data.verification_runs.length : 0;
  let chainOk: boolean | null = null;
  if (typeof data.record_hash === 'string' && data.record_hash) {
    const recomputed = recomputeRecordHash(data);
    chainOk = !!recomputed && recomputed === data.record_hash;
  }
  return {
    has_session: !!criticId,
    session_isolated: !!criticId && session?.isolated === true,
    standards_count: standards,
    verification_runs: runs,
    has_manual_review: isPlainObj(data.manual_review),
    has_coverage: isPlainObj(data.coverage),
    chain_ok: chainOk,
  };
}

function emptyIntegrity(policy?: ReturnType<typeof loadReviewPolicy>): ReviewsIntegrity {
  return {
    policySource: policy ? policy.source : 'default',
    sessionIsolation: policy ? policy.sessionIsolation : 'enforce',
    requireStandardsEvidence: policy ? policy.requireStandardsEvidence : true,
    requireVerificationRuns: policy ? policy.requireVerificationRuns : true,
    requireManualReview: policy ? policy.requireManualReview : false,
    junitMetadata: policy ? policy.junitMetadata : 'advisory',
    policyWarnings: policy ? [...policy.warnings] : [],
    sessionEvidence: 0,
    sessionIsolated: 0,
    standardsEvidence: 0,
    citedClauses: 0,
    averageCitedClauses: null,
    verificationRuns: 0,
    manualReview: 0,
    coverageEvidence: 0,
    chained: 0,
    chainBroken: 0,
    unchained: 0,
  };
}

function bundleHashOf(data: any): string | null {
  const candidates: unknown[] = [
    data.bundle_hash,
    isPlainObj(data.bundle) ? data.bundle.bundle_hash : undefined,
    isPlainObj(data.bundle) ? data.bundle.hash : undefined,
    isPlainObj(data.provenance) ? data.provenance.bundle_hash : undefined,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

function deriveReview(data: any): DerivedReview {
  const findings = Array.isArray(data.findings) ? data.findings.filter((f: any) => isPlainObj(f)) : [];
  let blockingCount: number;
  if (typeof data.blocking_count === 'number' && Number.isFinite(data.blocking_count)) {
    blockingCount = Math.max(0, Math.floor(data.blocking_count));
  } else {
    blockingCount = findings.filter((f: any) => f.severity === 'blocker' || f.severity === 'major').length;
  }
  const rawVerdict = typeof data.verdict === 'string' ? data.verdict.trim().toLowerCase() : '';
  const verdict = rawVerdict === 'pass' || rawVerdict === 'revise'
    ? rawVerdict
    : (blockingCount > 0 ? 'revise' : 'unknown');
  let attempts = 1;
  if (Array.isArray(data.attempts) && data.attempts.length > 0) attempts = data.attempts.length;
  const findingCount = typeof data.finding_count === 'number' && Number.isFinite(data.finding_count)
    ? Math.max(0, Math.floor(data.finding_count))
    : findings.length;
  return {
    target: typeof data.target === 'string' && data.target.trim() ? toPosix(data.target) : null,
    verdict,
    passed: verdict === 'pass' && blockingCount === 0,
    blocking_count: blockingCount,
    finding_count: findingCount,
    attempts,
    findings,
    bundle_hash: bundleHashOf(data),
    has_evidence_hash: typeof data.evidence_hash === 'string' && data.evidence_hash.trim() !== '',
  };
}

interface ReviewScan {
  section: ReviewsSection;
  byFile: Map<string, any>;
  byTarget: Map<string, any>;
}

function emptyReviewsSection(error?: string, policy?: ReturnType<typeof loadReviewPolicy>): ReviewsSection {
  return {
    available: !error,
    ...(error ? { error } : {}),
    directory: REVIEW_DIR_REL,
    total: 0,
    passed: 0,
    blocking: 0,
    invalidCount: 0,
    totalAttempts: 0,
    attemptsHistogram: { '1': 0, '2': 0, '3+': 0 },
    passRate: null,
    firstPassRate: null,
    totalFindings: 0,
    findingsByDimension: {},
    findingsBySeverity: {},
    withEvidenceHash: 0,
    bundleHashRecords: 0,
    uniqueBundleHashes: 0,
    integrity: emptyIntegrity(policy),
    records: [],
  };
}

function scanReviews(repoRoot: string): ReviewScan {
  const byFile = new Map<string, any>();
  const byTarget = new Map<string, any>();
  const dirAbs = path.join(repoRoot, '.sdlc', 'reviews');
  const policy = loadReviewPolicy(repoRoot);
  if (!fs.existsSync(dirAbs) || !fs.statSync(dirAbs).isDirectory()) {
    return { section: emptyReviewsSection(undefined, policy), byFile, byTarget };
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch (e: any) {
    return { section: emptyReviewsSection(`审查目录读取失败：${errorMessage(e)}`, policy), byFile, byTarget };
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));

  const section = emptyReviewsSection(undefined, policy);
  const dimensionCounts: Record<string, number> = {};
  const severityCounts: Record<string, number> = {};
  const bundleHashes = new Set<string>();
  let invalidCount = 0;
  let totalAttempts = 0;
  let firstPassCount = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
    const abs = path.join(dirAbs, entry.name);
    let raw = '';
    try {
      raw = fs.readFileSync(abs, 'utf8');
    } catch {
      invalidCount++;
      continue;
    }
    let data: any;
    try {
      data = JSON.parse(raw);
    } catch {
      invalidCount++;
      continue;
    }
    if (!isPlainObj(data)) {
      invalidCount++;
      continue;
    }
    byFile.set(entry.name, data);
    const derived = deriveReview(data);
    const ri = recordIntegrity(data);
    if (ri.has_session) section.integrity.sessionEvidence++;
    if (ri.session_isolated) section.integrity.sessionIsolated++;
    if (ri.standards_count > 0) section.integrity.standardsEvidence++;
    section.integrity.citedClauses += ri.standards_count;
    if (ri.verification_runs > 0) section.integrity.verificationRuns++;
    if (ri.has_manual_review) section.integrity.manualReview++;
    if (ri.has_coverage) section.integrity.coverageEvidence++;
    if (ri.chain_ok === true) section.integrity.chained++;
    else if (ri.chain_ok === false) section.integrity.chainBroken++;
    else section.integrity.unchained++;
    if (derived.target) {
      const key = derived.target.toLowerCase();
      if (!byTarget.has(key)) byTarget.set(key, data);
    }
    section.total++;
    if (derived.passed) section.passed++;
    if (derived.blocking_count > 0 || derived.verdict === 'revise') section.blocking++;
    section.totalFindings += derived.findings.length;
    totalAttempts += derived.attempts;
    if (derived.attempts <= 1) section.attemptsHistogram['1']++;
    else if (derived.attempts === 2) section.attemptsHistogram['2']++;
    else section.attemptsHistogram['3+']++;
    if (derived.passed && derived.attempts === 1) firstPassCount++;
    if (derived.bundle_hash) {
      section.bundleHashRecords++;
      bundleHashes.add(derived.bundle_hash);
    }
    if (derived.has_evidence_hash) section.withEvidenceHash++;
    for (const f of derived.findings) {
      const dim = typeof f.dimension === 'string' && f.dimension.trim() ? f.dimension.trim() : 'unspecified';
      const sev = typeof f.severity === 'string' && f.severity.trim() ? f.severity.trim() : 'unspecified';
      dimensionCounts[dim] = (dimensionCounts[dim] || 0) + 1;
      severityCounts[sev] = (severityCounts[sev] || 0) + 1;
    }
    section.records.push({
      file: entry.name,
      target: derived.target,
      verdict: derived.verdict,
      passed: derived.passed,
      blocking_count: derived.blocking_count,
      finding_count: derived.finding_count,
      attempts: derived.attempts,
      bundle_hash: derived.bundle_hash,
      has_evidence_hash: derived.has_evidence_hash,
      has_session: ri.has_session,
      session_isolated: ri.session_isolated,
      standards_count: ri.standards_count,
      verification_runs: ri.verification_runs,
      has_manual_review: ri.has_manual_review,
      has_coverage: ri.has_coverage,
      chain_ok: ri.chain_ok,
    });
  }

  section.invalidCount = invalidCount;
  section.totalAttempts = totalAttempts;
  section.passRate = section.total > 0 ? section.passed / section.total : null;
  section.firstPassRate = section.total > 0 ? firstPassCount / section.total : null;
  section.findingsByDimension = sortRecord(dimensionCounts);
  section.findingsBySeverity = sortRecord(severityCounts);
  section.uniqueBundleHashes = bundleHashes.size;
  section.integrity.averageCitedClauses = section.total > 0
    ? Number((section.integrity.citedClauses / section.total).toFixed(2))
    : null;
  return { section, byFile, byTarget };
}

function emptyTasksSection(error?: string): TasksSection {
  return {
    available: !error,
    ...(error ? { error } : {}),
    count: 0,
    averageGeneratedBytes: 0,
    maxGeneratedBytes: 0,
    over64KB: 0,
    over200KB: 0,
    perTask: [],
  };
}

function collectTasks(ctx: RepoContext): TasksSection {
  try {
    const taskDocs: Doc[] = ctx.docs
      .filter((d) => d && d.type === 'TASK' && !d.unrecognized)
      .sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
    const perTask: TaskReportItem[] = [];
    for (const t of taskDocs) {
      let generatedBytes = 0;
      let taskError: string | undefined;
      let bytesBySource: Record<string, number> | undefined;
      let coverageComplete: boolean | null | undefined;
      try {
        const dp = computeTaskDocpack(t, ctx);
        generatedBytes = Buffer.byteLength(renderGeneratedRegion(dp), 'utf8');
        if (dp.context_bytes_by_source) bytesBySource = dp.context_bytes_by_source;
        if (dp.coverage) coverageComplete = dp.coverage.complete;
        if (dp.parseErrors.length > 0) {
          taskError = `切片解析存在 ${dp.parseErrors.length} 个问题，generatedBytes 基于当前可解析切片`;

        }
      } catch (e: any) {
        const parsed = parseGeneratedBlocks(t.raw || '');
        generatedBytes = parsed.found ? Buffer.byteLength(parsed.region, 'utf8') : 0;
        taskError = `任务包切片计算失败，已回退为生成区文本体积：${errorMessage(e)}`;
      }
      let maxSourceCode: string | null = null;
      let maxSourceKB: number | null = null;
      if (bytesBySource) {
        let best: { code: string; bytes: number } | null = null;
        for (const [code, bytes] of Object.entries(bytesBySource)) {
          if (!best || bytes > best.bytes) best = { code, bytes };
        }
        if (best) {
          maxSourceCode = best.code;
          maxSourceKB = Number((best.bytes / 1024).toFixed(1));
        }
      }
      const totalBytes = Buffer.byteLength(t.raw || '', 'utf8');
      const sizeWarning = generatedBytes > REPORT_SOFT_GENERATED_BYTES
        ? `生成区 ${(generatedBytes / 1024).toFixed(0)}KB 超过建议上限 ${REPORT_SOFT_GENERATED_BYTES / 1024}KB${maxSourceCode ? `（最大来源 ${maxSourceCode} ${maxSourceKB}KB）` : ''}：请收窄 §2 需读章节/过滤范围或拆分任务`
        : null;
      perTask.push({
        code: t.code || null,
        file: t.relPath,
        generatedBytes,
        totalBytes,
        sizeWarning,
        ...(bytesBySource ? { contextBytesBySource: bytesBySource } : {}),
        ...(maxSourceCode ? { maxSourceCode, maxSourceKB } : {}),
        ...(coverageComplete !== undefined ? { coverageComplete } : {}),
        ...(taskError ? { error: taskError } : {}),
      });
    }
    const count = perTask.length;
    const sum = perTask.reduce((acc, item) => acc + item.generatedBytes, 0);
    const max = perTask.reduce((acc, item) => Math.max(acc, item.generatedBytes), 0);
    const overBudget = perTask.filter((item) => item.generatedBytes > REPORT_SOFT_GENERATED_BYTES).length;
    return {
      available: true,
      count,
      averageGeneratedBytes: count > 0 ? Math.round(sum / count) : 0,
      maxGeneratedBytes: max,
      over64KB: overBudget,
      over200KB: overBudget,
      perTask,
    };
  } catch (e: any) {
    return emptyTasksSection(`TASK 体积统计失败：${errorMessage(e)}`);
  }
}

function emptyDeliveriesSection(error?: string): DeliveriesSection {
  return {
    available: !error,
    ...(error ? { error } : {}),
    count: 0,
    reviewedPassed: 0,
    withEvidenceHash: 0,
    withPlan: 0,
    perDelivery: [],
  };
}

function findDeliveryReview(doc: Doc, scan: ReviewScan): { file: string; data: any } | null {
  const key = `${sha256Hex(toPosix(doc.relPath)).slice(0, 16)}.json`;
  if (scan.byFile.has(key)) return { file: key, data: scan.byFile.get(key) };
  const norm = toPosix(doc.relPath).toLowerCase();
  for (const [file, data] of scan.byFile.entries()) {
    if (typeof data.target === 'string' && toPosix(data.target).toLowerCase() === norm) {
      return { file, data };
    }
  }
  return null;
}

function collectDeliveries(repoRoot: string, ctx: RepoContext, scan: ReviewScan): DeliveriesSection {
  try {
    const docs = ctx.docs
      .filter((d) => d && d.type === 'DELIVERY' && !d.unrecognized)
      .sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
    const perDelivery: DeliveryReportItem[] = [];
    for (const doc of docs) {
      const task = deliveryTaskCode(doc);
      const plan = task ? readTaskPlan(repoRoot, task) : null;
      const review = findDeliveryReview(doc, scan);
      const derived = review ? deriveReview(review.data) : null;
      perDelivery.push({
        code: doc.code || null,
        file: doc.relPath,
        task,
        reviewFile: review ? `${REVIEW_DIR_REL}/${review.file}` : null,
        reviewedPassed: Boolean(derived && derived.passed),
        hasEvidenceHash: Boolean(derived && derived.has_evidence_hash),
        planExists: Boolean(plan && plan.exists),
        planPath: plan ? plan.planRel : null,
      });
    }
    return {
      available: true,
      count: perDelivery.length,
      reviewedPassed: perDelivery.filter((x) => x.reviewedPassed).length,
      withEvidenceHash: perDelivery.filter((x) => x.hasEvidenceHash).length,
      withPlan: perDelivery.filter((x) => x.planExists).length,
      perDelivery,
    };
  } catch (e: any) {
    return emptyDeliveriesSection(`DELIVERY 统计失败：${errorMessage(e)}`);
  }
}

function emptyDocumentsSection(error?: string): DocumentsSection {
  return {
    available: !error,
    ...(error ? { error } : {}),
    total: 0,
    unrecognized: 0,
    byType: {},
    cr: 0,
    tr: 0,
    bug: 0,
  };
}

function collectDocuments(ctx: RepoContext): DocumentsSection {
  try {
    const counts: Record<string, number> = {};
    let total = 0;
    let unrecognized = 0;
    for (const d of ctx.docs) {
      if (!d) continue;
      if (d.unrecognized || !d.type || !Object.prototype.hasOwnProperty.call(DOC_TYPES, d.type)) {
        unrecognized++;
        continue;
      }
      counts[d.type] = (counts[d.type] || 0) + 1;
      total++;
    }
    const byType = sortRecord(counts);
    return {
      available: true,
      total,
      unrecognized,
      byType,
      cr: byType.CR || 0,
      tr: byType.TR || 0,
      bug: byType.BUG || 0,
    };
  } catch (e: any) {
    return emptyDocumentsSection(`文档统计失败：${errorMessage(e)}`);
  }
}

function collectEvals(repoRoot: string): EvalsSection {
  const abs = path.join(repoRoot, '.sdlc', 'evals', 'summary.json');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { available: false, path: EVAL_SUMMARY_REL, reason: '文件不存在' };
  }
  try {
    const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
    if (!isPlainObj(data) || data.schema_version !== 'eval-report/v1') {
      return { available: false, path: EVAL_SUMMARY_REL, reason: '不是 eval-report/v1 报告' };
    }
    const summary = isPlainObj(data.summary) ? data.summary : null;
    const passRate = typeof data.passRate === 'number' && Number.isFinite(data.passRate)
      ? data.passRate
      : (summary && typeof summary.passRate === 'number' && Number.isFinite(summary.passRate) ? summary.passRate : null);
    const ok = summary && typeof summary.ok === 'boolean' ? summary.ok : null;
    return {
      available: true,
      path: EVAL_SUMMARY_REL,
      schema_version: 'eval-report/v1',
      passRate,
      ok,
      generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : null,
      summary,
    };
  } catch (e: any) {
    return { available: false, path: EVAL_SUMMARY_REL, reason: `JSON 解析失败：${errorMessage(e)}` };
  }
}

function buildSummary(
  reviews: ReviewsSection,
  tasks: TasksSection,
  deliveries: DeliveriesSection,
  documents: DocumentsSection,
  evals: EvalsSection,
): ReportSummary {
  return {
    reviews: {
      total: reviews.total,
      passed: reviews.passed,
      blocking: reviews.blocking,
      invalidCount: reviews.invalidCount,
      totalAttempts: reviews.totalAttempts,
      passRate: reviews.passRate,
      firstPassRate: reviews.firstPassRate,
      findingCount: reviews.totalFindings,
      findingsByDimension: reviews.findingsByDimension,
      findingsBySeverity: reviews.findingsBySeverity,
      withEvidenceHash: reviews.withEvidenceHash,
      bundleHashRecords: reviews.bundleHashRecords,
      integrity: reviews.integrity,
    },
    tasks: {
      available: tasks.available,
      count: tasks.count,
      averageGeneratedBytes: tasks.averageGeneratedBytes,
      maxGeneratedBytes: tasks.maxGeneratedBytes,
      over64KB: tasks.over64KB,
      over200KB: tasks.over200KB,
    },
    deliveries: {
      count: deliveries.count,
      reviewedPassed: deliveries.reviewedPassed,
      withEvidenceHash: deliveries.withEvidenceHash,
      withPlan: deliveries.withPlan,
    },
    documents: {
      total: documents.total,
      byType: documents.byType,
      cr: documents.cr,
      tr: documents.tr,
      bug: documents.bug,
    },
    evals: {
      available: evals.available,
      schema_version: evals.schema_version || null,
      passRate: evals.passRate === undefined ? null : evals.passRate,
      ok: evals.ok === undefined ? null : evals.ok,
    },
  };
}

export function runReport(opts: ReportOptions): ReportOutput {
  const startMs = Date.now();
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  if (!fs.existsSync(repoRoot) || !fs.statSync(repoRoot).isDirectory()) {
    const message = `项目根目录不存在或不是目录：${repoRoot}`;
    return {
      ok: false,
      exitCode: 2,
      command: 'report',
      readOnly: true,
      repoRoot,
      rule_id: 'GATE-ENV-NO-DOCS',
      message,
      findings: [finding('GATE-ENV-NO-DOCS', 'report', 1, message)],
      durationMs: Date.now() - startMs,
    };
  }
  try {
    let ctx: RepoContext | null = null;
    let ctxError: string | null = null;
    try {
      ctx = buildRepoContext({ repoRoot, cwd });
    } catch (e: any) {
      ctxError = errorMessage(e);
    }
    const scan = scanReviews(repoRoot);
    const reviews = scan.section;
    const tasks = ctx ? collectTasks(ctx) : emptyTasksSection(`仓库上下文构建失败：${ctxError}`);
    const deliveries = ctx ? collectDeliveries(repoRoot, ctx, scan) : emptyDeliveriesSection(`仓库上下文构建失败：${ctxError}`);
    const documents = ctx ? collectDocuments(ctx) : emptyDocumentsSection(`仓库上下文构建失败：${ctxError}`);
    const evals = collectEvals(repoRoot);
    const summary = buildSummary(reviews, tasks, deliveries, documents, evals);
    return {
      ok: true,
      exitCode: 0,
      command: 'report',
      readOnly: true,
      repoRoot,
      durationMs: Date.now() - startMs,
      findings: [],
      reviews,
      tasks,
      deliveries,
      documents,
      evals,
      summary,
    };
  } catch (e: any) {
    const message = `report 聚合异常：${errorMessage(e)}`;
    return {
      ok: false,
      exitCode: 2,
      command: 'report',
      readOnly: true,
      repoRoot,
      rule_id: 'GATE-ENV-INTERNAL',
      message,
      findings: [finding('GATE-ENV-INTERNAL', 'report', 1, message)],
      durationMs: Date.now() - startMs,
    };
  }
}

function fmtRate(v: number | null): string {
  return v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`;
}

export function formatReportText(res: ReportResult): string {
  const lines: string[] = [];
  const r = res.reviews;
  const t = res.tasks;
  const d = res.deliveries;
  const docs = res.documents;
  lines.push(`[sdlc-gate] report（只读观测）: ok=${res.ok} exitCode=${res.exitCode} duration=${res.durationMs}ms`);
  lines.push(`reviews: total=${r.total} passed=${r.passed} blocking=${r.blocking} invalid=${r.invalidCount} attempts=${r.totalAttempts} (1:${r.attemptsHistogram['1']}, 2:${r.attemptsHistogram['2']}, 3+:${r.attemptsHistogram['3+']}) passRate=${fmtRate(r.passRate)} firstPassRate=${fmtRate(r.firstPassRate)} bundleHashRecords=${r.bundleHashRecords} evidenceHashRecords=${r.withEvidenceHash}`);
  lines.push(`findings: total=${r.totalFindings} byDimension=${JSON.stringify(r.findingsByDimension)} bySeverity=${JSON.stringify(r.findingsBySeverity)}`);
  const ig = r.integrity;
  lines.push(`integrity: policy=${ig.policySource}(sessionIsolation=${ig.sessionIsolation}, standards=${ig.requireStandardsEvidence}, verificationRuns=${ig.requireVerificationRuns}, manualReview=${ig.requireManualReview}, junitMetadata=${ig.junitMetadata}) sessionEvidence=${ig.sessionEvidence}/${r.total} sessionIsolated=${ig.sessionIsolated} standardsEvidence=${ig.standardsEvidence} citedClauses=${ig.citedClauses} avgCitedClauses=${ig.averageCitedClauses ?? 'n/a'} verificationRuns=${ig.verificationRuns} manualReview=${ig.manualReview} coverageEvidence=${ig.coverageEvidence} chained=${ig.chained} chainBroken=${ig.chainBroken} unchained=${ig.unchained}${ig.policyWarnings.length ? ` warnings=${JSON.stringify(ig.policyWarnings)}` : ''}`);
  lines.push(`tasks: available=${t.available} count=${t.count} averageGeneratedBytes=${t.averageGeneratedBytes} maxGeneratedBytes=${t.maxGeneratedBytes} over64KB=${t.over64KB} over200KB=${t.over200KB}${t.error ? ` error=${t.error}` : ''}`);
  lines.push(`deliveries: count=${d.count} reviewedPassed=${d.reviewedPassed} withEvidenceHash=${d.withEvidenceHash} withPlan=${d.withPlan}${d.error ? ` error=${d.error}` : ''}`);
  lines.push(`documents: total=${docs.total} cr=${docs.cr} tr=${docs.tr} bug=${docs.bug} byType=${JSON.stringify(docs.byType)}${docs.error ? ` error=${docs.error}` : ''}`);
  lines.push(`evals: available=${res.evals.available}${res.evals.available ? ` passRate=${fmtRate(res.evals.passRate === undefined ? null : res.evals.passRate)}` : (res.evals.reason ? ` reason=${res.evals.reason}` : '')}`);
  return lines.join('\n') + '\n';
}
