import metaJson from '../../../contracts/meta.json';
import idPatternsJson from '../../../contracts/conventions/id-patterns.json';
import statusMachinesJson from '../../../contracts/conventions/status-machines.json';
import apiContractJson from '../../../contracts/api/contract.json';
import uiuxJson from '../../../contracts/uiux/states.json';
import dbJson from '../../../contracts/db/database.json';
import reqLayeringJson from '../../../contracts/conventions/req-layering.json';
import secretsJson from '../../../contracts/security/secrets.json';
import p0Json from '../../../contracts/security/p0-overrides.json';
import rolesJson from '../../../contracts/roles/business-roles.json';
import permissionsJson from '../../../contracts/roles/permissions.json';
import phasesJson from '../../../contracts/workflow/phases.json';
import readabilityJson from '../../../contracts/readability/standard.json';
import reviewJson from '../../../contracts/review/review.json';
import matrixJson from '../../../contracts/docs/matrix.json';
import rulesJson from '../../../contracts/rules.json';
import typesJson from '../../../contracts/docs/types.json';

export const META = metaJson;
export const ID_PATTERNS: Record<string, string> = idPatternsJson as Record<string, string>;
export const STATUS = statusMachinesJson;
export const API_CONTRACT = apiContractJson;
export const UIUX = uiuxJson;
export const DB_CONTRACT = dbJson;
export const REQ_LAYERING = reqLayeringJson;
export const SECRETS = secretsJson;
export const P0_POLICY = p0Json;
export const ROLES_CONTRACT = rolesJson;
export const PERMISSIONS = permissionsJson as any;
export const PHASES = phasesJson as any;
export const READABILITY = readabilityJson as any;
export const REVIEW_CONTRACT = reviewJson as any;
export const MATRIX_CONTRACT = matrixJson;
export const RULES = rulesJson.rules;
export const RUBRICS = rulesJson.semanticRubrics;
export const DOC_TYPES: Record<string, any> = (typesJson as any).types;
export const DOC_TYPES_META = typesJson as any;
export const FUZZY_WORDS: string[] = DOC_TYPES_META.fuzzyWords;
export const HTML_TAGS: string[] = DOC_TYPES_META.htmlTagAllowlist;

export const RULE_MAP = new Map<string, any>([
  // 38 条机器规则电池基线优先；e2eRules 与 processRules（v3.0.0 新增登记）用于 --rules 过滤、
  // 退出码映射与规则元数据查询，避免「引擎发射但契约查不到」的漂移。
  ...RULES.map((r: any) => [r.id, r] as [string, any]),
  ...(((rulesJson as any).e2eRules || []) as any[]).map((r: any) => [r.id, r] as [string, any]),
  ...(((rulesJson as any).processRules || []) as any[]).map((r: any) => [r.id, r] as [string, any]),
]);

export const RULE_COUNTS = {
  battery: RULES.length,
  e2e: (((rulesJson as any).e2eRules || []) as any[]).length,
  process: (((rulesJson as any).processRules || []) as any[]).length,
  semantic: RUBRICS.length,
};

export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];

export function idRegexSource(kind: string): string {
  const p = ID_PATTERNS[kind];
  if (!p) throw new Error(`Unknown id pattern kind: ${kind}`);
  return p;
}

export function idFullRegex(kind: string): RegExp {
  return new RegExp(`^(?:${idRegexSource(kind)})$`);
}

export function idTokenRegex(kind: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9-])(${idRegexSource(kind)})(?![A-Za-z0-9-])`, 'g');
}

export function matchesIdKind(value: string, kind: string): boolean {
  return idFullRegex(kind).test(value.trim());
}

// Infer canonical ID kind from its leading prefix (supports multi-char prefixes)
const PREFIX_TO_KIND: Array<[string, string]> = [
  ['PRD-', 'PRD'], ['MOD-', 'MOD'], ['FEAT-', 'FEAT'], ['FR-', 'FR'], ['BR-', 'BR'], ['GBR-', 'GBR'],
  ['AC-', 'AC'], ['IF-', 'IF'], ['MSG-', 'MSG'], ['TD-', 'TD'], ['ADR-', 'ADR'], ['API-', 'API'],
  ['DB-', 'DB'], ['UIUX-', 'UIUX'], ['TASK-', 'TASK'], ['TP-', 'TP'], ['TC-', 'TC'], ['TR-', 'TR'],
  ['BUG-', 'BUG'], ['CR-', 'CR'], ['INC-', 'INCIDENT'], ['SEC-', 'SECURITY'], ['REVIEW-', 'REVIEW'], ['EX-', 'EXCEPTION']
];

export function kindByPrefix(token: string): string | null {
  for (const [prefix, kind] of PREFIX_TO_KIND) {
    if (token.startsWith(prefix)) return kind;
  }
  return null;
}

export const KNOWN_ID_PREFIXES = PREFIX_TO_KIND.map(([p]) => p);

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

export function asStringList(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(v => asStringList(v));
  if (typeof value === 'object') return [];
  const s = String(value).trim();
  if (!s || s === '—' || s === '无') return [];
  return [s];
}

// Extract canonical ID tokens from text for a specific kind (or array of kinds)
export function extractIds(text: unknown, kinds: string[] | string): string[] {
  const kindList = Array.isArray(kinds) ? kinds : [kinds];
  const found: string[] = [];
  const s = String(text ?? '');
  for (const k of kindList) {
    // loose token match to catch wrong-digit strings like AC-PAY-99-99, and also malformed digit segments
    const loose = new RegExp(`(?<![A-Za-z0-9-])(${prefixForKind(k)}[A-Za-z0-9-]*)(?![A-Za-z0-9-])`, 'g');
    for (const m of s.matchAll(loose)) {
      let tok = m[1].replace(/[-~]+$/, '');
      if (matchesIdKind(tok, k)) found.push(tok);
    }
  }
  return Array.from(new Set(found));
}

export function prefixForKind(kind: string): string {
  const map: Record<string, string> = {
    PRD: 'PRD-', MOD: 'MOD-', FEAT: 'FEAT-', FR: 'FR-', BR: 'BR-', GBR: 'GBR-', AC: 'AC-', IF: 'IF-', MSG: 'MSG-',
    TD: 'TD-', ADR: 'ADR-', API: 'API-', DB: 'DB-', UIUX: 'UIUX-', TASK: 'TASK-', TP: 'TP-', TC: 'TC-', TR: 'TR-',
    BUG: 'BUG-', CR: 'CR-', INCIDENT: 'INC-', SECURITY: 'SEC-', REVIEW: 'REVIEW-', EXCEPTION: 'EX-'
  };
  return map[kind] || kind + '-';
}

// Expand shorthand ranges like AC-AUTH-01-01~03 and lists like API-CARD-001/002 into canonical ID tokens
export function expandRangeTokens(cell: string, expectedKind?: string): string[] {
  const out: string[] = [];
  const s = String(cell || '').replace(/`/g, '').trim();
  if (!s || s === '—' || s === '无') return out;

  // Range expansion: FR-CARD-01-01~03 or TC-CARD-01-001~012
  const rangeRe = /([A-Z]+-[A-Za-z0-9-]*?)(\d+)(?:~|～|至)(\d+)(?![0-9])/g;
  for (const m of s.matchAll(rangeRe)) {
    const base = m[1];
    const start = parseInt(m[2], 10);
    const end = parseInt(m[3], 10);
    const width = m[2].length;
    if (end >= start && end - start <= 500) {
      for (let i = start; i <= end; i++) {
        const cand = `${base}${String(i).padStart(width, '0')}`;
        if (matchesIdKind(cand, kindByPrefix(cand) || expectedKind || 'FR') || idFullRegex(kindByPrefix(cand) || 'FR').test(cand)) out.push(cand);
      }
    }
  }

  // Slash-shorthand like API-CARD-001/002: expand numeric tail segments
  const slashRe = /([A-Z]+-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*?)(\d+)((?:\/\d+)+)/g;
  for (const m of s.matchAll(slashRe)) {
    const prefix = m[1] + m[2];
    const prefixPre = m[1];
    const lastSegStart = prefixPre.lastIndexOf('-');
    const head = prefixPre.slice(0, lastSegStart + 1);
    for (const tail of m[3].split('/').filter(Boolean)) {
      const cand = head + tail;
      out.push(cand);
    }
    out.push(head + m[2]);
  }

  // Remaining explicit tokens: match prefix-like chunks and strip trailing range markers
  const loose = /(?<![A-Za-z0-9-])([A-Z]{2,6}-[A-Za-z0-9-]+)(?![A-Za-z0-9-]|\.\d)/g;
  for (const m of s.matchAll(loose)) {
    const raw = m[1].replace(/[-~]+$/, '');
    if (kindByPrefix(raw)) out.push(raw);
  }
  return Array.from(new Set(out));
}
