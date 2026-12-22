import { Sound } from './audio';
import { Band } from './band';
import { LOOP } from './config';
import { Effects } from './feedback';
import './style.css';
import { CONFIG as C } from './config';
import { Input } from './input';
import { Game } from './game';
import { render } from './render';
import { footerKeyAt } from './render/hud';
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('Canvas 2D is required.');
const context = ctx;
const input = new Input(), game = new Game(), sound=new Sound(), band=new Band(), effects=new Effects();
input.touch(canvas);
let epoch=game.epoch;
/** `?qa=1` hands the clock to the deterministic capture bridge in qa.ts (never loaded otherwise). */
const qaMode = new URLSearchParams(location.search).has('qa');
// Dev-only handle for inspecting state from the console; stripped from production builds.
if(import.meta.env.DEV)(window as unknown as {__game:Game}).__game=game;
const BEST_KEY='night-shift.best';
try{const saved=Number(localStorage.getItem(BEST_KEY));if(saved>0)game.bestTime=saved;}catch{ /* storage may be blocked in iframes */ }
let savedBest=game.bestTime;
const unlock=(event:Event)=>{if(event instanceof KeyboardEvent&&(event.repeat||event.ctrlKey||event.metaKey||event.altKey))return;void sound.unlock();band.unlock();};
window.addEventListener('keydown',unlock);canvas.addEventListener('pointerdown',unlock);
let frame = 0, last = 0, accumulator = 0;
let suspended = !qaMode && (document.hidden || !document.hasFocus());
function resize() {
  const side = Math.min(window.innerWidth, window.innerHeight);
  const pixels = Math.round(side * Math.min(window.devicePixelRatio || 1, C.dprCap));
  canvas.width = pixels; canvas.height = pixels;
  context.setTransform(pixels / C.size, 0, 0, pixels / C.size, 0, 0);
}
function focusChanged() { if(qaMode)return; suspended = document.hidden || !document.hasFocus(); input.clear(); last = 0; accumulator = 0; game.sync();sound.state(game.soundEnabled,!suspended);if(suspended){band.duck(0,0.02);band.whistle(0);} }
/** One fixed 60 Hz simulation step plus its feedback fan-out. Shared by the real loop and the QA bridge. */
function tick() {
  if (!qaMode) input.poll();
  if (input.take('rooms')) leave();
  game.update(input);
  music();
  if(epoch!==game.epoch){effects.reset();sound.reset();epoch=game.epoch;}
  sound.state(game.soundEnabled,true);effects.update(C.step);effects.accept(game.events);sound.accept(game.events);game.events=[];
  sound.fuse(game.bombs.some(b=>b.fuse<.7),!game.dead&&game.bombs.some(b=>Number.isFinite(b.fuse)));
  if(game.bestTime!==savedBest){savedBest=game.bestTime;if(!qaMode)try{localStorage.setItem(BEST_KEY,String(savedBest));}catch{ /* best time is a nicety */ }}
}
/** Back up to the rooms: they are the page around this one, or the page above it. */
function leave() {
  input.clear(); band.duck(0, 0.02); band.whistle(0);
  if (location.hash === '#from-the-rooms' && parent !== window) parent.postMessage('full-steam:rooms', '*'); else if (!qaMode) location.href = '../index.html';
}
// The footer's keys can be tapped, too.
canvas.addEventListener('pointerdown', e => {
  const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * C.size, y = (e.clientY - r.top) / r.height * C.size;
  if (y < C.size - 50) return;
  const hit = footerKeyAt(x); if (hit) input.tap(hit);
}, true);
let bar = 0;
/** The band keeps the shift's time: past selves go off on its beats, and each one brings an instrument. */
function music() {
  if (band.muted === game.soundEnabled) band.mute(!game.soundEnabled);
  const at = game.tick % LOOP.maxTake;
  if (at < bar) band.rewindBand();
  bar = at;
  band.play(at, 1, game.stage === 2 && game.boss ? Math.max(3, game.echoes.length + 2) : game.echoes.length + 1);
  band.duck(game.dead ? 0.15 : game.clearAge >= 0 ? 0.4 : 0.8, 0.12);
  band.whistle(game.dead || game.clearAge >= 0 ? 0 : (game.pressure - 0.78) / 0.22);
  for (const e of game.events) if (e.cue === 'blow') band.pop(e.variant ?? 1);
}
function loop(now: number) {
  if (last === 0) last = now;
  if (!suspended && !qaMode) {
    accumulator += Math.min((now - last) / 1000, C.step * C.maxTicks);
    let ticks = 0;
    while (accumulator >= C.step && ticks < C.maxTicks) { tick(); accumulator -= C.step; ticks++; }
  }
  last = now;
  render(context, game, input, suspended ? 1 : qaMode ? 1 : accumulator / C.step, suspended, effects);
  frame = requestAnimationFrame(loop);
}
window.addEventListener('resize', resize);
window.addEventListener('blur', focusChanged);
window.addEventListener('focus', focusChanged);
document.addEventListener('visibilitychange', focusChanged);
resize(); frame = requestAnimationFrame(loop);
if (qaMode) void import('./qa').then(m => m.install({
  game, input, effects, tick,
  draw: () => render(context, game, input, 1, false, effects),
  canvas,
  reset: () => { game.bestTime = null; savedBest = null; },
}));
if (import.meta.hot) import.meta.hot.dispose(() => {
  cancelAnimationFrame(frame); input.dispose();sound.dispose();effects.reset();window.removeEventListener('keydown',unlock);canvas.removeEventListener('pointerdown',unlock);
  window.removeEventListener('resize', resize); window.removeEventListener('blur', focusChanged); window.removeEventListener('focus', focusChanged); document.removeEventListener('visibilitychange', focusChanged);
});
