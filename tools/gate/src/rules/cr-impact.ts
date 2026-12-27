import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { colIndex } from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { DocTable, Finding } from '../types';
import { getReferenceGraph, refLabel } from './references';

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

function hasReplacement(doc: Doc): boolean {
  const v = doc.frontmatter?.['替代文档'];
  return Object.prototype.hasOwnProperty.call(doc.frontmatter || {}, '替代文档') && !isPlaceholderish(fieldString(v));
}

export function runCrImpactRules(ctx: RepoContext): Finding[] {
  const graph = getReferenceGraph(ctx);
  const activeSet = new Set(graph.activeDocs);
  const out: Finding[] = [];
  const gitCommits = new Map<string, string | null>();
  const crDocs = graph.activeDocs.filter((d) => d.type === 'CR' && d.code);

  for (const cr of crDocs) {
    const crCode = String(cr.code || '').trim();
    if (!crCode) continue;
    const changedDocs = graph.activeDocs.filter((d) => d.type !== 'CR' && d.type !== 'REVIEW' && hasChangeSource(d, crCode));
    if (changedDocs.length === 0) continue;
    const push = (line: number, msg: string) => out.push(finding('CR-IMPACT-SYNC', cr, line, msg));
    const table = findImpactTable(cr);
    if (!table) {
      const hasAnchor = /<!--\s*table:change-impact\s*-->/.test(cr.raw);
      push(1, hasAnchor
        ? `change-impact 表缺少必需列或表格结构非法（需含 ${IMPACT_COLS.join('、')}）`
        : `CR ${crCode} 存在带 变更来源 的变更文档时，必须在 §2 影响 提供 change-impact 表（列：${IMPACT_COLS.join('、')}），逐项列出受影响下游/同级文档与处置证据`);
      continue;
    }
    const missingCols = IMPACT_COLS.filter((c) => colIndex(table.headers, c) < 0);
    if (missingCols.length > 0) {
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
        const changed = active && hasChangeSource(target, crCode);
        const replacement = hasReplacement(target);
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
    if (rows.length === 0) {
      push(table.startLine, `CR ${crCode} 的 change-impact 表为空：本 CR 存在变更文档，必须至少列出变更文档与受影响依赖方`);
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

    // 2) 受影响依赖方（下游/同级）覆盖：任何引用了变更文档 code/定义 ID/路径的活动文档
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
      // 旧 CR 只约束其生效时已存在的依赖方；CR 之后（或同提交）新增的文档基于当前活动版本，不追溯旧 CR 影响表
      if (docIntroducedAfterCr(ctx.repoRoot, cr.relPath, dep.relPath, gitCommits)) continue;
      if (docRows.length === 0) {
        const hint = dep.type === 'TASKLIST'
          ? `活文档更新（仅 TASKLIST，须写更新证据）或 核对无需修改/不适用（须写依据）`
          : `已同步（若本 CR 已同步更新该文档且 frontmatter 变更来源 含 ${crCode}）或 核对无需修改/不适用（须写依据）`;
        push(table.startLine, `CR ${crCode} 的 change-impact 表遗漏受影响依赖方 ${refLabel(dep)}（${dep.type}，${dep.relPath}）；请补充一行并选择 处置=${hint}`);
      }
    }
  }
  return out;
}
