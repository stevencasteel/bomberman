/** Icons (procedural, shared by HUD groups). */
import { drawKettle } from '../../../shared/art/kettle.ts';
import type { Direction } from '../config.ts';
import { INK, RIVAL_ICON, say, WELDER, X_RED } from './banner.ts';
import { box, disc, poly, type Ctx } from './draw.ts';

/** A spare kettle on the shelf. */
export function kettleIcon(ctx: Ctx, x: number, y: number, state: 'full' | 'empty' | 'lost', time: number, alarm = 0) {
  ctx.save(); ctx.translate(x - 1, y + 9.5); ctx.scale(0.5, 0.5);
  if (state !== 'full') ctx.globalAlpha = state === 'lost' ? 0.6 : 0.26 + 0.5 * alarm;
  drawKettle(ctx, { face: 2, side: 1, walk: 0, moving: false, pressure: 0, time, snuffed: state === 'full' ? 0 : 1, blink: Math.sin(time * 1.7) > 0.96 });
  ctx.restore();
}

/** Roster head for a minion, matching its arena variant (id % 2). */
export function minionIcon(ctx: Ctx, x: number, y: number, alive: boolean, time: number, id: number) {
  if (id % 2 === 1) pistonIcon(ctx, x, y, alive, time, id);
  else valveIcon(ctx, x, y, alive, time, id);
}

/**
 * Imp icons, drawn from the same part list as the cabinet's #i-valve / #i-piston symbols (index.html)
 * and matching the arena designs: the valve-imp is a squat round magenta blob with stubby horns, a
 * valve-wheel crest and a fanged grin; the piston-imp is an upright lime canister bot with steel ring
 * bands and twin exhaust stacks, standing on a coil spring. Coordinates are the arena's (origin at the
 * body's bottom center); ink is the outline width under a fill, stroke a line drawn on its own.
 */
type ImpPart = { d: string; fill?: string; ink?: number; stroke?: string; sw?: number; alpha?: number; clip?: string; role?: string };
const VALVE_IMP: ImpPart[] = [
  {d: 'M -9 -3 H -5 A 2 2 0 0 1 -3 -1 V 0 A 3 3 0 0 1 -6 3 H -8 A 3 3 0 0 1 -11 0 V -1 A 2 2 0 0 1 -9 -3 Z', fill: '#2a1026', ink: 3.2},
  {d: 'M 5 -3 H 9 A 2 2 0 0 1 11 -1 V 0 A 3 3 0 0 1 8 3 H 6 A 3 3 0 0 1 3 0 V -1 A 2 2 0 0 1 5 -3 Z', fill: '#2a1026', ink: 3.2},
  {d: 'M -8 -22 L -14 -31 L -3 -25 Z', fill: '#f3d2a2', ink: 2.8},
  {d: 'M 8 -22 L 14 -31 L 3 -25 Z', fill: '#f3d2a2', ink: 2.8},
  {d: 'M -0.8 -33 H 0.8 A 1 1 0 0 1 1.8 -32 V -26 A 1 1 0 0 1 0.8 -25 H -0.8 A 1 1 0 0 1 -1.8 -26 V -32 A 1 1 0 0 1 -0.8 -33 Z', fill: '#3b4148', ink: 2.6},
  {d: 'M -18.5 -12.5 A 18.5 13.5 0 1 0 18.5 -12.5 A 18.5 13.5 0 1 0 -18.5 -12.5 Z', fill: '#ff4fd0', ink: 4},
  {d: 'M -18.5 -12.5 A 18.5 13.5 0 1 0 18.5 -12.5 A 18.5 13.5 0 1 0 -18.5 -12.5 Z', fill: '#ffffff', clip: 'M -18.5 -12.5 A 18.5 13.5 0 1 0 18.5 -12.5 A 18.5 13.5 0 1 0 -18.5 -12.5 Z'},
  {d: 'M -16.5 -11 A 18.5 13.5 0 1 0 20.5 -11 A 18.5 13.5 0 1 0 -16.5 -11 Z', fill: '#ff4fd0', clip: 'M -18.5 -12.5 A 18.5 13.5 0 1 0 18.5 -12.5 A 18.5 13.5 0 1 0 -18.5 -12.5 Z'},
  {d: 'M -20 1 A 20 6 0 1 0 20 1 A 20 6 0 1 0 -20 1 Z', fill: '#8a1f6e', clip: 'M -18.5 -12.5 A 18.5 13.5 0 1 0 18.5 -12.5 A 18.5 13.5 0 1 0 -18.5 -12.5 Z'},
  {d: 'M -13.145 -18.248 A 4.5 2.2 -22.918 1 0 -4.855 -21.752 A 4.5 2.2 -22.918 1 0 -13.145 -18.248 Z', fill: '#ffffff', alpha: 0.5},
  {d: 'M -7.5 -5.5 H 7.5 A 2.5 2.5 0 0 1 10 -3 V -3 A 2.5 2.5 0 0 1 7.5 -0.5 H -7.5 A 2.5 2.5 0 0 1 -10 -3 V -3 A 2.5 2.5 0 0 1 -7.5 -5.5 Z', fill: '#2a0a22'},
  {d: 'M -8 -5.5 L -5.8 -2.2 L -3.6 -5.5 Z', fill: '#ffeccc'},
  {d: 'M -3 -5.5 L -0.8 -2.2 L 1.4 -5.5 Z', fill: '#ffeccc'},
  {d: 'M 2 -5.5 L 4.2 -2.2 L 6.4 -5.5 Z', fill: '#ffeccc'},
  {d: 'M -7.4 -14 A 7.4 7.4 0 1 0 7.4 -14 A 7.4 7.4 0 1 0 -7.4 -14 Z', fill: '#fff4cf', ink: 3.2, role: 'eye'},
  {d: 'M -2.7 -13.2 A 3.3 3.3 0 1 0 3.9 -13.2 A 3.3 3.3 0 1 0 -2.7 -13.2 Z', fill: '#1e0818', role: 'pupil'},
  {d: 'M -1.7 -14.6 A 1.1 1.1 0 1 0 0.5 -14.6 A 1.1 1.1 0 1 0 -1.7 -14.6 Z', fill: '#ffffff', role: 'pupil'},
  {d: 'M -9.5 -23.5 L 9.5 -23.5 L 7.5 -20.2 L 0 -21.6 L -7.5 -20.2 Z', fill: '#8a1f6e', ink: 2},
  {d: 'M -5.4 -33 A 5.4 5.4 0 1 0 5.4 -33 A 5.4 5.4 0 1 0 -5.4 -33 Z', stroke: '#04080b', sw: 4.6},
  {d: 'M -5.4 -33 A 5.4 5.4 0 1 0 5.4 -33 A 5.4 5.4 0 1 0 -5.4 -33 Z', stroke: '#ffcc66', sw: 2.2},
  {d: 'M -5.4 -33 L 5.4 -33 M -2.7 -37.677 L 2.7 -28.323 M 2.7 -37.677 L -2.7 -28.323', stroke: '#e0a54f', sw: 1.5},
  {d: 'M -1.6 -33 A 1.6 1.6 0 1 0 1.6 -33 A 1.6 1.6 0 1 0 -1.6 -33 Z', fill: '#ffe2a0'},
];
const PISTON_IMP: ImpPart[] = [
  {d: 'M -7.5 8 A 7.5 2.8 0 1 0 7.5 8 A 7.5 2.8 0 1 0 -7.5 8 Z', fill: '#16240d', ink: 3.2},
  {d: 'M 0 7 L -5.5 6.417 L 5.5 5.25 L -5.5 4.083 L 5.5 2.917 L -5.5 1.75 L 5.5 0.583 L 0 0', stroke: '#04080b', sw: 4.8},
  {d: 'M 0 7 L -5.5 6.417 L 5.5 5.25 L -5.5 4.083 L 5.5 2.917 L -5.5 1.75 L 5.5 0.583 L 0 0', stroke: '#aab6c0', sw: 2},
  {d: 'M -7.6 -44 H -5.4 A 1.5 1.5 0 0 1 -3.9 -42.5 V -29.5 A 1.5 1.5 0 0 1 -5.4 -28 H -7.6 A 1.5 1.5 0 0 1 -9.1 -29.5 V -42.5 A 1.5 1.5 0 0 1 -7.6 -44 Z', fill: '#4a525c', ink: 3},
  {d: 'M -7.4 -42 H -7.4 A 0.7 0.7 0 0 1 -6.7 -41.3 V -30.7 A 0.7 0.7 0 0 1 -7.4 -30 H -7.4 A 0.7 0.7 0 0 1 -8.1 -30.7 V -41.3 A 0.7 0.7 0 0 1 -7.4 -42 Z', fill: '#8d98a2'},
  {d: 'M -10.5 -44.5 A 4 1.8 0 1 0 -2.5 -44.5 A 4 1.8 0 1 0 -10.5 -44.5 Z', fill: '#6b7480', ink: 2.4},
  {d: 'M -8.7 -44.5 A 2.2 0.9 0 1 0 -4.3 -44.5 A 2.2 0.9 0 1 0 -8.7 -44.5 Z', fill: '#140c10'},
  {d: 'M 5.4 -44 H 7.6 A 1.5 1.5 0 0 1 9.1 -42.5 V -29.5 A 1.5 1.5 0 0 1 7.6 -28 H 5.4 A 1.5 1.5 0 0 1 3.9 -29.5 V -42.5 A 1.5 1.5 0 0 1 5.4 -44 Z', fill: '#4a525c', ink: 3},
  {d: 'M 5.6 -42 H 5.6 A 0.7 0.7 0 0 1 6.3 -41.3 V -30.7 A 0.7 0.7 0 0 1 5.6 -30 H 5.6 A 0.7 0.7 0 0 1 4.9 -30.7 V -41.3 A 0.7 0.7 0 0 1 5.6 -42 Z', fill: '#8d98a2'},
  {d: 'M 2.5 -44.5 A 4 1.8 0 1 0 10.5 -44.5 A 4 1.8 0 1 0 2.5 -44.5 Z', fill: '#6b7480', ink: 2.4},
  {d: 'M 4.3 -44.5 A 2.2 0.9 0 1 0 8.7 -44.5 A 2.2 0.9 0 1 0 4.3 -44.5 Z', fill: '#140c10'},
  {d: 'M -12 -32 L -12 0 A 12 3.6 0 0 0 12 0 L 12 -32 A 12 3.6 0 0 0 -12 -32 Z', fill: '#9be34a', ink: 4.4},
  {d: 'M 5 -31 H 7.5 A 4 4 0 0 1 11.5 -27 V -4 A 4 4 0 0 1 7.5 0 H 5 V -31 Z', fill: '#3f7a1c', alpha: 0.55},
  {d: 'M -8.5 -30 H -8.5 A 1.5 1.5 0 0 1 -7 -28.5 V -3.5 A 1.5 1.5 0 0 1 -8.5 -2 H -8.5 A 1.5 1.5 0 0 1 -10 -3.5 V -28.5 A 1.5 1.5 0 0 1 -8.5 -30 Z', fill: '#ffffff', alpha: 0.4},
  {d: 'M 12.6 -26.5 A 12.6 3.6 0 0 1 -12.6 -26.5 L -12.6 -29.1 A 12.6 3.6 0 0 0 12.6 -29.1 Z', fill: '#7d8a95', ink: 2.2},
  {d: 'M 12.6 -4.5 A 12.6 3.6 0 0 1 -12.6 -4.5 L -12.6 -7.1 A 12.6 3.6 0 0 0 12.6 -7.1 Z', fill: '#7d8a95', ink: 2.2},
  {d: 'M -12 -32 A 12 3.6 0 1 0 12 -32 A 12 3.6 0 1 0 -12 -32 Z', fill: '#bded89', ink: 2.8},
  {d: 'M -8.5 -32 A 8.5 2.2 0 1 0 8.5 -32 A 8.5 2.2 0 1 0 -8.5 -32 Z', fill: '#3f7a1c'},
  {d: 'M -2.5 -11.5 H 2.5 A 2 2 0 0 1 4.5 -9.5 V -9.5 A 2 2 0 0 1 2.5 -7.5 H -2.5 A 2 2 0 0 1 -4.5 -9.5 V -9.5 A 2 2 0 0 1 -2.5 -11.5 Z', fill: '#0f1f08'},
  {d: 'M -3 -11.5 L -1.5 -8.8 L 0 -11.5 Z', fill: '#ffeccc'},
  {d: 'M 0.5 -11.5 L 2 -8.8 L 3.5 -11.5 Z', fill: '#ffeccc'},
  {d: 'M -6.2 -19 A 6.2 6.2 0 1 0 6.2 -19 A 6.2 6.2 0 1 0 -6.2 -19 Z', fill: '#fff4cf', ink: 3.2, role: 'eye'},
  {d: 'M -2.8 -18.3 A 3.3 3.3 0 1 0 3.8 -18.3 A 3.3 3.3 0 1 0 -2.8 -18.3 Z', fill: '#0c1806', role: 'pupil'},
  {d: 'M -1.8 -19.6 A 1.1 1.1 0 1 0 0.4 -19.6 A 1.1 1.1 0 1 0 -1.8 -19.6 Z', fill: '#ffffff', role: 'pupil'},
  {d: 'M -7.5 -26.6 L 7.5 -26.6 L 6 -24 L 0 -25.3 L -6 -24 Z', fill: '#3f7a1c', ink: 2},
];

const impPaths = new Map<string, Path2D>();
function impPath(d: string) {
  let p = impPaths.get(d);
  if (!p) { p = new Path2D(d); impPaths.set(d, p); }
  return p;
}

/** A downed imp keeps its shape in cold blue-grey iron (its eye goes dark). */
function coldIron(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const g = 30 + 0.3 * (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255));
  return `rgb(${Math.round(g * 0.8)},${Math.round(g)},${Math.round(g * 1.12)})`;
}

function drawImp(ctx: Ctx, parts: readonly ImpPart[], alive: boolean) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const alpha = ctx.globalAlpha;
  for (const p of parts) {
    if (!alive && p.role === 'pupil') continue;
    const path = impPath(p.d);
    if (p.clip) { ctx.save(); ctx.clip(impPath(p.clip)); }
    if (p.ink) { ctx.strokeStyle = INK; ctx.lineWidth = p.ink; ctx.stroke(path); }
    if (p.fill) {
      ctx.globalAlpha = alpha * (p.alpha ?? 1);
      ctx.fillStyle = alive ? p.fill : p.role === 'eye' ? '#222e35' : coldIron(p.fill);
      ctx.fill(path);
      ctx.globalAlpha = alpha;
    }
    if (p.stroke) {
      ctx.strokeStyle = alive || p.stroke === INK ? p.stroke : coldIron(p.stroke);
      ctx.lineWidth = p.sw ?? 1;
      ctx.stroke(path);
    }
    if (p.clip) ctx.restore();
  }
}

/** Icon scale and vertical offset that center each imp on the old roster head's box. */
const IMP_FIT = { valve: { s: 0.48, oy: 5.2 }, piston: { s: 0.42, oy: 3.9 } } as const;

function impIcon(ctx: Ctx, kind: 'valve' | 'piston', x: number, y: number, alive: boolean, time: number, i: number) {
  const fit = IMP_FIT[kind];
  ctx.save();
  ctx.translate(x, y + fit.oy + (alive ? Math.sin(time * 6 + i * 1.7) * 0.8 : 0));
  ctx.scale(fit.s, fit.s);
  drawImp(ctx, kind === 'valve' ? VALVE_IMP : PISTON_IMP, alive);
  ctx.restore();
}

/** Piston-imp head: the lime canister bot on its spring. */
function pistonIcon(ctx: Ctx, x: number, y: number, alive: boolean, time: number, i: number) {
  impIcon(ctx, 'piston', x, y, alive, time, i);
}

/** Valve-imp head: the magenta blob with horns, valve-wheel crest and fanged grin. */
function valveIcon(ctx: Ctx, x: number, y: number, alive: boolean, time: number, i: number) {
  impIcon(ctx, 'valve', x, y, alive, time, i);
}

const shapes = new Map<string, Path2D>();
/** Fills an SVG path (the same data the cabinet's icon sheet uses) at (x, y). */
function shape(ctx: Ctx, x: number, y: number, d: string, fill: string) {
  let p = shapes.get(d);
  if (!p) { p = new Path2D(d); shapes.set(d, p); }
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fill;
  ctx.fill(p);
  ctx.restore();
}

/**
 * Rival A, the Welder: a rounded welding helmet sunk low between hunched steel shoulders, a glowing
 * ember visor slit, a gas tank over the right shoulder and a gunmetal apron bib. Mirrors #i-rival-a.
 */
function welderIcon(ctx: Ctx, x: number, y: number, alive: boolean) {
  const L = alive ? WELDER.light : '#4a5a63', M = alive ? WELDER.mid : '#3a4a53', D = alive ? WELDER.dark : '#2a363d';
  const E = alive ? WELDER.ember : '#2a363d';
  // Shoulder gas tank.
  box(ctx, x + 5.2, y - 12.6, 7.6, 17, INK, 3.4);
  box(ctx, x + 6.4, y - 11.4, 5.2, 14.6, D, 2.4);
  box(ctx, x + 7.3, y - 10.4, 1.4, 12, M, 0.7);
  box(ctx, x + 6.4, y - 8.4, 5.2, 1.8, E);
  box(ctx, x + 7.6, y - 14.6, 2.8, 2.8, INK, 0.8);
  box(ctx, x + 8.2, y - 14, 1.6, 1.8, L, 0.4);
  // Hunched shoulders and apron bib.
  shape(ctx, x, y, 'M-13 11-12.2 4.4Q-11 0.2-6.4-0.4H6.4Q11 0.2 12.2 4.4L13 11Z', INK);
  shape(ctx, x, y, 'M-11.6 10.2-11 4.8Q-10 1.4-6.2 1H6.2Q10 1.4 11 4.8L11.6 10.2Z', L);
  shape(ctx, x, y, 'M-11.6 10.2-11 4.8Q-10.4 3-8.6 2.2L-7.6 10.2Z M11.6 10.2 11 4.8Q10.4 3 8.6 2.2L7.6 10.2Z', M);
  shape(ctx, x, y, 'M-5 10.4-5.6 3.2H5.6L5 10.4Z', INK);
  shape(ctx, x, y, 'M-4 10.2-4.5 4.2H4.5L4 10.2Z', D);
  // Rounded helmet.
  shape(ctx, x, y, 'M-10.2 1.2Q-10.8-11.4 0-11.8 10.8-11.4 10.2 1.2Q9.6 5.6 0 5.8-9.6 5.6-10.2 1.2Z', INK);
  shape(ctx, x, y, 'M-8.9 0.9Q-9.4-10.2 0-10.5 9.4-10.2 8.9 0.9Q8.3 4.4 0 4.5-8.3 4.4-8.9 0.9Z', L);
  shape(ctx, x, y, 'M-8.9 0.9Q-8.3 4.4 0 4.5 8.3 4.4 8.9 0.9L8.7-1.4H-8.7Z', M);
  if (alive) {
    ctx.strokeStyle = WELDER.shine;
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 6.8, y - 8.2);
    ctx.quadraticCurveTo(x - 4.6, y - 9.8, x - 1.6, y - 9.9);
    ctx.stroke();
  }
  disc(ctx, x - 7.4, y - 1.4, 0.9, D);
  disc(ctx, x + 7.4, y - 1.4, 0.9, D);
  // Ember visor.
  box(ctx, x - 7.4, y - 6.2, 14.8, 5.4, INK, 2.4);
  if (alive) {
    box(ctx, x - 6.2, y - 5, 12.4, 3, WELDER.ember, 1.5);
    box(ctx, x - 4.2, y - 4.2, 8.4, 1.3, WELDER.emberHot, 0.65);
  } else {
    box(ctx, x - 6.2, y - 5, 12.4, 3, '#141d22', 1.5);
  }
}

/** Rival heads: A is the steel welder (rounded helmet, ember visor, shoulder tank), B the violet hood (horns, twin eyes). */
export function rivalIcon(ctx: Ctx, x: number, y: number, id: number, alive: boolean) {
  const look = RIVAL_ICON[id === 1 ? 1 : 2];
  const body = alive ? look.accent : '#3a4a53';
  const dark = alive ? look.dark : '#2a363d';
  const light = alive ? look.light : '#4a5a63';
  if (id === 1) {
    welderIcon(ctx, x, y, alive);
  } else {
    ctx.lineJoin = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + s * 5, y - 6);
      ctx.quadraticCurveTo(x + s * 13.5, y - 6.5, x + s * 12.5, y - 15);
      ctx.quadraticCurveTo(x + s * 9.5, y - 10, x + s * 2, y - 9);
      ctx.closePath();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = alive ? '#5b3fa8' : '#2f3d45';
      ctx.fill();
    }
    disc(ctx, x - 12, y - 14, 1.4, light);
    disc(ctx, x + 12, y - 14, 1.4, light);
    const cowl = [x - 9, y + 8, x - 10, y - 1, x - 6, y - 8, x, y - 11, x + 6, y - 8, x + 10, y - 1, x + 9, y + 8];
    poly(ctx, cowl.map((v, k) => (k % 2 ? y + (v - y) * 1.15 : x + (v - x) * 1.15)), INK);
    poly(ctx, cowl, body);
    poly(ctx, [x + 3, y - 9, x + 6, y - 8, x + 10, y - 1, x + 9, y + 8, x + 5, y + 8], dark);
    disc(ctx, x, y + 1.5, 5.6, alive ? '#120a20' : '#141d22');
    if (alive) {
      poly(ctx, [x - 4.6, y, x - 1.2, y + 1.4, x - 1.6, y + 2.4, x - 4.6, y + 1.2], '#ffd6ff');
      poly(ctx, [x + 4.6, y, x + 1.2, y + 1.4, x + 1.6, y + 2.4, x + 4.6, y + 1.2], '#ffd6ff');
    }
  }
}

export function crossOut(ctx: Ctx, x: number, y: number, r: number) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
  ctx.stroke();
  ctx.strokeStyle = X_RED;
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

export function flameGlyph(ctx: Ctx, x: number, y: number, time: number) {
  const f = 1 + Math.sin(time * 13) * 0.05;
  ctx.fillStyle = INK;
  flamePath(ctx, x, y, 1.25 * f); ctx.fill();
  ctx.fillStyle = '#ff7a32';
  flamePath(ctx, x, y, 1.0 * f); ctx.fill();
  ctx.fillStyle = '#ffc04a';
  flamePath(ctx, x, y + 2.2, 0.62); ctx.fill();
  ctx.fillStyle = '#fff4c4';
  flamePath(ctx, x, y + 3.6, 0.32); ctx.fill();
}

function flamePath(ctx: Ctx, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - 9 * s);
  ctx.quadraticCurveTo(x + 8 * s, y - 1 * s, x + 5.5 * s, y + 4.5 * s);
  ctx.quadraticCurveTo(x, y + 9.5 * s, x - 5.5 * s, y + 4.5 * s);
  ctx.quadraticCurveTo(x - 8 * s, y - 1 * s, x, y - 9 * s);
  ctx.closePath();
}

export function speedGlyph(ctx: Ctx, x: number, y: number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, c] of [[5, INK], [2.6, '#f2ef7a']] as const) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    for (const off of [-3.5, 3]) {
      ctx.beginPath();
      ctx.moveTo(x + off - 3, y - 6);
      ctx.lineTo(x + off + 3, y);
      ctx.lineTo(x + off - 3, y + 6);
      ctx.stroke();
    }
  }
}

export function remoteGlyph(ctx: Ctx, x: number, y: number, lit: boolean, time: number) {
  const body = lit ? '#9ef0c4' : '#2a3b44';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x + 5, y - 9); ctx.stroke();
  ctx.strokeStyle = lit ? '#cfe7dc' : '#3c4f58';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  disc(ctx, x + 5, y - 9.5, 2, lit ? (Math.sin(time * 9) > 0 ? '#ff6a4a' : '#ffd2a0') : '#3c4f58');
  box(ctx, x - 6.5, y - 4.5, 13, 12, INK, 3);
  box(ctx, x - 5.3, y - 3.3, 10.6, 9.6, body, 2.2);
  disc(ctx, x, y + 1.5, 2.6, lit ? '#e8553c' : '#1b272e');
}

export function crownGlyph(ctx: Ctx, x: number, y: number, color: string) {
  poly(ctx, [x - 8, y + 4, x - 8.5, y - 5, x - 4, y - 1, x, y - 7.5, x + 4, y - 1, x + 8.5, y - 5, x + 8, y + 4], INK);
  poly(ctx, [x - 6.5, y + 2.8, x - 6.8, y - 2.6, x - 3.6, y + 0.4, x, y - 5, x + 3.6, y + 0.4, x + 6.8, y - 2.6, x + 6.5, y + 2.8], color);
  disc(ctx, x, y + 0.8, 1.2, '#ff5a4a');
}

function arrowGlyph(ctx: Ctx, cx: number, cy: number, dir: Direction, s: number, color: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate({ right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[dir]);
  poly(ctx, [s * 0.62, 0, -s * 0.02, -s * 0.52, -s * 0.02, -s * 0.18, -s * 0.6, -s * 0.18, -s * 0.6, s * 0.18, -s * 0.02, s * 0.18, -s * 0.02, s * 0.52], color);
  ctx.restore();
}

/** Polished keycap: drop shadow, darker rim, lit face, top highlight; pressed caps sink. */
export function keycap(
  ctx: Ctx, x: number, y: number, w: number, h: number, lit: boolean,
  glyph: string | Direction, size = 13,
) {
  const sink = lit ? 1.5 : 0;
  box(ctx, x, y + 2.5, w, h, '#020507', 4);
  box(ctx, x, y + sink, w, h, lit ? '#2b9c8f' : '#18262e', 4);
  box(ctx, x + 1, y + sink + 0.5, w - 2, h - 3, lit ? '#96f0da' : '#30454f', 3.5);
  box(ctx, x + 3, y + sink + 1.5, w - 6, 1.5, lit ? '#e8fff9' : '#4c6670', 1);
  const cx = x + w / 2, cy = y + sink + (h - 3) / 2 + 0.5;
  const ink = lit ? '#0c2a2c' : '#e6f1f4';
  if (glyph === 'up' || glyph === 'down' || glyph === 'left' || glyph === 'right') arrowGlyph(ctx, cx, cy, glyph, Math.min(w, h) * 0.62, ink);
  else say(ctx, glyph, cx, cy + size * 0.36, size, ink, 'center', 800, 0);
}
