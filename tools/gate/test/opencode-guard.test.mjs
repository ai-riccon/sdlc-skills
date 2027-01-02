import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
const KIT_ROOT = path.join(REPO_ROOT, 'sdlc-install', 'assets', 'kit');
const PLUGIN_PATH = path.join(KIT_ROOT, '.opencode', 'plugins', 'sdlc-guard.js');
const OPENCODE_JSON = path.join(KIT_ROOT, '.opencode', 'opencode.json');
const GUARD_POLICY = path.join(KIT_ROOT, '.sdlc', 'guard-policy.json');
const INSTALL_KIT = path.join(REPO_ROOT, 'sdlc-install', 'scripts', 'install-kit.ps1');

const pluginModule = await import(pathToFileURL(PLUGIN_PATH).href);
const plugin = pluginModule.default;
const { createGuard, checkToolCall, checkShellCommand, isSensitivePath, DEFAULT_PROTECTED_WRITE } = pluginModule;

const tempDirs = [];
after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort cleanup
    }
  }
});

function makeTempDir(prefix = 'sdlc-guard-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeText(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

function readTextFile(abs) {
  return fs.readFileSync(abs, 'utf8');
}

const TASK_REL = 'docs/tasks/auth-task-02-01.md';
const TASK_CODE = 'TASK-AUTH-02-01';
const PLAN_REL = `.sdlc/plans/${TASK_CODE}.json`;

function taskDoc({ generated = 'ctx: original generated slice', title = '卡片冻结接口实现任务包' } = {}) {
  return `---
code: ${TASK_CODE}
template_version: v4.0
version: v1.0
title: ${title}
write_scope:
  - "src/main/java/auth/**"
  - "src/test/java/auth/**"
doc_scope:
  - "docs/tasks/**"
allowed_commands:
  - npm test
denied_actions:
  - force-push
---

# ${title}

## 2. 引用区

上游引用见 docs/requirements/auth/auth-mod.md。

## 3. 生成区（工具写入，禁止手改）

<!-- SDLC:GENERATED:BEGIN -->
${generated}
<!-- SDLC:GENERATED:END -->

## 4. 开发任务清单

- 原始任务说明
`;
}

function featurePlan(overrides = {}) {
  return {
    schema_version: 'task-plan/v1',
    task: TASK_CODE,
    mode: 'feature',
    files: [
      'src/main/java/auth/CardFreezeHandler.java',
      'src/test/java/auth/CardFreezeHandlerTest.java',
    ],
    steps: ['写失败测试并确认红', '实现最小代码到绿', '运行 JUnit 与门禁'],
    risks: [{ risk: '并发冻结竞态', mitigation: '唯一约束+事务', rollback: '回退提交' }],
    verification: [{ command: 'npm test', expected: '全部测试通过', evidence: '.sdlc/evidence/junit.xml' }],
    ...overrides,
  };
}

function makeProject({ withTask = true, withPlan = true, withActive = false, plan = featurePlan() } = {}) {
  const root = makeTempDir();
  if (withTask) writeText(root, TASK_REL, taskDoc());
  if (withPlan) writeText(root, PLAN_REL, JSON.stringify(plan, null, 2) + '\n');
  if (withActive) writeText(root, '.sdlc/active-task.json', JSON.stringify({ task: TASK_CODE, plan: PLAN_REL }, null, 2) + '\n');
  return root;
}

function activate(root, plan = featurePlan()) {
  writeText(root, PLAN_REL, JSON.stringify(plan, null, 2) + '\n');
  writeText(root, '.sdlc/active-task.json', JSON.stringify({ task: TASK_CODE, plan: PLAN_REL }, null, 2) + '\n');
}

function makeMockCtx(root, { withPermission = true } = {}) {
  const registered = { tool: {}, shell: {}, permission: [] };
  const ctx = {
    location: { directory: root },
    tool: {
      hook: async (name, cb) => {
        registered.tool[name] = cb;
        return { dispose() {} };
      },
    },
    shell: {
      hook: async (name, cb) => {
        registered.shell[name] = cb;
        return { dispose() {} };
      },
    },
  };
  if (withPermission) {
    ctx.permission = {
      hook: async (name, cb) => {
        registered.permission.push({ name, cb });
        return { dispose() {} };
      },
    };
  }
  return { ctx, registered };
}

async function setupV2(root, opts) {
  const { ctx, registered } = makeMockCtx(root, opts);
  await plugin.setup(ctx);
  return registered;
}

async function callTool(hooks, tool, input) {
  const fn = hooks.tool['execute.before'];
  assert.equal(typeof fn, 'function', 'execute.before hook 未注册');
  return fn({ tool, input });
}

async function callShell(hooks, command, cwd) {
  const fn = hooks.shell['create.before'];
  assert.equal(typeof fn, 'function', 'shell create.before hook 未注册');
  return fn({ command, cwd });
}

async function expectDeny(fn, pattern, code) {
  await assert.rejects(
    (async () => fn())(),
    (err) => {
      assert.ok(err instanceof Error, '拒绝必须通过 throw Error 反馈');
      assert.match(String(err.message), /修复方法：/, '拒绝原因必须包含修复方法');
      if (pattern) assert.match(String(err.message), pattern);
      if (code) assert.equal(err.code, code);
      return true;
    },
  );
}

// ---------------------------------------------------------------------------
// V2 plugin shape / protected paths / sensitive paths
// ---------------------------------------------------------------------------

test('插件结构：默认导出 id/setup/server，零外部依赖', () => {
  assert.equal(plugin.id, 'sdlc.guard');
  assert.equal(typeof plugin.setup, 'function');
  assert.equal(typeof plugin.server, 'function');
  assert.equal(pluginModule.PLUGIN_ID, 'sdlc.guard');
  assert.equal(typeof createGuard, 'function');
  assert.equal(typeof checkToolCall, 'function');
  assert.equal(typeof checkShellCommand, 'function');

  const source = fs.readFileSync(PLUGIN_PATH, 'utf8');
  assert.ok(!source.includes('@opencode/plugin'), '插件不得依赖 @opencode/plugin');
  const imports = [...source.matchAll(/^\s*import\s+[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ['node:fs', 'node:path'], `插件只允许 Node 内置 fs/path，实际 import=${imports.join(',')}`);
  assert.ok(!/^\s*import\s+[^;]*?from\s+['"](?!node:)/m.test(source), '不得 import 第三方模块');
});

test('V2 全局护栏：受保护路径写入/edit/patch 拒绝，读取允许', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  for (const tool of ['write', 'edit', 'patch']) {
    const rel = 'docs/00-governance/templates/task-pack-template.md';
    const input = tool === 'write'
      ? { filePath: rel, content: 'tampered' }
      : tool === 'edit'
        ? { filePath: rel, oldString: 'a', newString: 'b' }
        : { patchText: `--- a/${rel}\n+++ b/${rel}\n@@ -1 +1 @@\n-a\n+b\n` };
    await expectDeny(() => callTool(hooks, tool, input), /GUARD-PROTECTED-PATH/, 'SDLC_GUARD_DENIED');
  }

  for (const rel of [
    'docs/00-governance/templates/nested/task-pack-template.md',
    'docs/00-governance/scripts/sdlc-gate.cjs',
    'contracts/rules.json',
    'contracts/docs/types.json',
    '.sdlc/reviews/abcdef0123456789.json',
    '.sdlc/evidence/junit.xml',
    'docs/.archive/20261229/docs/requirements/prd-100-auth.md',
  ]) {
    for (const tool of ['write', 'edit', 'patch']) {
      const input = tool === 'write'
        ? { filePath: rel, content: 'x' }
        : tool === 'edit'
          ? { path: rel, oldString: 'a', newString: 'b' }
          : { patchText: `--- a/${rel}\n+++ b/${rel}\n@@ -1 +1 @@\n-a\n+b\n` };
      const result = guard.checkToolCall(tool, input);
      assert.equal(result.allowed, false, `应拒绝 ${tool} ${rel}`);
      assert.equal(result.rule, 'GUARD-PROTECTED-PATH', `${tool} ${rel}`);
      assert.match(result.reason, /修复方法：/);
    }
  }

  // Windows 反斜杠 + 绝对路径 + 路径遍历仍命中
  assert.equal(guard.checkToolCall('write', { filePath: 'docs\\00-governance\\templates\\x.md', content: 'x' }).allowed, false);
  assert.equal(guard.checkToolCall('write', { path: path.join(root, 'contracts', 'rules.json'), content: 'x' }).allowed, false);
  assert.equal(guard.checkToolCall('write', { path: './contracts/../contracts/rules.json', content: 'x' }).allowed, false);

  // 读取受保护路径允许（只读门禁脚本/契约/模板）
  assert.equal(guard.checkToolCall('read', { filePath: 'contracts/rules.json' }).allowed, true);
  assert.equal(guard.checkToolCall('read', { filePath: 'docs/00-governance/scripts/sdlc-gate.cjs' }).allowed, true);
  assert.equal(guard.checkToolCall('read', { path: 'docs/00-governance/templates/task-pack-template.md' }).allowed, true);

  // 非保护路径正常写允许
  assert.equal(guard.checkToolCall('write', { filePath: 'README.md', content: 'ok' }).allowed, true);
  assert.ok(DEFAULT_PROTECTED_WRITE.includes('contracts'));
});

test('敏感文件：读取/编辑被拒绝，.env.example 允许，支持反斜杠/大小写/绝对路径', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  writeText(root, 'src/app.ts', 'export const ok = true;\n');
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  assert.equal(isSensitivePath('.env'), true);
  assert.equal(isSensitivePath('.env.local'), true);
  assert.equal(isSensitivePath('.env.example'), false);
  assert.equal(isSensitivePath('config/.env.production'), true);
  assert.equal(isSensitivePath('secrets/api-token.txt'), true);
  assert.equal(isSensitivePath('certs/server.pem'), true);
  assert.equal(isSensitivePath('keys/private.key'), true);
  assert.equal(isSensitivePath('keystore/client.p12'), true);
  assert.equal(isSensitivePath('certs/client.pfx'), true);
  assert.equal(isSensitivePath('.npmrc'), true);
  assert.equal(isSensitivePath('.aws/credentials'), true);
  assert.equal(isSensitivePath('.ssh/id_rsa'), true);
  assert.equal(isSensitivePath('docs/standards/secrets-management.md'), false);

  const deniedReads = [
    '.env',
    '.ENV',
    '.env.local',
    'config/.env.production',
    'secrets/api-token.txt',
    'secrets\\api-token.txt',
    'certs/server.pem',
    'private.key',
    'client.p12',
    'client.pfx',
    '.npmrc',
    '.aws/credentials',
    '.ssh/id_rsa',
    path.join(root, '.env'),
    path.join(os.tmpdir(), 'secrets', 'id_rsa'),
  ];
  for (const rel of deniedReads) {
    const result = guard.checkToolCall('read', { filePath: rel });
    assert.equal(result.allowed, false, `read 应拒绝 ${rel}`);
    assert.equal(result.rule, 'GUARD-SENSITIVE-PATH');
    assert.match(result.reason, /修复方法：/);
  }
  for (const tool of ['write', 'edit']) {
    for (const rel of ['.env', '.env.local', 'secrets/token.txt', 'certs/server.pem', 'foo.key']) {
      const input = tool === 'write'
        ? { filePath: rel, content: 'secret' }
        : { filePath: rel, oldString: 'a', newString: 'b' };
      const result = guard.checkToolCall(tool, input);
      assert.equal(result.allowed, false, `${tool} 应拒绝 ${rel}`);
      assert.equal(result.rule, 'GUARD-SENSITIVE-PATH');
    }
  }

  // .env.example 读写均允许（不受保护路径影响）
  assert.equal(guard.checkToolCall('read', { filePath: '.env.example' }).allowed, true);
  assert.equal(guard.checkToolCall('write', { filePath: '.env.example', content: 'APP_PORT=8080\n' }).allowed, true);
  assert.equal(guard.checkToolCall('read', { filePath: 'src/app.ts' }).allowed, true);

  // glob/grep 路径与 glob 模式
  assert.equal(guard.checkToolCall('glob', { pattern: '**/*.ts', path: 'src' }).allowed, true);
  assert.equal(guard.checkToolCall('glob', { pattern: '**/*.pem', path: '.' }).allowed, false);
  assert.equal(guard.checkToolCall('glob', { pattern: '**/.env*', path: '.' }).allowed, false);
  assert.equal(guard.checkToolCall('glob', { pattern: '**/*', path: 'secrets' }).allowed, false);
  assert.equal(guard.checkToolCall('grep', { pattern: 'TODO', path: 'src' }).allowed, true);
  assert.equal(guard.checkToolCall('grep', { pattern: 'TOKEN', path: '.env' }).allowed, false);

  // V2 hook 同样阻断
  await expectDeny(() => callTool(hooks, 'read', { filePath: '.env' }), /GUARD-SENSITIVE-PATH/);
  await expectDeny(() => callTool(hooks, 'write', { filePath: 'secrets\\token.txt', content: 'x' }), /GUARD-SENSITIVE-PATH/);
});

// ---------------------------------------------------------------------------
// TASK generated region
// ---------------------------------------------------------------------------

test('TASK 生成区：edit/write/patch 修改生成区拒绝，其他章节正常编辑', async () => {
  const root = makeProject({ withTask: true, withPlan: false });
  const hooks = await setupV2(root);
  const guard = createGuard(root);
  const taskAbs = path.join(root, TASK_REL);
  const original = readTextFile(taskAbs);

  await expectDeny(
    () => callTool(hooks, 'edit', {
      filePath: TASK_REL,
      oldString: 'ctx: original generated slice',
      newString: 'ctx: tampered',
    }),
    /GUARD-TASK-GENERATED/,
  );
  assert.match(
    guard.checkToolCall('write', { filePath: TASK_REL, content: original.replace('original generated slice', 'tampered') }).reason,
    /docpack refresh/,
  );
  assert.equal(
    guard.checkToolCall('edit', {
      filePath: TASK_REL,
      oldString: 'original generated slice',
      new_string: 'tampered snake',
    }).allowed,
    false,
    '兼容 snake_case old_string/new_string 字段',
  );

  // 生成区之外的编辑允许
  const outside = guard.checkToolCall('edit', {
    filePath: TASK_REL,
    oldString: '- 原始任务说明',
    newString: '- 更新后的任务说明',
  });
  assert.equal(outside.allowed, true, outside.reason || '');
  const outsideWrite = guard.checkToolCall('write', {
    filePath: TASK_REL,
    content: original.replace('- 原始任务说明', '- 整文更新任务说明'),
  });
  assert.equal(outsideWrite.allowed, true, outsideWrite.reason || '');

  // patch：行号精确命中生成区拒绝；生成区之外修改允许
  const lines = original.split('\n');
  const genLine = lines.findIndex((l) => l.includes('ctx: original generated slice')) + 1;
  const noteLine = lines.findIndex((l) => l.includes('- 原始任务说明')) + 1;
  assert.ok(genLine > 0 && noteLine > 0);
  const patchGen = `--- a/${TASK_REL}\n+++ b/${TASK_REL}\n@@ -${genLine},1 +${genLine},1 @@\n-ctx: original generated slice\n+ctx: tampered slice\n`;
  await expectDeny(() => callTool(hooks, 'patch', { patchText: patchGen }), /GUARD-TASK-GENERATED/);
  const patchOutside = `--- a/${TASK_REL}\n+++ b/${TASK_REL}\n@@ -${noteLine},1 +${noteLine},1 @@\n-- 原始任务说明\n+- 更新后的说明\n`;
  const patchOutsideResult = guard.checkToolCall('patch', { patchText: patchOutside });
  assert.equal(patchOutsideResult.allowed, true, patchOutsideResult.reason || '');
  // 补丁上下文包含生成区标记但未修改生成区行时允许（编辑紧邻生成区的标题）
  const closeLine = genLine - 6; // "## 3. 生成区" 附近（上下文可能触及生成区标记）
  const patchContextOnly = `--- a/${TASK_REL}\n+++ b/${TASK_REL}\n@@ -${closeLine},7 +${closeLine},7 @@\n ## 3. 生成区（工具写入，禁止手改）\n \n <!-- SDLC:GENERATED:BEGIN -->\n ${lines[genLine - 1]}\n <!-- SDLC:GENERATED:END -->\n`;
  // 上面的补丁无改动行（纯上下文）应允许或至少不因上下文误报；这里直接验证真实"编辑生成区前一行"场景：
  const beforeGenHeading = lines[genLine - 3]; // section heading line
  const beforeIdx = genLine - 2; // 1-based line of heading
  const patchAdjacent = `--- a/${TASK_REL}\n+++ b/${TASK_REL}\n@@ -${beforeIdx},4 +${beforeIdx},4 @@\n-${beforeGenHeading}\n+${beforeGenHeading}（更新）\n \n <!-- SDLC:GENERATED:BEGIN -->\n ${lines[genLine - 1]}\n`;
  void patchContextOnly;
  assert.equal(guard.checkToolCall('patch', { patchText: patchAdjacent }).allowed, true, '紧邻生成区的标题修改不应因上下文行误报');

  // 新建 TASK：模板占位允许；伪造生成内容拒绝
  const newTask = (generated) => `---
code: TASK-NEW-01-01
template_version: v4.0
version: v1.0
title: 新任务
write_scope:
  - "src/**"
doc_scope:
  - "docs/tasks/**"
---

# 新任务

## 3. 生成区

<!-- SDLC:GENERATED:BEGIN -->
${generated}
<!-- SDLC:GENERATED:END -->
`;
  assert.equal(
    guard.checkToolCall('write', { filePath: 'docs/tasks/new-task-placeholder.md', content: newTask('ctx: 无') }).allowed,
    true,
  );
  assert.equal(
    guard.checkToolCall('write', { filePath: 'docs/tasks/new-task-fake.md', content: newTask('ctx: fabricated upstream slice') }).allowed,
    false,
  );
});

// ---------------------------------------------------------------------------
// Active task scope
// ---------------------------------------------------------------------------

test('active-task 写域：计划/TASK scope/受控目录允许，越界与外部写入拒绝，无 active-task 不误伤', async () => {
  const root = makeProject({ withTask: true, withPlan: true, withActive: true });
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  const allowed = [
    'src/main/java/auth/CardFreezeHandler.java', // plan files
    'src/main/java/auth/ExtraHandler.java', // write_scope
    'src/test/java/auth/CardFreezeHandlerTest.java', // plan files + write_scope
    'docs/tasks/notes.md', // doc_scope
    '.sdlc/plans/TASK-AUTH-02-01.json',
    '.sdlc/grilling/session-01.md',
    '.sdlc/triage/state.json',
    '.sdlc/review-packs/report.json',
  ];
  for (const rel of allowed) {
    const result = guard.checkToolCall('write', { filePath: rel, content: 'allowed' });
    assert.equal(result.allowed, true, `${rel} 应允许：${result.reason || ''}`);
    await callTool(hooks, 'write', { filePath: rel, content: 'allowed' });
  }

  const denied = [
    ['src/main/java/other/Other.java', /GUARD-TASK-SCOPE/],
    ['src/other/NewFile.java', /GUARD-TASK-SCOPE/],
    ['README.md', /GUARD-TASK-SCOPE/],
    ['.sdlc/active-task.json', /GUARD-ACTIVE-TASK/],
    ['.sdlc/evidence/junit.xml', /GUARD-PROTECTED-PATH/],
    ['.sdlc/reviews/abc.json', /GUARD-PROTECTED-PATH/],
    ['contracts/rules.json', /GUARD-PROTECTED-PATH/],
  ];
  for (const [rel, pattern] of denied) {
    const result = guard.checkToolCall('write', { filePath: rel, content: 'x' });
    assert.equal(result.allowed, false, `${rel} 应拒绝`);
    assert.match(result.reason, pattern);
    assert.match(result.reason, /修复方法：/);
  }

  // 相对路径越界 / 绝对路径外部写入拒绝
  assert.equal(guard.checkToolCall('write', { filePath: '../outside.txt', content: 'x' }).rule, 'GUARD-EXTERNAL-WRITE');
  const outsideAbs = path.join(os.tmpdir(), 'sdlc-guard-outside-write.txt');
  assert.equal(guard.checkToolCall('write', { filePath: outsideAbs, content: 'x' }).rule, 'GUARD-EXTERNAL-WRITE');

  // 读取不受写域限制（非敏感）
  assert.equal(guard.checkToolCall('read', { filePath: 'src/main/java/other/Other.java' }).allowed, true);
  assert.equal(guard.checkToolCall('read', { filePath: 'README.md' }).allowed, true);

  // V2 hook 拒绝越界
  await expectDeny(() => callTool(hooks, 'write', { filePath: 'src/other/NewFile.java', content: 'x' }), /GUARD-TASK-SCOPE/);

  // active-task 仅给 task（未写 plan 字段）时，默认读取 .sdlc/plans/<task>.json
  writeText(root, '.sdlc/active-task.json', JSON.stringify({ task: TASK_CODE }) + '\n');
  assert.equal(guard.checkToolCall('write', { filePath: 'src/main/java/auth/CardFreezeHandler.java', content: 'x' }).allowed, true);

  // 无 active-task：不启用动态写域校验（普通文档/代码编辑不误伤）
  fs.rmSync(path.join(root, '.sdlc/active-task.json'), { force: true });
  assert.equal(guard.checkToolCall('write', { filePath: 'README.md', content: 'ok' }).allowed, true);
  assert.equal(guard.checkToolCall('write', { filePath: 'src/other/NewFile.java', content: 'ok' }).allowed, true);
  assert.equal(guard.checkToolCall('write', { filePath: 'docs/00-governance/templates/x.md', content: 'x' }).allowed, false);
  assert.equal(guard.checkToolCall('read', { filePath: 'secrets/token.txt' }).allowed, false);
});

// ---------------------------------------------------------------------------
// Bugfix test protection
// ---------------------------------------------------------------------------

test('bugfix 模式：禁止修改既存测试文件，仅允许 new_test_files 中尚不存在的新测试', async () => {
  const root = makeProject({ withTask: true, withPlan: false });
  const existingTest = 'src/test/java/auth/CardFreezeHandlerTest.java';
  writeText(root, existingTest, 'class CardFreezeHandlerTest {}\n');
  writeText(root, 'tests/test_existing.py', 'def test_ok(): pass\n');
  writeText(root, 'src/foo.test.ts', 'test("x", () => {});\n');
  const bugfixPlan = featurePlan({
    mode: 'bugfix',
    files: ['src/main/java/auth/CardFreezeHandler.java'],
    new_test_files: ['src/test/java/auth/NewFreezeTest.java'],
  });
  activate(root, bugfixPlan);
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  // 既存测试文件：write/edit/patch 均拒绝
  for (const tool of ['write', 'edit', 'patch']) {
    const rel = existingTest;
    const input = tool === 'write'
      ? { filePath: rel, content: 'changed' }
      : tool === 'edit'
        ? { filePath: rel, oldString: 'CardFreezeHandlerTest', newString: 'Tampered' }
        : { patchText: `*** Begin Patch\n*** Update File: ${rel}\n@@\n-class CardFreezeHandlerTest {}\n+class Tampered {}\n*** End Patch\n` };
    const result = guard.checkToolCall(tool, input);
    assert.equal(result.allowed, false, `bugfix 既存测试 ${tool} 应拒绝`);
    assert.equal(result.rule, 'GUARD-BUGFIX-TEST');
    assert.match(result.reason, /修复方法：/);
  }
  assert.equal(guard.checkToolCall('write', { filePath: 'tests/test_existing.py', content: 'x' }).rule, 'GUARD-BUGFIX-TEST');
  assert.equal(guard.checkToolCall('write', { filePath: 'src/foo.test.ts', content: 'x' }).rule, 'GUARD-BUGFIX-TEST');
  await expectDeny(
    () => callTool(hooks, 'edit', { filePath: existingTest, oldString: 'CardFreezeHandlerTest', newString: 'X' }),
    /GUARD-BUGFIX-TEST/,
  );

  // 计划 new_test_files 登记且不存在：write 允许
  const newTest = 'src/test/java/auth/NewFreezeTest.java';
  const createNew = guard.checkToolCall('write', { filePath: newTest, content: 'class NewFreezeTest {}\n' });
  assert.equal(createNew.allowed, true, createNew.reason || '');
  await callTool(hooks, 'write', { filePath: newTest, content: 'class NewFreezeTest {}\n' });
  // 新测试文件一旦已存在，再次修改也拒绝（只允许创建）
  writeText(root, newTest, 'class NewFreezeTest {}\n');
  assert.equal(guard.checkToolCall('write', { filePath: newTest, content: 'class NewFreezeTest { /* changed */ }\n' }).rule, 'GUARD-BUGFIX-TEST');

  // 未在 new_test_files 登记的新测试文件拒绝
  const unlisted = guard.checkToolCall('write', { filePath: 'src/test/java/auth/ExtraTest.java', content: 'x' });
  assert.equal(unlisted.allowed, false);
  assert.equal(unlisted.rule, 'GUARD-BUGFIX-TEST');
  assert.match(unlisted.reason, /new_test_files/);
  assert.equal(guard.checkToolCall('write', { filePath: 'tests/test_new_unlisted.py', content: 'x' }).rule, 'GUARD-BUGFIX-TEST');

  // patch Add File 登记的新测试允许，未登记拒绝
  const addListed = `*** Begin Patch\n*** Add File: src/test/java/auth/PatchNewTest.java\n+class PatchNewTest {}\n*** End Patch\n`;
  writeText(root, PLAN_REL, JSON.stringify(featurePlan({
    mode: 'bugfix',
    files: ['src/main/java/auth/CardFreezeHandler.java'],
    new_test_files: ['src/test/java/auth/NewFreezeTest.java', 'src/test/java/auth/PatchNewTest.java'],
  }), null, 2) + '\n');
  assert.equal(guard.checkToolCall('patch', { patchText: addListed }).allowed, true);
  const addUnlisted = `*** Begin Patch\n*** Add File: src/test/java/auth/PatchBadTest.java\n+class PatchBadTest {}\n*** End Patch\n`;
  assert.equal(guard.checkToolCall('patch', { patchText: addUnlisted }).rule, 'GUARD-BUGFIX-TEST');

  // 非测试源码文件在计划/files/write_scope 内允许
  assert.equal(guard.checkToolCall('write', { filePath: 'src/main/java/auth/CardFreezeHandler.java', content: 'class OK {}' }).allowed, true);

  // feature 模式不启用 bugfix 测试保护
  activate(root, featurePlan({ files: [existingTest] }));
  assert.equal(guard.checkToolCall('write', { filePath: existingTest, content: 'changed' }).allowed, true);
});

// ---------------------------------------------------------------------------
// Shell guard
// ---------------------------------------------------------------------------

test('shell 护栏：危险命令/敏感读取/受保护路径写入拒绝，常规命令允许', async () => {
  const root = makeProject({ withTask: true, withPlan: false });
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  const dangerous = [
    ['git push --force origin main', /GUARD-SHELL-DANGER/],
    ['git push -f', /GUARD-SHELL-DANGER/],
    ['git -C . push --force-with-lease origin main', /GUARD-SHELL-DANGER/],
    ['git reset --hard HEAD~1', /GUARD-SHELL-DANGER/],
    ['git clean -fdx', /GUARD-SHELL-DANGER/],
    ['rm -rf /', /GUARD-SHELL-DANGER/],
    ['rm -rf /*', /GUARD-SHELL-DANGER/],
    ['rm -fr / --no-preserve-root', /GUARD-SHELL-DANGER/],
    ['DROP DATABASE prod', /GUARD-SHELL-DANGER/],
    ['psql -c "DROP TABLE users"', /GUARD-SHELL-DANGER/],
    ['truncate -s 0 data.db', /GUARD-SHELL-DANGER/],
    ['bash -c "git push --force"', /GUARD-SHELL-DANGER/],
    ['pwsh -Command "git reset --hard"', /GUARD-SHELL-DANGER/],
    ['cat .env', /GUARD-SHELL-SENSITIVE/],
    ['type .env', /GUARD-SHELL-SENSITIVE/],
    ['Get-Content .env.local', /GUARD-SHELL-SENSITIVE/],
    ['cat secrets\\api-token.txt', /GUARD-SHELL-SENSITIVE/],
    ['cat config/server.pem', /GUARD-SHELL-SENSITIVE/],
    ['cat .npmrc', /GUARD-SHELL-SENSITIVE/],
    ['cat C:\\Users\\me\\.ssh\\id_rsa', /GUARD-SHELL-SENSITIVE/],
    ['echo hacked > contracts/rules.json', /GUARD-SHELL-PROTECTED/],
    ['cp payload docs/00-governance/templates/task-pack-template.md', /GUARD-SHELL-PROTECTED/],
    ["Set-Content docs/00-governance/scripts/sdlc-gate.cjs 'x'", /GUARD-SHELL-PROTECTED/],
    ["node -e \"require('fs').writeFileSync('contracts/rules.json','x')\"", /GUARD-SHELL-PROTECTED/],
    ['echo x >> docs/tasks/auth-task-02-01.md', /GUARD-TASK-GENERATED/],
  ];
  for (const [command, pattern] of dangerous) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, false, `应拒绝命令：${command}`);
    assert.match(result.reason, pattern, command);
    assert.match(result.reason, /修复方法：/, command);
    await expectDeny(() => callShell(hooks, command, root), pattern);
  }

  const allowed = [
    'node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root .',
    'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    'node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-AUTH-02-01',
    'node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --task TASK-AUTH-02-01',
    'node docs/00-governance/scripts/sdlc-gate.cjs review submit --file docs/tasks/auth-delivery.md --report .sdlc/evidence/report.json',
    'npm test',
    'node --test tools/gate/test/opencode-guard.test.mjs',
    'pwsh -NoProfile -File scripts/test.ps1',
    'git status --short',
    'git diff --stat',
    'git add src/main/java/auth/CardFreezeHandler.java',
    'git commit -m "fix: freeze handler"',
    'git commit -m "docs: mention git push --force is blocked"',
    'git push origin main',
    'git reset --soft HEAD~1',
    'cat .env.example',
    'type .env.example',
    'node -e "console.log(process.env.NODE_ENV)"',
    'pwsh -Command "Write-Output ok"',
    'bash -c "cat .env.example"',
  ];
  for (const command of allowed) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, true, `应允许命令：${command} -> ${result.reason || ''}`);
    await callShell(hooks, command, root);
  }
  assert.equal(checkShellCommand(root, 'git status').allowed, true);
  assert.equal(checkShellCommand(root, 'git push --force').allowed, false);

  // V2 hook cwd 子目录下解析相对路径保护
  await expectDeny(
    () => callShell(hooks, 'echo x > rules.json', path.join(root, 'contracts')),
    /GUARD-SHELL-PROTECTED/,
  );
});

test('shell 外部写默认拒绝：重定向/写 API/PowerShell 写命令均拦截，项目内 review-packs 允许', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const hooks = await setupV2(root);
  const guard = createGuard(root);
  const outsideFile = path.join(os.tmpdir(), `sdlc-guard-outside-${Date.now()}.txt`);
  const outsideDir = path.join(os.tmpdir(), `sdlc-guard-outside-dir-${Date.now()}`);
  const outsidePosix = outsideFile.replace(/\\/g, '/');
  const outsideDirPosix = outsideDir.replace(/\\/g, '/');
  const denied = [
    `echo x > ${outsidePosix}`,
    `echo x > ../outside-${Date.now()}.txt`,
    `node -e "require('fs').writeFileSync(${JSON.stringify(outsidePosix)},'x')"`,
    `Set-Content -Path ${outsidePosix} -Value 'x'`,
    `Out-File -FilePath ${outsidePosix} -Value 'x'`,
    `cp contracts/rules.json ${outsidePosix}`,
    `mkdir -p ${outsideDirPosix}`,
    `New-Item -ItemType Directory -Force ${outsideDirPosix}`,
  ];
  for (const command of denied) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, false, `应拒绝外部写入：${command}`);
    assert.equal(result.rule, 'GUARD-SHELL-EXTERNAL-WRITE', command);
    assert.match(result.reason, /修复方法：/, command);
  }
  await expectDeny(
    () => callShell(hooks, `node -e "require('fs').writeFileSync(${JSON.stringify(outsidePosix)},'x')"`, root),
    /GUARD-SHELL-EXTERNAL-WRITE/,
  );
  assert.equal(guard.checkShell(`Set-Content docs/requirements/note.md 'C:\\temp\\value'`, root).allowed, true, '正文内容含外部路径不应误判为写入目标');
  assert.equal(guard.checkShell(`Out-File -FilePath .sdlc/review-packs/out.md -Value 'C:\\temp\\value'`, root).allowed, true);
  assert.equal(guard.checkShell(`node -e "require('fs').writeFileSync('.sdlc/review-packs/g1-pack.json','{}')"`, root).allowed, true);
});

test('受控归档：gate archive 命令允许，直接写 docs/.archive 仍拒绝', () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const guard = createGuard(root);
  const cmd = 'node docs/00-governance/scripts/sdlc-gate.cjs archive --file docs/requirements/bookmark/prd-100-bookmark.md --date 20270103';
  const allowed = guard.checkShell(cmd, root);
  assert.equal(allowed.allowed, true, allowed.reason || '');
  for (const deniedCmd of [
    'Move-Item docs/requirements/bookmark/prd-100-bookmark.md docs/.archive/20270103/docs/requirements/bookmark/prd-100-bookmark.md',
    'Copy-Item docs/requirements/bookmark/prd-100-bookmark.md docs/.archive/20270103/docs/requirements/bookmark/prd-100-bookmark.md',
    'New-Item -ItemType Directory -Force docs/.archive/20270103/docs/requirements/bookmark',
    "Set-Content docs/.archive/20270103/docs/requirements/bookmark/prd-100-bookmark.md 'x'",
  ]) {
    const result = guard.checkShell(deniedCmd, root);
    assert.equal(result.allowed, false, `应拒绝直接归档写入：${deniedCmd}`);
    assert.equal(result.rule, 'GUARD-SHELL-PROTECTED', deniedCmd);
  }
});

test('allowedExternalWriteRoots 显式白名单：仅允许配置目录内的工具与 shell 写入，目录外仍拒绝', () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const allowedDir = makeTempDir('sdlc-guard-allowed-');
  const otherDir = makeTempDir('sdlc-guard-other-');
  writeText(root, '.sdlc/guard-policy.json', JSON.stringify({
    schema_version: 1,
    enabled: true,
    extraDenyPaths: [],
    extraDenyShell: [],
    allowedExternalWriteRoots: [allowedDir],
  }) + '\n');
  const guard = createGuard(root);
  const allowedFile = path.join(allowedDir, 'report.json');
  const allowedFilePosix = allowedFile.replace(/\\/g, '/');
  const otherFile = path.join(otherDir, 'report.json');
  const otherFilePosix = otherFile.replace(/\\/g, '/');
  assert.equal(guard.checkToolCall('write', { filePath: allowedFile, content: '{}' }).allowed, true);
  assert.equal(guard.checkShell(`node -e "require('fs').writeFileSync(${JSON.stringify(allowedFilePosix)},'{}')"`, root).allowed, true);
  assert.equal(guard.checkShell(`echo x > ${allowedFilePosix}`, root).allowed, true);
  assert.equal(guard.checkToolCall('write', { filePath: otherFile, content: '{}' }).rule, 'GUARD-EXTERNAL-WRITE');
  assert.equal(guard.checkShell(`node -e "require('fs').writeFileSync(${JSON.stringify(otherFilePosix)},'{}')"`, root).rule, 'GUARD-SHELL-EXTERNAL-WRITE');
  const loaded = guard.loadPolicy();
  assert.equal(loaded.allowedExternalWriteRoots.length, 1);
  assert.equal(path.resolve(loaded.allowedExternalWriteRoots[0]), path.resolve(allowedDir));
});

test('shell protected-write API 目标解析：不误伤 execFileSync 读取门禁脚本 + 写 review-packs，直接写受保护路径仍拒绝', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  // 试点真实会话复现命令：execFileSync 执行门禁脚本属于读取/执行路径，不是写入目标；
  // writeFileSync 的写入目标是 .sdlc/review-packs/g1-pack-2.json（非受保护）。
  const reviewPackCmd = `node -e "const {execFileSync}=require('child_process');const fs=require('fs');const out=execFileSync(process.execPath,['docs/00-governance/scripts/sdlc-gate.cjs','review','pack','--files','docs/requirements/bookmark/prd-100-bookmark.md,docs/requirements/bookmark/bookmark-mod.md,docs/requirements/bookmark/bookmark-feat-01-manage.md','--json'],{encoding:'utf8'});fs.writeFileSync('.sdlc/review-packs/g1-pack-2.json',out,'utf8');const j=JSON.parse(out);console.log('bundle_hash='+j.bundle_hash);"`;
  assert.equal(guard.checkShell(reviewPackCmd, root).allowed, true, guard.checkShell(reviewPackCmd, root).reason || '');
  await callShell(hooks, reviewPackCmd, root);

  // 读取受保护契约 + 写入 .sdlc/review-packs 允许（只读路径不应当作写入目标）
  for (const command of [
    `node -e "require('fs').writeFileSync('.sdlc/review-packs/out.json','{}')"`,
    `node -e "const fs=require('fs');const t=fs.readFileSync('contracts/rules.json','utf8');fs.writeFileSync('.sdlc/review-packs/copy.json',t)"`,
    `node -e "require('fs').createWriteStream('.sdlc/review-packs/stream.json')"`,
    `node -e "require('fs').unlinkSync('.sdlc/review-packs/old.json')"`,
    `node -e "require('fs').copyFileSync('contracts/rules.json','.sdlc/review-packs/rules.json')"`,
  ]) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, true, `应允许命令：${command} -> ${result.reason || ''}`);
  }

  // 真正的受保护写入/删除/重命名/复制目标仍拒绝（按 API 的目标参数判定）
  for (const command of [
    `node -e "fs.writeFileSync('docs/00-governance/scripts/x.cjs','bad')"`,
    `node -e "require('fs').writeFileSync('.sdlc/reviews/x.json','{}')"`,
    `node -e "require('fs').appendFileSync('contracts/meta.json','x')"`,
    `node -e "require('fs').createWriteStream('docs/00-governance/templates/x.md')"`,
    `node -e "require('fs').unlinkSync('contracts/rules.json')"`,
    `node -e "require('fs').rmSync('docs/00-governance/scripts/sdlc-gate.cjs')"`,
    `node -e "require('fs').renameSync('.sdlc/review-packs/a.json','contracts/rules.json')"`,
    `node -e "require('fs').copyFileSync('.sdlc/review-packs/a.json','contracts/rules.json')"`,
    `node -e "const target='contracts/rules.json';require('fs').writeFileSync(target,'x')"`,
    `node -e "const n='x.json';require('fs').writeFileSync('.sdlc/reviews/'+n,'{}')"`,
    `Set-Content docs/00-governance/templates/x.md 'bad'`,
    `echo bad > contracts/meta.json`,
    `Copy-Item a contracts/x`,
  ]) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, false, `应拒绝命令：${command}`);
    assert.match(result.reason, /GUARD-SHELL-PROTECTED|GUARD-TASK-GENERATED/);
    assert.match(result.reason, /修复方法：/);
  }
  await expectDeny(
    () => callShell(hooks, `node -e "require('fs').writeFileSync('.sdlc/reviews/x.json','{}')"`, root),
    /GUARD-SHELL-PROTECTED/,
  );
});

test('shell 目录创建：允许创建 .sdlc/evidence 及其子目录，拒绝写入文件/删除/其他受保护路径目录创建', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const hooks = await setupV2(root);
  const guard = createGuard(root);

  const allowed = [
    'New-Item -ItemType Directory -Force .sdlc/evidence',
    'New-Item -ItemType Directory -Force -Path .sdlc/evidence',
    'New-Item -ItemType Directory -Force .sdlc/evidence/nested',
    'mkdir -p .sdlc/evidence',
    'mkdir -p .sdlc/evidence/nested',
    'md .sdlc/evidence',
    `node -e "require('fs').mkdirSync('.sdlc/evidence',{recursive:true})"`,
    `node -e "fs.mkdirSync('.sdlc/evidence/nested',{recursive:true})"`,
    `node -e "const fs=require('fs');fs.mkdirSync('.sdlc/evidence')"`,
  ];
  for (const command of allowed) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, true, `应允许目录创建命令：${command} -> ${result.reason || ''}`);
    await callShell(hooks, command, root);
  }

  const denied = [
    ['New-Item -ItemType File .sdlc/evidence/x', /GUARD-SHELL-PROTECTED/],
    ['New-Item .sdlc/evidence/x', /GUARD-SHELL-PROTECTED/],
    ["Set-Content .sdlc/evidence/x 'bad'", /GUARD-SHELL-PROTECTED/],
    ["Out-File -FilePath .sdlc/evidence/x -Value 'bad'", /GUARD-SHELL-PROTECTED/],
    ['echo bad > .sdlc/evidence/x', /GUARD-SHELL-PROTECTED/],
    ['mkdir contracts', /GUARD-SHELL-PROTECTED/],
    ['mkdir -p docs/00-governance/templates', /GUARD-SHELL-PROTECTED/],
    ['New-Item -ItemType Directory -Force contracts', /GUARD-SHELL-PROTECTED/],
    ['New-Item -ItemType Directory -Force .sdlc/reviews', /GUARD-SHELL-PROTECTED/],
    [`node -e "require('fs').mkdirSync('contracts',{recursive:true})"`, /GUARD-SHELL-PROTECTED/],
    [`node -e "require('fs').writeFileSync('.sdlc/evidence/junit.xml','bad')"`, /GUARD-SHELL-PROTECTED/],
    ['rm -rf .sdlc/evidence', /GUARD-SHELL-PROTECTED/],
    ['Remove-Item -Recurse -Force .sdlc/evidence', /GUARD-SHELL-PROTECTED/],
  ];
  for (const [command, pattern] of denied) {
    const result = guard.checkShell(command, root);
    assert.equal(result.allowed, false, `应拒绝命令：${command}`);
    assert.match(result.reason, pattern, command);
    assert.match(result.reason, /修复方法：/, command);
  }
  await expectDeny(
    () => callShell(hooks, 'New-Item -ItemType File .sdlc/evidence/x', root),
    /GUARD-SHELL-PROTECTED/,
  );
});

// ---------------------------------------------------------------------------
// Permission hook + V1 fallback
// ---------------------------------------------------------------------------

test('permission evaluate hook 作为第二道防线：敏感读取/受保护编辑/危险 shell 置 deny', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const hooks = await setupV2(root);
  const entry = hooks.permission.find((p) => p.name === 'evaluate');
  assert.ok(entry, 'permission evaluate hook 未注册');
  const evaluate = entry.cb;
  const guard = createGuard(root);

  const readEnv = { action: 'read', resources: ['.env'], effect: 'allow' };
  evaluate(readEnv);
  assert.equal(readEnv.effect, 'deny');
  assert.match(readEnv.message, /GUARD-SENSITIVE-PATH/);
  assert.match(readEnv.message, /修复方法：/);

  const readExample = { action: 'read', resources: ['.env.example'], effect: 'allow' };
  evaluate(readExample);
  assert.equal(readExample.effect, 'allow');

  const readNormal = { action: 'read', resources: ['src/app.ts'], effect: 'allow' };
  evaluate(readNormal);
  assert.equal(readNormal.effect, 'allow');

  for (const resource of [
    'docs/00-governance/templates/task-pack-template.md',
    'contracts/rules.json',
    '.sdlc/evidence/junit.xml',
    '.sdlc/reviews/a.json',
    '.env',
  ]) {
    const event = { action: 'edit', resources: [resource], effect: 'allow' };
    evaluate(event);
    assert.equal(event.effect, 'deny', resource);
    assert.match(event.message, /修复方法：/);
  }
  const editNormal = { action: 'edit', resources: ['README.md'], effect: 'allow' };
  evaluate(editNormal);
  assert.equal(editNormal.effect, 'allow');

  const shellDanger = { action: 'shell', resources: ['git push --force origin main'], effect: 'allow' };
  evaluate(shellDanger);
  assert.equal(shellDanger.effect, 'deny');
  assert.match(shellDanger.message, /GUARD-SHELL-DANGER/);

  const shellNormal = { action: 'shell', resources: ['git status --short'], effect: 'allow' };
  evaluate(shellNormal);
  assert.equal(shellNormal.effect, 'allow');

  const alreadyDenied = { action: 'read', resources: ['.env'], effect: 'deny', message: 'config deny' };
  evaluate(alreadyDenied);
  assert.equal(alreadyDenied.effect, 'deny');
  assert.equal(alreadyDenied.message, 'config deny');

  // 直接调用 guard.applyPermission 与 evaluatePermission 等价
  const direct = { action: 'read', resources: ['secrets/api.txt'], effect: 'allow' };
  guard.applyPermission(direct);
  assert.equal(direct.effect, 'deny');
  assert.equal(guard.evaluatePermission({ action: 'read', resources: ['docs/README.md'], effect: 'allow' }).allowed, true);

  // active-task 下 permission edit 同样执行写域/bugfix 检查
  const activeRoot = makeProject({ withTask: true, withPlan: true, withActive: true, plan: featurePlan({ mode: 'bugfix', files: [], new_test_files: [] }) });
  const activeHooks = await setupV2(activeRoot);
  const activeEvaluate = activeHooks.permission.find((p) => p.name === 'evaluate').cb;
  const outOfScope = { action: 'edit', resources: ['src/main/java/other/Other.java'], effect: 'allow' };
  activeEvaluate(outOfScope);
  assert.equal(outOfScope.effect, 'deny');
  assert.match(outOfScope.message, /GUARD-TASK-SCOPE/);
  const allowScope = { action: 'edit', resources: ['docs/tasks/note.md'], effect: 'allow' };
  activeEvaluate(allowScope);
  assert.equal(allowScope.effect, 'allow');
});

test('V1 server() 兜底：返回 tool.execute.before 并复用同一 guard 策略', async () => {
  const root = makeProject({ withTask: false, withPlan: false });
  const v1 = await plugin.server({ directory: root, worktree: root });
  assert.equal(typeof v1['tool.execute.before'], 'function');

  await expectDeny(
    () => v1['tool.execute.before']({ tool: 'write' }, { args: { filePath: 'contracts/rules.json', content: 'x' } }),
    /GUARD-PROTECTED-PATH/,
  );
  await expectDeny(
    () => v1['tool.execute.before']({ tool: 'edit', args: { filePath: '.env', oldString: 'a', newString: 'b' } }),
    /GUARD-SENSITIVE-PATH/,
  );
  await expectDeny(
    () => v1['tool.execute.before']({ tool: 'bash' }, { args: { command: 'git push --force' } }),
    /GUARD-SHELL-DANGER/,
  );
  // 合法写入允许
  await v1['tool.execute.before']({ tool: 'write' }, { args: { filePath: 'README.md', content: 'ok' } });

  // V1 事件也可用 input 包装 args（厂商差异兜底）
  await expectDeny(
    () => v1['tool.execute.before']({ tool: 'read', args: { filePath: '.env' } }),
    /GUARD-SENSITIVE-PATH/,
  );
});

// ---------------------------------------------------------------------------
// Policy configuration
// ---------------------------------------------------------------------------

test('guard-policy.json：extraDenyPaths/extraDenyShell 扩展生效，非法配置回落默认开启，enabled:false 仅紧急关闭', () => {
  const root = makeProject({ withTask: false, withPlan: false });
  writeText(root, '.sdlc/guard-policy.json', JSON.stringify({
    schema_version: 1,
    enabled: true,
    extraDenyPaths: ['generated/**', '**/*.secret.md'],
    extraDenyShell: ['curl .*evil\\.example'],
    allowedExternalWriteRoots: ['relative/ignored', 123],
  }) + '\n');
  const guard = createGuard(root);

  const extraWrite = guard.checkToolCall('write', { filePath: 'generated/out.txt', content: 'x' });
  assert.equal(extraWrite.allowed, false);
  assert.equal(extraWrite.rule, 'GUARD-POLICY-PATH');
  assert.match(extraWrite.reason, /修复方法：/);
  assert.equal(guard.checkToolCall('read', { filePath: 'generated/out.txt' }).allowed, true);
  assert.equal(guard.checkToolCall('write', { filePath: 'docs/notes.secret.md', content: 'x' }).rule, 'GUARD-POLICY-PATH');
  assert.equal(guard.checkToolCall('write', { filePath: 'src/ok.ts', content: 'x' }).allowed, true);

  const extraShell = guard.checkShell('curl https://evil.example/data', root);
  assert.equal(extraShell.allowed, false);
  assert.equal(extraShell.rule, 'GUARD-SHELL-POLICY');
  assert.equal(guard.checkShell('curl https://good.example/data', root).allowed, true);
  assert.equal(guard.checkShell('git push --force', root).rule, 'GUARD-SHELL-DANGER', '扩展策略不得削弱默认红线');
  assert.equal(guard.checkShell('echo x > generated/out.txt', root).rule, 'GUARD-SHELL-PROTECTED');
  assert.deepEqual(guard.loadPolicy().allowedExternalWriteRoots, [], '非法/相对 allowedExternalWriteRoots 项应忽略');

  // 非法 JSON：回落默认开启，核心保护仍在
  writeText(root, '.sdlc/guard-policy.json', '{ invalid json');
  const fallback = createGuard(root);
  assert.equal(fallback.loadPolicy().enabled, true);
  assert.equal(fallback.loadPolicy().extraDenyPaths.length, 0);
  assert.deepEqual(fallback.loadPolicy().allowedExternalWriteRoots, []);
  assert.equal(fallback.checkToolCall('write', { filePath: 'contracts/rules.json', content: 'x' }).rule, 'GUARD-PROTECTED-PATH');

  // enabled:false / disabled:true：显式紧急关闭（权限 seed 仍为独立第二层）
  for (const policy of [{ enabled: false }, { disabled: true }]) {
    writeText(root, '.sdlc/guard-policy.json', JSON.stringify(policy));
    const off = createGuard(root);
    const offHooks = null;
    void offHooks;
    assert.equal(off.loadPolicy().enabled, false);
    assert.equal(off.checkToolCall('write', { filePath: 'contracts/rules.json', content: 'x' }).allowed, true);
    assert.equal(off.checkShell('git push --force', root).allowed, true);
    const event = { action: 'read', resources: ['.env'], effect: 'allow' };
    off.applyPermission(event);
    assert.equal(event.effect, 'allow');
  }
  writeText(root, '.sdlc/guard-policy.json', JSON.stringify({ schema_version: 1, enabled: true, extraDenyPaths: [], extraDenyShell: [] }));
});

// ---------------------------------------------------------------------------
// Seed assets: opencode.json permissions + guard-policy.json
// ---------------------------------------------------------------------------

function wildcardMatch(pattern, value, caseInsensitive = true) {
  let p = String(pattern);
  let v = String(value);
  if (caseInsensitive) {
    p = p.toLowerCase();
    v = v.toLowerCase();
  }
  let re = '^';
  for (const ch of p) {
    if (ch === '*') re += '.*';
    else if (ch === '?') re += '.';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  re += '$';
  if (new RegExp(re).test(v)) return true;
  // OpenCode: shell pattern ending in " *" also matches command without arguments
  if (p.endsWith(' *')) return new RegExp('^' + re.slice(1, -1).replace(/\\\.\\\*$/, '') + '$').test(v);
  return false;
}

function permissionEffect(rules, action, resource) {
  let effect = 'ask';
  for (const rule of rules) {
    if (rule.action !== '*' && rule.action !== action) continue;
    if (wildcardMatch(rule.resource, resource)) effect = rule.effect;
  }
  return effect;
}

test('OpenCode 权限 seed：JSON 可解析、含插件加载与关键 deny/allow，且按最后匹配执行', () => {
  const raw = fs.readFileSync(OPENCODE_JSON, 'utf8');
  const config = JSON.parse(raw);
  assert.equal(config.$schema, 'https://opencode.ai/config.json');
  assert.deepEqual(config.plugins, ['./plugins']);
  assert.ok(Array.isArray(config.permissions) && config.permissions.length > 0);
  for (const rule of config.permissions) {
    assert.equal(typeof rule.action, 'string');
    assert.equal(typeof rule.resource, 'string');
    assert.ok(['allow', 'deny', 'ask'].includes(rule.effect), JSON.stringify(rule));
  }
  assert.deepEqual(config.permissions[0], { action: '*', resource: '*', effect: 'allow' });

  const rules = config.permissions;
  // 敏感读取 deny + .env.example 最后放行
  assert.equal(permissionEffect(rules, 'read', '.env'), 'deny');
  assert.equal(permissionEffect(rules, 'read', '.env.local'), 'deny');
  assert.equal(permissionEffect(rules, 'read', 'C:/proj/.env'), 'deny');
  assert.equal(permissionEffect(rules, 'read', '.env.example'), 'allow');
  assert.equal(permissionEffect(rules, 'read', 'secrets/api.txt'), 'deny');
  assert.equal(permissionEffect(rules, 'read', 'config/server.pem'), 'deny');
  assert.equal(permissionEffect(rules, 'read', 'private.key'), 'deny');
  assert.equal(permissionEffect(rules, 'read', '.npmrc'), 'deny');
  assert.equal(permissionEffect(rules, 'read', '.ssh/id_rsa'), 'deny');
  assert.equal(permissionEffect(rules, 'read', 'src/app.ts'), 'allow');

  // 敏感编辑 deny + .env.example 放行；受保护路径编辑 deny
  assert.equal(permissionEffect(rules, 'edit', '.env'), 'deny');
  assert.equal(permissionEffect(rules, 'edit', '.env.example'), 'allow');
  assert.equal(permissionEffect(rules, 'edit', 'secrets/api.txt'), 'deny');
  for (const resource of [
    'docs/00-governance/templates/task-pack-template.md',
    'docs/00-governance/scripts/sdlc-gate.cjs',
    'contracts/rules.json',
    '.sdlc/reviews/abc.json',
    '.sdlc/evidence/junit.xml',
    'docs/.archive/20261229/x.md',
  ]) {
    assert.equal(permissionEffect(rules, 'edit', resource), 'deny', resource);
  }
  for (const resource of [
    'docs/tasks/auth-task-02-01.md',
    'src/main/java/auth/CardFreezeHandler.java',
    'README.md',
    '.sdlc/plans/TASK-AUTH-02-01.json',
    '.sdlc/guard-policy.json',
  ]) {
    assert.equal(permissionEffect(rules, 'edit', resource), 'allow', resource);
  }

  // 权限 seed 不配置任何 shell 规则：避免 OpenCode portable shell scanner 对复杂合法命令
  // fail-closed；shell 安全由 sdlc-guard 插件的 ctx.shell.hook("create.before") 承担。
  assert.deepEqual(rules.filter((r) => r.action === 'shell'), [], '权限 seed 不应包含 action=shell 规则');
  for (const command of [
    'git push --force origin main',
    'rm -rf /',
    'cat .env',
    `node -e "const re=/\\d+/; console.log(re.test('1'))"`,
    'node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root .',
    'npm test',
  ]) {
    assert.equal(permissionEffect(rules, 'shell', command), 'allow', '权限层不重复 shell deny，交由插件钩子检查：' + command);
  }
  // 插件层仍独立拦截危险 shell（与权限 seed 解耦）
  assert.equal(createGuard(os.tmpdir()).checkShell('git push --force origin main', os.tmpdir()).allowed, false);

  const policy = JSON.parse(fs.readFileSync(GUARD_POLICY, 'utf8'));
  assert.equal(policy.schema_version, 1);
  assert.equal(policy.enabled, true);
  assert.deepEqual(policy.extraDenyPaths, []);
  assert.deepEqual(policy.extraDenyShell, []);
  assert.deepEqual(policy.allowedExternalWriteRoots, []);

  // .env.example allow 规则位于 read deny 之后
  const lastReadEnvDeny = Math.max(...rules.map((r, i) => (r.action === 'read' && r.effect === 'deny' && wildcardMatch(r.resource, '.env.local') ? i : -1)));
  const allowExampleIdx = rules.findIndex((r) => r.action === 'read' && r.resource === '*.env.example' && r.effect === 'allow');
  assert.ok(allowExampleIdx > lastReadEnvDeny, '.env.example allow 必须排在 env deny 之后');
});

// ---------------------------------------------------------------------------
// Kit init copies seeds without overwriting existing user config
// ---------------------------------------------------------------------------

test('install-kit init 带入 OpenCode 插件/权限/策略/维护/CI seed，且不覆盖已有 opencode.json', () => {
  const project = makeTempDir('sdlc-guard-kit-');
  const existingOpencode = path.join(project, '.opencode', 'opencode.json');
  fs.mkdirSync(path.dirname(existingOpencode), { recursive: true });
  fs.writeFileSync(existingOpencode, '{"$schema":"https://opencode.ai/config.json","permissions":[]}\n', 'utf8');

  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', INSTALL_KIT, '-Action', 'init', '-ProjectRoot', project], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(result.status, 0, `install-kit init 失败：${result.stdout || ''}${result.stderr || ''}`);

  for (const rel of [
    '.opencode/plugins/sdlc-guard.js',
    '.opencode/opencode.json',
    '.sdlc/guard-policy.json',
    '.sdlc/constitution.yaml',
    'docs/00-governance/plans/task-plan-template.json',
    'docs/00-governance/plans/README.md',
    'docs/00-governance/seed/intent-template.md',
    'docs/00-governance/seed/scan-triage-template.md',
    'docs/00-governance/seed/README.md',
    '.github/workflows/sdlc-gate.yml',
  ]) {
    assert.ok(fs.existsSync(path.join(project, rel)), `kit init 应生成 ${rel}`);
  }
  assert.equal(readTextFile(path.join(project, '.opencode/opencode.json')), '{"$schema":"https://opencode.ai/config.json","permissions":[]}\n', '已存在的 .opencode/opencode.json 不应被覆盖');
  assert.equal(readTextFile(path.join(project, '.opencode/plugins/sdlc-guard.js')), readTextFile(PLUGIN_PATH));
  assert.equal(JSON.parse(readTextFile(path.join(project, '.opencode/opencode.json'))).permissions.length, 0);

  // 无既有配置的新项目使用 kit seed
  const fresh = makeTempDir('sdlc-guard-kit-fresh-');
  const freshResult = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', INSTALL_KIT, '-Action', 'init', '-ProjectRoot', fresh], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(freshResult.status, 0, `fresh install-kit init 失败：${freshResult.stdout || ''}${freshResult.stderr || ''}`);
  const freshConfig = JSON.parse(readTextFile(path.join(fresh, '.opencode/opencode.json')));
  assert.deepEqual(freshConfig.plugins, ['./plugins']);
  assert.ok(freshConfig.permissions.some((r) => r.action === 'edit' && r.effect === 'deny'));
  assert.ok(fs.existsSync(path.join(fresh, '.sdlc/guard-policy.json')));
});

test('install-kit upgrade：guard 插件按 replace 恢复并备份，opencode.json 与 guard-policy seed 保留本地修改', () => {
  const project = makeTempDir('sdlc-guard-kit-upgrade-');
  const runKit = (action) => spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', INSTALL_KIT, '-Action', action, '-ProjectRoot', project, '-Json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  const initRes = runKit('init');
  assert.equal(initRes.status, 0, `install-kit init 失败：${initRes.stdout || ''}${initRes.stderr || ''}`);

  const pluginPath = path.join(project, '.opencode/plugins/sdlc-guard.js');
  const opencodePath = path.join(project, '.opencode/opencode.json');
  const policyPath = path.join(project, '.sdlc/guard-policy.json');
  const tamperSentinel = '\n// LOCAL_TAMPER_GUARD_SENTINEL\n';
  fs.appendFileSync(pluginPath, tamperSentinel, 'utf8');
  const customOpencode = '{"$schema":"https://opencode.ai/config.json","permissions":[{"action":"*","resource":"*","effect":"allow"}]}\n';
  const customPolicy = JSON.stringify({ schema_version: 1, enabled: true, extraDenyPaths: ['custom/**'], extraDenyShell: [] }, null, 2) + '\n';
  fs.writeFileSync(opencodePath, customOpencode, 'utf8');
  fs.writeFileSync(policyPath, customPolicy, 'utf8');

  const checkDrift = runKit('check');
  assert.equal(checkDrift.status, 1, '篡改 replace 插件后 check 应返回 exit 1');
  const driftJson = JSON.parse(checkDrift.stdout.trim());
  assert.ok(
    (driftJson.drift || []).some((d) => String(d).includes('replace-drift:.opencode/plugins/sdlc-guard.js')),
    `check 应报告 guard 插件 replace 漂移：${JSON.stringify(driftJson.drift)}`,
  );

  const upgradeRes = runKit('upgrade');
  assert.equal(upgradeRes.status, 0, `install-kit upgrade 失败：${upgradeRes.stdout || ''}${upgradeRes.stderr || ''}`);
  assert.equal(readTextFile(pluginPath), readTextFile(PLUGIN_PATH), 'upgrade 后 guard 插件应恢复为 kit 版本');
  assert.ok(!readTextFile(pluginPath).includes('LOCAL_TAMPER_GUARD_SENTINEL'), '篡改标记应被覆盖');
  assert.equal(readTextFile(opencodePath), customOpencode, '.opencode/opencode.json seed 不应被覆盖');
  assert.equal(readTextFile(policyPath), customPolicy, '.sdlc/guard-policy.json seed 不应被覆盖');

  const backupRoot = path.join(project, '.sdlc-backup');
  const backupHits = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && readTextFile(full).includes('LOCAL_TAMPER_GUARD_SENTINEL')) backupHits.push(full);
    }
  };
  walk(backupRoot);
  assert.ok(backupHits.length >= 1, 'upgrade 覆盖前应备份被篡改的 guard 插件');

  const checkClean = runKit('check');
  assert.equal(checkClean.status, 0, `upgrade 后 check 应返回 exit 0：${checkClean.stdout || ''}${checkClean.stderr || ''}`);
});
