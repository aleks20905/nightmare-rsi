import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['tests', 'node_modules', '.git', '.dream', 'perf', 'probes']);

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...walk(p));
    } else out.push(p);
  }
  return out;
}

function globSync(patterns, { cwd }) {
  const base = path.resolve(cwd);
  const files = walk(base).map((p) => path.relative(base, p).split(path.sep).join('/'));
  const res = [];
  for (const pattern of patterns) {
    const re = new RegExp('^' + pattern.replace(/[.+^{}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$');
    res.push(...files.filter((f) => re.test(f)));
  }
  return [...new Set(res)];
}

export function loadTask(taskDir) {
  return JSON.parse(fs.readFileSync(path.join(taskDir, 'task.json'), 'utf8'));
}

export function runTests(workspace, task) {
  let out;
  try {
    out = execFileSync('node', task.testCmd.split(' ').slice(1), {
      cwd: workspace,
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  const passM = /(?:^|\n)\s*(?:#|ℹ) pass (\d+)/.exec(out);
  const failM = /(?:^|\n)\s*(?:#|ℹ) fail (\d+)/.exec(out);
  const pass = passM ? Number(passM[1]) : 0;
  const fail = failM ? Number(failM[1]) : 0;
  const total = pass + fail;
  return { pass, fail, total, passRate: total ? pass / total : 0, ran: total > 0 };
}

export function countLoc(text) {
  return String(text || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//') && !l.startsWith('#') && l !== '*/' && !l.startsWith('*')).length;
}

export function sourceLoc(workspace, task) {
  const files = globSync(task.source, { cwd: workspace, nodir: true, ignore: ['tests/**', 'node_modules/**'] });
  const isTestFile = (f) => /[._-]test\.|\.spec\.|\.test\.|\/tests?\//.test(f);
  let loc = 0, testFiles = 0;
  for (const f of files) {
    if (isTestFile(f)) { testFiles++; continue; }
    loc += countLoc(fs.readFileSync(path.join(workspace, f), 'utf8'));
  }
  return { loc, files: files.length - testFiles, testFiles };
}

export function sessionTokens(exportFile) {
  const d = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
  let tokens = 0;
  let output = 0;
  let cost = 0;
  for (const m of d.messages || []) {
    if (m.info.role !== 'assistant') continue;
    tokens += m.info.tokens?.total || 0;
    output += m.info.tokens?.output || 0;
    cost += m.info.cost || 0;
  }
  const t = d.info?.time || {};
  return { tokens, output, cost, durationMs: t.completed && t.created ? t.completed - t.created : 0 };
}

export function scoreWorkspace(workspace, taskDir) {
  const task = loadTask(taskDir);
  const tests = runTests(workspace, task);
  const loc = sourceLoc(workspace, task);
  return { tests, loc };
}

function parsePassFail(out) {
  const passM = /(?:^|\n)\s*(?:#|ℹ) pass (\d+)/.exec(out);
  const failM = /(?:^|\n)\s*(?:#|ℹ) fail (\d+)/.exec(out);
  const pass = passM ? Number(passM[1]) : 0;
  const fail = failM ? Number(failM[1]) : 0;
  const total = pass + fail;
  return { pass, fail, total, passRate: total ? pass / total : 0, ran: total > 0 };
}

// Hidden adversarial cases. Copied into the workspace only at scoring time,
// after the agent is done, so the artifact can never tune against them.
export function runProbes(workspace, taskDir) {
  const probesDir = path.join(taskDir, 'probes');
  if (!fs.existsSync(probesDir)) return { probes: { pass: 0, fail: 0, total: 0, passRate: 0, ran: false } };
  fs.cpSync(probesDir, path.join(workspace, 'probes'), { recursive: true });
  const task = loadTask(taskDir);
  const cmd = (task.probeCmd || 'node --test probes/probe.test.js').split(' ');
  let out;
  try {
    out = execFileSync(cmd[0], cmd.slice(1), { cwd: workspace, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
  }
  const p = parsePassFail(out);
  if (!p.ran) return { probes: { pass: 0, fail: 0, total: 0, passRate: 0, ran: true, crashed: true } };
  return { probes: p };
}

export function runPerf(workspace, task) {
  if (!task.perf?.cmd) return { perfMs: null };
  let out;
  try {
    out = execFileSync('node', task.perf.cmd.split(' ').slice(1), { cwd: workspace, encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    out = String(e.stdout || '') + String(e.stderr || '');
    const m = /msPerRun[":\s]+([\d.]+)/.exec(out);
    return { perfMs: m ? Number(m[1]) : null };
  }
  try {
    const j = JSON.parse(out.trim().split('\n').pop());
    return { perfMs: typeof j.msPerRun === 'number' ? j.msPerRun : null };
  } catch {
    const m = /msPerRun[":\s]+([\d.]+)/.exec(out);
    return { perfMs: m ? Number(m[1]) : null };
  }
}
