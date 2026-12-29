# dream-rsi benchmark — smoke1+smoke-dream

model: `opencode/glm-5.3-flash-free` · runs per cell: 1 · tasks: 1 · arms: baseline, dream

| task | arm | tests pass | probes | perf | source LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | baseline | 100% | 100% | 2.65ms | 72 | 110k | 36s |
| csv-sum | dream | 100% | 100% | 5.15ms | 18 | 372k | 107s |

## arm effect vs baseline (per task, then mean over tasks)

| task | arm | pass rate | probes | perf | LOC | tokens | time |
|---|---|---|---|---|---|---|---|
| csv-sum | dream | +0pp | +0pp | 94% more | 75% less | 239% more | 199% more |
| **mean** | **dream** | **+0pp** | **+0pp** | **94% more** | **75% less** | **239% more** | **199% more** |
