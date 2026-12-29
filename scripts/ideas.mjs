#!/usr/bin/env node
// .dream/ideas.md parser and writer (the exploration backlog): one line per event,
// a repeated id is a transition, the last line wins. Nothing is dropped on a first
// glance — measured deaths go to retired.md, everything else stays deferred with a condition.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LINE = /^- (I\d+) — (.*?) — status: (open|probing|testing|shipped|deferred|dropped) — (.*?) — recorded (\d{4}-\d{2}-\d{2})$/;
const STATUSES = ['open', 'probing', 'testing', 'shipped', 'deferred', 'dropped'];
const okDate = (d) => { const dt = new Date(d + 'T00:00:00Z'); return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === d; };
const checkNote = (status, note, line) => {
  if (status === 'deferred' && !note.startsWith('revisit if:')) throw new Error(`line ${line}: deferred needs a "revisit if:" note`);
  if (status === 'dropped' && !note.startsWith('reason:')) throw new Error(`line ${line}: dropped needs a "reason:" note`);
};

export function parseIdeas(text) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => l.trim() === '## Ideas');
  if (head < 0) throw new Error('missing "## Ideas" section');
  const entries = [];
  for (let i = head + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line.startsWith('## ')) break;
    if (!line.trim()) continue;
    const m = LINE.exec(line);
    if (!m) throw new Error(`line ${i + 1}: malformed idea: ${line.slice(0, 80)}`);
    const [, id, sketch, status, note, recorded] = m;
    if (!okDate(recorded)) throw new Error(`line ${i + 1}: malformed recorded date: ${recorded}`);
    checkNote(status, note, i + 1);
    entries.push({ id, sketch, status, note, recorded, line: i + 1 });
  }
  return entries;
}

export function currentIdeas(entries) {
  const byId = new Map();
  for (const e of entries) byId.set(e.id, { ...e, history: 0 });
  for (const e of entries) { byId.get(e.id).history++; Object.assign(byId.get(e.id), e, { history: byId.get(e.id).history }); }
  return [...byId.values()];
}

function appendIdea(text, line) {
  parseIdeas(text); // refuse to extend a malformed backlog
  const lines = text.replace(/\n$/, '').split('\n');
  const head = lines.findIndex((l) => l.trim() === '## Ideas');
  let end = lines.length;
  for (let i = head + 1; i < lines.length; i++) if (lines[i].startsWith('## ')) { end = i; break; }
  while (end > head + 1 && lines[end - 1].trim() === '') end--;
  lines.splice(end, 0, line);
  return lines.join('\n') + '\n';
}

const roundTrip = (out, want) => {
  if (!parseIdeas(out).some((e) => e.id === want.id && e.status === want.status && e.note === want.note && e.recorded === want.recorded)) {
    throw new Error('idea did not round-trip through the parser');
  }
  return out;
};

export function addIdea(text, fields) {
  const sketch = String(fields.sketch ?? '').trim();
  const status = fields.status ?? 'open';
  const note = String(fields.note ?? '').trim();
  if (!sketch) throw new Error('sketch must be non-empty');
  if (/[\n\r\t]/.test(sketch) || sketch.includes(' — ')) throw new Error('sketch must be one plain line without " — " separators');
  if (!STATUSES.includes(status)) throw new Error('status must be one of ' + STATUSES.join(', '));
  checkNote(status, note, 0);
  const recorded = fields.recorded ?? new Date().toISOString().slice(0, 10);
  const ids = parseIdeas(text).map((e) => Number(e.id.slice(1)));
  const id = `I${(ids.length ? Math.max(...ids) : 0) + 1}`;
  return { id, text: roundTrip(appendIdea(text, `- ${id} — ${sketch} — status: ${status} — ${note} — recorded ${recorded}`), { id, status, note, recorded }) };
}

export function setIdea(text, fields) {
  const cur = currentIdeas(parseIdeas(text)).find((e) => e.id === fields.id);
  if (!cur) throw new Error(`unknown idea id: ${fields.id}`);
  const status = fields.status;
  const note = String(fields.note ?? '').trim();
  if (!STATUSES.includes(status)) throw new Error('status must be one of ' + STATUSES.join(', '));
  checkNote(status, note, 0);
  const recorded = fields.recorded ?? new Date().toISOString().slice(0, 10);
  return roundTrip(appendIdea(text, `- ${fields.id} — ${cur.sketch} — status: ${status} — ${note} — recorded ${recorded}`), { id: fields.id, status, note, recorded });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const mode = args.includes('--add') ? 'add' : args.includes('--set') ? 'set' : 'list';
  const dreamDir = args.find((a) => !a.startsWith('--')) ?? '.dream';
  const file = path.join(dreamDir, 'ideas.md');
  try {
    if (mode === 'list') {
      if (!existsSync(file)) { console.log('no ideas.md (empty backlog)'); }
      else {
        const cur = currentIdeas(parseIdeas(readFileSync(file, 'utf8')));
        const count = (s) => cur.filter((e) => e.status === s).length;
        console.log(`ideas: ${cur.length} (${STATUSES.map((s) => `${s} ${count(s)}`).join(', ')})`);
        for (const e of cur.filter((x) => ['open', 'probing', 'deferred'].includes(x.status))) {
          console.log(`  ${e.id} [${e.status}] ${e.sketch}${e.status === 'deferred' ? ` — ${e.note}` : ''}`);
        }
      }
    } else {
      if (!existsSync(file)) throw new Error('ideas.md does not exist');
      const fields = JSON.parse(readFileSync(0, 'utf8'));
      const before = readFileSync(file, 'utf8');
      if (mode === 'add') {
        const { id, text } = addIdea(before, fields);
        writeFileSync(file, text);
        console.log(`added idea ${id}`);
      } else {
        writeFileSync(file, setIdea(before, fields));
        console.log(`set ${fields.id} -> ${fields.status}`);
      }
    }
  } catch (e) {
    process.stderr.write(`ideas.md: ${e.message}\n`);
    process.exit(1);
  }
}
