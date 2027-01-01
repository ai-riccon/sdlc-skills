import path from 'node:path';
import {
  FUZZY_WORDS, HTML_TAGS, ID_PATTERNS, META, UIUX,
  colIndex, expandRangeTokens, extractIds, kindByPrefix, matchesIdKind
} from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { colAny, isBlankOrDash, isPlaceholderText, nonAllDashRows, sectionHasRealContent } from '../rule-utils';

const COLUMN_KIND_MAP: Record<string, string[]> = {
  '对应 FR': ['FR'],
  '接口编号': ['API_ITEM'],
  '接口项编号': ['IF'],
  '模块编号': ['MOD'],
  '关键验收标准': ['AC'],
  '关联验收标准': ['AC'],
  '业务规则': ['BR', 'GBR'],
  '用例编号': ['TC'],
  '缺陷编号': ['BUG']
};

const ID_COLUMN_NAMES = new Set([
  '编号', '模块编号', '接口编号', '接口项编号', '用例编号', '缺陷编号',
  '对应 FR', '关联验收标准', '关键验收标准', '业务规则'
]);

const DEF_COLUMNS = new Set(['编号', '模块编号', '接口编号', '接口项编号', '用例编号', '缺陷编号']);

function expectedKindsForColumn(hBase: string, headers: string[]): string[] | null {
  if (COLUMN_KIND_MAP[hBase]) return COLUMN_KIND_MAP[hBase];
  if (hBase === '编号') {
    if (colIndex(headers, '预期结果') >= 0) return ['AC'];
    if (colIndex(headers, '功能需求') >= 0 || colIndex(headers, '功能需求名称') >= 0) return ['FR'];
    if (colIndex(headers, '条件') >= 0 && colIndex(headers, '结果') >= 0) return ['BR', 'GBR'];
  }
  return null;
}

export function parseCellIdCandidates(cellRaw: string): string[] {
  const s = cellRaw.replace(/`/g, '').trim();
  const out = new Set<string>();
  const rangeParts = s.split(/[\s、，,;；]+/).filter(Boolean);
  for (const partRaw of rangeParts) {
    let part = partRaw.replace(/^[（(\[]+|[）)\]。:：]+$/g, '');
    if (!part || part === '—' || part === '无' || part === '/') continue;
    if (part.includes('/')) {
      const pieces = part.split('/');
      const headMatch = pieces[0].match(/^(.*?)(\d+)$/);
      if (headMatch && pieces.slice(1).every(x => /^\d+$/.test(x))) {
        out.add(pieces[0]);
        for (const tail of pieces.slice(1)) {
          const head = pieces[0].replace(/\d+$/, '');
          out.add(head + tail);
        }
        continue;
      }
    }
    if (/~|～|至/.test(part)) {
      const halves = part.split(/~|～|至/);
      out.add(halves[0]);
      continue;
    }
    part = part.replace(/（.*?）$/, '').replace(/\(.*?\)$/, '').trim();
    if (part) out.add(part);
  }
  return Array.from(out);
}

function isWhitelistedHtmlTag(inner: string): boolean {
  const m = inner.trim().match(/^(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s+\/?)?$/);
  if (m) return HTML_TAGS.includes(m[2].toLowerCase());
  if (/^<!--/.test(inner) || /^!/.test(inner)) return true;
  return false;
}

const CODE_TOKEN_CHAR = /[A-Za-z0-9_.\\/~@$-]/;
const PLACEHOLDER_WORD_RE = /^(?:todo|tbd|fixme|placeholder|replace|replaceme|replace_me|fill|fillme|fill_me|fillin|fill_in|changeme|change_me|待填|待填写|待补|待补充|占位|占位符|x{3,})$/i;

/**
 * 判断一处连续下划线是否是未替换占位符。
 * 仍拦截：纯下划线空白（____/__）、3 个及以上连续下划线、包裹占位词/大写内容的双下划线（__TODO__/__FILL_ME__/__todo__）。
 * 放行：路径/文件名/代码标识符中的合法双下划线（V1__BaselineSchema.java、db/migration/...、__tests__/、__init__.py、block__element）。
 */
function isUnderlinePlaceholder(str: string, start: number, end: number): boolean {
  let ts = start;
  while (ts > 0 && CODE_TOKEN_CHAR.test(str[ts - 1])) ts--;
  let te = end;
  while (te < str.length && CODE_TOKEN_CHAR.test(str[te])) te++;
  const token = str.slice(ts, te);
  if (/^_+$/.test(token)) return true;
  if (end - start >= 3) return true;
  for (const m of token.matchAll(/_{2,}([A-Za-z0-9]+(?:_[A-Za-z0-9]+)*)_{2,}/g)) {
    const inner = m[1];
    if (PLACEHOLDER_WORD_RE.test(inner)) return true;
    if (/[A-Z0-9]/.test(inner)) return true;
  }
  const bare = token.replace(/^[./\\_]+|[./\\_]+$/g, '');
  if (bare && PLACEHOLDER_WORD_RE.test(bare)) return true;
  return false;
}

function cellIdTokens(cellRaw: string): string[] {
  const tokens = new Set<string>([...parseCellIdCandidates(cellRaw), ...expandRangeTokens(cellRaw)]);
  return Array.from(tokens);
}

export function runLintRules(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  const push = (ruleId: string, d: Doc | string, line: number, msg: string, extra: any = {}) => {
    out.push(finding(ruleId, d, line, msg, extra));
  };

  const codeGroups = new Map<string, Doc[]>();
  for (const d of ctx.docs) {
    if (!d.code) continue;
    if (d.type && d.spec?.noCode && !d.spec.fixedCode) continue;
    if (!codeGroups.has(d.code)) codeGroups.set(d.code, []);
    codeGroups.get(d.code)!.push(d);
  }

  const dupRowsByDoc = new Map<string, Array<{ id: string; line: number; occ: any[] }>>();
  for (const [id, occ] of ctx.rowDefs.entries()) {
    if (occ.length <= 1) continue;
    const seenDoc = new Set<string>();
    for (const o of occ) {
      if (seenDoc.has(o.doc.absPath)) continue;
      seenDoc.add(o.doc.absPath);
      if (!dupRowsByDoc.has(o.doc.absPath)) dupRowsByDoc.set(o.doc.absPath, []);
      dupRowsByDoc.get(o.doc.absPath)!.push({ id, line: o.line, occ });
    }
  }

  for (const d of docsToCheck) {
    if (d.unrecognized || !d.type || !d.spec) continue;
    const spec = d.spec;

    if (d.frontmatterError) {
      push('LINT-FRONTMATTER-SCHEMA', d, 1, `frontmatter YAML 解析失败：${d.frontmatterError}`);
    }

    for (const fk of Object.keys(spec.requiredFields || {})) {
      const val = d.fields[fk];
      const sval = Array.isArray(val) ? val.join('、') : String(val ?? '').trim();
      if (!sval.trim()) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey(fk), `必填字段【${fk}】为空或缺失`, { expected: '非空字段值', actual: '' });
      }
    }
    if (d.type === 'CR') {
      const targets = d.fields['目标文档'];
      const sval = Array.isArray(targets) ? targets.join(' ') : String(targets || '');
      const ids = sval.match(/(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK|ADR|TP|TC|TR|RELEASE|ITER|DELIVERY|REVIEW|RUNBOOK|INCIDENT|SECURITY|BUG)-[A-Za-z0-9.-]+/g) || [];
      if (ids.length === 0) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey('目标文档'), `CR 目标文档字段必须含至少 1 个真实文档编号，实际=${sval || '(空)'}`);
      }
      const prio = d.fields['优先级'];
      if (prio !== undefined && !['P0', 'P1', 'P2', 'P3'].includes(String(prio).trim())) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey('优先级'), `优先级必须单一取值（P0/P1/P2/P3），实际=${prio}`, { expected: 'P0|P1|P2|P3', actual: String(prio) });
      }
    }
    if (d.type === 'TASK' && d.frontmatter?.blocked_by !== undefined) {
      const bb = d.frontmatter.blocked_by;
      if (!Array.isArray(bb) || bb.some((x: any) => typeof x !== 'string' || !x.trim())) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey('blocked_by'), `blocked_by 必须为 TASK 编号字符串数组（可为空数组），实际=${JSON.stringify(bb)}`);
      }
    }

    if (spec.filePattern) {
      const base = path.basename(d.absPath);
      if (!new RegExp(spec.filePattern, 'i').test(base)) {
        push('LINT-ID-CONSISTENCY', d, 1, `文件名不符合 ${d.type} 命名规则：${base}`, { expected: spec.filePattern, actual: base });
      }
    }
    if (spec.idFromFile && d.code) {
      const base = path.basename(d.absPath).toLowerCase();
      const m = new RegExp(spec.idFromFile.regex, 'i').exec(base);
      if (m) {
        const expected = String(spec.idFromFile.template)
          .replace(/\{(\d+)U\}/g, (_, n) => (m[Number(n)] || '').toUpperCase())
          .replace(/\{(\d+)\}/g, (_, n) => m[Number(n)] || '');
        if (expected !== d.code) {
          push('LINT-ID-CONSISTENCY', d, d.lineOfKey('code'), `文档编号与文件名编号不一致：正文/头部=${d.code}，由文件名推导应为=${expected}`, { expected, actual: d.code });
        }
      }
    }
    if (d.type === 'ADR') {
      const h1 = d.parsed.allHeadings.find(h => h.level === 1);
      const h1Code = h1 ? (h1.title.match(/ADR-\d{4}/)?.[0] || '') : '';
      if (!d.code || h1Code !== d.code) {
        push('LINT-ID-CONSISTENCY', d, h1 ? h1.line : 1, `ADR 标题 H1 编号（${h1Code || '缺失'}）与编号（${d.code || '缺失'}）不一致`, { expected: d.code || 'ADR-NNNN', actual: h1Code });
      }
    }
    if (d.type === 'FEAT' && d.code) {
      const modIds = extractIds(String(d.fields['所属模块'] || ''), 'MOD');
      const featTail = d.code.replace(/^FEAT-/, '');
      if (modIds.length === 1) {
        const modDomain = modIds[0].replace(/^MOD-/, '');
        if (!featTail.startsWith(modDomain + '-')) {
          push('LINT-ID-CONSISTENCY', d, d.lineOfKey('所属模块'), `FEAT 编号域（${d.code}）与所属模块（${modIds[0]}）不一致`);
        }
      }
      for (const t of d.tables) {
        const ni = colIndex(t.headers, '编号');
        if (ni >= 0 && colIndex(t.headers, '预期结果') >= 0) {
          for (const r of nonAllDashRows(t)) {
            const ac = (r.cells[ni] || '').trim();
            if (matchesIdKind(ac, 'AC') && !ac.startsWith(`AC-${featTail}-`)) {
              push('LINT-ID-CONSISTENCY', d, r.line, `AC 编号域与所属特性编号不一致：AC=${ac}，FEAT=${d.code}（期望前缀 AC-${featTail}-）`);
            }
          }
        }
      }
    }

    if (d.code && !(d.spec.noCode && !d.spec.fixedCode) && codeGroups.has(d.code) && codeGroups.get(d.code)!.length > 1) {
      const group = codeGroups.get(d.code)!;
      push('LINT-ID-REPO-UNIQUE', d, d.lineOfKey('code'), `编号 ${d.code} 在全库被 ${group.length} 份文档重复声明：${group.map(x => x.relPath).join(', ')}`, { expected: '全库唯一编号', actual: d.code });
    }
    for (const dup of dupRowsByDoc.get(d.absPath) || []) {
      push('LINT-ID-REPO-UNIQUE', d, dup.line, `定义型编号 ${dup.id} 重复定义（共 ${dup.occ.length} 处）：${dup.occ.map((o: any) => `${o.doc.relPath}:${o.line}`).join('; ')}`);
    }

    if (!spec.noCode && spec.codePatternKey) {
      const rawCodeField = d.hasFrontmatter
        ? (d.frontmatter.code ?? (spec.codeUsesField ? (d.frontmatter[spec.codeUsesField] ?? d.fields[spec.codeUsesField]) : ''))
        : String(d.fields[spec.codeLabel] ?? '');
      const rawStr = Array.isArray(rawCodeField) ? rawCodeField.join(' ') : String(rawCodeField ?? '').trim();
      if (!d.code || !matchesIdKind(d.code, spec.codePatternKey)) {
        push('LINT-ID-FORMAT-NO-SKIP', d, d.lineOfKey('code'), `文档编号为空或不符合 ${spec.codePatternKey} 正则：实际=${rawStr || '(空)'}`, { expected: ID_PATTERNS[spec.codePatternKey], actual: rawStr });
      } else if (rawStr && rawStr !== d.code) {
        push('LINT-ID-FORMAT-NO-SKIP', d, d.lineOfKey('code'), `编号字段必须只含规范编号本身（禁止附带层级/说明尾巴）：实际=${rawStr}，规范编号=${d.code}`, { expected: d.code, actual: rawStr });
      }
    }

    for (const t of d.tables) {
      if (t.section && (t.section.includes('变更记录') || t.section.includes('修订记录'))) continue;
      t.headers.forEach((h, ci) => {
        const hBase = h.replace(/[（(].*$/, '').trim();
        if (!ID_COLUMN_NAMES.has(hBase)) return;
        const expectedKinds = expectedKindsForColumn(hBase, t.headers);
        for (const r of t.rows) {
          const cellRaw = String(r.cells[ci] || '').trim();
          if (!cellRaw || cellRaw === '—' || cellRaw === '无') continue;
          if (isPlaceholderText(cellRaw)) continue;
          const tokens = cellIdTokens(cellRaw);
          const validInCol: string[] = [];
          for (const tok of tokens) {
            if (expectedKinds) {
              if (expectedKinds.some(ek => matchesIdKind(tok, ek))) {
                validInCol.push(tok);
                continue;
              }
              const startsKnown = kindByPrefix(tok) !== null || expectedKinds.some(ek => tok.startsWith(ek + '-')) || /^[A-Z]{2,6}-/.test(tok);
              if (startsKnown) {
                push('LINT-ID-FORMAT-NO-SKIP', d, r.line, `表格【${hBase}】列编号格式非法或类型错位：${tok}`, { expected: expectedKinds.map(ek => ID_PATTERNS[ek]).join(' 或 '), actual: tok });
              }
            } else {
              const kind = kindByPrefix(tok);
              if (!kind) continue;
              if (!matchesIdKind(tok, kind)) {
                push('LINT-ID-FORMAT-NO-SKIP', d, r.line, `表格【${hBase}】列编号格式非法：${tok}`, { expected: ID_PATTERNS[kind] || '合法受控编号', actual: tok });
              } else {
                validInCol.push(tok);
              }
            }
          }
          if (DEF_COLUMNS.has(hBase) && expectedKinds && validInCol.length === 0) {
            push('LINT-ID-FORMAT-NO-SKIP', d, r.line, `定义表【${hBase}】列未包含合法 ${expectedKinds.join('/')} 编号：${cellRaw}`, { expected: expectedKinds.join(' 或 '), actual: cellRaw });
          }
        }
      });
    }

    const tv = d.hasFrontmatter ? String(d.frontmatter.template_version ?? '') : '';
    if (tv !== META.templateVersion) {
      push('LINT-TEMPLATE-VERSION', d, d.lineOfKey('template_version'), `模板版本不符：期望 ${META.templateVersion}，实际 ${tv || '(缺失)'}（请按当前模板更新文档头部）`, { expected: META.templateVersion, actual: tv });
    }

    if (JSON.stringify(d.h2Titles) !== JSON.stringify(spec.h2)) {
      let mismatchLine = 1;
      const maxLen = Math.max(d.h2Titles.length, spec.h2.length);
      for (let i = 0; i < maxLen; i++) {
        if (d.h2Titles[i] !== spec.h2[i]) {
          const sec = d.h2[i];
          mismatchLine = sec ? sec.startLine : 1;
          push('LINT-SECTIONS-EXACT', d, mismatchLine, `H2 章节与模板契约不一致（第 ${i + 1} 个二级标题）：期望="${spec.h2[i] || '(无)'}"，实际="${d.h2Titles[i] || '(缺失)'}"`, { expected: spec.h2.join(' | '), actual: d.h2Titles.join(' | ') });
          break;
        }
      }
    } else {
      for (const s of d.h2) {
        if (!sectionHasRealContent(s.inner)) {
          push('LINT-SECTIONS-EXACT', d, s.startLine, `章节【${s.title}】正文为空（不得留空白标题节）`);
        }
      }
    }

    for (const ts of spec.tables || []) {
      const secNode = d.h2.find(s => s.title === ts.section);
      const reqCols = [...ts.columns, ...(ts.stateColumnsFromUiux ? UIUX.states : [])];
      if (!secNode) continue;
      const candidates = d.tables.filter(t => {
        if (t.section !== ts.section) return false;
        if (t.anchor === ts.anchor) return true;
        if (ts.kind === 'ac' && colIndex(t.headers, '编号') >= 0 && (colIndex(t.headers, '预期结果') >= 0 || colIndex(t.headers, '对应 FR') >= 0)) return true;
        return reqCols.every(c => colIndex(t.headers, c) >= 0);
      });
      const hasAnchored = candidates.some(t => t.anchor === ts.anchor);
      if (!hasAnchored) {
        push('LINT-TABLE-ALL-NOT-FIRST', d, secNode.startLine, `章节【${ts.section}】缺少表锚点 <!-- table:${ts.anchor} --> 或对应表格`, { expected: `<!-- table:${ts.anchor} -->`, actual: '' });
      }
      if (candidates.length === 0) {
        push('LINT-TABLE-ALL-NOT-FIRST', d, secNode.startLine, `章节【${ts.section}】未找到符合契约列结构的表格（需含 ${reqCols.join('、')}）`, { expected: reqCols.join('、'), actual: '' });
      }
      for (const t of candidates) {
        const kiAll = reqCols.every(c => colIndex(t.headers, c) >= 0);
        const keyCol = ts.keyColumn || ts.columns[0];
        const ki = colIndex(t.headers, keyCol);
        if (!kiAll) {
          push('LINT-TABLE-ALL-NOT-FIRST', d, t.startLine, `表（${t.anchor ? '锚点 ' + t.anchor : t.section}）缺少必需列：${reqCols.filter(c => colIndex(t.headers, c) < 0).join('、')}`, { expected: reqCols.join(' | '), actual: t.headers.join(' | ') });
        } else {
          const meaningful = nonAllDashRows(t);
          if (meaningful.length < (ts.minRows || 0)) {
            push('LINT-TABLE-ALL-NOT-FIRST', d, t.startLine, `表【${ts.anchor}】有效数据行不足：要求至少 ${ts.minRows} 行，实际 ${meaningful.length} 行（不允许只有占位 — 行的空壳表）`, { expected: String(ts.minRows), actual: String(meaningful.length) });
          } else if (t.rows.length > 0 && meaningful.length === 0) {
            push('LINT-TABLE-ALL-NOT-FIRST', d, t.startLine, `表【${ts.anchor}】全部数据行为空或 —（禁止占位假行）`);
          }
        }
        if (ki >= 0 && ts.kind !== 'openq') {
          for (const r of t.rows) {
            const hasAny = r.cells.some(c => c.trim() && c.trim() !== '—');
            if (!hasAny) continue;
            const kv = (r.cells[ki] || '').trim();
            if (!kv || kv === '—') {
              push('LINT-TABLE-ALL-NOT-FIRST', d, r.line, `表【${ts.anchor}】非空行的主键列【${keyCol}】为空或 —`);
            }
          }
        }
      }
    }

    const seenOffsets = new Set<string>();
    const checkPlaceholderStr = (str: string, line: number, col: number, baseOffsetLine: number, isFirstLine: boolean) => {
      const angleRe = /<([^<>\r\n]{1,160})>/g;
      for (const m of str.matchAll(angleRe)) {
        if (isWhitelistedHtmlTag(m[1])) continue;
        const before = str.slice(0, m.index || 0);
        const ls = before.split('\n');
        const ln = isFirstLine ? (baseOffsetLine + ls.length - 1) : (line + ls.length - 1);
        const cc = ls.length === 1 ? col + m.index! : ls[ls.length - 1].length + 1;
        const k = `${ln}:${cc}:${m[0]}`;
        if (!seenOffsets.has(k)) {
          seenOffsets.add(k);
          push('LINT-PLACEHOLDER-ZERO', d, ln, `发现未替换的尖括号占位符 ${m[0]}（含反引号内占位同样不豁免）`, { expected: '具体已填写值', actual: m[0], column: cc });
        }
      }
      const underRe = /_{2,}/g;
      for (const m of str.matchAll(underRe)) {
        const idx = m.index ?? 0;
        if (!isUnderlinePlaceholder(str, idx, idx + m[0].length)) continue;
        const before = str.slice(0, idx);
        const ls = before.split('\n');
        const ln = isFirstLine ? (baseOffsetLine + ls.length - 1) : (line + ls.length - 1);
        const cc = ls.length === 1 ? col + idx : ls[ls.length - 1].length + 1;
        const k = `${ln}:${cc}:${m[0]}`;
        if (!seenOffsets.has(k)) {
          seenOffsets.add(k);
          push('LINT-PLACEHOLDER-ZERO', d, ln, `发现下划线空白占位符 ${m[0]}`, { expected: '具体已填写值', actual: m[0], column: cc });
        }
      }
    };
    if (d.hasFrontmatter) {
      const rawLines = d.raw.split('\n');
      const fmEnd = rawLines.findIndex((l, i) => i > 0 && l.trim() === '---');
      for (let lineNo = 0; lineNo < (fmEnd > 0 ? fmEnd : 0); lineNo++) {
        checkPlaceholderStr(rawLines[lineNo], lineNo + 1, 1, lineNo + 1, true);
      }
    }
    for (const tn of d.parsed.texts) {
      checkPlaceholderStr(tn.text, tn.line, tn.kind === 'inlineCode' ? tn.col + 1 : tn.col, tn.line, true);
    }

    if (d.type === 'FEAT') {
      const acTables = d.tables.filter(t => colIndex(t.headers, '预期结果') >= 0 && colIndex(t.headers, '编号') >= 0 && colIndex(t.headers, '对应 FR') >= 0);
      const coveredFr = new Set<string>();
      for (const t of acTables) {
        const ni = colIndex(t.headers, '编号');
        const fri = colIndex(t.headers, '对应 FR');
        const pi = colAny(t.headers, ['前提', '前置条件']);
        const oi = colIndex(t.headers, '操作');
        const ei = colIndex(t.headers, '预期结果');
        for (const r of nonAllDashRows(t)) {
          if (pi >= 0 && isBlankOrDash(r.cells[pi])) push('LINT-AC-TESTABLE', d, r.line, `AC 行【${r.cells[ni]}】前提/前置条件为空`);
          if (oi >= 0 && isBlankOrDash(r.cells[oi])) push('LINT-AC-TESTABLE', d, r.line, `AC 行【${r.cells[ni]}】操作为空`);
          const expVal = ei >= 0 ? (r.cells[ei] || '').trim() : '';
          if (ei >= 0 && isBlankOrDash(expVal)) {
            push('LINT-AC-TESTABLE', d, r.line, `AC 行【${r.cells[ni]}】预期结果为空`);
          } else if (ei >= 0) {
            const expScanText = expVal.replace(/正确(?:的)?(?:密码|口令|密钥|令牌|证书|验证码)|正常(?:运行)?(?:时间|时长)|非正常运行/g, '');
            for (const w of FUZZY_WORDS) {
              if (expScanText.includes(w)) {
                push('LINT-AC-TESTABLE', d, r.line, `AC【${r.cells[ni]}】预期结果包含模糊词“${w}”（须写可观察断言：具体状态码、字段值、错误码或状态变化）`, { expected: '具体可观测预期（HTTP状态码/错误码/字段值）', actual: expVal });
              }
            }
          }
          const frCell = (r.cells[fri] || '').replace(/`/g, '');
          const frIds = Array.from(new Set([...extractIds(frCell, 'FR'), ...expandRangeTokens(frCell, 'FR')])).filter(t => matchesIdKind(t, 'FR'));
          if (frIds.length === 0) {
            push('LINT-AC-TESTABLE', d, r.line, `AC【${r.cells[ni]}】的“对应 FR”列未声明任何合法格式的 FR 编号：实际=${frCell || '(空)'}`);
          }
          for (const frId of frIds) {
            const defs = (ctx.rowDefs.get(frId) || []).filter(o => o.kind === 'FR' && o.doc.absPath === d.absPath);
            if (defs.length === 0) {
              push('LINT-AC-TESTABLE', d, r.line, `AC【${r.cells[ni]}】引用的 ${frId} 未定义在本特性 §4 FR 表中（不存在或跨特性悬空引用）`);
            } else {
              coveredFr.add(frId);
            }
          }
        }
      }
      const ownFrs = new Set<string>();
      for (const [id, occ] of ctx.rowDefs.entries()) {
        if (occ.some(o => o.kind === 'FR' && o.doc.absPath === d.absPath)) ownFrs.add(id);
      }
      for (const frId of ownFrs) {
        if (!coveredFr.has(frId)) {
          push('LINT-AC-TESTABLE', d, 1, `FR【${frId}】未被本特性任何 AC 覆盖（必须至少有一条 AC 覆盖每条 FR）`);
        }
      }
    }
  }

  return out;
}
