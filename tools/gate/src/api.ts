/**
 * 程序化 API 入口（仅供测试、评测与仓库内工具以进程内方式调用）。
 * CLI 二进制入口为 ./cli.ts（自动执行 main），本文件绝不自动执行 CLI。
 */
export { runGate, resolveRepoRoot, lintDocs, buildGateResult, finalizeFindings, exitCodeForFindings } from './engine';
export { buildRepoContext, classifyType, parseDocFromRaw, renderDocWithFrontmatter, validateConstitution } from './doc-model';
export {
  computeTaskDocpack, refreshOrBuildTask, runTaskSliceRule, runTaskWriteScopeRule,
  renderGeneratedRegion, parseGeneratedBlocks, normalizeSliceFilter, sliceFiltersEqual, parseSectionSelectors
} from './docpack';
export {
  runTraceRules, validateJunitEvidenceXml, parseJUnitXml, scanXmlDocument, junitBadTags,
  validateJunitSource, resolveJunitFiles
} from './rules/trace';
export {
  runReviewPack, runReviewSubmit, inspectStoredReview, validateCriticReport,
  reportTemplateFor, reviewResultPath, REVIEW_CONTRACT
} from './review';
export { stageCheck } from './stage';
export { validateOpenApi31 } from './openapi';
export { runLintRules } from './rules/lint';
export { runApiRules } from './rules/api';
export { runDbRules } from './rules/db';
export { runSecretScanRules, runMcpIsolationRules } from './rules/sec';
export { runReqLayeringRules } from './rules/req-layering';
export { runReadabilityRules } from './rules/readability';
export {
  META, RULE_MAP, RULES, ID_PATTERNS, API_CONTRACT, DB_CONTRACT, UIUX,
  FUZZY_WORDS, PHASES, READABILITY, MATRIX_CONTRACT
} from './contracts';
