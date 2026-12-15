import { CONFIG as C } from '../config';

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

/** Soft radial light. Call inside an additive ('lighter') pass. */
export function glow(ctx: Ctx, x: number, y: number, radius: number, hex: string, strength: number) {
  if (strength <= 0.003) return;
  const c = rgb(hex);
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, `rgba(${c},${Math.min(1, strength)})`);
  g.addColorStop(0.45, `rgba(${c},${Math.min(1, strength) * 0.35})`);
  g.addColorStop(1, `rgba(${c},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
