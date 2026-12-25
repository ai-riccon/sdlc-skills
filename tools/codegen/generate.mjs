#!/usr/bin/env node
// SDLC single-source contract code generator.
// Usage:
//   node tools/codegen/generate.mjs            # write generated artifacts to repo
//   node tools/codegen/generate.mjs --check    # verify zero drift; exit 1 with file list on drift (never writes)
// Exports buildArtifacts(rootDir) and runCodegen({ rootDir, check }) for unit tests.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toYaml } from './lib/yaml-lite.mjs';
import { buildOpenApiSkeleton, buildEnvelopeJsonSchema } from './lib/openapi.mjs';
import { renderTemplateMarkdown, renderTemplatesReadme } from './lib/templates.mjs';
import { machineRuleExamples } from './lib/rule-cards-meta.mjs';
import { renderSkillMarkdown } from './lib/skills-md.mjs';
import { assertContractConsistency, renderApiBoundaryTemplate } from './lib/contract-consistency.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function normLf(s) {
  return String(s).replace(/\r\n/g, '\n');
}

export function loadContracts(rootDir = REPO_ROOT) {
  const cDir = path.join(rootDir, 'contracts');
  const typesDoc = readJson(path.join(cDir, 'docs/types.json'));
  return {
    meta: readJson(path.join(cDir, 'meta.json')),
    typesDoc,
    types: typesDoc.types,
    matrix: readJson(path.join(cDir, 'docs/matrix.json')),
    rulesDoc: readJson(path.join(cDir, 'rules.json')),
    idp: readJson(path.join(cDir, 'conventions/id-patterns.json')),
    status: readJson(path.join(cDir, 'conventions/status-machines.json')),
    reqLayering: readJson(path.join(cDir, 'conventions/req-layering.json')),
    api: readJson(path.join(cDir, 'api/contract.json')),
    db: readJson(path.join(cDir, 'db/database.json')),
    uiux: readJson(path.join(cDir, 'uiux/states.json')),
    roles: readJson(path.join(cDir, 'roles/business-roles.json')),
    permissions: readJson(path.join(cDir, 'roles/permissions.json')),
    phases: readJson(path.join(cDir, 'workflow/phases.json')),
    readability: readJson(path.join(cDir, 'readability/standard.json')),
    sectionSpecs: readJson(path.join(cDir, 'docs/section-specs.json')),
    review: readJson(path.join(cDir, 'review/review.json')),
    p0: readJson(path.join(cDir, 'security/p0-overrides.json')),
    secrets: readJson(path.join(cDir, 'security/secrets.json')),
  };
}

// Crisp Chinese index labels for machine cards (kept separate from full statement stored in card).
const RULE_SUMMARY = {
  'GATE-ENV-NO-DOCS': '零受检文档视为环境错误',
  'GATE-ENV-UNRECOGNIZED': '未识别类型路径直接报错',
  'LINT-FRONTMATTER-SCHEMA': '元数据Schema与镜像同步',
  'LINT-ID-CONSISTENCY': '编号与文件名域一致',
  'LINT-ID-REPO-UNIQUE': '定义编号全仓唯一',
  'LINT-ID-FORMAT-NO-SKIP': '编号格式合规禁跳检',
  'LINT-TEMPLATE-VERSION': '模板版本锁定',
  'LINT-SECTIONS-EXACT': 'H2章节精确匹配',
  'LINT-TABLE-ALL-NOT-FIRST': '禁全横线表与假首行',
  'LINT-PLACEHOLDER-ZERO': '零尖括号零占位',
  'LINT-AC-TESTABLE': 'AC可测无模糊词',
  'LINT-REVIEW-INDEPENDENCE': '评审须独立非自评',
  'LINT-APPROVAL-STATE': '签发状态机合法',
  'LINT-SIGNER-HUMAN': '签发人非角色代码',
  'API-OPENAPI-PARSE': 'OpenAPI3.1解析校验',
  'API-CONTRACT-MATCH': '接口契约包络幂等一致',
  'API-IF-IN-TD': '接口项须登记于TD',
  'DB-LOGIC-DELETE': '逻辑删除delete_token',
  'TRACE-GRAPH-FIELDS-ONLY': '追溯只认字段关系',
  'TRACE-ORPHAN-MATRIX': '矩阵无孤立假引用',
  'TRACE-COVERAGE-JUNIT': 'JUnit证据链核验',
  'TRACE-TR-RELEASE-STATE': 'TR发布结论状态门',
  'TRACE-COVERAGE-ALL-ITEMS': '17项追溯检查闭环',
  'REQ-LAYERING-AST': '需求层禁技术细节',
  'EXEC-CR-GATE': '未结清CR禁放行',
  'EXEC-BRANCH-GATE': '分支命名与任务绑定',
  'EXEC-SCOPE-GATE': '变更不越write_scope',
  'SEC-CRED-SCAN': '凭据零泄漏扫描',
  'SEC-MCP-ISOLATION': 'MCP最小权限隔离',
  'GATE-EFFECTIVE-TAMPERED': '生效文档防篡改哈希',
  'GATE-INVALID-APPROVAL': '签发块签名哈希有效',
  'UPSTREAM-STALE': '上游变更下游标脏',
  'TASK-SLICE-SET-MATCH': '任务切片三方一致',
  'TASK-UPSTREAM-NOT-EFFECTIVE': '任务上游须已生效',
  'SEM-ROLE-REGISTRY': '角色权限表须登记',
  'LINT-GOV-LIVING': '治理活文档版本同步',
  'INSTALL-VERSION-LOCK': 'kit与技能包版本锁',
  'LINT-REVIEW-REPORT': '评审报告结构结论一致',
};

function machineCardScope(ruleId) {
  const cross = {
    'GATE-ENV-NO-DOCS': ['*'],
    'GATE-ENV-UNRECOGNIZED': ['*'],
    'INSTALL-VERSION-LOCK': ['sdlc-install', 'sdlc-governance', 'sdlc-implement'],
    'SEC-CRED-SCAN': ['*'],
    'SEC-MCP-ISOLATION': ['sdlc-governance', 'sdlc-implement', 'sdlc-to-operations'],
    'GATE-EFFECTIVE-TAMPERED': ['sdlc-governance', 'sdlc-implement', 'sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database'],
    'GATE-INVALID-APPROVAL': ['sdlc-governance', 'sdlc-implement'],
    'LINT-TEMPLATE-VERSION': ['sdlc-install', 'sdlc-governance', 'sdlc-to-requirements'],
  };
  if (cross[ruleId]) return cross[ruleId];
  if (ruleId.startsWith('API-')) return ['sdlc-to-api', 'sdlc-to-tech-design', 'sdlc-implement'];
  if (ruleId.startsWith('DB-')) return ['sdlc-to-database', 'sdlc-to-tech-design', 'sdlc-implement'];
  if (ruleId.startsWith('TRACE-')) return ['sdlc-to-tasks', 'sdlc-to-testing', 'sdlc-test-execution', 'sdlc-to-release'];
  if (ruleId.startsWith('EXEC-')) return ['sdlc-implement', 'sdlc-test-driven-development', 'sdlc-to-tasks', 'sdlc-change-request'];
  if (ruleId.startsWith('TASK-') || ruleId === 'UPSTREAM-STALE') return ['sdlc-implement', 'sdlc-test-driven-development', 'sdlc-to-tasks'];
  if (ruleId === 'REQ-LAYERING-AST') return ['sdlc-to-requirements'];
  if (ruleId === 'SEM-ROLE-REGISTRY') return ['sdlc-to-requirements', 'sdlc-to-uiux'];
  if (ruleId === 'LINT-AC-TESTABLE') return ['sdlc-to-requirements', 'sdlc-to-testing', 'sdlc-test-driven-development'];
  if (ruleId === 'LINT-REVIEW-INDEPENDENCE' || ruleId === 'LINT-REVIEW-REPORT' || ruleId === 'LINT-APPROVAL-STATE' || ruleId === 'LINT-SIGNER-HUMAN') return ['sdlc-governance', 'sdlc-implement'];
  if (ruleId === 'LINT-GOV-LIVING') return ['sdlc-governance', 'sdlc-install'];
  // Generic authoring LINT-* (schema, id, sections, placeholder, table)
  return ['sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux', 'sdlc-to-tasks', 'sdlc-to-testing', 'sdlc-to-release', 'sdlc-to-operations', 'sdlc-change-request'];
}

function ruleTags(ruleId) {
  if (ruleId.startsWith('SEC-')) return ['security', 'global'];
  if (ruleId.startsWith('API-')) return ['api'];
  if (ruleId.startsWith('DB-')) return ['db'];
  if (ruleId.startsWith('TRACE-')) return ['traceability'];
  if (ruleId.startsWith('EXEC-')) return ['execution'];
  if (ruleId.startsWith('TASK-')) return ['task'];
  if (ruleId.startsWith('LINT-AC')) return ['ac'];
  return ['governance'];
}

export function _unusedBuildCardsRemoved(contracts) {
  const validRubrics = new Set([...contracts.rulesDoc.semanticRubrics.map(r => r.id), 'SEM-ROLE-REGISTRY']);
  const semantic = [];
  const cardsDir = path.join(REPO_ROOT, 'contracts', 'cards');
  void cardsDir;
  return { semantic, validRubrics };
}

function buildAllCards(rootDir, contracts) {
  const validRubrics = new Set([...contracts.rulesDoc.semanticRubrics.map(r => r.id), 'SEM-ROLE-REGISTRY']);
  const semantic = [];
  const cDir = path.join(rootDir, 'contracts', 'cards');
  const files = fs.readdirSync(cDir).filter(f => /^semantic-.*\.json$/.test(f)).sort((a, b) => a.localeCompare(b, 'en'));
  for (const f of files) {
    const arr = readJson(path.join(cDir, f));
    if (!Array.isArray(arr)) throw new Error(`卡片源文件必须是数组：${f}`);
    for (const c of arr) {
      if (!c.id || c.kind !== 'semantic' || !c.statement) throw new Error(`卡片缺少必填字段或 kind 非 semantic：${f} ${c.id || ''}`);
      for (const rid of c.rubric_ids || []) {
        if (!validRubrics.has(rid)) throw new Error(`卡片 ${c.id} 引用了未知 Rubric：${rid}`);
      }
      semantic.push({ ...c, p0: Boolean(c.p0 || c.severity === 'P0') });
    }
  }
  const machine = contracts.rulesDoc.rules.map((r) => {
    const ex = machineRuleExamples(r, contracts);
    return {
      id: `MC-${r.id}`,
      kind: 'machine',
      severity: r.tier || 'P1',
      p0: r.tier === 'P0',
      statement: r.title,
      summary: RULE_SUMMARY[r.id] || r.title.slice(0, 18),
      why: ex.why,
      bad: ex.bad,
      good: ex.good,
      enforceable_by: [r.id],
      rule_ids: [r.id],
      tags: ruleTags(r.id),
      skills: machineCardScope(r.id),
    };
  });
  const all = [...semantic, ...machine];
  const ids = new Set();
  for (const c of all) {
    if (ids.has(c.id)) throw new Error(`卡片 ID 重复：${c.id}`);
    ids.add(c.id);
  }
  all.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  return {
    version: contracts.meta.packVersion,
    templateVersion: contracts.meta.templateVersion,
    generatedBy: 'tools/codegen/generate.mjs',
    counts: { total: all.length, semantic: semantic.length, machine: machine.length, semanticP0: semantic.filter(c => c.p0).length, machineP0: machine.filter(c => c.p0).length },
    skillBaselines: fs.existsSync(path.join(rootDir, 'contracts/context-baselines.json'))
      ? readJson(path.join(rootDir, 'contracts/context-baselines.json')).skills
      : {},
    cards: all,
  };
}

function mdTable(headers, rows) {
  const esc = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  return ['| ' + headers.map(esc).join(' | ') + ' |', '| ' + headers.map(() => '---').join(' | ') + ' |', ...rows.map(r => '| ' + r.map(esc).join(' | ') + ' |')].join('\n');
}

function upsertBlock(content, name, inner) {
  const begin = `<!-- codegen:begin ${name} -->`;
  const end = '<!-- codegen:end -->';
  const block = `${begin}\n> 本区块由 tools/codegen/generate.mjs 从 contracts/ 自动生成，请勿手工修改。\n\n${inner.trim()}\n${end}`;
  const text = normLf(content || '');
  const bIdx = text.indexOf(begin);
  if (bIdx >= 0) {
    const eIdx = text.indexOf(end, bIdx);
    if (eIdx < 0) throw new Error(`codegen 块缺少结束标记：${name}`);
    const after = eIdx + end.length;
    if (text.indexOf(begin, after) >= 0 || text.indexOf(end, after) >= 0 || text.slice(0, bIdx).includes(end)) {
      throw new Error(`codegen 块标记重复/配对异常（fail-closed）：${name} 在文件中存在多处 codegen:begin/end，请先清理重复块`);
    }
    return text.slice(0, bIdx) + block + text.slice(after);
  }
  if (text.includes(end)) throw new Error(`发现孤立 codegen:end 标记：${name}`);
  // Insert after first H1 line (and following blank lines)
  const m = text.match(/^#\s+[^\n]*\n/);
  if (m) {
    const pos = m.index + m[0].length;
    return (text.slice(0, pos) + '\n' + block + '\n' + text.slice(pos)).replace(/\n{3,}/g, '\n\n');
  }
  return block + '\n\n' + text;
}

function upsertManagedAgentsBlock(content, contracts) {
  const { meta, p0, rulesDoc, api } = contracts;
  const ver = meta.kitVersion;
  const begin = `<!-- SDLC-KIT:MANAGED:BEGIN version="${ver}" -->`;
  const end = '<!-- SDLC-KIT:MANAGED:END -->';
  const gate = 'node docs/00-governance/scripts/sdlc-gate.cjs';
  const lines = [
    '## SDLC 门禁托管区（由 sdlc-kit 自动维护，禁止手改）',
    '',
    `- 套件版本：pack ${meta.packVersion} / kit ${meta.kitVersion} / 模板 ${meta.templateVersion}`,
    '- 优先级声明（P0 不可覆盖）：',
    ...p0.priorityOrder.map(s => `  - ${s}`),
    `- P0 安全合规红线不可被 ADR、任务说明或用户临时要求覆盖；项目专属红线（行业合规与牌照、资金安全、数据安全、凭据保护等）必须写入 \`.sdlc/constitution.yaml\`。Constitution Check（G0/preflight/G2/G3/G4）机器只校验该文件存在、YAML 结构可解析、project 非空且非整值占位（\`<项目名>\`/\`___\`/纯 \`TODO\`/\`TBD\`/\`FIXME\`/短占位指令如 \`替换为项目名\`/\`请填写…\`）、principles 非空且至少 1 条非占位实质内容、不含模板指令句「按本项目实际要求填写」；实质句中出现 \`TODO\`/\`FIXME\`/\`替换为\`/\`请填写\`/\`TBD\` 不误杀（如 \`（例：…）\` 或 \`<IE11>\`）；P0 红线/优先级/ADR 覆盖是否被文档实际遵守属人工评审与独立 Critic 义务，机器不做内容语义自动判定。`,
    `- 门禁规则：${rulesDoc.rules.length} 条机器规则电池由 sdlc-gate 确定性执行；另有 ${(rulesDoc.e2eRules || []).length} 条 E2E/场景规则与 ${(rulesDoc.processRules || []).length} 条流程/签发/例外规则（v3.0.0 起全部登记在 contracts/rules.json，可用 --rules/--exclude-rules 过滤）；${rulesDoc.semanticRubrics.length} 条语义 Rubric 由隔离 Critic 评审并由脚本重算结论。`,
    '- 统一门禁命令（在仓库根目录执行）：',
    '  - 提交前静态检查（受管文档格式/契约/安全/需求分层/切片一致性）：`' + gate + ' lint`（只读全仓默认扫描；`--path <文件>` 指定单文档；未知参数如 `--stage` 返回 exit 2；`--junit` 缺值 exit 2；`--junit x --commit <sha>` 单独传 `--commit` 也触发 provenance 校验，缺 ci/错 commit 报 `TRACE-*`；JUnit XML 先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/处理指令(PI)/DOCTYPE 仅在合法位置跳过（标签内/属性内出现即拒，split-tag/非法构造 fail-closed），DOCTYPE 仅允许 prolog 根前一次且支持 `[ ... ]` 内部子集；CDATA/注释/PI 文本中的 `<failure>` 不误报、PI 伪 testcase 不计有效；解析引号感知，testsuite/property 属性值内合法 `>`/`<` 如 `name="x > 0"` 不误拒，未闭合/错配/非良构仍拒绝；failure/error/skipped 按 local-name（最后一个 `:` 之后）识别，任意数量/前导冒号 QName 前缀（如 `<j:failure>`/`<ns:skipped>`/`<a:b:failure>`/`<:skipped>`）同样报 `TRACE-COVERAGE-JUNIT`；G5/G6 证据还要求良构 XML 并实际解析出 ≥1 个 testcase，注释/CDATA/PI/属性里的伪 testcase 或空 suite 不算有效）',
    '  - 追溯与矩阵 17 项覆盖校验：`' + gate + ' trace`（可加 `--junit <真实JUnit XML路径>` 核验测试证据；JUnit 证据须在 `.sdlc/evidence/*.xml` 才被 `stage-check G5/G6` 发现）',
    '  - 开工/编码执行门禁（上游契约状态：一般 `effective`；TC `reviewed`/`locked` 且严格模式人类签名终审卡链、永不 `effective`；仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`；BUG 等非签发类型按契约状态 + 写域 write_scope + 分支规范 + 未结清 CR；变更集合并工作区改动/未跟踪文件并解析 rename 双侧，路径保留 Git `-z` 原始字节；CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim 保留真实首尾空白（不能以首尾空白/控制字符或大小写变体绕过受保护路径/写域/工具产物检查）；`exec --base` 必须先经 `git rev-parse --verify --end-of-options <base>^{commit}` 解析为真实 commit（拒绝 `-` 开头选项注入/空值/非法值，失败 fail-closed，且只把解析出的 hash 传给 git diff），再按 `--name-status` 状态码处理 A/R/C/M/D（新增已提交合法工具产物不误报，已跟踪修改/删除/rename 源仍拦截）；`check-diff --base` 即使同时传 `--files` 也先校验 base，`check-diff` 使用 `-z` 原样解析支持非 ASCII/空白 docs 路径；`--files` 不遮蔽其他越界或受保护改动；非 git 项目/无法读取 git status 时即使传 `--files`/`--base` 也 fail-closed 拒绝；`converge` 同样保留真实路径与原始 `--files` 空白；`docs/00-governance/exceptions.md` 为受保护路径）：`' + gate + ' exec preflight --task <TASK编号> --branch <当前分支名> --base <基线分支> --run <Run Lease id> --role R6 --actor <自然人id>`',
    '  - 发布准出总门禁（lint + trace 全族与 kit 版本锁，0 error 通过）：`' + gate + ' pre-release`（注意：不存在 `gate` 子命令，不得使用 `check-traceability.ps1 -RequireComplete`）',
    '  - 独立评审与签发链（真人签发，禁止自签）：`' + gate + ' review-self --file <文档> --role <R#> --actor <作者>` → `' + gate + ' review-prepare --file <文档> --skill <技能名> --role <R#> --actor <作者> --run <Run Lease id>` → 独立 Critic（隔离会话或人工派发，只读 `.sdlc/review-packs/`）→ `' + gate + ' review-submit --file <文档> --report <critic-result.json> [--request <review-request.json>] --role <R#> --actor <评审派发人>` → `' + gate + ' review-card --file <文档>` → 人类终审 → `' + gate + ' approve --file <文档> --signer <actors.yaml 登记的非作者人类> --role <R#> [--date <YYYY-MM-DD>] --signature <签名文件|base64>`（6 项语义 Rubric 评审报告用 `' + gate + ' review-pack --file <文档> --mode independent --reviewer <独立评审模型标识>` → `' + gate + ' review-submit --file <文档> --report <review-result.json>` 绑定 review.report 证据）',
    '  - 非签发类型（requiresApprovalSignature=false）不走 `approve`：`review-submit accept` 后所有类型先为 `independent_review_passed`，须由非作者人类执行 `review-card → review-card-payload → 离线签名 → review-card-sign`（`SDLC-REVIEW-CARD-v1` 绑定目标/卡/评审链/签字人/角色/日期；Agent 环境两条命令均拒绝；失败零写盘）；仅 TC/BUG 在 `review-card-sign` 成功后写 `status=reviewed`，DELIVERY/CR 不改文档 status；G5 DELIVERY 在 strict 与 legacy 均强制校验人类签名终审卡链（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验人类签名终审卡链（手改 reviewed 被拒；显式 legacy `strict:false`+`strict_reason` 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签）；重新生成 `review-card` 会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）；docpack 非外部引用统一权威解析：路径型/code型/定位/link 若同时给出须全部指向同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退，显式定位不匹配仍拒；build/verify/lint 同口径）；`review-status` 下一步：自检失败 `revise_then_review_self`；accepted 未生成卡：签发型 `human_final_review_and_approve`、非签发型 `generate_review_card`；`awaiting_human_review` 未签 `sign_review_card`（`human_signature_valid=false`）；签后 DELIVERY `human_mr_review_and_merge`、TC `completed`、BUG `mr_review_and_merge`、CR `cr_closure`；签发型 `human_sign_or_reject`/`approved`→`completed`；仅 `review-pack`/`approve` 对非签发类型被工具拒绝。',
    '  - G5 实现收口：JUnit 证据必须归档到 `.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录，需原始 XML 词法/良构扫描（注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签/属性内插入即拒，DOCTYPE 仅 prolog 根前一次并支持内部子集）后的良构 XML + 实际 testcase + commit + ci=true provenance；PI 伪 testcase 不计，CDATA/注释/PI 内 `<failure>` 不误报）；DELIVERY 与代码提交后执行 `' + gate + ' context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml`；G5 在 strict 与 legacy 均校验 DELIVERY 完整评审链 + 非作者人类签名终审卡（`state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 与当前目标哈希一致并验签通过，不只是哈希链）及已完成 R6 Run Lease。',
    '  - 上下文装配（唯一入口）：`' + gate + ' context build --skill <技能名> --role <角色> --actor <自然人id> [--output <受管类型>] [--feature <特性编号>|--task <任务编号>]`（新建 TASK 不得传 `--task`，用 `--feature`/省略，先起草保存 TASK 文件再 `docpack build/verify`；`--task` 仅用于修订仓库已有 TASK；多输出技能严格模式必须显式 `--output`；等价 `sdlc-context.cjs build ...`）',
    `- API 契约：OpenAPI ${api.openApiVersion}，字段 ${api.namingConvention}，外层固定 ${api.envelope.fields.map(f => f.name).join('/')}，幂等头 ${api.idempotency.headerName}。`,
  ];
  const block = `${begin}\n${lines.join('\n')}\n${end}`;
  let text = normLf(content || '# AGENTS.md\n\n<!-- PROJECT:CUSTOM:BEGIN -->\n项目自定义约定写在此处，升级 kit 永不触碰本区块。\n<!-- PROJECT:CUSTOM:END -->\n');
  const bIdx = text.indexOf('<!-- SDLC-KIT:MANAGED:BEGIN');
  if (bIdx >= 0) {
    const eIdx = text.indexOf(end, bIdx);
    if (eIdx < 0) throw new Error('AGENTS.md 存在 BEGIN 托管标记但缺少 END');
    text = text.slice(0, bIdx) + block + text.slice(eIdx + end.length);
  } else {
    const customIdx = text.indexOf('<!-- PROJECT:CUSTOM:BEGIN -->');
    if (customIdx >= 0) {
      text = text.slice(0, customIdx) + block + '\n\n' + text.slice(customIdx);
    } else {
      text = text.trimEnd() + '\n\n' + block + '\n\n<!-- PROJECT:CUSTOM:BEGIN -->\n项目自定义约定写在此处，升级 kit 永不触碰本区块。\n<!-- PROJECT:CUSTOM:END -->\n';
    }
  }
  if (!text.includes('<!-- PROJECT:CUSTOM:BEGIN -->') || !text.includes('<!-- PROJECT:CUSTOM:END -->')) {
    text = text.trimEnd() + '\n\n<!-- PROJECT:CUSTOM:BEGIN -->\n项目自定义约定写在此处，升级 kit 永不触碰本区块。\n<!-- PROJECT:CUSTOM:END -->\n';
  }
  return text.replace(/\n{3,}/g, '\n\n');
}

export function buildSeedTraceabilityMatrix(contracts) {
  const { matrix, meta } = contracts;
  const t = (headers, rows = [], anchor) => {
    const out = [];
    if (anchor) out.push(`<!-- table:${anchor} -->`, '');
    out.push('| ' + headers.join(' | ') + ' |');
    out.push('| ' + headers.map(() => '---').join(' | ') + ' |');
    for (const r of rows) out.push('| ' + r.join(' | ') + ' |');
    return out.join('\n');
  };
  return [
    '# 需求追溯矩阵',
    '',
    '**状态**：草稿',
    '**版本**：v2.0',
    '**责任人**：项目负责人',
    '',
    `本文件由 SDLC kit ${meta.kitVersion} 提供空模板基线，包含追溯主表（${matrix.mainColumns.length} 列，末列「证据」）、覆盖检查（${matrix.checks21.length + matrix.checks22.length} 项）与事件追溯表。`,
    '',
    '文档初始不带任何示例数据行；新增特性行时填写真实编号与证据路径。交付状态取值：' + (contracts.matrixStatusEnum || ['待评审', '待开发', '开发中', '待测试', '已验收', '已上线', '已废弃']).join('、') + '。',
    '',
    '## 1. 主追溯表',
    '',
    t(matrix.mainColumns, [], matrix.mainTableAnchor),
    '',
    '## 2. 双向追溯与覆盖检查',
    '',
    '发布前逐项核对，结论只能填写「是」或「不适用」，并在判定方式列写明核验依据。可使用 sdlc-gate trace 校验结构与证据链。',
    '',
    '### 2.1 自上而下（需求 → 上线）',
    '',
    t(matrix.checkItemHeader, matrix.checks21.map(c => [c, '按追溯主表与受管文档证据核对', '待填']), 'matrix-checks-21'),
    '',
    '### 2.2 自下而上（提交/缺陷/事件 → 需求）',
    '',
    t(matrix.checkItemHeader, matrix.checks22.map(c => [c, '按追溯主表与受管文档证据核对', '待填']), 'matrix-checks-22'),
    '',
    '## 3. 跨模块引用登记',
    '',
    t(matrix.crossRefColumns, [], 'traceability-cross-ref'),
    '',
    '## 4. 事件与改进项追溯',
    '',
    t(matrix.eventColumns, [], 'traceability-events'),
    '',
    '## 变更记录',
    '',
    '| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |',
    '|---|---|---|---|---|',
    '| v2.0 | 2026-12-23 | 项目负责人 | 对齐 matrix.json 16 列与 17 项检查，移除全部假示例数据行 | 项目负责人 |',
    '',
  ].join('\n');
}

function fixOwnershipMatrixSeed(raw) {
  let text = normLf(raw);
  // Replace deprecated statement everywhere (including historical rows for consistent wording)
  text = text.replace(/状态变更仍由写者本人操作/g, '文档状态变更仅由已登记自然人执行 sdlc-gate approve 签发').replace(/状态变更由写者本人操作/g, '文档状态变更由已登记自然人签发器 approve 执行');
  // Clean angle bracket placeholders in changelog examples
  text = text.replace(/`<域>-INC-<日期>-<序号>\.md`/g, '`auth-inc-20261223-01.md`').replace(/`<域>-inc-<YYYYMMDD>-<NN>-<主题>\.md` \/ `<域>-sec-<YYYYMMDD>-<NN>-<主题>\.md`/g, '`auth-inc-20261223-01.md` 与 `auth-sec-20261223-01.md`');
  // Idempotently align header version with last changelog version (no row appended on re-run)
  const cm = text.match(/##\s+(?:变更记录|修订记录)([\s\S]*)$/);
  if (cm) {
    const rowMatches = [...cm[1].matchAll(/^\|\s*(v\d+\.\d+(?:\.\d+)?)\s*\|[^\n]*$/gm)];
    if (rowMatches.length) {
      const lastVer = rowMatches[rowMatches.length - 1][1];
      text = text.replace(/(\*\*版本\*\*[：:]\s*)v\d+\.\d+(?:\.\d+)?/, (_m, p1) => `${p1}${lastVer}`);
    }
  }
  return text.trimEnd() + '\n';
}

export function buildArtifacts(rootDir = REPO_ROOT) {
  const contracts = loadContracts(rootDir);
  const { meta, types, matrix, api, db, uiux, status, p0, reqLayering, typesDoc, rulesDoc, secrets } = contracts;
  const kitDir = path.join(rootDir, 'sdlc-install', 'assets', 'kit');
  const tplRel = 'docs/00-governance/templates';
  const stdRel = 'docs/standards';
  const out = new Map();

  // 1. cards.generated.json
  const cardsBundle = buildAllCards(rootDir, contracts);
  out.set(path.join(rootDir, 'contracts/cards.generated.json').replace(/\\/g, '/'), JSON.stringify(cardsBundle, null, 2) + '\n');

  // 2. OpenAPI baseline & response envelope (derived single-source views)
  const skeletonObj = buildOpenApiSkeleton(api, meta);
  const skeletonYaml = toYaml(skeletonObj);
  out.set(path.join(rootDir, 'contracts/api/openapi-baseline.yaml').replace(/\\/g, '/'), skeletonYaml);
  out.set(path.join(rootDir, 'contracts/api/response-envelope.json').replace(/\\/g, '/'), JSON.stringify(buildEnvelopeJsonSchema(api), null, 2) + '\n');

  // 3. 21 templates + skeleton + README inside kit
  const seenTemplates = new Set();
  for (const [typeKey, spec] of Object.entries(types)) {
    const fname = spec.template;
    if (seenTemplates.has(fname)) throw new Error(`两个类型映射到同一模板文件：${fname}`);
    seenTemplates.add(fname);
    out.set(path.join(kitDir, tplRel, fname).replace(/\\/g, '/'), renderTemplateMarkdown(typeKey, contracts));
  }
  out.set(path.join(kitDir, tplRel, 'openapi-skeleton.yaml').replace(/\\/g, '/'), skeletonYaml);
  out.set(path.join(kitDir, tplRel, 'README.md').replace(/\\/g, '/'), renderTemplatesReadme(contracts));

  // 4. Seed matrix & ownership matrix hygiene
  out.set(path.join(kitDir, 'docs/00-governance/traceability-matrix.md').replace(/\\/g, '/'), buildSeedTraceabilityMatrix(contracts));
  const ownPath = path.join(kitDir, 'docs/00-governance/ownership-matrix.md');
  if (fs.existsSync(ownPath)) {
    out.set(ownPath.replace(/\\/g, '/'), fixOwnershipMatrixSeed(fs.readFileSync(ownPath, 'utf8')));
  }

  // 5. Standards hard-constraint blocks (data comes from contracts/)
  const stdBlocks = new Map();
  stdBlocks.set('api-design-standard.md', ['api-envelope-contract', [
    `### 接口契约硬约束（版本 ${api.openApiVersion}，命名 ${api.namingConvention}）`,
    '',
    `- 路径契约正则：\`${api.pathPattern}\`（${api.pathRule}）`,
    `- 幂等键：仅放请求头 \`${api.idempotency.headerName}\`（in: ${api.idempotency.headerParamIn}, required: true），适用方法 ${api.idempotency.appliesToMethods.join('、')}；重放命中返回与首次相同 HTTP 状态码并带响应头 \`${api.idempotency.replayHeader}: ${api.idempotency.replayHeaderValue}\`，禁止用 HTTP 409 表示成功重放。豁免路径关键字：${api.idempotency.exemptPathKeywords.map(k => `\`${k}\``).join('、')}。`,
    `- 字段命名：请求字段、响应字段与查询参数统一为 \`${api.namingConvention}\`（数据库 snake_case 由后端持久层映射，前后端接口层禁止做 snake_case 转换）。`,
    `- 分页参数：\`${api.pagination?.pageParam || 'pageNum'}\`（从 1 开始，默认 ${api.pagination?.defaultPageNum ?? 1}）、\`${api.pagination?.sizeParam || 'pageSize'}\`（默认 ${api.pagination?.defaultPageSize ?? 20}，最大 ${api.pagination?.maxPageSize ?? 200}），分页响应 \`data\` 包含 \`total\` 和 \`list\`。`,
    `- HTTP 状态码与包络协同：2xx 成功（\`code=0\`，幂等重放同样返回首次 2xx）；参数错误 400、未认证 401、无权限 403、不存在 404、状态或幂等键异参冲突 409、内部错误 500；业务失败 \`data\` 保持 \`null\`，严禁把业务失败伪装为 HTTP 200。以上契约项均属 P0 硬约束，不适用 1.1 豁免或例外审批。`,
    `- 业务错误码：JSON 整数类型，正则 \`${api.errorCode.pattern}\`（${api.errorCode.scheme}）。`,
    `- 外层包络四字段全部必填，禁止裸业务对象返回，禁用别名 ${api.envelope.forbiddenAliases.map(a => '`' + a + '`').join('、')}：`,
    '',
    mdTable(['字段', '类型', '必填', '说明', '示例'], api.envelope.fields.map(f => [f.name, f.type, f.required ? '是' : '否', f.description, typeof f.example === 'object' ? JSON.stringify(f.example) : String(f.example)])),
    '',
    '标准错误码表（业务扩展错误码须先在 docs/00-governance/error-codes.yaml 注册，不得与标准码冲突）：',
    '',
    mdTable(['code', 'symbol', 'HTTP', 'message', '含义'], api.errorCode.standardCodes.map(c => [String(c.code), c.symbol, String(c.httpStatus), c.message, c.meaning])),
  ].join('\n')]);

  stdBlocks.set('mysql-database-design-standard.md', ['db-naming-delete-token', [
    '### 表命名与逻辑删除硬约束',
    '',
    `- 表名正则：\`${db.tableNamePattern}\`；禁止前缀 ${db.forbiddenTablePrefixes.map(p => '`' + p + '`').join('、')}（使用小写业务实体名加下划线，如 card_freeze_record）。`,
    `- 字段命名统一使用 snake_case 小写（数据库层约定，对外 API JSON 字段仍按接口契约使用 camelCase）。`,
    `- 逻辑删除方案（${db.logicalDelete.solution}）：${db.logicalDelete.rule}`,
    '',
    mdTable(['字段', '类型约束', '默认值', '说明'], [
      [db.logicalDelete.flagField, 'TINYINT UNSIGNED NOT NULL', db.logicalDelete.flagDefault, '逻辑删除布尔标志（正则 ' + db.logicalDelete.flagTypePattern + '）'],
      [db.logicalDelete.tokenField, 'BIGINT UNSIGNED NOT NULL', db.logicalDelete.tokenDefault, '删除令牌（正则 ' + db.logicalDelete.tokenTypePattern + '），未删除恒为 0，删除时写入主键或全局唯一值'],
    ]),
  ].join('\n')]);

  stdBlocks.set('version-control-standard.md', ['branch-naming-contract', [
    '### 分支命名硬约束（机器门禁 EXEC-BRANCH-GATE）',
    '',
    `- 分支正则：\`${status.branchPattern}\``,
    `- 合法示例：\`${status.branchExample}\`（feat/fix + 小写域目录 + 合法任务包编号；分支域段必须与任务包编号中的域一致，例如示例 ${status.branchExample} 的分支段 auth 对应 TASK-AUTH-02-01 的域 AUTH）。`,
    '- 禁止直接在 main、master、develop、staging、production 等受保护分支上开发；禁止在文档与任务包中出现废弃的旧式分支前缀字面量。',
  ].join('\n')]);

  stdBlocks.set('release-management-standard.md', ['release-gate-contract', [
    '### 发布门禁与版本硬约束',
    '',
    `- 任务分支命名正则：\`${status.branchPattern}\`（示例 ${status.branchExample}）。`,
    `- 发布计划类型 release-plan 的版本号字段（${'版本号'}）必须满足 ITER/版本正则 \`${contracts.idp.ITER}\`，且文档自身版本标签为 \`vX.Y\` 格式。`,
    `- 发布前须满足：全部引用 CR 已结清（EXEC-CR-GATE）、任务包上游满足契约状态（一般 \`effective\`；TC 为 \`reviewed\`/\`locked\` 且严格模式须有效人类签名终审卡链、永不 \`effective\`；仅精确匹配的例外补偿 TASK 对其 target 豁免 \`effective\`；BUG 等非签发类型按契约状态；否则 \`TASK-UPSTREAM-NOT-EFFECTIVE\`）、测试报告结论在 ${status.trReleaseConclusionEnum.join('/')} 内且满足门禁。`,
    '- 交付说明（delivery-note）采用交付事实字段（任务包、分支、提交范围）+ 评审/确认摘要，不再使用四段式自由模板。',
  ].join('\n')]);

  stdBlocks.set('iteration-management-standard.md', ['iteration-gate-contract', [
    '### 迭代与任务状态硬约束',
    '',
    `- 分支命名正则：\`${status.branchPattern}\`，示例 ${status.branchExample}。`,
    `- 文档状态机枚举：${status.docStatusEnum.join('、')}（中文映射：${Object.entries(status.zhToStatus).map(([k, v]) => `${k}=${v}`).join('，')}）。`,
    '- 追溯矩阵交付状态枚举：' + (contracts.matrixStatusEnum || ['待评审', '待开发', '开发中', '待测试', '已验收', '已上线', '已废弃']).join('、') + '。任务包不写交付状态；状态流转由签发器或治理工具按有效证据更新。',
  ].join('\n')]);

  stdBlocks.set('secure-development-standard.md', ['p0-priority-and-secret-patterns', [
    '### P0 优先级与凭据扫描硬约束',
    '',
    ...p0.priorityOrder.map((s, i) => `${i + 1}. ${s}`),
    '',
    `- 凭据扫描覆盖模式：${(secrets.patterns || []).map(p => `\`${p.id}\``).join('、')}。示例代码与测试夹具中的假密钥使用明显的非真实占位描述（且不用连续双下划线或尖括号形式），不得把真实密钥、Token 或私钥提交入库。`,
    '- 文档内联代码与 frontmatter 同样参与凭据扫描；外部引用内容放入不可信隔离块，不得在其中存放明文凭据。',
  ].join('\n')]);

  stdBlocks.set('requirements-design-standard.md', ['fuzzy-words-layering-escape', [
    '### 需求可测性与分层硬约束',
    '',
    `- AC「预期结果」列禁止模糊词：${typesDoc.fuzzyWords.map(w => `“${w}”`).join('、')}（须写具体状态、结果码、字段值或状态变化）。`,
    `- 需求层（PRD/MOD/FEAT）禁止混入技术实现细节类别：${reqLayering.patterns.map(p => p.label).join('、')}。`,
    `- 开放问题表（锚点 open-questions）允许 0 行；无开放问题时保持空表或明确完成态说明，严禁正文遗留未决事项而表中写“无”。`,
    `- 逃逸归因根因阶段枚举（CR/BUG 共用）：${typesDoc.escapeAttribution.rootCauseStageEnum.join('、')}；待归因值“${typesDoc.escapeAttribution.pendingValue}”；本门禁本应拦截取值 ${typesDoc.escapeAttribution.shouldGateHaveCaughtEnum.join('、')}。`,
  ].join('\n')]);

  stdBlocks.set('testing-standard.md', ['test-trace-junit-contract', [
    '### 测试追溯与证据硬约束',
    '',
    `- 追溯主表固定 ${matrix.mainColumns.length} 列，锚点 \`${matrix.mainTableAnchor}\`，末列「证据」记录真实证据文件路径或 JUnit 报告路径。`,
    `- 覆盖检查共 ${matrix.checks21.length + matrix.checks22.length} 项（自上而下 ${matrix.checks21.length} 项 + 自下而上 ${matrix.checks22.length} 项），结论列只能填写 ${matrix.requireCompleteVerdicts.join(' 或 ')}。`,
    `- 每条 AC 至少对应一个真实测试用例（TC 编号匹配 ${contracts.idp.TC}），测试报告（TR 编号匹配 ${contracts.idp.TR}）结论枚举为 ${status.trReleaseConclusionEnum.join('、')}，发布放行要求测试报告已生效且结论为「通过」。`,
  ].join('\n')]);

  stdBlocks.set('ui-ux-design-standard.md', ['uiux-ten-states-contract', [
    '### 页面/组件 10 状态覆盖硬约束',
    '',
    uiux.rule,
    '',
    mdTable(['状态列', '说明要求'], uiux.states.map(s => [s, `必须给出「${s}」对应的界面元素、可用操作与文案；不适用时写明业务原因`])),
  ].join('\n')]);

  stdBlocks.set('frontend-coding-standard.md', ['frontend-boundary-contract', [
    '### 前端契约边界硬约束（OpenAPI 类型生成 + Zod 边界校验）',
    '',
    `- 接口 JSON 字段与查询参数命名遵循契约 \`${api.namingConvention}\`，前端**原样直通**：禁止做全局 snake_case↔camelCase Map 递归转换。`,
    '- 接口类型用 `openapi-typescript` 从 `.openapi.yaml` 生成（纯类型），运行时校验用 `zod` 边界 Schema（基于 `docs/00-governance/templates/api-boundary-schema.template.ts` 的 `createEnvelopeSchema` / `unwrapEnvelope`）。',
    `- 外层包络：\`${api.envelope.fields.map(f => `${f.name}(${f.type})`).join(' / ')}\`；\`code\` 是 integer（成功 0），非 0 抛 \`SdlcApiError\`，禁用别名 ${api.envelope.forbiddenAliases.map(a => '`' + a + '`').join('、')}。`,
    '- 金额以最小货币单位整数（如分）传递并配币种字段（与 DB BIGINT 一致），禁止浮点运算；写操作按契约携带 `Idempotency-Key` 请求头，同一次业务操作重试复用同一键值。',
  ].join('\n')]);

  // Also surface exact ID regexes in requirements and testing contract blocks
  for (const [fn, anchor, keys] of [
    ['requirements-design-standard.md', '需求 ID 正则硬约束', ['PRD', 'MOD', 'FEAT', 'FR', 'GBR', 'AC']],
    ['testing-standard.md', '测试用例与报告 ID 正则硬约束', ['TP', 'TC', 'TR', 'BUG']],
  ]) {
    const entry = stdBlocks.get(fn);
    if (entry) {
      const idLines = ['', `**${anchor}**（受管文档必填，LINT-ID-FORMAT-NO-SKIP 强制，不适用 1.1 豁免）：`, '', ...keys.map(k => `- ${k}：\`${contracts.idp[k]}\``)].join('\n');
      entry[1] = entry[1] + '\n' + idLines;
    }
  }

  for (const [fname, [blockName, inner]] of stdBlocks) {
    const p = path.join(kitDir, stdRel, fname);
    if (!fs.existsSync(p)) throw new Error(`目标规范文件不存在：${p}`);
    const merged = upsertBlock(fs.readFileSync(p, 'utf8'), blockName, inner);
    out.set(p.replace(/\\/g, '/'), merged);
  }

  // 6. Kit AGENTS.md managed block
  const kitAgents = path.join(kitDir, 'AGENTS.md');
  out.set(kitAgents.replace(/\\/g, '/'), upsertManagedAgentsBlock(fs.existsSync(kitAgents) ? fs.readFileSync(kitAgents, 'utf8') : '', contracts));

  // 7. Root manifest.yaml & kit-policy.json version lock sync
  const manifestPath = path.join(rootDir, 'manifest.yaml');
  let manifestText = normLf(fs.readFileSync(manifestPath, 'utf8'));
  manifestText = manifestText.replace(/^version:\s*"[^"]+"/m, `version: "${meta.packVersion}"`).replace(/^kitVersion:\s*"[^"]+"/m, `kitVersion: "${meta.kitVersion}"`);
  out.set(manifestPath.replace(/\\/g, '/'), manifestText);

  const policyPath = path.join(rootDir, 'sdlc-install', 'assets', 'kit-policy.json');
  const policy = readJson(policyPath);
  policy.kitVersion = meta.kitVersion;
  policy.packVersion = meta.packVersion;
  policy.templateVersion = meta.templateVersion;
  policy.livingFiles = Array.from(new Set([...(policy.livingFiles || []), 'docs/00-governance/error-codes.yaml']));
  out.set(policyPath.replace(/\\/g, '/'), JSON.stringify(policy, null, 2) + '\n');

  // 7b. error-codes.yaml seed (living: copied on init, never overwritten on upgrade) and frontend boundary TS template
  out.set(path.join(kitDir, 'docs/00-governance/error-codes.yaml').replace(/\\/g, '/'), [
    '# 项目业务错误码注册表（由 Codegen 提供初始种子；install-kit 将其归类为 living 文件，升级永不覆盖已登记业务码）',
    '# 标准错误码（0、100001–100006、100500）已内置于 contracts/api/contract.json 与门禁，无需重复登记。',
    '# 在此登记业务扩展码：code 为六位整数（正则 ' + api.errorCode.pattern.replace(/\\/g, '\\\\') + '，MM 模块号 11–99，不可与标准码冲突）。',
    '# 示例（去掉注释后生效）：',
    '# codes:',
    '#   - code: 200001',
    '#     symbol: AUTH_ACCOUNT_LOCKED',
    '#     httpStatus: 403',
    '#     message: 账户已锁定',
    '#     meaning: 连续多次密码错误导致账户临时锁定',
    'codes: []',
    '',
  ].join('\n'));
  out.set(path.join(kitDir, tplRel, 'api-boundary-schema.template.ts').replace(/\\/g, '/'), renderApiBoundaryTemplate(contracts));

  // 8. Full contract-driven SKILL.md generation (16 skills, 5 sections, <=6KB, zero self-review prose)
  let manifestSkills = (manifestText.match(/skills:\s*\n([\s\S]*?)(?=\n\S|$)/)?.[1] || '').match(/-\s*([a-z0-9-]+)/g)?.map(s => s.replace(/^-\s*/, '')) || [];
  if (!manifestSkills.length) {
    manifestSkills = Array.from(new Set(manifestText.match(/^\s*-\s+(sdlc-[a-z0-9-]+)\s*$/gm)?.map(s => s.trim().replace(/^-\s*/, '')) || []));
  }
  if (manifestSkills.length !== 16) throw new Error(`期望 manifest.yaml 声明 16 个技能，实际解析到 ${manifestSkills.length} 个：${manifestSkills.join(',')}`);
  for (const sk of manifestSkills) {
    const skPath = path.join(rootDir, sk, 'SKILL.md');
    out.set(skPath.replace(/\\/g, '/'), renderSkillMarkdown(sk, contracts));
  }

  return out;
}

export function runCodegen({ rootDir = REPO_ROOT, check = false, log = true } = {}) {
  const contracts = loadContracts(rootDir);
  const artifacts = buildArtifacts(rootDir);
  assertContractConsistency(rootDir, contracts, artifacts);
  const drifted = [];
  let written = 0;
  for (const [absPath, content] of [...artifacts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en'))) {
    const expected = normLf(content);
    const cur = fs.existsSync(absPath) ? normLf(fs.readFileSync(absPath, 'utf8')) : null;
    if (cur === expected) continue;
    const rel = path.relative(rootDir, absPath).replace(/\\/g, '/');
    drifted.push(rel);
    if (!check) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const tmp = absPath + '.codegen-tmp';
      fs.writeFileSync(tmp, expected, 'utf8');
      fs.renameSync(tmp, absPath);
      written++;
    }
  }
  if (log) {
    if (check) {
      if (drifted.length) {
        console.error(`[codegen --check] 检测到 ${drifted.length} 个生成产物漂移：`);
        for (const d of drifted) console.error(`  - ${d}`);
      } else {
        console.log(`[codegen --check] OK：${artifacts.size} 个生成产物与 contracts/ 完全一致，零漂移。`);
      }
    } else {
      console.log(`[codegen] 完成：目标产物 ${artifacts.size} 个，更新写入 ${written} 个，其余字节一致未动。`);
      if (drifted.length) console.log('本次更新文件：\n  - ' + drifted.join('\n  - '));
    }
  }
  return { ok: check ? drifted.length === 0 : true, total: artifacts.size, written, drifted };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const rootIdx = args.indexOf('--root');
  const rootDir = rootIdx >= 0 ? path.resolve(args[rootIdx + 1]) : REPO_ROOT;
  const res = runCodegen({ rootDir, check });
  process.exit(res.ok ? 0 : 1);
}
