import fs from 'node:fs';
import path from 'node:path';
import { META, RULE_MAP } from './contracts';
import { buildRepoContext, RepoContext } from './doc-model';
import { finding } from './finding';
import type { Finding, GateResult } from './types';
import { runLintRules } from './rules/lint';
import { runTraceRules } from './rules/trace';
import { runApiRules } from './rules/api';
import { runDbRules } from './rules/db';
import { runSecretScanRules, runMcpIsolationRules } from './rules/sec';
import { runReqLayeringRules } from './rules/req-layering';
import { runRoleRegistryRules } from './rules/roles';
import { runCrGateRules, runBranchGateRules, runScopeGateRules, runTaskBlockedByRule } from './rules/exec';
import { runTaskSliceRule, runUpstreamEffectiveRule } from './docpack';
import { runReadabilityRules } from './rules/readability';
import { checkLeaseForExec, strictActorsEnabled } from './rules/role-access';

export interface EngineOptions {
  repoRoot: string;
  cwd?: string;
  paths?: string[];
  command?: string;
  junit?: string;
  commit?: string;
  requireJunitProvenance?: boolean;
  requireCi?: boolean;
  openapi?: string;
  branch?: string;
  task?: string;
  base?: string;
  changedFiles?: string[];
  failOnWarn?: boolean;
  callerPackVersion?: string;
  skipKitLock?: boolean;
  requireKitManifest?: boolean;
  filesOverride?: Map<string, string>;
  rules?: string[];
  excludeRules?: string[];
  families?: string[];
  execAction?: string;
    run?: string;
    role?: string;
    actor?: string;
  reqLayerScanExplicitAny?: boolean;
}

const LINT_ONLY_RULES = new Set([
  'SEC-CRED-SCAN', 'SEC-MCP-ISOLATION', 'REQ-LAYERING-AST', 'SEM-ROLE-REGISTRY',
  'DB-LOGIC-DELETE', 'API-OPENAPI-PARSE', 'API-CONTRACT-MATCH', 'API-IF-IN-TD',
  'TASK-SLICE-SET-MATCH', 'EXEC-BRANCH-GATE', 'EXEC-CR-GATE',
]);
const TRACE_RULES = new Set([
  'TRACE-GRAPH-FIELDS-ONLY', 'TRACE-ORPHAN-MATRIX', 'TRACE-TR-RELEASE-STATE',
  'TRACE-COVERAGE-ALL-ITEMS', 'TRACE-COVERAGE-JUNIT',
  'TRACE-EVIDENCE-COMMIT-MISMATCH', 'TRACE-JUNIT-UNATTESTED',
]);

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

const FORCED_RULES = new Set(['GATE-ENV-NO-DOCS', 'GATE-ENV-UNRECOGNIZED', 'INSTALL-VERSION-LOCK']);
const VALID_EXEC_ACTIONS = new Set(['all', 'preflight', 'auto', 'cr', 'branch', 'scope', 'upstream']);
const E2E_ONLY_RULES = new Set(['EXEC-TASK-NOT-EFFECTIVE', 'EXEC-LEASE-REQUIRED', 'ROLE-UNAUTHORIZED-SKILL', 'ROLE-SIGNER-NOT-ALLOWED', 'REVIEW-SELF-NOT-INDEPENDENT', 'REVIEW-DISPATCH-REQUIRED', 'REVIEWER-ISOLATION-UNVERIFIED', 'REVIEW-RESULT-STALE', 'REVIEW-ROUND-LIMIT', 'DOC-FILLER-ZERO', 'DOC-READABILITY', 'FLOW-PHASE-GATE', 'FLOW-HANDOFF-STALE']);

function makeGateResult(command: string, repoRoot: string, findings: Finding[], checkedFiles: string[], startMs: number, opts?: EngineOptions, extra?: Record<string, unknown>): GateResult {
  // De-duplicate & sort deterministically
  const seen = new Set<string>();
  const dedup: Finding[] = [];
  for (const f of findings) {
    const key = `${f.rule_id}|${f.file}|${f.line}|${f.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    dedup.push(f);
  }
  dedup.sort((a, b) => a.file.localeCompare(b.file, 'en') || a.line - b.line || a.rule_id.localeCompare(b.rule_id, 'en'));

  // GATE-ENV-NO-DOCS / GATE-ENV-UNRECOGNIZED / INSTALL-VERSION-LOCK are never filterable:
  // --rules/--exclude-rules must not turn an environment/version-lock failure into a false green.
  const forced = dedup.filter(f => FORCED_RULES.has(f.rule_id));
  let filtered = dedup.filter(f => !FORCED_RULES.has(f.rule_id));
  if (opts?.rules && opts.rules.length > 0) {
    const allow = new Set(opts.rules);
    filtered = filtered.filter(f => allow.has(f.rule_id));
  }
  if (opts?.excludeRules && opts.excludeRules.length > 0) {
    const deny = new Set(opts.excludeRules);
    filtered = filtered.filter(f => !deny.has(f.rule_id));
  }
  filtered = [...forced, ...filtered];
  if (opts?.failOnWarn) {
    for (const f of filtered) if (f.severity === 'warning') f.severity = 'error';
  }
  const errorFindings = filtered.filter(f => f.severity === 'error');
  const exit2Rules = new Set(['GATE-ENV-NO-DOCS', 'GATE-ENV-UNRECOGNIZED', 'INSTALL-VERSION-LOCK']);
  let exitCode = 0;
  if (errorFindings.length > 0) {
    exitCode = errorFindings.some(f => exit2Rules.has(f.rule_id) || (RULE_MAP.get(f.rule_id)?.exitCode === 2)) ? 2 : 1;
  }
  return {
    ok: exitCode === 0,
    exitCode,
    command,
    checkedCount: checkedFiles.length,
    files: checkedFiles,
    findings: filtered,
    durationMs: Date.now() - startMs,
    extra: { repoRoot, ...(extra || {}) },
  };
}

function enrichContextIndices(ctx: RepoContext, filesOverride?: Map<string, string>): void {
  // When explicit paths given, merge full-repo indices so cross-file references & uniqueness still resolve repo-wide
  if (ctx.explicitPathsGiven) {
    const ctxAll = buildRepoContext({ repoRoot: ctx.repoRoot, cwd: ctx.cwd, filesOverride });
    const docMap = new Map<string, RepoContext['docs'][number]>();
    for (const d of ctxAll.docs) docMap.set(d.absPath, d);
    for (const d of ctx.docs) docMap.set(d.absPath, d);
    ctx.docs = Array.from(docMap.values()).sort((a, b) => a.absPath.localeCompare(b.absPath, 'en'));

    const mergedByCode = new Map<string, RepoContext['docs']>();
    for (const d of ctx.docs) {
      if (!d.code) continue;
      if (!mergedByCode.has(d.code)) mergedByCode.set(d.code, []);
      mergedByCode.get(d.code)!.push(d);
    }
    ctx.docsByCode = mergedByCode;

    const mergedRows = new Map<string, any[]>();
    for (const d of ctx.docs) {
      // rebuild rowDefs from each doc's structured rows using ctxAll + explicit docs
    }
    const allDefs = new Map<string, any[]>();
    const addDefsFrom = (source: RepoContext) => {
      for (const [id, list] of source.rowDefs.entries()) {
        if (!allDefs.has(id)) allDefs.set(id, []);
        const cur = allDefs.get(id)!;
        for (const occ of list) {
          if (!cur.some(x => x.doc.absPath === occ.doc.absPath && x.line === occ.line && x.kind === occ.kind)) cur.push(occ);
        }
      }
    };
    addDefsFrom(ctxAll);
    addDefsFrom(ctx);
    ctx.rowDefs = allDefs;
    ctx.validIds = new Set<string>([...ctxAll.validIds, ...ctx.validIds]);
    for (const r of ctxAll.roles) ctx.roles.add(r);
    void mergedRows;
  }
}

export function runGate(opts: EngineOptions): GateResult {
  const startMs = Date.now();
  const command = opts.command || 'check';
  const repoRoot = path.resolve(opts.repoRoot);
  const requestedRuleIds = [...(opts.rules || []), ...(opts.excludeRules || [])].map((x) => String(x).trim()).filter(Boolean);
  const unknownRuleIds = Array.from(new Set(requestedRuleIds.filter((id) => !RULE_MAP.has(id))));
  if (unknownRuleIds.length > 0) {
    return makeGateResult(command, repoRoot, [
      finding('GATE-ENV-UNRECOGNIZED', 'contracts/rules.json', 1, `未知 rule_id：${unknownRuleIds.join(', ')}（--rules/--exclude-rules 只接受 contracts/rules.json 登记的规则，拒绝静默忽略）`),
    ], [], startMs, opts);
  }
  if (!fs.existsSync(repoRoot)) {
    return makeGateResult(command, repoRoot, [
      finding('GATE-ENV-NO-DOCS', 'docs', 1, `项目根目录不存在：${repoRoot}`),
    ], [], startMs, opts);
  }

  const ctx = buildRepoContext({
    repoRoot,
    cwd: opts.cwd,
    paths: opts.paths,
    filesOverride: opts.filesOverride,
  });

  // Version lock (INSTALL-VERSION-LOCK, exit 2)
  if (!opts.skipKitLock) {
    const km = ctx.kitManifest;
    if (km && km.__parseError) {
      return makeGateResult(command, repoRoot, [
        finding('INSTALL-VERSION-LOCK', 'docs/00-governance/kit-manifest.json', 1, 'kit-manifest.json 解析失败：JSON 语法损坏，版本锁拒绝执行'),
      ], [], startMs, opts);
    }
    if (km) {
      const mismatches: string[] = [];
      if (km.kitVersion && String(km.kitVersion) !== META.kitVersion) {
        mismatches.push(`项目 kitVersion=${km.kitVersion} ≠ 引擎 kitVersion=${META.kitVersion}`);
      }
      if (km.packVersion && String(km.packVersion) !== META.packVersion) {
        mismatches.push(`项目 packVersion=${km.packVersion} ≠ 引擎 packVersion=${META.packVersion}`);
      }
      if (mismatches.length > 0) {
        return makeGateResult(command, repoRoot, [
          finding('INSTALL-VERSION-LOCK', 'docs/00-governance/kit-manifest.json', 1, `版本锁拦截：${mismatches.join('；')}。请先运行 install-kit.ps1 -Action upgrade 升级项目 kit 后再运行门禁`),
        ], [], startMs, opts);
      }
    } else if (opts.requireKitManifest) {
      return makeGateResult(command, repoRoot, [
        finding('INSTALL-VERSION-LOCK', 'docs/00-governance/kit-manifest.json', 1, '缺少 kit-manifest.json（本命令强制要求已安装 kit 且版本锁匹配）'),
      ], [], startMs, opts);
    }
  }
  if (opts.callerPackVersion && opts.callerPackVersion !== META.packVersion) {
    return makeGateResult(command, repoRoot, [
      finding('INSTALL-VERSION-LOCK', 'SKILL.md', 1, `调用方技能包版本 callerPackVersion=${opts.callerPackVersion} ≠ 引擎 packVersion=${META.packVersion}，请先升级技能包（install.ps1 -Force）再升级/检查项目 kit`),
    ], [], startMs, opts);
  }

  // Explicit path existence checks
  if (ctx.missingPaths.length > 0) {
    return makeGateResult(command, repoRoot, ctx.missingPaths.map(p =>
      finding('GATE-ENV-NO-DOCS', p, 1, `显式指定的检查路径不存在：${p}`),
    ), [], startMs, opts);
  }
  if (ctx.explicitPathsGiven && ctx.targetDocs.length === 0) {
    return makeGateResult(command, repoRoot, [
      finding('GATE-ENV-NO-DOCS', opts.paths?.[0] || '.', 1, `显式指定路径未命中任何受检 Markdown 文档（跳过 templates/standards 后为 0 篇，拒绝静默假绿）：${(opts.paths || []).join(', ')}`),
    ], [], startMs, opts);
  }
  if (!ctx.explicitPathsGiven && ctx.targetDocs.length === 0) {
    // Default repo check with zero governed docs: fail only when command requires governed docs (check/trace/lint)
    if (['check', 'trace', 'lint', 'matrix', 'pre-release'].includes(command) && !opts.families?.length) {
      return makeGateResult(command, repoRoot, [
        finding('GATE-ENV-NO-DOCS', 'docs', 1, '默认扫描未发现任何受治理文档（请确认在已安装 kit 的项目根目录运行，或用 --path 显式指定文件）'),
      ], [], startMs, opts);
    }
  }
  if (ctx.explicitPathsGiven && ctx.targetDocs.every(d => d.unrecognized)) {
    return makeGateResult(command, repoRoot, [
      finding('GATE-ENV-UNRECOGNIZED', ctx.targetDocs[0].relPath, 1, `显式指定的 ${ctx.targetDocs.length} 篇文档全部无法识别文档类型（不在 21 类模板契约内，拒绝当作“无需检查”放过）`),
    ], [], startMs, opts);
  }

  enrichContextIndices(ctx, opts.filesOverride);

  const families = new Set(opts.families || (command === 'lint' ? ['lint'] : command === 'trace' ? ['trace'] : command === 'exec' ? ['exec'] : ['lint', 'trace']));
  const targetDocs = ctx.targetDocs;
  const checkedFiles = targetDocs.map(d => d.relPath);
  const findings: Finding[] = [];

  if (families.has('lint')) {
    const lintOpts = { junit: opts.junit, mode: 'lint' as const, includeReviewReportInLint: true, failOnWarn: opts.failOnWarn };
    const lintOut = runLintRules(ctx, targetDocs, lintOpts);
    findings.push(...lintOut.filter(f => !TRACE_RULES.has(f.rule_id)));

    // Additional domain rules included in lint:
    findings.push(...runApiRules(ctx, { openapi: opts.openapi, explicitPaths: opts.paths }));
    findings.push(...runDbRules(ctx, { explicitPaths: opts.paths }));
    findings.push(...runSecretScanRules(ctx, { explicitPaths: opts.paths }));
    const scopeFilter = (list: Finding[]) => ctx.explicitPathsGiven ? list.filter(f => targetDocs.some(d => d.relPath === f.file)) : list;
    findings.push(...scopeFilter(runMcpIsolationRules(ctx)));
    findings.push(...scopeFilter(runReqLayeringRules(ctx, { scanExplicitAnyMd: Boolean(opts.reqLayerScanExplicitAny) })));
    findings.push(...scopeFilter(runRoleRegistryRules(ctx)));
    findings.push(...scopeFilter(runReadabilityRules(ctx, targetDocs)));
    findings.push(...runTaskSliceRule(ctx, targetDocs));

    // CR format & escape attribution always checked; unsettled blocking only in exec/gate mode
    const crAll = runCrGateRules(ctx, { blockUnsettled: false });
    const crFormatRules = crAll.filter(f => !f.message.includes('尚未结清'));
    findings.push(...crFormatRules.filter(f => {
      const d = targetDocs.find(x => x.relPath === f.file);
      return !ctx.explicitPathsGiven || Boolean(d);
    }));

    // TASK-UPSTREAM-NOT-EFFECTIVE on TASK docs when checking all or explicit targets (always fail if an effective TASK cites non-effective upstream; in lint only enforce for effective TASK or explicit check on TASK)
    const upEff = runUpstreamEffectiveRule(ctx, targetDocs).filter(f => {
      const d = targetDocs.find(x => x.relPath === f.file);
      return d && (d.status === 'effective' || command !== 'lint');
    });
    findings.push(...upEff);

    // EXEC-BRANCH-GATE document literal checks (branch name checked separately when --branch given)
    findings.push(...runBranchGateRules(ctx, { explicitPaths: opts.paths }).filter(f => {
      if (!ctx.explicitPathsGiven) return true;
      return targetDocs.some(d => d.relPath === f.file) || f.file === 'AGENTS.md' && false;
    }));
  }

  if (families.has('trace')) {
    findings.push(...runTraceRules(ctx, {
      junit: opts.junit,
      explicitPathsGiven: ctx.explicitPathsGiven,
      requireJunitProvenance: opts.requireJunitProvenance,
      expectedCommit: opts.commit,
      requireCi: opts.requireCi,
    }));
  }

  if ((families.has('exec') || command === 'exec') && command !== 'lint') {
    // lint --all 是静态文档门禁，不携带 --task/--run；执行期门禁（preflight/lease/scope/命令策略）由 exec preflight 独立强制。
    const execAction = (opts.execAction || (opts.task || opts.changedFiles?.length || opts.base ? 'auto' : 'all')).toLowerCase();
    if (!VALID_EXEC_ACTIONS.has(execAction)) {
      return makeGateResult(command, repoRoot, [
        finding('GATE-ENV-UNRECOGNIZED', 'cli', 1, `未知 exec 子动作：${execAction}（支持 ${Array.from(VALID_EXEC_ACTIONS).join('|')}，拒绝静默成功）`),
      ], [], startMs, opts);
    }
    const wantCr = execAction === 'cr' || execAction === 'all' || execAction === 'auto' || execAction === 'preflight';
    const wantBranch = execAction === 'branch' || execAction === 'all' || execAction === 'preflight' || Boolean(opts.branch);
    const wantScope = execAction === 'scope' || execAction === 'preflight' || execAction === 'all' || Boolean(opts.changedFiles || opts.base);
    const wantUpstream = execAction === 'upstream' || execAction === 'preflight' || execAction === 'all' || Boolean(opts.task);

    if ((execAction === 'preflight' || execAction === 'all') && strictActorsEnabled(repoRoot)) {
      const leaseRes = checkLeaseForExec(repoRoot, { run: opts.run, role: opts.role, actor: opts.actor, task: opts.task });
      if (!leaseRes.ok) {
        findings.push(finding('EXEC-LEASE-REQUIRED', 'exec:preflight', 1, `EXEC-LEASE-REQUIRED：${leaseRes.message}`));
      } else if (leaseRes.lease) {
        if (leaseRes.lease.role !== 'R6') {
          findings.push(finding('EXEC-LEASE-REQUIRED', 'exec:preflight', 1, `EXEC-LEASE-REQUIRED：实现阶段只允许 R6 的 Run Lease，当前租约角色=${leaseRes.lease.role}`));
        }
        if (!['sdlc-implement', 'sdlc-test-driven-development'].includes(String(leaseRes.lease.skill))) {
          findings.push(finding('EXEC-LEASE-REQUIRED', 'exec:preflight', 1, `EXEC-LEASE-REQUIRED：当前租约由技能 ${leaseRes.lease.skill} 签发，不允许用于实现 preflight（需 sdlc-implement 或 sdlc-test-driven-development）`));
        }
      }
    }

    // P0 fail-closed preflight: the TASK itself must be effective and its generated slice snapshot must verify.
    if ((execAction === 'preflight' || execAction === 'all') && opts.task) {
      const taskDocs = (ctx.docsByCode.get(opts.task) || []).filter(d => d.type === 'TASK');
      if (taskDocs.length === 0) {
        findings.push(finding('EXEC-TASK-NOT-EFFECTIVE', 'docs/tasks', 1, `preflight 无法定位任务包 ${opts.task}`));
      } else {
        for (const td of taskDocs) {
          if (td.status !== 'effective') {
            findings.push(finding('EXEC-TASK-NOT-EFFECTIVE', td.relPath, 1, `任务包 ${td.code || td.relPath} 当前 status=${td.status || '(空)'}；只有已生效（effective）任务包才允许开工（请先完成独立评审与人类 approve）`));
          }
        }
        findings.push(...runTaskSliceRule(ctx, taskDocs));
        findings.push(...runTaskBlockedByRule(ctx, taskDocs[0]));
      }
      // Constitution Check：执行前必须存在真实项目级宪法（与 G0/G2/G3/G4 阶段门一致，严格模式 fail-closed）。
      if (strictActorsEnabled(repoRoot)) {
        const cFile = path.join(repoRoot, '.sdlc', 'constitution.yaml');
        const raw = fs.existsSync(cFile) ? fs.readFileSync(cFile, 'utf8') : '';
        const meaningful = raw.split(/\r?\n/).some(l => l.trim() && !l.trim().startsWith('#') && /:\s*\S|\s-\s*\S/.test(l));
        if (!meaningful) {
          findings.push(finding('EXEC-CONSTITUTION-CHECK', '.sdlc/constitution.yaml', 1, 'Constitution Check 未通过：缺少非空 .sdlc/constitution.yaml 项目级原则'));
        }
      }
    }

    if (wantCr) {
      findings.push(...runCrGateRules(ctx, { taskCode: opts.task, blockUnsettled: true }));
    }
    if (wantBranch) {
      findings.push(...runBranchGateRules(ctx, { branch: opts.branch, taskCode: opts.task, checkBranchName: Boolean(opts.branch || opts.task || execAction === 'branch') }));
    }
    if (wantScope) {
      findings.push(...runScopeGateRules(ctx, { taskCode: opts.task, changedFiles: opts.changedFiles, base: opts.base }));
    }
    if (wantUpstream) {
      const scopeUpDocs = opts.task && (ctx.docsByCode.get(opts.task) || []).some(d => d.type === 'TASK')
        ? (ctx.docsByCode.get(opts.task) || []).filter(d => d.type === 'TASK')
        : targetDocs.length ? targetDocs : ctx.docs.filter(d => d.type === 'TASK');
      findings.push(...runUpstreamEffectiveRule(ctx, scopeUpDocs));
    }
  }

  void LINT_ONLY_RULES;
  return makeGateResult(command, repoRoot, findings, checkedFiles, startMs, opts);
}
