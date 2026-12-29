import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const COLORS = { baseline: '#8b949e', dream: '#2da44e', rules: '#d9822b' };
const GRAY = '#8b949e';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function meanOverTasks(summary, arm, key) {
  const base = summary.rows.filter((r) => r.arm === 'baseline');
  const armRows = summary.rows.filter((r) => r.arm === arm);
  const tasks = base.map((b) => b.task).filter((t) => armRows.some((a) => a.task === t));
  const vals = [];
  for (const t of tasks) {
    const b = base.find((r) => r.task === t);
    const a = armRows.find((r) => r.task === t);
    if (!b || !a || !b[key]) continue;
    vals.push((a[key] / b[key]) * 100);
  }
  return { pct: vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null, n: vals.length };
}

function statBlock(x, label, value, color) {
  return `<text x="${x}" y="86" font-size="52" font-weight="700" fill="${color}" text-anchor="middle">${esc(value)}</text>
<text x="${x}" y="112" font-size="15" fill="${GRAY}" text-anchor="middle">${esc(label)}</text>`;
}

// The headline banner: big recorded numbers with their provenance line, fed by
// assets/headline.json (committed, update it when a new campaign lands).
// The stamp mode stays the per-campaign percentage banner.
function headlineBanner(data) {
  const W = 900, H = 190;
  const stats = (data.stats ?? []).filter((s) => s.value && s.label);
  if (!stats.length) return null;
  const step = W / stats.length;
  const blocks = stats.map((s, i) => statBlock(step * (i + 0.5), s.label, s.value, s.color || COLORS.dream)
    .replace('y="86"', 'y="118"').replace('y="112"', 'y="144"')).join('\n');
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">
<rect width="${W}" height="${H}" rx="12" fill="#0d1117"/>
<text x="${W / 2}" y="38" font-size="17" font-weight="700" fill="#e6edf3" text-anchor="middle">${esc(data.title || '')}</text>
<text x="${W / 2}" y="60" font-size="12" fill="${GRAY}" text-anchor="middle">${esc(data.subtitle || '')}</text>
${blocks}
</svg>`;
}

function pctOfBase(summary, arm, key, dir) {
  const { pct, n } = meanOverTasks(summary, arm, key);
  if (pct === null) return { label: 'n/a', color: GRAY, n };
  const v = Math.round(pct - 100);
  const better = dir === 'less' ? v <= 0 : v >= 0;
  return { label: `${Math.abs(v)}% ${dir === 'less' ? 'less' : 'more'}`, value: `${v > 0 ? '+' : ''}${v}%`, color: better ? COLORS[arm] : '#d9822b', n };
}

function banner(summary) {
  const arms = summary.rows.map((r) => r.arm).filter((a) => a !== 'baseline');
  const arm = arms.includes('dream') ? 'dream' : arms[0];
  if (!arm) return null;
  const tokens = pctOfBase(summary, arm, 'tokens', 'less');
  const loc = pctOfBase(summary, arm, 'loc', 'less');
  const time = pctOfBase(summary, arm, 'durationMs', 'less');
  const bases = summary.rows.filter((r) => r.arm === 'baseline');
  const armRows = summary.rows.filter((r) => r.arm === arm);
  const pp = [];
  for (const b of bases) {
    const a = armRows.find((r) => r.task === b.task);
    if (a) pp.push((a.passRate - b.passRate) * 100);
  }
  const ppMean = pp.length ? pp.reduce((x, y) => x + y, 0) / pp.length : null;
  const ppLabel = ppMean === null ? 'n/a' : `${ppMean >= 0 ? '+' : ''}${Math.round(ppMean)}pp`;
  const ppColor = ppMean !== null && ppMean >= 0 ? COLORS[arm] : '#d9822b';
  const model = summary.meta?.model || '';
  const n = summary.cells.length;
  const subtitle = `dream-rsi vs no-plugin baseline · ${esc(model)} · ${n} cells · ${summary.stamp}`;

  const W = 900, H = 170;
  const hasLoc = loc.label !== 'n/a', hasTok = tokens.label !== 'n/a', hasTime = time.label !== 'n/a';
  const stats = [
    { on: true, label: 'tests pass', value: ppLabel, color: ppColor },
    { on: hasLoc, label: 'source LOC', value: loc.value || 'n/a', color: loc.color },
    { on: hasTok, label: 'tokens', value: tokens.value || 'n/a', color: tokens.color },
    { on: hasTime, label: 'time', value: time.value || 'n/a', color: time.color },
  ].filter((s) => s.on);
  const step = W / stats.length;
  const blocks = stats.map((s, i) => statBlock(step * (i + 0.5), s.label, s.value, s.color)).join('\n');
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">
<rect width="${W}" height="${H}" rx="12" fill="#0d1117"/>
<text x="${W / 2}" y="34" font-size="14" fill="${GRAY}" text-anchor="middle">${subtitle}</text>
${blocks}
</svg>`;
}

function perTaskBars(summary) {
  const arms = ['baseline', ...new Set(summary.rows.map((r) => r.arm).filter((a) => a !== 'baseline'))];
  const tasks = [...new Set(summary.rows.map((r) => r.task))];
  const metrics = [
    { key: 'loc', label: 'source LOC', fmt: (v) => v.toFixed(0), less: true },
    { key: 'tokens', label: 'tokens', fmt: (v) => `${Math.round(v / 1000)}k`, less: true },
    { key: 'durationMs', label: 'time (s)', fmt: (v) => `${(v / 1000).toFixed(0)}s`, less: true },
  ];
  const hasPerf = summary.rows.some((r) => r.perfMs !== null && r.perfMs !== undefined);
  if (hasPerf) metrics.splice(1, 0, { key: 'perfMs', label: 'perf (ms)', fmt: (v) => (v == null ? '' : v.toFixed(2)), less: true });
  const groupW = hasPerf ? 260 : 190, padL = 130, padT = 70, barW = 34, gap = 8;
  const W = padL + tasks.length * groupW + 40;
  const H = padT + 240 + 50;
  const baseVal = (key) => Math.max(...summary.rows.filter((r) => r.arm === 'baseline').map((r) => r[key]).filter((v) => typeof v === 'number'), 1);
  let out = [];
  out.push(`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">`);
  out.push(`<text x="${W / 2}" y="28" font-size="15" font-weight="600" fill="${GRAY}" text-anchor="middle">Per task: every arm vs baseline (${esc(summary.meta?.model || '')})</text>`);
  let lx = padL;
  for (const a of arms) {
    out.push(`<rect x="${lx}" y="44" width="12" height="12" rx="2" fill="${COLORS[a] || GRAY}"/><text x="${lx + 17}" y="54" font-size="12" fill="${GRAY}">${esc(a)}</text>`);
    lx += 24 + a.length * 7.2 + 18;
  }
  const axisY = padT + 200;
  out.push(`<line x1="60" y1="${axisY}" x2="${W - 20}" y2="${axisY}" stroke="${GRAY}" stroke-opacity="0.55"/>`);
  tasks.forEach((task, ti) => {
    const cx = padL + ti * groupW;
    out.push(`<text x="${cx + groupW / 2 - 30}" y="${axisY + 20}" font-size="13" fill="${GRAY}" text-anchor="middle">${esc(task)}</text>`);
    metrics.forEach((m, mi) => {
      const mx = cx + mi * 60;
      const scale = baseVal(m.key);
      arms.forEach((arm, ai) => {
        const row = summary.rows.find((r) => r.task === task && r.arm === arm);
        if (!row) return;
        const v = row[m.key];
        const h = Math.max(3, Math.min(190, (v / scale) * 190));
        const x = mx + ai * (barW + gap) - 20;
        const y = axisY - h;
        out.push(`<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="2" fill="${COLORS[arm] || GRAY}"/>`);
        out.push(`<text x="${x + barW / 2}" y="${y - 5}" font-size="10" fill="${COLORS[arm] || GRAY}" text-anchor="middle">${m.fmt(v)}</text>`);
      });
      out.push(`<text x="${mx + 30}" y="${axisY + 16}" font-size="10" fill="${GRAY}" opacity="0.8" text-anchor="middle">${esc(m.label)}</text>`);
    });
  });
  const base = summary.rows.find((r) => r.arm === 'baseline');
  if (base) {
    out.push(`<text x="20" y="${H - 10}" font-size="11" fill="${GRAY}" opacity="0.8">Gray bars are the no-plugin baseline (scale = baseline max per metric). ${esc(String(summary.meta?.runs || 1))} run(s) per cell.</text>`);
  }
  out.push('</svg>');
  return out.join('\n');
}

function main() {
  const stamp = process.argv[2];
  if (!stamp) { console.error('usage: node render.mjs <stamp | headline>'); process.exit(1); }
  fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
  if (stamp === 'headline') {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'headline.json'), 'utf8'));
    const b = headlineBanner(data);
    if (!b) { console.error('headline.json has no stats'); process.exit(1); }
    fs.writeFileSync(path.join(ROOT, 'assets', 'stats-banner.svg'), b);
    console.log('wrote assets/stats-banner.svg (headline)');
    return;
  }
  const summary = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', `${stamp}-summary.json`), 'utf8'));
  const b = banner(summary);
  if (b) {
    fs.writeFileSync(path.join(ROOT, 'assets', 'stats-banner.svg'), b);
    console.log('wrote assets/stats-banner.svg');
  } else console.log('no non-baseline arm; skipped banner');
  fs.writeFileSync(path.join(ROOT, 'assets', 'per-task-bars.svg'), perTaskBars(summary));
  console.log('wrote assets/per-task-bars.svg');
}

main();
