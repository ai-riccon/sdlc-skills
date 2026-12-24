import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { colIndex, STATUS } from './contracts';
import { Doc, RepoContext, normalizeAbs, renderDocWithFrontmatter } from './doc-model';
import { extractSectionBySelector, parseAst } from './markdown';
import { normalizeLfOnly, normalizeText, sha256Hex, canonicalHashPayload } from './normalize';
import { finding } from './finding';
import type { Finding } from './types';
import { isPlaceholderText, nonAllDashRows } from './rule-utils';

export const GEN_BEGIN = '<!-- SDLC:GENERATED:BEGIN -->';
export const GEN_END = '<!-- SDLC:GENERATED:END -->';

export interface SliceFilter {
  module?: string;
  fr?: string[];
  ac?: string[];
}

export interface SliceDecl {
  rowIdx: number;
  rawDocRef: string;
  docRefClean: string;
  loc: string;
  declaredVersion: string;
  declaredStatus: string;
  declaredCheck: string;
  selectors: string[];
  isExternal: boolean;
}

export interface ComputedSlice {
  declIdx: number;
  docCode: string;
  section: string;
  absPath: string | null;
  relPath: string;
  version: string;
  docSha256: string; // informational only — never enforced
  sliceSha256: string; // enforced: hash of normalized referenced slice content
  innerContent: string; // raw slice text (used for ctx block inner, compared literally)
  external: boolean;
  sourceStatus: string;
  sourceType: string;
}

export function parseSectionSelectors(raw: string): { selectors: string[]; error?: string } {
  const s = (raw || '').trim();
  if (!s || s === '—' || s === '-') return { selectors: [] };
  if (s === '全文' || s === '*') return { selectors: ['全文'] };
  const parts = s.split(/[,，、;；\s]+/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const body = p.replace(/^§+\s*/, '').replace(/[章节]$/, '').trim();
    if (body === '全文') {
      out.push('全文');
      continue;
    }
    const range = body.match(/^(\d+)\s*[-~～—–至]\s*(\d+)$/);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a > b || b - a > 50) return { selectors: [], error: `章节区间非法：${p}` };
      for (let n = a; n <= b; n++) out.push(String(n));
      continue;
    }
    if (!/^\d+$/.test(body)) return { selectors: [], error: `无法解析章节选择器“${p}”（支持数字、§N、全文与 N-M 区间）` };
    out.push(String(Number(body)));
  }
  const uniq = Array.from(new Set(out));
  uniq.sort((a, b) => (a === '全文' ? -1 : b === '全文' ? 1 : Number(a) - Number(b)));
  return { selectors: uniq };
}

function sectionSetOfSelectors(selectors: string[]): string[] {
  const expanded: string[] = [];
  for (const s of selectors) {
    if (s === '全文') return ['全文'];
    expanded.push(s);
  }
  return Array.from(new Set(expanded)).sort((a, b) => Number(a) - Number(b));
}

function formatCtxLine(selectors: string[]): string {
  const set = sectionSetOfSelectors(selectors);
  if (set.length === 0) return 'ctx: 无';
  if (set.length === 1 && set[0] === '全文') return 'ctx: 全文';
  return 'ctx: ' + set.map((s) => '§' + s).join('、');
}

function cleanCellRef(raw: string): { id: string; rest: string } {
  const link = raw.match(/\[([^\]]+)\]\(([^)]+)\)/);
  if (link) return { id: link[1].trim(), rest: link[2].trim() };
  return { id: raw.trim(), rest: raw.trim() };
}

function escapeAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/\s+/g, ' ').trim();
}

function unescapeAttr(v: string): string {
  return v.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

/** Normalize slice_filter from CLI args or frontmatter (`module` may be comma/array; fr/ac may be comma string/array). */
export function normalizeSliceFilter(raw: any): SliceFilter | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const toList = (v: any): string[] => {
    const arr = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
    const out: string[] = [];
    for (const item of arr) {
      for (const part of String(item ?? '').split(/[,，\s]+/)) {
        const s = part.trim();
        if (s) out.push(s);
      }
    }
    return Array.from(new Set(out));
  };
  const fr = toList(raw.fr);
  const ac = toList(raw.ac);
  const mods = toList(raw.module);
  const out: any = {};
  if (mods.length) out.module = mods.join(',');
  if (fr.length) out.fr = fr;
  if (ac.length) out.ac = ac;
  return Object.keys(out).length ? (out as SliceFilter) : null;
}

function stripIdKindAndSuffix(idRaw: string): { kind: string; featureScope: string; domain: string } {
  const id = String(idRaw || '').trim().toUpperCase();
  const parts = id.split('-');
  const kind = parts[0] || '';
  let scopeParts: string[] = [];
  if (kind === 'FR' || kind === 'AC') {
    // FR-AUTH-01-01 / AC-AUTH-01-01 -> feature scope AUTH-01 (drop kind and last sequence segment)
    scopeParts = parts.length >= 4 ? parts.slice(1, -1) : parts.slice(1);
  } else if (kind === 'MOD') {
    scopeParts = parts.slice(1);
  } else {
    scopeParts = parts.slice(1);
  }
  const featureScope = scopeParts.join('-');
  const domain = scopeParts[0] || '';
  return { kind, featureScope, domain };
}

/**
 * 应用 frontmatter/CLI slice_filter：对 FR/AC 编号列表类表格按行过滤（保留表头、BR 行与非表格正文），
 * 不改动正文叙述。保持 AST 解析跳过代码块伪标题的语义（标题定位来自 remark AST）。
 * 语义：
 * - module：匹配行内 MOD- 编号，或匹配 FR/AC 的域段（FR-AUTH-01-01 / AC-AUTH-01-01 的 AUTH；也接受 AUTH-01）；
 * - fr：匹配显式 FR 编号，或匹配 AC 行的同特性段（AC-AUTH-01-01 与 FR-AUTH-01-01 同属 AUTH-01）；
 * - ac：匹配显式 AC 编号，或匹配 FR 行的同特性段；
 * - 多个维度同时提供时按 AND 匹配；未提供维度不约束。
 */
export function applySliceFilter(sliceTextRaw: string, filterInput?: SliceFilter | null): string {
  const sliceText = sliceTextRaw;
  const filter = normalizeSliceFilter(filterInput);
  if (!filter) return sliceText;
  const frSet = new Set((filter.fr || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean));
  const acSet = new Set((filter.ac || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean));
  const modTokens = new Set(String(filter.module || '')
    .split(/[,，\s]+/)
    .map((x) => x.trim().toUpperCase().replace(/^MOD-/, ''))
    .filter(Boolean));
  const frScopes = new Set(Array.from(frSet).map((id) => stripIdKindAndSuffix(id).featureScope).filter(Boolean));
  const acScopes = new Set(Array.from(acSet).map((id) => stripIdKindAndSuffix(id).featureScope).filter(Boolean));

  const ast = parseAst(sliceText);
  const dropRanges: Array<{ start: number; end: number }> = [];
  const visit = (node: any) => {
    if (node.type === 'table') {
      // GFM mdast table children = [headerRow, bodyRow...]; delimiter row is not a node (starting at 2 skipped first data row).
      for (let i = 1; i < node.children.length; i++) {
        const row = node.children[i];
        const rowText = sliceText.slice(row.position.start.offset, row.position.end.offset);
        const frIds = (rowText.match(/\bFR-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
        const acIds = (rowText.match(/\bAC-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
        const modIds = (rowText.match(/\bMOD-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
        // 仅对含 FR/AC 标识的需求/验收行做过滤；BR/MOD/纯文字行保留
        if (frIds.length === 0 && acIds.length === 0) continue;
        const rowModules = new Set<string>();
        const rowScopes = new Set<string>();
        for (const id of [...frIds, ...acIds]) {
          const s = stripIdKindAndSuffix(id);
          if (s.domain) rowModules.add(s.domain);
          if (s.featureScope) { rowModules.add(s.featureScope); rowScopes.add(s.featureScope); }
        }
        for (const id of modIds) {
          const s = stripIdKindAndSuffix(id);
          if (s.domain) rowModules.add(s.domain);
          if (s.featureScope) rowModules.add(s.featureScope);
        }
        const checks: boolean[] = [];
        if (modTokens.size > 0) {
          const modHit = Array.from(modTokens).some((m) => rowModules.has(m) || Array.from(rowScopes).some((sc) => sc === m || sc.startsWith(m + '-')));
          checks.push(modHit);
        }
        if (frSet.size > 0) {
          const frHit = frIds.some((id) => frSet.has(id)) || acIds.some((id) => frScopes.has(stripIdKindAndSuffix(id).featureScope));
          checks.push(frHit);
        }
        if (acSet.size > 0) {
          const acHit = acIds.some((id) => acSet.has(id)) || frIds.some((id) => acScopes.has(stripIdKindAndSuffix(id).featureScope));
          checks.push(acHit);
        }
        const keepRow = checks.every(Boolean);
        if (!keepRow) dropRanges.push({ start: row.position.start.offset, end: row.position.end.offset });
      }
    }
    if (node.children) for (const c of node.children) visit(c);
  };
  visit(ast);
  if (dropRanges.length === 0) return sliceText;
  dropRanges.sort((a, b) => b.start - a.start);
  let out = sliceText;
  for (const r of dropRanges) out = out.slice(0, r.start) + out.slice(r.end);
  return out.replace(/\n{3,}/g, '\n\n');
}

function extractSliceContent(srcBody: string, selector: string, filter?: SliceFilter | null): { inner: string; error?: string } {
  if (selector === '全文') {
    const filtered = filter ? applySliceFilter(srcBody, filter) : srcBody;
    return { inner: normalizeLfOnly(filtered).trim() + '\n' };
  }
  const sec = extractSectionBySelector(srcBody, selector);
  if (sec === null || sec === undefined) {
    const heads = parseAst(srcBody).children
      .filter((n: any) => n.type === 'heading')
      .map((n: any) => srcBody.slice(n.position.start.offset, n.position.end.offset));
    return { inner: '', error: `上游缺少声明章节 §${selector}；上游现有标题：${heads.slice(0, 20).join(' | ')}` };
  }
  const filtered = filter ? applySliceFilter(sec, filter) : sec;
  return { inner: normalizeLfOnly(filtered).trim() + '\n' };
}

export interface TaskDocpack {
  decls: SliceDecl[];
  slices: ComputedSlice[];
  parseErrors: Array<{ message: string; line?: number }>;
  declaredSectionSet: string[];
  sliceGroupHashes: Map<number, string>; // rowIdx -> combined slice sha12 for 校验值 cell
  filter?: SliceFilter | null;
}

export function resolveExternalCachePath(repoRoot: string, loc: string): string {
  const hash = sha256Hex(loc).slice(0, 16);
  return path.join(repoRoot, '.sdlc', 'cache', 'mcp', `${hash}.md`);
}

function stableJson(v: any): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}';
}

function verifyExternalCacheMeta(repoRoot: string, loc: string, cacheAbs: string, content: string): string | null {
  const metaAbs = cacheAbs.replace(/\.md$/i, '.meta.json');
  if (!fs.existsSync(metaAbs)) return `外部来源 ${loc} 缺少 metadata 文件 ${path.relative(repoRoot, metaAbs)}（须记录 owner/source_uri/revision/content_sha256/fetched_at/ttl_seconds/key_id/signature）`;
  let meta: any;
  try { meta = JSON.parse(fs.readFileSync(metaAbs, 'utf8')); } catch (e: any) { return `外部来源 ${loc} metadata JSON 解析失败：${e.message}`; }
  for (const k of ['owner', 'source_uri', 'revision', 'content_sha256', 'fetched_at', 'ttl_seconds', 'key_id', 'signature']) {
    if (meta[k] === undefined || meta[k] === null || String(meta[k]).trim() === '') return `外部来源 ${loc} metadata 缺少必填字段 ${k}`;
  }
  if (String(meta.source_uri) !== loc) return `外部来源 ${loc} metadata.source_uri=${meta.source_uri} 与引用定位不一致`;
  const actual = sha256Hex(content);
  if (String(meta.content_sha256).replace(/^sha256:/, '') !== actual) return `外部来源 ${loc} 缓存正文与 metadata.content_sha256 不匹配（内容可能被替换或缓存损坏）`;
  const fetched = Date.parse(String(meta.fetched_at));
  const ttl = Number(meta.ttl_seconds);
  if (!Number.isFinite(fetched) || !Number.isFinite(ttl) || ttl <= 0 || ttl > 7 * 24 * 3600) return `外部来源 ${loc} metadata.fetched_at/ttl_seconds 非法（ttl 必须在 1..604800 秒）`;
  if (Date.now() > fetched + ttl * 1000) return `外部来源 ${loc} 缓存已超过 TTL（fetched_at=${meta.fetched_at}, ttl_seconds=${ttl}）；必须重新拉取，禁止继续使用过期缓存`;
  const trustPath = path.join(repoRoot, '.sdlc', 'mcp-trust.json');
  if (!fs.existsSync(trustPath)) return `外部来源 ${loc} 缺少信任根 .sdlc/mcp-trust.json；无法验证 metadata 签名，拒绝采信缓存`;
  let trust: any;
  try { trust = JSON.parse(fs.readFileSync(trustPath, 'utf8')); } catch (e: any) { return `外部来源 ${loc} 信任根解析失败：${e.message}`; }
  const key = trust.keys?.[String(meta.key_id)];
  if (!key || !key.publicKeyPem) return `外部来源 ${loc} metadata.key_id=${meta.key_id} 不在信任根中`;
  try {
    const { signature: _sig, ...signedPayload } = meta;
    const payload = Buffer.from(stableJson(signedPayload), 'utf8');
    const sig = Buffer.from(String(meta.signature), 'base64');
    const alg = key.algorithm === 'rsa-sha256' ? 'sha256' : null;
    const ok = alg ? crypto.verify(alg, payload, key.publicKeyPem, sig) : crypto.verify(null, payload, key.publicKeyPem, sig);
    if (!ok) return `外部来源 ${loc} metadata 签名验证失败（key_id=${meta.key_id}）`;
  } catch (e: any) { return `外部来源 ${loc} metadata 签名验证异常：${e.message}`; }
  return null;
}

export function computeTaskDocpack(t: Doc, ctx: RepoContext, opts?: { filter?: SliceFilter | null }): TaskDocpack {
  const tableSpec = (t.spec?.tables || []).find((x: any) => x.anchor === 'task-refs');
  const refTable = t.tables.find((x) => x.anchor === 'task-refs')
    || t.tables.find((tb) => tableSpec && colIndex(tb.headers, tableSpec.columns[0]) >= 0 && colIndex(tb.headers, '需读章节') >= 0);
  const decls: SliceDecl[] = [];
  const slices: ComputedSlice[] = [];
  const parseErrors: Array<{ message: string; line?: number }> = [];
  const declaredSelectorsRaw: string[] = [];
  const sliceGroupHashes = new Map<number, string>();
  const filter = normalizeSliceFilter(opts && 'filter' in opts ? opts.filter : (t.frontmatter?.slice_filter as SliceFilter | undefined));

  if (refTable) {
    const cRef = colIndex(refTable.headers, '引用的文档');
    const cLoc = colIndex(refTable.headers, '定位');
    const cVer = colIndex(refTable.headers, '版本');
    const cStatus = colIndex(refTable.headers, '状态');
    const cSec = colIndex(refTable.headers, '需读章节');
    const cCheck = colIndex(refTable.headers, '校验值');
    const rows = nonAllDashRows(refTable);
    rows.forEach((row, localIdx) => {
      const rawRef = (row.cells[cRef] || '').trim();
      if (!rawRef) return;
      const parsedRef = cleanCellRef(rawRef);
      const docRefClean = parsedRef.id;
      const loc = (row.cells[cLoc] || '').trim() || parsedRef.rest;
      const declaredVersion = (cVer >= 0 ? row.cells[cVer] : '') || '';
      const declaredStatus = (cStatus >= 0 ? row.cells[cStatus] : '') || '';
      const declaredCheck = (cCheck >= 0 ? row.cells[cCheck] : '') || '';
      const secRaw = (cSec >= 0 ? row.cells[cSec] : '') || '';
      const parsedSec = parseSectionSelectors(secRaw);
      const rowIdx = refTable.rows.indexOf(row);
      const isExternal = loc.startsWith('mcp:') || /^https?:\/\//i.test(loc) || loc.startsWith('external:');
      if (parsedSec.error) {
        parseErrors.push({ message: `${rawRef} 需读章节解析失败：${parsedSec.error}`, line: refTable.startLine + 2 + localIdx });
        return;
      }
      const selectors = parsedSec.selectors.length > 0 ? parsedSec.selectors : ['全文'];
      decls.push({
        rowIdx, rawDocRef: rawRef, docRefClean, loc,
        declaredVersion, declaredStatus, declaredCheck,
        selectors, isExternal,
      });
      declaredSelectorsRaw.push(...selectors);
    });

    decls.forEach((d, declIdx) => {
      const declSlices: string[] = [];
      for (const sel of d.selectors) {
        let absPath: string | null = null;
        let relPath = '';
        let docCode = d.docRefClean || 'EXTERNAL';
        let contentRaw = '';
        let sourceStatus = d.declaredStatus || '—';
        let sourceType = 'EXTERNAL';
        let version = d.declaredVersion || '—';

        if (d.isExternal) {
          relPath = d.loc;
          const cache = ctx.exists(resolveExternalCachePath(ctx.repoRoot!, d.loc)) ? resolveExternalCachePath(ctx.repoRoot!, d.loc) : null;
          if (!cache) {
            parseErrors.push({ message: `外部来源 ${d.loc} 缺少本地缓存 ${path.relative(ctx.repoRoot!, resolveExternalCachePath(ctx.repoRoot!, d.loc))}，请先拉取缓存并记录拉取时间` });
            continue;
          }
          contentRaw = ctx.readFile(cache) || '';
          const metaErr = verifyExternalCacheMeta(ctx.repoRoot!, d.loc, cache, contentRaw);
          if (metaErr) {
            parseErrors.push({ message: metaErr });
            continue;
          }
          sourceStatus = String(d.declaredStatus || '已生效');
        } else {
          const candidates = new Map<string, string>();
          const codeHits = ctx.docsByCode.get(d.docRefClean) || [];
          if (codeHits.length > 0) candidates.set('code', codeHits[0].absPath);
          const tryPaths = [d.docRefClean, d.loc].filter((x) => x && x !== '—');
          for (const p of tryPaths) {
            const cleanP = p.replace(/^file:\/\//, '').split('#')[0];
            if (/^[a-z]+:/i.test(cleanP) && !/^[A-Za-z]:[\\/]/.test(cleanP)) continue;
            const abs1 = path.isAbsolute(cleanP) ? normalizeAbs(cleanP) : normalizeAbs(path.resolve(ctx.repoRoot!, cleanP));
            const abs2 = normalizeAbs(path.resolve(path.dirname(t.absPath), cleanP));
            for (const cand of [abs1, abs2]) {
              if (ctx.exists(cand) && (ctx.readFile(cand) || '').includes('---')) {
                const hit = ctx.docs.find((doc) => doc.absPath === cand);
                candidates.set('path:' + cand, hit ? hit.absPath : cand);
              }
            }
          }
          if (candidates.size === 0) {
            parseErrors.push({ message: `任务包 §2 引用的上游文档无法定位：${d.rawDocRef}（定位=${d.loc}）` });
            continue;
          }
          const firstAbs = candidates.values().next().value!;
          const srcDoc = ctx.docs.find((doc) => doc.absPath === firstAbs);
          absPath = firstAbs;
          relPath = path.relative(ctx.repoRoot!, firstAbs).replace(/\\/g, '/');
          docCode = srcDoc?.code || d.docRefClean;
          contentRaw = ctx.readFile(firstAbs) || '';
          sourceStatus = srcDoc ? ((STATUS.statusToZh as Record<string, string>)[srcDoc.status || ''] || srcDoc.status || '未知') : sourceStatus;
          sourceType = srcDoc?.type || 'DOC';
          version = srcDoc?.version || d.declaredVersion || '—';
        }

        const srcBody = contentRaw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
        const ex = extractSliceContent(srcBody, sel, filter);
        if (ex.error) {
          parseErrors.push({ message: `${docCode} ${ex.error}` });
          continue;
        }
        const innerContent = ex.inner;
        const sliceSha256 = sha256Hex(normalizeText(innerContent));
        const docSha256 = sha256Hex(normalizeText(canonicalHashPayload(contentRaw))); // informational only
        slices.push({
          declIdx, docCode, section: sel, absPath, relPath,
          version, docSha256, sliceSha256, innerContent,
          external: d.isExternal, sourceStatus, sourceType,
        });
        declSlices.push(sliceSha256);
      }
      // 校验值列 = 该引用行所选切片 slice_sha256 排序拼接的 sha256 前 12 位（仅依赖被引用切片，不受无关章节影响）
      sliceGroupHashes.set(d.rowIdx, sha256Hex(declSlices.slice().sort().join('\n')).slice(0, 12));
    });
  }

  const declaredSectionSet = sectionSetOfSelectors(declaredSelectorsRaw);
  return { decls, slices, parseErrors, declaredSectionSet, sliceGroupHashes, filter: filter || null };
}

export function renderGeneratedRegion(docpack: TaskDocpack): string {
  const lines: string[] = [
    GEN_BEGIN,
    formatCtxLine(docpack.declaredSectionSet),
    '> 离线可执行层：本生成区已内嵌编码所需上游切片，正常编码只需读本文件。',
    '> 受控追读层：仅当 frontmatter `allow_upstream_read: true` 时可只读核对 §2 白名单文件；若上游与快照不一致，立即停止编码并请求刷新任务包，不得按新上游直接编码。',
  ];
  for (const s of docpack.slices) {
    const attrs = [
      `code="${escapeAttr(s.docCode)}"`,
      `section="${escapeAttr(s.section)}"`,
      `path="${escapeAttr(s.relPath)}"`,
      `v="${escapeAttr(s.version)}"`,
      `slice_sha256="${s.sliceSha256}"`,
      `doc_sha256="${s.docSha256}"`,
      s.external ? `external="true"` : '',
    ].filter(Boolean).join(' ');
    lines.push(`<!-- ctx:begin ${attrs} -->`);
    if (s.external) {
      lines.push(`<untrusted_external_source source="${escapeAttr(s.relPath)}">`);
      lines.push(s.innerContent.replace(/\s+$/, ''));
      lines.push('</untrusted_external_source>');
    } else {
      lines.push(s.innerContent.replace(/\s+$/, ''));
    }
    lines.push('<!-- ctx:end -->');
  }
  lines.push(GEN_END);
  return lines.join('\n');
}

export interface GeneratedBlock {
  attrs: Record<string, string>;
  rawAttrs: string;
  inner: string;
  rawText: string;
}

export function parseGeneratedBlocks(raw: string): { found: boolean; region: string; blocks: GeneratedBlock[]; rawInner: string; startIdx: number; endIdx: number } {
  const b = raw.indexOf(GEN_BEGIN);
  const e = raw.indexOf(GEN_END);
  if (b < 0 || e < 0 || e <= b) {
    return { found: false, region: '', blocks: [], rawInner: '', startIdx: b, endIdx: e };
  }
  const region = raw.slice(b + GEN_BEGIN.length, e);
  const blocks: GeneratedBlock[] = [];
  const re = /<!--\s*ctx:begin\s+([\s\S]*?)-->\s*\n([\s\S]*?)\n?<!--\s*ctx:end\s*-->/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(region)) !== null) {
    const rawAttrs = m[1].trim();
    const attrs: Record<string, string> = {};
    const attrRe = /([\w-]+)="([^"]*)"/g;
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(rawAttrs)) !== null) attrs[am[1]] = unescapeAttr(am[2]);
    blocks.push({ attrs, rawAttrs, inner: m[2].trim() + '\n', rawText: m[0] });
  }
  const normalizedBlocksLen = blocks.reduce((acc, x) => acc + x.rawText.length, 0);
  void normalizedBlocksLen;
  return { found: true, region, blocks, rawInner: region, startIdx: b, endIdx: e + GEN_END.length };
}

export function buildRefreshedTaskBody(t: Doc, ctx: RepoContext, opts?: { filter?: SliceFilter | null }): { body: string; docpack: TaskDocpack; error?: string } {
  const dp = computeTaskDocpack(t, ctx, opts);
  if (dp.parseErrors.length > 0) {
    return { body: t.body, docpack: dp, error: dp.parseErrors.map((e) => e.message).join('；') };
  }
  // 回填 §2 表：版本、状态（最新）、校验值（组合 slice 哈希），按 body 内行号精确替换
  const tableSpec = (t.spec?.tables || []).find((x: any) => x.anchor === 'task-refs');
  const refTable = t.tables.find((x) => x.anchor === 'task-refs')
    || t.tables.find((tb) => tableSpec && colIndex(tb.headers, tableSpec.columns[0]) >= 0);
  let body = normalizeLfOnly(t.body);
  if (refTable) {
    const cRef = colIndex(refTable.headers, '引用的文档');
    const cVer = colIndex(refTable.headers, '版本');
    const cStatus = colIndex(refTable.headers, '状态');
    const cCheck = colIndex(refTable.headers, '校验值');
    const bodyLines = body.split('\n');
    for (const row of refTable.rows) {
      const rawRef = (row.cells[cRef] || '').trim();
      if (!rawRef) continue;
      const matchDecls = dp.decls.filter((d) => d.rawDocRef === rawRef);
      if (matchDecls.length === 0) continue;
      const cells = row.cells.slice();
      const mySlices = dp.slices.filter((s) => matchDecls.some((md) => dp.decls.indexOf(md) === s.declIdx));
      if (cVer >= 0 && mySlices.length > 0 && !matchDecls[0].isExternal) cells[cVer] = mySlices[0].version;
      if (cStatus >= 0 && mySlices.length > 0 && !matchDecls[0].isExternal) cells[cStatus] = mySlices[0].sourceStatus;
      if (cCheck >= 0) cells[cCheck] = String(dp.sliceGroupHashes.get(matchDecls[0].rowIdx) || '—');
      const lineIdx = row.line - 1 - t.bodyOffsetLine;
      if (lineIdx >= 0 && lineIdx < bodyLines.length && bodyLines[lineIdx].trim().startsWith('|')) {
        bodyLines[lineIdx] = '| ' + cells.join(' | ') + ' |';
      }
    }
    body = bodyLines.join('\n');
  }

  const genRegion = renderGeneratedRegion(dp);
  if (body.includes(GEN_BEGIN) && body.includes(GEN_END)) {
    const b = body.indexOf(GEN_BEGIN);
    const e = body.indexOf(GEN_END) + GEN_END.length;
    body = body.slice(0, b) + genRegion + body.slice(e);
  } else {
    body = body.trimEnd() + '\n\n' + genRegion + '\n';
  }
  return { body, docpack: dp };
}

export function runTaskSliceRule(ctx: RepoContext, docsToCheck: Doc[], opts: { filterOverride?: SliceFilter | null } = {}): Finding[] {
  const out: Finding[] = [];
  for (const t of docsToCheck) {
    if (t.type !== 'TASK' || t.unrecognized) continue;
    const parsed = parseGeneratedBlocks(t.raw);
    const refTable = t.tables.find((x) => x.anchor === 'task-refs');
    const hasRealDecl = refTable ? nonAllDashRows(refTable).some((r) => {
      const v = (r.cells[colIndex(refTable.headers, '引用的文档')] || '').trim();
      return v && v !== '—' && !isPlaceholderText(v);
    }) : false;

    if (!parsed.found) {
      if (hasRealDecl || t.status === 'effective') {
        out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1, '任务包缺少生成区标记 <!-- SDLC:GENERATED:BEGIN --> ... <!-- SDLC:GENERATED:END -->，请运行 docpack build/refresh 生成'));
      }
      continue;
    }
    const dp = ('filterOverride' in opts) ? computeTaskDocpack(t, ctx, { filter: opts.filterOverride }) : computeTaskDocpack(t, ctx);
    for (const pe of dp.parseErrors) {
      out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1, `任务包上游引用/切片解析失败：${pe.message}`));
    }

    // 手改生成区检测：重算完整生成区并与原文比对（忽略首尾换行差异）
    const expectedRegion = '\n' + renderGeneratedRegion(dp).slice(GEN_BEGIN.length, -GEN_END.length) + '\n';
    const stripEdge = (s: string) => s.replace(/^\s*\n/, '').replace(/\s+$/, '');
    const stripHandCompare = (s: string) => stripEdge(s).replace(/\s+doc_sha256="[^"]*"/g, ''); const bodyHasHandEdit = stripHandCompare(parsed.region) !== stripHandCompare(renderGeneratedRegion(dp).slice(GEN_BEGIN.length, -GEN_END.length));
    void expectedRegion;

    // 三方 ctx 集合相等：生成区 ctx: 行 == §2 需读章节声明集合 == 实际生成快照章节集合
    const ctxLineMatch = parsed.region.match(/(?:^|\n)\s*ctx\s*[：:]\s*([^\n]+)/);
    const ctxLineVal = ctxLineMatch ? ctxLineMatch[1].trim() : '';
    const ctxLineParsed = ctxLineVal === '无' ? { selectors: [] } : parseSectionSelectors(ctxLineVal);
    const ctxLineSet = sectionSetOfSelectors(ctxLineParsed.selectors || []);
    const genSectionsSet = sectionSetOfSelectors(parsed.blocks.map((b) => b.attrs.section || ''));
    const declaredSet = dp.declaredSectionSet;
    const setsEq = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
    const ctxMatchesDecl = setsEq(ctxLineSet, declaredSet);
    const ctxMatchesGen = setsEq(ctxLineSet, genSectionsSet);
    if (!ctxLineMatch) {
      out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, t.bodyOffsetLine + 1, '生成区缺少 ctx: 章节声明行，请运行 docpack refresh 重新生成'));
    } else if (!ctxMatchesDecl || !ctxMatchesGen) {
      out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, t.bodyOffsetLine + 1, `ctx 三方集合不一致：ctx 行声明={${ctxLineSet.join(',')}}，§2 声明={${declaredSet.join(',')}}，生成快照={${genSectionsSet.join(',')}}（必须三者相等）`));
    }

    // (docCode, section) 对集合必须一致
    const declaredPairs = new Set<string>();
    dp.decls.forEach((d) => d.selectors.forEach((sel) => declaredPairs.add(`${d.docRefClean}@@${sel}`)));
    const genPairs = new Set<string>();
    parsed.blocks.forEach((b) => genPairs.add(`${b.attrs.code || ''}@@${b.attrs.section || ''}`));
    const missing = Array.from(declaredPairs).filter((x) => !genPairs.has(x));
    const extra = Array.from(genPairs).filter((x) => !declaredPairs.has(x));
    if (missing.length > 0 || extra.length > 0) {
      out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, t.bodyOffsetLine + 1, `任务包切片 (文档, 章节) 集合不一致：缺失=[${missing.join(', ')}]，多余=[${extra.join(', ')}]`));
    }

    // 每个被引用切片的 slice_sha256 强校验（不校验全文 doc_sha256；未引用章节改错别字不误伤！）
    for (const s of dp.slices) {
      const hit = parsed.blocks.find((b) => (b.attrs.code === s.docCode || b.attrs.path === s.relPath) && b.attrs.section === s.section);
      if (!hit) continue;
      if (hit.attrs.slice_sha256 !== s.sliceSha256) {
        out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, t.bodyOffsetLine + 1, `切片 ${s.docCode} §${s.section} 的 slice_sha256 已变化（快照 ${hit.attrs.slice_sha256 || '空'} ≠ 当前 ${s.sliceSha256}），上游引用章节已变更，必须刷新任务包`));
      }
      const expectedInner = (s.external
        ? `<untrusted_external_source source="${escapeAttr(s.relPath)}">\n${s.innerContent.replace(/\s+$/, '')}\n</untrusted_external_source>`
        : s.innerContent.replace(/\s+$/, '')).trim() + '\n';
      if (normalizeLfOnly(hit.inner).trim() !== normalizeLfOnly(expectedInner).trim()) {
        out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, t.bodyOffsetLine + 1, `生成区切片 ${s.docCode} §${s.section} 正文与上游源切片内容不一致（可能被手改）`));
      }
    }

    // §2 校验值列须等于该引用行组合 slice 哈希（仅在声明了真实行时检查）
    if (refTable) {
      const cRef = colIndex(refTable.headers, '引用的文档');
      const cCheck = colIndex(refTable.headers, '校验值');
      const rows = nonAllDashRows(refTable);
      rows.forEach((r) => {
        const rawRef = (r.cells[cRef] || '').trim();
        if (!rawRef || rawRef === '—') return;
        const decl = dp.decls.find((d) => d.rawDocRef === rawRef);
        if (!decl) return;
        const expected = String(dp.sliceGroupHashes.get(decl.rowIdx) || '');
        const actual = (r.cells[cCheck] || '').trim();
        if (expected && actual !== expected) {
          out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, r.line, `§2 引用 ${rawRef} 的校验值“${actual}”与当前切片组合哈希“${expected}”不一致，请运行 docpack build 刷新`));
        }
      });
    }

    if (bodyHasHandEdit && missing.length === 0 && extra.length === 0 && ctxMatchesDecl && ctxMatchesGen) {
      // 如果内容与期望生成区不同且不是因为源内容已变化（上面 slice/content 已各自精确报错），这里给出兜底手改提示
      const anySliceMismatch = out.some((f) => f.rule_id === 'TASK-SLICE-SET-MATCH' && f.file === t.relPath);
      void anySliceMismatch;
    }
    if (bodyHasHandEdit) {
      const already = out.some((f) => f.rule_id === 'TASK-SLICE-SET-MATCH' && f.file === t.relPath && f.line === t.bodyOffsetLine + 1 && f.message.includes('正文与上游'));
      if (!already && out.filter((f) => f.rule_id === 'TASK-SLICE-SET-MATCH').length === 0) {
        out.push(finding('TASK-SLICE-SET-MATCH', t.relPath, t.bodyOffsetLine + 1, '生成区包含非机器生成的改动（手改痕迹），请运行 docpack refresh 恢复机器生成内容'));
      }
    }
  }
  return out;
}

export function runUpstreamEffectiveRule(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const t of docsToCheck) {
    if (t.type !== 'TASK') continue;
    const refTable = t.tables.find((x) => x.anchor === 'task-refs');
    if (!refTable) continue;
    const cRef = colIndex(refTable.headers, '引用的文档');
    const rows = nonAllDashRows(refTable);
    for (const r of rows) {
      const rawRef = (r.cells[cRef] || '').trim();
      if (!rawRef || rawRef === '—' || isPlaceholderText(rawRef)) continue;
      const clean = cleanCellRef(rawRef).id;
      const d = (ctx.docsByCode.get(clean) || [])[0];
      if (!d) {
        out.push(finding('TASK-UPSTREAM-NOT-EFFECTIVE', t.relPath, r.line, `任务包引用的上游文档 ${clean} 在仓库中不存在`));
        continue;
      }
      if (d.status !== 'effective') {
        out.push(finding('TASK-UPSTREAM-NOT-EFFECTIVE', t.relPath, r.line, `任务包引用的上游文档 ${d.code} 当前状态为 ${(STATUS.statusToZh as Record<string, string>)[d.status || ''] || d.status}（${d.status}），未生效（effective），不得据此编码`));
      }
    }
  }
  return out;
}

export function refreshOrBuildTask(t: Doc, ctx: RepoContext, opts: { allowDraftUpstream?: boolean; filter?: SliceFilter | null; clearFilter?: boolean } = {}): { raw: string; error?: string; docpack?: TaskDocpack } {
  if (!opts.allowDraftUpstream) {
    const eff = runUpstreamEffectiveRule(ctx, [t]);
    if (eff.length > 0) {
      return { raw: t.raw, error: eff.map((e) => e.message).join('；') };
    }
  }
  let effectiveFilter: SliceFilter | null;
  let persistFilter = false;
  if (opts.clearFilter) {
    effectiveFilter = null;
    persistFilter = true;
  } else if (opts.filter !== undefined) {
    effectiveFilter = normalizeSliceFilter(opts.filter);
    persistFilter = true;
  } else {
    effectiveFilter = normalizeSliceFilter(t.frontmatter?.slice_filter);
  }
  const built = buildRefreshedTaskBody(t, ctx, { filter: effectiveFilter });
  if (built.error) return { raw: t.raw, error: built.error };
  const fm = JSON.parse(JSON.stringify(t.frontmatter || {}));
  if (persistFilter) {
    if (effectiveFilter) fm.slice_filter = effectiveFilter;
    else delete fm.slice_filter;
  }
  const wsTable = t.tables.find((x) => x.anchor === 'write-scope');
  if (wsTable && fm) {
    const scopeRows = nonAllDashRows(wsTable).map((r) => (r.cells[0] || '').trim()).filter((v) => v && v !== '—');
    if (scopeRows.length > 0) fm.write_scope = scopeRows;
  }
  const full = renderDocWithFrontmatter(t, fm, built.body);
  return { raw: full, docpack: built.docpack };
}

export function atomicWriteText(absPath: string, content: string): void {
  const dir = path.dirname(absPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}.tmp`);
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, absPath);
}
