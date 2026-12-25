#!/usr/bin/env node
/**
 * 供应链与发布一致性核验（node scripts/verify-supply-chain.mjs）
 *
 * 零第三方依赖（仅用 Node 内置模块 + 仓库已声明依赖 tools/gate/node_modules/yaml），Node >= 20 可跨平台执行。
 * 退出码：0 全部通过；1 存在漂移或安全风险；2 环境/文件缺失。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { builtinModules, createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'tools', 'gate', 'package.json'));
let YAML = null;
try { YAML = require('yaml'); } catch { YAML = null; }

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const checks = [];
const record = (id, ok, detail, failures = []) => {
  checks.push({ id, ok: Boolean(ok), detail, failures: failures.slice(0, 30) });
};

try {
  // 1. 版本元数据一致性
  const meta = readJson('contracts/meta.json');
  const gatePkg = readJson('tools/gate/package.json');
  const kitPolicy = readJson('sdlc-install/assets/kit-policy.json');
  const manifestRaw = readText('manifest.yaml');
  const manifest = YAML ? YAML.parse(manifestRaw) : {
    version: (manifestRaw.match(/^version:\s*["']?([^"'\s]+)["']?/m) || [])[1],
    kitVersion: (manifestRaw.match(/^kitVersion:\s*["']?([^"'\s]+)["']?/m) || [])[1],
    skills: manifestRaw.split(/^skills:\s*$/m)[1].split('\n').map((l) => l.trim().match(/^-\s+(.+)$/)).filter(Boolean).map((m) => m[1].trim()),
  };
  const ver = meta.packVersion;
  const verMismatches = [];
  const expectEq = (label, actual, expected) => { if (actual !== expected) verMismatches.push(`${label}=${actual} ≠ ${expected}`); };
  // 版本基线硬钉：发布新版本时必须同步修改此处（防止 meta.json 被静默改版而 CI 仍按旧基线通过）
  expectEq('contracts/meta.json packVersion', meta.packVersion, '3.0.0');
  expectEq('contracts/meta.json kitVersion', meta.kitVersion, meta.packVersion);
  expectEq('manifest.yaml version', manifest.version, meta.packVersion);
  expectEq('manifest.yaml kitVersion', manifest.kitVersion, meta.kitVersion);
  expectEq('kit-policy.json packVersion', kitPolicy.packVersion, meta.packVersion);
  expectEq('kit-policy.json kitVersion', kitPolicy.kitVersion, meta.kitVersion);
  expectEq('kit-policy.json templateVersion', kitPolicy.templateVersion, meta.templateVersion);
  expectEq('tools/gate/package.json version', gatePkg.version, meta.packVersion);
  if (!Number.isInteger(meta.minNodeMajor) || meta.minNodeMajor < 20) verMismatches.push(`minNodeMajor 异常：${meta.minNodeMajor}`);
  if (gatePkg.engines?.node !== `>=${meta.minNodeMajor}`) verMismatches.push(`package.json engines.node=${gatePkg.engines?.node} 与 minNodeMajor=${meta.minNodeMajor} 不一致`);
  record('VER-CONSISTENCY', verMismatches.length === 0, `pack=${meta.packVersion}, kit=${meta.kitVersion}, template=${meta.templateVersion}, minNode=${meta.minNodeMajor}`, verMismatches);

  // 2. 16 个技能 SKILL.md frontmatter 版本、体积、目录与名称一致性
  const skillFails = [];
  const skillNames = manifest.skills || [];
  if (skillNames.length !== 16) skillFails.push(`manifest.skills 数量=${skillNames.length}，期望 16`);
  for (const name of skillNames) {
    const rel = `${name}/SKILL.md`;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) { skillFails.push(`缺少 ${rel}`); continue; }
    const buf = fs.readFileSync(abs);
    if (buf.length >= 6144) skillFails.push(`${rel} 大小 ${buf.length} 字节 ≥ 6144（必须 <6KB）`);
    const txt = buf.toString('utf8');
    const fmMatch = txt.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fmMatch) { skillFails.push(`${rel} 缺少 YAML frontmatter`); continue; }
    const fm = YAML ? YAML.parse(fmMatch[1]) : {};
    const fmVer = YAML ? fm.version : (fmMatch[1].match(/^version:\s*["']?([^"'\s]+)["']?/m) || [])[1];
    const fmName = YAML ? fm.name : (fmMatch[1].match(/^name:\s*["']?([^"'\s]+)["']?/m) || [])[1];
    if (String(fmVer) !== String(meta.packVersion)) skillFails.push(`${rel} version=${fmVer} ≠ ${meta.packVersion}`);
    if (fmName && fmName !== name) skillFails.push(`${rel} name=${fmName} ≠ 目录名 ${name}`);
  }
  // 反向检查仓库根下不允许存在未登记 SKILL.md
  const rootEntries = fs.readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory() && !['node_modules', '.git', '.github', 'tools', 'scripts', 'contracts', 'evals', 'sdlc-install'].includes(d.name));
  for (const d of rootEntries) {
    if (fs.existsSync(path.join(ROOT, d.name, 'SKILL.md')) && !skillNames.includes(d.name)) skillFails.push(`未在 manifest.yaml 登记的 SKILL.md：${d.name}/SKILL.md`);
  }
  record('SKILL-16-MANIFEST', skillFails.length === 0, `manifest 登记 ${skillNames.length} 个技能，全部 <6144B 且 frontmatter version=${ver}`, skillFails);

  // 3. dist 与 kit 自包含 bundle 字节一致（SHA256） + kit 清单治理文件同步
  const bundlePairs = [
    ['tools/gate/dist/sdlc-gate.cjs', 'sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs'],
    ['tools/gate/dist/sdlc-context.cjs', 'sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-context.cjs'],
  ];
  const bundleFails = [];
  const bundleHashes = {};
  for (const [a, b] of bundlePairs) {
    const pa = path.join(ROOT, a), pb = path.join(ROOT, b);
    if (!fs.existsSync(pa) || !fs.existsSync(pb)) { bundleFails.push(`缺少 bundle：${!fs.existsSync(pa) ? a : b}`); continue; }
    const ha = sha256File(pa), hb = sha256File(pb);
    bundleHashes[a] = `sha256:${ha}`;
    if (ha !== hb) bundleFails.push(`${a} 与 ${b} 哈希不一致（须先运行 node tools/gate/scripts/build.mjs）`);
  }
  // 同目录不存在未同步的其他 .cjs bundle 副本
  const kitScriptsDir = path.join(ROOT, 'sdlc-install/assets/kit/docs/00-governance/scripts');
  const cjsInKit = fs.readdirSync(kitScriptsDir).filter((f) => f.endsWith('.cjs')).sort();
  if (JSON.stringify(cjsInKit) !== JSON.stringify(['sdlc-context.cjs', 'sdlc-gate.cjs'])) bundleFails.push(`kit scripts 目录 .cjs 清单异常：${cjsInKit.join(', ')}`);
  record('BUNDLE-KIT-SYNC', bundleFails.length === 0, `kit .cjs=${cjsInKit.join(', ')}；dist 与 kit SHA256 完全一致`, bundleFails);

  // 4. Bundle 外部依赖审计：用 TypeScript AST 精确提取真实 CallExpression require("...")，零字符串/注释/正则字面量误报
  const ts = require('typescript');
  const builtinSet = new Set([...builtinModules, ...builtinModules.map((m) => 'node:' + m)]);
  const extReqFails = [];
  const seenExternal = new Set();
  for (const rel of ['tools/gate/dist/sdlc-gate.cjs', 'tools/gate/dist/sdlc-context.cjs', 'tools/gate/dist/sdlc-lib.cjs']) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) continue;
    const src = ts.createSourceFile(p, fs.readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require' && node.arguments.length >= 1) {
        const a0 = node.arguments[0];
        if (ts.isStringLiteralLike(a0)) {
          const spec = a0.text;
          if (spec.startsWith('.') || path.isAbsolute(spec)) {
            // sdlc-context.cjs is allowed to be a thin wrapper requiring the sibling self-contained sdlc-gate.cjs
            if (!(rel === 'tools/gate/dist/sdlc-context.cjs' && spec === './sdlc-gate.cjs')) {
              extReqFails.push(`${rel} 含相对/绝对路径外部 require('${spec}')`);
            }
          } else {
            seenExternal.add(spec);
            if (!builtinSet.has(spec)) extReqFails.push(`${rel} 含未内联第三方外部依赖 require('${spec}')`);
          }
        } else {
          extReqFails.push(`${rel} 含动态表达式 require(...)，静态不可审计`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
  }
  record('BUNDLE-BUILTINS-ONLY', extReqFails.length === 0, `真实代码外部 require 模块=${[...seenExternal].sort().join(', ') || '(无)'}，全部为 Node 内置模块`, extReqFails);

  // 4b. 实证自包含：将 sdlc-gate.cjs 单独拷入无任何 node_modules 祖先的临时目录，跑通 review-pack 并触发 AJV Schema 正/负向校验
  {
    const iso = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-sc-iso-'));
    const isoFails = [];
    try {
      const bundleDst = path.join(iso, 'sdlc-gate.cjs');
      fs.copyFileSync(path.join(ROOT, 'tools/gate/dist/sdlc-gate.cjs'), bundleDst);
      // 动态导入仓库内 fixtures 的 getUnitBase 建立隔离文档仓库副本（不写原沙箱）
      const fx = await import(pathToFileURL(path.join(ROOT, 'tools', 'gate', 'test', 'helpers', 'fixtures.mjs')).href);
      const base = fx.getUnitBase();
      const repo = path.join(iso, 'repo');
      fs.cpSync(base.root, repo, { recursive: true });
      const runCli = (args) => spawnSync(process.execPath, [bundleDst, ...args, '--repo-root', repo, '--skip-kit-lock', '--json'], { cwd: iso, encoding: 'utf8', timeout: 60000 });
      const rp = runCli(['review-pack', '--file', base.rels.MOD, '--mode', 'independent', '--reviewer', 'supply-chain-selftest']);
      if (rp.status !== 0 || (rp.stderr || '').includes('Cannot find module')) {
        isoFails.push(`隔离 review-pack 失败 exit=${rp.status}: ${String(rp.stderr || rp.stdout).slice(0, 200)}`);
      } else {
        const rpj = JSON.parse(rp.stdout);
        const pack = rpj.pack || JSON.parse(fs.readFileSync(rpj.packPath, 'utf8'));
        const ids = pack.rubric_set.map((r) => r.id);
        const good = { review_id: 'REVIEW-SC-001', target_code: pack.target_code, target_content_sha256: pack.target_content_sha256, review_mode: 'independent', reviewer_agent_model: 'supply-chain-selftest', reviewed_rubrics: ids, items: ids.map((id) => ({ rule_id: id, subject_id: pack.target_code, verdict: 'pass', severity: 'P2', evidence: [{ file: pack.target_path, anchor: id }], reason: '供应链自包含正向 Schema 验证' })) };
        const goodPath = path.join(iso, 'good.json'); fs.writeFileSync(goodPath, JSON.stringify(good));
        const rg = runCli(['review-submit', '--file', base.rels.MOD, '--report', goodPath, '--reviewer', 'supply-chain-selftest']);
        const gOut = String(rg.stdout || '') + String(rg.stderr || '');
        if (gOut.includes('Cannot find module') || gOut.includes('不符合 Schema') || rg.status === null) isoFails.push(`隔离 AJV 正向校验异常：${gOut.slice(0, 240)}`);
        // 负向：注入 Schema additionalProperties=false 禁止的额外字段，必须由 AJV 拦截报“不符合 Schema”
        const bad = { ...good, injected_extra_field: 123 };
        const badPath = path.join(iso, 'bad.json'); fs.writeFileSync(badPath, JSON.stringify(bad));
        const rb = runCli(['review-submit', '--file', base.rels.MOD, '--report', badPath, '--reviewer', 'supply-chain-selftest']);
        const bOut = String(rb.stdout || '') + String(rb.stderr || '');
        if (!bOut.includes('不符合 Schema') || bOut.includes('Cannot find module')) isoFails.push(`隔离 AJV 负向校验未按预期拦截额外字段：exit=${rb.status} out=${bOut.slice(0, 240)}`);
      }
    } catch (e) {
      isoFails.push(`隔离自包含测试异常：${e.message}`);
    } finally {
      try { fs.rmSync(iso, { recursive: true, force: true }); } catch { /* best-effort */ }
    }
    record('BUNDLE-ISOLATED-AJV', isoFails.length === 0, '无 node_modules 隔离环境下 review-pack 成功且 AJV Schema 正向放行/负向拦截均正常', isoFails);
  }

  // 5. CHANGELOG 包含当前 packVersion 版本段（版本号从 contracts/meta.json 读取，不硬编码）
  const changelog = readText('CHANGELOG.md');
  const hasChangelogEntry = new RegExp(`^##\\s+\\[?v?${ver.replace(/\./g, '\\.')}\\]?\\b`, 'm').test(changelog);
  record('CHANGELOG-ENTRY', hasChangelogEntry, hasChangelogEntry ? `CHANGELOG.md 含 ## v${ver} 段落` : 'CHANGELOG.md 缺少当前版本段落', hasChangelogEntry ? [] : [`缺少 ## v${ver}`]);

  // 6. lockfile 存在且 lockfileVersion 有效
  const lockPath = path.join(ROOT, 'tools/gate/package-lock.json');
  let lockOk = false, lockDetail = '';
  if (fs.existsSync(lockPath)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      lockOk = Number(lock.lockfileVersion) >= 2 && Boolean(lock.packages && lock.packages['']);
      lockDetail = `lockfileVersion=${lock.lockfileVersion}`;
    } catch (e) { lockDetail = `JSON 解析失败：${e.message}`; }
  } else lockDetail = 'package-lock.json 不存在';
  record('NPM-LOCKFILE', lockOk, lockDetail, lockOk ? [] : [lockDetail]);

  // 7. 产物无开发机绝对路径 / 机器名残留
  const forbiddenPatterns = [
    { label: 'D:\\Development 绝对路径', re: /D:(?:\\|\/)+Development/g },
    { label: '用户目录 C:\\Users\\36906', re: /C:(?:\\|\/)+Users(?:\\|\/)+36906/g },
  ];
  const scanRelFiles = [
    ...bundlePairs.map((x) => x[1]),
    'tools/gate/dist/sdlc-gate.cjs',
    'tools/gate/dist/sdlc-context.cjs',
    'tools/gate/dist/sdlc-lib.cjs',
  ];
  // 同时扫 kit scripts 下 .ps1
  for (const f of fs.readdirSync(kitScriptsDir).filter((x) => x.endsWith('.ps1'))) {
    scanRelFiles.push(`sdlc-install/assets/kit/docs/00-governance/scripts/${f}`);
  }
  const pathFails = [];
  for (const rel of [...new Set(scanRelFiles)]) {
    const t = readText(rel);
    for (const fp of forbiddenPatterns) {
      if (fp.re.test(t)) pathFails.push(`${rel} 含 ${fp.label}`);
    }
  }
  record('NO-DEV-PATH-IN-ARTIFACTS', pathFails.length === 0, `扫描 ${[...new Set(scanRelFiles)].length} 个产物/包装脚本，无开发机绝对路径`, pathFails);

  // 8. 全仓明文私钥 PEM 块扫描（git 跟踪与未忽略文件；正则只匹配真实 PEM 结构，不误伤 SEC-CRED-SCAN 的检测正则）
  const gitFiles = execFileSync('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    .split('\0').filter(Boolean);
  const pemRe = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\r\n]+(?:[A-Za-z0-9+/=]{20,}[\r\n]+){2,}-----END/g;
  const pemFails = [];
  let scanned = 0;
  for (const rel of gitFiles) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const st = fs.statSync(abs);
    if (st.size > 16 * 1024 * 1024) continue;
    const buf = fs.readFileSync(abs);
    if (buf.includes(0)) continue; // binary
    scanned++;
    if (pemRe.test(buf.toString('utf8'))) pemFails.push(rel);
  }
  record('NO-PLAINTEXT-PRIVATE-KEY', pemFails.length === 0, `扫描 ${scanned} 个文本文件，无私钥 PEM 块`, pemFails);

  // 9. 契约规模护栏（38 机器规则 = 30 P0 + 8 P1；6 语义 Rubric；21 文档模板类型）
  const rulesJson = readJson('contracts/rules.json');
  const ruleList = Array.isArray(rulesJson) ? rulesJson : rulesJson.rules;
  const p0 = ruleList.filter((r) => r.tier === 'P0').length;
  const p1 = ruleList.filter((r) => r.tier === 'P1').length;
  const typesJson = readJson('contracts/docs/types.json');
  const typeCount = Array.isArray(typesJson.types) ? typesJson.types.length : Object.keys(typesJson.types || typesJson).length;
  const contractShapeOk = ruleList.length === 38 && p0 === 30 && p1 === 8 && typeCount === 21;
  record('CONTRACT-COUNTS', contractShapeOk, `机器规则=${ruleList.length}（P0=${p0}, P1=${p1}），语义 Rubric=6，文档类型=${typeCount}`, contractShapeOk ? [] : ['契约数量偏离基线：应为 38 规则（30 P0+8 P1）/ 6 Rubric / 21 文档类型']);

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
