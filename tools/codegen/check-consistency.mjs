#!/usr/bin/env node
/**
 * 契约与规范正文一致性独立 CLI（CI 门禁与本地一键核查共用）。
 * 运行内容：
 *   1. Codegen --check（59 个生成产物零漂移）
 *   2. collectContractConsistencyViolations（规范正文与 contracts/ 单一事实源交叉核对）
 *   3. 仓库完整性校验：SKILL.md references 存在性、角色手册齐全与权限一致、活文档/Golden 禁用失效规则 ID、
 *      Markdown 相对链接可解析、文档引用的 examples/scripts 产物存在、已提交评测报告版本与 packVersion 一致。
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContracts } from './generate.mjs';
import { collectContractConsistencyViolations } from './lib/contract-consistency.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, predicate, out);
    else if (predicate(p)) out.push(p);
  }
  return out;
}

function stripCodeBlocks(md) {
  return String(md).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

export function collectRepoIntegrityViolations(rootDir, contracts) {
  const violations = [];
  const pushV = (file, rule, message, line = 1) => violations.push({ file: file.replace(/\\/g, '/'), line, rule, message });

  // 1) SKILL.md references 路径存在性（P0-2）
  for (const name of fs.readdirSync(rootDir).sort()) {
    const skillDir = path.join(rootDir, name);
    if (!/^sdlc-/.test(name) || !fs.existsSync(path.join(skillDir, 'SKILL.md'))) continue;
    const skillRel = `${name}/SKILL.md`;
    const text = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
    const refDir = path.join(skillDir, 'references');
    const refs = [...text.matchAll(/`references\/([^`\s)]+)`/g)].map((m) => m[1]);
    for (const r of [...new Set(refs)]) {
      if (!fs.existsSync(path.join(refDir, r))) {
        pushV(skillRel, 'SKILL-REF-MISSING', `SKILL.md 引用的 references 文件不存在：${name}/references/${r}`);
      }
    }
    if (!fs.existsSync(refDir) && /`references\/`/.test(text)) {
      pushV(skillRel, 'SKILL-REF-PATH-MISSING', 'SKILL.md 提到 `references/` 但该技能无 references 目录');
    }
  }

  // 2) 角色手册齐全且“可启动 skill”与 permissions.json 一致（P1-1 / D-03）
  const perms = contracts.permissions || {};
  const pbDir = path.join(rootDir, 'docs', 'user-guide', 'role-playbooks');
  for (const role of Object.keys(perms.roles || {})) {
    const files = fs.existsSync(pbDir) ? fs.readdirSync(pbDir).filter((f) => new RegExp(`^${role}-.*\\.md$`).test(f)).sort() : [];
    const rel = `docs/user-guide/role-playbooks/${role}-*.md`;
    if (!files.length) {
      pushV(rel, 'PLAYBOOK-MISSING', `缺少 ${role} 角色手册（docs/user-guide/role-playbooks/${role}-*.md）`);
      continue;
    }
    const pbRel = `docs/user-guide/role-playbooks/${files[0]}`;
    const pb = fs.readFileSync(path.join(pbDir, files[0]), 'utf8');
    const m = pb.match(/##\s*可启动 skill\s*\n([\s\S]*?)(?=\n##\s|$)/);
    if (!m) {
      pushV(pbRel, 'PLAYBOOK-SECTION-MISSING', `${role} 角色手册缺少“可启动 skill”节`);
      continue;
    }
    const listed = new Set([...m[1].matchAll(/`(sdlc-[a-z0-9-]+)`/g)].map((x) => x[1]));
    const expected = new Set(perms.roles[role].allowed_skills || []);
    const missing = [...expected].filter((x) => !listed.has(x));
    const extra = [...listed].filter((x) => !expected.has(x));
    if (missing.length || extra.length) {
      pushV(pbRel, 'PLAYBOOK-SKILL-MISMATCH', `${role} 角色手册“可启动 skill”与 permissions.json 不一致：缺少[${missing.join(',')}] 多余[${extra.join(',')}]`);
    }
  }

  // 3) 活文档 / Golden 不得引用已失效规则 ID（D-07）
  const liveMd = [
    path.join(rootDir, 'README.md'),
    path.join(rootDir, 'CONTRIBUTING.md'),
    path.join(rootDir, 'adapters', 'README.md'),
    ...walkFiles(path.join(rootDir, 'docs'), (p) => p.endsWith('.md')),
  ];
  const goldenPath = path.join(rootDir, 'evals', 'golden', 'role-workflow-readability-v2.json');
  const forbiddenIds = ['ROLE-SKILL-DENIED', 'ROLE-SIGNER-DENIED'];
  for (const abs of [...liveMd, goldenPath]) {
    if (!fs.existsSync(abs)) continue;
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const bad of forbiddenIds) {
        if (line.includes(bad)) pushV(rel, 'RULE-ID-UNKNOWN', `引用了不存在的规则 ID ${bad}（请使用 contracts/rules.json 与引擎实际发射的规则 ID）`, idx + 1);
      }
    });
  }

  // 3b) Golden expectedRule 必须为真实规则 ID/别名（防概念标签与引擎脱节，v2.1.6）
  if (fs.existsSync(goldenPath)) {
    const rulesMeta = JSON.parse(fs.readFileSync(path.join(rootDir, 'contracts', 'rules.json'), 'utf8'));
    const allowedRuleIds = new Set();
    for (const x of [...(rulesMeta.rules || []), ...(rulesMeta.e2eRules || []), ...(rulesMeta.processRules || [])]) if (x && x.id) allowedRuleIds.add(String(x.id));
    for (const x of rulesMeta.ruleAliases || []) {
      if (x && x.id) allowedRuleIds.add(String(x.id));
      if (x && x.canonicalRuleId) allowedRuleIds.add(String(x.canonicalRuleId));
    }
    for (const f of walkFiles(path.join(rootDir, 'tools', 'gate', 'src'), (p) => p.endsWith('.ts'))) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/['"]([A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+)['"]/g)) allowedRuleIds.add(m[1]);
    }
    try {
      const golden = JSON.parse(fs.readFileSync(goldenPath, 'utf8'));
      for (const c of golden.cases || []) {
        const er = c && c.expectedRule;
        if (er === undefined || er === null) continue;
        if (!allowedRuleIds.has(String(er))) {
          pushV('evals/golden/role-workflow-readability-v2.json', 'GOLDEN-RULE-ID-UNKNOWN', `用例 ${c.id} 的 expectedRule=${er} 不是引擎实际发射或 contracts/rules.json 登记的规则 ID/别名`);
        }
      }
    } catch (e) {
      pushV('evals/golden/role-workflow-readability-v2.json', 'GOLDEN-RULE-ID-UNKNOWN', `Golden JSON 无法解析：${e.message}`);
    }
  }

  // 4) Markdown 相对链接可解析（D-08）
  const linkDocs = [
    path.join(rootDir, 'README.md'),
    path.join(rootDir, 'CONTRIBUTING.md'),
    path.join(rootDir, 'adapters', 'README.md'),
    ...walkFiles(path.join(rootDir, 'docs'), (p) => p.endsWith('.md')),
  ];
  for (const abs of linkDocs) {
    if (!fs.existsSync(abs)) continue;
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    const rawLines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    rawLines.forEach((line, idx) => {
      if (/^\s*```/.test(line)) return;
      const cleaned = line.replace(/`[^`]*`/g, '');
      for (const m of cleaned.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
        let target = String(m[1]).trim();
        if (!target || target.startsWith('#') || /^(https?:|mailto:|ftp:)/i.test(target) || target.startsWith('<')) continue;
        target = target.split('#')[0].split('?')[0].trim();
        if (!target || target.includes('<') || target.includes('{{')) continue;
        const resolved = path.resolve(path.dirname(abs), decodeURIComponent(target));
        if (!fs.existsSync(resolved)) {
          pushV(rel, 'DOC-LINK-MISSING', `Markdown 链接目标不存在：${target}`, idx + 1);
        }
      }
    });
  }

  // 5) 文档引用的 examples/scripts 产物必须存在（D-03 / 防复发）
  for (const abs of liveMd) {
    if (!fs.existsSync(abs)) continue;
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const m of line.matchAll(/`((?:examples|scripts)\/[A-Za-z0-9_./-]+\.(?:mjs|ps1|cjs|json|md))`/g)) {
        const target = m[1];
        if (!fs.existsSync(path.join(rootDir, target))) {
          pushV(rel, 'DOC-PATH-MISSING', `文档引用的仓库文件不存在：${target}`, idx + 1);
        }
      }
    });
  }

  // 6) 已提交评测报告的 pack 版本必须与 contracts/meta.json 一致（P2-1 防版本漂移）
  const metaPath = path.join(rootDir, 'contracts', 'meta.json');
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const reportsDir = path.join(rootDir, 'evals', 'reports');
    for (const f of fs.readdirSync(reportsDir).filter((x) => x.endsWith('.json')).sort()) {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(reportsDir, f), 'utf8'));
        const v = d.pack_version ?? d.packVersion;
        if (v !== undefined && String(v) !== String(meta.packVersion)) {
          pushV(`evals/reports/${f}`, 'REPORT-VERSION-STALE', `评测报告版本 ${v} 与 contracts/meta.json packVersion=${meta.packVersion} 不一致，请重跑评测刷新报告`);
        }
      } catch { /* malformed report handled elsewhere */ }
    }
  }

  return violations;
}

const gen = spawnSync(process.execPath, [path.join(rootDir, 'tools/codegen/generate.mjs'), '--check'], { cwd: rootDir, encoding: 'utf8' });
if (gen.status !== 0) {
  process.stdout.write(gen.stdout || '');
  process.stderr.write(gen.stderr || '');
  process.exit(gen.status || 1);
}

const contracts = loadContracts(rootDir);
const violations = [
  ...collectContractConsistencyViolations(rootDir, contracts, new Map()),
  ...collectRepoIntegrityViolations(rootDir, contracts),
];
if (violations.length > 0) {
  process.stdout.write(JSON.stringify({ ok: false, codegenCheck: true, violationCount: violations.length, violations }, null, 2) + '\n');
  process.exit(1);
}
process.stdout.write(JSON.stringify({ ok: true, codegenCheck: true, violationCount: 0, violations: [] }, null, 2) + '\n');
