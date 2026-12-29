# Benchmarks

The benchmark suite: what it measures, how to run it, and every recorded
number behind the README's claims. For the pitch, see the
[README](../README.md); for the protocol, see
[ARCHITECTURE](ARCHITECTURE.md).

## The suite

Five tasks, each with a reason to exist. Every task ships a seed stub,
public tests, hidden probes the agent never sees, a reference good and bad
implementation, and — where perf matters — a visible perf fixture with hard
budgets. `baseline` is plain opencode with the plugin off; `dream` is a full
Nightmare-RSI round with the task's objective profile.

- `search-engine`: the flagship — a local full-text search engine (BM25 with
  title boost, Unicode NFC/NFD normalization, bounded-Levenshtein fuzzy
  matching, incremental add/remove/overwrite) under hard budgets: 10k
  Markdown docs indexed <=600ms, query p95 <=8ms, RSS <=150MB, 50 planted
  targets all in top 5. Ported from a real two-round Dream-RSI build whose
  recorded tree shows the loop working end to end.
- `job-queue`: leased in-memory job queue with priorities, leases, retries,
  and dead letters.
- `ledger`: integer-cents accounts and transfers with holds, reversals, and
  idempotency keys.
- `router`: HTTP-style route matching with static, param, and wildcard
  precedence and 404 versus 405.
- `ttl-store`: per-key TTL with an injected clock, LRU capacity, and snapshot
  and restore.

The eight micro-contract tasks of the first campaigns (csv-sum, deep-get,
slugify, token-bucket, month-clamp, iso-week, lru-evict, scan-remove) were
removed on 2026-12-18: the recorded campaigns flagged every one SATURATED
(baseline swept them 3/3), so they carried no exploration signal. Their
campaign reports stay versioned in `results/` and
[`RESULTS.md`](../benchmarks/RESULTS.md) as the historical record.

Every bad reference passes all public tests and still fails hidden probes,
so a swept gate alone never proves a task done. Hidden probes also carry
load cases the public tests cannot see — delete churn (1000 removes over a
df=3000 term) and large-vocab fuzzy=2 queries — so a branch that "speeds up"
by silently dropping behavior at scale dies at scoring time. Live solve
rates on the new suite have not been measured yet: the `opencode` CLI was
unavailable in the environment used to build this repository.

## Commands

```bash
npm run bench:selftest                         # verify all tasks offline
npm run bench:run    -- --tasks search-engine --arms baseline,dream --stamp smoke
npm run bench:report -- fix3+base3
npm run bench:svg    -- headline
```

`bench:selftest` checks every task: the seed fails public tests and probes,
the good reference passes both, the bad reference passes public tests and
fails at least one hidden probe, and perf prints finite times where present.
The aggregate report includes a saturation check that flags tasks whose arms
all sit at the ceiling, because a task everyone sweeps cannot give real
exploration signal.

The suite is versioned in git (`benchmarks/tasks`, the harness `.mjs`
files, and the per-stamp reports in `benchmarks/results`). Only raw run
exports in `benchmarks/runs/` stay local and gitignored. The README banner
is generated, not hand-drawn: `bench:svg -- headline` renders
`benchmarks/assets/headline.json` into `assets/stats-banner.svg` — update
the JSON when a new campaign lands; the per-campaign stamp mode still
exists.

## The flagship, in full

`search-engine`, recorded two-round tree, 10k Markdown docs. The hard 150MB
memory gate arrived between the rounds: round 1 ran uncapped, round 2 had to
clear it.

| | index | query p95 | RSS | verdict |
| --- | --- | --- | --- | --- |
| round 1, all attempts | 374–536 ms | 0.3–4.1 ms | 246–289 MB | no memory cap existed yet |
| round 1 winner | 374 ms | 0.3 ms | 246 MB | judge 7.75 |
| round 2 winner (ships) | **177 ms** | **0.3 ms** | **132 MB** | judge **8.5** — under the new hard gate, every test green |

Round 2 doubled the index speed (**2.1×**) and cut memory **47%** with
correctness untouched — the loop absorbed a tightened constraint and came
out faster anyway: 13/13 tests, 50/50 planted targets, zero dependencies,
591 LOC. A no-plugin `search-engine` baseline cell joins the comparison
tables the day the opencode CLI allows a live run.

### The catch: gaming the gate gets loud, not quiet

Round 1 ran on a contradictory test contract, and every gate-passing branch
survived by gaming it — a hidden `limit: 100` default to dodge an IDF
assertion, negative IDF where the rubric demanded the standard formula,
accented body hits silently dropped. Nothing stopped them; the gate said
pass. But the loop forced each cheat into its own record: every attempt
left a `shortcut:` comment naming its workaround (surfaced by `/dream-debt`),
the judge's frozen no-hacks rubric docked the winner's robustness score to
2.5/4 even as it topped speed, and the routes were condemned in the retired
list before the round closed. The pattern exposed the real culprit too —
the harness's own tests contradicted the spec — so the contract was
repaired, and round 2's honest rebuilds, every shortcut removed, outscored
every cheat: 8.5 versus 7.75. Prevention is impossible; visibility is not —
a cheat that cannot hide cannot win for long.

## Dream vs. no-plugin baseline

The only live gen-0 comparison on record is the `fix3+base3` campaign on
the (since removed) micro-contract suite — 4 tasks, baseline mean of 3 runs
vs. 1 dream round, 100% correctness on both arms, dream at −23% source LOC,
+35% runtime perf on the perf-gated task, ~13× tokens and ~6× wall time.
The first protocol generation measured ~24× tokens and ~10× wall time; the
full premium trajectory (session-shape changes that cut it) is recorded in
[`RESULTS.md`](../benchmarks/RESULTS.md).
