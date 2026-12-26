/** The two kinds of imp from the first game: squat valve-imps and hopping piston-imps. */
import { type Ctx } from './ink.ts';
import { INK, circ, ell, flat, inked, mix, pts, rgb, rr, strokeInk } from './brush.ts';

/**
 * Valve-imps are hot magenta-pink (never the red of a blast hatch); piston-imps are acid lime. Both
 * hues belong to no other entity, pickup or decoration.
 */
export const MINION_COLORS = ['#ff4fd0', '#9be34a'] as const;

export const MINION_DARK = ['#8a1f6e', '#3f7a1c'] as const;

/** Mouth well and feet, tinted per family so each imp keeps a dark core of its own hue. */
const MINION_SOOT = ['#2a0a22', '#0f1f08'] as const;

export const MINION_FEET = ['#2a1026', '#16240d'] as const;

/** Squat round valve-imp blob (origin at the body's bottom center): stubby horns, wide fanged grin. */
export function drawValveImpBody(c: Ctx, body: string, dark: string) {
  pts(c, [-8, -22, -14, -31, -3, -25]); inked(c, '#f3d2a2', 1.4);
  pts(c, [8, -22, 14, -31, 3, -25]); inked(c, '#f3d2a2', 1.4);
  rr(c, -1.8, -33, 3.6, 8, 1); inked(c, '#3b4148', 1.3);
  ell(c, 0, -12.5, 18.5, 13.5);
  inked(c, body, 2);
  c.save();
  ell(c, 0, -12.5, 18.5, 13.5);
  c.clip();
  // Thin white highlight edge along the lit top-left rim (the body minus a copy nudged off the light),
  // a soot-dark belly underneath.
  flat(c, '#ffffff');
  ell(c, 2, -11, 18.5, 13.5);
  flat(c, body);
  ell(c, 0, 1, 20, 6);
  flat(c, dark);
  c.restore();
  ell(c, -9, -20, 4.5, 2.2, -0.4);
  flat(c, 'rgba(255,255,255,0.5)');
  // Wide soot grin with fangs.
  rr(c, -10, -5.5, 20, 5, 2.5);
  flat(c, MINION_SOOT[0]);
  for (const fx of [-8, -3, 2]) { pts(c, [fx, -5.5, fx + 2.2, -2.2, fx + 4.4, -5.5]); flat(c, '#ffeccc'); }
  circ(c, 0, -14, 7.4);
  inked(c, '#fff4cf', 1.6);
  pts(c, [-9.5, -23.5, 9.5, -23.5, 7.5, -20.2, 0, -21.6, -7.5, -20.2]);
  inked(c, dark, 1);
}

/**
 * Piston-imp canister bot (origin at the canister's bottom center, where its spring attaches): an
 * upright cylinder with a lid, banded with steel piston rings, twin exhaust stacks straight up.
 */
export function drawPistonImpBody(c: Ctx, body: string, dark: string) {
  // Twin exhaust stacks out of the lid.
  for (const side of [-1, 1]) {
    rr(c, side * 6.5 - 2.6, -44, 5.2, 16, 1.5); inked(c, '#4a525c', 1.5);
    rr(c, side * 6.5 - 1.6, -42, 1.4, 12, 0.7); flat(c, '#8d98a2');
    ell(c, side * 6.5, -44.5, 4, 1.8); inked(c, '#6b7480', 1.2);
    ell(c, side * 6.5, -44.5, 2.2, 0.9); flat(c, '#140c10');
  }
  // Cylinder: straight sides, elliptical lid and base.
  const W = 12, TOP = -32, RY = 3.6;
  c.beginPath();
  c.moveTo(-W, TOP);
  c.lineTo(-W, 0);
  c.ellipse(0, 0, W, RY, 0, Math.PI, 0, true);
  c.lineTo(W, TOP);
  c.ellipse(0, TOP, W, RY, 0, 0, Math.PI, true);
  c.closePath();
  inked(c, body, 2.2);
  // Shaded flank, lit edge, then the ring bands round the barrel.
  rr(c, 5, TOP + 1, 6.5, 31, [0, 4, 4, 0]);
  flat(c, `rgba(${rgb(dark)},0.55)`);
  rr(c, -10, TOP + 2, 3, 28, 1.5);
  flat(c, 'rgba(255,255,255,0.4)');
  for (const ry of [-26.5, -4.5]) {
    c.beginPath();
    c.ellipse(0, ry, W + 0.6, RY, 0, 0, Math.PI);
    c.lineTo(-W - 0.6, ry - 2.6);
    c.ellipse(0, ry - 2.6, W + 0.6, RY, 0, Math.PI, 0, true);
    c.closePath();
    inked(c, '#7d8a95', 1.1);
  }
  // Lid: a lit rim round the dark open top.
  ell(c, 0, TOP, W, RY);
  inked(c, mix(body, '#ffffff', 0.35), 1.4);
  ell(c, 0, TOP, W - 3.5, RY - 1.4);
  flat(c, dark);
  // Slot mouth with two fangs.
  rr(c, -4.5, -11.5, 9, 4, 2);
  flat(c, MINION_SOOT[1]);
  pts(c, [-3, -11.5, -1.5, -8.8, 0, -11.5]); flat(c, '#ffeccc');
  pts(c, [0.5, -11.5, 2, -8.8, 3.5, -11.5]); flat(c, '#ffeccc');
  circ(c, 0, -19, 6.2);
  inked(c, '#fff4cf', 1.6);
  pts(c, [-7.5, -26.6, 7.5, -26.6, 6, -24, 0, -25.3, -6, -24]);
  inked(c, dark, 1);
}

/** The piston-imp's coil spring (live: it stretches with each hop), standing on a round foot pad. */
export function drawImpSpring(ctx: Ctx, x: number, floor: number, len: number) {
  ell(ctx, x, floor, 7.5, 2.8);
  inked(ctx, MINION_FEET[1], 1.6);
  ctx.beginPath();
  const coils = 4, top = floor - 1 - len;
  ctx.moveTo(x, floor - 1);
  for (let i = 0; i < coils * 2; i++) {
    const y = floor - 1 - (len * (i + 0.5)) / (coils * 2);
    ctx.lineTo(x + (i % 2 ? 5.5 : -5.5), y);
  }
  ctx.lineTo(x, top);
  strokeInk(ctx, '#aab6c0', 2, 1.4);
}

export function drawValveWheel(ctx: Ctx, x: number, y: number, r: number) {
  circ(ctx, x, y, r);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.6;
  ctx.stroke();
  ctx.strokeStyle = '#ffcc66';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3;
    ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.strokeStyle = '#e0a54f';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  circ(ctx, x, y, 1.6);
  ctx.fillStyle = '#ffe2a0';
  ctx.fill();
}
