#!/usr/bin/env node
/* Exact captures of the night shift. npm run night:build && node scripts/night.cjs <outDir> [name ...] ; exits 1 on any page error. */
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', 'dist-arena'), out = path.resolve(process.argv[2] || 'shots'), only = process.argv.slice(3);
const [vw, vh] = (process.env.SIZE || '1280x800').split('x').map(Number), dsf = Number(process.env.DPR || 1);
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
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const type = f => ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' })[path.extname(f)] || 'application/octet-stream';
  const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type(f) }); r.end(fs.readFileSync(f)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), errors = [], names = Object.keys(SCENES).filter(n => !only.length || only.some(o => n.includes(o)));
  const shoot = async name => {
    const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: dsf });
    page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); }); page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await page.goto(`http://127.0.0.1:${server.address().port}/?qa=1`); await page.waitForFunction(() => window.qa);
    const info = await page.evaluate(src => { const q = window.qa; q.step(1); (0, eval)(src)(q); q.draw(); const g = q.game; return { floor: g.floor, t: +g.time.toFixed(1), lives: g.lives, selves: g.echoes.length, boss: g.boss?.hp }; }, SCENES[name]);
    await page.waitForTimeout(80); await page.screenshot({ path: path.join(out, `${name}.png`) }); await page.close(); console.log(name, JSON.stringify(info));
  };
  for (let i = 0; i < names.length; i += 3) await Promise.all(names.slice(i, i + 3).map(shoot));
  await browser.close(); server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(2); });
