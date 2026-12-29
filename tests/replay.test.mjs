import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const run = (dir = path.join(root, 'tests/fixtures/replay-pool')) =>
  spawnSync(process.execPath, [path.join(root, 'scripts/replay.mjs'), dir], { encoding: 'utf8' });

test('replay tolerates invalid raw_scores.json with a stderr warning', () => {
  const r = run();
  assert.equal(r.status, 0);
  assert.match(r.stderr, /iter003.*raw_scores\.json/);
  assert.match(r.stdout, /pool hash-fixture-a: 2 rounds, 17 attempts, best recorded 9\.400/);
});

test('replay skips blacklisted mechanisms at every buy, even the recorded best', () => {
  const out = run().stdout;
  // b2_a0 (9.0) and b1_a1x (9.4) are condemned; without the blacklist these cells would read 7.325 and 7.700.
  assert.match(out, /B=6 W=1 K=1 score=6\.325/);
  assert.match(out, /B=1 W=2 K=1 score=7\.000/);
});

test('the condemned child is caught by its mechanism field, not its proposal text', () => {
  // b1_a1x's proposal no longer contains the condemned name — only its mechanism field can condemn it.
  const a1x = JSON.parse(readFileSync(path.join(root, 'tests/fixtures/replay-pool/history/iter001/raw_scores.json'), 'utf8')).attempts.b1_a1x;
  assert.equal(a1x.mechanism, 'csv-diff-harness');
  assert.ok(!a1x.proposal.includes('csv-diff-harness'), 'fixture b1_a1x proposal must not contain the condemned name');
  // mechanism-first matching still condemns it: B=1 W=2 K=1 rides the b1 lineage past b1_a1 (8.0), never buying the 9.4.
  assert.match(run().stdout, /B=1 W=2 K=1 score=7\.000/);
});

test('replay follows parent chains wave by wave', () => {
  const out = run().stdout;
  // B=1 rides the b1 lineage: wave 4 buys b1_a3 (8.9); the parentless round caps at its wave-0 best (6.0).
  assert.match(out, /B=1 W=4 K=1 score=7\.450/);
});

test('a wider beam buys children of every survivor, not just the top one', () => {
  const out = run().stdout;
  // K=1 refines only the b1 lineage (R1 best 8.9); K=2 also rides the b0 lineage to 9.1.
  assert.match(out, /B=2 W=4 K=1 score=7\.400/);
  assert.match(out, /B=2 W=4 K=2 score=7\.500/);
});

test('replay never exceeds the recorded attempt count', () => {
  const out = run().stdout;
  // iter002 recorded 4 attempts: B=4 spends them all at wave 0, so later waves cannot buy anything there.
  assert.match(out, /B=4 W=4 K=3 score=7\.400/);
});

test('a candidate must strictly beat the current policy or current is kept', () => {
  const out = run().stdout;
  assert.match(out, /current B=2 W=2 K=1 score=6\.950/);
  assert.match(out, /winner: promoted B=2 W=4 K=2/);
});

test('the quality-vs-attempts curve is monotone and saturates at the grid winner', () => {
  const out = run().stdout;
  const lines = [...out.matchAll(/^curve attempts<=([\d.]+) best=([0-9.]+) \(B=(\d+) W=(\d+) K=(\d+)\)$/gm)];
  assert.ok(lines.length >= 2, 'no curve printed');
  for (let i = 1; i < lines.length; i++) {
    assert.ok(Number(lines[i][1]) > Number(lines[i - 1][1]), 'curve budgets not increasing');
    assert.ok(Number(lines[i][2]) >= Number(lines[i - 1][2]), 'curve best not monotone in budget');
  }
  // the largest budget reaches every allocation, so the curve saturates at the promoted winner's 7.500
  assert.equal(Number(lines.at(-1)[2]), 7.5);
});

test('an empty pool is weak evidence and keeps the current policy', () => {
  const r = run(path.join(root, 'tests/fixtures/replay-none'));
  assert.equal(r.status, 0);
  assert.match(r.stdout, /no recorded rounds/);
  assert.match(r.stdout, /winner: kept current/);
});

test('a split between hash pools no longer deadlocks: the global keeps current and each pool gets its own budget line', () => {
  const out = run(path.join(root, 'tests/fixtures/replay-split')).stdout;
  // hand-computed: pool A's grid tops at B=2 W=2 K=2 (wave 0 buys r1_a0+r0_a0, wave 1 rides r0_a0 to r0_a1: 9.0-0.05);
  // pool B tops at B=1 W=2 K=1 (B=1 buys s0_a0 then follows the chain to s0_a1: 9.0, no wave-0 penalty).
  // No allocation wins a majority, so the global stays — but both pools keep the budget they measured.
  assert.match(out, /^pools disagree: hash-fixture-a promoted B=2 W=2 K=2, hash-fixture-b promoted B=1 W=2 K=1 — the global serves the majority; disagreeing pools keep their own budget lines$/m);
  assert.match(out, /^pool hash-fixture-a budget: B=2 W=2 K=2$/m);
  assert.match(out, /^pool hash-fixture-b budget: B=1 W=2 K=1$/m);
  assert.match(out, /^winner: kept current$/m);
});

test('a majority of pools promoting the same allocation wins the global outright', () => {
  const out = run(path.join(root, 'tests/fixtures/replay-agree')).stdout;
  // both parentless pools top at B=1 W=1 K=1 (6.000 / 7.000, strictly over current B=2 W=1 K=1 at 5.950 / 6.950).
  assert.doesNotMatch(out, /pools disagree/);
  assert.doesNotMatch(out, /budget:/);
  assert.match(out, /winner: promoted B=1 W=1 K=1/);
});

test('a mixed verdict (one pool kept, one promoted) keeps the global and writes a budget line only for the promoting pool', () => {
  const out = run(path.join(root, 'tests/fixtures/replay-mixed')).stdout;
  // hand-computed: pool a (2 parentless attempts) tops at B=1 W=1 K=1 = 7.000, exactly its current — no strict
  // beat, so kept current and no budget line; pool b's chain promotes B=1 W=2 K=1 (9.000 > current 6.000).
  assert.match(out, /pool hash-fixture-a: 1 rounds, 2 attempts, best recorded 7\.000/);
  assert.match(out, /pool hash-fixture-b: 1 rounds, 3 attempts, best recorded 9\.000/);
  assert.match(out, /^pools disagree: hash-fixture-a kept current, hash-fixture-b promoted B=1 W=2 K=1 — the global serves the majority; disagreeing pools keep their own budget lines$/m);
  assert.match(out, /^pool hash-fixture-b budget: B=1 W=2 K=1$/m);
  assert.doesNotMatch(out, /^pool hash-fixture-a budget:/m);
  assert.match(out, /^winner: kept current$/m);
});

test('a Task budgets line makes a pool replay against its own allocation, and the line persists', () => {
  const out = run(path.join(root, 'tests/fixtures/replay-override')).stdout;
  // pool A carries `pool hash-fixture-a: B=2 W=2 K=2` in the policy: its current is that line (8.950), the grid
  // top only ties it, so kept current — yet the line is re-emitted, an override never silently disappears.
  assert.match(out, /^current B=2 W=2 K=2 score=8\.950$/m);
  assert.match(out, /^pool hash-fixture-a budget: B=2 W=2 K=2$/m);
  assert.match(out, /^pool hash-fixture-b budget: B=1 W=2 K=1$/m);
  assert.match(out, /^winner: kept current$/m);
});

test('the envelope line reports the deepest wave and widest wave-0 on record', () => {
  const out = run().stdout;
  // iter001 records a0..a3 and six wave-0 branches (b0..b5); the grid cannot pay beyond what was recorded.
  assert.match(out, /^envelope: waves<=4, branches<=6 \(grid cells beyond the recorded envelope cannot pay; probe rounds extend it\)$/m);
});

test('a paraphrased doomed mechanism is condemned by its tag, not its name', () => {
  const out = run(path.join(root, 'tests/fixtures/replay-tags')).stdout;
  // "memoized-backtracker" (9.5) shares the regex-backtrack tag with the doomed entry but no name substring;
  // only tag matching keeps it out of every buy and counts it in the condemned share.
  assert.match(out, /B=1 W=1 K=1 score=8\.000/);
  assert.match(out, /condemned share: 1\/3 wave-0 mechanisms match kind: doomed entries/);
});

test('weak-pool evidence is flagged per hash pool, not by global totals', () => {
  const out = run(path.join(root, 'tests/fixtures/replay-thin')).stdout;
  const a = out.indexOf('pool hash-fixture-a');
  const b = out.indexOf('pool hash-fixture-b');
  assert.ok(a >= 0 && b > a, 'pools missing or misordered');
  assert.ok(!out.slice(a, b).includes('evidence: weak pool'), 'thick pool flagged weak');
  const weak = out.indexOf('evidence: weak pool');
  assert.ok(weak > b, 'thin pool not flagged weak');
  assert.equal(out.split('evidence: weak pool').length - 1, 1, 'expected exactly one weak-pool line');
});
