# Boiler King

A two-stage, single-player browser game: as the Stoker, clear six imps and two rival bombers (the Welder and the Hood) from the Boilerworks, then defeat the Boiler King in the Furnace. Grid combat, destructible crates, kicked bombs, chain reactions, stolen power-ups, and three boss attacks use procedural Canvas 2D art and synthesized Web Audio. Boots directly into play. A run timer tracks your clear time and keeps your best in local storage. No menus, imported assets, or reduced-motion support.

[Play the published build](https://stevencasteel.github.io/kettle-game/)

## Run

```sh
npm install
npm run dev -- --port 5174
```

Open the URL printed by Vite. `npm run typecheck` checks TypeScript; `npm run build` checks types and builds `dist`; `npm run preview` serves the production build. `npm run qa` captures the deterministic screenshot suite from `dist` (see Validation); `npm run check` runs typecheck, build and capture together and fails on any console/page error or broken invariant.

| Key | Action |
| --- | --- |
| Arrows | Move; walk into a stationary bomb to kick |
| X | Place one bomb per press |
| C | After Remote pickup, detonate oldest owned remote bomb |
| R | Restart the complete run |
| M | Toggle all sound |
| H | Replay the animated control hint |

Audio unlocks on a key or canvas pointer gesture. Browser audio failure leaves gameplay available and a later gesture retries. Changing tabs clears held inputs and suspends simulation and sound; returning does not advance hidden-time fuses. Muting persists across run restarts.

## Current build

Version **0.8.0**, tuning **10**, gameplay seed **1994**. All six phases/twelve checkpoints are implemented. Gameplay choices use a seeded RNG separate from cosmetic particles and audio. Historical checkpoint notes are retained in CHECKPOINT-HISTORY.md; this README describes the current build.

| System | Selected constants |
| --- | --- |
| Board | 15 × 13 tiles, 48 units; 720 × 624 arena inside 720 × 720 composition |
| Loop | 60 Hz fixed step; five catch-up ticks; DPR capped at 2 |
| Player | Radius 13; speed 165, +12 upgrades, cap 201 |
| Corner assistance | Blocked-input lane search within 30 units; 180 units/s lateral correction; no diagonal speed gain |
| Bombs | Initial capacity 2, cap 4; initial range 2, cap 5; 2.35-second fuse |
| Flame | 0.055-second chain delay; 0.34 seconds lethal + 0.09-second visual tail |
| Kick | 360 units/s; boss kicks 430; moving bombs reserve current/next cells |
| Lives | 3; 0.78-second respawn beat; 1.25-second protection |
| Minions | 6; 92–108 units/s; 45% speed initially, 75% at 4 seconds, full at 8 |
| Rivals | 3 HP; initial capacity 2/range 3; speed 160/174; activation 4/10 seconds or early approach |
| Rival hit | 0.68-second immunity; 0.18-second stun; 0.45-second placement lock |
| Rival planning | 0.14-second reaction floor, 3-second horizon, 0.05-second time bins, 0.15-second escape margin |
| Boss | 12 HP, radius 30, 0.36-second immunity; speeds 112/126/142 at HP 12–9/8–5/4–1 |
| Forge | 0.55-second warning, 0.28-second arc, 1.75-second fuse, 0.35-second recovery; range 3 then 4 |
| Boiler Kick | 0.38-second warning, 240-unit/s rush, 0.30-second recovery |
| Charge | 0.62-second warning, 288 units/s up to four tiles, 1.35-second dropped-bomb fuse, 0.50-second recovery |
| Boss cadence | 1.35–1.65 / 1.15–1.45 / 0.95–1.25 seconds after recovery, selected at a movement anchor |
| Boss attack weights | Forge/kick/charge: 60/40/0, 45/30/25, 35/30/35; at most two repeats when another attack is eligible |
| Transitions | Arena clear 1.1 seconds; boss intro 1.6 seconds (the King holds still, player protected 2.1 seconds); victory hold 4.2 seconds then fresh run |
| Chain combo | A flame-triggered bomb within 0.3 seconds of the previous link extends the chain; CHAIN ×N callout from 2 |
| Boss standoff | Holds about 2.6 / 2.2 / 1.8 tiles from the player by phase and prefers lanes that line up a charge |
| Danger preview | Bombs inside 0.55 seconds of detonation (or chain-triggered) tint their blast footprint |
| Hit stop | Player death 0.05 seconds; boss defeat 0.12 seconds; all gameplay timers freeze together |

Eight authored Stage 1 pickups: two Bomb Up, two Fire Up, two Speed Up, Heart and Remote. Pickups emerge after covering flames finish; later lethal flames destroy them. Remote affects newly placed bombs only; they have no automatic fuse but remain chain-triggerable. Powers and defeated enemies persist through a lost life. Hearts remain uncollected when they cannot heal.

Rivals prioritize safety, pursuit, useful visible pickups, and crates that advance those goals. They cannot see hidden pickups. Their capacity/range/speed caps match the player, Heart heals one HP up to three, and Remote grants oldest-first manual detonation. Player has priority on a simultaneous eligible pickup; enemy ties use stable ids. Upgrades do not retroactively change already placed bombs.

## Presentation and bounds

Native oscillators and filtered reusable noise, panned by arena position, provide footsteps, placement, kick, fuse accents, chain ticks, blasts, block breaks, reveal/collection variants, enemy hits/deaths, player death, boss warnings/phases and clear cues. Master gain ramps, compression and a 20-voice cap limit density; high-priority warnings/deaths can replace lower-priority voices. Fuse accents are rate-limited, not allocated per frame. No music is included.

Rendering uses 2.5D procedural Canvas 2D art split into owned modules: `render/world.ts` (arena, flames, light), `render/actors.ts` (characters, bombs, pickups, boss and its telegraphs), `render/hud.ts` (HUD, banners, page frame state) and `feedback.ts` (particles, rings, decals, shake). Static tile layers and character sprites are cached in offscreen canvases; a frame costs about 1–5 ms even under headless software rendering.

- **Cast:** the Stoker (copper boiler head, single cyan porthole lens, pilot-light flame, azure overalls, cyan rim light and ground ring) is the only cyan entity on screen. The Welder (steel-silver with an ember visor and gas tank) and the Hood (violet) have distinct silhouettes with under-foot HP bars and accent-coloured hit flashes. Valve-imps are squat magenta blobs; piston-imps are lime canister bots on springs.
- **Threat language:** every live bomb projects its blast footprint from placement in one red-magenta language with three urgency tiers (outline and dots above 1 s, marching hatch, then a solid hot fill with a white rim under 0.55 s), plus a merged outline around all lethal tiles. Owner colour lives on the fuse ring. Boss movement threats (a charge lane as wide as the King's swept body with countdown and end-cap, kick lane, forge reticles, the player-in-danger badge) use hazard yellow with black stripes, and the King strikes a distinct wind-up pose for each attack. Where a boss path crosses a live blast zone the tile gets a split red/hazard marker with a "!" badge. Decoration stays amber.
- **Fire:** layered per-bomb flames with white-hot core lines and origins, light that falls only on open floor and walls, shock rings, gravity sparks, translucent smoke, persistent soot and crate splinters; chains add a CHAIN ×N plate.
- **Stages:** the Boilerworks is cool steel with a pipe header, gauges and a back-wall face; the Furnace has firebrick walls, pale cast-iron furnace blocks, iron-banded ore bins, flush floor grates, fireboxes, molten channels and amber beacons that ignite during the intro; with the King's phase, steam, ember rain and lava-lit floor cracks escalate, and the King himself cracks open (phase 2) and loses plating and a smokestack to expose his core (phase 3).
- **Boss set pieces:** a 1.6-second intro (camera push-in, slim encounter bars, title card, ignition flare, health bar filling); hazard-yellow attack tags; a death sequence of five staged bursts, a flying crown and recognisable machine parts, a persistent smoking wreck, an arena-wide light wash, then the gold victory panel with run time, best and NEW BEST.
- **Frame:** on wide screens, full-height cabinet panels beside the arena hold the route, large lives and loadout displays, the run clock and a contextual pickup legend (left), and the boiler-pressure gauge, rival or King cards, the boss attack list and a contextual threat key that lists only the threats on screen (right); the top band then shows only the stage and the enemy roster or boss bar, and the footer only controls. On narrow screens the cabinets hide and lives, loadout and time return to the top band and footer.

Typed simulation events drive audio and effects once. Effects include placement pulses, arm/foot accents, flame-core growth, pickup rise and collection rings, enemy fragments, boss vent/defeat particles, and bounded world shake. Fatal flames remain visible during death. HUD stays unshaken; effects are clipped to the arena. Audio/particles cannot modify gameplay state. Restart resets effects; hot reload cleans listeners, animation frames and AudioContext.

Limits: 500 particles, 40 effect rings, 24 shake impulses (combined shake capped at 10 units), 48 scorch decals, 32 debris groups, 128 pending feedback events, 20 audio voices, and 24 combined live bombs/explosion events. At maximum range this bounds stored flame cells at 504. The original suggested 160-cell budget was raised so upgraded rival/player chains never lose damaging cells; new placements are rejected when the shared event budget is full. Cosmetic randomness is separate from gameplay RNG.

## Validation and known approximations

Strict TypeScript checking and the production build pass. `?qa=1` loads a deterministic capture bridge (`src/qa.ts`, never loaded otherwise) that takes the clock away from the real-time loop and steps the simulation in exact 60 Hz ticks. `scripts/qa-capture.cjs` serves `dist`, runs seven scenarios (opening, first blast, chain reaction, rival duel, boss intro, phase-3 charge, boss defeat) through the shipping renderer at 1280×800, and writes numbered PNGs plus `telemetry.json`: console/page errors, failed requests, invariants, entity state, effect counts, render time and canvas brightness statistics.

The presentation was raised through a Gauntlet loop (see `gauntlet/`): parallel builders with disjoint file ownership, one verification gate per round, and a fresh-context critic scoring only the screenshots and telemetry against `gauntlet/RUBRIC.md`. Each round's evidence and verdict is in `gauntlet/round-N/`; `gauntlet/SCORES.md` has the table. Critic scores went 60 → 73 → 78 → 77 → 82.5 → 81.5 out of 100: every dimension cleared 70% from round 2 with zero errors, but the 85 pass bar was not reached. Captures and critic scores are not a playtest. **Feel, sound balance, AI fairness and sustained performance still await human playtest.**

- Moving-bomb prediction conservatively includes possible lane origins; rivals may reject otherwise viable kicks or escapes.
- Rivals and the player block each other as circles (radius 13). Overlapping bodies may always separate, so neither can pin the other on a tile seam. Rival route planning still treats other actors' tiles as occupied. A rival stalled for 0.5 seconds backs off to the roomier nearby tile center.
- Minions detect a 0.5-second stall (under 4 units of travel) and pick a different legal turn.
- A rival's remote bomb is detonated once it is useful or has sat for a full fuse, as long as the rival is safe and the player is not protected.
- If the player dies on the same tick the final enemy falls, Stage 1 goes straight to the boss after the death beat (or restarts on the last life); a last-life death never shows a clear.
- The boss uses one state machine with a separate attack field rather than a separate state name for every telegraph/recovery. Warnings and hurt feedback remain separate from attack completion.
- Boss recovery may return to the last safe movement anchor before its next attack. Body clearance can delay the next attack beyond its nominal cadence.
- Simultaneous blasts resolve in stable bomb-id/insertion order. A block destroyed earlier in the tick can expose a path to a later blast.
- Collection feedback uses an expanding colored ring/particles rather than retaining and shrinking the specific pickup icon. Audio is procedural effects only.
- The only saved data is the best clear time. There is no boss-selection shortcut. R always returns to Stage 1.
- Dev builds expose the game as `window.__game` for console inspection; `?qa=1` exposes the capture bridge as `window.__qa`.

See PLAYTEST.md for the final human checklist, PHASES.md for implementation checkpoints, and HANDOFF.md for the specification and user overrides.
