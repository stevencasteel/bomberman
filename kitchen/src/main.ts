import './style.css';
import { Audio } from '../../src/audio.ts';
import { Controls } from '../../src/input.ts';
import { wayHome } from '../../src/doors.ts';
import { Game } from '../../src/game.ts';
import { LEVELS } from '../../src/levels.ts';
import { Page, unit } from './page.ts';
import { Stage, type Mode } from './stage.ts';
import { clamp, smooth } from './motion.ts';
import { Meter } from './meter.ts';

/** The rooms that have been photographed so far, by their place in the full running order. */
const query = new URLSearchParams(location.search), SET = query.has('rooms') ? query.get('rooms')!.split(',').map(Number) : [0, 1, 2, 3, 4, 6];
const table = document.querySelector<HTMLCanvasElement>('#table')!, canvas = document.querySelector<HTMLCanvasElement>('#game')!, wait = document.querySelector<HTMLElement>('#wait')!;
const bench = query.has('bench');
const audio = new Audio(), controls = new Controls(canvas, () => audio.unlock()), game = new Game(controls, audio, SET.map(i => LEVELS[i]), bench ? `bench.${Math.random()}` : 'full-steam-again.kitchen');
game.doors = [];
wayHome(() => game.titleUp || game.picking || game.phase === 'ending');
let stage: Stage; const page = new Page(canvas);
try { stage = new Stage(table); } catch (e) { wait.textContent = 'This needs WebGL 2, and this browser has it turned off.'; throw e; }
if (game.save.finished) game.save.reached = SET.length - 1;

let w = 0, h = 0;
/** How finely the table is drawn: device pixels per page pixel, at most. */
const STEPS = [1.5, 1.25, 1, 0.8, 0.6]; let step = 0;
function resize() { const dpr = Math.min(2, devicePixelRatio || 1); w = innerWidth; h = innerHeight; stage.resize(w, h, bench ? dpr : Math.min(dpr, STEPS[step])); page.resize(w, h, dpr); }
addEventListener('resize', resize); resize();
canvas.addEventListener('pointerdown', e => {
  if (game.picking) { const i = game.rooms.findIndex((_, n) => { const b = Page.card(n, w, h, unit(w, h)); return e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h; }); controls.flush(); if (i >= 0) game.go(i); else game.picking = false; return; }
  if (e.pointerType === 'mouse') return; const r = Math.max(20, 20 * Math.min(w / 560, h / 900)), near = (x: number) => Math.hypot(e.clientX - x, e.clientY - r - 12) < r * 1.3;
  if (near(w - r - 14)) controls.fire('undo'); else if (near(w - r * 3.3 - 14)) controls.fire('hint'); else if (near(r + 14)) controls.fire('rooms');
});

function draw(time: number) {
  const g = game, mode: Mode = g.phase === 'ready' ? 'ready' : g.phase === 'rewind' ? 'rewind' : g.phase === 'replay' ? 'replay' : 'run', titleK = g.titleUp ? 1 : 1 - smooth(g.titleGone / 0.8);
  // Between rooms somebody turns the lamp off and on again.
  const old = g.leaving && g.slide > 0.5, sim = old ? g.leaving!.sim : g.sim, t = old ? g.leaving!.t : g.t, lit = g.phase === 'ending' ? 0.25 : g.leaving ? smooth(Math.abs(g.slide - 0.5) * 2.4 - 0.15) : 1;
  stage.draw(LEVELS.indexOf(sim.level), sim, t, { mode: old ? 'replay' : mode, time, forecast: old ? [] : g.coming, hints: !old && g.phase !== 'replay' ? g.hints() : [], trauma: g.trauma, punch: g.punch, flash: g.flash, lit: clamp(lit), title: old ? 0 : titleK });
  page.draw(g, stage, mode, w, h, time, titleK);
}

try { await Promise.all([stage.load(`${import.meta.env.BASE_URL}kit/`, SET.map(index => ({ index, act: LEVELS[index].act })), k => wait.style.setProperty('--k', `${k * 100}%`)), document.fonts.load('20px Caprasimo'), document.fonts.load('600 20px Fraunces')]); }
catch (e) { wait.textContent = 'Something didn\'t load. Try again?'; throw e; }
wait.classList.add('done');
if (bench) {
  // The clock belongs to the caller, so captures are exact. See scripts/kitchen.cjs.
  let now = 0, ms = 0; Object.assign(window, { bench: { game, controls, stage, quiet(ticks: number) { for (let i = 0; i < ticks; i++) { now += 1 / 60; game.update(1 / 60); } }, show() { const a = performance.now(); draw(now); ms = performance.now() - a; }, cost: () => Math.round(ms) } });
} else {
  const meter = new Meter(stage.renderer.getContext() as WebGL2RenderingContext);
  // If frames keep coming late, draw a step coarser. If that didn't help, the pixels weren't the problem, so put them back and leave it.
  let last = performance.now(), slow = 0, sum = 0, n = 0, before = 0, settled = false;
  const tick = (now: number) => {
    const dt = now - last; last = now;
    if (dt < 250 && !document.hidden) { slow = Math.max(0, slow + (dt > 21 ? 1 : -1)); sum += dt; n++; }
    if (n === 45) { const mean = sum / n; sum = n = 0; if (before && mean > 21) { if (mean > before * 0.93) { step = Math.max(0, step - 1); settled = true; resize(); } before = 0; slow = 0; } else if (before) before = 0; else if (!settled && slow > 30 && step < STEPS.length - 1) { before = mean; slow = 0; do step++; while (step < STEPS.length - 1 && STEPS[step] >= (devicePixelRatio || 1)); resize(); } }
    game.update(Math.min(0.05, dt / 1000)); meter.time(() => draw(now / 1000)); meter.frame(dt, now, `${table.width} by ${table.height}`); requestAnimationFrame(tick);
  }; requestAnimationFrame(tick);
}
