import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const { parseCommandFile, parseSkillFile } = require('../.opencode/plugins/frontmatter.cjs');

const plugin = (await import('../.opencode/plugins/dream-rsi.mjs')).default;

test('plugin exports id and both API entries', () => {
  assert.equal(plugin.id, 'dream-rsi');
  assert.equal(typeof plugin.setup, 'function');
  assert.equal(typeof plugin.server, 'function');
});

test('command files parse with a description and a template', () => {
  const dir = path.join(root, '..', '.opencode', 'command');
  const { readdirSync, readFileSync } = require('fs');
  const names = readdirSync(dir).filter((f) => f.endsWith('.md'));
  assert.deepEqual(names.sort(), ['dream-debt.md', 'dream-help.md', 'dream-policy.md', 'dream-review.md', 'dream.md']);
  for (const name of names) {
    const parsed = parseCommandFile(path.join(dir, name));
    assert.ok(parsed, name);
    assert.ok(parsed.description?.length > 5, name + ' description');
    assert.ok(parsed.template?.length > 20, name + ' template');
  }
});

test('skill files parse with name and description', () => {
  const dir = path.join(root, '..', 'skills');
  const { readdirSync } = require('fs');
  const names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.deepEqual(names.sort(), ['dream', 'dream-debt', 'dream-help', 'dream-policy', 'dream-review']);
  for (const name of names) {
    const parsed = parseSkillFile(path.join(dir, name, 'SKILL.md'));
    assert.ok(parsed, name);
    assert.equal(parsed.name, name);
    assert.ok(parsed.description?.length > 10, name + ' description');
  }
});

test('every skill references the files it owns and no command dangles', () => {
  const { readFileSync, existsSync } = require('fs');
  const dream = readFileSync(path.join(root, '..', 'skills', 'dream', 'SKILL.md'), 'utf8');
  for (const ref of ['.dream/history/', '.dream/policy.md', 'raw_scores.json', 'eval/score.json']) {
    assert.ok(dream.includes(ref), 'dream SKILL missing ' + ref);
  }
  for (const name of ['dream-policy', 'dream-review', 'dream-debt', 'dream-help']) {
    assert.ok(existsSync(path.join(root, '..', 'skills', name, 'SKILL.md')));
  }
});

test('command files parse without a trailing newline and anchor the description key', () => {
  const { writeFileSync, rmSync, mkdtempSync } = require('fs');
  const os = require('os');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dream-rsi-cmd-'));
  const file = path.join(dir, 'tmp.md');
  try {
    writeFileSync(file, '---\ndescription: Test command\n---\nDo the thing. $ARGUMENTS');
    const parsed = parseCommandFile(file);
    assert.ok(parsed, 'closing delimiter at EOF must parse, not silently drop the command');
    assert.equal(parsed.description, 'Test command');
    assert.equal(parsed.template, 'Do the thing. $ARGUMENTS');
    writeFileSync(file, '---\nx-description: decoy\ndescription: Real\n---\nBody');
    assert.equal(parseCommandFile(file).description, 'Real');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
