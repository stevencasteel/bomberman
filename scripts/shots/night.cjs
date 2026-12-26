#!/usr/bin/env node
/* Exact captures of the night shift. npm run build && node scripts/shots/night.cjs <outDir> [name ...] ; exits 1 on any page error. */
const path = require('path'); const { visit, each, size, folder } = require('../browser.cjs');
const out = folder(process.argv[2]), page = { viewport: size(), deviceScaleFactor: Number(process.env.DPR || 1) };
const blast = (n, after) => `q => { q.play(6000, g => g.steams.some(s => s.power >= ${n} && g.tick - s.born === ${after})); }`;
const SCENES = {
  '01-opening': `q => q.step(70)`,
  '02-first-loops': `q => { q.play(420); }`,
  '03-chain': blast(3, 9),
  '04-welder': `q => { q.floor(2); (${blast(2, 7)})(q); }`,
  '05-hood': `q => { q.floor(3); (${blast(3, 10)})(q); }`,
  '06-both': `q => { q.floor(4); q.play(3000, g => g.floor > 4 || (g.rivals.every(r => r.hp > 0) && g.bombs.length > 1 && g.echoes.length > 1)); }`,
  '07-king-intro': `q => { q.floor(5); q.step(48); }`,
  '08-king-attack': `q => { q.floor(5); q.play(6000, g => g.boss.state === 'telegraph' && g.boss.timer < .3 && g.echoes.length > 1); }`,
  '09-king-chain': `q => { q.floor(5); (${blast(3, 8)})(q); }`,
  '10-king-falls': `q => { q.floor(5); q.play(20000, g => g.boss.hp <= 0 && g.clearAge > .5); }`,
  '11-won': `q => { q.floor(5); q.play(20000, g => g.boss.hp <= 0 && g.clearAge > 2.4); }`,
};
visit('night', {}, ({ open }) => each(SCENES, process.argv.slice(3), async (name, scene) => {
  const p = await open('?qa=1', page, { name }); await p.waitForFunction(() => window.qa);
  const info = await p.evaluate(src => { const q = window.qa; q.step(1); (0, eval)(src)(q); q.draw(); const g = q.game; return { floor: g.floor, t: +g.time.toFixed(1), lives: g.lives, selves: g.echoes.length, boss: g.boss?.hp }; }, scene);
  await p.waitForTimeout(80); await p.screenshot({ path: path.join(out, `${name}.png`) }); await p.close(); console.log(name, JSON.stringify(info));
}, 3));
