/**
 * Blast footprints: every live bomb paints its fire footprint from placement, all in ONE threat hue,
 * on a three-step urgency ramp that reads at a glance. Every tier tints its cells (~19 %+ red) under a
 * bold (>= 2.2 px) rim, so even the calmest zone holds on a busy board:
 *   calm (fuse > 1.0 s): wash + sparse dots · armed (0.55-1.0 s): wash + marching hatch ·
 *   imminent (< 0.55 s or chained): solid hot fill, white rim, fast pulse · remote: dashed rim + dots.
 * Owner identity lives on the bomb's fuse ring only.
 */
import type { Game } from '../game.ts';
import { footprint } from '../rivals.ts';
import { clamp01, makeCanvas, T, TAU, type Ctx } from './draw.ts';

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
