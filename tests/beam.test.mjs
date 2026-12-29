import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRetired } from '../scripts/retired.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(path.join(root, '..', p), 'utf8');

test('dream skill speaks the beam protocol and keeps its guarded paths', () => {
  const dream = read('skills/dream/SKILL.md');
  for (const phrase of ['waves', 'beam', 'prune', 'survivor', '"parent"', 'git worktree remove --force', 'maxAttempts']) {
    assert.ok(dream.includes(phrase), 'dream SKILL missing ' + phrase);
  }
  assert.ok(!dream.includes('refined up to N attempts'), 'dream SKILL still says refined up to N attempts');
  for (const ref of ['.dream/history/', '.dream/policy.md', 'raw_scores.json', 'eval/score.json']) {
    assert.ok(dream.includes(ref), 'dream SKILL missing ' + ref);
  }
});

test('dream-policy replay follows the parent field', () => {
  const policy = read('skills/dream-policy/SKILL.md');
  assert.ok(policy.includes('parent'), 'dream-policy SKILL missing parent');
  assert.ok(!policy.includes('refine N'), 'dream-policy SKILL still has the refine dimension');
});

test('help surfaces dropped the refine wording', () => {
  const help = read('skills/dream-help/SKILL.md');
  const readme = read('README.md');
  assert.ok(!help.includes('N refines'), 'dream-help still says N refines');
  assert.ok(!readme.includes('N refines'), 'README still says N refines');
});

test('docs keep the level-command surface discoverable', () => {
  const help = read('skills/dream-help/SKILL.md');
  const readme = read('README.md');
  assert.ok(readme.includes('`/dream status`'), 'README lost the status row');
  assert.ok(readme.includes('`/dream default <level\\|off>`'), 'README lost default off');
  assert.ok(help.includes('`/dream status`'), 'dream-help lost the status row');
  assert.ok(help.includes('/dream default <level or off>'), 'dream-help lost default off');
});

test('the evaluator is frozen and replay pools by hash', () => {
  const dream = read('skills/dream/SKILL.md');
  const policy = read('skills/dream-policy/SKILL.md');
  const readme = read('README.md');
  for (const phrase of ['judgeBrief', 'evaluator', 'sha256']) {
    assert.ok(dream.includes(phrase), 'dream SKILL missing ' + phrase);
  }
  assert.ok(policy.includes('evaluator.hash'), 'dream-policy lost the hash grouping');
  assert.ok(readme.includes('judgeBrief'), 'README lost the evaluator record');
  assert.ok(dream.includes('scripts/record.mjs'), 'dream SKILL lost the checked record writer');
  assert.ok(policy.includes('scripts/replay.mjs'), 'dream-policy lost the deterministic replay entry point');
  assert.ok(policy.includes('quality-vs-attempts'), 'dream-policy lost the sample-efficiency curve step');
});

test('nightmares are recorded, discoverable, kind-tagged, and pardons exist (Nightmare Augmented)', () => {
  const dream = read('skills/dream/SKILL.md');
  const policy = read('skills/dream-policy/SKILL.md');
  const help = read('skills/dream-help/SKILL.md');
  const readme = read('README.md');
  for (const [name, doc] of [['dream', dream], ['dream-policy', policy], ['dream-help', help], ['README', readme]]) {
    assert.ok(doc.includes('retired.md'), name + ' lost the retired list');
  }
  assert.ok(dream.includes('Nightmare Augmented'), 'dream SKILL lost the concept name');
  assert.ok(dream.includes('kind: trap'), 'dream SKILL lost the trap routing');
  assert.ok(policy.includes('reopens if'), 'dream-policy lost the pardon rule');
  assert.ok(policy.includes('scripts/retired.mjs'), 'dream-policy lost the retired parser entry point');
  const entries = parseRetired(read('tests/fixtures/replay-retired/retired.md'));
  const kinds = new Set(entries.map((e) => e.kind));
  for (const k of ['doomed', 'process', 'trap']) assert.ok(kinds.has(k), 'the fixture pain list lost kind: ' + k);
  for (const e of entries) {
    if (e.kind === 'doomed') assert.ok(e.reopensIf, 'a doomed entry has no pardon line: ' + e.move);
    else assert.equal(e.reopensIf, null, 'a non-doomed entry carries a pardon: ' + e.move);
  }
});

test('the idea pipeline is discoverable across the docs', () => {
  const dream = read('skills/dream/SKILL.md');
  const review = read('skills/dream-review/SKILL.md');
  const help = read('skills/dream-help/SKILL.md');
  const readme = read('README.md');
  for (const phrase of ['.dream/ideas.md', 'scripts/ideas.mjs', 'Quality budgets', 'hazard:', 'failure-class', 'git log --follow']) {
    assert.ok(dream.includes(phrase), 'dream SKILL missing ' + phrase);
  }
  assert.ok(review.includes('.dream/ideas.md'), 'dream-review lost the backlog');
  assert.ok(help.includes('.dream/ideas.md'), 'dream-help lost the backlog row');
  assert.ok(readme.includes('ideas.md'), 'README lost the backlog row');
});

test('docs keep the world-model and adaptive budget surface discoverable', () => {
  const dream = read('skills/dream/SKILL.md');
  const policy = read('skills/dream-policy/SKILL.md');
  const help = read('skills/dream-help/SKILL.md');
  const readme = read('README.md');
  for (const phrase of ['.dream/world.md', 'minGain', 'maxWaves', 'killStreak', 'fit-violation']) {
    assert.ok(dream.includes(phrase), 'dream SKILL missing ' + phrase);
  }
  assert.ok(dream.includes('Evolving Worlds'), 'dream SKILL lost the task-evolution clause');
  assert.ok(policy.includes('World constraints'), 'dream-policy SKILL lost World constraints');
  assert.ok(policy.includes('notes.md'), 'dream-policy pool gather lost notes.md');
  for (const phrase of ['.dream/world.md', 'world constraints', 'minGain']) {
    assert.ok(help.includes(phrase), 'dream-help lost ' + phrase);
  }
  for (const phrase of ['world.md', 'minGain', 'world constraints']) {
    assert.ok(readme.includes(phrase), 'README lost ' + phrase);
  }
});

test('the five loop repairs stay discoverable: per-pool budgets, probes, tags, scoped retirement, noise margins', () => {
  const dream = read('skills/dream/SKILL.md');
  const policy = read('skills/dream-policy/SKILL.md');
  const help = read('skills/dream-help/SKILL.md');
  const readme = read('README.md');
  const arch = read('docs/ARCHITECTURE.md');
  // pools-disagree deadlock: per-pool Task budgets + majority global
  for (const [name, doc] of [['dream', dream], ['dream-policy', policy], ['help', help], ['README', readme], ['ARCHITECTURE', arch]]) {
    assert.ok(doc.includes('Task budgets'), name + ' lost the per-pool budget surface');
  }
  assert.match(dream, /## Task budgets/, 'dream SKILL does not point rounds at their pool line');
  // replay envelope + probe cadence
  for (const phrase of ['envelope', 'probe']) assert.ok(policy.includes(phrase), 'dream-policy lost ' + phrase);
  for (const [name, doc] of [['dream', dream], ['README', readme], ['ARCHITECTURE', arch]]) {
    for (const phrase of ['envelope', 'exploreRate', 'probe']) assert.ok(doc.includes(phrase), `${name} lost ${phrase}`);
  }
  // paraphrase-proof tags + scoped retirement
  assert.ok(dream.includes('mechanisms') && dream.includes('--relevant'), 'dream SKILL lost the tag/scoped-read protocol');
  assert.ok(readme.includes('mechanisms:') && readme.includes('--relevant'), 'README lost the tag/scoped-read surface');
  // judge noise: doubled scoring + 1.0 margins (the config example lives in ARCHITECTURE now)
  assert.ok(dream.includes('±0.5'), 'dream SKILL lost the judge-noise rationale');
  assert.match(arch, /"goodEnoughMargin": 1\.0/, 'ARCHITECTURE still ships the noise-tight 0.5 margin');
});
