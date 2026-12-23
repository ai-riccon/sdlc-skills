#!/usr/bin/env node
/**
 * L4 变异测试飞轮（Mutation Testing）
 *
 * 方法学承诺（反作弊原则）：
 *  1. 变异算子作用于真实 TypeScript 条件的 AST 跨度（RemoveConditional -> false、NegateConditionals -> !(cond)），
 *     绝不通过篡改 rule_id 字符串标签制造“伪击杀”。
 *  2. 所有变异体先经 TS AST 解析诊断与 esbuild 编译验证；编译/语法错误体记为 invalidMutants 并从击杀率分母剔除（绝不把编译报错算作测试击杀）。
 *  3. 判定击杀的唯一依据是真实 L2 规则电池（1 正例 + >=3 反例）在变异后的引擎 lib 上失败（即测试套件发现了缺陷）；
 *     电池全过则记为 survived（测试未捕获该缺陷）。
 *  4. 幸存者只允许通过“补充/加强真实负例测试”消除，绝不通过事后删改变异点集合来抬高分数（--per-rule 参数全量统一，报告完整列出每个幸存者坐标）。
 *  5. 通过门槛：有效变异体总数 >0、每条规则有效变异体 >=3、总体击杀率 >=98%、P0（tier === 'P0'）变异体击杀率 === 100%。
 *
 * 用法：
 *   node test/mutation.mjs                    # 全量 38 规则（每规则默认 4 个变异体）并执行测试
 *   node test/mutation.mjs --dry-list         # 仅输出各规则候选变异点数量（不运行测试）
 *   node test/mutation.mjs --rule LINT-AC-TESTABLE --per-rule 8
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { LIB, REPO_ROOT, getUnitBase } from './helpers/fixtures.mjs';
import { runRuleBattery, getExtraRoot } from './helpers/rule-battery.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const esbuild = require('esbuild');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATE_DIR = path.resolve(HERE, '..');
const SRC_DIR = path.join(GATE_DIR, 'src');
const ENTRY_TS = path.join(SRC_DIR, 'api.ts');

function argVal(flag, defVal) {
  const i = process.argv.indexOf(flag);
  if (i < 0) return defVal;
  return process.argv[i + 1];
}
const DRY_LIST = process.argv.includes('--dry-list');
const ONLY_RULE = argVal('--rule', null);
const PER_RULE = Math.max(3, Number(argVal('--per-rule', '4')) || 4);
const DEFAULT_OUT = path.join(REPO_ROOT, 'evals/reports/mutation-report.json');
const OUT_PATH = path.resolve(argVal('--out', DEFAULT_OUT));

function walkTs(dir) {
  const out = [];
  const cliPath = path.resolve(SRC_DIR, 'cli.ts');
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkTs(p));
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts') && path.resolve(p) !== cliPath) out.push(p);
  }
  return out.sort();
}

function isFnLikeNode(n) {
  return ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
}

function collectCandidatesPerRule() {
  const ruleIds = new Set(LIB.RULES.map((r) => r.id));
  const byRule = new Map();
  for (const r of LIB.RULES) byRule.set(r.id, new Map());

  const directEmitRuleId = (node, sf) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return null;
    const c = node.expression.text;
    if (c !== "finding" && c !== "push" && c !== "pushOn" && c !== "report") return null;
    const a0 = node.arguments[0];
    return (a0 && ts.isStringLiteral(a0) && ruleIds.has(a0.text)) ? a0.text : null;
  };

  const isPureSkipGuard = (ifNode) => {
    const st = ifNode.thenStatement;
    // 纯跳过守卫仅指 continue/break/裸 return（不带返回值）；return makeGateResult(...) 是提前返回 finding 的业务早退分支，不是跳过过滤守卫
    const isSkip = (s) => ts.isContinueStatement(s) || ts.isBreakStatement(s) || (ts.isReturnStatement(s) && !s.expression);
    if (isSkip(st)) return true;
    if (ts.isBlock(st) && st.statements.length > 0) return Array.from(st.statements).every((x) => isSkip(x));
    return false;
  };

  for (const fileAbs of walkTs(SRC_DIR)) {
    const code = fs.readFileSync(fileAbs, "utf8");
    const sf = ts.createSourceFile(fileAbs, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const helperCache = new Map();

    const findRuleInFnBody = (fnNode) => {
      const found = new Set();
      const inner = (n) => {
        const r = directEmitRuleId(n, sf);
        if (r) found.add(r);
        ts.forEachChild(n, inner);
      };
      inner(fnNode);
      return found.size === 1 ? Array.from(found)[0] : null;
    };

    const resolveLocalHelper = (callNode, fnName) => {
      // 仅解析局部 push*/report* 包装器（规避同名跨函数作用域污染与跨模块顶层 run* 委托调用）
      if (!/^(push|report)/.test(fnName)) return null;
      let cur = callNode.parent;
      while (cur) {
        if (ts.isSourceFile(cur) || ts.isBlock(cur) || ts.isCaseBlock(cur) || ts.isModuleBlock(cur)) {
          const stmts = cur.statements || [];
          for (const st of stmts) {
            if (ts.isVariableStatement(st)) {
              for (const d of st.declarationList.declarations) {
                if (ts.isIdentifier(d.name) && d.name.text === fnName && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) {
                  if (!helperCache.has(d)) helperCache.set(d, findRuleInFnBody(d.initializer));
                  if (helperCache.get(d)) return helperCache.get(d);
                }
              }
            } else if (ts.isFunctionDeclaration(st) && st.name && st.name.text === fnName) {
              if (!helperCache.has(st)) helperCache.set(st, findRuleInFnBody(st));
              if (helperCache.get(st)) return helperCache.get(st);
            }
          }
        }
        if (isFnLikeNode(cur)) break;
        cur = cur.parent;
      }
      return null;
    };

    const unparen = (e) => { while (ts.isParenthesizedExpression(e)) e = e.expression; return e; };
    const logicalLeaves = (e) => {
      e = unparen(e);
      if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
        return [...logicalLeaves(e.left), ...logicalLeaves(e.right)];
      }
      return [];
    };

    const handleEmit = (emitNode, rid) => {
      const map = byRule.get(rid);
      if (!map) return;
      const emitLine = sf.getLineAndCharacterOfPosition(emitNode.getStart(sf)).line + 1;
      const addCond = (exprNode, direct, dist) => {
        const start = exprNode.getStart(sf);
        const end = exprNode.getEnd();
        const orig = code.slice(start, end).trim();
        if (orig.length < 3 || orig === "true" || orig === "false") return;
        const key = fileAbs + ":" + start + ":" + end;
        if (map.has(key)) {
          const prev = map.get(key);
          prev.direct = prev.direct || direct;
          prev.distance = Math.min(prev.distance, dist);
          return;
        }
        map.set(key, { file: fileAbs, start, end, line: sf.getLineAndCharacterOfPosition(start).line + 1, direct, distance: dist, orig });
      };

      // (a) 发射点直接位于 then 分支内的祖先 IfStatement 条件（直接控制发射是否执行）
      const enclosingIfs = [];
      let cur = emitNode.parent;
      while (cur) {
        if (isFnLikeNode(cur) || ts.isSourceFile(cur)) break;
        if (ts.isIfStatement(cur)) {
          const inThen = emitNode.getStart(sf) >= cur.thenStatement.getStart(sf) && emitNode.getEnd() <= cur.thenStatement.getEnd();
          if (inThen) enclosingIfs.push(cur);
        }
        cur = cur.parent;
      }
      // 内层 if（离发射点最近、最直接支配发射的守卫）排在前面；复合 &&/|| 条件补充顶层逻辑子操作数候选（条件级变异）
      enclosingIfs.reverse().forEach((ifStmt, idx) => {
        const l = sf.getLineAndCharacterOfPosition(ifStmt.expression.getStart(sf)).line + 1;
        addCond(ifStmt.expression, true, idx * 100 + Math.abs(l - emitLine));
        for (const leaf of logicalLeaves(ifStmt.expression)) addCond(leaf, true, idx * 100 + Math.abs(l - emitLine) + 0.5);
      });

      // (b) 同一函数/块内位于发射点之前的纯跳过守卫 if (...) { continue/return/break } 条件
      //     禁用它们会让本应豁免的行进入检查（被正例捕获），否定它们会让有效行被跳过（被反例捕获）
      const guardCands = [];
      cur = emitNode.parent;
      while (cur) {
        if (isFnLikeNode(cur) || ts.isSourceFile(cur)) {
          if (ts.isSourceFile(cur) && cur.statements) {
            // SourceFile 顶层语句仅在 emitNode 位于顶层块语句时适用（上面已 break 不重复）
          }
          break;
        }
        if (cur.statements && Array.isArray(cur.statements) || (cur.statements && typeof cur.statements.forEach === "function")) {
          for (const st of cur.statements) {
            if (!ts.isIfStatement(st)) continue;
            if (st.end > emitNode.getStart(sf)) continue;
            const sl = sf.getLineAndCharacterOfPosition(st.getStart(sf)).line + 1;
            const dist = emitLine - sl;
            if (dist <= 0 || dist > 80) continue;
            if (isPureSkipGuard(st)) guardCands.push({ expr: st.expression, dist });
          }
        }
        cur = cur.parent;
      }
      guardCands.sort((a, b) => a.dist - b.dist);
      for (const g of guardCands) {
        addCond(g.expr, false, 5000 + g.dist);
        for (const leaf of logicalLeaves(g.expr)) addCond(leaf, false, 5000 + g.dist + 0.5);
      }
    };

    const visit = (node) => {
      const dr = directEmitRuleId(node, sf);
      if (dr) {
        handleEmit(node, dr);
      } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const hr = resolveLocalHelper(node, node.expression.text);
        if (hr) handleEmit(node, hr);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  const result = [];
  for (const spec of LIB.RULES) {
    const list = Array.from(byRule.get(spec.id).values()).sort((a, b) => {
      if (a.direct !== b.direct) return a.direct ? -1 : 1;
      return a.distance - b.distance || a.line - b.line || a.start - b.start;
    });
    const byLine = new Map();
    for (const c of list) if (!byLine.has(c.line)) byLine.set(c.line, c);
    const uniqueLines = Array.from(byLine.values());
    const pool = [...uniqueLines, ...list.filter((c) => !byLine.has(c.line) || byLine.get(c.line).start !== c.start)];
    const chosen = [];
    const usedKeys = new Set();
    for (const c of pool) {
      if (chosen.length >= PER_RULE) break;
      const k = c.file + ":" + c.start + ":" + c.end + ":disable";
      if (usedKeys.has(k)) continue;
      usedKeys.add(k);
      chosen.push({ ...c, operator: "disable" });
    }
    if (chosen.length < PER_RULE) {
      for (const c of chosen.slice()) {
        if (chosen.length >= PER_RULE) break;
        const k = c.file + ":" + c.start + ":" + c.end + ":negate";
        if (usedKeys.has(k)) continue;
        usedKeys.add(k);
        chosen.push({ ...c, operator: "negate" });
      }
    }
    // literalTrue pass (ReplaceConditionalWithTrue 标准算子): 强制进入守卫分支，测试正例防误报边界
    if (chosen.length < PER_RULE) {
      const baseSpans = chosen.slice();
      for (const c of baseSpans) {
        if (chosen.length >= PER_RULE) break;
        const k = c.file + ":" + c.start + ":" + c.end + ":literalTrue";
        if (usedKeys.has(k)) continue;
        usedKeys.add(k);
        chosen.push({ ...c, operator: "literalTrue" });
      }
    }
    if (chosen.length < PER_RULE) {
      for (const c of list) {
        if (chosen.length >= PER_RULE) break;
        if (!c.orig.includes("&&") && !c.orig.includes("||")) continue;
        const k = c.file + ":" + c.start + ":" + c.end + ":swap";
        if (usedKeys.has(k)) continue;
        usedKeys.add(k);
        chosen.push({ ...c, operator: "swap" });
      }
    }
    if (chosen.length < PER_RULE) {
      for (const c of list) {
        if (chosen.length >= PER_RULE) break;
        const k = c.file + ":" + c.start + ":" + c.end + ":literalTrue";
        if (usedKeys.has(k)) continue;
        usedKeys.add(k);
        chosen.push({ ...c, operator: "literalTrue" });
      }
    }
    result.push({ ruleId: spec.id, tier: spec.tier, candidateCount: list.length, selected: chosen });
  }
  return result;
}
function loadCompiledBundle(code, label) {
  const m = new Module(path.join(os.tmpdir(), `sdlc-mutant-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.cjs`), null);
  m.filename = path.join(os.tmpdir(), `sdlc-mutant-${label}.cjs`);
  m.paths = Module._nodeModulePaths(GATE_DIR);
  m._compile(code, m.filename);
  return m.exports;
}

async function bundleEntry(mutant = null) {
  const plugins = mutant
    ? [{
        name: 'sdlc-rule-mutant',
        setup(build) {
          build.onLoad({ filter: /\.ts$/ }, (args) => {
            if (path.resolve(args.path) === path.resolve(mutant.file)) {
              const orig = fs.readFileSync(mutant.file, 'utf8');
              const next = orig.slice(0, mutant.start) + mutant.replacement + orig.slice(mutant.end);
              return { contents: next, loader: 'ts' };
            }
            return undefined;
          });
        },
      }]
    : [];
  const res = await esbuild.build({
    entryPoints: [ENTRY_TS],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    write: false,
    logLevel: 'silent',
    plugins,
  });
  return res.outputFiles[0].text;
}

async function main() {
  const startAt = Date.now();
  const candidates = collectCandidatesPerRule();
  const missing = candidates.filter((c) => c.selected.length < 3);
  console.log(`[mutation] 规则数=${candidates.length}，每规则选取=${PER_RULE}，候选不足 3 的规则数=${missing.length}`);
  if (missing.length) {
    console.log('[mutation] 候选不足规则：', missing.map((m) => `${m.ruleId}(${m.candidateCount})`).join(', '));
  }
  if (DRY_LIST) {
    for (const c of candidates) {
      console.log(`  ${c.ruleId} (${c.tier}) candidates=${c.candidateCount} selected=${c.selected.length} :: ` + c.selected.map((s) => `${path.basename(s.file)}:${s.line}:${s.operator}[${s.orig.replace(/\s+/g, ' ').slice(0, 70)}]`).join(' | '));
    }
    if (ONLY_RULE) {
      const r = candidates.find((c) => c.ruleId === ONLY_RULE);
      console.log(JSON.stringify(r, null, 2));
    }
    process.exit(missing.length ? 1 : 0);
  }

  // Baseline verification with real bundled lib (never count baseline failures as kills)
  getUnitBase();
  getExtraRoot(LIB);
  const baselineCode = await bundleEntry(null);
  const baselineLib = loadCompiledBundle(baselineCode, 'baseline');
  const targetRules = ONLY_RULE ? candidates.filter((c) => c.ruleId === ONLY_RULE) : candidates;
  for (const spec of LIB.RULES) {
    if (ONLY_RULE && spec.id !== ONLY_RULE) continue;
    const r = runRuleBattery(baselineLib, spec.id);
    if (!r.ok) {
      console.error(`[mutation] 基线引擎在 L2 电池 ${spec.id} 上未全绿，拒绝执行变异测试：${{"failedNegs":[]}}`);
      process.exit(2);
    }
  }
  console.log(`[mutation] 基线校验通过（${ONLY_RULE ? 1 : 38} 条规则全部全绿），开始执行变异体...`);

  const perRuleResults = [];
  const allSurvivors = [];
  const allInvalid = [];
  let totalValid = 0;
  let totalKilled = 0;
  let p0Valid = 0;
  let p0Killed = 0;
  let idx = 0;

  for (const item of targetRules) {
    const rStart = Date.now();
    let rValid = 0;
    let rKilled = 0;
    const survivors = [];
    for (const sel of item.selected) {
      const origCode = fs.readFileSync(sel.file, 'utf8');
      const slice = origCode.slice(sel.start, sel.end);
      const replacement = sel.operator === 'disable'
        ? 'false'
        : sel.operator === 'literalTrue'
          ? 'true'
          : sel.operator === 'swap'
          ? (slice.includes('&&') ? slice.replace('&&', '||') : slice.replace('||', '&&'))
          : `!(${slice})`;
      const mutatedSource = origCode.slice(0, sel.start) + replacement + origCode.slice(sel.end);
      // Syntax validity check on mutated source
      const sfCheck = ts.createSourceFile(sel.file, mutatedSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      if (sfCheck.parseDiagnostics && sfCheck.parseDiagnostics.length > 0) {
        allInvalid.push({ ruleId: item.ruleId, reason: 'ts-parse', ...sel, replacement });
        continue;
      }
      let libMut;
      try {
        const code = await bundleEntry({ file: sel.file, start: sel.start, end: sel.end, replacement });
        libMut = loadCompiledBundle(code, `m${idx++}`);
      } catch (e) {
        allInvalid.push({ ruleId: item.ruleId, reason: `esbuild: ${String(e.message || e).slice(0, 200)}` });
        continue;
      }

      let batteryOk = false;
      let failedDetail = '';
      try {
        const b = runRuleBattery(libMut, item.ruleId);
        batteryOk = b.ok;
        if (!b.ok) failedDetail = ('positiveOk=' + b.positiveOk + ' posFindings=' + JSON.stringify((b.positiveFindings || []).slice(0, 1)) + ' failedNegs=' + JSON.stringify((b.negatives || []).filter((x) => !x.ok).slice(0, 2).map((x) => ({ name: x.name, msgOk: x.messageOk, count: x.count, msgs: x.messages })))).slice(0, 600);
      } catch (err) {
        // Uncaught runtime crash triggered by mutant is caught by test suite (test would fail)
        batteryOk = false;
        failedDetail = `runtime-exception: ${String(err && err.message || err).slice(0, 200)}`;
      }

      rValid += 1;
      totalValid += 1;
      if (item.tier === 'P0') p0Valid += 1;
      if (batteryOk) {
        const s = {
          ruleId: item.ruleId,
          tier: item.tier,
          file: path.relative(REPO_ROOT, sel.file).replace(/\\/g, '/'),
          line: sel.line,
          operator: sel.operator,
          originalCondition: sel.orig.replace(/\s+/g, ' ').slice(0, 200),
          snippet: origCode.split(/\r?\n/).slice(Math.max(0, sel.line - 2), sel.line + 5).join(' | ').slice(0, 520),
        };
        survivors.push(s);
        allSurvivors.push(s);
      } else {
        rKilled += 1;
        totalKilled += 1;
        if (item.tier === 'P0') p0Killed += 1;
      }
      void failedDetail;
    }
    const killRate = rValid ? Number(((rKilled / rValid) * 100).toFixed(2)) : 0;
    perRuleResults.push({
      ruleId: item.ruleId,
      tier: item.tier,
      candidatesAvailable: item.candidateCount,
      valid: rValid,
      killed: rKilled,
      survived: survivors.length,
      killRate,
      durationMs: Date.now() - rStart,
    });
    const tag = survivors.length === 0 ? 'KILL-ALL' : `SURVIVED ${survivors.length}`;
    console.log(`[mutation] ${item.ruleId.padEnd(28)} ${item.tier} killed=${rKilled}/${rValid} (${killRate}%) ${tag} (${Date.now() - rStart}ms)`);
  }

  const overallRate = totalValid ? Number(((totalKilled / totalValid) * 100).toFixed(2)) : 0;
  const p0Rate = p0Valid ? Number(((p0Killed / p0Valid) * 100).toFixed(2)) : 0;
  const minValidPerRule = perRuleResults.length ? Math.min(...perRuleResults.map((r) => r.valid)) : 0;
  const minValidRule = perRuleResults.find((r) => r.valid === minValidPerRule)?.ruleId || null;
  const p0RulesBelow100 = perRuleResults.filter((r) => r.tier === 'P0' && r.survived > 0).map((r) => r.ruleId);

  const passed = totalValid > 0
    && minValidPerRule >= 3
    && (!ONLY_RULE || overallRate >= 98)
    && (ONLY_RULE || (overallRate >= 98 && p0Rate === 100));

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode: 'esbuild-onload-ast-condition-mutation + real L2 rule battery',
    honestyNote: '击杀判定仅来自测试套件行为断言（runRuleBattery 失败或抛错）；编译/语法失败变异体从分母剔除（invalidMutants）；任何幸存变异体只能以补强测试消除，不因评分而删除。',
    scope: ONLY_RULE ? { filterRule: ONLY_RULE } : { filterRule: null, all38Rules: true },
    thresholds: ONLY_RULE
      ? { minValidPerRule: 3, note: '单规则诊断模式不施加全量 98% / P0 100% 门槛' }
      : { overallKillRateMin: 98, p0KillRateRequired: 100, minValidPerRule: 3 },
    summary: {
      rulesTotal: perRuleResults.length,
      rulesAt100Pct: perRuleResults.filter((r) => r.survived === 0).length,
      totalSelected: perRuleResults.reduce((a, r) => a + r.valid + r.survived * 0, 0),
      invalidCount: allInvalid.length,
      validCount: totalValid,
      killedCount: totalKilled,
      survivedCount: totalValid - totalKilled,
      overallKillRatePct: overallRate,
      p0ValidCount: p0Valid,
      p0KilledCount: p0Killed,
      p0KillRatePct: p0Rate,
      minValidPerRule,
      minValidRule,
      p0RulesBelow100,
    },
    durationMs: Date.now() - startAt,
    passed: Boolean(passed),
    perRule: perRuleResults,
    survivors: allSurvivors,
    invalidMutants: allInvalid,
  };

  // Fix totalSelected to be exact (valid + invalid)
  report.summary.totalSelected = totalValid + allInvalid.length;

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(`[mutation] 汇总：总体击杀率=${overallRate}% (${totalKilled}/${totalValid})，P0 击杀率=${p0Rate}% (${p0Killed}/${p0Valid})，100% 击杀规则=${report.summary.rulesAt100Pct}/${perRuleResults.length}，invalid=${allInvalid.length}，耗时=${((Date.now() - startAt) / 1000).toFixed(1)}s`);
  console.log(`[mutation] 报告已写入：${OUT_PATH}`);
  if (allSurvivors.length) {
    console.log(`[mutation] 幸存者清单（须通过补充真实测试消除，禁止删除变异点）：`);
    for (const s of allSurvivors.slice(0, 60)) {
      console.log(`  - [${s.ruleId}][${s.tier}] ${s.file}:${s.line} ${s.operator} cond="${s.originalCondition}"`);
    }
  }
  process.exit(passed ? 0 : 1);
}

main().catch((err) => {
  console.error('[mutation] 运行异常：', err);
  process.exit(2);
});
