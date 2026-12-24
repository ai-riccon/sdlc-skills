#!/usr/bin/env node
/**
 * 完整 0→1（G0–G8）全流程沙箱演练入口。
 * 复用仓库 scripts/run-full-flow-sim.mjs（真实 CLI/签发/评审/阶段门/命令门禁），
 * 不调用任何特定 Agent 工具；仅在系统临时目录写入沙箱，不修改仓库文件。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(__dirname, '..', '..', 'scripts', 'run-full-flow-sim.mjs');
const r = spawnSync(process.execPath, [script, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
