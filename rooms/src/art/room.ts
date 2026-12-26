/** The still parts of a room: floor, walls, gratings, pipe mouths. Painted once per level and scale. */
import { ACTS, C, T, TAU, disc, fade, glow, hash, line, mix, oval, rect, type Act, type Ctx } from '../../../shared/art/ink.ts';
import { TILE, DX, DY, type Board } from '../sim.ts';
import { paintFurnaceBlock } from '../../../shared/art/blocks.ts';
import { paintMachine, type Metal } from './originals.ts';
import type { Level } from '../levels.ts';

const FACE = 17;
/** Room painted around the grid so slabs and outlines have somewhere to go. */
const PAD = 40;

export type Layers = { floor: HTMLCanvasElement; walls: HTMLCanvasElement; pad: number; scale: number };

/** Walls that touch the room. Solid rock further out is left as darkness, so every room has its own silhouette. */
function shellOf(b: Board): boolean[] {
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
    paintPlate(ctx, px, py, x, y, act);
    if (t === TILE.grate) paintGrate(ctx, px, py, act);
  }
  // Work lamps pool on the deck.
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (at(b, x, y) === TILE.floor && (x * 5 + y * 3) % 13 === 4) glow(ctx, (x + 0.5) * T, (y + 0.5) * T, 150, act === ACTS[3] ? '#6a2f22' : act === ACTS[2] ? '#1d5560' : '#5a3560', 0.3);
  ctx.restore();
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

/** One deck plate: bevelled, bolted, and now and then trodden, stained or drained. */
function paintPlate(ctx: Ctx, px: number, py: number, x: number, y: number, act: Act) {
  const base = (x + y) % 2 ? act.floor : act.floorAlt, lit = mix(base, act.rim, 0.13), n = hash(x, y, 1);
  rect(ctx, px, py, T, T, base);
  if (act === ACTS[1]) {
    // The scullery is tiled: four to a plate.
    for (let i = 0; i < 4; i++) { const tx = px + (i % 2) * 24, ty = py + (i >> 1) * 24, w = hash(x * 2 + (i % 2), y * 2 + (i >> 1), 3); rect(ctx, tx + 1, ty + 1, 22, 22, mix(base, w < 0.5 ? act.seam : act.rim, w < 0.5 ? 0.16 : 0.045), 2.5); rect(ctx, tx + 2, ty + 1, 20, 1.3, lit, 1); }
    if (n < 0.09) line(ctx, [px + 6, py + 8, px + 13, py + 13, px + 11, py + 21], act.seam, 1.4);
    return;
  }
  rect(ctx, px, py, T, 1.5, lit); rect(ctx, px, py, 1.5, T, lit); rect(ctx, px, py + T - 1.5, T, 1.5, act.seam); rect(ctx, px + T - 1.5, py, 1.5, T, act.seam);
  for (const [bx, by] of [[5, 5], [43, 5], [5, 43], [43, 43]]) disc(ctx, px + bx, py + by, 1.3, mix(base, act.rim, 0.24));
  if (act === ACTS[2]) {
    if (n < 0.36) for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) { const cx = px + 9 + tx * 10, cy = py + 9 + ty * 10, k = (tx + ty) % 2 ? 1 : -1; line(ctx, [cx - 2.4, cy - 2.4 * k, cx + 2.4, cy + 2.4 * k], mix(base, act.rim, 0.09), 1.8); }
    else if (n > 0.93) { rect(ctx, px + 13, py + 15, 22, 18, act.pit, 4); for (let k = 0; k < 5; k++) rect(ctx, px + 16 + k * 4, py + 18, 2, 12, mix(act.pit, act.top, 0.6), 1); }
  } else {
    if (n < 0.13) { line(ctx, [px + 10, py + 12, px + 20, py + 19, px + 17, py + 29, px + 27, py + 37], act.seam, 2.6); line(ctx, [px + 20, py + 19, px + 31, py + 15], act.seam, 2); line(ctx, [px + 11, py + 12.6, px + 20, py + 19, px + 17, py + 28], '#8a3a26', 0.9); }
    else if (n > 0.86) { rect(ctx, px + 8, py + 30, 32, 2, lit, 1); rect(ctx, px + 8, py + 32, 32, 1.2, act.seam, 1); }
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

const METAL: Record<1 | 2, Metal> = {
  1: { pillarTop: '#8a6284', pillarLight: '#c79dbb', pillarFace: '#5d3e60', pillarDark: '#35213c', pillarTrim: '#d9b3c8' },
  2: { pillarTop: '#5a7984', pillarLight: '#8cabb2', pillarFace: '#38535d', pillarDark: '#1d2f37', pillarTrim: '#9fb6b2' },
};

function hazard(ctx: Ctx, x: number, y: number, w: number, h: number, a: string, b: string, step: number) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.fillStyle = b; ctx.fillRect(x, y, w, h); ctx.fillStyle = a; ctx.beginPath();
  // Stripes are laid in room space so they run on from one cell to the next.
  const from = Math.floor((x + y) / (step * 2)) * step * 2;
  for (let s = from - step * 2; s < x + y + w + h + step * 2; s += step * 2) { ctx.moveTo(s - y, y); ctx.lineTo(s - y + step, y); ctx.lineTo(s - y - h + step, y + h); ctx.lineTo(s - y - h, y + h); ctx.closePath(); }
  ctx.fill(); ctx.restore();
}

function paintWalls(ctx: Ctx, b: Board, act: Act, shell: boolean[]) {
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < b.w && y < b.h && (shell[y * b.w + x] || b.tiles[y * b.w + x] === TILE.pipe);
  const open = (x: number, y: number) => { const t = at(b, x, y); return t === TILE.floor || t === TILE.grate; };
  const inside = (x: number, y: number) => wall(x, y) || open(x, y);
  /** The building's outer skin. Everything else that's solid is a machine standing in the room. */
  const skin = (x: number, y: number) => { if (!wall(x, y)) return false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!inside(x + dx, y + dy)) return true; return false; };
  const cells: [number, number][] = [], frame: [number, number][] = [], machines: [number, number][] = [];
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (wall(x, y)) { cells.push([x, y]); (skin(x, y) || b.tiles[y * b.w + x] === TILE.pipe ? frame : machines).push([x, y]); }
  const two = act === ACTS[2], hot = act === ACTS[3], deep = mix(act.face, C.ink, 0.36), plate = mix(act.face, C.ink, 0.12), seamDark = mix(act.face, C.ink, 0.58), seamLight = mix(act.face, act.rim, 0.26);

  // The skin.
  mass(ctx, frame, skin, C.ink, 12, 2.6); mass(ctx, frame, skin, plate, 10);
  ctx.save(); ctx.beginPath(); for (const [x, y] of frame) ctx.rect(x * T, y * T, T, T); ctx.clip();
  if (hot) for (const [x, y] of frame) for (let r = 0; r < 4; r++) for (let c = -1; c < 2; c++) {
    // Firebrick, coursed in room space.
    const bx = x * T + c * 24 + (r % 2 ? 12 : 0), by = y * T + r * 12, v = hash(Math.round(bx), Math.round(by), 5);
    if (bx + 24 <= x * T || bx >= x * T + T) continue;
    const x0 = Math.max(bx + 1, x * T), x1 = Math.min(bx + 23, x * T + T);
    rect(ctx, x0, by + 1, x1 - x0, 10, v < 0.33 ? '#5a2f2e' : v < 0.66 ? '#4e292b' : '#673632', 1.5); rect(ctx, x0 + 0.6, by + 1, x1 - x0 - 1.2, 1.3, '#82483d');
  }
  else for (const [x, y] of frame) {
    const px = x * T, py = y * T;
    if (x % 2 === 0) { rect(ctx, px, py, 1.6, T, seamDark); rect(ctx, px + 1.6, py, 1, T, seamLight); }
    if (y % 2 === 0) { rect(ctx, px, py, T, 1.6, seamDark); rect(ctx, px, py + 1.6, T, 1, seamLight); }
  }
  ctx.restore();
  // A main runs all the way round inside it: water in the works, melt in the furnace.
  const solidSquare = (x: number, y: number) => skin(x, y) && skin(x + 1, y) && skin(x, y + 1) && skin(x + 1, y + 1);
  const links: [number, number, number, number][] = [];
  for (const [x, y] of frame) {
    if (skin(x + 1, y) && !solidSquare(x, y) && !solidSquare(x, y - 1)) links.push([x, y, x + 1, y]);
    if (skin(x, y + 1) && !solidSquare(x, y) && !solidSquare(x - 1, y)) links.push([x, y, x, y + 1]);
  }
  // It rides high over any stretch of wall you can see the front of, and stays level from corner to corner.
  const high = (x: number, y: number) => { let l = x, r = x; while (skin(l - 1, y)) l--; while (skin(r + 1, y)) r++; for (let i = l; i <= r; i++) if (open(i, y + 1)) return true; return false; };
  const mid = (x: number, y: number): [number, number] => [(x + 0.5) * T, y * T + (high(x, y) ? 14 : 24)];
  const main = (w: number, tone: string, dx = 0, dy = 0) => { ctx.strokeStyle = tone; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); for (const [x0, y0, x1, y1] of links) { const p = mid(x0, y0), q = mid(x1, y1); ctx.moveTo(p[0] + dx, p[1] + dy); ctx.lineTo(q[0] + dx, q[1] + dy); } ctx.stroke(); };
  if (hot) { main(13, '#170a0d'); main(8.5, '#8a2f16'); main(6, '#e8602a'); main(2.4, '#ffc45e'); }
  else { const [d, m, l] = two ? ['#213239', '#41606a', '#83a4ab'] : ['#5a321c', '#a2603a', '#dc935d']; main(14, C.ink); main(11, d); main(9, m); main(2.6, l, -1.6, -2.2); }
  const joints = new Map<string, number>(); for (const [x0, y0, x1, y1] of links) for (const k of [`${x0},${y0}`, `${x1},${y1}`]) joints.set(k, (joints.get(k) ?? 0) + 1);
  for (const [x, y] of frame) {
    const [mx, my] = mid(x, y), n = hash(x, y, 7), on = joints.get(`${x},${y}`) ?? 0;
    if (!on) continue;
    const corner = on === 2 && !((skin(x - 1, y) && skin(x + 1, y)) || (skin(x, y - 1) && skin(x, y + 1)));
    if (corner || on > 2) { rect(ctx, mx - 13, my - 13, 26, 26, C.ink, 7); rect(ctx, mx - 11, my - 11, 22, 22, deep, 5.5); rect(ctx, mx - 11, my - 11, 22, 2.4, seamLight, 2); for (const [i, j] of [[-6.5, -6], [6.5, -6], [-6.5, 7], [6.5, 7]]) disc(ctx, mx + i, my + j, 1.7, act.rim); if (hot) disc(ctx, mx, my, 3.6, '#ff8a3c'); else disc(ctx, mx, my, 3.4, two ? '#6cf0b6' : C.gold); }
    else if (!hot && n < 0.2) { disc(ctx, mx, my, 12, C.ink); disc(ctx, mx, my, 9.8, '#9fb0b0'); disc(ctx, mx, my, 8, '#efe6cf'); ctx.strokeStyle = '#c4322a'; ctx.lineWidth = 2.2; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.arc(mx, my, 6, -0.2, 0.75); ctx.stroke(); line(ctx, [mx, my, mx + Math.cos(-0.6 - n * 9) * 5.4, my + Math.sin(-0.6 - n * 9) * 5.4], '#2a3236', 1.8); }
    else if (!hot && n > 0.9) { ctx.lineWidth = 6.4; ctx.strokeStyle = C.ink; ctx.beginPath(); ctx.arc(mx, my, 8.5, 0, TAU); ctx.stroke(); ctx.lineWidth = 3; ctx.strokeStyle = C.gold; ctx.stroke(); for (let i = 0; i < 3; i++) { const an = n * 9 + (i * Math.PI) / 3; line(ctx, [mx - Math.cos(an) * 8, my - Math.sin(an) * 8, mx + Math.cos(an) * 8, my + Math.sin(an) * 8], C.goldDark, 1.8); } disc(ctx, mx, my, 2.6, '#ffe2a0'); }
    else if (hot ? n < 0.3 : n < 0.52) { const flat = skin(x - 1, y) && skin(x + 1, y); if (flat) { rect(ctx, mx - 4.5, my - 9, 9, 18, C.ink, 3); rect(ctx, mx - 2.8, my - 7.4, 5.6, 14.8, hot ? '#7a5a4c' : act.top, 2); } else { rect(ctx, mx - 9, my - 4.5, 18, 9, C.ink, 3); rect(ctx, mx - 7.4, my - 2.8, 14.8, 5.6, hot ? '#7a5a4c' : act.top, 2); } }
  }
  // Faces and lips, wherever the skin meets the room.
  for (const [x, y] of frame) {
    const px = x * T, py = y * T;
    if (open(x, y + 1)) paintFace(ctx, px, py, x, y, act);
    const lip = (x0: number, y0: number, w: number, h: number) => { if (two) hazard(ctx, x0, y0, w, h, '#9c8038', '#172026', 6); else if (hot) { rect(ctx, x0, y0, w, h, '#2a2124'); rect(ctx, x0, y0, w > h ? w : 1.6, w > h ? 1.6 : h, '#5d4643'); } else { rect(ctx, x0, y0, w, h, '#e8d3c0'); for (let k = 0; k < 6; k++) if (w > h) rect(ctx, x0 + k * 8 + (k % 2 ? 0 : 0), y0, k % 2 ? 0 : 8, h, '#b0607f'); else rect(ctx, x0, y0 + k * 8, w, k % 2 ? 0 : 8, '#b0607f'); } };
    if (open(x, y - 1)) { rect(ctx, px, py, T, 7, C.ink); lip(px, py + 1.6, T, 4.4); }
    if (open(x + 1, y)) { rect(ctx, px + T - 7, py, 7, T, C.ink); lip(px + T - 6, py, 4.4, T); }
    if (open(x - 1, y)) { rect(ctx, px, py, 7, T, C.ink); lip(px + 1.6, py, 4.4, T); }
  }
  // Machines.
  for (const [x, y] of machines) if (open(x, y + 1)) { ctx.fillStyle = 'rgba(3,7,10,0.42)'; ctx.fillRect(x * T + 3, (y + 1) * T, T - 4, 8); }
  for (const [x, y] of machines) if (hot) paintFurnaceBlock(ctx, x, y, hash); else paintMachine(ctx, x, y, METAL[two ? 2 : 1]);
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

/** The wall you can see the front of: lit from above, with something hung on it. */
function paintFace(ctx: Ctx, px: number, py: number, x: number, y: number, act: Act) {
  const fy = py + T - FACE - 5, h = FACE + 5, n = hash(x, y, 7), cx = px + T / 2, hot = act === ACTS[3];
  const g = ctx.createLinearGradient(0, fy, 0, fy + h);
  g.addColorStop(0, mix(act.face, act.rim, 0.24)); g.addColorStop(0.4, act.face); g.addColorStop(1, mix(act.face, C.ink, 0.5));
  ctx.fillStyle = g; ctx.fillRect(px, fy, T, h);
  if (act === ACTS[2]) hazard(ctx, px, fy - 3, T, 4.4, '#9c8038', '#172026', 6); else rect(ctx, px, fy - 3, T, 4.4, hot ? '#2a2124' : '#b0607f');
  rect(ctx, px, fy - 4.4, T, 1.6, C.ink); rect(ctx, px, fy + 1.4, T, 1.6, act.rim);
  rect(ctx, px, fy + 3, 1.5, h - 3, mix(act.face, C.ink, 0.6)); rect(ctx, px + 1.5, fy + 3, 1, h - 8, mix(act.face, act.rim, 0.3));
  for (const k of [6.5, T - 6]) { disc(ctx, px + k, fy + 7.6, 1.9, mix(act.face, C.ink, 0.6)); disc(ctx, px + k, fy + 7, 1.5, act.rim); }
  rect(ctx, px, fy + h - 5, T, 5, mix(act.face, C.ink, 0.72)); rect(ctx, px, fy + h - 5, T, 1, mix(act.face, act.rim, 0.12));
  if (hot) {
    if (n < 0.42) { rect(ctx, cx - 15, fy + 3, 30, 15, C.ink, [9, 9, 2, 2]); const e = ctx.createLinearGradient(0, fy + 4, 0, fy + 17); e.addColorStop(0, '#5a1a10'); e.addColorStop(1, '#ff9a3c'); ctx.fillStyle = e; ctx.beginPath(); ctx.roundRect(cx - 12.6, fy + 5, 25.2, 12, [7.5, 7.5, 1, 1]); ctx.fill(); for (let i = -2; i <= 2; i++) rect(ctx, cx + i * 5.2 - 1, fy + 4, 2, 14, '#1a0c0e', 1); }
  } else if (act === ACTS[1]) {
    if (n < 0.4) {
      line(ctx, [cx - 16, fy + 6, cx + 16, fy + 6], mix(act.face, C.ink, 0.6), 2);
      for (const [k, tone] of [[-10.5, C.cream], [0, C.mint], [10.5, C.roseLight]] as const) { rect(ctx, cx + k - 4.6, fy + 7, 9.2, 10, C.ink, [1.5, 1.5, 4.5, 4.5]); rect(ctx, cx + k - 3.4, fy + 7.6, 6.8, 8, mix(tone, act.face, 0.16), [1, 1, 3.4, 3.4]); }
    } else if (n > 0.82) { rect(ctx, cx - 11, fy + 5, 22, 12, C.ink, 2.5); for (let k = 0; k < 3; k++) rect(ctx, cx - 9, fy + 6.8 + k * 3.1, 18, 1.5, act.top, 0.7); }
  } else if (n < 0.24) { disc(ctx, cx, fy + 10.5, 8.6, C.ink); disc(ctx, cx, fy + 10.5, 6.8, C.cream); line(ctx, [cx, fy + 10.5, cx + 3.2, fy + 6.8], C.hot, 1.9); for (const k of [-1, 1]) line(ctx, [cx + k * 9.5, fy + 10.5, cx + k * 15, fy + 10.5], C.copper, 3); }
  else if (n < 0.56) { rect(ctx, cx - 12, fy + 4, 24, 13, '#0a1216', 2); for (let k = 0; k < 4; k++) rect(ctx, cx - 10.5, fy + 5.6 + k * 2.9, 21, 1.4, '#4d6f7a', 0.6); }
  else if (n > 0.86) { rect(ctx, cx - 10, fy + 6, 20, 9, '#5a4c2e', 1.5); rect(ctx, cx - 10, fy + 6, 20, 1.3, '#c0a868'); }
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
