import {
  CONFIG as C, LABELS, PALETTE as P, STAGING, type Direction, type Theme,
} from '../config';
import type { Game } from '../game';
import type { Input } from '../input';
import type { Boss } from '../boss';
import { BOSS } from '../boss';
import { type Ctx, ARENA_W, ARENA_H, FOOTER_Y, box, disc, poly, clamp01, lerp, TAU } from './draw';

export function formatTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

// ---------------------------------------------------------------------------------------------
// Shared look: one banner system (dark panel, accent stroke + top bar, uppercase monospace).
// ---------------------------------------------------------------------------------------------

const FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';
const PANEL = '#0b141bf0';
const INK = '#04080b';
const ARENA_TOP = C.hud;
const ARENA_BOTTOM = FOOTER_Y;
const MID = ARENA_W / 2;
const STAGE_ACCENT = { 1: '#5fd4c8', 2: '#ff8a3c' } as const;
const PHASE_COLORS = {
  1: { top: '#ffe7a3', mid: '#ffc552', low: '#c9832a', label: '#ffd27d' },
  2: { top: '#ffc08a', mid: '#ff8a3c', low: '#c24e1c', label: '#ffab6b' },
  3: { top: '#ff9b84', mid: '#ff4b33', low: '#a51f17', label: '#ff7a62' },
} as const;
/** Character colors shared with the in-arena designs (Stoker, valve-imp minions, rivals). */
const COPPER = '#c9773a', COPPER_DARK = '#8e4a24', COPPER_LIGHT = '#f4bf86', LENS = '#2fd8f5', LENS_RIM = '#0a5a73';
const BRASS = '#ffcc66', AZURE = '#3d8cff';
/** Minion colors by variant, exactly as the arena picks them (minion id % 2): 0 valve-imp, 1 piston-imp. */
const MINION_ICON = ['#ff5470', '#9be34a'], MINION_ICON_DARK = ['#b02643', '#3f7a1c'];
const RIVAL_ICON = {
  1: { accent: '#ffb547', dark: '#c46f22', light: '#ffd38a' },
  2: { accent: '#ad7bff', dark: '#6b45c8', light: '#d9c4ff' },
} as const;
const X_RED = '#ff5a4a';

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeIn = (t: number) => t * t * t;
const easeOutBack = (t: number) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const span = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
const phaseOf = (hp: number) => (hp > 8 ? 1 : hp > 4 ? 2 : 3);

function setFont(ctx: Ctx, size: number, weight: number, spacing: number) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.letterSpacing = `${spacing}px`;
}

/** Letter-spaced label. Trailing spacing is compensated so centered/right text sits true. */
function say(
  ctx: Ctx, label: string, x: number, y: number, size: number, color: string | CanvasGradient,
  align: CanvasTextAlign = 'left', weight = 700, spacing = 1,
) {
  setFont(ctx, size, weight, spacing);
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(label, align === 'center' ? x + spacing / 2 : align === 'right' ? x + spacing : x, y);
}

function measure(ctx: Ctx, label: string, size: number, weight = 700, spacing = 1) {
  setFont(ctx, size, weight, spacing);
  return ctx.measureText(label).width - spacing;
}

/** Display title: drop shadow, heavy outline, gradient face. */
function headline(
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
function sweep(ctx: Ctx, label: string, x: number, y: number, size: number, spacing: number, p: number, strength = 0.85) {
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

function vgrad(ctx: Ctx, y0: number, y1: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

const gradients = new Map<string, CanvasGradient>();
/** Gradients at fixed positions are built once. */
function cachedGradient(ctx: Ctx, key: string, build: () => CanvasGradient) {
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
function cachedLayer(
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

function strokeRound(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[], color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.stroke();
}

/** The shared banner: #0b141b ~94%, 1.5px inner accent stroke, 3px accent top bar, radius 6. */
function banner(ctx: Ctx, x: number, y: number, w: number, h: number, accent: string, radius: number | number[] = 6, bar = true) {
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
function well(ctx: Ctx, x: number, y: number, w: number, h: number, r = 5) {
  box(ctx, x, y, w, h, '#050a0e', r);
  box(ctx, x + 1, y + 1, w - 2, 2, '#00000088', [r, r, 0, 0]);
  strokeRound(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r, '#1d2c35', 1);
}

function sparkle(ctx: Ctx, x: number, y: number, r: number, color: string) {
  poly(ctx, [x, y - r, x + r * 0.28, y - r * 0.28, x + r, y, x + r * 0.28, y + r * 0.28, x, y + r, x - r * 0.28, y + r * 0.28, x - r, y, x - r * 0.28, y - r * 0.28], color);
}

// ---------------------------------------------------------------------------------------------
// Icons (procedural, shared by HUD groups)
// ---------------------------------------------------------------------------------------------

/** Simplified Stoker head: copper boiler dome, one cyan porthole lens, chimney nub with pilot flame. */
function stokerHead(ctx: Ctx, x: number, y: number, state: 'full' | 'empty' | 'lost', time: number, alarm = 0) {
  if (state === 'empty') {
    box(ctx, x - 9, y - 6, 18, 15, '#0f1a21', 6);
    box(ctx, x + 2.5, y - 10, 5, 5, '#0f1a21', 1.5);
    strokeRound(ctx, x - 8.5, y - 5.5, 17, 14, 5.5, alarm > 0 ? `rgba(255,90,74,${0.45 + 0.55 * alarm})` : '#2a3c47', 1.5);
    disc(ctx, x - 1, y + 1.5, 3.2, '#16242c');
    return;
  }
  const lost = state === 'lost';
  // Outline silhouette.
  box(ctx, x - 10, y - 7, 20, 17, INK, 7);
  box(ctx, x + 1.5, y - 11.5, 7, 6, INK, 2);
  // Chimney nub + pilot flame.
  box(ctx, x + 2.75, y - 10.25, 4.5, 4.5, '#4a3a33', 1);
  if (!lost) {
    const f = 0.85 + 0.15 * Math.sin(time * 19 + x * 0.3);
    poly(ctx, [x + 5, y - 10 - 6 * f, x + 7.4, y - 11, x + 5, y - 9.6, x + 2.6, y - 11], '#ffae4a');
    poly(ctx, [x + 5, y - 10 - 3.8 * f, x + 6.3, y - 10.8, x + 5, y - 9.9, x + 3.7, y - 10.8], '#6fd2ff');
  }
  // Boiler dome.
  box(ctx, x - 8.5, y - 5.5, 17, 14, lost ? '#5a6a72' : COPPER, 5.5);
  box(ctx, x - 8.5, y + 3, 17, 5.5, lost ? '#3b474e' : COPPER_DARK, [0, 0, 5.5, 5.5]);
  box(ctx, x - 6.5, y - 4.5, 8, 2, lost ? '#8b9aa1' : COPPER_LIGHT, 1);
  // Teal collar.
  box(ctx, x - 5.5, y + 7, 11, 2.5, lost ? '#2c4048' : AZURE, 1.2);
  // Porthole lens: brass ring, dark rim, glowing cyan.
  disc(ctx, x, y + 1, 5.1, INK);
  disc(ctx, x, y + 1, 4.3, lost ? '#7c8a90' : BRASS);
  disc(ctx, x, y + 1, 3.3, lost ? '#1b262c' : LENS_RIM);
  disc(ctx, x + 0.2, y + 1.2, 2.6, lost ? '#1b262c' : LENS);
  if (!lost) disc(ctx, x - 1.1, y - 0.1, 1, '#ffffff');
}

/** Roster head for a minion, matching its arena variant (id % 2). */
function minionIcon(ctx: Ctx, x: number, y: number, alive: boolean, time: number, id: number) {
  if (id % 2 === 1) pistonIcon(ctx, x, y, alive, time, id);
  else valveIcon(ctx, x, y, alive, time, id);
}

/** Piston-imp head: acid-lime gremlin, narrow body with piston rings, twin exhaust pipes, one eye. */
function pistonIcon(ctx: Ctx, x: number, y: number, alive: boolean, time: number, i: number) {
  const body = alive ? MINION_ICON[1] : '#3a4a53';
  const dark = alive ? MINION_ICON_DARK[1] : '#2a363d';
  y += alive ? Math.sin(time * 6 + i * 1.7) * 0.8 : 0;
  ctx.lineCap = 'round';
  for (const [w, c, x0, y0, x1, y1] of [[3.8, INK, 3.6, -5, 7.2, -12.6], [1.4, alive ? '#8d98a2' : '#4a5a63', 3.8, -6.2, 6.6, -12]] as const) {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x - x0, y + y0); ctx.lineTo(x - x1, y + y1);
    ctx.moveTo(x + x0, y + y0); ctx.lineTo(x + x1, y + y1);
    ctx.stroke();
  }
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(x + s * 7.3, y - 13, 2.6, 1.6, 0, 0, TAU);
    ctx.fillStyle = alive ? '#6b7480' : '#3c4a52';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  box(ctx, x - 7.2, y - 8.4, 14.4, 17.6, INK, 6.4);
  box(ctx, x - 6, y - 7.2, 12, 15.2, body, 5.4);
  box(ctx, x - 6, y + 3, 12, 1.6, dark);
  box(ctx, x - 5.4, y + 5.6, 10.8, 1.6, dark);
  if (alive) {
    box(ctx, x - 4, y - 6.2, 3, 1.4, '#ffffff70', 0.7);
    disc(ctx, x, y - 1.6, 3.4, INK);
    disc(ctx, x, y - 1.6, 2.7, '#fff4cf');
    disc(ctx, x + 0.5, y - 1.3, 1.4, '#10180a');
  } else {
    disc(ctx, x, y - 1.6, 2.4, '#222e35');
  }
}

/** Valve-imp head: coral soot gremlin with a brass valve-wheel crest and one big eye. */
function valveIcon(ctx: Ctx, x: number, y: number, alive: boolean, time: number, i: number) {
  const body = alive ? MINION_ICON[0] : '#3a4a53';
  const dark = alive ? MINION_ICON_DARK[0] : '#2a363d';
  const bob = alive ? Math.sin(time * 6 + i * 1.7) * 0.8 : 0;
  y += bob;
  // Valve stem + wheel.
  box(ctx, x - 1.5, y - 9, 3, 4, INK, 1);
  disc(ctx, x, y - 10, 3.8, INK);
  ctx.strokeStyle = alive ? BRASS : '#4a5a63';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x, y - 10, 2.5, 0, TAU);
  const a = alive ? time * 4 + i : 0;
  ctx.moveTo(x + Math.cos(a) * 2.5, y - 10 + Math.sin(a) * 2.5);
  ctx.lineTo(x - Math.cos(a) * 2.5, y - 10 - Math.sin(a) * 2.5);
  ctx.stroke();
  // Body.
  box(ctx, x - 8.5, y - 6.5, 17, 15, INK, [8, 8, 6, 6]);
  box(ctx, x - 7.2, y - 5.2, 14.4, 12.4, body, [7, 7, 5, 5]);
  box(ctx, x - 7.2, y + 3, 14.4, 4.2, dark, [0, 0, 5, 5]);
  if (alive) {
    disc(ctx, x, y - 0.5, 3.6, INK);
    disc(ctx, x, y - 0.5, 2.9, '#fff4cf');
    disc(ctx, x + 0.5, y - 0.2, 1.5, '#1a0a10');
    poly(ctx, [x - 4.5, y - 5, x + 4.5, y - 5, x + 3.5, y - 3.2, x - 3.5, y - 3.2], dark);
    poly(ctx, [x - 2.5, y + 3.6, x - 1.2, y + 5.6, x, y + 3.6], '#ffeccc');
    poly(ctx, [x, y + 3.6, x + 1.2, y + 5.6, x + 2.5, y + 3.6], '#ffeccc');
  } else {
    disc(ctx, x, y - 0.5, 2.6, '#222e35');
  }
}

/** Rival heads: A is the amber welder (mask + glowing slit + swept fin), B the violet hood (horns, twin eyes). */
function rivalIcon(ctx: Ctx, x: number, y: number, id: number, alive: boolean) {
  const look = RIVAL_ICON[id === 1 ? 1 : 2];
  const body = alive ? look.accent : '#3a4a53';
  const dark = alive ? look.dark : '#2a363d';
  const light = alive ? look.light : '#4a5a63';
  if (id === 1) {
    poly(ctx, [x - 1, y - 7, x + 1, y - 14.5, x + 8, y - 12, x + 5.5, y - 7], INK);
    poly(ctx, [x + 0.6, y - 8, x + 1.8, y - 12.6, x + 6.2, y - 11, x + 4.4, y - 8], light);
    const mask = [x - 8, y - 8, x + 8, y - 8, x + 10, y, x + 6, y + 8, x - 6, y + 8, x - 10, y];
    poly(ctx, mask.map((v, k) => (k % 2 ? y + (v - y) * 1.16 : x + (v - x) * 1.16)), INK);
    poly(ctx, mask, body);
    poly(ctx, [x - 9.4, y + 1.5, x + 9.4, y + 1.5, x + 6, y + 8, x - 6, y + 8], dark);
    box(ctx, x - 7, y - 3.2, 14, 4.6, alive ? '#1a1006' : '#141d22', 1.5);
    if (alive) box(ctx, x - 5.4, y - 1.8, 10.8, 1.8, '#fff2a6', 0.9);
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

function crossOut(ctx: Ctx, x: number, y: number, r: number) {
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

function bombGlyph(ctx: Ctx, x: number, y: number, lit: boolean, time: number) {
  disc(ctx, x - 0.5, y + 1.5, 7.3, INK);
  disc(ctx, x - 0.5, y + 1.5, 6, lit ? '#24394a' : '#1a262e');
  box(ctx, x - 6.5, y + 0.2, 12, 2.6, lit ? '#27b8b8' : '#24373f', 0.5);
  disc(ctx, x - 3, y - 1.3, 1.6, lit ? '#d7eef2' : '#3b4e57');
  box(ctx, x + 1.5, y - 7, 4, 3.5, INK, 1);
  ctx.strokeStyle = lit ? '#ffbc69' : '#4b5b63';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 3.5, y - 6.5);
  ctx.quadraticCurveTo(x + 5.5, y - 10, x + 7.5, y - 9.5);
  ctx.stroke();
  if (lit) sparkle(ctx, x + 7.8, y - 9.8, 2.6 + Math.sin(time * 24) * 0.6, '#fff3b0');
}

function flameGlyph(ctx: Ctx, x: number, y: number, time: number) {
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

function speedGlyph(ctx: Ctx, x: number, y: number) {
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

function remoteGlyph(ctx: Ctx, x: number, y: number, lit: boolean, time: number) {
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

function crownGlyph(ctx: Ctx, x: number, y: number, color: string) {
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
function keycap(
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

// ---------------------------------------------------------------------------------------------
// Top HUD band
// ---------------------------------------------------------------------------------------------

/** Last value written per page-frame slot, so the DOM is only touched when something changed. */
const pageValues = new Map<string, string>();
const pageNodes = new Map<string, HTMLElement | null>();

function pageNode(doc: Document, selector: string) {
  let node = pageNodes.get(selector);
  if (node === undefined || (node && !node.isConnected)) {
    node = selector === 'body' ? doc.body : doc.querySelector<HTMLElement>(selector);
    pageNodes.set(selector, node);
  }
  return node;
}

/** data-<key> on the selected element (null removes it); written only when the value changes. */
function pageData(doc: Document, selector: string, key: string, value: string | null) {
  const slot = `${selector}|${key}`;
  const next = value ?? '\u0000';
  if (pageValues.get(slot) === next) return;
  const node = pageNode(doc, selector);
  if (!node) return;
  pageValues.set(slot, next);
  if (value === null) delete node.dataset[key];
  else node.dataset[key] = value;
}

/** A custom property on <body>; written only when the value changes. */
function pageVar(doc: Document, name: string, value: string) {
  if (pageValues.get(name) === value) return;
  const body = doc.body;
  if (!body) return;
  pageValues.set(name, value);
  body.style.setProperty(name, value);
}

const bind = (name: string) => `[data-bind="${name}"]`;

/**
 * Lets the page frame (style.css, index.html) follow the run: the wall warms for the furnace stage,
 * the left cabinet shows the route, lives, clock and loadout, the right cabinet's pressure gauge
 * builds as the floor is cleared and climbs with the King's phase, and the opposition cards carry
 * each enemy's health. Values go out as data attributes and custom properties, and the DOM is only
 * touched when one of them changes.
 */
function syncPageFrame(ctx: Ctx, game: Game) {
  const canvas = ctx.canvas as HTMLCanvasElement;
  const doc = canvas && 'ownerDocument' in canvas ? canvas.ownerDocument : null;
  if (!doc || !doc.body) return;
  const stage = String(game.stage);
  pageData(doc, '#game', 'stage', stage);
  pageData(doc, 'body', 'stage', stage);

  const b = game.boss;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && !!b && game.clearAge < 0 && stageAge < STAGING.bossIntro;
  const foes = game.minions.length + game.rivals.length;
  const down = game.minions.filter(m => m.dead).length + game.rivals.filter(r => r.hp <= 0).length;
  let pressure: string, level: number, goal: number, goalText: string;
  if (game.stage === 2 && b) {
    if (b.hp <= 0) { pressure = 'cooled'; level = 0; }
    else if (intro) { pressure = 'rising'; level = 0.45; }
    else { const phase = phaseOf(b.hp); pressure = `p${phase}`; level = [0.62, 0.8, 0.95][phase - 1]; }
    goal = (BOSS.hp - Math.max(0, b.hp)) / BOSS.hp;
    goalText = b.hp <= 0 ? 'FURNACE COOLED' : 'BOMB THE BOSS';
  } else {
    const k = foes ? down / foes : 0;
    pressure = k >= 0.5 ? 'building' : 'steady';
    level = 0.08 + 0.3 * k;
    goal = k;
    goalText = game.clearAge >= 0 ? 'FLOOR CLEARED' : 'CLEAR THE FLOOR';
  }
  pageData(doc, '#game', 'pressure', pressure);
  pageData(doc, 'body', 'pressure', pressure);
  pageVar(doc, '--pressure', level.toFixed(2));
  pageVar(doc, '--goal', goal.toFixed(3));
  pageData(doc, bind('goal'), 'v', goalText);

  // Left cabinet: lives, clock, best, loadout.
  pageData(doc, 'body', 'lives', String(Math.max(0, Math.min(3, game.lives))));
  pageData(doc, bind('lives'), 'v', `${Math.max(0, game.lives)}/3`);
  pageData(doc, bind('time'), 'v', formatTime(game.finalTime ?? game.time));
  pageData(doc, bind('best'), 'v', game.bestTime === null ? '-:--.-' : formatTime(game.bestTime));
  pageData(doc, 'body', 'newbest', game.newBest && game.clearAge >= 0 ? '1' : '0');
  const ready = Math.max(0, game.capacity - game.bombs.filter(o => o.owner === 0).length);
  pageData(doc, bind('bombs'), 'v', `${ready}/${game.capacity}`);
  pageData(doc, bind('bombs'), 'alert', ready > 0 ? null : '1');
  pageData(doc, bind('fire'), 'v', String(game.range));
  pageData(doc, 'body', 'speed', String(speedLevel(game)));
  pageData(doc, 'body', 'remote', game.remote ? '1' : '0');

  // Right cabinet: the opposition.
  if (game.stage === 1) {
    const alive = foes - down;
    pageData(doc, bind('left'), 'v', alive === 0 ? 'ALL DOWN' : `${alive} LEFT`);
    for (const r of game.rivals) {
      const node = bind(`rival${r.id}`);
      const state = r.hp <= 0 ? 'down' : r.invulnerability > 0 ? 'hit' : game.rivalPockets[r.id - 1]?.active ? 'hunt' : 'wait';
      pageData(doc, node, 'hp', String(Math.max(0, r.hp)));
      pageData(doc, node, 'state', state);
      pageData(doc, bind(`rival${r.id}-bombs`), 'v', String(r.capacity));
      pageData(doc, bind(`rival${r.id}-fire`), 'v', String(r.range));
    }
    const imps = game.minions.filter(m => !m.dead).length;
    pageData(doc, bind('imps'), 'v', `${imps}/${game.minions.length}`);
    game.minions.forEach((m, i) => pageData(doc, `.imp[data-imp="${i}"]`, 'down', m.dead ? '1' : null));
  } else if (b) {
    const fill = intro ? Math.floor(clamp01((stageAge - 0.15) / 0.8) * BOSS.hp) : Math.max(0, b.hp);
    pageVar(doc, '--boss-hp', String(fill));
    pageData(doc, bind('bosshp'), 'v', `${fill}/${BOSS.hp}`);
    pageData(doc, bind('phase'), 'v', b.hp <= 0 ? 'DEFEATED' : intro ? 'WAKING' : `PHASE ${phaseOf(b.hp)}/3`);
    // The move he is winding up or carrying out lights in the cabinet's move list.
    const acting = b.hp > 0 && !intro && (b.state === 'telegraph' || b.state === 'flight' || b.state === 'rush');
    pageData(doc, 'body', 'move', acting ? b.attack : null);
  }
}

/** Speed pickups taken, as the 1..4 bar level shown in the HUD and the cabinet. */
function speedLevel(game: Game) {
  return Math.max(1, Math.min(4, Math.round((game.speed - C.speed) / 12) + 1));
}

function bandBackground(ctx: Ctx, y: number, top: boolean, stage: 1 | 2, heat = 0) {
  const accent = STAGE_ACCENT[stage];
  ctx.fillStyle = cachedGradient(ctx, `band${y}`, () => vgrad(ctx, y, y + C.hud, top
    ? [[0, '#14222b'], [0.55, '#0d171e'], [1, '#0a1218']]
    : [[0, '#0a1218'], [0.45, '#0d171e'], [1, '#111e26']]));
  ctx.fillRect(0, y, C.size, C.hud);
  if (heat > 0) {
    // Furnace heat bleeding into the band from the arena side.
    const edge = top ? y + C.hud : y;
    ctx.globalAlpha = heat;
    ctx.fillStyle = cachedGradient(ctx, `heat${y}`, () => vgrad(ctx, top ? edge - 22 : edge, top ? edge : edge + 22, top
      ? [[0, 'rgba(255,96,36,0)'], [1, 'rgba(255,96,36,0.16)']]
      : [[0, 'rgba(255,96,36,0.16)'], [1, 'rgba(255,96,36,0)']]));
    ctx.fillRect(0, top ? edge - 22 : edge, C.size, 22);
    ctx.globalAlpha = 1;
  }
  // Fine machined grain.
  ctx.fillStyle = '#ffffff06';
  for (let gx = 0; gx < C.size; gx += 6) ctx.fillRect(gx, y + (top ? 3 : 4), 1, C.hud - 8);
  // Edge trim toward the arena.
  const edge = top ? y + C.hud - 3 : y;
  box(ctx, 0, edge, C.size, 3, '#05090c');
  box(ctx, 0, top ? edge + 1 : edge + 1, C.size, 1.5, accent);
  // Rivets in the corners.
  for (const rx of [6, C.size - 6]) for (const ry of top ? [8, 38] : [12, 41]) {
    disc(ctx, rx, y + ry, 2.2, '#04080b');
    disc(ctx, rx - 0.3, y + ry - 0.3, 1.5, '#3a4b53');
  }
}

/** Stage 2 runs hotter as the King loses pressure phases. */
function furnaceHeat(game: Game) {
  if (game.stage !== 2 || !game.boss) return 0;
  const phase = phaseOf(Math.max(1, game.boss.hp));
  const flicker = 0.08 * Math.sin(game.time * (phase === 3 ? 9 : 3));
  return clamp01(0.45 + (phase - 1) * 0.25 + flicker);
}

function stageBadge(ctx: Ctx, x: number, y: number, stage: 1 | 2, theme: Theme) {
  const accent = STAGE_ACCENT[stage];
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) { const a = TAU * i / 6 + TAU / 12; pts.push(x + Math.cos(a) * 16.5, y + Math.sin(a) * 16.5); }
  poly(ctx, pts, INK);
  const inner: number[] = [];
  for (let i = 0; i < 6; i++) { const a = TAU * i / 6 + TAU / 12; inner.push(x + Math.cos(a) * 14.5, y + Math.sin(a) * 14.5); }
  poly(ctx, inner, accent);
  const core: number[] = [];
  for (let i = 0; i < 6; i++) { const a = TAU * i / 6 + TAU / 12; core.push(x + Math.cos(a) * 12.5, y + Math.sin(a) * 12.5); }
  poly(ctx, core, '#0c171e');
  say(ctx, stage === 1 ? '01' : '02', x, y + 5, 14, theme.title, 'center', 800, 0);
}

/** Group caption on the HUD's label row. */
const CAPTION_Y = 12;
/** Every HUD group's gauge well spans this band under its caption. */
const WELL_Y = 16, WELL_H = 28, WELL_MID = WELL_Y + WELL_H / 2;

function caption(ctx: Ctx, label: string, x: number) {
  say(ctx, label, x + 1, CAPTION_Y, 11, '#93abb0', 'left', 800, 1.5);
  return measure(ctx, label, 11, 800, 1.5);
}

/** Small count chip that rides on a caption ("ENEMIES [8 LEFT]"). */
function chip(ctx: Ctx, label: string, x: number, color: string, fill: string) {
  const w = measure(ctx, label, 11, 800, 1) + 10;
  box(ctx, x, 2, w, 13, fill, 3);
  strokeRound(ctx, x + 0.5, 2.5, w - 1, 12, 3, '#ffffff14', 1);
  say(ctx, label, x + 5, CAPTION_Y, 11, color, 'left', 800, 1);
  return w;
}

const ROSTER_SCALE = 1.12;
function enemiesGroup(ctx: Ctx, game: Game, x: number, w: number) {
  const alive = game.minions.filter(m => !m.dead).length + game.rivals.filter(r => r.hp > 0).length;
  const cw = caption(ctx, 'ENEMIES', x);
  chip(ctx, alive === 0 ? 'ALL DOWN' : `${alive} LEFT`, x + cw + 9, alive === 0 ? '#0c2a22' : '#f4faf7', alive === 0 ? P.notice : '#24414c');
  well(ctx, x, WELL_Y, w, WELL_H, 6);
  // Valve-imps, then piston-imps (each drawn as its arena variant), a divider, then the rivals.
  const minions = [...game.minions].sort((a, b) => (a.id % 2) - (b.id % 2) || a.id - b.id);
  const rivalPitch = 31, divider = 13, pad = 10;
  const pitch = Math.max(22, Math.min(28, (w - 2 * pad - divider - rivalPitch * game.rivals.length) / Math.max(1, minions.length)));
  const content = pitch * minions.length + divider + rivalPitch * game.rivals.length;
  let ix = x + (w - content) / 2 + pitch / 2;
  const cy = WELL_MID + 3;
  for (const m of minions) {
    ctx.save();
    ctx.translate(ix, cy);
    ctx.scale(ROSTER_SCALE, ROSTER_SCALE);
    minionIcon(ctx, 0, 0, !m.dead, game.time, m.id);
    ctx.restore();
    if (m.dead) crossOut(ctx, ix, cy - 2, 5.5);
    ix += pitch;
  }
  ix += divider / 2 - pitch / 2;
  box(ctx, ix - 0.5, WELL_Y + 5, 1, WELL_H - 10, '#24353f');
  ix += divider / 2 + rivalPitch / 2;
  for (const r of game.rivals) {
    const up = r.hp > 0;
    const hurt = up && r.invulnerability > 0 && Math.sin(game.time * 40) > 0;
    rivalIcon(ctx, ix, cy, r.id, up);
    if (hurt) strokeRound(ctx, ix - 13.5, WELL_Y + 2, 27, WELL_H - 4, 6, RIVAL_ICON[r.id === 1 ? 1 : 2].accent, 2);
    if (!up) crossOut(ctx, ix, cy - 2, 6.5);
    ix += rivalPitch;
  }
}

function bossGroup(ctx: Ctx, game: Game, b: Boss, x: number, w: number) {
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.clearAge < 0 && stageAge < STAGING.bossIntro;
  const phase = phaseOf(Math.max(1, b.hp));
  const colors = PHASE_COLORS[phase];
  crownGlyph(ctx, x + 8, 8, P.bossCrown);
  say(ctx, 'BOILER KING', x + 21, CAPTION_Y + 0.5, 12, '#ffe2b0', 'left', 800, 1.5);
  let status: string, statusColor: string;
  if (b.hp <= 0) { status = 'DEFEATED'; statusColor = P.gold; }
  else if (intro) { status = 'POWERING UP'; statusColor = '#ffab6b'; }
  else { status = `PHASE ${phase}/3`; statusColor = colors.label; }
  say(ctx, status, x + w, CAPTION_Y, 11, statusColor, 'right', 800, 1);

  // Segmented bar: 12 slanted cells, thresholds notched between phases.
  const n = BOSS.hp, gap = 2, h = 16, y = WELL_MID - 8, skew = 3;
  const cell = (w - skew - gap * (n - 1)) / n;
  const pulse = phase === 3 && b.hp > 0 && !intro ? 0.5 + 0.5 * Math.sin(game.time * 11) : 0;
  well(ctx, x - 4, WELL_Y, w + 8, WELL_H, 6);
  if (pulse > 0) {
    ctx.globalAlpha = 0.35 + 0.45 * pulse;
    strokeRound(ctx, x - 4.5, WELL_Y - 0.5, w + 9, WELL_H + 1, 6.5, colors.mid, 1.5);
    ctx.globalAlpha = 1;
  }
  const fill = intro ? clamp01((stageAge - 0.15) / 0.8) * n : b.hp;
  const face = cachedGradient(ctx, `boss${phase}`, () => vgrad(ctx, y, y + h, [[0, colors.top], [0.45, colors.mid], [1, colors.low]]));
  for (let i = 0; i < n; i++) {
    const sx = x + i * (cell + gap);
    const pts = [sx + skew, y, sx + cell + skew, y, sx + cell, y + h, sx, y + h];
    const lit = i < Math.floor(fill);
    if (lit) {
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.closePath();
      ctx.fill();
      poly(ctx, [sx + skew, y, sx + cell + skew, y, sx + cell + skew * 0.85, y + 2, sx + skew * 0.85, y + 2], '#ffffff66');
      if (pulse > 0) { ctx.globalAlpha = 0.25 * pulse; poly(ctx, pts, '#fff2d0'); ctx.globalAlpha = 1; }
    } else {
      poly(ctx, pts, '#151f26');
      poly(ctx, [sx + skew, y, sx + cell + skew, y, sx + cell + skew * 0.85, y + 2, sx + skew * 0.85, y + 2], '#1e2b33');
    }
    // Leading cell during the intro fill flashes in.
    if (intro && i === Math.floor(fill) && fill < n) {
      ctx.globalAlpha = fill - Math.floor(fill);
      poly(ctx, pts, '#fff6dc');
      ctx.globalAlpha = 1;
    }
  }
  // Just-lost cell: white flash fading over the boss's hit window.
  if (b.invulnerability > 0 && b.hp > 0 && b.hp < n && !intro) {
    const k = clamp01(b.invulnerability / BOSS.invulnerability);
    const sx = x + b.hp * (cell + gap);
    ctx.globalAlpha = k;
    poly(ctx, [sx + skew, y - 2 * k, sx + cell + skew, y - 2 * k, sx + cell, y + h + 2 * k, sx, y + h + 2 * k], '#ffffff');
    ctx.globalAlpha = 1;
  }
  // Final blow: the whole frame flashes and the bar cracks.
  if (b.hp <= 0 && game.clearAge >= 0) {
    const k = 1 - span(game.clearAge, 0, 0.6);
    if (k > 0) { ctx.globalAlpha = k; strokeRound(ctx, x - 4, WELL_Y, w + 8, WELL_H, 6, '#fff2c8', 2); ctx.globalAlpha = 1; }
  }
  // Phase thresholds (between hp 4|5 and 8|9).
  for (const t of [4, 8]) {
    const tx = x + t * (cell + gap) - gap / 2 + skew / 2;
    box(ctx, tx - 1, y - 4, 2, h + 8, '#05090c');
    box(ctx, tx - 0.5, y - 4, 1, 3, '#ffe2b0');
    box(ctx, tx - 0.5, y + h + 1, 1, 3, '#ffe2b0');
  }
}

/** Pickup currently being announced, so its loadout slot can flare in sync with the toast. */
function noticeFlare(game: Game, kind: string) {
  const text = { bomb: 'BOMB CAPACITY UP', fire: 'FLAME RANGE UP', speed: 'SPEED UP', remote: 'REMOTE READY · C DETONATES', heart: 'LIFE RESTORED' }[kind];
  if (game.notice !== text || game.time >= game.noticeUntil) return 0;
  const age = game.time - (game.noticeUntil - 2);
  return clamp01(1 - age / 1.2);
}

function loadoutSlot(ctx: Ctx, x: number, w: number, flare: number, accent: string) {
  well(ctx, x, WELL_Y, w, WELL_H, 5);
  if (flare > 0) {
    ctx.globalAlpha = flare;
    strokeRound(ctx, x + 0.75, WELL_Y + 0.75, w - 1.5, WELL_H - 1.5, 5, accent, 1.5);
    box(ctx, x + 2, WELL_Y + 2, w - 4, WELL_H - 4, `${accent}26`, 4);
    ctx.globalAlpha = 1;
  }
}

/** Everything the HUD band shows, so its layer repaints exactly when something visible changes. */
function hudKey(game: Game) {
  const parts: (string | number | boolean)[] = [
    game.stage, Math.floor(game.time * 30), game.lives, game.dead, game.capacity, game.range, game.speed, game.remote,
    game.bombs.filter(b => b.owner === 0).length, game.notice, game.time < game.noticeUntil, game.clearAge >= 0,
  ];
  for (const m of game.minions) parts.push(m.dead ? 0 : 1);
  for (const r of game.rivals) parts.push(r.hp, r.invulnerability > 0);
  if (game.boss) parts.push(game.boss.hp, game.boss.invulnerability > 0);
  return parts.join('|');
}

export function drawHud(ctx: Ctx, game: Game, theme: Theme) {
  syncPageFrame(ctx, game);
  ctx.save();
  // Soft shadow the HUD casts onto the arena.
  ctx.fillStyle = cachedGradient(ctx, 'hudShadow', () => vgrad(ctx, ARENA_TOP, ARENA_TOP + 12, [[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]));
  ctx.fillRect(0, ARENA_TOP, ARENA_W, 12);
  cachedLayer(ctx, 'hud', 0, 0, C.size, C.hud, hudKey(game), c => paintHud(c, game, theme));
  ctx.restore();
  ctx.letterSpacing = '0px';
}

function paintHud(ctx: Ctx, game: Game, theme: Theme) {
  bandBackground(ctx, 0, true, game.stage, furnaceHeat(game));

  // Left: stage badge, place name and the one-line goal.
  stageBadge(ctx, 29, 23, game.stage, theme);
  const boss = game.stage === 2;
  const name = boss ? 'THE FURNACE' : 'BOILERWORKS';
  say(ctx, name, 53, 23.5, 17, '#000000aa', 'left', 800, 1.5);
  say(ctx, name, 53, 22, 17, cachedGradient(ctx, `title${game.stage}`, () => vgrad(ctx, 10, 23, boss
    ? [[0, '#fff6ea'], [0.55, theme.title], [1, '#ffc79a']]
    : [[0, '#ffffff'], [0.55, theme.title], [1, '#a9d6d8']])), 'left', 800, 1.5);
  say(ctx, boss ? 'BOMB THE BOSS' : 'CLEAR THE FLOOR', 54, 38, 11, STAGE_ACCENT[game.stage], 'left', 700, 1.5);

  // Right to left: loadout (the remote slot only once Remote is earned), lives, then the roster or
  // the boss bar takes the rest.
  const slots = { bomb: 47, fire: 40, speed: 50, remote: 44 }, gap = 3, right = C.size - 12;
  const kitW = slots.bomb + slots.fire + slots.speed + 2 * gap + (game.remote ? gap + slots.remote : 0);
  const kitX = right - kitW;
  const livesW = 86, livesX = kitX - 12 - livesW;
  const groupX = 192, groupW = livesX - 12 - groupX;
  if (game.boss) bossGroup(ctx, game, game.boss, groupX + 4, groupW - 8);
  else enemiesGroup(ctx, game, groupX, groupW);

  // Lives as Stoker heads.
  caption(ctx, 'LIVES', livesX);
  const alarm = game.dead && game.lives === 0 ? 0.5 + 0.5 * Math.sin(game.time * 22) : 0;
  well(ctx, livesX, WELL_Y, livesW, WELL_H, 6);
  for (let i = 0; i < 3; i++) {
    const state = i < game.lives ? 'full' : game.dead && i === game.lives ? 'lost' : 'empty';
    ctx.save();
    ctx.translate(livesX + 17 + i * 26, WELL_MID + 3);
    ctx.scale(1.08, 1.08);
    stokerHead(ctx, 0, 0, state, game.time + i * 0.37, alarm);
    ctx.restore();
  }

  // Loadout: bombs ready / capacity, flame range, speed level, remote.
  caption(ctx, 'LOADOUT', kitX);
  const ready = game.capacity - game.bombs.filter(b => b.owner === 0).length;
  const sx = kitX, gy = WELL_MID;
  loadoutSlot(ctx, sx, slots.bomb, noticeFlare(game, 'bomb'), P.pickupBomb);
  bombGlyph(ctx, sx + 12, gy, ready > 0, game.time);
  say(ctx, `${Math.max(0, ready)}/${game.capacity}`, sx + 22, gy + 5, 13, ready > 0 ? '#eef6f2' : P.alert, 'left', 800, 0);

  const fx = sx + slots.bomb + gap;
  loadoutSlot(ctx, fx, slots.fire, noticeFlare(game, 'fire'), P.pickupFire);
  flameGlyph(ctx, fx + 13, gy, game.time);
  say(ctx, String(game.range), fx + 25, gy + 5, 13, '#eef6f2', 'left', 800, 0);

  const px = fx + slots.fire + gap;
  loadoutSlot(ctx, px, slots.speed, noticeFlare(game, 'speed'), P.pickupSpeed);
  speedGlyph(ctx, px + 12, gy);
  const level = speedLevel(game);
  for (let i = 0; i < 4; i++) {
    const bh = 5 + i * 3;
    box(ctx, px + 25 + i * 5, gy + 8 - bh, 3.5, bh, i < level ? '#f2ef7a' : '#1f2c33', 1);
  }

  if (game.remote) {
    const rx = px + slots.speed + gap;
    loadoutSlot(ctx, rx, slots.remote, noticeFlare(game, 'remote'), P.pickupRemote);
    remoteGlyph(ctx, rx + 12, gy + 1, true, game.time);
    box(ctx, rx + 23, gy - 7, 15, 15, '#1d5a48', 3);
    box(ctx, rx + 23, gy - 8, 15, 14, P.pickupRemote, 3);
    say(ctx, LABELS.detonate, rx + 30.5, gy + 3.5, 11, '#0c2a22', 'center', 800, 0);
  }
}

// ---------------------------------------------------------------------------------------------
// Footer: controls, run clock, system keys
// ---------------------------------------------------------------------------------------------

export function drawFooter(ctx: Ctx, game: Game, input: Input, theme: Theme) {
  void theme;
  ctx.save();
  const y = FOOTER_Y;
  ctx.fillStyle = cachedGradient(ctx, 'footShadow', () => vgrad(ctx, y - 12, y, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.5)']]));
  ctx.fillRect(0, y - 12, ARENA_W, 12);
  const keys = (['up', 'left', 'down', 'right', 'bomb', 'detonate'] as const).map(a => (input.down(a) ? 1 : 0)).join('');
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - (game.time - game.hintStarted));
  const key = [
    game.stage, keys, Math.round(teach * 30), game.remote, game.soundEnabled, formatTime(game.finalTime ?? game.time),
    game.bestTime === null ? '-' : formatTime(game.bestTime), Math.round(furnaceHeat(game) * 30), resultPanelUp(game),
  ].join('|');
  cachedLayer(ctx, 'footer', 0, y, C.size, C.hud, key, c => paintFooter(c, game, input));
  teachCallout(ctx, game, input);
  ctx.restore();
  ctx.letterSpacing = '0px';
}

/** The Stoker's sprite (pilot flame included) reaches this far above its center. */
const PLAYER_HEAD = 61;
const CALLOUT_H = 30, CALLOUT_TAIL = 8;

/**
 * Opening teach: a speech bubble with the controls' keycaps that points at the Stoker in stage 1
 * (no camera there, so arena coords + the HUD offset are screen coords). It shares the footer's teach
 * window and bows out once a bomb has gone down since the hint started; it sits above the Stoker (or
 * below near the top wall) and never covers it.
 */
function teachCallout(ctx: Ctx, game: Game, input: Input) {
  if (game.stage !== 1 || game.clearAge >= 0 || game.dead) return;
  const age = game.time - game.hintStarted;
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - age);
  const bombed = game.placed && game.placementAge < age;
  const alpha = teach * span(age, 0.1, 0.4) * (bombed ? 1 - span(game.placementAge, 0.25, 0.55) : 1);
  if (alpha <= 0.01) return;

  // Content: ← ↑ ↓ → MOVE · X BOMB (· C DETONATE once Remote is earned).
  const cap = 17, capH = 16, capGap = 2;
  const items: { w: number; draw: (x: number, y: number) => void }[] = [];
  const word = (label: string, color: string) => {
    const w = measure(ctx, label, 12, 800, 1);
    items.push({ w, draw: (x, y) => say(ctx, label, x, y + 12.5, 12, color, 'left', 800, 1) });
  };
  const key = (glyph: string | Direction, action: 'left' | 'up' | 'down' | 'right' | 'bomb' | 'detonate', w = cap) =>
    items.push({ w, draw: (x, y) => keycap(ctx, x, y + 0.5, w, capH, input.down(action), glyph, 11) });
  const space = (w: number) => items.push({ w, draw: () => undefined });
  const dot = () => items.push({ w: 14, draw: (x, y) => disc(ctx, x + 7, y + 8.5, 1.6, '#5fd4c8') });
  for (const [i, d] of (['left', 'up', 'down', 'right'] as const).entries()) { if (i) space(capGap); key(d, d); }
  space(6); word('MOVE', '#e3eeea');
  dot();
  key(LABELS.bomb, 'bomb', 19); space(6); word('BOMB', '#e3eeea');
  if (game.remote) { dot(); key(LABELS.detonate, 'detonate', 19); space(6); word('DETONATE', P.pickupRemote); }
  const padX = 9;
  const w = items.reduce((t, it) => t + it.w, 0) + padX * 2;
  const h = CALLOUT_H;

  const px = game.player.x, py = ARENA_TOP + game.player.y;
  const above = py - PLAYER_HEAD - CALLOUT_TAIL - h >= ARENA_TOP + C.tile;
  const by = above ? py - PLAYER_HEAD - CALLOUT_TAIL - h : py + 30 + CALLOUT_TAIL;
  const bx = Math.max(C.tile + 4, Math.min(ARENA_W - C.tile - 4 - w, px - w / 2));
  const tx = Math.max(bx + 14, Math.min(bx + w - 14, px));
  const accent = STAGE_ACCENT[1];

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  ctx.globalAlpha = alpha;
  const outline = () => {
    ctx.beginPath();
    ctx.roundRect(bx, by, w, h, 7);
    if (above) { ctx.moveTo(tx - 7, by + h); ctx.lineTo(tx, by + h + CALLOUT_TAIL); ctx.lineTo(tx + 7, by + h); }
    else { ctx.moveTo(tx - 7, by); ctx.lineTo(tx, by - CALLOUT_TAIL); ctx.lineTo(tx + 7, by); }
  };
  // Drop shadow, soft accent halo, body, then the accent rim drawn over the tail seam.
  ctx.save();
  ctx.translate(0, 3);
  outline();
  ctx.fillStyle = '#00000066';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.shadowColor = `${accent}88`;
  ctx.shadowBlur = 12;
  outline();
  ctx.fillStyle = '#0b141bf2';
  ctx.fill();
  ctx.restore();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx + 0.75, by + 0.75, w - 1.5, h - 1.5, 6.25);
  ctx.stroke();
  // Re-fill the tail over the rim so it reads as one shape, then outline the tail's two edges.
  const tipY = above ? by + h + CALLOUT_TAIL : by - CALLOUT_TAIL, baseY = above ? by + h - 1.5 : by + 1.5;
  poly(ctx, [tx - 7, baseY, tx, tipY, tx + 7, baseY], '#0b141b');
  ctx.beginPath();
  ctx.moveTo(tx - 7.5, baseY + (above ? 0.75 : -0.75)); ctx.lineTo(tx, tipY); ctx.lineTo(tx + 7.5, baseY + (above ? 0.75 : -0.75));
  ctx.stroke();
  box(ctx, bx + 8, by + (above ? 0 : h - 2), w - 16, 2, accent, 1);
  let x = bx + padX;
  const cy = by + (h - capH) / 2 - 1;
  for (const it of items) { it.draw(x, cy); x += it.w; }
  ctx.restore();
  ctx.letterSpacing = '0px';
}

function paintFooter(ctx: Ctx, game: Game, input: Input) {
  const y = FOOTER_Y;
  bandBackground(ctx, y, false, game.stage, furnaceHeat(game));

  // Controls: full brightness while teaching, then a quiet legend (H brings it back up).
  const age = game.time - game.hintStarted;
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - age);
  ctx.globalAlpha = lerp(0.42, 1, teach);
  const kx = 12, ky = y + 6;
  keycap(ctx, kx + 22, ky, 20, 17, input.down('up'), 'up');
  keycap(ctx, kx, ky + 19, 20, 17, input.down('left'), 'left');
  keycap(ctx, kx + 22, ky + 19, 20, 17, input.down('down'), 'down');
  keycap(ctx, kx + 44, ky + 19, 20, 17, input.down('right'), 'right');
  const legend = teach > 0 ? '#d6e5e4' : '#9fb4b8';
  say(ctx, 'MOVE', kx + 72, y + 30, 12, legend, 'left', 800, 1);
  keycap(ctx, kx + 116, y + 10, 28, 26, input.down('bomb'), LABELS.bomb, 15);
  say(ctx, 'BOMB', kx + 150, y + 30, 12, legend, 'left', 800, 1);
  ctx.globalAlpha = 1;
  if (game.remote) {
    keycap(ctx, kx + 198, y + 10, 28, 26, input.down('detonate'), LABELS.detonate, 15);
    say(ctx, 'DETONATE', kx + 232, y + 30, 11, P.pickupRemote, 'left', 800, 0.5);
  }

  // Run clock (and best, once there is one). While a result panel shows the times, the footer
  // states the outcome instead of repeating them.
  const time = game.finalTime ?? game.time;
  const tx = 318;
  if (resultPanelUp(game)) {
    const boss = game.stage === 2;
    const accent = boss ? P.gold : STAGE_ACCENT[1];
    const label = boss ? 'RUN COMPLETE' : 'FLOOR CLEARED';
    well(ctx, tx, y + 8, 190, 34, 5);
    strokeRound(ctx, tx + 0.75, y + 8.75, 188.5, 32.5, 5, `${accent}99`, 1.5);
    disc(ctx, tx + 20, y + 25, 9, INK);
    disc(ctx, tx + 20, y + 25, 7.5, accent);
    ctx.strokeStyle = '#1a1206';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(tx + 16.2, y + 25.2); ctx.lineTo(tx + 19.2, y + 28.2); ctx.lineTo(tx + 24.2, y + 21.8);
    ctx.stroke();
    say(ctx, label, tx + 107, y + 30, 14, accent, 'center', 800, 2);
  } else {
    well(ctx, tx, y + 8, 92, 34, 5);
    say(ctx, 'TIME', tx + 8, y + 21, 11, '#93abb0', 'left', 800, 1.5);
    say(ctx, formatTime(time), tx + 84, y + 38, 17, '#f2f7f4', 'right', 800, 0.5);
    if (game.bestTime !== null) {
      const bx = tx + 98;
      well(ctx, bx, y + 8, 92, 34, 5);
      crownGlyph(ctx, bx + 13, y + 17.5, P.gold);
      say(ctx, 'BEST', bx + 25, y + 21, 11, '#c9ad76', 'left', 800, 1.5);
      say(ctx, formatTime(game.bestTime), bx + 84, y + 38, 17, P.gold, 'right', 800, 0.5);
    }
  }

  // System keys, right-aligned.
  const sys: [string, string, string][] = [
    [LABELS.hint, 'HELP', '#9fb4b8'],
    [LABELS.mute, game.soundEnabled ? 'SOUND' : 'MUTED', game.soundEnabled ? '#9fb4b8' : P.alert],
    [LABELS.restart, 'RESET', '#9fb4b8'],
  ];
  let sx = C.size - 10;
  for (let i = sys.length - 1; i >= 0; i--) {
    const [key, label, color] = sys[i];
    sx -= measure(ctx, label, 11, 700, 0.5);
    say(ctx, label, sx, y + 29, 11, color, 'left', 700, 0.5);
    sx -= 22;
    keycap(ctx, sx, y + 15, 18, 18, key === LABELS.mute && !game.soundEnabled, key, 11);
    sx -= 11;
  }
}

// ---------------------------------------------------------------------------------------------
// Overlays: boss-intro shutters + title card, clear/victory panels, notices, respawn
// ---------------------------------------------------------------------------------------------

/** Boss-intro shutter height: slim enough to sit over the border wall rows only. */
const SHUTTER = 22;
/** Room under/over each shutter for the light its accent edge spills into the arena. */
const SHUTTER_SPILL = 12;

/**
 * Boss-intro shutters: slim machined bars that slide out from under the HUD and the footer (flush, no
 * gap) and cover only the arena's border wall rows. open runs 0 -> 1.
 */
function letterbox(ctx: Ctx, open: number, accent: string) {
  if (open <= 0.01) return;
  const shift = (1 - open) * (SHUTTER + SHUTTER_SPILL);
  const h = SHUTTER + SHUTTER_SPILL;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  cachedLayer(ctx, 'shutterTop', 0, ARENA_TOP, ARENA_W, h, accent,
    c => paintShutter(c, ARENA_TOP, true, accent), 0, ARENA_TOP - shift);
  cachedLayer(ctx, 'shutterBottom', 0, ARENA_BOTTOM - h, ARENA_W, h, accent,
    c => paintShutter(c, ARENA_BOTTOM - h, false, accent), 0, ARENA_BOTTOM - h + shift);
  ctx.restore();
}

function paintShutter(ctx: Ctx, y0: number, top: boolean, accent: string) {
  const y = top ? y0 : y0 + SHUTTER_SPILL;
  const inner = top ? y + SHUTTER : y;
  // Light the accent edge spills onto the arena, under a short contact shadow.
  const spillY = top ? inner : inner - SHUTTER_SPILL;
  ctx.fillStyle = vgrad(ctx, spillY, spillY + SHUTTER_SPILL, top
    ? [[0, '#000000a0'], [0.18, `${accent}38`], [1, `${accent}00`]]
    : [[0, `${accent}00`], [0.82, `${accent}38`], [1, '#000000a0']]);
  ctx.fillRect(0, spillY, ARENA_W, SHUTTER_SPILL);
  // Body: the HUD band's steel continuing into the arena, lit from the accent edge.
  ctx.fillStyle = vgrad(ctx, y, y + SHUTTER, top
    ? [[0, '#0a1218'], [0.55, '#0e1a21'], [1, '#16232b']]
    : [[0, '#16232b'], [0.45, '#0e1a21'], [1, '#0a1218']]);
  ctx.fillRect(0, y, ARENA_W, SHUTTER);
  ctx.fillStyle = vgrad(ctx, y, y + SHUTTER, top
    ? [[0, `${accent}00`], [1, `${accent}22`]]
    : [[0, `${accent}22`], [1, `${accent}00`]]);
  ctx.fillRect(0, y, ARENA_W, SHUTTER);
  // Machined grain, matching the HUD band.
  ctx.fillStyle = '#ffffff07';
  for (let gx = 3; gx < ARENA_W; gx += 6) ctx.fillRect(gx, y + 3, 1, SHUTTER - 7);
  // Accent edge: dark lip, then a bright line that peaks at the center.
  box(ctx, 0, top ? inner - 3.5 : inner, ARENA_W, 3.5, '#04080b');
  const line = ctx.createLinearGradient(0, 0, ARENA_W, 0);
  line.addColorStop(0, `${accent}66`); line.addColorStop(0.5, '#ffd2a6'); line.addColorStop(1, `${accent}66`);
  ctx.fillStyle = accent;
  ctx.fillRect(0, top ? inner - 2 : inner + 0.5, ARENA_W, 1.5);
  ctx.fillStyle = line;
  ctx.fillRect(ARENA_W * 0.2, top ? inner - 2 : inner + 0.5, ARENA_W * 0.6, 1.5);
  // Bolts and engraved cinematic captions.
  const mid = top ? y + SHUTTER / 2 - 1.5 : y + SHUTTER / 2 + 1.5;
  for (const bx of [10, ARENA_W - 10]) {
    disc(ctx, bx, mid, 2.4, '#04080b');
    disc(ctx, bx - 0.3, mid - 0.3, 1.5, '#4a5a62');
  }
  const caption = top ? ['BOSS ENCOUNTER', 'STAGE 02 / 02'] : ['ARENA SEALED', 'PRESSURE RISING'];
  for (const [i, label] of caption.entries()) {
    const tx = i === 0 ? 32 : ARENA_W - 24 - measure(ctx, label, 11, 800, 2.5);
    poly(ctx, [tx - 8, mid - 3.5, tx - 4.5, mid, tx - 8, mid + 3.5, tx - 11.5, mid], accent);
    say(ctx, label, tx, mid + 4, 11, '#d9a581', 'left', 800, 2.5);
  }
}

function bossTitleCard(ctx: Ctx, game: Game, stageAge: number) {
  const inT = span(stageAge, 0.08, 0.5);
  const outT = span(stageAge, 1.22, STAGING.bossIntro - 0.04);
  if (inT <= 0 || outT >= 1) return;
  const wipe = easeOut(inT);
  const fade = 1 - easeIn(outT);
  const cy = 452;
  const spacing = lerp(18, 4, easeOut(span(stageAge, 0.08, 0.62)));
  const shine = span(stageAge, 0.45, 1.05);
  ctx.save();
  ctx.globalAlpha = fade;
  const half = ARENA_W / 2 * wipe;
  ctx.beginPath();
  ctx.rect(MID - half, cy - 74, half * 2, 148);
  ctx.clip();
  cachedLayer(ctx, 'titleCard', 0, cy - 74, ARENA_W, 148, `${Math.round(spacing * 8)}|${Math.round(shine * 45)}`,
    c => paintTitleCard(c, cy, spacing, shine));
  ctx.restore();
  void game;
}

function paintTitleCard(ctx: Ctx, cy: number, spacing: number, shine: number) {
  ctx.fillStyle = cachedGradient(ctx, 'cardBand', () => vgrad(ctx, cy - 74, cy + 74, [
    [0, 'rgba(4,7,10,0)'], [0.22, 'rgba(4,7,10,0.66)'], [0.5, 'rgba(6,9,12,0.8)'], [0.78, 'rgba(4,7,10,0.66)'], [1, 'rgba(4,7,10,0)'],
  ]));
  ctx.fillRect(0, cy - 74, ARENA_W, 148);
  const hair = cachedGradient(ctx, 'cardHair', () => {
    const g = ctx.createLinearGradient(0, 0, ARENA_W, 0);
    g.addColorStop(0, 'rgba(255,138,60,0)'); g.addColorStop(0.5, 'rgba(255,138,60,0.9)'); g.addColorStop(1, 'rgba(255,138,60,0)');
    return g;
  });
  ctx.fillStyle = hair;
  ctx.fillRect(0, cy - 58, ARENA_W, 1.5);
  ctx.fillRect(0, cy + 57, ARENA_W, 1.5);

  // Kicker with flanking rules.
  const kicker = 'STAGE 02 · THE FURNACE';
  const kw = measure(ctx, kicker, 12, 800, 4);
  say(ctx, kicker, MID, cy - 32, 12, '#ffb07a', 'center', 800, 4);
  for (const s of [-1, 1]) {
    const x0 = MID + s * (kw / 2 + 14), x1 = MID + s * (kw / 2 + 96);
    box(ctx, Math.min(x0, x1), cy - 37, Math.abs(x1 - x0), 1.5, '#ff8a3c99');
    poly(ctx, [x0, cy - 40.5, x0 + s * 3.5, cy - 36.25, x0, cy - 32, x0 - s * 3.5, cy - 36.25], '#ff8a3c');
  }

  // The name, tracking in from wide spacing.
  const face = vgrad(ctx, cy - 30, cy + 8, [[0, '#fff8de'], [0.35, '#ffd06a'], [0.7, '#ff7a2e'], [1, '#c2321c']]);
  headline(ctx, 'THE BOILER KING', MID, cy + 8, 42, face, spacing, '#1a0804', 7);
  sweep(ctx, 'THE BOILER KING', MID, cy + 8, 42, spacing, shine, 0.7);

  // Call to action chip.
  const cta = 'BOMB THE BOSS';
  const cw = measure(ctx, cta, 12, 800, 2.5) + 50;
  const chipY = cy + 22;
  banner(ctx, MID - cw / 2, chipY, cw, 26, '#ff8a3c', 5);
  keycap(ctx, MID - cw / 2 + 8, chipY + 5, 18, 17, false, LABELS.bomb, 11);
  say(ctx, cta, MID - cw / 2 + 34, chipY + 18, 12, '#ffe6cf', 'left', 800, 2.5);
}

/** True while a clear/victory result panel is on screen (it carries the run's times). */
function resultPanelUp(game: Game) {
  if (game.clearAge < 0) return false;
  return game.stage === 2 ? game.clearAge >= STAGING.victoryBanner : game.clearAge >= 0.02;
}

type PanelSpec = {
  accent: string; kicker: string; title: string; face: (c: Ctx, y: number) => CanvasGradient; subtitle: string;
  subtitleColor: string; t: number; shine: number; sash?: number;
};
/** Compact result panel: short enough to sit in the lower arena (or under the HUD) without hiding the player. */
const PANEL_W = 520, PANEL_H = 132, PANEL_GAP = 20;
/** The player's sprite reaches this far below its center (feet, ground ring), plus breathing room. */
const PLAYER_FOOT = 40;

/**
 * Where the result panel rests: bottom-anchored in the arena by default; when the player stands in
 * the lower arena it flips to just under the HUD, so the panel never covers the player.
 */
function resultPanelPlacement(game: Game) {
  const low = ARENA_BOTTOM - PANEL_GAP - PANEL_H;
  const feet = ARENA_TOP + game.player.y + PLAYER_FOOT;
  return feet < low ? { y: low, from: 1 } : { y: ARENA_TOP + 14, from: -1 };
}

/** Clear/victory panel: slides in from its nearer edge and rests clear of the player. */
function resultPanel(
  ctx: Ctx, game: Game, spec: PanelSpec, stats: (c: Ctx, x: number, y: number, w: number) => void, statsKey: string,
) {
  if (spec.t <= 0) return;
  const w = PANEL_W, h = PANEL_H;
  const x = MID - w / 2;
  const place = resultPanelPlacement(game);
  const rest = place.y;
  const slide = (1 - easeOutBack(spec.t)) * 44 * place.from;
  const key = [
    rest, Math.round(spec.shine * 45), spec.sash === undefined ? -1 : Math.round(spec.sash * 45),
    spec.sash === undefined ? 0 : Math.floor(game.time * 15), statsKey,
  ].join('|');
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  ctx.globalAlpha = clamp01(spec.t * 3);
  cachedLayer(ctx, `panel:${spec.title}`, x - 14, rest - 12, w + 28, h + 28, key,
    c => paintPanel(c, game, spec, stats, x, rest, w, h), x - 14, rest - 12 + slide);
  ctx.restore();
}

function paintPanel(
  ctx: Ctx, game: Game, spec: PanelSpec, stats: (c: Ctx, x: number, y: number, w: number) => void,
  x: number, y: number, w: number, h: number,
) {
  // Outer glow in the accent.
  ctx.globalAlpha = 0.35;
  strokeRound(ctx, x - 3, y - 3, w + 6, h + 6, 9, spec.accent, 2);
  ctx.globalAlpha = 1;
  banner(ctx, x, y, w, h, spec.accent, 6);
  // Corner rivets.
  for (const [cx, cy] of [[x + 9, y + 11], [x + w - 9, y + 11], [x + 9, y + h - 9], [x + w - 9, y + h - 9]]) {
    disc(ctx, cx, cy, 2.2, '#04080b');
    disc(ctx, cx - 0.3, cy - 0.3, 1.4, `${spec.accent}aa`);
  }
  // Kicker flanked by sparkles.
  const kw = measure(ctx, spec.kicker, 11, 800, 5);
  say(ctx, spec.kicker, MID, y + 21, 11, spec.accent, 'center', 800, 5);
  sparkle(ctx, MID - kw / 2 - 14, y + 17, 4.5, spec.accent);
  sparkle(ctx, MID + kw / 2 + 14, y + 17, 4.5, spec.accent);
  // Title.
  const ty = y + 52;
  headline(ctx, spec.title, MID, ty, 29, spec.face(ctx, ty), 2, '#05090c', 5.5);
  sweep(ctx, spec.title, MID, ty, 29, 2, spec.shine, 0.75);
  // Subtitle with rules.
  const sw = measure(ctx, spec.subtitle, 11, 800, 4);
  say(ctx, spec.subtitle, MID, y + 72, 11, spec.subtitleColor, 'center', 800, 4);
  for (const s of [-1, 1]) box(ctx, MID + s * (sw / 2 + 12) - (s < 0 ? 60 : 0), y + 67.5, 60, 1.5, `${spec.accent}66`);
  stats(ctx, x, y + 84, w);
  if (spec.sash !== undefined) cornerSash(ctx, x, y, w, h, spec.sash, game.time);
}

/** NEW BEST: a gold sash across the panel's top-right corner. */
function cornerSash(ctx: Ctx, x: number, y: number, w: number, h: number, pop: number, time: number) {
  if (pop <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.clip();
  ctx.translate(x + w, y);
  ctx.rotate(Math.PI / 4);
  const d = 35 + (1 - easeOutBack(pop)) * -28;
  ctx.globalAlpha *= clamp01(pop * 3);
  box(ctx, -90, d - 11, 180, 22, '#00000080');
  box(ctx, -90, d - 10, 180, 20, vgrad(ctx, d - 10, d + 10, [[0, '#fff3c4'], [0.45, '#ffd27d'], [1, '#d38f2c']]));
  box(ctx, -90, d - 10, 180, 1.5, '#fffbe8');
  box(ctx, -90, d + 8.5, 180, 1.5, '#7a4a12');
  say(ctx, 'NEW BEST', 0, d + 4, 11, '#3a2306', 'center', 800, 1);
  sweep(ctx, 'NEW BEST', 0, d + 4, 11, 1, (time * 0.7) % 1.6, 0.8);
  ctx.restore();
  const tw = time * 5;
  sparkle(ctx, x + w - 58, y + 10, 3.6 + Math.sin(tw) * 1.2, '#fff6cf');
  sparkle(ctx, x + w - 10, y + 60, 3 + Math.cos(tw * 1.3) * 1.1, '#fff6cf');
}

/** One-row readout: caption left, value right, both comfortably above the minimum type size. */
function statWell(ctx: Ctx, x: number, y: number, w: number, label: string, value: string, color: string, labelColor: string) {
  well(ctx, x, y, w, 34, 5);
  say(ctx, label, x + 11, y + 21.5, 11, labelColor, 'left', 800, 1.5);
  say(ctx, value, x + w - 11, y + 24.5, 19, color, 'right', 800, 0.5);
}

function noticeColor(notice: string) {
  if (notice.startsWith('RIVAL A')) return P.rivalA;
  if (notice.startsWith('RIVAL B')) return P.rivalB;
  if (notice.startsWith('BOMB CAPACITY')) return P.pickupBomb;
  if (notice.startsWith('FLAME')) return P.pickupFire;
  if (notice.startsWith('SPEED')) return P.pickupSpeed;
  if (notice.startsWith('LIFE')) return P.pickupHeart;
  if (notice.startsWith('REMOTE')) return P.pickupRemote;
  if (notice.includes('BOSS')) return STAGE_ACCENT[2];
  return P.notice;
}

/** A tab that drops out from under the HUD band; never over the arena's bottom wall. */
function hudTab(ctx: Ctx, label: string, accent: string, drop: number, alpha: number, progress = -1, textColor = '#eef6f2') {
  if (alpha <= 0 || drop <= 0) return;
  const tw = measure(ctx, label, 12, 800, 1.5);
  const w = tw + 36, h = progress >= 0 ? 32 : 28;
  const x = MID - w / 2;
  const y = ARENA_TOP - h + h * easeOut(drop);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  ctx.globalAlpha = alpha;
  banner(ctx, x, y, w, h, accent, [0, 0, 6, 6]);
  sparkle(ctx, x + 12, y + 16, 4, accent);
  say(ctx, label, x + 22, y + 19.5, 12, textColor, 'left', 800, 1.5);
  if (progress >= 0) {
    box(ctx, x + 10, y + h - 7, w - 20, 3, '#1b2830', 1.5);
    box(ctx, x + 10, y + h - 7, (w - 20) * clamp01(progress), 3, accent, 1.5);
  }
  ctx.restore();
}

export function drawOverlays(ctx: Ctx, game: Game, suspended: boolean) {
  ctx.save();
  const stageAge = game.time - game.stageStartedAt;
  const introLive = game.stage === 2 && !!game.boss && game.clearAge < 0 && stageAge < STAGING.bossIntro;

  // Boss intro: letterbox + title card.
  if (introLive) {
    const open = easeOut(span(stageAge, 0, 0.3)) * (1 - easeIn(span(stageAge, 1.28, STAGING.bossIntro)));
    letterbox(ctx, open, STAGE_ACCENT[2]);
    bossTitleCard(ctx, game, stageAge);
  }

  if (game.clearAge >= 0) {
    if (game.stage === 2) {
      // The death sequence plays full-frame (no letterbox); then the victory panel clear of the player.
      const t = span(game.clearAge, STAGING.victoryBanner, STAGING.victoryBanner + 0.24);
      const runTime = game.finalTime ?? game.time;
      const best = game.bestTime ?? runTime;
      const left = clamp01((game.clearAge - STAGING.victoryBanner) / (STAGING.victoryHold - STAGING.victoryBanner));
      resultPanel(ctx, game, {
        accent: P.gold,
        kicker: 'VICTORY',
        title: 'BOILER KING DEFEATED',
        face: (c, y) => vgrad(c, y - 26, y + 4, [[0, '#fffbe8'], [0.4, '#ffe08a'], [0.75, '#f0a43a'], [1, '#b8661c']]),
        subtitle: 'FURNACE COOLED',
        subtitleColor: '#ffe0b2',
        t,
        shine: span(game.clearAge, STAGING.victoryBanner + 0.12, STAGING.victoryBanner + 0.75),
        sash: game.newBest ? span(game.clearAge, STAGING.victoryBanner + 0.08, STAGING.victoryBanner + 0.3) : undefined,
      }, (c, x, y, w) => {
        statWell(c, x + 20, y, 170, 'RUN TIME', formatTime(runTime), '#f4f8f5', '#9bb2b7');
        statWell(c, x + 198, y, 170, 'BEST', formatTime(best), P.gold, '#c9ad76');
        if (game.newBest) strokeRound(c, x + 198.5, y + 0.5, 169, 33, 5, P.gold, 1.5);
        // Next run countdown with the instant-restart key.
        const kx = x + 382;
        keycap(c, kx, y + 1, 22, 20, false, LABELS.restart, 12);
        say(c, 'NEW RUN', kx + 30, y + 15.5, 11, '#c6d6d8', 'left', 800, 1.5);
        box(c, kx, y + 28, w - (kx - x) - 20, 4, '#1b2830', 2);
        box(c, kx, y + 28, (w - (kx - x) - 20) * left, 4, P.gold, 2);
      }, `${formatTime(runTime)}|${formatTime(best)}|${game.newBest}|${Math.round(left * 120)}`);
    } else {
      const t = span(game.clearAge, 0.02, 0.26);
      const go = clamp01(game.clearAge / 1.1);
      resultPanel(ctx, game, {
        accent: STAGE_ACCENT[1],
        kicker: 'STAGE 01 COMPLETE',
        title: 'ARENA CLEAR',
        face: (c, y) => vgrad(c, y - 26, y + 4, [[0, '#ffffff'], [0.45, '#c9fbf0'], [1, '#5fd4c8']]),
        subtitle: 'THE BOILER KING AWAITS',
        subtitleColor: '#ffb07a',
        t,
        shine: span(game.clearAge, 0.15, 0.8),
      }, (c, x, y, w) => {
        statWell(c, x + 20, y, 170, 'TIME', formatTime(game.time), '#f4f8f5', '#9bb2b7');
        const kx = x + 210;
        say(c, 'NEXT · THE FURNACE', kx, y + 15.5, 11, '#ffb07a', 'left', 800, 1.5);
        box(c, kx, y + 26, w - (kx - x) - 20, 4, '#1b2830', 2);
        box(c, kx, y + 26, (w - (kx - x) - 20) * go, 4, '#ff8a3c', 2);
      }, `${formatTime(game.time)}|${Math.round(go * 120)}`);
    }
  } else if (game.dead) {
    const out = game.lives === 0;
    const k = clamp01(game.deathAge / C.respawnDelay);
    const pulse = out && Math.sin(game.time * 22) > 0;
    hudTab(ctx, out ? 'OUT OF LIVES · NEW RUN' : 'RESPAWNING', out ? X_RED : P.alert, span(game.deathAge, 0, 0.12), 1, k, out ? (pulse ? '#ffffff' : '#ffb4a8') : '#ffe6c8');
  } else if (game.time < game.noticeUntil && game.notice && !introLive) {
    const duration = game.notice === 'BOMB THE BOSS' ? 3 : 2;
    let start = game.noticeUntil - duration;
    if (game.stage === 2 && game.notice === 'BOMB THE BOSS') start = Math.max(start, game.stageStartedAt + STAGING.bossIntro);
    const drop = span(game.time - start, 0, 0.2);
    const fade = clamp01((game.noticeUntil - game.time) / 0.3);
    hudTab(ctx, game.notice, noticeColor(game.notice), drop, fade);
  }

  if (suspended) {
    ctx.fillStyle = '#060b10b8';
    ctx.fillRect(0, ARENA_TOP, ARENA_W, ARENA_H);
    const cy = ARENA_TOP + ARENA_H / 2;
    banner(ctx, MID - 160, cy - 44, 320, 88, P.notice, 6);
    headline(ctx, 'PAUSED', MID, cy + 2, 28, '#eef6f2', 4, '#05090c', 5);
    say(ctx, 'CLICK TO RETURN TO THE ARENA', MID, cy + 28, 11, '#a9bfc3', 'center', 700, 1.5);
  }
  ctx.restore();
  ctx.letterSpacing = '0px';
}
