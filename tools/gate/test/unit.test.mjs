/**
 * L2 规则单元测试（node:test 入口）：
 * - 覆盖 RULE_MAP 全部 38 条机器规则，每条 1 个正例（0 findings、exit=0）+ >=3 个反例（命中目标 rule_id 且 exit 非零，exit2 规则严格 exit=2）。
 * - 与 L4 变异测试共用 helpers/rule-battery.mjs，保证测试断言口径 100% 一致。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIB } from './helpers/fixtures.mjs';
import { runRuleBattery, allRuleIds } from './helpers/rule-battery.mjs';

const allIds = allRuleIds(LIB);
const cache = new Map();
function getResult(id) {
  if (!cache.has(id)) cache.set(id, runRuleBattery(LIB, id));
  return cache.get(id);
}

test('L2-META: 电池定义覆盖全部 38 条机器规则，每条 >=3 反例且全部命中', () => {
  assert.equal(allIds.length, 38, `契约机器规则总数应为 38，实际=${allIds.length}`);
  const failedIds = [];
  for (const id of allIds) {
    const r = getResult(id);
    if (!r.ok || r.negativeCount < 3) failedIds.push(id);
  }
  assert.deepEqual(failedIds, [], `以下规则电池未全通过：${failedIds.join(', ')}`);
});

for (const id of allIds) {
  test(`L2-RULE ${id}: 1 正例 + >=3 反例全部精确命中`, () => {
    const r = getResult(id);
    assert.ok(r.positiveOk, `正例误报（exit=${r.positiveExit}）：\n${r.positiveFindings.join('\n')}`);
    assert.ok(r.negativeCount >= 3, `反例数不足 3：${r.negativeCount}`);
    const failed = r.negatives.filter((n) => !n.ok);
    assert.equal(failed.length, 0, `${id} 未成功拦截的反例：\n${JSON.stringify(failed, null, 2)}`);
  });
}

test('L2-REGRESSION: LINT-AC-TESTABLE 中文定语搭配消歧（下游 riccon-rbac 实测“正确密码”误报治理）', () => {
  const r = getResult('LINT-AC-TESTABLE');
  assert.ok(r.positiveOk, `“正确密码/正确口令/正确密钥/正确验证码/正常运行时间/非正常运行时长”不得误报：\n${r.positiveFindings.join('\n')}`);
  for (const name of ['剥离正确密码搭配后仍检出操作正确模糊谓词', '剥离正常运行时间搭配后仍检出处理正常模糊谓词']) {
    const neg = r.negatives.find((n) => n.name === name);
    assert.ok(neg && neg.ok, `反例必须命中 LINT-AC-TESTABLE 对应模糊词：${name} -> ${JSON.stringify(neg)}`);
  }
});
