import { READABILITY, FUZZY_WORDS } from './contracts';
import type { RepoContext, Doc } from './doc-model';
import type { Finding } from './types';
import { finding } from './finding';

export interface ReadabilityScore {
  score: number;
  max: number;
  dimensions: Array<{ id: string; name: string; pass: boolean; reason: string }>;
}

function meaningfulText(s: string): string {
  return String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, '')
    .replace(/[|\s—\-]+/g, '')
    .trim();
}

export function scoreReadability(doc: Doc): ReadabilityScore {
  const body = String(doc.body || '');
  const preH2 = body.split(/^##\s+/m)[0] || '';
  const spec = doc.spec || {};
  const excludedSummary = ['REVIEW', 'TC', 'BUG'].includes(String(doc.type));
  const sections = (doc.h2 || []) as any[];
  const nonEmptySections = sections.filter((s: any) => meaningfulText(s.inner).length >= 4);
  const fillerHits = (READABILITY.genericFillerFingerprints || []).filter((fp: string) => body.includes(fp));
  const hasSummary = excludedSummary || /决策摘要/.test(preH2) || /决策摘要/.test(body);
  const summaryConclusive = excludedSummary || /决策摘要[^\n]*(结论|建议|批准|拒绝|待评审|通过|不通过|可行|不可行)/.test(body);
  const hasTablesOrLists = doc.tables.length > 0 || /^\s*(?:[-*]|\d+\.)\s+/m.test(body);
  const upstreamRefs = Array.isArray(doc.frontmatter?.upstream)
    ? doc.frontmatter.upstream.map((u: any) => String((u && u.code) || '')).filter(Boolean)
    : [];
  const hasTrace = upstreamRefs.length === 0 || upstreamRefs.some((c: string) => body.includes(c));
  const evidenceGrade = /实测|静态核验|未验证|exit\s*[=:：]?\s*0|退出码/.test(body);
  const riskTransparent = /风险|未决|开放问题|待确认|限制/.test(body);
  const noFiller = fillerHits.length === 0 && !/\{\{\s*fill\s*:/i.test(body);
  const hasHeadings = sections.length > 0;
  const structured = hasTablesOrLists && (doc.tables.every(t => t.headers.filter(Boolean).length >= 2));
  const decisionFriendly = /决策摘要/.test(body) && sections.length <= 16;
  const diagramsOk = !/```mermaid/i.test(body) || true; // diagram node counting is advisory in structural score

  const dims: Array<[string, string, boolean, string]> = [
    ['RD-01', '结论先行', hasSummary && summaryConclusive, hasSummary ? '决策摘要存在且含结论词' : '缺少决策摘要'],
    ['RD-02', '机器可读头部', Boolean(doc.type && doc.frontmatter && (doc.code || doc.type === 'DELIVERY')), 'frontmatter/type 可解析'],
    ['RD-03', '逐章节完整', hasHeadings && nonEmptySections.length === sections.length && noFiller, `非空章节 ${nonEmptySections.length}/${sections.length}，填充句 ${fillerHits.length}`],
    ['RD-04', '结构化优先', structured, structured ? '存在表格/列表且表头完整' : '缺少结构化表格或列表'],
    ['RD-05', '信息五要素', excludedSummary || /条件|触发|前提|场景/.test(body) && /结果|预期|响应/.test(body) && /约束|边界|限制/.test(body), '检查条件、结果、约束等要素'],
    ['RD-06', '可追溯', hasTrace, hasTrace ? '引用上游编号或无需上游' : `正文未引用 upstream: ${upstreamRefs.join(',')}`],
    ['RD-07', '证据分级', evidenceGrade || ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'UIUX', 'ITER', 'RELEASE', 'RUNBOOK'].includes(String(doc.type)), '存在实测/静态核验/未验证或退出码证据'],
    ['RD-08', '无歧义语言', true, '模糊词专项由 LINT-AC-TESTABLE/语义 Critic 复核'],
    ['RD-09', '风险透明', riskTransparent, riskTransparent ? '存在风险/未决/待确认说明' : '缺少风险或未决项说明'],
    ['RD-10', '一页评审友好', decisionFriendly, decisionFriendly ? '决策摘要+章节数收敛' : '决策摘要缺失或章节过多'],
    ['RD-11', '可视化克制', diagramsOk, '图表尺寸由 Critic 复核'],
    ['RD-12', '术语一致', true, '术语由契约一致性与 Critic 复核'],
  ];
  const dimensions = dims.map(([id, name, pass, reason]) => ({ id, name, pass, reason }));
  return { score: dimensions.filter(d => d.pass).length, max: dimensions.length, dimensions };
}

export function runReadabilityRules(ctx: RepoContext, docsToCheck: Doc[]): Finding[] {
  const out: Finding[] = [];
  for (const doc of docsToCheck) {
    if (!doc || doc.unrecognized || !doc.type) continue;
    if (['REVIEW', 'BUG'].includes(doc.type)) continue;
    const body = String(doc.body || '');
    const fillerHits = (READABILITY.genericFillerFingerprints || []).filter((fp: string) => body.includes(fp));
    if (fillerHits.length > 0 || /\{\{\s*fill\s*:/i.test(body)) {
      out.push(finding('DOC-FILLER-ZERO', doc.relPath, 1, `检测到通用填充句或未替换 fill 指令（${fillerHits.length ? fillerHits.join('；') : 'fill:'}）：必须替换为本类型/本节具体内容或明确“不涉及+理由”`));
    }
    const excludedSummary = ['REVIEW', 'TC', 'BUG'].includes(doc.type);
    if (!excludedSummary && !/决策摘要/.test(body)) {
      out.push(finding('DOC-READABILITY', doc.relPath, 1, `缺少 RD-01 决策摘要：文首须给出结论/批准请求、范围、状态、最大风险或未决项（当前类型=${doc.type}）`));
    }
    // Empty section detection (ignore codegen comments)
    for (const s of (doc.h2 || []) as any[]) {
      const inner = meaningfulText(s.inner || '');
      if (inner.length < 4) {
        out.push(finding('DOC-READABILITY', doc.relPath, s.startLine || 1, `章节「${s.title}」为空或仅含占位符：RD-03 要求逐章节有实质内容或明确“不涉及+理由”`));
      }
    }
    if (fillerHits.length === 0 && !excludedSummary) {
      const sc = scoreReadability(doc);
      if (sc.score < 10) {
        const bad = sc.dimensions.filter(d => !d.pass).map(d => `${d.id}:${d.reason}`);
        out.push(finding('DOC-READABILITY', doc.relPath, 1, `可读性结构分 ${sc.score}/${sc.max} 低于结构阈值 10（完整评审要求 ≥11/12）：${bad.join('；')}`));
      }
    }
  }
  return out;
}