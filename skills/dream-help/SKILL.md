---
name: dream-help
description: Show the Dream-RSI command reference and how the loop fits together.
argument-hint: ""
---

# Dream help

Answer the user's question about the plugin from this file; a deeper question
routes to the skill that owns the detail — read that skill before quoting it.

## The loop

Dream-RSI (2026) records every task attempt as a tree node
(branch = one wave-0 mechanism, attempt = a child of a survivor) with its
measured score.
Recorded history becomes a replay simulator: alternative exploration policies
are compared on the recorded tree without rerunning anything, and the winner
is rewritten into the policy file.

1. `/dream <task>` — one round: a beam over B structurally different wave-0
   mechanisms, pruned to K survivors that each spawn one cross-lineage child
   per wave, test gate then rubric judge, recorded under `.dream/history/`.
2. `/dream-policy` — the learning step: replay the recorded pool off-policy,
   promote a better allocation into `.dream/policy.md` (a global majority plus
   per-pool `Task budgets` lines when pools disagree), update the blacklist
   and retry list.
3. `/dream-review` — where the work stands against the history: clusters, flat
   trajectories, what to continue, retry, or abandon.
4. `/dream-debt` — the two ledgers: `shortcut:` comments and the retry list.

## Modes

The always-on ruleset rides along every turn once enabled:

| Command | Effect |
|---|---|
| `/dream lite` | light: consult history before non-trivial work, skip the recording ceremony for trivial tasks |
| `/dream full` | default: the discipline above, recording required |
| `/dream ultra` | full, plus it pushes back on unjustified parts of the request |
| `/dream off` | silence; `"stop dream"` also works |
| `/dream default <level or off>` | save the level for new sessions; `off` starts them silenced |
| `/dream status` | show the active level |

## Files

| Path | Contents |
|---|---|
| `.dream/ideas.md` | the exploration backlog: ideas outlive rounds, statuses open/probing/testing/shipped/deferred/dropped, deferred needs a `revisit if:` condition, nothing is dropped on a first glance |
| `.dream/retired.md` | the Nightmare Augmented pain list: forbidden moves with reason, measured result and kind (doomed / process / trap) — doomed needs a pardon line; entries may carry `mechanisms:` tags (attempts record theirs, overlap blocks — paraphrase-proof) and `scope:` globs; rounds read the scoped listing `scripts/retired.mjs --relevant <paths>`; it only grows on disk, never in the prompt |
| `.dream/world.md` | the dreamed world model: conventions, hot spots, fit constraints (Fit-W1…), anti-patterns — written once per round, inherited by every branch |
| `.dream/policy.md` | the self-improving exploration policy (allocation, per-pool Task budgets, stopping, blacklist, retry list, world constraints, diversity rules) |
| `.dream/policy/log.md` | one row per promotion or `kept current` |
| `.dream/history/iterNNN/` | one round's tree: `raw_scores.json` (written through the checked writer `scripts/record.mjs`) + `b<i>_a<j>/{proposal.md, notes.md, eval/score.json}` |
| `.dream/config.json` | optional overrides: `eval.gate`, `eval.judge`, `budget.maxAttempts`, `budget.goodEnoughMargin` / `budget.minGain` / `budget.maxWaves` / `budget.killStreak` (stopping and pruning thresholds), `budget.exploreRate` (probe cadence — probe rounds extend the replay envelope), `objectives` (what the use case values, e.g. `{"speed": "primary", "readability": "secondary"}`), `notes` (use-case brief the judge must follow) |
| `.dream/worktrees/` | per-branch worktrees, removed after the round |

The repo's `.dream/` is gitignored by default. Commit `policy.md` deliberately
if teammates should share the learned policy.
