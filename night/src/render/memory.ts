/** Frame state: device scale for crisp caches + a memory of recent flames (scorch, smoke, embers). */
import type { Flame, Game } from '../game.ts';
import { T } from './draw.ts';

export let deviceScale = 1;

type Remembered = { id: number; born: number; ox: number; oy: number; cells: { col: number; row: number }[]; tips: { x: number; y: number; dx: number; dy: number }[] };
/** A persistent soot mark left by one blast: a star at the origin plus a charred streak per arm. */
type Burn = { born: number; ox: number; oy: number; seed: number; arms: { dx: number; dy: number; len: number }[] };
export const memory = {
  epoch: -1, stage: 0, lastTime: -1,
  flames: new Map<number, Remembered>(),
  /** cell key -> time the cell was last scorched and how hard (drives the cooling glow). */
  scorch: new Map<number, { born: number; heavy: boolean }>(),
  /** flame id -> soot mark; persists until the stage resets (capped, oldest dropped). */
  burns: new Map<number, Burn>(),
};
export const SCORCH_GLOW = 1.8;
export const SMOKE_LIFE = 1.5;
const MAX_BURNS = 48;

/**
 * Called once per frame before any world drawing. `scale` is the canvas transform scale (device
 * pixels per logical pixel) so cached layers render at native resolution.
 */
export function beginWorldFrame(game: Game, scale: number) {
  deviceScale = Math.max(0.5, Math.min(4, scale));
  observeWorld(game);
}

/**
 * Records new flames (scorch decals, lingering smoke, embers). Runs every simulation tick through the
 * Effects observer hook and again each frame, so the result never depends on render cadence.
 */
export function observeWorld(game: Game) {
  if (game.epoch !== memory.epoch || game.floor !== memory.stage || game.time < memory.lastTime - 1e-6) {
    memory.flames.clear();
    memory.scorch.clear();
    memory.burns.clear();
    memory.epoch = game.epoch;
    memory.stage = game.floor;
  }
  memory.lastTime = game.time;
  for (const f of game.flames) {
    if (memory.flames.has(f.id) || memory.burns.has(f.id)) continue;
    const born = game.time - f.age;
    const o = f.cells[0];
    const tips: Remembered['tips'] = [];
    const burnArms: Burn['arms'] = [];
    for (const arm of arms(f)) {
      if (arm.length === 0) continue;
      tips.push({ x: (o.col + 0.5 + arm.dx * arm.length) * T, y: (o.row + 0.5 + arm.dy * arm.length) * T, dx: arm.dx, dy: arm.dy });
      // The soot runs a little past the last burning cell when open floor lies beyond it.
      const beyond = game.board[o.row + arm.dy * (arm.length + 1)]?.[o.col + arm.dx * (arm.length + 1)];
      burnArms.push({ dx: arm.dx, dy: arm.dy, len: arm.length * T + (beyond === 'floor' ? 34 : 22) });
    }
    memory.flames.set(f.id, { id: f.id, born, ox: (o.col + 0.5) * T, oy: (o.row + 0.5) * T, cells: f.cells.slice(), tips });
    memory.burns.set(f.id, { born, ox: (o.col + 0.5) * T, oy: (o.row + 0.5) * T, seed: f.id, arms: burnArms });
    if (memory.burns.size > MAX_BURNS) memory.burns.delete(memory.burns.keys().next().value as number);
    f.cells.forEach((c, i) => {
      const k = c.col * 64 + c.row;
      const prev = memory.scorch.get(k);
      memory.scorch.set(k, { born: Math.max(prev?.born ?? -1e9, born), heavy: i === 0 || !!prev?.heavy });
    });
  }
  for (const [id, m] of memory.flames) if (game.time - m.born > SMOKE_LIFE) memory.flames.delete(id);
  for (const [k, s] of memory.scorch) if (game.time - s.born > SCORCH_GLOW) memory.scorch.delete(k);
}

type Arm = { dx: number; dy: number; length: number };
export function arms(f: Flame): Arm[] {
  const o = f.cells[0];
  const out: Arm[] = [
    { dx: 0, dy: -1, length: 0 }, { dx: 0, dy: 1, length: 0 }, { dx: -1, dy: 0, length: 0 }, { dx: 1, dy: 0, length: 0 },
  ];
  for (let i = 1; i < f.cells.length; i++) {
    const c = f.cells[i];
    const dx = Math.sign(c.col - o.col), dy = Math.sign(c.row - o.row);
    const arm = out.find(a => a.dx === dx && a.dy === dy);
    if (arm) arm.length = Math.max(arm.length, Math.abs(c.col - o.col) + Math.abs(c.row - o.row));
  }
  return out;
}
