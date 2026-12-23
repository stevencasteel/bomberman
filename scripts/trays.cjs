#!/usr/bin/env node
/* Exact captures of the stacked trays. npm run trays:build && node scripts/trays.cjs <outDir> [scene ...] ; exits 1 on any page error. */
const fs = require('fs'), path = require('path'), http = require('http'); const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', process.env.OUT || 'dist-trays'), out = path.resolve(process.argv[2] || 'shots'), only = process.argv.slice(3), [vw, vh] = (process.env.SIZE || '1280x800').split('x').map(Number);
const SCENES = {
  title: 'q.run(90)',
  start: 'q.begin(); q.run(70)',
  wire: 'q.begin(); q.run(1, { bomb: true }); q.run(70, { x: 1, pour: true })',
  chase: 'q.begin(); q.cook(s => s.chain?.links >= 9); q.run(1)',
  chain: 'q.begin(0, 40); q.cook(s => s.chain?.links >= 24)',
  thrown: 'q.begin(0); Object.assign(q.sim.kettle, { x: 1, y: 5 }); { const p = { x: 1, pour: true }; q.run(1, { bomb: true }); q.run(5, { x: 1 }); q.run(40, p); q.run(1, { ...p, whistle: true }); q.run(28, p); q.sim.chain.links = 44; q.run(1, { ...p, bomb: true }); let n = 0; while (q.sim.flungAt < 0 && n++ < 90) q.run(1, p); q.run(window.after ?? 9, p); }',
  bank: 'q.begin(0, 14); q.cook(s => s.events.some(e => e.kind === "bank")); q.run(22)',
  caught: 'q.begin(0, 99); q.cook(s => s.events.some(e => e.kind === "spoilt")); q.run(34)',
  thief: 'q.begin(1, 12); q.cook(s => s.belly >= 8)',
  spill: 'q.begin(1, 25); q.cook(s => s.events.some(e => e.kind === "spill")); q.run(20)',
  won: 'q.begin(0, 18); q.sim.left = 1500; q.cook(() => false, 9000); q.run(170)',
  treats: 'q.begin(0, 14); q.run(50); ["tank","boots","ball","butter"].forEach((k, i) => q.sim.treats.push({ id: 900 + i, kind: k, x: 2.6 + i * 1.5, y: 6.8 - i % 2, at: q.sim.t - 60, taken: Infinity })); q.run(30)',
  heaped: 'q.begin(0, 14); q.run(5); q.sim.got = Math.round(q.sim.serving.need * 1.8); q.run(150)',
  gloat: 'q.begin(0, 30); q.cook(s => s.chain?.links >= 26); q.sim.burnt.fill(q.sim.t + 1); q.cook(() => false, 40)',
  lost: 'q.begin(1, 10); q.sim.left = 900; q.cook(() => false, 3000); q.run(190)',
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
