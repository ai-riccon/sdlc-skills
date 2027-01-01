import fs from 'node:fs';
import path from 'node:path';
import { RULE_MAP } from './contracts';
import { buildRepoContext, Doc, isGovernedRelPath, RepoContext } from './doc-model';
import { finding } from './finding';
import type { Finding, GateResult } from './types';
import { runLintRules } from './rules/lint';
import { runTraceRules, validateJunitSource } from './rules/trace';
import { runApiRules } from './rules/api';
import { runDbRules } from './rules/db';
import { runMcpIsolationRules, runSecretScanRules } from './rules/sec';
import { runReqLayeringRules } from './rules/req-layering';
import { runReadabilityRules } from './rules/readability';
import { runLineageRules } from './rules/lineage';
import { runTasklistRules } from './rules/tasklist';
import { runTaskSliceRule, runTaskWriteScopeRule } from './docpack';
import { describeBaseline, getBaselineChanges } from './git-baseline';
import { matchesAnyGlob, taskDocScope, taskWriteScope } from './evidence';

export interface EngineOptions {
  repoRoot: string;
  cwd?: string;
  paths?: string[];
  command?: 'lint' | 'trace';
  openapi?: string;
  junit?: string;
}

export interface LintDocsOptions {
  openapi?: string;
  junit?: string;
  explicitPaths?: string[];
  scanDesignDir?: boolean;
  scanSqlDirs?: boolean;
}

const ENV_EXIT2_RULES = new Set(['GATE-ENV-NO-DOCS', 'GATE-ENV-UNRECOGNIZED', 'GATE-ARGS-UNKNOWN']);

export function resolveRepoRoot(start: string): string | null {
  let cur = path.resolve(start);
  for (let i = 0; i < 30; i++) {
    if (fs.existsSync(path.join(cur, 'docs', '00-governance')) || fs.existsSync(path.join(cur, '.git'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

export function finalizeFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const dedup: Finding[] = [];
  for (const f of findings) {
    const key = `${f.rule_id}|${f.file}|${f.line}|${f.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    dedup.push(f);
  }
  dedup.sort((a, b) => a.file.localeCompare(b.file, 'en') || a.line - b.line || a.rule_id.localeCompare(b.rule_id, 'en'));
  return dedup;
}

export function exitCodeForFindings(findings: Finding[]): number {
  const errors = findings.filter(f => f.severity === 'error');
  if (errors.length === 0) return 0;
  if (errors.some(f => ENV_EXIT2_RULES.has(f.rule_id) || RULE_MAP.get(f.rule_id)?.exitCode === 2)) return 2;
  return 1;
}

export function buildGateResult(command: string, repoRoot: string, findings: Finding[], checkedFiles: string[], startMs: number, extra?: Record<string, unknown>): GateResult {
  const dedup = finalizeFindings(findings);
  const exitCode = exitCodeForFindings(dedup);
  return {
    ok: exitCode === 0,
    exitCode,
    command,
    checkedCount: checkedFiles.length,
    files: checkedFiles,
    findings: dedup,
    durationMs: Date.now() - startMs,
    extra: { repoRoot, ...(extra || {}) },
  };
}

function activeTaskScopeGlobs(ctx: RepoContext): string[] {
  const globs: string[] = [];
  for (const t of ctx.docs) {
    if (!t || t.unrecognized || t.type !== 'TASK' || !t.spec) continue;
    globs.push(...taskWriteScope(t), ...taskDocScope(t));
  }
  return globs;
}

function isDeclaredByActiveTaskScope(ctx: RepoContext, relPath: string, scopeGlobs?: string[]): boolean {
  const globs = scopeGlobs ?? activeTaskScopeGlobs(ctx);
  return globs.length > 0 && matchesAnyGlob(relPath, globs);
}

export function lintDocs(ctx: RepoContext, docs: Doc[], opts: LintDocsOptions = {}): Finding[] {
  const findings: Finding[] = [];
  const scopeGlobs = activeTaskScopeGlobs(ctx);
  const taskDeclaredAuxDocs: Doc[] = [];
  for (const d of docs) {
    if (d.unrecognized && isGovernedRelPath(d.relPath) && !d.spec) {
      if (isDeclaredByActiveTaskScope(ctx, d.relPath, scopeGlobs)) {
        taskDeclaredAuxDocs.push(d);
        continue;
      }
      findings.push(finding('LINT-TYPE-UNRECOGNIZED', d, 1, `受治理目录内文档无法归类到 22 类文档契约：${d.relPath}（请按契约命名/落位并补齐 frontmatter）`));
    }
  }
  const recognized = docs.filter(d => !d.unrecognized && d.type && d.spec);
  findings.push(...runLintRules(ctx, recognized));
  const taskDocs = recognized.filter(d => d.type === 'TASK');
  findings.push(...runTaskWriteScopeRule(ctx, taskDocs));
  findings.push(...runTaskSliceRule(ctx, taskDocs));
  findings.push(...runApiRules(ctx, {
    openapi: opts.openapi,
    explicitPaths: opts.explicitPaths,
    docs: recognized,
    scanDesignDir: opts.scanDesignDir ?? true,
  }));
  findings.push(...runDbRules(ctx, {
    explicitPaths: opts.explicitPaths,
    docs: recognized,
    scanSqlDirs: opts.scanSqlDirs ?? !ctx.explicitPathsGiven,
  }));
  findings.push(...runSecretScanRules(ctx, { docs: [...recognized, ...taskDeclaredAuxDocs] }));
  findings.push(...runMcpIsolationRules(ctx, { docs: recognized }));
  findings.push(...runReqLayeringRules(ctx, { docs: recognized }));
  findings.push(...runReadabilityRules(ctx, recognized));
  findings.push(...runLineageRules(ctx, recognized));
  findings.push(...runTasklistRules(ctx, recognized));
  if (opts.junit) {
    findings.push(...validateJunitSource(ctx, opts.junit, recognized[0] || 'docs').findings);
  }
  return findings;
}

export function runGate(opts: EngineOptions): GateResult {
  const startMs = Date.now();
  const command = opts.command || 'lint';
  const repoRoot = path.resolve(opts.repoRoot);
  if (!fs.existsSync(repoRoot)) {
    return buildGateResult(command, repoRoot, [
      finding('GATE-ENV-NO-DOCS', 'docs', 1, `项目根目录不存在：${repoRoot}`),
    ], [], startMs);
  }
  const ctx = buildRepoContext({ repoRoot, cwd: opts.cwd, paths: opts.paths });
  if (ctx.missingPaths.length > 0) {
    return buildGateResult(command, repoRoot, ctx.missingPaths.map(p =>
      finding('GATE-ENV-NO-DOCS', p, 1, `显式指定的检查路径不存在：${p}`),
    ), [], startMs);
  }
  if (ctx.explicitPathsGiven && ctx.targetDocs.length === 0) {
    return buildGateResult(command, repoRoot, [
      finding('GATE-ENV-NO-DOCS', (opts.paths && opts.paths[0]) || '.', 1, `显式指定路径未命中任何受检 Markdown 文档（跳过 templates/standards 后为 0 篇）：${(opts.paths || []).join(', ')}`),
    ], [], startMs);
  }
  if (!ctx.explicitPathsGiven && ctx.targetDocs.length === 0) {
    return buildGateResult(command, repoRoot, [
      finding('GATE-ENV-NO-DOCS', 'docs', 1, '默认扫描未发现任何受治理文档（请在已安装 kit 的项目根目录运行，或用 --path 显式指定文件）'),
    ], [], startMs);
  }
  if (ctx.explicitPathsGiven && ctx.targetDocs.every(d => d.unrecognized && !isDeclaredByActiveTaskScope(ctx, d.relPath))) {
    return buildGateResult(command, repoRoot, [
      finding('GATE-ENV-UNRECOGNIZED', ctx.targetDocs[0].relPath, 1, `显式指定的 ${ctx.targetDocs.length} 篇文档全部无法识别文档类型（不在 22 类模板契约内）`),
    ], [], startMs);
  }

  let findings: Finding[];
  if (command === 'trace') {
    findings = runTraceRules(ctx, { junit: opts.junit, docs: ctx.targetDocs, explicitPathsGiven: ctx.explicitPathsGiven });
    const recognized = ctx.targetDocs.filter(d => !d.unrecognized && d.type && d.spec);
    findings.push(...runLineageRules(ctx, recognized));
    findings.push(...runTasklistRules(ctx, recognized));
  } else {
    findings = lintDocs(ctx, ctx.targetDocs, {
      openapi: opts.openapi,
      junit: opts.junit,
      explicitPaths: opts.paths,
      scanDesignDir: !ctx.explicitPathsGiven,
      scanSqlDirs: !ctx.explicitPathsGiven,
    });
  }
  const baselineNotice = describeBaseline(getBaselineChanges(ctx));
  return buildGateResult(command, repoRoot, findings, ctx.targetDocs.map(d => d.relPath), startMs, {
    ...baselineNotice.baseline,
    notChecked: baselineNotice.notChecked,
  });
}
