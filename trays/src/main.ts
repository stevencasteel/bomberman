import './style.css';
import { Meter } from '../../kitchen/src/meter.ts';
import { clamp, smooth } from '../../kitchen/src/motion.ts';
import { Input } from './input.ts';
import { Rival } from './rival.ts';
import { HZ, LIVES, MAX_BOMBS, NONE, Sim, type Pad } from './sim.ts';
import { Sound } from './sound.ts';
import { Stage, type Frame } from './stage.ts';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!, canvas = $<HTMLCanvasElement>('#table'), wait = $('#wait'), query = new URLSearchParams(location.search), bench = query.has('bench');
const sound = new Sound(), input = new Input(canvas, [...document.querySelectorAll<HTMLElement>('[data-act]')]); input.onGesture = () => sound.unlock(); input.onMute = () => { sound.mute(!sound.muted); document.body.classList.toggle('muted', sound.muted); }; $('#mute').addEventListener('click', () => { sound.unlock(); input.onMute(); });
let stage: Stage; try { stage = new Stage(canvas); } catch (e) { wait.textContent = 'This needs WebGL 2, and this browser has it turned off.'; throw e; }

let seed = bench ? 7 : Date.now() % 100000, sim = new Sim(seed), rival = new Rival(), keen = 0, mode: 'title' | 'play' | 'over' = 'title', heard = 0, trauma = 0, punch = 0, flash = 0, slow = 0, title = 1, clock = 0, spare = 0, wins = [0, 0], near = 0;
/** The two of them, posing on the top tray. */
const POSE = { x: 5, y: 1.55 }; Object.assign(sim.kettle, { x: 3.95, y: 1.6 }); Object.assign(sim.pot, { x: 6.35, y: 1.55 });
const STEPS = [1.5, 1.25, 1, 0.8, 0.6]; let step = 0, vw = 0, vh = 0;
function resize() { vw = innerWidth; vh = innerHeight; const dpr = Math.min(2, devicePixelRatio || 1); stage.resize(vw, vh, bench ? dpr : Math.min(dpr, STEPS[step])); }
addEventListener('resize', resize); resize();

function begin() { sim = new Sim(++seed); rival = bench ? new Rival() : new Rival(Math.round(34 - 18 * keen), 'pot', keen); heard = 0; near = 0; mode = 'play'; slow = 0; document.body.dataset.mode = 'play'; }
function listen() {
  for (const e of sim.events) if (e.t > heard) {
    sound.play(e.kind, e.who); if (e.kind === 'bang') { trauma = Math.min(1, trauma + 0.5); flash = Math.min(1, flash + 0.5); }
    if (e.kind === 'hit') { trauma = 1; punch = 1; slow = 0.75; const o = $(e.who === 'kettle' ? '#kettle' : '#pot'); o.classList.remove('ouch'); void o.offsetWidth; o.classList.add('ouch'); }
    if (e.kind === 'win') { wins[e.who === 'kettle' ? 0 : 1]++; slow = 1.4; keen = Math.min(1, Math.max(0, keen + (e.who === 'kettle' ? 0.25 : -0.25))); }
  }
  heard = sim.t;
}
/** One frame of real time. */
function update(dt: number, pad: Pad | null) {
  clock += dt; const any = input.took(), own = pad ?? input.read();
  if (mode === 'title') { title = 1; if (any) begin(); return; }
  title = Math.max(0, title - dt * 1.6); slow = Math.max(0, slow - dt); spare += dt * (slow > 0.55 ? 0.12 : slow > 0 ? 0.45 : 1);
  let first = true; while (spare >= 1 / HZ) { spare -= 1 / HZ; sim.step(first ? own : { ...own, bomb: false, whistle: false }, rival.think(sim)); first = false; }
  // A press that fell between two ticks still counts.
  if (first && (own.bomb || own.whistle)) sim.step(own, rival.think(sim));
  listen(); if (sim.over && mode === 'play' && sim.t - sim.overAt > 1.7 * HZ) { mode = 'over'; document.body.dataset.mode = 'over'; $('#who').textContent = sim.over === 'kettle' ? 'Tea wins!' : 'Coffee wins.'; $('#tally').textContent = `Tea ${wins[0]}, coffee ${wins[1]}`; input.took(); } else if (mode === 'over' && any && sim.t - sim.overAt > 2.4 * HZ) begin();
  near += ((sim.over && sim.t - sim.overAt > 0.7 * HZ ? 1 : 0) - near) * (1 - Math.exp(-dt * 2.6)); trauma = Math.max(0, trauma - dt * 1.7); punch = Math.max(0, punch - dt * 2.2); flash = Math.max(0, flash - dt * 6);
}
const lives = (id: string, n: number) => { document.querySelectorAll(`${id} i`).forEach((e, i) => e.classList.toggle('gone', i >= n)); };
/** Where the camera is looking when it isn't looking at everything. */
function focus() { if (title > 0) return { ...POSE, k: smooth(title), zoom: vw < vh ? 0.62 : 0.50 }; const b = sim.over ? sim[sim.over] : sim.kettle; return { x: b.x, y: b.y, k: sim.over ? near : 0, zoom: 0.46 }; }
function draw(dt: number) {
  const f: Frame = { time: clock, dt, title: smooth(title), trauma, punch: smooth(punch) * 0.12, flash, lit: clamp(clock * 1.2), focus: focus() }; stage.draw(sim, f);
  lives('#kettle', sim.kettle.lives); lives('#pot', sim.pot.lives); $('#tank').style.setProperty('--k', sim.kettle.tank.toFixed(3)); $('#tank').classList.toggle('low', sim.kettle.tank < 0.15); $('#load').dataset.n = String(MAX_BOMBS - sim.bombsOf(sim.kettle).length);
}
for (const id of ['#kettle', '#pot']) $(`${id} span`).innerHTML = '<i></i>'.repeat(LIVES);

try { await Promise.all([stage.load(`${import.meta.env.BASE_URL}kit/`, k => wait.style.setProperty('--k', `${k * 100}%`)), document.fonts.load('20px Caprasimo'), document.fonts.load('600 20px Fraunces')]); } catch (e) { wait.textContent = 'Something didn\'t load. Try again?'; throw e; }
wait.classList.add('done'); document.body.dataset.mode = 'title'; input.took();
if (bench) {
  // The clock belongs to the caller, so captures are exact. See scripts/trays.cjs.
  Object.assign(window, { bench: { begin, stage, get sim() { return sim; }, get rival() { return rival; }, set quiet(on: boolean) { rival.think = on ? () => NONE : Rival.prototype.think; }, run(frames: number, pad: Partial<Pad> = {}) { for (let i = 0; i < frames; i++) { update(1 / HZ, { ...NONE, ...pad, bomb: !i && !!pad.bomb, whistle: !i && !!pad.whistle }); if (i > frames - 90) stage.draw(sim, { dry: true, time: clock, dt: 1 / HZ, title: smooth(title), trauma: 0, punch: 0, flash: 0, lit: 1, focus: focus() }); } }, show() { draw(1 / HZ); } } });
} else {
  const meter = new Meter(stage.renderer.getContext() as WebGL2RenderingContext); let last = performance.now(), late = 0, sum = 0, n = 0, before = 0, settled = false;
  // If frames keep coming late, draw a step coarser. If that didn't help, the pixels weren't the problem, so put them back and leave it.
  const tick = (now: number) => {
    const dt = now - last; last = now;
    if (dt < 250 && !document.hidden) { late = Math.max(0, late + (dt > 21 ? 1 : -1)); sum += dt; n++; }
    if (n === 45) { const mean = sum / n; sum = n = 0; if (before && mean > 21) { if (mean > before * 0.93) { step = Math.max(0, step - 1); settled = true; resize(); } before = 0; late = 0; } else if (before) before = 0; else if (!settled && late > 30 && step < STEPS.length - 1) { before = mean; late = 0; do step++; while (step < STEPS.length - 1 && STEPS[step] >= (devicePixelRatio || 1)); resize(); } }
    const s = Math.min(0.05, dt / 1000); update(s, null); sound.run(sim.running, (sim.kettle.pouring ? 1 : 0) + (sim.pot.pouring ? 0.5 : 0), mode === 'play' && !sim.over ? 126 : 0); meter.time(() => draw(s)); meter.frame(dt, now, `${canvas.width} by ${canvas.height}`); requestAnimationFrame(tick);
  }; requestAnimationFrame(tick);
}
