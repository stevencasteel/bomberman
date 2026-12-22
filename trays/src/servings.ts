/** Every number worth arguing about, and what's on the trays each time round. */
import type { TreatKind } from './feast.ts';
export const TUNE = {
  /** Cells a second, and how much of that you keep while pouring. */
  speed: 3.7, potSpeed: 2.5, drag: 0.92,
  /** Seconds of pouring in a full kettle; how fast it comes back when you aren't; what one pop gives back. */
  tank: 4.2, refill: 1.4, sip: 0.05,
  /** How far behind you the fire hangs, in ticks: at the start of a chain, and how many links until it's at the serving's shortest. */
  gapFrom: 66, gapOver: 45,
  /** Links at which each piece starts being worth one more. */
  tiers: [6, 14, 26, 42],
  /** How close fire has to come to a kernel, and a popping kernel to the next one, in cells. */
  catchAt: 0.36, popReach: 0.62,
  /** Ticks a burnt end stays hot enough to catch new water; ticks of quiet before a chain is over. */
  linger: 20, settle: 26,
  lump: 6, handful: 7, rainEvery: 100, belly: 14, gulpEvery: 9,
};
export type Serving = { need: number; seconds: number; /** Shortest gap, in ticks. */ gap: number; /** Rain more kernels below this many. */ keep: number; pot: boolean; lumps: [number, number, ('corn' | TreatKind)?][]; heaps: [number, number, number][] };
const LIST: Serving[] = [
  { need: 40, seconds: 70, gap: 30, keep: 34, pot: false, lumps: [[3, 0, 'corn'], [7, 0, 'tank'], [3, 2], [7, 2, 'corn'], [4, 4, 'corn'], [6, 4], [0, 6, 'boots'], [10, 6, 'corn'], [5, 5, 'corn'], [5, 7]], heaps: [[3, 5, 6], [7, 5, 7], [9, 7, 6], [2, 1, 6], [6, 1, 7]] },
  { need: 90, seconds: 70, gap: 28, keep: 40, pot: true, lumps: [[2, 0, 'corn'], [8, 0, 'corn'], [5, 0, 'ball'], [0, 5, 'corn'], [10, 5, 'corn'], [4, 6, 'butter'], [6, 6, 'corn'], [5, 7]], heaps: [[4, 1, 6], [6, 2, 6], [1, 6, 7], [9, 6, 7], [5, 5, 8]] },
  { need: 160, seconds: 75, gap: 26, keep: 46, pot: true, lumps: [[1, 1, 'corn'], [9, 1, 'corn'], [4, 2, 'tank'], [6, 0, 'corn'], [1, 7, 'boots'], [9, 7, 'corn'], [3, 7, 'corn'], [7, 5, 'butter'], [5, 5, 'corn']], heaps: [[3, 0, 7], [7, 1, 7], [2, 5, 7], [8, 5, 7], [5, 7, 8]] },
];
/** After the ones with a menu, the kitchen starts improvising. */
export const SERVINGS = (i: number): Serving => { const s = LIST[i < LIST.length ? i : 1 + (i - 1) % 2], over = Math.max(0, i - LIST.length + 1); return { ...s, need: Math.round(s.need * (1 + over * 0.45)), gap: Math.max(23, s.gap - over) }; };
