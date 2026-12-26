/** Everything about your steam and your past selves that the original engine didn't have. World units are the arena's: 48 per cell. */
import { C, T, TAU, backOut, clamp, disc, ease, fade, glow, hash, heat, lerp, mix, oval, smooth, type Ctx } from '../../../shared/art/ink.ts';
import { letter } from '../../../shared/art/letters.ts';
import { drawKettle } from '../../../shared/art/kettle.ts';
import { CONFIG, LOOP } from '../config.ts';
import type { Echo, Game, Steam } from '../game.ts';

const FACE = { up: 0, right: 1, down: 2, left: 3 } as const;
/** Boots sit this far below the middle of the body. */
const FEET = 15;
/** The arena's characters are drawn a touch larger than life. */
const SIZE = 1.14;
const mid = (cell: number) => (cell + 0.5) * T;

/** How big a cell's worth of steam is at each stage of its life. */
function billow(a: number, hold: number, end: number): number {
  if (a <= 0 || a >= end) return 0;
  return a < 5 ? backOut(a / 5) : a < hold ? 1 : 1 - smooth((a - hold) / (end - hold));
}

/** Open floor inside the frame: steam never washes over a machine or a standing crate. */
let floorCache: { key: string; path: Path2D } | null = null;
function openFloor(game: Game): Path2D {
  let key = `${game.floor}:`;
  for (const row of game.board) for (const t of row) key += t[0];
  if (floorCache?.key !== key) {
    const path = new Path2D();
    game.board.forEach((row, y) => row.forEach((t, x) => { if (t === 'floor') path.rect(x * T - 0.5, y * T - 3, T + 1, T + 3.5); }));
    floorCache = { key, path };
  }
  return floorCache.path;
}

const age = (game: Game, s: Steam, alpha: number) => game.tick + alpha - s.born;

export function drawSteam(ctx: Ctx, game: Game, alpha: number) {
  const live = game.steams.filter(s => age(game, s, alpha) < 60);
  if (!live.length) return;
  ctx.save(); ctx.clip(openFloor(game));
  // Four bands, outermost first. Each covers less of the blast than the last, so the heat gathers where it began.
  for (const [size, hold, end, shade, spread] of [[37, 13, 37, 3, 1], [33.5, 13, 35, 0, 1], [29.5, 10, 23, 1, 0.88], [28, 7, 17, 2, 0.6]] as const) for (const s of live) {
    const limit = (s.reach + 0.5) * spread, a0 = age(game, s, alpha);
    ctx.beginPath();
    s.cells.forEach((c, i) => {
      const id = c.col * 64 + c.row, near = clamp((limit - c.d) / (spread * 1.6)), g = billow(a0 - c.d * LOOP.wave, hold, end) * lerp(0.35, 1, near);
      if (g <= 0.04 || near <= 0) return;
      const x = mid(c.col), y = mid(c.row);
      for (let k = 0; k < 2; k++) {
        const an = hash(id, k, s.id) * TAU + a0 * 0.05 * (k ? 1 : -1), off = 5 + hash(id, k + 5) * 6, r = size * g * (0.84 + 0.22 * hash(id, k + 9, s.id));
        const px = x + Math.cos(an) * off, py = y + Math.sin(an) * off;
        ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, TAU);
      }
      void i;
    });
    const h = heat(s.power);
    ctx.fillStyle = shade === 3 ? C.ink : shade === 0 ? mix(h[0], '#4b3853', clamp((a0 - 14) / 20)) : h[shade];
    ctx.fill();
  }
  for (const s of live) {
    const a = age(game, s, alpha); if (a > 16) continue;
    const u = a / 16;
    ctx.strokeStyle = fade(heat(s.power)[2], (1 - u) * 0.9); ctx.lineWidth = 1.5 + 7 * (1 - u) ** 2;
    ctx.beginPath(); ctx.arc(mid(s.col), mid(s.row), lerp(12, (s.reach + 0.8) * T, ease(u)), 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

/** Soot under everything; light and stray puffs over it. */
export function drawSoot(ctx: Ctx, game: Game, alpha: number) {
  ctx.save(); ctx.clip(openFloor(game));
  for (const s of game.steams) {
    const a = age(game, s, alpha), out = clamp((110 - a) / 40);
    for (const c of s.cells) if (a - c.d * LOOP.wave > 4) {
      const id = c.col * 64 + c.row, k = 1 - c.d / (s.reach + 1.5);
      oval(ctx, mid(c.col) + (hash(id, 1) - 0.5) * 18, mid(c.row) + (hash(id, 2) - 0.5) * 18, 20 + k * 18, 16 + k * 15, fade(C.ink, (0.08 + k * 0.26) * out), hash(id, 3) * 3);
    }
  }
  ctx.restore();
}

export function drawSteamLight(ctx: Ctx, game: Game, alpha: number) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const s of game.steams) {
    const a = age(game, s, alpha); if (a > 50) continue;
    const k = a < 5 ? a / 5 : 1 - (a - 5) / 45;
    glow(ctx, mid(s.col), mid(s.row), (s.reach + 1.4) * T * 1.3, heat(s.power)[0], 0.4 * k);
  }
  if (!game.dead && game.clearAge < 0) { const p = game.pressure; glow(ctx, game.player.x, game.player.y, 56 + p * 40, p > 0.6 ? '#ff6a3a' : C.copper, 0.08 + p * 0.28); }
  ctx.restore();
}
export function drawSteamPuffs(ctx: Ctx, game: Game, alpha: number) {
  for (const s of game.steams) {
    const a = age(game, s, alpha);
    for (const c of s.cells) {
      const id = c.col * 64 + c.row, b = a - c.d * LOOP.wave - 18;
      if (b < 0 || b > 46 || hash(id, 7, s.id) > 0.5) continue;
      const u = b / 46;
      disc(ctx, mid(c.col) + (hash(id, 8, s.id) - 0.5) * 26, mid(c.row) - u * 34, 4 + 7 * Math.sin(u * Math.PI), fade(C.steam, 0.42 * (1 - u)));
    }
  }
}

/** Outline round a set of cells. */
function region(ctx: Ctx, cells: { col: number; row: number }[], color: string, fill: number, stroke: number) {
  const set = new Set(cells.map(c => c.col * 64 + c.row));
  ctx.fillStyle = fade(color, fill); ctx.beginPath(); for (const c of cells) ctx.rect(c.col * T, c.row * T, T, T); ctx.fill();
  ctx.beginPath();
  for (const c of cells) {
    const x = c.col * T, y = c.row * T, id = c.col * 64 + c.row, i = 2.5, up = set.has(id - 1), dn = set.has(id + 1), lf = set.has(id - 64), rt = set.has(id + 64);
    if (!up) { ctx.moveTo(x + (lf ? 0 : i), y + i); ctx.lineTo(x + T - (rt ? 0 : i), y + i); }
    if (!dn) { ctx.moveTo(x + (lf ? 0 : i), y + T - i); ctx.lineTo(x + T - (rt ? 0 : i), y + T - i); }
    if (!lf) { ctx.moveTo(x + i, y + (up ? 0 : i)); ctx.lineTo(x + i, y + T - (dn ? 0 : i)); }
    if (!rt) { ctx.moveTo(x + T - i, y + (up ? 0 : i)); ctx.lineTo(x + T - i, y + T - (dn ? 0 : i)); }
  }
  ctx.strokeStyle = fade(color, stroke); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.stroke();
}

/** Where every past self is headed, and where and when it goes off. */
export function drawFutures(ctx: Ctx, game: Game, alpha: number) {
  const now = game.tick + alpha;
  for (const e of game.echoes) {
    const left = e.popAt - now, soon = clamp(1 - left / 90), end = game.cell(e.x[e.len - 1], e.y[e.len - 1]);
    if (soon > 0) region(ctx, game.flood(end.col, end.row, e.reach), C.mint, 0.05 + soon * 0.13 + 0.05 * soon * Math.sin(now * 0.6), 0.2 + soon * 0.6);
    // Footprints, only as far ahead as you could use them.
    ctx.fillStyle = fade(C.mint, 0.42); ctx.beginPath();
    const k0 = Math.max(0, e.len - left);
    let lx = NaN, ly = NaN;
    for (let k = Math.ceil(k0 / 6) * 6; k < Math.min(e.len, k0 + 130); k += 6) {
      const x = e.x[k], y = e.y[k] + 8;
      if (Math.hypot(x - lx, y - ly) < 10) continue;
      ctx.moveTo(x + 2.4, y); ctx.arc(x, y, 2.4, 0, TAU); lx = x; ly = y;
    }
    ctx.fill();
    // The clock at the far end.
    const x = mid(end.col), y = mid(end.row), r = 14;
    disc(ctx, x, y, r + 4, fade(C.ink, 0.45));
    ctx.lineCap = 'butt'; ctx.lineWidth = 4;
    ctx.strokeStyle = fade(C.mint, 0.22); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = soon > 0 ? mix(C.mint, C.cream, soon) : C.mint; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(left / (e.len + LOOP.reform))); ctx.stroke();
  }
  // What you'd fill if you went now, counting anyone about to set you off.
  if (!game.dead && game.clearAge < 0 && game.ready) {
    const at = game.cell(game.player.x, game.player.y), lift = game.lift;
    region(ctx, game.flood(at.col, at.row, game.reach + lift - 1), lift > 1 ? heat(lift)[1] : C.cream, lift > 1 ? 0.08 : 0.03, lift > 1 ? 0.8 : 0.26);
  }
}

const sideOf = new WeakMap<object, 1 | -1>();
function side(who: object, face: number): 1 | -1 {
  const s = face === 1 ? 1 : face === 3 ? -1 : sideOf.get(who) ?? 1;
  sideOf.set(who, s);
  return s;
}

export function drawEcho(ctx: Ctx, game: Game, e: Echo, alpha: number) {
  const pose = game.poseOf(e, game.tick + alpha), face = FACE[pose.face], left = e.popAt - game.tick - alpha, primed = e.primedAt < Infinity;
  if (pose.form <= 0.02) return;
  oval(ctx, pose.x, pose.y + FEET - 1, 16 * pose.form, 5.5 * pose.form, fade(C.ink, 0.4));
  ctx.save(); ctx.translate(pose.x, pose.y + FEET); ctx.scale(SIZE, SIZE);
  if (pose.form < 1) {
    // Condensing: steam gathers, then there you are.
    const u = pose.form;
    for (let i = 0; i < 6; i++) { const an = i / 6 * TAU + u * 3, r = (1 - u) * 34; disc(ctx, Math.cos(an) * r, -16 + Math.sin(an) * r * 0.7, 3 + 5 * u, fade(C.mint, 0.5 * Math.sin(u * Math.PI))); }
    ctx.globalAlpha = u * 0.85; ctx.scale(0.5 + 0.5 * backOut(u), 0.3 + 0.7 * backOut(u));
  } else ctx.globalAlpha = 0.88;
  if (primed) { const u = clamp(1 - (e.primedAt - game.tick - alpha) / LOOP.link); ctx.scale(1 + u * 0.22, 1 - u * 0.14); }
  drawKettle(ctx, { face, side: side(e, face), walk: pose.walk / TAU, moving: pose.moving, pressure: primed ? 1 : clamp(1 - left / Math.max(150, e.len)) ** 1.4, time: game.time + e.id, echo: true, blink: hash(Math.floor(game.time * 2.6), e.id) < 0.07 });
  ctx.restore();
}

export function drawHero(ctx: Ctx, game: Game, x: number, y: number) {
  const p = game.player, face = FACE[p.facing], t = game.time;
  if (game.dead) return drawScrap(ctx, game, x, y);
  const pulse = 0.5 + 0.5 * Math.sin(t * 4.2), shield = game.protection > 0, blink = shield && Math.sin(t * (game.protection < 0.45 ? 40 : 24)) > 0;
  oval(ctx, x, y + FEET - 1, 17, 6, fade(C.ink, 0.55));
  // A ring underfoot, so you never lose yourself in a crowd of yourselves. It fills as you build steam.
  const ring = (from: number, to: number, color: string, width: number) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.ellipse(x, y + FEET - 2, 21 + pulse, 8.2 + pulse * 0.4, 0, from, to); ctx.stroke(); };
  ctx.lineCap = 'butt';
  ring(0, TAU, fade(C.ink, 0.8), 6.4);
  ring(0, TAU, shield ? '#8de5cf' : fade('#ffffff', 0.35), 3);
  if (!shield) {
    const n = game.take.x.length, stops = [0, LOOP.minTake, ...LOOP.boil], level = stops.filter(s => n >= s).length - 1, tone = ['#ffffff', C.gold, '#ff8a3c', '#ff5a3c'];
    if (level > 0) ring(0, TAU, tone[level], 3.4);
    if (level < 3) ring(-Math.PI / 2, -Math.PI / 2 + TAU * clamp((n - stops[level]) / (stops[level + 1] - stops[level])), tone[level + (level ? 1 : 0)], 3.6);
  }
  const cheer = game.clearAge > 0.3, place = game.placementAge < 0.28 ? 1 - game.placementAge / 0.28 : 0;
  ctx.save(); ctx.translate(x, y + FEET);
  ctx.scale(SIZE * (1 + place * 0.35), SIZE * (1 - place * 0.3 + Math.sin(place * Math.PI) * 0.4));
  if (game.primed) ctx.scale(1.16, 0.9);
  drawKettle(ctx, { face: cheer ? 2 : face, side: side(p, face), walk: p.walk / TAU, moving: p.moving, pressure: game.primed ? 1 : game.pressure ** 1.3, time: t, happy: cheer, blink: hash(Math.floor(t * 2.6), 3) < 0.07 });
  ctx.restore();
  if (blink) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(ctx, x, y - 6, 40, '#8de5cf', 0.8); ctx.restore(); }
  const lift = game.lift;
  if (lift > 1 && !cheer && game.ready) letter(ctx, `×${lift}`, x, y - 64 - Math.abs(Math.sin(t * 8)) * 3, { size: 14, weight: 3.2, align: 'center', color: heat(lift)[1], casing: 0.7 });
}

/** Copper everywhere, and a lid that rolls away. */
function drawScrap(ctx: Ctx, game: Game, x: number, y: number) {
  const s = game.deathAge, u = clamp(s / CONFIG.respawnDelay);
  ctx.save(); ctx.globalAlpha = clamp((1 - u) * 4);
  for (let i = 0; i < 11; i++) {
    const an = i / 11 * TAU + 0.4, d = (1 - Math.exp(-s * 6)) * (34 + hash(i, 1) * 46), z = Math.max(0, 260 * s - 420 * s * s), w = 6 + hash(i, 2) * 7;
    ctx.save(); ctx.translate(x + Math.cos(an) * d, y + Math.sin(an) * d * 0.7 - z * (0.4 + hash(i, 3) * 0.6)); ctx.rotate(an + s * 12 * (i % 2 ? 1 : -1));
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.roundRect(-w - 2, -6, w * 2 + 4, 12, 4); ctx.fill();
    ctx.fillStyle = [C.copper, C.copperLight, C.copperDark, C.cream][i % 4]; ctx.beginPath(); ctx.roundRect(-w, -4, w * 2, 8, 3); ctx.fill(); ctx.restore();
  }
  ctx.restore();
}

/** Something is climbing up through the floor here. */
export function drawHatch(ctx: Ctx, x: number, y: number, left: number, time: number) {
  const u = clamp(1 - left / LOOP.hatch), r = lerp(4, 17, ease(u * 1.6));
  oval(ctx, x, y + 6, r + 3, (r + 3) * 0.6, C.ink); oval(ctx, x, y + 6, r, r * 0.55, '#3a1030');
  const up = clamp((u - 0.35) / 0.65), blink = Math.sin(time * 14) > -0.7;
  if (blink) for (const k of [-1, 1]) oval(ctx, x + k * 5, y + 5 - up * 7, 2.8, 3.6 * clamp(up * 3), '#ffe2f4');
  ctx.strokeStyle = fade(C.rose, 0.5 + 0.4 * Math.sin(time * 22)); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.ellipse(x, y + 6, r + 6, (r + 6) * 0.6, 0, 0, TAU); ctx.stroke();
}
