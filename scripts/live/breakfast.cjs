#!/usr/bin/env node
/* Plays Breakfast like a person would: real keys, then real thumbs. node scripts/live/breakfast.cjs [outDir] */
const path = require('path'), assert = require('assert'); const { devices } = require('playwright'); const { visit, folder } = require('../browser.cjs'), out = folder(process.argv[2]);
visit('breakfast', { film: true }, async ({ open: page }) => {
  const mode = p => p.evaluate(() => document.body.dataset.mode), open = async o => { const p = await page('', o); await p.waitForFunction(() => document.body.dataset.mode === 'title'); return p; };
  const load = (p, n) => p.waitForFunction(k => document.querySelector('#load').dataset.n === k, n), playing = p => p.waitForFunction(() => document.body.dataset.mode === 'play');
  const desk = open({ viewport: { width: 640, height: 400 } }).then(async p => {
    await p.keyboard.press('ArrowRight'); await playing(p); assert.match(await p.textContent('#coach'), /Drop a bomb/); await p.keyboard.press('KeyX', { delay: 200 }); await load(p, '1/2'); await p.keyboard.down('KeyC'); await p.keyboard.down('ArrowRight'); await p.waitForFunction(() => parseFloat(document.querySelector('#tank').style.getPropertyValue('--k')) < 0.75); await p.waitForFunction(() => /Whistle/.test(document.querySelector('#coach').textContent)); await p.keyboard.press('KeyZ', { delay: 200 }); await load(p, '2/2'); await p.keyboard.up('KeyC'); await p.keyboard.up('ArrowRight'); console.log('keys: bomb, pour, whistle all work, and the coach keeps up');
    await p.keyboard.press('Escape'); await p.waitForTimeout(600); assert(await p.evaluate(() => document.body.classList.contains('paused'))); const at = await p.textContent('#clock'); await p.waitForTimeout(1600); assert.equal(await p.textContent('#clock'), at); await p.keyboard.press('ArrowLeft'); await p.waitForFunction(() => !document.body.classList.contains('paused')); await p.keyboard.press('KeyM'); assert(await p.evaluate(() => document.body.classList.contains('muted'))); console.log('pause and mute work');
  });
  const phone = open({ ...devices['iPhone 13 landscape'] }).then(async p => {
    await p.screenshot({ path: path.join(out, 'phone-title.png') }); await p.touchscreen.tap(200, 150); await playing(p); await p.waitForTimeout(2500); await p.tap('[data-act=bomb]'); await load(p, '1/2'); await p.screenshot({ path: path.join(out, 'phone.png') }); console.log('thumbs: buttons work', await mode(p)); });
  const up = open({ ...devices['iPhone 13'] }).then(async p => { await p.touchscreen.tap(200, 150); await p.waitForTimeout(3000); await p.screenshot({ path: path.join(out, 'phone-up.png') }); });
  await Promise.all([desk, phone, up]);
});
