import fs from 'node:fs';
import path from 'node:path';
import {
  DOC_TYPES, FUZZY_WORDS, ID_PATTERNS, META, STATUS, UIUX,
  colIndex, idFullRegex, kindByPrefix, matchesIdKind
} from '../contracts';
import {
  Doc, RepoContext, expectedSummaryLines, parseDocFromRaw, parseHeaderBoldLines, isExceptionValid
} from '../doc-model';
import { computeContentHash, computeFileBytesHash, sha256Normalized, splitFrontmatter } from '../normalize';
import { finding } from '../finding';
import type { Finding } from '../types';
import {
  colAny, docHashEq, getOpenQuestionIssues, isPlaceholderText, nonAllDashRows, proseTextNodes, sectionHasRealContent
} from '../rule-utils';
import { validateReviewResultShape, computeVerdictFromItems } from '../verdict';
import { escapeAttributionIssues } from './exec';
import { strictActorsEnabled, loadActors, isPlaceholderActor } from './role-access';
import { validateOrchestratedState } from '../review-chain';

const TYPE_KEYS = Object.keys(DOC_TYPES);
const COLUMN_KIND_MAP: Record<string, string[]> = {
  '对应 FR': ['FR'],
  '接口编号': ['API_ITEM'],
  '接口项编号': ['IF'],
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

export interface RuleRunOptions {
  junit?: string;
  includeTraceInLint?: boolean;
  includeReviewReportInLint?: boolean;
  mode: 'lint' | 'trace';
  failOnWarn?: boolean;
}

export function runLintRules(ctx: RepoContext, docsToCheck: Doc[], opts: RuleRunOptions): Finding[] {
  const out: Finding[] = [];
  const push = (ruleId: string, d: Doc | string, line: number, msg: string, extra: any = {}) => {
    out.push(finding(ruleId, d, line, msg, extra));
  };

  // Precompute document code duplicate groups across whole repo
  const codeGroups = new Map<string, Doc[]>();
  for (const d of ctx.docs) {
    if (!d.code) continue;
    if (d.type && d.spec?.noCode && !d.spec.fixedCode) continue;
    if (!codeGroups.has(d.code)) codeGroups.set(d.code, []);
    codeGroups.get(d.code)!.push(d);
  }

  const rowDupFindingsDone = new Set<string>();

  for (const d of docsToCheck) {
    if (d.unrecognized || !d.type || !d.spec) continue;
    const spec = d.spec;

    // 1. LINT-FRONTMATTER-SCHEMA
    if (spec.statusLabel && (!d.status || !STATUS.docStatusEnum.includes(d.status))) {
      push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey(spec.statusLabel), `文档状态非法：实际=${d.fields[spec.statusLabel] || '(空)'}，允许=${STATUS.docStatusEnum.join('/')}`);
    }
    if (spec.versionLabel) {
      if (!d.version || !/^v\d+\.\d+(\.\d+)?$/.test(d.version)) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey(spec.versionLabel), `文档版本格式必须为 vX.Y（如 v0.1、v1.0），实际=${d.version || '(空)'}`, { expected: 'vX.Y', actual: d.version || '' });
      } else if (d.status === 'effective' && spec.requiresEffectiveVersion && !/^v[1-9]\d*\./.test(d.version)) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey(spec.versionLabel), `已生效正式文档版本号主版本必须 >= 1（如 v1.0），实际=${d.version}`, { expected: 'v1.0 或更高', actual: d.version });
      }
    }
    // requiredFields 契约统一为非空标记（nonempty）；格式约束由专门规则校验，无内联正则 pattern
    for (const fk of Object.keys(spec.requiredFields || {})) {
      const val = d.fields[fk];
      const sval = Array.isArray(val) ? val.join('、') : String(val ?? '').trim();
      if (!sval.trim()) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey(fk), `必填字段【${fk}】为空或缺失`, { expected: '非空字段值', actual: '' });
      }
    }
    if (spec.codeUsesField && d.code && spec.codePatternKey) {
      // format checked in LINT-ID-FORMAT-NO-SKIP; here ensure field present non-empty handled by requiredFields
    }
    if (d.type === 'CR') {
      const targets = d.fields['目标文档'];
      const sval = Array.isArray(targets) ? targets.join(' ') : String(targets || '');
      const ids = sval.match(/(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK|ADR|DOC)-[A-Za-z0-9-]+/g) || [];
      if (ids.length === 0) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey('目标文档'), `CR 目标文档字段必须含至少 1 个真实文档编号，实际=${sval || '(空)'}`);
      }
      const prio = d.fields['优先级'];
      if (prio !== undefined && !['P0', 'P1', 'P2', 'P3'].includes(String(prio).trim())) {
        push('LINT-FRONTMATTER-SCHEMA', d, d.lineOfKey('优先级'), `优先级必须单一取值（P0/P1/P2/P3），禁止并列或斜杠：实际=${prio}`, { expected: 'P0|P1|P2|P3', actual: String(prio) });
      }
    }
    if (d.type === 'BUG') {
      for (const msg of escapeAttributionIssues(d, 'bug')) {
        push('LINT-FRONTMATTER-SCHEMA', d, 1, msg);
      }
    }

    // Mirror summary line consistency for frontmatter documents
    if (d.hasFrontmatter) {
      const headerEndIdx = d.body.split('\n').findIndex(l => /^##\s/.test(l));
      const headerText = (headerEndIdx === -1 ? d.body.split('\n') : d.body.split('\n').slice(0, headerEndIdx)).join('\n');
      const headerMap = parseHeaderBoldLines(headerText);
      const linesArr = headerText.split('\n');
      for (const item of expectedSummaryLines(d, d.frontmatter)) {
        const actual = headerMap[item.key];
        const lineIdx = linesArr.findIndex(l => l.includes(`**${item.key}**`));
        const ln = lineIdx >= 0 ? lineIdx + 1 + d.bodyOffsetLine : 1;
        if (actual === undefined || actual.trim() !== item.value) {
          push('LINT-FRONTMATTER-SCHEMA', d, ln, `正文摘要行【${item.key}】与 YAML frontmatter 不同步：正文=${actual ?? '(缺)'}，期望=${item.value}（请运行 migrate/review-submit/approve 自动同步）`, { expected: item.value, actual: actual ?? '' });
        }
      }
    }

    // 2. LINT-ID-CONSISTENCY
    if (spec.filePattern && d.type !== 'REVIEW') {
      const base = path.basename(d.absPath);
      if (!new RegExp(spec.filePattern, 'i').test(base)) {
        push('LINT-ID-CONSISTENCY', d, 1, `文件名不符合 ${d.type} 命名规则：${base}`, { expected: spec.filePattern, actual: base });
      }
    } else if (spec.filePattern && d.type === 'REVIEW') {
      const base = path.basename(d.absPath);
      if (!new RegExp(spec.filePattern, 'i').test(base)) {
        push('LINT-ID-CONSISTENCY', d, 1, `评审报告文件名不符合规则：${base}`, { expected: spec.filePattern, actual: base });
      }
    }
    if (spec.idFromFile && d.code) {
      const base = path.basename(d.absPath).toLowerCase();
      const m = new RegExp(spec.idFromFile.regex, 'i').exec(base);
      if (m) {
        let expected = String(spec.idFromFile.template).replace(/\{(\d+)U\}/g, (_, n) => (m[Number(n)] || '').toUpperCase()).replace(/\{(\d+)\}/g, (_, n) => m[Number(n)] || '');
        if (expected !== d.code) {
          push('LINT-ID-CONSISTENCY', d, d.lineOfKey(spec.codeLabel || '编号'), `文档编号与文件名编号不一致：正文/头部=${d.code}，由文件名推导应为=${expected}`, { expected, actual: d.code });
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
      const modIds = extractAllMatches(String(d.fields['所属模块'] || ''), 'MOD');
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

    // 3. LINT-ID-REPO-UNIQUE
    if (d.code && !(d.spec.noCode && !d.spec.fixedCode) && codeGroups.has(d.code) && codeGroups.get(d.code)!.length > 1) {
      const group = codeGroups.get(d.code)!;
      push('LINT-ID-REPO-UNIQUE', d, d.lineOfKey(spec.codeLabel || '编号'), `编号 ${d.code} 在全库被 ${group.length} 份文档重复声明：${group.map(x => x.relPath).join(', ')}`, { expected: '全库唯一编号', actual: d.code });
    }
    for (const [id, occ] of ctx.rowDefs.entries()) {
      const involved = occ.filter(o => o.doc.absPath === d.absPath || o.doc.code === d.code);
      if (occ.length > 1 && involved.length > 0) {
        const key = `${d.relPath}::${id}`;
        if (!rowDupFindingsDone.has(key)) {
          rowDupFindingsDone.add(key);
          push('LINT-ID-REPO-UNIQUE', d, involved[0].line, `定义型编号 ${id} 重复定义（共 ${occ.length} 处）：${occ.map(o => `${o.doc.relPath}:${o.line}`).join('; ')}`);
        }
      }
    }

    // 4. LINT-ID-FORMAT-NO-SKIP
    if (!spec.noCode && spec.codePatternKey) {
      const rawCodeField = d.hasFrontmatter
        ? (d.frontmatter.code ?? (spec.codeUsesField ? d.fields[spec.codeUsesField] : ''))
        : String(d.fields[spec.codeLabel] || '');
      const rawStr = Array.isArray(rawCodeField) ? rawCodeField.join(' ') : String(rawCodeField ?? '').trim();
      if (!d.code || !matchesIdKind(d.code, spec.codePatternKey)) {
        push('LINT-ID-FORMAT-NO-SKIP', d, d.lineOfKey(spec.codeLabel || spec.codeUsesField || '编号'), `文档编号为空或不符合 ${spec.codePatternKey} 正则：实际=${rawStr || '(空)'}`, { expected: ID_PATTERNS[spec.codePatternKey], actual: rawStr });
      } else if (rawStr && rawStr !== d.code && !d.code.startsWith('ADR-')) {
        push('LINT-ID-FORMAT-NO-SKIP', d, d.lineOfKey(spec.codeLabel || '编号'), `编号字段必须只含规范编号本身（禁止附带层级/说明尾巴）：实际=${rawStr}，规范编号=${d.code}`, { expected: d.code, actual: rawStr });
      }
    }
    for (const t of d.tables) {
      if (t.section && (t.section.includes('变更记录') || t.section.includes('例外登记') || t.section.includes('修订记录'))) continue;
      t.headers.forEach((h, ci) => {
        const hBase = h.replace(/[（(].*$/, '').trim();
        if (!ID_COLUMN_NAMES.has(hBase)) return;
        const expectedKinds = COLUMN_KIND_MAP[hBase] || null;
        const isDefCol = ['编号', '模块编号', '接口编号', '接口项编号', '用例编号', '缺陷编号'].includes(hBase);
        for (const r of t.rows) {
          const cellRaw = String(r.cells[ci] || '').trim();
          if (!cellRaw || cellRaw === '—' || cellRaw === '无') continue;
          if (isPlaceholderText(cellRaw)) continue; // reported by LINT-PLACEHOLDER-ZERO
          const tokens = parseCellIdCandidates(cellRaw);
          const validInCol: string[] = [];
          for (const tok of tokens) {
            if (expectedKinds) {
              const matchedExpected = expectedKinds.find(ek => matchesIdKind(tok, ek));
              if (matchedExpected) { validInCol.push(tok); continue; }
              const startsKnown = kindByPrefix(tok) !== null || expectedKinds.some(ek => tok.startsWith(ek + '-'));
              if (startsKnown || /^[A-Z]{2,6}-/.test(tok)) {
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
          if (isDefCol && validInCol.length === 0 && tokens.length === 0 && hBase === '编号' && (colIndex(t.headers, '预期结果') >= 0 || colIndex(t.headers, '功能需求') >= 0 || colIndex(t.headers, '条件') >= 0)) {
            push('LINT-ID-FORMAT-NO-SKIP', d, r.line, `定义表【编号】列未包含任何合法受控编号：${cellRaw}`);
          }
        }
      });
    }

    // 5. LINT-TEMPLATE-VERSION
    const tv = d.hasFrontmatter
      ? String(d.frontmatter.template_version || '')
      : String(d.fields['模板版本'] || '');
    if (tv !== META.templateVersion) {
      push('LINT-TEMPLATE-VERSION', d, d.lineOfKey('模板版本'), `模板版本不符：期望 ${META.templateVersion}，实际 ${tv || '(缺失)'}（旧模板文档请先运行 sdlc-gate migrate <file> 迁移）`, { expected: META.templateVersion, actual: tv });
    }

    // 6. LINT-SECTIONS-EXACT
    if (JSON.stringify(d.h2Titles) !== JSON.stringify(spec.h2)) {
      let mismatchLine = 1;
      const maxLen = Math.max(d.h2Titles.length, spec.h2.length);
      for (let i = 0; i < maxLen; i++) {
        if (d.h2Titles[i] !== spec.h2[i]) {
          const sec = d.h2[i];
          mismatchLine = sec ? sec.startLine : 1;
          push('LINT-SECTIONS-EXACT', d, mismatchLine, `H2 章节与 v2.0 模板不精确一致（第 ${i + 1} 个二级标题）：期望="${spec.h2[i] || '(无)'}"，实际="${d.h2Titles[i] || '(缺失)'}"；完整期望序列=${JSON.stringify(spec.h2)}`, { expected: spec.h2.join(' | '), actual: d.h2Titles.join(' | ') });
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

    // 7. LINT-TABLE-ALL-NOT-FIRST
    for (const ts of spec.tables) {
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
        push('LINT-TABLE-ALL-NOT-FIRST', d, secNode.startLine, `章节【${ts.section}】未找到符合契约列结构的表格（需含 ${ts.columns.join('、')}）`, { expected: ts.columns.join('、'), actual: '' });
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
          }
        }
        if (ki >= 0 && ts.kind !== 'openq') {
          for (const r of t.rows) {
            const hasAny = r.cells.some(c => c.trim() && c.trim() !== '—');
            if (!hasAny) continue;
            const kv = (r.cells[ki] || '').trim();
            if (!kv || kv === '—') {
              push('LINT-TABLE-ALL-NOT-FIRST', d, r.line, `表【${ts.anchor}】非空行的主键列【keyCol】为空或 —`.replace('keyCol', keyCol));
            }
          }
        }
      }
    }

    // 8. LINT-PLACEHOLDER-ZERO
    if (d.status !== 'deprecated') {
      const seenOffsets = new Set<string>();
      const checkStr = (str: string, line: number, col: number, baseOffsetLine: number, isFirstLine: boolean) => {
        // Angle brackets excluding whitelisted HTML tags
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
          const before = str.slice(0, m.index || 0);
          const ls = before.split('\n');
          const ln = isFirstLine ? (baseOffsetLine + ls.length - 1) : (line + ls.length - 1);
          const cc = ls.length === 1 ? col + m.index! : ls[ls.length - 1].length + 1;
          const k = `${ln}:${cc}:${m[0]}`;
          if (!seenOffsets.has(k)) {
            seenOffsets.add(k);
            push('LINT-PLACEHOLDER-ZERO', d, ln, `发现下划线空白占位符 ${m[0]}`, { expected: '具体已填写值', actual: m[0], column: cc });
          }
        }
      };
      // frontmatter strings scanned line-by-line below (exact physical line/column positions)
      // compute frontmatter line start map roughly by scanning raw lines before second '---'
      if (d.hasFrontmatter) {
        const rawLines = d.raw.split('\n');
        const fmEnd = rawLines.findIndex((l, i) => i > 0 && l.trim() === '---');
        // Map specific string to nearest frontmatter line for accurate line number
        for (const lineNo in rawLines.slice(0, fmEnd > 0 ? fmEnd : 0).reduce((acc: Record<number, boolean>, _, i) => { acc[i] = true; return acc; }, {})) {
          const textLine = rawLines[Number(lineNo)];
          checkStr(textLine, Number(lineNo) + 1, 1, Number(lineNo) + 1, true);
        }
      }
      // body AST text/inlineCode/code nodes (html comments excluded; archive blocks excluded)
      for (const tn of d.parsed.texts) {
        checkStr(tn.text, tn.line, tn.kind === 'inlineCode' ? tn.col + 1 : tn.col, tn.line, true);
      }
    }

    // 9. LINT-AC-TESTABLE (FEAT)
    if (d.type === 'FEAT' && d.status !== 'deprecated') {
      const acTables = d.tables.filter(t => colIndex(t.headers, '预期结果') >= 0 && colIndex(t.headers, '编号') >= 0 && colIndex(t.headers, '对应 FR') >= 0);
      const coveredFr = new Set<string>();
      for (const t of acTables) {
        const ni = colIndex(t.headers, '编号');
        const fri = colIndex(t.headers, '对应 FR');
        const pi = colAny(t.headers, ['前提', '前置条件']);
        const oi = colIndex(t.headers, '操作');
        const ei = colIndex(t.headers, '预期结果');
        for (const r of nonAllDashRows(t)) {
          if (pi >= 0 && isBlankOrDashLocal(r.cells[pi])) push('LINT-AC-TESTABLE', d, r.line, `AC 行【${r.cells[ni]}】前提/前置条件为空`);
          if (oi >= 0 && isBlankOrDashLocal(r.cells[oi])) push('LINT-AC-TESTABLE', d, r.line, `AC 行【${r.cells[ni]}】操作为空`);
          const expVal = ei >= 0 ? (r.cells[ei] || '').trim() : '';
          if (ei >= 0 && isBlankOrDashLocal(expVal)) {
            push('LINT-AC-TESTABLE', d, r.line, `AC 行【${r.cells[ni]}】预期结果为空`);
          } else if (ei >= 0) {
            // 中文定语搭配消歧（下游 riccon-rbac 迁移实测发现的误报治理）：
            // “正确密码/正确口令/正确密钥”中“正确”修饰凭据名词，“正常运行时间/时长/非正常运行”是 SLA 与运行模式术语，
            // 均非模糊谓词；先剥离这些确定搭配再扫描 fuzzyWords，绝不豁免“操作正确/结果正常/符合预期”等真模糊表述。
            const expScanText = expVal.replace(/正确(?:的)?(?:密码|口令|密钥|令牌|证书|验证码)|正常(?:运行)?(?:时间|时长)|非正常运行/g, '');
            for (const w of FUZZY_WORDS) {
              if (expScanText.includes(w)) {
                push('LINT-AC-TESTABLE', d, r.line, `AC【${r.cells[ni]}】预期结果包含模糊词“${w}”（须写可观察断言：具体状态码、字段值、错误码或状态变化）`, { expected: '具体可观测预期（HTTP状态码/错误码/字段值）', actual: expVal });
              }
            }
          }
          const frCell = (r.cells[fri] || '').replace(/`/g, '');
          const frTokens = (frCell.match(/FR-[A-Za-z0-9-]+/g) || []).map(t => t.replace(/-$/, ''));
          const canonicalFrs = frTokens.filter(t => matchesIdKind(t, 'FR'));
          if (canonicalFrs.length === 0) {
            push('LINT-AC-TESTABLE', d, r.line, `AC【${r.cells[ni]}】的“对应 FR”列未声明任何合法格式的 FR 编号：实际=${frCell || '(空)'}`);
          }
          for (const frId of canonicalFrs) {
            const defs = (ctx.rowDefs.get(frId) || []).filter(o => o.kind === 'FR' && o.doc.absPath === d.absPath);
            if (defs.length === 0) {
              push('LINT-AC-TESTABLE', d, r.line, `AC【${r.cells[ni]}】引用的 ${frId} 未定义在本特性 §4 FR 表中（不存在或跨特性悬空引用）`);
            } else {
              coveredFr.add(frId);
            }
          }
        }
      }
      const ownFrs = Array.from(new Set(
        Array.from(ctx.rowDefs.entries()).flatMap(([id, occ]) => occ.filter(o => o.kind === 'FR' && o.doc.absPath === d.absPath).map(() => id))
      ));
      for (const frId of ownFrs) {
        if (!coveredFr.has(frId)) {
          push('LINT-AC-TESTABLE', d, 1, `FR【${frId}】未被本特性任何 AC 覆盖（必须至少有一条非孤立 AC 覆盖每条 FR）`);
        }
      }
    }

    // 10. LINT-REVIEW-INDEPENDENCE
    if (spec.isReviewType) {
      if (!['independent', 'self-review'].includes(d.reviewMode)) {
        push('LINT-REVIEW-INDEPENDENCE', d, d.lineOfKey('评审模式'), `评审模式必须为 independent 或 self-review，实际=${d.reviewMode}`);
      }
      if (d.reviewMode === 'independent') {
        const reviewerClean = String(d.fields['评审人'] || '').replace(/\s*\(.*\)\s*/g, '').trim();
        const targetCode = String(d.fields['目标文档编号'] || '').trim();
        const targetList = ctx.docsByCode.get(targetCode) || [];
        const targetAuthor = targetList[0]?.author || '';
        if (!reviewerClean || ['作者', '作者本人', 'self', 'SELF'].includes(reviewerClean) || (targetAuthor && (reviewerClean === targetAuthor || targetAuthor.includes(`(${reviewerClean})`)))) {
          push('LINT-REVIEW-INDEPENDENCE', d, d.lineOfKey('评审人'), `independent 评审的评审人（${reviewerClean || '空'}）不能与目标文档作者（${targetAuthor || '未知'}）相同，也不能填“作者本人/self”`);
        }
      }
    } else if (spec.requiresApprovalSignature && d.status === 'effective') {
      if (d.reviewMode !== 'independent') {
        push('LINT-REVIEW-INDEPENDENCE', d, d.lineOfKey('评审模式'), `已生效文档必须经 independent 独立评审（review_mode=independent），实际=${d.reviewMode}；self-review 报告不得作为生效依据`);
      }
    }

    // 11. LINT-SIGNER-HUMAN & 12. LINT-APPROVAL-STATE & approval gates
    if (spec.hasReview) {
      if (d.signoffText && d.signoffText !== '待评审') {
        if (!d.signoff) {
          push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `评审/确认 格式非法（禁止裸“通过”或枚举斜杠写法，必须为“姓名 YYYY-MM-DD 通过/有条件通过/不通过”或“待评审”）：实际=${d.signoffText}`, { expected: '张三 2026-12-23 通过（或 待评审）', actual: d.signoffText });
        } else {
          const s = d.signoff;
          if (new RegExp(STATUS.forbiddenSignerCodePattern).test(s.name) || /^[A-Z]{1,5}$/.test(s.name)) {
            push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `评审确认人是角色代码/岗位代号（${s.name}）而非自然人姓名`, { expected: '自然人真实姓名（且在 owners.yaml 注册）', actual: s.name });
          }
          if (!isRealCalendarDate(s.date)) {
            push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `评审确认日期非法：${s.date}`);
          } else {
            const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
            if (s.date > today) push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `评审确认日期晚于当前日期：${s.date} > ${today}`);
          }
          if (strictActorsEnabled(ctx.repoRoot)) {
            // 严格模式：签发/确认人唯一事实源为 .sdlc/actors.yaml 中 active + kind:human + 真实 public_key 的非占位 actor。
            const actors = loadActors(ctx.repoRoot);
            const humans = actors.filter(a => a.active && a.kind === 'human' && Boolean(a.public_key) && !isPlaceholderActor(a));
            if (!humans.length) {
              push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `严格模式需要 .sdlc/actors.yaml 中已登记 public_key 的 kind: human actor 核验签字人【${s.name}】，当前无合格人类 actor（owners.yaml 不再作为严格模式签发依据）`, { expected: '.sdlc/actors.yaml human actor', actual: s.name });
            } else if (!humans.some(a => a.name === s.name || a.id === s.name)) {
              push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `签字人【${s.name}】未在 .sdlc/actors.yaml 注册为带公钥的 kind: human 自然人`, { expected: '.sdlc/actors.yaml human actor name/id', actual: s.name });
            }
          } else if (ctx.ownersFileExists) {
            if (!ctx.owners.some(o => o.name === s.name)) {
              push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `签字人【${s.name}】未在 .sdlc/owners.yaml 注册为自然人`, { expected: '.sdlc/owners.yaml owners[].name', actual: s.name });
            }
          } else if (d.status === 'effective') {
            push('LINT-SIGNER-HUMAN', d, 1, `已生效文档需要 .sdlc/owners.yaml 人员注册表核验签字人身份，但文件不存在（legacy 非严格模式）`);
          }
          const authorBase = d.author.replace(/\s*\(.*\)\s*/g, '').trim();
          if (d.author && (d.author === s.name || authorBase === s.name || d.author.endsWith(`(${s.name})`))) {
            push('LINT-SIGNER-HUMAN', d, d.lineOfKey('评审/确认'), `禁止自签：签字人 ${s.name} 与文档起草人 author=${d.author} 相同`);
          }
        }
      } else if (d.status === 'effective') {
        push('LINT-APPROVAL-STATE', d, d.lineOfKey('评审/确认'), `已生效状态但“评审/确认”仍为待评审（状态与评审结论不一致）`);
      }
    }

    if (spec.requiresApprovalSignature) {
      const openIssues = d.status !== 'deprecated' ? getOpenQuestionIssues({ isExceptionValidFn: (id: string, a: boolean) => isExceptionValid(ctx, id, a) }, d) : [];
      if (d.status === 'effective') {
        const c = d.signoff?.conclusion;
        if (!c || !['通过', '有条件通过'].includes(c)) {
          push('LINT-APPROVAL-STATE', d, d.lineOfKey('评审/确认'), `已生效状态要求评审结论为“通过”或有效“有条件通过”，实际=${c || d.reviewDecision || '待评审'}`);
        }
        if (d.reviewDecision && !['通过', '有条件通过'].includes(d.reviewDecision)) {
          push('LINT-APPROVAL-STATE', d, d.lineOfKey('评审模式'), `已生效状态要求 review.decision 为通过/有条件通过，实际=${d.reviewDecision}`);
        }
        if (c === '有条件通过') {
          const exIds: string[] = Array.isArray(d.frontmatter.exception_ids) ? d.frontmatter.exception_ids.map(String) : [];
          const validEx = exIds.filter(id => isExceptionValid(ctx, id, false).ok);
          if (validEx.length === 0 || validEx.length !== exIds.length) {
            push('LINT-APPROVAL-STATE', d, 1, `有条件通过的文档必须在 frontmatter exception_ids 绑定全部有效未过期例外 ID（当前=${JSON.stringify(exIds)}）`);
          }
        }
        if (openIssues.length > 0) {
          for (const issue of openIssues.slice(0, 10)) push('LINT-APPROVAL-STATE', d, 1, issue);
        }
      } else if (d.status && d.status !== 'deprecated') {
        // Non-effective status must not carry an approval signature block
        if (d.frontmatter.approval && typeof d.frontmatter.approval === 'object' && Object.keys(d.frontmatter.approval).length > 0) {
          push('GATE-INVALID-APPROVAL', d, 1, `文档状态为 ${d.status}（非 effective），但 frontmatter 残留 approval 签名块（草稿/评审中文档不得带生效签名，请使用 migrate 清理）`);
        }
      }

      // Contradictory claim scan outside tables
      const prose = proseTextNodes(d).map(p => p.text).join('\n');
      if (openIssues.length > 0 && /(全部问题已(全部)?(关闭|解决)|所有问题已(全部)?关闭|问题均已关闭|无未关闭的?开放问题)/.test(prose)) {
        push('LINT-APPROVAL-STATE', d, 1, `正文声称“问题已全部关闭”，但开放问题表中仍存在未关闭行（开放问题表与正文声明矛盾）`);
      }

      // GATE-INVALID-APPROVAL & GATE-EFFECTIVE-TAMPERED on effective docs (signed deliverables only; REVIEW has requiresApprovalSignature=false)
      if (d.status === 'effective' && d.spec.requiresApprovalSignature) {
        checkEffectiveApprovalBinding(d, ctx, push);
      }
    }

    // TC/BUG 锁定态防伪造：strict 项目 reviewed/locked 必须存在有效 accepted 评审链 + 终审卡 + 非作者人类签名。
    if ((d.type === 'TC' || d.type === 'BUG') && ['reviewed', 'locked'].includes(String(d.status || '').toLowerCase()) && strictActorsEnabled(ctx.repoRoot)) {
      const chain = validateOrchestratedState({
        repoRoot: ctx.repoRoot, targetRel: d.relPath, targetType: d.type || null, docCode: d.code || null,
        currentHash: computeContentHash(d.raw), allowedStatuses: ['awaiting_human_review'],
        requireCard: true, requireHumanCardSignature: true, docAuthor: d.author,
      });
      if (!chain.ok) {
        push('LINT-APPROVAL-STATE', d, d.lineOfKey(spec.statusLabel || '状态'), `${d.type} 状态为 ${d.status} 锁定，但缺少有效的人类签名终审卡评审链（${chain.rule_id || 'REVIEW-SELF-NOT-INDEPENDENT'}：${chain.message}）；禁止手改状态为 reviewed，须走 review-submit accept → review-card → review-card-payload → review-card-sign`);
      }
    }

    // UPSTREAM-STALE on effective docs
    if (d.status === 'effective' && Array.isArray(d.frontmatter.upstream)) {
      for (const u of d.frontmatter.upstream) {
        if (!u || typeof u.code !== 'string') continue;
        const ups = ctx.docsByCode.get(u.code) || [];
        if (ups.length === 0) continue; // missing ref handled by TRACE-GRAPH-FIELDS-ONLY
        const upDoc = ups[0];
        const curHash = computeContentHash(upDoc.raw);
        if (!docHashEq(curHash, String(u.content_sha256 || ''))) {
          push('UPSTREAM-STALE', d, 1, `上游文档 ${u.code} 已发生实质变更（upstream 快照哈希过期，须重新评审本下游文档）：登记=${u.content_sha256}，当前=${curHash}`);
        }
      }
    }

    // LINT-REVIEW-REPORT on REVIEW docs (when included in lint per spec: REVIEW is in governed roots and checked by lint)
    if (d.type === 'REVIEW') {
      checkReviewReportDoc(d, ctx, push);
    }
  }

  // LINT-GOV-LIVING: check living governance docs (version == last change-record version, ownership state rule text)
  for (const ld of ctx.livingDocs) {
    const headerVer = String(ld.fields['版本'] || '').trim();
    let lastVer = '';
    for (const t of ld.parsed.tables) {
      if (t.section.includes('变更记录') || t.section.includes('修订记录') || t.headers[0] === '版本') {
        if (t.rows.length > 0) lastVer = (t.rows[t.rows.length - 1].cells[0] || '').trim();
      }
    }
    if (headerVer && lastVer && headerVer !== lastVer) {
      out.push(finding('LINT-GOV-LIVING', { relPath: ld.relPath }, 1, `活治理文档【${ld.relPath}】头部版本 ${headerVer} 与变更记录最后版本 ${lastVer} 不一致`));
    }
    if (ld.relPath.endsWith('ownership-matrix.md')) {
      // Strip change-record tables before searching forbidden stale rule statement
      const noTables = ld.raw.replace(/\n##\s+(?:变更记录|修订记录)[\s\S]*?(?=\n##\s|$)/g, '');
      if (noTables.includes('状态变更由写者本人操作')) {
        out.push(finding('LINT-GOV-LIVING', { relPath: ld.relPath }, 1, `ownership-matrix 仍含旧规则“状态变更由写者本人操作”，与 2.0 签发器门禁（人工签发器唯一改状态）冲突`));
      }
    }
  }

  return out;
}

function isBlankOrDashLocal(s: string | undefined): boolean {
  const t = String(s ?? '').trim();
  return t === '' || t === '—' || t === '-' || t === '/';
}

function isWhitelistedHtmlTag(inner: string): boolean {
  const m = inner.trim().match(/^(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s+\/?)?$/);
  if (m) {
    const allow = new Set(['br', 'b', 'i', 'u', 'em', 'strong', 'code', 'sub', 'sup', 'kbd', 'mark', 'small', 'del', 'ins', 'details', 'summary', 'p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
    return allow.has(m[2].toLowerCase());
  }
  if (/^<!--/.test(inner) || /^!/.test(inner)) return true;
  return false;
}

function extractAllMatches(text: string, kind: string): string[] {
  const re = new RegExp(`(?<![A-Za-z0-9-])(${ID_PATTERNS[kind]})(?![A-Za-z0-9-])`, 'g');
  const s = new Set<string>();
  for (const m of text.matchAll(re)) s.add(m[1]);
  return Array.from(s);
}

function isRealCalendarDate(s: string): boolean {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function parseCellIdCandidates(cellRaw: string): string[] {
  const s = cellRaw.replace(/`/g, '').trim();
  const out = new Set<string>();
  // Range expressions BASE~ENDNUM or BASE~BASE2
  const rangeParts = s.split(/[\s、，,;；]+/).filter(Boolean);
  for (const partRaw of rangeParts) {
    let part = partRaw.replace(/^[（(\[]+|[）)\]。:：]+$/g, '');
    if (!part || part === '—' || part === '无' || part === '/') continue;
    // Handle slash-shorthand API-X-001/002
    if (part.includes('/')) {
      const pieces = part.split('/');
      const headMatch = pieces[0].match(/^(.*?)(\d+)$/);
      if (headMatch && pieces.slice(1).every(x => /^\d+$/.test(x))) {
        out.add(pieces[0]);
        for (const tail of pieces.slice(1)) {
          // tail replaces last digits group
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
    // Strip trailing parenthetical notes
    part = part.replace(/（.*?）$/, '').replace(/\(.*?\)$/, '').trim();
    if (part) out.add(part);
  }
  return Array.from(out);
}

function checkEffectiveApprovalBinding(d: Doc, ctx: RepoContext, push: (ruleId: string, d: Doc | string, line: number, msg: string, extra?: any) => void) {
  const ap = d.frontmatter.approval;
  const reviewRel = d.frontmatter.review?.report ? String(d.frontmatter.review.report) : '';
  if (!ap || typeof ap !== 'object' || Array.isArray(ap)) {
    push('GATE-INVALID-APPROVAL', d, 1, `已生效（effective）文档缺少 frontmatter.approval 签名块（不可手工把 status 写成已生效绕过签发器）`);
    return;
  }
  if (typeof ap.content_sha256 !== 'string' || !/^(sha256:)?[0-9a-f]{64}$/i.test(ap.content_sha256)) {
    push('GATE-INVALID-APPROVAL', d, 1, 'approval.content_sha256 缺失或不是合法的 sha256:<64hex>');
  } else {
    const cur = computeContentHash(d.raw);
    if (!docHashEq(cur, ap.content_sha256)) {
      push('GATE-EFFECTIVE-TAMPERED', d, 1, `已生效文档正文/元数据与签发时 content_sha256 不一致（生效后篡改）：签名=${ap.content_sha256}，当前=${cur}`, { expected: ap.content_sha256, actual: cur });
    }
  }
  for (const k of ['signer', 'signer_id', 'signer_name', 'signed_at', 'review_mode', 'review_decision', 'review_report_sha256']) {
    if (typeof ap[k] !== 'string' || !ap[k].trim()) {
      push('GATE-INVALID-APPROVAL', d, 1, `approval.${k} 缺失或非字符串`);
    }
  }
  if (ap.review_mode && ap.review_mode !== 'independent') {
    push('GATE-INVALID-APPROVAL', d, 1, `approval.review_mode 必须为 independent，实际=${ap.review_mode}`);
  }
  if (ap.review_decision && !['通过', '有条件通过'].includes(ap.review_decision)) {
    push('GATE-INVALID-APPROVAL', d, 1, `approval.review_decision 必须为通过或有条件通过，实际=${ap.review_decision}`);
  }
  if (d.signoff && ap.signer_name && (d.signoff.name !== ap.signer_name || d.signoff.conclusion !== ap.review_decision)) {
    push('GATE-INVALID-APPROVAL', d, d.lineOfKey('评审/确认'), `评审/确认 与 approval 块中的签字人/结论不一致`);
  }
  if (!reviewRel) {
    push('GATE-INVALID-APPROVAL', d, 1, '缺少评审报告绑定（frontmatter review.report 为空）');
  } else {
    const abs = path.resolve(ctx.repoRoot, reviewRel);
    const relToRoot = path.relative(path.resolve(ctx.repoRoot), abs).replace(/\\/g, '/');
    if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
      push('GATE-INVALID-APPROVAL', d, 1, `绑定的评审报告路径越出项目仓库：${reviewRel}`);
      return;
    }
    const raw = ctx.readFile(abs);
    if (raw == null) {
      push('GATE-INVALID-APPROVAL', d, 1, `绑定的评审报告文件不存在：${reviewRel}`);
    } else {
      const expectedFileHash = String(d.frontmatter.review?.report_sha256 || '');
      const curFileHash = computeFileBytesHash(raw);
      if (!expectedFileHash || !docHashEq(curFileHash, expectedFileHash)) {
        push('GATE-INVALID-APPROVAL', d, 1, `评审报告文件哈希与 review.report_sha256 不一致（报告在签发后被修改）：期望=${expectedFileHash}，当前=${curFileHash}`);
      }
      const rDoc = parseDocFromRaw(abs, raw, ctx.repoRoot, false);
      if (rDoc.type !== 'REVIEW') {
        push('GATE-INVALID-APPROVAL', d, 1, `绑定的报告不是 REVIEW 类型（路径=${reviewRel}，识别类型=${rDoc.type}）`);
      } else {
        const reportTargetCode = String(rDoc.fields['目标文档编号'] || rDoc.frontmatter['目标文档编号'] || '').trim();
        if (!reportTargetCode || reportTargetCode !== d.code) {
          push('GATE-INVALID-APPROVAL', d, 1, `绑定评审报告的目标文档编号（${reportTargetCode || '(空)'}）与生效文档编号（${d.code || '(空)'}）不一致`);
        }
        const targetSha = String(rDoc.frontmatter.reviewed_target_sha256 || '');
        if (!targetSha || !docHashEq(targetSha, String(ap.content_sha256 || ''))) {
          push('GATE-INVALID-APPROVAL', d, 1, `评审报告的 reviewed_target_sha256 与 approval.content_sha256 不匹配：报告=${targetSha}，签名=${ap.content_sha256}`);
        }
        if (rDoc.reviewMode !== 'independent') {
          push('GATE-INVALID-APPROVAL', d, 1, `绑定评审报告 review_mode=${rDoc.reviewMode}，非 independent 报告不得作为生效依据`);
        }
        if (rDoc.reviewDecision && !['通过', '有条件通过'].includes(rDoc.reviewDecision)) {
          push('GATE-INVALID-APPROVAL', d, 1, `绑定评审报告结论为 ${rDoc.reviewDecision}，非通过/有条件通过`);
        }
        const m = raw.match(/<!--\s*sdlc-review-result\s*\n([\s\S]*?)\n-->/);
        let embedded: any = null;
        if (m) { try { embedded = JSON.parse(m[1]); } catch { embedded = null; } }
        if (!embedded) {
          push('GATE-INVALID-APPROVAL', d, 1, `绑定评审报告缺少可解析的 sdlc-review-result 嵌入判定块：${reviewRel}`);
        } else {
          if (String(embedded.target_code || '') !== d.code) {
            push('GATE-INVALID-APPROVAL', d, 1, `绑定评审报告嵌入结果 target_code（${embedded.target_code || '(空)'}）与生效文档编号（${d.code || '(空)'}）不一致`);
          }
          if (String(embedded.review_mode || '') !== String(rDoc.reviewMode || '')) {
            push('GATE-INVALID-APPROVAL', d, 1, `绑定评审报告嵌入结果 review_mode（${embedded.review_mode || '(空)'}）与 frontmatter review_mode（${rDoc.reviewMode || '(空)'}）不一致`);
          }
          if (!docHashEq(String(embedded.target_content_sha256 || ''), targetSha)) {
            push('GATE-INVALID-APPROVAL', d, 1, '绑定评审报告嵌入结果 target_content_sha256 与 reviewed_target_sha256 不一致');
          }
        }
      }
    }
  }
}

function checkReviewReportDoc(d: Doc, ctx: RepoContext, push: (ruleId: string, d: Doc | string, line: number, msg: string, extra?: any) => void) {
  if (!['待评审', '通过', '有条件通过', '不通过'].includes(d.reviewDecision)) {
    push('LINT-REVIEW-REPORT', d, d.lineOfKey('评审结论'), `评审结论必须是 待评审/通过/有条件通过/不通过，实际=${d.reviewDecision}`);
  }
  const reviewer = String(d.fields['评审人'] || '').trim();
  if (!reviewer || isPlaceholderText(reviewer) || new RegExp(STATUS.forbiddenSignerCodePattern).test(reviewer)) {
    push('LINT-REVIEW-REPORT', d, d.lineOfKey('评审人'), `评审人字段缺失或填了角色代码/占位符：实际=${reviewer || '(空)'}`);
  }
  const rev = reviewer.replace(/\s*\(.*\)\s*/g, '').trim();
  if (d.reviewMode === 'self-review') {
    // self-review reports are honest records and cannot serve as approval evidence (checked on target)
  }
  if (d.reviewDecision !== '待评审') {
    const sha = String(d.frontmatter.reviewed_target_sha256 || '');
    if (!/^(sha256:)?[0-9a-f]{64}$/i.test(sha)) {
      push('LINT-REVIEW-REPORT', d, 1, `评审结论为 ${d.reviewDecision} 时 reviewed_target_sha256 必须为合法 SHA256 值，实际=${sha || '(空)'}`);
    }
  }
  const targetField = String(d.fields['目标文档编号'] || '').trim();
  if (!targetField || targetField === '—') {
    push('LINT-REVIEW-REPORT', d, d.lineOfKey('目标文档编号'), 'REVIEW 报告必须填写非空 目标文档编号');
  }

  // Embedded Critic JSON consistency check
  const m = d.raw.match(/<!--\s*sdlc-review-result\s*\n([\s\S]*?)\n-->/);
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const shapeErrs = validateReviewResultShape(data);
      if (shapeErrs.length > 0) {
        push('LINT-REVIEW-REPORT', d, 1, `内嵌 sdlc-review-result JSON 不符合原子 Schema：${shapeErrs.join('; ')}`);
      } else {
        const computed = computeVerdictFromItems(data.items, (id: string) => isExceptionValid(ctx, id, false).ok);
        if (data.verdict_summary !== computed.verdict_summary) {
          push('LINT-REVIEW-REPORT', d, 1, `内嵌 verdict_summary=${data.verdict_summary} 与脚本按 items 重算结果 ${computed.verdict_summary} 不一致（禁止手改 verdict_summary）`);
        }
        if (d.reviewDecision !== computed.review_decision) {
          push('LINT-REVIEW-REPORT', d, d.lineOfKey('评审结论'), `评审结论 ${d.reviewDecision} 与内嵌原子判定脚本计算结果 ${computed.review_decision} 不一致`);
        }
        if (targetField && data.target_code !== targetField) {
          push('LINT-REVIEW-REPORT', d, 1, `内嵌 JSON target_code=${data.target_code} 与报告目标文档编号=${targetField} 不一致`);
        }
        if (d.frontmatter.reviewed_target_sha256 && !docHashEq(String(d.frontmatter.reviewed_target_sha256), String(data.target_content_sha256))) {
          push('LINT-REVIEW-REPORT', d, 1, '内嵌 JSON target_content_sha256 与报告 reviewed_target_sha256 不一致');
        }
        if (data.review_mode && data.review_mode !== d.reviewMode) {
          push('LINT-REVIEW-REPORT', d, 1, `内嵌 JSON review_mode=${data.review_mode} 与报告评审模式=${d.reviewMode} 不一致`);
        }
      }
    } catch (e: any) {
      push('LINT-REVIEW-REPORT', d, 1, `内嵌 sdlc-review-result JSON 解析失败：${e.message}`);
    }
  }

  // Findings tables in §3
  for (const t of d.tables) {
    const fi = colIndex(t.headers, '发现');
    const di = colAny(t.headers, ['处置', '处置方式']);
    if (fi < 0 || di < 0) continue;
    const si = colAny(t.headers, ['严重级别', '级别']);
    const ei = colAny(t.headers, ['关闭证据', '证据']);
    for (const r of nonAllDashRows(t)) {
      const findingText = (r.cells[fi] || '').trim();
      if (!findingText || findingText === '无' || isPlaceholderText(findingText)) continue;
      const disp = (r.cells[di] || '').trim();
      if (!['accept', 'fix', 'reject', 'defer'].includes(disp)) {
        push('LINT-REVIEW-REPORT', d, r.line, `发现项【${findingText.slice(0, 30)}】的处置列非法：实际=${disp}（只能单选 accept/fix/reject/defer，禁止保留模板斜杠枚举）`, { expected: 'accept|fix|reject|defer', actual: disp });
      }
      const closedOk = (disp === 'fix' || disp === 'reject') && (ei < 0 || ((r.cells[ei] || '').trim() !== '' && (r.cells[ei] || '').trim() !== '—' && !isPlaceholderText(r.cells[ei])));
      if (d.reviewDecision === '通过' && !closedOk) {
        push('LINT-REVIEW-REPORT', d, r.line, `评审结论为“通过”，但存在未以 fix/reject + 非空关闭证据关闭的发现项：${findingText.slice(0, 30)}`);
      }
      if (d.reviewDecision === '有条件通过' && !closedOk) {
        const exMatch = String(ei >= 0 ? r.cells[ei] : '').match(/EX-\d{4}-\d{3}/);
        if (disp !== 'defer' || !exMatch || !isExceptionValid(ctx, exMatch[0], false).ok) {
          push('LINT-REVIEW-REPORT', d, r.line, `评审结论为“有条件通过”，但未关闭发现项必须有 defer 处置 + 有效 EX 例外编号：${findingText.slice(0, 30)}`);
        }
      }
      if (d.reviewDecision === '通过' && si >= 0) {
        const sev = (r.cells[si] || '').trim();
        if (sev === 'P0' && !closedOk) push('LINT-REVIEW-REPORT', d, r.line, `存在未关闭 P0 问题仍给出通过结论：${findingText.slice(0, 30)}`);
      }
    }
  }

  // §5 gate checks table
  if (d.reviewDecision === '通过' || d.reviewDecision === '有条件通过') {
    for (const t of d.tables) {
      const gi = colIndex(t.headers, '门禁项');
      if (gi < 0) continue;
      const runI = colIndex(t.headers, '是否执行');
      const concI = colIndex(t.headers, '结论');
      const evI = colIndex(t.headers, '证据');
      for (const r of nonAllDashRows(t)) {
        if ((r.cells[gi] || '').trim() === '—') continue;
        const runV = runI >= 0 ? (r.cells[runI] || '').trim() : '';
        const concV = concI >= 0 ? (r.cells[concI] || '').trim() : '';
        const evV = evI >= 0 ? (r.cells[evI] || '').trim() : '';
        if (runV !== '是' || concV !== '通过' || !evV || evV === '—' || isPlaceholderText(evV)) {
          push('LINT-REVIEW-REPORT', d, r.line, `评审结论为 ${d.reviewDecision}，但 §5 门禁核对【${r.cells[gi]}】未满足 是否执行=是、结论=通过、证据非空`);
        }
      }
    }
  }
}
