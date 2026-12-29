import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIdeas, currentIdeas, addIdea, setIdea } from '../scripts/ideas.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cli = (dir, mode, fields) => spawnSync(process.execPath, [path.join(root, 'scripts/ideas.mjs'), dir, mode], { encoding: 'utf8', input: JSON.stringify(fields) });

test('a backlog fixture parses with all statuses and its note rules hold', () => {
  const text = [
    '# Ideas', '', '## Ideas', '',
    '- I1 — open idea — status: open — note — recorded 2026-12-17',
    '- I2 — probing idea — status: probing — note — recorded 2026-12-17',
    '- I3 — deferred idea — status: deferred — revisit if: a fixture exists — recorded 2026-12-17',
    '- I4 — dropped idea — status: dropped — reason: measured dead — recorded 2026-12-17',
    '- I5 — shipped idea — status: shipped — shipped in fixture — recorded 2026-12-17',
    '- I3 — deferred idea — status: shipped — shipped — recorded 2026-12-18', '',
  ].join('\n');
  const cur = currentIdeas(parseIdeas(text));
  assert.equal(cur.length, 5);
  for (const e of cur) {
    if (e.status === 'deferred') assert.match(e.note, /^revisit if:/, 'deferred without a condition: ' + e.id);
    if (e.status === 'dropped') assert.match(e.note, /^reason:/, 'dropped without a reason: ' + e.id);
  }
  assert.equal(cur.find((e) => e.id === 'I3').status, 'shipped', 'the last transition must win');
});

test('malformed idea lines throw instead of being skipped', () => {
  const wrap = (line) => `# Ideas\n\n## Ideas\n\n${line}\n`;
  assert.throws(() => parseIdeas(wrap('- I1 — sketch — status: maybe — note — recorded 2026-12-17')), /malformed/);
  assert.throws(() => parseIdeas(wrap('- I1 — sketch — status: deferred — revisit — recorded 2026-12-17')), /revisit if/);
  assert.throws(() => parseIdeas(wrap('- I1 — sketch — status: dropped — note — recorded 2026-12-17')), /reason:/);
  assert.throws(() => parseIdeas(wrap('- I1 — sketch — status: open — note — recorded 2026-13-99')), /malformed/);
  assert.throws(() => parseIdeas('# Ideas\n\n- I1 — sketch — status: open — note — recorded 2026-12-17\n'), /## Ideas/);
});

test('transitions append, the last line wins, and nothing is deleted', () => {
  let text = '# Ideas\n\n## Ideas\n';
  const a = addIdea(text, { sketch: 'first idea', note: '', recorded: '2026-12-17' });
  text = a.text;
  assert.equal(a.id, 'I1');
  text = setIdea(text, { id: 'I1', status: 'deferred', note: 'revisit if: the fixture exists', recorded: '2026-12-18' });
  const entries = parseIdeas(text);
  assert.equal(entries.length, 2, 'the original line was deleted instead of superseded');
  assert.equal(currentIdeas(entries).find((e) => e.id === 'I1').status, 'deferred');
});

test('the CLI writer adds, transitions, and refuses invalid input without touching the file', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ideas-'));
  writeFileSync(path.join(dir, 'ideas.md'), '# Ideas\n\n## Ideas\n');
  const add = cli(dir, '--add', { sketch: 'cli idea', note: '' });
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stdout, /added idea I1/);
  const set = cli(dir, '--set', { id: 'I1', status: 'deferred', note: 'revisit if: conditions hold' });
  assert.equal(set.status, 0, set.stderr);
  assert.match(set.stdout, /set I1 -> deferred/);
  const before = readFileSync(path.join(dir, 'ideas.md'), 'utf8');
  const bad = cli(dir, '--set', { id: 'I1', status: 'deferred', note: 'no condition' });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /revisit if/);
  assert.equal(readFileSync(path.join(dir, 'ideas.md'), 'utf8'), before, 'invalid transition mutated the file');
  const unknown = cli(dir, '--set', { id: 'I99', status: 'open', note: '' });
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /unknown idea id/);
});
