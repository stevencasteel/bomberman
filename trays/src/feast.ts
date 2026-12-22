/**
 * Breakfast. The blast doesn't just run down your water: it follows you, for as long as you keep pouring.
 *
 * Set a line going and it closes in until it's a certain time behind you, then hangs there. Everything it passes pops and
 * joins the chain, the chain is worth more the longer it gets, and the gap gets shorter. Stop pouring and step off, and it
 * burns out and you keep the lot. Let it catch you and the lot is burnt.
 */
import { GW, H, HZ, N, SITES, Sim, W, cellOf, floorAt, isOpen, links, siteOf, siteX, siteY, type Body, type Bomb, type Pad } from './sim.ts';
import { SERVINGS, TUNE, type Serving } from './servings.ts';

export type Kernel = { id: number; x: number; y: number; vx: number; vy: number; /** Tick it lands, or landed. */ born: number; /** Tick it goes off. */ due: number; /** How far it has rolled, for turning it. */ rolled: number };
export type Corn = { id: number; x: number; y: number; at: number; /** Which link of the chain it was, from 1, and how many pieces it's worth. */ link: number; worth: number; fate: 'waiting' | 'bowl' | 'burnt'; /** Tick it left for the bowl, or went black. */ gone: number };
export type TreatKind = 'tank' | 'boots' | 'ball' | 'butter';
export type Treat = { id: number; kind: TreatKind; x: number; y: number; at: number; taken: number };
export type Perks = Record<TreatKind, number>;
export type Chain = { links: number; worth: number; tier: number; at: number; /** Last tick anything was burning. */ last: number };
export const PLAIN: Perks = { tank: 0, boots: 0, ball: 0, butter: 0 };

export class Feast extends Sim {
  readonly serving: Serving; readonly index: number; readonly perks: Perks;
  kernels: Kernel[] = []; corn: Corn[] = []; treats: Treat[] = [];
  /** What's in the bowl this serving, and ticks left on the clock. */
  got = 0; left: number; chain: Chain | null = null; best = 0;
  /** Is the coffee pot here, and how many kernels has it swallowed? */
  readonly guest: boolean; belly = 0; gulpAt = -1e9;
  private readonly inside = new Map<number, 'corn' | TreatKind>(); private readonly front = new Map<number, number>(); private rainAt = 0; private ids = 1;

  constructor(seed = 1, index = 0, perks: Perks = PLAIN) {
    super(seed); this.index = index; this.perks = { ...perks }; const s = this.serving = SERVINGS(index); this.left = s.seconds * HZ; this.guest = s.pot; this.pot.lives = 99; if (!s.pot) { this.pot.x = 9; this.pot.y = 0; }
    this.sugar.clear(); for (const [x, y, what] of s.lumps) { this.sugar.set(x + y * W, Infinity); if (what) this.inside.set(x + y * W, what); }
    for (const [x, y, n] of s.heaps) this.drop(x, y, n, 0);
  }

  // --- What it's worth and how close it runs ---
  get tier() { return this.chain?.tier ?? 1; }
  tierAt(n: number) { let k = 1; for (const at of TUNE.tiers) if (n >= at) k++; return k; }
  /** How old water has to be before the fire will take it, in ticks. This is the whole chase. */
  gap(n = this.chain?.links ?? 0) { const k = Math.min(1, n / TUNE.gapOver); return Math.round(TUNE.gapFrom + (this.serving.gap - TUNE.gapFrom) * k); }
  /** How many seconds of head start you have on the nearest fire: for the picture and the band. */
  get burning() { return this.front.size > 0 || this.fires.length > 0 || this.kernels.some(k => k.due < Infinity); }

  protected override top(b: Body) { return b.who === 'kettle' ? TUNE.speed * (1 + 0.09 * this.perks.boots) : TUNE.potSpeed * (1 - 0.018 * this.belly); }
  protected override drag() { return TUNE.drag; }
  protected override tankOf(b: Body) { return b.who === 'kettle' ? TUNE.tank * HZ * (1 + 0.35 * this.perks.tank) : 9 * HZ; }
  protected override refill() { return TUNE.refill; }
  protected override maxBombs(b: Body) { return b.who === 'kettle' ? 2 + this.perks.ball : 0; }
  /** Yours wait for the whistle. */
  protected override fuse() { return Infinity; }

  override step(kettle: Pad, pot: Pad) {
    super.step(kettle, pot); this.roll(); this.cook(); this.eat(); this.tally();
    if (this.over) return; if (this.left > 0) { this.left--; if (this.left === 0) this.say('bell', 0, 0); }
    if (this.left > 0) this.rain(); else if (!this.chain) { this.over = this.got >= this.serving.need ? 'kettle' : 'pot'; this.overAt = this.t; this.say('win', this.kettle.x, this.kettle.y, this.over); }
  }

  // --- Kernels ---
  /** A handful, dropped from above, landing round about there. */
  drop(x: number, y: number, n: number, after: number, wide = 0.26 + n * 0.035) {
    for (let i = 0, tries = 0; i < n && tries < n * 12; tries++) {
      const a = this.random() * 6.283, r = Math.sqrt(this.random()) * wide, kx = x + Math.cos(a) * r, ky = y + Math.sin(a) * r, s = siteOf(kx, ky); if (!isOpen(s) || this.has(cellOf(s)) || Math.abs(floorAt(kx, ky) - floorAt(x, y)) > 0.3) continue;
      this.kernels.push({ id: this.ids++, x: kx, y: ky, vx: 0, vy: 0, born: after ? this.t + after + i * 3 : 0, due: Infinity, rolled: 0 }); i++;
    }
  }
  private rain() {
    if (this.t < this.rainAt || this.kernels.length >= this.serving.keep) return; this.rainAt = this.t + TUNE.rainEvery;
    const mine = this.kettle; let best: [number, number] | null = null, far = -1; for (let i = 0; i < 6; i++) { const x = Math.floor(this.random() * W), y = Math.floor(this.random() * H); if (this.blocked(x, y) || (y > 2 && y < 5)) continue; const d = Math.min(3, Math.hypot(x - mine.x, y - mine.y)) + this.random() * 3; if (d > far) { far = d; best = [x, y]; } }
    if (best) this.drop(best[0], best[1], TUNE.handful, 40);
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
      this.link(k.x, k.y); this.kettle.tank = Math.min(1, this.kettle.tank + TUNE.sip);
      // One going off sets off its neighbours, and any water it's touching.
      for (const o of this.kernels) if (o.due === Infinity && o.born <= this.t && Math.hypot(o.x - k.x, o.y - k.y) < TUNE.popReach && Math.abs(floorAt(o.x, o.y) - floorAt(k.x, k.y)) < 0.3) o.due = this.t + 4 + Math.floor(this.random() * 5);
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const s = siteOf(k.x + i / N, k.y + j / N); if (isOpen(s) && this.wet[s] >= 0.12 && Math.hypot(i, j) <= 3.2 && Math.abs(floorAt(siteX(s), siteY(s)) - floorAt(k.x, k.y)) < 0.25 && this.t - this.wetAt[s] >= this.gap()) this.light(s); }
    }
  }
  /** One more on the chain. */
  private link(x: number, y: number) {
    const c = this.chain ??= { links: 0, worth: 0, tier: 1, at: this.t, last: this.t }; c.links++; c.last = this.t; const tier = this.tierAt(c.links); if (tier > c.tier) { c.tier = tier; this.say('tier', x, y, undefined, tier); }
    const worth = c.tier + this.perks.butter; c.worth += worth; this.corn.push({ id: this.ids++, x, y, at: this.t, link: c.links, worth, fate: 'waiting', gone: Infinity }); this.say('pop', x, y, undefined, c.links);
  }

  // --- Fire ---
  protected override light(s: number) { if (!this.front.has(s)) { if (!this.front.size) this.say('fizz', siteX(s), siteY(s)); this.front.set(s, this.t); } }
  protected override alight() { return [...super.alight(), ...this.front.keys()]; }
  protected override run() {
    super.run(); const gap = this.gap(); for (const [s, at] of [...this.front]) {
      let waiting = false; for (const n of links[s]) { const cell = cellOf(n); if (this.has(cell)) { this.smash(cell); continue; } if (this.wet[n] < 0.12) continue; if (this.t - this.wetAt[n] < gap) { waiting = true; continue; } if (!this.front.has(n)) { this.front.set(n, this.t); this.touch(n, 0.55, this.t, false); } }
      if (!waiting && this.t - at > TUNE.linger) this.front.delete(s);
    }
  }
  override get running() { let n = 0; for (const at of this.front.values()) if (this.t - at < 6) n++; return n; }
  /** The nose of each fire, freshest first. */
  override heads() { const out: { x: number; y: number; n: number }[] = []; for (const [s, at] of this.front) { if (this.t - at > 10) continue; const x = siteX(s), y = siteY(s), h = out.find(o => Math.hypot(o.x - x, o.y - y) < 1.1); if (h) { h.x += (x - h.x) / ++h.n; h.y += (y - h.y) / h.n; } else out.push({ x, y, n: 1 }); } return out; }
  protected override bang(b: Bomb) { this.chain ??= { links: 0, worth: 0, tier: 1, at: this.t, last: this.t }; super.bang(b); }
  protected override smash(cell: number) {
    if (!this.has(cell)) return; super.smash(cell); const x = cell % W, y = Math.floor(cell / W), what = this.inside.get(cell); if (what === 'corn') { const from = this.kernels.length; this.drop(x, y, TUNE.lump, 0, 0.30); for (const k of this.kernels.slice(from)) { k.born = this.t; const a = Math.atan2(k.y - y, k.x - x); k.vx = Math.cos(a) * 0.05; k.vy = Math.sin(a) * 0.05; } } else if (what) this.treats.push({ id: this.ids++, kind: what, x, y, at: this.t, taken: Infinity });
  }

  protected override burn(b: Body) {
    if (b === this.pot && !this.guest) return; const was = b.hitAt; b.lives = 99; super.burn(b); if (b.hitAt === was) return;
    if (b === this.pot) { const n = this.belly; this.belly = 0; if (n) { this.say('spill', b.x, b.y, 'pot', n); for (let i = 0; i < n; i++) { const a = i * 2.4, r = 0.25 + 0.09 * Math.sqrt(i); this.link(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r); } } return; }
    // Caught. Everything still on the trays is burnt, and you've doused the fire with yourself.
    this.front.clear(); this.fires = []; for (const k of this.kernels) k.due = Infinity; for (const c of this.corn) if (c.fate === 'waiting') { c.fate = 'burnt'; c.gone = this.t; } if (this.chain) { this.say('spoilt', b.x, b.y, 'kettle', this.chain.worth); this.chain = null; }
  }

  // --- The rest ---
  private eat() {
    const p = this.pot, m = this.kettle; for (const t of this.treats) if (t.taken === Infinity && this.t - t.at > 20 && Math.hypot(t.x - m.x, t.y - m.y) < 0.62 && !this.down(m)) { t.taken = this.t; this.perks[t.kind]++; this.say('treat', t.x, t.y); }
    if (!this.guest || this.down(p) || this.belly >= TUNE.belly) return; const i = this.kernels.findIndex(k => k.born <= this.t && k.due === Infinity && Math.hypot(k.x - p.x, k.y - p.y) < 0.46 && Math.abs(floorAt(k.x, k.y) - floorAt(p.x, p.y)) < 0.3); if (i >= 0 && this.t - this.gulpAt > TUNE.gulpEvery) { this.kernels.splice(i, 1); this.belly++; this.gulpAt = this.t; this.say('gulp', p.x, p.y, 'pot', this.belly); }
  }
  /** When the last of it goes out, the popcorn is yours. */
  private tally() {
    const c = this.chain; if (c) { if (this.burning) c.last = this.t; else if (this.t - c.last > TUNE.settle) { let i = 0; for (const o of this.corn) if (o.fate === 'waiting') { o.fate = 'bowl'; o.gone = this.t + i++ * 2; } this.got += c.worth; this.best = Math.max(this.best, c.links); this.say('bank', this.kettle.x, this.kettle.y, 'kettle', c.worth); this.chain = null; } }
    if (this.t % 60 === 0) { this.corn = this.corn.filter(o => this.t - o.gone < 4 * HZ); this.treats = this.treats.filter(o => this.t - o.taken < HZ); }
  }
}
void GW; void SITES;
