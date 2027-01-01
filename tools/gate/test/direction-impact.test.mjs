import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  DEFAULT_TASK, cleanupTemp, cloneProject, createCleanProject, findingsOf, mutateDoc, readText, removeFile,
  renderDoc, replaceOnce, ruleIds, runGate, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-dirimpact-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

const CR_REL = 'docs/00-governance/changes/cr-20261223-001.md';
const CR_CODE = 'CR-20261223-001';
const ARCHIVE_DATE = '20261227';
const REAL_DOC_IDS = [
  'PRD-100', 'MOD-AUTH', 'FEAT-AUTH-01', 'TD-AUTH-001', 'ADR-0001', 'API-AUTH-001', 'DB-AUTH-001', 'UIUX-AUTH-001',
  'TASK-AUTH-02-01', 'TP-AUTH-001', 'TR-AUTH-v1.0.0', 'ITER-2026-01', 'v1.0.0', 'INC-20261223-01', 'SEC-20261223-01',
  'docs/tasks/auth-delivery.md', 'docs/testing/auth/auth-test-cases.md', 'docs/testing/auth/auth-bugs.md',
  'docs/tasks/task-list.md',
];

function upsertFrontmatter(raw, fields) {
  const norm = raw.replace(/\r\n/g, '\n');
  const m = norm.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error('文档缺少 frontmatter');
  const keys = new Set(Object.keys(fields));
  const lines = m[1].split('\n').filter((l) => {
    const km = l.match(/^([^:\s][^:]*):/);
    return !(km && keys.has(km[1].trim()));
  });
  for (const [k, v] of Object.entries(fields)) {
    if (v === null || v === undefined) continue;
    lines.push(`${k}: ${v}`);
  }
  return `---\n${lines.join('\n')}\n---\n` + norm.slice(m[0].length);
}

function insertTableRow(raw, anchor, cells) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const a = lines.findIndex((l) => l.trim() === `<!-- table:${anchor} -->`);
  if (a < 0) throw new Error(`缺少 table:${anchor}`);
  let sep = -1;
  for (let i = a + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
  }
  if (sep < 0) throw new Error(`table:${anchor} 缺少分隔行`);
  let end = sep + 1;
  while (end < lines.length && lines[end].trim().startsWith('|')) end++;
  lines.splice(end, 0, `| ${cells.join(' | ')} |`);
  return lines.join('\n');
}

function setImpactRowsAt(root, rel, rows) {
  const lines = readText(root, rel).replace(/\r\n/g, '\n').split('\n');
  const idx = lines.findIndex((l) => l.trim() === '<!-- table:change-impact -->');
  if (idx < 0) throw new Error('缺少 table:change-impact 锚点');
  let sep = -1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
  }
  if (sep < 0) throw new Error('change-impact 表缺少分隔行');
  let end = sep + 1;
  while (end < lines.length && lines[end].trim().startsWith('|')) end++;
  lines.splice(sep + 1, end - (sep + 1), ...rows.map((r) => `| ${r.join(' | ')} |`));
  writeText(root, rel, lines.join('\n'));
}

function setImpactRows(root, rows) {
  setImpactRowsAt(root, CR_REL, rows);
}

function makeImpactRows(changedIds, extraIds = [], overrides = {}) {
  const ids = Array.from(new Set([...REAL_DOC_IDS, ...changedIds, ...extraIds]));
  return ids.map((id) => {
    if (overrides[id]) return [id, ...overrides[id]];
    if (changedIds.includes(id)) {
      return [id, '本CR修订', '已同步', '新版本保留原编号段并在 frontmatter 写 变更来源: CR-20261223-001，change-map 标注齐全；lint 退出码 0'];
    }
    if (id.endsWith('task-list.md')) {
      return [id, '下游', '活文档更新', '任务清单按原编号核对并更新对应状态与证据；lint 退出码 0'];
    }
    return [id, '下游', '核对无需修改', '核验引用编号、规则与路径未变更；lint/trace 退出码 0'];
  });
}

function reviseDoc(root, rel, newRel) {
  const raw = readText(root, rel);
  const archiveRel = `docs/.archive/${ARCHIVE_DATE}/${rel}`;
  writeText(root, archiveRel, raw);
  removeFile(root, rel);
  const revised = upsertFrontmatter(raw, {
    version: 'v2.0',
    原文档版本: 'v1.0',
    变更来源: CR_CODE,
    替代文档: archiveRel,
  });
  writeText(root, newRel, revised);
  return { newRel, archiveRel };
}

function addSiblingFeat(root) {
  let raw = renderDoc('FEAT', {
    placementOverrides: { code: 'FEAT-AUTH-02', title: '账户冻结特性二' },
    fmOverrides: { 所属模块: 'MOD-AUTH' },
  });
  raw = raw
    .replaceAll('FR-AUTH-01-01', 'FR-AUTH-02-01')
    .replaceAll('AC-AUTH-01-01', 'AC-AUTH-02-01')
    .replaceAll('FEAT-AUTH-01', 'FEAT-AUTH-02');
  raw = insertTableRow(raw, 'dependency', ['依赖', 'FEAT-AUTH-01', '账户认证前置特性', '若前置特性变更需同步本特性']);
  writeText(root, 'docs/requirements/auth/auth-feat-02-freeze.md', raw);
}

function makeFeatRevisionProject(prefix = 'sdlc-impact-feat-', { sibling = true } = {}) {
  const p = cloneProject(base, prefix);
  reviseDoc(p.root, 'docs/requirements/auth/auth-feat-01-login.md', 'docs/requirements/auth/auth-feat-01-login-revised.md');
  if (sibling) addSiblingFeat(p.root);
  setImpactRows(p.root, makeImpactRows(['FEAT-AUTH-01'], sibling ? ['FEAT-AUTH-02'] : []));
  return p;
}

function addFrontmatterFields(root, rel, fields) {
  const raw = readText(root, rel);
  writeText(root, rel, upsertFrontmatter(raw, fields));
}

function appendAfterHeading(root, rel, heading, text) {
  const raw = readText(root, rel).replace(/\r\n/g, '\n');
  if (!raw.includes(heading)) throw new Error(`缺少标题 ${heading}`);
  writeText(root, rel, raw.replace(`${heading}\n`, `${heading}\n\n${text}\n`));
}

function miniTable(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

// ---------------------------------------------------------------- CR-IMPACT-SYNC

test('CR-IMPACT-SYNC：无变更文档的干净项目/样例 CR 不误报', () => {
  const res = runGate(base.root, ['lint']);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'CR-IMPACT-SYNC').length, 0, res.out);
  assert.equal(findingsOf(res, 'TRACE-DIRECTION').length, 0, res.out);
});

test('CR-IMPACT-SYNC 正例：FEAT 替代版本 + 同级 FEAT 依赖 + 下游依赖全部在 change-impact 列明', () => {
  const p = makeFeatRevisionProject();
  const res = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'CR-IMPACT-SYNC').length, 0, res.out);
});

test('CR-IMPACT-SYNC 正例：本 CR 新增文档使用 处置=新增', () => {
  const p = cloneProject(base, 'sdlc-impact-additive-');
  let raw = renderDoc('FEAT', {
    placementOverrides: { code: 'FEAT-AUTH-02', title: '新增账户冻结特性' },
    fmOverrides: { 所属模块: 'MOD-AUTH' },
  });
  raw = raw
    .replaceAll('FR-AUTH-01-01', 'FR-AUTH-02-01')
    .replaceAll('AC-AUTH-01-01', 'AC-AUTH-02-01')
    .replaceAll('FEAT-AUTH-01', 'FEAT-AUTH-02');
  raw = upsertFrontmatter(raw, { 变更来源: CR_CODE });
  writeText(p.root, 'docs/requirements/auth/auth-feat-02-freeze.md', raw);
  setImpactRows(p.root, [
    ['FEAT-AUTH-02', '新增', '新增', '本 CR 新增 FEAT-AUTH-02，frontmatter 变更来源 含 CR-20261223-001；lint 退出码 0'],
  ]);
  const res = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'CR-IMPACT-SYNC').length, 0, res.out);
});

test('CR-IMPACT-SYNC 负例：change-impact 表缺失/列缺失', () => {
  const noTable = makeFeatRevisionProject('sdlc-impact-notable-');
  const lines = readText(noTable.root, CR_REL).replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === '<!-- table:change-impact -->');
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## 3.'));
  lines.splice(start, end - start);
  writeText(noTable.root, CR_REL, lines.join('\n'));
  let r = runGate(noTable.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /必须在 §2 影响 提供 change-impact 表/.test(f.message)), r.out);

  const noCol = makeFeatRevisionProject('sdlc-impact-nocol-');
  const ncl = readText(noCol.root, CR_REL).replace(/\r\n/g, '\n').split('\n');
  const anchor = ncl.findIndex((l) => l.trim() === '<!-- table:change-impact -->');
  let hdr = anchor + 1;
  while (hdr < ncl.length && !ncl[hdr].trim().startsWith('|')) hdr++;
  let tableEnd = hdr;
  while (tableEnd < ncl.length && ncl[tableEnd].trim().startsWith('|')) tableEnd++;
  ncl.splice(hdr, tableEnd - hdr,
    '| 受影响文档 | 处置 | 依据与验证证据 |',
    '| --- | --- | --- |',
    '| FEAT-AUTH-01 | 已同步 | 新版本保留原编号段并写 变更来源: CR-20261223-001；lint 退出码 0 |');
  writeText(noCol.root, CR_REL, ncl.join('\n'));
  r = runGate(noCol.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /change-impact 表缺少必需列：关系/.test(f.message)), r.out);
});

test('change impact：自动计算变更文档与全部关联文档并列出缺失评估行', () => {
  const p = makeFeatRevisionProject('sdlc-change-impact-auto-');
  setImpactRows(p.root, [
    ['FEAT-AUTH-01', '本CR修订', '已同步', '替代版本保留原编号段、归档原文档、frontmatter 变更来源 与 change-map；lint 退出码 0'],
  ]);
  const r = runGate(p.root, ['change', 'impact', '--file', CR_REL]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.json.command, 'change impact');
  assert.equal(r.json.complete, false);
  assert.ok(r.json.changed.some((x) => x.relPath.includes('auth-feat-01-login-revised.md')), r.out);
  const missIds = r.json.missing.map((x) => x.code || x.relPath);
  assert.ok(missIds.includes('TD-AUTH-001'), r.out);
  assert.ok(missIds.includes('docs/testing/auth/auth-test-cases.md') || r.json.missing.some((x) => x.relPath.includes('auth-test-cases')), r.out);
});

test('change impact：变更文档行缺失、关联处置依据占位计入 missing；CR 不存在返回 exit 2', () => {
  const p = makeFeatRevisionProject('sdlc-change-impact-invalid-');
  const rows = makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02'])
    .filter((r) => r[0] !== 'FEAT-AUTH-01' && r[0] !== 'TD-AUTH-001')
    .concat([['TD-AUTH-001', '下游', '核对无需修改', '待补充']]);
  setImpactRows(p.root, rows);
  const r = runGate(p.root, ['change', 'impact', '--file', CR_REL]);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.json.complete, false, r.out);
  assert.equal(r.json.changed[0].disposition, null, r.out);
  assert.equal(r.json.changed[0].expected, '已同步', r.out);
  assert.ok(r.json.missing.some((x) => x.kind === 'changed' && x.code === 'FEAT-AUTH-01'), r.out);
  assert.ok(r.json.missing.some((x) => x.kind === 'related' && x.code === 'TD-AUTH-001'), r.out);

  const missingCr = runGate(p.root, ['change', 'impact', '--file', 'docs/00-governance/changes/cr-20990101-001-missing.md']);
  assert.equal(missingCr.code, 2, missingCr.out);
  assert.equal(missingCr.json.findings[0].rule_id, 'GATE-ENV-NO-DOCS', missingCr.out);
});

test('CR-IMPACT-SYNC 负例：遗漏关联文档影响评估（TD/API/同级 FEAT/TASKLIST）', () => {
  const p = makeFeatRevisionProject('sdlc-impact-miss-');
  const rows = makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02'])
    .filter((r) => !['TD-AUTH-001', 'FEAT-AUTH-02', 'docs/tasks/task-list.md'].includes(r[0]));
  setImpactRows(p.root, rows);
  const r = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  const msgs = findingsOf(r, 'CR-IMPACT-SYNC').map((f) => f.message).join('\n');
  assert.match(msgs, /遗漏受影响依赖方 TD-AUTH-001/);
  assert.match(msgs, /遗漏受影响依赖方 FEAT-AUTH-02/);
  assert.match(msgs, /遗漏受影响依赖方 docs\/tasks\/task-list\.md/);
  assert.match(msgs, /change impact --file/);
});

test('CR-IMPACT-SYNC 负例：处置不实/依据占位/幽灵文档/非 TASKLIST 活文档更新/新增误用', () => {
  const fakeSync = makeFeatRevisionProject('sdlc-impact-fakesync-');
  setImpactRows(fakeSync.root, makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02'], {
    'TD-AUTH-001': ['本CR修订', '已同步', '未更新 TD 文档却误标已同步；lint 退出码 0'],
  }));
  let r = runGate(fakeSync.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /处置=已同步 要求 TD-AUTH-001 是活动文档且 frontmatter 变更来源 含 CR-20261223-001/.test(f.message)), r.out);

  const placeholder = makeFeatRevisionProject('sdlc-impact-placeholder-');
  setImpactRows(placeholder.root, makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02'], {
    'TD-AUTH-001': ['下游', '核对无需修改', '—'],
  }));
  r = runGate(placeholder.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /处置=核对无需修改 必须在 依据与验证证据 写明非占位依据/.test(f.message)), r.out);

  const ghost = makeFeatRevisionProject('sdlc-impact-ghost-');
  const ghostRows = makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02']);
  ghostRows.push(['PRD-999', '下游', '核对无需修改', '不存在的文档；lint 退出码 0']);
  setImpactRows(ghost.root, ghostRows);
  r = runGate(ghost.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /无法解析为活动文档 code\/路径或合法归档\/新增文档：实际=PRD-999/.test(f.message)), r.out);

  const liveNonTasklist = makeFeatRevisionProject('sdlc-impact-live-');
  setImpactRows(liveNonTasklist.root, makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02'], {
    'TD-AUTH-001': ['下游', '活文档更新', '误用活文档更新；lint 退出码 0'],
  }));
  r = runGate(liveNonTasklist.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /处置=活文档更新 仅允许活动 TASKLIST 活文档.*TD/.test(f.message)), r.out);

  const newMisuse = makeFeatRevisionProject('sdlc-impact-newmisuse-');
  setImpactRows(newMisuse.root, makeImpactRows(['FEAT-AUTH-01'], ['FEAT-AUTH-02'], {
    'TD-AUTH-001': ['下游', '新增', '既有文档误标新增；lint 退出码 0'],
  }));
  r = runGate(newMisuse.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /处置=新增 只能用于本 CR 新增文档/.test(f.message)), r.out);
});

test('CR-IMPACT-SYNC：变更传递链（FEAT v2 + TD v2 同 CR）仍要求 API 等关联文档列入', () => {
  const p = cloneProject(base, 'sdlc-impact-chain-');
  reviseDoc(p.root, 'docs/requirements/auth/auth-feat-01-login.md', 'docs/requirements/auth/auth-feat-01-login-revised.md');
  reviseDoc(p.root, 'docs/design/auth/auth-td-001-design.md', 'docs/design/auth/auth-td-001-design-revised.md');
  const rows = makeImpactRows(['FEAT-AUTH-01', 'TD-AUTH-001']).filter((r) => r[0] !== 'API-AUTH-001');
  setImpactRows(p.root, rows);
  const r = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) => /遗漏受影响依赖方 API-AUTH-001/.test(f.message)), r.out);
});

test('BASELINE-IMMUTABLE：已提交基线文档原地修改被拦截；替代版本+原样归档不误报', () => {
  const p = cloneProject(base, 'sdlc-baseline-');
  const git = (args) => {
    const r = spawnSync('git', ['-C', p.root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
    return r.stdout;
  };
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Tester']);
  git(['add', '-A']);
  git(['commit', '-m', 'baseline']);
  const baseHash = String(git(['rev-parse', 'HEAD'])).trim();

  const apiRel = p.docs.API;
  const apiRaw = readText(p.root, apiRel);
  writeText(p.root, apiRel, apiRaw + '\n补充原地修改说明。\n');
  let r = runGate(p.root, ['lint', '--path', apiRel], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'BASELINE-IMMUTABLE').some((f) => f.file === apiRel && /原地修改/.test(f.message)), r.out);

  writeText(p.root, apiRel, apiRaw);
  const newCrRel = 'docs/00-governance/changes/cr-20261227-001-baseline.md';
  const newCrCode = 'CR-20261227-001';
  const featRel = 'docs/requirements/auth/auth-feat-01-login.md';
  const featRaw = readText(p.root, featRel);
  const archiveRel = `docs/.archive/${ARCHIVE_DATE}/${featRel}`;
  writeText(p.root, archiveRel, featRaw);
  removeFile(p.root, featRel);
  writeText(p.root, 'docs/requirements/auth/auth-feat-01-login-revised.md', upsertFrontmatter(featRaw, {
    version: 'v2.0', 原文档版本: 'v1.0', 变更来源: newCrCode, 替代文档: archiveRel,
  }));
  writeText(p.root, newCrRel, renderDoc('CR', { placementOverrides: { code: newCrCode, title: '基线替代变更' } }));
  setImpactRowsAt(p.root, newCrRel, makeImpactRows(['FEAT-AUTH-01']).map((row) => row[0] === 'FEAT-AUTH-01'
    ? ['FEAT-AUTH-01', '本CR修订', '已同步', '替代版本保留原编号段、归档原文档、frontmatter 变更来源与 change-map；lint 退出码 0']
    : row));
  r = runGate(p.root, ['lint', '--path', newCrRel], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(findingsOf(r, 'BASELINE-IMMUTABLE').length, 0, r.out);
  assert.equal(r.code, 0, r.out);
});

test('BASELINE-IMMUTABLE：TC 测试执行结果/证据原地更新允许（G6 执行回填），其它基线文档仍受保护', () => {
  const p = cloneProject(base, 'sdlc-baseline-tc-');
  const git = (args) => {
    const r = spawnSync('git', ['-C', p.root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
    return r.stdout;
  };
  const tcRel = p.docs.TC;
  const baseTc = readText(p.root, tcRel).replace('.sdlc/evidence/junit.xml', '.sdlc/evidence/junit-old.xml');
  writeText(p.root, tcRel, baseTc);
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Tester']);
  git(['add', '-A']);
  git(['commit', '-m', 'baseline']);
  const baseHash = String(git(['rev-parse', 'HEAD'])).trim();

  // G6 测试执行回填：仅更新 TC 结果/证据，基线文档不应被 BASELINE-IMMUTABLE 拦截
  writeText(p.root, tcRel, baseTc.replace('.sdlc/evidence/junit-old.xml', '.sdlc/evidence/junit-full.xml'));
  let r = runGate(p.root, ['lint', '--path', tcRel], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(findingsOf(r, 'BASELINE-IMMUTABLE').length, 0, r.out);
  assert.equal(r.code, 0, r.out);

  // 其它受管基线文档（API）原地更新仍被拦截
  const apiRel = p.docs.API;
  writeText(p.root, apiRel, readText(p.root, apiRel) + '\n补充原地修改说明。\n');
  r = runGate(p.root, ['lint', '--path', apiRel], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'BASELINE-IMMUTABLE').some((f) => f.file === apiRel), r.out);
});

test('BASELINE-IMMUTABLE：TASK 仅刷新 §3 生成区与 §2 校验值允许，改动需读章节仍被拦截', () => {
  const p = cloneProject(base, 'sdlc-baseline-task-refresh-');
  const git = (args) => {
    const r = spawnSync('git', ['-C', p.root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
    return r.stdout;
  };
  const taskRel = p.docs.TASK;
  const buildBefore = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(buildBefore.code, 0, buildBefore.out);
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Tester']);
  git(['add', '-A']);
  git(['commit', '-m', 'baseline']);
  const baseHash = String(git(['rev-parse', 'HEAD'])).trim();

  // 模拟 kit 投影升级后的机器刷新（仅 §3 生成区与 §2 校验值变化）
  mutateDoc(p.root, taskRel, (raw) => raw
    .replace(/<!-- SDLC:GENERATED:BEGIN -->[\s\S]*?<!-- SDLC:GENERATED:END -->/, '<!-- SDLC:GENERATED:BEGIN -->\nrefreshed generated context\n<!-- SDLC:GENERATED:END -->')
    .replace(/(\| [^|]* \| v\d+\.\d+ \| [^|]* \| )([0-9a-f]{12})( \|)/g, '$1ffffffffffff$3'));
  let r = runGate(p.root, ['lint', '--path', taskRel], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(findingsOf(r, 'BASELINE-IMMUTABLE').length, 0, r.out);

  // 修改 §2 需读章节（人工改变任务范围）仍被 BASELINE-IMMUTABLE 拦截
  mutateDoc(p.root, taskRel, (raw) => raw.replace(/\| §7 \|/, '| §7、§9 |'));
  r = runGate(p.root, ['lint', '--path', taskRel], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'BASELINE-IMMUTABLE').some((f) => f.file === taskRel), r.out);
});

test('CR-IMPACT-SYNC：TASK 仅 §3 生成区/§2 校验值机器刷新不视为基线实际改写', () => {
  const p = makeFeatRevisionProject('sdlc-impact-task-refresh-');
  const git = (args) => {
    const r = spawnSync('git', ['-C', p.root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
    return r.stdout;
  };
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Tester']);
  git(['add', '-A']);
  git(['commit', '-m', 'baseline']);
  const baseHash = String(git(['rev-parse', 'HEAD'])).trim();

  const taskRel = p.docs.TASK;
  mutateDoc(p.root, taskRel, (raw) => raw
    .replace(/<!-- SDLC:GENERATED:BEGIN -->[\s\S]*?<!-- SDLC:GENERATED:END -->/, '<!-- SDLC:GENERATED:BEGIN -->\nrefreshed generated context\n<!-- SDLC:GENERATED:END -->')
    .replace(/(\| [^|]* \| v\d+\.\d+ \| [^|]* \| )([0-9a-f]{12})( \|)/g, '$1ffffffffffff$3'));
  let r = runGate(p.root, ['lint', '--path', CR_REL], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(findingsOf(r, 'CR-IMPACT-SYNC').length, 0, r.out);
  const imp = runGate(p.root, ['change', 'impact', '--file', CR_REL], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(imp.code, 0, imp.out);
  assert.equal(imp.json.complete, true, imp.out);

  // 修改 §2 需读章节（人工任务范围变更）仍视为基线实际改写，与“核对无需修改”冲突
  mutateDoc(p.root, taskRel, (raw) => raw.replace(/\| §7 \|/, '| §7、§9 |'));
  r = runGate(p.root, ['lint', '--path', CR_REL], { env: { SDLC_BASE_REF: baseHash } });
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) =>
    /处置=核对无需修改 与基线实际改动不一致/.test(f.message) && f.message.includes(taskRel)), r.out);
});

test('CR-IMPACT-SYNC 负例：Git 基线实际修改与 change-impact“核对无需修改”冲突', () => {
  const p = cloneProject(base, 'sdlc-impact-diff-');
  setImpactRowsAt(p.root, CR_REL, [
    ['PRD-100', '本CR修订', '核对无需修改', '样例行'],
    ['API-AUTH-001', '同级', '核对无需修改', '核验接口未受影响'],
  ]);
  const git = (args) => {
    const r = spawnSync('git', ['-C', p.root, ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
    return r.stdout;
  };
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Tester']);
  git(['add', '-A']);
  git(['commit', '-m', 'baseline']);
  const baseHash = String(git(['rev-parse', 'HEAD'])).trim();

  const apiRel = p.docs.API;
  writeText(p.root, apiRel, readText(p.root, apiRel) + '\n补充说明。\n');
  const r = runGate(p.root, ['lint', '--path', CR_REL], { env: { SDLC_BASE_REF: baseHash } });
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'CR-IMPACT-SYNC').some((f) =>
    /处置=核对无需修改 与基线实际改动不一致/.test(f.message) && f.message.includes(apiRel)), r.out);
});

test('CR-IMPACT-SYNC 正例：后续替代版本继承旧 CR 变更来源时，旧 CR 历史行不被追溯重算', () => {
  const p = cloneProject(base, 'sdlc-impact-heritage-');
  let featRaw = renderDoc('FEAT', {
    placementOverrides: { code: 'FEAT-AUTH-02', title: '历史变更特性' },
    fmOverrides: { 所属模块: 'MOD-AUTH' },
  });
  featRaw = featRaw
    .replaceAll('FR-AUTH-01-01', 'FR-AUTH-02-01')
    .replaceAll('AC-AUTH-01-01', 'AC-AUTH-02-01')
    .replaceAll('FEAT-AUTH-01', 'FEAT-AUTH-02');
  const featRel = 'docs/requirements/auth/auth-feat-02-history.md';
  writeText(p.root, featRel, upsertFrontmatter(featRaw, { 变更来源: CR_CODE }));
  setImpactRows(p.root, [
    ['FEAT-AUTH-02', '新增', '新增', '本 CR 新增 FEAT-AUTH-02；frontmatter 变更来源含 CR-20261223-001；lint 退出码 0'],
  ]);
  let r = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'CR-IMPACT-SYNC').length, 0, r.out);

  const newCrRel = 'docs/00-governance/changes/cr-20261227-001-heritage.md';
  const newCrCode = 'CR-20261227-001';
  const oldRaw = readText(p.root, featRel);
  const archiveRel = `docs/.archive/${ARCHIVE_DATE}/${featRel}`;
  writeText(p.root, archiveRel, oldRaw);
  removeFile(p.root, featRel);
  writeText(p.root, 'docs/requirements/auth/auth-feat-02-history-revised.md', upsertFrontmatter(oldRaw, {
    version: 'v2.0', 原文档版本: 'v1.0', 变更来源: `${CR_CODE}、${newCrCode}`, 替代文档: archiveRel,
  }));
  writeText(p.root, newCrRel, renderDoc('CR', { placementOverrides: { code: newCrCode, title: '后续替代变更' } }));
  setImpactRowsAt(p.root, newCrRel, makeImpactRows(['FEAT-AUTH-02']).map((row) => row[0] === 'FEAT-AUTH-02'
    ? ['FEAT-AUTH-02', '本CR修订', '已同步', '替代版本归档原文档、frontmatter 变更来源含 CR-20261223-001、CR-20261227-001 与 change-map；lint 退出码 0']
    : row));

  r = runGate(p.root, ['lint', '--path', newCrRel]);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'CR-IMPACT-SYNC').length, 0, r.out);
  r = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'CR-IMPACT-SYNC').length, 0, r.out);
});

// ---------------------------------------------------------------- TRACE-DIRECTION

test('TRACE-DIRECTION 正例：干净项目、TC 引用 TP、同级 FEAT 依赖均不误报', () => {
  const clean = runGate(base.root, ['lint']);
  assert.equal(clean.code, 0, clean.out);
  assert.equal(findingsOf(clean, 'TRACE-DIRECTION').length, 0, clean.out);

  const p = cloneProject(base, 'sdlc-direction-ok-');
  addFrontmatterFields(p.root, p.docs.TC, { 测试计划: 'TP-AUTH-001' });
  addSiblingFeat(p.root);
  let r = runGate(p.root, ['lint', '--path', p.docs.TC]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);
  r = runGate(p.root, ['lint', '--path', 'docs/requirements/auth/auth-feat-02-freeze.md']);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);
});

test('TRACE-DIRECTION 正例：试点误报回归（目录/对照/证据表格与配套设计引用不判方向）', () => {
  const p = cloneProject(base, 'sdlc-direction-pilot-ok-');

  // MOD §8 功能需求清单列出所属 FEAT 合法
  appendAfterHeading(p.root, p.docs.MOD, '## 8. 功能需求清单', miniTable(
    ['特性', '说明'],
    [['FEAT-AUTH-01', '账户登录与冻结特性目录']],
  ));
  let r = runGate(p.root, ['lint', '--path', p.docs.MOD]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);

  // PRD §6 模块清单列出 MOD 合法（基线已含 MOD-AUTH；追加说明行仍不误报）
  appendAfterHeading(p.root, p.docs.PRD, '## 6. 模块清单', miniTable(
    ['模块', '说明'],
    [['MOD-AUTH', '账户认证模块目录']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.PRD]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);

  // TD §8 非功能方案/§11 架构决策记录引用 ADR/API/DB 属于配套/对照说明
  appendAfterHeading(p.root, p.docs.TD, '## 8. 非功能方案', miniTable(
    ['文档', '说明'],
    [['ADR-0001', '架构决策对照'], ['API-AUTH-001', '配套接口契约'], ['DB-AUTH-001', '配套数据设计']],
  ));
  appendAfterHeading(p.root, p.docs.TD, '## 11. 架构决策记录', miniTable(
    ['ADR', '决策主题'],
    [['ADR-0001', '单体边界决策']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.TD]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);

  // DB §1 设计前评估基线引用 API/ADR 合法
  appendAfterHeading(p.root, p.docs.DB, '## 1. 设计前评估（基线引用与差异）', miniTable(
    ['基线文档', '对照说明'],
    [['API-AUTH-001', '接口基线对照'], ['ADR-0001', '架构决策基线']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.DB]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);

  // UIUX 引用 API/TD 作为设计输入允许
  addFrontmatterFields(p.root, p.docs.UIUX, { 关联接口项: 'API-AUTH-001', 关联技术方案: 'TD-AUTH-001' });
  appendAfterHeading(p.root, p.docs.UIUX, '## 2. 交互稿', miniTable(
    ['接口', '用途'],
    [['API-AUTH-001', '页面数据来源']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.UIUX]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);

  // TR/TC 表格引用上游（证据/关联对象）不误报
  appendAfterHeading(p.root, p.docs.TR, '## 2. 执行环境', miniTable(
    ['上游文档', '引用说明'],
    [['TP-AUTH-001', '测试计划'], ['TC-AUTH-01-001', '用例'], ['DELIVERY', '交付说明']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.TR]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);
  appendAfterHeading(p.root, p.docs.TC, '## 2. 用例详情', miniTable(
    ['上游文档', '引用说明'],
    [['TP-AUTH-001', '测试计划'], ['AC-AUTH-01-01', '验收标准']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.TC]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);

  // DELIVERY 证据表引用发布文档不判方向（显式上游任务包仍为 TASK）
  appendAfterHeading(p.root, p.docs.DELIVERY, '## 5. 验证记录', miniTable(
    ['证据文档', '说明'],
    [['v1.0.0', '发布计划对照'], ['RELEASE', '发布记录引用']],
  ));
  r = runGate(p.root, ['lint', '--path', p.docs.DELIVERY]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);
});

test('TRACE-DIRECTION 负例：显式上游字段类型错位被阻断', () => {
  const mod = cloneProject(base, 'sdlc-direction-field-mod-');
  addFrontmatterFields(mod.root, mod.docs.MOD, { 所属总纲: 'FEAT-AUTH-01' });
  let r = runGate(mod.root, ['lint', '--path', mod.docs.MOD]);
  assert.equal(r.code, 1, r.out);
  let msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /MOD .* → FEAT /);
  assert.match(msgs, /所属总纲/);

  const feat = cloneProject(base, 'sdlc-direction-field-feat-');
  addFrontmatterFields(feat.root, feat.docs.FEAT, { 所属模块: 'TD-AUTH-001' });
  r = runGate(feat.root, ['lint', '--path', feat.docs.FEAT]);
  assert.equal(r.code, 1, r.out);
  msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /FEAT .* → TD /);
  assert.match(msgs, /所属模块/);

  const td = cloneProject(base, 'sdlc-direction-field-td-');
  addFrontmatterFields(td.root, td.docs.TD, { 对应需求: 'API-AUTH-001' });
  r = runGate(td.root, ['lint', '--path', td.docs.TD]);
  assert.equal(r.code, 1, r.out);
  msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /TD .* → API /);
  assert.match(msgs, /对应需求/);

  const api = cloneProject(base, 'sdlc-direction-field-api-');
  addFrontmatterFields(api.root, api.docs.API, { 所属技术方案: 'DB-AUTH-001' });
  r = runGate(api.root, ['lint', '--path', api.docs.API]);
  assert.equal(r.code, 1, r.out);
  msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /API .* → DB /);
  assert.match(msgs, /所属技术方案/);

  const delivery = cloneProject(base, 'sdlc-direction-field-del-');
  addFrontmatterFields(delivery.root, delivery.docs.DELIVERY, { 任务包: 'v1.0.0' });
  r = runGate(delivery.root, ['lint', '--path', delivery.docs.DELIVERY]);
  assert.equal(r.code, 1, r.out);
  msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /DELIVERY .* → RELEASE /);
  assert.match(msgs, /任务包/);
});

test('TRACE-DIRECTION 负例：TASK §2 task-refs 引用 TC/TP/TR/BUG/DELIVERY/RELEASE 被阻断（lint/docpack）', () => {
  const p = cloneProject(base, 'sdlc-direction-task-');
  let raw = readText(p.root, p.docs.TASK);
  raw = insertTableRow(raw, 'task-refs', ['TC-AUTH-01-001', '测试用例', 'docs/testing/auth/auth-test-cases.md', 'v1.0', '§1', '—']);
  raw = insertTableRow(raw, 'task-refs', ['TP-AUTH-001', '测试计划', 'docs/testing/auth/auth-tp-001-plan.md', 'v1.0', '§1', '—']);
  raw = insertTableRow(raw, 'task-refs', ['TR-AUTH-v1.0.0', '测试报告', 'docs/testing/auth/auth-tr-v1.0.0.md', 'v1.0', '§1', '—']);
  raw = insertTableRow(raw, 'task-refs', ['docs/testing/auth/auth-bugs.md', '缺陷登记', 'docs/testing/auth/auth-bugs.md', 'v1.0', '§1', '—']);
  raw = insertTableRow(raw, 'task-refs', ['docs/tasks/auth-delivery.md', '交付说明', 'docs/tasks/auth-delivery.md', 'v1.0', '§1', '—']);
  raw = insertTableRow(raw, 'task-refs', ['v1.0.0', '发布计划', 'docs/project/v1-0-0-release-plan.md', 'v1.0', '§1', '—']);
  raw = insertTableRow(raw, 'task-refs', ['docs/misc/non-governed.md', '非受管文档', 'docs/misc/non-governed.md', 'v1.0', '§1', '—']);
  writeText(p.root, p.docs.TASK, raw);

  let r = runGate(p.root, ['lint', '--path', p.docs.TASK]);
  assert.equal(r.code, 1, r.out);
  const msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /TASK .* → TC /);
  assert.match(msgs, /TASK .* → TP /);
  assert.match(msgs, /TASK .* → TR /);
  assert.match(msgs, /TASK .* → BUG /);
  assert.match(msgs, /TASK .* → DELIVERY /);
  assert.match(msgs, /TASK .* → RELEASE /);
  assert.match(msgs, /非受管或无法解析的文档路径 docs\/misc\/non-governed\.md/);

  const build = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(build.code, 1, build.out);
  assert.ok(ruleIds(build).includes('TRACE-DIRECTION'), build.out);
  const verify = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(verify.code, 1, verify.out);
  assert.ok(ruleIds(verify).includes('TRACE-DIRECTION'), verify.out);
});

test('TRACE-DIRECTION 负例：API 引用 TASK/TC、MOD 引用 FEAT/TD、DELIVERY 引用 RELEASE 均被阻断', () => {
  const api = cloneProject(base, 'sdlc-direction-api-');
  addFrontmatterFields(api.root, api.docs.API, { 关联任务: 'TASK-AUTH-02-01', 关联用例: 'TC-AUTH-01-001' });
  let r = runGate(api.root, ['lint', '--path', api.docs.API]);
  assert.equal(r.code, 1, r.out);
  let msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /API .* → TASK /);
  assert.match(msgs, /API .* → TC /);

  const mod = cloneProject(base, 'sdlc-direction-mod-');
  addFrontmatterFields(mod.root, mod.docs.MOD, { 下游特性: 'FEAT-AUTH-01', 下游设计: 'TD-AUTH-001' });
  r = runGate(mod.root, ['lint', '--path', mod.docs.MOD]);
  assert.equal(r.code, 1, r.out);
  msgs = findingsOf(r, 'TRACE-DIRECTION').map((f) => f.message).join('\n');
  assert.match(msgs, /MOD .* → FEAT /);
  assert.match(msgs, /MOD .* → TD /);

  const delivery = cloneProject(base, 'sdlc-direction-del-');
  addFrontmatterFields(delivery.root, delivery.docs.DELIVERY, { 发布计划: 'v1.0.0' });
  r = runGate(delivery.root, ['lint', '--path', delivery.docs.DELIVERY]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-DIRECTION').some((f) => /DELIVERY .* → RELEASE /.test(f.message)), r.out);
});

test('TRACE-DIRECTION：CR/REVIEW/TASKLIST 豁免不误报', () => {
  const p = cloneProject(base, 'sdlc-direction-exempt-');
  addFrontmatterFields(p.root, p.docs.REVIEW, { 目标文档: 'PRD-100, TASK-AUTH-02-01, TC-AUTH-01-001' });
  addFrontmatterFields(p.root, p.docs.TASKLIST, { 复核引用: 'TASK-AUTH-02-01, docs/project/v1-0-0-release-plan.md' });
  const r = runGate(p.root, ['lint', '--path', p.docs.REVIEW, '--path', p.docs.TASKLIST]);
  assert.equal(findingsOf(r, 'TRACE-DIRECTION').length, 0, r.out);
  const cr = runGate(p.root, ['lint', '--path', CR_REL]);
  assert.equal(findingsOf(cr, 'TRACE-DIRECTION').length, 0, cr.out);
});
