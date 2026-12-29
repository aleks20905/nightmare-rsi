---
name: dream-policy
description: The Dream-RSI learning step — replay recorded rounds off-policy, compare candidate exploration allocations on the recorded tree, and rewrite .dream/policy.md only when a candidate beats the current policy.
argument-hint: "[iterNNN ...]"
---

# Dream-policy (the dreaming step)

The paper's core move: a finished round is a replay world. Outcomes are
already recorded, so an alternative exploration policy can be evaluated by
traversing the recorded tree differently — different branch subsets, different
orders, different stopping — with zero reruns. This skill runs that evaluation
and rewrites the policy.

## 1. Load the pool

Read every round on record: `.dream/history/*/raw_scores.json` and each
attempt's `proposal.md`, `notes.md` (the fit-violation cost lines feed the
World constraints section), and `eval/score.json`. Also read
`.dream/retired.md` — the pain list is a dreaming input, and a retired entry
recurring across rounds is promotion material. If the user named specific
iters, use only those; otherwise use all. The current policy is
`.dream/policy.md` (absent → the default in the `dream` skill).

Pool by evaluator hash: each round's `raw_scores.json` carries
`evaluator.hash` (sha256 of objectives+judgeBrief), and a candidate replays
within one hash group only — judge scales drifted between rounds before the
freeze, so scores under different rubrics must never be averaged or compared.
The policy may carry `## Task budgets` (`pool <hash>: B=n W=n K=n` lines):
a hash pool replays against its own line when one exists, the global
allocation otherwise, so a pool's measured shape governs its own rounds.
A pool with fewer than two same-hash rounds or five attempts is weak evidence;
any promotion from it is provisional. The replay reads `.dream/retired.md` too
(`scripts/retired.mjs`): attempts matching a `kind: doomed` or `kind: process`
entry are never bought — by `mechanisms:` tag overlap first, the normalized
name substring as the tag-less fallback — while a `trap` entry never blocks a
mechanism. It prints the pool's condemned share, its envelope (deepest wave
and widest wave-0 on record — grid cells beyond it cannot pay), and flags each
hash pool with fewer than two rounds or five attempts as weak evidence.
Pardons recorded through `scripts/retired.mjs --pardon` lift a doomed entry's
block in the same replay, with the evidence and its basis on the entry.

## 2. Replay candidates on the pool

For each candidate allocation on the grid — branches B ∈ {1, 2, 3, 4, 6},
waves W ∈ {1, 2, 3, 4}, beam K ∈ {1, 2, 3} — replay every recorded round with
the tree's wave semantics. The grid arithmetic is deterministic: run
`node scripts/replay.mjs` and judge from its printed table (absent →
traverse by hand following these bullets exactly, and say so). K follows the
live beam rule — one child per top-K survivor per wave, attempts =
B + (W−1)×K; K=1 reduces to the older one-child-of-the-top-survivor reading:

- Wave 0 buys `min(B, branches recorded)` attempts; each later wave buys one
  child of the top survivor. Recorded trees from beam rounds carry a
  `"parent"` field per attempt, so a wave-k buy selects among the recorded
  children of the top survivor, following `"parent"` when present. Both tree
  generations coexist in one pool: a parent-less recorded tree (the older
  within-lineage kind) replays under the old reading — each later wave
  refines the branch whose recorded wave-(k−1) attempt scored highest.
- A replayed attempt's score is its recorded `combined` score, judged under
  the frozen evaluator — the hash grouping above is what makes them
  comparable.
- Stopping: the replay ends the branch when its next wave would repeat a
  recorded mechanism the blacklist already condemns. The gain and kill
  stopping rules are enforced live in rounds but not yet replayed — a
  candidate is scored under blacklist-only stopping, so a promotion that
  leans on early wave cutoffs is provisional.
- Budget: the replay's total attempts must not exceed the round's recorded
  attempt count — replays compare allocations at equal budget, never more.

The envelope is replay's blind spot, recorded honestly: deterministic replay
evaluates only budgets a past round actually spent, so it can never discover
that `maxWaves: 4` unlocks a breakthrough no `maxWaves: 2` round ever recorded.
Only a probe round — one run past the policy and tagged `budget.probe` —
extends the envelope. A promotion that would need cells beyond the envelope is
impossible by construction; treat the missing probe as the pool's next debt,
not as evidence the deeper budget is worthless.

Score each candidate with the replay objective (Eq. 1 of the paper):
`best combined score reachable − λ × parallel_width`, with λ = 0.05 per
parallel branch beyond the first. Sum per round, then average across the pool.
A candidate must beat the current policy's replayed score on the same pool to
be promoted; ties keep the current policy. Say it plainly when the current
policy survives.

## 3. Rewrite the policy

Write `.dream/policy.md` from the winner. Required sections:

- **Allocation** — `branches: <B>`, `beam: <K>`, `waves: <W>`, `parallel: <yes|no>` (parallel only when B > 1 and the win survived the λ penalty). The global allocation is the majority-of-pools winner: a candidate needs more than half the pools voting the same allocation, and a pool that keeps its current endorses the status quo; no majority keeps the current global. A split is not a veto — it is per-pool signal (see Task budgets).
- **Task budgets** — written whenever pools disagree: one `pool <hash>: B=<B> W=<W> K=<K>` line per pool whose own best allocation differs from the global winner (the replay prints them as `pool <hash> budget: …` lines). A weak pool's line is provisional — corroborate it or drop it at the next replay. A continuing task runs its pool's line; the global allocation serves fresh evaluators, so a depth-rewarding pool keeps learning instead of deadlocking against a flat majority.
- **Stopping rules** — when a branch stops refining, in one sentence each.
- **Direction blacklist** — every mechanism whose recorded failures trace to the core idea, each with the evidence (`iter`, `node`, what was measured) and the one-line reason it stays condemned. A `.dream/retired.md` entry recurring across rounds is promoted here (mechanism-level) or into World constraints (fit-level) with its provenance — promotion never removes the retired entry; the pain list only grows. A `kind: doomed` entry's `reopens if:` line is its pardon: if the named evidence is on record, record the lift through `scripts/retired.mjs --pardon` so the replay stops blocking the entry, and move the direction to the Retry list.
- **Retry list** — good ideas that failed on a specific implementation bug, each with the located bug and the fix the retry must hold.
- **World constraints** — fit violations promoted from rounds' `notes.md`: when the same `fit-violation` cost line recurs across rounds (same constraint ignored, same rediscovery repeated), write it here as a standing world rule with provenance (`iter`, node, what it cost), shaped like a blacklist entry. The next round's `.dream/world.md` inherits these first, so the same violation cannot be re-learned twice.
- **Diversity rules** — the anti-local-optimum clause: if half or more of the last round's attempts were variations of one mechanism with judge scores within 1 point, the next round forces structurally different mechanisms (at most one branch may touch the cluster).

## 4. Log the decision

Append to `.dream/policy/log.md` one row per promotion: the date, the winning
allocation, its replayed score, the current policy's replayed score, and the
rounds replayed. A round where the current policy won is logged as
`kept current` with the same numbers.

## 5. Report

Reply with the pool summary (rounds, attempts, best recorded score), the two
or three allocation scores that mattered, the promoted allocation (or
`kept current`), what changed in the policy, and — when pools disagree — the
per-pool Task budgets lines. Report the
quality-vs-attempts curve's saturation budget (the smallest attempt budget
whose best equals the grid winner) as the round's sample-efficiency verdict,
and each pool's envelope as its ceiling: a verdict that sits at the envelope
edge is exactly where the next probe round should aim.
Also report the condemned share — wave-0 mechanisms retired (`kind: doomed`)
vs tried across the pool. A high kill rate with flat scores is not progress:
it is a local-optimum signal, and the diversity rules force structurally
different directions instead of more kills. Corroboration rule: a provisional
promotion becomes corroborated when a later same-hash round's replay confirms
it on the grown pool (kept current or re-promoted) — mark the transition in
the log row; corroboration and veto both count as the loop learning. If the
pool is thinner than
two rounds or five attempts, say the evidence is weak and treat any promotion
as provisional.
