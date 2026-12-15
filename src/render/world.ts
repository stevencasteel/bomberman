import {
  CONFIG as C, PALETTE as P, OWNER_COLORS, STAGING, type Theme,
} from '../config';
import type { Game, Flame } from '../game';
import { footprint } from '../rivals';
import { BOSS_BURSTS } from '../boss';
import {
  type Ctx, TAU, T, ARENA_W, ARENA_H, box, disc, glow, blob, clamp01, lerp, hash, makeCanvas, sprite, beginLight, endLight, clipPlayfield,
} from './draw';
import { PICKUP_COLORS, bossPhase } from './actors';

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
  if (game.epoch !== memory.epoch || game.stage !== memory.stage || game.time < memory.lastTime - 1e-6) {
    memory.flames.clear();
    memory.scorch.clear();
    memory.burns.clear();
    memory.epoch = game.epoch;
    memory.stage = game.stage;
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
  moltenDim: '#5a4430',
  pillarTop: '#3d3033', pillarLight: '#634c49', pillarFace: '#271d20', pillarDark: '#130d0f', pillarTrim: '#b8642f',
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
  let s = `${game.stage}:`;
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
  if (two) paintFurnaceFloor(g); else paintWorksFloor(g);
  if (two) paintFurnaceFrame(g); else paintWorksFrame(g);
  // Interior pillars + their soft contact shadows.
  for (let y = 1; y < C.rows - 1; y++) {
    for (let x = 1; x < C.columns - 1; x++) {
      if (game.board[y][x] !== 'hard') continue;
      shadowBelow(g, x, y);
    }
  }
  for (let y = 1; y < C.rows - 1; y++) {
    for (let x = 1; x < C.columns - 1; x++) {
      if (game.board[y][x] !== 'hard') continue;
      paintPillar(g, x, y, two);
    }
  }
}

function shadowBelow(g: Ctx, x: number, y: number) {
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

function paintWorksFloor(g: Ctx) {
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
  g.fillText('B-01', 7.5 * T, 6.5 * T + 6);
  g.globalAlpha = 1;
  // Cool work-light pools baked into the deck.
  g.globalCompositeOperation = 'lighter';
  for (const [lx, ly] of [[3.5, 3.5], [11.5, 3.5], [7.5, 6.5], [3.5, 9.5], [11.5, 9.5]]) blob(g, lx * T, ly * T, 150, '#1d4a55', 0.32);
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
  const px = x * T, py = y * T, pal = two ? S2 : S1;
  const v = hash(x, y, 31);
  // Silhouette outline, face, top.
  box(g, px + 1, py + 1, 46, 47, '#06090c', 8);
  box(g, px + 2, py + 29, 44, 17, pal.pillarFace, [0, 0, 6, 6]);
  box(g, px + 2, py + 42, 44, 4, pal.pillarDark, [0, 0, 6, 6]);
  box(g, px + 2, py + 2, 44, 30, pal.pillarTop, 6);
  box(g, px + 4, py + 3, 40, 3, pal.pillarLight, 2);
  box(g, px + 2, py + 30, 44, 1.5, pal.pillarDark);
  if (!two) {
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
  } else {
    // Cast-iron furnace pillar: heavy cap, riveted band, glowing slot on the face.
    box(g, px + 6, py + 7, 36, 20, '#2f2427', 4);
    box(g, px + 6, py + 7, 36, 2, pal.pillarLight, 1);
    g.strokeStyle = '#1a1214'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(px + 13 + v * 6, py + 10); g.lineTo(px + 20, py + 18); g.lineTo(px + 17 + v * 8, py + 25); g.stroke();
    for (const [rx, ry] of [[6, 6], [42, 6], [6, 27], [42, 27]]) {
      disc(g, px + rx, py + ry + 0.8, 2.1, '#0d0809');
      disc(g, px + rx, py + ry, 1.7, S2.rivet);
    }
    box(g, px + 8, py + 35, 32, 6, '#0d0809', 2);
    box(g, px + 10, py + 36.5, 28, 3, S2.moltenDim, 1);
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

function strokePolys(g: Ctx, polys: number[][], width: number, color: string) {
  g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  for (const p of polys) { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); }
  g.stroke();
}

const VENTS = [[4, 2], [10, 2], [4, 10], [10, 10]] as const;
const MOUTHS = [{ x: 168, w: 44 }, { x: 360, w: 84 }, { x: 552, w: 44 }] as const;

function paintFurnaceFloor(g: Ctx) {
  // Charred cracks with a dim molten bed (the bright line lives in the animated molten layer).
  const { polys } = furnaceCracks();
  strokePolys(g, polys, 3.4, '#0d0708');
  strokePolys(g, polys, 1.5, '#33261f');
  // Furnace vents: flush floor grates. A bevelled frame level with the plates, a recessed well.
  for (const [vx, vy] of VENTS) {
    const px = vx * T, py = vy * T;
    box(g, px + 5, py + 7, 38, 34, '#100a0b', 5);
    box(g, px + 6, py + 8, 36, 32, '#35282a', 4);
    box(g, px + 7, py + 8.5, 34, 1.5, '#55423e', 1);
    box(g, px + 9, py + 11, 30, 26, '#080506', 3);
    box(g, px + 9, py + 11, 30, 3, '#000000', [3, 3, 0, 0]);
    for (const [sx, sy] of [[8.5, 10.5], [39.5, 10.5], [8.5, 37.5], [39.5, 37.5]]) disc(g, px + sx, py + sy, 1.3, '#5f4a44');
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
    box(g, x * T + 10, y * T + 36.5, 28, 3, '#7a6448', 1);
    blob(g, x * T + 24, y * T + 38, 16, '#806a4c', 0.05);
  }
}

function paintCrates(g: Ctx, game: Game) {
  const two = game.stage === 2;
  for (let y = 0; y < C.rows; y++) for (let x = 0; x < C.columns; x++) if (game.board[y][x] === 'soft') {
    g.fillStyle = 'rgba(3,7,10,0.4)';
    g.fillRect(x * T + 4, (y + 1) * T, T - 6, 7);
  }
  for (let y = 0; y < C.rows; y++) for (let x = 0; x < C.columns; x++) if (game.board[y][x] === 'soft') paintCrate(g, x * T, y * T, two, hash(x, y, 77));
}

function paintCrate(g: Ctx, px: number, py: number, two: boolean, v: number) {
  // Furnace crates are scorched-pale ash timber so they stand off the dark brown deck.
  const top = two ? '#c58a5c' : '#b57c4c', topLight = two ? '#f3c894' : '#dca570', face = two ? '#7a4734' : '#7d4f34';
  const brace = two ? '#f6d2a0' : '#e7c08f', band = two ? '#3a3133' : '#3d4448', outline = '#0c0706';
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
  if (two) {
    // Light rim around the top face.
    g.strokeStyle = 'rgba(255,222,180,0.55)'; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect(px + 3.6, py + 3.6, 40.8, 27.8, 5.5); g.stroke();
    if (v < 0.5) { g.globalAlpha = 0.35; disc(g, px + 30, py + 38, 5, '#1a0c08'); g.globalAlpha = 1; }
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

/** Amber warning beacons: two on the top wall between the fireboxes and one on each corner boss. */
const BEACONS = [[264, 21], [456, 21], [24, 24], [ARENA_W - 24, 24], [24, ARENA_H - 24], [ARENA_W - 24, ARENA_H - 24]] as const;
const BEACON = '#ffb43c';
function beaconAngle(t: number, level: number, i: number) {
  // Spin speeds up with the phase; neighbours turn the other way.
  return (i % 2 ? -1 : 1) * t * (1.2 + 3.4 * level) + i * 1.3;
}

function drawFurnaceLive(ctx: Ctx, game: Game) {
  const t = game.time, heat = heatLevel(game), level = escalation(game), flare = introFlare(game);
  const intro = clamp01((game.time - game.stageStartedAt) / STAGING.bossIntro);
  const ignite = Math.min(1.25, (game.boss ? 0.35 + 0.65 * intro : 1) + 0.6 * flare);
  // Fireboxes in the top wall: taller, hotter flames as the fight escalates.
  for (let i = 0; i < MOUTHS.length; i++) {
    const m = MOUTHS[i], x0 = m.x - m.w / 2;
    const flick = 0.75 + 0.25 * Math.sin(t * (9 + 7 * level) + i * 2.1) * Math.sin(t * 5.3 + i);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x0, 3, m.w, 31, [m.w / 2, m.w / 2, 3, 3]); ctx.clip();
    box(ctx, x0, 3, m.w, 31, '#3a0d05');
    ctx.globalAlpha = Math.min(1, ignite);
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
  // Floor vents: a dim breath deep in the well that brightens to amber as the fight escalates.
  for (let i = 0; i < VENTS.length; i++) {
    const [vx, vy] = VENTS[i];
    const px = vx * T, py = vy * T;
    const pulse = (0.55 + 0.45 * Math.sin(t * (2 + heat * 2) + i * 1.7)) * Math.min(1, ignite);
    ctx.globalAlpha = 0.25 + 0.3 * pulse + 0.25 * level;
    box(ctx, px + 11, py + 21, 26, 15, level > 0.25 ? '#6a4a22' : '#3e3024', 4);
    box(ctx, px + 15, py + 27, 18, 8, level > 0.25 ? '#a8782e' : '#5a4632', 3);
    ctx.globalAlpha = 1;
    for (let n = 0; n < 5; n++) {
      box(ctx, px + 11 + n * 6, py + 11, 2.8, 26, '#2a1f20', 1);
      box(ctx, px + 11 + n * 6, py + 11, 2.8, 1.2, '#4f3d3a');
    }
    box(ctx, px + 9, py + 23, 30, 2.4, '#2a1f20', 1);
  }
  drawVentSteam(ctx, game, level);
  drawBeacons(ctx, game, level);
}

/**
 * Steam jets from the floor vents: absent in phase 1, sputtering surges in phase 2, tall continuous
 * jets in phase 3. Drawn with the floor, so every telegraph and actor stays on top of it.
 */
function drawVentSteam(ctx: Ctx, game: Game, level: number) {
  if (level <= 0.01) return;
  const t = game.time;
  for (let v = 0; v < VENTS.length; v++) {
    const [vx, vy] = VENTS[v];
    const cx = (vx + 0.5) * T, cy = (vy + 0.5) * T + 4;
    // Surge envelope: on/off in phase 2, near-constant pressure in phase 3.
    const cycle = (t * (0.45 + 0.35 * level) + v * 0.37) % 1;
    const surge = level >= 0.99 ? 0.75 + 0.25 * Math.sin(t * 7 + v) : clamp01(Math.sin(cycle * Math.PI) * 1.6 - 0.35);
    const env = surge * level;
    if (env <= 0.01) continue;
    const n = 8, rise = 46 + 40 * level;
    for (let i = 0; i < n; i++) {
      const u = (t * (1.1 + 0.5 * level) + i / n + hash(v, i, 7) * 0.06) % 1;
      const x = cx + Math.sin(u * 5 + v + i) * 4 * u + (hash(v, i, 8) - 0.5) * 8 * u;
      const y = cy - u * rise;
      const r = 5 + u * (12 + 10 * level);
      // Layered vector puffs (a sprite pass here stalls software rasterizers in the busiest scenes).
      const a = env * (1 - u) ** 1.3 * clamp01(u / 0.08);
      ctx.globalAlpha = a * 0.22;
      disc(ctx, x, y, r, P.steam);
      ctx.globalAlpha = a * 0.3;
      disc(ctx, x - r * 0.12, y - r * 0.15, r * 0.62, '#f4f8f9');
    }
  }
  ctx.globalAlpha = 1;
}

/** Beacon light: each beacon sweeps a soft amber beam over the walls and the arena's edge. */
function drawBeaconBeams(ctx: Ctx, game: Game, level: number) {
  if (level <= 0.01) return;
  const t = game.time;
  for (let i = 0; i < BEACONS.length; i++) {
    const [x, y] = BEACONS[i];
    const a = beaconAngle(t, level, i);
    const len = 120 + 70 * level, half = 0.3;
    const g = ctx.createRadialGradient(x, y, 4, x, y, len);
    g.addColorStop(0, `rgba(255,190,90,${0.3 * level})`);
    g.addColorStop(0.5, `rgba(255,160,60,${0.12 * level})`);
    g.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, len, a - half, a + half);
    ctx.closePath();
    ctx.fill();
    glow(ctx, x, y, 26 + 10 * level, BEACON, (0.2 + 0.35 * level) * (0.7 + 0.3 * Math.sin(a)));
  }
}

/** Beacon domes: a lit amber glass with a turning reflector; brighter and faster with each phase. */
function drawBeacons(ctx: Ctx, game: Game, level: number) {
  const t = game.time;
  const on = 0.25 + 0.75 * level;
  for (let i = 0; i < BEACONS.length; i++) {
    const [x, y] = BEACONS[i];
    const a = beaconAngle(t, level, i);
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

/** Charred streak along +x: solid soot near the origin, ragged edges, tapering past the last cell. */
const streakSprites: HTMLCanvasElement[] = [];
function streakSprite(i: number): HTMLCanvasElement {
  if (!streakSprites[i]) {
    const s = makeCanvas(160, 64), g = s.getContext('2d')!;
    for (let k = 0; k < 30; k++) {
      const x = 6 + k * 5.2;
      const taper = x > 120 ? 1 - (x - 120) / 44 : 1;
      const r = (17 + hash(i, k, 6) * 8) * (0.45 + 0.55 * taper);
      const y = 32 + (hash(i, k, 7) - 0.5) * 7;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(6,4,4,0.34)');
      grad.addColorStop(0.55, 'rgba(6,4,4,0.22)');
      grad.addColorStop(1, 'rgba(6,4,4,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Char flecks and a few blown-out splinters of soot along the edges.
    g.fillStyle = 'rgba(4,3,3,0.55)';
    for (let k = 0; k < 26; k++) {
      const x = 8 + hash(i, k, 8) * 140, side = hash(i, k, 9) < 0.5 ? -1 : 1;
      const y = 32 + side * (12 + hash(i, k, 10) * 12);
      g.beginPath(); g.ellipse(x, y, 1.4 + hash(i, k, 11) * 2.4, 1 + hash(i, k, 12) * 1.4, hash(i, k, 13) * 3, 0, TAU); g.fill();
    }
    streakSprites[i] = s;
  }
  return streakSprites[i];
}

/** Blast star at a bomb's origin: a dense soot disc with spokes thrown outward. */
const starSprites: HTMLCanvasElement[] = [];
function starSprite(i: number): HTMLCanvasElement {
  if (!starSprites[i]) {
    const s = makeCanvas(96, 96), g = s.getContext('2d')!;
    const grad = g.createRadialGradient(48, 48, 0, 48, 48, 34);
    grad.addColorStop(0, 'rgba(5,3,3,0.78)');
    grad.addColorStop(0.5, 'rgba(5,3,3,0.55)');
    grad.addColorStop(1, 'rgba(5,3,3,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    g.fillStyle = 'rgba(5,3,3,0.42)';
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * TAU + hash(i, k, 14) * 0.4, len = 30 + hash(i, k, 15) * 16, w = 0.12 + hash(i, k, 16) * 0.1;
      g.beginPath();
      g.moveTo(48 + Math.cos(a - w) * 12, 48 + Math.sin(a - w) * 12);
      g.lineTo(48 + Math.cos(a) * len, 48 + Math.sin(a) * len);
      g.lineTo(48 + Math.cos(a + w) * 12, 48 + Math.sin(a + w) * 12);
      g.closePath(); g.fill();
    }
    starSprites[i] = s;
  }
  return starSprites[i];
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
    const k = age < 1.4 ? 1 : lerp(1, 0.62, clamp01((age - 1.4) / 3));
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
// Blast footprints: every live bomb paints its fire footprint from placement, all in ONE threat hue.
//   calm (fuse > 1.0 s): solid wash + bright outline + inner glow · armed (< 1.0 s): marching hatch,
//   pulsing · imminent (< 0.7 s or chained): intense hatch, white-hot rim · remote: dashed outline.
// Owner identity is only a small corner tick on the bomb's own cell, never the fill.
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

/** Urgency ramps shared by the per-bomb footprints and the lethal-union outline. */
function bombUrgency(bomb: Game['bombs'][number]) {
  const remote = !Number.isFinite(bomb.fuse);
  // 0 while calm, ramps to 1 as the fuse crosses 1.0 s -> 0.75 s; `hot` ramps 0.7 s -> 0.55 s.
  const armed = bomb.chained ? 1 : remote ? 0 : clamp01((1.0 - bomb.fuse) / 0.25);
  const hot = bomb.chained ? 1 : remote ? 0 : clamp01((0.7 - bomb.fuse) / 0.15);
  return { remote, armed, hot };
}

export function drawDangerPreview(ctx: Ctx, game: Game) {
  if (game.bombs.length === 0) return;
  const pattern = hatchPattern(ctx);
  // Calm footprints first, the most imminent last so it always reads on top.
  const urgency = (fuse: number, chained?: boolean) => (chained ? -1 : Number.isFinite(fuse) ? fuse : 99);
  const list = game.bombs.slice().sort((a, b) => urgency(b.fuse, b.chained) - urgency(a.fuse, a.chained));
  ctx.lineCap = 'square';
  for (const bomb of list) {
    const cells = footprint(game.board, game.bombs, { col: bomb.col, row: bomb.row }, bomb.range, bomb.id);
    const keys = new Set(cells.map(c => c.col * 64 + c.row));
    const { remote, armed, hot } = bombUrgency(bomb);
    const pulse = 0.5 + 0.5 * Math.sin(game.time * (5 + 12 * armed + 16 * hot) + bomb.id);
    const appear = bomb.placedAt !== undefined ? clamp01((game.time - bomb.placedAt) / 0.18 + 0.35) : 1;

    // Wash: one red-magenta for every owner, strong enough to read on the darkest plates.
    ctx.beginPath();
    for (const c of cells) ctx.rect(c.col * T + 2, c.row * T + 2, T - 4, T - 4);
    ctx.fillStyle = DANGER;
    ctx.globalAlpha = appear * (remote ? 0.16 : 0.2 + 0.06 * pulse * (1 - armed) + armed * (0.06 + 0.08 * pulse) + hot * (0.06 + 0.08 * pulse));
    ctx.fill();
    // Marching hatch once armed.
    if (armed > 0.01) {
      const shift = (game.time * (26 + 30 * hot)) % 16;
      pattern.setTransform(new DOMMatrix([1, 0, 0, 1, shift, 0]));
      ctx.fillStyle = pattern;
      ctx.globalAlpha = appear * armed * (0.42 + 0.2 * pulse + hot * (0.22 + 0.12 * pulse));
      ctx.fill();
    }
    // Inner glow band hugging the outline (calm footprints read as a lit zone, not a dim smear).
    outline(ctx, cells, keys, 6);
    ctx.strokeStyle = DANGER;
    ctx.lineWidth = 7;
    ctx.globalAlpha = appear * (0.2 + 0.1 * pulse);
    ctx.stroke();
    // Merged outline: dark under-stroke, then a bright rim.
    outline(ctx, cells, keys, 2);
    if (remote) ctx.setLineDash([7, 5]);
    ctx.globalAlpha = appear * 0.85;
    ctx.strokeStyle = '#22050d';
    ctx.lineWidth = 4 + 1.5 * armed;
    ctx.stroke();
    ctx.strokeStyle = hot > 0.5 ? (pulse > 0.5 ? '#ffffff' : DANGER_HOT) : armed > 0.5 ? (pulse > 0.55 ? '#ffd0d8' : DANGER_HOT) : DANGER_RIM;
    ctx.lineWidth = 2 + 0.8 * armed + 0.6 * hot;
    ctx.globalAlpha = appear;
    ctx.stroke();
    ctx.setLineDash([]);
    // Owner tick: small corner brackets on the bomb's own cell only.
    const owner = OWNER_COLORS[bomb.owner] ?? DANGER_HOT;
    const x0 = bomb.col * T + 5, y0 = bomb.row * T + 5, x1 = (bomb.col + 1) * T - 5, y1 = (bomb.row + 1) * T - 5, k = 7;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + k); ctx.lineTo(x0, y0); ctx.lineTo(x0 + k, y0);
    ctx.moveTo(x1 - k, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + k);
    ctx.moveTo(x1, y1 - k); ctx.lineTo(x1, y1); ctx.lineTo(x1 - k, y1);
    ctx.moveTo(x0 + k, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - k);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0a0406';
    ctx.lineWidth = 3.6;
    ctx.globalAlpha = appear * 0.8;
    ctx.stroke();
    ctx.strokeStyle = owner;
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = appear;
    ctx.stroke();
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
  }
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
}

/**
 * Lethal-union outline, drawn after the boss floor warnings: one merged contour around every tile
 * a live bomb will burn, so a lane still reads where it crosses the King's hazard-yellow lanes.
 */
export function drawLethalOutline(ctx: Ctx, game: Game) {
  if (game.bombs.length === 0) return;
  const cells: Cell[] = [];
  const keys = new Set<number>();
  let armed = 0, hot = 0;
  for (const bomb of game.bombs) {
    const u = bombUrgency(bomb);
    armed = Math.max(armed, u.armed); hot = Math.max(hot, u.hot);
    for (const c of footprint(game.board, game.bombs, { col: bomb.col, row: bomb.row }, bomb.range, bomb.id)) {
      const k = c.col * 64 + c.row;
      if (keys.has(k)) continue;
      keys.add(k);
      cells.push(c);
    }
  }
  const pulse = 0.5 + 0.5 * Math.sin(game.time * (5 + 12 * armed + 16 * hot));
  ctx.lineCap = 'square';
  outline(ctx, cells, keys, 2);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = '#22050d';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = hot > 0.5 && pulse > 0.5 ? '#ffd0d8' : DANGER_RIM;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.lineCap = 'butt';
}

// =============================================================================================
// Flames: layered, licking, white-hot core; fireball at the origin; cools to embers and smoke
// =============================================================================================

/**
 * Soot rim (dark contour scorched onto the floor), red rim, orange body, yellow, white-hot core. The
 * yellow and core layers are filled with a per-blast temperature gradient (see BODY_RAMP/CORE_RAMP).
 */
const FLAME_LAYERS = [
  { m: 1.2, lift: -1, color: '#1c0f0b', min: 0, alpha: 0.5, ragged: true, tongues: true },
  { m: 1.0, lift: 0, color: '#c8261a', min: 0, alpha: 0.97, ragged: true, tongues: true },
  { m: 0.8, lift: 1.5, color: '#ff8024', min: 0.1, alpha: 1, ragged: true, tongues: true },
  { m: 0.62, lift: 3, color: '#ffd23f', min: 0.28, alpha: 1, ragged: false, tongues: true },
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
  // Oldest first, so the freshest blast always reads on top.
  const order = game.flames.slice().sort((a, b) => b.age - a.age);
  // Shared silhouette: every flame's soot contour and red rim merge into one fire mass.
  for (let k = 0; k < 2; k++) for (const flame of order) drawFlameLayer(ctx, game.time, flame, k);
  // Per blast: each bomb keeps its own orange body, yellow body and white core, brightest at its own
  // origin and cooling with its own age, so the lanes of a chain stay distinct.
  for (const flame of order) for (let k = 2; k < FLAME_LAYERS.length; k++) drawFlameLayer(ctx, game.time, flame, k);
  ctx.globalAlpha = 1;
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
  let fireball = (a < 0.2 ? lerp(47, 27, (a / 0.2) ** 1.2) : 27) * (0.5 + 0.5 * heat);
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
      g.addColorStop(0.35, ramp(BODY_RAMP, temp * 0.82));
      g.addColorStop(1, ramp(BODY_RAMP, temp * 0.42));
    } else {
      g.addColorStop(0, ramp(CORE_RAMP, temp));
      g.addColorStop(0.4, ramp(CORE_RAMP, temp * 0.85, 0.95));
      g.addColorStop(1, ramp(CORE_RAMP, temp * 0.5, 0.25));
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
          const wv = w * (1 - 0.28 * u) * (1 + 0.1 * Math.sin(time * 31 + i * 1.9 + side * 2.2 + d + seed));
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
      const wi = w * (1 - 0.28 * u);
      const cx = ax + dx * s, cy = ay + dy * s - lift;
      for (const side of [1, -1]) {
        const nz = Math.sin(time * 43 + i * 2.3 + side * 1.7 + d + seed + k);
        const off = wi * 0.6, rr = wi * (0.46 + 0.14 * nz);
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

/**
 * Per-blast halo under the fire: each flame throws its own soft additive glow along its lanes and a
 * brighter bloom at its origin, flickering on its own phase and dimming with its own age, so the
 * bombs of a chain read as separate blooms instead of one merged wash.
 */
export function drawFlameHalos(ctx: Ctx, game: Game) {
  if (game.flames.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a), temp = flameTemp(a);
    const flick = 0.82 + 0.18 * Math.sin(game.time * (17 + (flame.id % 7) * 2.3) + flame.id * 1.9);
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    glow(ctx, ox, oy - 4, 70 + 46 * temp, '#ff8a30', (0.22 + 0.42 * temp) * life * flick);
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      const f2 = 0.8 + 0.2 * Math.sin(game.time * 23 + i * 1.7 + flame.id);
      glow(ctx, (c.col + 0.5) * T, (c.row + 0.5) * T - 2, 38 + 10 * temp, '#ff6a20', (0.1 + 0.14 * temp) * life * f2);
    }
  }
  ctx.restore();
}

// ---- Smoke ----------------------------------------------------------------------------------

/** Smoke billows share the fireball look: hard-edged puffs merged under one dark outline. */
/** Tip billow cluster: forward offset, sideways spread and base radius per billow. */
const TIP_OUT = [0, 10, 5, 18], TIP_SIDE = [-1, 0, 1, 0.35], TIP_R = [12, 16, 12, 9];
const SMOKE = {
  1: { ink: '#101417', body: '#373e43', warm: '#93552f', top: '#58636a' },
  2: { ink: '#150c0b', body: '#3b2d2b', warm: '#954824', top: '#644f48' },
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

function flushBillows(ctx: Ctx, two: boolean) {
  if (billows.length === 0) return;
  const pal = SMOKE[two ? 2 : 1];
  const pass = (color: string, alpha: (b: Billow) => number, dx: number, dy: number, scale: number, grow: number) => {
    ctx.fillStyle = color;
    for (const b of billows) {
      const a = alpha(b);
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(b.x + dx * b.r, b.y + dy * b.r, Math.max(0.1, b.r * scale + grow), 0, TAU);
      ctx.fill();
    }
  };
  // The outline thins faster than the body, so fading clouds don't show internal rings.
  pass(pal.ink, b => b.a * b.a * b.a, 0, 0, 1, 2);
  pass(pal.body, b => b.a, 0, 0, 1, 0);
  pass(pal.warm, b => b.a * b.lit * 0.95, 0.05, 0.25, 0.76, 0);
  pass(pal.top, b => b.a * 0.55, -0.16, -0.3, 0.54, 0);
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
  flushBillows(ctx, two);
}

export function drawDebris(ctx: Ctx, game: Game, theme: Theme) {
  // The crate bursts apart: four quarters fly out and tumble for the first moments.
  const two = game.stage === 2;
  const top = two ? '#a65d3f' : '#b57c4c', face = two ? '#6b3a2e' : '#7d4f34', light = two ? '#d98b5e' : '#dca570';
  for (const d of game.debris) {
    const t = clamp01(d.age / 0.26);
    if (t >= 1) continue;
    const cx = (d.col + 0.5) * T, cy = (d.row + 0.5) * T;
    ctx.globalAlpha = 1 - t * t;
    for (let q = 0; q < 4; q++) {
      const sx = q % 2 ? 1 : -1, sy = q < 2 ? -1 : 1;
      const dist = 6 + t * 30;
      const lift = Math.sin(t * Math.PI) * 14;
      ctx.save();
      ctx.translate(cx + sx * dist, cy + sy * dist * 0.7 - lift);
      ctx.rotate(sx * sy * t * 2.4);
      const s = 1 - t * 0.45;
      box(ctx, -11 * s, -9 * s, 22 * s, 18 * s, '#0c0706', 3);
      box(ctx, -10 * s, -8 * s, 20 * s, 12 * s, top, 2);
      box(ctx, -10 * s, 3 * s, 20 * s, 5 * s, face, 2);
      box(ctx, -9 * s, -7 * s, 18 * s, 2 * s, light, 1);
      ctx.restore();
    }
    // Dust flash.
    ctx.globalAlpha = (1 - t) * 0.55;
    blob(ctx, cx, cy, 22 + t * 26, theme.crateTopLight, (1 - t) * 0.5, 'puff');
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

/** Pass A, before the flames: fire light pooling on the floor, crates and walls around the blast. */
export function drawFloorLight(ctx: Ctx, game: Game, alpha: number) {
  const two = game.stage === 2;
  if (game.flames.length || memory.scorch.size) {
    // Capped pool: overlapping lanes saturate at the fire color instead of summing to white.
    const g = beginLight(ctx, 0);
    for (const flame of game.flames) {
      const a = flame.age, life = flameLife(a);
      const o = flame.cells[0];
      const burst = clamp01(1 - a / 0.18);
      const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
      glow(g, ox, oy, 168 + burst * 56, FIRE_POOL, 0.8 * life + 0.2 * burst);
      for (let i = 1; i < flame.cells.length; i++) {
        const c = flame.cells[i];
        glow(g, (c.col + 0.5) * T, (c.row + 0.5) * T, 112, FIRE_LIGHT, 0.78 * life);
      }
      glow(g, ox, oy, 76, FIRE_HOT, 0.55 * life + 0.3 * burst);
    }
    // Fresh scorch keeps glowing as it cools.
    for (const [k, sc] of memory.scorch) {
      const age = game.time - sc.born;
      if (age < 0.25 || age > SCORCH_GLOW) continue;
      const col = Math.floor(k / 64), row = k % 64;
      glow(g, (col + 0.5) * T, (row + 0.5) * T, sc.heavy ? 40 : 30, '#ff5a1a', 0.55 * (1 - (age - 0.25) / (SCORCH_GLOW - 0.25)) * (sc.heavy ? 1.2 : 1));
    }
    ctx.save();
    clipPlayfield(ctx);
    endLight(ctx, 0, two ? 0.62 : 0.9);
    ctx.restore();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  if (two) {
    const heat = heatLevel(game), level = escalation(game), flare = introFlare(game);
    const t = game.time;
    const intro = game.boss ? clamp01((game.time - game.stageStartedAt) / STAGING.bossIntro) : 1;
    const ignite = 0.35 + 0.65 * intro + 0.5 * flare;
    // Decoration stays amber and dim: the hot reds and yellows belong to threats.
    const molten = cached(moltenLayer, boardKey(game, 'h') + ':molten', g => paintMolten(g, game));
    ctx.globalAlpha = (0.42 + 0.16 * heat + 0.08 * Math.sin(t * (2.2 + heat * 2.5))) * ignite;
    ctx.drawImage(molten, 0, 0, ARENA_W, ARENA_H);
    ctx.globalAlpha = 1;
    CHANNELS.forEach((c, ci) => {
      for (let i = 0; i < 5; i++) {
        const s0 = (t * (18 + ci * 4) + i * (c.len / 5) + hash(ci, i, 95) * 40) % c.len;
        const p = channelPoint(c, s0);
        glow(ctx, p.x, p.y, 14, '#c08048', 0.12 * ignite);
      }
    });
    // Fireboxes throw more light down the room as the fight escalates (and flare in the intro beat).
    for (let i = 0; i < MOUTHS.length; i++) {
      const m = MOUTHS[i];
      const f = 0.85 + 0.15 * Math.sin(t * (9 + 6 * level) + i * 2);
      glow(ctx, m.x, 40, m.w * (2 + 1.2 * level), '#e8862e', (0.1 + 0.06 * heat + 0.24 * level) * f * ignite);
      if (level > 0.01) glow(ctx, m.x, 30, m.w * 0.9, '#ffc070', 0.22 * level * f);
    }
    for (let i = 0; i < VENTS.length; i++) {
      const [vx, vy] = VENTS[i];
      glow(ctx, (vx + 0.5) * T, (vy + 0.5) * T, 46 + 16 * level, '#b88a4c', (0.04 + 0.04 * heat + 0.14 * level) * (0.55 + 0.45 * Math.sin(t * (2 + heat * 2) + i * 1.7)) * ignite);
    }
    drawBeaconBeams(ctx, game, level);
    const b = game.boss;
    if (b) {
      const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
      if (flare > 0.01) {
        // Intro beat: the furnace flares and floods the room with light around stage age ~0.5 s.
        glow(ctx, bx, by + 40, 380, '#ff9838', 0.55 * flare);
        glow(ctx, bx, by + 10, 170, '#ffd08a', 0.42 * flare);
      }
      if (b.hp > 0) {
        const phase = bossPhase(b);
        glow(ctx, bx, by + 14, 160 + phase * 22, '#ff7a26', (0.2 + phase * 0.08 + 0.04 * Math.sin(t * 7)) * ignite);
      } else if (game.clearAge >= 0) {
        // The wreck's dying furnace keeps a low, flickering ember pool.
        const k = game.clearAge;
        const ember = k < 0.95 ? 0.4 : 0.22 + 0.4 * clamp01(1 - (k - 0.95) / 1.4);
        glow(ctx, bx, by + 18, 150, '#ff7a26', ember * (0.85 + 0.15 * Math.sin(t * 13)));
      }
    }
  }
  for (const bomb of game.bombs) {
    if (!Number.isFinite(bomb.fuse)) continue;
    const p = game.bombPosition(bomb);
    const urgent = bomb.chained || bomb.fuse < 0.7;
    glow(ctx, p.x, p.y + 4, urgent ? 52 : 30, urgent ? '#ff5a3a' : '#ffb060', urgent ? 0.22 + 0.1 * Math.sin(game.time * 30) : 0.1);
  }
  ctx.restore();
}

/**
 * Pass B, after the flames and before the actors: each blast's own hot bloom at its origin (staggered
 * by detonation age) and the white-hot flash of a fresh detonation. Characters are drawn after it, so
 * anyone standing in the blast stays crisp instead of washing out.
 */
export function drawFlameBloom(ctx: Ctx, game: Game) {
  if (game.flames.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a);
    const fresh = Math.exp(-a / 0.07);
    const flick = 0.85 + 0.15 * Math.sin(game.time * (21 + (flame.id % 5) * 4) + flame.id * 2.7);
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    glow(ctx, ox, oy - 5, 40 + 30 * fresh, '#ffb04a', (0.18 + 0.36 * fresh) * life * flick);
    if (a < 0.1) glow(ctx, ox, oy - 4, 60 + (a / 0.1) * 70, '#fff2d6', 0.75 * (1 - a / 0.1) ** 1.5);
  }
  ctx.restore();
  // White-hot origin flash: a searing disc that blooms out and burns off in ~0.08 s.
  for (const flame of game.flames) {
    const a = flame.age;
    if (a >= 0.085) continue;
    const k = a / 0.085;
    const o = flame.cells[0];
    const x = (o.col + 0.5) * T, y = (o.row + 0.5) * T - 4;
    blob(ctx, x, y, 34 + 34 * k, '#fffdf2', (1 - k) ** 0.8, 'glow');
    blob(ctx, x, y, 10 + 12 * k, '#ffffff', (1 - k) ** 0.6, 'core');
  }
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
    // Heavier fall: sparks spilling out of the fireboxes and drifting down across the room.
    const fall = Math.round(30 * level);
    for (let i = 0; i < fall; i++) {
      const h = hash(i, 11, 71), h2 = hash(i, 12, 71), h3 = hash(i, 13, 71);
      const m = MOUTHS[i % MOUTHS.length];
      const life = 2.2 + h2 * 1.6;
      const u = ((game.time + h3 * life) % life) / life;
      const x = m.x + (h - 0.5) * m.w * 1.6 + (h2 - 0.5) * 140 * u + Math.sin(game.time * 2 + i) * 6 * u;
      const y = 36 + u * u * (220 + 260 * h);
      const fl = 0.55 + 0.45 * Math.sin(game.time * (11 + h * 7) + i);
      ctx.globalAlpha = (1 - u) * fl * level;
      ctx.fillStyle = h3 > 0.5 ? '#ffd27a' : '#ffa040';
      const s = 1.6 + h2 * 1.8;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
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

/**
 * Warm wash after the final burst: the whole furnace room flares and then settles over ~1.5 s.
 * Drawn in world space before the actors, so the player and the wreck stay crisp against it.
 */
export function drawDeathWash(ctx: Ctx, game: Game, alpha: number) {
  const b = game.boss;
  if (!b || b.hp > 0 || game.clearAge < FINAL_BURST) return;
  const u = (game.clearAge - FINAL_BURST) / 1.5;
  if (u >= 1) return;
  const k = (1 - u) ** 1.6 * clamp01((game.clearAge - FINAL_BURST) / 0.06);
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(bx, by, 0, bx, by, 620);
  g.addColorStop(0, `rgba(255,214,150,${0.5 * k})`);
  g.addColorStop(0.3, `rgba(255,170,90,${0.3 * k})`);
  g.addColorStop(0.7, `rgba(255,120,50,${0.17 * k})`);
  g.addColorStop(1, `rgba(220,80,30,${0.1 * k})`);
  ctx.fillStyle = g;
  ctx.fillRect(-20, -20, ARENA_W + 40, ARENA_H + 40);
  ctx.restore();
}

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
      const r = 7 + u * 26;
      const a = env * surge * (1 - u) ** 1.4 * clamp01(u / 0.08) * 0.62;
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
