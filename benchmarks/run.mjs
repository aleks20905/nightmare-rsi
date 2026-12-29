import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadTask, runTests, sourceLoc, runProbes, runPerf } from './score.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TASKS_DIR = path.join(ROOT, 'tasks');
const MODE_FILE = path.join(os.homedir(), '.config', 'opencode', '.dream-rsi-active');
const DEFAULT_MODEL = 'opencode/glm-5.3-flash-free';

const NO_RUN = ' Do not start servers, install dependencies, or open a browser. Running the repo\'s own tests is fine. Only the code you leave behind is measured.';

function parseArgs(argv) {
  const args = { tasks: null, arms: 'baseline,rules,dream', runs: 1, concurrency: 1, stamp: null, model: DEFAULT_MODEL };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--tasks') args.tasks = argv[++i];
    else if (k === '--arms') args.arms = argv[++i];
    else if (k === '--runs') args.runs = Number(argv[++i]);
    else if (k === '--concurrency') args.concurrency = Number(argv[++i]);
    else if (k === '--stamp') args.stamp = argv[++i];
    else if (k === '--model') args.model = argv[++i];
  }
  return args;
}

function taskNames(filter) {
  const all = fs.readdirSync(TASKS_DIR).filter((n) => fs.existsSync(path.join(TASKS_DIR, n, 'task.json')));
  if (!filter) return all;
  const want = filter.split(',');
  const missing = want.filter((w) => !all.includes(w));
  if (missing.length) throw new Error(`unknown tasks: ${missing.join(', ')} (have: ${all.join(', ')})`);
  return want;
}

function setMode(mode) {
  const prev = fs.existsSync(MODE_FILE) ? fs.readFileSync(MODE_FILE, 'utf8') : null;
  if (mode === null) {
    if (prev !== null) fs.rmSync(MODE_FILE);
  } else fs.writeFileSync(MODE_FILE, mode);
  return prev;
}

function seedWorkspace(cellDir, taskDir, task) {
  fs.cpSync(path.join(taskDir, 'seed'), cellDir, { recursive: true });
  fs.cpSync(path.join(taskDir, 'tests'), path.join(cellDir, 'tests'), { recursive: true });
  if (task.perf?.cmd && fs.existsSync(path.join(taskDir, 'perf'))) {
    fs.cpSync(path.join(taskDir, 'perf'), path.join(cellDir, 'perf'), { recursive: true });
  }
  // anchor project discovery inside the cell: without its own .opencode/ the CLI
  // walks up to the parent repo's .opencode/ and the session runs in the wrong project
  fs.mkdirSync(path.join(cellDir, '.opencode'), { recursive: true });
  fs.writeFileSync(path.join(cellDir, 'package.json'), '{ "name": "bench-workspace", "private": true }\n');
  execFileSync('git', ['init', '-q'], { cwd: cellDir });
  execFileSync('git', ['add', '-A'], { cwd: cellDir });
  execFileSync('git', ['commit', '-q', '-m', 'seed', '--allow-empty'], { cwd: cellDir });
}

function runOpencode(args, timeoutSec, watchdogSec = 180, cwd) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn('opencode', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const events = [];
    let buf = '';
    let stderr = '';
    let lastEventAt = Date.now();
    let done = false;
    const finish = (signal) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(watchdog);
      resolve({ events, code: child.exitCode, signal, timedOut: signal === 'SIGKILL', wallMs: Date.now() - started, stderr: stderr.slice(-2000) });
    };
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutSec * 1000);
    const watchdog = setInterval(() => {
      if (Date.now() - lastEventAt > watchdogSec * 1000) {
        stderr += `\nwatchdog: no events for ${watchdogSec}s, killing`;
        child.kill('SIGKILL');
        finish('SIGKILL');
      }
    }, 15000);
    child.stdout.on('data', (d) => {
      lastEventAt = Date.now();
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        try { events.push(JSON.parse(line)); } catch { /* skip non-event line */ }
      }
    });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code, signal) => {
      if (signal) { finish(signal); return; }
      done = true;
      clearTimeout(timer);
      clearInterval(watchdog);
      resolve({ events, code, signal, timedOut: signal === 'SIGKILL', wallMs: Date.now() - started, stderr: stderr.slice(-2000) });
    });
  });
}

function collectSessionIDs(events) {
  return [...new Set(events.map((e) => e.sessionID).filter(Boolean))];
}

// Fallback token source: the v2 storage DB (per-message tokens under session_message),
// then the legacy stable DB for old sessions. `opencode export` no longer accepts a
// positional session id, so the DB is the primary source now.
function dbSessionTokens(sid) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db'), { readOnly: true });
    const rows = db.prepare("SELECT data FROM session_message WHERE session_id = ? AND type = 'assistant'").all(sid);
    let tokens = 0, output = 0, cost = 0;
    for (const r of rows) {
      const m = JSON.parse(r.data);
      const t = m.tokens || {};
      tokens += (t.input || 0) + (t.output || 0) + (t.reasoning || 0) + (t.cache?.read || 0) + (t.cache?.write || 0);
      output += t.output || 0; cost += m.cost || 0;
    }
    db.close();
    if (tokens) return { tokens, output, cost };
  } catch { /* fall through to the legacy schema */ }
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode-stable.db'), { readOnly: true });
    const rows = db.prepare('SELECT data FROM message WHERE session_id = ?').all(sid);
    let tokens = 0, output = 0, cost = 0;
    for (const r of rows) {
      const m = JSON.parse(r.data);
      if (m.role !== 'assistant') continue;
      tokens += m.tokens?.total || 0; output += m.tokens?.output || 0; cost += m.cost || 0;
    }
    db.close();
    return tokens ? { tokens, output, cost } : null;
  } catch {
    return null;
  }
}

function scoreCell(cellDir, taskDir, events) {
  const testsDir = path.join(cellDir, 'tests');
  fs.cpSync(path.join(taskDir, 'tests'), testsDir, { recursive: true });
  const tests = runTests(cellDir, loadTask(taskDir));
  const loc = sourceLoc(cellDir, loadTask(taskDir));
  const ids = collectSessionIDs(events);
  let tokens = 0, output = 0, cost = 0;
  // primary source: the run's own events carry per-step token counts (standalone
  // sessions do not land in the background service's database)
  for (const e of events) {
    const t = e.part?.tokens;
    if (t) {
      tokens += (t.input || 0) + (t.output || 0) + (t.reasoning || 0) + (t.cache?.read || 0) + (t.cache?.write || 0);
      output += t.output || 0; cost += e.part.cost || 0;
    }
  }
  for (const sid of ids) {
    if (tokens) break;
    const alt = dbSessionTokens(sid);
    if (alt && alt.tokens) { tokens += alt.tokens; output += alt.output; cost += alt.cost; }
  }
  if (!tokens && ids.length) console.log(`  warn: no token data for ${ids.length} session(s)`);
  return { tests, loc, ...runProbes(cellDir, taskDir), ...runPerf(cellDir, loadTask(taskDir)), tokens, output, cost, sessionIDs: ids };
}

async function runCell(taskName, arm, run, opts) {
  const { stamp, model } = opts;
  const taskDir = path.join(TASKS_DIR, taskName);
  const cellDir = path.join(ROOT, 'runs', stamp, `${taskName}__${arm}__${run}`);
  if (fs.existsSync(cellDir)) {
    console.log(`skip existing ${cellDir}`);
    return;
  }
  fs.mkdirSync(cellDir, { recursive: true });
  const task = loadTask(taskDir);
  seedWorkspace(cellDir, taskDir, task);
  if (arm === 'dream') {
    fs.mkdirSync(path.join(cellDir, '.dream'), { recursive: true });
    const budget = { maxAttempts: 8, minGain: 0.5, maxWaves: 3, killStreak: 2, ...(task.budget || {}) };
    if (budget.goodEnoughMargin === undefined) budget.goodEnoughMargin = 0.5;
    const config = { eval: { gate: task.testCmd }, budget };
    if (task.objectives) config.objectives = task.objectives;
    // judgeBrief is judge-only: copying it into config.notes leaked hidden probe hints to the dream arm alone.
    if (task.notes) config.notes = task.notes;
    fs.writeFileSync(path.join(cellDir, '.dream', 'config.json'), JSON.stringify(config, null, 2) + '\n');
  }
  const ticket = fs.readFileSync(path.join(taskDir, 'ticket.md'), 'utf8').trim();

  const prevMode = setMode(arm === 'dream' || arm === 'rules' ? 'full' : null);
  let events, rc;
  try {
    let args;
    // --standalone is required for cell isolation: the background service ignores the
    // spawn cwd and the first sweep landed in the main repo instead of the cells.
    // The slash command travels as message text; baseline purity rests on the absent
    // mode file (the plugin's persisted default governs silent sessions).
    if (arm === 'dream') {
      args = ['run', '--standalone', '--format', 'json', '-m', model, '--auto', `/dream ${ticket}${NO_RUN}`];
    } else {
      args = ['run', '--standalone', '--format', 'json', '-m', model, '--auto', `${ticket}${NO_RUN}`];
    }
    console.log(`run ${taskName} ${arm} #${run} -> ${cellDir}`);
    const timeoutSec = arm === 'dream' ? 3600 : 900;
    ({ events, ...rc } = await runOpencode(args, timeoutSec, arm === 'dream' ? 600 : 180, cellDir));
  } finally {
    setMode(prevMode);
  }
  fs.writeFileSync(path.join(cellDir, 'events.ndjson'), events.map((e) => JSON.stringify(e)).join('\n'));
  if (rc.stderr.trim()) fs.writeFileSync(path.join(cellDir, 'stderr.txt'), rc.stderr);
  const scored = scoreCell(cellDir, taskDir, events);
  const cell = { task: taskName, arm, run, model, stamp, rc, ...scored, durationMs: rc.wallMs, timestamp: new Date().toISOString() };
  fs.writeFileSync(path.join(cellDir, 'cell.json'), JSON.stringify(cell, null, 2));
  console.log(`  done: tests ${cell.tests.pass}/${cell.tests.total}, loc ${cell.loc.loc}, tokens ${cell.tokens}, ${Math.round(cell.durationMs / 1000)}s`);
  return !events.length ? 'no-events' : 'ok';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const tasks = taskNames(opts.tasks);
  const arms = opts.arms.split(',');
  const stamp = opts.stamp || new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  fs.mkdirSync(path.join(ROOT, 'runs', stamp), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'runs', stamp, 'meta.json'), JSON.stringify({ ...opts, tasks, arms }, null, 2));

  const cells = [];
  for (const arm of arms) for (const taskName of tasks) for (let run = 1; run <= opts.runs; run++) cells.push({ taskName, arm, run });
  for (let i = 0; i < cells.length; i += opts.concurrency) {
    const batch = cells.slice(i, i + opts.concurrency);
    const statuses = await Promise.all(batch.map((c) => runCell(c.taskName, c.arm, c.run, { ...opts, stamp })));
    if (statuses.every((s) => s === 'no-events')) {
      console.error(`aborting: ${statuses.length} cell(s) produced no events — CLI or provider is broken`);
      process.exit(2);
    }
  }
  console.log(`\nstamp: ${stamp} (${cells.length} cells)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
