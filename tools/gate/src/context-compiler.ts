import path from 'node:path';
import { extractIds } from './contracts';
import type { Doc, RepoContext } from './doc-model';
import { normalizeLfOnly, normalizeText, sha256Hex } from './normalize';

/**
 * Task Context Compiler (G-C): task-scope driven semantic projection for
 * `slice_focus: focused` task packs. Pure deterministic markdown transforms:
 * no LLM, no external services, no network.
 */
export const CONTEXT_BUDGET_BYTES = 64 * 1024;

export interface ContextCoverageSets {
  ac: string[];
  fr: string[];
  rules: string[];
  endpoints: string[];
  tables: string[];
  pages: string[];
  ui_states: string[];
  sections: string[];
  anchors: string[];
}

export interface ContextSourceCoverage {
  doc: string;
  kind: string;
  required: ContextCoverageSets;
  included: ContextCoverageSets;
}

export interface ContextCoverage {
  mode: 'focused';
  scope_source: string;
  complete: boolean;
  required: ContextCoverageSets;
  included: ContextCoverageSets;
  missing: ContextCoverageSets;
  errors: string[];
  sources: ContextSourceCoverage[];
}

export interface FocusedSourceInput {
  declIdx: number;
  rowIdx: number;
  docCode: string;
  relPath: string;
  version: string;
  docSha256: string;
  sourceType: string;
  body: string;
  declaredSelectors: string[];
}

export interface FocusedSourceOutput {
  declIdx: number;
  rowIdx: number;
  docCode: string;
  relPath: string;
  version: string;
  docSha256: string;
  sourceType: string;
  innerContent: string;
  sliceSha256: string;
  bytes: number;
  sectionsIncluded: string[];
  sectionsOmitted: string[];
}

export interface FocusedManifestEntry {
  doc: string;
  path: string;
  version: string;
  declared: string[];
  included: string[];
  omitted: string[];
  docHash: string;
  sliceHash: string;
  bytes: number;
  external?: boolean;
}

export interface CompiledFocusedResult {
  sources: FocusedSourceOutput[];
  manifest: FocusedManifestEntry[];
  coverage: ContextCoverage;
  contextBytesBySource: Record<string, number>;
  scopeSource: string;
  errors: string[];
}

export interface CompileFocusedInput {
  task: Doc;
  ctx: RepoContext;
  sources: FocusedSourceInput[];
  postProcess?: (content: string) => string;
}

// ---------------------------------------------------------------- markdown utils

interface MdTableRow {
  raw: string;
  cells: string[];
}

interface MdTable {
  headers: string[];
  rows: MdTableRow[];
  start: number;
  end: number; // exclusive
}

interface MdSection {
  level: number;
  title: string;
  num: string;
  key: string;
  lines: string[];
  children: MdSection[];
}

interface ParsedDoc {
  intro: string[];
  sections: MdSection[];
  lines: string[];
}

function escRe(s: string): string {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripBackticks(s: string): string {
  return String(s ?? '').replace(/`/g, '');
}

function splitMdRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && s[i + 1] === '|') {
      cur += '\\|';
      i++;
      continue;
    }
    if (ch === '|') {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur.trim());
  return parts;
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|')) return false;
  const cells = splitMdRow(t);
  if (cells.length < 2) return false;
  return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function isTableRowCandidate(line: string): boolean {
  const t = line.trim();
  if (!t || !t.includes('|')) return false;
  if (/^#{1,6}\s/.test(t) || /^```/.test(t)) return false;
  return true;
}

function parseTableAt(lines: string[], start: number): MdTable | null {
  if (start + 1 >= lines.length) return null;
  if (!isTableRowCandidate(lines[start])) return null;
  if (!isTableSeparator(lines[start + 1])) return null;
  const headers = splitMdRow(lines[start]);
  const rows: MdTableRow[] = [];
  let i = start + 2;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) break;
    if (!isTableRowCandidate(l)) break;
    if (/^\s*#{1,6}\s+/.test(l)) break;
    rows.push({ raw: l, cells: splitMdRow(l) });
  }
  return { headers, rows, start, end: i };
}

function parseTablesInLines(lines: string[]): MdTable[] {
  const tables: MdTable[] = [];
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const tb = parseTableAt(lines, i);
    if (tb) {
      tables.push(tb);
      i = tb.end - 1;
    }
  }
  return tables;
}

function parseDocSections(body: string): ParsedDoc {
  const lines = normalizeLfOnly(body).split('\n');
  const intro: string[] = [];
  const roots: MdSection[] = [];
  const stack: MdSection[] = [];
  let current: MdSection | null = null;
  let inCode = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inCode = !inCode;
    const hm = !inCode ? line.match(/^(#{2,4})\s+(.+?)\s*#*\s*$/) : null;
    if (hm) {
      const level = hm[1].length;
      const title = hm[2].trim();
      const numM = title.match(/^(\d+(?:\.\d+)*)[\.、\s]?/);
      const num = numM ? numM[1] : '';
      const sec: MdSection = { level, title, num, key: num || title, lines: [], children: [] };
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      if (stack.length === 0) roots.push(sec);
      else stack[stack.length - 1].children.push(sec);
      stack.push(sec);
      current = sec;
      continue;
    }
    if (current) current.lines.push(line);
    else intro.push(line);
  }
  return { intro, sections: roots, lines };
}

function findTop(sections: MdSection[], nums: string[], titleRe?: RegExp): MdSection | undefined {
  for (const s of sections) {
    if (nums.includes(s.num) || (titleRe && titleRe.test(s.title))) return s;
  }
  return undefined;
}

function findChild(section: MdSection, nums: string[], titleRe?: RegExp): MdSection | undefined {
  for (const s of section.children) {
    if (nums.includes(s.num) || (titleRe && titleRe.test(s.title))) return s;
  }
  return undefined;
}

function allSectionKeys(sections: MdSection[]): string[] {
  return sections.map((s) => s.key);
}

function flattenSections(sections: MdSection[], out: MdSection[] = []): MdSection[] {
  for (const s of sections) {
    out.push(s);
    if (s.children.length) flattenSections(s.children, out);
  }
  return out;
}

function leafSectionKeys(sections: MdSection[]): string[] {
  const out: string[] = [];
  const visit = (s: MdSection) => {
    const own = s.lines.some((l) => l.trim() !== '' && !/^<!--/.test(l.trim()));
    if (own || s.children.length === 0) out.push(s.key);
    if (s.children.length > 0) for (const c of s.children) visit(c);
  };
  for (const s of sections) visit(s);
  return out;
}

function headingKeysOf(content: string): string[] {
  const parsed = parseDocSections(content);
  return flattenSections(parsed.sections).map((s) => s.key);
}

/**
 * Honor §2 需读章节 selectors as a hard ceiling for focused task projections.
 * Selector `4` keeps §4 and all descendants (4.1, 4.2 ...); selector `4.2`
 * keeps only §4.2 and its descendants. Non-numeric child headings inherit the
 * allowed state of their nearest numeric ancestor (e.g. API type blocks).
 */
function filterContentBySelectors(content: string, declaredSelectors: string[]): string {
  const sels = (declaredSelectors || [])
    .map((s) => String(s || '').trim().replace(/^§+\s*/, ''))
    .filter((s) => s && s !== '全文' && s !== '*');
  if (sels.length === 0) return content;
  const lines = normalizeLfOnly(content).split('\n');
  const out: string[] = [];
  const stack: Array<{ level: number; allowed: boolean }> = [];
  let inCode = false;
  let currentAllowed = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      if (currentAllowed) out.push(line);
      continue;
    }
    if (inCode) {
      if (currentAllowed) out.push(line);
      continue;
    }
    const hm = line.match(/^(#{2,6})\s+(.+?)\s*#*\s*$/);
    if (hm) {
      const level = hm[1].length;
      const title = hm[2].trim();
      const numM = title.match(/^(\d+(?:\.\d+)*)[\.、\s]?/);
      let allowed = false;
      if (numM) {
        const num = numM[1];
        allowed = sels.some((sel) => num === sel || num.startsWith(sel + '.'));
      } else if (stack.length > 0) {
        allowed = stack[stack.length - 1].allowed;
      }
      while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, allowed });
      currentAllowed = allowed;
      if (allowed) out.push(line);
      continue;
    }
    if (currentAllowed) out.push(line);
  }
  return out.join('\n').trim();
}

function sectionOwnHasContent(sec: MdSection): boolean {
  if (sec.lines.some((l) => l.trim() !== '')) return true;
  return sec.children.some((c) => sectionOwnHasContent(c));
}

export function sectionHeadingExists(content: string, key: string): boolean {
  const parsed = parseDocSections(content);
  return flattenSections(parsed.sections).some((s) => s.key === key);
}

export function sectionContentPresent(content: string, key: string): boolean {
  const parsed = parseDocSections(content);
  const flat = flattenSections(parsed.sections);
  const sec = flat.find((s) => s.key === key);
  if (!sec) return false;
  // Leaf section: own body must be non-empty; parent section may have non-empty descendants.
  if (sec.children.length > 0) return sectionOwnHasContent(sec);
  return sec.lines.some((l) => l.trim() !== '');
}

function proseFragmentAnchors(lines: string[]): string[] {
  const out: string[] = [];
  const cleaned = cleanLines(lines, {});
  for (const raw of cleaned) {
    if (!raw || raw.startsWith('|') || raw.startsWith('#') || raw.startsWith('```')) continue;
    const t = raw.replace(/`/g, '').trim();
    if (t.length < 10) continue;
    const first = t.slice(0, Math.min(18, t.length)).trim();
    if (first.length >= 8) out.push(first);
    if (t.length > 40) {
      const last = t.slice(-18).trim();
      if (last.length >= 8) out.push(last);
    }
  }
  return out;
}

function anchorPresent(content: string, anchor: string): boolean {
  return content.replace(/`/g, '').includes(anchor.replace(/`/g, ''));
}

function normalizeAnchorText(s: string): string {
  return stripBackticks(String(s ?? '')).replace(/\s+/g, ' ').trim();
}

function pushAnchor(out: string[], seen: Set<string>, raw: string, minLen = 6): void {
  const t = normalizeAnchorText(raw);
  if (t.length < minLen || seen.has(t)) return;
  seen.add(t);
  out.push(t);
}

function extractPageIds(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? '').matchAll(/(?<![A-Za-z]-)\b(?:P-\d{1,2}[A-Z]?|P\d{2}[A-Z]?)\b/gi)) {
    const token = m[0].toUpperCase();
    if (!out.includes(token)) out.push(token);
  }
  return out;
}

function pageKey(id: string): string {
  return String(id ?? '').toUpperCase().replace(/-/g, '');
}

function lineAllowedForAnchors(line: string, scope: TaskScope, allowedPages?: Set<string> | null): boolean {
  const noCode = stripBackticks(line);
  const acs = (noCode.match(/\bAC-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
  const frs = (noCode.match(/\bFR-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
  for (const id of acs) if (!scope.acs.has(id)) return false;
  for (const id of frs) if (!scope.frs.has(id)) return false;
  if (allowedPages) {
    for (const p of extractPageIds(noCode)) if (!allowedPages.has(pageKey(p))) return false;
  }
  return true;
}

function addCleanedAnchors(
  out: string[],
  seen: Set<string>,
  cleaned: string[],
  scope?: TaskScope,
  allowedPages?: Set<string> | null,
): void {
  let inCode = false;
  for (const line of cleaned) {
    const t = line.trim();
    if (/^```/.test(t)) { inCode = !inCode; continue; }
    if (inCode) continue;
    if (!t || /^#{1,6}\s/.test(t)) continue;
    if (/^\|(?:\s*:?-+:?\s*\|)+$/.test(t)) continue;
    if (scope && !lineAllowedForAnchors(t, scope, allowedPages)) continue;
    const compact = normalizeAnchorText(t);
    const body = compact.replace(/^(?:[-*+]\s+|\d+\.\s+)/, '').trim();
    if (body.length < 8) continue;
    pushAnchor(out, seen, body.slice(0, Math.min(18, body.length)), 8);
    if (body.length > 36) pushAnchor(out, seen, body.slice(-18), 8);
  }
}

function addLineAnchors(
  out: string[],
  seen: Set<string>,
  lines: string[],
  opts: CleanOptions = {},
  scope?: TaskScope,
  allowedPages?: Set<string> | null,
): void {
  addCleanedAnchors(out, seen, cleanLines(lines, opts), scope, allowedPages);
}

function addPresentAnchors(out: string[], seen: Set<string>, sourceText: string, candidates: string[]): void {
  const normalizedSource = stripBackticks(sourceText);
  for (const candidate of candidates) {
    const c = normalizeAnchorText(candidate);
    if (c.length >= 4 && normalizedSource.includes(c)) pushAnchor(out, seen, c, 4);
  }
}

function headingLine(sec: MdSection): string {
  return '#'.repeat(sec.level) + ' ' + sec.title;
}

function isCitationChunk(content: string): boolean {
  const c = content.trim();
  if (!c) return false;
  const hasRef = /(?:[A-Z]{2,}(?:-[A-Z0-9]+)+|§\s*\d|规范|标准|Brief|brief|澄清|pilot|G\d)/.test(c);
  if (!hasRef) return false;
  const constraintWords = /(?:必须|不得|禁止|返回|错误码|结果码|字段|字符|长度|上限|下限|默认|最小|最大|毫秒|像素|秒|KB|MB|KiB|MiB|代码|文案|URL|http|https|SQL|幂等|重试|状态|类型|可空|必填|唯一|索引|事务|表|接口|路径|端点|请求|响应|校验|参数|值|条|行|列|版本|日期|时间|格式|命令|测试|断言|角色|权限|主键|外键|并发|缓存|日志|端口|环境变量|文件|目录|模块|页面|组件|按钮|焦点|标签|颜色|字号|间距|圆角|对比度)/;
  const withoutRefs = c
    .replace(/[A-Z]{2,}(?:-[A-Z0-9]+)+/g, '')
    .replace(/§\s*\d+(?:\.\d+)*/g, '')
    .replace(/\d+(?:\.\d+)*/g, '');
  if (constraintWords.test(withoutRefs)) return false;
  const punctuationOnly = withoutRefs.replace(/[\s、,，;；:：/（）()《》「」+]/g, '');
  if (!punctuationOnly) return true;
  return /(?:依据|参见|见|规范|标准|章节|第\s*\d+\s*章|Brief|brief|澄清|pilot|G\d)/.test(c);
}

function stripCitations(line: string): string {
  let out = line;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    out = out.replace(/（([^（）]*)）/g, (m, inner) => {
      if (isCitationChunk(inner)) {
        changed = true;
        return '';
      }
      return m;
    });
    out = out.replace(/\(([^()]*)\)/g, (m, inner) => {
      if (isCitationChunk(inner)) {
        changed = true;
        return '';
      }
      return m;
    });
    if (!changed) break;
  }
  out = out.replace(/[ \t]+$/g, '');
  out = out.replace(/[，,；;]\s*$/, '');
  return out;
}

function isNoiseLine(rawLine: string): boolean {
  const t = rawLine.trim();
  if (!t) return false;
  if (/^>\s*/.test(t)) {
    if (/(?:Agent\s*生成|本文由|待机器门禁|独立\s*Critic|经机器门禁|澄清记录|本文档由)/.test(t)) return true;
    return false;
  }
  if (/^(?:依据|边界理由)[:：]/.test(t)) return true;
  if (/^[-*]\s*(?:边界理由|选定理由|依据)[:：]/.test(t)) return true;
  if (/^本节(?:给出|覆盖|记录|汇总|说明|规则)/.test(t)) return true;
  if (/^初始版本[，,]\s*change-map/.test(t)) return true;
  return false;
}

interface CleanOptions {
  dropProse?: boolean;
  keepTables?: boolean;
  tableRowPredicate?: (row: MdTableRow, headers: string[]) => boolean;
  tableTransform?: (table: MdTable, headers: string[]) => MdTable | null;
  linePredicate?: (line: string) => boolean;
  compactTables?: boolean;
  dropHeaderPatterns?: RegExp[];
  truncatePatterns?: RegExp[];
  preserveCells?: boolean;
}

function compactTableRow(cells: string[], stripCite: boolean): string {
  return '|' + cells.map((c) => (stripCite ? stripCitations(c) : c).replace(/\s+/g, ' ').trim()).join('|') + '|';
}

function transformTable(table: MdTable, headers: string[], opts: CleanOptions): string[] {
  const transformed = opts.tableTransform ? opts.tableTransform({ ...table, headers }, headers) : table;
  if (transformed === null) return [];
  const hdrs = transformed.headers;
  const dropCols = new Set<number>();
  if (opts.compactTables !== false) {
    const patterns = [/^依据(?:\s|$)/, ...(opts.dropHeaderPatterns || [])];
    hdrs.forEach((h, i) => {
      if (patterns.some((p) => p.test(h.trim()))) dropCols.add(i);
    });
  }
  let rows = transformed.rows;
  if (opts.tableRowPredicate) {
    rows = rows.filter((r) => opts.tableRowPredicate!(r, hdrs));
  }
  const idxs: number[] = [];
  hdrs.forEach((_, i) => { if (!dropCols.has(i)) idxs.push(i); });
  const out: string[] = [];
  out.push('|' + idxs.map((i) => (opts.preserveCells ? (hdrs[i] ?? '').trim() : stripCitations(hdrs[i] ?? '').trim())).join('|') + '|');
  out.push('|' + idxs.map(() => '---').join('|') + '|');
  for (const r of rows) {
    const cells = idxs.map((i) => r.cells[i] ?? '');
    out.push(compactTableRow(cells, !opts.preserveCells));
  }
  return out;
}

function cleanLines(linesInput: string[], opts: CleanOptions = {}): string[] {
  const lines = linesInput.map((l) => l.replace(/\r/g, ''));
  const out: string[] = [];
  let inCode = false;
  let inComment = false;
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) {
      inCode = !inCode;
      out.push(raw.replace(/\s+$/, ''));
      continue;
    }
    if (inCode) {
      out.push(raw.replace(/\s+$/, ''));
      continue;
    }
    // HTML comments (single or multi-line)
    let line = raw;
    if (inComment) {
      const endIdx = line.indexOf('-->');
      if (endIdx < 0) continue;
      line = line.slice(endIdx + 3);
      inComment = false;
    }
    while (true) {
      const startIdx = line.indexOf('<!--');
      if (startIdx < 0) break;
      const endIdx = line.indexOf('-->', startIdx + 4);
      if (endIdx < 0) {
        line = line.slice(0, startIdx);
        inComment = true;
        break;
      }
      line = line.slice(0, startIdx) + line.slice(endIdx + 3);
    }
    if (!line.trim()) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    const tb = opts.keepTables !== false ? parseTableAt(lines, i) : null;
    if (tb) {
      const tblLines = transformTable(tb, tb.headers, opts);
      for (const tl of tblLines) out.push(tl);
      i = tb.end - 1;
      continue;
    }
    if (opts.dropProse) continue;
    if (isNoiseLine(line)) continue;
    if (opts.linePredicate && !opts.linePredicate(line)) continue;
    let cleaned = stripCitations(line);
    if (opts.truncatePatterns) {
      for (const pat of opts.truncatePatterns) {
        const m = pat.exec(cleaned);
        if (m && m.index >= 0) cleaned = cleaned.slice(0, m.index);
      }
    }
    if (!cleaned.trim()) continue;
    cleaned = cleaned.replace(/\s+$/, '');
    if (cleaned.startsWith('|')) {
      out.push(cleaned);
      continue;
    }
    const dedupeKey = cleaned.trim();
    if (dedupeKey.length > 12 && !dedupeKey.startsWith('#') && seen.has(dedupeKey)) continue;
    if (dedupeKey.length > 12 && !dedupeKey.startsWith('#')) seen.add(dedupeKey);
    out.push(cleaned);
  }
  // collapse blank lines and trim edges
  const collapsed: string[] = [];
  for (const l of out) {
    if (l === '' && (collapsed.length === 0 || collapsed[collapsed.length - 1] === '')) continue;
    collapsed.push(l);
  }
  while (collapsed.length && collapsed[collapsed.length - 1] === '') collapsed.pop();
  while (collapsed.length && collapsed[0] === '') collapsed.shift();
  return collapsed;
}

function renderHeadingAndLines(sec: MdSection, lines: string[]): string[] {
  const out = [headingLine(sec), ...lines];
  return out;
}

function sectionTitleDisallowedPage(title: string, pageKeys?: Set<string> | null): boolean {
  if (!pageKeys) return false;
  const pids = extractPageIds(title);
  return pids.length > 0 && !pids.some((p) => pageKeys.has(pageKey(p)));
}

function sectionContent(
  sec: MdSection,
  opts: CleanOptions,
  includeChildren?: (child: MdSection) => string[],
  includeHeading = true,
  pageKeys?: Set<string> | null,
): string[] {
  if (sectionTitleDisallowedPage(sec.title, pageKeys)) return [];
  const out: string[] = [];
  if (includeHeading) out.push(headingLine(sec));
  const cleaned = cleanLines(sec.lines, opts);
  out.push(...cleaned);
  if (sec.children.length > 0) {
    if (includeChildren) {
      for (const child of sec.children) {
        const chunk = includeChildren(child);
        if (chunk.length) out.push(...chunk);
      }
    } else {
      for (const child of sec.children) {
        if (sectionTitleDisallowedPage(child.title, pageKeys)) continue;
        const cleanedChild = cleanLines(child.lines, opts);
        if (cleanedChild.length || child.children.some((gc) => !sectionTitleDisallowedPage(gc.title, pageKeys))) {
          out.push(headingLine(child));
          out.push(...cleanedChild);
          for (const gc of child.children) {
            if (sectionTitleDisallowedPage(gc.title, pageKeys)) continue;
            const ch = cleanLines(gc.lines, opts);
            if (ch.length) {
              out.push(headingLine(gc));
              out.push(...ch);
            }
          }
        }
      }
    }
  }
  return out;
}

function finalizeContent(lines: string[]): string {
  const cleaned: string[] = [];
  let inCode = false;
  for (const l of lines) {
    const t = l.replace(/\s+$/, '');
    const isFence = /^\s*```/.test(t);
    if (isFence) inCode = !inCode;
    if (!inCode && t.trim() === '') continue;
    const compact = inCode || isFence ? t : t.replace(/`/g, '');
    cleaned.push(compact);
  }
  while (cleaned.length && cleaned[cleaned.length - 1].trim() === '') cleaned.pop();
  return cleaned.join('\n').trim();
}

// ---------------------------------------------------------------- id / range / tables helpers

function expandRangeIds(text: string, kind: 'AC' | 'FR' | 'BR'): { ids: string[]; cleaned: string; errors: string[] } {
  const out: string[] = [];
  const errors: string[] = [];
  let cleaned = stripBackticks(text ?? '');
  const baseRe = new RegExp(`(${kind}-[A-Z][A-Z0-9]{1,15}-\\d{2})-(\\d{2})\\s*(?:\\.\\.|…|~|～|至|到|—|–)\\s*(?:${kind}-[A-Z][A-Z0-9]{1,15}-\\d{2}-)?(\\d{1,3})`, 'g');
  cleaned = cleaned.replace(baseRe, (m, base: string, startStr: string, endStr: string) => {
    const start = parseInt(startStr, 10);
    const end = parseInt(endStr, 10);
    const width = startStr.length;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 200) {
      errors.push(`无法解析编号区间：${m}`);
      return m;
    }
    for (let n = start; n <= end; n++) out.push(`${base}-${String(n).padStart(width, '0')}`);
    return ' ';
  });
  for (const id of extractIds(cleaned, kind)) out.push(id.toUpperCase());
  return { ids: Array.from(new Set(out)), cleaned, errors };
}

function extractKindIds(text: string, kind: 'AC' | 'FR' | 'BR'): string[] {
  const r = expandRangeIds(text, kind);
  return r.ids.map((x) => x.toUpperCase());
}

function parseCoversAc(raw: unknown): { provided: boolean; ids: string[]; errors: string[] } {
  const provided = Array.isArray(raw)
    ? raw.length > 0
    : raw !== undefined && raw !== null && String(raw).trim() !== '';
  if (!provided) return { provided: false, ids: [], errors: [] };
  const rawText = Array.isArray(raw) ? raw.map((x) => String(x ?? '')).join(', ') : String(raw);
  const expanded = expandRangeIds(rawText, 'AC');
  const errors = [...expanded.errors];
  const ids = new Set<string>(expanded.ids);
  for (const tok of expanded.cleaned.replace(/[，,、;；]/g, ' ').split(/\s+/).map((x) => x.trim()).filter(Boolean)) {
    if (/^AC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}$/i.test(tok)) {
      ids.add(tok.toUpperCase());
    } else {
      errors.push(`covers_ac 声明无法解析：${tok}`);
    }
  }
  return { provided: true, ids: Array.from(ids), errors };
}

function extractTextIds(text: string, kinds: string[]): string[] {
  return extractIds(stripBackticks(text), kinds).map((x) => x.toUpperCase());
}

function containsToken(text: string, token: string, idLike = true): boolean {
  const esc = escRe(token);
  if (idLike) {
    return new RegExp(`(?<![A-Za-z0-9_-])${esc}(?![A-Za-z0-9_-])`, 'i').test(text);
  }
  return text.includes(token);
}

// ---------------------------------------------------------------- scope

interface AcRowInfo {
  acId: string;
  rowText: string;
  frIds: string[];
}

interface FrRowInfo {
  frId: string;
  rowText: string;
}

interface RuleRowInfo {
  id: string;
  cells: string[];
  rowText: string;
}

interface TableRowPlan {
  row: MdTableRow;
  cells: string[];
}

interface EndpointModel {
  id: string;
  ifId: string;
  heading: string;
  headingLevel: number;
  title: string;
  method: string;
  path: string;
  operationId: string;
  bodyLines: string[];
  text: string;
}

interface ApiDocModel {
  docCode: string;
  endpoints: EndpointModel[];
  typeBlocks: Array<{ name: string; heading: string; level: number; lines: string[] }>;
  envelopeHeading: string | null;
  envelopeLines: string[];
  parsed: ParsedDoc;
}

interface DbDocModel {
  docCode: string;
  tables: string[];
  tableRows: Map<string, MdTableRow>;
  parsed: ParsedDoc;
}

interface UiuxDocModel {
  docCode: string;
  pages: string[];
  parsed: ParsedDoc;
}

interface TaskScope {
  ownRaw: string;
  scopeSource: string;
  errors: string[];
  acs: Set<string>;
  frs: Set<string>;
  desiredRules: Set<string>;
  primaryFeats: Set<string>;
  primaryMods: Set<string>;
  allFeats: Set<string>;
  allMods: Set<string>;
  pages: Set<string>;
  writeGlobs: string[];
  docGlobs: string[];
  snakeTokens: Set<string>;
  searchText: string;
  isUiTask: boolean;
  isUiOnly: boolean;
  taskHasRiskSection: boolean;
  referencedTypes: Set<string>;
  featDocs: Doc[];
  acRows: Map<string, AcRowInfo>;
  frRows: Map<string, FrRowInfo>;
  taskListFrs: string[];
}

function taskOwnRaw(t: Doc): string {
  const raw = normalizeLfOnly(t.raw || '');
  const b = raw.indexOf('<!-- SDLC:GENERATED:BEGIN -->');
  const e = raw.indexOf('<!-- SDLC:GENERATED:END -->');
  if (b >= 0 && e > b) return raw.slice(0, b) + raw.slice(e + '<!-- SDLC:GENERATED:END -->'.length);
  return raw;
}

function globList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  return [];
}

function parseTablesFromText(text: string): MdTable[] {
  return parseTablesInLines(normalizeLfOnly(text).split('\n'));
}

function scanFeatDocs(featDocs: Doc[]): { acRows: Map<string, AcRowInfo>; frRows: Map<string, FrRowInfo>; ruleIds: Set<string>; allAcs: Set<string> } {
  const acRows = new Map<string, AcRowInfo>();
  const frRows = new Map<string, FrRowInfo>();
  const ruleIds = new Set<string>();
  const allAcs = new Set<string>();
  for (const doc of featDocs) {
    const parsed = parseDocSections(doc.body || '');
    for (const tb of parseTablesInLines(parsed.lines)) {
      for (const r of tb.rows) {
        const rowText = r.cells.join(' | ');
        const rowAcs = extractKindIds(rowText, 'AC');
        if (rowAcs.length > 0) {
          let frIds: string[] = [];
          const frCol = tb.headers.findIndex((h) => /对应\s*FR|关联\s*FR|功能需求/.test(h));
          if (frCol >= 0) frIds = extractKindIds(r.cells[frCol] || '', 'FR');
          if (frIds.length === 0) frIds = extractKindIds(rowText, 'FR');
          for (const acId of rowAcs) {
            allAcs.add(acId);
            if (!acRows.has(acId)) acRows.set(acId, { acId, rowText, frIds });
          }
        }
        const rowFrs = extractKindIds(rowText, 'FR');
        for (const frId of rowFrs) {
          if (!frRows.has(frId)) frRows.set(frId, { frId, rowText });
        }
        const firstCell = stripBackticks(r.cells[0] || '').trim();
        if (/^(?:GBR|BR)-[A-Z0-9-]+$/.test(firstCell)) {
          ruleIds.add(firstCell.toUpperCase());
        }
      }
    }
    // FEAT §5 business rules section prose often lists rule ids (e.g. ranges/references)
    const sec5 = findTop(parsed.sections, ['5'], /业务规则/);
    if (sec5) {
      const txt = [headingLine(sec5), ...sec5.lines, ...sec5.children.flatMap((c) => [headingLine(c), ...c.lines])].join('\n');
      for (const id of extractTextIds(txt, ['GBR', 'BR'])) ruleIds.add(id);
    }
    for (const id of extractTextIds(doc.raw, ['AC'])) allAcs.add(id);
  }
  return { acRows, frRows, ruleIds, allAcs };
}

function parseTaskListAcs(t: Doc, ctx: RepoContext, taskCode: string): { acs: string[]; frs: string[] } {
  const dir = path.posix.dirname(t.relPath.replace(/\\/g, '/'));
  const target = `${dir === '.' ? '' : dir + '/'}task-list.md`.toLowerCase();
  const tl = ctx.docs.find((d) => d && (d.type === 'TASKLIST' || d.relPath.toLowerCase().endsWith('task-list.md'))
    && d.relPath.replace(/\\/g, '/').toLowerCase() === target);
  if (!tl) return { acs: [], frs: [] };
  const acs = new Set<string>();
  const frs = new Set<string>();
  for (const tb of parseTablesFromText(tl.body || '')) {
    const taskCols = tb.headers.map((h, i) => (/开发任务|任务包|^任务$/.test(h.trim()) ? i : -1)).filter((i) => i >= 0);
    const acCols = tb.headers.map((h, i) => (/验收标准|覆盖\s*AC/.test(h.trim()) ? i : -1)).filter((i) => i >= 0);
    const frCols = tb.headers.map((h, i) => (/功能需求|对应\s*FR/.test(h.trim()) ? i : -1)).filter((i) => i >= 0);
    for (const r of tb.rows) {
      const mentionsTask = taskCols.length > 0
        ? taskCols.some((ci) => containsToken(stripBackticks(r.cells[ci] || ''), taskCode))
        : r.cells.some((c) => containsToken(stripBackticks(c), taskCode));
      if (!mentionsTask) continue;
      if (acCols.length > 0) {
        for (const ci of acCols) for (const id of extractKindIds(r.cells[ci] || '', 'AC')) acs.add(id);
      } else {
        for (const c of r.cells) for (const id of extractKindIds(c, 'AC')) acs.add(id);
      }
      for (const ci of frCols) for (const id of extractKindIds(r.cells[ci] || '', 'FR')) frs.add(id);
    }
  }
  return { acs: Array.from(acs), frs: Array.from(frs) };
}

function buildScope(task: Doc, ctx: RepoContext, inputs: FocusedSourceInput[]): TaskScope {
  const ownRaw = taskOwnRaw(task);
  const primaryFeats = new Set(extractTextIds(String(task.frontmatter?.['所属特性'] ?? task.fields?.['所属特性'] ?? ''), ['FEAT']));
  const primaryMods = new Set(extractTextIds(String(task.frontmatter?.['所属模块'] ?? task.fields?.['所属模块'] ?? ''), ['MOD']));
  for (const x of extractTextIds(ownRaw, ['FEAT'])) primaryFeats.add(x);
  for (const x of extractTextIds(ownRaw, ['MOD'])) primaryMods.add(x);
  const allFeats = new Set(primaryFeats);
  const allMods = new Set(primaryMods);
  const referencedTypes = new Set(inputs.map((s) => String(s.sourceType || '').toUpperCase()).filter(Boolean));
  for (const s of inputs) {
    if (s.sourceType === 'FEAT') allFeats.add(s.docCode.toUpperCase());
    if (s.sourceType === 'MOD') allMods.add(s.docCode.toUpperCase());
  }
  let featDocs = ctx.docs.filter((d) => d && d.type === 'FEAT' && d.code && primaryFeats.has(String(d.code).toUpperCase()));
  if (featDocs.length === 0) {
    const refFeatCodes = new Set(inputs.filter((s) => s.sourceType === 'FEAT').map((s) => s.docCode.toUpperCase()));
    if (refFeatCodes.size > 0) featDocs = ctx.docs.filter((d) => d && d.type === 'FEAT' && d.code && refFeatCodes.has(String(d.code).toUpperCase()));
  }
  if (featDocs.length === 0) featDocs = ctx.docs.filter((d) => d && d.type === 'FEAT');
  for (const d of featDocs) if (d.code) allFeats.add(String(d.code).toUpperCase());

  const allFeatDocs = ctx.docs.filter((d) => d && d.type === 'FEAT');
  const scanned = scanFeatDocs(featDocs);
  const scannedAll = scanFeatDocs(allFeatDocs);
  const acRows = new Map<string, AcRowInfo>(scannedAll.acRows);
  for (const [k, v] of scanned.acRows) acRows.set(k, v);
  const frRows = new Map<string, FrRowInfo>(scannedAll.frRows);
  for (const [k, v] of scanned.frRows) frRows.set(k, v);
  const featRuleIds = scanned.ruleIds.size > 0 ? scanned.ruleIds : scannedAll.ruleIds;
  const allAcs = scanned.allAcs.size > 0 ? new Set([...scanned.allAcs, ...scannedAll.allAcs]) : new Set(scannedAll.allAcs);
  const errors: string[] = [];
  let scopeSource = 'none';
  const acs = new Set<string>();
  const frs = new Set<string>();
  const taskList = parseTaskListAcs(task, ctx, task.code || '');

  const covers = parseCoversAc(task.frontmatter?.covers_ac ?? task.fields?.covers_ac);
  const featReferenced = referencedTypes.has('FEAT');
  if (covers.provided) {
    scopeSource = 'covers_ac';
    for (const e of covers.errors) errors.push(e);
    for (const id of covers.ids) {
      acs.add(id);
      if (allAcs.size > 0 && !allAcs.has(id)) {
        errors.push(`covers_ac 声明的验收标准 ${id} 在${featDocs.length ? '上游 FEAT 文档' : '仓库 FEAT 文档'}中不存在`);
      } else if (allAcs.size === 0) {
        errors.push(`covers_ac 声明的验收标准 ${id} 无法解析到上游 FEAT 文档`);
      }
    }
    if (featReferenced) {
      for (const id of covers.ids) if (!acRows.has(id) && !errors.some((e) => e.includes(id))) {
        errors.push(`covers_ac 声明的验收标准 ${id} 未在 FEAT 验收标准表中找到对应行`);
      }
    }
  } else {
    const tlValid = taskList.acs.filter((id) => allAcs.size === 0 || allAcs.has(id));
    if (tlValid.length > 0) {
      scopeSource = 'task_list';
      for (const id of tlValid) acs.add(id);
      for (const id of taskList.frs) frs.add(id);
    } else {
      const bodyIds = extractKindIds(ownRaw, 'AC').filter((id) => allAcs.size === 0 || allAcs.has(id));
      if (bodyIds.length > 0) {
        scopeSource = 'task_body';
        for (const id of bodyIds) acs.add(id);
      } else {
        const featAcs = Array.from(acRows.keys());
        if (featAcs.length > 0) {
          scopeSource = 'feat_fallback';
          for (const id of featAcs) acs.add(id);
        } else {
          const looseAcs = Array.from(allAcs);
          if (looseAcs.length > 0) {
            scopeSource = 'feat_fallback';
            for (const id of looseAcs) acs.add(id);
          }
        }
      }
    }
  }
  // If FEAT doc referenced and scope ACs came from fallback but empty, use all FEAT ACs (quality first)
  if (acs.size === 0 && featReferenced) {
    if (acRows.size > 0) {
      for (const id of acRows.keys()) acs.add(id);
      if (scopeSource === 'none') scopeSource = 'feat_fallback';
    } else if (allAcs.size > 0) {
      for (const id of allAcs) acs.add(id);
      if (scopeSource === 'none') scopeSource = 'feat_fallback';
    }
  }
  // derive FRs from AC rows + TASK body (+ task-list FR mapping)
  for (const acId of acs) {
    const row = acRows.get(acId);
    if (row) for (const frId of row.frIds) frs.add(frId);
  }
  for (const id of extractKindIds(ownRaw, 'FR')) frs.add(id);
  // derive desired rules from TASK + covered AC/FR rows + FEAT rule map
  const desiredRules = new Set<string>();
  for (const id of [...extractTextIds(ownRaw, ['GBR', 'BR']), ...extractKindIds(ownRaw, 'BR')]) desiredRules.add(id);
  for (const ac of acs) {
    const info = acRows.get(ac);
    if (!info) continue;
    for (const id of extractTextIds(info.rowText, ['GBR', 'BR'])) desiredRules.add(id);
  }
  for (const fr of frs) {
    const info = frRows.get(fr);
    if (!info) continue;
    for (const id of extractTextIds(info.rowText, ['GBR', 'BR'])) desiredRules.add(id);
  }
  for (const id of featRuleIds) desiredRules.add(id);

  const searchParts: string[] = [ownRaw];
  for (const ac of acs) {
    const info = acRows.get(ac);
    if (info) searchParts.push(info.rowText);
  }
  for (const fr of frs) {
    const info = frRows.get(fr);
    if (info) searchParts.push(info.rowText);
  }
  const searchText = searchParts.join('\n');
  const pages = new Set<string>();
  for (const p of extractPageIds(ownRaw)) pages.add(pageKey(p));
  const writeGlobs = globList(task.frontmatter?.write_scope);
  const docGlobs = globList(task.frontmatter?.doc_scope);
  const snakeTokens = new Set<string>();
  for (const m of ownRaw.matchAll(/\b[a-z][a-z0-9_]{2,}\b/g)) snakeTokens.add(m[0]);
  for (const m of searchText.matchAll(/\b[a-z][a-z0-9_]{2,}\b/g)) snakeTokens.add(m[0]);
  const writeIsBackend = writeGlobs.some((g) => /(^|\/)(src\/server|src\/db|scripts|server|backend)\b|src\/server|src\/db/i.test(g));
  const isUiTask = writeGlobs.some((g) => /(^|\/)(public|frontend|web|ui|client|static)\b/i.test(g))
    || (referencedTypes.has('UIUX') && !writeIsBackend)
    || (writeGlobs.length === 0 && /\b(页面|前端|静态页面|HTML|CSS)\b/.test(ownRaw));
  const isUiOnly = isUiTask && !writeIsBackend;

  return {
    ownRaw, scopeSource, errors,
    acs: new Set(Array.from(acs).sort()),
    frs: new Set(Array.from(frs).sort()),
    desiredRules,
    primaryFeats, primaryMods, allFeats: new Set(allFeats), allMods: new Set(allMods),
    pages, writeGlobs, docGlobs, snakeTokens, searchText, isUiTask, isUiOnly,
    taskHasRiskSection: /风险描述\s*\|\s*概率\/影响/.test(ownRaw),
    referencedTypes,
    featDocs, acRows, frRows, taskListFrs: taskList.frs,
  };
}

// ---------------------------------------------------------------- API model / matching

function findHeadingBlocks(lines: string[]): Array<{ level: number; title: string; start: number; end: number }> {
  const marks: Array<{ level: number; title: string; start: number }> = [];
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = l.match(/^(#{2,6})\s+(.+?)\s*#*\s*$/);
    if (m) marks.push({ level: m[1].length, title: m[2].trim(), start: i });
  }
  const blocks: Array<{ level: number; title: string; start: number; end: number }> = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    let end = lines.length;
    for (let j = i + 1; j < marks.length; j++) {
      if (marks[j].level <= m.level) {
        end = marks[j].start;
        break;
      }
    }
    blocks.push({ level: m.level, title: m.title, start: m.start, end });
  }
  return blocks;
}

function cleanPathToken(raw: string): string {
  return stripBackticks(raw).trim().replace(/[，,；;。]+$/, '').replace(/（.*$/, '').trim();
}

function parseApiModel(docCode: string, body: string): ApiDocModel {
  const parsed = parseDocSections(body);
  const lines = parsed.lines;
  const overview = new Map<string, { id: string; purpose: string; title: string }>();
  const tableRows: Array<{ id: string; ifId: string; method: string; path: string; operationId: string; purpose: string }> = [];
  for (const tb of parseTablesInLines(lines)) {
    const idCol = tb.headers.findIndex((h) => /接口编号/.test(h));
    const ifCol = tb.headers.findIndex((h) => /接口项/.test(h));
    const methodCol = tb.headers.findIndex((h) => /^方法$/.test(h.trim()));
    const pathCol = tb.headers.findIndex((h) => /^路径$/.test(h.trim()));
    const opCol = tb.headers.findIndex((h) => /operationId/i.test(h));
    const purposeCol = tb.headers.findIndex((h) => /用途/.test(h));
    if (idCol < 0) continue;
    for (const r of tb.rows) {
      const id = stripBackticks(r.cells[idCol] || '').trim().toUpperCase();
      if (!/^API-[A-Z][A-Z0-9]{1,15}-\d{3}-\d{2}$/.test(id)) continue;
      const ifCell = ifCol >= 0 ? stripBackticks(r.cells[ifCol] || '') : '';
      const ifId = (ifCell.match(/\bIF-[A-Z][A-Z0-9-]*\b/) || [''])[0];
      const method = (methodCol >= 0 ? stripBackticks(r.cells[methodCol] || '') : '').trim().toUpperCase();
      const pth = methodCol >= 0 ? cleanPathToken(pathCol >= 0 ? r.cells[pathCol] || '' : '') : '';
      const op = (opCol >= 0 ? stripBackticks(r.cells[opCol] || '') : '').trim();
      const purpose = (purposeCol >= 0 ? r.cells[purposeCol] || '' : '').trim();
      tableRows.push({ id, ifId, method, path: pth, operationId: op, purpose });
    }
  }
  for (const row of tableRows) if (!overview.has(row.id)) overview.set(row.id, { id: row.id, purpose: row.purpose, title: row.purpose });

  const headingBlocks = findHeadingBlocks(lines);
  const endpoints: EndpointModel[] = [];
  const typeBlocks: Array<{ name: string; heading: string; level: number; lines: string[] }> = [];
  const usedStarts = new Set<number>();
  for (const hb of headingBlocks) {
    if (hb.level < 3 || hb.level > 4) continue;
    const title = hb.title;
    const idMatch = title.match(/\b(API-[A-Z][A-Z0-9]{1,15}-\d{3}-\d{2})\b/i);
    const methodPathMatch = title.match(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s（(]+)/i);
    const isEndpointHeading = Boolean(idMatch || methodPathMatch);
    const isTypeHeading = !isEndpointHeading && hb.level === 4 && /^[A-Z][A-Za-z0-9_]*$/.test(title);
    if (!isEndpointHeading && !isTypeHeading) continue;
    if (usedStarts.has(hb.start)) continue;
    let blockEnd = hb.end;
    if (isEndpointHeading) {
      const nestedType = headingBlocks.find((b2) => b2.start > hb.start && b2.start < blockEnd && b2.level > hb.level && /^[A-Z][A-Za-z0-9_]*$/.test(b2.title));
      if (nestedType) blockEnd = nestedType.start;
    }
    const blockLines = lines.slice(hb.start, blockEnd);
    const blockText = blockLines.join('\n');
    if (isTypeHeading) {
      typeBlocks.push({ name: title, heading: lines[hb.start], level: hb.level, lines: blockLines.slice(1) });
      continue;
    }
    let id = idMatch ? idMatch[1].toUpperCase() : '';
    if (!id) {
      // try find id in block text (method/path + endpoint id at end of heading or overview)
      const textId = blockText.match(/\b(API-[A-Z][A-Z0-9]{1,15}-\d{3}-\d{2})\b/i);
      if (textId) id = textId[1].toUpperCase();
    }
    let method = '';
    let pth = '';
    if (methodPathMatch) {
      method = methodPathMatch[1].toUpperCase();
      pth = cleanPathToken(methodPathMatch[2]);
    }
    if (!method || !pth) {
      const mp = blockText.match(/方法\s*\/\s*路径[：:]\s*`?([A-Z]+)\s+([^`\s，；。()）]+)/);
      if (mp) {
        method = mp[1].toUpperCase();
        pth = cleanPathToken(mp[2]);
      }
    }
    let operationId = '';
    const opM = blockText.match(/operationId[：:]\s*`?([A-Za-z_][A-Za-z0-9_]*)/);
    if (opM) operationId = opM[1];
    if (!id) {
      const ov = tableRows.find((r) => (method && r.method === method && r.path === pth)
        || (operationId && r.operationId === operationId));
      if (ov) id = ov.id;
    }
    if (!id) {
      // Endpoint-like block without an id: derive stable synthetic id from heading
      id = `API-UNKNOWN-000-${String(endpoints.length + 1).padStart(2, '0')}`;
    }
    const ov = overview.get(id);
    if (!method && ov) {
      const row = tableRows.find((r) => r.id === id);
      if (row) { method = row.method; pth = row.path; operationId = operationId || row.operationId; }
    }
    if (ov) {
      const row = tableRows.find((r) => r.id === id);
      if (row) {
        if (!method) method = row.method;
        if (!pth) pth = row.path;
        if (!operationId) operationId = row.operationId;
      }
    }
    let titleText = title
      .replace(/^\d+(?:\.\d+)*[\.、\s]*/, '')
      .replace(/\bAPI-[A-Z][A-Z0-9]{1,15}-\d{3}-\d{2}\b/gi, '')
      .replace(/（[^）]*）/g, '')
      .replace(/\([^)]*\)/g, '')
      .replace(/\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/\S+/i, '')
      .trim();
    if (!titleText && ov) {
      titleText = (ov.purpose || '').split(/[，,；;。]/)[0].trim();
    }
    if (!titleText) titleText = title;
    const matchedRow = tableRows.find((r) => r.id === id);
    const ifId = matchedRow?.ifId
      || (blockText.match(/\bIF-[A-Z][A-Z0-9-]*\b/) || [''])[0];
    endpoints.push({
      id, ifId, heading: lines[hb.start], headingLevel: hb.level, title: titleText,
      method, path: pth, operationId, bodyLines: blockLines.slice(1), text: blockText,
    });
    usedStarts.add(hb.start);
  }
  // envelope section: H3 containing 统一响应信封, else §2 section direct content / heading
  let envelopeHeading: string | null = null;
  let envelopeLines: string[] = [];
  const envHb = headingBlocks.find((b) => /统一响应信封|统一响应/.test(b.title) && b.level >= 3);
  if (envHb) {
    envelopeHeading = lines[envHb.start];
    envelopeLines = lines.slice(envHb.start + 1, envHb.end);
  } else {
    const sec2 = findTop(parsed.sections, ['2'], /接口详情/);
    if (sec2) {
      const h2Block = headingBlocks.find((b) => b.level === 2 && /^2(?:[\.、\s]|$)/.test(b.title) && (b.title.includes('接口详情') || b.title.startsWith('2')));
      if (h2Block) {
        let end = h2Block.end;
        for (const b of headingBlocks) {
          if (b.start > h2Block.start && b.start < end && (b.level === 3 || b.level === 4)) {
            end = b.start;
            break;
          }
        }
        envelopeHeading = lines[h2Block.start];
        envelopeLines = lines.slice(h2Block.start + 1, end);
      } else {
        envelopeHeading = headingLine(sec2);
        envelopeLines = sec2.lines;
      }
    }
  }
  return { docCode, endpoints, typeBlocks, envelopeHeading, envelopeLines, parsed };
}

function planApiEndpoints(api: ApiDocModel, scope: TaskScope): { kept: Set<string>; all: string[] } {
  const all = api.endpoints.map((e) => e.id);
  if (api.endpoints.length === 0) return { kept: new Set(), all };
  const searchNoCode = stripBackticks(scope.searchText);
  const kept = new Set<string>();
  for (const ep of api.endpoints) {
    let hit = false;
    if (containsToken(searchNoCode, ep.id)) hit = true;
    if (!hit && ep.method && ep.path) {
      const pathRe = escRe(ep.path).replace(/\\\{[^}]+\\\}/g, '(?:\\{[^}]+\\}|[A-Za-z0-9_-]+)');
      const re = new RegExp(`\\b${ep.method}\\s+${pathRe}(?![A-Za-z0-9/_{\\-])`, 'i');
      if (re.test(searchNoCode)) hit = true;
    }
    if (!hit && ep.operationId && new RegExp(`(?<![A-Za-z0-9_])${escRe(ep.operationId)}(?![A-Za-z0-9_])`).test(searchNoCode)) hit = true;
    if (!hit && ep.title && ep.title.length >= 2 && searchNoCode.includes(ep.title)) hit = true;
    if (hit) kept.add(ep.id);
  }
  if (kept.size === 0) return { kept: new Set(all), all };
  return { kept, all };
}

function makeApiLinePredicate(consumer: boolean): (line: string) => boolean {
  let seenIdemGeneral = false;
  return (line: string): boolean => {
    if (/^\s*[-*]\s*权限[:：]/.test(line)) return false;
    if (/^\s*[-*]\s*成功响应[:：]/.test(line)) return false;
    if (/^全部接口的响应体均为 JSON 对象/.test(line.trim())) return false;
    if (/^\s*[-*]\s*用途[:：]/.test(line)) return false;
    if (consumer && (/^\s*\d+\.\s/.test(line) || /^幂等与业务语义/.test(line.trim()))) return false;
    if (/^\s*[-*]\s*幂等记录总则[:：]/.test(line)) {
      if (consumer) return false;
      if (seenIdemGeneral) return false;
      seenIdemGeneral = true;
    }
    return true;
  };
}

function projectApi(api: ApiDocModel, scope: TaskScope): ProjectionOutcome {
  const plan = planApiEndpoints(api, scope);
  const allowed = plan.kept;
  const out: string[] = [];
  const consumer = scope.isUiOnly;
  const apiLinePredicate = makeApiLinePredicate(consumer);
  const anchors: string[] = [];
  const anchorSeen = new Set<string>();
  const apiAnchorSourceLines: string[] = [];
  const sec2 = findTop(api.parsed.sections, ['2'], /接口详情/);
  if (sec2) out.push(headingLine(sec2));
  if (api.envelopeHeading) {
    if (!sec2 || api.envelopeHeading.trim() !== headingLine(sec2).trim()) out.push(api.envelopeHeading);
    const envCleaned = cleanLines(api.envelopeLines, { linePredicate: apiLinePredicate });
    out.push(...envCleaned);
    apiAnchorSourceLines.push(...api.envelopeLines);
    addLineAnchors(anchors, anchorSeen, api.envelopeLines, { linePredicate: makeApiLinePredicate(consumer) }, scope);
  }
  const keptEndpoints = api.endpoints.filter((e) => allowed.has(e.id));
  const includedEndpoints = new Set<string>();
  for (const ep of keptEndpoints) {
    out.push(ep.heading);
    const bodyClean = cleanLines(ep.bodyLines, { linePredicate: apiLinePredicate });
    out.push(...bodyClean);
    includedEndpoints.add(ep.id);
    apiAnchorSourceLines.push(...ep.bodyLines);
    addLineAnchors(anchors, anchorSeen, ep.bodyLines, { linePredicate: makeApiLinePredicate(consumer) }, scope);
    for (const tb of parseTablesInLines(ep.bodyLines)) {
      const statusCol = tb.headers.findIndex((h) => /HTTP\s*状态|状态码/.test(h));
      const codeCol = tb.headers.findIndex((h) => /^code$|结果码/i.test(h.trim()));
      if (statusCol < 0 || codeCol < 0) continue;
      for (const r of tb.rows) {
        const status = stripBackticks(r.cells[statusCol] || '').trim();
        const code = stripBackticks(r.cells[codeCol] || '').trim();
        if (status && code) pushAnchor(anchors, anchorSeen, `|${status}|${code}|`, 4);
      }
    }
  }
  // referenced type blocks (recursive)
  const typeByName = new Map(api.typeBlocks.map((tb) => [tb.name, tb]));
  const queue: string[] = [];
  const keepTypes = new Set<string>();
  const addTypesFrom = (text: string) => {
    for (const name of typeByName.keys()) {
      if (keepTypes.has(name)) continue;
      if (new RegExp(`(?<![A-Za-z0-9_])${escRe(name)}(?![A-Za-z0-9_])`).test(text)) {
        keepTypes.add(name);
        queue.push(name);
      }
    }
  };
  for (const ep of keptEndpoints) addTypesFrom(ep.text);
  while (queue.length > 0) {
    const name = queue.shift()!;
    const tb = typeByName.get(name);
    if (tb) addTypesFrom(tb.lines.join('\n'));
  }
  for (const tb of api.typeBlocks) {
    if (!keepTypes.has(tb.name)) continue;
    out.push(tb.heading);
    out.push(...cleanLines(tb.lines, {}));
    apiAnchorSourceLines.push(...tb.lines);
    addLineAnchors(anchors, anchorSeen, tb.lines, {}, scope);
  }
  addPresentAnchors(anchors, anchorSeen, apiAnchorSourceLines.join('\n'), [
    'Idempotency-Key', 'Idempotent-Replay', 'X-Trace-Id',
    '请求字段', '响应字段', '错误响应', 'HTTP 状态',
  ]);
  const includedSections: string[] = [];
  if (sec2) includedSections.push(sec2.key);
  else if (api.envelopeHeading || keptEndpoints.length > 0) includedSections.push('2');
  const includedUnique = Array.from(new Set(includedSections));
  const content = finalizeContent(out);
  return {
    content,
    includedSections: includedUnique,
    omittedSections: api.parsed.sections.map((s) => s.key).filter((k) => !includedUnique.includes(k)),
    items: { ac: [], fr: [], rules: [], endpoints: Array.from(includedEndpoints), tables: [], pages: [], uiStates: [] },
    anchors,
  };
}

// ---------------------------------------------------------------- DB model / projection

function parseDbModel(docCode: string, body: string): DbDocModel {
  const parsed = parseDocSections(body);
  const tables: string[] = [];
  const tableRows = new Map<string, MdTableRow>();
  for (const tb of parseTablesInLines(parsed.lines)) {
    const idx = tb.headers.findIndex((h) => h.includes('表名'));
    if (idx < 0) continue;
    for (const r of tb.rows) {
      const name = stripBackticks(r.cells[idx] || '').trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
      if (!tables.includes(name)) tables.push(name);
      if (!tableRows.has(name)) tableRows.set(name, r);
    }
  }
  for (const m of body.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?([A-Za-z_][A-Za-z0-9_]*)[`"]?\s*\(/gi)) {
    const name = m[1];
    if (!tables.includes(name)) tables.push(name);
  }
  return { docCode, tables, tableRows, parsed };
}

function planDbTables(db: DbDocModel, scope: TaskScope): { kept: Set<string>; all: string[] } {
  const all = db.tables;
  if (all.length === 0) return { kept: new Set(), all };
  const matched = new Set<string>();
  for (const tn of all) {
    const re = new RegExp(`(?<![A-Za-z0-9_])${escRe(tn)}(?![A-Za-z0-9_])`);
    if (re.test(scope.searchText) || scope.snakeTokens.has(tn)) matched.add(tn);
    else {
      const row = db.tableRows.get(tn);
      if (row) {
        const rowText = row.cells.join(' | ');
        if (Array.from(scope.primaryMods).some((m) => rowText.toUpperCase().includes(m))) matched.add(tn);
      }
    }
  }
  if (matched.size === 0) {
    const moduleTables = new Set<string>();
    for (const tn of all) {
      const row = db.tableRows.get(tn);
      const rowText = row ? row.cells.join(' | ') : '';
      if (Array.from(scope.primaryMods).some((m) => rowText.toUpperCase().includes(m))) moduleTables.add(tn);
    }
    if (moduleTables.size > 0) return { kept: moduleTables, all };
    return { kept: new Set(all), all };
  }
  return { kept: matched, all };
}

function projectDb(db: DbDocModel, scope: TaskScope, opts: { relevantIfIds?: Set<string> } = {}): ProjectionOutcome {
  const plan = planDbTables(db, scope);
  const kept = plan.kept;
  const parsed = db.parsed;
  const out: string[] = [];
  const includedSections: string[] = [];
  const anchors: string[] = [];
  const anchorSeen = new Set<string>();
  const filterActive = kept.size > 0 && kept.size < plan.all.length;
  const keptList = Array.from(kept);
  const otherList = plan.all.filter((tn) => !kept.has(tn));

  const wordHit = (text: string, token: string): boolean =>
    new RegExp(`(?<![A-Za-z0-9_])${escRe(token)}(?![A-Za-z0-9_])`).test(text);
  const indexNamesByTable = new Map<string, string[]>();
  for (const tb of parseTablesInLines(parsed.lines)) {
    const idxCol = tb.headers.findIndex((h) => /索引名/.test(h));
    const tblCol = tb.headers.findIndex((h) => /^表$|表名/.test(h.trim()));
    if (idxCol < 0 || tblCol < 0) continue;
    for (const r of tb.rows) {
      const tn = stripBackticks(r.cells[tblCol] || '').trim();
      const idxName = stripBackticks(r.cells[idxCol] || '').trim();
      if (!tn || !idxName) continue;
      if (!indexNamesByTable.has(tn)) indexNamesByTable.set(tn, []);
      indexNamesByTable.get(tn)!.push(idxName);
    }
  }
  const keptIndexNames = new Set<string>();
  for (const tn of keptList) for (const i of indexNamesByTable.get(tn) || []) keptIndexNames.add(i);
  const allIndexNames = new Set<string>();
  for (const list of indexNamesByTable.values()) for (const i of list) allIndexNames.add(i);
  const textRelevant = (text: string): boolean => {
    if (!filterActive) return true;
    if (keptList.some((tn) => wordHit(text, tn)) || Array.from(keptIndexNames).some((i) => wordHit(text, i))) return true;
    if (otherList.some((tn) => wordHit(text, tn))) return false;
    if (Array.from(allIndexNames).some((i) => !keptIndexNames.has(i) && wordHit(text, i))) return false;
    return true;
  };
  const rowRelevant = (row: MdTableRow): boolean => textRelevant(row.cells.join(' | '));
  const rowMentionsKept = (row: MdTableRow): boolean => {
    if (!filterActive) return true;
    const text = row.cells.join(' | ');
    return keptList.some((tn) => wordHit(text, tn)) || Array.from(keptIndexNames).some((i) => wordHit(text, i));
  };
  const tableTransform = (table: MdTable, headers: string[]): MdTable | null => {
    if (/执行计划|查询\/更新|预期索引/.test(headers.join('|'))) return null;
    if (!filterActive) return table;
    const rows = table.rows.filter(rowRelevant);
    if (rows.length === 0) return null;
    return { ...table, rows };
  };
  const tableTransformKeptOnly = (table: MdTable, headers: string[]): MdTable | null => {
    if (/执行计划|查询\/更新|预期索引/.test(headers.join('|'))) return null;
    if (!filterActive) return table;
    const rows = table.rows.filter(rowMentionsKept);
    if (rows.length === 0) return null;
    return { ...table, rows };
  };
  const prepLines = (linesInput: string[]): string[] => {
    if (!filterActive) return linesInput;
    const res: string[] = [];
    let inCode = false;
    for (const line of linesInput) {
      if (/^\s*```/.test(line)) { inCode = !inCode; res.push(line); continue; }
      if (inCode || line.trim().startsWith('|') || /^#{1,6}\s/.test(line) || line.trim().length < 400) { res.push(line); continue; }
      const sentences = line.match(/[^。]+。?/g);
      if (!sentences || sentences.length < 2) { res.push(line); continue; }
      const kept = sentences.filter((seg) => textRelevant(seg));
      res.push(kept.length > 0 ? kept.join('') : line);
    }
    return res;
  };
  const childLinesFor = (child: MdSection, baseOpts: CleanOptions): string[] => {
    const lines = cleanLines(prepLines(child.lines), baseOpts);
    const chunks: string[] = [];
    if (lines.length > 0) chunks.push(...lines);
    for (const gc of child.children) {
      const gcLines = cleanLines(prepLines(gc.lines), baseOpts);
      if (gcLines.length > 0) chunks.push(headingLine(gc), ...gcLines);
    }
    return chunks;
  };

  // §2 表清单：仅保留任务相关表及其 DDL 子节
  const sec2 = findTop(parsed.sections, ['2'], /表清单/);
  if (sec2) {
    const tblLines = cleanLines(sec2.lines, { tableTransform });
    if (tblLines.length > 0 || sec2.children.length > 0) {
      includedSections.push(sec2.key);
      out.push(headingLine(sec2));
      out.push(...tblLines);
      addCleanedAnchors(anchors, anchorSeen, tblLines, scope);
    }
    for (const child of sec2.children) {
      const nameFromHeading = child.title.match(/(?:^|\s)([a-z][a-z0-9_]*)\s+表结构/);
      const tableNamesInChild = keptList.filter((tn) => wordHit(child.title, tn));
      const isKeptChild = tableNamesInChild.length > 0
        || (nameFromHeading && kept.has(nameFromHeading[1]))
        || keptList.some((tn) => new RegExp(`CREATE\\s+TABLE[^\\n]*${escRe(tn)}`, 'i').test(child.lines.join('\n')));
      if (!isKeptChild) continue;
      if (!out.includes(headingLine(sec2))) {
        includedSections.push(sec2.key);
        out.push(headingLine(sec2));
      }
      out.push(headingLine(child));
      const childLines = cleanLines(child.lines, {});
      out.push(...childLines);
      addCleanedAnchors(anchors, anchorSeen, childLines, scope);
      for (const gc of child.children) {
        const gcKept = keptList.some((tn) => wordHit(gc.title + '\n' + gc.lines.join('\n'), tn));
        if (!gcKept) continue;
        out.push(headingLine(gc));
        const gcLines = cleanLines(gc.lines, {});
        out.push(...gcLines);
        addCleanedAnchors(anchors, anchorSeen, gcLines, scope);
      }
    }
  }

  // §3 字段定义：按表过滤字段表，保留相关子节
  const sec3 = findTop(parsed.sections, ['3'], /字段定义/);
  if (sec3) {
    const sec2Text = sec2 ? [sec2, ...flattenSections(sec2.children)].flatMap((s) => s.lines).join('\n') : '';
    const sec2HasDdlForAll = keptList.length > 0 && keptList.every((tn) => new RegExp(`CREATE\\s+TABLE(?:\\s+IF\\s+NOT\\s+EXISTS)?\\s+[\`"]?${escRe(tn)}[\`"]?`, 'i').test(sec2Text));
    const sec3HasFieldTable = parseTablesInLines(sec3.lines).some((tb) => tb.headers.some((h) => /字段$|字段名/.test(h.trim())));
    const tblOpts: CleanOptions = {
      dropProse: sec3HasFieldTable,
      dropHeaderPatterns: [/^MySQL\s*映射$/],
      tableTransform,
      linePredicate: textRelevant,
    };
    const sec3Lines = cleanLines(sec3.lines, tblOpts);
    const childChunk: string[] = [];
    for (const child of sec3.children) {
      // §3.1 全量字段字典与 §2 DDL 重复；§2 已含全部相关表 DDL 时省略以压缩上下文。
      if (sec2HasDdlForAll && (child.num === '3.1' || /全部表字段|字段定义/.test(child.title))) continue;
      const cl = cleanLines(child.lines, tblOpts);
      if (cl.length === 0) continue;
      const relevantChild = !filterActive
        || keptList.some((tn) => wordHit(child.title, tn))
        || keptList.some((tn) => wordHit(cl.join('\n'), tn));
      if (!relevantChild) continue;
      childChunk.push(headingLine(child), ...cl);
    }
    if (sec3Lines.length > 0 || childChunk.length > 0) {
      includedSections.push(sec3.key);
      out.push(headingLine(sec3), ...sec3Lines, ...childChunk);
    }
  }

  // §4 索引设计：索引清单/核心查询/索引说明均按任务相关表与索引过滤
  const sec4 = findTop(parsed.sections, ['4'], /索引设计/);
  if (sec4) {
    for (const [tn, list] of indexNamesByTable.entries()) {
      if (!kept.has(tn)) continue;
      for (const idxName of list) pushAnchor(anchors, anchorSeen, idxName, 4);
    }
    let sec4LinePred = (line: string): boolean => {
      const t = line.trim();
      if (/^执行计划分析/.test(t)) return false;
      if (/^[-*]/.test(t) && !/(更新与删除|不执行物理|WHERE)/.test(t)) return false;
      return textRelevant(line);
    };
    const relevantIfIds = opts.relevantIfIds || new Set<string>();
    const queryTableTransform = (table: MdTable, headers: string[]): MdTable | null => {
      const base = tableTransform(table, headers);
      if (!base || relevantIfIds.size === 0) return base;
      if (!headers.some((h) => /接口项|场景与接口/.test(h))) return base;
      const rows = base.rows.filter((r) => {
        const raw = r.cells.join(' | ');
        const ifs = (raw.match(/\bIF-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
        if (ifs.length > 0) return ifs.some((id) => relevantIfIds.has(id));
        return rowRelevant(r);
      });
      return rows.length > 0 ? { ...base, rows } : null;
    };
    const sec4Direct = cleanLines(prepLines(sec4.lines), { tableTransform, linePredicate: sec4LinePred });
    const childChunks: string[][] = [];
    const collect4 = (sec: MdSection) => {
      if (/执行计划/.test(sec.title)) return;
      const isQuerySection = sec.num === '4.2' || /核心查询/.test(sec.title);
      const lines = childLinesFor(sec, {
        tableTransform: isQuerySection ? queryTableTransform : tableTransform,
        linePredicate: sec4LinePred,
      });
      if (lines.length > 0) childChunks.push([headingLine(sec), ...lines]);
    };
    for (const child of sec4.children) collect4(child);
    if (sec4Direct.length > 0 || childChunks.length > 0) {
      includedSections.push(sec4.key);
      out.push(headingLine(sec4), ...sec4Direct);
      addCleanedAnchors(anchors, anchorSeen, sec4Direct, scope);
      for (const ch of childChunks) {
        out.push(...ch);
        addCleanedAnchors(anchors, anchorSeen, ch.slice(1), scope);
      }
    }
  }

  // §5 参照关系：仅保留涉及任务相关表的行
  const sec5 = findTop(parsed.sections, ['5'], /参照关系/);
  if (sec5) {
    const opts5: CleanOptions = { tableTransform, linePredicate: textRelevant };
    const lines = cleanLines(prepLines(sec5.lines), opts5);
    const childChunk: string[] = [];
    for (const child of sec5.children) {
      const cLines = childLinesFor(child, opts5);
      if (cLines.length > 0) childChunk.push(headingLine(child), ...cLines);
    }
    if (lines.length > 0 || childChunk.length > 0) {
      includedSections.push(sec5.key);
      out.push(headingLine(sec5), ...lines, ...childChunk);
      addCleanedAnchors(anchors, anchorSeen, lines, scope);
      for (const child of sec5.children) addCleanedAnchors(anchors, anchorSeen, cleanLines(child.lines, opts5), scope);
    }
  }

  // §8 变更与回滚：保留与任务相关或通用无表引用的步骤，剔除只涉及其他表的步骤
  const sec8 = findTop(parsed.sections, ['8'], /变更与回滚/);
  if (sec8) {
    const opts8: CleanOptions = { tableTransform, linePredicate: textRelevant };
    const direct8 = cleanLines(prepLines(sec8.lines), opts8);
    const childChunk: string[] = [];
    const childAnchors: string[][] = [];
    for (const child of sec8.children) {
      const optsChild: CleanOptions = /回滚验证|验证点/.test(child.title)
        ? { tableTransform: tableTransformKeptOnly, linePredicate: textRelevant }
        : opts8;
      const childLines = childLinesFor(child, optsChild);
      if (childLines.length > 0) {
        childChunk.push(headingLine(child), ...childLines);
        childAnchors.push(childLines);
      }
    }
    if (direct8.length > 0 || childChunk.length > 0) {
      includedSections.push(sec8.key);
      out.push(headingLine(sec8), ...direct8, ...childChunk);
      addCleanedAnchors(anchors, anchorSeen, direct8, scope);
      for (const ca of childAnchors) addCleanedAnchors(anchors, anchorSeen, ca, scope);
    }
  }

  addPresentAnchors(anchors, anchorSeen, out.join('\n'), [
    'CREATE TABLE', 'IF NOT EXISTS', 'CREATE INDEX', 'sqlite_master', '回滚', '备份', '恢复',
  ]);

  const sectionKeys = parsed.sections.map((s) => s.key);
  const omitted = sectionKeys.filter((k) => !includedSections.includes(k));
  return {
    content: finalizeContent(out),
    includedSections,
    omittedSections: omitted,
    items: { ac: [], fr: [], rules: [], endpoints: [], tables: Array.from(kept), pages: [], uiStates: [] },
    anchors,
  };
}

// ---------------------------------------------------------------- UIUX model / projection

function parseUiuxModel(docCode: string, body: string): UiuxDocModel {
  const parsed = parseDocSections(body);
  const pages = new Set<string>();
  for (const p of extractPageIds(normalizeLfOnly(body))) pages.add(p);
  return { docCode, pages: Array.from(pages).sort(), parsed };
}

function resolveUiuxPages(model: UiuxDocModel, scope: TaskScope): { required: string[]; allowedKeys: Set<string> | null } {
  const all = model.pages;
  if (all.length <= 1) return { required: all, allowedKeys: null };
  const byKey = new Map<string, string>();
  for (const p of all) byKey.set(pageKey(p), p);
  const directKeys = Array.from(byKey.keys()).filter((k) => scope.pages.has(k));
  if (directKeys.length > 0) {
    return {
      required: directKeys.map((k) => byKey.get(k)!),
      allowedKeys: new Set(directKeys),
    };
  }
  const refs = new Set<string>([
    ...scope.acs, ...scope.frs, ...scope.allFeats, ...scope.allMods,
  ]);
  const allowedKeys = new Set<string>();
  for (const line of normalizeLfOnly(model.parsed.lines.join('\n')).split('\n')) {
    const pids = extractPageIds(line);
    if (pids.length === 0) continue;
    const ids = (line.match(/\b(?:FEAT|FR|AC|MOD)-[A-Za-z0-9-]+\b/g) || []).map((x) => x.toUpperCase());
    if (ids.some((id) => refs.has(id))) for (const p of pids) allowedKeys.add(pageKey(p));
  }
  if (allowedKeys.size === 0) return { required: all, allowedKeys: null };
  return { required: all.filter((p) => allowedKeys.has(pageKey(p))), allowedKeys };
}

function projectUiux(model: UiuxDocModel, scope: TaskScope): ProjectionOutcome {
  const parsed = model.parsed;
  const pagePlan = resolveUiuxPages(model, scope);
  const allowedKeys = pagePlan.allowedKeys;
  const allowedTokens = new Set<string>([...scope.acs, ...scope.frs, ...scope.allFeats, ...scope.allMods, ...scope.pages]);
  if (allowedKeys) for (const k of allowedKeys) allowedTokens.add(k);
  const copyPrefixPage = new Map<string, string>();
  for (const tb of parseTablesInLines(parsed.lines)) {
    for (const r of tb.rows) {
      const first = stripBackticks(r.cells[0] || '').trim();
      const km = first.match(/^C-([A-Z]+)-\d+$/);
      if (!km) continue;
      const pids = extractPageIds(r.cells.join(' | '));
      if (pids.length === 1 && !copyPrefixPage.has(km[1])) copyPrefixPage.set(km[1], pageKey(pids[0]));
    }
  }
  const rowCopyPrefix = (row: MdTableRow): string => {
    for (const cell of row.cells) {
      const m = stripBackticks(cell || '').trim().match(/^C-([A-Z]+)-\d+$/);
      if (m) return m[1];
    }
    return '';
  };
  const rowPredicate = (row: MdTableRow): boolean => {
    if (!allowedKeys) return true;
    const firstPids = extractPageIds(stripBackticks(row.cells[0] || '')).map((x) => pageKey(x));
    if (firstPids.length > 0) return firstPids.some((p) => allowedKeys.has(p));
    const raw = row.cells.join(' | ');
    const rawNoCode = stripBackticks(raw);
    const pids = extractPageIds(rawNoCode).map((x) => pageKey(x));
    const ids = (rawNoCode.match(/\b(?:FEAT|FR|AC|MOD)-[A-Za-z0-9-]+\b/g) || []).map((x) => x.toUpperCase());
    const prefix = rowCopyPrefix(row);
    if (prefix && copyPrefixPage.has(prefix)) return allowedKeys.has(copyPrefixPage.get(prefix)!);
    if (pids.length > 0 && pids.some((p) => allowedKeys.has(p))) return true;
    if (pids.length === 0 && ids.length === 0) return true;
    if (ids.some((id) => allowedTokens.has(id))) return true;
    return false;
  };
  const linePredicate = (line: string): boolean => {
    if (!allowedKeys) return true;
    const rawNoCode = stripBackticks(line);
    const pids = extractPageIds(rawNoCode).map((x) => pageKey(x));
    const ids = (rawNoCode.match(/\b(?:FEAT|FR|AC|MOD)-[A-Za-z0-9-]+\b/g) || []).map((x) => x.toUpperCase());
    if (pids.length === 0 && ids.length === 0) return true;
    if (pids.some((p) => allowedKeys.has(p))) return true;
    if (ids.some((id) => allowedTokens.has(id))) return true;
    return false;
  };
  const opts: CleanOptions = {
    tableRowPredicate: rowPredicate,
    linePredicate: (line) => linePredicate(line),
  };
  const out: string[] = [];
  const includedSections: string[] = [];
  const includedUiStates: string[] = [];
  const anchors: string[] = [];
  const anchorSeen = new Set<string>();
  const requiredSourceLines: string[] = [];

  const sec1 = findTop(parsed.sections, ['1'], /信息架构/);
  if (sec1) {
    const keptChildren = sec1.children.filter((c) => c.num === '1.2' || /区域顺序|字段展示|字段映射/.test(c.title));
    if (keptChildren.length > 0) {
      const chunk: string[] = [headingLine(sec1)];
      for (const c of keptChildren) {
        const childOpts: CleanOptions = c.num === '1.2' || /区域/.test(c.title)
          ? { ...opts, dropHeaderPatterns: [/^对应需求$/] }
          : opts;
        chunk.push(...sectionContent(c, childOpts, undefined, true, allowedKeys));
        requiredSourceLines.push(...c.lines);
      }
      out.push(...chunk);
      includedSections.push(sec1.key);
    }
  }
  const sec2 = findTop(parsed.sections, ['2'], /交互稿/);
  if (sec2) {
    const chunk: string[] = [headingLine(sec2)];
    const direct = cleanLines(sec2.lines, opts);
    chunk.push(...direct);
    requiredSourceLines.push(...sec2.lines);
    const children = sec2.children.filter((c) => ['2.1', '2.2', '2.3', '2.4'].includes(c.num) || /主流程|表单校验|确认层|响应式/.test(c.title));
    for (const c of children) {
      chunk.push(...sectionContent(c, opts, undefined, true, allowedKeys));
      requiredSourceLines.push(...c.lines);
    }
    if (chunk.length > 1) {
      out.push(...chunk);
      includedSections.push(sec2.key);
    }
  }
  const sec3 = findTop(parsed.sections, ['3'], /视觉稿/);
  if (sec3) {
    const sec3Lines = cleanLines(sec3.lines, opts);
    const childChunk: string[] = [];
    for (const c of sec3.children) {
      if (sectionTitleDisallowedPage(c.title, allowedKeys)) continue;
      const cl = sectionContent(c, opts, undefined, false, allowedKeys);
      if (cl.length > 0) childChunk.push(headingLine(c), ...cl);
    }
    if (sec3Lines.length > 0 || childChunk.length > 0) {
      out.push(headingLine(sec3), ...sec3Lines, ...childChunk);
      requiredSourceLines.push(...sec3.lines);
      for (const c of sec3.children) {
        requiredSourceLines.push(...c.lines);
        for (const gc of c.children) requiredSourceLines.push(...gc.lines);
      }
      includedSections.push(sec3.key);
    }
  }
  const stateOpts: CleanOptions = {
    ...opts,
    preserveCells: true,
  };
  const sec4 = findTop(parsed.sections, ['4'], /标注稿/);
  if (sec4) {
    const stateChild = findChild(sec4, ['4.2'], /十状态/);
    const ruleChild = findChild(sec4, ['4.1'], /标注规则|组件标注/);
    const hasStateTable = parseTablesInLines(sec4.lines).some((tb) => tb.headers.some((h) => /初始加载|加载中|空数据/.test(h)));
    const stateSource = stateChild ? `${stateChild.title}\n${stateChild.lines.join('\n')}` : sec4.lines.join('\n');
    const stateTitle = stateChild ? stateChild.title : sec4.title;
    const knownStates = ['初始加载', '加载中', '空数据', '部分数据', '加载失败', '无权限', '只读', '禁用', '长文本', '超长列表'];
    if (/十状态/.test(stateTitle) || /十状态/.test(stateSource)) includedUiStates.push('十状态标注表');
    for (const st of knownStates) if (stateSource.includes(st)) includedUiStates.push(st);
    const sec4Chunk: string[] = [headingLine(sec4)];
    let hasContent = false;
    if (ruleChild && !sectionTitleDisallowedPage(ruleChild.title, allowedKeys)) {
      sec4Chunk.push(...sectionContent(ruleChild, opts, undefined, true, allowedKeys));
      requiredSourceLines.push(...ruleChild.lines);
      hasContent = true;
    }
    const stateTableSource = stateChild ? parseTablesInLines(stateChild.lines) : parseTablesInLines(sec4.lines);
    const stateTable = stateTableSource.find((tb) => tb.headers.some((h) => /初始加载|加载中|空数据/.test(h)));
    if (stateTable) {
      for (const h of stateTable.headers) {
        const hv = normalizeAnchorText(h);
        if (hv) pushAnchor(anchors, anchorSeen, hv, 2);
      }
      for (const r of stateTable.rows) {
        if (!rowPredicate(r)) continue;
        for (const cell of r.cells) {
          const nc = normalizeAnchorText(cell);
          if (nc) pushAnchor(anchors, anchorSeen, nc, 2);
        }
      }
    }
    if (stateChild && !sectionTitleDisallowedPage(stateChild.title, allowedKeys)) {
      sec4Chunk.push(...sectionContent(stateChild, stateOpts, undefined, true, allowedKeys));
      requiredSourceLines.push(...stateChild.lines);
      hasContent = true;
    } else if (hasStateTable) {
      sec4Chunk.push(...cleanLines(sec4.lines, stateOpts));
      requiredSourceLines.push(...sec4.lines);
      hasContent = true;
    }
    if (hasContent) {
      out.push(...sec4Chunk);
      includedSections.push(sec4.key);
    }
  }
  const sec5 = findTop(parsed.sections, ['5'], /界面文案/);
  if (sec5) {
    const copyOpts: CleanOptions = { ...opts, dropHeaderPatterns: [/^使用场景$/, /^位置$/] };
    /* COPY 文案内容保持完整，仅裁剪说明性列（位置/使用场景/依据）。 */
    const sec5Lines = cleanLines(sec5.lines, copyOpts);
    const childChunk: string[] = [];
    for (const c of sec5.children) {
      if (sectionTitleDisallowedPage(c.title, allowedKeys)) continue;
      const cl = cleanLines(c.lines, copyOpts);
      if (cl.length > 0) childChunk.push(headingLine(c), ...cl);
    }
    if (sec5Lines.length > 0 || childChunk.length > 0) {
      out.push(headingLine(sec5), ...sec5Lines, ...childChunk);
      requiredSourceLines.push(...sec5.lines);
      for (const c of sec5.children) requiredSourceLines.push(...c.lines);
      includedSections.push(sec5.key);
    }
  }
  const sec6 = findTop(parsed.sections, ['6'], /设计令牌/);
  if (sec6) {
    const sec6Opts: CleanOptions = {
      ...opts,
      dropHeaderPatterns: [/^变更类型$/, /^类别$/],
      linePredicate: (line) => (opts.linePredicate ? opts.linePredicate(line) : true),
    };
    let firstTableIdx = -1;
    for (let i = 0; i < sec6.lines.length; i++) {
      if (parseTableAt(sec6.lines, i)) { firstTableIdx = i; break; }
    }
    let sec6Lines: string[];
    if (firstTableIdx >= 0) {
      const intro = cleanLines(sec6.lines.slice(0, firstTableIdx), { dropProse: true, ...sec6Opts });
      sec6Lines = [...intro, ...cleanLines(sec6.lines.slice(firstTableIdx), sec6Opts)];
    } else {
      sec6Lines = cleanLines(sec6.lines, {
        ...sec6Opts,
        linePredicate: (line) => {
          if (/^本项目原有代码中无既有样式表/.test(line.trim())) return false;
          return sec6Opts.linePredicate ? sec6Opts.linePredicate(line) : true;
        },
      });
    }
    const childChunk: string[] = [];
    for (const c of sec6.children) {
      if (sectionTitleDisallowedPage(c.title, allowedKeys)) continue;
      const cl = cleanLines(c.lines, { ...opts, dropHeaderPatterns: [/^变更类型$/, /^类别$/] });
      if (cl.length > 0) childChunk.push(headingLine(c), ...cl);
    }
    if (sec6Lines.length > 0 || childChunk.length > 0) {
      out.push(headingLine(sec6), ...sec6Lines, ...childChunk);
      includedSections.push(sec6.key);
    }
  }
  const sec7 = findTop(parsed.sections, ['7'], /可访问性/);
  if (sec7) {
    const sec7Lines = cleanLines(sec7.lines, opts);
    const childChunk: string[] = [];
    for (const c of sec7.children) {
      if (sectionTitleDisallowedPage(c.title, allowedKeys)) continue;
      const cl = cleanLines(c.lines, opts);
      if (cl.length > 0) childChunk.push(headingLine(c), ...cl);
    }
    if (sec7Lines.length > 0 || childChunk.length > 0) {
      out.push(headingLine(sec7), ...sec7Lines, ...childChunk);
      requiredSourceLines.push(...sec7.lines);
      for (const c of sec7.children) requiredSourceLines.push(...c.lines);
      includedSections.push(sec7.key);
    }
  }
  const sec8 = findTop(parsed.sections, ['8'], /切图与资源/);
  if (sec8) {
    const tbls = parseTablesInLines(sec8.lines);
    const hasRealResource = tbls.some((tb) => {
      const addCol = tb.headers.findIndex((h) => /是否新增/.test(h));
      return tb.rows.some((r) => addCol >= 0 && /^是$/.test(stripBackticks(r.cells[addCol] || '').trim()));
    });
    if (hasRealResource) {
      out.push(headingLine(sec8));
      out.push(...cleanLines(sec8.lines, opts));
      includedSections.push(sec8.key);
    }
  }
  addCleanedAnchors(anchors, anchorSeen, out, scope, allowedKeys);
  addPresentAnchors(anchors, anchorSeen, out.join('\n'), [
    '当前筛选：标签=', '共 0 条', '当前未按标签筛选', '保留最近一次成功摘要',
    '首次加载失败', 'beforeunload', '重试', '筛选条件摘要',
    '链接校验顺序', '失败提示一律不包含堆栈', '同一操作多次错误合并为一次提示',
    '成功轻提示显示 4 秒后自动消失',
    '两次请求携带相同 Idempotency-Key', '修改任一字段后再次提交携带不同 Idempotency-Key',
    '删除失败后点击“重试”复用同一 Idempotency-Key',
    '编号缺失时不渲染该行删除按钮', '可访问名称包含当前书签标题', '删除书签：{标题}',
  ]);
  const sectionKeys = parsed.sections.map((s) => s.key);
  const omitted = sectionKeys.filter((k) => !includedSections.includes(k));
  const content = finalizeContent(out);
  return {
    content,
    includedSections,
    omittedSections: omitted,
    items: {
      ac: [], fr: [], rules: [], endpoints: [], tables: [],
      pages: pagePlan.required,
      uiStates: includedSections.includes('4') ? Array.from(new Set(includedUiStates)) : [],
    },
    anchors,
  };
}

// ---------------------------------------------------------------- PRD/MOD/FEAT/ADR/TD projections

interface ProjectionOutcome {
  content: string;
  includedSections: string[];
  omittedSections: string[];
  items: { ac: string[]; fr: string[]; rules: string[]; endpoints: string[]; tables: string[]; pages: string[]; uiStates: string[] };
  anchors?: string[];
}

function ruleRowId(row: MdTableRow, headers: string[]): string {
  const idCol = headers.findIndex((h) => /^编号$/.test(h.trim()));
  const cells = idCol >= 0 ? [row.cells[idCol] || '', ...row.cells] : row.cells;
  for (const c of cells) {
    const t = stripBackticks(c).trim().toUpperCase();
    if (/^(?:GBR-\d{2,3}|BR-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2})$/.test(t)) return t;
  }
  return '';
}

function collectRuleRows(parsed: ParsedDoc): RuleRowInfo[] {
  const rows: RuleRowInfo[] = [];
  for (const tb of parseTablesInLines(parsed.lines)) {
    for (const r of tb.rows) {
      const id = ruleRowId(r, tb.headers);
      if (id) rows.push({ id, cells: r.cells, rowText: r.cells.join(' | ') });
    }
  }
  return rows;
}

function selectRuleIdsForDoc(rows: RuleRowInfo[], desired: Set<string>, kinds: string[], primaryMods: Set<string>, moduleColumn = true): Set<string> {
  if (rows.length === 0) return new Set();
  const desiredMatch = rows.filter((r) => desired.has(r.id));
  if (desiredMatch.length > 0) return new Set(desiredMatch.map((r) => r.id));
  if (moduleColumn && primaryMods.size > 0) {
    const modMatch = rows.filter((r) => Array.from(primaryMods).some((m) => r.rowText.toUpperCase().includes(m)));
    if (modMatch.length > 0) return new Set(modMatch.map((r) => r.id));
  }
  void kinds;
  return new Set(rows.map((r) => r.id));
}

function projectPrd(doc: ParsedDoc, scope: TaskScope): ProjectionOutcome & { rules: Set<string> } {
  const sec5 = findTop(doc.sections, ['5'], /全局业务规则/);
  if (!sec5) {
    return { content: '', includedSections: [], omittedSections: allSectionKeys(doc.sections), items: { ac: [], fr: [], rules: [], endpoints: [], tables: [], pages: [], uiStates: [] }, rules: new Set() };
  }
  const allRows = collectRuleRows({ ...doc, sections: [sec5], lines: sec5.lines });
  const moduleColumn = /适用模块/.test(parseTablesInLines(sec5.lines).map((t) => t.headers.join('|')).join('|'));
  const selected = selectRuleIdsForDoc(allRows, scope.desiredRules, ['GBR'], scope.primaryMods, moduleColumn);
  const out: string[] = [headingLine(sec5)];
  const tables = parseTablesInLines(sec5.lines);
  if (tables.length > 0) {
    const cleaned = cleanLines(sec5.lines, {
      dropProse: true,
      dropHeaderPatterns: [/^正例$/, /^反例$/],
      tableTransform: (table, headers) => {
        const hasRuleId = table.rows.some((r) => ruleRowId(r, headers));
        if (!hasRuleId) return table;
        return { ...table, rows: table.rows.filter((r) => selected.has(ruleRowId(r, headers))) };
      },
    });
    out.push(...cleaned);
  } else {
    out.push(...cleanLines(sec5.lines, {}));
  }
  const included = ['5'];
  const omitted = allSectionKeys(doc.sections).filter((k) => k !== '5');
  return {
    content: finalizeContent(out),
    includedSections: included,
    omittedSections: omitted,
    items: { ac: [], fr: [], rules: Array.from(selected), endpoints: [], tables: [], pages: [], uiStates: [] },
    rules: selected,
  };
}

function projectMod(doc: ParsedDoc, scope: TaskScope): ProjectionOutcome & { rules: Set<string> } {
  const out: string[] = [];
  const included: string[] = [];
  const ruleIds = new Set<string>();
  const sec7 = findTop(doc.sections, ['7'], /业务规则清单/);
  if (sec7) {
    const allRows = collectRuleRows({ ...doc, sections: [sec7], lines: sec7.lines });
    const selected = selectRuleIdsForDoc(allRows, scope.desiredRules, ['BR', 'GBR'], scope.primaryMods, false);
    for (const id of selected) ruleIds.add(id);
    out.push(headingLine(sec7));
    const tables = parseTablesInLines(sec7.lines);
    if (tables.length > 0) {
      out.push(...cleanLines(sec7.lines, {
        dropProse: true,
        dropHeaderPatterns: [/^正例$/, /^反例$/],
        tableTransform: (table, headers) => {
          const hasRuleId = table.rows.some((r) => ruleRowId(r, headers));
          if (!hasRuleId) return table;
          return { ...table, rows: table.rows.filter((r) => selected.has(ruleRowId(r, headers))) };
        },
      }));
    } else {
      out.push(...cleanLines(sec7.lines, {}));
    }
    included.push(sec7.key);
  }
  const sec9 = findTop(doc.sections, ['9'], /非功能需求/);
  if (sec9) {
    const cleaned = cleanLines(sec9.lines, {
      linePredicate: (line) => {
        if (/^\s*[-*]\s*性能验收口径/.test(line)) return false;
        if (!scope.isUiTask && /^\s*[-*]\s*页面交互表现/.test(line)) return false;
        if (scope.isUiTask && scope.referencedTypes.has('UIUX') && /^\s*[-*]\s*页面交互表现/.test(line)) return false;
        const refs = [...extractTextIds(line, ['AC', 'FR', 'GBR', 'BR'])];
        if (refs.length === 0) return true;
        const allowed = new Set<string>([...scope.acs, ...scope.frs, ...ruleIds, ...scope.desiredRules]);
        return refs.some((r) => allowed.has(r));
      },
    });
    const childChunks: string[] = [];
    for (const c of sec9.children) {
      childChunks.push(headingLine(c), ...cleanLines(c.lines, {}));
    }
    if (cleaned.length > 0 || childChunks.length > 0) {
      out.push(headingLine(sec9));
      out.push(...cleaned);
      out.push(...childChunks);
      included.push(sec9.key);
    }
  }
  const skipUiDup = scope.isUiOnly && scope.referencedTypes.has('UIUX');
  const sec11 = findTop(doc.sections, ['11'], /权限矩阵/);
  if (sec11 && !skipUiDup) {
    out.push(headingLine(sec11));
    out.push(...cleanLines(sec11.lines, {}));
    for (const c of sec11.children) {
      out.push(headingLine(c));
      out.push(...cleanLines(c.lines, {}));
    }
    included.push(sec11.key);
  }
  const sec12 = findTop(doc.sections, ['12'], /外部交互需求/);
  if (sec12 && !skipUiDup) {
    const cleaned = cleanLines(sec12.lines, {
      linePredicate: (line) => {
        if (!scope.isUiTask && /^\s*[-*]\s*页面交互/.test(line)) return false;
        if (scope.isUiTask && scope.referencedTypes.has('UIUX') && /^\s*[-*]\s*页面交互/.test(line)) return false;
        return true;
      },
    });
    if (cleaned.length > 0 || sec12.children.length > 0) {
      out.push(headingLine(sec12));
      out.push(...cleaned);
      for (const c of sec12.children) {
        out.push(headingLine(c));
        out.push(...cleanLines(c.lines, {}));
      }
      included.push(sec12.key);
    }
  }
  const omitted = allSectionKeys(doc.sections).filter((k) => !included.includes(k));
  return {
    content: finalizeContent(out),
    includedSections: included,
    omittedSections: omitted,
    items: { ac: [], fr: [], rules: Array.from(ruleIds), endpoints: [], tables: [], pages: [], uiStates: [] },
    rules: ruleIds,
  };
}

function projectFeat(doc: ParsedDoc, scope: TaskScope, requiredRules: Set<string>): ProjectionOutcome {
  const out: string[] = [];
  const included: string[] = [];
  const includedFrs = new Set<string>();
  const includedAcs = new Set<string>();
  const includedRules = new Set<string>();
  const anchors: string[] = [];
  const anchorSeen = new Set<string>();
  const sec4 = findTop(doc.sections, ['4'], /功能需求/);
  if (sec4) {
    out.push(headingLine(sec4));
    const tables = parseTablesInLines(sec4.lines);
    const hasFr = tables.some((tb) => tb.rows.some((r) => extractKindIds(r.cells.join(' | '), 'FR').length > 0));
    if (hasFr) {
      const lines = cleanLines(sec4.lines, {
        dropProse: true,
        tableTransform: (table, headers) => {
          const rows = table.rows.filter((r) => {
            const ids = extractKindIds(r.cells.join(' | '), 'FR');
            if (ids.length === 0) return true;
            if (scope.frs.size === 0) return true;
            return ids.some((id) => scope.frs.has(id));
          });
          return { ...table, rows };
        },
      });
      out.push(...lines);
      addCleanedAnchors(anchors, anchorSeen, lines, scope);
      for (const l of lines) {
        if (l.startsWith('|') && !/^\|\s*---/.test(l)) {
          const frIds = extractKindIds(l, 'FR');
          for (const id of frIds) if (scope.frs.size === 0 || scope.frs.has(id)) includedFrs.add(id);
          if (frIds.some((id) => scope.frs.has(id))) pushAnchor(anchors, anchorSeen, normalizeAnchorText(l), 8);
        }
      }
    } else {
      out.push(...cleanLines(sec4.lines, {}));
    }
    included.push(sec4.key);
  }
  const sec5 = findTop(doc.sections, ['5'], /业务规则/);
  if (sec5) {
    const tables = parseTablesInLines(sec5.lines);
    const ruleRows = tables.flatMap((tb) => tb.rows.map((r) => ({ r, headers: tb.headers })).filter(({ r, headers }) => ruleRowId(r, headers)));
    if (ruleRows.length > 0) {
      out.push(headingLine(sec5));
      const mapping: string[] = [];
      const fullRulesElsewhere = scope.referencedTypes.has('PRD') || scope.referencedTypes.has('MOD');
      for (const table of tables) {
        const headers = table.headers;
        const descCol = headers.findIndex((h) => /适用说明|说明|用途|简述/.test(h));
        for (const r of table.rows) {
          const id = ruleRowId(r, headers);
          if (!id) continue;
          if (requiredRules.size > 0 && !requiredRules.has(id)) continue;
          includedRules.add(id);
          const desc = stripCitations(descCol >= 0 ? (r.cells[descCol] || '') : r.cells.join(' | ')).trim();
          mapping.push(fullRulesElsewhere || !desc ? id : `${id}（${desc}）`);
        }
      }
      if (mapping.length > 0) out.push(`- 规则映射：${mapping.join('、')}`);
      else out.push(...cleanLines(sec5.lines, { dropProse: true, dropHeaderPatterns: [/^来源$/] }));
      included.push(sec5.key);
    } else {
      const cleaned = cleanLines(sec5.lines, {});
      if (cleaned.length > 0) {
        out.push(headingLine(sec5));
        out.push(...cleaned);
        included.push(sec5.key);
      }
    }
  }
  const sec6 = findTop(doc.sections, ['6'], /验收标准/);
  if (sec6) {
    out.push(headingLine(sec6));
    const tables = parseTablesInLines(sec6.lines);
    const hasAc = tables.some((tb) => tb.rows.some((r) => extractKindIds(r.cells.join(' | '), 'AC').length > 0));
    if (hasAc) {
      const lines = cleanLines(sec6.lines, {
        dropProse: true,
        tableTransform: (table, headers) => {
          const rows = table.rows.filter((r) => {
            const ids = extractKindIds(r.cells.join(' | '), 'AC');
            if (ids.length === 0) return true;
            if (scope.acs.size === 0) return true;
            return ids.some((id) => scope.acs.has(id));
          });
          return { ...table, rows };
        },
      });
      out.push(...lines);
      addCleanedAnchors(anchors, anchorSeen, lines, scope);
      for (const l of lines) {
        if (l.startsWith('|') && !/^\|\s*---/.test(l)) {
          const acIds = extractKindIds(l, 'AC');
          for (const id of acIds) if (scope.acs.has(id)) includedAcs.add(id);
          if (acIds.some((id) => scope.acs.has(id))) pushAnchor(anchors, anchorSeen, normalizeAnchorText(l), 8);
        }
      }
    } else {
      out.push(...cleanLines(sec6.lines, {}));
    }
    included.push(sec6.key);
  }
  const omitted = allSectionKeys(doc.sections).filter((k) => !included.includes(k));
  return {
    content: finalizeContent(out),
    includedSections: included,
    omittedSections: omitted,
    items: { ac: Array.from(includedAcs), fr: Array.from(includedFrs), rules: Array.from(includedRules), endpoints: [], tables: [], pages: [], uiStates: [] },
    anchors,
  };
}

function projectAdr(doc: ParsedDoc, scope: TaskScope): ProjectionOutcome {
  const out: string[] = [];
  const included: string[] = [];
  const uiRe = /(Node\.js|ESM|node:http|node:test|JUnit|静态|src\/public|HTML|CSS|浏览器|页面|前端|零第三方|无第三方)/;
  const uiSegRe = /(Node\.js|node:test|JUnit|静态|src\/public|HTML|CSS|浏览器|页面|前端|零第三方|无第三方)/;
  const filterUiLine = (line: string): string | null => {
    const trimmed = line.trim();
    if (!/^[-*]|^\d+\./.test(trimmed)) return uiRe.test(line) ? line : null;
    const m = line.match(/^(\s*[-*]\s*[^：:]+[：:])\s*(.*)$/);
    if (!m) return uiRe.test(line) ? line : null;
    const prefix = m[1];
    const body = m[2];
    const segs = body.split('；').map((s) => s.trim()).filter(Boolean);
    const kept = segs.filter((s) => uiSegRe.test(s));
    if (kept.length === 0) return uiSegRe.test(prefix) ? line : null;
    return `${prefix}${kept.join('；')}`;
  };
  for (const num of ['3', '5']) {
    const sec = findTop(doc.sections, [num], num === '3' ? /选定方案/ : /影响与约束/);
    if (!sec) continue;
    let cleaned = cleanLines(sec.lines, {});
    if (scope.isUiOnly) {
      cleaned = cleaned.map(filterUiLine).filter((l): l is string => Boolean(l));
    }
    if (cleaned.length === 0 && sec.children.length === 0) continue;
    out.push(headingLine(sec));
    out.push(...cleaned);
    for (const c of sec.children) {
      out.push(headingLine(c));
      out.push(...cleanLines(c.lines, {}));
    }
    included.push(sec.key);
  }
  const omitted = allSectionKeys(doc.sections).filter((k) => !included.includes(k));
  return {
    content: finalizeContent(out),
    includedSections: included,
    omittedSections: omitted,
    items: { ac: [], fr: [], rules: [], endpoints: [], tables: [], pages: [], uiStates: [] },
  };
}

function globMatchesPath(glob: string, p: string): boolean {
  const g = stripBackticks(glob).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  const pathNorm = stripBackticks(p).trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!g || !pathNorm) return false;
  const gBase = g.replace(/\/\*\*$/, '').replace(/\*+$/, '');
  if (pathNorm === gBase || pathNorm.startsWith(gBase + '/') || gBase.startsWith(pathNorm + '/')) return true;
  const pBase = pathNorm.replace(/\/\*\*$/, '').replace(/\*+$/, '');
  if (pBase === gBase || pBase.startsWith(gBase + '/') || gBase.startsWith(pBase + '/')) return true;
  return false;
}

function filterNumberedItems(lines: string[], keep: (itemText: string) => boolean): string[] {
  const out: string[] = [];
  let cur: string[] | null = null;
  const flush = () => {
    if (!cur) return;
    const text = cur.join('\n');
    if (keep(text)) out.push(...cur);
    cur = null;
  };
  for (const line of lines) {
    if (/^\s*\d+\.\s/.test(line)) {
      flush();
      cur = [line];
    } else if (cur) {
      if (/^\s*#{1,6}\s/.test(line)) {
        flush();
        out.push(line);
      } else {
        cur.push(line);
      }
    } else {
      out.push(line);
    }
  }
  flush();
  return out;
}

function projectTd(
  doc: ParsedDoc,
  scope: TaskScope,
  opts: { apiReferenced: boolean; adrReferenced: boolean; dbReferenced: boolean; involvesDb: boolean; keptEndpoints: Set<string>; endpointMethods: Array<{ method: string; path: string }>; keptTables: Set<string>; relevantIfIds?: Set<string> },
): ProjectionOutcome {
  const out: string[] = [];
  const included: string[] = [];
  const includedTables = new Set<string>();
  const anchors: string[] = [];
  const anchorSeen = new Set<string>();
  const isBackendish = scope.writeGlobs.length > 0
    ? scope.writeGlobs.some((g) => /(^|\/)(src\/server|src\/db|scripts|backend|server)\b|src\/server|src\/db/i.test(g))
    : !scope.isUiTask;
  const uiOnly = !isBackendish;

  // Collect TD table ownership and module identifiers for relevance filtering.
  const knownTableMods = new Map<string, Set<string>>();
  const knownModules = new Set<string>();
  for (const tb of parseTablesInLines(doc.lines)) {
    const nameCol = tb.headers.findIndex((h) => /表名/.test(h));
    if (nameCol < 0) continue;
    for (const r of tb.rows) {
      const tn = stripBackticks(r.cells[nameCol] || '').trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tn)) continue;
      const mods = new Set<string>();
      for (const m of r.cells.join(' | ').matchAll(/\bMOD-[A-Z][A-Z0-9-]*\b/g)) mods.add(m[0].toUpperCase());
      knownTableMods.set(tn, mods);
      for (const m of mods) knownModules.add(m);
    }
  }
  const docText = doc.lines.join('\n');
  for (const m of docText.matchAll(/\bMOD-[A-Z][A-Z0-9-]*\b/g)) knownModules.add(m[0].toUpperCase());

  const relevantModules = new Set<string>(Array.from(scope.primaryMods).map((x) => String(x).toUpperCase()));
  for (const tn of opts.keptTables) for (const m of knownTableMods.get(tn) || []) relevantModules.add(m);
  const relevantTables = new Set<string>(Array.from(opts.keptTables));
  const relevantIds = new Set<string>([...scope.acs, ...scope.frs, ...scope.desiredRules]);
  const relevantIfs = new Set<string>();
  for (const m of scope.ownRaw.matchAll(/\bIF-[A-Z][A-Z0-9-]*\b/g)) relevantIfs.add(m[0].toUpperCase());
  for (const id of opts.relevantIfIds || []) relevantIfs.add(id);
  const relevantEndpoints = new Set<string>(Array.from(opts.keptEndpoints));
  const filterScopeActive = relevantModules.size > 0 || relevantTables.size > 0
    || relevantIds.size > 0 || relevantIfs.size > 0 || relevantEndpoints.size > 0;

  const wordHit = (text: string, token: string): boolean =>
    new RegExp(`(?<![A-Za-z0-9_])${escRe(token)}(?![A-Za-z0-9_])`, 'i').test(text);
  const relevanceKind = (text: string): 'relevant' | 'unrelated' | 'neutral' => {
    if (!filterScopeActive) return 'relevant';
    if (Array.from(relevantModules).some((m) => wordHit(text, m))) return 'relevant';
    if (Array.from(relevantTables).some((t) => wordHit(text, t))) return 'relevant';
    if (Array.from(relevantIds).some((id) => wordHit(text, id))) return 'relevant';
    if (Array.from(relevantIfs).some((id) => wordHit(text, id))) return 'relevant';
    if (Array.from(relevantEndpoints).some((id) => wordHit(text, id))) return 'relevant';
    const mods = (text.match(/\bMOD-[A-Z][A-Z0-9-]*\b/g) || []).map((x) => x.toUpperCase());
    const tables = Array.from(knownTableMods.keys()).filter((t) => wordHit(text, t));
    const hasOtherMod = mods.some((m) => knownModules.has(m) && !relevantModules.has(m));
    const hasOtherTable = tables.some((t) => !relevantTables.has(t));
    if (hasOtherMod || hasOtherTable) return 'unrelated';
    return 'neutral';
  };
  const textRelevant = (text: string): boolean => relevanceKind(text) !== 'unrelated';
  const linePredicate = (line: string): boolean => {
    if (textRelevant(line)) return true;
    return /^(?:[-*]|\d+\.)\s*(?:逻辑删除基线|全部业务主数据|所有表|全库|全局)/.test(line.trim());
  };
  const allowedIds = new Set<string>([...scope.acs, ...scope.frs, ...scope.desiredRules]);
  const uiNfrRe = /(页面|前端|src\/public|静态|浏览器|访问边界|安全|无第三方|输入|渲染)/;
  const tableTransform = (table: MdTable, headers: string[]): MdTable | null => {
    if (!filterScopeActive) return table;
    const hasThreat = headers.some((h) => /威胁类别|落点模块|具体威胁/.test(h));
    const hasNfr = headers.some((h) => /非功能要求|场景与规模|指标要求/.test(h));
    const hasFieldTable = headers.some((h) => /^表名?$/.test(h.trim()));
    const moduleCol = headers.findIndex((h) => /^(?:模块|所属模块|数据主权模块)$/.test(h.trim()));
    let rows = table.rows;
    if (hasFieldTable) {
      rows = rows.filter((r) => {
        const tn = stripBackticks(r.cells[0] || '').trim();
        if (opts.keptTables.size > 0 && !opts.keptTables.has(tn)) return false;
        return relevanceKind(r.cells.join(' | ')) !== 'unrelated';
      });
    } else if (hasThreat) {
      rows = rows.filter((r) => relevanceKind(r.cells.join(' | ')) === 'relevant');
    } else if (hasNfr) {
      rows = rows.filter((r) => {
        const raw = r.cells.join(' | ');
        const ids = extractTextIds(raw, ['AC', 'FR', 'GBR', 'BR']);
        if (ids.length > 0 && !ids.some((id) => allowedIds.has(id))) return false;
        const kind = relevanceKind(raw);
        if (kind === 'unrelated') return false;
        if (kind === 'neutral' && !/(默认|通用|安全|输入|基础)/.test(raw)) return false;
        if (uiOnly && !uiNfrRe.test(raw)) return false;
        return true;
      }).map((r) => ({
        ...r,
        cells: r.cells.map((c) => c.replace(/响应体\s*≤\s*1\s*MB\s*可证明上界：[\s\S]*$/, '响应体 ≤1 MB。')),
      }));
    } else if (moduleCol >= 0) {
      rows = rows.filter((r) => {
        const mc = r.cells[moduleCol] || '';
        if (Array.from(relevantModules).some((m) => wordHit(mc, m))) return true;
        if (relevantTables.size > 0 && Array.from(relevantTables).some((t) => wordHit(r.cells.join(' | '), t))) return true;
        return false;
      });
    } else {
      rows = rows.filter((r) => relevanceKind(r.cells.join(' | ')) !== 'unrelated');
    }
    if (rows.length === 0) return null;
    return { ...table, rows };
  };

  // §3 需求追溯映射已由 FEAT AC/FR 与工具链追溯覆盖，不再复制进实现投影。

  const sec4 = findTop(doc.sections, ['4'], /模块划分/);
  if (sec4) {
    const sec4Chunk: string[] = [headingLine(sec4)];
    let sec4HasContent = false;
    for (const child of sec4.children) {
      if (child.num === '4.1' || /目录与文件规划/.test(child.title)) {
        const lines = cleanLines(child.lines, {
          tableTransform: (table, headers) => {
            if (table.rows.length === 0) return table;
            const dirCol = headers.findIndex((h) => /目录|文件/.test(h));
            const rows = table.rows.filter((r) => {
              const cell = stripBackticks(dirCol >= 0 ? r.cells[dirCol] || '' : r.cells[0] || '');
              const tokens = cell.split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
              if (tokens.length === 0) return true;
              const globs = [...scope.writeGlobs, ...scope.docGlobs];
              if (tokens.some((tk) => globs.some((g) => globMatchesPath(g, tk)))) return true;
              return false;
            });
            const filtered = rows.length ? rows : table.rows;
            return { ...table, rows: filtered };
          },
        });
        if (lines.length > 0) {
          sec4Chunk.push(headingLine(child), ...lines);
          sec4HasContent = true;
        }
      } else if (child.num === '4.2' || /架构视图与运行约束/.test(child.title)) {
        const rawLines = cleanLines(child.lines, { tableTransform, linePredicate });
        const filtered = uiOnly
          ? filterNumberedItems(rawLines, (t) => /(src\/public|页面|静态|前端)/.test(t) && !t.includes('→'))
          : filterNumberedItems(rawLines, (t) => !/扩展接入边界/.test(t));
        const gcChunk: string[] = [];
        for (const gc of child.children) {
          const gcLines = cleanLines(gc.lines, { tableTransform, linePredicate });
          if (gcLines.length > 0) gcChunk.push(headingLine(gc), ...gcLines);
        }
        if (filtered.length > 0 || gcChunk.length > 0) {
          sec4Chunk.push(headingLine(child), ...filtered, ...gcChunk);
          sec4HasContent = true;
        }
      }
    }
    if (sec4HasContent) {
      out.push(...sec4Chunk);
      included.push(sec4.key);
    }
  }

  const sec5 = findTop(doc.sections, ['5'], /领域模型/);
  if (sec5 && !uiOnly) {
    const wanted = sec5.children.filter((c) => c.num === '5.2' || c.num === '5.3' || /聚合与不变量|上下文交互/.test(c.title));
    if (wanted.length > 0) {
      out.push(headingLine(sec5));
      for (const c of wanted) {
        const lines = cleanLines(c.lines, { tableTransform, linePredicate });
        const gcChunk: string[] = [];
        for (const gc of c.children) {
          const gcLines = cleanLines(gc.lines, { tableTransform, linePredicate });
          if (gcLines.length > 0) gcChunk.push(headingLine(gc), ...gcLines);
        }
        if (lines.length > 0 || gcChunk.length > 0) {
          out.push(headingLine(c), ...lines, ...gcChunk);
          addCleanedAnchors(anchors, anchorSeen, lines, scope);
        }
      }
      included.push(sec5.key);
    }
  }

  const sec6 = findTop(doc.sections, ['6'], /数据模型/);
  if (sec6) {
    const sec6Chunk: string[] = [headingLine(sec6)];
    let sec6HasContent = false;
    for (const c of sec6.children) {
      if (c.num === '6.1' || /表清单/.test(c.title)) {
        const lines = uiOnly
          ? cleanLines(c.lines, { tableTransform: () => null }).map((line) => line.replace(/src\/server\/\s*/g, '服务端').replace(/src\/db\/\s*/g, '数据层'))
          : cleanLines(c.lines, {
            tableTransform: (table, headers) => {
              const idx = headers.findIndex((h) => /表名/.test(h));
              if (idx < 0) return table;
              const rows = table.rows.filter((r) => {
                const tn = stripBackticks(r.cells[idx] || '').trim();
                if (opts.keptTables.size === 0) return true;
                if (!opts.keptTables.has(tn)) return false;
                return textRelevant(r.cells.join(' | '));
              });
              for (const r of rows) includedTables.add(stripBackticks(r.cells[idx] || '').trim());
              return { ...table, rows: rows.length ? rows : table.rows };
            },
            linePredicate,
          });
        if (lines.length > 0) {
          sec6Chunk.push(headingLine(c), ...lines);
          addCleanedAnchors(anchors, anchorSeen, lines, scope);
          sec6HasContent = true;
        }
      } else if (c.num === '6.2' || /架构约束/.test(c.title)) {
        let lines = cleanLines(c.lines, { linePredicate, tableTransform });
        if (uiOnly) {
          lines = lines.filter((line) => /(snake_case|^-\s*逻辑删除采用|永久保留)/.test(line)).map((line) => {
            if (/snake_case|^-\s*逻辑删除采用/.test(line)) return line;
            const segs = line.split('；').map((x) => x.trim()).filter(Boolean);
            const kept = segs.filter((seg) => /(永久保留|自动清理|物理删除)/.test(seg));
            return kept.length > 0 ? `- ${kept.join('；')}` : line;
          });
        }
        if (lines.length > 0) {
          sec6Chunk.push(headingLine(c), ...lines);
          addCleanedAnchors(anchors, anchorSeen, lines, scope);
          sec6HasContent = true;
        }
      } else if (!uiOnly && (c.num === '6.3' || /偏离/.test(c.title))) {
        const lines = cleanLines(c.lines, {
          dropHeaderPatterns: [/^原因$/, /^验证依据$/],
          tableTransform,
          linePredicate,
        });
        if (lines.length > 0) {
          sec6Chunk.push(headingLine(c), ...lines);
          addCleanedAnchors(anchors, anchorSeen, lines, scope);
          sec6HasContent = true;
        }
      }
    }
    if (sec6HasContent) {
      out.push(...sec6Chunk);
      included.push(sec6.key);
    }
  }

  const sec7 = findTop(doc.sections, ['7'], /接口清单/);
  if (sec7 && !opts.apiReferenced) {
    out.push(headingLine(sec7));
    const hasIfTable = parseTablesInLines(sec7.lines).some((tb) => tb.headers.some((h) => /接口项编号/.test(h)));
    const ifTableTransform = (table: MdTable, headers: string[]): MdTable | null => {
      const idxCol = headers.findIndex((h) => /接口项编号/.test(h));
      if (idxCol < 0) return table;
      let rows = table.rows;
      if (relevantIfs.size > 0) {
        rows = rows.filter((r) => {
          const cell = stripBackticks(r.cells[idxCol] || '').toUpperCase();
          return Array.from(relevantIfs).some((id) => cell === id || wordHit(cell, id));
        });
      } else if (relevantModules.size > 0) {
        rows = rows.filter((r) => {
          const raw = r.cells.join(' | ');
          if (Array.from(relevantModules).some((m) => wordHit(raw, m))) return true;
          return Array.from(relevantTables).some((t) => wordHit(raw, t));
        });
      }
      return rows.length > 0 ? { ...table, rows } : null;
    };
    const introLines = cleanLines(sec7.lines, hasIfTable ? { dropProse: true, tableTransform: ifTableTransform } : {});
    out.push(...introLines);
    addCleanedAnchors(anchors, anchorSeen, introLines, scope);
    for (const c of sec7.children) {
      if (c.num === '7.1' || /覆盖的接口/.test(c.title)) {
        out.push(headingLine(c));
        const lines = cleanLines(c.lines, {
          tableTransform: (table, headers) => {
            const methodCol = headers.findIndex((h) => /^方法$/.test(h.trim()));
            const pathCol = headers.findIndex((h) => /^路径$/.test(h.trim()));
            if (methodCol < 0 || pathCol < 0) return table;
            const rows = table.rows.filter((r) => {
              const method = stripBackticks(r.cells[methodCol] || '').trim().toUpperCase();
              const pth = cleanPathToken(r.cells[pathCol] || '');
              if (opts.endpointMethods.length > 0) {
                return opts.endpointMethods.some((em) => em.method === method && em.path === pth);
              }
              const pathRe = escRe(pth).replace(/\\\{[^}]+\\\}/g, '(?:\\{[^}]+\\}|[A-Za-z0-9_-]+)');
              const re = new RegExp(`\\b${escRe(method)}\\s+${pathRe}(?![A-Za-z0-9/_\\-])`, 'i');
              return re.test(stripBackticks(scope.searchText));
            });
            if (rows.length > 0) return { ...table, rows };
            if (opts.endpointMethods.length > 0) return { ...table, rows: [] };
            return table;
          },
        });
        out.push(...lines);
      } else if (c.num === '7.2' || /统一信封/.test(c.title)) {
        out.push(headingLine(c));
        out.push(...cleanLines(c.lines, {}));
      }
    }
    included.push(sec7.key);
  }

  const sec8 = findTop(doc.sections, ['8'], /非功能方案/);
  if (sec8) {
    out.push(headingLine(sec8));
    const direct8 = cleanLines(sec8.lines, {
      dropHeaderPatterns: [/^验证方式$/],
      tableTransform,
      linePredicate,
    });
    out.push(...direct8);
    addCleanedAnchors(anchors, anchorSeen, direct8, scope);
    for (const c of sec8.children) {
      if (!(c.num === '8.1' || c.num === '8.2' || /威胁建模|安全方案|偏离/.test(c.title))) continue;
      const isThreat = /威胁建模|安全方案/.test(c.title);
      const isDeviation = !isThreat && /偏离/.test(c.title);
      if (isThreat) {
        let cLines = cleanLines(c.lines, { tableTransform, linePredicate });
        if (uiOnly) {
          cLines = cLines
            .filter((line) => /(信息泄露|拒绝服务|超 4 KB|列目录|进程保持可继续服务|异常在路由层捕获)/.test(line))
            .map((line) => line
              .replace(/（落点[^）]*）/g, '')
              .replace(/src\/server\/\s*/g, '服务端')
              .replace(/src\/db\/\s*/g, '数据层'));
        }
        if (cLines.length > 0) {
          out.push(headingLine(c), ...cLines);
          addCleanedAnchors(anchors, anchorSeen, cLines, scope);
        }
        for (const gc of c.children) {
          const gcLines = cleanLines(gc.lines, { tableTransform, linePredicate });
          if (gcLines.length > 0) {
            out.push(headingLine(gc), ...gcLines);
            addCleanedAnchors(anchors, anchorSeen, gcLines, scope);
          }
        }
      } else if (isDeviation) {
        if (uiOnly) continue;
        const cleaned = cleanLines(c.lines, {
          dropHeaderPatterns: [/^原因$/, /^验证依据$/],
          tableTransform,
          linePredicate,
        });
        if (cleaned.length > 0) {
          out.push(headingLine(c), ...cleaned);
          addCleanedAnchors(anchors, anchorSeen, cleaned, scope);
        }
        for (const gc of c.children) {
          const gcLines = cleanLines(gc.lines, { tableTransform, linePredicate });
          if (gcLines.length > 0) {
            out.push(headingLine(gc), ...gcLines);
            addCleanedAnchors(anchors, anchorSeen, gcLines, scope);
          }
        }
      } else {
        const cLines = cleanLines(c.lines, { tableTransform, linePredicate });
        if (cLines.length > 0) {
          out.push(headingLine(c), ...cLines);
          addCleanedAnchors(anchors, anchorSeen, cLines, scope);
        }
        for (const gc of c.children) {
          const gcLines = cleanLines(gc.lines, { tableTransform, linePredicate });
          if (gcLines.length > 0) {
            out.push(headingLine(gc), ...gcLines);
            addCleanedAnchors(anchors, anchorSeen, gcLines, scope);
          }
        }
      }
    }
    included.push(sec8.key);
  }

  const sec10 = findTop(doc.sections, ['10'], /风险与依赖/);
  if (sec10 && !uiOnly && !scope.taskHasRiskSection) {
    const risk = sec10.children.find((c) => c.num === '10.1' || /风险登记/.test(c.title));
    if (risk) {
      out.push(headingLine(sec10));
      out.push(headingLine(risk));
      const backendTechRe = /(node:sqlite|SQLite|幂等记录|数据库|磁盘|备份|恢复脚本|日志|进程|事务|本地共享)/;
      const frontendRe = /(页面|前端|静态|src\/public|浏览器|HTML|CSS|样式|标题|链接|输入|渲染)/;
      const riskLines = cleanLines(risk.lines, {
        dropHeaderPatterns: [/^验证方式$/],
        tableTransform: uiOnly
          ? (table, headers) => {
            if (!headers.some((h) => /风险描述/.test(h))) return table;
            return {
              ...table,
              rows: table.rows.filter((r) => {
                const raw = r.cells.join(' | ');
                if (frontendRe.test(raw)) return true;
                if (backendTechRe.test(raw)) return false;
                return true;
              }),
            };
          }
          : tableTransform,
        linePredicate,
      });
      out.push(...riskLines);
      addCleanedAnchors(anchors, anchorSeen, riskLines, scope);
      for (const gc of risk.children) {
        out.push(headingLine(gc));
        out.push(...cleanLines(gc.lines, {}));
      }
      included.push(sec10.key);
    }
  }

  const sec11 = findTop(doc.sections, ['11'], /架构决策记录/);
  if (sec11 && !opts.adrReferenced) {
    out.push(headingLine(sec11));
    out.push(...cleanLines(sec11.lines, {}));
    for (const c of sec11.children) {
      out.push(headingLine(c));
      out.push(...cleanLines(c.lines, {}));
    }
    included.push(sec11.key);
  }

  addPresentAnchors(anchors, anchorSeen, out.join('\n'), [
    'snake_case', 'camelCase', '逻辑删除', '永久保留', '不落库', '单表',
    '超 4 KB', '静态目录不开放列目录', '进程保持可继续服务',
  ]);
  const omitted = allSectionKeys(doc.sections).filter((k) => !included.includes(k));
  return {
    content: finalizeContent(out),
    includedSections: included,
    omittedSections: omitted,
    items: { ac: [], fr: [], rules: [], endpoints: [], tables: Array.from(includedTables), pages: [], uiStates: [] },
    anchors,
  };
}

// ---------------------------------------------------------------- fallback cleaning

function fallbackExtract(scope: Doc, ctx: RepoContext, body: string, declaredSelectors: string[]): { content: string; included: string[]; omitted: string[] } {
  void scope; void ctx;
  const parsed = parseDocSections(body);
  const keys = allSectionKeys(parsed.sections);
  if (declaredSelectors.includes('全文')) {
    return { content: finalizeContent(cleanLines(body.split('\n'), {})), included: keys, omitted: [] };
  }
  const included = declaredSelectors.filter((s) => {
    const m = body.match(new RegExp(`^#{2,4}\\s+${escRe(s)}(?:\\.|、|\\s)`, 'm'));
    return Boolean(m) || parsed.sections.some((sec) => sec.num === s || sec.key === s);
  });
  if (included.length === 0) {
    return { content: finalizeContent(cleanLines(body.split('\n'), {})), included: keys, omitted: [] };
  }
  const out: string[] = [];
  const visit = (sec: MdSection) => {
    if (included.some((s) => sec.num === s || sec.num.startsWith(s + '.') || sec.key === s)) {
      out.push(headingLine(sec));
      out.push(...cleanLines(sec.lines, {}));
    }
    for (const c of sec.children) visit(c);
  };
  for (const sec of parsed.sections) visit(sec);
  return { content: finalizeContent(out), included, omitted: keys.filter((k) => !included.includes(k)) };
}

// ---------------------------------------------------------------- compiler entry

function emptyCoverageSets(): ContextCoverageSets {
  return { ac: [], fr: [], rules: [], endpoints: [], tables: [], pages: [], ui_states: [], sections: [], anchors: [] };
}

export function contentHasId(content: string, id: string): boolean {
  return containsToken(content, id, true);
}

export function contentHasText(content: string, token: string): boolean {
  return content.includes(token);
}

function hasIdRow(content: string, id: string, minCells = 1): boolean {
  const esc = escRe(id);
  const rowRe = new RegExp(`^\\|?\\s*${esc}\\s*\\|`);
  const bulletRe = new RegExp(`^[-*]\\s*${esc}(?=[：:\\s]|$)`);
  for (const raw of content.split('\n')) {
    const t = raw.trim();
    if (rowRe.test(t)) {
      if (minCells <= 1) return true;
      const cells = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.length >= minCells) return true;
    } else if (minCells <= 1 && bulletRe.test(t)) {
      return true;
    }
  }
  return false;
}

function hasTableName(content: string, name: string): boolean {
  const re = new RegExp(`(?<![A-Za-z0-9_])${escRe(name)}(?![A-Za-z0-9_])`);
  return re.test(content);
}

function sourceMissing(sc: ContextSourceCoverage, text: string): ContextCoverageSets {
  const missing = emptyCoverageSets();
  for (const id of sc.required.ac) if (!hasIdRow(text, id, 3)) missing.ac.push(id);
  for (const id of sc.required.fr) if (!hasIdRow(text, id, 2)) missing.fr.push(id);
  for (const id of sc.required.rules) {
    if (sc.kind === 'FEAT') {
      if (!contentHasId(text, id)) missing.rules.push(id);
    } else if (!hasIdRow(text, id, 3)) {
      missing.rules.push(id);
    }
  }
  for (const id of sc.required.endpoints) if (!contentHasId(text, id)) missing.endpoints.push(id);
  for (const id of sc.required.tables) if (!hasTableName(text, id)) missing.tables.push(id);
  for (const id of sc.required.pages) if (!contentHasId(text, id)) missing.pages.push(id);
  for (const token of sc.required.ui_states) if (!contentHasText(text, token)) missing.ui_states.push(token);
  for (const sec of sc.required.sections) {
    const key = sec.includes('#') ? sec.slice(sec.indexOf('#') + 1) : sec;
    if (!sectionContentPresent(text, key)) missing.sections.push(sec);
  }
  for (const anchor of sc.required.anchors) if (!anchorPresent(text, anchor)) missing.anchors.push(anchor);
  return missing;
}

export function computeMissingCoverage(
  coverage: ContextCoverage,
  content: string,
  sourceBlocks?: Map<string, string>,
): ContextCoverageSets {
  const missing = emptyCoverageSets();
  if (coverage.sources && coverage.sources.length > 0) {
    for (const sc of coverage.sources) {
      const text = sourceBlocks ? (sourceBlocks.get(sc.doc) ?? '') : content;
      const m = sourceMissing(sc, text);
      missing.ac.push(...m.ac);
      missing.fr.push(...m.fr);
      missing.rules.push(...m.rules);
      missing.endpoints.push(...m.endpoints);
      missing.tables.push(...m.tables);
      missing.pages.push(...m.pages);
      missing.ui_states.push(...m.ui_states);
      missing.sections.push(...m.sections);
      missing.anchors.push(...m.anchors);
    }
    // 同时校验非 source 绑定的全局必需项（如规则仅来自未投影文档时的兜底）
    for (const id of coverage.required.endpoints) if (!contentHasId(content, id)) missing.endpoints.push(id);
    for (const id of coverage.required.tables) if (!hasTableName(content, id)) missing.tables.push(id);
    for (const id of coverage.required.pages) if (!contentHasId(content, id)) missing.pages.push(id);
    for (const token of coverage.required.ui_states) if (!contentHasText(content, token)) missing.ui_states.push(token);
    for (const anchor of coverage.required.anchors) if (!anchorPresent(content, anchor)) missing.anchors.push(anchor);
  } else {
    for (const id of coverage.required.ac) if (!contentHasId(content, id)) missing.ac.push(id);
    for (const id of coverage.required.fr) if (!contentHasId(content, id)) missing.fr.push(id);
    for (const id of coverage.required.rules) if (!contentHasId(content, id)) missing.rules.push(id);
    for (const id of coverage.required.endpoints) if (!contentHasId(content, id)) missing.endpoints.push(id);
    for (const id of coverage.required.tables) if (!hasTableName(content, id)) missing.tables.push(id);
    for (const id of coverage.required.pages) if (!contentHasId(content, id)) missing.pages.push(id);
    for (const token of coverage.required.ui_states) if (!contentHasText(content, token)) missing.ui_states.push(token);
    for (const anchor of coverage.required.anchors) if (!anchorPresent(content, anchor)) missing.anchors.push(anchor);
  }
  for (const sec of coverage.required.sections) {
    const key = sec.includes('#') ? sec.slice(sec.indexOf('#') + 1) : sec;
    if (!sectionContentPresent(content, key)) missing.sections.push(sec);
  }
  const uniq = (arr: string[]) => Array.from(new Set(arr));
  return {
    ac: uniq(missing.ac),
    fr: uniq(missing.fr),
    rules: uniq(missing.rules),
    endpoints: uniq(missing.endpoints),
    tables: uniq(missing.tables),
    pages: uniq(missing.pages),
    ui_states: uniq(missing.ui_states),
    sections: uniq(missing.sections),
    anchors: uniq(missing.anchors),
  };
}

export function compileFocusedContext(input: CompileFocusedInput): CompiledFocusedResult {
  const { task, ctx, sources, postProcess } = input;
  const scope = buildScope(task, ctx, sources);
  if (scope.isUiTask && !scope.referencedTypes.has('UIUX') && ctx.docs.some((d) => d && d.type === 'UIUX')) {
    scope.errors.push('前端任务缺少 UIUX 上游引用：仓库存在 UIUX 文档时，前端/界面 TASK 须在 §2 引用对应 UIUX 文档并生成页面投影，不得删除 UIUX 引用规避页面覆盖检查；请补回引用后运行 docpack build/refresh');
  }
  const parsedByDoc = new Map<string, ParsedDoc>();
  for (const s of sources) parsedByDoc.set(s.docCode, parseDocSections(s.body));

  // Cross-document plans first
  const apiModels = new Map<string, ApiDocModel>();
  const apiPlans = new Map<string, { kept: Set<string>; all: string[] }>();
  for (const s of sources) {
    if (String(s.sourceType).toUpperCase() !== 'API') continue;
    const model = parseApiModel(s.docCode, s.body);
    apiModels.set(s.docCode, model);
    apiPlans.set(s.docCode, planApiEndpoints(model, scope));
  }
  const dbModels = new Map<string, DbDocModel>();
  const dbPlans = new Map<string, { kept: Set<string>; all: string[] }>();
  for (const s of sources) {
    if (String(s.sourceType).toUpperCase() !== 'DB') continue;
    const model = parseDbModel(s.docCode, s.body);
    dbModels.set(s.docCode, model);
    dbPlans.set(s.docCode, planDbTables(model, scope));
  }
  const keptTables = new Set<string>();
  for (const plan of dbPlans.values()) for (const t of plan.kept) keptTables.add(t);
  const keptEndpoints = new Set<string>();
  const keptIfIds = new Set<string>();
  for (const m of scope.searchText.matchAll(/\bIF-[A-Z][A-Z0-9-]*\b/g)) keptIfIds.add(m[0].toUpperCase());
  const endpointMethods: Array<{ method: string; path: string }> = [];
  for (const [docCode, plan] of apiPlans.entries()) {
    const model = apiModels.get(docCode);
    if (!model) continue;
    for (const ep of model.endpoints) {
      if (!plan.kept.has(ep.id)) continue;
      keptEndpoints.add(ep.id);
      if (ep.ifId) keptIfIds.add(ep.ifId.toUpperCase());
      if (ep.method && ep.path) endpointMethods.push({ method: ep.method, path: ep.path });
    }
  }
  const involvesDb = scope.referencedTypes.has('DB') || keptTables.size > 0
    || scope.writeGlobs.some((g) => /(^|\/)db\b|database|sql|migration/i.test(g))
    || /\bCREATE\s+TABLE\b/i.test(scope.ownRaw);

  // rule selection for referenced PRD/MOD
  const selectedRules = new Set<string>();
  for (const s of sources) {
    const type = String(s.sourceType).toUpperCase();
    if (type !== 'PRD' && type !== 'MOD') continue;
    const parsed = parsedByDoc.get(s.docCode)!;
    const rows = collectRuleRows(parsed);
    if (type === 'PRD') {
      const prdDesired = new Set(Array.from(scope.desiredRules));
      const moduleCol = parseTablesInLines(parsed.lines).some((tb) => tb.headers.some((h) => /适用模块/.test(h)));
      for (const id of selectRuleIdsForDoc(rows, prdDesired, ['GBR'], scope.primaryMods, moduleCol)) selectedRules.add(id);
    } else {
      for (const id of selectRuleIdsForDoc(rows, scope.desiredRules, ['BR', 'GBR'], scope.primaryMods, false)) selectedRules.add(id);
    }
  }
  // include FEAT rule-map IDs as well (they are projected rows and must be present)
  let featRuleIds = new Set<string>();
  for (const s of sources) {
    if (String(s.sourceType).toUpperCase() !== 'FEAT') continue;
    const parsed = parsedByDoc.get(s.docCode)!;
    const rows = collectRuleRows(parsed);
    for (const r of rows) {
      if (selectedRules.size === 0 || selectedRules.has(r.id)) featRuleIds.add(r.id);
    }
  }
  for (const id of featRuleIds) selectedRules.add(id);
  if (selectedRules.size === 0) {
    // no rule rows in referenced docs; still use feat rule map ids when present
    for (const s of sources) {
      if (String(s.sourceType).toUpperCase() !== 'FEAT') continue;
      const parsed = parsedByDoc.get(s.docCode)!;
      for (const r of collectRuleRows(parsed)) selectedRules.add(r.id);
    }
  }

  const outputs: FocusedSourceOutput[] = [];
  const manifest: FocusedManifestEntry[] = [];
  const contextBytesBySource: Record<string, number> = {};
  const required: ContextCoverageSets = emptyCoverageSets();
  const sectionSet = new Set<string>();
  const requiredRuleIds = new Set<string>();
  const requiredEndpointIds = new Set<string>();
  const requiredTableIds = new Set<string>();
  const requiredPageIds = new Set<string>();
  const requiredUiStates = new Set<string>();
  const sourceCoverage: ContextSourceCoverage[] = [];
  const featAcs = scope.referencedTypes.has('FEAT') ? Array.from(scope.acs).sort() : [];
  const featFrs = scope.referencedTypes.has('FEAT') ? Array.from(scope.frs).sort() : [];
  for (const id of featAcs) required.ac.push(id);
  for (const id of featFrs) required.fr.push(id);
  required.ac = Array.from(new Set(required.ac)).sort();
  required.fr = Array.from(new Set(required.fr)).sort();

  for (const s of sources) {
    const type = String(s.sourceType).toUpperCase();
    const parsed = parsedByDoc.get(s.docCode)!;
    let outcome: ProjectionOutcome;
    if (type === 'PRD') {
      const r = projectPrd(parsed, scope);
      outcome = r;
      for (const id of r.rules) { requiredRuleIds.add(id); }
    } else if (type === 'MOD') {
      const r = projectMod(parsed, scope);
      outcome = r;
      for (const id of r.rules) { requiredRuleIds.add(id); }
    } else if (type === 'FEAT') {
      outcome = projectFeat(parsed, scope, selectedRules);
      for (const id of outcome.items.rules) requiredRuleIds.add(id);
    } else if (type === 'ADR') {
      outcome = projectAdr(parsed, scope);
    } else if (type === 'API') {
      outcome = projectApi(apiModels.get(s.docCode)!, scope);
    } else if (type === 'DB') {
      outcome = projectDb(dbModels.get(s.docCode)!, scope, { relevantIfIds: keptIfIds });
    } else if (type === 'UIUX') {
      const model = parseUiuxModel(s.docCode, s.body);
      outcome = projectUiux(model, scope);
    } else if (type === 'TD') {
      outcome = projectTd(parsed, scope, {
        apiReferenced: scope.referencedTypes.has('API'),
        adrReferenced: scope.referencedTypes.has('ADR'),
        dbReferenced: scope.referencedTypes.has('DB'),
        involvesDb,
        keptEndpoints,
        endpointMethods,
        keptTables,
        relevantIfIds: keptIfIds,
      });
    } else {
      const fb = fallbackExtract(task, ctx, s.body, s.declaredSelectors);
      outcome = {
        content: fb.content, includedSections: fb.included, omittedSections: fb.omitted,
        items: { ac: [], fr: [], rules: [], endpoints: [], tables: [], pages: [], uiStates: [] },
      };
    }
    let content = outcome.content;
    if (!content.trim()) {
      const fb = fallbackExtract(task, ctx, s.body, s.declaredSelectors);
      content = fb.content;
      outcome = { ...outcome, content, includedSections: fb.included, omittedSections: fb.omitted };
    }
    const filteredContent = filterContentBySelectors(content, s.declaredSelectors);
    if (filteredContent !== content) {
      content = filteredContent;
      const includedAfterFilter = headingKeysOf(content);
      outcome = {
        ...outcome,
        content,
        includedSections: includedAfterFilter,
        omittedSections: Array.from(new Set(flattenSections(parsed.sections).map((sec) => sec.key))).filter((k) => !includedAfterFilter.includes(k)),
        anchors: (outcome.anchors || []).filter((a) => anchorPresent(content, a)),
      };
    }
    if (postProcess) content = postProcess(content);
    content = normalizeLfOnly(content).replace(/\s+$/, '').trim();
    const contentWithNl = content ? content + '\n' : '';
    const sliceSha = sha256Hex(normalizeText(contentWithNl));
    const bytes = Buffer.byteLength(contentWithNl, 'utf8');
    const allDocKeys = Array.from(new Set(flattenSections(parsed.sections).map((sec) => sec.key)))
      .filter((k) => !/\s/.test(k));
    const actualHeadings = Array.from(new Set(headingKeysOf(content))).filter((k) => !/\s/.test(k));
    const included = actualHeadings.length > 0 ? actualHeadings : outcome.includedSections;
    const omitted = allDocKeys.filter((k) => !included.includes(k));
    outputs.push({
      declIdx: s.declIdx, rowIdx: s.rowIdx, docCode: s.docCode, relPath: s.relPath,
      version: s.version, docSha256: s.docSha256, sourceType: s.sourceType,
      innerContent: contentWithNl, sliceSha256: sliceSha, bytes,
      sectionsIncluded: included, sectionsOmitted: omitted,
    });
    manifest.push({
      doc: s.docCode, path: s.relPath, version: s.version,
      declared: s.declaredSelectors, included, omitted,
      docHash: s.docSha256.slice(0, 16), sliceHash: sliceSha.slice(0, 16), bytes,
    });
    contextBytesBySource[s.docCode] = (contextBytesBySource[s.docCode] || 0) + bytes;
    // Per-source required/included anchors (row/table existence checks are source-local)
    const srcReq = emptyCoverageSets();
    if (type === 'FEAT') {
      srcReq.ac = featAcs.slice();
      srcReq.fr = featFrs.slice();
      srcReq.rules = outcome.items.rules.slice().sort();
    } else if (type === 'PRD' || type === 'MOD') {
      srcReq.rules = outcome.items.rules.slice().sort();
    } else if (type === 'API') {
      srcReq.endpoints = outcome.items.endpoints.slice().sort();
    } else if (type === 'DB') {
      srcReq.tables = outcome.items.tables.slice().sort();
    } else if (type === 'UIUX') {
      srcReq.pages = outcome.items.pages.slice().sort();
      srcReq.ui_states = outcome.items.uiStates.slice();
    }
    const intendedAndActualSections = Array.from(new Set([...outcome.includedSections, ...actualHeadings]));
    srcReq.sections = intendedAndActualSections.map((k) => `${s.docCode}#${k}`).sort();
    srcReq.anchors = Array.from(new Set(outcome.anchors || []));
    const srcInc = emptyCoverageSets();
    srcInc.ac = srcReq.ac.filter((id) => hasIdRow(content, id, 3));
    srcInc.fr = srcReq.fr.filter((id) => hasIdRow(content, id, 2));
    srcInc.rules = srcReq.rules.filter((id) => (type === 'FEAT' ? contentHasId(content, id) : hasIdRow(content, id, 3)));
    srcInc.endpoints = srcReq.endpoints.filter((id) => contentHasId(content, id));
    srcInc.tables = srcReq.tables.filter((id) => hasTableName(content, id));
    srcInc.pages = srcReq.pages.filter((id) => contentHasId(content, id));
    srcInc.ui_states = srcReq.ui_states.filter((token) => contentHasText(content, token));
    srcInc.sections = srcReq.sections.filter((sec) => sectionContentPresent(content, sec.slice(sec.indexOf('#') + 1)));
    srcInc.anchors = srcReq.anchors.filter((a) => anchorPresent(content, a));
    sourceCoverage.push({ doc: s.docCode, kind: type, required: srcReq, included: srcInc });
  }

  const unionRequired = (pick: (sc: ContextSourceCoverage) => string[]): string[] => {
    const outArr: string[] = [];
    const seen = new Set<string>();
    for (const sc of sourceCoverage) {
      for (const id of pick(sc)) {
        if (!seen.has(id)) { seen.add(id); outArr.push(id); }
      }
    }
    return outArr;
  };
  const unionIncluded = (pick: (sc: ContextSourceCoverage) => string[]): string[] => {
    const outArr: string[] = [];
    const seen = new Set<string>();
    for (const sc of sourceCoverage) {
      for (const id of pick(sc)) {
        if (!seen.has(id)) { seen.add(id); outArr.push(id); }
      }
    }
    return outArr;
  };
  const reqSets: ContextCoverageSets = {
    ac: unionRequired((sc) => sc.required.ac).sort(),
    fr: unionRequired((sc) => sc.required.fr).sort(),
    rules: unionRequired((sc) => sc.required.rules).sort(),
    endpoints: unionRequired((sc) => sc.required.endpoints).sort(),
    tables: unionRequired((sc) => sc.required.tables).sort(),
    pages: unionRequired((sc) => sc.required.pages).sort(),
    ui_states: unionRequired((sc) => sc.required.ui_states),
    sections: unionRequired((sc) => sc.required.sections).sort(),
    anchors: unionRequired((sc) => sc.required.anchors),
  };
  required.ac = reqSets.ac;
  required.fr = reqSets.fr;
  required.rules = reqSets.rules;
  required.endpoints = reqSets.endpoints;
  required.tables = reqSets.tables;
  required.pages = reqSets.pages;
  required.ui_states = reqSets.ui_states;
  required.sections = reqSets.sections;
  required.anchors = reqSets.anchors;
  const incUnion = {
    ac: unionIncluded((sc) => sc.included.ac),
    fr: unionIncluded((sc) => sc.included.fr),
    rules: unionIncluded((sc) => sc.included.rules),
    endpoints: unionIncluded((sc) => sc.included.endpoints),
    tables: unionIncluded((sc) => sc.included.tables),
    pages: unionIncluded((sc) => sc.included.pages),
    ui_states: unionIncluded((sc) => sc.included.ui_states),
    sections: unionIncluded((sc) => sc.included.sections),
    anchors: unionIncluded((sc) => sc.included.anchors),
  };
  const pickRequired = (arr: string[], pool: string[]) => arr.filter((x) => pool.includes(x));
  const includedSets: ContextCoverageSets = {
    ac: pickRequired(required.ac, incUnion.ac),
    fr: pickRequired(required.fr, incUnion.fr),
    rules: pickRequired(required.rules, incUnion.rules),
    endpoints: pickRequired(required.endpoints, incUnion.endpoints),
    tables: pickRequired(required.tables, incUnion.tables),
    pages: pickRequired(required.pages, incUnion.pages),
    ui_states: pickRequired(required.ui_states, incUnion.ui_states),
    sections: pickRequired(required.sections, incUnion.sections),
    anchors: pickRequired(required.anchors, incUnion.anchors),
  };
  const missing: ContextCoverageSets = {
    ac: required.ac.filter((id) => !includedSets.ac.includes(id)),
    fr: required.fr.filter((id) => !includedSets.fr.includes(id)),
    rules: required.rules.filter((id) => !includedSets.rules.includes(id)),
    endpoints: required.endpoints.filter((id) => !includedSets.endpoints.includes(id)),
    tables: required.tables.filter((id) => !includedSets.tables.includes(id)),
    pages: required.pages.filter((id) => !includedSets.pages.includes(id)),
    ui_states: required.ui_states.filter((token) => !includedSets.ui_states.includes(token)),
    sections: required.sections.filter((s) => !includedSets.sections.includes(s)),
    anchors: required.anchors.filter((a) => !includedSets.anchors.includes(a)),
  };
  const errors = [...scope.errors];
  const complete = errors.length === 0
    && Object.values(missing).every((arr) => arr.length === 0);
  const coverage: ContextCoverage = {
    mode: 'focused',
    scope_source: scope.scopeSource,
    complete,
    required,
    included: includedSets,
    missing,
    errors,
    sources: sourceCoverage,
  };
  return {
    sources: outputs,
    manifest,
    coverage,
    contextBytesBySource,
    scopeSource: scope.scopeSource,
    errors,
  };
}

// ---------------------------------------------------------------- manifest render / parse

export interface ParsedCompactManifest {
  present: boolean;
  meta: { v: string; mode: string; budget: number; totalBytes: number; complete: boolean; scope: string } | null;
  entries: Array<{
    doc: string; path: string; version: string; declared: string[];
    included: string[]; omitted: string[]; docHash: string; sliceHash: string; bytes: number;
  }>;
  raw: string;
}

export function renderCompactManifest(entries: FocusedManifestEntry[]): string {
  const totalBytes = entries.reduce((acc, e) => acc + e.bytes, 0);
  const lines: string[] = ['<!-- ctx:manifest'];
  lines.push(`v=1 mode=focused budget=${CONTEXT_BUDGET_BYTES} total_bytes=${totalBytes}`);
  for (const e of entries) {
    if (e.external) {
      lines.push(`doc=${e.doc} path=${e.path} v=${e.version} decl=${e.declared.join(',') || '-'} sections=${e.included.join(',') || '-'} omitted=- doc_hash=${e.docHash} slice_hash=${e.sliceHash} bytes=${e.bytes} external=true`);
      continue;
    }
    lines.push(
      `doc=${e.doc} path=${e.path} v=${e.version} decl=${e.declared.join(',') || '-'} ` +
      `sections=${e.included.join(',') || '-'} omitted=${e.omitted.join(',') || '-'} ` +
      `doc_hash=${e.docHash} slice_hash=${e.sliceHash} bytes=${e.bytes}`,
    );
  }
  lines.push('-->');
  return lines.join('\n');
}

export function parseCompactManifest(region: string): ParsedCompactManifest {
  const m = region.match(/<!--\s*ctx:manifest\s*\n([\s\S]*?)-->/);
  if (!m) return { present: false, meta: null, entries: [], raw: '' };
  const raw = m[0];
  const lines = m[1].split('\n').map((l) => l.trim()).filter(Boolean);
  let meta: ParsedCompactManifest['meta'] = null;
  const entries: ParsedCompactManifest['entries'] = [];
  for (const line of lines) {
    const fields: Record<string, string> = {};
    for (const part of line.split(/\s+(?=[a-z_]+=)/)) {
      const idx = part.indexOf('=');
      if (idx > 0) fields[part.slice(0, idx)] = part.slice(idx + 1);
    }
    if (fields.v && fields.mode) {
      meta = {
        v: fields.v,
        mode: fields.mode,
        budget: Number(fields.budget || 0),
        totalBytes: Number(fields.total_bytes || 0),
        complete: fields.complete ? fields.complete === 'true' : true,
        scope: fields.scope || fields.scope_source || '',
      };
      continue;
    }
    if (fields.doc) {
      const splitList = (v: string | undefined): string[] => {
        if (!v || v === '-') return [];
        return v.split(',').map((x) => x.trim()).filter(Boolean);
      };
      entries.push({
        doc: fields.doc,
        path: fields.path || '',
        version: fields.v || '',
        declared: splitList(fields.decl),
        included: splitList(fields.sections),
        omitted: splitList(fields.omitted),
        docHash: fields.doc_hash || '',
        sliceHash: fields.slice_hash || '',
        bytes: Number(fields.bytes || 0),
      });
    }
  }
  return { present: true, meta, entries, raw };
}
