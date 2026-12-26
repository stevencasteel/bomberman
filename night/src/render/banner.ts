/** Shared look: one banner system (dark panel, accent stroke + top bar, uppercase monospace).. */
import { CONFIG as C } from '../config.ts';
import { ARENA_W, box, clamp01, FOOTER_Y, poly, type Ctx } from './draw.ts';

export function formatTime(seconds: number): string {
  const total = Math.max(0, seconds), minutes = Math.floor(total / 60), rest = total - minutes * 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

const FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';
const PANEL = '#0b141bf0';
export const INK = '#04080b';
export const ARENA_TOP = C.hud;
export const ARENA_BOTTOM = FOOTER_Y;
export const MID = ARENA_W / 2;
export const STAGE_ACCENT = { 1: '#5fd4c8', 2: '#ff8a3c' } as const;
export const PHASE_COLORS = {
  1: { top: '#ffe7a3', mid: '#ffc552', low: '#c9832a', label: '#ffd27d' },
  2: { top: '#ffc08a', mid: '#ff8a3c', low: '#c24e1c', label: '#ffab6b' },
  3: { top: '#ff9b84', mid: '#ff4b33', low: '#a51f17', label: '#ff7a62' },
} as const;
/** Minion colors by variant, exactly as the arena picks them (minion id % 2): 0 valve-imp (hot magenta), 1 piston-imp (lime). */
export const MINION_ICON = ['#ff4fd0', '#9be34a'];
/** Rival A keeps an orange owner accent (HP pips, bomb band); its body is the steel welder. */
export const RIVAL_ICON = {
  1: { accent: '#ffb547', dark: '#4a5560', light: '#c9d3dc' },
  2: { accent: '#ad7bff', dark: '#6b45c8', light: '#d9c4ff' },
} as const;
/** Rival A, the Welder: steel-silver body, gunmetal shade, ember-orange visor and valve band. */
export const WELDER = { light: '#c9d3dc', mid: '#8e9aa6', dark: '#4a5560', shine: '#f4f8fb', ember: '#ff8a3d', emberHot: '#ffd2a6' } as const;
export const X_RED = '#ff5a4a';

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeIn = (t: number) => t * t * t;
export const easeOutBack = (t: number) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
export const span = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
export const phaseOf = (hp: number) => (hp > 8 ? 1 : hp > 4 ? 2 : 3);

function setFont(ctx: Ctx, size: number, weight: number, spacing: number) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.letterSpacing = `${spacing}px`;
}

/** Letter-spaced label. Trailing spacing is compensated so centered/right text sits true. */
export function say(
  ctx: Ctx, label: string, x: number, y: number, size: number, color: string | CanvasGradient,
  align: CanvasTextAlign = 'left', weight = 700, spacing = 1,
) {
  setFont(ctx, size, weight, spacing);
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(label, align === 'center' ? x + spacing / 2 : align === 'right' ? x + spacing : x, y);
}

export function measure(ctx: Ctx, label: string, size: number, weight = 700, spacing = 1) {
  setFont(ctx, size, weight, spacing);
  return ctx.measureText(label).width - spacing;
}

/** Display title: drop shadow, heavy outline, gradient face. */
export function headline(
  ctx: Ctx, label: string, x: number, y: number, size: number, face: string | CanvasGradient,
  spacing = 2, outline = INK, outlineWidth = Math.max(3, size * 0.16),
) {
  setFont(ctx, size, 800, spacing);
  ctx.textAlign = 'center';
  const ax = x + spacing / 2;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#000000a0';
  ctx.fillText(label, ax, y + Math.max(2, size * 0.09));
  ctx.strokeStyle = outline;
  ctx.lineWidth = outlineWidth;
  ctx.strokeText(label, ax, y);
  ctx.fillStyle = face;
  ctx.fillText(label, ax, y);
}

/** A diagonal light sweep across an already-drawn centered headline. p runs 0 -> 1. */
export function sweep(ctx: Ctx, label: string, x: number, y: number, size: number, spacing: number, p: number, strength = 0.85) {
  if (p <= 0 || p >= 1) return;
  const w = measure(ctx, label, size, 800, spacing);
  const cx = x - w / 2 - 40 + p * (w + 80);
  const g = ctx.createLinearGradient(cx - 26, y - size, cx + 26, y);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, `rgba(255,255,255,${strength})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillText(label, x + spacing / 2, y);
}

export function vgrad(ctx: Ctx, y0: number, y1: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

const gradients = new Map<string, CanvasGradient>();
/** Gradients at fixed positions are built once. */
export function cachedGradient(key: string, build: () => CanvasGradient) {
  let g = gradients.get(key);
  if (!g) { g = build(); gradients.set(key, g); }
  return g;
}

/**
 * Offscreen layers for the HUD, footer and big panels. Each repaints only when its state key changes
 * (animations tick at 30 Hz), so a steady frame costs one drawImage instead of hundreds of small ops.
 * Layers are sized in device pixels from the canvas transform, so the blit is 1:1 and stays crisp.
 */
type Layer = { canvas: HTMLCanvasElement; ctx: Ctx; key: string; scale: number };
const layers = new Map<string, Layer>();
export function cachedLayer(
  main: Ctx, name: string, x: number, y: number, w: number, h: number, key: string, paint: (c: Ctx) => void,
  blitX = x, blitY = y,
) {
  const m = main.getTransform();
  const scale = Math.abs(m.a) || 1;
  const pw = Math.ceil(w * scale), ph = Math.ceil(h * scale);
  let layer = layers.get(name);
  if (!layer || layer.scale !== scale || layer.canvas.width !== pw || layer.canvas.height !== ph) {
    const canvas = document.createElement('canvas');
    canvas.width = pw;
    canvas.height = ph;
    layer = { canvas, ctx: canvas.getContext('2d')!, key: '', scale };
    layers.set(name, layer);
    gradients.clear();
  }
  if (layer.key !== key) {
    layer.key = key;
    const c = layer.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, pw, ph);
    c.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    c.save();
    paint(c);
    c.restore();
    c.letterSpacing = '0px';
  }
  // Snap the blit to whole device pixels so cached text stays as crisp as direct drawing.
  const dx = (Math.round(blitX * scale + m.e) - m.e) / scale;
  const dy = (Math.round(blitY * scale + m.f) - m.f) / scale;
  main.drawImage(layer.canvas, dx, dy, pw / scale, ph / scale);
}

export function strokeRound(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[], color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.stroke();
}

/** The shared banner: #0b141b ~94%, 1.5px inner accent stroke, 3px accent top bar, radius 6. */
export function banner(ctx: Ctx, x: number, y: number, w: number, h: number, accent: string, radius: number | number[] = 6, bar = true) {
  box(ctx, x, y + 4, w, h, '#00000070', radius);
  box(ctx, x, y, w, h, PANEL, radius);
  const r = typeof radius === 'number' ? Math.max(0, radius - 0.75) : radius.map(v => Math.max(0, v - 0.75));
  strokeRound(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r, accent, 1.5);
  if (bar) {
    const top = typeof radius === 'number' ? [radius, radius, 0, 0] : [radius[0], radius[1], 0, 0];
    box(ctx, x, y, w, 3, accent, top);
  }
}

/** Inset gauge well used by HUD groups and readouts. */
export function well(ctx: Ctx, x: number, y: number, w: number, h: number, r = 5) {
  box(ctx, x, y, w, h, '#050a0e', r);
  box(ctx, x + 1, y + 1, w - 2, 2, '#00000088', [r, r, 0, 0]);
  strokeRound(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r, '#1d2c35', 1);
}

export function sparkle(ctx: Ctx, x: number, y: number, r: number, color: string) {
  poly(ctx, [x, y - r, x + r * 0.28, y - r * 0.28, x + r, y, x + r * 0.28, y + r * 0.28, x, y + r, x - r * 0.28, y + r * 0.28, x - r, y, x - r * 0.28, y - r * 0.28], color);
}
