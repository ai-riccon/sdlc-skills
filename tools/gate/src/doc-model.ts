import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {
  API_CONTRACT, DOC_TYPES, ID_PATTERNS, ROLES_CONTRACT, STATUS,
  asStringList, colIndex, expandRangeTokens, extractIds, idFullRegex, matchesIdKind
} from './contracts';
import { computeContentHash, normalizeLfOnly, splitFrontmatter } from './normalize';
import { analyzeBody, ParsedBody, kvFromTables } from './markdown';
import { validateExceptionRecord } from './exception-core';
import { strictActorsEnabled } from './rules/role-access';
import type { DocTable } from './types';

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
  explicit: boolean;
  raw: string;
  hasFrontmatter: boolean;
  frontmatter: Record<string, any>;
  body: string;
  bodyOffsetLine: number;
  parsed: ParsedBody;
  h2: ParsedBody['h2'];
  h2Titles: string[];
  tables: DocTable[];
  fields: Record<string, any>;
  kv: Record<string, string>;
  code: string | null;
  uniqueKey: string;
  status: string | null;
  version: string | null;
  reviewMode: string;
  reviewDecision: string;
  signoffText: string;
  signoff: { name: string; date: string; conclusion: string } | null;
  author: string;
  lineOfKey(key: string): number;
}

export interface RepoContext {
  repoRoot: string;
  cwd: string;
  docs: Doc[];
  targetDocs: Doc[];
  explicitPathsGiven: boolean;
  missingPaths: string[];
  filesOverride: Map<string, string>;
  docsByCode: Map<string, Doc[]>;
  rowDefs: Map<string, RowDefOccurrence[]>;
  validIds: Set<string>;
  ownersFileExists: boolean;
  owners: Array<{ id: string; name: string; role?: string }>;
  roles: Set<string>;
  exceptions: Map<string, Record<string, string>>;
  errorCodes: Map<number, any>;
  externalInterfaces: string[];
  matrixDoc: { absPath: string; relPath: string; raw: string; parsed: ParsedBody; fields: Record<string, any> } | null;
  livingDocs: Array<{ relPath: string; absPath: string; raw: string; fields: Record<string, any>; parsed: ParsedBody }>;
  kitManifest: Record<string, any> | null;
  readFile(absPath: string): string | null;
  exists(absPath: string): boolean;
}

const GOVERNED_ROOTS = [
  'docs/requirements/', 'docs/design/', 'docs/tasks/', 'docs/testing/',
  'docs/project/', 'docs/operations/', 'docs/00-governance/changes/', 'docs/00-governance/reviews/'
];
const SKIP_SEGMENTS = new Set(['.git', 'node_modules', '.sdlc-backup', '.mcp-cache', '.archive']);

const SUMMARY_KEYS = new Set([
  '编号', '特性编号', '任务包编号', '请求编号', '故障编号', '事件编号', '评审编号', '报告编号',
  '状态', '文档状态', '版本', '版本（文档）', '评审/确认', '评审模式', '评审结论', '更新时间', '模板版本'
]);

const TYPE_PRIORITY = [
  'PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX',
  'TP', 'TC', 'TR', 'BUG', 'ITER', 'RELEASE', 'INCIDENT', 'SECURITY', 'RUNBOOK', 'CR', 'REVIEW'
];

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export function normalizeAbs(p: string): string {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function walkMd(dir: string, out: string[], skipExamplesStandards: boolean): void {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const e of entries) {
    if (SKIP_SEGMENTS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (skipExamplesStandards && (e.name === 'templates' || e.name === 'standards')) continue;
      walkMd(full, out, skipExamplesStandards);
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
      out.push(path.resolve(full));
    }
  }
}

export function parseHeaderBoldLines(headerRegion: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of headerRegion.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('**')) continue;
    const re = /\*\*([^*\r\n]+)\*\*\s*[：:]\s*([\s\S]*?)(?=(?:　|[ \t]{2,})*\*\*[^*\r\n]+?\*\*\s*[：:]|\r?$)/g;
    for (const m of line.matchAll(re)) {
      const key = m[1].trim();
      const val = m[2].trim();
      if (!(key in out)) out[key] = val;
    }
  }
  return out;
}

function firstBeforeFirstH2(body: string): string {
  const lines = body.split('\n');
  const cut = lines.findIndex(l => /^##\s/.test(l));
  return (cut === -1 ? lines : lines.slice(0, cut)).join('\n');
}

export function isExemptExactPath(relPath: string): boolean {
  return toPosix(relPath).toLowerCase() === 'docs/readme.md';
}

export function classifyType(relPath: string, frontmatter: Record<string, any>, headerFields: Record<string, string>, absPath: string): string | null {
  const rel = toPosix(relPath).toLowerCase();
  const base = path.basename(absPath).toLowerCase();
  const fmType = typeof frontmatter.doc_type === 'string' ? frontmatter.doc_type.toUpperCase() : '';

  // Directory-owned types cannot be evaded by declaring another doc_type
  if (/^docs\/00-governance\/changes\/[^/]+\.md$/.test(rel)) return 'CR';
  if (/^docs\/00-governance\/reviews\/[^/]+\.md$/.test(rel)) return 'REVIEW';
  if (/^docs\/operations\/ops-runbook\.md$/.test(rel)) return 'RUNBOOK';

  const codeCandidate = String(
    frontmatter.code || headerFields['编号'] || headerFields['特性编号'] || headerFields['任务包编号'] ||
    headerFields['报告编号'] || headerFields['请求编号'] || headerFields['故障编号'] || headerFields['事件编号'] || ''
  ).trim();

  // Task vs Delivery disambiguation (delivery files can also carry 'task' in name)
  if (rel.startsWith('docs/tasks/') || rel.includes('/tasks/')) {
    const hasTaskNo = !!frontmatter.code?.toString().startsWith('TASK-') || !!(headerFields['任务包编号']) || /(^|-)task-\d/i.test(base);
    const hasDeliveryMark = /delivery|交付说明/.test(base) || !!(headerFields['任务包'] && !headerFields['任务包编号']) || (frontmatter['任务包'] && !frontmatter.code);
    if (hasDeliveryMark && !headerFields['任务包编号']) return 'DELIVERY';
    if (hasTaskNo) return 'TASK';
    if (fmType === 'TASK' || fmType === 'DELIVERY') return fmType;
  }

  for (const t of TYPE_PRIORITY) {
    const spec = DOC_TYPES[t];
    if (!spec) continue;
    for (const pat of spec.pathMatchers) {
      if (new RegExp(pat, 'i').test(rel)) return t;
    }
  }

  // Token fallback inside docs/<category> trees for wrong-format filenames like card-api-01-shortnum.md
  const tokenMatch = base.match(/(?:^|-)(mod|feat|prd|td|adr|api|db|uiux|tp|tc|tr|bug|cr|inc|sec)(?:[-_.]|$)/i);
  if (tokenMatch) {
    const tok = tokenMatch[1].toLowerCase();
    const tokMap: Record<string, string> = {
      mod: 'MOD', feat: 'FEAT', prd: 'PRD', td: 'TD', adr: 'ADR', api: 'API', db: 'DB', uiux: 'UIUX',
      tp: 'TP', tc: 'TC', tr: 'TR', bug: 'BUG', cr: 'CR', inc: 'INCIDENT', sec: 'SECURITY'
    };
    const cand = tokMap[tok];
    if (cand === 'CR' && !rel.includes('/changes/')) {
      // fall through to header check below
    } else {
      const inRoot = specRootMatches(cand, rel);
      if (inRoot || rel.startsWith('docs/') || !rel.includes('/')) return cand;
    }
  }

  if (base === 'ops-runbook.md' || /-runbook\.md$/.test(base) || headerFields['运维人员']) return 'RUNBOOK';
  if (base.includes('iteration-plan') || headerFields['迭代编号']) return 'ITER';
  if (base.includes('release-plan') || headerFields['版本号'] && headerFields['发布类型']) return 'RELEASE';
  if (headerFields['故障编号']) return 'INCIDENT';
  if (headerFields['事件编号']) return 'SECURITY';
  if (headerFields['请求编号'] || /^CR-\d{8}-/.test(codeCandidate)) return 'CR';
  if (headerFields['评审编号'] || /^REVIEW-\d{8}-/.test(codeCandidate)) return 'REVIEW';
  if (headerFields['任务包编号'] || codeCandidate.startsWith('TASK-')) return 'TASK';
  if (headerFields['任务包']) return 'DELIVERY';
  if (headerFields['适用域'] || headerFields['维护人（R7 测试人员）']) return 'BUG';
  if (headerFields['特性'] && !headerFields['特性编号'] && (headerFields['被测版本'] || fmType === 'TC')) return 'TC';
  if (fmType && DOC_TYPES[fmType] && !fmType.startsWith('__')) return fmType;

  if (codeCandidate) {
    const prefixMap: Array<[string, string]> = [
      ['PRD-', 'PRD'], ['MOD-', 'MOD'], ['FEAT-', 'FEAT'], ['TD-', 'TD'], ['API-', 'API'], ['DB-', 'DB'],
      ['UIUX-', 'UIUX'], ['TP-', 'TP'], ['TR-', 'TR'], ['ADR-', 'ADR']
    ];
    for (const [pre, t] of prefixMap) if (codeCandidate.startsWith(pre)) return t;
  }
  return null;
}

function specRootMatches(type: string, rel: string): boolean {
  const roots: string[] = DOC_TYPES[type]?.roots || [];
  return roots.some(r => rel.startsWith(r.toLowerCase()));
}

function cleanCodeCandidate(rawVal: unknown, codePatternKey: string | null): string | null {
  if (rawVal == null) return null;
  const s = String(rawVal).trim().replace(/`/g, '');
  if (!s) return null;
  if (codePatternKey) {
    const m = s.match(new RegExp(`(?<![A-Za-z0-9-])(${ID_PATTERNS[codePatternKey]})(?![A-Za-z0-9-])`));
    if (m) return m[1];
  }
  return s;
}

export function buildSignoffFromApproval(approval: any): string | null {
  if (!approval || typeof approval !== 'object') return null;
  const name = approval.signer_name || String(approval.signer || '').split(' ')[0];
  const date = String(approval.signed_at || '').slice(0, 10);
  const conclusion = approval.review_decision || '通过';
  if (!name || !date) return null;
  return `${name} ${date} ${conclusion}`;
}

export function parseSignoff(text: string): { name: string; date: string; conclusion: string } | null {
  const t = String(text || '').trim();
  const m = t.match(/^(\S+)\s+(\d{4}-\d{2}-\d{2})\s+(通过|有条件通过|不通过)$/);
  if (!m) return null;
  return { name: m[1], date: m[2], conclusion: m[3] };
}

export function parseDocFromRaw(absPath: string, rawInput: string, repoRoot: string, explicit = false): Doc {
  const raw = normalizeLfOnly(rawInput);
  const sp = splitFrontmatter(raw);
  // TASK §3 embedded upstream snapshots (SDLC:GENERATED) are verbatim copies owned by upstream docs:
  // they must not pollute the TASK's own H2 sequence, table inventory, row definitions or field KV map.
  // Newline count is preserved so line numbers remain exact; t.raw stays intact for docpack hash checks
  // and SEC-CRED-SCAN still scans raw file lines from disk.
  const ownBodyForAst = sp.body.replace(/<!--\s*SDLC:GENERATED:BEGIN\s*-->[\s\S]*?<!--\s*SDLC:GENERATED:END\s*-->/g, (m) => m.replace(/[^\n]/g, ''));
  const parsed = analyzeBody(ownBodyForAst, sp.bodyOffsetLine);
  const relPath = toPosix(path.relative(repoRoot, absPath));
  const firstH2Line = sp.body.split('\n').findIndex(l => /^##\s/.test(l));
  const headerRegion = firstBeforeFirstH2(sp.body);
  const headerFields = parseHeaderBoldLines(headerRegion);

  const type = classifyType(relPath, sp.frontmatter, headerFields, absPath);
  const spec = type ? DOC_TYPES[type] : null;

  const fields: Record<string, any> = { ...headerFields };
  if (sp.hasFrontmatter) {
    for (const [k, v] of Object.entries(sp.frontmatter)) {
      if (['schema_version', 'doc_type', 'code', 'template_version', 'status', 'version', 'author', 'updated_at',
        'review', 'review_mode', 'review_decision', 'reviewed_target_sha256', 'target_code', 'approval',
        'upstream', 'write_scope', 'doc_scope', 'allowed_commands', 'denied_actions', 'environment', 'skill_run_id', 'exception_ids', 'legacy_review'].includes(k)) continue;
      fields[k] = v;
    }
  }

  let status: string | null = null;
  if (spec && spec.statusLabel) {
    if (typeof sp.frontmatter.status === 'string') {
      status = sp.frontmatter.status.trim();
      if ((STATUS.zhToStatus as Record<string, string>)[status]) status = (STATUS.zhToStatus as Record<string, string>)[status]; // tolerate Chinese in fm too
    } else {
      const zh = headerFields[spec.statusLabel];
      status = zh ? ((STATUS.zhToStatus as Record<string, string>)[zh.trim()] || zh.trim()) : null;
    }
    fields[spec.statusLabel] = status ? ((STATUS.statusToZh as Record<string, string>)[status] || status) : (fields[spec.statusLabel] || '');
  }

  let version: string | null = null;
  if (spec && spec.versionLabel) {
    version = sp.frontmatter.version != null ? String(sp.frontmatter.version).trim() : (headerFields[spec.versionLabel] || null);
    fields[spec.versionLabel] = version;
  }

  let code: string | null = null;
  if (spec && !spec.noCode) {
    if (sp.frontmatter.code != null && String(sp.frontmatter.code).trim() !== '') {
      code = cleanCodeCandidate(sp.frontmatter.code, spec.codePatternKey) || String(sp.frontmatter.code).trim();
    } else if (spec.codeUsesField) {
      code = cleanCodeCandidate(sp.frontmatter[spec.codeUsesField] ?? fields[spec.codeUsesField], spec.codePatternKey);
    } else if (spec.codeLabel) {
      code = cleanCodeCandidate(fields[spec.codeLabel], spec.codePatternKey);
    }
    if (type === 'ADR' && !code) {
      const m = path.basename(absPath).match(/-adr-(\d{4})-/i);
      if (m) code = `ADR-${m[1]}`;
    }
    if (spec.codeLabel && code) fields[spec.codeLabel] = code;
  } else if (spec && spec.fixedCode) {
    code = spec.fixedCode;
  }

  // review mode and decision
  const fmReview = (sp.frontmatter.review && typeof sp.frontmatter.review === 'object') ? sp.frontmatter.review : {};
  let reviewMode = 'unreviewed';
  if (spec?.isReviewType) {
    reviewMode = String(sp.frontmatter.review_mode || headerFields['评审模式'] || fmReview.mode || 'unreviewed').trim();
  } else {
    reviewMode = String(fmReview.mode || sp.frontmatter.review_mode || headerFields['评审模式'] || 'unreviewed').trim();
  }
  const legacyDecl = String(headerFields['独立性声明'] || '');
  if (!sp.hasFrontmatter && legacyDecl && !headerFields['评审模式']) {
    if (/self-review|非独立|自审/.test(legacyDecl)) reviewMode = 'self-review';
    else if (/独立/.test(legacyDecl)) reviewMode = 'independent';
  }

  let signoffText = '待评审';
  let signoff = null as Doc['signoff'];
  const approvalSignoff = buildSignoffFromApproval(sp.frontmatter.approval);
  if (spec?.hasReview) {
    const manualSignoff = headerFields['评审/确认'];
    if (approvalSignoff) signoffText = approvalSignoff;
    else if (manualSignoff !== undefined) signoffText = String(manualSignoff).trim();
    else signoffText = '待评审';
    signoff = parseSignoff(signoffText);
    fields['评审/确认'] = signoffText;
  }

  let reviewDecision = '待评审';
  if (spec?.isReviewType) {
    reviewDecision = String(sp.frontmatter.review_decision || headerFields['评审结论'] || fmReview.decision || '待评审').trim();
    fields['评审结论'] = reviewDecision;
  } else if (spec?.hasReview) {
    reviewDecision = String(fmReview.decision || sp.frontmatter.review_decision || (signoff ? signoff.conclusion : '待评审')).trim();
  }

  const author = String(
    sp.frontmatter.author ?? headerFields['起草人'] ?? (headerFields['起草'] && !String(headerFields['起草']).includes('Agent') ? headerFields['起草'] : '') ?? ''
  ).trim() || (headerFields['起草'] ? 'agent:legacy' : '');

  const kv = kvFromTables(parsed.tables);
  for (const [k, v] of Object.entries(kv)) {
    if (!(k in fields)) fields[k] = v;
  }

  const rawLines = raw.split('\n');
  function lineOfKey(key: string): number {
    for (let i = 0; i < rawLines.length; i++) {
      if (rawLines[i].includes(`**${key}**`) || new RegExp(`^${key}:`, 'i').test(rawLines[i])) return i + 1;
    }
    return 1;
  }

  const uniqueKey = code || `${type || 'UNKNOWN'}:${relPath}`;

  return {
    absPath, relPath, type, spec,
    unrecognized: !type && !isExemptExactPath(relPath),
    explicit, raw,
    hasFrontmatter: sp.hasFrontmatter,
    frontmatter: sp.frontmatter,
    body: sp.body,
    bodyOffsetLine: sp.bodyOffsetLine,
    parsed, h2: parsed.h2,
    h2Titles: parsed.h2.map(s => s.title),
    tables: parsed.tables,
    fields, kv, code, uniqueKey, status, version,
    reviewMode, reviewDecision, signoffText, signoff, author,
    lineOfKey
  };
}

export function expectedSummaryLines(doc: Doc, fm: Record<string, any>): Array<{ key: string; value: string }> {
  const out: Array<{ key: string; value: string }> = [];
  const spec = doc.spec;
  if (!spec) return out;
  if (!spec.noCode && spec.codeLabel && fm.code != null && fm.code !== '') {
    out.push({ key: spec.codeLabel, value: String(fm.code) });
  } else if (spec.codeUsesField) {
    const v = fm.code ?? fm[spec.codeUsesField];
    if (v != null && v !== '') out.push({ key: spec.codeLabel || spec.codeUsesField, value: String(v) });
  }
  if (spec.statusLabel) {
    const st = fm.status != null ? String(fm.status) : '';
    out.push({ key: spec.statusLabel, value: (STATUS.statusToZh as Record<string, string>)[st] || st || 'draft' });
  }
  if (spec.versionLabel && fm.version != null) {
    out.push({ key: spec.versionLabel, value: String(fm.version) });
  }
  if (spec.hasReview) {
    const apSignoff = buildSignoffFromApproval(fm.approval);
    out.push({ key: '评审/确认', value: apSignoff || doc.signoffText || '待评审' });
  }
  if (doc.type !== 'CR') {
    const rm = doc.type === 'REVIEW' ? String(fm.review_mode || '') : String(fm.review?.mode || fm.review_mode || 'unreviewed');
    out.push({ key: '评审模式', value: rm });
  }
  if (doc.type === 'REVIEW') {
    out.push({ key: '评审结论', value: String(fm.review_decision || '待评审') });
  }
  if (fm.updated_at != null && doc.type !== 'CR' && doc.type !== 'DELIVERY') {
    out.push({ key: '更新时间', value: String(fm.updated_at) });
  }
  if (fm.template_version != null) {
    out.push({ key: '模板版本', value: String(fm.template_version) });
  }
  if (doc.type === 'TR') {
    out.push({ key: '准出结论', value: String(fm['准出结论'] || doc.fields['准出结论'] || '待评审') });
  }
  return out;
}

export function renderDocWithFrontmatter(doc: Doc, fmInput: Record<string, any>, newBodyInner?: string): string {
  const fm: Record<string, any> = JSON.parse(JSON.stringify(fmInput));
  // Keep derived summary labels out of Chinese frontmatter map (authoritative in code/status/version/review)
  const derivedLabels = new Set(['评审/确认', '状态', '文档状态', '评审模式', '评审结论', '模板版本', '版本']);
  if (doc.spec) {
    if (doc.spec.codeLabel && doc.spec.codeLabel !== doc.spec.codeUsesField) derivedLabels.add(doc.spec.codeLabel);
    if (doc.spec.statusLabel) derivedLabels.add(doc.spec.statusLabel);
    if (doc.spec.versionLabel && doc.spec.versionLabel !== doc.spec.codeUsesField) derivedLabels.add(doc.spec.versionLabel);
    if (doc.spec.codeUsesField && fm.code != null) fm[doc.spec.codeUsesField] = fm.code;
  }
  for (const k of derivedLabels) delete fm[k];

  const sp = splitFrontmatter(doc.raw);
  let body = newBodyInner !== undefined ? newBodyInner : sp.body;
  const lines = body.split('\n');
  const cut = lines.findIndex(l => /^##\s/.test(l));
  const headerPart = cut === -1 ? lines : lines.slice(0, cut);
  const restPart = cut === -1 ? [] : lines.slice(cut);

  // Keep H1 title line and non-summary blockquote/intro lines? For clean structure keep H1 (first # line) then summary lines then remaining non-header-kv header lines (like '>' notes before first H2? Move notes after summary block).
  const h1Lines = headerPart.filter(l => /^#\s/.test(l));
  const notesAfterSummary: string[] = [];
  for (const l of headerPart) {
    if (/^#\s/.test(l)) continue;
    // RD-01 决策摘要 must survive re-render (it is author content, not a derived frontmatter summary line)
    if (/^\*\*决策摘要\*\*\s*[：:]/.test(l.trim())) { notesAfterSummary.push(l.trim()); continue; }
    if (/^\*\*[^*]+\*\*\s*[：:]/.test(l.trim())) continue;
    if (l.trim() === '') continue;
    notesAfterSummary.push(l);
  }

  // Compute temporary doc for summary values
  const tempDoc = { ...doc } as Doc;
  const mergedFields = { ...tempDoc.fields };
  tempDoc.fields = mergedFields;
  if (fm.approval) {
    const s = buildSignoffFromApproval(fm.approval);
    if (s) tempDoc.signoffText = s;
  }
  tempDoc.signoffText = tempDoc.signoffText || '待评审';
  const summary = expectedSummaryLines(tempDoc, fm).map(e => `**${e.key}**：${e.value}`);

  const newHeader = [...h1Lines, '', ...summary, '', ...notesAfterSummary].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  const bodyOut = newHeader + '\n\n' + restPart.join('\n').replace(/^\n+/, '');
  const yamlLines = YAML.stringify(orderFmForWrite(fm), { lineWidth: 0 });
  const full = `---\n${yamlLines}---\n\n${bodyOut}`;
  // Reuse canonical normalization of trailing whitespace and NFC
  return normalizeDocText(full);
}

export function normalizeDocText(text: string): string {
  const s = normalizeLfOnly(text);
  return s.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n*$/g, '') + '\n';
}

function orderFmForWrite(obj: Record<string, any>): Record<string, any> {
  // Import lazily to avoid circular issues? normalize.ts has no import from doc-model so direct import fine
  const { orderedFrontmatter } = require('./normalize');
  return orderedFrontmatter(obj);
}

function defaultReadFile(absPath: string): string | null {
  try { return fs.readFileSync(absPath, 'utf8'); }
  catch { return null; }
}

export function buildRepoContext(options: {
  repoRoot: string;
  paths?: string[];
  cwd?: string;
  filesOverride?: Map<string, string>;
}): RepoContext {
  const repoRoot = path.resolve(options.repoRoot);
  const cwd = path.resolve(options.cwd || process.cwd());
  const filesOverride = options.filesOverride || new Map<string, string>();
  const overrideNorm = new Map<string, { absPath: string; content: string }>();
  for (const [k, v] of filesOverride.entries()) overrideNorm.set(normalizeAbs(k), { absPath: path.resolve(k), content: v });

  function readFile(absPath: string): string | null {
    const key = normalizeAbs(absPath);
    if (overrideNorm.has(key)) {
      const c = overrideNorm.get(key)!.content;
      return c === '' ? null : c;
    }
    return defaultReadFile(absPath);
  }
  function exists(absPath: string): boolean {
    // v3.0.0 性能修复：存在性判断不再读取整份文件内容（原先 readFile()!==null 会把整文件读入内存），
    // 语义保持不变：filesOverride 覆盖优先（空串视为删除），否则以 statSync().isFile() 判定。
    const key = normalizeAbs(absPath);
    if (overrideNorm.has(key)) {
      return overrideNorm.get(key)!.content !== '' || (fs.existsSync(absPath) && fs.statSync(absPath).isFile());
    }
    try { return fs.statSync(absPath).isFile(); } catch { return false; }
  }

  const pathsGiven = Array.isArray(options.paths) && options.paths.length > 0;
  const discovered = new Set<string>();
  const missingPaths: string[] = [];

  function absOf(p: string): string {
    if (path.isAbsolute(p)) return path.resolve(p);
    const c1 = path.resolve(cwd, p);
    if (fs.existsSync(c1)) return c1;
    return path.resolve(repoRoot, p);
  }

  if (!pathsGiven) {
    const rawFiles: string[] = [];
    for (const rootRel of GOVERNED_ROOTS) {
      walkMd(path.join(repoRoot, rootRel), rawFiles, true);
    }
    for (const f of rawFiles) {
      const rel = toPosix(path.relative(repoRoot, f));
      if (isExemptExactPath(rel)) continue;
      discovered.add(path.resolve(f));
    }
    for (const { absPath, content } of overrideNorm.values()) {
      const rel = toPosix(path.relative(repoRoot, absPath));
      if (content !== '' && GOVERNED_ROOTS.some(r => rel.startsWith(r)) && !isExemptExactPath(rel)) {
        if (!rel.split('/').some(seg => seg === 'templates' || seg === 'standards')) discovered.add(absPath);
      }
    }
  } else {
    for (const p of options.paths!) {
      const abs = absOf(p);
      const isOverrideDir = Array.from(overrideNorm.values()).some(o => toPosix(o.absPath).startsWith(toPosix(abs) + '/') && o.content !== '');
      if (!fs.existsSync(abs) && !isOverrideDir) {
        missingPaths.push(p);
        continue;
      }
      if (fs.existsSync(abs) && fs.statSync(abs).isDirectory() || isOverrideDir) {
        const sub: string[] = [];
        walkMd(abs, sub, false); // explicit directory scan still skips templates/standards? walkMd flag false means include examples; filter templates/standards below
        for (const f of sub) {
          const rel = toPosix(path.relative(repoRoot, f));
          if (rel.split('/').includes('templates') || rel.split('/').includes('standards')) continue;
          if (isExemptExactPath(rel)) continue;
          discovered.add(f);
        }
      } else {
        // Explicit single .md file: never skipped by examples/ or location
        discovered.add(abs);
      }
    }
    for (const { absPath, content } of overrideNorm.values()) {
      if (content === '') continue;
      for (const p of options.paths!) {
        const abs = absOf(p);
        if (normalizeAbs(absPath) === normalizeAbs(abs) || toPosix(absPath).startsWith(toPosix(abs) + '/')) discovered.add(absPath);
      }
    }
  }

  const docs: Doc[] = [];
  for (const abs of Array.from(discovered).sort((a, b) => a.localeCompare(b, 'en'))) {
    const raw = readFile(abs);
    if (raw == null || !abs.toLowerCase().endsWith('.md')) continue;
    const explicit = pathsGiven && options.paths!.some(p => normalizeAbs(absOf(p)) === normalizeAbs(abs));
    docs.push(parseDocFromRaw(abs, raw, repoRoot, explicit));
  }

  const targetDocs = pathsGiven ? docs.filter(d => d.explicit || options.paths!.some(p => {
    const a = absOf(p);
    return toPosix(d.absPath).startsWith(toPosix(a) + '/');
  })) : docs.filter(d => !isExemptExactPath(d.relPath));

  const ctx: RepoContext = {
    repoRoot, cwd, docs, targetDocs,
    explicitPathsGiven: pathsGiven,
    missingPaths, filesOverride,
    docsByCode: new Map(),
    rowDefs: new Map(),
    validIds: new Set(),
    ownersFileExists: false,
    owners: [],
    roles: new Set(),
    exceptions: new Map(),
    errorCodes: new Map(),
    externalInterfaces: [...(API_CONTRACT ? [] : [])],
    matrixDoc: null,
    livingDocs: [],
    kitManifest: null,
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
    if (d.code && d.spec && d.spec.codePatternKey && matchesIdKind(d.code, d.spec.codePatternKey)) {
      if (!ctx.docsByCode.has(d.code)) ctx.docsByCode.set(d.code, []);
      ctx.docsByCode.get(d.code)!.push(d);
      ctx.validIds.add(d.code);
    } else if (d.code && ['CR', 'INCIDENT', 'SECURITY', 'ITER', 'REVIEW'].includes(d.type || '') && d.spec?.codePatternKey && matchesIdKind(d.code, d.spec.codePatternKey)) {
      if (!ctx.docsByCode.has(d.code)) ctx.docsByCode.set(d.code, []);
      ctx.docsByCode.get(d.code)!.push(d);
      ctx.validIds.add(d.code);
    }
  }

  for (const d of ctx.docs) {
    if (d.type === 'CR' || d.type === 'REVIEW') continue;
    for (const t of d.tables) {
      const headers = t.headers;
      // Determine definition columns for row IDs by section/table signature
      for (const r of t.rows) {
        const keyOf = (colName: string) => {
          const idx = colIndex(headers, colName);
          return idx >= 0 ? (r.cells[idx] || '').trim() : '';
        };
        // AC rows: in FEAT section 6 table with 预期结果
        if (colIndex(headers, '预期结果') >= 0 && (colIndex(headers, '编号') >= 0)) {
          const idCell = keyOf('编号');
          for (const tok of expandRangeTokens(idCell, 'AC')) if (matchesIdKind(tok, 'AC')) addRowDef(tok, 'AC', d, r.line, true);
        }
        // FR list rows: authoritative FR definitions live in FEAT tables (not MOD §8 index tables which have 特性编号)
        if (d.type === 'FEAT' && (colIndex(headers, '功能需求') >= 0 || colIndex(headers, '功能需求名称') >= 0) && colIndex(headers, '编号') >= 0 && colIndex(headers, '特性编号') < 0) {
          for (const tok of expandRangeTokens(keyOf('编号'), 'FR')) if (matchesIdKind(tok, 'FR')) addRowDef(tok, 'FR', d, r.line, true);
        }
        // Rule tables: header has 条件 and 结果
        if (colIndex(headers, '条件') >= 0 && colIndex(headers, '结果') >= 0 && colIndex(headers, '编号') >= 0) {
          for (const tok of expandRangeTokens(keyOf('编号'))) {
            if (matchesIdKind(tok, 'BR')) addRowDef(tok, 'BR', d, r.line, true);
            if (matchesIdKind(tok, 'GBR')) addRowDef(tok, 'GBR', d, r.line, true);
          }
        }
        // IF registry: header 接口项编号 + 提供方 (avoid API overview which also has 接口项编号)
        if (colIndex(headers, '接口项编号') >= 0 && colIndex(headers, '提供方') >= 0 && colIndex(headers, '路径') < 0) {
          for (const tok of expandRangeTokens(keyOf('接口项编号'), 'IF')) if (matchesIdKind(tok, 'IF')) addRowDef(tok, 'IF', d, r.line, true);
        }
        // API endpoint overview: 接口编号 + 方法 + 路径
        if (colIndex(headers, '接口编号') >= 0 && colIndex(headers, '方法') >= 0 && colIndex(headers, '路径') >= 0) {
          for (const tok of expandRangeTokens(keyOf('接口编号'))) {
            if (matchesIdKind(tok, 'API_ITEM')) addRowDef(tok, 'API_ITEM', d, r.line, true);
          }
        }
        // TC 用例编号
        if (colIndex(headers, '用例编号') >= 0) {
          for (const tok of expandRangeTokens(keyOf('用例编号'), 'TC')) if (matchesIdKind(tok, 'TC')) addRowDef(tok, 'TC', d, r.line, true);
        }
        // BUG 缺陷编号
        if (colIndex(headers, '缺陷编号') >= 0) {
          for (const tok of expandRangeTokens(keyOf('缺陷编号'), 'BUG')) if (matchesIdKind(tok, 'BUG')) addRowDef(tok, 'BUG', d, r.line, true);
        }
      }
    }
  }
}

function loadRegistries(ctx: RepoContext): void {
  // owners.yaml
  const ownersRel = ROLES_CONTRACT.projectOwnersFile;
  const ownersAbs = path.join(ctx.repoRoot, ownersRel);
  const ownersRaw = ctx.readFile(ownersAbs);
  if (ownersRaw !== null) {
    ctx.ownersFileExists = true;
    try {
      const data = YAML.parse(ownersRaw);
      if (data && Array.isArray(data.owners)) {
        ctx.owners = data.owners.filter((o: any) => o && o.id && o.name).map((o: any) => ({ id: String(o.id), name: String(o.name), role: o.role ? String(o.role) : undefined }));
      }
    } catch { ctx.owners = []; }
  }

  // roles registry
  ctx.roles = new Set<string>();
  const rolesRaw = ctx.readFile(path.join(ctx.repoRoot, ROLES_CONTRACT.projectRolesFile));
  if (rolesRaw !== null) {
    try {
      const data = YAML.parse(rolesRaw);
      if (data && Array.isArray(data.roles)) {
        for (const r of data.roles) {
          const name = typeof r === 'string' ? r : (r && r.name ? String(r.name) : '');
          if (name.trim()) ctx.roles.add(name.trim());
        }
      }
    } catch { /* handled in rules if needed */ }
  }
  for (const br of ROLES_CONTRACT.builtinRoles || []) ctx.roles.add(String(br));
  for (const d of ctx.docs) {
    if (d.type !== 'MOD' && d.type !== 'PRD') continue;
    for (const t of d.tables) {
      const rExact = colIndex(t.headers, '角色');
      const ri = rExact >= 0 ? rExact : colIndex(t.headers, '用户角色');
      if (ri >= 0) {
        for (const r of t.rows) {
          const raw = (r.cells[ri] || '').trim().replace(/`/g, '');
          if (!raw || raw === '—' || raw.includes('<') || raw === '角色') continue;
          for (const part of raw.split(/[、/|,，]/).map(x => x.split('（')[0].split('(')[0].trim()).filter(Boolean)) {
            if (part && !/^(R\d{1,2}|TO)$/.test(part)) ctx.roles.add(part);
          }
        }
      }
    }
  }

  // exceptions.md
  ctx.exceptions = new Map();
  const exRaw = ctx.readFile(path.join(ctx.repoRoot, 'docs/00-governance/exceptions.md'));
  if (exRaw !== null) {
    const parsed = analyzeBody(splitFrontmatter(exRaw).body, 0);
    for (const t of parsed.tables) {
      const ei = colIndex(t.headers, '例外编号');
      if (ei < 0) continue;
      for (const r of t.rows) {
        const id = (r.cells[ei] || '').trim();
        if (!id || id === '—') continue;
        const rowObj: Record<string, string> = {};
        t.headers.forEach((h, idx) => { rowObj[h] = r.cells[idx] || ''; });
        ctx.exceptions.set(id, rowObj);
      }
    }
  }

  // error codes
  ctx.errorCodes = new Map();
  for (const c of API_CONTRACT.errorCode.standardCodes) ctx.errorCodes.set(Number(c.code), c);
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
    } catch { /* rule API-CONTRACT-MATCH / schema handles */ }
  }

  ctx.externalInterfaces = [];
  try {
    const polRaw = ctx.readFile(path.join(ctx.repoRoot, 'docs/00-governance/gate-policy.json'));
    if (polRaw) {
      const pol = JSON.parse(polRaw);
      if (Array.isArray(pol.externalInterfaces)) ctx.externalInterfaces = pol.externalInterfaces.map(String);
    }
  } catch { /* ignore */ }

  // matrix and living docs
  const matrixAbs = path.join(ctx.repoRoot, 'docs/00-governance/traceability-matrix.md');
  const mRaw = ctx.readFile(matrixAbs);
  if (mRaw !== null) {
    const sp = splitFrontmatter(mRaw);
    const parsed = analyzeBody(sp.body, sp.bodyOffsetLine);
    ctx.matrixDoc = { absPath: matrixAbs, relPath: 'docs/00-governance/traceability-matrix.md', raw: mRaw, parsed, fields: { ...parseHeaderBoldLines(sp.body.split('\n').filter(l => !/^##/.test(l)).join('\n')) } };
  }
  ctx.livingDocs = [];
  for (const rel of ['docs/00-governance/traceability-matrix.md', 'docs/00-governance/ownership-matrix.md', 'docs/00-governance/design-decisions.md', 'docs/00-governance/ssot-rules.md']) {
    const abs = path.join(ctx.repoRoot, rel);
    const raw = ctx.readFile(abs);
    if (raw === null) continue;
    const sp = splitFrontmatter(raw);
    const lines = sp.body.split('\n');
    const cut = lines.findIndex(l => /^##\s/.test(l));
    const header = (cut === -1 ? lines : lines.slice(0, cut)).join('\n');
    ctx.livingDocs.push({ relPath: rel, absPath: abs, raw, fields: parseHeaderBoldLines(header), parsed: analyzeBody(sp.body, sp.bodyOffsetLine) });
  }

  ctx.kitManifest = null;
  const kmRaw = ctx.readFile(path.join(ctx.repoRoot, 'docs/00-governance/kit-manifest.json'));
  if (kmRaw !== null) {
    try { ctx.kitManifest = JSON.parse(kmRaw); } catch { ctx.kitManifest = { __parseError: true }; }
  }
}

export function kvInSection(doc: Doc, sectionTitle: string): Record<string, string> {
  return kvFromTables(doc.tables, s => s === sectionTitle);
}

export interface ConstitutionValidation {
  ok: boolean;
  issues: string[];
  message: string;
  data?: any;
}

/**
 * 占位值判定（Constitution project 与 principles 条目共用）：
 * 只拒绝整值为占位 token/短语或包含模板指令整句“按本项目实际要求填写”；
 * 不对实质句子中出现的 TODO/TBD/FIXME/替换为/请填写字样一刀切。
 */
function isConstitutionPlaceholderValue(v: string): boolean {
  const s = String(v || '').trim();
  if (!s) return true;
  // 模板指令整句（无论出现在整值何处）视为未填写模板。
  if (/按本项目实际要求填写/.test(s)) return true;
  // 整条值就是单个占位 token（如 <项目名>、<name>、___）；正文中合法技术标识（如 <IE11>）不按占位处理。
  if (/^<[^<>\r\n]{1,160}>$/.test(s)) return true;
  if (/^_{2,}$/.test(s)) return true;
  if (/^[-—/]+$/.test(s)) return true;
  // 整值为纯 TODO/TBD/FIXME 或明确占位词。
  if (/^(?:TODO|TBD|FIXME)$/i.test(s)) return true;
  if (/^(?:示例(?:项目|内容)?|样例|项目名|project|placeholder|待定|待填写|待填|占位|占位符)$/i.test(s)) return true;
  // 短占位/模板指令短语（不含句读且无实质内容；长句中的同名词语不误杀）。
  if (/^(?:请填写|待填写|待填|待定|替换为|占位|占位符|replace-with)[:：\s]?[^。！？!?\r\n]{0,16}$/i.test(s)) return true;
  // TODO/TBD/FIXME 整值，或带明确占位填写提示的短指令（不误杀“TODO 清理专项项目”这类含该词的合法项目名）。
  if (/^(?:TODO|TBD|FIXME)(?:\s*[:：]\s*|\s+)?(?:待填|待填写|待定|占位|项目名|placeholder|replace-with|说明|示例|样例)?$/i.test(s)) return true;
  if (/^(?:TODO|TBD|FIXME)[:：\s]+.{0,24}$/i.test(s) && /(待填|占位|项目名|placeholder|replace-with|填写)/i.test(s)) return true;
  // 仍包含模板占位尖括号整句（如 <请填写项目名>）。
  if (/^<[^<>\r\n]{0,80}(?:填写|占位|项目名|名称待|replace-with|todo|tbd)[^<>\r\n]{0,80}>$/i.test(s)) return true;
  return false;
}

/**
 * 统一 Constitution Check（G0 strict / preflight / G2 / G3 / G4 共用）：
 * 机器只校验文件存在、YAML 可解析为对象、project 非空非占位、principles 非空且至少 1 条非占位实质内容、
 * 未保留模板填写指引句。P0 红线/优先级/ADR 覆盖的内容合规属于人工评审与独立 Critic 义务，不做语义自动判定。
 */
export function validateConstitution(repoRoot: string): ConstitutionValidation {
  const abs = path.join(path.resolve(repoRoot), '.sdlc', 'constitution.yaml');
  if (!fs.existsSync(abs)) {
    return { ok: false, issues: ['missing'], message: '缺少 .sdlc/constitution.yaml（复制 governance-seeds/constitution.yaml.template 并填写真实 project 与项目级 principles/P0 红线）' };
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
        issues.push('principles 仍含模板填写指引/整值占位（如“按本项目实际要求填写”“替换为项目名”“请填写”“TODO/TBD/<项目名>”），须替换为项目实际红线');
      }
      const substantive = items.filter(x => !isConstitutionPlaceholderValue(x));
      if (substantive.length === 0) issues.push('principles 无任何非空非占位实质内容');
    }
  }
  if (issues.length) return { ok: false, issues, message: issues.join('；'), data };
  return { ok: true, issues: [], message: 'Constitution 文件结构与非占位校验通过（P0 内容合规由人工评审与独立 Critic 核对）', data };
}

function isRealCalendarDate(s: string): boolean {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isExceptionValid(ctx: RepoContext, exId: string, requireAllowEffective: boolean): { ok: boolean; reason?: string } {
  const id = String(exId || '').trim();
  if (!id || !idFullRegex('EXCEPTION').test(id)) return { ok: false, reason: `例外编号格式非法：${id || '(空)'}（须符合契约 EX-YYYY-NNN）` };
  // v3 统一例外记录：优先校验 .sdlc/exceptions/<id>.json（字段/登记人公钥签名/状态/有效期/目标哈希/补偿任务）。
  const recAbs = path.join(ctx.repoRoot, '.sdlc', 'exceptions', `${id}.json`);
  if (fs.existsSync(recAbs)) {
    const v = validateExceptionRecord(ctx.repoRoot, recAbs);
    if (!v.ok) return { ok: false, reason: `例外 ${id} 不可用（${v.rule_id || 'EXCEPTION-INVALID'}）：${v.message}` };
    if (requireAllowEffective) {
      const allow = v.record?.allow_effective;
      const allowOk = allow === true || ['true', '1', 'yes', '是'].includes(String(allow ?? '').trim().toLowerCase());
      if (!allowOk) return { ok: false, reason: `例外 ${id} 未声明 allow_effective=true（不满足开放问题放行）` };
    }
    return { ok: true };
  }
  // strict 模式完全禁用未签名 legacy docs/00-governance/exceptions.md，只认 .sdlc/exceptions/<id>.json 签名记录。
  if (strictActorsEnabled(ctx.repoRoot)) {
    return { ok: false, reason: `例外 ${id} 未在 .sdlc/exceptions/${id}.json 登记；严格模式不接受未签名 legacy docs/00-governance/exceptions.md 行` };
  }
  // legacy 兼容（仅显式 strict:false + strict_reason 项目）：严格校验 legacy 登记行字段。
  const row = ctx.exceptions.get(id);
  if (!row) return { ok: false, reason: `例外 ${id} 未在 .sdlc/exceptions/${id}.json 或 docs/00-governance/exceptions.md 登记` };
  const findCol = (label: string) => {
    const k = Object.keys(row).find(h => colIndex([h], label) >= 0);
    return k ? String(row[k] ?? '').trim() : '';
  };
  const statusRaw = findCol('状态');
  const status = statusRaw.toLowerCase();
  const activeStatuses = ['有效', 'active'];
  if (!activeStatuses.includes(status) && !activeStatuses.includes(statusRaw)) {
    return { ok: false, reason: `例外 ${id} legacy 行状态必须为明确有效枚举（有效/active），实际=${statusRaw || '(空)'}` };
  }
  const dueRaw = findCol('到期日') || findCol('有效期');
  const due = dueRaw.slice(0, 10);
  if (!isRealCalendarDate(due)) return { ok: false, reason: `例外 ${id} legacy 行到期日不是真实合法日历日期：${dueRaw || '(空)'}` };
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  if (due < today) return { ok: false, reason: `例外 ${id} legacy 行已过期：${due}` };
  for (const label of ['批准人', '登记人']) {
    const v = findCol(label);
    if (!v || v === '—' || v === '-' || v.includes('<') || /_{2,}/.test(v)
      || /^(?:TODO|TBD|FIXME|待填写|待填|请填写|替换为|占位|占位符)$/i.test(v)
      || /请填写|替换为|待填写|占位/.test(v)
      || new RegExp(STATUS.forbiddenSignerCodePattern).test(v)) {
      return { ok: false, reason: `例外 ${id} legacy 行的 ${label} 必须为有效自然人（非空、非占位、非角色码），实际=${v || '(空)'}` };
    }
  }
  if (requireAllowEffective) {
    const allow = findCol('allow_effective');
    if (!['true', 'TRUE', '是'].includes(allow)) return { ok: false, reason: `例外 ${id} legacy 行未声明 allow_effective=true（实际=${allow || '(空)'}）` };
  }
  return { ok: true };
}

export function computeDirectUpstreamDocs(doc: Doc, ctx: RepoContext): Doc[] {
  const codes = new Set<string>();
  const addFromVal = (val: unknown, kinds: string[]) => {
    for (const item of asStringList(val)) {
      for (const k of kinds) for (const id of extractIds(item, k)) codes.add(id);
    }
  };
  addFromVal(doc.fields['所属总纲'], ['PRD']);
  addFromVal(doc.fields['所属模块'], ['MOD']);
  addFromVal(doc.fields['所属特性'], ['FEAT']);
  addFromVal(doc.fields['对应特性'], ['FEAT']);
  addFromVal(doc.fields['对应需求'], ['MOD', 'FEAT']);
  addFromVal(doc.fields['所属技术方案'], ['TD']);
  addFromVal(doc.fields['关联技术方案'], ['TD']);

  const result: Doc[] = [];
  const seen = new Set<string>();
  for (const code of Array.from(codes).sort()) {
    if (code === doc.code) continue;
    const list = ctx.docsByCode.get(code) || [];
    for (const d of list) {
      if (d.code === doc.code || seen.has(d.code!)) continue;
      seen.add(d.code!);
      result.push(d);
    }
  }
  return result;
}

export function currentUpstreamSnapshot(doc: Doc, ctx: RepoContext): Array<{ code: string; content_sha256: string }> {
  return computeDirectUpstreamDocs(doc, ctx)
    .filter(d => d.status !== 'deprecated')
    .map(d => ({ code: d.code!, content_sha256: computeContentHash(d.raw) }))
    .sort((a, b) => a.code.localeCompare(b.code, 'en'));
}

export { computeContentHash, colIndex };
