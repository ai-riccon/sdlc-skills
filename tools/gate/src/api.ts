/**
 * 程序化 API 入口（仅供测试、评测与仓库内工具以进程内方式调用，不打包进下游 kit）。
 * CLI 二进制入口为 ./cli.ts（自动执行 main），本文件绝不自动执行 CLI。
 */
export { runGate, resolveRepoRoot } from './engine';
export { buildRepoContext, parseDocFromRaw, renderDocWithFrontmatter } from './doc-model';
export { buildContext } from './context';
export { buildReviewPack, submitReview, approveDocument, stripSelfDefenseSections } from './review';
export { runMigrate } from './migrate';
export { buildInventory, buildDependencyIndex, syncStandards, runCheckDiff, computeMetrics, wilsonInterval, computeBaselineSha } from './gov-tools';
export { computeTaskDocpack, refreshOrBuildTask } from './docpack';
export { validateOpenApi31 } from './openapi';
export { META, RULE_MAP, ID_PATTERNS, STATUS, ROLES_CONTRACT, RUBRICS, RULES, API_CONTRACT, DB_CONTRACT, UIUX, FUZZY_WORDS } from './contracts';
