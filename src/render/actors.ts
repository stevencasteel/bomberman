import {
  CONFIG as C, DIRECTIONS, PALETTE as P, OWNER_COLORS, STAGING, type Direction,
} from '../config';
import type { Bomb, Game, Pickup } from '../game';
import type { Minion } from '../ai';
import { RIVAL, footprint, occupied, type Rival } from '../rivals';
import { BOSS, type Boss } from '../boss';
import { clearCircle, overlapsTile } from '../collision';
import { type Ctx, TAU, T, ARENA_W, ARENA_H, oval, lerp, clamp01, rgb } from './draw';

// ---------------------------------------------------------------------------------------------
// Ink-and-fill painting kit. Every character part is a path stroked with a 2px near-black outline
// (drawn at double width under the fill) so silhouettes read on any floor, in any flame.
// ---------------------------------------------------------------------------------------------

const INK = '#0a0d12';
/**
 * Boss body/movement threat language (binding across tracks): hazard yellow with black diagonal
 * stripes and a white outline, black/white chevrons. Blast footprints own red; decoration owns amber.
 */
const HAZ = '#ffd23a';
const HAZ_GLOW = '#ffcf3a';
const WHITE = '#ffffff';

let inkColor = INK;
let inkBoost = 0;
let tintColor: string | null = null;
/** Partial tint: every hex fill shifts this far toward `shiftColor` while the ink stays black. */
let shiftK = 0;
let shiftColor = INK;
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
  ctx.fillStyle = tintColor ?? shifted(fill);
  ctx.fill();
}
function shifted<F extends string | CanvasGradient>(fill: F): F | string {
  return shiftK > 0 && typeof fill === 'string' && fill[0] === '#' ? mix(fill, shiftColor, shiftK) : fill;
}
/** Fill the current path regardless of tint (identity details that must survive a hit flash). */
function solid(ctx: Ctx, fill: string) {
  ctx.fillStyle = fill;
  ctx.fill();
}
/** Fill the current path without an outline (details); skipped under a tint so flashes stay solid. */
function flat(ctx: Ctx, fill: string | CanvasGradient) {
  if (tintColor) return;
  ctx.fillStyle = shifted(fill);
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
// Hazard tape: yellow with 45° black stripes, one seamless tile rasterized once.
const HAZ_PERIOD = 20;
const HAZ_RES = 3;
let hazardTile: HTMLCanvasElement | null = null;
const hazardPatterns = new WeakMap<Ctx, CanvasPattern>();
/** Hazard-stripe fill for world-space paths; `shift` scrolls the stripes (world units). */
function hazardPattern(ctx: Ctx, shift = 0): CanvasPattern {
  let p = hazardPatterns.get(ctx);
  if (!p) {
    if (!hazardTile) {
      hazardTile = document.createElement('canvas');
      hazardTile.width = hazardTile.height = HAZ_PERIOD * HAZ_RES;
      const g = hazardTile.getContext('2d')!;
      g.scale(HAZ_RES, HAZ_RES);
      g.fillStyle = HAZ;
      g.fillRect(0, 0, HAZ_PERIOD, HAZ_PERIOD);
      const P2 = HAZ_PERIOD, H = P2 / 2;
      g.fillStyle = '#111318';
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(H, 0); g.lineTo(0, H); g.closePath();
      g.moveTo(P2, 0); g.lineTo(0, P2); g.lineTo(H, P2); g.lineTo(P2, H); g.closePath();
      g.fill();
    }
    p = ctx.createPattern(hazardTile, 'repeat')!;
    hazardPatterns.set(ctx, p);
  }
  p.setTransform(new DOMMatrix([1 / HAZ_RES, 0, 0, 1 / HAZ_RES, ((shift % HAZ_PERIOD) + HAZ_PERIOD) % HAZ_PERIOD, 0]));
  return p;
}
/** Ink under a white rim along the current path: the outline every boss threat shape wears. */
function hazardOutline(ctx: Ctx, w = 2.4) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = w + 3.4;
  ctx.stroke();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = w;
  ctx.stroke();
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
    const ink = inkColor, tint = tintColor, boost = inkBoost, sk = shiftK;
    inkColor = INK; tintColor = null; inkBoost = 0; shiftK = 0; baking = true;
    draw(c);
    inkColor = ink; tintColor = tint; inkBoost = boost; shiftK = sk; baking = false;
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

/** Bomb Up wears steel-white (never the Stoker's cyan): pale rim, dark bomb, ember spark. */
const PICKUP_STEEL = '#e8eef5';
export const PICKUP_COLORS: Record<Pickup['kind'], string> = {
  bomb: PICKUP_STEEL, fire: P.pickupFire, speed: P.pickupSpeed, heart: P.pickupHeart, remote: P.pickupRemote,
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
    // Dark iron bomb with a steel-white rim and sheen, its fuse lit by an ember spark.
    ctx.beginPath();
    ctx.moveTo(4, -6);
    ctx.quadraticCurveTo(7, -11, 10, -11);
    strokeInk(ctx, P.fuseCord, 2, 1.3);
    rr(ctx, 1, -9, 6, 5, 1.5);
    inked(ctx, '#9fb0ba', 1.3);
    circ(ctx, -1, 2, 8.5);
    inked(ctx, '#26313b', 1.4);
    circ(ctx, -1, 2, 8.5);
    ctx.save(); ctx.clip();
    ell(ctx, -2, -2.5, 7, 4.4); flat(ctx, 'rgba(214,228,238,0.32)');
    rr(ctx, -10, 5, 20, 2.6, 0); flat(ctx, 'rgba(232,238,245,0.22)');
    ctx.restore();
    circ(ctx, -1, 2, 7.4);
    if (!tintColor) { ctx.strokeStyle = PICKUP_STEEL; ctx.lineWidth = 1.3; ctx.stroke(); }
    ell(ctx, -4.2, -1.8, 2.6, 1.7, -0.6); flat(ctx, '#ffffff');
    // Ember spark at the fuse tip.
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 4 + 0.4;
      ctx.moveTo(10.5 - Math.cos(a) * 5, -11.5 - Math.sin(a) * 5);
      ctx.lineTo(10.5 + Math.cos(a) * 5, -11.5 + Math.sin(a) * 5);
    }
    if (!tintColor) { ctx.strokeStyle = '#ff9a3a'; ctx.lineWidth = 1.3; ctx.stroke(); }
    circ(ctx, 10.5, -11.5, 3); flat(ctx, '#ff8a2a');
    circ(ctx, 10.5, -11.5, 1.6); flat(ctx, '#fff3c0');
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

/**
 * Everything an actor paints (bodies, bombs, fuse sparks, HP bars) stays inside the arena frame: the
 * pipe header band (y < 16) and the outer rails belong to the wall, which actors stand in front of.
 */
const ACTOR_CLIP = { x0: 16, y0: 16, x1: ARENA_W - 16, y1: ARENA_H - 16 } as const;

export function drawActors(ctx: Ctx, game: Game, alpha: number) {
  const list: { y: number; draw: () => void }[] = [];
  /** Drawn after every body (HP bars under the feet must never be hidden by a neighbour). */
  const above: (() => void)[] = [];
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
    // A rival reeling from a hit draws over every other body so the hit always reads.
    const reeling = r.hp > 0 && r.invulnerability > 0;
    list.push({ y: reeling ? 1e6 + y : y + 2, draw: () => drawRival(ctx, game, r, x, y, above) });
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
  ctx.save();
  ctx.beginPath();
  ctx.rect(ACTOR_CLIP.x0, ACTOR_CLIP.y0, ACTOR_CLIP.x1 - ACTOR_CLIP.x0, ACTOR_CLIP.y1 - ACTOR_CLIP.y0);
  ctx.clip();
  for (const item of list) item.draw();
  for (const draw of above) draw();
  ctx.restore();
  inkColor = INK;
  inkBoost = 0;
  tintColor = null;
  shiftK = 0;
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
  g.addColorStop(0, mix('#7f99aa', '#ffd08a', heat));
  g.addColorStop(0.5, mix('#364b58', '#e0452e', heat));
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
  // Brushed-steel top: a broad pale sheen across the upper dome so the shell's shape reads even
  // where the floor is as dark as the iron.
  const sheen = ctx.createLinearGradient(bx, by - R, bx, by - R * 0.15);
  sheen.addColorStop(0, heat > 0.5 ? 'rgba(255,236,200,0.7)' : 'rgba(226,238,246,0.72)');
  sheen.addColorStop(1, 'rgba(226,238,246,0)');
  ell(ctx, bx - R * 0.08, by - R * 0.5, R * 0.8, R * 0.46);
  ctx.fillStyle = sheen;
  ctx.fill();
  ctx.restore();
  // Pale rim all round, just inside the ink, brightest along the lit upper edge.
  ctx.lineCap = 'round';
  circ(ctx, bx, by, R - 1.1);
  ctx.strokeStyle = heat > 0.5 ? 'rgba(255,214,170,0.8)' : 'rgba(196,214,226,0.9)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = heat > 0.5 ? '#ffe7b8' : '#e8f3fa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, by, R - 1.6, Math.PI * 0.95, Math.PI * 1.75);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${rgb(owner)},0.9)`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(bx, by, R - 1.6, Math.PI * 0.08, Math.PI * 0.55);
  ctx.stroke();
  ell(ctx, bx - R * 0.38, by - R * 0.44, R * 0.24, R * 0.14, -0.7);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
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
// Minions: one soot-gremlin family in two silhouettes and two hue families. Valve-imps are squat,
// wide and hot magenta-pink with a spinning brass valve-wheel crest and stubby horns; piston-imps are
// tall, narrow and acid lime with piston rings and twin exhaust pipes that puff smoke.
// ---------------------------------------------------------------------------------------------

/**
 * Valve-imps are hot magenta-pink (never the red of a blast hatch); piston-imps are acid lime. Both
 * hues belong to no other entity, pickup or decoration.
 */
export const MINION_COLORS = ['#ff4fd0', '#9be34a'] as const;
const MINION_DARK = ['#8a1f6e', '#3f7a1c'] as const;
/** Mouth well and feet, tinted per family so each imp keeps a dark core of its own hue. */
const MINION_SOOT = ['#2a0a22', '#0f1f08'] as const;
const MINION_FEET = ['#2a1026', '#16240d'] as const;
/** Per-variant eye height (body-local, origin at the body's bottom center) and cached sprite box. */
const MINION_LAYOUT = [
  { eyeY: -14, eyeR: 7.4, box: [-24, -36, 48, 40] },
  { eyeY: -19, eyeR: 6.2, box: [-20, -48, 40, 54] },
] as const;
/** Piston-imp spring: rest length under the canister and how far a hop stretches it. */
const SPRING = { rest: 7, stretch: 8 } as const;

function drawMinion(ctx: Ctx, game: Game, m: Minion, mx: number, my: number) {
  const v = m.id % 2;
  const body = MINION_COLORS[v], dark = MINION_DARK[v], L = MINION_LAYOUT[v];
  if (m.dead) {
    const t = m.deathAge;
    if (t < 0.07) {
      // Squashed flat with a hot rim, then it pops.
      const k = t / 0.07;
      const w = v === 0 ? 34 : 26;
      rr(ctx, mx - w / 2 - k * 4, my - 6 + k * 8, w + k * 8, Math.max(3, (v === 0 ? 18 : 24) * (1 - k)), 6);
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
    // Its crest spins off upward: the valve wheel, or an exhaust pipe.
    const wy = my - 20 - u * 46 + u * u * 40;
    ctx.save();
    ctx.translate(mx + u * 18, wy);
    ctx.rotate(u * 14);
    if (v === 0) drawValveWheel(ctx, 0, 0, 5);
    else { rr(ctx, -3, -7, 6, 14, 2); inked(ctx, '#4a525c', 1.4); }
    ctx.restore();
    ctx.restore();
    return;
  }
  const hop = Math.abs(Math.sin(game.time * (v === 0 ? 9 : 7) + m.id * 1.3));
  const bob = -hop * (v === 0 ? 4 : 5);
  const sq = 1 + (1 - hop) * (v === 0 ? 0.12 : 0.08);
  const step = Math.sin(game.time * 18 + m.id) * 2;
  const scale = deviceScale(ctx, 1.1);
  oval(ctx, mx, my + 12, (v === 0 ? 16 : 11) - hop * 3, 4.5, P.shadow);
  let baseY = my + 10 + bob * 0.6;
  if (v === 0) {
    // Stubby feet stay planted while the blob hops.
    const feet = sprite('minion-foot-0', scale, -5, -4, 10, 8, c => { rr(c, -4, -3, 8, 6, [2, 2, 3, 3]); inked(c, MINION_FEET[0], 1.6); });
    blit(ctx, feet, mx - 7, my + 10 + step * 0.4);
    blit(ctx, feet, mx + 7, my + 10 - step * 0.4);
  } else {
    // The canister bounces on one coiled spring over a round foot pad.
    const len = SPRING.rest + hop * SPRING.stretch;
    baseY = my + 9 - len;
    drawImpSpring(ctx, mx, my + 10, len);
  }
  // Body (cached), squashed around its base.
  ctx.save();
  ctx.translate(mx, baseY);
  ctx.scale(sq, 1 / Math.sqrt(sq));
  const [bx0, by0, bw, bh] = L.box;
  blit(ctx, sprite(`minion-${v}`, scale, bx0, by0, bw, bh, c => (v === 0 ? drawValveImpBody : drawPistonImpBody)(c, body, dark)), 0, 0);
  // One big eye that tracks the player.
  const dx = game.player.x - mx, dy = game.player.y - my, d = Math.max(1, Math.hypot(dx, dy));
  const ex = (dx / d) * 2.4, ey = L.eyeY + (dy / d) * 2.4;
  circ(ctx, ex, ey, 3.3);
  ctx.fillStyle = v === 0 ? '#1e0818' : '#0c1806';
  ctx.fill();
  circ(ctx, ex - 1.2, ey - 1.3, 1.1);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  if (v === 0) {
    // Spinning valve-wheel crest.
    ctx.translate(0, -33);
    ctx.rotate(game.time * 4 + m.id);
    blit(ctx, sprite('valve-wheel', scale, -8, -8, 16, 16, c => drawValveWheel(c, 0, 0, 5.4)), 0, 0);
  } else {
    // Exhaust puffs from both pipes.
    const alpha = ctx.globalAlpha;
    for (const [px, side] of [[-6.5, -1], [6.5, 1]] as const) {
      for (let k = 0; k < 2; k++) {
        const u = (game.time * 1.6 + k * 0.5 + m.id * 0.31 + (side > 0 ? 0.25 : 0)) % 1;
        const r = 2.5 + u * 5;
        ctx.globalAlpha = alpha * (1 - u) * 0.75;
        ctx.drawImage(puffSprite('#5e5257'), px + side * u * 4 - r * 1.4, -46 - u * 12 - r * 1.4, r * 2.8, r * 2.8);
      }
    }
    ctx.globalAlpha = alpha;
  }
  ctx.restore();
}

/** Squat round valve-imp blob (origin at the body's bottom center): stubby horns, wide fanged grin. */
function drawValveImpBody(c: Ctx, body: string, dark: string) {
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
function drawPistonImpBody(c: Ctx, body: string, dark: string) {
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
function drawImpSpring(ctx: Ctx, x: number, floor: number, len: number) {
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
  // Overalls: electric azure, a hue no tile, crate, rival or minion uses (the head keeps the HUD palette).
  teal: '#3d8cff', tealDark: '#2152c4', belt: '#0b1a44', boot: '#262b33', bootLight: '#4a525e', glove: '#eef6f8',
  iron: '#3c434c', ironLight: '#66717c',
  lensRim: '#0b6584', lens: '#4cf0ff', lensHi: '#d2fdff',
  // Back-mounted pressure tank: dark steel so the cyan vents carry the read (never brass/orange).
  tank: '#2b3a46', tankLight: '#557080',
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
      inked(ctx, S.tank, 1.6);
      for (const sy of [-6.5, -2.5]) { rr(ctx, x - 12.8, hy + sy, 4.6, 2, 1); flat(ctx, S.lens); }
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
    // Pressure tank on the back: dark steel with cyan-lit vents (the Stoker reads cyan from behind too).
    rr(ctx, x - 7, hy - 9, 14, 14, 4);
    inked(ctx, S.tank, 1.6);
    rr(ctx, x - 5.5, hy - 7.8, 11, 2.2, 1.1); flat(ctx, S.tankLight);
    for (const sy of [-4, 0]) {
      rr(ctx, x - 4.8, hy + sy, 9.6, 2.4, 1.2); flat(ctx, S.lens);
      rr(ctx, x - 3.4, hy + sy + 0.6, 6.8, 0.9, 0.45); flat(ctx, S.lensHi);
    }
    drawChimney(ctx, x - 7, hy);
    drawPilot(ctx, x - 7, hy - 38, pose.time, 0, 1 + pose.cheer * 0.8);
    drawStokerHeadShell(ctx, x, hy);
    // Rear lamp: a brass-rimmed vent housing glowing cyan through three slats.
    rr(ctx, x - 9.5, hy - 28, 19, 14, 4.5);
    inked(ctx, S.brass, 1.5);
    rr(ctx, x - 7.5, hy - 26, 15, 10, 3);
    flat(ctx, S.lensRim);
    for (let i = 0; i < 3; i++) {
      rr(ctx, x - 6, hy - 25 + i * 3.1, 12, 2.1, 1); flat(ctx, S.lens);
      rr(ctx, x - 4.5, hy - 24.6 + i * 3.1, 9, 0.8, 0.4); flat(ctx, S.lensHi);
    }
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
  const roar = 1 + pose.cheer * 0.8;
  const lens = (lx: number, ly: number) => {
    bloom(ctx, lx, ly, 32, '#38e6ff', 0.72 * pulse);
    bloom(ctx, lx, ly, 13, '#d8fdff', 0.6 * pulse);
  };
  if (facing === 'left' || facing === 'right') {
    mirrored(ctx, x, facing === 'left', () => {
      const lean = pose.moving ? 1 : 0;
      drawPilot(ctx, x - 6 + lean, hy - 38, pose.time, pose.moving ? -2.5 : 0, roar);
      lens(x + 8 + lean, hy - 19);
    });
    return;
  }
  if (facing === 'up') {
    drawPilot(ctx, x - 7, hy - 38, pose.time, 0, roar);
    bloom(ctx, x, hy - 21, 28, '#38e6ff', 0.6 * pulse);
    bloom(ctx, x, hy - 21, 11, '#c8fbff', 0.4 * pulse);
    bloom(ctx, x, hy - 2, 16, '#38e6ff', 0.4 * pulse);
    return;
  }
  drawPilot(ctx, x + 7, hy - 38, pose.time, 0, roar);
  lens(x, hy - 19);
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

let rimMask: HTMLCanvasElement | null = null;
let rimBand: HTMLCanvasElement | null = null;
/**
 * Rim light just inside the dark outline (baked into a sprite): the silhouette's fills, minus a copy
 * shifted away from the light, leave a thin band on the lit edges. White key light from the upper
 * left, cyan kicker on the lower right: the Stoker is the only entity lit this way.
 */
function addRimLight(c: Ctx, draw: (c: Ctx) => void, scale: number, cool = false) {
  const w = c.canvas.width, h = c.canvas.height;
  if (!rimMask || !rimBand) { rimMask = document.createElement('canvas'); rimBand = document.createElement('canvas'); }
  for (const cv of [rimMask, rimBand]) { if (cv.width < w) cv.width = w; if (cv.height < h) cv.height = h; }
  const mask = rimMask, bandCanvas = rimBand;
  const m = mask.getContext('2d')!;
  m.setTransform(1, 0, 0, 1, 0, 0);
  m.clearRect(0, 0, mask.width, mask.height);
  m.setTransform(c.getTransform());
  const ink = inkColor, tint = tintColor;
  inkColor = 'rgba(0,0,0,0)'; tintColor = '#ffffff';
  draw(m);
  inkColor = ink; tintColor = tint;
  const band = bandCanvas.getContext('2d')!;
  const d = 1.6 * scale;
  const pass = (color: string, ox: number, oy: number, alpha: number) => {
    band.setTransform(1, 0, 0, 1, 0, 0);
    band.globalCompositeOperation = 'source-over';
    band.clearRect(0, 0, bandCanvas.width, bandCanvas.height);
    band.drawImage(mask, 0, 0);
    band.globalCompositeOperation = 'destination-out';
    band.drawImage(mask, ox, oy);
    band.globalCompositeOperation = 'source-in';
    band.fillStyle = color;
    band.fillRect(0, 0, bandCanvas.width, bandCanvas.height);
    band.globalCompositeOperation = 'source-over';
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = alpha;
    c.drawImage(bandCanvas, 0, 0);
    c.restore();
  };
  // Seen from behind there is no lens to carry the cyan, so the whole rim turns cyan.
  pass(cool ? '#b8fbff' : '#ffffff', d, d * 1.2, 1);
  pass(cool ? '#2fe6ff' : '#6ff6ff', cool ? -d * 1.1 : -d * 1.05, cool ? -d * 0.6 : -d * 0.45, 1);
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
  // Player locator: a soft cyan pool and a thick saturated cyan ring under the feet.
  const ring = 0.5 + 0.5 * Math.sin(t * 4.2);
  ctx.save();
  ctx.translate(x, y + 12);
  ctx.scale(1, 0.38);
  bloom(ctx, 0, 0, 36 + ring * 4, '#2fe6ff', 0.3 + 0.12 * ring);
  ctx.restore();
  if (protectedNow) drawShield(ctx, game, x, y, true);
  else {
    ell(ctx, x, y + 12, 19 + ring * 1.2, 7.2 + ring * 0.45);
    ctx.strokeStyle = 'rgba(6,10,14,0.8)';
    ctx.lineWidth = 6.6;
    ctx.stroke();
    ctx.strokeStyle = '#2ff0ff';
    ctx.lineWidth = 3.3;
    ctx.stroke();
    ctx.strokeStyle = `rgba(235,255,255,${0.3 + 0.45 * ring})`;
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(x, y + 13);
  // Bomb-placing pose: a quick crouch-and-plant squash.
  ctx.scale(1.12 * (1 + place * 0.07), 1.12 * (1 - place * 0.1));
  ctx.translate(-x, -(y + 13));
  const pose = { bob: bob + place * 2.5, stride: p.moving ? Math.sin(p.walk) : 0, reach: place, time: t, moving: p.moving, cheer };
  // Body from a per-pose sprite (cheering waves in 8 cached frames); pilot flame and lens light stay live.
  const wave = cheer > 0 ? Math.floor(((t * 14) % TAU) / TAU * 8) : 0;
  const still = {
    ...pose, bob: 0, stride: Math.round(pose.stride * 2) / 2, reach: Math.round(place * 2) / 2,
    cheer: cheer > 0 ? 1 : 0, time: cheer > 0 ? wave * TAU / 8 / 14 : 0,
  };
  const key = `stoker-${p.facing}-${still.stride}-${still.reach}-${p.moving ? 1 : 0}-${cheer > 0 ? `c${wave}` : 'n'}`;
  const scale = deviceScale(ctx, 1.16);
  if (game.stage === 1 && !blink) {
    // Boilerworks: a soft cyan aura just outside the ink line keeps the Stoker the clearest shape
    // against the steel-grey pillars (the furnace's warm floor already separates it in stage 2).
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * (0.5 + 0.08 * Math.sin(t * 4.2));
    blit(ctx, sprite(`${key}-aura`, scale, -32, -58, 64, 80, c => {
      tintColor = '#46ecff'; inkColor = '#46ecff'; inkBoost = 4.6;
      drawStoker(c, 0, 0, p.facing, still);
    }), x, y + pose.bob);
    ctx.globalAlpha = alpha;
  }
  if (blink) {
    // Solid body with a bright cyan halo around the ink outline (never see-through).
    blit(ctx, sprite(`${key}-halo`, scale, -32, -58, 64, 80, c => {
      tintColor = '#7ff6ff'; inkColor = '#7ff6ff'; inkBoost = 3.2;
      drawStoker(c, 0, 0, p.facing, still);
    }), x, y + pose.bob);
  }
  blit(ctx, sprite(key, scale, -32, -58, 64, 80, c => {
    drawStoker(c, 0, 0, p.facing, still);
    addRimLight(c, cc => drawStoker(cc, 0, 0, p.facing, still), scale, p.facing === 'up');
  }), x, y + pose.bob);
  drawStokerLive(ctx, x, y, p.facing, pose);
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
// Rivals: A = the Welder (steel-silver hunched body, round welding helmet with an ember-orange visor
// slit, gas tank on the back, leather apron), B = the Hood (violet cowl, twin horns, cloak). Neither
// shares the Stoker's head.
// ---------------------------------------------------------------------------------------------

const RIVAL_LOOK = {
  // The Welder: light steel body, gunmetal darks and ember-orange accents (value-separated from the
  // mid-value timber crates; the orange lives only in the visor, tank valve, straps and HP pips).
  // `flash` rims the reeling body; `hitShift`/`hitK` tint its parts (the Welder flashes white-hot so
  // its steel identity survives the hit, the Hood floods violet).
  1: { accent: '#ff8a3d', dark: '#4a5560', flash: '#ff7a2a', suit: '#c9d3dc', suitDark: '#4a5560', hitShift: '#fff4e6', hitK: 0.4 },
  2: { accent: '#ad7bff', dark: '#6b45c8', flash: '#8a3dff', suit: '#4a3383', suitDark: '#2f1f5a', hitShift: '#8a3dff', hitK: 0.62 },
} as const;
const WELDER = {
  steel: '#c9d3dc', steelLight: '#eef3f7', steelMid: '#97a4b0', gunmetal: '#4a5560', gunDark: '#2b323a',
  ember: '#ff8a3d', emberHot: '#ffd2a0', apron: '#2f2a2a', apronEdge: '#4a4140', visor: '#151a20',
} as const;
/** The Welder's glowing visor slit (body-local, origin at the tile center) for a facing. */
function welderSlit(facing: Direction) {
  if (facing === 'left' || facing === 'right') {
    const s = facing === 'left' ? -1 : 1;
    return { x: s * 13, y: -20, w: 5, h: 3.6 };
  }
  return { x: 0, y: -19.5, w: 17, h: 3.8 };
}
/** Tip of the Welder's torch (body-local), or null when the torch hand is out of view. */
function welderTorch(facing: Direction): [number, number] | null {
  if (facing === 'up') return null;
  if (facing === 'left' || facing === 'right') return [(facing === 'left' ? -1 : 1) * 21, -1];
  return [21, 6];
}

function drawWelder(ctx: Ctx, x: number, y: number, facing: Direction, stride: number, bob: number, t: number) {
  const W = WELDER;
  const hy = y + bob;
  const profile = facing === 'left' || facing === 'right';
  const back = facing === 'up';
  mirrored(ctx, x, facing === 'left', () => {
    const l = Math.max(0, stride) * 3, r = Math.max(0, -stride) * 3;
    // Gas tank strapped high on the back: peeks over the right shoulder from the front, dominates
    // the profile and back views (the hunched, round silhouette's signature bump).
    const tank = (tx: number, ty: number, tw: number, th: number) => {
      rr(ctx, tx, ty, tw, th, tw / 2); inked(ctx, W.gunmetal, 1.8);
      rr(ctx, tx + 2, ty + 3, 2.4, th - 7, 1.2); flat(ctx, W.steelMid);
      rr(ctx, tx, ty + th * 0.42, tw, 3, 0); flat(ctx, W.ember);
      rr(ctx, tx + tw / 2 - 3, ty - 3.5, 6, 4.5, 1.5); inked(ctx, W.ember, 1.4);
    };
    if (profile) tank(x - 21, hy - 30, 12, 26);
    else if (!back) tank(x + 6, hy - 32, 11, 18);
    // Boots.
    if (profile) {
      const sx = stride * 4;
      rr(ctx, x - 9 - sx, y + 5, 13, 9, [3, 5, 4, 3]); inked(ctx, '#1a1e24');
      rr(ctx, x - 5 + sx, y + 5 - Math.max(0, stride) * 2, 14, 9, [3, 5, 4, 3]); inked(ctx, W.gunDark);
      rr(ctx, x - 2 + sx, y + 6 - Math.max(0, stride) * 2, 8, 2, 1); flat(ctx, W.gunmetal);
    } else {
      rr(ctx, x - 13, y + 5 - l, 11, 9, [3, 3, 4, 4]); inked(ctx, W.gunDark);
      rr(ctx, x + 2, y + 5 - r, 11, 9, [3, 3, 4, 4]); inked(ctx, W.gunDark);
    }
    // Heavy gauntlets with ember cuffs.
    const glove = (gx: number, gy: number) => {
      circ(ctx, gx, gy, 5); inked(ctx, W.gunmetal, 1.8);
      rr(ctx, gx - 4.5, gy - 6.5, 9, 2.8, 1.2); flat(ctx, W.ember);
    };
    if (profile) glove(x - 8 - stride * 3, hy + 2);
    else if (back) { glove(x - 17, hy + 1 + stride * 2); glove(x + 17, hy + 1 - stride * 2); }
    else glove(x - 17, hy + 1 + stride * 2);
    // Rounded, hunched torso: a steel barrel wider at the shoulders.
    const tx = profile ? x + 1 : x;
    rr(ctx, tx - 15, hy - 13, 30, 21, [13, 13, 8, 8]); inked(ctx, W.steel);
    rr(ctx, tx + 5, hy - 11, 9, 17, [0, 11, 7, 0]); flat(ctx, W.steelMid);
    if (back) {
      // Back: ember harness straps (the tank itself rides over them, drawn after the helmet).
      rr(ctx, tx - 13, hy - 4, 26, 3, 1.5); flat(ctx, W.ember);
    } else {
      // Leather apron down the front with ember stitching.
      const ax = profile ? tx + 5 : tx;
      const aw = profile ? 7 : 10;
      pts(ctx, [ax - aw, hy - 6, ax + aw, hy - 6, ax + aw + 1.5, y + 8, ax - aw - 1.5, y + 8]);
      inked(ctx, W.apron, 1.6);
      rr(ctx, ax - aw + 1.5, hy - 5, aw * 2 - 3, 2, 1); flat(ctx, W.apronEdge);
      ctx.beginPath();
      ctx.moveTo(ax - aw + 2.5, hy - 2); ctx.lineTo(ax - aw + 1.5, y + 6);
      ctx.moveTo(ax + aw - 2.5, hy - 2); ctx.lineTo(ax + aw - 1.5, y + 6);
      if (!tintColor) { ctx.strokeStyle = W.ember; ctx.lineWidth = 1.1; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]); }
    }
    // Domed shoulder pauldrons the head sinks between.
    const pauldron = (px: number) => {
      ell(ctx, px, hy - 9, 7.5, 6.2); inked(ctx, W.steel, 1.8);
      ell(ctx, px - 1.5, hy - 11, 3.8, 2); flat(ctx, W.steelLight);
      circ(ctx, px, hy - 6.5, 1.1); flat(ctx, W.gunmetal);
    };
    if (profile) pauldron(tx - 3);
    else { pauldron(tx - 13); pauldron(tx + 13); }
    // Torch hand (front / profile): gauntlet gripping a short nozzle with an ember tip.
    const torch = welderTorch(facing === 'left' ? 'right' : facing);
    if (torch) {
      const [ex, ey] = torch;
      const gx = profile ? x + 10 + stride * 3 : x + 15, gy = profile ? hy + 3 : hy + 3 - stride * 2;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(x + ex, hy + ey);
      strokeInk(ctx, W.gunDark, 3.2, 1.6);
      glove(gx, gy);
      circ(ctx, x + ex, hy + ey, 2.2); solid(ctx, W.ember);
    }
    // Gunmetal collar ring separating the helmet from the steel body.
    const hx = profile ? x + 5 : x, hc = hy - 21;
    ell(ctx, hx - (profile ? 2 : 0), hy - 11.5, profile ? 8.5 : 10.5, 3.6); inked(ctx, W.gunmetal, 1.6);
    // Round welding helmet, set low and forward between the shoulders.
    ell(ctx, hx, hc, 13, 12.2); inked(ctx, W.steel);
    ell(ctx, hx - 3, hc + 6, 8, 4.5); flat(ctx, W.steelMid);
    rr(ctx, hx - (profile ? 5 : 2), hc - 12, 4, 9, 2); flat(ctx, W.gunmetal);
    ell(ctx, hx - 6, hc - 6.5, 4.2, 2.4, -0.5); flat(ctx, W.steelLight);
    if (back) {
      // Helmet back: an ember head strap and its buckle.
      rr(ctx, hx - 13, hc - 3, 26, 3.4, 1.2); flat(ctx, W.ember);
      rr(ctx, hx - 2.5, hc - 4, 5, 5.4, 1.2); flat(ctx, W.gunDark);
      // The gas tank rides high on the back, over the nape of the helmet.
      tank(tx - 7, hy - 17, 14, 24);
      return;
    }
    const slit = welderSlit(facing === 'left' ? 'right' : facing);
    if (profile) {
      // Hinge bolt, then the flat mask plate forming the helmet's front face.
      circ(ctx, hx - 5, hc + 1.5, 2); inked(ctx, W.gunmetal, 1.1);
      pts(ctx, [hx + 5, hc - 10, hx + 14.5, hc - 6, hx + 15, hc + 8, hx + 6, hc + 11.5]);
      inked(ctx, W.visor, 1.6); solid(ctx, W.visor);
    } else {
      for (const sd of [-1, 1]) { circ(ctx, hx + sd * 12.5, hc + 1.5, 2); inked(ctx, W.gunmetal, 1.1); }
      rr(ctx, hx - 11.5, hc - 6.5, 23, 13, 5); inked(ctx, W.visor, 1.6); solid(ctx, W.visor);
    }
    rr(ctx, x + slit.x - slit.w / 2, hy + slit.y - slit.h / 2, slit.w, slit.h, slit.h / 2); solid(ctx, W.ember);
    rr(ctx, x + slit.x - slit.w / 2 + 1.5, hy + slit.y - 0.7, Math.max(1.5, slit.w - 3), 1.4, 0.7); solid(ctx, W.emberHot);
    if (!tintColor) bloom(ctx, x + slit.x, hy + slit.y, 16, W.ember, 0.5 + 0.15 * Math.sin(t * 7));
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

function drawRival(ctx: Ctx, game: Game, r: Rival, rx: number, ry: number, above: (() => void)[]) {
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
  ctx.save();
  ctx.translate(x, y + 13);
  // The hunched Welder is drawn a touch larger so its round mass matches the Hood's tall cowl.
  const size = r.id === 1 ? 1.1 : 1;
  ctx.scale(size * (1 + squash * 0.16), size * (1 - squash * 0.14));
  ctx.translate(-x, -(y + 13));
  const rim = !flash && hit && Math.floor(age / 0.07) % 2 === 0;
  const strideQ = Math.round(stride * 2) / 2;
  const scale = deviceScale(ctx, 1.2);
  const pose = (c: Ctx) => {
    if (r.id === 1) drawWelder(c, 0, 0, facing, strideQ, 0, 0);
    else drawHood(c, 0, 0, facing, strideQ, 0, 0);
  };
  if (hit) {
    // Sticker outline so the hit body reads over a white-hot blast core and on dark floor alike: a
    // saturated accent rim outside a thick ink halo (no additive wash).
    blit(ctx, sprite(`rival${r.id}-${facing}-${strideQ}-rim`, scale, -36, -60, 72, 84, c => {
      tintColor = L.flash; inkColor = L.flash; inkBoost = 11;
      pose(c);
    }), x, y + bob);
    blit(ctx, sprite(`rival${r.id}-${facing}-${strideQ}-halo`, scale, -36, -60, 72, 84, c => {
      tintColor = INK; inkBoost = 7;
      pose(c);
    }), x, y + bob);
  }
  const body = sprite(`rival${r.id}-${facing}-${strideQ}-${flash ? 'f' : rim ? 'r' : 'n'}`, scale, -34, -58, 68, 80, c => {
    // Hit flash: every part shifts hard toward the saturated accent while the ink lines stay black,
    // so the parts (mask, fin, plates / cowl, horns, cloak) still read inside the flash.
    if (flash) { shiftK = L.hitK; shiftColor = L.hitShift; inkBoost = 1.2; } else if (rim) { inkColor = L.accent; inkBoost = 1.2; }
    pose(c);
    shiftK = 0;
    if (flash) {
      // Lower body a touch darker so the head silhouette stays the brightest read.
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(10,13,18,0.22)';
      c.fillRect(-34, -6, 68, 40);
      c.globalCompositeOperation = 'source-over';
      // Re-light the eyes / visor slit on top of the flood.
      if (facing !== 'up') {
        const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
        if (r.id === 1) {
          const s = welderSlit(facing);
          rr(c, s.x - s.w / 2 - 1, s.y - s.h / 2 - 0.5, s.w + 2, s.h + 1, s.h / 2); solid(c, WELDER.ember);
          rr(c, s.x - s.w / 2 + 1, s.y - 0.8, s.w - 2, 1.6, 0.8); solid(c, '#fff4dc');
        } else {
          for (const ex of side ? [side * 8] : [-4, 4]) { ell(c, ex, -19, 2.6, 1.5, 0); solid(c, '#fff0ff'); }
        }
      }
    }
  });
  blit(ctx, body, x, y + bob);
  if (facing !== 'up') {
    // Live glow: the Welder's visor slit, the Hood's eyes (brighter while reeling).
    const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
    const k = flash ? 1.5 : 1;
    if (r.id === 1) {
      const s = welderSlit(facing);
      bloom(ctx, x + s.x, y + bob + s.y, 18 * k, WELDER.ember, 0.62 + 0.15 * Math.sin(game.time * 7));
      bloom(ctx, x + s.x, y + bob + s.y, 7 * k, '#ffe0b8', 0.5);
      const tip = welderTorch(facing);
      if (tip) {
        const f = 0.8 + 0.2 * Math.abs(Math.sin(game.time * 41 + r.id));
        bloom(ctx, x + tip[0], y + bob + tip[1], 11 * f, WELDER.ember, 0.75);
        bloom(ctx, x + tip[0], y + bob + tip[1], 4.5 * f, '#fff4dc', 0.9);
      }
    }
    else bloom(ctx, x + side * 6, y + bob - 19, 15 * k, '#d46cff', 0.55 * (0.75 + 0.25 * Math.sin(game.time * 5 + 1)));
  }
  ctx.restore();
  if (hit && age < 0.16) drawImpactStar(ctx, x, y - 14, age / 0.16, L.accent);
  // HP bar anchored under the feet, drawn above every body (never mistaken for a bomb's marker).
  const barY = Math.min(ry + 23, ARENA_H - T - 4);
  above.push(() => drawRivalPips(ctx, r, rx, barY, L.accent, hit ? age : 9));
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

/** Compact HP bar centered on (x, y), just under the rival's shadow. */
function drawRivalPips(ctx: Ctx, r: Rival, x: number, y: number, color: string, hitAge: number) {
  const n = RIVAL.hp, pw = 8, ph = 4, gap = 2;
  const w = n * pw + (n - 1) * gap + 6, h = ph + 5;
  rr(ctx, x - w / 2, y - h / 2, w, h, 3);
  ctx.fillStyle = 'rgba(8,12,16,0.92)';
  ctx.fill();
  ctx.strokeStyle = `rgba(${rgb(color)},0.7)`;
  ctx.lineWidth = 1;
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const px = x - w / 2 + 3 + i * (pw + gap);
    rr(ctx, px, y - ph / 2, pw, ph, 1.5);
    ctx.fillStyle = i < r.hp ? color : '#2b3843';
    ctx.fill();
    if (i < r.hp) { rr(ctx, px + 1, y - ph / 2 + 0.5, pw - 2, 1.2, 0.6); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill(); }
  }
  // The pip just lost pops off and fades.
  if (hitAge < 0.45 && r.hp < n) {
    const u = hitAge / 0.45;
    const px = x - w / 2 + 3 + r.hp * (pw + gap) + pw / 2;
    const s = 1 + u * 1.1;
    ctx.save();
    ctx.globalAlpha = 1 - u;
    ctx.translate(px + u * 10, y + u * 6);
    ctx.scale(s, s);
    ctx.rotate(u * 1.2);
    rr(ctx, -pw / 2, -ph / 2, pw, ph, 1.5);
    inked(ctx, color, 1);
    ctx.restore();
    if (u < 0.5) bloom(ctx, px, y, 14, color, 0.8 * (1 - u * 2));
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

type BossPose = 'none' | 'charge' | 'forge' | 'kick';
type BossLook = {
  phase: number; t: number; stomp: number; armLift: number; eyes: number; furnace: number; cracks: number;
  vents: number; crown: boolean; lookX: number; dim: number; flash: string | null; flashAlpha: number;
  /** Intro ignition beat 0..1 (peaks as the furnace catches) and the warm backlight it leaves. */
  flare: number; backlight: number;
  /**
   * Attack anticipation: which wind-up pose and how far into it (0..1, quantized for the sprite cache),
   * the attack direction, and the upper body's offset over the planted feet (crouch / lean).
   */
  pose: BossPose; poseK: number; dirX: number; dirY: number; bodyX: number; bodyY: number;
  /** Furnace mouth thrown open (forge) and eyes narrowed to slits (charge), 0..1. */
  jaw: number; squint: number;
};

type Limb = { ax: number; ay: number; fx: number; fy: number; ang: number; s: number };
type Foot = { x: number; lift: number; rot: number; front: boolean };
function lerpAngle(a: number, b: number, k: number) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * k;
}
/** Kicking side for a kick wind-up: the foot nearer the bomb (right foot for vertical kicks). */
const kickSide = (look: BossLook) => (look.dirX !== 0 ? Math.sign(look.dirX) : 1);
/**
 * Limb layout for the current pose (body-local; arms relative to the upper body, feet to the floor).
 * Idle: piston arms hang at the sides. Forge: both fists hoisted high over the crown. Charge: fists
 * cocked back and out, elbows wide, feet spread and turned out. Kick: the kicking foot drawn back and
 * up, its arm swung back, the other arm thrown out for balance.
 */
function bossRig(look: BossLook): { arms: Limb[]; feet: Foot[] } {
  const k = look.poseK, lift = look.armLift, ks = kickSide(look);
  const arms: Limb[] = [], feet: Foot[] = [];
  for (const side of [-1, 1]) {
    // Phase 3: the left arm hangs limp, out past the torn flank (the wound stays in view).
    const limp = look.phase === 3 && side < 0;
    const idle: Limb = limp
      ? { ax: -53, ay: -26 - lift, fx: -61, fy: 12 - lift, ang: Math.PI / 2 + 0.25, s: 1 }
      : { ax: side * 50, ay: -26 - lift, fx: side * 50, fy: 7.5 - lift, ang: Math.PI / 2, s: 1 };
    let to = idle;
    if (look.pose === 'forge') to = { ax: side * 46, ay: -38, fx: side * 66, fy: -86, ang: -Math.PI / 2 + side * 0.4, s: 1.05 };
    else if (look.pose === 'charge') {
      // Pistons retracted, fists cocked back and out past the shoulder spikes (for a sideways charge
      // both fists sweep back behind the lean).
      const back = look.dirX !== 0 ? -look.dirX : side;
      to = look.dirX !== 0 && side === look.dirX
        ? { ax: side * 40, ay: -28, fx: side * 30, fy: -8, ang: Math.PI / 2 + back * 0.9, s: 0.9 }
        : { ax: side * 42, ay: -28, fx: back * 78, fy: -18, ang: back > 0 ? -0.15 : -Math.PI + 0.15, s: 0.95 };
    }
    else if (look.pose === 'kick') {
      // Winding up: the kicking side's arm swings back (up the screen), the other drops forward.
      to = side === ks
        ? { ax: side * 46, ay: -30, fx: side * 74, fy: -52, ang: side > 0 ? -0.9 : -Math.PI + 0.9, s: 0.95 }
        : { ax: side * 50, ay: -24, fx: side * 66, fy: 12, ang: Math.PI / 2 - side * 0.6, s: 1 };
    }
    arms.push({
      ax: lerp(idle.ax, to.ax, k), ay: lerp(idle.ay, to.ay, k), fx: lerp(idle.fx, to.fx, k), fy: lerp(idle.fy, to.fy, k),
      ang: lerpAngle(idle.ang, to.ang, k), s: lerp(1, to.s, k),
    });
    let x = side * 24.5, rot = 0, front = false;
    let fl = (side < 0 ? Math.max(0, look.stomp) : Math.max(0, -look.stomp)) * 5;
    if (look.pose === 'charge') { x += side * 16 * k; rot = side * 0.22 * k; front = k > 0.3; }
    else if (look.pose === 'forge') x += side * 4 * k;
    else if (look.pose === 'kick' && side === ks) { x += side * 30 * k; fl += 20 * k; rot = side * 0.55 * k; front = k > 0.3; }
    feet.push({ x, lift: fl, rot, front });
  }
  return { arms, feet };
}

function drawBossArm(c: Ctx, a: Limb) {
  const dx = a.fx - a.ax, dy = a.fy - a.ay, len = Math.hypot(dx, dy);
  c.save();
  c.translate(a.ax, a.ay);
  c.rotate(Math.atan2(dy, dx) - Math.PI / 2);
  rr(c, -6.5, 0, 13, len, 3); inked(c, K.iron, 2.5);
  rr(c, -2.5, 2, 5, Math.max(2, len - 6), 2); flat(c, '#b9c6cf');
  c.restore();
  c.save();
  c.translate(a.fx, a.fy);
  c.rotate(a.ang - Math.PI / 2);
  c.scale(a.s, a.s);
  rr(c, -13, -9.5, 26, 19, 7); inked(c, K.copperDark, 2.5);
  rr(c, -10, -7.5, 9, 5, 2.5); flat(c, K.copper);
  pts(c, [-12, 5.5, -7, 18.5, -2, 5.5]); inked(c, K.ironDark, 2);
  pts(c, [2, 5.5, 7, 18.5, 12, 5.5]); inked(c, K.ironDark, 2);
  c.restore();
}

function drawBossFoot(c: Ctx, f: Foot) {
  c.save();
  c.translate(f.x, 31.5 - f.lift);
  c.rotate(f.rot);
  rr(c, -17.5, -6.5, 35, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
  rr(c, -14.5, -4.5, 29, 3, 1.5); flat(c, K.ironLight);
  c.restore();
}

/** Boss reveal beats on stage age: eyes flicker on, the furnace catches in a flare, fully lit after. */
const REVEAL = { eyesOn: 0.12, eyesFull: 0.3, ignite: 0.34, flarePeak: 0.46, lit: 0.56 } as const;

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

function drawCrown(c: Ctx, x: number, y: number, rot: number, dented = false) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  // Dented (phase 3): the right inner point is knocked sideways, the right outer point folded down,
  // the band creased and one jewel lost.
  const tips = dented
    ? [[-34, -18], [-10, -26], [16, -21], [33, -11]] as const
    : [[-34, -18], [-10, -26], [10, -26], [34, -18]] as const;
  pts(c, [-30, 4, ...tips[0], -21, -8, ...tips[1], 0, -12, ...tips[2], dented ? 22 : 21, dented ? -6 : -8, ...tips[3], 30, 4]);
  inked(c, K.gold, 2.5);
  pts(c, [-30, 4, -34, -18, -28, -6, -10, -26, -12, -6]);
  flat(c, K.goldLight);
  if (dented) {
    // Crumpled right side: a shadowed fold down the bent points.
    pts(c, [6, -10, 16, -21, 15, -8]); flat(c, K.goldDark);
    pts(c, [23, -5, 33, -11, 29, 0]); flat(c, K.goldDark);
  }
  if (dented) pts(c, [-32, -4, 10, -4, 15, 0, 20, -4, 32, -4, 32, 6, 20, 6, 15, 2, 10, 6, -32, 6]);
  else rr(c, -32, -4, 64, 10, 3);
  inked(c, K.goldLight, 2);
  rr(c, -31, 1.5, 62, 3.5, 1.5);
  flat(c, K.goldDark);
  if (dented) {
    // The crease in the band.
    c.beginPath(); c.moveTo(10, -4); c.lineTo(15, 1); c.lineTo(20, -4);
    if (!tintColor) { c.strokeStyle = K.goldDark; c.lineWidth = 1.6; c.stroke(); }
  }
  for (const [px, py] of tips) {
    circ(c, px, py, 2.8);
    inked(c, K.goldLight, 1.4);
  }
  circ(c, 0, 1, 4.6);
  inked(c, K.ruby, 1.6);
  circ(c, -1.3, -0.4, 1.4);
  flat(c, '#ffd0c4');
  for (const sx of [-18, 18]) {
    circ(c, sx, 1, 2.6);
    if (dented && sx > 0) inked(c, '#1a0c08', 1.2);
    else inked(c, '#45d8c8', 1.2);
  }
  c.restore();
}

/** Shoulder/gauge/mouth layout shared by the armor, emissive and bloom passes (boss-local units). */
const KB = { shoulderX: 50, shoulderY: -30, eyeY: -35, mouthY: 3 } as const;

/**
 * Phase-3 damage geometry (body-local). The right smokestack is snapped at SNAP: a jagged stub stays
 * on the body venting fire, the capped top hangs bent over to the right. A plate is torn off the left
 * flank (HOLE, cutting into the barrel's outline) exposing the white-hot boiler core.
 */
const SNAP = { x: 38, y: -70, hingeX: 45, bend: 0.95 } as const;
const HOLE = [-50, -15, -44, -11, -38, -16, -33, -8, -35, 0, -32, 8, -34, 16, -31, 25, -38, 29, -43, 25, -49, 29, -53, 18, -57, 9, -52, 0, -56, -8] as const;
const CORE = { x: -44, y: 6, r: 10 } as const;

function drawSnappedStack(c: Ctx) {
  // Bent-over top: the capped section folds out to the right about a torn hinge on the stub's rim.
  c.save();
  c.translate(SNAP.hingeX, SNAP.y - 2);
  c.rotate(SNAP.bend);
  pts(c, [-14, 0, -12, -4, -9, -1, -6, -5, -3, -2, 0, -4, 0, -30, -14, -30]); inked(c, K.iron, 2.5);
  rr(c, -17, -35, 20, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -12, -28, 3, 24, 1.5); flat(c, K.ironLight);
  rr(c, -14, -18, 14, 3, 0); flat(c, K.ironDark);
  c.restore();
  // Jagged stub still riveted to the body; its torn mouth glows (live pass) and vents.
  pts(c, [31, -46, 31, -68, 34, -73, 37, -69, 40, -74, 42, -70, 45, -72, 45, -46]); inked(c, K.iron, 2.5);
  rr(c, 33, -66, 3, 18, 1.5); flat(c, K.ironLight);
  pts(c, [32, -69, 34, -71.5, 37, -68, 40, -72, 42, -69, 44, -70.5, 44, -67, 32, -66]); flat(c, '#1a0c08');
}

/** Torn flank plate (baked): the dark cavity and the plate edges curled back around it. */
function drawFlankWound(c: Ctx) {
  pts(c, HOLE); inked(c, '#1a0a08', 2.4);
  // Plate edges peeled back around the wound (lit copper lips); the outer one bends out past the hull.
  pts(c, [-44, -11, -38, -16, -33, -8, -29, -13, -33, -20, -41, -19]); inked(c, K.copperLight, 1.6);
  pts(c, [-31, 25, -38, 29, -43, 25, -41, 33, -30, 32]); inked(c, K.copper, 1.6);
  pts(c, [-53, 18, -57, 9, -64, 12, -62, 21]); inked(c, K.copperDark, 1.6);
}

/**
 * Glowing seams (live): plates splitting along their joins. Phase 2 splits the visor seam beside a few
 * plate cracks; phase 3 also splits the skirt band, the right flank and the brow.
 */
const SEAMS: readonly (readonly number[])[] = [
  [-27, -28, -7, -21, 7, -21, 31, -28],
  [-24, 20.5, 30, 20.5],
  [34, -13, 33, -2, 35, 6, 34, 17],
  [-20, -52, 26, -52],
];

/** Non-emissive armor, drawn at the origin into the boss layer. */
function drawBossArmor(c: Ctx, look: BossLook) {
  const rig = bossRig(look);
  const bx = look.bodyX, by = look.bodyY;
  // Smoke stacks behind the body.
  c.save();
  c.translate(bx, by);
  rr(c, -45, -90, 13, 44, 2); inked(c, K.iron, 2.5);
  rr(c, -48, -95, 19, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -43, -88, 3, 38, 1.5); flat(c, K.ironLight);
  rr(c, -45, -80, 13, 3, 0); flat(c, K.ironDark);
  if (look.phase === 3) drawSnappedStack(c);
  else {
    rr(c, 31, -100, 14, 54, 2); inked(c, K.iron, 2.5);
    rr(c, 28, -105, 20, 7, 2); inked(c, K.ironLight, 2);
    rr(c, 33, -98, 3, 48, 1.5); flat(c, K.ironLight);
    rr(c, 31, -86, 14, 3, 0); flat(c, K.ironDark);
  }
  c.restore();
  // Legs (hip rides with the body, foot planted or drawn up) and big riveted feet.
  for (const [i, side] of [-1, 1].entries()) {
    const f = rig.feet[i], hx = side * 22.5 + bx, hy = 10 + by, fy = 30 - f.lift;
    pts(c, [hx - 9.5, hy, hx + 9.5, hy, f.x + 9.5, fy, f.x - 9.5, fy]); inked(c, K.iron, 2.5);
    if (!f.front) drawBossFoot(c, f);
  }
  c.save();
  c.translate(bx, by);
  // Piston arms with clamp fists.
  for (const a of rig.arms) drawBossArm(c, a);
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
  // Furnace mouth recess (the jaw drops open for the forge).
  rr(c, -31, -13 - 2 * look.jaw, 62, 31 + 11 * look.jaw, 11);
  inked(c, '#170e10', 2.2);
  // Side vents (phase 3 tears the left one away with its plate).
  for (const side of [-1, 1]) {
    if (look.phase === 3 && side < 0) continue;
    rr(c, side * 39 - 4, -10, 8, 22, 2);
    inked(c, K.ironDark, 1.6);
  }
  if (look.phase === 3) drawFlankWound(c);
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
  if (look.crown) {
    // Charging, the King ducks his head like a bull: the crown sinks and tips toward the lane.
    const duck = look.pose === 'charge' ? look.poseK : 0;
    c.save();
    c.translate(0, -62 + 5 * duck);
    c.scale(1, 1 - 0.14 * duck);
    // Phase 3: the dented crown sits knocked askew.
    if (look.phase === 3) drawCrown(c, -4, 2, -0.22, true);
    else drawCrown(c, 0, 0, 0);
    c.restore();
  }
  c.restore();
}

/** Cached armor (plus baked phase heat) for the current pose; the wheel, needle and glow are live. */
function bossArmorSprite(look: BossLook, scale: number) {
  const stomp = Math.round(look.stomp * 2) / 2, lift = Math.round(look.armLift / 2) * 2, heat = Math.round(look.vents * 4) / 4;
  const pose = look.pose === 'none' || look.poseK <= 0 ? 'n' : `${look.pose}${look.poseK}${look.dirX}${look.dirY}`;
  const key = `boss-${look.phase}-${look.crown ? 1 : 0}-${stomp}-${lift}-${heat}-${pose}`;
  return sprite(key, scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, c => {
    const posed = { ...look, stomp, armLift: lift };
    drawBossArmor(c, posed);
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
    // Braced / raised feet stand in front of the crouched barrel, cold steel against the hot hull.
    for (const f of bossRig(posed).feet) if (f.front) drawBossFoot(c, f);
  }, bossSprites, 24);
}

function drawBossWheel(c: Ctx, look: BossLook) {
  c.save();
  c.translate(KB.shoulderX + look.bodyX, KB.shoulderY - 1 + look.bodyY);
  c.rotate(look.t * (0.6 + look.phase * 0.8));
  drawValveWheel(c, 0, 0, 6.5);
  c.restore();
}

/** Which plate cracks open per phase (indices into CRACKS); phase 3 adds the split seams on top. */
const CRACK_SETS: readonly (readonly number[])[] = [[0, 2, 4], [0, 2, 4], [0, 2, 4, 5]];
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
  const { t, phase, jaw } = look;
  const sx = KB.shoulderX, sy = KB.shoulderY;
  c.save();
  c.translate(look.bodyX, look.bodyY);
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
  // The forge throws the jaw open: the mouth grows downward, the grate swings away and the fire
  // goes white-hot.
  const top = my - 13 - 2 * jaw, h = 26 + 11 * jaw;
  if (f > 0) {
    const flick = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
    c.save();
    rr(c, -28, top, 56, h, 9);
    c.clip();
    c.globalAlpha = clamp01(f);
    const g = c.createLinearGradient(0, top, 0, top + h);
    g.addColorStop(0, mix(phase === 3 ? '#ff3a1a' : '#e2401c', '#ffb347', jaw));
    g.addColorStop(0.45, mix(phase === 1 ? '#ff9a3a' : '#ffb347', '#fff0c0', jaw));
    g.addColorStop(1, mix(phase === 3 ? '#fffbe0' : '#ffe9a0', '#ffffff', jaw));
    c.fillStyle = g;
    c.fillRect(-28, top, 56, h);
    // Licking tongues.
    c.fillStyle = jaw > 0.5 ? '#ffffff' : phase === 3 ? '#fff6d0' : '#ffd36a';
    c.globalAlpha = clamp01(f) * 0.85 * flick;
    const base = top + h + 1;
    for (let i = 0; i < 5; i++) {
      const x0 = -22 + i * 11, th = (9 + 6 * Math.abs(Math.sin(t * (9 + i) + i * 1.7))) * (1 + jaw);
      c.beginPath();
      c.moveTo(x0 - 5, base);
      c.quadraticCurveTo(x0 - 4, base - th * 0.6, x0 + Math.sin(t * 11 + i) * 2, base - th);
      c.quadraticCurveTo(x0 + 4, base - th * 0.6, x0 + 5, base);
      c.fill();
    }
    c.restore();
  }
  // Grate bars (retracting as the jaw opens) and copper fangs over the fire.
  const bar = 30 * (1 - jaw);
  if (bar > 1) for (let i = 0; i < 6; i++) { rr(c, -23 + i * 9, my - 15 - 2 * jaw, 3.4, bar, 1.2); c.fillStyle = '#2a1a1a'; c.fill(); }
  const fang = mix(K.copperLight, '#20120c', look.dim * 0.8);
  for (let i = 0; i < 6; i++) {
    pts(c, [-28 + i * 11.2, top - 3, -22.4 + i * 11.2, top + 8, -16.8 + i * 11.2, top - 3]);
    c.fillStyle = fang; c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  const low = top + h + 2;
  for (let i = 0; i < 5; i++) {
    pts(c, [-22 + i * 11, low, -17 + i * 11, low - 7, -12 + i * 11, low]);
    c.fillStyle = fang; c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  // Eyes (narrowed to hot slits while a charge winds up).
  if (look.eyes > 0) {
    const eye = phase === 1 ? '#ffd98a' : phase === 2 ? '#ffa23a' : '#ff4a3a';
    const core = phase === 3 ? '#fff2d6' : '#fff8e2';
    c.globalAlpha = clamp01(look.eyes);
    const lx = look.lookX, sq = look.squint * 5;
    for (const side of [-1, 1]) {
      pts(c, [side * 27 + lx, -41 + sq, side * 9 + lx, -33.5 + sq * 0.6, side * 9 + lx, -27, side * 27 + lx, -32.5]);
      c.fillStyle = eye; c.fill();
      pts(c, [side * 23 + lx, -37.5 + sq * 0.8, side * 11 + lx, -32 + sq * 0.4, side * 11 + lx, -29.5, side * 23 + lx, -33.5]);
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
  // Overpressure: phase 2 cracks a few plates; phase 3 splits the plate seams too.
  if (look.cracks > 0) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const hot = 0.8 + 0.2 * Math.sin(t * 13);
    const cracks = CRACK_SETS[phase - 1], n = cracks.length;
    const lines = [...cracks.map(i => CRACKS[i]), ...SEAMS.slice(0, phase === 3 ? SEAMS.length : 1)];
    for (const [k, p] of lines.entries()) {
      const seam = k >= n;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.strokeStyle = '#1e0804';
      c.lineWidth = seam ? 4.6 : 3.4;
      c.stroke();
      c.strokeStyle = mix('#ff4a12', '#ff9a3a', hot);
      c.lineWidth = seam ? 2.8 : 1.9;
      c.stroke();
      c.strokeStyle = '#ffd59a';
      c.lineWidth = seam ? 1.1 : 0.7;
      c.stroke();
    }
  }
  if (phase === 3) drawBossWounds(c, t);
  c.restore();
}

/** Phase-3 live glow: the bared core behind the torn flank and the snapped stack's burning mouth. */
function drawBossWounds(c: Ctx, t: number) {
  const pulse = 0.88 + 0.12 * Math.sin(t * 11) * Math.sin(t * 4.3);
  c.save();
  pts(c, HOLE);
  c.clip();
  // Hot cavity wall, then the round white-hot core inside its cage.
  const g = c.createRadialGradient(CORE.x, CORE.y, CORE.r * 0.6, CORE.x, CORE.y, CORE.r * 2.8);
  g.addColorStop(0, '#ff7a22');
  g.addColorStop(0.5, '#9a2410');
  g.addColorStop(1, '#2a0a06');
  c.fillStyle = g;
  c.fillRect(CORE.x - 16, CORE.y - 26, 32, 52);
  circ(c, CORE.x, CORE.y, CORE.r + 2);
  c.fillStyle = '#2a0e08'; c.fill();
  circ(c, CORE.x, CORE.y, CORE.r * (0.94 + 0.06 * pulse));
  const core = c.createRadialGradient(CORE.x - 2, CORE.y - 2, 0, CORE.x, CORE.y, CORE.r);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.45, '#fff0b0');
  core.addColorStop(1, '#ffa23a');
  c.fillStyle = core; c.fill();
  // The boiler cage's straps cross in front of the core.
  c.beginPath();
  c.moveTo(CORE.x - 14, CORE.y - 2); c.lineTo(CORE.x + 14, CORE.y - 2);
  c.moveTo(CORE.x - 2, CORE.y - 16); c.lineTo(CORE.x - 2, CORE.y + 16);
  c.strokeStyle = '#2a120c'; c.lineWidth = 2.6; c.stroke();
  c.restore();
  // The stub's torn mouth burns: a hot opening with flame tongues licking out of the break.
  c.fillStyle = '#ff8a2a';
  for (let i = 0; i < 3; i++) {
    const x0 = 34.5 + i * 3.5, h = 6 + 4 * Math.abs(Math.sin(t * (13 + i * 3) + i));
    c.beginPath();
    c.moveTo(x0 - 2.4, -67);
    c.quadraticCurveTo(x0 - 1.5, -67 - h * 0.6, x0 + Math.sin(t * 17 + i) * 1.2, -67 - h);
    c.quadraticCurveTo(x0 + 1.5, -67 - h * 0.6, x0 + 2.4, -67);
    c.fill();
  }
  ell(c, 38, -67.5, 5.6, 1.9);
  c.fillStyle = mix('#ffd27a', '#ffffff', pulse - 0.76);
  c.fill();
}

function bossLookFor(game: Game, b: Boss, dying: number): BossLook {
  const t = game.time;
  const phase = bossPhase(b);
  const moving = Math.hypot(b.x - b.previousX, b.y - b.previousY) > 0.01;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && b.hp > 0 && stageAge < STAGING.bossIntro ? stageAge : -1;
  const [dirX, dirY] = DIRECTIONS[b.direction];
  const look: BossLook = {
    phase, t, stomp: moving ? Math.sin(t * 15) : 0, armLift: 0,
    eyes: 1, furnace: b.state === 'telegraph' && b.attack === 'forge' ? 1.2 : 1,
    cracks: phase >= 2 ? 1 : 0, vents: phase >= 2 ? (phase === 3 ? 1 : 0.7) : 0,
    crown: true, lookX: Math.sign(game.player.x - b.x) * 2, dim: 0, flash: null, flashAlpha: 0,
    flare: 0, backlight: 0,
    pose: 'none', poseK: 0, dirX, dirY, bodyX: 0, bodyY: 0, jaw: 0, squint: 0,
  };
  if (dying < 0 && intro < 0) {
    // Each attack winds up in its own anticipation pose, snapping in over the first ~0.12 s.
    if (b.state === 'telegraph') {
      const duration = b.attack === 'forge' ? BOSS.forgeWarning : b.attack === 'kick' ? BOSS.kickWarning : BOSS.chargeWarning;
      look.pose = b.attack;
      look.poseK = smooth(0, 0.12, duration - b.timer);
    } else if (b.state === 'flight') {
      // The forged bombs leave the fists: arms come down as they fly.
      look.pose = 'forge';
      look.poseK = clamp01(b.timer / BOSS.flight);
    } else if (b.state === 'rush' && b.attack === 'charge') {
      look.pose = 'charge';
      look.poseK = 0.5;
    }
    // Three pose steps keep the armor sprite cache small (each pose is one baked sprite).
    look.poseK = Math.round(look.poseK * 2) / 2;
    if (look.poseK <= 0) look.pose = 'none';
    const k = look.poseK;
    if (look.pose === 'charge') {
      // Crouch low and lean into the lane.
      look.bodyX = dirX * 7 * k;
      look.bodyY = (5 + Math.max(0, dirY) * 3) * k;
      look.squint = k;
      look.stomp = 0;
    } else if (look.pose === 'forge') {
      look.bodyY = -3 * k;
      look.jaw = k;
      look.furnace = 1.2 + 0.5 * k;
      look.stomp = 0;
    } else if (look.pose === 'kick') {
      look.bodyX = -kickSide(look) * 5 * k;
      look.bodyY = 2 * k;
      look.squint = 0.5 * k;
      look.stomp = 0;
    }
  }
  if (intro >= 0) {
    // Power-up: dark hulk -> eyes flicker on -> the furnace catches in a bright flare beat -> the
    // whole King stands lit (crown and stacks crisp) from ~0.55 s while the title card plays.
    const R = REVEAL;
    const flicker = intro < R.ignite ? (Math.sin(intro * 70) > 0.2 ? 1 : 0.2) : 1;
    look.eyes = smooth(R.eyesOn, R.eyesFull, intro) * flicker;
    look.flare = intro < R.flarePeak ? smooth(R.ignite, R.flarePeak, intro) : Math.exp(-(intro - R.flarePeak) * 15);
    look.furnace = smooth(R.ignite, R.flarePeak, intro) * (1 + 0.3 * look.flare);
    look.dim = 1 - smooth(R.ignite + 0.04, R.lit, intro);
    look.backlight = smooth(R.ignite, R.flarePeak, intro) * (1 - smooth(1.0, STAGING.bossIntro, intro));
    if (look.flare > 0.04) { look.flash = '#ffe2b0'; look.flashAlpha = 0.45 * look.flare; }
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
  if (dying >= BODY_BURST) { drawBossWreck(ctx, game, bx, by, dying); return; }
  const t = game.time;
  const look = bossLookFor(game, b, dying);
  // Body offsets: lean into attacks, phase-3 rattle, death jitter and swelling.
  let ox = 0, oy = 0, sx = BOSS_SCALE, sy = BOSS_SCALE, rot = 0;
  const [ddx, ddy] = DIRECTIONS[b.direction];
  const pk = look.poseK;
  if (look.pose === 'charge') {
    // Squat, wide and rattling with held pressure, the whole frame tipped toward the lane.
    ox = ddx * 4 * pk + Math.sin(t * 60) * 1.4 * pk;
    oy = ddy * 3 * pk + Math.cos(t * 55) * 1.1 * pk;
    rot = ddx * 0.12 * pk;
    sx *= 1 + 0.06 * pk; sy *= 1 - 0.07 * pk;
  } else if (look.pose === 'kick') {
    rot = -kickSide(look) * 0.07 * pk;
  } else if (look.pose === 'forge') {
    sy *= 1 + 0.04 * pk;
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
  const pressure = dying >= 0 ? 1 : 1 - b.hp / BOSS.hp;
  const armor = bossArmorSprite(look, deviceScale(ctx, BOSS_SCALE));
  const x = bx + ox, y = by + oy;
  oval(ctx, bx, by + FEET, 56 * sx, 15, P.shadow);
  if (look.backlight > 0) {
    // Reveal: furnace light floods the wall and floor behind the King so the crown, stacks and
    // shoulder spikes stand out as a crisp dark-ink silhouette against a warm glow.
    const k = look.backlight;
    bloom(ctx, x, y - 44 * sy, 150 * sx, '#ff9a3a', 0.34 * k + 0.4 * look.flare);
    bloom(ctx, x, y - 88 * sy, 70 * sx, '#ffd58a', 0.22 * k + 0.3 * look.flare);
  }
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
    ctx.save();
    ctx.translate(x, y + FEET);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.drawImage(layer.canvas, -LAYER / 2, -LAYER / 2 - FEET, LAYER, LAYER);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(x, y + FEET);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.translate(0, -FEET);
    blit(ctx, armor, 0, 0);
    drawBossWheel(ctx, look);
    drawBossEmissive(ctx, look, pressure, dying >= 0 ? 1 : 0);
    ctx.restore();
  }
  // Upper-body point (boss-local, before the crouch/lean offset) to world space.
  const cr = Math.cos(rot), sn = Math.sin(rot);
  const at: At = (lx, ly) => {
    const ux = (lx + look.bodyX) * sx, uy = (ly + look.bodyY - FEET) * sy;
    return [x + ux * cr - uy * sn, y + FEET + ux * sn + uy * cr];
  };
  // Light blooms on the emissive parts.
  if (look.eyes > 0) {
    const eye = look.phase === 1 ? '#ffc35a' : look.phase === 2 ? '#ff9a2a' : '#ff3a2a';
    const e = clamp01(look.eyes) * (1 - 0.25 * look.squint);
    bloom(ctx, ...at(-18 + look.lookX, KB.eyeY + look.squint * 2), 22, eye, 0.75 * e);
    bloom(ctx, ...at(18 + look.lookX, KB.eyeY + look.squint * 2), 22, eye, 0.75 * e);
  }
  bloom(ctx, ...at(0, KB.mouthY), 46, '#ff8a2a', 0.5 * clamp01(look.furnace));
  if (look.jaw > 0) {
    // Forge wind-up: the open furnace blazes white-hot.
    bloom(ctx, ...at(0, KB.mouthY + 6), 74, '#ffc46a', 0.6 * look.jaw);
    bloom(ctx, ...at(0, KB.mouthY + 6), 34, '#fff6e0', 0.85 * look.jaw);
  }
  if (look.flare > 0.02) {
    // Ignition beat: the furnace catches with a white-hot burst through the grate and eyes.
    bloom(ctx, ...at(0, KB.mouthY), 60 + 70 * look.flare, '#ffc46a', 0.75 * look.flare);
    bloom(ctx, ...at(0, KB.mouthY), 28, '#fff2d0', 0.8 * look.flare);
  }
  if (look.phase === 3) {
    // The bared core and the snapped stack's mouth throw hot light.
    const pulse = 0.85 + 0.15 * Math.sin(t * 11);
    bloom(ctx, ...at(CORE.x, CORE.y), 44, '#ff9a3a', 0.6 * pulse);
    bloom(ctx, ...at(CORE.x, CORE.y), 18, '#fff2d0', 0.7 * pulse);
    bloom(ctx, ...at(SNAP.x, SNAP.y), 26, '#ff8a2a', 0.6 * pulse);
  } else if (look.cracks > 0) {
    bloom(ctx, ...at(-21, -40), 16, '#ff6a2a', 0.35);
    bloom(ctx, ...at(29, -16), 16, '#ff6a2a', 0.35);
  }
  drawBossSteam(ctx, game, b, look, at, dying);
}
type At = (lx: number, ly: number) => [number, number];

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

function drawBossSteam(ctx: Ctx, game: Game, b: Boss, look: BossLook, at: At, dying: number) {
  const t = game.time;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && b.hp > 0 && stageAge < STAGING.bossIntro ? stageAge : -1;
  const alpha = ctx.globalAlpha;
  const puff = (x: number, y: number, r: number, a: number, color: string = P.steam) => {
    if (a <= 0.01) return;
    ctx.globalAlpha = Math.min(1, a) * alpha;
    ctx.drawImage(puffSprite(color), x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
  };
  // Chimney smoke (phase 3: the right stack vents from its snapped stub).
  const stacks: [number, number][] = [[-38.5, -96], look.phase === 3 ? [SNAP.x, SNAP.y - 2] : [38, -106]];
  if (look.phase === 3 && dying < 0) {
    // The snapped stub hisses a ragged jet, leaning off the bent pipe, dark smoke over hot steam.
    const [mx, my] = at(SNAP.x, SNAP.y - 2);
    for (let k = 0; k < 5; k++) {
      const u = (t * 2.2 + k / 5) % 1;
      puff(mx - u * 10 + Math.sin(u * 8 + k) * 3, my - 3 - u * 34, 3.5 + u * 9, (1 - u) * 0.75, k % 2 ? '#6c7278' : '#d8dde0');
    }
  }
  const rate = intro >= 0 ? 0.6 : 0.9 + look.phase * 0.35 + (dying >= 0 ? 2 : 0);
  // During the reveal only small, thin puffs leave the stack tops: nothing veils the face or crown.
  const smokeOn = (intro >= 0 ? smooth(0.5, 0.8, intro) * 0.55 : 1) * (look.pose === 'charge' ? 1 - look.poseK : 1);
  const size = intro >= 0 ? 0.6 : 1;
  const smoke = look.phase === 3 || dying >= 0 ? '#8f969c' : P.steam;
  for (const [i, [sxp, syp]] of stacks.entries()) {
    const [mx, my] = at(sxp, syp);
    for (let k = 0; k < 3; k++) {
      const u = (t * rate + k / 3 + i * 0.17) % 1;
      puff(mx + Math.sin(u * 6 + k + i) * 4, my - u * 36, (4 + u * 10) * size, (1 - u) * 0.6 * smokeOn, smoke);
    }
  }
  if (look.pose === 'charge') {
    // Charge wind-up: both stacks vent hard, dense white jets driven straight up from glowing mouths,
    // and the braced feet scuff grit off the floor.
    const k = look.poseK;
    for (const [i, [sxp, syp]] of stacks.entries()) {
      const [mx, my] = at(sxp, syp - 2);
      bloom(ctx, mx, my, 26, '#ffd08a', 0.7 * k);
      for (let n = 0; n < 10; n++) {
        const u = (t * 3.4 + n / 10 + i * 0.37) % 1;
        puff(mx + Math.sin(u * 9 + n + i * 2) * (1 + u * 6), my - 2 - u * 70, 5.5 + u * 13, (1 - u * u) * k, '#f6fafc');
      }
      // Hot white core of the jet right at the stack mouth.
      puff(mx, my - 6, 6, 0.95 * k, '#ffffff');
    }
    const [gx, gy] = at(0, FEET - look.bodyY);
    for (const side of [-1, 1]) {
      for (let n = 0; n < 3; n++) {
        const u = (t * 2.6 + n / 3 + (side > 0 ? 0.5 : 0)) % 1;
        puff(gx + side * (42 + u * 22), gy - 2 - u * 8, 3 + u * 6, (1 - u) * 0.55 * k, '#8a7f78');
      }
    }
  }
  // Intro: each stack coughs once as the furnace catches.
  if (intro >= 0) {
    for (const [when, ax, ay] of [[0.5, -38.5, -96], [0.58, 38, -106]] as const) {
      const u = (intro - when) / 0.45;
      if (u < 0 || u > 1) continue;
      for (let k = 0; k < 3; k++) {
        const d = u * (18 + k * 7);
        const [mx, my] = at(ax, ay);
        puff(mx + Math.sin(k * 2.1) * 3, my - d, 3.5 + u * 6 + k, (1 - u) * 0.6);
      }
    }
  }
  // Charge wind-up: the side vents blast continuously.
  if (look.pose === 'charge') {
    for (const side of [-1, 1]) {
      const [vx, vy] = at(side * 43, 2);
      for (let k = 0; k < 4; k++) {
        const u = (t * 3 + k / 4 + (side > 0 ? 0.13 : 0)) % 1;
        puff(vx + side * (6 + u * 40), vy - u * 12, 3.5 + u * 9, (1 - u) * 0.8 * look.poseK, '#f4f8fa');
      }
    }
  }
  // Phase 2+: periodic steam jets from the side vents.
  if (look.vents > 0 && intro < 0 && look.pose !== 'charge') {
    const period = look.phase === 3 ? 0.9 : 1.6;
    const u = ((t + 0.3) % period) / 0.5;
    if (u < 1) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const d = 8 + u * (30 + k * 9);
          const [vx, vy] = at(side * 43, 0);
          puff(vx + side * d, vy - k * 2 - u * 8, 3.5 + u * 7 + k, (1 - u) * 0.7);
        }
      }
    }
  }
  // Phase 3 / dying: steam hissing from the cracks.
  if (look.cracks > 0) {
    for (const [cx, cy, s] of [[-37, 6, -1], [30, -14, 1], [-20, -46, -0.3]] as const) {
      for (let k = 0; k < 2; k++) {
        const u = (t * 2.4 + k * 0.5 + cx * 0.01) % 1;
        const [hx, hy] = at(cx, cy);
        puff(hx + s * u * 18, hy - u * 18, 2.5 + u * 6, (1 - u) * 0.55);
      }
    }
  }
  ctx.globalAlpha = alpha;
}

// ---------------------------------------------------------------------------------------------
// The King's death set piece: after the final burst a scorched wreck stays slumped where he fell,
// recognizable machine parts fly in deterministic arcs, and the crown tumbles to the floor.
// ---------------------------------------------------------------------------------------------

/** Scorched, cracked husk: slumped barrel, one snapped smokestack, bent gauge, limp arm, torn stump. */
function drawWreckArmor(c: Ctx) {
  // Left smokestack, bent outward but whole.
  c.save();
  c.translate(-38, -30);
  c.rotate(-0.34);
  rr(c, -6.5, -46, 13, 46, 2); inked(c, K.iron, 2.5);
  rr(c, -9.5, -51, 19, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -4.5, -43, 3, 38, 1.5); flat(c, '#6b7680');
  rr(c, -6.5, -32, 13, 3, 0); flat(c, K.ironDark);
  c.restore();
  // Right smokestack snapped off: jagged stump with a dark bore.
  pts(c, [31, -24, 31, -50, 34, -55, 37, -50, 40, -58, 43, -51, 45, -54, 45, -24]);
  inked(c, K.iron, 2.5);
  rr(c, 33, -48, 3, 22, 1.5); flat(c, '#6b7680');
  ell(c, 38, -51.5, 5.5, 2.2); flat(c, '#0d0a0b');
  // Splayed, buckled feet.
  for (const [fx, fy, a] of [[-31, 31, 0.2], [31, 32, -0.12]] as const) {
    c.save();
    c.translate(fx, fy);
    c.rotate(a);
    rr(c, -17, -6, 34, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
    rr(c, -14, -4, 28, 3, 1.5); flat(c, '#5c656e');
    c.restore();
  }
  // Left arm slumped: piston drooping out, clamp fist resting on the floor.
  c.save();
  c.translate(-47, -10);
  c.rotate(0.55);
  rr(c, -6.5, -4, 13, 30, 3); inked(c, K.iron, 2.5);
  rr(c, -2.5, -2, 5, 25, 2); flat(c, '#7f8a92');
  c.restore();
  rr(c, -79, 17, 27, 18, 7); inked(c, K.copperDark, 2.5);
  rr(c, -76, 19, 9, 5, 2.5); flat(c, '#8a4a30');
  pts(c, [-77, 32, -72, 41, -67, 32]); inked(c, K.ironDark, 2);
  pts(c, [-64, 32, -59, 41, -54, 32]); inked(c, K.ironDark, 2);
  // Right arm torn away at the shoulder: stump with frayed cables.
  rr(c, 40, -24, 15, 13, 3); inked(c, K.ironDark, 2.2);
  for (const [x1, y1, x2, y2, col] of [[54, -20, 63, -12, '#c4322a'], [54, -16, 66, -18, K.copperLight], [52, -13, 59, -4, '#7d8a95']] as const) {
    c.beginPath();
    c.moveTo(x1, y1);
    c.quadraticCurveTo((x1 + x2) / 2 + 2, y1 - 2, x2, y2);
    strokeInk(c, col, 2, 1.2);
  }
  // Slumped, scorched boiler barrel (shorter and wider than the living hull).
  const g = c.createLinearGradient(0, -46, 0, 32);
  g.addColorStop(0, '#93553a');
  g.addColorStop(0.35, '#6a3828');
  g.addColorStop(1, '#2e1714');
  rr(c, -46, -46, 92, 78, [28, 30, 18, 18]);
  inked(c, g, 2.5);
  rr(c, -41, -36, 5, 50, 2.5); flat(c, 'rgba(255,214,180,0.16)');
  // Dents and soot.
  for (const [dx, dy, rx, ry] of [[-22, -34, 9, 4], [26, 4, 8, 5], [-30, 8, 7, 4]] as const) {
    ell(c, dx, dy, rx, ry, -0.3); flat(c, 'rgba(20,8,6,0.35)');
    c.beginPath(); c.ellipse(dx, dy - 1, rx, ry, -0.3, Math.PI * 1.1, Math.PI * 1.8);
    c.strokeStyle = 'rgba(255,200,160,0.22)'; c.lineWidth = 1.2; c.stroke();
  }
  // Torn hole in the upper hull (glows from inside, live).
  pts(c, [12, -40, 24, -45, 34, -37, 30, -28, 36, -21, 21, -18, 15, -27]);
  inked(c, '#120a0b', 1.6);
  // Riveted skirt band, a few rivets popped.
  rr(c, -46, 21, 92, 7, 2); inked(c, K.iron, 1.6);
  for (let i = 0; i < 9; i++) if (i !== 2 && i !== 6) { circ(c, -36 + i * 9, 24.5, 1.4); flat(c, '#6b7680'); }
  // Brow plate sagging to one side, dead eye sockets.
  c.save();
  c.translate(0, -28);
  c.rotate(-0.1);
  pts(c, [-32, -10, -7, -10, 0, -16, 7, -10, 32, -10, 32, 8, 7, 14, -7, 14, -32, 8]);
  inked(c, K.face, 2.2);
  pts(c, [-28, -6, -8, 2, -8, 9, -28, 3]); flat(c, '#0b0809');
  pts(c, [28, -6, 8, 2, 8, 9, 28, 3]); flat(c, '#0b0809');
  c.beginPath(); c.moveTo(-4, -12); c.lineTo(2, -2); c.lineTo(-1, 6); c.lineTo(4, 13);
  c.strokeStyle = '#05050a'; c.lineWidth = 1.6; c.stroke();
  c.restore();
  // Furnace mouth gone cold: bent grate, broken fangs.
  rr(c, -30, -8, 60, 29, 10);
  inked(c, '#140c0d', 2.2);
  for (let i = 0; i < 6; i++) {
    c.save();
    c.translate(-22 + i * 9, 6);
    c.rotate(i === 2 ? 0.35 : i === 4 ? -0.25 : 0);
    rr(c, -1.6, -14, 3.2, 28, 1.2); flat(c, '#2a1a1a');
    c.restore();
  }
  const fang = '#8a5a40';
  for (const i of [0, 1, 3, 5]) {
    pts(c, [-28 + i * 11.2, -9, -22.4 + i * 11.2, i === 3 ? -4 : 1, -16.8 + i * 11.2, -9]);
    c.fillStyle = fang; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  for (const i of [1, 4]) {
    pts(c, [-22 + i * 11, 21, -17 + i * 11, 14, -12 + i * 11, 21]);
    c.fillStyle = fang; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  // Left shoulder: one spike left, and the pressure gauge dented with its needle bent past the stop.
  pts(c, [-52, -36, -64, -50, -61, -30]); inked(c, K.ironDark, 2);
  c.save();
  c.translate(-49, -22);
  c.rotate(-0.4);
  ell(c, 0, 0, 15.5, 12.5); inked(c, K.iron, 2.5);
  ell(c, 0, 0, 11.6, 9.2); flat(c, '#cdbf9f');
  c.beginPath(); c.ellipse(0, 0, 8, 6.4, 0, -0.25, 0.8);
  c.strokeStyle = '#9a3a2a'; c.lineWidth = 2.6; c.lineCap = 'butt'; c.stroke();
  c.beginPath(); c.moveTo(-9, -5); c.lineTo(-2, -1); c.lineTo(-5, 6); c.moveTo(3, -8); c.lineTo(5, -2);
  c.strokeStyle = 'rgba(30,20,16,0.75)'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.moveTo(0, 0); c.lineTo(7, 4); c.lineTo(17, 13);
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = INK; c.lineWidth = 4.4; c.stroke();
  c.strokeStyle = '#d4483a'; c.lineWidth = 2.2; c.stroke();
  circ(c, 0, 0, 2.4); flat(c, K.face);
  c.restore();
  // Scorch: soot wash over the whole husk.
  c.globalCompositeOperation = 'source-atop';
  const s = c.createRadialGradient(4, -12, 8, 0, -10, 90);
  s.addColorStop(0, 'rgba(18,8,6,0.15)');
  s.addColorStop(1, 'rgba(18,8,6,0.55)');
  c.fillStyle = s;
  c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER);
  c.globalCompositeOperation = 'source-over';
}

const WRECK_CRACKS: readonly (readonly number[])[] = [
  [-36, -20, -30, -14, -33, -8, -27, -2],
  [20, -12, 27, -6, 24, 0, 31, 6],
  [-14, 22, -10, 16, -4, 18],
  [36, -32, 40, -26, 38, -20],
];

/** Live parts of the wreck in its local space: dim furnace embers, cooling cracks, stump sparks. */
function drawWreckEmbers(c: Ctx, t: number, d: number) {
  const cool = 1 - 0.45 * smooth(1.2, 3.2, d);
  const flick = (0.75 + 0.25 * Math.sin(t * 9.3) * Math.sin(t * 4.1 + 1)) * cool;
  c.save();
  rr(c, -27, -4, 54, 22, 8);
  c.clip();
  c.fillStyle = `rgba(255,86,24,${0.16 + 0.12 * flick})`;
  c.fillRect(-28, -6, 56, 26);
  for (let i = 0; i < 7; i++) {
    const ex = -20 + i * 6.7, ey = 14 - (i % 3) * 3;
    const a = 0.55 + 0.45 * Math.sin(t * (3 + i) + i * 2.1);
    circ(c, ex, ey, 1.4 + (i % 2) * 0.8);
    c.fillStyle = a > 0.5 ? '#ffb347' : '#ff5a1a';
    c.globalAlpha = (0.45 + 0.55 * a) * cool;
    c.fill();
  }
  c.restore();
  // The torn hole smoulders.
  pts(c, [14, -39, 24, -43, 32, -36, 29, -28, 34, -22, 21, -20, 16, -27]);
  c.fillStyle = `rgba(255,96,30,${0.22 * flick})`;
  c.fill();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const p of WRECK_CRACKS) {
    c.beginPath();
    c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.strokeStyle = '#1e0804';
    c.lineWidth = 3.2;
    c.stroke();
    c.strokeStyle = mix('#9a2a10', '#ff7a2a', flick);
    c.lineWidth = 1.7;
    c.stroke();
  }
  // Firelight catching the top of the hull.
  c.beginPath();
  c.moveTo(-42, -20);
  c.quadraticCurveTo(-42, -43, -18, -43);
  c.lineTo(10, -43);
  c.strokeStyle = `rgba(255,170,90,${0.55 * cool + 0.2 * flick})`;
  c.lineWidth = 2;
  c.stroke();
  bloom(c, 0, 8, 30, '#ff6a2a', 0.2 * flick);
  // Sparks spitting from the torn shoulder.
  const sp = (t * 2.3) % 1;
  if (sp < 0.2) {
    const u = sp / 0.2;
    c.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = -0.9 + i * 0.45;
      c.moveTo(58 + Math.cos(a) * (3 + u * 8), -16 + Math.sin(a) * (3 + u * 8));
      c.lineTo(58 + Math.cos(a) * (7 + u * 14), -16 + Math.sin(a) * (7 + u * 14));
    }
    c.strokeStyle = `rgba(255,236,170,${1 - u})`;
    c.lineWidth = 1.6;
    c.stroke();
  }
}

function drawBossWreck(ctx: Ctx, game: Game, bx: number, by: number, d: number) {
  const t = game.time;
  // The swollen hull collapses into the husk, then settles with a small bounce.
  const k = smooth(BODY_BURST, BODY_BURST + 0.16, d);
  const s0 = BODY_BURST + 0.16;
  const settle = d > s0 && d < s0 + 0.18 ? Math.sin((d - s0) / 0.18 * Math.PI) : 0;
  const sx = BOSS_SCALE * lerp(1.24, 1, k) * (1 + 0.04 * settle);
  const sy = BOSS_SCALE * lerp(1.2, 1, k) * (1 - 0.06 * settle);
  const jolt = (1 - k) * 5;
  const x = bx + Math.sin(d * 97) * jolt, y = by + Math.cos(d * 83) * jolt * 0.6;
  oval(ctx, bx, by + FEET + 3, 70 * sx / BOSS_SCALE, 16, P.shadow);
  const scale = deviceScale(ctx, sx);
  const husk = sprite('boss-wreck', scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, drawWreckArmor, bossSprites, 24);
  ctx.save();
  ctx.translate(x, y + FEET);
  ctx.rotate(-0.05);
  ctx.scale(sx, sy);
  ctx.translate(0, -FEET);
  blit(ctx, husk, 0, 0);
  drawWreckEmbers(ctx, t, d);
  ctx.restore();
  // Thin dark smoke curling out of the snapped stack.
  const alpha = ctx.globalAlpha;
  const sxp = x + 38 * sx, syp = y + FEET + (-56 - FEET) * sy;
  for (let i = 0; i < 4; i++) {
    const u = (t * 0.55 + i / 4) % 1;
    ctx.globalAlpha = alpha * (1 - u) * 0.5 * smooth(BODY_BURST, BODY_BURST + 0.3, d);
    const r = 5 + u * 12;
    ctx.drawImage(puffSprite('#3e3638'), sxp + Math.sin(u * 5 + i) * 5 + u * 10 - r * 1.4, syp - u * 46 - r * 1.4, r * 2.8, r * 2.8);
  }
  ctx.globalAlpha = alpha;
  // The final burst's flash over the collapse.
  const f = (d - BODY_BURST) / 0.3;
  if (f < 1) bloom(ctx, bx, by - 10, 110 * (1 + f), '#ffb347', 0.85 * (1 - f) * (1 - f));
}

// Thrown parts: [kind, launch x offset, launch height, ground velocity x/y, upward velocity, spin, scale].
type PartKind = 'stack' | 'gauge' | 'plate' | 'fist' | 'spike' | 'wheel' | 'pipe' | 'bolt';
const WRECK_PARTS: readonly (readonly [PartKind, number, number, number, number, number, number, number])[] = [
  ['stack', 40, 140, 160, -30, 250, 7, 1],
  ['wheel', 56, 75, 220, 50, 290, 15, 1],
  ['gauge', -50, 70, -220, 60, 270, -9, 1],
  ['plate', -24, 60, -150, 120, 240, 7, 1],
  ['plate', 22, 50, 130, 140, 210, -8, 0.85],
  ['fist', 58, 40, 250, 100, 190, 11, 1],
  ['spike', -64, 80, -270, -40, 310, 13, 1],
  ['pipe', -34, 110, -120, -80, 320, -10, 1],
  ['plate', 4, 90, 30, -120, 340, 9, 0.8],
  ['bolt', -10, 60, -60, 160, 250, 20, 1],
  ['bolt', 14, 70, 90, 170, 230, -20, 1],
  ['bolt', 30, 80, 200, -90, 270, 20, 1],
  ['bolt', -30, 50, -190, 140, 220, -20, 1],
];
const GRAVITY = 1400;
type Toss = { at: number; vx: number; vy: number; vz: number; spin: number };

/** Ground position, height and spin at time d of something thrown by `tosses` (each ends with one bounce). */
function tossState(d: number, x: number, y: number, z: number, rot: number, tosses: readonly Toss[]) {
  for (const s of tosses) {
    if (d < s.at) break;
    let vx = s.vx, vy = s.vy, vz = s.vz, spin = s.spin, t0 = s.at;
    for (let hop = 0; hop < 2; hop++) {
      const impact = Math.sqrt(vz * vz + 2 * GRAVITY * z);
      const dur = (vz + impact) / GRAVITY;
      const u = Math.min(d - t0, dur);
      x += vx * u; y += vy * u; rot += spin * u;
      if (u < dur) return { x, y, z: z + vz * u - 0.5 * GRAVITY * u * u, rot, air: true };
      z = 0; t0 += dur;
      vz = impact * 0.22; vx *= 0.35; vy *= 0.35; spin *= 0.3;
    }
  }
  return { x, y, z, rot, air: false };
}

function drawPart(c: Ctx, kind: PartKind) {
  if (kind === 'stack') {
    pts(c, [-7, -15, 7, -15, 7, 11, 4, 15, 1, 9, -2, 16, -5, 10, -7, 13]);
    inked(c, K.iron, 2.2);
    rr(c, -10, -21, 20, 7, 2); inked(c, K.ironLight, 2);
    rr(c, -5, -13, 3, 22, 1.5); flat(c, '#8d9aa4');
    rr(c, -7, -2, 14, 3, 0); flat(c, K.ironDark);
    ell(c, 0, -21, 6, 1.6); flat(c, '#0d0a0b');
  } else if (kind === 'gauge') {
    circ(c, 0, 0, 12.5); inked(c, K.iron, 2.2);
    circ(c, 0, 0, 9.4); flat(c, '#f4ead7');
    c.beginPath(); c.arc(0, 0, 6.8, -0.25, 0.8);
    c.strokeStyle = '#d4483a'; c.lineWidth = 2.4; c.lineCap = 'butt'; c.stroke();
    for (let i = 0; i < 5; i++) {
      const a = lerp(-2.6, 0.6, i / 4);
      c.beginPath(); c.moveTo(Math.cos(a) * 7.6, Math.sin(a) * 7.6); c.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
      c.strokeStyle = '#3a3a3a'; c.lineWidth = 1.1; c.stroke();
    }
    c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(0.5) * 8, Math.sin(0.5) * 8);
    c.strokeStyle = '#c4322a'; c.lineWidth = 2; c.lineCap = 'round'; c.stroke();
    circ(c, 0, 0, 1.8); flat(c, K.face);
    c.beginPath(); c.arc(0, 0, 8, Math.PI * 1.05, Math.PI * 1.4);
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1.3; c.stroke();
  } else if (kind === 'plate') {
    c.beginPath();
    c.moveTo(-15, -6); c.quadraticCurveTo(0, -13, 15, -6);
    c.lineTo(13, 7); c.quadraticCurveTo(0, 1, -13, 7);
    c.closePath();
    inked(c, K.copper, 2);
    c.beginPath(); c.moveTo(-12, -6); c.quadraticCurveTo(0, -11, 12, -6);
    c.strokeStyle = K.copperLight; c.lineWidth = 1.6; c.stroke();
    for (const rx of [-9, 0, 9]) { circ(c, rx, -1 - (rx === 0 ? 2.5 : 0), 1.4); flat(c, K.copperLight); }
    c.beginPath(); c.moveTo(13, 7); c.quadraticCurveTo(0, 1, -13, 7);
    c.strokeStyle = '#2a1410'; c.lineWidth = 2; c.stroke();
  } else if (kind === 'fist') {
    rr(c, -3.5, -18, 7, 10, 2); inked(c, K.iron, 2);
    rr(c, -11, -9, 22, 15, 6); inked(c, K.copperDark, 2.2);
    rr(c, -8, -7, 8, 4, 2); flat(c, K.copper);
    pts(c, [-10, 5, -6, 15, -2, 5]); inked(c, K.ironDark, 1.8);
    pts(c, [2, 5, 6, 15, 10, 5]); inked(c, K.ironDark, 1.8);
  } else if (kind === 'spike') {
    rr(c, -8, 5, 16, 5, 1.5); inked(c, K.iron, 1.8);
    pts(c, [-6.5, 6, 0, -16, 6.5, 6]); inked(c, K.ironDark, 2);
    pts(c, [-2.5, 4, 0, -11, 1.5, 4]); flat(c, '#8d9aa4');
  } else if (kind === 'wheel') {
    circ(c, 0, 0, 13); inked(c, K.copper, 2.2);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      circ(c, Math.cos(a) * 10, Math.sin(a) * 10, 1.3); flat(c, K.copperLight);
    }
    drawValveWheel(c, 0, 0, 6.6);
  } else if (kind === 'pipe') {
    rr(c, -13, -4.5, 26, 9, 2); inked(c, K.iron, 2);
    rr(c, -11, -3, 22, 2.2, 1); flat(c, '#8d9aa4');
    rr(c, -16, -6.5, 4.5, 13, 1.5); inked(c, K.ironLight, 1.6);
    rr(c, 11.5, -6.5, 4.5, 13, 1.5); inked(c, K.ironLight, 1.6);
  } else {
    pts(c, [4.5, 0, 2.25, 3.9, -2.25, 3.9, -4.5, 0, -2.25, -3.9, 2.25, -3.9]);
    inked(c, '#9aa6ae', 1.4);
    circ(c, 0, 0, 1.5); flat(c, '#2c3036');
  }
}

/** Crown, parts and glints of the death sequence, drawn above the actors. */
function drawBossDeathOverlays(ctx: Ctx, game: Game, bx: number, by: number) {
  const d = Math.max(0, game.clearAge);
  const t = game.time;
  const side = bx > ARENA_W / 2 + 1 ? -1 : 1;
  const ground = by + FEET;
  const minX = T + 14, maxX = ARENA_W - T - 14, minY = T + 12, maxY = ARENA_H - T - 14;
  const scale = deviceScale(ctx, 1.1);
  if (d >= BODY_BURST) {
    for (let i = 0; i < WRECK_PARTS.length; i++) {
      const [kind, px, pz, vx, vy, vz, spin, s] = WRECK_PARTS[i];
      const st = tossState(d, bx + px * side, ground, pz, i * 0.9, [{ at: BODY_BURST, vx: vx * side, vy, vz, spin: spin * side }]);
      const gx = Math.max(minX, Math.min(maxX, st.x)), gy = Math.max(minY, Math.min(maxY, st.y));
      const lift = Math.min(st.z, 180) / 180;
      oval(ctx, gx, gy + 3, (kind === 'bolt' ? 5 : 12) * s * (1 - lift * 0.5), 3.4 * (1 - lift * 0.4), P.shadow);
      const hot = 1 - clamp01((d - BODY_BURST) / 0.5);
      if (hot > 0) bloom(ctx, gx, gy - st.z - 4, 16 * s, '#ff8a3a', 0.55 * hot);
      ctx.save();
      ctx.translate(gx, gy - st.z - (kind === 'bolt' ? 3 : 7) * s);
      ctx.rotate(st.rot);
      ctx.scale(s, s);
      blit(ctx, sprite(`part-${kind}`, scale, -24, -24, 48, 48, c => drawPart(c, kind)), 0, 0);
      ctx.restore();
    }
  }
  // The crown: knocked off at the first burst, lands beside the King, hops again at the final blast.
  if (d >= CROWN_POP) {
    const head = (FEET + 62) * BOSS_SCALE;
    const tosses: Toss[] = [
      { at: CROWN_POP, vx: 120 * side, vy: 45, vz: 240, spin: 9.6 * side },
      { at: BODY_BURST, vx: 80 * side, vy: 24, vz: 230, spin: -15 * side },
    ];
    const rest = tossState(99, 0, 0, head, 0, tosses).rot;
    const st = tossState(d, bx, ground, head, -0.42 * side - rest, tosses);
    const gx = Math.max(minX, Math.min(maxX, st.x)), gy = Math.max(minY, Math.min(maxY, st.y));
    const lying = clamp01(1 - st.z / 40);
    oval(ctx, gx, gy + 2, 32 * (0.6 + 0.4 * lying), 7 * (0.6 + 0.4 * lying), P.shadow);
    bloom(ctx, gx, gy - st.z - 12, 44, K.goldLight, 0.3 + 0.15 * Math.sin(t * 5));
    ctx.save();
    ctx.translate(gx, gy - st.z - 12);
    ctx.rotate(st.rot);
    ctx.scale(1.08, 1.08 * (1 - 0.18 * lying));
    // The same dented crown he wore through phase 3.
    blit(ctx, sprite('crown-dented', deviceScale(ctx, 1.2), -40, -34, 80, 46, c => drawCrown(c, 0, 0, 0, true)), 0, 0);
    ctx.restore();
    // Glints dancing over the gold.
    const spots = [[-34, -18], [-10, -26], [16, -21], [33, -11], [0, 1]] as const;
    for (let i = 0; i < 2; i++) {
      const g = (t * 1.3 + i * 0.5) % 1;
      if (g > 0.3) continue;
      const u = g / 0.3;
      const [sx0, sy0] = spots[(Math.floor(t * 1.3 + i * 0.5) * 3 + i) % spots.length];
      const c = Math.cos(st.rot), s = Math.sin(st.rot);
      const gxp = gx + (sx0 * c - sy0 * s) * 1.08, gyp = gy - st.z - 12 + (sx0 * s + sy0 * c) * 1.08 * (1 - 0.18 * lying);
      drawGlint(ctx, gxp, gyp, 9 * Math.sin(u * Math.PI), t);
    }
  }
}

/** Four-point star sparkle. */
function drawGlint(ctx: Ctx, x: number, y: number, r: number, t: number) {
  if (r < 0.5) return;
  bloom(ctx, x, y, r * 2.2, '#fff3c0', 0.6);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 0.8);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - 0.22) * r * 0.28, Math.sin(a - 0.22) * r * 0.28);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(a + 0.22) * r * 0.28, Math.sin(a + 0.22) * r * 0.28);
  }
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.restore();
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

/** Cells a live bomb's blast footprint marks on the floor (painted red by the world pass); col*64+row. */
function blastCells(game: Game): Set<number> {
  const set = new Set<number>();
  for (const bomb of game.bombs) {
    for (const c of footprint(game.board, game.bombs, { col: bomb.col, row: bomb.row }, bomb.range, bomb.id)) set.add(c.col * 64 + c.row);
  }
  return set;
}

type Rect = { x: number; y: number; w: number; h: number };
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Axis-aligned rectangle of a lane from (ox, oy) along (dx, dy) for `len`, `half` each side of the axis. */
function laneBox(ox: number, oy: number, dx: number, dy: number, len: number, half: number): Rect {
  const ex = ox + dx * len, ey = oy + dy * len;
  return dx !== 0
    ? { x: Math.min(ox, ex), y: oy - half, w: Math.abs(ex - ox), h: half * 2 }
    : { x: ox - half, y: Math.min(oy, ey), w: half * 2, h: Math.abs(ey - oy) };
}

/** Soft outer band of a lane: how far past the swept body the King still clips the Stoker. */
type Reach = { half: number; len: number };

/**
 * A straight boss-movement hazard lane. Dim hazard stripes mark the whole true path, the countdown
 * sweep fills it with solid tape from the origin toward the stop, hazard tape runs unbroken down both
 * long edges, black/white chevrons point the way and a striped bar caps the stop. Where a red blast
 * footprint already marks a cell on the path, that tile carries one combined crossing marker (see
 * drawCrossingMarker) instead of yellow laid over red. With `reach`, a translucent band with a
 * dashed rim widens the lane to the full lethal width (body radius plus the Stoker's), centered on the
 * path. Chevrons sit only on cells that carry no other marker (`busy`, blast crossings, the stop).
 */
function drawHazardLane(
  ctx: Ctx, game: Game, ox: number, oy: number, dx: number, dy: number, len: number, half: number, progress: number,
  reach: Reach | null = null, busy: readonly Cell[] = [], chevronFrom: number = T,
) {
  if (len < 4) return;
  const t = game.time;
  const pulse = 0.5 + 0.5 * Math.sin(t * 16);
  const flow = t * 30 * (dx + dy >= 0 ? 1 : -1);
  const r = laneBox(ox, oy, dx, dy, len, half);
  const hot = blastCells(game);
  const crossings: Cell[] = [];
  for (let k = 1; k * T <= len + 1; k++) {
    const col = Math.floor((ox + dx * k * T) / T), row = Math.floor((oy + dy * k * T) / T);
    if (hot.has(col * 64 + row)) crossings.push({ col, row });
  }
  if (reach) {
    // Soft reach band: a warm translucent glow out to the true lethal width, stepping aside for red
    // blast cells, with a dashed hazard rim.
    const o = laneBox(ox, oy, dx, dy, reach.len, reach.half);
    ctx.save();
    ctx.beginPath();
    ctx.rect(o.x - 2, o.y - 2, o.w + 4, o.h + 4);
    for (const key of hot) {
      const cell = { x: Math.floor(key / 64) * T, y: (key % 64) * T, w: T, h: T };
      if (overlaps(cell, o)) ctx.rect(cell.x + 1, cell.y + 1, T - 2, T - 2);
    }
    ctx.clip('evenodd');
    rr(ctx, o.x, o.y, o.w, o.h, 10);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,190,40,${0.17 + 0.05 * pulse})`;
    ctx.fill();
    ctx.restore();
    rr(ctx, o.x, o.y, o.w, o.h, 10);
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -flow;
    ctx.strokeStyle = 'rgba(10,13,18,0.75)';
    ctx.lineWidth = 4.4;
    ctx.stroke();
    ctx.strokeStyle = HAZ;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const sweep = len * clamp01(progress);
  ctx.save();
  rr(ctx, r.x, r.y, r.w, r.h, 5);
  ctx.clip();
  ctx.save();
  if (crossings.length) {
    ctx.beginPath();
    ctx.rect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    for (const c of crossings) ctx.rect(c.col * T + 1, c.row * T + 1, T - 2, T - 2);
    ctx.clip('evenodd');
  }
  ctx.fillStyle = hazardPattern(ctx, flow);
  ctx.globalAlpha = 0.36 + 0.1 * pulse;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // Countdown sweep: the path fills with solid tape from the origin as the wind-up runs out.
  if (sweep > 0) {
    const sw = laneBox(ox, oy, dx, dy, sweep, half);
    ctx.globalAlpha = 0.95;
    ctx.fillRect(sw.x, sw.y, sw.w, sw.h);
  }
  ctx.restore();
  // Hazard tape down both long edges, unbroken (also across red blast cells).
  const tw = Math.max(5, half * 0.24);
  ctx.globalAlpha = 1;
  ctx.fillStyle = hazardPattern(ctx, flow);
  ctx.beginPath();
  if (dx !== 0) { ctx.rect(r.x, r.y, r.w, tw); ctx.rect(r.x, r.y + r.h - tw, r.w, tw); }
  else { ctx.rect(r.x, r.y, tw, r.h); ctx.rect(r.x + r.w - tw, r.y, tw, r.h); }
  ctx.fill();
  ctx.beginPath();
  if (dx !== 0) {
    ctx.moveTo(r.x, r.y + tw); ctx.lineTo(r.x + r.w, r.y + tw);
    ctx.moveTo(r.x, r.y + r.h - tw); ctx.lineTo(r.x + r.w, r.y + r.h - tw);
  } else {
    ctx.moveTo(r.x + tw, r.y); ctx.lineTo(r.x + tw, r.y + r.h);
    ctx.moveTo(r.x + r.w - tw, r.y); ctx.lineTo(r.x + r.w - tw, r.y + r.h);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Leading edge of the sweep.
  if (sweep > 2 && progress < 1) {
    const lx = ox + dx * sweep, ly = oy + dy * sweep;
    ctx.fillStyle = INK;
    if (dx !== 0) ctx.fillRect(lx - 3.5, r.y, 7, r.h); else ctx.fillRect(r.x, ly - 3.5, r.w, 7);
    ctx.fillStyle = WHITE;
    if (dx !== 0) ctx.fillRect(lx - 1.8, r.y, 3.6, r.h); else ctx.fillRect(r.x, ly - 1.8, r.w, 3.6);
  }
  ctx.restore();
  rr(ctx, r.x, r.y, r.w, r.h, 5);
  hazardOutline(ctx, 2.4);
  // Black/white chevrons marching toward the stop, one per clean cell.
  const px = -dy, py = dx, cw = half * 0.5, ca = 7;
  const stopCol = Math.floor((ox + dx * (len - half - 1)) / T), stopRow = Math.floor((oy + dy * (len - half - 1)) / T);
  ctx.save();
  for (let d = chevronFrom; d <= len - 28; d += T) {
    const cx = ox + dx * d, cy = oy + dy * d;
    const col = Math.floor(cx / T), row = Math.floor(cy / T);
    const taken = (c: Cell) => c.col === col && c.row === row;
    if (crossings.some(taken) || busy.some(taken) || (reach && col === stopCol && row === stopRow)) continue;
    const wave = Math.max(0, Math.sin(t * 13 - d * 0.07));
    ctx.beginPath();
    ctx.moveTo(cx - dx * ca + px * cw, cy - dy * ca + py * cw);
    ctx.lineTo(cx + dx * ca, cy + dy * ca);
    ctx.lineTo(cx - dx * ca - px * cw, cy - dy * ca - py * cw);
    ctx.globalAlpha = 0.7 + 0.3 * wave;
    strokeInk(ctx, WHITE, 4.4, 2);
  }
  ctx.restore();
  // Striped stop bar across the far end of the body's sweep (spanning the reach band when shown).
  const ex = ox + dx * len, ey = oy + dy * len, capW = reach ? reach.half * 2 : half * 2 + 16, capT = 11;
  const cx = ex - dx * capT * 0.5, cy = ey - dy * capT * 0.5;
  if (dx !== 0) rr(ctx, cx - capT / 2, cy - capW / 2, capT, capW, 3);
  else rr(ctx, cx - capW / 2, cy - capT / 2, capW, capT, 3);
  ctx.fillStyle = hazardPattern(ctx, 0);
  ctx.fill();
  hazardOutline(ctx, 2.2);
  bloom(ctx, ex, ey, 34, HAZ_GLOW, 0.18 + 0.1 * pulse);
  for (const c of crossings) drawCrossingMarker(ctx, c, t, flow);
}

/** Blast-footprint red (matches the world's danger preview). */
const BLAST_RED = '#ff3a5c';

/**
 * Where the King's path crosses a live blast footprint the tile carries one combined marker instead
 * of two overlapping fills: split on the diagonal, solid blast red above and hazard tape below, with
 * a bold white "!" badge on the corner where the halves meet.
 */
function drawCrossingMarker(ctx: Ctx, cell: Cell, t: number, flow: number) {
  const x = cell.col * T + 2, y = cell.row * T + 2, s = T - 4;
  const pulse = 0.5 + 0.5 * Math.sin(t * 16);
  ctx.save();
  rr(ctx, x, y, s, s, 5);
  ctx.save();
  ctx.clip();
  // Hazard-tape half (lower right), then the solid red half (upper left).
  ctx.fillStyle = hazardPattern(ctx, flow);
  ctx.fillRect(x, y, s, s);
  pts(ctx, [x, y, x + s, y, x, y + s]);
  ctx.fillStyle = mix(BLAST_RED, '#ff8fa3', 0.25 * pulse);
  ctx.fill();
  // Divider on the diagonal.
  ctx.beginPath();
  ctx.moveTo(x + s + 2, y - 2);
  ctx.lineTo(x - 2, y + s + 2);
  strokeInk(ctx, WHITE, 2.6, 1.8);
  ctx.restore();
  rr(ctx, x, y, s, s, 5);
  hazardOutline(ctx, 2.4);
  // "!" badge in the top-right corner, where the halves meet.
  const bx = x + s - 11, by = y + 11, r = 9.6 + 0.6 * pulse;
  circ(ctx, bx, by, r);
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.fillStyle = INK;
  rr(ctx, bx - 2.1, by - 7, 4.2, 8.6, 1.8);
  ctx.fill();
  circ(ctx, bx, by + 4.8, 2.2);
  ctx.fill();
  ctx.restore();
}

/**
 * Where a charge will drop a bomb: a small hollow bomb silhouette (shell, cap and curled cord in
 * white over ink, nothing filled) so it reads as "a bomb lands here" without competing with the lane.
 */
function drawDropSilhouette(ctx: Ctx, x: number, y: number, t: number, phase: number) {
  const s = 1 + 0.06 * Math.sin(t * 9 + phase);
  ctx.save();
  ctx.translate(x - 1, y + 2);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, TAU);
  ctx.moveTo(3.4, -8.5);
  ctx.lineTo(6.6, -11.6);
  ctx.moveTo(6.6, -11.6);
  ctx.quadraticCurveTo(9.5, -15.5, 13, -14.5);
  strokeInk(ctx, WHITE, 2.4, 1.8);
  ctx.restore();
}

function playerInCharge(game: Game, b: Boss, plan: ChargePlan) {
  if (game.dead) return false;
  const p = game.player;
  const along = (p.x - b.x) * plan.dx + (p.y - b.y) * plan.dy;
  const side = Math.abs((p.x - b.x) * plan.dy - (p.y - b.y) * plan.dx);
  return side < BOSS.radius + C.radius && along > 0 && along < plan.travelled + BOSS.radius + C.radius;
}

/** The charge's true lethal reach: the King's swept body plus the Stoker's own radius. */
const CHARGE_REACH = BOSS.radius + C.radius;

function chargeBox(bx: number, by: number, plan: ChargePlan): Rect {
  return laneBox(bx, by, plan.dx, plan.dy, plan.travelled + CHARGE_REACH, CHARGE_REACH);
}

/**
 * Drop cells worth marking: not the one under the King's own feet (his body is that marker) and not
 * one a blast already paints red (never a third marker on one tile).
 */
function chargeDrops(game: Game, b: Boss, plan: ChargePlan) {
  const hot = blastCells(game);
  return plan.drops.filter(c => !hot.has(c.col * 64 + c.row) && Math.hypot((c.col + 0.5) * T - b.x, (c.row + 0.5) * T - b.y) > T * 1.5);
}

function drawChargeLane(ctx: Ctx, game: Game, b: Boss, bx: number, by: number, progress: number) {
  const plan = planCharge(game, b);
  const drops = chargeDrops(game, b, plan);
  drawHazardLane(
    ctx, game, bx, by, plan.dx, plan.dy, plan.travelled + BOSS.radius, BOSS.radius, progress,
    { half: CHARGE_REACH, len: plan.travelled + CHARGE_REACH }, drops, T * 2,
  );
  drops.forEach((c, i) => drawDropSilhouette(ctx, (c.col + 0.5) * T, (c.row + 0.5) * T, game.time, i * 1.7));
}

function drawReticle(ctx: Ctx, x: number, y: number, t: number, progress: number, tight: number) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 18);
  ctx.save();
  // Tile: dim hazard stripes, a countdown pie of solid tape, white-on-ink outline.
  rr(ctx, x - 22, y - 22, 44, 44, 6);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = hazardPattern(ctx, t * 20);
  ctx.globalAlpha = 0.34 + 0.12 * pulse;
  ctx.fillRect(x - 22, y - 22, 44, 44);
  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, 40, -Math.PI / 2, -Math.PI / 2 + TAU * clamp01(progress));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
  rr(ctx, x - 22, y - 22, 44, 44, 6);
  hazardOutline(ctx, 2);
  // Corner brackets closing in as the bombs fall.
  const s = 26 - tight * 5;
  ctx.beginPath();
  for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + cx * s, y + cy * (s - 9));
    ctx.lineTo(x + cx * s, y + cy * s);
    ctx.lineTo(x + cx * (s - 9), y + cy * s);
  }
  strokeInk(ctx, WHITE, 3, 1.6);
  // Rotating ring segments + crosshair ticks.
  const rot = t * 3;
  const r0 = 13 - tight * 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(x, y, r0, rot + i * Math.PI / 2 + 0.28, rot + (i + 1) * Math.PI / 2 - 0.28);
    strokeInk(ctx, WHITE, 2.6, 1.5);
  }
  ctx.beginPath();
  for (const [ax, ay] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    ctx.moveTo(x + ax * (r0 - 4), y + ay * (r0 - 4));
    ctx.lineTo(x + ax * (r0 + 5), y + ay * (r0 + 5));
  }
  strokeInk(ctx, WHITE, 2.2, 1.4);
  circ(ctx, x, y, 3.4 + pulse * 1.4);
  ctx.fillStyle = HAZ;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
  bloom(ctx, x, y, 30, HAZ_GLOW, 0.18 + 0.1 * pulse);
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
const KICK_HALF = 19;

function drawKickLane(ctx: Ctx, game: Game, b: Boss, progress: number) {
  const path = kickPath(game, b);
  if (!path) return;
  const { mark, n, dx, dy } = path;
  const x0 = (mark.col + 0.5) * T, y0 = (mark.row + 0.5) * T;
  if (n > 0) drawHazardLane(ctx, game, x0, y0, dx, dy, n * T + KICK_HALF + 3, KICK_HALF, progress);
  drawReticle(ctx, x0, y0, game.time, progress, 0.3);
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
/** The King's drawn extent around its center (smokestack tops, shoulder spikes, feet), world units. */
const BOSS_EXTENT = { top: 124, side: 104, bottom: 46 } as const;
const TAG_FONT = '800 12px ui-monospace, SFMono-Regular, Menlo, monospace';

/**
 * Places the attack tag where it never covers the King: above the smokestacks when there is room
 * below the top wall, else beside the body at crown height, else below; never over the threat
 * shapes or the player.
 */
function placeAttackTag(game: Game, b: Boss, bx: number, by: number, w: number, h: number): Rect {
  const avoid: Rect[] = [];
  if (b.attack === 'charge') avoid.push(chargeBox(bx, by, planCharge(game, b)));
  else if (b.attack === 'kick') {
    const path = kickPath(game, b);
    if (path) {
      const x0 = (path.mark.col + 0.5) * T, y0 = (path.mark.row + 0.5) * T;
      avoid.push(laneBox(x0, y0, path.dx, path.dy, path.n * T + KICK_HALF + 3, KICK_HALF + 8));
      avoid.push({ x: x0 - 28, y: y0 - 28, w: 56, h: 56 });
    }
  } else for (const m of b.marks) avoid.push({ x: m.col * T - 6, y: m.row * T - 6, w: T + 12, h: T + 12 });
  if (!game.dead) avoid.push({ x: game.player.x - 24, y: game.player.y - 62, w: 48, h: 80 });
  const body: Rect = { x: bx - BOSS_EXTENT.side, y: by - BOSS_EXTENT.top, w: BOSS_EXTENT.side * 2, h: BOSS_EXTENT.top + BOSS_EXTENT.bottom };
  const minX = T + 4, maxX = ARENA_W - T - 4, minY = T + 4, maxY = ARENA_H - T - 4, gap = 10;
  const clampX = (x: number) => Math.max(minX, Math.min(maxX - w, x));
  const beside = by - 66 - h / 2;
  const preferLeft = game.player.x > bx + 24;
  const right: Rect = { x: bx + BOSS_EXTENT.side + gap, y: beside, w, h };
  const left: Rect = { x: bx - BOSS_EXTENT.side - gap - w, y: beside, w, h };
  const candidates: Rect[] = [
    { x: clampX(bx - w / 2), y: by - BOSS_EXTENT.top - gap - h, w, h },
    ...(preferLeft ? [left, right] : [right, left]),
    { x: clampX(bx - w / 2), y: by + BOSS_EXTENT.bottom + gap, w, h },
  ];
  const blasts: Rect[] = [];
  for (const k of blastCells(game)) blasts.push({ x: Math.floor(k / 64) * T + 3, y: (k % 64) * T + 3, w: T - 6, h: T - 6 });
  for (const strict of [true, false]) {
    for (const c of candidates) {
      if (c.x < minX || c.x + c.w > maxX || c.y < minY || c.y + c.h > maxY) continue;
      if (overlaps(c, body) || avoid.some(a => overlaps(c, a))) continue;
      if (strict && blasts.some(a => overlaps(c, a))) continue;
      return c;
    }
  }
  // Nothing clean: beside the body on the roomier side, clamped into the arena.
  const side = bx < ARENA_W / 2 ? right : left;
  return { x: clampX(side.x), y: Math.max(minY, Math.min(maxY - h, side.y)), w, h };
}

/** Attack name tag in the shared banner style (dark plate, hazard-tape top bar, uppercase mono). */
function drawAttackTag(ctx: Ctx, label: string, box: Rect, remaining: number, t: number) {
  const { x, y, w, h } = box;
  ctx.save();
  rr(ctx, x, y, w, h, 6);
  ctx.fillStyle = 'rgba(11,14,18,0.95)';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = hazardPattern(ctx, t * 30);
  ctx.fillRect(x, y, w, 4);
  // Remaining wind-up as a thin bar along the bottom.
  ctx.fillStyle = HAZ;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(x, y + h - 3, w * clamp01(remaining), 3);
  ctx.restore();
  rr(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 5.5);
  ctx.strokeStyle = HAZ;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Warning glyph: yellow triangle, black bang.
  const gx = x + 15, gy = y + h / 2 + 1;
  const on = Math.sin(t * 18) > -0.2;
  pts(ctx, [gx, gy - 7.5, gx + 8, gy + 6, gx - 8, gy + 6]);
  ctx.lineJoin = 'round';
  ctx.fillStyle = on ? HAZ : '#8a6d14';
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillRect(gx - 1.1, gy - 3.5, 2.2, 5.5);
  ctx.fillRect(gx - 1.1, gy + 3, 2.2, 1.8);
  ctx.font = TAG_FONT;
  (ctx as Ctx & { letterSpacing: string }).letterSpacing = '1px';
  ctx.fillStyle = WHITE;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 28, y + h / 2 + 1);
  (ctx as Ctx & { letterSpacing: string }).letterSpacing = '0px';
  ctx.restore();
}

/** Hazard "!" badge with a chevron tail hovering over the player when they stand in the danger zone. */
function drawAlertMarker(ctx: Ctx, x: number, y: number, t: number) {
  const bob = Math.sin(t * 14) * 2;
  const s = 1 + 0.08 * Math.abs(Math.sin(t * 9));
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.roundRect(-11, -28, 22, 21, 5);
  ctx.moveTo(-6.5, -8); ctx.lineTo(0, 0); ctx.lineTo(6.5, -8);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6.4;
  ctx.stroke();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.fillStyle = HAZ;
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(-2, -24, 4, 10.5, 1.5);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -10.5, 2.2, 0, TAU);
  ctx.fill();
  ctx.restore();
  bloom(ctx, x, y - 14 + bob, 24, HAZ_GLOW, 0.35);
}

export function drawBossOverlays(ctx: Ctx, game: Game, b: Boss, alpha: number) {
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  const t = game.time;
  if (b.hp <= 0) {
    drawBossDeathOverlays(ctx, game, bx, by);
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
    const label = ATTACK_LABELS[b.attack];
    ctx.save();
    ctx.font = TAG_FONT;
    (ctx as Ctx & { letterSpacing: string }).letterSpacing = '1px';
    const w = Math.ceil(ctx.measureText(label).width + 44);
    (ctx as Ctx & { letterSpacing: string }).letterSpacing = '0px';
    ctx.restore();
    const box = placeAttackTag(game, b, bx, by, w, 26);
    drawAttackTag(ctx, label, { x: Math.round(box.x), y: Math.round(box.y), w, h: 26 }, remaining, t);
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
