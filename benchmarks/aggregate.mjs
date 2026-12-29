import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskSaturation, saturationLines } from './saturation.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RUNS_DIR = path.join(ROOT, 'runs');
const RESULTS_DIR = path.join(ROOT, 'results');

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function collect(stamp) {
  const dir = path.join(RUNS_DIR, stamp);
  const cells = [];
  for (const name of fs.readdirSync(dir)) {
    const cellFile = path.join(dir, name, 'cell.json');
    if (fs.existsSync(cellFile)) cells.push(JSON.parse(fs.readFileSync(cellFile, 'utf8')));
  }
  return cells;
}

function aggregate(cells) {
  const groups = {};
  for (const c of cells) {
    const k = `${c.task}__${c.arm}`;
    (groups[k] ??= []).push(c);
  }
  const rows = Object.entries(groups).map(([k, cs]) => {
    const perfs = cs.map((c) => c.perfMs).filter((v) => typeof v === 'number');
    const probes = cs.filter((c) => c.probes?.ran);
    return {
      task: cs[0].task,
      arm: cs[0].arm,
      runs: cs.length,
      passRate: mean(cs.map((c) => c.tests.total ? c.tests.pass / c.tests.total : 0)),
      probeRate: probes.length ? mean(probes.map((c) => c.probes.total ? c.probes.pass / c.probes.total : 0)) : null,
      perfMs: perfs.length ? mean(perfs) : null,
      loc: mean(cs.map((c) => c.loc.loc)),
      testFiles: mean(cs.map((c) => c.loc.testFiles)),
      tokens: mean(cs.map((c) => c.tokens)),
      outputTokens: mean(cs.map((c) => c.output)),
      cost: mean(cs.map((c) => c.cost)),
      durationMs: mean(cs.map((c) => c.durationMs)),
      timedOut: cs.filter((c) => c.rc?.timedOut).length,
    };
  });
  return rows;
}

function deltas(rows) {
  const out = [];
  const tasks = [...new Set(rows.map((r) => r.task))];
  for (const task of tasks) {
    const base = rows.find((r) => r.task === task && r.arm === 'baseline');
    for (const arm of [...new Set(rows.map((r) => r.arm))]) {
      if (arm === 'baseline') continue;
      const a = rows.find((r) => r.task === task && r.arm === arm);
      if (!a || !base) continue;
      out.push({
        task, arm,
        passRatePP: (a.passRate - base.passRate) * 100,
        probePP: a.probeRate !== null && base.probeRate !== null ? (a.probeRate - base.probeRate) * 100 : null,
        perfPct: a.perfMs !== null && base.perfMs ? ((a.perfMs - base.perfMs) / base.perfMs) * 100 : null,
        locPct: base.loc ? ((a.loc - base.loc) / base.loc) * 100 : null,
        tokensPct: base.tokens ? ((a.tokens - base.tokens) / base.tokens) * 100 : null,
        durationPct: base.durationMs ? ((a.durationMs - base.durationMs) / base.durationMs) * 100 : null,
      });
    }
  }
  return out;
}

function fmt(pct) {
  if (pct === null || Number.isNaN(pct)) return 'n/a';
  const v = Math.round(pct);
  return v <= 0 ? `${-v}% less` : `${v}% more`;
}

function report(rows, deltaRows, stamp, meta) {
  const arms = [...new Set(rows.map((r) => r.arm))];
  const tasks = [...new Set(rows.map((r) => r.task))];
  const lines = [];
  lines.push(`# dream-rsi benchmark — ${stamp}`);
  lines.push('');
  lines.push(`model: \`${meta?.model || '?'}\` · runs per cell: ${meta?.runs ?? '?'} · tasks: ${tasks.length} · arms: ${arms.join(', ')}`);
  lines.push('');
  const hasProbes = rows.some((r) => r.probeRate !== null);
  const hasPerf = rows.some((r) => r.perfMs !== null);
  const head = ['task', 'arm', 'tests pass'];
  if (hasProbes) head.push('probes');
  if (hasPerf) head.push('perf');
  head.push('source LOC', 'tokens', 'time');
  lines.push(`| ${head.join(' | ')} |`);
  lines.push(`|${head.map(() => '---').join('|')}|`);
  for (const task of tasks) for (const arm of arms) {
    const r = rows.find((x) => x.task === task && x.arm === arm);
    if (!r) continue;
    const cellsOut = [task, arm, `${(r.passRate * 100).toFixed(0)}%`];
    if (hasProbes) cellsOut.push(r.probeRate === null ? '—' : `${(r.probeRate * 100).toFixed(0)}%`);
    if (hasPerf) cellsOut.push(r.perfMs === null ? '—' : `${r.perfMs.toFixed(2)}ms`);
    cellsOut.push(r.loc.toFixed(0), `${Math.round(r.tokens / 1000)}k`, `${(r.durationMs / 1000).toFixed(0)}s`);
    lines.push(`| ${cellsOut.join(' | ')} |`);
  }
  const d = deltaRows;
  if (d.length) {
    const avg = (key) => {
      const vals = d.map((x) => x[key]).filter((v) => v !== null && !Number.isNaN(v));
      return vals.length ? mean(vals) : NaN;
    };
    lines.push('');
    lines.push('## arm effect vs baseline (per task, then mean over tasks)');
    lines.push('');
    const dHead = ['task', 'arm', 'pass rate'];
    if (hasProbes) dHead.push('probes');
    if (hasPerf) dHead.push('perf');
    dHead.push('LOC', 'tokens', 'time');
    lines.push(`| ${dHead.join(' | ')} |`);
    lines.push(`|${dHead.map(() => '---').join('|')}|`);
    for (const x of d) {
      const cellsOut = [x.task, x.arm, `${x.passRatePP >= 0 ? '+' : ''}${x.passRatePP.toFixed(0)}pp`];
      if (hasProbes) cellsOut.push(x.probePP === null ? '—' : `${x.probePP >= 0 ? '+' : ''}${x.probePP.toFixed(0)}pp`);
      if (hasPerf) cellsOut.push(fmt(x.perfPct));
      cellsOut.push(fmt(x.locPct), fmt(x.tokensPct), fmt(x.durationPct));
      lines.push(`| ${cellsOut.join(' | ')} |`);
    }
    const meanCells = [`**mean**`, `**${d[0].arm}**`, `**${d[0].passRatePP >= 0 ? '+' : ''}${avg('passRatePP').toFixed(0)}pp**`];
    if (hasProbes) {
      const pp = avg('probePP');
      meanCells.push(`**${Number.isNaN(pp) ? '—' : `${pp >= 0 ? '+' : ''}${pp.toFixed(0)}pp`}**`);
    }
    if (hasPerf) meanCells.push(`**${fmt(avg('perfPct'))}**`);
    meanCells.push(`**${fmt(avg('locPct'))}**`, `**${fmt(avg('tokensPct'))}**`, `**${fmt(avg('durationPct'))}**`);
    lines.push(`| ${meanCells.join(' | ')} |`);
  }
  lines.push('');
  lines.push('## Saturation check');
  lines.push('');
  lines.push(...saturationLines(rows));
  lines.push('');
  return lines.join('\n');
}

function main() {
  const stamp = process.argv[2];
  if (!stamp) {
    const stamps = fs.readdirSync(RUNS_DIR).filter((s) => fs.existsSync(path.join(RUNS_DIR, s, 'meta.json')));
    if (!stamps.length) { console.error('no stamps with meta.json under runs/'); process.exit(1); }
    console.error(`usage: node aggregate.mjs <stamp>\nstamps: ${stamps.join('\n        ')}`);
    process.exit(1);
  }
  const stamps = stamp.split('+');
  const metas = stamps.map((s) => JSON.parse(fs.readFileSync(path.join(RUNS_DIR, s, 'meta.json'), 'utf8')));
  const meta = {
    ...metas[0],
    tasks: [...new Set(metas.flatMap((m) => m.tasks))],
    arms: [...new Set(metas.flatMap((m) => m.arms))],
  };
  const cells = stamps.flatMap(collect);
  if (!cells.length) { console.error('no cells found'); process.exit(1); }
  const rows = aggregate(cells);
  const deltaRows = deltas(rows);
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const summary = { stamp, meta, rows, saturation: taskSaturation(rows), deltas: deltaRows, cells: cells.map((c) => ({ task: c.task, arm: c.arm, run: c.run, passRate: c.tests.total ? c.tests.pass / c.tests.total : 0, loc: c.loc.loc, tokens: c.tokens, durationMs: c.durationMs, timedOut: !!c.rc?.timedOut })) };
  fs.writeFileSync(path.join(RESULTS_DIR, `${stamp}-summary.json`), JSON.stringify(summary, null, 2));
  const md = report(rows, deltaRows, stamp, meta);
  fs.writeFileSync(path.join(RESULTS_DIR, `${stamp}-report.md`), md);
  console.log(md);
}

main();
