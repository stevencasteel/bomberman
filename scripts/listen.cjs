#!/usr/bin/env node
/*
 * Renders the real audio code through an OfflineAudioContext with a scripted clock and writes WAVs plus levels.
 *   npm run build && node scripts/listen.cjs <outDir>
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..', 'dist'), out = path.resolve(process.argv[2] || 'shots');
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  await Promise.all(['players1', 'players2', 'players3', 'players4', 'players5', 'players6', 'chain', 'take'].map(async what => {
    const page = await browser.newPage();
    page.on('pageerror', e => { console.error(what, e.message); process.exitCode = 1; });
    await page.goto(`http://127.0.0.1:${server.address().port}/?bench`); await page.waitForFunction(() => window.bench);
    const { wav, peak, rms } = await page.evaluate(async what => {
      const secs = 8.6, rate = 32000; let now = 0;
      window.AudioContext = function () { const c = new OfflineAudioContext(2, secs * rate, rate); Object.defineProperty(c, 'currentTime', { get: () => now }); window.off = c; return c; };
      const a = window.bench.game.audio; a.muted = false; a.unlock();
      const F = 1 / 60;
      if (what.startsWith('players')) for (let i = 0; i < 480; i++) { a.duck(1); a.play(i, 1, +what.slice(7)); now += F; }
      else if (what === 'chain') { for (let p = 1; p <= 6; p++) { a.pop(p); a.imp(); now += 0.22; } now = 3; a.rewind(0.8); now = 5; a.slam(); now = 6; a.clank(); now = 7; a.fanfare(); }
      else for (let i = 0; i < 480; i++) { a.duck(1); a.play(i, 1, 3); a.whistle((i - 326) / 154); if (i % 10 === 0 && i < 200) a.step(false); if (i === 479) { a.whistle(0); a.pop(3); a.duck(0, 0.01); } now += F; }
      const buf = await window.off.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1);
      let peak = 0, sum = 0; const pcm = new Int16Array(L.length * 2);
      for (let i = 0; i < L.length; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); sum += L[i] * L[i]; pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
      let s = ''; const b = new Uint8Array(pcm.buffer); for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
      return { wav: btoa(s), peak, rms: Math.sqrt(sum / L.length) };
    }, what);
    const data = Buffer.from(wav, 'base64'), h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(32000, 24); h.writeUInt32LE(128000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
    fs.writeFileSync(path.join(out, `${what}.wav`), Buffer.concat([h, data]));
    console.log(what.padEnd(9), 'peak', peak.toFixed(2), 'rms', (20 * Math.log10(rms)).toFixed(1), 'dB');
  }));
  await browser.close(); server.close();
})();
