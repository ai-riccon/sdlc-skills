import metaJson from '../../../contracts/meta.json';
import idPatternsJson from '../../../contracts/conventions/id-patterns.json';
import apiContractJson from '../../../contracts/api/contract.json';
import uiuxJson from '../../../contracts/uiux/states.json';
import dbJson from '../../../contracts/db/database.json';
import reqLayeringJson from '../../../contracts/conventions/req-layering.json';
import secretsJson from '../../../contracts/security/secrets.json';
import p0Json from '../../../contracts/security/p0-overrides.json';
import phasesJson from '../../../contracts/workflow/phases.json';
import readabilityJson from '../../../contracts/readability/standard.json';
import matrixJson from '../../../contracts/docs/matrix.json';
import rulesJson from '../../../contracts/rules.json';
import typesJson from '../../../contracts/docs/types.json';

export const META = metaJson;
export const ID_PATTERNS: Record<string, string> = idPatternsJson as Record<string, string>;
export const API_CONTRACT = apiContractJson;
export const UIUX = uiuxJson;
export const DB_CONTRACT = dbJson;
export const REQ_LAYERING = reqLayeringJson;
export const SECRETS = secretsJson;
export const P0_POLICY = p0Json;
export const PHASES = phasesJson as any;
export const READABILITY = readabilityJson as any;
export const MATRIX_CONTRACT = matrixJson;
export const RULES: any[] = [...((rulesJson as any).rules || [])];
export const DOC_TYPES: Record<string, any> = (typesJson as any).types;
export const DOC_TYPES_META = typesJson as any;
export const FUZZY_WORDS: string[] = DOC_TYPES_META.fuzzyWords;
export const HTML_TAGS: string[] = DOC_TYPES_META.htmlTagAllowlist;

export const RULE_MAP = new Map<string, any>(RULES.map((r: any) => [r.id, r]));

export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];

export function idRegexSource(kind: string): string {
  const p = ID_PATTERNS[kind];
  if (!p) throw new Error(`Unknown id pattern kind: ${kind}`);
  return p;
}

export function idFullRegex(kind: string): RegExp {
  return new RegExp(`^(?:${idRegexSource(kind)})$`);
}

export function matchesIdKind(value: string, kind: string): boolean {
  return idFullRegex(kind).test(value.trim());
}

// Infer canonical ID kind from its leading prefix (supports multi-char prefixes)
const PREFIX_TO_KIND: Array<[string, string]> = [
  ['PRD-', 'PRD'], ['MOD-', 'MOD'], ['FEAT-', 'FEAT'], ['FR-', 'FR'], ['BR-', 'BR'], ['GBR-', 'GBR'],
  ['AC-', 'AC'], ['IF-', 'IF'], ['MSG-', 'MSG'], ['TD-', 'TD'], ['ADR-', 'ADR'], ['API-', 'API'],
  ['DB-', 'DB'], ['UIUX-', 'UIUX'], ['TASK-', 'TASK'], ['TP-', 'TP'], ['TC-', 'TC'], ['TR-', 'TR'],
  ['BUG-', 'BUG'], ['CR-', 'CR'], ['INC-', 'INCIDENT'], ['SEC-', 'SECURITY'], ['REVIEW-', 'REVIEW']
];

export function kindByPrefix(token: string): string | null {
  for (const [prefix, kind] of PREFIX_TO_KIND) {
    if (token.startsWith(prefix)) return kind;
  }
  return null;
}

// Normalize header cell matching: exact or prefix followed by full/half-width parenthesis
export function colIndex(headers: string[], name: string): number {
  const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
  const target = clean(name);
  for (let i = 0; i < headers.length; i++) {
    const h = clean(headers[i]);
    if (h === target || h.startsWith(target + '（') || h.startsWith(target + '(')) return i;
  }
  return -1;
}

export function prefixForKind(kind: string): string {
  const map: Record<string, string> = {
    PRD: 'PRD-', MOD: 'MOD-', FEAT: 'FEAT-', FR: 'FR-', BR: 'BR-', GBR: 'GBR-', AC: 'AC-', IF: 'IF-', MSG: 'MSG-',
    TD: 'TD-', ADR: 'ADR-', API: 'API-', DB: 'DB-', UIUX: 'UIUX-', TASK: 'TASK-', TP: 'TP-', TC: 'TC-', TR: 'TR-',
    BUG: 'BUG-', CR: 'CR-', INCIDENT: 'INC-', SECURITY: 'SEC-', REVIEW: 'REVIEW-'
  };
  return map[kind] || kind + '-';
}

// Extract canonical ID tokens from text for a specific kind (or array of kinds)
export function extractIds(text: unknown, kinds: string[] | string): string[] {
  const kindList = Array.isArray(kinds) ? kinds : [kinds];
  const found: string[] = [];
  const s = String(text ?? '');
  for (const k of kindList) {
    const loose = new RegExp(`(?<![A-Za-z0-9-])(${prefixForKind(k)}[A-Za-z0-9-]*)(?![A-Za-z0-9-])`, 'g');
    for (const m of s.matchAll(loose)) {
      const tok = m[1].replace(/[-~]+$/, '');
      if (matchesIdKind(tok, k)) found.push(tok);
    }
  }
  return Array.from(new Set(found));
}

// Expand shorthand ranges like AC-AUTH-01-01~03 and lists like API-CARD-001/002 into canonical ID tokens
export function expandRangeTokens(cell: string, expectedKind?: string): string[] {
  const out: string[] = [];
  const s = String(cell || '').replace(/`/g, '').trim();
  if (!s || s === '—' || s === '无') return out;

  const rangeRe = /([A-Z]+-[A-Za-z0-9-]*?)(\d+)(?:~|～|至)(\d+)(?![0-9])/g;
  for (const m of s.matchAll(rangeRe)) {
    const base = m[1];
    const start = parseInt(m[2], 10);
    const end = parseInt(m[3], 10);
    const width = m[2].length;
    if (end >= start && end - start <= 500) {
      for (let i = start; i <= end; i++) {
        const cand = `${base}${String(i).padStart(width, '0')}`;
        const kind = kindByPrefix(cand) || expectedKind || 'FR';
        if (matchesIdKind(cand, kind)) out.push(cand);
      }
    }
  }

  const slashRe = /([A-Z]+-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*?)(\d+)((?:\/\d+)+)/g;
  for (const m of s.matchAll(slashRe)) {
    const prefix = m[1] + m[2];
    const prefixPre = m[1];
    const lastSegStart = prefixPre.lastIndexOf('-');
    const head = prefixPre.slice(0, lastSegStart + 1);
    for (const tail of m[3].split('/').filter(Boolean)) out.push(head + tail);
    out.push(prefix);
  }

  const loose = /(?<![A-Za-z0-9-])([A-Z]{2,6}-[A-Za-z0-9-]+)(?![A-Za-z0-9-]|\.\d)/g;
  for (const m of s.matchAll(loose)) {
    const raw = m[1].replace(/[-~]+$/, '');
    if (kindByPrefix(raw)) out.push(raw);
  }
  return Array.from(new Set(out));
}
