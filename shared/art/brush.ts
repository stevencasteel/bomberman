/**
 * Ink-and-fill painting, as the first game did it: every part of a character is a path stroked in near-black at
 * double width and then filled, so its outline reads on any floor and in any flame.
 */
import { TAU, clamp, lerp, type Ctx } from './ink.ts';

export type Fill = string | CanvasGradient;
export const clamp01 = (v: number) => clamp(v);

const rgbs = new Map<string, string>();
/** '#rrggbb' as 'r,g,b', for building rgba() stops. */
export function rgb(hex: string): string {
  let v = rgbs.get(hex);
  if (!v) { const n = hexNum(hex); v = `${n >> 16},${(n >> 8) & 255},${n & 255}`; rgbs.set(hex, v); }
  return v;
}
export function box(ctx: Ctx, x: number, y: number, w: number, h: number, fill: Fill, r: number | number[] = 0) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
}
export function disc(ctx: Ctx, x: number, y: number, r: number, fill: Fill) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TAU); ctx.fill();
}

export const INK = '#0a0d12';

/** How the next strokes come out, for flashes, silhouettes and glows. Cached sprites are always drawn plain. */
export const pen = {
  ink: INK, thicker: 0, tint: null as string | null,
  /** Partial tint: every hex fill moves this far toward `toward` while the ink stays black. */
  shift: 0, toward: INK,
  /** True while drawing a cached sprite, so parts that only make sense live (light, flames) are left out. */
  baking: false,
};

export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function circ(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
}

export function ell(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
}

export function pts(ctx: Ctx, p: readonly number[]) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.closePath();
}

/** Outline the current path in ink, then fill it (or the active tint). */
export function inked(ctx: Ctx, fill: string | CanvasGradient, w = 2) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = pen.ink;
  ctx.lineWidth = w * 2 + pen.thicker;
  ctx.stroke();
  ctx.fillStyle = pen.tint ?? shifted(fill);
  ctx.fill();
}

function shifted<F extends string | CanvasGradient>(fill: F): F | string {
  return pen.shift > 0 && typeof fill === 'string' && fill[0] === '#' ? mix(fill, pen.toward, pen.shift) : fill;
}

/** Fill the current path without an outline (details); skipped under a tint so flashes stay solid. */
export function flat(ctx: Ctx, fill: string | CanvasGradient) {
  if (pen.tint) return;
  ctx.fillStyle = shifted(fill);
  ctx.fill();
}

export function strokeInk(ctx: Ctx, color: string, w: number, under = 2) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = w + under * 2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.stroke();
}

const mixCache = new Map<string, number>();

function hexNum(hex: string) {
  let v = mixCache.get(hex);
  if (v === undefined) { v = parseInt(hex.slice(1, 7), 16); mixCache.set(hex, v); }
  return v;
}

export function mix(a: string, b: string, t: number): string {
  const x = hexNum(a), y = hexNum(b), k = clamp01(t);
  const r = Math.round(lerp((x >> 16) & 255, (y >> 16) & 255, k));
  const g = Math.round(lerp((x >> 8) & 255, (y >> 8) & 255, k));
  const bl = Math.round(lerp(x & 255, y & 255, k));
  return `rgb(${r},${g},${bl})`;
}

// Static character parts are rasterized once per device scale into offscreen sprites; per-frame
// work is then a transformed drawImage (the software rasterizer chokes on hundreds of inked paths).
type Sprite = { canvas: HTMLCanvasElement; x0: number; y0: number; w: number; h: number };

const sprites = new Map<string, Sprite>();

export const bossSprites = new Map<string, Sprite>();

/** Effective device pixels per world unit for the current transform, quantized to quarter steps. */
export function deviceScale(ctx: Ctx, extra = 1) {
  const m = ctx.getTransform();
  return Math.min(4, Math.max(1, Math.ceil(Math.hypot(m.a, m.b) * extra * 4) / 4));
}

export function sprite(
  key: string, scale: number, x0: number, y0: number, w: number, h: number, draw: (c: Ctx) => void,
  store = sprites, limit = 220,
): Sprite {
  const k = `${key}@${scale}`;
  let spr = store.get(k);
  if (!spr) {
    if (store.size >= limit) store.clear();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    const c = canvas.getContext('2d')!;
    c.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    const ink = pen.ink, tint = pen.tint, boost = pen.thicker, sk = pen.shift;
    pen.ink = INK; pen.tint = null; pen.thicker = 0; pen.shift = 0; pen.baking = true;
    draw(c);
    pen.ink = ink; pen.tint = tint; pen.thicker = boost; pen.shift = sk; pen.baking = false;
    spr = { canvas, x0, y0, w, h };
    store.set(k, spr);
  }
  return spr;
}

/** Draw a sprite with its local origin at (x, y) in the current transform. */
export function blit(ctx: Ctx, spr: Sprite, x: number, y: number) {
  ctx.drawImage(spr.canvas, x + spr.x0, y + spr.y0, spr.w, spr.h);
}
