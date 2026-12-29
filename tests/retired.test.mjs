import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRetired, parsePardons, invalidates, blocks } from '../scripts/retired.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const replay = (dir) => spawnSync(process.execPath, [path.join(root, 'scripts/replay.mjs'), dir], { encoding: 'utf8' });
const retiredCli = (dir) => spawnSync(process.execPath, [path.join(root, 'scripts/retired.mjs'), dir], { encoding: 'utf8' });

test('the fixture pain list parses strictly with all three kinds and doomed pardons', () => {
  const entries = parseRetired(read('tests/fixtures/replay-retired/retired.md'));
  assert.ok(entries.length >= 3, 'the pain list lost entries');
  const kinds = new Set(entries.map((e) => e.kind));
  for (const k of ['doomed', 'process', 'trap']) assert.ok(kinds.has(k), 'missing kind: ' + k);
  for (const e of entries) {
    assert.ok(e.move && e.why && e.measured, 'entry has empty field: ' + e.move);
    assert.match(e.recorded, /^\d{4}-\d{2}-\d{2}$/);
    if (e.kind === 'doomed') assert.ok(e.reopensIf, 'doomed entry has no pardon: ' + e.move);
    else assert.equal(e.reopensIf, null, 'non-doomed entry carries a pardon: ' + e.move);
  }
});

test('malformed entries throw instead of being silently skipped', () => {
  const wrap = (line) => `# Retired\n\n## Entries\n\n${line}\n`;
  const cases = [
    ['- bad line without fields', /malformed/],
    ['- x — y — measured: z — kind: bogus — recorded 2026-12-15', /malformed/],
    ['- x — y — measured: z — kind: doomed — recorded 2026-12-15', /reopens if/],
    ['- x — y — measured: z — kind: process — reopens if: q — recorded 2026-12-15', /only kind: doomed/],
    ['- x — y — measured: z — kind: process — recorded 2026-13-99', /malformed/],
    ['just prose under the entries section', /malformed/],
  ];
  for (const [line, re] of cases) {
    assert.throws(() => parseRetired(wrap(line)), re, 'accepted: ' + line);
  }
  assert.throws(
    () => parseRetired('# Retired\n\n- x — y — measured: z — kind: process — recorded 2026-12-15\n'),
    /## Entries/,
    'missing section accepted',
  );
});

test('kind rules: doomed and process invalidate proposals, trap never blocks a mechanism', () => {
  const entries = [
    { move: 'doomed-move', kind: 'doomed', reopensIf: 'evidence' },
    { move: 'process-move', kind: 'process', reopensIf: null },
    { move: 'trap-move', kind: 'trap', reopensIf: null },
  ];
  assert.equal(invalidates(entries[0]), true);
  assert.equal(invalidates(entries[1]), true);
  assert.equal(invalidates(entries[2]), false);
  assert.equal(blocks(entries, 'attempting doomed-move here'), true);
  assert.equal(blocks(entries, 'attempting process-move here'), true);
  assert.equal(blocks(entries, 'trap-move via the naive route'), false);
});

test('replay blocks retired doomed moves, keeps trap routes buyable, and prints the condemned share', () => {
  const r = replay(path.join(root, 'tests/fixtures/replay-retired'));
  assert.equal(r.status, 0, r.stderr);
  // fat-handler (9.0, kind: doomed) is blocked; trap-route (8.0, kind: trap) stays buyable; safe-idea is 7.0.
  assert.match(r.stdout, /B=1 W=1 K=1 score=8\.000/);
  assert.match(r.stdout, /condemned share: 1\/3 wave-0 mechanisms match kind: doomed entries/);
});

test('a malformed retired.md fails the replay loudly instead of being skipped', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'retired-bad-'));
  writeFileSync(path.join(dir, 'retired.md'), '# Retired\n\n## Entries\n\n- not a real entry\n');
  const r = replay(dir);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /retired\.md: line 5: malformed entry/);
});

test('the retired CLI validates the list and reports kind counts', () => {
  const ok = retiredCli(path.join(root, 'tests/fixtures/replay-retired'));
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /retired: 3 entries \(doomed 1, process 1, trap 1\)/);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'retired-bad-cli-'));
  writeFileSync(path.join(dir, 'retired.md'), '# Retired\n\n## Entries\n\n- broken\n');
  const bad = retiredCli(dir);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /retired\.md: line 5/);
});

test('matching is normalized: case and separators do not save a doomed move', () => {
  const entries = [{ move: 'Fat-Handler Route', kind: 'doomed', reopensIf: 'x' }];
  assert.equal(blocks(entries, 'attempting FAT_HANDLER ROUTE now'), true);
  assert.equal(blocks(entries, 'attempting fat-handler-route now'), true);
  assert.equal(blocks(entries, 'an unrelated handler factory'), false);
});

test('a single-token doomed move blocks only on exact label equality, never as a substring', () => {
  const entries = [{ move: 'caching', kind: 'doomed', reopensIf: 'x' }];
  assert.equal(blocks(entries, 'caching'), true);
  assert.equal(blocks(entries, 'caching-layer with eviction'), false, 'a generic one-word move over-blocked');
});

test('mechanism tags block a paraphrased doomed move the name never matches', () => {
  // the flaw this closes: "use a hash map" vs "O(1) lookup dictionary" — same species, different words.
  const entries = [{ move: 'catastrophic regex backtracking', kind: 'doomed', reopensIf: 'x', mechanisms: ['regex-backtrack', 'pattern-explosion'] }];
  assert.equal(blocks(entries, 'memoized backtracking matcher', [], []), false, 'blocked without any tag overlap');
  assert.equal(blocks(entries, 'memoized backtracking matcher', [], ['regex-backtrack']), true, 'tag overlap did not block');
  assert.equal(blocks(entries, 'memoized backtracking matcher', [], ['linear-scan']), false, 'unrelated tag over-blocked');
  assert.equal(blocks(entries, 'catastrophic regex backtracking here', [], []), true, 'the substring fallback was lost');
});

test('entries parse optional mechanisms and scope; malformed tags are refused', () => {
  const wrap = (line) => `# Retired\n\n## Entries\n\n${line}\n`;
  const ok = parseRetired(wrap('- doomed thing — why — measured: m — kind: doomed — reopens if: r — mechanisms: a-b, c — scope: src/router/** — recorded 2026-12-17'));
  assert.deepEqual(ok[0].mechanisms, ['a-b', 'c']);
  assert.equal(ok[0].scope, 'src/router/**');
  assert.deepEqual(parseRetired(wrap('- plain thing — why — measured: m — kind: process — recorded 2026-12-17'))[0].mechanisms, []);
  assert.equal(parseRetired(wrap('- plain thing — why — measured: m — kind: process — recorded 2026-12-17'))[0].scope, null);
  for (const [bad, re] of [
    ['- x — y — measured: z — kind: process — mechanisms: Not Kebab — recorded 2026-12-17', /kebab-case tags/],
    ['- x — y — measured: z — kind: process — mechanisms: — recorded 2026-12-17', /malformed entry/],
    ['- x — y — measured: z — kind: process — mechanisms: ok, — recorded 2026-12-17', /kebab-case tags/],
  ]) {
    assert.throws(() => parseRetired(wrap(bad)), re, 'accepted: ' + bad);
  }
});

test('the --add writer round-trips mechanisms and scope fields', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'retired-tags-'));
  const file = path.join(dir, 'retired.md');
  writeFileSync(file, '# Retired\n\n## Entries\n\n- old — why — measured: m — kind: process — recorded 2026-12-01\n');
  const runAdd = (fields) => spawnSync(process.execPath, [path.join(root, 'scripts/retired.mjs'), dir, '--add'], { encoding: 'utf8', input: JSON.stringify(fields) });
  const ok = runAdd({ move: 'tagged-move', why: 'a reason', measured: 'iter009, result', kind: 'doomed', reopensIf: 'evidence', mechanisms: ['regex-backtrack', 'pattern-explosion'], scope: 'src/router/**', recorded: '2026-12-17' });
  assert.equal(ok.status, 0, ok.stderr);
  const e = parseRetired(readFileSync(file, 'utf8')).find((x) => x.move === 'tagged-move');
  assert.deepEqual(e.mechanisms, ['regex-backtrack', 'pattern-explosion']);
  assert.equal(e.scope, 'src/router/**');
  const before = readFileSync(file, 'utf8');
  const bad = runAdd({ move: 'bad-tags', why: 'r', measured: 'm', kind: 'process', mechanisms: ['Not Kebab!'] });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /kebab-case tags/);
  assert.equal(readFileSync(file, 'utf8'), before, 'invalid tags mutated the file');
});

test('--relevant lists only global and scope-matching entries, hides pardoned ones', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'retired-relevant-'));
  const file = path.join(dir, 'retired.md');
  writeFileSync(file, [
    '# Retired', '', '## Entries', '',
    '- global pain — why — measured: m — kind: process — recorded 2026-12-01',
    '- router pain — why — measured: m — kind: process — scope: src/router/** — recorded 2026-12-02',
    '- scripts pain — why — measured: m — kind: doomed — reopens if: r — mechanisms: x-y — scope: scripts/** — recorded 2026-12-03',
    '', '## Pardons', '',
    '- scripts pain — pardoned 2026-12-04 — evidence: measured and lifted',
    '',
  ].join('\n'));
  const rel = (p) => spawnSync(process.execPath, [path.join(root, 'scripts/retired.mjs'), dir, '--relevant', p], { encoding: 'utf8' });
  const hit = rel('src/router/index.mjs');
  assert.equal(hit.status, 0, hit.stderr);
  assert.match(hit.stdout, /- global pain —/);
  assert.match(hit.stdout, /- router pain —.*scope: src\/router\/\*\*/);
  assert.doesNotMatch(hit.stdout, /scripts pain/);
  assert.match(hit.stdout, /2 of 3 entries relevant \(1 pardoned hidden, 0 out of scope\)/);
  const miss = rel('docs/README.md');
  assert.match(miss.stdout, /1 of 3 entries relevant \(1 pardoned hidden, 1 out of scope\)/);
  assert.doesNotMatch(miss.stdout, /- router pain —/);
});

test('a recorded pardon lifts the block: replay buys the pardoned attempt again', () => {
  const fixture = read(path.join('tests/fixtures/replay-pardon/retired.md'));
  const entries = parseRetired(fixture);
  const pardons = parsePardons(fixture);
  assert.equal(pardons.length, 1);
  assert.equal(blocks(entries, 'fat-handler route', pardons), false, 'pardon did not lift the block');
  const r = replay(path.join(root, 'tests/fixtures/replay-pardon'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /B=1 W=1 K=1 score=9\.000/);
  assert.match(r.stdout, /^pardons: 1 lifted \(fat-handler\)$/m);
  assert.match(r.stdout, /condemned share: 0\/3 wave-0 mechanisms match kind: doomed entries/);
});

test('an orphan pardon lifts nothing and is reported instead of counted', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'replay-orphan-'));
  cpSync(path.join(root, 'tests/fixtures/replay-pardon'), dir, { recursive: true });
  const file = path.join(dir, 'retired.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/\n$/, '') + '\n- ghost-move — pardoned 2026-12-17 — evidence: hand-typed orphan\n');
  const r = replay(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^pardons: 1 lifted \(fat-handler\)$/m, 'orphan counted as lifted');
  assert.match(r.stderr, /orphan pardons lift nothing .*ghost-move/);
});

test('the --pardon writer records evidence, refuses invalid input, and only pardons doomed entries', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'retired-pardon-'));
  const file = path.join(dir, 'retired.md');
  writeFileSync(file, read(path.join('tests/fixtures/replay-retired/retired.md')));
  const pardon = (fields) => spawnSync(process.execPath, [path.join(root, 'scripts/retired.mjs'), dir, '--pardon'], { encoding: 'utf8', input: JSON.stringify(fields) });
  const ok = pardon({ move: 'fat-handler', evidence: 'the object was split into real handlers' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /pardoned retired entry: fat-handler/);
  assert.equal(parsePardons(readFileSync(file, 'utf8')).length, 1);
  const before = readFileSync(file, 'utf8');
  const again = pardon({ move: 'fat-handler', evidence: 'twice' });
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already pardoned/);
  const notDoomed = pardon({ move: 'trap-route', evidence: 'traps are never blocked' });
  assert.notEqual(notDoomed.status, 0);
  assert.match(notDoomed.stderr, /only kind: doomed entries can be pardoned/);
  assert.equal(readFileSync(file, 'utf8'), before, 'invalid pardon mutated the file');
});

test('the retired CLI --add writer validates fields and appends a round-tripping entry', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'retired-add-'));
  const file = path.join(dir, 'retired.md');
  writeFileSync(file, '# Retired\n\n## Entries\n');
  const runAdd = (fields) => spawnSync(process.execPath, [path.join(root, 'scripts/retired.mjs'), dir, '--add'], { encoding: 'utf8', input: JSON.stringify(fields) });
  const ok = runAdd({ move: 'new-move', why: 'a reason', measured: 'iter009, result', kind: 'doomed', reopensIf: 'evidence arrives', recorded: '2026-12-17' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /added retired entry: new-move/);
  const entries = parseRetired(readFileSync(file, 'utf8'));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].move, 'new-move');
  assert.equal(entries[0].kind, 'doomed');
  assert.equal(entries[0].reopensIf, 'evidence arrives');
  const before = readFileSync(file, 'utf8');
  const bad = runAdd({ move: 'bad-move', why: 'a reason', measured: 'x', kind: 'doomed' });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /reopensIf/);
  assert.equal(readFileSync(file, 'utf8'), before, 'invalid entry mutated the file');
});
