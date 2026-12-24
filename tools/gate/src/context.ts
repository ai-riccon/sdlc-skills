import fs from 'node:fs';
import path from 'node:path';
import CARDS_BUNDLE from '../../../contracts/cards.generated.json';
import RULES_CONTRACT from '../../../contracts/rules.json';
import { computeDirectUpstreamDocs, buildRepoContext, Doc } from './doc-model';
import { colIndex } from './contracts';
import { authorizeSkillStart, issueRunLease, type RunLease } from './rules/role-access';

export interface CardItem {
  id: string;
  kind: 'machine' | 'semantic';
  severity: 'P0' | 'P1' | 'P2';
  statement: string;
  why?: string;
  bad?: string;
  good?: string;
  rule_ids?: string[];
  enforceable_by?: string[];
  rubric_ids?: string[];
  tags?: string[];
  skills?: string[];
  types?: string[];
  p0?: boolean;
  summary?: string;
}

/**
 * Deterministic token estimator (documented heuristic, provider-independent):
 * - CJK characters: 1 token per char (conservative upper bound for modern tokenizers)
 * - Non-CJK non-whitespace characters: 1 token per 3.8 chars (code/English average ~4 chars/token)
 */
export function estimateTokens(text: string): number {
  const s = String(text || '');
  let cjk = 0;
  let other = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if ((code >= 0x2e80 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xffef)) {
      cjk++;
    } else if (/\s/.test(ch)) {
      continue;
    } else {
      other++;
    }
  }
  return Math.ceil(cjk * 1.0 + other / 3.8);
}

export function loadCards(): CardItem[] {
  const bundle: any = CARDS_BUNDLE;
  return Array.isArray(bundle?.cards) ? (bundle.cards as CardItem[]) : [];
}

export interface ContextBuildOptions {
  repoRoot: string;
  skill: string;
  feature?: string;
  task?: string;
  tags?: string[];
  maxTokens?: number; // budget for semantic cards section (P0 never trimmed)
  role?: string;
  actor?: string;
  output?: string;
  allowLegacyNoRole?: boolean;
}

export interface ContextBuildResult {
  ok: boolean;
  exitCode?: number;
  error?: string;
  command: 'context build';
  skill: string;
  feature: string | null;
  tags: string[];
  role?: string;
  actor?: { id: string; name: string } | null;
  lease?: RunLease | null;
  markdown: string;
  cards: {
    totalInRegistry: number;
    applicableCount: number;
    p0Total: number;
    p0Injected: number;
    p0SemanticTotal: number;
    p0SemanticInjected: number;
    p0Coverage: number;
    machineIndexedCount: number;
    semanticInjectedCount: number;
    omittedNonP0Ids: string[];
  };
  tokens: {
    emittedTotal: number;
    cardSectionTokens: number;
    upstreamSliceTokens: number;
    baselineFullUpstreamTokens: number;
    baselineFullCardTokens: number;
    baselineTotalTokens: number;
    reductionVsFullBundlePct: number;
    cardOnlyReductionPct: number;
    machineRuleInliningSavedTokens: number;
    semanticBudgetTokens: number;
    vsPreRefactorRuleContextReductionPct: number | null;
    vsPreRefactorTotalReductionPct: number | null;
  };
  preRefactorBaseline: null | {
    commit: string;
    skillMdTokens: number;
    referencesTokens: number;
    standardsTokens: number;
    totalRuleBaselineTokens: number;
  };
  measurementNote: string;
}

const SEVERITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2 };

function isP0Card(c: CardItem): boolean {
  return c.p0 === true || c.severity === 'P0';
}

function skillMatches(card: CardItem, skill: string): boolean {
  const sk = card.skills || [];
  if (!sk.length || sk.includes('*') || sk.includes(skill)) return true;
  // Also allow short skill alias matching (e.g. 'sdlc-coding' matches 'coding' in sk)
  const short = skill.replace(/^sdlc-/, '');
  return sk.some((s) => s === short || s.replace(/^sdlc-/, '') === short);
}

/** Backward-compatible CLI aliases for skills renamed to carry the sdlc- prefix. */
export const LEGACY_SKILL_ALIASES: Record<string, string> = {
  grilling: 'sdlc-grilling',
  'test-driven-development': 'sdlc-test-driven-development',
};

function cardTagsMatch(card: CardItem, tags: string[]): boolean {
  if (!tags.length) return true;
  const ct = card.tags || [];
  return ct.some((t) => tags.includes(t)) || isP0Card(card);
}

export function buildContext(opts: ContextBuildOptions): ContextBuildResult {
  const repoRoot = path.resolve(opts.repoRoot);
  const allCards = loadCards();
  const bundleAny: any = CARDS_BUNDLE;
  const knownSkills = Object.keys(bundleAny.skillBaselines || {}).sort();
  const rawSkill = String(opts.skill || '').trim();
  const badResult = (message: string, skillLabel: string, exitCode = 2, ruleId?: string): ContextBuildResult => ({
    ok: false,
    exitCode: exitCode,
    error: message,
    command: 'context build',
    skill: skillLabel,
    feature: null,
    tags: (opts.tags || []).map((t) => t.trim()).filter(Boolean),
    markdown: '',
    cards: {
      totalInRegistry: allCards.length,
      applicableCount: 0,
      p0Total: 0,
      p0Injected: 0,
      p0SemanticTotal: 0,
      p0SemanticInjected: 0,
      p0Coverage: 0,
      machineIndexedCount: 0,
      semanticInjectedCount: 0,
      omittedNonP0Ids: [],
    },
    tokens: {
      emittedTotal: 0,
      cardSectionTokens: 0,
      upstreamSliceTokens: 0,
      baselineFullUpstreamTokens: 0,
      baselineFullCardTokens: 0,
      baselineTotalTokens: 0,
      reductionVsFullBundlePct: 0,
      cardOnlyReductionPct: 0,
      machineRuleInliningSavedTokens: 0,
      semanticBudgetTokens: opts.maxTokens && opts.maxTokens > 0 ? opts.maxTokens : 1200,
      vsPreRefactorRuleContextReductionPct: null,
      vsPreRefactorTotalReductionPct: null,
    },
    preRefactorBaseline: null,
    measurementNote: 'context build 参数校验失败（fail-closed，exit 2）。',
  });
  if (!rawSkill) {
    return badResult(`context build 必须显式提供 --skill <技能名>（支持 ${knownSkills.length} 个已登记技能：${knownSkills.join('、')}），不再默认不存在的 sdlc-coding`, '');
  }
  const skill = LEGACY_SKILL_ALIASES[rawSkill] || rawSkill;
  if (!knownSkills.includes(skill)) {
    return badResult(`未知 skill：${rawSkill}（不在已登记的 ${knownSkills.length} 个技能内：${knownSkills.join('、')}；兼容别名：${Object.keys(LEGACY_SKILL_ALIASES).join('、')}）`, skill);
  }
  // Role authorization is checked BEFORE any output or lease write (zero disk writes on denial).
  const auth = authorizeSkillStart({
    repoRoot, skill, role: opts.role, actor: opts.actor, output: opts.output, allowLegacyNoRole: opts.allowLegacyNoRole,
  });
  if (!auth.ok) {
    return { ...badResult(`${auth.rule_id || 'ROLE-UNAUTHORIZED'}: ${auth.message}`, skill, 1), ...({ rule_id: auth.rule_id } as any) };
  }
  const lease = issueRunLease({ repoRoot, auth, skill, feature: opts.feature, task: opts.task });
  const tags = (opts.tags || []).map((t) => t.trim()).filter(Boolean);

  const machineRuleMap = new Map<string, any>();
  for (const r of (RULES_CONTRACT as any).rules || []) machineRuleMap.set(r.id, r);

  // Filter applicable cards: explicit skill scope is authoritative (tag must never override an explicit skill exclusion).
  // Cards with skills ['*'] apply globally. Tag filtering only narrows non-P0 cards when caller passes --tags.
  const applicable = allCards.filter((c) => {
    if (!skillMatches(c, skill)) return false;
    return cardTagsMatch(c, tags);
  });

  // De-duplicate P0 semantic card ids etc
  const seenIds = new Set<string>();
  const dedupCards: CardItem[] = [];
  for (const c of [...applicable].sort((a, b) => a.id.localeCompare(b.id, 'en'))) {
    if (seenIds.has(c.id)) continue;
    seenIds.add(c.id);
    dedupCards.push(c);
  }

  const p0Cards = dedupCards.filter(isP0Card);
  const nonP0Cards = dedupCards.filter((c) => !isP0Card(c));

  const renderMachineIndexLine = (c: CardItem): string => {
    const rules = (c.enforceable_by && c.enforceable_by.length ? c.enforceable_by : (c.rule_ids || []));
    const label = rules.map((rid) => `\`${rid}\``).join('、');
    const brief = (c.summary || c.statement).replace(/\s+/g, ' ').slice(0, 20);
    return `- ${label}：${brief}`;
  };

  const renderSemanticCardFull = (c: CardItem): string => {
    const parts = [`### ${c.id}（${c.severity}）`, `- 规则：${c.statement}`];
    if (c.bad && c.good) {
      parts.push(`- 反例：${c.bad.replace(/\s+/g, ' ').slice(0, 200)}`);
      parts.push(`- 正例：${c.good.replace(/\s+/g, ' ').slice(0, 200)}`);
    }
    if (c.why) parts.push(`- 依据：${c.why.replace(/\s+/g, ' ').slice(0, 160)}`);
    return parts.join('\n');
  };

  // Card-only baseline: full markdown of all applicable cards (machine + semantic)
  const renderFullCardText = (c: CardItem): string => {
    return [c.statement, c.why || '', c.bad || '', c.good || ''].filter(Boolean).join('\n');
  };
  const baselineFullCardTokens = dedupCards.reduce((acc, c) => acc + estimateTokens(renderFullCardText(c)), 0);
  const machineFullTokens = dedupCards.filter((c) => (c.enforceable_by || []).length > 0).reduce((acc, c) => acc + estimateTokens(renderFullCardText(c)), 0);

  // Build card sections:
  // 1) Machine cards -> compact 1-line index only (deduplicated by statement/rule group? Keep card id + rule ids unique)
  const machineCards = dedupCards.filter((c) => (c.enforceable_by || []).length > 0 && c.kind !== 'semantic');
  const semanticP0 = p0Cards.filter((c) => !((c.enforceable_by || []).length > 0 && c.kind !== 'semantic'));
  const semanticNonP0 = nonP0Cards.filter((c) => !((c.enforceable_by || []).length > 0 && c.kind !== 'semantic'));

  const machineIndexLines: string[] = [];
  const seenRuleLine = new Set<string>();
  const machineCardLine = new Map<string, string>();
  for (const c of machineCards.sort((a, b) => a.id.localeCompare(b.id, 'en'))) {
    const line = renderMachineIndexLine(c);
    machineCardLine.set(c.id, line);
    if (seenRuleLine.has(line)) continue;
    seenRuleLine.add(line);
    machineIndexLines.push(line);
  }
  const machineP0Cards = p0Cards.filter((c) => (c.enforceable_by || []).length > 0 && c.kind !== 'semantic');
  const machineP0Injected = machineP0Cards.filter((c) => {
    const line = machineCardLine.get(c.id);
    return Boolean(line && seenRuleLine.has(line));
  }).length;

  const p0Lines = semanticP0.map(renderSemanticCardFull);
  const p0Injected = p0Lines.length + machineP0Injected;
  const p0Coverage = p0Cards.length > 0 ? Number((p0Injected / p0Cards.length).toFixed(4)) : 1;
  const p0CardTokens = p0Lines.reduce((a, t) => a + estimateTokens(t), 0);
  const budget = opts.maxTokens && opts.maxTokens > 0 ? opts.maxTokens : 1200;

  // Relevance-scored retrieval for non-P0 semantic cards:
  // explicit skill match >> tag overlap >> type match >> narrower card scope (more specific beats generic) >> severity >> id
  const scoreNonP0 = (c: CardItem): number => {
    const sk = c.skills || [];
    let score = sk.includes(skill) ? 100 : (sk.includes('*') ? 20 : 0);
    const ct = c.tags || [];
    for (const t of tags) if (ct.includes(t)) score += 30;
    score -= Math.min(sk.length, 16); // narrower applicability = more specific to this task
    score += (9 - (SEVERITY_RANK[c.severity] ?? 9)) * 5;
    return score;
  };
  const omittedNonP0Ids: string[] = [];
  const nonP0Lines: string[] = [];
  let usedSemanticTokens = p0CardTokens;
  for (const c of semanticNonP0.sort((a, b) => scoreNonP0(b) - scoreNonP0(a) || (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) || a.id.localeCompare(b.id, 'en'))) {
    const txt = renderSemanticCardFull(c);
    const tk = estimateTokens(txt);
    if (usedSemanticTokens + tk > budget) {
      omittedNonP0Ids.push(c.id);
    } else {
      nonP0Lines.push(txt);
      usedSemanticTokens += tk;
    }
  }

  // Upstream slices when --feature or --task provided
  let upstreamSliceMd = '';
  let baselineFullUpstreamTokens = 0;
  if (opts.feature || opts.task) {
    const ctx = buildRepoContext({ repoRoot });
    let focusDoc: Doc | undefined;
    if (opts.feature) {
      focusDoc = (ctx.docsByCode.get(opts.feature) || []).find((d) => d.type === 'FEAT');
      if (!focusDoc) {
        return badResult(`指定的特性文档不存在或类型不是 FEAT：${opts.feature}（--feature 需为仓库内已存在 FEAT 编号，拒绝空上下文假成功）`, skill);
      }
    }
    let taskDoc: Doc | undefined;
    if (opts.task) {
      taskDoc = (ctx.docsByCode.get(opts.task) || []).find((d) => d.type === 'TASK');
      if (!taskDoc) {
        return badResult(`指定的任务包不存在或类型不是 TASK：${opts.task}（--task 需为仓库内已存在 TASK 编号，拒绝空上下文假成功）`, skill);
      }
    }
    if (!focusDoc && taskDoc) {
      const featIds = String(taskDoc.fields['所属特性'] || '').match(/FEAT-[A-Z0-9-]+/g) || [];
      if (featIds.length) focusDoc = (ctx.docsByCode.get(featIds[0]!) || []).find((d) => d.type === 'FEAT');
    }

    const upstreamDocs: Doc[] = [];
    const visited = new Set<string>();
    const queue: Doc[] = [];
    if (focusDoc) queue.push(focusDoc);
    else if (opts.task) {
      const tDocs = (ctx.docsByCode.get(opts.task) || []).filter((d) => d.type === 'TASK');
      queue.push(...tDocs);
    }
    for (const d of queue) baselineFullUpstreamTokens += estimateTokens(d.raw);
    while (queue.length) {
      const cur = queue.shift()!;
      const ups = computeDirectUpstreamDocs(cur, ctx);
      for (const u of ups) {
        const key = u.code || u.absPath;
        if (visited.has(key) || u.status === 'deprecated') continue;
        visited.add(key);
        upstreamDocs.push(u);
        baselineFullUpstreamTokens += estimateTokens(u.raw);
        queue.push(u);
      }
    }
    upstreamDocs.sort((a, b) => (a.code || a.relPath).localeCompare(b.code || b.relPath, 'en'));

    const sliceParts: string[] = [];
    sliceParts.push('## 上游文档切片上下文（按依赖闭包裁剪，非全文拼接）');
    sliceParts.push(`> 上游文档共 ${upstreamDocs.length} 份；此处仅注入关键规则节（PRD/MOD 业务规则与角色边界、FEAT 功能/规则/验收表引用摘要），全文按需经 docpack 受控追读，禁止把未读章节当已读事实。`);
    if (focusDoc) {
      sliceParts.push(`### 当前焦点特性：${focusDoc.code}（状态=${focusDoc.status || '未知'}，版本=${focusDoc.version || '—'}）`);
      for (const sec of focusDoc.h2) {
        if (!/^(4\.|5\.|6\.)/.test(sec.title)) continue;
        sliceParts.push(`#### ${focusDoc.code} ${sec.title}\n${sec.inner.trim()}`);
      }
    }
    for (const u of upstreamDocs) {
      const brief: string[] = [`### 上游 ${u.code || u.relPath}（${u.type}，状态=${u.status || '未知'}，版本=${u.version || '—'}）`];
      const keySections = u.h2.filter((s) => {
        if (u.type === 'PRD' || u.type === 'MOD') return /(角色|权限|业务规则|功能需求清单|数据边界|异常与边界)/.test(s.title);
        if (u.type === 'TD') return /(架构|接口|数据模型|安全)/.test(s.title) && !/汇总/.test(s.title);
        return false;
      }).slice(0, 3);
      if (keySections.length) {
        for (const s of keySections) {
          // Cap each upstream section at ~1600 chars to keep slice compact & bounded
          const bodyTxt = s.inner.trim();
          const clipped = bodyTxt.length > 1600 ? bodyTxt.slice(0, 1600) + '\n（本节选录至此；完整规则须经 docpack verify 校验后受控追读）' : bodyTxt;
          brief.push(`#### ${s.title}\n${clipped}`);
        }
      } else {
        brief.push(`- 核心章节索引：${u.h2Titles.slice(0, 12).join('、')}`);
        brief.push(`- 上游路径：${u.relPath}（需要完整条款时先运行 docpack 校验哈希再阅读对应小节）`);
      }
      sliceParts.push(brief.join('\n'));
    }
    upstreamSliceMd = sliceParts.join('\n\n');
  }

  const mdParts: string[] = [];
  mdParts.push(`# SDLC 任务上下文（skill=${skill}${opts.feature ? ` feature=${opts.feature}` : ''}${opts.task ? ` task=${opts.task}` : ''} role=${auth.role || 'legacy'} actor=${auth.actor?.name || 'legacy'} run=${lease?.run_id || 'legacy'}）`);
  mdParts.push('> 生成方：sdlc-gate context build。机器可检规则不重复注入长正文，只给规则 ID 索引（门禁强制执行）；语义规则给出正反例；P0 规则强制 100% 覆盖。');
  if (lease) mdParts.push(`> Run Lease：${lease.run_id}（${lease.role}，${lease.skill}，到期 ${lease.expires_at}，policy_sha256=${lease.policy_sha256.slice(0, 12)}…）；换角色必须新建 run，禁止复用本租约越权执行其他 skill。`);
  mdParts.push(`## 一、机器门禁规则索引（${machineIndexLines.length} 条索引，由 sdlc-gate 强制校验）`);
  mdParts.push(machineIndexLines.length ? machineIndexLines.join('\n') : '- 无匹配的机器规则索引');
  mdParts.push(`## 二、P0 规则覆盖：语义 P0 全量注入 ${p0Lines.length}/${semanticP0.length}，机器 P0 索引注入 ${machineP0Injected}/${machineP0Cards.length}（P0 覆盖率 ${(p0Coverage * 100).toFixed(1)}%）`);
  mdParts.push(p0Lines.length ? p0Lines.join('\n\n') : '- 本技能范围内无额外 P0 语义卡片');
  mdParts.push(`## 三、非 P0 语义规则与边界正反例（已注入 ${nonP0Lines.length} 条${omittedNonP0Ids.length ? `，预算裁剪 ${omittedNonP0Ids.length} 条非 P0` : ''}）`);
  mdParts.push(nonP0Lines.length ? nonP0Lines.join('\n\n') : '- 无');
  if (upstreamSliceMd) mdParts.push(upstreamSliceMd);

  const markdown = mdParts.join('\n\n') + '\n';
  const cardSectionText = [
    '## 一、机器门禁规则索引',
    machineIndexLines.join('\n'),
    '## 二、P0 语义规则',
    p0Lines.join('\n'),
    '## 三、非 P0 语义规则',
    nonP0Lines.join('\n'),
  ].join('\n');

  const cardSectionTokens = estimateTokens(cardSectionText);
  const upstreamSliceTokens = estimateTokens(upstreamSliceMd);
  const emittedTotal = estimateTokens(markdown);
  const baselineTotal = baselineFullUpstreamTokens + baselineFullCardTokens;
  const sb = bundleAny.skillBaselines && bundleAny.skillBaselines[skill] ? bundleAny.skillBaselines[skill] : null;
  const preRefactorBaseline = sb ? {
    commit: sb.preRefactorCommit,
    skillMdTokens: sb.skillMdTokens,
    referencesTokens: sb.referencesTokens,
    standardsTokens: sb.standardsTokens,
    totalRuleBaselineTokens: sb.totalRuleBaselineTokens,
  } : null;
  const vsPreRefactorRuleContextReductionPct = preRefactorBaseline && preRefactorBaseline.totalRuleBaselineTokens > 0
    ? Number((((preRefactorBaseline.totalRuleBaselineTokens - cardSectionTokens) / preRefactorBaseline.totalRuleBaselineTokens) * 100).toFixed(2))
    : null;
  const oldTotalWithUpstream = preRefactorBaseline ? preRefactorBaseline.totalRuleBaselineTokens + baselineFullUpstreamTokens : 0;
  const vsPreRefactorTotalReductionPct = preRefactorBaseline && oldTotalWithUpstream > 0
    ? Number((((oldTotalWithUpstream - emittedTotal) / oldTotalWithUpstream) * 100).toFixed(2))
    : null;

  return {
    ok: true,
    command: 'context build',
    skill,
    feature: opts.feature || null,
    tags,
    role: auth.role || undefined,
    actor: auth.actor ? { id: auth.actor.id, name: auth.actor.name } : null,
    lease,
    markdown,
    cards: {
      totalInRegistry: allCards.length,
      applicableCount: dedupCards.length,
      p0Total: p0Cards.length,
      p0Injected,
      p0SemanticTotal: semanticP0.length,
      p0SemanticInjected: p0Lines.length,
      p0Coverage,
      machineIndexedCount: machineIndexLines.length,
      semanticInjectedCount: p0Lines.length + nonP0Lines.length,
      omittedNonP0Ids,
    },
    tokens: {
      emittedTotal,
      cardSectionTokens,
      upstreamSliceTokens,
      baselineFullUpstreamTokens,
      baselineFullCardTokens,
      baselineTotalTokens: baselineTotal,
      reductionVsFullBundlePct: baselineTotal > 0 ? Math.round(((baselineTotal - emittedTotal) / baselineTotal) * 10000) / 100 : 0,
      cardOnlyReductionPct: baselineFullCardTokens > 0 ? Math.round(((baselineFullCardTokens - cardSectionTokens) / baselineFullCardTokens) * 10000) / 100 : 0,
      machineRuleInliningSavedTokens: Math.max(0, machineFullTokens - estimateTokens(machineIndexLines.join('\n'))),
      semanticBudgetTokens: budget,
      vsPreRefactorRuleContextReductionPct,
      vsPreRefactorTotalReductionPct,
    },
    preRefactorBaseline,
    measurementNote: 'token 为确定性启发式估算（CJK 1 token/字、非 CJK 非空白 3.8 字符/token）。口径1（相对整改前真实上下文）：preRefactorBaseline 取自钉死提交 3ac21c2 各技能真实 SKILL.md + references/*.md + 显式引用 docs/standards/*.md（不含跨技能引用与旧自评散文实际触发的额外读取，属保守低估），vsPreRefactorRuleContextReductionPct 比较纯规则上下文（cardSectionTokens vs 旧规则上下文基线），vsPreRefactorTotalReductionPct 比较含上游闭包（旧读全文、新读切片+卡片）总上下文。口径2（纯卡片内部压缩）：cardOnlyReductionPct = 卡片索引+预算装配相对同一组适用卡片全文渲染的压缩率（P0 永不裁剪）。',
  };
}
