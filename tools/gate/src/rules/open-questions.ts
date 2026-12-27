import { colIndex } from '../contracts';
import type { Doc } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';

const CLOSED_STATUS_RE = /^(?:已关闭|已解决|已确认|已闭环|已答复|已完成|不适用|关闭)/;
const PENDING_CONCLUSION_RE = /^(?:待确认|待定|待讨论|待澄清|待答复|待补充|待填写|待决|TBD|TODO|FIXME|占位|占位符)/i;

function normalizeCell(value: unknown): string {
  return String(value ?? '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
}

function isClosedStatus(status: string): boolean {
  const s = normalizeCell(status).replace(/[。；;]+$/, '');
  if (!s) return false;
  return CLOSED_STATUS_RE.test(s);
}

function isPendingConclusion(conclusion: string): boolean {
  const s = normalizeCell(conclusion).replace(/[。；;]+$/, '');
  if (!s) return true;
  if (/^(?:[-—–/]+|N\/A)$/i.test(s)) return true;
  if (/^<[^<>]*>$/.test(s) || /^_{2,}$/.test(s)) return true;
  if (PENDING_CONCLUSION_RE.test(s)) return true;
  return false;
}

function isPlaceholderProblem(problem: string): boolean {
  const s = normalizeCell(problem);
  if (!s) return true;
  if (/^(?:[-—–/]+)$/.test(s)) return true;
  if (/^(?:无|暂无|无开放问题|无未决问题|无未闭环开放问题|待填写|待填|占位|占位符)$/i.test(s)) return true;
  if (/^<[^<>]*>$/.test(s) || /^_{2,}$/.test(s)) return true;
  return false;
}

function isOpenQuestionsTable(doc: Doc, table: Doc['tables'][number]): boolean {
  if (table.anchor === 'open-questions') return true;
  if (!/开放问题/.test(table.section || '')) return false;
  return colIndex(table.headers, '问题') >= 0
    && (colIndex(table.headers, '状态') >= 0 || colIndex(table.headers, '结论') >= 0);
}

export function runOpenQuestionsRule(docs: Doc[], phaseId: string): Finding[] {
  const out: Finding[] = [];
  for (const d of docs) {
    if (d.unrecognized || !d.type || !d.spec) continue;
    for (const t of d.tables) {
      if (!isOpenQuestionsTable(d, t)) continue;
      const problemIdx = colIndex(t.headers, '问题');
      const statusIdx = colIndex(t.headers, '状态');
      const conclusionIdx = colIndex(t.headers, '结论');
      for (const r of t.rows) {
        const cells = r.cells || [];
        if (!cells.some((c) => normalizeCell(c) !== '' && !/^[-—–/]+$/.test(normalizeCell(c)))) continue;
        const problem = problemIdx >= 0 ? normalizeCell(cells[problemIdx]) : normalizeCell(cells[1]);
        if (isPlaceholderProblem(problem)) continue;
        const status = statusIdx >= 0 ? normalizeCell(cells[statusIdx]) : '';
        const conclusion = conclusionIdx >= 0 ? normalizeCell(cells[conclusionIdx]) : '';
        const closed = isClosedStatus(status) && !isPendingConclusion(conclusion);
        if (closed) continue;
        const summary = problem.length > 80 ? `${problem.slice(0, 77)}...` : problem;
        const docLabel = d.code || d.relPath;
        const msg = `未关闭开放问题（${docLabel} 第 ${r.line} 行，问题：${summary}）：当前状态=${status || '(空)'}，结论=${conclusion || '(空)'}；请先通过 sdlc-grilling 向用户澄清并回填结论/关闭状态（已关闭/已解决/已确认/不适用），再重跑 stage-check --phase ${phaseId}`;
        out.push(finding('STAGE-OPEN-QUESTIONS', d, r.line, msg));
      }
    }
  }
  return out;
}
