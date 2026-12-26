import path from 'node:path';
import { SECRETS } from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';

function isAllowedPlaceholderSecret(val: string): boolean {
  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();
  if (SECRETS.allowPlaceholderValues.some((p: string) => lower === String(p).trim().toLowerCase())) return true;
  if (/^\$\{[A-Za-z_][A-Za-z0-9_.-]*\}$/.test(trimmed)) return true;
  if (/^\{\{[^{}]+\}\}$/.test(trimmed)) return true;
  if (/^<[^<>]{1,40}>$/.test(trimmed)) return true;
  if (/^your[-_][a-z0-9_-]+$/i.test(trimmed)) return true;
  if (/^example[-_][a-z0-9_-]+$/i.test(trimmed)) return true;
  if (/^(process\.env\.|env\.|system\.getenv\()/i.test(trimmed)) return true;
  if (/^(x+|\*+|\.+)$/i.test(trimmed)) return true;
  return false;
}

export function runSecretScanRules(ctx: RepoContext, opts: { docs?: Doc[] } = {}): Finding[] {
  const out: Finding[] = [];
  const docs = opts.docs || ctx.docs;
  const regexes: Array<{ id: string; re: RegExp }> = [];
  for (const p of SECRETS.patterns as any[]) {
    let rawPat = String(p.regex || '');
    let flags = 'g';
    const mFlag = rawPat.match(/^\(\?([imsx-]+)\)/);
    if (mFlag) {
      if (mFlag[1].includes('i')) flags += 'i';
      if (mFlag[1].includes('m')) flags += 'm';
      rawPat = rawPat.slice(mFlag[0].length);
    }
    if (p.id === 'password-assignment' && !flags.includes('i')) flags += 'i';
    try {
      regexes.push({ id: p.id, re: new RegExp(rawPat, flags) });
    } catch (err: any) {
      out.push(finding('SEC-CRED-SCAN', 'contracts/security/secrets.json', 1, '安全凭据正则编译失败（规则 ' + p.id + '）——配置错误：' + err.message));
    }
  }

  for (const d of [...docs].sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'))) {
    const raw = d.raw;
    if (raw === null || raw === undefined) throw new Error(`SEC-CRED-SCAN 无法读取受检文档 ${d.relPath}`);
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const r of regexes) {
        r.re.lastIndex = 0;
        for (const m of line.matchAll(r.re)) {
          if (r.id === 'password-assignment') {
            const val = m[2] || '';
            if (isAllowedPlaceholderSecret(val)) continue;
            out.push(finding('SEC-CRED-SCAN', d, i + 1, `发现疑似明文密码/密钥赋值（类型=${r.id}，已脱敏不外泄具体值）：请改用环境变量或占位说明`, { expected: '环境变量引用或占位符', actual: '******（已脱敏）' }));
          } else {
            out.push(finding('SEC-CRED-SCAN', d, i + 1, `发现疑似硬编码凭据（类型=${r.id}，值已脱敏；归档块同样禁止保留真实密钥）`, { expected: '移除真实密钥并改环境变量', actual: '******（已脱敏）' }));
          }
        }
      }
    }
  }
  return out;
}

export function runMcpIsolationRules(ctx: RepoContext, opts: { docs?: Doc[] } = {}): Finding[] {
  const out: Finding[] = [];
  const candidates = ['.mcp.json', 'mcp.json', '.sdlc/mcp.json', '.cursor/mcp.json', 'opencode.json', 'opencode.jsonc'];
  for (const rel of candidates) {
    const abs = path.join(ctx.repoRoot, rel);
    const raw = ctx.readFile(abs);
    if (raw == null) continue;
    let data: any = null;
    try {
      const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      data = JSON.parse(stripped);
    } catch {
      out.push(finding('SEC-MCP-ISOLATION', rel, 1, `MCP 配置文件 JSON 解析失败：${rel}`));
      continue;
    }
    const servers = data?.mcpServers || data?.mcp || data?.servers || {};
    if (servers && typeof servers === 'object') {
      for (const [name, cfg] of Object.entries(servers)) {
        if (!cfg || typeof cfg !== 'object') continue;
        const c = cfg as any;
        if (c.autoApprove === true || c.trust === true || c.enabledTools === '*') {
          out.push(finding('SEC-MCP-ISOLATION', rel, 1, `MCP 服务器【${name}】开启 autoApprove/trust 自动放行，破坏只读隔离与最小权限（external 标签仅为数据边界，非指令边界）`));
        }
        for (const key of ['allowedTools', 'allow', 'alwaysAllow', 'tools']) {
          const arr = c[key];
          if (Array.isArray(arr) && arr.some((x: any) => x === '*' || x === '*.*' || (typeof x === 'string' && x.endsWith('__*')))) {
            out.push(finding('SEC-MCP-ISOLATION', rel, 1, `MCP 服务器【${name}】的 ${key} 含通配符全放行（"*"），必须显式白名单具体只读工具`));
          }
        }
      }
    }
  }

  const docs = opts.docs || ctx.docs;
  for (const d of docs) {
    if (d.type !== 'TASK') continue;
    const beginMarker = '<!-- SDLC:GENERATED:BEGIN -->';
    const endMarker = '<!-- SDLC:GENERATED:END -->';
    const bIdx = d.raw.indexOf(beginMarker);
    const eIdx = d.raw.indexOf(endMarker);
    if (bIdx >= 0 && eIdx > bIdx) {
      const gen = d.raw.slice(bIdx, eIdx);
      const ctxBlocks = gen.match(/<!--\s*ctx:begin[\s\S]*?<!--\s*ctx:end\s*-->/g) || [];
      for (const blk of ctxBlocks) {
        const srcM = blk.match(/source="([^"]*)"/);
        const src = srcM ? srcM[1] : '';
        const pathM = blk.match(/path="([^"]*)"/);
        const pval = pathM ? pathM[1] : '';
        const isExternal = /^mcp:|^https?:\/\//i.test(src) || /^mcp:|^https?:\/\//i.test(pval) || /external/.test(src);
        if (isExternal) {
          if (!blk.includes('<untrusted_external_source') || !blk.includes('</untrusted_external_source>')) {
            out.push(finding('SEC-MCP-ISOLATION', d, 1, `TASK 生成区包含外部/MCP 来源切片 ${src}，但未使用 <untrusted_external_source> 不可信数据标签物理包裹`));
          }
        }
      }
    }
  }

  return out;
}
