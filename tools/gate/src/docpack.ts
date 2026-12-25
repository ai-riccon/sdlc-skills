import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { colIndex, idFullRegex, STATUS } from './contracts';
import { Doc, RepoContext, normalizeAbs, renderDocWithFrontmatter, computeContentHash } from './doc-model';
import { strictActorsEnabled } from './rules/role-access';
import { validateOrchestratedState } from './review-chain';
import { extractSectionBySelector, parseAst } from './markdown';
import { normalizeLfOnly, normalizeText, sha256Hex, canonicalHashPayload } from './normalize';
import { finding } from './finding';
import { validateExceptionRecord } from './exception-core';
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
  locCell?: string;
  linkHref?: string;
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

function cleanCellRef(raw: string): { id: string; rest: string; linkHref: string } {
  const link = raw.match(/\[([^\]]+)\]\(([^)]+)\)/);
  if (link) return { id: link[1].trim(), rest: link[2].trim(), linkHref: link[2].trim() };
  return { id: raw.trim(), rest: raw.trim(), linkHref: '' };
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
      const locCell = cLoc >= 0 ? String(row.cells[cLoc] || '').trim() : '';
      const loc = locCell || parsedRef.rest;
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
        rowIdx, rawDocRef: rawRef, docRefClean, loc, locCell, linkHref: parsedRef.linkHref,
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
          // 非外部引用与 resolveUpstreamDoc 复用同一权威解析：只接受 ctx.docs 内受治理文档，禁止从任意含 '---' 文件取切片。
          const resolved = resolveUpstreamTarget(ctx, t, d.rawDocRef, d.locCell || '');
          if (!resolved.doc) {
            parseErrors.push({ message: resolved.error || `任务包 §2 引用的上游文档无法定位：${d.rawDocRef}（定位=${resolved.loc || d.loc || '空'}）` });
            continue;
          }
          const doc = resolved.doc;
          absPath = doc.absPath;
          relPath = doc.relPath;
          docCode = doc.code || d.docRefClean;
          contentRaw = ctx.readFile(doc.absPath) || '';
          sourceStatus = (STATUS.statusToZh as Record<string, string>)[doc.status || ''] || doc.status || '未知';
          sourceType = doc.type || 'DOC';
          version = doc.version || d.declaredVersion || '—';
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
    dp.decls.forEach((d, declIdx) => {
      // 与切片生成同源：使用实际解析到的受治理文档 code（无 code 时退回声明引用），避免路径型引用与 code 型生成不一致。
      const resolvedCode = dp.slices.find((s) => s.declIdx === declIdx)?.docCode || d.docRefClean;
      d.selectors.forEach((sel) => declaredPairs.add(`${resolvedCode}@@${sel}`));
    });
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

function upstreamRefCellParts(rawRef: string): { cleanRef: string; linkHref: string } {
  const raw = String(rawRef || '').trim();
  const link = raw.match(/\[([^\]]+)\]\(([^)]+)\)/);
  if (link) return { cleanRef: link[1].trim().replace(/`/g, ''), linkHref: link[2].trim() };
  return { cleanRef: raw.replace(/`/g, '').trim(), linkHref: '' };
}

function normalizeUpstreamLoc(raw: string): string {
  let s = String(raw || '').trim().replace(/`/g, '');
  if (!s || s === '—' || s === '-' || s === '无') return '';
  s = s.replace(/^file:\/\//i, '').split('#')[0].trim();
  s = s.replace(/[（(].*$/, '').trim();
  if (/\s/.test(s)) {
    const first = s.split(/\s+/)[0];
    if (/\.md$/i.test(first)) s = first;
  }
  return s;
}

function docMatchesAbsOrRel(ctx: RepoContext, abs: string, relHint?: string): Doc | undefined {
  const normAbs = normalizeAbs(abs);
  const relLower = relHint ? relHint.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase() : '';
  const hits = ctx.docs.filter((d) => normalizeAbs(d.absPath) === normAbs
    || (relLower && d.relPath.toLowerCase() === relLower));
  if (hits.length === 0) return undefined;
  return hits.sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'))[0];
}

function isGovernedUpstreamDoc(d: Doc | undefined): d is Doc {
  return Boolean(d && d.type && !d.unrecognized);
}

function tcDocMatchesId(d: Doc | undefined, cleanRef: string): d is Doc {
  return Boolean(d && d.type === 'TC' && tcIdPresentInRaw(d.raw, cleanRef));
}

function findCodeDoc(ctx: RepoContext, cleanRef: string): Doc | undefined {
  const hits = (ctx.docsByCode.get(cleanRef) || []).filter(isGovernedUpstreamDoc);
  if (hits.length > 0) return hits[0];
  return ctx.docs.find((d) => isGovernedUpstreamDoc(d) && d.code && d.code.toLowerCase() === cleanRef.toLowerCase());
}

/** 仅按受治理文档（ctx.docs 内已识别类型）解析路径/文件名/相对任务目录路径；不读取任意文件系统文件。 */
function resolveGovernedPathDoc(ctx: RepoContext, taskDoc: Doc, rawLocation: string): Doc | undefined {
  const loc = normalizeUpstreamLoc(rawLocation);
  if (!loc) return undefined;
  const norm = loc.replace(/\\/g, '/');
  if (/^[a-z]+:/i.test(norm) && !/^[A-Za-z]:[\\/]/.test(norm)) return undefined;
  const absCands: Array<{ abs: string; rel?: string }> = [];
  if (path.isAbsolute(norm)) absCands.push({ abs: path.resolve(norm), rel: norm });
  else {
    absCands.push({ abs: path.resolve(ctx.repoRoot, norm), rel: norm.replace(/^\.\//, '') });
    absCands.push({ abs: path.resolve(path.dirname(taskDoc.absPath), norm), rel: '' });
  }
  for (const c of absCands) {
    const hit = docMatchesAbsOrRel(ctx, c.abs, c.rel);
    if (isGovernedUpstreamDoc(hit)) return hit;
  }
  if (!/[\\/]/.test(norm)) {
    const base = path.basename(norm).toLowerCase();
    const stem = base.replace(/\.md$/i, '');
    const named = ctx.docs.filter((d) => {
      if (!isGovernedUpstreamDoc(d)) return false;
      const db = path.basename(d.relPath).toLowerCase();
      return db === base || db.replace(/\.md$/i, '') === stem;
    });
    if (named.length > 0) {
      named.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
      return named[0];
    }
  }
  return undefined;
}

/**
 * TC 编号型引用统一解析（computeTaskDocpack 与 resolveUpstreamDoc 共用）：
 * - 显式定位（定位列/href）必须解析到 ctx.docs 中真实 type=TC 且 raw 严格包含该编号的文档，否则 fail-closed；
 * - 无有效定位时才按文档 code / 全库真实 TC 文档中查找包含该编号者。
 */
function resolveTcDocForRef(ctx: RepoContext, taskDoc: Doc, cleanRef: string, locRaw: string, linkHref = ''): { doc?: Doc; loc: string; error?: string } {
  const locCandidates: string[] = [];
  for (const raw of [locRaw, linkHref]) {
    const s = normalizeUpstreamLoc(raw);
    if (s && !locCandidates.includes(s)) locCandidates.push(s);
  }
  if (locCandidates.length > 0) {
    const docs: Doc[] = [];
    for (const lc of locCandidates) {
      const hit = resolveGovernedPathDoc(ctx, taskDoc, lc);
      if (!tcDocMatchesId(hit, cleanRef)) {
        return { loc: lc, error: `TC 编号引用 ${cleanRef} 的定位 ${lc} 未指向包含该编号的真实 TC 文档（type=TC）` };
      }
      docs.push(hit);
    }
    const first = docs[0];
    if (!docs.every((d) => normalizeAbs(d.absPath) === normalizeAbs(first.absPath))) {
      return { loc: locCandidates[0], error: `TC 编号引用 ${cleanRef} 的多处定位指向不同 TC 文档（${Array.from(new Set(docs.map((d) => d.relPath))).join(' / ')}），拒绝解析` };
    }
    return { doc: first, loc: locCandidates[0] };
  }
  const codeHits = (ctx.docsByCode.get(cleanRef) || []).filter((d) => tcDocMatchesId(d, cleanRef));
  if (codeHits.length > 0) return { doc: codeHits[0], loc: '' };
  const ci = ctx.docs.find((d) => d.code && d.code.toLowerCase() === cleanRef.toLowerCase() && tcDocMatchesId(d, cleanRef));
  if (ci) return { doc: ci, loc: '' };
  const tcHit = ctx.docs.find((d) => tcDocMatchesId(d, cleanRef));
  if (tcHit) return { doc: tcHit, loc: '' };
  return { loc: '', error: `无法在仓库中定位包含编号 ${cleanRef} 的真实 TC 文档（type=TC）` };
}

/**
 * 上游引用统一权威解析（computeTaskDocpack / runTaskSliceRule / runUpstreamEffectiveRule 共用）：
 * - 只接受 ctx.docs 内受治理文档；
 * - 路径型引用、code 型引用、定位列、link href 若同时给出，必须全部解析到同一受治理文档，否则 fail-closed。
 */
function resolveUpstreamTarget(ctx: RepoContext, taskDoc: Doc, rawRef: string, locRaw: string): { doc?: Doc; cleanRef: string; loc: string; error?: string } {
  const parts = upstreamRefCellParts(rawRef);
  const cleanRef = parts.cleanRef;
  const locCandidates: string[] = [];
  for (const raw of [locRaw, parts.linkHref]) {
    const s = normalizeUpstreamLoc(raw);
    if (s && !locCandidates.includes(s)) locCandidates.push(s);
  }
  const loc = locCandidates[0] || '';
  if (isTcCodeRefId(cleanRef)) {
    const tcRes = resolveTcDocForRef(ctx, taskDoc, cleanRef, locRaw, parts.linkHref);
    return { doc: tcRes.doc, cleanRef, loc: tcRes.loc || loc, error: tcRes.error };
  }
  const isPathRef = /\.md$/i.test(cleanRef) || /[\\/]/.test(cleanRef);
  const codeLike = /^[A-Z][A-Z0-9]{1,15}(?:-[A-Z0-9]+)+$/.test(cleanRef) && !isPathRef;
  const sources: Doc[] = [];
  if (cleanRef) {
    if (isPathRef) {
      const refDoc = resolveGovernedPathDoc(ctx, taskDoc, cleanRef);
      if (!refDoc) return { cleanRef, loc, error: `路径型引用 ${cleanRef} 未解析到 ctx.docs 内的受治理上游文档` };
      sources.push(refDoc);
    } else {
      const codeDoc = findCodeDoc(ctx, cleanRef);
      if (codeDoc) sources.push(codeDoc);
      else if (codeLike) return { cleanRef, loc, error: `编号型引用 ${cleanRef} 在受治理文档中不存在` };
      else {
        const refDoc = resolveGovernedPathDoc(ctx, taskDoc, cleanRef);
        if (refDoc) sources.push(refDoc);
      }
    }
  }
  for (const lc of locCandidates) {
    const locDoc = resolveGovernedPathDoc(ctx, taskDoc, lc);
    if (!locDoc) return { cleanRef, loc: lc, error: `上游引用定位 ${lc} 未解析到 ctx.docs 内的受治理文档` };
    sources.push(locDoc);
  }
  if (sources.length === 0) return { cleanRef, loc, error: `无法定位上游文档 ${rawRef}` };
  const first = sources[0];
  const conflict = sources.find((d) => normalizeAbs(d.absPath) !== normalizeAbs(first.absPath));
  if (conflict) {
    return { cleanRef, loc, error: `引用的文档与定位指向不同上游文档（${Array.from(new Set(sources.map((d) => d.relPath))).join(' / ')}），拒绝解析` };
  }
  return { doc: first, cleanRef, loc };
}

function resolveUpstreamDoc(ctx: RepoContext, taskDoc: Doc, rawRef: string, locRaw: string): { doc?: Doc; cleanRef: string; loc: string } {
  const res = resolveUpstreamTarget(ctx, taskDoc, rawRef, locRaw);
  return { doc: res.doc, cleanRef: res.cleanRef, loc: res.loc };
}

function isTcCodeRefId(ref: string): boolean {
  return /^TC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{3}$/i.test(String(ref || '').trim());
}

/** TC 用例编号必须按严格词边界出现在 TC 文档正文/表格中（避免 TC-AUTH-01-001 误匹配 ...0010）；编号匹配大小写无关。 */
function tcIdPresentInRaw(raw: string, tcId: string): boolean {
  const esc = String(tcId || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![A-Za-z0-9-])${esc}(?![A-Za-z0-9-])`, 'i').test(String(raw || ''));
}

function exceptionTargetRelForTask(ctx: RepoContext, taskDoc: Doc): string | null {
  const exId = String(taskDoc.frontmatter?.exception_id || '').trim();
  if (!exId || !idFullRegex('EXCEPTION').test(exId)) return null;
  const exAbs = path.join(ctx.repoRoot, '.sdlc', 'exceptions', `${exId}.json`);
  if (!fs.existsSync(exAbs)) return null;
  // 仅已通过完整校验（签名/状态/有效期/目标哈希/补偿任务绑定）的例外记录，且当前 TASK 必须就是该记录登记的补偿任务
  // （相对路径 === compensating_task 且 code === compensating_task_code）才可对例外 target 豁免 effective 要求；
  // 任意普通 TASK 仅写 exception_id 不得借例外 target 跳过上游生效检查。
  const vr = validateExceptionRecord(ctx.repoRoot, exAbs);
  if (!vr.ok || !vr.record) return null;
  const rec = vr.record;
  const taskRel = String(taskDoc.relPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const recTaskRel = String(rec.compensating_task || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const taskCode = String(taskDoc.code || '').trim();
  const recTaskCode = String(rec.compensating_task_code || '').trim();
  if (!taskRel || taskRel !== recTaskRel) return null;
  if (!taskCode || taskCode !== recTaskCode) return null;
  const target = String(rec.target || '').replace(/\\/g, '/').trim();
  return target || null;
}

export function runUpstreamEffectiveRule(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const t of docsToCheck) {
    if (t.type !== 'TASK') continue;
    const refTable = t.tables.find((x) => x.anchor === 'task-refs');
    if (!refTable) continue;
    const cRef = colIndex(refTable.headers, '引用的文档');
    const cLoc = colIndex(refTable.headers, '定位');
    if (cRef < 0) continue;
    const rows = nonAllDashRows(refTable);
    const compTargetRel = exceptionTargetRelForTask(ctx, t);
    for (const r of rows) {
      const rawRef = (r.cells[cRef] || '').trim();
      if (!rawRef || rawRef === '—' || isPlaceholderText(rawRef)) continue;
      const locRaw = cLoc >= 0 ? (r.cells[cLoc] || '').trim() : '';
      const resolved = resolveUpstreamDoc(ctx, t, rawRef, locRaw);
      const d = resolved.doc;
      if (!d) {
        const label = resolved.cleanRef || rawRef;
        out.push(finding('TASK-UPSTREAM-NOT-EFFECTIVE', t.relPath, r.line, `任务包引用的上游文档 ${label} 在仓库中不存在${resolved.loc ? `（定位=${resolved.loc}）` : ''}`));
        continue;
      }
      // 紧急例外补偿评审 TASK：目标文档是待评审对象（可为 draft/reviewed/effective），不作为必须已生效上游阻塞。
      if (compTargetRel && d.relPath.replace(/\\/g, '/') === compTargetRel) continue;
      const status = String(d.status || '').toLowerCase();
      if (d.type === 'TC') {
        if (!['reviewed', 'locked'].includes(status)) {
          out.push(finding('TASK-UPSTREAM-NOT-EFFECTIVE', t.relPath, r.line, `任务包引用的上游文档 ${d.code || d.relPath}（TC）当前状态为 ${(STATUS.statusToZh as Record<string, string>)[d.status || ''] || d.status}（${d.status || 'draft'}），TC 需先完成独立评审并锁定为 reviewed（兼容 locked），未锁定不得据此编码/交付`));
          continue;
        }
        // strict 项目：reviewed/locked 必须能验证有效人类签名终审卡评审链（target 当前哈希、cards 链、非作者人类签名）。
        if (strictActorsEnabled(ctx.repoRoot)) {
          const chain = validateOrchestratedState({
            repoRoot: ctx.repoRoot, targetRel: d.relPath, targetType: d.type || null, docCode: d.code || null,
            currentHash: computeContentHash(d.raw), allowedStatuses: ['awaiting_human_review'],
            requireCard: true, requireHumanCardSignature: true, docAuthor: d.author,
          });
          if (!chain.ok) {
            out.push(finding('TASK-UPSTREAM-NOT-EFFECTIVE', t.relPath, r.line, `任务包引用的上游文档 ${d.code || d.relPath}（TC）虽标记 ${status}，但缺少有效的人类签名终审卡评审链（${chain.rule_id || 'REVIEW-SELF-NOT-INDEPENDENT'}：${chain.message}）；手改 reviewed 或未执行 review-card → review-card-payload → review-card-sign 不得作为已锁定上游`));
            continue;
          }
        }
        continue;
      }
      if (d.status !== 'effective') {
        out.push(finding('TASK-UPSTREAM-NOT-EFFECTIVE', t.relPath, r.line, `任务包引用的上游文档 ${d.code || d.relPath} 当前状态为 ${(STATUS.statusToZh as Record<string, string>)[d.status || ''] || d.status}（${d.status}），未生效（effective），不得据此编码`));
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
