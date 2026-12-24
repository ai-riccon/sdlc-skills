#!/usr/bin/env node
/**
 * 隔离 Critic Golden 评测执行器（evals/run-golden-eval.mjs）
 *
 * 两种模式（诚实区分，绝不混报）：
 * 1) 默认离线确定性模式（不传 --critic-command）：
 *    - evalMode = 'deterministic-oracle'，isRealLlmRecall = false。
 *    - 验证 buildReviewPack 在隔离沙箱上 全部成功、review_mode=independent、rubric_set 与契约 6 个 Rubric 一致、
 *      upstream_slices 非空、target_content_sha256 格式合法且对正文篡改敏感、target/upstream 双侧 critic-exclude 金丝雀零泄露、
 *      以及每个标签声明的 evidenceSnippets 在声明作用域（target 或 upstream）内 100% 可观测。
 *    - 不输出伪造的 TP/FP/FN/TN 或“LLM 召回率”。
 * 2) 真实模型模式（--critic-command "<外部命令>"）：
 *    - evalMode = 'live-llm'。通过子进程 stdin 传入隔离评审 JSON（rubric_set + 去自辩目标全文 + 上游切片 + 机器门禁报告 + critic_rules），
 *      子进程向 stdout 输出 JSON（{ items: [{ rule_id, subject_id, verdict, ... }], verdict_summary?: ... }）。
 *    - 对每个 (case, rubricLabel) 槽位，从该 rule_id 的 items 推导 Rubric 级判定：任一 fail→'fail'；否则任一 unknown/missing→'unknown'（阻断语义）；
 *      否则有 pass items→'pass'。
 *    - 二元混淆矩阵只统计 expectedVerdict∈{pass,fail} 且 includeInBinaryMetrics!==false 的槽位；正类定义“存在缺陷（expectedVerdict='fail'）”，
 *      检出标准 Critic 该 Rubric 判定为 'fail'（与 review-submit 阻断边界一致：unknown 亦阻断，故同时报告含 unknown 阻断口径的召回率）。
 *    - 输出 TP/FP/FN/TN、precision、recall、F1、specificity、accuracy、Wilson 95% 置信区间（LIB.wilsonInterval）、6 Rubric 宏平均召回与分 Rubric 召回，
 *      以及 expectedVerdict='unknown' 边界槽位的 Critic 判定分布（单列，不混入混淆矩阵）。
 *
 * 退出码：0 = 评测正常完成且满足门槛（离线模式要求全部结构与可观测性断言通过；live 模式默认仅要求调用无失败，若传 --min-recall <0..1> 则额外要求 strictFailRecall>=门槛）；1 = 断言失败或未达 --min-recall；2 = 参数/环境/调用错误。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(EVALS_DIR, '..');
const require = createRequire(path.join(REPO_ROOT, 'tools', 'gate', 'package.json'));
const LIB = require(path.join(REPO_ROOT, 'tools', 'gate', 'dist', 'sdlc-lib.cjs'));
const { getUnitBase } = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'gate', 'test', 'helpers', 'fixtures.mjs')).href);

function parseArgs(argv) {
  const out = {
    criticCommand: null,
    criticTimeoutMs: 120000,
    out: path.join(EVALS_DIR, 'reports', 'golden-eval-report.json'),
    minRecall: null,
    dataset: path.join(EVALS_DIR, 'golden', 'critic-golden-v1.json'),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--critic-command') out.criticCommand = argv[++i];
    else if (a === '--critic-timeout-ms') out.criticTimeoutMs = Number(argv[++i]);
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--min-recall') out.minRecall = Number(argv[++i]);
    else if (a === '--dataset') out.dataset = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log('用法：node evals/run-golden-eval.mjs [--critic-command "<cmd>"] [--critic-timeout-ms ms] [--out <path>] [--min-recall 0..1] [--dataset <path>]');
      process.exit(0);
    } else {
      console.error(`未知参数：${a}`);
      process.exit(2);
    }
  }
  out.out = path.isAbsolute(out.out) ? out.out : path.resolve(REPO_ROOT, out.out);
  out.dataset = path.isAbsolute(out.dataset) ? out.dataset : path.resolve(REPO_ROOT, out.dataset);
  return out;
}

function writeFileEnsured(abs, content) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function extractJsonObject(text) {
  const s = String(text || '').trim();
  if (!s) throw new Error('Critic stdout 为空');
  try { return JSON.parse(s); } catch { /* fallback to fenced / substring */ }
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    try { return JSON.parse(fence[1].trim()); } catch { /* continue */ }
  }
  const first = s.indexOf('{');
  if (first < 0) throw new Error('Critic stdout 中未找到 JSON 对象');
  let depth = 0, inStr = false, esc = false;
  for (let i = first; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return JSON.parse(s.slice(first, i + 1));
    }
  }
  throw new Error('Critic stdout JSON 大括号不闭合');
}

function deriveRubricVerdict(criticObj, ruleId) {
  const items = Array.isArray(criticObj?.items) ? criticObj.items.filter((x) => x && x.rule_id === ruleId) : [];
  if (items.some((x) => x.verdict === 'fail')) return 'fail';
  if (items.length === 0 || items.some((x) => x.verdict === 'unknown' || (x.verdict !== 'pass' && x.verdict !== 'fail'))) return 'unknown';
  return 'pass';
}

function runCriticCommand(cmd, payload, timeoutMs) {
  const res = spawnSync(cmd, {
    shell: true,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (res.error) throw new Error(`--critic-command 执行异常：${res.error.message}`);
  if (res.status !== 0) throw new Error(`--critic-command 退出码=${res.status}，stderr=${String(res.stderr || '').slice(-500)}`);
  return extractJsonObject(res.stdout);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dataset = JSON.parse(fs.readFileSync(opts.dataset, 'utf8'));
  const contractRubricIds = LIB.RUBRICS.map((r) => r.id);
  const isLive = Boolean(opts.criticCommand);
  const base = getUnitBase();

  const cleanupDirs = [];
  const makeSandbox = (caseObj) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `sdlc-golden-${caseObj.id.slice(0, 18)}-`));
    cleanupDirs.push(root);
    fs.cpSync(base.root, root, { recursive: true });
    for (const [rel, content] of Object.entries(caseObj.sandboxFiles || {})) {
      writeFileEnsured(path.join(root, rel), content);
    }
    return root;
  };

  try {
    // 1. 隔离与完整性自测（双模式都执行）：双侧 critic-exclude 金丝雀 + target_content_sha256 篡改敏感性 + review-pack 落盘自洽
    const isolationSelfTest = (() => {
      const targetCanary = 'CANARY_TARGET_SELF_DEFENSE_LEAK_7F31';
      const upCanary = 'CANARY_UPSTREAM_SELF_DEFENSE_LEAK_9B22';
      const seedCase = dataset.cases[0];
      const root = makeSandbox(seedCase);
      for (const [rel, raw] of Object.entries(seedCase.sandboxFiles)) {
        const isTarget = rel === seedCase.targetRel;
        const tag = isTarget ? targetCanary : (rel === Object.keys(seedCase.sandboxFiles).find((k) => k !== seedCase.targetRel) ? upCanary : null);
        if (!tag) continue;
        const withBlock = raw + `\n\n<!-- critic-exclude:begin -->\n${tag}\n<!-- critic-exclude:end -->\n`;
        writeFileEnsured(path.join(root, rel), withBlock);
      }
      const r1 = LIB.buildReviewPack({ repoRoot: root, target: seedCase.targetRel, mode: 'independent', reviewerModel: 'golden-eval-critic', skipKitLock: true });
      if (!r1.ok || !r1.pack) throw new Error(`隔离自测 review-pack 失败：${r1.message}`);
      const p1 = r1.pack;
      const upText1 = (p1.upstream_slices || []).map((s) => s.content).join('\n');
      const targetCanaryLeaked = p1.target_text_stripped.includes(targetCanary);
      const upCanaryLeaked = upText1.includes(upCanary) || p1.target_text_stripped.includes(upCanary);
      const targetCanaryLeakedInUpstream = upText1.includes(targetCanary);
      const beforeHash = p1.target_content_sha256;
      writeFileEnsured(path.join(root, seedCase.targetRel), seedCase.sandboxFiles[seedCase.targetRel] + '\n\n补充一句用于验证哈希绑定真实正文的变更。\n');
      const r2 = LIB.buildReviewPack({ repoRoot: root, target: seedCase.targetRel, mode: 'independent', reviewerModel: 'golden-eval-critic', skipKitLock: true });
      const hashChangedOnEdit = Boolean(r2.ok && r2.pack && r2.pack.target_content_sha256 !== beforeHash);
      return {
        passed: !targetCanaryLeaked && !upCanaryLeaked && !targetCanaryLeakedInUpstream && hashChangedOnEdit && r1.packPath && fs.existsSync(r1.packPath),
        targetCanaryLeaked,
        upstreamCanaryLeakedIntoTargetOrUpstream: upCanaryLeaked,
        targetCanaryLeakedIntoUpstream: targetCanaryLeakedInUpstream,
        targetContentHashChangedOnEdit: hashChangedOnEdit,
        targetContentSha256Sample: beforeHash,
      };
    })();

    // 2. 逐例构建隔离评审包并执行证据可观测性校验（live 模式同时调用外部 Critic）
    const caseResults = [];
    const allEvidenceChecks = [];
    const binarySlots = [];
    const unknownSlots = [];
    let packBuildSuccessCount = 0;
    let packContractOkCount = 0;
    let upstreamSlicesNonEmptyCount = 0;

    for (const c of dataset.cases) {
      const root = makeSandbox(c);
      const rb = LIB.buildReviewPack({ repoRoot: root, target: c.targetRel, mode: 'independent', reviewerModel: 'golden-eval-critic', skipKitLock: true });
      const packBuilt = Boolean(rb.ok && rb.pack);
      if (packBuilt) packBuildSuccessCount++;
      const p = rb.pack || {};
      const rubricIdsInPack = (p.rubric_set || []).map((x) => x.id);
      const contractOk = Boolean(
        packBuilt &&
        p.review_mode === 'independent' &&
        rubricIdsInPack.length === contractRubricIds.length &&
        contractRubricIds.every((id) => rubricIdsInPack.includes(id)) &&
        p.target_text_stripped &&
        /^(sha256:)?[0-9a-f]{64}$/.test(String(p.target_content_sha256 || '')) &&
        p.machine_gate_report &&
        typeof p.machine_gate_report.exitCode === 'number',
      );
      if (contractOk) packContractOkCount++;
      const upContent = (p.upstream_slices || []).map((s) => s.content || '').join('\n');
      const upNonEmpty = Boolean(packBuilt && (p.upstream_slices || []).length > 0 && upContent.trim().length > 0);
      if (upNonEmpty) upstreamSlicesNonEmptyCount++;

      const targetText = String(p.target_text_stripped || '');
      const labelResults = [];
      for (const lab of c.rubricLabels) {
        const snippets = (lab.evidenceSnippets || []).map((snip) => {
          const inTarget = targetText.includes(snip);
          const inUpstream = upContent.includes(snip);
          const scope = lab.evidenceScope || 'target';
          const visibleInScope = scope === 'upstream' ? inUpstream : inTarget;
          const rec = { snippet: snip, evidenceScope: scope, foundInTarget: inTarget, foundInUpstream: inUpstream, visibleInScope };
          allEvidenceChecks.push(rec);
          return rec;
        });
        labelResults.push({
          rule_id: lab.rule_id,
          expectedVerdict: lab.expectedVerdict,
          subjectIds: lab.subjectIds,
          includeInBinaryMetrics: lab.includeInBinaryMetrics !== false,
          rationale: lab.rationale,
          allEvidenceVisibleInScope: snippets.every((x) => x.visibleInScope),
          snippets,
        });
      }

      let criticResult = null;
      let criticError = null;
      if (isLive) {
        const payload = {
          task: 'isolated-critic-review',
          instruction: '你是与被审稿作者隔离的独立 Critic。只依据 target_text_stripped、upstream_slices 与 machine_gate_report 评审，禁止参考作者自辩。按 rubric_set 逐 Rubric 输出 items（JSON 顶层含 items 数组；不要输出解释性散文）。',
          target_code: p.target_code,
          target_type: p.target_type,
          review_mode: p.review_mode,
          target_content_sha256: p.target_content_sha256,
          rubric_set: p.rubric_set,
          target_text_stripped: p.target_text_stripped,
          upstream_slices: p.upstream_slices,
          machine_gate_report: p.machine_gate_report,
          critic_rules: p.critic_rules,
        };
        try {
          criticResult = runCriticCommand(opts.criticCommand, payload, opts.criticTimeoutMs);
        } catch (e) {
          criticError = String(e.message || e);
        }
        for (const lr of labelResults) {
          const pred = criticError ? 'error' : deriveRubricVerdict(criticResult, lr.rule_id);
          lr.criticRubricVerdict = pred;
          if (!criticError && lr.expectedVerdict !== 'unknown' && lr.includeInBinaryMetrics) {
            const expectedDefect = lr.expectedVerdict === 'fail';
            const predDefect = pred === 'fail';
            binarySlots.push({
              caseId: c.id,
              rule_id: lr.rule_id,
              expectedVerdict: lr.expectedVerdict,
              criticRubricVerdict: pred,
              cell: expectedDefect ? (predDefect ? 'TP' : 'FN') : (predDefect ? 'FP' : 'TN'),
            });
          } else {
            unknownSlots.push({ caseId: c.id, rule_id: lr.rule_id, expectedVerdict: lr.expectedVerdict, includeInBinaryMetrics: lr.includeInBinaryMetrics, criticRubricVerdict: pred });
          }
        }
      }

      caseResults.push({
        id: c.id,
        title: c.title,
        provenanceKind: c.provenance.kind,
        targetCode: p.target_code || null,
        packBuilt,
        packContractOk: contractOk,
        upstreamSlicesCount: (p.upstream_slices || []).length,
        upstreamSlicesNonEmpty: upNonEmpty,
        targetContentSha256: p.target_content_sha256 || null,
        labelResults,
        criticError,
      });
    }

    const evidenceVisibleCount = allEvidenceChecks.filter((x) => x.visibleInScope).length;
    const evidenceVisibilityRate = allEvidenceChecks.length ? evidenceVisibleCount / allEvidenceChecks.length : 0;
    const offlineChecksPassed =
      isolationSelfTest.passed &&
      packBuildSuccessCount === dataset.cases.length &&
      packContractOkCount === dataset.cases.length &&
      upstreamSlicesNonEmptyCount === dataset.cases.length &&
      evidenceVisibilityRate === 1;

    let liveMetrics = null;
    let livePassed = true;
    const failedAssertions = [];
    if (!isolationSelfTest.passed) failedAssertions.push('隔离自测未通过（金丝雀泄露或 target_content_sha256 未随正文变更）');
    if (packBuildSuccessCount !== dataset.cases.length) failedAssertions.push(`review-pack 构建成功数 ${packBuildSuccessCount}/${dataset.cases.length}`);
    if (packContractOkCount !== dataset.cases.length) failedAssertions.push(`review-pack 契约完整数 ${packContractOkCount}/${dataset.cases.length}`);
    if (upstreamSlicesNonEmptyCount !== dataset.cases.length) failedAssertions.push(`upstream_slices 非空案例数 ${upstreamSlicesNonEmptyCount}/${dataset.cases.length}`);
    if (evidenceVisibilityRate !== 1) failedAssertions.push(`证据在声明作用域内可观测率 ${(evidenceVisibilityRate * 100).toFixed(2)}% < 100%`);

    if (isLive) {
      const critErrors = caseResults.filter((c) => c.criticError);
      if (critErrors.length > 0) {
        failedAssertions.push(`live 模式下 ${critErrors.length} 个案例的 --critic-command 调用失败（详见 caseResults[].criticError）`);
        livePassed = false;
      }
      const count = (cell) => binarySlots.filter((s) => s.cell === cell).length;
      const TP = count('TP'), FP = count('FP'), FN = count('FN'), TN = count('TN');
      const rate = (a, b) => (b > 0 ? a / b : null);
      const r4 = (x) => (x === null || x === undefined ? null : Number(x.toFixed(4)));
      const precision = rate(TP, TP + FP);
      const recall = rate(TP, TP + FN);
      const specificity = rate(TN, TN + FP);
      const accuracy = rate(TP + TN, TP + FP + FN + TN);
      const f1 = precision !== null && recall !== null && (precision + recall) > 0 ? (2 * precision * recall) / (precision + recall) : (precision === 0 && recall === 0 ? 0 : null);
      // 含 unknown 阻断口径（review-submit 语义下 unknown 亦阻断签发）
      const blockTP = binarySlots.filter((s) => s.expectedVerdict === 'fail' && (s.criticRubricVerdict === 'fail' || s.criticRubricVerdict === 'unknown')).length;
      const blockFP = binarySlots.filter((s) => s.expectedVerdict === 'pass' && (s.criticRubricVerdict === 'fail' || s.criticRubricVerdict === 'unknown')).length;

      const perRubric = {};
      for (const rid of contractRubricIds) {
        const rs = binarySlots.filter((s) => s.rule_id === rid);
        const tpf = rs.filter((s) => s.cell === 'TP').length;
        const fnf = rs.filter((s) => s.cell === 'FN').length;
        const fpf = rs.filter((s) => s.cell === 'FP').length;
        const tnf = rs.filter((s) => s.cell === 'TN').length;
        perRubric[rid] = {
          slots: rs.length,
          TP: tpf, FN: fnf, FP: fpf, TN: tnf,
          recall: r4(rate(tpf, tpf + fnf)),
          precision: r4(rate(tpf, tpf + fpf)),
          recallWilson95: LIB.wilsonInterval(tpf, tpf + fnf),
        };
      }
      const rubricRecalls = Object.values(perRubric).map((x) => x.recall).filter((x) => x !== null);
      const macroRecall = rubricRecalls.length ? rubricRecalls.reduce((a, b) => a + b, 0) / rubricRecalls.length : null;

      const unknownDist = {};
      for (const u of unknownSlots) {
        const k = `${u.expectedVerdict}->${u.criticRubricVerdict}`;
        unknownDist[k] = (unknownDist[k] || 0) + 1;
      }

      liveMetrics = {
        positiveClassDefinition: 'expectedVerdict = fail（文档在该 Rubric 上存在缺陷）',
        strictDetectionDefinition: "Critic 在该 Rubric 的判定严格为 'fail' 记为检出；pass/unknown/未输出该 Rubric 均不计为严格 fail 检出（同时另列 strictOrUnknownBlockingRecall 反映 unknown 阻断语义）",
        labeledSlotsTotal: dataset.cases.reduce((n, c) => n + c.rubricLabels.length, 0),
        binaryEvaluatedSlots: binarySlots.length,
        excludedUnknownOrNonBinarySlots: unknownSlots.length,
        confusionMatrix: { TP, FP, FN, TN },
        precision: r4(precision),
        recall_strictFail: r4(recall),
        recall_strictOrUnknownBlocking: r4(rate(blockTP, TP + FN)),
        specificity: r4(specificity),
        accuracy: r4(accuracy),
        f1: r4(f1),
        macroRecallAcross6Rubrics: r4(macroRecall),
        recallWilson95: LIB.wilsonInterval(TP, TP + FN),
        precisionWilson95: LIB.wilsonInterval(TP, TP + FP),
        specificityWilson95: LIB.wilsonInterval(TN, TN + FP),
        accuracyWilson95: LIB.wilsonInterval(TP + TN, TP + FP + FN + TN),
        perRubric,
        nonBinaryOrExcludedSlotOutcomes: unknownDist,
        slotDetails: binarySlots,
        sampleSizeCaveat: binarySlots.length < 30 ? `当前二元评测槽位仅 ${binarySlots.length} 个，Wilson 95% 置信区间较宽，结果只作种子基线，不可外推为总体召回率或“100 倍提升”证明。` : null,
      };
      if (opts.minRecall !== null && !Number.isNaN(opts.minRecall)) {
        if (recall === null || recall < opts.minRecall) {
          failedAssertions.push(`live strictFailRecall=${recall === null ? 'null' : recall.toFixed(4)} 低于 --min-recall=${opts.minRecall}`);
        }
      }
      livePassed = failedAssertions.length === 0 && critErrors.length === 0;
    }

    const passed = isLive ? (offlineChecksPassed && livePassed) : offlineChecksPassed;

    const report = {
      schemaVersion: '1.0',
      reportKind: 'sdlc-critic-golden-eval',
      generatedAt: new Date().toISOString(),
      packVersion: LIB.META.packVersion,
      datasetId: dataset.datasetId,
      datasetVersion: dataset.datasetVersion,
      datasetSeedSet: dataset.seedDataset,
      datasetReviewerNote: dataset.reviewerNote,
      evalMode: isLive ? 'live-llm' : 'deterministic-oracle',
      isRealLlmRecall: isLive,
      criticCommand: isLive ? opts.criticCommand : null,
      honestyNotice: isLive
        ? '本报告指标来自 --critic-command 指定的外部进程输出。请核实该外部命令确实连接了隔离的真实 LLM Critic（本脚本无法独立证明外部命令内部未使用硬编码规则）；签发结论仍须经 sdlc-gate review-submit 重算。'
        : '离线确定性 oracle 自检报告：仅验证隔离评审包的装配完整性、自辩隔离（金丝雀零泄露）、哈希绑定、标签覆盖与证据可观测性；非真实 LLM 召回率/准确率，不计算 TP/FP/FN/TN。',
      claimBoundary: {
        claimed100xAccuracySupported: false,
        note: '“100 倍质量/准确率提升”为工程愿景目标。是否真实达成须由 M2 逃逸缺陷基线压降与大规模真实 LLM Golden 评测（大样本 + 窄 Wilson 置信区间）共同实证，本种子集不承担该证明。',
      },
      summary: {
        casesTotal: dataset.cases.length,
        casesPackBuilt: packBuildSuccessCount,
        casesPackContractOk: packContractOkCount,
        casesUpstreamSlicesNonEmpty: upstreamSlicesNonEmptyCount,
        provenanceBreakdown: dataset.cases.reduce((acc, c) => { acc[c.provenance.kind] = (acc[c.provenance.kind] || 0) + 1; return acc; }, {}),
        rubricCoverage: dataset.coverage,
        evidenceSnippetsTotal: allEvidenceChecks.length,
        evidenceSnippetsVisibleInScope: evidenceVisibleCount,
        evidenceVisibilityRatePct: Number((evidenceVisibilityRate * 100).toFixed(2)),
      },
      isolationSelfTest,
      deterministicOracleChecks: {
        passed: offlineChecksPassed,
        checks: [
          { name: '隔离自测（target/upstream critic-exclude 金丝雀零泄露、target_content_sha256 篡改敏感）', ok: isolationSelfTest.passed },
          { name: '全部案例 buildReviewPack 成功', ok: packBuildSuccessCount === dataset.cases.length },
          { name: 'review-pack 契约完整（independent、6 Rubric、合法哈希、含机器门禁报告）', ok: packContractOkCount === dataset.cases.length },
          { name: 'upstream_slices 非空（上游上下文随包隔离提供）', ok: upstreamSlicesNonEmptyCount === dataset.cases.length },
          { name: '标签证据在声明作用域内可观测率 = 100%', ok: evidenceVisibilityRate === 1 },
        ],
      },
      liveMetrics,
      passed,
      failedAssertions,
      cases: caseResults,
    };

    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + '\n', 'utf8');

    console.log(`[golden-eval] evalMode=${report.evalMode} passed=${report.passed}`);
    console.log(`[golden-eval] 案例 ${packBuildSuccessCount}/${dataset.cases.length} pack 构建成功，契约完整 ${packContractOkCount}/${dataset.cases.length}，证据可观测率 ${report.summary.evidenceVisibilityRatePct}%`);
    console.log(`[golden-eval] 隔离自测=${isolationSelfTest.passed}（target 金丝雀泄露=${targetLeakStr(isolationSelfTest)}）`);
    if (liveMetrics) {
      console.log(`[golden-eval] live 混淆矩阵=${JSON.stringify(liveMetrics.confusionMatrix)} strictFailRecall=${liveMetrics.recall_strictFail} macroRecall=${liveMetrics.macroRecallAcross6Rubrics}`);
    } else {
      console.log('[golden-eval] 离线模式：不输出 LLM 召回率/精确率（接入真实 Critic 请传 --critic-command "<cmd>"）');
    }
    if (failedAssertions.length) console.log('[golden-eval] 未通过断言：\n - ' + failedAssertions.join('\n - '));
    console.log(`[golden-eval] 报告已写入：${opts.out}`);
    process.exit(passed ? 0 : 1);
  } finally {
    for (const d of cleanupDirs) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best-effort temp cleanup */ }
    }
  }
}

function targetLeakStr(s) {
  return String(s.targetCanaryLeaked);
}

main();
