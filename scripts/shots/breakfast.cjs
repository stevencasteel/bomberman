#!/usr/bin/env node
/* Exact captures of Breakfast. npm run build && node scripts/shots/breakfast.cjs <outDir> [scene ...] ; exits 1 on any page error. */
const path = require('path'); const { visit, each, size, folder } = require('../browser.cjs');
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
const out = folder(process.argv[2]), page = { viewport: size(), deviceScaleFactor: Number(process.env.DPR || 1) }, zoom = process.env.ZOOM;
visit('breakfast', { film: true }, ({ open }) => each(SCENES, process.argv.slice(3), async (name, scene) => {
  const p = await open('?bench', page, { name }); await p.waitForFunction(() => window.bench);
  if (zoom) await p.evaluate(`window.who = '${zoom}'; ${CLOSE}`); await p.evaluate(`(() => { const q = window.bench; ${scene}; q.show(); })()`);
  await p.waitForTimeout(500); await p.evaluate('window.bench.show()'); await p.screenshot({ path: path.join(out, `${name}.png`), animations: 'disabled' }); await p.close(); console.log(name);
}));
