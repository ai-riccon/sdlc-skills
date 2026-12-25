import { READABILITY } from '../contracts';
import type { RepoContext, Doc } from '../doc-model';
import type { Finding } from '../types';
import { finding } from '../finding';

export interface ReadabilityScore {
  score: number;
  max: number;
  dimensions: Array<{ id: string; name: string; pass: boolean; reason: string; structural: boolean }>;
}

function meaningfulText(s: string): string {
  return String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, '')
    .replace(/[|\s—\-]+/g, '')
    .trim();
}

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

function checkDiagramLimit(body: string): { ok: boolean; reason: string } {
  const blocks = Array.from(body.matchAll(/```mermaid\s*([\s\S]*?)```/gi)).map(m => m[1]);
  if (blocks.length === 0) return { ok: true, reason: '未使用 Mermaid；结构化表/列表满足可读性要求' };
  for (let i = 0; i < blocks.length; i++) {
    const text = blocks[i];
    const nodeIds = new Set<string>();
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('%%') && !/^(graph|flowchart|sequenceDiagram|stateDiagram|classDiagram|erDiagram|gantt|subgraph|end|direction)\b/i.test(l));
    for (const line of lines) {
      for (const m of line.matchAll(/([A-Za-z_][A-Za-z0-9_-]*)\s*(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})?/g)) {
        const id = m[1];
        if (/^(style|click|classDef|linkStyle)$/i.test(id)) continue;
        nodeIds.add(id);
      }
    }
    if (nodeIds.size > 12) return { ok: false, reason: `Mermaid 第 ${i + 1} 图检测到 ${nodeIds.size} 个节点，超过 12 节点上限` };
  }
  return { ok: true, reason: `Mermaid ${blocks.length} 图均不超过 12 节点` };
}

function detectFillerHits(body: string): string[] {
  const fingerprints = (READABILITY.genericFillerFingerprints || []).filter((fp: string) => body.includes(fp));
  // v3.0.0：补齐模板实际填充句式（正则），避免「指纹与模板脱节导致 DOC-FILLER-ZERO 永不触发」。
  const patterns = (READABILITY.genericFillerPatterns || [])
    .map((src: string) => { try { return new RegExp(src); } catch { return null; } })
    .filter((re: RegExp | null): re is RegExp => Boolean(re))
    .filter((re: RegExp) => re.test(body))
    .map((re: RegExp) => re.source);
  return [...fingerprints, ...patterns];
}

export function scoreReadability(doc: Doc): ReadabilityScore {
  const body = String(doc.body || '');
  const preH2 = body.split(/^##\s+/m)[0] || '';
  const spec: any = doc.spec || {};
  const excludedSummary = ['REVIEW', 'TC', 'BUG'].includes(String(doc.type));
  const sections = (doc.h2 || []) as any[];
  const nonEmptySections = sections.filter((s: any) => meaningfulText(s.inner).length >= 4);
  const fillerHits = detectFillerHits(body);
  const hasFill = /\{\{\s*fill\s*:/i.test(body);
  const summaryLines = (preH2.match(/^.*决策摘要.*$/m) || [''])[0].split(/\n/).filter(Boolean);
  const hasSummary = excludedSummary || summaryLines.length > 0;
  const summaryConclusive = excludedSummary || /决策摘要[^\n]*(结论|建议|批准|拒绝|待评审|通过|不通过|可行|不可行)/.test(preH2 || body);
  const summaryShort = excludedSummary || summaryLines.length <= 5;
  const hasTablesOrLists = doc.tables.length > 0 || /^\s*(?:[-*]|\d+\.)\s+/m.test(body);
  const upstreamRefs = Array.isArray(doc.frontmatter?.upstream)
    ? doc.frontmatter.upstream.map((u: any) => String((u && u.code) || '')).filter(Boolean)
    : [];
  const hasTrace = upstreamRefs.length === 0 || upstreamRefs.every((c: string) => String(doc.raw || '').includes(c));
  const evidenceGrade = /实测|静态核验|未验证|exit\s*[=:：]?\s*0|退出码/.test(body);
  const riskTransparent = /风险|未决|开放问题|待确认|限制/.test(body);

  const fm = doc.frontmatter || {};
  const fmHeaderOk = Boolean(doc.type && (spec.noCode || fm.code || doc.code) && fm.template_version && fm.author && (fm.title || (doc as any).title));
  const sectionsOk = sections.length > 0 && nonEmptySections.length === sections.length && fillerHits.length === 0 && !hasFill;
  const structured = hasTablesOrLists && (doc.tables.length === 0 || doc.tables.every(t => t.headers.filter(Boolean).length >= 2));

  // RD-08: scan judgement surfaces only (expected-result columns / 完成判据 / 自测要求), not preconditions.
  const judgementText: string[] = [];
  for (const s of sections) {
    if (/完成判据|预期结果|自测要求/.test(String(s.title || '')) && !/验收标准|测试用例/.test(String(s.title || ''))) judgementText.push(String(s.inner || ''));
  }
  for (const t of doc.tables) {
    const judgementIdx = t.headers.map((h, i) => (/预期结果|期望结果|验收结果|完成判据|预期行为/.test(String(h)) ? i : -1)).filter(i => i >= 0);
    if (judgementIdx.length === 0) continue;
    for (const r of t.rows || []) {
      for (const i of judgementIdx) judgementText.push(String(r.cells?.[i] || ''));
    }
  }
  const fuzzyHits = Array.from(new Set(findFuzzyHits(judgementText.join('\n'))));
  const noAmbiguity = judgementText.length === 0 || fuzzyHits.length === 0;

  const diagrams = checkDiagramLimit(body);

  const expectedH2: string[] = Array.isArray(spec.h2) ? spec.h2.map((x: string) => String(x).trim()) : [];
  const actualH2: string[] = sections.map((s: any) => String(s.title || '').trim());
  const terminologyConsistent = expectedH2.length > 0
    ? actualH2.length === expectedH2.length && expectedH2.every((h, i) => actualH2[i] === h)
    : actualH2.length > 0;

  const decisionFriendly = /决策摘要/.test(body) && summaryShort;

  const dims: Array<[string, string, boolean, string]> = [
    ['RD-01', '结论先行', hasSummary && summaryConclusive && summaryShort, hasSummary ? (summaryShort ? '决策摘要存在、含结论词且不超过 5 行' : '决策摘要超过 5 行') : '缺少决策摘要'],
    ['RD-02', '机器可读头部', fmHeaderOk, fmHeaderOk ? 'frontmatter 含 code/title/template_version/author 等可读性字段' : 'frontmatter 缺少 code(或 noCode)/title/template_version/author'],
    ['RD-03', '逐章节完整', sectionsOk, `非空章节 ${nonEmptySections.length}/${sections.length}，填充句 ${fillerHits.length}，fill 指令 ${hasFill ? '有' : '无'}`],
    ['RD-04', '结构化优先', structured, structured ? '存在表格/列表且表头完整' : '缺少结构化表格或列表/表头不完整'],
    ['RD-05', '信息五要素', excludedSummary || (/条件|触发|前提|场景/.test(body) && /结果|预期|响应/.test(body) && /约束|边界|限制/.test(body)), '语义五要素由 Critic 复核（条件/结果/约束结构可判）'],
    ['RD-06', '可追溯', hasTrace, hasTrace ? '正文/上游绑定字段引用全部 upstream 编号或无需上游' : `全文未引用 upstream: ${upstreamRefs.filter(c => !String(doc.raw || '').includes(c)).join(',')}`],
    ['RD-07', '证据分级', evidenceGrade || ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'UIUX', 'ITER', 'RELEASE', 'RUNBOOK'].includes(String(doc.type)), '存在实测/静态核验/未验证或退出码证据'],
    ['RD-08', '无歧义语言', noAmbiguity, noAmbiguity ? `判定面模糊词检查 0 命中（扫描 ${judgementText.length} 处判定文本）` : `判定面存在模糊词：${fuzzyHits.join('、')}`],
    ['RD-09', '风险透明', riskTransparent, riskTransparent ? '存在风险/未决/待确认说明' : '缺少风险或未决项说明'],
    ['RD-10', '一页评审友好', decisionFriendly, decisionFriendly ? '决策摘要存在且不超过 5 行，可先读结论再展开明细' : '决策摘要缺失或超过 5 行'],
    ['RD-11', '可视化克制', diagrams.ok, diagrams.reason],
    ['RD-12', '术语与模板一致', terminologyConsistent, terminologyConsistent ? 'H2 顺序与命名与契约完全一致' : 'H2 顺序/命名与文档类型契约不一致'],
  ];
  const structuralIds = new Set<string>(READABILITY.structuralChecks || ['RD-02', 'RD-03', 'RD-04', 'RD-06', 'RD-08', 'RD-10']);
  const dimensions = dims.map(([id, name, pass, reason]) => ({ id, name, pass, reason, structural: structuralIds.has(id) }));
  const structuralDims = dimensions.filter(d => d.structural);
  return { score: structuralDims.filter(d => d.pass).length, max: structuralDims.length, dimensions };
}

export function runReadabilityRules(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const doc of docsToCheck) {
    if (!doc || doc.unrecognized || !doc.type) continue;
    if (['REVIEW', 'BUG'].includes(doc.type)) continue;
    const body = String(doc.body || '');
    const fillerHits = detectFillerHits(body);
    if (fillerHits.length > 0 || /\{\{\s*fill\s*:/i.test(body)) {
      out.push(finding('DOC-FILLER-ZERO', doc.relPath, 1, `检测到通用填充句或未替换 fill 指令（${fillerHits.length ? fillerHits.join('；') : 'fill:'}）：必须替换为本类型/本节具体内容或明确“不涉及+理由”`));
    }
    const excludedSummary = ['REVIEW', 'TC', 'BUG'].includes(doc.type);
    if (!excludedSummary && !/决策摘要/.test(body)) {
      out.push(finding('DOC-READABILITY', doc.relPath, 1, `缺少 RD-01 决策摘要：文首须给出结论/批准请求、范围、状态、最大风险或未决项（当前类型=${doc.type}）`));
    }
    for (const s of (doc.h2 || []) as any[]) {
      const inner = meaningfulText(s.inner || '');
      if (inner.length < 4) {
        out.push(finding('DOC-READABILITY', doc.relPath, s.startLine || 1, `章节「${s.title}」为空或仅含占位符：RD-03 要求逐章节有实质内容或明确“不涉及+理由”`));
      }
    }
    if (fillerHits.length === 0 && !excludedSummary) {
      const sc = scoreReadability(doc);
      if (sc.score < sc.max) {
        const bad = sc.dimensions.filter(d => d.structural && !d.pass).map(d => `${d.id}:${d.reason}`);
        out.push(finding('DOC-READABILITY', doc.relPath, 1, `可读性结构分 ${sc.score}/${sc.max} 未达全绿（RD-02/03/04/06/08/10 自动检查；语义 12 维由独立 Critic ≥11/12 且无 0 分项）：${bad.join('；')}`));
      }
    }
  }
  return out;
}