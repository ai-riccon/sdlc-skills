import { colIndex, expandRangeTokens } from '../contracts';
import { Doc, RepoContext, extractStructuredDefs, originalRelPathOfArchived } from '../doc-model';
import type { DocTable } from '../types';

export interface StructuredRef {
  doc: Doc;
  target: Doc;
  token: string;
  kind: 'id' | 'path' | 'release';
  source: string;
  line: number;
}

export interface ReferenceGraph {
  activeDocs: Doc[];
  refs: StructuredRef[];
  refsByDoc: Map<Doc, StructuredRef[]>;
  resolveRefCell(raw: string): Doc[];
  resolveDocumentRefCell(raw: string): Doc[];
  resolveToken(token: string): Doc | null;
  resolvePath(p: string): Doc | null;
}

const TOKEN_RE = /(?<![A-Za-z0-9-])((?:PRD|MOD|FEAT|FR|BR|GBR|AC|IF|MSG|TD|ADR|API|DB|UIUX|TASK|TP|TC|TR|BUG|CR|INC|SEC|REVIEW|ITER)-[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)(?![A-Za-z0-9-])/g;
const RELEASE_RE = /(?<![A-Za-z0-9._-])(v\d+\.\d+(?:\.\d+)?)(?![A-Za-z0-9._-])/gi;
const DOC_PATH_RE = /(docs\/[A-Za-z0-9_.\-\/]+?\.md)(?=$|[^A-Za-z0-9_.\-\/])/gi;
const FM_SKIP_KEYS = new Set([
  'code', 'template_version', 'version', 'title', 'doc_type', '变更来源', '替代文档',
  '原文档版本', '被测版本', 'write_scope', 'doc_scope', 'allowed_commands', 'denied_actions', 'environment',
]);
const TABLE_SKIP_COL_RE = /(?:证据|说明|备注|依据|影响|结论|验证|自检|遗留|风险|日期|修改人|变更记录|建议|问题)/;

function normRelPath(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
}

function cellText(v: unknown): string {
  return String(v ?? '').replace(/`/g, '').trim();
}

function pushUniqueDoc(map: Map<string, Doc>, doc: Doc): void {
  const key = normRelPath(doc.relPath);
  if (!map.has(key)) map.set(key, doc);
}

function addDocList(list: Doc[], doc: Doc): void {
  if (!list.some((d) => normRelPath(d.relPath) === normRelPath(doc.relPath))) list.push(doc);
}

function walkFrontmatterValues(value: unknown, visit: (s: string) => void): void {
  if (typeof value === 'string') {
    visit(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walkFrontmatterValues(item, visit);
    return;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) walkFrontmatterValues(v, visit);
  }
}

function isSkippedColumn(header: string): boolean {
  const h = String(header || '').replace(/[（(].*$/, '').trim();
  return TABLE_SKIP_COL_RE.test(h);
}

function extractTextRefs(text: string): { tokens: string[]; paths: string[]; releases: string[] } {
  const s = String(text || '').replace(/`/g, '');
  const tokens = new Set<string>();
  const releases = new Set<string>();
  const paths = new Set<string>();
  for (const m of s.matchAll(TOKEN_RE)) {
    const tok = m[1].replace(/[-,.;；、，)\]]+$/, '');
    if (tok) tokens.add(tok);
  }
  for (const tok of expandRangeTokens(s)) {
    if (/^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/i.test(tok)) tokens.add(tok);
  }
  for (const m of s.matchAll(RELEASE_RE)) releases.add(m[1]);
  for (const m of s.matchAll(DOC_PATH_RE)) paths.add(normRelPath(m[1]));
  return { tokens: Array.from(tokens), paths: Array.from(paths), releases: Array.from(releases) };
}

export function extractDocPaths(text: string): string[] {
  return extractTextRefs(text).paths;
}

export function extractReferenceCandidates(text: string): { tokens: string[]; paths: string[]; releases: string[] } {
  return extractTextRefs(text);
}

export function getReferenceGraph(ctx: RepoContext): ReferenceGraph {
  const cache = (ctx as any).__referenceGraph as ReferenceGraph | undefined;
  if (cache) return cache;

  const activeDocs = ctx.docs.filter((d) => d && d.type && d.spec && !d.unrecognized);
  const activeByRel = new Map<string, Doc>();
  for (const d of activeDocs) activeByRel.set(normRelPath(d.relPath), d);

  const docCodeOwner = new Map<string, Doc>();
  const defOwner = new Map<string, Doc>();
  const pathOwner = new Map<string, Doc>();

  const addCode = (code: string, owner: Doc) => {
    const k = String(code || '').trim().toUpperCase();
    if (!k) return;
    if (!docCodeOwner.has(k)) docCodeOwner.set(k, owner);
  };
  const addDef = (id: string, owner: Doc) => {
    const k = String(id || '').trim().toUpperCase();
    if (!k) return;
    if (!defOwner.has(k)) defOwner.set(k, owner);
  };
  const addPath = (p: string, owner: Doc) => {
    const k = normRelPath(p);
    if (!k) return;
    if (!pathOwner.has(k)) pathOwner.set(k, owner);
  };

  for (const d of activeDocs) {
    if (d.code) addCode(d.code, d);
    for (const def of extractStructuredDefs(d)) addDef(def.id, d);
    addPath(d.relPath, d);
  }
  for (const [id, occs] of ctx.rowDefs.entries()) {
    for (const occ of occs) {
      if (occ.doc && occ.doc.type && !occ.doc.unrecognized) addDef(id, occ.doc);
    }
  }
  for (const a of ctx.archivedDocs) {
    if (!a || !a.type) continue;
    const replacement = a.code
      ? activeDocs.find((d) => d.type === a.type && d.code === a.code) || null
      : null;
    const owner = replacement || a;
    if (a.code) addCode(a.code, owner);
    for (const def of extractStructuredDefs(a)) addDef(def.id, owner);
    addPath(a.relPath, owner);
    addPath(originalRelPathOfArchived(a.relPath), owner);
  }

  const resolveToken = (token: string): Doc | null => {
    const k = String(token || '').trim().replace(/[-,.;；、，)\]]+$/, '').toUpperCase();
    if (!k) return null;
    return docCodeOwner.get(k) || defOwner.get(k) || null;
  };
  const resolvePath = (p: string): Doc | null => {
    const k = normRelPath(p);
    if (!k) return null;
    return pathOwner.get(k) || null;
  };
  const collectRefs = (raw: string, includeVersion: boolean): Array<{ token: string; kind: 'id' | 'path' | 'release'; target: Doc }> => {
    const { tokens, paths, releases } = extractTextRefs(raw);
    const out: Array<{ token: string; kind: 'id' | 'path' | 'release'; target: Doc }> = [];
    for (const tok of tokens) {
      const target = resolveToken(tok);
      if (target) out.push({ token: tok, kind: 'id', target });
    }
    if (includeVersion) {
      for (const rel of releases) {
        const k = rel.trim().toUpperCase();
        const target = docCodeOwner.get(k);
        if (target && target.type === 'RELEASE') out.push({ token: rel, kind: 'release', target });
      }
    }
    for (const p of paths) {
      const target = resolvePath(p);
      if (target) out.push({ token: p, kind: 'path', target });
    }
    return out;
  };

  const resolveRefCell = (raw: string): Doc[] => {
    const out: Doc[] = [];
    for (const r of collectRefs(raw, true)) addDocList(out, r.target);
    return out;
  };
  const resolveDocumentRefCell = (raw: string): Doc[] => {
    const out: Doc[] = [];
    const { tokens, paths, releases } = extractTextRefs(raw);
    for (const tok of tokens) {
      const target = docCodeOwner.get(tok.trim().toUpperCase());
      if (target) addDocList(out, target);
    }
    for (const rel of releases) {
      const target = docCodeOwner.get(rel.trim().toUpperCase());
      if (target && target.type === 'RELEASE') addDocList(out, target);
    }
    for (const p of paths) {
      const target = resolvePath(p);
      if (target) addDocList(out, target);
    }
    return out;
  };

  const refs: StructuredRef[] = [];
  const refsByDoc = new Map<Doc, StructuredRef[]>();
  const addRef = (doc: Doc, target: Doc, token: string, kind: 'id' | 'path' | 'release', source: string, line: number) => {
    if (doc === target) return;
    if (normRelPath(doc.relPath) === normRelPath(target.relPath)) return;
    const ref: StructuredRef = { doc, target, token, kind, source, line };
    refs.push(ref);
    if (!refsByDoc.has(doc)) refsByDoc.set(doc, []);
    refsByDoc.get(doc)!.push(ref);
  };

  for (const d of activeDocs) {
    if (d.type === 'CR' || d.type === 'REVIEW') continue;
    const fm = d.frontmatter || {};
    for (const [key, val] of Object.entries(fm)) {
      if (FM_SKIP_KEYS.has(key)) continue;
      const line = d.lineOfKey(key);
      walkFrontmatterValues(val, (text) => {
        for (const r of collectRefs(text, true)) addRef(d, r.target, r.token, r.kind, `frontmatter:${key}`, line);
      });
    }
    for (const t of d.tables) {
      for (const r of collectTableRefs(d, t)) {
        addRef(d, r.target, r.token, r.kind, `table:${t.anchor || t.section || 'table'}`, r.line);
      }
    }
  }

  const graph: ReferenceGraph = {
    activeDocs,
    refs,
    refsByDoc,
    resolveRefCell,
    resolveDocumentRefCell,
    resolveToken,
    resolvePath,
  };
  (ctx as any).__referenceGraph = graph;
  return graph;

  function collectTableRefs(doc: Doc, table: DocTable): Array<{ target: Doc; token: string; kind: 'id' | 'path' | 'release'; line: number }> {
    const out: Array<{ target: Doc; token: string; kind: 'id' | 'path' | 'release'; line: number }> = [];
    const cols: number[] = [];
    for (let i = 0; i < table.headers.length; i++) {
      const h = String(table.headers[i] || '').replace(/[（(].*$/, '').trim();
      if (isSkippedColumn(h)) continue;
      cols.push(i);
    }
    if (cols.length === 0) return out;
    for (const r of table.rows) {
      for (const ci of cols) {
        const text = cellText(r.cells[ci]);
        if (!text) continue;
        for (const ref of collectRefs(text, true)) {
          out.push({ target: ref.target, token: ref.token, kind: ref.kind, line: r.line });
        }
      }
    }
    return out;
  }
}

export function refLabel(doc: Doc): string {
  return doc.code || doc.relPath;
}
