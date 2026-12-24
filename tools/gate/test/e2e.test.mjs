import YAML from 'yaml';
/**
 * L3 端到端测试（真实 CLI 子进程 + 真实 install-kit.ps1 安装/升级/冲突链 + 完整评审签发与篡改链 + M2 诚实性门槛）
 *
 * 诚实与隔离边界：
 * - 所有写盘操作仅发生在 %TEMP% 下的隔离沙箱（进程退出自动清理），绝不触碰真实下游仓库或真实 ~/.agents/skills；
 * - 测试沙箱内的评审/签发角色均为合成测试夹具，明确不构成下游真实人类评审事实；
 * - 不调用外部付费 LLM。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  REPO_ROOT, KIT_ROOT, INSTALL_KIT_PS1, LIB,
  getUnitBase, trackDir, writeFileEnsured, readText,
  runPwshFile, runCli, initKitSandbox, writeOwnersAndRoles,
  renderDoc, makeCritic, runReviewAndApprove,
  removeFrontmatterBlock, setFrontmatterField, mustReplace, replaceLine, appendToSectionBody,
} from './helpers/fixtures.mjs';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function copySandbox(tag, srcRoot) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `sdlc-l3-${tag}-`));
  trackDir(root);
  fs.cpSync(srcRoot, root, { recursive: true });
  return root;
}

function snapshotHashes(rootDir, subRel = '') {
  const map = new Map();
  const start = path.join(rootDir, subRel);
  if (!fs.existsSync(start)) return map;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === '.git' || e.name === 'node_modules' || e.name === '.sdlc-backup') continue;
        walk(p);
      } else if (e.isFile()) {
        map.set(path.relative(rootDir, p).replace(/\\/g, '/'), sha256(fs.readFileSync(p)));
      }
    }
  };
  walk(start);
  return map;
}

function assertSnapshotsEqual(a, b, msg) {
  assert.equal(a.size, b.size, `${msg}：文件数量不一致 (${a.size} vs ${b.size})`);
  for (const [k, v] of a.entries()) {
    assert.equal(b.get(k), v, `${msg}：文件内容哈希变化 -> ${k}`);
  }
}

function runGateBundleIn(tmpRoot, args, { context = false, json = true } = {}) {
  const name = context ? 'sdlc-context.cjs' : 'sdlc-gate.cjs';
  const kitBundle = path.join(tmpRoot, 'docs/00-governance/scripts', name);
  const distBundle = path.join(REPO_ROOT, 'tools/gate/dist', name);
  const bundle = fs.existsSync(kitBundle) ? kitBundle : distBundle;
  const argv = [bundle, ...args];
  if (!args.includes('--repo-root') && !args.includes('--version') && !args.includes('version')) {
    argv.push('--repo-root', tmpRoot);
  }
  if (json && !args.includes('--json')) argv.push('--json');
  const r = spawnSync(process.execPath, argv, { cwd: tmpRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let parsed = null;
  if (json) {
    try { parsed = JSON.parse(r.stdout); } catch { /* early arg errors print text */ }
  }
  return { code: r.status ?? -1, stdout: r.stdout || '', stderr: r.stderr || '', json: parsed };
}

test('L3 端到端测试套件（真实子进程与真实安装器）', async (t) => {
  await t.test('L3-INSTALL-01 init 仅 replace 冲突阻断、managed 合并保留本地、living/seed 不覆盖、check 漂移检出', () => {
    // A. 预置自定义 AGENTS.md(managed) + living 文件 + replace 脚本冲突：不加 -BackupConflicts 必须 exit 2 且零写盘
    const conflictRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-conflict-'));
    trackDir(conflictRoot);
    const customAgents = '# 用户自定义 AGENTS\n\n绝不覆盖的用户规则。\n';
    writeFileEnsured(path.join(conflictRoot, 'AGENTS.md'), customAgents);
    const livingRel = 'docs/00-governance/traceability-matrix.md';
    const customLiving = '# 自定义追溯矩阵\n\nLOCAL_LIVING_CANARY 不得被 init 覆盖。\n';
    writeFileEnsured(path.join(conflictRoot, livingRel), customLiving);
    const replaceRel = 'docs/00-governance/scripts/doc-lint.ps1';
    const customReplace = '# LOCAL_REPLACE_CANARY 本地篡改脚本\n';
    writeFileEnsured(path.join(conflictRoot, replaceRel), customReplace);
    const beforeAgents = readText(path.join(conflictRoot, 'AGENTS.md'));

    const failInit = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'init', '-ProjectRoot', conflictRoot]);
    assert.equal(failInit.code, 2, `仅 replace 冲突未加 -BackupConflicts 应退出 2，实际=${failInit.code}\n${failInit.out.slice(-1200)}`);
    assert.equal(readText(path.join(conflictRoot, 'AGENTS.md')), beforeAgents, '冲突 init 失败时 AGENTS.md 字节被改动（违反零写盘承诺）');
    assert.equal(readText(path.join(conflictRoot, livingRel)), customLiving, '冲突 init 失败时 living 文件被改动（违反零写盘承诺）');
    assert.equal(fs.existsSync(path.join(conflictRoot, 'docs/00-governance/kit-manifest.json')), false, '冲突 init 预检失败后仍写了 kit-manifest.json');

    // B. 加 -BackupConflicts：replace 备份并覆盖；AGENTS 托管块合并保留自定义内容；living 文件绝不被覆盖
    const okInit = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'init', '-ProjectRoot', conflictRoot, '-BackupConflicts']);
    assert.equal(okInit.code, 0, `加 -BackupConflicts 后 init 应成功：\n${okInit.out.slice(-2000)}`);
    assert.ok(fs.existsSync(path.join(conflictRoot, 'docs/00-governance/kit-manifest.json')), 'init 后缺 kit-manifest.json');
    const mergedAgents = readText(path.join(conflictRoot, 'AGENTS.md'));
    assert.ok(mergedAgents.includes('绝不覆盖的用户规则') && mergedAgents.includes('LOCAL_LIVING_CANARY') === false, 'AGENTS managed 合并后丢失自定义内容');
    assert.ok(mergedAgents.includes('SDLC'), 'AGENTS 未包含 kit 托管块');
    assert.equal(readText(path.join(conflictRoot, livingRel)), customLiving, 'living 文件被 init 覆盖（-BackupConflicts 不应改变 living 合并策略）');
    assert.notEqual(readText(path.join(conflictRoot, replaceRel)), customReplace, 'replace 冲突在 -BackupConflicts 下应被 kit 版本覆盖');
    const backupRoot = path.join(conflictRoot, '.sdlc-backup');
    assert.ok(fs.existsSync(backupRoot), '缺少 .sdlc-backup 备份目录');
    const backupFiles = [];
    const walkBackup = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walkBackup(p); else backupFiles.push(p); } };
    walkBackup(backupRoot);
    assert.ok(backupFiles.some((p) => readText(p).includes('LOCAL_REPLACE_CANARY')), '被覆盖的 replace 文件未备份到 .sdlc-backup');

    // C. check 未改动应通过；篡改 replace 脚本后 check 必须非零（exit 1）检出漂移
    const cleanCheck = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'check', '-ProjectRoot', conflictRoot]);
    assert.equal(cleanCheck.code, 0, `干净安装 check 应 exit 0：\n${cleanCheck.out.slice(-1500)}`);
    const scriptAbs = path.join(conflictRoot, replaceRel);
    fs.writeFileSync(scriptAbs, readText(scriptAbs) + '\n# tampered-local-edit\n', 'utf8');
    const dirtyCheck = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'check', '-ProjectRoot', conflictRoot]);
    assert.equal(dirtyCheck.code, 1, `篡改 replace 脚本后 check 应 exit 1（漂移检出），实际=${dirtyCheck.code}`);

    // D. 无 replace 冲突时：init 无需 -BackupConflicts 即可安全合并 AGENTS（保留自定义内容），不覆盖 living/seed
    const mergeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-merge-'));
    trackDir(mergeRoot);
    writeFileEnsured(path.join(mergeRoot, 'AGENTS.md'), customAgents);
    writeFileEnsured(path.join(mergeRoot, livingRel), customLiving);
    const seedRel = 'docs/00-governance/gate-policy.json';
    const customSeed = JSON.stringify({ note: 'LOCAL_SEED_CANARY' }) + '\n';
    writeFileEnsured(path.join(mergeRoot, seedRel), customSeed);
    const mergeInit = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'init', '-ProjectRoot', mergeRoot]);
    assert.equal(mergeInit.code, 0, `无 replace 冲突 init 应成功（无需 -BackupConflicts）：\n${mergeInit.out.slice(-1500)}`);
    const merged2 = readText(path.join(mergeRoot, 'AGENTS.md'));
    assert.ok(merged2.includes('绝不覆盖的用户规则'), '无 -BackupConflicts 时 init 未保留 AGENTS 自定义内容');
    assert.equal(readText(path.join(mergeRoot, livingRel)), customLiving, 'living 文件被 init 覆盖');
    assert.equal(readText(path.join(mergeRoot, seedRel)), customSeed, 'seed 文件被 init 覆盖');
  });

  await t.test('L3-INSTALL-02 破坏性升级预检 exit 3 且预检零写盘', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-upg-'));
    trackDir(root);
    const init = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'init', '-ProjectRoot', root]);
    assert.equal(init.code, 0, `init 失败：${init.out.slice(-1000)}`);
    const manifestAbs = path.join(root, 'docs/00-governance/kit-manifest.json');
    const km = JSON.parse(readText(manifestAbs));
    km.kitVersion = '1.9.9';
    km.packVersion = '1.9.9';
    fs.writeFileSync(manifestAbs, JSON.stringify(km, null, 2) + '\n', 'utf8');
    const preSnap = snapshotHashes(root, 'docs');

    const upg = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'upgrade', '-ProjectRoot', root]);
    assert.equal(upg.code, 3, `破坏性升级未加 -ApplyMigration 应退出 3，实际=${upg.code}\n${upg.out.slice(-1500)}`);
    assertSnapshotsEqual(preSnap, snapshotHashes(root, 'docs'), '破坏性升级 exit 3 预检阶段发生了写盘');
  });

  await t.test('L3-CLI-01 bundle 版本一致、未知参数 fail-closed exit 2、多规则人类可读文本不崩溃', () => {
    const base = getUnitBase();
    const vGate = runGateBundleIn(base.root, ['version', '--json']);
    assert.equal(vGate.code, 0);
    assert.equal(vGate.json.packVersion, LIB.META.packVersion);

    const vCtx = runGateBundleIn(base.root, ['--version', '--json'], { context: true });
    assert.equal(vCtx.code, 0);
    assert.equal(vCtx.json.entry, 'sdlc-context');
    assert.equal(vCtx.json.packVersion, LIB.META.packVersion);

    const unk = runGateBundleIn(base.root, ['lint', '--definitely-unknown-flag-xyz'], { json: false });
    assert.equal(unk.code, 2, `未知参数必须 exit 2，实际=${unk.code}`);
    assert.ok((unk.stderr + unk.stdout).includes('未知参数'), '未知参数报错文案缺失');

    // 多规则同时命中时 formatGateText 必须正常聚合输出（防 byRule Map 误用为普通对象崩溃回归）
    const tmp = copySandbox('multirule', base.root);
    let bad = base.docsRaw.FEAT;
    bad = setFrontmatterField(bad, 'title', '<请填写标题占位符>');
    bad = mustReplace(bad, '## 3. 范围', '## 3. 范围被篡改标题');
    bad = setFrontmatterField(bad, 'status', 'bogus-status');
    writeFileEnsured(path.join(tmp, base.rels.FEAT), bad);
    const human = runGateBundleIn(tmp, ['lint', base.rels.FEAT], { json: false });
    assert.notEqual(human.code, 0, '含多处违规的 lint 应非零退出');
    assert.ok(!/TypeError|Cannot read propert/i.test(human.stderr), `人类可读模式发生崩溃：${human.stderr.slice(0, 500)}`);
    const ruleIdsOut = new Set((human.stdout.match(/[A-Z]+(?:-[A-Z0-9]+)+/g) || []));
    assert.ok(ruleIdsOut.size >= 2, `多规则文本汇总应展示 >=2 种规则编号，实际=${JSON.stringify([...ruleIdsOut])}`);
  });

  await t.test('L3-MIGRATE-01 migrate dry-run 零写盘、--write 字节幂等且不伪造 effective/approval', () => {
    const base = getUnitBase();
    const tmp = copySandbox('migrate', base.root);
    const targetRel = 'docs/requirements/auth/auth-feat-09-migrate-probe.md';
    let raw = renderDoc('FEAT', { code: 'FEAT-AUTH-09', rel: targetRel }).raw;
    raw = setFrontmatterField(raw, 'template_version', 'v1.5');
    raw = setFrontmatterField(raw, 'status', 'draft');
    raw = replaceLine(raw, /^\*\*模板版本\*\*[：:]/, '**模板版本**：v1.5');
    raw = replaceLine(raw, /^\*\*状态\*\*[：:]/, '**状态**：草稿');
    writeFileEnsured(path.join(tmp, targetRel), raw);

    // dry-run
    const beforeDry = sha256(readText(path.join(tmp, targetRel)));
    const dry = runGateBundleIn(tmp, ['migrate', targetRel]);
    assert.equal(dry.code, 0, `migrate dry-run 失败：${dry.stdout.slice(-800)} ${dry.stderr.slice(-500)}`);
    assert.equal(sha256(readText(path.join(tmp, targetRel))), beforeDry, 'migrate dry-run 改写了磁盘文件');
    const afterDryRaw = readText(path.join(tmp, targetRel));
    assert.ok(!/\nstatus:\s*effective\b/.test(afterDryRaw), 'dry-run 后不应变成 effective');

    // 首次 --write
    const w1 = runGateBundleIn(tmp, ['migrate', targetRel, '--write']);
    assert.equal(w1.code, 0, `migrate --write 失败：${w1.stdout.slice(-800)}`);
    const migratedRaw = readText(path.join(tmp, targetRel));
    assert.ok(!/\nstatus:\s*effective\b/.test(migratedRaw), 'migrate 不得把 draft 伪造为 effective');
    assert.ok(!/^approval:/m.test(migratedRaw), 'migrate 不得伪造 approval 签名块');

    // 二次 --write 必须字节幂等（全目录 SHA256 完全一致）
    const snap1 = snapshotHashes(tmp, 'docs');
    const w2 = runGateBundleIn(tmp, ['migrate', targetRel, '--write']);
    assert.equal(w2.code, 0, `二次 migrate --write 退出码非 0：${w2.stdout.slice(-500)}`);
    assertSnapshotsEqual(snap1, snapshotHashes(tmp, 'docs'), '二次 migrate --write 未满足字节级幂等');
  });

  await t.test('L3-DOCPACK-01 docpack verify / 上游变更检出 / refresh 恢复闭环', () => {
    const base = getUnitBase();
    const tmp = copySandbox('docpack', base.root);
    const v1 = runGateBundleIn(tmp, ['docpack', 'verify', '--task', 'TASK-AUTH-02-01']);
    assert.equal(v1.code, 0, `初始 docpack verify 应通过：${JSON.stringify(v1.json?.findings || v1.stdout).slice(0, 600)}`);

    // 修改上游 MOD 正文（状态仍保持 effective），生成区切片哈希应与当前上游不一致
    const modAbs = path.join(tmp, base.rels.MOD);
    fs.writeFileSync(modAbs, appendToSectionBody(base.docsRaw.MOD, '7. 业务规则清单', '新增一条用于触发切片快照差异的测试说明。'), 'utf8');
    const v2 = runGateBundleIn(tmp, ['docpack', 'verify', '--task', 'TASK-AUTH-02-01']);
    assert.notEqual(v2.code, 0, '上游正文变化后 docpack verify 未检出切片漂移');

    // 真实 refresh 落盘重建切片，再 verify 恢复通过
    const rf = runGateBundleIn(tmp, ['docpack', 'refresh', '--task', 'TASK-AUTH-02-01']);
    assert.equal(rf.code, 0, `docpack refresh 失败：${JSON.stringify(rf.json || rf.stdout).slice(0, 800)}`);
    const v3 = runGateBundleIn(tmp, ['docpack', 'verify', '--task', 'TASK-AUTH-02-01']);
    assert.equal(v3.code, 0, `refresh 后 docpack verify 仍失败：${JSON.stringify(v3.json?.findings || v3.stdout).slice(0, 600)}`);
  });

  await t.test('L3-REVIEW-01 review-pack 金丝雀零泄露 + 伪造汇总被重算否决 + 真实 approve 与篡改拦截', () => {
    const base = getUnitBase();
    const tmp = copySandbox('review', base.root);
    writeOwnersAndRoles(tmp);

    // 将 MOD 重置为未签发草稿（保持上游 PRD 不变），并注入自检金丝雀与 critic-exclude 块
    let mod = base.docsRaw.MOD;
    mod = removeFrontmatterBlock(mod, 'approval');
    mod = removeFrontmatterBlock(mod, 'review');
    mod = setFrontmatterField(mod, 'status', 'draft');
    mod = replaceLine(mod, /^\*\*状态\*\*[：:]/, '**状态**：草稿');
    mod = replaceLine(mod, /^\*\*评审\/确认\*\*/, '**评审/确认**：待评审');
    mod = replaceLine(mod, /^\*\*评审模式\*\*/, '**评审模式**：unreviewed');
    const modH2 = mod.split('\n').find((l) => l.startsWith('## ')).slice(3).trim();
    mod = appendToSectionBody(mod, modH2, [
      '> 自检说明：CANARY_SELF_DEFENSE_XYZ_999 不应进入 Critic 阅读正文',
      '',
      '<!-- critic-exclude:begin -->',
      'CANARY_HIDDEN_BLOCK_XYZ_888 也不应进入被审稿正文',
      '<!-- critic-exclude:end -->',
    ].join('\n'));
    writeFileEnsured(path.join(tmp, base.rels.MOD), mod);

    // 预检目标 lint 应无 error（金丝雀为非 H2 的合规引用/注释块）
    
const preLint = runGateBundleIn(tmp, ['lint', base.rels.MOD]);
    assert.equal(preLint.code, 0, `重置后目标 lint 存在 error，无法送审：${JSON.stringify((preLint.json?.findings || []).map(f => f.rule_id + ':' + f.message)).slice(0, 1000)}`);

    // 1. review-pack
    const rp = runGateBundleIn(tmp, ['review-pack', '--file', base.rels.MOD, '--mode', 'independent', '--reviewer', 'isolated-critic-e2e']);
    assert.equal(rp.code, 0, `review-pack 失败：${rp.stdout.slice(-800)} ${rp.stderr.slice(-400)}`);
    const packObj = rp.json.pack || JSON.parse(readText(rp.json.packPath));
    const stripped = String(packObj.target_text_stripped || '');
    assert.ok(!stripped.includes('CANARY_SELF_DEFENSE_XYZ_999'), '自检引用块金丝雀泄露进 Critic target_text_stripped');
    assert.ok(!stripped.includes('CANARY_HIDDEN_BLOCK_XYZ_888'), 'critic-exclude 块金丝雀泄露进 target_text_stripped');
    assert.equal(packObj.review_mode, 'independent');
    assert.equal((packObj.rubric_set || []).length, 6);

    // 2. P0 原子项 fail + 故意伪造 verdict_summary='pass' → submitReview 必须重算为“不通过”，且 approve 拒绝放行
    const rubricIds = packObj.rubric_set.map((r) => r.id);
    const itemsFail = rubricIds.map((id, idx) => ({
      rule_id: id,
      subject_id: packObj.target_code,
      verdict: idx === 0 ? 'fail' : 'pass',
      severity: idx === 0 ? 'P0' : 'P2',
      evidence: [{ file: packObj.target_path, anchor: idx === 0 ? '7. 业务规则清单' : id }],
      reason: idx === 0 ? 'E2E 合成测试：P0 语义规则阻断性反例（仅测试引擎重算机制）' : '其余项无违反实据',
    }));
    const criticFail = makeCritic(packObj, { items: itemsFail, reviewer: 'isolated-critic-e2e', verdictSummary: 'pass' });
    const cFailPath = path.join(tmp, '.sdlc', 'l3-critic-fail.json');
    writeFileEnsured(cFailPath, JSON.stringify(criticFail, null, 2));
    const subFail = runGateBundleIn(tmp, ['review-submit', '--file', base.rels.MOD, '--report', cFailPath, '--reviewer', 'isolated-critic-e2e']);
    assert.equal(subFail.code, 0, `review-submit（不通过报告落盘）退出码异常：${subFail.stdout.slice(-800)}`);
    assert.equal(subFail.json.reviewDecision, '不通过', 'P0 fail 时结论必须为“不通过”（即使模型伪造 verdict_summary=pass）');
    assert.notEqual(subFail.json.verdictSummary, 'pass', '伪造的 verdict_summary=pass 未被脚本重算纠正');

    const appAfterFail = runGateBundleIn(tmp, ['approve', '--file', base.rels.MOD, '--signer', '王芳']);
    assert.notEqual(appAfterFail.code, 0, '结论为“不通过”的评审后 approve 不得成功');

    // 3. 再次送审全 pass → approve 真实签发成功（同时测试非授权 signer 拒绝）
    const rp2 = runGateBundleIn(tmp, ['review-pack', '--file', base.rels.MOD, '--mode', 'independent', '--reviewer', 'isolated-critic-e2e']);
    assert.equal(rp2.code, 0, `二次 review-pack 失败：${rp2.stdout.slice(-600)}`);
    const pack2 = rp2.json.pack || JSON.parse(readText(rp2.json.packPath));
    const criticPass = makeCritic(pack2, { reviewer: 'isolated-critic-e2e' });
    const cPassPath = path.join(tmp, '.sdlc', 'l3-critic-pass.json');
    writeFileEnsured(cPassPath, JSON.stringify(criticPass, null, 2));
    const subPass = runGateBundleIn(tmp, ['review-submit', '--file', base.rels.MOD, '--report', cPassPath, '--reviewer', 'isolated-critic-e2e']);
    assert.equal(subPass.code, 0, `全 pass review-submit 失败：${subPass.stdout.slice(-900)}`);
    assert.equal(subPass.json.reviewDecision, '通过');

    // 上游 MOD 内容变更后按真实工程链同步下游：刷新 TASK 生成切片并更新下游 upstream 快照哈希
    const allTasksDir = path.join(tmp, "docs/tasks");
    const taskCodes = [];
    const walkMd = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walkMd(p);
        else if (e.name.endsWith(".md")) {
          const fm = YAML.parse(readText(p).split("---")[1]);
          if (fm && fm.code) taskCodes.push(fm.code);
        }
      }
    };
    walkMd(allTasksDir);
    for (const code of taskCodes) {
      const rf = runGateBundleIn(tmp, ["docpack", "refresh", "--task", code, "--allow-draft-upstream"]);
      assert.equal(rf.code, 0, "docpack refresh 失败(" + code + ")：" + rf.stdout.slice(-500));
    }
    for (let round = 0; round < 3; round++) {
      const lr = runGateBundleIn(tmp, ["lint"]);
      const stale = (lr.json && Array.isArray(lr.json.findings) ? lr.json.findings : []).filter((f) => f.rule_id === "UPSTREAM-STALE");
      if (!stale.length) break;
      const hashByCode = new Map();
      for (const f of stale) {
        const mc = String(f.message).match(/上游文档\s+(\S+)\s+已发生实质变更/);
        const mh = String(f.message).match(/当前=(sha256:[0-9a-f]{64})/);
        if (mc && mh) hashByCode.set(mc[1], mh[1]);
      }
      assert.ok(hashByCode.size > 0, "未能从 UPSTREAM-STALE 解析当前哈希：" + JSON.stringify(stale[0]));
      const docsDir = path.join(tmp, "docs");
      const visit = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) { visit(p); continue; }
          if (!e.name.endsWith(".md")) continue;
          const raw = readText(p);
          if (!raw.startsWith("---\n")) continue;
          const endIdx = raw.indexOf("\n---", 4);
          if (endIdx < 0) continue;
          const fm = YAML.parse(raw.slice(4, endIdx));
          if (!fm || !Array.isArray(fm.upstream)) continue;
          let changed = false;
          for (const u of fm.upstream) {
            if (u && u.code && hashByCode.has(u.code)) { u.content_sha256 = hashByCode.get(u.code); changed = true; }
          }
          if (changed) {
            const next = "---\n" + YAML.stringify(fm) + "---" + raw.slice(endIdx + 4);
            fs.writeFileSync(p, next, "utf8");
          }
        }
      };
      visit(docsDir);
    }
    const greenLint = runGateBundleIn(tmp, ["lint"]);
    const nonPendingErrors = (greenLint.json && Array.isArray(greenLint.json.findings) ? greenLint.json.findings : []).filter((f) => f.severity === "error" && f.rule_id !== "TASK-UPSTREAM-NOT-EFFECTIVE");
    assert.equal(nonPendingErrors.length, 0, "除待上游签发生效的 TASK-UPSTREAM-NOT-EFFECTIVE 外，其余 lint error 应归零：" + JSON.stringify(nonPendingErrors.map((f) => f.rule_id + ":" + f.message)).slice(0, 800));


    // 非 owners.yaml 登记代号 / 岗位码不可签发
    const badSigner = runGateBundleIn(tmp, ['approve', '--file', base.rels.MOD, '--signer', 'R10']);
    assert.notEqual(badSigner.code, 0, '角色代号 R10 不得作为人类签字人通过 approve');

    const okApprove = runGateBundleIn(tmp, ['approve', '--file', base.rels.MOD, '--signer', '王芳']);
    assert.equal(okApprove.code, 0, `真实七步链 approve 失败：${okApprove.stdout.slice(-1200)}`);
    const approvedRaw = readText(path.join(tmp, base.rels.MOD));
    assert.ok(approvedRaw.includes('status: effective'), 'approve 后目标应为 effective');

    // 4. 生效后篡改正文 → GATE-EFFECTIVE-TAMPERED 拦截
    fs.writeFileSync(path.join(tmp, base.rels.MOD), approvedRaw + '\n生效后未经变更审批偷偷追加的一句业务规则说明。\n', 'utf8');
    const tamperLint = runGateBundleIn(tmp, ['lint', base.rels.MOD]);
    assert.notEqual(tamperLint.code, 0, '篡改已生效正文后 lint 应非零退出');
    const ids = (tamperLint.json?.findings || []).map((f) => f.rule_id);
    assert.ok(ids.includes('GATE-EFFECTIVE-TAMPERED'), `预期命中 GATE-EFFECTIVE-TAMPERED，实际规则=${JSON.stringify([...new Set(ids)])}`);
  });

  await t.test('L3-EXEC-01 exec 门禁 CLI 退出码契约（分支/写域）', () => {
    const base = getUnitBase();
    const badBranch = runGateBundleIn(base.root, ['exec', 'branch', '--branch', 'main']);
    assert.notEqual(badBranch.code, 0, '在受保护分支 main 上 exec branch 应非零退出');
    const goodBranch = runGateBundleIn(base.root, ['exec', 'branch', '--branch', 'feat/auth/TASK-AUTH-02-01']);
    assert.equal(goodBranch.code, 0, `合法分支 exec branch 应通过：${JSON.stringify(goodBranch.json?.findings || goodBranch.stdout).slice(0, 400)}`);

    const badScope = runGateBundleIn(base.root, ['exec', 'scope', '--task', 'TASK-AUTH-02-01', '--files', 'src/main/java/pay/Other.java']);
    assert.notEqual(badScope.code, 0, '越界写文件 exec scope 应非零退出');
  });

  await t.test('L3-CONTEXT-01 context 装配与 sdlc-context 入口可用', () => {
    const base = getUnitBase();
    const r = runGateBundleIn(base.root, ['context', '--skill', 'sdlc-implement', '--task', 'TASK-AUTH-02-01']);
    assert.equal(r.code, 0, `context 子命令失败：${r.stderr.slice(0, 500)}`);
    const ctxText = r.stdout;
    assert.ok(ctxText.length > 200, 'context 装配结果过短');
    const direct = spawnSync(process.execPath, [path.join(REPO_ROOT, 'tools/gate/dist/sdlc-context.cjs'), '--skill', 'sdlc-implement', '--json'], { cwd: base.root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    assert.equal(direct.status, 0, `sdlc-context 直接执行失败：${(direct.stderr || '').slice(0, 500)}`);
  });

  await t.test('L3-METRICS-01 M2 诚实性门槛：非实测来源永不支持 100x 宣称；基线篡改 exit 3 且冻结不覆盖', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-metrics-'));
    trackDir(tmp);
    fs.mkdirSync(path.join(tmp, '.sdlc'), { recursive: true });
    const inputPath = path.join(tmp, 'metrics-input.json');
    const input = {
      dataSource: 'simulation',
      baseline: {
        dataSource: 'measured',
        escape: { escapeCount: 100, frTotal: 1000, byStage: { requirement: 50, implementation: 50 } },
      },
      escape: { escapeCount: 0, frTotal: 50000, byStage: {} },
      golden: { totalBySeverity: { P0: 10, P1: 10, P2: 10 }, recalledBySeverity: { P0: 10, P1: 10, P2: 10 }, falsePositiveCount: 0, negativeTotal: 50 },
      mutation: { killed: 100, total: 100, p0Killed: 50, p0Total: 50 },
      review: { byType: {} },
      context: { samples: [], docpackVerify: { total: 10, firstPassOk: 10 } },
    };
    fs.writeFileSync(inputPath, JSON.stringify(input, null, 2), 'utf8');

    const r1 = runGateBundleIn(tmp, ['metrics', '--input', inputPath, '--freeze-baseline']);
    assert.equal(r1.code, 0, `首次 metrics --freeze-baseline 失败：${r1.stdout.slice(-800)}`);
    assert.equal(r1.json.baselineFrozen, true);
    assert.equal(r1.json.baselineUntouched, true);
    const mKey = '3_escape_defect_density_per_100_fr';
    assert.equal(r1.json.claimed100xSupported, false, 'simulation 数据来源即使数值漂亮也不得支持 100x 宣称');
    assert.equal(r1.json.metrics[mKey].claimed100xSupported, false);

    // 冻结基线文件存在时再次 --freeze-baseline 绝不覆盖已有文件字节
    const baseFile = path.join(tmp, '.sdlc/metrics-baseline.json');
    const baseBytes = fs.readFileSync(baseFile);
    const r2 = runGateBundleIn(tmp, ['metrics', '--input', inputPath, '--freeze-baseline']);
    assert.equal(r2.code, 0);
    assert.ok(fs.readFileSync(baseFile).equals(baseBytes), '重复 --freeze-baseline 覆盖了已冻结基线');

    // 事后篡改基线 escapeCount 但不更新 sha256 → baselineUntouched=false 且 CLI exit 3
    const tampered = JSON.parse(baseBytes.toString('utf8'));
    tampered.escape.escapeCount = 1;
    fs.writeFileSync(baseFile, JSON.stringify(tampered, null, 2) + '\n', 'utf8');
    const r3 = runGateBundleIn(tmp, ['metrics', '--input', inputPath]);
    assert.equal(r3.code, 3, `基线哈希被篡改后 metrics 应退出 3，实际=${r3.code}`);
    assert.equal(r3.json.baselineUntouched, false);
    assert.equal(r3.json.claimed100xSupported, false);
  });

  await t.test('L3-KIT-LOCK-01 版本锁 INSTALL-VERSION-LOCK 在 CLI 子进程上返回退出码 2', () => {
    const base = getUnitBase();
    const tmp = copySandbox('lock', base.root);
    const kmAbs = path.join(tmp, 'docs/00-governance/kit-manifest.json');
    const km = JSON.parse(readText(kmAbs));
    km.kitVersion = '0.0.0-tampered';
    fs.writeFileSync(kmAbs, JSON.stringify(km, null, 2) + '\n', 'utf8');
    // 不传 --skip-kit-lock，真实开启 kit 版本锁
    const r = runGateBundleIn(tmp, ['lint', base.rels.FEAT, '--caller-pack-version', '2.0.0']);
    assert.equal(r.code, 2, `版本锁不一致应返回 exit 2，实际=${r.code}，输出=${r.stdout.slice(0, 400)}`);
    const ids = (r.json?.findings || []).map((f) => f.rule_id);
    assert.ok(ids.includes('INSTALL-VERSION-LOCK'), `预期命中 INSTALL-VERSION-LOCK，实际=${JSON.stringify(ids)}`);
  });

  await t.test('L3-GATE-FILTER-01 强制环境/版本规则不可被 --rules/--exclude-rules 过滤，未知 rule/exec action fail-closed', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-empty-filter-'));
    trackDir(empty);
    const r1 = runGateBundleIn(empty, ['lint', '--rules', 'DB-LOGIC-DELETE', '--skip-kit-lock']);
    assert.equal(r1.code, 2, `空仓 --rules DB-LOGIC-DELETE 必须 exit 2，实际=${r1.code}`);
    assert.ok((r1.json?.findings || []).some((f) => f.rule_id === 'GATE-ENV-NO-DOCS'), '强制规则 GATE-ENV-NO-DOCS 被 --rules 过滤掉');
    const r2 = runGateBundleIn(empty, ['lint', '--exclude-rules', 'GATE-ENV-NO-DOCS', '--skip-kit-lock']);
    assert.equal(r2.code, 2, `空仓 --exclude-rules GATE-ENV-NO-DOCS 必须 exit 2，实际=${r2.code}`);
    const r3 = runGateBundleIn(empty, ['lint', '--rules', 'NO-SUCH-RULE', '--skip-kit-lock']);
    assert.equal(r3.code, 2, `未知 rule_id 必须 exit 2，实际=${r3.code}`);
    assert.ok((r3.json?.findings || []).some((f) => f.rule_id === 'GATE-ENV-UNRECOGNIZED'), '未知 rule_id 未返回 GATE-ENV-UNRECOGNIZED');
    const r4 = runGateBundleIn(empty, ['exec', 'bogus', '--skip-kit-lock']);
    assert.equal(r4.code, 2, `未知 exec 子动作必须 exit 2，实际=${r4.code}`);
    assert.ok((r4.json?.findings || []).some((f) => f.rule_id === 'GATE-ENV-UNRECOGNIZED'), '未知 exec 子动作未返回 GATE-ENV-UNRECOGNIZED');

    // install.ps1 -Check 空目标目录必须 exit 1（防假绿）
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-install-check-'));
    trackDir(target);
    const checkEmpty = runPwshFile(path.join(REPO_ROOT, 'install.ps1'), ['-Target', target, '-Check']);
    assert.equal(checkEmpty.code, 1, `install.ps1 -Check 空目标目录应 exit 1，实际=${checkEmpty.code}`);
    const installOk = runPwshFile(path.join(REPO_ROOT, 'install.ps1'), ['-Target', target]);
    assert.equal(installOk.code, 0, `install.ps1 安装失败：${installOk.out.slice(-800)}`);
    const checkClean = runPwshFile(path.join(REPO_ROOT, 'install.ps1'), ['-Target', target, '-Check']);
    assert.equal(checkClean.code, 0, `安装后 install.ps1 -Check 应 exit 0，实际=${checkClean.code}\n${checkClean.out.slice(-800)}`);
    // Windows CI 的用户目录常含 8.3 短路径（如 RUNNER~1）；-Check 必须按真实相对路径比对而非按字符串长度截断
    const escapedTarget = target.replace(/'/g, "''");
    const shortOut = spawnSync('pwsh', ['-NoProfile', '-Command', `$fso=New-Object -ComObject Scripting.FileSystemObject; $fso.GetFolder('${escapedTarget}').ShortPath`], { encoding: 'utf8' });
    const shortTarget = (shortOut.stdout || '').trim();
    if (shortOut.status === 0 && shortTarget && shortTarget.toLowerCase() !== target.toLowerCase()) {
      const checkShort = runPwshFile(path.join(REPO_ROOT, 'install.ps1'), ['-Target', shortTarget, '-Check']);
      assert.equal(checkShort.code, 0, `8.3 短路径安装后 -Check 应 exit 0，实际=${checkShort.code}\n${checkShort.out.slice(-800)}`);
    }
  });

  await t.test('L3-EXEC-02 exec scope 路径归一化、缺 --task 拒绝、仓库外路径拒绝与规范目录禁改', () => {
    const base = getUnitBase();
    const good = runGateBundleIn(base.root, ['exec', 'scope', '--task', 'TASK-AUTH-02-01', '--files', 'src/main/java/auth/CardService.java']);
    assert.equal(good.code, 0, `合法写域文件被误判越界：${JSON.stringify(good.json?.findings || []).slice(0, 500)}`);
    const noTask = runGateBundleIn(base.root, ['exec', 'scope', '--files', 'src/main/java/auth/CardService.java']);
    assert.notEqual(noTask.code, 0, 'exec scope 缺 --task 应 fail-closed 非零退出');
    assert.ok((noTask.json?.findings || []).some((f) => /--task/.test(f.message)), '缺 --task 未给出明确错误');
    const outsideFile = path.join(os.tmpdir(), `sdlc-outside-${Date.now()}.java`);
    const outside = runGateBundleIn(base.root, ['exec', 'scope', '--task', 'TASK-AUTH-02-01', '--files', outsideFile]);
    assert.notEqual(outside.code, 0, '仓库外路径必须被拒绝');
    assert.ok((outside.json?.findings || []).some((f) => /不在项目仓库内/.test(f.message)), '仓库外路径未给出越界错误');
    const stdForbidden = runGateBundleIn(base.root, ['exec', 'scope', '--task', 'TASK-AUTH-02-01', '--files', 'docs/standards/AGENTS.md']);
    assert.notEqual(stdForbidden.code, 0, 'docs/standards/ 规范目录应命中禁改区');
  });

  await t.test('L3-CONTEXT-02 context 缺失/未知 skill 与不存在的 feature/task 必须 fail-closed exit 2', () => {
    const base = getUnitBase();
    const missingSkill = runGateBundleIn(base.root, ['context']);
    assert.equal(missingSkill.code, 2, `context 未传 --skill 应 exit 2，实际=${missingSkill.code}`);
    const unknownSkill = runGateBundleIn(base.root, ['context', '--skill', 'sdlc-not-a-skill']);
    assert.equal(unknownSkill.code, 2, `context 未知 skill 应 exit 2，实际=${unknownSkill.code}`);
    const badFeature = runGateBundleIn(base.root, ['context', '--skill', 'sdlc-to-requirements', '--feature', 'FEAT-NOPE-99']);
    assert.equal(badFeature.code, 2, `context 不存在 feature 应 exit 2，实际=${badFeature.code}`);
    assert.equal(badFeature.json?.ok, false, 'context 失败结果 ok 必须为 false');
    const badTask = runGateBundleIn(base.root, ['context', '--skill', 'sdlc-implement', '--task', 'TASK-NOPE-99']);
    assert.equal(badTask.code, 2, `context 不存在 task 应 exit 2，实际=${badTask.code}`);
    const good = runGateBundleIn(base.root, ['context', '--skill', 'sdlc-implement', '--task', 'TASK-AUTH-02-01']);
    assert.equal(good.code, 0, `合法 context 应 exit 0：${good.stdout.slice(0, 300)}`);
    assert.equal(good.json.cards.p0Coverage, 1, `P0 覆盖率应为 1，实际=${good.json.cards.p0Coverage}`);
    assert.equal(good.json.cards.p0Injected, good.json.cards.p0Total, 'p0Injected 与 p0Total 应一致');
  });

  await t.test('L3-DOCPACK-FILTER-01 slice_filter 按行过滤并持久化、build→verify 一致、verify 过滤参数不匹配拦截', () => {
    const base = getUnitBase();
    const tmp = copySandbox('dpfilter', base.root);
    const taskPath = path.join(tmp, base.rels.TASK);
    const featRel = base.rels.FEAT;
    let raw = readText(taskPath);
    raw = raw.replace(/\n\n## 3\./, `\n| FEAT-AUTH-01 | 上游特性需求 | ${featRel} | v1.0 | 已生效 | §4 | — |\n| FEAT-AUTH-01 | 上游特性需求 | ${featRel} | v1.0 | 已生效 | §6 | — |\n\n## 3.`);
    fs.writeFileSync(taskPath, raw, 'utf8');
    const b0 = runGateBundleIn(tmp, ['docpack', 'build', '--path', base.rels.TASK]);
    assert.equal(b0.code, 0, `基线 docpack build 失败：${b0.stdout.slice(0, 600)}`);
    let cur = readText(taskPath);
    assert.ok(cur.includes('| FR-AUTH-01-01 |') && cur.includes('| AC-AUTH-01-01 |'), '基线生成区应包含 FR/AC 行');

    const bNope = runGateBundleIn(tmp, ['docpack', 'build', '--path', base.rels.TASK, '--filter-module', 'MOD-NOPE']);
    assert.equal(bNope.code, 0, `filter-module 构建失败：${bNope.stdout.slice(0, 500)}`);
    cur = readText(taskPath);
    assert.ok(/slice_filter:/.test(cur), 'slice_filter 未持久化到任务包 frontmatter');
    assert.ok(!cur.includes('| FR-AUTH-01-01 |') && !cur.includes('| AC-AUTH-01-01 |'), 'MOD-NOPE 过滤后 FR/AC 行未被移除');
    const vPersisted = runGateBundleIn(tmp, ['docpack', 'verify', '--path', base.rels.TASK]);
    assert.equal(vPersisted.code, 0, `持久化过滤后 verify 应通过：${vPersisted.stdout.slice(0, 600)}`);
    const vMismatch = runGateBundleIn(tmp, ['docpack', 'verify', '--path', base.rels.TASK, '--filter-module', 'MOD-AUTH']);
    assert.equal(vMismatch.code, 1, 'verify 过滤参数与持久化不一致应 exit 1');
    assert.ok((vMismatch.json?.findings || []).some((f) => /slice_filter 不一致/.test(f.message)), 'verify 不一致缺少明确提示');

    const bAuth = runGateBundleIn(tmp, ['docpack', 'build', '--path', base.rels.TASK, '--filter-module', 'MOD-AUTH']);
    assert.equal(bAuth.code, 0, 'MOD-AUTH 过滤构建应成功');
    cur = readText(taskPath);
    assert.ok(cur.includes('| FR-AUTH-01-01 |') && cur.includes('| AC-AUTH-01-01 |'), 'MOD-AUTH 应保留同域 FR/AC 行');
    const bFr = runGateBundleIn(tmp, ['docpack', 'build', '--path', base.rels.TASK, '--filter-fr', 'FR-AUTH-01-01']);
    assert.equal(bFr.code, 0, 'filter-fr 构建应成功');
    cur = readText(taskPath);
    assert.ok(cur.includes('| FR-AUTH-01-01 |') && cur.includes('| AC-AUTH-01-01 |'), 'filter-fr 应保留目标 FR 及其同特性 AC 行');
    const bClear = runGateBundleIn(tmp, ['docpack', 'build', '--path', base.rels.TASK, '--clear-filter']);
    assert.equal(bClear.code, 0, '--clear-filter 构建应成功');
    cur = readText(taskPath);
    assert.ok(!/slice_filter:/.test(cur), '--clear-filter 未清除 slice_filter');
    const vClear = runGateBundleIn(tmp, ['docpack', 'verify', '--path', base.rels.TASK]);
    assert.equal(vClear.code, 0, 'clear 后 verify 应通过');
  });

  await t.test('L3-GOV-01 只读 metrics 不建 .sdlc、纯代码 check-diff 不误报环境错、sync-standards 语义精确', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-gov-'));
    trackDir(tmp);
    const m = runGateBundleIn(tmp, ['metrics']);
    assert.equal(m.code, 0, `只读 metrics 失败：${m.stdout.slice(0, 300)}`);
    assert.equal(fs.existsSync(path.join(tmp, '.sdlc')), false, '只读 metrics 不应创建 .sdlc 目录');

    writeFileEnsured(path.join(tmp, 'src/X.java'), 'class X {}\n');
    const diff = runGateBundleIn(tmp, ['check-diff', '--files', 'src/X.java']);
    assert.equal(diff.code, 0, `纯代码 check-diff 不应 exit ${diff.code}`);
    assert.equal(diff.json?.extra?.skippedReason, 'no-governed-markdown-changes', '纯代码变更应明确标记跳过原因');

    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-l3-stds-src-'));
    trackDir(src);
    const tgt = path.join(tmp, 'docs', 'standards');
    writeFileEnsured(path.join(src, 'a.md'), '# A new\n');
    writeFileEnsured(path.join(src, 'b.md'), '# B same\n');
    writeFileEnsured(path.join(tgt, 'a.md'), '# A old\n');
    writeFileEnsured(path.join(tgt, 'b.md'), '# B same\n');
    writeFileEnsured(path.join(tgt, 'extra.md'), '# extra\n');
    const sync = LIB.syncStandards({ repoRoot: tmp, sourceDir: src, write: true });
    assert.equal(sync.ok, true, `syncStandards 失败：${sync.message}`);
    assert.deepEqual(sync.created, [], 'created 集合应只含新增文件');
    assert.deepEqual(sync.updated, ['a.md'], 'updated 集合应只含内容变更文件');
    assert.deepEqual(sync.unchanged, ['b.md'], 'unchanged 集合应只含未变化源文件');
    assert.deepEqual(sync.obsolete, ['extra.md'], 'obsolete 集合应只含多余目标文件');
    assert.deepEqual(sync.synced, ['a.md'], 'synced 集合不应包含未变化文件');

    const stripSrc = '# X\n\n## 8. Agent 参与情况\n\n证据A\n\n## 9. 自辩\n\n自辩内容\n\n## 2. 逐章自检结果\n\n证据B\n';
    const stripped = LIB.stripSelfDefenseSections(stripSrc);
    assert.ok(stripped.includes('证据A') && stripped.includes('证据B'), '证据类标题 Agent 参与/逐章自检结果 不应被剥离');
    assert.ok(!stripped.includes('自辩内容'), '真正的自辩章节应被剥离');
  });
});
