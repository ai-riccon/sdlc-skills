import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { colIndex, ID_PATTERNS, matchesIdKind, STATUS } from '../contracts';
import { Doc, RepoContext, isExceptionValid } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { isPlaceholderText, nonAllDashRows, proseTextNodes } from '../rule-utils';

export function globToRegex(glob: string): RegExp {
  let g = String(glob || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  let out = '^';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*') {
      if (g[i + 1] === '*') {
        i++; // consume second *
        if (g[i + 1] === '/') { i++; out += '(?:.*/)?'; }
        else out += '.*';
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('.+^${}()|[]\\'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out, 'u');
}

export function matchAnyGlob(fileRel: string, globs: string[]): boolean {
  const norm = fileRel.replace(/\\/g, '/').replace(/^\.\//, '');
  return globs.some(g => globToRegex(g).test(norm));
}

export function escapeAttributionIssues(d: Doc, kind: 'cr' | 'bug'): string[] {
  const msgs: string[] = [];
  const fm = d.frontmatter || {};
  const stageKeys = ['root_cause_stage', 'escaped_upstream_doc', 'should_gate_have_caught'];
  for (const k of stageKeys) {
    if (!(k in fm) || fm[k] === null || String(fm[k]).trim() === '') {
      msgs.push(`【逃逸归因必填】frontmatter 缺少必填字段 ${k}（P3 逃逸归因与 48h 规则回流要求）`);
    }
  }
  const concl = kind === 'cr'
    ? String(d.kv['结论'] || d.fields['结论'] || '').trim()
    : String(d.fields['当前状态'] || d.kv['当前状态'] || '').trim();
  const isClosed = kind === 'cr' ? concl === '已完成' : ['已关闭', 'closed', '已解决'].includes(concl);
  if (!isClosed) return msgs; // 未关闭时允许“待归因”，但字段必须存在

  const validStages = ['requirement', 'design', 'contract', 'task_pack', 'implementation', 'test', 'ops'];
  const stage = String(fm.root_cause_stage || '').trim();
  if (!validStages.includes(stage)) {
    msgs.push(`【逃逸归因必填】${kind.toUpperCase()} 关闭前 root_cause_stage 必须为 ${validStages.join('|')}，当前=${stage || '(空)'}`);
  }
  const upstream = String(fm.escaped_upstream_doc || '').trim();
  if (['requirement', 'design', 'contract', 'task_pack'].includes(stage)) {
    if (!upstream || upstream === '—' || upstream === '无' || !/(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK)-[A-Za-z0-9-]+/.test(upstream)) {
      msgs.push(`【逃逸归因必填】上游阶段根因（${stage}）关闭前 escaped_upstream_doc 必须填写根因所在的上游文档编号，当前=${upstream || '(空)'}`);
    }
  }
  const caught = String(fm.should_gate_have_caught || '').trim();
  if (!['yes', 'semantic', 'novel'].includes(caught)) {
    msgs.push(`【逃逸归因必填】关闭前 should_gate_have_caught 必须为 yes|semantic|novel，当前=${caught || '(空)'}`);
  }
  if (caught === 'yes' || caught === 'semantic') {
    const imp = String(fm.gate_improvement_ref || fm['门禁改进项'] || '').trim();
    if (!imp || imp === '—' || imp === '无') {
      msgs.push(`【48h 规则回流】should_gate_have_caught=${caught} 的${kind.toUpperCase()}关闭前必须在 gate_improvement_ref 关联门禁改进项（yes→新增规则+变异用例编号/PR；semantic→新增 Rubric+Golden Eval 案例 PR），当前=${imp || '(空)'}`);
    }
  }
  return msgs;
}

export function runCrGateRules(ctx: RepoContext, opts: { taskCode?: string; onlyUnsettled?: boolean; blockUnsettled?: boolean } = {}): Finding[] {
  const out: Finding[] = [];
  const crDocs = ctx.docs.filter(d => d.type === 'CR');

  // Determine scope codes from task if provided
  let scopedTargetCodes: Set<string> | null = null;
  if (opts.taskCode) {
    const taskDoc = (ctx.docsByCode.get(opts.taskCode) || []).find(d => d.type === 'TASK');
    if (taskDoc) {
      scopedTargetCodes = new Set<string>([opts.taskCode]);
      for (const fld of ['所属特性', '所属模块', '所属总纲']) {
        const v = String(taskDoc.fields[fld] || '');
        for (const m of v.matchAll(/(FEAT|MOD|PRD)-[A-Za-z0-9-]+/g)) scopedTargetCodes.add(m[0]);
      }
      for (const r of taskDoc.tables.flatMap(t => t.rows)) {
        const joined = r.cells.join(' ');
        for (const m of joined.matchAll(/(PRD|MOD|FEAT|TD|API|DB)-[A-Za-z0-9-]+/g)) scopedTargetCodes.add(m[0]);
      }
    }
  }

  for (const d of crDocs) {
    const crSpec = STATUS.cr;
    const conclRaw = String(d.kv['结论'] || d.fields['结论'] || d.frontmatter['结论'] || '').trim();
    const confirmRaw = String(d.kv['提出方确认'] || d.fields['提出方确认'] || d.frontmatter['提出方确认'] || '').trim();

    if (!(crSpec.conclusionEnum as string[]).includes(conclRaw)) {
      out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR 结论必须为受控状态机枚举（${crSpec.conclusionEnum.join('/')}），实际=${conclRaw || '(空)'}（禁止保留模板斜杠选项“接受 / 部分接受 / 不接受”）`));
    }
    if (!(crSpec.confirmEnum as string[]).includes(confirmRaw)) {
      out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('提出方确认'), `CR 提出方确认必须为（${crSpec.confirmEnum.join('/')}），实际=${confirmRaw || '(空)'}`));
    }

    // 逃逸归因三字段（48h 规则回流 SLA）：字段必须存在；关闭态必须填写真实枚举并关联门禁改进项
    const ea = escapeAttributionIssues(d, 'cr');
    for (const msg of ea) out.push(finding('EXEC-CR-GATE', d, 1, msg));

    // Unsettled test per status-machines.json contract
    const inUnsettled = (crSpec.unsettledConclusions as string[]).includes(conclRaw);
    const extraUnsettled = (crSpec.unsettledExtraWhenConfirmPending as string[]).includes(conclRaw) && confirmRaw !== '已确认';
    const unsettled = inUnsettled || extraUnsettled;

    if (unsettled && opts.blockUnsettled !== false) {
      // Determine whether this CR is in scope
      let inScope = true;
      if (scopedTargetCodes) {
        const targets = Array.isArray(d.fields['目标文档']) ? d.fields['目标文档'].join(' ') : String(d.fields['目标文档'] || '');
        const targetIds = (targets.match(/(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK)-[A-Za-z0-9-]+/g) || []);
        inScope = targetIds.length === 0 || targetIds.some(id => scopedTargetCodes!.has(id));
      }
      if (inScope) {
        out.push(finding('EXEC-CR-GATE', d, d.lineOfKey('结论'), `CR ${d.code || d.relPath} 尚未结清（结论=${conclRaw}，提出方确认=${confirmRaw}）：禁止在受影响的未决变更上放行任务执行/合并。处置完成后须将结论置为“已完成/已拒绝”并由提出方确认“已确认”`));
      }
    }
  }

  return out;
}

export function runBranchGateRules(ctx: RepoContext, opts: { branch?: string; taskCode?: string; explicitPaths?: string[]; checkBranchName?: boolean } = {}): Finding[] {
  const out: Finding[] = [];
  const push = (d: Doc | string, line: number, msg: string) => out.push(finding('EXEC-BRANCH-GATE', d, line, msg));
  const branchRe = new RegExp(STATUS.branchPattern);

  const explicitBranchCheck = Boolean(opts.checkBranchName || opts.branch || opts.taskCode);
  if (explicitBranchCheck) {
  let branch = opts.branch || process.env.GITHUB_HEAD_REF || process.env.CI_COMMIT_REF_NAME || '';
  if (!branch) {
    try {
      branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ctx.repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { branch = ''; }
  }

  const branchRe = new RegExp(STATUS.branchPattern);
  const protectedBranches = ['main', 'master', 'develop', 'development', 'staging', 'production', 'prod'];
  if (branch && protectedBranches.includes(branch.toLowerCase())) {
    push('AGENTS.md', 1, `禁止直接在受保护主干分支（${branch}）上执行开发任务；必须切到 ${STATUS.branchExample} 格式分支`);
  }

  if (branch && !protectedBranches.includes(branch.toLowerCase())) {
    const m = branchRe.exec(branch);
    if (!m) {
      push('AGENTS.md', 1, `分支名不符合 ${STATUS.branchPattern}（示例 ${STATUS.branchExample}）：实际=${branch}`);
    } else {
      const taskId = m[2];
      const segDomain = branch.split('/')[1].toLowerCase();
      const taskDomain = taskId.split('-')[1].toLowerCase();
      if (segDomain !== taskDomain) {
        push('AGENTS.md', 1, `分支域目录【${segDomain}】与 TASK 编号域【${taskDomain}】不一致：${branch}`);
      }
      const tasks = ctx.docsByCode.get(taskId) || [];
      if (tasks.length === 0) {
        push('AGENTS.md', 1, `分支绑定的任务包 ${taskId} 在 docs/tasks 中不存在`);
      }
    }
  }
  }

  // DELIVERY 分支字段 + TASK/DELIVERY body branch literals check (always active in branch/exec check)
  const docsToCheck = ctx.explicitPathsGiven ? ctx.targetDocs : ctx.docs;
  for (const d of docsToCheck) {
    if (d.type === 'DELIVERY') {
      const b = String(d.fields['分支'] || '').trim();
      if (b) {
        const m = branchRe.exec(b);
        if (!m) {
          push(d, d.lineOfKey('分支'), `DELIVERY 分支字段不符合规范格式（期望 ${STATUS.branchPattern}）：实际=${b}`);
        } else {
          const taskRef = String(d.fields['任务包'] || '');
          if (taskRef && !taskRef.includes(m[2])) {
            push(d, d.lineOfKey('分支'), `DELIVERY 分支中的任务编号 ${m[2]} 与“任务包”字段 ${taskRef} 不一致`);
          }
        }
      }
    }
    if (d.type === 'TASK' || d.type === 'DELIVERY') {
      const sources: Array<{ text: string; line: number }> = proseTextNodes(d).map((p: any) => ({ text: p.text, line: p.line }));
      for (const tb of d.tables) {
        if (/变更记录/.test(tb.section)) continue;
        tb.rows.forEach((r, ri) => sources.push({ text: r.cells.join(' | '), line: tb.startLine + 2 + ri }));
      }
      for (const p of sources) {
        const m = p.text.match(/feature\/TASK-[A-Za-z0-9-]+/g);
        if (m) {
          push(d, p.line, `文档仍包含已废弃的分支前缀 feature/TASK-...（2.0 统一为 feat/<域>/TASK-... 或 fix/<域>/TASK-...）：${m[0]}`);
        }
      }
    }
  }

  return out;
}

export function runScopeGateRules(ctx: RepoContext, opts: { taskCode?: string; changedFiles?: string[]; base?: string } = {}): Finding[] {
  const out: Finding[] = [];
  const push = (d: Doc | string, line: number, msg: string) => out.push(finding('EXEC-SCOPE-GATE', d, line, msg));

  let taskDoc: Doc | undefined;
  if (opts.taskCode) {
    const tcArg: string = opts.taskCode || ''; const cands = ctx.docsByCode.get(tcArg) || [];
    taskDoc = cands.find(d => d.type === 'TASK');
    if (!taskDoc) {
      // Search by relPath substring or file path
      taskDoc = ctx.docs.find(d => d.type === 'TASK' && (d.relPath === opts.taskCode || path.resolve(ctx.repoRoot, d.relPath) === path.resolve(ctx.repoRoot, tcArg)));
    }
  } else {
    // Fail-closed: never guess the first TASK in the repo (multi-task repos would silently check the wrong write scope).
    push(ctx.docs.find(d => d.type === 'TASK') || 'docs/tasks', 1, 'EXEC-SCOPE-GATE 必须通过 --task 显式指定任务包编号或路径（存在多个任务包时禁止默认取第一个 TASK）');
    return out;
  }
  if (!taskDoc) {
    const anchor = ctx.docs[0] || 'docs/tasks';
    push(anchor, 1, `EXEC-SCOPE-GATE 无法定位任务包（taskCode=${opts.taskCode || '(未传)'} 在仓库中不存在）`);
    return out;
  }

  // Gather scopes from frontmatter write_scope + §5 write-scope table
  const fmScopes: string[] = Array.isArray(taskDoc.frontmatter.write_scope)
    ? taskDoc.frontmatter.write_scope.map(String).map(s => s.trim()).filter(Boolean)
    : [];
  const tableScopes: string[] = [];
  for (const t of taskDoc.tables) {
    if (t.anchor === 'write-scope' || colIndex(t.headers, '允许写入路径（glob）') >= 0 || colIndex(t.headers, '允许写入路径') >= 0) {
      const gi = colIndex(t.headers, '允许写入路径');
      if (gi >= 0) {
        for (const r of nonAllDashRows(t)) {
          const g = (r.cells[gi] || '').trim().replace(/`/g, '');
          if (g && g !== '—') tableScopes.push(g);
        }
      }
    }
  }

  const normalizeGlobSet = (arr: string[]) => Array.from(new Set(arr.map(g => g.replace(/\\/g, '/').replace(/^\.\//, '').trim()))).sort();
  const fmN = normalizeGlobSet(fmScopes);
  const tbN = normalizeGlobSet(tableScopes);

  if (fmN.length === 0 || tbN.length === 0) {
    push(taskDoc, 1, '任务包必须同时提供非空 frontmatter write_scope 数组与 §5 允许写入范围表（禁止无写权限边界执行）');
  } else if (JSON.stringify(fmN) !== JSON.stringify(tbN)) {
    push(taskDoc, 1, `frontmatter write_scope（${fmN.join(', ')}）与 §5 写权限表（${tbN.join(', ')}）不一致（需由生成器/起草者保持同步）`);
  }

  const allowedGlobs = fmN.length > 0 ? fmN : tbN;

  // Gather changed files. CLI passes absolute paths; normalize every path relative to repoRoot before glob matching.
  const changedSet = new Set<string>();
  const addChanged = (raw: string) => {
    const rawStr = String(raw || '').trim();
    if (!rawStr) return;
    const abs = path.isAbsolute(rawStr) ? path.resolve(rawStr) : path.resolve(ctx.repoRoot, rawStr);
    const rel = path.relative(ctx.repoRoot, abs).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      push(taskDoc!, 1, `改动文件【${rawStr}】不在项目仓库内（拒绝越界路径匹配）`);
      return;
    }
    changedSet.add(rel);
  };
  for (const f of opts.changedFiles || []) addChanged(f);
  if (opts.base && changedSet.size === 0) {
    try {
      const outTxt = execFileSync('git', ['diff', '--name-only', opts.base], { cwd: ctx.repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      for (const l of outTxt.split(/\r?\n/)) if (l.trim()) changedSet.add(l.trim().replace(/\\/g, '/'));
    } catch (e: any) {
      push(taskDoc, 1, `git diff --name-only ${opts.base} 执行失败：${e.message}`);
    }
  }

  const ALWAYS_FORBIDDEN = [
    /^AGENTS\.md$/i,
    /^\.git\//i,
    /^docs\/00-governance\/scripts\//i,
    /^docs\/00-governance\/templates\//i,
    /^docs\/standards\//i,
    /^docs\/00-governance\/kit-manifest\.json$/i,
    /^\.sdlc\/owners\.yaml$/i,
    /^docs\/00-governance\/gate-policy\.json$/i
  ];

  // Upstream effective referenced paths from TASK §2 定位 column
  const upstreamPaths = new Set<string>();
  for (const t of taskDoc.tables) {
    if (t.anchor === 'task-refs' || colIndex(t.headers, '定位') >= 0) {
      const li = colIndex(t.headers, '定位');
      if (li < 0) continue;
      for (const r of t.rows) {
        const loc = (r.cells[li] || '').trim().replace(/`/g, '').split(/[（(]/)[0].trim();
        if (loc.startsWith('docs/') || loc.startsWith('src/')) upstreamPaths.add(path.normalize(loc).replace(/\\/g, '/'));
      }
    }
  }

  for (const f of Array.from(changedSet).sort()) {
    if (ALWAYS_FORBIDDEN.some(re => re.test(f))) {
      push(taskDoc, 1, `改动文件【${f}】属于门禁/身份托管禁改区（AGENTS.md、脚本、模板、规范、owners.yaml、kit-manifest 等），任何任务包均不得写入`);
      continue;
    }
    if (upstreamPaths.has(path.normalize(f).replace(/\\/g, '/'))) {
      const upDoc = ctx.docs.find(u => u.relPath.toLowerCase() === f.toLowerCase());
      if (upDoc && upDoc.status === 'effective') {
        push(taskDoc, 1, `任务执行期间禁止直接修改已生效上游文档【${f}】（须通过 CR 变更请求审批后由签发器修改）`);
      }
    }
    if (!matchAnyGlob(f, allowedGlobs)) {
      push(taskDoc, 1, `改动文件【${f}】超出任务包声明的允许写入范围（允许 globs：${allowedGlobs.join(' , ')}）`);
    }
  }

  return out;
}
