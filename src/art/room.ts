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
  const { w, h } = b, shell = Array.from({ length: w * h }, (_, c) => {
    if (b.tiles[c] !== TILE.wall) return false;
    const x = c % w, y = Math.floor(c / w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const t = at(b, x + dx, y + dy);
      if (t !== TILE.wall && t !== TILE.void) return true;
    }
    return false;
  });
  // Rock walled in on every side is part of the building; only what can be reached from outside is darkness.
  const outside = new Set<number>(), queue: number[] = [];
  const visit = (x: number, y: number) => { const c = y * w + x; if (x < 0 || y < 0 || x >= w || y >= h || shell[c] || b.tiles[c] === TILE.floor || b.tiles[c] === TILE.grate || b.tiles[c] === TILE.pipe || outside.has(c)) return; outside.add(c); queue.push(c); };
  for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
  for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
  for (let i = 0; i < queue.length; i++) { const x = queue[i] % w, y = Math.floor(queue[i] / w); visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
  return shell.map((s, c) => s || (b.tiles[c] === TILE.wall && !outside.has(c)));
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

/** Many cells, one path, one fill: no seams. Corners are rounded only where the shape really turns. */
function mass(ctx: Ctx, cells: [number, number][], solid: (x: number, y: number) => boolean, fill: string, r: number, grow = 0, drop = 0) {
  ctx.fillStyle = fill; ctx.beginPath();
  for (const [x, y] of cells) {
    const u = solid(x, y - 1), d = solid(x, y + 1), l = solid(x - 1, y), e = solid(x + 1, y);
    const x0 = x * T - (l ? 0 : grow), y0 = y * T - (u ? 0 : grow), x1 = x * T + T + (e ? 0 : grow), y1 = y * T + T + (d ? 0 : grow + drop);
    ctx.roundRect(x0, y0, x1 - x0, y1 - y0, [u || l ? 0 : r, u || e ? 0 : r, d || e ? 0 : r, d || l ? 0 : r]);
  }
  ctx.fill();
}

function paintFloor(ctx: Ctx, b: Board, act: Act, shell: boolean[]) {
  // The slab everything stands on.
  const inside = (x: number, y: number) => { if (x < 0 || y < 0 || x >= b.w || y >= b.h) return false; const c = y * b.w + x; return shell[c] || (b.tiles[c] !== TILE.wall && b.tiles[c] !== TILE.void); };
  const all: [number, number][] = [];
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (inside(x, y)) all.push([x, y]);
  mass(ctx, all, inside, C.ink, 14, 4.5, 20);
  mass(ctx, all, inside, mix(act.face, C.ink, 0.42), 10, 0, 19);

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
  mass(ctx, cells, wall, C.ink, 12, 2.6);
  mass(ctx, cells, wall, act.face, 10);
  // Tops, cut short wherever a front face shows below them.
  ctx.fillStyle = act.top; ctx.beginPath();
  for (const [x, y] of cells) {
    const low = open(x, y + 1), u = wall(x, y - 1), l = wall(x - 1, y), e = wall(x + 1, y), d = wall(x, y + 1);
    const r = low ? 6 : 10;
    ctx.roundRect(x * T, y * T, T, low ? T - FACE : T, [u || l ? 0 : 10, u || e ? 0 : 10, d || e ? 0 : r, d || l ? 0 : r]);
  }
  ctx.fill();
  const worn = mix(act.top, act.face, 0.38), lit = mix(act.top, act.rim, 0.42);
  for (const [x, y] of cells) {
    const px = x * T, py = y * T, low = open(x, y + 1), h = low ? T - FACE : T, n = hash(x, y, 7);
    // Courses of brick, just enough to stop the walls being blank.
    for (let k = 0; k < 3; k++) if (hash(x, y, k + 20) < 0.42) { const bx = px + 6 + hash(x, y, k + 30) * 18, by = py + 8 + k * (h / 3.2); line(ctx, [bx, by, bx + 8 + hash(x, y, k + 40) * 10, by], worn, 2); }
    if (low) {
      rect(ctx, px, py + h - 2.5, T, 2.5, act.rim);
      const fy = py + h;
      if (n < 0.3) paintProp(ctx, px + T / 2, fy, act);
      else { disc(ctx, px + 8, fy + 8.5, 1.8, act.top); disc(ctx, px + T - 8, fy + 8.5, 1.8, act.top); }
    } else if (open(x, y - 1)) rect(ctx, px, py, T, 2, lit);
    if (open(x + 1, y)) rect(ctx, px + T - 2, py, 2, h, worn);
    if (open(x - 1, y)) rect(ctx, px, py, 2, h, lit);
  }
  // Pipe mouths.
  let pair = 0;
  const seen = new Set<number>();
  for (const [a, z] of b.twin) {
    if (seen.has(a)) continue;
    seen.add(a); seen.add(z);
    const tint = [C.gold, C.mint, C.roseLight][pair++ % 3];
    // The run between two mouths, when it's a straight one, laid over the wall so you can see where it goes.
    const ax = a % b.w, ay = Math.floor(a / b.w), zx = z % b.w, zy = Math.floor(z / b.w);
    if (ay === zy && Math.abs(zx - ax) > 1) {
      const x0 = (Math.min(ax, zx) + 0.5) * T, x1 = (Math.max(ax, zx) + 0.5) * T, y = (ay + 0.5) * T;
      rect(ctx, x0, y - 13, x1 - x0, 26, C.ink); rect(ctx, x0, y - 10, x1 - x0, 20, C.copperDark); rect(ctx, x0, y - 7.5, x1 - x0, 6, C.copper);
      for (let x = x0 + T / 2; x < x1; x += T) rect(ctx, x - 4, y - 14, 8, 28, C.ink, 3), rect(ctx, x - 2, y - 11.5, 4, 23, tint, 1.5);
    }
    for (const c of [a, z]) {
      const x = c % b.w, y = Math.floor(c / b.w);
      const d = [1, 3, 2, 0].find(k => open(x + DX[k], y + DY[k])) ?? 1;
      paintMouth(ctx, x * T + T / 2, y * T + T / 2, d, tint);
    }
  }
}

/** Something on the wall: cups in the scullery, dials in the boilerworks, embers in the furnace. */
function paintProp(ctx: Ctx, x: number, y: number, act: Act) {
  if (act === ACTS[1]) {
    line(ctx, [x - 17, y + 3, x + 17, y + 3], mix(act.face, C.ink, 0.5), 2);
    for (const [k, tone] of [[-11, C.cream], [0, C.mint], [11, C.roseLight]] as const) { rect(ctx, x + k - 4, y + 4, 8, 8.5, mix(tone, act.face, 0.32), [1, 1, 4, 4]); rect(ctx, x + k - 4, y + 4, 8, 2, mix(tone, act.face, 0.05), 1); }
  } else if (act === ACTS[2]) {
    disc(ctx, x, y + 7.5, 8.2, C.ink); disc(ctx, x, y + 7.5, 6.2, C.cream); line(ctx, [x, y + 7.5, x + 3, y + 4], C.hot, 1.8);
    for (const k of [-1, 1]) { line(ctx, [x + k * 9, y + 7.5, x + k * 20, y + 7.5], mix(C.copper, act.face, 0.35), 3.4); }
  } else for (let i = -2; i <= 2; i++) { rect(ctx, x + i * 7 - 2.6, y + 3, 5.2, 10, C.ink, 2.4); rect(ctx, x + i * 7 - 1.5, y + 5.5, 3, 6.4, i % 2 ? C.gold : C.copper, 1.5); }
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
/** Full-screen washes are painted once at the canvas's own resolution and copied from then on. */
const washes = new Map<string, HTMLCanvasElement>();
export function wash(ctx: Ctx, id: string, w: number, h: number, paint: (c: Ctx) => void) {
  const { width, height } = ctx.canvas;
  let s = washes.get(id);
  if (!s || s.width !== width || s.height !== height) {
    s = document.createElement('canvas'); s.width = width; s.height = height;
    const c = s.getContext('2d')!; c.scale(width / w, height / h); paint(c); washes.set(id, s);
  }
  ctx.drawImage(s, 0, 0, w, h);
}
export function drawBackdrop(ctx: Ctx, w: number, h: number, act: Act, turn: number) {
  const s = Math.max(w, h);
  wash(ctx, act.sky, w, h, c => {
    c.fillStyle = act.sky; c.fillRect(0, 0, w, h);
    const g = c.createRadialGradient(w / 2, h * 0.52, 0, w / 2, h * 0.52, s * 0.6);
    g.addColorStop(0, act.glow); g.addColorStop(1, fade(act.glow, 0));
    c.globalAlpha = 0.55; c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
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
