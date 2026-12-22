/** A stand-in cook. Drops, pours, whistles, leads the fire through the nearest kernels, and steps off once the chain is long enough for its nerves. */
import { Feast } from '../src/feast.ts';
import { H, HZ, NONE, W, joined, siteOf, type Pad } from '../src/sim.ts';

export class Cook {
  mode: 'go' | 'wire' | 'lead' | 'off' = 'go'; since = 0; private path: number[] = []; private last = -1; private trail: number[] = [];
  readonly nerve: number; readonly slow: number;
  constructor(nerve = 15, slow = 10) { this.nerve = nerve; this.slow = slow; }
  think(s: Feast): Pad {
    const k = s.kettle, t = s.t, pad: Pad = { ...NONE }, here = Math.round(k.x) + Math.round(k.y) * W; if (s.over || s.down(k)) { this.mode = 'go'; this.since = t; this.trail = []; return pad; }
    if (here !== this.last) { this.trail.push(here); if (this.trail.length > 7) this.trail.shift(); this.last = here; this.path = []; }
    if (this.mode === 'go') { if (!s.chain && t - this.since > this.slow) { if (s.bombs.length === 0) { pad.bomb = true; this.mode = 'wire'; this.since = t; this.trail = [here]; } else { pad.whistle = true; } } else return this.flee(s, pad); return pad; }
    if (this.mode === 'wire') { this.steer(s, pad, t); pad.pour = t - this.since > 4; if (t - this.since > 60 || k.tank < 0.5) { pad.whistle = true; this.mode = 'lead'; this.since = t; } return pad; }
    if (this.mode === 'lead') { this.steer(s, pad, t); pad.pour = true; const n = s.chain?.links ?? 0; if (n >= this.nerve || k.tank < 0.06 || (t - this.since > 60 && !s.burning) || (!this.path.length && t - this.since > 20)) { this.mode = 'off'; this.since = t; } return pad; }
    if (!s.chain && t - this.since > 20) { this.mode = 'go'; this.since = t; } return this.flee(s, pad);
  }
  private cost(s: Feast, from: number, avoid: (c: number) => number) { const d = new Map([[from, 0]]), back = new Map<number, number>(), todo = [from]; while (todo.length) { todo.sort((a, b) => d.get(a)! - d.get(b)!); const c = todo.shift()!, x = c % W, y = Math.floor(c / W); for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const nx = x + dx, ny = y + dy, n = nx + ny * W; if (nx < 0 || ny < 0 || nx >= W || ny >= H || s.has(n) || !joined(x, y, nx, ny)) continue; const v = d.get(c)! + 1 + avoid(n); if (v < (d.get(n) ?? 1e9)) { d.set(n, v); back.set(n, c); if (!todo.includes(n)) todo.push(n); } } } return { d, back }; }
  private to(s: Feast, pad: Pad, c: number) { const k = s.kettle, dx = c % W - k.x, dy = Math.floor(c / W) - k.y, d = Math.hypot(dx, dy) || 1; pad.x = dx / d; pad.y = dy / d; }
  private steer(s: Feast, pad: Pad, t: number) {
    const k = s.kettle, here = Math.round(k.x) + Math.round(k.y) * W; if (!this.path.length) { const { d, back } = this.cost(s, here, c => this.trail.includes(c) ? 30 : 0), corn = new Map<number, number>(); for (const q of s.kernels) if (q.born <= t && q.due === Infinity) { const c = Math.round(q.x) + Math.round(q.y) * W; corn.set(c, (corn.get(c) ?? 0) + 1); } let best = -1, top = -1e9; for (const [c, n] of corn) if (c !== here && d.has(c)) { const v = Math.min(n, 6) - d.get(c)! * 1.3; if (v > top) { top = v; best = c; } } if (best < 0) for (const [c, v] of d) if (c !== here && v < 9 && v > top) { top = v; best = c; } for (let c = best; c >= 0 && c !== here; c = back.get(c)!) this.path.unshift(c); }
    if (this.path.length) this.to(s, pad, this.path[0]);
  }
  private flee(s: Feast, pad: Pad) { const k = s.kettle, here = Math.round(k.x) + Math.round(k.y) * W, wet = (c: number) => { let n = 0; for (const [i, j] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (s.wet[siteOf(c % W + i, Math.floor(c / W) + j)] >= 0.12) n++; return n; }; if (!wet(here) && Math.hypot(k.x - here % W, k.y - Math.floor(here / W)) < 0.2) return pad; if (!wet(here)) { this.to(s, pad, here); return pad; } const { d, back } = this.cost(s, here, c => wet(c) * 1.5 + (this.trail.includes(c) ? 6 : 0)); let best = -1, low = 1e9; for (const [c, v] of d) if (!wet(c) && v < low) { low = v; best = c; } let c = best; while (c >= 0 && back.get(c) !== here && c !== here) c = back.get(c)!; if (c >= 0) this.to(s, pad, c); return pad; }
}
export function play(index: number, seed: number, nerve: number, slow = 10, thief?: { think(s: Feast): Pad }) {
  const s = new Feast(seed, index), c = new Cook(nerve, slow), log = { got: 0, need: s.serving.need, chains: [] as number[], burnt: 0, lost: 0, won: false, gaps: [] as number[] };
  let heard = 0; while (!s.over && s.t < 200 * HZ) { s.step(c.think(s), thief ? thief.think(s) : NONE); for (const e of s.events) if (e.t > heard) { if (e.kind === 'bank') log.chains.push(s.best && e.n!); if (e.kind === 'spoilt') { log.burnt++; log.lost += e.n!; } } heard = s.t; if (c.mode === 'lead' && s.chain) { let near = 9; for (const h of s.heads()) near = Math.min(near, Math.hypot(h.x - s.kettle.x, h.y - s.kettle.y)); if (near < 9) log.gaps.push(near); } }
  log.got = s.got; log.won = s.over === 'kettle'; return log;
}
