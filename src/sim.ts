/**
 * The rules, with no DOM in sight.
 *
 * A Sim is one eight-second loop. It replays every past self (a recorded Track), adds one live self,
 * and lets everybody blow their top. Everything that happens is written to append-only logs stamped
 * with the tick it happened on, so the renderer can draw the loop at any time `t`, forwards or backwards.
 */
import type { Level } from './levels.ts';

export const HZ = 60;
/** One loop: eight seconds, which is also four bars at 120 BPM. */
export const LOOP = 8 * HZ;
/** Ticks to walk one cell. */
export const STEP = 10;
/** Ticks for a blast to spread one cell further. */
export const WAVE = 2;
/** Ticks a cell stays scalding after the wave arrives. */
export const LINGER = 10;
/** Beat between being caught in a blast and going off yourself. */
export const LINK = 5;
/** Popping this close ahead of an incoming wave still counts as being caught by it. */
const GRACE = 12;
/** Ticks for a walking imp to cross one cell. */
export const PACE = 24;
/** The King keeps his mouth shut until he has stomped, then gapes for a bar. */
export const GAPE = 120;
/** Chains can outlive the loop by a moment. */
export const LOG_TICKS = LOOP + 240;
const NEVER = Infinity;

/** A blast of power P reaches P + 1 steps. Steam flows around corners. */
export const reachOf = (power: number) => power + 1;

export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;

export const TILE = { wall: 0, floor: 1, grate: 2, pipe: 3, void: 4 } as const;
export type Tile = 0 | 1 | 2 | 3 | 4;

/** A recorded self. Positions are in tenths of a cell, one entry per tick. */
export type Track = { x: Int16Array; y: Int16Array; face: Uint8Array; end: number; cell: number };

export type Self = {
  track: Track;
  live: boolean;
  /** Tick this self went off in *this* timeline (chains can make it earlier than recorded). */
  popAt: number;
  power: number;
  popCell: number;
  primedAt: number;
  primedPower: number;
  chain: number;
};
export type Imp = {
  id: number; cell: number; size: number; armor: number; king: boolean;
  /** Patrol cells, walked back and forth. Length 1 means asleep on the job. */
  path: number[]; offset: number;
  diedAt: number; killPower: number;
};
export type Keg = { cell: number; primedAt: number; primedPower: number; popAt: number; chain: number };
export type Blast = { t: number; cell: number; power: number; cells: number[]; dist: number[]; chain: number; link: number; self: number };
/** A blast that wasn't enough. `need` 0 means strength wasn't the problem. */
export type Clank = { t: number; imp: number; need: number };
export type Note =
  | { kind: 'pop'; power: number; cell: number } | { kind: 'crate'; cell: number } | { kind: 'kill'; imp: number }
  | { kind: 'clank'; imp: number } | { kind: 'step' } | { kind: 'bump' } | { kind: 'snuff' }
  | { kind: 'gate'; open: boolean } | { kind: 'plate' } | { kind: 'slam' } | { kind: 'win' };

export type Input = { held: readonly Dir[]; tap: Dir | null; pop: boolean };
export const IDLE: Input = { held: [], tap: null, pop: false };

export type Board = {
  w: number; h: number; tiles: Uint8Array; start: number;
  crates: number[]; plates: { cell: number; id: number }[]; gates: { cell: number; id: number }[];
  twin: Map<number, number>;
  kegs: number[];
  imps: Omit<Imp, 'diedAt' | 'killPower'>[];
};

const boards = new WeakMap<Level, Board>();

export function boardOf(level: Level): Board {
  const cached = boards.get(level);
  if (cached) return cached;
  const rows = level.map, h = rows.length, w = Math.max(...rows.map(r => r.length));
  const b: Board = {
    w, h, tiles: new Uint8Array(w * h).fill(TILE.void), start: -1,
    crates: [], plates: [], gates: [], twin: new Map(), kegs: [], imps: [],
  };
  const pipes = new Map<string, number>();
  const walkers: { cell: number; dir: Dir }[] = [];
  const impAt = (cell: number, armor: number) => b.imps.push({ id: b.imps.length, cell, size: 1, armor, king: false, path: [cell], offset: 0 });
  rows.forEach((row, y) => [...row.padEnd(w)].forEach((ch, x) => {
    const c = y * w + x;
    b.tiles[c] = ch === ' ' ? TILE.void : ch === '#' ? TILE.wall : ch === ':' ? TILE.grate : TILE.floor;
    if (ch === '@') b.start = c;
    else if (ch === '+') b.crates.push(c);
    else if (ch === 'k') b.kegs.push(c);
    else if (ch === 'o') impAt(c, 1);
    else if (ch >= '2' && ch <= '9') impAt(c, +ch);
    else if ('^>v<'.includes(ch)) walkers.push({ cell: c, dir: '^>v<'.indexOf(ch) as Dir });
    else if (ch >= 'a' && ch <= 'c') b.plates.push({ cell: c, id: ch.charCodeAt(0) - 97 });
    else if (ch >= 'A' && ch <= 'C') b.gates.push({ cell: c, id: ch.charCodeAt(0) - 65 });
    else if (ch >= 'p' && ch <= 'r') {
      b.tiles[c] = TILE.pipe;
      const other = pipes.get(ch);
      if (other === undefined) pipes.set(ch, c);
      else { b.twin.set(c, other); b.twin.set(other, c); }
    }
  }));
  // Walkers pace the straight run of open floor they stand on.
  const blocked = (c: number) => b.tiles[c] !== TILE.floor || b.crates.includes(c) || b.kegs.includes(c)
    || b.gates.some(g => g.cell === c) || b.imps.some(i => i.cell === c);
  for (const { cell, dir } of walkers) {
    const d = DX[dir] + DY[dir] * w;
    let lo = cell, hi = cell;
    while (!blocked(lo - d)) lo -= d;
    while (!blocked(hi + d)) hi += d;
    const path: number[] = [];
    for (let c = lo; ; c += d) { path.push(c); if (c === hi) break; }
    b.imps.push({ id: b.imps.length, cell, size: 1, armor: 1, king: false, path, offset: path.indexOf(cell) });
  }
  if (level.king) {
    const c = level.king.y * w + level.king.x;
    b.imps.push({ id: b.imps.length, cell: c, size: 3, armor: level.king.armor, king: true, path: [c], offset: 0 });
  }
  boards.set(level, b);
  return b;
}

/** Where a pacing imp is at time t, in cells (fractional along its path). */
export function impAt(b: Board, imp: { path: number[]; offset: number }, t: number): { x: number; y: number; dir: Dir | -1 } {
  const n = imp.path.length - 1;
  const at = (i: number) => ({ x: imp.path[i] % b.w, y: Math.floor(imp.path[i] / b.w) });
  if (n === 0) return { ...at(0), dir: -1 };
  const span = 2 * n;
  const s = (((imp.offset + Math.max(0, t) / PACE) % span) + span) % span;
  const back = s >= n, u = back ? span - s : s;
  const i = Math.min(n - 1, Math.floor(u)), f = u - i, p = at(i), q = at(i + 1);
  const dx = (q.x - p.x) * (back ? -1 : 1), dy = (q.y - p.y) * (back ? -1 : 1);
  return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, dir: (dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? 2 : 0) as Dir };
}

export class Sim {
  readonly level: Level;
  readonly board: Board;
  t = 0;
  selves: Self[] = [];
  imps: Imp[];
  kegs: Keg[];
  blasts: Blast[] = [];
  clanks: Clank[] = [];
  crateGone = new Map<number, number>();
  /** Bitmask of open gates, per tick. */
  gateLog = new Uint8Array(LOG_TICKS + 1);
  snuffedAt = NEVER;
  snuffedBy: 'imp' | 'slam' | null = null;
  wonAt = NEVER;
  /** What happened on the latest tick, for sound and feel. Never read by the rules. */
  notes: Note[] = [];

  private from: number; private to: number; private prog = 0; private face: Dir = 2;
  private queued: Dir | null = null; private queueAge = 0;
  private hotPower: Int8Array; private hotUntil: Float64Array; private hotChain: Int32Array;
  private crates: Set<number>;
  private chains = 0;
  private mask = 0;
  private readonly solid: Set<number>;

  /** `alone` runs the past selves with nobody live, which is how the game knows what is about to happen. */
  constructor(level: Level, echoes: readonly Track[], alone = false) {
    this.level = level;
    const b = this.board = boardOf(level), n = b.w * b.h;
    this.imps = b.imps.map(i => ({ ...i, diedAt: NEVER, killPower: 0 }));
    this.kegs = b.kegs.map(cell => ({ cell, primedAt: NEVER, primedPower: 0, popAt: NEVER, chain: -1 }));
    this.crates = new Set(b.crates);
    this.hotPower = new Int8Array(n);
    this.hotUntil = new Float64Array(n).fill(-1);
    this.hotChain = new Int32Array(n).fill(-1);
    this.solid = new Set(this.imps.flatMap(i => (i.path.length === 1 ? this.bodyOf(i) : [])));
    const self = (track: Track, live: boolean): Self =>
      ({ track, live, popAt: NEVER, power: 0, popCell: -1, primedAt: NEVER, primedPower: 0, chain: -1 });
    for (const e of echoes) this.selves.push(self(e, false));
    const track: Track = {
      x: new Int16Array(LOG_TICKS + 1), y: new Int16Array(LOG_TICKS + 1), face: new Uint8Array(LOG_TICKS + 1),
      end: NEVER, cell: b.start,
    };
    this.selves.push(self(track, true));
    this.from = this.to = b.start;
    if (alone) this.live.popAt = -1;
    this.record();
    this.gateLog[0] = this.mask = this.gateMask();
  }

  get live() { return this.selves[this.selves.length - 1]; }
  get liveCell() { return this.cellOf(this.live); }
  get liveDone() { return this.live.popAt <= this.t || this.snuffedAt <= this.t; }
  get won() { return this.wonAt <= this.t; }
  gaping(t = this.t) { return !this.level.slams || this.level.slams.some(s => t >= s.at && t < s.at + GAPE); }

  /** Nothing left to happen: everyone has gone off and the last wave has landed. */
  get settled() {
    if (this.snuffedAt <= this.t) return true;
    return this.selves.every(s => s.popAt <= this.t)
      && this.kegs.every(k => k.primedAt === NEVER || k.popAt <= this.t)
      && this.blasts.every(b => b.t + reachOf(b.power) * WAVE + LINGER < this.t);
  }

  cellOf(s: Self, t = this.t): number {
    const i = Math.min(t, s.popAt, s.track.end);
    return Math.round(s.track.y[i] / STEP) * this.board.w + Math.round(s.track.x[i] / STEP);
  }
  bodyOf(i: { cell: number; size: number }): number[] {
    if (i.size === 1) return [i.cell];
    const out: number[] = [];
    for (let y = 0; y < i.size; y++) for (let x = 0; x < i.size; x++) out.push(i.cell + y * this.board.w + x);
    return out;
  }

  gateOpen(cell: number): boolean {
    const g = this.board.gates.find(o => o.cell === cell);
    return !g || (this.mask >> g.id & 1) === 1;
  }

  walkable(cell: number): boolean {
    return this.board.tiles[cell] === TILE.floor && !this.crates.has(cell) && this.gateOpen(cell)
      && !(this.solid.has(cell) && this.imps.some(i => i.diedAt > this.t && i.path.length === 1 && this.bodyOf(i).includes(cell)))
      && !this.kegs.some(k => k.cell === cell && k.popAt > this.t);
  }

  /** Every cell steam of this power would fill from here right now, with its distance in steps. */
  flood(origin: number, power: number): { cells: number[]; dist: number[] } {
    const { w, tiles, twin } = this.board, reach = reachOf(power);
    const cells = [origin], dist = [0], seen = new Set(cells);
    const king = this.imps.find(i => i.king && i.diedAt > this.t), body = king ? this.bodyOf(king) : [];
    const add = (c: number, d: number) => { if (!seen.has(c)) { seen.add(c); cells.push(c); dist.push(d); } };
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i], d = dist[i];
      if (c !== origin && (this.crates.has(c) || body.includes(c))) continue;
      const other = twin.get(c);
      if (other !== undefined) add(other, d);
      if (d >= reach) continue;
      for (let k = 0; k < 4; k++) {
        const n = c + DX[k] + DY[k] * w;
        if (tiles[n] === TILE.wall || tiles[n] === TILE.void || !this.gateOpen(n)) continue;
        add(n, d + 1);
      }
    }
    return { cells, dist };
  }

  step(input: Input) {
    if (this.t >= LOG_TICKS) return;
    this.notes = [];
    this.t++;
    const t = this.t, live = this.live;
    if (!this.liveDone && live.primedAt === NEVER) this.walk(input);
    this.record();

    const mask = this.gateMask(), before = this.mask;
    this.gateLog[t] = this.mask = mask;
    if (mask !== before) this.notes.push({ kind: 'gate', open: (mask & ~before) !== 0 });

    // Whoever is due goes off. Past selves first, so the live one tends to end up as the last, loudest link.
    this.selves.forEach((s, i) => {
      if (s.popAt <= t || this.snuffedAt <= t) return;
      if (s.primedAt <= t) return this.popSelf(i, s.primedPower);
      if (s.primedAt !== NEVER) return;
      if (s.live ? input.pop || t >= LOOP : t >= s.track.end) {
        // If a wave is about to arrive anyway, let it do the honours: that's a link, not a second start.
        if (!this.incoming(this.cellOf(s))) this.popSelf(i, 1);
      }
    });
    for (const k of this.kegs) if (k.popAt > t && k.primedAt <= t) {
      k.popAt = t;
      this.blast(k.cell, k.primedPower, k.chain, -1);
    }

    this.spread();
    this.scald();
    this.hazards();

    if (this.wonAt === NEVER && this.imps.every(i => i.diedAt <= t)) { this.wonAt = t; this.notes.push({ kind: 'win' }); }
  }

  private walk({ held, tap }: Input) {
    const { w } = this.board;
    if (tap !== null) { this.queued = tap; this.queueAge = 0; } else if (this.queued !== null && ++this.queueAge > STEP) this.queued = null;
    if (this.from !== this.to) {
      const back = ((this.face + 2) % 4) as Dir;
      if ((held[0] === back || tap === back) && this.prog < STEP - 1) {
        [this.from, this.to] = [this.to, this.from];
        this.prog = STEP - this.prog;
        this.face = back; this.queued = null;
      }
    } else {
      const wishes: Dir[] = this.queued !== null && !held.includes(this.queued) ? [this.queued, ...held] : [...held];
      if (!wishes.length) return;
      const go = wishes.find(d => this.walkable(this.from + DX[d] + DY[d] * w));
      this.queued = null;
      if (go === undefined) {
        if (this.face !== wishes[0]) { this.face = wishes[0]; this.notes.push({ kind: 'bump' }); }
        return;
      }
      this.face = go;
      this.to = this.from + DX[go] + DY[go] * w;
    }
    this.prog++;
    if (this.prog >= STEP) {
      this.from = this.to; this.prog = 0;
      this.notes.push({ kind: 'step' });
      if (this.board.plates.some(p => p.cell === this.from)) this.notes.push({ kind: 'plate' });
    }
  }

  private record() {
    const { w } = this.board, tr = this.live.track, x = this.from % w, y = Math.floor(this.from / w);
    tr.x[this.t] = x * STEP + (this.to % w - x) * this.prog;
    tr.y[this.t] = y * STEP + (Math.floor(this.to / w) - y) * this.prog;
    tr.face[this.t] = this.face;
  }

  private gateMask(): number {
    let mask = 0;
    for (const p of this.board.plates)
      if (this.selves.some(s => s.popAt > this.t && this.snuffedAt > this.t && this.cellOf(s) === p.cell)) mask |= 1 << p.id;
    // A gate never closes on the live kettle.
    for (const g of this.board.gates) if (!this.liveDone && (this.from === g.cell || this.to === g.cell)) mask |= 1 << g.id;
    return mask;
  }

  /** Is a wave already on its way to this cell? */
  private incoming(cell: number): boolean {
    return this.blasts.some(b => {
      const i = b.cells.indexOf(cell);
      if (i < 0) return false;
      const due = b.t + b.dist[i] * WAVE - this.t;
      return due >= 0 && due <= GRACE;
    });
  }

  private popSelf(i: number, power: number) {
    const s = this.selves[i];
    s.popAt = this.t; s.power = power;
    s.popCell = s.live ? this.liveCell : this.cellOf(s);
    if (s.live) { s.track.end = this.t; s.track.cell = s.popCell; }
    this.blast(s.popCell, power, s.chain, i);
    s.chain = this.blasts[this.blasts.length - 1].chain;
  }

  private blast(cell: number, power: number, chain: number, self: number) {
    const id = chain < 0 ? this.chains++ : chain;
    this.blasts.push({ t: this.t, cell, power, ...this.flood(cell, power), chain: id, link: power, self });
    this.notes.push({ kind: 'pop', power, cell });
  }

  /** Move every wavefront on, breaking crates and marking cells hot. */
  private spread() {
    const t = this.t;
    for (const b of this.blasts) {
      if (b.t + reachOf(b.power) * WAVE < t) continue;
      b.cells.forEach((c, i) => {
        if (b.t + b.dist[i] * WAVE !== t) return;
        if (this.hotUntil[c] < t || this.hotPower[c] < b.power) { this.hotPower[c] = b.power; this.hotChain[c] = b.chain; }
        this.hotUntil[c] = t + LINGER;
        if (this.crates.delete(c)) { this.crateGone.set(c, t); this.notes.push({ kind: 'crate', cell: c }); }
        for (const imp of this.imps) if (imp.path.length === 1 && imp.diedAt > t && this.bodyOf(imp).includes(c)) this.hit(imp, b.power);
      });
    }
  }

  private hit(imp: Imp, power: number) {
    const t = this.t, shut = imp.king && !this.gaping();
    if (power >= imp.armor && !shut) {
      imp.diedAt = t; imp.killPower = power;
      this.notes.push({ kind: 'kill', imp: imp.id });
    } else if (!this.clanks.some(c => c.imp === imp.id && t - c.t < 8)) {
      this.clanks.push({ t, imp: imp.id, need: shut ? 0 : imp.armor });
      this.notes.push({ kind: 'clank', imp: imp.id });
    }
  }

  /** Anything standing in hot steam goes off (selves, kegs) or goes away (imps). */
  private scald() {
    const t = this.t, { w } = this.board;
    const hot = (c: number) => this.hotUntil[c] >= t;
    for (const s of this.selves) if (s.popAt > t && s.primedAt === NEVER && this.snuffedAt > t) {
      const c = s.live ? this.liveCell : this.cellOf(s);
      if (hot(c)) { s.primedAt = t + LINK; s.primedPower = this.hotPower[c] + 1; s.chain = this.hotChain[c]; }
    }
    for (const k of this.kegs) if (k.primedAt === NEVER && hot(k.cell)) {
      k.primedAt = t + LINK; k.primedPower = this.hotPower[k.cell] + 1; k.chain = this.hotChain[k.cell];
    }
    for (const imp of this.imps) if (imp.path.length > 1 && imp.diedAt > t) {
      const p = impAt(this.board, imp, t), c = Math.round(p.y) * w + Math.round(p.x);
      if (hot(c)) this.hit(imp, this.hotPower[c]);
    }
  }

  /** The live kettle can be snuffed out; past selves already know how their eight seconds went. */
  private hazards() {
    const t = this.t, live = this.live;
    for (const s of this.level.slams ?? []) if (s.at === t) this.notes.push({ kind: 'slam' });
    if (this.liveDone || live.primedAt !== NEVER) return;
    const x = live.track.x[t] / STEP, y = live.track.y[t] / STEP;
    for (const imp of this.imps) if (imp.path.length > 1 && imp.diedAt > t) {
      const p = impAt(this.board, imp, t);
      if (Math.abs(p.x - x) + Math.abs(p.y - y) < 0.62) this.snuff('imp');
    }
    const cell = this.liveCell, cx = cell % this.board.w, cy = Math.floor(cell / this.board.w);
    if (this.imps.some(i => i.king && i.diedAt > t))
      for (const s of this.level.slams ?? []) if (t >= s.at && t < s.at + 8 && (s.rows?.includes(cy) || s.cols?.includes(cx))) this.snuff('slam');
  }

  private snuff(by: 'imp' | 'slam') {
    if (this.snuffedAt !== NEVER) return;
    this.snuffedAt = this.t; this.snuffedBy = by;
    this.notes.push({ kind: 'snuff' });
  }
}

export type Forecast = { at: number; power: number; cell: number; cells: number[]; dist: number[] };
/** What every past self will do if the live one stays out of it. */
export function forecast(level: Level, echoes: readonly Track[]): Forecast[] {
  const sim = new Sim(level, echoes, true);
  while (!sim.settled && sim.t < LOG_TICKS) sim.step(IDLE);
  return echoes.map((_, i) => {
    const b = sim.blasts.find(o => o.self === i)!;
    return { at: b.t, power: b.power, cell: b.cell, cells: b.cells, dist: b.dist };
  });
}
