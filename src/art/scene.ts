/**
 * Draws one loop at one moment. Nothing in here remembers anything: every flame, plank and puff is a
 * function of the sim's log and `t`, so running t backwards puts the crates back together.
 */
import { C, T, TAU, backOut, clamp, disc, ease, fade, glow, hash, heat, lerp, line, mix, oval, rect, smooth, type Ctx } from './ink.ts';
import { letter } from './letters.ts';
import { layersOf } from './room.ts';
import { drawCrate, drawGate, drawImp, drawKeg, drawKettle, drawKing, drawLid, drawPlate } from './cast.ts';
import { GAPE, HZ, LINGER, LOOP, STEP, TILE, WAVE, impAt, reachOf, type Forecast, type Self, type Sim } from '../sim.ts';

export type SceneMode = 'ready' | 'run' | 'rewind' | 'replay';
export type SceneOpts = {
  mode: SceneMode;
  /** Wall-clock seconds, for idle life only. */
  time: number;
  /** Device pixels per world unit, for picking a crisp room layer. */
  scale: number;
  hints?: { cell: number; label: string }[];
  /** What the past selves will do if left alone. */
  forecast?: Forecast[];
};

const centre = (sim: Sim, cell: number) => ({ x: ((cell % sim.board.w) + 0.5) * T, y: (Math.floor(cell / sim.board.w) + 0.5) * T });
/** Feet sit a little below the middle of the cell. */
const FEET = 15;

function posOf(s: Self, t: number) {
  const u = clamp(Math.min(t, s.popAt, s.track.end), 0, s.track.x.length - 1), i = Math.floor(u), f = u - i, j = Math.min(i + 1, s.track.x.length - 1);
  const last = Math.min(s.popAt, s.track.end);
  const k = j > last ? i : j;
  return {
    x: (lerp(s.track.x[i], s.track.x[k], f) / STEP + 0.5) * T,
    y: (lerp(s.track.y[i], s.track.y[k], f) / STEP + 0.5) * T,
    i, moving: s.track.x[i] !== s.track.x[Math.max(0, i - 1)] || s.track.y[i] !== s.track.y[Math.max(0, i - 1)],
  };
}
const sideOf = (s: Self, i: number): 1 | -1 => { for (let k = i; k >= 0; k--) { if (s.track.face[k] === 1) return 1; if (s.track.face[k] === 3) return -1; } return 1; };

export function drawScene(ctx: Ctx, sim: Sim, t: number, o: SceneOpts) {
  const { board, level } = sim, w = board.w;
  const layers = layersOf(level, board, o.scale);
  const paste = (img: HTMLCanvasElement) => ctx.drawImage(img, -layers.pad, -layers.pad, img.width / layers.scale, img.height / layers.scale);
  const live = sim.live, gone = (at: number) => at <= t;
  /** Motion runs on the loop's clock once it starts, so the whole room obeys the rewind. */
  const loopSeconds = t / HZ, clock = o.mode === 'ready' ? o.time : loopSeconds;

  paste(layers.floor);
  drawSoot(ctx, sim, t);

  for (const p of board.plates) {
    const down = (sim.gateLog[clamp(Math.floor(t), 0, sim.t)] >> p.id & 1) === 1;
    drawPlate(ctx, (p.cell % w) * T, Math.floor(p.cell / w) * T, p.id, down);
  }
  const king = sim.imps.find(i => i.king);
  drawBeats(ctx, sim, t);
  if (king) drawSlams(ctx, sim, t);

  if (o.mode !== 'replay') drawFutures(ctx, sim, t, o);
  let lift = 1;
  if (o.mode === 'ready' || o.mode === 'run') if (!gone(live.popAt) && !gone(sim.snuffedAt)) {
    // The outline is a promise: this is what you'd fill, counting whoever is about to set you off.
    lift = liftAt(sim, t, o.forecast ?? []);
    region(ctx, sim.flood(sim.liveCell, lift).cells, w, lift > 1 ? heat(lift)[1] : C.cream, lift > 1 ? 0.09 : 0.05, lift > 1 ? 0.75 : 0.3);
  }
  for (const h of o.hints ?? []) {
    const p = centre(sim, h.cell), r = 17 + Math.sin(o.time * 4) * 1.5;
    ctx.setLineDash([6, 5]); ctx.lineDashOffset = -o.time * 14; ctx.strokeStyle = C.gold; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    letter(ctx, h.label, p.x, p.y - 6, { size: 12, align: 'center', color: C.gold, casing: 0.6 });
  }

  // Shadows belong to the floor.
  const shadow = (x: number, y: number, rx: number, a = 0.42) => oval(ctx, x, y, rx, rx * 0.34, fade(C.ink, a));
  for (const s of sim.selves) if (!gone(s.popAt) && !(s.live && gone(sim.snuffedAt + 40))) { const p = posOf(s, t); shadow(p.x, p.y + FEET, 17); }
  for (const i of sim.imps) if (!i.king && !gone(i.diedAt)) { const p = impAt(board, i, t); shadow((p.x + 0.5) * T, (p.y + 0.5) * T + FEET, 17); }
  for (const k of sim.kegs) if (!gone(k.popAt)) { const p = centre(sim, k.cell); shadow(p.x, p.y + FEET + 1, 17); }

  drawFire(ctx, sim, t);
  paste(layers.walls);

  // Everybody, back to front.
  const cast: { y: number; draw: () => void }[] = [];
  const put = (y: number, draw: () => void) => cast.push({ y, draw });
  const stand = (x: number, y: number, draw: () => void) => { ctx.save(); ctx.translate(x, y); draw(); ctx.restore(); };

  for (const c of board.crates) if (!gone(sim.crateGone.get(c) ?? Infinity)) put(Math.floor(c / w) * T + 40, () => drawCrate(ctx, (c % w) * T, Math.floor(c / w) * T));
  for (const g of board.gates) {
    const openAt = (k: number) => (sim.gateLog[clamp(k, 0, sim.t)] >> g.id & 1);
    let shut = 0; const n = 8;
    for (let k = 0; k < n; k++) shut += 1 - openAt(Math.floor(t) - k);
    const along = [-1, 1].some(d => board.tiles[g.cell + d] === TILE.wall);
    put(Math.floor(g.cell / w) * T + 30, () => drawGate(ctx, (g.cell % w) * T, Math.floor(g.cell / w) * T, g.id, shut / n, along));
  }
  for (const k of sim.kegs) if (!gone(k.popAt)) { const p = centre(sim, k.cell); put(p.y + 10, () => stand(p.x, p.y + FEET, () => drawKeg(ctx, clock, gone(k.primedAt - 5) ? 1 : 0))); }
  for (const i of sim.imps) if (!i.king && !gone(i.diedAt)) {
    const p = impAt(board, i, t), x = (p.x + 0.5) * T, y = (p.y + 0.5) * T;
    const hit = sim.clanks.filter(c => c.imp === i.id && c.t <= t).pop();
    put(y + 9, () => stand(x, y + FEET, () => drawImp(ctx, { time: i.path.length > 1 ? loopSeconds : o.time, id: i.id, asleep: i.path.length === 1, dir: p.dir, armor: i.armor, flinch: hit ? clamp(1 - (t - hit.t) / 28) : 0 })));
  }
  if (king) putKing(sim, king.cell, t, o, put, stand, ctx);
  sim.selves.forEach((s, n) => {
    if (gone(s.popAt)) return;
    const p = posOf(s, t), echo = !s.live && o.mode !== 'replay', snuffed = s.live && gone(sim.snuffedAt) ? 1 : 0;
    const primed = gone(s.primedAt - 5);
    put(p.y + (s.live ? 12 : 11), () => stand(p.x, p.y + FEET, () => {
      if (echo) ctx.globalAlpha = o.mode === 'ready' ? 0.62 : 0.82;
      if (primed) { const u = clamp((t - s.primedAt + 5) / 5); ctx.scale(1 + u * 0.22, 1 - u * 0.14); }
      const idle = o.mode === 'ready' ? o.time + n * 0.37 : loopSeconds;
      drawKettle(ctx, {
        face: s.track.face[p.i], side: sideOf(s, p.i), walk: (s.track.x[p.i] + s.track.y[p.i]) / 20, moving: p.moving && t > 0,
        pressure: primed ? 1 : clamp(t / LOOP) ** 1.3, time: idle, echo, snuffed, blink: hash(Math.floor(idle * 2.6), n) < 0.07,
      });
      if (echo) { if (o.mode !== 'ready') letter(ctx, String(n + 1), 0, -59, { size: 9, align: 'center', color: C.mint, casing: 0.7 }); }
      else if (s.live && lift > 1 && !primed) letter(ctx, `×${lift}`, 0, -66 - Math.abs(Math.sin(o.time * 4)) * 3, { size: 13, weight: 3, align: 'center', color: heat(lift)[1], casing: 0.6 });
    }));
  });
  cast.sort((a, b) => a.y - b.y).forEach(c => c.draw());

  drawAfter(ctx, sim, t, o);
}

/** 0 shut, 1 wide open; eased so the jaw drops on the stomp and creaks closed. */
function gapeAt(sim: Sim, t: number): number {
  if (!sim.level.slams) return 1;
  let g = 0;
  for (const s of sim.level.slams) g = Math.max(g, Math.min(clamp((t - s.at) / 6), clamp((s.at + GAPE - t) / 14)));
  return g;
}

function putKing(sim: Sim, cell: number, t: number, o: SceneOpts, put: (y: number, d: () => void) => void, stand: (x: number, y: number, d: () => void) => void, ctx: Ctx) {
  const king = sim.imps.find(i => i.king)!, w = sim.board.w, x = ((cell % w) + 1.5) * T, y = (Math.floor(cell / w) + 2.86) * T;
  const dead = king.diedAt <= t, last = king.armor >= 6, since = t - king.diedAt;
  if (dead && last && since > 34) return;
  let jump = 0;
  if (!dead) for (const s of sim.level.slams ?? []) { const u = (t - (s.at - 34)) / 34; if (u > 0 && u < 1) jump = Math.sin(u * Math.PI) ** 0.8; }
  const hit = sim.clanks.filter(c => c.imp === king.id && c.t <= t).pop(), me = posOf(sim.live, t);
  const d = Math.hypot(me.x - x, me.y - y) || 1;
  oval(ctx, x, y - 2, 78 - jump * 16, 20 - jump * 5, fade(C.ink, 0.5));
  put(y - 12, () => stand(x, y, () => drawKing(ctx, {
    time: o.mode === 'ready' ? o.time : t / HZ, armor: king.armor, stage: king.armor >= 6 ? 2 : king.armor - 3,
    flinch: hit ? clamp(1 - (t - hit.t) / 30) : dead ? clamp(1 - since / 50) : 0, jump, gape: dead ? 1 : clamp(gapeAt(sim, t)), lookX: (me.x - x) / d, lookY: (me.y - y) / d,
    dying: dead ? (last ? clamp(since / 34) : clamp(1 - since / 60)) : 0, rage: 0,
  })));
}

/** How strong the live self would be if it stayed put: one more than the best blast still due to cross its cell. */
function liftAt(sim: Sim, t: number, forecast: Forecast[]): number {
  const cell = sim.liveCell;
  let best = 0;
  forecast.forEach((f, n) => {
    const i = f.cells.indexOf(cell), s = sim.selves[n];
    if (i >= 0 && s.primedAt === Infinity && f.at + f.dist[i] * WAVE + LINGER >= t) best = Math.max(best, f.power);
  });
  for (const b of sim.blasts) { const i = b.cells.indexOf(cell); if (i >= 0 && b.t + b.dist[i] * WAVE + LINGER >= t) best = Math.max(best, b.power); }
  return best + 1;
}

/** Outline of a set of cells. */
export function region(ctx: Ctx, cells: number[], w: number, color: string, fill: number, stroke: number, dash?: number[]) {
  const set = new Set(cells);
  ctx.fillStyle = fade(color, fill);
  ctx.beginPath();
  for (const c of set) ctx.rect((c % w) * T, Math.floor(c / w) * T, T, T);
  ctx.fill();
  ctx.beginPath();
  const i = 2.5;
  for (const c of set) {
    const x = (c % w) * T, y = Math.floor(c / w) * T, up = set.has(c - w), dn = set.has(c + w), lf = set.has(c - 1), rt = set.has(c + 1);
    if (!up) { ctx.moveTo(x + (lf ? 0 : i), y + i); ctx.lineTo(x + T - (rt ? 0 : i), y + i); }
    if (!dn) { ctx.moveTo(x + (lf ? 0 : i), y + T - i); ctx.lineTo(x + T - (rt ? 0 : i), y + T - i); }
    if (!lf) { ctx.moveTo(x + i, y + (up ? 0 : i)); ctx.lineTo(x + i, y + T - (dn ? 0 : i)); }
    if (!rt) { ctx.moveTo(x + T - i, y + (up ? 0 : i)); ctx.lineTo(x + T - i, y + T - (dn ? 0 : i)); }
  }
  ctx.strokeStyle = fade(color, stroke); ctx.lineWidth = 2; ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.stroke(); ctx.setLineDash([]);
}

/** Where every past self is about to walk, and where, when and how hard they go off. */
function drawFutures(ctx: Ctx, sim: Sim, t: number, o: SceneOpts) {
  const { w } = sim.board;
  sim.selves.forEach((s, n) => {
    const f = o.forecast?.[n];
    if (s.live || !f || s.popAt <= t) return;
    const left = f.at - t, ready = o.mode === 'ready';
    ctx.fillStyle = fade(C.mint, ready ? 0.5 : 0.28);
    let lx = NaN, ly = NaN;
    ctx.beginPath();
    for (let k = Math.ceil(t / 5) * 5; k < Math.min(f.at, s.track.end); k += 5) {
      const x = (s.track.x[k] / STEP + 0.5) * T, y = (s.track.y[k] / STEP + 0.5) * T;
      if (x === lx && y === ly) continue;
      ctx.moveTo(x + 2, y + 6); ctx.arc(x, y + 6, 2, 0, TAU); lx = x; ly = y;
    }
    ctx.fill();
    const p = centre(sim, f.cell), soon = clamp(1 - left / 100), r = 15, tint = f.power > 1 ? heat(f.power)[1] : C.mint;
    const k = 3.5;
    ctx.fillStyle = fade(tint, ready ? (f.power > 1 ? 0.13 : 0.1) : 0.045 + soon * (0.2 + 0.1 * Math.sin(t * 0.6))); ctx.beginPath();
    for (const c of f.cells) ctx.roundRect((c % w) * T + k, Math.floor(c / w) * T + k, T - k * 2, T - k * 2, 9);
    ctx.fill();
    disc(ctx, p.x, p.y, r + 4, fade(C.ink, 0.5));
    ctx.lineCap = 'butt';
    ctx.strokeStyle = fade(tint, 0.22); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
    ctx.strokeStyle = tint; ctx.beginPath(); ctx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(left / LOOP)); ctx.stroke();
    letter(ctx, String(n + 1), p.x, p.y - 5, { size: 10, align: 'center', color: C.mint });
    if (f.power > 1) letter(ctx, `×${f.power}`, p.x + 14, p.y + 11, { size: 9, align: 'center', color: tint, casing: 0.8 });
  });
}

/** Pacing imps never leave their beat, so draw it. */
function drawBeats(ctx: Ctx, sim: Sim, t: number) {
  const { w } = sim.board;
  for (const i of sim.imps) if (i.path.length > 1 && i.diedAt > t) {
    const a = centre(sim, i.path[0]), b = centre(sim, i.path[i.path.length - 1]);
    ctx.setLineDash([1, 9]); line(ctx, [a.x, a.y + 12, b.x, b.y + 12], fade(C.rose, 0.55), 3.5); ctx.setLineDash([]);
    for (const [p, q] of [[a, b], [b, a]]) { const dx = Math.sign(p.x - q.x), dy = Math.sign(p.y - q.y); line(ctx, [p.x + dx * 9 - dy * 5 - dx * 5, p.y + 12 + dy * 9 - dx * 5 - dy * 5, p.x + dx * 9, p.y + 12 + dy * 9, p.x + dx * 9 + dy * 5 - dx * 5, p.y + 12 + dy * 9 + dx * 5 - dy * 5], fade(C.rose, 0.6), 3); }
  }
  void w;
}

function drawSoot(ctx: Ctx, sim: Sim, t: number) {
  const { w } = sim.board;
  for (const b of sim.blasts) if (b.t <= t) b.cells.forEach((c, i) => {
    const a = t - b.t - b.dist[i] * WAVE;
    if (a < 4 || sim.board.tiles[c] !== TILE.floor) return;
    const k = 1 - b.dist[i] / (reachOf(b.power) + 1.5), x = ((c % w) + 0.5) * T, y = (Math.floor(c / w) + 0.5) * T;
    oval(ctx, x + (hash(c, 1) - 0.5) * 18, y + (hash(c, 2) - 0.5) * 18, 20 + k * 18, 16 + k * 15, fade(C.ink, 0.08 + k * 0.26), hash(c, 3) * 3);
  });
}

function drawSlams(ctx: Ctx, sim: Sim, t: number) {
  const { w, h, tiles } = sim.board, king = sim.imps.find(i => i.king)!;
  for (const s of sim.level.slams ?? []) {
    const lead = 80, u = (t - (s.at - lead)) / lead;
    if (u <= 0 || t > s.at + 26 || king.diedAt <= Math.min(t, s.at)) continue;
    const cells: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (tiles[y * w + x] === TILE.floor && (s.rows?.includes(y) || s.cols?.includes(x))) cells.push(y * w + x);
    const landed = t >= s.at, a = landed ? 1 - (t - s.at) / 26 : 0.25 + 0.75 * u;
    ctx.save();
    ctx.beginPath(); for (const c of cells) ctx.rect((c % w) * T, Math.floor(c / w) * T, T, T); ctx.clip();
    if (landed) { ctx.fillStyle = fade(C.cream, a * 0.9); ctx.fillRect(0, 0, w * T, h * T); }
    else {
      ctx.fillStyle = fade(C.hazard, 0.07 + 0.16 * u); ctx.fillRect(0, 0, w * T, h * T);
      ctx.strokeStyle = fade(C.hazard, 0.16 + 0.44 * u); ctx.lineWidth = 9; ctx.lineCap = 'butt'; ctx.beginPath();
      for (let x = -h * T; x < w * T; x += 32) { const q = x + (t * 0.6) % 32; ctx.moveTo(q, h * T); ctx.lineTo(q + h * T, 0); }
      ctx.stroke();
    }
    ctx.restore();
    if (!landed) region(ctx, cells, w, C.hazard, 0, 0.35 + 0.65 * u * (0.7 + 0.3 * Math.sin(t * 0.5)));
  }
}

/** How big a cell's worth of steam is at each stage of its life. */
function billow(a: number, hold: number, end: number): number {
  if (a <= 0 || a >= end) return 0;
  return a < 5 ? backOut(a / 5) : a < hold ? 1 : 1 - smooth((a - hold) / (end - hold));
}

function drawFire(ctx: Ctx, sim: Sim, t: number) {
  const { w } = sim.board, live = sim.blasts.filter(b => b.t <= t && t - b.t < 60);
  if (!live.length) return;
  // Four bands, outermost first. Each band covers less of the blast than the last, so the heat gathers at the origin.
  for (const [size, hold, end, shade, spread] of [[35, 13, 35, 0, 1], [31, 10, 27, 1, 0.88], [30, 7, 20, 2, 0.6]] as const) for (const b of live) {
    const reach = reachOf(b.power), limit = (reach + 0.5) * spread, a0 = t - b.t;
    ctx.beginPath();
    b.cells.forEach((c, i) => {
      const d = b.dist[i], near = clamp((limit - d) / (spread * 1.6)), g = billow(a0 - d * WAVE, hold, end) * lerp(0.35, 1, near);
      if (g <= 0.04 || near <= 0) return;
      const x = ((c % w) + 0.5) * T, y = (Math.floor(c / w) + 0.5) * T;
      for (let k = 0; k < 2; k++) {
        const an = hash(c, k, b.t) * TAU + a0 * 0.05 * (k ? 1 : -1), off = 5 + hash(c, k + 5) * 6, r = size * g * (0.84 + 0.22 * hash(c, k + 9, b.t));
        const px = x + Math.cos(an) * off, py = y + Math.sin(an) * off;
        ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, TAU);
      }
    });
    const tone = heat(b.power)[shade];
    ctx.fillStyle = shade === 0 ? mix(tone, '#4b3853', clamp((a0 - 14) / 20)) : tone;
    ctx.fill();
  }
  ctx.save(); ctx.beginPath();
  sim.board.tiles.forEach((tile, c) => { if (tile === TILE.floor || tile === TILE.grate) ctx.rect((c % w) * T - 0.5, Math.floor(c / w) * T - 0.5, T + 1, T + 1); });
  ctx.clip();
  for (const b of live) {
    const a = t - b.t; if (a > 16) continue;
    const u = a / 16, p = centre(sim, b.cell);
    ctx.strokeStyle = fade(heat(b.power)[2], (1 - u) * 0.8); ctx.lineWidth = 2 + 10 * (1 - u); ctx.beginPath(); ctx.arc(p.x, p.y, lerp(12, (reachOf(b.power) + 0.8) * T, ease(u)), 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

/** Light, wreckage and noise that sit on top of everybody. */
function drawAfter(ctx: Ctx, sim: Sim, t: number, o: SceneOpts) {
  const { w } = sim.board, sec = (at: number) => (t - at) / HZ;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const b of sim.blasts) {
    const a = t - b.t; if (a < 0 || a > 50) continue;
    const p = centre(sim, b.cell), k = a < 5 ? a / 5 : 1 - (a - 5) / 45, R = (reachOf(b.power) + 1.4) * T;
    glow(ctx, p.x, p.y, R * 1.3, heat(b.power)[0], 0.42 * k);
  }
  if (sim.live.popAt > t && sim.snuffedAt > t) { const p = posOf(sim.live, t), pr = clamp(t / LOOP); glow(ctx, p.x, p.y, 58 + pr * 40, pr > 0.6 ? '#ff6a3a' : C.copper, 0.16 + pr * 0.3); }
  ctx.restore();

  // Crates come apart in planks.
  for (const [c, at] of sim.crateGone) {
    const s = sec(at); if (s < 0 || s > 1.3) continue;
    const p = centre(sim, c);
    for (let i = 0; i < 8; i++) {
      const an = (i / 8) * TAU + hash(c, i), d = (1 - Math.exp(-s * 6)) * (26 + hash(c, i, 1) * 38), hop = Math.abs(Math.sin(Math.min(1, s * 1.6) * Math.PI * 1.5)) * 34 * Math.max(0, 1 - s * 1.5);
      ctx.save(); ctx.globalAlpha = clamp((1.3 - s) * 3); ctx.translate(p.x + Math.cos(an) * d, p.y + Math.sin(an) * d * 0.8 - hop); ctx.rotate(an + s * 9 * Math.exp(-s * 2) * (i % 2 ? 1 : -1));
      const L = 9 + hash(c, i, 2) * 9; rect(ctx, -L - 2, -5, L * 2 + 4, 10, C.ink, 3); rect(ctx, -L, -3, L * 2, 6, i % 2 ? C.wood : C.woodLight, 1.5); ctx.restore();
    }
  }
  for (const k of sim.kegs) {
    const s = sec(k.popAt); if (s < 0 || s > 1.1) continue;
    const p = centre(sim, k.cell);
    for (let i = 0; i < 9; i++) {
      const an = (i / 9) * TAU, d = (1 - Math.exp(-s * 6)) * (40 + hash(k.cell, i) * 50), z = Math.max(0, 230 * s - 330 * s * s);
      ctx.save(); ctx.globalAlpha = clamp((1.1 - s) * 3); ctx.translate(p.x + Math.cos(an) * d, p.y + Math.sin(an) * d * 0.8 - z); ctx.rotate(an + s * 11);
      rect(ctx, -10, -5, 20, 10, C.ink, 3); rect(ctx, -8, -3, 16, 6, i % 3 ? '#c8413b' : C.goldDark, 2); ctx.restore();
    }
  }
  // Imps go pop.
  for (const i of sim.imps) if (!i.king) {
    const s = sec(i.diedAt); if (s < 0 || s > 0.9) continue;
    const q = impAt(sim.board, i, i.diedAt), x = (q.x + 0.5) * T, y = (q.y + 0.5) * T;
    if (s < 0.07) { ctx.save(); ctx.translate(x, y + FEET); ctx.scale(1 + s * 6, 1 - s * 5); oval(ctx, 0, -14, 18, 16, '#fff'); ctx.restore(); }
    for (let k = 0; k < 10; k++) {
      const an = (k / 10) * TAU + hash(i.id, k), d = (1 - Math.exp(-s * 7)) * (30 + hash(i.id, k, 1) * 34), r = (5 + hash(i.id, k, 2) * 6) * (1 - ease(s / 0.8));
      disc(ctx, x + Math.cos(an) * d, y + Math.sin(an) * d - s * 22, r + 2.4 * clamp(r), C.ink); disc(ctx, x + Math.cos(an) * d, y + Math.sin(an) * d - s * 22, r, k % 3 ? C.rose : C.roseLight);
    }
    if (i.armor > 1) { const z = Math.max(0, 330 * s - 520 * s * s); ctx.save(); ctx.globalAlpha = clamp((0.9 - s) * 5); ctx.translate(x + s * 34, y - z); ctx.rotate(s * 13); oval(ctx, 0, 0, 20, 11, C.ink); oval(ctx, 0, -1, 17, 8, C.iron); oval(ctx, 0, 0, 12, 4.5, C.ironDark); ctx.restore(); }
  }
  // Lids.
  for (const s of sim.selves) if (s.popAt <= t) {
    const p = centre(sim, s.popCell), u = sec(s.popAt), air = 0.92, f = Math.min(u, air), vx = (hash(s.popCell, s.popAt) - 0.5) * 60;
    const z = 390 * f - 424 * f * f, b2 = u > air && u < air + 0.22 ? Math.sin(((u - air) / 0.22) * Math.PI) * 9 : 0;
    ctx.save(); ctx.translate(p.x + vx * f, p.y + 12 - Math.max(0, z) - b2); ctx.rotate(u < air ? f * 14 * Math.sign(vx || 1) : 0.12 * Math.sign(vx || 1)); drawLid(ctx, !s.live && o.mode !== 'replay'); ctx.restore();
  }
  // Steam hangs about after the heat has gone.
  for (const b of sim.blasts) if (t >= b.t && t - b.t < 100) b.cells.forEach((c, i) => {
    if (hash(c, b.t, 4) < 0.35) return;
    const a = t - b.t - b.dist[i] * WAVE - 9; if (a <= 0 || a > 74) return;
    const u = a / 74, x = ((c % w) + 0.5) * T + (hash(c, 6) - 0.5) * 30 + Math.sin(u * 4 + c) * 5, y = (Math.floor(c / w) + 0.5) * T + (hash(c, 7) - 0.5) * 26 - ease(u) * 44;
    disc(ctx, x, y, 7 + ease(u) * 13, fade(C.steam, 0.34 * (1 - u) * clamp(u * 7)));
  });
  // Rings, stars and the running count.
  for (const b of sim.blasts) {
    const a = t - b.t; if (a < 0 || a > 62) continue;
    const p = centre(sim, b.cell), h = heat(b.power);
    if (a < 9) { const k = Math.sin((a / 9) * Math.PI), n = 8 + b.power * 2; ctx.fillStyle = h[2]; ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const r = (i % 2 ? 0.42 : 1) * (34 + b.power * 13) * k * (0.8 + hash(i, b.t) * 0.4), an = (i / (n * 2)) * TAU + b.t; ctx.lineTo(p.x + Math.cos(an) * r, p.y + Math.sin(an) * r); } ctx.fill(); }
  }
  for (const b of sim.blasts) if (b.power > 1) {
    const a = t - b.t - 2; if (a < 0 || a > 60) continue;
    const p = centre(sim, b.cell), k = backOut(a / 9), size = (15 + b.power * 6) * k;
    letter(ctx, `×${b.power}`, p.x, p.y - size / 2 - 18 - ease(a / 60) * 24, { size, weight: size / 4.6, align: 'center', color: a % 8 < 3 && a < 16 ? '#ffffff' : heat(b.power)[1], casing: 0.55, alpha: clamp((60 - a) / 14) });
  }
  for (const c of sim.clanks) {
    const a = t - c.t, imp = sim.imps[c.imp]; if (a < 0 || a > 74 || imp.diedAt <= t) continue;
    const p = centre(sim, imp.cell), x = imp.king ? p.x + T : p.x, y = imp.king ? p.y + T : p.y;
    for (let i = 0; i < 7; i++) { const an = -Math.PI * hash(c.t, i), d = ease(a / 16) * (30 + hash(i, 3) * 24); if (a < 16) line(ctx, [x + Math.cos(an) * d, y - 14 + Math.sin(an) * d, x + Math.cos(an) * (d + 9 * (1 - a / 16)), y - 14 + Math.sin(an) * (d + 9 * (1 - a / 16))], C.ironLight, 3); }
    // Hold the verdict until the chain has had its say.
    if (a < 18 || sim.blasts.some(b => b.t > c.t && b.t <= t) || sim.clanks.some(o => o !== c && o.imp === c.imp && o.t > c.t && o.t <= t)) continue;
    letter(ctx, c.need ? `needs ×${c.need}` : 'mouth shut', x, y - (imp.king ? 104 : 52) - ease((a - 18) / 56) * 12, { size: imp.king ? 15 : 11, align: 'center', color: C.ironLight, casing: 0.7, alpha: clamp((74 - a) / 12) });
  }
  if (sim.snuffedAt <= t) {
    const a = t - sim.snuffedAt, p = posOf(sim.live, sim.snuffedAt);
    for (let i = 0; i < 9; i++) { const an = (i / 9) * TAU, u = clamp(a / 34); disc(ctx, p.x + Math.cos(an) * 26 * ease(u), p.y - 10 + Math.sin(an) * 16 * ease(u) - u * 20, 9 * (1 - u), fade('#b9aebd', 0.8)); }
    letter(ctx, 'snuffed', p.x, p.y - 62 - ease(a / 30) * 8, { size: 11, align: 'center', color: '#d9cfdd', casing: 0.7 });
  }
  finale(ctx, sim, t);
}

/** The King's last mistake. */
function finale(ctx: Ctx, sim: Sim, t: number) {
  const king = sim.imps.find(i => i.king && i.diedAt <= t);
  if (!king || king.armor < 6) return;
  const p = centre(sim, king.cell), x = p.x + T, y = p.y + T, s = (t - king.diedAt - 34) / HZ;
  if (s < 0) return;
  // Three quick ones across his chest, then all of him.
  for (const [wait, dx, dy, big] of [[0, -40, -30, 0.55], [0.1, 42, -8, 0.6], [0.2, 0, -10, 1.5]] as const) {
    const u = (s - wait) / (0.5 + big * 0.35); if (u <= 0 || u >= 1) continue;
    for (const [k, tone, end] of [[1, '#f0407f', 1], [0.8, '#ffc933', 0.82], [0.56, '#fffbe0', 0.6]] as const) {
      ctx.fillStyle = tone; ctx.beginPath();
      const g = backOut(clamp(u * 5)) * (1 - smooth((u - 0.3) / (end - 0.3))) * big;
      if (g <= 0) continue;
      ctx.arc(x + dx, y + dy, 96 * k * g, 0, TAU);
      for (let i = 0; i < 13; i++) { const an = (i / 13) * TAU + hash(i, 8), d = 96 * k * big * ease(u * 2.4), r = (44 + hash(i, 9) * 26) * k * g; ctx.moveTo(x + dx + Math.cos(an) * d + r, y + dy + Math.sin(an) * d); ctx.arc(x + dx + Math.cos(an) * d, y + dy + Math.sin(an) * d, r, 0, TAU); }
      ctx.fill();
    }
  }
  for (let i = 0; i < 22; i++) {
    const an = (i / 22) * TAU + hash(i), d = (1 - Math.exp(-s * 2.6)) * (120 + hash(i, 1) * 170), z = Math.max(0, (320 + hash(i, 2) * 160) * s - 420 * s * s);
    ctx.save(); ctx.translate(x + Math.cos(an) * d, y + Math.sin(an) * d * 0.7 - z); ctx.rotate(an + s * 8 * Math.exp(-s * 1.2)); const L = 9 + hash(i, 3) * 13;
    rect(ctx, -L - 3, -9, L * 2 + 6, 18, C.ink, 5); rect(ctx, -L, -6, L * 2, 12, ['#6b5f84', '#8c86a6', C.goldDark, '#50466a'][i % 4], 3); ctx.restore();
  }
  // The crown takes the long way down.
  const f = Math.min(s, 1.5), cz = 560 * f - 373 * f * f;
  ctx.save(); ctx.translate(x, y + 30 - Math.max(0, cz)); ctx.rotate(s < 1.5 ? f * 9.42 : 0.12);
  ctx.beginPath(); for (const [a, b] of [[-30, 12], [-35, -18], [-18, -4], [0, -26], [18, -4], [35, -18], [30, 12]]) ctx.lineTo(a, b); ctx.closePath(); ctx.lineJoin = 'round'; ctx.strokeStyle = C.ink; ctx.lineWidth = 8; ctx.stroke(); ctx.fillStyle = C.gold; ctx.fill(); rect(ctx, -30, 5, 60, 7, C.goldDark, 3);
  ctx.restore();
}

