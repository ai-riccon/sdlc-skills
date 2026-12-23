import { colIndex, REQ_LAYERING } from '../contracts';
import { RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';

export function runReqLayeringRules(ctx: RepoContext, opts?: { scanExplicitAnyMd?: boolean }): Finding[] {
  const out: Finding[] = [];
  const docTypes: string[] = REQ_LAYERING.docTypes;
  const prefixes: string[] = REQ_LAYERING.excludedLinePrefixes || [];

  for (const d of ctx.docs) {
    if (d.status === 'deprecated') continue;
    const explicitAny = Boolean(opts?.scanExplicitAnyMd && ctx.explicitPathsGiven && d.explicit);
    if (!explicitAny && !docTypes.includes(d.type || '')) continue;
    const exemptRowLines = new Map<number, string>();

    // Blank out HTML comments while preserving line positions
    const bodyLines = d.body.split('\n');
    let inComment = false;
    const cleanBodyLines = bodyLines.map(l => {
      let res = '';
      let idx = 0;
      let s = l;
      while (idx < s.length) {
        if (!inComment && s.slice(idx).startsWith('<!--')) {
          inComment = true;
          res += ' '.repeat(4);
          idx += 4;
        } else if (inComment && s.slice(idx).startsWith('-->')) {
          inComment = false;
          res += '   ';
          idx += 3;
        } else {
          res += inComment ? ' ' : s[idx];
          idx++;
        }
      }
      return res;
    });

    // Build map from absolute line number -> set of column indices that are exempt scope-exclusion columns
    const exemptCellColsByLine = new Map<number, number[]>(); // line -> array of cell index (1..n within pipes)
    for (const t of d.tables) {
      const exCols: number[] = [];
      t.headers.forEach((h, i) => {
        if (/本次不包含|非目标|不在本期范围|本次不实现/.test(h)) exCols.push(i);
      });
      if (exCols.length === 0) continue;
      for (const r of t.rows) {
        const parts = r.raw.split('|');
        if (parts.length - 2 !== t.headers.length) continue;
        for (const ci of exCols) {
          parts[ci + 1] = ' '.repeat(parts[ci + 1].length);
        }
        exemptRowLines.set(r.line, parts.join('|'));
      }
    }

    for (let i = 0; i < cleanBodyLines.length; i++) {
      const absLine = i + 1 + d.bodyOffsetLine;
      let lineText = cleanBodyLines[i];
      if (exemptRowLines.has(absLine)) {
        lineText = exemptRowLines.get(absLine)!;
      }
      const trimmed = lineText.trim();
      if (prefixes.some(p => trimmed.startsWith(p) || trimmed.replace(/^>\s*/, '').startsWith(p.replace(/^>\s*/, '')))) {
        continue;
      }

      for (const pat of REQ_LAYERING.patterns) {
        const re = new RegExp(pat.regex, 'g');
        for (const m of lineText.matchAll(re)) {
          const snippet = m[0].length > 60 ? m[0].slice(0, 57) + '...' : m[0];
          out.push(finding('REQ-LAYERING-AST', d, absLine, `需求文档（${d.type || '显式指定文档'}）混入技术实现细节【${pat.label}】：命中"${snippet}"（技术选型/接口路径/字段类型/SQL/超时参数/缓存键属于 TD/设计层，不得写入业务需求层）`, { expected: '业务语言描述能力、约束与业务验收口径', actual: snippet }));
        }
      }
    }
  }

  return out;
}
