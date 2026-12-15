import {
  CONFIG as C, PALETTE as P, type Theme,
} from '../config';
import type { Game } from '../game';
import { footprint } from '../rivals';
import { BOSS } from '../boss';
import { type Ctx, TAU, T, ARENA_W, ARENA_H, box, disc, glow, clamp01, lerp } from './draw';
import { PICKUP_COLORS, bossPhase } from './actors';

// ---------------------------------------------------------------------------------------------
// Arena
// ---------------------------------------------------------------------------------------------

export function drawFloor(ctx: Ctx, game: Game, theme: Theme) {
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

export function drawBlocks(ctx: Ctx, game: Game, theme: Theme) {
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

export function drawDangerPreview(ctx: Ctx, game: Game) {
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

export function drawFlames(ctx: Ctx, game: Game) {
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

export function drawDebris(ctx: Ctx, game: Game, theme: Theme) {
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
// Light and atmosphere
// ---------------------------------------------------------------------------------------------

export function drawLighting(ctx: Ctx, game: Game, theme: Theme, alpha: number) {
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
export function drawVignette(ctx: Ctx, game: Game) {
  if (!vignetteCache || vignetteCache.ctx !== ctx || vignetteCache.stage !== game.stage) {
    const g = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2, 220, ARENA_W / 2, ARENA_H / 2, 520);
    g.addColorStop(0, 'rgba(5,10,16,0)');
    g.addColorStop(1, game.stage === 2 ? 'rgba(30,6,2,0.55)' : 'rgba(3,10,16,0.5)');
    vignetteCache = { ctx, stage: game.stage, gradient: g };
  }
  ctx.fillStyle = vignetteCache.gradient;
  ctx.fillRect(-10, -10, ARENA_W + 20, ARENA_H + 20);
}
