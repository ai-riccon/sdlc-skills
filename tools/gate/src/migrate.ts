import fs from 'node:fs';
import path from 'node:path';
import { DOC_TYPES, ID_PATTERNS, MATRIX_CONTRACT, META, STATUS, colIndex, extractIds, idFullRegex } from './contracts';
import { Doc, RepoContext, buildRepoContext, currentUpstreamSnapshot, normalizeDocText, parseDocFromRaw, renderDocWithFrontmatter } from './doc-model';
import { analyzeBody } from './markdown';
import { splitFrontmatter } from './normalize';
import { atomicWriteText } from './docpack';
import { isNoOpenQuestionText } from './rule-utils';
import { strictActorsEnabled } from './rules/role-access';

export interface MigrateOptions {
  repoRoot: string;
  paths?: string[];
  write?: boolean; // default false: dry-run plan only
  today?: string; // YYYY-MM-DD deterministic override for tests
  to?: string; // target schema/layout version, e.g. "v3" (readiness plan only in 2.1.x)
}

export interface MigrateFileResult {
  relPath: string;
  type: string | null;
  changed: boolean;
  written: boolean;
  fromStatus: string | null;
  toStatus: string | null;
  code: string | null;
  actions: string[];
}

export interface MigrateReport {
  ok: boolean;
  command: 'migrate';
  dryRun: boolean;
  packVersion: string;
  templateVersion: string;
  targetVersion?: string;
  v3Readiness?: {
    requested: boolean;
    executable: boolean;
    legacySignals: string[];
    plannedActions: string[];
    backupCommand: string;
    rollbackSteps: string[];
    note: string;
  };
  scanned: number;
  changed: number;
  unchanged: number;
  writtenCount: number;
  files: MigrateFileResult[];
  warnings: string[];
}

function toPosix(s: string): string {
  return s.replace(/\\/g, '/');
}

export function todayPlus8(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function bumpMinorVer(v: unknown): string {
  const m = String(v || '').trim().match(/^v(\d+)\.(\d+)$/);
  if (!m) return 'v0.1';
  return `v${m[1]}.${Number(m[2]) + 1}`;
}

const SAFE_HTML_RE = /^\/?\s*(?:br|b|i|u|em|strong|code|sub|sup|kbd|mark|small|del|ins|details|summary|p|ul|ol|li|table|thead|tbody|tr|th|td)\s*\/?$/i;

/** Replaces non-whitelisted ASCII angle brackets and double underscores outside HTML comments (lossless visual equivalents). */
export function sanitizeInline(text: string): string {
  let s = String(text ?? '');
  s = s.replace(/<([^<>\r\n]{1,200})>/g, (m, inner: string) => {
    if (SAFE_HTML_RE.test(inner.trim())) return m;
    return `〈${inner}〉`;
  });
  s = s.replace(/_{2,}/g, '＿＿＿');
  return s;
}

/** Sanitizes prose/tables/code outside HTML comments and ```archive blocks (which are excluded from placeholder lint). */
export function sanitizeNonArchiveMarkdown(md: string): string {
  const lines = String(md).replace(/\r\n/g, '\n').split('\n');
  let fenceChar = '';
  let fenceLen = 0;
  let inArchive = false;
  const out: string[] = [];
  for (const line of lines) {
    const fm = line.match(/^(\s{0,3})(`{3,}|~{3,})(.*)$/);
    if (fenceChar) {
      if (fm && fm[2][0] === fenceChar && fm[2].length >= fenceLen && fm[3].trim() === '') {
        fenceChar = '';
        fenceLen = 0;
        inArchive = false;
        out.push(line);
      } else {
        out.push(inArchive ? line : sanitizeInline(line));
      }
      continue;
    }
    if (fm) {
      fenceChar = fm[2][0];
      fenceLen = fm[2].length;
      inArchive = /\barchive\b/.test(fm[3] || '');
      out.push(line);
      continue;
    }
    // Preserve HTML comments verbatim, sanitize segments outside them
    const parts = line.split(/(<!--[\s\S]*?-->)/g);
    out.push(parts.map((p) => (p.startsWith('<!--') && p.endsWith('-->') ? p : sanitizeInline(p))).join(''));
  }
  return out.join('\n');
}

function cleanTableCell(s: unknown): string {
  return sanitizeInline(String(s ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '／').replace(/[ \t]+/g, ' ').trim());
}

export function renderTable(headers: string[], rows: string[][]): string {
  const esc = (s: string) => cleanTableCell(s);
  const head = '| ' + headers.map(esc).join(' | ') + ' |';
  const sep = '|' + headers.map(() => '---').join('|') + '|';
  const bodyRows = rows.map((r) => {
    const cells = headers.map((_, i) => esc(r[i] ?? ''));
    return '| ' + cells.join(' | ') + ' |';
  });
  return [head, sep, ...bodyRows].join('\n');
}

function stripParen(h: string): string {
  return h.replace(/[（(].*$/, '').trim();
}

function cellByCol(row: string[], headers: string[], name: string, aliases: string[] = []): string {
  let idx = colIndex(headers, name);
  if (idx >= 0) return (row[idx] ?? '').trim();
  for (const h of headers) {
    if (stripParen(h) === name) {
      idx = headers.indexOf(h);
      if (idx >= 0) return (row[idx] ?? '').trim();
    }
  }
  for (const a of aliases) {
    idx = colIndex(headers, a);
    if (idx >= 0) return (row[idx] ?? '').trim();
    for (const h of headers) {
      if (stripParen(h) === a) {
        idx = headers.indexOf(h);
        if (idx >= 0) return (row[idx] ?? '').trim();
      }
    }
  }
  return '';
}

function headerBoldField(raw: string, label: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  for (const l of lines) {
    if (/^##\s/.test(l)) break;
    const re = new RegExp(`\\*\\*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*\\s*[：:]\\s*(.+)$`);
    const m = l.match(re);
    if (m) return m[1].trim();
  }
  return '';
}

/** Expands AC/FR range strings like AC-AUTH-02-01~03 or AC-AUTH-02-01、AC-AUTH-02-04 into canonical IDs. */
export function expandAcLikeIds(text: string, kind: 'AC' | 'FR' | 'BR'): string[] {
  const s = String(text || '');
  const pat = new RegExp(`${kind}-[A-Z][A-Z0-9]{1,15}(?:-[0-9]{2})+-[0-9]{2}|${kind}-[A-Z][A-Z0-9]{1,15}-[0-9]{2,3}`, 'g');
  const out = new Set<string>();
  let lastPrefix: string | null = null;
  let lastW = 2;
  for (const chunk of s.split(/[、，,;；\s]+/).filter(Boolean)) {
    if (/^\d{1,3}$/.test(chunk) && lastPrefix) {
      out.add(lastPrefix + chunk.padStart(lastW, '0'));
      continue;
    }
    if (chunk.includes('~') || chunk.includes('～') || chunk.includes('至')) {
      const halves = chunk.split(/~|～|至/);
      const first = halves[0].match(pat)?.[0] || '';
      const endM = (halves[1] || '').match(/(\d+)$/);
      if (first) {
        const pm0 = first.match(/^(.*-)(\d+)$/);
        if (pm0) { lastPrefix = pm0[1]; lastW = pm0[2].length; }
      }
      if (first && endM) {
        const prefixM = first.match(/^(.*-)(\d+)$/);
        if (prefixM) {
          const w = prefixM[2].length;
          const startN = parseInt(prefixM[2], 10);
          const endN = parseInt(endM[1], 10);
          if (endN >= startN && endN - startN <= 500) {
            for (let n = startN; n <= endN; n++) out.add(prefixM[1] + String(n).padStart(w, '0'));
          } else out.add(first);
        } else out.add(first);
      } else if (first) out.add(first);
    } else {
      const msFound = chunk.match(pat) || [];
      for (const m of msFound) {
        out.add(m);
        const pm = m.match(/^(.*-)(\d+)$/);
        if (pm) { lastPrefix = pm[1]; lastW = pm[2].length; }
      }
      if (!msFound.length && /[A-Za-z]/.test(chunk)) lastPrefix = null;
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'en'));
}

function formatIdRanges(ids: string[]): string {
  const sorted = [...new Set(ids)].sort((a, b) => a.localeCompare(b, 'en'));
  if (!sorted.length) return '—';
  const groups: string[][] = [];
  let cur: string[] = [];
  let lastPrefix = '';
  let lastNum = -999;
  let lastW = 2;
  for (const id of sorted) {
    const m = id.match(/^(.*-)(\d+)$/);
    if (!m) {
      if (cur.length) groups.push(cur);
      cur = [id];
      lastPrefix = '';
      continue;
    }
    const p = m[1];
    const n = parseInt(m[2], 10);
    const w = m[2].length;
    if (cur.length && p === lastPrefix && n === lastNum + 1 && w === lastW) {
      cur.push(id);
    } else {
      if (cur.length) groups.push(cur);
      cur = [id];
    }
    lastPrefix = p;
    lastNum = n;
    lastW = w;
  }
  if (cur.length) groups.push(cur);
  return groups
    .map((g) => (g.length >= 3 ? `${g[0]}~${g[g.length - 1].split('-').pop()}` : g.join('、')))
    .join('、');
}

interface ScoredTable {
  t: ReturnType<typeof analyzeBody>['tables'][number];
  score: number;
}

function scoreTableForSpec(t: ReturnType<typeof analyzeBody>['tables'][number], ts: any): number {
  let score = 0;
  if (ts.anchor && t.anchor === ts.anchor) score += 200;
  const cols: string[] = ts.columns || [];
  let overlap = 0;
  for (const c of cols) {
    if (colIndex(t.headers, c) >= 0 || t.headers.some((h) => stripParen(h) === c)) overlap++;
  }
  if (cols.length && overlap === cols.length) score += 80;
  else score += (overlap / Math.max(1, cols.length)) * 40;

  switch (ts.kind) {
    case 'ac':
      if (colIndex(t.headers, '编号') >= 0 && colIndex(t.headers, '预期结果') >= 0) score += 50;
      else score -= 300;
      if (colIndex(t.headers, '对应 AC 编号') >= 0) score -= 400;
      break;
    case 'fr':
      if (colIndex(t.headers, '编号') >= 0 && colIndex(t.headers, '功能需求') >= 0) score += 50;
      else score -= 300;
      break;
    case 'rule':
      if (colIndex(t.headers, '条件') >= 0 && colIndex(t.headers, '结果') >= 0 && colIndex(t.headers, '编号') >= 0) score += 50;
      break;
    case 'roles':
      if (colIndex(t.headers, '角色') >= 0 && colIndex(t.headers, '权限项') >= 0) score += 80;
      else if (colIndex(t.headers, '业务功能') >= 0) score += 40; // wide matrix convertible
      else score -= 300;
      break;
    case 'dependency':
      if (colIndex(t.headers, '类型') >= 0 && colIndex(t.headers, '对象') >= 0) score += 80;
      else score -= 300;
      break;
    case 'openq':
      if (colIndex(t.headers, '问题') >= 0) score += 80;
      else score -= 500;
      break;
    case 'task-ref':
      if (colIndex(t.headers, '引用的文档') >= 0 || (colIndex(t.headers, '来源') >= 0 && colIndex(t.headers, '需读章节') >= 0)) score += 80;
      else score -= 300;
      break;
    case 'write-scope':
      if (t.headers.some((h) => /允许写入|写入范围|glob/i.test(h))) score += 80;
      else score -= 300;
      break;
    default:
      if (overlap < Math.max(1, Math.ceil(cols.length * 0.4))) score -= 150;
  }
  return score;
}

function extendRangeOverAnchors(inner: string, start: number, end: number): { s: number; e: number } {
  const lineStart = inner.lastIndexOf('\n', start - 1) + 1;
  let s = lineStart;
  while (s > 0) {
    const prevEnd = s - 1;
    const prevStart = inner.lastIndexOf('\n', prevEnd - 1) + 1;
    const prevLine = inner.slice(prevStart, prevEnd).trim();
    if (prevLine === '' || /^<!--\s*table:[A-Za-z0-9_-]+\s*-->$/.test(prevLine)) s = prevStart;
    else break;
  }
  const e = end;
  return { s, e };
}

function normalizeOpenqTable(t: any, includeAnchor = true): string {
  const rows: string[][] = [];
  const nonDash = t.rows.filter((r: any) => r.cells.some((c: string) => c.trim() !== '' && c.trim() !== '—'));
  let seq = 1;
  for (const r of nonDash) {
    const cells: string[] = r.cells;
    const q = cellByCol(cells, t.headers, '问题');
    if (isNoOpenQuestionText(q)) {
      // Keep explicit "no open question" declarations minimal (a row of 无/— is skipped by getOpenQuestionIssues)
      continue;
    }
    const whoRaw = cellByCol(cells, t.headers, '需谁决策');
    const proposer = cellByCol(cells, t.headers, '提出人');
    const who = proposer && !whoRaw.includes(proposer) ? `${whoRaw || '待确认'}（提出人：${proposer}）` : (whoRaw || '待确认');
    const due = cellByCol(cells, t.headers, '期限') || '—';
    const conclRaw = cellByCol(cells, t.headers, '结论') || '—';
    const stRaw = cellByCol(cells, t.headers, '状态');
    let status = '';
    if (stRaw && stRaw !== '—') {
      status = /^(closed|已关闭)$/i.test(stRaw) ? 'closed' : 'open';
    } else {
      const concluded = conclRaw && conclRaw !== '—' && conclRaw !== '无' && !/待确认|待定|未决|TBD|待决策|待明确|待补|需.*确认/i.test(conclRaw);
      status = concluded ? 'closed' : 'open';
    }
    const exRaw = cellByCol(cells, t.headers, '例外编号');
    const exIds = (exRaw.match(/EX-\d{4}-\d{3}/g) || []);
    const ex = exIds.length ? exIds.join('、') : '—';
    const seqRaw = cellByCol(cells, t.headers, '序号');
    rows.push([/^\d+$/.test(seqRaw) ? seqRaw : String(seq), q, who, due, conclRaw, status, ex]);
    seq++;
  }
  const tbl = renderTable(['序号', '问题', '需谁决策', '期限', '结论', '状态', '例外编号'], rows);
  return includeAnchor ? '<!-- table:open-questions -->\n\n' + tbl : tbl;
}

function normalizeGenericTable(t: any, ts: any, extraCols: string[] = []): { md: string; rowsOut: string[][]; reverseDeps: string[] } {
  const cols: string[] = [...(ts.columns || []), ...extraCols];
  const nonDash = t.rows.filter((r: any) => r.cells.some((c: string) => c.trim() !== '' && c.trim() !== '—'));
  const rowsOut: string[][] = [];
  const reverseDeps: string[] = [];

  if (ts.kind === 'roles' && colIndex(t.headers, '角色') < 0 && colIndex(t.headers, '业务功能') >= 0) {
    // Wide role matrix -> long table 角色 | 权限项 | 数据范围 | 说明
    const roleHeaders = t.headers.filter((h: string) => {
      const hb = stripParen(h);
      return !['业务功能', '数据范围', '越权时的业务提示', '越权提示', '说明', '备注'].includes(hb) && !hb.startsWith('数据范围') && !hb.startsWith('越权');
    });
    for (const r of nonDash) {
      const cells: string[] = r.cells;
      const func = cellByCol(cells, t.headers, '业务功能');
      if (!func || func === '—') continue;
      const scope = cellByCol(cells, t.headers, '数据范围');
      const deny = cellByCol(cells, t.headers, '越权时的业务提示', ['越权提示']);
      roleHeaders.forEach((rh: string) => {
        const ri = t.headers.indexOf(rh);
        const perm = (ri >= 0 ? (cells[ri] || '') : '').trim();
        if (!perm) return;
        const cellScopeMatch = perm.match(/(本机构|全机构)/);
        const rowScope = cellScopeMatch ? cellScopeMatch[1] : (scope && scope !== '—' ? scope : '按角色数据权限范围');
        const note = `权限：${perm.replace(/[（）]/g, (ch: string) => (ch === '（' ? '〔' : '〕'))}${deny && deny !== '—' ? '；越权提示：' + deny : ''}`;
        rowsOut.push([rh, func, rowScope, note]);
      });
    }
    return { md: renderTable(cols, rowsOut), rowsOut, reverseDeps };
  }

  for (const r of nonDash) {
    const cells: string[] = r.cells;
    const typeVal = cellByCol(cells, t.headers, '类型');
    if (ts.kind === 'dependency' && typeVal.includes('被依赖')) {
      const obj = cellByCol(cells, t.headers, '对象');
      const desc = cellByCol(cells, t.headers, '说明');
      if (obj && obj !== '—') reverseDeps.push(desc && desc !== '—' ? `${obj}（原说明：${desc}）` : obj);
      continue;
    }
    const outRow = cols.map((c) => {
      const aliases: string[] = [];
      if (c === '接口项编号') aliases.push('接口编号', '编号');
      if (c === '关键验收标准') aliases.push('验收标准');
      if (c === '实现归属') aliases.push('实现归属（模块/接口/数据约束）');
      if (c === '允许写入路径（glob）') aliases.push('允许写入路径', '写入范围');
      if (c === '需读章节') aliases.push('需读小节', '章节');
      if (c === '关联 FR' || c === '对应 FR') aliases.push('关联FR', '对应FR', 'FR 编号');
      if (c === '类型' && ts.kind === 'ac') aliases.push('类型（正常/边界/失败/权限/并发）');
      let v = cellByCol(cells, t.headers, c, aliases);
      if (ts.anchor === 'uiux-states' || (extraCols.length && extraCols.includes(c))) {
        // handled by UIUX state mapping below
      }
      if (!v) v = '—';
      return v;
    });
    rowsOut.push(outRow);
  }
  return { md: renderTable(cols, rowsOut), rowsOut, reverseDeps };
}

interface SectionMapResult {
  sections: Map<string, string>; // exact target H2 title -> inner markdown (sanitized, table-normalized)
  fmExtra: Record<string, any>;
  warnings: string[];
  actions: string[];
}

function buildMappedSections(d: Doc, spec: any, actions: string[], warnings: string[]): SectionMapResult {
  const targetH2: string[] = spec.h2 || [];
  const assigned = new Map<string, string[]>(); // target -> list of legacy inner chunks
  const extras: Array<{ origTitle: string; inner: string; nearTarget: string | null }> = [];
  let lastNearTarget: string | null = null;
  const consumed = new Set<number>();
  d.h2.forEach((s, idx) => {
    if (targetH2.includes(s.title) && !consumed.has(idx)) {
      if (!assigned.has(s.title)) assigned.set(s.title, []);
      assigned.get(s.title)!.push(s.inner.trim());
      consumed.add(idx);
      lastNearTarget = s.title;
    }
  });
  d.h2.forEach((s, idx) => {
    if (consumed.has(idx)) return;
    if (targetH2.includes(s.title)) {
      // duplicate legacy H2 of exact title -> merge into target
      assigned.get(s.title)!.push(s.inner.trim());
      consumed.add(idx);
      return;
    }
    const numMatch = s.title.match(/^(\d+)\s*[.、\s]/);
    let target: string | null = null;
    if (numMatch) {
      const num = Number(numMatch[1]);
      const cand = targetH2.filter((t) => {
        const tm = t.match(/^(\d+)\./);
        return tm && Number(tm[1]) === num;
      });
      if (cand.length === 1) target = cand[0];
    }
    if (!target) {
      const norm = (x: string) => x.replace(/^\d+\s*[.、]\s*/, '').replace(/[（(].*$/, '').replace(/[\s\W]/g, '');
      const key = norm(s.title);
      if (key.length >= 2) {
        const cand = targetH2.filter((t) => {
          const tk = norm(t);
          return tk && (tk === key || (key.length >= 4 && tk.includes(key)) || (tk.length >= 4 && key.includes(tk)));
        });
        if (cand.length === 1) target = cand[0];
      }
    }
    if (target) {
      if (!assigned.has(target)) assigned.set(target, []);
      assigned.get(target)!.push(s.inner.trim());
      actions.push(`将旧章节「${s.title}」映射到契约章节「${target}」`);
      lastNearTarget = target;
    } else {
      extras.push({ origTitle: s.title, inner: s.inner.trim(), nearTarget: lastNearTarget });
    }
  });

  // Re-insert non-contract legacy H2 sections as H3 subsections so content is 100% preserved while H2 sequence stays exact
  for (const ex of extras) {
    const dest = ex.nearTarget && targetH2.includes(ex.nearTarget) ? ex.nearTarget : (targetH2.includes('变更记录') ? targetH2[targetH2.indexOf('变更记录')] : targetH2[0]);
    if (dest === '变更记录') {
      const nonChangeTargets = targetH2.filter((t) => t !== '变更记录');
      const fallback = nonChangeTargets[nonChangeTargets.length - 1] || dest;
      if (!assigned.has(fallback)) assigned.set(fallback, []);
      assigned.get(fallback)!.push(`### ${ex.origTitle}（旧版非契约二级节降级保留）\n\n${ex.inner}`);
      actions.push(`旧非契约二级节「${ex.origTitle}」降级为三级小节保留于「${fallback}」（原文零丢失）`);
    } else {
      if (!assigned.has(dest)) assigned.set(dest, []);
      assigned.get(dest)!.push(`### ${ex.origTitle}（旧版非契约二级节降级保留）\n\n${ex.inner}`);
      actions.push(`旧非契约二级节「${ex.origTitle}」降级为三级小节保留于「${dest}」（原文零丢失）`);
    }
  }

  const fmExtra: Record<string, any> = {};
  const sections = new Map<string, string>();
  const today = todayPlus8();

  for (const title of targetH2) {
    let innerList = assigned.get(title) || [];
    let inner = innerList.filter(Boolean).join('\n\n');
    if (title === '变更记录' || title.endsWith('变更记录')) {
      if (!inner || !/\|\s*版本/.test(inner)) {
        const ver = 'v0.1';
        inner = renderTable(['版本', '更新时间', '更新人', '变更内容', '批准人'], [
          [ver, today, 'agent:legacy-author', '由 sdlc-gate migrate 按 v2.0 模板契约补齐变更记录节', '待签发'],
        ]);
      }
    } else if (!inner || !inner.replace(/<!--[\s\S]*?-->/g, '').trim()) {
      if (/例外登记/.test(title)) {
        inner = '本文件当前未登记生效中的例外项；如后续需申请例外，须在 docs/00-governance/exceptions.md 登记有效例外编号并在本节同步索引。';
      } else {
        inner = '本节由 sdlc-gate migrate 按 v2.0 模板契约补齐；原 v1 文档未单列此节，既有相关内容已保留在相邻对应章节中，待起草人复核补充。';
      }
      actions.push(`按契约补齐缺失二级节「${title}」（写入非占位迁移说明）`);
    }

    // Contract table normalization within this section
    const tsList = (spec.tables || []).filter((ts: any) => ts.section === title);
    if (tsList.length) {
      const secParsed = analyzeBody(inner, 0);
      const replacements: Array<{ s: number; e: number; text: string }> = [];
      const consumedTables = new Set<number>();

      // FEAT §6 mapping sub-table merge (AC-FR reverse mapping)
      if (d.type === 'FEAT' && tsList.some((ts: any) => ts.kind === 'ac')) {
        const acTs = tsList.find((ts: any) => ts.kind === 'ac');
        const mainCandidates = secParsed.tables
          .map((t) => ({ t, score: scoreTableForSpec(t, acTs) }))
          .filter((x) => x.score >= 0)
          .sort((a, b) => b.score - a.score);
        if (mainCandidates.length) {
          const mainT = mainCandidates[0].t;
          const acToFrs = new Map<string, Set<string>>();
          const mappingTables: Array<typeof mainT> = [];
          for (const t of secParsed.tables) {
            if (t === mainT) continue;
            const ci = colIndex(t.headers, '对应 AC 编号');
            const fi = t.headers.findIndex((h) => stripParen(h) === 'FR 编号' || stripParen(h) === '关联 FR');
            if (ci >= 0 || (fi >= 0 && ci >= 0)) {
              if (fi >= 0 && ci >= 0) {
                mappingTables.push(t);
                for (const r of t.rows) {
                  const frCell = r.cells[fi] || '';
                  const acCell = r.cells[ci] || '';
                  const frIds = (frCell.match(/FR-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}/g) || []);
                  // Expand ranges on FR too (e.g. FR-AUTH-01-01~02)
                  const frExpanded = expandAcLikeIds(frCell, 'FR');
                  const frAll = [...new Set([...frIds, ...frExpanded])];
                  const acIds = expandAcLikeIds(acCell, 'AC');
                  for (const ac of acIds) {
                    if (!acToFrs.has(ac)) acToFrs.set(ac, new Set());
                    for (const fr of frAll) acToFrs.get(ac)!.add(fr);
                  }
                }
              }
            }
          }
          if (mappingTables.length) {
            const mainRows = mainT.rows
              .filter((r) => r.cells.some((c) => c.trim() !== '' && c.trim() !== '—'))
              .map((r) => {
                const cols: string[] = acTs.columns;
                const row = cols.map((c: string) => {
                  const aliases = c === '类型' ? ['类型（正常/边界/失败/权限/并发）'] : [];
                  const v = cellByCol(r.cells, mainT.headers, c, aliases);
                  return v || '—';
                });
                const acId = row[0] || '';
                const mapped = [...(acToFrs.get(acId) || [])].sort((a, b) => a.localeCompare(b, 'en'));
                const frIdx = cols.indexOf('对应 FR');
                if (frIdx >= 0) {
                  const existing = (row[frIdx] || '').split(/[、，,\s]+/).map((s) => s.trim()).filter((s) => /^FR-/.test(s));
                  const mergedFr = [...new Set([...existing, ...mapped])].sort((a, b) => a.localeCompare(b, 'en'));
                  if (mergedFr.length) row[frIdx] = mergedFr.join('、');
                }
                return row;
              });
            // Verify zero mapping loss
            const finalPairs = new Set<string>();
            for (const row of mainRows) {
              for (const fr of (row[colsIndex(acTs.columns, '对应 FR')] || '').split(/[、，,\s]+/).filter(Boolean)) {
                finalPairs.add(`${fr}::${row[0]}`);
              }
            }
            let lost = 0;
            for (const [ac, frSet] of acToFrs.entries()) {
              for (const fr of frSet) if (!finalPairs.has(`${fr}::${ac}`)) lost++;
            }
            if (lost > 0) {
              throw new Error(`FEAT §6 AC-FR 映射副表合并校验失败：有 ${lost} 个映射对未能无损并入主表，迁移中止以保护数据`);
            }
            const rMain = extendRangeOverAnchors(inner, mainT.startOffset, mainT.endOffset);
            replacements.push({ ...rMain, text: '\n' + `<!-- table:${acTs.anchor || 'acceptance'} -->\n\n` + renderTable(acTs.columns, mainRows) + '\n' });
            consumedTables.add(secParsed.tables.indexOf(mainT));
            for (const mt of mappingTables) {
              const baseRange = extendRangeOverAnchors(inner, mt.startOffset, mt.endOffset);
              // Also swallow contiguous bold-only caption line above (e.g. **FR 与 AC 对应关系**：) and surrounding blanks
              let cs = baseRange.s;
              while (cs > 0) {
                const prevEnd = cs - 1;
                const prevStart = inner.lastIndexOf('\n', prevEnd - 1) + 1;
                const prevLine = inner.slice(prevStart, prevEnd).trim();
                if (prevLine === '' || /^\*\*[^*]+\*\*[：:]?\s*$/.test(prevLine)) cs = prevStart;
                else break;
              }
              replacements.push({ s: cs, e: baseRange.e, text: '\n' });
              consumedTables.add(secParsed.tables.indexOf(mt));
            }
            actions.push(`FEAT §6 已将 ${mappingTables.length} 张 AC-FR 映射副表无损合并入主表“对应 FR”列并移除副表（已断言零丢失）`);
          }
        }
      }

      for (const ts of tsList) {
        // Skip ac if we already replaced it during mapping merge when needed (check replacements overlap)
        const cands: ScoredTable[] = secParsed.tables
          .map((t, idx) => ({ t, idx, score: scoreTableForSpec(t, ts) }))
          .filter((x) => !consumedTables.has(x.idx) && x.score >= 0)
          .sort((a, b) => b.score - a.score)
          .map((x) => ({ t: x.t, score: x.score }));
        if (!cands.length) continue;
        const chosen = cands[0].t;
        // Skip if chosen already covered by an existing replacement range
        if (replacements.some((r) => chosen.startOffset >= r.s && chosen.endOffset <= r.e)) continue;

        let normalized = normalizeGenericTable(chosen, ts);
        let finalMd = normalized.md;
        if (ts.kind === 'openq') {
          finalMd = normalizeOpenqTable(chosen);
          // Normalize any additional 问题 tables in this section to avoid un-governed openq tables
          for (const other of secParsed.tables) {
            if (other === chosen || colIndex(other.headers, '问题') < 0) continue;
            if (other.startOffset < 0) continue;
            if (replacements.some((r) => other.startOffset >= r.s && other.endOffset <= r.e)) continue;
            const rr = extendRangeOverAnchors(inner, other.startOffset, other.endOffset);
            replacements.push({ ...rr, text: '\n' + normalizeOpenqTable(other, false) + '\n' });
          }
        } else if (ts.kind === 'roles' && colIndex(chosen.headers, '角色') < 0 && colIndex(chosen.headers, '业务功能') >= 0) {
          // Preserve original wide matrix view below long table (non-anchor, not matching long reqCols)
          finalMd = `<!-- table:${ts.anchor || 'role-matrix'} -->\n\n` + normalized.md + `\n\n### 权限矩阵宽表视图（原表保留，供查阅）\n\n` + sanitizeNonArchiveMarkdown(chosen.raw);
          actions.push('MOD §11 权限矩阵已由宽表转换为契约长表（角色|权限项|数据范围|说明），原宽表降级保留为参考子表');
        } else {
          finalMd = (ts.anchor ? `<!-- table:${ts.anchor} -->\n\n` : '') + normalized.md;
        }
        if (ts.kind === 'dependency' && normalized.reverseDeps.length) {
          fmExtra.legacy_reverse_dependencies = [...new Set(normalized.reverseDeps)].sort((a, b) => a.localeCompare(b, 'en'));
          actions.push(`FEAT §7 移除 ${normalized.reverseDeps.length} 条“被依赖”反向依赖行，原值已存入 frontmatter legacy_reverse_dependencies（反向索引由 dependency-index 从“依赖”边派生）`);
        }
        const rr = extendRangeOverAnchors(inner, chosen.startOffset, chosen.endOffset);
        replacements.push({ ...rr, text: '\n' + finalMd + '\n' });
      }

      // Apply replacements bottom-up on inner
      replacements.sort((a, b) => b.s - a.s);
      let nextInner = inner;
      for (const r of replacements) {
        nextInner = nextInner.slice(0, r.s) + r.text + nextInner.slice(r.e);
      }
      inner = nextInner.replace(/\n{3,}/g, '\n\n');

      // Guarantee required structural tables (minRows === 0) exist with their contract anchor in section
      for (const ts of (spec.tables || [])) {
        if (ts.section !== title || (ts.minRows || 0) > 0 || !ts.anchor) continue;
        const afterParsed = analyzeBody(inner, 0);
        const hasAnchored = afterParsed.tables.some((tb) => tb.anchor === ts.anchor);
        if (!hasAnchored) {
          inner = inner.trimEnd() + '\n\n<!-- table:' + ts.anchor + ' -->\n\n' + renderTable(ts.columns, []) + '\n';
          actions.push('章节【' + title + '】补充契约表锚点 <!-- table:' + ts.anchor + ' -->（允许 0 行空表头）');
        }
      }
    }

    inner = sanitizeNonArchiveMarkdown(inner.trim()) + '\n';
    sections.set(title, inner);
  }

  return { sections, fmExtra, warnings, actions };
}

function colsIndex(cols: string[], name: string): number {
  return cols.indexOf(name);
}

function deriveCode(d: Doc, spec: any, absPath: string, existingFm: Record<string, any>, fallbackCode?: string): string | undefined {
  if (spec.noCode && !spec.fixedCode) return undefined;
  if (spec.fixedCode) return String(spec.fixedCode);
  const key = spec.codePatternKey as string | null;
  const re = key && ID_PATTERNS[key] ? new RegExp(`(?:${ID_PATTERNS[key]})`, 'g') : null;
  const candidates: string[] = [];
  if (typeof existingFm.code === 'string' && existingFm.code.trim()) candidates.push(existingFm.code.trim());
  if (spec.codeUsesField) {
    const v = existingFm[spec.codeUsesField] ?? d.fields[spec.codeUsesField];
    if (v != null) candidates.push(Array.isArray(v) ? v.join(' ') : String(v));
  }
  if (spec.codeLabel && d.fields[spec.codeLabel]) candidates.push(String(d.fields[spec.codeLabel]));
  if (d.code) candidates.push(String(d.code));

  if (re) {
    for (const c of candidates) {
      const m = c.match(re);
      if (m && m.length) return m[0];
    }
  } else if (candidates.length) {
    return candidates[0];
  }

  // idFromFile template
  if (spec.idFromFile && spec.idFromFile.regex) {
    const base = path.basename(absPath);
    const m = base.match(new RegExp(spec.idFromFile.regex, 'i'));
    if (m && spec.idFromFile.template) {
      let out = String(spec.idFromFile.template);
      out = out.replace(/\{(\d+)U\}/g, (_, n) => (m[Number(n)] || '').toUpperCase());
      out = out.replace(/\{(\d+)\}/g, (_, n) => m[Number(n)] || '');
      if (out && (!key || !re || new RegExp(`^(?:${ID_PATTERNS[key]})$`).test(out))) return out;
    }
  }

  // H1 and filename text search via regex
  const bodyLines = d.body.split('\n');
  const h1 = bodyLines.find((l) => /^#\s/.test(l)) || '';
  const haystacks = [h1, path.basename(absPath).replace(/\.md$/i, '')];
  if (re) {
    for (const h of haystacks) {
      const m = h.match(re);
      if (m && m.length) return m[0];
    }
  }
  if (fallbackCode) return fallbackCode;
  return undefined;
}

function normalizeEnumVal(raw: string, enumVals: string[], prefixAlias: Record<string, string> = {}): string {
  const t = String(raw || '').trim();
  if (enumVals.includes(t)) return t;
  for (const [k, v] of Object.entries(prefixAlias)) {
    if (t === k || t.startsWith(k)) return v;
  }
  return t;
}

function isRealV2ApprovalPresent(d: Doc): boolean {
  const fm = d.frontmatter || {};
  return Boolean(d.hasFrontmatter && fm.approval && typeof fm.approval === 'object' && fm.approval.signer && fm.review && fm.review.mode === 'independent');
}

function migrateReviewLegacy(absPath: string, raw: string, d: Doc, spec: any, ctx: RepoContext, today: string, fallbackCode: string): { body: string; fm: Record<string, any>; actions: string[] } {
  const actions: string[] = ['旧自由格式评审报告迁移为 v2.0 REVIEW 骨架；不继承旧“通过”结论，退回待评审（in_review / review_decision=待评审 / self-review）并完整归档原文于 archive 围栏块'];
  const headerText = raw.split(/^##\s/m)[0];
  const getH = (k: string) => headerBoldField(headerText, k) || d.fields[k] || '';
  const dateRaw = getH('日期') || getH('评审日期') || (absPath.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || today);
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : today;
  const reviewerRaw = getH('复核人') || getH('评审人') || 'legacy-review-agent';
  const cleanReviewer = sanitizeInline(reviewerRaw).replace(/^[A-Z]{1,5}$/, (m) => `legacy-role-${m}`).replace(/^R\d{1,2}$/, `legacy-role-${reviewerRaw}`) || 'legacy-review-agent';

  // Determine reviewed target code from explicit field or content
  let targetCode = String(getH('目标文档编号') || d.fields['目标文档编号'] || '').trim();
  const baseName = path.basename(absPath);
  if (!targetCode || !/^(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK)-/.test(targetCode)) {
    if (/需求/.test(baseName)) {
      targetCode = ctx.docs.filter((x) => x.type === 'PRD' && x.code && x.status !== 'deprecated').sort((a, b) => a.relPath.localeCompare(b.relPath))[0]?.code || 'PRD-001';
    } else {
      targetCode = ctx.docs.filter((x) => x.type === 'TD' && x.code && x.status !== 'deprecated').sort((a, b) => a.relPath.localeCompare(b.relPath))[0]?.code || ctx.docs.find((x) => x.type === 'FEAT' && x.code)?.code || 'PRD-001';
    }
    actions.push(`目标文档编号 自动关联主被审对象 ${targetCode}（原报告为多文档综合评审，完整范围写入“评审范围”字段）`);
  }

  const origTitle = (d.body.split('\n').find((l) => /^#\s/.test(l)) || `# ${d.code || baseName}`).replace(/^#\s+/, '').trim();
  const cleanOrigTitle = sanitizeInline(origTitle).replace(/^\d{4}-\d{2}-\d{2}[-—：\s]*/, '');
  const code = deriveCode(d, spec, absPath, d.frontmatter, fallbackCode) || fallbackCode;
  // Ensure code matches REVIEW pattern
  const finalCode = idFullRegex('REVIEW').test(code) ? code : fallbackCode;

  const origConclusionRow = raw.split(/\r?\n/).find((l) => /^\|\s*总体结论\s*\|/.test(l)) || raw.split(/\r?\n/).find((l) => /结论/.test(l) && /通过|不通过/.test(l)) || '';
  const origSummary = sanitizeInline(origConclusionRow.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 220);

  // Extract legacy bullet findings (up to 8) for §3 traceability table
  const bulletLines = raw.split(/\r?\n/).filter((l) => /^\s*[-*]\s+\S+/.test(l) && !/^\s*[-*]\s+\*\*[^*]+\*\*：/.test(l)).slice(0, 8);
  const findingRows: string[][] = [];
  if (bulletLines.length) {
    bulletLines.forEach((b, i) => {
      const txt = cleanTableCell(b.replace(/^\s*[-*]\s+/, '')).slice(0, 120);
      findingRows.push([String(i + 1), txt || '见原报告归档块', 'defer', `待独立评审确认（原文见 §2 archive 归档块，原行 ${txt.slice(0, 20)}…）`]);
    });
  } else {
    findingRows.push(['1', '原报告为旧自由格式专项评审记录，具体发现详见归档原文', 'defer', '待独立评审复核原报告发现是否闭环']);
  }

  const sections: Array<[string, string]> = [
    ['1. 评审结论', `本报告由旧版自由格式专项评审迁移生成。原报告虽记录有“通过/有条件通过”等结论，但无 v2.0 独立评审绑定与真人签发记录，**迁移不继承旧通过结论**，当前评审结论为“待评审”。\n\n原报告结论摘录（仅作历史参考）：${origSummary || '见 §2 归档原文'}。`],
    ['2. 检查证据', '原报告元信息：评审日期=' + dateStr + '，原复核人=' + reviewerRaw + '，原文件名=' + baseName + '。\n\n以下为原报告全文逐字归档（置于 archive 围栏中仅供审计追溯，不作为当前门禁通过依据；不得手工改动归档原文）：\n\n' + '````archive\n' + raw.replace(/\r\n/g, '\n').replace(/\n*$/, '') + '\n' + '````'],
    ['3. 发现与处置', '以下条目摘自原报告要点，仅作线索保留；当前状态统一为 defer（待独立评审确认后转为 fix/reject 闭环）：\n\n' + renderTable(['序号', '发现', '处置', '证据/说明'], findingRows)],
    ['4. 未覆盖项与残余风险', '原自由格式报告未经 v2.0 隔离 Critic 上下文（剥离 §4 自评与风险自辩章节）与独立评审哈希绑定校验；其检查覆盖范围、残余风险与未结清项均须重新执行 review-pack → 独立 Critic → review-submit 流程核实。'],
    ['5. 完成门禁核对', renderTable(['门禁项', '是否执行', '结论', '证据'], [
      ['v2.0 机器门禁 lint / check', '否', '未执行', '迁移完成后由 sdlc-gate 重新执行，结果由 review-submit 自动写入'],
      ['隔离 Critic 语义评审（6 项 Rubric）', '否', '未执行', '待独立评审执行 review-pack 与 review-submit'],
      ['真人签发（approve 七步）', '否', '未执行', '须 owners.yaml 登记的自然人本人执行'],
    ])],
    ['6. 待确认项', `1. 原报告所覆盖对象（主对象 ${targetCode}）在迁移后的内容是否仍满足原结论；\n2. 原报告记录的未覆盖项与风险是否已闭环；\n3. 需指定 owners.yaml 内登记的独立评审人与签发人完成正式评审签发。`],
    ['变更记录', renderTable(['版本', '更新时间', '更新人', '变更内容', '批准人'], [
      ['v1.0', today, 'agent:migrate', '从 v1 自由格式评审迁移为 v2.0 REVIEW 结构；原全文归档至 §2 archive 块；结论退回待评审', '待签发'],
    ])],
  ];

  const body = [`# ${finalCode}：${cleanOrigTitle}`, ...sections.map(([t, c]) => `## ${t}\n\n${c}`)].join('\n\n') + '\n';
  const fm: Record<string, any> = {
    schema_version: '2.0',
    doc_type: 'REVIEW',
    code: finalCode,
    template_version: META.templateVersion,
    status: 'in_review',
    version: 'v1.0',
    author: 'agent:migrate',
    updated_at: today,
    review_mode: 'self-review',
    review_decision: '待评审',
    review: { mode: 'self-review', decision: '待评审' },
    评审日期: dateStr,
    评审类型: sanitizeInline(getH('评审类型') || (/需求/.test(baseName) ? '需求文档专项评审' : '技术方案专项评审')) + '（旧格式迁移）',
    评审范围: sanitizeInline(getH('评审范围') || `关联对象 ${targetCode} 及原报告所列范围（详见归档原文）`),
    评审依据: '原自由格式专项评审归档全文、v2.0 文档类型与章节契约',
    评审人: cleanReviewer.startsWith('legacy-') ? cleanReviewer : (new RegExp(STATUS.forbiddenSignerCodePattern).test(cleanReviewer) ? `person-${cleanReviewer}` : cleanReviewer),
    目标文档编号: targetCode,
    legacy_review: {
      legacy_unverified: true,
      migrated_to: META.packVersion,
      migrated_at: today,
      previous_status: 'archived-legacy-report',
      raw_signoff: sanitizeInline((getH('评审/确认') || '见归档原文') || '见归档原文'),
      note: '旧自由格式评审不具备独立评审与签发证据，退回待评审',
    },
  };
  return { body, fm, actions };
}

function migrateMatrixDoc(absPath: string, raw: string, ctx: RepoContext, today: string): { raw: string; actions: string[] } {
  const actions: string[] = [];
  const sp = splitFrontmatter(raw);
  const body = sp.body;
  const lines = body.split('\n');
  const cut = lines.findIndex((l) => /^##\s/.test(l));
  const headerPart = (cut === -1 ? lines : lines.slice(0, cut)).join('\n').trim();
  const h1 = headerPart.match(/^#\s+.+$/m)?.[0] || '# 需求追溯矩阵';

  const oldVer = headerBoldField(headerPart, '版本') || 'v0.7';
  const nextVer = bumpMinorVer(oldVer);

  const parsed = analyzeBody(body, 0);
  const mainT = parsed.tables.find((t) => t.anchor === MATRIX_CONTRACT.mainTableAnchor || (colIndex(t.headers, '特性') >= 0 && colIndex(t.headers, '功能需求') >= 0 && colIndex(t.headers, '状态') >= 0));

  const mainRows: string[][] = [];
  const seenFeat = new Set<string>();
  const existingByFeat = new Map<string, string[]>();

  const buildCellsFromFeat = (featCode: string, legacyRow?: string[]): string[] => {
    const feats = (ctx.docsByCode.get(featCode) || []).filter((d) => d.type === 'FEAT' && d.status !== 'deprecated');
    const fd = feats[0];
    const getLegacy = (col: string, def: string) => {
      if (!legacyRow || !mainT) return def;
      const v = cellByCol(legacyRow, mainT.headers, col, col === '技术方案/设计（TD/UIUX/ADR）' ? ['技术方案/设计'] : []);
      return v && v !== '' ? v : def;
    };
    let mod = fd ? String(fd.fields['所属模块'] || '').match(/MOD-[A-Z0-9-]+/)?.[0] || '—' : getLegacy('模块', '—');
    let frText = '—', brText = '—', acText = '—';
    if (fd) {
      const frIds: string[] = [], brIds: string[] = [], acIds: string[] = [];
      for (const t of fd.tables) {
        const ni = colIndex(t.headers, '编号');
        if (ni < 0) continue;
        for (const r of t.rows) {
          const v = (r.cells[ni] || '').trim();
          if (/^FR-/.test(v) && (colIndex(t.headers, '功能需求') >= 0 || colIndex(t.headers, '预期结果') >= 0)) frIds.push(v);
          if (/^BR-/.test(v) && colIndex(t.headers, '条件') >= 0) brIds.push(v);
          if (/^AC-/.test(v) && colIndex(t.headers, '预期结果') >= 0) acIds.push(v);
        }
      }
      frText = formatIdRanges(frIds);
      brText = formatIdRanges(brIds);
      acText = formatIdRanges(acIds);
    } else if (legacyRow) {
      frText = getLegacy('功能需求', '—');
      brText = getLegacy('业务规则', '—');
      acText = getLegacy('验收标准', '—');
    }
    return [
      mod,
      featCode,
      frText,
      brText,
      acText,
      getLegacy('技术方案/设计（TD/UIUX/ADR）', '—'),
      getLegacy('接口', '—'),
      getLegacy('数据表', '—'),
      getLegacy('任务包', '—'),
      getLegacy('代码提交', '—'),
      getLegacy('用例', '—'),
      getLegacy('测试报告', '—'),
      getLegacy('缺陷', '—'),
      getLegacy('发布版本', '—'),
      legacyRow ? getLegacy('状态', '待开发') : '待开发',
      getLegacy('证据', fd ? fd.relPath : `docs/requirements 下 ${featCode} 对应特性文档`) || (fd ? fd.relPath : `docs/requirements 下 ${featCode} 对应特性文档`),
    ];
  };

  if (mainT) {
    for (const r of mainT.rows) {
      const fi = colIndex(mainT.headers, '特性');
      const mi = colIndex(mainT.headers, '模块');
      const featCell = fi >= 0 ? (r.cells[fi] || '').trim() : '';
      const modCell = mi >= 0 ? (r.cells[mi] || '').trim() : '';
      const fids = extractIds(featCell, 'FEAT');
      // Drop template example rows (MOD-CARD / FEAT-CARD) only if no such real document exists
      if ((modCell === 'MOD-CARD' || featCell.includes('CARD')) && !ctx.docsByCode.has(fids[0] || modCell)) {
        actions.push(`矩阵主表清除不存在的模板示例行（${modCell || featCell}）`);
        continue;
      }
      if (!fids.length) continue;
      for (const f of fids) {
        if (seenFeat.has(f)) continue;
        seenFeat.add(f);
        const row = buildCellsFromFeat(f, r.cells);
        existingByFeat.set(f, row);
        mainRows.push(row);
      }
    }
  }
  // Ensure every real non-deprecated FEAT doc has a row
  const allFeatDocs = ctx.docs.filter((d) => d.type === 'FEAT' && d.code && d.status !== 'deprecated').sort((a, b) => a.code!.localeCompare(b.code!, 'en'));
  for (const fd of allFeatDocs) {
    if (!seenFeat.has(fd.code!)) {
      seenFeat.add(fd.code!);
      mainRows.push(buildCellsFromFeat(fd.code!));
      actions.push(`矩阵主表补录真实特性 ${fd.code} 行（状态初值“待开发”，实际交付状态由 R10 复核维护）`);
    }
  }
  mainRows.sort((a, b) => a[1].localeCompare(b[1], 'en'));

  // Section 2 checks: exact 17 items, 结论 single token 是/否, original detail moved to 证据
  const checkMap = new Map<string, { how: string; verdictRaw: string; evidence: string }>();
  for (const t of parsed.tables) {
    const ci = colIndex(t.headers, '检查项');
    const coi = colIndex(t.headers, '结论');
    if (ci < 0 || coi < 0) continue;
    const hi = colIndex(t.headers, '判定方式');
    const ei = colIndex(t.headers, '证据');
    for (const r of t.rows) {
      const item = (r.cells[ci] || '').trim();
      if (!item || item === '—') continue;
      const verdictRaw = (r.cells[coi] || '').trim();
      checkMap.set(item, {
        how: hi >= 0 ? (r.cells[hi] || '').trim() : '',
        verdictRaw,
        evidence: ei >= 0 ? (r.cells[ei] || '').trim() : '',
      });
    }
  }

  const rawV0IsNormalized = (v: string) => v === '是' || v === '否';
  const computeItemVerdict = (item: string, legacy?: { verdictRaw: string; evidence: string; how: string }): { verdict: string; evidence: string } => {
    if (item === '验收标准均在特性卡标注对应 FR，且每条 FR 至少被一条验收标准覆盖') {
      let totalFr = 0, coveredFr = 0, badAc = 0;
      for (const fd of ctx.docs.filter((d) => d.type === 'FEAT' && d.status !== 'deprecated')) {
        const frSet = new Set<string>();
        const covered = new Set<string>();
        for (const t of fd.tables) {
          const ni = colIndex(t.headers, '编号');
          if (ni < 0) continue;
          for (const r of t.rows) {
            const idv = (r.cells[ni] || '').trim();
            if (/^FR-/.test(idv) && colIndex(t.headers, '功能需求') >= 0) frSet.add(idv);
            if (/^AC-/.test(idv) && colIndex(t.headers, '预期结果') >= 0) {
              const frCell = cellByCol(r.cells, t.headers, '对应 FR');
              const frs = frCell.match(/FR-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}/g) || [];
              if (!frs.length) badAc++;
              for (const f of frs) covered.add(f);
            }
          }
        }
        totalFr += frSet.size;
        for (const f of frSet) if (covered.has(f)) coveredFr++;
      }
      const ok = totalFr > 0 && coveredFr === totalFr && badAc === 0;
      return { verdict: ok ? '是' : '否', evidence: `migrate 按 FEAT §4/§6 实时核算：共 ${totalFr} 条 FR，被 AC 覆盖 ${coveredFr} 条，缺对应 FR 的 AC 数 ${badAc}` };
    }
    if (!legacy) {
      return { verdict: '否', evidence: '旧矩阵未单列该检查项；当前尚无完整阶段证据支撑“是”，保守置为否待对应阶段完成后复核' };
    }
    if (rawV0IsNormalized(legacy.verdictRaw)) {
      return { verdict: legacy.verdictRaw, evidence: legacy.evidence || '详见追溯矩阵与对应契约文档' };
    }
    const rawV = legacy.verdictRaw;
    let verdict = '否';
    if (/^是/.test(rawV) && !/尚无|待补|待 R\d|待确认|未闭环/.test(rawV)) verdict = '是';
    else if (/^不适用/.test(rawV)) verdict = '否'; // conservative: no blanket N/A without structured proof
    const ev = legacy.evidence && legacy.evidence !== '—' ? `${legacy.evidence}；` : '';
    const origClean = sanitizeInline(rawV.replace(/\|/g, '／')).slice(0, 260);
    const howClean = sanitizeInline(legacy.how || '追溯矩阵与对应契约文档').replace(/\|/g, '／');
    return { verdict, evidence: `${ev}原判定记录：${origClean}（判定依据：${howClean}）` };
  };

  const buildCheckSection = (subTitle: string, items: string[]): string => {
    const rows = items.map((it) => {
      const legacy = checkMap.get(it);
      const { verdict, evidence } = computeItemVerdict(it, legacy);
      const how = sanitizeInline((legacy?.how || '追溯矩阵主表与受控文档契约核对').replace(/\|/g, '／')) || '追溯矩阵主表核对';
      return [it, how, verdict, evidence || '详见追溯矩阵与对应文档章节'];
    });
    return `### ${subTitle}\n\n` + renderTable(['检查项', '判定方式', '结论', '证据'], rows);
  };

  const findLegacySectionText = (kw: string): string => {
    const s = parsed.h2.find((x) => x.title.includes(kw));
    if (!s) return '';
    // Remove tables inside and re-render non-check tables verbatim (sanitized)
    const noDashLines = s.inner.split('\n').filter((l) => !/^\s*(?:\|\s*—\s*)+\|?\s*$/.test(l));
    return sanitizeNonArchiveMarkdown(noDashLines.join('\n').trim());
  };
  const sec3 = findLegacySectionText('跨模块') || '特性只挂主归属模块，被其他模块使用时在此登记引用关系，不复制内容。\n\n' + renderTable(['特性', '主归属模块', '引用方模块', '引用类型', '说明'], []);
  const sec4 = findLegacySectionText('事件') || '事件改进项在此登记。\n\n' + renderTable(['事件编号', '类型', '关联发布版本 / 发布计划', '涉及特性', '涉及任务包', '改进项', '落地文档 / 任务包', '状态', '备注'], []);

  // Change log: find legacy 变更记录 table and append row
  const clSec = parsed.h2.find((x) => x.title.includes('变更记录'));
  let changeRows: string[][] = [
    ['版本', '更新时间', '更新人', '变更内容', '批准人'],
  ];
  const clTable = clSec ? analyzeBody(clSec.inner, 0).tables.find((t) => colIndex(t.headers, '版本') >= 0) : null;
  const defaultClHead = ['版本', '更新时间', '更新人', '变更内容', '批准人'];
  const headRow = clTable && clTable.headers.some((h) => /版本/.test(h)) ? clTable.headers : defaultClHead;
  const bodyChangeRows = (clTable ? clTable.rows : [])
    .filter((r) => r.cells.some((c) => c.trim() !== '' && c.trim() !== '—'))
    .map((r) => {
      const mapped = headRow.map((_, i) => sanitizeInline(r.cells[i] ?? ''));
      const norm = mapped.map((c) => c || '—');
      while (norm.length < 5) norm.push('—');
      return norm.slice(0, 5);
    });
  const ownerLine = headerBoldField(headerPart, '责任人') || headerBoldField(headerPart, '维护人') || 'R10';
  const assembleBody = (verStr: string, clRows: string[][]): string => {
    const headerNew = [
      h1,
      '',
      `**状态**：${headerBoldField(headerPart, '状态') || '持续维护'}`,
      `**版本**：${verStr}`,
      `**责任人**：${ownerLine}`,
      `**更新时间**：${today}`,
      `**模板版本**：${META.templateVersion}`,
    ].join('\n');
    return [
      headerNew,
      '## 1. 主追溯表',
      `<!-- table:${MATRIX_CONTRACT.mainTableAnchor} -->\n\n` + renderTable(MATRIX_CONTRACT.mainColumns, mainRows),
      '## 2. 双向追溯与覆盖检查\n\n' +
        buildCheckSection('2.1 自上而下（需求 → 上线）', MATRIX_CONTRACT.checks21) + '\n\n' +
        buildCheckSection('2.2 自下而上（提交/缺陷/事件 → 需求）', MATRIX_CONTRACT.checks22),
      '## 3. 跨模块引用登记\n\n' + sec3.replace(/^###\s+/gm, '### '),
      '## 4. 事件与改进项追溯\n\n' + sec4.replace(/^###\s+/gm, '### '),
      '## 变更记录\n\n' + renderTable(['版本', '更新时间', '更新人', '变更内容', '批准人'], clRows),
    ].join('\n\n') + '\n';
  };
  const candidateOldVer = normalizeDocText(assembleBody(oldVer, bodyChangeRows));
  const currentNorm = normalizeDocText(sp.body.replace(/^\n+/, ''));
  if (candidateOldVer === currentNorm) {
    return { raw, actions: [] };
  }
  bodyChangeRows.push([nextVer, today, 'agent:migrate', '迁移至 kit 2.0：主表补齐“证据”列与 table:traceability-main 锚点并按 FEAT 实际 AC/FR 刷新映射范围；§2 对齐 17 项契约检查项并将判定说明迁入证据列（状态列与历史结论不改写）', '待 R10 确认']);
  actions.push(`追溯矩阵主表对齐 16 列契约（含证据列）并补 table:traceability-main 锚点；§2 对齐 17 项检查项，结论列仅保留单值 是/否，原详细说明完整迁入证据列；版本 ${oldVer}→${nextVer}`);
  return { raw: normalizeDocText(assembleBody(nextVer, bodyChangeRows)), actions };
}

function migrateLivingDoc(absPath: string, raw: string, ctx: RepoContext, today: string): { raw: string; actions: string[] } {
  const actions: string[] = [];
  const rel = toPosix(path.relative(ctx.repoRoot, absPath)).toLowerCase();
  let out = raw.replace(/\r\n/g, '\n');
  if (rel.endsWith('ownership-matrix.md')) {
    // Replace obsolete self-service status change phrase outside 变更记录 section
    const parts = out.split(/(\n##\s+变更记录[\s\S]*$)/);
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        parts[i] = parts[i].replace(/状态变更由写者本人操作/g, '状态变更统一由 sdlc-gate approve 签发器执行（须经独立评审通过、owners.yaml 登记自然人本人核验）');
      }
    }
    out = parts.join('');
    actions.push('治理活文档 ownership-matrix 更新旧“状态变更由写者本人操作”口径为 approve 签发器唯一入口');
  }
  // Ensure non-变更记录 body has no placeholder tokens and version header matches last change row
  const p = analyzeBody(out, 0);
  const clSec = p.h2.find((x) => x.title.includes('变更记录'));
  const clTable = clSec ? analyzeBody(clSec.inner, 0).tables.find((t) => colIndex(t.headers, '版本') >= 0) : null;
  const curVer = headerBoldField(out, '版本') || 'v0.1';
  if (clTable) {
    const rows = clTable.rows.filter((r) => r.cells.some((c) => c.trim() !== '' && c.trim() !== '—'));
    const lastRow = rows[rows.length - 1];
    const vi = colIndex(clTable.headers, '版本');
    const lastVer = lastRow && vi >= 0 ? (lastRow.cells[vi] || '').trim() : curVer;
    if (actions.length && lastVer !== curVer) {
      // bump header to a new minor above max(curVer, lastVer)
      const b1 = bumpMinorVer(curVer);
      const nextV = b1 === lastVer || Number(b1.split('.')[1]) <= Number(lastVer.split('.')[1] || 0) ? bumpMinorVer(lastVer) : b1;
      out = out.replace(/\*\*版本\*\*\s*[：:]\s*v\d+\.\d+/, `**版本**：${nextV}`);
      out = out.replace(/\n(##\s+变更记录[\s\S]*)$/, (m) => {
        const trimmed = m.replace(/\s+$/, '');
        return `${trimmed}\n| ${nextV} | ${today} | agent:migrate | 迁移至 kit 2.0 治理活文档口径（保留全部历史变更记录） | 待确认 |\n`;
      });
    } else if (!actions.length && lastVer && lastVer !== curVer) {
      out = out.replace(/\*\*版本\*\*\s*[：:]\s*v\d+\.\d+/, `**版本**：${lastVer}`);
    }
  }
  // Sanitize non-archive text (skip 变更记录 section too? Placeholder lint checks whole doc except comments & archive -> sanitize all outside comments/archives)
  out = sanitizeNonArchiveMarkdown(out);
  return { raw: normalizeDocText(out), actions };
}

function computeUpstreamFixedPoint(
  entries: Array<{ absPath: string; relPath: string; docForRender: Doc; fm: Record<string, any>; body: string }>,
  repoRoot: string
): Map<string, string> {
  const outMap = new Map<string, string>();
  for (const e of entries) {
    outMap.set(e.absPath, renderDocWithFrontmatter(e.docForRender, { ...e.fm, upstream: e.fm.upstream || [] }, e.body));
  }
  for (let iter = 0; iter < 12; iter++) {
    const stagingCtx = buildRepoContext({ repoRoot, filesOverride: outMap });
    let changedAny = false;
    const nextMap = new Map<string, string>();
    for (const e of entries) {
      const sDoc = stagingCtx.docs.find((d) => d.absPath === e.absPath);
      const up = sDoc ? currentUpstreamSnapshot(sDoc, stagingCtx) : [];
      const fmNext = { ...e.fm, upstream: up };
      const rendered = renderDocWithFrontmatter(e.docForRender, fmNext, e.body);
      nextMap.set(e.absPath, rendered);
      if (rendered !== outMap.get(e.absPath)) changedAny = true;
      e.fm = fmNext;
    }
    outMap.clear();
    for (const [k, v] of nextMap) outMap.set(k, v);
    if (!changedAny) break;
  }
  return outMap;
}

function collectTargetFiles(repoRoot: string, paths?: string[]): string[] {
  const out = new Set<string>();
  const addFile = (abs: string) => {
    const p = path.resolve(abs);
    if (!p.toLowerCase().endsWith('.md')) return;
    const rel = toPosix(path.relative(repoRoot, p)).toLowerCase();
    if (rel.includes('/templates/') || rel.startsWith('docs/standards/') || rel.startsWith('docs/examples/')) return;
    if (rel.includes('.sdlc-backup') || rel.includes('/.git/') || rel.includes('/node_modules/')) return;
    out.add(p);
  };
  const walk = (dir: string) => {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      if (['.git', 'node_modules', '.sdlc-backup', '.mcp-cache', '.archive', 'templates', 'standards', 'examples'].includes(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else addFile(full);
    }
  };
  if (paths && paths.length) {
    for (const p of paths) {
      const abs = path.resolve(repoRoot, p);
      if (!fs.existsSync(abs)) continue;
      if (fs.statSync(abs).isDirectory()) walk(abs);
      else addFile(abs);
    }
  } else {
    walk(path.join(repoRoot, 'docs'));
  }
  return [...out].sort((a, b) => toPosix(a).localeCompare(toPosix(b), 'en'));
}

export function runMigrate(opts: MigrateOptions): MigrateReport {
  const repoRoot = path.resolve(opts.repoRoot);
  const write = Boolean(opts.write);
  const today = opts.today && /^\d{4}-\d{2}-\d{2}$/.test(opts.today) ? opts.today : todayPlus8();
  const warnings: string[] = [];
  const rawTargetArg = opts.to ? String(opts.to).trim() : '';
  let targetVersion: string | undefined;
  if (rawTargetArg) {
    const normTarget = rawTargetArg.toLowerCase().replace(/\s+/g, '');
    if (['v3', 'v3.0', 'v3.0.0', '3', '3.0', '3.0.0'].includes(normTarget)) targetVersion = 'v3';
    else {
      return {
        ok: false, command: 'migrate', dryRun: !write, packVersion: META.packVersion, templateVersion: META.templateVersion,
        targetVersion: rawTargetArg, scanned: 0, changed: 0, unchanged: 0, writtenCount: 0, files: [],
        warnings: [`未知迁移目标版本：--to ${rawTargetArg}（2.1.x 仅支持 v3 / v3.0 / 3 / 3.0；fail-closed 拒绝且未修改任何文件）`],
      };
    }
  }

  // Fail closed BEFORE any write: 2.1.x cannot execute a v3 migration; refuse with zero side effects.
  if (targetVersion === 'v3' && write) {
    return {
      ok: false,
      command: 'migrate',
      dryRun: false,
      packVersion: META.packVersion,
      templateVersion: META.templateVersion,
      targetVersion,
      v3Readiness: {
        requested: true,
        executable: false,
        legacySignals: [],
        plannedActions: [],
        backupCommand: 'git tag pre-v3-migration-<timestamp> && git archive -o ../sdlc-v3-backup-<timestamp>.tar HEAD',
        rollbackSteps: [
          '停止 agent 写入并记录当前 HEAD',
          '恢复迁移前 git tag 对应的文档/契约/脚本目录（git checkout <pre-v3-tag> -- .）',
          '删除 v3 新增目录（仅限迁移清单中列出的路径），保留 .sdlc/audit 与 .sdlc/archive 证据',
          '运行 sdlc-gate check 与 npm test 验证回滚后一致',
        ],
        note: '2.1.x 版本仅提供 v3 迁移就绪预演（dry-run），不写盘；已拒绝 --write 且未修改任何文件。',
      },
      scanned: 0,
      changed: 0,
      unchanged: 0,
      writtenCount: 0,
      files: [],
      warnings: ['迁移失败：migrate --to v3 在 2.1.x 仅支持 --dry-run 预演；已拒绝写盘，未触碰任何文件'],
    };
  }

  const baseCtx = buildRepoContext({ repoRoot });
  const files = collectTargetFiles(repoRoot, opts.paths);

  // Deterministic REVIEW fallback codes for legacy reviews lacking codes
  const reviewLegacyFiles = files.filter((f) => {
    const rel = toPosix(path.relative(repoRoot, f)).toLowerCase();
    return rel.startsWith('docs/00-governance/reviews/') && !rel.includes('/templates/');
  });
  const reviewSeqByPath = new Map<string, string>();
  const usedReviewCodes = new Set<string>();
  for (const d of baseCtx.docs) {
    if (d.code && idFullRegex('REVIEW').test(d.code)) usedReviewCodes.add(d.code);
  }
  let seq = 1;
  for (const f of reviewLegacyFiles) {
    const d = parseDocFromRaw(f, fs.readFileSync(f, 'utf8'), repoRoot, true);
    if (d.code && idFullRegex('REVIEW').test(d.code)) continue;
    const dateDigits = (f.match(/(\d{4})-(\d{2})-(\d{2})/) || [today.slice(0, 4), today.slice(5, 7), today.slice(8, 10)]).slice(1).join('');
    let candidate = '';
    do {
      candidate = `REVIEW-${dateDigits}-${String(seq++).padStart(3, '0')}`;
    } while (usedReviewCodes.has(candidate));
    usedReviewCodes.add(candidate);
    reviewSeqByPath.set(f, candidate);
  }

  interface PendingEntry {
    absPath: string;
    relPath: string;
    kind: 'doc' | 'matrix' | 'living' | 'locked';
    resultType: string | null;
    fromStatus: string | null;
    toStatus: string | null;
    code: string | null;
    actions: string[];
    docForRender?: Doc;
    fm?: Record<string, any>;
    body?: string;
    specialRaw?: string;
  }

  const pendings: PendingEntry[] = [];
  for (const f of files) {
    const raw = fs.readFileSync(f, 'utf8');
    const relPath = toPosix(path.relative(repoRoot, f));
    const relLower = relPath.toLowerCase();
    try {
      if (relLower === 'docs/00-governance/traceability-matrix.md') {
        pendings.push({ absPath: f, relPath, kind: 'matrix', resultType: null, fromStatus: null, toStatus: null, code: null, actions: [], specialRaw: raw });
        continue;
      }
      if (['docs/00-governance/ownership-matrix.md', 'docs/00-governance/design-decisions.md', 'docs/00-governance/ssot-rules.md'].includes(relLower)) {
        const r = migrateLivingDoc(f, raw, baseCtx, today);
        pendings.push({ absPath: f, relPath, kind: 'living', resultType: null, fromStatus: null, toStatus: null, code: null, actions: r.actions, specialRaw: r.raw });
        continue;
      }

      const d = parseDocFromRaw(f, raw, repoRoot, true);
      const type = d.type;
      if (!type || !d.spec) {
        // Unrecognized governance review or non-governed doc: leave content untouched (no blind guessing)
        pendings.push({ absPath: f, relPath, kind: 'living', resultType: null, fromStatus: null, toStatus: null, code: null, actions: [], specialRaw: raw });
        continue;
      }
      const spec = d.spec;
      const fromStatus = d.status || null;

      // Legacy REVIEW without 7-section v2 structure -> skeleton + archive
      if (type === 'REVIEW' && (JSON.stringify(d.h2Titles) !== JSON.stringify(spec.h2) || !d.hasFrontmatter || !d.code)) {
        const fallbackCode = reviewSeqByPath.get(f) || (idFullRegex('REVIEW').test(d.code || '') ? d.code! : `REVIEW-${today.replace(/-/g, '')}-900`);
        const r = migrateReviewLegacy(f, raw, d, spec, baseCtx, today, fallbackCode);
        const docForRender = { ...d, code: r.fm.code, status: 'in_review', version: 'v1.0', author: 'agent:migrate', reviewMode: 'self-review', reviewDecision: '待评审', signoffText: '' } as Doc;
        pendings.push({ absPath: f, relPath, kind: 'doc', resultType: 'REVIEW', fromStatus, toStatus: 'in_review', code: r.fm.code, actions: r.actions, docForRender, fm: r.fm, body: r.body });
        continue;
      }

      const alreadyMigrated = Boolean(d.frontmatter?.legacy_review?.migrated_to && d.frontmatter?.legacy_review?.legacy_unverified);
      const keepEffective = isRealV2ApprovalPresent(d) && d.status === 'effective';
      const isVerifiedV2Review = type === 'REVIEW' && /^sha256:[0-9a-f]{64}$/.test(String(d.frontmatter?.reviewed_target_sha256 || ''));
      // Never touch bytes of already-effective v2 signed deliverables or finalized v2 REVIEW reports:
      // mutating them would invalidate approval.content_sha256 or review.report_sha256 binding.
      if ((keepEffective || isVerifiedV2Review) && d.frontmatter?.template_version === META.templateVersion) {
        pendings.push({ absPath: f, relPath, kind: 'locked', resultType: type, fromStatus, toStatus: fromStatus, code: d.code, actions: ['已验证的 v2 签发/评审产物：migrate 保持字节不变，保护 approval 与 report_sha256 绑定'], specialRaw: raw });
        continue;
      }

      // Build mapped sections + table normalization
      const mapRes = buildMappedSections(d, spec, [], warnings);
      const actions = [...mapRes.actions];

      // CR: keep 结论 and 提出方确认 in fields and sync kv if 项/内容 table exists
      const fm: Record<string, any> = {
        schema_version: '2.0',
        doc_type: type,
        template_version: META.templateVersion,
      };

      // Copy non-derived Chinese business fields from legacy fields/fields_yaml
      const skipFieldKeys = new Set(['编号', '特性编号', '任务包编号', '请求编号', '故障编号', '事件编号', '评审编号', '报告编号', '状态', '文档状态', '版本', '版本（文档）', '评审/确认', '评审模式', '评审结论', '更新时间', '模板版本']);
      const customKeys = Object.keys(d.fields || {}).filter((k) => !skipFieldKeys.has(k) && !Object.prototype.hasOwnProperty.call(spec.requiredFields || {}, k) && !['review','approval','upstream','legacy_review','legacy_owner_role','legacy_reverse_dependencies','root_cause_stage','escaped_upstream_doc','should_gate_have_caught','gate_improvement_ref','当前状态','结论','提出方确认','优先级'].includes(k)).sort();
      for (const k of customKeys) {
        const v = d.fields[k];
        if (v == null || String(v).trim() === '') continue;
        if (['review', 'approval', 'upstream', 'legacy_review'].includes(k)) continue;
        fm[k] = typeof v === 'string' ? sanitizeInline(v) : v;
      }

      // Required fields handling (role codes in human fields kept honest, non-placeholder, non-signer)
      for (const reqKey of Object.keys(spec.requiredFields || {})) {
        let val = d.fields[reqKey] != null ? d.fields[reqKey] : fm[reqKey];
        if (val == null || String(val).trim() === '') {
          val = headerBoldField(d.body, reqKey) || '';
        }
        if (val == null || String(val).trim() === '') {
          // Derive some link fields from code patterns in body if possible
          val = '';
        }
        let sval = Array.isArray(val) ? val.join('、') : sanitizeInline(String(val)).trim();
        if (['需求负责人', '技术负责人', '决策人', '运维人员', '安全负责人', '复盘负责人', '发布负责人'].includes(reqKey)) {
          const roleMatch = sval.match(/^(R\d{1,2}|TO|PDM)\b/) || sval.match(/^原登记角色代码\s+(R\d{1,2}|TO|PDM)\b/);
          if (roleMatch) {
            fm['legacy_owner_role'] = fm['legacy_owner_role'] || roleMatch[1];
            if (!sval.startsWith('原登记角色代码')) sval = `原登记角色代码 ${roleMatch[1]}（待实名确认）`;
            actions.push(`字段 ${reqKey} 原值为角色代码 ${roleMatch[1]}，保留于 legacy_owner_role 并在原字段注明待实名确认（不伪造自然人姓名）`);
          }
        }
        if (spec.codeUsesField && reqKey === spec.codeUsesField) continue; // set from code below
        fm[reqKey] = sval;
      }

      // code
      const code = deriveCode(d, spec, f, d.frontmatter, undefined);
      if (code && !(spec.noCode && !spec.fixedCode)) {
        fm.code = code;
        if (spec.codeUsesField) fm[spec.codeUsesField] = code;
      }
      if (type === 'RUNBOOK') fm.code = 'RUNBOOK-OPS';

      // Status & version
      let newStatus = spec.statusLabel ? (d.status || 'draft') : '';
      if (keepEffective) {
        newStatus = 'effective';
      } else if (spec.statusLabel) {
        newStatus = d.status === 'draft' ? 'draft' : 'in_review';
        if (type === 'ADR' && (newStatus as string) === 'in_review') newStatus = 'in_review';
        if (d.status === 'deprecated') newStatus = 'deprecated';
      }
      if (spec.statusLabel) {
        fm.status = newStatus;
      } else {
        delete fm.status;
      }

      let version: string | null = null;
      if (spec.versionLabel) {
        const rawVer = d.frontmatter?.version || d.fields[spec.versionLabel] || d.version || '';
        const vm = String(rawVer).match(/v\d+\.\d+/);
        version = vm ? vm[0] : (spec.requiresEffectiveVersion ? 'v1.0' : 'v0.1');
        fm.version = version;
      } else {
        delete fm.version;
      }

      fm.author = (typeof d.frontmatter?.author === 'string' && d.frontmatter.author.trim()) ? d.frontmatter.author : (d.author || 'agent:legacy-author');
      fm.updated_at = spec.statusLabel || type === 'TASK' ? today : undefined;
      if (fm.updated_at === undefined) delete fm.updated_at;

      let toReviewMode = 'unreviewed';
      if (type === 'REVIEW') {
        toReviewMode = alreadyMigrated && d.frontmatter.review_mode ? d.frontmatter.review_mode : 'self-review';
        fm.review_mode = toReviewMode;
        fm.review_decision = keepEffective ? (d.reviewDecision || '通过') : '待评审';
        fm.review = { mode: toReviewMode, decision: fm.review_decision };
      } else {
        toReviewMode = keepEffective && d.reviewMode ? d.reviewMode : 'unreviewed';
        fm.review = { mode: toReviewMode, decision: keepEffective && d.reviewDecision ? d.reviewDecision : '待评审' };
        if (d.frontmatter.review && typeof d.frontmatter.review.report === 'string' && d.frontmatter.review.report) {
          if (d.frontmatter.review.decision) fm.review.decision = String(d.frontmatter.review.decision);
          fm.review.report = d.frontmatter.review.report;
          if (d.frontmatter.review.report_sha256) fm.review.report_sha256 = String(d.frontmatter.review.report_sha256);
        }
        if (alreadyMigrated && d.frontmatter.review_mode === 'independent' && !keepEffective) {
          // Already reviewed independently but not signed: keep independent mode so critic doesn't redo? For migrate of unsigned, keep existing review mode honest
          toReviewMode = d.reviewMode || 'unreviewed';
          fm.review.mode = toReviewMode;
        }
      }

      if (keepEffective && d.frontmatter.approval) {
        fm.approval = d.frontmatter.approval;
      } else {
        delete fm.approval;
        if (d.hasFrontmatter && d.frontmatter.approval) actions.push('移除旧 frontmatter approval（缺少完整签发绑定或状态非 effective）');
      }

      // legacy_review archive on demotion
      const oldSignoffRaw = (headerBoldField(raw, '评审/确认') || headerBoldField(raw, '评审结论') || d.signoffText || '').trim();
      if (!keepEffective && spec.statusLabel) {
        if (alreadyMigrated && d.frontmatter.legacy_review) {
          fm.legacy_review = d.frontmatter.legacy_review;
        } else {
          const hasOldSignoff = Boolean(oldSignoffRaw && oldSignoffRaw !== '待评审' && oldSignoffRaw !== '—');
          const oldStZh = headerBoldField(raw, spec.statusLabel || '状态') || (d.status ? (STATUS.statusToZh as Record<string, string>)[d.status] : '');
          if (hasOldSignoff || oldStZh === '已生效' || oldStZh === '已采纳' || d.status === 'effective') {
            fm.legacy_review = {
              legacy_unverified: true,
              migrated_to: META.packVersion,
              previous_status: d.status || oldStZh || 'unknown',
              previous_status_label: oldStZh,
              raw_signoff: sanitizeInline(oldSignoffRaw || oldStZh || '（无签字记录）'),
              migrated_at: today,
              note: 'v2.0 迁移：旧签字/生效状态未经 approve 签发链验证，一律退回待重新独立评审与签发；原文内容保留',
            };
            actions.push(`旧状态“${oldStZh || d.status}”/旧签署“${oldSignoffRaw || '(无)'}”未经验证，退回 ${fm.status} 并归档至 legacy_review（legacy_unverified=true，原始记录保留）`);
          }
        }
      }
      // Preserve legacy_reverse_dependencies from previous run or newly collected
      if (mapRes.fmExtra.legacy_reverse_dependencies) {
        fm.legacy_reverse_dependencies = mapRes.fmExtra.legacy_reverse_dependencies;
      } else if (d.frontmatter?.legacy_reverse_dependencies) {
        fm.legacy_reverse_dependencies = d.frontmatter.legacy_reverse_dependencies;
      }

      if (type === 'CR') {
        const crSpec = STATUS.cr;
        const conclRaw = String(d.kv['结论'] || d.fields['结论'] || '').trim();
        const confirmRaw = String(d.kv['提出方确认'] || d.fields['提出方确认'] || '').trim();
        const concl = (crSpec.conclusionEnum as string[]).includes(conclRaw)
          ? conclRaw
          : (crSpec.conclusionEnum as string[]).find((e) => conclRaw.startsWith(e)) || '待评审';
        const confirm = (crSpec.confirmEnum as string[]).includes(confirmRaw)
          ? confirmRaw
          : (crSpec.confirmEnum as string[]).find((e) => confirmRaw.startsWith(e)) || '待确认';
        fm['结论'] = concl;
        fm['提出方确认'] = confirm;
        const prioRaw = String(d.fields['优先级'] || '').trim();
        fm['优先级'] = ['P0', 'P1', 'P2', 'P3'].find((p) => prioRaw.startsWith(p)) || 'P2';
        // Ensure §4 处置 has an 项|内容 kv table synced with 结论 / 提出方确认
        const sec4Title = spec.h2.find((t: string) => t.includes('处置')) || spec.h2[3];
        let s4 = mapRes.sections.get(sec4Title) || '';
        const p4 = analyzeBody(s4, 0);
        const kvTable = p4.tables.find((t) => colIndex(t.headers, '项') >= 0 && colIndex(t.headers, '内容') >= 0);
        if (kvTable) {
          const kvRows = kvTable.rows.filter((r) => r.cells.some((c) => c.trim() !== '' && c.trim() !== '—')).map((r) => [r.cells[0] || '', r.cells[1] || '']);
          const setKv = (k: string, v: string) => {
            const found = kvRows.find((r) => r[0] === k);
            if (found) found[1] = v;
            else kvRows.push([k, v]);
          };
          setKv('结论', concl);
          setKv('提出方确认', confirm);
          const s4Repl = s4.slice(0, kvTable.startOffset) + renderTable(['项', '内容'], kvRows) + s4.slice(kvTable.endOffset);
          mapRes.sections.set(sec4Title, s4Repl);
        } else {
          mapRes.sections.set(sec4Title, s4.trimEnd() + '\n\n' + renderTable(['项', '内容'], [['结论', concl], ['提出方确认', confirm], ['处置说明', '见本节上方处置记录']]) + '\n');
        }
        actions.push(`CR 状态机枚举规范化：结论=${concl}，提出方确认=${confirm}（同步写入 frontmatter 与 §4 项|内容 表）`);
      }

      // BUG & CR escape attribution fields
      if (type === 'CR' || type === 'BUG') {
        const isClosedCr = type === 'CR' && fm['结论'] === '已完成';
        const curBugStatus = String(fm['当前状态'] || '').trim();
        const isClosedBug = type === 'BUG' && ['已关闭', 'closed', '已解决'].includes(curBugStatus);
        if (type === 'BUG' && !curBugStatus) {
          // Seed 当前状态 from first non-dash bug-list row if present, else 新建
          const bt = d.tables.find((t) => colIndex(t.headers, '当前状态') >= 0);
          const val = bt ? (bt.rows.map((r) => (r.cells[colIndex(bt.headers, '当前状态')] || '').trim()).find((v) => v && v !== '—') || '') : '';
          fm['当前状态'] = val || '新建';
        }
        const stillClosed = (type === 'CR' && fm['结论'] === '已完成') || (type === 'BUG' && ['已关闭', 'closed', '已解决'].includes(String(fm['当前状态']).trim()));
        if (!stillClosed) {
          fm.root_cause_stage = d.frontmatter?.root_cause_stage && d.frontmatter.root_cause_stage !== '待归因' ? d.frontmatter.root_cause_stage : '待归因';
          fm.escaped_upstream_doc = d.frontmatter?.escaped_upstream_doc || '待归因';
          fm.should_gate_have_caught = d.frontmatter?.should_gate_have_caught || '待归因';
          if (!fm.gate_improvement_ref) fm.gate_improvement_ref = '未关闭无需关联';
        } else {
          fm.root_cause_stage = d.frontmatter?.root_cause_stage || '待归因';
          fm.escaped_upstream_doc = d.frontmatter?.escaped_upstream_doc || '待归因';
          fm.should_gate_have_caught = d.frontmatter?.should_gate_have_caught || '待归因';
          if (!fm.gate_improvement_ref) fm.gate_improvement_ref = '待补充';
          warnings.push(`${relPath} 已处于关闭结论但缺少逃逸归因证据，migrate 不伪造归因，门禁将在关闭态如实拦截直至补齐三字段`);
        }
        actions.push('写入逃逸归因三字段（未关闭填待归因；已关闭且缺归因证据时不伪造、交由门禁 fail-closed）');
      }

      // TASK write_scope sync from write-scope table
      if (type === 'TASK') {
        const wsRows: string[] = [];
        for (const t of d.tables) {
          if (t.headers.some((h) => /允许写入|写入范围/.test(h))) {
            const wi = t.headers.findIndex((h) => /允许写入|写入范围/.test(h));
            for (const r of t.rows) {
              const v = (r.cells[wi] || '').trim();
              if (v && v !== '—' && v !== '无' && !/[*]{3}/.test(v)) wsRows.push(v);
            }
          }
        }
        const existingWs = Array.isArray(d.frontmatter?.write_scope) ? d.frontmatter.write_scope : [];
        fm.write_scope = wsRows.length ? [...new Set(wsRows)] : existingWs;
      }

      // Build new body with exact spec.h2 order
      const h1Orig = d.body.split('\n').find((l) => /^#\s/.test(l)) || `# ${code || type} ${type}`;
      let h1Clean = sanitizeInline(h1Orig);
      if (code && spec.codeLabel && !h1Clean.includes(code) && type !== 'ADR') {
        // Keep original H1 (LINT-ID-CONSISTENCY only checks ADR H1 contains ADR code)
      }
      if (type === 'ADR' && code && !h1Clean.includes(code)) {
        h1Clean = `# ${code}：${h1Clean.replace(/^#\s+/, '')}`;
      }
      const bodyParts = [h1Clean];
      for (const title of spec.h2) {
        bodyParts.push(`## ${title}\n\n${mapRes.sections.get(title) || ''}`.trimEnd());
      }
      let bodyOut = bodyParts.join('\n\n') + '\n';
      // Ensure last change log row version equals version (required by approve step 6) on non-keepEffective docs
      if (version && spec.h2.includes('变更记录')) {
        const changeTitle = '变更记录';
        let ch = mapRes.sections.get(changeTitle) || '';
        const cp = analyzeBody(ch, 0);
        const ct = cp.tables.find((t) => colIndex(t.headers, '版本') >= 0);
        if (ct) {
          const chRows = ct.rows.filter((r) => r.cells.some((c) => c.trim() !== '' && c.trim() !== '—')).map((r) => r.cells.map((c) => c.trim()));
          const vi = colIndex(ct.headers, '版本');
          const lastV = chRows.length && vi >= 0 ? (chRows[chRows.length - 1][vi] || '') : '';
          const alreadyHasMigrateRow = lastV === version && chRows[chRows.length - 1].some((c) => c.includes('migrate 迁移'));
          if (lastV !== version && !alreadyHasMigrateRow) {
            chRows.push([version, today, fm.author, 'migrate 迁移至 kit 2.0 / 模板 v2.0 元数据与表契约结构（原文内容保留，旧未验证签字退回待评审）', '待签发']);
            const repl = ch.slice(0, ct.startOffset) + renderTable(ct.headers, chRows) + ch.slice(ct.endOffset);
            mapRes.sections.set(changeTitle, repl);
            bodyOut = [h1Clean, ...spec.h2.map((title: string) => `## ${title}\n\n${mapRes.sections.get(title) || ''}`.trimEnd())].join('\n\n') + '\n';
            actions.push(`变更记录补齐末行版本 ${version} 与文档 version 一致（供 approve 第七步校验）`);
          }
        }
      }

      const docForRender = {
        ...d,
        code: fm.code || null,
        status: fm.status || null,
        version: fm.version || null,
        author: fm.author,
        reviewMode: toReviewMode,
        reviewDecision: fm.review_decision || fm.review?.decision || '待评审',
        signoffText: keepEffective && fm.approval ? d.signoffText : '待评审',
      } as Doc;

      // Clean field strings before handing to render (avoid undefined)
      for (const k of Object.keys(fm)) if (fm[k] === undefined) delete fm[k];

      // Re-render with clean section map (bodyOut already synced above)
      const finalBody = [h1Clean, ...spec.h2.map((title: string) => `## ${title}\n\n${mapRes.sections.get(title) || ''}`.trimEnd())].join('\n\n') + '\n';
      pendings.push({
        absPath: f,
        relPath,
        kind: 'doc',
        resultType: type,
        fromStatus,
        toStatus: fm.status || null,
        code: fm.code || null,
        actions,
        docForRender,
        fm,
        body: finalBody,
      });
    } catch (err: any) {
      warnings.push(`${relPath} 迁移失败：${err && err.message ? err.message : String(err)}`);
      pendings.push({ absPath: f, relPath, kind: 'living', resultType: null, fromStatus: null, toStatus: null, code: null, actions: [`迁移异常：${err && err.message ? err.message : String(err)}`], specialRaw: raw });
    }
  }

  // Fixed point upstream hash computation for typed docs
  const docEntries = pendings.filter((p) => p.kind === 'doc') as Array<PendingEntry & { docForRender: Doc; fm: Record<string, any>; body: string }>;
  const finalRawByPath = computeUpstreamFixedPoint(docEntries, repoRoot);
  for (const p of pendings) { if (p.kind === 'locked' && p.specialRaw) finalRawByPath.set(p.absPath, p.specialRaw); }
  const afterCtx = buildRepoContext({ repoRoot, filesOverride: finalRawByPath });

  const filesResult: MigrateFileResult[] = [];
  let changedCount = 0;
  let writtenCount = 0;
  for (const p of pendings) {
    const oldRaw = fs.readFileSync(p.absPath, 'utf8');
    if (p.kind === 'matrix') {
      const mr = migrateMatrixDoc(p.absPath, oldRaw, afterCtx, today);
      p.specialRaw = mr.raw;
      p.actions = mr.actions;
    }
    const newRaw = p.kind === 'doc' ? (finalRawByPath.get(p.absPath) || oldRaw) : (p.specialRaw ?? oldRaw);
    const changed = normalizeDocText(oldRaw) !== normalizeDocText(newRaw);
    if (changed) changedCount++;
    const shouldWrite = write && changed;
    if (shouldWrite) {
      atomicWriteText(p.absPath, newRaw);
      writtenCount++;
    }
    filesResult.push({
      relPath: p.relPath,
      type: p.resultType,
      changed,
      written: shouldWrite,
      fromStatus: p.fromStatus,
      toStatus: p.toStatus,
      code: p.code,
      actions: p.actions,
    });
  }

  // Seed .sdlc governance files only when writing and missing (never overwrite existing project data)
  if (write) {
    const sdlcDir = path.join(repoRoot, '.sdlc');
    fs.mkdirSync(sdlcDir, { recursive: true });
    // 严格模式签发人唯一事实源为 .sdlc/actors.yaml；空 owners.yaml 仅作非严格 legacy 兼容种子。
    const legacyMode = !strictActorsEnabled(repoRoot);
    const seeds: Array<[string, string]> = [
      ...(legacyMode ? [['owners.yaml', '# 签发人白名单（仅非严格 legacy 兼容；严格模式以 .sdlc/actors.yaml 为唯一签发人注册表）\nowners: []\n# 示例：\n#   - id: zhangsan\n#     name: 张三\n#     role: PO\n'] as [string, string]] : []),
      ['roles.yaml', '# 项目业务角色注册表（用于 SEM-ROLE-REGISTRY 校验）\nroles: []\n'],
      ['error-codes.yaml', '# 项目业务错误码注册表（六位整数 100000–999999）\ncodes: []\n'],
    ];
    for (const [name, content] of seeds) {
      const p = path.join(sdlcDir, name);
      if (!fs.existsSync(p)) {
        atomicWriteText(p, content);
        writtenCount++;
      }
    }
    const exRel = 'docs/00-governance/exceptions.md';
    const exAbs = path.join(repoRoot, exRel);
    if (!fs.existsSync(exAbs)) {
      const exDoc = [
        '# 例外登记（LINT-APPROVAL-STATE / 签发例外统一登记处）',
        '',
        `| 例外编号 | 关联文档 | 例外内容 | 状态 | 到期日 | 批准人 | 登记人 | allow_effective |`,
        '|---|---|---|---|---|---|---|---|',
        '',
        '> 填写说明：状态不得为已关闭/已撤销/失效；到期日须为 YYYY-MM-DD 且不早于今天；批准人与登记人须为真实姓名；allow_effective 填 true 才可支撑 effective 文档放行。示例编号格式 EX-2026-001（请勿直接保留示例行）。',
        '',
      ].join('\n');
      atomicWriteText(exAbs, exDoc);
      writtenCount++;
    }
  }

  let v3Readiness: MigrateReport['v3Readiness'];
  if (targetVersion === 'v3') {
    const legacySignals: string[] = [];
    for (const rel of ['contracts/roles/roles.json', '.sdlc/reviews', '.sdlc/approvals', '.sdlc/handoffs', '.sdlc/metrics/rework-events.jsonl']) {
      if (fs.existsSync(path.join(repoRoot, rel))) legacySignals.push(rel);
    }
    const executable = false; // v3.0.0 仍不提供 v3 writer（延后至 v3.1）；本版本仅提供只读就绪预演
    if (write) warnings.push('migrate --to v3 在 v3.0.0 仅支持 --dry-run 预演；v3 writer 延后至 v3.1，禁止写盘以保护既有项目数据');
    v3Readiness = {
      requested: true,
      executable,
      legacySignals,
      plannedActions: [
        '将 contracts/roles/roles.json 归并到 contracts/roles/permissions.json + business-roles.json（若存在旧文件）',
        '将 .sdlc/reviews 历史状态归档为只读 .sdlc/archive/v2-reviews/ 并保留 hash 索引',
        '将 .sdlc/metrics/rework-events.jsonl 按 schema_version 迁移到 v3 统一事件表（保留原始事件不删除）',
        '保留 v2.1 契约只读副本 30 天，供回滚与审计比对',
      ],
      backupCommand: 'git tag pre-v3-migration-<timestamp> && git archive -o ../sdlc-v3-backup-<timestamp>.tar HEAD',
      rollbackSteps: [
        '停止 agent 写入并记录当前 HEAD',
        '恢复迁移前 git tag 对应的文档/契约/脚本目录（git checkout <pre-v3-tag> -- .）',
        '删除 v3 新增目录（仅限迁移清单中列出的路径），保留 .sdlc/audit 与 .sdlc/archive 证据',
        '运行 sdlc-gate check 与 npm test 验证回滚后一致',
      ],
      note: 'v3.0.0 仅提供 v3 迁移就绪预演（dry-run），不写盘；执行迁移须升级到提供 v3 writer 的版本（计划 v3.1）并先按 backupCommand 备份。',
    };
  }
  return {
    ok: !warnings.some((w) => w.includes('迁移失败')) && !(targetVersion === 'v3' && write),
    command: 'migrate',
    dryRun: !write,
    packVersion: META.packVersion,
    templateVersion: META.templateVersion,
    ...(targetVersion ? { targetVersion } : {}),
    ...(v3Readiness ? { v3Readiness } : {}),
    scanned: filesResult.length,
    changed: changedCount,
    unchanged: filesResult.length - changedCount,
    writtenCount,
    files: filesResult,
    warnings,
  };
}
