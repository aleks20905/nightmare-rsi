# dream-rsi benchmark — fix3+base3

model: `opencode/hy4-flash-free` · runs per cell: 1 · tasks: 8 · arms: dream, baseline

| task | arm | tests pass | probes | perf | source LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | dream | 100% | 100% | 0.90ms | 64 | 3654k | 625s |
| csv-sum | baseline | 100% | 100% | 1.38ms | 71 | 214k | 135s |
| deep-get | dream | 100% | — | — | 9 | 1434k | 256s |
| deep-get | baseline | 100% | — | — | 12 | 102k | 27s |
| slugify | dream | 100% | — | — | 9 | 907k | 158s |
| slugify | baseline | 100% | — | — | 13 | 91k | 29s |
| token-bucket | dream | 100% | — | — | 16 | 1343k | 255s |
| token-bucket | baseline | 100% | — | — | 22 | 119k | 51s |
| iso-week | baseline | 100% | 100% | — | 32 | 118k | 33s |
| lru-evict | baseline | 100% | 100% | — | 32 | 111k | 26s |
| month-clamp | baseline | 100% | 100% | — | 31 | 128k | 43s |
| scan-remove | baseline | 100% | 100% | — | 23 | 114k | 37s |

## arm effect vs baseline (per task, then mean over tasks)

| task | arm | pass rate | probes | perf | LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | dream | +0pp | +0pp | 35% less | 10% less | 1608% more | 364% more |
| deep-get | dream | +0pp | — | n/a | 27% less | 1307% more | 839% more |
| slugify | dream | +0pp | — | n/a | 29% less | 901% more | 436% more |
| token-bucket | dream | +0pp | — | n/a | 26% less | 1026% more | 400% more |
| **mean** | **dream** | **+0pp** | **+0pp** | **35% less** | **23% less** | **1211% more** | **510% more** |

## Saturation check

- csv-sum: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, all-arms-100pct-probes, baseline-at-ceiling
- deep-get: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, no-probes, baseline-at-ceiling
- slugify: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, no-probes, baseline-at-ceiling
- token-bucket: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, no-probes, baseline-at-ceiling
- iso-week: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, all-arms-100pct-probes, baseline-at-ceiling
- lru-evict: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, all-arms-100pct-probes, baseline-at-ceiling
- month-clamp: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, all-arms-100pct-probes, baseline-at-ceiling
- scan-remove: SATURATED (no headroom, cannot give exploration signal) — all-arms-100pct-tests, all-arms-100pct-probes, baseline-at-ceiling
