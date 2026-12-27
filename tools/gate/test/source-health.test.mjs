import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { KIT_ROOT, REPO_ROOT, contracts, listFilesRecursive } from './helpers/sandbox.mjs';

const SRC_DIR = path.join(REPO_ROOT, 'tools', 'gate', 'src');
const KIT_DOCS = path.join(KIT_ROOT, 'docs');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'));
}

test('gate 源码不含已删除的流程模块与流程术语残留', () => {
  const files = listFilesRecursive(SRC_DIR);
  const forbiddenFiles = [
    'approval-signature.ts', 'audit.ts', 'context.ts', 'exception-core.ts', 'exceptions.ts',
    'gov-tools.ts', 'migrate.ts', 'review-chain.ts', 'review-orchestrator.ts', 'review-schema.ts',
    'runners.ts', 'verdict.ts', 'metrics/rework.ts', 'rules/evidence.ts', 'rules/exec.ts',
    'rules/role-access.ts', 'rules/roles.ts', 'rules/workflow.ts',
  ];
  for (const f of forbiddenFiles) {
    assert.ok(!files.includes(f), `tools/gate/src 不应存在旧流程模块：${f}`);
  }
  const legacy = /\bactors\.yaml\b|\bowners\.yaml\b|\broles\.yaml\b|\bpermissions\.json\b|review-card|review_card|review-prepare|review-submit\b|\bapprove\b|\bapproval\b|\bhandoff\b|run[\s_-]?lease|\bROLE-|\bAPPROVAL-|exception-payload|audit_anchor|metrics-baseline|rework-baseline|prompt_only|sdlc-context/i;
  const hits = [];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
    for (const m of text.matchAll(new RegExp(legacy.source, 'gi'))) {
      hits.push(`${rel}: ${m[0]}`);
    }
  }
  assert.deepEqual(hits, [], `源码中残留旧流程术语：\n${hits.join('\n')}`);
});

test('契约健康：规则/阶段/评审契约保持 v4 最小形态，无旧流程段', () => {
  const rules = readJson('contracts/rules.json');
  assert.ok(Array.isArray(rules.rules) && rules.rules.length > 0);
  for (const k of ['e2eRules', 'processRules', 'ruleAliases']) {
    assert.ok(!(k in rules), `rules.json 不应保留旧规则段 ${k}`);
  }
  const ids = rules.rules.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, '规则 ID 不得重复');
  assert.ok(ids.includes('STAGE-OPEN-QUESTIONS'), 'rules.json 必须登记 STAGE-OPEN-QUESTIONS');
  for (const r of rules.rules) {
    assert.ok(r.id && r.severity && r.exitCode !== undefined && r.title, `规则登记不完整：${JSON.stringify(r)}`);
    assert.doesNotMatch(r.id, /^(?:ROLE|APPROVAL|EXCEPTION|AUDIT|REWORK|PILOT|PROMOTION|HANDOFF|LEASE)-/);
  }

  const phases = readJson('contracts/workflow/phases.json').phases;
  assert.deepEqual(phases.map((p) => p.id), ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8']);
  const manifestSkills = fs.readFileSync(path.join(REPO_ROOT, 'manifest.yaml'), 'utf8')
    .split(/^skills:\s*$/m)[1].split(/\n\S/)[0]
    .match(/^\s*-\s+([a-z0-9-]+)\s*$/gm).map((l) => l.replace(/^\s*-\s+/, '').trim());
  for (const p of phases) {
    assert.ok(p.name && Array.isArray(p.requiredOutputs) && p.requiredOutputs.length > 0, `阶段 ${p.id} 定义不完整`);
    assert.ok(manifestSkills.includes(p.exitSkill), `阶段 ${p.id} exitSkill=${p.exitSkill} 未在 manifest 登记`);
    for (const k of ['requiredRoles', 'humanDecision', 'reviewers', 'signers', 'handoff', 'approval']) {
      assert.ok(!(k in p), `阶段 ${p.id} 不应保留流程字段 ${k}`);
    }
  }

  const review = readJson('contracts/review/review.json');
  assert.deepEqual(review.dimensions.map((d) => d.id), [
    'spec-correctness', 'consistency-traceability', 'api-db-uiux',
    'implementation-correctness', 'tests-evidence', 'security-readability',
  ]);
  assert.deepEqual(review.severities, ['blocker', 'major', 'minor']);
  assert.deepEqual(review.blockingSeverities, ['blocker', 'major']);
  assert.deepEqual(review.findingRequiredFields, ['severity', 'summary', 'evidence', 'suggestion']);
  assert.equal(review.reportSchema.schema_version, 'critic-report/v1');
  assert.ok(!('human_attestation' in review) && !('signature' in review) && !('card' in review));
});

test('kit 卫生：仅交付 v4 最小资产，旧流程文件与旧脚本不存在', () => {
  const files = listFilesRecursive(KIT_ROOT);
  const scripts = fs.readdirSync(path.join(KIT_DOCS, '00-governance', 'scripts')).filter((f) => f.endsWith('.cjs') || f.endsWith('.ps1'));
  assert.deepEqual(scripts.sort(), ['sdlc-gate.cjs']);
  assert.ok(!files.some((f) => f.endsWith('.ps1')), 'kit 不应包含旧版 .ps1 包装脚本');
  assert.ok(!files.some((f) => /governance-seeds|ownership-matrix\.md|ssot-rules\.md|design-decisions\.md|error-codes\.yaml|review-prompt\.md|sdlc-context\.cjs/.test(f)), 'kit 残留旧流程文件');

  const templates = fs.readdirSync(path.join(KIT_DOCS, '00-governance', 'templates')).filter((f) => f.endsWith('.md'));
  const expectedTemplates = Object.values(contracts().types).map((s) => s.template).concat('README.md');
  assert.deepEqual(templates.sort(), expectedTemplates.sort(), 'kit 模板应为 21 份模板 + README.md');
});

test('16 个 SKILL.md：强制澄清/TDD、上游上下文门禁与解锁提示、体积约束', () => {
  const manifest = fs.readFileSync(path.join(REPO_ROOT, 'manifest.yaml'), 'utf8');
  const skills = [...manifest.matchAll(/^\s*-\s+(sdlc-[a-z0-9-]+)\s*$/gm)].map((m) => m[1]);
  assert.equal(skills.length, 16);
  const texts = new Map();
  for (const skill of skills) {
    const abs = path.join(REPO_ROOT, skill, 'SKILL.md');
    assert.ok(fs.existsSync(abs), `缺少 ${skill}/SKILL.md`);
    const raw = fs.readFileSync(abs, 'utf8');
    const bytes = Buffer.byteLength(raw, 'utf8');
    assert.ok(bytes < 6144, `${skill}/SKILL.md 体积 ${bytes} 必须 < 6144`);
    texts.set(skill, raw);
    assert.ok(raw.includes('**上游/上下文门禁**'), `${skill} 缺少上游/上下文门禁`);
    assert.ok(raw.includes('STAGE-OPEN-QUESTIONS'), `${skill} 上游门禁未引用 STAGE-OPEN-QUESTIONS`);
    assert.ok(raw.includes('不写/不改任何交付物'), `${skill} 上游门禁缺少停止且不写不改约束`);
    assert.ok(raw.includes('列出缺失项与需补充信息'), `${skill} 上游门禁缺少缺失/补充提示`);
    assert.ok(raw.includes('解锁'), `${skill} 上游门禁缺少解锁下游提示`);
  }

  for (const skill of [
    'sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux',
  ]) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('**强制澄清前置（grilling）**'), `${skill} 缺少强制 grilling 前置段落`);
    assert.ok(raw.includes('调用 skill 工具加载并真实执行 `sdlc-grilling`'), `${skill} 未强制调用 skill 工具加载 sdlc-grilling`);
    assert.ok(raw.includes('直接问用户') || raw.includes('向用户提问'), `${skill} 未要求直接向用户提问`);
    assert.ok(raw.includes('.sdlc/grilling/'), `${skill} 未要求澄清记录落盘 .sdlc/grilling/`);
    assert.ok(raw.includes('未答复前禁写文档'), `${skill} 未禁止未获答复前写正式文档`);
    assert.ok(raw.includes('已关闭/已解决/已确认/不适用'), `${skill} 未要求回填开放问题关闭状态`);
  }

  for (const skill of ['sdlc-to-testing', 'sdlc-to-tasks']) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('上游开放问题全部关闭'), `${skill} 未要求检查上游开放问题已关闭`);
    assert.ok(raw.includes('不得带未关闭开放问题继续'), `${skill} 未阻断带未关闭开放问题继续`);
  }

  const impl = texts.get('sdlc-implement');
  assert.ok(impl.includes('开始编码前必须调用 skill 工具加载 `sdlc-test-driven-development` 并真实按其执行'), 'sdlc-implement 未强制加载并执行 TDD 技能');
  assert.ok(impl.includes('红/绿证据与 JUnit'), 'sdlc-implement 未要求红/绿证据与 JUnit');
  assert.ok(impl.includes('sdlc-change-request'), 'sdlc-implement 未覆盖变更修复的 TDD 要求');

  const tdd = texts.get('sdlc-test-driven-development');
  assert.ok(tdd.includes('可被 sdlc-implement 默认加载执行'), 'TDD 技能未说明被 implement 默认加载');
  assert.ok(tdd.includes('调用 skill 工具加载本技能并真实按本规则执行'), 'TDD 技能未要求真实加载执行');
  assert.ok(tdd.includes('红/绿执行证据与 JUnit XML'), 'TDD 技能未要求红/绿证据与 JUnit');

  const grilling = texts.get('sdlc-grilling');
  assert.ok(grilling.includes('强制加载的澄清器'), 'grilling 未补充被强制加载的澄清器职责');
  assert.ok(grilling.includes('直接向用户提问'), 'grilling 未要求直接向用户提问');
  assert.ok(grilling.includes('不直接写业务受管文档'), 'grilling 未限制不写业务受管文档');

  const agents = fs.readFileSync(path.join(KIT_ROOT, 'AGENTS.md'), 'utf8');
  for (const needle of ['STAGE-OPEN-QUESTIONS', '强制澄清前置', 'sdlc-grilling', '强制 TDD', 'sdlc-test-driven-development', '上游/上下文门禁', '解锁']) {
    assert.ok(agents.includes(needle), `kit AGENTS.md 缺少原则：${needle}`);
  }
});

test('旧流程源码/契约/脚本与评测资产已从仓库删除', () => {
  const removed = [
    'contracts/roles/permissions.json', 'contracts/cards.generated.json', 'contracts/context-baselines.json',
    'contracts/conventions/status-machines.json', 'contracts/workflow/ownership.yaml',
    'scripts/check-pilot-readiness.mjs', 'scripts/check-promotion-evidence.mjs', 'scripts/collect-readability-pilot.mjs',
    'scripts/install-role-bundle.ps1', 'scripts/rehearse-v3-migration.mjs', 'scripts/run-full-flow-sim.mjs',
    'scripts/run-pilot-converge-closure.mjs', 'scripts/run-runner-equivalence.mjs', 'scripts/run-simulated-evals.mjs',
    'scripts/check-contract-enforcement.mjs',
    'evals/run-golden-eval.mjs', 'evals/run-v21-eval.mjs', 'evals/golden', 'evals/reports', 'evals/pilot-evidence',
    'examples/0to1-demo/run-full-flow.mjs',
    'docs/user-guide/adoption-boundaries.md', 'docs/user-guide/ci-audit-anchor.md', 'docs/user-guide/pilot-evidence-archive.md',
    'docs/user-guide/role-playbooks', 'docs/migration',
  ];
  for (const rel of removed) {
    assert.ok(!fs.existsSync(path.join(REPO_ROOT, rel)), `旧流程资产应已删除：${rel}`);
  }
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'examples', '0to1-demo', 'run-demo.mjs')));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'evals', 'README.md')));
});
