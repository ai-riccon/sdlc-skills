#!/usr/bin/env node
/**
 * 试点团队就绪自检（v2.1.6）：
 * 在启动真实 0→1 试点前，对安装后的项目治理基座做一次机器可核对的 readiness 检查：
 *  - strict 默认与 legacy 逃生口、审计锚点显式策略（external 必须在仓库外且文件存在）
 *  - .sdlc/constitution.yaml 非空且非模板占位
 *  - .sdlc/actors.yaml：活跃人类 actor、真实 public_key、无占位值，覆盖 R1–R10
 *  - 每个 requiresApprovalSignature 文档类型：有作者、有合格签发人、非作者签发可行
 *    （重点：ITER 仅 R10 且要求非作者签发 → 必须 ≥2 名活跃 R10 真人）
 *  - .sdlc/runners.yaml：prompt_only 时显式提示人工派发成本；已验证 adapter 才视为自动派发
 *
 * 用法：node scripts/check-pilot-readiness.mjs [--project-root <dir>] [--json] [--out <file>] [--require-external-anchor] [--help]
 * 退出码：0 无 error（允许 warning）；1 存在 error；2 参数/环境错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireGate = createRequire(path.join(ROOT, 'tools', 'gate', 'package.json'));
let YAML = null;
try { YAML = requireGate('yaml'); } catch { YAML = null; }

function usage() {
  return [
    '用法：node scripts/check-pilot-readiness.mjs [选项]',
    '  --project-root <dir>         待检查项目根（默认当前目录）',
    '  --json                       仅 stdout 输出 JSON 结果',
    '  --out <file>                 将 JSON 结果同时写入文件（可用于 evals/pilot-evidence/org-readiness.json）',
    '  --require-external-anchor    将 audit_anchor: not_configured 书面豁免视为 error（推广试点推荐）',
    '  --help                       显示帮助',
  ].join('\n');
}

function parseArgs(argv) {
  const out = { projectRoot: process.cwd(), json: false, out: null, requireExternalAnchor: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project-root') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error('--project-root 需要目录路径');
      out.projectRoot = v;
    } else if (a === '--json') out.json = true;
    else if (a === '--out') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error('--out 需要文件路径');
      out.out = v;
    } else if (a === '--require-external-anchor') out.requireExternalAnchor = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return out;
}

let opts;
try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
  console.error(`[pilot-readiness] ${e.message}\n${usage()}`);
  process.exit(2);
}
if (opts.help) { console.log(usage()); process.exit(0); }
if (!YAML) {
  console.error('[pilot-readiness] 缺少 yaml 依赖：请先在 tools/gate 执行 npm ci（需 Node >= 20）');
  process.exit(2);
}

let meta, perms, typesDoc;
try {
  meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'meta.json'), 'utf8'));
  perms = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'roles', 'permissions.json'), 'utf8'));
  typesDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'docs', 'types.json'), 'utf8'));
} catch (e) {
  console.error(`[pilot-readiness] 无法读取契约文件：${e.message}`);
  process.exit(2);
}

const projectRoot = path.resolve(process.cwd(), opts.projectRoot);
const findings = [];
const add = (severity, rule_id, message) => findings.push({ severity, rule_id, message });
const err = (rule_id, message) => add('error', rule_id, message);
const warn = (rule_id, message) => add('warning', rule_id, message);
const PLACEHOLDER_RE = /replace-with|替换为|真实公钥|AAAA\.\.\.|TODO|FIXME/i;
const isPlaceholder = (s) => PLACEHOLDER_RE.test(String(s || ''));
const insideRepo = (abs) => {
  const r = path.relative(path.resolve(projectRoot), path.resolve(abs));
  return r === '' || (!r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r));
};
function readYaml(abs) {
  if (!fs.existsSync(abs)) return { exists: false, data: null, error: null };
  try {
    return { exists: true, data: YAML.parse(fs.readFileSync(abs, 'utf8')), error: null };
  } catch (e) {
    return { exists: true, data: null, error: e.message };
  }
}

const facts = {
  strict: null,
  audit_anchor: null,
  audit_anchor_path: null,
  roles_missing: [],
  r10_active_humans: 0,
  active_humans: 0,
  qualified_signing_humans: 0,
  signable_doc_types: 0,
  signing_matrix: {},
  dispatch_mode: 'prompt_only',
  active_adapter: null,
  auto_dispatch_ready: false,
};

const sdlcDir = path.join(projectRoot, '.sdlc');
if (!fs.existsSync(sdlcDir)) {
  err('PILOT-READINESS-NO-PROJECT', `项目根 ${projectRoot} 缺少 .sdlc/：先运行 install-kit.ps1 -Action init -ProjectRoot <dir> 安装 kit 并完成治理基座`);
}

// 1) config.yaml：strict 默认与审计锚点策略
const configAbs = path.join(sdlcDir, 'config.yaml');
const actorsAbs = path.join(sdlcDir, 'actors.yaml');
const cfgRes = readYaml(configAbs);
const actorsExists = fs.existsSync(actorsAbs);
if (!cfgRes.exists) {
  err('PILOT-READINESS-CONFIG', '缺少 .sdlc/config.yaml（install-kit init 默认生成 strict: true 与 audit_anchor: external）');
} else if (cfgRes.error) {
  err('PILOT-READINESS-CONFIG', `.sdlc/config.yaml 解析失败：${cfgRes.error}`);
} else {
  const cfg = cfgRes.data && typeof cfgRes.data === 'object' ? cfgRes.data : {};
  const explicitFalse = cfg.strict === false || cfg.strictRoles === false || cfg.roles?.strict === false;
  const reason = String(cfg.strict_reason ?? cfg.strictReason ?? '').trim();
  if (explicitFalse && !reason && !actorsExists) {
    warn('PILOT-READINESS-STRICT-OPTOUT-INVALID', 'strict: false 缺少非空 strict_reason：门禁仍按 strict 处理（fail-closed），请补书面理由或改回 strict: true');
  }
  if (explicitFalse && actorsExists) {
    warn('PILOT-READINESS-STRICT-OVERRIDDEN', '检测到 .sdlc/actors.yaml 时严格模式始终启用，config.yaml 的 strict: false 不会生效');
  }
  const strictEnabled = actorsExists ? true : !(explicitFalse && reason);
  facts.strict = strictEnabled;
  if (!strictEnabled) {
    err('PILOT-READINESS-LEGACY-OPT-OUT', '项目处于显式 legacy 非严格模式（strict: false + strict_reason）：推广试点必须使用 strict: true 的 fail-closed 配置，legacy 逃生口不作为试点基线');
  } else {
    const rawMode = String(cfg.audit_anchor ?? cfg.auditAnchor ?? '').trim().toLowerCase();
    if (!rawMode) {
      facts.audit_anchor = 'unset';
      err('PILOT-READINESS-AUDIT-ANCHOR', '严格模式要求 .sdlc/config.yaml 显式声明 audit_anchor：external（配合 SDLC_AUDIT_ANCHOR_FILE 仓库外锚点）或 not_configured + audit_anchor_reason（书面豁免）');
    } else if (rawMode === 'not_configured') {
      facts.audit_anchor = 'not_configured';
      const anchorReason = String(cfg.audit_anchor_reason ?? cfg.auditAnchorReason ?? '').trim();
      if (!anchorReason) {
        err('PILOT-READINESS-AUDIT-ANCHOR', 'audit_anchor: not_configured 必须提供非空 audit_anchor_reason 书面理由');
      } else if (opts.requireExternalAnchor) {
        err('PILOT-READINESS-ANCHOR-WAIVED', `audit_anchor: not_configured 书面豁免（${anchorReason}）不满足推广试点要求；请配置 audit_anchor: external + 仓库外 SDLC_AUDIT_ANCHOR_FILE`);
      } else {
        warn('PILOT-READINESS-ANCHOR-WAIVED', `audit_anchor: not_configured 书面豁免（${anchorReason}）：本地 hash-chain 无法发现整链自洽重写，试点前建议切换 external + CI 外部锚点`);
      }
    } else if (rawMode === 'external') {
      facts.audit_anchor = 'external';
      const ext = String(process.env.SDLC_AUDIT_ANCHOR_FILE || '').trim();
      if (!ext) {
        err('PILOT-READINESS-AUDIT-ANCHOR', 'audit_anchor: external 要求设置环境变量 SDLC_AUDIT_ANCHOR_FILE 指向仓库外不可写锚点文件（CI 产物/远端），当前未设置');
      } else {
        const extAbs = path.resolve(projectRoot, ext);
        facts.audit_anchor_path = extAbs;
        if (insideRepo(extAbs)) {
          err('PILOT-READINESS-ANCHOR-INSIDE-REPO', `外部审计锚点路径 ${extAbs} 位于项目仓库内：同仓写者可篡改，必须指向仓库外不可写位置（如 CI 持久化目录/远端拉取到仓库外）`);
        } else if (!fs.existsSync(extAbs) || !fs.statSync(extAbs).isFile()) {
          err('PILOT-READINESS-AUDIT-ANCHOR', `外部审计锚点文件不存在：${extAbs}（SDLC_AUDIT_ANCHOR_FILE 已配置，fail-closed）`);
        }
      }
    } else {
      facts.audit_anchor = 'invalid';
      err('PILOT-READINESS-AUDIT-ANCHOR', `未知 audit_anchor 值【${rawMode}】：仅允许 external 或 not_configured`);
    }
  }
}

// 2) constitution.yaml：存在、可解析、非空且非模板占位
const constitutionAbs = path.join(sdlcDir, 'constitution.yaml');
const constitRes = readYaml(constitutionAbs);
if (!constitRes.exists) {
  err('PILOT-READINESS-CONSTITUTION', '缺少 .sdlc/constitution.yaml：复制 docs/00-governance/governance-seeds/constitution.yaml.template 并填写项目名与项目级红线（G0/preflight 的 Constitution Check 会强制校验）');
} else if (constitRes.error) {
  err('PILOT-READINESS-CONSTITUTION', `.sdlc/constitution.yaml 解析失败：${constitRes.error}`);
} else {
  const c = constitRes.data;
  const strings = [];
  const collect = (v) => {
    if (typeof v === 'string') strings.push(v.trim());
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  collect(c);
  const meaningful = strings.filter((s) => s.length >= 4 && !isPlaceholder(s));
  const hasProjectKey = c && typeof c === 'object' && !Array.isArray(c) && 'project' in c;
  const projRaw = hasProjectKey ? String(c.project || '').trim() : null;
  if (hasProjectKey ? (!projRaw || isPlaceholder(projRaw)) : meaningful.length === 0) {
    err('PILOT-READINESS-CONSTITUTION', 'constitution.yaml 仍是模板占位或缺少实质性项目级原则（project 不能为“替换为项目名”，principles 至少 1 条真实红线）');
  } else if (meaningful.length === 0) {
    err('PILOT-READINESS-CONSTITUTION', 'constitution.yaml 缺少实质性原则/红线内容');
  }
}

// 3) actors.yaml：活跃人类、公钥、角色覆盖与非作者签发可行性
let activeHumans = [];
if (!actorsExists) {
  err('PILOT-READINESS-ACTORS', '缺少 .sdlc/actors.yaml：按 docs/00-governance/governance-seeds/actors.yaml.template 登记真人 actor（id/name/kind:human/roles/public_key）与 Agent（kind:agent 且无签发权）');
} else {
  const actorsRes = readYaml(actorsAbs);
  if (actorsRes.error) {
    err('PILOT-READINESS-ACTORS', `.sdlc/actors.yaml 解析失败：${actorsRes.error}`);
  } else {
    const list = Array.isArray(actorsRes.data?.actors) ? actorsRes.data.actors : [];
    if (!list.length) err('PILOT-READINESS-ACTORS', '.sdlc/actors.yaml 的 actors 列表为空');
    const actors = list.map((a) => {
      const rawRoles = Array.isArray(a.roles) ? a.roles : (a.role ? [a.role] : []);
      const roles = rawRoles.map((r) => String(r).trim().toUpperCase()).filter(Boolean);
      const signerForRaw = Array.isArray(a.signer_for) ? a.signer_for : [];
      return {
        id: String(a.id || '').trim(),
        name: String(a.name || '').trim(),
        kind: String(a.kind || '').trim().toLowerCase(),
        roles,
        signer_for: signerForRaw.map((x) => String(x).trim().toUpperCase()).filter(Boolean),
        public_key: String(a.public_key || a.ssh_public_key || a.sshPublicKey || '').trim(),
        active: a.active !== false && a.status !== 'disabled',
      };
    }).filter((a) => a.id && a.name);
    activeHumans = actors.filter((a) => a.kind === 'human' && a.active);
    facts.active_humans = activeHumans.length;
    const placeholderIds = [];
    const missingKeyIds = [];
    for (const h of activeHumans) {
      if (isPlaceholder(`${h.id}|${h.name}|${h.public_key}`)) placeholderIds.push(`${h.id}/${h.name}`);
      if (!h.public_key) missingKeyIds.push(h.id);
    }
    if (!activeHumans.length) err('PILOT-READINESS-ACTORS', '没有活跃的 kind: human actor（Agent 绝不签发；至少需覆盖 R1–R10 的真人）');
    if (placeholderIds.length) err('PILOT-READINESS-PLACEHOLDER-ACTOR', `以下活跃人类 actor 仍是模板占位值（禁止用占位公钥/姓名启动试点）：${placeholderIds.join(', ')}`);
    if (missingKeyIds.length) err('PILOT-READINESS-PUBLIC-KEY', `以下活跃人类 actor 未登记 public_key（无法密码学验签）：${missingKeyIds.join(', ')}`);
    const qualified = activeHumans.filter((h) => h.public_key && !isPlaceholder(`${h.id}|${h.name}|${h.public_key}`));
    facts.qualified_signing_humans = qualified.length;
    facts.r10_active_humans = activeHumans.filter((h) => h.roles.includes('R10')).length;

    const allRoles = Object.keys(perms.roles || {});
    const coveredRoles = new Set(activeHumans.flatMap((h) => h.roles));
    const missingRoles = allRoles.filter((r) => !coveredRoles.has(r));
    facts.roles_missing = missingRoles;
    if (missingRoles.length) {
      err('PILOT-READINESS-ROLE-COVERAGE', `活跃人类未覆盖全部角色：缺少 ${missingRoles.join(', ')}（最小团队允许兼岗：在 actor.roles 显式列多个角色，但作者/签发仍须不同真人）`);
    }

    const types = typesDoc.types || typesDoc;
    const sigPolicyNonAuthor = perms.signature?.requireNonAuthorForAllSignedDocs === true;
    for (const [type, spec] of Object.entries(types)) {
      const sig = spec?.requiresApprovalSignature === true;
      const dt = perms.docTypes?.[type] || {};
      const signerRoles = Array.isArray(dt.signerRoles) ? dt.signerRoles.map(String) : [];
      if (sig !== (signerRoles.length > 0)) {
        err('PILOT-READINESS-SIGNING-MATRIX', `契约不一致：types.json ${type}.requiresApprovalSignature=${sig} 与 permissions.docTypes.${type}.signerRoles=[${signerRoles.join(', ')}] 冲突`);
        continue;
      }
      if (!sig) continue;
      facts.signable_doc_types++;
      const authorRoles = Array.isArray(dt.authorRoles) ? dt.authorRoles.map(String) : [];
      const authors = activeHumans.filter((h) => h.roles.some((r) => authorRoles.includes(r)));
      const signers = qualified.filter((h) => h.roles.some((r) => signerRoles.includes(r)));
      const requireNonAuthor = dt.signerMustBeNonAuthor === true || sigPolicyNonAuthor;
      facts.signing_matrix[type] = {
        author_count: authors.length,
        signer_count: signers.length,
        non_author_required: requireNonAuthor,
        feasible: false,
      };
      if (!authors.length) {
        err('PILOT-READINESS-AUTHOR-MISSING', `${type} 需要可起草角色 [${authorRoles.join(', ')}]，但活跃人类 actor 未覆盖`);
      }
      if (!signers.length) {
        err('PILOT-READINESS-SIGNER-MISSING', `${type} 需要合格签发角色 [${signerRoles.join(', ')}]（活跃 human + 真实 public_key），当前无可用签发人`);
      }
      if (authors.length && signers.length) {
        const deadlockedAuthors = requireNonAuthor ? authors.filter((a) => !signers.some((s) => s.id !== a.id)) : [];
        if (deadlockedAuthors.length) {
          const extra = type === 'ITER'
            ? `；ITER 仅 R10 可起草且仅 R10 可签发，必须至少 2 名活跃 R10 真人（当前 R10 活跃人类=${facts.r10_active_humans}）`
            : '';
          err('PILOT-READINESS-SIGNER-DEADLOCK', `${type} 要求非作者签发：作者 ${deadlockedAuthors.map((a) => a.id).join(', ')} 找不到其他合格签发人（signerRoles=[${signerRoles.join(', ')}]）${extra}`);
        } else {
          facts.signing_matrix[type].feasible = true;
        }
      }
    }
  }
}

// 4) runners.yaml：派发能力与人工成本提示
const runnersAbs = path.join(sdlcDir, 'runners.yaml');
const runnersRes = readYaml(runnersAbs);
if (!runnersRes.exists) {
  err('PILOT-READINESS-RUNNERS', '缺少 .sdlc/runners.yaml：复制 runners.yaml.template（默认 prompt_only；仅已验证隔离能力的 runner 才可声明 verified: true）');
} else if (runnersRes.error) {
  err('PILOT-READINESS-RUNNERS', `.sdlc/runners.yaml 解析失败：${runnersRes.error}`);
} else {
  const doc = runnersRes.data && typeof runnersRes.data === 'object' ? runnersRes.data : {};
  const adapters = doc.adapters && typeof doc.adapters === 'object' ? doc.adapters : {};
  const activeId = String(doc.active_adapter || doc.active || '').trim();
  facts.active_adapter = activeId || null;
  const adapter = activeId ? adapters[activeId] : null;
  let autoReady = false;
  let missing = [];
  if (!adapter) {
    missing.push(activeId ? `active adapter ${activeId} 未在 adapters 中定义` : '未选择 active_adapter（默认 prompt_only）');
  } else {
    const caps = adapter.capabilities || {};
    for (const k of ['subagent_dispatch', 'fresh_context', 'read_only_sandbox', 'separate_workspace', 'verifiable_session_id']) {
      if (caps[k] !== true) missing.push(k);
    }
    if (adapter.verified !== true) missing.push('verified');
    if (adapter.type !== 'subprocess' || !Array.isArray(adapter.command) || adapter.command.length === 0) missing.push('subprocess_dispatch_command');
    autoReady = missing.length === 0;
  }
  facts.auto_dispatch_ready = autoReady;
  facts.dispatch_mode = autoReady ? 'auto_if_verified' : 'prompt_only';
  if (!autoReady) {
    warn('PILOT-READINESS-MANUAL-DISPATCH', `独立评审派发为 prompt_only（${missing.join('; ')}）：每份需签发文档需人类在新会话派发 Critic 并以 review-submit --role 回传；请指定派发责任人并按“文档数 × 评审轮次”估算成本；完成至少 1 个 adapter 实机验收后再登记 verified: true`);
  }
}

const errors = findings.filter((f) => f.severity === 'error');
const warnings = findings.filter((f) => f.severity === 'warning');
const ok = errors.length === 0;
const report = {
  schema_version: 'pilot-readiness/v1',
  check: 'scripts/check-pilot-readiness.mjs',
  pack_version: meta.packVersion,
  generated_at: new Date().toISOString(),
  project_root: projectRoot,
  ok,
  summary: {
    errors: errors.length,
    warnings: warnings.length,
    strict: facts.strict,
    audit_anchor: facts.audit_anchor,
    active_humans: facts.active_humans,
    qualified_signing_humans: facts.qualified_signing_humans,
    r10_active_humans: facts.r10_active_humans,
    roles_missing: facts.roles_missing,
    signable_doc_types: facts.signable_doc_types,
    dispatch_mode: facts.dispatch_mode,
    auto_dispatch_ready: facts.auto_dispatch_ready,
  },
  facts,
  findings,
  message: ok
    ? `pilot readiness OK（warnings=${warnings.length}；active_humans=${facts.active_humans}, R10=${facts.r10_active_humans}, dispatch=${facts.dispatch_mode}, anchor=${facts.audit_anchor}）`
    : `pilot readiness FAILED（errors=${errors.length}, warnings=${warnings.length}）`,
};
if (opts.out) {
  const outAbs = path.resolve(process.cwd(), opts.out);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, JSON.stringify(report, null, 2) + '\n', 'utf8');
}
if (opts.json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  console.log(`[pilot-readiness] ${report.message}`);
  for (const f of findings) console.log(`  [${f.severity}] ${f.rule_id}: ${f.message}`);
  if (opts.out) console.log(`[pilot-readiness] 报告：${path.resolve(process.cwd(), opts.out)}`);
}
process.exit(ok ? 0 : 1);
