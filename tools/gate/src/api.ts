/**
 * 程序化 API 入口（仅供测试、评测与仓库内工具以进程内方式调用，不打包进下游 kit）。
 * CLI 二进制入口为 ./cli.ts（自动执行 main），本文件绝不自动执行 CLI。
 */
export { runGate, resolveRepoRoot } from './engine';
export { buildRepoContext, parseDocFromRaw, renderDocWithFrontmatter, validateConstitution, isExceptionValid } from './doc-model';
export { buildContext } from './context';
export { buildReviewPack, submitReview, approveDocument, stripSelfDefenseSections } from './review';
export { runMigrate } from './migrate';
export { buildInventory, buildDependencyIndex, syncStandards, runCheckDiff, computeMetrics, wilsonInterval, computeBaselineSha } from './gov-tools';
export { computeTaskDocpack, refreshOrBuildTask } from './docpack';
export { validateOpenApi31 } from './openapi';
export { META, RULE_MAP, ID_PATTERNS, STATUS, ROLES_CONTRACT, RUBRICS, RULES, API_CONTRACT, DB_CONTRACT, UIUX, FUZZY_WORDS, PERMISSIONS, PHASES, READABILITY, REVIEW_CONTRACT } from './contracts';
export { runReviewSelf, prepareReview, submitOrchestratedReview, generateReviewCard, reviewCardPayload, reviewCardSign, checkOrchestratedApproval, markReviewStateApproved } from './review-orchestrator';
export { getRunnerCapability } from './runners';
export { stageCheck, createHandoff, verifyHandoffs, convergeCheck, recordGateOutcome, retryStatus, reflowSlaReport, gateFailuresPath } from './rules/workflow';
export { computeReworkMetrics, freezeBaseline, wilsonUpper, requiredHandoffsForZeroEvent, appendReworkEvent, reworkEventsPath } from './metrics/rework';
export { computeCrImpact, runCrGateRules, runScopeGateRules, runTaskBlockedByRule, escapeAttributionIssues, isProtectedGovernancePath } from './rules/exec';
export { parseJUnitProvenance, evaluateJunitProvenance, runTraceRules, parseJUnitXml, validateJunitEvidenceXml, scanXmlDocument, junitBadTags } from './rules/trace';
export { inspectJunitEvidence } from './rules/evidence';
export { buildApprovalPayload, verifyApprovalSignature, detectAgentSigningEnvironment } from './approval-signature';
export { appendAuditEvent, verifyAuditLog, exportAuditLog, pushAuditLog } from './audit';
export { createException, listExceptions, verifyExceptions, isExceptionUsable, buildExceptionPayload, validateExceptionRecord } from './exceptions';
export { authorizeSkillStart, resolveActor, loadActors, strictActorsEnabled, leaseFingerprint, checkLeaseForExec, findLeaseIssuanceAudit, organizationObligationsForType } from './rules/role-access';
export { runReadabilityRules } from './rules/readability';
export { getReviewStatus } from './review-orchestrator';
export { validateOrchestratedState, buildReviewCardPayload, reviewCardPayloadSha256 } from './review-chain';
