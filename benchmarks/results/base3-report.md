# dream-rsi benchmark — base3

model: `opencode/hy4-flash-free` · runs per cell: 3 · tasks: 8 · arms: baseline

| task | arm | tests pass | probes | perf | source LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | baseline | 100% | 100% | 1.38ms | 71 | 214k | 135s |
| deep-get | baseline | 100% | — | — | 12 | 102k | 27s |
| iso-week | baseline | 100% | 100% | — | 32 | 118k | 33s |
| lru-evict | baseline | 100% | 100% | — | 32 | 111k | 26s |
| month-clamp | baseline | 100% | 100% | — | 31 | 128k | 43s |
| scan-remove | baseline | 100% | 100% | — | 23 | 114k | 37s |
| slugify | baseline | 100% | — | — | 13 | 91k | 29s |
| token-bucket | baseline | 100% | — | — | 22 | 119k | 51s |
