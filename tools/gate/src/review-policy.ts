import fs from 'node:fs';
import path from 'node:path';

/**
 * 项目自有的 Critic 证据可信度策略（.sdlc/review-policy.json，install-kit 以 seed 策略创建、升级不覆盖）。
 * 门禁据此把“独立 Critic 会话隔离 / 规范条款核对 / 抽样复跑 / 人类复核 / JUnit 执行元数据”
 * 从声明式要求变成可机器校验的字段；缺失或非法时逐字段 fail-safe 回退内置默认值。
 */
export const REVIEW_POLICY_REL = '.sdlc/review-policy.json';

export type SessionIsolationMode = 'enforce' | 'off';
export type JunitMetadataMode = 'advisory' | 'required';

export interface ReviewPolicy {
  schema_version: number;
  sessionIsolation: SessionIsolationMode;
  requireStandardsEvidence: boolean;
  requireVerificationRuns: boolean;
  requireManualReview: boolean;
  junitMetadata: JunitMetadataMode;
  source: 'default' | 'file';
  warnings: string[];
}

export function defaultReviewPolicy(): ReviewPolicy {
  return {
    schema_version: 1,
    sessionIsolation: 'enforce',
    requireStandardsEvidence: true,
    requireVerificationRuns: true,
    requireManualReview: false,
    junitMetadata: 'advisory',
    source: 'default',
    warnings: [],
  };
}

function policyPath(repoRoot: string): string {
  return path.join(path.resolve(repoRoot), ...REVIEW_POLICY_REL.split('/'));
}

export function loadReviewPolicy(repoRoot: string): ReviewPolicy {
  const policy = defaultReviewPolicy();
  const abs = policyPath(repoRoot);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    policy.warnings.push(`未找到 ${REVIEW_POLICY_REL}：已按内置默认策略校验（会话隔离=enforce、规范证据=required、抽样复跑=required、人类复核=off、JUnit 元数据=advisory）`);
    return policy;
  }
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e: any) {
    policy.warnings.push(`${REVIEW_POLICY_REL} 无法解析（${e && e.message ? e.message : String(e)}）：已回退内置默认策略`);
    return policy;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    policy.warnings.push(`${REVIEW_POLICY_REL} 必须是 JSON 对象：已回退内置默认策略`);
    return policy;
  }
  policy.source = 'file';
  if (parsed.sessionIsolation === 'enforce' || parsed.sessionIsolation === 'off') {
    policy.sessionIsolation = parsed.sessionIsolation;
  } else if (parsed.sessionIsolation !== undefined) {
    policy.warnings.push(`sessionIsolation 非法（${String(parsed.sessionIsolation)}）：回退 ${policy.sessionIsolation}`);
  }
  for (const key of ['requireStandardsEvidence', 'requireVerificationRuns', 'requireManualReview'] as const) {
    if (typeof parsed[key] === 'boolean') {
      policy[key] = parsed[key];
    } else if (parsed[key] !== undefined) {
      policy.warnings.push(`${key} 必须为布尔值（实际=${String(parsed[key])}）：回退 ${policy[key]}`);
    }
  }
  if (parsed.junitMetadata === 'advisory' || parsed.junitMetadata === 'required') {
    policy.junitMetadata = parsed.junitMetadata;
  } else if (parsed.junitMetadata !== undefined) {
    policy.warnings.push(`junitMetadata 非法（${String(parsed.junitMetadata)}）：回退 ${policy.junitMetadata}`);
  }
  return policy;
}

/** 写入审查记录/报告的策略快照（不含 warnings 之外的动态信息） */
export function policySnapshot(policy: ReviewPolicy): Record<string, unknown> {
  return {
    source: policy.source,
    sessionIsolation: policy.sessionIsolation,
    requireStandardsEvidence: policy.requireStandardsEvidence,
    requireVerificationRuns: policy.requireVerificationRuns,
    requireManualReview: policy.requireManualReview,
    junitMetadata: policy.junitMetadata,
    warnings: [...policy.warnings],
  };
}
