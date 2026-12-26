/**
 * Stand-ins for people. Each one drops, wires, whistles, leads the fire past whatever there is to pop, and steps off when its nerve goes.
 * What makes them people is what goes wrong: they plan so many steps ahead and no more, they dither on corners, and they're late to react.
 * They can say whether a rule is survivable and whether greed pays. They can't say whether it's fun.
 */
import { Feast, PLAIN, type Perks } from '../src/feast.ts';
import { H, HZ, NONE, W, floorAt, joined, siteOf, siteX, siteY, solid, COFFEE, type Pad } from '../src/sim.ts';
import { TUNE } from '../src/servings.ts';

export type Person = { /** Ticks behind events. */ late: number; /** Links it's happy with, and how much that varies. */ nerve: number; wobble: number; /** Steps it looks ahead. */ sees: number; /** Chance of dithering at each cell, and for how long at most. */ slip: number; dither: number; /** Minds where the water is. */ tidy: boolean; /** Ticks it stands about between chains. */ rest: number; /** Drops another on the way past a clump of lumps. */ relay?: boolean };
export const PEOPLE: Record<'first' | 'ordinary' | 'good', Person> = {
  first: { late: 18, nerve: 10, wobble: 4, sees: 2, slip: 0.16, dither: 30, tidy: false, rest: 60 },
  ordinary: { late: 14, nerve: 20, wobble: 6, sees: 3, slip: 0.12, dither: 30, tidy: true, rest: 45 },
  good: { late: 9, nerve: 36, wobble: 8, sees: 7, slip: 0.04, dither: 18, tidy: true, rest: 15 },
};
const WAYS = [[0, -1], [1, 0], [0, 1], [-1, 0]], at = (x: number, y: number) => x + y * W;

export class Cook {
  mode: 'go' | 'wire' | 'lead' | 'off' = 'go'; since = 0; readonly who: Person; why = '';
  private next = -1; private was = -1; private trail: number[] = []; private stuck = 0; private quit = Infinity; private enough = 0; private start = { x: 0, y: 0 }; private seed: number; private daft = false; get daftly() { return this.daft; } private bored = 0;
  constructor(who: Person | number, seed = 1) { this.who = typeof who === 'number' ? { ...PEOPLE.good, nerve: who } : who; this.seed = seed; }
  /** Its own dice, so changing the cook doesn't change the weather. */
  private dice() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  private turn(mode: Cook['mode'], t: number) { if (mode === 'off') this.on = this.next; this.mode = mode; this.since = t; this.next = -1; this.stuck = 0; this.quit = Infinity; }

  think(s: Feast): Pad {
    const k = s.kettle, t = s.t, pad: Pad = { ...NONE }, here = at(Math.round(k.x), Math.round(k.y)), p = this.who; if (s.over) return pad; if (s.down(k)) { this.turn('go', t); return pad; }
    if (here !== this.was) { this.was = here; this.trail.push(here); if (this.trail.length > 6) this.trail.shift(); }
    if (this.mode === 'go') {
      if (s.chain) { this.flee(s, pad); return pad; } if (t - this.since < p.rest || s.left <= 0) return pad;
      // Somewhere with something to pop, and dry enough to stand.
      if (s.bombs.length) { if (k.tank > 0.4) { this.turn('wire', t); this.start = { x: k.x, y: k.y }; } return pad; }
      if (this.stock(s, here, new Set()) > 0 || t - this.since > p.rest + 150) { pad.bomb = true; this.start = { x: k.x, y: k.y }; this.turn('wire', t); this.trail = [here]; this.enough = p.nerve + (this.dice() * 2 - 1) * p.wobble; return pad; }
      this.drive(s, pad, false); return pad;
    }
    if (this.mode === 'wire') { this.drive(s, pad, true); pad.pour = t - this.since > 4; if (s.chain || Math.hypot(k.x - this.start.x, k.y - this.start.y) > 2 || t - this.since > 110) { pad.whistle = true; this.turn('lead', t); } return pad; }
    if (this.mode === 'lead') {
      pad.pour = true; this.drive(s, pad, true); if (p.relay && s.chain && s.chain.links > 8 && s.bombs.length < 1 && t % 12 === 0) { let lumps = 0; for (const [c, v] of s.sugar) if (v === Infinity && Math.hypot(c % W - k.x, Math.floor(c / W) - k.y) < 1.7) lumps++; if (lumps >= 3 && s.close < 9) pad.bomb = true; } const n = s.chain?.links ?? 0; const why = n >= this.enough ? 'nerve' : k.tank < 0.07 ? 'dry' : t - this.since > 70 && !s.burning ? 'out' : this.stuck > 0 ? 'cornered' : this.bored > 5 && n > 3 ? 'bare' : ''; if (why && this.quit === Infinity) { this.quit = t + p.late; this.why = why; }
      if (t >= this.quit) { this.turn('off', t); this.daft = !p.tidy && this.dice() < 0.25; pad.pour = false; } return pad;
    }
    // Off the line, and stay off it. Somebody new sometimes wanders straight back over the water.
    if (!s.chain && t - this.since > 24) this.turn('go', t); this.flee(s, pad); return pad;
  }

  private open(s: Feast, x: number, y: number, nx: number, ny: number) { return nx >= 0 && ny >= 0 && nx < W && ny < H && !solid(nx, ny) && !s.has(at(nx, ny)) && joined(x, y, nx, ny); }
  private wet(s: Feast, c: number) { let n = 0; for (const [i, j] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (s.wet[siteOf(c % W + i, Math.floor(c / W) + j)] >= 0.12) n++; return n; }
  private loose = new Map<number, number>(); private counted = -1;
  /** What there'd be to pop, going through here. */
  private stock(s: Feast, c: number, had: Set<number>) {
    if (this.counted !== s.t) { this.counted = s.t; this.loose.clear(); for (const k of s.kernels) if (k.due === Infinity) { const q = at(Math.round(k.x), Math.round(k.y)); this.loose.set(q, (this.loose.get(q) ?? 0) + (k.gold ? TUNE.gold : 1)); } if (s.guest && s.belly > 3) { const q = at(Math.round(s.pot.x), Math.round(s.pot.y)); this.loose.set(q, (this.loose.get(q) ?? 0) + s.belly * 0.7); } }
    let n = had.has(c) ? 0 : this.loose.get(c) ?? 0; const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of WAYS) { const l = at(x + dx, y + dy); if (x + dx >= 0 && x + dx < W && s.has(l) && !had.has(l) && Math.abs(floorAt(x, y) - floorAt(x + dx, y + dy)) < 0.3) n += TUNE.lump; } return n;
  }
  /** Best way to go from here, so many steps ahead: things to pop, no dead ends, and no standing in what's already wet. */
  private look(s: Feast, c: number, from: number, deep: number, had: Set<number>, pouring: boolean): number {
    if (deep === 0) return 0; const x = c % W, y = Math.floor(c / W); let best = this.who.tidy && pouring ? -22 : -5; for (const [dx, dy] of WAYS) { const nx = x + dx, ny = y + dy, n = at(nx, ny); if (!this.open(s, x, y, nx, ny) || n === from || had.has(n)) continue; const v = this.worth(s, n, c, deep, had, pouring); if (v > best) best = v; } return best;
  }
  private worth(s: Feast, n: number, c: number, deep: number, had: Set<number>, pouring: boolean): number {
    let v = Math.min(9, this.stock(s, n, had)) * (0.5 + 0.5 * deep / this.who.sees); if (pouring && this.trail.includes(n)) v -= 14; else if (pouring && this.who.tidy) v -= this.wet(s, n) * 1.5; const now = new Set(had); now.add(n); const x = n % W, y = Math.floor(n / W); if (pouring && this.who.tidy) for (const [dx, dy] of WAYS) { const o = this.trail.indexOf(at(x + dx, y + dy)); if (o >= 0 && o < this.trail.length - 2 && at(x + dx, y + dy) !== c) v -= 4; } for (const [dx, dy] of WAYS) if (s.has(at(x + dx, y + dy))) now.add(at(x + dx, y + dy)); return v + this.look(s, n, c, deep - 1, now, pouring);
  }
  private drive(s: Feast, pad: Pad, pouring: boolean) {
    const k = s.kettle, here = at(Math.round(k.x), Math.round(k.y)), x = here % W, y = Math.floor(here / W); if (s.t < this.pause) return;
    const there = this.next >= 0 && Math.hypot(this.next % W - k.x, Math.floor(this.next / W) - k.y) < 0.2, shut = this.next >= 0 && s.has(this.next);
    if (this.next < 0 || there || shut) {
      if (there && this.dice() < this.who.slip) { this.pause = s.t + Math.round(this.dice() * this.who.dither); }
      let best = -1, top = -1e9, stock = 0; const prev = this.trail[this.trail.length - 2] ?? -1; for (const [dx, dy] of WAYS) { const nx = x + dx, ny = y + dy, n = at(nx, ny); if (!this.open(s, x, y, nx, ny)) continue; const v = this.worth(s, n, here, this.who.sees, new Set([here]), pouring) + (n === prev ? (pouring ? -12 : -2) : 0) + this.dice() * 0.4 + this.scent(s, n) * 0.5; if (v > top) { top = v; best = n; } } stock = top;
      this.next = best; this.stuck = pouring && top < -9 ? this.stuck + 1 : 0; this.bored = stock < 1.5 ? this.bored + 1 : 0;
    }
    if (this.next >= 0) this.to(s, pad, this.next);
  }
  private pause = 0;
  /** Which way the nearest food is, for when there's none in sight. */
  private scent(s: Feast, c: number) { const far = new Map([[c, 0]]), q = [c]; for (const a of q) { if (this.stock(s, a, new Set()) > 1) return -far.get(a)!; const x = a % W, y = Math.floor(a / W); for (const [dx, dy] of WAYS) { const n = at(x + dx, y + dy); if (this.open(s, x, y, x + dx, y + dy) && !far.has(n)) { far.set(n, far.get(a)! + 1); q.push(n); } } } return -9; }
  private to(s: Feast, pad: Pad, c: number) { const k = s.kettle, dx = c % W - k.x, dy = Math.floor(c / W) - k.y, d = Math.hypot(dx, dy) || 1; pad.x = dx / d; pad.y = dy / d; }
  private on = -1;
  private flee(s: Feast, pad: Pad) {
    // Finish the step you were taking before thinking about where to go: nobody turns on a sixpence.
    const k = s.kettle; if (this.on >= 0 && !this.daft) { if (Math.hypot(this.on % W - k.x, Math.floor(this.on / W) - k.y) > 0.25 && !s.has(this.on) && s.t - this.since < 30) { this.to(s, pad, this.on); return; } this.on = -1; }
    const here = at(Math.round(k.x), Math.round(k.y)), dry = (c: number) => this.wet(s, c) === 0; if (dry(here)) { if (Math.hypot(k.x - here % W, k.y - Math.floor(here / W)) > 0.12) this.to(s, pad, here); return; }
    const d = new Map([[here, 0]]), back = new Map<number, number>(), todo = [here]; let end = -1; while (todo.length) { todo.sort((a, b) => d.get(a)! - d.get(b)!); const c = todo.shift()!; if (dry(c) && c !== here) { end = c; break; } const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of WAYS) { const n = at(x + dx, y + dy); if (!this.open(s, x, y, x + dx, y + dy)) continue; const v = d.get(c)! + 1 + (this.daft ? 0 : this.wet(s, n) * 1.2 + (this.trail.includes(n) ? 6 : 0)); if (v < (d.get(n) ?? 1e9)) { d.set(n, v); back.set(n, c); if (!todo.includes(n)) todo.push(n); } } }
    if (this.daft && s.t - this.since < 26 && this.trail.length > 1) { this.to(s, pad, this.trail[this.trail.length - 2]); return; }
    while (end >= 0 && back.get(end) !== here) end = back.get(end)!; if (end >= 0) this.to(s, pad, end);
  }
}

export type Death = { t: number; links: number; worth: number; mode: Cook['mode']; ago: number; how: string };
export type Log = { got: number; need: number; won: boolean; first: number; best: number; chains: { links: number; worth: number; secs: number; shaved: boolean; why: string }[]; deaths: Death[]; near: number[]; late: number[]; idle: number[]; bare: number; ticks: number; caught: number[]; perks: Perks; gold: number; treats: number };
/** Was it something other than the fire on your tail? Coffee, a line from an earlier go, your own bomb, or water that ran down a ramp. */
function cause(s: Feast, k: { x: number; y: number }) {
  let best = -1, d = 0.7; for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { const q = siteOf(k.x + i / 8, k.y + j / 8), e = Math.hypot(i, j) / 8; if (q >= 0 && s.t - s.burnt[q] <= 4 && e < d && Math.abs(floorAt(siteX(q), siteY(q)) - floorAt(k.x, k.y)) < 0.4) { d = e; best = q; } } if (best < 0) return '?';
  if (s.wetAt[best] < 0 || s.events.some(e => e.kind === 'bang' && s.t - e.t < 14)) return 'own bomb'; if (s.brew[best] === COFFEE) return 'coffee'; if (s.t - s.wetAt[best] > 150) return 'old line'; return k.y > 2.6 && k.y < 4.7 ? 'on a ramp' : '';
}
/** One serving, start to finish, with everything worth knowing written down. */
export function play(index: number, seed: number, who: Person, thief?: { think(s: Feast): Pad }, perks: Perks = PLAIN): Log {
  const s = new Feast(seed, index, perks), c = new Cook(who, seed * 31 + 7), log: Log = { got: 0, need: s.serving.need, won: false, first: Infinity, best: 0, chains: [], deaths: [], near: [], late: [], idle: [], bare: 0, ticks: 0, caught: [], perks, gold: 0, treats: 0 };
  let heard = 0, off = 0, chain = s.chain, stood = 0; while (!s.over && s.t < 200 * HZ) {
    chain = s.chain; const pad = c.think(s), mode = c.mode; if (chain && s.kettle.pouring && Math.hypot(s.kettle.vx, s.kettle.vy) < 0.02) stood = s.t; const born = { x: s.kettle.x, y: s.kettle.y }; s.step(pad, thief ? thief.think(s) : NONE);
    for (const e of s.events) if (e.t > heard) {
      if (e.kind === 'bank' && chain) { log.chains.push({ links: chain.links, worth: e.n!, secs: (s.t - chain.at) / HZ, shaved: chain.shaved > 0, why: c.why }); log.first = Math.min(log.first, s.t / HZ); } if (e.kind === 'spill') log.caught.push(e.n!); if (e.kind === 'gold') log.gold++; if (e.kind === 'treat') log.treats++;
      if (e.kind === 'hit' && e.who === 'kettle') log.deaths.push({ t: s.t, links: chain?.links ?? 0, worth: chain?.worth ?? 0, mode, ago: s.t - c.since, how: cause(s, born) || (mode === 'go' ? 'wandered into it' : mode === 'off' ? (c.daftly ? 'walked back over it' : c.why === 'cornered' ? 'cornered' : 'too slow off') : s.t - stood < 40 ? 'dithered' : c.why === 'cornered' ? 'cornered' : 'caught moving') });
    }
    heard = s.t; if (!s.chain) { if (s.left > 0) off++; if (s.left > 0 && s.t % 6 === 0) { let n = s.kernels.length; for (const v of s.sugar.values()) if (v === Infinity) n += TUNE.lump; if (n < 6) log.bare += 6; } } else { if (off) log.idle.push(off / HZ); off = 0; if (c.mode === 'lead' && s.t % 4 === 0 && s.close < 9 && s.chain.links > 2) (s.chain.links > 24 ? log.late : log.near).push(s.close); }
  }
  log.got = s.got; log.won = s.over === 'kettle'; log.best = s.best; log.ticks = s.t; log.perks = { ...s.perks }; return log;
}
