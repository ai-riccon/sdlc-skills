import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {
  API_CONTRACT, DOC_TYPES, ID_PATTERNS, colIndex, expandRangeTokens, matchesIdKind
} from './contracts';
import { normalizeLfOnly, normalizeDocText, serializeFrontmatter, splitFrontmatter } from './normalize';
import { analyzeBody, ParsedBody, kvFromTables } from './markdown';
import type { DocTable } from './types';

export { computeContentHash } from './normalize';

export interface RowDefOccurrence {
  id: string;
  kind: string;
  doc: Doc;
  line: number;
}

export interface Doc {
  absPath: string;
  relPath: string;
  type: string | null;
  spec: any;
  unrecognized: boolean;
  raw: string;
  hasFrontmatter: boolean;
  frontmatter: Record<string, any>;
  frontmatterError: string | null;
  body: string;
  bodyOffsetLine: number;
  parsed: ParsedBody;
  h2: ParsedBody['h2'];
  h2Titles: string[];
  tables: DocTable[];
  fields: Record<string, any>;
  kv: Record<string, string>;
  code: string | null;
  version: string | null;
  lineOfKey(key: string): number;
}

export interface MatrixView {
  absPath: string;
  relPath: string;
  raw: string;
  parsed: ParsedBody;
}

export interface RepoContext {
  repoRoot: string;
  cwd: string;
  docs: Doc[];
  targetDocs: Doc[];
  archivedDocs: Doc[];
  explicitPathsGiven: boolean;
  missingPaths: string[];
  docsByCode: Map<string, Doc[]>;
  archivedByCode: Map<string, Doc[]>;
  rowDefs: Map<string, RowDefOccurrence[]>;
  validIds: Set<string>;
  errorCodes: Map<number, any>;
  matrixDoc: MatrixView | null;
  matrixShards: MatrixView[];
  readFile(absPath: string): string | null;
  exists(absPath: string): boolean;
}

const GOVERNED_ROOTS = [
  'docs/requirements/', 'docs/design/', 'docs/tasks/', 'docs/testing/',
  'docs/project/', 'docs/operations/', 'docs/00-governance/changes/', 'docs/00-governance/reviews/'
];
const SKIP_SEGMENTS = new Set(['.git', 'node_modules', '.sdlc', '.sdlc-backup', '.mcp-cache', '.archive']);

const TYPE_ORDER = [
  'PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'DELIVERY', 'TASKLIST', 'TASK',
  'TP', 'TC', 'TR', 'BUG', 'ITER', 'RELEASE', 'RUNBOOK', 'INCIDENT', 'SECURITY', 'CR', 'REVIEW'
];

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export function normalizeAbs(p: string): string {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

export function isExemptExactPath(relPath: string): boolean {
  return toPosix(relPath).toLowerCase() === 'docs/readme.md';
}

export function isGovernedRelPath(relPath: string): boolean {
  const rel = toPosix(relPath).toLowerCase();
  return GOVERNED_ROOTS.some(r => rel.startsWith(r));
}

function walkMd(dir: string, out: string[], skipSpecialDirs: boolean): void {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const e of entries) {
    if (SKIP_SEGMENTS.has(e.name)) continue;
    if (skipSpecialDirs && (e.name === 'templates' || e.name === 'standards')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkMd(full, out, skipSpecialDirs);
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(path.resolve(full));
  }
}

const CODE_PREFIX_TO_TYPE: Array<[string, string]> = [
  ['PRD-', 'PRD'], ['MOD-', 'MOD'], ['FEAT-', 'FEAT'], ['TD-', 'TD'], ['ADR-', 'ADR'],
  ['API-', 'API'], ['DB-', 'DB'], ['UIUX-', 'UIUX'], ['TASK-', 'TASK'], ['TP-', 'TP'],
  ['TR-', 'TR'], ['INC-', 'INCIDENT'], ['SEC-', 'SECURITY'], ['CR-', 'CR'], ['REVIEW-', 'REVIEW']
];

export function isArchivedRelPath(relPath: string): boolean {
  return /^docs\/\.archive\//i.test(toPosix(String(relPath || '')));
}

export function originalRelPathOfArchived(relPath: string): string {
  const rel = toPosix(String(relPath || ''));
  const m = rel.match(/^docs\/\.archive\/\d{8}\/(.+)$/i);
  return m ? m[1] : rel;
}

export interface StructuredDef {
  id: string;
  kind: string;
  line: number;
}

export function extractStructuredDefs(doc: Doc): StructuredDef[] {
  const out: StructuredDef[] = [];
  const seen = new Set<string>();
  const push = (id: string, kind: string, line: number) => {
    const key = `${kind}::${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id, kind, line });
  };
  const idTokensInCell = (cell: string, kind: string): string[] => {
    const list: string[] = [];
    for (const tok of expandRangeTokens(String(cell || ''), kind)) {
      if (matchesIdKind(tok, kind)) list.push(tok);
    }
    return list;
  };
  const type = doc.type;
  if (!type) return out;
  for (const t of doc.tables) {
    const headers = t.headers || [];
    const ni = colIndex(headers, '编号');
    const hasCond = colIndex(headers, '条件') >= 0;
    const hasResult = colIndex(headers, '结果') >= 0;
    if (type === 'PRD' && ni >= 0 && hasCond && hasResult) {
      for (const r of t.rows) for (const tok of idTokensInCell(r.cells[ni] || '', 'GBR')) push(tok, 'GBR', r.line);
    } else if (type === 'MOD' && ni >= 0 && hasCond && hasResult) {
      for (const r of t.rows) for (const tok of idTokensInCell(r.cells[ni] || '', 'BR')) push(tok, 'BR', r.line);
    } else if (type === 'FEAT') {
      if ((colIndex(headers, '功能需求') >= 0 || colIndex(headers, '功能需求名称') >= 0) && ni >= 0 && colIndex(headers, '特性编号') < 0) {
        for (const r of t.rows) for (const tok of idTokensInCell(r.cells[ni] || '', 'FR')) push(tok, 'FR', r.line);
      }
      if (ni >= 0 && colIndex(headers, '预期结果') >= 0 && colIndex(headers, '对应 FR') >= 0) {
        for (const r of t.rows) for (const tok of idTokensInCell(r.cells[ni] || '', 'AC')) push(tok, 'AC', r.line);
      }
    } else if (type === 'TD') {
      if (colIndex(headers, '接口项编号') >= 0 && colIndex(headers, '提供方') >= 0 && colIndex(headers, '路径') < 0) {
        const ci = colIndex(headers, '接口项编号');
        for (const r of t.rows) for (const tok of idTokensInCell(r.cells[ci] || '', 'IF')) push(tok, 'IF', r.line);
      }
    } else if (type === 'API') {
      if (colIndex(headers, '接口编号') >= 0 && colIndex(headers, '方法') >= 0 && colIndex(headers, '路径') >= 0) {
        const ci = colIndex(headers, '接口编号');
        for (const r of t.rows) for (const tok of idTokensInCell(r.cells[ci] || '', 'API_ITEM')) push(tok, 'API_ITEM', r.line);
      }
    } else if (type === 'DB') {
      const inTableList = (t.section || '').includes('表清单') || t.anchor === 'db-tables' || colIndex(headers, '表名') >= 0;
      if (inTableList) {
        const ti = colIndex(headers, '表名');
        const col = ti >= 0 ? ti : 0;
        for (const r of t.rows) {
          const raw = String(r.cells[col] ?? '').replace(/`/g, '').trim();
          if (!raw || raw === '—' || raw === '-' || raw === '无') continue;
          for (const part of raw.split(/[\s,，、]+/).map(s => s.trim()).filter(Boolean)) {
            if (part && part !== '—' && part !== '-') push(part, 'DB_TABLE', r.line);
          }
        }
      }
    }
  }
  return out;
}

export function classifyType(relPath: string, frontmatter: Record<string, any>, absPath: string): string | null {
  const rel = toPosix(relPath).toLowerCase();
  const base = path.basename(absPath).toLowerCase();
  if (/^docs\/00-governance\/changes\/[^/]+\.md$/.test(rel)) return 'CR';
  if (/^docs\/00-governance\/reviews\/[^/]+\.md$/.test(rel)) return 'REVIEW';
  if (/^docs\/operations\/ops-runbook\.md$/.test(rel)) return 'RUNBOOK';

  for (const t of TYPE_ORDER) {
    const spec = DOC_TYPES[t];
    if (!spec) continue;
    for (const pat of spec.pathMatchers || []) {
      try {
        if (new RegExp(pat, 'i').test(rel)) return t;
      } catch { /* invalid matcher ignored; contract check covers config */ }
    }
  }

  const fmType = typeof frontmatter.doc_type === 'string' ? frontmatter.doc_type.toUpperCase() : '';
  if (fmType && DOC_TYPES[fmType] && !fmType.startsWith('__')) return fmType;

  const code = String(frontmatter.code || frontmatter['迭代编号'] || frontmatter['故障编号'] || frontmatter['事件编号'] || '').trim();
  if (code) {
    for (const [prefix, type] of CODE_PREFIX_TO_TYPE) {
      if (code.startsWith(prefix)) return type;
    }
  }
  if (base.includes('delivery') || base.includes('交付说明')) return 'DELIVERY';
  return null;
}

function cleanCodeCandidate(rawVal: unknown, codePatternKey: string | null): string | null {
  if (rawVal == null) return null;
  const s = String(rawVal).trim().replace(/`/g, '');
  if (!s) return null;
  if (codePatternKey && ID_PATTERNS[codePatternKey]) {
    const m = s.match(new RegExp(`(?<![A-Za-z0-9-])(${ID_PATTERNS[codePatternKey]})(?![A-Za-z0-9-])`));
    if (m) return m[1];
  }
  return s;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseDocFromRaw(absPath: string, rawInput: string, repoRoot: string, relPathForClassify?: string): Doc {
  const raw = normalizeLfOnly(rawInput);
  const sp = splitFrontmatter(raw);
  const ownBodyForAst = sp.body.replace(/<!--\s*SDLC:GENERATED:BEGIN\s*-->[\s\S]*?<!--\s*SDLC:GENERATED:END\s*-->/g, (m) => m.replace(/[^\n]/g, ''));
  const parsed = analyzeBody(ownBodyForAst, sp.bodyOffsetLine);
  const relPath = toPosix(path.relative(repoRoot, absPath));

  const type = classifyType(relPathForClassify ?? relPath, sp.frontmatter, absPath);
  const spec = type ? DOC_TYPES[type] : null;

  const fields: Record<string, any> = { ...sp.frontmatter };
  const kv = kvFromTables(parsed.tables);
  for (const [k, v] of Object.entries(kv)) {
    if (!(k in fields)) fields[k] = v;
  }

  let code: string | null = null;
  if (spec) {
    if (spec.fixedCode) {
      code = String(spec.fixedCode);
    } else if (!spec.noCode) {
      let rawCode: unknown = sp.frontmatter.code;
      if ((rawCode === undefined || rawCode === null || String(rawCode).trim() === '') && spec.codeUsesField) {
        rawCode = sp.frontmatter[spec.codeUsesField] ?? fields[spec.codeUsesField];
      }
      code = cleanCodeCandidate(rawCode, spec.codePatternKey || null);
      if (type === 'ADR' && !code) {
        const m = path.basename(absPath).match(/-adr-(\d{4})-/i);
        if (m) code = `ADR-${m[1]}`;
      }
    }
  }

  const version = sp.frontmatter.version != null && String(sp.frontmatter.version).trim() !== ''
    ? String(sp.frontmatter.version).trim()
    : null;

  const rawLines = raw.split('\n');
  function lineOfKey(key: string): number {
    const target = String(key);
    const re = new RegExp(`^\\s*${escapeRegExp(target)}\\s*:`);
    for (let i = 0; i < rawLines.length; i++) {
      const l = rawLines[i];
      if (l.includes(`**${target}**`) || re.test(l)) return i + 1;
    }
    return 1;
  }

  return {
    absPath, relPath, type, spec,
    unrecognized: !type && !isExemptExactPath(relPath),
    raw,
    hasFrontmatter: sp.hasFrontmatter,
    frontmatter: sp.frontmatter,
    frontmatterError: sp.parseError,
    body: sp.body,
    bodyOffsetLine: sp.bodyOffsetLine,
    parsed, h2: parsed.h2,
    h2Titles: parsed.h2.map(s => s.title),
    tables: parsed.tables,
    fields, kv, code, version,
    lineOfKey
  };
}

export function renderDocWithFrontmatter(doc: Doc, fmInput: Record<string, any>, newBody?: string): string {
  const fm: Record<string, any> = { ...fmInput };
  const body = normalizeLfOnly(newBody !== undefined ? newBody : splitFrontmatter(doc.raw).body).replace(/^\n+/, '').replace(/\s+$/, '');
  const yamlText = serializeFrontmatter(fm);
  return normalizeDocText(`---\n${yamlText}---\n\n${body}\n`);
}

function defaultReadFile(absPath: string): string | null {
  try { return fs.readFileSync(absPath, 'utf8'); }
  catch { return null; }
}

export function buildRepoContext(options: {
  repoRoot: string;
  paths?: string[];
  cwd?: string;
}): RepoContext {
  const repoRoot = path.resolve(options.repoRoot);
  const cwd = path.resolve(options.cwd || process.cwd());
  const pathsGiven = Array.isArray(options.paths) && options.paths.length > 0;

  function readFile(absPath: string): string | null {
    return defaultReadFile(absPath);
  }
  function exists(absPath: string): boolean {
    try { return fs.statSync(absPath).isFile(); } catch { return false; }
  }
  function dirExists(absPath: string): boolean {
    try { return fs.statSync(absPath).isDirectory(); } catch { return false; }
  }
  function absOf(p: string): string {
    if (path.isAbsolute(p)) return path.resolve(p);
    const fromCwd = path.resolve(cwd, p);
    if (fs.existsSync(fromCwd)) return fromCwd;
    return path.resolve(repoRoot, p);
  }

  const discovered = new Set<string>();
  for (const rootRel of GOVERNED_ROOTS) {
    const rawFiles: string[] = [];
    walkMd(path.join(repoRoot, rootRel), rawFiles, true);
    for (const f of rawFiles) {
      const rel = toPosix(path.relative(repoRoot, f));
      if (isExemptExactPath(rel)) continue;
      discovered.add(path.resolve(f));
    }
  }

  const explicitSet = new Set<string>();
  const missingPaths: string[] = [];
  if (pathsGiven) {
    for (const p of options.paths!) {
      const abs = absOf(p);
      if (!fs.existsSync(abs)) {
        missingPaths.push(p);
        continue;
      }
      if (dirExists(abs)) {
        const sub: string[] = [];
        walkMd(abs, sub, true);
        for (const f of sub) {
          const rel = toPosix(path.relative(repoRoot, f));
          if (isExemptExactPath(rel)) continue;
          explicitSet.add(path.resolve(f));
        }
      } else if (abs.toLowerCase().endsWith('.md')) {
        explicitSet.add(path.resolve(abs));
      }
    }
  }

  const allFiles = new Set<string>([...discovered, ...explicitSet]);
  const docs: Doc[] = [];
  for (const abs of Array.from(allFiles).sort((a, b) => a.localeCompare(b, 'en'))) {
    const raw = readFile(abs);
    if (raw == null) continue;
    docs.push(parseDocFromRaw(abs, raw, repoRoot));
  }
  const targetDocs = pathsGiven
    ? docs.filter(d => explicitSet.has(path.resolve(d.absPath)))
    : docs;

  const archivedDocs: Doc[] = [];
  const archiveRoot = path.join(repoRoot, 'docs', '.archive');
  const archivedFiles: string[] = [];
  walkMd(archiveRoot, archivedFiles, false);
  for (const abs of archivedFiles.sort((a, b) => a.localeCompare(b, 'en'))) {
    const raw = readFile(abs);
    if (raw == null) continue;
    const rel = toPosix(path.relative(repoRoot, abs));
    const originalRel = originalRelPathOfArchived(rel);
    archivedDocs.push(parseDocFromRaw(abs, raw, repoRoot, originalRel));
  }
  const archivedByCode = new Map<string, Doc[]>();
  for (const d of archivedDocs) {
    if (!d.code) continue;
    if (!archivedByCode.has(d.code)) archivedByCode.set(d.code, []);
    archivedByCode.get(d.code)!.push(d);
  }

  const ctx: RepoContext = {
    repoRoot, cwd, docs, targetDocs, archivedDocs,
    explicitPathsGiven: pathsGiven,
    missingPaths,
    docsByCode: new Map(),
    archivedByCode,
    rowDefs: new Map(),
    validIds: new Set(),
    errorCodes: new Map(),
    matrixDoc: null,
    matrixShards: [],
    readFile,
    exists
  };

  buildIndices(ctx);
  loadRegistries(ctx);
  return ctx;
}

export function buildIndices(ctx: RepoContext): void {
  ctx.docsByCode = new Map();
  ctx.rowDefs = new Map();
  ctx.validIds = new Set();

  function addRowDef(id: string, kind: string, doc: Doc, line: number, makeValid: boolean) {
    if (!ctx.rowDefs.has(id)) ctx.rowDefs.set(id, []);
    ctx.rowDefs.get(id)!.push({ id, kind, doc, line });
    if (makeValid) ctx.validIds.add(id);
  }

  for (const d of ctx.docs) {
    if (d.code && d.spec?.codePatternKey && matchesIdKind(d.code, d.spec.codePatternKey)) {
      if (!ctx.docsByCode.has(d.code)) ctx.docsByCode.set(d.code, []);
      ctx.docsByCode.get(d.code)!.push(d);
      ctx.validIds.add(d.code);
    }
  }

  for (const d of ctx.docs) {
    if (d.type === 'CR' || d.type === 'REVIEW') continue;
    for (const def of extractStructuredDefs(d)) {
      if (def.kind === 'DB_TABLE') continue;
      addRowDef(def.id, def.kind, d, def.line, true);
    }
    for (const t of d.tables) {
      const headers = t.headers;
      for (const r of t.rows) {
        const cellOf = (colName: string) => {
          const idx = colIndex(headers, colName);
          return idx >= 0 ? (r.cells[idx] || '').trim() : '';
        };
        if (colIndex(headers, '用例编号') >= 0) {
          for (const tok of expandRangeTokens(cellOf('用例编号'), 'TC')) if (matchesIdKind(tok, 'TC')) addRowDef(tok, 'TC', d, r.line, true);
        }
        if (colIndex(headers, '缺陷编号') >= 0) {
          for (const tok of expandRangeTokens(cellOf('缺陷编号'), 'BUG')) if (matchesIdKind(tok, 'BUG')) addRowDef(tok, 'BUG', d, r.line, true);
        }
      }
    }
  }
}

function loadRegistries(ctx: RepoContext): void {
  ctx.errorCodes = new Map();
  for (const c of API_CONTRACT.errorCode.standardCodes as any[]) ctx.errorCodes.set(Number(c.code), c);
  const ecRaw = ctx.readFile(path.join(ctx.repoRoot, 'docs/00-governance/error-codes.yaml'));
  if (ecRaw !== null) {
    try {
      const data = YAML.parse(ecRaw);
      if (data && Array.isArray(data.codes)) {
        for (const item of data.codes) {
          if (typeof item === 'number') ctx.errorCodes.set(item, { code: item });
          else if (item && item.code !== undefined) ctx.errorCodes.set(Number(item.code), item);
        }
      }
    } catch { /* API-CONTRACT-MATCH reports unregistered codes */ }
  }

  ctx.matrixDoc = null;
  ctx.matrixShards = [];
  const matrixAbs = path.join(ctx.repoRoot, 'docs/00-governance/traceability-matrix.md');
  const mRaw = ctx.readFile(matrixAbs);
  if (mRaw !== null) {
    const sp = splitFrontmatter(mRaw);
    const parsed = analyzeBody(sp.body, sp.bodyOffsetLine);
    ctx.matrixDoc = { absPath: matrixAbs, relPath: 'docs/00-governance/traceability-matrix.md', raw: mRaw, parsed };
  }
  // 大项目追溯矩阵分片（docs/00-governance/traceability/**/*.md）：独立加载，不进入 22 类文档 lint/rowDefs/有效编号索引
  const shardRoot = path.join(ctx.repoRoot, 'docs/00-governance/traceability');
  const shardFiles: string[] = [];
  walkMd(shardRoot, shardFiles, false);
  for (const abs of shardFiles.sort((a, b) => a.localeCompare(b, 'en'))) {
    const raw = ctx.readFile(abs);
    if (raw === null) continue;
    const relPath = toPosix(path.relative(ctx.repoRoot, abs));
    const sp = splitFrontmatter(raw);
    const parsed = analyzeBody(sp.body, sp.bodyOffsetLine);
    ctx.matrixShards.push({ absPath: abs, relPath, raw, parsed });
  }
}

export interface ConstitutionValidation {
  ok: boolean;
  issues: string[];
  message: string;
  data?: any;
}

function isConstitutionPlaceholderValue(v: string): boolean {
  const s = String(v || '').trim();
  if (!s) return true;
  if (/按本项目实际要求填写/.test(s)) return true;
  if (/^<[^<>\r\n]{1,160}>$/.test(s)) return true;
  if (/^_{2,}$/.test(s)) return true;
  if (/^[-—/]+$/.test(s)) return true;
  if (/^(?:TODO|TBD|FIXME)$/i.test(s)) return true;
  if (/^(?:示例(?:项目|内容)?|样例|项目名|project|placeholder|待定|待填写|待填|占位|占位符)$/i.test(s)) return true;
  if (/^(?:请填写|待填写|待填|待定|替换为|占位|占位符|replace-with)[:：\s]?[^。！？!?\r\n]{0,16}$/i.test(s)) return true;
  if (/^(?:TODO|TBD|FIXME)(?:\s*[:：]\s*|\s+)?(?:待填|待填写|待定|占位|项目名|placeholder|replace-with|说明|示例|样例)?$/i.test(s)) return true;
  if (/^(?:TODO|TBD|FIXME)[:：\s]+.{0,24}$/i.test(s) && /(待填|占位|项目名|placeholder|replace-with|填写)/i.test(s)) return true;
  if (/^<[^<>\r\n]{0,80}(?:填写|占位|项目名|名称待|replace-with|todo|tbd)[^<>\r\n]{0,80}>$/i.test(s)) return true;
  return false;
}

export function validateConstitution(repoRoot: string): ConstitutionValidation {
  const abs = path.join(path.resolve(repoRoot), '.sdlc', 'constitution.yaml');
  if (!fs.existsSync(abs)) {
    return { ok: false, issues: ['missing'], message: '缺少 .sdlc/constitution.yaml（填写真实 project 与项目级 principles/P0 红线）' };
  }
  let raw: string;
  try { raw = fs.readFileSync(abs, 'utf8'); }
  catch (e: any) { return { ok: false, issues: ['unreadable'], message: `.sdlc/constitution.yaml 无法读取：${e.message}` }; }
  let data: any;
  try { data = YAML.parse(raw); }
  catch (e: any) { return { ok: false, issues: ['yaml-parse'], message: `.sdlc/constitution.yaml YAML 解析失败：${e.message}` }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, issues: ['not-object'], message: '.sdlc/constitution.yaml 必须可解析为 YAML 对象' };
  }
  const issues: string[] = [];
  const project = typeof data.project === 'string' ? data.project.trim() : '';
  if (!project) issues.push('project 缺失或为空');
  else if (isConstitutionPlaceholderValue(project)) issues.push(`project 仍为模板占位值（${project}），须填写真实项目名`);
  if (!Array.isArray(data.principles)) {
    issues.push('principles 必须是数组');
  } else {
    const items: string[] = data.principles.map((x: any) => typeof x === 'string' ? x.trim() : '').filter(Boolean);
    if (items.length === 0) {
      issues.push('principles 为空（至少需要 1 条非空非占位项目级原则/红线）');
    } else {
      if (items.some(x => isConstitutionPlaceholderValue(x))) {
        issues.push('principles 仍含模板填写指引/整值占位，须替换为项目实际红线');
      }
      const substantive = items.filter(x => !isConstitutionPlaceholderValue(x));
      if (substantive.length === 0) issues.push('principles 无任何非空非占位实质内容');
    }
  }
  if (issues.length) return { ok: false, issues, message: issues.join('；'), data };
  return { ok: true, issues: [], message: 'Constitution 文件结构与非占位校验通过（P0 内容合规由独立 Critic 复核）', data };
}
