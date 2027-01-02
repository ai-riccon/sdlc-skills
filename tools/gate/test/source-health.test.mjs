import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { KIT_ROOT, REPO_ROOT, contracts, listFilesRecursive } from './helpers/sandbox.mjs';
import { SKILL_STANDARDS } from '../../codegen/lib/skills-md.mjs';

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
  assert.ok(
    review.instructions.some((s) => s.includes('docs/standards') && s.includes('规范') && s.includes('未实际核对规范不得给出 pass')),
    'review.json instructions 必须要求 Critic 实际读取并核对适用规范',
  );
  assert.ok(review.reviewBudget && typeof review.reviewBudget === 'object', 'review.json 必须声明 reviewBudget');
  assert.equal(review.reviewBudget.initialRounds, 1);
  assert.equal(review.reviewBudget.blockingRechecks, 1);
  assert.equal(review.reviewBudget.cascadeRechecks, 1);
  assert.equal(review.reviewBudget.maxCriticCallsPerCycle, 3);
  for (const key of ['countedSubmissions', 'firstRound', 'recheck', 'cascadeRecheck', 'cycleReset', 'exhaustedAction']) {
    assert.ok(typeof review.reviewBudget[key] === 'string' && review.reviewBudget[key].length > 0, `reviewBudget.${key} 缺失`);
  }
  assert.ok(review.instructions.some((s) => s.includes('一次列全全部 blocker/major findings')), 'review.json 必须要求首轮一次列全阻断 findings');
  assert.ok(review.instructions.some((s) => s.includes('review pack --recheck')), 'review.json 必须说明复检使用 review pack --recheck');
  assert.ok(review.instructions.some((s) => s.includes('不得复用上一轮 Critic 子会话上下文')), 'review.json 必须要求每轮新建独立 Critic 子会话');
});

test('kit 卫生：仅交付 v4 最小资产，旧流程文件与旧脚本不存在', () => {
  const files = listFilesRecursive(KIT_ROOT);
  const scripts = fs.readdirSync(path.join(KIT_DOCS, '00-governance', 'scripts')).filter((f) => f.endsWith('.cjs') || f.endsWith('.ps1'));
  assert.deepEqual(scripts.sort(), ['sdlc-gate.cjs']);
  assert.ok(!files.some((f) => f.endsWith('.ps1')), 'kit 不应包含旧版 .ps1 包装脚本');
  assert.ok(!files.some((f) => /governance-seeds|ownership-matrix\.md|ssot-rules\.md|design-decisions\.md|error-codes\.yaml|review-prompt\.md|sdlc-context\.cjs/.test(f)), 'kit 残留旧流程文件');

  const templates = fs.readdirSync(path.join(KIT_DOCS, '00-governance', 'templates')).filter((f) => f.endsWith('.md'));
  const expectedTemplates = Object.values(contracts().types).map((s) => s.template).concat('README.md');
  assert.deepEqual(templates.sort(), expectedTemplates.sort(), 'kit 模板应为 22 份模板（原 21 类不删减 + TASKLIST）+ README.md');
  assert.ok(templates.includes('task-list-template.md'), 'kit 模板必须包含 TASKLIST 的 task-list-template.md');
  const typeKeys = Object.keys(contracts().types);
  assert.equal(typeKeys.length, 22, '文档类型必须为 22（原 21 类交付物 + TASKLIST 活清单）');
  for (const k of ['PRD', 'MOD', 'FEAT', 'TASK', 'TASKLIST']) {
    assert.ok(typeKeys.includes(k), `缺少文档类型 ${k}`);
  }
});

test('17 个 SKILL.md：强制澄清/TDD、上游上下文门禁与解锁提示、体积约束', () => {
  const manifest = fs.readFileSync(path.join(REPO_ROOT, 'manifest.yaml'), 'utf8');
  const skills = [...manifest.matchAll(/^\s*-\s+(sdlc-[a-z0-9-]+)\s*$/gm)].map((m) => m[1]);
  assert.equal(skills.length, 17);
  const NON_REVIEWABLE_SKILLS = new Set(['sdlc-grilling', 'sdlc-install', 'sdlc-test-driven-development', 'sdlc-triage']);
  const texts = new Map();
  for (const skill of skills) {
    const abs = path.join(REPO_ROOT, skill, 'SKILL.md');
    assert.ok(fs.existsSync(abs), `缺少 ${skill}/SKILL.md`);
    const raw = fs.readFileSync(abs, 'utf8');
    const bytes = Buffer.byteLength(raw, 'utf8');
    assert.ok(bytes < 8192, `${skill}/SKILL.md 体积 ${bytes} 必须 < 8192`);
    texts.set(skill, raw);
    assert.ok(raw.includes('**上游/上下文门禁**'), `${skill} 缺少上游/上下文门禁`);
    assert.ok(raw.includes('STAGE-OPEN-QUESTIONS'), `${skill} 上游门禁未引用 STAGE-OPEN-QUESTIONS`);
    assert.ok(raw.includes('不写/不改任何交付物'), `${skill} 上游门禁缺少停止且不写不改约束`);
    assert.ok(raw.includes('列出缺失项与需补充信息'), `${skill} 上游门禁缺少缺失/补充提示`);
    assert.ok(raw.includes('解锁'), `${skill} 上游门禁缺少解锁下游提示`);
    assert.ok(raw.includes('**必读规范（先实际读取'), `${skill} 缺少必读规范强制加载段落`);
    assert.ok(raw.includes('docs/standards/<名>-standard.md'), `${skill} 必读规范未指向 docs/standards 规范文件`);
    if (!NON_REVIEWABLE_SKILLS.has(skill)) {
      assert.ok(raw.includes('预算（每周期）') && raw.includes('review pack --recheck'), `${skill} 缺少 Critic 审查周期预算与复检命令口径`);
      assert.ok(raw.includes('≤1 次复检') && raw.includes('总≤3'), `${skill} 缺少 Critic 复检次数上限口径`);
      assert.ok(raw.includes('critic-report-bundle/v1') && raw.includes('--files'), `${skill} 缺少批量 Critic 审查口径`);
      assert.ok(raw.includes('--author-session') && raw.includes('.sdlc/review-packs/'), `${skill} 缺少作者会话与审查临时目录口径`);
    } else {
      assert.ok(raw.includes('本 skill 无受管交付物'), `${skill} 应声明无受管交付物且不执行 review pack/submit`);
      assert.ok(!raw.includes('review pack --file <交付物>'), `${skill} 无受管交付物不得注入 review pack --file 命令`);
      assert.ok(!raw.includes('预算（每周期）'), `${skill} 无受管交付物不得注入 Critic 周期预算条款`);
    }
    const stds = SKILL_STANDARDS[skill];
    assert.ok(Array.isArray(stds) && stds.length > 0, `${skill} 未声明必读规范映射`);
    for (const stdName of stds) {
      assert.ok(fs.existsSync(path.join(KIT_DOCS, 'standards', `${stdName}-standard.md`)), `${skill} 必读规范不存在：docs/standards/${stdName}-standard.md`);
    }
  }
  for (const needle of ['java-backend-coding', 'frontend-coding', 'secure-development', 'testing']) {
    assert.ok(texts.get('sdlc-implement').includes(needle), `sdlc-implement 必读规范缺少 ${needle}`);
    assert.ok(texts.get('sdlc-test-driven-development').includes(needle), `sdlc-test-driven-development 必读规范缺少 ${needle}`);
  }
  for (const needle of ['requirements-design', 'technical-design', 'document-knowledge-management']) {
    assert.ok(texts.get('sdlc-to-tasks').includes(needle), `sdlc-to-tasks 必读规范缺少 ${needle}`);
  }
  assert.ok(texts.get('sdlc-change-request').includes('requirements-design') && texts.get('sdlc-change-request').includes('document-knowledge-management'), 'sdlc-change-request 必读规范缺少需求/文档管理规范');
  assert.ok(texts.get('sdlc-implement').includes('适用编码/安全规范强制条款'), 'sdlc-implement DELIVERY 自检未要求核对编码/安全规范强制条款');
  for (const skill of skills) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('docs/standards/AGENTS.md'), `${skill} 必读规范未引用 docs/standards/AGENTS.md 按任务类型映射`);
    assert.ok(raw.includes('只读适用规范与章节'), `${skill} 必读规范未声明按映射只读适用章节`);
    assert.ok(raw.includes('缺失或未读适用章节即停'), `${skill} 必读规范未声明缺失/未读适用章节即停`);
    for (const stdName of SKILL_STANDARDS[skill]) {
      assert.ok(raw.includes(stdName), `${skill} 必读规范候选缺少 ${stdName}`);
    }
  }
  const implRaw = texts.get('sdlc-implement');
  for (const needle of [
    'docs/00-governance/plans/README.md', '.sdlc/plans/<TASK>.json', 'task-plan-template.json',
    '.sdlc/active-task.json', '人类确认', 'OpenCode guard', '代码 diff 证据哈希', '计划外文件',
  ]) {
    assert.ok(implRaw.includes(needle), `sdlc-implement 缺少 plan-first/guard/证据绑定口径：${needle}`);
  }
  for (const skill of ['sdlc-implement', 'sdlc-test-driven-development', 'sdlc-test-execution', 'sdlc-to-testing']) {
    const raw = texts.get(skill);
    for (const needle of ['.sdlc/evidence', '.sdlc/evidence/<TASK>-junit.xml', 'verification[].evidence']) {
      assert.ok(raw.includes(needle), `${skill} 缺少按任务独立 JUnit 证据口径：${needle}`);
    }
    assert.ok(raw.includes('确保 `.sdlc/evidence` 目录存在'), `${skill} 缺少确保 .sdlc/evidence 目录存在口径`);
  }
  for (const skill of ['sdlc-to-tasks', 'sdlc-implement']) {
    const raw = texts.get(skill);
    for (const needle of [
      '.sdlc/active-task.json', '单工作区单例', 'git worktree', '独立 active-task/plan/JUnit',
      '禁止同工作区并发修改共享 task-list', '不要求同目录并发',
    ]) {
      assert.ok(raw.includes(needle), `${skill} 缺少并行/单工作区约束：${needle}`);
    }
  }
  for (const needle of ['小修复快车道', '失败复现测试', 'diff 评审', '精简链路', 'BASELINE-IMMUTABLE']) {
    assert.ok(texts.get('sdlc-change-request').includes(needle), `sdlc-change-request 缺少小修复快车道口径：${needle}`);
  }
  const opsRaw = texts.get('sdlc-to-operations');
  for (const needle of ['docs/00-governance/seed/scan-triage-template.md', '承接类型/编号', 'CR/FEAT/BUG/规范条款/TC/评测用例', '验证状态']) {
    assert.ok(opsRaw.includes(needle), `sdlc-to-operations 缺少 triage/INCIDENT 承接口径：${needle}`);
  }
  for (const needle of ['可执行回滚命令', '最近演练日期/环境与证据路径']) {
    assert.ok(texts.get('sdlc-to-release').includes(needle), `sdlc-to-release 缺少回滚演练口径：${needle}`);
  }
  const govRaw = texts.get('sdlc-governance');
  assert.ok(govRaw.includes('node docs/00-governance/scripts/sdlc-gate.cjs report [--json]') && govRaw.includes('只读'), 'sdlc-governance 缺少只读 report 命令说明');
  assert.ok(texts.get('sdlc-to-requirements').includes('docs/00-governance/seed/intent-template.md'), 'sdlc-to-requirements 缺少意向模板参考');
  const tasksTplRef = texts.get('sdlc-to-tasks');
  assert.ok(tasksTplRef.includes('docs/00-governance/plans/task-plan-template.json'), 'sdlc-to-tasks 缺少计划文件模板路径');
  assert.ok(tasksTplRef.includes('互不重叠'), 'sdlc-to-tasks 缺少并行任务写域不重叠口径');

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

  for (const skill of [
    'sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux',
    'sdlc-to-tasks', 'sdlc-to-testing', 'sdlc-test-execution', 'sdlc-implement', 'sdlc-to-release',
    'sdlc-to-operations', 'sdlc-change-request', 'sdlc-governance',
  ]) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('**上游缺口处理**'), `${skill} 缺少上游缺口处理约束`);
    assert.ok(raw.includes('sdlc-change-request'), `${skill} 上游缺口处理未指向 sdlc-change-request`);
  }
  for (const skill of ['sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux', 'sdlc-to-tasks', 'sdlc-to-testing']) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('对应上游 skill'), `${skill} 上游缺口处理未要求加载对应上游 skill`);
    assert.ok(raw.includes('独立 Critic'), `${skill} 上游缺口处理未要求上游独立 Critic 通过后再同步`);
  }
  assert.ok(texts.get('sdlc-to-uiux').includes('不得在本 skill 内直接改 API'), 'sdlc-to-uiux 未禁止直接修改 API');
  assert.ok(texts.get('sdlc-change-request').includes('不得只写 CR 或由下游代写上游'), 'sdlc-change-request 未禁止只写 CR 或由下游代写上游');
  for (const skill of skills.filter((s) => !NON_REVIEWABLE_SKILLS.has(s))) {
    assert.ok(texts.get(skill).includes('`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录'), `${skill} 缺少 stage-check 各阶段交付物 Critic 记录核对口径`);
    assert.ok(texts.get(skill).includes('TASKLIST 活文档除外'), `${skill} 缺少 TASKLIST 活文档豁免口径`);
    assert.ok(texts.get(skill).includes('不得复用上一轮会话上下文'), `${skill} 缺少每轮新建 Critic 子会话口径`);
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

  const triage = texts.get('sdlc-triage');
  for (const needle of [
    '先按项目事实核实', 'sdlc-grilling', '确认包', '未获用户明确确认前禁止创建任何子会话或派发任务',
    '调度者', '独立会话', '等待宿主完成通知而非空转轮询', '只读验收', 'notChecked', 'blocked',
    '.sdlc/triage/', '每步最多 1 次纠正性重派', '宿主不具备时降级手动模式', '不得假装已派发',
    'task-order', '独立 git worktree', '不直接改代码或受管文档', '不得写成通过',
    '链路须含 `sdlc-to-testing`', '不新增或修改 TC 设计', 'CR 闭环前不得单独提交基线',
    '不得向 `docs/` 或 `.sdlc/` 写临时文件',
  ]) {
    assert.ok(triage.includes(needle), `sdlc-triage 缺少研判/调度口径：${needle}`);
  }
  for (const otherSkill of skills.filter((s) => s !== 'sdlc-triage')) {
    assert.ok(triage.includes(otherSkill), `sdlc-triage 路由未覆盖技能：${otherSkill}`);
  }
  for (const skill of ['sdlc-change-request', 'sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux']) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('archive --file'), `${skill} 缺少受控归档命令 archive --file`);
    assert.ok(raw.includes('docs/.archive/'), `${skill} 缺少归档路径口径`);
  }
  assert.ok(texts.get('sdlc-change-request').includes('CR 闭环前不得单独提交基线'), 'sdlc-change-request 缺少 CR 生命周期口径');

  const agents = fs.readFileSync(path.join(KIT_ROOT, 'AGENTS.md'), 'utf8');
  for (const needle of [
    'STAGE-OPEN-QUESTIONS', '强制澄清前置', 'sdlc-grilling', '强制 TDD', 'sdlc-test-driven-development',
    '上游/上下文门禁', '解锁', '22 类文档模板', 'TASKLIST', 'docs/tasks/task-list.md', 'TASKLIST-CONSISTENCY',
    '定稿基线禁止原地改写', 'LINEAGE-ARCHIVE-TRACE', 'docs/.archive/YYYYMMDD/原相对路径', 'change-map',
    '基线快照', 'reviewBudget', 'review pack --file <文档> --recheck --json', '单周期 Critic 调用总数≤3 次',
    '不得写通过',
  ]) {
    assert.ok(agents.includes(needle), `kit AGENTS.md 缺少原则：${needle}`);
  }
  const architecture = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'architecture.md'), 'utf8');
  assert.ok(!architecture.includes('轮次限制或人工派发'), 'architecture.md 不得再声称无轮次限制');
  for (const needle of ['reviewBudget', '单周期≤3 次', 'review pack --file <文档>', '--recheck']) {
    assert.ok(architecture.includes(needle), `architecture.md 缺少 Critic 预算口径：${needle}`);
  }

  // 新规则登记与模板/技能约束
  const rules = readJson('contracts/rules.json').rules;
  for (const rid of ['LINEAGE-ARCHIVE-TRACE', 'TASKLIST-CONSISTENCY']) {
    const rule = rules.find((r) => r.id === rid);
    assert.ok(rule, `rules.json 必须登记 ${rid}`);
    assert.equal(rule.severity, 'error', `${rid} 必须为 error`);
    assert.equal(rule.exitCode, 1, `${rid} exitCode 必须为 1`);
  }
  assert.equal(rules.length, 53, 'rules.json 应登记 53 条规则');
  {
    const ctxRule = rules.find((r) => r.id === 'TASK-CONTEXT-INCOMPLETE');
    assert.ok(ctxRule, 'rules.json 必须登记 TASK-CONTEXT-INCOMPLETE');
    assert.equal(ctxRule.severity, 'error', 'TASK-CONTEXT-INCOMPLETE 必须为 error');
    assert.equal(ctxRule.tier, 'P0', 'TASK-CONTEXT-INCOMPLETE 必须为 P0');
    assert.equal(ctxRule.exitCode, 1, 'TASK-CONTEXT-INCOMPLETE exitCode 必须为 1');
  }
  for (const rid of ['CR-IMPACT-SYNC', 'TRACE-DIRECTION', 'BASELINE-IMMUTABLE']) {
    const rule = rules.find((r) => r.id === rid);
    assert.ok(rule, `rules.json 必须登记 ${rid}`);
    assert.equal(rule.severity, 'error', `${rid} 必须为 error`);
    assert.equal(rule.tier, 'P0', `${rid} 必须为 P0`);
    assert.equal(rule.exitCode, 1, `${rid} exitCode 必须为 1`);
  }

  for (const skill of [
    'sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux',
  ]) {
    const raw = texts.get(skill);
    for (const needle of ['不得原地改写', '归档', '变更标注', 'LINEAGE-ARCHIVE-TRACE']) {
      assert.ok(raw.includes(needle), `${skill} 缺少定稿变更/归档约束关键词：${needle}`);
    }
  }

  const req = texts.get('sdlc-to-requirements');
  for (const needle of ['PRD/MOD/FEAT', '基线快照', '无需回写', '变更来源', '所属总纲', '限界上下文', '业务域', '微服务', '≤15–20 条 AC']) {
    assert.ok(req.includes(needle), `sdlc-to-requirements 缺少拆分或基线口径：${needle}`);
  }
  const tech = texts.get('sdlc-to-tech-design');
  for (const needle of ['微服务', '部署单元', '数据主权', 'TD/API/DB/ADR', '限界上下文']) {
    assert.ok(tech.includes(needle), `sdlc-to-tech-design 缺少拆分/微服务口径：${needle}`);
  }
  const tasks = texts.get('sdlc-to-tasks');
  for (const needle of ['task-list.md', 'TASKLIST-CONSISTENCY', '垂直切片', '微服务', '部署单元', 'blocked_by']) {
    assert.ok(tasks.includes(needle), `sdlc-to-tasks 缺少 TASKLIST 或拆分口径：${needle}`);
  }
  const implText = texts.get('sdlc-implement');
  for (const needle of ['task-list.md', '开发完成', '开发中', 'TASKLIST-CONSISTENCY', 'stage-check --phase G5 --task']) {
    assert.ok(implText.includes(needle), `sdlc-implement 缺少任务清单更新口径：${needle}`);
  }
  const testExec = texts.get('sdlc-test-execution');
  for (const needle of ['task-list.md', '测试通过', '测试失败', 'TASKLIST-CONSISTENCY']) {
    assert.ok(testExec.includes(needle), `sdlc-test-execution 缺少任务清单更新口径：${needle}`);
  }
  const gov = texts.get('sdlc-governance');
  for (const needle of ['task-list.md', 'TASKLIST-CONSISTENCY', 'LINEAGE-ARCHIVE-TRACE', '任务清单一致性核对']) {
    assert.ok(gov.includes(needle), `sdlc-governance 缺少任务清单审计口径：${needle}`);
  }
  const cr = texts.get('sdlc-change-request');
  for (const needle of ['docs/.archive/', 'change-map', '变更标注', '新增', '替代', '变更来源', '原文档版本', 'PRD/MOD/FEAT', '基线快照', '自上而下', 'change-impact', 'CR-IMPACT-SYNC', 'TRACE-DIRECTION']) {
    assert.ok(cr.includes(needle), `sdlc-change-request 缺少定稿变更口径：${needle}`);
  }
  const tasksSkill = texts.get('sdlc-to-tasks');
  for (const needle of ['TRACE-DIRECTION', '禁止引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER', '测试口径取自 FEAT 的 FR/AC']) {
    assert.ok(tasksSkill.includes(needle), `sdlc-to-tasks 缺少引用方向口径：${needle}`);
  }
  for (const needle of ['G3 双技能边界', '禁止加载 sdlc-to-testing', '不得删上游引用', '必须保留 UIUX 引用']) {
    assert.ok(tasksSkill.includes(needle), `sdlc-to-tasks 缺少技能边界/禁止删引用口径：${needle}`);
  }
  const testingSkill = texts.get('sdlc-to-testing');
  for (const needle of ['G3 双技能边界', '禁止加载 sdlc-to-tasks', '待补项']) {
    assert.ok(testingSkill.includes(needle), `sdlc-to-testing 缺少 G3 技能边界口径：${needle}`);
  }
  const quickstart = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'user-guide', 'quickstart.md'), 'utf8');
  for (const needle of ['G3 由两个独立主技能会话完成', '不得加载另一技能或代写其交付物', '前端 TASK 必须保留 UIUX 上游引用']) {
    assert.ok(quickstart.includes(needle), `quickstart 缺少 G3 双技能/UIUX 引用口径：${needle}`);
  }
  for (const needle of ['TASK 拆分粒度', '同一功能/同一 FEAT 的前端、后端、数据库迁移与测试必须在同一 TASK', '禁止按技术层或前端/后端拆 TASK', 'AC 不重叠']) {
    assert.ok(tasksSkill.includes(needle), `sdlc-to-tasks 缺少 TASK 拆分粒度口径：${needle}`);
  }
  const taskTpl = fs.readFileSync(path.join(KIT_DOCS, '00-governance', 'templates', 'task-pack-template.md'), 'utf8');
  for (const needle of ['同一功能/同一 FEAT 的后端、前端、数据库迁移与测试放在同一 TASK', '不得按技术层或前端/后端拆成多个 TASK', '跨独立部署单元/微服务才按服务拆']) {
    assert.ok(taskTpl.includes(needle), `task 模板缺少 TASK 拆分粒度口径：${needle}`);
  }
  const taskStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'technical-design-standard.md'), 'utf8');
  assert.ok(taskStd.includes('TASK 拆分与部署单元/service 边界一致') && taskStd.includes('同一 TASK'), '技术方案设计规范缺少 TASK 拆分粒度口径');
  for (const needle of ['TASK 按功能端到端垂直切片拆分', '不得按技术层或前端/后端拆成多个 TASK']) {
    assert.ok(quickstart.includes(needle), `quickstart 缺少 TASK 拆分粒度口径：${needle}`);
  }
  for (const needle of ['写域自洽', '共享集成点', '路由、布局、导航、状态/请求模块、构建与证据输出配置', '承接 TASK 编号/衔接点', '承接 TASK §4 步骤/§7 风险落项', 'JUnit/证据路径须与构建配置一致']) {
    assert.ok(tasksSkill.includes(needle), `sdlc-to-tasks 缺少写域/交接/证据输出口径：${needle}`);
  }
  const implSkill = texts.get('sdlc-implement');
  for (const needle of ['证据生成', 'Surefire/JUnit 报告聚合', 'DELIVERY §3 明确登记偏差', '不得虚构/改写', '未执行不得写通过']) {
    assert.ok(implSkill.includes(needle), `sdlc-implement 缺少真实证据生成口径：${needle}`);
  }
  const tddSkill = texts.get('sdlc-test-driven-development');
  for (const needle of ['Surefire/JUnit 报告聚合', '不得虚构用例/结果', '未执行不得写通过']) {
    assert.ok(tddSkill.includes(needle), `sdlc-test-driven-development 缺少证据兜底口径：${needle}`);
  }
  for (const needle of ['共享集成点', '承接 TASK §4 步骤/§7 风险', '构建与证据输出配置']) {
    assert.ok(taskTpl.includes(needle), `TASK 模板缺少写域/承接/证据口径：${needle}`);
  }
  for (const needle of ['共享集成点', 'JUnit/证据路径与构建配置一致', 'Surefire/JUnit 报告聚合']) {
    assert.ok(quickstart.includes(needle), `quickstart 缺少写域/证据补强口径：${needle}`);
  }
  const deliveryTpl = fs.readFileSync(path.join(KIT_DOCS, '00-governance', 'templates', 'delivery-note-template.md'), 'utf8');
  assert.ok(deliveryTpl.includes('基于真实 Surefire/JUnit 报告聚合任务独立证据的偏差与聚合口径'), 'DELIVERY 模板 §3 缺少证据聚合偏差口径');
  const testExecSkill = texts.get('sdlc-test-execution');
  assert.ok(testExecSkill.includes('不得修改/刷新 TASK'), 'sdlc-test-execution 缺少不得刷新 TASK 约束');
  assert.ok(testExecSkill.includes('TRACE-DIRECTION'), 'sdlc-test-execution 缺少 TRACE-DIRECTION 缺陷报告约束');
  for (const skill of ['sdlc-implement', 'sdlc-governance']) {
    const raw = texts.get(skill);
    assert.ok(raw.includes('CR-IMPACT-SYNC'), `${skill} 缺少 CR-IMPACT-SYNC 口径`);
    assert.ok(raw.includes('TRACE-DIRECTION'), `${skill} 缺少 TRACE-DIRECTION 口径`);
  }

  const docStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'document-knowledge-management-standard.md'), 'utf8');
  for (const needle of ['TASKLIST', 'docs/.archive/YYYYMMDD/原相对路径', 'change-map', '基线快照', '无需回写']) {
    assert.ok(docStd.includes(needle), `文档管理规范缺少口径：${needle}`);
  }
  const reqStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'requirements-design-standard.md'), 'utf8');
  for (const needle of ['拆分粒度', '微服务', '限界上下文', '基线快照', '无需回写', 'Controller/Service/DAO']) {
    assert.ok(reqStd.includes(needle), `需求设计规范缺少拆分口径：${needle}`);
  }
  const techStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'technical-design-standard.md'), 'utf8');
  for (const needle of ['部署单元', '数据主权', 'TD、API、DB、ADR', '分布式事务']) {
    assert.ok(techStd.includes(needle), `技术设计规范缺少多服务口径：${needle}`);
  }
  const tpl = fs.readFileSync(path.join(KIT_DOCS, '00-governance', 'templates', 'task-list-template.md'), 'utf8');
  for (const needle of [
    '1. 使用说明', '2. 任务执行顺序与并行调度', '3. 进度总览', '4. 需求开发与测试清单',
    '5. 任务执行索引（自下而上）', '6. 遗漏与差异', 'task-order', '执行顺序', '可并行任务', '调度说明',
    'change-map', 'version: v1.0',
  ]) {
    assert.ok(tpl.includes(needle), `TASKLIST 模板缺少内容：${needle}`);
  }
  for (const needle of ['task-order', '同目录', 'generatedBytes']) {
    assert.ok(tasksSkill.includes(needle), `sdlc-to-tasks 缺少任务切片聚焦/调度口径：${needle}`);
  }
  const prdTpl = fs.readFileSync(path.join(KIT_DOCS, '00-governance', 'templates', 'requirement-outline-template.md'), 'utf8');
  for (const needle of ['version: v1.0', 'table:change-map', '原归属版本']) {
    assert.ok(prdTpl.includes(needle), `PRD 模板缺少版本/变更标注内容：${needle}`);
  }
  const crTpl = fs.readFileSync(path.join(KIT_DOCS, '00-governance', 'templates', 'change-request-template.md'), 'utf8');
  for (const needle of ['table:change-impact', '受影响文档', '关系', '处置', '依据与验证证据']) {
    assert.ok(crTpl.includes(needle), `CR 模板缺少 change-impact 表内容：${needle}`);
  }
  for (const needle of ['CR-IMPACT-SYNC', 'TRACE-DIRECTION', 'change-impact']) {
    assert.ok(docStd.includes(needle), `文档管理规范缺少自上而下口径：${needle}`);
  }
  for (const needle of ['CR-IMPACT-SYNC', 'TRACE-DIRECTION', 'change-impact']) {
    assert.ok(agents.includes(needle), `kit AGENTS.md 缺少自上而下口径：${needle}`);
  }
});

test('受管文档子文件夹策略：pathMatchers 匹配现路径与多层嵌套，单例/平铺类型保持契约', () => {
  const types = contracts().types;
  const matches = (type, rel) => (types[type].pathMatchers || []).some((pat) => new RegExp(pat, 'i').test(rel));
  const expectMatch = (type, paths) => {
    for (const rel of paths) {
      assert.ok(matches(type, rel), `${type} pathMatchers 应匹配 ${rel}：${JSON.stringify(types[type].pathMatchers)}`);
    }
  };
  const expectNoMatch = (type, paths) => {
    for (const rel of paths) {
      assert.ok(!matches(type, rel), `${type} pathMatchers 不应匹配 ${rel}：${JSON.stringify(types[type].pathMatchers)}`);
    }
  };

  expectMatch('PRD', [
    'docs/requirements/prd-100-auth.md',
    'docs/requirements/auth/prd-100-auth.md',
    'docs/requirements/group/sub-product/prd-100-auth.md',
  ]);
  expectMatch('MOD', [
    'docs/requirements/auth/auth-mod.md',
    'docs/requirements/group/module/auth-mod.md',
    'docs/requirements/a/b/c/auth-mod.md',
  ]);
  expectNoMatch('MOD', ['docs/requirements/auth-mod.md']);
  expectMatch('FEAT', [
    'docs/requirements/auth/auth-feat-01-login.md',
    'docs/requirements/group/module/auth-feat-01-login.md',
    'docs/requirements/a/b/c/auth-feat-01-login.md',
  ]);
  expectNoMatch('FEAT', ['docs/requirements/auth-feat-01-login.md']);

  const designSamples = {
    TD: 'auth-td-001-design.md',
    ADR: 'auth-adr-0001-monolith.md',
    API: 'auth-api-001-card.md',
    DB: 'auth-db-001-card.md',
    UIUX: 'auth-uiux-001-login.md',
  };
  for (const [type, baseName] of Object.entries(designSamples)) {
    expectMatch(type, [
      `docs/design/auth/${baseName}`,
      `docs/design/group/service/${baseName}`,
      `docs/design/a/b/c/${baseName}`,
    ]);
    expectNoMatch(type, [`docs/design/${baseName}`]);
  }

  expectMatch('TP', [
    'docs/testing/auth/auth-tp-001-plan.md',
    'docs/testing/group/service/auth-tp-001-plan.md',
    'docs/testing/a/b/c/auth-tp-001-plan.md',
  ]);
  expectMatch('TR', [
    'docs/testing/auth/auth-tr-v1.0.0.md',
    'docs/testing/group/service/auth-tr-v1.0.0.md',
    'docs/testing/a/b/c/auth-tr-v1.0.0.md',
  ]);
  expectMatch('TC', [
    'docs/testing/auth/auth-test-cases.md',
    'docs/testing/group/service/auth-test-cases.md',
    'docs/testing/a/b/c/auth-test-cases.md',
    'docs/testing/group/service/auth-tc-01-login.md',
  ]);
  expectMatch('BUG', [
    'docs/testing/auth/auth-bugs.md',
    'docs/testing/auth/2026-12-bugs.md',
    'docs/testing/group/service/auth-2026-q4-bugs.md',
    'docs/testing/a/b/c/auth-bug-001.md',
  ]);
  for (const type of ['TP', 'TR']) {
    const sample = type === 'TP' ? 'auth-tp-001-plan.md' : 'auth-tr-v1.0.0.md';
    expectNoMatch(type, [`docs/testing/${sample}`]);
  }
  for (const name of ['task-list.md', 'task-list-auth.md', 'task-list-release-r1.md', '2026-12-bugs.md']) {
    const type = name.includes('bugs') ? 'BUG' : 'TASKLIST';
    assert.ok(new RegExp(types[type].filePattern, 'i').test(name), `${type} filePattern 应匹配 ${name}`);
  }

  expectMatch('TASK', [
    'docs/tasks/auth-task-02-01-freeze.md',
    'docs/tasks/auth/auth-task-02-01-freeze.md',
    'docs/tasks/domain/service/auth-task-02-01-freeze.md',
  ]);
  expectMatch('DELIVERY', [
    'docs/tasks/auth-delivery.md',
    'docs/tasks/auth/auth-delivery.md',
    'docs/tasks/domain/service/auth-delivery.md',
  ]);
  expectMatch('TASKLIST', [
    'docs/tasks/task-list.md',
    'docs/tasks/auth/task-list.md',
    'docs/tasks/domain/service/task-list.md',
    'docs/tasks/auth/task-list-release-r1.md',
    'docs/tasks/domain/service/task-list-2026-iter-01.md',
  ]);
  expectNoMatch('TASK', ['docs/tasks/task-list.md']);
  expectNoMatch('DELIVERY', ['docs/tasks/task-list.md']);

  expectMatch('ITER', [
    'docs/project/2026-iter-01-iteration-plan.md',
    'docs/project/2026/2026-iter-01-iteration-plan.md',
    'docs/project/2026/iter/2026-iter-01-iteration-plan.md',
  ]);
  expectMatch('RELEASE', [
    'docs/project/v1-0-0-release-plan.md',
    'docs/project/v1/v1-0-0-release-plan.md',
    'docs/project/2026/v1/v1-0-0-release-plan.md',
  ]);
  expectMatch('RUNBOOK', ['docs/operations/ops-runbook.md']);
  expectMatch('INCIDENT', [
    'docs/operations/20261223-inc-01.md',
    'docs/operations/2026/20261223-inc-01.md',
  ]);
  expectMatch('SECURITY', [
    'docs/operations/20261223-sec-01.md',
    'docs/operations/2026/q1/20261223-sec-01.md',
  ]);
  expectMatch('CR', [
    'docs/00-governance/changes/cr-20261223-001.md',
    'docs/00-governance/changes/2026/cr-20261223-001.md',
  ]);
  expectMatch('REVIEW', [
    'docs/00-governance/reviews/review-20261223-001-prd-100.md',
    'docs/00-governance/reviews/2026/review-20261223-001-prd-100.md',
  ]);

  assert.deepEqual(types.ITER.pathMatchers, ['^docs/project/(?:.+/)?[^/]*-iteration-plan\\.md$']);
  assert.deepEqual(types.RELEASE.pathMatchers, ['^docs/project/(?:.+/)?[^/]*-release-plan\\.md$']);
  assert.deepEqual(types.RUNBOOK.pathMatchers, ['^docs/operations/ops-runbook\\.md$', '^docs/operations/.+runbook']);
  assert.deepEqual(types.INCIDENT.pathMatchers, ['^docs/operations/.+inc-', '^docs/operations/.*incident']);
  assert.deepEqual(types.SECURITY.pathMatchers, ['^docs/operations/.+sec-']);
  assert.deepEqual(types.CR.pathMatchers, ['^docs/00-governance/changes/.+\\.md$']);
  assert.deepEqual(types.REVIEW.pathMatchers, ['^docs/00-governance/reviews/.+\\.md$']);
});

test('受管文档子文件夹与大规模分片策略：kit 文档/规范/AGENTS/技能/模板同步', () => {
  const docReadme = fs.readFileSync(path.join(KIT_DOCS, 'README.md'), 'utf8');
  for (const needle of [
    '受管文档子文件夹划分策略', '大规模项目分片与归档策略', '清单模式', 'task-list-index',
    'traceability-index', 'docs/requirements/<domain>/', 'docs/design/<domain>/[<service>/]',
    'docs/testing/<domain>/[<service>/]', 'docs/.archive/<YYYYMMDD>/<原相对路径>', 'ops-runbook.md', 'error-codes.yaml',
  ]) {
    assert.ok(docReadme.includes(needle), `kit docs/README.md 缺少策略口径：${needle}`);
  }
  const docStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'document-knowledge-management-standard.md'), 'utf8');
  for (const needle of [
    '2.4 受管文档子文件夹划分策略', '清单模式', 'task-list-index', 'traceability-index',
    'docs/00-governance/traceability/', 'docs/.archive/<YYYYMMDD>/<原相对路径>',
  ]) {
    assert.ok(docStd.includes(needle), `文档与知识管理规范缺少口径：${needle}`);
  }
  const reqStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'requirements-design-standard.md'), 'utf8');
  assert.ok(reqStd.includes('docs/requirements/<domain>/<module>/'), '需求设计规范缺少模块目录落位');
  const techStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'technical-design-standard.md'), 'utf8');
  assert.ok(techStd.includes('docs/design/<domain>/<service>/'), '技术方案设计规范缺少服务目录落位');
  const testingStd = fs.readFileSync(path.join(KIT_DOCS, 'standards', 'testing-standard.md'), 'utf8');
  assert.ok(testingStd.includes('docs/testing/<domain>/<service>/'), '测试规范缺少测试目录落位');

  const agents = fs.readFileSync(path.join(KIT_ROOT, 'AGENTS.md'), 'utf8');
  for (const needle of ['受管文档子文件夹划分策略', '清单模式', 'task-list-index', 'traceability-index', 'traceability/', 'error-codes.yaml']) {
    assert.ok(agents.includes(needle), `kit AGENTS.md 缺少子目录/分片口径：${needle}`);
  }

  for (const skill of [
    'sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux',
    'sdlc-to-tasks', 'sdlc-to-testing', 'sdlc-test-execution', 'sdlc-change-request',
  ]) {
    const raw = fs.readFileSync(path.join(REPO_ROOT, skill, 'SKILL.md'), 'utf8');
    assert.ok(raw.includes('docs/README.md'), `${skill} 缺少目录策略指引 docs/README.md`);
    assert.ok(raw.includes('子文件夹'), `${skill} 缺少子文件夹策略关键词`);
  }
  for (const skill of ['sdlc-to-tasks', 'sdlc-implement', 'sdlc-test-execution', 'sdlc-governance']) {
    const raw = fs.readFileSync(path.join(REPO_ROOT, skill, 'SKILL.md'), 'utf8');
    assert.ok(raw.includes('明细分片'), `${skill} 缺少大项目任务清单分片口径`);
  }
  const tpl = fs.readFileSync(path.join(KIT_DOCS, '00-governance', 'templates', 'task-list-template.md'), 'utf8');
  for (const needle of ['清单模式: 明细', 'task-list-index', '清单模式: 总览', 'task-order', '可并行任务', '同目录']) {
    assert.ok(tpl.includes(needle), `TASKLIST 模板缺少分片/调度口径：${needle}`);
  }
  for (const needle of ['task-order', '同目录', '各目录明细分片']) {
    assert.ok(docReadme.includes(needle), `kit docs/README.md 缺少同目录/调度口径：${needle}`);
  }
  for (const needle of ['task-order', '同目录', '各任务目录']) {
    assert.ok(agents.includes(needle), `kit AGENTS.md 缺少同目录/调度口径：${needle}`);
  }
});

test('上下文经济与项目记忆：模板补充指引、AGENTS 托管块精简、CLAUDE/REVIEW seed', () => {
  const tplDir = path.join(KIT_DOCS, '00-governance', 'templates');
  const readTpl = (name) => fs.readFileSync(path.join(tplDir, name), 'utf8');
  const taskTpl = readTpl('task-pack-template.md');
  for (const needle of [
    '## 4. 开发任务清单', 'docs/00-governance/plans/README.md', '.sdlc/plans/',
    'docs/00-governance/plans/task-plan-template.json', '.sdlc/active-task.json', '人类确认',
    '文件清单', '风险与回滚', '验证命令及期望结果', 'DELIVERY §3',
    'verification[].evidence', '.sdlc/evidence/TASK-AUTH-02-01-junit.xml',
    '运行 JUnit 前创建 `.sdlc/evidence` 目录',
  ]) {
    assert.ok(taskTpl.includes(needle), `TASK 模板 §4 缺少 plan-first 指引：${needle}`);
  }
  const deliveryTpl = readTpl('delivery-note-template.md');
  for (const needle of [
    '## 3. 偏差与处理', '## 5. 验证记录', '适用编码/安全规范强制条款', '计划外文件',
    'JUnit XML', '代码证据哈希', 'REVIEW.md', 'review pack/submit',
    '每 TASK 使用独立 JUnit 文件', 'verification[].evidence',
    '.sdlc/evidence/TASK-AUTH-02-01-junit.xml', '运行前创建 `.sdlc/evidence` 目录',
  ]) {
    assert.ok(deliveryTpl.includes(needle), `DELIVERY 模板缺少证据/偏差指引：${needle}`);
  }
  const incidentTpl = readTpl('incident-review-template.md');
  for (const needle of [
    '## 5. 改进项', '## 6. 需沉淀的知识', '承接对象类型与编号',
    'CR/FEAT/BUG/规范条款/TC/评测用例', '验证状态', 'CLAUDE.md', '评测用例',
  ]) {
    assert.ok(incidentTpl.includes(needle), `INCIDENT 模板缺少改进项/知识沉淀指引：${needle}`);
  }
  const releaseTpl = readTpl('release-plan-template.md');
  for (const needle of ['## 6. 回滚方案', '可执行回滚命令', '最近演练日期/环境/证据路径', '回滚后验证点']) {
    assert.ok(releaseTpl.includes(needle), `RELEASE 模板 §6 缺少回滚演练指引：${needle}`);
  }

  const agents = fs.readFileSync(path.join(KIT_ROOT, 'AGENTS.md'), 'utf8');
  const blockMatch = agents.match(/<!--\s*SDLC-KIT:MANAGED:BEGIN version="4\.1\.0"\s*-->[\s\S]*?<!--\s*SDLC-KIT:MANAGED:END\s*-->/);
  assert.ok(blockMatch, 'AGENTS.md 必须保留 version="4.1.0" 托管块标记');
  const blockBytes = Buffer.byteLength(blockMatch[0], 'utf8');
  assert.ok(blockBytes <= 6144, `AGENTS 托管块 ${blockBytes}B 必须 ≤ 6144B（6KB）`);
  assert.ok(agents.includes('<!-- PROJECT:CUSTOM:BEGIN -->') && agents.includes('<!-- PROJECT:CUSTOM:END -->'), 'AGENTS.md 必须保留 PROJECT:CUSTOM 块');
  assert.ok(agents.includes('docs/standards/AGENTS.md'), 'AGENTS.md 缺少按需规范章节映射说明');
  assert.ok(agents.includes('OpenCode guard'), 'AGENTS.md 缺少执行期 guard 提示');
  assert.ok(agents.includes('缺失或未读适用章节即停'), 'AGENTS.md 缺少缺失/未读适用章节即停口径');

  const claudePath = path.join(KIT_ROOT, 'CLAUDE.md');
  const reviewPath = path.join(KIT_ROOT, 'REVIEW.md');
  assert.ok(fs.existsSync(claudePath), 'kit 缺少 CLAUDE.md seed');
  assert.ok(fs.existsSync(reviewPath), 'kit 缺少 REVIEW.md seed');
  const claude = fs.readFileSync(claudePath, 'utf8');
  const review = fs.readFileSync(reviewPath, 'utf8');
  assert.ok(Buffer.byteLength(claude, 'utf8') <= 4096, `CLAUDE.md ${Buffer.byteLength(claude, 'utf8')}B 必须精简 ≤ 4096B`);
  assert.ok(Buffer.byteLength(review, 'utf8') <= 6144, `REVIEW.md ${Buffer.byteLength(review, 'utf8')}B 必须精简 ≤ 6144B`);
  for (const needle of ['AGENTS.md', '常见错误', 'sdlc-gate.cjs', 'seed', '架构与约定索引']) {
    assert.ok(claude.includes(needle), `CLAUDE.md 缺少项目入口/沉淀内容：${needle}`);
  }
  for (const needle of [
    'passes', 'Important', 'Nit', 'Do not report', 'severity_tally', '评测用例',
    '计划与规格符合性', '缺陷与回归', '安全', '测试充分性', '领域规范', 'CLAUDE.md',
  ]) {
    assert.ok(review.includes(needle), `REVIEW.md 缺少 PR 审查策略内容：${needle}`);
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
    'docs/user-guide/ci-audit-anchor.md',
    'docs/user-guide/role-playbooks',
  ];
  for (const rel of removed) {
    assert.ok(!fs.existsSync(path.join(REPO_ROOT, rel)), `旧流程资产应已删除：${rel}`);
  }
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'examples', '0to1-demo', 'run-demo.mjs')));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'evals', 'README.md')));
});
