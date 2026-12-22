/** Turn a solution script into inputs and run a whole level headlessly. */
import { Sim, STEP, LOOP, IDLE, type Dir, type Input, type Track } from '../src/sim.ts';
import type { Level } from '../src/levels.ts';

export function* inputs(script: string): Generator<Input> {
  for (const token of script.trim().split(/\s+/)) {
    const n = Number(token.slice(1) || 1);
    const dir = 'URDL'.indexOf(token[0]);
    if (dir >= 0) for (let i = 0; i < n * STEP; i++) yield { held: [dir as Dir], tap: null, pop: false };
    else if (token[0] === 'w') for (let i = 0; i < n * STEP; i++) yield IDLE;
    else if (token[0] === 'x') yield { held: [], tap: null, pop: true };
    else if (token[0] !== '~') throw new Error(`bad token ${token}`);
  }
}

export function run(level: Level, echoes: Track[], script: string): Sim {
  const sim = new Sim(level, echoes);
  for (const input of inputs(script)) { if (sim.liveDone || sim.won) break; sim.step(input); }
  for (let i = 0; i < LOOP + 200 && !sim.settled && !sim.won; i++) sim.step(IDLE);
  return sim;
}

export function play(level: Level, scripts = level.solution): { sim: Sim; echoes: Track[]; wonOn: number } {
  const echoes: Track[] = [];
  let sim!: Sim;
  for (const [i, s] of scripts.entries()) {
    sim = run(level, echoes, s);
    if (sim.won) return { sim, echoes, wonOn: i + 1 };
    if (sim.snuffedAt < Infinity) throw new Error(`${level.name}: self ${i + 1} was snuffed at ${sim.snuffedAt}`);
    echoes.push(sim.live.track);
  }
  return { sim, echoes, wonOn: 0 };
}
