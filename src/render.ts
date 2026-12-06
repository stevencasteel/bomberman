import type { Effects } from './feedback';
import {
  CONFIG as C, LABELS, DIRECTIONS, PALETTE as P, THEMES, OWNER_COLORS,
  type Direction, type Theme,
} from './config';
import type { Bomb, Game, Pickup } from './game';
import type { Input } from './input';
import type { Minion } from './ai';
import { RIVAL, footprint, type Rival } from './rivals';
import { BOSS, type Boss } from './boss';

type Ctx = CanvasRenderingContext2D;
type Radii = number | number[];

const TAU = Math.PI * 2;
const T = C.tile;
const ARENA_W = C.columns * T;
const ARENA_H = C.rows * T;
const FOOTER_Y = C.hud + ARENA_H;

// ---------------------------------------------------------------------------------------------
// Drawing primitives
// ---------------------------------------------------------------------------------------------

function box(ctx: Ctx, x: number, y: number, w: number, h: number, color: string | CanvasGradient, r: Radii = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function disc(ctx: Ctx, x: number, y: number, r: number, color: string | CanvasGradient) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
  ctx.fill();
}

function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

function text(
  ctx: Ctx, label: string, x: number, y: number, size: number, color: string,
  align: CanvasTextAlign = 'left', weight = 700,
) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = align;
  ctx.fillText(label, x, y);
}

function poly(ctx: Ctx, points: number[], color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fill();
}

const rgbCache = new Map<string, string>();
/** '#rrggbb' -> 'r,g,b' for building rgba() glow stops. */
function rgb(hex: string): string {
  let value = rgbCache.get(hex);
  if (!value) {
    const n = parseInt(hex.slice(1, 7), 16);
    value = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    rgbCache.set(hex, value);
  }
  return value;
}

/** Soft radial light. Call inside an additive ('lighter') pass. */
function glow(ctx: Ctx, x: number, y: number, radius: number, hex: string, strength: number) {
  if (strength <= 0.003) return;
  const c = rgb(hex);
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, `rgba(${c},${Math.min(1, strength)})`);
  g.addColorStop(0.45, `rgba(${c},${Math.min(1, strength) * 0.35})`);
  g.addColorStop(1, `rgba(${c},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function formatTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

export function render(
  ctx: Ctx, game: Game, input: Input, alpha: number, suspended: boolean, effects: Effects,
) {
  const theme = THEMES[game.stage];
  ctx.fillStyle = P.void;
  ctx.fillRect(0, 0, C.size, C.size);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, C.hud, ARENA_W, ARENA_H);
  ctx.clip();
  const shake = effects.shake();
  ctx.translate(shake.x, C.hud + shake.y);

  drawFloor(ctx, game, theme);
  drawDangerPreview(ctx, game);
  drawBlocks(ctx, game, theme);
  if (game.boss) drawBossFloorWarnings(ctx, game, game.boss, alpha);
  for (const pickup of game.pickups) if (pickup.visible) drawPickup(ctx, game, pickup);
  drawFlames(ctx, game);
  drawDebris(ctx, game, theme);
  drawActors(ctx, game, alpha);
  if (game.boss) drawBossOverlays(ctx, game, game.boss, alpha);
  drawLighting(ctx, game, theme, alpha);
  effects.draw(ctx);
  drawVignette(ctx, game);
  ctx.restore();

  drawHud(ctx, game, theme);
  drawFooter(ctx, game, input, theme);
  drawOverlays(ctx, game, suspended);
}

// ---------------------------------------------------------------------------------------------
// Arena
// ---------------------------------------------------------------------------------------------

function drawFloor(ctx: Ctx, game: Game, theme: Theme) {
  const boss = game.stage === 2;
  for (let y = 0; y < C.rows; y++) {
    for (let x = 0; x < C.columns; x++) {
      if (game.board[y][x] === 'hard') continue;
      const px = x * T, py = y * T;
      box(ctx, px, py, T, T, (x + y) % 2 ? theme.floorA : theme.floorB);
      box(ctx, px, py, T, 1, theme.floorEdge);
      box(ctx, px, py + T - 1, T, 1, theme.floorSeam);
      box(ctx, px + T - 1, py, 1, T, theme.floorSeam);
      disc(ctx, px + 6, py + 6, 1.2, theme.floorBolt);
      disc(ctx, px + 42, py + 42, 1.2, theme.floorBolt);
      if ((x * 7 + y * 11) % 17 === 0) {
        box(ctx, px + 15, py + 17, 18, 13, theme.grate, 3);
        for (let n = 0; n < 4; n++) box(ctx, px + 17 + n * 4, py + 19, 2, 9, boss ? '#5b2e22' : '#2f4a50', 1);
      }
      if (boss && (x + y * 3) % 13 === 0) box(ctx, px + 8, py + 44, 32, 2, '#8d482e');
      if (boss && (x === 4 || x === 10) && (y === 2 || y === 8)) {
        // Furnace vents breathe with the King's pressure.
        box(ctx, px + 6, py + 14, 36, 20, '#191c20', 5);
        box(ctx, px + 8, py + 16, 32, 16, '#8d4a30', 4);
        for (let n = 0; n < 4; n++) box(ctx, px + 11 + n * 8, py + 15, 3, 18, '#262b30', 1);
      }
    }
  }
  // Blocks cast a short shadow onto the floor below and to the right.
  for (let y = 0; y < C.rows; y++) {
    for (let x = 0; x < C.columns; x++) {
      if (game.board[y][x] === 'floor') continue;
      if (game.board[y + 1]?.[x] === 'floor') box(ctx, x * T + 2, (y + 1) * T, T - 2, 9, P.shadowSoft, [0, 0, 6, 6]);
      if (game.board[y]?.[x + 1] === 'floor') box(ctx, (x + 1) * T, y * T + 8, 5, T - 4, P.shadowSoft, [0, 4, 4, 0]);
    }
  }
}

function drawBlocks(ctx: Ctx, game: Game, theme: Theme) {
  for (let y = 0; y < C.rows; y++) {
    for (let x = 0; x < C.columns; x++) {
      const tile = game.board[y][x];
      if (tile === 'hard') drawHardBlock(ctx, x * T, y * T, x, y, theme, game.stage === 2);
      else if (tile === 'soft') drawCrate(ctx, x * T, y * T, theme);
    }
  }
}

function drawHardBlock(ctx: Ctx, px: number, py: number, x: number, y: number, theme: Theme, hot: boolean) {
  box(ctx, px + 1, py + 2, 46, 46, theme.hardFaceDark, 7);
  box(ctx, px + 2, py + 30, 44, 16, theme.hardFace, [0, 0, 6, 6]);
  box(ctx, px + 2, py + 1, 44, 31, theme.hardTop, 6);
  box(ctx, px + 5, py + 3, 38, 3, theme.hardTopLight, 2);
  ctx.strokeStyle = theme.hardFaceDark;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(px + 10.5, py + 10.5, 27, 14);
  ctx.globalAlpha = 1;
  for (const [rx, ry] of [[8, 8], [40, 8], [8, 26], [40, 26]]) {
    disc(ctx, px + rx, py + ry + 0.8, 2.2, theme.hardFaceDark);
    disc(ctx, px + rx, py + ry, 1.8, theme.hardTrim);
  }
  for (let n = 0; n < 3; n++) box(ctx, px + 12 + n * 11, py + 34, 2, 9, theme.hardFaceDark, 1);
  if (hot && (x + y) % 2 === 0) box(ctx, px + 6, py + 31, 36, 2, theme.hardTrim, 1);
}

function drawCrate(ctx: Ctx, px: number, py: number, theme: Theme) {
  box(ctx, px + 3, py + 5, 42, 42, '#120e1088', 7);
  box(ctx, px + 3, py + 29, 42, 16, theme.crateFace, [0, 0, 6, 6]);
  box(ctx, px + 3, py + 2, 42, 30, theme.crateTop, 6);
  box(ctx, px + 5, py + 3, 38, 4, theme.crateTopLight, 3);
  // Plank seams.
  ctx.globalAlpha = 0.35;
  box(ctx, px + 4, py + 12, 40, 1.5, theme.crateFace);
  box(ctx, px + 4, py + 21, 40, 1.5, theme.crateFace);
  ctx.globalAlpha = 1;
  // Cross brace.
  ctx.strokeStyle = theme.crateBrace;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(px + 10, py + 8);
  ctx.lineTo(px + 38, py + 26);
  ctx.moveTo(px + 38, py + 8);
  ctx.lineTo(px + 10, py + 26);
  ctx.stroke();
  ctx.lineCap = 'butt';
  // Iron bands down the front.
  box(ctx, px + 7, py + 2, 4, 43, theme.crateBand, 1);
  box(ctx, px + 37, py + 2, 4, 43, theme.crateBand, 1);
  disc(ctx, px + 9, py + 37, 1.4, theme.crateBrace);
  disc(ctx, px + 39, py + 37, 1.4, theme.crateBrace);
}

function drawDangerPreview(ctx: Ctx, game: Game) {
  for (const bomb of game.bombs) {
    if (!Number.isFinite(bomb.fuse)) continue;
    const t = bomb.chained ? 1 : (C.dangerPreview - bomb.fuse) / C.dangerPreview;
    if (t <= 0) continue;
    const cells = footprint(game.board, game.bombs, { col: bomb.col, row: bomb.row }, bomb.range, bomb.id);
    ctx.globalAlpha = (0.08 + 0.2 * t) * (0.8 + 0.2 * Math.sin(game.time * 32));
    for (const c of cells) box(ctx, c.col * T + 3, c.row * T + 3, T - 6, T - 6, P.danger, 7);
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------
// Pickups, flames, debris
// ---------------------------------------------------------------------------------------------

const PICKUP_COLORS: Record<Pickup['kind'], string> = {
  bomb: P.pickupBomb, fire: P.pickupFire, speed: P.pickupSpeed, heart: P.pickupHeart, remote: P.pickupRemote,
};

function drawPickup(ctx: Ctx, game: Game, pickup: Pickup) {
  const age = game.time - (pickup.revealedAt ?? 0);
  const pop = Math.sin(Math.min(1, age / 0.18) * Math.PI) * 7;
  const bob = Math.sin(game.time * 3.2 + pickup.col) * 1.6;
  const px = (pickup.col + 0.5) * T, py = (pickup.row + 0.5) * T - pop + bob;
  const color = PICKUP_COLORS[pickup.kind];
  oval(ctx, px, (pickup.row + 0.5) * T + 15, 13 - bob * 0.6, 4, P.shadow);
  box(ctx, px - 16, py - 15, 32, 31, '#0d1a22', 9);
  box(ctx, px - 15, py - 16, 30, 30, '#152731', 8);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(px - 14, py - 15, 28, 28, 7);
  ctx.stroke();
  ctx.globalAlpha = 0.14;
  box(ctx, px - 13, py - 14, 26, 12, color, [6, 6, 0, 0]);
  ctx.globalAlpha = 1;
  drawPickupIcon(ctx, pickup.kind, px, py - 1, color, 1);
}

function drawPickupIcon(ctx: Ctx, kind: Pickup['kind'], px: number, py: number, color: string, scale: number) {
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (kind === 'bomb') {
    disc(ctx, -1, 2, 8, color);
    disc(ctx, -4, -1, 2.4, '#ffffffaa');
    box(ctx, 2, -9, 5, 4, color, 1);
    ctx.strokeStyle = P.fuseCord;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(5, -8);
    ctx.quadraticCurveTo(8, -12, 9, -13);
    ctx.stroke();
    disc(ctx, 9, -13, 1.8, P.spark);
  } else if (kind === 'fire') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.quadraticCurveTo(11, -2, 7, 6);
    ctx.quadraticCurveTo(0, 13, -7, 6);
    ctx.quadraticCurveTo(-11, -2, 0, -12);
    ctx.fill();
    ctx.fillStyle = P.flameCore;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.quadraticCurveTo(5, 2, 3, 6);
    ctx.quadraticCurveTo(0, 9, -3, 6);
    ctx.quadraticCurveTo(-5, 2, 0, -3);
    ctx.fill();
  } else if (kind === 'speed') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    for (const off of [-5, 4]) {
      ctx.beginPath();
      ctx.moveTo(off - 4, -8);
      ctx.lineTo(off + 4, 0);
      ctx.lineTo(off - 4, 8);
      ctx.stroke();
    }
  } else if (kind === 'heart') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.bezierCurveTo(-14, -1, -8, -13, 0, -5);
    ctx.bezierCurveTo(8, -13, 14, -1, 0, 9);
    ctx.fill();
    disc(ctx, -5, -4, 2, '#ffffff88');
  } else {
    box(ctx, -6, -5, 12, 15, color, 3);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(3, -5);
    ctx.lineTo(3, -12);
    ctx.stroke();
    disc(ctx, 3, -12, 2.2, P.spark);
    disc(ctx, 0, 1, 2.6, '#112835');
    box(ctx, -3, 6, 6, 2, '#112835', 1);
  }
  ctx.restore();
}

function drawFlames(ctx: Ctx, game: Game) {
  for (const flame of game.flames) {
    const lethal = flame.age < C.lethalLife;
    const fade = lethal ? 1 : clamp01((C.flameLife - flame.age) / (C.flameLife - C.lethalLife));
    const growth = clamp01(flame.age / 0.07);
    const keys = new Set(flame.cells.map(c => c.col * 64 + c.row));
    const origin = flame.cells[0];
    ctx.globalAlpha = lethal ? 0.97 : fade * 0.55;
    const layers: [number, string][] = lethal
      ? [[38, P.flameEdge], [26, P.flameBody], [11, P.flameCore]]
      : [[30, P.flameFade], [18, '#bd6944'], [8, '#efab6a']];
    for (const [thick, color] of layers) {
      for (const cell of flame.cells) {
        const fx = cell.col * T, fy = cell.row * T;
        const l = keys.has((cell.col - 1) * 64 + cell.row), r = keys.has((cell.col + 1) * 64 + cell.row);
        const u = keys.has(cell.col * 64 + cell.row - 1), d = keys.has(cell.col * 64 + cell.row + 1);
        const flicker = 1 + 0.09 * Math.sin(game.time * 47 + cell.col * 1.7 + cell.row * 2.3);
        const isOrigin = cell === origin;
        const w = thick * flicker * (isOrigin ? 1 : lerp(0.55, 1, growth));
        const half = w / 2, rad = half;
        if (l || r || (!u && !d)) {
          const x0 = l ? fx : fx + 24 - half, x1 = r ? fx + T : fx + 24 + half;
          box(ctx, x0, fy + 24 - half, x1 - x0, w, color, [l ? 0 : rad, r ? 0 : rad, r ? 0 : rad, l ? 0 : rad]);
        }
        if (u || d) {
          const y0 = u ? fy : fy + 24 - half, y1 = d ? fy + T : fy + 24 + half;
          box(ctx, fx + 24 - half, y0, w, y1 - y0, color, [u ? 0 : rad, u ? 0 : rad, d ? 0 : rad, d ? 0 : rad]);
        }
        if (isOrigin) disc(ctx, fx + 24, fy + 24, half + 4 * (1 - growth) + 3, color);
      }
    }
    ctx.globalAlpha = 1;
  }
}

function drawDebris(ctx: Ctx, game: Game, theme: Theme) {
  for (const d of game.debris) {
    ctx.globalAlpha = Math.max(0, 1 - d.age / 0.32);
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 9 + d.col, distance = d.age * (70 + (i % 3) * 18);
      const lift = Math.sin(clamp01(d.age / 0.32) * Math.PI) * 10;
      box(
        ctx,
        (d.col + 0.5) * T + Math.cos(a) * distance - 3,
        (d.row + 0.5) * T + Math.sin(a) * distance - 3 - lift,
        i % 3 ? 6 : 4, i % 3 ? 4 : 6,
        i % 2 ? theme.crateTopLight : theme.crateFace, 1,
      );
    }
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------
// Actors (depth sorted by feet position)
// ---------------------------------------------------------------------------------------------

function drawActors(ctx: Ctx, game: Game, alpha: number) {
  const list: { y: number; draw: () => void }[] = [];
  for (const bomb of game.bombs) {
    const p = game.bombPosition(bomb);
    list.push({ y: p.y, draw: () => drawBomb(ctx, game, bomb, p.x, p.y) });
  }
  for (const m of game.minions) {
    if (m.dead && m.deathAge >= 0.26) continue;
    const x = lerp(m.previousX, m.x, alpha), y = lerp(m.previousY, m.y, alpha);
    list.push({ y: y + 1, draw: () => drawMinion(ctx, game, m, x, y) });
  }
  for (const r of game.rivals) {
    if (r.hp <= 0 && r.deathAge >= 0.35) continue;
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
}

function drawBomb(ctx: Ctx, game: Game, bomb: Bomb, bx: number, by: number) {
  const placement = Math.max(0, 1 - (game.time - (bomb.placedAt ?? -10)) / 0.12);
  const timed = Number.isFinite(bomb.fuse);
  const urgent = bomb.chained || bomb.fuse < 0.7;
  const phase = timed ? C.bombFuse - bomb.fuse : game.time;
  const s = 1 - placement * 0.14 + Math.sin(phase * (urgent ? 30 : 11)) * 0.04;
  const blink = urgent && Math.sin(game.time * 38) > 0;
  const owner = OWNER_COLORS[bomb.owner] ?? P.bossFurnace;

  oval(ctx, bx, by + 14, 17 * s, 6, P.shadow);
  const g = ctx.createRadialGradient(bx - 6, by - 7, 2, bx, by, 18 * s);
  g.addColorStop(0, blink ? '#c06055' : '#4a6474');
  g.addColorStop(1, urgent ? P.bombShellHot : P.bombShell);
  disc(ctx, bx, by + 1, 17 * s, g);
  ctx.save();
  ctx.beginPath();
  ctx.arc(bx, by + 1, 17 * s, 0, TAU);
  ctx.clip();
  box(ctx, bx - 20, by + 2, 40, 5, owner);
  ctx.restore();
  oval(ctx, bx - 6, by - 7, 5 * s, 3 * s, '#ffffff4d');
  box(ctx, bx + 2, by - 19, 8, 6, P.bombCap, 2);
  ctx.strokeStyle = P.fuseCord;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(bx + 7, by - 18);
  ctx.quadraticCurveTo(bx + 9, by - 24, bx + 12, by - 25);
  ctx.stroke();
  if (timed) {
    const flick = 0.75 + 0.35 * Math.abs(Math.sin(game.time * 53 + bomb.id));
    disc(ctx, bx + 12, by - 25, (urgent ? 4.2 : 2.8) * flick, P.spark);
  }
  if (bomb.remote) {
    box(ctx, bx - 2, by - 29, 3, 11, P.remote);
    disc(ctx, bx - 0.5, by - 30, 3.2, Math.sin(game.time * 6) > 0 ? P.remote : '#3d7a63');
  }
  // Fuse ring: how long until it blows.
  const progress = timed ? clamp01(bomb.fuse / (bomb.initialFuse ?? C.bombFuse)) : 1;
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#0e1b24cc';
  ctx.beginPath();
  ctx.arc(bx, by + 1, 21, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = urgent ? P.spark : owner;
  ctx.beginPath();
  ctx.arc(bx, by + 1, 21, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
  ctx.stroke();
}

function drawMinion(ctx: Ctx, game: Game, m: Minion, mx: number, my: number) {
  if (m.dead) {
    if (m.deathAge < 0.06) {
      box(ctx, mx - 14, my - 4, 28, Math.max(2, 16 * (1 - m.deathAge / 0.06)), P.minionMouth, 3);
      return;
    }
    ctx.globalAlpha = Math.max(0, 1 - m.deathAge / 0.26);
    for (let i = 0; i < 7; i++) {
      const a = i * TAU / 7;
      box(ctx, mx + Math.cos(a) * m.deathAge * 115 - 3, my + Math.sin(a) * m.deathAge * 115 - 3, 6, 6,
        i % 2 ? P.minionMouth : P.minionA, 2);
    }
    ctx.globalAlpha = 1;
    return;
  }
  const hop = Math.abs(Math.sin(game.time * 9 + m.id * 1.3));
  const bob = -hop * 3;
  const squash = 1 + (1 - hop) * 0.08;
  const color = m.id % 2 ? P.minionB : P.minionA;
  oval(ctx, mx, my + 10, 15 - hop * 3, 5, P.shadow);
  box(ctx, mx - 15 * squash, my - 12 + bob, 30 * squash, 25, P.minionDark, 11);
  box(ctx, mx - 13 * squash, my - 12 + bob, 26 * squash, 22, color, 10);
  box(ctx, mx - 9, my - 10 + bob, 18, 4, '#ffffff22', 2);
  poly(ctx, [mx - 12, my - 9 + bob, mx - 9, my - 21 + bob, mx - 5, my - 10 + bob], P.minionHorn);
  poly(ctx, [mx + 12, my - 9 + bob, mx + 9, my - 21 + bob, mx + 5, my - 10 + bob], P.minionHorn);
  // One big eye that tracks the player.
  const dx = game.player.x - mx, dy = game.player.y - my, d = Math.max(1, Math.hypot(dx, dy));
  disc(ctx, mx, my - 2 + bob, 7, P.minionDark);
  disc(ctx, mx, my - 2 + bob, 5.5, P.minionEye);
  disc(ctx, mx + (dx / d) * 2.2, my - 2 + bob + (dy / d) * 2.2, 2.4, P.minionDark);
  box(ctx, mx - 5, my + 7 + bob, 10, 3, P.minionMouth, 2);
  const step = Math.sin(game.time * 18 + m.id) * 2;
  box(ctx, mx - 10, my + 11 + step * 0.5, 7, 4, '#c7bbab', 2);
  box(ctx, mx + 3, my + 11 - step * 0.5, 7, 4, '#c7bbab', 2);
}

function drawBomberBody(
  ctx: Ctx, x: number, y: number, bob: number, stride: number, facing: Direction,
  suit: string, suitDark: string, head: string, headShade: string, visor: string, eye: string,
  reach: number,
) {
  // Boots.
  box(ctx, x - 11, y + 6 + stride, 9, 7, P.playerTrim, 3);
  box(ctx, x + 2, y + 6 - stride, 9, 7, P.playerTrim, 3);
  // Body.
  box(ctx, x - 10, y - 6 + bob, 20, 18, suitDark, 6);
  box(ctx, x - 10, y - 7 + bob, 20, 15, suit, 6);
  box(ctx, x - 6, y + 4 + bob, 12, 3, '#00000033', 1);
  // Mittens.
  box(ctx, x - 16 - reach, y - 4 + bob - stride * 0.5, 7, 10, head, 3);
  box(ctx, x + 9 + reach, y - 4 + bob + stride * 0.5, 7, 10, head, 3);
  // Helmet.
  box(ctx, x - 15, y - 23 + bob, 30, 24, headShade, 10);
  box(ctx, x - 14, y - 25 + bob, 28, 22, head, 9);
  box(ctx, x - 10, y - 23 + bob, 12, 3, '#ffffff55', 2);
  const look = facing === 'left' ? -3 : facing === 'right' ? 3 : 0;
  if (facing === 'up') {
    box(ctx, x - 9, y - 16 + bob, 18, 6, headShade, 3);
  } else {
    box(ctx, x - 10 + look, y - 17 + bob, 20, 11, visor, 5);
    box(ctx, x - 5 + look, y - 15 + bob, 2.5, 6, eye, 1);
    box(ctx, x + 3 + look, y - 15 + bob, 2.5, 6, eye, 1);
  }
}

function drawRival(ctx: Ctx, game: Game, r: Rival, rx: number, ry: number) {
  const color = r.id === 1 ? P.rivalA : P.rivalB;
  const dark = r.id === 1 ? P.rivalADark : P.rivalBDark;
  if (r.hp <= 0) {
    ctx.globalAlpha = 1 - r.deathAge / 0.35;
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10;
      box(ctx, rx + Math.cos(a) * r.deathAge * 120 - 3, ry + Math.sin(a) * r.deathAge * 120 - 3, 7, 7,
        i % 2 ? color : P.rivalSuit, 2);
    }
    ctx.globalAlpha = 1;
    return;
  }
  const active = game.rivalPockets[r.id - 1].active;
  const moving = Math.hypot(r.x - r.previousX, r.y - r.previousY) > 0.01;
  const bob = Math.sin(game.time * (active ? 8 : 2) + r.id) * 1.2;
  const stride = moving ? Math.sin(game.time * 16 + r.id) * 3 : 0;
  oval(ctx, rx, ry + 9, 17, 6, P.shadow);
  ctx.save();
  if (r.invulnerability > 0) ctx.globalAlpha = Math.sin(game.time * 35) > 0 ? 1 : 0.45;
  const facing: Direction = active ? r.facing : game.player.x < rx ? 'left' : 'right';
  drawBomberBody(ctx, rx, ry, bob, stride, facing, P.rivalSuit, '#222f3d', color, dark, P.rivalVisor, P.rivalEye, 0);
  if (r.id === 1) {
    // Rival A: a swept fin crest.
    poly(ctx, [rx - 6, ry - 24 + bob, rx + 2, ry - 37 + bob, rx + 8, ry - 24 + bob], dark);
    poly(ctx, [rx - 4, ry - 24 + bob, rx + 2, ry - 34 + bob, rx + 5, ry - 24 + bob], color);
  } else {
    // Rival B: twin horns.
    poly(ctx, [rx - 13, ry - 20 + bob, rx - 16, ry - 33 + bob, rx - 6, ry - 24 + bob], dark);
    poly(ctx, [rx + 13, ry - 20 + bob, rx + 16, ry - 33 + bob, rx + 6, ry - 24 + bob], dark);
  }
  if (r.invulnerability > RIVAL.invulnerability - 0.08) {
    ctx.globalAlpha = 0.7;
    box(ctx, rx - 15, ry - 25 + bob, 30, 38, '#ffffff', 10);
  }
  ctx.restore();
  // HP pips.
  const w = RIVAL.hp * 9 + 3;
  box(ctx, rx - w / 2, ry - 47, w, 8, '#0f1a22dd', 3);
  for (let i = 0; i < RIVAL.hp; i++) box(ctx, rx - w / 2 + 3 + i * 9, ry - 45, 6, 4, i < r.hp ? color : '#354550', 1);
}

function drawPlayer(ctx: Ctx, game: Game, x: number, y: number) {
  const p = game.player;
  if (game.dead) {
    const progress = game.deathAge / C.respawnDelay;
    ctx.globalAlpha = Math.max(0, 1 - progress);
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6, distance = progress * 70;
      box(ctx, x + Math.cos(angle) * distance - 3, y + Math.sin(angle) * distance - 3, 6, 6,
        i % 2 ? P.shield : P.alert, 2);
    }
    ctx.globalAlpha = 1;
    return;
  }
  const bob = p.moving ? Math.sin(p.walk * 2) * 1.2 : Math.sin(game.time * 2.5) * 0.5;
  const stride = p.moving ? Math.sin(p.walk) * 3 : 0;
  const reach = game.placementAge < 0.17 ? Math.sin(game.placementAge / 0.17 * Math.PI) * 3 : 0;
  oval(ctx, x, y + 9, 17, 6, P.shadow);
  ctx.save();
  if (game.protection > 0) ctx.globalAlpha = Math.sin(game.time * 25) > 0 ? 1 : 0.5;
  drawBomberBody(ctx, x, y, bob, stride, p.facing, P.playerSuit, P.playerSuitDark, P.player, P.playerShade,
    P.playerVisor, P.playerEye, reach);
  // Antenna knob.
  box(ctx, x - 1, y - 30 + bob, 2, 6, P.playerShade, 1);
  disc(ctx, x, y - 31 + bob, 4, P.playerTrim);
  disc(ctx, x - 1.2, y - 32.3 + bob, 1.3, '#ffe3c4');
  ctx.restore();
  if (game.protection > 0) {
    ctx.strokeStyle = P.shield;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.5 + 0.5 * clamp01(game.protection / C.protection);
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 21, 11, 0, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------------------------
// The Boiler King
// ---------------------------------------------------------------------------------------------

const bossPhase = (b: Boss) => (b.hp > 8 ? 1 : b.hp > 4 ? 2 : 3);
const warningColor = (b: Boss) => (b.attack === 'forge' ? P.warnForge : b.attack === 'kick' ? P.warnKick : P.warnCharge);

function drawBossFloorWarnings(ctx: Ctx, game: Game, b: Boss, alpha: number) {
  if (b.hp <= 0 || (b.state !== 'telegraph' && b.state !== 'flight')) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  const color = warningColor(b);
  const duration = b.attack === 'forge' ? BOSS.forgeWarning : b.attack === 'kick' ? BOSS.kickWarning : BOSS.chargeWarning;
  const progress = b.state === 'flight' ? 1 : clamp01(1 - b.timer / duration);
  const pulse = 0.7 + 0.3 * Math.sin(game.time * 24);
  for (const mark of b.marks) {
    const mx = (mark.col + 0.5) * T, my = (mark.row + 0.5) * T;
    ctx.globalAlpha = 0.28 * pulse;
    box(ctx, mx - 22, my - 22, 44, 44, color, 6);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(mx - 20, my - 20, 40, 40, 5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx, my, 13, -Math.PI / 2, -Math.PI / 2 + progress * TAU);
    ctx.stroke();
  }
  if (b.attack !== 'forge') {
    const [dx, dy] = DIRECTIONS[b.direction];
    const reach = b.attack === 'charge' ? 4 : 2;
    for (let n = 1; n <= reach; n++) {
      const x = bx + dx * n * T, y = by + dy * n * T;
      if (game.board[Math.floor(y / T)]?.[Math.floor(x / T)] === 'hard') break;
      const lit = progress * reach >= n - 1;
      ctx.globalAlpha = lit ? 0.32 * pulse : 0.12;
      box(ctx, x - 22, y - 22, 44, 44, color, 6);
      ctx.globalAlpha = lit ? 1 : 0.4;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - dx * 9 - dy * 10, y - dy * 9 + dx * 10);
      ctx.lineTo(x + dx * 8, y + dy * 8);
      ctx.lineTo(x - dx * 9 + dy * 10, y - dy * 9 - dx * 10);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function drawBossOverlays(ctx: Ctx, game: Game, b: Boss, alpha: number) {
  if (b.hp <= 0) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  if (b.state === 'flight') {
    // Forged bombs arc from the furnace to their marks.
    const t = clamp01(1 - b.timer / BOSS.flight);
    for (const mark of b.marks) {
      const mx = (mark.col + 0.5) * T, my = (mark.row + 0.5) * T;
      const x = lerp(bx, mx, t), y = lerp(by, my, t) - Math.sin(t * Math.PI) * 74;
      oval(ctx, x, lerp(by, my, t) + 12, 10 * (0.5 + t * 0.5), 4, P.shadow);
      disc(ctx, x, y, 12, '#3a2622');
      disc(ctx, x - 3, y - 3, 8, P.bossFurnace);
      disc(ctx, x - 4, y - 5, 3, P.bossEye);
    }
  }
  if (b.state === 'telegraph' || b.state === 'flight') {
    const label = b.attack === 'forge' ? 'FORGE DROP' : b.attack === 'kick' ? 'BOILER KICK' : 'PRESSURE CHARGE';
    const y = Math.max(20, by - 86);
    box(ctx, bx - 68, y - 13, 136, 20, '#0f1a22ee', 5);
    box(ctx, bx - 68, y + 5, 136, 2, warningColor(b), 1);
    text(ctx, label, bx, y + 1, 11, warningColor(b), 'center');
  }
  if (b.phaseFlash > 0) {
    ctx.strokeStyle = P.alert;
    ctx.lineWidth = 3;
    ctx.globalAlpha = b.phaseFlash / 0.35;
    ctx.beginPath();
    ctx.arc(bx, by, 44 + (1 - b.phaseFlash / 0.35) * 26, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawBoss(ctx: Ctx, game: Game, b: Boss, bx: number, by: number) {
  if (b.hp <= 0) {
    if (game.clearAge >= 0.7) return;
    const t = Math.max(0, game.clearAge);
    ctx.globalAlpha = 1 - t / 0.7;
    for (let i = 0; i < 16; i++) {
      const a = i * TAU / 16 + 0.3;
      const d = t * (150 + (i % 3) * 40);
      box(ctx, bx + Math.cos(a) * d - 6, by + Math.sin(a) * d - 6 - Math.sin(t * 4) * 20, 12, 9,
        [P.bossShell, P.bossIron, P.bossCrown, P.bossShellDark][i % 4], 3);
    }
    ctx.strokeStyle = P.steam;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bx, by, 20 + t * 220, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  const phase = bossPhase(b);
  const moving = Math.hypot(b.x - b.previousX, b.y - b.previousY) > 0.01;
  const stomp = moving ? Math.sin(game.time * 15) : 0;
  let lean = 0;
  if (b.state === 'telegraph') {
    const [dx] = DIRECTIONS[b.direction];
    lean = b.attack === 'forge' ? 0 : dx * 4 * Math.sin(game.time * 30);
  }
  const x = bx + lean, y = by;
  const heat = phase === 1 ? 0 : phase === 2 ? 0.5 : 1;
  const flicker = 0.85 + 0.15 * Math.sin(game.time * (14 + phase * 6));

  oval(ctx, bx, by + 22, 40, 13, P.shadow);
  ctx.save();
  if (b.invulnerability > 0) ctx.globalAlpha = Math.sin(game.time * 40) > 0 ? 1 : 0.6;

  // Legs.
  box(ctx, x - 28, y + 12 - Math.max(0, stomp) * 4, 18, 18, P.bossIron, 4);
  box(ctx, x + 10, y + 12 - Math.max(0, -stomp) * 4, 18, 18, P.bossIron, 4);
  box(ctx, x - 31, y + 25 - Math.max(0, stomp) * 4, 24, 7, P.bossShellDark, 3);
  box(ctx, x + 7, y + 25 - Math.max(0, -stomp) * 4, 24, 7, P.bossShellDark, 3);
  // Piston arms and claws.
  for (const side of [-1, 1]) {
    const ax = x + side * 40;
    box(ctx, ax - 7, y - 26, 14, 28, P.bossIron, 4);
    box(ctx, ax - 5, y - 24, 4, 24, P.bossIronLight, 2);
    box(ctx, ax - 9, y - 30, 18, 7, '#a8a09a', 3);
    box(ctx, ax - 8, y - 1, 16, 20, P.bossShellLight, 5);
    poly(ctx, [ax - 8, y + 17, ax - 4, y + 25, ax, y + 17], P.bossShellDark);
    poly(ctx, [ax, y + 17, ax + 4, y + 25, ax + 8, y + 17], P.bossShellDark);
  }
  // Boiler body.
  box(ctx, x - 36, y - 38, 72, 64, P.bossShellDark, 18);
  const g = ctx.createLinearGradient(x, y - 36, x, y + 22);
  g.addColorStop(0, P.bossShellLight);
  g.addColorStop(0.35, P.bossShell);
  g.addColorStop(1, P.bossShellDark);
  box(ctx, x - 32, y - 36, 64, 56, g, 16);
  for (let i = 0; i < 7; i++) disc(ctx, x - 27 + i * 9, y - 32, 1.6, P.bossShellDark);
  // Faceplate and eyes.
  box(ctx, x - 26, y - 28, 52, 22, P.bossFace, 8);
  const eye = phase === 3 ? '#ff7b5c' : P.bossEye;
  const lookX = Math.sign(game.player.x - bx) * 2;
  poly(ctx, [x - 21 + lookX, y - 21, x - 7 + lookX, y - 18, x - 7 + lookX, y - 13, x - 21 + lookX, y - 15], eye);
  poly(ctx, [x + 21 + lookX, y - 21, x + 7 + lookX, y - 18, x + 7 + lookX, y - 13, x + 21 + lookX, y - 15], eye);
  // Furnace mouth.
  box(ctx, x - 25, y - 1, 50, 20, '#2b2427', 6);
  box(ctx, x - 21, y + 2, 42, 14, heat > 0.7 ? P.bossFurnaceHot : P.bossFurnace, 4);
  ctx.save();
  ctx.globalAlpha *= 0.6 * flicker;
  box(ctx, x - 16, y + 6, 32, 6, P.bossEye, 3);
  ctx.restore();
  for (let i = 0; i < 5; i++) box(ctx, x - 17 + i * 8, y + 1, 3, 16, '#3a2e33', 1);
  // Chimney with steam.
  box(ctx, x + 18, y - 52, 13, 18, P.bossIron, 3);
  box(ctx, x + 16, y - 55, 17, 5, '#a8a09a', 2);
  const bodyAlpha = ctx.globalAlpha;
  for (let i = 0; i < 3; i++) {
    const t = (game.time * (0.9 + phase * 0.35) + i / 3) % 1;
    ctx.globalAlpha = bodyAlpha * (1 - t) * 0.5;
    disc(ctx, x + 25 + Math.sin(t * 6 + i) * 4, y - 60 - t * 30, 4 + t * 7, P.steam);
  }
  ctx.globalAlpha = bodyAlpha;
  // Crown.
  poly(ctx, [x - 26, y - 34, x - 30, y - 54, x - 15, y - 44, x - 2, y - 60, x + 12, y - 44, x + 14, y - 34], P.bossCrown);
  box(ctx, x - 26, y - 38, 40, 6, P.bossCrownLight, 2);
  disc(ctx, x - 2, y - 44, 5, '#c4322a');
  disc(ctx, x - 3.5, y - 45.5, 1.6, '#ffd0c4');
  // Pressure gauge: the needle climbs toward the red as the King takes damage.
  const gx = x - 31, gy = y - 31;
  disc(ctx, gx, gy, 12, P.bossIron);
  disc(ctx, gx, gy, 9.5, P.gaugeFace);
  ctx.strokeStyle = '#d4483a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(gx, gy, 7, -0.2, 0.75);
  ctx.stroke();
  const pressure = 1 - b.hp / BOSS.hp;
  const angle = lerp(-2.6, 0.55, pressure) + Math.sin(game.time * (18 + phase * 10)) * 0.05 * phase;
  ctx.strokeStyle = P.gaugeNeedle;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(gx + Math.cos(angle) * 8, gy + Math.sin(angle) * 8);
  ctx.stroke();
  disc(ctx, gx, gy, 1.8, P.bossFace);
  if (phase > 1) {
    box(ctx, x - 39, y - 4, 4, 12, P.alert, 2);
    box(ctx, x + 35, y - 4, 4, 12, P.alert, 2);
  }
  // Hit flash.
  if (b.invulnerability > BOSS.invulnerability - 0.08) {
    ctx.globalAlpha = 0.65;
    box(ctx, x - 36, y - 38, 72, 64, '#ffffff', 18);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Light and atmosphere
// ---------------------------------------------------------------------------------------------

function drawLighting(ctx: Ctx, game: Game, theme: Theme, alpha: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const flame of game.flames) {
    const life = flame.age < C.lethalLife ? 1 : clamp01((C.flameLife - flame.age) / (C.flameLife - C.lethalLife));
    for (const c of flame.cells) glow(ctx, (c.col + 0.5) * T, (c.row + 0.5) * T, 54, '#ff8a3c', 0.32 * life);
  }
  for (const bomb of game.bombs) {
    if (!Number.isFinite(bomb.fuse)) continue;
    const p = game.bombPosition(bomb);
    const urgent = bomb.chained || bomb.fuse < 0.7;
    glow(ctx, p.x + 12, p.y - 25, urgent ? 34 : 22, '#ffd58a', urgent ? 0.4 : 0.22);
  }
  for (const pickup of game.pickups) {
    if (!pickup.visible) continue;
    glow(ctx, (pickup.col + 0.5) * T, (pickup.row + 0.5) * T, 30, PICKUP_COLORS[pickup.kind], 0.12 + 0.05 * Math.sin(game.time * 3));
  }
  if (game.stage === 2) {
    for (let y = 0; y < C.rows; y++) {
      for (let x = 0; x < C.columns; x++) {
        if (game.board[y][x] !== 'floor') continue;
        const vent = (x === 4 || x === 10) && (y === 2 || y === 8);
        const grate = (x * 7 + y * 11) % 17 === 0;
        if (!vent && !grate) continue;
        const heat = game.boss ? 1 - game.boss.hp / BOSS.hp : 0;
        glow(ctx, (x + 0.5) * T, (y + 0.5) * T, vent ? 46 : 26, theme.grateGlow,
          (vent ? 0.16 : 0.07) + heat * 0.12 + 0.04 * Math.sin(game.time * 4 + x));
      }
    }
  }
  const b = game.boss;
  if (b && b.hp > 0) {
    const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
    const phase = bossPhase(b);
    glow(ctx, bx, by + 10, 70 + phase * 10, '#ff6a2a', 0.18 + phase * 0.07 + 0.04 * Math.sin(game.time * 12));
  }
  if (!game.dead) {
    const p = game.player;
    glow(ctx, p.x, p.y - 31, 16, P.playerTrim, 0.25);
    if (game.protection > 0) glow(ctx, p.x, p.y, 34, P.shield, 0.18);
  }
  ctx.restore();
}

let vignetteCache: { ctx: Ctx; stage: number; gradient: CanvasGradient } | null = null;
function drawVignette(ctx: Ctx, game: Game) {
  if (!vignetteCache || vignetteCache.ctx !== ctx || vignetteCache.stage !== game.stage) {
    const g = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2, 220, ARENA_W / 2, ARENA_H / 2, 520);
    g.addColorStop(0, 'rgba(5,10,16,0)');
    g.addColorStop(1, game.stage === 2 ? 'rgba(30,6,2,0.55)' : 'rgba(3,10,16,0.5)');
    vignetteCache = { ctx, stage: game.stage, gradient: g };
  }
  ctx.fillStyle = vignetteCache.gradient;
  ctx.fillRect(-10, -10, ARENA_W + 20, ARENA_H + 20);
}

// ---------------------------------------------------------------------------------------------
// HUD, footer and overlays
// ---------------------------------------------------------------------------------------------

function drawHelmet(ctx: Ctx, x: number, y: number, filled: boolean, alarm: number) {
  if (filled) {
    box(ctx, x - 8, y - 7, 16, 14, P.playerShade, 6);
    box(ctx, x - 8, y - 8, 16, 13, P.player, 5);
    box(ctx, x - 5, y - 4, 10, 5, P.playerVisor, 2);
    disc(ctx, x, y - 10, 2.2, P.playerTrim);
  } else {
    ctx.strokeStyle = alarm > 0 ? `rgba(255,90,60,${0.5 + 0.5 * alarm})` : P.hudSlot;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - 7, y - 7, 14, 13, 5);
    ctx.stroke();
  }
}

function drawHud(ctx: Ctx, game: Game, theme: Theme) {
  box(ctx, 0, 0, C.size, C.hud, P.hud);
  box(ctx, 0, C.hud - 2, C.size, 2, theme.accent);
  const boss = game.stage === 2;
  text(ctx, boss ? 'BOILER KING' : 'BOILERWORKS', 18, 24, 17, theme.title);
  text(ctx, boss ? '02 / THE FURNACE' : '01 / CLEAR THE FLOOR', 19, 38, 9, theme.subtitle);

  if (game.boss) {
    const b = game.boss;
    const phase = bossPhase(b);
    text(ctx, 'PRESSURE', 268, 21, 9, theme.subtitle);
    for (let i = 0; i < BOSS.hp; i++) {
      const x = 268 + i * 15;
      box(ctx, x, 26, 13, 12, P.hudSlot, 3);
      if (i < b.hp) box(ctx, x + 1, 27, 11, 10, phase === 3 ? P.bossFurnaceHot : phase === 2 ? P.bossFurnace : P.bossCrown, 2);
    }
  } else {
    const minions = game.minions.filter(m => !m.dead).length;
    const rivals = game.rivals.filter(r => r.hp > 0).length;
    text(ctx, 'ENEMIES', 268, 21, 9, theme.subtitle);
    for (let i = 0; i < game.minions.length; i++) {
      disc(ctx, 274 + i * 16, 32, 5.5, P.hudSlot);
      if (i < minions) disc(ctx, 274 + i * 16, 32, 4.5, P.minionA);
    }
    for (let i = 0; i < game.rivals.length; i++) {
      const alive = i < rivals;
      const x = 274 + (game.minions.length + i) * 16 + 4;
      box(ctx, x - 6, 26, 12, 12, P.hudSlot, 4);
      if (alive) box(ctx, x - 5, 27, 10, 10, i === 0 ? P.rivalA : P.rivalB, 3);
    }
  }

  const alarm = game.dead && game.lives === 0 ? 0.5 + 0.5 * Math.sin(game.time * 22) : 0;
  for (let i = 0; i < 3; i++) drawHelmet(ctx, 498 + i * 21, 26, i < game.lives, alarm);

  const available = game.capacity - game.bombs.filter(b => b.owner === 0).length;
  drawPickupIcon(ctx, 'bomb', 576, 24, P.pickupBomb, 0.75);
  text(ctx, `${available}/${game.capacity}`, 588, 29, 12, P.text);
  drawPickupIcon(ctx, game.remote ? 'remote' : 'fire', 640, 24, game.remote ? P.pickupRemote : P.pickupFire, 0.75);
  text(ctx, game.remote ? `${game.range}·C` : `${game.range}`, 652, 29, 12, P.text);
}

function keycap(ctx: Ctx, label: string, x: number, y: number, lit: boolean, w = 26) {
  box(ctx, x, y + 2, w, 25, '#0a1218', 5);
  box(ctx, x, y, w, 25, lit ? P.keycapLit : P.keycap, 5);
  text(ctx, label, x + w / 2, y + 18, 15, lit ? P.keycapTextLit : P.keycapText, 'center');
}

function drawFooter(ctx: Ctx, game: Game, input: Input, theme: Theme) {
  const y = FOOTER_Y;
  box(ctx, 0, y, C.size, C.hud, P.hud);
  box(ctx, 0, y, C.size, 2, theme.accent);
  const age = game.time - game.hintStarted;
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - age);
  if (teach > 0) {
    ctx.globalAlpha = teach;
    const dirs: Direction[] = ['left', 'up', 'down', 'right'];
    dirs.forEach((d, i) => keycap(ctx, LABELS[d], 14 + i * 29, y + 10, input.down(d)));
    text(ctx, 'MOVE', 134, y + 28, 11, P.textMuted);
    keycap(ctx, LABELS.bomb, 178, y + 10, input.down('bomb'));
    text(ctx, 'BOMB', 210, y + 28, 11, P.textMuted);
    ctx.globalAlpha = 1;
  }
  if (game.remote) {
    keycap(ctx, LABELS.detonate, 258, y + 10, input.down('detonate'));
    text(ctx, 'DETONATE', 290, y + 28, 11, P.pickupRemote);
  }
  const time = game.finalTime ?? game.time;
  text(ctx, 'TIME', 392, y + 22, 9, P.textMuted);
  text(ctx, formatTime(time), 392, y + 37, 14, P.text);
  if (game.bestTime !== null) {
    text(ctx, 'BEST', 466, y + 22, 9, P.textMuted);
    text(ctx, formatTime(game.bestTime), 466, y + 37, 14, P.gold);
  }
  text(ctx, 'H HELP', 560, y + 30, 10, P.textMuted);
  text(ctx, game.soundEnabled ? 'M SOUND' : 'M MUTED', 614, y + 30, 10, game.soundEnabled ? P.textMuted : P.alert);
  text(ctx, 'R RESET', 706, y + 30, 10, P.textMuted, 'right');
}

function drawOverlays(ctx: Ctx, game: Game, suspended: boolean) {
  const cy = C.hud + ARENA_H / 2;
  if (game.clearAge >= 0) {
    const t = clamp01(game.clearAge / 0.25);
    const slide = (1 - t) * 16;
    ctx.globalAlpha = t;
    const tall = game.stage === 2;
    const h = tall ? 112 : 78;
    box(ctx, 160, cy - h / 2 + slide, 400, h, '#0c161ef2', 10);
    box(ctx, 160, cy - h / 2 + slide, 400, 3, game.stage === 2 ? P.bossFurnace : P.notice, [10, 10, 0, 0]);
    if (game.stage === 1) {
      text(ctx, 'ARENA CLEAR', 360, cy - 2 + slide, 26, P.text, 'center', 800);
      text(ctx, 'THE BOILER KING AWAITS', 360, cy + 22 + slide, 11, P.textMuted, 'center');
    } else {
      text(ctx, 'SLICE CLEAR', 360, cy - 18 + slide, 26, P.text, 'center', 800);
      text(ctx, `TIME ${formatTime(game.finalTime ?? game.time)}`, 360, cy + 10 + slide, 15, P.text, 'center');
      const best = game.newBest ? 'NEW BEST' : game.bestTime !== null ? `BEST ${formatTime(game.bestTime)}` : '';
      text(ctx, best, 360, cy + 34 + slide, 12, P.gold, 'center');
    }
    ctx.globalAlpha = 1;
  } else if (game.time < game.noticeUntil) {
    const fade = clamp01((game.noticeUntil - game.time) / 0.25);
    ctx.globalAlpha = fade;
    box(ctx, 160, C.hud + ARENA_H - 50, 400, 34, '#0c161eee', 8);
    text(ctx, game.notice, 360, C.hud + ARENA_H - 28, 14, P.notice, 'center');
    ctx.globalAlpha = 1;
  }
  if (game.dead) {
    box(ctx, 262, C.hud + 10, 196, 30, '#0c161eee', 6);
    text(ctx, game.lives ? 'RESPAWNING' : 'OUT OF LIVES · NEW RUN', 360, C.hud + 30, 12, P.alert, 'center');
  }
  if (suspended) {
    ctx.fillStyle = '#060b10b0';
    ctx.fillRect(0, C.hud, ARENA_W, ARENA_H);
    box(ctx, 220, cy - 38, 280, 76, '#0c161ef5', 10);
    text(ctx, 'PAUSED', 360, cy - 4, 24, P.text, 'center', 800);
    text(ctx, 'CLICK TO RETURN TO THE ARENA', 360, cy + 22, 11, P.textMuted, 'center');
  }
}
