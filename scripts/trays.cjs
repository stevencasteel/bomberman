#!/usr/bin/env node
/* Exact captures of the stacked trays. npm run trays:build && node scripts/trays.cjs <outDir> [scene ...] ; exits 1 on any page error. */
const fs = require('fs'), path = require('path'), http = require('http'); const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', process.env.OUT || 'dist-trays'), out = path.resolve(process.argv[2] || 'shots'), only = process.argv.slice(3), [vw, vh] = (process.env.SIZE || '1280x800').split('x').map(Number);
const SCENES = {
  title: 'q.run(90)',
  walk: 'q.begin(); q.quiet = true; q.run(30); q.run(26, { x: 1 })',
  pour: 'q.begin(); q.quiet = true; q.sim.kettle.y = 5; q.sim.kettle.x = 0; q.run(1, { bomb: true }); q.run(75, { x: 1, pour: true })',
  whistle: 'q.begin(); q.quiet = true; q.sim.kettle.y = 5; q.sim.kettle.x = 0; q.run(1, { bomb: true }); q.run(85, { x: 1, pour: true }); q.run(34, { y: 1 }); q.run(9, { whistle: true })',
  blast: 'q.begin(); q.quiet = true; q.sim.kettle.y = 5; q.sim.kettle.x = 0; q.run(1, { bomb: true }); q.run(85, { x: 1, pour: true }); q.run(34, { y: 1 }); q.run(34, { whistle: true })',
  kaboom: 'q.begin(); q.quiet = true; q.sim.kettle.y = 5; q.sim.kettle.x = 0; q.sim.pot.x = 3; q.sim.pot.y = 5.0; q.sim.pot.face = 0; q.run(1, { bomb: true }); q.run(85, { x: 1, pour: true }); q.run(1, { whistle: true }); q.run(76)',
  sooty: 'q.begin(); q.quiet = true; q.sim.kettle.y = 7; q.sim.kettle.x = 3; q.run(1, { bomb: true }); q.run(1, { whistle: true }); q.run(64)',
  rival: 'q.begin(); q.sim.kettle.x = 6; q.sim.kettle.y = 5; q.run(110)',
  duel: 'q.begin(); q.sim.kettle.x = 6; q.sim.kettle.y = 5; for (let i = 0; i < 400 && q.sim.pot.whistleAt < 0; i++) q.run(1); q.run(44)',
  busy: 'q.begin(); q.sim.kettle.y = 5; q.sim.kettle.x = 0; q.run(1, { bomb: true }); q.run(85, { x: 1, pour: true }); q.run(20, { whistle: true })',
  over: 'q.begin(); q.quiet = true; q.sim.pot.lives = 1; q.sim.pot.x = 5; q.sim.pot.y = 6; q.sim.kettle.x = 3; q.sim.kettle.y = 7; q.run(2); q.sim.bombs.push({ id: 50, who: "kettle", x: 5, y: 6, at: q.sim.t, due: q.sim.t + 2 }); q.run(330)',
};
// Two portraits, for looking at faces: ZOOM=1.
const CLOSE = `(() => { const s = window.bench.stage, f = s.frame.bind(s); s.frame = (m, o) => { f(m, o); const b = window.who === 'pot' ? m.pot : m.kettle, t = s.place(b.x, b.y, 0.55), d = s.camera.position.clone().sub(t).normalize(); s.camera.position.copy(t).addScaledVector(d, 7.5); s.camera.lookAt(t); s.camera.updateMatrixWorld(); }; })()`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp' };
(async () => {
  const server = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }); await new Promise(k => server.listen(0, '127.0.0.1', k));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errors = []; fs.mkdirSync(out, { recursive: true });
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: Number(process.env.DPR || 1) }); page.setDefaultTimeout(110000); page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' || /THREE|shader/i.test(m.text())) errors.push(m.text().slice(0, 1500)); });
  for (const name of only.length ? only : Object.keys(SCENES)) { await page.goto(`http://127.0.0.1:${server.address().port}/?bench`); await page.waitForFunction(() => window.bench, null, { timeout: 60000 }).catch(() => {}); if (errors.length) break; if (process.env.ZOOM) await page.evaluate(`window.who = '${process.env.ZOOM}'; ${CLOSE}`); await page.evaluate(`(() => { const q = window.bench; ${SCENES[name]}; q.show(); })()`); await page.waitForTimeout(500); await page.evaluate('window.bench.show()'); await page.screenshot({ path: path.join(out, `${name}.png`) }); console.log(name); }
  await browser.close(); server.close(); if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
})();
