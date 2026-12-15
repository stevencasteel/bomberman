import {
  CONFIG as C, DIRECTIONS, PALETTE as P, OWNER_COLORS, STAGING, type Direction,
} from '../config';
import type { Bomb, Game, Pickup } from '../game';
import type { Minion } from '../ai';
import { RIVAL, occupied, type Rival } from '../rivals';
import { BOSS, type Boss } from '../boss';
import { clearCircle, overlapsTile } from '../collision';
import { type Ctx, TAU, T, oval, text, lerp, clamp01, rgb } from './draw';

// ---------------------------------------------------------------------------------------------
// Ink-and-fill painting kit. Every character part is a path stroked with a 2px near-black outline
// (drawn at double width under the fill) so silhouettes read on any floor, in any flame.
// ---------------------------------------------------------------------------------------------

const INK = '#0a0d12';
/** Boss danger language: one hot red, never used by stage decoration. */
const HOT = '#ff3b4e';
const HOT_PALE = '#ffe2e5';

let inkColor = INK;
let inkBoost = 0;
let tintColor: string | null = null;
/** True while rasterizing a cached sprite: live-only parts (light, flames) are skipped. */
let baking = false;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function circ(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
}
function ell(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
}
function pts(ctx: Ctx, p: readonly number[]) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.closePath();
}
/** Outline the current path in ink, then fill it (or the active tint). */
function inked(ctx: Ctx, fill: string | CanvasGradient, w = 2) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = w * 2 + inkBoost;
  ctx.stroke();
  ctx.fillStyle = tintColor ?? fill;
  ctx.fill();
}
/** Fill the current path regardless of tint (identity details that must survive a hit flash). */
function solid(ctx: Ctx, fill: string) {
  ctx.fillStyle = fill;
  ctx.fill();
}
/** Fill the current path without an outline (details); skipped under a tint so flashes stay solid. */
function flat(ctx: Ctx, fill: string | CanvasGradient) {
  if (tintColor) return;
  ctx.fillStyle = fill;
  ctx.fill();
}
function strokeInk(ctx: Ctx, color: string, w: number, under = 2) {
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
function mix(a: string, b: string, t: number): string {
  const x = hexNum(a), y = hexNum(b), k = clamp01(t);
  const r = Math.round(lerp((x >> 16) & 255, (y >> 16) & 255, k));
  const g = Math.round(lerp((x >> 8) & 255, (y >> 8) & 255, k));
  const bl = Math.round(lerp(x & 255, y & 255, k));
  return `rgb(${r},${g},${bl})`;
}
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Cached additive light sprites (no per-frame gradients).
const glowSprites = new Map<string, HTMLCanvasElement>();
function glowSprite(hex: string) {
  let c = glowSprites.get(hex);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    const v = rgb(hex);
    grad.addColorStop(0, `rgba(${v},1)`);
    grad.addColorStop(0.3, `rgba(${v},0.5)`);
    grad.addColorStop(1, `rgba(${v},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowSprites.set(hex, c);
  }
  return c;
}
function bloom(ctx: Ctx, x: number, y: number, r: number, hex: string, a: number) {
  if (a <= 0.004 || r <= 0 || tintColor || baking) return;
  const op = ctx.globalCompositeOperation, alpha = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.min(1, a) * alpha;
  ctx.drawImage(glowSprite(hex), x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = alpha;
}
/** Run `draw` mirrored horizontally around x (profile views are authored facing right). */
function mirrored(ctx: Ctx, x: number, flip: boolean, draw: () => void) {
  if (!flip) { draw(); return; }
  ctx.save();
  ctx.translate(x * 2, 0);
  ctx.scale(-1, 1);
  draw();
  ctx.restore();
}

// Static character parts are rasterized once per device scale into offscreen sprites; per-frame
// work is then a transformed drawImage (the software rasterizer chokes on hundreds of inked paths).
type Sprite = { canvas: HTMLCanvasElement; x0: number; y0: number; w: number; h: number };
const sprites = new Map<string, Sprite>();
const bossSprites = new Map<string, Sprite>();
/** Effective device pixels per world unit for the current transform, quantized to quarter steps. */
function deviceScale(ctx: Ctx, extra = 1) {
  const m = ctx.getTransform();
  return Math.min(4, Math.max(1, Math.ceil(Math.hypot(m.a, m.b) * extra * 4) / 4));
}
function sprite(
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
    const ink = inkColor, tint = tintColor, boost = inkBoost;
    inkColor = INK; tintColor = null; inkBoost = 0; baking = true;
    draw(c);
    inkColor = ink; tintColor = tint; inkBoost = boost; baking = false;
    spr = { canvas, x0, y0, w, h };
    store.set(k, spr);
  }
  return spr;
}
/** Draw a sprite with its local origin at (x, y) in the current transform. */
function blit(ctx: Ctx, spr: Sprite, x: number, y: number) {
  ctx.drawImage(spr.canvas, x + spr.x0, y + spr.y0, spr.w, spr.h);
}

// ---------------------------------------------------------------------------------------------
// Pickups
// ---------------------------------------------------------------------------------------------

export const PICKUP_COLORS: Record<Pickup['kind'], string> = {
  bomb: P.pickupBomb, fire: P.pickupFire, speed: P.pickupSpeed, heart: P.pickupHeart, remote: P.pickupRemote,
};

export function drawPickup(ctx: Ctx, game: Game, pickup: Pickup) {
  const age = game.time - (pickup.revealedAt ?? 0);
  const pop = age < 0.32 ? 1 + Math.sin(clamp01(age / 0.32) * Math.PI) * 0.28 : 1;
  const bob = Math.sin(game.time * 3.2 + pickup.col) * 1.8;
  const px = (pickup.col + 0.5) * T, cy = (pickup.row + 0.5) * T, py = cy - 2 + bob;
  const color = PICKUP_COLORS[pickup.kind];
  oval(ctx, px, cy + 17, 14 - bob * 0.5, 4.5, P.shadow);
  bloom(ctx, px, py, 34, color, 0.28);
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(pop, pop);
  // Badge: thick colored rim, dark well, bright icon.
  blit(ctx, sprite(`pickup-${pickup.kind}`, deviceScale(ctx), -21, -21, 42, 42, c => {
    rr(c, -18, -18, 36, 36, 9);
    inked(c, color, 2);
    rr(c, -13.5, -13.5, 27, 27, 6);
    flat(c, '#0e1a22');
    rr(c, -13.5, -13.5, 27, 12, [6, 6, 2, 2]);
    flat(c, `rgba(${rgb(color)},0.2)`);
    rr(c, -14, -16.5, 28, 2.6, 1.3);
    flat(c, 'rgba(255,255,255,0.55)');
    for (const [sx, sy] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
      circ(c, sx, sy, 1.4);
      flat(c, 'rgba(10,13,18,0.55)');
    }
    drawPickupIcon(c, pickup.kind, 0, 0.5, color, 0.95);
  }), 0, 0);
  // Glint sweep.
  const sweep = ((game.time + pickup.col * 0.37) % 2.4) / 0.5;
  if (sweep < 1) {
    ctx.save();
    rr(ctx, -18, -18, 36, 36, 9);
    ctx.clip();
    ctx.globalAlpha = 0.45 * Math.sin(sweep * Math.PI);
    ctx.fillStyle = '#ffffff';
    const sx = lerp(-34, 34, sweep);
    ctx.beginPath();
    ctx.moveTo(sx - 6, -20); ctx.lineTo(sx + 4, -20); ctx.lineTo(sx - 8, 20); ctx.lineTo(sx - 18, 20);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawPickupIcon(ctx: Ctx, kind: Pickup['kind'], px: number, py: number, color: string, scale: number) {
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (kind === 'bomb') {
    ctx.beginPath();
    ctx.moveTo(4, -6);
    ctx.quadraticCurveTo(7, -11, 10, -11);
    strokeInk(ctx, P.fuseCord, 2, 1.3);
    rr(ctx, 1, -9, 6, 5, 1.5);
    inked(ctx, '#8aa0a8', 1.3);
    circ(ctx, -1, 2, 8.5);
    inked(ctx, color, 1.4);
    circ(ctx, -1, 2, 8.5);
    ctx.save(); ctx.clip();
    rr(ctx, -10, 4, 20, 3, 0); flat(ctx, 'rgba(10,13,18,0.35)');
    ctx.restore();
    ell(ctx, -4, -1.5, 2.6, 1.8, -0.6); flat(ctx, '#ffffffcc');
    circ(ctx, 10.5, -11.5, 2.4); flat(ctx, P.spark);
  } else if (kind === 'fire') {
    ctx.beginPath();
    ctx.moveTo(0, -12.5);
    ctx.quadraticCurveTo(4, -6, 8.5, -3);
    ctx.quadraticCurveTo(11, 4, 6, 9);
    ctx.quadraticCurveTo(0, 13, -6, 9);
    ctx.quadraticCurveTo(-11, 4, -8, -2);
    ctx.quadraticCurveTo(-6, 1, -4, 1);
    ctx.quadraticCurveTo(-6, -7, 0, -12.5);
    ctx.closePath();
    inked(ctx, color, 1.4);
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(5, 3, 3.5, 7);
    ctx.quadraticCurveTo(0, 10, -3.5, 7);
    ctx.quadraticCurveTo(-5, 3, 0, -2);
    flat(ctx, P.flameCore);
  } else if (kind === 'speed') {
    for (const off of [-5, 4]) {
      ctx.beginPath();
      ctx.moveTo(off - 4.5, -8.5);
      ctx.lineTo(off + 4, 0);
      ctx.lineTo(off - 4.5, 8.5);
      strokeInk(ctx, color, 4, 1.4);
    }
  } else if (kind === 'heart') {
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.bezierCurveTo(-15, -1, -8.5, -14, 0, -5.5);
    ctx.bezierCurveTo(8.5, -14, 15, -1, 0, 10);
    ctx.closePath();
    inked(ctx, color, 1.4);
    ell(ctx, -5, -4, 2.4, 1.7, -0.5); flat(ctx, '#ffffffbb');
  } else {
    ctx.beginPath();
    ctx.moveTo(3, -4); ctx.lineTo(3, -11);
    strokeInk(ctx, color, 2, 1.3);
    rr(ctx, -7, -5, 14, 16, 3.5);
    inked(ctx, color, 1.4);
    circ(ctx, 0, 1.5, 3); flat(ctx, '#112835');
    rr(ctx, -3.5, 6.5, 7, 2, 1); flat(ctx, '#112835');
    circ(ctx, 3, -12, 2.6); inked(ctx, P.spark, 1);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Actors (depth sorted by feet position)
// ---------------------------------------------------------------------------------------------

export function drawActors(ctx: Ctx, game: Game, alpha: number) {
  const list: { y: number; draw: () => void }[] = [];
  for (const bomb of game.bombs) {
    const p = game.bombPosition(bomb);
    list.push({ y: p.y, draw: () => drawBomb(ctx, game, bomb, p.x, p.y) });
  }
  for (const m of game.minions) {
    if (m.dead && m.deathAge >= 0.42) continue;
    const x = lerp(m.previousX, m.x, alpha), y = lerp(m.previousY, m.y, alpha);
    list.push({ y: y + 1, draw: () => drawMinion(ctx, game, m, x, y) });
  }
  for (const r of game.rivals) {
    if (r.hp <= 0 && r.deathAge >= 0.5) continue;
    const x = lerp(r.previousX, r.x, alpha), y = lerp(r.previousY, r.y, alpha);
    list.push({ y: y + 2, draw: () => drawRival(ctx, game, r, x, y) });
  }
  const p = game.player;
  const px = lerp(p.previousX, p.x, alpha), py = lerp(p.previousY, p.y, alpha);
  list.push({ y: py + 3, draw: () => drawPlayer(ctx, game, px, py) });
  if (game.boss) {
    const b = game.boss;
    const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
    list.push({ y: by + 6, draw: () => drawBoss(ctx, game, b, bx, by) });
  }
  list.sort((a, b) => a.y - b.y);
  for (const item of list) item.draw();
  inkColor = INK;
  inkBoost = 0;
  tintColor = null;
}

// ---------------------------------------------------------------------------------------------
// Bombs
// ---------------------------------------------------------------------------------------------

/** Cached bomb body (cap, cord, shell, band) centered at (bx, by), scaled to radius R. */
function drawBombShell(ctx: Ctx, bx: number, by: number, R: number, owner: string, heat: number) {
  const hq = Math.round(clamp01(heat) * 8) / 8;
  const spr = sprite(`shell-${owner}-${hq}`, deviceScale(ctx, 1.1), -19, -30, 38, 50, c => {
    rr(c, 2, -19, 8, 6, 2);
    inked(c, '#8b9aa0', 1.5);
    c.beginPath();
    c.moveTo(6, -18);
    c.quadraticCurveTo(8, -25, 13, -25);
    strokeInk(c, P.fuseCord, 2.4, 1.4);
    drawBombShellRaw(c, 0, 0, 15, owner, hq);
  });
  const k = R / 15;
  ctx.save();
  ctx.translate(bx, by);
  ctx.scale(k, k);
  blit(ctx, spr, 0, 0);
  ctx.restore();
}

/** Shell + owner band + rim light, centered at (bx, by). `heat` 0..1 turns the shell red-hot. */
function drawBombShellRaw(ctx: Ctx, bx: number, by: number, R: number, owner: string, heat: number) {
  const g = ctx.createRadialGradient(bx - R * 0.35, by - R * 0.4, 1, bx, by, R);
  g.addColorStop(0, mix('#6f899a', '#ffd08a', heat));
  g.addColorStop(0.5, mix('#30434f', '#e0452e', heat));
  g.addColorStop(1, mix('#151f27', '#6e1410', heat));
  circ(ctx, bx, by, R);
  inked(ctx, g, 2);
  // Owner band wrapped around the shell (curves with the sphere).
  ctx.save();
  circ(ctx, bx, by, R);
  ctx.clip();
  const o = by - R * 0.02, th = R * 0.36, ry = R * 0.34;
  ctx.beginPath();
  ctx.ellipse(bx, o, R + 2, ry, 0, 0, Math.PI);
  ctx.ellipse(bx, o + th, R + 2, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fillStyle = owner;
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,13,18,0.8)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(bx, o + th * 0.35, R + 2, ry, 0, Math.PI * 0.62, Math.PI * 0.82);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
  // Rim light so the shell reads on dark floors.
  ctx.lineCap = 'round';
  ctx.strokeStyle = heat > 0.5 ? '#ffe7b8' : '#cfe6f2';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(bx, by, R - 1.6, Math.PI * 0.98, Math.PI * 1.62);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${rgb(owner)},0.9)`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(bx, by, R - 1.6, Math.PI * 0.08, Math.PI * 0.55);
  ctx.stroke();
  ell(ctx, bx - R * 0.38, by - R * 0.42, R * 0.2, R * 0.12, -0.7);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fill();
}

function drawBomb(ctx: Ctx, game: Game, bomb: Bomb, bx: number, by: number) {
  const placement = Math.max(0, 1 - (game.time - (bomb.placedAt ?? -10)) / 0.14);
  const timed = Number.isFinite(bomb.fuse);
  const urgent = timed && (bomb.chained || bomb.fuse < 0.7);
  const total = bomb.initialFuse ?? C.bombFuse;
  const progress = timed ? clamp01(bomb.fuse / total) : 1;
  const owner = OWNER_COLORS[bomb.owner] ?? P.bossFurnace;
  const throb = urgent ? 1 + 0.09 * Math.abs(Math.sin(game.time * 24)) : 1 + 0.025 * Math.sin(game.time * 7 + bomb.id);
  const R = 15 * (1 - placement * 0.25) * throb;
  const heat = urgent ? 0.55 + 0.45 * Math.abs(Math.sin(game.time * 24)) : timed ? (1 - progress) * 0.28 : 0;
  const cy = by + 1;

  oval(ctx, bx, by + 15, 16, 5, P.shadow);
  if (urgent) bloom(ctx, bx, cy, 40, '#ff5a2a', 0.5);
  // Fuse ring: dark track + remaining time in the owner's color.
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(8,12,16,0.82)';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.arc(bx, cy, 21.5, 0, TAU);
  ctx.stroke();
  if (timed) {
    const hot = urgent && Math.sin(game.time * 30) > 0;
    ctx.strokeStyle = urgent ? (hot ? '#fff3b0' : '#ff5a3c') : owner;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.arc(bx, cy, 21.5, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
    ctx.stroke();
    // Tick at the leading end of the arc.
    const a = -Math.PI / 2 + TAU * progress;
    circ(ctx, bx + Math.cos(a) * 21.5, cy + Math.sin(a) * 21.5, 2.6);
    ctx.fillStyle = urgent ? '#fff3b0' : '#ffffff';
    ctx.fill();
  } else {
    ctx.strokeStyle = P.remote;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4.2]);
    ctx.lineDashOffset = -game.time * 14;
    ctx.beginPath();
    ctx.arc(bx, cy, 21.5, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  drawBombShell(ctx, bx, cy, R, owner, heat);
  if (timed) {
    const flick = 0.75 + 0.35 * Math.abs(Math.sin(game.time * 53 + bomb.id));
    const sr = (urgent ? 4.6 : 3) * flick;
    const sx = bx + 13 * R / 15, sy = cy - 25 * R / 15;
    bloom(ctx, sx, sy, urgent ? 20 : 13, '#ffcf6a', urgent ? 0.9 : 0.6);
    ctx.strokeStyle = P.spark;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 4 + game.time * 9;
      ctx.moveTo(sx + Math.cos(a) * sr * 0.6, sy + Math.sin(a) * sr * 0.6);
      ctx.lineTo(sx + Math.cos(a) * sr * 1.9, sy + Math.sin(a) * sr * 1.9);
      ctx.moveTo(sx - Math.cos(a) * sr * 0.6, sy - Math.sin(a) * sr * 0.6);
      ctx.lineTo(sx - Math.cos(a) * sr * 1.9, sy - Math.sin(a) * sr * 1.9);
    }
    ctx.stroke();
    circ(ctx, sx, sy, sr);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  if (bomb.remote) {
    ctx.beginPath();
    ctx.moveTo(bx - 3, cy - R + 2);
    ctx.lineTo(bx - 3, cy - R - 10);
    strokeInk(ctx, '#9fb2b8', 2, 1.2);
    const on = Math.sin(game.time * 6) > 0;
    circ(ctx, bx - 3, cy - R - 12, 3.4);
    inked(ctx, on ? P.remote : '#2f6150', 1.2);
    if (on) bloom(ctx, bx - 3, cy - R - 12, 12, P.remote, 0.6);
  }
}

// ---------------------------------------------------------------------------------------------
// Minions: valve-imps (warm coral / magenta soot gremlins with a brass valve wheel)
// ---------------------------------------------------------------------------------------------

export const MINION_COLORS = ['#ff5470', '#ff4fb4'] as const;
const MINION_DARK = ['#b02643', '#a3226f'] as const;

function drawMinion(ctx: Ctx, game: Game, m: Minion, mx: number, my: number) {
  const body = MINION_COLORS[m.id % 2], dark = MINION_DARK[m.id % 2];
  if (m.dead) {
    const t = m.deathAge;
    if (t < 0.07) {
      // Squashed flat with a hot rim, then it pops.
      const k = t / 0.07;
      rr(ctx, mx - 15 - k * 4, my - 6 + k * 8, 30 + k * 8, Math.max(3, 18 * (1 - k)), 6);
      inked(ctx, body, 2);
      return;
    }
    const u = (t - 0.07) / 0.35;
    ctx.save();
    ctx.globalAlpha = clamp01(1 - u);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + m.id;
      const d = u * (60 + (i % 3) * 22);
      const x = mx + Math.cos(a) * d, y = my + Math.sin(a) * d - Math.sin(u * Math.PI) * 14;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(u * 7 * (i % 2 ? 1 : -1));
      rr(ctx, -4, -3, 8, 6, 2);
      inked(ctx, i % 3 === 0 ? dark : body, 1.4);
      ctx.restore();
    }
    // The valve wheel spins off upward.
    const wy = my - 20 - u * 46 + u * u * 40;
    ctx.save();
    ctx.translate(mx + u * 18, wy);
    ctx.rotate(u * 14);
    drawValveWheel(ctx, 0, 0, 5);
    ctx.restore();
    ctx.restore();
    return;
  }
  const hop = Math.abs(Math.sin(game.time * 9 + m.id * 1.3));
  const bob = -hop * 4;
  const sq = 1 + (1 - hop) * 0.1;
  const step = Math.sin(game.time * 18 + m.id) * 2;
  const scale = deviceScale(ctx, 1.1);
  oval(ctx, mx, my + 12, 14 - hop * 3, 4.5, P.shadow);
  // Feet stay planted while the body hops.
  const feet = sprite('minion-foot', scale, -5, -4, 10, 8, c => { rr(c, -4, -3, 8, 6, [2, 2, 3, 3]); inked(c, '#2a1620', 1.6); });
  blit(ctx, feet, mx - 6, my + 10 + step * 0.4);
  blit(ctx, feet, mx + 6, my + 10 - step * 0.4);
  // Body (cached), squashed around its base.
  ctx.save();
  ctx.translate(mx, my + 10 + bob * 0.6);
  ctx.scale(sq, 1 / Math.sqrt(sq));
  blit(ctx, sprite(`minion-${m.id % 2}`, scale, -21, -31, 42, 35, c => drawMinionBody(c, body, dark)), 0, 0);
  // One big eye that tracks the player.
  const dx = game.player.x - mx, dy = game.player.y - my, d = Math.max(1, Math.hypot(dx, dy));
  const ex = (dx / d) * 2.4, ey = -15 + (dy / d) * 2.4;
  circ(ctx, ex, ey, 3.4);
  ctx.fillStyle = '#1a0a10';
  ctx.fill();
  circ(ctx, ex - 1.2, ey - 1.3, 1.1);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  // Spinning valve-wheel crest.
  ctx.translate(0, -31);
  ctx.rotate(game.time * 4 + m.id);
  blit(ctx, sprite('valve-wheel', scale, -8, -8, 16, 16, c => drawValveWheel(c, 0, 0, 5.4)), 0, 0);
  ctx.restore();
}

/** Valve-imp body with origin at the bottom center of the body; the pupil and wheel are drawn live. */
function drawMinionBody(c: Ctx, body: string, dark: string) {
  circ(c, -14, -9, 4); inked(c, dark, 1.6);
  circ(c, 14, -9, 4); inked(c, dark, 1.6);
  rr(c, -1.8, -30, 3.6, 8, 1); inked(c, '#3b4148', 1.3);
  rr(c, -14, -25, 28, 25, [13, 13, 10, 10]);
  inked(c, body, 2);
  rr(c, -12, -7, 24, 6, [2, 2, 8, 8]);
  flat(c, dark);
  rr(c, -8, -23, 7, 3, 1.5);
  flat(c, 'rgba(255,255,255,0.4)');
  // Soot mouth with fangs.
  rr(c, -6, -7, 12, 5, 2.5);
  flat(c, '#2a0d14');
  pts(c, [-4.5, -7, -2.5, -4, -0.5, -7]); flat(c, '#ffeccc');
  pts(c, [0.5, -7, 2.5, -4, 4.5, -7]); flat(c, '#ffeccc');
  // Eye white and angry brow.
  circ(c, 0, -15, 7.2);
  inked(c, '#fff4cf', 1.6);
  pts(c, [-8, -24, 8, -24, 6, -21, 0, -22.2, -6, -21]);
  inked(c, dark, 1);
}

function drawValveWheel(ctx: Ctx, x: number, y: number, r: number) {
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

// ---------------------------------------------------------------------------------------------
// The Stoker (player): copper boiler head, one cyan porthole lens, pilot-light chimney, teal overalls
// ---------------------------------------------------------------------------------------------

const STOKER = {
  copper: '#c9773a', copperDark: '#8e4a24', copperLight: '#f4bf86', brass: '#ffcc66', brassDark: '#c98a2e',
  teal: '#22aba1', tealDark: '#147570', belt: '#0d3438', boot: '#262b33', bootLight: '#4a525e', glove: '#454f5a',
  iron: '#3c434c', ironLight: '#66717c',
  lensRim: '#0a5a73', lens: '#2fd8f5', lensHi: '#aaf8ff',
} as const;

type Pose = { bob: number; stride: number; reach: number; time: number; moving: boolean; cheer: number };

/** Pilot-light flame with a blue core, flickering from game time. `size` > 1 roars (victory). */
function drawPilot(ctx: Ctx, x: number, y: number, t: number, lean: number, size = 1) {
  if (baking) return;
  const f = 0.86 + 0.14 * Math.sin(t * 31) + 0.07 * Math.sin(t * 17 + 1);
  const h = 10 * f * size, sway = Math.sin(t * 9) * 1.3 * size + lean;
  bloom(ctx, x, y - h * 0.4, 14 * size, '#ffa040', 0.45 + 0.2 * (size - 1));
  ctx.beginPath();
  ctx.moveTo(x - 3.6, y);
  ctx.quadraticCurveTo(x - 4.2, y - h * 0.55, x + sway, y - h);
  ctx.quadraticCurveTo(x + 4.2, y - h * 0.55, x + 3.6, y);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#3a1406';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#ff9535';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 2.3, y);
  ctx.quadraticCurveTo(x - 2.6, y - h * 0.4, x + sway * 0.7, y - h * 0.7);
  ctx.quadraticCurveTo(x + 2.6, y - h * 0.4, x + 2.3, y);
  ctx.closePath();
  ctx.fillStyle = '#ffe682';
  ctx.fill();
  ell(ctx, x, y - 1.6, 2.1, 2.8);
  ctx.fillStyle = '#3d8bff';
  ctx.fill();
  ell(ctx, x, y - 1.2, 1, 1.4);
  ctx.fillStyle = '#b8e2ff';
  ctx.fill();
}

function drawStokerBoots(ctx: Ctx, x: number, y: number, stride: number, profile: boolean) {
  const S = STOKER;
  if (profile) {
    const sx = stride * 4;
    rr(ctx, x - 8 - sx, y + 5, 13, 8.5, [3, 5, 4, 3]);
    inked(ctx, '#1d2127');
    rr(ctx, x - 5 + sx, y + 5 - Math.max(0, stride) * 2, 14, 8.5, [3, 5, 4, 3]);
    inked(ctx, S.boot);
    rr(ctx, x - 2 + sx, y + 6 - Math.max(0, stride) * 2, 8, 2.2, 1.1);
    flat(ctx, S.bootLight);
    return;
  }
  const l = Math.max(0, stride) * 3, r = Math.max(0, -stride) * 3;
  rr(ctx, x - 12.5, y + 5 - l, 11, 9, [3, 3, 4, 4]);
  inked(ctx, S.boot);
  rr(ctx, x + 1.5, y + 5 - r, 11, 9, [3, 3, 4, 4]);
  inked(ctx, S.boot);
  rr(ctx, x - 10.5, y + 6 - l, 7, 2.2, 1.1);
  flat(ctx, S.bootLight);
  rr(ctx, x + 3.5, y + 6 - r, 7, 2.2, 1.1);
  flat(ctx, S.bootLight);
}

function drawStokerTorso(ctx: Ctx, x: number, hy: number, w: number) {
  const S = STOKER;
  rr(ctx, x - w / 2, hy - 8, w, 17, [6, 6, 7, 7]);
  inked(ctx, S.teal);
  rr(ctx, x - w / 2 + 1, hy + 3, w - 2, 5, [0, 0, 6, 6]);
  flat(ctx, S.tealDark);
  rr(ctx, x - w / 2, hy + 0.5, w, 4, 1);
  flat(ctx, S.belt);
}

function drawStokerHeadShell(ctx: Ctx, x: number, hy: number) {
  const S = STOKER;
  rr(ctx, x - 16, hy - 30, 32, 24, [12, 12, 8, 8]);
  inked(ctx, S.copper);
  // Riveted collar band.
  rr(ctx, x - 15, hy - 13, 30, 6, [0, 0, 7, 7]);
  flat(ctx, S.copperDark);
  for (let i = 0; i < 5; i++) {
    circ(ctx, x - 12 + i * 6, hy - 10, 1.15);
    flat(ctx, S.copperLight);
  }
  // Dome highlight.
  rr(ctx, x - 11, hy - 27.5, 13, 3.4, 1.7);
  flat(ctx, S.copperLight);
  rr(ctx, x + 4, hy - 27.5, 3.4, 3.4, 1.7);
  flat(ctx, S.copperLight);
}

function drawChimney(ctx: Ctx, x: number, hy: number) {
  const S = STOKER;
  rr(ctx, x - 4, hy - 36, 8, 10, [2, 2, 0, 0]);
  inked(ctx, S.iron, 1.6);
  rr(ctx, x - 5.2, hy - 37.8, 10.4, 3.4, 1.5);
  inked(ctx, S.ironLight, 1.4);
}

function drawLens(ctx: Ctx, x: number, y: number, squash: number, t: number) {
  const S = STOKER;
  const pulse = 0.9 + 0.1 * Math.sin(t * 3.1);
  bloom(ctx, x, y, 20, '#38e6ff', 0.42 * pulse);
  ell(ctx, x, y, 9.6 * squash, 9.6);
  inked(ctx, S.brass, 1.5);
  ell(ctx, x, y, 7.2 * squash, 7.2);
  flat(ctx, S.lensRim);
  ell(ctx, x + 0.3 * squash, y + 0.3, 5.8 * squash, 5.8);
  flat(ctx, S.lens);
  ell(ctx, x + 0.6 * squash, y + 0.6, 3.2 * squash, 3.2);
  flat(ctx, S.lensHi);
  ell(ctx, x - 2.6 * squash, y - 2.8, 1.9 * squash, 1.3, -0.5);
  flat(ctx, '#ffffff');
}

/** Draws the Stoker standing on (x, y) (tile center; feet at ~y+14). */
function drawStoker(ctx: Ctx, x: number, y: number, facing: Direction, pose: Pose) {
  const S = STOKER;
  const hy = y + pose.bob;
  const swing = pose.stride * 2.2;
  if (facing === 'left' || facing === 'right') {
    mirrored(ctx, x, facing === 'left', () => {
      const lean = pose.moving ? 1 : 0;
      drawStokerBoots(ctx, x, y, pose.stride, true);
      // Back glove, back tank peeking out, torso.
      circ(ctx, x - 5 - swing, hy + 3, 3.4);
      inked(ctx, '#2c333b', 1.5);
      rr(ctx, x - 14, hy - 10, 7, 14, 3);
      inked(ctx, S.brassDark, 1.6);
      drawStokerTorso(ctx, x + lean * 0.5, hy, 20);
      drawChimney(ctx, x - 6 + lean, hy);
      drawPilot(ctx, x - 6 + lean, hy - 38, pose.time, pose.moving ? -2.5 : 0, 1 + pose.cheer * 0.8);
      drawStokerHeadShell(ctx, x + 0.5 + lean, hy);
      // Side vent grille.
      rr(ctx, x - 10 + lean, hy - 24, 8, 9, 2.5);
      flat(ctx, S.copperDark);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) { ctx.moveTo(x - 8.5 + lean, hy - 21.8 + i * 2.6); ctx.lineTo(x - 3.5 + lean, hy - 21.8 + i * 2.6); }
      if (!tintColor) { ctx.strokeStyle = '#3a1a0c'; ctx.lineWidth = 1.2; ctx.stroke(); }
      drawLens(ctx, x + 8 + lean, hy - 19, 0.68, pose.time);
      // Front arm (thrown up when cheering).
      if (pose.cheer > 0) {
        const wave = Math.sin(pose.time * 14) * 2;
        rr(ctx, x + 1, hy - 20 - wave, 7, 14, 3.5);
        inked(ctx, S.teal, 1.8);
        circ(ctx, x + 5, hy - 24 - wave, 3.9);
        inked(ctx, S.glove, 1.6);
      } else {
        const ax = x + 1 + swing + pose.reach * 5;
        rr(ctx, x - 3 + swing * 0.6, hy - 7, 7, 10, 3.5);
        inked(ctx, S.teal, 1.8);
        circ(ctx, ax, hy + 4 + pose.reach * 2, 3.6);
        inked(ctx, S.glove, 1.6);
      }
    });
    return;
  }
  const cheering = pose.cheer > 0;
  const raised = () => {
    for (const s of [-1, 1]) {
      const wave = Math.sin(pose.time * 14 + s) * 2;
      rr(ctx, x + s * 15 - 3.5, hy - 21 - wave, 7, 14, 3.5);
      inked(ctx, S.teal, 1.8);
      circ(ctx, x + s * 17, hy - 26 - wave, 3.9);
      inked(ctx, S.glove, 1.6);
    }
  };
  const back = facing === 'up';
  drawStokerBoots(ctx, x, y, pose.stride, false);
  // Arms behind the torso edges.
  const reachY = pose.reach * (back ? -1 : 3);
  if (!cheering) {
    rr(ctx, x - 16.5, hy - 7 + swing, 7, 10, 3.5);
    inked(ctx, S.teal, 1.8);
    rr(ctx, x + 9.5, hy - 7 - swing, 7, 10, 3.5);
    inked(ctx, S.teal, 1.8);
  }
  drawStokerTorso(ctx, x, hy, 22);
  if (!cheering) {
    circ(ctx, x - 13 + pose.reach * 2, hy + 4 + swing + reachY, 3.6);
    inked(ctx, S.glove, 1.6);
    circ(ctx, x + 13 - pose.reach * 2, hy + 4 - swing + reachY, 3.6);
    inked(ctx, S.glove, 1.6);
  }
  if (back) {
    // Pressure tank on the back, strapped over teal overalls.
    rr(ctx, x - 6.5, hy - 9, 13, 16, 5);
    inked(ctx, S.brassDark, 1.6);
    rr(ctx, x - 6.5, hy - 4.5, 13, 2.4, 0); flat(ctx, '#7a4c1c');
    rr(ctx, x - 6.5, hy + 1.5, 13, 2.4, 0); flat(ctx, '#7a4c1c');
    rr(ctx, x - 4.5, hy - 8, 2.6, 13, 1.3); flat(ctx, '#ffd98a');
    drawChimney(ctx, x - 7, hy);
    drawPilot(ctx, x - 7, hy - 38, pose.time, 0, 1 + pose.cheer * 0.8);
    drawStokerHeadShell(ctx, x, hy);
    // Rear hatch with rivets and vent slots.
    rr(ctx, x - 7, hy - 26.5, 14, 11.5, 3);
    inked(ctx, '#a35a2c', 1.4);
    for (const [rx, ry] of [[-4.5, -24], [4.5, -24], [-4.5, -17.5], [4.5, -17.5]]) {
      circ(ctx, x + rx, hy + ry, 1);
      flat(ctx, S.copperLight);
    }
    ctx.beginPath();
    for (let i = 0; i < 3; i++) { ctx.moveTo(x - 2.5, hy - 23 + i * 2.4); ctx.lineTo(x + 2.5, hy - 23 + i * 2.4); }
    ctx.strokeStyle = '#4a2410'; ctx.lineWidth = 1.2; ctx.stroke();
    if (cheering) raised();
    return;
  }
  // Front: brass buckle, chimney, head, big lens.
  rr(ctx, x - 2.6, hy, 5.2, 5, 1.2);
  flat(ctx, S.brass);
  drawChimney(ctx, x + 7, hy);
  drawPilot(ctx, x + 7, hy - 38, pose.time, 0, 1 + pose.cheer * 0.8);
  drawStokerHeadShell(ctx, x, hy);
  drawLens(ctx, x, hy - 19, 1, pose.time);
  if (cheering) raised();
}

/** Live parts of a cached Stoker: pilot-light flame and lens glow (positions mirror drawStoker). */
function drawStokerLive(ctx: Ctx, x: number, y: number, facing: Direction, pose: Pose) {
  const hy = y + pose.bob;
  const pulse = 0.9 + 0.1 * Math.sin(pose.time * 3.1);
  if (facing === 'left' || facing === 'right') {
    mirrored(ctx, x, facing === 'left', () => {
      const lean = pose.moving ? 1 : 0;
      drawPilot(ctx, x - 6 + lean, hy - 38, pose.time, pose.moving ? -2.5 : 0);
      bloom(ctx, x + 8 + lean, hy - 19, 20, '#38e6ff', 0.42 * pulse);
    });
    return;
  }
  if (facing === 'up') { drawPilot(ctx, x - 7, hy - 38, pose.time, 0); return; }
  drawPilot(ctx, x + 7, hy - 38, pose.time, 0);
  bloom(ctx, x, hy - 19, 20, '#38e6ff', 0.42 * pulse);
}

/**
 * The Stoker's head (copper boiler, cyan porthole, pilot-light chimney) centered on (x, y), for HUD
 * life icons and banners. `lit` false draws a spent, unlit silhouette.
 */
export function drawStokerIcon(ctx: Ctx, x: number, y: number, scale: number, t = 0, lit = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(0, 18);
  if (!lit) tintColor = '#33414b';
  drawChimney(ctx, 7, 0);
  if (lit) drawPilot(ctx, 7, -38, t, 0);
  drawStokerHeadShell(ctx, 0, 0);
  if (lit) drawLens(ctx, 0, -19, 1, t);
  else { ell(ctx, 0, -19, 9.6, 9.6); solid(ctx, '#1d272e'); }
  tintColor = null;
  ctx.restore();
}

function drawPlayer(ctx: Ctx, game: Game, x: number, y: number) {
  const p = game.player;
  if (game.dead) {
    drawStokerBreakup(ctx, game, x, y);
    return;
  }
  const t = game.time;
  const place = game.placementAge < 0.22 ? Math.sin(game.placementAge / 0.22 * Math.PI) : 0;
  // Victory: once the stage is cleared the Stoker hops, arms up, pilot light roaring.
  const cheer = game.clearAge >= 0 ? smooth(0.3, 0.45, game.clearAge) : 0;
  const bob = (p.moving ? -Math.abs(Math.cos(p.walk)) * 1.8 + 0.6 : Math.sin(t * 2.4) * 0.6)
    - cheer * Math.abs(Math.sin(t * 9)) * 5;
  oval(ctx, x, y + 13, 15, 5, P.shadow);
  // Protection: full-opacity blink between ink and a bright cyan rim.
  const protectedNow = game.protection > 0;
  const fast = protectedNow && game.protection < 0.45;
  const blink = protectedNow && Math.sin(t * (fast ? 40 : 24)) > 0;
  if (protectedNow) drawShield(ctx, game, x, y, true);
  else {
    // Player locator: a thin cyan ring under the feet so the Stoker is found at a glance.
    ell(ctx, x, y + 12, 17, 6.5);
    ctx.strokeStyle = 'rgba(10,13,18,0.55)';
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(127,246,255,0.75)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y + 13);
  // Bomb-placing pose: a quick crouch-and-plant squash.
  ctx.scale(1.06 * (1 + place * 0.07), 1.06 * (1 - place * 0.1));
  ctx.translate(-x, -(y + 13));
  const pose = { bob: bob + place * 2.5, stride: p.moving ? Math.sin(p.walk) : 0, reach: place, time: t, moving: p.moving, cheer };
  if (cheer > 0) {
    if (blink) {
      tintColor = '#7ff6ff'; inkColor = '#7ff6ff'; inkBoost = 3.2;
      drawStoker(ctx, x, y, p.facing, pose);
      tintColor = null; inkColor = INK; inkBoost = 0;
    }
    drawStoker(ctx, x, y, p.facing, pose);
  } else {
    // Body from a per-pose sprite; the pilot flame and lens light stay live.
    const still = { ...pose, bob: 0, stride: Math.round(pose.stride * 2) / 2, reach: Math.round(place * 2) / 2 };
    const key = `stoker-${p.facing}-${still.stride}-${still.reach}-${p.moving ? 1 : 0}`;
    const scale = deviceScale(ctx, 1.14);
    if (blink) {
      // Solid body with a bright cyan halo around the ink outline (never see-through).
      blit(ctx, sprite(`${key}-halo`, scale, -32, -54, 64, 76, c => {
        tintColor = '#7ff6ff'; inkColor = '#7ff6ff'; inkBoost = 3.2;
        drawStoker(c, 0, 0, p.facing, still);
      }), x, y + pose.bob);
    }
    blit(ctx, sprite(key, scale, -32, -54, 64, 76, c => drawStoker(c, 0, 0, p.facing, still)), x, y + pose.bob);
    drawStokerLive(ctx, x, y, p.facing, pose);
  }
  ctx.restore();
  if (protectedNow) drawShield(ctx, game, x, y, false);
}

function drawShield(ctx: Ctx, game: Game, x: number, y: number, back: boolean) {
  const t = game.time;
  const strength = clamp01(game.protection / 0.6);
  ctx.save();
  ctx.lineCap = 'round';
  if (back) {
    ctx.beginPath();
    ctx.ellipse(x, y + 11, 21, 8.5, 0, Math.PI, TAU);
    ctx.strokeStyle = 'rgba(10,13,18,0.7)';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = P.shield;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.ellipse(x, y + 11, 21, 8.5, 0, 0, Math.PI);
  ctx.strokeStyle = 'rgba(10,13,18,0.7)';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.strokeStyle = P.shield;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Orbiting shield glints around the body.
  for (let i = 0; i < 3; i++) {
    const a = t * 4.2 + i * TAU / 3;
    const ox = x + Math.cos(a) * 22, oy = y - 8 + Math.sin(a) * 9;
    if (Math.sin(a) < 0) continue;
    circ(ctx, ox, oy, 2.6);
    ctx.fillStyle = '#e6fffb';
    ctx.fill();
    bloom(ctx, ox, oy, 10, P.shield, 0.7 * strength);
  }
  ctx.restore();
}

function drawStokerBreakup(ctx: Ctx, game: Game, x: number, y: number) {
  const u = clamp01(game.deathAge / C.respawnDelay);
  const S = STOKER;
  ctx.save();
  ctx.globalAlpha = clamp01((1 - u) / 0.35);
  if (u < 0.12) bloom(ctx, x, y - 10, 46, '#7ff6ff', 0.9 * (1 - u / 0.12));
  const parts = [S.copper, S.teal, S.copperDark, S.tealDark, S.copper, S.boot, S.brass, S.teal, S.copper, S.glove];
  for (let i = 0; i < parts.length; i++) {
    const a = i * TAU / parts.length + 0.4;
    const d = u * (58 + (i % 3) * 20);
    const px = x + Math.cos(a) * d, py = y - 10 + Math.sin(a) * d - Math.sin(u * Math.PI) * 18;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(u * 9 * (i % 2 ? 1 : -1));
    rr(ctx, -5, -3.5, i % 2 ? 10 : 8, 7, 2.5);
    inked(ctx, parts[i], 1.5);
    ctx.restore();
  }
  // The lens pops up and falls.
  const ly = y - 20 - u * 60 + u * u * 70;
  drawLens(ctx, x + u * 20, ly, 1, game.time);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Rivals: A = the Welder (amber welding mask, glowing slit, swept fin), B = the Hood (violet cowl,
// twin horns, cloak). Neither shares the Stoker's head.
// ---------------------------------------------------------------------------------------------

const RIVAL_LOOK = {
  1: { accent: '#ffb547', dark: '#c46f22', flash: '#ff9d1c', suit: '#2e3a4a', suitDark: '#1d2631' },
  2: { accent: '#ad7bff', dark: '#6b45c8', flash: '#9b5cff', suit: '#4a3383', suitDark: '#2f1f5a' },
} as const;

function drawWelder(ctx: Ctx, x: number, y: number, facing: Direction, stride: number, bob: number, t: number) {
  const L = RIVAL_LOOK[1];
  const hy = y + bob;
  const profile = facing === 'left' || facing === 'right';
  mirrored(ctx, x, facing === 'left', () => {
    // Boots.
    const l = Math.max(0, stride) * 3, r = Math.max(0, -stride) * 3;
    rr(ctx, x - 12, y + 5 - l, 10, 9, [3, 3, 4, 4]); inked(ctx, '#1d222a');
    rr(ctx, x + 2, y + 5 - r, 10, 9, [3, 3, 4, 4]); inked(ctx, '#1d222a');
    // Gauntlets (behind torso).
    rr(ctx, x - 19, hy - 3 + stride * 2, 8, 10, 3); inked(ctx, '#7d4f2a', 1.8);
    rr(ctx, x + 11, hy - 3 - stride * 2, 8, 10, 3); inked(ctx, '#7d4f2a', 1.8);
    // Angular torso with leather apron.
    pts(ctx, [x - 12, hy - 9, x + 12, hy - 9, x + 10, hy + 9, x - 10, hy + 9]); inked(ctx, L.suit);
    pts(ctx, [x - 6.5, hy - 6, x + 6.5, hy - 6, x + 7.5, hy + 9, x - 7.5, hy + 9]); flat(ctx, '#5a3b26');
    ctx.beginPath(); ctx.moveTo(x - 4.5, hy - 3); ctx.lineTo(x - 5.2, hy + 7); ctx.moveTo(x + 4.5, hy - 3); ctx.lineTo(x + 5.2, hy + 7);
    if (!tintColor) { ctx.strokeStyle = L.accent; ctx.lineWidth = 1; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]); }
    // Shoulder plates.
    pts(ctx, [x - 18, hy - 9, x - 9, hy - 12, x - 7, hy - 3, x - 16, hy - 1]); inked(ctx, L.dark, 1.8);
    pts(ctx, [x + 18, hy - 9, x + 9, hy - 12, x + 7, hy - 3, x + 16, hy - 1]); inked(ctx, L.dark, 1.8);
    // Swept fin crest (behind mask).
    const fx = profile ? -5 : 0;
    pts(ctx, [x - 3 + fx, hy - 30, x + 1 + fx, hy - 46, x + 11 + fx, hy - 41, x + 7 + fx, hy - 30]); inked(ctx, L.dark, 1.8);
    pts(ctx, [x + 0.5 + fx, hy - 33, x + 2 + fx, hy - 42, x + 7 + fx, hy - 39.5, x + 5 + fx, hy - 33]); flat(ctx, '#ffd38a');
    // Welding mask.
    const mx = profile ? x + 2 : x;
    pts(ctx, [mx - 12, hy - 33, mx + 12, hy - 33, mx + 15, hy - 21, mx + 9, hy - 7, mx - 9, hy - 7, mx - 15, hy - 21]);
    inked(ctx, L.accent);
    pts(ctx, [mx - 14.2, hy - 19, mx + 14.2, hy - 19, mx + 9, hy - 7, mx - 9, hy - 7]); flat(ctx, L.dark);
    rr(ctx, mx - 9, hy - 31, 9, 2.6, 1.3); flat(ctx, '#ffe1a8');
    if (facing === 'up') {
      rr(ctx, mx - 15, hy - 24, 30, 4.5, 1); flat(ctx, '#3a2a1e');
      rr(ctx, mx - 3, hy - 25, 6, 6.5, 1.5); flat(ctx, '#c9a15a');
      return;
    }
    // Visor slit with a hot glow.
    const sx = profile ? mx + 4 : mx;
    const sw = profile ? 14 : 22;
    rr(ctx, sx - sw / 2, hy - 25, sw, 6.5, 2); solid(ctx, '#1a1006');
    rr(ctx, sx - sw / 2 + 2, hy - 23.2, sw - 4, 2.6, 1.3); solid(ctx, '#fff2a6');
    if (!tintColor) bloom(ctx, sx, hy - 22, 16, '#ffb347', 0.5 + 0.15 * Math.sin(t * 7));
    circ(ctx, mx - 11, hy - 15, 1.2); flat(ctx, '#ffe1a8');
    circ(ctx, mx + 11, hy - 15, 1.2); flat(ctx, '#ffe1a8');
  });
}

function drawHood(ctx: Ctx, x: number, y: number, facing: Direction, stride: number, bob: number, t: number) {
  const L = RIVAL_LOOK[2];
  const hy = y + bob;
  const profile = facing === 'left' || facing === 'right';
  mirrored(ctx, x, facing === 'left', () => {
    // Boots peeking under the cloak.
    const l = Math.max(0, stride) * 3, r = Math.max(0, -stride) * 3;
    rr(ctx, x - 10, y + 6 - l, 8, 8, [2, 2, 4, 4]); inked(ctx, '#1b1426');
    rr(ctx, x + 2, y + 6 - r, 8, 8, [2, 2, 4, 4]); inked(ctx, '#1b1426');
    // Horns (behind the hood).
    const hx = profile ? -3 : 0;
    ctx.beginPath();
    ctx.moveTo(x - 9 + hx, hy - 29);
    ctx.quadraticCurveTo(x - 21 + hx, hy - 31, x - 21 + hx, hy - 45);
    ctx.quadraticCurveTo(x - 14 + hx, hy - 37, x - 3 + hx, hy - 34);
    ctx.closePath();
    inked(ctx, '#2f1c5e', 1.8);
    ctx.beginPath();
    ctx.moveTo(x + 9 + hx, hy - 29);
    ctx.quadraticCurveTo(x + 21 + hx, hy - 31, x + 21 + hx, hy - 45);
    ctx.quadraticCurveTo(x + 14 + hx, hy - 37, x + 3 + hx, hy - 34);
    ctx.closePath();
    inked(ctx, '#2f1c5e', 1.8);
    circ(ctx, x - 20.5 + hx, hy - 43, 1.6); flat(ctx, '#d9c4ff');
    circ(ctx, x + 20.5 + hx, hy - 43, 1.6); flat(ctx, '#d9c4ff');
    // Cloak with a tattered hem.
    pts(ctx, [
      x - 9, hy - 11, x + 9, hy - 11, x + 16, y + 11, x + 10, y + 8, x + 5, y + 12, x, y + 8.5,
      x - 5, y + 12, x - 10, y + 8, x - 16, y + 11,
    ]);
    inked(ctx, L.suit);
    pts(ctx, [x + 3, hy - 10, x + 9, hy - 11, x + 16, y + 11, x + 10, y + 8, x + 6, y + 10]); flat(ctx, L.suitDark);
    ctx.beginPath(); ctx.moveTo(x - 2, hy - 8); ctx.lineTo(x - 4, y + 9);
    if (!tintColor) { ctx.strokeStyle = '#8f68e8'; ctx.lineWidth = 1.3; ctx.stroke(); }
    // Clawed hands.
    circ(ctx, x - 13, hy + 1 + stride * 2, 3.6); inked(ctx, '#24183f', 1.6);
    circ(ctx, x + 13, hy + 1 - stride * 2, 3.6); inked(ctx, '#24183f', 1.6);
    // Pointed cowl.
    const cx = profile ? x + 1 : x;
    ctx.beginPath();
    ctx.moveTo(cx - 13, hy - 8);
    ctx.lineTo(cx - 15, hy - 20);
    ctx.quadraticCurveTo(cx - 13, hy - 32, cx + (profile ? -4 : 0), hy - 37);
    ctx.quadraticCurveTo(cx + 13, hy - 32, cx + 15, hy - 20);
    ctx.lineTo(cx + 13, hy - 8);
    ctx.closePath();
    inked(ctx, L.accent);
    ctx.beginPath();
    ctx.moveTo(cx + 5, hy - 33); ctx.quadraticCurveTo(cx + 13, hy - 30, cx + 15, hy - 20); ctx.lineTo(cx + 13, hy - 8); ctx.lineTo(cx + 8, hy - 8);
    ctx.closePath();
    flat(ctx, L.dark);
    rr(ctx, cx - 9, hy - 31, 3, 9, 1.5); flat(ctx, '#d9c4ff');
    if (facing === 'up') {
      ctx.beginPath(); ctx.moveTo(cx, hy - 35); ctx.lineTo(cx, hy - 9);
      if (!tintColor) { ctx.strokeStyle = L.dark; ctx.lineWidth = 1.6; ctx.stroke(); }
      return;
    }
    // Shadowed face with two slanted glowing eyes.
    const fx = profile ? cx + 5 : cx;
    ell(ctx, fx, hy - 18, profile ? 7 : 9.5, 8.5);
    solid(ctx, '#120a20');
    const glowOn = 0.75 + 0.25 * Math.sin(t * 5 + 1);
    if (!tintColor) bloom(ctx, fx, hy - 19, 15, '#d46cff', 0.55 * glowOn);
    const e = profile ? [[fx + 2, 2.2]] : [[fx - 4, 2.6], [fx + 4, 2.6]];
    for (const [ex, w] of e) {
      const dir = ex < fx ? 1 : -1;
      ell(ctx, ex, hy - 19, w, 1.4, dir * 0.4);
      solid(ctx, '#ffd6ff');
    }
  });
}

function drawRival(ctx: Ctx, game: Game, r: Rival, rx: number, ry: number) {
  const L = RIVAL_LOOK[r.id === 1 ? 1 : 2];
  if (r.hp <= 0) {
    const u = clamp01(r.deathAge / 0.5);
    ctx.save();
    ctx.globalAlpha = clamp01((1 - u) / 0.4);
    if (u < 0.15) bloom(ctx, rx, ry - 10, 50, L.accent, 0.9 * (1 - u / 0.15));
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + r.id;
      const d = u * (80 + (i % 3) * 26);
      ctx.save();
      ctx.translate(rx + Math.cos(a) * d, ry - 10 + Math.sin(a) * d - Math.sin(u * Math.PI) * 20);
      ctx.rotate(u * 8 * (i % 2 ? 1 : -1));
      rr(ctx, -5, -4, 10, 8, 2);
      inked(ctx, i % 2 ? L.accent : L.suit, 1.5);
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  const active = game.rivalPockets[r.id - 1].active;
  const moving = Math.hypot(r.x - r.previousX, r.y - r.previousY) > 0.01;
  const bob = Math.sin(game.time * (active ? 8 : 2) + r.id) * 1.2;
  const stride = moving ? Math.sin(game.time * 16 + r.id) : 0;
  const facing: Direction = active ? r.facing : game.player.x < rx ? 'left' : 'right';
  // Hit reaction: accent flash, squash, recoil away from the blast, then an accent-rim blink.
  const hit = r.invulnerability > 0;
  const age = hit ? RIVAL.invulnerability - r.invulnerability : 9;
  const flash = age < 0.12;
  const squash = hit ? clamp01(1 - age / 0.24) : 0;
  let ox = 0, oy = 0;
  if (hit && age < 0.4) {
    const [fx, fy] = recoilFrom(game, r);
    const k = age < 0.06 ? age / 0.06 : clamp01(1 - (age - 0.06) / 0.34);
    ox = fx * 9 * k; oy = fy * 9 * k;
  }
  const x = rx + ox, y = ry + oy;
  oval(ctx, rx, ry + 12, 16, 5.5, P.shadow);
  if (flash) bloom(ctx, x, y - 12, 46, L.accent, 0.9);
  ctx.save();
  ctx.translate(x, y + 13);
  ctx.scale(1 + squash * 0.16, 1 - squash * 0.14);
  ctx.translate(-x, -(y + 13));
  const rim = !flash && hit && Math.floor(age / 0.07) % 2 === 0;
  const strideQ = Math.round(stride * 2) / 2;
  const body = sprite(`rival${r.id}-${facing}-${strideQ}-${flash ? 'f' : rim ? 'r' : 'n'}`, deviceScale(ctx, 1.2), -32, -54, 64, 74, c => {
    if (flash) { tintColor = L.flash; inkBoost = 1.6; } else if (rim) inkColor = L.accent;
    if (r.id === 1) drawWelder(c, 0, 0, facing, strideQ, 0, 0);
    else drawHood(c, 0, 0, facing, strideQ, 0, 0);
  });
  blit(ctx, body, x, y + bob);
  if (!flash && facing !== 'up') {
    // Live glow: the Welder's visor slit, the Hood's eyes.
    const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
    if (r.id === 1) bloom(ctx, x + side * 6, y + bob - 22, 16, '#ffb347', 0.5 + 0.15 * Math.sin(game.time * 7));
    else bloom(ctx, x + side * 6, y + bob - 19, 15, '#d46cff', 0.55 * (0.75 + 0.25 * Math.sin(game.time * 5 + 1)));
  }
  ctx.restore();
  if (hit && age < 0.16) drawImpactStar(ctx, x, y - 14, age / 0.16, L.accent);
  drawRivalPips(ctx, r, rx, ry - 58, L.accent, hit ? age : 9);
}

/** Unit vector pointing away from the blast that tagged the rival. */
function recoilFrom(game: Game, r: Rival): [number, number] {
  const col = Math.floor(r.x / T), row = Math.floor(r.y / T);
  let best: { age: number; x: number; y: number } | null = null;
  for (const f of game.flames) {
    if (!f.cells.some(c => c.col === col && c.row === row)) continue;
    if (!best || f.age < best.age) best = { age: f.age, x: (f.cells[0].col + 0.5) * T, y: (f.cells[0].row + 0.5) * T };
  }
  if (best) {
    const dx = r.x - best.x, dy = r.y - best.y, d = Math.hypot(dx, dy);
    if (d > 0.5) return [dx / d, dy / d];
  }
  const [dx, dy] = DIRECTIONS[r.facing];
  return [-dx, -dy];
}

function drawImpactStar(ctx: Ctx, x: number, y: number, u: number, color: string) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6 + 0.5;
    const r0 = 27 + u * 14, r1 = r0 + (i % 2 ? 8 : 13) * (1 - u);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    strokeInk(ctx, color, 3.2 * (1 - u * 0.6), 1.3);
  }
  ctx.restore();
}

function drawRivalPips(ctx: Ctx, r: Rival, x: number, y: number, color: string, hitAge: number) {
  const n = RIVAL.hp, pw = 11, gap = 3;
  const w = n * pw + (n - 1) * gap + 8;
  rr(ctx, x - w / 2, y - 6, w, 12, 4);
  ctx.fillStyle = 'rgba(8,12,16,0.9)';
  ctx.fill();
  ctx.strokeStyle = `rgba(${rgb(color)},0.65)`;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const px = x - w / 2 + 4 + i * (pw + gap);
    rr(ctx, px, y - 3, pw, 6, 2);
    ctx.fillStyle = i < r.hp ? color : '#2b3843';
    ctx.fill();
    if (i < r.hp) { rr(ctx, px + 1, y - 2.5, pw - 2, 1.6, 1); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill(); }
  }
  // The pip just lost pops off and fades.
  if (hitAge < 0.45 && r.hp < n) {
    const u = hitAge / 0.45;
    const px = x - w / 2 + 4 + r.hp * (pw + gap) + pw / 2;
    const s = 1 + u * 1.1;
    ctx.save();
    ctx.globalAlpha = 1 - u;
    ctx.translate(px, y - u * 16);
    ctx.scale(s, s);
    ctx.rotate(u * 1.2);
    rr(ctx, -pw / 2, -3, pw, 6, 2);
    inked(ctx, color, 1);
    ctx.restore();
    if (u < 0.5) bloom(ctx, px, y, 16, color, 0.8 * (1 - u * 2));
  }
}

// ---------------------------------------------------------------------------------------------
// The Boiler King
// ---------------------------------------------------------------------------------------------

export const bossPhase = (b: Boss) => (b.hp > 8 ? 1 : b.hp > 4 ? 2 : 3);

/** Burst beats of the death sequence on clearAge (mirrors Track D's BOSS_BURSTS timing). */
const BURST_TIMES = [0.133, 0.333, 0.533, 0.733, 0.95] as const;
const CROWN_POP = 0.14;
const BODY_BURST = 0.95;

const K = {
  copper: '#b46a3e', copperLight: '#e09f6c', copperDark: '#6e3628', copperDeep: '#3c1a1a',
  iron: '#4b5560', ironLight: '#7d8a95', ironDark: '#2c3036', face: '#22262d',
  gold: '#f2b84b', goldLight: '#ffe08a', goldDark: '#a86a1e', ruby: '#e0283a',
} as const;

type BossLook = {
  phase: number; t: number; stomp: number; armLift: number; eyes: number; furnace: number; cracks: number;
  vents: number; crown: boolean; lookX: number; dim: number; flash: string | null; flashAlpha: number;
};

let bossLayer: { canvas: HTMLCanvasElement; ctx: Ctx; scale: number } | null = null;
const LAYER = 240;

function bossCanvas(scale: number) {
  const s = Math.min(3, Math.max(1.5, Math.ceil(scale * 2) / 2));
  if (!bossLayer || bossLayer.scale < s) {
    const canvas = bossLayer?.canvas ?? document.createElement('canvas');
    canvas.width = canvas.height = Math.ceil(LAYER * s);
    bossLayer = { canvas, ctx: canvas.getContext('2d')!, scale: s };
  }
  const { ctx, scale: sc } = bossLayer;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, bossLayer.canvas.width, bossLayer.canvas.height);
  ctx.setTransform(sc, 0, 0, sc, (LAYER / 2) * sc, (LAYER / 2) * sc);
  return bossLayer;
}

function drawCrown(c: Ctx, x: number, y: number, rot: number) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  pts(c, [-30, 4, -34, -18, -21, -8, -10, -26, 0, -12, 10, -26, 21, -8, 34, -18, 30, 4]);
  inked(c, K.gold, 2.5);
  pts(c, [-30, 4, -34, -18, -28, -6, -10, -26, -12, -6]);
  flat(c, K.goldLight);
  rr(c, -32, -4, 64, 10, 3);
  inked(c, K.goldLight, 2);
  rr(c, -31, 1.5, 62, 3.5, 1.5);
  flat(c, K.goldDark);
  for (const [px, py] of [[-34, -18], [-10, -26], [10, -26], [34, -18]]) {
    circ(c, px, py, 2.8);
    inked(c, K.goldLight, 1.4);
  }
  circ(c, 0, 1, 4.6);
  inked(c, K.ruby, 1.6);
  circ(c, -1.3, -0.4, 1.4);
  flat(c, '#ffd0c4');
  for (const sx of [-18, 18]) {
    circ(c, sx, 1, 2.6);
    inked(c, '#45d8c8', 1.2);
  }
  c.restore();
}

/** Shoulder/gauge/mouth layout shared by the armor, emissive and bloom passes (boss-local units). */
const KB = { shoulderX: 50, shoulderY: -30, eyeY: -35, mouthY: 3 } as const;

/** Non-emissive armor, drawn at the origin into the boss layer. */
function drawBossArmor(c: Ctx, look: BossLook) {
  const sL = Math.max(0, look.stomp) * 5, sR = Math.max(0, -look.stomp) * 5;
  // Smoke stacks behind the body.
  rr(c, -45, -90, 13, 44, 2); inked(c, K.iron, 2.5);
  rr(c, -48, -95, 19, 7, 2); inked(c, K.ironLight, 2);
  rr(c, 31, -100, 14, 54, 2); inked(c, K.iron, 2.5);
  rr(c, 28, -105, 20, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -43, -88, 3, 38, 1.5); flat(c, K.ironLight);
  rr(c, 33, -98, 3, 48, 1.5); flat(c, K.ironLight);
  rr(c, -45, -80, 13, 3, 0); flat(c, K.ironDark);
  rr(c, 31, -86, 14, 3, 0); flat(c, K.ironDark);
  // Legs and big riveted feet.
  rr(c, -32, 10 - sL, 19, 20, 5); inked(c, K.iron, 2.5);
  rr(c, 13, 10 - sR, 19, 20, 5); inked(c, K.iron, 2.5);
  rr(c, -42, 25 - sL, 35, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
  rr(c, 7, 25 - sR, 35, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
  rr(c, -39, 27 - sL, 29, 3, 1.5); flat(c, K.ironLight);
  rr(c, 10, 27 - sR, 29, 3, 1.5); flat(c, K.ironLight);
  // Piston arms with clamp fists.
  for (const side of [-1, 1]) {
    const ax = side * KB.shoulderX, lift = look.armLift;
    rr(c, ax - 6.5, -26 - lift, 13, 28, 3); inked(c, K.iron, 2.5);
    rr(c, ax - 2.5, -24 - lift, 5, 24, 2); flat(c, '#b9c6cf');
    rr(c, ax - 13, -2 - lift, 26, 19, 7); inked(c, K.copperDark, 2.5);
    rr(c, ax - 10, 0 - lift, 9, 5, 2.5); flat(c, K.copper);
    pts(c, [ax - 12, 13 - lift, ax - 7, 26 - lift, ax - 2, 13 - lift]); inked(c, K.ironDark, 2);
    pts(c, [ax + 2, 13 - lift, ax + 7, 26 - lift, ax + 12, 13 - lift]); inked(c, K.ironDark, 2);
  }
  // Boiler barrel.
  const g = c.createLinearGradient(0, -62, 0, 30);
  g.addColorStop(0, K.copperLight);
  g.addColorStop(0.3, K.copper);
  g.addColorStop(0.75, K.copperDark);
  g.addColorStop(1, K.copperDeep);
  rr(c, -44, -62, 88, 92, [30, 30, 20, 20]);
  inked(c, g, 2.5);
  rr(c, -39, -48, 6, 66, 3); flat(c, 'rgba(255,226,190,0.3)');
  rr(c, 28, -52, 12, 76, [0, 18, 16, 0]); flat(c, 'rgba(40,10,10,0.3)');
  // Forehead seam rivets and the riveted skirt band.
  for (let i = 0; i < 7; i++) { circ(c, -27 + i * 9, -51, 1.5); flat(c, K.copperDark); }
  rr(c, -44, 20, 88, 7, 2); inked(c, K.iron, 1.6);
  for (let i = 0; i < 9; i++) { circ(c, -36 + i * 9, 23.5, 1.4); flat(c, K.ironLight); }
  // Angry brow plate (peaked) with eye sockets.
  pts(c, [-32, -47, -7, -47, 0, -54, 7, -47, 32, -47, 32, -27, 7, -20, -7, -20, -32, -27]);
  inked(c, K.face, 2.2);
  pts(c, [-2.5, -47, 0, -51, 2.5, -47, 1.5, -30, -1.5, -30]); flat(c, '#3d434c');
  rr(c, -28, -45, 22, 2.4, 1.2); flat(c, '#3d434c');
  pts(c, [-28, -42, -8, -34, -8, -26, -28, -32]); flat(c, '#0b0809');
  pts(c, [28, -42, 8, -34, 8, -26, 28, -32]); flat(c, '#0b0809');
  // Furnace mouth recess.
  rr(c, -31, -13, 62, 31, 11);
  inked(c, '#170e10', 2.2);
  // Side vents.
  for (const side of [-1, 1]) {
    rr(c, side * 39 - 4, -10, 8, 22, 2);
    inked(c, K.ironDark, 1.6);
  }
  // Shoulders: left is the pressure gauge, right a riveted pauldron with a valve wheel; iron spikes on both.
  const sx = KB.shoulderX, sy = KB.shoulderY;
  for (const side of [-1, 1]) {
    pts(c, [side * (sx + 2), sy - 12, side * (sx + 14), sy - 27, side * (sx + 11), sy - 6]); inked(c, K.ironDark, 2);
    pts(c, [side * (sx + 11), sy - 3, side * (sx + 26), sy - 8, side * (sx + 12), sy + 6]); inked(c, K.ironDark, 2);
    pts(c, [side * (sx + 4), sy - 13, side * (sx + 12), sy - 23, side * (sx + 9), sy - 9]); flat(c, K.ironLight);
  }
  circ(c, -sx, sy, 15.5); inked(c, K.iron, 2.5);
  circ(c, -sx, sy, 12); flat(c, '#f4ead7');
  c.beginPath(); c.arc(-sx, sy, 9, -0.25, 0.8);
  if (!tintColor) { c.strokeStyle = '#d4483a'; c.lineWidth = 3; c.lineCap = 'butt'; c.stroke(); }
  for (let i = 0; i < 5; i++) {
    const a = lerp(-2.6, 0.6, i / 4);
    c.beginPath();
    c.moveTo(-sx + Math.cos(a) * 9.5, sy + Math.sin(a) * 9.5);
    c.lineTo(-sx + Math.cos(a) * 11.5, sy + Math.sin(a) * 11.5);
    if (!tintColor) { c.strokeStyle = '#3a3a3a'; c.lineWidth = 1.2; c.stroke(); }
  }
  circ(c, sx, sy, 15.5); inked(c, K.copper, 2.5);
  circ(c, sx, sy, 15.5);
  c.save(); c.clip();
  rr(c, sx - 16, sy + 3, 32, 14, 0); flat(c, K.copperDark);
  c.restore();
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    circ(c, sx + Math.cos(a) * 11.5, sy + Math.sin(a) * 11.5, 1.4);
    flat(c, K.copperLight);
  }
  if (look.crown) drawCrown(c, 0, -62, 0);
}

/** Cached armor (plus baked phase heat) for the current pose; the wheel, needle and glow are live. */
function bossArmorSprite(look: BossLook, scale: number) {
  const stomp = Math.round(look.stomp * 2) / 2, lift = Math.round(look.armLift / 2) * 2, heat = Math.round(look.vents * 4) / 4;
  const key = `boss-${look.phase}-${look.crown ? 1 : 0}-${stomp}-${lift}-${heat}`;
  return sprite(key, scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, c => {
    drawBossArmor(c, { ...look, stomp, armLift: lift });
    if (heat > 0) {
      // Heat creeping up the lower hull from phase 2.
      c.globalCompositeOperation = 'source-atop';
      const g = c.createLinearGradient(0, 38, 0, -24);
      g.addColorStop(0, `rgba(255,70,30,${0.42 * heat})`);
      g.addColorStop(1, 'rgba(255,70,30,0)');
      c.fillStyle = g;
      c.fillRect(-66, -24, 132, 64);
      c.globalCompositeOperation = 'source-over';
    }
  }, bossSprites, 24);
}

function drawBossWheel(c: Ctx, look: BossLook) {
  c.save();
  c.translate(KB.shoulderX, KB.shoulderY - 1);
  c.rotate(look.t * (0.6 + look.phase * 0.8));
  drawValveWheel(c, 0, 0, 6.5);
  c.restore();
}

const CRACKS: readonly (readonly number[])[] = [
  [-22, -47, -19, -41, -23, -37, -20, -33],
  [-40, -2, -34, 3, -37, 9, -31, 14],
  [24, -24, 29, -18, 27, -13, 33, -9],
  [33, 4, 38, 9, 35, 13],
  [10, -60, 15, -55, 13, -50],
  [-36, -50, -31, -47, -34, -43],
];

/** Pressure needle, eyes, furnace fire, grate, vents and cracks: the parts that glow. */
function drawBossEmissive(c: Ctx, look: BossLook, pressure: number, dying: number) {
  const { t, phase } = look;
  const sx = KB.shoulderX, sy = KB.shoulderY;
  // Gauge needle (climbs toward red as the King takes damage).
  const angle = lerp(-2.6, 0.6, pressure) + Math.sin(t * (18 + phase * 12)) * 0.05 * phase + dying * Math.sin(t * 60) * 0.5;
  c.beginPath();
  c.moveTo(-sx, sy);
  c.lineTo(-sx + Math.cos(angle) * 10, sy + Math.sin(angle) * 10);
  c.strokeStyle = '#c4322a';
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  c.stroke();
  circ(c, -sx, sy, 2.2); c.fillStyle = K.face; c.fill();
  // Furnace fire.
  const f = look.furnace;
  const my = KB.mouthY;
  if (f > 0) {
    const flick = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
    c.save();
    rr(c, -28, my - 13, 56, 26, 9);
    c.clip();
    c.globalAlpha = clamp01(f);
    const g = c.createLinearGradient(0, my - 13, 0, my + 13);
    g.addColorStop(0, phase === 3 ? '#ff3a1a' : '#e2401c');
    g.addColorStop(0.45, phase === 1 ? '#ff9a3a' : '#ffb347');
    g.addColorStop(1, phase === 3 ? '#fffbe0' : '#ffe9a0');
    c.fillStyle = g;
    c.fillRect(-28, my - 13, 56, 26);
    // Licking tongues.
    c.fillStyle = phase === 3 ? '#fff6d0' : '#ffd36a';
    c.globalAlpha = clamp01(f) * 0.85 * flick;
    for (let i = 0; i < 5; i++) {
      const x0 = -22 + i * 11, h = 9 + 6 * Math.abs(Math.sin(t * (9 + i) + i * 1.7));
      c.beginPath();
      c.moveTo(x0 - 5, my + 14);
      c.quadraticCurveTo(x0 - 4, my + 14 - h * 0.6, x0 + Math.sin(t * 11 + i) * 2, my + 14 - h);
      c.quadraticCurveTo(x0 + 4, my + 14 - h * 0.6, x0 + 5, my + 14);
      c.fill();
    }
    c.restore();
  }
  // Grate bars and copper fangs over the fire.
  for (let i = 0; i < 6; i++) { rr(c, -23 + i * 9, my - 15, 3.4, 30, 1.2); c.fillStyle = '#2a1a1a'; c.fill(); }
  const fang = mix(K.copperLight, '#20120c', look.dim * 0.8);
  for (let i = 0; i < 6; i++) {
    pts(c, [-28 + i * 11.2, my - 16, -22.4 + i * 11.2, my - 5, -16.8 + i * 11.2, my - 16]);
    c.fillStyle = fang; c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  for (let i = 0; i < 5; i++) {
    pts(c, [-22 + i * 11, my + 15, -17 + i * 11, my + 8, -12 + i * 11, my + 15]);
    c.fillStyle = fang; c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  // Eyes.
  if (look.eyes > 0) {
    const eye = phase === 1 ? '#ffd98a' : phase === 2 ? '#ffa23a' : '#ff4a3a';
    const core = phase === 3 ? '#fff2d6' : '#fff8e2';
    c.globalAlpha = clamp01(look.eyes);
    const lx = look.lookX;
    for (const side of [-1, 1]) {
      pts(c, [side * 27 + lx, -41, side * 9 + lx, -33.5, side * 9 + lx, -27, side * 27 + lx, -32.5]);
      c.fillStyle = eye; c.fill();
      pts(c, [side * 23 + lx, -37.5, side * 11 + lx, -32, side * 11 + lx, -29.5, side * 23 + lx, -33.5]);
      c.fillStyle = core; c.fill();
    }
    c.globalAlpha = 1;
  }
  // Vents glow hot from phase 2.
  if (look.vents > 0) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        rr(c, side * 39 - 2.5, -7 + i * 6.5, 5, 2.8, 1);
        c.fillStyle = mix('#5a2a1a', '#ffb347', look.vents * (0.75 + 0.25 * Math.sin(t * 10 + i)));
        c.fill();
      }
    }
  }
  // Overpressure cracks.
  if (look.cracks > 0) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const n = Math.max(1, Math.ceil(CRACKS.length * clamp01(look.cracks)));
    const hot = 0.8 + 0.2 * Math.sin(t * 13);
    for (let k = 0; k < n; k++) {
      const p = CRACKS[k];
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.strokeStyle = '#1e0804';
      c.lineWidth = 3.4;
      c.stroke();
      c.strokeStyle = mix('#ff4a12', '#ff9a3a', hot);
      c.lineWidth = 1.9;
      c.stroke();
      c.strokeStyle = '#ffd59a';
      c.lineWidth = 0.7;
      c.stroke();
    }
  }
}

function bossLookFor(game: Game, b: Boss, dying: number): BossLook {
  const t = game.time;
  const phase = bossPhase(b);
  const moving = Math.hypot(b.x - b.previousX, b.y - b.previousY) > 0.01;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && b.hp > 0 && stageAge < STAGING.bossIntro ? stageAge : -1;
  let armLift = 0;
  if (b.state === 'telegraph' && b.attack === 'forge') armLift = 8 * clamp01(1 - b.timer / BOSS.forgeWarning);
  if (b.state === 'telegraph' && b.attack === 'charge') armLift = 4 + Math.sin(t * 30) * 1.5;
  if (b.state === 'flight') armLift = 8 * clamp01(b.timer / BOSS.flight);
  const look: BossLook = {
    phase, t, stomp: moving ? Math.sin(t * 15) : 0, armLift,
    eyes: 1, furnace: b.state === 'telegraph' && b.attack === 'forge' ? 1.2 : 1,
    cracks: phase === 3 ? 1 : 0, vents: phase >= 2 ? (phase === 3 ? 1 : 0.7) : 0,
    crown: true, lookX: Math.sign(game.player.x - b.x) * 2, dim: 0, flash: null, flashAlpha: 0,
  };
  if (intro >= 0) {
    // Power-up: dark hulk -> eyes flicker on -> furnace ignites -> vents puff -> fully lit at 1.6 s.
    const flicker = intro < 0.5 ? (Math.sin(intro * 70) > 0.2 ? 1 : 0.15) : 1;
    look.eyes = smooth(0.22, 0.42, intro) * flicker;
    look.furnace = smooth(0.48, 0.95, intro) * (0.8 + 0.2 * Math.sin(intro * 40));
    look.dim = 1 - smooth(0.95, 1.55, intro);
    look.stomp = 0;
  }
  if (dying >= 0) {
    look.crown = dying < CROWN_POP;
    look.cracks = 1;
    look.vents = 1;
    look.eyes = Math.sin(t * 50) > -0.3 ? 1 : 0.3;
    look.furnace = 1.3;
    look.armLift = 6 * Math.sin(dying * 40);
    look.stomp = 0;
    const k = Math.floor(dying / 0.045) % 3;
    look.flash = k === 0 ? '#fff4dc' : k === 1 ? '#ff7a1a' : null;
    look.flashAlpha = k === 0 ? 0.85 : 0.55;
  } else if (b.invulnerability > BOSS.invulnerability - 0.12) {
    const age = BOSS.invulnerability - b.invulnerability;
    look.flash = age < 0.06 ? '#fff4dc' : '#ff8a3a';
    look.flashAlpha = age < 0.06 ? 0.9 : 0.55;
  } else if (b.phaseFlash > 0) {
    look.flash = '#ff8a3a';
    look.flashAlpha = 0.5 * (b.phaseFlash / 0.35);
  }
  return look;
}

/** The King is drawn a little larger than its 30-unit collision body; feet sit at FEET below center. */
const BOSS_SCALE = 1.08;
const FEET = 36;

function drawBoss(ctx: Ctx, game: Game, b: Boss, bx: number, by: number) {
  const dying = b.hp <= 0 ? Math.max(0, game.clearAge) : -1;
  if (dying >= STAGING.bossDeath) return;
  const t = game.time;
  const look = bossLookFor(game, b, dying);
  // Body offsets: lean into attacks, phase-3 rattle, death jitter and swelling.
  let ox = 0, oy = 0, sx = BOSS_SCALE, sy = BOSS_SCALE;
  const [ddx, ddy] = DIRECTIONS[b.direction];
  if (b.state === 'telegraph' && b.attack === 'charge') {
    ox = -ddx * 5 + Math.sin(t * 60) * 1.5;
    oy = -ddy * 4 + Math.cos(t * 55) * 1.2;
  } else if (b.state === 'telegraph' && b.attack === 'kick') {
    ox = ddx * 3; oy = ddy * 2;
  } else if (b.state === 'rush' && b.attack === 'charge') {
    ox = ddx * 5; oy = ddy * 4;
  } else if (b.state === 'recover') {
    oy = 2;
  }
  if (look.phase === 3 && dying < 0) {
    ox += Math.sin(t * 71) * 1.3;
    oy += Math.cos(t * 63) * 1;
    const throb = 1 + 0.03 * Math.abs(Math.sin(t * 9));
    sx *= throb; sy *= throb;
  }
  if (b.invulnerability > BOSS.invulnerability - 0.2 && dying < 0) {
    const k = clamp01(1 - (BOSS.invulnerability - b.invulnerability) / 0.2);
    sx *= 1 + 0.08 * k; sy *= 1 - 0.08 * k;
  }
  if (dying >= 0) {
    const a = 2 + 6 * clamp01(dying / BODY_BURST);
    ox += (Math.sin(dying * 131.7) + Math.sin(dying * 57.3)) * a * 0.5;
    oy += (Math.cos(dying * 113.1) + Math.sin(dying * 71.9)) * a * 0.5;
    const swell = 1 + 0.24 * clamp01(dying / BODY_BURST) ** 2 + 0.03 * Math.sin(dying * 45);
    sx *= swell; sy *= swell;
    // Each burst beat jolts the hull.
    for (const at of BURST_TIMES) if (dying >= at && dying < at + 0.06) { sx *= 1.05; sy *= 0.96; }
  }
  if (dying >= BODY_BURST) { look.flash = '#ff9a3a'; look.flashAlpha = 0.5; }
  const pressure = dying >= 0 ? 1 : 1 - b.hp / BOSS.hp;
  const armor = bossArmorSprite(look, deviceScale(ctx, BOSS_SCALE));
  const x = bx + ox, y = by + oy;
  if (dying < BODY_BURST) oval(ctx, bx, by + FEET, 56 * sx, 15, P.shadow);
  if (look.dim > 0 || look.flash) {
    // Composite in a layer so dimming and flashes act on the whole silhouette.
    const layer = bossCanvas(deviceScale(ctx, sx));
    const c = layer.ctx;
    blit(c, armor, 0, 0);
    drawBossWheel(c, look);
    if (look.dim > 0) {
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = `rgba(8,6,9,${0.86 * look.dim})`;
      c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER);
      c.globalCompositeOperation = 'source-over';
    }
    drawBossEmissive(c, look, pressure, dying >= 0 ? 1 : 0);
    if (look.flash) {
      c.globalCompositeOperation = 'source-atop';
      c.globalAlpha = look.flashAlpha;
      c.fillStyle = look.flash;
      c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    if (dying >= BODY_BURST) {
      drawBossChunks(ctx, layer.canvas, bx, by, dying - BODY_BURST, sx);
      return;
    }
    ctx.save();
    ctx.translate(x, y + FEET);
    ctx.scale(sx, sy);
    ctx.drawImage(layer.canvas, -LAYER / 2, -LAYER / 2 - FEET, LAYER, LAYER);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(x, y + FEET);
    ctx.scale(sx, sy);
    ctx.translate(0, -FEET);
    blit(ctx, armor, 0, 0);
    drawBossWheel(ctx, look);
    drawBossEmissive(ctx, look, pressure, dying >= 0 ? 1 : 0);
    ctx.restore();
  }
  const px = (lx: number) => x + lx * sx, py = (ly: number) => y + FEET + (ly - FEET) * sy;
  // Light blooms on the emissive parts.
  if (look.eyes > 0) {
    const eye = look.phase === 1 ? '#ffc35a' : look.phase === 2 ? '#ff9a2a' : '#ff3a2a';
    bloom(ctx, px(-18 + look.lookX), py(KB.eyeY), 22, eye, 0.75 * clamp01(look.eyes));
    bloom(ctx, px(18 + look.lookX), py(KB.eyeY), 22, eye, 0.75 * clamp01(look.eyes));
  }
  bloom(ctx, px(0), py(KB.mouthY), 46, '#ff8a2a', 0.5 * clamp01(look.furnace));
  if (look.cracks > 0) {
    bloom(ctx, px(-35), py(6), 20, '#ff6a2a', 0.45);
    bloom(ctx, px(29), py(-16), 18, '#ff6a2a', 0.4);
  }
  drawBossSteam(ctx, game, b, look, px, py, dying);
}

const puffSprites = new Map<string, HTMLCanvasElement>();
/** Soft steam/smoke puff sprite (cached). */
function puffSprite(hex: string) {
  let c = puffSprites.get(hex);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(28, 28, 0, 32, 32, 32);
    const v = rgb(hex);
    grad.addColorStop(0, `rgba(${v},0.95)`);
    grad.addColorStop(0.5, `rgba(${v},0.7)`);
    grad.addColorStop(1, `rgba(${v},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    puffSprites.set(hex, c);
  }
  return c;
}

function drawBossSteam(
  ctx: Ctx, game: Game, b: Boss, look: BossLook,
  px: (x: number) => number, py: (y: number) => number, dying: number,
) {
  const t = game.time;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && b.hp > 0 && stageAge < STAGING.bossIntro ? stageAge : -1;
  const alpha = ctx.globalAlpha;
  const puff = (x: number, y: number, r: number, a: number, color: string = P.steam) => {
    if (a <= 0.01) return;
    ctx.globalAlpha = Math.min(1, a) * alpha;
    ctx.drawImage(puffSprite(color), x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
  };
  // Chimney smoke.
  const stacks: [number, number][] = [[-38.5, -96], [38, -106]];
  const rate = intro >= 0 ? 0.6 : 0.9 + look.phase * 0.35 + (dying >= 0 ? 2 : 0);
  const smokeOn = intro >= 0 ? smooth(1.05, 1.3, intro) : 1;
  const smoke = look.phase === 3 || dying >= 0 ? '#8f969c' : P.steam;
  for (const [i, [sxp, syp]] of stacks.entries()) {
    for (let k = 0; k < 3; k++) {
      const u = (t * rate + k / 3 + i * 0.17) % 1;
      puff(px(sxp) + Math.sin(u * 6 + k + i) * 4, py(syp) - u * 36, 4 + u * 10, (1 - u) * 0.6 * smokeOn, smoke);
    }
  }
  // Intro: vents and stacks cough to life in sequence.
  if (intro >= 0) {
    for (const [at, ax, ay, dir] of [[0.95, -43, 0, -1], [1.02, 43, 0, 1], [1.12, -38.5, -96, 0], [1.18, 38, -106, 0]] as const) {
      const u = (intro - at) / 0.5;
      if (u < 0 || u > 1) continue;
      for (let k = 0; k < 4; k++) {
        const d = u * (28 + k * 9);
        puff(px(ax) + dir * d, py(ay) - (dir === 0 ? d : u * 10 + k * 3), 5 + u * 11 + k * 2, (1 - u) * 0.9);
      }
    }
  }
  // Phase 2+: periodic steam jets from the side vents.
  if (look.vents > 0 && intro < 0) {
    const period = look.phase === 3 ? 0.9 : 1.6;
    const u = ((t + 0.3) % period) / 0.5;
    if (u < 1) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const d = 8 + u * (30 + k * 9);
          puff(px(side * 43) + side * d, py(0) - k * 2 - u * 8, 3.5 + u * 7 + k, (1 - u) * 0.7);
        }
      }
    }
  }
  // Phase 3 / dying: steam hissing from the cracks.
  if (look.cracks > 0) {
    for (const [cx, cy, s] of [[-37, 6, -1], [30, -14, 1], [-20, -46, -0.3]] as const) {
      for (let k = 0; k < 2; k++) {
        const u = (t * 2.4 + k * 0.5 + cx * 0.01) % 1;
        puff(px(cx) + s * u * 18, py(cy) - u * 18, 2.5 + u * 6, (1 - u) * 0.55);
      }
    }
  }
  ctx.globalAlpha = alpha;
}

/** The final burst: the King's own sprite breaks into big glowing chunks that fly apart. */
function drawBossChunks(ctx: Ctx, sprite: HTMLCanvasElement, bx: number, by: number, u: number, scale: number) {
  const life = STAGING.bossDeath - BODY_BURST;
  const k = clamp01(u / life);
  const n = 9;
  bloom(ctx, bx, by - 10, 110 * (1 + k), '#ffb347', 0.9 * (1 - k));
  for (let i = 0; i < n; i++) {
    const a0 = i * TAU / n + 0.3, a1 = (i + 1) * TAU / n + 0.3, mid = (a0 + a1) / 2;
    const speed = 300 + (i % 3) * 70;
    const dx = Math.cos(mid) * speed * u, dy = Math.sin(mid) * speed * u - 220 * u + 600 * u * u;
    ctx.save();
    ctx.globalAlpha = clamp01(1 - k * k);
    ctx.translate(bx + dx, by - 12 + dy);
    ctx.rotate((i % 2 ? 1 : -1) * u * (6 + (i % 3) * 2));
    ctx.scale(scale, scale);
    ctx.beginPath();
    const r0 = 6, r1 = 110;
    ctx.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
    ctx.lineTo(Math.cos(a0 + 0.05) * r1 * 0.5, Math.sin(a0 + 0.05) * r1 * 0.5);
    ctx.lineTo(Math.cos(a0) * r1, Math.sin(a0) * r1);
    ctx.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
    ctx.lineTo(Math.cos(a1 - 0.08) * r1 * 0.55, Math.sin(a1 - 0.08) * r1 * 0.55);
    ctx.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.drawImage(sprite, -LAYER / 2, -LAYER / 2 + 12, LAYER, LAYER);
    ctx.restore();
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------
// Boss telegraphs
// ---------------------------------------------------------------------------------------------

type Cell = { col: number; row: number };
type ChargePlan = { x: number; y: number; travelled: number; drops: Cell[]; dx: number; dy: number };

/** Simulates the Pressure Charge exactly as boss.ts runs it (4.8 px ticks in 2 px substeps). */
function planCharge(game: Game, b: Boss): ChargePlan {
  const [dx, dy] = DIRECTIONS[b.direction];
  let x = b.x, y = b.y, distance = b.state === 'rush' ? b.distance : 192;
  const start = { x, y };
  let first: Cell | null = null, last: Cell | null = b.state === 'rush' ? b.lastCell : null;
  let firstDone = b.state === 'rush' ? b.firstDrop : false;
  const bombAt = (c: Cell) => game.bombs.some(o => occupied(o).some(q => q.col === c.col && q.row === c.row));
  const blocked = (fx: number, fy: number, nx: number, ny: number) =>
    !clearCircle(game.board, nx, ny, BOSS.radius, [], true) ||
    game.bombs.some(o => occupied(o).some(c => !overlapsTile(fx, fy, c.col, c.row, BOSS.radius) && overlapsTile(nx, ny, c.col, c.row, BOSS.radius)));
  let guard = 0;
  outer: while (distance > 0.001 && guard++ < 200) {
    let remaining = Math.min(288 * C.step, distance);
    while (remaining > 0) {
      const step = Math.min(2, remaining);
      const nx = x + dx * step, ny = y + dy * step;
      if (blocked(x, y, nx, ny)) break outer;
      x = nx; y = ny; remaining -= step; distance -= step;
      const col = Math.floor(x / T), row = Math.floor(y / T);
      if (Math.abs(x - (col + 0.5) * T) < 2 && Math.abs(y - (row + 0.5) * T) < 2) {
        last = { col, row };
        if (!firstDone && !bombAt(last)) { first = last; firstDone = true; }
      }
    }
  }
  const drops: Cell[] = [];
  if (first) drops.push(first);
  if (last && !(first && first.col === last.col && first.row === last.row) && !bombAt(last)) drops.push(last);
  return { x, y, travelled: Math.hypot(x - start.x, y - start.y), drops, dx, dy };
}

/** Diagonal hazard hatching inside the current clip. */
function hatch(ctx: Ctx, x0: number, y0: number, w: number, h: number, color: string, offset: number, width = 5, gap = 13) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  const span = w + h;
  for (let s = -h + (offset % gap) - gap; s < span; s += gap) {
    ctx.moveTo(x0 + s, y0 + h);
    ctx.lineTo(x0 + s + h, y0);
  }
  ctx.stroke();
}

function drawBombGlyph(ctx: Ctx, x: number, y: number, t: number) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 12);
  ctx.save();
  ctx.setLineDash([4, 3.5]);
  ctx.lineDashOffset = -t * 18;
  circ(ctx, x, y, 15);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.strokeStyle = HOT_PALE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x + 3, y - 6);
  ctx.quadraticCurveTo(x + 5, y - 11, x + 9, y - 11);
  strokeInk(ctx, P.fuseCord, 1.8, 1.2);
  circ(ctx, x, y + 1, 7.5);
  inked(ctx, '#2b3d4b', 1.5);
  rr(ctx, x - 7.5, y + 1.5, 15, 3, 0);
  ctx.save(); circ(ctx, x, y + 1, 7.5); ctx.clip();
  ctx.fillStyle = OWNER_COLORS[3];
  ctx.fillRect(x - 8, y + 1.5, 16, 3);
  ctx.restore();
  circ(ctx, x + 9, y - 11, 2 + pulse);
  ctx.fillStyle = '#fff3c2';
  ctx.fill();
  ctx.restore();
}

/** Lane rectangle (axis-aligned) from boss center to the far edge of the body at its stop point. */
function laneRect(bx: number, by: number, plan: ChargePlan, half: number) {
  const ex = plan.x + plan.dx * BOSS.radius, ey = plan.y + plan.dy * BOSS.radius;
  const x0 = Math.min(bx, ex), x1 = Math.max(bx, ex), y0 = Math.min(by, ey), y1 = Math.max(by, ey);
  return plan.dx !== 0 ? { x: x0, y: by - half, w: x1 - x0, h: half * 2 } : { x: bx - half, y: y0, w: half * 2, h: y1 - y0 };
}

function playerInCharge(game: Game, b: Boss, plan: ChargePlan) {
  if (game.dead) return false;
  const p = game.player;
  const along = (p.x - b.x) * plan.dx + (p.y - b.y) * plan.dy;
  const side = Math.abs((p.x - b.x) * plan.dy - (p.y - b.y) * plan.dx);
  return side < BOSS.radius + C.radius && along > 0 && along < plan.travelled + BOSS.radius + C.radius;
}

function drawChargeLane(ctx: Ctx, game: Game, b: Boss, bx: number, by: number, progress: number) {
  const plan = planCharge(game, b);
  const t = game.time;
  const half = BOSS.radius;
  const lane = laneRect(bx, by, plan, half);
  const len = plan.travelled + BOSS.radius;
  if (len < 4) return;
  const pulse = 0.5 + 0.5 * Math.sin(t * 16);
  ctx.save();
  // Base fill + scrolling hazard hatching.
  rr(ctx, lane.x, lane.y, lane.w, lane.h, 6);
  ctx.globalAlpha = 0.42 + 0.14 * pulse;
  ctx.fillStyle = HOT;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.55;
  hatch(ctx, lane.x, lane.y, lane.w, lane.h, '#ff8a96', t * 26 * (plan.dx + plan.dy >= 0 ? 1 : -1), 4, 14);
  // Countdown sweep: the lane fills solid from the King toward the stop as the wind-up runs out.
  const sweep = len * clamp01(progress);
  const sx = plan.dx < 0 ? bx - sweep : bx, sy = plan.dy < 0 ? by - sweep : by;
  const sw = plan.dx !== 0 ? sweep : half * 2, sh = plan.dy !== 0 ? sweep : half * 2;
  const fx = plan.dx !== 0 ? sx : bx - half, fy = plan.dy !== 0 ? sy : by - half;
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = '#ff4d5e';
  ctx.fillRect(fx, fy, sw, sh);
  ctx.globalAlpha = 0.5;
  hatch(ctx, fx, fy, sw, sh, '#ffd0d5', t * 26, 3, 14);
  // Bright leading edge of the sweep.
  const lx = bx + plan.dx * sweep, ly = by + plan.dy * sweep;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff1f2';
  if (plan.dx !== 0) ctx.fillRect(lx - 2, by - half, 4, half * 2);
  else ctx.fillRect(bx - half, ly - 2, half * 2, 4);
  ctx.restore();
  // Outline: ink under a pale rim.
  rr(ctx, lane.x, lane.y, lane.w, lane.h, 6);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = HOT_PALE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Chevrons marching toward the stop.
  for (let d = 48; d < len - 8; d += 48) {
    const cx = bx + plan.dx * d, cy = by + plan.dy * d;
    const wave = 0.55 + 0.45 * Math.max(0, Math.sin(t * 14 - d * 0.06));
    const px = -plan.dy, py = plan.dx;
    ctx.beginPath();
    ctx.moveTo(cx - plan.dx * 7 + px * 13, cy - plan.dy * 7 + py * 13);
    ctx.lineTo(cx + plan.dx * 6, cy + plan.dy * 6);
    ctx.lineTo(cx - plan.dx * 7 - px * 13, cy - plan.dy * 7 - py * 13);
    ctx.globalAlpha = wave;
    strokeInk(ctx, '#fff1f2', 4, 1.6);
  }
  ctx.globalAlpha = 1;
  // Hard end-cap at the stop point.
  const ex = plan.x + plan.dx * BOSS.radius, ey = plan.y + plan.dy * BOSS.radius;
  const capW = half * 2 + 16;
  if (plan.dx !== 0) rr(ctx, ex - 4 - plan.dx * 2, ey - capW / 2, 8, capW, 3);
  else rr(ctx, ex - capW / 2, ey - 4 - plan.dy * 2, capW, 8, 3);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = pulse > 0.5 ? '#fff1f2' : HOT;
  ctx.fill();
  ctx.restore();
  bloom(ctx, ex, ey, 44, HOT, 0.35 + 0.15 * pulse);
  for (const c of plan.drops) drawBombGlyph(ctx, (c.col + 0.5) * T, (c.row + 0.5) * T, t);
}

function drawReticle(ctx: Ctx, x: number, y: number, t: number, progress: number, tight: number) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 18);
  ctx.save();
  // Tile fill + hatching.
  rr(ctx, x - 23, y - 23, 46, 46, 6);
  ctx.globalAlpha = 0.4 + 0.15 * pulse;
  ctx.fillStyle = HOT;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.5;
  hatch(ctx, x - 23, y - 23, 46, 46, '#ff8a96', t * 20, 4, 12);
  // Countdown pie.
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = '#ff4d5e';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, 40, -Math.PI / 2, -Math.PI / 2 + TAU * clamp01(progress));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
  // Corner brackets.
  const s = 21 - tight * 5;
  ctx.beginPath();
  for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + cx * s, y + cy * (s - 9));
    ctx.lineTo(x + cx * s, y + cy * s);
    ctx.lineTo(x + cx * (s - 9), y + cy * s);
  }
  strokeInk(ctx, HOT_PALE, 3, 1.6);
  // Rotating ring segments + crosshair ticks.
  const rot = t * 3;
  const rr0 = 14 - tight * 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(x, y, rr0, rot + i * Math.PI / 2 + 0.25, rot + (i + 1) * Math.PI / 2 - 0.25);
    strokeInk(ctx, HOT_PALE, 2.4, 1.4);
  }
  ctx.beginPath();
  for (const [ax, ay] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    ctx.moveTo(x + ax * (rr0 - 4), y + ay * (rr0 - 4));
    ctx.lineTo(x + ax * (rr0 + 5), y + ay * (rr0 + 5));
  }
  strokeInk(ctx, HOT_PALE, 2.2, 1.4);
  circ(ctx, x, y, 3.2 + pulse * 1.5);
  ctx.fillStyle = '#fff1f2';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  bloom(ctx, x, y, 36, HOT, 0.3 + 0.15 * pulse);
}

/** Where a kicked bomb would slide: from its tile until the next crate, wall or bomb. */
function kickPath(game: Game, b: Boss) {
  const mark = b.marks[0];
  if (!mark) return null;
  const [dx, dy] = DIRECTIONS[b.direction];
  let col = mark.col, row = mark.row, n = 0;
  while (n < 14) {
    const nc = col + dx, nr = row + dy;
    if (game.board[nr]?.[nc] !== 'floor' || game.bombs.some(o => o.col === nc && o.row === nr)) break;
    col = nc; row = nr; n++;
  }
  return { mark, col, row, n, dx, dy };
}

function drawKickLane(ctx: Ctx, game: Game, b: Boss, progress: number) {
  const path = kickPath(game, b);
  if (!path) return;
  const { mark, col, row, n, dx, dy } = path;
  const t = game.time;
  const pulse = 0.5 + 0.5 * Math.sin(t * 16);
  const x0 = (mark.col + 0.5) * T, y0 = (mark.row + 0.5) * T;
  const x1 = (col + 0.5) * T, y1 = (row + 0.5) * T;
  ctx.save();
  if (n > 0) {
    const half = 19;
    const rx = Math.min(x0, x1) - (dx ? 0 : half), ry = Math.min(y0, y1) - (dy ? 0 : half);
    const rw = Math.abs(x1 - x0) + (dx ? 0 : half * 2), rh = Math.abs(y1 - y0) + (dy ? 0 : half * 2);
    rr(ctx, rx, ry, rw, rh, 6);
    ctx.globalAlpha = 0.42 + 0.14 * pulse;
    ctx.fillStyle = HOT;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.5;
    hatch(ctx, rx, ry, rw, rh, '#ff8a96', t * 26, 4, 14);
    ctx.restore();
    ctx.globalAlpha = 1;
    rr(ctx, rx, ry, rw, rh, 6);
    ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = HOT_PALE; ctx.lineWidth = 2; ctx.stroke();
    for (let k = 1; k <= n; k++) {
      const cx = x0 + dx * k * T, cy = y0 + dy * k * T;
      const lit = progress * n >= k - 1;
      ctx.globalAlpha = lit ? 1 : 0.45;
      ctx.beginPath();
      ctx.moveTo(cx - dx * 7 - dy * 11, cy - dy * 7 + dx * 11);
      ctx.lineTo(cx + dx * 6, cy + dy * 6);
      ctx.lineTo(cx - dx * 7 + dy * 11, cy - dy * 7 - dx * 11);
      strokeInk(ctx, '#fff1f2', 4, 1.6);
    }
    ctx.globalAlpha = 1;
    // Stop cap.
    if (dx) rr(ctx, x1 + dx * 22 - 4, y1 - 24, 8, 48, 3); else rr(ctx, x1 - 24, y1 + dy * 22 - 4, 48, 8, 3);
    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = pulse > 0.5 ? '#fff1f2' : HOT; ctx.fill();
  }
  ctx.restore();
  drawReticle(ctx, x0, y0, t, progress, 0.3);
}

export function drawBossFloorWarnings(ctx: Ctx, game: Game, b: Boss, alpha: number) {
  if (b.hp <= 0) return;
  const charging = b.attack === 'charge' && (b.state === 'telegraph' || b.state === 'rush');
  const kicking = b.attack === 'kick' && (b.state === 'telegraph' || b.state === 'rush');
  const forging = b.attack === 'forge' && (b.state === 'telegraph' || b.state === 'flight');
  if (!charging && !kicking && !forging) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  const duration = b.attack === 'forge' ? BOSS.forgeWarning : b.attack === 'kick' ? BOSS.kickWarning : BOSS.chargeWarning;
  const progress = b.state === 'telegraph' ? clamp01(1 - b.timer / duration) : 1;
  if (charging) drawChargeLane(ctx, game, b, bx, by, progress);
  else if (kicking) drawKickLane(ctx, game, b, progress);
  else {
    const tight = b.state === 'flight' ? clamp01(1 - b.timer / BOSS.flight) : 0;
    for (const mark of b.marks) drawReticle(ctx, (mark.col + 0.5) * T, (mark.row + 0.5) * T, game.time, progress, tight);
  }
}

const ATTACK_LABELS = { forge: 'FORGE DROP', kick: 'BOILER KICK', charge: 'PRESSURE CHARGE' } as const;

/** Attack name tag in the shared banner style (dark panel, accent stroke + top bar, uppercase mono). */
function drawAttackTag(ctx: Ctx, label: string, cx: number, cy: number, accent: string, remaining: number, t: number) {
  ctx.save();
  ctx.font = '800 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  (ctx as Ctx & { letterSpacing: string }).letterSpacing = '1px';
  const tw = ctx.measureText(label).width;
  const w = Math.ceil(tw + 46), h = 26;
  const x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
  rr(ctx, x, y, w, h, 6);
  ctx.fillStyle = 'rgba(11,20,27,0.94)';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, w, 3);
  // Remaining wind-up as a thin bar along the bottom.
  ctx.globalAlpha = 0.85;
  ctx.fillRect(x, y + h - 3, w * clamp01(remaining), 3);
  ctx.restore();
  rr(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 5.5);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Warning glyph.
  const gx = x + 15, gy = y + h / 2 + 1;
  const on = Math.sin(t * 18) > -0.2;
  pts(ctx, [gx, gy - 7, gx + 7.5, gy + 6, gx - 7.5, gy + 6]);
  ctx.lineJoin = 'round';
  ctx.fillStyle = on ? accent : '#7a1a26';
  ctx.fill();
  ctx.fillStyle = '#0b141b';
  ctx.fillRect(gx - 1, gy - 3, 2, 5);
  ctx.fillRect(gx - 1, gy + 3, 2, 1.6);
  ctx.fillStyle = '#ffeef0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 28, y + h / 2 + 1);
  ctx.restore();
}

/** Red "!" badge with a chevron tail hovering over the player when they stand in the danger zone. */
function drawAlertMarker(ctx: Ctx, x: number, y: number, t: number) {
  const bob = Math.sin(t * 14) * 2;
  const s = 1 + 0.08 * Math.abs(Math.sin(t * 9));
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.roundRect(-10, -26, 20, 19, 5);
  ctx.moveTo(-6, -8); ctx.lineTo(0, 0); ctx.lineTo(6, -8);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = HOT;
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-10, -26, 20, 19, 5);
  ctx.strokeStyle = HOT_PALE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s, s);
  text(ctx, '!', 0, -11.5, 15, '#ffffff', 'center', 800);
  ctx.restore();
  bloom(ctx, x, y - 14 + bob, 22, HOT, 0.5);
}

export function drawBossOverlays(ctx: Ctx, game: Game, b: Boss, alpha: number) {
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  const t = game.time;
  if (b.hp <= 0) {
    // The crown pops off in a tumbling arc.
    const d = Math.max(0, game.clearAge);
    const u = d - CROWN_POP;
    if (u >= 0 && d < STAGING.bossDeath) {
      const x = bx + 80 * u, y = by - 66 - 300 * u + 380 * u * u;
      ctx.save();
      ctx.globalAlpha = clamp01((STAGING.bossDeath - d) / 0.12);
      bloom(ctx, x, y, 38, K.goldLight, 0.55);
      ctx.translate(x, y);
      ctx.scale(1.15, 1.15);
      drawCrown(ctx, 0, 0, u * 7);
      ctx.restore();
    }
    return;
  }
  if (b.state === 'flight') {
    // Forged bombs arc from the furnace to their marks, trailing sparks.
    const k = clamp01(1 - b.timer / BOSS.flight);
    for (const mark of b.marks) {
      const mx = (mark.col + 0.5) * T, my = (mark.row + 0.5) * T;
      for (let i = 3; i >= 0; i--) {
        const kk = Math.max(0, k - i * 0.06);
        const x = lerp(bx, mx, kk), y = lerp(by, my, kk) - Math.sin(kk * Math.PI) * 80;
        if (i > 0) { bloom(ctx, x, y, 14 - i * 2, '#ff8a3a', 0.5 - i * 0.1); continue; }
        oval(ctx, x, lerp(by, my, kk) + 12, 10 * (0.5 + kk * 0.5), 4, P.shadow);
        drawBombShell(ctx, x, y, 11, OWNER_COLORS[3], 0.4);
      }
    }
  }
  if (b.state === 'telegraph' || b.state === 'flight' || (b.state === 'rush' && b.attack === 'charge')) {
    const duration = b.attack === 'forge' ? BOSS.forgeWarning : b.attack === 'kick' ? BOSS.kickWarning : BOSS.chargeWarning;
    const remaining = b.state === 'telegraph' ? clamp01(b.timer / duration) : 0;
    const above = by - 120;
    const y = above >= 16 ? above : by + 66;
    drawAttackTag(ctx, ATTACK_LABELS[b.attack], bx, y, HOT, remaining, t);
    // Warn the player when they stand inside the attack.
    let danger = false;
    if (b.attack === 'charge') danger = playerInCharge(game, b, planCharge(game, b));
    else if (b.attack === 'forge') danger = !game.dead && b.marks.some(m => overlapsTile(game.player.x, game.player.y, m.col, m.row));
    else if (b.attack === 'kick' && !game.dead) {
      const path = kickPath(game, b);
      if (path) for (let k = 1; k <= path.n && !danger; k++) {
        danger = overlapsTile(game.player.x, game.player.y, path.mark.col + path.dx * k, path.mark.row + path.dy * k);
      }
    }
    if (danger) drawAlertMarker(ctx, game.player.x, game.player.y - 50, t);
  }
  if (b.phaseFlash > 0) {
    const k = b.phaseFlash / 0.35;
    ctx.save();
    ctx.globalAlpha = k;
    circ(ctx, bx, by - 10, 50 + (1 - k) * 46);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }
}
