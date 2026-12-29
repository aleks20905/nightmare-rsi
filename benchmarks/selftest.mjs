import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTask, scoreWorkspace, runProbes, runPerf, countLoc, sessionTokens } from './score.mjs';
import { taskSaturation } from './saturation.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TASKS_DIR = path.join(ROOT, 'tasks');

function workspace(taskName, implFile) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dream-selftest-'));
  const taskDir = path.join(TASKS_DIR, taskName);
  fs.cpSync(path.join(taskDir, 'seed'), dir, { recursive: true });
  fs.cpSync(path.join(taskDir, 'tests'), path.join(dir, 'tests'), { recursive: true });
  if (fs.existsSync(path.join(taskDir, 'perf'))) fs.cpSync(path.join(taskDir, 'perf'), path.join(dir, 'perf'), { recursive: true });
  const task = loadTask(taskDir);
  if (implFile) {
    const impl = fs.readFileSync(path.join(taskDir, 'reference', implFile), 'utf8');
    fs.writeFileSync(path.join(dir, task.entry), impl);
  }
  return { dir, taskDir, task };
}

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'ok' : 'FAIL'}  ${label}`);
  if (!ok) failures++;
};

for (const taskName of fs.readdirSync(TASKS_DIR).filter((n) => fs.existsSync(path.join(TASKS_DIR, n, 'task.json'))).sort()) {
  const taskDir = path.join(TASKS_DIR, taskName);
  const task = loadTask(taskDir);
  const hasRef = fs.existsSync(path.join(taskDir, 'reference/good.js')) && fs.existsSync(path.join(taskDir, 'reference/bad.js'));
  check(hasRef, `${taskName}: has reference/good.js and reference/bad.js`);
  check(fs.existsSync(path.join(taskDir, 'probes/probe.test.js')), `${taskName}: has probes/probe.test.js`);
  if (!hasRef) continue;

  const seed = workspace(taskName, null);
  const s = scoreWorkspace(seed.dir, taskDir);
  const sp = runProbes(seed.dir, taskDir);
  check(s.tests.fail > 0, `${taskName}: seed fails public tests (${s.tests.fail} failures)`);
  check(sp.probes.ran && !sp.probes.crashed && sp.probes.fail > 0, `${taskName}: probes fail on seed`);

  const good = workspace(taskName, 'good.js');
  const g = scoreWorkspace(good.dir, taskDir);
  const gp = runProbes(good.dir, taskDir);
  check(g.tests.ran && g.tests.pass === g.tests.total, `${taskName}: good passes all ${g.tests.total} tests`);
  check(gp.probes.ran && !gp.probes.crashed && gp.probes.total > 0 && gp.probes.pass === gp.probes.total, `${taskName}: good passes all ${gp.probes.total} probes`);
  check(g.loc.loc > 0, `${taskName}: loc counted (${g.loc.loc})`);

  const bad = workspace(taskName, 'bad.js');
  const b = scoreWorkspace(bad.dir, taskDir);
  const bp = runProbes(bad.dir, taskDir);
  check(b.tests.fail > 0 || bp.probes.fail > 0, `${taskName}: bad impl caught (tests fail ${b.tests.fail}, probes fail ${bp.probes.fail})`);
  check(bp.probes.ran && !bp.probes.crashed && bp.probes.fail > 0, `${taskName}: bad impl fails at least one probe`);

  if (task.perf?.cmd) {
    const perf = runPerf(good.dir, task);
    check(typeof perf.perfMs === 'number' && Number.isFinite(perf.perfMs), `${taskName}: good perf finite msPerRun (${perf.perfMs})`);
  }
}

check(countLoc('/* block\ncomment */\nconst a = 1; // trailing') === 1, 'loc: block + line comments excluded');
check(countLoc('  \n\n') === 0, 'loc: blank lines excluded');

const sat = taskSaturation([
  { task: 'easy', arm: 'baseline', passRate: 1, probeRate: 1 },
  { task: 'easy', arm: 'dream', passRate: 1, probeRate: 1 },
  { task: 'hard', arm: 'baseline', passRate: 0.6, probeRate: 0.5 },
  { task: 'hard', arm: 'dream', passRate: 0.9, probeRate: 0.8 },
  { task: 'noprobe', arm: 'baseline', passRate: 1, probeRate: null },
  { task: 'noprobe', arm: 'dream', passRate: 1, probeRate: null },
]);
check(sat.easy.saturated === true, 'saturation: ceiling task flagged');
check(sat.hard.saturated === false && Math.abs(sat.hard.passHeadroom - 0.1) < 1e-9, 'saturation: headroom task not flagged');
check(sat.noprobe.saturated === true && sat.noprobe.reasons.includes('no-probes'), 'saturation: no-probe ceiling task flagged');

const probeExport = path.join(ROOT, 'runs', '.selftest-export.json');
if (fs.existsSync(probeExport)) {
  const t = sessionTokens(probeExport);
  check(typeof t.tokens === 'number' && t.tokens > 0, `tokens: parsed from export (${t.tokens})`);
} else {
  console.log('skip sessionTokens (no runs/.selftest-export.json)');
}

console.log(failures ? `\n${failures} selftest failure(s)` : '\nall scorers verified');
process.exit(failures ? 1 : 0);
