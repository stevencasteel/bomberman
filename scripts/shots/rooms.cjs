#!/usr/bin/env node
/*
 * Exact headless captures of the real build. Uses `?bench`, where the page's clock only moves when told to.
 *   npm run build && node scripts/shots/rooms.cjs <outDir> [name ...]
 * Exits non-zero on any console or page error.
 */
const path = require('path'); const { visit, each, size, folder } = require('../browser.cjs');
const out = folder(process.argv[2]), page = { viewport: size(), deviceScaleFactor: Number(process.env.DPR || 1) };

/** Play a room's authored solution through real inputs. `takes` = how many selves to record first; `ticks` = where to stop in the next. */
const SCENES = {
  '01-title': { room: 0, wait: 1.2 },
  '02-first-pop': { room: 0, title: true, takes: 0, after: 7 },
  '03-two-cups': { room: 1, takes: 1, wait: 0.8 },
  '04-rewind': { room: 2, takes: 0, rewind: 0.45 },
  '05-run-into-it': { room: 3, takes: 1, ticks: 45 },
  '06-dominoes': { room: 6, takes: 2, ticks: 40 },
  '07-dominoes-go': { room: 6, takes: 2, after: 9 },
  '08-plumbing': { room: 11, takes: 1, after: 8 },
  '09-relay': { room: 12, takes: 2, ticks: 150 },
  '10-party-line': { room: 14, takes: 2, wait: 0.8 },
  '11-everybody': { room: 15, takes: 3, after: 12 },
  '12-king': { room: 16, takes: 1, ticks: 104 },
  '13-king-gapes': { room: 17, takes: 3, ticks: 129 },
  '14-king-finale': { room: 18, takes: 4, after: 5 },
  '15-king-falls': { room: 18, takes: 4, after: 62 },
  '16-rooms': { room: 5, rooms: true },
  '17-ending': { ending: 7 },
};

visit('', {}, ({ open }) => each(SCENES, process.argv.slice(3), async (name, scene) => {
  const p = await open('?bench', page, { name }); await p.waitForFunction(() => window.bench);
  console.log(name, await p.evaluate(run, scene)); await p.screenshot({ path: path.join(out, `${name}.png`) }); await p.close();
}, 4));

function run(o) {
  const { game: g, controls: c, advance } = window.bench, F = 1 / 60;
  g.save.reached = 18;
  if (o.ending) { g.save.pops = 57; g.save.chain = 6; g.save.seconds = 1112; g.index = 18; g.phase = 'ending'; g.titleUp = false; advance(o.ending); return 'ending'; }
  if (o.room || o.title) g.go(o.room);
  if (o.title) { g.titleUp = true; }
  if (o.rooms) { g.save.done = [0, 1, 2, 3, 4]; g.save.reached = 6; g.picking = true; g.pick = 5; advance(0.1); return 'rooms'; }
  const act = tick => { // follow the script for this take, one loop tick at a time
    const plan = []; for (const k of g.level.solution[g.echoes.length].split(' ')) { const d = 'URDL'.indexOf(k[0]), n = Number(k.slice(1) || 1) * 10; if (d >= 0) for (let i = 0; i < n; i++) plan.push(d); else if (k[0] === 'w') for (let i = 0; i < n; i++) plan.push(null); else plan.push(k); }
    return plan[tick];
  };
  const drive = stop => {
    // Leading waits: nudge the clock into motion without moving anyone by pressing nothing but starting the phase.
    for (let guard = 0; guard < 4000; guard++) {
      if (stop()) return;
      if (g.phase === 'ready' || g.phase === 'run') {
        const a = act(g.phase === 'ready' ? 0 : g.sim.t);
        c.clear();
        if (typeof a === 'number') { for (const d of [0, 1, 2, 3]) c.release(d); c.press(a); c.tap = null; }
        else if (a === 'x') c.fired.add('pop');
        if (g.phase === 'ready' && typeof a !== 'number') g.phase = 'run';
      }
      g.update(F);
    }
  };
  for (let n = 0; n < (o.takes || 0); n++) { const want = n + 1; drive(() => g.echoes.length === want && g.phase === 'ready'); }
  c.clear();
  if (o.wait) { advance(o.wait); return `echoes ${g.echoes.length}`; }
  if (o.ticks) { drive(() => g.sim.t >= o.ticks); advance(0); }
  else if (o.rewind) { drive(() => g.phase === 'rewind'); let k = 0; while (g.t / g.from > o.rewind && k++ < 200) g.update(F); advance(0); }
  else { drive(() => g.sim.blasts.length && g.sim.t >= g.sim.blasts[g.sim.blasts.length - 1].t + o.after && (g.sim.won || !g.sim.selves.some(s => s.primedAt <= g.sim.t + 2 && s.popAt > g.sim.t)) && g.sim.live.popAt <= g.sim.t); advance(0); }
  return `t=${g.sim.t} blasts=${g.sim.blasts.map(b => b.power)} won=${g.sim.won} phase=${g.phase}`;
}
