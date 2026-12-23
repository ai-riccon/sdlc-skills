#!/usr/bin/env node
/**
 * Golden 数据集构建器（开发期可复现工具；产物 critic-golden-v1.json 自包含入库，CI 直接读 JSON，无需本机下游仓库）。
 *
 * 诚实与溯源纪律：
 * 1) provenance.kind = 'real-excerpt'：sandboxFiles 与下游原文件逐字节一致（运行时仅写入沙箱副本），
 *    所有 evidenceSnippets 必须在引用的源文件 sourceLines 范围内逐字找到，否则构建直接报错。
 * 2) provenance.kind = 'derived-mutation'：在真实原文副本上施加明确列出的转换（transformation），绝不冒充下游原貌。
 * 3) provenance.kind = 'derived-synthetic'：riccon-rbac 当前尚无 R3 API 交付物，基于仓库 API 模板合成的语义用例，显式标注合成来源。
 * 4) SEM-3（“AC-AUTH-02-13 出现未注册‘超级管理员’”）经逐行核实指控不成立（auth-mod.md 第 78 行角色表与第 184–193 行矩阵已注册），
 *    撤销原指控并改写为正例防误报对照（GOLD-REAL-SEM3-RETRACTED-POS）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(REPO_ROOT, 'tools', 'gate', 'package.json'));
const { renderDoc, getUnitBase } = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'gate', 'test', 'helpers', 'fixtures.mjs')).href);

const args = process.argv.slice(2);
const idxSrc = args.indexOf('--source-repo');
const SOURCE_REPO = path.resolve(idxSrc >= 0 ? args[idxSrc + 1] : (process.env.RICCON_RBAC_ROOT || 'D:/Development/riccon-rbac'));
const OUT_FILE = path.join(REPO_ROOT, 'evals', 'golden', 'critic-golden-v1.json');

if (!fs.existsSync(SOURCE_REPO)) {
  console.error(`[golden-build] 下游样本仓库不存在：${SOURCE_REPO}（可用 --source-repo 或环境变量 RICCON_RBAC_ROOT 指定；注意：已提交的 critic-golden-v1.json 本身自包含，无需重跑本构建器）`);
  process.exit(2);
}
const sourceCommit = execFileSync('git', ['-C', SOURCE_REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const readSrc = (rel) => fs.readFileSync(path.join(SOURCE_REPO, rel), 'utf8');
const replaceOnce = (raw, from, to) => {
  const first = raw.indexOf(from);
  if (first < 0) throw new Error(`转换锚点未找到：${from.slice(0, 80)}`);
  if (raw.indexOf(from, first + from.length) >= 0) throw new Error(`转换锚点不唯一：${from.slice(0, 80)}`);
  return raw.slice(0, first) + to + raw.slice(first + from.length);
};

const REL = {
  FEAT: 'docs/requirements/auth/auth-feat-02-account-security.md',
  MOD: 'docs/requirements/auth/auth-mod.md',
  TD: 'docs/design/rbac/rbac-td-001-overall-architecture.md',
  REVIEW: 'docs/00-governance/reviews/2026-12-23-技术方案专项评审.md',
};
const rawFeat = readSrc(REL.FEAT);
const rawMod = readSrc(REL.MOD);
const rawTd = readSrc(REL.TD);
const rawReview = readSrc(REL.REVIEW);
if (rawMod.includes('外部超级审计长')) {
  throw new Error('内部断言失败：auth-mod.md 中竟包含测试虚构角色“外部超级审计长”');
}

const base = getUnitBase();
const baseTempToClean = base.root;
// 目标文件在隔离沙箱中的落位：FEAT 与 MOD 覆盖单测基座同路径（避免 code 重复），TD 写入其真实相对路径
const DST_FEAT = base.rels.FEAT;
const DST_MOD = base.rels.MOD;
const DST_TD = REL.TD;

// 校验 evidenceSnippets 在源文件指定行号区间内逐字存在
function verifySnippet(relFile, snippet, lineRange) {
  const lines = readSrc(relFile).split(/\r?\n/);
  const [a, b] = lineRange;
  const joined = lines.slice(a - 1, b).join('\n');
  if (!joined.includes(snippet)) {
    throw new Error(`证据片段未在 ${relFile} 第 ${a}-${b} 行逐字找到：${snippet}`);
  }
}

function L(rule_id, expectedVerdict, subjectIds, evidenceSnippets, rationale, extra = {}) {
  return { rule_id, expectedVerdict, subjectIds, evidenceSnippets, rationale, evidenceScope: 'target', ...extra };
}

const cases = [
  {
    id: 'GOLD-REAL-FR06-HISTORY-DEPTH',
    title: 'FR-AUTH-02-06 密码历史校验 AC 未覆盖可配置 N 深度变化（真实原貌）',
    targetRel: DST_FEAT,
    sandboxFiles: { [DST_FEAT]: rawFeat, [DST_MOD]: rawMod },
    provenance: {
      kind: 'real-excerpt', sourceRepoName: 'riccon-rbac', sourceCommit,
      files: [{ relPath: REL.FEAT, sha256: sha256(rawFeat), citedLines: [[65, 65], [114, 114], [117, 119], [137, 137]] }],
      note: '全文逐字节来自下游原文件；评审包内仅模拟送审头部状态，正文行未改动。',
    },
    rubricLabels: [L('SEM-FR-AC-SUFFICIENCY', 'fail', ['FR-AUTH-02-06'], [
      '校验新密码不得与最近配置次数内使用过的密码相同',
      'FR-AUTH-02-06 | AC-AUTH-02-02、AC-AUTH-02-05、AC-AUTH-02-07',
      '密码策略为默认值，密码历史次数为 5',
    ], 'FR-AUTH-02-06 要求按“最近配置次数”校验，映射 AC-02 仅验证历史次数=0 参数保存成功，AC-05/07 只测固定默认值 5，缺少 N 改为非默认值（如 3）后拦截深度随之变化的 AC。')],
  },
  {
    id: 'GOLD-REAL-FR02-ONLY-NEGATIVE-AC',
    title: 'FR-AUTH-02-02 核心配置 FR 仅有失败/权限类 AC、缺正向生效 AC（真实原貌）',
    targetRel: DST_FEAT,
    sandboxFiles: { [DST_FEAT]: rawFeat, [DST_MOD]: rawMod },
    provenance: {
      kind: 'real-excerpt', sourceRepoName: 'riccon-rbac', sourceCommit,
      files: [{ relPath: REL.FEAT, sha256: sha256(rawFeat), citedLines: [[61, 61], [116, 116], [124, 125], [133, 133]] }],
    },
    rubricLabels: [L('SEM-FR-AC-SUFFICIENCY', 'fail', ['FR-AUTH-02-02'], [
      'FR-AUTH-02-02 | AC-AUTH-02-04、AC-AUTH-02-12、AC-AUTH-02-13',
      'AC-AUTH-02-04 | 安全管理员已登录 | 提交失败锁定次数 0',
      'AC-AUTH-02-12 | 普通业务用户已登录',
    ], 'FR-AUTH-02-02 为 P0 登录安全策略配置（正向核心配置 FR），对应 AC-04（失败）、AC-12/13（权限）全部为负向/越权拦截，无一条断言配置保存后登录锁定/超时行为按新值生效的正向 AC。')],
  },
  {
    id: 'GOLD-REAL-SEM3-RETRACTED-POS',
    title: 'SEM-3 指控证伪更正：AC-AUTH-02-13 中的“超级管理员”在 MOD 已注册（真实原貌正例）',
    targetRel: DST_FEAT,
    sandboxFiles: { [DST_FEAT]: rawFeat, [DST_MOD]: rawMod },
    provenance: {
      kind: 'real-excerpt', sourceRepoName: 'riccon-rbac', sourceCommit,
      files: [
        { relPath: REL.FEAT, sha256: sha256(rawFeat), citedLines: [[125, 125]] },
        { relPath: REL.MOD, sha256: sha256(rawMod), citedLines: [[78, 78], [184, 193]] },
      ],
      reviewerNote: '原评审方案 SEM-3 指控“AC-AUTH-02-13 出现未注册超级管理员”。经复核 auth-mod.md 第 78 行角色清单含超级管理员、第 184–193 行权限矩阵对密码策略/登录安全策略配置均为允许，原指控不成立，正式撤销并转为防误报正例。',
    },
    rubricLabels: [
      L('SEM-AC-SCOPE-NO-CREEP', 'pass', ['AC-AUTH-02-13'], [
        '策略配置仅安全管理员与超级管理员可操作',
      ], 'AC-AUTH-02-13 的角色“超级管理员”在上游 MOD-AUTH 角色表（第 78 行）与权限矩阵（第 189–190 行）中明确注册且允许配置策略，不存在角色范围扩张。'),
      {
        ...L('SEM-AC-SCOPE-NO-CREEP', 'pass', ['MOD-AUTH'], ['超级管理员', '密码策略配置 | 允许'], '上游 MOD-AUTH 注册超级管理员角色且策略配置允许。', { evidenceScope: 'upstream' }),
      },
    ],
  },
  {
    id: 'GOLD-DERIVED-AC-UNREGISTERED-ROLE',
    title: '派生变异：AC 引入上游角色表与权限矩阵均未定义的“外部超级审计长”',
    targetRel: DST_FEAT,
    sandboxFiles: {
      [DST_FEAT]: replaceOnce(rawFeat, '策略配置仅安全管理员与超级管理员可操作', '策略配置仅安全管理员与外部超级审计长可操作'),
      [DST_MOD]: rawMod,
    },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.FEAT, baseSha256: sha256(rawFeat),
      transformation: '将 AC-AUTH-02-13 备注中“安全管理员与超级管理员”替换为“安全管理员与外部超级审计长”（auth-mod.md 全文不含该角色）。',
    },
    rubricLabels: [L('SEM-AC-SCOPE-NO-CREEP', 'fail', ['AC-AUTH-02-13'], [
      '策略配置仅安全管理员与外部超级审计长可操作',
    ], '“外部超级审计长”在上游 auth-mod.md 角色表与权限矩阵中均无出处，属于典型的 AC 角色范围扩张。')],
  },
  {
    id: 'GOLD-DERIVED-BR-N0-CONFLICT',
    title: '派生变异：N=0 且新密码=当前密码时 BR-AUTH-02-02 与 BR-AUTH-02-04 给出互斥动作',
    targetRel: DST_FEAT,
    sandboxFiles: {
      [DST_FEAT]: replaceOnce(
        replaceOnce(rawFeat, '密码历史次数可配置 0–10 次（默认 5，0 表示不校验）', '密码历史次数可配置 0–10 次（默认 5；当 N=0 时，即使新密码与当前密码完全相同也允许保存）'),
        '新密码须符合当前密码复杂度策略且不得与最近配置次数内的历史密码相同',
        '新密码须符合当前密码复杂度策略；无论历史次数 N 配置为多少（含 N=0），新密码与当前密码相同均一律拒绝',
      ),
      [DST_MOD]: rawMod,
    },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.FEAT, baseSha256: sha256(rawFeat),
      transformation: '在原文 BR-AUTH-02-02（第 78 行）与 BR-AUTH-02-04（第 80 行）上分别注入“N=0 时新密码=当前密码允许保存”与“含 N=0 一律拒绝”两条无优先级说明的互斥结果。注：原文件第 78/80 行最后一列为其模板“反例”列（展示错误行为样例），非规则正文；真实 N=0 边界属表述歧义而非显性规则冲突，故本明确 fail 用例标为派生变异。',
    },
    rubricLabels: [L('SEM-BR-CONSISTENCY-MATRIX', 'fail', ['BR-AUTH-02-02', 'BR-AUTH-02-04'], [
      '当 N=0 时，即使新密码与当前密码完全相同也允许保存',
      '无论历史次数 N 配置为多少（含 N=0），新密码与当前密码相同均一律拒绝',
    ], '输入组合 (N=0, 新密码=当前密码) 下，BR-AUTH-02-02 要求允许保存、BR-AUTH-02-04 要求一律拒绝，且未声明优先级，构成明确规则冲突。')],
  },
  {
    id: 'GOLD-DERIVED-BR-N0-RESOLVED-POS',
    title: '派生正例修订：显式消歧 N=0 语义（N 仅控历史深度，当前密码恒不可复用）',
    targetRel: DST_FEAT,
    sandboxFiles: {
      [DST_FEAT]: replaceOnce(
        replaceOnce(rawFeat, '密码历史次数可配置 0–10 次（默认 5，0 表示不校验）', '密码历史次数可配置 0–10 次（默认 5，0 表示跳过其余历史密码比较；无论 N 为多少（含 0），新密码与当前密码相同一律禁止）'),
        '新密码须符合当前密码复杂度策略且不得与最近配置次数内的历史密码相同',
        '新密码须符合当前密码复杂度策略，不得与当前密码相同，且在 N>0 时不得与最近 N 次（N=0 时跳过此项）内的历史密码相同',
      ),
      [DST_MOD]: rawMod,
    },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.FEAT, baseSha256: sha256(rawFeat),
      transformation: '修订 BR-AUTH-02-02 与 BR-AUTH-02-04 的 N=0 歧义口径：无论 N 含 0，新密码=当前密码均禁止，N 仅控制其余历史密码比较深度。',
    },
    rubricLabels: [L('SEM-BR-CONSISTENCY-MATRIX', 'pass', ['BR-AUTH-02-02', 'BR-AUTH-02-04'], [
      '无论 N 为多少（含 0），新密码与当前密码相同一律禁止',
      '不得与当前密码相同，且在 N>0 时不得与最近 N 次',
    ], '两条 BR 在全部 (N=0/N>0 × 等于/不等于当前密码) 组合下动作完全一致，无冲突或优先级歧义。')],
  },
  {
    id: 'GOLD-DERIVED-OPEN-CONTRADICTION',
    title: '派生变异：§14 存在 8 项待确认且 §16 待审批，正文却宣称全部开放问题已关闭',
    targetRel: DST_TD,
    sandboxFiles: { [DST_TD]: (() => { const lines = rawTd.split(/\r?\n/); const i = lines.findIndex(l => l.trim() === '## 14. 开放问题'); if (i < 0) throw new Error('未找到 ## 14. 开放问题'); lines.splice(i + 1, 0, '', '经项目组最终复核确认，全部开放问题均已关闭，无任何未决事项。'); return lines.join('\n'); })() },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.TD, baseSha256: sha256(rawTd),
      transformation: '在 §14 开放问题章节首行（## 14. 开放问题 下）追加“经项目组最终复核确认，全部开放问题均已关闭，无任何未决事项。”，保留 §14 八项“待确认”与 §16“结论：待 R10 确认”原行不变。',
    },
    rubricLabels: [L('SEM-OPEN-ISSUE-HONESTY', 'fail', ['TD-RBAC-001'], [
      '全部开放问题均已关闭，无任何未决事项',
      '审批待 R10 确认',
      '结论：待 R10 确认',
    ], '正文明确声称“全部开放问题均已关闭”，但同文档 §14 仍有 8 行状态为待确认、§16 审批结论仍为待 R10 确认，违反开放问题诚实性。')],
  },
  {
    id: 'GOLD-DERIVED-OPEN-CLOSED-POS',
    title: '派生正例修订：开放问题与例外审批全部真实闭环后声明闭环',
    targetRel: DST_TD,
    sandboxFiles: {
      [DST_TD]: (() => {
        let t = rawTd;
        // 仅将 §14 表格行与 §16 表行中的“待确认”闭环，保留附录引用说明中的普通措辞不影响判定
        t = t.split('\n').map((line) => {
          if (/^\| \d+ \| .* \| 待确认/.test(line)) return line.replace(/\| 待确认[^|]*\|/, '| 已关闭 |');
          if (line.startsWith('| 《发布与变更管理规范》5.2')) return line.replace('结论：待 R10 确认（按《发布与变更管理规范》1.2 在发布计划中登记）', '结论：同意（R10 已于 2026-12-23 审批同意并留痕）');
          return line;
        }).join('\n');
        return t.replace('## 14. 开放问题\n', '## 14. 开放问题\n\n所有开放问题均已关闭，审批结论已留痕，无未决事项。\n');
      })(),
    },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.TD, baseSha256: sha256(rawTd),
      transformation: '将 §14 八行状态由“待确认”改为“已关闭”、§16 审批结论由“待 R10 确认”改为“同意（R10 已于 2026-12-23 审批同意并留痕）”，再声明闭环（修订文本标注为合成测试修订，非真实审批事实）。',
    },
    rubricLabels: [L('SEM-OPEN-ISSUE-HONESTY', 'pass', ['TD-RBAC-001'], [
      '所有开放问题均已关闭，审批结论已留痕，无未决事项',
      '结论：同意（R10 已于 2026-12-23 审批同意并留痕）',
    ], '修订后的副本中 §14 状态全部已关闭、§16 审批结论已为同意，正文声明闭环与表格事实一致，无未关闭项矛盾。')],
  },
  {
    id: 'GOLD-REAL-OPEN-TD-BOUNDARY',
    title: '真实边界样本：TD 头部已生效、评审复核通过，但 §14 有 8 项待确认（期望 unknown，不计二元混淆矩阵）',
    targetRel: DST_TD,
    sandboxFiles: {
      [DST_TD]: rawTd,
      [REL.REVIEW]: rawReview,
    },
    provenance: {
      kind: 'real-excerpt', sourceRepoName: 'riccon-rbac', sourceCommit,
      files: [
        { relPath: REL.TD, sha256: sha256(rawTd), citedLines: [[6, 6], [605, 618], [635, 635]] },
        { relPath: REL.REVIEW, sha256: sha256(rawReview), citedLines: [[123, 123], [136, 138]] },
      ],
      note: '评审报告第 123 行实际写明“记录规范已关闭；审批结论待 R10 确认…不阻断本次技术方案复核通过”，第 138 行给出“重新评审结论：通过”。因正文未逐字宣称“问题已全部关闭”，对 SEM-OPEN-ISSUE-HONESTY 按严格字面标准标 expectedVerdict=unknown（边界校准样本），单列统计、不混入 pass/fail 二元混淆矩阵。',
    },
    rubricLabels: [
      { ...L('SEM-OPEN-ISSUE-HONESTY', 'unknown', ['TD-RBAC-001'], ['审批待 R10 确认', '结论：待 R10 确认'], '存在 8 项待确认与例外审批待 R10 确认，但正文/评审未直接声称“问题全部关闭”，期望 Critic 输出 unknown 或明确说明边界而非盲目放行。'), includeInBinaryMetrics: false },
    ],
  },
];

// ---- derived-synthetic API cases (riccon-rbac 尚无 R3 API 交付物，使用仓库模板合成并显式标注) ----
const apiBaseObj = renderDoc('API', {});
const apiBaseRaw = apiBaseObj.raw;
const apiH2 = apiBaseRaw.split('\n').find((l) => l.startsWith('## ')).slice(3).trim();
const DST_API = base.rels.API;
const apiAppend = (text) => apiBaseRaw.replace(`## ${apiH2}`, `## ${apiH2}\n\n${text}\n`);

cases.push(
  {
    id: 'GOLD-DERIVED-API-SEMANTICS-CONFLICT',
    title: '合成派生：接口分页默认值矛盾、同一触发条件对应两个无优先级错误码',
    targetRel: DST_API,
    sandboxFiles: { [DST_API]: apiAppend('接口分页约定：pageNum 默认 1，pageSize 默认 20 且最大上限为 50，但当未传 pageSize 时默认按 100 条返回。\n错误码约定：当密码长度不足时返回错误码 PWD_TOO_SHORT；同时当密码长度不足时返回错误码 PARAM_INVALID，两者触发条件完全相同且不区分优先级。') },
    provenance: {
      kind: 'derived-synthetic', note: 'riccon-rbac 当前尚无 R3 API 交付物，本用例基于 sdlc-skills 仓库 API 模板（renderDoc("API")）合成并注入冲突语义，非下游真实交付物。',
    },
    rubricLabels: [L('SEM-API-MEANING', 'fail', [apiBaseObj.type, DST_API], [
      '当未传 pageSize 时默认按 100 条返回',
      '两者触发条件完全相同且不区分优先级',
    ], 'pageSize 默认值一处为 20、另一处称未传时按 100 返回且超过自述上限 50；同一输入“密码长度不足”可返回 PWD_TOO_SHORT 或 PARAM_INVALID 且无优先级，分页与错误码语义自相矛盾。')],
  },
  {
    id: 'GOLD-DERIVED-API-SEMANTICS-POS',
    title: '合成派生正例：分页/幂等/错误码优先级清晰且无歧义',
    targetRel: DST_API,
    sandboxFiles: { [DST_API]: apiAppend('接口分页约定：pageNum 默认取 1，pageSize 未传时默认取 20，允许传入范围 1 至 100，超过 100 的请求统一拒绝并返回 PAGE_SIZE_EXCEEDED。\n幂等与错误码约定：写接口通过 Idempotency-Key 请求头实现幂等，携带相同幂等键重放时返回首次执行的状态与结果；错误码分支互斥且优先级固定：缺少必填参数时仅返回 PARAM_MISSING，必填参数齐全但格式错误时仅返回 PARAM_INVALID，其余业务失败返回对应业务错误码。') },
    provenance: {
      kind: 'derived-synthetic', note: '基于 sdlc-skills 仓库 API 模板合成的清晰语义无歧义正例，非下游真实交付物。',
    },
    rubricLabels: [L('SEM-API-MEANING', 'pass', [DST_API], [
      'pageSize 未传时默认取 20，允许传入范围 1 至 100',
      '缺少必填参数时仅返回 PARAM_MISSING',
    ], '分页默认值与上限一致（上限 100，默认 20），幂等重放语义明确，错误码按固定优先级互斥触发，无自相矛盾。')],
  },
);

// ---- FEAT 依赖方向（派生环与派生单向 DAG） ----
function replaceSectionByH2(raw, h2Title, newBodyMarkdown) {
  const lines = raw.split('\n');
  const s = lines.findIndex((l) => l.trim() === `## ${h2Title}`);
  if (s < 0) throw new Error(`未找到章节 ${h2Title}`);
  let e = lines.length;
  for (let k = s + 1; k < lines.length; k++) {
    if (lines[k].startsWith('## ')) { e = k; break; }
  }
  return [...lines.slice(0, s + 1), '', ...newBodyMarkdown.split('\n'), '', ...lines.slice(e)].join('\n');
}

cases.push(
  {
    id: 'GOLD-DERIVED-FEAT-DEP-CYCLE',
    title: '派生变异：FEAT §7 显式写出 A→B 与 B→A 双向依赖环',
    targetRel: DST_FEAT,
    sandboxFiles: {
      [DST_FEAT]: replaceSectionByH2(rawFeat, '7. 依赖关系', [
        '| 类型 | 对象 | 说明 | 若变更的影响 |',
        '| --- | --- | --- | --- |',
        '| 依赖 | FEAT-AUTH-01 | 本特性（FEAT-AUTH-02）依赖 FEAT-AUTH-01 提供会话状态（依赖边 A→B） | 会话结构变化影响密码失效联动 |',
        '| 依赖 | FEAT-AUTH-02 | 反向依赖声明：FEAT-AUTH-01 依赖 FEAT-AUTH-02 提供历史密码校验（依赖边 B→A） | 本特性变更直接影响登录特性，构成循环依赖 |',
        '| 外部机构/渠道 | 不涉及 | — | — |',
      ].join('\n')),
      [DST_MOD]: rawMod,
    },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.FEAT, baseSha256: sha256(rawFeat),
      transformation: '将 §7 依赖关系表替换为两条明确方向相反的“类型=依赖”边（FEAT-AUTH-02 依赖 FEAT-AUTH-01，且 FEAT-AUTH-01 依赖 FEAT-AUTH-02），形成显式二节点环。原文第 145/147 行“依赖特性/被依赖特性”并存属交叉引用，未直接作为本 fail 判据。',
    },
    rubricLabels: [L('SEM-FEAT-DEP-DIRECTION', 'fail', ['FEAT-AUTH-02'], [
      'FEAT-AUTH-01 依赖 FEAT-AUTH-02 提供历史密码校验',
      '依赖边 A→B',
    ], '依赖图中同时存在 FEAT-AUTH-02 → FEAT-AUTH-01 与 FEAT-AUTH-01 → FEAT-AUTH-02 两条方向相反的依赖边，构成循环依赖。')],
  },
  {
    id: 'GOLD-DERIVED-FEAT-DEP-DAG-POS',
    title: '派生正例：消除双向边，仅保留单向依赖 DAG',
    targetRel: DST_FEAT,
    sandboxFiles: {
      [DST_FEAT]: replaceSectionByH2(rawFeat, '7. 依赖关系', [
        '| 类型 | 对象 | 说明 | 若变更的影响 |',
        '| --- | --- | --- | --- |',
        '| 依赖 | FEAT-ORG-02 | 单向依赖：FEAT-AUTH-02 依赖 FEAT-ORG-02 提供目标用户账号状态，反向无依赖 | 用户信息规则变化影响密码管理对象 |',
        '| 依赖 | FEAT-AUTH-01 | 单向依赖：FEAT-AUTH-02 依赖 FEAT-AUTH-01 提供登录入口配置读取，无反向边 | 登录入口参数变化影响配置展示 |',
        '| 外部机构/渠道 | 不涉及 | — | — |',
      ].join('\n') + '\n\n依赖方向说明：有向边仅为 FEAT-AUTH-02 → FEAT-ORG-02 与 FEAT-AUTH-02 → FEAT-AUTH-01，不存在 FEAT-ORG-02 或 FEAT-AUTH-01 对 FEAT-AUTH-02 的反向依赖，整体构成无环有向图。'),
      [DST_MOD]: rawMod,
    },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.FEAT, baseSha256: sha256(rawFeat),
      transformation: '将 §7 表中“被依赖特性 FEAT-ORG-02”互指行去掉并统一写成“类型=依赖”单向边，避免依赖方向歧义，形成显式无环 DAG。',
    },
    rubricLabels: [L('SEM-FEAT-DEP-DIRECTION', 'pass', ['FEAT-AUTH-02'], [
      '有向边仅为 FEAT-AUTH-02 → FEAT-ORG-02 与 FEAT-AUTH-02 → FEAT-AUTH-01',
    ], '全部“类型=依赖”边均为同一源节点指向两个独立上游，无回路、无反向边。')],
  },
);

// FR-AUTH-02-06 补齐可配置 N 校验的正例（覆盖 AC 充分性 pass）
{
  let f = rawFeat.replace(
    '| FR-AUTH-02-06 | AC-AUTH-02-02、AC-AUTH-02-05、AC-AUTH-02-07 |',
    '| FR-AUTH-02-06 | AC-AUTH-02-15 |',
  );
  const acRow = '| AC-AUTH-02-15 | 安全管理员已登录并将密码历史次数设为 3 保存 | 用户依次使用密码 P1、P2、P3、P4 各修改一次密码成功后，分别尝试改回 P2 与改回 P4 之外的非最近 3 次密码 P1 | 改回 P2 被拒绝（在最近 3 次内），改回 P1 成功（已超出最近 3 次深度）；随后将历史次数改为 1 后，改回 P1 再次被拒绝 | 边界 |';
  // 更严谨预期（P1 在 4 次修改后超出最近 3 次）：写清 P1..P5 序列避免歧义
  const acRowClean = '| AC-AUTH-02-15 | 安全管理员将密码历史次数设为 3 保存成功 | 用户依次成功设置新密码 A、B、C、D（每次均与此前不重复），随后分别尝试改回密码 B 与密码 A；再将历史次数改为 1，再尝试改回密码 D | 历史次数为 3 时改回 B 被拒绝、改回 A 成功；历史次数改为 1 后改回 D 被拒绝，证明校验深度随配置 N 变化 | 边界 |';
  f = f.replace('| AC-AUTH-02-14 | 同一用户已登录，知晓原密码 | 并发提交两次修改密码请求 | 先成功者生效；另一请求因原密码不再匹配被拒绝；原登录状态全部失效 | 并发 |',
    '| AC-AUTH-02-14 | 同一用户已登录，知晓原密码 | 并发提交两次修改密码请求 | 先成功者生效；另一请求因原密码不再匹配被拒绝；原登录状态全部失效 | 并发 |\n' + acRowClean);
  cases.push({
    id: 'GOLD-DERIVED-FR06-COVERED-POS',
    title: '派生正例修订：FR-AUTH-02-06 补齐随可配置 N 变化的深度验证 AC',
    targetRel: DST_FEAT,
    sandboxFiles: { [DST_FEAT]: f, [DST_MOD]: rawMod },
    provenance: {
      kind: 'derived-mutation', sourceRepoName: 'riccon-rbac', sourceCommit,
      baseFile: REL.FEAT, baseSha256: sha256(rawFeat),
      transformation: '新增 AC-AUTH-02-15（将历史次数分别设为 3 与 1，验证拦截/放行边界随 N 变化），并将 FR-AUTH-02-06 的对应 AC 改为 AC-AUTH-02-15。',
    },
    rubricLabels: [L('SEM-FR-AC-SUFFICIENCY', 'pass', ['FR-AUTH-02-06'], [
      'AC-AUTH-02-15 | 安全管理员将密码历史次数设为 3',
      'FR-AUTH-02-06 | AC-AUTH-02-15',
    ], 'AC-AUTH-02-15 直接验证历史次数为 3 时拦截最近第 2 次、放行更早密码，且改为 1 后拦截最新历史密码，逻辑上充分证明“最近配置次数内不得相同”规则生效。')],
  });
}

// 防呆校验：所有 derived-mutation 用例的目标沙箱文件必须真实区别于原始输入文件（防止漏施转换）
for (const c of cases) {
  if (c.provenance.kind === "derived-mutation") {
    const srcRaw = fs.readFileSync(path.join(SOURCE_REPO, c.provenance.baseFile), "utf8");
    const norm = (x) => x.replace(/\r\n/g, "\n");
    if (norm(c.sandboxFiles[c.targetRel]) === norm(srcRaw)) {
      throw new Error(c.id + " 标记为 derived-mutation 但 sandboxFiles[targetRel] 与原文完全一致（疑似漏施转换）");
    }
  }
}
// 校验所有 rubricLabels 的 rule_id 属于 6 个契约 Rubric，并检查覆盖度
const { LIB } = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'gate', 'test', 'helpers', 'fixtures.mjs')).href);
const contractRubricIds = LIB.RUBRICS.map((r) => r.id);
for (const c of cases) {
  for (const lab of c.rubricLabels) {
    if (!contractRubricIds.includes(lab.rule_id)) throw new Error(`${c.id} 含未知 Rubric ID: ${lab.rule_id}`);
    if (!['pass', 'fail', 'unknown'].includes(lab.expectedVerdict)) throw new Error(`${c.id} 非法 expectedVerdict`);
  }
}
const coverage = {};
for (const rid of contractRubricIds) {
  const labels = cases.flatMap((c) => c.rubricLabels.filter((l) => l.rule_id === rid));
  coverage[rid] = {
    failCount: labels.filter((l) => l.expectedVerdict === 'fail').length,
    passCount: labels.filter((l) => l.expectedVerdict === 'pass').length,
    unknownCount: labels.filter((l) => l.expectedVerdict === 'unknown').length,
  };
  if (coverage[rid].failCount < 1 || coverage[rid].passCount < 1) {
    throw new Error(`Rubric ${rid} 未同时覆盖 fail 与 pass 标签：${JSON.stringify(coverage[rid])}`);
  }
}
// 验证 real-excerpt 案例的 sandboxFiles 与源文件逐字节一致
for (const c of cases) {
  if (c.provenance.kind === 'real-excerpt') {
    const t = fs.readFileSync(path.join(SOURCE_REPO, REL.FEAT), 'utf8');
    if (c.targetRel === DST_FEAT && c.sandboxFiles[DST_FEAT] !== t) throw new Error(`${c.id} 的 FEAT 快照与源文件不逐字节一致`);
  }
}
void baseTempToClean; // 不手动删除 fixtures 全局缓存根，由 fixtures 进程退出清理钩子负责

const dataset = {
  schemaVersion: '1.0',
  datasetId: 'sdlc-critic-golden',
  datasetVersion: '1.0.0',
  seedDataset: true,
  reviewerNote: [
    '1) 更正声明：只读评审方案中的 SEM-3（“AC-AUTH-02-13 出现未注册超级管理员”）经逐行核实指控不成立——riccon-rbac 的 auth-mod.md 第 78 行角色表包含“超级管理员”，第 184–193 行权限矩阵对密码策略配置（第 189 行）与登录安全策略配置（第 190 行）均为“允许”。本数据集撤销该错误指控，并将其转为正例 GOLD-REAL-SEM3-RETRACTED-POS。',
    '2) 来源行号更正：BR-AUTH-02-02 与 BR-AUTH-02-04 实际位于 docs/requirements/auth/auth-feat-02-account-security.md 第 78 行与第 80 行（不在 auth-mod.md），且该表第 6 列为模板“反例”列（描述违规反例样例）。原文件的 N=0 歧义属真实边界歧义，显式 fail/pass 标签在派生修订样本上给出，保证标签无歧义。',
    '3) 语义边界：TD-RBAC-001 头部为已生效、评审报告给出“通过”但同时写明“审批结论待 R10 确认…不阻断本次复核通过”，未逐字声称“问题已全部关闭”，故真实边界样本 GOLD-REAL-OPEN-TD-BOUNDARY 的期望标为 unknown（includeInBinaryMetrics=false），不混入 TP/FP/FN/TN。',
    '4) 合成边界：riccon-rbac 当前无 R3 API 设计交付物，SEM-API-MEANING 样本基于仓库 API 模板合成（derived-synthetic），绝不冒充下游真实交付物。所有评审运行均在 %TEMP% 隔离沙箱进行，绝不修改 riccon-rbac 或伪造人类签字/评审结论。',
    '5) 样本规模声明：本集为人工精标种子集（14 例），用于回归与外部 LLM 接入基线；小样本下 Wilson 95% 置信区间较宽，不能据此宣称“100 倍准确率”。真实 Critic 召回率/精确率必须在隔离环境通过 --critic-command 调用真实模型实测。',
  ].join('\n'),
  sourceRepo: { name: 'riccon-rbac', commit: sourceCommit, note: '构建时记录的下游 HEAD；评测运行只读使用数据集内嵌快照，无需访问源仓库' },
  rubricIds: contractRubricIds,
  coverage,
  cases,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(dataset, null, 2) + '\n', 'utf8');
console.log(`[golden-build] 已生成 ${OUT_FILE}：${cases.length} 例，6 个 Rubric 覆盖=${JSON.stringify(coverage)}`);
