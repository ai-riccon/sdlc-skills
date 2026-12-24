import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadActors, strictActorsEnabled } from './rules/role-access';
import { buildApprovalPayload, verifyApprovalSignature, detectAgentSigningEnvironment } from './approval-signature';
import { appendAuditEvent } from './audit';
import { computeContentHash } from './doc-model';

function nowIso(): string { return new Date().toISOString(); }
function safe(s: string): string { return String(s || 'x').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80); }
function exceptionsDir(repoRoot: string): string { return path.join(repoRoot, '.sdlc', 'exceptions'); }

export function buildExceptionPayload(opts: { file: string; fileSha256: string; actorId: string; actorName: string; expiresAt: string; compensatingReviewBy: string; reason: string }): string {
  return [
    'SDLC-EXCEPTION-v1',
    `file:${String(opts.file || '').replace(/\\/g, '/')}`,
    `file_sha256:${opts.fileSha256}`,
    `signer:${opts.actorId}`,
    `signer_name:${opts.actorName}`,
    'role:R10',
    `expires_at:${opts.expiresAt}`,
    `compensating_review_by:${opts.compensatingReviewBy}`,
    `reason:${opts.reason}`,
    '',
  ].join('\n');
}

export function createException(opts: {
  repoRoot: string; file: string; reason: string; expiresAt: string; compensatingReviewBy: string;
  actor: string; role?: string; signature?: string; taskCode?: string; emergencyType?: string;
}): any {
  const repoRoot = path.resolve(opts.repoRoot);
  const actorArg = String(opts.actor || '').trim();
  if (!opts.file) return { ok: false, exitCode: 2, message: 'exception 需要 --file <目标文档>' };
  if (!opts.reason || !opts.expiresAt || !opts.compensatingReviewBy) return { ok: false, exitCode: 2, message: 'exception 需要 --reason --expires <ISO> --compensating-review <ISO>' };
  const expTs = Date.parse(opts.expiresAt);
  const compTs = Date.parse(opts.compensatingReviewBy);
  if (Number.isNaN(expTs) || Number.isNaN(compTs)) return { ok: false, exitCode: 2, message: '--expires 与 --compensating-review 必须为合法 ISO 日期时间' };
  if (expTs <= Date.now()) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '紧急例外到期时间必须晚于当前时间（禁止无期限/已过期豁免）' };
  if (compTs < Date.now() - 86400000) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '补偿评审日期不得早于今天' };
  if (expTs - Date.now() > 7 * 86400000) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-INVALID', message: '紧急例外最长 7 天，超过须走正式 CR/评审流程，不得无限豁免' };

  const strict = strictActorsEnabled(repoRoot);
  if (strict) {
    const agentEnv = detectAgentSigningEnvironment();
    if (agentEnv) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-AGENT-FORBIDDEN', message: `EXCEPTION-AGENT-FORBIDDEN：检测到 Agent 自动化环境（${agentEnv}），紧急例外只能由人类 R10 在可信终端登记` };
  }
  const actors = loadActors(repoRoot);
  const actor = actors.find(a => a.id === actorArg || a.name === actorArg);
  if (strict) {
    if (!actor) return { ok: false, exitCode: 1, rule_id: 'ROLE-ACTOR-NOT-REGISTERED', message: `例外登记人 ${actorArg || '(空)'} 未在 actors.yaml 注册` };
    if (!actor.roles.includes('R10')) return { ok: false, exitCode: 1, rule_id: 'ROLE-SIGNER-NOT-ALLOWED', message: `紧急例外只能由 R10 登记，${actor.name} 角色=${actor.roles.join('/')}` };
  }
  const absFile = path.resolve(repoRoot, opts.file);
  if (!fs.existsSync(absFile)) return { ok: false, exitCode: 1, message: `例外目标文档不存在：${opts.file}` };
  const relFile = path.relative(repoRoot, absFile).replace(/\\/g, '/');
  if (strict && actor?.public_key) {
    if (!opts.signature) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-SIGNATURE-REQUIRED', message: 'EXCEPTION-SIGNATURE-REQUIRED：严格模式登记紧急例外必须提供 --signature（由 R10 人类私钥签署例外载荷）' };
    const payload = buildExceptionPayload({ file: relFile, fileSha256: computeContentHash(fs.readFileSync(absFile, 'utf8')), actorId: actor.id, actorName: actor.name, expiresAt: opts.expiresAt, compensatingReviewBy: opts.compensatingReviewBy, reason: opts.reason });
    const v = verifyApprovalSignature({ actorId: actor.id, publicKey: String(actor.public_key), payload, signature: opts.signature });
    if (!v.ok) return { ok: false, exitCode: 1, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `例外登记签名校验失败：${v.message}` };
  }
  const id = `EX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
  const taskCode = opts.taskCode || `TASK-${safe(path.basename(opts.file, '.md')).toUpperCase().slice(0, 12)}-EX-${id.slice(-4)}`;
  const dir = exceptionsDir(repoRoot);
  fs.mkdirSync(dir, { recursive: true });
  const taskRel = `docs/tasks/task-${id.toLowerCase()}-compensating-review.md`;
  const taskAbs = path.join(repoRoot, taskRel);
  if (!fs.existsSync(taskAbs)) {
    fs.mkdirSync(path.dirname(taskAbs), { recursive: true });
    const md = [
      '---', `code: ${taskCode}`, 'status: draft', 'template_version: v2.1', `author: ${actor?.name || actorArg || 'R10'}`, `title: 紧急例外 ${id} 补偿评审任务`, '所属特性: —', '所属模块: —', 'write_scope:', '  - "docs/**"', 'exception_id: ' + id, '---', '',
      `# 紧急例外 ${id} 补偿评审任务`, '',
      `**任务包编号**：${taskCode}`, '**文档状态**：草稿', '**评审/确认**：待评审', '**评审模式**：unreviewed', '**模板版本**：v2.1', '',
      `**决策摘要**：结论=待评审；范围=对 ${relFile} 的紧急例外进行补偿评审；状态=draft；最大风险/未决项=按例外到期时间 ${opts.expiresAt} 与补偿评审期限 ${opts.compensatingReviewBy}；建议=到期立即补审。`, '',
      '## 1. 任务说明（A 编写）', '', `补偿评审目标：${relFile}；例外原因：${opts.reason}；到期时间：${opts.expiresAt}；补偿评审截止：${opts.compensatingReviewBy}。到期后未完成正式评审必须回滚或阻断发布。`, '',
      '## 2. 引用区（B，Agent 起草、机器校验，R6 确认）', '', '| 引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值 |', '| --- | --- | --- | --- | --- | --- | --- |', `| ${path.basename(relFile)} | 例外目标 | ${relFile} | v2.1 | effective | §1 | — |`, '',
      '## 3. 生成区（C，工具写入，禁止手改）', '', '（待 docpack build 生成）', '',
      '## 4. 完成判据与证据', '', '- [ ] 完成目标文档正式独立评审并签发', '- [ ] 记录补偿评审结论与证据', '',
      '> 本任务包由紧急例外自动生成，仅用于补偿评审闭环，不得作为功能开发任务执行。',
    ].join('\n') + '\n';
    fs.writeFileSync(taskAbs, md, 'utf8');
  }
  const record: any = {
    schema_version: 'exception/v2.1', exception_id: id, target: relFile, emergency_type: opts.emergencyType || 'emergency_release',
    reason: opts.reason, granted_by: actor?.name || actorArg, granted_by_id: actor?.id || actorArg, granted_role: 'R10',
    created_at: nowIso(), expires_at: opts.expiresAt, compensating_review_by: opts.compensatingReviewBy,
    compensating_task: taskRel, compensating_task_code: taskCode, status: 'active',
  };
  const recPath = path.join(dir, `${id}.json`);
  fs.writeFileSync(recPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
  appendAuditEvent(repoRoot, 'exception_created', { exception_id: id, target: relFile, actor_id: record.granted_by_id, expires_at: opts.expiresAt, compensating_task: taskRel });
  return { ok: true, exitCode: 0, message: `紧急例外已登记：${id}（到期 ${opts.expiresAt}，补偿评审截止 ${opts.compensatingReviewBy}，补偿任务 ${taskRel}）`, exception: record, record_path: path.relative(repoRoot, recPath).replace(/\\/g, '/'), compensating_task_path: taskRel };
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
  const p = path.join(exceptionsDir(repoRoot), `${exceptionId}.json`);
  if (!fs.existsSync(p)) return { ok: false, message: `例外 ${exceptionId} 不存在` };
  let e: any; try { e = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return { ok: false, message: `例外 ${exceptionId} JSON 无法解析` }; }
  if (e.status !== 'active') return { ok: false, message: `例外 ${exceptionId} 状态=${e.status}` };
  if (Date.parse(e.expires_at) < Date.now()) return { ok: false, message: `例外 ${exceptionId} 已过期（expires=${e.expires_at}），不得复用` };
  return { ok: true, exception: e };
}

export function verifyExceptions(repoRoot: string): any {
  const r = listExceptions(repoRoot);
  const findings: any[] = [];
  for (const e of r.exceptions) {
    if (e.effective_status === 'expired') {
      findings.push({ rule_id: 'EXCEPTION-EXPIRED', file: `.sdlc/exceptions/${e.exception_id}.json`, severity: 'error', message: `例外 ${e.exception_id} 已过期，补偿评审任务 ${e.compensating_task} 必须完成或回滚` });
    }
    if (!e.compensating_task || !fs.existsSync(path.resolve(repoRoot, e.compensating_task))) {
      findings.push({ rule_id: 'EXCEPTION-NO-COMPENSATING-TASK', file: `.sdlc/exceptions/${e.exception_id}.json`, severity: 'error', message: `例外 ${e.exception_id} 缺少补偿评审任务文件 ${e.compensating_task}` });
    }
    if (!e.expires_at || !e.compensating_review_by) {
      findings.push({ rule_id: 'EXCEPTION-INVALID', file: `.sdlc/exceptions/${e.exception_id}.json`, severity: 'error', message: `例外 ${e.exception_id} 缺少到期/补偿日期（禁止无期限豁免）` });
    }
  }
  return { ok: findings.length === 0, exitCode: findings.length ? 1 : 0, total: r.total, active: r.active, findings, message: findings.length ? `例外审计发现 ${findings.length} 个问题` : '例外记录与补偿任务完整' };
}