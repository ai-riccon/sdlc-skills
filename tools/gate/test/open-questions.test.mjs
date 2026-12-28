import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanupTemp, cloneProject, createCleanProject, findingsOf, mutateDoc, replaceOnce, runGate, submitPass,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-oq-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

function addOpenQuestionRow(project, type, row) {
  const rel = project.docs[type];
  mutateDoc(project.root, rel, (raw) => {
    const lines = raw.split('\n');
    const anchor = lines.findIndex((l) => l.trim() === '<!-- table:open-questions -->');
    if (anchor < 0) throw new Error(`${type} 缺少 open-questions 表锚点`);
    let sep = -1;
    for (let i = anchor + 1; i < lines.length; i++) {
      if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
    }
    if (sep < 0) throw new Error(`${type} 开放问题表缺少分隔行`);
    lines.splice(sep + 1, 0, `| ${row.join(' | ')} |`);
    return lines.join('\n');
  });
}

test('STAGE-OPEN-QUESTIONS：G1/G2 未关闭开放问题 exit 1，关闭/不适用后通过', () => {
  const deadline = ['1', '冻结接口错误码是否统一走六位业务码', '影响接口设计与验收', '2026-12-31'];

  const openPrd = cloneProject(base, 'sdlc-oq-prd-');
  addOpenQuestionRow(openPrd, 'PRD', [...deadline, '待确认', '待确认']);
  let r = runGate(openPrd.root, ['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 1, r.out);
  const f = findingsOf(r, 'STAGE-OPEN-QUESTIONS');
  assert.equal(f.length, 1, r.out);
  assert.equal(f[0].file, openPrd.docs.PRD);
  assert.match(f[0].message, /冻结接口错误码是否统一走六位业务码/);
  assert.match(f[0].message, /状态=待确认/);
  assert.match(f[0].message, /sdlc-grilling/);
  assert.match(f[0].message, /stage-check --phase G1/);

  replaceOnce(openPrd.root, openPrd.docs.PRD,
    '| 1 | 冻结接口错误码是否统一走六位业务码 | 影响接口设计与验收 | 2026-12-31 | 待确认 | 待确认 |',
    '| 1 | 冻结接口错误码是否统一走六位业务码 | 影响接口设计与验收 | 2026-12-31 | 统一使用六位业务错误码 | 已关闭 |');
  assert.equal(submitPass(openPrd.root, openPrd.docs.PRD, { name: 'oq-prd-pass.json' }).code, 0);
  r = runGate(openPrd.root, ['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'STAGE-OPEN-QUESTIONS').length, 0, r.out);

  const naTd = cloneProject(base, 'sdlc-oq-td-na-');
  addOpenQuestionRow(naTd, 'TD', ['1', '是否需要独立归档库', '影响部署与成本', '2026-12-31', '不适用', '不适用']);
  assert.equal(submitPass(naTd.root, naTd.docs.TD, { name: 'oq-td-na-pass.json' }).code, 0);
  r = runGate(naTd.root, ['stage-check', '--phase', 'G2']);
  assert.equal(r.code, 0, r.out);

  const openTd = cloneProject(base, 'sdlc-oq-td-open-');
  addOpenQuestionRow(openTd, 'TD', ['1', '缓存失效策略是否跨实例广播', '影响一致性设计', '2026-12-31', '待定', '待定']);
  r = runGate(openTd.root, ['stage-check', '--phase', 'G2']);
  assert.equal(r.code, 1, r.out);
  const tf = findingsOf(r, 'STAGE-OPEN-QUESTIONS');
  assert.equal(tf.length, 1, r.out);
  assert.equal(tf[0].file, openTd.docs.TD);
  assert.match(tf[0].message, /缓存失效策略是否跨实例广播/);
  assert.match(tf[0].message, /状态=待定/);

  replacement: {
    replaceOnce(openTd.root, openTd.docs.TD,
      '| 1 | 缓存失效策略是否跨实例广播 | 影响一致性设计 | 2026-12-31 | 待定 | 待定 |',
      '| 1 | 缓存失效策略是否跨实例广播 | 影响一致性设计 | 2026-12-31 | 采用广播并回填 ADR | 已解决 |');
    assert.equal(submitPass(openTd.root, openTd.docs.TD, { name: 'oq-td-resolved-pass.json' }).code, 0);
    r = runGate(openTd.root, ['stage-check', '--phase', 'G2']);
    assert.equal(r.code, 0, r.out);
  }
});

test('STAGE-OPEN-QUESTIONS：REVIEW 待确认项章节不误判，G0 有文档时同样扫描', () => {
  const reviewPending = cloneProject(base, 'sdlc-oq-review-');
  mutateDoc(reviewPending.root, reviewPending.docs.REVIEW, (raw) => raw.replace(
    '## 6. 待确认项\n',
    '## 6. 待确认项\n\n| 项 | 状态 |\n| --- | --- |\n| 上线窗口 | 待确认 |\n',
  ));
  let r = runGate(reviewPending.root, ['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'STAGE-OPEN-QUESTIONS').length, 0, r.out);

  const g0Open = cloneProject(base, 'sdlc-oq-g0-');
  addOpenQuestionRow(g0Open, 'FEAT', ['1', '是否允许同名卡片重复冻结', '影响状态迁移', '2026-12-31', '待讨论', '待确认']);
  r = runGate(g0Open.root, ['stage-check', '--phase', 'G0']);
  assert.equal(r.code, 1, r.out);
  assert.equal(findingsOf(r, 'STAGE-OPEN-QUESTIONS').length, 1, r.out);
});
