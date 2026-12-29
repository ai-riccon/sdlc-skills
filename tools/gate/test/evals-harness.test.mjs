import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
const RUNNER = path.join(REPO_ROOT, 'evals', 'run-evals.mjs');

function runRunner(args, opts = {}) {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: opts.timeout || 60000,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

test('evals --list 列出语料任务与分类（JSON）', () => {
  const res = runRunner(['--list', '--json']);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const data = JSON.parse(res.stdout);
  assert.equal(data.schema_version, 'eval-corpus/v1');
  assert.ok(Array.isArray(data.tasks));
  assert.ok(data.total >= 8, `语料任务应至少 8 个，实际 ${data.total}`);
  assert.equal(data.tasks.length, data.total);
  const ids = data.tasks.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, '语料任务 id 不得重复');
  const categories = new Set(data.tasks.map((t) => t.category));
  for (const category of [
    'skill-routing', 'requirements-grilling', 'g3-task-slice', 'g5-implement-tdd',
    'change-request', 'review-critic', 'guard-plan', 'maintenance-eval',
  ]) {
    assert.ok(categories.has(category), `语料缺少类别 ${category}`);
  }

  const human = runRunner(['--list']);
  assert.equal(human.status, 0, human.stderr || human.stdout);
  for (const id of ids) assert.ok(human.stdout.includes(id), `--list 输出缺少 ${id}`);
});

test('evals 未知参数与非法阈值 exit 2，--help exit 0', () => {
  const unknown = runRunner(['--definitely-unknown']);
  assert.equal(unknown.status, 2, unknown.stdout + unknown.stderr);
  const badThreshold = runRunner(['--threshold', '1.2', '--agent-cmd', 'echo hi']);
  assert.equal(badThreshold.status, 2, badThreshold.stdout + badThreshold.stderr);
  const badTimeout = runRunner(['--timeout-ms', '0', '--agent-cmd', 'echo hi']);
  assert.equal(badTimeout.status, 2, badTimeout.stdout + badTimeout.stderr);
  const help = runRunner(['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--self-test/);
  assert.match(help.stdout, /--agent-cmd/);
  assert.match(help.stdout, /--threshold/);
});

test('evals --self-test 通过且不向仓库 evals 写入报告', () => {
  const evalsDir = path.join(REPO_ROOT, 'evals');
  const before = listFiles(evalsDir);
  const res = runRunner(['--self-test'], { timeout: 60000 });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /\[SELF-TEST PASS\]/);
  assert.doesNotMatch(res.stdout, /\[FAIL\]/);
  const after = listFiles(evalsDir);
  assert.deepEqual(after, before, 'self-test 不得在仓库 evals 目录写入或删除文件');
  for (const legacy of ['golden', 'reports', 'pilot-evidence']) {
    assert.ok(!fs.existsSync(path.join(evalsDir, legacy)), `不应创建旧路径 evals/${legacy}`);
  }
});
