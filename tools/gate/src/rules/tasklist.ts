import path from 'node:path';
import { colIndex, expandRangeTokens, extractIds, matchesIdKind } from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { DocTable, Finding } from '../types';

const DEV_STATUSES = ['未开始', '开发中', '开发完成', '阻塞', '不适用'];
const TEST_STATUSES = ['未测试', '测试中', '测试通过', '测试失败', '阻塞', '不适用'];
const FEAT_STATUSES = ['未开始', '开发中', '待测试', '测试中', '已完成', '阻塞'];
const TASKLIST_MODES = ['明细', '总览'];
const OVERVIEW_STATUSES = ['未开始', '进行中', '已完成', '阻塞'];

const PROGRESS_COLS = ['模块', '特性', 'FR 数', 'AC 总数', '开发完成 AC 数', '测试通过 AC 数', '特性状态', '最近更新'];
const CHECKLIST_COLS = ['模块', '特性', '功能需求', '验收标准', '开发任务', '开发状态', '测试用例', '测试状态', '证据'];
const INDEX_COLS = ['任务包', '交付说明/提交', '覆盖 AC', '对应 FR', '对应特性', '对应模块', '证据'];
const ORDER_COLS = ['执行顺序', '任务包', '依赖任务', '可并行任务', '调度说明'];
const OVERVIEW_INDEX_COLS = ['清单范围', '清单路径', '类型', '特性数', 'AC 总数', '开发完成 AC 数', '测试通过 AC 数', '状态', '最近更新'];
const ROOT_TASKLIST_REL = 'docs/tasks/task-list.md';

interface FeatInfo {
  code: string;
  module: string;
  doc: Doc;
  frIds: Set<string>;
  acIds: Set<string>;
}

interface AcInfo {
  id: string;
  featCode: string;
  module: string;
  frIds: Set<string>;
  line: number;
  doc: Doc;
}

interface FrInfo {
  id: string;
  featCode: string;
  module: string;
  line: number;
  doc: Doc;
}

interface TcInfo {
  result: string;
  evidence: string;
  line: number;
  doc: Doc;
}

interface TasklistModel {
  feats: Map<string, FeatInfo>;
  frs: Map<string, FrInfo>;
  acs: Map<string, AcInfo>;
  modCodes: Set<string>;
  taskCodes: Set<string>;
  taskFeat: Map<string, string>;
  taskDocs: Map<string, Doc>;
  taskBlockedBy: Map<string, string[]>;
  deliveryTasks: Map<string, Doc[]>;
  tcMap: Map<string, TcInfo>;
  hasTr: boolean;
  tasklists: Doc[];
}

interface TasklistScope {
  feats: Set<string>;
  tasks: Set<string>;
}

interface KindTokens {
  valid: string[];
  invalid: string[];
}

interface ChecklistBaseRow {
  line: number;
  modCell: string;
  featCell: string;
  frCell: string;
  acCell: string;
  devTasksCell: string;
  devStatus: string;
  tcCell: string;
  testStatus: string;
  evidence: string;
  modTokens: KindTokens;
  featTokens: KindTokens;
  frTokens: KindTokens;
  acTokens: KindTokens;
  devTokens: KindTokens;
  tcTokens: KindTokens;
}

interface IndexBaseRow {
  line: number;
  taskCell: string;
  taskTokens: KindTokens;
  coveredAcCell: string;
  coveredAcTokens: KindTokens;
  frCell: string;
  frTokens: KindTokens;
  featCell: string;
  featTokens: KindTokens;
  modCell: string;
  modTokens: KindTokens;
  deliveryCell: string;
  evidenceCell: string;
}

interface OrderBaseRow {
  line: number;
  orderCell: string;
  taskCell: string;
  taskTokens: KindTokens;
  depsCell: string;
  depsTokens: KindTokens;
  parallelCell: string;
  parallelTokens: KindTokens;
  noteCell: string;
}

interface ProgressBaseRow {
  line: number;
  moduleCell: string;
  featCell: string;
  featTokens: KindTokens;
  frCountCell: string;
  acTotalCell: string;
  devDoneCell: string;
  testPassedCell: string;
  statusCell: string;
  updatedCell: string;
}

function cleanCell(raw: unknown): string {
  return String(raw ?? '').replace(/`/g, '').trim();
}

function isTasklistPlaceholder(raw: unknown): boolean {
  const s = cleanCell(raw);
  if (!s) return true;
  if (/^[-—–/]+$/.test(s)) return true;
  if (/^(?:无|待补充|待填写|待填|待定|TBD|TODO|FIXME|N\/A|NA)$/i.test(s)) return true;
  if (/<[^<>]*>/.test(s)) return true;
  if (/_{2,}/.test(s)) return true;
  if (/^待(?:补充|填写|填|定)/.test(s)) return true;
  return false;
}

function looseKindTokens(raw: unknown, kind: string): KindTokens {
  const s = String(raw ?? '').replace(/`/g, '');
  const re = new RegExp(`(?<![A-Za-z0-9_-])(${kind}-[A-Za-z0-9-]+)`, 'g');
  const valid = new Set<string>();
  const invalid = new Set<string>();
  for (const m of s.matchAll(re)) {
    const tok = m[1].replace(/[-~.]+$/, '');
    if (!tok) continue;
    if (matchesIdKind(tok, kind)) valid.add(tok);
    else invalid.add(tok);
  }
  for (const tok of expandRangeTokens(s, kind)) {
    if (matchesIdKind(tok, kind)) valid.add(tok);
  }
  for (const tok of valid) invalid.delete(tok);
  return { valid: Array.from(valid), invalid: Array.from(invalid) };
}

function isMeaningfulCells(cells: string[]): boolean {
  return cells.some((c) => cleanCell(c) !== '' && !/^[-—–/]+$/.test(cleanCell(c)));
}

function fieldText(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '')).join(' ');
  if (v === null || v === undefined) return '';
  return String(v);
}

function buildModel(ctx: RepoContext): TasklistModel {
  const model: TasklistModel = {
    feats: new Map(),
    frs: new Map(),
    acs: new Map(),
    modCodes: new Set(),
    taskCodes: new Set(),
    taskFeat: new Map(),
    taskDocs: new Map(),
    taskBlockedBy: new Map(),
    deliveryTasks: new Map(),
    tcMap: new Map(),
    hasTr: false,
    tasklists: [],
  };
  for (const d of ctx.docs) {
    if (!d || d.unrecognized) continue;
    if (d.type === 'MOD' && d.code) model.modCodes.add(d.code);
    if (d.type === 'TASK' && d.code) {
      model.taskCodes.add(d.code);
      if (!model.taskDocs.has(d.code)) model.taskDocs.set(d.code, d);
      const featOfTask = extractIds(String(d.frontmatter?.['所属特性'] ?? d.fields?.['所属特性'] ?? ''), 'FEAT')[0] || '';
      if (featOfTask) model.taskFeat.set(d.code, featOfTask);
      const rawBlocked = fieldText(d.frontmatter?.blocked_by ?? d.fields?.blocked_by);
      model.taskBlockedBy.set(d.code, looseKindTokens(rawBlocked, 'TASK').valid);
    }
    if (d.type === 'TR') model.hasTr = true;
    if (d.type === 'TASKLIST') model.tasklists.push(d);
    if (d.type === 'DELIVERY') {
      const raw = fieldText(d.frontmatter?.['任务包'] ?? d.fields?.['任务包']);
      const { valid } = looseKindTokens(raw, 'TASK');
      for (const id of valid) {
        if (!model.deliveryTasks.has(id)) model.deliveryTasks.set(id, []);
        model.deliveryTasks.get(id)!.push(d);
      }
    }
  }
  for (const d of ctx.docs) {
    if (!d || d.unrecognized || d.type !== 'FEAT' || !d.code) continue;
    const module = extractIds(String(d.frontmatter?.['所属模块'] ?? d.fields?.['所属模块'] ?? ''), 'MOD')[0] || '';
    const feat: FeatInfo = { code: d.code, module, doc: d, frIds: new Set(), acIds: new Set() };
    model.feats.set(d.code, feat);
    for (const t of d.tables) {
      const headers = t.headers;
      const ni = colIndex(headers, '编号');
      if (ni < 0) continue;
      const isFrTable = (colIndex(headers, '功能需求') >= 0 || colIndex(headers, '功能需求名称') >= 0)
        && colIndex(headers, '特性编号') < 0;
      if (isFrTable) {
        for (const r of t.rows) {
          if (!isMeaningfulCells(r.cells)) continue;
          for (const tok of looseKindTokens(r.cells[ni], 'FR').valid) {
            feat.frIds.add(tok);
            if (!model.frs.has(tok)) model.frs.set(tok, { id: tok, featCode: d.code, module, line: r.line, doc: d });
          }
        }
      }
      const isAcTable = colIndex(headers, '预期结果') >= 0 && colIndex(headers, '对应 FR') >= 0;
      if (isAcTable) {
        const fi = colIndex(headers, '对应 FR');
        for (const r of t.rows) {
          if (!isMeaningfulCells(r.cells)) continue;
          const acIds = looseKindTokens(r.cells[ni], 'AC').valid;
          const frIds = new Set(fi >= 0 ? looseKindTokens(r.cells[fi], 'FR').valid : []);
          for (const acId of acIds) {
            feat.acIds.add(acId);
            if (!model.acs.has(acId)) {
              model.acs.set(acId, { id: acId, featCode: d.code, module, frIds, line: r.line, doc: d });
            }
          }
        }
      }
    }
  }
  for (const d of ctx.docs) {
    if (!d || d.unrecognized || d.type !== 'TC') continue;
    for (const t of d.tables) {
      const ti = colIndex(t.headers, '用例编号');
      if (ti < 0) continue;
      const resi = colIndex(t.headers, '结果');
      const evi = colIndex(t.headers, '证据');
      for (const r of t.rows) {
        if (!isMeaningfulCells(r.cells)) continue;
        const ids = looseKindTokens(r.cells[ti], 'TC').valid;
        for (const id of ids) {
          if (!model.tcMap.has(id)) {
            model.tcMap.set(id, {
              result: resi >= 0 ? cleanCell(r.cells[resi]) : '',
              evidence: evi >= 0 ? cleanCell(r.cells[evi]) : '',
              line: r.line,
              doc: d,
            });
          }
        }
      }
    }
  }
  return model;
}

function findTable(doc: Doc, anchor: string, requiredCols: string[]): DocTable | null {
  return doc.tables.find((t) => t.anchor === anchor)
    || doc.tables.find((t) => requiredCols.every((c) => colIndex(t.headers, c) >= 0))
    || null;
}

function missingTableCols(table: DocTable, requiredCols: string[]): string[] {
  return requiredCols.filter((c) => colIndex(table.headers, c) < 0);
}

function parseChecklistRows(table: DocTable): ChecklistBaseRow[] {
  const c = (r: { cells: string[] }, name: string): string => {
    const i = colIndex(table.headers, name);
    return i >= 0 ? cleanCell(r.cells[i]) : '';
  };
  return table.rows.filter((r) => isMeaningfulCells(r.cells)).map((r) => {
    const devTasksCell = c(r, '开发任务');
    const tcCell = c(r, '测试用例');
    return {
      line: r.line,
      modCell: c(r, '模块'),
      featCell: c(r, '特性'),
      frCell: c(r, '功能需求'),
      acCell: c(r, '验收标准'),
      devTasksCell,
      devStatus: c(r, '开发状态'),
      tcCell,
      testStatus: c(r, '测试状态'),
      evidence: c(r, '证据'),
      modTokens: looseKindTokens(c(r, '模块'), 'MOD'),
      featTokens: looseKindTokens(c(r, '特性'), 'FEAT'),
      frTokens: looseKindTokens(c(r, '功能需求'), 'FR'),
      acTokens: looseKindTokens(c(r, '验收标准'), 'AC'),
      devTokens: looseKindTokens(devTasksCell, 'TASK'),
      tcTokens: looseKindTokens(tcCell, 'TC'),
    };
  });
}

function parseIndexRows(table: DocTable): IndexBaseRow[] {
  const c = (r: { cells: string[] }, name: string): string => {
    const i = colIndex(table.headers, name);
    return i >= 0 ? cleanCell(r.cells[i]) : '';
  };
  return table.rows.filter((r) => isMeaningfulCells(r.cells)).map((r) => {
    const taskCell = c(r, '任务包');
    const coveredAcCell = c(r, '覆盖 AC');
    const frCell = c(r, '对应 FR');
    const featCell = c(r, '对应特性');
    const modCell = c(r, '对应模块');
    return {
      line: r.line,
      taskCell,
      taskTokens: looseKindTokens(taskCell, 'TASK'),
      coveredAcCell,
      coveredAcTokens: looseKindTokens(coveredAcCell, 'AC'),
      frCell,
      frTokens: looseKindTokens(frCell, 'FR'),
      featCell,
      featTokens: looseKindTokens(featCell, 'FEAT'),
      modCell,
      modTokens: looseKindTokens(modCell, 'MOD'),
      deliveryCell: c(r, '交付说明/提交'),
      evidenceCell: c(r, '证据'),
    };
  });
}

function parseOrderRows(table: DocTable): OrderBaseRow[] {
  const c = (r: { cells: string[] }, name: string): string => {
    const i = colIndex(table.headers, name);
    return i >= 0 ? cleanCell(r.cells[i]) : '';
  };
  return table.rows.filter((r) => isMeaningfulCells(r.cells)).map((r) => {
    const taskCell = c(r, '任务包');
    const depsCell = c(r, '依赖任务');
    const parallelCell = c(r, '可并行任务');
    return {
      line: r.line,
      orderCell: c(r, '执行顺序'),
      taskCell,
      taskTokens: looseKindTokens(taskCell, 'TASK'),
      depsCell,
      depsTokens: looseKindTokens(depsCell, 'TASK'),
      parallelCell,
      parallelTokens: looseKindTokens(parallelCell, 'TASK'),
      noteCell: c(r, '调度说明'),
    };
  });
}

function markdownLinkHref(raw: string): string | null {
  const m = String(raw || '').match(/\[[^\]]+\]\(([^)]+)\)/);
  return m ? m[1].trim() : null;
}

function validateTaskOrderTable(
  doc: Doc,
  model: TasklistModel,
  table: DocTable,
  expectedTaskCodes: string[],
  push: (line: number, msg: string) => void,
): void {
  const missCols = missingTableCols(table, ORDER_COLS);
  if (missCols.length > 0) {
    push(table.startLine, `task-order 表缺少必需列：${missCols.join('、')}`);
  }
  const rows = parseOrderRows(table);
  if (rows.length === 0) {
    if (expectedTaskCodes.length > 0) {
      push(table.startLine, 'task-order 表为空：须按活动任务包填写执行顺序、依赖任务、可并行任务与调度说明，供开发人员调度 Agent');
    }
    return;
  }
  const expectedSet = new Set(expectedTaskCodes);
  const entryByTask = new Map<string, { row: OrderBaseRow; order: number | null }>();
  const tasksByOrder = new Map<number, string[]>();
  let prevOrder = 0;
  for (const row of rows) {
    for (const bad of row.taskTokens.invalid) push(row.line, `task-order 任务包 列含非法 TASK 编号：${bad}`);
    if (row.taskTokens.valid.length !== 1) {
      push(row.line, `task-order 行 任务包 列必须恰好包含 1 个 TASK 编号，实际=${row.taskTokens.valid.join('、') || '(空)'}`);
    }
    const taskId = row.taskTokens.valid[0] || '';
    if (taskId && !model.taskCodes.has(taskId)) {
      push(row.line, `task-order 任务包 ${taskId} 不存在于活动 TASK 文档（禁止幽灵任务）`);
    }
    if (taskId && model.taskCodes.has(taskId) && !expectedSet.has(taskId)) {
      push(row.line, `task-order 任务包 ${taskId} 不属于本任务清单范围（未在本清单进度/清单表中覆盖其特性）`);
    }
    if (taskId && entryByTask.has(taskId)) {
      push(row.line, `task-order 任务包 ${taskId} 重复出现（前一行在第 ${entryByTask.get(taskId)!.row.line} 行）`);
    }
    const href = markdownLinkHref(row.taskCell);
    if (href && taskId && model.taskDocs.has(taskId)) {
      const expectedRel = normalizePathCell(model.taskDocs.get(taskId)!.relPath);
      const docDir = path.posix.dirname(normalizePathCell(doc.relPath));
      const hrefNorm = normalizePathCell(href);
      const resolved = path.posix.normalize(path.posix.join(docDir, hrefNorm)).replace(/^\.\//, '');
      if (resolved.toLowerCase() !== expectedRel.toLowerCase() && hrefNorm.toLowerCase() !== expectedRel.toLowerCase()) {
        push(row.line, `task-order 任务包 ${taskId} 的文档链接 ${href} 未指向该任务包 ${expectedRel}`);
      }
    }
    const orderNum = parseNonNegInt(row.orderCell);
    if (orderNum === null || orderNum <= 0) {
      push(row.line, `task-order 任务包 ${taskId || '(空)'} 的 执行顺序 必须为正整数，实际=${row.orderCell || '(空)'}`);
    } else {
      if (orderNum < prevOrder) {
        push(row.line, `task-order 表须按 执行顺序 升序排列：任务包 ${taskId || '(空)'} 的执行顺序 ${orderNum} 小于前序行 ${prevOrder}`);
      }
      prevOrder = orderNum;
      if (taskId) {
        if (!tasksByOrder.has(orderNum)) tasksByOrder.set(orderNum, []);
        tasksByOrder.get(orderNum)!.push(taskId);
      }
    }
    for (const bad of row.depsTokens.invalid) push(row.line, `task-order 依赖任务 列含非法 TASK 编号：${bad}`);
    const expectedDeps = new Set(model.taskBlockedBy.get(taskId) || []);
    const actualDeps = new Set(row.depsTokens.valid);
    if (expectedDeps.size === 0) {
      if (actualDeps.size > 0) {
        push(row.line, `task-order 任务包 ${taskId || '(空)'} 无 blocked_by 依赖，依赖任务 应写 无，实际=${Array.from(actualDeps).join('、')}`);
      } else if (cleanCell(row.depsCell) !== '无') {
        push(row.line, `task-order 任务包 ${taskId || '(空)'} 无依赖，依赖任务 须写 无（实际=${cleanCell(row.depsCell) || '(空)'}）`);
      }
    } else if (!setEq(actualDeps, expectedDeps)) {
      push(row.line, `task-order 任务包 ${taskId || '(空)'} 的 依赖任务 与 TASK frontmatter blocked_by 不一致：实际=${setList(actualDeps)}，应为=${setList(expectedDeps)}`);
    }
    for (const dep of actualDeps) {
      if (dep === taskId) push(row.line, `task-order 任务包 ${taskId} 的依赖任务不得指向自身`);
      else if (!model.taskCodes.has(dep)) push(row.line, `task-order 依赖任务 ${dep} 不存在于活动 TASK 文档`);
    }
    if (isTasklistPlaceholder(row.noteCell)) {
      push(row.line, `task-order 任务包 ${taskId || '(空)'} 的 调度说明 不得为空或占位`);
    }
    if (taskId && !entryByTask.has(taskId)) entryByTask.set(taskId, { row, order: orderNum });
  }
  const orderKeys = Array.from(tasksByOrder.keys()).sort((a, b) => a - b);
  for (let i = 0; i < orderKeys.length; i++) {
    if (orderKeys[i] !== i + 1) {
      push(table.startLine, `task-order 执行顺序 须从 1 开始连续编号：实际序列=${orderKeys.join('、')}`);
      break;
    }
  }
  for (const task of expectedTaskCodes) {
    if (!entryByTask.has(task)) push(table.startLine, `task-order 缺少活动 TASK 行：${task}`);
  }
  for (const [taskId, entry] of entryByTask.entries()) {
    if (entry.order === null) continue;
    const row = entry.row;
    for (const bad of row.parallelTokens.invalid) push(row.line, `task-order 可并行任务 列含非法 TASK 编号：${bad}`);
    const actual = new Set(row.parallelTokens.valid);
    const expected = new Set((tasksByOrder.get(entry.order) || []).filter((t) => t !== taskId));
    if (expected.size === 0) {
      if (actual.size > 0) {
        push(row.line, `task-order 任务包 ${taskId} 为单独执行顺序 ${entry.order}，可并行任务 应写 无，实际=${Array.from(actual).join('、')}`);
      } else if (cleanCell(row.parallelCell) !== '无') {
        push(row.line, `task-order 任务包 ${taskId} 为单独执行顺序 ${entry.order}，可并行任务 须写 无（实际=${cleanCell(row.parallelCell) || '(空)'}）`);
      }
    } else if (!setEq(actual, expected)) {
      push(row.line, `task-order 任务包 ${taskId} 的 可并行任务 与同执行顺序任务不一致：实际=${setList(actual)}，应为=${setList(expected)}`);
    }
    for (const dep of model.taskBlockedBy.get(taskId) || []) {
      if (dep === taskId) {
        if (!row.depsTokens.valid.includes(dep)) push(row.line, `task-order 任务包 ${taskId} 的 blocked_by 不得依赖自身`);
        continue;
      }
      const depEntry = entryByTask.get(dep);
      if (depEntry && depEntry.order !== null && depEntry.order >= entry.order) {
        push(row.line, `task-order 任务包 ${taskId} 的执行顺序 ${entry.order} 不晚于依赖任务 ${dep}（顺序 ${depEntry.order}）：依赖任务必须位于更小的执行顺序`);
      }
    }
  }
  // 同执行顺序（可并行）的不同 TASK 之间，write_scope/doc_scope 写域不得重叠
  const checkedPairs = new Set<string>();
  const scopeKinds = ['write_scope', 'doc_scope'] as const;
  const checkedCombos: Array<{ kindA: typeof scopeKinds[number]; kindB: typeof scopeKinds[number] }> = [
    { kindA: 'write_scope', kindB: 'write_scope' },
    { kindA: 'doc_scope', kindB: 'doc_scope' },
    { kindA: 'write_scope', kindB: 'doc_scope' },
    { kindA: 'doc_scope', kindB: 'write_scope' },
  ];
  for (const orderKey of orderKeys) {
    const sameOrderTasks = Array.from(new Set(
      (tasksByOrder.get(orderKey) || []).filter((id) => entryByTask.has(id) && model.taskDocs.has(id)),
    )).sort();
    for (let i = 0; i < sameOrderTasks.length; i++) {
      for (let j = i + 1; j < sameOrderTasks.length; j++) {
        const taskA = sameOrderTasks[i];
        const taskB = sameOrderTasks[j];
        if (taskA === taskB) continue;
        const pairKey = `${orderKey}\u0000${taskA}\u0000${taskB}`;
        if (checkedPairs.has(pairKey)) continue;
        checkedPairs.add(pairKey);
        const docA = model.taskDocs.get(taskA);
        const docB = model.taskDocs.get(taskB);
        if (!docA || !docB) continue;
        const line = entryByTask.get(taskA)?.row.line || table.startLine;
        const scopeCache: Record<string, string[]> = {};
        const globsOf = (code: string, doc: Doc, kind: typeof scopeKinds[number]): string[] => {
          const cacheKey = `${code}\u0000${kind}`;
          if (!(cacheKey in scopeCache)) {
            scopeCache[cacheKey] = normalizeScopeGlobs(doc.frontmatter?.[kind] ?? doc.fields?.[kind]);
          }
          return scopeCache[cacheKey];
        };
        for (const combo of checkedCombos) {
          const globsA = globsOf(taskA, docA, combo.kindA);
          const globsB = globsOf(taskB, docB, combo.kindB);
          if (globsA.length === 0 || globsB.length === 0) continue;
          let overlap: { ga: string; gb: string } | null = null;
          const docScopePair = combo.kindA === 'doc_scope' && combo.kindB === 'doc_scope';
          for (const ga of globsA) {
            for (const gb of globsB) {
              if (!scopeGlobsOverlap(ga, gb)) continue;
              // doc_scope 允许共享活文档（task-list.md/task-list-*.md/traceability*）重合；
              // 宽泛 glob（如 docs/tasks/**）不被视为活文档，仍保守按重叠处理
              if (docScopePair && isLiveDocScopeGlob(ga) && isLiveDocScopeGlob(gb)) continue;
              overlap = { ga, gb };
              break;
            }
            if (overlap) break;
          }
          if (!overlap) continue;
          const kindLabel = combo.kindA === combo.kindB ? combo.kindA : `${combo.kindA}/${combo.kindB}`;
          const liveDocHint = docScopePair
            ? '（task-list.md、task-list-*.md、traceability-matrix.md、traceability-*.md 与 docs/00-governance/traceability/** 活文档除外）'
            : '';
          push(line, `task-order 同执行顺序 ${orderKey} 的 TASK ${taskA} 与 TASK ${taskB} 的 ${kindLabel} 写域重叠（${taskA}: ${overlap.ga} ↔ ${taskB}: ${overlap.gb}）；并行任务写域必须互不重叠${liveDocHint}，请调整执行顺序/用 blocked_by 串行化或拆分互不重叠写域`);
        }
      }
    }
  }
}

function validateTasklistPlacement(doc: Doc, model: TasklistModel, expectedTaskCodes: string[], push: (line: number, msg: string) => void): void {
  const docDir = path.posix.dirname(normalizePathCell(doc.relPath));
  const mismatched: string[] = [];
  for (const task of expectedTaskCodes) {
    const td = model.taskDocs.get(task);
    if (!td) continue;
    const tdir = path.posix.dirname(normalizePathCell(td.relPath));
    if (tdir.toLowerCase() !== docDir.toLowerCase()) mismatched.push(`${task}(${tdir}/)`);
  }
  if (mismatched.length > 0) {
    push(1, `任务清单应与任务包同目录：当前清单位于 ${docDir}/，但以下任务包位于其他目录：${mismatched.slice(0, 8).join('、')}${mismatched.length > 8 ? ' 等' : ''}；请将 task-list.md 放到任务包同目录（多任务目录使用根 docs/tasks/task-list.md 总览 + 各目录明细分片）`);
  }
}

function parseProgressRows(table: DocTable): ProgressBaseRow[] {
  const c = (r: { cells: string[] }, name: string): string => {
    const i = colIndex(table.headers, name);
    return i >= 0 ? cleanCell(r.cells[i]) : '';
  };
  return table.rows.filter((r) => isMeaningfulCells(r.cells)).map((r) => {
    const featCell = c(r, '特性');
    return {
      line: r.line,
      moduleCell: c(r, '模块'),
      featCell,
      featTokens: looseKindTokens(featCell, 'FEAT'),
      frCountCell: c(r, 'FR 数'),
      acTotalCell: c(r, 'AC 总数'),
      devDoneCell: c(r, '开发完成 AC 数'),
      testPassedCell: c(r, '测试通过 AC 数'),
      statusCell: c(r, '特性状态'),
      updatedCell: c(r, '最近更新'),
    };
  });
}

function tcResultPassed(result: string): boolean {
  const s = cleanCell(result).toLowerCase();
  return s === '通过' || s === 'passed';
}

function parseNonNegInt(raw: string): number | null {
  const s = cleanCell(raw);
  if (!/^\d+$/.test(s)) return null;
  return Number(s);
}

function setEq(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

function setList(s: Set<string>): string {
  return Array.from(s).sort().join('、') || '（空）';
}

function normalizePathCell(v: unknown): string {
  return cleanCell(v).replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function normalizeScopeGlobs(raw: unknown): string[] {
  const items: string[] = [];
  if (Array.isArray(raw)) {
    for (const v of raw) items.push(String(v ?? '').trim());
  } else if (typeof raw === 'string') {
    for (const part of raw.split(/[,\n，;；]+/)) items.push(part.trim());
  }
  const out: string[] = [];
  for (const item of items) {
    const g = String(item).replace(/`/g, '').trim().replace(/^\.\//, '').replace(/\\/g, '/').replace(/\/{2,}/g, '/');
    if (!g || g === '—' || g === '-' || g === '无') continue;
    if (!out.includes(g)) out.push(g);
  }
  return out;
}

function scopeGlobToRegExp(glob: string): RegExp {
  const g = glob.toLowerCase();
  let out = '^';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*') {
      if (g[i + 1] === '*') {
        let j = i;
        while (j < g.length && g[j] === '*') j++;
        if (g[j] === '/') {
          out += '(?:.*/)?';
          i = j;
        } else {
          out += '.*';
          i = j - 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$+.()|{}[]'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out);
}

function hasScopeWildcard(glob: string): boolean {
  return /[*?]/.test(glob);
}

function scopeStaticDirPrefix(glob: string): string {
  const lower = glob.toLowerCase();
  const idx = lower.search(/[*?]/);
  const head = idx < 0 ? lower : lower.slice(0, idx);
  const slash = head.lastIndexOf('/');
  return slash >= 0 ? head.slice(0, slash + 1) : '';
}

function scopePrefixesOverlap(a: string, b: string): boolean {
  if (!a || !b) return true;
  return a.startsWith(b) || b.startsWith(a);
}

function isLiveDocScopeGlob(raw: string): boolean {
  const g = String(raw || '').trim().replace(/`/g, '').replace(/^\.\//, '').replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  if (!g) return false;
  // 共享协调活文档：任务清单与追溯矩阵（含分片目录）允许并行任务 doc_scope 重合
  if (g === 'docs/00-governance/traceability' || g.startsWith('docs/00-governance/traceability/')) return true;
  const base = g.slice(g.lastIndexOf('/') + 1);
  if (base === 'task-list.md' || base === 'traceability-matrix.md') return true;
  if (/^task-list-.*\.md$/.test(base)) return true;
  if (/^traceability-.*\.md$/.test(base)) return true;
  return false;
}

function scopeGlobsOverlap(aRaw: string, bRaw: string): boolean {
  const a = String(aRaw || '').trim().replace(/`/g, '').replace(/^\.\//, '').replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  const b = String(bRaw || '').trim().replace(/`/g, '').replace(/^\.\//, '').replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  if (!a || !b) return false;
  const wa = hasScopeWildcard(a);
  const wb = hasScopeWildcard(b);
  if (!wa && !wb) {
    if (a === b) return true;
    if (a.endsWith('/') && b.startsWith(a)) return true;
    if (b.endsWith('/') && a.startsWith(b)) return true;
    return false;
  }
  if (!wa) {
    if (a.endsWith('/')) return scopePrefixesOverlap(a, scopeStaticDirPrefix(b));
    try {
      return scopeGlobToRegExp(b).test(a);
    } catch {
      return false;
    }
  }
  if (!wb) {
    if (b.endsWith('/')) return scopePrefixesOverlap(scopeStaticDirPrefix(a), b);
    try {
      return scopeGlobToRegExp(a).test(b);
    } catch {
      return false;
    }
  }
  return scopePrefixesOverlap(scopeStaticDirPrefix(a), scopeStaticDirPrefix(b));
}

function modeOfTasklist(doc: Doc): string {
  const raw = doc.frontmatter?.['清单模式'] ?? doc.fields?.['清单模式'] ?? '';
  return cleanCell(raw);
}

function isRootTasklistDoc(doc: Doc): boolean {
  return doc.relPath.replace(/\\/g, '/').toLowerCase() === ROOT_TASKLIST_REL;
}

export function resolveTasklistScopes(ctx: RepoContext): { tasklists: Doc[]; root: Doc | null; overview: Doc | null; detailDocs: Doc[] } {
  const tasklists = ctx.docs
    .filter((d) => d && d.type === 'TASKLIST' && !d.unrecognized)
    .sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
  const root = tasklists.find(isRootTasklistDoc) || null;
  const overview = root && modeOfTasklist(root) === '总览' ? root : null;
  const detailDocs = overview ? tasklists.filter((d) => d !== overview) : tasklists;
  return { tasklists, root, overview, detailDocs };
}

interface OverviewIndexRow {
  line: number;
  scopeCell: string;
  pathCell: string;
  typeCell: string;
  featCountCell: string;
  acTotalCell: string;
  devDoneCell: string;
  testPassedCell: string;
  statusCell: string;
  updatedCell: string;
}

function parseOverviewIndexRows(table: DocTable): OverviewIndexRow[] {
  const c = (r: { cells: string[] }, name: string): string => {
    const i = colIndex(table.headers, name);
    return i >= 0 ? cleanCell(r.cells[i]) : '';
  };
  return table.rows.filter((r) => isMeaningfulCells(r.cells)).map((r) => ({
    line: r.line,
    scopeCell: c(r, '清单范围'),
    pathCell: normalizePathCell(c(r, '清单路径')),
    typeCell: c(r, '类型'),
    featCountCell: c(r, '特性数'),
    acTotalCell: c(r, 'AC 总数'),
    devDoneCell: c(r, '开发完成 AC 数'),
    testPassedCell: c(r, '测试通过 AC 数'),
    statusCell: c(r, '状态'),
    updatedCell: c(r, '最近更新'),
  }));
}

function computeShardStats(doc: Doc): { featCount: number; acTotal: number; devDone: number; testPassed: number } {
  const progressTable = findTable(doc, 'task-progress', PROGRESS_COLS);
  const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
  const featIds = new Set<string>();
  if (progressTable) {
    for (const row of parseProgressRows(progressTable)) {
      for (const f of row.featTokens.valid) featIds.add(f);
    }
  }
  const acIds = new Set<string>();
  let devDone = 0;
  let testPassed = 0;
  if (checklistTable) {
    for (const row of parseChecklistRows(checklistTable)) {
      for (const ac of row.acTokens.valid) acIds.add(ac);
      if (row.devStatus === '开发完成') devDone++;
      if (row.testStatus === '测试通过') testPassed++;
    }
  }
  return { featCount: featIds.size, acTotal: acIds.size, devDone, testPassed };
}

function shardScopeOf(doc: Doc, model: TasklistModel): TasklistScope {
  const progressTable = findTable(doc, 'task-progress', PROGRESS_COLS);
  const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
  const feats = new Set<string>();
  const tasks = new Set<string>();
  if (progressTable) {
    for (const row of parseProgressRows(progressTable)) {
      for (const f of row.featTokens.valid) feats.add(f);
    }
  }
  if (checklistTable) {
    for (const row of parseChecklistRows(checklistTable)) {
      for (const f of row.featTokens.valid) feats.add(f);
      for (const t of row.devTokens.valid) if (model.taskCodes.has(t)) tasks.add(t);
    }
  }
  for (const [taskCode, featCode] of model.taskFeat.entries()) {
    if (feats.has(featCode)) tasks.add(taskCode);
  }
  return { feats, tasks };
}

function shardCoverageOf(doc: Doc): { feats: Set<string>; acs: Set<string>; tasks: Set<string> } {
  const progressTable = findTable(doc, 'task-progress', PROGRESS_COLS);
  const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
  const indexTable = findTable(doc, 'task-index', INDEX_COLS);
  const feats = new Set<string>();
  const acs = new Set<string>();
  const tasks = new Set<string>();
  if (progressTable) {
    for (const row of parseProgressRows(progressTable)) {
      for (const f of row.featTokens.valid) feats.add(f);
    }
  }
  if (checklistTable) {
    for (const row of parseChecklistRows(checklistTable)) {
      for (const f of row.featTokens.valid) feats.add(f);
      for (const ac of row.acTokens.valid) acs.add(ac);
      for (const t of row.devTokens.valid) tasks.add(t);
    }
  }
  if (indexTable) {
    for (const row of parseIndexRows(indexTable)) {
      for (const t of row.taskTokens.valid) tasks.add(t);
    }
  }
  return { feats, acs, tasks };
}

interface ChecklistEntry {
  row: ChecklistBaseRow;
  acId: string;
  acInfo?: AcInfo;
  existingDevTasks: string[];
}

interface IndexEntry {
  row: IndexBaseRow;
  taskId: string;
  coveredAll: Set<string>;
  coveredExisting: Set<string>;
  frSet: Set<string>;
  featSet: Set<string>;
  modSet: Set<string>;
}

interface TasklistState {
  checklistEntries: ChecklistEntry[];
  checklistByAc: Map<string, ChecklistEntry[]>;
  taskCoverage: Map<string, Set<string>>;
  taskAcLine: Map<string, number>;
  indexEntries: IndexEntry[];
  indexByTask: Map<string, IndexEntry>;
  progressByFeat: Map<string, ProgressBaseRow[]>;
}

function pushUnique(arr: string[], v: string): void {
  if (!arr.includes(v)) arr.push(v);
}

function validateTasklistDoc(doc: Doc, model: TasklistModel, out: Finding[], scope?: TasklistScope): void {
  const push = (line: number, msg: string) => out.push(finding('TASKLIST-CONSISTENCY', doc, line, msg));
  const state: TasklistState = {
    checklistEntries: [],
    checklistByAc: new Map(),
    taskCoverage: new Map(),
    taskAcLine: new Map(),
    indexEntries: [],
    indexByTask: new Map(),
    progressByFeat: new Map(),
  };

  const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
  const progressTable = findTable(doc, 'task-progress', PROGRESS_COLS);
  const indexTable = findTable(doc, 'task-index', INDEX_COLS);
  const orderTable = findTable(doc, 'task-order', ORDER_COLS);
  const expectedTaskCodes = (scope
    ? Array.from(scope.tasks).filter((t) => model.taskCodes.has(t))
    : Array.from(model.taskCodes)).sort();

  if (!orderTable) {
    push(1, '缺少 task-order 表（第 2 节 任务执行顺序与并行调度）：须包含列 ' + ORDER_COLS.join('、'));
  }
  if (!checklistTable) {
    push(1, '缺少 task-checklist 表（第 4 节 需求开发与测试清单）：须包含列 ' + CHECKLIST_COLS.join('、'));
  }
  if (!progressTable) {
    push(1, '缺少 task-progress 表（第 3 节 进度总览）：须包含列 ' + PROGRESS_COLS.join('、'));
  }
  if (!indexTable) {
    push(1, '缺少 task-index 表（第 5 节 任务执行索引（自下而上））：须包含列 ' + INDEX_COLS.join('、'));
  }
  if (orderTable) validateTaskOrderTable(doc, model, orderTable, expectedTaskCodes, push);
  validateTasklistPlacement(doc, model, expectedTaskCodes, push);

  // ---------------- 4. task-checklist ----------------
  if (checklistTable) {
    const missCols = missingTableCols(checklistTable, CHECKLIST_COLS);
    if (missCols.length > 0) {
      push(checklistTable.startLine, `task-checklist 表缺少必需列：${missCols.join('、')}`);
    }
    const seenAcLines = new Map<string, number>();
    for (const row of parseChecklistRows(checklistTable)) {
      const single = (tokens: KindTokens, kind: string): string => {
        for (const bad of tokens.invalid) push(row.line, `task-checklist 行【${kind}】列含非法 ${kind} 编号：${bad}（须符合 id-patterns 契约）`);
        if (tokens.valid.length !== 1) {
          push(row.line, `task-checklist 行必须恰好包含 1 个 ${kind} 编号，实际=${tokens.valid.join('、') || '(空)'}`);
          return tokens.valid[0] || '';
        }
        return tokens.valid[0];
      };
      const modId = single(row.modTokens, 'MOD');
      const featId = single(row.featTokens, 'FEAT');
      const frId = single(row.frTokens, 'FR');
      const acId = single(row.acTokens, 'AC');

      if (modId && !model.modCodes.has(modId)) push(row.line, `task-checklist 模块编号 ${modId} 不存在于活动 MOD 文档`);
      const featInfo = featId ? model.feats.get(featId) : undefined;
      if (featId && !featInfo) push(row.line, `task-checklist 特性编号 ${featId} 不存在于活动 FEAT 文档`);
      const frInfo = frId ? model.frs.get(frId) : undefined;
      if (frId && !frInfo) push(row.line, `task-checklist 功能需求编号 ${frId} 不存在于活动 FEAT 的 FR 表`);
      const acInfo = acId ? model.acs.get(acId) : undefined;
      if (acId && !acInfo) push(row.line, `task-checklist 验收标准编号 ${acId} 不存在于活动 FEAT 的 AC 表`);

      if (featInfo && frInfo && frInfo.featCode !== featInfo.code) {
        push(row.line, `task-checklist FR ${frId} 不属于特性 ${featId}（实际属于 ${frInfo.featCode}）`);
      }
      if (featInfo && acInfo && acInfo.featCode !== featInfo.code) {
        push(row.line, `task-checklist AC ${acId} 不属于特性 ${featId}（实际属于 ${acInfo.featCode}）`);
      }
      if (acInfo && frId && !acInfo.frIds.has(frId)) {
        push(row.line, `task-checklist AC ${acId} 的“对应 FR”不包含 ${frId}（实际=${Array.from(acInfo.frIds).join('、') || '空'}）`);
      }
      if (featInfo && modId && featInfo.module !== modId) {
        push(row.line, `task-checklist 模块 ${modId} 与特性 ${featId} 的 所属模块 ${featInfo.module || '(空)'} 不一致`);
      }
      if (acId) {
        if (seenAcLines.has(acId)) {
          push(row.line, `task-checklist 验收标准 ${acId} 重复出现（前一行在第 ${seenAcLines.get(acId)} 行）；每条 AC 只能有一行`);
        } else {
          seenAcLines.set(acId, row.line);
        }
      }

      if (!DEV_STATUSES.includes(row.devStatus)) {
        push(row.line, `task-checklist 开发状态 非法：实际=${row.devStatus || '(空)'}，仅允许 ${DEV_STATUSES.join('/')}`);
      }
      if (!TEST_STATUSES.includes(row.testStatus)) {
        push(row.line, `task-checklist 测试状态 非法：实际=${row.testStatus || '(空)'}，仅允许 ${TEST_STATUSES.join('/')}`);
      }

      const listedTasks = Array.from(new Set(row.devTokens.valid));
      const existingDevTasks = listedTasks.filter((t) => model.taskCodes.has(t));
      for (const bad of row.devTokens.invalid) {
        push(row.line, `task-checklist 开发任务列含非法 TASK 编号：${bad}（须符合 TASK 编号契约）`);
      }
      for (const t of listedTasks) {
        if (!model.taskCodes.has(t)) push(row.line, `task-checklist 开发任务列引用的 TASK ${t} 不存在于活动 TASK 文档`);
      }

      const listedTcs = Array.from(new Set(row.tcTokens.valid));
      const knownTcs = listedTcs.filter((t) => model.tcMap.has(t));
      for (const bad of row.tcTokens.invalid) {
        push(row.line, `task-checklist 测试用例列含非法 TC 编号：${bad}（须符合 TC 编号契约）`);
      }
      for (const tc of listedTcs) {
        if (!model.tcMap.has(tc)) push(row.line, `task-checklist 测试用例列引用的 TC ${tc} 不存在于活动 TC 表的用例行`);
      }

      const invalidDevCell = row.devTokens.invalid.length > 0;
      const allExistAndDelivered = listedTasks.length > 0
        && !invalidDevCell
        && existingDevTasks.length === listedTasks.length
        && listedTasks.every((t) => model.deliveryTasks.has(t));
      const someDelivered = existingDevTasks.some((t) => model.deliveryTasks.has(t));

      if (DEV_STATUSES.includes(row.devStatus)) {
        if (allExistAndDelivered) {
          if (row.devStatus !== '开发完成') {
            push(row.line, `task-checklist AC ${acId || '(空)'} 列出的 TASK 均已存在活动 DELIVERY，开发状态必须为 开发完成（实际=${row.devStatus}）`);
          }
        } else if (someDelivered) {
          if (!['开发中', '阻塞'].includes(row.devStatus)) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 部分关联 TASK 已交付但未全部交付，开发状态必须为 开发中（允许 阻塞），实际=${row.devStatus}`);
          }
        } else {
          if (row.devStatus === '开发中') {
            push(row.line, `task-checklist AC ${acId || '(空)'} 尚无已交付 TASK，开发状态不得为 开发中（可为 未开始/阻塞/不适用）`);
          } else if (!['未开始', '阻塞', '不适用', '开发完成'].includes(row.devStatus)) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 开发状态非法：${row.devStatus}`);
          }
        }
      }
      if (row.devStatus === '开发完成') {
        if (listedTasks.length === 0) {
          push(row.line, `task-checklist AC ${acId || '(空)'} 开发状态=开发完成 要求至少列出 1 个 TASK`);
        }
        for (const t of listedTasks) {
          if (!model.taskCodes.has(t) || !model.deliveryTasks.has(t)) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 开发状态=开发完成 但 TASK ${t} 缺失/不存在或无活动 DELIVERY（frontmatter 任务包匹配）`);
          }
        }
        if (invalidDevCell) {
          push(row.line, `task-checklist AC ${acId || '(空)'} 开发状态=开发完成 但 开发任务 列含非法 TASK 编号：${row.devTokens.invalid.join('、')}`);
        }
        if (isTasklistPlaceholder(row.evidence)) {
          push(row.line, `task-checklist AC ${acId || '(空)'} 开发状态=开发完成 但 证据 为空或占位（须填真实交付说明/提交/测试证据）`);
        }
      }

      const tcInfoOf = (tc: string): TcInfo | undefined => model.tcMap.get(tc);
      const listedTcsAllPassed = listedTcs.length > 0
        && !row.tcTokens.invalid.length
        && listedTcs.length === knownTcs.length
        && listedTcs.every((tc) => {
          const info = tcInfoOf(tc);
          if (!info) return false;
          return tcResultPassed(info.result) && !isTasklistPlaceholder(info.evidence);
        });
      const allTcFactsPass = listedTcsAllPassed && !isTasklistPlaceholder(row.evidence) && model.hasTr;

      if (TEST_STATUSES.includes(row.testStatus)) {
        if (allTcFactsPass && row.testStatus !== '测试通过') {
          push(row.line, `task-checklist AC ${acId || '(空)'} 列出的 TC 均已通过且证据完整并存在活动 TR，测试状态必须为 测试通过（实际=${row.testStatus}）`);
        }
        if (row.testStatus === '测试通过') {
          if (listedTcs.length === 0) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试通过 要求至少列出 1 个 TC`);
          }
          for (const tc of listedTcs) {
            const info = tcInfoOf(tc);
            if (!info) continue;
            if (!tcResultPassed(info.result)) {
              push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试通过 但 TC ${tc} 结果为 ${info.result || '空'}（须为 通过/passed）`);
            }
            if (isTasklistPlaceholder(info.evidence)) {
              push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试通过 但 TC ${tc} 证据为空或占位`);
            }
          }
          if (row.tcTokens.invalid.length > 0) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试通过 但 测试用例 列含非法 TC 编号：${row.tcTokens.invalid.join('、')}`);
          }
          if (isTasklistPlaceholder(row.evidence)) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试通过 但清单行 证据 为空或占位`);
          }
          if (!model.hasTr) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试通过 但仓库缺少活动 TR 测试报告文档`);
          }
        }
        if (row.testStatus === '测试失败') {
          if (listedTcs.length === 0) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试失败 要求至少列出 1 个关联 TC`);
          } else if (knownTcs.length === 0) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试失败 但列出的 TC 均不存在，无法关联真实失败结果`);
          } else if (listedTcs.every((tc) => {
            const info = tcInfoOf(tc);
            if (!info) return false;
            return tcResultPassed(info.result);
          })) {
            push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=测试失败 但列出的 TC 结果均为通过（不得保留测试失败）`);
          }
        }
        if (row.testStatus === '不适用' && isTasklistPlaceholder(row.evidence)) {
          push(row.line, `task-checklist AC ${acId || '(空)'} 测试状态=不适用 但 证据/说明 为空或占位，须写明不适用原因与依据`);
        }
      }

      const entry: ChecklistEntry = { row, acId, acInfo, existingDevTasks };
      state.checklistEntries.push(entry);
      if (acInfo) {
        if (!state.checklistByAc.has(acId)) state.checklistByAc.set(acId, []);
        state.checklistByAc.get(acId)!.push(entry);
        for (const t of existingDevTasks) {
          if (!state.taskCoverage.has(t)) state.taskCoverage.set(t, new Set());
          state.taskCoverage.get(t)!.add(acId);
          const key = `${t}::${acId}`;
          if (!state.taskAcLine.has(key)) state.taskAcLine.set(key, row.line);
        }
      }
    }

    const missingAcs: string[] = [];
    const expectedFeatList = scope
      ? Array.from(scope.feats).map((f) => model.feats.get(f)).filter((x): x is FeatInfo => Boolean(x))
      : Array.from(model.feats.values());
    for (const feat of expectedFeatList) {
      for (const ac of feat.acIds) {
        if (!state.checklistByAc.has(ac)) missingAcs.push(ac);
      }
    }
    if (missingAcs.length > 0) {
      push(checklistTable.startLine, `task-checklist 遗漏活动验收标准（须每条有效 AC 一行）：${Array.from(new Set(missingAcs)).join('、')}`);
    }
  }

  // ---------------- 2. task-progress ----------------
  if (progressTable) {
    const missCols = missingTableCols(progressTable, PROGRESS_COLS);
    if (missCols.length > 0) {
      push(progressTable.startLine, `task-progress 表缺少必需列：${missCols.join('、')}`);
    }
    const seenFeat = new Map<string, number>();
    for (const row of parseProgressRows(progressTable)) {
      for (const bad of row.featTokens.invalid) push(row.line, `task-progress 特性列含非法 FEAT 编号：${bad}`);
      if (row.featTokens.valid.length !== 1) {
        push(row.line, `task-progress 行必须恰好包含 1 个 FEAT 编号，实际=${row.featTokens.valid.join('、') || '(空)'}`);
      }
      const featId = row.featTokens.valid[0] || '';
      const feat = featId ? model.feats.get(featId) : undefined;
      if (featId && !feat) push(row.line, `task-progress 特性 ${featId} 不存在于活动 FEAT 文档（禁止幽灵特性）`);
      if (featId && feat) {
        if (seenFeat.has(featId)) {
          push(row.line, `task-progress 特性 ${featId} 重复出现（前一行在第 ${seenFeat.get(featId)} 行）`);
        } else {
          seenFeat.set(featId, row.line);
          if (!state.progressByFeat.has(featId)) state.progressByFeat.set(featId, []);
          state.progressByFeat.get(featId)!.push(row);
        }
        const featEntries = state.checklistEntries.filter((e) => e.acInfo?.featCode === featId);
        const devDone = featEntries.filter((e) => e.row.devStatus === '开发完成').length;
        const testPassed = featEntries.filter((e) => e.row.testStatus === '测试通过').length;
        const checkCount = (cell: string, label: string, expected: number) => {
          const n = parseNonNegInt(cell);
          if (n === null) {
            push(row.line, `task-progress 特性 ${featId} 的 ${label} 必须为非负整数，实际=${cell || '(空)'}`);
          } else if (n !== expected) {
            push(row.line, `task-progress 特性 ${featId} 的 ${label} 不符：实际=${n}，应为 ${expected}`);
          }
        };
        checkCount(row.frCountCell, 'FR 数', feat.frIds.size);
        checkCount(row.acTotalCell, 'AC 总数', feat.acIds.size);
        checkCount(row.devDoneCell, '开发完成 AC 数', devDone);
        checkCount(row.testPassedCell, '测试通过 AC 数', testPassed);

        if (!FEAT_STATUSES.includes(row.statusCell)) {
          push(row.line, `task-progress 特性 ${featId} 的 特性状态 非法：实际=${row.statusCell || '(空)'}，仅允许 ${FEAT_STATUSES.join('/')}`);
        } else if (row.statusCell === '已完成') {
          const incomplete: string[] = [];
          for (const ac of feat.acIds) {
            const entries = state.checklistByAc.get(ac) || [];
            if (entries.length === 0) {
              incomplete.push(ac);
              continue;
            }
            if (!entries.every((e) => ['开发完成', '不适用'].includes(e.row.devStatus) && ['测试通过', '不适用'].includes(e.row.testStatus))) {
              incomplete.push(ac);
            }
          }
          if (incomplete.length > 0) {
            push(row.line, `task-progress 特性 ${featId} 状态=已完成 但存在未完成 AC（开发状态须为 开发完成/不适用 且测试状态须为 测试通过/不适用）：${incomplete.join('、')}`);
          }
        } else if (row.statusCell === '未开始') {
          const activeEntries = featEntries.filter((e) => e.row.devStatus === '开发中' || e.row.devStatus === '开发完成' || e.row.testStatus === '测试中');
          if (devDone !== 0 || testPassed !== 0 || activeEntries.length > 0) {
            push(row.line, `task-progress 特性 ${featId} 状态=未开始 但存在开发中/已完成/测试中行（devDone=${devDone}，testPassed=${testPassed}）`);
          }
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.updatedCell)) {
          push(row.line, `task-progress 特性 ${featId} 的 最近更新 必须为 YYYY-MM-DD 日期，实际=${row.updatedCell || '(空)'}`);
        }
      }
    }
    const expectedFeatKeys = scope
      ? Array.from(scope.feats).filter((f) => model.feats.has(f))
      : Array.from(model.feats.keys());
    const missingFeats = expectedFeatKeys.filter((f) => !state.progressByFeat.has(f));
    if (missingFeats.length > 0) {
      push(progressTable.startLine, `task-progress 缺少活动特性行：${missingFeats.join('、')}`);
    }
  }

  // ---------------- 5. task-index ----------------
  if (indexTable) {
    const missCols = missingTableCols(indexTable, INDEX_COLS);
    if (missCols.length > 0) {
      push(indexTable.startLine, `task-index 表缺少必需列：${missCols.join('、')}`);
    }
    for (const row of parseIndexRows(indexTable)) {
      for (const kind of ['task', 'coveredAc', 'fr', 'feat', 'mod'] as const) {
        const tokens = kind === 'task' ? row.taskTokens
          : kind === 'coveredAc' ? row.coveredAcTokens
            : kind === 'fr' ? row.frTokens
              : kind === 'feat' ? row.featTokens : row.modTokens;
        const label = kind === 'task' ? 'TASK' : kind === 'coveredAc' ? 'AC' : kind === 'fr' ? 'FR' : kind === 'feat' ? 'FEAT' : 'MOD';
        for (const bad of tokens.invalid) push(row.line, `task-index 行含非法 ${label} 编号：${bad}`);
      }
      if (row.taskTokens.valid.length !== 1) {
        push(row.line, `task-index 行 任务包 列必须恰好包含 1 个 TASK 编号，实际=${row.taskTokens.valid.join('、') || '(空)'}`);
      }
      const taskId = row.taskTokens.valid[0] || '';
      if (taskId && !model.taskCodes.has(taskId)) {
        push(row.line, `task-index 任务包 ${taskId} 不存在于活动 TASK 文档（禁止幽灵任务）`);
      }
      const coveredAll = new Set(row.coveredAcTokens.valid);
      for (const ac of coveredAll) {
        if (!model.acs.has(ac)) push(row.line, `task-index 任务包 ${taskId || '(空)'} 的 覆盖 AC ${ac} 不存在于活动 FEAT 的 AC 表`);
      }
      if (coveredAll.size === 0) {
        push(row.line, `task-index 任务包 ${taskId || '(空)'} 的 覆盖 AC 至少填写 1 个真实 AC 编号`);
      }
      const coveredExisting = new Set(Array.from(coveredAll).filter((ac) => model.acs.has(ac)));
      const expectedFr = new Set<string>();
      const expectedFeat = new Set<string>();
      const expectedMod = new Set<string>();
      for (const ac of coveredExisting) {
        const info = model.acs.get(ac)!;
        for (const fr of info.frIds) expectedFr.add(fr);
        expectedFeat.add(info.featCode);
        if (info.module) expectedMod.add(info.module);
      }
      const frSet = new Set(row.frTokens.valid);
      const featSet = new Set(row.featTokens.valid);
      const modSet = new Set(row.modTokens.valid);
      if (!setEq(frSet, expectedFr)) {
        push(row.line, `task-index 任务包 ${taskId || '(空)'} 的 对应 FR 集合与覆盖 AC 推导不一致：实际=${setList(frSet)}，应为=${setList(expectedFr)}`);
      }
      if (!setEq(featSet, expectedFeat)) {
        push(row.line, `task-index 任务包 ${taskId || '(空)'} 的 对应特性 集合与覆盖 AC 推导不一致：实际=${setList(featSet)}，应为=${setList(expectedFeat)}`);
      }
      if (!setEq(modSet, expectedMod)) {
        push(row.line, `task-index 任务包 ${taskId || '(空)'} 的 对应模块 集合与覆盖 AC 推导不一致：实际=${setList(modSet)}，应为=${setList(expectedMod)}`);
      }

      const entry: IndexEntry = { row, taskId, coveredAll, coveredExisting, frSet, featSet, modSet };
      state.indexEntries.push(entry);
      if (taskId && model.taskCodes.has(taskId)) {
        if (state.indexByTask.has(taskId)) {
          push(row.line, `task-index 任务包 ${taskId} 重复出现（前一行在第 ${state.indexByTask.get(taskId)!.row.line} 行）`);
        } else {
          state.indexByTask.set(taskId, entry);
        }
      }

      const anyCoveredDevDone = Array.from(coveredExisting).some((ac) =>
        (state.checklistByAc.get(ac) || []).some((e) => e.row.devStatus === '开发完成'));
      if (anyCoveredDevDone) {
        if (isTasklistPlaceholder(row.deliveryCell)) {
          push(row.line, `task-index 任务包 ${taskId || '(空)'} 覆盖的 AC 已标记开发完成，交付说明/提交 不得为空或占位`);
        }
        if (taskId && model.taskCodes.has(taskId) && !model.deliveryTasks.has(taskId)) {
          push(row.line, `task-index 任务包 ${taskId} 覆盖的 AC 已标记开发完成，但缺少 frontmatter 任务包匹配的活动 DELIVERY`);
        }
        if (isTasklistPlaceholder(row.evidenceCell)) {
          push(row.line, `task-index 任务包 ${taskId || '(空)'} 覆盖的 AC 已标记开发完成，证据 不得为空或占位`);
        }
      }
    }

    for (const task of expectedTaskCodes) {
      const idx = state.indexByTask.get(task);
      if (!idx) {
        push(indexTable.startLine, `task-index 缺少活动 TASK 行：${task}`);
        continue;
      }
      const chkSet = state.taskCoverage.get(task) || new Set<string>();
      if (chkSet.size === 0) {
        push(idx.row.line, `活动 TASK ${task} 未被任何 task-checklist 行的 开发任务 引用`);
      }
      const idxSet = idx.coveredExisting;
      for (const ac of idxSet) {
        if (!chkSet.has(ac)) {
          push(idx.row.line, `task-index 任务包 ${task} 的 覆盖 AC ${ac} 未在 task-checklist 对应行的 开发任务 列出该 TASK（双向不一致）`);
        }
      }
      for (const ac of chkSet) {
        if (!idxSet.has(ac)) {
          const line = state.taskAcLine.get(`${task}::${ac}`) || idx.row.line;
          push(line, `task-checklist AC ${ac} 的 开发任务 列出 ${task}，但 task-index 的 覆盖 AC 未包含该 AC（双向不一致）`);
        }
      }
    }
    // task-index 中不存在的 TASK 行（幽灵）已逐行报错；若存在多个 TASK 行也仅核对有效 TASK。
    for (const entry of state.indexEntries) {
      if (entry.taskId && model.taskCodes.has(entry.taskId)) continue;
      for (const ac of entry.coveredExisting) {
        if (!(state.checklistByAc.get(ac) || []).some((e) => e.existingDevTasks.includes(entry.taskId))) {
          push(entry.row.line, `task-index 覆盖 AC ${ac} 未在 task-checklist 对应行的 开发任务 引用（任务包=${entry.taskId || '(空)'}）`);
        }
      }
    }
  }
}

function validateOverviewDoc(doc: Doc, shards: Doc[], _model: TasklistModel, out: Finding[]): void {
  const push = (line: number, msg: string) => out.push(finding('TASKLIST-CONSISTENCY', doc, line, msg));
  const progressTable = findTable(doc, 'task-progress', PROGRESS_COLS);
  const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
  const taskIndexTable = findTable(doc, 'task-index', INDEX_COLS);
  const orderTable = findTable(doc, 'task-order', ORDER_COLS);
  if (!orderTable) push(1, '总览模式缺少 task-order 表（第 2 节 任务执行顺序与并行调度，可为空表）');
  if (!progressTable) push(1, '总览模式缺少 task-progress 表（第 3 节 进度总览，可为空表）');
  if (!checklistTable) push(1, '总览模式缺少 task-checklist 表（第 4 节 需求开发与测试清单，可为空表）');
  if (!taskIndexTable) push(1, '总览模式缺少 task-index 表（第 5 节 任务执行索引，可为空表）');
  if (orderTable && parseOrderRows(orderTable).length > 0) {
    push(orderTable.startLine, '总览模式根清单 task-order 必须为空表（任务执行顺序由明细分片承载，不得错把总览当明细）');
  }
  if (progressTable && parseProgressRows(progressTable).length > 0) {
    push(progressTable.startLine, '总览模式根清单 task-progress 必须为空表（进度明细由明细分片承载，不得错把总览当明细）');
  }
  if (checklistTable && parseChecklistRows(checklistTable).length > 0) {
    push(checklistTable.startLine, '总览模式根清单 task-checklist 必须为空表（AC 明细由明细分片承载，不得错把总览当明细）');
  }
  if (taskIndexTable && parseIndexRows(taskIndexTable).length > 0) {
    push(taskIndexTable.startLine, '总览模式根清单 task-index 必须为空表（任务索引由明细分片承载，不得错把总览当明细）');
  }

  const indexTable = doc.tables.find((t) => t.anchor === 'task-list-index') || null;
  if (!indexTable) {
    push(1, `总览模式缺少明细分片索引表（须在 §3 进度总览增加 <!-- table:task-list-index -->，列：${OVERVIEW_INDEX_COLS.join('、')}）`);
    return;
  }
  const missCols = missingTableCols(indexTable, OVERVIEW_INDEX_COLS);
  if (missCols.length > 0) {
    push(indexTable.startLine, `task-list-index 表缺少必需列：${missCols.join('、')}`);
    return;
  }
  if (shards.length === 0) {
    push(indexTable.startLine, '总览模式根清单没有任何明细分片：须在 docs/tasks 下域/服务目录创建 task-list.md 或 task-list-<scope>.md 并列入 task-list-index');
  }
  const shardByPath = new Map<string, Doc>();
  for (const s of shards) shardByPath.set(s.relPath.replace(/\\/g, '/').toLowerCase(), s);
  const seenPaths = new Map<string, number>();
  for (const row of parseOverviewIndexRows(indexTable)) {
    if (isTasklistPlaceholder(row.scopeCell)) push(row.line, 'task-list-index 清单范围 不得为空或占位');
    if (isTasklistPlaceholder(row.typeCell)) push(row.line, `task-list-index 类型 不得为空或占位（路径=${row.pathCell || '(空)'}）`);
    if (!row.pathCell) {
      push(row.line, 'task-list-index 清单路径 不得为空');
      continue;
    }
    const key = row.pathCell.toLowerCase();
    const shard = shardByPath.get(key);
    if (!shard) {
      push(row.line, `task-list-index 清单路径不存在或不是活动明细分片：${row.pathCell}`);
      continue;
    }
    if (seenPaths.has(key)) {
      push(row.line, `task-list-index 清单路径 ${row.pathCell} 重复出现（前一行在第 ${seenPaths.get(key)} 行）`);
      continue;
    }
    seenPaths.set(key, row.line);
    const stats = computeShardStats(shard);
    const checkCount = (cell: string, label: string, expected: number) => {
      const n = parseNonNegInt(cell);
      if (n === null) push(row.line, `task-list-index 分片 ${row.pathCell} 的 ${label} 必须为非负整数，实际=${cell || '(空)'}`);
      else if (n !== expected) push(row.line, `task-list-index 分片 ${row.pathCell} 的 ${label} 不符：实际=${n}，应为 ${expected}`);
    };
    checkCount(row.featCountCell, '特性数', stats.featCount);
    checkCount(row.acTotalCell, 'AC 总数', stats.acTotal);
    checkCount(row.devDoneCell, '开发完成 AC 数', stats.devDone);
    checkCount(row.testPassedCell, '测试通过 AC 数', stats.testPassed);
    if (!OVERVIEW_STATUSES.includes(row.statusCell)) {
      push(row.line, `task-list-index 分片 ${row.pathCell} 的状态 非法：实际=${row.statusCell || '(空)'}，仅允许 ${OVERVIEW_STATUSES.join('/')}`);
    } else {
      const allDone = stats.devDone === stats.acTotal;
      const allTested = stats.testPassed === stats.acTotal;
      const noneStarted = stats.devDone === 0 && stats.testPassed === 0;
      if (row.statusCell === '未开始' && !noneStarted) {
        push(row.line, `task-list-index 分片 ${row.pathCell} 状态=未开始 但存在开发完成/测试通过计数（devDone=${stats.devDone}，testPassed=${stats.testPassed}）`);
      } else if (row.statusCell === '已完成' && !(allDone && allTested)) {
        push(row.line, `task-list-index 分片 ${row.pathCell} 状态=已完成 但计数未全部完成（acTotal=${stats.acTotal}，devDone=${stats.devDone}，testPassed=${stats.testPassed}）`);
      } else if (row.statusCell === '进行中' && (noneStarted || (allDone && allTested))) {
        push(row.line, `task-list-index 分片 ${row.pathCell} 状态=进行中 与计数不符（devDone=${stats.devDone}，testPassed=${stats.testPassed}，acTotal=${stats.acTotal}）`);
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.updatedCell)) {
      push(row.line, `task-list-index 分片 ${row.pathCell} 的 最近更新 必须为 YYYY-MM-DD 日期，实际=${row.updatedCell || '(空)'}`);
    }
  }
  for (const shard of shards) {
    const key = shard.relPath.replace(/\\/g, '/').toLowerCase();
    if (!seenPaths.has(key)) {
      push(indexTable.startLine, `task-list-index 遗漏明细分片：${shard.relPath}`);
    }
  }
}

function validateShardCoverage(overview: Doc, shards: Doc[], model: TasklistModel, out: Finding[]): void {
  const pushRoot = (msg: string) => out.push(finding('TASKLIST-CONSISTENCY', overview, 1, msg));
  const seenFeat = new Map<string, Doc>();
  const seenAc = new Map<string, Doc>();
  const seenTask = new Map<string, Doc>();
  const allFeats = new Set<string>();
  const allAcs = new Set<string>();
  const allTasks = new Set<string>();
  for (const shard of shards) {
    const cov = shardCoverageOf(shard);
    for (const f of cov.feats) {
      allFeats.add(f);
      const prev = seenFeat.get(f);
      if (prev && prev !== shard) {
        out.push(finding('TASKLIST-CONSISTENCY', shard, 1, `跨分片重复 FEAT ${f}（已在 ${prev.relPath} 出现）；同一 FEAT 的全部 AC 只能归属一个明细分片`));
      } else if (!prev) {
        seenFeat.set(f, shard);
      }
    }
    for (const ac of cov.acs) {
      allAcs.add(ac);
      const prev = seenAc.get(ac);
      if (prev && prev !== shard) {
        out.push(finding('TASKLIST-CONSISTENCY', shard, 1, `跨分片重复 AC ${ac}（已在 ${prev.relPath} 出现）；同一 FEAT 的全部 AC 必须在同一分片`));
      } else if (!prev) {
        seenAc.set(ac, shard);
      }
    }
    for (const t of cov.tasks) {
      allTasks.add(t);
      const prev = seenTask.get(t);
      if (prev && prev !== shard) {
        out.push(finding('TASKLIST-CONSISTENCY', shard, 1, `跨分片重复 TASK ${t}（已在 ${prev.relPath} 出现）；每个活动 TASK 只能归属一个明细分片`));
      } else if (!prev) {
        seenTask.set(t, shard);
      }
    }
  }
  const missingFeats = Array.from(model.feats.keys()).filter((f) => !allFeats.has(f)).sort();
  if (missingFeats.length > 0) {
    pushRoot(`明细分片遗漏活动特性（所有活动 FEAT 必须恰好被一个分片覆盖）：${missingFeats.join('、')}`);
  }
  const missingAcs: string[] = [];
  for (const feat of model.feats.values()) {
    for (const ac of feat.acIds) if (!allAcs.has(ac)) missingAcs.push(ac);
  }
  if (missingAcs.length > 0) {
    pushRoot(`明细分片遗漏活动验收标准（所有活动 AC 必须恰好被一个分片覆盖）：${Array.from(new Set(missingAcs)).sort().join('、')}`);
  }
  const missingTasks = Array.from(model.taskCodes).filter((t) => !allTasks.has(t)).sort();
  if (missingTasks.length > 0) {
    pushRoot(`明细分片遗漏活动 TASK（所有活动 TASK 必须恰好被一个分片 task-index/task-checklist 引用）：${missingTasks.join('、')}`);
  }
}

export function runTasklistRules(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const targetTasklists = docsToCheck.filter((d) => d && d.type === 'TASKLIST' && !d.unrecognized);
  if (targetTasklists.length === 0) return [];
  const model = buildModel(ctx);
  const out: Finding[] = [];
  const { tasklists, root, overview } = resolveTasklistScopes(ctx);
  for (const doc of tasklists) {
    const mode = modeOfTasklist(doc);
    if (mode && !TASKLIST_MODES.includes(mode)) {
      out.push(finding('TASKLIST-CONSISTENCY', doc, doc.lineOfKey('清单模式'), `清单模式 非法：实际=${mode}，仅允许 ${TASKLIST_MODES.join('/')}（缺省视为 明细）`));
    }
    if (mode === '总览' && !isRootTasklistDoc(doc)) {
      out.push(finding('TASKLIST-CONSISTENCY', doc, doc.lineOfKey('清单模式'), '仅根 docs/tasks/task-list.md 允许 清单模式: 总览，明细分片须为 清单模式: 明细 或缺省'));
    }
  }
  if (overview) {
    const shards = tasklists.filter((d) => d !== overview);
    validateOverviewDoc(overview, shards, model, out);
    for (const shard of shards) {
      validateTasklistDoc(shard, model, out, shardScopeOf(shard, model));
    }
    validateShardCoverage(overview, shards, model, out);
    return out;
  }
  if (tasklists.length > 1) {
    const anchor = root || tasklists[0];
    out.push(finding('TASKLIST-CONSISTENCY', anchor, 1,
      `存在多个 TASKLIST 文档但根清单未设置 清单模式: 总览；大项目须以根 ${ROOT_TASKLIST_REL} 为总览并列明细分片（或仅保留单根清单）`));
    validateTasklistDoc(anchor, model, out);
    return out;
  }
  validateTasklistDoc(tasklists[0], model, out);
  return out;
}

export function checkStageG5Tasklist(ctx: RepoContext, taskCode: string): string[] {
  const model = buildModel(ctx);
  const { detailDocs } = resolveTasklistScopes(ctx);
  if (detailDocs.length === 0) return [];
  const errors: string[] = [];
  let anyIndexTable = false;
  let anyChecklistTable = false;
  let checklistReferenced = false;
  const indexMatches: Array<{ row: IndexBaseRow; doc: Doc }> = [];
  for (const doc of detailDocs) {
    const indexTable = findTable(doc, 'task-index', INDEX_COLS);
    if (indexTable) {
      anyIndexTable = true;
      for (const row of parseIndexRows(indexTable)) {
        if (row.taskTokens.valid.includes(taskCode)) indexMatches.push({ row, doc });
      }
    }
    const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
    if (checklistTable) {
      anyChecklistTable = true;
      for (const row of parseChecklistRows(checklistTable)) {
        if (row.devTokens.valid.includes(taskCode)) checklistReferenced = true;
      }
    }
  }
  if (!anyIndexTable) {
    errors.push(`G5 校验 TASK ${taskCode}：任务清单缺少 task-index 表`);
  } else if (indexMatches.length === 0) {
    errors.push(`G5 要求 TASK ${taskCode} 出现在任务清单 task-index 表中`);
  } else {
    if (indexMatches.length > 1) {
      errors.push(`G5 要求 TASK ${taskCode} 在任务清单 task-index 中只出现一次（实际 ${indexMatches.length} 次：${indexMatches.map((m) => m.doc.relPath).join('、')}）`);
    }
    const row = indexMatches[0].row;
    if (row.coveredAcTokens.valid.length === 0) {
      errors.push(`G5 要求 TASK ${taskCode} 的 task-index 覆盖 AC 非空`);
    }
    const coveredExisting = new Set(row.coveredAcTokens.valid.filter((ac) => model.acs.has(ac)));
    const expectedFr = new Set<string>();
    const expectedFeat = new Set<string>();
    const expectedMod = new Set<string>();
    for (const ac of coveredExisting) {
      const info = model.acs.get(ac)!;
      for (const fr of info.frIds) expectedFr.add(fr);
      expectedFeat.add(info.featCode);
      if (info.module) expectedMod.add(info.module);
    }
    const actualFr = new Set(row.frTokens.valid);
    const actualFeat = new Set(row.featTokens.valid);
    const actualMod = new Set(row.modTokens.valid);
    if (!setEq(actualFr, expectedFr)) {
      errors.push(`G5 要求 TASK ${taskCode} 的 task-index 对应 FR 映射正确（实际=${setList(actualFr)}，应为=${setList(expectedFr)}）`);
    }
    if (!setEq(actualFeat, expectedFeat)) {
      errors.push(`G5 要求 TASK ${taskCode} 的 task-index 对应特性映射正确（实际=${setList(actualFeat)}，应为=${setList(expectedFeat)}）`);
    }
    if (!setEq(actualMod, expectedMod)) {
      errors.push(`G5 要求 TASK ${taskCode} 的 task-index 对应模块映射正确（实际=${setList(actualMod)}，应为=${setList(expectedMod)}）`);
    }
    if (isTasklistPlaceholder(row.deliveryCell)) {
      errors.push(`G5 要求 TASK ${taskCode} 的 task-index 交付说明/提交 非占位`);
    }
  }
  if (!anyChecklistTable) {
    errors.push(`G5 校验 TASK ${taskCode}：任务清单缺少 task-checklist 表`);
  } else if (!checklistReferenced) {
    errors.push(`G5 要求 TASK ${taskCode} 被至少一条 task-checklist 行的 开发任务 引用`);
  }
  if (!model.taskCodes.has(taskCode)) {
    errors.push(`G5 指定的 ${taskCode} 不是活动 TASK 任务包`);
  }
  if (!model.deliveryTasks.has(taskCode)) {
    errors.push(`G5 要求 TASK ${taskCode} 存在 frontmatter 任务包匹配的活动 DELIVERY`);
  }
  return errors;
}

export function checkStageG6Tasklist(ctx: RepoContext): string[] {
  const model = buildModel(ctx);
  const { detailDocs } = resolveTasklistScopes(ctx);
  if (detailDocs.length === 0) return [];
  let anyChecklistTable = false;
  const byAc = new Map<string, ChecklistBaseRow[]>();
  for (const doc of detailDocs) {
    const checklistTable = findTable(doc, 'task-checklist', CHECKLIST_COLS);
    if (!checklistTable) continue;
    anyChecklistTable = true;
    for (const row of parseChecklistRows(checklistTable)) {
      for (const ac of row.acTokens.valid) {
        if (!byAc.has(ac)) byAc.set(ac, []);
        byAc.get(ac)!.push(row);
      }
    }
  }
  if (!anyChecklistTable) {
    return ['G6 校验全部有效 AC：任务清单缺少 task-checklist 表'];
  }
  const errors: string[] = [];
  const expectedAcs = new Set<string>();
  for (const feat of model.feats.values()) {
    for (const ac of feat.acIds) expectedAcs.add(ac);
  }
  for (const ac of Array.from(expectedAcs).sort()) {
    const rows = byAc.get(ac) || [];
    if (rows.length === 0) {
      errors.push(`G6 要求全部有效 AC 完成开发与测试：${ac} 在 task-checklist 中缺失`);
      continue;
    }
    const bad = rows.find((r) => !['开发完成', '不适用'].includes(r.devStatus) || !['测试通过', '不适用'].includes(r.testStatus));
    if (bad) {
      errors.push(`G6 要求全部有效 AC 开发状态为 开发完成/不适用 且测试状态为 测试通过/不适用：${ac} 当前开发状态=${bad.devStatus || '空'}，测试状态=${bad.testStatus || '空'}`);
    }
  }
  return errors;
}
