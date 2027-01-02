#!/usr/bin/env node
// SDLC v4.0 contract code generator.
// Generates: 22 document templates (原 21 类交付物 + TASKLIST) + templates README (kit) and 16 SKILL.md files.
// Also synchronizes kit/version metadata (manifest.yaml, kit-policy.json) from contracts/meta.json.
// Usage:
//   node tools/codegen/generate.mjs            # write generated artifacts to repo
//   node tools/codegen/generate.mjs --check    # verify zero drift; exit 1 with file list on drift (never writes)
// Exports loadContracts, buildArtifacts, runCodegen for tests/tools.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderTemplateMarkdown, renderTemplatesReadme } from './lib/templates.mjs';
import { renderSkillMarkdown } from './lib/skills-md.mjs';
import { assertContractConsistency } from './lib/contract-consistency.mjs';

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
    idp: readJson(path.join(cDir, 'conventions/id-patterns.json')),
    reqLayering: readJson(path.join(cDir, 'conventions/req-layering.json')),
    api: readJson(path.join(cDir, 'api/contract.json')),
    db: readJson(path.join(cDir, 'db/database.json')),
    uiux: readJson(path.join(cDir, 'uiux/states.json')),
    phases: readJson(path.join(cDir, 'workflow/phases.json')),
    sectionSpecs: readJson(path.join(cDir, 'docs/section-specs.json')),
    p0: readJson(path.join(cDir, 'security/p0-overrides.json')),
    secrets: readJson(path.join(cDir, 'security/secrets.json')),
  };
}

export function buildArtifacts(rootDir = REPO_ROOT) {
  const contracts = loadContracts(rootDir);
  const { meta, types } = contracts;
  const kitDir = path.join(rootDir, 'sdlc-install', 'assets', 'kit');
  const tplRel = 'docs/00-governance/templates';
  const out = new Map();

  // 1. 22 document templates + templates README inside kit
  const seenTemplates = new Set();
  for (const [typeKey, spec] of Object.entries(types)) {
    const fname = spec.template;
    if (seenTemplates.has(fname)) throw new Error(`两个类型映射到同一模板文件：${fname}`);
    seenTemplates.add(fname);
    out.set(path.join(kitDir, tplRel, fname).replace(/\\/g, '/'), renderTemplateMarkdown(typeKey, contracts));
  }
  out.set(path.join(kitDir, tplRel, 'README.md').replace(/\\/g, '/'), renderTemplatesReadme(contracts));

  // 2. Version metadata sync (single source: contracts/meta.json)
  const manifestPath = path.join(rootDir, 'manifest.yaml');
  let manifestText = normLf(fs.readFileSync(manifestPath, 'utf8'));
  manifestText = manifestText
    .replace(/^version:\s*"[^"]+"/m, `version: "${meta.packVersion}"`)
    .replace(/^kitVersion:\s*"[^"]+"/m, `kitVersion: "${meta.kitVersion}"`);
  out.set(manifestPath.replace(/\\/g, '/'), manifestText);

  const policyPath = path.join(rootDir, 'sdlc-install', 'assets', 'kit-policy.json');
  const policy = readJson(policyPath);
  policy.kitVersion = meta.kitVersion;
  policy.packVersion = meta.packVersion;
  policy.templateVersion = meta.templateVersion;
  out.set(policyPath.replace(/\\/g, '/'), JSON.stringify(policy, null, 2) + '\n');

  // 3. 16 SKILL.md files from manifest skills list
  let manifestSkills = (manifestText.match(/skills:\s*\n([\s\S]*?)(?=\n\S|$)/)?.[1] || '').match(/-\s*([a-z0-9-]+)/g)?.map(s => s.replace(/^-\s*/, '')) || [];
  if (!manifestSkills.length) {
    manifestSkills = Array.from(new Set(manifestText.match(/^\s*-\s+(sdlc-[a-z0-9-]+)\s*$/gm)?.map(s => s.trim().replace(/^-\s*/, '')) || []));
  }
  if (manifestSkills.length !== 17) throw new Error(`期望 manifest.yaml 声明 17 个技能，实际解析到 ${manifestSkills.length} 个：${manifestSkills.join(',')}`);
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
