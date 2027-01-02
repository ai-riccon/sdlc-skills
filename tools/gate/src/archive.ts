import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface ArchiveOptions {
  repoRoot: string;
  file: string;
  date?: string;
  cwd?: string;
}

export interface ArchiveResult {
  ok: boolean;
  exitCode: number;
  command: 'archive';
  rule_id?: string;
  source?: string;
  archived?: string;
  date?: string;
  bytes?: number;
  sha256?: string;
  message: string;
}

function archiveError(message: string, ruleId = 'GATE-ARGS-UNKNOWN'): ArchiveResult {
  return { ok: false, exitCode: 2, command: 'archive', rule_id: ruleId, message };
}

function isInside(rootAbs: string, targetAbs: string): boolean {
  const rel = path.relative(rootAbs, targetAbs);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function localDateStamp(now = new Date()): string {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Controlled archive for finalized managed documents under guard protection.
 * Moves a file under docs/ to docs/.archive/YYYYMMDD/<original relative path>
 * byte-for-byte, refuses to overwrite an existing archive, and never touches
 * kit templates/scripts. Intended to be invoked through `sdlc-gate archive`.
 */
export function runArchive(opts: ArchiveOptions): ArchiveResult {
  const repoRoot = path.resolve(opts.repoRoot || '.');
  const cwd = path.resolve(opts.cwd || process.cwd());
  if (!fs.existsSync(repoRoot) || !fs.statSync(repoRoot).isDirectory()) {
    return archiveError(`项目根目录不存在：${repoRoot}`, 'GATE-ENV-NO-DOCS');
  }
  const raw = String(opts.file || '').trim();
  if (!raw) return archiveError('archive 需要 --file <文档路径>', 'GATE-ARGS-UNKNOWN');

  let sourceAbs = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(cwd, raw);
  if (!fs.existsSync(sourceAbs)) {
    const fromRoot = path.resolve(repoRoot, raw);
    if (fs.existsSync(fromRoot)) sourceAbs = fromRoot;
  }
  if (!isInside(repoRoot, sourceAbs)) {
    return archiveError(`归档源必须位于项目根目录内：${raw}`);
  }
  if (!fs.existsSync(sourceAbs)) {
    return archiveError(`归档源文件不存在：${raw}`, 'GATE-ENV-NO-DOCS');
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(sourceAbs);
  } catch (e: any) {
    return archiveError(`无法读取归档源：${raw}（${e?.message || e}）`);
  }
  if (!stat.isFile()) {
    return archiveError(`归档源必须是普通文件：${raw}`);
  }

  const rel = path.relative(repoRoot, sourceAbs).replace(/\\/g, '/');
  const lower = rel.toLowerCase();
  if (!lower.startsWith('docs/')) {
    return archiveError(`仅允许归档 docs/ 下的文档或关联契约文件：${rel}`);
  }
  if (lower.startsWith('docs/.archive/')) {
    return archiveError(`归档源已在 docs/.archive/ 中：${rel}`);
  }
  if (lower.startsWith('docs/00-governance/templates/') || lower.startsWith('docs/00-governance/scripts/')) {
    return archiveError(`受保护 kit 资产不得归档：${rel}`);
  }

  let date = String(opts.date || '').trim();
  if (!date) date = localDateStamp();
  if (!/^\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(date)) {
    return archiveError(`--date 必须为合法 YYYYMMDD：${date}`);
  }

  const archivedRel = `docs/.archive/${date}/${rel}`;
  const archivedAbs = path.resolve(repoRoot, ...archivedRel.split('/'));
  if (!isInside(repoRoot, archivedAbs)) {
    return archiveError(`归档目标越出项目根：${archivedRel}`);
  }
  if (fs.existsSync(archivedAbs)) {
    return archiveError(`归档目标已存在，禁止覆盖已有归档：${archivedRel}`);
  }

  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(sourceAbs);
  } catch (e: any) {
    return archiveError(`读取归档源失败：${rel}（${e?.message || e}）`);
  }
  try {
    fs.mkdirSync(path.dirname(archivedAbs), { recursive: true });
    fs.writeFileSync(archivedAbs, bytes, { flag: 'wx' });
  } catch (e: any) {
    if (e && e.code === 'EEXIST') return archiveError(`归档目标已存在，禁止覆盖已有归档：${archivedRel}`);
    return archiveError(`写入归档失败：${archivedRel}（${e?.message || e}）`);
  }
  try {
    fs.unlinkSync(sourceAbs);
  } catch (e: any) {
    try { fs.unlinkSync(archivedAbs); } catch { /* best effort rollback */ }
    return archiveError(`归档后移除源文件失败：${rel}（${e?.message || e}）`);
  }
  const sha256 = 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex');
  return {
    ok: true,
    exitCode: 0,
    command: 'archive',
    source: rel,
    archived: archivedRel,
    date,
    bytes: bytes.length,
    sha256,
    message: `已归档 ${rel} -> ${archivedRel}`,
  };
}
