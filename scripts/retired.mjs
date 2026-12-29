#!/usr/bin/env node
// .dream/retired.md parser and checks (Nightmare Augmented): kinds drive blocking,
// doomed entries require a pardon line, and the condemned share is computed from wave-0 attempts.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENTRY = /^- (.*?) — (.*?) — measured: (.*?) — kind: (doomed|process|trap)(?: — reopens if: (.*?))?(?: — mechanisms: (.*?))?(?: — scope: (.*?))? — recorded (\d{4}-\d{2}-\d{2})$/;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Tags are the vocabulary that survives paraphrase: an entry declares `mechanisms:` kebab tags, an
// attempt records its own, and any overlap blocks — the name substring stays as the tag-less fallback.
const parseTags = (raw, line) => {
  if (raw == null) return [];
  if (raw.split(',').some((t) => !t.trim())) throw new Error(`line ${line}: mechanisms must be comma-separated kebab-case tags`);
  const tags = raw.split(',').map((t) => t.trim()).filter(Boolean);
  if (!tags.length || !tags.every((t) => KEBAB.test(t))) throw new Error(`line ${line}: mechanisms must be comma-separated kebab-case tags`);
  return tags;
};

export function parseRetired(text) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => l.trim() === '## Entries');
  if (head < 0) throw new Error('missing "## Entries" section');
  const entries = [];
  for (let i = head + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line.startsWith('## ')) break;
    if (!line.trim()) continue;
    const m = ENTRY.exec(line);
    if (!m) throw new Error(`line ${i + 1}: malformed entry: ${line.slice(0, 80)}`);
    const [, move, why, measured, kind, reopensIf, mechanismsRaw, scopeRaw, recorded] = m;
    const dt = new Date(recorded + 'T00:00:00Z');
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== recorded) throw new Error(`line ${i + 1}: malformed recorded date: ${recorded}`);
    if (kind === 'doomed' && !reopensIf) throw new Error(`line ${i + 1}: kind: doomed entry needs "reopens if:"`);
    if (kind !== 'doomed' && reopensIf) throw new Error(`line ${i + 1}: only kind: doomed entries carry "reopens if:"`);
    entries.push({ move, why, measured, kind, reopensIf: reopensIf ?? null, mechanisms: parseTags(mechanismsRaw, i + 1), scope: scopeRaw?.trim() ?? null, recorded, line: i + 1 });
  }
  return entries;
}

export const invalidates = (entry) => entry.kind === 'doomed' || entry.kind === 'process';

// Matching is a normalized substring (case and separator insensitive): a lower bound
// that survives formatting differences. Semantic repeats stay the dreaming step's judgment.
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function parsePardons(text) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => l.trim() === '## Pardons');
  if (head < 0) return [];
  const pardons = [];
  for (let i = head + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line.startsWith('## ')) break;
    if (!line.trim()) continue;
    const m = /^- (.*?) — pardoned (\d{4}-\d{2}-\d{2}) — evidence: (.*?)(?: — basis: (.*))?$/.exec(line);
    if (!m) throw new Error(`line ${i + 1}: malformed pardon: ${line.slice(0, 80)}`);
    const dt = new Date(m[2] + 'T00:00:00Z');
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== m[2]) throw new Error(`line ${i + 1}: malformed pardon date`);
    pardons.push({ move: m[1], date: m[2], evidence: m[3], basis: m[4] ?? null, line: i + 1 });
  }
  return pardons;
}

// A doomed move must be specific enough to substring-match: a single-token move only
// blocks on exact label equality, so a short or generic future entry cannot silently
// block unrelated attempts. An entry with `mechanisms:` tags also blocks on any tag the
// attempt itself declares — the paraphrase-proof path (a renamed repeat still carries the tag).
export const blocks = (entries, text, pardons = [], tags = []) =>
  entries.some((e) => invalidates(e) && !pardons.some((p) => p.move === e.move)
    && ((norm(e.move).includes('-') ? norm(text).includes(norm(e.move)) : norm(text) === norm(e.move))
      || (e.mechanisms ?? []).some((m) => tags.includes(m))));

export function condemnedShare(entries, rounds, pardons = []) {
  const doomed = entries.filter((e) => e.kind === 'doomed' && !pardons.some((p) => p.move === e.move));
  const tried = new Set();
  const condemned = new Set();
  for (const r of rounds) {
    for (const a of Object.values(r.attempts ?? {})) {
      if (a.parent) continue;
      const label = a.mechanism ?? a.proposal ?? '';
      tried.add(label);
      if (doomed.some((e) => blocks([e], label, [], a.mechanisms ?? []))) condemned.add(label);
    }
  }
  return { condemned: condemned.size, tried: tried.size };
}

export function addPardon(text, fields) {
  const move = String(fields.move ?? '').trim();
  const evidence = String(fields.evidence ?? '').trim();
  const basis = fields.basis ? String(fields.basis).trim() : null;
  if (!move || !evidence) throw new Error('move and evidence must be non-empty');
  const entries = parseRetired(text);
  const entry = entries.find((e) => e.move === move);
  if (!entry) throw new Error(`unknown retired entry: ${move}`);
  if (entry.kind !== 'doomed') throw new Error('only kind: doomed entries can be pardoned');
  if (parsePardons(text).some((p) => p.move === move)) throw new Error(`already pardoned: ${move}`);
  const date = fields.date ?? new Date().toISOString().slice(0, 10);
  const line = `- ${move} — pardoned ${date} — evidence: ${evidence}${basis ? ` — basis: ${basis}` : ''}`;
  parseRetired(text); // refuse to extend a malformed list
  let out = text;
  if (!/^## Pardons/m.test(out)) out = out.replace(/\n$/, '') + '\n\n## Pardons\n';
  out = out.replace(/\n$/, '') + '\n' + line + '\n';
  if (!parsePardons(out).some((p) => p.move === move && p.date === date)) throw new Error('pardon did not round-trip through the parser');
  return out;
}

// Reconstructs the exact entry line (the grammar is lossless) — the writer emits it and
// `--relevant` reprints it so a round's prompt sees the full evidence, not just the move.
const renderEntry = (e) => `- ${e.move} — ${e.why} — measured: ${e.measured} — kind: ${e.kind}${e.reopensIf ? ` — reopens if: ${e.reopensIf}` : ''}${e.mechanisms.length ? ` — mechanisms: ${e.mechanisms.join(', ')}` : ''}${e.scope ? ` — scope: ${e.scope}` : ''} — recorded ${e.recorded}`;

export function addEntry(text, fields) {
  const move = String(fields.move ?? '').trim();
  const why = String(fields.why ?? '').trim();
  const measured = String(fields.measured ?? '').trim();
  const kind = fields.kind;
  const reopensIf = fields.reopensIf;
  const recorded = fields.recorded ?? new Date().toISOString().slice(0, 10);
  const mechanisms = fields.mechanisms == null ? []
    : (Array.isArray(fields.mechanisms) ? fields.mechanisms : String(fields.mechanisms).split(',')).map((t) => String(t).trim()).filter(Boolean);
  const scope = fields.scope ? String(fields.scope).trim() : null;
  if (!move || !why || !measured) throw new Error('move, why, and measured must be non-empty');
  for (const [k, v] of Object.entries({ move, why, measured })) {
    if (/[\n\r\t]/.test(v) || v.includes(' — ')) throw new Error(`${k} must be one plain line without " — " separators`);
  }
  if (fields.mechanisms != null && (!mechanisms.length || !mechanisms.every((t) => KEBAB.test(t)))) throw new Error('mechanisms must be comma-separated kebab-case tags');
  if (scope && (/[\n\r\t]/.test(scope) || scope.includes(' — '))) throw new Error('scope must be one plain line without " — " separators');
  if (!['doomed', 'process', 'trap'].includes(kind)) throw new Error('kind must be doomed, process, or trap');
  if (kind === 'doomed' && !reopensIf) throw new Error('kind: doomed entry needs reopensIf');
  if (kind !== 'doomed' && reopensIf) throw new Error('only kind: doomed entries carry reopensIf');
  parseRetired(text); // refuse to extend a malformed list
  const line = renderEntry({ move, why, measured, kind, reopensIf: reopensIf ? String(reopensIf).trim() : null, mechanisms, scope, recorded });
  const lines = text.replace(/\n$/, '').split('\n');
  const head = lines.findIndex((l) => l.trim() === '## Entries');
  let end = lines.length;
  for (let i = head + 1; i < lines.length; i++) if (lines[i].startsWith('## ')) { end = i; break; }
  while (end > head + 1 && lines[end - 1].trim() === '') end--;
  lines.splice(end, 0, line);
  const out = lines.join('\n') + '\n';
  const added = parseRetired(out).find((e) => e.recorded === recorded && e.move === move && e.kind === kind
    && e.reopensIf === (reopensIf ? String(reopensIf).trim() : null) && e.mechanisms.join(',') === mechanisms.join(',') && e.scope === scope);
  if (!added) throw new Error('entry did not round-trip through the parser');
  return out;
}

// Scope match: a bare scope is a path prefix; glob scopes support `*`, `**`, `?`.
// Both directions err toward including an entry — missing a constraint risks repeating
// pain, over-including it only costs a prompt line.
const scopeRe = (s) => new RegExp('^' + s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '.').replace(/\0/g, '.*') + '$');
const scopeHits = (scope, paths) => paths.some((p) => (scope.includes('*') || scope.includes('?') ? scopeRe(scope).test(p) : p === scope || p.startsWith(scope + '/')));

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const mode = args.includes('--add') ? 'add' : args.includes('--pardon') ? 'pardon' : args.includes('--relevant') ? 'relevant' : 'list';
  const dreamDir = args.find((a) => !a.startsWith('--')) ?? '.dream';
  const file = path.join(dreamDir, 'retired.md');
  try {
    if (mode === 'pardon') {
      if (!existsSync(file)) throw new Error('retired.md does not exist');
      const fields = JSON.parse(readFileSync(0, 'utf8'));
      const before = readFileSync(file, 'utf8');
      writeFileSync(file, addPardon(before, fields));
      console.log(`pardoned retired entry: ${fields.move}`);
    } else if (mode === 'add') {
      if (!existsSync(file)) throw new Error('retired.md does not exist');
      const fields = JSON.parse(readFileSync(0, 'utf8'));
      const before = readFileSync(file, 'utf8');
      const out = addEntry(before, fields);
      writeFileSync(file, out);
      console.log(`added retired entry: ${fields.move}`);
    } else if (mode === 'relevant') {
      // The round-facing listing: only entries a task touching <paths> can trip — global
      // entries plus scope matches, pardons hidden (their block is lifted). Append-only on
      // disk, lean in the prompt.
      if (!existsSync(file)) throw new Error('retired.md does not exist');
      const text = readFileSync(file, 'utf8');
      const entries = parseRetired(text);
      const pardoned = new Set(parsePardons(text).map((p) => p.move));
      const paths = args.slice(args.indexOf('--relevant') + 1).filter((a) => !a.startsWith('--'));
      const live = entries.filter((e) => !pardoned.has(e.move));
      const shown = live.filter((e) => !e.scope || scopeHits(e.scope, paths));
      for (const e of shown) console.log(renderEntry(e));
      console.log(`${shown.length} of ${entries.length} entries relevant (${pardoned.size} pardoned hidden, ${live.length - shown.length} out of scope)`);
    } else if (mode === 'list') {
      if (!existsSync(file)) console.log('no retired.md (no pain list yet)');
      else {
        const entries = parseRetired(readFileSync(file, 'utf8'));
        const count = (k) => entries.filter((e) => e.kind === k).length;
        console.log(`retired: ${entries.length} entries (doomed ${count('doomed')}, process ${count('process')}, trap ${count('trap')})`);
      }
    }
  } catch (e) {
    process.stderr.write(`retired.md: ${e.message}\n`);
    process.exit(1);
  }
}
