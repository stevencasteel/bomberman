# Gauntlet Rubric — Boiler King

Fresh-context Blind Critic scoring for each round. The judge sees only this rubric, the numbered round screenshots (`00`–`06`) and `telemetry.json`. Score only what visibly rendered or what telemetry proves; code that exists but did not render earns nothing.

## Reference benchmarks (observable traits, not assets to copy)

1. **Into the Breach** (Subset Games) — grid-tactics clarity. Every threatened tile is marked before it resolves, with a distinct color/shape per threat type; tile states (solid, breakable, hazard, pickup) read instantly at small size; restrained, cohesive UI framing with strong typographic hierarchy.
2. **Nex Machina** (Housemarque) — kinetic energy. Explosions bloom with hot cores and additive light that spills onto the floor, debris and sparks fly with weight, impacts scale screen shake and hit-flash to their importance, and the environment visibly reacts.
3. **Hades** (Supergiant Games) — climax and craft. Bosses have characterful silhouettes, anticipatory wind-ups and phase changes that visibly alter the boss and arena; the HUD has personality without clutter; big moments (boss intro, final blow, victory) are staged as set pieces.

## Scoring (100 points)

| # | Dimension | Points | What full marks look like |
|---|---|---|---|
| 1 | Silhouette & Color Readability | 20 | Player, each rival, minions, boss, bombs, crates, hard blocks, pickups and hazards are distinguishable at a glance by shape *and* value/color; zero camouflaged entities; the player character is the most legible thing on screen; original character design. |
| 2 | Telegraph Clarity & Fairness | 15 | Bomb fuse state, imminent blast footprints, boss attack wind-ups and their exact danger tiles are unmistakable *before* impact; threat colors are consistent and distinct from decoration. |
| 3 | Juice, VFX & Kinetic Energy | 20 | Explosions have layered cores, glow, sparks, smoke and debris; hits flash; chains feel bigger than single blasts; the boss defeat is the biggest burst in the game; light reacts to fire. |
| 4 | World / UI Cohesion & HUD | 15 | Arena, HUD and footer read as one designed product; clean framing; no overlaps, clipping or dead space; HUD values are legible and stateful (lives, loadout, enemies/boss health, timer); typography has character; banners are styled set pieces, not debug boxes. |
| 5 | Pacing, Escalation & Climax Spectacle | 15 | The sequence 00→06 shows a clear arc: calm teachable opening → busy mid-run → a distinct, more dramatic boss arena → escalated phase-3 attack → a spectacular victory moment. Stage 2 must feel like a finale, not a recolor. |
| 6 | Technical Stability & Polish | 15 | 0 console/page errors and 0 failed requests; invariants hold; healthy render time; crisp text; no visual glitches, z-order mistakes, half-drawn effects or debug-looking elements. |

**Pass bar:** total `>= 85/100` **and** every dimension `>= 70%` of its points (14/20, 10.5/15) **and** `0` console/page errors.

## Screenshot scenario key

| File | Intended moment |
|---|---|
| `00_opening.png` | Fresh boot, controls hint visible, player stepping right |
| `01_first_blast.png` | First bomb at flame peak, breaking a crate |
| `02_chain_reaction.png` | Four-bomb chain reaction in the lower-left pocket |
| `03_rival_duel.png` | Mid-run: player's bomb tags a rival bomber; second rival flanks |
| `04_boss_intro.png` | Boss arena opening seconds |
| `05_boss_attack.png` | Phase-3 boss mid-telegraph on a charge attack, forged bombs ticking |
| `06_boss_defeat.png` | Final hit: boss bursts, victory banner with run time |
