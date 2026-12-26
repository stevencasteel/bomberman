# Full Steam Again

**You are a kettle. Every eight seconds you blow your top. Then time rewinds, and you do it again, next to yourself.**

![Cover](rooms/public/cover.png)

A game about chain-reacting with your own past selves, with three more ways to play behind the same title screen:

- **The rooms.** Nineteen short, hand-made puzzles where time really does rewind. The last three have a cross king in them. This is where you start.
- **The night shift** (press G). The same kettle in real time, on five floors of imps, two bomb-dropping rivals and the Boiler King. Nothing rewinds; your last few takes just keep looping behind you.
- **Breakfast** (press B). An arcade game on two enamel trays: the blast follows the water you pour, so you lead it through the popcorn and step off before it catches you.
- **The kitchen** (press K). A first look at the rooms remade as a stop-motion film on a kitchen table. Six of them so far.

They're all in the room list too. Esc leaves the night shift; in the other two, press Q or tap *All rooms* on the title or when paused. Muting one mutes them all.

Runs in a browser, no downloads. The rooms and the night shift have no asset files: every picture, letter and note is made in code. Breakfast and the kitchen load models and photographs made in Blender, and need WebGL 2.

[Play it](https://tmtvrn.github.io/kettle-game/)

## How the rooms work

- **A loop is eight seconds.** Walk somewhere and blow (or wait, and you will anyway). Time rewinds, and that take plays back beside you while you record the next one.
- **Blasts don't hurt you. They set you off.** Anyone caught in one goes off a beat later, and reaches one step further. So don't run from the blast: run into it.
- **Chains get stronger.** Link two is a ×2, link three a ×3. Iron hats, and kings, only mind a blast at least as strong as the number they're wearing. Your outline always shows what you'd reach from where you stand, counting whoever is about to set you off.
- **Spacing is everything.** Stand together and you all go at once, as the same link. Long chains have to be set out like dominoes.
- **Steam flows.** It goes round corners, through gratings, down pipes, and stops at crates by turning them into planks.
- **Nothing is ever lost.** The clock only starts when you move, any past self can be taken back, and there are hints and a skip if a room gets the better of you.

| Key | |
| --- | --- |
| Arrows / WASD | Walk. The clock starts when you do |
| X / Space | Blow your top |
| Shift (hold) | Hurry time along |
| Z | Scrap this take; press again to take back a past self |
| R | Start the room over |
| H · N | Hint after two tries, skip after four |
| Esc · M | Room list · mute |

Gamepads work. On a phone: drag to walk, tap to blow, second finger to hurry.

## How the night shift works

- **Blow, and that take loops.** A mint you walks the same steps and goes off in the same place, on the beat, over and over. You can keep three, then more.
- **Your steam never hurts you.** Everyone else's bombs do, and so do imps. But a bomb caught in your steam goes off early.
- **Get caught in a past self's steam and your next bang is bigger.** That's how you get through the King's plating.
- **The Welder and the Hood** hunt you, drop bombs, and race you to the pickups: one more self, reach, speed, a spare kettle, and a whistle that sets every self off at once.
- Out of kettles? You start the same floor over, not the shift.

Arrows / WASD walk, X / Space blows, C whistles, Esc goes back to the rooms.

Breakfast's rules are in [docs/BREAKFAST.md](docs/BREAKFAST.md), and how the kitchen is made is in [docs/KITCHEN.md](docs/KITCHEN.md).

## Things worth noticing

- **The rewind is real.** All art is a pure function of the loop's event log and a time `t`. Running `t` backwards puts the planks back into crates, so there is no separate rewind effect, and the replay after each room is the actual loop.
- **You are the band.** Eight seconds is four bars at 120 BPM. Each past self adds an instrument, and the tune ends on a dominant chord that only starting over resolves.
- **The interface is a tape.** One track per self, a playhead, and the chain drawn between them.

## Run it

```sh
npm install
npm run dev
```

One server and one build hold the whole game, at the same addresses: `/`, `/night/`, `/breakfast/` and `/kitchen/`.

| Command | |
| --- | --- |
| `npm test` | Every rule, side by side: each room's authored solution (and proof that smaller crews can't cheese them), the night shift's floors and six bot-played shifts, and Breakfast with its stand-in cooks |
| `npm run build` | Typecheck and build everything into `dist/` |
| `npm run doors` | Goes through every door and back in the built game, with keys, clicks and thumbs |
| `npm run shots` | Exact captures of key moments in all four, driven through the real build |
| `npm run check` | All of the above; fails on any console or page error. Slow without a graphics card |
| `npm run classic` | The original bomber game, still playable, and not part of the build |
| `node rooms/tests/solve.ts 6 2` | Brute-force room 7 with two selves |
| `node scripts/listen.cjs out` | Render the band and effects to WAV files, with levels |
| `node scripts/cover.cjs` | Repaint the cover |

## Where things are

Each way to play has a folder, named like its address, with its own page, code and tests.

| | |
| --- | --- |
| `rooms/` | The rooms, served at `/`. `sim.ts` is the rules (no DOM, no randomness, sixty ticks a second), `levels.ts` the rooms as text with their solutions, `game.ts` recording and rewinding, `art/` the pictures |
| `night/` | The night shift. `src/render/` has a file for each thing you see |
| `breakfast/` | Breakfast. `servings.ts` has every number worth arguing about |
| `kitchen/` | The rooms again, as a film. It plays by the rules in `rooms/` |
| `shared/` | What more than one of them uses: the band, the doors between them, the one mute |
| `shared/art/` | Inks, lettering, the kettle, and the first game's imps, King, crates and machines |
| `shared/film/` | Camera, plate, steam, model loading and frame pacing for the two films |
| `blender/` | Makes the models and photographs for both films |
| `scripts/` | The build, `shots/` for exact captures, `live/` for playing the built game with real keys, and the cover, sound and film makers |
| `docs/` | [Why it is the way it is, and how to add a room](docs/DESIGN.md); [Breakfast](docs/BREAKFAST.md); [the kitchen](docs/KITCHEN.md) |
| `classic/` | The original game, with its own notes and cover |

This grew out of a bomber game. That one is kept whole in `classic/`, exactly as it was at commit `72851ea`, which also has its test captures.
