/** Composes a frame: clockwork, room, and as little writing as we can get away with. */
import { ACTS, C, T, TAU, backOut, clamp, disc, ease, fade, glow, hash, lerp, mix, oval, rect, smooth, type Ctx } from '../../../shared/art/ink.ts';
import { drawBackdrop, wash } from './room.ts';
import { drawScene, type SceneMode } from './scene.ts';
import { drawTape } from './tape.ts';
import { cup, drawKettle } from './cast.ts';
import { drawImp, drawKing } from './originals.ts';
import { key, letter, measure } from '../../../shared/art/letters.ts';
import { DOORS, type Door } from '../../../shared/doors.ts';
import { LEVELS } from '../levels.ts';
import { LOOP, type Sim } from '../sim.ts';
import type { Game } from '../game.ts';

export type View = { w: number; h: number; dpr: number; time: number };
const TITLE = 'FULL STEAM AGAIN';
/** One interface unit. Phones held upright get a tighter layout rather than tiny writing. */
export const unit = (w: number, h: number) => (w < h ? Math.min(w / 580, h / 900) : Math.min(w / 960, h / 600));

export function drawFrame(ctx: Ctx, g: Game, v: View) {
  const { w, h, time } = v, u = unit(w, h);
  if (g.phase === 'ending') { drawEnding(ctx, g, v, u); return overlay(ctx, g, v, u); }
  const turn = (g.phase === 'ready' ? 0 : g.t / 60) * 0.42;
  drawBackdrop(ctx, w, h, ACTS[g.leaving?.sim.level.act ?? g.level.act], turn);
  if (g.leaving && g.leaving.sim.level.act !== g.level.act) { ctx.globalAlpha = smooth(1 - g.slide); drawBackdrop(ctx, w, h, ACTS[g.level.act], turn); ctx.globalAlpha = 1; }

  const titleK = g.titleUp ? 1 : 1 - smooth(g.titleGone / 0.8);
  const mode: SceneMode = g.phase === 'ready' ? 'ready' : g.phase === 'rewind' ? 'rewind' : g.phase === 'replay' ? 'replay' : 'run';
  const s = smooth(1 - g.slide);
  if (g.leaving) place(ctx, g.leaving.sim, g.leaving.t, 'replay', g, v, u, 0, -s * w * 1.05);
  place(ctx, g.sim, g.t, mode, g, v, u, titleK, g.leaving ? (1 - s) * w * 1.05 : 0);

  if (g.phase === 'rewind' || (g.phase === 'replay' && g.t > 0 && g.rate > 0 && g.sim.t === g.t)) drawTracking(ctx, w, h, time, g.phase === 'rewind' ? 1 : 0);
  vignette(ctx, w, h);
  if (g.flash > 0) { ctx.fillStyle = fade(C.cream, g.flash * 0.35); ctx.fillRect(0, 0, w, h); }

  drawHeader(ctx, g, v, u, titleK);
  const tapeW = 460 * u, rows = g.level.selves;
  ctx.save(); ctx.translate((w - tapeW) / 2, h - (22 + rows * 13) * u); ctx.scale(u, u); ctx.globalAlpha = 1 - titleK * 0.5;
  drawTape(ctx, g.sim, g.t, 0, 0, 460, { mode: g.phase, time, forecast: g.coming });
  if (g.phase === 'ready' && g.index < 5 && g.wait > 2.4) letter(ctx, 'the clock starts when you do', 14, -26, { size: 8.5, color: C.gold, alpha: clamp((g.wait - 2.4) * 2) });
  ctx.restore();
  drawKeys(ctx, g, v, u);
  if (g.titleUp && g.phase === 'ready' && !g.picking) DOORS.forEach((d, i) => drawDoorSign(ctx, g, d, doorSign(i, w, h, u), u, time));
  overlay(ctx, g, v, u);
}

function place(ctx: Ctx, sim: Sim, t: number, mode: SceneMode, g: Game, { w, h, dpr, time }: View, u: number, titleK: number, dx: number) {
  const b = sim.board, bw = b.w * T, bh = b.h * T;
  const head = sim.level.king ? 98 : 74, top = lerp(head, 190, titleK) * u, bottom = (54 + sim.level.selves * 13) * u;
  const zoom = Math.min((w - 40 * u) / (bw + 20), (h - top - bottom) / (bh + 24), 1.75 * u) * (1 + g.punch);
  const q = g.trauma ** 2 * 13 * u, sx = q * Math.sin(time * 87.3), sy = q * Math.cos(time * 71.9);
  ctx.save();
  ctx.translate(w / 2 + dx + sx, top + (h - top - bottom) / 2 + sy); ctx.rotate(g.trauma ** 2 * 0.012 * Math.sin(time * 63)); ctx.scale(zoom, zoom); ctx.translate(-bw / 2, -bh / 2 - 4);
  // Layer caches are keyed by a steady zoom, so a punch-in doesn't repaint the room.
  const steady = Math.min((w - 40 * u) / (bw + 20), (h - (sim === g.sim && titleK > 0.5 ? 190 : head) * u - bottom) / (bh + 24), 1.75 * u) * dpr;
  drawScene(ctx, sim, t, { mode, time, scale: Math.min(4, Math.round(steady * 20) / 20), hints: sim === g.sim && g.phase !== 'replay' ? g.hints() : [], forecast: sim === g.sim ? g.coming : [] });
  ctx.restore();
}

/** Worn-tape shimmer while time runs backwards. */
function drawTracking(ctx: Ctx, w: number, h: number, time: number, k: number) {
  if (k <= 0) return;
  ctx.fillStyle = fade(C.mint, 0.055); ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 5; i++) { const n = Math.floor(time * 24) + i * 31, y = hash(n) * h, th = 2 + hash(n, 1) * h * 0.02; ctx.fillStyle = fade(i % 2 ? C.mint : C.cream, 0.05 + hash(n, 2) * 0.08); ctx.fillRect(0, y, w, th); }
}

function vignette(ctx: Ctx, w: number, h: number) {
  wash(ctx, 'vignette', w, h, c => {
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.56);
    g.addColorStop(0, 'rgba(10,4,14,0)'); g.addColorStop(1, 'rgba(10,4,14,0.62)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
}

function drawHeader(ctx: Ctx, g: Game, { w, time }: View, u: number, titleK: number) {
  if (g.titleUp || g.titleGone < 1.4) drawTitle(ctx, w / 2, 40 * u, Math.min(46 * u, w / 15.5), time, g.titleUp ? 0 : g.titleGone);
  const k = 1 - titleK, enterK = ease(1 - g.slide);
  if (k > 0.01) {
    const n = `${g.index + 1}`, name = g.level.name, size = 16 * u, gap = 14 * u;
    const nw = measure(n, { size }), tw = measure(name, { size }), x0 = w / 2 - (nw + gap + tw) / 2, y = (20 - (1 - enterK) * 30) * u;
    letter(ctx, n, x0, y, { size, color: C.copper, alpha: k }); letter(ctx, name, x0 + nw + gap, y, { size, alpha: k });
  }
  if (g.phase === 'replay') {
    const on = Math.sin(time * 5) > -0.3;
    if (on) { ctx.fillStyle = C.gold; ctx.beginPath(); const x = w / 2 - 44 * u, y = 49 * u; ctx.moveTo(x, y); ctx.lineTo(x + 11 * u, y + 6 * u); ctx.lineTo(x, y + 12 * u); ctx.fill(); }
    letter(ctx, 'encore', w / 2 + 6 * u, 49.5 * u, { size: 11 * u, align: 'center', color: C.gold });
    return;
  }
  const line = g.toastAge < 4 ? g.toast : g.phase === 'ready' || g.phase === 'run' ? (g.controls.touch && g.index === 0 ? 'drag to walk. tap to blow your top.' : g.level.say?.[Math.min(g.echoes.length, g.level.say.length - 1)] ?? '') : '';
  if (!line) return;
  const a = g.toastAge < 4 ? clamp((4 - g.toastAge) * 2) : clamp(g.phase === 'ready' ? g.wait * 4 + (g.t > 0 ? 1 : 0) : 1) * (1 - g.slide);
  letter(ctx, line, w / 2, lerp(49, 124, titleK) * u, { size: 11.5 * u, align: 'center', color: g.toastAge < 4 ? C.gold : mix(C.cream, '#b79ab8', 0.25), alpha: a });
}

/** Bent copper pipe. Blown sky-high by the first blast. */
export function drawTitle(ctx: Ctx, cx: number, y: number, size: number, time: number, gone: number, text = TITLE) {
  let x = cx - measure(text, { size }) / 2;
  [...text].forEach((ch, i) => {
    const adv = ch === ' ' ? (3.2 / 6) * size : measure(ch, { size }) + (1.7 / 6) * size;
    if (ch !== ' ') {
      const vx = (x - cx) * 1.6 + (hash(i, 1) - 0.5) * 300, vy = -520 - hash(i, 2) * 320, dy = gone ? vy * gone + 1500 * gone * gone : Math.sin(time * 2 + i * 0.5) * size * 0.035;
      ctx.save(); ctx.translate(x + adv / 2 + (gone ? vx * gone : 0), y + size / 2 + dy * (size / 46)); ctx.rotate(gone * (hash(i, 3) - 0.5) * 16);
      const at = (dx: number, d2: number, color: string, weight: number) => letter(ctx, ch, -adv / 2 + (0.85 / 6) * size + dx, -size / 2 + d2, { size, color, weight });
      const wgt = size / 5;
      at(0, size * 0.09, C.ink, wgt * 1.75); at(0, 0, C.ink, wgt * 1.75); at(0, 0, C.copperDark, wgt * 1.12); at(0, -wgt * 0.06, C.copper, wgt * 0.84); at(-wgt * 0.12, -wgt * 0.2, C.copperLight, wgt * 0.24);
      ctx.restore();
      if (!gone && hash(i, 7) < 0.45) for (let k = 0; k < 2; k++) { const u = (time * 0.35 + hash(i, k)) % 1; disc(ctx, x + adv / 2 + Math.sin(u * 5 + i) * size * 0.1, y - size * 0.15 - u * size * 0.7, size * (0.04 + u * 0.13), fade(C.steam, (1 - u) * 0.3)); }
    }
    x += adv;
  });
}

export const touchButtons = (w: number, u: number) => {
  const r = Math.max(22, 22 * u), y = r + 12;
  return [
    { action: 'rooms' as const, label: '*', x: r + 14, y, r }, { action: 'undo' as const, label: '←', x: w - r - 14, y, r }, { action: 'hint' as const, label: '?', x: w - r * 3.4 - 14, y, r },
  ];
};

function drawKeys(ctx: Ctx, g: Game, { w, h }: View, u: number) {
  if (g.picking) return;
  if (g.controls.touch) {
    for (const b of touchButtons(w, u)) {
      if (b.action === 'undo' && !g.echoes.length && g.phase !== 'run') continue;
      if (b.action === 'hint' && g.tries < 2) continue;
      disc(ctx, b.x, b.y, b.r, '#ffffff1f'); letter(ctx, b.label, b.x, b.y - b.r * 0.36, { size: b.r * 0.72, align: 'center' });
    }
    return;
  }
  const size = 8.5 * u, row = (items: [string, string, boolean?][], x: number, right: boolean) => {
    // On narrow screens the tape owns the bottom edge.
    let y = h - (w < 800 * u ? 50 + g.level.selves * 13 : 34) * u;
    for (const [k, label, lit] of items) {
      const kw = Math.max(size * 2.1, measure(k, { size }) + size * 1.3), lw = measure(label, { size });
      const x0 = right ? x - kw - lw - 9 * u : x;
      ctx.globalAlpha = lit ? 1 : 0.5; key(ctx, k, x0, y, lit, size); letter(ctx, label, x0 + kw + 9 * u, y + size * 0.55, { size, color: lit ? C.gold : C.cream }); ctx.globalAlpha = 1;
      y -= 25 * u;
    }
  };
  if (g.phase === 'replay') return row([['X', 'next']], w - 22 * u, true);
  const left: [string, string, boolean?][] = [], right: [string, string, boolean?][] = [];
  if (g.index >= 1) left.push(['X', 'blow']);
  if (g.index >= 3) left.push(['shift', 'hurry', g.controls.hurry || (g.phase === 'run' && g.idle > 0.9)]);
  right.push(['esc', 'rooms']);
  if (g.echoes.length > 1) right.push(['R', 'start over']);
  if (g.tries >= 2) right.push(['H', g.hinting ? 'hide hint' : 'hint', g.tries >= 3 && !g.hinting]);
  if (g.tries >= 4 && g.index < LEVELS.length - 1) right.push(['N', 'skip room']);
  if (!g.sim.won && (g.echoes.length || g.phase === 'run')) right.push(['Z', g.phase === 'run' ? 'scrap this take' : 'take one back', g.toastAge < 4 && g.toast.startsWith('no more')]);
  row(left, 22 * u, false); row(right, w - 22 * u, true);
}

// --- The other doors --------------------------------------------------------------------------

type Box = { x: number; y: number; w: number; h: number };
const SIGNS: Record<Door, { name: string; key: string; line: string; face: string; ink: string; stripe: [string, string] }> = {
  night: { name: 'night shift', key: 'G', line: 'in real time', face: '#22394f', ink: C.gold, stripe: ['#172026', '#d9a92e'] },
  breakfast: { name: 'breakfast', key: 'B', line: 'outrun the fire', face: '#6b2a2c', ink: '#ffe3a3', stripe: ['#f6e7c8', '#c8443c'] },
  kitchen: { name: 'the kitchen', key: 'K', line: 'a first look', face: '#1f4b52', ink: '#a8ecd8', stripe: ['#16343a', '#3f8f92'] },
};
/** The lit signs on the title: stacked in the corner, or in a row on a phone held upright. */
export function doorSign(i: number, w: number, h: number, u: number): Box {
  const dw = 178 * u, dh = 40 * u, gap = 10 * u;
  return w < h ? { x: w / 2 + (i - 1) * (dw + gap) - dw / 2, y: h - 122 * u, w: dw, h: dh } : { x: 20 * u, y: h - 58 * u - (DOORS.length - 1 - i) * (dh + gap), w: dw, h: dh };
}
function drawDoorSign(ctx: Ctx, g: Game, door: Door, d: Box, u: number, time: number) {
  const s = SIGNS[door], beat = 0.5 + 0.5 * Math.sin(time * 3 + d.y);
  rect(ctx, d.x - 3 * u, d.y - 3 * u, d.w + 6 * u, d.h + 6 * u, C.ink, 12 * u);
  rect(ctx, d.x, d.y, d.w, d.h, s.face, 9 * u); stripes(ctx, d.x, d.y + d.h - 6 * u, d.w, 6 * u, u, s.stripe);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(ctx, d.x + d.w - 18 * u, d.y + 10 * u, 36 * u, '#ff8a3c', 0.2 + 0.25 * beat); ctx.restore();
  ctx.save(); ctx.translate(d.x + d.w - 18 * u, d.y + d.h - 5 * u); ctx.scale(0.7 * u, 0.7 * u); mascot(ctx, door, time); ctx.restore();
  let x = d.x + 9 * u;
  if (!g.controls.touch) x += key(ctx, s.key, x, d.y + 8 * u, true, 8.5 * u) + 8 * u;
  letter(ctx, s.name, x, d.y + 12 * u, { size: 11 * u, color: s.ink });
}
/** Who you'll meet there, standing on (0, 0). */
function mascot(ctx: Ctx, door: Door, time: number) {
  if (door === 'night') drawImp(ctx, { time, id: 52, asleep: false, dir: 3, armor: 1, flinch: 0 });
  else if (door === 'kitchen') drawKettle(ctx, { face: 2, side: -1, walk: 0, moving: false, pressure: 0.05, time });
  else popcorn(ctx, 0, -14 - Math.abs(Math.sin(time * 3)) * 5, 13, 3);
}
function popcorn(ctx: Ctx, x: number, y: number, r: number, seed: number) {
  const puffs = [[-0.55, 0.1, 0.62], [0.55, 0.05, 0.6], [0, -0.55, 0.66], [0.08, 0.45, 0.58]] as const;
  ctx.save(); ctx.translate(x, y); ctx.rotate(hash(seed, 9) * 6);
  for (const [a, b, s] of puffs) disc(ctx, a * r, b * r, s * r + r * 0.16, C.ink);
  for (const [a, b, s] of puffs) { disc(ctx, a * r, b * r, s * r, '#f3dba0'); disc(ctx, a * r - r * 0.1, b * r - r * 0.12, s * r * 0.74, '#fff6df'); }
  disc(ctx, 0, 0, r * 0.2, '#e0a33e'); ctx.restore();
}
function stripes(ctx: Ctx, x: number, y: number, w: number, h: number, u: number, [under, over]: [string, string]) {
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, [0, 0, 8 * u, 8 * u]); ctx.clip(); ctx.fillStyle = under; ctx.fillRect(x, y, w, h); ctx.fillStyle = over; ctx.beginPath();
  for (let s = -h; s < w + h; s += 14 * u) { ctx.moveTo(x + s, y + h); ctx.lineTo(x + s + 7 * u, y + h); ctx.lineTo(x + s + 7 * u + h, y); ctx.lineTo(x + s + h, y); }
  ctx.fill(); ctx.restore();
}
function drawDoorTile(ctx: Ctx, door: Door, on: boolean, r: { x: number; y: number; s: number; w: number }, u: number, time: number) {
  const m = r.s / 66, s = SIGNS[door], night = door === 'night';
  if (on) rect(ctx, r.x - 5 * u, r.y - 5 * u, r.w + 10 * u, r.s + 10 * u, C.gold, 17 * u);
  rect(ctx, r.x, r.y, r.w, r.s, night ? '#2a1a22' : s.face, 13 * u); stripes(ctx, r.x, r.y + r.s - 10 * m, r.w, 10 * m, u, s.stripe);
  ctx.save(); ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.s, 13 * u); ctx.clip();
  ctx.globalCompositeOperation = 'lighter'; glow(ctx, r.x + r.w - (night ? 62 : 30) * m, r.y + r.s * 0.7, (night ? 130 : 80) * m, '#e8602a', night ? 0.55 : 0.4); ctx.globalCompositeOperation = 'source-over';
  if (night) {
    ctx.save(); ctx.translate(r.x + r.w - 62 * m, r.y + r.s + 26 * m); ctx.scale(0.62 * m, 0.62 * m); drawKing(ctx, { time, armor: 6, stage: 0, flinch: 0, jump: 0, gape: on ? 1 : 0, lookX: -1, lookY: 0, dying: 0 }); ctx.restore();
    for (const [k, asleep, dir] of [[166, false, 3], [132, true, 1]] as const) { ctx.save(); ctx.translate(r.x + r.w - k * m, r.y + r.s - 9 * m); ctx.scale(0.95 * m, 0.95 * m); drawImp(ctx, { time, id: k, asleep, dir, armor: 1, flinch: 0 }); ctx.restore(); }
  } else { ctx.save(); ctx.translate(r.x + r.w - 32 * m, r.y + r.s - 9 * m); ctx.scale(m, m); mascot(ctx, door, time); ctx.restore(); }
  ctx.restore();
  letter(ctx, s.name, r.x + 16 * m, r.y + 16 * m, { size: 14 * m, color: s.ink }); letter(ctx, s.line, r.x + 16 * m, r.y + 37 * m, { size: 8.5 * m, color: C.cream, alpha: 0.8 });
}

// --- Rooms --------------------------------------------------------------------------------------

export function roomTile(g: Game, i: number, w: number, h: number, u: number) {
  const s = Math.min(66 * u, w / 8.2), gap = 14 * u, cols = g.columns, n = LEVELS.length, rows = Math.ceil(n / cols) + 1, W = cols * s + (cols - 1) * gap;
  const x0 = w / 2 - W / 2, y0 = h / 2 - (rows * s + (rows - 1) * gap) / 2, row = (k: number) => y0 + k * (s + gap);
  // Past the last room: the night shift, as wide as what's left of the row, then the other two side by side underneath.
  if (i > n) { const half = (W - gap) / 2; return { x: x0 + (i - n - 1) * (half + gap), y: row(rows - 1), s, w: half }; }
  const x = x0 + (i % cols) * (s + gap);
  return { x, y: row(Math.floor(i / cols)), s, w: i === n ? x0 + W - x : s };
}
function overlay(ctx: Ctx, g: Game, { w, h, time }: View, u: number) {
  if (!g.picking) return;
  ctx.fillStyle = fade(C.ink, 0.94); ctx.fillRect(0, 0, w, h);
  letter(ctx, 'rooms', w / 2, 62 * u, { size: 26 * u, align: 'center', color: C.copper });
  LEVELS.forEach((l, i) => {
    const { x, y, s } = roomTile(g, i, w, h, u), open = g.save.finished || i <= g.save.reached, done = g.save.done.includes(i), on = i === g.pick, act = ACTS[l.act];
    if (on) rect(ctx, x - 5 * u, y - 5 * u, s + 10 * u, s + 10 * u, C.gold, 17 * u);
    rect(ctx, x, y, s, s, open ? act.top : '#2c2030', 13 * u); rect(ctx, x, y + s * 0.76, s, s * 0.24, open ? act.face : '#241a28', [0, 0, 13 * u, 13 * u]);
    letter(ctx, String(i + 1), x + s / 2, y + s * 0.25, { size: s * 0.3, align: 'center', color: open ? C.cream : '#57465c' });
    if (done) for (let k = 0; k < Math.min(5, l.selves); k++) disc(ctx, x + s / 2 + (k - (Math.min(5, l.selves) - 1) / 2) * s * 0.15, y + s * 0.88, s * 0.045, C.gold);
  });
  DOORS.forEach((d, i) => drawDoorTile(ctx, d, g.pick === LEVELS.length + i, roomTile(g, LEVELS.length + i, w, h, u), u, time));
  const door = DOORS[g.pick - LEVELS.length];
  if (door) {
    const about = door === 'night' ? g.nightBest ? `no rewinds. best ${Math.floor(g.nightBest / 60)}:${(g.nightBest % 60).toFixed(1).padStart(4, '0')}` : 'five floors, no rewinds'
      : door === 'breakfast' ? g.breakfastBest ? `pour, whistle, run. best ${g.breakfastBest}` : 'pour a line, whistle, run' : 'six of the rooms, on film';
    letter(ctx, SIGNS[door].name, w / 2, h - 84 * u, { size: 16 * u, align: 'center', color: SIGNS[door].ink });
    letter(ctx, about, w / 2, h - 54 * u, { size: 10 * u, align: 'center', color: C.mint });
    return;
  }
  const l = LEVELS[g.pick];
  letter(ctx, l.name, w / 2, h - 84 * u, { size: 16 * u, align: 'center' });
  letter(ctx, l.selves === 1 ? 'just you' : `${l.selves} of you`, w / 2, h - 54 * u, { size: 10 * u, align: 'center', color: C.mint });
}

// --- Tea ----------------------------------------------------------------------------------------

function drawEnding(ctx: Ctx, g: Game, { w, h, time }: View, u: number) {
  const act = ACTS[1], a = g.endingAge;
  drawBackdrop(ctx, w, h, act, a * 0.12);
  const floorY = h * 0.5;
  rect(ctx, 0, floorY, w, h, act.floor); rect(ctx, 0, floorY - 5 * u, w, 7 * u, act.rim);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; glow(ctx, w / 2, h * 0.72, 420 * u, C.copper, 0.34); ctx.restore();
  const n = Math.min(64, Math.max(8, g.save.pops)), per = 13, z = 1.35 * u;
  for (let i = n - 1; i >= 0; i--) {
    const row = Math.floor(i / per), col = i % per, inRow = Math.min(per, n - row * per), depth = 1 - row * 0.09;
    const tx = w / 2 + (col - (inRow - 1) / 2) * 62 * u * depth + (row % 2) * 20 * u, ty = h * 0.8 - row * 36 * u, late = 0.6 + i * 0.05 + hash(i) * 0.3, k = ease((a - late) / 1.3);
    if (k <= 0) continue;
    const from = i % 2 ? w + 80 * u : -80 * u, x = lerp(from, tx, k), there = k >= 0.995;
    ctx.save(); ctx.translate(x, ty); ctx.scale(z * depth, z * depth); oval(ctx, 0, 0, 17, 6, fade(C.ink, 0.4));
    drawKettle(ctx, { face: there ? 2 : from < tx ? 1 : 3, side: from < tx ? 1 : -1, walk: x / (40 * u), moving: !there, pressure: 0.05, time: time + i * 0.21, echo: true, happy: there && Math.sin(time * 1.5 - i * 0.35) > 0.72 });
    ctx.restore();
  }
  const hero = backOut((a - 0.2) / 0.6);
  if (hero > 0) {
    ctx.save(); ctx.translate(w / 2, h * 0.93); ctx.scale(2.5 * u * hero, 2.5 * u * hero); oval(ctx, 0, 0, 19, 7, fade(C.ink, 0.45));
    drawKettle(ctx, { face: 2, side: 1, walk: 0, moving: false, pressure: 0.08, time, happy: Math.sin(time * 1.1) > 0.4 });
    ctx.save(); ctx.translate(0, -48 + Math.sin(time * 2.6) * 0.5); ctx.rotate(-0.12); ctx.beginPath(); for (const [x, y] of [[-12, 4], [-14, -9], [-7, -3], [0, -12], [7, -3], [14, -9], [12, 4]]) ctx.lineTo(x, y); ctx.closePath(); ctx.lineJoin = 'round'; ctx.strokeStyle = C.ink; ctx.lineWidth = 4.5; ctx.stroke(); ctx.fillStyle = C.gold; ctx.fill(); ctx.restore();
    ctx.restore();
    for (const k of [-1, 1, -2, 2]) { ctx.save(); ctx.translate(w / 2 + k * 78 * u, h * 0.955); ctx.scale(1.9 * u * hero, 1.9 * u * hero); oval(ctx, 0, 0, 12, 4, fade(C.ink, 0.4)); cup(ctx, time, k + 5); ctx.restore(); }
  }
  letter(ctx, 'Tea is served', w / 2, 52 * u - (1 - backOut((a - 0.5) / 0.7)) * 140 * u, { size: 44 * u, align: 'center', color: C.gold, casing: 0.45, weight: 8.5 * u, wave: i => Math.sin(time * 2.4 + i * 0.5) * 3 * u });
  const s = g.save, mins = Math.floor(s.seconds / 60), secs = Math.floor(s.seconds % 60), lines = [`you blew your top ${s.pops} times`, `longest chain ×${s.chain}`, `${mins} min ${secs} s. it felt like eight`];
  lines.forEach((t, i) => letter(ctx, t, w / 2, (122 + i * 24) * u, { size: 11.5 * u, align: 'center', alpha: clamp((a - 1.4 - i * 0.5) * 2) }));
  if (a > 4) { const kw = key(ctx, 'X', w / 2 - 92 * u, 208 * u, Math.sin(time * 4) > 0, 9 * u); letter(ctx, 'put the kettle on again', w / 2 - 92 * u + kw + 10 * u, 213 * u, { size: 9 * u, color: C.copperLight }); }
  vignette(ctx, w, h);
  void LOOP; void TAU;
}
