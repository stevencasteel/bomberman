# Full Steam Again

**You are a kettle. Every eight seconds you blow your top. Then time rewinds, and you do it again, next to yourself.**

![Cover](public/cover.png)

A one-button puzzle game about chain-reacting with your own past selves. Nineteen short rooms, the last three with a cross king in them. Runs in a browser, no downloads, no asset files: every picture, letter and note is made in code.

[Play it](https://stevencasteel.github.io/bomberman/)

## How it works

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

## Things worth noticing

- **The rewind is real.** All art is a pure function of the loop's event log and a time `t`. Running `t` backwards puts the planks back into crates, so there is no separate rewind effect, and the replay after each room is the actual loop.
- **You are the band.** Eight seconds is four bars at 120 BPM. Each past self adds an instrument, and the tune ends on a dominant chord that only starting over resolves.
- **The interface is a tape.** One track per self, a playhead, and the chain drawn between them.

## Run it

```sh
npm install
npm run dev
```

| Command | |
| --- | --- |
| `npm test` | Plays every room's authored solution headlessly, and proves smaller crews can't cheese them |
| `npm run build` | Typecheck and production build |
| `npm run shots` | Exact captures of seventeen key moments, driven through the real build |
| `npm run check` | All of the above; fails on any console or page error |
| `node tests/solve.ts 6 2` | Brute-force room 7 with two selves |
| `node scripts/listen.cjs out` | Render the band and effects to WAV files, with levels |
| `node scripts/cover.cjs` | Repaint the cover |

## Where things are

| | |
| --- | --- |
| `src/sim.ts` | The rules. No DOM, no randomness, sixty ticks a second |
| `src/levels.ts` | The rooms, as text, each with a scripted solution |
| `src/game.ts` | Record, rewind, stack, celebrate |
| `src/art/` | Palette and helpers, pipe lettering, room painter, cast, scene, tape, screen |
| `src/audio.ts` | The band and the bangs |
| `docs/DESIGN.md` | Why it is the way it is, and how to add a room |

This repository used to hold a bomber game; it was replaced wholesale. The last version of that is at commit `72851ea`.
