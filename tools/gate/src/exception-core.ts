import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { idFullRegex } from './contracts';
import { computeContentHash, splitFrontmatter } from './normalize';
import { verifyApprovalSignature } from './approval-signature';
import { loadActors, isPlaceholderActor } from './rules/role-access';

export const EXCEPTION_SCHEMA_VERSION = 'exception/v2.1';
export const EXCEPTION_PAYLOAD_VERSION = 'SDLC-EXCEPTION-v2';

export interface ExceptionPayloadFields {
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
  allow_effective: boolean | string;
  status: string;
}

export interface ExceptionValidationResult {
  ok: boolean;
  rule_id?: string;
  message: string;
  record?: any;
  path?: string;
}

export function isValidIsoDateTime(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(s)) return false;
  return !Number.isNaN(Date.parse(s));
}

export function isExceptionId(id: string): boolean {
  return idFullRegex('EXCEPTION').test(String(id || '').trim());
}

export function normalizeExceptionBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  if (['true', '1', 'yes', '是'].includes(s)) return true;
  if (['false', '0', 'no', '否'].includes(s)) return false;
  return null;
}

function normalizeSha256(raw: string): string {
  const clean = String(raw || '').trim().toLowerCase().replace(/^sha256:/, '');
  return /^[0-9a-f]{64}$/.test(clean) ? `sha256:${clean}` : '';
}

/** 补偿任务编号 → 契约路径 docs/tasks/ex/ex-task-<NN>-<NN>-compensating-review.md */
export function compensatingTaskPathForCode(taskCode: string): string | null {
  const code = String(taskCode || '').trim();
  if (!/^TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}$/.test(code)) return null;
  const tail = code.replace(/^TASK-[A-Z][A-Z0-9]{1,15}-/, '').toLowerCase();
  return `docs/tasks/ex/ex-task-${tail}-compensating-review.md`;
}

function stableJson(v: Record<string, any>): string {
  const keys = Object.keys(v).sort();
  return JSON.stringify(Object.fromEntries(keys.map((k) => [k, v[k]])));
}

/**
 * 例外签名载荷：绑定全部控制字段（id/目标路径与哈希/补偿任务/期限/登记人与角色/创建时间/allow_effective/status）。
 * 使用规范化 JSON 避免行式载荷的换行注入歧义；签名时必须与创建时字段完全一致。
 */
export function buildExceptionPayload(opts: ExceptionPayloadFields): string {
  const target = String(opts.target || '').replace(/\\/g, '/');
  const fileSha = normalizeSha256(String(opts.file_sha256 || '')) || String(opts.file_sha256 || '').trim().toLowerCase();
  const allow = normalizeExceptionBool(opts.allow_effective);
  const binding: Record<string, any> = {
    exception_id: String(opts.exception_id || '').trim(),
    target,
    file_sha256: fileSha,
    compensating_task: String(opts.compensating_task || '').replace(/\\/g, '/'),
    compensating_task_code: String(opts.compensating_task_code || '').trim(),
    compensating_task_sha256: normalizeSha256(String(opts.compensating_task_sha256 || '')) || String(opts.compensating_task_sha256 || '').trim().toLowerCase(),
    emergency_type: String(opts.emergency_type || '').trim(),
    expires_at: String(opts.expires_at || '').trim(),
    compensating_review_by: String(opts.compensating_review_by || '').trim(),
    reason: String(opts.reason || ''),
    granted_by: String(opts.granted_by || '').trim(),
    granted_by_id: String(opts.granted_by_id || '').trim(),
    granted_role: String(opts.granted_role || '').trim().toUpperCase(),
    created_at: String(opts.created_at || '').trim(),
    allow_effective: allow === true,
    status: String(opts.status || '').trim(),
  };
  return `${EXCEPTION_PAYLOAD_VERSION}\n${stableJson(binding)}\n`;
}

/**
 * 统一例外记录校验（共享给 isExceptionValid / isExceptionUsable / verifyExceptions / exec scope）：
 * - 路径必须在 .sdlc/exceptions/<exception_id>.json；记录字段完整且签名载荷逐字段绑定；
 * - 登记人必须为 actors.yaml 登记的 active kind: human R10 且带非占位 public_key；
 * - status 仅 active 可用、expires_at 未过期、目标文档当前 computeContentHash === file_sha256；
 * - 补偿任务路径必须等于契约派生路径且存在，frontmatter code/exception_id 与记录一致。
 */
export function validateExceptionRecord(repoRoot: string, recordOrPath: string | Record<string, any>): ExceptionValidationResult {
  const root = path.resolve(repoRoot);
  const exDir = path.join(root, '.sdlc', 'exceptions');
  let record: any;
  let relPath = '';
  let fileAbs: string | null = null;
  if (typeof recordOrPath === 'string') {
    const input = String(recordOrPath || '').trim();
    if (!input) return { ok: false, rule_id: 'EXCEPTION-INVALID', message: '例外记录路径为空' };
    const candidates = path.isAbsolute(input) ? [path.resolve(input)] : [path.resolve(root, input), path.join(exDir, input)];
    const abs = candidates.find((p) => fs.existsSync(p)) || candidates[0];
    relPath = path.relative(root, abs).replace(/\\/g, '/');
    if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) {
      return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外记录必须位于项目仓库内：${input}` };
    }
    if (!fs.existsSync(abs)) return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外记录不存在：${relPath}` };
    if (!relPath.startsWith('.sdlc/exceptions/') || relPath.slice('.sdlc/exceptions/'.length).includes('/')) {
      return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外记录必须位于契约路径 .sdlc/exceptions/<exception_id>.json：${relPath}` };
    }
    try { record = JSON.parse(fs.readFileSync(abs, 'utf8')); }
    catch (e: any) { return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外记录 ${relPath} JSON 解析失败：${e.message}` }; }
    fileAbs = abs;
  } else if (recordOrPath && typeof recordOrPath === 'object' && !Array.isArray(recordOrPath)) {
    record = recordOrPath;
    relPath = `.sdlc/exceptions/${String(record.exception_id || 'unknown')}.json`;
  } else {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: '例外记录必须是对象或记录路径' };
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外记录 ${relPath} 必须是 JSON 对象` };
  }
  const id = String(record.exception_id || '').trim();
  if (!isExceptionId(id)) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外编号格式非法：${id || '(空)'}（须符合契约 EX-YYYY-NNN）` };
  }
  if (fileAbs && path.basename(fileAbs) !== `${id}.json`) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外记录文件名 ${path.basename(fileAbs)} 与 exception_id=${id} 不一致` };
  }
  const requiredFields = [
    'schema_version', 'exception_id', 'target', 'file_sha256', 'compensating_task', 'compensating_task_code',
    'compensating_task_sha256', 'emergency_type', 'reason', 'granted_by', 'granted_by_id', 'granted_role',
    'created_at', 'expires_at', 'compensating_review_by', 'allow_effective', 'status',
  ];
  for (const k of requiredFields) {
    if (record[k] === undefined || record[k] === null || (typeof record[k] === 'string' && record[k].trim() === '')) {
      return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 缺少必填字段 ${k}` };
    }
  }
  if (String(record.schema_version ?? '') !== EXCEPTION_SCHEMA_VERSION) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} schema_version 必须固定为 ${EXCEPTION_SCHEMA_VERSION}，实际=${record.schema_version}` };
  }
  const allowEffective = normalizeExceptionBool(record.allow_effective);
  if (allowEffective === null) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} allow_effective 必须为布尔值（true/false）` };
  }
  if (String(record.granted_role).toUpperCase() !== 'R10') {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} granted_role 必须为 R10，实际=${record.granted_role}` };
  }
  const status = String(record.status).trim();
  if (!['active', 'expired', 'revoked', 'closed'].includes(status)) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} status 非法：${record.status}` };
  }
  if (status !== 'active') {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 当前状态=${status}，仅 active 例外可用` };
  }
  const fileSha = normalizeSha256(String(record.file_sha256));
  if (!fileSha) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} file_sha256 缺失或不是合法 SHA-256 值` };
  }
  const taskSha = normalizeSha256(String(record.compensating_task_sha256));
  if (!taskSha) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} compensating_task_sha256 缺失或不是合法 SHA-256 值` };
  }
  if (!isValidIsoDateTime(String(record.created_at)) || !isValidIsoDateTime(String(record.expires_at)) || !isValidIsoDateTime(String(record.compensating_review_by))) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} created_at / expires_at / compensating_review_by 必须为合法 ISO 日期时间` };
  }
  const createdMs = Date.parse(String(record.created_at));
  const expiresMs = Date.parse(String(record.expires_at));
  if (!(expiresMs > createdMs)) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} expires_at 必须晚于 created_at` };
  }
  if (expiresMs - createdMs > 7 * 86400000 + 1000) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 有效期超过最长 7 天（禁止无限期豁免）` };
  }
  const taskCode = String(record.compensating_task_code || '').trim();
  const expectedTaskRel = compensatingTaskPathForCode(taskCode);
  if (!expectedTaskRel) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} compensating_task_code 不符合 TASK 编号格式：${record.compensating_task_code}` };
  }
  const sig = String(record.signature || '').trim();
  if (!sig) {
    return { ok: false, rule_id: 'EXCEPTION-SIGNATURE-REQUIRED', message: `EXCEPTION-SIGNATURE-REQUIRED：例外 ${id} 缺少 signature，禁止未签名例外通过校验` };
  }
  const actors = loadActors(root);
  const actor = actors.find((a) => a.id === String(record.granted_by_id));
  if (!actor) {
    return { ok: false, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `例外 ${id} 登记人 ${record.granted_by_id} 未在 actors.yaml 注册，无法验证签名` };
  }
  if (actor.kind !== 'human' || !actor.roles.includes('R10')) {
    return { ok: false, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `例外 ${id} 登记人 ${actor.name} 必须是登记 R10 的 kind: human 自然人（当前 kind=${actor.kind}, roles=${actor.roles.join('/') || '无'}）` };
  }
  if (!actor.active) {
    return { ok: false, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `例外 ${id} 登记人 ${actor.name} 已停用（active=false），签名不可采信` };
  }
  if (!actor.public_key || isPlaceholderActor(actor)) {
    return { ok: false, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `例外 ${id} 登记人 ${actor.name} 未登记非占位 public_key，无法验证签名` };
  }
  const targetRel = String(record.target || '').replace(/\\/g, '/').trim();
  if (!targetRel || path.isAbsolute(targetRel) || /^[a-z]+:/i.test(targetRel)) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} target 必须为项目内相对路径：${record.target}` };
  }
  const payload = buildExceptionPayload({
    exception_id: id,
    target: targetRel,
    file_sha256: fileSha,
    compensating_task: String(record.compensating_task || '').replace(/\\/g, '/'),
    compensating_task_code: taskCode,
    compensating_task_sha256: taskSha,
    emergency_type: String(record.emergency_type || ''),
    reason: String(record.reason || ''),
    granted_by: String(record.granted_by || ''),
    granted_by_id: String(record.granted_by_id || ''),
    granted_role: String(record.granted_role || ''),
    created_at: String(record.created_at || ''),
    expires_at: String(record.expires_at || ''),
    compensating_review_by: String(record.compensating_review_by || ''),
    allow_effective: allowEffective,
    status,
  });
  const v = verifyApprovalSignature({ actorId: actor.id, publicKey: String(actor.public_key), payload, signature: sig });
  if (!v.ok) {
    return { ok: false, rule_id: 'EXCEPTION-SIGNATURE-INVALID', message: `EXCEPTION-SIGNATURE-INVALID：例外 ${id} 签名校验失败（字段或签名被篡改）：${v.message}` };
  }
  if (expiresMs <= Date.now()) {
    return { ok: false, rule_id: 'EXCEPTION-EXPIRED', message: `例外 ${id} 已过期（expires_at=${record.expires_at}），不得继续使用` };
  }
  const targetAbs = path.resolve(root, targetRel);
  const targetInside = path.relative(root, targetAbs).replace(/\\/g, '/');
  if (!targetInside || targetInside.startsWith('..') || path.isAbsolute(targetInside)) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} target 越出项目仓库：${targetRel}` };
  }
  if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 目标文档不存在：${targetRel}` };
  }
  let actualHash = '';
  try { actualHash = computeContentHash(fs.readFileSync(targetAbs, 'utf8')); }
  catch (e: any) { return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 目标文档无法读取：${e.message}` }; }
  if (actualHash.toLowerCase() !== fileSha.toLowerCase()) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 目标文档内容已变化（当前 computeContentHash=${actualHash}，记录 file_sha256=${fileSha}），旧例外失效` };
  }
  const taskRel = String(record.compensating_task || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (taskRel !== expectedTaskRel) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} compensating_task 路径 ${taskRel || '(空)'} 与契约路径 ${expectedTaskRel} 不一致` };
  }
  const taskAbs = path.resolve(root, taskRel);
  const taskInside = path.relative(root, taskAbs).replace(/\\/g, '/');
  if (!taskInside || taskInside.startsWith('..') || path.isAbsolute(taskInside) || !fs.existsSync(taskAbs) || !fs.statSync(taskAbs).isFile()) {
    return { ok: false, rule_id: 'EXCEPTION-NO-COMPENSATING-TASK', message: `EXCEPTION-NO-COMPENSATING-TASK：例外 ${id} 缺少补偿评审任务文件 ${taskRel}` };
  }
  let taskRaw = '';
  try { taskRaw = fs.readFileSync(taskAbs, 'utf8'); }
  catch { return { ok: false, rule_id: 'EXCEPTION-NO-COMPENSATING-TASK', message: `例外 ${id} 补偿评审任务无法读取：${taskRel}` }; }
  const sp = splitFrontmatter(taskRaw);
  const fmCode = String(sp.frontmatter?.code ?? '').trim();
  const fmEx = String(sp.frontmatter?.exception_id ?? '').trim();
  if (fmCode !== taskCode || fmEx !== id) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 补偿评审任务 ${taskRel} 未绑定对应 code=${taskCode} 与 exception_id=${id}` };
  }
  const actualTaskSha = `sha256:${crypto.createHash('sha256').update(Buffer.from(taskRaw, 'utf8')).digest('hex')}`;
  if (actualTaskSha !== taskSha) {
    return { ok: false, rule_id: 'EXCEPTION-INVALID', message: `例外 ${id} 补偿评审任务 ${taskRel} 内容哈希=${actualTaskSha} 与记录绑定 compensating_task_sha256=${taskSha} 不一致（任务正文/状态被篡改），例外失效` };
  }
  return { ok: true, message: `例外 ${id} 字段、签名、目标哈希与补偿任务校验通过`, record, path: relPath };
}
