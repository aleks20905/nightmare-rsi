#!/usr/bin/env node
// Checked writer for raw_scores records — the front door that makes invalid JSON unwritable
// (retired pain: hand-written raw_scores lost a round's scores). Usage: node scripts/record.mjs [out.json] < record.json
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const fail = (p) => { process.stderr.write(`record rejected: ${p}\n`); process.exit(1); };
const str = (v, p) => (typeof v === 'string' && v.trim() ? v : fail(p));
const num = (v, p) => (typeof v === 'number' && Number.isFinite(v) ? v : fail(p));

let record;
try { record = JSON.parse(readFileSync(0, 'utf8')); } catch (e) { fail(`stdin is not JSON (${e.message})`); }

str(record.evaluator?.hash, 'evaluator.hash must be a non-empty string');
str(record.evaluator?.judgeBrief, 'evaluator.judgeBrief must be a non-empty string');
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const attempts = record.attempts;
const keys = attempts && typeof attempts === 'object' && !Array.isArray(attempts) ? Object.keys(attempts) : [];
if (!keys.length) fail('attempts must be a non-empty object');
for (const k of keys) {
  num(attempts[k]?.combined, `attempts[${k}].combined must be a number`);
  str(attempts[k]?.mechanism, `attempts[${k}].mechanism must be a non-empty string`);
  const tags = attempts[k]?.mechanisms;
  if (tags !== undefined && (!Array.isArray(tags) || !tags.length || !tags.every((t) => typeof t === 'string' && KEBAB.test(t)))) {
    fail(`attempts[${k}].mechanisms must be a non-empty array of kebab-case tags when present`);
  }
}
if (!keys.includes(record.winner)) fail(`winner ${JSON.stringify(record.winner)} must be a key of attempts`);
num(record.budget?.spent, 'budget.spent must be a number');
num(record.budget?.saved, 'budget.saved must be a number');
if (record.budget?.probe !== undefined && (typeof record.budget.probe !== 'string' || !record.budget.probe.trim())) {
  fail('budget.probe must be a non-empty string when present'); // probe tag: this round ran past the policy to extend the replay envelope
}

const out = process.argv[2] ?? '.dream/history/raw_scores.json';
const tmp = `${out}.tmp`; // same directory, so the rename is atomic on one filesystem
writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n');
renameSync(tmp, out);
console.log(`recorded ${keys.length} attempts -> ${out}`);
