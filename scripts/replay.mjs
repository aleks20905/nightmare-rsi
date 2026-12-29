#!/usr/bin/env node
// Deterministic off-policy replay of recorded rounds (dream-policy §2) under the candidate
// allocation grid — replaces unauditable LLM grid arithmetic with a printed, reproducible table.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseRetired, parsePardons, blocks, condemnedShare } from './retired.mjs';

const dreamDir = process.argv[2] ?? '.dream';
const warn = (m) => process.stderr.write(`warning: ${m}\n`);

// Current allocation and condemned mechanisms come from .dream/policy.md (absent → B=W=K=1, nothing condemned).
const policy = existsSync(path.join(dreamDir, 'policy.md')) ? readFileSync(path.join(dreamDir, 'policy.md'), 'utf8') : '';
const section = (md, name) => {
  const i = md.indexOf(`## ${name}`);
  if (i < 0) return '';
  const rest = md.slice(i);
  const j = rest.indexOf('\n## ', 1);
  return j < 0 ? rest : rest.slice(0, j);
};
const blacklist = [...section(policy, 'Direction blacklist').matchAll(/^- (.+?)(?=\s*[\u2014:]|\s*$)/gm)].map((m) => m[1].trim());
// Condemned matching is tag-first (an attempt's `mechanisms` array vs an entry's tags — paraphrase-proof);
// the name substring is the fallback for tag-less records, mechanism label first, proposal after.
const num = (n) => Number((policy.match(new RegExp(`${n}:\\s*(\\d+)`)) ?? [])[1] ?? 1);
const current = { B: num('branches'), W: num('waves'), K: num('beam') };

// Pools disagree by task shape, so the policy may scope an allocation to one evaluator pool
// ('## Task budgets' lines, `pool <hash>: B=n W=n K=n`); a pool replays against its own line, not the global.
const taskBudgets = new Map();
for (const m of section(policy, 'Task budgets').matchAll(/^pool (\S+): B=(\d+) W=(\d+) K=(\d+)$/gm)) {
  taskBudgets.set(m[1], { B: +m[2], W: +m[3], K: +m[4] });
}

const retiredPath = path.join(dreamDir, 'retired.md');
let retired = [];
let pardons = [];
if (existsSync(retiredPath)) {
  try {
    const text = readFileSync(retiredPath, 'utf8');
    retired = parseRetired(text);
    pardons = parsePardons(text);
  } catch (e) { process.stderr.write(`retired.md: ${e.message}\n`); process.exit(1); }
}

const groups = new Map(); // rounds pool by evaluator hash; scores under different rubrics never mix
const hist = path.join(dreamDir, 'history');
for (const d of existsSync(hist) ? readdirSync(hist) : []) {
  const f = path.join(hist, d, 'raw_scores.json');
  if (!existsSync(f)) continue;
  try {
    const r = JSON.parse(readFileSync(f, 'utf8'));
    groups.set(r.evaluator?.hash ?? 'no-evaluator', [...(groups.get(r.evaluator?.hash ?? 'no-evaluator') ?? []), r]);
  } catch { warn(`invalid JSON skipped: ${f}`); } // recorded pain: hand-written raw_scores can be invalid
}

// One round under (B, W, K): wave 0 buys the top min(B, branches recorded) clean attempts; each later
// wave buys the best recorded child of every top-K survivor (following "parent"; parentless trees fall
// back to the best recorded attempt not yet bought); stopping is blacklist-only; the bought set is a
// subset of the recorded attempts, so total buys never exceed the round's recorded attempt count.
// shortcut: wave-0 buys rank by recorded score — hindsight that systematically favors concentrated
// budgets (a live round cannot know which branch is best; width is insurance the replay never prices).
// Upgrade to wave-0 subsets averaged over random picks or recorded proposal order before trusting any
// B=1-beats-width verdict; until then treat flat-pool "B=1 is optimal" as an upper bound on B, not a
// knock on parallel beams.
function replay(r, B, W, K) {
  const A = r.attempts ?? {};
  const keys = Object.keys(A);
  const val = (k) => A[k].combined ?? 0;
  const rank = (ks) => ks.sort((x, y) => val(y) - val(x) || (x < y ? -1 : x > y ? 1 : 0));
  const label = (k) => A[k].mechanism ?? A[k].proposal ?? '';
  const bad = (k) => blacklist.some((m) => label(k).includes(m)) || blocks(retired, label(k), pardons, A[k].mechanisms ?? []);
  const w0 = rank(keys.filter((k) => !A[k].parent && !bad(k))).slice(0, B);
  const bought = new Set(w0);
  const parented = keys.some((k) => A[k].parent);
  let beam = w0.slice(0, K);
  for (let w = 1; w < W && beam.length; w++) {
    const buys = [];
    for (const s of beam) {
      if (bought.size >= keys.length) break; // budget cap: never more buys than recorded attempts
      const next = rank(keys.filter((k) => !bought.has(k) && !buys.includes(k) && !bad(k)
        && (parented ? A[k].parent === s : true)))[0];
      if (next) { buys.push(next); bought.add(next); }
    }
    if (!buys.length) break;
    beam = rank([...beam, ...buys]).slice(0, K);
  }
  return bought.size
    ? { score: Math.max(...[...bought].map(val)) - 0.05 * Math.max(0, w0.length - 1), bought: bought.size }
    : { score: 0, bought: 0 };
}

const fmt = (n) => n.toFixed(3);
const count = (g) => g.reduce((n, r) => n + Object.keys(r.attempts ?? {}).length, 0);
const cell = (g, B, W, K) => {
  let s = 0, b = 0;
  for (const r of g) { const c = replay(r, B, W, K); s += c.score; b += c.bought; }
  return { s: s / g.length, b: b / g.length };
};

if (!groups.size) {
  console.log('no recorded rounds to replay (no readable raw_scores.json under the pool)');
  console.log('winner: kept current (no recorded rounds)');
} else {
  const voteKey = (a) => `B=${a.B} W=${a.W} K=${a.K}`;
  const votes = new Map(); // majority over the pools' wanted allocations decides the global — a split no longer deadlocks it
  const addVote = (a) => votes.set(voteKey(a), { n: (votes.get(voteKey(a))?.n ?? 0) + 1, alloc: a });
  const poolBudgets = []; // [hash, allocation] per pool whose own best differs from the global winner
  const verdictSet = new Set(), poolLines = []; // per-pool verdicts, joined into the split reason line
  for (const hash of [...groups.keys()].sort()) { // sorted: the joined disagree line must be portable, not readdirSync order
    const g = groups.get(hash);
    const best = Math.max(...g.flatMap((r) => Object.values(r.attempts ?? {}).map((a) => a.combined ?? 0)));
    console.log(`pool ${hash}: ${g.length} rounds, ${count(g)} attempts, best recorded ${fmt(best)}`);
    if (g.length < 2 || count(g) < 5) console.log('evidence: weak pool (<2 rounds or <5 attempts); any promotion is provisional');
    // the envelope: deepest wave and widest wave-0 on record — grid cells beyond it cannot pay,
    // and deterministic replay cannot discover them; only probe rounds (budget.probe) extend it
    const poolKeys = g.flatMap((r) => Object.keys(r.attempts ?? {}));
    const waveIdx = poolKeys.map((k) => (k.match(/_a(\d+)/) ?? [])[1]).filter(Boolean).map(Number);
    const envWaves = waveIdx.length ? Math.max(...waveIdx) + 1 : 1;
    const envBranches = Math.max(0, ...g.map((r) => {
      const A = r.attempts ?? {};
      const w0 = Object.keys(A).filter((k) => /_a0$/.test(k));
      return w0.length || Object.keys(A).filter((k) => !A[k].parent).length;
    }));
    console.log(`envelope: waves<=${envWaves}, branches<=${envBranches} (grid cells beyond the recorded envelope cannot pay; probe rounds extend it)`);
    const rows = [];
    for (const B of [1, 2, 3, 4, 6]) for (const W of [1, 2, 3, 4]) for (const K of [1, 2, 3]) rows.push({ B, W, K, ...cell(g, B, W, K) });
    rows.sort((a, b) => b.s - a.s || a.B - b.B || a.W - b.W || a.K - b.K);
    for (const r of rows) console.log(`B=${r.B} W=${r.W} K=${r.K} score=${fmt(r.s)}`);
    // quality-vs-attempts (sample efficiency): the best score reachable within each mean-attempt budget
    for (const n of [...new Set(rows.map((r) => r.b))].sort((x, y) => x - y)) {
      const fit = rows.filter((r) => r.b <= n);
      const best = fit.reduce((m, r) => Math.max(m, r.s), 0);
      const who = [...fit].sort((a, b) => b.s - a.s || a.B - b.B || a.W - b.W || a.K - b.K)[0];
      console.log(`curve attempts<=${n} best=${fmt(best)} (B=${who.B} W=${who.W} K=${who.K})`);
    }
    const cur = taskBudgets.get(hash) ?? current;
    const curScore = cell(g, cur.B, cur.W, cur.K).s;
    console.log(`current B=${cur.B} W=${cur.W} K=${cur.K} score=${fmt(curScore)}`);
    const top = rows[0];
    const verdict = top.s > curScore ? `promoted ${voteKey(top)}` : 'kept current';
    console.log(`pool winner: ${verdict}`);
    verdictSet.add(verdict);
    poolLines.push(`${hash} ${verdict}`);
    const promoted = verdict !== 'kept current';
    addVote(promoted ? top : current); // a kept-current pool endorses the status quo, not its own override
    const poolBudget = promoted ? top : cur; // the allocation this pool should run next round
    poolBudgets.push([hash, poolBudget]);
  }
  const lifted = pardons.filter((p) => retired.some((e) => e.move === p.move));
  const orphan = pardons.filter((p) => !retired.some((e) => e.move === p.move));
  if (orphan.length) warn(`orphan pardons lift nothing (no matching retired entry): ${orphan.map((p) => p.move).join(', ')}`);
  if (lifted.length) console.log(`pardons: ${lifted.length} lifted (${lifted.map((p) => p.move).join(', ')})`);
  const share = condemnedShare(retired, [...groups.values()].flat(), pardons);
  console.log(`condemned share: ${share.condemned}/${share.tried} wave-0 mechanisms match kind: doomed entries`);
  // A promotion needs a majority of pools voting the same allocation; a split keeps the global current
  // and hands every disagreeing pool its own budget line instead of deadlocking the learning.
  const win = [...votes.values()].find((v) => v.n > groups.size / 2);
  const winnerAlloc = win ? win.alloc : current;
  const winner = win && voteKey(winnerAlloc) !== voteKey(current) ? `promoted ${voteKey(winnerAlloc)}` : 'kept current';
  const overrides = poolBudgets.filter(([, b]) => voteKey(b) !== voteKey(winnerAlloc));
  if (verdictSet.size > 1) console.log(`pools disagree: ${poolLines.join(', ')} — the global serves the majority; disagreeing pools keep their own budget lines`);
  for (const [hash, b] of overrides) console.log(`pool ${hash} budget: ${voteKey(b)}`);
  console.log(`winner: ${winner}`);
}
