---
name: dream-review
description: Review the current task or diff against the recorded Dream-RSI history — cluster detection, local-optimum check, what to continue, retry, or abandon, with recorded evidence.
argument-hint: "[target]"
---

# Dream review

Review where the work stands against everything recorded. Read-only: change no
code, write no history.

## 1. Gather

The target: what the user names, else the uncommitted diff, else the last
commit. Read it in full, plus the whole recorded pool: `.dream/history/*/raw_scores.json`, every `proposal.md` (its `world.md` fit citations included), `notes.md` (fit-violation cost lines included), and `eval/score.json`, plus `.dream/policy.md`, `.dream/retired.md`, and `.dream/ideas.md` (or note their absence).

## 2. Read the shape of what was tried

Cluster the recorded mechanisms by core idea, not by file. For each cluster:
the attempts in it, their judge trajectory across waves (rising, flat,
falling), and whether its failures were core-idea failures or implementation
bugs. Two verdicts matter:

- **Local optimum.** Most attempts are small variations of one mechanism and
  the judge is flattening. Name the cluster, show the flat trajectory, and
  name one or two structurally different directions the history has not tried.
- **Doomed repeat.** A recorded mechanism failed for a core-idea reason and
  the current work is heading back toward it. Quote the recorded evidence.
  `.dream/retired.md` is the explicit detector: work heading toward any
  retired entry is a doomed repeat whose evidence is already recorded —
  name the entry. Work heading toward a fix git history shows was reverted
  is the same verdict with a commit as evidence; quote the commit.

- **Backlog triage.** Deferred ideas whose `revisit if:` condition now
  holds are revived to `open` (through `scripts/ideas.mjs --set`); ones
  whose condition has gone stale stay deferred with the reason restated.
  Propose new ideas from the clusters and from the module's git history
  (`git log --follow` and its reverted or rushed fixes are idea and trap
  material). The backlog never deletes a line and never drops on a first
  glance — a measured `reason:` is the only way out.

## 3. Verdict

Report, in this order:

- **Intent**: the task as the history shows it, one sentence.
- **Scoreboard**: best recorded `combined` per round, and where the current diff would sit if the gate and judge ran on it now — run them if the gate command exists and the diff is complete.
- **Continue / Retry / Abandon** per mechanism, each with the recorded evidence that justifies it. A retry needs the located bug named; an abandon needs the core-idea failure quoted.
- **Backlog**: ideas revived, pruned, or proposed this review, with the condition or evidence for each.
- **Not checked**: anything the records did not cover.

No history exists → say the loop has not started here and point at `/dream`.
