/** The rules of breakfast, without pictures. node breakfast/tests/feast.ts */
import assert from 'node:assert/strict';
import { Feast, PLAIN, type Kernel } from '../src/feast.ts';
import { SERVINGS, TUNE } from '../src/servings.ts';
import { Thief } from '../src/thief.ts';
import { GW, H, HZ, NONE, W, cellOf, floorAt, isOpen, joined, siteOf, solid, type Pad } from '../src/sim.ts';
import { PEOPLE, play } from './cook.ts';

const test = (name: string, f: () => void) => { const t = performance.now(); f(); console.log('ok  ', name, `(${Math.round(performance.now() - t)} ms)`); };
const pad = (p: Partial<Pad>): Pad => ({ ...NONE, ...p });
/** Bare trays with you at (x, y): no lumps, no kernels, nothing falling. */
const bare = (x: number, y: number, index = 0) => { const s = new Feast(3, index); s.sugar.clear(); s.kernels = []; s.step = function (k, p) { this.left = Math.max(this.left, 1000); (this as unknown as { lumpAt: number; rainAt: number; goldAt: number }).lumpAt = (this as unknown as { rainAt: number }).rainAt = (this as unknown as { goldAt: number }).goldAt = 1e9; Feast.prototype.step.call(this, k, p); }; Object.assign(s.kettle, { x, y }); Object.assign(s.pot, { x: 9, y: 0 }); return s; };
/** Put a chain on the fire without the popping, to see what a long one does to the gap. */
const long = (s: Feast, n: number) => { s.chain ??= { links: 0, worth: 0, tier: 1, at: s.t, last: s.t, shaved: 0 }; s.chain.links = n; s.chain.tier = s.tierAt(n); };
const kernel = (x: number, y: number, id = 900): Kernel => ({ id, x, y, vx: 0, vy: 0, born: -100, due: Infinity, rolled: 0, gold: false });
const go = (s: Feast, n: number, p: Partial<Pad> = {}, each: () => void = () => {}) => { for (let i = 0; i < n; i++) { s.step(pad(p), NONE); each(); } };
const said = (s: Feast, kind: string) => s.events.filter(e => e.kind === kind && (kind !== 'hit' || e.who === 'kettle'));
/** Drop one, pour away from it and whistle. */
const lead = (s: Feast, x: number, y: number) => { go(s, 1, { bomb: true }); go(s, 5, { x, y }); go(s, 42, { x, y, pour: true }); go(s, 1, { x, y, pour: true, whistle: true }); };

test('the fire hangs behind whoever is pouring, closer as the chain grows', () => {
  const dist = [0, TUNE.gapOver].map(n => { const s = bare(0, 5); lead(s, 1, 0); if (n) long(s, n); const seen: number[] = []; go(s, 100, { x: 1, pour: true }, () => { if (n && s.chain) long(s, n); if (s.kettle.x > 6 && s.kettle.x < 9.3) seen.push(s.close); }); assert.ok(seen.length > 20, 'ran the length of the tray'); assert.equal(said(s, 'hit').length, 0); return seen.reduce((a, b) => a + b, 0) / seen.length; });
  assert.ok(dist[0] > 2 && dist[0] < 3.3, `starts ${dist[0].toFixed(2)} cells back`); assert.ok(dist[1] > 0.6 && dist[1] < 1.4, `ends up ${dist[1].toFixed(2)} back`);
});
test('it never catches somebody who keeps running straight, on any serving, on the flat or on a ramp', () => {
  for (const [x, y, dx, dy, n, stop] of [[0, 5, 1, 0, 150, 9.6], [2, 7, 0, -1, 130, 0.4], [8, 0, 0, 1, 130, 6.6]] as const) for (const links of [0, 100]) for (const index of [0, 3, 12]) {
    let on = true; const r = bare(x, y, index); lead(r, dx, dy); for (let i = 0; i < n; i++) { if (links && r.chain) long(r, links); on = on && (dx ? r.kettle.x < stop : dy > 0 ? r.kettle.y < stop : r.kettle.y > stop); r.step(pad(on ? { x: dx, y: dy, pour: true } : {}), NONE); if (!on) break; assert.equal(said(r, 'hit').length, 0, `caught at ${r.kettle.x.toFixed(1)},${r.kettle.y.toFixed(1)} with ${links} links, serving ${index + 1}`); }
  }
});
test('let go and keep walking, or step to the side, and you bank it', () => {
  for (const index of [0, 2, 12]) for (const [x, y] of [[1, 0], [0, 1], [0, -1]]) { const s = bare(0, 5, index); lead(s, 1, 0); s.kernels.push(kernel(1, 5)); go(s, 40, { x: 1, pour: true }, () => { if (s.chain) long(s, 60); }); assert.ok(s.kettle.x < 9); go(s, 30, { x, y }); go(s, 90); assert.equal(said(s, 'hit').length, 0, `burnt stepping ${x},${y} on serving ${index + 1} at ${s.kettle.x.toFixed(2)},${s.kettle.y.toFixed(2)}`); assert.equal(said(s, 'bank').length, 1); assert.equal(s.chain, null); assert.ok(s.got > 0); }
});
test('letting go halfway up or down a ramp is safe as long as you keep going', () => {
  for (const [from, to] of [[7, -1], [0, 1]]) for (const at of [3, 3.5, 4]) { const s = bare(2, from, 2); lead(s, 0, to); for (let i = 0; i < 90 && (to < 0 ? s.kettle.y > at : s.kettle.y < at); i++) { if (s.chain) long(s, 60); go(s, 1, { y: to, pour: true }); } go(s, 45, { y: to }); go(s, 120); assert.equal(said(s, 'hit').length, 0, `burnt letting go at ${at} going ${to}`); }
});
test('stand still and pour, and it gets you, and the chain with you', () => {
  const s = bare(0, 5); lead(s, 1, 0); s.kernels.push(kernel(1, 5)); go(s, 30, { x: 1, pour: true }); assert.ok(s.chain!.links >= 1); go(s, 120, { pour: true }); assert.equal(said(s, 'hit').length, 1); assert.equal(said(s, 'spoilt').length, 1); assert.equal(s.chain, null); assert.equal(s.got, 0); assert.ok(s.corn.every(c => c.fate === 'burnt'));
});
test('your own bomb throws you and does not burn you, wet or dry, wherever you stand in it', () => {
  for (const wet of [false, true]) for (let i = 0; i < 12; i++) for (const r of [0, 0.3, 0.8]) {
    const a = i / 12 * 6.283, s = bare(5 + Math.cos(a) * r, 6 + Math.sin(a) * r); if (wet) for (let q = 0; q < s.wet.length; q++) if (isOpen(q) && Math.hypot(q % GW / 8 - 5.4, Math.floor(q / GW) / 8 - 6.4) < 1.5) { s.wet[q] = 1; s.wetAt[q] = s.t; }
    s.bombs.push({ id: 9, who: 'kettle', x: 5, y: 6, at: 0, due: 1 }); const x = s.kettle.x, y = s.kettle.y; let far = 0; go(s, 30, {}, () => { far = Math.max(far, Math.hypot(s.kettle.x - x, s.kettle.y - y)); }); assert.equal(said(s, 'fling').length, 1); assert.equal(said(s, 'hit').length, 0, `burnt ${r} away at ${i}/12`); assert.ok(far > 0.15, `went ${far.toFixed(2)} from ${r} away at ${i}/12`);
  }
});
test('drop one with the fire at your heels and it throws you clear, still pouring', () => {
  for (const index of [0, 3, 12]) { const ahead = [false, true].map(bomb => { const s = bare(0, 5, index); lead(s, 1, 0); let far = 0; for (let i = 0; i < 95; i++) { if (s.chain) long(s, 60); s.step(pad({ x: 1, pour: true, bomb: bomb && i === 45 }), NONE); assert.equal(said(s, 'hit').length, 0, `burnt at ${s.kettle.x.toFixed(1)}`); if (s.flungAt > 0) far = Math.max(far, s.close === Infinity ? 0 : s.close); } if (bomb) { assert.equal(said(s, 'fling').length, 1); assert.ok(s.chain, 'and the chain goes on'); assert.ok(far > 1.6, `only ${far.toFixed(2)} clear`); } return s.kettle.x; }); assert.ok(ahead[1] > ahead[0] + 0.5, `${ahead}`); }
});
test('old lines are quick: fire crosses one far faster than you can', () => {
  const s = bare(0, 5); go(s, 1, { bomb: true }); go(s, 5, { x: 1 }); go(s, 140, { x: 1, pour: true }); go(s, 40, { y: 1 }); go(s, 60); go(s, 1, { whistle: true }); const t = s.t; let far = 0; go(s, 100, {}, () => { if (!far && s.burnt[siteOf(7, 5)] > t) far = s.t - t; }); assert.ok(far > 0 && far < 75, `${far} ticks for 7 cells`);
});
test('kernels set each other off, and carry the fire over a dry gap', () => {
  const s = bare(9, 7); for (let i = 0; i < 9; i++) s.kernels.push(kernel(2 + i * 0.45, 5, 900 + i)); s.bombs.push({ id: 9, who: 'kettle', x: 0.8, y: 5, at: 0, due: 1 }); const wet = siteOf(6, 5); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 8; j++) { const q = wet + j + i * GW; s.wet[q] = 1; s.wetAt[q] = -500; } go(s, 150); assert.equal(said(s, 'pop').length, 9); assert.ok(s.burnt[siteOf(6.8, 5)] > 0, 'the puddle on the far side burned');
});
test('lumps give up everything that was in them', () => {
  const s = new Feast(5, 0); s.kernels = []; s.kettle.x = 0; s.kettle.y = 7; let lumps = 0; const treats = s.serving.lumps.filter(l => l[2]).length; for (const [x, y] of s.serving.lumps) { lumps++; s.bombs.push({ id: 100 + lumps, who: 'pot', x, y, at: 0, due: 1 }); } let pops = 0, heard = 0; s.kettle.hitAt = 0; for (let i = 0; i < 120; i++) { s.kettle.hitAt = s.t; s.step(NONE, NONE); for (const e of s.events) if (e.t > heard && e.kind === 'pop') pops++; heard = s.t; } assert.ok(pops >= lumps * TUNE.lump, `${pops} pops from ${lumps} lumps`); assert.equal(s.treats.length, treats);
});
test('fire going past a lump is enough to break it', () => { const s = bare(0, 5); s.sugar.set(4 + 4 * W, Infinity); lead(s, 1, 0); go(s, 110, { x: 1, pour: true }); assert.ok(!s.has(4 + 4 * W)); });
test('a golden one is worth several', () => { const s = bare(9, 7); s.kernels.push({ ...kernel(2, 5), gold: true }); s.bombs.push({ id: 9, who: 'kettle', x: 2, y: 5, at: 0, due: 1 }); go(s, 60); assert.equal(said(s, 'gold').length, 1); go(s, 60); assert.equal(s.got, TUNE.gold); });
test('blow up a fat pot and it all goes on the chain', () => {
  const s = bare(0, 7, 1); s.pot.x = 5; s.pot.y = 5; s.belly = 10; s.bombs.push({ id: 9, who: 'kettle', x: 5.6, y: 5, at: 0, due: 1 }); go(s, 100); assert.equal(said(s, 'spill').length, 1); assert.equal(said(s, 'pop').length, 10); assert.equal(s.belly, 0); go(s, 60); assert.ok(s.got > 10);
});
test('fire runs along coffee too', () => { const s = bare(0, 7, 1); s.pot.x = 3; s.pot.y = 5; for (let i = 0; i < 70; i++) s.step(NONE, pad({ x: 1, pour: true })); for (let i = 0; i < 20; i++) s.step(NONE, pad({ y: -1 })); s.bombs.push({ id: 9, who: 'kettle', x: 3, y: 5, at: 0, due: s.t + 1 }); go(s, 120); assert.ok(s.burnt[siteOf(5.6, 5)] > 0); });
test('the pot shoves nobody: you walk straight through where it was', () => { const s = bare(1, 5, 1); s.pot.x = 3; s.pot.y = 5; go(s, 90, { x: 1 }); const alone = bare(1, 5); go(alone, 90, { x: 1 }); assert.ok(Math.abs(s.kettle.x - alone.kettle.x) < 0.02); });
test('the last chain counts after the bell, and nothing falls once it has gone', () => {
  const s = new Feast(3, 0); s.sugar.clear(); s.kernels = [kernel(3, 5), kernel(6, 5, 901)]; Object.assign(s.kettle, { x: 0, y: 5 }); lead(s, 1, 0); s.left = 1; go(s, 40, { x: 1, pour: true }); assert.equal(said(s, 'bell').length, 1); assert.ok(!s.over && s.chain); go(s, 30, { y: 1 }); go(s, 120); assert.ok(s.over); assert.ok(s.got > 0);
});

/** Everywhere you could stand if you were willing to break a few lumps. */
const reach = (() => { const seen = new Set([1 + 7 * W]), q = [...seen]; for (const c of q) { const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const n = x + dx + (y + dy) * W; if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || seen.has(n) || !joined(x, y, x + dx, y + dy)) continue; seen.add(n); q.push(n); } } return [...seen]; })();
test('every serving starts with somewhere to go, and every lump can be got at', () => {
  assert.equal(reach.length, [...Array(W * H).keys()].filter(c => !solid(c % W, Math.floor(c / W))).length);
  for (let i = 0; i < 6; i++) { const s = new Feast(1, i), seen = new Set([1 + 7 * W]), q = [...seen]; for (const [x, y] of s.serving.lumps) assert.ok(!solid(x, y), `serving ${i + 1}: lump in the wall at ${x},${y}`); assert.ok(!s.blocked(1, 7) && !s.blocked(9, 0)); for (const c of q) { const x = c % W, y = Math.floor(c / W); for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) { const n = x + dx + (y + dy) * W; if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || seen.has(n) || s.blocked(x + dx, y + dy) || !joined(x, y, x + dx, y + dy)) continue; seen.add(n); q.push(n); } } const free = [...Array(W * H).keys()].filter(c => !s.blocked(c % W, Math.floor(c / W))); assert.deepEqual(free.filter(c => !seen.has(c)), [], `serving ${i + 1} has a shut-off corner`); }
});
test('whole servings: they end, nobody is walled in, and no kernel is ever lost', () => {
  for (let g = 0; g < 18; g++) {
    const index = g % 6, s = new Feast(g * 101 + 1, index), pot = new Thief(), under = new Map<number, number>(); let a = 0;
    // Somebody with no plan at all, leaning on every button.
    while (!s.over) {
      if (s.t % 25 === 0) a = s.random() * 6.283; s.step(pad({ x: Math.cos(a), y: Math.sin(a), pour: s.t % 400 > 90, bomb: s.t % 200 === 5, whistle: s.t % 200 === 150 }), pot.think(s)); assert.ok(s.t < 130 * HZ, 'a serving went on for ever');
      for (const b of [s.kettle, s.pot]) assert.ok(!s.blocked(Math.round(b.x), Math.round(b.y)), `${b.who} is inside something at ${b.x.toFixed(2)},${b.y.toFixed(2)}`);
      if (s.t % 20) continue; for (const k of s.kernels) { if (k.born > s.t) continue; const q = siteOf(k.x, k.y); assert.ok(isOpen(q), `kernel in a wall at ${k.x},${k.y}`); const h = floorAt(k.x, k.y); assert.ok(reach.some(c => Math.hypot(c % W - k.x, Math.floor(c / W) - k.y) < 0.8 && Math.abs(floorAt(c % W, Math.floor(c / W)) - h) < 0.5), `nobody could reach ${k.x},${k.y}`); if (s.has(cellOf(q))) { under.set(k.id, (under.get(k.id) ?? 0) + 1); assert.ok(under.get(k.id)! < 6, 'kernel stuck under a lump'); } else under.delete(k.id); }
    }
  }
});
test('the pot eats, leaks and can be caught, but never comes after you', () => {
  // Left alone it fills up and nods off.
  const s = new Feast(4, 1), pot = new Thief(); for (let i = 0; i < 45 * HZ; i++) s.step(NONE, pot.think(s)); assert.ok(s.belly >= 8, `ate ${s.belly}`); assert.ok(s.brew.some((b, q) => b === 2 && s.wet[q] > 0.1), 'left some coffee behind'); assert.equal(said(s, 'hit').length, 0);
});
test('people: the first serving is kind, the third is not, and nerve pays', () => {
  const some = (i: number, who: keyof typeof PEOPLE, n: number, nerve?: number) => Array.from({ length: n }, (_, g) => play(i, g * 7919 + 3, { ...PEOPLE[who], ...(nerve ? { nerve } : {}) }, SERVINGS(i).pot ? new Thief() : undefined, PLAIN)), rate = (l: { won: boolean }[]) => l.filter(o => o.won).length / l.length, mean = (l: { got: number }[]) => l.reduce((a, o) => a + o.got, 0) / l.length;
  const a = some(0, 'first', 14), b = some(2, 'first', 10), c = some(1, 'ordinary', 10), early = a.map(l => l.first).sort((x, y) => x - y)[7]; assert.ok(rate(a) >= 0.7, `first serving ${rate(a)}`); assert.ok(early < 15, `first bank at ${early} s`); assert.ok(rate(b) <= 0.5, `third serving ${rate(b)}`); assert.ok(rate(c) >= 0.6, `ordinary on the second ${rate(c)}`);
  const shy = mean(some(1, 'good', 10, 5)), bold = mean(some(1, 'good', 10, 36)), daft = mean(some(1, 'first', 10, 90)), wise = mean(some(1, 'first', 10, 12)); console.log(`      good: ${Math.round(shy)} stepping off early, ${Math.round(bold)} hanging on; first-timer: ${Math.round(wise)} stepping off, ${Math.round(daft)} never`); assert.ok(bold > shy * 1.25 && wise > daft);
});
