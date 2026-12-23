import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { DocTable, SectionNode, TableRow } from './types';
import { HTML_TAGS, colIndex } from './contracts';

const parser = unified().use(remarkParse).use(remarkGfm, { singleTilde: false }) as any;

export function parseAst(markdown: string): any {
  return parser.parse(markdown);
}

export function plainText(node: any): string {
  if (!node) return '';
  if (typeof node.value === 'string') {
    if (node.type === 'html' && node.value.trim().startsWith('<!--')) return '';
    return node.value;
  }
  if (Array.isArray(node.children)) return node.children.map(plainText).join('');
  return '';
}

export function cellText(cellNode: any): string {
  return plainText(cellNode).replace(/\s+/g, ' ').trim();
}

export interface ParsedBody {
  ast: any;
  h2: SectionNode[];
  allHeadings: Array<{ title: string; level: number; startOffset: number; endOffset: number; line: number }>;
  tables: DocTable[];
  anchors: Array<{ id: string; offset: number; line: number }>;
  texts: Array<{ text: string; kind: 'text' | 'inlineCode' | 'code'; line: number; col: number; offset: number }>;
  comments: Array<{ value: string; offset: number; endOffset: number; line: number }>;
}

export function analyzeBody(body: string, bodyOffsetLine = 0): ParsedBody {
  const ast = parseAst(body);
  const children: any[] = ast.children || [];

  // Gather HTML comments for table anchors
  const anchors: ParsedBody['anchors'] = [];
  const comments: ParsedBody['comments'] = [];
  const allHeadings: ParsedBody['allHeadings'] = [];
  const tablesRaw: Array<{ node: any; index: number }> = [];
  const texts: ParsedBody['texts'] = [];

  children.forEach((node: any, index: number) => {
    if (node.type === 'html' && typeof node.value === 'string' && node.value.trim().startsWith('<!--')) {
      comments.push({ value: node.value, offset: node.position.start.offset, endOffset: node.position.end.offset, line: node.position.start.line + bodyOffsetLine });
      const m = node.value.match(/<!--\s*table:([A-Za-z0-9_-]+)\s*-->/);
      if (m) anchors.push({ id: m[1], offset: node.position.start.offset, line: node.position.start.line + bodyOffsetLine });
    }
    if (node.type === 'heading') {
      const title = plainText(node).trim();
      allHeadings.push({ title, level: node.depth, startOffset: node.position.start.offset, endOffset: node.position.end.offset, line: node.position.start.line + bodyOffsetLine });
    }
    if (node.type === 'table') {
      tablesRaw.push({ node, index });
    }
  });

  // Extract text/inlineCode/code nodes everywhere (skipping html comment nodes)
  function walk(n: any) {
    if (!n) return;
    if (n.type === 'text') texts.push({ text: n.value, kind: 'text', line: n.position.start.line + bodyOffsetLine, col: n.position.start.column, offset: n.position.start.offset });
    if (n.type === 'inlineCode') texts.push({ text: n.value, kind: 'inlineCode', line: n.position.start.line + bodyOffsetLine, col: n.position.start.column, offset: n.position.start.offset });
    if (n.type === 'code') {
      const info: string = String(n.lang || '') + ' ' + String(n.meta || '');
      if (!/\barchive\b/.test(info)) {
        texts.push({ text: n.value, kind: 'code', line: n.position.start.line + bodyOffsetLine, col: n.position.start.column, offset: n.position.start.offset });
      }
    }
    if (Array.isArray(n.children)) for (const c of n.children) walk(c);
  }
  walk(ast);

  // Build H2 sections with slice bounds
  const h2Headings = allHeadings.filter(h => h.level === 2);
  const h2: SectionNode[] = h2Headings.map((h, idx) => {
    const endOffset = idx + 1 < h2Headings.length ? h2Headings[idx + 1].startOffset : body.length;
    // start of content after heading line
    const afterHeading = body.slice(h.startOffset, h.endOffset);
    let bodyStartOffset = h.endOffset;
    if (body.slice(h.endOffset, h.endOffset + 2) === '\r\n') bodyStartOffset = h.endOffset + 2;
    else if (body[h.endOffset] === '\n') bodyStartOffset = h.endOffset + 1;
    return {
      title: h.title,
      rawTitle: body.slice(h.startOffset, h.endOffset),
      level: 2,
      startLine: h.line,
      startOffset: h.startOffset,
      bodyStartOffset,
      endOffset,
      inner: body.slice(bodyStartOffset, endOffset)
    };
  });

  // Map each anchor to next table node (within reasonable distance and before next H2/H3 unless caption)
  const tableAnchorMap = new Map<number, string>();
  for (const a of anchors) {
    for (const tr of tablesRaw) {
      const tStart = tr.node.position.start.offset;
      if (tStart >= a.offset) {
        const between = body.slice(a.offset, tStart);
        if (between.length < 1200 && !/\n##\s/.test(between)) {
          // assign anchor to table if not already claimed by an earlier closer anchor
          if (!tableAnchorMap.has(tr.index)) tableAnchorMap.set(tr.index, a.id);
        }
        break;
      }
    }
  }

  function sectionForOffset(offset: number): string {
    let current = '';
    for (const s of h2) {
      if (s.startOffset <= offset) current = s.title;
      else break;
    }
    return current;
  }

  function subSectionForOffset(offset: number, secTitle: string): string {
    const sec = h2.find(s => s.title === secTitle);
    const limit = sec ? sec.startOffset : 0;
    let current = '';
    for (const hd of allHeadings) {
      if (hd.startOffset >= limit && hd.startOffset < offset && hd.level >= 3) current = hd.title;
    }
    return current;
  }

  const tables: DocTable[] = tablesRaw.map(({ node, index }) => {
    const startOffset = node.position.start.offset;
    const rows: TableRow[] = (node.children || []).slice(1).map((rowNode: any) => ({
      cells: (rowNode.children || []).map(cellText),
      line: rowNode.position.start.line + bodyOffsetLine,
      raw: body.slice(rowNode.position.start.offset, rowNode.position.end.offset)
    }));
    const secTitle = sectionForOffset(startOffset);
    return {
      headers: (node.children?.[0]?.children || []).map(cellText),
      rows,
      section: secTitle,
      subSection: subSectionForOffset(startOffset, secTitle),
      anchor: tableAnchorMap.get(index) ?? null,
      startLine: node.position.start.line + bodyOffsetLine,
      startOffset,
      endOffset: node.position.end.offset,
      raw: body.slice(startOffset, node.position.end.offset)
    };
  });

  return { ast, h2, allHeadings, tables, anchors, texts, comments };
}

export function findTables(doc: { tables: DocTable[] }, opts: { section?: string; anchor?: string; requiredColumns?: string[]; column?: string }): DocTable[] {
  return doc.tables.filter(t => {
    if (opts.section !== undefined && t.section !== opts.section) return false;
    if (opts.anchor) {
      // Include anchored table AND sibling tables in same section that share key columns (anti-hide rule)
      if (t.anchor === opts.anchor.replace(/^table:/, '')) return true;
      if (opts.requiredColumns && opts.requiredColumns.length > 0 && t.section === opts.section) {
        const matched = opts.requiredColumns.filter(c => colIndex(t.headers, c) >= 0).length;
        if (matched >= Math.min(2, opts.requiredColumns.length) && matched === opts.requiredColumns.length) return true;
      }
      return false;
    }
    if (opts.requiredColumns && !opts.requiredColumns.every(c => colIndex(t.headers, c) >= 0)) return false;
    if (opts.column && colIndex(t.headers, opts.column) < 0) return false;
    return true;
  });
}

export function kvFromTables(tables: DocTable[], sectionFilter?: (sec: string) => boolean): Record<string, string> {
  const kv: Record<string, string> = {};
  for (const t of tables) {
    if (sectionFilter && !sectionFilter(t.section)) continue;
    const ki = t.headers.findIndex(h => h === '项' || h === '字段');
    const vi = t.headers.findIndex(h => h === '内容');
    if (ki >= 0 && vi >= 0) {
      for (const r of t.rows) {
        const k = (r.cells[ki] || '').trim();
        if (k) kv[k] = (r.cells[vi] || '').trim();
      }
    }
  }
  return kv;
}

// Extract slice for numeric section selector like "4", "5.2" or "*" (full body)
export function extractSectionBySelector(body: string, selector: string): string | null {
  const parsed = analyzeBody(body, 0);
  if (selector === '*' || selector === '全文') {
    // Exclude H1 + summary lines: return from first H2 onward (or body after summary)
    const firstH2 = parsed.h2[0];
    return (firstH2 ? body.slice(firstH2.startOffset) : body).trim();
  }
  const headings = parsed.allHeadings.filter(h => {
    if (h.level < 2 || h.level > 4) return false;
    const m = h.title.match(/^(\d+(?:\.\d+)*)(?:[\.、\s]|$)/);
    if (m && m[1] === selector) return true;
    // selector "4" may also appear as "4." handled above; never prefix-match "4" to "4.1"
    return false;
  });
  if (headings.length === 0) return null;
  const h = headings[0];
  let end = body.length;
  for (const next of parsed.allHeadings) {
    if (next.startOffset > h.startOffset && next.level <= h.level) {
      end = next.startOffset;
      break;
    }
  }
  // Return from end of heading line so heading title duplication is controlled, include subheadings
  let startContent = h.endOffset;
  if (body.slice(h.endOffset, h.endOffset + 2) === '\r\n') startContent += 2;
  else if (body[h.endOffset] === '\n') startContent += 1;
  const sub = body.slice(h.startOffset, h.endOffset) + '\n' + body.slice(startContent, end).trim();
  return sub.trim();
}

export function filterMarkdownRowsByIds(slice: string, idTokens: string[]): string {
  if (!idTokens.length) return slice;
  const lines = slice.split('\n');
  const out: string[] = [];
  let inTable = false;
  let headerCount = 0;
  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (!inTable) { inTable = true; headerCount = 0; }
      headerCount++;
      if (headerCount <= 2) { out.push(line); continue; }
      if (idTokens.some(tok => line.includes(tok))) out.push(line);
      continue;
    }
    inTable = false;
    headerCount = 0;
    out.push(line);
  }
  return out.join('\n');
}

export function isHtmlTagPlaceholderInner(inner: string): boolean {
  const m = inner.trim().match(/^(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s+[^>]*)?$/);
  if (!m) return false;
  return HTML_TAGS.includes(m[2].toLowerCase());
}
