/** Boss telegraphs. */
import { circ, INK, mix, pts, rr, strokeInk } from '../../../shared/art/brush.ts';
import { BOSS, type Boss } from '../boss.ts';
import { clearCircle, overlapsTile } from '../collision.ts';
import { CONFIG as C, DIRECTIONS, OWNER_COLORS, PALETTE as P } from '../config.ts';
import type { Game } from '../game.ts';
import { footprint, occupied } from '../rivals.ts';
import { drawBombShell } from './bombs.ts';
import { ARENA_H, ARENA_W, clamp01, lerp, oval, T, TAU, type Ctx } from './draw.ts';
import { bloom, HAZ, HAZ_GLOW, hazardOutline, hazardPattern, WHITE } from './paint.ts';
import { drawBossDeathOverlays } from './wreck.ts';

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
