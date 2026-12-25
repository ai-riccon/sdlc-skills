import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { META } from './contracts';
import { buildRepoContext, computeContentHash, Doc } from './doc-model';
import { buildApprovalPayload } from './approval-signature';
import { verifyAuditLog, exportAuditLog, pushAuditLog } from './audit';
import { createException, listExceptions, verifyExceptions, buildExceptionPayload, prepareExceptionFields } from './exceptions';
import { loadActors, completeRunLease, organizationObligationsForType } from './rules/role-access';
import { EngineOptions, resolveRepoRoot, runGate } from './engine';
import { checkCommandPolicy } from './rules/exec';
import { runTaskSliceRule, runUpstreamEffectiveRule, refreshOrBuildTask, atomicWriteText, normalizeSliceFilter } from './docpack';
import { finding } from './finding';
import { Finding, GateResult } from './types';
import { approveDocument, buildReviewPack, submitReview } from './review';
import { runMigrate } from './migrate';
import { buildContext } from './context';
import { buildInventory, buildDependencyIndex, syncStandards, runCheckDiff, computeMetrics } from './gov-tools';
import { runReviewSelf, prepareReview, submitOrchestratedReview, generateReviewCard, getReviewStatus, reviewCardPayload, reviewCardSign } from './review-orchestrator';
import { getRunnerCapability } from './runners';
import { stageCheck, createHandoff, verifyHandoffs, convergeCheck, recordGateOutcome, retryStatus, reflowSlaReport } from './rules/workflow';
import { computeReworkMetrics, freezeBaseline } from './metrics/rework';

export const EXIT_OK = 0;
export const EXIT_VIOLATION = 1;
export const EXIT_ENV = 2;
export const EXIT_ACTION_REQUIRED = 3;

interface ParsedArgs {
  sub: string;
  subAction: string;
  positionals: string[];
  flags: Set<string>;
  values: Map<string, string[]>;
  unknownFlags?: string[];
  missingValueFlags?: string[];
}

const CANON_VALUE_KEYS = [
  'repo-root', 'project-root', 'path', 'paths', 'rules', 'rule', 'exclude-rules', 'junit', 'junit-out', 'openapi', 'branch', 'task', 'base', 'files', 'bump', 'mode', 'signer', 'date', 'reviewer', 'out', 'out-dir', 'caller-pack-version', 'skill', 'feature', 'max-tokens', 'tags', 'source-dir', 'target-dir', 'input', 'report', 'filter-fr', 'filter-ac', 'filter-module', 'file', 'role', 'actor', 'output', 'session', 'run', 'request', 'runner', 'round', 'adapter', 'decision', 'phase', 'from', 'to', 'signature', 'expires', 'compensating-review', 'task-code', 'created-at', 'type', 'url', 'token', 'reason', 'commit', 'id', 'to-skill', 'r-baseline', 'h', 'w', 'source', 'window-days', 'baseline', 'events', 'command', 'status', 'artifact', 'doc', 'unresolved', 'exit', 'note', 'limit', 'now', 'hours', 'retry-limit',
];

const CANON_BOOL_KEYS = [
  'json', 'fail-on-warn', 'write', 'apply', 'apply-migration', 'force', 'force-shrink', 'freeze-baseline', 'skip-kit-lock', 'require-kit-manifest', 'all', 'help', 'version', 'allow-draft-upstream', 'no-cards', 'allow-machine-lint-warnings', 'backup-conflicts', 'dry-run', 'scan-explicit-any', 'clear-filter', 'active', 'require-provenance', 'require-ci', 'init-anchor', 'allow-effective',
];

const CANON_VALUE_SET = new Set(CANON_VALUE_KEYS);
const CANON_BOOL_SET = new Set(CANON_BOOL_KEYS);
const normFlagKey = (s: string): string => String(s).toLowerCase().replace(/[-_]/g, '');
const FLAG_CANON = new Map<string, string>();
for (const k of CANON_VALUE_KEYS) FLAG_CANON.set(normFlagKey(k), k);
for (const k of CANON_BOOL_KEYS) FLAG_CANON.set(normFlagKey(k), k);
for (const [k, v] of Object.entries({
  reporoot: 'repo-root', projectroot: 'repo-root', root: 'repo-root',
  filepath: 'path', filepaths: 'path', excluderules: 'exclude-rules', includerules: 'rules', rule: 'rules',
  sourcedir: 'source-dir', targetdir: 'target-dir',
  strict: 'fail-on-warn', update: 'write',
  v: 'version',
} as Record<string, string>)) FLAG_CANON.set(k, v);

const canonicalFlag = (key: string): string | undefined => FLAG_CANON.get(normFlagKey(key));

function parseArgs(argv: string[], invokedAsContext: boolean): ParsedArgs {
  const args = [...argv];
  let sub = '';
  let subAction = '';
  const positionals: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string[]>();
  const unknownFlags: string[] = [];
  const missingValueFlags: string[] = [];

  const takePositionalToken = (tok: string): boolean => {
    if (!sub) {
      sub = tok;
      return true;
    }
    if (!subAction && (sub === 'context' || sub === 'docpack' || sub === 'exec' || sub === 'audit' || sub === 'exception' || sub === 'retry' || sub === 'handoff')) {
      subAction = tok;
      return true;
    }
    positionals.push(tok);
    return true;
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      for (let j = i + 1; j < args.length; j++) takePositionalToken(args[j]);
      break;
    }
    if (a.startsWith('-') && a !== '-') {
      const stripped = a.replace(/^--?/, '');
      const eq = stripped.indexOf('=');
      let key = eq >= 0 ? stripped.slice(0, eq) : stripped;
      const inlineVal = eq >= 0 ? stripped.slice(eq + 1) : undefined;

      const canonKey = canonicalFlag(key);

      if (canonKey && CANON_VALUE_SET.has(canonKey)) {
        let val = inlineVal;
        let missing = false;
        if (val === undefined) {
          const next = args[i + 1];
          if (next !== undefined && !(next.startsWith('-') && next !== '-' && !/^-\d/.test(next))) {
            val = next;
            i++;
            if (val === '') missing = true;
          } else {
            // 值参数缺值必须 fail-closed（exit 2），不得静默按空值/默认值处理。
            val = '';
            missing = true;
          }
        } else if (val === '') {
          missing = true;
        }
        if (missing) missingValueFlags.push('--' + key);
        if (!values.has(canonKey)) values.set(canonKey, []);
        values.get(canonKey)!.push(val);
      } else if (canonKey && CANON_BOOL_SET.has(canonKey)) {
        // Boolean flag (also accept --json=true/false)
        if (inlineVal === 'false' || inlineVal === '0') flags.delete(canonKey);
        else flags.add(canonKey);
      } else {
        unknownFlags.push('--' + key);
      }
      continue;
    }
    takePositionalToken(a);
  }

  if (invokedAsContext) {
    if (!sub) {
      sub = 'context';
      subAction = subAction || 'build';
    } else if (sub === 'build' && !subAction) {
      sub = 'context';
      subAction = 'build';
    } else if (sub === 'context' && !subAction) {
      subAction = 'build';
    }
  }
  return { sub, subAction, positionals, flags, values, unknownFlags, missingValueFlags } as ParsedArgs & { unknownFlags: string[]; missingValueFlags: string[] };
}

function makeHelper(p: ParsedArgs, cwd: string) {
  const ckeys = (keys: string[]) => Array.from(new Set(keys.map((k) => canonicalFlag(k) || k)));
  const firstVal = (keys: string[]): string | undefined => {
    for (const k of ckeys(keys)) {
      const arr = p.values.get(k);
      if (arr && arr.length) return arr[arr.length - 1];
    }
    return undefined;
  };
  const listVals = (keys: string[]): string[] => {
    const out: string[] = [];
    for (const k of ckeys(keys)) {
      for (const v of p.values.get(k) || []) {
        for (const part of String(v).split(',').map((s) => s.trim()).filter(Boolean)) out.push(part);
      }
    }
    return out;
  };
  /** 路径列表专用：仅按逗号拆分并过滤空串，不 trim 每一项（保留真实首尾空白路径）。 */
  const rawListVals = (keys: string[]): string[] => {
    const out: string[] = [];
    for (const k of ckeys(keys)) {
      for (const v of p.values.get(k) || []) {
        for (const part of String(v).split(',')) {
          if (part !== '') out.push(part);
        }
      }
    }
    return out;
  };
  const has = (...keys: string[]) => keys.some((k) => p.flags.has(canonicalFlag(k) || k));
  return { firstVal, listVals, rawListVals, has, cwd };
}

function resolveRepoRootOpt(repoRootArg: string | undefined, cwd: string): string {
  if (repoRootArg) return path.resolve(cwd, repoRootArg);
  const envRoot = process.env.SDLC_PROJECT_ROOT || '';
  if (envRoot && fs.existsSync(envRoot)) return path.resolve(envRoot);
  return resolveRepoRoot(cwd) || cwd;
}

function resolveInputPath(p: string, repoRoot: string, cwd: string): string {
  if (path.isAbsolute(p)) return path.normalize(p);
  const fromCwd = path.resolve(cwd, p);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRepo = path.resolve(repoRoot, p);
  return fromRepo;
}

function formatGateText(res: GateResult): string {
  const lines: string[] = [];
  lines.push(`[sdlc-gate] command=${res.command} ok=${res.ok} exitCode=${res.exitCode} checked=${res.checkedCount} findings=${res.findings.length} duration=${res.durationMs ?? 0}ms`);
  const errors = res.findings.filter((f) => f.severity === 'error');
  const warns = res.findings.filter((f) => f.severity === 'warning');
  lines.push(`errors=${errors.length} warnings=${warns.length}`);
  const byRule = new Map<string, Finding[]>();
  for (const f of res.findings) {
    const rid = String(f.rule_id || 'UNKNOWN');
    if (!byRule.has(rid)) byRule.set(rid, []);
    byRule.get(rid)!.push(f);
  }
  const sortedRules = [...byRule.keys()].sort((a, b) => (byRule.get(b)?.length || 0) - (byRule.get(a)?.length || 0) || String(a).localeCompare(String(b)));
  for (const rid of sortedRules) {
    const list = byRule.get(rid)!;
    lines.push(`  ${rid} (${list.length})`);
    for (const f of list.slice(0, 12)) {
      lines.push(`    [${f.severity}] ${f.file}:${f.line} ${f.message}`);
    }
    if (list.length > 12) lines.push(`    … 其余 ${list.length - 12} 条详见 --json 或 --out 报告`);
  }
  return lines.join('\n') + '\n';
}

function toJUnitXml(res: GateResult): string {
  const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cases: string[] = [];
  for (const f of res.findings) {
    cases.push(`  <testcase classname="sdlc-gate.${esc(f.rule_id)}" name="${esc(f.file + ':' + f.line)}">\n    <failure message="${esc(f.message)}" type="${esc(f.rule_id)}">${esc(JSON.stringify(f))}</failure>\n  </testcase>`);
  }
  if (!cases.length) {
    cases.push(`  <testcase classname="sdlc-gate" name="all-gates-passed"/>`);
  }
  const failures = res.findings.length;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites tests="${Math.max(1, failures)}" failures="${failures}">\n<testsuite name="sdlc-gate-${esc(res.command)}" tests="${Math.max(1, failures)}" failures="${failures}">\n${cases.join('\n')}\n</testsuite>\n</testsuites>\n`;
}

function helpText(): string {
  return [
    `sdlc-gate ${META.packVersion} — SDLC 机器门禁与治理 CLI（kit ${META.kitVersion}, template ${META.templateVersion}）`,
    '',
    '用法：node sdlc-gate.cjs <子命令> [子动作] [选项]  （或 PowerShell 薄包装 sdlc-gate.ps1 / 旧脚本）',
    '',
    '通用选项：',
    '  --repo-root <dir> / --project-root <dir>  项目根目录（默认向上查找 docs/00-governance 或 .git）',
    '  --path <file|dir>（可多次或逗号分隔）      显式指定检查目标（防 0 文档假绿）',
    '  --json                                   stdout 只输出一个 JSON 对象，诊断走 stderr',
    '  --junit <xml文件>                        输入 JUnit 测试结果（供 TRACE-COVERAGE-JUNIT）',
    '  --junit-out <xml文件>                    输出 JUnit 格式门禁报告（供 GitLab/GitHub CI）',
    '  --out <文件>                             将完整报告写入指定文件',
    '  --rules a,b / --exclude-rules c          仅启用/排除指定 rule_id',
    '  --fail-on-warn（或 -Strict）             将 warning 升级为 error',
    '  --caller-pack-version <x.y.z>            技能包版本锁校验（不一致退出 2）',
    '  --skip-kit-lock                          跳过 kit-manifest 版本锁（仅测试/迁移场景）',
    '',
    '子命令：',
    '  lint                                     结构与 lint 规则族（38 机器规则中的 lint 部分）',
    '  check                                    lint + trace（--all 含 exec）',
    '  trace                                    追溯矩阵与图一致性规则族',
    '  exec [cr|branch|scope|upstream|preflight|all]  执行门禁：CR 未结清/分支/写入范围/上游生效；严格模式 preflight 强制 --run 租约',
    '      --task TASK-xxx --branch feat/... --files a.java,b.java 或 --base origin/main [--run RUN-... --role R6 --actor id]',
    '  stage-check --phase G3 [--task TASK-xxx]   阶段门（G0–G8）入口/退出条件与交接物校验',
    '  handoff create|verify --phase G3 ...       生成/校验阶段交接单（绑定输入内容哈希与 policy_sha256）',
    '  converge --file <TASK> [--files a,b]       收敛审计（代码/评审状态 vs 规格缺口，输出可处理清单）',
    '  rework [--input ...] [--baseline ...]     返工率 R=W/H、Wilson 95% 上限与 100× 宣称门（默认不宣称）',
    '  rework-baseline --id <id> --r-baseline <0-1> --h <H_b> --w <W_b> --source measured --commit <sha> [--out <file>]',
    '                                           冻结返工基线（防篡改 sha256；source 必须为 measured）',
    '  runners capability                        读取 .sdlc/runners.yaml 并判定独立评审自动派发能力（默认 prompt_only）',
    '  review-self --file <doc> [--role R# --actor id]  作者自检（只能 pass_for_independent_review / needs_fix，不能替代独立评审）',
    '  review-prepare|review-dispatch-plan --file <doc> [--skill <技能名>] [--role R# --actor id] [--run <Run Lease id>] [--round N]',
    '                                           生成哈希绑定的独立评审请求/提示词/去自辩只读快照；无已验证 runner 时停下等待人类派发',
    '  review-status --file <doc>                查询当前评审状态与下一步动作（自检/派发独立评审/整改/人类终审）',
    '  review-submit --file <doc> --report <critic-result.json> [--request <review-request.json>] [--role R# --actor id]',
    '                                           独立评审提交：critic-result/v2.1 走隔离/哈希/轮次校验并停在 awaiting_human_review；',
    '                                           6 项语义 Rubric 评审报告（review-result.json）用于绑定 review.report 证据',
    '                                           （v3.0.0 起不再接受 --target / --rubric-file 旧兼容参数，未知参数 exit 2）',
    '  review-card --file <doc>                  生成一页人类终审卡（五问、证据表、高风险人工核验清单、组织流程义务提示）；非签发型生成后为待人类离线签名状态',
    '  review-card-payload --file <doc> --signer <非作者人类 id|姓名> --role <R#> [--date YYYY-MM-DD]',
    '                                           仅非签发类型（DELIVERY/TC/BUG/CR）：校验有效 accepted 评审链与终审卡后输出 canonical SDLC-REVIEW-CARD-v1 人类签名载荷',
    '                                           （绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/role/date；签发类型拒绝，须走 approval-payload → approve）',
    '  review-card-sign --file <doc> --signer <非作者人类 id|姓名> --role <R#> [--date YYYY-MM-DD] --signature <文件|base64>',
    '                                           仅非签发类型：校验非作者 active kind:human actor/角色/非占位公钥/载荷/验签（失败零写盘）后写 state.human_signature；',
    '                                           TC/BUG 签名成功后置 status=reviewed（同步摘要行），DELIVERY/CR 不改 status；Agent 环境严格与 legacy 均拒绝',
    '  review-pack --file <doc> [--mode independent|self-review] --reviewer <评审模型标识> [--bump minor]',
    '                                           仅生成 6 项语义 Rubric 评审包（剥离自辩节）与 target_content_sha256（--reviewer 必填）；',
    '                                           评审结论仍须经 review-submit 绑定证据并由 approve 签发链生效',
    '  obligations --type <TYPE>                 列出该文档类型的声明性组织义务（非机器强制，人工核对清单）',
    '  docpack [build|refresh|verify]            任务包 C 区切片生成与快照校验',
    '      build/refresh 默认拒绝非 effective 上游；--allow-draft-upstream 仅用于测试',
    '      --filter-fr FR-... --filter-ac AC-... --filter-module 模块名（持久化 slice_filter；verify 须一致，--clear-filter 清除）',
    '  说明：v3.0.0 已移除 --target / --rubric-file 旧兼容参数（未知参数一律 fail-closed exit 2）',
    '  approve --file <doc> --signer <actors.yaml 登记的非作者人类姓名或id> [--role R#] [--date YYYY-MM-DD] [--signature <文件|base64>]',
    '                                           七步真人签发：版本锁→签字人→评审绑定→上游哈希→开放问题→SemVer→全仓预检+原子写盘',
    '  exception-payload --file <doc> --actor <R10 human id> --expires <ISO 日期时间> --compensating-review <ISO 日期时间> --reason <原因> [--id EX-YYYY-NNN] [--task-code TASK-EX-NN-NN] [--created-at ISO 日期时间] [--type <emergency_type>] [--allow-effective] [--json]',
    '  exception create|list|verify             紧急例外（≤7 天）：--expires/--compensating-review 必须为 ISO 日期时间（不是 TASK 编号）；仅登记 R10 human 且必须 --signature（签名绑定 --id/--task-code/--created-at 与 allow_effective 与确定性 compensating_task_sha256），自动生成补偿评审 TASK',
    '                                           payload 输出 compensating_task_sha256；create 必须显式传入与 exception-payload 一致的 --id --task-code --created-at，校验补偿任务实际内容哈希与签名载荷一致；Agent 环境 strict/legacy 均拒绝；未签名或伪造记录被 scope 拦截',
    '  migrate [--path ...] [--write]           确定性迁移（默认 dry-run 打印计划；--write 落盘）',
    '  context [build] --skill <名> [--feature FEAT-...] [--tags a,b] [--max-tokens N]',
    '                                           规则卡片与上游切片上下文装配（P0 100% 覆盖）',
    '  inventory                                输出文档清单（--write 可配 --out）',
    '  dependency-index [--write] [--out path]   从 FEAT“依赖”边派生反向依赖索引（不改上游文档）',
    '  sync-standards --source-dir <kit的docs/standards> [--write] [--force-shrink]',
    '                                           安全同步规范（自动备份 .sdlc-backup；0 源或 <50% 拒绝）',
    '  check-diff [--base ref] [--files a,b]     变更文件增量门禁',
    '  metrics [--input metrics-input.json] [--write] [--freeze-baseline]',
    '                                           Wilson 95% CI 度量看板与试点前冻结基线',
    '  --version / -V                           打印 pack/kit/template 版本',
    '',
    '退出码：0 通过；1 门禁/规则不通过；2 环境/参数/版本锁错误；3 基线篡改或需人工升级动作。',
  ].join('\n');
}

export function main(rawArgv?: string[]): number {
  const argv = rawArgv || process.argv.slice(2);
  const invokedPath = String(process.argv[1] || '').toLowerCase();
  const invokedAsContext = path.basename(invokedPath).includes('sdlc-context');

  // Global --version before subcommand detection
  if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-V' || argv[0] === 'version')) {
    const info = { packVersion: META.packVersion, kitVersion: META.kitVersion, templateVersion: META.templateVersion, node: process.versions.node, entry: invokedAsContext ? 'sdlc-context' : 'sdlc-gate' };
    if (argv.includes('--json')) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`sdlc-gate ${info.packVersion} (kit ${info.kitVersion}, template ${info.templateVersion})\n`);
    return 0;
  }

  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (Number.isFinite(major) && major < META.minNodeMajor) {
    process.stderr.write(`[sdlc-gate] Node.js 版本过低：当前 ${process.versions.node}，要求 >= ${META.minNodeMajor}\n`);
    return EXIT_ENV;
  }

  const p = parseArgs(argv, invokedAsContext);
  if (p.unknownFlags && p.unknownFlags.length > 0) {
    const msg = '未知参数（fail-closed 拒绝静默忽略）：' + p.unknownFlags.join(', ');
    if (process.argv.includes('--json')) { process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message: msg }, null, 2) + '\n'); }
    else { process.stderr.write('[sdlc-gate] ' + msg + '\n'); }
    process.exit(2);
  }
  if (p.missingValueFlags && p.missingValueFlags.length > 0) {
    const msg = '值参数缺值（fail-closed 拒绝静默按空值处理）：' + p.missingValueFlags.join(', ');
    if (process.argv.includes('--json')) { process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message: msg, missing_value_flags: p.missingValueFlags }, null, 2) + '\n'); }
    else { process.stderr.write('[sdlc-gate] ' + msg + '\n'); }
    process.exit(2);
  }
  const h = makeHelper(p, process.cwd());
  const jsonMode = h.has('json');
  const cwd = process.cwd();

  const emitResult = (obj: any, exitCode: number, humanText?: string, extraOut?: { content: string; defaultName?: string }) => {
    const outPath = h.firstVal(['out']);
    if (outPath && extraOut) {
      const absOut = path.resolve(cwd, outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, extraOut.content, 'utf8');
    }
    if (jsonMode) {
      process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
    } else if (humanText !== undefined) {
      process.stdout.write(humanText.endsWith('\n') ? humanText : humanText + '\n');
    } else {
      process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
    }
    if (extraOut?.content && !outPath && !h.firstVal(['junit-out'])) {
      void extraOut;
    }
    return exitCode;
  };

  const emitGate = (res: GateResult) => {
    const jOut = h.firstVal(['junit-out']);
    if (jOut) {
      const absJ = path.resolve(cwd, jOut);
      fs.mkdirSync(path.dirname(absJ), { recursive: true });
      fs.writeFileSync(absJ, toJUnitXml(res), 'utf8');
    }
    const outPath = h.firstVal(['out']);
    if (outPath) {
      const absOut = path.resolve(cwd, outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, JSON.stringify(res, null, 2) + '\n', 'utf8');
    }
    if (jsonMode) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(formatGateText(res));
    return res.exitCode;
  };

  if (p.flags.has('version') || p.sub === 'version') {
    const info = { packVersion: META.packVersion, kitVersion: META.kitVersion, templateVersion: META.templateVersion, node: process.versions.node, entry: invokedAsContext ? 'sdlc-context' : 'sdlc-gate' };
    if (jsonMode) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`sdlc-gate ${info.packVersion} (kit ${info.kitVersion}, template ${info.templateVersion})\n`);
    return 0;
  }

  if (h.has('help', 'h') || !p.sub) {
    process.stdout.write(helpText() + '\n');
    return p.sub ? 0 : (argv.length === 0 ? 2 : 0);
  }
  if (p.sub === '--version' || p.sub === '-V') {
    process.stdout.write(`sdlc-gate ${META.packVersion}\n`);
    return 0;
  }

  const repoRoot = resolveRepoRootOpt(h.firstVal(['repo-root', 'project-root']), cwd);
  const skipKitLock = h.has('skip-kit-lock', 'skipKitLock');
  const failOnWarn = h.has('fail-on-warn', 'Strict', 'strict');
  const callerPackVersion = h.firstVal(['caller-pack-version']);
  const rawPaths = h.rawListVals(['path', 'paths', 'Path']);
  const paths = rawPaths.map((x) => resolveInputPath(x, repoRoot, cwd));

  // Never silently drop bare positional file/dir arguments on lint/check/trace/docpack: failing to lint the exact file requested is a false-green hazard.
  const positionalPaths = p.positionals.map((x) => resolveInputPath(x, repoRoot, cwd));
  const allPaths = Array.from(new Set([...paths, ...positionalPaths]));

  const baseEngineOpts = (): EngineOptions => {
    const o: EngineOptions = { repoRoot, command: p.sub };
    if (allPaths.length) o.paths = allPaths;
    if (skipKitLock) o.skipKitLock = true;
    if (h.has('require-kit-manifest')) o.requireKitManifest = true;
    if (failOnWarn) o.failOnWarn = true;
    if (callerPackVersion) o.callerPackVersion = callerPackVersion;
    if (h.has('scan-explicit-any')) o.reqLayerScanExplicitAny = true;
    const rules = h.listVals(['rules']);
    if (rules.length) o.rules = rules;
    const exRules = h.listVals(['exclude-rules']);
    if (exRules.length) o.excludeRules = exRules;
    const junit = h.firstVal(['junit']);
    if (junit) o.junit = resolveInputPath(junit, repoRoot, cwd);
    const commit = h.firstVal(['commit']);
    if (commit) o.commit = commit;
    if (h.has('require-provenance', 'requireJunitProvenance')) o.requireJunitProvenance = true;
    if (h.has('require-ci')) o.requireCi = true;
    return o;
  };

  try {
    switch (p.sub) {
      case 'lint':
      case 'check':
      case 'trace':
      case 'matrix':
      case 'pre-release': {
        const eo = baseEngineOpts();
        if (p.sub === 'matrix') eo.command = 'trace';
        else if (p.sub === 'pre-release') eo.command = 'check';
        else eo.command = p.sub;
        if (h.has('all')) eo.families = ['lint', 'trace', 'exec'];
        if (h.firstVal(['branch'])) eo.branch = h.firstVal(['branch']);
        if (h.firstVal(['task'])) eo.task = h.firstVal(['task']);
        if (h.firstVal(['openapi'])) eo.openapi = resolveInputPath(h.firstVal(['openapi'])!, repoRoot, cwd);
        const res = runGate(eo);
        return emitGate(res);
      }

      case 'exec': {
        const eo = baseEngineOpts();
        eo.command = 'exec';
        eo.families = ['exec'];
        const action = (p.subAction || 'all').toLowerCase();
        if (action === 'command') {
          const taskCode = h.firstVal(['task']) || '';
          const command = h.firstVal(['command']) || '';
          const ctx = buildRepoContext({ repoRoot });
          const findings = checkCommandPolicy(ctx, { taskCode, command });
          const ok = findings.filter(f => f.severity === 'error').length === 0;
          const out = { ok, exitCode: ok ? 0 : 1, command: 'exec-command', task: taskCode, checked_command: command, rule_id: ok ? undefined : 'EXEC-CMD-DENIED', message: ok ? `命令策略通过：${command}` : findings.map(f => f.message).join('；'), findings };
          return emitResult(out, out.exitCode, `[sdlc-gate] exec command: ok=${ok} ${out.message}\n`);
        }
        eo.execAction = action;
        eo.branch = h.firstVal(['branch']);
        eo.task = h.firstVal(['task']);
        eo.base = h.firstVal(['base']);
        eo.run = h.firstVal(['run']);
        eo.role = h.firstVal(['role']);
        eo.actor = h.firstVal(['actor']);
        const filesArg = h.rawListVals(['files']);
        if (filesArg.length) eo.changedFiles = filesArg.map((f) => resolveInputPath(f, repoRoot, cwd));
        const res = runGate(eo);
        const taskArg = eo.task || h.firstVal(['task']) || undefined;
        if (taskArg && action === 'preflight') {
          const pre = retryStatus({ repoRoot, task: taskArg, threshold: Number(h.firstVal(['retry-limit']) || 3) });
          if (pre.blocked) {
            const out = { ...res, ok: false, exitCode: 1, findings: [...res.findings, { rule_id: 'EXEC-RETRY-LIMIT', severity: 'error' as const, file: 'docs/tasks', line: 1, column: 1, message: pre.message, fix: '由 R2/R6/R10 决策新 TASK 或 CR，并运行 sdlc-gate retry resolve --task <TASK> --rule <RULE> --decision <CR|TASK编号>' }] };
            return emitGate(out);
          }
        }
        if (taskArg) {
          const failed = Array.from(new Set(res.findings.filter(f => f.severity === 'error').map(f => f.rule_id)));
          if (failed.length) {
            const evidence = res.findings.map(f => `${f.rule_id}:${f.file}:${f.message}`).sort().join('\n');
            for (const rid of failed) recordGateOutcome({ repoRoot, task: taskArg, ruleId: rid, outcome: 'failure', evidence });
            const post = retryStatus({ repoRoot, task: taskArg, threshold: Number(h.firstVal(['retry-limit']) || 3) });
            if (post.blocked) {
              const out = { ...res, ok: false, exitCode: 1, findings: [...res.findings, { rule_id: 'EXEC-RETRY-LIMIT', severity: 'error' as const, file: 'docs/tasks', line: 1, column: 1, message: post.message, fix: '停止无新证据重试；由 R2/R6/R10 决策新 TASK 或 CR 后运行 sdlc-gate retry resolve' }] };
              return emitGate(out);
            }
          } else if (res.ok) {
            for (const s of retryStatus({ repoRoot, task: taskArg }).streaks) {
              if (s.failures > 0) recordGateOutcome({ repoRoot, task: taskArg, ruleId: s.ruleId, outcome: 'success' });
            }
          }
        }
        return emitGate(res);
      }

      case 'retry': {
        const action = (p.subAction || 'status').toLowerCase();
        if (action === 'resolve') {
          const task = h.firstVal(['task']) || '';
          const rule = h.firstVal(['rule']) || '';
          const decision = h.firstVal(['decision']) || '';
          const r = recordGateOutcome({ repoRoot, task, ruleId: rule, outcome: 'decision', decisionRef: decision, note: h.firstVal(['note']) || undefined });
          return emitResult({ ...r, action }, r.ok ? 0 : 2, `[sdlc-gate] retry resolve: ${r.message}\n`);
        }
        const st = retryStatus({ repoRoot, task: h.firstVal(['task']) || undefined, ruleId: h.firstVal(['rule']) || undefined, threshold: Number(h.firstVal(['limit']) || 3) });
        return emitResult({ ok: !st.blocked, exitCode: st.blocked ? 1 : 0, ...st }, st.blocked ? 1 : 0, `[sdlc-gate] retry: ${st.message}\n`);
      }

      case 'reflow': {
        const rep = reflowSlaReport({ repoRoot, now: h.firstVal(['now']) || undefined, hours: h.firstVal(['hours']) ? Number(h.firstVal(['hours'])) : undefined });
        return emitResult({ ...rep, exitCode: rep.ok ? 0 : 1 }, rep.ok ? 0 : 1, `[sdlc-gate] reflow: ${rep.message}\n`);
      }

      case 'docpack': {
        const action = (p.subAction || 'verify').toLowerCase();
        const ctx = buildRepoContext({ repoRoot });
        let taskDocs: Doc[] = [];
        const taskCodeArg = h.firstVal(['task']);
        if (allPaths.length) {
          const pathSet = new Set(allPaths.map((x) => path.resolve(x).toLowerCase()));
          taskDocs = ctx.docs.filter((d) => d.type === 'TASK' && (pathSet.has(path.resolve(d.absPath).toLowerCase()) || allPaths.some((p) => fs.existsSync(p) && fs.statSync(p).isDirectory() && path.resolve(d.absPath).startsWith(path.resolve(p) + path.sep))));
        } else if (taskCodeArg) {
          taskDocs = (ctx.docsByCode.get(taskCodeArg) || []).filter((d) => d.type === 'TASK');
        } else {
          taskDocs = ctx.docs.filter((d) => d.type === 'TASK');
        }
        taskDocs = taskDocs.sort((a, b) => a.absPath.localeCompare(b.absPath, 'en'));

        const results: any[] = [];
        const findings: Finding[] = [];
        let exitCode = 0;

        const frFilter = h.listVals(['filter-fr']);
        const acFilter = h.listVals(['filter-ac']);
        const modFilter = h.listVals(['filter-module']).join(',');
        const clearFilter = h.has('clear-filter');
        const cliFilterRaw = (frFilter.length || acFilter.length || modFilter) ? { fr: frFilter.length ? frFilter : undefined, ac: acFilter.length ? acFilter : undefined, module: modFilter || undefined } : undefined;
        const cliFilter = normalizeSliceFilter(cliFilterRaw);
        if (cliFilter && clearFilter) {
          const msg = 'docpack 不能同时使用 --clear-filter 与 --filter-fr/--filter-ac/--filter-module';
          return emitResult({ ok: false, exitCode: 2, command: `docpack ${action}`, message: msg }, 2, `[sdlc-gate] ${msg}\n`);
        }

        if (action === 'build' || action === 'refresh') {
          if (!taskDocs.length) {
            findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, `docpack ${action} 未找到目标任务包（用 --path 或 --task 指定，拒绝空跑假绿）`));
            exitCode = 2;
          }
          for (const t of taskDocs) {
            const r = refreshOrBuildTask(t, ctx, { allowDraftUpstream: h.has('allow-draft-upstream'), filter: cliFilter || undefined, clearFilter });
            if (r.error) {
              exitCode = 1;
              results.push({ file: t.relPath, ok: false, written: false, error: r.error });
              findings.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1, r.error));
            } else {
              const changed = t.raw.replace(/\r\n/g, '\n') !== r.raw.replace(/\r\n/g, '\n');
              if (changed) atomicWriteText(t.absPath, r.raw);
              results.push({ file: t.relPath, ok: true, written: true, changed, sliceCount: r.docpack?.slices?.length ?? 0, declaredSectionSet: r.docpack?.declaredSectionSet || [] });
            }
          }
        } else if (action === 'verify') {
          // Read-only verification: slice hash + ctx set + generated region body integrity (NEVER checks whole-doc hash)
          if (!taskDocs.length) {
            findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, 'docpack verify 未找到任何 TASK 文档（防 0 文档假绿）'));
            exitCode = 2;
          } else {
            const requestedFilter = clearFilter ? null : cliFilter;
            for (const t of taskDocs) {
              const persisted = normalizeSliceFilter(t.frontmatter?.slice_filter);
              if ((cliFilter || clearFilter) && JSON.stringify(persisted) !== JSON.stringify(requestedFilter)) {
                findings.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1,
                  `verify 过滤参数与任务包持久化的 frontmatter.slice_filter 不一致（持久化=${JSON.stringify(persisted)}，校验参数=${JSON.stringify(requestedFilter)}）；请先运行 docpack build/refresh 将过滤持久化后再 verify`));
              }
              findings.push(...runTaskSliceRule(ctx, [t]));
            }
            findings.push(...runUpstreamEffectiveRule(ctx, taskDocs));
            for (const t of taskDocs) {
              const fsList = findings.filter((f) => f.file === t.relPath);
              results.push({ file: t.relPath, ok: fsList.length === 0, findingCount: fsList.length });
            }
            if (findings.length > 0) exitCode = findings.some((f) => f.severity === 'error') ? 1 : (failOnWarn ? 1 : 0);
          }
        } else {
          findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, `未知 docpack 子动作：${action}（支持 build|refresh|verify）`));
          exitCode = 2;
        }

        const payload = {
          ok: exitCode === 0,
          exitCode,
          command: `docpack ${action}`,
          writeMode: action !== 'verify',
          tasks: results,
          findings,
        };
        const text = `[sdlc-gate] docpack ${action}: ok=${payload.ok} tasks=${taskDocs.length} exitCode=${exitCode}\n` +
          results.map((r) => `  ${r.ok ? 'OK' : 'FAIL'} ${r.file}${r.error ? ' — ' + r.error : r.written ? ` (written, changed=${r.changed})` : ''}`).join('\n') + '\n';
        return emitResult(payload, exitCode, text);
      }

      case 'review-pack': {
        const target = h.firstVal(['file']) || paths[0] || p.positionals[0];
        if (!target) {
          return emitResult({ ok: false, exitCode: 2, message: 'review-pack 需要 --file <目标文档>' }, 2, '[sdlc-gate] review-pack 需要 --file <目标文档>');
        }
        const modeRaw = h.firstVal(['mode']);
        const mode = modeRaw === undefined ? 'independent' : modeRaw;
        if (mode !== 'independent' && mode !== 'self-review') {
          const msg = `review-pack --mode 非法：${String(modeRaw)}（仅支持 independent | self-review，拒绝静默降级）`;
          return emitResult({ ok: false, exitCode: 2, message: msg }, 2, `[sdlc-gate] ${msg}\n`);
        }
        const reviewer = h.firstVal(['reviewer']);
        const res = buildReviewPack({
          repoRoot,
          target,
          mode,
          reviewerModel: reviewer,
          bump: h.firstVal(['bump']) || undefined,
          outDir: h.firstVal(['out-dir']) || undefined,
          skipKitLock,
        });
        const human = `[sdlc-gate] review-pack: ok=${res.ok} exit=${res.exitCode}\n${res.message}\n` +
          (res.packPath ? `评审包 JSON: ${res.packPath}\nCritic 阅读版 MD: ${res.markdownPath}\ntarget_content_sha256: ${res.targetContentSha256}\n` : '');
        return emitResult(res, res.exitCode, human);
      }

      case 'stage-check': {
        const phase = h.firstVal(['phase']) || p.positionals[0];
        if (!phase) return emitResult({ ok: false, exitCode: 2, message: 'stage-check 需要 --phase G0..G8' }, 2, '[sdlc-gate] stage-check 需要 --phase');
        const res = stageCheck({ repoRoot, phase, task: h.firstVal(['task']) || undefined, files: h.rawListVals(['files']) });
        const human = `[sdlc-gate] stage-check ${res.phase || phase}: ok=${res.ok}\n${res.message}\n` +
          (res.evidence?.length ? `证据: ${res.evidence.join('；')}\n` : '') +
          (res.findings?.length ? res.findings.map((f: any) => `  [${f.rule_id}] ${f.message}`).join('\n') + '\n' : '');
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), human);
      }

      case 'handoff': {
        const action = (p.subAction || 'verify').toLowerCase();
        if (action === 'create') {
          const res = createHandoff({
            repoRoot, phase: h.firstVal(['phase']) || '', fromRole: h.firstVal(['from']) || '', toRole: h.firstVal(['to']) || '',
            toSkill: h.firstVal(['to-skill']) || h.firstVal(['skill']) || undefined,
            docs: h.listVals(['doc']), task: h.firstVal(['task']) || undefined, run: h.firstVal(['run']) || undefined,
            unresolved: h.listVals(['unresolved']), exitCriteria: h.listVals(['exit']), actor: h.firstVal(['actor']) || undefined,
          });
          return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] handoff create: ok=${res.ok}\n${res.message}\n`);
        }
        if (action === 'verify') {
          const v = verifyHandoffs(repoRoot);
          const ok = v.stale === 0;
          return emitResult({ ok, exitCode: ok ? 0 : 1, ...v, rule_id: ok ? undefined : 'FLOW-HANDOFF-STALE', message: ok ? `handoff 校验通过：${v.total} 份全部有效` : `handoff 失效 ${v.stale}/${v.total} 份` }, ok ? 0 : 1,
            `[sdlc-gate] handoff verify: ok=${ok} total=${v.total} stale=${v.stale}\n` + v.findings.map((f: any) => `  [${f.rule_id}] ${f.message}`).join('\n'));
        }
        return emitResult({ ok: false, exitCode: 2, message: `未知 handoff 子动作：${action}（支持 create|verify）` }, 2, `[sdlc-gate] 未知 handoff 子动作：${action}\n`);
      }

      case 'converge': {
        const file = h.firstVal(['file']) || p.positionals[0];
        if (!file) return emitResult({ ok: false, exitCode: 2, message: 'converge 需要 --file <目标>' }, 2, '[sdlc-gate] converge 需要 --file');
        const fileList = h.rawListVals(['files']);
        const res = convergeCheck({ repoRoot, target: file, files: fileList.length ? fileList.map(f => resolveInputPath(f, repoRoot, cwd)) : undefined });
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] converge: ${res.message}\n`);
      }

      case 'rework': {
        const res = computeReworkMetrics({
          repoRoot, baselinePath: h.firstVal(['baseline']) || undefined, eventsPath: h.firstVal(['events']) || undefined,
          windowDays: h.firstVal(['window-days']) ? Number(h.firstVal(['window-days'])) : undefined,
        });
        const human = `[sdlc-gate] rework: claim=${res.claim_status || (res.claimedRework100xSupported ? 'supported' : 'not_supported')} H=${res.observed?.H ?? '—'} W=${res.observed?.W ?? '—'} R_post=${res.observed?.R_post ?? '—'} target=${res.target?.r_target ?? '—'}\n` +
          (res.claim_blockers?.length ? `未支持原因:\n` + res.claim_blockers.map((x: string) => `  - ${x}`).join('\n') + '\n' : '') + `${res.note}\n`;
        return emitResult(res, res.exitCode ?? 0, human);
      }

      case 'rework-baseline': {
        const id = h.firstVal(['id']); const rb = Number(h.firstVal(['r-baseline'])); const hh = Number(h.firstVal(['h'])); const ww = Number(h.firstVal(['w']));
        const source = h.firstVal(['source']) || ''; const commit = h.firstVal(['commit']) || '';
        if (!id || !Number.isFinite(rb) || !Number.isFinite(hh) || !Number.isFinite(ww) || !source || !commit) {
          return emitResult({ ok: false, exitCode: 2, message: 'rework-baseline 需要 --id --r-baseline <0-1> --h <H_b> --w <W_b> --source measured --commit <冻结提交>' }, 2, '[sdlc-gate] rework-baseline 参数不完整');
        }
        const res = freezeBaseline({ repoRoot, baselineId: id, rBaseline: rb, h: hh, w: ww, source, frozenCommit: commit, out: h.firstVal(['out']) || undefined });
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 2), `[sdlc-gate] ${res.message}\n`);
      }

      case 'review-submit': {
        const target = h.firstVal(['file']) || p.positionals[0];
        const rubricFile = h.firstVal(['report']) || p.positionals[1];
        if (!target || !rubricFile) {
          return emitResult({ ok: false, exitCode: 2, message: 'review-submit 需要 --file <目标文档> --report <critic-result.json>（v3.0.0 已移除 --target / --rubric-file 旧兼容参数）' }, 2, '[sdlc-gate] review-submit 需要 --file 与 --report');
        }
        let useOrchestrated = Boolean(h.firstVal(['request']));
        try {
          const absRep = fs.existsSync(rubricFile) ? rubricFile : path.resolve(repoRoot, rubricFile);
          if (fs.existsSync(absRep)) {
            const rawRep = JSON.parse(fs.readFileSync(absRep, 'utf8'));
            if (rawRep && rawRep.schema_version === 'critic-result/v2.1') useOrchestrated = true;
          }
        } catch { /* legacy path will report parse error */ }
        const res = useOrchestrated
          ? submitOrchestratedReview({
              repoRoot, target, reportPath: rubricFile,
              requestPath: h.firstVal(['request']) ? resolveInputPath(h.firstVal(['request'])!, repoRoot, cwd) : undefined,
              reviewer: h.firstVal(['reviewer']) || undefined,
              role: h.firstVal(['role']) || undefined,
              actor: h.firstVal(['actor']) || undefined,
              allowMachineLintWarnings: h.has('allow-machine-lint-warnings'),
              skipKitLock,
            })
          : submitReview({
              repoRoot, target, rubricFile,
              reviewer: h.firstVal(['reviewer']) || undefined,
              bump: h.firstVal(['bump']) || undefined,
              skipKitLock,
              allowMachineLintWarnings: h.has('allow-machine-lint-warnings'),
            });
        const human = `[sdlc-gate] review-submit: ok=${res.ok} exit=${(res as any).exitCode ?? (res.ok ? 0 : 1)} decision=${(res as any).reviewDecision || (res as any).computedOutcome || '—'}\n${res.message}\n` +
          ((res as any).reviewReportPath ? `评审报告: ${(res as any).reviewReportPath}\n` : '') +
          ((res as any).rule_id ? `规则: ${(res as any).rule_id}\n` : '');
        return emitResult(res, (res as any).exitCode ?? (res.ok ? 0 : 1), human);
      }

      case 'review-self': {
        const file = h.firstVal(['file']) || p.positionals[0];
        if (!file) return emitResult({ ok: false, exitCode: 2, message: 'review-self 需要 --file <目标>' }, 2, '[sdlc-gate] review-self 需要 --file');
        const res = runReviewSelf({ repoRoot, target: file, role: h.firstVal(['role']), actor: h.firstVal(['actor']) });
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] review-self: ok=${res.ok} verdict=${res.selfReview?.verdict || '—'}\n${res.message}\n`);
      }

      case 'review-prepare':
      case 'review-dispatch-plan': {
        const file = h.firstVal(['file']) || p.positionals[0];
        if (!file) return emitResult({ ok: false, exitCode: 2, message: 'review-prepare 需要 --file <目标>' }, 2, '[sdlc-gate] review-prepare 需要 --file');
        const res = prepareReview({
          repoRoot, target: file, skill: h.firstVal(['skill']), role: h.firstVal(['role']), actor: h.firstVal(['actor']),
          run: h.firstVal(['run']), round: h.firstVal(['round']) ? Number(h.firstVal(['round'])) : undefined,
        });
        const human = `[sdlc-gate] review-prepare: ok=${res.ok} status=${res.status || res.computedOutcome || '—'}\n${res.message}\n` +
          (res.request?.prompt_path ? `独立评审 Prompt: ${res.request.prompt_path}\n请求: ${res.request.request_id}\n` : '');
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), human);
      }

      case 'review-status': {
        const file = h.firstVal(['file']) || p.positionals[0];
        if (!file) return emitResult({ ok: false, exitCode: 2, message: 'review-status 需要 --file <目标>' }, 2, '[sdlc-gate] review-status 需要 --file');
        const res = getReviewStatus({ repoRoot, target: file });
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] review-status: status=${res.status} next=${res.next_action}\n${res.message}\n`);
      }

      case 'review-card': {
        const file = h.firstVal(['file']) || p.positionals[0];
        if (!file) return emitResult({ ok: false, exitCode: 2, message: 'review-card 需要 --file <目标>' }, 2, '[sdlc-gate] review-card 需要 --file');
        const res = generateReviewCard({ repoRoot, target: file });
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] review-card: ok=${res.ok}\n${res.message}\n`);
      }

      case 'review-card-payload': {
        const file = h.firstVal(['file']) || p.positionals[0];
        const signer = h.firstVal(['signer']) || '';
        if (!file || !signer) {
          return emitResult({ ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message: 'review-card-payload 需要 --file <文档> --signer <非作者人类 id|姓名> --role <R#> [--date YYYY-MM-DD]' }, 2, '[sdlc-gate] review-card-payload 需要 --file 与 --signer');
        }
        const res = reviewCardPayload({ repoRoot, target: file, signer, role: h.firstVal(['role']) || undefined, date: h.firstVal(['date']) || undefined });
        if (jsonMode) return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1));
        if (res.ok) { process.stdout.write(String(res.payload)); return 0; }
        return emitResult(res, res.exitCode ?? 1, `[sdlc-gate] review-card-payload: ok=false\n${res.message}\n`);
      }

      case 'review-card-sign': {
        const file = h.firstVal(['file']) || p.positionals[0];
        const signer = h.firstVal(['signer']) || '';
        if (!file || !signer) {
          return emitResult({ ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message: 'review-card-sign 需要 --file <文档> --signer <非作者人类 id|姓名> --role <R#> [--date YYYY-MM-DD] --signature <签名文件|base64>' }, 2, '[sdlc-gate] review-card-sign 需要 --file 与 --signer');
        }
        const res = reviewCardSign({
          repoRoot, target: file, signer,
          role: h.firstVal(['role']) || undefined,
          date: h.firstVal(['date']) || undefined,
          signature: h.firstVal(['signature']) || undefined,
        });
        return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] review-card-sign: ok=${res.ok}\n${res.message}\n`);
      }

      case 'obligations': {
        const type = h.firstVal(['type']) || p.positionals[0] || '';
        if (!type) return emitResult({ ok: false, exitCode: 2, message: 'obligations 需要 --type <文档类型，如 RELEASE/ITER/DELIVERY/TC/BUG>' }, 2, '[sdlc-gate] obligations 需要 --type <TYPE>');
        const res = organizationObligationsForType(type);
        const human = `[sdlc-gate] obligations: type=${res.docType || type} count=${res.obligations.length}\n${res.message}\n` +
          res.obligations.map(o => `  - ${o.field}: ${o.action}`).join('\n') + (res.obligations.length ? '\n' : '');
        return emitResult(res, res.ok ? 0 : 1, human);
      }

      case 'runners': {
        const action = (p.subAction || 'capability').toLowerCase();
        if (action !== 'capability') return emitResult({ ok: false, exitCode: 2, message: `未知 runners 子动作：${action}（支持 capability）` }, 2, `[sdlc-gate] 未知 runners 子动作：${action}\n`);
        const cap = getRunnerCapability(repoRoot, h.firstVal(['skill']));
        return emitResult({ ok: true, exitCode: 0, ...cap }, 0, `[sdlc-gate] runners capability: mode=${cap.mode} can_auto_dispatch=${cap.can_auto_dispatch}\n${cap.reason}\n`);
      }

      case 'approve': {
        const file = h.firstVal(['file']) || paths[0] || p.positionals[0];
        const signer = h.firstVal(['signer']) || '';
        if (!file || !signer) {
          return emitResult({ ok: false, exitCode: 2, step: 'args', message: 'approve 必须同时提供 --file <文档> 与 --signer <actors.yaml 登记的非作者人类姓名或 id>' }, 2, '[sdlc-gate] approve 必须提供 --file 与 --signer');
        }
        const res = approveDocument({
          repoRoot,
          file,
          signer,
          role: h.firstVal(['role']) || undefined,
          date: h.firstVal(['date']) || undefined,
          signature: h.firstVal(['signature']) || undefined,
          skipKitLock,
        });
        const human = `[sdlc-gate] approve [${res.step}]: ok=${res.ok} exit=${res.exitCode}\n${res.message}\n`;
        return emitResult(res, res.exitCode, human);
      }

      case 'approval-payload': {
        const file = h.firstVal(['file']) || p.positionals[0];
        const signer = h.firstVal(['signer']) || '';
        if (!file || !signer) return emitResult({ ok: false, exitCode: 2, message: 'approval-payload 需要 --file <文档> --signer <签字人 id|姓名> [--role R1] [--date YYYY-MM-DD]' }, 2, '[sdlc-gate] approval-payload 缺少参数');
        const ctx = buildRepoContext({ repoRoot });
        const absTarget = path.isAbsolute(file) ? path.resolve(file) : (fs.existsSync(path.resolve(cwd, file)) ? path.resolve(cwd, file) : path.resolve(repoRoot, file));
        const doc = ctx.docs.find(d => path.resolve(d.absPath) === absTarget);
        if (!doc) return emitResult({ ok: false, exitCode: 1, message: `无法识别的文档：${file}` }, 1, `[sdlc-gate] 无法识别的文档：${file}\n`);
        const actor = loadActors(repoRoot).find(a => a.id === signer || a.name === signer);
        const role = String(h.firstVal(['role']) || actor?.roles?.[0] || 'R10').toUpperCase();
        const date = String(h.firstVal(['date']) || new Date().toISOString().slice(0, 10));
        const payload = buildApprovalPayload({ file: doc.relPath, contentSha256: computeContentHash(doc.raw), signerId: actor?.id || signer, signerName: actor?.name || signer, role, date });
        if (jsonMode) return emitResult({ ok: true, exitCode: 0, payload, content_sha256: computeContentHash(doc.raw), role, date }, 0, '');
        process.stdout.write(payload);
        return 0;
      }

      case 'exception-payload': {
        const file = h.firstVal(['file']) || p.positionals[0] || '';
        const actorArg = h.firstVal(['actor']) || '';
        const expiresAt = h.firstVal(['expires']) || '';
        const compensatingReviewBy = h.firstVal(['compensating-review']) || '';
        const reason = h.firstVal(['reason']) || '';
        if (!file || !actorArg || !expiresAt || !compensatingReviewBy || !reason) return emitResult({ ok: false, exitCode: 2, message: 'exception-payload 需要 --file --actor --expires <ISO 日期时间> --compensating-review <ISO 日期时间（不是 TASK 编号）> --reason' }, 2, '[sdlc-gate] exception-payload 缺少参数\n');
        const prep = prepareExceptionFields({
          repoRoot, file, actor: actorArg, expiresAt, compensatingReviewBy, reason,
          id: h.firstVal(['id']) || undefined,
          taskCode: h.firstVal(['task-code']) || undefined,
          createdAt: h.firstVal(['created-at']) || undefined,
          emergencyType: h.firstVal(['type']) || undefined,
          allowEffective: h.has('allow-effective'),
        });
        if (!prep.ok) return emitResult({ ok: false, exitCode: prep.exitCode, rule_id: prep.rule_id, message: prep.message }, prep.exitCode, `[sdlc-gate] exception-payload: ${prep.message}\n`);
        const payload = buildExceptionPayload({ ...prep.fields });
        const out = {
          ok: true, exitCode: 0, payload,
          exception_id: prep.fields.exception_id,
          target: prep.fields.target,
          file_sha256: prep.fields.file_sha256,
          emergency_type: prep.fields.emergency_type,
          created_at: prep.fields.created_at,
          expires_at: prep.fields.expires_at,
          compensating_review_by: prep.fields.compensating_review_by,
          compensating_task_code: prep.fields.compensating_task_code,
          compensating_task_path: prep.fields.compensating_task,
          compensating_task_sha256: prep.fields.compensating_task_sha256,
          allow_effective: prep.fields.allow_effective,
          granted_by: prep.fields.granted_by,
          granted_by_id: prep.fields.granted_by_id,
          granted_role: prep.fields.granted_role,
        };
        if (jsonMode) return emitResult(out, 0, '');
        process.stdout.write(payload);
        return 0;
      }

      case 'audit': {
        const action = (p.subAction || 'verify').toLowerCase();
        if (action === 'verify') {
          const res = verifyAuditLog(repoRoot, h.firstVal(['file']) || undefined);
          return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] audit verify: ${res.message}\n`);
        }
        if (action === 'export') {
          const out = h.firstVal(['out']) || '.sdlc/audit/export.json';
          const res = exportAuditLog(repoRoot, out);
          return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] audit export: ${res.message}\n`);
        }
        if (action === 'push') {
          const url = h.firstVal(['url']);
          if (!url) return emitResult({ ok: false, exitCode: 2, message: 'audit push 需要 --url <远端审计接收地址>' }, 2, '[sdlc-gate] audit push 需要 --url\n');
          const res = pushAuditLog({ repoRoot, url, token: h.firstVal(['token']) || undefined, initAnchor: h.has('init-anchor') });
          return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] audit push: ${res.message}\n`);
        }
        return emitResult({ ok: false, exitCode: 2, message: `未知 audit 子动作：${action}（支持 verify|export|push）` }, 2, `[sdlc-gate] 未知 audit 子动作：${action}\n`);
      }

      case 'exception': {
        const action = (p.subAction || 'list').toLowerCase();
        if (action === 'create') {
          const fileArg = h.firstVal(['file']) || p.positionals[0] || '';
          const res = createException({
            repoRoot, file: fileArg, reason: h.firstVal(['reason']) || '', expiresAt: h.firstVal(['expires']) || '',
            compensatingReviewBy: h.firstVal(['compensating-review']) || '', actor: h.firstVal(['actor']) || '',
            role: h.firstVal(['role']) || undefined, signature: h.firstVal(['signature']) || undefined,
            taskCode: h.firstVal(['task-code']) || undefined, emergencyType: h.firstVal(['type']) || undefined,
            id: h.firstVal(['id']) || undefined, createdAt: h.firstVal(['created-at']) || undefined,
            allowEffective: h.has('allow-effective'),
          });
          return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] exception create: ${res.message}\n`);
        }
        if (action === 'list') {
          const res = listExceptions(repoRoot, { activeOnly: h.has('active') });
          return emitResult(res, 0, `[sdlc-gate] exception list: total=${res.total} active=${res.active}\n`);
        }
        if (action === 'verify') {
          const res = verifyExceptions(repoRoot);
          return emitResult(res, res.exitCode ?? (res.ok ? 0 : 1), `[sdlc-gate] exception verify: ${res.message}\n`);
        }
        return emitResult({ ok: false, exitCode: 2, message: `未知 exception 子动作：${action}（支持 create|list|verify）` }, 2, `[sdlc-gate] 未知 exception 子动作：${action}\n`);
      }

      case 'migrate': {
        const writeMode = h.has('write', 'Write', 'apply');
        const report = runMigrate({
          repoRoot,
          paths: allPaths.length ? allPaths : undefined,
          write: writeMode,
          today: h.firstVal(['date']) || undefined,
          to: h.firstVal(['to']) || undefined,
        });
        const exitCode = report.ok ? 0 : 1;
        const text = [
          `[sdlc-gate] migrate ${report.dryRun ? 'DRY-RUN（未写盘，加 --write 落盘）' : 'WRITE（已落盘）'}: scanned=${report.scanned} changed=${report.changed} unchanged=${report.unchanged} written=${report.writtenCount}`,
          ...report.files.filter((f) => f.changed || f.actions.length).slice(0, 60).map((f) => `  ${f.changed ? (writeMode ? '[已写入]' : '[计划修改]') : '[动作记录]'} ${f.relPath} (${f.fromStatus || '—'} → ${f.toStatus || '—'})`),
          ...(report.warnings.length ? ['警告：', ...report.warnings.map((w) => '  - ' + w)] : []),
        ].join('\n') + '\n';
        return emitResult(report, exitCode, text, { content: JSON.stringify(report, null, 2) + '\n' });
      }

      case 'context': {
        if (String(p.subAction || '').toLowerCase() === 'complete') {
          const res = completeRunLease({ repoRoot, run: h.firstVal(['run']) || '', status: (h.firstVal(['status']) || 'completed') === 'revoked' ? 'revoked' : 'completed', artifact: h.firstVal(['artifact']) || h.firstVal(['junit']) || undefined });
          return emitResult(res, res.exitCode, `[sdlc-gate] context complete: ok=${res.ok} ${res.message}\n`);
        }
        const skill = h.firstVal(['skill']) || '';
        const maxTokensRaw = h.firstVal(['max-tokens']);
        const res = buildContext({
          repoRoot,
          skill,
          feature: h.firstVal(['feature']) || undefined,
          task: h.firstVal(['task']) || undefined,
          tags: h.listVals(['tags']),
          maxTokens: maxTokensRaw ? Number(maxTokensRaw) : undefined,
          role: h.firstVal(['role']) || undefined,
          actor: h.firstVal(['actor']) || undefined,
          output: h.firstVal(['output']) || undefined,
        });
        const code = res.ok ? 0 : (res.exitCode || 2);
        // Non-json context output defaults to raw markdown for direct prompt consumption (unless --out given)
        if (!jsonMode && !h.firstVal(['out'])) {
          if (!res.ok) {
            process.stderr.write(`[sdlc-gate] context build 失败：${res.error || '未知错误'}\n`);
            return code;
          }
          process.stdout.write(res.markdown);
          return 0;
        }
        return emitResult(res, code, res.ok ? res.markdown : `[sdlc-gate] context build 失败：${res.error || '未知错误'}\n`, { content: res.ok ? res.markdown : '' });
      }

      case 'inventory': {
        const ctx = buildRepoContext({ repoRoot });
        const rep = buildInventory(ctx);
        return emitResult(rep, 0, rep.markdown, { content: rep.markdown });
      }

      case 'dependency-index': {
        const ctx = buildRepoContext({ repoRoot });
        const rep = buildDependencyIndex(ctx, { write: h.has('write', 'Write'), outPath: h.firstVal(['out']) });
        return emitResult(rep, 0, rep.markdown);
      }

      case 'sync-standards': {
        let sourceDir = h.firstVal(['source-dir', 'source']) || process.env.SDLC_KIT_STANDARDS || '';
        if (!sourceDir) {
          // Try pack home current.json kitPath
          const curJson = path.join(os.homedir(), '.sdlc-skills', 'current.json');
          if (fs.existsSync(curJson)) {
            try {
              const cur = JSON.parse(fs.readFileSync(curJson, 'utf8'));
              if (cur.kitPath) {
                const cand = path.join(cur.kitPath, 'docs', 'standards');
                if (fs.existsSync(cand)) sourceDir = cand;
              }
            } catch { /* ignore */ }
          }
        }
        if (!sourceDir) {
          const msg = 'sync-standards 未找到规范源目录：请用 -Source 指定规范源目录（即 --source-dir 指定 kit 的 docs/standards），或设置环境变量 SDLC_KIT_STANDARDS';
          return emitResult({ ok: false, exitCode: 2, command: 'sync-standards', message: msg }, 2, msg + '\n');
        }
        const rep = syncStandards({
          repoRoot,
          sourceDir: resolveInputPath(sourceDir, repoRoot, cwd),
          targetDir: h.firstVal(['target-dir']) ? resolveInputPath(h.firstVal(['target-dir'])!, repoRoot, cwd) : undefined,
          write: h.has('write', 'Write'),
          forceShrink: h.has('force-shrink', 'forceShrink'),
        });
        return emitResult(rep, rep.exitCode, `[sdlc-gate] sync-standards: exit=${rep.exitCode} ok=${rep.ok}\n${rep.message}\n`);
      }

      case 'check-diff': {
        const filesArg = h.rawListVals(['files']);
        const res = runCheckDiff({
          repoRoot,
          base: h.firstVal(['base']),
          files: filesArg.length ? filesArg : undefined,
          command: h.firstVal(['mode']) === 'lint' ? 'lint' : 'check',
          junit: h.firstVal(['junit']) ? resolveInputPath(h.firstVal(['junit'])!, repoRoot, cwd) : undefined,
          branch: h.firstVal(['branch']) || undefined,
        });
        return emitGate(res);
      }

      case 'metrics': {
        const rep = computeMetrics({
          repoRoot,
          inputPath: h.firstVal(['input']),
          outPath: h.firstVal(['out']) ? resolveInputPath(h.firstVal(['out'])!, repoRoot, cwd) : undefined,
          write: h.has('write', 'Write'),
          freezeBaseline: h.has('freeze-baseline'),
        });
        // Baseline tamper is a governance escalation -> exit 3
        const exitCode = !rep.baselineUntouched ? 3 : 0;
        return emitResult({ ...rep, exitCode }, exitCode, rep.markdown);
      }

      default: {
        const msg = `未知子命令：${p.sub}（运行 sdlc-gate --help 查看完整命令）`;
        return emitResult({ ok: false, exitCode: 2, message: msg }, 2, msg + '\n');
      }
    }
  } catch (err: any) {
    const msg = `引擎异常（环境/内部错误）：${err && err.stack ? err.stack : String(err)}`;
    process.stderr.write(msg + '\n');
    if (jsonMode) process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, error: String(err && err.message ? err.message : err) }, null, 2) + '\n');
    return EXIT_ENV;
  }
}

if (process.env.SDLC_GATE_NO_AUTORUN !== '1') {
  const code = main();
  process.exitCode = code;
}
