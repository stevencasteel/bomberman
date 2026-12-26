# Breakfast

A real-time arcade game in one screen. You're a copper kettle on two enamel trays, and there's popcorn to make.

**Drop a bomb. Pour a line. Whistle. Now run, because the blast follows your water.**

Keep pouring and it chases you, eating the line right behind your heels. Lead it past kernels and every pop joins the chain; the longer the chain, the more each piece is worth and the closer the fire runs. Stop pouring and step off, it starves, and everything you popped jumps into the bowl. Let it catch you and the lot is burnt.

| Key | Gamepad | |
| --- | --- | --- |
| Arrows / WASD | Stick | Move |
| X or K | A | Drop a tea bomb. It waits for the whistle |
| C, L or Shift (hold) | X, right trigger | Pour. Popping things tops you up |
| Z, J or Space | B, Y, right shoulder | Whistle: your bombs go off |
| Esc or P · M · F | | Pause · mute · frame rate |
| Q, when paused or on the title | Back | All rooms |

On a phone, drag to move and use the three buttons. *Pause* is at the top right, and shows the way back to the rooms.

## Worth finding out for yourself

- **Your own bombs don't burn you, they throw you**, whichever way you're steering, and fire goes by underneath while you're up. Drop one in your line with the fire at your heels and it's a leg up. Only what's following your water burns.
- Fresh water holds the fire back. Old water goes up the moment the fire reaches it, so a line you laid earlier is a short cut, for one of you.
- Kernels roll. Walk them into a heap, or down a ramp.
- One popping kernel sets off the next, and any water beside it. A heap is a bridge.
- Sugar lumps are full of things, and fire going past is enough to crack one.
- A golden kernel is worth five, times whatever you're on. Save it for late in a chain.
- Step off by a whisker and there's a quarter extra.
- The coffee pot turns up for second breakfast. It doesn't want you, it wants the corn. It gets fat, it dribbles, and fire follows coffee too.

## How it's made

- `breakfast/src/sim.ts` is what floors, water, fire and bombs do, at sixty ticks a second. `feast.ts` is breakfast on top of that: the chase, kernels, chains, the bowl. The chase is one rule: fire won't take water until it's been down for a certain time (`gap`), and that time shrinks as the chain grows.
- `breakfast/src/servings.ts` has every number worth arguing about, and the layouts.
- `breakfast/src/thief.ts` is the coffee pot, playing through the same pad you do.
- `breakfast/tests/cook.ts` is a stand-in player with adjustable nerve. The numbers in `servings.ts` were set by watching what greed earns it: too careful pays badly, too brave loses everything.
- `breakfast/src/cast.ts` is squash, stretch, eyes and mouths. The metal is baked in Blender by `blender/duel.py`; the eyes and the kettle's smile are built live. The designs are Astra's pictures H4 and M4 in `art/kettle/batch-2`, and the scorch marks are Antigravity's sheet D1.
- The first version was a duel with a much meaner coffee pot (`breakfast/src/rival.ts`). It still passes its tests and is waiting for a job as a boss.

```sh
npm run dev            # play it at 127.0.0.1:5173/breakfast/, or press B on the title
npm run test:breakfast # the rules, the thief, and stand-in cooks
npm test               # those, the duel's, and everybody else's
npm run build && node scripts/shots/breakfast.cjs shots && node scripts/live/breakfast.cjs shots
```

To rebuild the models and the set, from `blender`, with the same Python and `HDR` folder that `all.sh` asks for:

```sh
python bake.py hero ../breakfast/public/kit 1024 && python bake.py rival ../breakfast/public/kit 1024 && python duel.py ../breakfast/public/kit 2560 18
```
