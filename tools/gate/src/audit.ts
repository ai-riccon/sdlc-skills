import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

function sha256(s: string): string { return crypto.createHash('sha256').update(s).digest('hex'); }
function canonical(v: any): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}
function logPath(repoRoot: string): string { return path.join(repoRoot, '.sdlc', 'audit', 'events.jsonl'); }

function verifyAnchorObject(sourceLabel: string, anchor: any, events: any[]): string | null {
  const count = Number(anchor?.count);
  const rootHash = String(anchor?.root_hash || '');
  if (!Number.isInteger(count) || count < 0 || !/^[0-9a-f]{64}$/.test(rootHash)) {
    return `${sourceLabel} 锚点格式非法（需要非负整数 count 与 64 位十六进制 root_hash）`;
  }
  if (count === 0) return events.length === 0 ? null : `${sourceLabel} 锚点声明 0 条审计事件，但本地存在 ${events.length} 条（审计链被整体重写）`;
  if (events.length < count) return `${sourceLabel} 锚点声明 ${count} 条事件，本地仅 ${events.length} 条（审计链被截断）`;
  const at = String(events[count - 1]?.event_hash || '');
  if (at !== rootHash) return `${sourceLabel} 锚点 root_hash=${rootHash.slice(0, 16)}… 与本地第 ${count} 条 event_hash=${at.slice(0, 16)}… 不一致（审计链被整体重写/替换）`;
  return null;
}

// 仅外部锚点（SDLC_AUDIT_ANCHOR_FILE，指向仓库外不可写位置：CI 产物/远端）计入；
// 本地 .sdlc/audit/anchor.json 可被同仓写者伪造，不再作为「锚点一致」的信任依据。
function anchorErrorsFor(repoRoot: string, events: any[], allowMissingExternalAnchor = false): string[] {
  const out: string[] = [];
  const extRel = String(process.env.SDLC_AUDIT_ANCHOR_FILE || '').trim();
  if (!extRel) return out;
  const extAbs = path.resolve(repoRoot, extRel);
  const relToRepo = path.relative(path.resolve(repoRoot), extAbs);
  if (relToRepo === '' || (!relToRepo.startsWith('..' + path.sep) && relToRepo !== '..' && !path.isAbsolute(relToRepo))) {
    out.push(`外部审计锚点位于仓库内：${extAbs}（同仓写者可篡改，不作为外部锚点，fail-closed）`);
  } else if (!fs.existsSync(extAbs)) {
    // 首次 bootstrap（仅 audit push --init-anchor 显式要求时）允许锚点文件尚不存在；
    // 其余 verify/preflight 仍 fail-closed，且锚点存在时永远严格比对。
    if (!allowMissingExternalAnchor) out.push(`外部审计锚点文件不存在：${extAbs}（SDLC_AUDIT_ANCHOR_FILE 已配置，fail-closed）`);
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(extAbs, 'utf8'));
      const err = verifyAnchorObject('外部审计锚点', parsed, events);
      if (err) out.push(err);
    } catch (e: any) {
      out.push(`外部审计锚点无法解析：${e.message}`);
    }
  }
  return out;
}

export function appendAuditEvent(repoRoot: string, type: string, payload: Record<string, any>): { ok: boolean; event?: any; path: string; message: string } {
  const abs = logPath(repoRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let prevHash = '0'.repeat(64);
  let seq = 1;
  if (fs.existsSync(abs)) {
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(l => l.trim());
    if (lines.length) {
      try {
        const last = JSON.parse(lines[lines.length - 1]);
        prevHash = String(last.event_hash || prevHash);
        seq = Number(last.seq || lines.length) + 1;
      } catch {
        return { ok: false, path: abs, message: '现有审计日志最后一行无法解析，拒绝追加（先 audit verify 处理）' };
      }
    }
  }
  const core: any = { schema_version: 'audit-event/v2.1', seq, ts: new Date().toISOString(), type, ...payload, prev_hash: prevHash };
  const event = { ...core, event_hash: sha256(prevHash + '\n' + canonical(core)) };
  try {
    fs.appendFileSync(abs, JSON.stringify(event) + '\n', 'utf8');
  } catch (e: any) {
    return { ok: false, path: abs, message: `审计事件写入失败：${e.message}` };
  }
  return { ok: true, event, path: path.relative(repoRoot, abs).replace(/\\/g, '/'), message: `审计事件已追加：seq=${seq} type=${type}` };
}

export function verifyAuditLog(repoRoot: string, inputPath?: string, opts?: { allowMissingExternalAnchor?: boolean }): any {
  const abs = inputPath ? path.resolve(repoRoot, inputPath) : logPath(repoRoot);
  if (!fs.existsSync(abs)) return { ok: true, exitCode: 0, total: 0, events: 0, message: '审计日志不存在（尚未有签发/例外事件）' };
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(l => l.trim());
  const errors: string[] = [];
  const parsedEvents: any[] = [];
  let prev = '0'.repeat(64);
  let expectedSeq = 1;
  lines.forEach((line, idx) => {
    let e: any;
    try { e = JSON.parse(line); } catch (err: any) { errors.push(`第 ${idx + 1} 行 JSON 解析失败：${err.message}`); return; }
    parsedEvents.push(e);
    if (Number(e.seq) !== expectedSeq) errors.push(`第 ${idx + 1} 行 seq=${e.seq} 期望 ${expectedSeq}`);
    if (String(e.prev_hash || '') !== prev) errors.push(`第 ${idx + 1} 行 prev_hash 与上一条 event_hash 不连续（链被截断/重排）`);
    const { event_hash, ...core } = e;
    const expect = sha256(prev + '\n' + canonical(core));
    if (String(event_hash || '') !== expect) errors.push(`第 ${idx + 1} 行 event_hash 校验失败（内容被篡改）`);
    prev = String(event_hash || '');
    expectedSeq++;
  });
  const chainOk = errors.length === 0;
  const externalAnchorConfigured = Boolean(String(process.env.SDLC_AUDIT_ANCHOR_FILE || '').trim());
  // 仅外部锚点（agent 不可写位置）校验主日志；无外部锚点时不得声称「锚点一致」。
  const anchorErrors = !inputPath && chainOk && externalAnchorConfigured ? anchorErrorsFor(repoRoot, parsedEvents, opts?.allowMissingExternalAnchor === true) : [];
  const ok = chainOk && anchorErrors.length === 0;
  const ruleId = ok ? undefined : (chainOk ? 'AUDIT-ANCHOR-MISMATCH' : 'AUDIT-CHAIN-BROKEN');
  const anchorNote = externalAnchorConfigured
    ? '，外部锚点一致'
    : '；未配置外部审计锚点 SDLC_AUDIT_ANCHOR_FILE（仅能发现局部篡改，无法发现整链自洽重写）';
  return {
    ok, exitCode: ok ? 0 : 1, total: lines.length, events: lines.length, integrity: chainOk,
    anchored: externalAnchorConfigured,
    anchor_mode: externalAnchorConfigured ? 'external' : 'none',
    anchors_ok: externalAnchorConfigured ? anchorErrors.length === 0 : null,
    rule_id: ruleId,
    errors: chainOk ? anchorErrors : errors,
    message: ok
      ? `审计日志完整性通过（${lines.length} 条，hash chain 连续${anchorNote}）`
      : (chainOk ? `审计链外部锚点校验失败：${anchorErrors[0]}` : `审计日志完整性失败：${errors[0]}`),
  };
}

export function exportAuditLog(repoRoot: string, outPath: string): any {
  const src = logPath(repoRoot);
  if (!fs.existsSync(src)) return { ok: false, exitCode: 1, message: '审计日志不存在，无可导出事件' };
  const v = verifyAuditLog(repoRoot);
  if (!v.ok) return { ok: false, exitCode: 1, rule_id: 'AUDIT-CHAIN-BROKEN', message: `导出前完整性校验失败：${v.message}`, errors: v.errors };
  const absOut = path.resolve(repoRoot, outPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const events = fs.readFileSync(src, 'utf8').split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l));
  const exportedAt = new Date().toISOString();
  const rootHash = events.length ? String(events[events.length - 1].event_hash) : '0'.repeat(64);
  const bundle: any = { schema_version: 'audit-export/v2.1', exported_at: exportedAt, count: events.length, root_hash: rootHash, events };
  bundle.bundle_sha256 = sha256(canonical({ exported_at: exportedAt, count: events.length, root_hash: rootHash, events }));
  fs.writeFileSync(absOut, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
  return { ok: true, exitCode: 0, path: path.relative(repoRoot, absOut).replace(/\\/g, '/'), count: events.length, root_hash: rootHash, bundle_sha256: bundle.bundle_sha256, message: `审计包已导出：${events.length} 条，root_hash=${rootHash.slice(0, 16)}…` };
}

export function pushAuditLog(opts: { repoRoot: string; url: string; token?: string; initAnchor?: boolean }): any {
  const extRelCheck = String(process.env.SDLC_AUDIT_ANCHOR_FILE || '').trim();
  if (opts.initAnchor && !extRelCheck) {
    return { ok: false, exitCode: 2, message: 'audit push --init-anchor 需要同时设置 SDLC_AUDIT_ANCHOR_FILE（仓库外锚点文件路径），否则无法写入初始锚点' };
  }
  const v = verifyAuditLog(opts.repoRoot, undefined, { allowMissingExternalAnchor: opts.initAnchor === true });
  if (!v.ok) return { ok: false, exitCode: 1, rule_id: 'AUDIT-CHAIN-BROKEN', message: `推送前完整性校验失败：${v.message}`, errors: v.errors };
  const abs = logPath(opts.repoRoot);
  const events = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l)) : [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-audit-push-'));
  const bodyFile = path.join(tmpDir, 'audit-push.json');
  const body = JSON.stringify({ schema_version: 'audit-push/v2.1', pushed_at: new Date().toISOString(), events });
  fs.writeFileSync(bodyFile, body, 'utf8');
  try {
    const args = ['-sS', '-o', path.join(tmpDir, 'response.txt'), '-w', '%{http_code}', '-X', 'POST', '-H', 'content-type: application/json'];
    if (opts.token) args.push('-H', `authorization: Bearer ${opts.token}`);
    args.push('--data-binary', `@${bodyFile}`, opts.url);
    const r = spawnSync('curl', args, { encoding: 'utf8', timeout: 30000 });
    if (r.error) return { ok: false, exitCode: 2, message: `远端审计推送异常：curl 不可用（${r.error.message}）` };
    const httpCode = String(r.stdout || '').trim();
    if (r.status !== 0) return { ok: false, exitCode: 2, message: `远端审计推送失败：curl exit=${r.status} ${(r.stderr || '').slice(0, 300)}` };
    if (!/^2\d\d$/.test(httpCode)) return { ok: false, exitCode: 1, message: `远端审计接收失败：HTTP ${httpCode}` };
    const pushedAt = new Date().toISOString();
    const rootHash = events.length ? String(events[events.length - 1].event_hash) : '0'.repeat(64);
    const anchor = {
      schema_version: 'audit-anchor/v2.1', url: opts.url, pushed_at: pushedAt,
      count: events.length, root_hash: rootHash, http_status: Number(httpCode),
    };
    const extRel = String(process.env.SDLC_AUDIT_ANCHOR_FILE || '').trim();
    const anchorExistedBefore = extRel && fs.existsSync(path.resolve(opts.repoRoot, extRel));
    if (extRel) {
      const extAbs = path.resolve(opts.repoRoot, extRel);
      try {
        fs.mkdirSync(path.dirname(extAbs), { recursive: true });
        fs.writeFileSync(extAbs, JSON.stringify(anchor, null, 2) + '\n', 'utf8');
      } catch (e: any) {
        return { ok: false, exitCode: 1, message: `远端已接收审计事件（HTTP ${httpCode}）但外部锚点写入失败（${extAbs}）：${e.message}` };
      }
    }
    const anchorNote = extRel
      ? `并写入外部审计锚点（${extRel}${opts.initAnchor && !anchorExistedBefore ? '，bootstrap 初始锚点' : ''}）`
      : '（未设置 SDLC_AUDIT_ANCHOR_FILE：未写入外部锚点，本地锚点不作为信任依据）';
    return {
      ok: true, exitCode: 0, pushed: events.length, url: opts.url, http_status: Number(httpCode),
      anchored: Boolean(extRel), anchor_count: events.length, anchor_root_hash: rootHash,
      anchor_bootstrapped: Boolean(extRel && opts.initAnchor && !anchorExistedBefore),
      message: `已推送 ${events.length} 条审计事件到远端（HTTP ${httpCode}）${anchorNote}`,
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function auditLogExists(repoRoot: string): boolean { return fs.existsSync(logPath(repoRoot)); }