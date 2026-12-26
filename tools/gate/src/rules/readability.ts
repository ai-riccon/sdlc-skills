import { READABILITY, colIndex } from '../contracts';
import type { RepoContext, Doc } from '../doc-model';
import type { Finding } from '../types';
import { finding } from '../finding';

function stripCodeBlocks(s: string): string {
  return String(s || '').replace(/```[\s\S]*?```/g, '');
}

function findFuzzyHits(text: string): string[] {
  const words: string[] = READABILITY.fuzzyWords || [];
  const exemptions: string[] = [...(READABILITY.fuzzyContextExemptions || [])].sort((a, b) => b.length - a.length);
  let cleaned = stripCodeBlocks(text);
  for (const ex of exemptions) cleaned = cleaned.split(ex).join('');
  return words.filter(w => cleaned.includes(w));
}

function detectFillerHits(body: string): string[] {
  const hits = new Set<string>();
  for (const fp of (READABILITY.genericFillerFingerprints || []) as string[]) {
    if (body.includes(fp)) hits.add(fp);
  }
  for (const src of (READABILITY.genericFillerPatterns || []) as string[]) {
    try {
      if (new RegExp(src).test(body)) hits.add(src);
    } catch { /* malformed optional pattern ignored; contract test covers config */ }
  }
  return Array.from(hits);
}

export function runReadabilityRules(_ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const doc of docsToCheck) {
    if (!doc || doc.unrecognized || !doc.type) continue;
    const body = String(doc.body || '');
    const fillerHits = detectFillerHits(body);
    const hasFillToken = /\{\{\s*fill\s*:/i.test(body);
    if (fillerHits.length > 0 || hasFillToken) {
      out.push(finding('DOC-FILLER-ZERO', doc, 1, `检测到通用填充句或未替换 fill 指令（${fillerHits.length ? fillerHits.join('；') : 'fill:'}）：必须替换为本类型/本节具体内容`));
    }

    const hasH1 = doc.parsed.allHeadings.some(h => h.level === 1);
    if (!hasH1) {
      out.push(finding('DOC-READABILITY', doc, 1, '文档缺少 H1 标题（须给出明确文档主题）'));
    }

    for (const phrase of (READABILITY.forbiddenCompletionPhrases || []) as string[]) {
      const rawLines = doc.raw.split('\n');
      const idx = rawLines.findIndex(l => l.includes(phrase));
      if (idx >= 0) {
        out.push(finding('DOC-READABILITY', doc, idx + 1, `文档包含禁用完成语“${phrase}”（未实测不得写为完成/通过）`));
      }
    }

    const judgementText: string[] = [];
    for (const t of doc.tables) {
      if (colIndex(t.headers, '对应 FR') >= 0) continue; // AC tables are checked by LINT-AC-TESTABLE
      const judgementIdx = t.headers.map((h, i) => (/预期结果|期望结果|验收结果|预期行为|完成判据/.test(String(h)) ? i : -1)).filter(i => i >= 0);
      for (const i of judgementIdx) {
        for (const r of t.rows || []) judgementText.push(String(r.cells?.[i] || ''));
      }
    }
    for (const s of doc.h2 || []) {
      if (/完成判据|自测要求|准出|完成标准/.test(s.title) && !/验收标准/.test(s.title)) {
        judgementText.push(String(s.inner || ''));
      }
    }
    const fuzzyHits = Array.from(new Set(findFuzzyHits(judgementText.join('\n'))));
    if (fuzzyHits.length > 0) {
      out.push(finding('DOC-READABILITY', doc, 1, `判定面包含模糊词：${fuzzyHits.join('、')}（须写具体阈值、状态码、字段值或动作）`));
    }
  }
  return out;
}
