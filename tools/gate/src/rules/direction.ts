import { colIndex } from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { extractDocPaths, extractReferenceCandidates, getReferenceGraph, refLabel } from './references';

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
  BUG: ['PRD', 'MOD', 'FEAT', 'TD', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'TR', 'BUG'],
  DELIVERY: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK'],
  ITER: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TP', 'TC', 'TR', 'DELIVERY'],
  RELEASE: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TP', 'TC', 'TR', 'DELIVERY', 'BUG', 'ITER'],
  RUNBOOK: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE'],
  INCIDENT: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE', 'RUNBOOK', 'SECURITY'],
  SECURITY: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE', 'RUNBOOK', 'INCIDENT'],
};

const EXEMPT_TYPES = new Set(['CR', 'REVIEW', 'TASKLIST']);
const TASK_ALLOWED = new Set(ALLOWED_UPSTREAM.TASK);

// 仅校验显式上游/声明字段（frontmatter）与指定关系表；普通目录/对照/证据表格不扫描，避免误报。
const FIELD_RULES: Record<string, Record<string, string[]>> = {
  MOD: {
    所属总纲: ['PRD'],
    下游特性: ['PRD'],
    下游设计: ['PRD'],
  },
  FEAT: {
    所属模块: ['MOD'],
    所属总纲: ['PRD'],
  },
  TD: { 对应需求: ['FEAT', 'MOD', 'PRD'] },
  ADR: { 所属模块: ['MOD'], 关联技术方案: ['TD'] },
  API: {
    所属技术方案: ['TD'],
    关联需求: ['FEAT', 'MOD', 'PRD'],
    对应需求: ['FEAT', 'MOD', 'PRD'],
    关联接口项: ['TD'],
    关联任务: ['TD', 'FEAT', 'MOD', 'PRD'],
    关联用例: ['TD', 'FEAT', 'MOD', 'PRD'],
    任务包: ['TD', 'FEAT', 'MOD', 'PRD'],
  },
  DB: { 所属技术方案: ['TD'] },
  UIUX: {
    对应需求: ALLOWED_UPSTREAM.UIUX,
    对应特性: ALLOWED_UPSTREAM.UIUX,
    所属特性: ALLOWED_UPSTREAM.UIUX,
    所属模块: ALLOWED_UPSTREAM.UIUX,
    所属总纲: ALLOWED_UPSTREAM.UIUX,
    所属技术方案: ALLOWED_UPSTREAM.UIUX,
    关联技术方案: ALLOWED_UPSTREAM.UIUX,
    关联需求: ALLOWED_UPSTREAM.UIUX,
    关联接口项: ALLOWED_UPSTREAM.UIUX,
  },
  DELIVERY: {
    任务包: ['TASK'],
    关联需求: ['PRD', 'MOD', 'FEAT'],
    对应需求: ['PRD', 'MOD', 'FEAT'],
    所属技术方案: ['TD'],
    关联技术方案: ['TD'],
    关联接口项: ['TD'],
    发布计划: ['TASK', 'PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX'],
    发布版本: ['TASK', 'PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX'],
    目标文档: ['TASK', 'PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX'],
  },
  TP: {
    对应需求: ['FEAT', 'MOD', 'PRD'],
    所属需求: ['FEAT', 'MOD', 'PRD'],
    关联需求: ['FEAT', 'MOD', 'PRD'],
    任务包: ['TASK'],
    关联任务: ['TASK'],
    所属技术方案: ['TD'],
    关联技术方案: ['TD'],
    关联接口项: ['TD'],
  },
  TC: {
    特性: ['FEAT'],
    所属特性: ['FEAT'],
    对应需求: ['FEAT', 'MOD', 'PRD'],
    关联需求: ['FEAT', 'MOD', 'PRD'],
    测试计划: ['TP'],
    关联测试计划: ['TP'],
    任务包: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP'],
    关联任务: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP'],
  },
  TR: {
    测试计划: ['TP'],
    测试用例: ['TC'],
    特性: ['FEAT'],
    对应需求: ['FEAT', 'MOD', 'PRD'],
    关联需求: ['FEAT', 'MOD', 'PRD'],
    关联任务: ['TASK'],
    任务包: ['TASK'],
    交付说明: ['DELIVERY'],
    缺陷: ['BUG'],
    关联缺陷: ['BUG'],
    发布计划: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'DELIVERY', 'BUG'],
    发布版本: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'DELIVERY', 'BUG'],
  },
  BUG: {
    关联需求: ['FEAT', 'MOD', 'PRD'],
    关联需求或用例: ALLOWED_UPSTREAM.BUG,
    关联用例: ['TC'],
    关联缺陷: ['TR', 'BUG'],
    测试报告: ['TR'],
    关联任务: ['TASK'],
    任务包: ['TASK'],
    关联发布: ['PRD', 'MOD', 'FEAT', 'TD', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'TR', 'BUG'],
    发布计划: ['PRD', 'MOD', 'FEAT', 'TD', 'API', 'DB', 'UIUX', 'TP', 'TC', 'TASK', 'TR', 'BUG'],
  },
  ITER: {
    特性: ['FEAT'],
    关联需求: ['FEAT', 'MOD', 'PRD'],
    任务包: ['TASK'],
    关联任务: ['TASK'],
    测试计划: ['TP'],
    测试用例: ['TC'],
    测试报告: ['TR'],
    交付说明: ['DELIVERY'],
    发布计划: ALLOWED_UPSTREAM.ITER,
  },
  RELEASE: {
    特性: ['FEAT'],
    任务包: ['TASK'],
    测试报告: ['TR'],
    关联需求: ['FEAT', 'MOD', 'PRD'],
    测试计划: ['TP'],
    测试用例: ['TC'],
    缺陷: ['BUG'],
    迭代: ['ITER'],
    发布计划: ALLOWED_UPSTREAM.RELEASE,
  },
  RUNBOOK: {
    关联发布: ['RELEASE'],
    发布计划: ['RELEASE'],
    发布版本: ['RELEASE'],
    目标文档: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TR', 'RELEASE'],
  },
  INCIDENT: {
    关联发布: ['RELEASE'],
    发布计划: ['RELEASE'],
    发布版本: ['RELEASE'],
    关联事件: ['SECURITY'],
    相关事件: ['SECURITY'],
    任务包: ['TASK'],
    关联任务: ['TASK'],
    测试报告: ['TR'],
  },
  SECURITY: {
    关联发布: ['RELEASE'],
    发布计划: ['RELEASE'],
    发布版本: ['RELEASE'],
    关联事件: ['INCIDENT'],
    相关事件: ['INCIDENT'],
    任务包: ['TASK'],
    关联任务: ['TASK'],
    测试报告: ['TR'],
  },
};

const DOC_CODE_PREFIX_TO_TYPE: Record<string, string> = {
  PRD: 'PRD', MOD: 'MOD', FEAT: 'FEAT', TD: 'TD', ADR: 'ADR', API: 'API', DB: 'DB', UIUX: 'UIUX',
  TASK: 'TASK', TP: 'TP', TC: 'TC', TR: 'TR', BUG: 'BUG', CR: 'CR', INC: 'INCIDENT', SEC: 'SECURITY',
  REVIEW: 'REVIEW', ITER: 'ITER',
};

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

  const checkRefCell = (doc: Doc, raw: string, allowedTypes: string[], where: string, line: number) => {
    const owners = graph.resolveRefCell(raw);
    if (owners.length === 0) return;
    for (const owner of owners) {
      if (!owner.type) continue;
      if (owner === doc || owner.relPath.replace(/\\/g, '/').toLowerCase() === doc.relPath.replace(/\\/g, '/').toLowerCase()) continue;
      if (allowedTypes.includes(owner.type)) continue;
      push(doc, line,
        `引用方向非法：${doc.type} ${refLabel(doc)} → ${owner.type} ${refLabel(owner)}（字段=${where}）；${doc.type} 在该字段/表允许的上游类型为 [${allowedTypes.join('/') || '无'}]，不得引用下游/执行/记录文档`);
    }
  };

  const checkTableColumn = (doc: Doc, table: { headers: string[]; rows: Array<{ cells: string[]; line: number }> }, columnName: string, allowedTypes: string[], label: string) => {
    const ci = colIndex(table.headers, columnName);
    if (ci < 0) return;
    for (const row of table.rows) {
      const raw = String(row.cells[ci] || '').trim();
      if (!raw || raw === '—') continue;
      checkRefCell(doc, raw, allowedTypes, `${label}[${columnName}]`, row.line);
    }
  };

  // TASK 严格限制：只校验 §2 task-refs 的目标文档；其他表格/字段（blocked_by 等）不在此泛化扫描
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
        if (!raw.trim() || raw.trim() === '—') continue;
        const { tokens, paths, releases } = extractReferenceCandidates(raw);
        const reportTaskTarget = (owner: Doc) => {
          if (!owner.type) return;
          if (owner === doc) return;
          if (TASK_ALLOWED.has(owner.type)) return;
          push(doc, row.line,
            `引用方向非法：TASK ${refLabel(doc)} → ${owner.type} ${refLabel(owner)}（来源=§2 task-refs）；下游测试/发布/记录文档不得作为 TASK 上游切片，TASK §2 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX，测试口径请引用 FEAT 的 FR/AC，避免测试结果更新反向污染任务包`);
        };
        for (const p of paths) {
          const owner = graph.resolvePath(p);
          if (!owner) {
            push(doc, row.line,
              `引用方向非法：TASK ${refLabel(doc)} §2 task-refs 引用了非受管或无法解析的文档路径 ${p}；TASK 上游仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX（测试口径请引用 FEAT 的 FR/AC，不得引用 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER/TASKLIST）`);
          } else {
            reportTaskTarget(owner);
          }
        }
        for (const tok of tokens) {
          const owner = graph.resolveToken(tok);
          if (owner) {
            reportTaskTarget(owner);
            continue;
          }
          const prefix = tok.split('-')[0]?.toUpperCase() || '';
          const prefType = DOC_CODE_PREFIX_TO_TYPE[prefix];
          if (prefType && !TASK_ALLOWED.has(prefType)) {
            push(doc, row.line,
              `引用方向非法：TASK ${refLabel(doc)} → ${prefType} ${tok}（来源=§2 task-refs）；下游测试/发布/记录文档不得作为 TASK 上游切片，TASK §2 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX`);
          }
        }
        for (const rel of releases) {
          const owner = graph.resolveToken(rel);
          if (owner) reportTaskTarget(owner);
        }
      }
    }
  }

  // 非 TASK：只检查显式上游/声明字段与指定关系表
  for (const doc of graph.activeDocs) {
    if (!doc.type || EXEMPT_TYPES.has(doc.type) || doc.type === 'TASK') continue;
    const fieldRules = FIELD_RULES[doc.type];
    if (!fieldRules) continue;

    for (const [field, allowedTypes] of Object.entries(fieldRules)) {
      if (!Object.prototype.hasOwnProperty.call(doc.frontmatter || {}, field)) continue;
      const val = doc.frontmatter[field];
      const raw = Array.isArray(val) ? val.map((x) => String(x ?? '')).join(' ') : String(val ?? '');
      if (!raw.trim() || raw.trim() === '—') continue;
      checkRefCell(doc, raw, allowedTypes, field, doc.lineOfKey(field));
    }

    // 指定关系表（仅限契约/模板中具有明确关系的表与列）
    if (doc.type === 'TD') {
      const t = doc.tables.find((x) => x.anchor === 'trace-map')
        || doc.tables.find((x) => colIndex(x.headers, '需求编号') >= 0 && colIndex(x.headers, '业务规则') >= 0);
      if (t) {
        for (const col of ['需求编号', '业务规则', '关键验收标准']) {
          checkTableColumn(doc, t, col, ['PRD', 'MOD', 'FEAT'], 'trace-map');
        }
      }
    }
    if (doc.type === 'FEAT') {
      const t = doc.tables.find((x) => x.anchor === 'dependency')
        || doc.tables.find((x) => colIndex(x.headers, '类型') >= 0 && colIndex(x.headers, '对象') >= 0 && colIndex(x.headers, '若变更的影响') >= 0);
      if (t) checkTableColumn(doc, t, '对象', ['PRD', 'MOD', 'FEAT'], 'dependency');
    }
    if (doc.type === 'TC') {
      const t = doc.tables.find((x) => x.anchor === 'test-cases')
        || doc.tables.find((x) => colIndex(x.headers, '用例编号') >= 0 && colIndex(x.headers, '关联验收标准') >= 0);
      if (t) checkTableColumn(doc, t, '关联验收标准', ALLOWED_UPSTREAM.TC, 'test-cases');
    }
    if (doc.type === 'BUG') {
      const t = doc.tables.find((x) => x.anchor === 'bug-list')
        || doc.tables.find((x) => colIndex(x.headers, '缺陷编号') >= 0 && colIndex(x.headers, '关联需求或用例') >= 0);
      if (t) checkTableColumn(doc, t, '关联需求或用例', ALLOWED_UPSTREAM.BUG, 'bug-list');
    }
    if (doc.type === 'RELEASE') {
      const t = doc.tables.find((x) => x.anchor === 'release-scope')
        || doc.tables.find((x) => colIndex(x.headers, '特性') >= 0 && colIndex(x.headers, '测试报告') >= 0 && colIndex(x.headers, '任务包') >= 0);
      if (t) {
        for (const col of ['特性', '模块', '测试报告', '任务包']) {
          checkTableColumn(doc, t, col, ALLOWED_UPSTREAM.RELEASE, 'release-scope');
        }
      }
    }
  }
  return out;
}
