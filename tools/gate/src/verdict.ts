import { RUBRICS } from './contracts';

export interface ReviewItem {
  rule_id: string;
  subject_id: string;
  verdict: 'pass' | 'fail' | 'unknown';
  evidence: Array<{ file: string; anchor: string }>;
  reason: string;
  severity: 'P0' | 'P1' | 'P2';
  exception_id?: string;
}

export interface ReviewResultInput {
  review_id: string;
  target_code: string;
  target_content_sha256: string;
  review_mode: 'independent' | 'self-review';
  reviewer_agent_model: string;
  items: ReviewItem[];
  verdict_summary?: string;
  reviewed_rubrics?: string[];
  exception_ids?: string[];
}

export function isValidReviewItemShape(it: any): string | null {
  if (!it || typeof it !== 'object') return 'item 不是对象';
  if (typeof it.rule_id !== 'string' || !it.rule_id) return 'rule_id 缺失';
  if (typeof it.subject_id !== 'string' || !it.subject_id) return 'subject_id 缺失';
  if (!['pass', 'fail', 'unknown'].includes(it.verdict)) return `verdict 非法（只允许 pass/fail/unknown）：${it.verdict}`;
  if (!Array.isArray(it.evidence)) return 'evidence 必须是数组';
  if (it.verdict !== 'pass' && it.evidence.length === 0) return `verdict=${it.verdict} 时 evidence 不能为空`;
  for (const ev of it.evidence) {
    if (!ev || typeof ev.file !== 'string' || !ev.file || typeof ev.anchor !== 'string') return 'evidence 项必须含非空 file 与 anchor';
  }
  if (typeof it.reason !== 'string' || !it.reason.trim()) return 'reason 必须为非空说明';
  if (!['P0', 'P1', 'P2'].includes(it.severity)) return `severity 非法：${it.severity}`;
  return null;
}

export function validateReviewResultShape(data: any): string[] {
  const errs: string[] = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['评审结果不是 JSON 对象'];
  for (const k of ['review_id', 'target_code', 'target_content_sha256', 'reviewer_agent_model']) {
    if (typeof data[k] !== 'string' || !data[k].trim()) errs.push(`缺少非空字段 ${k}`);
  }
  if (!['independent', 'self-review'].includes(data.review_mode)) errs.push('review_mode 必须为 independent 或 self-review');
  if (!Array.isArray(data.items)) errs.push('items 必须是数组');
  else {
    data.items.forEach((it: any, idx: number) => {
      const e = isValidReviewItemShape(it);
      if (e) errs.push(`items[${idx}]: ${e}`);
    });
  }
  if (data.reviewed_rubrics !== undefined) {
    if (!Array.isArray(data.reviewed_rubrics) || data.reviewed_rubrics.some((r: any) => typeof r !== 'string')) {
      errs.push('reviewed_rubrics 若存在必须为字符串数组');
    }
  }
  return errs;
}

export const ALLOWED_RUBRIC_IDS = new Set<string>([
  ...RUBRICS.map((r: any) => r.id),
  'SEM-ROLE-REGISTRY'
]);

export function checkRubricCoverage(data: ReviewResultInput): string[] {
  const covered = new Set<string>();
  for (const r of data.reviewed_rubrics || []) covered.add(r);
  for (const it of data.items) if (ALLOWED_RUBRIC_IDS.has(it.rule_id)) covered.add(it.rule_id);
  const missing: string[] = [];
  for (const r of RUBRICS as any[]) {
    if (!covered.has(r.id)) missing.push(r.id);
  }
  return missing;
}

// verdict_summary computed ONLY by script (never trust model's field):
// - any P0 fail OR any unknown -> fail (不通过)
// - P1 fail allowed as 有条件通过 ONLY when every P1 fail has an approved valid exception_id (checked by caller via isExceptionValid)
export function computeVerdictFromItems(
  items: ReviewItem[],
  isExceptionApproved: (id: string) => boolean
): { verdict_summary: 'pass' | 'fail'; review_decision: '通过' | '有条件通过' | '不通过'; exceptionIds: string[]; reasons: string[] } {
  const reasons: string[] = [];
  let hasP0Fail = false;
  let hasUnknown = false;
  let hasFail = false;
  const unexcusedP1: string[] = [];
  const exceptionIds = new Set<string>();

  for (const it of items) {
    if (it.verdict === 'unknown') {
      hasUnknown = true;
      reasons.push(`未决(unknown)项 ${it.rule_id}/${it.subject_id} 阻断签发`);
    }
    if (it.verdict === 'fail') {
      hasFail = true;
      if (it.severity === 'P0') {
        hasP0Fail = true;
        reasons.push(`P0 fail: ${it.rule_id}/${it.subject_id} — ${it.reason}`);
      } else if (it.severity === 'P1') {
        const ex = String(it.exception_id || '').trim();
        if (ex && isExceptionApproved(ex)) exceptionIds.add(ex);
        else unexcusedP1.push(`${it.rule_id}/${it.subject_id}`);
      }
    }
  }

  for (const s of unexcusedP1) reasons.push(`P1 fail 缺少有效已批准例外登记：${s}`);

  if (hasUnknown || hasP0Fail || unexcusedP1.length > 0) {
    return { verdict_summary: 'fail', review_decision: '不通过', exceptionIds: Array.from(exceptionIds), reasons };
  }
  if (hasFail) {
    return { verdict_summary: 'fail', review_decision: '有条件通过', exceptionIds: Array.from(exceptionIds), reasons };
  }
  return { verdict_summary: 'pass', review_decision: '通过', exceptionIds: [], reasons: [] };
}
