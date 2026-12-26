# The test kitchen

Six rooms rebuilt to find out what this game should look like. Press K on the title to play it; `npm run dev` serves it at `/kitchen/`, and `npm run build` builds it into `dist/kitchen/`.

## What was wrong

The old look said two things nobody meant. **Bomber game:** a flat view from above, square blocks on a grid, a round hero with big oval eyes, soft walls to blow open. **Made by a machine:** every shape a smooth curve with an even outline and a gradient, everything the same size of detail, nothing with a surface, nothing worn, nothing lit by anything.

## What it is now

A stop-motion film shot on a kitchen table after closing time. Everything in it is an object you could pick up.

| Was | Is |
| --- | --- |
| A grid of floor and wall blocks | An enamel tray. The room is the shape of the tray, so there are no blocks at all |
| Round hero, oval eyes | A dented copper kettle: bead eyes, spout for a nose, iron legs, a handle that swings |
| Earlier selves in grey | Copper that has gone green. They are older than you |
| Cartoon imps | Raspberry enamel pots with horns, a brass tap and one china eye that follows you |
| Numbers on tiles | Iron hats with brass numbers |
| Wooden crates | A tea chest, full of tea |
| Drawn explosion | Cotton wool lit from inside: the way a model animator does it. Same colours as before |
| Overlay lines | Wax pencil on enamel |
| Timeline bar | A strip of till roll |
| Rewind tint | The film going backwards through a projector |

## What it keeps

All of the rules. `kitchen/` draws the same `sim.ts`, `game.ts` and `levels.ts` (in `rooms/src/`) and `shared/band.ts` as the other version, so the loop, the chains, the rooms and the band are the same game. Everything is still drawn from the log and a time, which is why it still runs backwards.

## How it is made

1. `blender/cast.py` models the cast; `bake.py` bakes each one's paint, wear and shading into a `.glb`.
2. `room.py` turns a room's text map into one tray, dresses the table round it, and `rooms.py` photographs it with path tracing from exactly where the game's camera stands. It saves the photograph, the same view in bare paint, and the tray's shape.
3. `shared/film/plate.ts` projects the photograph back on to the tray. The camera can move a little and it holds up. The bare paint is what an explosion lights.
4. `kitchen/src/stage.ts` adds the cast and their shadows live. Poses change about fifteen times a second; positions never lag.

`blender/all.sh` does steps 1 and 2, and says at the top what it needs. To add a room: give its number to `all.sh`, then add it to `SET` in `kitchen/src/main.ts`.

`node scripts/shots/kitchen.cjs shots` captures sixteen exact moments from the real build and fails on any page error; the first also prints what the busiest moment costs to draw.

## How it stays quick

- `shared/film/film.ts` goes from scene to screen in one full-size pass; the glow is worked out at a quarter size.
- The smoke's shape and fluff are looked up in two small blocks of noise made at the start, and the nearest puffs are drawn first so hidden ones cost little.
- Lettering is drawn once and reused. Pencil marks are redrawn every other frame.
- If frames come late it draws a step coarser, and goes back if that didn't help.

Press **F**, or open the page with `#speed` on the end, for frames a second, graphics time and the name of the graphics card.

`scripts/live/kitchen.cjs` plays the ordinary page on its own clock with real keys. `scripts/reel.cjs` films whole rooms at sixty frames a second, however slow the machine doing the filming.

## Not done

Thirteen rooms, the King, the red trays, the steam pipes. It has only been drawn by a software renderer so far, so how fast it runs on real graphics cards and phones is unmeasured.
