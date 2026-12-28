import { colIndex, matchesIdKind } from '../contracts';
import { Doc, RepoContext, extractStructuredDefs, isArchivedRelPath } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { runCrImpactRules } from './cr-impact';
import { runBaselineImmutableRule } from './baseline';
// CR-IMPACT-SYNC、BASELINE-IMMUTABLE 与 TRACE-DIRECTION 由 runLineageRules 统一调用（lint/trace/stage 全量生效）。
import { runTraceDirectionRules } from './direction';

const CHANGE_TYPES = ['沿用', '新增', '修改', '废止'];
const ID_LIKE_RE = /(?<![A-Za-z0-9_-])((?:AC|FR|BR|GBR|IF|API)-[A-Za-z0-9-]+)(?![A-Za-z0-9_-])/g;

function cellText(v: unknown): string {
  return String(v ?? '').replace(/`/g, '').trim();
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

function normPath(v: unknown): string {
  return cellText(v).replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function fieldString(v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '')).join(' ');
  if (v === null || v === undefined) return '';
  return String(v);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionedIds(cell: string, ids: Iterable<string>): Set<string> {
  const s = cellText(cell);
  const out = new Set<string>();
  if (!s) return out;
  for (const id of ids) {
    if (!id) continue;
    const re = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(id)}(?![A-Za-z0-9_-])`, 'i');
    if (re.test(s)) out.add(id);
  }
  return out;
}

function extractLooseIdTokens(cell: string): string[] {
  const s = cellText(cell);
  const out = new Set<string>();
  for (const m of s.matchAll(ID_LIKE_RE)) {
    out.add(m[1].replace(/[-,.;；、，)\]]+$/, ''));
  }
  return Array.from(out);
}

function extractCrTokens(raw: string): { valid: string[]; invalid: string[] } {
  const s = String(raw || '').replace(/`/g, '');
  const tokens = Array.from(new Set((s.match(/CR-[A-Za-z0-9-]+/g) || []).map((x) => x.replace(/[.,;；、，)\]]+$/, ''))));
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const t of tokens) {
    if (matchesIdKind(t, 'CR')) valid.push(t);
    else invalid.push(t);
  }
  return { valid, invalid };
}

function crExists(ctx: RepoContext, crId: string): boolean {
  return (ctx.docsByCode.get(crId) || []).some((x) => x.type === 'CR' && !x.unrecognized);
}

function findChangeMapTable(doc: Doc) {
  return doc.tables.find((t) => t.anchor === 'change-map')
    || doc.tables.find((t) => ['编号/对象', '原归属版本', '变更类型', '说明'].every((c) => colIndex(t.headers, c) >= 0))
    || null;
}

function isMeaningfulRow(cells: string[]): boolean {
  return cells.some((c) => {
    const s = cellText(c);
    return Boolean(s) && !/^[-—–/]+$/.test(s);
  });
}

function validateChangeSourceField(d: Doc, ctx: RepoContext, out: Finding[]): void {
  if (d.type === 'CR') return;
  if (!Object.prototype.hasOwnProperty.call(d.frontmatter, '变更来源')) return;
  const line = d.lineOfKey('变更来源');
  const raw = fieldString(d.frontmatter['变更来源']).trim();
  if (!raw || isPlaceholderish(raw)) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, 'frontmatter 变更来源 为空或占位：必须至少包含 1 个合法且存在的活动 CR 文档编号（如 CR-20261223-001）'));
    return;
  }
  const { valid, invalid } = extractCrTokens(raw);
  if (invalid.length > 0) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `frontmatter 变更来源 含非法 CR 编号格式：${invalid.join(', ')}（应为 CR-YYYYMMDD-NNN）`));
  }
  if (valid.length === 0) {
    if (invalid.length === 0) {
      out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `frontmatter 变更来源 未包含合法 CR 编号（实际=${raw}）；须填写至少 1 个存在活动 CR 文档编号`));
    }
    return;
  }
  for (const id of valid) {
    if (!crExists(ctx, id)) {
      out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `frontmatter 变更来源 引用的 ${id} 在活动 CR 文档中不存在（须先在 docs/00-governance/changes/ 建立对应 CR）`));
    }
  }
}

function validateChangeMap(
  d: Doc,
  ctx: RepoContext,
  archivedDoc: Doc,
  out: Finding[],
): void {
  const table = findChangeMapTable(d);
  const fallbackLine = d.lineOfKey('替代文档');
  if (!table) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, fallbackLine, '替代版本缺少版本归属标注表 change-map：须在变更记录章节放置 <!-- table:change-map -->，列为 编号/对象、原归属版本、变更类型、原编号/对象、说明，并逐项标注新旧结构化定义（沿用/新增/修改/废止）'));
    return;
  }
  const requiredCols = ['编号/对象', '原归属版本', '变更类型', '说明'];
  const missingCols = requiredCols.filter((c) => colIndex(table.headers, c) < 0);
  if (missingCols.length > 0) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, table.startLine, `change-map 表缺少必需列：${missingCols.join('、')}（需含 编号/对象、原归属版本、变更类型、原编号/对象、说明）`));
    return;
  }
  const oi = colIndex(table.headers, '编号/对象');
  const vi = colIndex(table.headers, '原归属版本');
  const ti = colIndex(table.headers, '变更类型');
  const ri = colIndex(table.headers, '原编号/对象');
  const ni = colIndex(table.headers, '说明');

  const newDefs = extractStructuredDefs(d);
  const oldDefs = extractStructuredDefs(archivedDoc);
  const newIds = new Set(newDefs.map((x) => x.id));
  const oldIds = new Set(oldDefs.map((x) => x.id));
  const allIds = new Set([...newIds, ...oldIds]);
  const structuredMode = newDefs.length > 0 || oldDefs.length > 0;

  const meaningfulRows = table.rows.filter((r) => isMeaningfulRow(r.cells));
  if (!structuredMode && meaningfulRows.length === 0) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, table.startLine, 'change-map 变更标注表为空：无结构化定义项的文档类型（如 UIUX/ADR/TASK）也必须至少填写 1 行，对象可为章节/页面/模块等可读标识并写明原归属版本、变更类型与说明'));
    return;
  }

  interface RowInfo {
    line: number;
    type: string;
    rowOk: boolean;
    objMentionedNew: Set<string>;
    objMentionedOld: Set<string>;
    oldRefMentionedOld: Set<string>;
  }
  const rowInfos: RowInfo[] = [];

  for (const r of meaningfulRows) {
    const objRaw = oi >= 0 ? cellText(r.cells[oi]) : '';
    const verRaw = vi >= 0 ? cellText(r.cells[vi]) : '';
    const typeRaw = ti >= 0 ? cellText(r.cells[ti]) : '';
    const oldRaw = ri >= 0 ? cellText(r.cells[ri]) : '';
    const noteRaw = ni >= 0 ? cellText(r.cells[ni]) : '';
    let ok = true;
    const rowErr = (msg: string) => {
      ok = false;
      out.push(finding('LINEAGE-ARCHIVE-TRACE', d, r.line, msg));
    };

    if (isPlaceholderish(objRaw)) rowErr('change-map 行缺少 编号/对象（不得为空、横线或占位）');
    if (!CHANGE_TYPES.includes(typeRaw)) rowErr(`change-map 行 变更类型 非法：实际=${typeRaw || '(空)'}，仅允许 沿用/新增/修改/废止`);
    if (isPlaceholderish(verRaw)) rowErr(`change-map 行 原归属版本 不得为占位：须写明旧版本/旧文档归属，实际=${verRaw || '(空)'}`);
    if (isPlaceholderish(noteRaw)) rowErr('change-map 行 说明 不得为空或占位，须说明沿用/新增/修改/废止的具体内容');
    if (typeRaw === '修改' && isPlaceholderish(oldRaw)) rowErr('change-map 修改 行必须在 原编号/对象 写明旧文档中的编号/对象');

    const objMentionedNew = mentionedIds(objRaw, newIds);
    const objMentionedOld = mentionedIds(objRaw, oldIds);
    const oldRefMentionedOld = mentionedIds(oldRaw, oldIds);
    const objLoose = extractLooseIdTokens(objRaw);
    const oldLoose = extractLooseIdTokens(oldRaw);
    const knownTokens = (tokens: string[]) => tokens.filter((t) => !Array.from(allIds).some((id) => id.toLowerCase() === t.toLowerCase()));

    if (structuredMode) {
      const unknownObj = knownTokens(objLoose);
      const unknownOld = knownTokens(oldLoose);
      if (unknownObj.length > 0) rowErr(`change-map 编号/对象 引用了未在文档中定义的结构化编号：${unknownObj.join(', ')}`);
      if (unknownOld.length > 0) rowErr(`change-map 原编号/对象 引用了未在旧归档文档中定义的结构化编号：${unknownOld.join(', ')}`);

      if (typeRaw === '沿用') {
        if (objMentionedNew.size === 0) rowErr('change-map 沿用 行须指向新文档已定义的结构化编号');
        for (const id of objMentionedNew) {
          if (!oldIds.has(id)) rowErr(`change-map 沿用 行 ${id} 在旧归档文档中不存在（沿用 要求旧文档也存在同编号，新增项应标 新增）`);
        }
        for (const id of objMentionedOld) {
          if (!newIds.has(id)) rowErr(`change-map 沿用 行 ${id} 未在新文档中定义（旧项被移除须标 废止/修改）`);
        }
      } else if (typeRaw === '新增') {
        for (const id of [...objMentionedOld, ...oldRefMentionedOld]) {
          rowErr(`旧编号 ${id} 不能标 新增（旧归档文档已存在，应标 沿用/修改/废止）`);
        }
        if (objMentionedNew.size === 0) rowErr('change-map 新增 行须指向新文档已定义的结构化编号');
      } else if (typeRaw === '修改') {
        if (oldRefMentionedOld.size === 0) rowErr('change-map 修改 行须在 原编号/对象 写明旧归档文档已存在的编号');
        if (objMentionedNew.size === 0) rowErr('change-map 修改 行须在 编号/对象 指向新文档已定义的结构化编号');
      } else if (typeRaw === '废止') {
        const oldCandidates = new Set([...oldRefMentionedOld, ...objMentionedOld]);
        if (oldCandidates.size === 0) rowErr('change-map 废止 行须在 编号/对象 或 原编号/对象 指向旧归档文档已存在的编号');
        for (const id of oldCandidates) {
          if (newIds.has(id)) rowErr(`废止编号 ${id} 仍在新文档定义（废止项不得再定义，请删除新文档定义或改为 沿用/修改）`);
        }
      }
    }
    rowInfos.push({ line: r.line, type: typeRaw, rowOk: ok, objMentionedNew, objMentionedOld, oldRefMentionedOld });
  }

  if (!structuredMode) return;

  for (const def of newDefs) {
    const covered = rowInfos.some((r) => r.rowOk && (
      (r.type === '沿用' && r.objMentionedNew.has(def.id) && oldIds.has(def.id))
      || (r.type === '新增' && r.objMentionedNew.has(def.id) && !oldIds.has(def.id))
      || (r.type === '修改' && r.objMentionedNew.has(def.id))
    ));
    if (!covered) {
      out.push(finding('LINEAGE-ARCHIVE-TRACE', d, table.startLine, `新文档结构化定义 ${def.kind} ${def.id} 未在 change-map 标注：须增加一行并写 编号/对象=${def.id}、原归属版本、变更类型=沿用|新增|修改 与说明`));
    }
  }
  for (const def of oldDefs) {
    const covered = rowInfos.some((r) => r.rowOk && (
      (r.type === '沿用' && r.objMentionedNew.has(def.id) && newIds.has(def.id) && r.objMentionedOld.has(def.id))
      || (r.type === '修改' && r.oldRefMentionedOld.has(def.id))
      || (r.type === '废止' && (r.oldRefMentionedOld.has(def.id) || r.objMentionedOld.has(def.id)))
    ));
    if (!covered) {
      out.push(finding('LINEAGE-ARCHIVE-TRACE', d, table.startLine, `旧归档文档结构化定义 ${def.kind} ${def.id} 未在 change-map 说明：须增加一行标 沿用/修改（原编号/对象=${def.id}）或 废止，不允许旧项无说明消失`));
    }
  }
}

function validateSubstitution(d: Doc, ctx: RepoContext, out: Finding[]): void {
  if (!Object.prototype.hasOwnProperty.call(d.frontmatter, '替代文档')) return;
  const line = d.lineOfKey('替代文档');
  const rawSub = d.frontmatter['替代文档'];
  let subPath = '';
  if (Array.isArray(rawSub)) {
    if (rawSub.length !== 1) {
      out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `frontmatter 替代文档 仅支持 1 个归档路径（字符串或单元素数组），实际=${rawSub.length} 个`));
      return;
    }
    subPath = normPath(rawSub[0]);
  } else if (typeof rawSub === 'string') {
    subPath = normPath(rawSub);
  } else {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, 'frontmatter 替代文档 必须为字符串（归档文档相对路径）或单元素数组'));
    return;
  }
  if (!subPath) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, 'frontmatter 替代文档 不得为空，须填写 docs/.archive/YYYYMMDD/<原相对路径>'));
    return;
  }
  if (!/^docs\/\.archive\//i.test(subPath)) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `frontmatter 替代文档 必须位于 docs/.archive/ 下（实际=${subPath}）；原文档须原样归档到 docs/.archive/YYYYMMDD/<原相对路径>`));
    return;
  }
  if (!/^docs\/\.archive\/\d{8}\/.+\.md$/i.test(subPath)) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `frontmatter 替代文档 路径格式应为 docs/.archive/YYYYMMDD/<原相对路径>.md（实际=${subPath}）`));
  }
  const archivedDoc = ctx.archivedDocs.find((a) => a.relPath.replace(/\\/g, '/').toLowerCase() === subPath.toLowerCase());
  const versionRaw = String(d.frontmatter.version ?? d.version ?? '').trim();
  const origVersionRaw = fieldString(d.frontmatter['原文档版本']).trim();
  if (!versionRaw) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, d.lineOfKey('version'), '替代版本 frontmatter 必须包含非空 version（如 v2.0）且不同于原文档版本'));
  }
  if (isPlaceholderish(origVersionRaw)) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, d.lineOfKey('原文档版本'), '替代版本 frontmatter 必须包含非空的 原文档版本（如 v1.0）'));
  } else if (versionRaw && versionRaw === origVersionRaw) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, d.lineOfKey('version'), `替代版本 version 必须不同于 原文档版本（当前同为 ${versionRaw}），请递增版本号`));
  }
  if (!Object.prototype.hasOwnProperty.call(d.frontmatter, '变更来源') || isPlaceholderish(fieldString(d.frontmatter['变更来源']))) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, d.lineOfKey('变更来源'), '替代版本 frontmatter 必须包含 变更来源 且引用至少 1 个存在活动 CR 文档编号（CR-YYYYMMDD-NNN）'));
  }
  if (!archivedDoc) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `替代文档 指向的归档文件不存在或未被解析：${subPath}（请确认已把原文档原样移动到该路径）`));
    return;
  }
  if (archivedDoc.frontmatterError) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `归档文档 ${subPath} frontmatter YAML 解析失败：${archivedDoc.frontmatterError}`));
  }
  if (archivedDoc.unrecognized || !archivedDoc.type) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `归档文档 ${subPath} 无法识别受管文档类型（须按去掉 docs/.archive/YYYYMMDD/ 后的原相对路径可归类）`));
    return;
  }
  if (archivedDoc.type !== d.type) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `归档文档类型 ${archivedDoc.type} 与当前文档类型 ${d.type} 不一致：只能替代同类型文档`));
  }
  if (d.code && archivedDoc.code && d.code !== archivedDoc.code) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, line, `归档文档编号 ${archivedDoc.code} 与当前文档编号 ${d.code} 不一致：替代版本须保留原 code 不变`));
  }
  if (versionRaw && archivedDoc.version && versionRaw === archivedDoc.version.trim()) {
    out.push(finding('LINEAGE-ARCHIVE-TRACE', d, d.lineOfKey('version'), `替代版本 version=${versionRaw} 必须不同于归档旧文档的 version=${archivedDoc.version.trim()}`));
  }
  validateChangeMap(d, ctx, archivedDoc, out);
}

export function runLineageRules(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const d of docsToCheck) {
    if (!d || d.unrecognized || !d.type || !d.spec) continue;
    if (isArchivedRelPath(d.relPath)) continue;
    validateChangeSourceField(d, ctx, out);
    validateSubstitution(d, ctx, out);
  }
  out.push(...runCrImpactRules(ctx));
  out.push(...runBaselineImmutableRule(ctx));
  out.push(...runTraceDirectionRules(ctx));
  return out;
}
