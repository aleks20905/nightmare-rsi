import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const node = process.execPath;
const write = (input, out) => execFileSync(node, [path.join(root, '..', 'scripts/record.mjs'), out], { input, encoding: 'utf8' });

const valid = {
  evaluator: { hash: 'iter002-eval', judgeBrief: 'gate then judge, 0-9 rubric' },
  attempts: {
    a0: { combined: 7.1, mechanism: 'record-writer-guard', parent: null },
    a1: { combined: 5.4, mechanism: 'fixture-lab', parent: 'a0' },
  },
  winner: 'a0',
  budget: { spent: 12, saved: 3 },
};

test('a valid record round-trips through the writer and replays', () => {
  const dream = path.join(mkdtempSync(path.join(os.tmpdir(), 'record-')), '.dream');
  const round = path.join(dream, 'history/iter002');
  mkdirSync(round, { recursive: true });
  write(JSON.stringify(valid), path.join(round, 'raw_scores.json'));
  assert.deepEqual(JSON.parse(readFileSync(path.join(round, 'raw_scores.json'), 'utf8')), valid);
  const replay = spawnSync(node, [path.join(root, '..', 'scripts/replay.mjs'), dream], { encoding: 'utf8' });
  assert.equal(replay.status, 0, 'replay failed on a writer-produced record');
  assert.match(replay.stdout, /iter002-eval/, 'replay did not pool the written record');
  assert.match(replay.stdout, /winner: /, 'replay produced no verdict');
});

test('mechanism tags and probe marks are accepted and preserved verbatim', () => {
  const tagged = {
    ...valid,
    attempts: { a0: { ...valid.attempts.a0, mechanisms: ['record-writer-guard', 'checked-writer'] } },
    budget: { ...valid.budget, probe: 'waves+1' },
  };
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), 'record-')), 'raw_scores.json');
  write(JSON.stringify(tagged), out);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), tagged);
});

test('invalid mechanisms tags and probe marks are refused with the offending path', () => {
  const cases = [
    [{ ...valid, attempts: { a0: { ...valid.attempts.a0, mechanisms: 'record-writer-guard' } } }, 'attempts[a0].mechanisms'],
    [{ ...valid, attempts: { a0: { ...valid.attempts.a0, mechanisms: ['Not Kebab!'] } } }, 'attempts[a0].mechanisms'],
    [{ ...valid, attempts: { a0: { ...valid.attempts.a0, mechanisms: [] } } }, 'attempts[a0].mechanisms'],
    [{ ...valid, budget: { ...valid.budget, probe: '' } }, 'budget.probe'],
    [{ ...valid, budget: { ...valid.budget, probe: 3 } }, 'budget.probe'],
  ];
  for (const [record, offending] of cases) {
    const out = path.join(mkdtempSync(path.join(os.tmpdir(), 'record-')), 'raw_scores.json');
    let err;
    try { write(JSON.stringify(record), out); } catch (e) { err = e; }
    assert.ok(err, `accepted invalid shape (${offending})`);
    assert.ok(String(err.stderr).includes(offending), `no offending JSON path (${offending}) in: ${err.stderr}`);
    assert.ok(!existsSync(out), `target file created for ${offending}`);
  }
});

test('invalid shapes are refused with the offending path and no file written', () => {
  const cases = [
    [{ ...valid, evaluator: {} }, 'evaluator.hash'],
    [{ ...valid, evaluator: { hash: 'iter002-eval' } }, 'evaluator.judgeBrief'],
    [{ ...valid, attempts: {} }, 'attempts'],
    [{ ...valid, attempts: { a0: { ...valid.attempts.a0, combined: '7.1' } } }, 'attempts[a0].combined'],
    [{ ...valid, attempts: { a0: { ...valid.attempts.a0, mechanism: '' } } }, 'attempts[a0].mechanism'],
    [{ ...valid, winner: 'zz' }, 'winner'],
  ];
  for (const [record, offending] of cases) {
    const out = path.join(mkdtempSync(path.join(os.tmpdir(), 'record-')), 'raw_scores.json');
    let err;
    try { write(JSON.stringify(record), out); } catch (e) { err = e; }
    assert.ok(err, `accepted invalid shape (${offending})`);
    assert.notEqual(err.status, 0, `exit was zero for ${offending}`);
    assert.ok(String(err.stderr).includes(offending), `no offending JSON path (${offending}) in: ${err.stderr}`);
    assert.ok(!existsSync(out), `target file created for ${offending}`);
  }
});
