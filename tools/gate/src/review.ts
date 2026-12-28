import fs from 'node:fs';
import path from 'node:path';
import reviewJson from '../../../contracts/review/review.json';
import { computeContentHash, sha256Hex, stripHashPrefix } from './normalize';
import { buildRepoContext, Doc, parseDocFromRaw } from './doc-model';
import { finding } from './finding';
import type { Finding } from './types';
import { atomicWriteText } from './docpack';

export const REVIEW_CONTRACT = reviewJson as any;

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

function loadTargetDoc(repoRoot: string, fileArg: string, cwd: string): { ctx: ReturnType<typeof buildRepoContext>; doc?: Doc; error?: { exitCode: number; rule_id: string; message: string; findings: Finding[] } } {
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
  mode?: 'initial' | 'recheck';
  review_budget?: any;
  previous_target_hash?: string;
  previous_findings?: any[];
  instructions?: string[];
  dimensions?: any[];
  severities?: string[];
  blocking_severities?: string[];
  report_schema?: any;
  report_template?: any;
  target_content?: string;
  rule_id?: string;
  message: string;
  findings: Finding[];
}

export function reportTemplateFor(targetRel: string, targetHash: string): any {
  return {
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

export function runReviewPack(opts: { repoRoot: string; file: string; cwd?: string; recheck?: boolean }): ReviewPackOutput {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  const loaded = loadTargetDoc(repoRoot, opts.file, cwd);
  if (loaded.error) {
    return { ok: false, exitCode: loaded.error.exitCode, command: 'review pack', rule_id: loaded.error.rule_id, message: loaded.error.message, findings: loaded.error.findings };
  }
  const doc = loaded.doc!;
  const targetHash = computeContentHash(doc.raw);
  const title = String(doc.frontmatter?.title || doc.parsed.allHeadings.find(h => h.level === 1)?.title || path.basename(doc.relPath));
  const mode: 'initial' | 'recheck' = opts.recheck ? 'recheck' : 'initial';
  const base = {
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
    report_template: reportTemplateFor(doc.relPath, targetHash),
    target_content: doc.raw,
  };
  if (!opts.recheck) {
    return {
      ...base,
      instructions: REVIEW_CONTRACT.instructions || [],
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
    instructions: [...(REVIEW_CONTRACT.instructions || []), recheckInstruction],
    message: `已生成复检材料（上一轮 ${previousFindings.length} 个阻断 finding）：${doc.relPath}`,
    findings: []
  };
}

export function validateCriticReport(report: any, doc: Doc, currentHash: string): { errors: string[]; blocking: any[]; expectedVerdict: 'pass' | 'revise' } {
  const errors: string[] = [];
  const schema = REVIEW_CONTRACT.reportSchema || {};
  const severities: string[] = REVIEW_CONTRACT.severities || [];
  const blockingSeverities: string[] = REVIEW_CONTRACT.blockingSeverities || [];
  const dimensionIds = (REVIEW_CONTRACT.dimensions || []).map((d: any) => String(d.id));
  const findingReq: string[] = schema.finding?.required || REVIEW_CONTRACT.findingRequiredFields || [];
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
  if (!(schema.verdictEnum || ['pass', 'revise']).includes(report.verdict)) {
    errors.push(`verdict 非法：${String(report.verdict)}（允许 ${(schema.verdictEnum || ['pass', 'revise']).join('/')}）`);
  }
  const findings = Array.isArray(report.findings) ? report.findings : null;
  if (!findings) errors.push('findings 必须为数组');
  const blocking: any[] = [];
  if (findings) {
    findings.forEach((f: any, idx: number) => {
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
    });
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
  rule_id?: string;
  message: string;
  findings: Finding[];
  review_findings?: any[];
}

export function runReviewSubmit(opts: { repoRoot: string; file: string; report: string; cwd?: string }): ReviewSubmitOutput {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  const loaded = loadTargetDoc(repoRoot, opts.file, cwd);
  if (loaded.error) {
    return { ok: false, exitCode: loaded.error.exitCode, command: 'review submit', rule_id: loaded.error.rule_id, message: loaded.error.message, findings: loaded.error.findings };
  }
  const doc = loaded.doc!;
  const currentHash = computeContentHash(doc.raw);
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
  const checked = validateCriticReport(parsed, doc, currentHash);
  if (checked.errors.length > 0) {
    const findings = checked.errors.map(msg => finding('REVIEW-SCHEMA-INVALID', doc.relPath, 1, msg));
    const message = `Critic 报告校验失败：${checked.errors.join('；')}`;
    return { ok: false, exitCode: 1, command: 'review submit', target: doc.relPath, target_hash: currentHash, rule_id: 'REVIEW-SCHEMA-INVALID', message, findings };
  }

  const resultAbs = reviewResultPath(repoRoot, doc.relPath);
  const resultRel = path.relative(repoRoot, resultAbs).replace(/\\/g, '/');
  const findingCount = Array.isArray(parsed.findings) ? parsed.findings.length : 0;
  const attempt: ReviewAttempt = {
    target_hash: currentHash,
    verdict: checked.expectedVerdict,
    blocking_count: checked.blocking.length,
    finding_count: findingCount
  };
  const attempts = [...previousCycleAttempts(repoRoot, doc.relPath), attempt];
  const stored = {
    schema_version: 'critic-result/v1',
    target: doc.relPath,
    target_hash: currentHash,
    verdict: checked.expectedVerdict,
    blocking_count: checked.blocking.length,
    finding_count: findingCount,
    findings: parsed.findings || [],
    attempts
  };
  atomicWriteText(resultAbs, JSON.stringify(stored, null, 2) + '\n');
  if (checked.blocking.length > 0) {
    const sample = checked.blocking.slice(0, 5).map((f: any) => `${f.severity}:${String(f.summary || '').slice(0, 80)}`).join('；');
    const message = `Critic 审查存在 ${checked.blocking.length} 个阻断 finding（${sample}）；修复后使用 review pack --recheck 复检`;
    const gateFinding = finding('REVIEW-BLOCKING-FINDINGS', doc.relPath, 1, message);
    return {
      ok: false, exitCode: 1, command: 'review submit',
      target: doc.relPath, target_hash: currentHash, verdict: checked.expectedVerdict,
      blocking_count: checked.blocking.length, finding_count: findingCount, attempt: attempts.length,
      result_path: resultRel, rule_id: 'REVIEW-BLOCKING-FINDINGS', message,
      findings: [gateFinding], review_findings: parsed.findings || []
    };
  }
  const message = `Critic 审查通过（无阻断 finding），结果已记录：${resultRel}`;
  return {
    ok: true, exitCode: 0, command: 'review submit',
    target: doc.relPath, target_hash: currentHash, verdict: checked.expectedVerdict,
    blocking_count: 0, finding_count: findingCount, attempt: attempts.length,
    result_path: resultRel, message, findings: [], review_findings: parsed.findings || []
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
  if (data.blocking_count > 0) {
    const msg = `Critic 审查结果包含 ${data.blocking_count} 个阻断 finding（${pathRel}）；必须修复后重新审查`;
    return { exists: true, pathRel, ok: false, blocking_count: data.blocking_count, findings: [finding('REVIEW-BLOCKING-FINDINGS', doc.relPath, 1, msg)], message: msg };
  }
  return { exists: true, pathRel, ok: true, findings: [], message: `Critic 审查结果通过（${pathRel}）` };
}
