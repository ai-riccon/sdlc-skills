import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { DocTable, SectionNode, TableRow } from './types';
import { colIndex } from './contracts';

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
  h2: SectionNode[];
  allHeadings: Array<{ title: string; level: number; startOffset: number; endOffset: number; line: number }>;
  tables: DocTable[];
  texts: Array<{ text: string; kind: 'text' | 'inlineCode' | 'code'; line: number; col: number; offset: number }>;
}

export function analyzeBody(body: string, bodyOffsetLine = 0): ParsedBody {
  const ast = parseAst(body);
  const children: any[] = ast.children || [];

  const anchors: Array<{ id: string; offset: number; line: number }> = [];
  const allHeadings: ParsedBody['allHeadings'] = [];
  const tablesRaw: Array<{ node: any; index: number }> = [];
  const texts: ParsedBody['texts'] = [];

  children.forEach((node: any, index: number) => {
    if (node.type === 'html' && typeof node.value === 'string' && node.value.trim().startsWith('<!--')) {
      const m = node.value.match(/<!--\s*table:([A-Za-z0-9_-]+)\s*-->/);
      if (m) anchors.push({ id: m[1], offset: node.position.start.offset, line: node.position.start.line + bodyOffsetLine });
    }
    if (node.type === 'heading') {
      const title = plainText(node).trim();
      allHeadings.push({ title, level: node.depth, startOffset: node.position.start.offset, endOffset: node.position.end.offset, line: node.position.start.line + bodyOffsetLine });
    }
    if (node.type === 'table') tablesRaw.push({ node, index });
  });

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

  const h2Headings = allHeadings.filter(h => h.level === 2);
  const h2: SectionNode[] = h2Headings.map((h, idx) => {
    const endOffset = idx + 1 < h2Headings.length ? h2Headings[idx + 1].startOffset : body.length;
    const rawTitle = body.slice(h.startOffset, h.endOffset);
    let bodyStartOffset = h.endOffset;
    if (body.slice(h.endOffset, h.endOffset + 2) === '\r\n') bodyStartOffset = h.endOffset + 2;
    else if (body[h.endOffset] === '\n') bodyStartOffset = h.endOffset + 1;
    return {
      title: h.title,
      rawTitle,
      level: 2,
      startLine: h.line,
      startOffset: h.startOffset,
      bodyStartOffset,
      endOffset,
      inner: body.slice(bodyStartOffset, endOffset)
    };
  });

  const tableAnchorMap = new Map<number, string>();
  for (const a of anchors) {
    for (const tr of tablesRaw) {
      const tStart = tr.node.position.start.offset;
      if (tStart >= a.offset) {
        const between = body.slice(a.offset, tStart);
        if (between.length < 1200 && !/\n##\s/.test(between)) {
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
      anchor: tableAnchorMap.get(index) ?? null,
      startLine: node.position.start.line + bodyOffsetLine,
      startOffset,
      endOffset: node.position.end.offset,
      raw: body.slice(startOffset, node.position.end.offset)
    };
  });

  return { h2, allHeadings, tables, texts };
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

export function extractSectionBySelector(body: string, selector: string): string | null {
  const parsed = analyzeBody(body, 0);
  if (selector === '*' || selector === '全文') {
    const firstH2 = parsed.h2[0];
    return (firstH2 ? body.slice(firstH2.startOffset) : body).trim();
  }
  const headings = parsed.allHeadings.filter(h => {
    if (h.level < 2 || h.level > 4) return false;
    const m = h.title.match(/^(\d+(?:\.\d+)*)(?:[\.、\s]|$)/);
    if (m && m[1] === selector) return true;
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
  let startContent = h.endOffset;
  if (body.slice(h.endOffset, h.endOffset + 2) === '\r\n') startContent += 2;
  else if (body[h.endOffset] === '\n') startContent += 1;
  const sub = body.slice(h.startOffset, h.endOffset) + '\n' + body.slice(startContent, end).trim();
  return sub.trim();
}

export { colIndex };
