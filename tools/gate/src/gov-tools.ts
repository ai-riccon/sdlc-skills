import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { colIndex, META, STATUS } from './contracts';
import { RepoContext, buildRepoContext, normalizeDocText } from './doc-model';
import { atomicWriteText } from './docpack';
import { runGate } from './engine';
import { nonAllDashRows } from './rule-utils';
import { Finding, GateResult } from './types';
import { finding } from './finding';
import { resolveCommitRef } from './rules/exec';
import { computeReworkMetrics } from './metrics/rework';

export interface InventoryReport {
  ok: boolean;
  command: 'inventory';
  summary: {
    total: number;
    byType: Record<string, number>;
    byStatus: Record<string, number>;
    byReviewMode: Record<string, number>;
  };
  docs: Array<{ code: string | null; type: string | null; status: string | null; reviewMode: string; version: string | null; relPath: string }>;
  markdown: string;
}

export function buildInventory(ctx: RepoContext): InventoryReport {
  const byType: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  const byReviewMode: Record<string, number> = {};
  const rows = ctx.docs
    .filter((d) => d.type && !d.unrecognized)
    .sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'))
    .map((d) => {
      const t = d.type!;
      const st = d.status || 'none';
      const rm = d.reviewMode || 'none';
      byType[t] = (byType[t] || 0) + 1;
      byStatus[st] = (byStatus[st] || 0) + 1;
      byReviewMode[rm] = (byReviewMode[rm] || 0) + 1;
      return { code: d.code || null, type: t, status: d.status || null, reviewMode: d.reviewMode || '', version: d.version || null, relPath: d.relPath };
    });
  const mdLines = [
    '# 文档清单（sdlc-gate inventory 自动生成）',
    '',
    `共 ${rows.length} 份受管文档。`,
    '',
    '| 编号 | 类型 | 状态 | 评审模式 | 版本 | 路径 |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.code || '—'} | ${r.type} | ${r.status || '—'} | ${r.reviewMode || '—'} | ${r.version || '—'} | ${r.relPath} |`),
    '',
  ];
  return { ok: true, command: 'inventory', summary: { total: rows.length, byType, byStatus, byReviewMode }, docs: rows, markdown: mdLines.join('\n') };
}

export interface DependencyIndexResult {
  ok: boolean;
  command: 'dependency-index';
  forwardEdges: Array<{ from: string; to: string; source: string; line: number }>;
  reverse: Record<string, Array<{ dependent: string; source: string; line: number }>>;
  markdown: string;
  writtenPath: string | null;
}

export function buildDependencyIndex(ctx: RepoContext, opts: { write?: boolean; outPath?: string } = {}): DependencyIndexResult {
  const forwardEdges: Array<{ from: string; to: string; source: string; line: number }> = [];
  const reverse: Record<string, Array<{ dependent: string; source: string; line: number }>> = {};

  const featDocs = ctx.docs.filter((d) => d.type === 'FEAT' && d.code && d.status !== 'deprecated').sort((a, b) => a.code!.localeCompare(b.code!, 'en'));
  for (const fd of featDocs) {
    for (const t of fd.tables) {
      const ti = colIndex(t.headers, '类型');
      const oi = colIndex(t.headers, '对象');
      if (ti < 0 || oi < 0) continue;
      for (const r of nonAllDashRows(t)) {
        const tv = (r.cells[ti] || '').trim();
        if (tv !== '依赖' && tv !== '依赖特性') continue; // 被依赖 edges explicitly excluded
        const objCell = r.cells[oi] || '';
        const deps = [...new Set(objCell.match(/FEAT-[A-Z][A-Z0-9]{1,15}-\d{2}/g) || [])];
        for (const dep of deps) {
          forwardEdges.push({ from: fd.code!, to: dep, source: fd.relPath, line: r.line });
          if (!reverse[dep]) reverse[dep] = [];
          if (!reverse[dep].some((x) => x.dependent === fd.code)) {
            reverse[dep].push({ dependent: fd.code!, source: fd.relPath, line: r.line });
          }
        }
      }
    }
  }
  forwardEdges.sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to, 'en'));
  for (const k of Object.keys(reverse)) reverse[k].sort((a, b) => a.dependent.localeCompare(b.dependent, 'en'));

  const mdLines = [
    '# FEAT 依赖反向索引（由 sdlc-gate dependency-index 从“依赖”边派生，勿手工编辑）',
    '',
    '> 口径：只读取各 FEAT §7 dependency 表中 `类型 = 依赖` 的有向边 `A -> B`（A 依赖 B），反向生成 `B <- A`（B 被哪些特性依赖）；不回写上游文档，不接受文档自报“被依赖”边。',
    '',
    `共 ${forwardEdges.length} 条依赖边。`,
    '',
    '| 被依赖特性 | 依赖方特性 | 来源位置 |',
    '|---|---|---|',
  ];
  const allTargets = new Set<string>([...featDocs.map((d) => d.code!), ...Object.keys(reverse)]);
  for (const target of [...allTargets].sort((a, b) => a.localeCompare(b, 'en'))) {
    const list = reverse[target] || [];
    if (!list.length) {
      mdLines.push(`| ${target} | —（无上游依赖者或仅作上游被引用待展开） | — |`);
    } else {
      for (const item of list) mdLines.push(`| ${target} | ${item.dependent} | ${item.source}:${item.line} |`);
    }
  }
  const markdown = mdLines.join('\n') + '\n';

  let writtenPath: string | null = null;
  if (opts.write) {
    const dest = path.resolve(ctx.repoRoot, opts.outPath || path.join('.sdlc', 'dependency-index.json'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (dest.toLowerCase().endsWith('.json')) {
      atomicWriteText(dest, JSON.stringify({ packVersion: META.packVersion, forwardEdges, reverse }, null, 2) + '\n');
    } else {
      atomicWriteText(dest, markdown);
    }
    writtenPath = dest;
  }

  return { ok: true, command: 'dependency-index', forwardEdges, reverse, markdown, writtenPath };
}

export interface SyncStandardsResult {
  ok: boolean;
  exitCode: number;
  command: 'sync-standards';
  dryRun: boolean;
  sourceDir: string;
  targetDir: string;
  sourceCount: number;
  targetCountBefore: number;
  synced: string[];
  created: string[];
  updated: string[];
  unchanged: string[];
  obsolete: string[];
  backupDir: string | null;
  message: string;
}

function walkTopMd(dir: string): string[] {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'en'));
}

export function syncStandards(opts: { repoRoot: string; sourceDir: string; targetDir?: string; write?: boolean; forceShrink?: boolean }): SyncStandardsResult {
  const repoRoot = path.resolve(opts.repoRoot);
  const sourceDir = path.resolve(opts.sourceDir);
  const targetDir = path.resolve(opts.targetDir || path.join(repoRoot, 'docs', 'standards'));
  const srcFiles = walkTopMd(sourceDir);
  const tgtFilesBefore = walkTopMd(targetDir);
  const baseRes: SyncStandardsResult = {
    ok: false,
    exitCode: 0,
    command: 'sync-standards',
    dryRun: !opts.write,
    sourceDir,
    targetDir,
    sourceCount: srcFiles.length,
    targetCountBefore: tgtFilesBefore.length,
    synced: [],
    created: [],
    updated: [],
    unchanged: [],
    obsolete: [],
    backupDir: null,
    message: '',
  };

  if (!srcFiles.length) {
    return { ...baseRes, exitCode: 2, message: `源目录 ${sourceDir} 下 .md 规范文件数为 0，拒绝同步（防误清空）` };
  }
  if (tgtFilesBefore.length > 0 && srcFiles.length < tgtFilesBefore.length * 0.5 && !opts.forceShrink) {
    return { ...baseRes, exitCode: 2, message: `源规范数 ${srcFiles.length} 少于目标现有规范数 ${tgtFilesBefore.length} 的 50%（${tgtFilesBefore.length / 2}），疑似错误 kit 源，拒绝同步；如确认为大幅精简规范，请显式加 --force-shrink` };
  }

  const obsolete = tgtFilesBefore.filter((f) => !srcFiles.includes(f));
  const pendingChanged = srcFiles.filter((f) => {
    const sp = path.join(sourceDir, f);
    const tp = path.join(targetDir, f);
    if (!fs.existsSync(tp)) return true;
    return fs.readFileSync(sp, 'utf8').replace(/\r\n/g, '\n') !== fs.readFileSync(tp, 'utf8').replace(/\r\n/g, '\n');
  });
  const pendingCreated = pendingChanged.filter((f) => !fs.existsSync(path.join(targetDir, f)));
  const pendingUpdated = pendingChanged.filter((f) => fs.existsSync(path.join(targetDir, f)));
  const pendingUnchanged = srcFiles.filter((f) => !pendingChanged.includes(f));
  if (!opts.write) {
    const hasDiff = pendingChanged.length > 0 || obsolete.length > 0;
    return {
      ...baseRes,
      ok: !hasDiff,
      exitCode: hasDiff ? 1 : 0,
      synced: pendingChanged,
      created: pendingCreated,
      updated: pendingUpdated,
      unchanged: pendingUnchanged,
      obsolete,
      message: hasDiff
        ? `dry-run：检测到 ${pendingChanged.length} 个待更新/新增规范、${obsolete.length} 个冗余 .md（未写盘）。加 --write（或 -Apply）执行同步（将先自动备份到 .sdlc-backup/<时间戳>/）。`
        : 'dry-run：源与目标规范完全一致，无需同步（未写盘）。',
    };
  }

  const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
  let backupDir = path.join(repoRoot, '.sdlc-backup', ts);
  let suffix = 1;
  while (fs.existsSync(backupDir)) backupDir = path.join(repoRoot, '.sdlc-backup', `${ts}-${suffix++}`);

  const changedFiles = pendingChanged;

  if (changedFiles.length) {
    const bTarget = path.join(backupDir, 'docs', 'standards');
    fs.mkdirSync(bTarget, { recursive: true });
    for (const f of tgtFilesBefore) {
      // Backup all existing target standards so rollback is 100% complete
      fs.copyFileSync(path.join(targetDir, f), path.join(bTarget, f));
    }
    fs.writeFileSync(path.join(backupDir, 'backup-info.json'), JSON.stringify({ createdAt: new Date().toISOString(), reason: 'sync-standards', changedFiles, obsolete }, null, 2) + '\n', 'utf8');
  }

  fs.mkdirSync(targetDir, { recursive: true });
  const synced: string[] = [];
  const unchanged: string[] = pendingUnchanged;
  for (const f of changedFiles) {
    const sp = path.join(sourceDir, f);
    const tp = path.join(targetDir, f);
    const content = fs.readFileSync(sp, 'utf8');
    atomicWriteText(tp, content);
    synced.push(f);
  }

  // Post-sync verification
  const drifted: string[] = [];
  for (const f of srcFiles) {
    const a = fs.readFileSync(path.join(sourceDir, f), 'utf8').replace(/\r\n/g, '\n');
    const b = fs.readFileSync(path.join(targetDir, f), 'utf8').replace(/\r\n/g, '\n');
    if (a !== b) drifted.push(f);
  }
  if (drifted.length) {
    return { ...baseRes, exitCode: 3, backupDir: changedFiles.length ? backupDir : null, synced, created: pendingCreated, updated: pendingUpdated, unchanged, obsolete, message: `同步后校验不一致：${drifted.join(', ')}` };
  }

  return {
    ...baseRes,
    ok: true,
    exitCode: 0,
    synced,
    created: pendingCreated,
    updated: pendingUpdated,
    unchanged,
    obsolete,
    backupDir: changedFiles.length ? backupDir : null,
    message: `已同步 ${synced.length} 份规范文件（新增 ${pendingCreated.length}、更新 ${pendingUpdated.length}、未变化 ${unchanged.length}）${changedFiles.length ? `，原目标全部备份至 ${backupDir}` : '（内容无变化）'}。${obsolete.length ? `非 kit 来源的既有文件保留未删：${obsolete.join('、')}` : ''}`,
  };
}

function getGitChangedFiles(repoRoot: string, baseSha?: string): { files: string[]; error?: string } {
  const out = new Set<string>();
  const runGit = (args: string[]) => {
    try {
      return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return '';
    }
  };
  const addZ = (raw: string) => {
    // -z 输出 NUL 分隔的真实路径（不做引号转义/不 trim），确保非 ASCII 与首尾空白路径不被丢弃或扭曲。
    for (const p of String(raw || '').split('\0')) if (p !== '') out.add(p);
  };
  if (baseSha !== undefined) {
    addZ(runGit(['diff', '--name-only', '-z', '--diff-filter=ACMR', `${baseSha}...HEAD`]));
    addZ(runGit(['diff', '--name-only', '-z', '--diff-filter=ACMR', baseSha]));
  } else {
    for (const cmd of [
      ['diff', '--name-only', '-z', '--diff-filter=ACMR'],
      ['diff', '--name-only', '-z', '--cached', '--diff-filter=ACMR'],
    ]) {
      addZ(runGit(cmd));
    }
  }
  addZ(runGit(['ls-files', '--others', '--exclude-standard', '-z']));
  return { files: [...out].sort((a, b) => a.localeCompare(b, 'en')) };
}

export function runCheckDiff(opts: { repoRoot: string; base?: string; files?: string[]; command?: 'lint' | 'check'; junit?: string; branch?: string }): GateResult & { extra: Record<string, any> } {
  const repoRoot = path.resolve(opts.repoRoot);
  const explicitFiles = opts.files && opts.files.length ? opts.files : null;
  let resolvedBase: string | undefined;
  let baseError: string | undefined;
  if (opts.base !== undefined) {
    const resolved = resolveCommitRef(repoRoot, opts.base);
    if (resolved.ok) resolvedBase = resolved.sha;
    else baseError = resolved.message;
  }
  const gitRes = baseError !== undefined
    ? { files: [] as string[], error: baseError }
    : (explicitFiles ? { files: [] as string[] } : getGitChangedFiles(repoRoot, resolvedBase));
  if (gitRes.error) {
    return {
      ok: false,
      exitCode: 2,
      command: 'check-diff',
      checkedCount: 0,
      files: [],
      findings: [finding('GATE-ENV-UNRECOGNIZED', 'cli', 1, `check-diff --base 校验失败（fail-closed）：${gitRes.error}`)],
      durationMs: 0,
      extra: { repoRoot, changedFiles: [], incrementalScopeCount: 0 },
    };
  }
  const changed = (explicitFiles || gitRes.files).map((f) => path.resolve(repoRoot, f));
  const existing = changed.filter((f) => fs.existsSync(f));
  // Incremental gate scope is governed Markdown documents under docs/. Code-only or config-only diffs have no doc gate target.
  const mdFiles = existing.filter((f) => {
    const rel = path.relative(repoRoot, f).replace(/\\/g, '/');
    return /\.md$/i.test(f) && rel.startsWith('docs/');
  });
  const changedRel = changed.map((f) => path.relative(repoRoot, f).replace(/\\/g, '/'));
  if (mdFiles.length === 0) {
    return {
      ok: true,
      exitCode: 0,
      command: 'check-diff',
      checkedCount: 0,
      files: [],
      findings: [],
      durationMs: 0,
      extra: {
        repoRoot,
        changedFiles: changedRel,
        incrementalScopeCount: 0,
        skippedReason: 'no-governed-markdown-changes',
        note: '变更文件不包含 docs/ 下的 Markdown 受治理文档：本次增量工作流门禁跳过（纯代码/配置 MR 仍须通过项目自身 CI 测试，不得据此声称文档门禁已全量验证）',
      },
    };
  }
  const scopePaths = mdFiles;
  const command = opts.command || 'check';
  const res = runGate({
    command,
    repoRoot,
    paths: scopePaths,
    branch: opts.branch,
    junit: opts.junit,
  });
  const extra: Record<string, any> = { ...(res.extra || {}), changedFiles: changedRel, incrementalScopeCount: scopePaths.length };
  return { ...res, command: 'check-diff', extra };
}

// ---------------- Metrics & Wilson 95% CI ----------------

export function wilsonInterval(k: number, n: number, z = 1.96): { k: number; n: number; rate: number | null; lower: number | null; upper: number | null } {
  if (!Number.isFinite(n) || n <= 0) return { k: 0, n: 0, rate: null, lower: null, upper: null };
  const count = Math.max(0, Math.min(n, k));
  const p = count / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z / denom) * Math.sqrt((p * (1 - p)) / n + (z2 / (4 * n * n)));
  const round4 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
  return { k: count, n, rate: Math.round(p * 10000) / 10000, lower: round4(center - half), upper: round4(center + half) };
}

export interface MetricsComputeResult {
  ok: boolean;
  command: 'metrics';
  generatedAt: string;
  baselineFrozen: boolean;
  baselineUntouched: boolean;
  claimed100xSupported: boolean;
  baselineData: any | null;
  metrics: Record<string, any>;
  rework?: any;
  honestyNotes: string[];
  markdown: string;
  writtenPath: string | null;
}

export function computeBaselineSha(obj: Record<string, any>): string {
  const clone = JSON.parse(JSON.stringify(obj));
  delete clone.sha256;
  return 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(clone)).digest('hex');
}

export function computeMetrics(opts: { repoRoot: string; input?: any; inputPath?: string; outPath?: string; write?: boolean; freezeBaseline?: boolean }): MetricsComputeResult {
  const repoRoot = path.resolve(opts.repoRoot);
  const sdlcDir = path.join(repoRoot, '.sdlc');
  // Do not create .sdlc on read-only metrics computation; write paths use atomicWriteText which ensures the directory lazily.

  let input: any = opts.input || {};
  const inPath = opts.inputPath ? path.resolve(opts.inputPath) : path.join(sdlcDir, 'metrics-input.json');
  if (!opts.input && fs.existsSync(inPath)) {
    input = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  }

  const baselinePath = path.join(sdlcDir, 'metrics-baseline.json');
  let baselineData: any = null;
  let baselineFrozen = false;
  let baselineUntouched = true;

  if (fs.existsSync(baselinePath)) {
    baselineData = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    if (baselineData.sha256) {
      const expectSha = computeBaselineSha(baselineData);
      if (expectSha !== baselineData.sha256) baselineUntouched = false;
    }
    baselineFrozen = true;
  }
  if (opts.freezeBaseline) {
    if (fs.existsSync(baselinePath)) {
      // Never overwrite an existing frozen baseline
      baselineFrozen = true;
      baselineUntouched = baselineUntouched && true;
    } else {
      const snap = JSON.parse(JSON.stringify(input.baseline || {}));
      snap.frozenAt = new Date().toISOString();
      snap.dataSource = snap.dataSource || 'pre-pilot-frozen';
      snap.sha256 = computeBaselineSha(snap);
      atomicWriteText(baselinePath, JSON.stringify(snap, null, 2) + '\n');
      baselineData = snap;
      baselineFrozen = true;
    }
  }

  const dataSource = input.dataSource || 'measured';
  const g = input.golden || {};
  const m = input.mutation || {};
  const e = input.escape || {};
  const r = input.review || {};
  const c = input.context || {};

  const sevLevels = ['P0', 'P1', 'P2'];
  const recallBySeverity: Record<string, any> = {};
  for (const s of sevLevels) {
    const tot = Number(g.totalBySeverity?.[s] || 0);
    const hit = Number(g.recalledBySeverity?.[s] || 0);
    recallBySeverity[s] = wilsonInterval(hit, tot);
  }
  const fpWilson = wilsonInterval(Number(g.falsePositiveCount || 0), Number(g.negativeTotal || 0));
  const mutTotalWilson = wilsonInterval(Number(m.killed || 0), Number(m.total || 0));
  const mutP0Wilson = wilsonInterval(Number(m.p0Killed || 0), Number(m.p0Total || 0));

  const escapeCount = Number(e.escapeCount || 0);
  const frTotal = Number(e.frTotal || 0);
  const eddWilson = wilsonInterval(escapeCount, frTotal);
  const per100Lower = eddWilson.lower !== null ? Math.round(eddWilson.lower * 10000) / 100 : null;
  const per100Upper = eddWilson.upper !== null ? Math.round(eddWilson.upper * 10000) / 100 : null;
  const eddByStage: Record<string, number> = {};
  for (const st of ['requirement', 'design', 'contract', 'task_pack', 'implementation', 'test', 'ops']) {
    eddByStage[st] = Number(e.byStage?.[st] || 0);
  }

  const reviewByType: Record<string, any> = {};
  const typeKeys = new Set<string>(Object.keys(r.byType || {}));
  for (const t of typeKeys) {
    const tot = Number(r.byType[t]?.independent || 0) + Number(r.byType[t]?.selfReview || 0) + Number(r.byType[t]?.unreviewed || 0);
    reviewByType[t] = {
      independent: wilsonInterval(Number(r.byType[t]?.independent || 0), tot),
      selfReviewShare: wilsonInterval(Number(r.byType[t]?.selfReview || 0), tot),
      total: tot,
    };
  }

  const samples = Array.isArray(c.samples) ? c.samples : [];
  const avgTokens = samples.length ? Math.round(samples.reduce((a: number, s: any) => a + Number(s.tokens || 0), 0) / samples.length) : null;
  const avgBaselineTokens = samples.length ? Math.round(samples.reduce((a: number, s: any) => a + Number(s.baselineTokens || 0), 0) / samples.length) : null;
  const dp = c.docpackVerify || {};
  const dpTotal = Number(dp.total || 0);
  const dpFirstOk = Number(dp.firstPassOk || 0);

  const baseEddPer100 = baselineData && baselineData.escape && baselineData.escape.frTotal > 0
    ? (Number(baselineData.escape.escapeCount || 0) / Number(baselineData.escape.frTotal)) * 100
    : null;
  const rw = computeReworkMetrics({ repoRoot });

  const honestyNotes: string[] = [];
  honestyNotes.push(`数据来源标识 dataSource="${dataSource}"：区分模型纸面推演(synthetic/simulation)与试点/生产实测(pilot/measured)，禁止将推演指标冒充线上实测。`);
  if (frTotal < 200) {
    honestyNotes.push(`当前观测 ${escapeCount} 例逃逸缺陷、样本量 ${frTotal} FR（少于 200–500 FR 统计显著门槛），每百 FR 逃逸密度 EDD 95% CI 上限为 ${per100Upper !== null ? per100Upper.toFixed(2) : 'N/A'}；尚未达到统计显著，不得对外宣称“已实测压降 100 倍”。`);
  }
  const isMeasuredDataSource = dataSource === 'measured' || dataSource === 'pilot';
  const baselineDs = String(baselineData?.dataSource || 'measured');
  const isMeasuredBaselineSource = baselineDs === 'measured' || baselineDs === 'pilot' || baselineDs === 'pre-pilot-frozen';
  const claimed100x = Boolean(
    baselineFrozen && baselineUntouched && isMeasuredDataSource && isMeasuredBaselineSource && frTotal >= 200
    && baseEddPer100 !== null && baseEddPer100 > 0 && per100Upper !== null && per100Upper < baseEddPer100 / 100,
  );
  if (baselineFrozen && baseEddPer100 !== null && baseEddPer100 > 0) {
    honestyNotes.push(`冻结基线 EDD=${baseEddPer100.toFixed(2)}/百FR，目标 100 倍压降对应 95% CI 上限须 < ${(baseEddPer100 / 100).toFixed(2)}/百FR：${claimed100x ? '当前数据在统计上支持（数据来自试点实测、样本量达标且基线于试点前冻结未篡改）' : '当前数据在统计上不支持该宣称'}（claimed100xSupported=${claimed100x}）。`);
  } else {
    honestyNotes.push('无试点前冻结基线 EDD（.sdlc/metrics-baseline.json 不存在或未含逃逸基线）：100 倍 EDD 压降目前仅是方案目标，须先冻结基线并用下游试点实测数据验证。');
  }
  if (baselineFrozen && !baselineUntouched) {
    honestyNotes.push('警告：.sdlc/metrics-baseline.json 的 sha256 自校验不匹配，文件可能被事后篡改！本结果标记 baselineUntouched=false，审计不可信。');
  }

  const metrics = {
    dataSource,
    '1_rule_recall_by_severity': recallBySeverity,
    '1_negative_false_positive_rate': fpWilson,
    '2_mutation_score_total': mutTotalWilson,
    '2_mutation_score_p0': mutP0Wilson,
    '3_escape_defect_density_per_100_fr': {
      count: escapeCount,
      frTotal,
      per100: frTotal > 0 ? Math.round((escapeCount / frTotal) * 10000) / 100 : null,
      ci95LowerPer100: per100Lower,
      ci95UpperPer100: per100Upper,
      wilson: eddWilson,
      byRootCauseStage: eddByStage,
      baselineEddPer100: baseEddPer100,
      claimed100xSupported: claimed100x,
    },
    '4_review_coverage_and_self_review_share_by_type': reviewByType,
    '5_context_and_docpack_efficiency': {
      avgContextTokens: avgTokens,
      avgBaselineTokens,
      reductionPct: avgTokens !== null && avgBaselineTokens ? Math.round(((avgBaselineTokens - avgTokens) / avgBaselineTokens) * 10000) / 100 : null,
      docpackVerifyFirstPassRate: wilsonInterval(dpFirstOk, dpTotal),
      crlfFalsePositives: Number(dp.crlfFalsePositives || 0),
      unrelatedEditFalsePositives: Number(dp.unrelatedEditFalsePositives || 0),
    },
    '6_rework_and_readability': {
      W: rw.observed.W, H: rw.observed.H, R: rw.observed.R_post, FPY: rw.observed.FPY,
      LPH: rw.observed.LPH, L: rw.observed.L, FPY_review: rw.observed.FPY_review,
      wilson_95_upper: rw.observed.wilson_95_upper, byPhase: rw.observed.byPhase,
      byRole: rw.observed.byRole, bySeverity: rw.observed.bySeverity,
      baselineR: rw.baseline?.r_baseline ?? null, requiredH: rw.target?.required_handoffs_if_zero_events ?? null,
      claimedRework100xSupported: rw.claimedRework100xSupported, claim_status: rw.claim_status, claim_blockers: rw.claim_blockers,
    },
  };

  const fmtP = (p: number | null) => (p === null ? 'N/A' : `${(p * 100).toFixed(1)}%`);
  const mdLines = [
    '# SDLC 质量度量看板（Wilson 95% 置信区间）',
    '',
    `生成时间：${new Date().toISOString()} · 数据来源：${dataSource} · 基线已冻结：${baselineFrozen ? '是' : '否'} · 基线未被篡改：${baselineUntouched ? '是' : '否（校验失败）'}`,
    '',
    '## 一、六项核心周指标',
    '',
    '| 指标 | 观测值 | Wilson 95% CI |',
    '|---|---|---|',
    ...sevLevels.map((s) => {
      const w = recallBySeverity[s];
      return `| ${s} 规则/Golden 召回率 | ${fmtP(w.rate)}（${w.k}/${w.n}） | ${w.lower !== null ? `[${fmtP(w.lower)}, ${fmtP(w.upper)}]` : 'N/A（分母为 0）'} |`;
    }),
    `| 负样本误报率 | ${fmtP(fpWilson.rate)}（${fpWilson.k}/${fpWilson.n}） | ${fpWilson.lower !== null ? `[${fmtP(fpWilson.lower)}, ${fmtP(fpWilson.upper)}]` : 'N/A'} |`,
    `| 变异测试总分（击杀率） | ${fmtP(mutTotalWilson.rate)}（${mutTotalWilson.k}/${mutTotalWilson.n}） | ${mutTotalWilson.lower !== null ? `[${fmtP(mutTotalWilson.lower)}, ${fmtP(mutTotalWilson.upper)}]` : 'N/A'} |`,
    `| 变异测试 P0 分 | ${fmtP(mutP0Wilson.rate)}（${mutP0Wilson.k}/${mutP0Wilson.n}） | ${mutP0Wilson.lower !== null ? `[${fmtP(mutP0Wilson.lower)}, ${fmtP(mutP0Wilson.upper)}]` : 'N/A'} |`,
    `| 每百 FR 逃逸缺陷密度 EDD | ${frTotal > 0 ? (escapeCount / frTotal * 100).toFixed(2) : 'N/A'}（${escapeCount}/${frTotal}） | ${per100Lower !== null ? `[${per100Lower.toFixed(2)}, ${per100Upper!.toFixed(2)}]` : 'N/A'} |`,
    `| 上下文平均 token 数 | ${avgTokens ?? 'N/A'}（基线 ${avgBaselineTokens ?? 'N/A'}） | 节省比例 ${metrics['5_context_and_docpack_efficiency'].reductionPct ?? 'N/A'}% |`,
    `| docpack verify 快照一次通过率 | ${fmtP(metrics['5_context_and_docpack_efficiency'].docpackVerifyFirstPassRate.rate)}（${dpFirstOk}/${dpTotal}） | CRLF 误报=${Number(dp.crlfFalsePositives || 0)}，无关修改误报=${Number(dp.unrelatedEditFalsePositives || 0)} |`,
    '',
    '## 二、分类型评审覆盖与 self-review 占比',
    '',
    '| 文档类型 | 独立评审覆盖率（95% CI） | self-review 占比（95% CI） | 样本数 |',
    '|---|---|---|---|',
    ...Object.entries(reviewByType).map(([t, v]: [string, any]) => `| ${t} | ${fmtP(v.independent.rate)} [${fmtP(v.independent.lower)}, ${fmtP(v.independent.upper)}] | ${fmtP(v.selfReviewShare.rate)} [${fmtP(v.selfReviewShare.lower)}, ${fmtP(v.selfReviewShare.upper)}] | ${v.total} |`),
    '',
    '## 三、逃逸根因阶段分解（root_cause_stage）',
    '',
    '| 根因阶段 | 逃逸例数 |',
    '|---|---|',
    ...Object.entries(eddByStage).map(([k, v]) => `| ${k} | ${v} |`),
    '',
    '## 四、返工率与可读性（1/100 目标，严格口径）',
    '',
    `- 观察窗：${rw.window_days} 天；H=${rw.observed.H}，W=${rw.observed.W}，R_rework=${rw.observed.R_post ?? 'N/A'}，FPY=${rw.observed.FPY ?? 'N/A'}，LPH=${rw.observed.LPH ?? 'N/A'}（L=${rw.observed.L}），Wilson 95% 上限=${rw.observed.wilson_95_upper}`,
    `- 基线 R_baseline=${rw.baseline?.r_baseline ?? 'N/A'}，目标 R_post ≤ ${rw.target?.r_target ?? 'N/A'}，零事件所需 H≥${rw.target?.required_handoffs_if_zero_events ?? 'N/A'}，样本充足=${rw.target?.sample_size_sufficient ?? false}`,
    `- claimedRework100xSupported=${rw.claimedRework100xSupported}（claim_status=${rw.claim_status}）；在未满足全部门槛前仅表述为“目标：返工率降至原水平 1/100；验证进行中”。`,
    ...(rw.claim_blockers.length ? rw.claim_blockers.map((b: string) => `  - 阻断项：${b}`) : []),
    `- 可读性 A 率：评审可读性评分以 review-submit/Critic RD-01..RD-12 记录为准；当前仓库缺少人类 5 问实测时不得报告为已验证。`,
    '',
    '## 五、诚实性声明与统计显著性判定',
    '',
    ...honestyNotes.map((n) => `- ${n}`),
    '',
    `- 返工归因：${rw.note}`,
    '',
  ];

  const markdown = mdLines.join('\n');
  let writtenPath: string | null = null;
  if (opts.write) {
    const dest = path.resolve(opts.outPath || path.join(sdlcDir, 'metrics-report.md'));
    atomicWriteText(dest, markdown);
    writtenPath = dest;
    try {
      const jsonDest = dest.replace(/\.md$/i, '.json');
      atomicWriteText(jsonDest, JSON.stringify({ generatedAt: new Date().toISOString(), baselineFrozen, baselineUntouched, claimed100xSupported: claimed100x, metrics, rework: rw, honestyNotes }, null, 2) + '\n');
    } catch { /* JSON report companion is best-effort; markdown is authoritative */ }
  }

  return {
    ok: true,
    command: 'metrics',
    generatedAt: new Date().toISOString(),
    baselineFrozen,
    baselineUntouched,
    claimed100xSupported: claimed100x,
    baselineData,
    metrics,
    rework: rw,
    honestyNotes,
    markdown,
    writtenPath,
  };
}
