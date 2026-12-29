#!/usr/bin/env node
// .dream/world.md validator: the five dreamed sections exist and are non-empty, Fit ids stay
// unique, and every kind: trap retired entry has its fact recorded in Anti-patterns.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRetired } from './retired.mjs';

const SECTIONS = ['Conventions', 'Hot spots', 'Fit constraints', 'Quality budgets', 'Anti-patterns'];

export function parseWorld(text) {
  const section = (name) => {
    const i = text.indexOf(`## ${name}`);
    if (i < 0) throw new Error(`missing "## ${name}" section`);
    const rest = text.slice(i);
    const j = rest.indexOf('\n## ', 1);
    const body = (j < 0 ? rest : rest.slice(0, j)).split('\n').slice(1).join('\n').trim();
    if (!body) throw new Error(`"## ${name}" section is empty`);
    return body;
  };
  const sections = Object.fromEntries(SECTIONS.map((s) => [s, section(s)]));
  const fitIds = [...text.matchAll(/^- (Fit-[WQ]\d+)[ :—]/gm)].map((m) => m[1]);
  const dup = fitIds.find((id, i) => fitIds.indexOf(id) !== i);
  if (dup) throw new Error(`duplicate fit id: ${dup}`);
  return { sections, fitIds };
}

const tokens = (s) => [...new Set(String(s).toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 4))];

// A trap entry must have its wrong-fact recorded in Anti-patterns: at least two shared
// significant tokens. A consistency lint, not semantic proof.
export function checkTraps(worldText, retiredEntries) {
  const anti = parseWorld(worldText).sections['Anti-patterns'];
  const antiTokens = tokens(anti);
  const failing = [];
  for (const e of retiredEntries.filter((x) => x.kind === 'trap')) {
    if (tokens(e.move).filter((t) => antiTokens.includes(t)).length < 2) failing.push(e.move);
  }
  return failing;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dreamDir = process.argv[2] ?? '.dream';
  try {
    const worldPath = path.join(dreamDir, 'world.md');
    if (!existsSync(worldPath)) { console.log('no world.md (not dreamed yet)'); }
    else {
      const world = parseWorld(readFileSync(worldPath, 'utf8'));
      console.log(`world: ${SECTIONS.length} sections, ${world.fitIds.length} fit ids`);
      const retiredPath = path.join(dreamDir, 'retired.md');
      if (existsSync(retiredPath)) {
        const failing = checkTraps(readFileSync(worldPath, 'utf8'), parseRetired(readFileSync(retiredPath, 'utf8')));
        if (failing.length) throw new Error(`trap entries without a world.md fact: ${failing.join('; ')}`);
        console.log('traps: every kind: trap entry has its fact in Anti-patterns');
      }
    }
  } catch (e) {
    process.stderr.write(`world.md: ${e.message}\n`);
    process.exit(1);
  }
}
