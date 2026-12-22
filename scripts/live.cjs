#!/usr/bin/env node
/* The ordinary page, on its own clock, played with real keys. Without a graphics card it runs in slow motion, because a late frame never moves time on by more than a twentieth of a second.
   npm run kitchen:build && node scripts/live.cjs <outDir> ; SIZE and DPR as in kitchen.cjs, HASH=#speed for the readout. */
const fs = require('fs'), path = require('path'), http = require('http'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', 'dist-kitchen'), out = path.resolve(process.argv[2] || 'shots'), [width, height] = (process.env.SIZE || '1280x800').split('x').map(Number);
(async () => {
  fs.mkdirSync(out, { recursive: true }); const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp' };
  const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(process.env.DPR || 1) }), errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.addInitScript(() => { const raf = requestAnimationFrame; window.frames_ = 0; window.requestAnimationFrame = f => raf(t => { window.frames_++; f(t); }); });
  await page.goto(`http://127.0.0.1:${server.address().port}/${process.env.HASH || ''}`); await page.waitForFunction(() => document.querySelector('#wait').classList.contains('done'), null, { timeout: 60000 });
  const go = async n => { const to = await page.evaluate(() => window.frames_) + n; await page.waitForFunction(to => window.frames_ >= to, to, { polling: 50, timeout: 60000 }); }, shot = n => page.screenshot({ path: path.join(out, `${n}.png`) });
  const from = Date.now(); await go(3); await page.keyboard.down('ArrowRight'); await go(6); await shot('live-1-walk'); await go(3); await page.keyboard.up('ArrowRight'); await page.keyboard.press('KeyX'); await go(4); await shot('live-2-blow'); await go(5); await shot('live-3-out');
  console.log(JSON.stringify({ table: await page.evaluate(() => { const c = document.querySelector('#table'); return `${c.width}x${c.height}`; }), msPerFrame: Math.round((Date.now() - from) / await page.evaluate(() => window.frames_)), speed: await page.evaluate(() => document.querySelector('#speed')?.textContent), errors }));
  await browser.close(); server.close(); process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
