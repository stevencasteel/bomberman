#!/usr/bin/env node
/* Exact captures of the test kitchen. npm run kitchen:build && node scripts/kitchen.cjs <outDir> [scene ...] ; exits 1 on any page error. */
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', 'dist-kitchen'), out = path.resolve(process.argv[2] || 'shots'), only = process.argv.slice(3);
const [vw, vh] = (process.env.SIZE || '1280x800').split('x').map(Number), dsf = Number(process.env.DPR || 1);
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
  '0-cost': [6, `(q, play) => { play(q, ${pop(3, 14)}); const r = q.stage.renderer, c = q.stage.composer, render = c.render; r.info.autoReset = false; r.info.reset(); q.show(); q.bill = { calls: r.info.render.calls, triangles: r.info.render.triangles }; c.render = () => {}; const from = performance.now(); for (let i = 0; i < 40; i++) q.show(); q.bill.scriptMs = +((performance.now() - from) / 40).toFixed(2); c.render = render; }`],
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
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const type = f => ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' })[path.extname(f)] || 'application/octet-stream';
  const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type(f), 'content-security-policy': CSP }); r.end(fs.readFileSync(f)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errors = [], names = Object.keys(SCENES).filter(n => !only.length || only.some(o => n.startsWith(o)));
  for (const name of names) {
    const [room, src] = SCENES[name], page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: dsf }); page.setDefaultTimeout(60000);
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 600)}`); }); page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.address().port}/?bench&rooms=${room}${process.env.Q || ''}`); await page.waitForFunction(() => window.bench || document.title === 'x', null, { timeout: 60000 }).catch(() => errors.push(`${name}: never loaded`));
    const info = await page.evaluate(([src, play]) => { const q = window.bench; if (!q) return null; if (q.game.index === 0 && !/title/.test(src)) { } (0, eval)(src)(q, (0, eval)(play)); if (!/quiet\(60\)/.test(src)) { q.game.titleUp = false; q.game.titleGone = 9; } q.show(); const g = q.game; return { phase: g.phase, t: +g.t.toFixed(1), echoes: g.echoes.length, blasts: g.sim.blasts.map(b => b.power), ms: q.cost(), ...q.bill }; }, [src, PLAY]).catch(e => { errors.push(`${name}: ${e.message}`); return null; });
    await page.waitForTimeout(550); await page.screenshot({ path: path.join(out, `${name}.png`) }); await page.close(); console.log(name, JSON.stringify(info));
  }
  await browser.close(); server.close(); if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(2); });
