import { colIndex, idFullRegex } from './contracts';
import type { Doc } from './doc-model';
import type { DocTable } from './types';

export function colAny(headers: string[], names: string[]): number {
  for (const n of names) {
    const i = colIndex(headers, n);
    if (i >= 0) return i;
  }
  return -1;
}

export function isBlankOrDash(s: unknown): boolean {
  const t = String(s ?? '').trim();
  return t === '' || t === '—' || t === '—' || t.toLowerCase() === 'n/a';
}

export function isPlaceholderText(s: unknown): boolean {
  const t = String(s ?? '').trim();
  return /<[A-Za-z一-龥][^>]*>/.test(t) || /_{2,}/.test(t) || t === '' || t === '—' || t === '待填写' || t === '待填';
}

export function nonAllDashRows(t: DocTable) {
  return t.rows.filter(r => r.cells.some(c => c.trim() !== '' && c.trim() !== '—'));
}

export function sectionHasRealContent(inner: string): boolean {
  const noComments = inner.replace(/<!--[\s\S]*?-->/g, '');
  const lines = noComments.split('\n').map(l => {
    if (/^\s*\|[\s:\-|]+\|\s*$/.test(l)) return ''; // table separator
    return l.replace(/^#{1,6}\s+/, '').replace(/^\s*[-*]\s+/, '').replace(/^\s*\d+\.\s+/, '').trim();
  }).filter(Boolean);
  if (lines.length === 0) return false;
  const compact = lines.join(' ').replace(/[\s|—\-:：*`>]/g, '');
  return compact.length > 0;
}

export function isNoOpenQuestionText(raw: string): boolean {
  const q = String(raw || '').trim().replace(/[。.!！\s]+$/g, '').replace(/\s+/g, ' ');
  if (!q || q === '无' || q === '—' || q === '-' || q === '暂无' || q === '无问题' || q === '无开放问题') return true;
  // Explicit parenthesized note affirming completion of clarification (never exempt notes containing pending phrases)
  if (/^无[（(][^）)]*[)）]$/.test(q) && /(已全部?确认|均已确认|已关闭|已解决|全部澄清|无待确认|无待决策)/.test(q) && !/待确认|待决策|待定/.test(q)) return true;
  return false;
}

export function getOpenQuestionIssues(ctx: any, doc: Doc): string[] {
  const issues: string[] = [];
  for (const t of doc.tables) {
    if (colIndex(t.headers, '问题') < 0) continue;
    const qi = colIndex(t.headers, '问题');
    const si = colIndex(t.headers, '状态');
    const ci = colIndex(t.headers, '结论');
    const ei = colIndex(t.headers, '例外编号');
    for (const r of nonAllDashRows(t)) {
      const q = (r.cells[qi] || '').trim();
      if (isNoOpenQuestionText(q) || isPlaceholderText(q)) continue;
      const status = si >= 0 ? (r.cells[si] || '').trim() : '';
      const concl = ci >= 0 ? (r.cells[ci] || '').trim() : '';
      const exCell = ei >= 0 ? (r.cells[ei] || '').trim() : '';
      const closed = /^(closed|已关闭)$/i.test(status) && concl && concl !== '—' && !isPlaceholderText(concl) && !/待确认|待定|未决|TBD/i.test(concl);
      let exOk = false;
      if (exCell && exCell !== '—') {
        const exIds = exCell.split(/[\s、，,]+/).map(s => s.trim()).filter(Boolean);
        if (exIds.length > 0 && exIds.every(id => ctx.isExceptionValidFn(id, true).ok)) exOk = true;
      }
      if (!closed && !exOk) {
        issues.push(`开放问题未闭环且无 allow_effective 有效例外：${q.slice(0, 40)}（状态=${status || '缺列'}，结论=${concl || '空'}）`);
      }
    }
  }
  return issues;
}

export function proseTextNodes(doc: Doc): Array<{ text: string; line: number; col: number }> {
  // Non-table text nodes (exclude table cell nodes so table IDs aren't double-counted with prose scan)
  const tableRanges = doc.tables.map(t => ({ s: t.startOffset, e: t.endOffset }));
  const out: Array<{ text: string; line: number; col: number }> = [];
  for (const tn of doc.parsed.texts) {
    if (tn.kind !== 'text') continue;
    if (tableRanges.some(r => tn.offset >= r.s && tn.offset <= r.e)) continue;
    out.push({ text: tn.text, line: tn.line, col: tn.col });
  }
  return out;
}

export function docHashEq(a: string, b: string): boolean {
  const clean = (x: string) => String(x || '').replace(/^sha256:/i, '').trim().toLowerCase();
  return !!clean(a) && clean(a) === clean(b);
}
