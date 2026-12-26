#!/usr/bin/env node
/* Exact captures of the test kitchen. npm run build && node scripts/shots/kitchen.cjs <outDir> [scene ...] ; exits 1 on any page error. */
const path = require('path'); const { visit, each, size, folder } = require('../browser.cjs');
// Plays a room's own solution script, then stops where the scene asks.
const PLAY = `(q, until) => { const { game: g, controls: c } = q, W = 'URDL'; const key = (d, on) => { const code = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][d]; dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code })); };
  let steps = 0; const quiet = q.quiet; while (steps++ < 9000) {
    if (until(g)) return; if (g.phase === 'ready' && g.wait > 1.2) { const script = g.level.solution[g.echoes.length].split(' '); q.plan = []; for (const s of script) { const d = W.indexOf(s[0]); if (d >= 0) q.plan.push([d, +s.slice(1) * 10]); else if (s[0] === 'w') q.plan.push([-1, +s.slice(1) * 10]); else if (s === 'x') q.plan.push(['x', 1]); else q.plan.push([-1, 9999]); } q.down = -1; g.phase = 'run'; }
    if (g.phase === 'run' && q.plan && !g.sim.liveDone) { const p = q.plan[0]; if (p) { if (p[0] === 'x') { c.fire('pop'); q.plan.shift(); } else { const m = g.sim.t; if (p[0] >= 0) { if (q.down !== p[0]) { if (q.down >= 0) key(q.down, false); key(p[0], true); q.down = p[0]; q.from = m; } if (m - q.from >= p[1] - 1) { key(p[0], false); q.down = -1; q.plan.shift(); } } else { if (q.held === undefined) q.held = m; if (m - q.held >= p[1]) { q.held = undefined; q.plan.shift(); } } } } }
    if (g.phase !== 'run' && q.down >= 0) { key(q.down, false); q.down = -1; } if (g.phase !== 'run') q.held = undefined;
    quiet(1); } }`;
const pop = (n, after) => `g => g.phase === 'run' && g.sim.blasts.some(b => b.power >= ${n} && g.t - b.t >= ${after})`;
const SCENES = {
  // Not a picture so much as a bill: what the busiest moment costs, leaving out the graphics card.
  '0-cost': [6, `(q, play) => { play(q, ${pop(3, 14)}); const r = q.stage.renderer, c = q.stage.film, render = c.render; r.info.autoReset = false; r.info.reset(); q.show(); q.bill = { calls: r.info.render.calls, triangles: r.info.render.triangles }; c.render = () => {}; const from = performance.now(); for (let i = 0; i < 40; i++) q.show(); q.bill.scriptMs = +((performance.now() - from) / 40).toFixed(2); c.render = render; }`],
  '1-title': [0, `(q, play) => q.quiet(60)`],
  '1-pop': [0, `(q, play) => play(q, ${pop(1, 5)})`],
  '1-after': [0, `(q, play) => play(q, ${pop(1, 40)})`],
  '2-cups': [1, `(q, play) => { play(q, g => g.phase === 'ready' && g.echoes.length === 1); q.quiet(40); }`],
  '3-chest': [2, `(q, play) => play(q, ${pop(1, 16)})`],
  '4-ready': [3, `(q, play) => { play(q, g => g.phase === 'ready' && g.echoes.length === 1); q.quiet(40); }`],
  '4-walk': [3, `(q, play) => play(q, g => g.phase === 'run' && g.echoes.length === 1 && g.t >= 26)`],
  '4-chain': [3, `(q, play) => play(q, ${pop(2, 7)})`],
  '4-rewind': [3, `(q, play) => play(q, g => g.phase === 'rewind' && g.t < 45)`],
  '5-hats': [4, `(q, play) => play(q, ${pop(2, 4)})`],
  '7-ready': [6, `(q, play) => { play(q, g => g.phase === 'ready' && g.echoes.length === 2); q.quiet(40); }`],
  '7-chain': [6, `(q, play) => play(q, ${pop(3, 6)})`],
  '8-shelf': ['0,3,6', `(q, play) => { q.quiet(30); q.game.save.reached = 1; q.game.save.done = [0]; q.game.picking = true; q.game.pick = 1; }`],
  '9-end': [0, `(q, play) => play(q, g => g.phase === 'ending' && g.endingAge > 2)`],
  '7-after': [6, `(q, play) => play(q, ${pop(3, 34)})`],
};
// As strict as anywhere this is likely to be hosted.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; connect-src 'self'";
async function main() {
  const out = folder(process.argv[2]), page = { viewport: size(), deviceScaleFactor: Number(process.env.DPR || 1) };
  await visit('kitchen', { film: true, headers: { 'content-security-policy': CSP } }, ({ open }) => each(SCENES, process.argv.slice(3), async (name, [room, src]) => {
    const p = await open(`?bench&rooms=${room}${process.env.Q || ''}`, page, { name }); await p.waitForFunction(() => window.bench);
    const info = await p.evaluate(([src, play, title]) => {
      const q = window.bench, g = q.game; (0, eval)(src)(q, (0, eval)(play)); if (!title) { g.titleUp = false; g.titleGone = 9; }
      q.show(); return { phase: g.phase, t: +g.t.toFixed(1), echoes: g.echoes.length, blasts: g.sim.blasts.map(b => b.power), ms: q.cost(), ...q.bill };
    }, [src, PLAY, name.endsWith('title')]);
    await p.waitForTimeout(550); await p.screenshot({ path: path.join(out, `${name}.png`) }); await p.close(); console.log(name, JSON.stringify(info));
  }));
}
// The reel plays the same way.
if (require.main === module) main(); else module.exports = { PLAY };
