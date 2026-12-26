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
