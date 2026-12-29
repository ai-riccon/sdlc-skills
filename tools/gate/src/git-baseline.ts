import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { RepoContext } from './doc-model';

export interface BaselineChanges {
  available: boolean;
  baseRef?: string;
  baseCommit?: string;
  /** 基线引用不可解析、已退化为仅比对 HEAD（工作区未提交改动）时为 true */
  degraded?: boolean;
  /** 基线不可用或降级的原因（用于 notChecked/告警，禁止静默跳过） */
  reason?: string;
  modified: Set<string>;
  added: Set<string>;
  deleted: Set<string>;
  renamed: Array<{ from: string; to: string }>;
  /** 受管活动文档实际变化的路径集合（modified + added） */
  changed: Set<string>;
}

const EMPTY: BaselineChanges = {
  available: false,
  modified: new Set(),
  added: new Set(),
  deleted: new Set(),
  renamed: [],
  changed: new Set(),
};

function toPosix(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function git(repoRoot: string, args: string[], maxBuffer = 16 * 1024 * 1024) {
  return spawnSync('git', ['-c', 'core.quotepath=false', '-C', repoRoot, ...args], {
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer,
  });
}

function resolveBaseRef(repoRoot: string): string | null {
  const envRef = String(process.env.SDLC_BASE_REF || '').trim();
  if (envRef) {
    const r = git(repoRoot, ['rev-parse', '--verify', '--quiet', `${envRef}^{commit}`]);
    return r.status === 0 && String(r.stdout || '').trim() ? envRef : null;
  }
  for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
    const r = git(repoRoot, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    if (r.status === 0 && String(r.stdout || '').trim()) return ref;
  }
  return null;
}

export function getBaselineChanges(ctx: RepoContext): BaselineChanges {
  const cached = (ctx as any).__baselineChanges as BaselineChanges | undefined;
  if (cached) return cached;
  const result: BaselineChanges = {
    available: false,
    modified: new Set(),
    added: new Set(),
    deleted: new Set(),
    renamed: [],
    changed: new Set(),
  };
  const repoRoot = ctx.repoRoot;
  if (!fs.existsSync(path.join(repoRoot, '.git'))) {
    result.reason = '项目根目录不是 Git 仓库（缺少 .git）';
    (ctx as any).__baselineChanges = result;
    return result;
  }
  const head = git(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (head.status !== 0 || !String(head.stdout || '').trim()) {
    result.reason = '仓库尚无提交（HEAD 不可解析）';
    (ctx as any).__baselineChanges = result;
    return result;
  }
  const baseRef = resolveBaseRef(repoRoot) || undefined;
  let baseCommit: string | null = null;
  if (baseRef) {
    const mb = git(repoRoot, ['merge-base', baseRef, 'HEAD']);
    if (mb.status === 0 && String(mb.stdout || '').trim()) baseCommit = String(mb.stdout).trim();
  }
  if (!baseCommit) {
    const h = git(repoRoot, ['rev-parse', 'HEAD']);
    if (h.status === 0 && String(h.stdout || '').trim()) baseCommit = String(h.stdout).trim();
    if (baseCommit) {
      result.degraded = true;
      result.reason = baseRef
        ? `无法计算 ${baseRef} 与 HEAD 的 merge-base，已退化为仅比对 HEAD（工作区未提交改动）`
        : '未找到可用基线引用（origin/main、main、origin/master、master 均不可解析，且未设置 SDLC_BASE_REF），已退化为仅比对 HEAD（工作区未提交改动）';
    }
  }
  if (!baseCommit) {
    result.reason = '无法解析基线提交（git rev-parse HEAD 失败）';
    (ctx as any).__baselineChanges = result;
    return result;
  }
  const diff = git(repoRoot, ['diff', '--name-status', '-M', baseCommit]);
  if (diff.status !== 0) {
    result.available = false;
    result.degraded = false;
    result.reason = `git diff 执行失败（${String(diff.stderr || '').trim() || `status=${diff.status}`}）`;
    (ctx as any).__baselineChanges = result;
    return result;
  }
  result.available = true;
  result.baseRef = baseRef || 'HEAD';
  result.baseCommit = baseCommit;
  for (const rawLine of String(diff.stdout || '').split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const parts = line.split('\t');
    const status = parts[0] || '';
    const code = status[0] || '';
    if (code === 'M' && parts[1]) {
      const p = toPosix(parts[1]);
      result.modified.add(p);
      result.changed.add(p);
    } else if (code === 'A' && parts[1]) {
      const p = toPosix(parts[1]);
      result.added.add(p);
      result.changed.add(p);
    } else if (code === 'D' && parts[1]) {
      result.deleted.add(toPosix(parts[1]));
    } else if ((code === 'R' || code === 'C') && parts[1] && parts[2]) {
      const from = toPosix(parts[1]);
      const to = toPosix(parts[2]);
      if (code === 'R') {
        result.renamed.push({ from, to });
        result.deleted.add(from);
      }
      result.added.add(to);
      result.changed.add(to);
    }
  }
  (ctx as any).__baselineChanges = result;
  return result;
}

export function readBaselineFile(repoRoot: string, baseCommit: string, relPath: string): string | null {
  if (!baseCommit) return null;
  const r = git(repoRoot, ['show', `${baseCommit}:${toPosix(relPath)}`]);
  if (r.status !== 0) return null;
  return String(r.stdout || '');
}

export function isEmptyBaseline(changes: BaselineChanges): boolean {
  return !changes.available || changes.changed.size === 0 && changes.deleted.size === 0;
}

export interface BaselineNotice {
  notChecked: string[];
  baseline: Record<string, unknown>;
}

/**
 * 把基线可用性显式化：不可用/降级时必须输出 notChecked 说明与 baseline 快照，
 * 让 lint/trace/stage-check 与 report 都能观测到“BASELINE-IMMUTABLE 未执行或已降级”。
 */
export function describeBaseline(changes: BaselineChanges): BaselineNotice {
  const notChecked: string[] = [];
  if (!changes.available) {
    notChecked.push(`基线保护未执行：${changes.reason || '无法定位 Git 基线'}（BASELINE-IMMUTABLE / CR-IMPACT-SYNC 的已提交基线比对已跳过；请在 Git 仓库根运行，或设置环境变量 SDLC_BASE_REF 指向基线分支/提交）`);
  } else if (changes.degraded) {
    notChecked.push(`基线保护已降级：${changes.reason || '基线引用不可解析'}（BASELINE-IMMUTABLE 仅比对工作区未提交改动；建议设置 SDLC_BASE_REF=<基线分支> 以比对 merge-base）`);
  }
  return {
    notChecked,
    baseline: {
      available: changes.available,
      degraded: !!changes.degraded,
      baseRef: changes.baseRef || null,
      baseCommit: changes.baseCommit || null,
      reason: changes.reason || null,
    },
  };
}
