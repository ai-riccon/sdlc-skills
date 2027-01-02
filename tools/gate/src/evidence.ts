import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import type { Doc } from './doc-model';
import { extractIds } from './contracts';
import { finding } from './finding';
import type { Finding } from './types';
import { normalizeLfOnly, normalizeText, sha256Hex, stripHashPrefix } from './normalize';

export const TASK_PLAN_SCHEMA_VERSION = 'task-plan/v1';
export const DELIVERY_EVIDENCE_SCHEMA_VERSION = 'delivery-evidence/v1';
export const TASK_PLAN_DIR = '.sdlc/plans';
export const ALLOWED_SDLC_PREFIXES = ['.sdlc/evidence/', '.sdlc/plans/', '.sdlc/reviews/', '.sdlc/grilling/', '.sdlc/triage/'];
export const PROTECTED_KIT_PREFIXES = [
  'docs/00-governance/templates/',
  'docs/00-governance/scripts/',
  'contracts/',
  'docs/standards/',
  'docs/.archive/',
];

export interface EvidenceFileHash {
  path: string;
  sha256: string;
}

export interface DeliveryEvidence {
  schema_version: typeof DELIVERY_EVIDENCE_SCHEMA_VERSION;
  mode: 'git' | 'declared';
  task: string;
  base_commit: string | null;
  changed_files: string[];
  code_files: EvidenceFileHash[];
  junit_files: EvidenceFileHash[];
  plan_path: string;
  plan_hash: string | null;
  plan_files: string[];
  declared_scope?: string[];
}

export interface TaskPlanRisk {
  risk: string;
  mitigation: string;
  rollback: string;
}

export interface TaskPlanVerification {
  command: string;
  expected: string;
  evidence?: string;
}

export interface TaskPlan {
  schema_version: typeof TASK_PLAN_SCHEMA_VERSION;
  task: string;
  mode: 'feature' | 'bugfix';
  files: string[];
  steps: string[];
  risks: TaskPlanRisk[];
  verification: TaskPlanVerification[];
  new_test_files?: string[];
}

export interface TaskPlanLoad {
  task: string;
  planRel: string;
  absPath: string;
  exists: boolean;
  raw: string | null;
  plan_hash: string | null;
  plan: any | null;
  parseError: string | null;
}

export interface DeliveryEvidenceResult {
  evidence: DeliveryEvidence;
  evidence_hash: string;
  task: string;
  plan: TaskPlanLoad;
}

export interface G5ValidationOptions {
  repoRoot: string;
  taskCode: string;
  taskDoc?: Doc | null;
  deliveryDoc?: Doc | null;
  storedReview?: any | null;
}

export interface G5ValidationResult {
  findings: Finding[];
  evidence?: DeliveryEvidence;
  evidence_hash?: string;
  plan: TaskPlanLoad;
  checked: string[];
}

function isPlainObj(v: any): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function toPosix(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

function normalizeRel(p: string): string {
  return toPosix(p).replace(/^\/+/, '');
}

function isSafeRelPath(p: string): boolean {
  const s = String(p || '').trim();
  if (!s) return false;
  const posix = toPosix(s);
  if (!posix || posix.startsWith('/') || /^[A-Za-z]:/.test(posix)) return false;
  if (posix.split('/').some((seg) => seg === '..')) return false;
  return true;
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.filter((x) => typeof x === 'string' && x.trim() !== ''))).sort();
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const s = JSON.stringify(value);
    return s === undefined ? 'null' : s;
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v === undefined ? null : v)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

export function hashCanonicalJson(value: unknown): string {
  return 'sha256:' + sha256Hex(canonicalJson(value));
}

export function sha256Prefixed(content: string | Buffer): string {
  return 'sha256:' + crypto.createHash('sha256').update(content).digest('hex');
}

function globToRegExp(glob: string): RegExp {
  const g = toPosix(glob).toLowerCase();
  let out = '^';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*') {
      if (g[i + 1] === '*') {
        let j = i;
        while (j < g.length && g[j] === '*') j++;
        if (g[j] === '/') {
          out += '(?:.*/)?';
          i = j;
        } else {
          out += '.*';
          i = j - 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$+.()|{}[]'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out);
}

export function normalizeGlobList(raw: unknown): string[] {
  const items: string[] = [];
  if (Array.isArray(raw)) {
    for (const v of raw) items.push(String(v ?? '').trim());
  } else if (typeof raw === 'string') {
    for (const part of raw.split(/[,\n，;；]+/)) items.push(part.trim());
  }
  const out: string[] = [];
  for (const item of items) {
    const g = toPosix(item.replace(/`/g, ''));
    if (!g || g === '—' || g === '-' || g === '无') continue;
    if (!out.includes(g)) out.push(g);
  }
  return out;
}

export function matchesAnyGlob(relPath: string, globs: string[]): boolean {
  const rel = normalizeRel(relPath).toLowerCase();
  if (!rel) return false;
  return globs.some((g) => {
    const norm = toPosix(g).toLowerCase();
    if (!norm) return false;
    try {
      return globToRegExp(norm).test(rel);
    } catch {
      return false;
    }
  });
}

export function isAllowedSdlcPath(relPath: string): boolean {
  const rel = normalizeRel(relPath).toLowerCase();
  return ALLOWED_SDLC_PREFIXES.some((p) => rel.startsWith(p));
}

export function isProtectedKitPath(relPath: string): boolean {
  const rel = normalizeRel(relPath).toLowerCase();
  return PROTECTED_KIT_PREFIXES.some((p) => rel.startsWith(p.toLowerCase()));
}

function isDocLikePath(relPath: string): boolean {
  const rel = normalizeRel(relPath).toLowerCase();
  return rel.startsWith('docs/') || /\.(md|markdown)$/i.test(rel);
}

function isCodeChangedPath(relPath: string): boolean {
  const rel = normalizeRel(relPath).toLowerCase();
  if (!rel) return false;
  if (rel.startsWith('docs/') || rel.startsWith('.sdlc/')) return false;
  if (/\.(md|markdown)$/i.test(rel)) return false;
  return true;
}

export function deliveryTaskCode(deliveryDoc: Doc): string {
  const raw = deliveryDoc.frontmatter?.['任务包'] ?? deliveryDoc.fields?.['任务包'] ?? '';
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const ids = extractIds(text, 'TASK');
  return ids[0] || text;
}

export function taskWriteScope(taskDoc: Doc | null | undefined): string[] {
  if (!taskDoc) return [];
  return normalizeGlobList(taskDoc.frontmatter?.write_scope ?? taskDoc.fields?.write_scope);
}

export function taskDocScope(taskDoc: Doc | null | undefined): string[] {
  if (!taskDoc) return [];
  return normalizeGlobList(taskDoc.frontmatter?.doc_scope ?? taskDoc.fields?.doc_scope);
}

export function parseDeclaredScope(deliveryDoc: Doc): string[] {
  const raw = deliveryDoc.frontmatter?.['提交范围'] ?? deliveryDoc.fields?.['提交范围'];
  const out: string[] = [];
  if (Array.isArray(raw)) {
    for (const v of raw) out.push(normalizeRel(String(v ?? '')));
  } else if (typeof raw === 'string') {
    for (const part of raw.split(/[,\n，;；]+/)) out.push(normalizeRel(part));
  }
  return uniqueSorted(out.map((x) => x.replace(/^`+|`+$/g, '').trim()).filter((x) => x && x !== '—' && x !== '-' && x !== '无'));
}

export function readTaskPlan(repoRootInput: string, taskCode: string): TaskPlanLoad {
  const repoRoot = path.resolve(repoRootInput);
  const task = String(taskCode || '').trim();
  const planRel = `${TASK_PLAN_DIR}/${task}.json`;
  const absPath = path.join(repoRoot, '.sdlc', 'plans', `${task}.json`);
  const safeTask = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(task);
  if (!safeTask || !fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
    return { task, planRel, absPath, exists: false, raw: null, plan_hash: null, plan: null, parseError: null };
  }
  let raw = '';
  try {
    raw = fs.readFileSync(absPath, 'utf8');
  } catch (e: any) {
    return { task, planRel, absPath, exists: false, raw: null, plan_hash: null, plan: null, parseError: String(e && e.message ? e.message : e) };
  }
  const plan_hash = sha256Prefixed(normalizeText(raw));
  try {
    const parsed = JSON.parse(normalizeLfOnly(raw));
    return { task, planRel, absPath, exists: true, raw, plan_hash, plan: parsed, parseError: null };
  } catch (e: any) {
    return { task, planRel, absPath, exists: true, raw, plan_hash, plan: null, parseError: String(e && e.message ? e.message : e) };
  }
}

function normalizeRelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => normalizeRel(String(x ?? '').trim())).filter(Boolean);
}

function planPathAllowed(rel: string, writeScope: string[]): boolean {
  const norm = normalizeRel(rel);
  if (!isSafeRelPath(norm)) return false;
  if (isAllowedSdlcPath(norm)) return true;
  if (isDocLikePath(norm)) return true;
  return matchesAnyGlob(norm, writeScope);
}

export function validateTaskPlanObject(plan: any, taskCode: string, taskDoc?: Doc | null): string[] {
  const errors: string[] = [];
  if (!isPlainObj(plan)) {
    errors.push('task-plan 顶层必须为 JSON 对象');
    return errors;
  }
  if (plan.schema_version !== TASK_PLAN_SCHEMA_VERSION) {
    errors.push(`schema_version 必须为 ${TASK_PLAN_SCHEMA_VERSION}，实际=${String(plan.schema_version)}`);
  }
  if (String(plan.task || '').trim() !== taskCode) {
    errors.push(`task 必须为 ${taskCode}，实际=${String(plan.task)}`);
  }
  if (plan.mode !== 'feature' && plan.mode !== 'bugfix') {
    errors.push(`mode 必须为 feature 或 bugfix，实际=${String(plan.mode)}`);
  }
  const writeScope = taskDoc ? taskWriteScope(taskDoc) : [];
  if (!Array.isArray(plan.files) || plan.files.length === 0) {
    errors.push('files 必须为非空路径数组');
  } else {
    plan.files.forEach((f: any, idx: number) => {
      if (typeof f !== 'string' || !f.trim()) {
        errors.push(`files[${idx}] 必须为非空字符串`);
        return;
      }
      const rel = normalizeRel(f);
      if (!isSafeRelPath(rel)) {
        errors.push(`files[${idx}] 路径非法：${f}`);
        return;
      }
      if (taskDoc && !planPathAllowed(rel, writeScope)) {
        errors.push(`files 路径 ${rel} 不在 TASK ${taskCode} 的 write_scope 内（文档/证据/任务清单除外）`);
      }
    });
  }
  if (!Array.isArray(plan.steps) || plan.steps.length === 0) {
    errors.push('steps 必须为非空字符串数组');
  } else {
    plan.steps.forEach((s: any, idx: number) => {
      if (typeof s !== 'string' || !s.trim()) errors.push(`steps[${idx}] 必须为非空字符串`);
    });
  }
  if (!Array.isArray(plan.risks)) {
    errors.push('risks 必须为数组');
  } else {
    plan.risks.forEach((r: any, idx: number) => {
      if (!isPlainObj(r)
        || typeof r.risk !== 'string' || !r.risk.trim()
        || typeof r.mitigation !== 'string' || !r.mitigation.trim()
        || typeof r.rollback !== 'string' || !r.rollback.trim()) {
        errors.push(`risks[${idx}] 必须包含非空 risk/mitigation/rollback`);
      }
    });
  }
  if (!Array.isArray(plan.verification)) {
    errors.push('verification 必须为数组');
  } else {
    plan.verification.forEach((v: any, idx: number) => {
      if (!isPlainObj(v)
        || typeof v.command !== 'string' || !v.command.trim()
        || typeof v.expected !== 'string' || !v.expected.trim()) {
        errors.push(`verification[${idx}] 必须包含非空 command/expected`);
        return;
      }
      if (v.evidence !== undefined && (typeof v.evidence !== 'string' || !v.evidence.trim())) {
        errors.push(`verification[${idx}].evidence 若存在必须为非空字符串`);
      }
    });
  }
  if (plan.new_test_files !== undefined) {
    if (!Array.isArray(plan.new_test_files)) {
      errors.push('new_test_files 若存在必须为路径数组');
    } else {
      plan.new_test_files.forEach((f: any, idx: number) => {
        if (typeof f !== 'string' || !f.trim()) {
          errors.push(`new_test_files[${idx}] 必须为非空字符串`);
          return;
        }
        const rel = normalizeRel(f);
        if (!isSafeRelPath(rel)) {
          errors.push(`new_test_files[${idx}] 路径非法：${f}`);
          return;
        }
        if (taskDoc && !planPathAllowed(rel, writeScope)) {
          errors.push(`new_test_files 路径 ${rel} 不在 TASK ${taskCode} 的 write_scope 内`);
        }
      });
    }
  }
  return errors;
}

function git(repoRoot: string, args: string[]) {
  return spawnSync('git', ['-c', 'core.quotepath=false', '-C', repoRoot, ...args], {
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 32 * 1024 * 1024,
  });
}

function resolveGitBase(repoRoot: string): { available: boolean; baseCommit?: string } {
  if (!fs.existsSync(path.join(repoRoot, '.git'))) return { available: false };
  const head = git(repoRoot, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (head.status !== 0 || !String(head.stdout || '').trim()) return { available: false };
  const envRef = String(process.env.SDLC_BASE_REF || '').trim();
  let baseRef: string | null = null;
  if (envRef) {
    const r = git(repoRoot, ['rev-parse', '--verify', '--quiet', `${envRef}^{commit}`]);
    if (r.status === 0 && String(r.stdout || '').trim()) baseRef = envRef;
  } else {
    for (const ref of ['origin/main', 'main', 'origin/master', 'master']) {
      const r = git(repoRoot, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
      if (r.status === 0 && String(r.stdout || '').trim()) {
        baseRef = ref;
        break;
      }
    }
  }
  let baseCommit: string | null = null;
  if (baseRef) {
    const mb = git(repoRoot, ['merge-base', baseRef, 'HEAD']);
    if (mb.status === 0 && String(mb.stdout || '').trim()) baseCommit = String(mb.stdout).trim();
  }
  if (!baseCommit) {
    const h = git(repoRoot, ['rev-parse', 'HEAD']);
    if (h.status === 0 && String(h.stdout || '').trim()) baseCommit = String(h.stdout).trim();
  }
  if (!baseCommit) return { available: false };
  return { available: true, baseCommit };
}

function gitChangedFiles(repoRoot: string, baseCommit: string): string[] {
  const set = new Set<string>();
  const diff = git(repoRoot, ['diff', '--name-status', '-M', baseCommit]);
  if (diff.status === 0) {
    for (const rawLine of String(diff.stdout || '').split(/\r?\n/)) {
      const line = rawLine.trimEnd();
      if (!line) continue;
      const parts = line.split('\t');
      const code = (parts[0] || '')[0] || '';
      if ((code === 'R' || code === 'C') && parts[1] && parts[2]) {
        set.add(normalizeRel(parts[1]));
        set.add(normalizeRel(parts[2]));
      } else if (parts[1]) {
        set.add(normalizeRel(parts[1]));
      }
    }
  }
  const untracked = git(repoRoot, ['ls-files', '--others', '--exclude-standard']);
  if (untracked.status === 0) {
    for (const line of String(untracked.stdout || '').split(/\r?\n/)) {
      const rel = normalizeRel(line.trim());
      if (rel) set.add(rel);
    }
  }
  return Array.from(set).filter((rel) => rel && !isAllowedSdlcPath(rel));
}

function hashFileEntries(repoRoot: string, rels: string[]): EvidenceFileHash[] {
  const out: EvidenceFileHash[] = [];
  for (const rel of uniqueSorted(rels)) {
    if (!isSafeRelPath(rel) || isAllowedSdlcPath(rel)) continue;
    const abs = path.join(repoRoot, rel);
    try {
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      out.push({ path: rel, sha256: sha256Prefixed(fs.readFileSync(abs)) });
    } catch {
      // unreadable file is omitted; the path still participates in changed_files
    }
  }
  return out;
}

function declaredJunitPaths(plan: any): string[] {
  const rels = new Set<string>();
  if (isPlainObj(plan) && Array.isArray(plan.verification)) {
    for (const v of plan.verification) {
      if (!isPlainObj(v) || typeof v.evidence !== 'string') continue;
      const rel = normalizeRel(v.evidence.replace(/^`+|`+$/g, '').trim());
      if (rel && isSafeRelPath(rel) && /\.xml$/i.test(rel)) rels.add(rel);
    }
  }
  return uniqueSorted(Array.from(rels));
}

function collectJunitFiles(repoRoot: string, plan: any): EvidenceFileHash[] {
  const declared = declaredJunitPaths(plan);
  let rels: string[];
  if (declared.length > 0) {
    // 计划声明了 XML 证据时仅绑定这些文件，避免并行/后续任务的其他 JUnit 使本任务证据失效
    rels = declared;
  } else {
    // 存量/旧计划兼容：无 XML 声明时回退扫描 .sdlc/evidence/*.xml
    const scanned: string[] = [];
    const dirAbs = path.join(repoRoot, '.sdlc', 'evidence');
    if (fs.existsSync(dirAbs) && fs.statSync(dirAbs).isDirectory()) {
      for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
        if (e.isFile() && /\.xml$/i.test(e.name)) scanned.push(`.sdlc/evidence/${e.name}`);
      }
    }
    rels = uniqueSorted(scanned);
  }
  const out: EvidenceFileHash[] = [];
  for (const rel of uniqueSorted(rels)) {
    const abs = path.join(repoRoot, rel);
    try {
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
      out.push({ path: rel, sha256: sha256Prefixed(fs.readFileSync(abs)) });
    } catch {
      // ignore unreadable evidence file
    }
  }
  return out;
}

export function collectDeliveryEvidence(
  repoRootInput: string,
  deliveryDoc: Doc,
  opts: {
    task?: string;
    /** G5 复核时按审查记录冻结的 git 变更文件集合重算，使证据哈希在验收提交后保持稳定 */
    changedFilesOverride?: { base_commit?: string | null; changed_files: string[] };
  } = {},
): DeliveryEvidenceResult {
  const repoRoot = path.resolve(repoRootInput);
  const task = String(opts.task || deliveryTaskCode(deliveryDoc) || '').trim();
  const planLoad = readTaskPlan(repoRoot, task);
  const planFiles = isPlainObj(planLoad.plan) ? uniqueSorted(normalizeRelList(planLoad.plan.files)) : [];
  const newTestFiles = isPlainObj(planLoad.plan) ? uniqueSorted(normalizeRelList(planLoad.plan.new_test_files)) : [];
  const junitFiles = collectJunitFiles(repoRoot, planLoad.plan);
  const gitBase = resolveGitBase(repoRoot);
  if (gitBase.available && gitBase.baseCommit) {
    const changed = opts.changedFilesOverride
      ? uniqueSorted(
          normalizeRelList(opts.changedFilesOverride.changed_files).filter(
            (rel) => rel && !isAllowedSdlcPath(rel),
          ),
        )
      : uniqueSorted(gitChangedFiles(repoRoot, gitBase.baseCommit));
    const baseCommit = opts.changedFilesOverride
      ? (opts.changedFilesOverride.base_commit ?? null)
      : gitBase.baseCommit;
    const evidence: DeliveryEvidence = {
      schema_version: DELIVERY_EVIDENCE_SCHEMA_VERSION,
      mode: 'git',
      task,
      base_commit: baseCommit,
      changed_files: changed,
      code_files: hashFileEntries(repoRoot, changed.filter((rel) => !isDocLikePath(rel))),
      junit_files: junitFiles,
      plan_path: planLoad.planRel,
      plan_hash: planLoad.plan_hash,
      plan_files: planFiles,
    };
    return { evidence, evidence_hash: hashCanonicalJson(evidence), task, plan: planLoad };
  }
  const declaredScope = parseDeclaredScope(deliveryDoc);
  const changed = uniqueSorted([...declaredScope, ...planFiles, ...newTestFiles]);
  const evidence: DeliveryEvidence = {
    schema_version: DELIVERY_EVIDENCE_SCHEMA_VERSION,
    mode: 'declared',
    task,
    base_commit: null,
    declared_scope: declaredScope,
    changed_files: changed,
    code_files: hashFileEntries(repoRoot, changed.filter((rel) => !isDocLikePath(rel))),
    junit_files: junitFiles,
    plan_path: planLoad.planRel,
    plan_hash: planLoad.plan_hash,
    plan_files: planFiles,
  };
  return { evidence, evidence_hash: hashCanonicalJson(evidence), task, plan: planLoad };
}

function extractDeviationSection(deliveryDoc: Doc): string {
  const section = deliveryDoc.parsed.h2.find((s) => /^\s*3\./.test(s.title) || s.title.includes('偏差与处理'));
  if (!section) return '';
  return String(section.inner || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\\/g, '/')
    .toLowerCase();
}

function deviationMentionsPath(deviationText: string, relPath: string): boolean {
  if (!deviationText) return false;
  const rel = normalizeRel(relPath).toLowerCase();
  if (!rel) return false;
  return deviationText.includes(rel);
}

const REVIEWS_DIR_REL = '.sdlc/reviews';

interface ReviewInheritanceSource {
  target: string;
  evidence: any;
  codeFiles: Map<string, string>;
  changedFiles: Set<string>;
}

interface InheritanceCheckResult {
  ok: boolean;
  inherited: string[];
  deleted: string[];
  unexplained: string[];
}

function normalizeHashHex(value: unknown): string {
  if (typeof value !== 'string') return '';
  const hex = stripHashPrefix(value).toLowerCase();
  return /^[0-9a-f]{64}$/.test(hex) ? hex : '';
}

function parseEvidenceFileHashMap(raw: unknown): Map<string, string> | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<string, string>();
  for (const item of raw) {
    if (!isPlainObj(item)) return null;
    if (typeof item.path !== 'string' || !item.path.trim()) return null;
    const rel = normalizeRel(item.path);
    if (!rel) return null;
    const hex = normalizeHashHex(item.sha256);
    if (!hex) return null;
    const prev = out.get(rel);
    if (prev !== undefined && prev !== hex) return null;
    out.set(rel, hex);
  }
  return out;
}

function evidenceHashMatches(evidence: any, hash: unknown): boolean {
  if (!isPlainObj(evidence)) return false;
  const expected = normalizeHashHex(hash);
  if (!expected) return false;
  return expected === normalizeHashHex(hashCanonicalJson(evidence));
}

function sameHashMap(a: Map<string, string>, b: Map<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (b.get(k) !== v) return false;
  }
  return true;
}

function evidenceWithoutCodeFiles(evidence: any): any {
  const out: Record<string, any> = {};
  for (const key of Object.keys(evidence)) {
    if (key !== 'code_files') out[key] = evidence[key];
  }
  return out;
}

function reviewRecordRelForTarget(relPath: string): string {
  const key = sha256Hex(toPosix(relPath)).slice(0, 16);
  return `${REVIEWS_DIR_REL}/${key}.json`;
}

/**
 * 仅收集“其他 DELIVERY 的有效 pass 审查记录”：schema/verdict/blocking 自洽、
 * evidence.mode=git 且包含 changed_files/code_files，并校验该记录自身
 * evidence_hash 等于其 evidence 快照的规范化哈希（避免伪造/损坏记录成为继承来源）。
 */
function loadInheritanceSources(repoRoot: string, currentTargetRel: string, currentRecordRel: string): ReviewInheritanceSource[] {
  const dir = path.join(repoRoot, '.sdlc', 'reviews');
  let entries: fs.Dirent[];
  try {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const currentTarget = toPosix(currentTargetRel);
  const currentRecord = toPosix(currentRecordRel).toLowerCase();
  const out: ReviewInheritanceSource[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !/\.json$/i.test(entry.name)) continue;
    const rel = `${REVIEWS_DIR_REL}/${entry.name}`;
    if (toPosix(rel).toLowerCase() === currentRecord) continue;
    let data: any;
    try {
      data = JSON.parse(fs.readFileSync(path.join(dir, entry.name), 'utf8'));
    } catch {
      continue;
    }
    if (!isPlainObj(data)) continue;
    if (data.schema_version !== 'critic-result/v1') continue;
    if (data.verdict !== 'pass') continue;
    if (typeof data.blocking_count !== 'number' || data.blocking_count !== 0) continue;
    if (typeof data.target !== 'string' || !data.target.trim()) continue;
    if (toPosix(data.target) === currentTarget) continue;
    if (!Array.isArray(data.evidence?.changed_files) || !data.evidence.changed_files.every((x: any) => typeof x === 'string')) continue;
    if (!evidenceHashMatches(data.evidence, data.evidence_hash)) continue;
    const ev = data.evidence;
    if (ev.mode !== 'git') continue;
    const codeFiles = parseEvidenceFileHashMap(ev.code_files);
    if (!codeFiles) continue;
    const changedFiles = new Set<string>(normalizeRelList(ev.changed_files));
    out.push({ target: toPosix(data.target), evidence: ev, codeFiles, changedFiles });
  }
  return out;
}

function checkInheritedGitEvidence(
  repoRoot: string,
  currentTargetRel: string,
  storedEv: any,
  recomputedEv: DeliveryEvidence,
): InheritanceCheckResult {
  const fail = (unexplained: string[]): InheritanceCheckResult => ({ ok: false, inherited: [], deleted: [], unexplained });
  if (!isPlainObj(storedEv) || storedEv.mode !== 'git') return fail(['审查记录 evidence 不是 git 模式']);
  if (!Array.isArray(storedEv.changed_files) || !storedEv.changed_files.every((x: any) => typeof x === 'string')) {
    return fail(['审查记录缺少冻结 changed_files']);
  }
  if (!Array.isArray(storedEv.code_files)) return fail(['审查记录缺少 code_files 快照']);
  // 计划与 JUnit 不允许被继承：必须与当前计划/收集结果完全一致
  if (typeof storedEv.plan_path !== 'string' || storedEv.plan_path !== recomputedEv.plan_path) {
    return fail(['计划路径 plan_path 已变化']);
  }
  if (storedEv.plan_hash !== recomputedEv.plan_hash) {
    return fail(['计划哈希 plan_hash 已变化']);
  }
  const storedJunit = parseEvidenceFileHashMap(storedEv.junit_files);
  const currentJunit = parseEvidenceFileHashMap(recomputedEv.junit_files);
  if (!storedJunit || !currentJunit) return fail(['JUnit 证据快照格式非法']);
  if (!sameHashMap(storedJunit, currentJunit)) return fail(['JUnit 证据已变化']);
  if (canonicalJson(evidenceWithoutCodeFiles(storedEv)) !== canonicalJson(evidenceWithoutCodeFiles(recomputedEv))) {
    return fail(['证据元数据（changed_files/base_commit/task/plan_files 等）已变化']);
  }
  const storedCode = parseEvidenceFileHashMap(storedEv.code_files);
  const currentCode = parseEvidenceFileHashMap(recomputedEv.code_files);
  if (!storedCode || !currentCode) return fail(['code_files 证据快照格式非法']);

  const sources = loadInheritanceSources(
    repoRoot,
    currentTargetRel,
    reviewRecordRelForTarget(currentTargetRel),
  );
  const inherited: string[] = [];
  const deleted: string[] = [];
  const unexplained: string[] = [];

  for (const [rel, storedHex] of storedCode) {
    const safe = isSafeRelPath(rel);
    const abs = safe ? path.join(repoRoot, rel) : '';
    let exists = false;
    let isFile = false;
    let actualHex = '';
    if (safe) {
      try {
        exists = fs.existsSync(abs);
        if (exists) {
          isFile = fs.statSync(abs).isFile();
          if (isFile) actualHex = normalizeHashHex(sha256Prefixed(fs.readFileSync(abs)));
        }
      } catch {
        isFile = false;
      }
    }
    if (!exists) {
      // 当前文件已被删除：仅当另一条有效 pass 记录的 changed_files 明确包含该 path 且其快照已无该文件时，视为删除已被审查继承
      const covered = sources.some((s) => s.changedFiles.has(rel) && !s.codeFiles.has(rel));
      if (covered) deleted.push(rel);
      else unexplained.push(rel);
      continue;
    }
    if (!isFile || !actualHex) {
      unexplained.push(rel);
      continue;
    }
    if (actualHex === storedHex) continue;
    const covered = sources.some((s) => s.codeFiles.get(rel) === actualHex);
    if (covered) inherited.push(rel);
    else unexplained.push(rel);
  }
  // 冻结 changed_files 中原本无 code_files 快照（审查时缺失/不可读）而当前新增的代码文件
  for (const [rel, currentHex] of currentCode) {
    if (storedCode.has(rel)) continue;
    const covered = sources.some((s) => s.codeFiles.get(rel) === currentHex);
    if (covered) inherited.push(rel);
    else unexplained.push(rel);
  }
  if (unexplained.length > 0) return fail(unexplained);
  if (inherited.length === 0 && deleted.length === 0) return fail(['未发现可被后续已审查记录继承的差异']);
  return { ok: true, inherited: uniqueSorted(inherited), deleted: uniqueSorted(deleted), unexplained: [] };
}

export function validateG5Evidence(opts: G5ValidationOptions): G5ValidationResult {
  const repoRoot = path.resolve(opts.repoRoot);
  const taskCode = String(opts.taskCode || '').trim();
  const taskDoc = opts.taskDoc || null;
  const deliveryDoc = opts.deliveryDoc || null;
  const findings: Finding[] = [];
  const checked: string[] = [];
  const writeScope = taskWriteScope(taskDoc);
  const docScope = taskDocScope(taskDoc);

  const planInfo = readTaskPlan(repoRoot, taskCode);
  let planValid = false;
  if (!planInfo.exists) {
    findings.push(finding('TASK-PLAN-MISSING', planInfo.planRel || `${TASK_PLAN_DIR}/<task>.json`, 1,
      `G5 缺少实现计划文件 ${planInfo.planRel}（task-plan/v1，编码前创建并经人类确认）`));
  } else if (planInfo.parseError) {
    findings.push(finding('TASK-PLAN-MISSING', planInfo.planRel, 1,
      `G5 实现计划 JSON 解析失败：${planInfo.planRel}（${planInfo.parseError}）`));
  } else if (!isPlainObj(planInfo.plan)) {
    findings.push(finding('TASK-PLAN-MISSING', planInfo.planRel, 1,
      `G5 实现计划必须为 JSON 对象：${planInfo.planRel}`));
  } else {
    const planErrors = validateTaskPlanObject(planInfo.plan, taskCode, taskDoc);
    if (planErrors.length > 0) {
      for (const msg of planErrors) {
        findings.push(finding('TASK-PLAN-MISSING', planInfo.planRel, 1, `G5 实现计划非法：${msg}`));
      }
    } else {
      planValid = true;
    }
  }
  checked.push(planValid ? `计划合法：${planInfo.planRel}（plan_hash=${planInfo.plan_hash}）` : `计划校验失败：${planInfo.planRel}`);
  if (planValid && isPlainObj(planInfo.plan)) {
    for (const rel of declaredJunitPaths(planInfo.plan)) {
      const abs = path.join(repoRoot, rel);
      let exists = false;
      try {
        exists = fs.existsSync(abs) && fs.statSync(abs).isFile();
      } catch {
        exists = false;
      }
      if (!exists) {
        findings.push(finding('G5-EVIDENCE-STALE', rel, 1,
          `G5 计划 ${planInfo.planRel} verification 声明的 JUnit 证据文件不存在：${rel}（须先真实运行测试生成该 XML，或修正计划声明）`));
      }
    }
  }

  let evidence: DeliveryEvidence | undefined;
  let evidenceHash: string | undefined;
  if (deliveryDoc) {
    const ev = collectDeliveryEvidence(repoRoot, deliveryDoc, { task: taskCode });
    const freshEvidence = ev.evidence;
    evidence = freshEvidence;
    evidenceHash = ev.evidence_hash;
    checked.push(`证据收集：mode=${freshEvidence.mode}，changed_files=${freshEvidence.changed_files.length}，evidence_hash=${ev.evidence_hash}`);

    if (opts.storedReview) {
      const recHash = typeof opts.storedReview.evidence_hash === 'string' ? opts.storedReview.evidence_hash : '';
      const storedEv = isPlainObj(opts.storedReview.evidence) ? opts.storedReview.evidence : null;
      if (!recHash) {
        findings.push(finding('G5-EVIDENCE-STALE', deliveryDoc.relPath, 1,
          `Critic 审查记录缺少 evidence_hash（旧记录）；须重新执行 review pack --file ${deliveryDoc.relPath} 与 review submit 绑定当前交付证据`));
      } else {
        let currentEvidence = freshEvidence;
        let currentHash = ev.evidence_hash;
        let recomputedForFrozen: DeliveryEvidence | null = null;
        if (
          freshEvidence.mode === 'git' &&
          storedEv &&
          storedEv.mode === 'git' &&
          Array.isArray(storedEv.changed_files) &&
          storedEv.changed_files.every((x: any) => typeof x === 'string')
        ) {
          // 验收提交/后续提交会推进分支基线；按审查时冻结的变更文件集合复核内容哈希，保持证据在提交后稳定
          const cmp = collectDeliveryEvidence(repoRoot, deliveryDoc, {
            task: taskCode,
            changedFilesOverride: {
              base_commit: typeof storedEv.base_commit === 'string' ? storedEv.base_commit : null,
              changed_files: storedEv.changed_files,
            },
          });
          currentEvidence = cmp.evidence;
          currentHash = cmp.evidence_hash;
          recomputedForFrozen = cmp.evidence;
        }
        const storedChanged = new Set<string>(
          storedEv && Array.isArray(storedEv.changed_files)
            ? normalizeRelList(storedEv.changed_files).map((x) => normalizeRel(x))
            : [],
        );
        const extraCode = freshEvidence.changed_files.filter(
          (rel) => isCodeChangedPath(rel) && !storedChanged.has(normalizeRel(rel)),
        );
        let hashMatches = stripHashPrefix(recHash) === stripHashPrefix(currentHash);
        let inheritedApplied = false;
        let inheritedSignatures: string[] = [];
        let unexplained: string[] = [];
        if (
          !hashMatches &&
          recomputedForFrozen !== null &&
          isPlainObj(storedEv) &&
          Array.isArray(storedEv.code_files) &&
          evidenceHashMatches(storedEv, recHash)
        ) {
          // 后续已审查任务在自身 write_scope/CR 范围内修改/删除前序任务已交付的共享代码文件：
          // 仅当全部代码差异都能被其他有效 pass 审查记录的证据快照覆盖时，才视为证据有效
          const inherited = checkInheritedGitEvidence(repoRoot, deliveryDoc.relPath, storedEv, recomputedForFrozen);
          if (inherited.ok) {
            inheritedApplied = true;
            currentEvidence = storedEv as DeliveryEvidence;
            currentHash = recHash;
            hashMatches = true;
            inheritedSignatures = [...inherited.inherited, ...inherited.deleted];
          } else {
            unexplained = inherited.unexplained;
          }
        }
        if (!hashMatches) {
          const detail = unexplained.length > 0 ? `；未覆盖差异：${unexplained.slice(0, 5).join(', ')}` : '';
          findings.push(finding('G5-EVIDENCE-STALE', deliveryDoc.relPath, 1,
            `交付证据已变化：审查记录 evidence_hash=${recHash}，当前 evidence_hash=${currentHash}；审查后修改代码/JUnit/计划或证据文件均会失效，须重新 review pack 与 submit${detail}`));
        } else if (extraCode.length > 0) {
          findings.push(finding('G5-EVIDENCE-STALE', deliveryDoc.relPath, 1,
            `交付证据已变化：审查后新增/改动未纳入原审查证据的代码文件 ${extraCode.join(', ')}；须重新 review pack 与 submit`));
        } else {
          evidence = currentEvidence;
          evidenceHash = currentHash;
          if (inheritedApplied) {
            checked.push(`证据继承：${inheritedSignatures.join(', ')} 已被后续已通过审查记录的证据快照覆盖，沿用原审查快照 evidence_hash=${recHash}`);
          }
        }
      }
    }

    if (!taskDoc) {
      findings.push(finding('TASK-SCOPE-DIFF', '.sdlc/plans', 1, `G5 无法校验写域：未找到活动 TASK ${taskCode}`));
    } else {
      for (const rel of freshEvidence.changed_files) {
        const relNorm = normalizeRel(rel);
        if (!isSafeRelPath(relNorm)) {
          findings.push(finding('TASK-SCOPE-DIFF', relNorm || String(rel || 'unknown'), 1, `G5 改动路径非法或越界：${rel}`));
          continue;
        }
        if (isAllowedSdlcPath(relNorm)) continue;
        if (isProtectedKitPath(relNorm)) {
          findings.push(finding('TASK-SCOPE-DIFF', relNorm, 1,
            `G5 改动触碰 kit 受保护路径：${relNorm}（禁止修改模板、脚本、契约、规范或归档）`));
          continue;
        }
        if (!matchesAnyGlob(relNorm, writeScope) && !matchesAnyGlob(relNorm, docScope)) {
          findings.push(finding('TASK-SCOPE-DIFF', relNorm, 1,
            `G5 改动文件不在 TASK ${taskCode} 的 write_scope/doc_scope 内：${relNorm}`));
        }
      }
    }

    if (planValid && isPlainObj(planInfo.plan)) {
      const planAllowed = new Set<string>([
        ...normalizeRelList(planInfo.plan.files),
        ...normalizeRelList(planInfo.plan.new_test_files),
      ]);
      const deviationText = extractDeviationSection(deliveryDoc);
      for (const rel of freshEvidence.changed_files) {
        const relNorm = normalizeRel(rel);
        if (!isSafeRelPath(relNorm) || isAllowedSdlcPath(relNorm) || !isCodeChangedPath(relNorm)) continue;
        if (planAllowed.has(relNorm)) continue;
        if (deviationMentionsPath(deviationText, relNorm)) continue;
        findings.push(finding('TASK-PLAN-MISMATCH', relNorm, 1,
          `G5 实际改动代码文件不在计划 files 内且未在 DELIVERY §3 偏差与处理中登记：${relNorm}（计划=${planInfo.planRel}）`));
      }
    }
  }

  return { findings, evidence, evidence_hash: evidenceHash, plan: planInfo, checked };
}
