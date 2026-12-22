#!/usr/bin/env node
/* Plays the built slice like a person would: real keys, then real thumbs. node scripts/trays-live.cjs [outDir] */
const path = require('path'), http = require('http'), fs = require('fs'), assert = require('assert'); const { chromium, devices } = require('playwright');
const root = path.resolve(__dirname, '..', process.env.OUT || 'dist-trays'), out = path.resolve(process.argv[2] || 'shots'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp' };
(async () => {
  const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }); await new Promise(k => server.listen(0, '127.0.0.1', k)); fs.mkdirSync(out, { recursive: true });
  const url = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errors = [], mode = p => p.evaluate(() => document.body.dataset.mode);
  const open = async o => { const c = await browser.newContext(o), p = await c.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => errors.push(String(e))); await p.goto(url); await p.waitForFunction(() => document.body.dataset.mode === 'title'); return p; };
  const desk = open({ viewport: { width: 640, height: 400 } }).then(async p => {
    await p.keyboard.press('ArrowRight'); await p.waitForFunction(() => document.body.dataset.mode === 'play'); await p.keyboard.press('KeyX', { delay: 200 }); await p.waitForFunction(() => document.querySelector('#load').dataset.n === '1'); await p.keyboard.down('KeyC'); await p.keyboard.down('ArrowRight'); await p.waitForFunction(() => parseFloat(document.querySelector('#tank').style.getPropertyValue('--k')) < 0.7); await p.keyboard.up('KeyC'); await p.keyboard.up('ArrowRight'); await p.keyboard.press('KeyZ', { delay: 200 }); await p.waitForFunction(() => document.querySelector('#load').dataset.n === '2'); console.log('keys: bomb, pour, whistle all work');
    await p.keyboard.press('KeyM'); assert(await p.evaluate(() => document.body.classList.contains('muted')));
  });
  const phone = open({ ...devices['iPhone 13 landscape'] }).then(async p => {
    await p.screenshot({ path: path.join(out, 'phone-title.png') }); await p.touchscreen.tap(200, 150); await p.waitForFunction(() => document.body.dataset.mode === 'play'); await p.waitForTimeout(2500); await p.tap('[data-act=bomb]'); await p.waitForFunction(() => document.querySelector('#load').dataset.n === '1'); await p.screenshot({ path: path.join(out, 'phone.png') }); console.log('thumbs: buttons work', await mode(p)); });
  const up = open({ ...devices['iPhone 13'] }).then(async p => { await p.touchscreen.tap(200, 150); await p.waitForTimeout(3000); await p.screenshot({ path: path.join(out, 'phone-up.png') }); });
  await Promise.all([desk, phone, up]); await browser.close(); server.close(); if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
})().catch(e => { console.error(String(e).slice(0, 600)); process.exit(1); });
