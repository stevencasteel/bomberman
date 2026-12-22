/**
 * The coffee pot's brain. It plays by your rules: two bombs, one tank, and a whistle it has to wind up for.
 * Plan: get near you, drop a pod, draw a line from it to your feet, step off the line, cackle.
 */
import { H, HZ, MAX_BOMBS, N, NONE, W, joined, siteOf, type Pad, type Sim } from './sim.ts';

type Mood = 'hunt' | 'lead' | 'leave' | 'gloat';
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export class Rival {
  mood: Mood = 'hunt';
  private since = 0; private scared = 0; private path: number[] = []; private replan = 0; private rest = 0; private goal = -1;
  private all: Uint8Array = new Uint8Array(W * H * N * N); private mine: Uint8Array = new Uint8Array(W * H * N * N);
  private readonly all_ = new Uint8Array(W * H * N * N); private readonly mine_ = new Uint8Array(W * H * N * N);
  /** How quick it is on the uptake: ticks before it notices trouble. */
  readonly slow: number; readonly me: 'kettle' | 'pot';
  /** 0 is half asleep, 1 is the boss. A dim one aims at where you were, uses one bomb, and takes a breather after every go. */
  readonly skill: number; private spot = { x: 0, y: 0, vx: 0, vy: 0, t: -1e9 };
  constructor(slow = 16, me: 'kettle' | 'pot' = 'pot', skill = 1) { this.slow = slow; this.me = me; this.skill = skill; }

  think(sim: Sim): Pad {
    const me = sim[this.me], you = sim.other(me), t = sim.t; if (sim.over || sim.down(me)) { this.mood = 'hunt'; this.path = []; this.since = t; this.rest = t + 20; return NONE; }
    if (t % 4 === 0) { this.all = sim.forecast(sim.bombs, this.all_); this.mine = sim.forecast(sim.bombsOf(me), this.mine_); }
    const mineBombs = sim.bombsOf(me), first = Math.min(Infinity, ...mineBombs.map(b => b.due - t)), pad: Pad = { x: 0, y: 0, bomb: false, pour: false, whistle: false };
    const hot = this.near(this.all, me.x, me.y, 0.42) || this.fire(sim, me.x, me.y), theirs = sim.bombs.some(b => b.who !== this.me);
    const caught = this.near(this.mine, you.x, you.y, 0.22) && !sim.safe(you), clear = !this.near(this.mine, me.x, me.y, 0.52);
    // The whole point: you're on the line and it isn't.
    if (caught && clear && mineBombs.length && me.blowsAt === Infinity && sim.random() < 0.02 + 0.08 * this.skill) pad.whistle = true;

    this.scared = hot && (theirs || this.mood !== 'lead' || first < 1.7 * HZ) ? this.scared + 1 : 0;
    if (this.scared > (theirs ? this.slow : 2) || this.mood === 'leave') {
      if (this.mood === 'lead') { this.mood = 'leave'; this.since = t; }
      if (hot) { this.route(sim, c => !this.risky(sim, c), 7, true); this.walk(me, pad); return pad; }
      if (this.mood === 'leave') { this.mood = 'gloat'; this.since = t; this.path = []; }
    }
    const away = Math.hypot(you.x - me.x, you.y - me.y), sameFloor = (me.y < 2.6) === (you.y < 2.6);
    if (this.mood === 'gloat') {
      // Watch the line for a bit. If you never step on it, go again.
      if (t - this.since > ((mineBombs.length ? 1.2 : 0.3) + (1 - this.skill) * 2.6) * HZ && t - sim.lastFire > 12 && me.blowsAt === Infinity) { this.mood = 'hunt'; this.since = t; }
      this.face(me, you, pad, 0.05); return pad;
    }
    if (t < this.rest) return pad;
    if (this.mood === 'hunt') {
      this.route(sim, c => { const y = Math.floor(c / W); return (y < 2.6) === (you.y < 2.6) && Math.hypot(c % W - you.x, y - you.y) < 1.9; }, 12, false);
      if (((sameFloor && away < 3.3) || (this.path.length > 0 && this.path.length <= 4)) && mineBombs.length < (this.skill < 0.6 ? 1 : MAX_BOMBS) && me.tank > 0.55 && t - sim.lastFire > 34 && this.wayOut(sim, me.x, me.y) && !hot) { pad.bomb = true; this.mood = 'lead'; this.since = t; return pad; }
      if (hot && this.path.length && this.risky(sim, this.path[0])) return pad;
      this.walk(me, pad); if (away < 1.3 && sameFloor) { pad.x = (me.x - you.x) / away; pad.y = (me.y - you.y) / away; } return pad;
    }
    // Lead: draw the line. Aim a little ahead of where you're going.
    if (t - this.spot.t >= (1 - this.skill) * 50) this.spot = { x: you.x, y: you.y, vx: you.vx, vy: you.vy, t }; const lead = 26 * this.skill, ax = this.spot.x + this.spot.vx * lead, ay = this.spot.y + this.spot.vy * lead; pad.pour = t - this.since > 5;
    if ((sameFloor && away < 2.4) || this.path.length < 1) { const d = Math.hypot(ax - me.x, ay - me.y) || 1; pad.x = (ax - me.x) / d; pad.y = (ay - me.y) / d; this.route(sim, c => Math.hypot(c % W - ax, Math.floor(c / W) - ay) < 0.8, 10, false); if (sim.blocked(Math.round(me.x + pad.x * 0.8), Math.round(me.y + pad.y * 0.8))) this.walk(me, pad); }
    else { this.route(sim, c => Math.hypot(c % W - ax, Math.floor(c / W) - ay) < 0.8, 10, false); this.walk(me, pad); }
    if (away < 1.35) this.face(me, you, pad, 0.21);
    if ((this.near(this.mine, you.x, you.y, 0.3) && t - this.since > 26) || t - this.since > 2.5 * HZ || me.tank <= 0.02 || first < 1.9 * HZ) { this.mood = 'leave'; this.since = t; this.path = []; pad.pour = false; }
    return pad;
  }

  private near(map: Uint8Array, x: number, y: number, r: number) { for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) { const s = siteOf(x + i * r, y + j * r); if (s >= 0 && map[s]) return true; } return false; }
  private fire(sim: Sim, x: number, y: number) { for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const s = siteOf(x + i * 0.6, y + j * 0.6); if (s >= 0 && sim.t - sim.burnt[s] < 14) return true; } return false; }
  private risky(sim: Sim, c: number) { const x = c % W, y = Math.floor(c / W); return this.near(this.all, x, y, 0.52) || this.fire(sim, x, y); }
  /** You're in the way there. */
  private taken(sim: Sim, c: number) { const you = sim.other(sim[this.me]); return Math.hypot(c % W - you.x, Math.floor(c / W) - you.y) < 0.75; }
  /** Would there be somewhere to stand if it dropped one here? */
  private wayOut(sim: Sim, x: number, y: number) { const seen = this.flood(sim, Math.round(x) + Math.round(y) * W); let n = 0; for (const [c, d] of seen) if (d <= 5 && Math.hypot(c % W - x, Math.floor(c / W) - y) > 2.1 && !this.risky(sim, c)) n++; return n >= 2; }
  private flood(sim: Sim, from: number) { const seen = new Map([[from, 0]]), q = [from]; for (let i = 0; i < q.length; i++) { const x = q[i] % W, y = Math.floor(q[i] / W); for (const [dx, dy] of DIRS) { const c = x + dx + (y + dy) * W; if (x + dx < 0 || x + dx >= W || y + dy < 0 || y + dy >= H || seen.has(c) || sim.has(c) || !joined(x, y, x + dx, y + dy) || this.taken(sim, c)) continue; seen.set(c, seen.get(q[i])! + 1); q.push(c); } } return seen; }

  /** Cheapest way to a cell that will do, wading through danger only if it must. */
  private route(sim: Sim, ok: (c: number) => boolean, every: number, now: boolean) {
    if (sim.t < this.replan && this.path.length) return; this.replan = sim.t + every; const me = sim[this.me], from = Math.round(me.x) + Math.round(me.y) * W, cost = new Map([[from, 0]]), back = new Map<number, number>(), todo = [from]; let end = -1;
    while (todo.length) {
      let k = 0; for (let i = 1; i < todo.length; i++) if (cost.get(todo[i])! < cost.get(todo[k])!) k = i; const c = todo.splice(k, 1)[0]; if (ok(c) && (c !== from || !now)) { end = c; break; }
      const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of DIRS) { const nx = x + dx, ny = y + dy, n = nx + ny * W; if (nx < 0 || ny < 0 || nx >= W || ny >= H || sim.has(n) || !joined(x, y, nx, ny)) continue; const v = cost.get(c)! + 1 + (this.risky(sim, n) ? (now ? 1.2 : 9) : 0) + (this.taken(sim, n) ? 8 : 0) + (n === this.goal ? -0.3 : 0); if (v < (cost.get(n) ?? Infinity)) { cost.set(n, v); back.set(n, c); if (!todo.includes(n)) todo.push(n); } }
    }
    this.path = []; for (let c = end; c >= 0 && c !== from; c = back.get(c)!) this.path.unshift(c); this.goal = end; if (now && end === from) this.path = [from];
  }
  private walk(me: { x: number; y: number }, pad: Pad) {
    while (this.path.length && Math.hypot(this.path[0] % W - me.x, Math.floor(this.path[0] / W) - me.y) < 0.16) this.path.shift(); if (!this.path.length) return;
    const dx = this.path[0] % W - me.x, dy = Math.floor(this.path[0] / W) - me.y, d = Math.hypot(dx, dy); pad.x = dx / d; pad.y = dy / d;
  }
  private face(me: { x: number; y: number }, you: { x: number; y: number }, pad: Pad, k: number) { const d = Math.hypot(you.x - me.x, you.y - me.y) || 1; pad.x = (you.x - me.x) / d * k; pad.y = (you.y - me.y) / d * k; }
}
