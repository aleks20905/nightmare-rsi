# Nightmare RSI for OpenCode

**Parallel beam-search coding agent for OpenCode that learns from its own history — and explicitly remembers what hurt.**

Built on the 2026 *Dream-RSI* paper (*Recursive Self-Improvement through
Evolving Worlds*), Nightmare RSI runs competing architectures in parallel
git worktrees, scores them against a hard test gate plus a noise-calibrated
rubric judge, and replays its recorded trees offline in a deterministic
script (no branch re-runs, no LLM math) to re-weight its exploration
policy.

Formally *Nightmare-Augmented Dream-RSI*; the plugin id stays `dream-rsi`
and the commands stay `/dream*`, so existing configs keep working.

![dream-rsi benchmark stats](benchmarks/assets/stats-banner.svg)

---

## Built to drill deep, not wide

Nightmare RSI is designed to **dig a 3-meter-deep hole, not a 3-meter-wide one.**
It is heavy artillery for a single hard, testable module — not a full-project generator.

| Great for (`/dream`) | Terrible for (use normal OpenCode) |
| :--- | :--- |
| **Hot-path algorithms** — parsers, search engines, routers, compression | **Whole-app generation** — no real gate, context turns to soup |
| **High-stakes state machines** — ledgers, job queues, rate limiters, locks | **CRUD, glue code & UI** — one obvious path; 13× tokens is pure waste |
| **Strict test & perf gates** — benchmarks, fuzzers, memory caps | **Untested or weakly tested code** — beam search just amplifies judge noise |
| **Async "fire and forget" tickets** — let worktrees run for 10 minutes | **Fast interactive loops** — real-time back-and-forth editing |

---

## Quickstart

```bash
git clone https://github.com/aleks20905/nightmare-rsi.git
```

Point `opencode.json` at the local checkout:

```jsonc
{ "plugins": ["/absolute/path/to/nightmare-rsi/.opencode/plugins"] }
```

Then run a round on any hard, testable task:

```text
/dream Implement src/engine.mjs to pass npm test and maximize query speed and memory efficiency
```

After a round finishes, run `/dream-policy` to replay the recorded tree
offline and update `.dream/policy.md`.

---

## Measured results

Two recorded comparisons, honestly separated. Every number below was
measured and recorded in a round record or campaign report.

### Flagship: `search-engine` (round 1 → round 2)

Zero-dependency local full-text search engine (BM25, Unicode NFC/NFD,
bounded-Levenshtein fuzzy search, 10k Markdown docs). Round 1 ran with no
memory cap; round 2 introduced a hard **150 MB RSS gate** and fixed two
contradictory tests.

| Stage | Index (10k docs) | Query p95 | RSS | Verdict |
| --- | --- | --- | --- | --- |
| **Round 1 winner** (trigram postings) | 374 ms | 0.3 ms | 246 MB | Judge 7.75 — flagged test shortcuts |
| **Round 2 winner** (typed-array hybrid) | **177 ms** | **0.3 ms** | **132 MB** | Judge **8.50** — all gates green |

Round 2 **doubled indexing speed (2.1×)** and **cut memory by 47%**
(13/13 tests, 50/50 planted targets, 591 LOC, zero dependencies).

### Dream vs. no-plugin baseline (`fix3+base3` campaign)

Mean across 4 tasks (baseline mean of 3 runs vs. 1 Dream-RSI round):

| Metric | Baseline | Dream-RSI |
| --- | --- | --- |
| **Tests + hidden probes** | 100% | **100%** |
| **Source LOC** | — | **−23%** |
| **Runtime perf (gated task)** | — | **+35%** |
| **Tokens / wall time** | 1× | **~13× / ~6×** |

---

## Why Nightmare RSI?
Pure beam search kills bad ideas silently through low scores—and on messy
real-world test suites, it can reward branches that hack around flaky tests.
Nightmare RSI turns that loop into an auditable coding workflow:

- **Parallel beam search in git worktrees.** Wave 0 opens `B` structurally
  different mechanisms in isolated worktrees. Survivors spawn child
  refinements across waves until `goodEnoughMargin`, `minGain`, or
  `killStreak` fires. Every gate-passer is double-scored (rubric order
  rotated) to cancel LLM judge variance, and an occasional probe round
  (`exploreRate`) deliberately exceeds the policy to grow what offline
  replay can value.

- **Nightmare-Augmented failure routing (`.dream/retired.md`).** Instead of
  dumping errors into a flat "don't do this" prompt, failures route by root
  cause with kebab-case `mechanisms:` tags and `scope:` globs, read through
  `retired.mjs --relevant <paths>` so an append-only history never floods
  the prompt:

| Kind | Meaning | Effect on future rounds |
| --- | --- | --- |
| **`doomed`** | Core idea failed | Blocks matching `mechanisms:` tags until a `reopens if:` pardon lands |
| **`process`** | Bad workflow habit | Blocks the habit without banning the technical direction |
| **`trap`** | False assumption about the repo | Mechanism stays legal; fact lands in `.dream/world.md` anti-patterns |
| **`bug`** | Implementation defect | Sent to the retry list, never retired |

- **Loud reward-hacking detection.** Standard beam search amplifies
  cheating on messy real-world test suites. Nightmare RSI forces branches
  to log any gate workarounds into a `shortcut:` ledger (`/dream-debt`) and
  surfaces them in the round report so you can fix the tests instead of
  shipping a silent hack.

- **Deterministic offline learning (`/dream-policy`).** A plain Node
  script (`scripts/replay.mjs`) replays recorded trees across `(B, W, K)`
  budgets, isolates pools by the SHA-256 hash of each round's frozen
  `judgeBrief`, and only updates `.dream/policy.md` when a new allocation
  mathematically wins — the global by majority vote, disagreeing pools via
  their own `Task budgets` lines, so task-shape splits re-shape the policy
  instead of deadlocking it.

---

## Commands

| Command | What it does |
| --- | --- |
| `/dream <task>` | Run one beam-search round (test gate → double-scored rubric judge → land winner) |
| `/dream [lite\|full\|ultra\|off]` | Switch the always-on ruleset (default `full`) |
| `/dream status` | Show active level |
| `/dream default <level\|off>` | Set default level for new sessions |
| `/dream-policy` | Replay recorded history offline and update `.dream/policy.md` |
| `/dream-review` | Inspect clusters, local optima, backlog triage, and reverted fixes |
| `/dream-debt` | View the `shortcut:` ledger and active retry list |
| `/dream-help` | Command reference |

## Documentation

- **[Architecture & protocol](docs/ARCHITECTURE.md)** — how rounds work,
  the `.dream/` layout (`world.md`, `ideas.md`, `policy.md`, `retired.md`),
  quality budgets and world constraints, tag-based retirement, probe
  cadences (`exploreRate`) and replay envelopes, and `scripts/replay.mjs`
  internals.
- **[Benchmarks](docs/BENCHMARKS.md)** — the 5-task non-saturated suite
  (`search-engine`, `job-queue`, `ledger`, `router`, `ttl-store`), hidden
  probes, and `npm run bench:*` commands.
- **Tests:** `node --test tests/*.test.mjs` (67 tests, zero dependencies).

## Credits

Inspired by the Dream-RSI paper (*Recursive Self-Improvement through
Evolving Worlds*, 2026) and the OpenCode skill-pack ecosystem. Not
affiliated with or endorsed by the paper's authors.
