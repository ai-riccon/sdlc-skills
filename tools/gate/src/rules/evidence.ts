import fs from 'node:fs';
import path from 'node:path';

/** 证据绑定规则（纯函数，可单测/变异）：测试与交付阶段门只承认真实落盘、可解析、无失败的 JUnit XML。 */
export interface JunitEvidenceSummary {
  dir: string;
  files: string[];
  valid: string[];
}

export function inspectJunitEvidence(repoRoot: string, relDir = '.sdlc/evidence'): JunitEvidenceSummary {
  const dir = path.join(repoRoot, relDir);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.xml$/i.test(f)).sort() : [];
  const valid: string[] = [];
  for (const f of files) {
    try {
      const raw = fs.readFileSync(path.join(dir, f), 'utf8');
      if (/<testsuite\b/.test(raw) && /<testcase\b/.test(raw) && !/<(failure|error)\b/.test(raw)) valid.push(f);
    } catch { /* unreadable evidence is not valid evidence */ }
  }
  return { dir, files, valid };
}