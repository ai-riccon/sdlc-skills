import fs from 'node:fs';
import path from 'node:path';
import { evaluateJunitProvenance, validateJunitEvidenceXml } from './trace';

/** 证据绑定规则（纯函数，可单测/变异）：测试与交付阶段门只承认真实落盘、可解析、无失败/跳过的 JUnit XML。 */
export interface JunitEvidenceSummary {
  dir: string;
  files: string[];
  valid: string[];
  invalid_provenance: Array<{ file: string; rule_id: string; message: string }>;
}

export function inspectJunitEvidence(
  repoRoot: string,
  relDir = '.sdlc/evidence',
  opts?: { requireProvenance?: boolean; expectedCommit?: string | null; requireCi?: boolean },
): JunitEvidenceSummary {
  const dir = path.join(repoRoot, relDir);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.xml$/i.test(f)).sort() : [];
  const valid: string[] = [];
  const invalidProvenance: Array<{ file: string; rule_id: string; message: string }> = [];
  for (const f of files) {
    try {
      const raw = fs.readFileSync(path.join(dir, f), 'utf8');
      // 共享结构校验：良构 XML + 实际解析 testcase >=1 + 无坏标签/全部 passed（不接受注释/属性里的伪 testcase）。
      const shape = validateJunitEvidenceXml(raw);
      if (!shape.ok) continue;
      if (opts?.requireProvenance) {
        const prov = evaluateJunitProvenance(raw, opts.expectedCommit ?? null, opts.requireCi !== false);
        if (!prov.ok) {
          invalidProvenance.push({ file: f, rule_id: prov.rule_id || 'TRACE-JUNIT-UNATTESTED', message: prov.message || 'JUnit provenance 校验失败' });
          continue;
        }
      }
      valid.push(f);
    } catch { /* unreadable evidence is not valid evidence */ }
  }
  return { dir, files, valid, invalid_provenance: invalidProvenance };
}