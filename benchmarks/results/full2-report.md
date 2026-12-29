# dream-rsi benchmark — full2

model: `opencode/hy4-flash-free` · runs per cell: 1 · tasks: 4 · arms: baseline, dream

| task | arm | tests pass | probes | perf | source LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | baseline | 100% | 100% | 1.21ms | 87 | 147k | 58s |
| csv-sum | dream | 100% | 100% | 1.15ms | 73 | 2225k | 326s |
| deep-get | baseline | 100% | — | — | 14 | 148k | 32s |
| deep-get | dream | 100% | — | — | 4 | 2222k | 269s |
| slugify | baseline | 100% | — | — | 15 | 108k | 29s |
| slugify | dream | 100% | — | — | 12 | 3620k | 458s |
| token-bucket | baseline | 100% | — | — | 15 | 131k | 37s |
| token-bucket | dream | 100% | — | — | 14 | 4326k | 389s |

## arm effect vs baseline (per task, then mean over tasks)

| task | arm | pass rate | probes | perf | LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | dream | +0pp | +0pp | 5% less | 16% less | 1411% more | 466% more |
| deep-get | dream | +0pp | — | n/a | 71% less | 1401% more | 751% more |
| slugify | dream | +0pp | — | n/a | 20% less | 3238% more | 1493% more |
| token-bucket | dream | +0pp | — | n/a | 7% less | 3199% more | 963% more |
| **mean** | **dream** | **+0pp** | **+0pp** | **5% less** | **29% less** | **2312% more** | **918% more** |
