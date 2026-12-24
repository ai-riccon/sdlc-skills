import fs from 'node:fs';
import path from 'node:path';
import { colIndex, SECRETS } from '../contracts';
import { RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';

function isAllowedPlaceholderSecret(val: string): boolean {
  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();
  // 仅允许完整值命中白名单占位符或受限占位模式，禁止 substring/前缀放行（避免 exampleRealSecret123 这类真实密钥被误放行）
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

export function runSecretScanRules(ctx: RepoContext, opts: { explicitPaths?: string[] } = {}): Finding[] {
  const out: Finding[] = [];
  const seenFiles = new Map<string, string>(); // absPath -> displayRel

  const explicitGiven = Boolean(opts.explicitPaths && opts.explicitPaths.length > 0);
  if (explicitGiven) {
    // 显式路径检查只扫描目标文档 + 显式指定的额外文件，避免无关文档噪声；全仓检查（无 --path）仍扫描全部受治理文档
    for (const d of ctx.targetDocs) seenFiles.set(d.absPath, d.relPath);
  } else {
    for (const d of ctx.docs) seenFiles.set(d.absPath, d.relPath);
  }
  for (const p of opts.explicitPaths || []) {
    const abs = path.isAbsolute(p) ? p : path.resolve(ctx.repoRoot, p);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      seenFiles.set(abs, path.relative(ctx.repoRoot, abs).replace(/\\/g, '/'));
    }
  }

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
      out.push(finding('SEC-CRED-SCAN', 'contracts/security/secrets.json', 1, '安全凭据正则编译失败（规则 ' + p.id + '）——配置错误 fail-closed：' + err.message));
    }
  }

  for (const [absFile, rel] of Array.from(seenFiles.entries()).sort((a, b) => a[0].localeCompare(b[0], 'en'))) {
    // seenFiles 仅收录已确认存在的文件；ctx.readFile 已统一处理内存覆盖与磁盘读取。若异常返回 null 则 fail-closed 抛错，绝不静默跳过凭据扫描
    const raw = ctx.readFile(absFile);
    if (raw === null) throw new Error(`SEC-CRED-SCAN fail-closed: 无法读取受检文件 ${rel}`);
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const r of regexes) {
        r.re.lastIndex = 0;
        for (const m of line.matchAll(r.re)) {
          if (r.id === 'password-assignment') {
            const val = m[2] || '';
            if (isAllowedPlaceholderSecret(val)) continue;
            out.push(finding('SEC-CRED-SCAN', rel, i + 1, `发现疑似明文密码/密钥赋值（类型=${r.id}，已脱敏不外泄具体值）：请改用环境变量/密钥管理服务引用`, { expected: '环境变量引用或占位符', actual: '******（已脱敏）' }));
          } else {
            out.push(finding('SEC-CRED-SCAN', rel, i + 1, `发现疑似硬编码凭据（类型=${r.id}，值已脱敏；若位于 archive 归档块同样禁止保留真实密钥）`, { expected: '移除真实密钥并改环境变量', actual: '******（已脱敏）' }));
          }
        }
      }
    }
  }

  return out;
}

export function runMcpIsolationRules(ctx: RepoContext): Finding[] {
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
          out.push(finding('SEC-MCP-ISOLATION', rel, 1, `MCP 服务器【${name}】开启 autoApprove/trust 自动放行，破坏物理隔离与最小权限（external 标签仅为数据边界，非指令边界）`));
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

  // Check TASK generated slices from external sources are wrapped in <untrusted_external_source>
  for (const d of ctx.docs) {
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
