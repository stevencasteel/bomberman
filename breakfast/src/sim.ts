/**
 * The rules, with no pictures in them. Sixty ticks a second, no randomness from outside, so a match can be replayed.
 *
 * Everything that burns is the same idea: fire spreading over a fine grid. A bomb is fire that spreads over anything
 * for a little way; a trail is fire that spreads over whatever is wet, for as far as it's wet.
 */
export const HZ = 60;
export const W = 11, H = 8;
/** Grid sites to a cell. */
export const N = 8;
export const GW = W * N, GH = H * N, SITES = GW * GH;
/** One letter a cell, as in kitchen/blender/duel.py. */
export const MAP = [
  ' uuuuuuuuu ',
  ' uuuuMuuuu ',
  ' uuuuuuuuu ',
  '  r     r  ',
  'llrlllllrll',
  'lllllllllll',
  'lllmlllmlll',
  'lllllllllll',
];
export const HIGH = 1.1, TOP = 2.7, FOOT = 4.5;
/** Sugar lumps: cover until somebody blows it up. */
const SUGAR = [[3, 0], [7, 0], [3, 2], [7, 2], [4, 4], [6, 4], [0, 6], [10, 6], [5, 5], [5, 7]];

export const WATER = 1, COFFEE = 2;
export const FUSE = 5.5 * HZ, MAX_BOMBS = 2, LIVES = 3;
export const DOWN = 1.7 * HZ, SAFE = 3.1 * HZ;
/** How far a bomb reaches by itself, in cells. */
export const REACH = 1.55;
export const WHISTLE = { kettle: 9, pot: 26 };
const RADIUS = 0.34, SPEED = 3.7, POT_SPEED = 3.25, TANK = 3.4 * HZ;
/** Sites the fire crosses each tick, along a trail and out of a bomb. */
const RUN = 1, BURST = 2;
const DRY = 26 * HZ;

export type Pad = { x: number; y: number; bomb: boolean; pour: boolean; whistle: boolean };
export type Body = {
  who: 'kettle' | 'pot'; x: number; y: number; vx: number; vy: number; face: number; lives: number; tank: number; pouring: boolean; walked: number;
  /** Tick of the last hit, and which way it threw them. */
  hitAt: number; hitDir: number; whistleAt: number; blowsAt: number; droppedAt: number; splashAt: number;
};
export type Bomb = { id: number; who: Body['who']; x: number; y: number; at: number; due: number };
export type Puff = { x: number; y: number; at: number; big: number; coffee: boolean; core: number };
/** The first row is everybody's; the second belongs to breakfast (feast.ts). */
export type Event = { t: number; kind: 'drop' | 'bang' | 'whistle' | 'hit' | 'sugar' | 'fizz' | 'splash' | 'win' | 'nothing'
  | 'pop' | 'tier' | 'bank' | 'spoilt' | 'land' | 'treat' | 'gulp' | 'spill' | 'bell' | 'gold' | 'thud' | 'shave' | 'fling'; who?: Body['who']; x: number; y: number; n?: number };

export const solid = (cx: number, cy: number) => { const c = MAP[cy]?.[cx] ?? ' '; return c === ' ' || c === 'm' || c === 'M'; };
const kind = (cx: number, cy: number) => MAP[cy]?.[cx] ?? ' ';
/** How high the floor is. Cell (0, 0) is centred on (0, 0). */
export function floorAt(x: number, y: number) {
  const c = kind(Math.round(x), Math.round(y)); if (c === 'r' || c === ' ') return HIGH * (1 - Math.min(1, Math.max(0, (y - TOP) / (FOOT - TOP))));
  return y < 2.6 ? HIGH : 0;
}
export const siteOf = (x: number, y: number) => { const i = Math.floor((x + 0.5) * N), j = Math.floor((y + 0.5) * N); return i < 0 || j < 0 || i >= GW || j >= GH ? -1 : i + j * GW; };
export const siteX = (s: number) => ((s % GW) + 0.5) / N - 0.5;
export const siteY = (s: number) => (Math.floor(s / GW) + 0.5) / N - 0.5;
export const cellOf = (s: number) => Math.floor((s % GW) / N) + Math.floor(Math.floor(s / GW) / N) * W;

/** Which sites you can stand or spill on, and which neighbours each one touches. Ramps have sides; trays have rims. */
const open = new Uint8Array(SITES), ramp = new Uint8Array(SITES); export const links: number[][] = [];
{
  for (let s = 0; s < SITES; s++) {
    const cx = Math.floor((s % GW) / N), cy = Math.floor(Math.floor(s / GW) / N), c = kind(cx, cy); open[s] = c === ' ' ? 0 : 1; ramp[s] = c === 'r' ? 1 : 0;
    if (c === 'm' || c === 'M') { const dx = siteX(s) - cx, dy = siteY(s) - cy; if (dx * dx + dy * dy < 0.44 * 0.44) open[s] = 0; }
  }
  for (let s = 0; s < SITES; s++) {
    const out: number[] = []; links.push(out); if (!open[s]) continue; const i = s % GW, j = Math.floor(s / GW);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj, n = a + b * GW; if ((!di && !dj) || a < 0 || b < 0 || a >= GW || b >= GH || !open[n]) continue;
      if (Math.abs(floorAt(siteX(s), siteY(s)) - floorAt(siteX(n), siteY(n))) < 0.25) out.push(n);
    }
  }
}
export const isOpen = (s: number) => s >= 0 && open[s] === 1;
/** Can you step from one cell to the next? The sides of a ramp say no. */
export function joined(ax: number, ay: number, bx: number, by: number) {
  if (solid(bx, by)) return false; const a = kind(ax, ay), b = kind(bx, by); return ax === bx || (a === 'r') === (b === 'r');
}

export class Sim {
  t = 0;
  readonly kettle: Body; readonly pot: Body;
  bombs: Bomb[] = []; puffs: Puff[] = []; events: Event[] = [];
  /** 1 wet to 0 dry, and what with. */
  readonly wet = new Float32Array(SITES); readonly brew = new Uint8Array(SITES);
  /** When each site last went from dry to wet. */
  readonly wetAt = new Float64Array(SITES).fill(-1e9);
  /** Got there by running downhill. Pouring on it makes it fresh again, or going down a ramp you'd be walking on water older than you are. */
  private readonly ran = new Uint8Array(SITES);
  /** When each site last had fire on it. */
  readonly burnt = new Float64Array(SITES).fill(-1e9);
  /** When anything last burned at all. */
  lastFire = -1e9;
  readonly sugar = new Map<number, number>();
  over: Body['who'] | null = null; overAt = Infinity;
  protected fires: { front: number[]; left: number; core: number; seen: Set<number> | null; x: number; y: number }[] = [];
  protected nextId = 1; private seed: number;

  constructor(seed = 1) {
    this.seed = seed;
    const body = (who: Body['who'], x: number, y: number, face: number): Body => ({ who, x, y, vx: 0, vy: 0, face, lives: LIVES, tank: 1, pouring: false, walked: 0, hitAt: -1e9, hitDir: 0, whistleAt: -1e9, blowsAt: Infinity, droppedAt: -1e9, splashAt: -1e9 });
    this.kettle = body('kettle', 1, 7, Math.PI / 2); this.pot = body('pot', 9, 0, -Math.PI / 2);
    for (const [x, y] of SUGAR) this.sugar.set(x + y * W, Infinity);
  }
  random() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  has(cell: number) { return this.sugar.get(cell) === Infinity; }
  blocked(cx: number, cy: number) { return solid(cx, cy) || this.has(cx + cy * W); }
  other(b: Body) { return b === this.kettle ? this.pot : this.kettle; }
  down(b: Body) { return this.t - b.hitAt < DOWN; }
  safe(b: Body) { return this.t - b.hitAt < SAFE; }
  bombsOf(b: Body) { return this.bombs.filter(o => o.who === b.who); }
  /** Where what you're pouring lands. */
  spout(b: Body) { const r = this.lip(b); return { x: b.x + Math.sin(b.face) * r, y: b.y + Math.cos(b.face) * r }; }
  protected say(kind: Event['kind'], x: number, y: number, who?: Body['who'], n?: number) { this.events.push({ t: this.t, kind, x, y, who, n }); }
  /** What the two of them have in their pockets. Breakfast has treats that change these. */
  protected top(b: Body): number { return b.who === 'kettle' ? SPEED : POT_SPEED; }
  protected drag() { return 0.86; }
  protected tankOf(b: Body) { void b; return TANK; }
  protected refill(b: Body) { void b; return 1 / 0.8; }
  protected maxBombs(b: Body) { void b; return MAX_BOMBS; }
  protected fuse() { return FUSE; }
  /** Ticks for a bomb to go off once fire touches it. */
  protected quick() { return 3; }
  protected lip(b: Body): number { return b.who === 'kettle' ? 0.74 : 0.70; }
  /** How near fire has to be to hurt, in sites, and for how many ticks after it's been. */
  protected skin(b: Body): [number, number] { void b; return [2.3, 7]; }

  step(kettle: Pad, pot: Pad) {
    this.t++;
    if (this.events.length > 60) this.events.splice(0, 30);
    this.act(this.kettle, this.over ? NONE : kettle); this.act(this.pot, this.over ? NONE : pot);
    this.jostle();
    for (const b of [...this.bombs]) if (this.t >= b.due) this.bang(b);
    this.run(); this.dribble(); this.burn(this.kettle); this.burn(this.pot);
    if (this.t % 30 === 0) this.puffs = this.puffs.filter(p => this.t - p.at < 110);
  }

  protected act(b: Body, pad: Pad) {
    b.pouring = false;
    if (this.down(b) || (b.lives <= 0)) { b.vx *= 0.86; b.vy *= 0.86; this.slide(b, b.vx, b.vy); b.blowsAt = Infinity; return; }
    const len = Math.hypot(pad.x, pad.y), top = this.top(b) / HZ * (pad.pour && b.tank > 0 ? this.drag() : 1), winding = b.blowsAt < Infinity ? 0.25 : 1;
    const tx = len > 0.2 ? pad.x / Math.max(1, len) * top * winding : 0, ty = len > 0.2 ? pad.y / Math.max(1, len) * top * winding : 0, k = (len > 0.2 ? 0.30 : 0.38) * this.grip(b); b.vx += (tx - b.vx) * k; b.vy += (ty - b.vy) * k;
    if (len > 0.2) { const want = Math.atan2(pad.x, pad.y); let d = want - b.face; d = Math.atan2(Math.sin(d), Math.cos(d)); b.face += d * 0.26; }
    const x = b.x, y = b.y; this.slide(b, b.vx, b.vy); const went = Math.hypot(b.x - x, b.y - y); b.walked += went;
    if (went > 0.02 && this.t - b.splashAt > 14) { const s = siteOf(b.x, b.y); if (s >= 0 && this.wet[s] > 0.3) { b.splashAt = this.t; this.say('splash', b.x, b.y, b.who); } }

    if (pad.bomb && this.t - b.droppedAt > 12) {
      const cx = Math.round(b.x), cy = Math.round(b.y); b.droppedAt = this.t;
      if (this.bombsOf(b).length < this.maxBombs(b) && !this.bombs.some(o => Math.hypot(o.x - b.x, o.y - b.y) < 0.5)) { this.bombs.push({ id: this.nextId++, who: b.who, x: cx + (b.x - cx) * 0.4, y: cy + (b.y - cy) * 0.4, at: this.t, due: this.t + this.fuse() }); this.say('drop', b.x, b.y, b.who); } else this.say('nothing', b.x, b.y, b.who);
    }
    if (pad.pour && b.tank > 0 && this.t - b.droppedAt > 4) { b.pouring = true; b.tank = Math.max(0, b.tank - 1 / this.tankOf(b)); this.spill(b); } else if (!pad.pour) b.tank = Math.min(1, b.tank + this.refill(b) / this.tankOf(b));
    if (pad.whistle && b.blowsAt === Infinity && this.t - b.whistleAt > 24) { b.whistleAt = this.t; b.blowsAt = this.t + WHISTLE[b.who]; this.say('whistle', b.x, b.y, b.who); }
    if (this.t >= b.blowsAt) { b.blowsAt = Infinity; this.bombsOf(b).forEach((o, i) => { o.due = Math.min(o.due, this.t + i * 6); }); }
  }

  protected slide(b: Body, dx: number, dy: number) {
    const clear = (x: number, y: number) => {
      const c0 = Math.round(x), onRamp = kind(c0, Math.round(y)) === 'r';
      for (let cy = Math.round(y - RADIUS); cy <= Math.round(y + RADIUS); cy++) for (let cx = Math.round(x - RADIUS); cx <= Math.round(x + RADIUS); cx++) {
        const nx = Math.max(cx - 0.5, Math.min(cx + 0.5, x)), ny = Math.max(cy - 0.5, Math.min(cy + 0.5, y)); if (Math.hypot(nx - x, ny - y) >= RADIUS - 1e-6) continue;
        if (this.blocked(cx, cy)) return false;
        // Ramps are walled at the sides: from the ramp you may only leave by the ends.
        if (cx !== c0 && (kind(cx, cy) === 'r') !== onRamp && (cy === 3 || cy === 4)) return false;
      }
      return true;
    };
    // Bump a corner and you're eased round it, so nobody gets stuck on a doorway.
    const ease = 0.05;
    if (clear(b.x + dx, b.y)) b.x += dx; else if (Math.abs(dy) < Math.abs(dx) * 0.5) { const m = Math.round(b.y) - b.y; if (Math.abs(m) > 0.01 && Math.abs(m) < 0.42 && !this.blocked(Math.round(b.x) + Math.sign(dx), Math.round(b.y)) && clear(b.x, b.y + Math.sign(m) * Math.min(ease, Math.abs(m)))) b.y += Math.sign(m) * Math.min(ease, Math.abs(m)); }
    if (clear(b.x, b.y + dy)) b.y += dy; else if (Math.abs(dx) < Math.abs(dy) * 0.5) { const m = Math.round(b.x) - b.x; if (Math.abs(m) > 0.01 && Math.abs(m) < 0.48 && !this.blocked(Math.round(b.x), Math.round(b.y) + Math.sign(dy)) && clear(b.x + Math.sign(m) * Math.min(ease, Math.abs(m)), b.y)) b.x += Math.sign(m) * Math.min(ease, Math.abs(m)); }
  }

  /** Tin against tin: they can shove, but not stand in the same place. */
  protected jostle() {
    const a = this.kettle, b = this.pot, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= 0.72 || a.lives <= 0 || b.lives <= 0 || Math.abs(floorAt(a.x, a.y) - floorAt(b.x, b.y)) > 0.5) return;
    const k = Math.min(0.06, (0.72 - d) * 0.5), nx = d > 1e-3 ? dx / d : 1, ny = d > 1e-3 ? dy / d : 0; this.slide(a, -nx * k, -ny * k); this.slide(b, nx * k, ny * k);
  }

  protected spill(b: Body) {
    const p = this.spout(b), home = siteOf(b.x, b.y), brew = b.who === 'kettle' ? WATER : COFFEE; if (home < 0) return;
    // Pour out as far as the spout reaches, stopping at whatever is in the way.
    let x = b.x, y = b.y, last = home; for (let i = 1; i <= 8; i++) { const qx = b.x + (p.x - b.x) * i / 8, qy = b.y + (p.y - b.y) * i / 8, s = siteOf(qx, qy); if (s < 0 || !open[s] || this.has(cellOf(s)) || Math.abs(floorAt(siteX(s), siteY(s)) - floorAt(siteX(last), siteY(last))) > 0.3) break; x = qx; y = qy; last = s; }
    const still = Math.hypot(b.vx, b.vy) < 0.012, r = still ? 0.36 : 0.27, h = floorAt(x, y);
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const sx = x + i / N, sy = y + j / N, d = Math.hypot(i, j) / N, s = siteOf(sx, sy); if (d > r || s < 0 || !open[s] || this.has(cellOf(s)) || Math.abs(floorAt(sx, sy) - h) > 0.3) continue; if (this.wet[s] < 0.12 || this.ran[s]) this.wetAt[s] = this.t; this.wet[s] = 1; this.ran[s] = 0; this.brew[s] = brew; }
  }

  /** Ramps drain downhill; everything dries in the end. */
  protected dribble() {
    if (this.t % 3 === 0) for (let s = SITES - GW - 1; s >= 0; s--) if (ramp[s] && this.wet[s] > 0.35) {
      const below = s + GW; if (this.wet[below] < 0.35 && open[below] && !this.has(cellOf(below)) && (ramp[below] || siteY(below) < 5.2)) { if (this.wet[below] < 0.12) { this.wetAt[below] = this.t; this.ran[below] = 1; } this.wet[below] = this.wet[s] * 0.985; this.brew[below] = this.brew[s]; }
    }
    if (this.t % 6 === 0) for (let s = 0; s < SITES; s++) if (this.wet[s] > 0) this.wet[s] = Math.max(0, this.wet[s] - 6 / DRY);
  }

  protected bang(b: Bomb) {
    this.bombs = this.bombs.filter(o => o !== b); this.say('bang', b.x, b.y, b.who); const s = siteOf(b.x, b.y); if (s < 0) return;
    this.fires.push({ front: [s], left: Math.round(REACH * N), core: this.t, seen: new Set([s]), x: b.x, y: b.y }); this.touch(s, 1, this.t, true);
  }

  protected touch(s: number, big: number, core: number, bomb: boolean) {
    const x = siteX(s), y = siteY(s), coffee = this.wet[s] > 0.2 && this.brew[s] === COFFEE; this.wet[s] = 0; this.burnt[s] = this.lastFire = this.t;
    const i = s % GW, j = Math.floor(s / GW), key = (i * 7 + j * 13) % (bomb ? 7 : 5); if (key === 0) this.puffs.push({ x, y, at: this.t, big, coffee, core });
    for (const b of this.bombs) if (b.due > this.t + this.quick() && Math.hypot(b.x - x, b.y - y) < 0.36 && Math.abs(floorAt(b.x, b.y) - floorAt(x, y)) < 0.4) b.due = this.t + this.quick();
  }
  protected smash(cell: number) { if (this.has(cell)) { this.sugar.set(cell, this.t); this.say('sugar', cell % W, Math.floor(cell / W)); } }

  protected run() {
    for (const f of this.fires) {
      const bomb = f.seen !== null;
      for (let k = 0; k < (bomb ? BURST : RUN); k++) {
        if (!f.front.length || f.left <= 0) break; const next: number[] = [], add = new Set<number>();
        const spread = (s: number) => { for (const n of links[s]) {
          if (add.has(n)) continue; const cell = cellOf(n);
          if (this.has(cell)) { this.smash(cell); continue; }
          // Sugar takes the force out of it.
          if (this.sugar.get(cell) === this.t) continue;
          if (bomb) { if (f.seen!.has(n) || Math.hypot(siteX(n) - f.x, siteY(n) - f.y) > REACH) continue; f.seen!.add(n); } else if (this.wet[n] < 0.12) continue;
          add.add(n); next.push(n);
        } };
        for (const s of f.front) spread(s);
        // Fire loves going downhill.
        if (!bomb) for (const s of [...next]) if (ramp[s] && f.front.some(q => q < s - GW / 2)) { const n = s + GW; if (n < SITES && this.wet[n] >= 0.12 && !add.has(n)) { add.add(n); next.push(n); } }
        for (const s of next) { if (bomb && this.wet[s] >= 0.12) this.light(s); this.touch(s, bomb ? 1 - 0.5 * (1 - f.left / (REACH * N)) : 0.55, f.core, bomb); }
        f.front = next; if (bomb) f.left--;
      }
    }
    this.fires = this.fires.filter(f => f.front.length && f.left > 0);
  }
  /** A bomb has reached something wet: let it run on by itself. */
  protected light(s: number) { const f = this.fires.find(o => o.seen === null && o.core === this.t); if (f) f.front.push(s); else { this.fires.push({ front: [s], left: 1e9, core: this.t, seen: null, x: 0, y: 0 }); this.say('fizz', siteX(s), siteY(s)); } }
  /** Every site with fire on it that could still go somewhere. */
  protected alight(): Iterable<number> { return this.fires.flatMap(f => f.front); }
  /** Is anything still running along a trail? For the sound of it. */
  get running() { return this.fires.reduce((n, f) => n + (f.seen === null ? f.front.length : 0), 0); }

  /** Where the front of each running trail is, for lighting it. */
  heads() { return this.fires.filter(f => f.seen === null && f.front.length).map(f => { let x = 0, y = 0; for (const s of f.front) { x += siteX(s); y += siteY(s); } return { x: x / f.front.length, y: y / f.front.length }; }); }

  /** How much say your feet have: 1 on the ground, next to nothing in the air. */
  protected grip(b: Body): number { void b; return 1; }
  /** Does what happened here burn this one? */
  protected scalds(b: Body, s: number, hot: number) { void b; return this.t - this.burnt[s] <= hot; }
  protected burn(b: Body) {
    if (this.safe(b) || b.lives <= 0 || this.over) return; const h = floorAt(b.x, b.y), [skin, hot] = this.skin(b);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const s = siteOf(b.x + i / N, b.y + j / N); if (s < 0 || Math.hypot(i, j) > skin || !this.scalds(b, s, hot) || Math.abs(floorAt(siteX(s), siteY(s)) - h) > 0.4) continue;
      let ax = 0, ay = 0; for (const p of this.puffs) if (this.t - p.at < 14) { const d = Math.hypot(p.x - b.x, p.y - b.y); if (d < 1.4) { ax += (b.x - p.x) / (d + 0.2); ay += (b.y - p.y) / (d + 0.2); } }
      const d = Math.hypot(ax, ay) || 1; b.hitDir = Math.atan2(ax, ay); b.vx = ax / d * 0.10; b.vy = ay / d * 0.10; b.hitAt = this.t; b.lives--; b.pouring = false; b.tank = 1; this.say('hit', b.x, b.y, b.who);
      if (b.lives <= 0) { this.over = this.other(b).who; this.overAt = this.t; this.say('win', b.x, b.y, this.over); }
      return;
    }
  }

  /**
   * What would burn if every bomb went off now (or only these ones), site by site: 0 safe, 1 inside a blast, 2 on a wire.
   * The rival thinks with it, and the wet floor glows with it.
   */
  forecast(bombs = this.bombs, out = new Uint8Array(SITES)) {
    out.fill(0); const line: number[] = [], pending = bombs.map(b => ({ b, done: false })), wetFrom = (s: number) => { if (this.wet[s] >= 0.12 && out[s] !== 2) { out[s] = 2; line.push(s); } };
    const blast = (b: Bomb) => { const s0 = siteOf(b.x, b.y); if (s0 < 0) return; const seen = new Set([s0]); let front = [s0]; while (front.length) { const next: number[] = []; for (const s of front) { if (!out[s]) out[s] = 1; wetFrom(s); for (const n of links[s]) if (!seen.has(n) && !this.has(cellOf(n)) && Math.hypot(siteX(n) - b.x, siteY(n) - b.y) <= REACH) { seen.add(n); next.push(n); } } front = next; } };
    for (const p of pending) { p.done = true; blast(p.b); }
    // Whatever is already alight will get wherever it's going.
    for (const s of this.alight()) for (const n of links[s]) wetFrom(n);
    while (line.length) { const s = line.pop()!; for (const n of links[s]) if (!this.has(cellOf(n))) wetFrom(n); if (bombs !== this.bombs) for (const b of this.bombs) if (!pending.some(p => p.b === b) && Math.hypot(b.x - siteX(s), b.y - siteY(s)) < 0.36) { pending.push({ b, done: true }); blast(b); } }
    return out;
  }
}
export const NONE: Pad = { x: 0, y: 0, bomb: false, pour: false, whistle: false };
