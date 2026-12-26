/**
 * Brute-force check that a room can't be cheesed: tries to clear it with k selves.
 * Each self is a (cell, tick) to blow at, reached by the earliest route, with a handful of waits.
 *   node rooms/tests/solve.ts <level index> <k> [waitStep]
 */
import { Sim, STEP, LOOP, IDLE, DX, DY, type Dir, type Track } from '../src/sim.ts';
import { LEVELS, type Level } from '../src/levels.ts';

/** All (cell, arrival) pairs for one more self, by breadth-first search in whole steps against the echoes' timeline. */
function routes(level: Level, echoes: Track[]): { cell: number; path: (Dir | null)[] }[] {
  type Node = { cell: number; path: (Dir | null)[] };
  // Timeline without the live self interfering: park a dummy that never pops early.
  const base = new Sim(level, echoes);
  const start = base.board.start, w = base.board.w;
  const out: Node[] = [], first = new Map<number, number>();
  let frontier: Node[] = [{ cell: start, path: [] }];
  first.set(start, 0); out.push(frontier[0]);
  const steps = LOOP / STEP;
  for (let s = 0; s < steps && frontier.length; s++) {
    // walkable at time s*STEP as the live self starts its step
    while (base.t < s * STEP) base.step(IDLE);
    const next: Node[] = [];
    const seen = new Set<number>();
    for (const n of frontier) for (let d = -1; d < 4; d++) {
      const c = d < 0 ? n.cell : n.cell + DX[d] + DY[d] * w;
      if (d >= 0 && !base.walkable(c)) continue;
      if (seen.has(c)) continue;
      seen.add(c);
      const node = { cell: c, path: [...n.path, d < 0 ? null : d as Dir] };
      next.push(node);
      if (!first.has(c)) { first.set(c, s + 1); out.push(node); }
    }
    frontier = next;
  }
  return out;
}

function simulate(level: Level, echoes: Track[], path: (Dir | null)[], wait: number, pop: boolean): Sim {
  const sim = new Sim(level, echoes);
  for (const d of path) for (let i = 0; i < STEP && !sim.liveDone; i++) sim.step(d === null ? IDLE : { held: [d], tap: null, pop: false });
  for (let i = 0; i < wait * STEP && !sim.liveDone; i++) sim.step(IDLE);
  if (pop && !sim.liveDone) sim.step({ held: [], tap: null, pop: true });
  while (!sim.settled && !sim.won) sim.step(IDLE);
  return sim;
}

export function solve(level: Level, k: number, waitStep = 6, limit = 3): string[][] {
  const found: string[][] = [];
  const name = (path: (Dir | null)[], wait: number, pop: boolean) => {
    let s = '', last: Dir | null | undefined, n = 0;
    const flush = () => { if (last !== undefined) s += `${last === null ? 'w' : 'URDL'[last]}${n} `; };
    for (const d of path) { if (d === last) n++; else { flush(); last = d; n = 1; } }
    flush();
    return `${s}${wait ? `w${wait} ` : ''}${pop ? 'x' : '~'}`;
  };
  const go = (echoes: Track[], left: number, scripts: string[]) => {
    for (const r of routes(level, echoes)) {
      const free = LOOP / STEP - r.path.length;
      const waits: [number, boolean][] = [[0, true]];
      for (let w = waitStep; w < free; w += waitStep) waits.push([w, true]);
      waits.push([0, false]);
      for (const [wait, pop] of waits) {
        if (found.length >= limit) return;
        const sim = simulate(level, echoes, r.path, wait, pop);
        if (sim.snuffedAt < Infinity) continue;
        const s = [...scripts, name(r.path, wait, pop)];
        if (sim.won) { found.push(s); continue; }
        if (left > 1) go([...echoes, sim.live.track], left - 1, s);
      }
    }
  };
  go([], k, []);
  return found;
}

if (process.argv[1]?.endsWith('solve.ts')) {
  const [i, k, w] = process.argv.slice(2).map(Number);
  console.time('solve');
  const r = solve(LEVELS[i], k, w || 6, 5);
  console.log(`${LEVELS[i].name} with ${k}:`, r.length ? r.map(s => s.join('  |  ')).join('\n') : 'impossible');
  console.timeEnd('solve');
}
