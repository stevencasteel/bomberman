/**
 * Breakfast. The blast doesn't just run down your water: it follows you, for as long as you keep pouring.
 *
 * Set a line going and it closes in until it's a certain time behind you, then hangs there. Everything it passes pops and
 * joins the chain, the chain is worth more the longer it gets, and the gap gets shorter. Stop pouring and step off, and it
 * burns out and you keep the lot. Let it catch you and the lot is burnt.
 */
import { H, HZ, N, REACH, SITES, Sim, W, cellOf, floorAt, isOpen, joined, links, siteOf, siteX, siteY, solid, type Body, type Bomb, type Pad } from './sim.ts';
import { SERVINGS, TUNE, type Serving } from './servings.ts';

export type Kernel = { id: number; x: number; y: number; vx: number; vy: number; /** Tick it lands, or landed. */ born: number; /** Tick it goes off. */ due: number; /** How far it has rolled, for turning it. */ rolled: number; gold: boolean };
export type Corn = { id: number; x: number; y: number; at: number; /** Which link of the chain it was, from 1, and how many pieces it's worth. */ link: number; worth: number; gold: boolean; fate: 'waiting' | 'bowl' | 'burnt'; /** Tick it left for the bowl, or went black. */ gone: number };
export type TreatKind = 'tank' | 'boots' | 'ball' | 'butter';
export type Treat = { id: number; kind: TreatKind; x: number; y: number; at: number; taken: number };
export type Perks = Record<TreatKind, number>;
export type Chain = { links: number; worth: number; tier: number; at: number; /** Last tick anything was burning. */ last: number; /** Tick you got off by a whisker, if you have. */ shaved: number };
/** A lump on its way down, and the tick it lands. */
export type Falling = { cell: number; at: number };
type Inside = { corn: number; gold: number; treat?: TreatKind };
export const PLAIN: Perks = { tank: 0, boots: 0, ball: 0, butter: 0 };

export class Feast extends Sim {
  readonly serving: Serving; readonly index: number; readonly perks: Perks;
  kernels: Kernel[] = []; corn: Corn[] = []; treats: Treat[] = [];
  /** What's in the bowl this serving, and ticks left on the clock. */
  got = 0; left: number; chain: Chain | null = null; best = 0;
  /** Is the coffee pot here, and how many kernels has it swallowed? */
  readonly guest: boolean; belly = 0; gulpAt = -1e9;
  /** Lumps on their way down, and the tick each one still standing landed (0 if it was there all along). */
  falling: Falling[] = []; readonly landed = new Map<number, number>(); /** When a chain last went in the bowl. */ bankedAt = -1e9;
  /** Tick you were last thrown by a bomb. Till you land, fire goes by underneath. */
  flungAt = -1e9; private readonly blast = new Float64Array(SITES).fill(-1e9);
  private readonly inside = new Map<number, Inside>(); private readonly front = new Map<number, number>(); private rainAt = 0; private lumpAt = 0; private goldAt = TUNE.goldAt * HZ; private bellyGold = 0; private ids = 1;

  constructor(seed = 1, index = 0, perks: Perks = PLAIN) {
    super(seed); this.index = index; this.perks = { ...perks }; const s = this.serving = SERVINGS(index); this.left = s.seconds * HZ; this.guest = s.pot; this.pot.lives = 99; if (!s.pot) { this.pot.x = 9; this.pot.y = 0; }
    this.sugar.clear(); for (const [x, y, what] of s.lumps) this.put(x + y * W, 0, what);
    for (const [x, y, n] of s.heaps) this.drop(x, y, n, 0);
  }

  // --- What it's worth and how close it runs ---
  get tier() { return this.chain?.tier ?? 1; }
  tierAt(n: number) { let k = 1; const near = TUNE.butter ** this.perks.butter; for (const at of TUNE.tiers) if (n >= Math.round(at * near)) k++; return k; }
  /** What the next piece is worth: 1, 2, 4, 8, 12. The number to show. */
  get times() { return TUNE.times[this.tier - 1]; }
  /** How old water has to be before the fire will take it, in ticks. This is the whole chase. */
  gap(n = this.chain?.links ?? 0) { const k = Math.min(1, n / TUNE.gapOver); return Math.round(TUNE.gapFrom + (this.serving.gap - TUNE.gapFrom) * k); }
  /** Is anything still alight, or about to go off? */
  get burning() { return this.front.size > 0 || this.fires.length > 0 || this.kernels.some(k => k.due < Infinity); }

  protected override top(b: Body) { return b.who === 'kettle' ? TUNE.speed * (1 + 0.09 * this.perks.boots) : TUNE.potSpeed * (1 - 0.018 * this.belly); }
  protected override drag() { return TUNE.drag; }
  protected override tankOf(b: Body) { return b.who === 'kettle' ? TUNE.tank * HZ * (1 + 0.35 * this.perks.tank) : 6 * HZ; }
  /** The pot can't top itself up while there's fire about, so nothing burns for ever. */
  protected override refill(b: Body) { return b.who === 'kettle' ? TUNE.refill : this.chain ? 0 : 2; }
  protected override maxBombs(b: Body) { return b.who === 'kettle' ? 2 + this.perks.ball : 0; }
  /** Pour closer to your feet than in a duel, so a tight corner doesn't leave a spur for the fire to jump across; and you can be nearer the fire than you'd think. The pot can't. */
  protected override lip(b: Body) { return b.who === 'kettle' ? TUNE.lip : 0.62; }
  protected override skin(b: Body): [number, number] { return b.who === 'kettle' ? [TUNE.skin, 4] : [this.belly < 5 ? 2.2 : 2.9, 7]; }
  /** One left in the fire's way takes a moment to come to the boil, so you can be gone. */
  protected override quick() { return TUNE.quick; }
  /** Your own bombs don't burn you: they throw you, the way you're steering if you are. It's only what's following you that burns. */
  get aloft() { return this.t - this.flungAt < TUNE.aloft; }
  protected override grip(b: Body) { return b === this.kettle && this.aloft ? TUNE.grip : 1; }
  protected override scalds(b: Body, s: number, hot: number) { return super.scalds(b, s, hot) && (b !== this.kettle || (!this.aloft && this.burnt[s] !== this.blast[s])); }
  protected override touch(s: number, big: number, core: number, bomb: boolean) { super.touch(s, big, core, bomb); if (bomb) this.blast[s] = this.t; }
  /** In the air you bounce off things. */
  protected override slide(b: Body, dx: number, dy: number) { const x = b.x, y = b.y; super.slide(b, dx, dy); if (b !== this.kettle || !this.aloft) return; if (Math.abs(b.x - x) < Math.abs(dx) * 0.3) b.vx *= -0.7; if (Math.abs(b.y - y) < Math.abs(dy) * 0.3) b.vy *= -0.7; }
  private fling(x: number, y: number) {
    const k = this.kettle, dx = k.x - x, dy = k.y - y, d = Math.hypot(dx, dy); if (d > REACH || this.down(k) || Math.abs(floorAt(k.x, k.y) - floorAt(x, y)) > 0.5) return;
    const v = Math.hypot(k.vx, k.vy), go = v > 0.02 ? 1.4 : 0; let ax = (d > 0.05 ? dx / d : 0) + (go ? k.vx / v * go : 0), ay = (d > 0.05 ? dy / d : d ? 0 : 1) + (go ? k.vy / v * go : 0); const a = Math.hypot(ax, ay) || 1; ax /= a; ay /= a; k.vx = ax * TUNE.fling; k.vy = ay * TUNE.fling; k.hitDir = Math.atan2(ax, ay); this.flungAt = this.t; this.say('fling', k.x, k.y, 'kettle');
  }
  /** Yours wait for the whistle. */
  protected override fuse() { return Infinity; }

  override step(kettle: Pad, pot: Pad) {
    super.step(kettle, pot); this.roll(); this.cook(); this.eat(); this.tally();
    if (this.over) return; if (this.left > 0) { this.left--; if (this.left === 0) this.say('bell', 0, 0); }
    if (this.left > 0) { this.rain(); this.restock(); } else if (!this.chain && this.kettle.blowsAt === Infinity && !this.bombs.some(b => b.due < Infinity)) { this.over = this.got >= this.serving.need ? 'kettle' : 'pot'; this.overAt = this.t; this.say('win', this.kettle.x, this.kettle.y, this.over); }
  }

  // --- Kernels ---
  /** A handful, dropped from above, landing round about there. */
  drop(x: number, y: number, n: number, after: number, wide = 0.26 + n * 0.035) {
    for (let i = 0, tries = 0; i < n && tries < n * 12; tries++) {
      const a = this.random() * 6.283, r = Math.sqrt(this.random()) * wide, kx = x + Math.cos(a) * r, ky = y + Math.sin(a) * r, s = siteOf(kx, ky); if (!isOpen(s) || this.has(cellOf(s)) || Math.abs(floorAt(kx, ky) - floorAt(x, y)) > 0.3) continue;
      this.kernels.push({ id: this.ids++, x: kx, y: ky, vx: 0, vy: 0, born: after ? this.t + after + i * 3 : 0, due: Infinity, rolled: 0, gold: false }); i++;
    }
  }
  private rain() {
    if (this.t >= this.goldAt) { this.goldAt = this.t + TUNE.goldEvery * HZ; if (!this.kernels.some(k => k.gold)) { const c = this.away(2.5); if (c >= 0) { this.drop(c % W, Math.floor(c / W), 1, 45, 0.1); const k = this.kernels[this.kernels.length - 1]; if (k.born === this.t + 45) k.gold = true; } } }
    // More comes down while you've a chain going, so there's always somewhere to be heading.
    const hot = (this.chain?.links ?? 0) > 5; if (this.t < this.rainAt || this.kernels.length >= this.serving.keep + (hot ? 6 : 0)) return; this.rainAt = this.t + (hot ? TUNE.rainHot : TUNE.rainEvery); const c = this.away(1.5); if (c >= 0) this.drop(c % W, Math.floor(c / W), TUNE.handful, 40);
  }
  /** An open spot a fair way from you. */
  private away(least: number) { const m = this.kettle; let best = -1, far = -1; for (let i = 0; i < 8; i++) { const x = Math.floor(this.random() * W), y = Math.floor(this.random() * H), d = Math.hypot(x - m.x, y - m.y); if (this.blocked(x, y) || (y > 2 && y < 5) || d < least || this.falling.some(f => f.cell === x + y * W)) continue; const v = Math.min(3, d) + this.random() * 3; if (v > far) { far = v; best = x + y * W; } } return best; }

  // --- Lumps ---
  /** What's in the lump on this cell, so it can be drawn with a hint of it. */
  holds(cell: number): Readonly<Inside> | undefined { return this.inside.get(cell); }
  private put(cell: number, at: number, treat?: TreatKind) { this.sugar.set(cell, Infinity); this.landed.set(cell, at); this.inside.set(cell, { corn: TUNE.lump, gold: 0, treat }); }
  /** Whenever nothing's burning, whatever got blown up is put back: mostly where it was. Never on top of anybody, and never so as to wall somewhere off. */
  private restock() {
    for (const f of [...this.falling]) {
      if (f.at > this.t) continue; const x = f.cell % W, y = Math.floor(f.cell / W); this.falling = this.falling.filter(o => o !== f); if (this.chain || this.taken(x, y) || !this.roomFor(f.cell)) continue;
      // Anything lying there ends up inside.
      this.put(f.cell, this.t); const has = this.inside.get(f.cell)!; this.kernels = this.kernels.filter(k => { if (cellOf(siteOf(k.x, k.y)) !== f.cell) return true; if (k.gold) has.gold++; else has.corn++; return false; }); this.say('thud', x, y);
    }
    if (this.chain || this.t < this.lumpAt) return; let up = this.falling.length; for (const v of this.sugar.values()) if (v === Infinity) up++; if (up >= this.serving.lumps.length) return; this.lumpAt = this.t + TUNE.lumpEvery;
    const old = this.serving.lumps.map(([x, y]) => x + y * W).filter(c => !this.has(c)); for (let i = 0; i < 6; i++) { const cell = old.length && this.random() < 0.6 ? old[Math.floor(this.random() * old.length)] : Math.floor(this.random() * W * H), x = cell % W, y = Math.floor(cell / W); if (this.blocked(x, y) || this.falling.some(f => f.cell === cell) || this.taken(x, y) || !this.roomFor(cell)) continue; this.falling.push({ cell, at: this.t + 34 }); return; }
  }
  private taken(x: number, y: number) { for (const b of this.guest ? [this.kettle, this.pot] : [this.kettle]) if (Math.hypot(b.x - x, b.y - y) < (b === this.kettle ? 1.7 : 1)) return true; if (this.bombs.some(b => Math.hypot(b.x - x, b.y - y) < 1.2) || this.treats.some(o => o.taken === Infinity && Math.hypot(o.x - x, o.y - y) < 0.8)) return true; for (const [i, j] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (this.wet[siteOf(x + i, y + j)] >= 0.12) return true; return false; }
  /** Could you still walk everywhere with one more here (and the ones on their way)? */
  private roomFor(cell: number) {
    const cx = cell % W, cy = Math.floor(cell / W); if ((cx === 2 || cx === 8) && cy > 1 && cy < 6) return false; const shut = (x: number, y: number) => { const c = x + y * W; return this.blocked(x, y) || c === cell || this.falling.some(f => f.cell === c); };
    let free = 0, first = -1; for (let c = 0; c < W * H; c++) if (!shut(c % W, Math.floor(c / W))) { free++; first = c; } const seen = new Set([first]), q = [first]; for (const c of q) { const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const nx = x + dx, ny = y + dy, n = nx + ny * W; if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen.has(n) || solid(nx, ny) || shut(nx, ny) || !joined(x, y, nx, ny)) continue; seen.add(n); q.push(n); } } return seen.size === free;
  }
  /** They roll when they're shoved, bounce off the rims, and won't stay on a slope. */
  private roll() {
    for (const k of this.kernels) {
      if (k.born > this.t) continue; if (k.born === this.t) this.say('land', k.x, k.y);
      for (const b of this.guest ? [this.kettle, this.pot] : [this.kettle]) { const dx = k.x - b.x, dy = k.y - b.y, d = Math.hypot(dx, dy); if (d < 0.40 && Math.abs(floorAt(k.x, k.y) - floorAt(b.x, b.y)) < 0.3) { const p = (0.40 - d) * 0.35; k.vx += dx / (d + 1e-3) * p + b.vx * 0.10; k.vy += dy / (d + 1e-3) * p + b.vy * 0.10; } }
      const g = floorAt(k.x, k.y); if (g > 0.01 && g < 1.09) k.vy += 0.0035; const v = Math.hypot(k.vx, k.vy); if (v < 0.0008) { k.vx = k.vy = 0; continue; } if (v > 0.12) { k.vx *= 0.12 / v; k.vy *= 0.12 / v; }
      const ok = (x: number, y: number) => { const s = siteOf(x, y); return isOpen(s) && !this.has(cellOf(s)) && Math.abs(floorAt(x, y) - floorAt(k.x, k.y)) < 0.25; };
      if (ok(k.x + k.vx, k.y)) k.x += k.vx; else k.vx *= -0.5; if (ok(k.x, k.y + k.vy)) k.y += k.vy; else k.vy *= -0.5; k.vx *= 0.90; k.vy *= 0.90; k.rolled += v;
    }
  }
  private hot(x: number, y: number, r: number) { const h = floorAt(x, y); for (let i = 0; i < 9; i++) { const a = i * 0.785, q = i === 8 ? 0 : r, s = siteOf(x + Math.cos(a) * q, y + Math.sin(a) * q); if (s >= 0 && this.t - this.burnt[s] <= 1 && Math.abs(floorAt(siteX(s), siteY(s)) - h) < 0.3) return true; } return false; }
  private cook() {
    const popped: Kernel[] = []; for (const k of this.kernels) { if (k.born > this.t) continue; if (k.due === Infinity && this.t - k.born > 14 && this.hot(k.x, k.y, TUNE.catchAt)) k.due = this.t + 2 + Math.floor(this.random() * 5); if (k.due <= this.t) popped.push(k); }
    if (!popped.length) return; this.kernels = this.kernels.filter(k => !popped.includes(k));
    for (const k of popped) {
      this.link(k.x, k.y, k.gold); this.kettle.tank = Math.min(1, this.kettle.tank + TUNE.sip);
      // One going off sets off its neighbours, and any water it's touching.
      for (const o of this.kernels) if (o.due === Infinity && o.born <= this.t && Math.hypot(o.x - k.x, o.y - k.y) < TUNE.popReach && Math.abs(floorAt(o.x, o.y) - floorAt(k.x, k.y)) < 0.3) o.due = this.t + 4 + Math.floor(this.random() * 5);
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const s = siteOf(k.x + i / N, k.y + j / N); if (isOpen(s) && this.wet[s] >= 0.12 && Math.hypot(i, j) <= 3.2 && Math.abs(floorAt(siteX(s), siteY(s)) - floorAt(k.x, k.y)) < 0.25 && this.t - this.wetAt[s] >= this.gap()) this.light(s); }
    }
  }
  /** One more on the chain. */
  private link(x: number, y: number, gold = false) {
    const c = this.chain ??= { links: 0, worth: 0, tier: 1, at: this.t, last: this.t, shaved: 0 }; c.links++; c.last = this.t; const tier = this.tierAt(c.links); if (tier > c.tier) { c.tier = tier; this.say('tier', x, y, undefined, tier); }
    const worth = this.times * (gold ? TUNE.gold : 1); c.worth += worth; this.corn.push({ id: this.ids++, x, y, at: this.t, link: c.links, worth, gold, fate: 'waiting', gone: Infinity }); this.say('pop', x, y, undefined, c.links); if (gold) this.say('gold', x, y, undefined, worth);
  }

  // --- Fire ---
  protected override light(s: number) { if (!this.front.has(s)) { if (!this.front.size) this.say('fizz', siteX(s), siteY(s)); this.front.set(s, this.t); } }
  protected override alight() { return [...super.alight(), ...this.front.keys()]; }
  protected override run() {
    super.run(); const gap = this.gap(); for (const [s, at] of [...this.front]) {
      let waiting = false; for (const n of links[s]) { const cell = cellOf(n); if (this.has(cell)) { this.smash(cell); continue; } if (this.wet[n] < 0.12) continue; if (this.t - this.wetAt[n] < gap) { waiting = true; continue; } if (!this.front.has(n)) { this.front.set(n, this.t); this.touch(n, 0.55, this.t, false); this.crack(n); } }
      if (!waiting && this.t - at > TUNE.linger) this.front.delete(s);
    }
  }
  /** Cells between you and the nearest fire, or Infinity. For anything that ought to get nervous. */
  get close() { const k = this.kettle, h = floorAt(k.x, k.y); let d = Infinity; for (const s of this.front.keys()) if (Math.abs(floorAt(siteX(s), siteY(s)) - h) < 0.4) d = Math.min(d, Math.hypot(siteX(s) - k.x, siteY(s) - k.y)); return d; }
  /** Fire going past a lump breaks it: no need to hit it square on. */
  private crack(s: number) { const x = siteX(s), y = siteY(s), h = floorAt(x, y); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = siteOf(x + i * TUNE.crackAt, y + j * TUNE.crackAt); if (n >= 0 && this.has(cellOf(n)) && Math.abs(floorAt(siteX(n), siteY(n)) - h) < 0.3) this.smash(cellOf(n)); } }
  override get running() { let n = 0; for (const at of this.front.values()) if (this.t - at < 6) n++; return n; }
  /** The nose of each fire, freshest first. */
  override heads() { const out: { x: number; y: number; n: number }[] = []; for (const [s, at] of this.front) { if (this.t - at > 10) continue; const x = siteX(s), y = siteY(s), h = out.find(o => Math.hypot(o.x - x, o.y - y) < 1.1); if (h) { h.x += (x - h.x) / ++h.n; h.y += (y - h.y) / h.n; } else out.push({ x, y, n: 1 }); } return out; }
  protected override bang(b: Bomb) { this.chain ??= { links: 0, worth: 0, tier: 1, at: this.t, last: this.t, shaved: 0 }; super.bang(b); this.fling(b.x, b.y); }
  protected override smash(cell: number) {
    if (!this.has(cell)) return; super.smash(cell); this.landed.delete(cell); const x = cell % W, y = Math.floor(cell / W), has = this.inside.get(cell); if (!has) return; this.inside.delete(cell);
    this.scatter(x, y, has.corn, has.gold, 14, 5); if (has.treat) this.treats.push({ id: this.ids++, kind: has.treat, x, y, at: this.t, taken: Infinity });
  }
  /** Flung out already lit, so they go off one after another as they fly. */
  private scatter(x: number, y: number, n: number, gold: number, after: number, every: number) { const from = this.kernels.length; this.drop(x, y, n + gold, 0, 0.30); this.kernels.slice(from).forEach((k, i) => { const a = Math.atan2(k.y - y, k.x - x), v = 0.04 + 0.05 * this.random(); k.born = this.t; k.due = this.t + after + i * every; k.gold = i >= n; k.vx = Math.cos(a) * v; k.vy = Math.sin(a) * v; }); }

  /** The pot is never in your way: it's the one that gets shoved, and if it can't be you squeeze by. */
  protected override jostle() { if (!this.guest) return; const a = this.kettle, b = this.pot, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= 0.72 || Math.abs(floorAt(a.x, a.y) - floorAt(b.x, b.y)) > 0.5) return; const k = Math.min(0.10, 0.72 - d); this.slide(b, (d > 1e-3 ? dx / d : 1) * k, (d > 1e-3 ? dy / d : 0) * k); }
  protected override burn(b: Body) {
    if (b === this.pot && !this.guest) return; const was = b.hitAt; b.lives = 99; super.burn(b); if (b.hitAt === was) return;
    if (b === this.pot) { const n = this.belly, g = this.bellyGold; this.belly = this.bellyGold = 0; if (n) { this.say('spill', b.x, b.y, 'pot', n); this.scatter(b.x, b.y, n - g, g, 4, 4); } return; }
    // Caught. Everything still on the trays is burnt, and you've doused the fire with yourself.
    this.front.clear(); this.fires = []; for (const k of this.kernels) k.due = Infinity; for (const c of this.corn) if (c.fate === 'waiting') { c.fate = 'burnt'; c.gone = this.t; } if (this.chain) { this.say('spoilt', b.x, b.y, 'kettle', this.chain.worth); this.chain = null; }
  }

  // --- The rest ---
  private eat() {
    const p = this.pot, m = this.kettle; for (const t of this.treats) if (t.taken === Infinity && this.t - t.at > 20 && Math.hypot(t.x - m.x, t.y - m.y) < 0.62 && !this.down(m)) { t.taken = this.t; this.perks[t.kind]++; if (t.kind === 'tank') m.tank = 1; this.say('treat', t.x, t.y); }
    if (!this.guest || this.down(p) || this.belly >= TUNE.belly) return; const i = this.kernels.findIndex(k => k.born <= this.t && k.due === Infinity && Math.hypot(k.x - p.x, k.y - p.y) < 0.46 && Math.abs(floorAt(k.x, k.y) - floorAt(p.x, p.y)) < 0.3); if (i >= 0 && this.t - this.gulpAt > TUNE.gulpEvery) { if (this.kernels[i].gold) this.bellyGold++; this.kernels.splice(i, 1); this.belly++; this.gulpAt = this.t; this.say('gulp', p.x, p.y, 'pot', this.belly); }
  }
  /** When the last of it goes out, the popcorn is yours. */
  private tally() {
    const c = this.chain; if (c) {
      // Off the line with the fire at your heels.
      if (!c.shaved && c.links >= 5 && !this.kettle.pouring && this.close < TUNE.shave && !this.safe(this.kettle)) { c.shaved = this.t; this.say('shave', this.kettle.x, this.kettle.y, 'kettle'); }
      if (this.burning) c.last = this.t; else if (this.t - c.last > TUNE.settle) {
        if (c.shaved) c.worth += Math.round(c.worth * TUNE.shaveFor); let i = 0; for (const o of this.corn) if (o.fate === 'waiting') { o.fate = 'bowl'; o.gone = this.t + i++ * 2; }
        // A full kettle to go again with: nobody comes to watch one fill.
        this.got += c.worth; this.best = Math.max(this.best, c.links); this.kettle.tank = 1; if (c.links) this.say('bank', this.kettle.x, this.kettle.y, 'kettle', c.worth); this.chain = null;
      }
    }
    if (this.t % 60 === 0) { this.corn = this.corn.filter(o => this.t - o.gone < 4 * HZ); this.treats = this.treats.filter(o => this.t - o.taken < HZ); }
  }
}
