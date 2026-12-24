#!/usr/bin/env node
// Verify tracked tools/gate/src.sha256 (and dist/src.sha256 when present) matches current tools/gate/src/**/*.ts,
// and that rebuilt dist bundles are byte-identical to the shipped kit copies. Offline-verifiable build evidence.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const packRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gateDir = path.join(packRoot, 'tools', 'gate');
const kitScripts = path.join(packRoot, 'sdlc-install', 'assets', 'kit', 'docs', '00-governance', 'scripts');
const jsonMode = process.argv.includes('--json');
const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
};
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const h = crypto.createHash('sha256');
for (const f of walk(path.join(gateDir, 'src')).sort()) {
  h.update(path.relative(gateDir, f).replaceAll('\\', '/'));
  h.update('\0');
  h.update(fs.readFileSync(f));
}
const expected = h.digest('hex');
const failures = [];
const trackedPath = path.join(gateDir, 'src.sha256');
if (!fs.existsSync(trackedPath)) failures.push('missing tracked tools/gate/src.sha256 (run node tools/gate/scripts/build.mjs)');
else {
  const tracked = fs.readFileSync(trackedPath, 'utf8').trim();
  if (tracked !== expected) failures.push(`tracked src.sha256=${tracked} currentSrc=${expected}; rebuild required`);
}
const distStampPath = path.join(gateDir, 'dist', 'src.sha256');
let distStamp = null;
if (fs.existsSync(distStampPath)) {
  distStamp = fs.readFileSync(distStampPath, 'utf8').trim();
  if (distStamp !== expected) failures.push(`dist/src.sha256=${distStamp} currentSrc=${expected}; rebuild required`);
}
const bundleComparisons = [];
for (const name of ['sdlc-gate.cjs', 'sdlc-context.cjs']) {
  const distFile = path.join(gateDir, 'dist', name);
  const kitFile = path.join(kitScripts, name);
  if (!fs.existsSync(distFile) || !fs.existsSync(kitFile)) continue;
  const distSha = sha256File(distFile);
  const kitSha = sha256File(kitFile);
  bundleComparisons.push({ file: name, dist_sha256: distSha, kit_sha256: kitSha, equal: distSha === kitSha });
  if (distSha !== kitSha) failures.push(`${name}: dist sha256=${distSha} != kit sha256=${kitSha}`);
}
const ok = failures.length === 0;
if (jsonMode) {
  process.stdout.write(JSON.stringify({ ok, src_sha256: expected, tracked_src_sha256: fs.existsSync(trackedPath) ? fs.readFileSync(trackedPath, 'utf8').trim() : null, dist_src_sha256: distStamp, bundles: bundleComparisons, failures }, null, 2) + '\n');
} else if (ok) {
  console.log(`dist-src-ok ${expected.slice(0, 12)} tracked=${expected.slice(0, 12)} dist=${(distStamp || '(not built)').slice(0, 12)} bundles=${bundleComparisons.map(b => `${b.file}:${b.dist_sha256.slice(0, 12)}=${b.kit_sha256.slice(0, 12)}`).join(',')}`);
} else {
  for (const f of failures) console.error(f);
}
process.exit(ok ? 0 : 1);
