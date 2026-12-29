// Shared sandbox/fixture helpers for v4 gate tests and the 0to1 demo.
// All projects are built in system temp dirs via the real install-kit.ps1 -Action init,
// and cleaned up on exit. Never touches ~/.agents/skills or any external project.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..');
export const GATE_DIR = path.join(REPO_ROOT, 'tools', 'gate');
export const KIT_ROOT = path.join(REPO_ROOT, 'sdlc-install', 'assets', 'kit');
export const KIT_GATE = path.join(KIT_ROOT, 'docs', '00-governance', 'scripts', 'sdlc-gate.cjs');
export const DIST_GATE = path.join(GATE_DIR, 'dist', 'sdlc-gate.cjs');
export const INSTALL_KIT = path.join(REPO_ROOT, 'sdlc-install', 'scripts', 'install-kit.ps1');
export const INSTALL_SKILLS = path.join(REPO_ROOT, 'install.ps1');
/** Repo-level built bundle (dist preferred, shipped kit bundle fallback). */
export const REPO_BUNDLE = fs.existsSync(DIST_GATE) ? DIST_GATE : KIT_GATE;

const codegenMod = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'codegen', 'generate.mjs')).href);
const templatesMod = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'codegen', 'lib', 'templates.mjs')).href);
export const SAMPLE_PLACEMENT = templatesMod.SAMPLE_PLACEMENT;

let _contracts = null;
export function contracts() {
  if (!_contracts) _contracts = codegenMod.loadContracts(REPO_ROOT);
  return _contracts;
}

const trackedDirs = new Set();
let exitCleanupRegistered = false;
export function trackTemp(dir) {
  trackedDirs.add(path.resolve(dir));
  if (!exitCleanupRegistered) {
    exitCleanupRegistered = true;
    process.on('exit', () => {
      for (const d of trackedDirs) {
        try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 2 }); } catch { /* best effort */ }
      }
    });
  }
  return dir;
}
export function cleanupTemp(dir) {
  const abs = path.resolve(dir);
  try { fs.rmSync(abs, { recursive: true, force: true, maxRetries: 2 }); } catch { /* best effort */ }
  trackedDirs.delete(abs);
}
export function makeTempDir(prefix = 'sdlc-v4-test-') {
  return trackTemp(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function normalizeResult(r) {
  const stdout = String(r.stdout || '');
  const stderr = String(r.stderr || '');
  return { code: r.status === null ? -1 : r.status, stdout, stderr, out: stdout + stderr, error: r.error || null };
}

export function runProcess(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeout || 120000,
    env: { ...process.env, ...(opts.env || {}) },
  });
  return normalizeResult(r);
}

export function runPwsh(scriptPath, args = [], opts = {}) {
  return runProcess('pwsh', ['-NoProfile', '-NonInteractive', '-File', scriptPath, ...args], opts);
}

export function runNode(args, opts = {}) {
  return runProcess(process.execPath, args, opts);
}

export function runBundle(bundle, args, opts = {}) {
  return runProcess(process.execPath, [bundle, ...args], opts);
}

export function projectGate(repoRoot) {
  const installed = path.join(repoRoot, 'docs', '00-governance', 'scripts', 'sdlc-gate.cjs');
  return fs.existsSync(installed) ? installed : REPO_BUNDLE;
}

/** Run the project (or explicit) gate bundle with --repo-root and --json by default. */
export function runGate(repoRoot, args, opts = {}) {
  const bundle = opts.bundle || projectGate(repoRoot);
  const fullArgs = [bundle, ...args];
  if (!opts.noRepoRoot) fullArgs.push('--repo-root', repoRoot);
  if (opts.json !== false && !args.includes('--json')) fullArgs.push('--json');
  const res = runProcess(process.execPath, fullArgs, { cwd: opts.cwd || (fs.existsSync(repoRoot) ? repoRoot : REPO_ROOT), env: opts.env });
  let json = null;
  if (opts.json !== false) {
    try { json = JSON.parse(res.stdout); } catch { /* tests assert JSON when needed */ }
  }
  return { ...res, json };
}

export function runRepoCli(args, opts = {}) {
  const res = runProcess(process.execPath, [REPO_BUNDLE, ...args], { cwd: opts.cwd || REPO_ROOT, env: opts.env });
  let json = null;
  try { json = JSON.parse(res.stdout); } catch { /* human output / error */ }
  return { ...res, json };
}

export function writeFileEnsured(absPath, content) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
}
export function readText(root, rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
export function writeText(root, rel, content) {
  writeFileEnsured(path.join(root, rel), content);
}
export function removeFile(root, rel) {
  fs.rmSync(path.join(root, rel), { recursive: true, force: true });
}
export function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

export function renderDoc(type, opts = {}) {
  return templatesMod.renderTemplateMarkdown(type, contracts(), { fillGuidance: true, ...opts });
}

export function writeDoc(root, type, opts = {}) {
  const rel = opts.rel || SAMPLE_PLACEMENT[type].relPath;
  const raw = opts.raw !== undefined ? opts.raw : renderDoc(type, opts);
  writeText(root, rel, raw);
  return { type, rel, abs: path.join(root, rel), raw };
}

export function initKit(root) {
  fs.mkdirSync(root, { recursive: true });
  const res = runPwsh(INSTALL_KIT, ['-Action', 'init', '-ProjectRoot', root]);
  if (res.code !== 0) {
    throw new Error(`install-kit init 失败（exit=${res.code}）：\n${res.out.slice(-3000)}`);
  }
  return root;
}

export const OPENAPI_REL = 'docs/design/auth/auth-api-001-card.openapi.yaml';
export const JUNIT_REL = '.sdlc/evidence/junit.xml';
export const MATRIX_REL = 'docs/00-governance/traceability-matrix.md';
export const DEFAULT_TASK = 'TASK-AUTH-02-01';
export const DEFAULT_TASK_PLAN_REL = `.sdlc/plans/${DEFAULT_TASK}.json`;
export function defaultTaskPlan(taskCode = DEFAULT_TASK) {
  return {
    schema_version: 'task-plan/v1',
    task: taskCode,
    mode: 'feature',
    files: [
      'src/main/java/auth/CardFreezeHandler.java',
      'src/test/java/auth/CardFreezeHandlerTest.java',
    ],
    steps: ['写失败测试并确认红', '实现最小代码至绿', '运行 JUnit 与门禁'],
    risks: [{ risk: '并发冻结竞态', mitigation: '唯一约束+事务', rollback: '回退提交' }],
    verification: [{ command: 'mvn -q test', expected: '全部测试通过', evidence: '.sdlc/evidence/junit.xml' }],
  };
}
export function writeTaskPlan(root, taskCode = DEFAULT_TASK, overrides = {}) {
  const plan = { ...defaultTaskPlan(taskCode), ...overrides };
  const rel = `.sdlc/plans/${taskCode}.json`;
  writeText(root, rel, JSON.stringify(plan, null, 2) + '\n');
  return { rel, abs: path.join(root, rel), plan };
}

export const MINIMAL_OPENAPI = `openapi: "3.1.0"
info:
  title: 账户认证接口契约
  version: "1.0.0"
paths:
  "/v1/cards/freeze":
    post:
      operationId: freezeCard
      summary: 冻结指定卡片
      x-error-codes:
        - 100001
        - 100003
        - 100005
      parameters:
        - name: Idempotency-Key
          in: header
          required: true
          description: 幂等键（仅在请求头传递）
          schema:
            type: string
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required:
                - cardNo
              properties:
                cardNo:
                  type: string
                reason:
                  type: string
      responses:
        "200":
          description: 处理完成
          headers:
            Idempotent-Replay:
              description: 幂等重放标记
              schema:
                type: string
          content:
            application/json:
              schema:
                type: object
                required:
                  - code
                  - message
                  - data
                  - traceId
                properties:
                  code:
                    type: integer
                  message:
                    type: string
                  data:
                    type:
                      - object
                      - "null"
                  traceId:
                    type: string
        "400":
          description: 请求参数校验失败
          content:
            application/json:
              schema:
                type: object
                required:
                  - code
                  - message
                  - data
                  - traceId
                properties:
                  code:
                    type: integer
                    enum:
                      - 100001
                  message:
                    type: string
                  data:
                    oneOf:
                      - type: object
                      - type: "null"
                  traceId:
                    type: string
`;

export const JUNIT_PASS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="auth" tests="1" failures="0" errors="0" skipped="0">
  <testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption" time="0.01"/>
</testsuite>
`;

export const DEFAULT_MATRIX_ROWS = [
  [
    'MOD-AUTH', 'FEAT-AUTH-01', 'FR-AUTH-01-01', 'BR-AUTH-01-01', 'AC-AUTH-01-01',
    'TD-AUTH-001', 'API-AUTH-001', 'DB-AUTH-001', 'TASK-AUTH-02-01', 'commit:abc1234',
    'TC-AUTH-01-001', 'TR-AUTH-v1.0.0', '—', 'v1.0.0', '已上线', 'docs/testing/auth/auth-tr-v1.0.0.md',
  ],
];

export function populateMatrix(root, { verdict = '是', rows = DEFAULT_MATRIX_ROWS, rel = MATRIX_REL } = {}) {
  const abs = path.join(root, rel);
  let raw = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  raw = raw.replace(/\| 待填 \|/g, `| ${verdict} |`);
  const lines = raw.split('\n');
  const anchorIdx = lines.findIndex((l) => l.trim() === '<!-- table:traceability-main -->');
  if (anchorIdx < 0) throw new Error('追溯矩阵缺少 traceability-main 锚点');
  let sepIdx = -1;
  for (let i = anchorIdx + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sepIdx = i; break; }
  }
  if (sepIdx < 0) throw new Error('追溯矩阵主表缺少分隔行');
  const rowLines = rows.map((r) => `| ${r.join(' | ')} |`);
  lines.splice(sepIdx + 1, 0, ...rowLines);
  fs.writeFileSync(abs, lines.join('\n'), 'utf8');
  return lines.join('\n');
}

export function writeJunit(root, xml = JUNIT_PASS_XML, rel = JUNIT_REL) {
  writeText(root, rel, xml);
  return path.join(root, rel);
}

export const AUTHOR_SESSION_ID = 'sdlc-test-author-session';
export const CRITIC_SESSION_ID = 'sdlc-test-critic-session';
export const TEST_STANDARD_REL = 'docs/standards/document-knowledge-management-standard.md';

/** v4.1 证据可信度字段（会话隔离/规范条款/抽样复跑），供测试夹具与示例复用 */
export function integrityFields({ docType = null } = {}) {
  const fields = {
    critic_session: { session_id: CRITIC_SESSION_ID, isolated: true },
    standards_checked: [
      {
        standard: TEST_STANDARD_REL,
        clause: '第 1 章',
        verdict: 'compliant',
        evidence: '已打开规范文件核对第 1 章总则条款',
      },
    ],
  };
  if (docType === 'DELIVERY') {
    fields.verification_runs = [{ command: 'node --test', exit_code: 0, summary: '抽样复跑全部通过' }];
  }
  return fields;
}

export function makeCriticReport(packJson, opts = {}) {
  const findings = opts.findings || [];
  const hasBlocking = findings.some((f) => f.severity === 'blocker' || f.severity === 'major');
  const verdict = opts.verdict !== undefined ? opts.verdict : (hasBlocking ? 'revise' : 'pass');
  const report = {
    schema_version: 'critic-report/v1',
    target: opts.target !== undefined ? opts.target : packJson.target,
    target_hash: opts.targetHash !== undefined ? opts.targetHash : packJson.target_hash,
    verdict,
    findings,
  };
  const evidenceHash = opts.evidenceHash !== undefined ? opts.evidenceHash : packJson.evidence_hash;
  if (evidenceHash !== undefined) report.evidence_hash = evidenceHash;
  if (!opts.omitIntegrity) {
    const docType = opts.docType !== undefined ? opts.docType : (packJson.doc_type || (packJson.delivery_evidence ? 'DELIVERY' : null));
    Object.assign(report, integrityFields({ docType }));
  }
  return report;
}

export function packReviewBundle(root, rels) {
  return runGate(root, ['review', 'pack', '--files', rels.join(','), '--author-session', AUTHOR_SESSION_ID]);
}

export function submitBundleReport(root, rels, report, name = 'bundle-report.json') {
  const reportRel = `.sdlc/evidence/${name}`;
  writeText(root, reportRel, JSON.stringify(report, null, 2) + '\n');
  const res = runGate(root, ['review', 'submit', '--files', rels.join(','), '--report', path.join(root, reportRel), '--author-session', AUTHOR_SESSION_ID]);
  return { ...res, reportRel };
}

export function submitReport(root, rel, report, name = 'critic-report.json') {
  const reportRel = `.sdlc/evidence/${name}`;
  writeText(root, reportRel, JSON.stringify(report, null, 2) + '\n');
  const res = runGate(root, ['review', 'submit', '--file', rel, '--report', path.join(root, reportRel), '--author-session', AUTHOR_SESSION_ID]);
  return { ...res, reportRel };
}

export function packReview(root, rel) {
  return runGate(root, ['review', 'pack', '--file', rel, '--author-session', AUTHOR_SESSION_ID]);
}

export function submitPass(root, rel, opts = {}) {
  const pack = packReview(root, rel);
  if (pack.code !== 0) throw new Error(`review pack 失败：${pack.out}`);
  const report = makeCriticReport(pack.json, opts);
  return { pack, ...submitReport(root, rel, report, opts.name || 'critic-pass.json') };
}

export function removeStoredReview(root, rel) {
  const key = crypto.createHash('sha256')
    .update(String(rel).replace(/\\/g, '/').replace(/^\.\//, '').trim(), 'utf8')
    .digest('hex').slice(0, 16);
  removeFile(root, `.sdlc/reviews/${key}.json`);
}

export const TASKLIST_PROGRESS_DEFAULT = '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 0 | 0 | 未开始 | 2026-12-23 |';
export const TASKLIST_CHECKLIST_DEFAULT = '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 未开始 | TC-AUTH-01-001 | 未测试 | — |';
export const TASKLIST_INDEX_DEFAULT = '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | — |';

export function markTaskListDeveloped(root, rel = 'docs/tasks/task-list.md') {
  replaceOnce(root, rel, TASKLIST_CHECKLIST_DEFAULT,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 未测试 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |');
  replaceOnce(root, rel, TASKLIST_PROGRESS_DEFAULT,
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 0 | 待测试 | 2026-12-23 |');
  replaceOnce(root, rel, TASKLIST_INDEX_DEFAULT,
    '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |');
}

export function markTaskListTested(root, rel = 'docs/tasks/task-list.md', tcRel = 'docs/testing/auth/auth-test-cases.md') {
  const devChecklist = '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 未测试 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |';
  replaceOnce(root, rel, devChecklist,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |');
  replaceOnce(root, rel, '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 0 | 待测试 | 2026-12-23 |',
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |');
  replaceOnce(root, tcRel,
    '| TC-AUTH-01-001 | 卡片挂失冻结后消费被拒绝 | 正向 | P0 | AC-AUTH-01-01 | 未执行 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | — |',
    '| TC-AUTH-01-001 | 卡片挂失冻结后消费被拒绝 | 正向 | P0 | AC-AUTH-01-01 | 通过 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | .sdlc/evidence/junit.xml |');
}

/**
 * Build a complete, staged v4 project in a temp dir:
 * real install-kit init -> 22 clean docs (原 21 类 + TASKLIST 活清单) -> OpenAPI -> matrix -> JUnit ->
 * docpack build -> Critic pass records for all non-living deliverables. TASKLIST/TC are marked
 * completed/passed so the clean fixture satisfies G1–G8 stage-check (incl. review coverage) and
 * TASKLIST-CONSISTENCY; the shipped templates keep 未开始/未测试 defaults.
 */
export function createCleanProject({ prefix = 'sdlc-v4-project-' } = {}) {
  const root = makeTempDir(prefix);
  initKit(root);
  const docs = {};
  for (const type of Object.keys(contracts().types)) {
    docs[type] = writeDoc(root, type).rel;
  }
  writeText(root, OPENAPI_REL, MINIMAL_OPENAPI);
  populateMatrix(root);
  writeJunit(root);
  markTaskListDeveloped(root, docs.TASKLIST);
  markTaskListTested(root, docs.TASKLIST, docs.TC);
  const build = runGate(root, ['docpack', 'build', '--path', docs.TASK]);
  if (build.code !== 0) throw new Error(`createCleanProject docpack build 失败：${build.out}`);
  writeTaskPlan(root, DEFAULT_TASK);
  for (const type of Object.keys(contracts().types)) {
    if (type === 'TASKLIST') continue;
    const review = submitPass(root, docs[type], { name: `critic-pass-${type.toLowerCase()}.json` });
    if (review.code !== 0) throw new Error(`createCleanProject review submit 失败（${type}）：${review.out}`);
  }
  return { root, docs, rels: docs };
}

export function cloneProject(project, prefix = 'sdlc-v4-clone-') {
  const dst = makeTempDir(prefix);
  fs.cpSync(project.root, dst, { recursive: true });
  return { ...project, root: dst };
}

export function replaceOnce(root, rel, search, replacement) {
  const abs = path.join(root, rel);
  const raw = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const parts = raw.split(search);
  if (parts.length !== 2) {
    throw new Error(`${rel} 中期望精确匹配 1 次，实际 ${parts.length - 1} 次：${JSON.stringify(search.slice(0, 100))}`);
  }
  const next = parts[0] + replacement + parts[1];
  fs.writeFileSync(abs, next, 'utf8');
  return next;
}

export function mutateDoc(root, rel, fn) {
  const abs = path.join(root, rel);
  const raw = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const next = fn(raw);
  if (typeof next !== 'string' || next === raw) throw new Error(`mutateDoc 未改变内容：${rel}`);
  fs.writeFileSync(abs, next, 'utf8');
  return next;
}

export function ruleIds(res) {
  return (res.json && res.json.findings ? res.json.findings : []).map((f) => f.rule_id);
}
export function findingsOf(res, ruleId) {
  return (res.json && res.json.findings ? res.json.findings : []).filter((f) => f.rule_id === ruleId);
}
export function assertIncludes(assert, text, needle, msg) {
  assert.ok(String(text).includes(needle), msg || `期望包含 ${JSON.stringify(needle)}，实际=${String(text).slice(0, 300)}`);
}

export function listFilesRecursive(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFilesRecursive(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

export function frontmatterKeys(raw) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return [];
  const keys = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') break;
    const m = /^([^\s#][^:]*):/.exec(lines[i]);
    if (m) keys.push(m[1].trim());
  }
  return keys;
}
