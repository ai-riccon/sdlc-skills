#!/usr/bin/env node
/**
 * 推广/试点效果证据门（v2.1.6，诚实门禁）：
 * 仓库只能提供采集工具与验证逻辑，不能伪造真实证据。本脚本只校验
 * evals/pilot-evidence/ 下 7 项真实证据文件的结构、门槛与版本一致性：
 *   real_0to1_pilot / measured_rework_baseline / real_human_readability_pilot /
 *   agent_adapter_acceptance / ci_audit_anchor / org_readiness / semantic_quality_sample
 *
 * 用法：node scripts/check-promotion-evidence.mjs [--evidence-dir <dir>] [--json] [--require] [--help]
 * 退出码：默认 0（仅报告状态）；--require 且未全部满足时 1；参数/环境错误 2。
 * 说明：本门禁验证的是“证据文件已按规范采集并达标”，不能独立证明文件内容真实；
 * 推广决策前须由 R10 与独立评审人抽查原始记录/CI 产物。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  return [
    '用法：node scripts/check-promotion-evidence.mjs [选项]',
    '  --evidence-dir <dir>   证据目录（默认 evals/pilot-evidence）',
    '  --json                 仅 stdout 输出 JSON',
    '  --require              要求 7 项证据全部满足，否则 exit 1（推广前置门）',
    '  --help                 显示帮助',
    '所需证据文件与字段规范见 docs/user-guide/pilot-evidence-archive.md',
  ].join('\n');
}

function parseArgs(argv) {
  const out = { evidenceDir: path.join(ROOT, 'evals', 'pilot-evidence'), json: false, require: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--evidence-dir') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error('--evidence-dir 需要目录路径');
      out.evidenceDir = path.resolve(process.cwd(), v);
    } else if (a === '--json') out.json = true;
    else if (a === '--require') out.require = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return out;
}

let opts;
try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
  console.error(`[promotion-evidence] ${e.message}\n${usage()}`);
  process.exit(2);
}
if (opts.help) { console.log(usage()); process.exit(0); }

const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'meta.json'), 'utf8'));
const packVersion = String(meta.packVersion);
const isNonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const isPlaceholder = (v) => typeof v === 'string' && /待填|示例项目|示例工具|placeholder|<[^>]+>/i.test(v);
const isDate = (v) => typeof v === 'string' && v.trim().length >= 10 && !Number.isNaN(Date.parse(v));
const versionOk = (d, errs) => {
  if (String(d.pack_version || '') !== packVersion) errs.push(`pack_version=${d.pack_version || '(空)'} 必须等于当前 ${packVersion}（代码变更后需按新版本重跑证据采集）`);
};
const requireStrings = (d, fields, errs) => {
  for (const f of fields) {
    if (!isNonEmpty(d[f])) errs.push(`缺少非空字段 ${f}`);
    else if (isPlaceholder(d[f])) errs.push(`字段 ${f} 仍是占位值`);
  }
};

const ITEMS = [
  {
    id: 'real_0to1_pilot',
    file: 'real-pilot-0to1.json',
    title: '真实 0→1 试点项目报告',
    validate(d, errs) {
      if (d.kind !== 'real-pilot-0to1') errs.push('kind 必须为 real-pilot-0to1');
      if (d.is_real_project !== true) errs.push('is_real_project 必须为 true（合成/模拟项目不得充当真实试点）');
      requireStrings(d, ['project_name', 'executed_at', 'owner', 'result_summary'], errs);
      if (isNonEmpty(d.executed_at) && !isDate(d.executed_at)) errs.push('executed_at 必须是 ISO 日期/时间字符串');
      versionOk(d, errs);
      const stages = Array.isArray(d.stages_covered) ? d.stages_covered.map(String) : [];
      const missing = ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'].filter((g) => !stages.includes(g));
      if (missing.length) errs.push(`stages_covered 缺少阶段：${missing.join(', ')}`);
      if (!Array.isArray(d.evidence_links) || d.evidence_links.length === 0 || !d.evidence_links.every(isNonEmpty)) {
        errs.push('evidence_links 必须为非空字符串数组（JUnit/评审/交付/CI 产物路径或链接）');
      }
    },
  },
  {
    id: 'measured_rework_baseline',
    file: 'rework-baseline-measured.json',
    title: 'measured 返工基线（冻结）',
    validate(d, errs) {
      if (d.source !== 'measured') errs.push('source 必须为 measured（simulated/synthetic 不算实测）');
      if (d.is_real_org_baseline !== true) errs.push('is_real_org_baseline 必须为 true');
      if (d.frozen !== true) errs.push('frozen 必须为 true（基线已冻结，防追溯改数）');
      requireStrings(d, ['generated_at', 'frozen_at', 'frozen_by'], errs);
      versionOk(d, errs);
      const windowDays = Number(d.window_days || 0);
      const releases = Number(d.releases || 0);
      if (!(windowDays >= 28 || releases >= 2)) errs.push('观测窗口须满足 window_days >= 28 或 releases >= 2');
    },
  },
  {
    id: 'real_human_readability_pilot',
    file: 'readability-pilot-real.json',
    title: '真实人类可读性试点',
    validate(d, errs) {
      if (d.is_real_human_pilot !== true) errs.push('is_real_human_pilot 必须为 true（模拟读者不算真人试点）');
      if (Number(d.documents || 0) < 30) errs.push('documents 必须 >= 30');
      if (Number(d.readers_per_document || 0) < 3) errs.push('readers_per_document 必须 >= 3');
      if (!(Number(d.question_accuracy) >= 0.95)) errs.push('question_accuracy 必须 >= 0.95');
      if (!(Number(d.reading_time_reduction) >= 0.3)) errs.push('reading_time_reduction 必须 >= 0.3');
      requireStrings(d, ['generated_at', 'conducted_by'], errs);
      versionOk(d, errs);
    },
  },
  {
    id: 'agent_adapter_acceptance',
    file: 'adapter-acceptance.json',
    title: '第三方 Agent 工具 adapter 实机验收',
    validate(d, errs) {
      requireStrings(d, ['tool', 'accepted_at', 'accepted_by', 'evidence_path'], errs);
      if (d.verified !== true) errs.push('verified 必须为 true');
      versionOk(d, errs);
      const caps = d.capabilities || {};
      const missing = ['subagent_dispatch', 'fresh_context', 'read_only_sandbox', 'separate_workspace', 'verifiable_session_id'].filter((k) => caps[k] !== true);
      if (missing.length) errs.push(`capabilities 必须全部为 true，缺少：${missing.join(', ')}`);
    },
  },
  {
    id: 'ci_audit_anchor',
    file: 'ci-audit-anchor.json',
    title: 'CI 外部审计锚点落地记录',
    validate(d, errs) {
      if (d.mode !== 'external') errs.push('mode 必须为 external（not_configured 豁免不算已落地）');
      if (d.anchor_location_outside_repo !== true) errs.push('anchor_location_outside_repo 必须为 true');
      if (d.verified !== true) errs.push('verified 必须为 true');
      requireStrings(d, ['provider', 'anchor_location', 'pushed_at', 'evidence_path'], errs);
      versionOk(d, errs);
    },
  },
  {
    id: 'org_readiness',
    file: 'org-readiness.json',
    title: '组织就绪自检（check-pilot-readiness）',
    validate(d, errs) {
      if (d.schema_version !== 'pilot-readiness/v1') errs.push('schema_version 必须为 pilot-readiness/v1（由 scripts/check-pilot-readiness.mjs --out 生成）');
      if (d.ok !== true) errs.push('ok 必须为 true');
      versionOk(d, errs);
      const s = d.summary || {};
      if (s.strict !== true) errs.push('summary.strict 必须为 true');
      if (s.audit_anchor !== 'external') errs.push('summary.audit_anchor 必须为 external（推广试点需外部锚点）');
      if (Number(s.r10_active_humans || 0) < 2) errs.push('summary.r10_active_humans 必须 >= 2（ITER 非作者签发）');
      if (!Array.isArray(s.roles_missing) || s.roles_missing.length !== 0) errs.push('summary.roles_missing 必须为空（R1–R10 均有活跃真人）');
      if (Number(s.signable_doc_types || 0) < 1) errs.push('summary.signable_doc_types 必须 >= 1');
    },
  },
  {
    id: 'semantic_quality_sample',
    file: 'semantic-quality-sample.json',
    title: '语义质量人工抽样复核（防“门禁绿但语义空洞”）',
    validate(d, errs) {
      if (d.is_real_human_sample !== true) errs.push('is_real_human_sample 必须为 true');
      if (Number(d.sampled_documents || 0) < 5) errs.push('sampled_documents 必须 >= 5');
      if (Number(d.independent_reviewers || 0) < 2) errs.push('independent_reviewers 必须 >= 2');
      if (d.non_author_reviews !== true) errs.push('non_author_reviews 必须为 true');
      if (!Number.isFinite(Number(d.false_pass_count)) || Number(d.false_pass_count) < 0) errs.push('false_pass_count 必须为非负整数（门禁通过但抽样认定语义不达标的文档数）');
      if (!Number.isFinite(Number(d.escaped_defect_count)) || Number(d.escaped_defect_count) < 0) errs.push('escaped_defect_count 必须为非负整数（下游逃逸缺陷数）');
      requireStrings(d, ['generated_at', 'reviewed_by', 'conclusion', 'sample_method'], errs);
      versionOk(d, errs);
    },
  },
];

const results = ITEMS.map((item) => {
  const abs = path.join(opts.evidenceDir, item.file);
  if (!fs.existsSync(abs)) return { id: item.id, file: item.file, title: item.title, status: 'missing', reasons: [`缺少证据文件 ${path.relative(ROOT, abs).replace(/\\/g, '/')}`] };
  let doc;
  try { doc = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) {
    return { id: item.id, file: item.file, title: item.title, status: 'invalid', reasons: [`JSON 解析失败：${e.message}`] };
  }
  const errs = [];
  try { item.validate(doc || {}, errs); } catch (e) { errs.push(`校验异常：${e.message}`); }
  return { id: item.id, file: item.file, title: item.title, status: errs.length ? 'invalid' : 'satisfied', reasons: errs };
});

const satisfied = results.filter((r) => r.status === 'satisfied').map((r) => r.id);
const missing = results.filter((r) => r.status === 'missing').map((r) => r.id);
const invalid = results.filter((r) => r.status === 'invalid').map((r) => r.id);
const ready = results.length > 0 && satisfied.length === results.length;
const report = {
  schema_version: 'promotion-evidence/v1',
  check: 'scripts/check-promotion-evidence.mjs',
  pack_version: packVersion,
  generated_at: new Date().toISOString(),
  evidence_dir: opts.evidenceDir,
  ready,
  satisfied,
  missing,
  invalid,
  summary: { total: results.length, satisfied: satisfied.length, missing: missing.length, invalid: invalid.length },
  items: results,
  honesty_notice: '本脚本仅校验证据文件的存在性、结构、门槛与版本；不能独立证明文件内容真实。推广决策前须由 R10/独立评审人抽查原始记录、CI 产物与样本。',
  message: ready
    ? `推广证据齐备 ${satisfied.length}/${results.length}（仍须人工抽查真实性）`
    : `推广证据未齐备：${satisfied.length}/${results.length} 满足，missing=${missing.length}，invalid=${invalid.length}；禁止宣称已具备推广证据`,
};

if (opts.json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  console.log(`[promotion-evidence] ${report.message}`);
  for (const r of results) {
    console.log(`  [${r.status.toUpperCase()}] ${r.id} (${r.file})${r.reasons.length ? ' — ' + r.reasons.join('；') : ''}`);
  }
}
process.exit(opts.require && !ready ? 1 : 0);
