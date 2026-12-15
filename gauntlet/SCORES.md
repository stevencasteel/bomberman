# Gauntlet scores — Boiler King

Each round: parallel builders with disjoint file ownership → one gate (typecheck, build, deterministic 7-scene capture with 0 console/page errors and 0 broken invariants) → push → a fresh-context Blind Critic scoring only `RUBRIC.md`, the screenshots and `telemetry.json`. A different critic instance judged every round.

| Round | Silhouette /20 | Telegraph /15 | Juice /20 | Cohesion /15 | Pacing /15 | Technical /15 | Total | Dimensions ≥ 70% | Errors |
|---|---|---|---|---|---|---|---|---|---|
| 0 (baseline) | 13 | 9 | 9 | 9 | 8 | 12 | **60** | 1 / 6 | 0 |
| 1 | 15 | 10 | 13 | 11 | 12 | 12 | **73** | 4 / 6 | 0 |
| 2 | 15 | 12 | 14 | 12 | 12 | 13 | **78** | 6 / 6 | 0 |
| 3 | 15 | 12 | 14 | 11 | 12 | 13 | **77** | 6 / 6 | 0 |
| 4 | 16 | 12.5 | 16 | 12 | 13 | 13 | **82.5** | 6 / 6 | 0 |
| 5 | 16 | 12.5 | 15 | 12 | 13 | 13 | **81.5** | 6 / 6 | 0 |

**Result: the 85/100 pass bar was not reached.** From round 2 on, every dimension cleared its 70% floor with zero errors; the total plateaued at 78–82.5 while successive critics' requests began to contradict one another (e.g. fill the side gutters → the panels are redundant; uncover the boss wreck → put a white-hot core over it). The loop stopped after round 5. Remaining defects are listed in `round-5/JUDGE.md`.

Scene 03's harness changed in round 4 to replay the earlier chain (real persistent soot); the 01→02 timeline was made continuous in round 2. Neither change alters what the renderer draws for a given game state.
