/** Plays the slice without pictures. npm test */
import assert from 'node:assert/strict';
import { FOOT, H, HIGH, HZ, NONE, Sim, TOP, W, WATER, floorAt, joined, siteOf, solid, type Pad } from '../src/sim.ts';
import { Rival } from '../src/rival.ts';

/** Run only the tests whose names match, so the long ones can go side by side. No pattern runs them all. */
const only = new RegExp(process.argv[2] ?? ''); let ran = 0;
const test = (name: string, f: () => void) => { if (!only.test(name)) return; ran++; f(); console.log('ok  ', name); };
const pad = (p: Partial<Pad>): Pad => ({ ...NONE, ...p });
const alone = () => { const s = new Sim(); s.pot.x = 9; s.pot.y = 0; s.kettle.x = 1; s.kettle.y = 5; return s; };
const run = (s: Sim, n: number, p: Partial<Pad> = {}) => { for (let i = 0; i < n; i++) s.step(pad(p), NONE); };

test('ramps join the floors, and only at their ends', () => {
  assert.equal(floorAt(2, TOP), HIGH); assert.ok(Math.abs(floorAt(2, FOOT)) < 1e-9); assert.ok(joined(2, 2, 2, 3) && joined(2, 4, 2, 5)); assert.ok(!joined(1, 4, 2, 4)); assert.ok(solid(1, 3) && solid(5, 1));
});
test('you can walk up a ramp from a sloppy angle and come down again', () => {
  const s = alone(); s.kettle.x = 2.42; s.kettle.y = 5.1; run(s, 90, { y: -1 }); assert.ok(s.kettle.y < 2, `got to ${s.kettle.y}`); run(s, 100, { y: 1 }); assert.ok(s.kettle.y > 5, `got back to ${s.kettle.y}`);
});
test('nobody can be walked into a wall or out of the trays', () => {
  const s = new Sim(3); for (let i = 0; i < 20000; i++) { const a = Math.floor(i / 23) * 2.4; s.step(pad({ x: Math.cos(a), y: Math.sin(a) }), NONE); const cx = Math.round(s.kettle.x), cy = Math.round(s.kettle.y); assert.ok(!s.blocked(cx, cy), `${s.kettle.x},${s.kettle.y}`); assert.ok(cx >= 0 && cy >= 0 && cx < W && cy < H); }
});
test('the whistle sends the blast down the line', () => {
  const s = alone(); s.kettle.y = 5.0; s.kettle.x = 0.5; run(s, 1, { bomb: true }); run(s, 100, { x: 1, pour: true }); const x = s.kettle.x; assert.ok(x > 3.5, `${x}`); const far = siteOf(x - 0.2, 5); assert.ok(s.wet[far] > 0.5, 'the line is wet'); assert.ok(s.brew[far] === WATER);
  // Step off it, then blow.
  run(s, 40, { y: 1 }); run(s, 1, { whistle: true }); run(s, 90); assert.ok(s.t - s.burnt[far] < 120, 'the far end burned'); assert.equal(s.wet[far], 0); assert.equal(s.kettle.lives, 3);
});
test('standing on your own line is a mistake', () => {
  const s = alone(); s.kettle.y = 5; run(s, 1, { bomb: true }); run(s, 100, { x: 1, pour: true }); run(s, 1, { whistle: true }); run(s, 90); assert.equal(s.kettle.lives, 2);
});
test('water poured at the top runs down to the bottom', () => {
  const s = alone(); s.kettle.x = 2; s.kettle.y = 1.6; s.kettle.face = 0; run(s, 60, { pour: true }); run(s, 160); assert.ok(s.wet[siteOf(2, 4.3)] > 0.2, 'foot of the ramp is wet');
  s.bombs.push({ id: 99, who: 'kettle', x: 2, y: 1.2, at: s.t, due: s.t + 1 }); s.kettle.x = 8; run(s, 60); assert.ok(s.t - s.burnt[siteOf(2, 4.3)] < 60, 'and the fire follows it');
});
test('blasts stay on their own floor', () => { const s = alone(); s.bombs.push({ id: 9, who: 'pot', x: 4, y: 2, at: 0, due: 1 }); s.kettle.x = 4; s.kettle.y = 5; run(s, 30); assert.ok(s.burnt[siteOf(4, 1.4)] > 0); assert.ok(s.burnt[siteOf(3.6, 4)] < 0); });
test('sugar breaks and shelters what is behind it', () => { const s = alone(); s.bombs.push({ id: 9, who: 'pot', x: 4, y: 5, at: 0, due: 1 }); s.kettle.x = 0; s.kettle.y = 7; run(s, 40); assert.ok(!s.has(5 + 5 * W)); assert.ok(!s.has(4 + 4 * W)); });

test('the coffee pot can fight', () => {
  const ends = { kettle: 0, pot: 0, neither: 0 }; let ticks = 0, own = 0, hits = 0, idle = 0;
  for (let g = 0; g < 24; g++) {
    // Somebody ordinary: wanders, lays lines sometimes, is slow to notice.
    const s = new Sim(g * 77 + 5), pot = new Rival(), you = new Rival(26 + g % 20, 'kettle'); let last = { x: 0, y: 0 }, still = 0;
    while (!s.over && s.t < 150 * HZ) { const seen = s.events.length ? s.events[s.events.length - 1].t : 0; s.step(you.think(s), pot.think(s)); if (s.pot.hitAt === s.t) { hits++; } if (Math.hypot(s.pot.x - last.x, s.pot.y - last.y) < 0.004) still++; last = { x: s.pot.x, y: s.pot.y }; void seen; }
    ends[s.over ?? 'neither']++; ticks += s.t; idle += still / s.t; own += s.pot.lives;
  }
  console.log('     ', ends, 'average', Math.round(ticks / 24 / HZ), 's; pot hit', hits, 'times; standing still', Math.round(idle / 24 * 100), '%'); assert.ok(ends.neither <= 3); assert.ok(ends.pot >= 5);
});
test('the pot is easier at first', () => {
  const beaten = [0, 0.5, 1].map(skill => { let pot = 0, hits = 0, own = 0; for (let g = 0; g < 16; g++) { const s = new Sim(g * 31 + 9), a = new Rival(Math.round(34 - 18 * skill), 'pot', skill), b = new Rival(30, 'kettle', 0.6); while (!s.over && s.t < 120 * HZ) s.step(b.think(s), a.think(s)); if (s.over === 'pot') pot++; hits += 3 - s.kettle.lives; own += 3 - s.pot.lives; } console.log(`      skill ${skill}: pot won ${pot} of 16, landed ${hits}, took ${own}`); return pot; }); assert.ok(beaten[0] < beaten[2] && beaten[0] <= 6);
});
test('left to itself it goes for somebody who does nothing', () => { let own = 0; for (let g = 0; g < 10; g++) { const s = new Sim(g + 1), pot = new Rival(); while (!s.over && s.t < 90 * HZ) s.step(NONE, pot.think(s)); own += 3 - s.pot.lives; assert.equal(s.over, 'pot', `game ${g} at ${Math.round(s.t / HZ)} s, pot lives ${s.pot.lives}, kettle ${s.kettle.lives}`); if (!g) console.log('      beat a statue in', Math.round(s.t / HZ), 's'); } console.log('      blew itself up', own, 'times in 10 games'); });
assert.ok(ran, 'no test has a name like that');
