import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readSimpleYaml } from './rules/role-access';

export interface RunnerCapability {
  configured: boolean;
  adapter_id: string | null;
  mode: 'auto_if_verified' | 'prompt_only';
  can_auto_dispatch: boolean;
  capabilities: {
    subagent_dispatch: boolean;
    fresh_context: boolean;
    read_only_sandbox: boolean;
    separate_workspace: boolean;
    verifiable_session_id: boolean;
  };
  missing: string[];
  reason: string;
}

export function getRunnerCapability(repoRoot: string, skill?: string): RunnerCapability {
  const p = path.join(repoRoot, '.sdlc', 'runners.yaml');
  const zero: RunnerCapability = {
    configured: false, adapter_id: null, mode: 'prompt_only', can_auto_dispatch: false,
    capabilities: { subagent_dispatch: false, fresh_context: false, read_only_sandbox: false, separate_workspace: false, verifiable_session_id: false },
    missing: ['runners.yaml'], reason: '未配置 .sdlc/runners.yaml，保守退回 prompt_only：停下并交人类在新会话派发独立 Critic',
  };
  if (!fs.existsSync(p)) return zero;
  const doc = readSimpleYaml(p);
  if (!doc || typeof doc !== 'object') return { ...zero, missing: ['runners.yaml:parse'], reason: 'runners.yaml 解析失败，按不支持自动派发处理（fail-closed）' };
  const adapters = doc.adapters && typeof doc.adapters === 'object' ? doc.adapters : {};
  const activeId = String(doc.active_adapter || doc.active || '').trim();
  const bySkill = skill && doc.per_skill && doc.per_skill[skill] ? doc.per_skill[skill] : null;
  const chosenId = String((bySkill && bySkill.adapter) || activeId).trim();
  const adapter = chosenId ? adapters[chosenId] : null;
  if (!adapter) return { ...zero, configured: Object.keys(adapters).length > 0, reason: chosenId ? `active adapter ${chosenId} 未在 adapters 中定义` : '未选择 active_adapter' };
  const c = adapter.capabilities || {};
  const caps = {
    subagent_dispatch: c.subagent_dispatch === true,
    fresh_context: c.fresh_context === true,
    read_only_sandbox: c.read_only_sandbox === true,
    separate_workspace: c.separate_workspace === true,
    verifiable_session_id: c.verifiable_session_id === true,
  };
  // Config may only ENABLE when host explicitly advertises verification; default conservative.
  const hostVerified = adapter.verified === true;
  const missing: string[] = [];
  if (!caps.subagent_dispatch) missing.push('subagent_dispatch');
  if (!caps.fresh_context) missing.push('fresh_context');
  if (!caps.read_only_sandbox) missing.push('read_only_sandbox');
  if (!caps.separate_workspace) missing.push('separate_workspace');
  if (!caps.verifiable_session_id) missing.push('verifiable_session_id');
  if (!hostVerified) missing.push('verified');
  if (adapter.type !== 'subprocess' || !Array.isArray(adapter.command) || adapter.command.length === 0) missing.push('subprocess_dispatch_command');
  const can = missing.length === 0;
  return {
    configured: true,
    adapter_id: chosenId,
    mode: can ? 'auto_if_verified' : 'prompt_only',
    can_auto_dispatch: can,
    capabilities: caps,
    missing,
    reason: can ? `adapter ${chosenId} 已声明并由宿主验证全部隔离能力，可自动派发独立只读新会话` : `adapter ${chosenId} 能力未全部验证（缺少：${missing.join(', ')}），按 prompt_only 停下交人类派发`,
  };
}

export function dispatchViaAdapter(opts: { repoRoot: string; adapterId: string; payload: any; timeoutMs?: number }): { ok: boolean; message: string; result?: any; session_id?: string; reviewer_run_id?: string; isolation_attestation?: any } {
  const p = path.join(opts.repoRoot, '.sdlc', 'runners.yaml');
  const doc = readSimpleYaml(p);
  const adapter = doc?.adapters?.[opts.adapterId];
  if (!adapter || adapter.type !== 'subprocess' || !Array.isArray(adapter.command) || adapter.command.length === 0) {
    return { ok: false, message: `adapter ${opts.adapterId} 未配置可执行 subprocess command` };
  }
  const [cmd, ...args] = adapter.command.map(String);
  const r = spawnSync(cmd, args, {
    cwd: opts.repoRoot,
    input: JSON.stringify(opts.payload),
    encoding: 'utf8',
    timeout: Math.min(opts.timeoutMs || 600000, 900000),
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, SDLC_REVIEW_MODE: 'independent-readonly', SDLC_AUTHOR_RUN_ID: String(opts.payload?.author_run_id || '') },
  });
  if (r.error) return { ok: false, message: `adapter ${opts.adapterId} 启动失败：${r.error.message}` };
  if (r.status !== 0) return { ok: false, message: `adapter ${opts.adapterId} 退出码 ${r.status}：${(r.stderr || '').slice(0, 500)}` };
  let out: any;
  try { out = JSON.parse(String(r.stdout || '').trim()); } catch (e: any) { return { ok: false, message: `adapter ${opts.adapterId} 输出非 JSON：${e.message}` }; }
  const sessionId = String(out.session_id || '').trim();
  const reviewerRunId = String(out.reviewer_run_id || '').trim();
  const iso = out.isolation_attestation || {};
  if (!sessionId || !reviewerRunId) return { ok: false, message: `adapter ${opts.adapterId} 未返回可验证 session_id/reviewer_run_id` };
  if (!iso.fresh_context || !iso.read_only_sandbox || !iso.separate_workspace || !iso.verifiable_session_id) {
    return { ok: false, message: `adapter ${opts.adapterId} 隔离声明不完整（fresh_context/read_only_sandbox/separate_workspace/verifiable_session_id 必须全部 true）` };
  }
  const result = out.result || out.critic_result || out;
  return { ok: true, message: `adapter ${opts.adapterId} 已完成独立评审`, result, session_id: sessionId, reviewer_run_id: reviewerRunId, isolation_attestation: iso };
}