# Tea or Coffee

One level, to find out whether the new idea is fun. A copper kettle against a coffee pot, on two enamel trays joined by wooden ramps. First to land three hits wins.

**Drop a bomb. Pour a line. Step off it. Whistle.** The blast runs down whatever you poured, and it doesn't care which end you're standing at.

| Key | Gamepad | |
| --- | --- | --- |
| Arrows / WASD | Stick | Move |
| X or K | A | Drop a tea bomb. You have two, and they go off by themselves after five and a half seconds |
| C, L or Shift (hold) | X, right trigger | Pour. The tank refills when you stop |
| Z, J or Space | B, Y, right shoulder | Whistle: your bombs go off now |
| M · F | | Mute · frame rate |

On a phone, drag to move and use the three buttons.

## Worth knowing

- Either drink carries either fire. Join your line to its pod and wait for it to cackle.
- The pot has to wind up before its bombs go off. That's your warning.
- An orange, simmering edge means some bomb can reach that puddle.
- What you pour at the top of a ramp runs to the bottom, and so does the fire.
- Sugar lumps stop one blast each.
- The pot starts out dim. It gets sharper each time you win and eases off each time you lose.

## How it's made

- `trays/src/sim.ts` is all the rules, at sixty ticks a second. A bomb and a trail are the same thing, fire spreading over a fine grid: a bomb spreads over anything for a little way, a trail over whatever is wet.
- `trays/src/rival.ts` plays through the same pad you do.
- `trays/src/cast.ts` is squash, stretch, eyes and mouths. The metal is baked in Blender; the eyes and the kettle's smile are built live, because they never keep still.
- `kitchen/blender/duel.py` makes the cast and the set. The designs are Astra's pictures H4 and M4 in `art/kettle/batch-2`, and the scorch marks are Antigravity's sheet D1 from the same place.

```sh
npm run trays          # play it at 127.0.0.1:5183
npm run trays:test     # the rules, and the rival against stand-ins
npm run trays:build && node scripts/trays.cjs shots && node scripts/trays-live.cjs shots
```

To rebuild the models and the set, from `kitchen/blender`, with the same Python and `HDR` folder that `all.sh` asks for:

```sh
python bake.py hero ../../trays/public/kit 1024 && python bake.py rival ../../trays/public/kit 1024 && python duel.py ../../trays/public/kit 2560 18
```
