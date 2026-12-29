import path from 'node:path';
import fs from 'node:fs';
import { Doc, RepoContext, originalRelPathOfArchived, parseDocFromRaw } from '../doc-model';
import { normalizeText } from '../normalize';
import { finding } from '../finding';
import type { Finding } from '../types';
import { getBaselineChanges, readBaselineFile } from '../git-baseline';

function posixRel(root: string, abs: string): string {
  return path.relative(root, abs).replace(/\\/g, '/');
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
