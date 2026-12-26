import { colIndex } from './contracts';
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
  return t === '' || t === '—' || t === '-' || t === '/' || t === '无';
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
    if (/^\s*\|[\s:\-|]+\|\s*$/.test(l)) return '';
    return l.replace(/^#{1,6}\s+/, '').replace(/^\s*[-*]\s+/, '').replace(/^\s*\d+\.\s+/, '').trim();
  }).filter(Boolean);
  if (lines.length === 0) return false;
  const compact = lines.join(' ').replace(/[\s|—\-:：*`>]/g, '');
  return compact.length > 0;
}
