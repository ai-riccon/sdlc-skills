import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PHASES } from './contracts';
import { buildRepoContext, Doc, validateConstitution } from './doc-model';
import { buildGateResult, lintDocs } from './engine';
import { finding } from './finding';
import type { Finding, GateResult } from './types';
import { resolveJunitFiles, validateJunitSource } from './rules/trace';
import { runOpenQuestionsRule } from './rules/open-questions';
import { runLineageRules } from './rules/lineage';
import { checkStageG5Tasklist, checkStageG6Tasklist } from './rules/tasklist';
import { inspectStoredReview, readStoredReviewRecord } from './review';
import { validateG5Evidence } from './evidence';
import { describeBaseline, getBaselineChanges } from './git-baseline';

// Kit text files are hashed canonically with LF line endings so cross-machine CRLF/LF
// checkouts (core.autocrlf) do not produce false G0 kit drift. Binary files (NUL byte) hash raw.
function canonicalKitBytes(buf: Buffer): Buffer {
  if (buf.includes(0) || !buf.includes(13)) return buf;
  const out = Buffer.allocUnsafe(buf.length);
  let n = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 13 && i + 1 < buf.length && buf[i + 1] === 10) continue;
    out[n++] = buf[i];
  }
  return out.subarray(0, n);
}

function sha256FileHex(abs: string): string | null {
  try {
    return crypto.createHash('sha256').update(canonicalKitBytes(fs.readFileSync(abs))).digest('hex');
  } catch {
    return null;
  }
}

export interface StageCheckOptions {
  repoRoot: string;
  phase: string;
  task?: string;
  junit?: string;
  cwd?: string;
}

export interface StageResult extends GateResult {
  phase?: string;
  phaseName?: string;
  evidence?: string[];
  notChecked?: string[];
  rule_id?: string;
  message?: string;
}

export function stageCheck(opts: StageCheckOptions): StageResult {
  const startMs = Date.now();
  const repoRoot = path.resolve(opts.repoRoot);
  const phaseId = String(opts.phase || '').toUpperCase();
  const phase = (PHASES.phases || []).find((p: any) => p.id === phaseId);
  if (!phase) {
    const message = `未知阶段：${opts.phase}（可选 G0..G8）`;
    return {
      ok: false, exitCode: 2, command: 'stage-check', checkedCount: 0, files: [],
      findings: [finding('GATE-ARGS-UNKNOWN', 'stage-check', 1, message)],
      durationMs: Date.now() - startMs, rule_id: 'GATE-ARGS-UNKNOWN', message, evidence: [], notChecked: []
    };
  }
  if (!fs.existsSync(repoRoot)) {
    return {
      ...buildGateResult('stage-check', repoRoot, [finding('GATE-ENV-NO-DOCS', `stage:${phaseId}`, 1, `项目根目录不存在：${repoRoot}`)], [], startMs),
      phase: phaseId, phaseName: phase.name, evidence: [], notChecked: []
    };
  }

  const ctx = buildRepoContext({ repoRoot, cwd: opts.cwd });
  const findings: Finding[] = [];
  const evidence: string[] = [];
  const notChecked: string[] = [];
  const files: string[] = [];
  const lintTargets = new Map<string, Doc>();

  const addLintDocs = (docs: Doc[]) => {
    for (const d of docs) {
      if (!d.unrecognized) lintTargets.set(d.absPath, d);
      if (!files.includes(d.relPath)) files.push(d.relPath);
    }
  };

  const openQuestionFindings = runOpenQuestionsRule(ctx.docs, phaseId);
  findings.push(...openQuestionFindings);
  for (const f of openQuestionFindings) {
    if (!files.includes(f.file)) files.push(f.file);
  }
  if (openQuestionFindings.length === 0) {
    evidence.push('开放问题：受治理文档无未关闭开放问题');
  }

  if (phaseId === 'G0') {
    const kitFiles = [
      'contracts/meta.json',
      'contracts/docs/types.json',
      'docs/00-governance/templates',
      'docs/standards',
      'docs/00-governance/scripts/sdlc-gate.cjs'
    ];
    for (const rel of kitFiles) {
      const abs = path.join(repoRoot, rel);
      if (rel.endsWith('.json')) {
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          findings.push(finding('STAGE-CHECK-GATE', `stage:G0`, 1, `G0 kit 基座缺失：${rel}`));
        } else {
          try {
            JSON.parse(fs.readFileSync(abs, 'utf8'));
            files.push(rel);
          } catch (e: any) {
            findings.push(finding('STAGE-CHECK-GATE', rel, 1, `G0 kit 基座文件 JSON 无法解析：${rel}（${e.message}）`));
          }
        }
      } else if (rel === 'docs/00-governance/templates' || rel === 'docs/standards') {
        const okDir = fs.existsSync(abs) && fs.statSync(abs).isDirectory() && fs.readdirSync(abs).some(f => f.toLowerCase().endsWith('.md'));
        if (!okDir) findings.push(finding('STAGE-CHECK-GATE', rel, 1, `G0 kit 基座缺失或为空：${rel}（应包含规范/模板 Markdown）`));
        else files.push(rel);
      } else if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        findings.push(finding('STAGE-CHECK-GATE', rel, 1, `G0 kit 基座缺失：${rel}`));
      } else {
        files.push(rel);
      }
    }
    if (findings.length === 0) {
      evidence.push(`G0 kit 基座存在：${kitFiles.join(', ')}`);
    }
    const manifestRel = 'docs/00-governance/kit-manifest.json';
    const manifestAbs = path.join(repoRoot, ...manifestRel.split('/'));
    if (!fs.existsSync(manifestAbs) || !fs.statSync(manifestAbs).isFile()) {
      findings.push(finding('STAGE-CHECK-GATE', manifestRel, 1, `G0 kit 清单缺失：${manifestRel}（无法校验 kit 漂移；请执行 install-kit.ps1 -Action upgrade 生成清单）`));
    } else {
      files.push(manifestRel);
      let manifest: any = null;
      try { manifest = JSON.parse(fs.readFileSync(manifestAbs, 'utf8')); }
      catch (e: any) {
        findings.push(finding('STAGE-CHECK-GATE', manifestRel, 1, `G0 kit 清单无法解析：${manifestRel}（${e.message}）`));
      }
      if (manifest && typeof manifest === 'object' && manifest.files && typeof manifest.files === 'object' && !Array.isArray(manifest.files)) {
        const drift: string[] = [];
        const missing: string[] = [];
        let checked = 0;
        for (const [rel, entry] of Object.entries<any>(manifest.files)) {
          if (!entry || entry.policy !== 'replace') continue;
          const abs = path.join(repoRoot, ...String(rel).split('/'));
          if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) { missing.push(String(rel)); continue; }
          checked++;
          const expect = String(entry.kitSha256 || '').trim().toLowerCase();
          const actual = sha256FileHex(abs);
          if (expect && actual && expect !== actual) drift.push(String(rel));
        }
        const sample = (list: string[]) => `${list.slice(0, 8).join('、')}${list.length > 8 ? ` 等 ${list.length} 个` : ''}`;
        if (missing.length > 0) {
          findings.push(finding('STAGE-CHECK-GATE', manifestRel, 1, `G0 kit 托管文件缺失（清单声明 policy=replace）：${sample(missing)}；请执行 install-kit.ps1 -Action upgrade 恢复`));
        }
        if (drift.length > 0) {
          findings.push(finding('STAGE-CHECK-GATE', drift[0], 1, `G0 kit 漂移：${drift.length} 个 replace 托管文件与安装清单 kitSha256 不一致（${sample(drift)}）；kit 托管文件不得本地修改，须通过 kit 升级或登记变更`));
        }
        if (missing.length === 0 && drift.length === 0) {
          evidence.push(`G0 kit 漂移校验通过：${checked} 个 replace 托管文件与 ${manifestRel} 一致`);
        }
      } else if (manifest) {
        findings.push(finding('STAGE-CHECK-GATE', manifestRel, 1, `G0 kit 清单结构非法（缺少 files 映射）：${manifestRel}`));
      }
    }
    const constit = validateConstitution(repoRoot);
    if (!constit.ok) {
      findings.push(finding('STAGE-CHECK-GATE', '.sdlc/constitution.yaml', 1, `G0 Constitution 校验未通过：${constit.message}`));
    } else {
      evidence.push('G0 Constitution 校验通过（存在、可解析、project/principles 非占位）');
      files.push('.sdlc/constitution.yaml');
    }
    return {
      ...buildGateResult('stage-check', repoRoot, findings, files, startMs),
      phase: phaseId, phaseName: phase.name, evidence, notChecked
    };
  }

  const addType = (type: string, required: boolean) => {
    const docs = ctx.docs.filter(d => d.type === type);
    if (docs.length === 0) {
      if (required) {
        findings.push(finding('STAGE-CHECK-GATE', `stage:${phaseId}`, 1, `阶段 ${phaseId} 要求产出 ${type}：未发现受治理的 ${type} 文档`));
      } else {
        evidence.push(`${type}: 未产出（条件性/可选，不阻断）`);
      }
      return docs;
    }
    addLintDocs(docs);
    evidence.push(`${type}: ${docs.map(d => d.code || d.relPath).slice(0, 6).join(', ')}`);
    return docs;
  };

  const checkStageReviewCoverage = (stageId: string, docs: Doc[]) => {
    for (const d of docs) {
      if (!files.includes(d.relPath)) files.push(d.relPath);
      const rev = inspectStoredReview(repoRoot, d);
      if (!rev.exists) {
        findings.push(finding('STAGE-CHECK-GATE', d.relPath, 1, `${stageId} 要求独立 Critic 审查结果：${d.relPath} 尚无结果（review pack --file <文档> → 独立 Critic → review submit --file <文档> --report <critic-report.json>）`));
      } else {
        findings.push(...rev.findings);
        if (rev.ok) evidence.push(`Critic 审查结果通过：${rev.pathRel}`);
      }
    }
  };

  const checkJunitEvidence = (stageId: string, required: boolean) => {
    let junitFiles: string[] = [];
    if (opts.junit) {
      junitFiles = resolveJunitFiles(opts.junit, repoRoot);
      if (junitFiles.length === 0) {
        findings.push(finding('STAGE-CHECK-GATE', `stage:${stageId}`, 1, `${stageId} 要求真实 JUnit 证据：指定路径不存在或不含 XML（${opts.junit}）`));
        return;
      }
    } else {
      const dir = path.join(repoRoot, '.sdlc', 'evidence');
      junitFiles = fs.existsSync(dir)
        ? fs.readdirSync(dir).filter(f => /\.xml$/i.test(f)).sort().map(f => path.join(dir, f))
        : [];
      if (junitFiles.length === 0) {
        if (required) findings.push(finding('STAGE-CHECK-GATE', `stage:${stageId}`, 1, `${stageId} 要求真实 JUnit 证据：未在 .sdlc/evidence/ 找到 *.xml（可用 --junit 指定）`));
        return;
      }
    }
    let okAll = true;
    for (const f of junitFiles) {
      const res = validateJunitSource(ctx, f, `stage:${stageId}`);
      if (res.findings.some(x => x.severity === 'error')) okAll = false;
      findings.push(...res.findings);
    }
    if (okAll) {
      const rels = junitFiles.map(f => path.relative(repoRoot, f).replace(/\\/g, '/'));
      for (const r of rels) if (!files.includes(r)) files.push(r);
      evidence.push(`JUnit 证据（${stageId}）：${rels.join(', ')}（良构 XML 且 testcase 全部通过）`);
    }
  };

  if (phaseId === 'G1') {
    addType('PRD', true);
    addType('MOD', true);
    addType('FEAT', true);
  } else if (phaseId === 'G2') {
    addType('TD', true);
    addType('ADR', true);
    addType('API', false);
    addType('DB', false);
    addType('UIUX', false);
  } else if (phaseId === 'G3') {
    addType('TP', true);
    addType('TC', true);
    addType('TASK', true);
    addType('TASKLIST', true);
  } else if (phaseId === 'G4') {
    let tasks = ctx.docs.filter(d => d.type === 'TASK');
    if (opts.task) tasks = tasks.filter(d => d.code === opts.task);
    if (tasks.length === 0) {
      findings.push(finding('STAGE-CHECK-GATE', 'stage:G4', 1, opts.task ? `G4 未找到指定 TASK：${opts.task}` : 'G4 要求存在 TASK 任务包：未发现 TASK 文档'));
    } else {
      addLintDocs(tasks);
      evidence.push(`TASK 就绪核对（引用切片/生成区哈希 + write_scope + lint）：${tasks.map(d => d.code || d.relPath).join(', ')}`);
    }
  } else if (phaseId === 'G5') {
    const taskListDocs = addType('TASKLIST', true);
    let deliveries = ctx.docs.filter(d => d.type === 'DELIVERY');
    if (opts.task) deliveries = deliveries.filter(d => String(d.fields?.['任务包'] || '').trim() === opts.task);
    if (deliveries.length === 0) {
      findings.push(finding('STAGE-CHECK-GATE', 'stage:G5', 1, opts.task ? `G5 要求 DELIVERY 交付说明（任务包=${opts.task}）：未找到` : 'G5 要求 DELIVERY 交付说明：未找到'));
    } else {
      addLintDocs(deliveries);
      evidence.push(`DELIVERY: ${deliveries.map(d => d.relPath).join(', ')}`);
    }
    if (opts.task && taskListDocs.length > 0) {
      for (const msg of checkStageG5Tasklist(ctx, opts.task)) {
        findings.push(finding('STAGE-CHECK-GATE', taskListDocs[0], 1, msg));
      }
    }
    if (opts.task) {
      const taskDoc = ctx.docs.find(d => d.type === 'TASK' && !d.unrecognized && d.code === opts.task) || null;
      const targets = deliveries.length > 0 ? deliveries : [null];
      for (const deliveryDoc of targets) {
        const storedReview = deliveryDoc ? readStoredReviewRecord(repoRoot, deliveryDoc.relPath) : null;
        const g5 = validateG5Evidence({
          repoRoot,
          taskCode: opts.task,
          taskDoc,
          deliveryDoc,
          storedReview,
        });
        findings.push(...g5.findings);
        if (g5.evidence) {
          const planRel = g5.evidence.plan_path;
          if (planRel && fs.existsSync(path.join(repoRoot, planRel)) && !files.includes(planRel)) files.push(planRel);
          if (g5.findings.length === 0) {
            evidence.push(`G5 证据绑定一致：mode=${g5.evidence.mode}，evidence_hash=${g5.evidence_hash}，变更文件=${g5.evidence.changed_files.length}，计划=${planRel}`);
          }
        } else if (g5.plan && g5.plan.exists && !files.includes(g5.plan.planRel)) {
          files.push(g5.plan.planRel);
        }
      }
    }
    checkJunitEvidence('G5', true);
    notChecked.push('代码实现正确性（语义正确性仍由独立 Critic 审查与 JUnit/测试证据覆盖；G5 --task 已机器校验 evidence_hash、计划合法性、write_scope/doc_scope 与受保护路径等证据绑定）');
    notChecked.push('测试断言质量（机器校验 JUnit XML 真实通过与 TC/AC 映射；断言是否真实验证行为由 Critic 审查）');
    notChecked.push('迁移脚本（可选输出，不强制存在）');
  } else if (phaseId === 'G6') {
    addType('TR', true);
    const taskListDocs = addType('TASKLIST', true);
    if (taskListDocs.length > 0) {
      for (const msg of checkStageG6Tasklist(ctx)) {
        findings.push(finding('STAGE-CHECK-GATE', taskListDocs[0], 1, msg));
      }
    }
    const bugDocs = ctx.docs.filter(d => d.type === 'BUG');
    if (bugDocs.length > 0) {
      addLintDocs(bugDocs);
      evidence.push(`BUG: ${bugDocs.map(d => d.relPath).join(', ')}`);
    } else {
      notChecked.push('BUG 登记：未发现 BUG 文档（零缺陷时不强制建档）');
    }
    checkJunitEvidence('G6', true);
    notChecked.push('缺陷回归验证记录（语义正确性由独立 Critic 审查；机器校验 JUnit/TR 结构与证据）');
  } else if (phaseId === 'G7') {
    addType('RELEASE', true);
    addType('ITER', true);
    addType('RUNBOOK', true);
    addType('SECURITY', false);
  } else if (phaseId === 'G8') {
    const reviews = ctx.docs.filter(d => d.type === 'REVIEW');
    if (reviews.length === 0) {
      findings.push(finding('STAGE-CHECK-GATE', 'stage:G8', 1, 'G8 要求质量复盘/审查记录：未发现 REVIEW 文档（docs/00-governance/reviews/*.md）'));
    } else {
      addLintDocs(reviews);
      evidence.push(`REVIEW（质量复盘/审查记录）: ${reviews.map(d => d.code || d.relPath).join(', ')}`);
    }
    addType('INCIDENT', false);
    addType('CR', false);
    notChecked.push('上线验证结果与改进项（语义正确性由独立 Critic 审查；机器检查 REVIEW/INCIDENT/CR 的结构、编号与引用格式）');
  }

  const reviewTypesByPhase: Record<string, string[]> = {
    G1: ['PRD', 'MOD', 'FEAT'],
    G2: ['TD', 'ADR', 'API', 'DB', 'UIUX'],
    G3: ['TP', 'TC', 'TASK'],
    G4: ['TASK'],
    G5: ['DELIVERY'],
    G6: ['TR', 'BUG'],
    G7: ['RELEASE', 'ITER', 'RUNBOOK', 'SECURITY'],
    G8: ['REVIEW', 'INCIDENT', 'CR'],
  };
  const stageReviewTypes = reviewTypesByPhase[phaseId] || [];
  let stageReviewDocs = ctx.docs.filter(d => d.type && stageReviewTypes.includes(d.type));
  if (opts.task && (phaseId === 'G4' || phaseId === 'G5')) {
    stageReviewDocs = phaseId === 'G4'
      ? stageReviewDocs.filter(d => d.type === 'TASK' && String(d.code || '') === opts.task)
      : stageReviewDocs.filter(d => d.type === 'DELIVERY' && String(d.fields?.['任务包'] || '').trim() === opts.task);
  }
  checkStageReviewCoverage(phaseId, stageReviewDocs);

  const lineageDocs = ctx.docs.filter(d => !d.unrecognized && d.type && d.spec);
  findings.push(...runLineageRules(ctx, lineageDocs));
  if (lintTargets.size > 0) {
    findings.push(...lintDocs(ctx, Array.from(lintTargets.values()), {
      scanDesignDir: phaseId === 'G2',
      scanSqlDirs: false,
    }));
  }

  const baselineNotice = describeBaseline(getBaselineChanges(ctx));
  notChecked.push(...baselineNotice.notChecked);

  return {
    ...buildGateResult('stage-check', repoRoot, findings, files, startMs, {
      ...baselineNotice.baseline,
      notChecked,
    }),
    phase: phaseId,
    phaseName: phase.name,
    evidence,
    notChecked
  };
}
