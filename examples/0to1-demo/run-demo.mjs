#!/usr/bin/env node
/**
 * 工具无关的 sdlc-skills 0→1 能力演示（不调用任何特定 Agent 工具）。
 * 只在系统临时目录创建沙箱，演示结束后自动清理。
 */
import fs from 'node:fs';
import path from 'node:path';
import { initKitSandbox, writeFileEnsured, runCli, LIB } from '../../tools/gate/test/helpers/fixtures.mjs';

const root = initKitSandbox({ prefix: 'sdlc-demo-0to1-' });
const out = [];
const step = (title, detail) => { out.push(`\n## ${title}\n${detail}`); };

// 1) 角色启动边界：R1 可启动需求技能，R1 启动实现技能被拒绝
const okStart = LIB.authorizeSkillStart({ repoRoot: root, skill: 'sdlc-to-requirements', role: 'R1' });
const deniedStart = LIB.authorizeSkillStart({ repoRoot: root, skill: 'sdlc-implement', role: 'R1' });
step('1. 角色仅执行对应 skill 启动任务', `- R1 启动 sdlc-to-requirements：${okStart.ok ? 'ALLOW' : 'DENY ' + okStart.rule_id}\n- R1 启动 sdlc-implement：${deniedStart.ok ? 'ALLOW' : 'DENY ' + deniedStart.rule_id + ' — ' + deniedStart.message}`);

// 2) 独立评审编排能力探测（无 runner 时 stop-and-prompt，不擅自派发）
const cap = runCli(root, ['runners', 'capability']);
step('2. 评审派发能力探测（工具无关）', `- 默认 runner 能力：${cap.json?.mode || cap.json?.dispatch_mode || cap.json?.default_mode || '(无已验证自动派发 runner)'}\n- 规则：支持子 Agent 派发才自动评审，否则停下输出评审 prompt 交人类派发，主 Agent 整改后人类终审`);

// 3) 语义 converge：任务声明完成但实现含 TODO 且缺测试 → 输出缺口 + append-only 修复任务
const taskRel = 'docs/tasks/TASK-DEMO-01-checkout.md';
writeFileEnsured(path.join(root, taskRel), [
  '---', 'code: TASK-DEMO-01', 'status: draft', 'template_version: v2.1', 'title: 结算金额校验（演示）', 'write_scope:', '  - "src/**"', '  - "tests/**"', '---', '',
  '# 结算金额校验（演示）', '',
  '## 完成判据', '', '- [x] 金额以最小货币单位（分）BIGINT 存储', '- [ ] 金额溢出校验并补充自动化测试', '',
].join('\n'));
writeFileEnsured(path.join(root, 'src/checkout.ts'), 'export function pay(amount: number) {\n  // TODO: 溢出校验尚未实现\n  return amount;\n}\n');
const conv = runCli(root, ['converge', '--file', taskRel, '--files', 'src/checkout.ts']);
step('3. 语义收敛审计（missing/partial/contradicts/unrequested）', `- ok=${conv.json?.ok} 缺口数=${conv.json?.gap_count}\n- 缺口类别：${(conv.json?.gaps || []).map(g => `${g.class}:${g.item}`).join('；')}\n- 自动生成的 append-only 修复任务：${(conv.json?.repair_tasks || []).join(', ')}`);

// 4) 返工指标：事件流折叠，无基线时不宣称 100×
const now = new Date().toISOString();
LIB.appendReworkEvent({ repoRoot: root, event: { handoff_id: 'HO-DEMO-1', outcome: 'accepted', created_at: now } });
LIB.appendReworkEvent({ repoRoot: root, event: { handoff_id: 'HO-DEMO-1', outcome: 'reworked', rework_reason_code: 'missing_test', created_at: now, phase: 'G5', role: 'R6' } });
const rework = LIB.computeReworkMetrics({ repoRoot: root });
step('4. 返工率/FPY/LPH 指标口径', `- H=${rework.observed?.H} W=${rework.observed?.W} R_post=${rework.observed?.R_post} FPY=${rework.observed?.FPY} LPH=${rework.observed?.LPH}\n- 100× 宣称：${rework.claim_status || 'not_supported（缺少冻结基线或样本不足）'}`);

// 5) v3 迁移就绪预演：只读、不写盘
const mig = runCli(root, ['migrate', '--to', 'v3', '--dry-run']);
step('5. v3 迁移就绪预演（只读）', `- dryRun=${mig.json?.dryRun} target=${mig.json?.targetVersion} executable=${mig.json?.v3Readiness?.executable}\n- 备份命令：${mig.json?.v3Readiness?.backupCommand}\n- 回滚步骤数：${(mig.json?.v3Readiness?.rollbackSteps || []).length}`);

console.log('# sdlc-skills 0→1 工具无关演示结果\n' + out.join('\n'));
const failed = !okStart.ok || deniedStart.ok || !conv.json || conv.json.ok || !conv.json.repair_tasks?.length || !rework.observed || rework.observed.H !== 1 || rework.observed.W !== 1 || mig.json?.v3Readiness?.executable !== false;
if (failed) { console.error('\n[DEMO FAILED] 演示断言未通过'); process.exit(1); }
console.log('\n[DEMO PASS] 角色隔离、评审编排、语义收敛、返工指标与 v3 迁移预演全部符合预期。');