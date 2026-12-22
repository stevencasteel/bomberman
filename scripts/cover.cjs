#!/usr/bin/env node
/* Paints the store cover with the game's own art: npm run build && node scripts/cover.cjs [out.png] */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', 'dist'), out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'public', 'cover.png'));
(async () => {
  const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] || 'image/png' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch(), page = await browser.newPage();
  page.on('pageerror', e => { console.error(e.message); process.exitCode = 1; });
  await page.goto(`http://127.0.0.1:${server.address().port}/?bench`); await page.waitForFunction(() => window.bench);
  // 630 x 500 is what itch.io asks for; drawn at twice that.
  const png = await page.evaluate(() => {
    const A = window.bench.art, W = 630, H = 500, S = 2, c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
    const x = c.getContext('2d'); x.scale(S, S);
    const { C, TAU, hash } = A, act = A.ACTS[1];
    A.drawBackdrop(x, W, H, act, 0.6);
    const cx = W / 2, cy = 338;
    // The blast, as one big cloud.
    const cloud = (n, d, r, tone, seed) => { x.fillStyle = tone; x.beginPath(); x.arc(cx, cy, d, 0, TAU); for (let i = 0; i < n; i++) { const a = (i / n) * TAU + hash(i, seed) * 0.25, k = d * (0.94 + hash(i, seed + 1) * 0.16), q = r * (0.75 + hash(i, seed + 2) * 0.55), px = cx + Math.cos(a) * k * 1.34, py = cy + Math.sin(a) * k * 0.86; x.moveTo(px + q, py); x.arc(px, py, q, 0, TAU); } x.fill(); };
    cloud(22, 196, 48, C.ink, 1); cloud(22, 190, 46, '#f0407f', 1); cloud(20, 160, 44, '#ff7a1f', 4); cloud(18, 128, 42, '#ffc933', 7); cloud(14, 88, 38, '#fff8dc', 11);
    x.save(); x.globalCompositeOperation = 'lighter'; A.glow(x, cx, cy, 380, '#ff7a1f', 0.35); x.restore();
    const put = (px, py, k, turn, f) => { x.save(); x.translate(px, py); x.rotate(turn); x.scale(k, k); f(); x.restore(); };
    const kettle = (px, py, k, turn, o) => put(px, py, k, turn, () => A.drawKettle(x, { face: 2, side: 1, walk: 0, moving: false, pressure: 0.1, time: 1.1, ...o }));
    // Everyone you've been.
    kettle(92, 418, 2.35, -0.2, { echo: true, face: 1, side: 1, time: 1.4 }); kettle(538, 418, 2.35, 0.2, { echo: true, face: 3, side: -1, time: 1.9 });
    kettle(176, 472, 2.9, -0.1, { echo: true, face: 1, time: 2.2 }); kettle(454, 472, 2.9, 0.1, { echo: true, face: 3, side: -1, time: 2.6 });
    kettle(cx, 470, 4.9, 0, { pressure: 0.86, time: 3.46 });
    for (const [px, py, r] of [[52, 232, 8], [588, 222, 9], [104, 196, 5], [540, 188, 6]]) { A.disc(x, px, py, r + 3, C.ink); A.disc(x, px, py, r, C.rose); }
    put(556, 312, 1.7, 0.7, () => A.drawImp(x, { time: 0.2, id: 1, asleep: false, dir: 3, armor: 1, flinch: 0 }));
    put(70, 308, 1.5, -0.6, () => A.drawImp(x, { time: 0.4, id: 2, asleep: false, dir: 1, armor: 3, flinch: 0 }));
    A.drawTitle(x, cx, 26, 57, 0.4, 0, 'FULL STEAM'); A.drawTitle(x, cx, 102, 57, 1.3, 0, 'AGAIN');
    return c.toDataURL('image/png');
  });
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
  await browser.close(); server.close(); console.log('wrote', out, fs.statSync(out).size);
})();
