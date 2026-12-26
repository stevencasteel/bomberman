import { CONFIG as C } from '../config.ts';

export type Ctx = CanvasRenderingContext2D;
export type Radii = number | number[];

export const TAU = Math.PI * 2;
export const T = C.tile;
export const ARENA_W = C.columns * T;
export const ARENA_H = C.rows * T;
export const FOOTER_Y = C.hud + ARENA_H;

// ---------------------------------------------------------------------------------------------
// Drawing primitives
// ---------------------------------------------------------------------------------------------

export function box(ctx: Ctx, x: number, y: number, w: number, h: number, color: string | CanvasGradient, r: Radii = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

export function disc(ctx: Ctx, x: number, y: number, r: number, color: string | CanvasGradient) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
  ctx.fill();
}

export function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

export function text(
  ctx: Ctx, label: string, x: number, y: number, size: number, color: string,
  align: CanvasTextAlign = 'left', weight = 700,
) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = align;
  ctx.fillText(label, x, y);
}

export function poly(ctx: Ctx, points: number[], color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fill();
}

const rgbCache = new Map<string, string>();
/** '#rrggbb' -> 'r,g,b' for building rgba() glow stops. */
export function rgb(hex: string): string {
  let value = rgbCache.get(hex);
  if (!value) {
    const n = parseInt(hex.slice(1, 7), 16);
    value = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    rgbCache.set(hex, value);
  }
  return value;
}

/** Soft radial light. Call inside an additive ('lighter') pass. Backed by a cached sprite. */
export function glow(ctx: Ctx, x: number, y: number, radius: number, hex: string, strength: number) {
  if (strength <= 0.003) return;
  blob(ctx, x, y, radius, hex, strength, 'glow');
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------------------------------------
// Cached sprites and deterministic noise (no Math.random in render code)
// ---------------------------------------------------------------------------------------------

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/** Stable pseudo-random value in [0,1) for integer-ish inputs. */
export function hash(a: number, b = 0, c = 0): number {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const spriteCache = new Map<string, HTMLCanvasElement>();
/**
 * Radial sprite (cached per color/profile). 'glow' is the light falloff used by additive passes,
 * 'puff' a soft smoke/steam blob, 'core' a hot disc with a short soft edge.
 */
export function sprite(hex: string, kind: 'glow' | 'puff' | 'core' = 'glow'): HTMLCanvasElement {
  const id = `${kind}:${hex}`;
  let s = spriteCache.get(id);
  if (!s) {
    const size = 128, r = size / 2;
    s = makeCanvas(size, size);
    const g = s.getContext('2d')!;
    const c = rgb(hex);
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    if (kind === 'glow') {
      grad.addColorStop(0, `rgba(${c},1)`);
      grad.addColorStop(0.2, `rgba(${c},0.62)`);
      grad.addColorStop(0.45, `rgba(${c},0.3)`);
      grad.addColorStop(0.75, `rgba(${c},0.08)`);
      grad.addColorStop(1, `rgba(${c},0)`);
    } else if (kind === 'puff') {
      grad.addColorStop(0, `rgba(${c},0.95)`);
      grad.addColorStop(0.5, `rgba(${c},0.7)`);
      grad.addColorStop(0.8, `rgba(${c},0.22)`);
      grad.addColorStop(1, `rgba(${c},0)`);
    } else {
      grad.addColorStop(0, `rgba(${c},1)`);
      grad.addColorStop(0.6, `rgba(${c},1)`);
      grad.addColorStop(0.85, `rgba(${c},0.45)`);
      grad.addColorStop(1, `rgba(${c},0)`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    spriteCache.set(id, s);
  }
  return s;
}

/** Draw a cached radial sprite centred on (x,y). Respects the current composite mode. */
export function blob(ctx: Ctx, x: number, y: number, radius: number, hex: string, alpha: number, kind: 'glow' | 'puff' | 'core' = 'glow') {
  if (alpha <= 0.003 || radius <= 0.2) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite(hex, kind), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------
// Capped light passes
// ---------------------------------------------------------------------------------------------

type LightBuffer = { canvas: HTMLCanvasElement; g: Ctx; w: number; h: number; res: number };
const lightBuffers: LightBuffer[] = [];

/**
 * Starts a tone-capped light pass. Glows drawn into the returned context accumulate with normal
 * blending on black, so overlapping lights saturate at their own color instead of summing to white;
 * `endLight` then adds the buffer onto `ctx` once. The buffer mirrors ctx's current transform at a
 * reduced resolution (light is soft, so half resolution is invisible and cheap).
 */
export function beginLight(ctx: Ctx, slot = 0, res = 0.5): Ctx {
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  const w = Math.max(1, Math.ceil(cw * res)), h = Math.max(1, Math.ceil(ch * res));
  let buf = lightBuffers[slot];
  if (!buf || buf.w !== w || buf.h !== h) {
    const canvas = makeCanvas(w, h);
    buf = { canvas, g: canvas.getContext('2d')!, w, h, res };
    lightBuffers[slot] = buf;
  }
  const g = buf.g;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  const m = ctx.getTransform();
  g.setTransform(m.a * res, m.b * res, m.c * res, m.d * res, m.e * res, m.f * res);
  return g;
}

/**
 * Keeps only the parts of light buffer `slot` where `mask` is opaque. The mask is drawn at (x,y,w,h)
 * in the buffer's mirrored world transform, so a cached world-space mask lines up with the scene.
 */
export function maskLight(slot: number, mask: CanvasImageSource, x: number, y: number, w: number, h: number) {
  const buf = lightBuffers[slot];
  if (!buf) return;
  const g = buf.g;
  g.save();
  g.globalCompositeOperation = 'destination-in';
  g.globalAlpha = 1;
  g.drawImage(mask, x, y, w, h);
  g.restore();
}

/** Adds the light buffer from `beginLight` onto ctx (respecting ctx's current clip). */
export function endLight(ctx: Ctx, slot = 0, strength = 1) {
  const buf = lightBuffers[slot];
  if (!buf || strength <= 0.003) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.min(1, strength);
  ctx.drawImage(buf.canvas, 0, 0, buf.w, buf.h, 0, 0, buf.w / buf.res, buf.h / buf.res);
  ctx.restore();
}

/** Inner playfield clip (inside the wall frame), in world coordinates. */
export function clipPlayfield(ctx: Ctx) {
  ctx.beginPath();
  ctx.rect(T, T, ARENA_W - 2 * T, ARENA_H - 2 * T);
  ctx.clip();
}
