/** Flames: layered, licking, white-hot core; fireball at the origin; cools to embers and smoke. */
import { CONFIG as C, type Theme } from '../config.ts';
import type { Flame, Game } from '../game.ts';
import { fireRegion } from './arena.ts';
import { ARENA_H, ARENA_W, blob, box, clamp01, hash, lerp, T, TAU, type Ctx } from './draw.ts';
import { arms, memory, SMOKE_LIFE } from './memory.ts';

export const flameLife = (a: number) => (a < C.lethalLife ? 1 : clamp01((C.flameLife - a) / (C.flameLife - C.lethalLife)));

/**
 * Soot rim (dark contour scorched onto the floor), red rim, orange body, yellow, white-hot core. The
 * yellow and core layers are filled with a per-blast temperature gradient (see BODY_RAMP/CORE_RAMP).
 */
const FLAME_LAYERS = [
  { m: 1.2, lift: -1, color: '#1c0f0b', min: 0, alpha: 0.34, ragged: true, tongues: true },
  { m: 1.0, lift: 0, color: '#c8261a', min: 0, alpha: 0.97, ragged: true, tongues: true },
  { m: 0.78, lift: 1.5, color: '#ff8024', min: 0.1, alpha: 1, ragged: true, tongues: true },
  { m: 0.5, lift: 3, color: '#ffd23f', min: 0.28, alpha: 1, ragged: false, tongues: true },
  { m: 0.34, lift: 4, color: '#fffbe8', min: 0.5, alpha: 1, ragged: false, tongues: false },
];

function tongue(ctx: Ctx, x: number, y: number, dx: number, dy: number, len: number, w: number) {
  // Same winding as ctx.arc (clockwise on screen) so nonzero fill unions cleanly.
  const px = dy, py = -dx;
  ctx.moveTo(x + px * w, y + py * w);
  ctx.quadraticCurveTo(x + px * w * 0.5 + dx * len * 0.55, y + py * w * 0.5 + dy * len * 0.55, x + dx * len, y + dy * len);
  ctx.quadraticCurveTo(x - px * w * 0.5 + dx * len * 0.55, y - py * w * 0.5 + dy * len * 0.55, x - px * w, y - py * w);
  ctx.closePath();
}

function circle(ctx: Ctx, x: number, y: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
}

/** Flame temperature: 1 while white-hot at detonation, cooling through yellow and orange with age. */
export function flameTemp(age: number) {
  return age < 0.03 ? 1 : Math.exp(-(age - 0.03) / 0.13);
}

type RGB = [number, number, number];
export const hexRgb = (h: string): RGB => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** Temperature ramps (index 0 = coolest) for the hot interior layers. */
const BODY_RAMP = ['#ff7a22', '#ff9a2c', '#ffbd3a', '#ffdc52', '#fff2a8'].map(hexRgb);
const CORE_RAMP = ['#ffc65a', '#ffe08a', '#fff0c0', '#fffbe8', '#ffffff'].map(hexRgb);
function ramp(stops: RGB[], t: number, alpha = 1) {
  const x = clamp01(t) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const a = stops[i], b = stops[i + 1];
  return `rgba(${Math.round(lerp(a[0], b[0], f))},${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))},${alpha})`;
}

/** True when the cell lies in the outer wall frame (fire never runs onto the frame). */
export const frameCell = (col: number, row: number) => col <= 0 || row <= 0 || col >= C.columns - 1 || row >= C.rows - 1;

export function drawFlames(ctx: Ctx, game: Game) {
  if (game.flames.length === 0) return;
  ctx.save();
  // Fire burns on open floor only: blocks and standing crates stay crisp beside it.
  ctx.clip(fireRegion(game));
  // Oldest first, so the freshest blast always reads on top.
  const order = game.flames.slice().sort((a, b) => b.age - a.age);
  // Shared silhouette: every flame's soot contour and red rim merge into one fire mass.
  for (let k = 0; k < 2; k++) for (const flame of order) drawFlameLayer(ctx, game.time, flame, k);
  // Per blast: each bomb keeps its own orange body, yellow body and white core, brightest at its own
  // origin and cooling with its own age, so the lanes of a chain stay distinct.
  for (const flame of order) for (let k = 2; k < FLAME_LAYERS.length; k++) drawFlameLayer(ctx, game.time, flame, k);
  ctx.globalAlpha = 1;
  drawFlameCores(ctx, game, order);
  ctx.restore();
}

/** Tapered quad from (x0,y0) to (x1,y1), half-width w0 at the start and w1 at the end. */
function taper(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1, px = -(y1 - y0) / len, py = (x1 - x0) / len;
  ctx.moveTo(x0 + px * w0, y0 + py * w0);
  ctx.lineTo(x1 + px * w1, y1 + py * w1);
  ctx.arc(x1, y1, w1, Math.atan2(py, px), Math.atan2(py, px) + Math.PI, true);
  ctx.lineTo(x0 - px * w0, y0 - py * w0);
  ctx.closePath();
}

/**
 * White-hot core: an additive line down the exact centre of every lethal lane (grid aligned through
 * each burning cell, with a bead of heat on every cell centre) and a searing origin. It holds while
 * the fire is lethal, cooling from white to yellow, so each lane of a chain reads on its own.
 */
function drawFlameCores(ctx: Ctx, game: Game, order: Flame[]) {
  // Lines are painted (not added), so where the lanes of a chain cross they do not sum to white.
  const beads = new Map<number, number>();
  for (const flame of order) {
    const a = flame.age;
    const core = flameLife(a);
    if (core <= 0.02) continue;
    const temp = flameTemp(a), heat = a < 0.2 ? 1 : clamp01((C.flameLife - a) / (C.flameLife - 0.2));
    const ext = 1 - (1 - clamp01(a / 0.05)) ** 2;
    const lift = 3 * heat;
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T - lift;
    const flick = 0.9 + 0.1 * Math.sin(game.time * (33 + (flame.id % 4) * 5) + flame.id);
    const hot = 0.55 + 0.45 * temp;
    const list = arms(flame);
    // Thin warm core line down each lane, then white-hot only for the first stretch off the origin.
    const bands: [number, number, string, number][] = [
      [4.6, 2.6, ramp(CORE_RAMP, 0.15 + 0.35 * hot, 0.82 * core * flick), 1e9],
      [2.4, 0.6, `rgba(255,253,240,${0.95 * core * hot})`, T * 0.85],
    ];
    for (const [w0, w1, color, cap] of bands) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const arm of list) {
        if (arm.length === 0) continue;
        const walled = frameCell(o.col + arm.dx * (arm.length + 1), o.row + arm.dy * (arm.length + 1));
        const D = Math.min(cap, (arm.length * T + (walled ? 2 : 9)) * ext);
        taper(ctx, ox, oy, ox + arm.dx * D, oy + arm.dy * D, w0, w1);
      }
      ctx.fill();
    }
    // A bead of heat on every burning cell (one per cell, however many lanes cross it).
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      const cx = (c.col + 0.5) * T, cy = (c.row + 0.5) * T - lift;
      if (Math.abs(cx - ox) + Math.abs(cy - oy) > (Math.abs(c.col - o.col) + Math.abs(c.row - o.row)) * T * ext + 1) continue;
      const k = c.col * 64 + c.row;
      beads.set(k, Math.max(beads.get(k) ?? 0, 0.3 * core * flick));
    }
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // One hot bead per burning cell: the eye can count the lethal tiles through a merged blaze.
  for (const [k, a] of beads) {
    const x = (Math.floor(k / 64) + 0.5) * T, y = (k % 64 + 0.5) * T - 3;
    blob(ctx, x, y, 14, '#ffc870', a, 'glow');
    blob(ctx, x, y, 5.5, '#fff0c0', a * 1.6, 'core');
  }
  // Searing origin: the one white-hot spot of each blast.
  for (const flame of order) {
    const a = flame.age;
    const core = flameLife(a);
    if (core <= 0.02) continue;
    const temp = flameTemp(a), heat = a < 0.2 ? 1 : clamp01((C.flameLife - a) / (C.flameLife - 0.2));
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T - 3 * heat;
    blob(ctx, ox, oy, 24, '#ffe9b0', 0.5 * core, 'glow');
    blob(ctx, ox, oy, 9 + 4 * temp, '#ffffff', 0.9 * core * (0.55 + 0.45 * temp), 'core');
  }
  ctx.restore();
}

function drawFlameLayer(ctx: Ctx, time: number, flame: Flame, k: number) {
  const a = flame.age;
  const heat = a < 0.2 ? 1 : clamp01((C.flameLife - a) / (C.flameLife - 0.2));
  const temp = flameTemp(a);
  const o = flame.cells[0];
  let ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
  const ext = 1 - (1 - clamp01(a / 0.05)) ** 2;
  const seed = flame.id * 1.37;
  const swell = a < 0.12 ? 1.1 - a * 0.8 : 1;
  const W = 21 * (0.45 + 0.55 * heat) * swell;
  let fireball = (a < 0.2 ? lerp(38, 25, (a / 0.2) ** 1.2) : 25) * (0.5 + 0.5 * heat);
  // Against the wall frame the fireball leans away from the wall and never spills over it.
  const reachR = fireball * 1.25 + 3;
  const left = ox - T, right = ARENA_W - T - ox, bottom = ARENA_H - T - oy, top = oy - T;
  if (left < reachR) ox += Math.min(12, reachR - left);
  if (right < reachR) ox -= Math.min(12, reachR - right);
  if (bottom < reachR) oy -= Math.min(10, reachR - bottom);
  const room = Math.min(ox - T, ARENA_W - T - ox, ARENA_H - T - oy);
  fireball = Math.min(fireball, (room + 2) / 1.25);
  const crown = clamp01((top - fireball * 0.6) / (fireball * 1.5));
  const list = arms(flame);
  const L = FLAME_LAYERS[k];
  if (heat <= L.min) return;
  // Each blast flickers on its own phase.
  const flick = k >= 3 ? 0.92 + 0.08 * Math.sin(time * (29 + (flame.id % 5) * 3) + flame.id * 2.3) : 1;
  const m = L.m * (0.5 + 0.5 * clamp01((heat - L.min) / 0.25)) * flick * (k === 4 ? 0.78 : k === 3 ? 0.92 : 1);
  const w = W * m;
  const lift = L.lift * heat;
  const ragged = L.ragged;
  ctx.globalAlpha = k < 2 ? L.alpha * (0.5 + 0.5 * heat) : L.alpha;
  if (k >= 3) {
    // Radial temperature falloff from this blast's own origin.
    let reach = 40;
    for (const arm of list) reach = Math.max(reach, arm.length * T + 30);
    const g = ctx.createRadialGradient(ox, oy - lift, 0, ox, oy - lift, reach);
    if (k === 3) {
      g.addColorStop(0, ramp(BODY_RAMP, temp));
      g.addColorStop(0.35, ramp(BODY_RAMP, temp * 0.7));
      g.addColorStop(1, ramp(BODY_RAMP, temp * 0.3));
    } else {
      // The white-hot body stays at the origin; the lanes run yellow-orange.
      g.addColorStop(0, ramp(CORE_RAMP, temp));
      g.addColorStop(Math.min(0.5, 34 / reach), ramp(CORE_RAMP, temp * 0.8, 0.9));
      g.addColorStop(Math.min(0.85, 58 / reach), ramp(CORE_RAMP, temp * 0.4, 0));
      g.addColorStop(1, ramp(CORE_RAMP, temp * 0.4, 0));
    }
    ctx.fillStyle = g;
  } else ctx.fillStyle = L.color;
  ctx.beginPath();
  // Origin fireball with a licking crown.
  const R = fireball * m;
  circle(ctx, ox, oy - lift, R);
  if (ragged) {
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * TAU + time * 1.7 + seed;
      const rr = R * (0.42 + 0.1 * Math.sin(time * 37 + i * 2.3 + seed));
      circle(ctx, ox + Math.cos(ang) * R * 0.72, oy - lift + Math.sin(ang) * R * 0.72, rr);
    }
  }
  if (L.tongues && crown > 0.05) {
    for (let i = -1; i <= 1; i++) {
      const len = R * (0.7 + 0.4 * (0.5 + 0.5 * Math.sin(time * 29 + i * 1.9 + seed))) * crown;
      const ang = -Math.PI / 2 + i * 0.62 + 0.12 * Math.sin(time * 11 + i);
      tongue(ctx, ox + Math.cos(ang) * R * 0.78, oy - lift + Math.sin(ang) * R * 0.78, Math.cos(ang), Math.sin(ang), len, R * 0.3);
    }
  }
  // Arms: a tapered body plus ragged, licking edges.
  for (let d = 0; d < list.length; d++) {
    const arm = list[d];
    if (arm.length === 0) continue;
    const dx = arm.dx, dy = arm.dy, px = dy, py = -dx;
    const horizontal = dy === 0;
    const w2 = w * 0.72;
    // A lane that ends against the frame stops short of it with a rounded tip.
    const walled = frameCell(o.col + dx * (arm.length + 1), o.row + dy * (arm.length + 1));
    const ax = (o.col + 0.5) * T, ay = (o.row + 0.5) * T;
    const D = (arm.length * T + (walled ? Math.max(0, T / 2 - w2 - 5) : 13)) * ext;
    const tipX = ax + dx * D, tipY = ay + dy * D - lift;
    if (!ragged) {
      // Hot interior: one smooth, gently wavering tongue (no beaded edge).
      const n = Math.max(2, Math.ceil(D / 6));
      for (const side of [1, -1]) {
        for (let j = 0; j <= n; j++) {
          const i = side > 0 ? j : n - j;
          const s = (i / n) * D, u = i / n;
          const wv = w * (1 - 0.28 * u) * (0.86 + 0.14 * Math.cos((s / T) * TAU)) * (1 + 0.1 * Math.sin(time * 31 + i * 1.9 + side * 2.2 + d + seed));
          const x = ax + dx * s + px * wv * side, y = ay + dy * s - lift + py * wv * side;
          if (side > 0 && j === 0) ctx.moveTo(ox + px * w, oy - lift + py * w);
          ctx.lineTo(x, y);
        }
      }
      ctx.lineTo(ox - px * w, oy - lift - py * w);
      ctx.closePath();
      circle(ctx, tipX, tipY, w2);
      if (L.tongues && !walled) {
        const flickT = 0.5 + 0.5 * Math.sin(time * 37 + d * 2.1 + seed);
        tongue(ctx, tipX + dx * w2 * 0.4, tipY + dy * w2 * 0.4, dx * 0.93, dy * 0.93 - (horizontal ? 0.36 : 0), w2 * (0.8 + 0.8 * flickT), w2 * 0.72);
      }
      continue;
    }
    ctx.moveTo(ox + px * w, oy - lift + py * w);
    ctx.lineTo(tipX + px * w2, tipY + py * w2);
    ctx.lineTo(tipX - px * w2, tipY - py * w2);
    ctx.lineTo(ox - px * w, oy - lift - py * w);
    ctx.closePath();
    circle(ctx, tipX, tipY, w2);
    const step = 7;
    const n = Math.max(1, Math.floor(D / step));
    for (let i = 1; i <= n; i++) {
      const s = i * step;
      const u = s / Math.max(1, D);
      // Each burning cell swells at its centre and pinches at the joins, so the lane reads tile by tile.
      const cell = 0.84 + 0.16 * Math.cos((s / T) * TAU);
      const wi = w * (1 - 0.24 * u) * cell;
      const cx = ax + dx * s, cy = ay + dy * s - lift;
      const ci = Math.round(s / T);
      for (const side of [1, -1]) {
        // Two-octave flicker, re-seeded per cell: the edge of every tile licks on its own.
        const nz = 0.65 * Math.sin(time * 43 + i * 2.3 + side * 1.7 + d + seed + k) + 0.35 * Math.sin(time * 71 + ci * 5.1 + side * 3.3 + i * 0.7 + seed);
        const off = wi * 0.6, rr = wi * (0.46 + 0.16 * nz);
        circle(ctx, cx + px * off * side, cy + py * off * side, rr);
      }
      if (i % 2 === 0) {
        const lick = 0.5 + 0.5 * Math.sin(time * 27 + i * 1.9 + d * 1.3 + seed);
        if (horizontal) tongue(ctx, cx, cy - wi * 0.8, 0, -1, wi * (0.45 + 0.6 * lick) * (cy - T > 30 ? 1 : 0.4), wi * 0.36);
        else {
          const side = (i / 2) % 2 ? 1 : -1;
          tongue(ctx, cx + side * wi * 0.8, cy, side * 0.72, -0.7, wi * (0.4 + 0.5 * lick), wi * 0.34);
        }
      }
    }
    if (L.tongues && !walled) {
      const flickT = 0.5 + 0.5 * Math.sin(time * 37 + d * 2.1 + seed);
      tongue(ctx, tipX + dx * w2 * 0.4, tipY + dy * w2 * 0.4, dx * 0.93, dy * 0.93 - (horizontal ? 0.36 : 0), w2 * (0.8 + 0.8 * flickT), w2 * 0.72);
    }
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

// ---- Smoke ----------------------------------------------------------------------------------

/** Tip billow cluster: forward offset, sideways spread and base radius per billow. */
const TIP_OUT = [0, 10, 5, 18], TIP_SIDE = [-1, 0, 1, 0.35], TIP_R = [12, 16, 12, 9];
/** Smoke tones: a translucent body, a pale sunlit crown and the fire-lit underside. */
const SMOKE = {
  1: { body: '#4c565c', top: '#aab5ba', warm: '#ff8a3c' },
  2: { body: '#54443f', top: '#b8a196', warm: '#ff8a3c' },
} as const;
type Billow = { x: number; y: number; r: number; a: number; lit: number };
const billows: Billow[] = [];

function billow(x: number, y: number, r: number, a: number, lit: number) {
  if (a <= 0.02 || r <= 0.5) return;
  // Smoke piles up against the wall frame instead of being sliced flat by it.
  const mx = Math.min(r + 2, (ARENA_W - 2 * T) / 2), my = Math.min(r * 0.8 + 2, (ARENA_H - 2 * T) / 2);
  x = Math.max(T + mx, Math.min(ARENA_W - T - mx, x));
  y = Math.max(T + my, Math.min(ARENA_H - T - my, y));
  billows.push({ x, y, r, a: Math.min(1, a), lit });
}

/**
 * Soft volumetric puffs from layered translucent discs (no outline): a faint outer veil, a denser
 * body, a fire-lit underside (additive) and a pale crown, so smoke reads as rolling vapour with depth
 * instead of flat dark discs. Vector discs: sprite passes stall software rasterizers here.
 */
function flushBillows(ctx: Ctx, two: boolean, warmClip?: Path2D) {
  if (billows.length === 0) return;
  const pal = SMOKE[two ? 2 : 1];
  const pass = (color: string, alpha: (b: Billow) => number, dx: number, dy: number, scale: number) => {
    ctx.fillStyle = color;
    for (const b of billows) {
      const a = alpha(b);
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(b.x + dx * b.r, b.y + dy * b.r, Math.max(0.1, b.r * scale), 0, TAU);
      ctx.fill();
    }
  };
  pass(pal.body, b => b.a * 0.12, 0, -0.04, 1.34);
  pass(pal.body, b => b.a * 0.2, 0, 0, 1.04);
  pass(pal.body, b => b.a * 0.3, 0.02, 0.05, 0.72);
  // The fire-lit undersides are light: they glow over the burning floor, never over a block.
  ctx.save();
  if (warmClip) ctx.clip(warmClip);
  ctx.globalCompositeOperation = 'lighter';
  pass(pal.warm, b => b.a * b.lit * 0.26, 0.04, 0.34, 0.68);
  pass(pal.warm, b => b.a * b.lit * 0.22, 0.04, 0.44, 0.42);
  ctx.restore();
  pass(pal.top, b => b.a * 0.22, -0.18, -0.34, 0.54);
  ctx.globalAlpha = 1;
  billows.length = 0;
}

/**
 * Blast smoke from the flame memory. 'under' runs before the flames: billows roll off the lane
 * edges while the fire burns (the fire covers their inner halves, so they frame it). 'over' runs
 * after the flames and before the actors: billows over the cooler lane ends (never on a white-hot
 * origin), the edge billows once the fire is gone, and thick smoke boiling off every cell as it cools.
 */
export function drawSmoke(ctx: Ctx, game: Game, layer: 'under' | 'over') {
  if (memory.flames.size === 0) return;
  const two = game.stage === 2;
  const span = SMOKE_LIFE - 0.1;
  const origins = new Set<number>();
  for (const f of game.flames) origins.add(f.cells[0].col * 64 + f.cells[0].row);
  // Hold, then thin out over the second half of life.
  const fade = (u: number) => (u < 0.4 ? 1 : 1 - (u - 0.4) / 0.6);
  for (const f of memory.flames.values()) {
    const age = game.time - f.born;
    if (age < 0) continue;
    const alive = age < C.flameLife;
    const lit = clamp01(1 - (age - C.flameLife) / 0.35);
    for (let i = 0; i < f.tips.length; i++) {
      const tip = f.tips[i];
      const onCore = origins.has(Math.floor(tip.x / T) * 64 + Math.floor(tip.y / T));
      if ((layer === 'over') !== (!alive || !onCore)) continue;
      const vertical = tip.dx === 0;
      for (let j = 0; j < 4; j++) {
        const la = age - j * 0.025;
        if (la <= 0) continue;
        const u = clamp01((la + j * 0.025) / span);
        if (u >= 1) continue;
        const out = 27 + TIP_OUT[j] + la * 24, side = TIP_SIDE[j] * (12 + la * 16);
        const x = tip.x + tip.dx * out + (vertical ? side : 0) + la * 6;
        const y = tip.y + tip.dy * out + (vertical ? 0 : side * 0.6) - 4 - la * 34;
        const r = (TIP_R[j] + la * 16) * (0.65 + 0.35 * clamp01(la / 0.06)) * (1 - 0.3 * u);
        billow(x, y, r, (alive ? 0.92 : 0.78) * fade(u) * clamp01(la / 0.05), lit);
      }
    }
    if ((layer === 'under') === alive) {
      for (let i = 0; i < f.tips.length; i++) {
        const tip = f.tips[i];
        const len = Math.round((Math.abs(tip.x - f.ox) + Math.abs(tip.y - f.oy)) / T);
        // Perpendicular pointing up-screen (smoke rises): horizontal arms smoke on their top edge.
        let px = tip.dy, py = -tip.dx;
        if (py > 0 || (py === 0 && px > 0)) { px = -px; py = -py; }
        const vertical = tip.dx === 0;
        for (let c = 1; c <= len; c++) {
          for (let e = 0; e < (vertical ? 4 : 2); e++) {
            const sd = vertical && e >= 2 ? -1 : 1;
            const h = hash(f.id, i * 16 + c * 4 + e, 31);
            const la = age - c * 0.015 - (e % 2) * 0.02;
            if (la <= 0) continue;
            const u = clamp01((la + c * 0.015) / span);
            if (u >= 1) continue;
            const along = c * T - 18 + (e % 2) * 20 + h * 8, off = 24 + (e % 2) * 4 + la * 16;
            const x = f.ox + tip.dx * along + px * sd * off + la * 6;
            const y = f.oy + tip.dy * along + py * sd * off - 2 - la * (26 + h * 12);
            billow(x, y, (12 + h * 5 + la * 14) * (0.65 + 0.35 * clamp01(la / 0.06)) * (1 - 0.3 * u), (alive ? 0.88 : 0.74) * fade(u) * clamp01(la / 0.05), lit);
          }
        }
      }
      // Soot thrown up into the corners above the fireball.
      const u = clamp01(age / span);
      for (const sx of [-1, 1]) {
        billow(f.ox + sx * (31 + age * 12), f.oy - 30 - age * 32, (13 + age * 14) * (0.65 + 0.35 * clamp01(age / 0.06)) * (1 - 0.3 * u), (alive ? 0.85 : 0.72) * fade(u) * clamp01(age / 0.05), lit);
      }
    }
    if (layer === 'over' && age > 0.22) {
      // Body smoke boils up off every cell as the fire cools (the origin waits for its core to die).
      for (let c = 0; c < f.cells.length; c++) {
        const la = age - 0.22 - (c === 0 ? 0.12 : 0.02 * (c % 3));
        if (la <= 0) continue;
        const u = clamp01(la / (SMOKE_LIFE - 0.3));
        if (u >= 1) continue;
        const cell = f.cells[c];
        const h = hash(f.id, c, 3);
        const x = (cell.col + 0.5) * T + (h - 0.5) * 16 + la * 10;
        const y = (cell.row + 0.5) * T - 6 - la * (30 + h * 16);
        billow(x, y, (12 + h * 4 + la * 14) * (0.6 + 0.4 * clamp01(la / 0.12)) * (1 - 0.25 * u), 0.62 * fade(u) * clamp01(la / 0.1), lit * 0.8);
      }
    }
  }
  if (layer === 'under') {
    // Ground smoke rolling off the lanes stays on the open floor, so blocks beside a blast stay crisp.
    ctx.save();
    ctx.clip(fireRegion(game));
    flushBillows(ctx, two);
    ctx.restore();
  } else flushBillows(ctx, two, fireRegion(game));
}

export function drawDebris(ctx: Ctx, game: Game, theme: Theme) {
  // The crate bursts apart: four quarters are blown outward at once (fast ease-out), spinning as
  // they go and trailing motion smears, so even the blast's first frames read as an explosion.
  const two = game.stage === 2;
  const top = two ? '#d2a070' : '#b57c4c', face = two ? '#8a5634' : '#7d4f34', light = two ? '#fbe3bc' : '#dca570';
  const smear = two ? '255,220,170' : '255,214,160';
  for (const d of game.debris) {
    const t = clamp01(d.age / 0.3);
    if (t >= 1) continue;
    const cx = (d.col + 0.5) * T, cy = (d.row + 0.5) * T;
    const e = 1 - (1 - t) ** 2.4;
    ctx.lineCap = 'round';
    for (let q = 0; q < 4; q++) {
      const sx = q % 2 ? 1 : -1, sy = q < 2 ? -1 : 1;
      const h = hash(d.col * 7 + q, d.row, 61);
      const dist = 5 + e * (40 + 16 * h);
      const lift = Math.sin(t * Math.PI) * (12 + 8 * h);
      const x = cx + sx * dist, y = cy + sy * dist * 0.72 - lift;
      // Motion smear back toward the burst centre, longest while the chunk is fastest.
      const trail = (1 - t) ** 1.5;
      if (trail > 0.05) {
        const bx = cx + sx * (dist - 26 * trail), by = cy + sy * (dist - 26 * trail) * 0.72 - lift * 0.7;
        ctx.globalAlpha = 0.5 * trail;
        ctx.strokeStyle = `rgba(${smear},0.9)`;
        ctx.lineWidth = 9 * (1 - t * 0.5);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x, y); ctx.stroke();
        ctx.globalAlpha = 0.8 * trail;
        ctx.strokeStyle = '#fff4dc';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(bx + sy * 5, by - sx * 3); ctx.lineTo(x + sy * 5, y - sx * 3); ctx.stroke();
      }
      ctx.globalAlpha = 1 - t * t;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(sx * sy * e * (3.4 + 2.2 * h));
      const s = 1 - t * 0.5;
      box(ctx, -11 * s, -9 * s, 22 * s, 18 * s, '#0c0706', 3);
      box(ctx, -10 * s, -8 * s, 20 * s, 12 * s, top, 2);
      box(ctx, -10 * s, 3 * s, 20 * s, 5 * s, face, 2);
      box(ctx, -9 * s, -7 * s, 18 * s, 2 * s, light, 1);
      ctx.restore();
    }
    ctx.lineCap = 'butt';
    // Dust flash.
    ctx.globalAlpha = (1 - t) * 0.55;
    blob(ctx, cx, cy, 22 + e * 30, theme.crateTopLight, (1 - t) * 0.5, 'puff');
  }
  ctx.globalAlpha = 1;
}
