import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWorld, checkTraps } from '../scripts/world.mjs';
import { parseRetired } from '../scripts/retired.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const worldCli = (dir) => spawnSync(process.execPath, [path.join(root, 'scripts/world.mjs'), dir], { encoding: 'utf8' });

test('a valid world parses with five sections, unique fit ids, and consistent traps', () => {
  const world = `# World\n\n## Conventions\n\n- plain\n\n## Hot spots\n\n- file.js\n\n## Fit constraints\n\n- Fit-W1 — single file\n\n## Quality budgets\n\n- Fit-Q1 — fast gate\n\n## Anti-patterns\n\n- cache-everything-in-a-global-map is banned here\n`;
  const retired = `# Retired\n\n## Entries\n\n- cache-everything-in-a-global-map — wrong fact — measured: x, y — kind: trap — recorded 2026-12-17\n`;
  const parsed = parseWorld(world);
  for (const s of ['Conventions', 'Hot spots', 'Fit constraints', 'Quality budgets', 'Anti-patterns']) {
    assert.ok(parsed.sections[s], 'missing section: ' + s);
  }
  assert.ok(parsed.fitIds.some((id) => id.startsWith('Fit-Q')), 'no quality budget ids');
  assert.deepEqual(checkTraps(world, parseRetired(retired)), [], 'trap entries without a world fact');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'world-ok-'));
  writeFileSync(path.join(dir, 'world.md'), world);
  writeFileSync(path.join(dir, 'retired.md'), retired);
  const cli = worldCli(dir);
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /world: 5 sections/);
  assert.match(cli.stdout, /traps: every kind: trap entry has its fact/);
});

test('a world missing a section, empty, or with duplicate fit ids is rejected', () => {
  const base = (sections) => `# World\n\n${sections.map((s) => `## ${s.name}\n\n${s.body}`).join('\n\n')}\n`;
  const full = ['Conventions', 'Hot spots', 'Fit constraints', 'Quality budgets', 'Anti-patterns'].map((n) => ({ name: n, body: `- ${n} line with Fit-W1` }));
  assert.throws(() => parseWorld(base(full.slice(0, 4))), /missing "## Anti-patterns"/);
  const empty = full.map((s) => (s.name === 'Hot spots' ? { name: s.name, body: '   ' } : s));
  assert.throws(() => parseWorld(base(empty)), /"## Hot spots" section is empty/);
  const dup = full.map((s) => (s.name === 'Fit constraints' ? { name: s.name, body: '- Fit-W1 twice\n- Fit-W1 again' } : s));
  assert.throws(() => parseWorld(base(dup)), /duplicate fit id/);
});

test('a trap entry with no recorded fact in Anti-patterns is flagged', () => {
  const world = `# World\n\n## Conventions\n\n- plain\n\n## Hot spots\n\n- file.js\n\n## Fit constraints\n\n- Fit-W1 — single file\n\n## Quality budgets\n\n- Fit-Q1 — fast gate\n\n## Anti-patterns\n\n- nothing about caches here\n`;
  const retired = `# Retired\n\n## Entries\n\n- cache-everything-in-a-global-map — wrong fact — measured: x, y — kind: trap — recorded 2026-12-17\n`;
  const failing = checkTraps(world, parseRetired(retired));
  assert.equal(failing.length, 1);
  assert.match(failing[0], /cache-everything/);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'world-bad-'));
  writeFileSync(path.join(dir, 'world.md'), world);
  writeFileSync(path.join(dir, 'retired.md'), retired);
  const cli = worldCli(dir);
  assert.notEqual(cli.status, 0);
  assert.match(cli.stderr, /trap entries without a world\.md fact/);
});
