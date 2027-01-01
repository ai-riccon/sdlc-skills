import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { colIndex } from '../contracts';
import { buildRepoContext, Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { DocTable, Finding } from '../types';
import { extractReferenceCandidates, getReferenceGraph, refLabel } from './references';
import { getBaselineChanges } from '../git-baseline';
import { isTaskMachineRefreshOnly } from './baseline';

const GIT_UNTRACKED = 'UNTRACKED';

function gitFirstCommit(repoRoot: string, relPath: string, cache: Map<string, string | null>): string | null {
  if (!fs.existsSync(path.join(repoRoot, '.git'))) return null;
  const key = String(relPath || '').replace(/\\/g, '/');
  if (cache.has(key)) return cache.get(key)!;
  const git = (args: string[]) => spawnSync('git', ['-C', repoRoot, ...args], { encoding: 'utf8', timeout: 5000 });
  const tracked = git(['ls-files', '--error-unmatch', '--', key]);
  if (tracked.error) { cache.set(key, null); return null; }
  if (tracked.status !== 0) {
    cache.set(key, GIT_UNTRACKED);
    return GIT_UNTRACKED;
  }
  const log = git(['log', '--format=%H', '--', key]);
  if (log.error || log.status !== 0) { cache.set(key, null); return null; }
  const hashes = String(log.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[0-9a-f]{7,40}$/i.test(s));
  const first = hashes.length > 0 ? hashes[hashes.length - 1] : GIT_UNTRACKED;
  cache.set(key, first);
  return first;
}

function gitIsAncestor(repoRoot: string, ancestor: string, descendant: string): boolean {
  const r = spawnSync('git', ['-C', repoRoot, 'merge-base', '--is-ancestor', ancestor, descendant], { encoding: 'utf8', timeout: 5000 });
  return !r.error && r.status === 0;
}

function docIntroducedAfterCr(repoRoot: string, crRel: string, depRel: string, cache: Map<string, string | null>): boolean {
  const crFirst = gitFirstCommit(repoRoot, crRel, cache);
  if (crFirst === null) return false;
  const depFirst = gitFirstCommit(repoRoot, depRel, cache);
  if (depFirst === null) return false;
  if (crFirst === GIT_UNTRACKED) return depFirst === GIT_UNTRACKED;
  if (depFirst === GIT_UNTRACKED) return true;
  if (depFirst === crFirst) return true;
  return gitIsAncestor(repoRoot, crFirst, depFirst);
}

const IMPACT_COLS = ['受影响文档', '关系', '处置', '依据与验证证据'];
const IMPACT_RELATIONS = ['下游', '同级', '新增', '本CR修订'];
const IMPACT_DISPOSITIONS = ['已同步', '新增', '活文档更新', '核对无需修改', '不适用'];
const EVIDENCE_REQUIRED = new Set(['活文档更新', '核对无需修改', '不适用']);

function cellText(v: unknown): string {
  return String(v ?? '').replace(/`/g, '').trim();
}

function fieldString(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '')).join(' ');
  if (v === null || v === undefined) return '';
  return String(v);
}

function isPlaceholderish(v: unknown): boolean {
  const s = cellText(v);
  if (!s) return true;
  if (/^[-—–/]+$/.test(s)) return true;
  if (/^(?:无|待补充|待填写|待填|待定|TBD|TODO|FIXME|N\/A|NA|占位|占位符)$/i.test(s)) return true;
  if (/<[^<>]*>/.test(s)) return true;
  if (/_{2,}/.test(s)) return true;
  if (/^待(?:补充|填写|填|定)/.test(s)) return true;
  return false;
}

function isMeaningfulRow(cells: string[]): boolean {
  return cells.some((c) => {
    const s = cellText(c);
    return Boolean(s) && !/^[-—–/]+$/.test(s);
  });
}

function docKey(d: Doc): string {
  return String(d.relPath || '').replace(/\\/g, '/').toLowerCase();
}

function findImpactTable(doc: Doc): DocTable | null {
  return doc.tables.find((t) => t.anchor === 'change-impact')
    || doc.tables.find((t) => IMPACT_COLS.every((c) => colIndex(t.headers, c) >= 0))
    || null;
}

function changeSourceTokens(doc: Doc): string[] {
  const raw = fieldString(doc.frontmatter?.['变更来源']);
  const out = new Set<string>();
  for (const m of raw.matchAll(/CR-\d{8}-\d{3}/gi)) out.add(m[0].toUpperCase());
  return Array.from(out);
}

function hasChangeSource(doc: Doc, crCode: string): boolean {
  return changeSourceTokens(doc).includes(crCode.toUpperCase());
}

/** 文档是否被晚于当前 CR 的后续 CR 再次变更（旧 CR 为历史快照，不再追溯新版本） */
function hasLaterChangeSource(doc: Doc, crCode: string): boolean {
  const current = crCode.toUpperCase();
  return changeSourceTokens(doc).some((c) => c > current);
}

function hasReplacement(doc: Doc): boolean {
  const v = doc.frontmatter?.['替代文档'];
  return Object.prototype.hasOwnProperty.call(doc.frontmatter || {}, '替代文档') && !isPlaceholderish(fieldString(v));
}

export function runCrImpactRules(ctx: RepoContext): Finding[] {
  const graph = getReferenceGraph(ctx);
  const activeSet = new Set(graph.activeDocs);
  const out: Finding[] = [];
  const baseline = getBaselineChanges(ctx);
  const gitCommits = new Map<string, string | null>();
  const crDocs = graph.activeDocs.filter((d) => d.type === 'CR' && d.code);

  for (const cr of crDocs) {
    const crCode = String(cr.code || '').trim();
    if (!crCode) continue;
    const changedDocs = graph.activeDocs.filter((d) =>
      d.type !== 'CR' && d.type !== 'REVIEW' && hasChangeSource(d, crCode) && !hasLaterChangeSource(d, crCode));
    const hasChangedDocs = changedDocs.length > 0;
    const push = (line: number, msg: string) => out.push(finding('CR-IMPACT-SYNC', cr, line, msg));
    const table = findImpactTable(cr);
    if (!table) {
      if (!hasChangedDocs) continue;
      const hasAnchor = /<!--\s*table:change-impact\s*-->/.test(cr.raw);
      push(1, hasAnchor
        ? `change-impact 表缺少必需列或表格结构非法（需含 ${IMPACT_COLS.join('、')}）`
        : `CR ${crCode} 存在带 变更来源 的变更文档时，必须在 §2 影响 提供 change-impact 表（列：${IMPACT_COLS.join('、')}），逐项列出本 CR 变更文档与全部被引用关联文档的处置与依据（可运行 change impact --file ${cr.relPath} 自动计算待评估清单）`);
      continue;
    }
    const missingCols = IMPACT_COLS.filter((c) => colIndex(table.headers, c) < 0);
    if (missingCols.length > 0) {
      if (!hasChangedDocs) continue;
      push(table.startLine, `change-impact 表缺少必需列：${missingCols.join('、')}（需含 ${IMPACT_COLS.join('、')}）`);
      continue;
    }
    const iTarget = colIndex(table.headers, '受影响文档');
    const iRel = colIndex(table.headers, '关系');
    const iDisp = colIndex(table.headers, '处置');
    const iEv = colIndex(table.headers, '依据与验证证据');

    interface ImpactRow {
      line: number;
      targetRaw: string;
      relation: string;
      disposal: string;
      evidence: string;
      target: Doc | null;
      targetKey: string;
    }
    const rows: ImpactRow[] = [];
    const rowsByKey = new Map<string, ImpactRow[]>();
    for (const r of table.rows) {
      if (!isMeaningfulRow(r.cells)) continue;
      const targetRaw = cellText(r.cells[iTarget]);
      const relation = cellText(r.cells[iRel]);
      const disposal = cellText(r.cells[iDisp]);
      const evidence = cellText(r.cells[iEv]);
      if (isPlaceholderish(targetRaw)) push(r.line, 'change-impact 行 受影响文档 不得为空或占位（须写文档 code 或相对路径）');
      if (!IMPACT_RELATIONS.includes(relation)) {
        push(r.line, `change-impact 行 关系 非法：实际=${relation || '(空)'}，仅允许 ${IMPACT_RELATIONS.join('/')}`);
      }
      if (!IMPACT_DISPOSITIONS.includes(disposal)) {
        push(r.line, `change-impact 行 处置 非法：实际=${disposal || '(空)'}，仅允许 ${IMPACT_DISPOSITIONS.join('/')}`);
      }
      if (EVIDENCE_REQUIRED.has(disposal) && isPlaceholderish(evidence)) {
        push(r.line, `change-impact 行 处置=${disposal} 必须在 依据与验证证据 写明非占位依据或验证证据（不得为空、横线、待填或占位）`);
      }
      const targets = targetRaw ? graph.resolveDocumentRefCell(targetRaw) : [];
      if (targetRaw && targets.length === 0) {
        push(r.line, `change-impact 行 受影响文档 无法解析为活动文档 code/路径或合法归档/新增文档：实际=${targetRaw || '(空)'}（不得引用幽灵文档）`);
      } else if (targets.length > 1) {
        push(r.line, `change-impact 行 受影响文档 必须恰好指向 1 个文档，实际解析为多个：${targets.map((t) => refLabel(t)).join('、')}`);
      }
      const target = targets.length === 1 ? targets[0] : null;
      if (target) {
        const active = activeSet.has(target);
        const superseded = active && hasLaterChangeSource(target, crCode);
        const changed = active && hasChangeSource(target, crCode);
        const replacement = hasReplacement(target);
        if (!superseded) {
          if (hasChangedDocs) {
            if (disposal === '已同步') {
              if (!active || !changed) {
                push(r.line, `change-impact 行 处置=已同步 要求 ${refLabel(target)} 是活动文档且 frontmatter 变更来源 含 ${crCode}（实际${active ? '缺少变更来源或指向未更新文档' : '指向归档/非活动文档'}）`);
              }
            } else if (disposal === '新增') {
              if (!active || !changed || replacement) {
                push(r.line, `change-impact 行 处置=新增 只能用于本 CR 新增文档（活动文档且 frontmatter 变更来源 含 ${crCode} 且无 替代文档）：实际=${refLabel(target)}`);
              }
            } else if (disposal === '活文档更新') {
              if (!active || target.type !== 'TASKLIST') {
                push(r.line, `change-impact 行 处置=活文档更新 仅允许活动 TASKLIST 活文档（实际=${active ? (target.type || '未知') : '归档/非活动文档'}：${refLabel(target)}）`);
              }
            }
          }
          // 处置=核对无需修改/不适用 却实际修改了目标文档：与 Git 基线 diff 对照
          if (baseline.available && (disposal === '核对无需修改' || disposal === '不适用')) {
            const rel = String(target.relPath || '').replace(/\\/g, '/');
            if (active && baseline.changed.has(rel) && !isTaskMachineRefreshOnly(ctx, target, baseline)) {
              push(r.line, `change-impact 行 处置=${disposal} 与基线实际改动不一致：${rel} 相对基线 ${baseline.baseRef || baseline.baseCommit} 已修改，不得声明无需修改/不适用；须改为 已同步/本CR修订 并走替代版本，或拆出新的 CR`);
            }
          }
        }
      }
      const row: ImpactRow = {
        line: r.line, targetRaw, relation, disposal, evidence, target,
        targetKey: target ? docKey(target) : '',
      };
      rows.push(row);
      if (target) {
        const key = docKey(target);
        if (!rowsByKey.has(key)) rowsByKey.set(key, []);
        rowsByKey.get(key)!.push(row);
      }
    }
    if (!hasChangedDocs) continue;
    if (rows.length === 0) {
      push(table.startLine, `CR ${crCode} 的 change-impact 表为空：本 CR 存在变更文档，必须至少列出变更文档与确有影响的依赖方`);
      continue;
    }

    // 1) 每个带 变更来源 的活动文档必须在 impact 表中有一行，且处置与新增/替代匹配
    for (const d of changedDocs) {
      const key = docKey(d);
      const docRows = rowsByKey.get(key) || [];
      const expected = hasReplacement(d) ? '已同步' : '新增';
      if (docRows.length === 0) {
        push(table.startLine, `CR ${crCode} 的 change-impact 表遗漏本 CR 变更文档 ${refLabel(d)}（${d.type}，${d.relPath}）；须增加一行并写 处置=${expected}`);
      } else if (!docRows.some((r) => r.disposal === expected)) {
        push(docRows[0].line, `CR ${crCode} 的变更文档 ${refLabel(d)} 在 change-impact 表中的处置应为 ${expected}（实际=${docRows.map((r) => r.disposal || '(空)').join('/')}）`);
      }
    }

    // 2) 受影响依赖方（下游/同级）覆盖：每个引用变更文档的活动文档须有影响评估行
    const changedKeys = new Set(changedDocs.map(docKey));
    const deps: Doc[] = [];
    for (const ref of graph.refs) {
      if (!ref.doc || !ref.target) continue;
      if (ref.doc.type === 'CR' || ref.doc.type === 'REVIEW') continue;
      if (!changedKeys.has(docKey(ref.target))) continue;
      if (!deps.includes(ref.doc)) deps.push(ref.doc);
    }
    for (const dep of deps) {
      const key = docKey(dep);
      const docRows = rowsByKey.get(key) || [];
      // 旧 CR 只约束其生效时已存在的依赖方；CR 之后（或同提交）新增的文档基于当前活动版本，不追溯旧 CR 影响表；后续 CR 再改的文档也不追溯旧 CR
      if (docIntroducedAfterCr(ctx.repoRoot, cr.relPath, dep.relPath, gitCommits)) continue;
      if (hasLaterChangeSource(dep, crCode)) continue;
      if (docRows.length === 0) {
        const hint = dep.type === 'TASKLIST'
          ? `活文档更新（仅 TASKLIST，须写更新证据）或 核对无需修改/不适用（须写依据）`
          : `已同步（若本 CR 已同步更新该文档且 frontmatter 变更来源 含 ${crCode}）或 核对无需修改/不适用（须写依据）`;
        push(table.startLine, `CR ${crCode} 的 change-impact 表遗漏受影响依赖方 ${refLabel(dep)}（${dep.type}，${dep.relPath}）；请补充一行并选择 处置=${hint}；可先运行 change impact --file ${cr.relPath} 自动列出待评估文档`);
      }
    }
  }
  return out;
}

export interface ChangeImpactResult {
  ok: boolean;
  exitCode: number;
  command: 'change impact';
  complete: boolean;
  cr?: string;
  cr_code?: string;
  targets: Array<{ relPath: string; type: string | null; code: string | null; active: boolean }>;
  changed: Array<{ relPath: string; type: string | null; code: string | null; expected: '新增' | '已同步'; disposition: string | null }>;
  related: Array<{ relPath: string; type: string | null; code: string | null; relatedTo: string[]; disposition: string | null }>;
  missing: Array<{ relPath: string; type: string | null; code: string | null; relatedTo: string[]; kind: 'changed' | 'related' }>;
  message: string;
  findings: Finding[];
}

/** 自动计算 CR 的变更文档与全部关联文档，并对比 change-impact 表返回待评估/遗漏清单。 */
export function runChangeImpact(opts: { repoRoot: string; file: string; cwd?: string }): ChangeImpactResult {
  const repoRoot = path.resolve(opts.repoRoot);
  const cwd = path.resolve(opts.cwd || process.cwd());
  const ctx = buildRepoContext({ repoRoot, cwd });
  const abs = path.isAbsolute(opts.file)
    ? path.resolve(opts.file)
    : (fs.existsSync(path.resolve(cwd, opts.file)) ? path.resolve(cwd, opts.file) : path.resolve(repoRoot, opts.file));
  const cr = ctx.docs.find((d) => path.resolve(d.absPath) === abs);
  if (!cr || cr.type !== 'CR') {
    const message = `未找到 CR 文档：${opts.file}`;
    return { ok: false, exitCode: 2, command: 'change impact', complete: false, targets: [], changed: [], related: [], missing: [], message, findings: [finding('GATE-ENV-NO-DOCS', opts.file, 1, message)] };
  }
  const crCode = String(cr.code || '').trim();
  const graph = getReferenceGraph(ctx);
  const activeSet = new Set(graph.activeDocs);

  // 目标文档：仅作参考信息，不自动视为实际变更文档
  const targetsMap = new Map<string, Doc>();
  const targetRaw = fieldString(cr.frontmatter?.['目标文档']);
  for (const tok of extractReferenceCandidates(targetRaw).tokens) {
    const target = graph.resolveToken(tok);
    if (target && target.type !== 'CR' && target.type !== 'REVIEW') targetsMap.set(docKey(target), target);
  }
  const targets = Array.from(targetsMap.values()).map((doc) => ({
    relPath: doc.relPath, type: doc.type || null, code: doc.code || null, active: activeSet.has(doc),
  }));

  // 实际变更文档：与 CR-IMPACT-SYNC 完全一致（活动文档、变更来源含本 CR、未被后续 CR 替代）
  const changedMap = new Map<string, Doc>();
  for (const d of graph.activeDocs) {
    if (d.type === 'CR' || d.type === 'REVIEW') continue;
    if (crCode && hasChangeSource(d, crCode) && !hasLaterChangeSource(d, crCode)) changedMap.set(docKey(d), d);
  }
  const changedKeys = new Set(changedMap.keys());

  // 全部关联文档：引用任一实际变更文档的活动下游/同级文档（与 CR-IMPACT-SYNC 的覆盖规则一致）
  const gitCommits = new Map<string, string | null>();
  const relatedMap = new Map<string, { doc: Doc; relatedTo: Set<string> }>();
  for (const ref of graph.refs) {
    if (!ref.doc || !ref.target) continue;
    if (ref.doc.type === 'CR' || ref.doc.type === 'REVIEW') continue;
    const tkey = docKey(ref.target);
    if (!changedKeys.has(tkey)) continue;
    const dkey = docKey(ref.doc);
    if (changedKeys.has(dkey)) continue;
    if (hasLaterChangeSource(ref.doc, crCode)) continue;
    if (docIntroducedAfterCr(repoRoot, cr.relPath, ref.doc.relPath, gitCommits)) continue;
    if (!relatedMap.has(dkey)) relatedMap.set(dkey, { doc: ref.doc, relatedTo: new Set() });
    relatedMap.get(dkey)!.relatedTo.add(ref.target.code || ref.target.relPath);
  }

  const table = findImpactTable(cr);
  const rowsByKey = new Map<string, Array<{ relation: string; disposition: string; evidence: string }>>();
  if (table) {
    const iTarget = colIndex(table.headers, '受影响文档');
    const iRel = colIndex(table.headers, '关系');
    const iDisp = colIndex(table.headers, '处置');
    const iEv = colIndex(table.headers, '依据与验证证据');
    if (iTarget >= 0 && iDisp >= 0) {
      for (const r of table.rows) {
        if (!isMeaningfulRow(r.cells)) continue;
        const rawTarget = cellText(r.cells[iTarget]);
        const relation = iRel >= 0 ? cellText(r.cells[iRel]) : '';
        const disposal = cellText(r.cells[iDisp]);
        const evidence = iEv >= 0 ? cellText(r.cells[iEv]) : '';
        if (!rawTarget) continue;
        for (const t of graph.resolveDocumentRefCell(rawTarget)) {
          const key = docKey(t);
          if (!rowsByKey.has(key)) rowsByKey.set(key, []);
          rowsByKey.get(key)!.push({ relation, disposition: disposal, evidence });
        }
      }
    }
  }
  const baseline = getBaselineChanges(ctx);
  const dispositionOfChanged = (doc: Doc, expected: '新增' | '已同步'): string | null => (
    (rowsByKey.get(docKey(doc)) || []).find((r) =>
      IMPACT_RELATIONS.includes(r.relation) && r.disposition === expected)?.disposition || null
  );
  const dispositionOfRelated = (doc: Doc): string | null => {
    const rel = String(doc.relPath || '').replace(/\\/g, '/');
    for (const r of rowsByKey.get(docKey(doc)) || []) {
      if (!IMPACT_RELATIONS.includes(r.relation)) continue;
      if (!IMPACT_DISPOSITIONS.includes(r.disposition)) continue;
      if (EVIDENCE_REQUIRED.has(r.disposition) && isPlaceholderish(r.evidence)) continue;
      if (r.disposition === '活文档更新') {
        if (doc.type === 'TASKLIST') return r.disposition;
        continue;
      }
      if (r.disposition === '核对无需修改' || r.disposition === '不适用') {
        if (baseline.available && baseline.changed.has(rel) && !isTaskMachineRefreshOnly(ctx, doc, baseline)) continue;
        return r.disposition;
      }
    }
    return null;
  };

  const changed = Array.from(changedMap.values())
    .map((doc) => {
      const expected: '新增' | '已同步' = hasReplacement(doc) ? '已同步' : '新增';
      return {
        relPath: doc.relPath,
        type: doc.type || null,
        code: doc.code || null,
        expected,
        disposition: dispositionOfChanged(doc, expected),
      };
    })
    .sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
  const related = Array.from(relatedMap.values())
    .map(({ doc, relatedTo }) => ({
      relPath: doc.relPath,
      type: doc.type || null,
      code: doc.code || null,
      relatedTo: Array.from(relatedTo).sort(),
      disposition: dispositionOfRelated(doc),
    }))
    .sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
  const missing: ChangeImpactResult['missing'] = [
    ...changed.filter((x) => !x.disposition).map(({ relPath, type, code }) => ({
      relPath, type, code, relatedTo: [] as string[], kind: 'changed' as const,
    })),
    ...related.filter((x) => !x.disposition).map(({ relPath, type, code, relatedTo }) => ({
      relPath, type, code, relatedTo, kind: 'related' as const,
    })),
  ].sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
  const complete = missing.length === 0;
  const missingChanged = missing.filter((x) => x.kind === 'changed').length;
  const missingRelated = missing.length - missingChanged;
  const message = complete
    ? `CR ${crCode} 已登记全部 ${changed.length} 份变更文档与 ${related.length} 份关联文档的影响评估`
    : `CR ${crCode} 有 ${missing.length} 项变更影响评估缺失或无效（变更文档 ${missingChanged}，关联文档 ${missingRelated}/${related.length}）；请补齐 change-impact 表的关系、处置与依据`;
  return {
    ok: true,
    exitCode: 0,
    command: 'change impact',
    complete,
    cr: cr.relPath,
    cr_code: crCode,
    targets,
    changed,
    related,
    missing,
    message,
    findings: [],
  };
}
