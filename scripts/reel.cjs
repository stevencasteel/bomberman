#!/usr/bin/env node
/* Films the real build playing its own rooms, sixty frames a second whatever this machine can manage, then joins them with ffmpeg.
   npm run build && node scripts/reel.cjs <out.mp4> [rooms, e.g. 3,6] ; SIZE, WORKERS */
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process'); const { visit, size } = require('./browser.cjs'), { PLAY } = require('./shots/kitchen.cjs');
const out = path.resolve(process.argv[2] || 'reel.mp4'), rooms = process.argv[3] || '3,6', workers = Number(process.env.WORKERS || 3);
visit('kitchen', { film: true }, async ({ open: page, launch }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-'));
  // A browser each: they draw on one thread apiece.
  const open = async () => { const p = await page(`?bench&rooms=${rooms}`, { viewport: size('1280x720') }, { from: await launch() }); await p.waitForFunction(() => window.bench); await p.evaluate(play => { const q = window.bench; q.play = (0, eval)(play); q.game.titleUp = false; q.game.titleGone = 9; q.on = n => { let k = 0; if (q.game.phase !== 'ending') q.play(q, () => k++ >= n); return q.game.phase === 'ending'; }; }, PLAY); return p; };
  const scout = await open(), total = await scout.evaluate(() => { let n = 0; while (!window.bench.on(1) && n < 60 * 60) n++; return n; }); await scout.close(); console.log(`${total} frames, ${(total / 60).toFixed(1)} s`);
  // Everyone plays the whole thing; each draws its share.
  let done = 0; await Promise.all(Array.from({ length: workers }, async (_, k) => { const p = await open(); await p.evaluate(k => window.bench.on(k), k); for (let i = k; i < total; i += workers) { await p.evaluate(([i, w]) => { const q = window.bench; q.show(); }, [i, workers]); fs.writeFileSync(path.join(dir, `${String(i).padStart(5, '0')}.jpg`), await p.screenshot({ type: 'jpeg', quality: 94 })); await p.evaluate(w => window.bench.on(w), workers); if (++done % 150 === 0) console.log(done); } }));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', path.join(dir, '%05d.jpg'), '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]); fs.rmSync(dir, { recursive: true }); console.log('made', out, fs.statSync(out).size);
});
