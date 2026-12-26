/** The arena: floor, frame and pillars, and crates redrawn when the board changes. S1 and S2 are its two stages' colours. */
import { paintCrate, paintFurnaceBlock, paintOreBin } from '../../../shared/art/blocks.ts';
import { CONFIG as C, STAGING } from '../config.ts';
import { FLOORS, type Floor } from '../floors.ts';
import type { Game } from '../game.ts';
import { ARENA_H, ARENA_W, blob, box, clamp01, disc, glow, hash, lerp, makeCanvas, T, TAU, type Ctx } from './draw.ts';
import { flameLife, flameTemp, frameCell, hexRgb } from './flames.ts';
import { bossPhase } from './king.ts';
import { boardKey, cached, crateLayer, staticLayer } from './layers.ts';
import { memory } from './memory.ts';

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

// Arena: floor, frame, pillars (static) and crates (re-cached when the board changes)

export function drawFloor(ctx: Ctx, game: Game) {
  const layer = cached(staticLayer, boardKey(game, 'h'), g => paintStatic(g, game));
  ctx.drawImage(layer, 0, 0, ARENA_W, ARENA_H);
  drawScorch(ctx, game);
  if (game.stage === 2) drawFurnaceLive(ctx, game);
  else drawWorksLive(ctx, game);
}

export function drawBlocks(ctx: Ctx, game: Game) {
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
  if (two) { paintFurnaceBlock(g, x, y, hash); return; }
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
export function drawFissureGlow(ctx: Ctx, game: Game) {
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

export const VENTS = [[4, 2], [10, 2], [4, 10], [10, 10]] as const;
/** Radius of a floor vent's pit (inside its flush iron collar). */
const VENT_R = 15;
export const MOUTHS = [{ x: 168, w: 44 }, { x: 360, w: 84 }, { x: 552, w: 44 }] as const;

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
export const CHANNELS = [
  { x: 14, y: 70, len: ARENA_H - 120, vertical: true },
  { x: ARENA_W - 24, y: 70, len: ARENA_H - 120, vertical: true },
  { x: 14, y: ARENA_H - 30, len: ARENA_W - 28, vertical: false },
] as const;
export const channelPoint = (c: typeof CHANNELS[number], s: number) => (c.vertical ? { x: c.x + 5, y: c.y + s } : { x: c.x + s, y: c.y + 5 });

export function paintMolten(g: Ctx, game: Game) {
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
  for (let y = 0; y < C.rows; y++) for (let x = 0; x < C.columns; x++) if (game.board[y][x] === 'soft') {
    if (two) paintOreBin(g, x * T, y * T, hash(x, y, 77), hash); else paintCrate(g, x * T, y * T);
  }
}

// ---- Live (per-frame) dressing -------------------------------------------------------------

export function heatLevel(game: Game) {
  const b = game.boss;
  if (!b) return 0.5;
  if (b.hp <= 0) return 1;
  return [0, 0.55, 0.8, 1][bossPhase(b)];
}

/**
 * Room escalation in amber (never threat red): 0 in phase 1, 0.5 in phase 2, 1 in phase 3. It holds
 * through the King's death sequence and then cools off as the furnace dies.
 */
export function escalation(game: Game) {
  const b = game.boss;
  if (!b) return 0;
  if (b.hp <= 0) return game.clearAge < 0 ? 1 : clamp01(1 - (game.clearAge - 1.0) / 1.6);
  return (bossPhase(b) - 1) / 2;
}

/** Boss intro light beat: the furnace flares around stage age ~0.48 s and settles over the next second. */
export function introFlare(game: Game) {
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
export function ignition(game: Game): Ignition {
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
export function channelLit(ci: number, progress: number): [number, number][] {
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

export function drawBeaconBeams(ctx: Ctx, game: Game, level: number, ig: Ignition, add = 1) {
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
export function lightMasks(game: Game) {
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
export function drawBlockEdgeLight(ctx: Ctx, game: Game) {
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
export function fireRegion(game: Game): Path2D {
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
