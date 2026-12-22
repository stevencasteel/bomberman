/** The still parts of a room: floor, walls, gratings, pipe mouths. Painted once per level and scale. */
import { ACTS, C, T, TAU, disc, fade, hash, line, mix, oval, rect, type Act, type Ctx } from './ink.ts';
import { TILE, DX, DY, type Board } from '../sim.ts';
import type { Level } from '../levels.ts';

const FACE = 17;
/** Room painted around the grid so slabs and outlines have somewhere to go. */
const PAD = 40;

export type Layers = { floor: HTMLCanvasElement; walls: HTMLCanvasElement; pad: number; scale: number };

/** Walls that touch the room. Solid rock further out is left as darkness, so every room has its own silhouette. */
export function shellOf(b: Board): boolean[] {
  return Array.from({ length: b.w * b.h }, (_, c) => {
    if (b.tiles[c] !== TILE.wall) return false;
    const x = c % b.w, y = Math.floor(c / b.w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= b.w || ny >= b.h) continue;
      const t = b.tiles[ny * b.w + nx];
      if (t !== TILE.wall && t !== TILE.void) return true;
    }
    return false;
  });
}

const cache = new Map<string, Layers>();
export function layersOf(level: Level, b: Board, scale: number): Layers {
  const id = `${level.name}@${scale.toFixed(3)}`;
  let l = cache.get(id);
  if (!l) {
    if (cache.size > 6) cache.delete(cache.keys().next().value!);
    const act = ACTS[level.act];
    const paint = (draw: (ctx: Ctx) => void) => {
      const s = document.createElement('canvas');
      s.width = Math.ceil((b.w * T + PAD * 2) * scale); s.height = Math.ceil((b.h * T + PAD * 2) * scale);
      const ctx = s.getContext('2d')!;
      ctx.scale(scale, scale); ctx.translate(PAD, PAD);
      draw(ctx);
      return s;
    };
    const shell = shellOf(b);
    l = { floor: paint(ctx => paintFloor(ctx, b, act, shell)), walls: paint(ctx => paintWalls(ctx, b, act, shell)), pad: PAD, scale };
    cache.set(id, l);
  }
  return l;
}

const at = (b: Board, x: number, y: number) => (x < 0 || y < 0 || x >= b.w || y >= b.h ? TILE.void : b.tiles[y * b.w + x]);

function paintFloor(ctx: Ctx, b: Board, act: Act, shell: boolean[]) {
  // The slab everything stands on.
  for (let c = 0; c < shell.length; c++) if (shell[c] || (b.tiles[c] !== TILE.wall && b.tiles[c] !== TILE.void)) {
    const x = (c % b.w) * T, y = Math.floor(c / b.w) * T;
    rect(ctx, x - 5, y - 5, T + 10, T + 10 + 20, C.ink, 14);
  }
  for (let c = 0; c < shell.length; c++) if (shell[c]) rect(ctx, (c % b.w) * T, Math.floor(c / b.w) * T, T, T + 20, mix(act.face, C.ink, 0.45), 9);

  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const t = at(b, x, y), px = x * T, py = y * T;
    if (t !== TILE.floor && t !== TILE.grate && t !== TILE.pipe) continue;
    rect(ctx, px - 6, py - 6, T + 12, T + 12, (x + y) % 2 ? act.floor : act.floorAlt);
  }
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const t = at(b, x, y), px = x * T, py = y * T;
    if (t !== TILE.floor && t !== TILE.grate) continue;
    rect(ctx, px, py, T, T, (x + y) % 2 ? act.floor : act.floorAlt);
    const n = hash(x, y, b.w);
    if (n < 0.1) line(ctx, [px + 12, py + 14, px + 20, py + 20, px + 18, py + 28], act.seam, 1.6);
    else if (n < 0.24) { disc(ctx, px + 8, py + 8, 1.5, act.seam); disc(ctx, px + 40, py + 40, 1.5, act.seam); }
    if (t === TILE.grate) paintGrate(ctx, px, py, act);
  }
  // Walls lean a soft shadow onto the floor.
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const t = at(b, x, y);
    if (t !== TILE.floor && t !== TILE.grate) continue;
    const px = x * T, py = y * T;
    const shade = (x0: number, y0: number, x1: number, y1: number, a: number) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, fade(C.ink, a)); g.addColorStop(1, fade(C.ink, 0));
      ctx.fillStyle = g; ctx.fillRect(px, py, T, T);
    };
    if (at(b, x, y - 1) === TILE.wall) shade(px, py, px, py + 20, 0.5);
    if (at(b, x - 1, y) === TILE.wall) shade(px, py, px + 12, py, 0.28);
  }
}

function paintGrate(ctx: Ctx, px: number, py: number, act: Act) {
  rect(ctx, px + 1, py + 1, T - 2, T - 2, C.ink, 7);
  rect(ctx, px + 4, py + 4, T - 8, T - 8, act.pit, 5);
  for (let i = 0; i < 4; i++) {
    rect(ctx, px + 7 + i * 9.7, py + 3, 5.2, T - 6, mix(act.face, act.pit, 0.35), 2.6);
    rect(ctx, px + 7 + i * 9.7, py + 3, 2.2, T - 6, act.top, 1.4);
  }
  rect(ctx, px + 3, py + T / 2 - 3, T - 6, 5, act.face, 2.5);
}

function paintWalls(ctx: Ctx, b: Board, act: Act, shell: boolean[]) {
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < b.w && y < b.h && (shell[y * b.w + x] || b.tiles[y * b.w + x] === TILE.pipe);
  const open = (x: number, y: number) => { const t = at(b, x, y); return t === TILE.floor || t === TILE.grate; };
  const cells: [number, number][] = [];
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (wall(x, y)) cells.push([x, y]);
  const R = 10;
  const corners = (x: number, y: number) => [
    !wall(x, y - 1) && !wall(x - 1, y) ? R : 0, !wall(x, y - 1) && !wall(x + 1, y) ? R : 0,
    !wall(x, y + 1) && !wall(x + 1, y) ? R : 0, !wall(x, y + 1) && !wall(x - 1, y) ? R : 0,
  ];
  for (const [x, y] of cells) {
    const r = corners(x, y);
    ctx.fillStyle = C.ink; ctx.beginPath();
    ctx.roundRect(x * T - 2.5, y * T - 2.5, T + 5, T + 5, r.map(v => (v ? v + 2 : 0))); ctx.fill();
  }
  for (const [x, y] of cells) rect(ctx, x * T, y * T, T, T, act.face, corners(x, y));
  for (const [x, y] of cells) {
    const low = open(x, y + 1), r = corners(x, y);
    const h = low ? T - FACE : T;
    rect(ctx, x * T, y * T, T, h, act.top, low ? [r[0], r[1], wall(x + 1, y) ? 0 : 5, wall(x - 1, y) ? 0 : 5] : r);
    if (low) {
      rect(ctx, x * T, y * T + h - 2.5, T, 2.5, act.rim);
      if (hash(x, y, 7) < 0.3) for (let i = 0; i < 3; i++) rect(ctx, x * T + 14 + i * 8, y * T + h + 5, 4, 7, mix(act.face, C.ink, 0.5), 2);
      else { disc(ctx, x * T + 8, y * T + h + 8, 1.8, act.top); disc(ctx, x * T + T - 8, y * T + h + 8, 1.8, act.top); }
    } else if (open(x, y - 1)) rect(ctx, x * T, y * T, T, 2, mix(act.top, act.rim, 0.45), [r[0], r[1], 0, 0]);
    if (open(x + 1, y) && !low) rect(ctx, x * T + T - 2, y * T, 2, T, mix(act.top, act.face, 0.6));
    if (open(x - 1, y) && !low) rect(ctx, x * T, y * T, 2, T, mix(act.top, act.rim, 0.4));
  }
  // Pipe mouths.
  let pair = 0;
  const seen = new Set<number>();
  for (const [a, z] of b.twin) {
    if (seen.has(a)) continue;
    seen.add(a); seen.add(z);
    const tint = [C.gold, C.mint, C.roseLight][pair++ % 3];
    for (const c of [a, z]) {
      const x = c % b.w, y = Math.floor(c / b.w);
      const d = [0, 1, 2, 3].find(k => open(x + DX[k], y + DY[k])) ?? 1;
      paintMouth(ctx, x * T + T / 2, y * T + T / 2, d, tint);
    }
  }
}

function paintMouth(ctx: Ctx, x: number, y: number, dir: number, tint: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(((dir - 1) * Math.PI) / 2);
  rect(ctx, -T / 2 - 1, -15, T / 2 + 10, 30, C.ink, 6);
  rect(ctx, -T / 2, -12, T / 2 + 8, 24, C.copperDark, 4);
  rect(ctx, -T / 2, -9, T / 2 + 8, 7, C.copper, 3);
  rect(ctx, 5, -21, 18, 42, C.ink, 7);
  rect(ctx, 8, -18, 12, 36, tint, 5);
  rect(ctx, 9.5, -16, 3.5, 32, '#ffffff66', 2);
  oval(ctx, 21, 0, 5, 13, C.ink);
  ctx.restore();
}

/** Big idle clockwork behind the room. `turn` follows the loop's own clock, so it runs backwards when time does. */
const cogs = new Map<number, Path2D>();
function cogPath(teeth: number): Path2D {
  let p = cogs.get(teeth);
  if (!p) {
    p = new Path2D();
    for (let i = 0; i < teeth; i++) for (const [f, r] of [[0, 0.86], [0.18, 1], [0.42, 1], [0.6, 0.86]] as const) {
      const a = ((i + f) / teeth) * TAU;
      p.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    p.closePath();
    p.moveTo(0.58, 0); p.arc(0, 0, 0.58, 0, TAU, true);
    p.moveTo(0.4, 0); p.arc(0, 0, 0.4, 0, TAU);
    p.moveTo(0.16, 0); p.arc(0, 0, 0.16, 0, TAU, true);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU, w = 0.12;
      p.moveTo(Math.cos(a - w) * 0.38, Math.sin(a - w) * 0.38);
      p.lineTo(Math.cos(a - w) * 0.62, Math.sin(a - w) * 0.62);
      p.lineTo(Math.cos(a + w) * 0.62, Math.sin(a + w) * 0.62);
      p.lineTo(Math.cos(a + w) * 0.38, Math.sin(a + w) * 0.38);
      p.closePath();
    }
    cogs.set(teeth, p);
  }
  return p;
}
export function drawBackdrop(ctx: Ctx, w: number, h: number, act: Act, turn: number) {
  ctx.fillStyle = act.sky; ctx.fillRect(0, 0, w, h);
  const s = Math.max(w, h);
  const g = ctx.createRadialGradient(w / 2, h * 0.52, 0, w / 2, h * 0.52, s * 0.6);
  g.addColorStop(0, act.glow); g.addColorStop(1, fade(act.glow, 0));
  ctx.globalAlpha = 0.55; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
  ctx.fillStyle = act.cog;
  for (const [x, y, r, teeth, dir, off] of [
    [0.04, 0.16, 0.2, 16, 1, 0], [0.245, 0.02, 0.105, 9, -16 / 9, 0.2], [0.97, 0.86, 0.24, 18, -1, 0], [0.79, 1.0, 0.1, 8, 18 / 8, 0.1], [0.95, 0.1, 0.09, 8, 1.6, 0], [0.03, 0.93, 0.13, 11, -1.3, 0],
  ] as const) {
    ctx.save();
    ctx.translate(x * w, y * h); ctx.rotate(turn * dir + off); ctx.scale(r * s, r * s);
    ctx.fill(cogPath(teeth), 'evenodd');
    ctx.restore();
  }
}
