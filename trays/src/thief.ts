/**
 * The coffee pot at breakfast: greedy, leaky and easily startled. It never comes after you. It waddles to the biggest heap it
 * can reach, gulps the lot, and gets slower. Once it's had a few it starts to dribble, and the fire likes coffee just as much
 * as water, so a fat pot is laying its own fuse.
 */
import { H, HZ, NONE, W, floorAt, joined, type Pad } from './sim.ts';
import { TUNE } from './servings.ts';
import type { Feast } from './feast.ts';

/** For the picture: sniffing about, waddling to a heap, sleeping it off, running for its life, or sorry for itself. */
export type ThiefMood = 'sniff' | 'waddle' | 'doze' | 'panic' | 'sulk';
/** Kernels before it starts to leak. */
const LEAKS = 5;

export class Thief {
  mood: ThiefMood = 'sniff';
  private path: number[] = []; private replan = 0; private seen = 0; private calm = 0; private sulk = 0; private drip = 0;

  think(sim: Feast): Pad {
    const me = sim.pot, t = sim.t, pad: Pad = { ...NONE }; if (sim.over || !sim.guest) return pad; if (sim.down(me)) { this.mood = 'sulk'; this.sulk = t + 5 * HZ; this.path = []; return pad; }
    // Hungry it's sharp; full it takes a moment to notice, and longer if it was asleep.
    const near = this.fire(sim, me.x, me.y); this.seen = near < (sim.belly < LEAKS ? 3 : 2.4) ? this.seen + 1 : 0; if (this.seen > (this.mood === 'doze' ? 34 : 16)) { this.mood = 'panic'; this.calm = t + 1.2 * HZ; }
    if (this.mood === 'panic' && t > this.calm) { this.mood = 'sniff'; this.path = []; } if (this.mood === 'sulk' && t > this.sulk) this.mood = 'sniff';
    const full = sim.belly >= TUNE.belly; if (full && this.mood !== 'panic') this.mood = 'doze';
    if (t >= this.replan || (this.path.length && sim.blocked(this.path[0] % W, Math.floor(this.path[0] / W)))) this.plan(sim);
    if (this.mood !== 'doze') this.walk(sim, pad);
    // The fuller it is the more it leaks, and a frightened one can't hold it at all.
    this.drip = (this.drip + 1) % 120; const leak = sim.belly < LEAKS ? 0 : this.mood === 'doze' ? 26 : 26 + (sim.belly - LEAKS) * 8; pad.pour = this.mood === 'panic' ? sim.belly >= 2 : this.drip < leak; return pad;
  }

  /** How far off the nearest fire is, on this floor. */
  private fire(sim: Feast, x: number, y: number) { const h = floorAt(x, y); let d = 9; for (const f of sim.heads()) if (Math.abs(floorAt(f.x, f.y) - h) < 0.6) d = Math.min(d, Math.hypot(f.x - x, f.y - y)); return d; }
  private plan(sim: Feast) {
    const me = sim.pot, you = sim.kettle, t = sim.t, from = Math.round(me.x) + Math.round(me.y) * W, far = new Map([[from, 0]]), back = new Map<number, number>(), q = [from], scared = this.mood === 'panic', shy = this.mood === 'sulk'; this.replan = t + (scared ? 14 : 34);
    for (const c of q) { const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const nx = x + dx, ny = y + dy, n = nx + ny * W; if (nx < 0 || ny < 0 || nx >= W || ny >= H || far.has(n) || sim.has(n) || !joined(x, y, nx, ny)) continue; if (scared && this.fire(sim, nx, ny) < 0.9) continue; far.set(n, far.get(c)! + 1); back.set(n, c); q.push(n); } }
    const corn = new Map<number, number>(); for (const k of sim.kernels) if (k.due === Infinity) { const c = Math.round(k.x) + Math.round(k.y) * W; corn.set(c, (corn.get(c) ?? 0) + (k.gold ? 9 : 1)); }
    let best = from, top = -1e9; for (const [c, d] of far) {
      const x = c % W, y = Math.floor(c / W), n = corn.get(c) ?? 0, yours = Math.hypot(x - you.x, y - you.y);
      // Frightened, it goes wherever the fire isn't, by way of the food if it can.
      const v = scared ? Math.min(5, this.fire(sim, x, y)) * 1.6 - d * 0.35 + Math.min(4, n) * 0.4 : shy ? yours - d * 0.3 : (n ? n - d * 0.55 : -20 - d) - (yours < 1.5 ? 3 : 0) + (c === this.path[this.path.length - 1] ? 1 : 0); if (v > top) { top = v; best = c; }
    }
    this.path = []; for (let c = best; c !== from; c = back.get(c)!) this.path.unshift(c); if (!scared && !shy) this.mood = corn.get(best) ? 'waddle' : 'sniff';
    // Right on top of the heap: go and stand on whatever's left of it.
    if (!this.path.length && corn.get(from)) this.path = [from];
  }
  private walk(sim: Feast, pad: Pad) {
    const me = sim.pot; while (this.path.length && Math.hypot(this.path[0] % W - me.x, Math.floor(this.path[0] / W) - me.y) < 0.18) this.path.shift(); let gx = this.path[0] % W, gy = Math.floor(this.path[0] / W);
    // Close enough to smell one.
    if (!this.path.length || (this.path.length === 1 && this.mood === 'waddle')) { let d = 0.95; for (const k of sim.kernels) { const e = Math.hypot(k.x - me.x, k.y - me.y); if (k.due === Infinity && k.born <= sim.t && e < d && !sim.blocked(Math.round(k.x), Math.round(k.y))) { d = e; gx = k.x; gy = k.y; } } if (Number.isNaN(gx)) return; }
    const dx = gx - me.x, dy = gy - me.y, d = Math.hypot(dx, dy) || 1; pad.x = dx / d; pad.y = dy / d;
  }
}
