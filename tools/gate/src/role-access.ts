import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import YAML from 'yaml';
import { PERMISSIONS } from './contracts';
import { sha256Hex } from './normalize';

export interface ActorRecord {
  id: string;
  name: string;
  roles: string[];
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
  outputTypes?: string[];
  policySha256?: string;
}

export interface RunLease {
  schema_version: number;
  run_id: string;
  actor_id: string;
  actor_name: string;
  role: string;
  skill: string;
  output_types: string[];
  policy_sha256: string;
  created_at: string;
  expires_at: string;
  status: 'active';
  lease_path: string;
}

export function permissionPolicySha256(): string {
  return sha256Hex(JSON.stringify(PERMISSIONS));
}

export function readSimpleYaml(abs: string): any {
  try { return YAML.parse(fs.readFileSync(abs, 'utf8')) || {}; } catch { return null; }
}

export function strictActorsEnabled(repoRoot: string): boolean {
  const actors = path.join(repoRoot, '.sdlc', 'actors.yaml');
  if (fs.existsSync(actors)) return true;
  const cfg = path.join(repoRoot, '.sdlc', 'config.yaml');
  if (fs.existsSync(cfg)) {
    const c = readSimpleYaml(cfg);
    if (c && (c.strict === true || c.strictRoles === true || c.roles?.strict === true)) return true;
  }
  return false;
}

export function loadActors(repoRoot: string): ActorRecord[] {
  const actorsPath = path.join(repoRoot, '.sdlc', 'actors.yaml');
  if (fs.existsSync(actorsPath)) {
    const parsed = readSimpleYaml(actorsPath);
    const list = Array.isArray(parsed?.actors) ? parsed.actors : [];
    return list.map((a: any) => ({
      id: String(a.id || '').trim(),
      name: String(a.name || '').trim(),
      roles: Array.isArray(a.roles) ? a.roles.map(String) : (a.role ? [String(a.role)] : []),
      public_key: a.public_key || a['ssh_public_key'] || a.sshPublicKey || undefined,
      active: a.active !== false && a.status !== 'disabled',
      source: 'actors' as const,
    })).filter((a: ActorRecord) => a.id && a.name);
  }
  // Legacy compatibility only for repositories with no actors registry and no strict switch.
  const ownersPath = path.join(repoRoot, '.sdlc', 'owners.yaml');
  if (!fs.existsSync(ownersPath) || strictActorsEnabled(repoRoot)) return [];
  const parsed = readSimpleYaml(ownersPath);
  const list = Array.isArray(parsed?.owners) ? parsed.owners : [];
  return list.map((o: any) => ({
    id: String(o.id || '').trim(), name: String(o.name || '').trim(), roles: ['R10'],
    public_key: o.public_key || o.ssh_public_key || undefined, active: true, source: 'legacy-owner' as const,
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
  if (strict && !hit.public_key) return { strict, legacy: false, error: `actor【${arg}】缺少 public_key（SSH/GPG 公钥），不得启动任务或成为签发人` };
  return { actor: hit, strict, legacy: hit.source === 'legacy-owner' };
}

export function normalizeOutputType(raw?: string): string | undefined {
  const x = String(raw || '').trim();
  if (!x) return undefined;
  const upper = x.toUpperCase();
  if (['RELEASE', 'ITER', 'API', 'DB', 'UIUX', 'PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'TASK', 'DELIVERY', 'TP', 'TC', 'TR', 'BUG', 'RUNBOOK', 'INCIDENT', 'SECURITY', 'CR'].includes(upper)) return upper;
  return upper;
}

export function authorizeSkillStart(opts: { repoRoot: string; skill: string; role?: string; actor?: string; output?: string; allowLegacyNoRole?: boolean }): SkillAuthorization {
  const perms: any = PERMISSIONS;
  const skill = String(opts.skill || '').trim();
  const skillPerm = perms.skills?.[skill];
  if (!skillPerm) return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-SKILL', message: `技能 ${skill} 未在 contracts/roles/permissions.json 注册，拒绝启动` };
  const strict = strictActorsEnabled(opts.repoRoot);
  const roleRaw = String(opts.role || '').trim().toUpperCase();
  const role = roleRaw;
  const actorRes = resolveActor(opts.repoRoot, opts.actor);
  if (strict || opts.actor) {
    if (actorRes.error) return { ok: false, rule_id: 'ROLE-ACTOR-NOT-REGISTERED', message: actorRes.error };
  }
  if (!role) {
    if (strict && !(opts.allowLegacyNoRole && !strict)) {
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
  let outputType = normalizeOutputType(opts.output);
  if (outputType) {
    const overrides = perms.roles?.[role]?.skill_output_overrides?.[skill];
    if (overrides && !overrides.includes(outputType.toLowerCase())) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `角色 ${role} 启动 ${skill} 仅允许输出 ${overrides.join(' / ')}，拒绝输出 ${outputType}` };
    }
    if (!overrides && !(skillPerm.output_types || []).includes(outputType)) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `${skill} 不产出 ${outputType} 类型文档（允许输出：${(skillPerm.output_types || []).join(' / ') || '无'}）` };
    }
    const dt = perms.docTypes?.[outputType];
    if (dt && !(dt.authorRoles || []).includes(role)) {
      return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `角色 ${role} 不能起草 ${outputType}（authorRoles=${(dt.authorRoles || []).join(' / ') || '无'}）` };
    }
  } else {
    // If the skill produces exactly one output type, verify the role is an author for it.
    const outs = skillPerm.output_types || [];
    if (outs.length === 1 && !perms.roles?.[role]?.skill_output_overrides?.[skill]) {
      const dt = perms.docTypes?.[outs[0]];
      if (dt && !(dt.authorRoles || []).includes(role)) {
        return { ok: false, rule_id: 'ROLE-UNAUTHORIZED-DOC', message: `角色 ${role} 不能通过 ${skill} 起草 ${outs[0]}（authorRoles=${(dt.authorRoles || []).join(' / ')}）` };
      }
    }
    outputType = outs.length === 1 ? outs[0] : undefined;
  }
  return {
    ok: true,
    actor: actorRes.actor,
    role,
    outputTypes: outputType ? [outputType] : (skillPerm.output_types || []),
    policySha256: permissionPolicySha256(),
  };
}

export function issueRunLease(opts: { repoRoot: string; auth: SkillAuthorization; skill: string; feature?: string; task?: string }): RunLease | null {
  if (!opts.auth.ok || !opts.auth.role) return null;
  const runsDir = path.join(opts.repoRoot, '.sdlc', 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  const now = new Date();
  const runId = `run-${now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex')}`;
  const leasePath = path.join(runsDir, `${runId}.yaml`);
  const lease: RunLease = {
    schema_version: 1,
    run_id: runId,
    actor_id: opts.auth.actor?.id || 'legacy',
    actor_name: opts.auth.actor?.name || 'legacy',
    role: opts.auth.role,
    skill: opts.skill,
    output_types: opts.auth.outputTypes || [],
    policy_sha256: opts.auth.policySha256 || permissionPolicySha256(),
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 12 * 3600 * 1000).toISOString(),
    status: 'active',
    lease_path: path.relative(opts.repoRoot, leasePath).replace(/\\/g, '/'),
  };
  const data: any = { ...lease };
  delete data.lease_path;
  if (opts.feature) data.feature = opts.feature;
  if (opts.task) data.task = opts.task;
  fs.writeFileSync(leasePath, YAML.stringify(data, { lineWidth: 0 }), 'utf8');
  return lease;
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

export function checkLeaseForExec(repoRoot: string, opts: { run?: string; role?: string; actor?: string; task?: string }): { ok: boolean; message?: string; lease?: any } {
  if (!strictActorsEnabled(repoRoot)) return { ok: true };
  if (!opts.run) return { ok: false, message: '严格模式要求 --run <Run Lease ID>（由 context build --role ... --actor ... 生成），无租约不得执行' };
  const lease = loadLease(repoRoot, opts.run);
  if (!lease) return { ok: false, message: `Run Lease 不存在：${opts.run}` };
  if (lease.status !== 'active') return { ok: false, message: `Run Lease ${opts.run} 非 active 状态：${lease.status}` };
  if (Date.parse(String(lease.expires_at)) < Date.now()) return { ok: false, message: `Run Lease ${opts.run} 已过期（expires_at=${lease.expires_at}），请重新 context build` };
  if (lease.policy_sha256 !== permissionPolicySha256()) return { ok: false, message: `Run Lease ${opts.run} 的 policy_sha256 已过期（权限策略变更），请重新签署/生成租约` };
  if (opts.role && String(lease.role) !== String(opts.role).toUpperCase()) return { ok: false, message: `Run Lease 角色=${lease.role} 与 --role ${opts.role} 不一致` };
  if (opts.actor && ![lease.actor_id, lease.actor_name].includes(opts.actor)) return { ok: false, message: `Run Lease actor=${lease.actor_id}/${lease.actor_name} 与 --actor ${opts.actor} 不一致` };
  if (opts.task && lease.task && String(lease.task) !== opts.task) return { ok: false, message: `Run Lease 绑定任务 ${lease.task} 与当前 --task ${opts.task} 不一致` };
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
  if (!actor) return { ok: false, message: `签字人 ${opts.signerIdOrName} 未在 .sdlc/actors.yaml 注册` };
  const roles = role ? [role] : actor.roles;
  if (!roles.some(r => allowed.includes(r))) return { ok: false, message: `签字人角色 ${roles.join('/') || '无'} 不在 ${opts.docType} 允许签发角色 [${allowed.join(', ')}] 内` };
  if (dt.signerMustBeNonAuthor) {
    const author = String(opts.author || '').replace(/\s*\(.*\)\s*/g, '').trim();
    if (author && (author === actor.name || author === actor.id || String(opts.author).endsWith(`(${actor.name})`))) {
      return { ok: false, message: `${opts.docType} 要求非作者签发：${actor.name} 同时为起草人` };
    }
  }
  return { ok: true, role: roles.find(r => allowed.includes(r)) };
}