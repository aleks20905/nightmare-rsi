# dream-rsi benchmark results

Campaign log of the benchmark rounds, newest protocol last. Every number is
machine-generated: the per-stamp tables live next to this file as
`<stamp>-report.md` / `<stamp>-summary.json`, the SVGs in `assets/`.
Reproduce with the commands in the main README.

## The premium trajectory (dream tokens vs baseline tokens, same correctness everywhere)

| round | protocol | mean premium | what changed |
|---|---|---|---|
| full2 | within-lineage refines + config bug | **~24×** (and 3 of 4 cells wasted 1.5–2.2M each hunting the harness) | original |
| fix1 | beam branching + unconditional config | ~15× | prune + re-branch from survivors |
| fix3 | + orchestrator economy, attempts never in main session, waves=2 (5 attempts) | **~13×** | session shapes; slugify 3.62M→0.91M, token-bucket 4.33M→1.34M |
| fix4 | + ≤15-turn sprint cap per attempt | 1.41M single cell (different model — not cleanly comparable) | cap unproven |

Full tables: [`fix3+base3-report.md`](fix3+base3-report.md) (current headline),
[`full2-report.md`](full2-report.md) (before), [`base3-report.md`](base3-report.md)
(baseline variance, 3 runs/task), campaign logs `fix*.log`.

## What the rounds taught

- **~91% of dream tokens are cache-reads** — the premium is turn-count ×
  context size, not output. Session shape is the main lever: one long session
  is the most expensive shape there is (a 59-turn orchestrator that
  implemented everything itself cost 2.86M; the same round with short
  subagent sessions costs ~0.9–1.4M).
- **Judge rubrics drift between rounds** — an absolute early-stop threshold
  (≥9) never fired because wave-0 winners scored 8.2–9.2 depending on the
  round. Fixed with a scale-free margin rule.
- **Difficulty screen (null result):** the 4 new tasks (month-clamp,
  iso-week, lru-evict, scan-remove — hidden probes, verified against
  reference impls, ~110–130k baseline) were swept by baseline 3/3 runs.
  Hardness is model-relative; these stay as cheap infrastructure.
- Correctness never regressed: 100% tests + probes on every cell of every
  generation.

## Round records

During development the self-improvement round notes lived in the working
`.dream/history/` tree (this published repo does not ship `.dream/`); their
lasting findings are the sections above and the versioned campaign reports
in `results/`.

## Hardness evidence for the four new tasks (2026-12-17)

Offline, no live model. Every new task ships a naive-good reference that
passes 100% of the public tests and fails the hidden probes — measured by
`node benchmarks/selftest.mjs` (all checks green across 12 tasks):

- job-queue bad: 8/8 public tests pass, the priority-tie probe fails
- ledger bad: 8/8 public tests pass, the hold-expiry probes fail
- router bad: 8/8 public tests pass, 4/9 probes fail
- ttl-store bad: 7/7 public tests pass, 2/9 probes fail

That proves the visible contract does not hand the task over. It does not
measure a live agent's solve rate. A live baseline sweep was attempted and
is blocked in this environment: `opencode` is not on PATH (`ENOENT` from
`opencode models`). Run it when the CLI is back:

```bash
npm run bench:run -- --tasks job-queue,ledger,router,ttl-store --arms baseline --runs 1 --stamp hardness1
npm run bench:report -- hardness1   # saturation check prints per-task headroom
```

## Suite cleanup (2026-12-18)

The eight micro-contract tasks (csv-sum, deep-get, slugify, token-bucket,
month-clamp, iso-week, lru-evict, scan-remove) were removed from
`benchmarks/tasks/` — every one was flagged SATURATED on the recorded
campaigns, and the difficulty screen had baseline sweeping them 3/3. The
suite now carries job-queue, ledger, router, ttl-store, and the new flagship
`search-engine` (a real two-round Dream-RSI build: BM25 + fuzzy + hard
index/p95/RSS budgets). The tables above stay as the historical record of
those campaigns. `bench:selftest` passes 53/53 on the cleaned suite.

The README banner is generated, not hand-drawn: `npm run bench:svg --
headline` renders `benchmarks/assets/headline.json` into
`assets/stats-banner.svg`. Update the JSON when a new campaign lands; the
per-campaign stamp mode (`bench:svg -- <stamp>`) still exists.
