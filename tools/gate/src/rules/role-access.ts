import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import YAML from 'yaml';
import { PERMISSIONS, META } from '../contracts';
import { sha256Hex } from '../normalize';
import { appendAuditEvent, verifyAuditLog } from '../audit';

export interface ActorRecord {
  id: string;
  kind: 'human' | 'agent' | 'unknown';
  name: string;
  roles: string[];
  skills: string[];
  signer_for: string[];
  public_key?: string;
  active: boolean;
  source: 'actors' | 'legacy-owner';
}

export interface SkillAuthorization {
  ok: boolean;
  rule_id?: string;
  message?: string;
  actor?: ActorRecord;
  role?: string;
  outputType?: string;
  outputTypes?: string[];
  policySha256?: string;
}

export interface RunLease {
  schema_version: number;
  run_id: string;
  actor_id: string;
  actor_name: string;
  actor_kind: string;
  role: string;
  skill: string;
  output_type: string | null;
  output_types: string[];
  base_commit: string | null;
  policy_sha256: string;
  skill_sha256: string;
  skill_sha256_source: 'env' | 'contract';
  issued_at: string;
  created_at: string;
  expires_at: string;
  nonce: string;
  local_unsigned: boolean;
  lease_signature?: string;
  status: 'active' | 'completed' | 'revoked';
  feature?: string;
  task?: string;
  completed_at?: string;
  lease_path: string;
}

export function agentForbiddenActions(): string[] {
  return Array.isArray((PERMISSIONS as any).agentForbidden) ? (PERMISSIONS as any).agentForbidden.map(String) : [];
}

export function permissionPolicySha256(): string {
  return sha256Hex(JSON.stringify(PERMISSIONS));
}

export function readSimpleYaml(abs: string): any {
  try { return YAML.parse(fs.readFileSync(abs, 'utf8')) || {}; } catch { return null; }
}

export function isPlaceholderActor(a: ActorRecord): boolean {
  const blob = `${a.id}|${a.name}|${a.public_key || ''}`;
  return /replace-with|替换为|真实公钥|AAAA\.\.\.|TODO|FIXME/i.test(blob);
}

export function configOptOutReason(repoRoot: string): string | null {
  const cfg = path.join(repoRoot, '.sdlc', 'config.yaml');
  if (!fs.existsSync(cfg)) return null;
  const c = readSimpleYaml(cfg);
  if (!c) return null;
  const explicitFalse = c.strict === false || c.strictRoles === false || c.roles?.strict === false;
  if (!explicitFalse) return null;
  const reason = String(c.strict_reason ?? c.strictReason ?? '').trim();
  return reason || null;
}

export interface AuditAnchorPolicy {
  ok: boolean;
  mode: 'legacy' | 'unset' | 'external' | 'not_configured' | 'invalid';
  configured: boolean;
  waived?: boolean;
  reason?: string;
  message: string;
}

/**
 * 严格模式审计锚点强制策略（R-09）：
 * 必须在 .sdlc/config.yaml 显式二选一，禁止以「未锚定」作为静默默认态：
 *  - audit_anchor: external        + 环境变量 SDLC_AUDIT_ANCHOR_FILE 指向仓库外不可写锚点文件；
 *  - audit_anchor: not_configured  + 非空 audit_anchor_reason 书面豁免（可审计）。
 * 非严格 legacy 模式不强制（项目已通过 strict:false + strict_reason 显式退出严格模式）。
 */
export function auditAnchorPolicy(repoRoot: string): AuditAnchorPolicy {
  if (!strictActorsEnabled(repoRoot)) {
    return { ok: true, mode: 'legacy', configured: false, message: '非严格 legacy 模式不强制外部审计锚点' };
  }
  const cfgPath = path.join(repoRoot, '.sdlc', 'config.yaml');
  const cfg = fs.existsSync(cfgPath) ? readSimpleYaml(cfgPath) : null;
  const rawMode = String(cfg?.audit_anchor ?? cfg?.auditAnchor ?? '').trim().toLowerCase();
  if (!rawMode) {
    return {
      ok: false, mode: 'unset', configured: false,
      message: '严格模式要求 .sdlc/config.yaml 显式声明 audit_anchor：external（配合 SDLC_AUDIT_ANCHOR_FILE 外部锚点）或 not_configured + audit_anchor_reason（书面豁免）；缺失不允许以未锚定默认态运行',
    };
  }
  if (rawMode === 'not_configured') {
    const reason = String(cfg?.audit_anchor_reason ?? cfg?.auditAnchorReason ?? '').trim();
    if (!reason) {
      return {
        ok: false, mode: 'not_configured', configured: false,
        message: 'audit_anchor: not_configured 必须提供非空 audit_anchor_reason 书面理由（未锚定不得静默默认）',
      };
    }
    return { ok: true, mode: 'not_configured', configured: false, waived: true, reason, message: `audit_anchor 显式豁免（not_configured）：${reason}` };
  }
  if (rawMode === 'external') {
    const ext = String(process.env.SDLC_AUDIT_ANCHOR_FILE || '').trim();
    if (!ext) {
      return {
        ok: false, mode: 'external', configured: false,
        message: 'audit_anchor: external 要求设置环境变量 SDLC_AUDIT_ANCHOR_FILE 指向仓库外不可写锚点文件（CI 产物/远端）；未设置按 fail-closed 拒绝',
      };
    }
    const extAbs = path.resolve(repoRoot, ext);
    const relToRepo = path.relative(path.resolve(repoRoot), extAbs);
    if (relToRepo === '' || (!relToRepo.startsWith('..' + path.sep) && relToRepo !== '..' && !path.isAbsolute(relToRepo))) {
      return {
        ok: false, mode: 'external', configured: false,
        message: `外部审计锚点必须位于仓库外不可写位置：当前路径 ${extAbs} 在项目仓库内，同仓写者可篡改，按 fail-closed 拒绝（audit_anchor: external）`,
      };
    }
    if (!fs.existsSync(extAbs) || !fs.statSync(extAbs).isFile()) {
      return { ok: false, mode: 'external', configured: false, message: `外部审计锚点文件不存在：${extAbs}（audit_anchor: external，fail-closed）` };
    }
    return { ok: true, mode: 'external', configured: true, message: `外部审计锚点已配置：${extAbs}` };
  }
  return { ok: false, mode: 'invalid', configured: false, message: `未知 audit_anchor 值【${rawMode}】：仅允许 external 或 not_configured` };
}

/**
 * 严格研发模式默认启用（契约 permissions.signature.strictDefaultForNewProjects=true）。
 * 新项目/未配置项目一律按 strict 处理（fail-closed）；只有显式 config.yaml:
 *   strict: false
 *   strict_reason: <书面理由>
 * 且不存在 .sdlc/actors.yaml 时才允许 legacy 兼容路径。缺少 strict_reason 的 strict:false 不生效。
 */
export function strictActorsEnabled(repoRoot: string): boolean {
  const actors = path.join(repoRoot, '.sdlc', 'actors.yaml');
  if (fs.existsSync(actors)) return true;
  if (configOptOutReason(repoRoot)) return false;
  const signaturePolicy = (PERMISSIONS as any).signature || {};
  return signaturePolicy.strictDefaultForNewProjects !== false;
}

export function loadActors(repoRoot: string): ActorRecord[] {
  const actorsPath = path.join(repoRoot, '.sdlc', 'actors.yaml');
  if (fs.existsSync(actorsPath)) {
    const parsed = readSimpleYaml(actorsPath);
    const list = Array.isArray(parsed?.actors) ? parsed.actors : [];
    return list.map((a: any) => {
      const rawKind = String(a.kind || '').trim().toLowerCase();
      return {
        id: String(a.id || '').trim(),
        kind: (rawKind === 'human' || rawKind === 'agent' ? rawKind : 'unknown') as ActorRecord['kind'],
        name: String(a.name || '').trim(),
        roles: Array.isArray(a.roles) ? a.roles.map((r: any) => String(r).toUpperCase()) : (a.role ? [String(a.role).toUpperCase()] : []),
        skills: Array.isArray(a.skills) ? a.skills.map(String) : [],
        signer_for: Array.isArray(a.signer_for) ? a.signer_for.map((x: any) => String(x).toUpperCase()) : [],
        public_key: a.public_key || a['ssh_public_key'] || a.sshPublicKey || undefined,
        active: a.active !== false && a.status !== 'disabled',
        source: 'actors' as const,
      };
    }).filter((a: ActorRecord) => a.id && a.name);
  }
  // Legacy compatibility only for repositories with no actors registry and no strict switch.
  const ownersPath = path.join(repoRoot, '.sdlc', 'owners.yaml');
  if (!fs.existsSync(ownersPath) || strictActorsEnabled(repoRoot)) return [];
  const parsed = readSimpleYaml(ownersPath);
  const list = Array.isArray(parsed?.owners) ? parsed.owners : [];
  return list.map((o: any) => ({
    id: String(o.id || '').trim(), kind: 'human' as const, name: String(o.name || '').trim(), roles: ['R10'],
    skills: [], signer_for: [], public_key: o.public_key || o.ssh_public_key || undefined,
    active: true, source: 'legacy-owner' as const,
  })).filter((a: ActorRecord) => a.id && a.name);
}

export function resolveActor(repoRoot: string, actorArg?: string): { actor?: ActorRecord; error?: string; strict: boolean; legacy: boolean } {
  const strict = strictActorsEnabled(repoRoot);
  const actors = loadActors(repoRoot);
  const arg = String(actorArg || '').trim();
  if (!arg) {
    if (!strict) return { strict, legacy: true };
    return { strict, legacy: false, error: '缺少 --actor <自然人 id|姓名>：本项目已启用研发角色注册，必须显式声明执行 Agent 的自然人归属' };
  }
  const hit = actors.find(a => a.id === arg || a.name === arg);
  if (!hit) return { strict, legacy: false, error: `actor【${arg}】未在 .sdlc/actors.yaml 注册` };
  if (!hit.active) return { strict, legacy: false, error: `actor【${arg}】已停用（active=false），不得启动任务` };
  if (strict) {
    if (hit.kind !== 'human' && hit.kind !== 'agent') {
      return { strict, legacy: false, error: `actor【${arg}】缺少合法 kind（必须显式声明 kind: human 或 kind: agent；禁止角色代号或匿名 actor 冒充）` };
    }
    if (hit.kind === 'human' && !hit.public_key) {
      return { strict, legacy: false, error: `actor【${arg}】是 human 但缺少 public_key（SSH/GPG 公钥），不得启动任务或成为签发人` };
    }
    if (hit.kind === 'agent' && hit.skills.length === 0) {
      return { strict, legacy: false, error: `actor【${arg}】是 agent 但缺少 skills 白名单（必须显式列出该 agent 可启动的技能）` };
    }
    if (isPlaceholderActor(hit)) {
      return { strict, legacy: false, error: `actor【${arg}】仍是模板占位值（replace-with / 替换为 / 示例公钥）；必须填写真实姓名、id 与可用公钥后才能启动任务或签发` };
    }
  }
  return { actor: hit, strict, legacy: hit.source === 'legacy-owner' };
}

export function normalizeOutputType(raw?: string): string | undefined {
  const x = String(raw || '').trim();
  if (!x) return undefined;
  return x.toUpperCase();
}

export function authorizeSkillStart(opts: { repoRoot: string; skill: string; role?: string; actor?: string; output?: string; allowLegacyNoRole?: boolean }): SkillAuthorization {
  const perms: any = PERMISSIONS;
  const skill = String(opts.skill || '').trim();
  const skillPerm = perms.skills?.[skill];
  if (!skillPerm) return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `技能 ${skill} 未在 contracts/roles/permissions.json 注册，拒绝启动` };
  const strict = strictActorsEnabled(opts.repoRoot);
  let role = String(opts.role || '').trim().toUpperCase();
  const actorRes = resolveActor(opts.repoRoot, opts.actor);
  if (strict || opts.actor) {
    if (actorRes.error) return { ok: false, rule_id: 'ROLE-ACTOR-NOT-REGISTERED', message: actorRes.error };
  }
  if (!role && actorRes.actor && strict) {
    const eligible = actorRes.actor.roles.filter(r => (skillPerm.allowed_start_roles || []).includes(r));
    if (eligible.length === 1) role = eligible[0];
    else if (eligible.length > 1) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `actor【${actorRes.actor.name}】可启动 ${skill} 的角色不唯一（${eligible.join(' / ')}），必须显式 --role` };
    } else {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `actor【${actorRes.actor.name}】已登记角色 [${actorRes.actor.roles.join(', ')}] 均无权启动 ${skill}（仅允许 ${(skillPerm.allowed_start_roles || []).join(' / ')}）` };
    }
  }
  if (!role) {
    if (strict) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `缺少 --role <R1..R10>：技能 ${skill} 启动授权角色为 ${(skillPerm.allowed_start_roles || []).join(' / ')}` };
    }
    return { ok: true, actor: actorRes.actor, role: undefined, outputTypes: [], policySha256: permissionPolicySha256() };
  }
  if (!perms.roles?.[role]) return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `未知研发角色 ${role}（允许 R1..R10）` };
  if (!(skillPerm.allowed_start_roles || []).includes(role)) {
    return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `角色 ${role} 无权启动技能 ${skill}（仅允许 ${(skillPerm.allowed_start_roles || []).join(' / ')}）` };
  }
  if (actorRes.actor && !actorRes.actor.roles.includes(role)) {
    return { ok: false, rule_id: 'ROLE-ACTOR-NOT-REGISTERED', message: `actor【${actorRes.actor.name}/${actorRes.actor.id}】未登记角色 ${role}（已登记：${actorRes.actor.roles.join(', ') || '无'}）` };
  }
  if (strict && actorRes.actor?.kind === 'agent' && !actorRes.actor.skills.includes(skill)) {
    return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `agent actor【${actorRes.actor.name}】未在 skills 白名单登记技能 ${skill}` };
  }

  const overrides = perms.roles?.[role]?.skill_output_overrides?.[skill];
  const allowedOutputs: string[] = (overrides && overrides.length ? overrides : (skillPerm.output_types || [])).map((x: string) => String(x).toUpperCase());
  let outputType = normalizeOutputType(opts.output);
  if (outputType) {
    if (!allowedOutputs.includes(outputType)) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `${role} 启动 ${skill} 仅允许输出 ${allowedOutputs.join(' / ') || '无受管文档'}，拒绝输出 ${outputType}` };
    }
    const dt = perms.docTypes?.[outputType];
    if (dt && !(dt.authorRoles || []).includes(role)) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `角色 ${role} 不能起草 ${outputType}（authorRoles=${(dt.authorRoles || []).join(' / ') || '无'}）` };
    }
  } else if (allowedOutputs.length === 1) {
    outputType = allowedOutputs[0];
    const dt = perms.docTypes?.[outputType];
    if (dt && !(dt.authorRoles || []).includes(role)) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `角色 ${role} 不能通过 ${skill} 起草 ${outputType}（authorRoles=${(dt.authorRoles || []).join(' / ')}）` };
    }
  } else if (strict && allowedOutputs.length > 1) {
    return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `技能 ${skill} 可产出多个受管类型（${allowedOutputs.join(' / ')}）；原则一次 run 只执行一个目标输出，严格模式必须显式 --output <类型>` };
  }
  return {
    ok: true,
    actor: actorRes.actor,
    role,
    outputType,
    outputTypes: outputType ? [outputType] : allowedOutputs,
    policySha256: permissionPolicySha256(),
  };
}

function resolveSkillSha256(skill: string): { sha: string; source: 'env' | 'contract' } {
  const envSha = String(process.env.SDLC_SKILL_SHA256 || '').trim();
  if (/^[0-9a-f]{64}$/i.test(envSha)) return { sha: envSha.toLowerCase(), source: 'env' };
  const material = JSON.stringify({ packVersion: META.packVersion, kitVersion: META.kitVersion, skill, contract: (PERMISSIONS as any).skills?.[skill] || null });
  return { sha: sha256Hex(material), source: 'contract' };
}

function resolveBaseCommit(repoRoot: string): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch { return null; }
}

export function leaseSigningPayload(lease: any): string {
  const clone: any = { ...lease };
  delete clone.lease_signature;
  delete clone.lease_path;
  return JSON.stringify(clone);
}

function signLeaseIfConfigured(data: any): string | undefined {
  const key = String(process.env.SDLC_LEASE_HMAC_KEY || '');
  if (!key) return undefined;
  return crypto.createHmac('sha256', key).update(leaseSigningPayload(data), 'utf8').digest('hex');
}

export function leaseFingerprint(lease: any): string {
  const stable: any = {};
  for (const k of ['schema_version', 'run_id', 'actor_id', 'actor_name', 'actor_kind', 'role', 'skill', 'output_type', 'output_types', 'base_commit', 'policy_sha256', 'skill_sha256', 'issued_at', 'expires_at', 'nonce', 'feature', 'task', 'status', 'completed_at', 'completion_artifact']) {
    if (lease && lease[k] !== undefined) stable[k] = lease[k];
  }
  return sha256Hex(JSON.stringify(stable));
}

export function issueRunLease(opts: { repoRoot: string; auth: SkillAuthorization; skill: string; feature?: string; task?: string }): RunLease | null {
  if (!opts.auth.ok || !opts.auth.role) return null;
  const runsDir = path.join(opts.repoRoot, '.sdlc', 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  const now = new Date();
  const runId = `run-${now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex')}`;
  const leasePath = path.join(runsDir, `${runId}.yaml`);
  const skillHash = resolveSkillSha256(opts.skill);
  const lease: RunLease = {
    schema_version: 2,
    run_id: runId,
    actor_id: opts.auth.actor?.id || 'legacy',
    actor_name: opts.auth.actor?.name || 'legacy',
    actor_kind: opts.auth.actor?.kind || 'human',
    role: opts.auth.role,
    skill: opts.skill,
    output_type: opts.auth.outputType || null,
    output_types: opts.auth.outputTypes || [],
    base_commit: resolveBaseCommit(opts.repoRoot),
    policy_sha256: opts.auth.policySha256 || permissionPolicySha256(),
    skill_sha256: skillHash.sha,
    skill_sha256_source: skillHash.source,
    issued_at: now.toISOString(),
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 12 * 3600 * 1000).toISOString(),
    nonce: crypto.randomBytes(12).toString('hex'),
    local_unsigned: true,
    status: 'active',
    lease_path: path.relative(opts.repoRoot, leasePath).replace(/\\/g, '/'),
  };
  const data: any = { ...lease };
  delete data.lease_path;
  if (opts.feature) { data.feature = opts.feature; lease.feature = opts.feature; }
  if (opts.task) { data.task = opts.task; lease.task = opts.task; }
  const sig = signLeaseIfConfigured(data);
  if (sig) { data.lease_signature = sig; data.local_unsigned = false; lease.lease_signature = sig; lease.local_unsigned = false; }
  fs.writeFileSync(leasePath, YAML.stringify(data, { lineWidth: 0 }), 'utf8');
  const audit = appendAuditEvent(opts.repoRoot, 'run_lease_issued', {
    run_id: lease.run_id, actor_id: lease.actor_id, actor_name: lease.actor_name, actor_kind: lease.actor_kind,
    role: lease.role, skill: lease.skill, output_type: lease.output_type, output_types: lease.output_types || [],
    policy_sha256: lease.policy_sha256, skill_sha256: lease.skill_sha256, issued_at: lease.issued_at, expires_at: lease.expires_at,
    nonce: lease.nonce, lease_fingerprint: leaseFingerprint(data),
  });
  if (!audit.ok) throw new Error(`Run Lease 签发审计事件写入失败（fail-closed）：${audit.message}`);
  return lease;
}

export function findLeaseIssuanceAudit(repoRoot: string, runId: string): any | null {
  const abs = path.join(repoRoot, '.sdlc', 'audit', 'events.jsonl');
  if (!fs.existsSync(abs)) return null;
  let hit: any = null;
  for (const line of fs.readFileSync(abs, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && ['run_lease_issued', 'run_lease_updated'].includes(String(e.type || '')) && String(e.run_id || '') === String(runId)) hit = e;
    } catch { /* malformed line handled by audit verify */ }
  }
  return hit;
}

export function loadLease(repoRoot: string, runId: string): any | null {
  if (!runId) return null;
  const p = path.join(repoRoot, '.sdlc', 'runs', `${runId}.yaml`);
  if (!fs.existsSync(p)) return null;
  const l = readSimpleYaml(p);
  if (!l) return null;
  l.lease_path = path.relative(repoRoot, p).replace(/\\/g, '/');
  return l;
}

export function completeRunLease(opts: { repoRoot: string; run: string; status?: 'completed' | 'revoked'; artifact?: string }): { ok: boolean; exitCode: number; message: string; lease?: any } {
  const repoRoot = path.resolve(opts.repoRoot);
  const run = String(opts.run || '').trim();
  if (!run) return { ok: false, exitCode: 2, message: 'context complete 需要 --run <Run Lease ID>' };
  const abs = path.join(repoRoot, '.sdlc', 'runs', `${run}.yaml`);
  if (!fs.existsSync(abs)) return { ok: false, exitCode: 1, message: `Run Lease 不存在：${run}` };
  const lease = readSimpleYaml(abs);
  if (!lease) return { ok: false, exitCode: 1, message: `Run Lease 解析失败：${run}` };
  if (lease.status !== 'active') return { ok: false, exitCode: 1, message: `Run Lease ${run} 当前状态=${lease.status}，只有 active 才能完结` };
  if (lease.expires_at && Date.parse(String(lease.expires_at)) < Date.now()) return { ok: false, exitCode: 1, message: `Run Lease ${run} 已过期，不得继续宣称完成` };
  const status = opts.status === 'revoked' ? 'revoked' : 'completed';
  lease.status = status;
  lease.completed_at = new Date().toISOString();
  const data: any = { ...lease };
  delete data.lease_path;
  if (opts.artifact) data.completion_artifact = opts.artifact;
  if (data.lease_signature) {
    const { lease_signature: _old, ...unsigned } = data;
    const sig = signLeaseIfConfigured(unsigned);
    if (sig) data.lease_signature = sig;
  }
  // 先追加审计事件再写租约文件：审计失败时不产生已变更但无审计记录的租约；
  // 若租约文件写入失败，则回滚追加的审计事件（保留原日志内容），避免留下不一致状态。
  const auditAbs = path.join(repoRoot, '.sdlc', 'audit', 'events.jsonl');
  const prevAuditText = fs.existsSync(auditAbs) ? fs.readFileSync(auditAbs, 'utf8') : null;
  const audit = appendAuditEvent(repoRoot, 'run_lease_updated', {
    run_id: data.run_id, status: data.status, completed_at: data.completed_at,
    completion_artifact: data.completion_artifact || null, lease_fingerprint: leaseFingerprint(data),
  });
  if (!audit.ok) return { ok: false, exitCode: 1, message: `Run Lease ${run} 状态=${status} 未写入：审计事件追加失败（fail-closed）：${audit.message}` };
  try {
    fs.writeFileSync(abs, YAML.stringify(data, { lineWidth: 0 }), 'utf8');
  } catch (e: any) {
    try {
      if (prevAuditText === null) fs.rmSync(auditAbs, { force: true });
      else fs.writeFileSync(auditAbs, prevAuditText, 'utf8');
    } catch { /* best-effort rollback; 审计与租约不一致时后续 checkLeaseForExec 会 fail-closed */ }
    return { ok: false, exitCode: 1, message: `Run Lease ${run} 写入失败，已回滚审计事件（fail-closed）：${e.message}` };
  }
  lease.lease_path = path.relative(repoRoot, abs).replace(/\\/g, '/');
  return { ok: true, exitCode: 0, message: `Run Lease ${run} 已标记 ${status}`, lease };
}

export function checkLeaseForExec(repoRoot: string, opts: { run?: string; role?: string; actor?: string; task?: string; outputType?: string; allowCompleted?: boolean }): { ok: boolean; message?: string; lease?: any } {
  if (!strictActorsEnabled(repoRoot)) return { ok: true };
  if (!opts.run) return { ok: false, message: '严格模式要求 --run <Run Lease ID>（由 context build --role ... --actor ... 生成），无租约不得执行' };
  const anchorPolicy = auditAnchorPolicy(repoRoot);
  if (!anchorPolicy.ok) return { ok: false, message: `AUDIT-ANCHOR-POLICY：${anchorPolicy.message}` };
  const lease = loadLease(repoRoot, opts.run);
  if (!lease) return { ok: false, message: `Run Lease 不存在：${opts.run}` };
  // 防篡改：先校验审计日志 hash-chain 连续且自洽（拒绝伪造/截断/重排审计事件），再比对租约指纹。
  const audit = verifyAuditLog(repoRoot);
  if (!audit.ok) return { ok: false, message: `Run Lease ${opts.run} 无法验证审计链完整性（${audit.rule_id || 'AUDIT-CHAIN-BROKEN'}）：${audit.message}` };
  const issuance = findLeaseIssuanceAudit(repoRoot, opts.run);
  if (!issuance) return { ok: false, message: `Run Lease ${opts.run} 缺少签发审计记录（run_lease_issued / run_lease_updated），来源不明或审计日志被删除，不得执行` };
  if (String(issuance.lease_fingerprint || '') !== leaseFingerprint(lease)) {
    return { ok: false, message: `Run Lease ${opts.run} 内容与审计记录不一致（role/skill/actor/policy/expires/status 等字段被篡改或状态被回改），拒绝执行` };
  }
  if (!opts.allowCompleted && lease.status !== 'active') return { ok: false, message: `Run Lease ${opts.run} 非 active 状态：${lease.status}` };
  if (opts.allowCompleted && !['active', 'completed'].includes(String(lease.status))) return { ok: false, message: `Run Lease ${opts.run} 状态非法：${lease.status}` };
  if (!(opts.allowCompleted && lease.status === 'completed') && Date.parse(String(lease.expires_at)) < Date.now()) return { ok: false, message: `Run Lease ${opts.run} 已过期（expires_at=${lease.expires_at}），请重新 context build` };
  if (lease.policy_sha256 !== permissionPolicySha256()) return { ok: false, message: `Run Lease ${opts.run} 的 policy_sha256 已过期（权限策略变更），请重新签署/生成租约` };
  for (const field of ['base_commit', 'skill_sha256', 'issued_at', 'nonce', 'output_type']) {
    if (lease[field] === undefined) return { ok: false, message: `Run Lease ${opts.run} 缺少 v2.1 必填字段 ${field}，请重新 context build 生成合规租约` };
  }
  if (lease.local_unsigned === true && process.env.SDLC_REQUIRE_SIGNED_LEASE === '1') {
    return { ok: false, message: `Run Lease ${opts.run} 为 local_unsigned；CI/SDLC_REQUIRE_SIGNED_LEASE=1 必须使用 runner HMAC 签名租约` };
  }
  const key = String(process.env.SDLC_LEASE_HMAC_KEY || '');
  if (lease.lease_signature && key) {
    const expected = crypto.createHmac('sha256', key).update(leaseSigningPayload(lease), 'utf8').digest('hex');
    if (expected !== String(lease.lease_signature)) return { ok: false, message: `Run Lease ${opts.run} HMAC 签名校验失败（租约被篡改或密钥不匹配）` };
  }
  if (opts.role && String(lease.role) !== String(opts.role).toUpperCase()) return { ok: false, message: `Run Lease 角色=${lease.role} 与 --role ${opts.role} 不一致` };
  if (opts.actor && ![lease.actor_id, lease.actor_name].includes(opts.actor)) return { ok: false, message: `Run Lease actor=${lease.actor_id}/${lease.actor_name} 与 --actor ${opts.actor} 不一致` };
  if (opts.task && lease.task && String(lease.task) !== opts.task) return { ok: false, message: `Run Lease 绑定任务 ${lease.task} 与当前 --task ${opts.task} 不一致` };
  if (opts.outputType && String(lease.output_type || '').toUpperCase() !== String(opts.outputType).toUpperCase()) {
    return { ok: false, message: `Run Lease 输出类型=${lease.output_type || '无'} 与目标产出 ${opts.outputType} 不一致（一次 run 仅允许一个角色/技能/输出，必须新建 run）` };
  }
  return { ok: true, lease };
}

export function canSignDocType(opts: { repoRoot: string; signerIdOrName: string; signerRole?: string; docType: string; author?: string }): { ok: boolean; message?: string; role?: string } {
  const perms: any = PERMISSIONS;
  const dt = perms.docTypes?.[opts.docType];
  if (!dt) return { ok: false, message: `未知文档类型 ${opts.docType}` };
  const allowed: string[] = dt.signerRoles || [];
  if (!allowed.length) return { ok: false, message: `${opts.docType} 按契约不进入签发流程（不得 approve）` };
  const role = String(opts.signerRole || '').trim().toUpperCase();
  const actors = loadActors(opts.repoRoot);
  const actor = actors.find(a => a.id === opts.signerIdOrName || a.name === opts.signerIdOrName);
  if (!strictActorsEnabled(opts.repoRoot)) return { ok: true, role: role || 'R10' };
  const sigPolicy = perms.signature || {};
  if (!actor) return { ok: false, message: `签字人 ${opts.signerIdOrName} 未在 .sdlc/actors.yaml 注册` };
  if (!actor.active) return { ok: false, message: `签字人 ${actor.name} 已停用（active=false），不得签发` };
  const forbidden = agentForbiddenActions();
  if (sigPolicy.requireHumanKind !== false && actor.kind !== 'human' && (forbidden.includes('approve') || forbidden.includes('sign'))) return { ok: false, message: `APPROVAL-AGENT-FORBIDDEN：actor ${actor.name} 的 kind=${actor.kind}；Agent 永远不能签发，签字人必须是 kind: human` };
  if (sigPolicy.requireHumanKind !== false && actor.kind !== 'human') return { ok: false, message: `APPROVAL-AGENT-FORBIDDEN：actor ${actor.name} 的 kind=${actor.kind}；Agent 永远不能签发，签字人必须是 kind: human` };
  if (!actor.public_key) return { ok: false, message: `签字人 ${actor.name} 缺少 human public_key，不能完成密码学验签` };
  if (isPlaceholderActor(actor)) return { ok: false, message: `签字人 ${actor.name} 仍是模板占位值（replace-with / 替换为 / 示例公钥），不得签发` };
  if (actor.signer_for.length > 0 && !actor.signer_for.includes(String(opts.docType).toUpperCase())) {
    return { ok: false, message: `签字人 ${actor.name} 的 signer_for 未授权 ${opts.docType}（当前：${actor.signer_for.join(', ')}）` };
  }
  const roles = role ? [role] : actor.roles;
  if (!roles.some(r => allowed.includes(r))) return { ok: false, message: `签字人角色 ${roles.join('/') || '无'} 不在 ${opts.docType} 允许签发角色 [${allowed.join(', ')}] 内` };
  if (role && !actor.roles.includes(role)) return { ok: false, message: `签字人 ${actor.name} 未登记角色 ${role}（已登记：${actor.roles.join(', ')}）` };
  const author = String(opts.author || '').replace(/\s*\(.*\)\s*/g, '').trim();
  const requireNonAuthor = dt.signerMustBeNonAuthor === true || sigPolicy.requireNonAuthorForAllSignedDocs === true;
  if (requireNonAuthor && author && (author === actor.name || author === actor.id || String(opts.author).endsWith(`(${actor.name})`))) {
    return { ok: false, message: `${opts.docType} 要求非作者签发：${actor.name} 同时为起草人` };
  }
  return { ok: true, role: roles.find(r => allowed.includes(r)) };
}

export interface OrganizationObligation {
  field: string;
  docType: string;
  value: any;
  enforcement: 'declarative-only';
  action: string;
  note: string;
}

/**
 * 声明性组织义务提示（不改变 enforcement：enforced=false 仍非机器强制）：
 * 从 contracts/roles/permissions.json 的 docTypes 字段枚举可由人核对的义务，
 * 供 `sdlc-gate obligations --type <T>` 与 review-card 显式展示，避免误以为已有机器兜底。
 */
export function organizationObligationsForType(docTypeRaw: string): { ok: boolean; docType?: string; obligations: OrganizationObligation[]; message: string } {
  const type = String(docTypeRaw || '').trim().toUpperCase();
  const perms: any = PERMISSIONS;
  const dt = type ? perms.docTypes?.[type] : null;
  if (!type || !dt) {
    return { ok: false, obligations: [], message: `未知文档类型【${docTypeRaw || '(空)'}】：请传 --type <PRD|MOD|FEAT|TD|ADR|API|DB|UIUX|TASK|DELIVERY|TP|TC|TR|BUG|ITER|RELEASE|RUNBOOK|INCIDENT|SECURITY|CR|REVIEW>` };
  }
  const decl = perms.enforcement?.declarativeOnly || {};
  const specs: Array<{ field: string; on: (v: any) => boolean; value: (v: any) => any; action: (v: any) => string }> = [
    { field: 'requiredUpstream', on: (v) => Array.isArray(v) && v.length > 0, value: (v) => v, action: (v) => `必需上游：${v.join(' / ')}（上游一致性与生效状态另由 doc-model/UPSTREAM-STALE/阶段门校验）` },
    { field: 'requiredWhen', on: (v) => typeof v === 'string' && v.trim().length > 0, value: (v) => v, action: (v) => `条件必填：${v}（不适用时须显式记录“不涉及+理由”）` },
    { field: 'allowNotApplicable', on: (v) => v === true, value: (v) => v, action: () => '允许登记不适用，但须在正文显式说明理由，禁止留空或套话' },
    { field: 'requiresMrReview', on: (v) => v === true, value: (v) => v, action: () => '提交 MR 并完成非作者人工评审留痕（组织流程，非机器强制）' },
    { field: 'reviewedLock', on: (v) => v === true, value: (v) => v, action: () => '评审后锁定：任何修改须使旧评审失效并重新评审/重跑门禁' },
    { field: 'neverEffective', on: (v) => v === true, value: (v) => v, action: () => '永不生效：不得作为生效签发依据（由状态机/类型分支执行）' },
    { field: 'rowCloseGate', on: (v) => v === true, value: (v) => v, action: () => '行关闭门：关闭前人工核对关联测试与证据（组织流程，非机器强制）' },
    { field: 'dualSignRecommended', on: (v) => v === true, value: (v) => v, action: () => '建议双人签发（高风险变更建议，非机器强制）' },
    { field: 'toolGenerated', on: (v) => v === true, value: (v) => v, action: () => '工具生成物：不得冒充人工评审/签发证据' },
  ];
  const obligations: OrganizationObligation[] = [];
  for (const sp of specs) {
    const raw = dt[sp.field];
    if (!sp.on(raw)) continue;
    obligations.push({
      field: sp.field, docType: type, value: sp.value(raw), enforcement: 'declarative-only',
      action: sp.action(raw), note: String(decl[`docTypes.${sp.field}`]?.note || ''),
    });
  }
  return {
    ok: true, docType: type, obligations,
    message: obligations.length
      ? `${type} 声明性组织义务 ${obligations.length} 项（非机器强制，须人工核对）：${obligations.map(o => o.field).join(', ')}`
      : `${type} 无额外声明性组织义务`,
  };
}