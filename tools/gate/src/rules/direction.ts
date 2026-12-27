import { colIndex } from '../contracts';
import { RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { extractDocPaths, getReferenceGraph, refLabel } from './references';

export const ALLOWED_UPSTREAM: Record<string, string[]> = {
  PRD: [],
  MOD: ['PRD'],
  FEAT: ['PRD', 'MOD', 'FEAT'],
  TD: ['PRD', 'MOD', 'FEAT'],
  ADR: ['TD', 'FEAT', 'MOD', 'PRD'],
  API: ['TD', 'FEAT', 'MOD', 'PRD'],
  DB: ['TD', 'FEAT', 'MOD', 'PRD'],
  UIUX: ['TD', 'API', 'FEAT', 'MOD', 'PRD'],
  TASK: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX'],
  TP: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK'],
  TC: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP'],
  TR: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'DELIVERY', 'BUG'],
  BUG: ['PRD', 'MOD', 'FEAT', 'TD', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'TR'],
  DELIVERY: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK'],
  ITER: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TP', 'TC', 'TR', 'DELIVERY'],
  RELEASE: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TP', 'TC', 'TR', 'DELIVERY', 'BUG', 'ITER'],
  RUNBOOK: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE'],
  INCIDENT: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE', 'RUNBOOK', 'SECURITY'],
  SECURITY: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE', 'RUNBOOK', 'INCIDENT'],
};

const EXEMPT_TYPES = new Set(['CR', 'REVIEW', 'TASKLIST']);
const TASK_ALLOWED = new Set(ALLOWED_UPSTREAM.TASK);

export function runTraceDirectionRules(ctx: RepoContext): Finding[] {
  const graph = getReferenceGraph(ctx);
  const out: Finding[] = [];
  const seen = new Set<string>();
  const push = (src: any, line: number, message: string) => {
    const key = `${src.relPath}|${line}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(finding('TRACE-DIRECTION', src, line, message));
  };

  for (const ref of graph.refs) {
    const src = ref.doc;
    const tgt = ref.target;
    if (!src.type || !tgt.type) continue;
    if (EXEMPT_TYPES.has(src.type)) continue;
    // PRD 模块清单/规则适用模块列声明 MOD 属于清单定义，不是上游依赖（clean fixture 兼容）
    if (src.type === 'PRD' && tgt.type === 'MOD') continue;
    // TASK blocked_by 是任务编排依赖（跨服务 TASK 衔接），不计入上游切片引用方向
    if (src.type === 'TASK' && tgt.type === 'TASK' && ref.source === 'frontmatter:blocked_by') continue;
    const allowed = ALLOWED_UPSTREAM[src.type];
    if (!allowed) continue;
    if (allowed.includes(tgt.type)) continue;
    if (src.type === 'TASK') {
      push(src, ref.line,
        `引用方向非法：TASK ${refLabel(src)} → ${tgt.type} ${refLabel(tgt)}（来源=${ref.source}）；下游测试/发布/记录文档不得作为 TASK 上游切片（TASK §2 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX），测试口径请引用 FEAT 的 FR/AC，避免测试结果更新反向污染任务包`);
    } else {
      push(src, ref.line,
        `引用方向非法：${src.type} ${refLabel(src)} → ${tgt.type} ${refLabel(tgt)}（来源=${ref.source}）；${src.type} 允许的上游类型为 [${allowed.join('/') || '无'}]，不得引用下游/执行/记录文档`);
    }
  }

  // TASK §2 task-refs：任何非受管/未解析的文档路径也属于方向违规（不能绕过上游白名单）
  for (const doc of graph.activeDocs) {
    if (doc.type !== 'TASK') continue;
    const refTable = doc.tables.find((t) => t.anchor === 'task-refs')
      || doc.tables.find((t) => colIndex(t.headers, '引用的文档') >= 0 && colIndex(t.headers, '定位') >= 0);
    if (!refTable) continue;
    const cols = [colIndex(refTable.headers, '引用的文档'), colIndex(refTable.headers, '定位')].filter((i) => i >= 0);
    for (const row of refTable.rows) {
      if (!row.cells.some((c) => c.trim() && c.trim() !== '—')) continue;
      for (const ci of cols) {
        const raw = String(row.cells[ci] || '').replace(/`/g, '');
        if (!raw.trim()) continue;
        for (const p of extractDocPaths(raw)) {
          const owner = graph.resolvePath(p);
          if (!owner) {
            push(doc, row.line,
              `引用方向非法：TASK ${refLabel(doc)} §2 task-refs 引用了非受管或无法解析的文档路径 ${p}；TASK 上游仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX（测试口径请引用 FEAT 的 FR/AC，不得引用 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER）`);
          } else if (owner.type && !TASK_ALLOWED.has(owner.type)) {
            push(doc, row.line,
              `引用方向非法：TASK ${refLabel(doc)} §2 task-refs 引用 ${owner.type} ${refLabel(owner)}（路径=${p}）；下游测试/发布/记录文档不得作为 TASK 上游切片，测试口径请引用 FEAT 的 FR/AC，避免测试结果更新反向污染任务包`);
          }
        }
      }
    }
  }
  return out;
}
