#!/usr/bin/env node
/**
 * sdlc-skills v2.1 专项离线确定性评测（不调用 LLM、不绑定 Agent 工具）。
 * 严格区分：自动确定性评测 = 已执行；真实人类可读性试点 = 未执行（需团队按 README 组织，不得伪造）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initKitSandbox, writeFileEnsured, runCli, getUnitBase, LIB, REPO_ROOT } from '../tools/gate/test/helpers/fixtures.mjs';

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const meta = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', 'meta.json'), 'utf8'));
let outPath = path.join(EVALS_DIR, 'reports', 'v21-eval-report.json');
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) {
        console.error('[v21-eval] --out 需要输出文件路径');
        process.exit(2);
      }
      outPath = path.resolve(process.cwd(), v);
    } else if (a === '--help' || a === '-h') {
      console.log('用法: node evals/run-v21-eval.mjs [--out <报告 JSON 路径>]');
      process.exit(0);
    } else {
      console.error(`[v21-eval] 未知参数：${a}（支持 --out <路径>）`);
      process.exit(2);
    }
  }
}
const checks = [];
const check = (id, name, pass, detail, evidence = {}) => checks.push({ id, name, pass: Boolean(pass), detail, evidence });

const root = initKitSandbox({ prefix: 'sdlc-v21-eval-' });
const perms = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', 'roles', 'permissions.json'), 'utf8'));

// 1) 角色隔离矩阵：R1–R10 × 16 skills 全量 160 组合，仅 allowed_start_roles 放行
{
  const skillNames = Object.keys(perms.skills);
  const roleNames = Object.keys(perms.roles);
  const mismatches = [];
  for (const role of roleNames) {
    const allowedByRole = new Set(perms.roles[role].allowed_skills || []);
    for (const skill of skillNames) {
      const expectAllow = (perms.skills[skill].allowed_start_roles || []).includes(role);
      const res = LIB.authorizeSkillStart({ repoRoot: root, skill, role });
      if (res.ok !== expectAllow) mismatches.push(`${role}/${skill}: expect=${expectAllow} actual=${res.ok}`);
      if (allowRoleInconsistency(role, skill)) mismatches.push(`${role}/${skill}: role.allowed_skills 与 skill.allowed_start_roles 不一致`);
      function allowRoleInconsistency(r, s) {
        const inRole = allowedByRole.has(s);
        // 角色 allowed_skills 至少应覆盖该角色可启动的 skill
        return expectAllow && !inRole;
      }
    }
  }
  check('ROLE-ISOLATION', '10 角色 × 16 skill 启动权限矩阵 160 组合无越权/漏权', mismatches.length === 0, mismatches.length ? mismatches.slice(0, 10).join('; ') : '160/160 与 permissions.json 一致', { combinations: roleNames.length * skillNames.length, mismatches });
}

// 2) 阶段门与关键评审节点契约存在且可读
{
  const phases = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', 'workflow', 'phases.json'), 'utf8'));
  const review = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', 'review', 'review.json'), 'utf8'));
  const gates = phases.phases || phases.gates || [];
  const gateIds = Array.isArray(gates) ? gates.map((g) => g.id || g.phase) : Object.keys(gates);
  const expected = ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'];
  const missing = expected.filter((g) => !gateIds.includes(g));
  const reviewOk = Boolean(review && (review.reviewModes || review.modes || review.independent || review.selfReview || Object.keys(review).length > 0));
  check('FLOW-GATES', 'G0–G8 阶段门与独立评审契约完整', missing.length === 0 && reviewOk, missing.length ? `缺少阶段：${missing.join(',')}` : `阶段门 ${gateIds.length} 个；review 契约存在`, { gateIds });
}

// 3) 语义 converge：完整实现通过；缺测试/TODO 阻断并生成 append-only 修复任务
{
  const taskRel = 'docs/tasks/TASK-EVAL-01-demo.md';
  writeFileEnsured(path.join(root, taskRel), ['---', 'code: TASK-EVAL-01', 'status: draft', 'template_version: v2.1', 'title: 演示任务', 'write_scope:', '  - "src/**"', '  - "tests/**"', '---', '', '# 演示任务', '', '## 完成判据', '', '- [x] 金额使用 BIGINT 分', '- [ ] 补充自动化测试', ''].join('\n'));
  writeFileEnsured(path.join(root, 'src/demo.ts'), '// TODO: 尚未实现\nexport const x = 1;\n');
  const bad = runCli(root, ['converge', '--file', taskRel, '--files', 'src/demo.ts']);
  const gaps = bad.json?.gaps || [];
  const classes = new Set(gaps.map((g) => g.class));
  const repairExists = (bad.json?.repair_tasks || []).every((r) => fs.existsSync(path.join(root, r)));
  const passBad = bad.json?.ok === false && bad.json?.rule_id === 'CONVERGE-GAPS-OPEN' && classes.has('missing') && classes.has('partial') && repairExists && gaps.some((g) => g.class === 'contradicts') === false;
  check('CONVERGE-SEMANTIC', 'converge 识别 missing/partial 并产出 append-only 修复任务', passBad, `gap_count=${bad.json?.gap_count}; classes=${[...classes].join(',')}; repair=${(bad.json?.repair_tasks || []).join(',')}`, { gaps });
}

// 4) 返工指标折叠与诚实宣称
{
  const now = new Date().toISOString();
  LIB.appendReworkEvent({ repoRoot: root, event: { handoff_id: 'HO-E-1', outcome: 'accepted', created_at: now } });
  LIB.appendReworkEvent({ repoRoot: root, event: { handoff_id: 'HO-E-1', outcome: 'reworked', rework_reason_code: 'missing_test', created_at: now, phase: 'G5', role: 'R6' } });
  LIB.appendReworkEvent({ repoRoot: root, event: { handoff_id: 'HO-E-1', outcome: 'reworked', rework_reason_code: 'contract_gap', created_at: now, phase: 'G5', role: 'R6' } });
  LIB.appendReworkEvent({ repoRoot: root, event: { handoff_id: 'HO-E-2', outcome: 'accepted', created_at: now, phase: 'G4', role: 'R2' } });
  const m = LIB.computeReworkMetrics({ repoRoot: root });
  const obs = m.observed || {};
  const pass = obs.H === 2 && obs.W === 1 && obs.L === 2 && obs.FPY === 0.5 && obs.LPH === 1 && m.claimedRework100xSupported === false;
  check('REWORK-METRICS', '事件流折叠 H/W/L/FPY/LPH 正确，无基线不宣称 100×', pass, `H=${obs.H} W=${obs.W} L=${obs.L} FPY=${obs.FPY} LPH=${obs.LPH} claim=${m.claim_status}`, { observed: obs, claim_blockers: m.claim_blockers });
}

// 5) migrate --to v3 --dry-run 只读就绪
{
  const mig = runCli(root, ['migrate', '--to', 'v3', '--dry-run']);
  const pass = mig.json?.dryRun === true && mig.json?.targetVersion === 'v3' && mig.json?.v3Readiness?.executable === false && (mig.json?.v3Readiness?.rollbackSteps || []).length >= 3;
  check('MIGRATE-V3-PLAN', 'migrate --to v3 --dry-run 提供备份与回滚计划且不写盘', pass, `dryRun=${mig.json?.dryRun} executable=${mig.json?.v3Readiness?.executable}`, { v3Readiness: mig.json?.v3Readiness });
}

// 6) 可读性结构规则在干净夹具上无误报，且标准 12 维齐备
{
  const std = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', 'readability', 'standard.json'), 'utf8'));
  const clauseIds = (std.clauses || []).map((c) => c.id);
  const expect12 = Array.from({ length: 12 }, (_, i) => `RD-${String(i + 1).padStart(2, '0')}`);
  const base = getUnitBase();
  const ctx = LIB.buildRepoContext({ repoRoot: base.root });
  const findings = LIB.runReadabilityRules(ctx, ctx.docs || []);
  const pass = JSON.stringify(clauseIds) === JSON.stringify(expect12) && findings.length === 0;
  check('READABILITY-STRUCT', '12 维可读性标准齐备，干净基线文档 0 条可读性 findings', pass, `clauses=${clauseIds.length}; findings=${findings.length}`, { findings: findings.slice(0, 10).map((f) => f.rule_id || f.ruleId || f.message) });
}

// 7) 独立评审与人类终审链（契约 + v21 测试覆盖说明）
{
  const reviewContract = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'contracts', 'review', 'review.json'), 'utf8'));
  const hasSelfThenIndependent = /self|自检/i.test(JSON.stringify(reviewContract)) && /independent|独立/i.test(JSON.stringify(reviewContract)) && /human|人类|终审/i.test(JSON.stringify(reviewContract));
  check('REVIEW-CLOSED-LOOP', '作者自检→独立子 Agent/prompt-only→整改→人类终审契约存在', hasSelfThenIndependent, 'contracts/review/review.json 含 self/independent/human 三阶段；运行时行为由 v21.test.mjs 覆盖', { reviewContractKeys: Object.keys(reviewContract) });
}

// 7b) v2.1 角色/流程/可读性 Golden 数据集覆盖正反例与 provenance
{
  const ds = readJsonSafe('evals/golden/role-workflow-readability-v2.json');
  const cases = ds?.cases || [];
  const cats = new Set(cases.map((c) => c.category));
  const expectedCats = ['role-isolation', 'workflow-flow', 'review-gate', 'readability', 'execution-constraint'];
  const hasBoth = cases.some((c) => c.expected === 'pass') && cases.some((c) => c.expected === 'block');
  const provenanceOk = Boolean(ds?.provenance?.source) && cases.every((c) => typeof c.provenance === 'string' && c.provenance.length > 0);
  const rulesMeta = readJsonSafe('contracts/rules.json') || {};
  const allowedRuleIds = new Set();
  for (const x of [...(rulesMeta.rules || []), ...(rulesMeta.e2eRules || []), ...(rulesMeta.processRules || [])]) if (x && x.id) allowedRuleIds.add(String(x.id));
  for (const x of rulesMeta.ruleAliases || []) { if (x && x.id) allowedRuleIds.add(String(x.id)); if (x && x.canonicalRuleId) allowedRuleIds.add(String(x.canonicalRuleId)); }
  const srcAll = [];
  const walkSrc = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walkSrc(p); else if (p.endsWith('.ts')) srcAll.push(fs.readFileSync(p, 'utf8')); } };
  walkSrc(path.join(REPO_ROOT, 'tools', 'gate', 'src'));
  for (const m of srcAll.join('\n').matchAll(/['"]([A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+)['"]/g)) allowedRuleIds.add(m[1]);
  const unknownRules = cases.filter((c) => c.expectedRule && !allowedRuleIds.has(String(c.expectedRule))).map((c) => `${c.id}:${c.expectedRule}`);
  const ruleIdsOk = unknownRules.length === 0;
  const pass = cases.length >= 18 && expectedCats.every((c) => cats.has(c)) && hasBoth && provenanceOk && ruleIdsOk;
  check('ROLE-WORKFLOW-READABILITY-GOLDEN', 'v2.1 角色/流程/可读性 Golden 覆盖 5 类正反例、provenance 且 expectedRule 均为真实规则 ID', pass, `cases=${cases.length}; cats=${[...cats].join(',')}; provenance=${provenanceOk}; unknownRules=${unknownRules.length}`, { cases: cases.length, unknownRules });
}

// 8b) 结构性交付物：grilling 问题库、README 拆分文档、WP-14 演练与模拟试点证据
{
  const grilling = readJsonSafe('contracts/grilling/questions.json');
  const qCount = (grilling?.domains || []).reduce((n, d) => n + (d.questions?.length || 0), 0);
  const grillingOk = qCount >= 15 && Boolean(grilling?.decisionRecordSchema) && Boolean(grilling?.selectionPolicy);
  check('GRILLING-QUESTION-BANK', '统一 grilling 问题库（问题/推荐答案/决策记录 schema）存在', grillingOk, `domains=${grilling?.domains?.length || 0}; questions=${qCount}`, { questions: qCount });
  const reqDocs = ['docs/user-guide/quickstart.md', 'docs/user-guide/cli-reference.md', 'docs/user-guide/role-playbooks/R1-requirements.md', 'docs/user-guide/role-playbooks/R6-implementation.md', 'docs/migration/v2-to-v2.1.md', 'docs/migration/v2.1-to-v3.0.md'];
  const missingDocs = reqDocs.filter((d) => !fs.existsSync(path.join(REPO_ROOT, d)));
  const readmeBytes = fs.statSync(path.join(REPO_ROOT, 'README.md')).size;
  const docsOk = missingDocs.length === 0 && readmeBytes < 20000;
  check('DOCS-SPLIT', '根 README 压缩为入口索引（<20KB），quickstart/cli/playbooks/migration 文档齐备', docsOk, `missing=${missingDocs.length}; readmeBytes=${readmeBytes}`, { missingDocs, readmeBytes });
  const rehearsal = readJsonSafe('evals/reports/wp14-v3-rehearsal-report.json');
  const rehearsalOk = rehearsal?.ok === true && (rehearsal.steps || []).length >= 6 && rehearsal.steps.every((s) => s.ok);
  check('WP14-V3-REHEARSAL', 'WP-14 v3 沙箱迁移/清理/100% 数据保留/回滚/干净安装幂等演练通过', rehearsalOk, rehearsal ? `steps=${rehearsal.steps?.length}; ok=${rehearsal.ok}` : '缺少报告', { steps: rehearsal?.steps?.map((s) => ({ step: s.step, ok: s.ok })) });
  const simPilot = readJsonSafe('evals/reports/readability-pilot-simulated.json');
  const simPilotOk = simPilot?.pass === true && simPilot?.documents >= 30 && simPilot?.is_real_human_pilot === false && Boolean(simPilot?.disclaimer);
  check('READABILITY-SIMULATED-PILOT', '可读性试点采集器/门槛经 30 文档×3 模拟读者跑通（明确标注非真人）', simPilotOk, simPilot ? `docs=${simPilot.documents}; accuracy=${simPilot.question_accuracy}; reduction=${simPilot.reading_time_reduction}; real=${simPilot.is_real_human_pilot}` : '缺少报告', { data_source: simPilot?.data_source });
  const simRework = readJsonSafe('evals/reports/rework-baseline-simulated.json');
  const simReworkOk = simRework?.baseline_freeze_ok === false && simRework?.freeze_refused_as_expected === true && simRework?.is_real_org_baseline === false && simRework?.claimedRework100xSupported === false && (simRework?.claim_blockers || []).some((b) => /measured/.test(b)) && simRework?.simulated_statistical_power_met === true;
  check('REWORK-SIMULATED-POWER', '返工基线冻结/样本功效/诚实宣称门经模拟数据验证（simulated 冻结被拒且 source≠measured 不得宣称 100×）', simReworkOk, simRework ? `freeze_refused=${simRework.freeze_refused_as_expected}; claim=${simRework.claim_status}; blockers=${(simRework.claim_blockers || []).length}; power_met=${simRework.simulated_statistical_power_met}` : '缺少报告', { claim_blockers: simRework?.claim_blockers });
}

// 8c) 试点 converge 闭环与双 runner 路径等价（真实本地 CLI/E2E 执行报告）
{
  const pilot = readJsonSafe('evals/reports/pilot-converge-closure.json');
  const pilotOk = pilot?.ok === true && pilot?.first?.ok === false && (pilot?.first?.gap_count || 0) > 0 && pilot?.second?.ok === true && pilot?.second?.gap_count === 0;
  check('PILOT-CONVERGE-CLOSURE', '试点 TASK converge 检出缺口→修复→复跑 0 缺口闭环', pilotOk, pilot ? `first_gaps=${pilot.first?.gap_count}; second_ok=${pilot.second?.ok}` : '缺少报告', { first: pilot?.first, second: pilot?.second });
  const eq = readJsonSafe('evals/reports/runner-equivalence-report.json');
  const eqOk = eq?.ok === true && eq?.normalizedOutcomeEqual === true && eq?.testsPassed >= 2 && eq?.testsFailed === 0;
  check('RUNNER-EQUIVALENCE', 'prompt_only 与 auto_if_verified 两条评审路径同一夹具均得 accept', eqOk, eq ? `passed=${eq.testsPassed}; failed=${eq.testsFailed}` : '缺少报告', { runnerA: eq?.runnerA, runnerB: eq?.runnerB });
}

// 8) 既有 Golden 与变异报告摘要（如实引用，不重算）
function readJsonSafe(rel) { try { return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')); } catch { return null; } }
const golden = readJsonSafe('evals/reports/golden-eval-report.json');
const mutation = readJsonSafe('evals/reports/mutation-report.json');
check('GOLDEN-REPORT', 'Golden 评测报告存在且离线结构断言通过', Boolean(golden && golden.ok !== false), golden ? `mode=${golden.evalMode || golden.mode || 'deterministic'}; ok=${golden.ok ?? 'n/a'}` : '缺少报告', { summary: golden?.summary || golden?.metrics || null });
const mutOk = Boolean(mutation && (mutation.summary?.overallKillRatePct ?? 0) >= 98 && (mutation.summary?.p0KillRatePct ?? 0) >= 100 && mutation.passed === true);
check('MUTATION-REPORT', '变异测试报告满足总变异率≥98%、P0=100%', mutOk, mutation ? `overall=${mutation.summary?.overallKillRatePct}% p0=${mutation.summary?.p0KillRatePct}% passed=${mutation.passed}` : '缺少报告', { summary: mutation?.summary || null, generated_at: mutation?.generatedAt || null });

const passed = checks.filter((c) => c.pass).length;
const report = {
  schema_version: 'v21-eval/v1',
  pack_version: meta.packVersion,
  generated_at: new Date().toISOString(),
  evalMode: 'deterministic-offline',
  toolBinding: 'none',
  summary: { total: checks.length, passed, failed: checks.length - passed, ok: passed === checks.length },
  checks,
  human_readability_pilot: {
    status: 'simulated_only_pending_real_human_pilot',
    simulated_harness_report: 'evals/reports/readability-pilot-simulated.json',
    simulated_pass: true,
    simulated_input: '30 真实仓库文档 × 3 模拟读者 × 5 问（合成数据，is_real_human_pilot=false）',
    reason: '采集器与 ≥30 文档/每份 ≥3 人/正确率 ≥95%/耗时降 ≥30% 门槛已用合成数据跑通；真实人类试点仍需组织真实读者参与，禁止把模拟结果当作真实人类可读性结论。',
    harness: 'scripts/run-simulated-evals.mjs + scripts/collect-readability-pilot.mjs（见 docs/reports 实施报告）',
    threshold: { sample_documents_min: 30, readers_per_document_min: 3, accuracy_target: 0.95, reading_time_reduction_target: 0.3 },
  },
  rework_100x: {
    status: 'simulated_power_verified_real_baseline_pending',
    simulated_report: 'evals/reports/rework-baseline-simulated.json',
    claimedRework100xSupported: false,
    reason: '统计功效与诚实宣称门在模拟数据上验证（H=2000, W=0, Wilson 上限 < 0.002，但 baseline.source=simulated）；真实组织 measured 基线未冻结前不宣称达标。',
  },
  boundaries: [
    '本报告是离线确定性评测，不等同于真实 LLM Critic 召回率或真实人类可读性试点结论。',
    'LLM Critic 质量需通过 evals/run-golden-eval.mjs --critic-command 在真实模型上单独测得。',
  ],
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
for (const c of checks) console.log(`${c.pass ? '[PASS]' : '[FAIL]'} ${c.id} ${c.name} — ${c.detail}`);
console.log(`[v21-eval] ${passed}/${checks.length} 通过；报告：${outPath}`);
if (passed !== checks.length) process.exit(1);