import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadActors, strictActorsEnabled, isPlaceholderActor } from './rules/role-access';
import { verifyApprovalSignature, detectProjectAgentSigningEnvironment } from './approval-signature';
import { appendAuditEvent } from './audit';
import { buildRepoContext, parseDocFromRaw } from './doc-model';
import { refreshOrBuildTask } from './docpack';
import {
  EXCEPTION_SCHEMA_VERSION,
  buildExceptionPayload,
  validateExceptionRecord,
  isValidIsoDateTime,
  isExceptionId,
  compensatingTaskPathForCode,
  normalizeExceptionBool,
  type ExceptionValidationResult,
} from './exception-core';
import { computeContentHash, splitFrontmatter } from './normalize';

export { buildExceptionPayload, validateExceptionRecord, isValidIsoDateTime };
export type { ExceptionValidationResult };

function nowIso(): string { return new Date().toISOString(); }
/** 补偿任务变更记录日期：固定从 created_at 按 +08:00 派生（不读取当前时钟，保证 payload/create 内容字节哈希确定一致）。 */
function changeRecordDateFromCreatedAt(createdAt: string): string {
  const ms = Date.parse(String(createdAt || ''));
  if (!Number.isFinite(ms)) return String(createdAt || '').slice(0, 10);
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
function sha256Text(raw: string): string {
  return `sha256:${crypto.createHash('sha256').update(Buffer.from(String(raw || ''), 'utf8')).digest('hex')}`;
}
function safe(s: string): string { return String(s || 'x').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80); }
function exceptionsDir(repoRoot: string): string { return path.join(repoRoot, '.sdlc', 'exceptions'); }

/** 将签名输入（文件路径或 base64/文本/JSON/SSH/PGP 签名块）规范化为可落盘、可复验的字符串。 */
function normalizeSignatureMaterial(input?: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '';
  try {
    if (fs.existsSync(raw) && fs.statSync(raw).isFile()) {
      return fs.readFileSync(raw, 'utf8').trim();
    }
  } catch { /* treat as inline signature material */ }
  return raw;
}

function walkMd(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkMd(p, out);
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(p);
  }
  return out;
}

/** 扫描既有例外记录（.sdlc/exceptions/*.json 与历史 docs/00-governance/exceptions.md）中同年度编号，分配 EX-<YYYY>-<NNN>。 */
export function allocateExceptionId(repoRoot: string, nowDate: Date = new Date()): string {
  const root = path.resolve(repoRoot);
  const year = String(nowDate.getUTCFullYear());
  const used = new Set<string>();
  const dir = exceptionsDir(root);
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.toLowerCase().endsWith('.json')) continue;
      const m = f.match(/^(EX-\d{4})-(\d{3})\.json$/i);
      if (m) used.add(`${m[1].toUpperCase()}-${m[2]}`);
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8');
        for (const hit of raw.matchAll(/\bEX-\d{4}-\d{3}\b/g)) used.add(hit[0].toUpperCase());
      } catch { /* ignore unreadable record */ }
    }
  }
  const legacy = path.join(root, 'docs', '00-governance', 'exceptions.md');
  if (fs.existsSync(legacy)) {
    try {
      const raw = fs.readFileSync(legacy, 'utf8');
      for (const hit of raw.matchAll(/\bEX-\d{4}-\d{3}\b/g)) used.add(hit[0].toUpperCase());
    } catch { /* ignore unreadable legacy registry */ }
  }
  const prefix = `EX-${year}-`;
  let max = 0;
  for (const id of used) {
    if (!id.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  if (max >= 999) throw new Error(`例外编号 ${prefix}NNN 已用尽（年度上限 999）`);
  for (let n = max + 1; n <= 999; n++) {
    const id = `${prefix}${String(n).padStart(3, '0')}`;
    if (used.has(id)) continue;
    if (fs.existsSync(path.join(dir, `${id}.json`))) continue;
    return id;
  }
  throw new Error(`无法分配唯一的例外编号 ${prefix}NNN`);
}

/** 扫描既有补偿任务并分配唯一 TASK-EX-<NN>-<NN> 与契约路径 docs/tasks/ex/ex-task-<NN>-<NN>-compensating-review.md。 */
function allocateCompensatingTask(repoRoot: string): { code: string; rel: string } {
  const used = new Set<string>();
  for (const f of walkMd(path.join(repoRoot, 'docs', 'tasks'))) {
    try {
      const raw = fs.readFileSync(f, 'utf8');
      for (const m of raw.matchAll(/^code:\s*(TASK-EX-\d{2}-\d{2})\s*$/gm)) used.add(m[1]);
      const m2 = raw.match(/^exception_id:\s*(EX-\d{4}-\d{3})\s*$/m);
      if (m2) used.add(`EX:${m2[1]}`);
    } catch { /* ignore unreadable task */ }
    const fm = path.basename(f).match(/ex-task-(\d{2})-(\d{2})/i);
    if (fm) used.add(`TASK-EX-${fm[1]}-${fm[2]}`);
  }
  let major = 1;
  let minor = 0;
  for (const c of Array.from(used)) {
    const m = /^TASK-EX-(\d{2})-(\d{2})$/.exec(c);
    if (!m) continue;
    const a = Number(m[1]); const b = Number(m[2]);
    if (a > major || (a === major && b > minor)) { major = a; minor = b; }
  }
  for (let i = 0; i < 10000; i++) {
    minor += 1;
    if (minor > 99) { major += 1; minor = 1; }
    const mm = String(major).padStart(2, '0');
    const nn = String(minor).padStart(2, '0');
    const code = `TASK-EX-${mm}-${nn}`;
    const rel = `docs/tasks/ex/ex-task-${mm}-${nn}-compensating-review.md`;
    if (!used.has(code) && !fs.existsSync(path.join(repoRoot, rel))) return { code, rel };
  }
  throw new Error('无法分配唯一的 TASK-EX 补偿评审任务编号');
}

function buildCompensatingTaskMarkdown(opts: {
  id: string; taskCode: string; actorName: string; targetRel: string; targetRef: string;
  targetVersion: string; targetStatus: string; reason: string; expiresAt: string; compensatingReviewBy: string;
  allowEffective: boolean; createdAt: string;
}): string {
  const { id, taskCode, actorName, targetRel, targetRef, targetVersion, targetStatus, reason, expiresAt, compensatingReviewBy, allowEffective, createdAt } = opts;
  return [
    '---',
    `code: ${taskCode}`,
    'status: draft',
    'template_version: v2.1',
    `author: ${actorName}`,
    `title: 紧急例外 ${id} 补偿评审任务`,
    '所属特性: 紧急例外补偿评审（无关联特性）',
    '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:',
    '  - "docs/tasks/ex/**"',
    'doc_scope:',
    '  - "docs/tasks/**"',
    'allowed_commands:',
    '  - node docs/00-governance/scripts/sdlc-gate.cjs lint',
    '  - node docs/00-governance/scripts/sdlc-gate.cjs docpack verify',
    'denied_actions:',
    '  - production-deploy',
    '  - credential-access',
    '  - force-push',
    '  - protected-path',
    'environment: local-dev-container',
    'blocked_by: []',
    `exception_id: ${id}`,
    '---',
    '',
    `# 紧急例外 ${id} 补偿评审任务`,
    '',
    `**决策摘要**：结论=待评审；范围=对目标文档 ${targetRel} 的紧急例外进行补偿评审闭环；状态=draft；最大风险/未决项=按例外到期时间 ${expiresAt} 与补偿评审期限 ${compensatingReviewBy} 完成正式评审；建议=到期立即补审并回填结论。`,
    '',
    '## 1. 任务说明（A 编写）',
    '',
    `本任务包是紧急例外 ${id} 自动生成的补偿评审任务，仅用于跟踪目标文档 ${targetRel} 的正式评审与结论回填，不得作为功能开发任务执行。`,
    `例外原因：${reason}。例外到期时间：${expiresAt}；补偿评审截止时间：${compensatingReviewBy}；allow_effective=${allowEffective ? 'true' : 'false'}。到期未完成正式评审必须回滚相关变更或阻断发布。`,
    `目标文档引用：${targetRel}（编号或路径标识：${targetRef}）。`,
    '',
    '## 2. 引用区（B，Agent 起草、机器校验，R6 确认）',
    '',
    `引用区登记本次补偿评审的目标文档 ${targetRel}，切片快照由 docpack 机器生成并校验。目标文档是待补偿评审对象（可由 draft/reviewed/effective 进入补偿闭环），不作为必须已生效的上游依赖；其引用行仅用于绑定待评审内容切片。`,
    '',
    '<!-- table:task-refs -->',
    '',
    '| 引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    `| ${targetRef} | 例外目标文档（待补偿评审对象） | ${targetRel} | ${targetVersion} | ${targetStatus} | 全文 | — |`,
    '',
    '## 3. 生成区（C，工具写入，禁止手改）',
    '',
    '本节由 docpack 生成目标文档切片快照，禁止手工修改生成区正文、切片哈希与校验值。',
    '',
    '### 机器生成切片快照',
    '',
    '<!-- SDLC:GENERATED:BEGIN -->',
    'ctx: 无',
    '<!-- SDLC:GENERATED:END -->',
    '',
    '## 4. 开发任务清单（A 编写）',
    '',
    `1. 核对目标文档 ${targetRel} 与例外记录 ${id} 的签名、到期时间及补偿评审截止时间。`,
    '2. 完成目标文档的正式独立评审并形成满足契约的评审结论与可核对证据。',
    '3. 回填补偿评审结论、证据与关闭时间，并运行 sdlc-gate lint 与 docpack verify 校验。',
    '',
    '## 5. 实现约束（A 编写）',
    '',
    '补偿评审只允许在本任务声明范围内记录评审跟踪文档，不得修改受保护治理、审计、契约与已生效上游文档。',
    '',
    '<!-- table:write-scope -->',
    '',
    '| 允许写入路径（glob） | 说明 |',
    '| --- | --- |',
    '| docs/tasks/ex/** | 例外补偿评审任务与跟踪记录 |',
    '',
    '## 6. 自测要求（A 编写）',
    '',
    '运行 sdlc-gate lint --path 本任务文件与 docpack verify --path 本任务文件，并保存命令、退出码与输出摘要作为补偿评审证据。',
    '',
    '## 7. 依赖与风险（A 编写）',
    '',
    '风险：例外到期前未完成正式评审将导致目标文档继续处于未生效或阻断状态；概率/影响=高；缓解措施=按补偿评审截止时间提前安排非作者评审与人工签发；责任人=R6 与 R10。',
    '',
    '## 8. 完成判据（只读，不写结论）',
    '',
    '目标文档完成正式独立评审并签发，或已回滚/阻断相关变更；补偿评审证据与结论已记录，sdlc-gate lint 与 docpack verify 零 error。',
    '',
    '## 9. 开放问题（A 编写）',
    '',
    '当前无未闭环开放问题。',
    '',
    '<!-- table:open-questions -->',
    '',
    '| 序号 | 问题 | 需谁决策 | 期限 | 结论 | 状态 | 例外编号 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '',
    '## 变更记录',
    '',
    '| 版本 | 日期 | 修改人 | 变更说明 |',
    '| --- | --- | --- | --- |',
    `| v0.1 | ${changeRecordDateFromCreatedAt(createdAt)} | ${actorName} | 由紧急例外 ${id} 自动生成补偿评审任务 |`,
    '',
  ].join('\n');
}

export interface ExceptionDraftFields {
  exception_id: string;
  target: string;
  file_sha256: string;
  compensating_task: string;
  compensating_task_code: string;
  compensating_task_sha256: string;
  emergency_type: string;
  reason: string;
  granted_by: string;
  granted_by_id: string;
  granted_role: string;
  created_at: string;
  expires_at: string;
  compensating_review_by: string;
  allow_effective: boolean;
  status: string;
}

export interface PreparedException {
  ok: true;
  fields: ExceptionDraftFields;
  actor: { id: string; name: string; public_key?: string };
  targetRel: string;
  targetRef: string;
  targetVersion: string;
  targetStatus: string;
  /** 经 docpack refresh 生成的最终补偿评审 TASK 字节（payload 与 create 共用，sha 绑定在 fields.compensating_task_sha256）。 */
  compensatingTaskRaw: string;
}

/**
 * 解析并校验例外草稿字段（payload 与 create 共用同一来源，确保签名字段与落盘记录完全一致）。
 * id/taskCode/createdAt 缺省时自动分配（用于 exception-payload 生成待签草稿；create 必须显式传入）。
 */
export function prepareExceptionFields(opts: {
  repoRoot: string; file: string; reason: string; expiresAt: string; compensatingReviewBy: string;
  actor: string; id?: string; taskCode?: string; createdAt?: string; emergencyType?: string; allowEffective?: boolean;
}): PreparedException | { ok: false; exitCode: number; rule_id?: string; message: string } {
  const repoRoot = path.resolve(opts.repoRoot);
  // Agent 环境检测：exception-payload 与 exception create 共用入口，strict/legacy 均在写盘前拒绝。
  const agentEnv = detectProjectAgentSigningEnvironment(repoRoot, process.env);
  if (agentEnv) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-AGENT-FORBIDDEN', message: `EXCEPTION-AGENT-FORBIDDEN：检测到 Agent 自动化环境（${agentEnv}），紧急例外只能由人类 R10 在可信终端登记` };
  }
  const actorArg = String(opts.actor || '').trim();
  if (!opts.file || !actorArg || !opts.reason || !opts.expiresAt || !opts.compensatingReviewBy) {
    return { ok: false, exitCode: 2, message: '例外需要 --file --actor --expires <ISO 日期时间> --compensating-review <ISO 日期时间（不是 TASK 编号）> --reason' };
  }
  if (!isValidIsoDateTime(opts.expiresAt)) {
    return { ok: false, exitCode: 2, message: `--expires 必须为合法 ISO 日期时间（例如 2026-12-27T18:00:00+08:00），实际=${opts.expiresAt}` };
  }
  if (!isValidIsoDateTime(opts.compensatingReviewBy)) {
    return { ok: false, exitCode: 2, message: `--compensating-review 必须为合法 ISO 日期时间，不是 TASK 编号（例如 2026-12-28T18:00:00+08:00），实际=${opts.compensatingReviewBy}` };
  }
  const createdAtRaw = String(opts.createdAt || '').trim();
  if (opts.createdAt !== undefined && !isValidIsoDateTime(createdAtRaw)) {
    return { ok: false, exitCode: 2, message: `--created-at 必须为合法 ISO 日期时间，实际=${opts.createdAt}` };
  }
  const expTs = Date.parse(opts.expiresAt);
  const compTs = Date.parse(opts.compensatingReviewBy);
  if (expTs <= Date.now()) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '紧急例外到期时间必须晚于当前时间（禁止无期限/已过期豁免）' };
  if (compTs < Date.now() - 86400000) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '补偿评审日期不得早于今天' };
  if (expTs - Date.now() > 7 * 86400000) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '紧急例外最长 7 天，超过须走正式 CR/评审流程，不得无限豁免' };
  const createdAt = createdAtRaw || nowIso();
  const createdTs = Date.parse(createdAt);
  if (!(expTs > createdTs)) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '紧急例外 expires_at 必须晚于 created_at' };
  if (expTs - createdTs > 7 * 86400000 + 1000) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '紧急例外最长 7 天（expires_at - created_at），不得无限豁免' };

  const actors = loadActors(repoRoot);
  const actor = actors.find((a) => a.id === actorArg || a.name === actorArg);
  if (!actor) return { ok: false, exitCode: 1, rule_id: 'ROLE-ACTOR-NOT-REGISTERED', message: `例外登记人 ${actorArg} 未在 actors.yaml 注册` };
  if (!actor.active) return { ok: false, exitCode: 1, rule_id: 'ROLE-ACTOR-NOT-REGISTERED', message: `例外登记人 ${actor.name} 已停用（active=false）` };
  if (actor.kind !== 'human') {
    return { ok: false, exitCode: 1, rule_id: 'ROLE-SIGNER-NOT-ALLOWED', message: `紧急例外只能由 kind: human 的 R10 自然人登记，${actor.name} 当前 kind=${actor.kind}` };
  }
  if (!actor.roles.includes('R10')) return { ok: false, exitCode: 1, rule_id: 'ROLE-SIGNER-NOT-ALLOWED', message: `紧急例外只能由 R10 登记，${actor.name} 角色=${actor.roles.join('/')}` };
  if (!actor.public_key || isPlaceholderActor(actor)) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-SIGNATURE-REQUIRED', message: `EXCEPTION-SIGNATURE-REQUIRED：例外登记人 ${actor.name} 未登记非占位 public_key，无法完成例外载荷人类签名验签` };
  }

  const absFile = path.isAbsolute(opts.file) ? path.resolve(opts.file) : path.resolve(repoRoot, opts.file);
  const relCheck = path.relative(repoRoot, absFile).replace(/\\/g, '/');
  if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `例外目标文档必须位于项目仓库内：${opts.file}` };
  }
  if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `例外目标文档不存在：${opts.file}` };
  }
  const relFile = path.relative(repoRoot, absFile).replace(/\\/g, '/');
  const targetRaw = fs.readFileSync(absFile, 'utf8');
  const fileSha = computeContentHash(targetRaw);
  const targetDoc = parseDocFromRaw(absFile, targetRaw, repoRoot, true);
  const targetRef = targetDoc.code || relFile;

  let id = String(opts.id || '').trim();
  if (id) {
    if (!isExceptionId(id)) return { ok: false, exitCode: 2, rule_id: 'EXCEPTION-INVALID', message: `--id 必须符合契约 EX-YYYY-NNN（例如 EX-2026-001），实际=${id}` };
  } else {
    try { id = allocateExceptionId(repoRoot, new Date(createdTs)); }
    catch (e: any) { return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: e.message || '无法分配例外编号' }; }
  }
  let taskCode = String(opts.taskCode || '').trim();
  let taskRel: string;
  if (taskCode) {
    if (!/^TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}$/.test(taskCode)) {
      return { ok: false, exitCode: 2, message: `--task-code 必须符合 TASK-<域>-<NN>-<NN> 编号格式（例如 TASK-EX-01-01），实际=${taskCode}` };
    }
    const expected = compensatingTaskPathForCode(taskCode);
    if (!expected) return { ok: false, exitCode: 2, message: `--task-code 非法：${taskCode}` };
    taskRel = expected;
  } else {
    try {
      const alloc = allocateCompensatingTask(repoRoot);
      taskCode = alloc.code;
      taskRel = alloc.rel;
    } catch (e: any) {
      return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: e.message || '无法分配补偿评审任务编号' };
    }
  }
  const allow = normalizeExceptionBool(opts.allowEffective === undefined ? false : opts.allowEffective) === true;
  const emergencyType = String(opts.emergencyType || 'emergency_release').trim() || 'emergency_release';
  const targetVersion = targetDoc.version || 'v0.1';
  const targetStatus = targetDoc.status || 'draft';
  const baseFields: Omit<ExceptionDraftFields, 'compensating_task_sha256'> = {
    exception_id: id,
    target: relFile,
    file_sha256: fileSha,
    compensating_task: taskRel,
    compensating_task_code: taskCode,
    emergency_type: emergencyType,
    reason: String(opts.reason),
    granted_by: actor.name,
    granted_by_id: actor.id,
    granted_role: 'R10',
    created_at: createdAt,
    expires_at: opts.expiresAt,
    compensating_review_by: opts.compensatingReviewBy,
    allow_effective: allow,
    status: 'active',
  };
  // 最终补偿 TASK 字节确定性生成：日期由 created_at 派生，经 docpack refresh 生成切片后再算 sha；
  // exception-payload 与 exception create 对同一字段集合生成完全相同的字节与哈希。
  const taskAbs = path.join(repoRoot, taskRel);
  const initialMd = buildCompensatingTaskMarkdown({
    id, taskCode, actorName: actor.name, targetRel: relFile, targetRef,
    targetVersion, targetStatus, reason: baseFields.reason, expiresAt: baseFields.expires_at,
    compensatingReviewBy: baseFields.compensating_review_by, allowEffective: allow, createdAt,
  });
  let compensatingTaskRaw: string;
  try {
    const parsedTask = parseDocFromRaw(taskAbs, initialMd, repoRoot, true);
    const ctx = buildRepoContext({ repoRoot });
    const rebuilt = refreshOrBuildTask(parsedTask, ctx, { allowDraftUpstream: true });
    if (rebuilt.error) {
      return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `无法生成合规补偿评审 TASK ${taskRel}：${rebuilt.error}` };
    }
    compensatingTaskRaw = rebuilt.raw;
  } catch (e: any) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `无法生成合规补偿评审 TASK ${taskRel}：${e?.message || e}` };
  }
  const fields: ExceptionDraftFields = { ...baseFields, compensating_task_sha256: sha256Text(compensatingTaskRaw) };
  return {
    ok: true,
    fields,
    actor: { id: actor.id, name: actor.name, public_key: actor.public_key },
    targetRel: relFile,
    targetRef,
    targetVersion,
    targetStatus,
    compensatingTaskRaw,
  };
}

export function createException(opts: {
  repoRoot: string; file: string; reason: string; expiresAt: string; compensatingReviewBy: string;
  actor: string; role?: string; signature?: string; taskCode?: string; emergencyType?: string;
  id?: string; createdAt?: string; allowEffective?: boolean;
}): any {
  const repoRoot = path.resolve(opts.repoRoot);
  if (!String(opts.id || '').trim() || !String(opts.taskCode || '').trim() || !String(opts.createdAt || '').trim()) {
    return {
      ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN',
      message: 'exception create 需要显式参数 --id <EX-YYYY-NNN> --task-code <TASK-...> --created-at <ISO 日期时间>（必须与 exception-payload 签名时使用的字段完全一致）',
    };
  }
  // Agent 环境检测与 strict 解耦：strict 与 legacy 均在写盘前拒绝（与 approve 同口径 fail-closed）。
  const agentEnv = detectProjectAgentSigningEnvironment(repoRoot, process.env);
  if (agentEnv) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-AGENT-FORBIDDEN', message: `EXCEPTION-AGENT-FORBIDDEN：检测到 Agent 自动化环境（${agentEnv}），紧急例外只能由人类 R10 在可信终端登记` };
  }
  const prep = prepareExceptionFields({
    repoRoot, file: opts.file, reason: opts.reason, expiresAt: opts.expiresAt,
    compensatingReviewBy: opts.compensatingReviewBy, actor: opts.actor, id: opts.id,
    taskCode: opts.taskCode, createdAt: opts.createdAt, emergencyType: opts.emergencyType,
    allowEffective: opts.allowEffective,
  });
  if (!prep.ok) return prep;
  const { fields, actor, compensatingTaskRaw } = prep;
  if (sha256Text(compensatingTaskRaw) !== fields.compensating_task_sha256) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `内部不变量失败：补偿评审 TASK 内容哈希与签名载荷不一致（${fields.exception_id}）` };
  }
  const dir = exceptionsDir(repoRoot);
  const recPath = path.join(dir, `${fields.exception_id}.json`);
  if (fs.existsSync(recPath)) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `例外编号 ${fields.exception_id} 已存在（禁止覆盖已登记例外记录）` };
  }
  const sigMaterial = normalizeSignatureMaterial(opts.signature);
  if (!sigMaterial) {
    return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-SIGNATURE-REQUIRED', message: 'EXCEPTION-SIGNATURE-REQUIRED：登记紧急例外必须提供 --signature（由 R10 人类私钥签署例外载荷；所有模式均须验签）' };
  }
  const payload = buildExceptionPayload({ ...fields });
  const v = verifyApprovalSignature({ actorId: actor.id, publicKey: String(actor.public_key || ''), payload, signature: sigMaterial });
  if (!v.ok) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `例外登记签名校验失败：${v.message}` };

  const taskAbs = path.join(repoRoot, fields.compensating_task);
  const taskExists = fs.existsSync(taskAbs);
  if (taskExists) {
    if (!fs.statSync(taskAbs).isFile()) {
      return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `补偿评审任务路径 ${fields.compensating_task} 已存在但不是文件，拒绝覆盖` };
    }
    const existing = fs.readFileSync(taskAbs, 'utf8');
    const sp = splitFrontmatter(existing);
    if (String(sp.frontmatter?.code || '').trim() !== fields.compensating_task_code || String(sp.frontmatter?.exception_id || '').trim() !== fields.exception_id) {
      return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `补偿评审任务 ${fields.compensating_task} 已存在但未绑定 ${fields.compensating_task_code}/${fields.exception_id}，拒绝覆盖` };
    }
    if (sha256Text(existing) !== fields.compensating_task_sha256) {
      return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: `补偿评审任务 ${fields.compensating_task} 已存在但内容哈希与签名载荷不一致（expected=${fields.compensating_task_sha256}，actual=${sha256Text(existing)}），拒绝覆盖/绑定` };
    }
  }
  if (!taskExists) {
    fs.mkdirSync(path.dirname(taskAbs), { recursive: true });
    fs.writeFileSync(taskAbs, compensatingTaskRaw, 'utf8');
  }
  const record: any = { schema_version: EXCEPTION_SCHEMA_VERSION, ...fields, signature: sigMaterial };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(recPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
  appendAuditEvent(repoRoot, 'exception_created', {
    exception_id: fields.exception_id, target: fields.target, actor_id: fields.granted_by_id, expires_at: fields.expires_at,
    compensating_task: fields.compensating_task, compensating_task_code: fields.compensating_task_code,
    compensating_task_sha256: fields.compensating_task_sha256,
    file_sha256: fields.file_sha256, allow_effective: fields.allow_effective,
  });
  return { ok: true, exitCode: 0, message: `紧急例外已登记：${fields.exception_id}（到期 ${fields.expires_at}，补偿评审截止 ${fields.compensating_review_by}，补偿任务 ${fields.compensating_task}）`, exception: record, record_path: path.relative(repoRoot, recPath).replace(/\\/g, '/'), compensating_task_path: fields.compensating_task };
}

export function listExceptions(repoRoot: string, opts: { activeOnly?: boolean } = {}): any {
  const dir = exceptionsDir(repoRoot);
  const now = Date.now();
  const list: any[] = [];
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json')).sort()) {
      try {
        const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        const expired = Date.parse(e.expires_at) < now;
        const effectiveStatus = e.status === 'active' && expired ? 'expired' : e.status;
        if (opts.activeOnly && effectiveStatus !== 'active') continue;
        list.push({ ...e, effective_status: effectiveStatus });
      } catch { /* ignore corrupt in list; verify reports separately */ }
    }
  }
  return { ok: true, exitCode: 0, total: list.length, active: list.filter(e => e.effective_status === 'active').length, exceptions: list };
}

export function isExceptionUsable(repoRoot: string, exceptionId: string): { ok: boolean; message?: string; exception?: any } {
  const id = String(exceptionId || '').trim();
  if (!isExceptionId(id)) return { ok: false, message: `例外编号 ${id || '(空)'} 格式非法（须 EX-YYYY-NNN）` };
  const p = path.join(exceptionsDir(repoRoot), `${id}.json`);
  if (!fs.existsSync(p)) return { ok: false, message: `例外 ${id} 不存在` };
  const v = validateExceptionRecord(repoRoot, p);
  if (!v.ok) return { ok: false, message: `例外 ${id} 不可用（${v.rule_id || 'EXCEPTION-INVALID'}）：${v.message}` };
  return { ok: true, exception: v.record };
}

export function verifyExceptions(repoRoot: string): any {
  const root = path.resolve(repoRoot);
  const r = listExceptions(root);
  const findings: any[] = [];
  const dir = exceptionsDir(root);
  const now = Date.now();
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json')).sort()) {
      const abs = path.join(dir, f);
      const rel = `.sdlc/exceptions/${f}`;
      let e: any;
      try { e = JSON.parse(fs.readFileSync(abs, 'utf8')); }
      catch (err: any) {
        findings.push({ rule_id: 'EXCEPTION-INVALID', file: rel, severity: 'error', message: `例外记录 JSON 解析失败：${err.message}` });
        continue;
      }
      const id = String(e?.exception_id || path.basename(f, '.json'));
      const expMs = Date.parse(String(e?.expires_at || ''));
      if (Number.isFinite(expMs) && expMs < now) {
        findings.push({ rule_id: 'EXCEPTION-EXPIRED', file: rel, severity: 'error', message: `例外 ${id} 已过期（expires_at=${e.expires_at}），补偿评审任务 ${e.compensating_task || '(空)'} 必须完成或回滚` });
      }
      const v = validateExceptionRecord(root, abs);
      if (!v.ok) {
        const rid = v.rule_id || 'EXCEPTION-INVALID';
        if (!findings.some(x => x.file === rel && x.rule_id === rid)) {
          findings.push({ rule_id: rid, file: rel, severity: 'error', message: v.message });
        }
      }
    }
  }
  return { ok: findings.length === 0, exitCode: findings.length ? 1 : 0, total: r.total, active: r.active, findings, message: findings.length ? `例外审计发现 ${findings.length} 个问题` : '例外记录与补偿任务完整' };
}
