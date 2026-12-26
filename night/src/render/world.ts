import {
  CONFIG as C, PALETTE as P, STAGING, type Theme,
} from '../config.ts';
import { FLOORS, type Floor } from '../floors.ts';
import type { Game, Flame } from '../game.ts';
import { footprint } from '../rivals.ts';
import { BOSS_BURSTS } from '../boss.ts';
import {
  type Ctx, TAU, T, ARENA_W, ARENA_H, box, disc, glow, blob, clamp01, lerp, hash, makeCanvas, sprite, beginLight, endLight, maskLight,
  clipPlayfield,
} from './draw.ts';
import { PICKUP_COLORS, bossPhase } from './actors.ts';

// =============================================================================================
// Frame state: device scale for crisp caches + a memory of recent flames (scorch, smoke, embers)
// =============================================================================================

let deviceScale = 1;

type Remembered = { id: number; born: number; ox: number; oy: number; cells: { col: number; row: number }[]; tips: { x: number; y: number; dx: number; dy: number }[] };
/** A persistent soot mark left by one blast: a star at the origin plus a charred streak per arm. */
type Burn = { born: number; ox: number; oy: number; seed: number; arms: { dx: number; dy: number; len: number }[] };
const memory = {
  epoch: -1, stage: 0, lastTime: -1,
  flames: new Map<number, Remembered>(),
  /** cell key -> time the cell was last scorched and how hard (drives the cooling glow). */
  scorch: new Map<number, { born: number; heavy: boolean }>(),
  /** flame id -> soot mark; persists until the stage resets (capped, oldest dropped). */
  burns: new Map<number, Burn>(),
};
const SCORCH_GLOW = 1.8;
const SMOKE_LIFE = 1.5;
const MAX_BURNS = 48;

/**
 * Called once per frame before any world drawing. `scale` is the canvas transform scale (device
 * pixels per logical pixel) so cached layers render at native resolution.
 */
export function beginWorldFrame(game: Game, scale: number) {
  deviceScale = Math.max(0.5, Math.min(4, scale));
  observeWorld(game);
}

/**
 * Records new flames (scorch decals, lingering smoke, embers). Runs every simulation tick through the
 * Effects observer hook and again each frame, so the result never depends on render cadence.
 */
export function observeWorld(game: Game) {
  if (game.epoch !== memory.epoch || game.floor !== memory.stage || game.time < memory.lastTime - 1e-6) {
    memory.flames.clear();
    memory.scorch.clear();
    memory.burns.clear();
    memory.epoch = game.epoch;
    memory.stage = game.floor;
  }
  memory.lastTime = game.time;
  for (const f of game.flames) {
    if (memory.flames.has(f.id) || memory.burns.has(f.id)) continue;
    const born = game.time - f.age;
    const o = f.cells[0];
    const tips: Remembered['tips'] = [];
    const burnArms: Burn['arms'] = [];
    for (const arm of arms(f)) {
      if (arm.length === 0) continue;
      tips.push({ x: (o.col + 0.5 + arm.dx * arm.length) * T, y: (o.row + 0.5 + arm.dy * arm.length) * T, dx: arm.dx, dy: arm.dy });
      // The soot runs a little past the last burning cell when open floor lies beyond it.
      const beyond = game.board[o.row + arm.dy * (arm.length + 1)]?.[o.col + arm.dx * (arm.length + 1)];
      burnArms.push({ dx: arm.dx, dy: arm.dy, len: arm.length * T + (beyond === 'floor' ? 34 : 22) });
    }
    memory.flames.set(f.id, { id: f.id, born, ox: (o.col + 0.5) * T, oy: (o.row + 0.5) * T, cells: f.cells.slice(), tips });
    memory.burns.set(f.id, { born, ox: (o.col + 0.5) * T, oy: (o.row + 0.5) * T, seed: f.id, arms: burnArms });
    if (memory.burns.size > MAX_BURNS) memory.burns.delete(memory.burns.keys().next().value as number);
    f.cells.forEach((c, i) => {
      const k = c.col * 64 + c.row;
      const prev = memory.scorch.get(k);
      memory.scorch.set(k, { born: Math.max(prev?.born ?? -1e9, born), heavy: i === 0 || !!prev?.heavy });
    });
  }
  for (const [id, m] of memory.flames) if (game.time - m.born > SMOKE_LIFE) memory.flames.delete(id);
  for (const [k, s] of memory.scorch) if (game.time - s.born > SCORCH_GLOW) memory.scorch.delete(k);
}

type Arm = { dx: number; dy: number; length: number };
function arms(f: Flame): Arm[] {
  const o = f.cells[0];
  const out: Arm[] = [
    { dx: 0, dy: -1, length: 0 }, { dx: 0, dy: 1, length: 0 }, { dx: -1, dy: 0, length: 0 }, { dx: 1, dy: 0, length: 0 },
  ];
  for (let i = 1; i < f.cells.length; i++) {
    const c = f.cells[i];
    const dx = Math.sign(c.col - o.col), dy = Math.sign(c.row - o.row);
    const arm = out.find(a => a.dx === dx && a.dy === dy);
    if (arm) arm.length = Math.max(arm.length, Math.abs(c.col - o.col) + Math.abs(c.row - o.row));
  }
  return out;
}

// =============================================================================================
// Palettes (local to the world art; config THEMES stays the HUD's source of stage accents)
// =============================================================================================

const S1 = {
  plateA: '#1f2f37', plateB: '#1c2b33', bevel: '#2b414b', seam: '#0f1a20', bolt: '#3a5560', tread: '#243640',
  frame: '#16222a', frameDark: '#0b1318', frameLight: '#33505b', frameEdge: '#45646f',
  pipe: '#41606a', pipeLight: '#83a4ab', pipeDark: '#213239', copper: '#a2603a', copperLight: '#dc935d', copperDark: '#5a321c',
  hazardA: '#9c8038', hazardB: '#172026', lamp: '#6cf0b6',
  pillarTop: '#5a7984', pillarLight: '#8cabb2', pillarFace: '#38535d', pillarDark: '#1d2f37', pillarTrim: '#9fb6b2',
};
const S2 = {
  plateA: '#261b1e', plateB: '#22181b', bevel: '#36272a', seam: '#110a0c', bolt: '#45302e', tread: '#2b1f22',
  brickA: '#3f1d19', brickB: '#371917', brickC: '#47221b', mortar: '#150a0a', brickLight: '#5a2c21',
  iron: '#2a2124', ironLight: '#4b3a38', ironDark: '#140f11', rivet: '#7a5a4c',
};

// =============================================================================================
// Cached layers
// =============================================================================================

type Layer = { key: string; canvas: HTMLCanvasElement | null };
const staticLayer: Layer = { key: '', canvas: null };
const crateLayer: Layer = { key: '', canvas: null };
const moltenLayer: Layer = { key: '', canvas: null };

function cached(layer: Layer, key: string, paint: (g: Ctx) => void): HTMLCanvasElement {
  const fullKey = `${key}@${deviceScale.toFixed(3)}`;
  if (layer.key !== fullKey || !layer.canvas) {
    const w = Math.ceil(ARENA_W * deviceScale), h = Math.ceil(ARENA_H * deviceScale);
    const c = layer.canvas && layer.canvas.width === w && layer.canvas.height === h ? layer.canvas : makeCanvas(w, h);
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(deviceScale, 0, 0, deviceScale, 0, 0);
    paint(g);
    layer.canvas = c;
    layer.key = fullKey;
  }
  return layer.canvas;
}

const boardKey = (game: Game, kinds: string) => {
  let s = `${game.floor}:`;
  for (const row of game.board) for (const t of row) s += kinds.includes(t[0]) ? t[0] : '.';
  return s;
};


// =============================================================================================
// Arena: floor, frame, pillars (static) and crates (re-cached when the board changes)
// =============================================================================================

export function drawFloor(ctx: Ctx, game: Game, _theme?: Theme) {
  const layer = cached(staticLayer, boardKey(game, 'h'), g => paintStatic(g, game));
  ctx.drawImage(layer, 0, 0, ARENA_W, ARENA_H);
  drawScorch(ctx, game);
  if (game.stage === 2) drawFurnaceLive(ctx, game);
  else drawWorksLive(ctx, game);
}

export function drawBlocks(ctx: Ctx, game: Game, _theme?: Theme) {
  const layer = cached(crateLayer, boardKey(game, 'hs'), g => paintCrates(g, game));
  ctx.drawImage(layer, 0, 0, ARENA_W, ARENA_H);
}

function paintStatic(g: Ctx, game: Game) {
  const two = game.stage === 2;
  const pal = two ? S2 : S1;
  // Floor plates everywhere inside the frame (pillars are painted over them).
  for (let y = 1; y < C.rows - 1; y++) {
    for (let x = 1; x < C.columns - 1; x++) {
      const px = x * T, py = y * T;
      box(g, px, py, T, T, (x + y) % 2 ? pal.plateA : pal.plateB);
      box(g, px, py, T, 1.5, pal.bevel);
      box(g, px, py, 1.5, T, pal.bevel);
      box(g, px, py + T - 1.5, T, 1.5, pal.seam);
      box(g, px + T - 1.5, py, 1.5, T, pal.seam);
      disc(g, px + 5, py + 5, 1.3, pal.bolt);
      disc(g, px + 43, py + 5, 1.3, pal.bolt);
      disc(g, px + 5, py + 43, 1.3, pal.bolt);
      disc(g, px + 43, py + 43, 1.3, pal.bolt);
      const h = hash(x, y, two ? 2 : 1);
      if (!two && h < 0.42) {
        // Diamond tread on deck plates.
        g.fillStyle = pal.tread;
        for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
          const cx = px + 9 + tx * 10, cy = py + 9 + ty * 10;
          g.save(); g.translate(cx, cy); g.rotate((tx + ty) % 2 ? 0.785 : -0.785); g.fillRect(-3.5, -1, 7, 2); g.restore();
        }
      }
      if (two && h > 0.78) {
        // Heat-blued weld seam across the plate.
        box(g, px + 8, py + 30, 32, 2, '#2f2226', 1);
        box(g, px + 8, py + 32, 32, 1, '#170f11');
      }
      if (!two && (x * 7 + y * 11) % 17 === 0) {
        box(g, px + 13, py + 15, 22, 18, '#0d171c', 4);
        for (let n = 0; n < 5; n++) box(g, px + 16 + n * 4, py + 18, 2, 12, '#2e4a52', 1);
      }
      if (!two && hash(x, y, 9) < 0.12) {
        // Oil stain.
        g.globalAlpha = 0.13;
        g.fillStyle = '#05090c';
        g.beginPath(); g.ellipse(px + 18 + h * 12, py + 26, 9, 5, h * 3, 0, TAU); g.fill();
        g.globalAlpha = 1;
      }
    }
  }
  if (two) paintFurnaceFloor(g); else paintWorksFloor(g, FLOORS[game.floor - 1]);
  if (two) paintFurnaceFrame(g); else paintWorksFrame(g);
  // Interior pillars + their soft contact shadows.
  for (let y = 1; y < C.rows - 1; y++) {
    for (let x = 1; x < C.columns - 1; x++) {
      if (game.board[y][x] !== 'hard') continue;
      shadowBelow(g, x, y, two);
    }
  }
  for (let y = 1; y < C.rows - 1; y++) {
    for (let x = 1; x < C.columns - 1; x++) {
      if (game.board[y][x] !== 'hard') continue;
      paintPillar(g, x, y, two);
    }
  }
  if (!two) {
    // Each floor of the works burns a different lamp.
    g.save(); g.globalCompositeOperation = 'color'; g.globalAlpha = 0.34; g.fillStyle = FLOORS[game.floor - 1].lamp; g.fillRect(0, 0, ARENA_W, ARENA_H); g.restore();
  }
}

function shadowBelow(g: Ctx, x: number, y: number, two = false) {
  if (two) {
    // Furnace blocks stand tall: a deep, soft-edged drop shadow down and to the right.
    g.fillStyle = 'rgba(0,0,0,0.62)';
    g.fillRect(x * T + 4, (y + 1) * T, T - 2, 9);
    g.fillStyle = 'rgba(0,0,0,0.32)';
    g.fillRect(x * T + 6, (y + 1) * T + 9, T - 4, 6);
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect((x + 1) * T, y * T + 8, 7, T - 2);
    return;
  }
  g.fillStyle = 'rgba(3,7,10,0.42)';
  g.fillRect(x * T + 3, (y + 1) * T, T - 3, 8);
  g.fillStyle = 'rgba(3,7,10,0.22)';
  g.fillRect(x * T + 5, (y + 1) * T + 8, T - 7, 5);
  g.fillStyle = 'rgba(3,7,10,0.3)';
  g.fillRect((x + 1) * T, y * T + 10, 5, T - 6);
}

function hazard(g: Ctx, x: number, y: number, w: number, h: number, a: string, b: string, step = 10) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = b; g.fillRect(x, y, w, h);
  g.fillStyle = a;
  for (let s = -h - step; s < w + h; s += step * 2) {
    g.beginPath();
    g.moveTo(x + s, y + h); g.lineTo(x + s + step, y + h); g.lineTo(x + s + step + h, y); g.lineTo(x + s + h, y);
    g.closePath(); g.fill();
  }
  g.restore();
}

function rivetRow(g: Ctx, x0: number, y0: number, x1: number, y1: number, spacing: number, r: number, dark: string, light: string) {
  const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.floor(len / spacing));
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0, x1, i / n), y = lerp(y0, y1, i / n);
    disc(g, x, y + 0.7, r + 0.4, dark);
    disc(g, x, y, r, light);
  }
}

// ---- Stage 1: Boilerworks ------------------------------------------------------------------

function paintWorksFloor(g: Ctx, floor: Floor) {
  // The back wall's contact shadow falls across the first row of plates.
  const shade = g.createLinearGradient(0, T, 0, T + 16);
  shade.addColorStop(0, 'rgba(2,6,9,0.55)');
  shade.addColorStop(1, 'rgba(2,6,9,0)');
  g.fillStyle = shade;
  g.fillRect(T, T, ARENA_W - 2 * T, 16);
  // Stencilled bay number.
  g.globalAlpha = 0.16;
  g.fillStyle = '#9fc4c9';
  g.font = '800 15px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.textAlign = 'center';
  g.fillText(`B-0${FLOORS.indexOf(floor) + 1}`, 7.5 * T, 6.5 * T + 6);
  g.globalAlpha = 1;
  // Cool work-light pools baked into the deck.
  g.globalCompositeOperation = 'lighter';
  for (const [lx, ly] of [[3.5, 3.5], [11.5, 3.5], [7.5, 6.5], [3.5, 9.5], [11.5, 9.5]]) blob(g, lx * T, ly * T, 150, floor.glow, 0.32);
  g.globalCompositeOperation = 'source-over';
}

function paintWorksFrame(g: Ctx) {
  const W = ARENA_W, H = ARENA_H, pal = S1;
  // Base slab.
  box(g, 0, 0, W, T, pal.frame);
  box(g, 0, H - T, W, T, pal.frame);
  box(g, 0, 0, T, H, pal.frame);
  box(g, W - T, 0, T, H, pal.frame);
  // Plate seams on the bottom and side walls.
  for (let x = 72; x < W - 48; x += 96) {
    box(g, x, H - 40, 1.5, 38, pal.frameDark); box(g, x + 1.5, H - 40, 1, 38, pal.frameLight);
  }
  for (let y = 96; y < H - 48; y += 96) {
    box(g, 2, y, 36, 1.5, pal.frameDark); box(g, 2, y + 1.5, 36, 1, pal.frameLight);
    box(g, W - 38, y, 36, 1.5, pal.frameDark); box(g, W - 38, y + 1.5, 36, 1, pal.frameLight);
  }
  // Outer shadow edge (frame recedes into the dark).
  box(g, 0, 0, W, 2, pal.frameDark);
  box(g, 0, 0, 3, H, pal.frameDark);
  box(g, W - 3, 0, 3, H, pal.frameDark);
  box(g, 0, H - 3, W, 3, pal.frameDark);

  paintWorksBackWall(g);

  // Side walls: vertical riser pipes with brackets.
  for (const sx of [17, W - 17]) {
    box(g, sx - 7, 34, 14, H - 70, pal.pipeDark, 3);
    box(g, sx - 6, 34, 12, H - 70, pal.pipe, 3);
    box(g, sx - 4, 34, 3, H - 70, pal.pipeLight, 1);
    for (let y = 120; y < H - 60; y += 96) {
      box(g, sx - 9, y - 3, 18, 7, pal.frameDark, 2);
      box(g, sx - 8, y - 2, 16, 4, '#5d7f88', 1);
    }
  }
  // Inner lips of the side walls and bottom wall: hazard stripes frame the arena.
  hazard(g, T - 8, T - 2, 6, H - 2 * T + 4, pal.hazardA, pal.hazardB, 7);
  hazard(g, W - T + 2, T - 2, 6, H - 2 * T + 4, pal.hazardA, pal.hazardB, 7);
  box(g, T - 2, T, 2, H - 2 * T, '#070d10');
  box(g, W - T, T, 2, H - 2 * T, '#070d10');
  hazard(g, T - 6, H - T + 2, W - 2 * T + 12, 6, pal.hazardA, pal.hazardB, 7);
  box(g, T - 2, H - T, W - 2 * T + 4, 2, pal.frameEdge);
  // Bottom walkway grating.
  for (let x = T; x < W - T; x += 12) box(g, x + 2, H - T + 14, 7, 18, '#101a20', 1);
  box(g, T, H - T + 33, W - 2 * T, 2, pal.frameLight);
  rivetRow(g, 60, H - 7, W - 60, H - 7, 24, 1.6, pal.frameDark, pal.frameEdge);
  // Corner caps.
  for (const [cx, cy] of [[0, 0], [W - T, 0], [0, H - T], [W - T, H - T]]) {
    box(g, cx + 2, cy + 2, T - 4, T - 4, pal.frameDark, 6);
    box(g, cx + 4, cy + 4, T - 8, T - 9, '#2a3f48', 5);
    box(g, cx + 6, cy + 6, T - 12, 3, '#4e6d77', 2);
    hazard(g, cx + 11, cy + 16, T - 22, 12, pal.hazardA, pal.hazardB, 5);
    for (const [bx, by] of [[9, 9], [T - 9, 9], [9, T - 10], [T - 9, T - 10]]) {
      disc(g, cx + bx, cy + by + 0.7, 2.6, pal.frameDark);
      disc(g, cx + bx, cy + by, 2.1, pal.pillarTrim);
    }
  }
}

/** Gauges and the valve on the slim top header (shared with the live needles). */
const HEADER_GAUGES = [156, 564] as const;
const HEADER_Y = 8;
/** The pipe header occupies arena y 0-16; y 16-48 is the vertical back-wall face behind row 1. */
const FACE_TOP = 16;

/**
 * Stage-1 top wall: a slim pipe header (y 0-16) over a hazard trim, then a shaded vertical
 * back-wall face (y 16-48) of riveted panels. Characters in row 1 overlap the face and read as
 * standing in front of a wall.
 */
function paintWorksBackWall(g: Ctx) {
  const W = ARENA_W, pal = S1;
  // ---- Header (y 0-16): compact pipe manifold.
  box(g, 0, 0, W, FACE_TOP, '#0c151a');
  box(g, 0, 2, W, 7.5, pal.pipeDark);
  box(g, 0, 2.5, W, 6, pal.pipe);
  box(g, 0, 3.2, W, 1.8, pal.pipeLight);
  box(g, 0, 10, W, 5, pal.copperDark);
  box(g, 0, 10.5, W, 3.6, pal.copper);
  box(g, 0, 11, W, 1.2, pal.copperLight);
  for (let x = 30; x < W; x += 120) {
    box(g, x - 3.5, 0.5, 7, 10.5, pal.pipeDark, 1.5);
    box(g, x - 2.5, 1.2, 5, 9, '#5d7f88', 1.5);
    box(g, x - 2.5, 1.2, 1.6, 9, '#9ab8be', 1);
  }
  for (let x = 90; x < W; x += 180) {
    box(g, x - 2.5, 9.5, 5, 6, pal.copperDark, 1.5);
    box(g, x - 1.5, 10, 3, 5, pal.copperLight, 1);
  }
  for (const gx of HEADER_GAUGES) {
    disc(g, gx, HEADER_Y, 7.6, pal.frameDark);
    disc(g, gx, HEADER_Y, 6.6, '#9fb0b0');
    disc(g, gx, HEADER_Y, 5.6, '#ece3cc');
    g.strokeStyle = '#c4322a'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(gx, HEADER_Y, 4.4, Math.PI * 1.95, Math.PI * 2.2); g.stroke();
  }
  box(g, 353, 1, 14, 14, pal.pipeDark, 3);
  g.strokeStyle = '#d6aa52'; g.lineWidth = 2;
  g.beginPath(); g.arc(360, HEADER_Y, 5.4, 0, TAU); g.stroke();
  g.lineWidth = 1.3;
  for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; g.beginPath(); g.moveTo(360 - Math.cos(a) * 5.4, HEADER_Y - Math.sin(a) * 5.4); g.lineTo(360 + Math.cos(a) * 5.4, HEADER_Y + Math.sin(a) * 5.4); g.stroke(); }
  disc(g, 360, HEADER_Y, 1.8, '#f0c66a');

  // ---- Hazard trim at the header/face junction.
  box(g, 0, FACE_TOP - 1, W, 1.5, '#05090c');
  hazard(g, T - 6, FACE_TOP, W - 2 * T + 12, 5, pal.hazardA, pal.hazardB, 6);
  box(g, 0, FACE_TOP + 5, W, 1.2, '#05090c');

  // ---- Back-wall face (y 22-48): lit from above, falling into shadow at the floor line.
  const y0 = FACE_TOP + 6, y1 = T;
  const face = g.createLinearGradient(0, y0, 0, y1);
  face.addColorStop(0, '#30505b');
  face.addColorStop(0.35, '#22383f');
  face.addColorStop(1, '#101a1f');
  g.fillStyle = face;
  g.fillRect(T - 6, y0, W - 2 * T + 12, y1 - y0);
  box(g, T - 6, y0, W - 2 * T + 12, 1, '#5d828b');
  // Panels: one per floor column, with seams, top bevel, corner rivets and the odd louvre or tag.
  for (let col = 1; col < C.columns - 1; col++) {
    const px = col * T;
    box(g, px, y0, 1.5, y1 - y0, '#081014');
    box(g, px + 1.5, y0, 1, y1 - y0 - 6, '#3a5a64');
    const v = hash(col, 3, 57);
    for (const rx of [6, T - 6]) {
      disc(g, px + rx, y0 + 4.3, 1.9, '#0a1216');
      disc(g, px + rx, y0 + 3.6, 1.4, '#8fabb1');
    }
    if (v < 0.34) {
      // Louvre vent.
      box(g, px + 13, y0 + 4, 22, 13, '#0a1216', 2);
      for (let n = 0; n < 4; n++) box(g, px + 14.5, y0 + 5.5 + n * 3, 19, 1.4, '#3f5f69', 0.6);
    } else if (v < 0.5) {
      // Riveted ID tag.
      box(g, px + 15, y0 + 6, 18, 8, '#5a4c2e', 1.5);
      box(g, px + 15, y0 + 6, 18, 1.2, '#9a8656');
    }
  }
  // Kick plate along the floor line, then the contact shadow.
  box(g, T - 6, y1 - 7, W - 2 * T + 12, 7, '#0b1418');
  box(g, T - 6, y1 - 7, W - 2 * T + 12, 1, '#2f4a54');
  rivetRow(g, T + 12, y1 - 3.5, W - T - 12, y1 - 3.5, 24, 1.1, '#05090c', '#3c5862');
  box(g, 0, y1 - 1, W, 1, '#05090c');
}

function paintPillar(g: Ctx, x: number, y: number, two: boolean) {
  if (two) { paintFurnaceBlock(g, x, y); return; }
  const px = x * T, py = y * T, pal = S1;
  const v = hash(x, y, 31);
  // Silhouette outline, face, top.
  box(g, px + 1, py + 1, 46, 47, '#06090c', 8);
  box(g, px + 2, py + 29, 44, 17, pal.pillarFace, [0, 0, 6, 6]);
  box(g, px + 2, py + 42, 44, 4, pal.pillarDark, [0, 0, 6, 6]);
  box(g, px + 2, py + 2, 44, 30, pal.pillarTop, 6);
  box(g, px + 4, py + 3, 40, 3, pal.pillarLight, 2);
  box(g, px + 2, py + 30, 44, 1.5, pal.pillarDark);
  // Recessed inspection panel or gauge on top.
  if (v < 0.28) {
    disc(g, px + 24, py + 17, 9, pal.pillarDark);
    disc(g, px + 24, py + 17, 7.5, '#d9d2bf');
    g.strokeStyle = '#2a3236'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(px + 24, py + 17); g.lineTo(px + 24 + Math.cos(-0.6 - v * 6) * 6, py + 17 + Math.sin(-0.6 - v * 6) * 6); g.stroke();
  } else {
    g.strokeStyle = pal.pillarDark; g.globalAlpha = 0.7; g.lineWidth = 1.5;
    g.strokeRect(px + 10.5, py + 10.5, 27, 14);
    g.globalAlpha = 1;
    box(g, px + 12, py + 12, 24, 2, '#6f909a', 1);
  }
  for (const [rx, ry] of [[7, 8], [41, 8], [7, 26], [41, 26]]) {
    disc(g, px + rx, py + ry + 0.8, 2.1, pal.pillarDark);
    disc(g, px + rx, py + ry, 1.7, pal.pillarTrim);
  }
  if (v > 0.72) {
    box(g, px + 9, py + 34, 30, 7, '#14202a', 2);
    box(g, px + 10, py + 35, 28, 5, '#7c6a42', 1.5);
    box(g, px + 10, py + 35, 28, 1.2, '#b09a64');
    for (const rx of [13, 35]) disc(g, px + rx, py + 37.5, 1.1, '#3a3222');
  }
  else for (let n = 0; n < 4; n++) box(g, px + 9 + n * 8, py + 34, 4, 8, pal.pillarDark, 1);
}

/**
 * Stage-2 hard block: a cool cast-iron furnace block. The brightest value in the furnace set (pale
 * blue-grey top, white bevel, light rim) over a deep drop shadow, so it never sinks into the warm
 * dark deck; cast ribs on the cap and a firebox slot glowing in its face (glow added live).
 */
function paintFurnaceBlock(g: Ctx, x: number, y: number) {
  const px = x * T, py = y * T, v = hash(x, y, 31);
  // Silhouette.
  box(g, px + 1, py + 1, 46, 47, '#040506', 8);
  // Front face: gunmetal falling into shadow, with a firebox slot and riveted corner straps.
  const face = g.createLinearGradient(0, py + 29, 0, py + 46);
  face.addColorStop(0, '#556270');
  face.addColorStop(1, '#262d35');
  box(g, px + 2, py + 29, 44, 17, face, [0, 0, 6, 6]);
  box(g, px + 8, py + 34, 32, 7, '#0a0605', 2.5);
  box(g, px + 10, py + 36, 28, 3, '#5a2e16', 1);
  for (const sx of [3, 41]) {
    box(g, px + sx, py + 30, 4, 15, '#39424c', 1);
    box(g, px + sx, py + 30, 1.2, 15, '#7d8b98');
    disc(g, px + sx + 2, py + 37.5, 1.1, '#aebbc6');
  }
  // Cap: pale cast iron with a vertical falloff.
  const top = g.createLinearGradient(0, py + 2, 0, py + 31);
  top.addColorStop(0, '#9eacb8');
  top.addColorStop(0.55, '#7c8996');
  top.addColorStop(1, '#63707d');
  box(g, px + 2, py + 2, 44, 29, top, 6);
  // Raised cast panel with three ribs (lit from the top-left).
  box(g, px + 8, py + 8, 32, 18, '#525e6b', 3);
  box(g, px + 9, py + 9, 30, 16, '#6c7986', 2.5);
  for (let n = 0; n < 3; n++) {
    const rx = px + 13 + n * 9;
    box(g, rx, py + 10, 5, 14, '#414b57', 2);
    box(g, rx, py + 10, 3.6, 13, '#95a3b0', 1.8);
    box(g, rx + 0.6, py + 10.6, 1.4, 11, '#c9d5df', 0.7);
  }
  if (v < 0.35) {
    // Hairline heat crack across the cap.
    g.strokeStyle = 'rgba(40,46,54,0.8)'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(px + 6, py + 12 + v * 20); g.lineTo(px + 10, py + 16 + v * 10); g.lineTo(px + 8, py + 22); g.stroke();
  }
  // Bright top bevel, light rim, crisp cap/face break.
  box(g, px + 4, py + 3, 40, 2.6, '#e4eef5', 1.4);
  g.strokeStyle = 'rgba(214,228,238,0.7)'; g.lineWidth = 1;
  g.beginPath(); g.roundRect(px + 2.5, py + 2.5, 43, 28, 5.5); g.stroke();
  box(g, px + 2, py + 30, 44, 1.6, '#151a20');
  // Corner rivets.
  for (const [rx, ry] of [[6, 6], [42, 6], [6, 26.5], [42, 26.5]]) {
    disc(g, px + rx, py + ry + 0.8, 2.2, '#2c333b');
    disc(g, px + rx, py + ry, 1.8, '#dfe8ef');
  }
}

// ---- Stage 2: The Furnace ------------------------------------------------------------------

/** Heat-cracked plates (deterministic): short branching cracks local to a few open floor tiles. */
let cracks: { polys: number[][]; hot: number[][] } | null = null;
const BOSS_SOLID = new Set([
  [4, 3], [10, 3], [3, 5], [11, 5], [3, 7], [11, 7], [4, 9], [10, 9],
  [2, 3], [12, 3], [1, 5], [13, 5], [2, 7], [12, 7], [1, 8], [13, 8], [5, 10], [9, 10], [6, 11], [8, 11],
  [4, 2], [10, 2], [4, 10], [10, 10],
].map(([c, r]) => c * 64 + r));
function furnaceCracks() {
  if (cracks) return cracks;
  const polys: number[][] = [], hot: number[][] = [];
  for (let row = 1; row < C.rows - 1; row++) for (let col = 1; col < C.columns - 1; col++) {
    if (BOSS_SOLID.has(col * 64 + row) || hash(col, row, 41) > 0.17) continue;
    const x0 = (col + 0.5) * T + (hash(col, row, 42) - 0.5) * 14, y0 = (row + 0.5) * T + (hash(col, row, 43) - 0.5) * 12;
    hot.push([x0, y0]);
    const branches = 3 + (hash(col, row, 44) < 0.4 ? 1 : 0);
    for (let b = 0; b < branches; b++) {
      let a = hash(col, row, 50 + b) * 0.8 + b * (TAU / branches);
      let x = x0, y = y0;
      const pts = [x, y];
      const segs = 3 + Math.floor(hash(col, row, 60 + b) * 2);
      for (let i = 0; i < segs; i++) {
        a += (hash(col * 7 + b, row, 70 + i) - 0.5) * 1.1;
        const len = 4.5 + hash(col, row * 5 + b, 80 + i) * 3.5;
        x = Math.max(col * T + 4, Math.min((col + 1) * T - 4, x + Math.cos(a) * len));
        y = Math.max(row * T + 4, Math.min((row + 1) * T - 4, y + Math.sin(a) * len));
        pts.push(x, y);
      }
      polys.push(pts);
    }
  }
  cracks = { polys, hot };
  return cracks;
}

/**
 * Overheat fissures (deterministic): long branching cracks that tear open across the deck as the
 * King overheats, running out from under his dais, from the floor vents and up from the lava moat.
 * Each is a polyline with cumulative lengths, so it can be drawn part-way (spreading).
 */
type Fissure = { pts: number[]; at: number[]; total: number; delay: number };
let fissures: Fissure[] | null = null;
const FISSURE_SEEDS: [number, number, number, number][] = [
  // x, y, heading (screen radians), steps
  [318, 212, 2.2, 22], [402, 212, 0.95, 22],
  [216, 120, 2.6, 15], [504, 120, 0.5, 15], [216, 504, -2.4, 14], [504, 504, -0.7, 14],
  [150, 566, -1.25, 16], [570, 566, -1.95, 16], [62, 300, 0.25, 14], [658, 330, 2.95, 14],
];
function overheatFissures(): Fissure[] {
  if (fissures) return fissures;
  const out: Fissure[] = [];
  const walk = (x: number, y: number, a: number, steps: number, seed: number, delay: number, depth: number) => {
    const pts = [x, y], at = [0];
    let total = 0;
    for (let i = 0; i < steps; i++) {
      a += (hash(seed, i, 301) - 0.5) * 0.75;
      const len = 8 + hash(seed, i, 302) * 6;
      const nx = Math.max(T + 5, Math.min(ARENA_W - T - 5, x + Math.cos(a) * len));
      const ny = Math.max(T + 5, Math.min(ARENA_H - T - 5, y + Math.sin(a) * len));
      total += Math.hypot(nx - x, ny - y);
      x = nx; y = ny;
      pts.push(x, y); at.push(total);
      if (depth < 2 && (i === 4 || i === 10 || i === 16) && hash(seed, i, 303) < 0.6) {
        const side = hash(seed, i, 304) < 0.5 ? -1 : 1;
        walk(x, y, a + side * (0.7 + hash(seed, i, 305) * 0.5), Math.max(4, Math.round(steps * 0.4)), seed * 7 + i + 11, Math.min(0.8, delay + total / 260), depth + 1);
      }
    }
    out.push({ pts, at, total, delay });
  };
  // Cracks that start at a vent tear out from its collar, never across the grate.
  FISSURE_SEEDS.forEach(([x, y, a, steps], i) => {
    const vent = VENTS.some(([vx, vy]) => Math.hypot((vx + 0.5) * T - x, (vy + 0.5) * T - y) < 4);
    walk(x + (vent ? Math.cos(a) * 22 : 0), y + (vent ? Math.sin(a) * 22 : 0), a, steps, i + 1, (i % 3) * 0.08, 0);
  });
  fissures = out;
  return out;
}

/** Adds the visible part (fraction `p` of each fissure's grow-in) of every fissure to `path`. */
function fissurePath(p: number, thin: boolean): Path2D {
  const path = new Path2D();
  for (const f of overheatFissures()) {
    const reach = clamp01((p - f.delay) / Math.max(0.05, 1 - f.delay)) * f.total;
    if (reach <= 0) continue;
    // Thin pass: the tail third only (the crack narrows toward its tip); wide pass: the rest.
    const from = thin ? f.total * 0.6 : 0, to = thin ? reach : Math.min(reach, f.total * 0.62);
    if (to <= from) continue;
    let started = false;
    for (let i = 1; i < f.at.length; i++) {
      const a0 = f.at[i - 1], a1 = f.at[i];
      if (a1 < from) continue;
      if (a0 > to) break;
      const x0 = f.pts[i * 2 - 2], y0 = f.pts[i * 2 - 1], x1 = f.pts[i * 2], y1 = f.pts[i * 2 + 1];
      const s0 = clamp01((from - a0) / Math.max(0.01, a1 - a0)), s1 = clamp01((to - a0) / Math.max(0.01, a1 - a0));
      if (!started) { path.moveTo(lerp(x0, x1, s0), lerp(y0, y1, s0)); started = true; }
      path.lineTo(lerp(x0, x1, s1), lerp(y0, y1, s1));
    }
  }
  return path;
}

const fissureCache = new Map<string, { wide: Path2D; thin: Path2D; cells: number[] }>();
/** Visible fissure paths for spread `p` (quantised and cached), plus the deck cells they cross. */
function fissuresAt(p: number) {
  const q = Math.round(clamp01(p) * 40) / 40;
  const key = q.toFixed(3);
  let hit = fissureCache.get(key);
  if (!hit) {
    const cells = new Set<number>();
    for (const f of overheatFissures()) {
      const reach = clamp01((q - f.delay) / Math.max(0.05, 1 - f.delay)) * f.total;
      for (let i = 0; i < f.at.length && f.at[i] <= reach; i++) cells.add(Math.floor(f.pts[i * 2] / T) * 64 + Math.floor(f.pts[i * 2 + 1] / T));
    }
    hit = { wide: fissurePath(q, false), thin: fissurePath(q, true), cells: [...cells] };
    if (fissureCache.size > 48) fissureCache.clear();
    fissureCache.set(key, hit);
  }
  return hit;
}

/** How far the overheat fissures have torn open (0 until phase 2, all of them in phase 3). */
function fissureSpread(game: Game) {
  const b = game.boss;
  if (!b) return 0;
  if (b.hp <= 0) return 1;
  const lv = escalation(game);
  return lv * lv;
}

/** Charred lips of the fissures, cut into the deck (normal blend, under crates and actors). */
function drawFissureCuts(ctx: Ctx, game: Game) {
  const p = fissureSpread(game);
  if (p <= 0.01) return;
  const { wide, thin } = fissuresAt(p);
  ctx.save();
  ctx.clip(floorPath(game));
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0a0404';
  ctx.lineWidth = 7.5; ctx.stroke(wide);
  ctx.lineWidth = 4.2; ctx.stroke(thin);
  ctx.strokeStyle = '#3a1608';
  ctx.lineWidth = 3.8; ctx.stroke(wide);
  ctx.lineWidth = 2; ctx.stroke(thin);
  ctx.restore();
}

/**
 * Molten light in the fissures and the plate seams round them (additive, open floor only): amber and
 * yellow-orange, never the threat red, with a slow pulse of lava flowing along each crack.
 */
function drawFissureGlow(ctx: Ctx, game: Game) {
  const p = fissureSpread(game);
  const b = game.boss;
  // Full heat through phase 3; once the King falls the cracks cool to a dull ember within a second.
  const heat = b && b.hp <= 0 ? (game.clearAge < 0 ? 1 : 0.12 + 0.88 * clamp01(1 - game.clearAge / 1.0)) : escalation(game);
  const I = heat * (0.86 + 0.14 * Math.sin(game.time * 3.1));
  if (p <= 0.01 || I <= 0.02) return;
  const { wide, thin, cells } = fissuresAt(p);
  ctx.save();
  ctx.clip(openFloor(game));
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // Glowing plate seams: the heat bleeds along the joins of every plate a fissure crosses.
  ctx.strokeStyle = `rgba(255,138,48,${0.34 * I})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const k of cells) {
    const col = Math.floor(k / 64), row = k % 64;
    if (frameCell(col, row)) continue;
    const x = col * T, y = row * T;
    ctx.moveTo(x + 1, y + T - 0.8); ctx.lineTo(x + T - 1, y + T - 0.8);
    ctx.moveTo(x + T - 0.8, y + 1); ctx.lineTo(x + T - 0.8, y + T - 1);
  }
  ctx.stroke();
  ctx.strokeStyle = `rgba(255,104,28,${0.14 * I})`;
  ctx.lineWidth = 13; ctx.stroke(wide);
  ctx.lineWidth = 8; ctx.stroke(thin);
  ctx.strokeStyle = `rgba(255,120,36,${0.72 * I})`;
  ctx.lineWidth = 2.6; ctx.stroke(wide);
  ctx.lineWidth = 1.6; ctx.stroke(thin);
  ctx.strokeStyle = `rgba(255,200,120,${0.45 * I})`;
  ctx.lineWidth = 1; ctx.stroke(wide);
  // Lava pulses running outward along each crack.
  ctx.setLineDash([9, 30]);
  ctx.lineDashOffset = -game.time * 46;
  ctx.strokeStyle = `rgba(255,206,130,${0.36 * I})`;
  ctx.lineWidth = 2; ctx.stroke(wide);
  ctx.setLineDash([]);
  ctx.restore();
}

function strokePolys(g: Ctx, polys: number[][], width: number, color: string) {
  g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  for (const p of polys) { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); }
  g.stroke();
}

const VENTS = [[4, 2], [10, 2], [4, 10], [10, 10]] as const;
/** Radius of a floor vent's pit (inside its flush iron collar). */
const VENT_R = 15;
const MOUTHS = [{ x: 168, w: 44 }, { x: 360, w: 84 }, { x: 552, w: 44 }] as const;

function paintFurnaceFloor(g: Ctx) {
  // Charred cracks with a dim molten bed (the bright line lives in the animated molten layer).
  const { polys } = furnaceCracks();
  strokePolys(g, polys, 3.4, '#0d0708');
  strokePolys(g, polys, 1.5, '#33261f');
  // Furnace vents: round iron collars cut flush into the deck plates (the grate and the glowing pit
  // under it are drawn live). No raised frame, no drop shadow: they read as holes in the floor.
  for (const [vx, vy] of VENTS) {
    const cx = (vx + 0.5) * T, cy = (vy + 0.5) * T;
    disc(g, cx, cy, VENT_R + 5.6, '#0a0506');
    disc(g, cx, cy, VENT_R + 4.4, '#3a2b2b');
    // Flat collar with a worn, brighter ring where boots scuff it.
    g.strokeStyle = '#4b3936'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(cx, cy, VENT_R + 2.6, 0, TAU); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + TAU / 16;
      disc(g, cx + Math.cos(a) * (VENT_R + 2.6), cy + Math.sin(a) * (VENT_R + 2.6) + 0.5, 1.5, '#140c0c');
      disc(g, cx + Math.cos(a) * (VENT_R + 2.6), cy + Math.sin(a) * (VENT_R + 2.6), 1.2, '#7a625a');
    }
  }
  // Warm floor bounce near the furnace mouths.
  g.globalCompositeOperation = 'lighter';
  for (const m of MOUTHS) blob(g, m.x, 52, m.w * 2.4, '#3e2a16', 0.5);
  g.globalCompositeOperation = 'source-over';
}

function paintFurnaceFrame(g: Ctx) {
  const W = ARENA_W, H = ARENA_H, pal = S2;
  // Firebrick courses on every wall.
  const bricks = (x0: number, y0: number, w: number, h: number) => {
    g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
    box(g, x0, y0, w, h, pal.mortar);
    for (let r = 0; r * 12 < h + 12; r++) {
      const off = r % 2 ? 12 : 0;
      for (let c = -1; c * 24 < w + 24; c++) {
        const bx = x0 + c * 24 + off, by = y0 + r * 12;
        const v = hash(Math.round(bx), Math.round(by), 5);
        box(g, bx + 1, by + 1, 22, 10, v < 0.33 ? pal.brickA : v < 0.66 ? pal.brickB : pal.brickC, 1.5);
        box(g, bx + 2, by + 1, 20, 1.2, pal.brickLight);
      }
    }
    g.restore();
  };
  bricks(0, 0, W, T);
  bricks(0, H - T, W, T);
  bricks(0, T, T, H - 2 * T);
  bricks(W - T, T, T, H - 2 * T);
  // Soot toward the outside.
  g.fillStyle = 'rgba(8,3,3,0.55)';
  g.fillRect(0, 0, W, 6); g.fillRect(0, 0, 6, H); g.fillRect(W - 6, 0, 6, H); g.fillRect(0, H - 6, W, 6);

  // Molten moat channels along the side and bottom walls (U shape), glow added live.
  const channel = (x: number, y: number, w: number, h: number) => {
    box(g, x - 2, y - 2, w + 4, h + 4, '#0b0606', 3);
    box(g, x, y, w, h, '#3c1c10', 2);
  };
  channel(14, 70, 10, H - 120);
  channel(W - 24, 70, 10, H - 120);
  channel(14, H - 30, W - 28, 10);

  // Furnace mouths in the top wall: iron arches around dark fireboxes.
  for (const m of MOUTHS) {
    const x0 = m.x - m.w / 2;
    box(g, x0 - 7, 0, m.w + 14, 40, pal.ironDark, [0, 0, 6, 6]);
    box(g, x0 - 5, 0, m.w + 10, 38, pal.iron, [0, 0, 5, 5]);
    box(g, x0, 3, m.w, 31, '#120505', [m.w / 2, m.w / 2, 3, 3]);
    rivetRow(g, x0 - 2, 36, x0 + m.w + 2, 36, 10, 1.4, pal.ironDark, pal.rivet);
  }
  // Heavy iron rim along the inner edge: the arena boundary.
  const rimH = (y: number) => { box(g, T - 8, y, W - 2 * T + 16, 9, pal.ironDark); box(g, T - 8, y + 1, W - 2 * T + 16, 6, pal.iron); box(g, T - 8, y + 1, W - 2 * T + 16, 1.5, pal.ironLight); };
  const rimV = (x: number) => { box(g, x, T - 8, 9, H - 2 * T + 16, pal.ironDark); box(g, x + 1, T - 8, 6, H - 2 * T + 16, pal.iron); box(g, x + 1, T - 8, 1.5, H - 2 * T + 16, pal.ironLight); };
  // Front face of the top wall.
  box(g, 0, 36, W, 12, '#1a1012');
  for (let x = 6; x < W; x += 16) box(g, x, 38, 3, 8, '#0c0708', 1);
  rimH(T - 9);
  rimH(H - T);
  rimV(T - 9);
  rimV(W - T);
  rivetRow(g, T, T - 5, W - T, T - 5, 24, 1.5, pal.ironDark, pal.rivet);
  rivetRow(g, T, H - T + 4, W - T, H - T + 4, 24, 1.5, pal.ironDark, pal.rivet);
  rivetRow(g, T - 5, T + 12, T - 5, H - T - 12, 24, 1.5, pal.ironDark, pal.rivet);
  rivetRow(g, W - T + 4, T + 12, W - T + 4, H - T - 12, 24, 1.5, pal.ironDark, pal.rivet);
  // Corner bosses.
  for (const [cx, cy] of [[0, 0], [W - T, 0], [0, H - T], [W - T, H - T]]) {
    box(g, cx + 3, cy + 3, T - 6, T - 6, pal.ironDark, 8);
    box(g, cx + 5, cy + 5, T - 10, T - 11, '#3a2c2d', 7);
    box(g, cx + 9, cy + 9, T - 18, T - 19, pal.ironDark, 4);
    box(g, cx + 11, cy + 11, T - 22, T - 23, '#4a3634', 3);
    box(g, cx + 11, cy + 11, T - 22, 2, '#6a504a', 1);
    for (const [bx, by] of [[8, 8], [T - 8, 8], [8, T - 9], [T - 8, T - 9]]) {
      disc(g, cx + bx, cy + by + 0.7, 2.4, pal.ironDark);
      disc(g, cx + bx, cy + by, 1.9, pal.rivet);
    }
  }
}

/** Lava channels: U-shaped moat along the side and bottom walls (frame space). */
const CHANNELS = [
  { x: 14, y: 70, len: ARENA_H - 120, vertical: true },
  { x: ARENA_W - 24, y: 70, len: ARENA_H - 120, vertical: true },
  { x: 14, y: ARENA_H - 30, len: ARENA_W - 28, vertical: false },
] as const;
const channelPoint = (c: typeof CHANNELS[number], s: number) => (c.vertical ? { x: c.x + 5, y: c.y + s } : { x: c.x + s, y: c.y + 5 });

function paintMolten(g: Ctx, game: Game) {
  // Additive layer: crack cores, channel lava with crust, glowing pillar slots.
  const { polys, hot } = furnaceCracks();
  // Decoration is dim ember-amber: the hot reds, magentas and yellows belong to threats.
  // Decoration is dim, desaturated amber: red, orange and yellow belong to threats.
  for (const [x, y] of hot) blob(g, x, y, 14, '#8a7458', 0.07);
  strokePolys(g, polys, 4, 'rgba(150,124,92,0.05)');
  strokePolys(g, polys, 1.2, 'rgba(168,140,102,0.3)');
  CHANNELS.forEach((c, ci) => {
    const seg = (s0: number, s1: number, inset: number, color: string) => {
      if (c.vertical) box(g, c.x + inset, c.y + s0, 10 - inset * 2, s1 - s0, color, 2);
      else box(g, c.x + s0, c.y + inset, s1 - s0, 10 - inset * 2, color, 2);
    };
    seg(-4, c.len + 4, -5, 'rgba(190,86,30,0.07)');
    seg(0, c.len, 0, '#4e2210');
    let s = 2, i = 0;
    while (s < c.len - 4) {
      const len = 14 + hash(ci, i, 90) * 26, gap = 3 + hash(ci, i, 91) * 5;
      const end = Math.min(c.len - 2, s + len);
      seg(s, end, 1.5, hash(ci, i, 92) < 0.35 ? '#8a5028' : '#76401e');
      if (end - s > 10) seg(s + 4, end - 4, 3.5, '#a6703e');
      s = end + gap; i++;
    }
  });
  for (let y = 1; y < C.rows - 1; y++) for (let x = 1; x < C.columns - 1; x++) {
    if (game.board[y][x] !== 'hard') continue;
    // Firebox slot in each furnace block's face: the block's glowing seam.
    box(g, x * T + 10, y * T + 36, 28, 3, '#c0682c', 1);
    box(g, x * T + 13, y * T + 36.8, 22, 1.4, '#f0a860', 0.7);
    blob(g, x * T + 24, y * T + 38, 18, '#c07038', 0.12);
  }
}

function paintCrates(g: Ctx, game: Game) {
  const two = game.stage === 2;
  for (let y = 0; y < C.rows; y++) for (let x = 0; x < C.columns; x++) if (game.board[y][x] === 'soft') {
    g.fillStyle = two ? 'rgba(0,0,0,0.5)' : 'rgba(3,7,10,0.4)';
    g.fillRect(x * T + 4, (y + 1) * T, T - 6, 7);
  }
  for (let y = 0; y < C.rows; y++) for (let x = 0; x < C.columns; x++) if (game.board[y][x] === 'soft') paintCrate(g, x * T, y * T, two, hash(x, y, 77));
}

function paintCrate(g: Ctx, px: number, py: number, two: boolean, v: number) {
  if (two) { paintOreBin(g, px, py, v); return; }
  const top = '#b57c4c', topLight = '#dca570', face = '#7d4f34';
  const brace = '#e7c08f', band = '#3d4448', outline = '#0c0706';
  box(g, px + 2, py + 2, 44, 45, outline, 7);
  box(g, px + 3, py + 29, 42, 16, face, [0, 0, 6, 6]);
  box(g, px + 3, py + 3, 42, 29, top, 6);
  box(g, px + 5, py + 4, 38, 3, topLight, 2);
  g.globalAlpha = 0.4;
  box(g, px + 4, py + 12, 40, 1.5, face);
  box(g, px + 4, py + 21, 40, 1.5, face);
  box(g, px + 4, py + 36, 40, 1.2, '#2b1810');
  g.globalAlpha = 1;
  g.strokeStyle = brace; g.lineWidth = 3.5; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(px + 11, py + 9); g.lineTo(px + 37, py + 26);
  g.moveTo(px + 37, py + 9); g.lineTo(px + 11, py + 26);
  g.stroke();
  g.lineCap = 'butt';
  box(g, px + 6, py + 3, 5, 42, band, 1);
  box(g, px + 37, py + 3, 5, 42, band, 1);
  box(g, px + 6, py + 3, 5, 1.5, '#6f777b');
  box(g, px + 37, py + 3, 5, 1.5, '#6f777b');
  disc(g, px + 8.5, py + 37, 1.5, brace);
  disc(g, px + 39.5, py + 37, 1.5, brace);
}

/** Ore lumps heaped in a bin: [x, y, r, tone] in cell space (tone indexes ORE). */
const ORE = ['#4a2c20', '#7c4a2e', '#a4643a', '#c4884e', '#2c2426'] as const;
const ORE_LUMPS: [number, number, number, number][] = [
  [15, 21, 5.2, 1], [24, 22, 5.6, 2], [33, 21, 5.2, 1], [19, 16, 5, 2], [29, 16, 5.2, 3],
  [24, 12, 4.6, 2], [13, 14, 3.6, 4], [35, 14, 3.8, 1], [24, 18, 3.4, 3], [17, 24.5, 3.4, 4], [31, 25, 3.4, 2],
];

/**
 * Stage-2 breakable: an iron-banded timber ore bin heaped with furnace ore. Mid value (warm timber
 * rim, rust-ore heap) between the dark deck and the pale cast-iron blocks, built from planks so it
 * still reads as the thing a bomb can break.
 */
function paintOreBin(g: Ctx, px: number, py: number, v: number) {
  const outline = '#0b0605';
  box(g, px + 1.5, py + 1.5, 45, 46, outline, 6.5);
  // Front face: horizontal planks.
  box(g, px + 3, py + 29, 42, 16, '#8a5634', [0, 0, 5, 5]);
  box(g, px + 3, py + 34.5, 42, 1.3, '#3e2216');
  box(g, px + 3, py + 40, 42, 1.3, '#3e2216');
  box(g, px + 3, py + 29.5, 42, 1.4, '#c08454');
  box(g, px + 3, py + 35.8, 42, 1, '#a8703f');
  // Rim: a thick, pale sun-bleached timber frame round the open top: the bin's brightest value, well
  // above the lit brown deck, with a near-white top bevel, so the bin pops off the floor.
  box(g, px + 3, py + 3, 42, 28, '#d8a674', 5);
  box(g, px + 3, py + 19, 42, 12, '#c4905e', [0, 0, 5, 5]);
  box(g, px + 4, py + 3.6, 40, 3, '#fde8c4', 1.5);
  box(g, px + 3.6, py + 5, 1.8, 22, '#f2d2a4', 1);
  // Plank joints across the rim.
  for (const jx of [15, 33]) { box(g, px + jx, py + 3.5, 1.2, 6, '#9a6a42'); box(g, px + jx, py + 26, 1.2, 4.5, '#9a6a42'); }
  box(g, px + 3, py + 28.5, 42, 1.6, '#5a341f');
  // The well and its heap of ore (kept inside the frame so the pale rim reads all the way round).
  box(g, px + 9.5, py + 9, 29, 18, '#4a2a18', 3.5);
  box(g, px + 10.5, py + 9.5, 27, 17, '#1e120c', 3);
  for (const [lx, ly, r, tone] of ORE_LUMPS) {
    const jx = (hash(Math.round(px), Math.round(py), lx) - 0.5) * 1.4;
    const x = px + 24 + (lx - 24) * 0.78 + jx, y = py + 18.5 + (ly - 18.5) * 0.72, rr = r * 0.8;
    disc(g, x, y + 0.8, rr + 0.6, '#150c08');
    disc(g, x, y, rr, ORE[tone]);
    if (tone !== 4) disc(g, x - rr * 0.3, y - rr * 0.35, rr * 0.42, tone >= 2 ? '#eab478' : '#b07246');
    else disc(g, x - rr * 0.3, y - rr * 0.35, rr * 0.3, '#6a6266');
  }
  // A hot glint or two deep in the heap.
  disc(g, px + 21 + v * 8, py + 19.5, 1.2, '#ffb466');
  // Iron straps down the front face and riveted corner brackets on the rim.
  for (const sx of [4, 39]) {
    box(g, px + sx, py + 29, 5, 16, '#444a53', 1.5);
    box(g, px + sx, py + 29, 1.3, 16, '#a9b4be');
    disc(g, px + sx + 2.5, py + 37, 1.2, '#d6dee6');
  }
  for (const [bx, by] of [[3, 3], [37, 3], [3, 23], [37, 23]]) {
    box(g, px + bx, py + by, 8, 8, '#3f454e', 2);
    box(g, px + bx + 0.6, py + by + 0.6, 6.8, 1.4, '#dfe7ee', 0.7);
    disc(g, px + bx + 4, py + by + 4.4, 1.3, '#d6dee6');
  }
}

// ---- Live (per-frame) dressing -------------------------------------------------------------

function heatLevel(game: Game) {
  const b = game.boss;
  if (!b) return 0.5;
  if (b.hp <= 0) return 1;
  return [0, 0.55, 0.8, 1][bossPhase(b)];
}

/**
 * Room escalation in amber (never threat red): 0 in phase 1, 0.5 in phase 2, 1 in phase 3. It holds
 * through the King's death sequence and then cools off as the furnace dies.
 */
function escalation(game: Game) {
  const b = game.boss;
  if (!b) return 0;
  if (b.hp <= 0) return game.clearAge < 0 ? 1 : clamp01(1 - (game.clearAge - 1.0) / 1.6);
  return (bossPhase(b) - 1) / 2;
}

/** Boss intro light beat: the furnace flares around stage age ~0.48 s and settles over the next second. */
function introFlare(game: Game) {
  if (!game.boss || game.clearAge >= 0) return 0;
  const a = game.time - game.stageStartedAt;
  if (a < 0.32 || a > STAGING.bossIntro) return 0;
  if (a < 0.48) { const k = (a - 0.32) / 0.16; return k * k * (3 - 2 * k); }
  return Math.exp(-(a - 0.48) * 2.4);
}

/**
 * Boss-intro ignition: the dark furnace room lights in sequence on stage age, so it is fully lit and
 * dramatic by ~0.6 s. Centre firebox, then its neighbours (each with a flash) -> lava runs down the
 * moat channels -> cracks and furnace-block seams -> floor grates -> beacons switch on and sweep
 * (they settle again after the title beat; in the fight they follow the phase).
 */
type Ignition = {
  box: number[]; flash: number[]; vent: number[]; beacon: number[]; beaconSpin: number; channel: number; cracks: number;
  /** 1 through the intro beat, easing off after it: the extra drama of a room that has just caught. */
  show: number;
};
const ALL_LIT: Ignition = { box: [1, 1, 1], flash: [0, 0, 0], vent: [1, 1, 1, 1], beacon: [0, 0, 0, 0, 0, 0], beaconSpin: 0, channel: 1, cracks: 1, show: 0 };
const BOX_AT = [0.26, 0.18, 0.26];
function ignition(game: Game): Ignition {
  if (!game.boss || game.clearAge >= 0) return ALL_LIT;
  const a = game.time - game.stageStartedAt;
  if (a > STAGING.bossIntro + 0.7) return ALL_LIT;
  const on = (at: number, dur: number) => { const k = clamp01((a - at) / dur); return k * k * (3 - 2 * k); };
  const settle = 1 - on(STAGING.bossIntro - 0.15, 0.6);
  return {
    box: BOX_AT.map(at => on(at, 0.1)),
    flash: BOX_AT.map(at => (a < at ? 0 : Math.exp(-(a - at) * 6))),
    vent: [0, 1, 2, 3].map(i => on(0.34 + 0.05 * i, 0.1)),
    beacon: [0, 0, 1, 1, 2, 2].map(k => on(0.42 + 0.05 * k, 0.08) * settle * 0.95),
    beaconSpin: a,
    channel: on(0.24, 0.38),
    cracks: on(0.3, 0.3),
    show: settle,
  };
}

/** Moat channel `ci` lit so far: sides fill top-down, then the bottom fills from both ends inward. */
const SIDE_LEN = ARENA_H - 120, BOTTOM_HALF = (ARENA_W - 28) / 2;
function channelLit(ci: number, progress: number): [number, number][] {
  const F = progress * (SIDE_LEN + BOTTOM_HALF);
  if (ci < 2) return [[0, Math.min(SIDE_LEN, F)]];
  const b = Math.max(0, F - SIDE_LEN);
  return b >= BOTTOM_HALF ? [[0, 2 * BOTTOM_HALF]] : [[0, b], [2 * BOTTOM_HALF - b, 2 * BOTTOM_HALF]];
}

/** Amber warning beacons: two on the top wall between the fireboxes and one on each corner boss. */
const BEACONS = [[264, 21], [456, 21], [24, 24], [ARENA_W - 24, 24], [24, ARENA_H - 24], [ARENA_W - 24, ARENA_H - 24]] as const;
const BEACON = '#ffb43c';
function beaconAngle(t: number, level: number, i: number) {
  // Spin speeds up with the phase; neighbours turn the other way.
  return (i % 2 ? -1 : 1) * t * (1.2 + 3.4 * level) + i * 1.3;
}

function drawFurnaceLive(ctx: Ctx, game: Game) {
  const t = game.time, heat = heatLevel(game), level = escalation(game), flare = introFlare(game);
  const ig = ignition(game);
  // Fireboxes in the top wall: taller, hotter flames as the fight escalates.
  for (let i = 0; i < MOUTHS.length; i++) {
    const m = MOUTHS[i], x0 = m.x - m.w / 2;
    const flick = (0.75 + 0.25 * Math.sin(t * (9 + 7 * level) + i * 2.1) * Math.sin(t * 5.3 + i)) * (0.2 + 0.8 * ig.box[i]) + 0.5 * ig.flash[i];
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x0, 3, m.w, 31, [m.w / 2, m.w / 2, 3, 3]); ctx.clip();
    box(ctx, x0, 3, m.w, 31, ig.box[i] > 0.05 ? '#3a0d05' : '#1a0806');
    ctx.globalAlpha = 0.15 + 0.85 * ig.box[i];
    box(ctx, x0, 14 - 6 * level, m.w, 20 + 6 * level, level > 0.7 ? '#a04a14' : '#7a3410');
    const n = Math.round(m.w / 10);
    ctx.fillStyle = level > 0.7 ? '#f08a30' : '#d8702a';
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const fx = x0 + (k + 0.5) * (m.w / n), h = (10 + 7 * heat + 10 * level + 8 * flare) * (0.6 + 0.4 * Math.sin(t * 13 + k * 1.9 + i)) * flick;
      ctx.moveTo(fx - 6, 35); ctx.quadraticCurveTo(fx - 3, 35 - h * 0.6, fx, 35 - h); ctx.quadraticCurveTo(fx + 3, 35 - h * 0.6, fx + 6, 35);
    }
    ctx.fill();
    ctx.fillStyle = level > 0.7 || flare > 0.5 ? '#ffd89a' : '#eaa860';
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const fx = x0 + (k + 0.5) * (m.w / n), h = (5 + 5 * heat + 8 * level + 6 * flare) * (0.6 + 0.4 * Math.sin(t * 17 + k * 2.7 + i)) * flick;
      ctx.moveTo(fx - 3, 35); ctx.quadraticCurveTo(fx - 1.5, 35 - h * 0.6, fx, 35 - h); ctx.quadraticCurveTo(fx + 1.5, 35 - h * 0.6, fx + 3, 35);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
    // Grate bars over the fire.
    for (let bx = x0 + 6; bx < x0 + m.w - 2; bx += 9) box(ctx, bx, 3, 3, 31, '#1b1112');
    box(ctx, x0, 20, m.w, 2.5, '#1b1112');
    ctx.restore();
  }
  drawFissureCuts(ctx, game);
  // Floor vents: an opaque iron grate over a pit whose embers brighten as the fight escalates. Only
  // the pit's colour changes between phases; the grate itself never fades or moves.
  for (let i = 0; i < VENTS.length; i++) {
    const [vx, vy] = VENTS[i];
    const lit = ig.vent[i];
    const hot = Math.max(level, 0.85 * lit * ig.show);
    const pulse = 0.5 + 0.5 * Math.sin(t * (2 + heat * 2) + i * 1.7);
    drawVentGrate(ctx, (vx + 0.5) * T, (vy + 0.5) * T, clamp01((0.16 + 0.3 * lit + 0.54 * hot) * (0.86 + 0.14 * pulse)));
  }
  drawVentSteam(ctx, game, level);
  drawBeacons(ctx, game, level, ig);
}

/** Opaque '#rrggbb' blend of two hex colours. */
function mixHex(a: string, b: string, t: number) {
  const A = hexRgb(a), B = hexRgb(b), k = clamp01(t);
  return `rgb(${Math.round(lerp(A[0], B[0], k))},${Math.round(lerp(A[1], B[1], k))},${Math.round(lerp(A[2], B[2], k))})`;
}

/**
 * A floor vent at (cx,cy): a round pit filled with embers (`heat` 0 = dull, 1 = white-hot amber) under
 * a heavy cross-barred iron grate. Every fill is opaque, so it reads as a hole in the deck with fire
 * below it, never as a translucent box.
 */
function drawVentGrate(ctx: Ctx, cx: number, cy: number, heat: number) {
  const R = VENT_R;
  const pit = ctx.createRadialGradient(cx, cy + 3, 1, cx, cy + 1, R);
  pit.addColorStop(0, mixHex('#4a2414', '#ffe2a0', heat));
  pit.addColorStop(0.5, mixHex('#2c140e', '#f59034', heat));
  pit.addColorStop(1, mixHex('#0e0707', '#6e2a10', heat));
  disc(ctx, cx, cy, R, pit);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
  // Depth: the collar's shadow falls across the top of the pit.
  ctx.fillStyle = 'rgba(8,4,4,0.8)';
  ctx.beginPath(); ctx.arc(cx, cy, R + 1, 0, TAU); ctx.arc(cx, cy + 5.5, R + 0.5, 0, TAU, true); ctx.fill();
  // Cross-barred grate: three bars each way over the pit.
  const bar = '#271c1d', lip = '#6a524b';
  for (const o of [-8, 0, 8]) {
    box(ctx, cx + o - 1.7, cy - R, 3.4, 2 * R, bar);
    box(ctx, cx - R, cy + o - 1.7, 2 * R, 3.4, bar);
  }
  for (const o of [-8, 0, 8]) {
    box(ctx, cx - R, cy + o - 1.7, 2 * R, 1, lip);
    box(ctx, cx + o - 1.7, cy - R, 0.9, 2 * R, '#4a3834');
  }
  ctx.restore();
  // The lit far wall of the recess (its lower inside edge) and a dark lip on its upper edge.
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = mixHex('#5a443e', '#e0a060', heat * 0.7);
  ctx.beginPath(); ctx.arc(cx, cy, R - 0.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  ctx.strokeStyle = '#080404';
  ctx.beginPath(); ctx.arc(cx, cy, R - 0.2, 1.1 * Math.PI, 1.9 * Math.PI); ctx.stroke();
}

/**
 * Steam from the floor vents: a faint idle breath in phase 1, sputtering surges in phase 2, a strong
 * continuous jet in phase 3. Each jet spills a low cloud round the grate, shoots a narrow bright plume
 * up out of the bars and breaks into billows that drift off and thin out; a block right above a vent
 * deflects its plume sideways instead of fogging the block. Drawn with the floor, so every telegraph
 * and actor stays on top of it.
 */
function drawVentSteam(ctx: Ctx, game: Game, level: number) {
  const t = game.time;
  for (let v = 0; v < VENTS.length; v++) {
    const [vx, vy] = VENTS[v];
    const cx = (vx + 0.5) * T, cy = (vy + 0.5) * T;
    // Surge envelope: on/off in phase 2, near-constant pressure in phase 3, a lazy breath in phase 1.
    const cycle = (t * (0.45 + 0.35 * level) + v * 0.37) % 1;
    const surge = level >= 0.99 ? 0.78 + 0.22 * Math.sin(t * 7 + v) : level > 0.01 ? clamp01(Math.sin(cycle * Math.PI) * 1.6 - 0.35) : 0;
    const env = Math.max(surge * level, 0.2 * (0.6 + 0.4 * Math.sin(t * 1.3 + v * 2.1)));
    if (env <= 0.01) continue;
    const blocked = game.board[vy - 1]?.[vx] !== 'floor';
    const rise = blocked ? 14 + 6 * level : 40 + 40 * level;
    // Spill: flattened vapour pooling round the collar and rolling out across the plates.
    ctx.fillStyle = '#dfe7ea';
    for (let i = 0; i < 6; i++) {
      const u = (t * 0.7 + i / 6 + v * 0.13) % 1;
      const side = i % 2 ? 1 : -1;
      const rx = 7 + u * (9 + 5 * level);
      ctx.globalAlpha = env * 0.3 * (1 - u) * clamp01(u / 0.12);
      ctx.beginPath();
      ctx.ellipse(cx + side * (13 + u * (14 + 6 * level)), cy + 11 - u * 5, rx, rx * 0.42, 0, 0, TAU);
      ctx.fill();
    }
    // Jet: a narrow, bright plume leaving the bars, widening as it rises.
    const sway = Math.sin(t * 3.1 + v * 1.7) * 2.5;
    const jet = blocked ? 17 : rise * 0.6;
    const jg = ctx.createLinearGradient(0, cy + 2, 0, cy - jet);
    jg.addColorStop(0, `rgba(255,255,255,${Math.min(1, 0.4 * env)})`);
    jg.addColorStop(0.25, `rgba(255,255,255,${Math.min(1, 0.62 * env)})`);
    jg.addColorStop(0.55, `rgba(236,243,245,${Math.min(1, 0.3 * env)})`);
    jg.addColorStop(1, 'rgba(226,236,239,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = jg;
    ctx.beginPath();
    ctx.moveTo(cx - 3, cy + 2);
    ctx.quadraticCurveTo(cx - 4 + sway * 0.4, cy - jet * 0.5, cx - 10 + sway, cy - jet);
    ctx.lineTo(cx + 10 + sway, cy - jet);
    ctx.quadraticCurveTo(cx + 4 + sway * 0.4, cy - jet * 0.5, cx + 3, cy + 2);
    ctx.closePath();
    ctx.fill();
    // Billows: break off the plume, drift and thin out (a block overhead pushes them out sideways).
    const n = 7;
    for (let i = 0; i < n; i++) {
      const u = (t * (1.0 + 0.5 * level) + i / n + hash(v, i, 7) * 0.06) % 1;
      const dir = hash(v, i, 9) < 0.5 ? -1 : 1;
      const x = cx + sway * u + (hash(v, i, 8) - 0.5) * 10 * u + (blocked ? dir * u * 32 : Math.sin(u * 5 + v + i) * 5 * u);
      const y = cy - jet * 0.6 - u * rise;
      const r = 4 + u * (blocked ? 9 + 5 * level : 10 + 9 * level);
      const a = env * (1 - u) ** 1.6 * clamp01(u / 0.08);
      ctx.globalAlpha = a * 0.26;
      disc(ctx, x, y + r * 0.12, r, '#c4ced2');
      ctx.globalAlpha = a * 0.4;
      disc(ctx, x - r * 0.15, y - r * 0.2, r * 0.6, '#f6fafb');
    }
  }
  ctx.globalAlpha = 1;
}

/** Beacon light: each beacon sweeps a soft amber beam over the walls and the arena's edge. */
/**
 * Per-beacon level and angle: the phase level, or the intro's ignition sweep while that is stronger.
 * The intro sweep is choreographed on stage age: as the room catches, every beam swings across the
 * floor and converges on the King (~0.75 s), then sweeps on outward.
 */
const KING_HOME = { x: 360, y: 168 };
function beaconState(game: Game, level: number, ig: Ignition, i: number) {
  if (ig.beacon[i] > level) {
    const [x, y] = BEACONS[i];
    const aim = Math.atan2(KING_HOME.y + 30 - y, KING_HOME.x - x) + (i % 2 ? 0.2 : -0.2);
    return { lv: ig.beacon[i], a: aim + (i % 2 ? -1 : 1) * (ig.beaconSpin - 0.75) * 1.9 };
  }
  return { lv: level, a: beaconAngle(game.time, level, i) };
}

function drawBeaconBeams(ctx: Ctx, game: Game, level: number, ig: Ignition, add = 1) {
  for (let i = 0; i < BEACONS.length; i++) {
    const [x, y] = BEACONS[i];
    const { lv, a } = beaconState(game, level, ig, i);
    if (lv <= 0.01) continue;
    // Intro sweeps reach far across the floor; in the fight the beams stay on the walls and edge.
    const reach = ig.beacon[i] > level ? 1 : 0;
    const len = 120 + 70 * lv + Math.max(0, Math.hypot(KING_HOME.x - x, KING_HOME.y - y) + 40 - 190) * reach, half = 0.3 - 0.08 * reach;
    const g = ctx.createRadialGradient(x, y, 4, x, y, len);
    g.addColorStop(0, `rgba(255,196,100,${Math.min(1, (0.3 + 0.14 * reach) * lv * add)})`);
    g.addColorStop(0.55, `rgba(255,164,64,${Math.min(1, (0.12 + 0.12 * reach) * lv * add)})`);
    g.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, len, a - half, a + half);
    ctx.closePath();
    ctx.fill();
    glow(ctx, x, y, 26 + 10 * lv, BEACON, (0.2 + 0.35 * lv) * (0.7 + 0.3 * Math.sin(a)) * add);
  }
}

/** Beacon domes: a lit amber glass with a turning reflector; brighter and faster with each phase. */
function drawBeacons(ctx: Ctx, game: Game, phaseLevel: number, ig: Ignition) {
  for (let i = 0; i < BEACONS.length; i++) {
    const [x, y] = BEACONS[i];
    const { lv: level, a } = beaconState(game, phaseLevel, ig, i);
    const on = 0.25 + 0.75 * level;
    disc(ctx, x, y, 7.5, '#120a08');
    disc(ctx, x, y, 6.2, level > 0.01 ? '#8a5a1a' : '#4a3418');
    if (level > 0.01) {
      // Reflector sweeping across the glass.
      const sx = Math.cos(a), lit = 0.5 + 0.5 * Math.sin(a);
      ctx.globalAlpha = on * (0.5 + 0.5 * lit);
      disc(ctx, x + sx * 3.2, y - 0.5, 3.2, '#ffd27a');
      ctx.globalAlpha = 1;
    }
    disc(ctx, x - 2, y - 2.4, 1.4, 'rgba(255,240,210,0.7)');
  }
}

function drawWorksLive(ctx: Ctx, game: Game) {
  const t = game.time;
  // Gauge needles tremble.
  for (let i = 0; i < HEADER_GAUGES.length; i++) {
    const gx = HEADER_GAUGES[i];
    const a = Math.PI * (1.25 + 0.35 * i) + Math.sin(t * 3.1 + i * 2) * 0.12 + Math.sin(t * 23 + i) * 0.03;
    ctx.strokeStyle = '#1b2226'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(gx, HEADER_Y); ctx.lineTo(gx + Math.cos(a) * 4.6, HEADER_Y + Math.sin(a) * 4.6); ctx.stroke();
    disc(ctx, gx, HEADER_Y, 1.2, '#1b2226');
  }
  // Status lamps on the side risers.
  for (let i = 0; i < 6; i++) {
    const right = i >= 3, y = 168 + (i % 3) * 144;
    const x = right ? ARENA_W - 34 : 34;
    const on = Math.sin(t * 2.4 + i * 1.3) > -0.2;
    disc(ctx, x, y, 3.4, '#0a1216');
    disc(ctx, x, y, 2.4, on ? S1.lamp : '#1f4a3c');
  }
}

// ---- Scorch decals ---------------------------------------------------------------------------

/**
 * Charred streak along +x: a ragged dark char spine on a pale ash band (ash lifts the mark off the dark
 * deck so its shape reads), tapering past the last cell, with spatter along the edges.
 */
const streakSprites: HTMLCanvasElement[] = [];
function streakSprite(i: number): HTMLCanvasElement {
  if (!streakSprites[i]) {
    const s = makeCanvas(160, 64), g = s.getContext('2d')!;
    const taperAt = (x: number) => (x > 112 ? Math.max(0, 1 - (x - 112) / 48) : 1);
    // Ash band.
    for (let k = 0; k < 30; k++) {
      const x = 6 + k * 5.2, r = (15 + hash(i, k, 6) * 5) * (0.35 + 0.65 * taperAt(x));
      const y = 32 + (hash(i, k, 7) - 0.5) * 5;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(150,140,128,0.2)');
      grad.addColorStop(0.6, 'rgba(150,140,128,0.13)');
      grad.addColorStop(1, 'rgba(150,140,128,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Char spine: a ragged band, densest near the origin.
    g.fillStyle = 'rgba(8,5,4,0.78)';
    g.beginPath();
    const top: number[] = [], bottom: number[] = [];
    for (let k = 0; k <= 24; k++) {
      const x = k * 6.6, w = (6 + hash(i, k, 8) * 4) * taperAt(x);
      top.push(x, 32 - w - (hash(i, k, 9) - 0.5) * 3);
      bottom.push(x, 32 + w + (hash(i, k, 10) - 0.5) * 3);
    }
    g.moveTo(top[0], top[1]);
    for (let k = 2; k < top.length; k += 2) g.lineTo(top[k], top[k + 1]);
    for (let k = bottom.length - 2; k >= 0; k -= 2) g.lineTo(bottom[k], bottom[k + 1]);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(4,3,3,0.6)';
    g.fillRect(0, 30, 120, 4);
    // Spatter flecks along both edges.
    g.fillStyle = 'rgba(6,4,4,0.75)';
    for (let k = 0; k < 22; k++) {
      const x = 6 + hash(i, k, 11) * 136, side = hash(i, k, 12) < 0.5 ? -1 : 1;
      const y = 32 + side * (11 + hash(i, k, 13) * 9);
      g.beginPath(); g.ellipse(x, y, 1.2 + hash(i, k, 14) * 2.2, 0.9 + hash(i, k, 15) * 1.2, hash(i, k, 16) * 3, 0, TAU); g.fill();
    }
    streakSprites[i] = s;
  }
  return streakSprites[i];
}

/** Blast star at a bomb's origin: a pale ash ring, a dense char core and sharp soot spokes thrown outward. */
const starSprites: HTMLCanvasElement[] = [];
function starSprite(i: number): HTMLCanvasElement {
  if (!starSprites[i]) {
    const s = makeCanvas(96, 96), g = s.getContext('2d')!;
    const ash = g.createRadialGradient(48, 48, 12, 48, 48, 47);
    ash.addColorStop(0, 'rgba(160,148,134,0.3)');
    ash.addColorStop(0.45, 'rgba(150,138,124,0.24)');
    ash.addColorStop(1, 'rgba(140,128,116,0)');
    g.fillStyle = ash;
    g.fillRect(0, 0, 96, 96);
    // Spokes.
    g.fillStyle = 'rgba(6,4,4,0.82)';
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * TAU + hash(i, k, 14) * 0.35, len = 28 + hash(i, k, 15) * 18, w = 0.11 + hash(i, k, 16) * 0.09;
      g.beginPath();
      g.moveTo(48 + Math.cos(a - w) * 13, 48 + Math.sin(a - w) * 13);
      g.lineTo(48 + Math.cos(a) * len, 48 + Math.sin(a) * len);
      g.lineTo(48 + Math.cos(a + w) * 13, 48 + Math.sin(a + w) * 13);
      g.closePath(); g.fill();
    }
    // Dense char core.
    const core = g.createRadialGradient(48, 48, 0, 48, 48, 22);
    core.addColorStop(0, 'rgba(4,3,3,0.95)');
    core.addColorStop(0.65, 'rgba(5,3,3,0.85)');
    core.addColorStop(1, 'rgba(5,3,3,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, 96, 96);
    // Pale ash flecks thrown out around the star.
    g.fillStyle = 'rgba(196,190,180,0.55)';
    for (let k = 0; k < 16; k++) {
      const a = hash(i, k, 17) * TAU, r = 20 + hash(i, k, 18) * 24;
      g.beginPath(); g.arc(48 + Math.cos(a) * r, 48 + Math.sin(a) * r, 0.8 + hash(i, k, 19) * 1.1, 0, TAU); g.fill();
    }
    starSprites[i] = s;
  }
  return starSprites[i];
}

let lightMask: { key: string; floor: HTMLCanvasElement; room: HTMLCanvasElement; edge: HTMLCanvasElement } | null = null;
/**
 * Light masks (cached, half resolution): `floor` is every open floor cell, `room` adds the wall
 * frame, `edge` adds it at reduced strength. Fire and room light pool on these only, so block tops
 * keep their own values (they warm at the facing edge instead).
 */
function lightMasks(game: Game) {
  const key = boardKey(game, 'hs');
  if (!lightMask || lightMask.key !== key) {
    const s = 0.5;
    const paint = (kind: 'floor' | 'room' | 'edge') => {
      const c = lightMask?.[kind] ?? makeCanvas(ARENA_W * s, ARENA_H * s);
      const g = c.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.setTransform(s, 0, 0, s, 0, 0);
      g.fillStyle = '#fff';
      if (kind !== 'floor') {
        g.globalAlpha = kind === 'edge' ? 0.4 : 1;
        g.fillRect(0, 0, ARENA_W, T); g.fillRect(0, ARENA_H - T, ARENA_W, T);
        g.fillRect(0, T, T, ARENA_H - 2 * T); g.fillRect(ARENA_W - T, T, T, ARENA_H - 2 * T);
        g.globalAlpha = 1;
      }
      for (let y = 1; y < C.rows - 1; y++) for (let x = 1; x < C.columns - 1; x++) {
        if (game.board[y][x] === 'floor') g.fillRect(x * T, y * T, T, T);
      }
      return c;
    };
    const floor = paint('floor'), room = paint('room'), edge = paint('edge');
    lightMask = { key, floor, room, edge };
  }
  return lightMask;
}

const isBlock = (game: Game, col: number, row: number) => !frameCell(col, row) && game.board[row]?.[col] !== undefined && game.board[row][col] !== 'floor';

/**
 * Fire light on blocks: only the edge of a block that faces a burning cell warms (top edge for fire
 * above it, the front face for fire below, a side band for fire beside it). Call in a 'lighter' pass.
 */
function drawBlockEdgeLight(ctx: Ctx, game: Game) {
  const edges = new Map<number, number>();
  for (const flame of game.flames) {
    const life = flameLife(flame.age);
    if (life <= 0.02) continue;
    const k = life * (0.75 + 0.25 * flameTemp(flame.age));
    for (const c of flame.cells) {
      for (let d = 0; d < 4; d++) {
        const [dx, dy] = d === 0 ? [1, 0] : d === 1 ? [-1, 0] : d === 2 ? [0, 1] : [0, -1];
        const col = c.col + dx, row = c.row + dy;
        if (!isBlock(game, col, row)) continue;
        const key = (col * 64 + row) * 4 + d;
        edges.set(key, Math.max(edges.get(key) ?? 0, k));
      }
    }
  }
  for (const [key, k] of edges) {
    const d = key % 4, cell = Math.floor(key / 4), col = Math.floor(cell / 64), row = cell % 64;
    const px = col * T, py = row * T;
    const flick = 0.85 + 0.15 * Math.sin(game.time * 23 + cell);
    const a = 0.5 * k * flick;
    // A narrow rim of firelight on the facing edge only; the block's top keeps its own value.
    let g: CanvasGradient, x = px + 2, y = py + 2, w = 44, h = 44;
    if (d === 0) { g = ctx.createLinearGradient(px + 2, 0, px + 9, 0); w = 7; }
    else if (d === 1) { g = ctx.createLinearGradient(px + 46, 0, px + 39, 0); x = px + 39; w = 7; }
    else if (d === 2) { g = ctx.createLinearGradient(0, py + 2, 0, py + 8); h = 6; }
    else { g = ctx.createLinearGradient(0, py + 46, 0, py + 33); y = py + 33; h = 13; }
    g.addColorStop(0, `rgba(255,156,74,${a})`);
    g.addColorStop(0.4, `rgba(255,124,52,${a * 0.38})`);
    g.addColorStop(1, 'rgba(255,110,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
  }
}

let fireClip: { key: string; path: Path2D } | null = null;
/**
 * Where fire and its light may draw: open floor (burning cells are open floor once their crates
 * break). Hard blocks and standing crates are cut out, so no flame body or bloom washes over them.
 */
function fireRegion(game: Game): Path2D {
  // Only the neighbourhood of recent fire matters (a small path keeps the clip cheap to rasterize).
  let c0: number = C.columns, r0: number = C.rows, c1 = -1, r1 = -1;
  for (const m of memory.flames.values()) for (const c of m.cells) {
    c0 = Math.min(c0, c.col); c1 = Math.max(c1, c.col); r0 = Math.min(r0, c.row); r1 = Math.max(r1, c.row);
  }
  for (const f of game.flames) for (const c of f.cells) {
    c0 = Math.min(c0, c.col); c1 = Math.max(c1, c.col); r0 = Math.min(r0, c.row); r1 = Math.max(r1, c.row);
  }
  c0 = Math.max(1, c0 - 2); r0 = Math.max(1, r0 - 2); c1 = Math.min(C.columns - 2, c1 + 2); r1 = Math.min(C.rows - 2, r1 + 2);
  const key = `${boardKey(game, 'hs')}|${c0},${r0},${c1},${r1}`;
  if (!fireClip || fireClip.key !== key) {
    const path = new Path2D();
    for (let y = r0; y <= r1; y++) {
      // Merge each row's runs of open floor into single rects.
      let run = -1;
      for (let x = c0; x <= c1 + 1; x++) {
        const open = x <= c1 && game.board[y][x] === 'floor';
        if (open && run < 0) run = x;
        if (!open && run >= 0) { path.rect(run * T, y * T, (x - run) * T, T); run = -1; }
      }
    }
    fireClip = { key, path };
  }
  return fireClip.path;
}

let openClip: { key: string; path: Path2D } | null = null;
/** Every open floor cell (no blocks, no standing crates), merged into row runs. */
function openFloor(game: Game): Path2D {
  const key = boardKey(game, 'hs');
  if (!openClip || openClip.key !== key) {
    const path = new Path2D();
    for (let y = 1; y < C.rows - 1; y++) {
      let run = -1;
      for (let x = 1; x <= C.columns - 1; x++) {
        const open = x < C.columns - 1 && game.board[y][x] === 'floor';
        if (open && run < 0) run = x;
        if (!open && run >= 0) { path.rect(run * T, y * T, (x - run) * T, T); run = -1; }
      }
    }
    openClip = { key, path };
  }
  return openClip.path;
}

let floorClip: { key: string; path: Path2D } | null = null;
/** Open (non-pillar) cells: soot never stains a pillar top. */
function floorPath(game: Game): Path2D {
  const key = boardKey(game, 'h');
  if (!floorClip || floorClip.key !== key) {
    const path = new Path2D();
    for (let y = 1; y < C.rows - 1; y++) for (let x = 1; x < C.columns - 1; x++) if (game.board[y][x] !== 'hard') path.rect(x * T, y * T, T, T);
    floorClip = { key, path };
  }
  return floorClip.path;
}

function drawScorch(ctx: Ctx, game: Game) {
  if (memory.burns.size === 0) return;
  ctx.save();
  ctx.clip(floorPath(game));
  for (const burn of memory.burns.values()) {
    const age = game.time - burn.born;
    if (age < 0) continue;
    // Full strength the moment the blast lands, settling to a permanent stain.
    const k = age < 1.4 ? 1 : lerp(1, 0.86, clamp01((age - 1.4) / 3));
    const v = burn.seed % 3;
    ctx.globalAlpha = k;
    for (const arm of burn.arms) {
      ctx.save();
      ctx.translate(burn.ox, burn.oy);
      ctx.rotate(Math.atan2(arm.dy, arm.dx));
      ctx.drawImage(streakSprite((v + arm.dx * 2 + arm.dy + 3) % 3), 0, -31, arm.len, 62);
      ctx.restore();
    }
    ctx.drawImage(starSprite(v), burn.ox - 46, burn.oy - 46, 92, 92);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// =============================================================================================
// Blast footprints: every live bomb paints its fire footprint from placement, all in ONE threat hue,
// on a three-step urgency ramp that reads at a glance. Every tier tints its cells (~19 %+ red) under a
// bold (>= 2.2 px) rim, so even the calmest zone holds on a busy board:
//   calm (fuse > 1.0 s): wash + sparse dots · armed (0.55-1.0 s): wash + marching hatch ·
//   imminent (< 0.55 s or chained): solid hot fill, white rim, fast pulse · remote: dashed rim + dots.
// Owner identity lives on the bomb's fuse ring only.
// =============================================================================================

const DANGER = '#ff3a5c';
const DANGER_HOT = '#ff8fa3';
const DANGER_RIM = '#ff6683';
let hatch: { ctx: Ctx; pattern: CanvasPattern } | null = null;
function hatchPattern(ctx: Ctx): CanvasPattern {
  if (!hatch || hatch.ctx !== ctx) {
    const s = makeCanvas(16, 16), g = s.getContext('2d')!;
    g.fillStyle = DANGER;
    g.beginPath();
    for (const o of [-16, 0, 16]) { g.moveTo(o, 16); g.lineTo(o + 7, 16); g.lineTo(o + 23, 0); g.lineTo(o + 16, 0); g.closePath(); }
    g.fill();
    hatch = { ctx, pattern: ctx.createPattern(s, 'repeat')! };
  }
  return hatch.pattern;
}

type Cell = { col: number; row: number };
function outline(ctx: Ctx, cells: Cell[], keys: Set<number>, inset: number) {
  ctx.beginPath();
  for (const c of cells) {
    const x0 = c.col * T + inset, y0 = c.row * T + inset, x1 = (c.col + 1) * T - inset, y1 = (c.row + 1) * T - inset;
    const up = keys.has(c.col * 64 + c.row - 1), down = keys.has(c.col * 64 + c.row + 1);
    const left = keys.has((c.col - 1) * 64 + c.row), right = keys.has((c.col + 1) * 64 + c.row);
    // Edges run on into a neighbouring footprint cell so the merged outline has no seams.
    const ex0 = left ? x0 - 2 * inset : x0, ex1 = right ? x1 + 2 * inset : x1;
    const ey0 = up ? y0 - 2 * inset : y0, ey1 = down ? y1 + 2 * inset : y1;
    if (!up) { ctx.moveTo(ex0, y0); ctx.lineTo(ex1, y0); }
    if (!down) { ctx.moveTo(ex0, y1); ctx.lineTo(ex1, y1); }
    if (!left) { ctx.moveTo(x0, ey0); ctx.lineTo(x0, ey1); }
    if (!right) { ctx.moveTo(x1, ey0); ctx.lineTo(x1, ey1); }
  }
}

/**
 * Urgency tiers shared by the footprints and the lethal outline: `armed` steps in as the fuse crosses
 * 1.0 s, `hot` as it crosses 0.55 s (or at once when chained); each step blends over 0.05 s.
 */
function bombUrgency(bomb: Game['bombs'][number]) {
  const remote = !Number.isFinite(bomb.fuse);
  const armed = bomb.chained ? 1 : remote ? 0 : clamp01((1.0 - bomb.fuse) / 0.05);
  const hot = bomb.chained ? 1 : remote ? 0 : clamp01((0.55 - bomb.fuse) / 0.05);
  return { remote, armed, hot };
}

function bombsByUrgency(game: Game) {
  // Calm footprints first, the most imminent last so it always reads on top.
  const urgency = (fuse: number, chained?: boolean) => (chained ? -1 : Number.isFinite(fuse) ? fuse : 99);
  return game.bombs.slice().sort((a, b) => urgency(b.fuse, b.chained) - urgency(a.fuse, a.chained));
}

function footprintOf(game: Game, bomb: Game['bombs'][number]) {
  const cells = footprint(game.board, game.bombs, { col: bomb.col, row: bomb.row }, bomb.range, bomb.id);
  return { cells, keys: new Set(cells.map(c => c.col * 64 + c.row)) };
}

/** Rim of one footprint in its tier's style: bold rose when calm, hot pink when armed, white-hot when imminent. */
function strokeRim(ctx: Ctx, game: Game, bomb: Game['bombs'][number], cells: Cell[], keys: Set<number>, appear: number) {
  const { remote, armed, hot } = bombUrgency(bomb);
  const pulse = 0.5 + 0.5 * Math.sin(game.time * (6 + 10 * armed + 22 * hot) + bomb.id);
  outline(ctx, cells, keys, 2);
  if (remote) ctx.setLineDash([7, 5]);
  ctx.globalAlpha = appear * (0.8 + 0.15 * armed);
  ctx.strokeStyle = '#22050d';
  ctx.lineWidth = 4.4 + 0.8 * armed + 1.5 * hot;
  ctx.stroke();
  ctx.globalAlpha = appear;
  // Every tier keeps a bold rim (>= 2.2 px) so even a calm footprint holds on a busy board.
  ctx.strokeStyle = hot > 0.5 ? (pulse > 0.4 ? '#ffffff' : '#ffd6de') : armed > 0.5 ? DANGER_HOT : DANGER_RIM;
  ctx.lineWidth = 2.2 + 0.4 * armed + 1.0 * hot;
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawDangerPreview(ctx: Ctx, game: Game) {
  if (game.bombs.length === 0) return;
  const pattern = hatchPattern(ctx);
  ctx.lineCap = 'square';
  for (const bomb of bombsByUrgency(game)) {
    const { cells, keys } = footprintOf(game, bomb);
    const { armed, hot } = bombUrgency(bomb);
    const calm = 1 - armed;
    const pulse = 0.5 + 0.5 * Math.sin(game.time * (6 + 10 * armed + 22 * hot) + bomb.id);
    const appear = bomb.placedAt !== undefined ? clamp01((game.time - bomb.placedAt) / 0.18 + 0.35) : 1;
    ctx.beginPath();
    for (const c of cells) ctx.rect(c.col * T + 2, c.row * T + 2, T - 4, T - 4);
    // Every tier tints its cells red (>= ~18 %), so the zone reads as a block of colour on any board;
    // the tiers differ by what sits on that wash: dots -> marching hatch -> solid hot fill.
    ctx.fillStyle = DANGER;
    ctx.globalAlpha = appear * (1 - hot) * (0.19 + 0.05 * armed + (0.03 + 0.04 * armed) * pulse);
    ctx.fill();
    if (armed > 0.01) {
      // Armed: a marching hatch over the wash.
      const shift = (game.time * (28 + 30 * hot)) % 16;
      pattern.setTransform(new DOMMatrix([1, 0, 0, 1, shift, 0]));
      ctx.fillStyle = pattern;
      ctx.globalAlpha = appear * armed * (1 - 0.55 * hot) * (0.58 + 0.2 * pulse);
      ctx.fill();
    }
    if (hot > 0.01) {
      // Imminent: solid hot fill, pulsing fast, with a hot inner band hugging the rim.
      ctx.fillStyle = DANGER;
      ctx.globalAlpha = appear * hot * (0.46 + 0.2 * pulse);
      ctx.fill();
      outline(ctx, cells, keys, 6);
      ctx.strokeStyle = DANGER_HOT;
      ctx.lineWidth = 6;
      ctx.globalAlpha = appear * hot * (0.35 + 0.3 * pulse);
      ctx.stroke();
    }
    if (calm > 0.01) {
      // Calm: sparse dots (four per tile) over the wash.
      ctx.beginPath();
      for (const c of cells) {
        const cx = (c.col + 0.5) * T, cy = (c.row + 0.5) * T;
        for (const [ox, oy] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
          ctx.moveTo(cx + ox + 2.4, cy + oy);
          ctx.arc(cx + ox, cy + oy, 2.4, 0, TAU);
        }
      }
      ctx.fillStyle = '#22050d';
      ctx.globalAlpha = appear * calm * 0.7;
      ctx.fill();
      ctx.beginPath();
      for (const c of cells) {
        const cx = (c.col + 0.5) * T, cy = (c.row + 0.5) * T;
        for (const [ox, oy] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
          ctx.moveTo(cx + ox + 1.9, cy + oy - 0.4);
          ctx.arc(cx + ox, cy + oy - 0.4, 1.9, 0, TAU);
        }
      }
      ctx.fillStyle = DANGER_HOT;
      ctx.globalAlpha = appear * calm * (0.8 + 0.15 * pulse);
      ctx.fill();
    }
    // The rim itself is drawn by drawLethalOutline, after the King's floor lanes.
  }
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
}

/**
 * Lethal outline, drawn after the boss floor warnings: every footprint's rim again in its tier's
 * style, so a lane still reads (and still shows its urgency) where it crosses the King's lanes.
 */
export function drawLethalOutline(ctx: Ctx, game: Game) {
  if (game.bombs.length === 0) return;
  ctx.lineCap = 'square';
  for (const bomb of bombsByUrgency(game)) {
    const { cells, keys } = footprintOf(game, bomb);
    const appear = bomb.placedAt !== undefined ? clamp01((game.time - bomb.placedAt) / 0.18 + 0.35) : 1;
    strokeRim(ctx, game, bomb, cells, keys, appear);
  }
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
}

// =============================================================================================
// Flames: layered, licking, white-hot core; fireball at the origin; cools to embers and smoke
// =============================================================================================

/**
 * Soot rim (dark contour scorched onto the floor), red rim, orange body, yellow, white-hot core. The
 * yellow and core layers are filled with a per-blast temperature gradient (see BODY_RAMP/CORE_RAMP).
 */
const FLAME_LAYERS = [
  { m: 1.2, lift: -1, color: '#1c0f0b', min: 0, alpha: 0.34, ragged: true, tongues: true },
  { m: 1.0, lift: 0, color: '#c8261a', min: 0, alpha: 0.97, ragged: true, tongues: true },
  { m: 0.78, lift: 1.5, color: '#ff8024', min: 0.1, alpha: 1, ragged: true, tongues: true },
  { m: 0.5, lift: 3, color: '#ffd23f', min: 0.28, alpha: 1, ragged: false, tongues: true },
  { m: 0.34, lift: 4, color: '#fffbe8', min: 0.5, alpha: 1, ragged: false, tongues: false },
];

function tongue(ctx: Ctx, x: number, y: number, dx: number, dy: number, len: number, w: number) {
  // Same winding as ctx.arc (clockwise on screen) so nonzero fill unions cleanly.
  const px = dy, py = -dx;
  ctx.moveTo(x + px * w, y + py * w);
  ctx.quadraticCurveTo(x + px * w * 0.5 + dx * len * 0.55, y + py * w * 0.5 + dy * len * 0.55, x + dx * len, y + dy * len);
  ctx.quadraticCurveTo(x - px * w * 0.5 + dx * len * 0.55, y - py * w * 0.5 + dy * len * 0.55, x - px * w, y - py * w);
  ctx.closePath();
}

function circle(ctx: Ctx, x: number, y: number, r: number) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
}

/** Flame temperature: 1 while white-hot at detonation, cooling through yellow and orange with age. */
function flameTemp(age: number) {
  return age < 0.03 ? 1 : Math.exp(-(age - 0.03) / 0.13);
}

type RGB = [number, number, number];
const hexRgb = (h: string): RGB => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** Temperature ramps (index 0 = coolest) for the hot interior layers. */
const BODY_RAMP = ['#ff7a22', '#ff9a2c', '#ffbd3a', '#ffdc52', '#fff2a8'].map(hexRgb);
const CORE_RAMP = ['#ffc65a', '#ffe08a', '#fff0c0', '#fffbe8', '#ffffff'].map(hexRgb);
function ramp(stops: RGB[], t: number, alpha = 1) {
  const x = clamp01(t) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const a = stops[i], b = stops[i + 1];
  return `rgba(${Math.round(lerp(a[0], b[0], f))},${Math.round(lerp(a[1], b[1], f))},${Math.round(lerp(a[2], b[2], f))},${alpha})`;
}

/** True when the cell lies in the outer wall frame (fire never runs onto the frame). */
const frameCell = (col: number, row: number) => col <= 0 || row <= 0 || col >= C.columns - 1 || row >= C.rows - 1;

export function drawFlames(ctx: Ctx, game: Game) {
  if (game.flames.length === 0) return;
  ctx.save();
  // Fire burns on open floor only: blocks and standing crates stay crisp beside it.
  ctx.clip(fireRegion(game));
  // Oldest first, so the freshest blast always reads on top.
  const order = game.flames.slice().sort((a, b) => b.age - a.age);
  // Shared silhouette: every flame's soot contour and red rim merge into one fire mass.
  for (let k = 0; k < 2; k++) for (const flame of order) drawFlameLayer(ctx, game.time, flame, k);
  // Per blast: each bomb keeps its own orange body, yellow body and white core, brightest at its own
  // origin and cooling with its own age, so the lanes of a chain stay distinct.
  for (const flame of order) for (let k = 2; k < FLAME_LAYERS.length; k++) drawFlameLayer(ctx, game.time, flame, k);
  ctx.globalAlpha = 1;
  drawFlameCores(ctx, game, order);
  ctx.restore();
}

/** Tapered quad from (x0,y0) to (x1,y1), half-width w0 at the start and w1 at the end. */
function taper(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1, px = -(y1 - y0) / len, py = (x1 - x0) / len;
  ctx.moveTo(x0 + px * w0, y0 + py * w0);
  ctx.lineTo(x1 + px * w1, y1 + py * w1);
  ctx.arc(x1, y1, w1, Math.atan2(py, px), Math.atan2(py, px) + Math.PI, true);
  ctx.lineTo(x0 - px * w0, y0 - py * w0);
  ctx.closePath();
}

/**
 * White-hot core: an additive line down the exact centre of every lethal lane (grid aligned through
 * each burning cell, with a bead of heat on every cell centre) and a searing origin. It holds while
 * the fire is lethal, cooling from white to yellow, so each lane of a chain reads on its own.
 */
function drawFlameCores(ctx: Ctx, game: Game, order: Flame[]) {
  // Lines are painted (not added), so where the lanes of a chain cross they do not sum to white.
  const beads = new Map<number, number>();
  for (const flame of order) {
    const a = flame.age;
    const core = a < C.lethalLife ? 1 : clamp01((C.flameLife - a) / (C.flameLife - C.lethalLife));
    if (core <= 0.02) continue;
    const temp = flameTemp(a), heat = a < 0.2 ? 1 : clamp01((C.flameLife - a) / (C.flameLife - 0.2));
    const ext = 1 - (1 - clamp01(a / 0.05)) ** 2;
    const lift = 3 * heat;
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T - lift;
    const flick = 0.9 + 0.1 * Math.sin(game.time * (33 + (flame.id % 4) * 5) + flame.id);
    const hot = 0.55 + 0.45 * temp;
    const list = arms(flame);
    // Thin warm core line down each lane, then white-hot only for the first stretch off the origin.
    const bands: [number, number, string, number][] = [
      [4.6, 2.6, ramp(CORE_RAMP, 0.15 + 0.35 * hot, 0.82 * core * flick), 1e9],
      [2.4, 0.6, `rgba(255,253,240,${0.95 * core * hot})`, T * 0.85],
    ];
    for (const [w0, w1, color, cap] of bands) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const arm of list) {
        if (arm.length === 0) continue;
        const walled = frameCell(o.col + arm.dx * (arm.length + 1), o.row + arm.dy * (arm.length + 1));
        const D = Math.min(cap, (arm.length * T + (walled ? 2 : 9)) * ext);
        taper(ctx, ox, oy, ox + arm.dx * D, oy + arm.dy * D, w0, w1);
      }
      ctx.fill();
    }
    // A bead of heat on every burning cell (one per cell, however many lanes cross it).
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      const cx = (c.col + 0.5) * T, cy = (c.row + 0.5) * T - lift;
      if (Math.abs(cx - ox) + Math.abs(cy - oy) > (Math.abs(c.col - o.col) + Math.abs(c.row - o.row)) * T * ext + 1) continue;
      const k = c.col * 64 + c.row;
      beads.set(k, Math.max(beads.get(k) ?? 0, 0.3 * core * flick));
    }
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // One hot bead per burning cell: the eye can count the lethal tiles through a merged blaze.
  for (const [k, a] of beads) {
    const x = (Math.floor(k / 64) + 0.5) * T, y = (k % 64 + 0.5) * T - 3;
    blob(ctx, x, y, 14, '#ffc870', a, 'glow');
    blob(ctx, x, y, 5.5, '#fff0c0', a * 1.6, 'core');
  }
  // Searing origin: the one white-hot spot of each blast.
  for (const flame of order) {
    const a = flame.age;
    const core = a < C.lethalLife ? 1 : clamp01((C.flameLife - a) / (C.flameLife - C.lethalLife));
    if (core <= 0.02) continue;
    const temp = flameTemp(a), heat = a < 0.2 ? 1 : clamp01((C.flameLife - a) / (C.flameLife - 0.2));
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T - 3 * heat;
    blob(ctx, ox, oy, 24, '#ffe9b0', 0.5 * core, 'glow');
    blob(ctx, ox, oy, 9 + 4 * temp, '#ffffff', 0.9 * core * (0.55 + 0.45 * temp), 'core');
  }
  ctx.restore();
}

function drawFlameLayer(ctx: Ctx, time: number, flame: Flame, k: number) {
  const a = flame.age;
  const heat = a < 0.2 ? 1 : clamp01((C.flameLife - a) / (C.flameLife - 0.2));
  const temp = flameTemp(a);
  const o = flame.cells[0];
  let ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
  const ext = 1 - (1 - clamp01(a / 0.05)) ** 2;
  const seed = flame.id * 1.37;
  const swell = a < 0.12 ? 1.1 - a * 0.8 : 1;
  const W = 21 * (0.45 + 0.55 * heat) * swell;
  let fireball = (a < 0.2 ? lerp(38, 25, (a / 0.2) ** 1.2) : 25) * (0.5 + 0.5 * heat);
  // Against the wall frame the fireball leans away from the wall and never spills over it.
  const reachR = fireball * 1.25 + 3;
  const left = ox - T, right = ARENA_W - T - ox, bottom = ARENA_H - T - oy, top = oy - T;
  if (left < reachR) ox += Math.min(12, reachR - left);
  if (right < reachR) ox -= Math.min(12, reachR - right);
  if (bottom < reachR) oy -= Math.min(10, reachR - bottom);
  const room = Math.min(ox - T, ARENA_W - T - ox, ARENA_H - T - oy);
  fireball = Math.min(fireball, (room + 2) / 1.25);
  const crown = clamp01((top - fireball * 0.6) / (fireball * 1.5));
  const list = arms(flame);
  const L = FLAME_LAYERS[k];
  if (heat <= L.min) return;
  // Each blast flickers on its own phase.
  const flick = k >= 3 ? 0.92 + 0.08 * Math.sin(time * (29 + (flame.id % 5) * 3) + flame.id * 2.3) : 1;
  const m = L.m * (0.5 + 0.5 * clamp01((heat - L.min) / 0.25)) * flick * (k === 4 ? 0.78 : k === 3 ? 0.92 : 1);
  const w = W * m;
  const lift = L.lift * heat;
  const ragged = L.ragged;
  ctx.globalAlpha = k < 2 ? L.alpha * (0.5 + 0.5 * heat) : L.alpha;
  if (k >= 3) {
    // Radial temperature falloff from this blast's own origin.
    let reach = 40;
    for (const arm of list) reach = Math.max(reach, arm.length * T + 30);
    const g = ctx.createRadialGradient(ox, oy - lift, 0, ox, oy - lift, reach);
    if (k === 3) {
      g.addColorStop(0, ramp(BODY_RAMP, temp));
      g.addColorStop(0.35, ramp(BODY_RAMP, temp * 0.7));
      g.addColorStop(1, ramp(BODY_RAMP, temp * 0.3));
    } else {
      // The white-hot body stays at the origin; the lanes run yellow-orange.
      g.addColorStop(0, ramp(CORE_RAMP, temp));
      g.addColorStop(Math.min(0.5, 34 / reach), ramp(CORE_RAMP, temp * 0.8, 0.9));
      g.addColorStop(Math.min(0.85, 58 / reach), ramp(CORE_RAMP, temp * 0.4, 0));
      g.addColorStop(1, ramp(CORE_RAMP, temp * 0.4, 0));
    }
    ctx.fillStyle = g;
  } else ctx.fillStyle = L.color;
  ctx.beginPath();
  // Origin fireball with a licking crown.
  const R = fireball * m;
  circle(ctx, ox, oy - lift, R);
  if (ragged) {
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * TAU + time * 1.7 + seed;
      const rr = R * (0.42 + 0.1 * Math.sin(time * 37 + i * 2.3 + seed));
      circle(ctx, ox + Math.cos(ang) * R * 0.72, oy - lift + Math.sin(ang) * R * 0.72, rr);
    }
  }
  if (L.tongues && crown > 0.05) {
    for (let i = -1; i <= 1; i++) {
      const len = R * (0.7 + 0.4 * (0.5 + 0.5 * Math.sin(time * 29 + i * 1.9 + seed))) * crown;
      const ang = -Math.PI / 2 + i * 0.62 + 0.12 * Math.sin(time * 11 + i);
      tongue(ctx, ox + Math.cos(ang) * R * 0.78, oy - lift + Math.sin(ang) * R * 0.78, Math.cos(ang), Math.sin(ang), len, R * 0.3);
    }
  }
  // Arms: a tapered body plus ragged, licking edges.
  for (let d = 0; d < list.length; d++) {
    const arm = list[d];
    if (arm.length === 0) continue;
    const dx = arm.dx, dy = arm.dy, px = dy, py = -dx;
    const horizontal = dy === 0;
    const w2 = w * 0.72;
    // A lane that ends against the frame stops short of it with a rounded tip.
    const walled = frameCell(o.col + dx * (arm.length + 1), o.row + dy * (arm.length + 1));
    const ax = (o.col + 0.5) * T, ay = (o.row + 0.5) * T;
    const D = (arm.length * T + (walled ? Math.max(0, T / 2 - w2 - 5) : 13)) * ext;
    const tipX = ax + dx * D, tipY = ay + dy * D - lift;
    if (!ragged) {
      // Hot interior: one smooth, gently wavering tongue (no beaded edge).
      const n = Math.max(2, Math.ceil(D / 6));
      for (const side of [1, -1]) {
        for (let j = 0; j <= n; j++) {
          const i = side > 0 ? j : n - j;
          const s = (i / n) * D, u = i / n;
          const wv = w * (1 - 0.28 * u) * (0.86 + 0.14 * Math.cos((s / T) * TAU)) * (1 + 0.1 * Math.sin(time * 31 + i * 1.9 + side * 2.2 + d + seed));
          const x = ax + dx * s + px * wv * side, y = ay + dy * s - lift + py * wv * side;
          if (side > 0 && j === 0) ctx.moveTo(ox + px * w, oy - lift + py * w);
          ctx.lineTo(x, y);
        }
      }
      ctx.lineTo(ox - px * w, oy - lift - py * w);
      ctx.closePath();
      circle(ctx, tipX, tipY, w2);
      if (L.tongues && !walled) {
        const flickT = 0.5 + 0.5 * Math.sin(time * 37 + d * 2.1 + seed);
        tongue(ctx, tipX + dx * w2 * 0.4, tipY + dy * w2 * 0.4, dx * 0.93, dy * 0.93 - (horizontal ? 0.36 : 0), w2 * (0.8 + 0.8 * flickT), w2 * 0.72);
      }
      continue;
    }
    ctx.moveTo(ox + px * w, oy - lift + py * w);
    ctx.lineTo(tipX + px * w2, tipY + py * w2);
    ctx.lineTo(tipX - px * w2, tipY - py * w2);
    ctx.lineTo(ox - px * w, oy - lift - py * w);
    ctx.closePath();
    circle(ctx, tipX, tipY, w2);
    const step = 7;
    const n = Math.max(1, Math.floor(D / step));
    for (let i = 1; i <= n; i++) {
      const s = i * step;
      const u = s / Math.max(1, D);
      // Each burning cell swells at its centre and pinches at the joins, so the lane reads tile by tile.
      const cell = 0.84 + 0.16 * Math.cos((s / T) * TAU);
      const wi = w * (1 - 0.24 * u) * cell;
      const cx = ax + dx * s, cy = ay + dy * s - lift;
      const ci = Math.round(s / T);
      for (const side of [1, -1]) {
        // Two-octave flicker, re-seeded per cell: the edge of every tile licks on its own.
        const nz = 0.65 * Math.sin(time * 43 + i * 2.3 + side * 1.7 + d + seed + k) + 0.35 * Math.sin(time * 71 + ci * 5.1 + side * 3.3 + i * 0.7 + seed);
        const off = wi * 0.6, rr = wi * (0.46 + 0.16 * nz);
        circle(ctx, cx + px * off * side, cy + py * off * side, rr);
      }
      if (i % 2 === 0) {
        const lick = 0.5 + 0.5 * Math.sin(time * 27 + i * 1.9 + d * 1.3 + seed);
        if (horizontal) tongue(ctx, cx, cy - wi * 0.8, 0, -1, wi * (0.45 + 0.6 * lick) * (cy - T > 30 ? 1 : 0.4), wi * 0.36);
        else {
          const side = (i / 2) % 2 ? 1 : -1;
          tongue(ctx, cx + side * wi * 0.8, cy, side * 0.72, -0.7, wi * (0.4 + 0.5 * lick), wi * 0.34);
        }
      }
    }
    if (L.tongues && !walled) {
      const flickT = 0.5 + 0.5 * Math.sin(time * 37 + d * 2.1 + seed);
      tongue(ctx, tipX + dx * w2 * 0.4, tipY + dy * w2 * 0.4, dx * 0.93, dy * 0.93 - (horizontal ? 0.36 : 0), w2 * (0.8 + 0.8 * flickT), w2 * 0.72);
    }
  }
  ctx.fill();
  ctx.globalAlpha = 1;
}

// ---- Smoke ----------------------------------------------------------------------------------

/** Tip billow cluster: forward offset, sideways spread and base radius per billow. */
const TIP_OUT = [0, 10, 5, 18], TIP_SIDE = [-1, 0, 1, 0.35], TIP_R = [12, 16, 12, 9];
/** Smoke tones: a translucent body, a pale sunlit crown and the fire-lit underside. */
const SMOKE = {
  1: { body: '#4c565c', top: '#aab5ba', warm: '#ff8a3c' },
  2: { body: '#54443f', top: '#b8a196', warm: '#ff8a3c' },
} as const;
type Billow = { x: number; y: number; r: number; a: number; lit: number };
const billows: Billow[] = [];

function billow(x: number, y: number, r: number, a: number, lit: number) {
  if (a <= 0.02 || r <= 0.5) return;
  // Smoke piles up against the wall frame instead of being sliced flat by it.
  const mx = Math.min(r + 2, (ARENA_W - 2 * T) / 2), my = Math.min(r * 0.8 + 2, (ARENA_H - 2 * T) / 2);
  x = Math.max(T + mx, Math.min(ARENA_W - T - mx, x));
  y = Math.max(T + my, Math.min(ARENA_H - T - my, y));
  billows.push({ x, y, r, a: Math.min(1, a), lit });
}

/**
 * Soft volumetric puffs from layered translucent discs (no outline): a faint outer veil, a denser
 * body, a fire-lit underside (additive) and a pale crown, so smoke reads as rolling vapour with depth
 * instead of flat dark discs. Vector discs: sprite passes stall software rasterizers here.
 */
function flushBillows(ctx: Ctx, two: boolean, warmClip?: Path2D) {
  if (billows.length === 0) return;
  const pal = SMOKE[two ? 2 : 1];
  const pass = (color: string, alpha: (b: Billow) => number, dx: number, dy: number, scale: number) => {
    ctx.fillStyle = color;
    for (const b of billows) {
      const a = alpha(b);
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(b.x + dx * b.r, b.y + dy * b.r, Math.max(0.1, b.r * scale), 0, TAU);
      ctx.fill();
    }
  };
  pass(pal.body, b => b.a * 0.12, 0, -0.04, 1.34);
  pass(pal.body, b => b.a * 0.2, 0, 0, 1.04);
  pass(pal.body, b => b.a * 0.3, 0.02, 0.05, 0.72);
  // The fire-lit undersides are light: they glow over the burning floor, never over a block.
  ctx.save();
  if (warmClip) ctx.clip(warmClip);
  ctx.globalCompositeOperation = 'lighter';
  pass(pal.warm, b => b.a * b.lit * 0.26, 0.04, 0.34, 0.68);
  pass(pal.warm, b => b.a * b.lit * 0.22, 0.04, 0.44, 0.42);
  ctx.restore();
  pass(pal.top, b => b.a * 0.22, -0.18, -0.34, 0.54);
  ctx.globalAlpha = 1;
  billows.length = 0;
}

/**
 * Blast smoke from the flame memory. 'under' runs before the flames: billows roll off the lane
 * edges while the fire burns (the fire covers their inner halves, so they frame it). 'over' runs
 * after the flames and before the actors: billows over the cooler lane ends (never on a white-hot
 * origin), the edge billows once the fire is gone, and thick smoke boiling off every cell as it cools.
 */
export function drawSmoke(ctx: Ctx, game: Game, layer: 'under' | 'over') {
  if (memory.flames.size === 0) return;
  const two = game.stage === 2;
  const span = SMOKE_LIFE - 0.1;
  const origins = new Set<number>();
  for (const f of game.flames) origins.add(f.cells[0].col * 64 + f.cells[0].row);
  // Hold, then thin out over the second half of life.
  const fade = (u: number) => (u < 0.4 ? 1 : 1 - (u - 0.4) / 0.6);
  for (const f of memory.flames.values()) {
    const age = game.time - f.born;
    if (age < 0) continue;
    const alive = age < C.flameLife;
    const lit = clamp01(1 - (age - C.flameLife) / 0.35);
    for (let i = 0; i < f.tips.length; i++) {
      const tip = f.tips[i];
      const onCore = origins.has(Math.floor(tip.x / T) * 64 + Math.floor(tip.y / T));
      if ((layer === 'over') !== (!alive || !onCore)) continue;
      const vertical = tip.dx === 0;
      for (let j = 0; j < 4; j++) {
        const la = age - j * 0.025;
        if (la <= 0) continue;
        const u = clamp01((la + j * 0.025) / span);
        if (u >= 1) continue;
        const out = 27 + TIP_OUT[j] + la * 24, side = TIP_SIDE[j] * (12 + la * 16);
        const x = tip.x + tip.dx * out + (vertical ? side : 0) + la * 6;
        const y = tip.y + tip.dy * out + (vertical ? 0 : side * 0.6) - 4 - la * 34;
        const r = (TIP_R[j] + la * 16) * (0.65 + 0.35 * clamp01(la / 0.06)) * (1 - 0.3 * u);
        billow(x, y, r, (alive ? 0.92 : 0.78) * fade(u) * clamp01(la / 0.05), lit);
      }
    }
    if ((layer === 'under') === alive) {
      for (let i = 0; i < f.tips.length; i++) {
        const tip = f.tips[i];
        const len = Math.round((Math.abs(tip.x - f.ox) + Math.abs(tip.y - f.oy)) / T);
        // Perpendicular pointing up-screen (smoke rises): horizontal arms smoke on their top edge.
        let px = tip.dy, py = -tip.dx;
        if (py > 0 || (py === 0 && px > 0)) { px = -px; py = -py; }
        const vertical = tip.dx === 0;
        for (let c = 1; c <= len; c++) {
          for (let e = 0; e < (vertical ? 4 : 2); e++) {
            const sd = vertical && e >= 2 ? -1 : 1;
            const h = hash(f.id, i * 16 + c * 4 + e, 31);
            const la = age - c * 0.015 - (e % 2) * 0.02;
            if (la <= 0) continue;
            const u = clamp01((la + c * 0.015) / span);
            if (u >= 1) continue;
            const along = c * T - 18 + (e % 2) * 20 + h * 8, off = 24 + (e % 2) * 4 + la * 16;
            const x = f.ox + tip.dx * along + px * sd * off + la * 6;
            const y = f.oy + tip.dy * along + py * sd * off - 2 - la * (26 + h * 12);
            billow(x, y, (12 + h * 5 + la * 14) * (0.65 + 0.35 * clamp01(la / 0.06)) * (1 - 0.3 * u), (alive ? 0.88 : 0.74) * fade(u) * clamp01(la / 0.05), lit);
          }
        }
      }
      // Soot thrown up into the corners above the fireball.
      const u = clamp01(age / span);
      for (const sx of [-1, 1]) {
        billow(f.ox + sx * (31 + age * 12), f.oy - 30 - age * 32, (13 + age * 14) * (0.65 + 0.35 * clamp01(age / 0.06)) * (1 - 0.3 * u), (alive ? 0.85 : 0.72) * fade(u) * clamp01(age / 0.05), lit);
      }
    }
    if (layer === 'over' && age > 0.22) {
      // Body smoke boils up off every cell as the fire cools (the origin waits for its core to die).
      for (let c = 0; c < f.cells.length; c++) {
        const la = age - 0.22 - (c === 0 ? 0.12 : 0.02 * (c % 3));
        if (la <= 0) continue;
        const u = clamp01(la / (SMOKE_LIFE - 0.3));
        if (u >= 1) continue;
        const cell = f.cells[c];
        const h = hash(f.id, c, 3);
        const x = (cell.col + 0.5) * T + (h - 0.5) * 16 + la * 10;
        const y = (cell.row + 0.5) * T - 6 - la * (30 + h * 16);
        billow(x, y, (12 + h * 4 + la * 14) * (0.6 + 0.4 * clamp01(la / 0.12)) * (1 - 0.25 * u), 0.62 * fade(u) * clamp01(la / 0.1), lit * 0.8);
      }
    }
  }
  if (layer === 'under') {
    // Ground smoke rolling off the lanes stays on the open floor, so blocks beside a blast stay crisp.
    ctx.save();
    ctx.clip(fireRegion(game));
    flushBillows(ctx, two);
    ctx.restore();
  } else flushBillows(ctx, two, fireRegion(game));
}

export function drawDebris(ctx: Ctx, game: Game, theme: Theme) {
  // The crate bursts apart: four quarters are blown outward at once (fast ease-out), spinning as
  // they go and trailing motion smears, so even the blast's first frames read as an explosion.
  const two = game.stage === 2;
  const top = two ? '#d2a070' : '#b57c4c', face = two ? '#8a5634' : '#7d4f34', light = two ? '#fbe3bc' : '#dca570';
  const smear = two ? '255,220,170' : '255,214,160';
  for (const d of game.debris) {
    const t = clamp01(d.age / 0.3);
    if (t >= 1) continue;
    const cx = (d.col + 0.5) * T, cy = (d.row + 0.5) * T;
    const e = 1 - (1 - t) ** 2.4;
    ctx.lineCap = 'round';
    for (let q = 0; q < 4; q++) {
      const sx = q % 2 ? 1 : -1, sy = q < 2 ? -1 : 1;
      const h = hash(d.col * 7 + q, d.row, 61);
      const dist = 5 + e * (40 + 16 * h);
      const lift = Math.sin(t * Math.PI) * (12 + 8 * h);
      const x = cx + sx * dist, y = cy + sy * dist * 0.72 - lift;
      // Motion smear back toward the burst centre, longest while the chunk is fastest.
      const trail = (1 - t) ** 1.5;
      if (trail > 0.05) {
        const bx = cx + sx * (dist - 26 * trail), by = cy + sy * (dist - 26 * trail) * 0.72 - lift * 0.7;
        ctx.globalAlpha = 0.5 * trail;
        ctx.strokeStyle = `rgba(${smear},0.9)`;
        ctx.lineWidth = 9 * (1 - t * 0.5);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x, y); ctx.stroke();
        ctx.globalAlpha = 0.8 * trail;
        ctx.strokeStyle = '#fff4dc';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(bx + sy * 5, by - sx * 3); ctx.lineTo(x + sy * 5, y - sx * 3); ctx.stroke();
      }
      ctx.globalAlpha = 1 - t * t;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(sx * sy * e * (3.4 + 2.2 * h));
      const s = 1 - t * 0.5;
      box(ctx, -11 * s, -9 * s, 22 * s, 18 * s, '#0c0706', 3);
      box(ctx, -10 * s, -8 * s, 20 * s, 12 * s, top, 2);
      box(ctx, -10 * s, 3 * s, 20 * s, 5 * s, face, 2);
      box(ctx, -9 * s, -7 * s, 18 * s, 2 * s, light, 1);
      ctx.restore();
    }
    ctx.lineCap = 'butt';
    // Dust flash.
    ctx.globalAlpha = (1 - t) * 0.55;
    blob(ctx, cx, cy, 22 + e * 30, theme.crateTopLight, (1 - t) * 0.5, 'puff');
  }
  ctx.globalAlpha = 1;
}

// =============================================================================================
// Light and atmosphere
// =============================================================================================

const FIRE_LIGHT = '#ff7a2c';
const FIRE_POOL = '#ff8c3c';
const FIRE_HOT = '#ffc46a';

const flameLife = (a: number) => (a < C.lethalLife ? 1 : clamp01((C.flameLife - a) / (C.flameLife - C.lethalLife)));

/**
 * Pass A, before the flames: every light that lands on the arena (fire pools and halos, the furnace
 * room, ticking bombs, the King's death wash) accumulates in ONE half-resolution buffer that is masked
 * to the open floor and the walls, so light falls off across the floor and block tops keep their own
 * values. Blocks warm only at the edge that faces a fire.
 */
export function drawFloorLight(ctx: Ctx, game: Game, alpha: number) {
  const two = game.stage === 2;
  const fire = game.flames.length > 0 || memory.scorch.size > 0;
  if (!fire && !two && game.bombs.length === 0) return;
  // The buffer is added at `strength`; additive layers are pre-divided so they land at full value.
  const strength = two ? 0.62 : 1, add = 1 / strength;
  const g = beginLight(ctx, 0);
  // Capped pool: overlapping lanes saturate at the fire color instead of summing to white.
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a);
    const o = flame.cells[0];
    const burst = clamp01(1 - a / 0.18);
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    // The pool grows with the blast: a longer reach throws light further across the deck.
    let reach = 0;
    for (const arm of arms(flame)) reach = Math.max(reach, arm.length);
    glow(g, ox, oy, 118 + 40 * reach + burst * 50, FIRE_POOL, 0.9 * life + 0.1 * burst);
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      glow(g, (c.col + 0.5) * T, (c.row + 0.5) * T, 104, FIRE_LIGHT, 0.86 * life);
    }
    glow(g, ox, oy, 70 + 10 * reach, FIRE_HOT, 0.6 * life + 0.3 * burst);
  }
  // Fresh scorch keeps glowing as it cools.
  for (const [k, sc] of memory.scorch) {
    const age = game.time - sc.born;
    if (age < 0.25 || age > SCORCH_GLOW) continue;
    const col = Math.floor(k / 64), row = k % 64;
    glow(g, (col + 0.5) * T, (row + 0.5) * T, sc.heavy ? 40 : 30, '#ff5a1a', 0.55 * (1 - (age - 0.25) / (SCORCH_GLOW - 0.25)) * (sc.heavy ? 1.2 : 1));
  }
  g.globalCompositeOperation = 'lighter';
  // Per-blast halos: each flame's own hot bloom on the floor, flickering and cooling on its own phase,
  // so the bombs of a chain read as separate blooms instead of one merged wash.
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a), temp = flameTemp(a);
    const flick = 0.82 + 0.18 * Math.sin(game.time * (17 + (flame.id % 7) * 2.3) + flame.id * 1.9);
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    glow(g, ox, oy - 4, 70 + 46 * temp, '#ff8a30', (0.22 + 0.42 * temp) * life * flick * add);
    if (a < 0.1) glow(g, ox, oy - 4, 60 + (a / 0.1) * 70, '#fff2d6', 0.6 * (1 - a / 0.1) ** 1.5 * add);
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      const f2 = 0.8 + 0.2 * Math.sin(game.time * 23 + i * 1.7 + flame.id);
      glow(g, (c.col + 0.5) * T, (c.row + 0.5) * T - 2, 38 + 10 * temp, '#ff6a20', (0.1 + 0.14 * temp) * life * f2 * add);
    }
  }
  if (two) drawRoomLight(g, game, alpha, add);
  drawBombLight(g, game, add);
  // Fire light falls on the open floor; the wall frame only catches a little of it (the furnace room's
  // own light still washes its walls).
  maskLight(0, two ? lightMasks(game).room : lightMasks(game).edge, 0, 0, ARENA_W, ARENA_H);
  endLight(ctx, 0, strength);
  if (game.flames.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    clipPlayfield(ctx);
    drawBlockEdgeLight(ctx, game);
    ctx.restore();
  }
  if (two) {
    // Molten cracks, lava channels and each furnace block's glowing seam (on top of the blocks).
    const heat = heatLevel(game), flare = introFlare(game), ig = ignition(game);
    const molten = cached(moltenLayer, boardKey(game, 'h') + ':molten', mg => paintMolten(mg, game));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (ig.channel < 1) {
      // Intro: lava has not yet run the whole moat; mask off the unlit channel lengths (even-odd).
      ctx.beginPath();
      ctx.rect(-T, -T, ARENA_W + 2 * T, ARENA_H + 2 * T);
      CHANNELS.forEach((c, ci) => {
        let at = 0;
        for (const [s0, s1] of [...channelLit(ci, ig.channel), [c.len + 6, c.len + 6]]) {
          if (s0 > at) {
            if (c.vertical) ctx.rect(c.x - 6, c.y + at - 2, 22, s0 - at + (s0 >= c.len ? 10 : 0));
            else ctx.rect(c.x + at, c.y - 6, s0 - at, 22);
          }
          at = s1;
        }
      });
      ctx.clip('evenodd');
    }
    ctx.globalAlpha = Math.min(1, (0.42 + 0.16 * heat + 0.08 * Math.sin(game.time * (2.2 + heat * 2.5))) * (0.3 + 0.7 * ig.cracks + 0.35 * flare));
    ctx.drawImage(molten, 0, 0, ARENA_W, ARENA_H);
    ctx.restore();
    drawFissureGlow(ctx, game);
  }
}

/** Furnace-room light (additive, into the floor/wall light buffer). `add` pre-scales for the buffer. */
function drawRoomLight(g: Ctx, game: Game, alpha: number, add: number) {
  const heat = heatLevel(game), level = escalation(game), flare = introFlare(game);
  const t = game.time;
  const ig = ignition(game);
  // Intro ignition boost: each part throws extra light the moment it catches, settling after the beat.
  const intro = ig.show;
  CHANNELS.forEach((c, ci) => {
    const lit = channelLit(ci, ig.channel);
    const inLit = (s0: number) => lit.some(([a, b]) => s0 >= a && s0 <= b);
    for (let i = 0; i < 5; i++) {
      const s0 = (t * (18 + ci * 4) + i * (c.len / 5) + hash(ci, i, 95) * 40) % c.len;
      if (!inLit(s0)) continue;
      const p = channelPoint(c, s0);
      glow(g, p.x, p.y, 14, '#c08048', (0.12 + 0.1 * intro) * add);
    }
    // The lava front running down the moat while it fills.
    if (ig.channel > 0 && ig.channel < 1) {
      for (const [a, b] of lit) {
        for (const s0 of [a, b]) {
          if (s0 <= 1 || s0 >= c.len - 1) continue;
          const p = channelPoint(c, s0);
          glow(g, p.x, p.y, 30, '#ffc070', 0.7 * add);
        }
      }
    }
    // While lit in the intro, the moat throws a long warm band of light across the floor edge.
    if (intro > 0.01) {
      for (const [a, b] of lit) for (let s0 = a + 24; s0 < b; s0 += 48) {
        const p = channelPoint(c, s0);
        glow(g, p.x, p.y, 40, '#e8862e', 0.12 * intro * add);
      }
    }
  });
  // Fireboxes throw more light down the room as the fight escalates (and flare as they ignite).
  for (let i = 0; i < MOUTHS.length; i++) {
    const m = MOUTHS[i];
    const f = 0.85 + 0.15 * Math.sin(t * (9 + 6 * level) + i * 2);
    glow(g, m.x, 40, m.w * (2 + 1.2 * level + 0.8 * intro), '#e8862e', (0.1 + 0.06 * heat + 0.24 * level + 0.14 * intro) * f * ig.box[i] * add);
    // In the intro each firebox pours a pool of light down over the first rows of the floor.
    if (intro > 0.01) glow(g, m.x, 84, 96 + m.w, '#ff9a40', 0.34 * intro * ig.box[i] * f * add);
    if (level > 0.01 || intro > 0.01) glow(g, m.x, 30, m.w * 0.9, '#ffc070', Math.max(0.22 * level, 0.18 * intro * ig.box[i]) * f * add);
    if (ig.flash[i] > 0.01) glow(g, m.x, 34, m.w * 2.6, '#ffd08a', 0.6 * ig.flash[i] * add);
  }
  for (let i = 0; i < VENTS.length; i++) {
    const [vx, vy] = VENTS[i];
    glow(g, (vx + 0.5) * T, (vy + 0.5) * T, 46 + 16 * level + 34 * intro, intro > level ? '#e89a4c' : '#b88a4c', (0.04 + 0.04 * heat + 0.14 * level + 0.3 * intro) * (0.55 + 0.45 * Math.sin(t * (2 + heat * 2) + i * 1.7)) * ig.vent[i] * add);
  }
  g.globalAlpha = 1;
  drawBeaconBeams(g, game, level, ig, add);
  const ignite = 0.55 + 0.45 * ig.cracks + 0.4 * flare;
  const b = game.boss;
  if (!b) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  if (flare > 0.01) {
    // Intro beat: the furnace flares and floods the room with light around stage age ~0.5 s.
    glow(g, bx, by + 40, 380, '#ff9838', 0.55 * flare * add);
    glow(g, bx, by + 10, 170, '#ffd08a', 0.42 * flare * add);
  }
  if (b.hp > 0) {
    const phase = bossPhase(b);
    glow(g, bx, by + 14, 160 + phase * 22, '#ff7a26', (0.2 + phase * 0.08 + 0.04 * Math.sin(t * 7)) * ignite * add);
  } else if (game.clearAge >= 0) {
    // The wreck's dying furnace keeps a low, flickering ember pool.
    const k = game.clearAge;
    const ember = k < 0.95 ? 0.4 : 0.22 + 0.4 * clamp01(1 - (k - 0.95) / 1.4);
    glow(g, bx, by + 18, 150, '#ff7a26', ember * (0.85 + 0.15 * Math.sin(t * 13)) * add);
    if (k >= FINAL_BURST) {
      // Warm wash after the final burst: the whole room flares and then settles over ~1.5 s.
      const u = (k - FINAL_BURST) / 1.5;
      if (u < 1) {
        const w = (1 - u) ** 1.6 * clamp01((k - FINAL_BURST) / 0.06) * add;
        const grad = g.createRadialGradient(bx, by, 0, bx, by, 620);
        grad.addColorStop(0, `rgba(255,214,150,${Math.min(1, 0.5 * w)})`);
        grad.addColorStop(0.3, `rgba(255,170,90,${Math.min(1, 0.3 * w)})`);
        grad.addColorStop(0.7, `rgba(255,120,50,${Math.min(1, 0.17 * w)})`);
        grad.addColorStop(1, `rgba(220,80,30,${Math.min(1, 0.1 * w)})`);
        g.fillStyle = grad;
        g.fillRect(-20, -20, ARENA_W + 40, ARENA_H + 40);
      }
    }
  }
}

/** Each ticking bomb warms the floor around it; a bomb about to blow throws a hot, flickering pool. */
function drawBombLight(g: Ctx, game: Game, add: number) {
  for (const bomb of game.bombs) {
    if (!Number.isFinite(bomb.fuse)) continue;
    const p = game.bombPosition(bomb);
    const urgent = bomb.chained || bomb.fuse < 0.55;
    glow(g, p.x, p.y + 4, urgent ? 56 : 30, urgent ? '#ff5a3a' : '#ffb060', (urgent ? 0.26 + 0.12 * Math.sin(game.time * 30) : 0.1) * add);
  }
}

/**
 * Pass B, after the flames and before the actors: each blast's own hot bloom at its origin (staggered
 * by detonation age) and the white-hot flash of a fresh detonation. Characters are drawn after it, so
 * anyone standing in the blast stays crisp instead of washing out.
 */
export function drawFlameBloom(ctx: Ctx, game: Game) {
  if (game.flames.length === 0) return;
  ctx.save();
  // Bloom lights the burning floor only; it never washes over a block beside the fire.
  ctx.clip(fireRegion(game));
  ctx.globalCompositeOperation = 'lighter';
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a);
    const fresh = Math.exp(-a / 0.07);
    const flick = 0.85 + 0.15 * Math.sin(game.time * (21 + (flame.id % 5) * 4) + flame.id * 2.7);
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    glow(ctx, ox, oy - 5, 24 + 12 * fresh, '#ffb04a', (0.13 + 0.24 * fresh) * life * flick);
  }
  ctx.globalCompositeOperation = 'source-over';
  // White-hot origin flash: a searing disc that blooms out and burns off in ~0.08 s.
  for (const flame of game.flames) {
    const a = flame.age;
    if (a >= 0.085) continue;
    const k = a / 0.085;
    const o = flame.cells[0];
    const x = (o.col + 0.5) * T, y = (o.row + 0.5) * T - 4;
    blob(ctx, x, y, 26 + 16 * k, '#fffdf2', 0.9 * (1 - k) ** 0.8, 'glow');
    blob(ctx, x, y, 9 + 8 * k, '#ffffff', (1 - k) ** 0.6, 'core');
  }
  ctx.restore();
}

/** Pass C, after the actors: embers, pickup glints, furnace air and the player's lens light. */
export function drawLighting(ctx: Ctx, game: Game, _theme: Theme, alpha: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // Embers rising from recent blasts.
  for (const m of memory.flames.values()) {
    const age = game.time - m.born;
    if (age < 0.2) continue;
    const la = age - 0.2;
    for (let c = 0; c < m.cells.length; c++) {
      const cell = m.cells[c];
      for (let e = 0; e < 2; e++) {
        const h = hash(m.id, c * 3 + e, 21), h2 = hash(m.id, c * 3 + e, 22);
        const life = 0.7 + h * 0.8;
        if (la > life) continue;
        const k = la / life;
        const x = (cell.col + 0.5) * T + (h - 0.5) * 36 + Math.sin(la * 6 + h * 9) * 5;
        const y = (cell.row + 0.5) * T + (h2 - 0.5) * 30 - la * (34 + h2 * 30);
        const flick = 0.6 + 0.4 * Math.sin(game.time * 31 + h * 40);
        ctx.globalAlpha = (1 - k) * flick;
        ctx.fillStyle = h > 0.6 ? '#ffe39a' : '#ff9a3c';
        ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
    }
  }
  // Sparks spat up out of every blast (origin and lanes) that arc over and fall back under gravity,
  // streaking along their path.
  ctx.lineCap = 'round';
  for (const m of memory.flames.values()) {
    const age = game.time - m.born;
    if (age <= 0 || age > 1.0) continue;
    const n = 8 + Math.min(12, m.cells.length * 2);
    for (let i = 0; i < n; i++) {
      const h = hash(m.id, i, 41), h2 = hash(m.id, i, 42), h3 = hash(m.id, i, 43);
      const life = 0.45 + h2 * 0.5;
      const la = age - h3 * 0.05;
      if (la <= 0 || la > life) continue;
      const c = m.cells[i % m.cells.length];
      const x0 = (c.col + 0.5) * T + (h - 0.5) * 22, y0 = (c.row + 0.5) * T - 6;
      const vx = (h - 0.5) * 320, vy = -(160 + h2 * 240), grav = 780;
      const x = x0 + vx * la, y = y0 + vy * la + 0.5 * grav * la * la;
      const pt = Math.max(0, la - 0.035);
      const px = x0 + vx * pt, py = y0 + vy * pt + 0.5 * grav * pt * pt;
      if (x < T + 3 || x > ARENA_W - T - 3 || y < T + 3 || y > ARENA_H - T - 3) continue;
      ctx.globalAlpha = (1 - la / life) * (0.75 + 0.25 * Math.sin(game.time * 37 + i));
      ctx.strokeStyle = h3 > 0.5 ? '#ffe39a' : '#ffa040';
      ctx.lineWidth = 1.3 + h * 1.2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
  for (const pickup of game.pickups) {
    if (!pickup.visible) continue;
    glow(ctx, (pickup.col + 0.5) * T, (pickup.row + 0.5) * T, 34, PICKUP_COLORS[pickup.kind], 0.14 + 0.06 * Math.sin(game.time * 3));
  }
  if (game.stage === 2) {
    // Furnace embers drifting up through the room; the air thickens with them as the fight escalates.
    const heat = heatLevel(game), level = escalation(game);
    const n = 30 + Math.round(34 * level);
    for (let i = 0; i < n; i++) {
      const h = hash(i, 7, 70), h2 = hash(i, 8, 70), h3 = hash(i, 9, 70);
      const speed = 22 + h2 * 40 + heat * 16 + level * 18;
      const span = ARENA_H + 40;
      const y = ARENA_H + 10 - ((game.time * speed + h3 * span) % span);
      const x = T + h * (ARENA_W - 2 * T) + Math.sin(game.time * (0.8 + h2) + i) * 14;
      const fl = 0.5 + 0.5 * Math.sin(game.time * (7 + h * 9) + i);
      ctx.globalAlpha = (0.35 + 0.55 * fl) * clamp01((ARENA_H - y) / 80 + 0.2);
      ctx.fillStyle = h3 > 0.7 ? '#ffe7a3' : '#ffab4a';
      const s = 1.4 + h2 * 1.6;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    // Ember rain: sparks pouring out of the furnace windows and falling in arcs across the room,
    // streaking as they fall (a trickle in phase 2, a downpour in phase 3).
    const fall = Math.round(54 * level * level);
    const pos = (m: typeof MOUTHS[number], h: number, h2: number, u: number) => ({
      x: m.x + (h - 0.5) * m.w * 1.2 + (h2 - 0.5) * 220 * u,
      y: 34 + u * u * (240 + 300 * h),
    });
    ctx.lineCap = 'round';
    for (let i = 0; i < fall; i++) {
      const h = hash(i, 11, 71), h2 = hash(i, 12, 71), h3 = hash(i, 13, 71);
      const m = MOUTHS[i % MOUTHS.length];
      const life = 1.5 + h2 * 1.3;
      const u = ((game.time + h3 * life) % life) / life;
      const a = pos(m, h, h2, u), b = pos(m, h, h2, Math.max(0, u - 0.035));
      if (a.y > ARENA_H - T - 4) continue;
      const fl = 0.6 + 0.4 * Math.sin(game.time * (11 + h * 7) + i);
      const k = (1 - u * u) * fl * Math.min(1, level * 1.2);
      ctx.strokeStyle = h3 > 0.55 ? '#ffd88a' : '#ffa040';
      ctx.globalAlpha = k * 0.45;
      ctx.lineWidth = 2.6 + h2 * 1.4;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(a.x, a.y); ctx.stroke();
      ctx.globalAlpha = k;
      ctx.fillStyle = '#ffe9b4';
      const s = 1.8 + h2 * 1.6;
      ctx.fillRect(a.x - s / 2, a.y - s / 2, s, s);
    }
    // The windows glow where the embers spill over their sills.
    if (level > 0.01) for (const m of MOUTHS) glow(ctx, m.x, 40, m.w * 0.9, '#ffb050', 0.22 * level * (0.8 + 0.2 * Math.sin(game.time * 9 + m.x)));
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
    drawHeatShimmer(ctx, game.time, heat, level);
    const b = game.boss;
    if (b) {
      const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
      if (b.hp > 0) {
        const phase = bossPhase(b);
        glow(ctx, bx, by + 4, 64 + phase * 10, '#ff8a3a', 0.14 + phase * 0.05 + 0.04 * Math.sin(game.time * 12));
      } else if (game.clearAge >= 0) {
        // Overpressure glow builds through the death sequence, then dies with the last burst.
        const k = game.clearAge;
        const build = k < FINAL_BURST ? clamp01(k / 0.9) : clamp01(1 - (k - FINAL_BURST) / 0.45) ** 2;
        glow(ctx, bx, by, 90 + build * 120, '#ffb45a', 0.1 + 0.55 * build);
        if (k >= FINAL_BURST) drawWreckCore(ctx, game, bx, by, k - FINAL_BURST);
      }
    }
  }
  if (!game.dead) {
    const p = game.player;
    const px = lerp(p.previousX, p.x, alpha), py = lerp(p.previousY, p.y, alpha);
    glow(ctx, px, py - 26, 22, '#7fe6ff', 0.14);
    if (game.protection > 0) glow(ctx, px, py - 8, 36, P.shield, 0.16);
  }
  ctx.restore();
}

/**
 * The wreck's hot heart after the final burst: a white-hot core remnant pulsing in the gutted furnace,
 * an orange bloom round it and embers spitting up out of the wreck, cooling over a few seconds.
 * Additive (called inside drawLighting's 'lighter' pass, after the actors).
 */
function drawWreckCore(ctx: Ctx, game: Game, bx: number, by: number, since: number) {
  const cool = clamp01(1 - since / 3.2);
  if (cool <= 0) return;
  const t = game.time;
  const beat = 0.82 + 0.18 * Math.sin(t * 9) * Math.sin(t * 4.3 + 1);
  const cx = bx, cy = by + 10;
  glow(ctx, cx, cy, 78, '#ff7a2a', 0.42 * cool * beat);
  glow(ctx, cx, cy, 34, '#ffc46a', 0.7 * cool * beat);
  blob(ctx, cx, cy, 11 + 3 * beat, '#fff6dc', 0.85 * cool, 'core');
  // Hot chunks glowing in the wreck.
  for (let i = 0; i < 7; i++) {
    const a = hash(i, 3, 91) * TAU, r = 14 + hash(i, 4, 91) * 30;
    const fl = 0.6 + 0.4 * Math.sin(t * (7 + i) + i * 2.3);
    glow(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6 + 4, 9 + hash(i, 5, 91) * 6, '#ffb050', 0.55 * cool * fl);
  }
  // Embers spitting up out of the wreck.
  for (let i = 0; i < 26; i++) {
    const h = hash(i, 6, 91), h2 = hash(i, 7, 91), life = 0.6 + h2 * 0.7;
    const u = ((since + h * life) % life) / life;
    const x = cx + (h - 0.5) * 60 + Math.sin(u * 6 + i) * 6 + (h2 - 0.5) * 40 * u;
    const y = cy - 4 - u * (50 + h2 * 60);
    ctx.globalAlpha = (1 - u) * cool * (0.6 + 0.4 * Math.sin(t * 29 + i));
    ctx.fillStyle = h > 0.55 ? '#ffe7a3' : '#ff9a3c';
    const s = 1.6 + h2 * 1.6;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Heat shimmer: faint wavering columns of hot air over the vents and the lava moat. */
function drawHeatShimmer(ctx: Ctx, time: number, heat: number, level: number) {
  const sources: [number, number, number][] = [];
  for (const [vx, vy] of VENTS) sources.push([(vx + 0.5) * T - 9, (vy + 0.5) * T + 10, 46 + 30 * level], [(vx + 0.5) * T + 9, (vy + 0.5) * T + 10, 40 + 30 * level]);
  for (let i = 0; i < 9; i++) sources.push([T + 30 + i * 72 + hash(i, 1, 9) * 20, ARENA_H - 30, 34 + hash(i, 2, 9) * 16 + 30 * level]);
  if (level > 0.01) for (const m of MOUTHS) sources.push([m.x - m.w * 0.25, 70, 40 + 20 * level], [m.x + m.w * 0.25, 74, 36 + 20 * level]);
  ctx.strokeStyle = '#ffb060';
  ctx.lineWidth = 8 + 4 * level;
  ctx.lineCap = 'round';
  for (let i = 0; i < sources.length; i++) {
    const [x0, y0, h] = sources[i];
    const phase = (time * 0.9 + hash(i, 3, 9)) % 1;
    ctx.globalAlpha = (0.02 + 0.025 * heat + 0.06 * level) * Math.sin(phase * Math.PI);
    ctx.beginPath();
    for (let k = 0; k <= 8; k++) {
      const y = y0 - phase * 10 - (k / 8) * h;
      const x = x0 + Math.sin(y * 0.16 + time * 5 + i) * (2 + k * 0.4);
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt';
}

// =============================================================================================
// Boss death: arena-wide light wash and the wreck venting steam
// =============================================================================================

const FINAL_BURST = BOSS_BURSTS[BOSS_BURSTS.length - 1][0];

/** Jets of steam venting from the wreck through the victory beat (clearAge ~1.0 -> 3.2). */
const WRECK_VENTS: [number, number, number, number][] = [
  // dx, dy, lean (px/s sideways), rate
  [-22, -34, -14, 1.3], [24, -30, 16, 1.15], [0, 6, 4, 0.9], [-34, 8, -22, 1.05], [36, 10, 20, 0.95],
];
export function drawAftermath(ctx: Ctx, game: Game, alpha: number) {
  const b = game.boss;
  if (!b || b.hp > 0 || game.clearAge < 0.9) return;
  const k = game.clearAge;
  const env = clamp01((k - 0.9) / 0.3) * clamp01((3.4 - k) / 0.8);
  if (env <= 0) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  const steam = sprite(P.steam, 'puff'), grey = sprite('#aab6ba', 'puff');
  for (let v = 0; v < WRECK_VENTS.length; v++) {
    const [dx, dy, lean, rate] = WRECK_VENTS[v];
    // Each vent sputters: pressure surges on its own rhythm.
    const surge = 0.6 + 0.4 * Math.sin(k * (5 + v) + v * 1.7);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const u = (k * rate + i / n + hash(v, i, 5) * 0.08) % 1;
      const born = k - u / rate;
      if (born < 0.95) continue;
      const x = bx + dx + lean * u * 1.4 + Math.sin(u * 5 + v + i) * 5 * u;
      const y = by + dy - u * (62 + 18 * hash(v, i, 6));
      const r = 5 + u * 18;
      const a = env * surge * (1 - u) ** 1.4 * clamp01(u / 0.08) * 0.26;
      ctx.globalAlpha = a;
      ctx.drawImage(i % 3 ? steam : grey, x - r, y - r, r * 2, r * 2);
    }
  }
  ctx.globalAlpha = 1;
}

let vignetteCache: { ctx: Ctx; stage: number; gradient: CanvasGradient } | null = null;
export function drawVignette(ctx: Ctx, game: Game) {
  if (!vignetteCache || vignetteCache.ctx !== ctx || vignetteCache.stage !== game.stage) {
    const two = game.stage === 2;
    const g = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2 - (two ? 40 : 0), two ? 170 : 230, ARENA_W / 2, ARENA_H / 2, two ? 500 : 540);
    g.addColorStop(0, 'rgba(5,10,16,0)');
    g.addColorStop(1, two ? 'rgba(22,4,2,0.5)' : 'rgba(2,8,14,0.5)');
    vignetteCache = { ctx, stage: game.stage, gradient: g };
  }
  ctx.fillStyle = vignetteCache.gradient;
  ctx.fillRect(-10, -10, ARENA_W + 20, ARENA_H + 20);
}
