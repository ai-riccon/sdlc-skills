import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { PERMISSIONS } from './contracts';

export interface SignatureCheck { ok: boolean; message: string; algorithm?: string; key_id?: string; }

export function buildApprovalPayload(opts: { file: string; contentSha256: string; signerId: string; signerName: string; role: string; date: string }): string {
  return [
    'SDLC-APPROVAL-v1',
    `file:${String(opts.file || '').replace(/\\/g, '/')}`,
    `content_sha256:${opts.contentSha256}`,
    `signer:${opts.signerId}`,
    `signer_name:${opts.signerName}`,
    `role:${String(opts.role || '').toUpperCase()}`,
    `date:${opts.date}`,
    '',
  ].join('\n');
}

/** Detect automation/agent runtime. Deliberately does not treat generic CI=true as an agent: CI can still be a human-triggered signing ceremony with hardware key. */
export function detectAgentSigningEnvironment(env: NodeJS.ProcessEnv = process.env, extraVars: string[] = []): string | null {
  const truthy = (v: string | undefined): boolean => typeof v === 'string' && v.trim() !== '' && v.trim() !== '0' && v.trim().toLowerCase() !== 'false';
  // 契约 permissions.signature.agentEnvVar 声明的哨兵变量（以及项目 config.yaml 追加的变量列表）
  const contractEnvVar = String((PERMISSIONS as any).signature?.agentEnvVar || 'SDLC_AGENT_RUN');
  const contractVars = [contractEnvVar, ...extraVars.map(x => String(x || '').trim()).filter(Boolean)];
  for (const k of contractVars) {
    if (truthy(env[k])) return `${k}=${String(env[k]).slice(0, 8)} 环境变量表明当前为 Agent 自动化会话`;
  }
  const direct = String(env.SDLC_INVOKER_KIND || env.SDLC_AGENT_ENV || env.SDLC_ACTOR_KIND || '').toLowerCase().trim();
  if (['agent', 'llm', 'bot', 'subagent', 'assistant'].includes(direct)) return `SDLC_INVOKER_KIND/SDLC_AGENT_ENV=${direct}`;
  for (const k of ['CLAUDECODE', 'CODEX_AGENT', 'CURSOR_AGENT', 'DOUBAO_AGENT', 'OPENCODE_AGENT', 'AGENT_RUNTIME', 'AIDER_AGENT']) {
    if (truthy(env[k])) return `${k} 环境变量表明当前为 Agent 自动化会话`;
  }
  return null;
}

/**
 * 统一的项目级 Agent 环境检测（approve / exception create / exception-payload / review-card-payload / review-card-sign 共用）：
 * 读取 .sdlc/config.yaml#agent_env_vars 追加变量后调用 detectAgentSigningEnvironment；
 * 配置损坏不静默放行：仍按契约默认变量与内置 Agent 变量检测（损坏由其他门禁暴露）。
 */
export function detectProjectAgentSigningEnvironment(repoRoot: string, env: NodeJS.ProcessEnv = process.env): string | null {
  let extraVars: string[] = [];
  try {
    const cfgAbs = path.join(path.resolve(repoRoot), '.sdlc', 'config.yaml');
    if (fs.existsSync(cfgAbs)) {
      const cfg = YAML.parse(fs.readFileSync(cfgAbs, 'utf8'));
      if (Array.isArray(cfg?.agent_env_vars)) extraVars = cfg.agent_env_vars.map((x: any) => String(x));
    }
  } catch { /* malformed config surfaces elsewhere; env detection still runs with contract defaults */ }
  return detectAgentSigningEnvironment(env, extraVars);
}

function readSignature(signatureInput: string): { raw: string; format: 'base64' | 'json'; payload?: string; algorithm?: string; keyId?: string } | { error: string } {
  let text = String(signatureInput || '').trim();
  if (!text) return { error: '签名为空' };
  if (fs.existsSync(text)) {
    try { text = fs.readFileSync(text, 'utf8').trim(); } catch (e: any) { return { error: `签名文件不可读：${e.message}` }; }
  }
  if (!text) return { error: '签名文件为空' };
  if (text.startsWith('{')) {
    try {
      const j = JSON.parse(text);
      if (!j.signature || typeof j.signature !== 'string') return { error: '签名 JSON 缺少 signature 字段' };
      return { raw: j.signature.trim(), format: 'json', payload: typeof j.payload === 'string' ? j.payload : undefined, algorithm: j.algorithm, keyId: j.key_id || j.keyId };
    } catch (e: any) { return { error: `签名 JSON 解析失败：${e.message}` }; }
  }
  return { raw: text, format: 'base64' };
}

function verifyWithSshKeygen(opts: { publicKey: string; actorId: string; payload: string; signatureRaw: string; namespace?: string }): SignatureCheck {
  if (!/^-----BEGIN SSH SIGNATURE-----/.test(opts.signatureRaw)) {
    return { ok: false, message: 'SSH 公钥必须搭配 ssh-keygen -Y sign 产生的 -----BEGIN SSH SIGNATURE----- 签名（或改用 PEM 公钥配合 ed25519/rsa 原始签名）' };
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-approval-sig-'));
  try {
    const allowed = path.join(tmp, 'allowed_signers');
    const sig = path.join(tmp, 'approval.sig');
    const payloadFile = path.join(tmp, 'payload.txt');
    const ns = opts.namespace || 'sdlc-approval';
    fs.writeFileSync(allowed, `${opts.actorId} namespaces="${ns}" ${opts.publicKey.trim()}\n`, 'utf8');
    fs.writeFileSync(sig, opts.signatureRaw + '\n', 'utf8');
    fs.writeFileSync(payloadFile, opts.payload, 'utf8');
    const r = spawnSync('ssh-keygen', ['-Y', 'verify', '-f', allowed, '-I', opts.actorId, '-n', ns, '-s', sig], { input: opts.payload, encoding: 'utf8', timeout: 15000 });
    if (r.error) return { ok: false, message: `SSH 验签不可用：${r.error.message}` };
    if (r.status !== 0) return { ok: false, message: `SSH 验签失败：${(r.stderr || r.stdout || '').trim().slice(0, 300)}` };
    return { ok: true, message: 'SSH 验签通过', algorithm: 'ssh' };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function verifyWithGpg(opts: { publicKey?: string; actorId: string; payload: string; signatureRaw: string }): SignatureCheck {
  const pub = String(opts.publicKey || '').trim();
  if (!pub) return { ok: false, message: 'GPG 验签失败：签字 actor 未登记 public_key（必须绑定 actors.yaml 登记公钥）' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-approval-gpg-'));
  try {
    const homeDir = path.join(tmp, 'gnupg');
    fs.mkdirSync(homeDir, { recursive: true });
    try { fs.chmodSync(homeDir, 0o700); } catch { /* Windows best effort */ }
    const pubFile = path.join(tmp, 'registered-public.asc');
    const payloadFile = path.join(tmp, 'payload.txt');
    const sigFile = path.join(tmp, 'approval.asc');
    fs.writeFileSync(pubFile, pub.endsWith('\n') ? pub : pub + '\n', 'utf8');
    fs.writeFileSync(payloadFile, opts.payload, 'utf8');
    const sigText = opts.signatureRaw.includes('BEGIN PGP SIGNATURE') ? opts.signatureRaw : Buffer.from(opts.signatureRaw, 'base64').toString('utf8');
    fs.writeFileSync(sigFile, sigText + '\n', 'utf8');
    const gpgEnv = { ...process.env, GNUPGHOME: homeDir };
    // 1) 只在临时 GNUPGHOME 中导入 actors.yaml 登记的公钥，不读取/写入任何默认 keyring。
    const imp = spawnSync('gpg', ['--homedir', homeDir, '--batch', '--no-tty', '--yes', '--import', pubFile], { encoding: 'utf8', timeout: 15000, env: gpgEnv });
    if (imp.error) return { ok: false, message: `GPG 验签不可用：${imp.error.message}` };
    if (imp.status !== 0) {
      return { ok: false, message: `GPG 验签失败：登记公钥导入临时 keyring 失败（${(imp.stderr || imp.stdout || '').trim().slice(0, 300)}）` };
    }
    // 2) 确认临时 keyring 内确已存在可用公钥（避免导入空/损坏公钥被静默忽略）。
    const listed = spawnSync('gpg', ['--homedir', homeDir, '--batch', '--no-tty', '--with-colons', '--list-keys'], { encoding: 'utf8', timeout: 15000, env: gpgEnv });
    if (listed.error) return { ok: false, message: `GPG 验签不可用：${listed.error.message}` };
    if (listed.status !== 0 || !/^pub:/m.test(listed.stdout || '')) {
      return { ok: false, message: `GPG 验签失败：登记公钥导入后临时 keyring 无有效公钥（${(listed.stderr || listed.stdout || '').trim().slice(0, 300) || '无输出'}）` };
    }
    // 3) 仅在临时 keyring 验证签名；默认 keyring/外部 GNUPGHOME 均不参与。
    const args = ['--homedir', homeDir, '--batch', '--no-tty', '--yes', '--verify', sigFile, payloadFile];
    const r = spawnSync('gpg', args, { encoding: 'utf8', timeout: 15000, env: gpgEnv });
    if (r.error) return { ok: false, message: `GPG 验签不可用：${r.error.message}` };
    if (r.status !== 0) {
      return { ok: false, message: `GPG 验签失败（仅使用 actors.yaml 登记公钥的临时 keyring）：${(r.stderr || r.stdout || '').trim().slice(0, 300)}` };
    }
    return { ok: true, message: 'GPG 验签通过（登记公钥临时 keyring）', algorithm: 'gpg' };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function verifyApprovalSignature(opts: { actorId: string; publicKey: string; payload: string; signature: string; algorithmHint?: string }): SignatureCheck {
  const parsed = readSignature(opts.signature);
  if ('error' in parsed) return { ok: false, message: parsed.error };
  if (parsed.payload !== undefined && parsed.payload !== opts.payload) {
    return { ok: false, message: '签名 JSON 内 payload 与当前文档/签字人/日期规范化载荷不一致（签名对象已被替换或日期/角色不符）' };
  }
  const sigRaw = parsed.raw;
  const sigPolicy = (PERMISSIONS as any).signature || {};
  const defaultAlgorithm = String(sigPolicy.defaultAlgorithm || '').trim();
  const supportedAlgorithms = Array.isArray(sigPolicy.supportedAlgorithms) ? sigPolicy.supportedAlgorithms.map(String) : [];
  const alg = String(parsed.algorithm || opts.algorithmHint || defaultAlgorithm || '').toLowerCase();
  const pub = String(opts.publicKey || '').trim();
  if (!pub) return { ok: false, message: '签字 actor 未登记 public_key，无法验签' };

  if (alg.includes('gpg') || pub.includes('BEGIN PGP PUBLIC KEY BLOCK')) {
    return verifyWithGpg({ publicKey: pub, actorId: opts.actorId, payload: opts.payload, signatureRaw: sigRaw });
  }
  if (pub.startsWith('ssh-') || /^-----BEGIN SSH SIGNATURE-----/.test(sigRaw)) {
    return verifyWithSshKeygen({ publicKey: pub, actorId: opts.actorId, payload: opts.payload, signatureRaw: sigRaw });
  }
  if (!pub.includes('BEGIN') && !alg) {
    return { ok: false, message: `public_key 既非 SSH 公钥也非 PEM/GPG 公钥（或签名文件缺少 algorithm；契约默认 ${defaultAlgorithm || 'ssh-ed25519'}，支持 ${supportedAlgorithms.join(' / ') || 'ssh-ed25519 / openpgp'}），拒绝验签` };
  }
  try {
    const key = crypto.createPublicKey(pub);
    const data = Buffer.from(opts.payload, 'utf8');
    let sig: Buffer;
    try { sig = Buffer.from(sigRaw.replace(/\s+/g, ''), 'base64'); } catch { return { ok: false, message: '签名不是合法 base64' }; }
    const keyType = key.asymmetricKeyType || '';
    let ok = false;
    if (keyType === 'ed25519' || keyType === 'ed448') ok = crypto.verify(null, data, key, sig);
    else ok = crypto.verify('sha256', data, key, sig);
    if (!ok) return { ok: false, message: `密码学验签失败（公钥类型=${keyType}）：签名与文档内容/签字人/日期/角色不匹配` };
    return { ok: true, message: `密码学验签通过（${keyType}）`, algorithm: keyType };
  } catch (e: any) {
    return { ok: false, message: `公钥或签名格式无法验证：${e.message}` };
  }
}