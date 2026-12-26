/** Loaded only with `?qa`: hands the clock to a script, so captures and soak runs land on exact ticks. */
import { CONFIG as C } from './config.ts';
import type { Game } from './game.ts';
import type { Input } from './input.ts';
import type { Effects } from './feedback.ts';
import { makeBot } from '../tests/bot.ts';

export function install(b: { game: Game; input: Input; effects: Effects; tick: () => void; draw: () => void; canvas: HTMLCanvasElement; reset: () => void }) {
  let held: 'up' | 'down' | 'left' | 'right' | null = null;
  const step = (n: number) => { for (let i = 0; i < n; i++) b.tick(); };
  const api = {
    ...b, step,
    /** Let the stand-in player drive until `done`, or for `most` ticks. */
    play(most: number, done: (g: Game) => boolean = () => false, reaction = 10, care = 1, seed = 11) {
      const bot = makeBot(reaction, care, seed);
      let n = 0;
      for (; n < most && !done(b.game); n++) {
        const m = bot(b.game);
        if (m.hold !== held) { if (held) b.input.inject(held, false); if (m.hold) b.input.inject(m.hold, true); held = m.hold; }
        if (m.tap) b.input.tap(m.tap);
        b.tick();
      }
      return n;
    },
    /** Jump straight to a floor. */
    floor(n: number) { b.game.reset(); b.tick(); while (b.game.floor < n) (b.game as unknown as { nextFloor(): void }).nextFloor(); step(1); },
    at(col: number, row: number) { Object.assign(b.game.player, { x: (col + 0.5) * C.tile, y: (row + 0.5) * C.tile }); b.game.sync(); },
  };
  (window as unknown as { qa: typeof api }).qa = api;
  document.documentElement.dataset.qa = 'ready';
}
