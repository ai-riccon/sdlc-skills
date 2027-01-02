import fs from 'node:fs';
import path from 'node:path';
import { META, PHASES } from './contracts';
import { buildRepoContext, Doc } from './doc-model';
import { exitCodeForFindings, finalizeFindings, resolveRepoRoot, runGate, EngineOptions } from './engine';
import { finding } from './finding';
import type { Finding, GateResult } from './types';
import {
  atomicWriteText, computeTaskDocpack, normalizeSliceFilter, refreshOrBuildTask, renderGeneratedRegion,
  runTaskSliceRule, sliceFiltersEqual
} from './docpack';
import { runReviewPack, runReviewSubmit, runReviewPackBundle, runReviewSubmitBundle } from './review';
import { stageCheck } from './stage';
import { runChangeImpact } from './rules/cr-impact';
import { formatReportText, runReport } from './report';
import type { ReportEnvError, ReportResult } from './report';
import { runArchive } from './archive';

export const EXIT_OK = 0;
export const EXIT_VIOLATION = 1;
export const EXIT_ENV = 2;

const VALUE_KEYS = new Set([
  'repo-root', 'path', 'openapi', 'junit', 'phase', 'task', 'file', 'files', 'report',
  'filter-fr', 'filter-ac', 'filter-module', 'author-session', 'date'
]);
const BOOL_KEYS = new Set(['json', 'all', 'help', 'version', 'clear-filter', 'recheck']);
const ALIAS_KEYS = new Map<string, string>([
  ['h', 'help'],
  ['v', 'version'],
  ['V', 'version']
]);

const ALLOWED_BY_COMMAND: Record<string, string[]> = {
  lint: ['repo-root', 'path', 'all', 'openapi', 'junit'],
  trace: ['repo-root', 'path', 'junit'],
  docpack: ['repo-root', 'path', 'task', 'filter-fr', 'filter-ac', 'filter-module', 'clear-filter'],
  'stage-check': ['repo-root', 'phase', 'task', 'junit'],
  review: ['repo-root', 'file', 'files', 'report', 'recheck', 'author-session'],
  change: ['repo-root', 'file'],
  archive: ['repo-root', 'file', 'date'],
  report: ['repo-root'],
};

const SUPPORTED_COMMANDS_TEXT = 'version、lint、docpack、trace、stage-check、review、change、archive、report';

interface ParsedArgs {
  positionals: string[];
  values: Map<string, string[]>;
  bools: Set<string>;
  unknownFlags: string[];
  missingValueFlags: string[];
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const values = new Map<string, string[]>();
  const bools = new Set<string>();
  const unknownFlags: string[] = [];
  const missingValueFlags: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (!a.startsWith('-') || a === '-') {
      positionals.push(a);
      continue;
    }
    const stripped = a.replace(/^--?/, '');
    const eq = stripped.indexOf('=');
    const rawName = eq >= 0 ? stripped.slice(0, eq) : stripped;
    const inlineVal = eq >= 0 ? stripped.slice(eq + 1) : undefined;
    const name = ALIAS_KEYS.get(rawName) || rawName;
    if (VALUE_KEYS.has(name)) {
      let val = inlineVal;
      let missing = false;
      if (val === undefined) {
        const next = argv[i + 1];
        if (next !== undefined && !(next.startsWith('-') && next !== '-' && !/^-\d/.test(next))) {
          val = next;
          i++;
        } else {
          missing = true;
        }
      }
      if (val === '') missing = true;
      if (missing) missingValueFlags.push('--' + rawName);
      if (!values.has(name)) values.set(name, []);
      values.get(name)!.push(val === undefined ? '' : val);
      continue;
    }
    if (BOOL_KEYS.has(name)) {
      if (inlineVal === 'false' || inlineVal === '0') bools.delete(name);
      else bools.add(name);
      continue;
    }
    unknownFlags.push(a);
  }
  return { positionals, values, bools, unknownFlags, missingValueFlags };
}

function helpText(): string {
  return [
    `sdlc-gate ${META.packVersion} — SDLC 结果正确性门禁（kit ${META.kitVersion}, template ${META.templateVersion}）`,
    '',
    '用法：node sdlc-gate.cjs <命令> [选项]',
    '',
    '通用选项：',
    '  --repo-root <dir>     项目根目录（默认从当前目录向上查找 .git 或 docs/00-governance）',
    '  --path <file|dir>     显式指定检查目标（可重复或逗号分隔；目录会扫描其中 Markdown）',
    '  --json                stdout 输出单一 JSON 对象',
    '  --help, -h            显示本帮助',
    '  --version, -V         打印 pack/kit/template 版本',
    '',
    '命令：',
    '  version                                              打印 pack/kit/template 版本（等价 --version）',
    '  lint [--path ...] [--all] [--openapi <yaml>] [--junit <xml>]',
    '                                                       文档结构/编号/契约/安全/可读性/切片正确性检查',
    '  docpack build|refresh|verify [--path <TASK> | --task <TASK编号>]',
    '         [--filter-fr ...] [--filter-ac ...] [--filter-module ...] [--clear-filter]',
    '                                                       任务包 §2 上游引用切片生成、刷新与快照/校验值校验',
    '  trace [--repo-root <dir>] [--path ...] [--junit <xml>]',
    '                                                       追溯矩阵/结构化引用/AC-TC-JUnit 覆盖检查',
    '  stage-check --phase G0..G8 [--task <TASK编号>] [--junit <xml>]',
    '                                                       阶段交付物存在性与结果正确性检查',
    '  review pack --file <文档> [--recheck] [--author-session <id>]',
    '                                                       输出独立 Critic 审查材料（目标/哈希/维度/内容/报告模板；--recheck 附上一轮阻断 findings）',
    '  review pack --files <doc1,doc2,...> [--author-session <id>]',
    '                                                       批量 Critic 审查材料（bundle_hash/targets[]/critic-report-bundle/v1 报告模板）',
    '  review submit --file <文档> --report <critic-report.json> [--author-session <id>]',
    '  review submit --files <doc1,doc2,...> --report <bundle-report.json> [--author-session <id>]',
    '                                                       校验 Critic 结果（结构/哈希绑定/会话隔离/规范条款证据/抽样复跑/阻断 findings）并记录到 .sdlc/reviews/（含周期 attempts 历史与记录哈希链；批量按目标写入单文档记录）',
    '                                                       --author-session 可用环境变量 SDLC_AUTHOR_SESSION 代替（策略 sessionIsolation=enforce 时必填）',
    '  change impact --file <CR> [--json]                   自动计算 CR 变更文档与全部关联文档，列出 change-impact 待评估/遗漏清单',
    '  archive --file <文档> [--date YYYYMMDD] [--json]      受控归档：将 docs/ 下原文档原样移动到 docs/.archive/YYYYMMDD/原相对路径（不覆盖已有归档，供替代版本文档流程使用）',
    '  report [--repo-root <dir>] [--json]                  只读结果观测：聚合审查通过率/尝试轮次/finding 分布、TASK 生成区体积、DELIVERY 证据与计划覆盖、受管文档计数（不写文件、不阻断）',
    '',
    '退出码：0 通过；1 结果不正确/门禁不通过；2 参数或环境错误。',
  ].join('\n');
}

function argsError(message: string, jsonMode: boolean): number {
  if (jsonMode) {
    process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message }, null, 2) + '\n');
  } else {
    process.stderr.write(`[sdlc-gate] ${message}\n`);
  }
  return EXIT_ENV;
}

function resolveRepoRootOpt(repoRootArg: string | undefined, cwd: string): string {
  if (repoRootArg) return path.resolve(cwd, repoRootArg);
  return resolveRepoRoot(cwd) || cwd;
}

function resolveInputPath(p: string, repoRoot: string, cwd: string): string {
  if (path.isAbsolute(p)) return path.normalize(p);
  const fromCwd = path.resolve(cwd, p);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(repoRoot, p);
}

function formatGateText(res: GateResult): string {
  const lines: string[] = [];
  lines.push(`[sdlc-gate] command=${res.command} ok=${res.ok} exitCode=${res.exitCode} checked=${res.checkedCount} findings=${res.findings.length} duration=${res.durationMs ?? 0}ms`);
  const errors = res.findings.filter(f => f.severity === 'error');
  const warns = res.findings.filter(f => f.severity === 'warning');
  lines.push(`errors=${errors.length} warnings=${warns.length}`);
  const byRule = new Map<string, Finding[]>();
  for (const f of res.findings) {
    if (!byRule.has(f.rule_id)) byRule.set(f.rule_id, []);
    byRule.get(f.rule_id)!.push(f);
  }
  const sortedRules = [...byRule.keys()].sort((a, b) => (byRule.get(b)?.length || 0) - (byRule.get(a)?.length || 0) || a.localeCompare(b));
  for (const rid of sortedRules) {
    const list = byRule.get(rid)!;
    lines.push(`  ${rid} (${list.length})`);
    for (const f of list.slice(0, 12)) lines.push(`    [${f.severity}] ${f.file}:${f.line} ${f.message}`);
    if (list.length > 12) lines.push(`    … 其余 ${list.length - 12} 条详见 --json`);
  }
  const notChecked = (res.extra as any)?.notChecked as string[] | undefined;
  if (notChecked && notChecked.length) lines.push(`未机器判定：${notChecked.join('；')}`);
  return lines.join('\n') + '\n';
}

function reviewPackPrompt(res: any): string {
  const lines: string[] = [];
  lines.push('# 独立 Critic 审查材料');
  lines.push('');
  lines.push(`- 目标：${res.target}`);
  lines.push(`- 类型：${res.doc_type}`);
  lines.push(`- 标题：${res.title}`);
  lines.push(`- 内容哈希：${res.target_hash}`);
  lines.push(`- 模式：${res.mode === 'recheck' ? '复检（核对原阻断关闭与改动区回归）' : '初始审查'}`);
  if (res.author_session) lines.push(`- 作者会话：${res.author_session}（Critic 会话必须与之隔离，critic_session.session_id 不得等于该值）`);
  if (res.review_policy) {
    lines.push(`- 证据策略：会话隔离=${res.review_policy.sessionIsolation}；规范条款证据=${res.review_policy.requireStandardsEvidence ? 'required' : 'off'}；抽样复跑=${res.review_policy.requireVerificationRuns ? 'required' : 'off'}；人类复核=${res.review_policy.requireManualReview ? 'required' : 'off'}`);
  }
  lines.push('');
  lines.push('## 审查要求');
  for (const s of res.instructions || []) lines.push(`- ${s}`);
  lines.push('');
  if (res.mode === 'recheck' && Array.isArray(res.previous_findings)) {
    lines.push('## 上一轮阻断 findings（须逐条核对关闭）');
    lines.push(`- 上一轮目标哈希：${res.previous_target_hash || ''}`);
    lines.push('```json');
    lines.push(JSON.stringify(res.previous_findings, null, 2));
    lines.push('```');
    lines.push('');
  }
  lines.push('## 审查维度（逐维覆盖）');
  for (const d of res.dimensions || []) {
    lines.push(`### ${d.id} — ${d.title}`);
    for (const c of d.criteria || []) lines.push(`- ${c}`);
  }
  lines.push('');
  lines.push('## 输出格式（critic-report/v1）');
  lines.push('```json');
  lines.push(JSON.stringify(res.report_template, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## 被审查文档内容');
  lines.push('```markdown');
  lines.push(String(res.target_content || '').replace(/\s+$/, ''));
  lines.push('```');
  return lines.join('\n') + '\n';
}

function reviewPackBundlePrompt(res: any): string {
  const lines: string[] = [];
  lines.push('# 独立 Critic 批量审查材料（critic-report-bundle/v1）');
  lines.push('');
  lines.push(`- 批量哈希：${res.bundle_hash}`);
  lines.push(`- 目标数：${(res.targets || []).length}`);
  if (res.author_session) lines.push(`- 作者会话：${res.author_session}（Critic 会话必须与之隔离，critic_session.session_id 不得等于该值）`);
  if (res.review_policy) {
    lines.push(`- 证据策略：会话隔离=${res.review_policy.sessionIsolation}；规范条款证据=${res.review_policy.requireStandardsEvidence ? 'required' : 'off'}；抽样复跑=${res.review_policy.requireVerificationRuns ? 'required' : 'off'}；人类复核=${res.review_policy.requireManualReview ? 'required' : 'off'}`);
  }
  for (const t of res.targets || []) {
    lines.push(`  - ${t.target}（${t.doc_type}）哈希=${t.target_hash} 标题=${t.title}${t.evidence_hash ? ` evidence_hash=${t.evidence_hash}` : ''}`);
  }
  lines.push('');
  lines.push('## 审查要求');
  for (const s of res.instructions || []) lines.push(`- ${s}`);
  lines.push('');
  lines.push('## 审查维度（逐维覆盖）');
  for (const d of res.dimensions || []) {
    lines.push(`### ${d.id} — ${d.title}`);
    for (const c of d.criteria || []) lines.push(`- ${c}`);
  }
  lines.push('');
  lines.push('## 输出格式（critic-report-bundle/v1）');
  lines.push('```json');
  lines.push(JSON.stringify(res.report_template, null, 2));
  lines.push('```');
  lines.push('');
  for (const t of res.targets || []) {
    lines.push(`## 目标文档：${t.target}（${t.target_hash}）`);
    lines.push('```markdown');
    lines.push(String(t.content || '').replace(/\s+$/, ''));
    lines.push('```');
    lines.push('');
  }
  return lines.join('\n') + '\n';
}

function stageText(res: any): string {
  const lines: string[] = [];
  lines.push(`[sdlc-gate] stage-check ${res.phase || ''}${res.phaseName ? `（${res.phaseName}）` : ''}: ok=${res.ok} exitCode=${res.exitCode} findings=${(res.findings || []).length}`);
  if (res.evidence?.length) lines.push(`证据：${res.evidence.join('；')}`);
  if (res.notChecked?.length) lines.push(`未机器判定：${res.notChecked.join('；')}`);
  for (const f of res.findings || []) lines.push(`  [${f.rule_id}] ${f.file}:${f.line} ${f.message}`);
  return lines.join('\n') + '\n';
}

export function main(rawArgv?: string[]): number {
  const argv = rawArgv || process.argv.slice(2);
  const jsonHint = argv.some(a => a === '--json' || a === '--json=true');
  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (Number.isFinite(major) && major < META.minNodeMajor) {
    return argsError(`Node.js 版本过低：当前 ${process.versions.node}，要求 >= ${META.minNodeMajor}`, jsonHint);
  }

  const p = parseArgs(argv);
  const firstPos = p.positionals[0];
  const firstLower = firstPos ? firstPos.toLowerCase() : '';
  if (firstLower && firstLower !== 'version' && !Object.prototype.hasOwnProperty.call(ALLOWED_BY_COMMAND, firstLower)
    && !p.bools.has('help') && !p.bools.has('version')) {
    return argsError(`未知子命令：${firstPos}（命令不存在或已在 v4.0 移除；支持 ${SUPPORTED_COMMANDS_TEXT}）`, jsonHint);
  }
  if (p.unknownFlags.length > 0) return argsError('未知参数（拒绝静默忽略）：' + p.unknownFlags.join(', '), jsonHint);
  if (p.missingValueFlags.length > 0) return argsError('值参数缺值（拒绝静默按空值处理）：' + p.missingValueFlags.join(', '), jsonHint);

  const jsonMode = p.bools.has('json');
  const getVal = (k: string): string | undefined => {
    const arr = p.values.get(k);
    return arr && arr.length ? arr[arr.length - 1] : undefined;
  };
  const getList = (k: string): string[] => {
    const out: string[] = [];
    for (const v of p.values.get(k) || []) {
      for (const part of String(v).split(',').map(s => s.trim()).filter(Boolean)) out.push(part);
    }
    return out;
  };
  const outputVersion = (): number => {
    const info = { packVersion: META.packVersion, kitVersion: META.kitVersion, templateVersion: META.templateVersion };
    if (jsonMode) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`sdlc-gate ${info.packVersion} (kit ${info.kitVersion}, template ${info.templateVersion})\n`);
    return EXIT_OK;
  };

  if (p.bools.has('help')) {
    process.stdout.write(helpText() + '\n');
    return EXIT_OK;
  }
  if (p.bools.has('version')) return outputVersion();
  if (p.positionals.length === 0) {
    if (jsonMode) return argsError(`缺少子命令（支持 ${SUPPORTED_COMMANDS_TEXT}）`, true);
    process.stdout.write(helpText() + '\n');
    return EXIT_ENV;
  }

  const sub = p.positionals[0].toLowerCase();
  const rest = p.positionals.slice(1);

  if (sub === 'version') {
    if (rest.length > 0) return argsError('version 不接受位置参数', jsonMode);
    for (const k of [...p.values.keys(), ...p.bools]) if (k !== 'json') return argsError(`参数 --${k} 不适用于 version`, jsonMode);
    return outputVersion();
  }
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_BY_COMMAND, sub)) {
    return argsError(`未知子命令：${p.positionals[0]}（命令不存在或已在 v4.0 移除；支持 ${SUPPORTED_COMMANDS_TEXT}）`, jsonMode);
  }
  const allowedFlags = new Set<string>(['json', ...ALLOWED_BY_COMMAND[sub]]);
  for (const k of [...p.values.keys(), ...p.bools]) {
    if (!allowedFlags.has(k)) return argsError(`参数 --${k} 不适用于子命令 ${sub}`, jsonMode);
  }

  const cwd = process.cwd();
  const repoRoot = resolveRepoRootOpt(getVal('repo-root'), cwd);

  const emit = (obj: any, exitCode: number, human: string): number => {
    if (jsonMode) process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
    else process.stdout.write(human.endsWith('\n') ? human : human + '\n');
    return exitCode;
  };

  try {
    if (sub === 'lint' || sub === 'trace') {
      if (rest.length > 0) return argsError(`${sub} 不接受位置参数（请使用 --path）`, jsonMode);
      const paths = getList('path').map(pth => resolveInputPath(pth, repoRoot, cwd));
      const openapiArg = getVal('openapi');
      const junitArg = getVal('junit');
      const eo: EngineOptions = {
        repoRoot,
        cwd,
        command: sub,
        paths: paths.length ? paths : undefined,
        openapi: openapiArg ? resolveInputPath(openapiArg, repoRoot, cwd) : undefined,
        junit: junitArg ? resolveInputPath(junitArg, repoRoot, cwd) : undefined,
      };
      const res = runGate(eo);
      return emit(res, res.exitCode, formatGateText(res));
    }

    if (sub === 'docpack') {
      const action = (rest[0] || 'verify').toLowerCase();
      if (rest.length > 1) return argsError('docpack 仅接受一个子动作（build|refresh|verify）', jsonMode);
      if (!['build', 'refresh', 'verify'].includes(action)) return argsError(`未知 docpack 子动作：${action}（支持 build|refresh|verify）`, jsonMode);
      const ctx = buildRepoContext({ repoRoot, cwd });
      const inputPaths = getList('path').map(pth => resolveInputPath(pth, repoRoot, cwd));
      const taskCode = getVal('task');
      let taskDocs: Doc[] = [];
      if (inputPaths.length > 0) {
        const absSet = new Set(inputPaths.map(pth => path.resolve(pth).toLowerCase()));
        taskDocs = ctx.docs.filter(d => {
          if (d.type !== 'TASK') return false;
          const absLower = path.resolve(d.absPath).toLowerCase();
          if (absSet.has(absLower)) return true;
          return inputPaths.some(pth => {
            try {
              return fs.statSync(pth).isDirectory() && absLower.startsWith(path.resolve(pth).toLowerCase() + path.sep);
            } catch { return false; }
          });
        });
      } else if (taskCode) {
        taskDocs = (ctx.docsByCode.get(taskCode) || []).filter(d => d.type === 'TASK');
      } else {
        taskDocs = ctx.docs.filter(d => d.type === 'TASK');
      }
      taskDocs = taskDocs.sort((a, b) => a.absPath.localeCompare(b.absPath, 'en'));

      const frList = getList('filter-fr');
      const acList = getList('filter-ac');
      const modList = getList('filter-module').join(',');
      const cliFilterRaw = (frList.length || acList.length || modList)
        ? { fr: frList.length ? frList : undefined, ac: acList.length ? acList : undefined, module: modList || undefined }
        : undefined;
      const cliFilter = normalizeSliceFilter(cliFilterRaw);
      const clearFilter = p.bools.has('clear-filter');
      if (cliFilter && clearFilter) {
        return argsError('docpack 不能同时使用 --clear-filter 与 --filter-fr/--filter-ac/--filter-module', jsonMode);
      }

      const findings: Finding[] = [];
      const results: any[] = [];
      const SOFT_GENERATED_BYTES = 64 * 1024;
      const topSourceOf = (bytesBySource?: Record<string, number>): { code: string; bytes: number; kb: number } | null => {
        if (!bytesBySource) return null;
        let best: { code: string; bytes: number } | null = null;
        for (const [code, bytes] of Object.entries(bytesBySource)) {
          if (!best || bytes > best.bytes) best = { code, bytes };
        }
        return best ? { code: best.code, bytes: best.bytes, kb: Number((best.bytes / 1024).toFixed(1)) } : null;
      };
      const sizeInfo = (generatedBytes: number, totalBytes: number, bytesBySource?: Record<string, number>) => {
        const top = topSourceOf(bytesBySource);
        return {
          generatedBytes,
          generatedKB: Number((generatedBytes / 1024).toFixed(1)),
          totalBytes,
          totalKB: Number((totalBytes / 1024).toFixed(1)),
          sizeWarning: generatedBytes > SOFT_GENERATED_BYTES
            ? `生成区 ${(generatedBytes / 1024).toFixed(0)}KB 超过建议上限 ${SOFT_GENERATED_BYTES / 1024}KB${top ? `（最大来源 ${top.code} ${top.kb}KB）` : ''}：请收窄 §2 需读章节/过滤范围或拆分任务，确保保留任务必需上下文的同时控制体积`
            : null,
          ...(top ? { maxSourceCode: top.code, maxSourceKB: top.kb } : {}),
        };
      };
      if (action === 'build' || action === 'refresh') {
        if (taskDocs.length === 0) {
          findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, `docpack ${action} 未找到目标任务包（用 --path 或 --task 指定）`));
        }
        for (const t of taskDocs) {
          const r = refreshOrBuildTask(t, ctx, { filter: cliFilter || undefined, clearFilter });
          if (r.error) {
            results.push({ file: t.relPath, ok: false, written: false, error: r.error });
            findings.push(finding(r.rule_id || 'TASK-UPSTREAM-MISSING', t.relPath, 1, r.error));
          } else {
            const changed = t.raw.replace(/\r\n/g, '\n') !== r.raw.replace(/\r\n/g, '\n');
            if (changed) atomicWriteText(t.absPath, r.raw);
            const genBytes = r.docpack ? Buffer.byteLength(renderGeneratedRegion(r.docpack), 'utf8') : 0;
            results.push({
              file: t.relPath, ok: true, written: true, changed,
              sliceCount: r.docpack?.slices?.length ?? 0,
              declaredSectionSet: r.docpack?.declaredSectionSet || [],
              contextCoverage: r.docpack?.coverage ?? null,
              contextBytesBySource: r.docpack?.context_bytes_by_source || {},
              ...sizeInfo(genBytes, Buffer.byteLength(r.raw, 'utf8'), r.docpack?.context_bytes_by_source),
            });
          }
        }
      } else {
        if (taskDocs.length === 0) {
          findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, 'docpack verify 未找到任何 TASK 文档（用 --path 或 --task 指定）'));
        } else {
          const requested = clearFilter ? null : cliFilter;
          for (const t of taskDocs) {
            const before = findings.length;
            const persisted = normalizeSliceFilter(t.frontmatter?.slice_filter);
            if ((cliFilter || clearFilter) && !sliceFiltersEqual(persisted, requested)) {
              findings.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1, `verify 过滤参数与任务包持久化的 frontmatter.slice_filter 不一致（持久化=${JSON.stringify(persisted)}，校验参数=${JSON.stringify(requested)}）；请先运行 docpack build/refresh 持久化过滤后再 verify`));
            }
            findings.push(...runTaskSliceRule(ctx, [t]));
            const localFindings = findings.slice(before);
            const dpv = computeTaskDocpack(t, ctx);
            const genBytes = Buffer.byteLength(renderGeneratedRegion(dpv), 'utf8');
            results.push({
              file: t.relPath, ok: !localFindings.some(f => f.severity === 'error'),
              findingCount: localFindings.length,
              contextCoverage: dpv.coverage ?? null,
              contextBytesBySource: dpv.context_bytes_by_source || {},
              ...sizeInfo(genBytes, Buffer.byteLength(t.raw, 'utf8'), dpv.context_bytes_by_source),
            });
          }
        }
      }

      const finalFindings = finalizeFindings(findings);
      let exitCode = taskDocs.length === 0 ? EXIT_ENV : exitCodeForFindings(finalFindings);
      if (taskDocs.length > 0 && finalFindings.some(f => f.rule_id === 'GATE-ENV-NO-DOCS')) exitCode = EXIT_ENV;
      const payload = {
        ok: exitCode === 0,
        exitCode,
        command: `docpack ${action}`,
        writeMode: action !== 'verify',
        tasks: results,
        findings: finalFindings,
      };
      const sizeSuffix = (r: any) => typeof r.generatedKB === 'number' ? ` [生成区 ${r.generatedKB}KB / 总计 ${r.totalKB}KB]${r.sizeWarning ? ' ⚠ ' + r.sizeWarning : ''}` : '';
      const topSourcesLine = (r: any) => {
        const map = r.contextBytesBySource;
        if (!map || typeof map !== 'object') return '';
        const top = Object.entries(map as Record<string, number>)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([code, bytes]) => `${code} ${(bytes / 1024).toFixed(1)}KB`);
        return top.length ? `\n    来源 Top: ${top.join('，')}` : '';
      };
      const human = `[sdlc-gate] docpack ${action}: ok=${payload.ok} tasks=${taskDocs.length} exitCode=${exitCode}\n` +
        results.map(r => `  ${r.ok ? 'OK' : 'FAIL'} ${r.file}${r.error ? ' — ' + r.error : r.written ? ` (written, changed=${r.changed})` : ''}${sizeSuffix(r)}${topSourcesLine(r)}`).join('\n') +
        (finalFindings.length ? '\n' + finalFindings.map(f => `  [${f.rule_id}] ${f.file}:${f.line} ${f.message}`).join('\n') : '') + '\n';
      return emit(payload, exitCode, human);
    }

    if (sub === 'stage-check') {
      if (rest.length > 0) return argsError('stage-check 不接受位置参数（请使用 --phase）', jsonMode);
      const phaseArg = getVal('phase');
      if (!phaseArg) return argsError('stage-check 需要 --phase G0..G8', jsonMode);
      const phaseId = phaseArg.toUpperCase();
      if (!(PHASES.phases || []).some((x: any) => x.id === phaseId)) {
        return argsError(`未知阶段：${phaseArg}（可选 ${(PHASES.phases || []).map((x: any) => x.id).join('/')}）`, jsonMode);
      }
      const taskArg = getVal('task');
      const junitArg = getVal('junit');
      const res = stageCheck({
        repoRoot,
        phase: phaseId,
        task: taskArg || undefined,
        junit: junitArg ? resolveInputPath(junitArg, repoRoot, cwd) : undefined,
        cwd,
      });
      return emit(res, res.exitCode, stageText(res));
    }

    if (sub === 'change') {
      const action = (rest[0] || '').toLowerCase();
      if (rest.length > 1) return argsError('change 仅接受一个子动作（impact）', jsonMode);
      if (action !== 'impact') return argsError('change 需要子动作 impact', jsonMode);
      const fileArg = getVal('file');
      if (!fileArg) return argsError('change impact 需要 --file <CR 路径>', jsonMode);
      const res = runChangeImpact({ repoRoot, file: fileArg, cwd });
      const lines: string[] = [];
      lines.push(`[sdlc-gate] change impact: ok=${res.ok} complete=${res.complete} cr=${res.cr_code || ''} changed=${res.changed.length} related=${res.related.length} missing=${res.missing.length}`);
      lines.push(`- 目标文档：${res.targets.map((x) => `${x.code || x.relPath} (${x.active ? '活动' : '归档/非活动'})`).join(', ') || '(无)'}`);
      lines.push(`- 实际变更文档：${res.changed.map((x) => `${x.relPath}[${x.disposition || '缺失，期望=' + x.expected}]`).join(', ') || '(无)'}`);
      for (const r of res.related) {
        lines.push(`  [${r.disposition ? '已登记:' + r.disposition : '缺失'}] ${r.code || r.relPath} ${r.relPath} <= ${r.relatedTo.join(', ')}`);
      }
      lines.push(res.message);
      for (const f of res.findings) lines.push(`  [${f.rule_id}] ${f.file}:${f.line} ${f.message}`);
      return emit(res, res.exitCode, lines.join('\n') + '\n');
    }

    if (sub === 'archive') {
      if (rest.length > 0) return argsError('archive 不接受位置参数（仅支持 --file 与 --date）', jsonMode);
      const fileArg = getVal('file');
      if (!fileArg) return argsError('archive 需要 --file <文档路径>', jsonMode);
      const res = runArchive({ repoRoot, file: fileArg, date: getVal('date'), cwd });
      const human = res.ok
        ? `[sdlc-gate] archive: OK ${res.message} (bytes=${res.bytes}, ${res.sha256})\n`
        : `[sdlc-gate] archive: FAIL ${res.message}\n`;
      return emit(res, res.exitCode, human);
    }

    if (sub === 'report') {
      if (rest.length > 0) return argsError('report 不接受位置参数（仅支持 --repo-root 与 --json）', jsonMode);
      const res = runReport({ repoRoot, cwd, json: jsonMode });
      if (res.exitCode === EXIT_ENV || !('summary' in res)) {
        if (jsonMode) return emit(res, res.exitCode, '');
        process.stderr.write(`[sdlc-gate] report 失败：${(res as ReportEnvError).message || '环境错误'}\n`);
        return res.exitCode;
      }
      return emit(res, res.exitCode, jsonMode ? '' : formatReportText(res as ReportResult));
    }

    if (sub === 'review') {
      const action = (rest[0] || '').toLowerCase();
      if (rest.length > 1) return argsError('review 仅接受一个子动作（pack|submit）', jsonMode);
      if (action !== 'pack' && action !== 'submit') return argsError('review 需要子动作 pack|submit', jsonMode);
      const fileArg = getVal('file');
      const filesArg = getList('files');
      const authorSession = getVal('author-session') || String(process.env.SDLC_AUTHOR_SESSION || '').trim() || undefined;
      if (fileArg && p.values.has('files')) return argsError('--file 与 --files 互斥（单文档或批量二选一）', jsonMode);
      if (!fileArg && filesArg.length === 0) return argsError(`review ${action} 需要 --file <文档> 或 --files <doc1,doc2,...>`, jsonMode);
      if (action === 'pack') {
        if (getVal('report')) return argsError('--report 仅用于 review submit', jsonMode);
        if (!fileArg) {
          if (p.bools.has('recheck')) return argsError('--recheck 仅支持单文档 review pack --file <文档>', jsonMode);
          const res = runReviewPackBundle({ repoRoot, files: filesArg, cwd, authorSession });
          if (jsonMode) return emit(res, res.exitCode, '');
          if (res.ok) {
            process.stdout.write(reviewPackBundlePrompt(res));
            return EXIT_OK;
          }
          process.stderr.write(`[sdlc-gate] review pack 失败：${res.message}\n`);
          return res.exitCode;
        }
        const res = runReviewPack({ repoRoot, file: fileArg, cwd, recheck: p.bools.has('recheck'), authorSession });
        if (jsonMode) return emit(res, res.exitCode, '');
        if (res.ok) {
          process.stdout.write(reviewPackPrompt(res));
          return EXIT_OK;
        }
        process.stderr.write(`[sdlc-gate] review pack 失败：${res.message}\n`);
        return res.exitCode;
      }
      if (p.bools.has('recheck')) return argsError('--recheck 仅用于 review pack', jsonMode);
      const reportArg = getVal('report');
      if (!reportArg) return argsError('review submit 需要 --report <critic-report.json>', jsonMode);
      if (!fileArg) {
        const res = runReviewSubmitBundle({ repoRoot, files: filesArg, report: reportArg, cwd, authorSession });
        if (jsonMode) return emit(res, res.exitCode, '');
        const lines: string[] = [];
        lines.push(`[sdlc-gate] review submit: ok=${res.ok} exitCode=${res.exitCode} targets=${(res.results || []).length} bundle_hash=${res.bundle_hash || ''} verdict=${res.verdict || ''} blocking=${res.blocking_count ?? 0}`);
        lines.push(res.message);
        for (const r of res.results || []) lines.push(`  ${r.target}: verdict=${r.verdict} blocking=${r.blocking_count} findings=${r.finding_count}${r.attempt ? ` attempt=${r.attempt}` : ''} → ${r.result_path}`);
        for (const f of res.findings || []) lines.push(`  [${f.rule_id}] ${f.file}:${f.line} ${f.message}`);
        return emit(res, res.exitCode, lines.join('\n') + '\n');
      }
      const res = runReviewSubmit({ repoRoot, file: fileArg, report: reportArg, cwd, authorSession });
      const human = `[sdlc-gate] review submit: ok=${res.ok} exitCode=${res.exitCode} target=${res.target || ''} verdict=${res.verdict || ''} blocking=${res.blocking_count ?? 0}${res.attempt ? ` attempt=${res.attempt}` : ''}\n${res.message}\n` +
        (res.result_path ? `结果：${res.result_path}\n` : '') +
        (res.findings || []).map(f => `  [${f.rule_id}] ${f.file}:${f.line} ${f.message}`).join('\n') +
        ((res.findings || []).length ? '\n' : '');
      return emit(res, res.exitCode, human);
    }

    return argsError(`未知子命令：${sub}`, jsonMode);
  } catch (err: any) {
    const msg = `引擎异常（环境/内部错误）：${err && err.message ? err.message : String(err)}`;
    if (jsonMode) process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, rule_id: 'GATE-ENV-INTERNAL', message: msg }, null, 2) + '\n');
    else process.stderr.write(`[sdlc-gate] ${msg}\n`);
    return EXIT_ENV;
  }
}

if (process.env.SDLC_GATE_NO_AUTORUN !== '1') {
  process.exitCode = main();
}
