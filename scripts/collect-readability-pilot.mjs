#!/usr/bin/env node
/**
 * 人类可读性试点数据采集/汇总器（不伪造数据）。
 * 输入：JSON 数组，每条 = { doc_id, reader_id, reading_seconds, answers: { q1..q5 }, expected: { q1..q5 } }
 * 用法：node scripts/collect-readability-pilot.mjs <pilot-results.json> [--out <path>]
 * 输出：每份文档读者数、5 问平均正确率、样本量是否达 ≥30 文档/每份 ≥3 人、以及阅读耗时（如提供基线 reading_seconds_baseline）。
 * 未达到门槛时退出码 1，防止把不足样本宣称达标。
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith('--'));
if (!input) { console.error('用法：node scripts/collect-readability-pilot.mjs <pilot-results.json> [--out <path>]'); process.exit(2); }
const outIdx = args.indexOf('--out');
const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
let rows;
try { rows = JSON.parse(fs.readFileSync(path.resolve(input), 'utf8')); } catch (e) { console.error(`读取失败：${e.message}`); process.exit(2); }
if (!Array.isArray(rows)) { console.error('输入必须是 JSON 数组'); process.exit(2); }
const docs = new Map();
let totalAnswers = 0, correct = 0, totalSeconds = 0, baseSeconds = 0, baseN = 0;
const errors = [];
for (const [i, r] of rows.entries()) {
  if (!r.doc_id || !r.reader_id) { errors.push(`第 ${i + 1} 条缺少 doc_id/reader_id`); continue; }
  if (!r.answers || !r.expected) { errors.push(`第 ${i + 1} 条缺少 answers/expected`); continue; }
  if (!docs.has(r.doc_id)) docs.set(r.doc_id, { doc_id: r.doc_id, readers: new Set(), answers: 0, correct: 0 });
  const d = docs.get(r.doc_id);
  d.readers.add(r.reader_id);
  for (const q of ['q1', 'q2', 'q3', 'q4', 'q5']) {
    d.answers++; totalAnswers++;
    if (String(r.answers[q] ?? '').trim() === String(r.expected[q] ?? '').trim() && String(r.expected[q] ?? '').trim() !== '') { d.correct++; correct++; }
  }
  if (Number.isFinite(r.reading_seconds)) totalSeconds += r.reading_seconds;
  if (Number.isFinite(r.reading_seconds_baseline)) { baseSeconds += r.reading_seconds_baseline; baseN++; }
}
const perDoc = [...docs.values()].map((d) => ({ doc_id: d.doc_id, readers: d.readers.size, accuracy: d.answers ? d.correct / d.answers : 0 }));
const accuracy = totalAnswers ? correct / totalAnswers : 0;
const underSampled = perDoc.filter((d) => d.readers < 3);
const reduction = baseN && totalSeconds > 0 ? (baseSeconds - totalSeconds) / baseSeconds : null;
const report = {
  schema_version: 'readability-pilot/v1',
  generated_at: new Date().toISOString(),
  input_rows: rows.length,
  documents: perDoc.length,
  documents_with_ge3_readers: perDoc.length - underSampled.length,
  under_sampled_docs: underSampled,
  question_accuracy: accuracy,
  reading_time_reduction: reduction,
  thresholds: { documents_min: 30, readers_per_document_min: 3, accuracy_min: 0.95, reading_time_reduction_min: 0.3 },
  pass: perDoc.length >= 30 && underSampled.length === 0 && accuracy >= 0.95 && reduction !== null && reduction >= 0.3,
  errors,
};
if (outPath) { fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true }); fs.writeFileSync(path.resolve(outPath), JSON.stringify(report, null, 2) + '\n', 'utf8'); }
console.log(JSON.stringify(report, null, 2));
if (errors.length || !report.pass) process.exit(1);