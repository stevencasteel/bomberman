#!/usr/bin/env node
/* Goes through every door and back with real keys, clicks and thumbs. npm run build && node scripts/live/doors.cjs [outDir]
   URL=http://127.0.0.1:5173/ tries a running dev server instead of the build. Exits 1 if anything is stuck, or on any page error. */
const path = require('path'), assert = require('assert'); const { devices } = require('playwright'); const { visit, folder } = require('../browser.cjs'), out = folder(process.argv[2]);
visit('', { film: true }, async ({ open: page, url: built }) => {
  const url = process.env.URL || built, open = async (o, at = '') => { const p = await page(url + at, o); await p.waitForTimeout(300); return p; };
  /** Until the page has really looked at its keys: frames, not milliseconds, because without a graphics card they can be slow. */
  const seen = p => p.evaluate(() => new Promise(k => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(k)))));
  const shot = (p, n) => p.screenshot({ path: path.join(out, `${n}.png`) });
  const inside = async (p, name, loaded = true) => {
    await p.waitForSelector('iframe'); const f = await (await p.$('iframe')).contentFrame(); await f.waitForLoadState(); assert(f.url().includes(`/${name}/`), `${name}: got ${f.url()}`);
    if (name !== 'night' && loaded) await f.waitForFunction(() => document.querySelector('#wait').classList.contains('done')); await p.waitForTimeout(400); return f;
  };
  const home = p => p.waitForFunction(() => !document.querySelector('iframe') && document.activeElement?.id === 'game');
  const LEAVE = { night: 'Escape', breakfast: 'KeyQ', kitchen: 'KeyQ' }, KEY = { night: 'KeyG', breakfast: 'KeyB', kitchen: 'KeyK' }, desk = { viewport: { width: 640, height: 400 } };

  const jobs = Object.keys(KEY).map(async name => {
    const p = await open(desk); await p.keyboard.press(KEY[name]); let f = await inside(p, name); await shot(p, `in-${name}`);
    // Quiet in there is quiet out here.
    await p.keyboard.press('KeyM'); await p.waitForFunction(() => localStorage.getItem('full-steam-again.quiet') === '1'); await p.keyboard.press(LEAVE[name]); await home(p);
    // Through the room list, with the arrows. From the first room: right is the night shift, down is breakfast, right again the kitchen.
    await p.keyboard.press('Escape'); await seen(p); for (const k of { night: ['ArrowRight'], breakfast: ['ArrowRight', 'ArrowDown'], kitchen: ['ArrowDown', 'ArrowDown', 'ArrowRight'] }[name]) { await p.keyboard.press(k); await seen(p); }
    await shot(p, `list-${name}`); await p.keyboard.press('KeyX'); f = await inside(p, name, false); // and you can leave while it's still loading
    if (name === 'night') await p.keyboard.press('Escape'); else await f.click('#home'); await home(p);
    // And straight to its own address. Breakfast's is tried below.
    if (name !== 'breakfast') { await p.goto(`${url}${name}/index.html`); await p.waitForTimeout(500); await p.keyboard.press(LEAVE[name]); await p.waitForURL(u => !u.pathname.includes(name)); } console.log(name, 'there and back');
  });
  jobs.push((async () => {
    const p = await open({ ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 }, 'breakfast/index.html'); await p.waitForFunction(() => document.body.dataset.mode === 'title'); await p.touchscreen.tap(200, 150); await p.waitForFunction(() => document.body.dataset.mode === 'play'); await p.waitForTimeout(600);
    await p.tap('#pause'); await p.waitForFunction(() => document.body.classList.contains('paused')); await shot(p, 'phone-paused'); await p.tap('#home'); await p.waitForURL(u => !u.pathname.includes('breakfast')); console.log('thumbs can pause and leave');
  })());
  jobs.push((async () => {
    // In the middle of a serving, only a pause shows the way out.
    const p = await open(desk, 'breakfast/index.html'); await p.waitForFunction(() => document.body.dataset.mode === 'title'); await p.keyboard.press('ArrowRight'); await p.waitForFunction(() => document.body.dataset.mode === 'play' && document.querySelector('#home').hidden);
    await p.keyboard.press('KeyQ'); await p.waitForTimeout(300); assert(p.url().includes('breakfast')); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('#home').hidden); await shot(p, 'paused'); await p.keyboard.press('KeyQ'); await p.waitForURL(u => !u.pathname.includes('breakfast')); console.log('pausing shows the way out');
  })());
  jobs.push((async () => {
    const p = await open({ ...devices['iPhone 13'], deviceScaleFactor: 1 }); await shot(p, 'phone-title'); const { width: w, height: h } = p.viewportSize(), u = Math.min(w / 580, h / 900);
    for (const [i, name] of Object.keys(KEY).entries()) { await p.touchscreen.tap(w / 2 + (i - 1) * 188 * u, h - 102 * u); const f = await inside(p, name); if (name === 'night') { await p.evaluate(() => { document.querySelector('iframe').contentWindow.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })); }); } else { await shot(p, `phone-${name}`); await f.tap('#home'); } await home(p); await seen(p); } console.log('thumbs: all three signs work');
  })());
  await Promise.all(jobs);
});
