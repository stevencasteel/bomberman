/** Rules the night shift must never break, checked over whole bot runs and a few staged moments. Run with: npm run test:night */
import { Game } from '../src/game.ts';
import { Input } from '../src/input.ts';
import { FLOORS, KING_FLOOR, boardOf, impsOf, dropsOf } from '../src/floors.ts';
import { LOOP } from '../src/config.ts';
import { makeBot } from './bot.ts';
(globalThis as any).window = { addEventListener() {}, removeEventListener() {} };
let failed = 0;
const check = (name: string, ok: boolean, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ` (${note})` : ''}`); };
const run = (g: Game, input: Input, n: number) => { for (let i = 0; i < n; i++) g.update(input); };

FLOORS.forEach((f, i) => {
  const b = boardOf(i + 1), seen = new Set(['1,11']), q = [[1, 11]];
  for (const [c, r] of q) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${c + dx},${r + dy}`; if (b[r + dy]?.[c + dx] && b[r + dy][c + dx] !== 'hard' && !seen.has(k)) { seen.add(k); q.push([c + dx, r + dy]); } }
  const inside = b.flat().filter(t => t !== 'hard').length;
  check(`${f.name}: 15 by 13, walled, every cell reachable`, b.length === 13 && b.every(r => r.length === 15 && r[0] === 'hard' && r[14] === 'hard') && b[0].every(t => t === 'hard') && b[12].every(t => t === 'hard') && seen.size === inside, `${seen.size}/${inside}`);
  check(`${f.name}: corners and first steps are clear`, [[1, 1], [13, 1], [1, 11], [13, 11], [2, 11], [2, 1], [12, 1]].every(([c, r]) => b[r][c] === 'floor'));
  check(`${f.name}: no imp starts within five cells of you`, impsOf(i + 1).every(c => Math.abs(c.col - 1) + Math.abs(c.row - 11) > 5) && dropsOf(i + 1).length > 0);
});

{ // Your own steam never hurts, and what you did loops.
  const g = new Game(), input = new Input(); g.minions = []; g.reserve = 1; (g as any).nextImp = 1e9;
  input.inject('right', true); run(g, input, 80); input.inject('right', false);
  const x = g.player.x; input.tap('bomb'); run(g, input, 1);
  check('blowing records a past self and leaves you standing', g.echoes.length === 1 && !g.dead && g.steams.length === 1);
  check('it goes off on a beat', g.echoes[0].popAt % LOOP.beat === 0);
  const at = g.echoes[0].popAt; run(g, input, 1);
  input.tap('bomb'); run(g, input, 1); check('no second bang until the ring fills', g.echoes.length === 1);
  while (g.tick < at) g.update(input);
  check('it goes off where you did', g.steams.some(s => s.from === g.echoes[0].id && Math.abs((s.col + .5) * 48 - x) <= 24));
  run(g, input, 12); check('standing in it makes yours a two', g.bestChain === 2 && !g.dead, `x${g.bestChain}`);
  run(g, input, 60 * 9); check('you always go off by eight seconds', g.pops >= 3);
  check('never more selves than you can keep', g.echoes.length <= g.capacity);
}
{ // Out of lives means the same floor again.
  const g = new Game(), input = new Input(); run(g, input, 2); (g as any).nextFloor(); g.lives = 1; g.protection = 0; (g as any).die(); run(g, input, 120);
  check('losing the last kettle restarts the floor, not the shift', g.floor === 2 && g.lives === 3 && g.retries === 1 && g.time > 1);
}
let wins = 0, worst = 1, slow = 0; const bad = new Set<string>();
for (let n = 0; n < 6; n++) {
  const g = new Game(), input = new Input(), bot = makeBot(10, 0.95, 5 + n * 31); let held: any = null;
  for (let i = 0; i < 60 * 60 * 10 && !g.finalTime; i++) {
    const m = bot(g); if (m.hold !== held) { if (held) input.inject(held, false); if (m.hold) input.inject(m.hold, true); held = m.hold; } if (m.tap) input.tap(m.tap);
    const t0 = performance.now(); g.update(input); slow = Math.max(slow, i > 600 ? performance.now() - t0 : 0); g.events = [];
    if (g.echoes.length > g.capacity) bad.add('too many selves');
    if (new Set(g.minions.map(m => m.id)).size !== g.minions.length) bad.add('two imps share a number');
    if (g.board[Math.floor(g.player.y / 48)][Math.floor(g.player.x / 48)] !== 'floor') bad.add('you are inside a wall');
    if (![g.player.x, g.player.y, ...g.minions.flatMap(m => [m.x, m.y]), ...g.rivals.flatMap(r => [r.x, r.y, r.hp])].every(Number.isFinite)) bad.add('a number went bad');
    for (const s of g.steams) if (s.power > g.echoes.length + 26) bad.add('a chain fed itself');
  }
  if (g.finalTime) wins++; worst = Math.max(worst, g.bestChain);
}
check('six whole shifts, no rule broken', bad.size === 0, [...bad].join(', ') || `best chain x${worst}, slowest tick ${slow.toFixed(1)} ms`);
check(`every shift can be finished (the King is floor ${KING_FLOOR})`, wins === 6, `${wins}/6`);
process.exit(failed ? 1 : 0);
