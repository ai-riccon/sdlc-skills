import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { RepoContext } from './doc-model';

export interface BaselineChanges {
  available: boolean;
  baseRef?: string;
  baseCommit?: string;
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
    (ctx as any).__baselineChanges = result;
    return result;
  }
  const head = git(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (head.status !== 0 || !String(head.stdout || '').trim()) {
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
  }
  if (!baseCommit) {
    (ctx as any).__baselineChanges = result;
    return result;
  }
  const diff = git(repoRoot, ['diff', '--name-status', '-M', baseCommit]);
  if (diff.status !== 0) {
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
