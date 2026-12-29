import fs from 'node:fs';
import path from 'node:path';
import { colIndex, expandRangeTokens, extractIds, kindByPrefix, MATRIX_CONTRACT, matchesIdKind } from '../contracts';
import { Doc, MatrixView, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { colAny, isPlaceholderText, nonAllDashRows } from '../rule-utils';
import { loadReviewPolicy } from '../review-policy';

export interface TraceOptions {
  junit?: string;
  docs?: Doc[];
  explicitPathsGiven?: boolean;
}

const MATRIX_INDEX_COLS = ['清单范围', '矩阵路径', '类型', '特性数', '状态', '最近更新'];
const MATRIX_INDEX_STATUSES = ['未开始', '进行中', '已完成', '阻塞'];
const MATRIX_INDEX_ANCHOR = 'traceability-index';

function normalizeMatrixPathCell(v: unknown): string {
  return String(v ?? '').replace(/`/g, '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function parseMatrixNonNegInt(v: unknown): number | null {
  const s = String(v ?? '').replace(/`/g, '').trim();
  if (!/^\d+$/.test(s)) return null;
  return Number(s);
}

function parseXmlTagAttrs(attrRaw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(attrRaw || ''))) !== null) {
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : '');
    attrs[m[1].toLowerCase()] = decodeXml(val);
  }
  return attrs;
}

function localNameOf(qname: string): string {
  const s = String(qname || '');
  return s.slice(s.lastIndexOf(':') + 1).toLowerCase();
}

export interface XmlToken {
  kind: 'open' | 'selfclose' | 'close';
  name: string;
  localName: string;
  attrsRaw: string;
  attrs: Record<string, string>;
  start: number;
  end: number;
}

export interface XmlScanResult {
  ok: boolean;
  reason?: string;
  tokens: XmlToken[];
  rootName?: string;
}

function validateXmlAttrs(attrsRaw: string, tagPos: number): { ok: boolean; reason?: string } {
  let j = 0;
  const s = attrsRaw;
  while (j < s.length) {
    while (j < s.length && /\s/.test(s[j])) j++;
    if (j >= s.length) break;
    const am = /^([A-Za-z_:][A-Za-z0-9_.:-]*)/.exec(s.slice(j));
    if (!am) return { ok: false, reason: `XML 属性无法解析（位置 ${tagPos} 附近）` };
    j += am[0].length;
    while (j < s.length && /\s/.test(s[j])) j++;
    if (s[j] !== '=') return { ok: false, reason: `XML 属性缺少 =（位置 ${tagPos} 附近）` };
    j++;
    while (j < s.length && /\s/.test(s[j])) j++;
    const q = s[j];
    if (q !== '"' && q !== "'") return { ok: false, reason: `XML 属性值必须加引号（位置 ${tagPos} 附近）` };
    const endQ = s.indexOf(q, j + 1);
    if (endQ < 0) return { ok: false, reason: `XML 属性值引号未闭合（位置 ${tagPos} 附近）` };
    const val = s.slice(j + 1, endQ);
    if (/<!--|<!\[CDATA\[|<!DOCTYPE|<\?/i.test(val)) {
      return { ok: false, reason: `XML 属性值不得包含注释/CDATA/PI/DOCTYPE（位置 ${tagPos} 附近）` };
    }
    j = endQ + 1;
  }
  return { ok: true };
}

function scanDoctype(xml: string, start: number): { ok: boolean; end: number; reason?: string } {
  const n = xml.length;
  let i = start + '<!DOCTYPE'.length;
  if (!/\s/.test(xml[i] || '')) return { ok: false, end: start, reason: `DOCTYPE 声明缺少空白（位置 ${start} 附近）` };
  let quote: string | null = null;
  let subsetDepth = 0;
  let subsetSeen = false;
  let nameSeen = false;
  while (i < n) {
    const ch = xml[i];
    if (quote) {
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (subsetDepth > 0) {
      if (ch === '[') { subsetDepth++; i++; continue; }
      if (ch === ']') {
        subsetDepth--;
        i++;
        if (subsetDepth === 0) subsetSeen = true;
        continue;
      }
      if (ch === '<') {
        if (xml.startsWith('<!--', i)) {
          const end = xml.indexOf('-->', i + 4);
          if (end < 0) return { ok: false, end: start, reason: `DOCTYPE 内注释未闭合（位置 ${i} 附近）` };
          i = end + 3;
          continue;
        }
        if (xml.startsWith('<?', i)) {
          const end = xml.indexOf('?>', i + 2);
          if (end < 0) return { ok: false, end: start, reason: `DOCTYPE 内处理指令未闭合（位置 ${i} 附近）` };
          i = end + 2;
          continue;
        }
        if (xml.startsWith('<!', i)) {
          let j = i + 2;
          let q: string | null = null;
          let innerDepth = 0;
          let found = false;
          while (j < n) {
            const c = xml[j];
            if (q) { if (c === q) q = null; j++; continue; }
            if (c === '"' || c === "'") { q = c; j++; continue; }
            if (c === '<') return { ok: false, end: start, reason: `DOCTYPE 内部声明包含非法 '<'（位置 ${j} 附近）` };
            if (c === '[') { innerDepth++; j++; continue; }
            if (c === ']') {
              if (innerDepth === 0) return { ok: false, end: start, reason: `DOCTYPE 内部声明括号不平衡（位置 ${j} 附近）` };
              innerDepth--;
              j++;
              continue;
            }
            if (c === '>' && innerDepth === 0) { found = true; j++; break; }
            j++;
          }
          if (!found) return { ok: false, end: start, reason: `DOCTYPE 内部声明未闭合（位置 ${i} 附近）` };
          i = j;
          continue;
        }
        return { ok: false, end: start, reason: `DOCTYPE 内部子集包含非法 '<'（位置 ${i} 附近）` };
      }
      i++;
      continue;
    }
    if (subsetSeen) {
      if (ch === '>') return { ok: true, end: i + 1 };
      if (!/\s/.test(ch)) return { ok: false, end: start, reason: `DOCTYPE 内部子集之后存在非法字符（位置 ${i} 附近）` };
      i++;
      continue;
    }
    if (!nameSeen) {
      if (/\s/.test(ch)) { i++; continue; }
      const nm = /^([A-Za-z_:][A-Za-z0-9_.:-]*)/.exec(xml.slice(i));
      if (!nm) return { ok: false, end: start, reason: `DOCTYPE 缺少合法根元素名（位置 ${i} 附近）` };
      nameSeen = true;
      i += nm[0].length;
      continue;
    }
    if (ch === '[') {
      if (subsetSeen) return { ok: false, end: start, reason: `DOCTYPE 内部子集重复（位置 ${i} 附近）` };
      subsetDepth = 1;
      i++;
      continue;
    }
    if (ch === ']') return { ok: false, end: start, reason: `DOCTYPE 出现多余 ']'（位置 ${i} 附近）` };
    if (ch === '<') return { ok: false, end: start, reason: `DOCTYPE 内出现非法 '<'（位置 ${i} 附近）` };
    if (ch === '>') return { ok: true, end: i + 1 };
    i++;
  }
  return { ok: false, end: start, reason: `DOCTYPE 未闭合（位置 ${start} 附近）` };
}

export function scanXmlDocument(xmlRaw: string): XmlScanResult {
  const xml = String(xmlRaw || '').replace(/^\uFEFF/, '');
  const tokens: XmlToken[] = [];
  if (!xml.trim()) return { ok: false, reason: 'XML 为空', tokens };
  if (!/<[A-Za-z_]/.test(xml)) return { ok: false, reason: '不是 XML 文本（未发现标签）', tokens };
  const stack: string[] = [];
  let rootName = '';
  let rootStarted = false;
  let rootClosed = false;
  let seenDoctype = false;
  let i = 0;
  const n = xml.length;
  const fail = (reason: string): XmlScanResult => ({ ok: false, reason, tokens, rootName });
  while (i < n) {
    if (xml[i] !== '<') {
      const nextLt = xml.indexOf('<', i);
      const chunk = nextLt < 0 ? xml.slice(i) : xml.slice(i, nextLt);
      if (stack.length === 0 && chunk.trim()) {
        return fail(rootStarted ? 'XML 根元素之后存在多余内容' : 'XML 根元素之前存在非法文本');
      }
      if (nextLt < 0) break;
      i = nextLt;
    }
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      if (end < 0) return fail(`XML 注释未闭合（位置 ${i} 附近）`);
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', i)) {
      if (stack.length === 0) return fail(`CDATA 仅允许出现在根元素内部（位置 ${i} 附近）`);
      const end = xml.indexOf(']]>', i + 9);
      if (end < 0) return fail(`XML CDATA 未闭合（位置 ${i} 附近）`);
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i + 2);
      if (end < 0) return fail(`XML 处理指令未闭合（位置 ${i} 附近）`);
      i = end + 2;
      continue;
    }
    if (xml.startsWith('<!DOCTYPE', i)) {
      if (stack.length > 0) return fail(`DOCTYPE 仅允许出现在根元素之前的 prolog（位置 ${i} 附近）`);
      if (rootStarted || rootClosed) return fail(`DOCTYPE 仅允许出现在根元素之前（位置 ${i} 附近）`);
      if (seenDoctype) return fail(`XML DOCTYPE 重复声明（位置 ${i} 附近）`);
      const doc = scanDoctype(xml, i);
      if (!doc.ok) return fail(doc.reason || 'DOCTYPE 声明非法');
      seenDoctype = true;
      i = doc.end;
      continue;
    }
    if (xml.startsWith('<!', i)) return fail(`XML 声明无法解析（位置 ${i} 附近）`);
    if (xml[i + 1] === '/') {
      if (rootClosed) return fail(`XML 根元素之后存在多余标签（位置 ${i} 附近）`);
      const cm = /^<\/([A-Za-z_:][A-Za-z0-9_.:-]*)\s*>/.exec(xml.slice(i));
      if (!cm) return fail(`XML 标签无法解析（位置 ${i} 附近）`);
      const name = cm[1];
      if (!stack.length) return fail(`XML 标签不匹配：</${name}>`);
      if (stack[stack.length - 1] !== name) return fail(`XML 标签不匹配：</${name}>`);
      stack.pop();
      tokens.push({ kind: 'close', name, localName: localNameOf(name), attrsRaw: '', attrs: {}, start: i, end: i + cm[0].length });
      i += cm[0].length;
      if (!stack.length) rootClosed = true;
      continue;
    }
    if (rootClosed) return fail(`XML 根元素之后存在多余标签（位置 ${i} 附近）`);
    const om = /^<([A-Za-z_:][A-Za-z0-9_.:-]*)/.exec(xml.slice(i));
    if (!om) return fail(`XML 标签无法解析（位置 ${i} 附近）`);
    const name = om[1];
    const end = findTagEnd(xml, i);
    if (end < 0) return fail(`XML 标签未闭合或包含非法标记（位置 ${i} 附近）`);
    const inner = xml.slice(i + om[0].length, end);
    if (/<!--|<!\[CDATA\[|<!DOCTYPE|<\?/i.test(name) || /<!--|<!\[CDATA\[|<!DOCTYPE|<\?/i.test(inner)) {
      return fail(`XML 标签内不得包含注释/CDATA/PI/DOCTYPE（位置 ${i} 附近）`);
    }
    const selfClosing = /\/\s*$/.test(inner);
    const attrsRaw = selfClosing ? inner.replace(/\/\s*$/, '') : inner;
    const attrCheck = validateXmlAttrs(attrsRaw, i);
    if (!attrCheck.ok) return fail(attrCheck.reason || `XML 属性非法（位置 ${i} 附近）`);
    const attrs = parseXmlTagAttrs(attrsRaw);
    if (!rootStarted) {
      rootStarted = true;
      rootName = name;
      if (!/^(testsuite|testsuites)$/.test(rootName)) return fail('XML 根元素必须为 testsuite 或 testsuites');
    }
    tokens.push({ kind: selfClosing ? 'selfclose' : 'open', name, localName: localNameOf(name), attrsRaw, attrs, start: i, end: end + 1 });
    if (selfClosing) {
      if (!stack.length) rootClosed = true;
    } else {
      stack.push(name);
    }
    i = end + 1;
  }
  if (stack.length) return fail(`XML 标签未闭合：<${stack[stack.length - 1]}>`);
  if (!rootStarted || !rootName) return fail('XML 根元素必须为 testsuite 或 testsuites');
  if (!rootClosed) return fail('XML 未正常闭合根元素');
  return { ok: true, tokens, rootName };
}

export function junitBadTags(xmlRaw: string): string[] {
  const out = new Set<string>();
  for (const tok of scanXmlDocument(xmlRaw).tokens) {
    if (tok.kind === 'close') continue;
    if (tok.localName === 'failure' || tok.localName === 'error' || tok.localName === 'skipped') out.add(tok.localName);
  }
  return Array.from(out);
}

function findTagEnd(xml: string, start: number): number {
  let quote: string | null = null;
  for (let i = start + 1; i < xml.length; i++) {
    const ch = xml[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    } else if (ch === '<') {
      return -1;
    }
  }
  return -1;
}

export interface JUnitCase {
  name: string;
  classname: string;
  passed: boolean;
  suiteNames: string[];
  rawBlock: string;
}

function decodeXml(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export function parseJUnitXml(xmlRaw: string): JUnitCase[] {
  const scan = scanXmlDocument(xmlRaw);
  if (!scan.ok) return [];
  const xml = String(xmlRaw || '').replace(/^\uFEFF/, '');
  const cases: JUnitCase[] = [];
  const suiteStack: Array<{ name: string; attrs: Record<string, string> }> = [];
  const openCases: Array<{ caseObj: JUnitCase; start: number }> = [];
  for (const tok of scan.tokens) {
    if (tok.kind === 'close') {
      if (tok.localName === 'testsuite') {
        if (suiteStack.length) suiteStack.pop();
      } else if (tok.localName === 'testcase') {
        const top = openCases.pop();
        if (top) top.caseObj.rawBlock = xml.slice(top.start, tok.end);
      }
      continue;
    }
    if (tok.localName === 'testsuite') {
      if (tok.kind === 'open') suiteStack.push({ name: tok.attrs.name || '', attrs: tok.attrs });
      continue;
    }
    if (tok.localName === 'testcase') {
      const suiteNames: string[] = [];
      for (const s of suiteStack) {
        if (s.name) suiteNames.push(s.name);
        if (s.attrs.id) suiteNames.push(s.attrs.id);
      }
      const caseObj: JUnitCase = { name: tok.attrs.name || '', classname: tok.attrs.classname || '', passed: true, suiteNames, rawBlock: '' };
      cases.push(caseObj);
      if (tok.kind === 'open') openCases.push({ caseObj, start: tok.start });
      else caseObj.rawBlock = xml.slice(tok.start, tok.end);
      continue;
    }
    if (tok.localName === 'failure' || tok.localName === 'error' || tok.localName === 'skipped') {
      for (const oc of openCases) oc.caseObj.passed = false;
    }
  }
  return cases;
}

export interface JUnitMeta {
  executedAt: string | null;
  ciRunUrl: string | null;
  runner: string | null;
}

/**
 * 提取 JUnit 执行元数据：testsuite(s)/@timestamp 或 <property name="sdlc.executed_at">，
 * 以及可选的 sdlc.ci_run_url / sdlc.runner。Node 内置 junit reporter 不输出这些属性，
 * 因此仅在项目策略 junitMetadata=required 时强制要求（默认 advisory 不阻断）。
 */
export function extractJunitMeta(xmlRaw: string): JUnitMeta {
  const meta: JUnitMeta = { executedAt: null, ciRunUrl: null, runner: null };
  const scan = scanXmlDocument(xmlRaw);
  if (!scan.ok) return meta;
  for (const tok of scan.tokens) {
    if (tok.kind === 'close') continue;
    if (tok.localName === 'testsuite' || tok.localName === 'testsuites') {
      const ts = String(tok.attrs.timestamp || '').trim();
      if (ts && !meta.executedAt) meta.executedAt = ts;
    } else if (tok.localName === 'property') {
      const name = String(tok.attrs.name || '').trim();
      const value = String(tok.attrs.value || '').trim();
      if (!value) continue;
      if (name === 'sdlc.executed_at' && !meta.executedAt) meta.executedAt = value;
      else if (name === 'sdlc.ci_run_url' && !meta.ciRunUrl) meta.ciRunUrl = value;
      else if (name === 'sdlc.runner' && !meta.runner) meta.runner = value;
    }
  }
  return meta;
}

export function validateJunitEvidenceXml(xmlRaw: string): { ok: boolean; reason?: string; cases: JUnitCase[]; badTags: string[] } {
  const scan = scanXmlDocument(xmlRaw);
  if (!scan.ok) return { ok: false, reason: scan.reason || 'XML 非良构', cases: [], badTags: [] };
  const cases = parseJUnitXml(xmlRaw);
  if (cases.length === 0) return { ok: false, reason: 'XML 中无 testcase', cases, badTags: [] };
  const badTags = junitBadTags(xmlRaw);
  if (badTags.length > 0 || cases.some((c) => !c.passed)) {
    return { ok: false, reason: badTags.length > 0 ? `包含 ${badTags.join('/')} 标签` : '存在未通过 testcase', cases, badTags };
  }
  return { ok: true, cases, badTags };
}

export function resolveJunitFiles(source: string, repoRoot: string): string[] {
  const abs = path.isAbsolute(source) ? path.resolve(source) : path.resolve(repoRoot, source);
  if (!fs.existsSync(abs)) return [];
  try {
    if (fs.statSync(abs).isFile()) return [abs];
    if (fs.statSync(abs).isDirectory()) {
      return fs.readdirSync(abs).filter(f => /\.xml$/i.test(f)).sort().map(f => path.join(abs, f));
    }
  } catch { return []; }
  return [];
}

export function validateJunitSource(ctx: RepoContext, source: string, anchor: Doc | string): { findings: Finding[]; cases: JUnitCase[]; files: string[] } {
  const out: Finding[] = [];
  const cases: JUnitCase[] = [];
  const relOf = (f: string) => path.relative(ctx.repoRoot, f).replace(/\\/g, '/');
  const policy = loadReviewPolicy(ctx.repoRoot);
  const files = resolveJunitFiles(source, ctx.repoRoot);
  if (files.length === 0) {
    out.push(finding('TRACE-COVERAGE-JUNIT', anchor, 1, `--junit 指定路径不存在或不含 XML：${source}`));
    return { findings: out, cases, files };
  }
  for (const f of files) {
    let raw = '';
    try { raw = fs.readFileSync(f, 'utf8'); }
    catch (e: any) {
      out.push(finding('TRACE-COVERAGE-JUNIT', anchor, 1, `--junit 无法读取：${relOf(f)}（${e.message}）`));
      continue;
    }
    if (!raw.trim()) {
      out.push(finding('TRACE-COVERAGE-JUNIT', anchor, 1, `JUnit 文件为空：${relOf(f)}`));
      continue;
    }
    const res = validateJunitEvidenceXml(raw);
    if (!res.ok) {
      out.push(finding('TRACE-COVERAGE-JUNIT', anchor, 1, `JUnit XML 校验失败（${relOf(f)}）：${res.reason}`));
    }
    if (policy.junitMetadata === 'required') {
      const meta = extractJunitMeta(raw);
      const metaErrs: string[] = [];
      if (!meta.executedAt) {
        metaErrs.push('缺少执行时间（testsuite/@timestamp 或 <property name="sdlc.executed_at">）');
      } else {
        const t = Date.parse(meta.executedAt);
        if (Number.isNaN(t)) metaErrs.push(`执行时间无法解析：${meta.executedAt}`);
        else if (t > Date.now() + 5 * 60 * 1000) metaErrs.push(`执行时间晚于当前时间（未来时间戳）：${meta.executedAt}`);
      }
      if (!meta.ciRunUrl) metaErrs.push('缺少 CI 运行链接（<property name="sdlc.ci_run_url">）');
      else if (!/^https?:\/\//i.test(meta.ciRunUrl)) metaErrs.push(`CI 运行链接非法（须为 http/https）：${meta.ciRunUrl}`);
      for (const e of metaErrs) {
        out.push(finding('EVIDENCE-JUNIT-META', anchor, 1, `JUnit 执行元数据不满足项目策略（${relOf(f)}）：${e}`));
      }
    }
    cases.push(...parseJUnitXml(raw));
  }
  return { findings: out, cases, files };
}

function pushFinding(out: Finding[], ruleId: string, target: Doc | string, line: number, msg: string, extra: any = {}) {
  out.push(finding(ruleId, target, line, msg, extra));
}

function extractLoosePrefixedTokens(text: string): string[] {
  const s = String(text || '').replace(/`/g, ' ');
  const out = new Set<string>();
  for (const r of expandRangeTokens(s)) out.add(r);
  const re = /(?<![A-Za-z0-9-])((?:PRD|MOD|FEAT|FR|BR|GBR|AC|IF|MSG|TD|ADR|API|DB|UIUX|TASK|TP|TC|TR|BUG|CR|INC|SEC|REVIEW)-[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)(?![A-Za-z0-9-])/g;
  for (const m of s.matchAll(re)) {
    const tok = m[1].replace(/[-.]+$/g, '');
    if (kindByPrefix(tok)) out.add(tok);
  }
  return Array.from(out);
}

function proseNodesOutsideTables(d: Doc): Array<{ text: string; line: number }> {
  const ranges = d.tables.map(t => ({ s: t.startOffset, e: t.endOffset }));
  return d.parsed.texts
    .filter(tn => tn.kind === 'text' && !ranges.some(r => tn.offset >= r.s && tn.offset <= r.e))
    .map(tn => ({ text: tn.text, line: tn.line }));
}

function resolveTrDocs(cell: string, ctx: RepoContext): Doc[] {
  const s = String(cell || '').trim();
  const found = new Map<string, Doc>();
  for (const code of extractIds(s, 'TR')) {
    for (const d of (ctx.docsByCode.get(code) || [])) if (d.type === 'TR') found.set(d.absPath, d);
  }
  for (const d of ctx.docs) {
    if (d.type !== 'TR') continue;
    const base = path.basename(d.relPath);
    if (s && (s.includes(base) || (d.code && s.includes(d.code)))) found.set(d.absPath, d);
  }
  return Array.from(found.values());
}

interface CaseRec {
  doc: Doc;
  line: number;
  tcId: string;
  acIds: string[];
  autoIds: string[];
  manual: boolean;
  result: string;
  evidence: string;
  forbiddenCell: boolean;
}

export function runTraceRules(ctx: RepoContext, opts: TraceOptions = {}): Finding[] {
  const out: Finding[] = [];
  const targetDocs = opts.docs || ctx.targetDocs;
  const targetCodeSet = new Set(targetDocs.map(d => d.code).filter(Boolean) as string[]);
  const pushOn = (ruleId: string, d: Doc | string, line: number, msg: string, extra: any = {}) => {
    pushFinding(out, ruleId, d, line, msg, extra);
  };

  const fieldSpecs: Array<{ field: string; kinds: string[]; docCode: boolean; rowKind?: string; allowArchived?: boolean }> = [
    { field: '所属总纲', kinds: ['PRD'], docCode: true },
    { field: '所属模块', kinds: ['MOD'], docCode: true },
    { field: '所属特性', kinds: ['FEAT'], docCode: true },
    { field: '对应特性', kinds: ['FEAT'], docCode: true },
    { field: '对应需求', kinds: ['MOD', 'FEAT'], docCode: true },
    { field: '所属技术方案', kinds: ['TD'], docCode: true },
    { field: '关联技术方案', kinds: ['TD'], docCode: true },
    { field: '关联接口项', kinds: ['IF'], docCode: false, rowKind: 'IF' },
    { field: '特性', kinds: ['FEAT'], docCode: true },
    { field: '任务包', kinds: ['TASK'], docCode: true },
    { field: '目标文档', kinds: ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TP', 'TC', 'TR', 'BUG', 'ITER', 'RELEASE', 'RUNBOOK', 'INCIDENT', 'SECURITY', 'DELIVERY'], docCode: true, allowArchived: true }
  ];

  for (const d of targetDocs) {
    if (d.unrecognized || !d.type) continue;

    if (d.type === 'CR') {
      const val = d.fields['目标文档'];
      const str = Array.isArray(val) ? val.join(' ') : String(val || '');
      const ids = extractIds(str, ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK', 'TP', 'TC', 'TR', 'RELEASE', 'ITER']);
      for (const id of ids) {
        const inActive = (ctx.docsByCode.get(id) || []).length > 0;
        const inArchive = (ctx.archivedByCode.get(id) || []).length > 0;
        if (!inActive && !inArchive) {
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey('目标文档'), `CR 目标文档引用的编号 ${id} 在仓库中不存在（活动文档与归档文档均未找到）`);
        }
      }
    }

    for (const fsSpec of fieldSpecs) {
      const val = d.fields[fsSpec.field];
      if (val === undefined || val === null) continue;
      const joined = (Array.isArray(val) ? val.map(x => String(x ?? '')).join(' ') : String(val)).trim();
      if (!joined || joined === '—' || joined === '无') continue;
      const ids: string[] = [];
      for (const k of fsSpec.kinds) ids.push(...extractIds(joined, k));
      const uniq = Array.from(new Set(ids));
      if (uniq.length === 0) {
        pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey(fsSpec.field), `结构化上游字段【${fsSpec.field}】未包含合法的 ${fsSpec.kinds.join('/')} 编号：实际=${joined}`, { expected: fsSpec.kinds.join('/'), actual: joined });
        continue;
      }
      for (const id of uniq) {
        let exists = false;
        if (fsSpec.docCode) {
          exists = (ctx.docsByCode.get(id) || []).length > 0
            || (Boolean(fsSpec.allowArchived) && (ctx.archivedByCode.get(id) || []).length > 0);
        } else {
          exists = (ctx.rowDefs.get(id) || []).some(o => !fsSpec.rowKind || o.kind === fsSpec.rowKind) || ctx.validIds.has(id);
        }
        if (!exists) {
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey(fsSpec.field), `字段【${fsSpec.field}】引用的上游编号 ${id} 不存在（结构化字段引用解析失败）`, { expected: '存在的上游编号', actual: id });
        }
      }
    }

    if (d.type === 'TASK' && Array.isArray(d.frontmatter?.blocked_by)) {
      for (const rawRef of d.frontmatter.blocked_by) {
        const s = String(rawRef || '').trim();
        if (!s) continue;
        const ids = extractIds(s, 'TASK');
        if (ids.length === 0) {
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey('blocked_by'), `blocked_by 引用了非法或不存在的 TASK 编号：${s}`);
        } else {
          for (const id of ids) {
            if (!ctx.docsByCode.has(id)) {
              pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey('blocked_by'), `blocked_by 引用的前置任务 ${id} 在仓库中不存在`);
            }
          }
        }
      }
    }

    for (const t of d.tables) {
      const isTraceMap = t.anchor === 'trace-map' || colIndex(t.headers, '需求编号') >= 0;
      const isDepTable = t.anchor === 'dependency' || (colIndex(t.headers, '类型') >= 0 && colIndex(t.headers, '对象') >= 0 && colIndex(t.headers, '若变更的影响') >= 0);
      if (isTraceMap) {
        for (const colName of ['需求编号', '业务规则', '关键验收标准']) {
          const ci = colIndex(t.headers, colName);
          if (ci < 0) continue;
          for (const r of t.rows) {
            const cell = String(r.cells[ci] || '').trim();
            if (!cell || cell === '—' || isPlaceholderText(cell)) continue;
            for (const tok of extractLoosePrefixedTokens(cell)) {
              const kind = kindByPrefix(tok);
              if (!kind) continue;
              if (!matchesIdKind(tok, kind) || !ctx.validIds.has(tok)) {
                pushOn('TRACE-GRAPH-FIELDS-ONLY', d, r.line, `追溯表【${colName}】引用的编号 ${tok} 不存在或格式非法（只认真实存在定义）`, { expected: '存在于全库索引的编号', actual: tok });
              }
            }
          }
        }
      }
      if (isDepTable && d.type === 'FEAT') {
        const ti = colIndex(t.headers, '类型');
        const oi = colIndex(t.headers, '对象');
        for (const r of t.rows) {
          if (!nonAllDashRows({ ...t, rows: [r] }).length) continue;
          const kindVal = (r.cells[ti] || '').trim();
          const objVal = (r.cells[oi] || '').trim();
          if (kindVal === '被依赖' || /被依赖特性/.test(kindVal)) {
            pushOn('TRACE-GRAPH-FIELDS-ONLY', d, r.line, `依赖关系表禁止手工声明“${kindVal}”反向边（只声明“依赖”方向）`);
            continue;
          }
          if (kindVal.includes('依赖') && objVal && objVal !== '—' && objVal.includes('FEAT-')) {
            for (const f of extractIds(objVal, 'FEAT')) {
              if (!ctx.docsByCode.has(f)) {
                pushOn('TRACE-GRAPH-FIELDS-ONLY', d, r.line, `依赖关系表引用的特性 ${f} 不存在`);
              }
            }
          }
        }
      }
    }

    const inlineRefs = new Map<string, number>();
    for (const p of proseNodesOutsideTables(d)) {
      for (const tok of extractLoosePrefixedTokens(p.text)) {
        if (!inlineRefs.has(tok)) inlineRefs.set(tok, p.line);
      }
    }
    for (const [tok, ln] of inlineRefs.entries()) {
      const kind = kindByPrefix(tok);
      if (!kind) continue;
      if (tok === d.code) continue;
      if (ctx.validIds.has(tok) || ctx.rowDefs.has(tok) || ctx.docsByCode.has(tok)) continue;
      if (!matchesIdKind(tok, kind)) continue;
      pushOn('TRACE-GRAPH-FIELDS-ONLY', d, ln, `正文引用了仓库中未定义的编号字面量 ${tok}（追溯只认结构化字段/关系表/矩阵）`, { severity: 'warning', expected: '全库已定义编号', actual: tok });
    }
  }

  const matrix = ctx.matrixDoc;
  if (!matrix) {
    if (targetDocs[0]) pushOn('TRACE-ORPHAN-MATRIX', targetDocs[0], 1, '缺少追溯矩阵文件 docs/00-governance/traceability-matrix.md');
  } else {
    const mTables = matrix.parsed.tables;
    const shards: MatrixView[] = ctx.matrixShards || [];
    const mainRefs: Array<{ doc: MatrixView; table: any; isRoot: boolean }> = [];

    const rootMainTables = mTables.filter(t => t.anchor === MATRIX_CONTRACT.mainTableAnchor || (colIndex(t.headers, '特性') >= 0 && colIndex(t.headers, '功能需求') >= 0 && colIndex(t.headers, '状态') >= 0));
    if (rootMainTables.length === 0) {
      pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, 1, `追溯矩阵缺少主表（锚点 <!-- table:${MATRIX_CONTRACT.mainTableAnchor} -->）`);
    }
    for (const t of rootMainTables) mainRefs.push({ doc: matrix, table: t, isRoot: true });

    for (const shard of shards) {
      const anchored = shard.parsed.tables.filter(t => t.anchor === MATRIX_CONTRACT.mainTableAnchor);
      const fallback = shard.parsed.tables.filter(t => colIndex(t.headers, '特性') >= 0 && colIndex(t.headers, '功能需求') >= 0 && colIndex(t.headers, '状态') >= 0);
      if (anchored.length === 0) {
        if (fallback.length === 0) {
          pushOn('TRACE-ORPHAN-MATRIX', shard.relPath, 1, `矩阵分片缺少主表（锚点 <!-- table:${MATRIX_CONTRACT.mainTableAnchor} -->）`);
        } else {
          pushOn('TRACE-ORPHAN-MATRIX', shard.relPath, fallback[0].startLine, `矩阵分片主表缺少锚点 <!-- table:${MATRIX_CONTRACT.mainTableAnchor} -->`);
          for (const t of fallback) mainRefs.push({ doc: shard, table: t, isRoot: false });
        }
      } else {
        for (const t of anchored) mainRefs.push({ doc: shard, table: t, isRoot: false });
      }
    }

    for (const { doc, table, isRoot } of mainRefs) {
      const missing = MATRIX_CONTRACT.mainColumns.filter(c => colIndex(table.headers, c) < 0);
      if (missing.length > 0) {
        pushOn('TRACE-ORPHAN-MATRIX', doc.relPath, table.startLine, `${isRoot ? '追溯矩阵主表' : '矩阵分片主表'}缺少必需列：${missing.join('、')}`, { expected: MATRIX_CONTRACT.mainColumns.join(' | '), actual: table.headers.join(' | ') });
      }
    }

    const allMainFeatTokens = new Set<string>();
    const featFirstOccurrence = new Map<string, { doc: MatrixView; line: number }>();
    for (const { doc, table } of mainRefs) {
      const fi = colIndex(table.headers, '特性');
      if (fi < 0) continue;
      for (const r of nonAllDashRows(table)) {
        const cell = r.cells[fi] || '';
        for (const f of extractIds(cell, 'FEAT')) {
          allMainFeatTokens.add(f);
          if (!ctx.validIds.has(f)) pushOn('TRACE-ORPHAN-MATRIX', doc.relPath, r.line, `矩阵主表“特性”列引用了不存在的特性编号 ${f}`);
          const prev = featFirstOccurrence.get(f);
          if (prev) {
            pushOn('TRACE-ORPHAN-MATRIX', doc.relPath, r.line, `特性 ${f} 在追溯矩阵主表重复出现（前出现于 ${prev.doc.relPath}:${prev.line}）；每个 FEAT 必须恰好出现一次`);
          } else {
            featFirstOccurrence.set(f, { doc, line: r.line });
          }
        }
      }
    }
    for (const d of ctx.docs) {
      if (d.type !== 'FEAT' || !d.code) continue;
      if (opts.explicitPathsGiven && !targetCodeSet.has(d.code)) continue;
      if (!allMainFeatTokens.has(d.code)) {
        pushOn('TRACE-ORPHAN-MATRIX', d, 1, `特性 ${d.code} 未作为结构化行出现在追溯矩阵主表（table:${MATRIX_CONTRACT.mainTableAnchor}）中，属于孤立特性`);
      }
    }

    const shardMainFeatCounts = new Map<string, number>();
    for (const shard of shards) {
      const feats = new Set<string>();
      for (const { doc, table } of mainRefs) {
        if (doc !== shard) continue;
        const fi = colIndex(table.headers, '特性');
        if (fi < 0) continue;
        for (const r of nonAllDashRows(table)) {
          for (const f of extractIds(r.cells[fi] || '', 'FEAT')) feats.add(f);
        }
      }
      shardMainFeatCounts.set(shard.relPath.replace(/\\/g, '/').toLowerCase(), feats.size);
    }

    if (shards.length > 0) {
      const idxTable = mTables.find(t => t.anchor === MATRIX_INDEX_ANCHOR) || null;
      if (!idxTable) {
        pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, 1, `存在追溯矩阵分片时根矩阵缺少分片索引表（锚点 <!-- table:${MATRIX_INDEX_ANCHOR} -->）`);
      } else {
        const missingIdxCols = MATRIX_INDEX_COLS.filter(c => colIndex(idxTable.headers, c) < 0);
        if (missingIdxCols.length > 0) {
          pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, idxTable.startLine, `追溯矩阵分片索引缺少必需列：${missingIdxCols.join('、')}`);
        } else {
          const shardByPath = new Map<string, MatrixView>();
          for (const s of shards) shardByPath.set(s.relPath.replace(/\\/g, '/').toLowerCase(), s);
          const seenPaths = new Map<string, number>();
          for (const r of nonAllDashRows(idxTable)) {
            const cell = (name: string): string => {
              const i = colIndex(idxTable.headers, name);
              return i >= 0 ? String(r.cells[i] || '').replace(/`/g, '').trim() : '';
            };
            const scope = cell('清单范围');
            const pathCell = normalizeMatrixPathCell(cell('矩阵路径'));
            const typeCell = cell('类型');
            const featCountCell = cell('特性数');
            const statusCell = cell('状态');
            const updatedCell = cell('最近更新');
            if (!scope || isPlaceholderText(scope)) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, 'traceability-index 清单范围 不得为空或占位');
            }
            if (!typeCell || isPlaceholderText(typeCell)) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 类型 不得为空或占位（路径=${pathCell || '(空)'}）`);
            }
            if (!pathCell) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, 'traceability-index 矩阵路径 不得为空');
              continue;
            }
            const key = pathCell.toLowerCase();
            const shard = shardByPath.get(key);
            if (!shard) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 矩阵路径不存在或不是活动矩阵分片：${pathCell}`);
            } else if (seenPaths.has(key)) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 矩阵路径 ${pathCell} 重复出现（前一行在第 ${seenPaths.get(key)} 行）`);
            } else {
              seenPaths.set(key, r.line);
              const n = parseMatrixNonNegInt(featCountCell);
              if (n === null) {
                pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 分片 ${pathCell} 的 特性数 必须为非负整数，实际=${featCountCell || '(空)'}`);
              } else {
                const actual = shardMainFeatCounts.get(key) || 0;
                if (n !== actual) {
                  pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 分片 ${pathCell} 的 特性数 不符：实际=${n}，应为 ${actual}`);
                }
              }
            }
            if (!MATRIX_INDEX_STATUSES.includes(statusCell)) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 分片 ${pathCell} 的状态 非法：实际=${statusCell || '(空)'}，仅允许 ${MATRIX_INDEX_STATUSES.join('/')}`);
            }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedCell)) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `traceability-index 分片 ${pathCell} 的 最近更新 必须为 YYYY-MM-DD 日期，实际=${updatedCell || '(空)'}`);
            }
          }
          for (const s of shards) {
            const key = s.relPath.replace(/\\/g, '/').toLowerCase();
            if (!seenPaths.has(key)) {
              pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, idxTable.startLine, `traceability-index 遗漏矩阵分片：${s.relPath}`);
            }
          }
        }
      }
    }

    for (const { doc, table } of mainRefs) {
      const fi = colIndex(table.headers, '特性');
      const tri = colAny(table.headers, ['测试报告']);
      const relI = colAny(table.headers, ['发布版本']);
      const stI = colAny(table.headers, ['状态']);
      for (const r of nonAllDashRows(table)) {
        const st = stI >= 0 ? (r.cells[stI] || '').trim() : '';
        const feats = fi >= 0 ? extractIds(r.cells[fi] || '', 'FEAT') : [];
        if (feats.length === 0) continue;
        const relVal = relI >= 0 ? (r.cells[relI] || '').trim() : '';
        const needsTr = ['待测试', '已验收', '已上线'].includes(st);
        const needsRel = st === '已上线' || (relVal !== '' && !['—', '无', '待定', '未发布'].includes(relVal));
        if (needsTr) {
          const trDocs = tri >= 0 ? resolveTrDocs(r.cells[tri] || '', ctx) : [];
          if (trDocs.length === 0) {
            pushOn('TRACE-TR-RELEASE-STATE', doc.relPath, r.line, `矩阵行状态为“${st}”，但“测试报告”列未匹配到任何 TR 文档：实际=${tri >= 0 ? r.cells[tri] : '(缺列)'}`);
          }
        }
        if (needsRel) {
          for (const featId of feats) {
            const relDocs = ctx.docs.filter(rd => rd.type === 'RELEASE');
            const matching = relDocs.filter(rd => {
              if (relVal && /^v\d+\.\d+/.test(relVal) && rd.code && rd.code.toLowerCase() !== relVal.toLowerCase()) return false;
              for (const rt of rd.tables) {
                if (!(rt.section.includes('发布范围') && colIndex(rt.headers, '特性') >= 0)) continue;
                const rfi = colIndex(rt.headers, '特性');
                for (const rr of nonAllDashRows(rt)) {
                  const cell = rr.cells[rfi] || '';
                  const tokens = Array.from(new Set([...extractIds(cell, 'FEAT'), ...expandRangeTokens(cell, 'FEAT')]));
                  if (tokens.includes(featId)) return true;
                }
              }
              return false;
            });
            if (matching.length === 0) {
              pushOn('TRACE-TR-RELEASE-STATE', doc.relPath, r.line, `特性 ${featId} 标记上线/发布版本 ${relVal || '—'}，但未找到发布范围表包含该特性的 RELEASE 文档`);
            }
          }
        }
      }
    }

    const checkTables = mTables.filter(t => colIndex(t.headers, '检查项') >= 0 && colIndex(t.headers, '结论') >= 0);
    const expectedItems = [...MATRIX_CONTRACT.checks21, ...MATRIX_CONTRACT.checks22];
    const foundMap = new Map<string, { row: any; t: any }>();
    for (const t of checkTables) {
      const ki = colIndex(t.headers, '检查项');
      for (const r of nonAllDashRows(t)) {
        const item = (r.cells[ki] || '').trim();
        if (!item || item === '—') continue;
        if (!foundMap.has(item)) foundMap.set(item, { row: r, t });
        else pushOn('TRACE-COVERAGE-ALL-ITEMS', matrix.relPath, r.line, `追溯矩阵检查项重复：${item}`);
      }
    }
    for (const item of expectedItems) {
      if (!foundMap.has(item)) {
        pushOn('TRACE-COVERAGE-ALL-ITEMS', matrix.relPath, 1, `追溯矩阵缺少契约要求的 2.1/2.2 检查项（共 17 项缺一不可）：${item}`, { expected: item, actual: '(缺失)' });
      }
    }
    for (const [item, { row, t }] of foundMap.entries()) {
      if (!expectedItems.includes(item)) {
        pushOn('TRACE-COVERAGE-ALL-ITEMS', matrix.relPath, row.line, `追溯矩阵含非契约枚举的检查项文本（检查项必须逐字使用契约 17 项）：${item}`, { expected: '契约 checks21/checks22 精确文本', actual: item });
      }
      const ci = colIndex(t.headers, '结论');
      const val = ci >= 0 ? (row.cells[ci] || '').trim() : '';
      if (!(MATRIX_CONTRACT.requireCompleteVerdicts as string[]).includes(val)) {
        pushOn('TRACE-COVERAGE-ALL-ITEMS', matrix.relPath, row.line, `检查项【${item.slice(0, 24)}...】的结论必须为 ${MATRIX_CONTRACT.requireCompleteVerdicts.join('/')}，实际=${val || '空'}`);
      }
      const evI = colIndex(t.headers, '证据');
      if (evI >= 0) {
        const ev = (row.cells[evI] || '').trim();
        if (!ev || ev === '—' || isPlaceholderText(ev)) {
          pushOn('TRACE-COVERAGE-ALL-ITEMS', matrix.relPath, row.line, `检查项【${item.slice(0, 24)}...】缺少非空证据`);
        }
      }
    }
  }

  runTraceCoverageJunit(ctx, opts, targetDocs, out);
  return out;
}

function runTraceCoverageJunit(ctx: RepoContext, opts: TraceOptions, targetDocs: Doc[], out: Finding[]) {
  const targetAbsSet = new Set(targetDocs.map(d => d.absPath));
  const targetFeatIds = new Set(targetDocs.filter(d => d.type === 'FEAT').map(d => d.code).filter(Boolean) as string[]);
  const pushOn = (ruleId: string, d: Doc | string, line: number, msg: string, extra: any = {}) => {
    pushFinding(out, ruleId, d, line, msg, extra);
  };

  const caseRecs: CaseRec[] = [];
  const coveredAcToTc = new Map<string, Array<{ doc: Doc; forbiddenCell: boolean }>>();

  for (const d of ctx.docs) {
    if (d.type !== 'TC') continue;
    const tcTables = d.tables.filter(t => colIndex(t.headers, '用例编号') >= 0);
    for (const t of tcTables) {
      const ti = colIndex(t.headers, '用例编号');
      const aci = colIndex(t.headers, '关联验收标准');
      const autoi = colIndex(t.headers, '自动化测试标识');
      const resi = colIndex(t.headers, '结果');
      const evi = colIndex(t.headers, '证据');
      for (const r of nonAllDashRows(t)) {
        const tcId = (r.cells[ti] || '').trim() || '(未命名用例)';
        const acCell = aci >= 0 ? (r.cells[aci] || '').trim() : '';
        const autoCell = autoi >= 0 ? (r.cells[autoi] || '').trim() : '';
        const result = resi >= 0 ? (r.cells[resi] || '').trim() : '';
        const evidence = evi >= 0 ? (r.cells[evi] || '').trim() : '';
        const inTarget = !opts.explicitPathsGiven || targetAbsSet.has(d.absPath);
        const forbiddenCell = /不覆盖|未覆盖|不含|不涉及|暂不测试/.test(acCell);

        if (inTarget && aci >= 0 && forbiddenCell) {
          pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】的“关联验收标准”列包含“不覆盖/未覆盖”等否定字样（${acCell}），不得计入覆盖`);
        }
        const acIds = aci >= 0
          ? Array.from(new Set([...extractIds(acCell, 'AC'), ...expandRangeTokens(acCell, 'AC')])).filter(tok => matchesIdKind(tok, 'AC'))
          : [];
        if (inTarget && aci >= 0 && acIds.length === 0) {
          pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】未在“关联验收标准”列填写任何合法 AC 编号（实际=${acCell || '(空)'}）`);
        }
        for (const ac of acIds) {
          const acDefs = (ctx.rowDefs.get(ac) || []).filter(o => o.kind === 'AC');
          if (inTarget && acDefs.length === 0) {
            pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】关联的 AC【${ac}】在全库结构化 AC 表中不存在`);
          }
          if (!coveredAcToTc.has(ac)) coveredAcToTc.set(ac, []);
          coveredAcToTc.get(ac)!.push({ doc: d, forbiddenCell });
        }

        const autoIds = (!autoCell || autoCell === '—' || autoCell === '人工')
          ? []
          : autoCell.split(/[\s,，、;；]+/).map(s => s.trim()).filter(s => s && s !== '—');
        const manual = autoCell === '人工';
        if (inTarget) {
          if (!autoCell || autoCell === '—') {
            pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】“自动化测试标识”为空（自动化用例填 JUnit 测试标识，纯人工用例显式填“人工”）`);
          }
          if (manual) {
            if (!['通过', 'passed'].includes(result) || !evidence || evidence === '—' || isPlaceholderText(evidence)) {
              pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `纯人工用例【${tcId}】要求 结果=通过 且 证据非占位非 —（当前 结果=${result || '空'}，证据=${evidence || '空'}）`);
            }
          }
        }
        caseRecs.push({ doc: d, line: r.line, tcId, acIds, autoIds, manual, result, evidence, forbiddenCell });
      }
    }
  }

  const allAcDefs = Array.from(ctx.rowDefs.entries()).filter(([, occ]) => occ.some(o => o.kind === 'AC'));
  for (const [acId, occ] of allAcDefs) {
    const defOcc = occ.find(o => o.kind === 'AC')!;
    const ownerDoc = defOcc.doc;
    if (opts.explicitPathsGiven && !targetFeatIds.has(ownerDoc.code || '') && !targetAbsSet.has(ownerDoc.absPath)) continue;
    const linkers = (coveredAcToTc.get(acId) || []).filter(c => !c.forbiddenCell);
    if (linkers.length === 0) {
      pushOn('TRACE-COVERAGE-JUNIT', ownerDoc, defOcc.line, `验收标准 ${acId} 未被任何测试用例在“关联验收标准”列有效引用（孤立 AC / 未覆盖）`);
    }
  }

  if (opts.junit) {
    const anchor = targetDocs[0] || ctx.docs[0] || 'docs';
    const val = validateJunitSource(ctx, opts.junit, anchor);
    out.push(...val.findings);
    if (val.cases.length > 0) {
      const targetCases = caseRecs.filter(c => !opts.explicitPathsGiven || targetAbsSet.has(c.doc.absPath));
      verifyCasesAgainstJunit(targetCases, val.cases, pushOn);
    }
  }
}

function verifyCasesAgainstJunit(
  cases: CaseRec[],
  junitCases: JUnitCase[],
  pushOn: (ruleId: string, d: Doc | string, line: number, msg: string, extra?: any) => void
) {
  for (const c of cases) {
    if (c.manual) continue;
    for (const autoId of c.autoIds) {
      const candidates = (tc: JUnitCase) => {
        const plainName = tc.name.replace(/\(.*\)$/, '').trim();
        return [
          tc.name.trim(),
          plainName,
          tc.classname ? `${tc.classname}#${tc.name}`.trim() : '',
          tc.classname ? `${tc.classname}#${plainName}` : '',
          tc.classname ? `${tc.classname}.${plainName}` : ''
        ].filter(Boolean);
      };
      const matching = junitCases.filter(tc => candidates(tc).includes(autoId));
      if (matching.length === 0) {
        pushOn('TRACE-COVERAGE-JUNIT', c.doc, c.line, `用例【${c.tcId}】关联 AC【${c.acIds.join(',')}】的自动化测试标识【${autoId}】在 JUnit 证据中不存在（未实际执行或标识伪造）`, { expected: autoId, actual: 'JUnit 无此 testcase' });
        continue;
      }
      if (!matching.some(tc => tc.passed)) {
        pushOn('TRACE-COVERAGE-JUNIT', c.doc, c.line, `自动化测试【${autoId}】存在于 JUnit，但结果为失败/错误/跳过（未通过）`);
      }
    }
  }
}
