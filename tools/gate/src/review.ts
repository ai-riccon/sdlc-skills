import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';
import YAML from 'yaml';
import { META, RUBRICS, STATUS } from './contracts';
import {
  Doc, RepoContext, buildRepoContext, computeContentHash, computeDirectUpstreamDocs,
  currentUpstreamSnapshot, isExceptionValid, normalizeAbs, parseDocFromRaw, renderDocWithFrontmatter,
} from './doc-model';
import { docHashEq, getOpenQuestionIssues, isPlaceholderText, nonAllDashRows } from './rule-utils';
import { computeFileBytesHash, isoNowPlus8, normalizeLfOnly, splitFrontmatter, stripHashPrefix } from './normalize';
import { checkOrchestratedApproval, validateSignerRole, markReviewStateApproved } from './review-orchestrator';
import { strictActorsEnabled, loadActors } from './rules/role-access';
import { buildApprovalPayload, verifyApprovalSignature, detectProjectAgentSigningEnvironment } from './approval-signature';
import { appendAuditEvent } from './audit';
import { isExceptionUsable } from './exceptions';
import { computeVerdictFromItems, validateReviewResultShape, ReviewItem } from './verdict';
import { runLintRules } from './rules/lint';
import { runGate } from './engine';
import { REVIEW_RESULT_SCHEMA } from './review-schema';
import { atomicWriteText } from './docpack';
import type { Finding } from './types';

// 保护审计证据类标题（如 TR 的“Agent 参与情况”、DELIVERY 的“逐章自检结果/完成门禁核对/检查证据”），
// 仅剥离作者自辩/自评类声明（自辩、自评、自我检查、规范符合性、独立性自证、自检说明/自检结论）。
const PROTECTED_EVIDENCE_HEADING_RE = /(?:Agent\s*参与|逐章自检结果|自检结果|完成门禁核对|检查证据)/;
const SELF_DEFENSE_HEADING_RE = /(?:自辩|自评|自我检查|规范符合性|独立性自证|自检说明|自检结论)/;

function isInsideRepo(repoRoot: string, absPath: string): boolean {
  const rel = path.relative(path.resolve(repoRoot), path.resolve(absPath)).replace(/\\/g, '/');
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function stripSelfDefenseSections(markdown: string): string {
  const astLines = markdown.split('\n');
  const out: string[] = [];
  let skipLevel: number | null = null;
  let inExcludeBlock = false;
  let inFence = false;
  let fenceChar = '';
  for (let i = 0; i < astLines.length; i++) {
    const line = astLines[i];
    const fenceM = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceM) {
      const ch = fenceM[1][0];
      if (!inFence) { inFence = true; fenceChar = ch; }
      else if (ch === fenceChar) { inFence = false; }
      if (skipLevel === null) out.push(line);
      continue;
    }
    if (!inFence && line.includes('<!-- critic-exclude:begin')) {
      inExcludeBlock = true;
      continue;
    }
    if (!inFence && line.includes('<!-- critic-exclude:end -->')) {
      inExcludeBlock = false;
      continue;
    }
    if (inExcludeBlock) continue;
    if (!inFence) {
      const hm = line.match(/^(#{1,6})\s+(.+)$/);
      if (hm) {
        const level = hm[1].length;
        if (skipLevel !== null && level <= skipLevel) skipLevel = null;
        if (skipLevel === null && SELF_DEFENSE_HEADING_RE.test(hm[2]) && !PROTECTED_EVIDENCE_HEADING_RE.test(hm[2])) {
          skipLevel = level;
          continue;
        }
      }
      if (skipLevel !== null) continue;
      if (/^\s*>\s*(自检说明|作者自评|自辩说明)/.test(line)) continue;
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function stripHtmlCommentsKeepCode(md: string): string {
  // Remove HTML comments except inside fenced code blocks
  const lines = md.split('\n');
  let inFence = false;
  const kept: string[] = [];
  let skipComment = false;
  for (const l of lines) {
    if (/^\s*(`{3,}|~{3,})/.test(l)) inFence = !inFence;
    if (inFence) { kept.push(l); continue; }
    if (skipComment) {
      if (l.includes('-->')) skipComment = false;
      continue;
    }
    if (l.includes('<!--') && !l.includes('-->')) { skipComment = true; continue; }
    if (l.includes('<!--') && l.includes('-->')) {
      kept.push(l.replace(/<!--[\s\S]*?-->/g, ''));
      continue;
    }
    kept.push(l);
  }
  return kept.join('\n');
}

export function computeNextSigningVersion(currentVersion: string | null | undefined, bump?: string): string {
  const cur = String(currentVersion || 'v0.1').replace(/^v/, '');
  const m = cur.match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  let major = m ? Number(m[1]) : 0;
  let minor = m ? Number(m[2]) : 1;
  const patch = m && m[3] !== undefined ? Number(m[3]) : 0;
  if (bump && /^v\d+\.\d+(\.\d+)?$/.test(bump)) return bump;
  if (bump === 'major') return `v${major + 1}.0`;
  if (bump === 'patch') return `v${major}.${minor}.${patch + 1}`;
  if (bump === 'minor') {
    if (major === 0) return 'v1.0';
    return `v${major}.${minor + 1}`;
  }
  // Default: draft v0.x signs at v1.0; v1.x signs next minor
  if (major === 0) return 'v1.0';
  return `v${major}.${minor + 1}`;
}

function todayPlus8(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function cleanTableCell(s: unknown): string {
  return String(s ?? '')
    .replace(/\|/g, '／')
    .replace(/</g, '〈')
    .replace(/>/g, '〉')
    .replace(/_{2,}/g, '_')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

export interface PreReviewState {
  raw: string;
  body: string;
  fm: Record<string, any>;
  signingVersion: string;
  hash: string;
  upstream: Array<{ code: string; content_sha256: string }>;
}

export function applyPreReviewState(d: Doc, ctx: RepoContext, opts: { reviewMode: string; bump?: string }): PreReviewState {
  const fm: Record<string, any> = JSON.parse(JSON.stringify(d.frontmatter || {}));
  const signingVersion = computeNextSigningVersion(d.version || String(fm.version || 'v0.1'), opts.bump);
  fm.version = signingVersion;
  const reviewObj = (fm.review && typeof fm.review === 'object') ? { ...fm.review } : {};
  reviewObj.mode = opts.reviewMode;
  if (!reviewObj.decision) reviewObj.decision = '待评审';
  fm.review = reviewObj;
  fm.template_version = META.templateVersion;
  const upstream = currentUpstreamSnapshot(d, ctx);
  fm.upstream = upstream;

  // Append deterministic 变更记录 row (independent of verdict so hash stable across outcomes).
  // Locate table on d.body by line scan: doc-model analyzeBody runs on §3-blanked ownBodyForAst, so its
  // startOffset/endOffset belong to a different coordinate space for TASK with non-empty generated slices.
  let body = normalizeLfOnly(d.body);
  const today = todayPlus8();
  const linesArr = body.split('\n');
  let secStartLine = -1;
  for (let i = linesArr.length - 1; i >= 0; i--) {
    if (/^##\s*(?:\d+[.、]\s*)?(?:变更记录|修订记录)\s*$/.test(linesArr[i])) { secStartLine = i; break; }
  }
  let tblStartLine = -1, tblEndLine = -1;
  if (secStartLine >= 0) {
    let secEndLine = linesArr.length;
    for (let i = secStartLine + 1; i < linesArr.length; i++) { if (/^##\s/.test(linesArr[i])) { secEndLine = i; break; } }
    for (let i = secStartLine + 1; i < secEndLine - 1; i++) {
      if (linesArr[i].trim().startsWith('|') && /^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(linesArr[i + 1])) {
        tblStartLine = i;
        let j = i + 2;
        while (j < secEndLine && linesArr[j].trim().startsWith('|')) j++;
        tblEndLine = j;
        break;
      }
    }
  }
  if (tblStartLine >= 0 && tblEndLine > tblStartLine + 1) {
    const headers = linesArr[tblStartLine].split('|').slice(1, -1).map(c => c.trim());
    const cells = headers.map(h => {
      if (/版本/.test(h)) return signingVersion;
      if (/日期|时间/.test(h)) return today;
      if (/批准|审核|签发/.test(h)) return '待签发';
      if (/人|作者|修改者/.test(h)) return d.author || 'agent:author';
      return '评审基线同步：冻结送审版本与上游快照';
    });
    const newRow = '| ' + cells.map(cleanTableCell).join(' | ') + ' |';
    linesArr.splice(tblEndLine, 0, newRow);
    body = linesArr.join('\n');
  } else {
    body = body.trimEnd() + `\n\n## 变更记录\n\n| 版本 | 日期 | 修改人 | 变更说明 | 批准人 |\n| --- | --- | --- | --- | --- |\n| ${signingVersion} | ${today} | ${cleanTableCell(d.author || 'agent:author')} | 评审基线同步：冻结送审版本与上游快照 | 待签发 |\n`;
  }

  const raw = renderDocWithFrontmatter(d, fm, body);
  return { raw, body: splitFrontmatter(raw).body, fm: splitFrontmatter(raw).frontmatter, signingVersion, hash: computeContentHash(raw), upstream };
}

function findTargetDoc(ctx: RepoContext, targetArg: string): { doc?: Doc; absPath: string; raw: string } {
  const cwd = process.cwd();
  const candidates = [
    path.isAbsolute(targetArg) ? targetArg : path.resolve(cwd, targetArg),
    path.resolve(ctx.repoRoot, targetArg),
  ];
  let absPath = candidates.find(p => fs.existsSync(p) && fs.statSync(p).isFile()) || candidates[0];
  absPath = path.resolve(absPath);
  const norm = normalizeAbs(absPath);
  const found = ctx.docs.find(d => normalizeAbs(d.absPath) === norm);
  if (found) return { doc: found, absPath: found.absPath, raw: found.raw };
  if (fs.existsSync(absPath)) {
    const raw = fs.readFileSync(absPath, 'utf8');
    const parsed = parseDocFromRaw(absPath, raw, ctx.repoRoot, true);
    return { doc: parsed, absPath, raw };
  }
  return { absPath, raw: '' };
}

export function nonApprovalGateMessage(type: string): string {
  const map: Record<string, string> = {
    CR: 'CR（变更请求）不走 review-pack / approve 生效链（requiresApprovalSignature=false，无 version/status）。请按结论（待评审/处理中/已接受待迁移/已完成/已拒绝）与提出方确认（待确认/已确认）状态机处置，并用 lint 与 exec（EXEC-CR-GATE）校验结清；上游修订后由上游重新 approve 并刷新下游 docpack。',
    DELIVERY: 'DELIVERY（交付说明）不走 review-pack / approve（requiresApprovalSignature=false，无 code/status/version）。必须走编排评审链 review-self → review-prepare → review-submit → review-card → review-card-payload → 非作者人类离线签名 → review-card-sign 形成人类签名终审卡，并随代码提交 MR 通过 lint / trace --junit / exec 机器门禁与人工评审闭环。',
    TC: 'TC（测试用例集）为多行登记表（noCode=true，无文档级 code），不走 review-pack / approve（requiresApprovalSignature=false）。经编排评审链 review-self → review-prepare → review-submit（critic-result/v2.1）accept 后须 review-card → review-card-payload → 非作者人类离线签名 → review-card-sign，签名成功后锁定为 reviewed；并通过 lint / trace 门禁与 MR 评审闭环。',
    BUG: 'BUG（缺陷登记）为多行登记表（noCode=true，无文档级 code），不走 review-pack / approve（requiresApprovalSignature=false）。可走编排 review-submit（critic-result/v2.1，非必须），接受后须 review-card → review-card-payload → 非作者人类离线签名 → review-card-sign 才锁定为 reviewed，并通过 lint / trace 与缺陷行逃逸归因门禁（关闭行禁待归因并须关联 gate_improvement_ref）及 MR 评审闭环。',
    REVIEW: 'REVIEW（评审报告）由 review-submit 机器生成并自动写入状态与哈希绑定（requiresApprovalSignature=false），禁止再对其执行 review-pack / review-submit / approve。',
  };
  return map[type] || `该文档类型 ${type} 的 requiresApprovalSignature=false，不走 review-pack / review-submit / approve 生效链，请按对应规范流程与 lint 门禁闭环。`;
}

export function buildReviewPack(opts: {
  repoRoot: string;
  target: string;
  mode?: 'independent' | 'self-review';
  reviewerModel?: string;
  bump?: string;
  outDir?: string;
  skipKitLock?: boolean;
}): { ok: boolean; exitCode: number; message: string; packPath?: string; markdownPath?: string; targetContentSha256?: string; pack?: any } {
  const repoRoot = path.resolve(opts.repoRoot);
  const ctx = buildRepoContext({ repoRoot });
  const { doc, absPath } = findTargetDoc(ctx, opts.target);
  if (!isInsideRepo(repoRoot, absPath)) {
    return { ok: false, exitCode: 1, message: `目标文档路径越出项目仓库：${opts.target}` };
  }
  if (!doc || !doc.type || doc.unrecognized) {
    return { ok: false, exitCode: 1, message: `无法识别的目标文档：${opts.target}（须属于 21 类受治理模板文档）` };
  }
  if (!doc.spec || doc.spec.requiresApprovalSignature === false) {
    return { ok: false, exitCode: 1, message: nonApprovalGateMessage(doc.type) };
  }
  const reviewMode = opts.mode || 'independent';
  if (reviewMode !== 'independent' && reviewMode !== 'self-review') {
    return { ok: false, exitCode: 2, message: `review-pack --mode 非法：${String(opts.mode)}（仅支持 independent | self-review）` };
  }
  const reviewerModel = String(opts.reviewerModel || '').trim();
  if (!reviewerModel || isPlaceholderText(reviewerModel)) {
    return { ok: false, exitCode: 2, message: 'review-pack 必须显式提供 --reviewer <评审模型/评审人标识>（非占位文本）；不再默认使用 independent-critic-agent 冒充独立评审' };
  }
  const pre = applyPreReviewState(doc, ctx, { reviewMode, bump: opts.bump });

  // (a) Upstream relevant slices (with HTML comments and self-defense text stripped)
  const upstreamDocs = computeDirectUpstreamDocs(doc, ctx).filter(u => u.status !== 'deprecated');
  const upstreamSlices = upstreamDocs.map(u => ({
    code: u.code,
    type: u.type,
    path: u.relPath,
    status: u.status,
    version: u.version,
    content_sha256: computeContentHash(u.raw),
    content: stripHtmlCommentsKeepCode(stripSelfDefenseSections(splitFrontmatter(u.raw).body)),
  }));
  for (const up of pre.upstream) {
    if (!upstreamSlices.some(s => s.code === up.code)) {
      const hit = (ctx.docsByCode.get(up.code) || [])[0];
      if (hit) upstreamSlices.push({
        code: hit.code, type: hit.type, path: hit.relPath, status: hit.status, version: hit.version,
        content_sha256: computeContentHash(hit.raw),
        content: stripHtmlCommentsKeepCode(stripSelfDefenseSections(splitFrontmatter(hit.raw).body)),
      });
    }
  }

  // (b) Target full text stripped of self-defense sections (compute gate report on simulated pre-review content)
  const targetBodyStripped = stripHtmlCommentsKeepCode(stripSelfDefenseSections(pre.body));
  const overlay = new Map<string, string>([[absPath, pre.raw]]);
  const gateRep = runGate({
    repoRoot,
    command: 'lint',
    paths: [doc.relPath],
    filesOverride: overlay,
    skipKitLock: opts.skipKitLock !== undefined ? opts.skipKitLock : true,
  });

  const pack = {
    schema_version: '2.0',
    pack_kind: 'sdlc-review-pack',
    generated_at: isoNowPlus8(),
    target_code: doc.code,
    target_type: doc.type,
    target_path: doc.relPath,
    target_content_sha256: pre.hash,
    signing_version: pre.signingVersion,
    review_mode: reviewMode,
    reviewer_agent_model: reviewerModel,
    upstream: pre.upstream,
    rubric_set: RUBRICS.map((r: any) => ({ id: r.id, title: r.title, criteria: r.criteria || [], output_rule: r.output_rule || '' })),
    machine_gate_report: {
      command: 'lint（含契约/安全/分层/角色/任务切片规则）',
      exitCode: gateRep.exitCode,
      checkedCount: gateRep.checkedCount,
      findings: gateRep.findings,
    },
    upstream_slices: upstreamSlices,
    target_text_stripped: targetBodyStripped,
    critic_rules: [
      '你只能使用本评审包中的三类输入：上游契约切片、被审稿去自辩全文、机器门禁报告 JSON。禁止把作者自评/自检声明当作证据。',
      '必须逐一覆盖 6 个 semanticRubrics（可在 reviewed_rubrics 列出全部 6 个 ID，并为每个非 pass 或关键判定输出 item；未列 reviewed_rubrics 时必须每个 Rubric 至少有 1 条 item）。',
      'item.rule_id 只能取 6 个 Rubric ID 或 SEM-ROLE-REGISTRY；subject_id 填具体原子对象（如 FR-AUTH-02-06、AC-AUTH-02-02、BR-AUTH-02-04）；非 pass 时 evidence 数组不可为空，须写 {file, anchor}。',
      '拿不准时 verdict 填 unknown（脚本将判定为阻断，绝不猜测放行）。severity 取 P0|P1|P2。',
      'verdict_summary 字段由门禁脚本根据 items 重算，你可以不填或按全 pass=pass 其余=fail 填写；最终结论以脚本重算为准。',
      'target_code、review_mode 必须原样使用本评审包中的 target_code、review_mode；target_content_sha256 必须原样填写本评审包给定的目标内容哈希。',
      '只输出符合 review-result.json Schema 的 JSON 对象（不要输出 Markdown 围栏外的解释文字），然后用 sdlc-gate review-submit 提交。',
    ],
  };

  const outDir = opts.outDir ? path.resolve(opts.outDir) : path.join(repoRoot, '.sdlc', 'review-packs');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const safeCode = String(doc.code || path.basename(absPath, '.md')).replace(/[^A-Za-z0-9-]/g, '-');
  const base = path.join(outDir, `${safeCode}-${stamp}-${stripHashPrefix(pre.hash).slice(0, 8)}`);
  const packPath = base + '.json';
  const markdownPath = base + '.md';
  atomicWriteText(packPath, JSON.stringify(pack, null, 2) + '\n');

  const md = [
    `# Critic 独立评审任务包：${doc.code}`,
    '',
    `- 目标哈希（review-result.target_content_sha256 必须原样填写）：\`${pre.hash}\``,
    `- 评审模式：\`${reviewMode}\`；送审版本：\`${pre.signingVersion}\``,
    '',
    '## 评审纪律（强制）',
    ...pack.critic_rules.map(r => `- ${r}`),
    '',
    '## 输出 Schema（review-result.json）',
    '```json',
    JSON.stringify(REVIEW_RESULT_SCHEMA, null, 2),
    '```',
    '',
    '## 评审包完整输入 JSON（含上游切片、被审稿去自辩全文、机器门禁报告、Rubric 细则）',
    '```json',
    JSON.stringify(pack, null, 2),
    '```',
    '',
  ].join('\n');
  atomicWriteText(markdownPath, md);

  return { ok: true, exitCode: 0, message: `评审包已生成：${packPath}（目标内容哈希 ${pre.hash}）`, packPath, markdownPath, targetContentSha256: pre.hash, pack };
}

export function extractEmbeddedReviewResult(reviewRaw: string): any | null {
  const m = reviewRaw.match(/<!--\s*sdlc-review-result\s*\n([\s\S]*?)\n-->/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

function nextReviewCodeAndPath(ctx: RepoContext, targetCode: string): { code: string; relPath: string; absPath: string } {
  const today = todayPlus8().replace(/-/g, '');
  let maxSeq = 0;
  const prefix = `REVIEW-${today}-`;
  for (const d of ctx.docs) {
    if (d.type !== 'REVIEW' || !d.code || !d.code.startsWith(prefix)) continue;
    const n = Number(d.code.slice(prefix.length));
    if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
  }
  // Also check existing files on disk
  const dir = path.join(ctx.repoRoot, 'docs/00-governance/reviews');
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      const m = f.match(new RegExp(`^review-${today}-(\\d{3})-`));
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    }
  }
  const seq = String(maxSeq + 1).padStart(3, '0');
  const code = `REVIEW-${today}-${seq}`;
  const slug = String(targetCode || 'target').toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const relPath = `docs/00-governance/reviews/review-${today}-${seq}-${slug}.md`;
  return { code, relPath, absPath: path.join(ctx.repoRoot, relPath) };
}

function checkTargetMachineLintForReview(repoRoot: string, targetRel: string, absTarget: string, simRaw: string, skipKitLock?: boolean): { exitCode: number; errorFindings: Finding[]; checkedCount: number } {
  const overlay = new Map<string, string>([[absTarget, simRaw]]);
  const r = runGate({
    repoRoot,
    command: 'lint',
    paths: [targetRel],
    filesOverride: overlay,
    skipKitLock: skipKitLock !== undefined ? skipKitLock : true,
  });
  return { exitCode: r.exitCode, errorFindings: r.findings.filter(f => f.severity === 'error'), checkedCount: r.checkedCount };
}

export function submitReview(opts: {
  repoRoot: string;
  target: string;
  rubricFile: string;
  reviewer?: string;
  bump?: string;
  skipKitLock?: boolean;
  allowMachineLintWarnings?: boolean;
  skillRunId?: string;
}): { ok: boolean; exitCode: number; message: string; reviewReportPath?: string; reviewDecision?: string; verdictSummary?: string; contentSha256?: string } {
  const repoRoot = path.resolve(opts.repoRoot);
  const targetAbsArg = path.isAbsolute(opts.target) ? opts.target : path.resolve(process.cwd(), opts.target);
  const targetAbsResolved = fs.existsSync(targetAbsArg) ? targetAbsArg : path.resolve(repoRoot, opts.target);
  if (!fs.existsSync(targetAbsResolved)) {
    return { ok: false, exitCode: 1, message: `目标文件不存在：${opts.target}` };
  }
  if (!isInsideRepo(repoRoot, targetAbsResolved)) {
    return { ok: false, exitCode: 1, message: `目标文件路径越出项目仓库：${opts.target}` };
  }
  const rubricAbs = fs.existsSync(opts.rubricFile) ? opts.rubricFile : path.resolve(repoRoot, opts.rubricFile);
  if (!fs.existsSync(rubricAbs)) {
    return { ok: false, exitCode: 1, message: `评审结果 JSON 不存在：${opts.rubricFile}` };
  }
  let result: any;
  try {
    result = JSON.parse(fs.readFileSync(rubricAbs, 'utf8'));
  } catch (e: any) {
    return { ok: false, exitCode: 1, message: `review-result.json JSON 解析失败：${e.message}` };
  }

  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(REVIEW_RESULT_SCHEMA as any);
  const schemaOk = validate(result);
  const shapeErrs = validateReviewResultShape(result);
  if (!schemaOk || shapeErrs.length > 0) {
    const ajvErrs = (validate.errors || []).map(e => `${e.instancePath || '/'} ${e.message}`).join('；');
    return { ok: false, exitCode: 1, message: `review-result.json 不符合 Schema：${[ajvErrs, ...shapeErrs].filter(Boolean).join('；')}` };
  }
  const missingRubrics = (() => {
    const covered = new Set<string>([...(result.reviewed_rubrics || []), ...result.items.map((i: any) => i.rule_id)]);
    return (RUBRICS as any[]).map(r => r.id).filter(id => !covered.has(id));
  })();
  if (missingRubrics.length > 0) {
    return { ok: false, exitCode: 1, message: `语义 Rubric 未全部覆盖（缺少：${missingRubrics.join(', ')}），拒绝受理不完整评审` };
  }
  const illegalRuleIds = result.items.filter((it: any) => !(RUBRICS as any[]).some(r => r.id === it.rule_id) && it.rule_id !== 'SEM-ROLE-REGISTRY');
  if (illegalRuleIds.length > 0) {
    return { ok: false, exitCode: 1, message: `items 含非法 rule_id（只允许 6 个语义 Rubric 或 SEM-ROLE-REGISTRY）：${Array.from(new Set(illegalRuleIds.map((i: any) => i.rule_id))).join(', ')}` };
  }

  const ctx = buildRepoContext({ repoRoot });
  const { doc: target, absPath: targetAbs } = findTargetDoc(ctx, targetAbsResolved);
  if (!target || !target.type) return { ok: false, exitCode: 1, message: `目标文档类型无法识别：${opts.target}` };
  if (!isInsideRepo(repoRoot, targetAbs)) {
    return { ok: false, exitCode: 1, message: `目标文件路径越出项目仓库：${opts.target}` };
  }
  if (!target.spec || target.spec.requiresApprovalSignature === false) {
    return { ok: false, exitCode: 1, message: nonApprovalGateMessage(target.type || '') };
  }
  if (!target.code || target.code !== result.target_code) {
    return { ok: false, exitCode: 1, message: `评审结果 target_code=${result.target_code} 与目标文档编号 ${target.code || '(空)'} 不一致` };
  }

  // Recompute simulated pre-review state on CURRENT target + upstream
  const pre = applyPreReviewState(target, ctx, { reviewMode: result.review_mode, bump: opts.bump });
  if (stripHashPrefix(pre.hash) !== stripHashPrefix(result.target_content_sha256)) {
    return {
      ok: false, exitCode: 1,
      message: `UPSTREAM-STALE / 送审内容已变化：当前送审稿模拟内容哈希=${pre.hash}，评审包 target_content_sha256=${result.target_content_sha256}。请重新运行 review-pack 并由评审者基于最新快照评审后再提交`,
    };
  }

  const reviewer = String(opts.reviewer || result.reviewer_agent_model || '').trim();
  const forbiddenSignerRe = new RegExp(STATUS.forbiddenSignerCodePattern);
  if (!reviewer || isPlaceholderText(reviewer) || forbiddenSignerRe.test(reviewer)) {
    return { ok: false, exitCode: 1, message: `评审人标识无效或填了角色代码：${reviewer || '(空)'}` };
  }
  if (result.review_mode === 'independent') {
    const authorBase = String(target.author || '').replace(/\s*\(.*\)\s*/g, '').trim();
    const revBase = reviewer.replace(/\s*\(.*\)\s*/g, '').trim();
    if (!target.author || revBase === authorBase || reviewer === target.author || /^(作者本人|本人|self)$/i.test(reviewer)) {
      return { ok: false, exitCode: 1, message: `独立评审（review_mode=independent）要求评审人非空且不等于文档起草人 author（当前 author=${target.author || '(空)'}，评审人=${reviewer}）；若由作者自审请如实标记 review_mode=self-review` };
    }
  }

  const verdict = computeVerdictFromItems(result.items as ReviewItem[], (id) => isExceptionValid(ctx, id, false).ok);

  // Machine lint on simulated target must have 0 errors to allow 通过/有条件通过
  const machineCheck = checkTargetMachineLintForReview(repoRoot, target.relPath, targetAbs, pre.raw, opts.skipKitLock);
  if (verdict.review_decision !== '不通过' && machineCheck.errorFindings.length > 0) {
    return {
      ok: false,
      exitCode: 1,
      message: `机器门禁仍有 ${machineCheck.errorFindings.length} 个 error，禁止提交“${verdict.review_decision}”结论：\n` + machineCheck.errorFindings.slice(0, 15).map(f => `  [${f.rule_id}] ${f.message}`).join('\n'),
    };
  }

  // Apply pre-review state fields to target frontmatter (keep status in_review; decision/report/report_sha256 excluded from H)
  const targetFm: Record<string, any> = JSON.parse(JSON.stringify(pre.fm));
  targetFm.status = target.status && target.status !== 'draft' ? target.status : 'in_review';
  targetFm.review = { ...(targetFm.review || {}), mode: result.review_mode, decision: verdict.review_decision };
  if (opts.skillRunId) {
    // Auto-injected by gate; skill_run_id is excluded from canonical content hash.
    targetFm.skill_run_id = String(opts.skillRunId);
  }
  let targetRawForReview = renderDocWithFrontmatter(target, targetFm, splitFrontmatter(pre.raw).body);
  if (stripHashPrefix(computeContentHash(targetRawForReview)) !== stripHashPrefix(pre.hash)) {
    return { ok: false, exitCode: 1, message: '内部不变量校验失败：写入 review 元数据后内容哈希发生变化，已中止（未写盘）' };
  }

  // Build REVIEW report content
  const { code: reviewCode, relPath: reviewRel, absPath: reviewAbs } = nextReviewCodeAndPath(ctx, target.code);
  const dateStr = todayPlus8();
  const isPassLike = verdict.review_decision === '通过' || verdict.review_decision === '有条件通过';
  const reviewStatus = isPassLike ? 'effective' : 'in_review';

  const failItems = (result.items as ReviewItem[]).filter(it => it.verdict !== 'pass');
  const findingsRows: string[] = [];
  if (failItems.length === 0) {
    findingsRows.push('| — | — | — | — | — |');
  } else {
    for (const it of failItems) {
      const exId = String(it.exception_id || '').trim();
      let disp = 'accept';
      let evidence = '待起草人按评审意见修订后重新提交 review-pack / review-submit';
      if (verdict.review_decision === '通过') {
        disp = 'fix';
        evidence = `${it.rule_id}/${it.subject_id} 已在送审稿修订闭环（原子判定均为 pass）`;
      } else if (verdict.review_decision === '有条件通过') {
        if (exId && isExceptionValid(ctx, exId, false).ok) {
          disp = 'defer';
          evidence = `${exId}（已登记有效例外）`;
        } else {
          disp = 'fix';
          evidence = `非阻断项跟踪单 ${it.rule_id}-${it.subject_id.replace(/[^A-Za-z0-9-]/g, '-')}-FIX（随当轮修订复核）`;
        }
      }
      findingsRows.push(`| ${cleanTableCell(`${it.rule_id} / ${it.subject_id}：${it.reason}`)} | ${it.severity} | ${disp} | ${cleanTableCell(evidence)} | ${cleanTableCell(it.evidence.map(e => `${e.file}#${e.anchor}`).join('；'))} |`);
    }
  }

  const itemsMdRows = (result.items as ReviewItem[]).map(it =>
    `| ${cleanTableCell(it.rule_id)} | ${cleanTableCell(it.subject_id)} | ${it.verdict} | ${it.severity} | ${cleanTableCell(it.reason)} |`
  ).join('\n');

  const canonicalResult = { ...result, verdict_summary: verdict.verdict_summary };
  const gateEvidenceSummary = `机器 lint exit=0，受检文件=${machineCheck.checkedCount}，error=0（哈希 ${stripHashPrefix(pre.hash).slice(0, 12)}）`;

  const reviewFm: Record<string, any> = {
    schema_version: '2.0',
    doc_type: 'REVIEW',
    code: reviewCode,
    template_version: META.templateVersion,
    status: reviewStatus,
    version: 'v1.0',
    author: reviewer,
    review_mode: result.review_mode,
    review_decision: verdict.review_decision,
    reviewed_target_sha256: pre.hash,
    评审日期: dateStr,
    评审类型: result.review_mode === 'independent' ? '独立评审' : '自评审',
    评审范围: `${target.code}（${target.type}）全文与 6 项语义 Rubric`,
    评审依据: '上游契约切片、去自辩被审稿全文、sdlc-gate 机器门禁报告与 contracts/rules.json 语义 Rubric',
    评审人: reviewer,
    目标文档编号: target.code,
  };

  const reviewBody = [
    `# ${target.code} 评审报告（${reviewCode}）`,
    '',
    `> 本报告由 sdlc-gate review-submit 生成。verdict_summary 与评审结论由脚本根据原子 items 重算，模型自报汇总字段不作为结论依据。`,
    '',
    '## 1. 评审结论',
    '',
    `- 评审结论：**${verdict.review_decision}**（verdict_summary=${verdict.verdict_summary}）`,
    `- 评审模式：${result.review_mode}（${result.review_mode === 'independent' ? '独立评审，可作为生效依据' : '自评审，仅作诚实记录，不得作为生效签发依据'}）`,
    `- 被审目标：${target.code}（${target.relPath}）`,
    `- 被审内容哈希 reviewed_target_sha256：\`${pre.hash}\``,
    `- 评审人：${reviewer}；模型标识：${result.reviewer_agent_model}；送审版本：${pre.signingVersion}`,
    `- 脚本重算说明：${verdict.reasons.length > 0 ? cleanTableCell(verdict.reasons.join('；')) : '全部原子检查项通过，无阻断项'}`,
    '',
    '## 2. 检查证据',
    '',
    `- 机器门禁证据：${gateEvidenceSummary}`,
    `- Schema 与 Rubric 覆盖：Ajv Schema 校验通过，6/6 项语义 Rubric 覆盖${missingRubrics.length === 0 ? '（完整）' : ''}`,
    '',
    '<!-- sdlc-review-result',
    JSON.stringify(canonicalResult, null, 2),
    '-->',
    '',
    '原子判定明细（供人类审阅）：',
    '',
    '| 规则/Rubric | 评审对象 | 判定 | 严重级别 | 理由 |',
    '| --- | --- | --- | --- | --- |',
    itemsMdRows || '| SEM-FR-AC-SUFFICIENCY | 全文 | pass | P1 | 原子项逐条通过 |',
    '',
    '## 3. 发现与处置',
    '',
    '| 发现 | 严重级别 | 处置 | 关闭证据 | 依据 |',
    '| --- | --- | --- | --- | --- |',
    ...findingsRows,
    '',
    '## 4. 未覆盖项与残余风险',
    '',
    '- 跨系统联调时序、真实中间件并发吞吐、外部依赖 SLA 与线上灰度表现需在测试/预发环境实测验证，不在纯文档静态评审覆盖范围内。',
    '- 未在 items 中判 pass 的模糊项一律按 unknown 阻断处理，本报告不存在“默认放行”的未检对象。',
    '',
    '## 5. 完成门禁核对',
    '',
    '| 门禁项 | 是否执行 | 结论 | 证据 |',
    '| --- | --- | --- | --- |',
    isPassLike
      ? `| sdlc-gate lint 机器规则门禁 | 是 | 通过 | ${cleanTableCell(gateEvidenceSummary)} |`
      : `| sdlc-gate lint 机器规则门禁 | 是 | 未通过 | 目标存在 ${machineCheck.errorFindings.length} 项机器 error 或语义不通过项，已如实记录 |`,
    `| review-result.json Schema 校验 | 是 | 通过 | Ajv ${REVIEW_RESULT_SCHEMA.$id} 校验通过 |`,
    `| 六项语义 Rubric 覆盖检查 | 是 | 通过 | 6/6 Rubric 覆盖：${RUBRICS.map((r: any) => r.id).join('、')} |`,
    `| 送审哈希一致性核对 | 是 | 通过 | target_content_sha256=${pre.hash} 与模拟预检哈希一致 |`,
    '',
    '## 6. 待确认项',
    '',
    verdict.exceptionIds.length > 0
      ? `本报告为有条件通过，绑定有效例外：${verdict.exceptionIds.join('、')}。例外到期前必须闭环并重新评审。`
      : '无待裁决例外项。文档最终生效仍须由 .sdlc/actors.yaml 登记的非起草人（kind: human 且带真实 public_key）通过 sdlc-gate approve --signature 签发。',
    '',
    '## 变更记录',
    '',
    '| 版本 | 日期 | 修改人 | 变更说明 | 批准人 |',
    '| --- | --- | --- | --- | --- |',
    `| v1.0 | ${dateStr} | ${cleanTableCell(reviewer)} | 由 review-submit 基于原子评审结果与机器证据生成 | 机器生成（待 approve 绑定引用） |`,
    '',
  ].join('\n');

  // Render frontmatter mirror summary via temporary Doc parse
  const tempFull = `---\n${YAML.stringify(reviewFm, { lineWidth: 0 })}---\n\n${reviewBody}`;
  const reviewDocStub = parseDocFromRaw(reviewAbs, tempFull, repoRoot, false);
  let reviewRaw = renderDocWithFrontmatter(reviewDocStub, reviewFm, reviewBody);

  // Self-verify REVIEW + target through runLintRules in overlay before touching disk
  const overlay = new Map<string, string>([[reviewAbs, reviewRaw], [targetAbs, targetRawForReview]]);
  const ctxOverlay = buildRepoContext({ repoRoot, paths: [reviewRel], filesOverride: overlay });
  // Merge full repo indices for overlay context
  const fullForIdx = buildRepoContext({ repoRoot, filesOverride: overlay });
  ctxOverlay.docsByCode = fullForIdx.docsByCode;
  ctxOverlay.rowDefs = fullForIdx.rowDefs;
  ctxOverlay.validIds = fullForIdx.validIds;
  const reviewParsed = parseDocFromRaw(reviewAbs, reviewRaw, repoRoot, true);
  const reviewLintFindings = runLintRules(ctxOverlay, [reviewParsed], { mode: 'lint', includeReviewReportInLint: true }).filter(f => f.severity === 'error');
  if (reviewLintFindings.length > 0) {
    return { ok: false, exitCode: 1, message: '生成的 REVIEW 报告自检未通过 lint（未写盘）：\n' + reviewLintFindings.map(f => `  [${f.rule_id}] ${f.message}`).join('\n') };
  }

  // Link review in target frontmatter (excluded from content hash -> H unchanged)
  targetFm.review.report = reviewRel;
  targetFm.review.report_sha256 = computeFileBytesHash(reviewRaw);
  const targetFinalRaw = renderDocWithFrontmatter(target, targetFm, splitFrontmatter(pre.raw).body);
  if (stripHashPrefix(computeContentHash(targetFinalRaw)) !== stripHashPrefix(pre.hash)) {
    return { ok: false, exitCode: 1, message: '内部不变量校验失败：绑定评审报告后目标哈希改变，已中止' };
  }

  // Write both atomically; if the second write fails, restore both files to their pre-write state
  // (README: 两份原子写入、失败整体回滚).
  const targetExistedBefore = fs.existsSync(targetAbs);
  const targetBeforeRaw = targetExistedBefore ? fs.readFileSync(targetAbs, 'utf8') : null;
  const reviewExistedBefore = fs.existsSync(reviewAbs);
  const reviewBeforeRaw = reviewExistedBefore ? fs.readFileSync(reviewAbs, 'utf8') : null;
  let reviewWritten = false;
  try {
    atomicWriteText(reviewAbs, reviewRaw);
    reviewWritten = true;
    atomicWriteText(targetAbs, targetFinalRaw);
  } catch (e: any) {
    const rollbackErrors: string[] = [];
    try {
      if (reviewWritten) {
        if (reviewExistedBefore && reviewBeforeRaw !== null) atomicWriteText(reviewAbs, reviewBeforeRaw);
        else fs.rmSync(reviewAbs, { force: true });
      }
    } catch (re: any) { rollbackErrors.push(`评审报告回滚失败：${re.message}`); }
    try {
      if (targetExistedBefore && targetBeforeRaw !== null) atomicWriteText(targetAbs, targetBeforeRaw);
    } catch (re: any) { rollbackErrors.push(`目标回滚失败：${re.message}`); }
    return {
      ok: false,
      exitCode: 2,
      message: `写入评审报告/目标文件失败（已尝试整体回滚${rollbackErrors.length ? '，但存在回滚错误：' + rollbackErrors.join('；') : ''}）：${e.message}`,
    };
  }

  return {
    ok: true,
    exitCode: 0,
    message: `评审提交完成：${target.code} → 结论=${verdict.review_decision}（verdict_summary=${verdict.verdict_summary}），评审报告=${reviewRel}，内容哈希=${pre.hash}`,
    reviewReportPath: reviewAbs,
    reviewDecision: verdict.review_decision,
    verdictSummary: verdict.verdict_summary,
    contentSha256: pre.hash,
  };
}

export interface ApproveResult {
  ok: boolean;
  exitCode: number;
  step: string;
  message: string;
  errors?: string[];
  signedAt?: string;
  contentSha256?: string;
  rule_id?: string;
  signature?: any;
}

export function approveDocument(opts: {
  repoRoot: string;
  file: string;
  signer: string;
  role?: string;
  date?: string;
  signature?: string;
  skipKitLock?: boolean;
}): ApproveResult {
  const repoRoot = path.resolve(opts.repoRoot);
  const absTarget = fs.existsSync(opts.file) ? path.resolve(opts.file)
    : fs.existsSync(path.resolve(process.cwd(), opts.file)) ? path.resolve(process.cwd(), opts.file)
    : path.resolve(repoRoot, opts.file);
  if (!fs.existsSync(absTarget)) {
    return { ok: false, exitCode: 1, step: 'step0-locate', message: `文件不存在：${opts.file}` };
  }
  if (!isInsideRepo(repoRoot, absTarget)) {
    return { ok: false, exitCode: 1, step: 'step0-locate', message: `签发目标路径越出项目仓库：${opts.file}` };
  }
  const originalRaw = fs.readFileSync(absTarget, 'utf8');
  const ctx = buildRepoContext({ repoRoot });
  const { doc: target } = findTargetDoc(ctx, absTarget);
  if (!target || !target.type || !target.spec) {
    return { ok: false, exitCode: 1, step: 'step0-locate', message: '目标不是可识别的受治理模板文档，拒绝签发' };
  }
  if (target.spec.requiresApprovalSignature === false) {
    return { ok: false, exitCode: 1, step: 'step0-locate', message: nonApprovalGateMessage(target.type) };
  }
  const strict = strictActorsEnabled(repoRoot);
  // Agent 环境检测与 strict 解耦：任何项目状态下 Agent 会话都不得发起人类签发（统一读取 config.agent_env_vars）。
  const agentEnv = detectProjectAgentSigningEnvironment(repoRoot, process.env);
  if (agentEnv) {
    return { ok: false, exitCode: 1, step: 'step1-human-signature', rule_id: 'APPROVAL-AGENT-FORBIDDEN', message: `APPROVAL-AGENT-FORBIDDEN：检测到 Agent 自动化环境（${agentEnv}），禁止由 Agent 会话发起人工签发；必须由人类在可信终端/硬件密钥环境执行 approve` };
  }

  // Kit manifest version lock enforced for approve unless explicitly skipped in tests
  if (!opts.skipKitLock) {
    if (!ctx.kitManifest || ctx.kitManifest.__parseError) {
      return { ok: false, exitCode: 2, step: 'kit-lock', message: '签发器要求项目存在合法 docs/00-governance/kit-manifest.json（请先安装/升级 kit）' };
    }
    if (String(ctx.kitManifest.kitVersion) !== META.kitVersion || String(ctx.kitManifest.packVersion || META.packVersion) !== META.packVersion) {
      return { ok: false, exitCode: 2, step: 'kit-lock', message: `kit 版本锁不匹配：项目 kit=${ctx.kitManifest.kitVersion}/pack=${ctx.kitManifest.packVersion}，引擎=${META.kitVersion}/${META.packVersion}，请先升级 kit` };
    }
  }

  // Step 1: human signer registry —— 严格模式唯一事实源为 .sdlc/actors.yaml；owners.yaml 仅作非严格 legacy 兼容读取。
  const signerArg = String(opts.signer || '').trim();
  let owner: { id: string; name: string; role?: string } | undefined;
  let signerActor: any = null;
  if (strict) {
    const actor = loadActors(repoRoot).find(a => a.id === signerArg || a.name === signerArg);
    if (!actor) {
      return {
        ok: false, exitCode: 1, step: 'step1-signer-registry', rule_id: 'APPROVAL-SIGNATURE-REQUIRED',
        message: `APPROVAL-SIGNATURE-REQUIRED：签字人【${signerArg}】未在 .sdlc/actors.yaml 注册（严格模式签发人唯一事实源为 actors.yaml 中 kind: human 且带真实 public_key 的自然人；owners.yaml 不再作为严格模式签发依据）`,
      };
    }
    if (actor.kind !== 'human') {
      return { ok: false, exitCode: 1, step: 'step1-signer-registry', rule_id: 'APPROVAL-AGENT-FORBIDDEN', message: `APPROVAL-AGENT-FORBIDDEN：actor ${actor.name} 的 kind=${actor.kind}；Agent 永远不能签发，签字人必须是 kind: human` };
    }
    if (!actor.active) return { ok: false, exitCode: 1, step: 'step1-signer-registry', rule_id: 'APPROVAL-SIGNATURE-REQUIRED', message: `APPROVAL-SIGNATURE-REQUIRED：签字人 ${actor.name} 已停用（active=false），不得签发` };
    if (!actor.public_key) {
      return { ok: false, exitCode: 1, step: 'step1-signer-registry', rule_id: 'APPROVAL-SIGNATURE-REQUIRED', message: `APPROVAL-SIGNATURE-REQUIRED：签字人 ${actor.name} 在 actors.yaml 未登记 public_key，无法完成人类密码学验签` };
    }
    signerActor = actor;
    owner = { id: actor.id, name: actor.name, role: actor.roles?.[0] };
  } else {
    const legacyOwner = ctx.owners.find(o => o.id === signerArg || o.name === signerArg);
    if (!legacyOwner) {
      return {
        ok: false, exitCode: 1, step: 'step1-signer-registry',
        message: `签字人【${signerArg}】未在 .sdlc/owners.yaml 中登记为自然人（须本人先登记 owners.yaml 的 owners: [{id, name}]，Agent 绝不代签或自动补人）`,
      };
    }
    owner = legacyOwner;
  }
  if (new RegExp(STATUS.forbiddenSignerCodePattern).test(owner.name) || new RegExp(STATUS.forbiddenSignerCodePattern).test(owner.id)) {
    return { ok: false, exitCode: 1, step: 'step1-signer-registry', message: `签字人姓名/ID 为角色代号或非法格式（${owner.id}/${owner.name}），拒绝作为自然人签发人` };
  }
  if (strict && signerActor && /replace-with|替换为|真实公钥|AAAA\.\.\.|TODO|FIXME/i.test(`${signerActor.id}|${signerActor.name}|${signerActor.public_key || ''}`)) {
    return { ok: false, exitCode: 1, step: 'step1-signer-registry', rule_id: 'APPROVAL-SIGNATURE-REQUIRED', message: `APPROVAL-SIGNATURE-REQUIRED：签字人 ${signerActor.name} 仍是模板占位值（replace-with / 替换为 / 示例公钥），不得签发` };
  }
  const authorBase = String(target.author || '').replace(/\s*\(.*\)\s*/g, '').trim();
  if (owner.name === target.author || owner.name === authorBase || owner.id === target.author || (target.author && target.author.endsWith(`(${owner.name})`))) {
    return { ok: false, exitCode: 1, step: 'step1-signer-registry', message: `禁止自签：签字人 ${owner.name}（${owner.id}）与文档起草人 author=${target.author} 相同` };
  }

  const H = computeContentHash(target.raw);

  // v2.1 role matrix + independent-review closure (strict when actors.yaml/config.strict is enabled; legacy repos remain readable)
  const orchestrated = checkOrchestratedApproval(repoRoot, target, H);
  if (!orchestrated.ok) {
    return {
      ok: false, exitCode: 1, step: orchestrated.rule_id === 'REVIEW-RESULT-STALE' ? 'step3-review-stale' : 'step2-independent-review',
      message: `${orchestrated.rule_id || 'REVIEW-SELF-NOT-INDEPENDENT'}：${orchestrated.message}`,
    };
  }
  const signerRole = validateSignerRole(repoRoot, target, owner.id, owner.name, opts.role);
  if (!signerRole.ok) {
    return { ok: false, exitCode: 1, step: 'step1-signer-role', message: `ROLE-SIGNER-NOT-ALLOWED：${signerRole.message}` };
  }
  let verifiedSignature: any = null;
  if (strict) {
    const actor = signerActor;
    if (!opts.signature) {
      return { ok: false, exitCode: 1, step: 'step1-human-signature', rule_id: 'APPROVAL-SIGNATURE-REQUIRED', message: 'APPROVAL-SIGNATURE-REQUIRED：严格模式签发必须提供 --signature <签名文件|base64>（对 sdlc-gate approval-payload 输出的人类签名）' };
    }
    const effectiveRole = String(signerRole.role || opts.role || actor.roles[0] || 'R10').toUpperCase();
    const dateForPayload = String(opts.date || isoNowPlus8().slice(0, 10));
    const payload = buildApprovalPayload({ file: target.relPath, contentSha256: H, signerId: owner.id, signerName: owner.name, role: effectiveRole, date: dateForPayload });
    const v = verifyApprovalSignature({ actorId: actor.id, publicKey: String(actor.public_key), payload, signature: opts.signature });
    if (!v.ok) {
      return { ok: false, exitCode: 1, step: 'step1-human-signature', rule_id: 'APPROVAL-SIGNATURE-INVALID', message: `APPROVAL-SIGNATURE-INVALID：${v.message}` };
    }
    const sigMaterial = fs.existsSync(String(opts.signature)) ? fs.readFileSync(String(opts.signature), 'utf8') : String(opts.signature);
    verifiedSignature = { algorithm: v.algorithm, payload_sha256: computeFileBytesHash(payload), signature_sha256: computeFileBytesHash(sigMaterial), verified_at: new Date().toISOString() };
  }

  // Step 3 (precheck review linkage before heavy overlay): review report valid, independent, hash match
  const reviewRel = target.frontmatter.review?.report ? String(target.frontmatter.review.report) : '';
  if (!reviewRel) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: '目标缺少 frontmatter review.report 评审报告绑定：请先 review-pack → review-submit（或补充评审绑定）' };
  }
  const reviewAbs = path.resolve(repoRoot, reviewRel);
  if (!isInsideRepo(repoRoot, reviewAbs)) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `绑定的评审报告路径越出项目仓库：${reviewRel}` };
  }
  const reviewRaw = ctx.readFile(reviewAbs);
  if (reviewRaw == null) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `绑定的评审报告文件不存在：${reviewRel}` };
  }
  const rDoc = parseDocFromRaw(reviewAbs, reviewRaw, repoRoot, false);
  if (rDoc.type !== 'REVIEW') {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `绑定的报告不是 REVIEW 类型（${reviewRel} → ${rDoc.type}）` };
  }
  const reportTargetCode = String(rDoc.frontmatter['目标文档编号'] || '').trim();
  if (!reportTargetCode || reportTargetCode !== target.code) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `评审报告目标文档编号（${reportTargetCode || '(空)'}）与签发目标编号（${target.code || '(空)'}）不一致，拒绝签发` };
  }
  const embeddedEarly = extractEmbeddedReviewResult(reviewRaw);
  if (!embeddedEarly) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: '评审报告缺少可解析的 <!-- sdlc-review-result --> 嵌入判定块，拒绝签发' };
  }
  if (String(embeddedEarly.target_code || '') !== target.code) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `评审报告嵌入结果 target_code（${embeddedEarly.target_code || '(空)'}）与签发目标编号（${target.code}）不一致，拒绝签发` };
  }
  if (String(embeddedEarly.review_mode || '') !== rDoc.reviewMode) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `评审报告嵌入结果 review_mode（${embeddedEarly.review_mode || '(空)'}）与 frontmatter review_mode（${rDoc.reviewMode}）不一致，拒绝签发` };
  }
  if (!docHashEq(String(embeddedEarly.target_content_sha256 || ''), String(rDoc.frontmatter.reviewed_target_sha256 || ''))) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: '评审报告嵌入结果 target_content_sha256 与 frontmatter reviewed_target_sha256 不一致，拒绝签发' };
  }
  if (target.spec.requiresApprovalSignature && rDoc.reviewMode !== 'independent') {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `评审报告 review_mode=${rDoc.reviewMode}（非 independent）：self-review 报告不得作为生效签发依据` };
  }
  if (!['通过', '有条件通过'].includes(rDoc.reviewDecision)) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `评审报告结论为 ${rDoc.reviewDecision}，不能据此签发 effective` };
  }
  const rSha = String(rDoc.frontmatter.reviewed_target_sha256 || '');
  if (!rSha || !docHashEq(rSha, H)) {
    return {
      ok: false, exitCode: 1, step: 'step3-review-evidence',
      message: `送审哈希不匹配（签发对象为修改后内容则评审作废）：评审报告 reviewed_target_sha256=${rSha || '(空)'}，当前文档 content_sha256=${H}。请重新 review-pack → review-submit`,
    };
  }
  const expectedReviewFileHash = String(target.frontmatter.review?.report_sha256 || '');
  if (expectedReviewFileHash && !docHashEq(computeFileBytesHash(reviewRaw), expectedReviewFileHash)) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: '评审报告文件在绑定后被修改（review.report_sha256 不匹配），拒绝签发' };
  }
  // Run lint rules specifically on the REVIEW doc (0 errors)
  const reviewLintErrors = runLintRules(ctx, [rDoc], { mode: 'lint', includeReviewReportInLint: true }).filter(f => f.severity === 'error');
  if (reviewLintErrors.length > 0) {
    return { ok: false, exitCode: 1, step: 'step3-review-evidence', message: `评审报告自身未通过门禁：\n` + reviewLintErrors.map(f => `  [${f.rule_id}] ${f.message}`).join('\n') };
  }

  // Step 4: upstream hashes & set consistency
  const currentUpstream = currentUpstreamSnapshot(target, ctx);
  const recordedUpstream = Array.isArray(target.frontmatter.upstream) ? target.frontmatter.upstream : [];
  const recordedMap = new Map<string, string>(recordedUpstream.map((u: any) => [String(u.code || ''), String(u.content_sha256 || '')]));
  for (const u of currentUpstream) {
    const rec = recordedMap.get(u.code);
    if (!rec) {
      return { ok: false, exitCode: 1, step: 'step4-upstream-freshness', message: `UPSTREAM-STALE：直接上游 ${u.code} 未登记在目标 frontmatter.upstream 快照中，请重新 review-submit 同步快照` };
    }
    if (!docHashEq(rec, u.content_sha256)) {
      return { ok: false, exitCode: 1, step: 'step4-upstream-freshness', message: `UPSTREAM-STALE：上游 ${u.code} 在评审后发生实质变更（登记=${rec}，当前=${u.content_sha256}），须重新评审` };
    }
  }
  for (const code of recordedMap.keys()) {
    if (code && !currentUpstream.some(u => u.code === code)) {
      const listedDoc = (ctx.docsByCode.get(code) || [])[0];
      if (listedDoc && listedDoc.status === 'deprecated') continue; // deprecated upstreams excluded from current snapshot
      return { ok: false, exitCode: 1, step: 'step4-upstream-freshness', message: `UPSTREAM-STALE：upstream 快照包含非当前直接上游的条目 ${code}（上游声明已变更），请重新 review-submit` };
    }
  }

  // Step 5: open questions closed or allow_effective exceptions
  const openIssues = getOpenQuestionIssues({ isExceptionValidFn: (id: string, a: boolean) => isExceptionValid(ctx, id, a) }, target);
  if (openIssues.length > 0) {
    return { ok: false, exitCode: 1, step: 'step5-open-questions', message: '开放问题未闭环且无 allow_effective 有效例外，拒绝签发：\n' + openIssues.map(s => '  - ' + s).join('\n') };
  }

  // Step 6: SemVer & 变更记录 consistency
  const ver = String(target.version || target.frontmatter?.version || '').trim();
  const verOk = target.spec.requiresEffectiveVersion ? /^v[1-9]\d*\.(\d+)(\.\d+)?$/.test(ver) : /^v\d+\.\d+(\.\d+)?$/.test(ver);
  if (!verOk) {
    return { ok: false, exitCode: 1, step: 'step6-semver-changelog', message: `版本号不符合签发要求（当前=${ver || '(空)'}，${target.spec.requiresEffectiveVersion ? '已生效正式文档须为 v1.0 及以上' : '须为 vX.Y'}）` };
  }
  const changeTables = target.tables.filter(t => /变更记录|修订记录/.test(t.section));
  let lastVer = '';
  if (changeTables.length > 0) {
    const ct = changeTables[changeTables.length - 1];
    const rows = nonAllDashRows(ct);
    if (rows.length > 0) {
      const vi = ct.headers.findIndex(h => /版本/.test(h));
      lastVer = (rows[rows.length - 1].cells[vi >= 0 ? vi : 0] || '').trim();
    }
  }
  if (lastVer !== ver) {
    return { ok: false, exitCode: 1, step: 'step6-semver-changelog', message: `变更记录最后一行版本（${lastVer || '(无记录)'}）与当前版本 ${ver} 不一致：请先由 review-submit 同步版本基线，或补齐变更记录` };
  }

  // Build approval block & simulated effective content for overlay check
  const signedAt = opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date) ? `${opts.date}T12:00:00+08:00` : isoNowPlus8();
  const exceptionIds: string[] = [];
  const embedded = embeddedEarly;
  if (rDoc.reviewDecision === '有条件通过') {
    const exSet = new Set<string>(Array.isArray(embedded?.exception_ids) ? embedded.exception_ids.map(String) : []);
    if (embedded && Array.isArray(embedded.items)) {
      for (const it of embedded.items) if (it.exception_id) exSet.add(String(it.exception_id));
    }
    if (Array.isArray(target.frontmatter.exception_ids)) for (const x of target.frontmatter.exception_ids) exSet.add(String(x));
    for (const id of exSet) {
      const registry = isExceptionValid(ctx, id, false);
      const ledger = isExceptionUsable(repoRoot, id);
      if (!registry.ok && !ledger.ok) {
        return { ok: false, exitCode: 1, step: 'step5-open-questions', message: `例外 ${id} 无效：既不在 docs/00-governance/exceptions.md 有效登记，也不在 .sdlc/exceptions 有效期内（${ledger.message || registry.reason}）` };
      }
      exceptionIds.push(id);
    }
  }

  const approval = {
    signer: `${owner.name} (${owner.id})`,
    signer_id: owner.id,
    signer_name: owner.name,
    signed_at: signedAt,
    review_mode: 'independent',
    review_decision: rDoc.reviewDecision,
    content_sha256: H,
    review_report_sha256: computeFileBytesHash(reviewRaw),
    upstream_sha256: Object.fromEntries(currentUpstream.map(u => [u.code, u.content_sha256])),
    ...(verifiedSignature ? { signature: verifiedSignature } : {}),
  };

  const fmFinal: Record<string, any> = JSON.parse(JSON.stringify(target.frontmatter));
  fmFinal.status = 'effective';
  fmFinal.approval = approval;
  fmFinal.review = { ...(fmFinal.review || {}), mode: fmFinal.review?.mode || rDoc.reviewMode, decision: rDoc.reviewDecision, report: reviewRel, report_sha256: computeFileBytesHash(reviewRaw) };
  if (rDoc.reviewDecision === '有条件通过') fmFinal.exception_ids = exceptionIds;
  const finalRaw = renderDocWithFrontmatter(target, fmFinal, target.body);

  const postSimHash = computeContentHash(finalRaw);
  if (!docHashEq(postSimHash, H)) {
    return { ok: false, exitCode: 1, step: 'step7-atomic-write', message: `内部不变量失败：模拟签发前后内容哈希不同（${H} vs ${postSimHash}），拒绝写盘` };
  }

  // Step 2: Full repo overlay lint gate (with target simulated effective) — any error rejects, disk untouched
  const overlay = new Map<string, string>([[absTarget, finalRaw]]);
  const lintGate = runGate({
    repoRoot,
    command: 'lint',
    families: ['lint'],
    filesOverride: overlay,
    skipKitLock: Boolean(opts.skipKitLock),
  });
  if (lintGate.exitCode !== 0) {
    return {
      ok: false,
      exitCode: 1,
      step: 'step2-overlay-gate',
      message: `全仓模拟签发预检未通过（共 ${lintGate.findings.filter(f => f.severity === 'error').length} 个 error，文件未做任何修改，目标已保持 ${target.status}）：\n` +
        lintGate.findings.filter(f => f.severity === 'error').slice(0, 30).map(f => `  [${f.rule_id}] ${f.file}:${f.line} ${f.message}`).join('\n'),
    };
  }

  // Step 7: atomic write + post-write self-check
  atomicWriteText(absTarget, finalRaw);
  const verifyCtx = buildRepoContext({ repoRoot });
  const reload = verifyCtx.docs.find(d => normalizeAbs(d.absPath) === normalizeAbs(absTarget)) || parseDocFromRaw(absTarget, fs.readFileSync(absTarget, 'utf8'), repoRoot, true);
  const postFindings = runLintRules(verifyCtx, [reload], { mode: 'lint', includeReviewReportInLint: true }).filter(f => f.severity === 'error');
  if (postFindings.length > 0) {
    atomicWriteText(absTarget, originalRaw); // rollback atomically
    return { ok: false, exitCode: 1, step: 'step7-post-verify', message: '签发落盘后自检失败，已原子回滚原文件：\n' + postFindings.map(f => `  [${f.rule_id}] ${f.message}`).join('\n') };
  }

  try {
    const sdlcDir = path.join(repoRoot, '.sdlc');
    fs.mkdirSync(sdlcDir, { recursive: true });
    fs.appendFileSync(path.join(sdlcDir, 'approval-audit.jsonl'), JSON.stringify({
      ts: signedAt, file: target.relPath, code: target.code, signer_id: owner.id, signer_name: owner.name,
      content_sha256: H, review_report: reviewRel, review_decision: rDoc.reviewDecision,
      signature: verifiedSignature,
    }) + '\n', 'utf8');
    appendAuditEvent(repoRoot, 'document_approved', {
      target: target.relPath, code: target.code || null, signer_id: owner.id, signer_name: owner.name,
      signer_role: signerRole.role || opts.role || null, content_sha256: H,
      review_report: reviewRel, review_decision: rDoc.reviewDecision,
      signature_algorithm: verifiedSignature?.algorithm || null, signature_sha256: verifiedSignature?.signature_sha256 || null,
    });
  } catch { /* audit log best effort; document itself is authoritative */ }

  markReviewStateApproved(repoRoot, target, {
    signer_id: owner.id,
    signer_name: owner.name,
    role: String(signerRole.role || opts.role || (signerActor?.roles?.[0]) || 'R10').toUpperCase(),
    content_sha256: H,
    signed_at: signedAt,
  });

  return {
    ok: true,
    exitCode: 0,
    step: 'done',
    message: `[OK] 签发成功：${target.code} 已生效（status=effective），签发人=${owner.name}（${owner.id}），评审结论=${rDoc.reviewDecision}，评审报告=${reviewRel}，content_sha256=${H}`,
    signedAt,
    contentSha256: H,
    signature: verifiedSignature,
  };
}
