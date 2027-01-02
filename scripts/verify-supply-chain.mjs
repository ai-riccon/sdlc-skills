#!/usr/bin/env node
/**
 * 供应链与发布一致性核验（v4.0，node scripts/verify-supply-chain.mjs）
 *
 * 零第三方网络依赖（仅 Node 内置模块 + 仓库已安装的 tools/gate/node_modules 中 yaml/typescript）。
 * 退出码：0 全部通过；1 存在漂移或安全风险；2 环境/文件缺失/未捕获异常。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { builtinModules, createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'tools', 'gate', 'package.json'));
let YAML = null;
try { YAML = require('yaml'); } catch { YAML = null; }
let TS = null;
try { TS = require('typescript'); } catch { TS = null; }

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const dirHasFiles = (rel) => {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return false;
  const st = fs.statSync(abs);
  if (st.isFile()) return true;
  return st.isDirectory() && fs.readdirSync(abs).length > 0;
};

const checks = [];
const record = (id, ok, detail, failures = []) => {
  checks.push({ id, ok: Boolean(ok), detail, failures: failures.slice(0, 30) });
};

try {
  // ---------------------------------------------------------------- 1. 版本一致性
  const meta = readJson('contracts/meta.json');
  const gatePkg = readJson('tools/gate/package.json');
  const kitPolicy = readJson('sdlc-install/assets/kit-policy.json');
  const lock = readJson('tools/gate/package-lock.json');
  const typesDoc = readJson('contracts/docs/types.json');
  const sectionSpecs = readJson('contracts/docs/section-specs.json');
  const phases = readJson('contracts/workflow/phases.json');
  const reviewContract = readJson('contracts/review/review.json');
  const manifestRaw = readText('manifest.yaml');
  const manifest = YAML ? YAML.parse(manifestRaw) : {
    version: (manifestRaw.match(/^version:\s*["']?([^"'\s]+)["']?/m) || [])[1],
    kitVersion: (manifestRaw.match(/^kitVersion:\s*["']?([^"'\s]+)["']?/m) || [])[1],
    skills: (manifestRaw.split(/^skills:\s*$/m)[1] || '').split('\n').map((l) => l.trim().match(/^-\s+(.+)$/)).filter(Boolean).map((m) => m[1].trim()),
  };
  const ver = meta.packVersion;
  const verMismatches = [];
  const expectEq = (label, actual, expected) => { if (String(actual) !== String(expected)) verMismatches.push(`${label}=${actual} ≠ ${expected}`); };
  expectEq('contracts/meta.json packVersion', meta.packVersion, '4.1.0');
  expectEq('contracts/meta.json kitVersion', meta.kitVersion, '4.1.0');
  expectEq('contracts/meta.json templateVersion', meta.templateVersion, 'v4.0');
  expectEq('manifest.yaml version', manifest.version, meta.packVersion);
  expectEq('manifest.yaml kitVersion', manifest.kitVersion, meta.kitVersion);
  expectEq('kit-policy.json packVersion', kitPolicy.packVersion, meta.packVersion);
  expectEq('kit-policy.json kitVersion', kitPolicy.kitVersion, meta.kitVersion);
  expectEq('kit-policy.json templateVersion', kitPolicy.templateVersion, meta.templateVersion);
  expectEq('tools/gate/package.json version', gatePkg.version, meta.packVersion);
  expectEq('package-lock root version', lock.version, meta.packVersion);
  expectEq('package-lock packages[""] version', lock.packages?.['']?.version, meta.packVersion);
  expectEq('contracts/docs/types.json version', typesDoc.version, meta.templateVersion);
  expectEq('contracts/docs/section-specs.json version', sectionSpecs.version, meta.packVersion);
  expectEq('contracts/workflow/phases.json version', phases.version, meta.packVersion);
  expectEq('contracts/review/review.json version', reviewContract.version, meta.packVersion);
  if (!Number.isInteger(meta.minNodeMajor) || meta.minNodeMajor < 20) verMismatches.push(`minNodeMajor 异常：${meta.minNodeMajor}`);
  expectEq('tools/gate/package.json engines.node', gatePkg.engines?.node, `>=${meta.minNodeMajor}`);
  record('VER-CONSISTENCY', verMismatches.length === 0,
    `pack=${meta.packVersion}, kit=${meta.kitVersion}, template=${meta.templateVersion}, minNode=${meta.minNodeMajor}`, verMismatches);

  // ---------------------------------------------------------------- 2. 17 个技能 SKILL.md
  const skillFails = [];
  const skillNames = manifest.skills || [];
  if (skillNames.length !== 17) skillFails.push(`manifest.skills 数量=${skillNames.length}，期望 17`);
  for (const name of skillNames) {
    const rel = `${name}/SKILL.md`;
    if (!exists(rel)) { skillFails.push(`缺少 ${rel}`); continue; }
    const buf = fs.readFileSync(path.join(ROOT, rel));
    if (buf.length >= 8192) skillFails.push(`${rel} 大小 ${buf.length} 字节 ≥ 8192（必须 <8KB）`);
    const txt = buf.toString('utf8').replace(/\r\n/g, '\n');
    const fmMatch = txt.match(/^---\n([\s\S]*?)\n---/);
    if (!fmMatch) { skillFails.push(`${rel} 缺少 YAML frontmatter`); continue; }
    let fm = {};
    try { fm = YAML ? YAML.parse(fmMatch[1]) : {}; } catch (e) { skillFails.push(`${rel} frontmatter YAML 解析失败：${e.message}`); continue; }
    const fmVer = YAML ? fm.version : (fmMatch[1].match(/^version:\s*["']?([^"'\s]+)["']?/m) || [])[1];
    const fmName = YAML ? fm.name : (fmMatch[1].match(/^name:\s*["']?([^"'\s]+)["']?/m) || [])[1];
    const fmDesc = YAML ? fm.description : (fmMatch[1].match(/^description:\s*(.+)$/m) || [])[1];
    if (String(fmVer) !== String(meta.packVersion)) skillFails.push(`${rel} version=${fmVer} ≠ ${meta.packVersion}`);
    if (fmName !== name) skillFails.push(`${rel} name=${fmName} ≠ 目录名 ${name}`);
    if (!String(fmDesc || '').trim()) skillFails.push(`${rel} 缺少 description`);
  }
  const excludedRoots = new Set(['node_modules', '.git', '.github', 'tools', 'scripts', 'contracts', 'evals', 'sdlc-install', 'docs', 'adapters', 'examples']);
  for (const d of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!d.isDirectory() || excludedRoots.has(d.name)) continue;
    if (fs.existsSync(path.join(ROOT, d.name, 'SKILL.md')) && !skillNames.includes(d.name)) {
      skillFails.push(`未在 manifest.yaml 登记的 SKILL.md：${d.name}/SKILL.md`);
    }
  }
  for (const legacyDir of ['grilling', 'test-driven-development']) {
    if (exists(legacyDir)) skillFails.push(`不应存在未加前缀的旧技能目录：${legacyDir}`);
  }
  record('SKILL-17-MANIFEST', skillFails.length === 0,
    `manifest 登记 ${skillNames.length} 个技能，全部 <8192B 且 frontmatter version=${ver}`, skillFails);

  // ---------------------------------------------------------------- 3. bundle dist ↔ kit
  const distGateRel = 'tools/gate/dist/sdlc-gate.cjs';
  const kitGateRel = 'sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs';
  const bundleFails = [];
  const bundleHashes = {};
  for (const [a, b] of [[distGateRel, kitGateRel]]) {
    const pa = path.join(ROOT, a), pb = path.join(ROOT, b);
    if (!fs.existsSync(pa) || !fs.existsSync(pb)) { bundleFails.push(`缺少 bundle：${!fs.existsSync(pa) ? a : b}`); continue; }
    const ha = sha256File(pa), hb = sha256File(pb);
    bundleHashes[a] = `sha256:${ha}`;
    if (ha !== hb) bundleFails.push(`${a} 与 ${b} 哈希不一致（须先运行 node tools/gate/scripts/build.mjs）`);
  }
  const kitScriptsDir = path.join(ROOT, 'sdlc-install/assets/kit/docs/00-governance/scripts');
  const cjsInKit = fs.readdirSync(kitScriptsDir).filter((f) => f.endsWith('.cjs') || f.endsWith('.ps1')).sort();
  if (JSON.stringify(cjsInKit) !== JSON.stringify(['sdlc-gate.cjs'])) bundleFails.push(`kit scripts 目录清单异常：${cjsInKit.join(', ')}`);
  if (exists('tools/gate/dist/sdlc-context.cjs')) bundleFails.push('tools/gate/dist 不应保留旧 sdlc-context.cjs');
  record('BUNDLE-KIT-SYNC', bundleFails.length === 0,
    'dist/sdlc-gate.cjs 与 kit 内 sdlc-gate.cjs 字节一致；kit scripts 仅 sdlc-gate.cjs', bundleFails);

  // ---------------------------------------------------------------- 4. bundle 仅 Node 内置依赖
  const builtinSet = new Set([...builtinModules, ...builtinModules.map((m) => 'node:' + m)]);
  const extReqFails = [];
  const seenExternal = new Set();
  if (!TS) extReqFails.push('缺少 typescript（tools/gate devDependencies），无法进行 bundle require AST 审计');
  for (const rel of ['tools/gate/dist/sdlc-gate.cjs', 'tools/gate/dist/sdlc-lib.cjs']) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) { if (rel.endsWith('sdlc-gate.cjs')) extReqFails.push(`缺少构建产物 ${rel}`); continue; }
    if (!TS) continue;
    const src = TS.createSourceFile(p, fs.readFileSync(p, 'utf8'), TS.ScriptTarget.Latest, true, TS.ScriptKind.JS);
    const visit = (node) => {
      if (TS.isCallExpression(node) && TS.isIdentifier(node.expression) && node.expression.text === 'require' && node.arguments.length >= 1) {
        const a0 = node.arguments[0];
        if (TS.isStringLiteralLike(a0)) {
          const spec = a0.text;
          if (spec.startsWith('.') || path.isAbsolute(spec)) extReqFails.push(`${rel} 含相对/绝对路径 require('${spec}')`);
          else {
            seenExternal.add(spec);
            if (!builtinSet.has(spec)) extReqFails.push(`${rel} 含未内联第三方外部依赖 require('${spec}')`);
          }
        } else {
          extReqFails.push(`${rel} 含动态表达式 require(...)，静态不可审计`);
        }
      }
      TS.forEachChild(node, visit);
    };
    visit(src);
  }
  record('BUNDLE-BUILTINS-ONLY', extReqFails.length === 0,
    `真实代码外部 require 模块=${[...seenExternal].sort().join(', ') || '(无)'}，全部为 Node 内置模块`, extReqFails);

  // ---------------------------------------------------------------- 5. 隔离自包含实证
  {
    const iso = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-sc-iso-'));
    const isoFails = [];
    try {
      const bundleDst = path.join(iso, 'sdlc-gate.cjs');
      if (!exists(distGateRel)) {
        isoFails.push('缺少 tools/gate/dist/sdlc-gate.cjs（先运行 node tools/gate/scripts/build.mjs）');
      } else {
        fs.copyFileSync(path.join(ROOT, distGateRel), bundleDst);
        const repo = path.join(iso, 'repo');
        fs.mkdirSync(path.join(repo, 'docs', 'requirements'), { recursive: true });
        fs.writeFileSync(path.join(repo, 'docs', 'requirements', 'prd-100-iso.md'), [
          '---', 'code: PRD-100', 'template_version: v4.0', 'title: 隔离自检文档', '---', '',
          '# 隔离自检文档', '', '## 1. 项目背景与目标', '', '隔离自检验证 bundle 自包含。', '',
        ].join('\n'), 'utf8');
        const run = (args) => spawnSync(process.execPath, [bundleDst, ...args], {
          cwd: iso, encoding: 'utf8', timeout: 60000, maxBuffer: 16 * 1024 * 1024,
        });
        const verRes = run(['version', '--json']);
        if (verRes.status !== 0) isoFails.push(`隔离 version 失败 exit=${verRes.status}: ${String(verRes.stderr || verRes.stdout).slice(0, 200)}`);
        else {
          try {
            const vj = JSON.parse(verRes.stdout);
            if (vj.packVersion !== meta.packVersion || vj.kitVersion !== meta.kitVersion) isoFails.push(`隔离 version 版本不符：${verRes.stdout.slice(0, 200)}`);
          } catch { isoFails.push(`隔离 version 输出非 JSON：${verRes.stdout.slice(0, 200)}`); }
        }
        const packRes = run(['review', 'pack', '--file', 'docs/requirements/prd-100-iso.md', '--repo-root', repo, '--json']);
        if (packRes.status !== 0 || String(packRes.stderr || '').includes('Cannot find module')) {
          isoFails.push(`隔离 review pack 失败 exit=${packRes.status}: ${String(packRes.stderr || packRes.stdout).slice(0, 240)}`);
        } else {
          let pack = null;
          try { pack = JSON.parse(packRes.stdout); } catch { isoFails.push(`隔离 review pack 输出非 JSON：${packRes.stdout.slice(0, 200)}`); }
          if (pack) {
            if (!/^sha256:[0-9a-f]{64}$/.test(pack.target_hash || '')) isoFails.push(`隔离 review pack target_hash 异常：${pack.target_hash}`);
            if (!Array.isArray(pack.dimensions) || pack.dimensions.length !== 6) isoFails.push('隔离 review pack 审查维度数不为 6');
            const reportPath = path.join(iso, 'report.json');
            fs.writeFileSync(reportPath, JSON.stringify({
              schema_version: 'critic-report/v1', target: pack.target, target_hash: pack.target_hash, verdict: 'pass', findings: [],
            }, null, 2), 'utf8');
            // 隔离自检只验证 bundle 自包含：临时关闭证据可信度强制项，再验证默认策略下缺证据提交被拒。
            const policyPath = path.join(repo, '.sdlc', 'review-policy.json');
            fs.mkdirSync(path.dirname(policyPath), { recursive: true });
            fs.writeFileSync(policyPath, JSON.stringify({
              schema_version: 1, sessionIsolation: 'off', requireStandardsEvidence: false,
              requireVerificationRuns: false, requireManualReview: false, junitMetadata: 'advisory',
            }, null, 2), 'utf8');
            const subRes = run(['review', 'submit', '--file', 'docs/requirements/prd-100-iso.md', '--report', reportPath, '--repo-root', repo, '--json']);
            const subOut = String(subRes.stdout || '') + String(subRes.stderr || '');
            if (subRes.status !== 0 || subOut.includes('Cannot find module')) isoFails.push(`隔离 review submit 失败 exit=${subRes.status}: ${subOut.slice(0, 240)}`);
            else {
              try {
                const sj = JSON.parse(subRes.stdout);
                if (!sj.ok || sj.blocking_count !== 0) isoFails.push(`隔离 review submit 结果异常：${subRes.stdout.slice(0, 200)}`);
              } catch { isoFails.push(`隔离 review submit 输出非 JSON：${subRes.stdout.slice(0, 200)}`); }
            }
            fs.rmSync(policyPath, { force: true });
            const strictRes = run(['review', 'submit', '--file', 'docs/requirements/prd-100-iso.md', '--report', reportPath, '--repo-root', repo, '--json']);
            const strictOut = String(strictRes.stdout || '') + String(strictRes.stderr || '');
            if (strictRes.status !== 1 || !strictOut.includes('REVIEW-SESSION-MISSING')) {
              isoFails.push(`隔离默认策略未拦截缺证据提交：exit=${strictRes.status} ${strictOut.slice(0, 200)}`);
            }
          }
        }
      }
    } catch (e) {
      isoFails.push(`隔离自包含测试异常：${e.message}`);
    } finally {
      try { fs.rmSync(iso, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    record('BUNDLE-ISOLATED-SELFCONTAINED', isoFails.length === 0,
      '无 node_modules 隔离目录中 version / review pack / review submit 均可运行（策略关闭时通过；默认策略下缺证据提交被 REVIEW-SESSION-MISSING 拒绝）', isoFails);
  }

  // ---------------------------------------------------------------- 6. 旧流程残留与资产删除
  const residueFails = [];
  const legacyRe = /\bactors\.yaml\b|\bowners\.yaml\b|\broles\.yaml\b|\bpermissions\.json\b|governance-seeds|sdlc-context|review-card|review_card|review-prepare|review-promot|\bapprove\b|\bapproval\b|\bhandoff\b|run[\s_-]?lease|\bROLE-UNAUTHORIZED|\bAPPROVAL-|exception-payload|audit_anchor|prompt_only|review-card|人工派发|终审卡|签批|决策人|人工评审|人工决策|人工确认|人工复核|人工结论|人工触发|由人执行|审批|批准|评审人|评审参与人|终审|负责人/i;
  const scanFiles = [];
  const walk = (rel, filter, out = []) => {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return out;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const p = path.join(abs, e.name);
      if (e.isDirectory()) walk(path.relative(ROOT, p).replace(/\\/g, '/'), filter, out);
      else if (filter(p)) out.push(path.relative(ROOT, p).replace(/\\/g, '/'));
    }
    return out;
  };
  scanFiles.push(...walk('tools/gate/src', (p) => p.endsWith('.ts')));
  for (const s of skillNames) if (exists(`${s}/SKILL.md`)) scanFiles.push(`${s}/SKILL.md`);
  scanFiles.push(...walk('sdlc-install/assets/kit/docs/standards', (p) => p.endsWith('.md') && !p.endsWith('AGENTS.md')));
  scanFiles.push(...walk('sdlc-install/assets/kit/docs/00-governance/templates', (p) => p.endsWith('.md')));
  for (const rel of scanFiles) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const m = text.match(legacyRe);
    if (m) residueFails.push(`${rel} 命中旧流程残留：${m[0]}`);
  }
  const removedPaths = [
    'tools/gate/src/approval-signature.ts', 'tools/gate/src/audit.ts', 'tools/gate/src/context.ts',
    'tools/gate/src/exception-core.ts', 'tools/gate/src/exceptions.ts', 'tools/gate/src/gov-tools.ts',
    'tools/gate/src/migrate.ts', 'tools/gate/src/review-chain.ts', 'tools/gate/src/review-orchestrator.ts',
    'tools/gate/src/review-schema.ts', 'tools/gate/src/runners.ts', 'tools/gate/src/verdict.ts',
    'tools/gate/src/metrics/rework.ts', 'tools/gate/src/rules/evidence.ts', 'tools/gate/src/rules/exec.ts',
    'tools/gate/src/rules/role-access.ts', 'tools/gate/src/rules/roles.ts', 'tools/gate/src/rules/workflow.ts',
    'scripts/check-pilot-readiness.mjs', 'scripts/check-promotion-evidence.mjs', 'scripts/collect-readability-pilot.mjs',
    'scripts/install-role-bundle.ps1', 'scripts/rehearse-v3-migration.mjs', 'scripts/run-full-flow-sim.mjs',
    'scripts/run-pilot-converge-closure.mjs', 'scripts/run-runner-equivalence.mjs', 'scripts/run-simulated-evals.mjs',
    'scripts/check-contract-enforcement.mjs', 'evals/run-golden-eval.mjs', 'evals/run-v21-eval.mjs',
    'examples/0to1-demo/run-full-flow.mjs',
    'contracts/roles/permissions.json', 'contracts/cards.generated.json', 'contracts/context-baselines.json',
    'contracts/conventions/status-machines.json',
    'sdlc-install/assets/kit/docs/00-governance/ownership-matrix.md',
    'sdlc-install/assets/kit/docs/00-governance/ssot-rules.md',
    'sdlc-install/assets/kit/docs/00-governance/design-decisions.md',
    'sdlc-install/assets/kit/docs/00-governance/error-codes.yaml',
    'sdlc-install/assets/kit/docs/00-governance/templates/review-prompt.md',
    'sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-context.cjs',
    'sdlc-install/assets/kit/docs/00-governance/scripts/doc-lint.ps1',
    'sdlc-install/assets/kit/docs/00-governance/scripts/doc-inventory.ps1',
    'sdlc-install/assets/kit/docs/00-governance/scripts/check-traceability.ps1',
    'sdlc-install/assets/kit/docs/00-governance/scripts/check-req-layering.ps1',
    'sdlc-install/assets/kit/docs/00-governance/scripts/docpack.ps1',
    'sdlc-install/assets/kit/docs/00-governance/scripts/build-dependency-index.ps1',
    'sdlc-install/assets/kit/docs/00-governance/scripts/sync-standards.ps1',
    'docs/user-guide/ci-audit-anchor.md',
    'docs/migration/v2-to-v2.1.md',
    'docs/migration/v2.1-to-v3.0.md',
    'docs/design/sdlc-skills-detailed-design-and-usage-guide.md',
    'docs/governance/org-decisions-v2.1.md',
  ];
  for (const rel of removedPaths) {
    if (fs.existsSync(path.join(ROOT, rel))) residueFails.push(`旧流程资产仍存在：${rel}`);
  }
  for (const rel of [
    'sdlc-install/assets/kit/docs/00-governance/governance-seeds',
    'sdlc-install/assets/kit/docs/examples', 'evals/golden', 'evals/fixtures', 'evals/pilot-evidence',
    'evals/reports', 'docs/user-guide/role-playbooks', 'docs/reports/archive',
  ]) {
    if (dirHasFiles(rel)) residueFails.push(`旧流程目录仍含文件：${rel}`);
  }
  record('LEGACY-FLOW-RESIDUE', residueFails.length === 0,
    `扫描 ${scanFiles.length} 个活动实现/技能/模板/规范文件与 ${removedPaths.length} 个已删路径：无旧流程残留`, residueFails);

  // ---------------------------------------------------------------- 7. CHANGELOG 当前版本段
  const changelog = readText('CHANGELOG.md');
  const changelogRe = new RegExp('^##\\s+v' + String(meta.packVersion).replace(/\./g, '\\.') + '\\b', 'm');
  const hasChangelogEntry = changelogRe.test(changelog);
  record('CHANGELOG-ENTRY', hasChangelogEntry,
    hasChangelogEntry ? `CHANGELOG.md 含 ## v${meta.packVersion} 段落` : `CHANGELOG.md 缺少 ## v${meta.packVersion} 段落`,
    hasChangelogEntry ? [] : [`缺少 ## v${meta.packVersion}`]);

  // ---------------------------------------------------------------- 8. lockfile
  const lockOk = Number(lock.lockfileVersion) === 3 && Boolean(lock.packages && lock.packages['']);
  record('NPM-LOCKFILE', lockOk,
    `lockfileVersion=${lock.lockfileVersion}，root=${lock.packages?.['']?.name || '(missing)'}@${lock.packages?.['']?.version || '(missing)'}`,
    lockOk ? [] : [`lockfileVersion=${lock.lockfileVersion} 或 packages[""] 不符合 lockfileVersion 3`]);

  // ---------------------------------------------------------------- 9. 产物无开发机绝对路径
  const forbiddenPatterns = [
    { label: 'D:\\Development 绝对路径', re: /D:(?:\\|\/)Development/ },
    { label: '用户目录 C:\\Users\\36906', re: /C:(?:\\|\/)Users(?:\\|\/)36906/ },
  ];
  const scanArtifacts = [
    'tools/gate/dist/sdlc-gate.cjs', 'tools/gate/dist/sdlc-lib.cjs',
    'sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs',
  ];
  const pathFails = [];
  for (const rel of scanArtifacts) {
    if (!exists(rel)) continue;
    const t = readText(rel);
    for (const fp of forbiddenPatterns) if (fp.re.test(t)) pathFails.push(`${rel} 含 ${fp.label}`);
  }
  record('NO-DEV-PATH-IN-ARTIFACTS', pathFails.length === 0,
    `扫描 ${scanArtifacts.length} 个构建产物/kit 脚本，无开发机绝对路径`, pathFails);

  // ---------------------------------------------------------------- 10. 全仓明文私钥 PEM 扫描
  const pemFails = [];
  let scannedFiles = 0;
  try {
    const gitFiles = execFileSync('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    }).split('\0').filter(Boolean);
    const pemRe = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\r\n]+(?:[A-Za-z0-9+/=]{20,}[\r\n]+){2,}-----END/g;
    for (const rel of gitFiles) {
      const abs = path.join(ROOT, rel);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      const st = fs.statSync(abs);
      if (st.size > 16 * 1024 * 1024) continue;
      const buf = fs.readFileSync(abs);
      if (buf.includes(0)) continue;
      scannedFiles++;
      if (pemRe.test(buf.toString('utf8'))) pemFails.push(rel);
    }
  } catch (e) {
    pemFails.push(`git 文件清单读取失败：${e.message}`);
  }
  record('NO-PLAINTEXT-PRIVATE-KEY', pemFails.length === 0,
    `扫描 ${scannedFiles} 个文本文件，无私钥 PEM 块`, pemFails);

  // ---------------------------------------------------------------- 输出
  const passed = checks.every((c) => c.ok);
  const report = {
    reportKind: 'sdlc-supply-chain-verify',
    generatedAt: new Date().toISOString(),
    packVersion: ver,
    passed,
    bundleSha256: bundleHashes,
    checks,
  };
  const outArgIdx = process.argv.indexOf('--out');
  if (outArgIdx >= 0 && process.argv[outArgIdx + 1]) {
    const outPath = path.resolve(process.argv[outArgIdx + 1]);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  for (const c of checks) {
    console.log(`[${c.ok ? 'PASS' : 'FAIL'}] ${c.id} — ${c.detail}`);
    for (const f of c.failures) console.log(`       - ${f}`);
  }
  console.log(`[supply-chain] ${passed ? 'ALL PASSED' : 'FAILED'}（${checks.filter((c) => c.ok).length}/${checks.length}）`);
  process.exit(passed ? 0 : 1);
} catch (e) {
  console.error(`[supply-chain] 执行异常：${e.stack || e.message}`);
  process.exit(2);
}
