/** Plays whole runs headless and prints how they went: node soak.js [runs] [reaction] [care] */
import { Game } from '../src/game.ts';
import { Input } from '../src/input.ts';
import { makeBot } from './bot.ts';
(globalThis as any).window = { addEventListener() {}, removeEventListener() {} };
const [runs, reaction, care] = [Number(process.argv[2] ?? 5), Number(process.argv[3] ?? 10), Number(process.argv[4] ?? 0.9)];
let wins = 0; const table: Record<string, unknown>[] = [];
for (let n = 0; n < runs; n++) {
  const g = new Game(), input = new Input(), bot = makeBot(reaction, care, 11 + n * 97);
  let deaths = 0, held: any = null, floor = 1, over = false; const floors: string[] = [], chains: number[] = [], how: Record<string, number> = {};
  let since = 0;
  for (let i = 0; i < 60 * 60 * 12 && !over; i++) {
    const m = bot(g);
    if (m.hold !== held) { if (held) input.inject(held, false); if (m.hold) input.inject(m.hold, true); held = m.hold; }
    if (m.tap) input.tap(m.tap);
    const epoch = g.epoch, was = g.floor;
    g.update(input);
    for (const e of g.events) { if (e.cue === 'death') { deaths++; how[g.floor] = (how[g.floor] ?? 0) + 1; } if (e.cue === 'blow') chains[e.variant ?? 1] = (chains[e.variant ?? 1] ?? 0) + 1; }
    g.events = [];
    if (g.epoch !== epoch) { over = true; floors.push(`${was}:out`); }
    else if (g.floor !== was) { floors.push(`${was}:${(g.time - since).toFixed(0)}s`); since = g.time; floor = g.floor; }
    if (g.finalTime) { floors.push(`K:${(g.time - since).toFixed(0)}s`); wins++; over = true; }
  }
  table.push({ floors: floors.join(' '), time: g.time.toFixed(0), deaths, on: JSON.stringify(how), chains: chains.map((c, i) => `x${i}:${c}`).filter(Boolean).join(' ') });
}
console.table(table); console.log(`won ${wins}/${runs}`);
