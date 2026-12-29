---
name: dream
description: Run one Dream-RSI exploration round on a hard task — a beam of structurally different mechanisms in parallel branches, scored by a test gate then a rubric judge, recorded as a tree the next round can dream over.
argument-hint: "<task> or [lite|full|ultra|off]"
---

# Dream round

The Dream-RSI method (2026) improved an exploration policy by recording every
attempt as a tree node with its measured outcome. This skill runs one round of
that loop on a coding task: a beam search whose wave 0 opens B structurally
different mechanisms, pruned to the top K survivors after every wave, gated by
tests and ranked by a judge, all recorded under `.dream/history/`.

## 0. Setup (first round in this repo only)

1. If `.dream/` does not exist, create it: `.dream/history/`, `.dream/worktrees/`. If `.dream/` is not in `.gitignore`, add `.dream/` to `.gitignore`.
2. If `.dream/policy.md` does not exist, write it from the Default policy below. The policy is the round's configuration — never edit it mid-round; that is `/dream-policy`'s job.
3. If `.dream/retired.md` does not exist, create it with the Nightmare Augmented header, a `## Entries` heading, and no entries yet; each entry is one line `- <move> — <why> — measured: <iter/event, result> — kind: doomed|process|trap — recorded YYYY-MM-DD` (doomed entries add `— reopens if: <evidence>` before `— recorded`).
4. If `.dream/config.json` exists, read it: `{ "eval": { "gate": "<command>", "judge": "<optional command>" }, "budget": { "maxAttempts": 8 }, "objectives": { "<axis>": "primary"|"secondary"|"ignore", ... }, "notes": "<use-case brief>" }`. A `gate` command overrides auto-detection. `objectives` + `notes` declare what the use case values (e.g. speed, memory, footgun-safety, readability, compactness) and how the judge must weigh them — the user of the code decides the direction, not the default rubric.
5. If `.dream/ideas.md` does not exist, create it with the backlog header, a `## Ideas` heading, and no entries yet. Ideas are added and transitioned only through the checked writer (`echo '<json>' | node scripts/ideas.mjs .dream --add` / `--set`).

Read the task's earlier rounds before proposing anything: every `raw_scores.json` and `proposal.md` under `.dream/history/*/`. Never repeat a recorded failed mechanism for the same core-idea reason. A good idea that failed on a located bug may be retried, with the fix named in the proposal. Also read `.dream/retired.md` — the Nightmare Augmented pain list — through its scoped listing: `node scripts/retired.mjs .dream --relevant <paths the task touches>` prints the global entries plus any whose `scope:` glob overlaps the task's files, pardons hidden (their block is lifted). Read the whole file only when the task spans the whole repo; the list is append-only on disk, and the scoped listing keeps it out of the prompt's way. Only `kind: doomed` and `kind: process` entries invalidate a proposal; a `kind: trap` entry forbids a route (the naive way in), never the mechanism — route around it via the fact recorded in `world.md`, and a proposal near any boundary says which entry it avoids.

## 0.5. Dream the world (every round, before framing)

One cheap read-only session — yours, not a subagent's — dreams the repo before any branch exists. Cap it hard: at most ~20 turns or ~15k tokens, no gate runs, no edits, no test commands. Read the entry points, the surrounding code's shape, the module's git history, and the task's earlier rounds, then write `.dream/world.md` with exactly five sections:

- **Conventions** — the naming, structure, and dependency habits this codebase actually follows (not the framework's defaults).
- **Hot spots** — the files and seams the task will touch, and which of them are load-bearing. Read the module's evolution with bounded git commands: `git log --follow --oneline -- <paths>` capped at ~30 lines, `git log --oneline --grep='revert\|hotfix\|workaround' -- <paths>` capped at ~20, and `git blame` on the load-bearing lines. Record how the module evolved, which seams churned, which fixes were rushed or reverted, and which legacy APIs are still called. A fix git shows was reverted is a doomed-repeat candidate with commit evidence — evidence for a hypothesis, never an automatic ban.
- **Fit constraints** — what "good here" means beyond passing tests (e.g. single file, no new deps, matches the module's existing API shape). Number them Fit-W1, Fit-W2, ….
- **Quality budgets** — the hard quality lines set before the first attempt (the ElvUI rule: performance made optional compounds into lag nobody fixes; a budget set on day one stays). Name measurable perf or memory budgets against the task's fixture, complexity or LOC caps, and the current APIs to build on. Number them Fit-Q1, Fit-Q2, …. A budget that cannot be measured is recorded as a `shortcut:` line, never as silent hope.
- **Anti-patterns** — shapes this repo has rejected before (from `.dream/retired.md` and history) or that clash with its conventions. `kind: trap` pain lands here as the fact that was wrong: name the misleading shape, what it actually is, and the route that works.

Every branch inherits `world.md` plus the parent patch and lineage notes — and nothing else. A branch that re-runs repo-wide discovery (`ls` sweeps, greps of the harness, reading files outside its lineage) commits a scope violation: record it in that attempt's `notes.md` as a `fit-violation` cost line. Discovery happens once, in this section, never per branch.

## 1. Frame the round

Restate the task's intent and its evaluator in one paragraph:

- **Gate.** The test command every attempt must pass. Auto-detect in this order: `.dream/config.json` `eval.gate`; `package.json` `scripts.test`; `pytest`; `cargo test`; `go test ./...`; `make test`. No gate exists → say so and ask the user for one before spending the budget. An attempt that fails the gate scores 0, exactly as failed attempts score 0 in the paper.
- **Judge.** A rubric ranked 0–10. If `.dream/config.json` declares `objectives`/`notes`, derive the rubric from them, in the order and weight they declare; otherwise derive it from the task intent and the user's stated quality bar (speed, memory, simplicity, edge cases). The world's `Quality budgets` are weighted into the rubric from attempt one and no later trade can waive them. Tied gate-passers are separated by the judge. Score every gate-passer twice under the frozen rubric — two passes with the rubric's objective order rotated — and record the mean as `judge` (both raw scores go in `eval/score.json`): a pointwise 0–10 score swings ±0.5 on identical code, and every stopping rule compares two scores, so a single score lets noise fire stops. Measured beats apparent: never penalize an attempt for looking more complex — more loops, abstractions, or a worse-shaped algorithm that measures better on the declared objectives wins (think Strassen: O(n^log2 7) looked bloated and was faster).
- **Freeze the evaluator at framing.** The derived rubric is the round's `judgeBrief`. Every judged attempt is scored under that exact text, and the round records `"evaluator": { "hash": "<sha256 of the objectives block + judgeBrief>", "judgeBrief": "<the rubric, verbatim>" }` in `raw_scores.json`. Never re-derive the rubric mid-round — a re-derived rubric is a different evaluator. A later round on the same task reuses a recorded `judgeBrief` verbatim instead of re-deriving one; judge scales drifted between rounds before this freeze existed, so scores under different hashes are not comparable and replays must never mix them.
- **Pick the task from history when the ask is open-ended.** If the invocation is a direction rather than a spec ("improve X", "continue"), do not invent a task silently: pick it from the recorded tree — a harder variant of what the last round left unsolved (its recorded risks, its lowest-scored mechanisms whose failure reason is not yet understood, its deferred items), and say which recorded evidence picked it. This is the paper's Evolving Worlds in its smallest form: the task list itself evolves from the recorded history instead of being chosen ad hoc.

Budget comes from the level of this invocation or the policy — wave-0 width B, beam width K, waves W:

| level | B (wave 0) | K (beam) | W (waves) | attempts |
|---|---|---|---|---|
| lite | 2 | 1 | 2 | 3 |
| full | 3 | 2 | 3 | 7 |
| ultra | 4 | 2 | 3 | 8 |

`.dream/policy.md` may override the level with `branches` / `beam` / `waves` (e.g. branches 5, beam 2, waves 3 = 9 attempts — bump `budget.maxAttempts` to match). A continuing task — one reusing a recorded `judgeBrief`, so a known evaluator hash — instead takes its allocation from the policy's `## Task budgets` line for that hash: pools disagree by task shape (flat tasks want B=1, search-shaped tasks want depth), and the global allocation serves fresh evaluators only. One child per survivor per wave, so attempts = B + (W−1)×K and `budget.maxAttempts` still hard-caps the total, by construction. `budget.goodEnoughMargin` (config, default 1.0) enables the wave-0 early stop in section 3. Adaptive keys (all optional, config): `budget.minGain` (default 1.0 — stop a wave whose best child improves less than this over its parent), `budget.maxWaves` (default 3 — second ceiling the gain rule cannot lift), `budget.killStreak` (default 2 — kill a lineage after this many consecutive regressed children). The 1.0 margins are calibration, not taste: a pointwise rubric score carries ±0.5 noise, every stop rule compares two scores, and the 0.5 margins of the first campaigns fired on noise as often as on signal. **Probes:** `budget.exploreRate` (config, default 0.15) — when none of the last ⌈1/exploreRate⌉ same-hash rounds carries a `budget.probe` record, run this round one step beyond the allocation on the probe axis, alternating waves then branches (a waves probe may exceed `maxWaves` — extending the envelope is its purpose), fit `budget.maxAttempts` to it, and tag the record `"budget": { ..., "probe": "waves+1" }`. Deterministic replay can only value budgets inside the recorded envelope (deepest wave, widest wave-0 on record); a probe round is the only thing that grows it.

## 2. Propose B mechanisms

Read `.dream/ideas.md` first (`scripts/ideas.mjs`; absent → the round setup created it empty). List the open and probing ideas plus deferred ones whose `revisit if:` condition now holds, add fresh candidates the recorded history suggests, and rank them on expected benefit — magnitude first, a structural bet can outrank a local gain — then evidence, risk, cost, and world fit. Send the top B to the beam and mark them `testing` through the checked writer; leave the rest `deferred` with a one-line condition. A first-glance doubt is a deferral, never a drop — measured deaths belong to `.dream/retired.md`, and the backlog never deletes a line. Warm starts first: a shipped idea or a retry-list fix that fits the task is the cheapest strong candidate.

Write one branch proposal per wave-0 mechanism, each structurally different — not variations of one idea. Check the history's cluster warnings: if earlier rounds converged on one mechanism with flat scores, at most one branch may touch that mechanism, and say which branches break the cluster. Each proposal names: the mechanism (record it verbatim in the attempt's `mechanism` field — the blacklist and the replay match on it) and its `mechanisms` tags — a kebab-case array recorded with the attempt, reusing a tag already carried by a retired entry or an earlier attempt whenever the mechanism is the same species; blocking matches tags first (a renamed repeat still carries the tag) and falls back to the name substring — plus the evidence from history that it is not a repeat, expected benefit, and the main risk. Each proposal also cites the `world.md` fit constraint it conforms to (e.g. "Fit-W2: single file, no new deps") — a standalone-clever mechanism with no fit citation is not a proposal, it is a guess. And each proposal ends with one pre-flight line: `hazard: <the risk it is most likely to trip> — probe: <the cheap falsification check the attempt runs>`, from the standing taxonomy (data loss or corruption, prod outage, resource or memory leaks, concurrency, deprecated or legacy APIs, perf regression, security, silent debt). `block` only when a recorded `kind: doomed` or `kind: process` entry or a world hard line forbids the route; an unrecorded hazard is a probe to run, not a veto.

## 3. Run the beam (wave semantics, as in the paper)

Wave 0: all `b0_a0 … b{B-1}_a0` run before any later wave starts. Branch ids are global and monotonic and the wave index stays in the attempt key, so the wave-1 children of `b0_a0` and `b2_a0` are `b3_a1` and `b4_a1`. After every NON-FINAL wave, prune the beam, then spawn one child per survivor:

1. **Prune (mandatory).** Rank every live node — the previous beam plus this wave's children, parents included — by `combined`, and keep the top K as the wave's survivors. This prune is never left to the runner's judgment. For every node not in the beam, run `git worktree remove --force .dream/worktrees/b<i>` (`--force` because attempt state is uncommitted; history keeps the pruned node's `proposal.md`, `notes.md`, and `eval/` — no patch is archived for a pruned branch).
2. **Spawn (one child per survivor).** Each survivor spawns exactly one child next wave. Children are cross-lineage: a child of survivor `b<s>` forks from it onto the round's base commit:
   ```
   git -C .dream/worktrees/b<s> diff <base> > .dream/worktrees/b<s>.patch
   git worktree add .dream/worktrees/b<new> <base>
   git -C .dream/worktrees/b<new> apply ../b<s>.patch
   ```
   (`<base>` = the main tree's commit at round start, the same symbol the landing step uses.) Children never write into a parent's worktree. A child's proposal must name the measured evidence it takes from its parent and the recorded failure or cost of the pruned siblings it will not repeat — a blind copy cannot outscore its own parent, so it is structurally pointless.
3. **The only escape from spawning is a recorded `childSkipped` with the reason.** Spending attempts on a measured-dead lineage has no escape at all.
4. **Failed-gate children cost budget and record `combined` 0.** If every child of a wave fails its gate, the beam is empty: the round stops and the best recorded node lands. No re-seed inside a round.
5. **Early stop (scale-free).** After wave 0's prune: if the top node's gate detail is clean (gate pass, no failing case) AND it leads the runner-up by at least `budget.goodEnoughMargin` (`.dream/config.json`, default 1.0 combined points), record `"earlyStop": { "node": "<best attempt key>", "reason": "gate clean, margin N ≥ goodEnoughMargin" }` in `raw_scores.json`, skip straight to section 4, and do not spawn further waves. Judge rubric scales drift between rounds — the margin rule deliberately avoids absolute thresholds. A cheaper later round may still dream deeper from this tree.
6. **Expected-gain check (every non-final wave).** Spawn wave k+1 only if the best child of wave k improved over its parent by at least `budget.minGain` (default 1.0) AND that node is gate-clean. Otherwise record `"stopGain": { "best": "<node>", "gain": N, "reason": "gain N < minGain" }`, land the best recorded node, and stop. Like the margin rule this is scale-free: it compares a child against its own parent on the same rubric.
7. **Kill rule.** A lineage whose child scores strictly worse than its parent `budget.killStreak` times in a row (default 2) dies even inside the beam: record `"killed": { "lineage": "b<i>", "reason": "N consecutive regressed children" }`, remove its worktree, and pass its slot to the next-best survivor — or end the wave early if no survivor remains. Regressions are data (the parent's worktree stays untouched and landable); feeding a dead lineage is not.

## 3a. Orchestrator economy (the round runs in your context — spend it like a budget)

- **Attempts never happen in your own session.** An orchestrator that implements attempts itself accumulates every attempt's context in one transcript — turns × growing context is the most expensive shape there is. You frame, spawn, judge from recorded outputs, prune, fork, and land; the subagents write code.
- Wave 0 runs in parallel subagent sessions. A wave-k child runs in its own fresh subagent session (small fixed context beats one long shared transcript); seed it with the parent's patch, its lineage's recorded notes, and `.dream/world.md` — never the whole tree, and never a fresh repo discovery.
- Never re-run a gate a subagent already ran: judge from the recorded `eval/score.json` and the gateDetail the subagent returned. Re-running a passing gate is waste, not rigor.
- Batch git worktree commands (setup, prune, fork, cleanup) into one shell call per wave, not one call per command.
- Write `raw_scores.json` once, at round end — build it up in memory or a scratch note, not in per-attempt file writes. The record goes through the checked writer, never hand-typed: `node scripts/replay.mjs` is replay; the record write is `echo '<json>' | node scripts/record.mjs .dream/history/iterNNN/raw_scores.json` (or the equivalent pipe). The writer validates the evaluator hash, attempts shape, mechanism names, winner, and budget, and refuses invalid input non-zero without touching the file.
- Keep the final report at most 15 lines; the recorded tree carries the detail, the report only carries the verdict.

- **Parallel** (policy says so, or the level does): each branch runs in its own `git worktree` at `.dream/worktrees/b<i>` (`git worktree add`), driven by a subagent. The subagent reads its proposal, its lineage's recorded notes, and `.dream/world.md` — never the whole tree, and never a fresh repo discovery. It implements in the worktree, runs the gate, writes `.dream/history/iterNNN/b<i>_a<j>/{proposal.md, notes.md}`. It touches nothing outside its worktree and `.dream/history/`.
- **Each attempt session is a sprint.** Tell every subagent: implement, run the gate plus a handful of hand-picked edge cases, record, return — target at most ~15 assistant turns. Do not build exhaustive verification suites or differential harnesses in-session; the recorded gate plus a few targeted cases is the bar, and leftover risks go into `notes.md` instead of more test code. An attempt session that runs long is the single biggest token cost in the whole method. A self-built verification suite is a scope violation, not diligence: the gate and the probes measure correctness, the attempt measures the mechanism.
- **Sequential** (policy says so): same protocol, one branch at a time in the main thread, worktree optional.

Per attempt, record exactly:

```
.dream/history/iterNNN/
├── raw_scores.json          # { "evaluator": { "hash": "<sha256 of objectives+judgeBrief>", "judgeBrief": "<frozen rubric, verbatim>" }, "attempts": { "b<i>_a<j>": { "proposal": "...", "mechanism": "<short kebab-case name>", "mechanisms": ["<kebab tags>"]?, "gate": "pass"|"fail", "gateDetail": "...", "judge": 0-10|null, "combined": <judge if gate pass else 0>, "parent": "b<s>_a<j>"? } }, "winner": "<best attempt key>", "budget": { "spent": N, "saved": M, "probe": "<axis>+1"? } }
└── b<i>_a<j>/
    ├── proposal.md          # mechanism, evidence, expected benefit/risk, world.md fit citation
    ├── notes.md             # what was learned, the diff summary, any shortcut: comment left, any fit-violation cost lines, and one `failure-class: core-idea | implementation-bug | context-trap | budget-exceeded` line (the locus answer, routed at landing)
    └── eval/score.json      # the gate's and judge's raw output
```

Always nest attempts under an `"attempts"` key and always record a `"winner"` at round end. Wave-0 attempts omit `"parent"`; a later-wave attempt carries `"parent": "b<s>_a<j>"`, the survivor it forked from. A wave whose every child failed its gate records `childSkipped` entries with their reasons instead of child attempt keys.

Judge only gate-passing attempts; a failed gate records no judge score.

## 4. Select and land

At round end, rank ALL recorded nodes — parents included — in one selection by `combined`; the highest wins. A child that scores worse than its parent never displaces it: the parent stays a beam node with its untouched worktree and remains landable. Land the winner on the working tree: `git -C .dream/worktrees/b<i> diff <base> > .dream/worktrees/b<i>.patch`, apply it with `git apply`, then `git worktree remove .dream/worktrees/b<i>`. If the patch does not apply cleanly, stop and show the user both trees instead of force-merging. Losing branches stay in the history — that is the point. Before the round closes, route any new measured pain with the locus question — *what would have had to be true for this to pass?* Nothing → extend `.dream/retired.md` through the checked writer (`echo '<json>' | node scripts/retired.mjs .dream --add`, or edit then validate with `node scripts/retired.mjs .dream`) with a `kind: doomed` entry (with its `reopens if:` pardon); a wrong fact about the codebase → `kind: trap` entry plus the fact itself in `.dream/world.md` Anti-patterns; a located bug → the retry list in `.dream/policy.md`, never retired.md; a how-you-work rule → `kind: process`. Then update `.dream/ideas.md` through its checked writer: the winner's idea becomes `shipped` with the attempt key as evidence; a failed idea becomes `deferred` with what changed, or `dropped` only with a measured `reason:`; untried shortlist ideas return to `open`. At round end, remove every remaining worktree (the pruned ones are already gone via `git worktree remove --force`).

## 5. Report

Reply with: the intent, the mechanisms tried in one line each, the scoreboard (gate + judge per attempt), what landed, what you skipped, any risk the user must know, and one line on backlog changes (shipped, deferred, revived). End with one line naming the next task the recorded tree suggests — a harder variant of what this round left unsolved — then: `Run /dream-policy to re-weight the policy from this round's tree.`

### Default policy

When `.dream/policy.md` does not exist, the round runs with:

- **Allocation** — `branches: 3`, `beam: 2`, `waves: 3`; `parallel: yes` for multi-file tasks, `no` for single-file tasks.
- **Judge** — derived from `objectives`/`notes` in `.dream/config.json`; absent, from the task intent and the user's stated quality bar.
- **Skipping** — every `childSkipped` records its reason; a skip with no recorded reason is an error, not a judgment call.
- **World constraints** — none yet; `/dream-policy` promotes recurring fit violations here.
