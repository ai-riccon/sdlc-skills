/**
 * L2 机器规则测试电池（38 条机器规则，每条 1 个正例 + >=3 个独立构造的反例）。
 * 设计原则：
 * 1) 纯函数模块，不依赖 node:test，可被 L2（unit.test.mjs）与 L4（变异测试 runner）在同进程内直接调用；
 * 2) 所有门禁执行均通过传入的 lib.runGate（L2 传正式 LIB，L4 传被注入变异的引擎 bundle），绝不硬编码 fixtures.LIB.runGate；
 * 3) 正例要求目标 rule_id 0 findings 且 exitCode === 0；反例要求目标 rule_id >=1 finding 且非豁免 exit 非零（exit2 规则严格断言 exitCode=2）；
 * 4) 所有字符串替换使用切片拼接或函数回调，杜绝 JS replace 的 $` 等模式展开污染；
 * 5) 测试数据中的 effective 文档均来自真实签发沙箱磁盘文件（L2 反例通过 filesOverride 临时变异内存视图，不改基线磁盘文件）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  getUnitBase, initKitSandbox, writeDoc, writeFileEnsured, readText, renderDoc,
  mustReplace, replaceLine, mutateInBlock, appendToSectionBody,
  mutateTableCell, appendTableRow, removeTableRow, removeFrontmatterBlock,
  setFrontmatterField, setFrontmatterNestedField, splitTableLine,
  SAMPLE_PLACEMENT, trackDir, TODAY_ISO, REPO_ROOT,
} from './fixtures.mjs';

const YAML = createRequire(path.join(REPO_ROOT, 'tools/gate/package.json'))('yaml');
const cloneYaml = (s) => YAML.parse(s);
const dumpYaml = (obj) => YAML.stringify(obj, { lineWidth: 0 });


let _branchRoot = null;
function getBranchRoot() {
  if (_branchRoot) return _branchRoot;
  const base = getUnitBase();
  const root = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), "sdlc-branch-root-")));
  fs.cpSync(base.root, root, { recursive: true });
  const featWrongNameRel = "docs/requirements/auth/wrongname.md";
  writeFileEnsured(path.join(root, featWrongNameRel), base.docsRaw.FEAT);
  const reviewWrongNameRel = "docs/00-governance/reviews/weird.md";
  writeFileEnsured(path.join(root, reviewWrongNameRel), base.reviewDoc.raw);
  const featFileMismatchRel = "docs/requirements/auth/auth-feat-02-password.md";
  writeFileEnsured(path.join(root, featFileMismatchRel), setFrontmatterField(base.docsRaw.FEAT, "code", "FEAT-AUTH-99"));
  const featDupCodeRel = "docs/requirements/auth/auth-feat-01-copy.md";
  writeFileEnsured(path.join(root, featDupCodeRel), base.docsRaw.FEAT);
  const delObj = renderDoc("DELIVERY", {});
  const delivRel = delObj.rel;
  writeFileEnsured(path.join(root, delivRel), delObj.raw);
  _branchRoot = { root, featWrongNameRel, reviewWrongNameRel, featFileMismatchRel, featDupCodeRel, delivRel, delivRaw: delObj.raw };
  return _branchRoot;
}

let _noMatrixRoot = null;
function getNoMatrixRoot() {
  if (_noMatrixRoot) return _noMatrixRoot;
  const base = getUnitBase();
  const root = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), "sdlc-no-matrix-")));
  fs.cpSync(base.root, root, { recursive: true });
  fs.rmSync(path.join(root, "docs/00-governance/traceability-matrix.md"), { force: true });
  _noMatrixRoot = { root };
  return _noMatrixRoot;
}

let _strictChainRoot = null;
/**
 * strict 模式 TC 锁定防伪夹具：复制基线沙箱并开启 strict（无 Function 数据伪造），
 * 用于验证手改 reviewed / 缺少人类签名终审卡链时 LINT-APPROVAL-STATE 与 TASK-UPSTREAM-NOT-EFFECTIVE 拒绝。
 */
function getStrictChainRoot() {
  if (_strictChainRoot) return _strictChainRoot;
  const base = getUnitBase();
  const root = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-strict-chain-root-')));
  fs.cpSync(base.root, root, { recursive: true });
  writeFileEnsured(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "rule-battery strict chain fixture"\n');
  _strictChainRoot = { root };
  return _strictChainRoot;
}

let _exceptionCompRoot = null;
/**
 * 例外补偿评审 TASK 正例夹具：复制基线沙箱、登记 licon human R10 公钥，并用真实 CLI
 * 生成以 draft TC 为目标的签名例外与自动补偿 TASK（规则运行仍走传入的 lib/变异引擎）。
 */
function getExceptionCompRoot() {
  if (_exceptionCompRoot) return _exceptionCompRoot;
  const base = getUnitBase();
  const root = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-exception-comp-')));
  fs.cpSync(base.root, root, { recursive: true });
  const pair = crypto.generateKeyPairSync('ed25519');
  const pub = JSON.stringify(pair.publicKey.export({ type: 'spki', format: 'pem' }));
  writeFileEnsured(path.join(root, '.sdlc/actors.yaml'), [
    'actors:',
    '  - id: licon',
    '    kind: human',
    '    name: 李聪',
    '    roles: [R1, R10]',
    `    public_key: ${pub}`,
    '    active: true',
    '',
  ].join('\n'));
  const cli = path.join(REPO_ROOT, 'tools/gate/dist/sdlc-gate.cjs');
  const targetRel = SAMPLE_PLACEMENT.TC.relPath;
  const now = Date.now();
  const created = new Date(now).toISOString();
  const expires = new Date(now + 2 * 86400000).toISOString();
  const comp = new Date(now + 3 * 86400000).toISOString();
  const id = 'EX-2026-901';
  const taskCode = 'TASK-EX-09-01';
  const argsBase = [
    '--file', targetRel, '--actor', 'licon', '--expires', expires, '--compensating-review', comp,
    '--reason', '补偿评审任务引用 draft 目标测试', '--id', id, '--task-code', taskCode, '--created-at', created,
  ];
  const payloadRun = spawnSync(process.execPath, [cli, 'exception-payload', ...argsBase, '--json'], { cwd: root, encoding: 'utf8' });
  if (payloadRun.status !== 0) throw new Error(`例外补偿夹具 payload 生成失败：${payloadRun.stdout}\n${payloadRun.stderr}`);
  const payload = JSON.parse(payloadRun.stdout).payload;
  const sig = crypto.sign(null, Buffer.from(payload, 'utf8'), pair.privateKey).toString('base64');
  const createRun = spawnSync(process.execPath, [cli, 'exception', 'create', ...argsBase, '--signature', sig, '--json'], { cwd: root, encoding: 'utf8' });
  if (createRun.status !== 0) throw new Error(`例外补偿夹具 create 失败：${createRun.stdout}\n${createRun.stderr}`);
  const createdJson = JSON.parse(createRun.stdout);
  _exceptionCompRoot = { root, taskRel: String(createdJson.compensating_task_path || 'docs/tasks/ex/ex-task-09-01-compensating-review.md') };
  return _exceptionCompRoot;
}

function taskWithReviewedTc() {
  return appendRowByHeader(getUnitBase().docsRaw.TASK, 'task-refs', {
    '引用的文档': SAMPLE_PLACEMENT.TC.relPath,
    '来源': '仓库',
    '定位': SAMPLE_PLACEMENT.TC.relPath,
    '版本': 'v1.0',
    '状态': '已评审',
    '需读章节': '§1',
    '校验值': '—',
  });
}

function h2AboveAnchor(raw, anchor) {
  const lines = String(raw).split("\n");
  const ai = lines.findIndex((l) => l.trim() === "<!-- table:" + anchor + " -->");
  if (ai < 0) throw new Error("未找到锚点 " + anchor);
  for (let i = ai - 1; i >= 0; i--) {
    if (lines[i].trim() === "<!-- table:" + anchor + " -->") continue;
    if (lines[i].startsWith("## ")) return lines[i].slice(3).trim();
  }
  throw new Error("锚点上方无 H2: " + anchor);
}

function replaceSectionWithBody(raw, h2Title, bodyText) {
  const lines = String(raw).split("\n");
  const startIdx = lines.findIndex((l) => l.trim() === "## " + h2Title);
  if (startIdx < 0) throw new Error("replaceSectionWithBody 未找到章节 ## " + h2Title);
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith("## ")) { endIdx = i; break; }
  }
  return [...lines.slice(0, startIdx + 1), "", bodyText, "", ...lines.slice(endIdx)].join("\n");
}

function renameTableHeader(raw, anchor, oldHeader, newHeader) {
  const lines = String(raw).split("\n");
  const ai = lines.findIndex((l) => l.trim() === "<!-- table:" + anchor + " -->");
  if (ai < 0) throw new Error("未找到表锚点 " + anchor);
  const hi = lines.findIndex((l, i) => i > ai && l.trim().startsWith("|"));
  if (hi < 0) throw new Error("表锚点后无表头 " + anchor);
  const cells = splitTableLine(lines[hi]);
  const ci = cells.indexOf(oldHeader);
  if (ci < 0) throw new Error("表头缺少列 " + oldHeader);
  cells[ci] = newHeader;
  lines[hi] = "| " + cells.join(" | ") + " |";
  return lines.join("\n");
}

function appendRowByHeader(raw, anchor, valueByHeader) {
  const lines = String(raw).split("\n");
  const ai = lines.findIndex((l) => l.trim() === "<!-- table:" + anchor + " -->");
  if (ai < 0) throw new Error("未找到表锚点 " + anchor);
  const hi = lines.findIndex((l, i) => i > ai && l.trim().startsWith("|"));
  const headers = splitTableLine(lines[hi]);
  const rows = [];
  for (let i = hi + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) rows.push(i);
  const insertAt = rows.length ? rows[rows.length - 1] + 1 : hi + 2;
  const cells = headers.map((h) => {
    if (Object.prototype.hasOwnProperty.call(valueByHeader, h)) return String(valueByHeader[h]).replace(/\|/g, "\\|");
    for (const [k, v] of Object.entries(valueByHeader)) if (h.includes(k)) return String(v).replace(/\|/g, "\\|");
    return "—";
  });
  const out = [...lines.slice(0, insertAt), "| " + cells.join(" | ") + " |", ...lines.slice(insertAt)];
  return out.join("\n");
}

function addEvidenceColToCheckTable(raw, anchor) {
  const lines = String(raw).split("\n");
  const ai = lines.findIndex((l) => l.trim() === "<!-- table:" + anchor + " -->");
  if (ai < 0) throw new Error("未找到表锚点 " + anchor);
  let hi = ai + 1;
  while (hi < lines.length && !lines[hi].trim().startsWith("|")) hi++;
  if (hi >= lines.length) throw new Error("锚点后无表头 " + anchor);
  lines[hi] = "| 检查项 | 判定方式 | 结论 | 证据 |";
  lines[hi + 1] = "| --- | --- | --- | --- |";
  for (let i = hi + 2; i < lines.length && lines[i].trim().startsWith("|"); i++) {
    const cells = splitTableLine(lines[i]);
    lines[i] = "| " + cells.join(" | ") + " | 已核对契约映射并留存证据 |";
  }
  return lines.join("\n");
}

function removeDdlColumn(raw, colName) {
  const lines = String(raw).split("\n");
  const start = lines.findIndex((l) => /CREATE\s+TABLE\b/i.test(l));
  if (start < 0) throw new Error("removeDdlColumn: 未找到 CREATE TABLE");
  const idx = lines.findIndex((l, i) => i > start && new RegExp("^\\s*`?" + colName + "`?\\s", "i").test(l));
  if (idx < 0) throw new Error("removeDdlColumn: 未找到列 " + colName);
  const out = [...lines.slice(0, idx), ...lines.slice(idx + 1)];
  for (let i = start; i < out.length - 1; i++) {
    if (out[i + 1].trim().startsWith(")")) { out[i] = out[i].replace(/,\s*$/, ""); break; }
  }
  return out.join("\n");
}

function setTrConcl(raw, concl, exIds) {
  let tr = setFrontmatterField(raw, "准出结论", concl);
  tr = replaceLine(tr, /^\*\*版本\*\*[：:]/, "**版本**：v0.1\n**准出结论**：" + concl);
  if (Array.isArray(exIds)) tr = setFrontmatterField(tr, "exception_ids", exIds);
  return tr;
}

function setWriteScopeYaml(raw, items) {
  const tl = String(raw).split("\n");
  const wi = tl.findIndex((l) => l.startsWith("write_scope:"));
  if (wi < 0) throw new Error("未找到 write_scope 行");
  let end = wi + 1;
  while (end < tl.length && /^\s+-\s+/.test(tl[end])) end++;
  return [...tl.slice(0, wi), "write_scope:", ...items.map((x) => "  - " + x), ...tl.slice(end)].join("\n");
}

/** 仅替换第一处匹配");
  const reBold = new RegExp("^\\*\\*" + esc + "\\*\\*[：:].*$", "m");
  if (reBold.test(s)) return replaceFirstRe(s, reBold, () => "**" + key + "**：" + value);
  const reRow = new RegExp("^\\|[ \\t]*" + esc + "[ \\t]*\\|[^\\n]*$", "m");
  if (reRow.test(s)) {
    return replaceFirstRe(s, reRow, (m) => {
      const cells = splitTableLine(m);
      cells[1] = value;
      return "| " + cells.join(" | ") + " |";
    });
  }
  throw new Error("setKvField 未找到键: " + key);
}

/** 仅替换第一处匹配（基于索引切片，绝不展开 $ 特殊字符），匹配不到抛错 */
export function replaceFirst(raw, search, replacement) {
  const s = String(raw);
  const i = s.indexOf(search);
  if (i < 0) throw new Error(`replaceFirst 未找到子串：${search.slice(0, 80)}`);
  return s.slice(0, i) + replacement + s.slice(i + search.length);
}

/** 仅替换第一处正则匹配（通过 m.index 切片拼接，绝不展开 $） */
export function replaceFirstRe(raw, re, replacerFn) {
  const s = String(raw);
  const m = re.exec(s);
  if (!m) throw new Error(`replaceFirstRe 未匹配正则：${re}`);
  const rep = typeof replacerFn === 'function' ? replacerFn(m[0], ...m.slice(1)) : m[0].replace(re, replacerFn);
  return s.slice(0, m.index) + rep + s.slice(m.index + m[0].length);
}

function replaceNthLineRaw(raw, lineIdx, newLine) {
  const lines = raw.split('\n');
  lines[lineIdx] = newLine;
  return lines.join('\n');
}

/** 复制指定锚点表的第一个数据行紧接其后（制造完全相同的定义编号重复） */
function duplicateFirstDataRow(raw, anchor) {
  const lines = String(raw).split('\n');
  const ai = lines.findIndex((l) => l.trim() === `<!-- table:${anchor} -->`);
  if (ai < 0) throw new Error(`未找到表锚点：${anchor}`);
  let hi = -1;
  for (let i = ai + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('## ')) break;
    if (t.startsWith('|') && t.endsWith('|')) { hi = i; break; }
  }
  if (hi < 0) throw new Error(`锚点 ${anchor} 后无表格`);
  const rowLine = lines[hi + 2];
  if (!rowLine || !rowLine.trim().startsWith('|')) throw new Error(`表 ${anchor} 无数据行可复制`);
  lines.splice(hi + 3, 0, rowLine);
  return lines.join('\n');
}

/** 找到含指定列名的表格并复制其第 rowIndex 个数据行 */
function duplicateRowInHeaderTable(raw, headerCell, rowIndex = 0) {
  const lines = String(raw).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith('|') || !t.endsWith('|')) continue;
    const hs = splitTableLine(t);
    if (!hs.includes(headerCell)) continue;
    if (!(lines[i + 1] || '').includes('---')) continue;
    const targetIdx = i + 2 + rowIndex;
    const target = lines[targetIdx];
    if (!target || !target.trim().startsWith('|')) throw new Error(`表 ${headerCell} 缺少第 ${rowIndex} 数据行`);
    lines.splice(targetIdx + 1, 0, target);
    return lines.join('\n');
  }
  throw new Error(`未找到含列【${headerCell}】的表格`);
}

/** 删除含指定列名表格的第 rowIndex 个数据行 */
function removeRowInHeaderTable(raw, headerCell, rowIndex = 0) {
  const lines = String(raw).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith('|') || !t.endsWith('|')) continue;
    const hs = splitTableLine(t);
    if (!hs.includes(headerCell)) continue;
    if (!(lines[i + 1] || '').includes('---')) continue;
    const targetIdx = i + 2 + rowIndex;
    if (!lines[targetIdx] || !lines[targetIdx].trim().startsWith('|')) throw new Error(`表 ${headerCell} 缺少第 ${rowIndex} 数据行`);
    lines.splice(targetIdx, 1);
    return lines.join('\n');
  }
  throw new Error(`未找到含列【${headerCell}】的表格`);
}

/** 在指定 H2 章节的第一张表格末尾追加一行（首列填 firstCell，其余填占位实值） */
function appendRowToSectionFirstTable(raw, sectionKeyword, firstCell) {
  const lines = String(raw).split('\n');
  const si = lines.findIndex((l) => l.startsWith('## ') && l.includes(sectionKeyword));
  if (si < 0) throw new Error(`未找到含【${sectionKeyword}】的 H2 章节`);
  let hi = -1;
  for (let i = si + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('## ')) break;
    if (t.startsWith('|') && t.endsWith('|')) { hi = i; break; }
  }
  if (hi < 0) throw new Error(`章节【${sectionKeyword}】下无表格`);
  const cols = splitTableLine(lines[hi]).length;
  let last = hi + 1;
  while (last + 1 < lines.length && lines[last + 1].trim().startsWith('|')) last++;
  const row = [` ${firstCell} `, ...Array(cols - 1).fill(' 核对记录 ')];
  const lineStr = `|${row.join('|')}|`;
  lines.splice(last + 1, 0, lineStr);
  return lines.join('\n');
}

/** 通用门禁执行包装：通过 lib.runGate 执行（可被 L4 变异引擎直接复用） */
export function runGateWith(lib, repoRoot, spec = {}) {
  const filesOverride = new Map();
  if (spec.overlay) {
    for (const [rel, content] of Object.entries(spec.overlay)) {
      if (content === undefined || content === null) continue;
      const abs = path.isAbsolute(rel) ? rel : path.join(repoRoot, rel);
      filesOverride.set(abs, content);
    }
  }
  const command = spec.command || (spec.families && !spec.families.includes('lint') ? (spec.families.includes('trace') ? 'trace' : 'exec') : 'lint');
  const runOpts = {
    repoRoot,
    cwd: spec.cwd || repoRoot,
    command,
    paths: spec.paths,
    rules: spec.rules,
    excludeRules: spec.excludeRules,
    junit: spec.junit,
    openapi: spec.openapi,
    branch: spec.branch,
    task: spec.task,
    changedFiles: spec.changedFiles,
    failOnWarn: Boolean(spec.failOnWarn),
    skipKitLock: spec.skipKitLock !== undefined ? spec.skipKitLock : true,
    filesOverride: filesOverride.size ? filesOverride : undefined,
  };
  if (spec.families !== undefined) runOpts.families = spec.families;
  if (spec.callerPackVersion !== undefined) runOpts.callerPackVersion = spec.callerPackVersion;
  if (spec.requireKitManifest !== undefined) runOpts.requireKitManifest = spec.requireKitManifest;
  if (spec.execAction !== undefined) runOpts.execAction = spec.execAction;
  if (spec.base !== undefined) runOpts.base = spec.base;
  return lib.runGate(runOpts);
}

const JUNIT_PASS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="CardFreezeServiceTest" tests="1" failures="0" errors="0" skipped="0">
  <testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption" time="0.012"/>
</testsuite>
`;
const JUNIT_MISSING_XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="CardFreezeServiceTest" tests="1" failures="0" errors="0" skipped="0">
  <testcase classname="com.riccon.auth.CardFreezeServiceTest" name="someOtherTest" time="0.012"/>
</testsuite>
`;
const JUNIT_FAIL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="CardFreezeServiceTest" tests="1" failures="1" errors="0" skipped="0">
  <testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption" time="0.012">
    <failure message="expected consumption rejected but succeeded">AssertionError</failure>
  </testcase>
</testsuite>
`;

let _extraRoot = null;
/** 附带 ADR / TR / 关闭态合规 CR / FEAT(draft) 的扩展沙箱（物理磁盘只建一次，负例均用 overlay） */
export function getExtraRoot(lib) {
  if (_extraRoot) return _extraRoot;
  const root = initKitSandbox({ prefix: 'sdlc-l2-extra-' });
  writeDoc(root, 'FEAT');
  const adr = writeDoc(root, 'ADR');
  const cr = renderDoc('CR').raw;
  const crSpec = lib.STATUS.cr;
  const hardUnsettled = new Set(crSpec.unsettledConclusions || []);
  const settledConcl = (!hardUnsettled.has('已完成') && crSpec.conclusionEnum.includes('已完成')) ? '已完成' : crSpec.conclusionEnum.find((c) => !hardUnsettled.has(c));
  const confirmOk = crSpec.confirmEnum.includes('已确认') ? '已确认' : crSpec.confirmEnum[0];
  let crClean = cr;
  crClean = setFrontmatterField(crClean, 'root_cause_stage', 'implementation');
  crClean = setFrontmatterField(crClean, 'escaped_upstream_doc', '—');
  crClean = setFrontmatterField(crClean, 'should_gate_have_caught', 'novel');
  crClean = setFrontmatterField(crClean, '结论', settledConcl);
  crClean = setFrontmatterField(crClean, '提出方确认', confirmOk);
  crClean = replaceLine(crClean, /^\| 结论 \|/, `| 结论 | ${settledConcl} |`);
  crClean = replaceLine(crClean, /^\| 提出方确认 \|/, `| 提出方确认 | ${confirmOk} |`);
  if (settledConcl === '已完成') crClean += '\n\n结清证据：commit abcd1234；MR !1；JUnit 实测通过；证据链已归档。\n';
  const crRel = SAMPLE_PLACEMENT.CR.relPath;
  writeFileEnsured(path.join(root, crRel), crClean);
  const tr = writeDoc(root, 'TR');
  const ctx = lib.buildRepoContext({ repoRoot: root });
  const trDoc = ctx.docs.find((d) => d.type === 'TR');
  _extraRoot = {
    root,
    adrRel: adr.rel,
    adrRaw: readText(path.join(root, adr.rel)),
    crRel,
    crRaw: crClean,
    trRel: tr.rel,
    trRaw: readText(path.join(root, tr.rel)),
    trCode: trDoc?.code || SAMPLE_PLACEMENT.TR.code,
    crSettledConcl: settledConcl,
    crUnsettled: (crSpec.unsettledConclusions || [])[0] || '待评审',
    crConfirmOk: confirmOk,
    matrixRel: 'docs/00-governance/traceability-matrix.md',
  };
  writeFileEnsured(path.join(root, _extraRoot.matrixRel), readText(path.join(getUnitBase().root, _extraRoot.matrixRel)));
  return _extraRoot;
}

let _envRoots = null;
export function getEnvRoots() {
  if (_envRoots) return _envRoots;
  // 1) 干净空环境（仅有模板目录下一个 README，0 篇受管文档）
  const emptyRoot = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-env-empty-')));
  writeFileEnsured(path.join(emptyRoot, 'docs/00-governance/templates/README.md'), '# 模板目录说明\n\n本目录模板不是受检交付物。\n');
  // 2) 未识别文档环境（3 种不同形态的未识别 .md）
  const unrecRoot = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-env-unrec-')));
  const unrecRels = ['docs/requirements/auth/note-a.md', 'docs/requirements/auth/note-b.md', 'docs/requirements/auth/note-c.md'];
  writeFileEnsured(path.join(unrecRoot, unrecRels[0]), '# 随手记录\n\n团队口头沟通备忘，非受控模板。\n');
  writeFileEnsured(path.join(unrecRoot, unrecRels[1]), '---\nauthor: 李聪\n---\n\n# 无编号备忘\n\n无受控编号。\n');
  writeFileEnsured(path.join(unrecRoot, unrecRels[2]), '---\ncode: WHATEVER-XYZ-99\n---\n\n# 未知编号\n\n不存在的文档类型。\n');
  // 3) JUnit 证据临时 XML 文件（真实物理路径供 TRACE-COVERAGE-JUNIT 磁盘加载）
  const junitDir = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-junit-')));
  const junitPass = path.join(junitDir, 'junit-pass.xml');
  const junitMissing = path.join(junitDir, 'junit-missing.xml');
  const junitFail = path.join(junitDir, 'junit-fail.xml');
  const junitEmpty = path.join(junitDir, 'junit-empty.xml');
  const junitBad = path.join(junitDir, 'junit-bad.xml');
  fs.writeFileSync(junitPass, JUNIT_PASS_XML, 'utf8');
  fs.writeFileSync(junitMissing, JUNIT_MISSING_XML, 'utf8');
  fs.writeFileSync(junitFail, JUNIT_FAIL_XML, 'utf8');
  fs.writeFileSync(junitEmpty, '', 'utf8');
  fs.writeFileSync(junitBad, '<testsuites><testsuite name="S"><testcase name="t"/></testsuite>', 'utf8');
  _envRoots = { emptyRoot, unrecRoot, unrecRels, junitPass, junitMissing, junitFail, junitDir, junitEmpty, junitBad };
  return _envRoots;
}

/**
 * 38 条机器规则测试用例定义。
 * 每项定义：pos(c) 返回 GateResult；neg 数组每项 { name, run(c) => GateResult, exitCode?: number }。
 * c.run(spec) 默认强制注入 rules: [ruleId]；c.runAt(root, spec) 在指定沙箱根上运行。
 */
export function buildCaseDefs(lib) {
  const base = getUnitBase();
  const B = base.rels;
  const feat = () => base.docsRaw.FEAT;
  const mod = () => base.docsRaw.MOD;
  const prd = () => base.docsRaw.PRD;
  const td = () => base.docsRaw.TD;
  const api = () => base.docsRaw.API;
  const db = () => base.docsRaw.DB;
  const tc = () => base.docsRaw.TC;
  const task = () => base.docsRaw.TASK;
  const mat = () => base.matrixRaw;
  const oapi = () => base.openapiRaw;
  const featAbs = base.rels.FEAT;

  const P2_RULES = [];

  const def = (ruleId, pos, negatives) => ({ ruleId, pos, neg: negatives });

  P2_RULES.push(
    def('GATE-ENV-NO-DOCS',
      (c) => c.run({ paths: [B.FEAT], command: 'lint' }),
      [
        { name: '显式不存在的项目根目录', run: (c) => { const e = getEnvRoots(); return c.runAt(path.join(e.emptyRoot, 'no-such-root'), { command: 'lint' }); }, exitCode: 2 },
        { name: '默认扫描 0 篇受管文档', run: (c) => { const e = getEnvRoots(); return c.runAt(e.emptyRoot, { command: 'lint' }); }, exitCode: 2 },
        { name: '显式路径指向非受检 Markdown 的 .json 文件致 targetDocs=0', run: (c) => c.runAt(c.base.root, { command: 'lint', paths: ['docs/00-governance/kit-manifest.json'] }), exitCode: 2 },
      ]),

    def('GATE-ENV-UNRECOGNIZED',
      (c) => c.run({ paths: [B.FEAT], command: 'lint' }),
      [
        ...[0, 1, 2].map((i) => ({
          name: `未识别受管目录下普通 md 文档变体 ${i + 1}`,
          run: (c) => { const e = getEnvRoots(); return c.runAt(e.unrecRoot, { command: 'lint', paths: [e.unrecRels[i]] }); },
          exitCode: 2,
          messageIncludes: '篇文档全部无法识别文档类型',
        })),
        { name: '--rules 传未知 rule_id 必须 fail-closed', exitCode: 2, messageIncludes: '未知 rule_id', run: (c) => c.run({ paths: [B.FEAT], rules: ['NO-SUCH-RULE-XYZ'] }) },
        { name: '--exclude-rules 传未知 rule_id 必须 fail-closed', exitCode: 2, messageIncludes: '未知 rule_id', run: (c) => c.run({ paths: [B.FEAT], excludeRules: ['NO-SUCH-RULE-XYZ'] }) },
        { name: 'exec 未知子动作必须 fail-closed', exitCode: 2, messageIncludes: '未知 exec 子动作', run: (c) => c.run({ command: 'exec', families: ['exec'], execAction: 'bogus-action', paths: [B.FEAT] }) },
        { name: 'check-diff --base 选项型注入值 fail-closed', exitCode: 2, messageIncludes: '--base', run: (c) => c.lib.runCheckDiff({ repoRoot: c.base.root, base: '--output=injected-out.txt', command: 'check' }) },
        { name: 'check-diff --base 选项型注入值即使带 --files 也 fail-closed', exitCode: 2, messageIncludes: '--base', run: (c) => c.lib.runCheckDiff({ repoRoot: c.base.root, base: '--output=injected-out.txt', files: ['README.md'], command: 'check' }) },
      ]),

    def('LINT-FRONTMATTER-SCHEMA',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: 'frontmatter.status 非法枚举值', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'status', 'bogus-invalid-status') } }) },
        { name: 'frontmatter.version 缺 v 前缀', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'version', '1.0') } }) },
        { name: '必填字段 所属模块 置为空串', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), '所属模块', '') } }) },
        { name: '正文摘要行与 frontmatter 不同步', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: replaceLine(feat(), /^\*\*版本\*\*[：:]/, '**版本**：v9.9') } }) },
      ]),

    def('LINT-ID-CONSISTENCY',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: 'FEAT 编号域与所属模块不一致', run: (c) => { let r = setFrontmatterField(feat(), '所属模块', 'MOD-PAY'); return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: r } }); } },
        { name: 'AC 编号域与特性编号前缀不一致', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '编号', 'AC-BILL-01-01') } }) },
        { name: 'ADR H1 标题编号与文档编号不一致', run: (c) => { const x = getExtraRoot(c.lib); return c.runAt(x.root, { paths: [x.adrRel], overlay: { [x.adrRel]: replaceFirstRe(x.adrRaw, /^# .+$/m, () => '# ADR-9999 被改乱的标题编号') } }); } },
      ]),

    def('LINT-ID-REPO-UNIQUE',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '同一特性内 FR 行定义重复', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: duplicateFirstDataRow(feat(), 'fr-list') } }) },
        { name: '同一特性内 AC 行定义重复', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: duplicateFirstDataRow(feat(), 'acceptance') } }) },
        { name: 'MOD 内 BR 行定义重复', run: (c) => c.run({ paths: [B.MOD], overlay: { [B.MOD]: duplicateFirstDataRow(mod(), 'rule-list') } }) },
      ]),

    def('LINT-ID-FORMAT-NO-SKIP',
      (c) => c.run({ paths: [B.PRD] }),
      [
        { name: 'PRD code 段位数不符 PRD-NNN', run: (c) => c.run({ paths: [B.PRD], overlay: { [B.PRD]: setFrontmatterField(prd(), 'code', 'PRD-1') } }) },
        { name: 'AC 编号列缺末尾段格式非法', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '编号', 'AC-AUTH-01') } }) },
        { name: '对应 FR 列错填 AC 类型编号', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '对应 FR', 'AC-AUTH-01-01') } }) },
        { name: 'frontmatter code 附带中文说明尾巴', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mustReplace(feat(), 'code: FEAT-AUTH-01', 'code: "FEAT-AUTH-01（登录特性）"') } }) },
      ]),

    def('LINT-TEMPLATE-VERSION',
      (c) => c.run({ paths: [B.FEAT] }),
      ['v1.9', '2.0', ''].map((tv, i) => ({
        name: `template_version 异常变体 ${i + 1}（${tv || '(空)'}）`,
        run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'template_version', tv) } }),
      }))),

    def('LINT-SECTIONS-EXACT',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '修改第 3 个 H2 标题文本', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mustReplace(feat(), '## 3. 范围', '## 3. 范围调整') } }) },
        { name: '交换第 2 与第 3 个 H2 顺序', run: (c) => {
          let r = mustReplace(feat(), '## 2. 前置条件', '## __TEMP_SWAP_H2__');
          r = mustReplace(r, '## 3. 范围', '## 2. 前置条件');
          r = mustReplace(r, '## __TEMP_SWAP_H2__', '## 3. 范围');
          return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: r } });
        } },
        { name: '章节标题齐全但正文为空壳', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: replaceSectionEmpty(feat(), '3. 范围') } }) },
      ]),

    def('LINT-TABLE-ALL-NOT-FIRST',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '删除 fr-list 表锚点注释', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mustReplace(feat(), '<!-- table:fr-list -->', '<!-- anchor-removed -->') } }) },
        { name: '删除唯一数据行使 minRows 不达标', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: removeTableRow(feat(), 'fr-list', 0) } }) },
        { name: '非空行主键列填破折号 —', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'fr-list', 0, '编号', '—') } }) },
      ]),

    def('LINT-PLACEHOLDER-ZERO',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '反引号内尖括号占位不豁免', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '密码规则补充说明：`<请填写密码最小长度阈值>`。') } }) },
        { name: '45+ 字符长尖括号占位', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '补充约束：<' + '待补充的详细业务规则描述内容'.repeat(4) + '>。') } }) },
        { name: '下划线空白签字占位符', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '负责人签字确认：____（待签署处留空）') } }) },
      ]),

    def('LINT-AC-TESTABLE',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '预期结果包含模糊词“正常”', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '系统处理正常且体验友好') } }) },
        { name: 'AC 引用本特性未定义的 FR', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '对应 FR', 'FR-AUTH-01-99') } }) },
        { name: '新增 FR 未被任何 AC 覆盖', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendTableRow(feat(), 'fr-list', ['FR-AUTH-01-02', '支持密码找回申请登记', 'P1']) } }) },
      ]),

    def('LINT-REVIEW-INDEPENDENCE',
      (c) => c.run({ paths: [base.reviewDoc.rel] }),
      [
        { name: 'REVIEW 评审模式非法值', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, 'review_mode', 'self-review-typo') } }) },
        { name: 'independent 评审人填 self', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, '评审人', 'self') } }) },
        { name: 'independent 评审人等于目标作者李聪', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, '评审人', '李聪') } }) },
        { name: '已生效文档 review.mode 降为 self-review', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'review', 'mode', 'self-review') } }) },
      ]),

    def('LINT-APPROVAL-STATE',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '已生效但 review.decision 被改为不通过', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'review', 'decision', '不通过') } }) },
        { name: '已生效但 approval 结论被改为不通过', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'review_decision', '不通过') } }) },
        { name: '已生效但开放问题表新增未闭环问题', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendTableRow(feat(), 'open-questions', ['9', '密码历史次数上限是否调整', '王芳', '2026-12-31', '待确认', 'open', '—']) } }) },
        { name: '有条件通过未绑定有效 exception_ids', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'review_decision', '有条件通过') } }) },
      ]),

    def('LINT-SIGNER-HUMAN',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '签字人为岗位角色代码 R10', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'signer_name', 'R10') } }) },
        { name: '签字日期为不存在的日历日 2026-02-31', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'signed_at', '2026-02-31T10:00:00+08:00') } }) },
        { name: '起草人李聪自签', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'signer_name', '李聪') } }) },
        { name: '签字日期晚于今天 2099-12-31', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'signed_at', '2099-12-31T10:00:00+08:00') } }) },
      ]),

    def('API-OPENAPI-PARSE',
      (c) => c.run({ openapi: B.OPENAPI }),
      [
        { name: 'OpenAPI YAML 语法未闭合', run: (c) => c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: 'openapi: 3.1.0\ninfo: {title: x, version: 1}\npaths:\n  /v1/x:\n    get: [unclosed\n' } }) },
        { name: 'openapi 版本降为 3.0.3', run: (c) => { const d = cloneYaml(oapi()); d.openapi = '3.0.3'; return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
        { name: '重复 operationId（getCardByNo 改为 freezeCard）', run: (c) => { const d = cloneYaml(oapi()); d.paths['/v1/cards/{cardNo}'].get.operationId = 'freezeCard'; return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
      ]),

    def('API-CONTRACT-MATCH',
      (c) => c.run({ openapi: B.OPENAPI }),
      [
        { name: '路径违规加 /api 前缀', run: (c) => { const d = cloneYaml(oapi()); d.paths['/api/v1/cards/freeze'] = d.paths['/v1/cards/freeze']; delete d.paths['/v1/cards/freeze']; return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
        { name: 'Idempotency-Key 未声明 required: true', run: (c) => {
          const d = cloneYaml(oapi());
          const p = (d.paths['/v1/cards/freeze'].post.parameters || []).find((x) => x && x.name === 'Idempotency-Key');
          if (!p) throw new Error('OpenAPI post 参数中未找到 Idempotency-Key');
          p.required = false;
          return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } });
        } },
        { name: '响应包络 traceId 被改成禁用别名 trace_id', run: (c) => {
          const d = cloneYaml(oapi());
          const resp = d.paths['/v1/cards/freeze'].post.responses['200'].content['application/json'].schema;
          resp.properties.trace_id = resp.properties.traceId;
          delete resp.properties.traceId;
          resp.required = resp.required.map((r) => (r === 'traceId' ? 'trace_id' : r));
          return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } });
        } },
      ]),

    def('API-IF-IN-TD',
      (c) => c.run({ rules: ['API-IF-IN-TD'], families: ['lint'] }),
      [
        { name: '接口总览行出现未声明且未在 TD 登记的 IF', run: (c) => c.run({ rules: ['API-IF-IN-TD'], overlay: { [B.API]: mutateTableCell(api(), 'api-overview', 0, '接口项编号', 'IF-AUTH-02') } }) },
        { name: '头部关联接口项新增未在 TD 登记的 IF', run: (c) => c.run({ rules: ['API-IF-IN-TD'], overlay: { [B.API]: setFrontmatterField(api(), '关联接口项', 'IF-AUTH-01、IF-AUTH-03') } }) },
        { name: '从 TD if-registry 移除 IF 定义行使下游 API 悬空', run: (c) => c.run({ rules: ['API-IF-IN-TD'], overlay: { [B.TD]: removeTableRow(td(), 'if-registry', 0) } }) },
      ]),

    def('DB-LOGIC-DELETE',
      (c) => c.run({ rules: ['DB-LOGIC-DELETE'] }),
      [
        { name: 'DDL is_deleted 类型改成 int', run: (c) => c.run({ rules: ['DB-LOGIC-DELETE'], overlay: { [B.DB]: replaceFirstRe(db(), /is_deleted\s+tinyint/i, () => 'is_deleted int') } }) },
        { name: '索引表唯一索引字段包含 is_deleted', run: (c) => c.run({ rules: ['DB-LOGIC-DELETE'], overlay: { [B.DB]: mutateTableCell(db(), 'db-indexes', 0, '字段', 'card_no, is_deleted') } }) },
        { name: '表名使用禁用前缀 t_', run: (c) => c.run({ rules: ['DB-LOGIC-DELETE'], overlay: { [B.DB]: mutateTableCell(db(), 'db-tables', 0, '表名', 't_card_freeze_record') } }) },
      ]),

    def('TRACE-GRAPH-FIELDS-ONLY',
      (c) => c.run({ families: ['trace'] }),
      [
        { name: 'FEAT 依赖表手工声明“被依赖”反向边', run: (c) => c.run({ families: ['trace'], paths: [B.FEAT], overlay: { [B.FEAT]: appendTableRow(feat(), 'dependency', ['被依赖', 'FEAT-AUTH-01', '反向依赖自证行', '阻塞合并']) } }) },
        { name: 'FEAT 依赖表引用不存在的特性对象', run: (c) => c.run({ families: ['trace'], paths: [B.FEAT], overlay: { [B.FEAT]: appendTableRow(feat(), 'dependency', ['依赖', 'FEAT-AUTH-99', '依赖不存在的特性', '影响登录']) } }) },
        { name: '正文引用不存在的规范编号字面量', run: (c) => c.run({ families: ['trace'], paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '补充关联说明：本特性兼容历史需求 PRD-999 的全部约束。') } }) },
        { name: 'TD trace-map 业务规则列填不存在的 BR', run: (c) => c.run({ families: ['trace'], overlay: { [B.TD]: mutateTableCell(td(), 'trace-map', 0, '业务规则', 'BR-AUTH-99-99') } }) },
      ]),

    def('TRACE-ORPHAN-MATRIX',
      (c) => c.run({ rules: ['TRACE-ORPHAN-MATRIX'], families: ['trace'] }),
      [
        { name: '矩阵主表特性列填未注册 FEAT', run: (c) => c.run({ rules: ['TRACE-ORPHAN-MATRIX'], families: ['trace'], overlay: { [B.MATRIX]: mutateTableCell(mat(), 'traceability-main', 0, '特性', 'FEAT-AUTH-99') } }) },
        { name: '移除主表全部特性行导致 FEAT 孤立', run: (c) => c.run({ rules: ['TRACE-ORPHAN-MATRIX'], families: ['trace'], overlay: { [B.MATRIX]: removeTableRow(mat(), 'traceability-main', 0) } }) },
        { name: '主表缺少契约必需列“特性”', run: (c) => c.run({ rules: ['TRACE-ORPHAN-MATRIX'], families: ['trace'], overlay: { [B.MATRIX]: replaceFirst(mat(), '| 特性 |', '| 业务特性名 |') } }) },
      ]),

    def('TRACE-COVERAGE-JUNIT',
      (c) => { const e = getEnvRoots(); return c.run({ families: ['trace'], paths: [B.TC], junit: e.junitPass }); },
      [
        { name: 'TC 关联不存在的 AC 编号', run: (c) => c.run({ families: ['trace'], paths: [B.TC], overlay: { [B.TC]: mutateTableCell(tc(), 'test-cases', 0, '关联验收标准', 'AC-AUTH-99-99') } }) },
        { name: '自动化测试标识在 JUnit 证据中不存在', run: (c) => { const e = getEnvRoots(); return c.run({ families: ['trace'], paths: [B.TC], junit: e.junitMissing }); } },
        { name: 'JUnit 中对应测试用例失败（含 failure）', run: (c) => { const e = getEnvRoots(); return c.run({ families: ['trace'], paths: [B.TC], junit: e.junitFail }); } },
        { name: '关联验收标准列写“不覆盖”否定字样', run: (c) => c.run({ families: ['trace'], paths: [B.TC], overlay: { [B.TC]: mutateTableCell(tc(), 'test-cases', 0, '关联验收标准', '暂不测试（不覆盖）') } }) },
        { name: 'lint --junit 指定文件不存在', messageIncludes: '--junit 指定文件不存在', run: (c) => { const e = getEnvRoots(); return c.run({ command: 'lint', families: ['lint'], paths: [B.PRD], junit: path.join(e.junitDir, 'no-such-junit.xml') }); } },
        { name: 'lint --junit 指定路径不是文件（目录）', messageIncludes: '--junit 指定路径不是 XML 文件', run: (c) => { const e = getEnvRoots(); return c.run({ command: 'lint', families: ['lint'], paths: [B.PRD], junit: e.junitDir }); } },
        { name: 'lint --junit 指定文件为空', messageIncludes: '--junit 文件为空', run: (c) => { const e = getEnvRoots(); return c.run({ command: 'lint', families: ['lint'], paths: [B.PRD], junit: e.junitEmpty }); } },
        { name: 'lint --junit XML 无法解析', messageIncludes: '--junit XML 无法解析', run: (c) => { const e = getEnvRoots(); return c.run({ command: 'lint', families: ['lint'], paths: [B.PRD], junit: e.junitBad }); } },
      ]),

    def('TRACE-TR-RELEASE-STATE',
      (c) => c.run({ rules: ['TRACE-TR-RELEASE-STATE'], families: ['trace'] }),
      [
        { name: '状态待测试但测试报告列无对应 TR 文档', run: (c) => { let r = mutateTableCell(mat(), 'traceability-main', 0, '状态', '待测试'); return c.run({ rules: ['TRACE-TR-RELEASE-STATE'], families: ['trace'], overlay: { [B.MATRIX]: r } }); } },
        { name: '声明发布版本但无已生效 RELEASE 覆盖该特性', run: (c) => c.run({ rules: ['TRACE-TR-RELEASE-STATE'], families: ['trace'], overlay: { [B.MATRIX]: mutateTableCell(mat(), 'traceability-main', 0, '发布版本', 'v9.9.9') } }) },
        { name: '关联的 TR 仍处于 draft 非生效状态', run: (c) => {
          const x = getExtraRoot(c.lib);
          let r = mutateTableCell(mat(), 'traceability-main', 0, '状态', '待测试');
          r = mutateTableCell(r, 'traceability-main', 0, '测试报告', x.trCode);
          return c.runAt(x.root, { rules: ['TRACE-TR-RELEASE-STATE'], families: ['trace'], overlay: { [x.matrixRel]: r } });
        } },
      ]),

    def('TRACE-COVERAGE-ALL-ITEMS',
      (c) => c.run({ rules: ['TRACE-COVERAGE-ALL-ITEMS'], families: ['trace'] }),
      [
        { name: '检查项结论为非受控值（部分满足）', run: (c) => c.run({ rules: ['TRACE-COVERAGE-ALL-ITEMS'], families: ['trace'], overlay: { [B.MATRIX]: replaceFirstRe(mat(), /(\|[^\n|]+?\|[^\n|]+?\|)\s*是\s*\|/, (m, p1) => `${p1} 部分满足 |`) } }) },
        { name: '同一检查项重复出现两行', run: (c) => c.run({ rules: ['TRACE-COVERAGE-ALL-ITEMS'], families: ['trace'], overlay: { [B.MATRIX]: duplicateRowInHeaderTable(mat(), '检查项', 0) } }) },
        { name: '删除一行契约必需检查项', run: (c) => c.run({ rules: ['TRACE-COVERAGE-ALL-ITEMS'], families: ['trace'], overlay: { [B.MATRIX]: removeRowInHeaderTable(mat(), '检查项', 0) } }) },
      ]),

    def('REQ-LAYERING-AST',
      (c) => c.run({ overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '持卡人可在密码连续输错达到锁定阈值后申请账户解锁，解锁结果以页面状态为准。') } }),
      [
        { name: '需求正文混入 SQL UPDATE 语句', run: (c) => c.run({ overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '密码策略调整需执行 UPDATE auth_policy SET retry_limit = 6 后生效。') } }) },
        { name: '需求正文绑定 REST 接口路径 POST /v1/...', run: (c) => c.run({ overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '账户冻结入口对接 POST /v1/cards/freeze 完成冻结动作。') } }) },
        { name: '需求正文指定字段类型 VARCHAR 与缓存 Key', run: (c) => c.run({ overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '账号字段类型：VARCHAR(64)，错误计数缓存 Key 固定命名。') } }) },
        { name: '需求正文直接写代码类名 Service 与超时秒数', run: (c) => c.run({ overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '由 CardFreezeService 调用并设置超时时间设为 3 秒。') } }) },
      ]),

    def('EXEC-CR-GATE',
      (c) => { const x = getExtraRoot(c.lib); return c.runAt(x.root, { families: ['exec'] }); },
      [
        { name: 'CR 未结清（待评审 + 待确认）在 exec 模式阻断', run: (c) => {
          const x = getExtraRoot(c.lib);
          let r = setFrontmatterField(x.crRaw, '结论', x.crUnsettled);
          r = replaceLine(r, /^\| 结论 \|/, `| 结论 | ${x.crUnsettled} |`);
          r = replaceLine(r, /^\| 提出方确认 \|/, '| 提出方确认 | 待确认 |');
          return c.runAt(x.root, { families: ['exec'], overlay: { [x.crRel]: r } });
        } },
        { name: 'CR 结论保留非法模板词（接受）', run: (c) => {
          const x = getExtraRoot(c.lib);
          let r = replaceLine(x.crRaw, /^\| 结论 \|/, '| 结论 | 接受 |');
          r = setFrontmatterField(r, '结论', '接受');
          return c.runAt(x.root, { families: ['exec'], overlay: { [x.crRel]: r } });
        } },
        { name: '已关闭 CR 缺落地证据（commit/MR/JUnit/证据链）必须阻断', run: (c) => {
          const x = getExtraRoot(c.lib);
          let r = setFrontmatterField(x.crRaw, '结论', '已完成');
          r = setFrontmatterField(r, '提出方确认', '已确认');
          r = replaceLine(r, /^\| 结论 \|/, '| 结论 | 已完成 |');
          r = replaceLine(r, /^\| 提出方确认 \|/, '| 提出方确认 | 已确认 |');
          r = r.replace(/commit\s*[:：]?\s*[0-9a-f]{7,40}/gi, '无').replace(/(PR|MR)\s*[#!]?\d+/gi, '无').replace(/https?:\/\/\S+/g, '无').replace(/JUnit/gi, '无').replace(/测试报告\s*[:：]?\s*TR-/g, '无').replace(/证据\s*[:：]/g, '无');
          return c.runAt(x.root, { families: ['exec'], overlay: { [x.crRel]: r } });
        } },
        { name: '已关闭 CR 归因 should_gate_have_caught=yes 缺规则回流改进项', run: (c) => {
          const x = getExtraRoot(c.lib);
          const r = mustReplace(x.crRaw, 'should_gate_have_caught: novel', 'should_gate_have_caught: "yes"');
          return c.runAt(x.root, { families: ['exec'], overlay: { [x.crRel]: r } });
        } },
      ]),

    def('EXEC-BRANCH-GATE',
      (c) => c.run({ families: ['exec'], branch: 'feat/auth/TASK-AUTH-02-01' }),
      [
        { name: '在受保护 main 分支开发', run: (c) => c.run({ families: ['exec'], branch: 'main' }) },
        { name: '使用废弃 feature/ 前缀分支', run: (c) => c.run({ families: ['exec'], branch: 'feature/TASK-AUTH-02-01' }) },
        { name: '分支域目录与 TASK 编号域不一致', run: (c) => c.run({ families: ['exec'], branch: 'feat/pay/TASK-AUTH-02-01' }) },
        { name: '分支绑定的 TASK 在仓库中不存在', run: (c) => c.run({ families: ['exec'], branch: 'feat/auth/TASK-AUTH-09-99' }) },
      ]),

    def('EXEC-SCOPE-GATE',
      (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/auth/CardService.java', 'src/test/java/auth/CardServiceTest.java'] }),
      [
        { name: '改动超出 write_scope 声明目录', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/pay/PayService.java'] }) },
        { name: '改动 AGENTS.md 禁改托管区', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['AGENTS.md'] }) },
        { name: 'frontmatter write_scope 与表格声明不一致', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/auth/CardService.java'], overlay: { [B.TASK]: setFrontmatterField(task(), 'write_scope', ['src/other/**']) } }) },
      ]),

    def('SEC-CRED-SCAN',
      (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '配置占位示例（均为白名单允许占位，不得误报）：password = "${DB_PASSWORD}"；password = "example-password-value-12345"。') } }),
      [
        { name: 'AWS AKIA 形态访问密钥', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '配置项示例字符串（测试拼接）：' + 'AKIA' + '1234567890ABCDEF') } }) },
        { name: 'GitHub ghp_ 形态令牌', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '令牌字面量：' + 'ghp_' + 'A1b2C3d4'.repeat(5)) } }) },
        { name: 'password 明文赋值', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'password = "' + 'Q9w8E7r6T5y4' + '"') } }) },
        { name: 'db_password 明文赋值（覆盖组合键名）', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'db_password = "' + 'Q9w8E7r6T5y4' + '"') } }) },
        { name: 'client_secret 明文赋值', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'client_secret = "' + 'Q9w8E7r6T5y4' + '"') } }) },
        { name: 'apiKey 明文赋值', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'apiKey = "' + 'Q9w8E7r6T5y4' + '"') } }) },
        { name: 'access_token 明文赋值', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'access_token = "' + 'Q9w8E7r6T5y4' + '"') } }) },
        { name: '真实密钥伪装 example 前缀不被子串白名单放行', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'client_secret = "exampleRealSecret123"') } }) },
        { name: 'OpenAI sk- 形态密钥', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '密钥字面量：' + 'sk-' + 'Ab3Cd4Ef5'.repeat(3)) } }) },
      ]),

    def('SEC-MCP-ISOLATION',
      (c) => c.run({}),
      [
        { name: 'MCP 服务器开启 autoApprove=true', run: (c) => c.run({ overlay: { '.mcp.json': JSON.stringify({ mcpServers: { ops: { command: 'node', autoApprove: true } } }) } }) },
        { name: 'MCP allowedTools 含 "*" 通配全放行', run: (c) => c.run({ overlay: { '.mcp.json': JSON.stringify({ mcpServers: { ops: { command: 'node', allowedTools: ['*'] } } }) } }) },
        { name: 'MCP 配置 JSON 语法损坏', run: (c) => c.run({ overlay: { '.mcp.json': '{ "mcpServers": { broken ' } }) },
        { name: 'MCP tools 含 __* 前缀通配', run: (c) => c.run({ overlay: { '.mcp.json': JSON.stringify({ mcpServers: { ops: { tools: ['fs__*'] } } }) } }) },
      ]),

    def('GATE-EFFECTIVE-TAMPERED',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '已生效正文追加未走变更的句子', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '生效后私下补充一句业务口径调整说明。') } }) },
        { name: '篡改已生效 AC 预期结果单元格', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '返回 HTTP 200 且 code=0（生效后被篡改）') } }) },
        { name: '篡改 frontmatter title 字段', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'title', '生效后被私自篡改的特性标题') } }) },
      ]),

    def('GATE-INVALID-APPROVAL',
      (c) => c.run({ paths: [B.FEAT] }),
      [
        { name: '删除 frontmatter approval 签名块', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: removeFrontmatterBlock(feat(), 'approval') } }) },
        { name: 'approval.review_mode 篡改为 self-review', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'review_mode', 'self-review') } }) },
        { name: '非 effective 状态残留 approval 签名块', run: (c) => { const nonEff = lib.STATUS.docStatusEnum.find((s) => s !== 'effective' && s !== 'deprecated'); return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'status', nonEff) } }); } },
        { name: '评审报告字节哈希 review.report_sha256 不匹配', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'review', 'report_sha256', 'sha256:' + '0'.repeat(64)) } }) },
      ]),

    def('UPSTREAM-STALE',
      (c) => c.run({ rules: ['UPSTREAM-STALE'] }),
      [
        { name: 'MOD 正文改动导致下游 FEAT 上游快照过期', run: (c) => c.run({ rules: ['UPSTREAM-STALE'], overlay: { [B.MOD]: appendToSectionBody(mod(), '7. 业务规则清单', '补充一句上游规则解释，改变 MOD 内容哈希。') } }) },
        { name: 'FEAT 正文改动导致下游 TD 上游快照过期', run: (c) => c.run({ rules: ['UPSTREAM-STALE'], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '补充一条生效后的背景说明，改变 FEAT 内容哈希。') } }) },
        { name: 'TD 正文改动导致下游 API 上游快照过期', run: (c) => { const firstH2 = td().split('\n').find((l) => l.startsWith('## ')).slice(3); return c.run({ rules: ['UPSTREAM-STALE'], overlay: { [B.TD]: appendToSectionBody(td(), firstH2, '补充一项部署说明，改变 TD 内容哈希。') } }); } },
      ]),

    def('TASK-SLICE-SET-MATCH',
      (c) => c.run({ paths: [B.TASK] }),
      [
        { name: '移除 SDLC:GENERATED 生成区起止标记', run: (c) => {
          let r = mustReplace(task(), '<!-- SDLC:GENERATED:BEGIN -->', '<!-- generated-begin-removed -->');
          r = mustReplace(r, '<!-- SDLC:GENERATED:END -->', '<!-- generated-end-removed -->');
          return c.run({ paths: [B.TASK], overlay: { [B.TASK]: r } });
        } },
        { name: '篡改 §2 引用表校验值列', run: (c) => c.run({ paths: [B.TASK], overlay: { [B.TASK]: mutateTableCell(task(), 'task-refs', 0, '校验值', 'sha256:' + '0'.repeat(64)) } }) },
        { name: '手改生成区内部切片正文', run: (c) => c.run({ paths: [B.TASK], overlay: { [B.TASK]: mutateInBlock(task(), '<!-- SDLC:GENERATED:BEGIN -->', '<!-- SDLC:GENERATED:END -->', 'MOD-AUTH', 'MOD-AUTH（手改注入）') } }) },
      ]),

    def('TASK-UPSTREAM-NOT-EFFECTIVE',
      (c) => c.run({ paths: [B.TASK], command: 'check', overlay: { [B.TASK]: appendRowByHeader(task(), 'task-refs', { '引用的文档': '—', '需读章节': '§7' }) } }),
      [
        { name: 'task-refs 引用仓库中不存在的上游编号', run: (c) => c.run({ paths: [B.TASK], command: 'check', overlay: { [B.TASK]: mutateTableCell(task(), 'task-refs', 0, '引用的文档', 'MOD-NOPE-99') } }) },
        { name: '上游 MOD 当前为 draft 未生效', run: (c) => c.run({ paths: [B.TASK], command: 'check', overlay: { [B.MOD]: setFrontmatterField(mod(), 'status', 'draft') } }) },
        { name: 'task-refs 改引 draft 状态的 DB 文档', run: (c) => c.run({ paths: [B.TASK], command: 'check', overlay: { [B.TASK]: mutateTableCell(task(), 'task-refs', 0, '引用的文档', 'DB-AUTH-001') } }) },
        { name: 'task-refs 引用 draft 状态 TC 文档（未 reviewed 锁定）', messageIncludes: 'TC 需先完成独立评审并锁定为 reviewed', run: (c) => c.run({ paths: [B.TASK], command: 'check', overlay: { [B.TASK]: taskWithReviewedTc() } }) },
      ]),

    def('SEM-ROLE-REGISTRY',
      (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '仅安全管理员可操作') } }),
      [
        { name: 'AC 前提出现未注册角色“仅财务总监可操作”', run: (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '仅财务总监可操作') } }) },
        { name: 'AC 操作出现角色为「风控专员」', run: (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '操作', '角色为「风控专员」提交冻结审批') } }) },
        { name: 'AC 预期结果出现角色是"外包坐席"', run: (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '角色是"外包坐席"的账号返回 HTTP 403 与业务错误码') } }) },
      ]),

    def('LINT-GOV-LIVING',
      (c) => c.run({ rules: ['LINT-GOV-LIVING'] }),
      [
        { name: '变更记录末行版本与头部版本不一致（追加新版本行）', run: (c) => c.run({ rules: ['LINT-GOV-LIVING'], overlay: { [B.MATRIX]: appendRowToSectionFirstTable(mat(), '变更记录', 'v999.0') } }) },
        { name: '矩阵头部版本直接改为 v888.0', run: (c) => c.run({ rules: ['LINT-GOV-LIVING'], overlay: { [B.MATRIX]: replaceLine(mat(), /^\*\*版本\*\*[：:]/, '**版本**：v888.0') } }) },
        { name: 'ownership-matrix 残留旧规则“状态变更由写者本人操作”', run: (c) => {
          const omRel = 'docs/00-governance/ownership-matrix.md';
          const omRaw = readText(path.join(c.base.root, omRel));
          const idx = omRaw.indexOf('\n## ');
          const mutated = omRaw.slice(0, idx + 1) + '状态变更由写者本人操作。\n' + omRaw.slice(idx + 1);
          return c.run({ rules: ['LINT-GOV-LIVING'], overlay: { [omRel]: mutated } });
        } },
      ]),

    def('INSTALL-VERSION-LOCK',
      (c) => c.run({ skipKitLock: true, overlay: { 'docs/00-governance/kit-manifest.json': '{ intentionally broken manifest to verify skipKitLock exemption' } }),
      [
        {
          name: 'kit-manifest.json JSON 损坏',
          exitCode: 2,
          run: (c) => c.run({ skipKitLock: false, overlay: { 'docs/00-governance/kit-manifest.json': '{ broken json' } }),
        },
        {
          name: 'kitVersion 与引擎不一致',
          exitCode: 2,
          run: (c) => {
            const km = JSON.parse(readText(path.join(c.base.root, 'docs/00-governance/kit-manifest.json')));
            km.kitVersion = '0.0.0-wrong';
            return c.run({ skipKitLock: false, overlay: { 'docs/00-governance/kit-manifest.json': JSON.stringify(km) } });
          },
        },
        {
          name: '调用方 callerPackVersion 与引擎不一致',
          exitCode: 2,
          run: (c) => c.run({ skipKitLock: false, callerPackVersion: '1.9.9' }),
        },
      ]),

    def('LINT-REVIEW-REPORT',
      (c) => c.run({ paths: [base.reviewDoc.rel] }),
      [
        { name: '内嵌 verdict_summary 被手改为 fail 与 items 不一致', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: replaceFirstRe(base.reviewDoc.raw, /"verdict_summary":\s*"[^"]+"/, () => '"verdict_summary": "fail"') } }) },
        { name: '内嵌 review_mode 与报告评审模式不一致', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: replaceFirstRe(base.reviewDoc.raw, /"review_mode":\s*"[^"]+"/, () => '"review_mode": "self-review"') } }) },
        { name: '评审结论改为非法枚举“待定结论”', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, 'review_decision', '待定结论') } }) },
        { name: '内嵌 JSON 语法损坏', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: mustReplace(base.reviewDoc.raw, '<!-- sdlc-review-result\n', '<!-- sdlc-review-result\nBROKEN_TOKEN_XYZ\n') } }) },
      ]),
  );

  // === L4 变异测试飞轮分支级补强：messageIncludes 锁定分支文案，消除“同规则多分支命中互蔽” ===

  // ---- L4 第 5 轮：基于第 4 轮幸存者根因补齐精确分支反例与豁免正例边界（不删任何原有测试）----
  const localSetFrontmatterArray = (raw, key, arr) => {
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    if (!m) throw new Error('localSetFrontmatterArray: 缺少 frontmatter');
    const fm = YAML.parse(m[1]);
    fm[key] = arr;
    return '---\n' + YAML.stringify(fm, { lineWidth: 0 }) + '---\n' + raw.slice(m[0].length);
  };
  const localDeleteNestedFm = (raw, objKey, subKey) => {
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    if (!m) throw new Error('localDeleteNestedFm: 缺少 frontmatter');
    const fm = YAML.parse(m[1]);
    if (fm[objKey] && typeof fm[objKey] === 'object') delete fm[objKey][subKey];
    return '---\n' + YAML.stringify(fm, { lineWidth: 0 }) + '---\n' + raw.slice(m[0].length);
  };
  const localFindTableRange = (raw, reqHeaders) => {
    const lines = raw.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!/^\s*\|/.test(lines[i])) continue;
      const hs = splitTableLine(lines[i]);
      if (reqHeaders.every((h) => hs.some((x) => x === h || x.startsWith(h)))) {
        let end = i + 1;
        while (end < lines.length && /^\s*\|/.test(lines[end])) end++;
        return { lines, headerIdx: i, end };
      }
    }
    return null;
  };
  const localSetCellByRowKey = (raw, keyHeader, keyVal, targetHeader, newVal) => {
    const tr = localFindTableRange(raw, [keyHeader, targetHeader]);
    if (!tr) throw new Error('localSetCellByRowKey: 未找到表 ' + keyHeader + '/' + targetHeader);
    const headers = splitTableLine(tr.lines[tr.headerIdx]);
    const ki = headers.findIndex((h) => h === keyHeader || h.startsWith(keyHeader));
    const ti = headers.findIndex((h) => h === targetHeader || h.startsWith(targetHeader));
    for (let i = tr.headerIdx + 2; i < tr.end; i++) {
      const cells = splitTableLine(tr.lines[i]);
      if ((cells[ki] || '').trim().replace(/`/g, '') === keyVal) {
        cells[ti] = newVal;
        tr.lines[i] = '| ' + cells.join(' | ') + ' |';
        return tr.lines.join('\n');
      }
    }
    throw new Error('localSetCellByRowKey: 未找到行键 ' + keyVal);
  };
  const localRemoveRowsWithKey = (raw, keyHeader, keyVal) => {
    const lines = raw.split('\n');
    const out = [];
    let inSqlFence = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/^\s*(```|~~~)/.test(l)) inSqlFence = !inSqlFence;
      if (!inSqlFence && /^\s*\|/.test(l)) {
        const cells = splitTableLine(l);
        if (cells.some((c) => c.trim().replace(/`/g, '') === keyVal)) continue;
      }
      out.push(l);
    }
    return out.join('\n');
  };
  const localAppendReviewP0Row = (raw) => {
    const tr = localFindTableRange(raw, ['发现', '严重级别', '处置', '关闭证据']);
    if (!tr) throw new Error('未找到 REVIEW §3 发现表');
    const headers = splitTableLine(tr.lines[tr.headerIdx]);
    const row = headers.map((h) => {
      if (h.startsWith('发现')) return 'P0测试问题未闭环仍写通过';
      if (h.startsWith('严重级别')) return 'P0';
      if (h.startsWith('处置')) return 'accept';
      if (h.startsWith('关闭证据')) return '—';
      return 'E2E/L2 测试证据说明';
    });
    const insertAt = tr.end;
    tr.lines.splice(insertAt, 0, '| ' + row.join(' | ') + ' |');
    return tr.lines.join('\n');
  };

  const EXTRA_POS = {
    'LINT-PLACEHOLDER-ZERO': (c) => c.run({
      paths: [B.FEAT],
      overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', '排版标签使用说明：行内提及 \x60<br>\x60、\x60<u>\x60、\x60<kbd>\x60 与 \x60<details>\x60 等白名单标签写法时均属于正常技术说明，不构成尖括号占位符。') },
    }),
    'LINT-AC-TESTABLE': (c) => {
      const safeRun = (fn) => {
        try { return fn(); } catch (e) { return { findings: [{ rule_id: 'LINT-AC-TESTABLE', message: 'EXCEPTION:' + String(e.message || e) }], exitCode: 2 }; }
      };
      const rP1 = safeRun(() => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '输入正确密码与正确的口令登录返回 HTTP 200，错误密钥返回 HTTP 401') } }));
      const rP2 = safeRun(() => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '服务 SLA 月正常运行时间不低于 99.95%，非正常运行时长不超过 26 分钟，并返回正确验证码') } }));
      return { findings: [...(rP1.findings || []), ...(rP2.findings || [])], exitCode: Math.max(rP1.exitCode || 0, rP2.exitCode || 0) };
    },
    'API-IF-IN-TD': (c) => {
      const h2 = h2AboveAnchor(api(), 'api-overview');
      const extraTable = '\n\n| 接口项编号 | 说明 |\n| --- | --- |\n| IF-AUTH-99 | 缺少方法列表头的非总览参考表，按规则应整表跳过不扫描 |\n';
      return c.run({
        rules: ['API-IF-IN-TD'],
        families: ['lint'],
        overlay: { [B.API]: appendToSectionBody(api(), h2, '补充非接口总览的参考信息。' + extraTable) },
      });
    },
    'REQ-LAYERING-AST': (c) => {
      const featDeprecated = setFrontmatterField(
        appendToSectionBody(feat(), '1. 业务概述', '历史归档规则曾执行 UPDATE auth_policy SET retry_limit = 6（仅用于验证 deprecated 文档跳过守卫）。'),
        'status',
        'deprecated',
      );
      const modWithExcludedLine = appendToSectionBody(mod(), '7. 业务规则清单', '> 非目标：本期不实现 UPDATE auth_policy SET retry_limit = 6 及 Redis 缓存逻辑（验证非目标前缀行豁免守卫）。');
      return c.run({
        rules: ['REQ-LAYERING-AST'],
        overlay: {
          [B.FEAT]: featDeprecated,
          [B.MOD]: modWithExcludedLine,
          [B.TD]: appendToSectionBody(td(), td().split('\n').find((l) => l.startsWith('## ')).slice(3).trim(), '接口设计示例 POST /v1/cards/freeze，字段类型：VARCHAR(64)（TD 属于非需求文档类型，默认不扫描守卫验证）。'),
        },
      });
    },
    'UPSTREAM-STALE': (c) => {
      const baseFm = YAML.parse(feat().match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)[1]);
      const curUps = Array.isArray(baseFm.upstream) ? baseFm.upstream : [];
      const nextUps = [
        { code: 'MOD-UPSTREAM-MISSING-77', content_sha256: 'sha256:' + '1'.repeat(64) },
        null,
        ...curUps,
      ];
      return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: localSetFrontmatterArray(feat(), 'upstream', nextUps) } });
    },
    'TASK-UPSTREAM-NOT-EFFECTIVE': (c) => {
      const taskNoRefTable = replaceSectionWithBody(task(), h2AboveAnchor(task(), 'task-refs'), 'task-refs 引用表整体移除后的纯文字说明（验证 !refTable 跳过守卫）。');
      const fakeTaskRefsOnFeat = '\n\n<!-- table:task-refs -->\n\n| 引用的文档 | 需读章节 | 说明 |\n| --- | --- | --- |\n| DB-AUTH-001 | §1 | 非 TASK 文档携带同名锚点表，验证非 TASK 跳过守卫 |\n';
      const featFakeRefs = appendToSectionBody(feat(), '1. 业务概述', '引用关系说明（非任务包）。' + fakeTaskRefsOnFeat);
      return c.run({
        paths: [B.TASK, B.FEAT],
        command: 'check',
        overlay: { [B.TASK]: taskNoRefTable, [B.FEAT]: featFakeRefs },
      });
    },
    'SEM-ROLE-REGISTRY': (c) => c.run({
      overlay: {
        [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '仅安全管理员可操作；角色为「甲」的访客不可见该按钮'),
      },
    }),
  };

  const EXTRA_NEGS = {
    'GATE-ENV-NO-DOCS': [
      { name: '项目根目录不存在分支锁定', exitCode: 2, messageIncludes: '项目根目录不存在', run: (c) => { const e = getEnvRoots(); return c.runAt(path.join(e.emptyRoot, 'definitely-missing-root-xyz'), { command: 'lint' }); } },
    ],
    'LINT-FRONTMATTER-SCHEMA': [
      { name: 'status 非法枚举分支锁定', messageIncludes: '文档状态非法', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'status', 'not-a-status') } }) },
      { name: 'version 非 vX.Y 格式分支锁定', messageIncludes: '文档版本格式必须为', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'version', '1.0') } }) },
      { name: '已生效文档主版本为 v0.x 分支锁定', messageIncludes: '版本号主版本必须', run: (c) => { let r = setFrontmatterField(feat(), 'version', 'v0.5'); r = setFrontmatterField(r, 'status', 'effective'); return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: r } }); } },
    ],
    'LINT-ID-CONSISTENCY': [
      { name: '普通文档文件名不符 filePattern', messageIncludes: '文件名不符合', run: (c) => { const br = getBranchRoot(); return c.runAt(br.root, { paths: [br.featWrongNameRel] }); } },
      { name: 'REVIEW 文件名不符 filePattern', messageIncludes: '评审报告文件名不符合规则', run: (c) => { const br = getBranchRoot(); return c.runAt(br.root, { paths: [br.reviewWrongNameRel] }); } },
      { name: '正文编号与文件名推导编号不一致', messageIncludes: '由文件名推导应为', run: (c) => { const br = getBranchRoot(); return c.runAt(br.root, { paths: [br.featFileMismatchRel] }); } },
    ],
    'LINT-ID-REPO-UNIQUE': [
      { name: '跨文档 frontmatter code 重复声明', messageIncludes: '份文档重复声明', run: (c) => { const br = getBranchRoot(); return c.runAt(br.root, { paths: [B.FEAT, br.featDupCodeRel] }); } },
    ],
    'LINT-TABLE-ALL-NOT-FIRST': [
      { name: '锚点被移除且节内无契约表', messageIncludes: '缺少表锚点', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mustReplace(feat(), '<!-- table:fr-list -->', '<!-- fr-anchor-gone -->') } }) },
      { name: '有效数据行低于 minRows', messageIncludes: '有效数据行不足', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: removeTableRow(feat(), 'fr-list', 0) } }) },
      { name: '章节内完全找不到符合列结构的表格', messageIncludes: '未找到符合契约列结构的表格', run: (c) => { const h2 = h2AboveAnchor(feat(), 'fr-list'); return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: replaceSectionWithBody(feat(), h2, '本节表格已整体移除（测试变体注入）。') } }); } },
      { name: '候选表保留锚点但缺少必需列', messageIncludes: '缺少必需列', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: renameTableHeader(feat(), 'fr-list', '优先级', '优先级别改名') } }) },
    ],
    'LINT-PLACEHOLDER-ZERO': [
      { name: 'frontmatter 字符串字段尖括号占位', messageIncludes: '尖括号占位符 <请填写特性中文标题占位>', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), 'title', '<请填写特性中文标题占位>') } }) },
    ],
    'LINT-AC-TESTABLE': [
      { name: 'AC 前提单元格为破折号空值', messageIncludes: '前提/前置条件为空', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '—') } }) },
      { name: 'AC 操作单元格为破折号空值', messageIncludes: '操作为空', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '操作', '—') } }) },
      { name: 'AC 预期结果单元格为破折号空值', messageIncludes: '预期结果为空', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '—') } }) },
      { name: '剥离正确密码搭配后仍检出操作正确模糊谓词', messageIncludes: '模糊词“正确”', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '输入正确密码后操作正确且响应符合预期') } }) },
      { name: '剥离正常运行时间搭配后仍检出处理正常模糊谓词', messageIncludes: '模糊词“正常”', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '预期结果', '月正常运行时间达标但后台处理正常') } }) },
    ],
    'LINT-SIGNER-HUMAN': [
      { name: '无 approval 块时正文裸写“通过”格式非法', messageIncludes: '格式非法', run: (c) => { let r = removeFrontmatterBlock(feat(), 'approval'); r = replaceLine(r, /^\*\*评审\/确认\*\*/, '**评审/确认**：通过'); return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: r } }); } },
      { name: '签字人为纯大写字母岗位代号 ADMIN', messageIncludes: '而非自然人姓名', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'signer_name', 'ADMIN') } }) },
    ],
    'LINT-APPROVAL-STATE': [
      { name: '已生效状态但正文评审仍为待评审', messageIncludes: '仍为待评审', run: (c) => { let r = removeFrontmatterBlock(feat(), 'approval'); r = setFrontmatterField(r, 'status', 'effective'); r = replaceLine(r, /^\*\*评审\/确认\*\*/, '**评审/确认**：待评审'); return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: r } }); } },
    ],
    'API-OPENAPI-PARSE': [
      { name: 'OpenAPI 文件路径不可读（不存在）', messageIncludes: 'OpenAPI 文件不存在或不可读', run: (c) => c.run({ openapi: path.join(c.base.root, 'docs/design/nonexistent-missing-xyz.openapi.yaml') }) },
    ],
    'API-CONTRACT-MATCH': [
      { name: '路径前缀 /api 分支文案锁定', messageIncludes: '路径不符合对外路径契约', run: (c) => { const d = cloneYaml(oapi()); d.paths['/api/v1/cards/freeze'] = d.paths['/v1/cards/freeze']; delete d.paths['/v1/cards/freeze']; return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
      { name: 'Idempotency-Key 放在 query 位置非法', messageIncludes: '位置非法', run: (c) => { const d = cloneYaml(oapi()); const p = (d.paths['/v1/cards/freeze'].post.parameters || []).find((x) => x && x.name === 'Idempotency-Key'); p.in = 'query'; p.required = true; return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
      { name: '请求参数定义禁用别名 trace_id', messageIncludes: '禁止定义字段/参数别名', run: (c) => { const d = cloneYaml(oapi()); const op = d.paths['/v1/cards/freeze'].post; op.parameters = op.parameters || []; op.parameters.push({ name: 'trace_id', in: 'query', required: false, schema: { type: 'string' } }); return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
      { name: '响应外层额外携带禁用别名 requestId', messageIncludes: '响应外层包含禁用别名', run: (c) => { const d = cloneYaml(oapi()); const resp = d.paths['/v1/cards/freeze'].post.responses['200'].content['application/json'].schema; resp.properties.requestId = { type: 'string' }; return c.run({ openapi: B.OPENAPI, overlay: { [B.OPENAPI]: dumpYaml(d) } }); } },
    ],
    'API-IF-IN-TD': [
      { name: '总览行 IF 未列入头部关联接口项（锁定文案）', messageIncludes: '未列入文档头部/frontmatter', run: (c) => c.run({ overlay: { [B.API]: setFrontmatterField(api(), '关联接口项', 'IF-AUTH-88') } }) },
      { name: '头部关联 IF 已在头部声明但未在 TD 行中定义', messageIncludes: '未在 TD 接口清单表行中定义', run: (c) => { const r = mutateTableCell(api(), 'api-overview', 0, '接口项编号', 'IF-AUTH-02'); const r2 = setFrontmatterField(r, '关联接口项', 'IF-AUTH-01、IF-AUTH-02'); return c.run({ overlay: { [B.API]: r2 } }); } },
    ],
    'DB-LOGIC-DELETE': [
      { name: 'DDL 表名使用禁用前缀 t_', messageIncludes: '使用了禁用前缀', run: (c) => { const l = db().split('\n').find((x) => /CREATE\s+TABLE\b/i.test(x)); return c.run({ overlay: { [B.DB]: replaceFirst(db(), l, l.replace(/CREATE\s+TABLE\s+`?/i, 'CREATE TABLE t_')) } }); } },
      { name: 'DDL 表名大写驼峰不符蛇形命名', messageIncludes: '不符合蛇形小写命名规则', run: (c) => { const l = db().split('\n').find((x) => /CREATE\s+TABLE\b/i.test(x)); return c.run({ overlay: { [B.DB]: replaceFirst(db(), l, 'CREATE TABLE CardFreezeRecord (') } }); } },
      { name: 'DDL 缺失 delete_token 列', messageIncludes: '必须同时包含', run: (c) => c.run({ overlay: { [B.DB]: removeDdlColumn(db(), 'delete_token') } }) },
    ],
    'TRACE-GRAPH-FIELDS-ONLY': [
      { name: 'CR 目标文档引用不存在编号', messageIncludes: 'CR 目标文档引用的编号', run: (c) => { const x = getExtraRoot(c.lib); return c.runAt(x.root, { families: ['trace'], paths: [x.crRel], overlay: { [x.crRel]: setFrontmatterField(x.crRaw, '目标文档', 'FEAT-AUTH-99') } }); } },
      { name: '结构化上游字段不含任何合法编号', messageIncludes: '未包含合法的 MOD 编号', run: (c) => c.run({ families: ['trace'], paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), '所属模块', '纯文本无模块编号') } }) },
      { name: '结构化字段引用不存在的 MOD', messageIncludes: '引用的上游编号 MOD-NOPE 不存在', run: (c) => c.run({ families: ['trace'], paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterField(feat(), '所属模块', 'MOD-NOPE') } }) },
      { name: '特性字段引用不存在的特性编号', messageIncludes: '字段【特性】引用的特性 FEAT-NOPE-99 不存在', run: (c) => c.run({ families: ['trace'], paths: [B.TC], overlay: { [B.TC]: setFrontmatterField(tc(), '特性', 'FEAT-NOPE-99') } }) },
    ],
    'TRACE-ORPHAN-MATRIX': [
      { name: '追溯矩阵文件缺失时报告于目标文档', messageIncludes: '缺少追溯矩阵文件', run: (c) => { const nr = getNoMatrixRoot(); return c.runAt(nr.root, { families: ['trace'], paths: [B.FEAT] }); } },
      { name: '主表缺少必需列文案锁定', messageIncludes: '追溯矩阵主表缺少必需列', run: (c) => c.run({ families: ['trace'], overlay: { [B.MATRIX]: replaceFirst(mat(), '| 特性 |', '| 业务特性名 |') } }) },
      { name: '追溯矩阵完全缺少主表', messageIncludes: '追溯矩阵缺少主表', run: (c) => { const h2 = h2AboveAnchor(mat(), 'traceability-main'); return c.run({ families: ['trace'], overlay: { [B.MATRIX]: replaceSectionWithBody(mat(), h2, '主表已整体删除（测试变体注入）。') } }); } },
      { name: '矩阵特性列引用不存在编号文案锁定', messageIncludes: '引用了不存在的特性编号', run: (c) => c.run({ families: ['trace'], overlay: { [B.MATRIX]: mutateTableCell(mat(), 'traceability-main', 0, '特性', 'FEAT-AUTH-99') } }) },
    ],
    'TRACE-COVERAGE-JUNIT': [
      { name: '--junit 指定路径不存在不含 XML', messageIncludes: '--junit 指定路径不存在或不含 XML', run: (c) => { const e = getEnvRoots(); return c.run({ families: ['trace'], paths: [B.TC], junit: path.join(path.dirname(e.junitPass), 'no-such-junit-dir', 'missing.xml') }); } },
      { name: '关联验收标准否定字样文案锁定', messageIncludes: '等否定字样', run: (c) => c.run({ families: ['trace'], paths: [B.TC], overlay: { [B.TC]: mutateTableCell(tc(), 'test-cases', 0, '关联验收标准', '暂不测试（不覆盖）') } }) },
      { name: '关联验收标准无任何合法 AC 编号', messageIncludes: '未在“关联验收标准”列填写任何合法 AC 编号', run: (c) => c.run({ families: ['trace'], paths: [B.TC], overlay: { [B.TC]: mutateTableCell(tc(), 'test-cases', 0, '关联验收标准', '—') } }) },
    ],
    'TRACE-TR-RELEASE-STATE': [
      { name: '关联 draft TR 非生效状态文案锁定', messageIncludes: '状态不是 effective', run: (c) => { const x = getExtraRoot(c.lib); let r = mutateTableCell(mat(), 'traceability-main', 0, '状态', '待测试'); r = mutateTableCell(r, 'traceability-main', 0, '测试报告', x.trCode); return c.runAt(x.root, { families: ['trace'], overlay: { [x.matrixRel]: r } }); } },
      { name: '生效态 TR 准出结论为非通过值', messageIncludes: '测试报告【准出结论】必须为', run: (c) => { const x = getExtraRoot(c.lib); let tr = setFrontmatterField(x.trRaw, 'status', 'effective'); tr = setTrConcl(tr, '不通过', undefined); let m = mutateTableCell(mat(), 'traceability-main', 0, '状态', '待测试'); m = mutateTableCell(m, 'traceability-main', 0, '测试报告', x.trCode); return c.runAt(x.root, { families: ['trace'], overlay: { [x.matrixRel]: m, [x.trRel]: tr } }); } },
      { name: '有条件通过 TR 缺有效例外编号', messageIncludes: '未绑定有效 exception_ids', run: (c) => { const x = getExtraRoot(c.lib); let tr = setFrontmatterField(x.trRaw, 'status', 'effective'); tr = setTrConcl(tr, '有条件通过', []); let m = mutateTableCell(mat(), 'traceability-main', 0, '状态', '待测试'); m = mutateTableCell(m, 'traceability-main', 0, '测试报告', x.trCode); return c.runAt(x.root, { families: ['trace'], overlay: { [x.matrixRel]: m, [x.trRel]: tr } }); } },
    ],
    'TRACE-COVERAGE-ALL-ITEMS': [
      { name: '含契约枚举外的自造检查项', messageIncludes: '含非契约枚举的检查项文本', run: (c) => c.run({ families: ['trace'], overlay: { [B.MATRIX]: appendTableRow(mat(), 'matrix-checks-21', ['自造非契约检查项XYZ', '按契约逐条核对', '是']) } }) },
      { name: '检查项含证据列但证据为空破折号', messageIncludes: '缺少非空证据', run: (c) => { const r1 = addEvidenceColToCheckTable(mat(), 'matrix-checks-21'); const r2 = mutateTableCell(r1, 'matrix-checks-21', 0, '证据', '—'); return c.run({ families: ['trace'], overlay: { [B.MATRIX]: r2 } }); } },
    ],
    'EXEC-CR-GATE': [
      { name: 'CR 提出方确认非法枚举文案锁定', messageIncludes: 'CR 提出方确认必须为', run: (c) => { const x = getExtraRoot(c.lib); let r = replaceLine(x.crRaw, /^\| 提出方确认 \|/, '| 提出方确认 | 随便确认 |'); r = setFrontmatterField(r, '提出方确认', '随便确认'); return c.runAt(x.root, { families: ['exec'], overlay: { [x.crRel]: r } }); } },
      { name: '已关闭 CR 缺落地证据必须阻断', messageIncludes: '缺少可核对落地证据', run: (c) => { const x = getExtraRoot(c.lib); let r = setFrontmatterField(x.crRaw, '结论', '已完成'); r = setFrontmatterField(r, '提出方确认', '已确认'); r = replaceLine(r, /^\| 结论 \|/, '| 结论 | 已完成 |'); r = replaceLine(r, /^\| 提出方确认 \|/, '| 提出方确认 | 已确认 |'); r = r.replace(/commit\s*[:：]?\s*[0-9a-f]{7,40}/gi, '无').replace(/(PR|MR)\s*[#!]?\d+/gi, '无').replace(/https?:\/\/\S+/g, '无').replace(/JUnit/gi, '无').replace(/测试报告\s*[:：]?\s*TR-/g, '无').replace(/证据\s*[:：]/g, '无'); return c.runAt(x.root, { families: ['exec'], overlay: { [x.crRel]: r } }); } },
    ],
    'EXEC-BRANCH-GATE': [
      { name: 'DELIVERY 分支任务编号与任务包字段不一致', messageIncludes: '与“任务包”字段', run: (c) => { const br = getBranchRoot(); let r = setFrontmatterField(br.delivRaw, '分支', 'feat/auth/TASK-AUTH-02-01'); r = setFrontmatterField(r, '任务包', 'TASK-AUTH-09-09'); return c.runAt(br.root, { families: ['exec'], branch: 'feat/auth/TASK-AUTH-02-01', overlay: { [br.delivRel]: r } }); } },
    ],
    'EXEC-SCOPE-GATE': [
      { name: '严格项目 TASK 缺 doc_scope 被拦截', messageIncludes: 'TASK 缺少非空 frontmatter doc_scope', run: (c) => { const x = getExtraRoot(c.lib); const ap = path.join(x.root, '.sdlc/actors.yaml'); fs.mkdirSync(path.dirname(ap), { recursive: true }); fs.writeFileSync(ap, 'actors: []\n'); try { return c.runAt(x.root, { families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/auth/CardService.java'], overlay: { [B.TASK]: task().replace(/^doc_scope:\n(?:  - .*\n)+/m, '') } }); } finally { fs.rmSync(ap, { force: true }); } } },
      { name: '指定任务包编号不存在', messageIncludes: '无法定位任务包', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-99-99', changedFiles: ['src/main/java/auth/CardService.java'] }) },
      { name: 'frontmatter write_scope 为空数组', messageIncludes: '必须同时提供非空 frontmatter write_scope', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/auth/CardService.java'], overlay: { [B.TASK]: setWriteScopeYaml(task(), []) } }) },
      { name: 'write_scope 与写权限表不一致文案锁定', messageIncludes: '与 §5 写权限表', run: (c) => c.run({ command: 'exec', families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/auth/CardService.java'], overlay: { [B.TASK]: setWriteScopeYaml(task(), ['src/main/java/auth/**', 'src/other-only/**']) } }) },
      { name: '改动 AGENTS.md 命中禁改区文案锁定', messageIncludes: '禁改区', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['AGENTS.md'] }) },
      { name: 'TASK 在 write_scope 声明受保护治理路径被拦截', messageIncludes: '覆盖受保护治理/工具产物路径', run: (c) => c.run({ families: ['exec'], task: 'TASK-AUTH-02-01', changedFiles: ['src/main/java/auth/CardService.java'], overlay: { [B.TASK]: setWriteScopeYaml(task(), ['.sdlc/runs/**', 'src/main/java/auth/**']) } }) },
    ],
    'SEC-CRED-SCAN': [
      { name: '明文密码赋值分支类型锁定', messageIncludes: '明文密码/密钥赋值（类型=password-assignment', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: appendToSectionBody(feat(), '1. 业务概述', 'password = "' + 'Q9w8E7r6T5y4' + '"') } }) },
    ],
    'SEC-MCP-ISOLATION': [
      { name: 'TASK 外部 MCP 来源切片未用不可信标签包裹', messageIncludes: '未使用 <untrusted_external_source>', run: (c) => { const t0 = task(); const i0 = t0.indexOf('<!-- ctx:begin '); if (i0 < 0) throw new Error('未找到 ctx:begin'); const j0 = t0.indexOf('-->', i0); const r = t0.slice(0, j0) + ' source="mcp:external-wiki" ' + t0.slice(j0); return c.run({ overlay: { [B.TASK]: r } }); } },
    ],
    'GATE-EFFECTIVE-TAMPERED': [
      { name: 'content_sha256 格式合法但内容哈希不符', messageIncludes: 'content_sha256 不一致', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'content_sha256', 'sha256:' + '0'.repeat(64)) } }) },
    ],
    'GATE-INVALID-APPROVAL': [
      { name: 'approval.content_sha256 非 sha256 格式', messageIncludes: 'approval.content_sha256 缺失或不是合法的 sha256', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'content_sha256', 'not-a-sha') } }) },
    ],
    'TASK-SLICE-SET-MATCH': [
      { name: '生成区删除 ctx: 声明行', messageIncludes: '缺少 ctx:', run: (c) => { const lines = task().split('\n'); const bIdx = lines.findIndex((l) => l.includes('SDLC:GENERATED:BEGIN')); const ci = lines.findIndex((l, i) => i > bIdx && /^ctx\s*:/.test(l)); if (ci < 0) throw new Error('未找到 ctx: 行'); lines.splice(ci, 1); return c.run({ paths: [B.TASK], overlay: { [B.TASK]: lines.join('\n') } }); } },
      { name: '生成区 ctx: 声明改为无导致三方集合不一致', messageIncludes: '三方集合不一致', run: (c) => c.run({ paths: [B.TASK], overlay: { [B.TASK]: replaceLine(task(), /^ctx\s*:/, 'ctx: 无') } }) },
      { name: 'ctx:begin 块 code 属性与声明文档对不一致', messageIncludes: '切片 (文档, 章节) 集合不一致', run: (c) => { const t0 = task(); const i0 = t0.indexOf('<!-- ctx:begin '); const j0 = t0.indexOf('-->', i0); const head = t0.slice(i0, j0).replace('code="MOD-AUTH"', 'code="MOD-BILL"'); return c.run({ paths: [B.TASK], overlay: { [B.TASK]: t0.slice(0, i0) + head + t0.slice(j0) } }); } },
    ],
  };

  const EXTRA_NEGS_R5 = {
    'GATE-ENV-NO-DOCS': [
      { name: '显式路径不存在分支锁定', exitCode: 2, messageIncludes: '显式指定的检查路径不存在', run: (c) => c.run({ command: 'lint', paths: [path.join(c.base.root, 'docs/requirements/definitely-missing-xyz-123.md')] }) },
      { name: '显式路径存在但未命中受检文档分支锁定', exitCode: 2, messageIncludes: '显式指定路径未命中任何受检 Markdown 文档', run: (c) => c.run({ command: 'lint', paths: ['docs/00-governance/kit-manifest.json'] }) },
      { name: '默认扫描零受管文档分支锁定', exitCode: 2, messageIncludes: '默认扫描未发现任何受治理文档', run: (c) => { const e = getEnvRoots(); return c.runAt(e.emptyRoot, { command: 'lint' }); } },
    ],
    'INSTALL-VERSION-LOCK': [
      { name: 'manifest 解析失败精确文案分支', skipKitLock: false, exitCode: 2, messageIncludes: 'kit-manifest.json 解析失败', run: (c) => c.run({ skipKitLock: false, exitCode: 2, overlay: { 'docs/00-governance/kit-manifest.json': '{ broken json again' } }) },
      { name: 'kitVersion 不匹配版本锁拦截文案分支', exitCode: 2, messageIncludes: '版本锁拦截', run: (c) => {
        const km = JSON.parse(readText(path.join(c.base.root, 'docs/00-governance/kit-manifest.json')));
        km.kitVersion = '0.0.0-wrong-2';
        return c.run({ skipKitLock: false, overlay: { 'docs/00-governance/kit-manifest.json': JSON.stringify(km) } });
      } },
      { name: 'requireKitManifest 强制清单模式缺清单', exitCode: 2, messageIncludes: '缺少 kit-manifest.json', run: (c) => { const e = getEnvRoots(); return c.runAt(e.unrecRoot, { command: 'lint', skipKitLock: false, requireKitManifest: true }); } },
      { name: 'callerPackVersion 不一致精确文案分支', exitCode: 2, messageIncludes: '调用方技能包版本 callerPackVersion', run: (c) => c.run({ skipKitLock: false, callerPackVersion: '1.8.8' }) },
    ],
    'DB-LOGIC-DELETE': [
      { name: '表名长度超 62 上限违反命名正则', messageIncludes: '不符合命名规则', run: (c) => {
        const longName = 'cardacct' + 'a'.repeat(60);
        return c.run({ rules: ['DB-LOGIC-DELETE'], paths: [B.DB], overlay: { [B.DB]: mutateTableCell(db(), 'db-tables', 0, '表名', longName) } });
      } },
      // db-field-table-R5b：向 DB 追加独立的 | 字段 | 类型 | 字段核对表（仅 2 列，不进入 indexTables），精确驱动 MD 字段表分支
      { name: 'MD 字段表 is_deleted 类型非 tinyint', messageIncludes: '字段表【is_deleted】类型应为 tinyint', run: (c) => {
        const t = '\n\n<!-- table:db-fields-md-probe -->\n\n| 字段 | 类型 |\n| --- | --- |\n| card_no | varchar(32) |\n| is_deleted | varchar(10) |\n| delete_token | bigint unsigned |\n';
        return c.run({ rules: ['DB-LOGIC-DELETE'], paths: [B.DB], overlay: { [B.DB]: appendToSectionBody(db(), h2AboveAnchor(db(), 'db-indexes'), '补充字段核对说明。' + t) } });
      } },
      { name: 'MD 字段表仅有 is_deleted 缺配套 delete_token', messageIncludes: 'DB 字段表声明了 is_deleted 但未声明配套的 delete_token', run: (c) => {
        const t = '\n\n<!-- table:db-fields-md-probe -->\n\n| 字段 | 类型 |\n| --- | --- |\n| card_no | varchar(32) |\n| is_deleted | tinyint unsigned |\n';
        return c.run({ rules: ['DB-LOGIC-DELETE'], paths: [B.DB], overlay: { [B.DB]: appendToSectionBody(db(), h2AboveAnchor(db(), 'db-indexes'), '补充字段核对说明。' + t) } });
      } },
      { name: 'MD 字段表仅有 delete_token 缺配套 is_deleted', messageIncludes: 'DB 字段表声明了 delete_token 但未声明配套的 is_deleted', run: (c) => {
        const t = '\n\n<!-- table:db-fields-md-probe -->\n\n| 字段 | 类型 |\n| --- | --- |\n| card_no | varchar(32) |\n| delete_token | bigint unsigned |\n';
        return c.run({ rules: ['DB-LOGIC-DELETE'], paths: [B.DB], overlay: { [B.DB]: appendToSectionBody(db(), h2AboveAnchor(db(), 'db-indexes'), '补充字段核对说明。' + t) } });
      } },
      { name: '唯一索引字段含 is_deleted 精确文案分支', messageIncludes: '索引表唯一索引字段包含 is_deleted', run: (c) => {
        return c.run({ rules: ['DB-LOGIC-DELETE'], paths: [B.DB], overlay: { [B.DB]: mutateTableCell(db(), 'db-indexes', 0, '字段', 'card_no, is_deleted') } });
      } },
      { name: '唯一索引缺 delete_token（表含 is_deleted）精确文案分支', messageIncludes: '未包含 delete_token，删除旧行后将阻塞同名新记录', run: (c) => {
        let r = mutateTableCell(db(), 'db-indexes', 0, '字段', 'card_no');
        const t = '\n\n<!-- table:db-fields-md-probe -->\n\n| 字段 | 类型 |\n| --- | --- |\n| card_no | varchar(32) |\n| is_deleted | tinyint unsigned |\n| delete_token | bigint unsigned |\n';
        r = appendToSectionBody(r, h2AboveAnchor(db(), 'db-indexes'), '补充字段核对说明。' + t);
        return c.run({ rules: ['DB-LOGIC-DELETE'], paths: [B.DB], overlay: { [B.DB]: r } });
      } },
    ],
    'GATE-INVALID-APPROVAL': [
      { name: 'approval.signer_id 键删除缺失', messageIncludes: 'approval.signer_id 缺失或非字符串', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: localDeleteNestedFm(feat(), 'approval', 'signer_id') } }) },
      { name: 'approval.signer_id 为空字符串', messageIncludes: 'approval.signer_id 缺失或非字符串', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'signer_id', '') } }) },
    ],
    'SEM-ROLE-REGISTRY': [
      { name: '特殊兜底标签“无角色”未登记时走专属文案', messageIncludes: '引用了未登记角色【无角色】', run: (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '角色为「无角色」的访客可见') } }) },
      { name: '特殊兜底标签“任何人”未登记时走专属文案', messageIncludes: '引用了未登记角色【任何人】', run: (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '角色为「任何人」均可操作') } }) },
      { name: '特殊兜底标签“公开用户”未登记时走专属文案', messageIncludes: '引用了未登记角色【公开用户】', run: (c) => c.run({ overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '前提', '角色为「公开用户」可查看') } }) },
    ],
    'LINT-REVIEW-REPORT': [
      { name: '评审结论非法枚举专属文案分支', messageIncludes: '评审结论必须是 待评审/通过/有条件通过/不通过', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, 'review_decision', '待定结论') } }) },
      { name: '评审人填岗位代号 R10 专属文案分支', messageIncludes: '评审人字段缺失或填了角色代码/占位符', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, '评审人', 'R10') } }) },
      { name: 'reviewed_target_sha256 非法格式专属文案分支', messageIncludes: 'reviewed_target_sha256 必须为合法 SHA256 值', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, 'reviewed_target_sha256', 'not-a-valid-sha') } }) },
      { name: '通过结论存在未关闭 P0 问题专属文案分支', messageIncludes: '存在未关闭 P0 问题仍给出通过结论', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: localAppendReviewP0Row(base.reviewDoc.raw) } }) },
      { name: '目标文档编号为空占位专属文案分支', messageIncludes: 'REVIEW 报告必须填写非空 目标文档编号', run: (c) => c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: setFrontmatterField(base.reviewDoc.raw, '目标文档编号', '—') } }) },
      { name: '发现项处置列非法枚举专属文案分支', messageIncludes: '的处置列非法', run: (c) => {
        const tr = localFindTableRange(base.reviewDoc.raw, ['发现', '严重级别', '处置', '关闭证据']);
        const headers = splitTableLine(tr.lines[tr.headerIdx]);
        const row = headers.map((h) => {
          if (h.startsWith('发现')) return '处置非法测试发现项';
          if (h.startsWith('严重级别')) return 'P1';
          if (h.startsWith('处置')) return 'pending';
          if (h.startsWith('关闭证据')) return '—';
          return '处置列非法分支验证说明';
        });
        tr.lines.splice(tr.end, 0, '| ' + row.join(' | ') + ' |');
        return c.run({ paths: [base.reviewDoc.rel], overlay: { [base.reviewDoc.rel]: tr.lines.join('\n') } });
      } },
    ],
    'API-IF-IN-TD': [
      { name: '关联接口项未在 TD if-registry 登记专属文案分支', messageIncludes: '未在所属 TD 的接口清单表（if-registry）中登记为行定义', run: (c) => c.run({ rules: ['API-IF-IN-TD'], overlay: { [B.API]: setFrontmatterField(api(), '关联接口项', 'IF-AUTH-01、IF-AUTH-99') } }) },
      { name: 'API 总览行未列入头部关联接口项专属文案分支', messageIncludes: '未列入文档头部/frontmatter 的“关联接口项”字段', run: (c) => c.run({ rules: ['API-IF-IN-TD'], overlay: { [B.API]: mutateTableCell(api(), 'api-overview', 0, '接口项编号', 'IF-AUTH-02') } }) },
      { name: 'API 接口项未在 TD 接口清单定义专属文案分支', messageIncludes: '未在 TD 接口清单表行中定义', run: (c) => {
        let r = mutateTableCell(api(), 'api-overview', 0, '接口项编号', 'IF-AUTH-99');
        r = setFrontmatterField(r, '关联接口项', 'IF-AUTH-01、IF-AUTH-99');
        return c.run({ rules: ['API-IF-IN-TD'], overlay: { [B.API]: r } });
      } },
    ],
  };

  for (const d of P2_RULES) {
    if (EXTRA_NEGS[d.ruleId]) d.neg.push(...EXTRA_NEGS[d.ruleId]);
    if (EXTRA_NEGS_R5[d.ruleId]) d.neg.push(...EXTRA_NEGS_R5[d.ruleId]);
    if (d.ruleId === 'GATE-INVALID-APPROVAL') {
      d.neg.push(
        { name: 'effective 文档缺失 approval 签名块专属文案分支', messageIncludes: '缺少 frontmatter.approval 签名块', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: removeFrontmatterBlock(feat(), 'approval') } }) },
        { name: 'approval.review_mode 非 independent 专属文案分支', messageIncludes: 'approval.review_mode 必须为 independent', run: (c) => c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: setFrontmatterNestedField(feat(), 'approval', 'review_mode', 'self-review') } }) },
      );
    }
    if (EXTRA_POS[d.ruleId]) d.pos = EXTRA_POS[d.ruleId];
  }

  let _bugRootCache = null;
  const getBugRoot = () => {
    if (_bugRootCache) return _bugRootCache;
    const b = getUnitBase();
    const root = trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bug-root-')));
    fs.cpSync(b.root, root, { recursive: true });
    const w = writeDoc(root, 'BUG', {});
    _bugRootCache = { root, bugRel: w.rel, bugRaw: w.raw };
    return _bugRootCache;
  };
  const EXTRA_NEGS_R6 = {
    'LINT-FRONTMATTER-SCHEMA': [
      { name: 'BUG 文档逃逸归因必填缺失专属文案分支', messageIncludes: '【逃逸归因必填】frontmatter 缺少必填字段 root_cause_stage', run: (c) => {
        const b = getBugRoot();
        const r = setFrontmatterField(b.bugRaw, 'root_cause_stage', '');
        return c.runAt(b.root, { paths: [b.bugRel], overlay: { [b.bugRel]: r } });
      } },
    ],
    'LINT-ID-FORMAT-NO-SKIP': [
      { name: '定义表编号列纯文本零编号 token 专属文案分支', messageIncludes: '定义表【编号】列未包含任何合法受控编号', run: (c) => {
        return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: mutateTableCell(feat(), 'acceptance', 0, '编号', '\u0060\u0060') } });
      } },
    ],
    'LINT-APPROVAL-STATE': [
      { name: '开放问题未闭环但正文声称全部问题已关闭专属文案分支', messageIncludes: '正文声称“问题已全部关闭”，但开放问题表中仍存在未关闭行', run: (c) => {
        let r = appendTableRow(feat(), 'open-questions', ['9', '密码历史次数上限是否调整', '王芳', '2026-12-31', '待确认', 'open', '—']);
        r = appendToSectionBody(r, '1. 业务概述', '经项目组复核确认，当前全部问题已关闭，无遗留风险。');
        return c.run({ paths: [B.FEAT], overlay: { [B.FEAT]: r } });
      } },
      { name: 'strict 下 TC 手改 reviewed 缺少人类签名终审卡链', messageIncludes: '缺少有效的人类签名终审卡评审链', run: (c) => {
        const sr = getStrictChainRoot();
        const tcRaw = setFrontmatterField(readText(path.join(sr.root, B.TC)), 'status', 'reviewed');
        return c.runAt(sr.root, { paths: [B.TC], overlay: { [B.TC]: tcRaw } });
      } },
    ],
    'TRACE-COVERAGE-JUNIT': [
      { name: '无测试用例引用的孤立 AC 专属文案分支', messageIncludes: '未被任何测试用例在“关联验收标准”列有效引用（孤立 AC / 未覆盖）', run: (c) => {
        const lines = feat().split('\n');
        const ai = lines.findIndex((l) => l.trim() === '<!-- table:acceptance -->');
        const hi = lines.findIndex((l, i) => i > ai && l.trim().startsWith('|'));
        const headers = splitTableLine(lines[hi]);
        const row0 = splitTableLine(lines[hi + 2]);
        const ci = headers.findIndex((h) => h.replace(/[（(].*$/, '').trim() === '编号');
        const orig = (row0[ci] || 'AC-AUTH-01-01').trim();
        const suffix = orig.match(/\d+$/) ? orig.match(/\d+$/)[0] : '01';
        const repl = suffix === '99' ? '98' : '99';
        const newId = orig.replace(/\d+$/, repl);
        const r = mutateTableCell(feat(), 'acceptance', 0, '编号', newId);
        const e = getEnvRoots();
        return c.run({ families: ['trace'], paths: [B.FEAT], junit: e.junitPass, overlay: { [B.FEAT]: r } });
      } },
    ],
    'EXEC-BRANCH-GATE': [
      { name: 'TASK 正文残留废弃 feature/TASK- 分支字面量专属文案分支', messageIncludes: '文档仍包含已废弃的分支前缀 feature/TASK-', run: (c) => {
        const r = mustReplace(task(), '本任务包交付卡片冻结能力的实现与自测', '实现分支参考：feature/TASK-AUTH-02-01（历史遗留写法）。本任务包交付卡片冻结能力的实现与自测');
        return c.run({ families: ['exec'], branch: 'feat/auth/TASK-AUTH-02-01', paths: [B.TASK], overlay: { [B.TASK]: r } });
      } },
    ],
    'TASK-SLICE-SET-MATCH': [
      { name: '引用切片内容变更触发 slice_sha256 不一致专属文案分支', messageIncludes: '的 slice_sha256 已变化（快照', run: (c) => {
        const r = appendToSectionBody(mod(), '7. 业务规则清单', '新增第 7 节切片内测试条款：批量冻结需写审计流水，用于验证 slice_sha256 快照一致性校验分支。');
        return c.run({ paths: [B.TASK], overlay: { [B.MOD]: r } });
      } },
    ],
  };
  for (const d of P2_RULES) {
    if (EXTRA_NEGS_R6[d.ruleId]) d.neg.push(...EXTRA_NEGS_R6[d.ruleId]);
    if (d.ruleId === 'TASK-UPSTREAM-NOT-EFFECTIVE') {
      d.neg.push({
        name: 'strict 下 TC 标记 reviewed 但缺少有效人类签名终审卡链',
        messageIncludes: '缺少有效的人类签名终审卡评审链',
        run: (c) => {
          const sr = getStrictChainRoot();
          const tcRaw = setFrontmatterField(readText(path.join(sr.root, B.TC)), 'status', 'reviewed');
          return c.runAt(sr.root, { paths: [B.TASK], command: 'check', overlay: { [B.TASK]: taskWithReviewedTc(), [B.TC]: tcRaw } });
        },
      });
      d.pos = (c) => {
        const safeRun = (fn) => {
          try { return fn(); } catch (e) { return { findings: [{ rule_id: 'TASK-UPSTREAM-NOT-EFFECTIVE', message: 'EXCEPTION:' + String(e.message || e) }], exitCode: 2 }; }
        };
        // A: 514 跳过守卫——占位引用 '待填写'（isPlaceholderText=true）基线跳过，变异不跳过则报“引用上游文档不存在”
        const rA = safeRun(() => c.run({
          paths: [B.TASK],
          command: 'check',
          overlay: { [B.TASK]: appendRowByHeader(task(), 'task-refs', { '引用的文档': '待填写', '来源': '占位行', '定位': '占位', '版本': 'v1.0', '状态': '占位', '需读章节': '§7', '校验值': '—' }) },
        }));
        // B: 509 跳过守卫——TASK 移除 task-refs 锚点使 refTable 为 undefined，基线跳过；变异不跳过访问 refTable.headers 抛错或门禁非零退出
        const rB = safeRun(() => c.run({
          paths: [B.TASK],
          command: 'check',
          overlay: { [B.TASK]: task().replace('<!-- table:task-refs -->', '') },
        }));
        // C: 507 跳过守卫——非 TASK 文档携带 task-refs 表并含不存在引用，基线按 t.type !== 'TASK' 跳过；变异不跳过则报引用不存在
        const featWithRefs = appendToSectionBody(feat(), '1. 业务概述', '<!-- table:task-refs -->\n\n| 引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值 |\n| --- | --- | --- | --- | --- | --- | --- |\n| 不存在的上游XX-01 | 上游 | docs/x.md | v1.0 | 草稿 | §1 | — |');
        const rC = safeRun(() => c.run({
          paths: [B.FEAT],
          command: 'check',
          overlay: { [B.FEAT]: featWithRefs },
        }));
        // D: TC 上游 reviewed 锁定后通过（TC 分支跳过 effective 要求；TC draft 由反例验证报错）
        const rD = safeRun(() => c.run({
          paths: [B.TASK],
          command: 'check',
          overlay: { [B.TASK]: taskWithReviewedTc(), [B.TC]: setFrontmatterField(tc(), 'status', 'reviewed') },
        }));
        // E: 合法例外补偿 TASK 引用 draft 目标（仅精确匹配登记的 compensating_task/code 且校验通过的例外豁免 effective）
        let rE = { findings: [], exitCode: 0 };
        try {
          const comp = getExceptionCompRoot();
          rE = safeRun(() => c.runAt(comp.root, { paths: [comp.taskRel], command: 'check' }));
        } catch (e) {
          rE = { findings: [{ rule_id: 'TASK-UPSTREAM-NOT-EFFECTIVE', message: 'EXCEPTION:' + String(e.message || e) }], exitCode: 2 };
        }
        return {
          findings: [...(rA.findings || []), ...(rB.findings || []), ...(rC.findings || []), ...(rD.findings || []), ...(rE.findings || [])],
          exitCode: Math.max(rA.exitCode || 0, rB.exitCode || 0, rC.exitCode || 0, rD.exitCode || 0, rE.exitCode || 0),
        };
      };
    }
  }
  return P2_RULES;
}

function replaceSectionEmpty(raw, h2Title) {
  const lines = raw.split('\n');
  const startIdx = lines.findIndex((l) => l.trim() === `## ${h2Title}`);
  if (startIdx < 0) throw new Error(`replaceSectionEmpty 未找到章节 ## ${h2Title}`);
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) { endIdx = i; break; }
  }
  return [...lines.slice(0, startIdx + 1), '', ...lines.slice(endIdx)].join('\n').replace(/\n{3,}/g, '\n\n');
}

function injectSqlLine(dbRaw, constraintLine) {
  // 在第一个 CREATE TABLE 语句最后一个 ');' 闭合括号前插入唯一索引约束行
  const s = String(dbRaw);
  const createIdx = s.search(/CREATE\s+TABLE\b/i);
  if (createIdx < 0) throw new Error('DB 文档中未找到 CREATE TABLE DDL 语句');
  const closeIdx = s.indexOf('\n);', createIdx);
  if (closeIdx < 0) throw new Error('未找到 CREATE TABLE 的闭合 \\n);');
  return s.slice(0, closeIdx) + ',\n  ' + constraintLine + s.slice(closeIdx);
}

/**
 * 执行单条规则的电池：正例 + 全部反例。
 * 正例标准：目标 rule_id 0 findings 且 exitCode === 0；
 * 反例标准：目标 rule_id >=1 findings，且若期望 exitCode 指定则严格相等，否则 exitCode !== 0（warning-only 规则另记）。
 */
export function runRuleBattery(lib, ruleId) {
  const defs = buildCaseDefs(lib);
  const found = defs.find((d) => d.ruleId === ruleId);
  if (!found) throw new Error(`未定义的 L2 规则测试电池：${ruleId}`);
  const base = getUnitBase();
  const makeRunner = (defaultExit) => {
    const runSpec = (repoRoot, spec = {}) => {
      const s = { ...spec };
      if (!s.rules) s.rules = [ruleId];
      const res = runGateWith(lib, repoRoot, s);
      return res;
    };
    return runSpec;
  };
  const runBase = makeRunner();
  const c = {
    lib,
    base,
    run: (spec = {}, opts = {}) => {
      const res = runBase(opts.repoRoot || base.root, spec);
      return res;
    },
    runAt: (root, spec = {}) => runBase(root, spec),
  };

  // 注意：c.run 第一个参数支持额外 opts.repoRoot，但电池内已用 c.runAt，这里保持简单签名
  c.run = (spec = {}) => runBase(base.root, spec);

  const posRes = found.pos(c);
  const posFindings = (posRes.findings || []).filter((f) => f.rule_id === ruleId);
  const positiveOk = posFindings.length === 0 && posRes.exitCode === 0;

  const negResults = [];
  for (const n of found.neg) {
    let res = null;
    let err = null;
    try { res = n.run(c); } catch (e) { err = e; }
    if (err || !res) {
      negResults.push({ name: n.name, ok: false, error: err ? String(err.stack || err.message || err) : 'no result' });
      continue;
    }
    const targetFindings = (res.findings || []).filter((f) => f.rule_id === ruleId);
    const expExit = n.exitCode !== undefined ? n.exitCode : undefined;
    let exitOk;
    if (expExit !== undefined) exitOk = res.exitCode === expExit;
    else exitOk = res.exitCode !== 0 || posRes.findings.some((f) => f.rule_id === ruleId);
    // 若规则元数据默认 severity=error，未指定 exitCode 时同样要求非零退出（防止 warning 降级假阳性未拦截）
    const meta = lib.RULE_MAP && lib.RULE_MAP.get ? lib.RULE_MAP.get(ruleId) : null;
    if (expExit === undefined && meta && meta.severity === 'error') exitOk = res.exitCode !== 0;
    const msgText = targetFindings.map((f) => f.message || '').join('\n');
    const needles = n.messageIncludes ? (Array.isArray(n.messageIncludes) ? n.messageIncludes : [n.messageIncludes]) : [];
    const msgOk = needles.every((nd) => msgText.includes(nd));
    const minOk = n.minFindings !== undefined ? targetFindings.length >= Number(n.minFindings) : true;
    negResults.push({
      name: n.name,
      ok: targetFindings.length >= 1 && exitOk && msgOk && minOk,
      messageOk: msgOk,
      minOk,
      count: targetFindings.length,
      exitCode: res.exitCode,
      messages: targetFindings.slice(0, 2).map((f) => f.message),
      nonTargetRulesInRes: [...new Set((res.findings || []).filter((f) => f.rule_id !== ruleId).map((f) => f.rule_id))],
    });
  }
  return {
    ruleId,
    tier: lib.RULE_MAP && lib.RULE_MAP.get ? (lib.RULE_MAP.get(ruleId)?.tier || '') : '',
    positiveOk,
    positiveFindings: posFindings.map((f) => f.message),
    positiveExit: posRes.exitCode,
    negativeCount: found.neg.length,
    negativePassed: negResults.filter((r) => r.ok).length,
    ok: positiveOk && negResults.length >= 3 && negResults.every((r) => r.ok),
    negatives: negResults,
  };
}

export function allRuleIds(lib) {
  return lib.RULES.map((r) => r.id);
}

export function runAllBatteries(lib, { ruleIds } = {}) {
  const ids = ruleIds || allRuleIds(lib);
  const results = ids.map((id) => runRuleBattery(lib, id));
  const totalNeg = results.reduce((s, r) => s + r.negativeCount, 0);
  const passedNeg = results.reduce((s, r) => s + r.negativePassed, 0);
  return {
    ok: results.length === ids.length && results.every((r) => r.ok),
    totalRules: results.length,
    passedRules: results.filter((r) => r.ok).length,
    totalNegatives: totalNeg,
    passedNegatives: passedNeg,
    failedRuleIds: results.filter((r) => !r.ok).map((r) => r.ruleId),
    results,
  };
}
