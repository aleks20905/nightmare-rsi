# Architecture & protocol

How Nightmare RSI works in detail: the round protocol, the `.dream/`
record tree, the scoring model, and the deterministic replay engine. For
the pitch and install, see the [README](../README.md); for the benchmark
suite, see [BENCHMARKS](BENCHMARKS.md).

## The paper's three ideas

1. **Task attempts form a recorded tree.** Wave 0 opens B structurally
   different mechanisms. A beam keeps the top K survivors, and each spawns
   one cross-lineage child per wave. Every node keeps its proposal, notes,
   and measured score.
2. **History is a replay simulator.** A finished round can be traversed
   differently, with different branch subsets, orders, and stopping rules, at
   zero rerun cost because every outcome is already recorded.
3. **The exploration policy improves itself from replay evidence.** An
   explicit policy file (allocation, per-pool task budgets, stopping rules,
   direction blacklist, retry list, world constraints, diversity rules) is
   rewritten only when a candidate allocation beats the current one on the
   recorded pool. When pools disagree — flat tasks want narrow beams,
   search-shaped tasks want depth — the global allocation serves the
   majority and each disagreeing pool keeps its own measured budget in the
   policy's Task budgets section, so a split never deadlocks the learning.

## What a round does

1. **Dream the world (`world.md`).** One cheap read-only pass reads entry
   points, the surrounding code, bounded `git log --follow` history for the
   modules in scope, and earlier rounds. It writes `.dream/world.md` with
   five sections: Conventions, Hot spots, Fit constraints (Fit-W ids),
   Quality budgets (Fit-Q ids), and Anti-patterns. Quality budgets are hard,
   measurable lines set before the first attempt: perf and memory limits,
   complexity caps, and the current APIs to build on. Quality cannot quietly
   decay later. `scripts/world.mjs` validates the file and checks that every
   trap entry has its fact recorded in Anti-patterns. Rounds propose ideas
   from the backlog and history, ranking them by expected benefit, evidence,
   risk, cost, and fit, and add a pre-flight line per proposal:
   `hazard: <risk> — probe: <cheap falsification check>`. A recorded rule or
   hard line can block a route. An unrecorded hazard is a probe to run, not
   a veto.
2. **Freeze the evaluator.** `.dream/config.json` declares the gate and the
   objectives. The round derives a `judgeBrief` rubric from them and records
   its sha256 hash in every `raw_scores.json`. Judge scales drifted between
   rounds before this freeze existed, so replay pools only rounds with the
   same evaluator hash and never mixes scores across rubrics.
3. **Propose and pre-flight.** The top B ideas from `.dream/ideas.md` become
   branch proposals, one per mechanism, each citing the world fit constraint
   and the recorded history evidence that it is not a repeat. Every proposal
   also declares the attempt's `mechanisms` tags — kebab-case, shared
   vocabulary with retired entries — so a renamed repeat of a condemned move
   still blocks (tag overlap first, name substring fallback).
   `.dream/ideas.md` is a backlog with statuses (open, probing, testing,
   shipped, deferred, dropped). A deferred idea needs a `revisit if:`
   condition. A dropped idea needs a measured `reason:`. A first-glance
   doubt is a deferral, never a drop, and the backlog never deletes a line.
4. **Run the beam.** Wave 0 runs B mechanisms in parallel worktrees. Every
   later wave spawns one child per survivor, forking from the parent patch.
   Stopping is scale-free and noise-calibrated: every gate-passer is scored
   twice under the frozen rubric (objective order rotated) and the mean is
   recorded, because a pointwise 0–10 score swings ±0.5 on identical code.
   Early stop fires when the top node leads by `budget.goodEnoughMargin`
   (default 1.0). The expected-gain check stops when the best child improves
   less than `budget.minGain` (default 1.0). A lineage dies after
   `budget.killStreak` regressed children, and `budget.maxWaves` caps depth.
   Attempts run as sprint subagents that write code only in their worktree.
   A probe round (every ⌈1/`budget.exploreRate`⌉ rounds, default 0.15) runs
   one step past the policy on waves or branches and tags its record:
   deterministic replay can only value budgets inside the recorded envelope,
   so probes are the only thing that grows it.
5. **Land and route.** All recorded nodes rank together by combined score,
   and the highest lands. New pain routes by locus. A located bug goes to
   the retry list. A wrong fact about the world becomes a trap entry and
   updates `world.md`. A dead direction becomes a doomed entry with a pardon
   line. A how-you-work rule becomes a process entry. The round also updates
   `.dream/ideas.md`: the winner becomes `shipped`, failed ideas become
   `deferred` with what changed, and untried shortlist ideas return to
   `open`.
6. **Report.** The round ends with the scoreboard, the verdict, backlog
   changes, and the next task the recorded tree suggests (the paper's
   Evolving Worlds in its smallest form).

## Files in `.dream/`

```
.dream/
├── config.json        # gate, objectives, judgeBrief, adaptive budget keys (incl. exploreRate)
├── ideas.md           # exploration backlog: statuses + revisit conditions, parsed by scripts/ideas.mjs
├── retired.md         # Nightmare Augmented pain list: forbidden moves, reason, measured result, kind, optional mechanisms/scope tags; only grows
├── world.md           # dreamed world: conventions, hot spots + git history, fit constraints, quality budgets, anti-patterns
├── policy.md          # the self-improving exploration policy (allocation, per-pool Task budgets, stopping, blacklist, retry list, world constraints, diversity rules)
├── policy/log.md      # one row per promotion, corroboration, or kept-current decision
├── worktrees/         # per-branch worktrees, removed after the round
└── history/iterNNN/
    ├── raw_scores.json      # evaluator {hash, judgeBrief} + attempts map + optional "parent" per attempt + "winner" + budget {spent, saved, probe?} + stopping records (earlyStop, stopGain, killed); written through the checked writer scripts/record.mjs
    └── b<i>_a<j>/
        ├── proposal.md
        ├── notes.md         # includes a failure-class: core-idea | implementation-bug | context-trap | budget-exceeded line and any shortcut: comments
        └── eval/score.json
```

`.dream/` is created by the first round in a project and is working
state, not source — gitignored by default in projects that install the
plugin. Commit `policy.md` deliberately if teammates should share the
learned policy; this repository does not ship its own `.dream/`.

## Scoring (hybrid gate + judge)

Each attempt first passes a **gate**, the repo's test command, auto-detected
(`package.json` test, `pytest`, `cargo test`, `go test ./...`, `make test`)
or set in `.dream/config.json`. A failed gate scores 0, as failed attempts
do in the paper. Gate-passers are then ranked by a **rubric judge** (0–10)
built from the **objectives you declare**. The use case dictates the
direction, and the plugin does not impose one. A Rust CLI declares speed and
reliability. A data pipeline declares footgun-safety and throughput. A
maintained library declares readability. A branch that looks more complex is
never penalized for looks: it is judged by measured outcome only.

```json
{
  "eval": { "gate": "make bench" },
  "budget": { "maxAttempts": 8, "goodEnoughMargin": 1.0, "minGain": 1.0, "maxWaves": 3, "killStreak": 2, "exploreRate": 0.15 },
  "objectives": { "speed": "primary", "footguns": "primary", "readability": "secondary" },
  "notes": "Called millions of times a day on untrusted input; wrong answer is worse than slow."
}
```

The adaptive budget keys are optional. `goodEnoughMargin` enables the wave-0
early stop, `minGain` stops a wave whose best child improved less than the
margin over its parent, `maxWaves` is a second ceiling, and `killStreak`
kills a lineage after consecutive regressed children. Their defaults are 1.0:
a pointwise rubric score carries ±0.5 noise and every stop rule compares two
scores — each gate-passer is judged twice (rubric order rotated) and the mean
recorded, so stops fire on signal rather than variance. `exploreRate` sets
the probe cadence.

## The dreaming step (`/dream-policy`)

Recorded rounds are replayed offline, with zero model tokens, by a
deterministic script instead of model arithmetic.

`node scripts/replay.mjs` reads every `.dream/history/*/raw_scores.json` and
pools rounds by evaluator hash. Inside each hash pool it replays the
allocation grid (branches B, waves W, beam K) with exact wave semantics:
wave 0 buys the top clean attempts, each later wave buys one child per top-K
survivor following the recorded `parent` field, blacklist and retired doomed
or process entries block buys (tag overlap first), replay attempts never
exceed the recorded attempt count, and the score is best combined score
minus 0.05 per parallel branch beyond the first.

The output reports, per hash pool: the full grid, the current policy's score
(the pool's own Task budgets line when the policy carries one), an
`envelope` line (deepest wave and widest wave-0 on record — grid cells beyond
it cannot pay, and only probe rounds extend it), per-pool verdicts, a
`pools disagree` reason line when pools split, a weak-pool flag for pools
with fewer than two rounds or five attempts, the quality-vs-attempts curve
(the smallest attempt budget whose best equals the grid winner is the
sample-efficiency verdict), the condemned share, and any lifted pardons. A
promotion needs a majority of pools voting the same allocation; a split
keeps the global current and writes a `pool <hash> budget: …` line per
disagreeing pool into the policy's Task budgets section.

**Honest limit, recorded in the engine itself:** wave-0 buys rank by
recorded score — hindsight that favors concentrated budgets (a live round
cannot know which branch is best; width is insurance the replay never
prices). Treat any "B=1 beats width" verdict as an upper bound on branch
count, not evidence against parallel beams, until replay averages over
random wave-0 subsets or recorded proposal order.

## Repo layout

- `.opencode/plugins/` owns the plugin entry (`dream-rsi.mjs`) and the
  always-on rulesets per level.
- `skills/` holds the prose protocols: `dream`, `dream-policy`, `dream-review`,
  `dream-debt`, `dream-help`.
- `scripts/` holds zero-dependency Node tools: `replay.mjs` (deterministic
  replay), `record.mjs` (checked writer for `raw_scores.json`), `retired.mjs`
  (parser, validator, `--add`, `--pardon`, and the scoped `--relevant`
  listing for `retired.md`), `ideas.mjs` (parser and writer for `ideas.md`),
  and `world.mjs` (validator for `world.md` and trap consistency).
- `tests/` holds the `node:test` suite and fixtures (`node --test
  tests/*.test.mjs`, 67 tests, zero dependencies).
- `benchmarks/` holds the task suite, harness, selftest, and reports — see
  [BENCHMARKS](BENCHMARKS.md).
