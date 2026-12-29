---
name: dream-debt
description: List every deliberate `shortcut:` comment and every recorded failed-but-promising idea (the retry list) with its upgrade or retry condition.
argument-hint: ""
---

# Dream debt

Two ledgers, one report. Read-only: change no code, write no history.

## 1. Shortcuts in code

Grep the repo for `shortcut:` (and the older `ponytail:` spelling). Each hit
is a deliberate decision recorded by a previous session. For every one:
`file:line`, the limit it names, the upgrade condition, and whether that
condition now holds — a shortcut whose condition arrived is a finding, the
rest are decisions.

## 2. The retry list

Read `.dream/policy.md` (or the latest round's proposals if no policy exists)
for the retry list: mechanisms that failed on a specific implementation bug.
For every one: the mechanism, the located bug, the fix the retry must hold,
the round it failed in, and whether anything has changed since that makes the
retry worth spending budget on now. Also scan `.dream/history/*/raw_scores.json`
for gate-failed attempts whose `proposal.md` says the core idea was sound —
those without a policy entry belong on the list as uncatalogued.

## 3. Report

Two sections, each entry one row: what, where/when, the condition, and whether
the condition holds now. End with the count in each ledger and the one entry
most worth acting on. Nothing in either ledger → say so.
