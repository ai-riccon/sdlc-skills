import path from 'node:path';
import fs from 'node:fs';
import { Doc, RepoContext, originalRelPathOfArchived, parseDocFromRaw } from '../doc-model';
import { normalizeText } from '../normalize';
import { finding } from '../finding';
import type { Finding } from '../types';
import { BaselineChanges, getBaselineChanges, readBaselineFile } from '../git-baseline';

function posixRel(root: string, abs: string): string {
  return path.relative(root, abs).replace(/\\/g, '/');
}

/**
 * TASK 的 §3 生成区与 §2 校验值属于工具维护内容（上游变化或 kit 投影升级后必须
 * docpack refresh），不属于人工改写定稿任务范围，允许原地刷新。
 * 比较前剥离生成区并把 task-refs 表的校验值列归一化；§2 需读章节等其余改动仍需 CR。
 */
function normalizeTaskGeneratedRefresh(raw: string): string {
  let s = String(raw || '').replace(/\r\n/g, '\n');
  s = s.replace(/<!-- SDLC:GENERATED:BEGIN -->[\s\S]*?<!-- SDLC:GENERATED:END -->/g, '<!-- SDLC:GENERATED -->');
  const lines = s.split('\n');
  const out: string[] = [];
  let inRefs = false;
  for (const line of lines) {
    if (/^##\s/.test(line)) inRefs = false;
    if (line.includes('<!-- table:task-refs -->')) {
      inRefs = true;
      out.push(line);
      continue;
    }
    if (inRefs && line.trim().startsWith('|')) {
      const parts = line.split('|');
      if (parts.length >= 8) {
        const idx = parts.length - 2;
        if (/^\s*[0-9a-f]{12}\s*$/.test(parts[idx] || '') || /^\s*—\s*$/.test(parts[idx] || '')) {
          parts[idx] = ' — ';
          out.push(parts.join('|'));
          continue;
        }
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * TASK 相对 Git 基线的修改是否仅为 §3 生成区与 §2 校验值机器刷新。
 * BASELINE-IMMUTABLE 与 CR-IMPACT-SYNC 共用该判定：前者放置豁免原地改写，
 * 后者在核对 change-impact 处置与基线实际 diff 时不得把机器刷新误判为 CR 改写。
 */
export function isTaskMachineRefreshOnly(ctx: RepoContext, doc: Doc, changes: BaselineChanges): boolean {
  if (!doc || doc.type !== 'TASK') return false;
  if (!changes.available || !changes.baseCommit) return false;
  const rel = posixRel(ctx.repoRoot, doc.absPath);
  const relLower = rel.toLowerCase();
  const modified = Array.from(changes.modified).some((p) => p.toLowerCase() === relLower);
  if (!modified) return false;
  const baseRaw = readBaselineFile(ctx.repoRoot, changes.baseCommit, rel);
  let currentRaw: string | null = null;
  try { currentRaw = fs.readFileSync(doc.absPath, 'utf8'); } catch { currentRaw = null; }
  if (baseRaw === null || currentRaw === null) return false;
  return normalizeText(normalizeTaskGeneratedRefresh(baseRaw)) === normalizeText(normalizeTaskGeneratedRefresh(currentRaw));
}

function isLivingManagedDoc(doc: Doc): boolean {
  // TASKLIST 为活文档；TC 允许测试执行（G6 sdlc-test-execution）原地更新结果/证据与执行统计（测试设计变更仍须 CR 替代版本）
  return doc.type === 'TASKLIST' || doc.type === 'TC';
}

/**
 * BASELINE-IMMUTABLE：已提交的受管基线文档不得原地改写。
 * 无 Git 仓库或无法定位基线时本规则不产出 finding，但降级原因必须由调用方（lint/trace/stage-check）
 * 显式写入 notChecked 与 extra.baseline，禁止静默跳过（见 git-baseline.ts 的 reason/degraded）。
 */
export function runBaselineImmutableRule(ctx: RepoContext): Finding[] {
  const out: Finding[] = [];
  const changes = getBaselineChanges(ctx);
  if (!changes.available) return out;
  const activeByRel = new Map<string, Doc>();
  for (const d of ctx.docs) {
    if (!d || d.unrecognized || !d.type || !d.spec || isLivingManagedDoc(d)) continue;
    activeByRel.set(posixRel(ctx.repoRoot, d.absPath).toLowerCase(), d);
  }

  for (const changedPath of changes.modified) {
    const doc = activeByRel.get(changedPath.toLowerCase());
    if (!doc) continue;
    if (doc.type === 'TASK' && isTaskMachineRefreshOnly(ctx, doc, changes)) {
      continue;
    }
    out.push(finding('BASELINE-IMMUTABLE', doc, 1,
      `已提交基线文档被原地修改（相对基线 ${changes.baseRef || changes.baseCommit}）：${doc.relPath}；已定稿并提交的受管文档不得原地改写，须按 sdlc-change-request 新建 CR、替代版本（新文件名）并原样归档原文档；仅矩阵/task-list 活文档与 TC 测试执行结果/证据更新可原地更新`,
    ));
  }

  const archived = ctx.archivedDocs.filter((a) => a && !a.unrecognized && a.type && a.spec);
  for (const deletedPath of changes.deleted) {
    // 仅检查受管活动 Markdown 文档（归档目录自身、规范/模板与其它资产不算）
    if (/^docs\/\.archive\//i.test(deletedPath)) continue;
    if (!/^docs\/.+\.md$/i.test(deletedPath)) continue;
    const baseRaw = readBaselineFile(ctx.repoRoot, changes.baseCommit!, deletedPath);
    if (baseRaw !== null) {
      const baseDoc = parseDocFromRaw(path.join(ctx.repoRoot, deletedPath), baseRaw, ctx.repoRoot, deletedPath);
      if (baseDoc.unrecognized || !baseDoc.type || !baseDoc.spec || isLivingManagedDoc(baseDoc)) continue;
    }
    // 被删除或移走的活动文档必须原样归档，且归档内容必须与基线一致
    const archiveCandidates = archived.filter((a) => originalRelPathOfArchived(a.relPath).toLowerCase() === deletedPath.toLowerCase());
    if (archiveCandidates.length === 0) {
      out.push(finding('BASELINE-IMMUTABLE', deletedPath, 1,
        `已提交基线文档被删除/移走但未原样归档到 docs/.archive/YYYYMMDD/原相对路径：${deletedPath}；替代版本须保留原文档归档并填写 替代文档`,
      ));
      continue;
    }
    if (baseRaw !== null) {
      let matched = false;
      for (const a of archiveCandidates) {
        let archiveRaw: string | null = null;
        try { archiveRaw = fs.readFileSync(a.absPath, 'utf8'); } catch { archiveRaw = null; }
        if (archiveRaw !== null && normalizeText(archiveRaw) === normalizeText(baseRaw)) { matched = true; break; }
      }
      if (!matched) {
        out.push(finding('BASELINE-IMMUTABLE', archiveCandidates[0], 1,
          `归档文档必须与基线原文原样一致（字节/内容未变）：${deletedPath} 的归档 ${archiveCandidates[0].relPath} 与基线 ${changes.baseRef || changes.baseCommit} 内容不一致`,
        ));
      }
    }
  }
  return out;
}
