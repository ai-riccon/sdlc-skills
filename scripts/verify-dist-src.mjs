#!/usr/bin/env node
// Verify dist/src.sha256 matches current tools/gate/src/**/*.ts (prevents stale dist/kit bundles).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const packRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gateDir = path.join(packRoot, 'tools', 'gate');
const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
};
const h = crypto.createHash('sha256');
for (const f of walk(path.join(gateDir, 'src')).sort()) {
  h.update(path.relative(gateDir, f).replaceAll('\\', '/'));
  h.update('\0');
  h.update(fs.readFileSync(f));
}
const expected = h.digest('hex');
const stampPath = path.join(gateDir, 'dist', 'src.sha256');
if (!fs.existsSync(stampPath)) {
  console.error('missing tools/gate/dist/src.sha256; run node tools/gate/scripts/build.mjs');
  process.exit(1);
}
const actual = fs.readFileSync(stampPath, 'utf8').trim();
if (actual !== expected) {
  console.error(`dist/src drift: src.sha256=${actual} currentSrc=${expected}; rebuild required`);
  process.exit(1);
}
console.log(`dist-src-ok ${expected.slice(0, 12)}`);