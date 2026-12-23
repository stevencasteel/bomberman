/** Every number worth arguing about, and what's on the trays each time round. */
import type { TreatKind } from './feast.ts';
export const TUNE = {
  /** Cells a second, and how much of that you keep while pouring. */
  speed: 3.7, potSpeed: 2.5, drag: 0.92,
  /** Seconds of pouring in a full kettle; how fast it comes back when you aren't; what one pop gives back. */
  tank: 4.6, refill: 1.6, sip: 0.022,
  /** How far behind you the fire hangs, in ticks: at the start of a chain, and how many links until it's at the serving's shortest. */
  gapFrom: 62, gapOver: 40,
  /** Links at which each piece starts being worth more, and how much more. Butter brings them all nearer, by this much a pat. */
  tiers: [6, 13, 21, 31, 43, 57], times: [1, 2, 4, 8, 12, 16, 20], butter: 0.82,
  /** How close fire has to come to a kernel, a popping kernel to the next one, and a burning puddle to a lump, in cells. */
  catchAt: 0.36, popReach: 0.62, crackAt: 0.45,
  /** Ticks a bomb takes to go off when the fire reaches it: next to none, so one left in your line goes off at your heels and gives you a leg up. */
  quick: 5,
  /** How hard a bomb throws you, in cells a tick; for how many ticks you're off the ground; and how much say you have while you are. */
  fling: 0.17, aloft: 20, grip: 0.18,
  /** Ticks a burnt end stays hot enough to catch new water; ticks of quiet before a chain is over. */
  linger: 20, settle: 26,
  /** Kernels in a lump and in a handful from above; ticks between handfuls (and while there's a chain going), and between lumps landing. */
  lump: 3, handful: 4, rainEvery: 150, rainHot: 70, lumpEvery: 7,
  /** What a golden one is worth, in ordinary ones; seconds before the first and between them. */
  gold: 5, goldAt: 14, goldEvery: 22,
  /** Get this close to the fire on your way off (in cells, and burning is at 0.3) and the bank is worth this much more. */
  shave: 0.48, shaveFor: 0.25,
  /** How far in front of you the water lands, in cells, and how near fire has to be to burn you, in eighths of a cell. */
  lip: 0.56, skin: 1.6,
  belly: 14, gulpEvery: 14,
};
export type Serving = { need: number; seconds: number; /** Shortest gap, in ticks. */ gap: number; /** Rain more loose kernels below this many. */ keep: number; pot: boolean; /** Every lump has popcorn in it; some have something else as well. */ lumps: [number, number, TreatKind?][]; heaps: [number, number, number][] };
/**
 * The trays as you'd see them, over the map in sim.ts: # is a lump, a number is that many loose kernels, and T, B, O and U are lumps with
 * a bigger tank, boots, a spare ball or butter inside. You start at the bottom left and the pot at the top right, so leave those clear.
 */
const HIDES: Record<string, TreatKind | undefined> = { '#': undefined, T: 'tank', B: 'boots', O: 'ball', U: 'butter' };
const lay = (map: string[]) => { const lumps: Serving['lumps'] = [], heaps: Serving['heaps'] = []; map.forEach((row, y) => [...row].forEach((c, x) => { if (c in HIDES) lumps.push(HIDES[c] ? [x, y, HIDES[c]] : [x, y]); else if (c > '0' && c <= '9') heaps.push([x, y, +c]); })); return { lumps, heaps }; };
const LIST: Serving[] = [
  { need: 120, seconds: 70, gap: 32, keep: 7, pot: false, ...lay([
    ' ..#...T.. ',
    ' 4.#.M.#.. ',
    ' ....4.... ',
    '  r     r  ',
    '..r.#.#.r..',
    '#....4....#',
    '...m#.#m..B',
    '...4.#.....']) },
  { need: 400, seconds: 70, gap: 30, keep: 8, pot: true, ...lay([
    ' .#..O..#. ',
    ' 4...M.... ',
    ' ..#...#.. ',
    '  r     r  ',
    '..r..4..r.#',
    '.#.....#...',
    '...m.U.m.#.',
    '....#..#.4.']) },
  { need: 900, seconds: 75, gap: 28, keep: 8, pot: true, ...lay([
    ' #...T.#.. ',
    ' ..4#M..4. ',
    ' .....#... ',
    '  r     r  ',
    '..r.#.#.r#.',
    '....4.4....',
    '#..m.#.m..#',
    '...#.U.#..B']) },
  { need: 1400, seconds: 75, gap: 27, keep: 8, pot: true, ...lay([
    ' ..#...#.. ',
    ' ...4M#..# ',
    ' #..U..... ',
    '  r     r  ',
    '..r.#.#.r..',
    '#....4....#',
    '...m.#.m...',
    '.4.O..#..4.']) },
  { need: 2000, seconds: 75, gap: 26, keep: 8, pot: true, ...lay([
    ' ..#...#.. ',
    ' .#.4M4.#. ',
    ' ....T.... ',
    '  r     r  ',
    '..r..4..r..',
    '#..#...#..#',
    '#..m.U.m...',
    '..4..#..#..']) },
];
/** After the ones with a menu, the kitchen goes round again with bigger bowls and a quicker fire. Below 24 ticks there is no stepping aside in time, only running on, so it stops there. */
export const SERVINGS = (i: number): Serving => { const n = LIST.length, s = LIST[i < n ? i : 1 + (i - 1) % (n - 1)], over = Math.max(0, i - n + 1); return over ? { ...s, need: LIST[n - 1].need + over * 500, gap: Math.max(24, 26 - over) } : s; };
