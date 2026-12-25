import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { colIndex, expandRangeTokens, extractIds, idFullRegex, kindByPrefix, MATRIX_CONTRACT, matchesIdKind, STATUS } from '../contracts';
import { Doc, RepoContext, isExceptionValid } from '../doc-model';
import { analyzeBody } from '../markdown';
import { finding } from '../finding';
import type { Finding } from '../types';
import { colAny, docHashEq, isPlaceholderText, nonAllDashRows } from '../rule-utils';

export interface TraceOptions {
  junit?: string;
  explicitPathsGiven?: boolean;
  requireJunitProvenance?: boolean;
  expectedCommit?: string;
  requireCi?: boolean;
}

export interface JUnitProvenance {
  commit?: string;
  ci?: string;
  workflowRunId?: string;
  testCommand?: string;
  runnerUrl?: string;
}

/** 引号感知的 XML 属性解析（不跨引号；值内合法 '>' / '<' 原样保留，随后 decodeXml）。 */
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
    // 引号内允许普通 '>' / '<'（如 name="x > 0"），但不得包含注释/CDATA/PI/DOCTYPE 原始构造。
    if (/<!--|<!\[CDATA\[|<!DOCTYPE|<\?/i.test(val)) {
      return { ok: false, reason: `XML 属性值不得包含注释/CDATA/PI/DOCTYPE（位置 ${tagPos} 附近）` };
    }
    j = endQ + 1;
  }
  return { ok: true };
}

/** 扫描 DOCTYPE 声明（支持根名、外部标识与 `[ ... ]` 内部子集；引号/括号平衡；仅由调用方在 prolog 合法位置调用）。 */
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

/**
 * 原始 XML 词法/良构扫描（不先全局删再拼接）：
 * 注释/CDATA/PI/DOCTYPE 仅在合法位置跳过；标签名/属性按原始字节校验，标签内出现注释/CDATA/PI/DOCTYPE 直接拒；
 * 根元素限 testsuite/testsuites；返回真实标签 token 供解析/坏标签/溯源共用。
 */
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

/** 按 local-name（最后一个 ':' 之后）遍历真实标签 token 识别失败/错误/跳过标签；注释/CDATA/PI/DOCTYPE 文本不参与。 */
export function junitBadTags(xmlRaw: string): string[] {
  const out = new Set<string>();
  for (const tok of scanXmlDocument(xmlRaw).tokens) {
    if (tok.kind === 'close') continue;
    if (tok.localName === 'failure' || tok.localName === 'error' || tok.localName === 'skipped') out.add(tok.localName);
  }
  return Array.from(out);
}

export function hasJunitBadTag(xmlRaw: string): boolean {
  return junitBadTags(xmlRaw).length > 0;
}

/** Extract CI provenance from JUnit XML (testsuite/testsuites attributes and <property name=...>). Fail-closed: absent values stay undefined. */
export function parseJUnitProvenance(xmlRaw: string): JUnitProvenance {
  const scan = scanXmlDocument(xmlRaw);
  const props: Record<string, string> = {};
  const suiteAttrs: Record<string, string> = {};
  if (scan.ok) {
    for (const tok of scan.tokens) {
      if (tok.kind === 'close') continue;
      if (tok.localName === 'property') {
        if (tok.attrs.name) props[String(tok.attrs.name).trim().toLowerCase()] = String(tok.attrs.value || '').trim();
      } else if (tok.localName === 'testsuite' || tok.localName === 'testsuites') {
        for (const [k, v] of Object.entries(tok.attrs)) {
          if (!(k in suiteAttrs)) suiteAttrs[k] = String(v).trim();
        }
      }
    }
  }
  const pick = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const v = props[k] ?? suiteAttrs[k];
      if (v && String(v).trim()) return String(v).trim();
    }
    return undefined;
  };
  return {
    commit: pick('commit', 'git_sha', 'git.commit', 'git_commit', 'ci_commit_sha', 'github_sha', 'head_sha', 'build_commit'),
    ci: pick('ci', 'is_ci', 'ci_run', 'continuous_integration'),
    workflowRunId: pick('workflow_run_id', 'run_id', 'build_id', 'pipeline_id', 'ci_pipeline_id'),
    testCommand: pick('test_command', 'command', 'cmd'),
    runnerUrl: pick('runner_url', 'workflow_url', 'build_url', 'ci_url'),
  };
}

function resolveExpectedCommit(ctx: RepoContext, opts: TraceOptions): string | null {
  const fromOpt = String(opts.expectedCommit || '').trim();
  if (fromOpt) return fromOpt;
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ctx.repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return head || null;
  } catch { return null; }
}

export function evaluateJunitProvenance(xmlRaw: string, expectedCommit?: string | null, requireCi: boolean = true): { ok: boolean; rule_id?: string; message?: string; provenance: JUnitProvenance } {
  const prov = parseJUnitProvenance(xmlRaw);
  const problems: string[] = [];
  if (!prov.commit) problems.push('缺少 commit/git_sha provenance 属性或 <property>');
  if (requireCi && !(prov.ci && ['true', '1', 'yes'].includes(prov.ci.toLowerCase()))) problems.push(`缺少 CI=true provenance（实际=${prov.ci || '空'}；本地手工生成的 JUnit 不可作为 TR 通过证据）`);
  if (problems.length) return { ok: false, rule_id: 'TRACE-JUNIT-UNATTESTED', message: `JUnit 证据未通过 provenance 校验：${problems.join('；')}`, provenance: prov };
  if (!expectedCommit) return { ok: false, rule_id: 'TRACE-JUNIT-UNATTESTED', message: `JUnit 声明 commit=${prov.commit}，但当前仓库无法解析 HEAD commit，且未通过 --commit 显式提供待验证 commit`, provenance: prov };
  const a = String(prov.commit).toLowerCase();
  const b = String(expectedCommit).toLowerCase();
  const compatible = a === b || (a.length >= 7 && b.startsWith(a)) || (b.length >= 7 && a.startsWith(b));
  if (!compatible) return { ok: false, rule_id: 'TRACE-EVIDENCE-COMMIT-MISMATCH', message: `JUnit 证据的 commit=${prov.commit} 与当前待验证 commit=${expectedCommit} 不一致（过时或非同一次构建的测试证据）`, provenance: prov };
  return { ok: true, provenance: prov };
}

/** Return index of the closing '>' of a tag starting at start ('<'), respecting quoted attribute values. */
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
      return -1; // unescaped '<' outside quotes before tag end => malformed
    }
  }
  return -1;
}

function checkWellFormedXml(xmlRaw: string): { ok: boolean; reason?: string } {
  const scan = scanXmlDocument(xmlRaw);
  return scan.ok ? { ok: true } : { ok: false, reason: scan.reason };
}

/**
 * lint 族 --junit 校验：文件缺失/为空/不可解析/无 testcase/含 failure|error|skipped 一律 TRACE-COVERAGE-JUNIT；
 * 传入 --require-provenance 或 --require-ci 时校验 commit/ci provenance（TRACE-JUNIT-UNATTESTED / TRACE-EVIDENCE-COMMIT-MISMATCH）。
 */
export function validateJunitLintEvidence(ctx: RepoContext, opts: TraceOptions, targetDocs: Doc[] = []): Finding[] {
  const out: Finding[] = [];
  const source = String(opts.junit || '').trim();
  if (!source) return out;
  const anchor: Doc | string = targetDocs[0] || ctx.docs[0] || 'docs';
  const relLabel = path.isAbsolute(source) ? path.relative(ctx.repoRoot, source).replace(/\\/g, '/') : source.replace(/\\/g, '/');
  const push = (ruleId: string, msg: string, extra: any = {}) => out.push(finding(ruleId, anchor, 1, msg, extra));
  const abs = path.resolve(path.isAbsolute(source) ? source : path.resolve(ctx.repoRoot, source));
  if (!fs.existsSync(abs)) {
    push('TRACE-COVERAGE-JUNIT', `--junit 指定文件不存在：${relLabel}`);
    return out;
  }
  try {
    if (!fs.statSync(abs).isFile()) {
      push('TRACE-COVERAGE-JUNIT', `--junit 指定路径不是 XML 文件：${relLabel}`);
      return out;
    }
  } catch (e: any) {
    push('TRACE-COVERAGE-JUNIT', `--junit 无法读取：${relLabel}（${e.message}）`);
    return out;
  }
  let raw = '';
  try { raw = fs.readFileSync(abs, 'utf8'); }
  catch (e: any) { push('TRACE-COVERAGE-JUNIT', `--junit 无法读取：${relLabel}（${e.message}）`); return out; }
  if (!raw.trim()) {
    push('TRACE-COVERAGE-JUNIT', `--junit 文件为空：${relLabel}`);
    return out;
  }
  const wf = checkWellFormedXml(raw);
  if (!wf.ok) {
    push('TRACE-COVERAGE-JUNIT', `--junit XML 无法解析：${relLabel}（${wf.reason}）`);
    return out;
  }
  const cases = parseJUnitXml(raw);
  if (cases.length === 0) {
    push('TRACE-COVERAGE-JUNIT', `--junit XML 中无 testcase：${relLabel}`);
    return out;
  }
  const badTags = junitBadTags(raw);
  const failedCount = cases.filter((c) => !c.passed).length;
  if (badTags.length > 0 || failedCount > 0) {
    const reason = badTags.length > 0
      ? `包含 ${badTags.join('/')} 标签（失败/错误/跳过数=${failedCount}/${cases.length}）`
      : `存在未通过 testcase（${failedCount}/${cases.length}）`;
    push('TRACE-COVERAGE-JUNIT', `--junit 测试结果未通过：${relLabel} ${reason}`);
  }
  if (opts.requireJunitProvenance || opts.requireCi) {
    const expected = resolveExpectedCommit(ctx, opts);
    const prov = evaluateJunitProvenance(raw, expected, opts.requireCi !== false);
    if (!prov.ok) {
      push(prov.rule_id || 'TRACE-JUNIT-UNATTESTED', `${prov.message}（证据文件 ${relLabel}）`);
    }
  }
  return out;
}

function verifyJunitProvenance(
  ctx: RepoContext,
  files: string[],
  opts: TraceOptions,
  anchor: Doc | string,
  line: number,
  pushOn: (ruleId: string, d: Doc | string, line: number, msg: string, extra?: any) => void
): void {
  const expected = resolveExpectedCommit(ctx, opts);
  for (const f of files) {
    const rel = path.relative(ctx.repoRoot, f).replace(/\\/g, '/');
    let xml = '';
    try { xml = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const res = evaluateJunitProvenance(xml, expected, opts.requireCi !== false);
    if (!res.ok) {
      pushOn(res.rule_id!, anchor, line, `${res.message}（证据文件 ${rel}；参见 TRACE-EVIDENCE-COMMIT-MISMATCH / AC-DEL-03）`, { evidence_file: rel, provenance: res.provenance });
    }
  }
}

function isInTargets(d: Doc, targetSet: Set<string>): boolean {
  return targetSet.has(d.absPath) || targetSet.has(d.code || '__none__');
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
    if (s.includes(base) || (d.code && s.includes(d.code))) found.set(d.absPath, d);
  }
  return Array.from(found.values());
}

export function runTraceRules(ctx: RepoContext, opts: TraceOptions = {}): Finding[] {
  const out: Finding[] = [];
  const targetDocs = ctx.targetDocs;
  const targetAbsSet = new Set(targetDocs.map(d => d.absPath));
  const targetCodeSet = new Set(targetDocs.map(d => d.code).filter(Boolean) as string[]);

  const pushOn = (ruleId: string, d: Doc | string, line: number, msg: string, extra: any = {}) => {
    out.push(finding(ruleId, d, line, msg, extra));
  };

  // ---- Rule 1: TRACE-GRAPH-FIELDS-ONLY (three directions) ----
  for (const d of targetDocs) {
    if (d.unrecognized || !d.type) continue;
    if (d.status === 'deprecated') continue;

    if (d.type === 'CR') {
      const val = d.fields['目标文档'];
      const str = Array.isArray(val) ? val.join(' ') : String(val || '');
      const ids = extractIds(str, ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TASK']);
      for (const id of ids) {
        if (!ctx.docsByCode.has(id)) {
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey('目标文档'), `CR 目标文档引用的编号 ${id} 在仓库中不存在`);
        }
      }
    }

    if (d.type === 'REVIEW') continue; // REVIEW reports cite findings in tables, not dependency DAG fields

    const fieldSpecs: Array<{ field: string; kinds: string[]; docCodeKind: boolean; tableRowKind?: string }> = [
      { field: '所属总纲', kinds: ['PRD'], docCodeKind: true },
      { field: '所属模块', kinds: ['MOD'], docCodeKind: true },
      { field: '所属特性', kinds: ['FEAT'], docCodeKind: true },
      { field: '对应特性', kinds: ['FEAT'], docCodeKind: true },
      { field: '对应需求', kinds: ['MOD', 'FEAT'], docCodeKind: true },
      { field: '所属技术方案', kinds: ['TD'], docCodeKind: true },
      { field: '关联技术方案', kinds: ['TD'], docCodeKind: true },
      { field: '关联接口项', kinds: ['IF'], docCodeKind: false, tableRowKind: 'IF' }
    ];

    for (const fs of fieldSpecs) {
      const specRequires = (d.spec?.requiredFields || {})[fs.field] !== undefined;
      const val = d.fields[fs.field];
      if (val === undefined && !specRequires) continue;
      const vals = Array.isArray(val) ? val : [val ?? ''];
      const joined = vals.map(x => String(x ?? '')).join(' ');
      if (!joined.trim()) continue; // missing empty reported by LINT-FRONTMATTER-SCHEMA if required
      const canonical: string[] = [];
      for (const k of fs.kinds) canonical.push(...extractIds(joined, k));
      const uniq = Array.from(new Set(canonical));
      if (uniq.length === 0) {
        pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey(fs.field), `结构化上游字段【${fs.field}】未包含合法的 ${fs.kinds.join('/')} 编号：实际=${joined}`, { expected: fs.kinds.join('/'), actual: joined });
        continue;
      }
      for (const id of uniq) {
        let exists = false;
        if (fs.docCodeKind) {
          const docs = ctx.docsByCode.get(id) || [];
          exists = docs.some(x => x.status !== 'deprecated');
        } else {
          exists = (ctx.rowDefs.get(id) || []).some(o => !fs.tableRowKind || o.kind === fs.tableRowKind) || ctx.validIds.has(id);
        }
        if (!exists) {
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey(fs.field), `字段【${fs.field}】引用的上游编号 ${id} 不存在或已废弃（结构化字段引用解析失败）`, { expected: '存在的上游编号', actual: id });
        }
      }
    }

    // Special: TASK 特性 field & TC 特性 field
    for (const fld of ['特性']) {
      const val = d.fields[fld];
      if (val !== undefined) {
        const s = String(val);
        if (s.includes('FEAT-') || specRequiresField(d, fld)) {
          const feats = extractIds(s, 'FEAT');
          for (const f of feats) {
            if (!ctx.docsByCode.has(f)) {
              pushOn('TRACE-GRAPH-FIELDS-ONLY', d, d.lineOfKey(fld), `字段【${fld}】引用的特性 ${f} 不存在`);
            }
          }
        }
      }
    }

    // Direction B: structured relationship tables (TD trace-map etc.)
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
            // Extract all ID-like tokens with known prefixes, plus catch malformed digit-segment IDs
            const tokens = extractLoosePrefixedTokens(cell);
            for (const tok of tokens) {
              const kind = kindByPrefix(tok);
              if (!kind) continue;
              if (!matchesIdKind(tok, kind) || !ctx.validIds.has(tok)) {
                pushOn('TRACE-GRAPH-FIELDS-ONLY', d, r.line, `追溯表【${colName}】引用的编号 ${tok} 不存在或格式非法（只认真实存在定义，不解析备注自证）`, { expected: '存在于全库索引的编号', actual: tok });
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
            pushOn('TRACE-GRAPH-FIELDS-ONLY', d, r.line, `依赖关系表禁止手工声明“${kindVal}”反向边（请只声明“依赖”，被依赖方由 build-dependency-index 自动派生）`);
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

      // Matrix main table reference validation (on matrix handled outside targetDocs too)
    }

    // Direction C: inline ID literal references in prose (non-table, non-comment text nodes)
    const inlineRefs = new Map<string, number>();
    for (const p of proseNodesOutsideTables(d)) {
      const tokens = extractLoosePrefixedTokens(p.text);
      for (const tok of tokens) {
        if (!inlineRefs.has(tok)) inlineRefs.set(tok, p.line);
      }
    }
    for (const [tok, ln] of inlineRefs.entries()) {
      const kind = kindByPrefix(tok);
      if (!kind) continue;
      if (kind === 'EXCEPTION' || kind === 'CR') continue; // EX handled by exception rules, CR self-number okay if current
      if (tok === d.code) continue;
      const exists = ctx.validIds.has(tok) || (ctx.rowDefs.has(tok)) || ctx.docsByCode.has(tok);
      if (!exists) {
        const malformed = !matchesIdKind(tok, kind);
        if (d.status === 'effective' || malformed) {
          // Report says nonexistent inline literals: effective=error, draft/in_review=warning. Malformed tokens are LINT-ID-FORMAT domain if in table; in prose keep warning unless effective
          const sev = d.status === 'effective' ? 'error' : 'warning';
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, ln, `正文引用了仓库中不存在的编号字面量 ${tok}（${malformed ? '编号格式亦非法' : '无对应文档或结构化行定义'}）`, { expected: '全库已定义编号', actual: tok, severity: sev });
        } else {
          pushOn('TRACE-GRAPH-FIELDS-ONLY', d, ln, `正文引用了仓库中未登记的编号字面量 ${tok}（草稿/评审中降级为 warning）`, { expected: '全库已定义编号', actual: tok, severity: 'warning' });
        }
      }
    }
  }

  // ---- Matrix rules: need matrixDoc regardless of target paths for orphan FEAT checks ----
  const matrix = ctx.matrixDoc;
  if (!matrix) {
    // Missing matrix file: report on first target doc (trace checks matrix)
    if (targetDocs[0]) {
      pushOn('TRACE-ORPHAN-MATRIX', targetDocs[0], 1, `缺少追溯矩阵文件 docs/00-governance/traceability-matrix.md（且模板安装应提供该文件）`);
    }
  } else {
    const mTables = matrix.parsed.tables;
    const mainTables = mTables.filter(t => t.anchor === MATRIX_CONTRACT.mainTableAnchor || (colIndex(t.headers, '特性') >= 0 && colIndex(t.headers, '功能需求') >= 0 && colIndex(t.headers, '状态') >= 0));

    // Main table column contract
    for (const t of mainTables) {
      const missing = MATRIX_CONTRACT.mainColumns.filter(c => colIndex(t.headers, c) < 0);
      if (missing.length > 0) {
        pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, t.startLine, `追溯矩阵主表缺少必需列：${missing.join('、')}`, { expected: MATRIX_CONTRACT.mainColumns.join(' | '), actual: t.headers.join(' | ') });
      }
    }
    if (mainTables.length === 0) {
      pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, 1, `追溯矩阵缺少主表（锚点 <!-- table:${MATRIX_CONTRACT.mainTableAnchor} -->）`);
    }

    // Orphan FEAT (every non-deprecated FEAT doc must appear in main table 特性 column as exact token)
    const allMainFeatTokens = new Set<string>();
    for (const t of mainTables) {
      const fi = colIndex(t.headers, '特性');
      if (fi < 0) continue;
      for (const r of nonAllDashRows(t)) {
        const cell = r.cells[fi] || '';
        const feats = extractIds(cell, 'FEAT');
        for (const f of feats) {
          allMainFeatTokens.add(f);
          if (!ctx.validIds.has(f)) {
            pushOn('TRACE-ORPHAN-MATRIX', matrix.relPath, r.line, `矩阵主表“特性”列引用了不存在的特性编号 ${f}`);
          }
        }
      }
    }

    for (const d of ctx.docs) {
      if (d.type !== 'FEAT' || d.status === 'deprecated' || !d.code) continue;
      if (!targetCodeSet.has(d.code) && opts.explicitPathsGiven) continue;
      if (!allMainFeatTokens.has(d.code)) {
        pushOn('TRACE-ORPHAN-MATRIX', d, 1, `特性 ${d.code} 未作为结构化行出现在追溯矩阵主表（table:${MATRIX_CONTRACT.mainTableAnchor}）中，属于孤立特性`);
      }
    }

    // TRACE-TR-RELEASE-STATE on matrix rows
    for (const t of mainTables) {
      const fi = colIndex(t.headers, '特性');
      const tri = colAny(t.headers, ['测试报告']);
      const relI = colAny(t.headers, ['发布版本']);
      const stI = colAny(t.headers, ['状态']);
      for (const r of nonAllDashRows(t)) {
        const st = stI >= 0 ? (r.cells[stI] || '').trim() : '';
        const feats = fi >= 0 ? extractIds(r.cells[fi] || '', 'FEAT') : [];
        if (feats.length === 0) continue;
        const relVal = relI >= 0 ? (r.cells[relI] || '').trim() : '';
        const needsTr = ['待测试', '已验收', '已上线'].includes(st);
        const needsRel = st === '已上线' || (relVal !== '' && !['—', '无', '待定', '未发布'].includes(relVal));

        if (needsTr) {
          const trDocs = tri >= 0 ? resolveTrDocs(r.cells[tri] || '', ctx) : [];
          if (trDocs.length === 0) {
            pushOn('TRACE-TR-RELEASE-STATE', matrix.relPath, r.line, `矩阵行状态为“${st}”，但测试报告列未匹配到任何 TR 文档：实际=${tri >= 0 ? r.cells[tri] : '(缺列)'}`);
          }
          for (const trDoc of trDocs) {
            if (trDoc.status !== 'effective') {
              pushOn('TRACE-TR-RELEASE-STATE', trDoc, 1, `矩阵状态为“${st}”，但关联测试报告 ${trDoc.code || trDoc.relPath} 的状态不是 effective（当前=${trDoc.status || '空'}）`);
            }
            const concl = String(trDoc.kv['准出结论'] || trDoc.fields['准出结论'] || '').trim();
            if (!['通过', '有条件通过'].includes(concl)) {
              pushOn('TRACE-TR-RELEASE-STATE', trDoc, 1, `测试报告【准出结论】必须为“通过”（或有有效例外的有条件通过），实际=${concl || '未填写'}`);
            } else if (concl === '有条件通过') {
              const exIds = Array.isArray(trDoc.frontmatter.exception_ids) ? trDoc.frontmatter.exception_ids.map(String) : [];
              if (!exIds.length || !exIds.every(id => isExceptionValid(ctx, id, false).ok)) {
                pushOn('TRACE-TR-RELEASE-STATE', trDoc, 1, `测试报告准出结论为“有条件通过”但未绑定有效 exception_ids`);
              }
            }
          }
        }

        if (needsRel) {
          for (const featId of feats) {
            const releases = ctx.docs.filter(rd => rd.type === 'RELEASE' && rd.status === 'effective');
            const matchingReleases = releases.filter(rd => {
              if (relVal && /^v\d+\.\d+/.test(relVal) && rd.code && rd.code !== relVal) return false;
              // Check structured release-scope table 特性 column exact token membership
              for (const rt of rd.tables) {
                if (rt.anchor !== 'release-scope' && !(rt.section.includes('发布范围') && colIndex(rt.headers, '特性') >= 0)) continue;
                const rfi = colIndex(rt.headers, '特性');
                if (rfi < 0) continue;
                for (const rr of nonAllDashRows(rt)) {
                  const tokens = expandRangeTokens(rr.cells[rfi] || '');
                  if (tokens.includes(featId)) return true;
                }
              }
              return false;
            });
            if (matchingReleases.length === 0) {
              pushOn('TRACE-TR-RELEASE-STATE', matrix.relPath, r.line, `特性 ${featId} 标记为上线/发布版本 ${relVal || '—'}，但未找到已生效（effective）RELEASE 的结构化发布范围表包含该特性`);
            }
          }
        }
      }
    }

    // TRACE-COVERAGE-ALL-ITEMS: exact 17 check items (checks21 + checks22)
    const checkTables = mTables.filter(t => colIndex(t.headers, '检查项') >= 0 && colIndex(t.headers, '结论') >= 0);
    const expectedItems = [...MATRIX_CONTRACT.checks21, ...MATRIX_CONTRACT.checks22];
    const foundMap = new Map<string, { row: any; t: any }>();
    for (const t of checkTables) {
      const ki = colIndex(t.headers, '检查项');
      for (const r of nonAllDashRows(t)) {
        const item = (r.cells[ki] || '').trim();
        if (!item || item === '—') continue;
        if (!foundMap.has(item)) foundMap.set(item, { row: r, t });
        else {
          pushOn('TRACE-COVERAGE-ALL-ITEMS', matrix.relPath, r.line, `追溯矩阵检查项重复：${item}`);
        }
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

  // ---- TRACE-COVERAGE-JUNIT: TC->AC validity, automation ID in JUnit & passed & batch match, every AC covered by >=1 TC ----
  runTraceCoverageJunit(ctx, opts, targetDocs, pushOn);

  return out;
}

function specRequiresField(d: Doc, field: string): boolean {
  return !!(d.spec?.requiredFields && Object.prototype.hasOwnProperty.call(d.spec.requiredFields, field));
}

function proseNodesOutsideTables(d: Doc): Array<{ text: string; line: number }> {
  const ranges = d.tables.map(t => ({ s: t.startOffset, e: t.endOffset }));
  return d.parsed.texts
    .filter(tn => tn.kind === 'text' && !ranges.some(r => tn.offset >= r.s && tn.offset <= r.e))
    .map(tn => ({ text: tn.text, line: tn.line }));
}

export function extractLoosePrefixedTokens(text: string): string[] {
  const s = String(text || '').replace(/`/g, ' ');
  const out = new Set<string>();
  // Expand ranges first (e.g., FR-AUTH-01-01~03)
  for (const r of expandRangeTokens(s)) out.add(r);
  // Preserve decimal dots inside TR codes like TR-AUTH-v1.0 while stripping trailing sentence dots/dashes
  const re = /(?<![A-Za-z0-9-])((?:PRD|MOD|FEAT|FR|BR|GBR|AC|IF|MSG|TD|ADR|API|DB|UIUX|TASK|TP|TC|TR|BUG|CR|INC|SEC|REVIEW|EX)-[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)(?![A-Za-z0-9-])/g;
  for (const m of s.matchAll(re)) {
    let tok = m[1].replace(/[-.]+$/g, '');
    if (kindByPrefix(tok)) out.add(tok);
  }
  return Array.from(out);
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

/**
 * 共享 JUnit 证据结构校验（inspectJunitEvidence 与 lint --junit 同口径）：
 * 必须良构 XML（根 testsuite/testsuites）、实际解析出 >=1 个 testcase、无 failure/error/skipped 坏标签且全部 passed。
 */
export function validateJunitEvidenceXml(xmlRaw: string): { ok: boolean; reason?: string; cases: JUnitCase[]; badTags: string[] } {
  const wf = checkWellFormedXml(xmlRaw);
  if (!wf.ok) return { ok: false, reason: wf.reason || 'XML 非良构', cases: [], badTags: [] };
  const cases = parseJUnitXml(xmlRaw);
  if (cases.length === 0) return { ok: false, reason: 'XML 中无 testcase', cases, badTags: [] };
  const badTags = junitBadTags(xmlRaw);
  if (badTags.length > 0 || cases.some((c) => !c.passed)) {
    return { ok: false, reason: badTags.length > 0 ? `包含 ${badTags.join('/')} 标签` : '存在未通过 testcase', cases, badTags };
  }
  return { ok: true, cases, badTags };
}

function loadJUnitPaths(source: string, repoRoot: string): string[] {
  const abs = path.isAbsolute(source) ? source : path.resolve(repoRoot, source);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [abs];
  const out: string[] = [];
  for (const f of fs.readdirSync(abs).sort()) {
    if (f.endsWith('.xml')) out.push(path.join(abs, f));
  }
  return out;
}

function runTraceCoverageJunit(
  ctx: RepoContext,
  opts: TraceOptions,
  targetDocs: Doc[],
  pushOn: (ruleId: string, d: Doc | string, line: number, msg: string, extra?: any) => void
) {
  const targetAbsSet = new Set(targetDocs.map(d => d.absPath));
  const targetFeatIds = new Set(targetDocs.filter(d => d.type === 'FEAT').map(d => d.code).filter(Boolean) as string[]);

  // 1. Gather per-TC row records
  interface CaseRec { doc: Doc; line: number; tcId: string; acIds: string[]; autoIds: string[]; manual: boolean; result: string; evidence: string; }
  const caseRecs: CaseRec[] = [];
  const coveredAcToTc = new Map<string, CaseRec[]>();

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

        // Forbidden non-coverage phrases in 关联验收标准 column (E06 fix)
        if (inTarget && aci >= 0 && /不覆盖|未覆盖|不含|不涉及|暂不测试/.test(acCell)) {
          pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】的“关联验收标准”列包含“不覆盖/未覆盖”等否定字样（${acCell}），不得计入覆盖`);
        }

        const acIds = aci >= 0 ? extractIds(acCell, 'AC') : [];
        if (inTarget && aci >= 0 && acIds.length === 0) {
          pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】未在“关联验收标准”列填写任何合法 AC 编号（实际=${acCell || '(空)'}）`);
        }
        for (const ac of acIds) {
          const acDefs = (ctx.rowDefs.get(ac) || []).filter(o => o.kind === 'AC');
          if (inTarget && acDefs.length === 0) {
            pushOn('TRACE-COVERAGE-JUNIT', d, r.line, `用例【${tcId}】关联的 AC【${ac}】在全库结构化 AC 表中不存在`);
          }
          if (!coveredAcToTc.has(ac)) coveredAcToTc.set(ac, []);
          const rec: CaseRec = { doc: d, line: r.line, tcId, acIds, autoIds: [], manual: false, result, evidence };
          coveredAcToTc.get(ac)!.push(rec);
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
        caseRecs.push({ doc: d, line: r.line, tcId, acIds, autoIds, manual, result, evidence });
      }
    }
  }

  // 2. Every structured AC must be covered by at least 1 non-forbidden TC link (for FEATs in scope)
  const allAcDefs = Array.from(ctx.rowDefs.entries()).filter(([, occ]) => occ.some(o => o.kind === 'AC'));
  for (const [acId, occ] of allAcDefs) {
    const defOcc = occ.find(o => o.kind === 'AC')!;
    const ownerDoc = defOcc.doc;
    if (opts.explicitPathsGiven && !targetFeatIds.has(ownerDoc.code || '') && !targetAbsSet.has(ownerDoc.absPath)) continue;
    const linkers = (coveredAcToTc.get(acId) || []).filter(c => {
      const forbidden = /不覆盖|未覆盖|不含|不涉及|暂不测试/.test((c.doc.tables.flatMap(t => {
        const ai = colIndex(t.headers, '关联验收标准');
        return ai >= 0 && c.acIds.includes(acId) ? t.rows.filter(r => r.line === c.line).map(r => r.cells[ai]) : [];
      }).join(' ')));
      return !forbidden;
    });
    if (linkers.length === 0) {
      pushOn('TRACE-COVERAGE-JUNIT', ownerDoc, defOcc.line, `验收标准 ${acId} 未被任何测试用例在“关联验收标准”列有效引用（孤立 AC / 未覆盖）`);
    }
  }

  // 3. JUnit verification per TR with JUnit 证据 + explicit --junit
  const trDocs = ctx.docs.filter(d => d.type === 'TR');
  for (const tr of trDocs) {
    const junitCell = String(tr.kv['JUnit 证据'] || tr.fields['JUnit 证据'] || '').trim();
    const batch = String(tr.kv['测试批次'] || tr.fields['测试批次'] || '').trim();
    const isEffectiveOrTested = tr.status === 'effective' || ['待测试', '已验收', '已上线'].includes(String(tr.kv['矩阵状态'] || ''));
    const shouldVerify = junitCell && !['—', '无', '待补'].includes(junitCell);
    if (!shouldVerify) continue;
    // If TR references specific TC docs or features, scope verification to those; else verify against explicit target TCs
    const junitFiles = loadJUnitPaths(junitCell, ctx.repoRoot);
    if (junitFiles.length === 0) {
      pushOn('TRACE-COVERAGE-JUNIT', tr, 1, `测试报告 ${tr.code || tr.relPath} 登记的“JUnit 证据”路径不存在或无 XML 文件：${junitCell}`);
      continue;
    }
    const allCases = junitFiles.flatMap(f => parseJUnitXml(fs.readFileSync(f, 'utf8')));
    if (opts.requireJunitProvenance) verifyJunitProvenance(ctx, junitFiles, opts, tr, 1, pushOn);
    const casesForTr = caseRecs.filter(c => {
      if (opts.explicitPathsGiven && !targetAbsSet.has(c.doc.absPath)) return false;
      // Scope by feature field if TR lists features, or TC filename mention in 测试用例集
      const coveredFeatCell = String(tr.kv['覆盖特性'] || tr.fields['覆盖特性'] || '');
      const featTokens = extractIds(coveredFeatCell, 'FEAT');
      const tcFeatTokens = extractIds(String(c.doc.fields['特性'] || ''), 'FEAT');
      const tcSetCell = String(tr.kv['测试用例集'] || '');
      if (featTokens.length > 0 && tcFeatTokens.length > 0) return tcFeatTokens.some(f => featTokens.includes(f));
      if (tcSetCell && tcSetCell.includes(path.basename(c.doc.relPath))) return true;
      return opts.junit ? true : false; // default when TR has no feature info and only TR JUnit: don't blast all unrelated TCs
    });

    verifyCasesAgainstJunit(casesForTr, allCases, batch, pushOn);
  }

  // 4. Explicit --junit CLI param verifies all (target) TC automated cases against provided JUnit
  if (opts.junit) {
    const files = loadJUnitPaths(opts.junit, ctx.repoRoot);
    if (files.length === 0) {
      const anchor = targetDocs[0] || trDocs[0] || ctx.docs[0];
      if (anchor) pushOn('TRACE-COVERAGE-JUNIT', anchor, 1, `--junit 指定路径不存在或不含 XML：${opts.junit}`);
    } else {
      const allCases = files.flatMap(f => parseJUnitXml(fs.readFileSync(f, 'utf8')));
      if (opts.requireJunitProvenance) verifyJunitProvenance(ctx, files, opts, targetDocs[0] || trDocs[0] || ctx.docs[0], 1, pushOn);
      const targetCases = caseRecs.filter(c => !opts.explicitPathsGiven || targetAbsSet.has(c.doc.absPath));
      verifyCasesAgainstJunit(targetCases, allCases, '', pushOn);
    }
  }
}

function verifyCasesAgainstJunit(
  cases: Array<{ doc: Doc; line: number; tcId: string; acIds: string[]; autoIds: string[]; manual: boolean }>,
  junitCases: JUnitCase[],
  requiredBatch: string,
  pushOn: (ruleId: string, d: Doc | string, line: number, msg: string, extra?: any) => void
) {
  const hasBatch = !!requiredBatch && requiredBatch !== '—';
  for (const c of cases) {
    if (c.manual) continue;
    for (const autoId of c.autoIds) {
      const candidates = (tc: JUnitCase) => {
        const plainName = tc.name.replace(/\(.*\)$/, '').trim();
        return [tc.name.trim(), plainName, `${tc.classname}#${tc.name}`.trim(), `${tc.classname}#${plainName}`, `${tc.classname}.${plainName}`].filter(Boolean);
      };
      const matching = junitCases.filter(tc => candidates(tc).includes(autoId));
      if (matching.length === 0) {
        pushOn('TRACE-COVERAGE-JUNIT', c.doc, c.line, `用例【${c.tcId}】关联 AC【${c.acIds.join(',')}】的自动化测试标识【${autoId}】在 JUnit 证据中不存在（未实际执行或标识伪造）`, { expected: autoId, actual: 'JUnit 无此 testcase' });
        continue;
      }
      const batchMatched = hasBatch ? matching.filter(tc => tc.suiteNames.includes(requiredBatch)) : matching;
      if (batchMatched.length === 0) {
        pushOn('TRACE-COVERAGE-JUNIT', c.doc, c.line, `自动化测试【${autoId}】存在于 JUnit，但测试批次不匹配：TR 要求批次=${requiredBatch}，JUnit testsuite 名称/ID=${Array.from(new Set(matching.flatMap(tc => tc.suiteNames))).join(',')}`);
        continue;
      }
      const passed = batchMatched.some(tc => tc.passed);
      if (!passed) {
        pushOn('TRACE-COVERAGE-JUNIT', c.doc, c.line, `自动化测试【${autoId}】在对应 JUnit 批次中存在但结果为失败/错误/跳过（未通过）`);
      }
    }
  }
}
