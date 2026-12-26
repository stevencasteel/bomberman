#!/usr/bin/env node
/* The ordinary page, on its own clock, played with real keys. Without a graphics card it runs in slow motion, because a late frame never moves time on by more than a twentieth of a second.
   npm run build && node scripts/live/kitchen.cjs <outDir> ; SIZE and DPR as in kitchen.cjs, HASH=#speed for the readout. */
const path = require('path'); const { visit, size, folder } = require('../browser.cjs'), out = folder(process.argv[2]);
visit('kitchen', { film: true }, async ({ open, errors }) => {
  const page = await open(process.env.HASH || '', { viewport: size(), deviceScaleFactor: Number(process.env.DPR || 1) });
  await page.evaluate(() => { window.frames_ = 0; const count = () => { window.frames_++; requestAnimationFrame(count); }; requestAnimationFrame(count); }); await page.waitForFunction(() => document.querySelector('#wait').classList.contains('done'));
  const go = async n => { const to = await page.evaluate(() => window.frames_) + n; await page.waitForFunction(to => window.frames_ >= to, to, { polling: 50, timeout: 60000 }); }, shot = n => page.screenshot({ path: path.join(out, `${n}.png`) });
  const from = Date.now(); await go(3); await page.keyboard.down('ArrowRight'); await go(6); await shot('live-1-walk'); await go(3); await page.keyboard.up('ArrowRight'); await page.keyboard.press('KeyX'); await go(4); await shot('live-2-blow'); await go(5); await shot('live-3-out');
  console.log(JSON.stringify({ table: await page.evaluate(() => { const c = document.querySelector('#table'); return `${c.width}x${c.height}`; }), msPerFrame: Math.round((Date.now() - from) / await page.evaluate(() => window.frames_)), speed: await page.evaluate(() => document.querySelector('#speed')?.textContent), errors }));
});
