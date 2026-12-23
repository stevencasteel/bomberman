import './style.css';
import { Meter } from '../../kitchen/src/meter.ts';
import { clamp, lerp, smooth } from '../../kitchen/src/motion.ts';
import { hush, quiet, wayHome } from '../../src/doors.ts';
import { TUNE } from './servings.ts';
import { Coach } from './coach.ts';
import { Feast, PLAIN, type Perks } from './feast.ts';
import { Input } from './input.ts';
import { HZ, NONE, type Pad } from './sim.ts';
import { Sound } from './sound.ts';
import { Stage, type Frame } from './stage.ts';
import { Thief } from './thief.ts';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!, canvas = $<HTMLCanvasElement>('#table'), wait = $('#wait'), query = new URLSearchParams(location.search), bench = query.has('bench');
const sound = new Sound(), input = new Input(canvas, [...document.querySelectorAll<HTMLElement>('[data-act]')]); input.onGesture = () => sound.unlock(); input.onMute = () => { sound.mute(!sound.muted); hush(sound.muted); document.body.classList.toggle('muted', sound.muted); }; $('#mute').addEventListener('click', () => { sound.unlock(); input.onMute(); });
sound.muted = quiet() ?? false; document.body.classList.toggle('muted', sound.muted);
wayHome(() => document.body.dataset.mode !== 'play' || document.body.classList.contains('paused'));
let stage: Stage; try { stage = new Stage(canvas); } catch (e) { wait.textContent = 'This needs WebGL 2, and this browser has it turned off.'; throw e; }

const MEALS = ['First breakfast', 'Second breakfast', 'Elevenses', 'Early lunch', 'Late lunch', 'Afternoon tea', 'Supper', 'Midnight snack'], mealOf = (i: number) => MEALS[i] ?? `Midnight snack, again (${i - MEALS.length + 2})`;
/** What survives between visits: the longest chain and the biggest night's cooking. Nothing breaks if it can't be kept. */
const best = { chain: 0, total: 0, met: false, leg: false }; try { Object.assign(best, JSON.parse(localStorage.getItem('full-steam-breakfast') ?? '{}')); } catch { /* a private window */ } const keep = () => { try { localStorage.setItem('full-steam-breakfast', JSON.stringify(best)); } catch { /* fine */ } };

type Mode = 'title' | 'play' | 'won' | 'lost';
let seed = bench ? 7 : Date.now() % 100000, index = 0, perks: Perks = { ...PLAIN }, before = 0, longest = 0, sim = new Feast(seed, 0), thief = new Thief(), coach = new Coach(best.met && !bench, best.leg && !bench), mode: Mode = 'title', paused = false, heard = 0, trauma = 0, punch = 0, flash = 0, slow = 0, title = 1, clock = 0, spare = 0, near = 0, lean = 0, shown = 0, posed = false, aside = 0;
/** The two of them, posing on the top tray. */
const POSE = { x: 5, y: 1.55 }; Object.assign(sim.kettle, { x: 3.95, y: 1.6 }); Object.assign(sim.pot, { x: 6.35, y: 1.55 }); Object.defineProperty(sim, 'guest', { value: true });
const STEPS = [1.5, 1.25, 1, 0.8, 0.6]; let step = 0, vw = 0, vh = 0;
function resize() { vw = innerWidth; vh = innerHeight; const dpr = Math.min(2, devicePixelRatio || 1); stage.resize(vw, vh, bench ? dpr : Math.min(dpr, STEPS[step])); }
addEventListener('resize', resize); resize();
const setMode = (m: Mode) => { mode = m; document.body.dataset.mode = m; };
const say = (id: string, text: string) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
const kick = (id: string, name: string) => { const e = $(id); e.classList.remove(name); void e.offsetWidth; e.classList.add(name); };

/** Put a serving on the trays. Treats you found come with you; losing one only costs you that one. */
function serve(i: number) { index = i; sim = new Feast(++seed, i, perks); thief = new Thief(); heard = 0; near = 0; slow = 0; shown = 0; posed = false; aside = 0; setMode('play'); say('#meal', mealOf(i)); kick('#meal', 'in'); }
function begin(i = 0) { perks = { ...PLAIN }; before = 0; longest = 0; coach = new Coach(best.met && !bench, best.leg && !bench); serve(i); }

function finish() {
  const won = sim.over === 'kettle', total = before + sim.got, spareCorn = sim.got - sim.serving.need, record = total > best.total && best.total > 0; longest = Math.max(longest, sim.best); best.chain = Math.max(best.chain, longest); best.total = Math.max(best.total, total); keep();
  say('#who', won ? (spareCorn > sim.serving.need ? 'What a spread!' : 'Breakfast is served.') : spareCorn > -6 ? 'So close.' : 'Still hungry.');
  say('#tally', won ? `${sim.got} in the bowl, and it only needed ${sim.serving.need}.` : `${sim.got} in the bowl. It needed ${sim.serving.need}.`);
  say('#records', `Longest chain ${longest}${longest >= best.chain && longest > 0 ? ', your best yet' : ` (best ${best.chain})`}. ${total} popped altogether${record ? ', a new record' : ''}.`);
  say('#next', won ? `Next: ${mealOf(index + 1).toLowerCase()}${index === 0 ? ', and the coffee pot has smelled it' : ''}` : 'Have another go');
  if (won) { before = total; perks = { ...sim.perks }; } input.took(); setMode(won ? 'won' : 'lost');
}
function listen() {
  for (const e of sim.events) if (e.t > heard) {
    sound.play(e.kind, e.who, e.n); coach.hear(e.kind);
    if (e.kind === 'bang') { trauma = Math.min(1, trauma + 0.45); flash = Math.min(1, flash + 0.4); }
    if (e.kind === 'pop') { trauma = Math.min(0.55, trauma + 0.035); kick('#chain', 'hop'); }
    if (e.kind === 'tier') { punch = Math.max(punch, 0.5); slow = Math.max(slow, 0.10); kick('#times', 'grow'); }
    if (e.kind === 'spill') { trauma = 1; punch = 1; slow = 0.8; }
    if (e.kind === 'spoilt') { $('#chain').classList.add('burnt'); kick('#chain', 'drop'); }
    if (e.kind === 'bank') { kick('#chain', 'fly'); if (!best.met) { best.met = true; keep(); } }
    if (e.kind === 'hit' && e.who === 'kettle') { trauma = 1; punch = 1; slow = 0.75; }
    if (e.kind === 'treat') kick('#kit', 'hop');
    if (e.kind === 'fling') { punch = Math.max(punch, 0.45); if (sim.chain && sim.chain.links > 3 && !best.leg) { best.leg = true; keep(); } }
  }
  heard = sim.t;
}
/** One frame of real time. */
function update(dt: number, pad: Pad | null) {
  clock += dt; const any = input.took(), own = pad ?? input.read(); if (paused) { if (any) pause(false); return; }
  if (mode === 'title') { title = 1; if (any) begin(); return; }
  title = Math.max(0, title - dt * 1.6); slow = Math.max(0, slow - dt); spare += dt * (slow > 0.55 ? 0.12 : slow > 0 ? 0.45 : 1);
  const tick = (p: Pad) => { sim.step(p, sim.guest ? thief.think(sim) : NONE); if (coach.holding(sim)) sim.left = sim.serving.seconds * HZ; };
  let first = true; while (spare >= 1 / HZ) { spare -= 1 / HZ; tick(first ? own : { ...own, bomb: false, whistle: false }); first = false; }
  // A press that fell between two ticks still counts.
  if (first && (own.bomb || own.whistle)) tick(own);
  listen(); const since = (sim.t - sim.overAt) / HZ;
  // Off to look at the bowl, both of you. Nobody sees the kettle get there.
  if (sim.over && since > 1.15 && !posed) { posed = true; Object.assign(sim.kettle, { x: 1.35, y: 1.3, vx: 0, vy: 0, face: sim.over === 'kettle' ? 0.5 : -0.6, hitAt: -1e9 }); Object.assign(sim.pot, { x: 2.62, y: 1.7, vx: 0, vy: 0, face: -0.7, hitAt: -1e9 }); } if (sim.over && mode === 'play' && since > 1.9) finish(); else if (any && since > 2.6 && mode === 'won') serve(index + 1); else if (any && since > 2.6 && mode === 'lost') serve(index);
  near += ((sim.over && since > 0.9 ? 1 : 0) - near) * (1 - Math.exp(-dt * 2.6)); lean += ((sim.chain && !sim.over ? 0.03 + 0.02 * (sim.tier - 1) : 0) - lean) * (1 - Math.exp(-dt * 1.4)); trauma = Math.max(0, trauma - dt * 1.7); punch = Math.max(0, punch - dt * 2.2); flash = Math.max(0, flash - dt * 6);
}
$('#pause').addEventListener('click', e => { (e.currentTarget as HTMLElement).blur(); pause(true); });
function pause(on: boolean) { if (mode !== 'play' && on) return; paused = on; document.body.classList.toggle('paused', on); input.took(); }
addEventListener('keydown', e => { if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) pause(!paused); }); addEventListener('visibilitychange', () => { if (document.hidden && !bench) pause(true); });

/** Where the camera is looking when it isn't looking at everything. */
function focus() { if (title > 0) return { ...POSE, k: smooth(title), zoom: vw < vh ? 0.62 : 0.50 }; const b = sim.kettle; return sim.over ? { x: 0.25, y: 1.35, k: smooth(near), zoom: vw < vh ? 0.62 : 0.50, still: true } : { x: b.x, y: b.y, k: lean, zoom: 0.80 }; }
/** The numbers live where you're looking: over the kettle's head, not up in a corner. */
function numbers() {
  const k = sim.kettle, c = sim.chain, up = clamp((sim.t - sim.flungAt) / TUNE.aloft), at = stage.place(k.x, k.y, 1.95 + 4 * up * (1 - up) * 1.05).project(stage.camera), under = stage.place(k.x, k.y + 0.62, 0).project(stage.camera), px = (v: { x: number; y: number }) => `translate(${((v.x * 0.5 + 0.5) * vw).toFixed(1)}px, ${((0.5 - v.y * 0.5) * vh).toFixed(1)}px)`, chain = $('#chain');
  if (c && c.links > 0) { chain.classList.add('on'); chain.classList.remove('burnt', 'fly', 'drop'); chain.dataset.tier = String(Math.min(5, c.tier)); say('#stake', String(c.worth)); say('#times', c.tier > 1 ? `\u00d7${sim.times}` : ''); // No room overhead on the top tray: beside it, then, on whichever side has more table.
    const F = stage.blaze, dx = F.x - k.x, dy = F.y - k.y, behind = stage.near > 0.02 && dy < -0.4 && dy > -3.4 && Math.abs(dx) < 1.9, to = behind ? (Math.abs(at.x) > 0.55 ? -Math.sign(at.x) : dx > 0 ? -1 : 1) : 0; aside += (to - aside) * 0.14; at.x += aside * 2 * Math.min(165, vw * 0.15) / vw; at.y -= Math.abs(aside) * 0.09;
    const high = (0.5 - at.y * 0.5) * vh < Math.min(120, vh * 0.17) + 40; if (high) { at.y = 1 - 2 * (Math.min(120, vh * 0.17) + 40) / vh; at.x += (at.x > 0 ? -1 : 1) * 2 * Math.min(110, vw * 0.11) / vw; } $('#over-head').style.transform = px(at); } else chain.classList.remove('on');
  const full = k.tank >= 0.999; $('#feet').style.transform = px(under); $('#feet').classList.toggle('on', mode === 'play' && !sim.over && !sim.down(k) && (!full || k.pouring)); $('#tank').style.setProperty('--k', k.tank.toFixed(3)); $('#tank').classList.toggle('low', k.tank < 0.22);
  // The count in the bowl catches up with the popcorn as it lands.
  const waiting = sim.corn.reduce((n, o) => n + (o.fate === 'bowl' && sim.t - o.gone < 34 ? o.worth : 0), 0), got = Math.max(0, sim.got - waiting); if (got > shown) kick('#bowl', 'hop'); shown = got; say('#got', String(shown)); say('#need', `of ${sim.serving.need}`); $('#bowl').classList.toggle('full', shown >= sim.serving.need);
  const left = Math.ceil(sim.left / HZ), late = left <= 10 && mode === 'play'; say('#clock', sim.left > 0 ? String(left) : sim.chain && !sim.over ? 'Last chain!' : '0'); $('#clock').classList.toggle('late', late && sim.left > 0); $('#clock').classList.toggle('held', coach.holding(sim));
  const load = `${2 + sim.perks.ball - sim.bombsOf(k).length}/${2 + sim.perks.ball}`; if ($('#load').dataset.n !== load) { $('#load').dataset.n = load; const [n, of] = load.split('/').map(Number); $('#load').innerHTML = Array.from({ length: of }, (_, i) => `<u${i < n ? '' : ' class="out"'}></u>`).join(''); }
  const line = mode === 'play' && !sim.over ? coach.line(sim, input.touch) : ''; const tip = $('#coach'); if (tip.dataset.line !== line) { tip.dataset.line = line; if (line) tip.innerHTML = line; tip.classList.toggle('on', !!line); if (line) kick('#coach', 'in'); }
}
function draw(dt: number) {
  const f: Frame = { time: clock, dt, title: smooth(title), trauma, punch: smooth(punch) * 0.12, flash, lit: clamp(clock * 1.2), focus: focus() }; stage.draw(sim, f); numbers();
}

try { await Promise.all([stage.load(`${import.meta.env.BASE_URL}kit/`, k => wait.style.setProperty('--k', `${k * 100}%`)), document.fonts.load('20px Caprasimo'), document.fonts.load('600 20px Fraunces')]); } catch (e) { wait.textContent = 'Something didn\'t load. Try again?'; throw e; }
wait.classList.add('done'); setMode('title'); input.took(); if (best.total) say('#best', `Best so far: ${best.total} popped, longest chain ${best.chain}`);
if (bench) {
  // The clock belongs to the caller, so captures are exact. See scripts/trays.cjs. `cook` plays by itself until something is true.
  const { Cook } = await import('../tests/cook.ts'); let bot = new Cook(18);
  Object.assign(window, { bench: { stage, get sim() { return sim; }, get mode() { return mode; }, get thief() { return thief; }, begin(i = 0, nerve = 18) { bot = new Cook(nerve); begin(i); title = 0; },
    run(frames: number, pad: Partial<Pad> = {}, live = 90) { for (let i = 0; i < frames; i++) { update(1 / HZ, { ...NONE, ...pad, bomb: !i && !!pad.bomb, whistle: !i && !!pad.whistle }); if (i > frames - live) this.dry(); } },
    cook(until: (s: Feast) => boolean, most = 4000) { let i = 0; for (; i < most && !until(sim) && !sim.over; i++) { update(1 / HZ, bot.think(sim)); if (i % 3 === 0) this.dry(3); } return i; },
    dry(n = 1) { stage.draw(sim, { dry: true, time: clock, dt: n / HZ, title: smooth(title), trauma: 0, punch: 0, flash: 0, lit: 1, focus: focus() }); numbers(); }, show() { draw(1 / HZ); } } });
} else {
  const meter = new Meter(stage.renderer.getContext() as WebGL2RenderingContext); let last = performance.now(), late = 0, sum = 0, n = 0, was = 0, settled = false;
  // If frames keep coming late, draw a step coarser. If that didn't help, the pixels weren't the problem, so put them back and leave it.
  const tick = (now: number) => {
    const dt = now - last; last = now;
    if (dt < 250 && !document.hidden) { late = Math.max(0, late + (dt > 21 ? 1 : -1)); sum += dt; n++; }
    if (n === 45) { const mean = sum / n; sum = n = 0; if (was && mean > 21) { if (mean > was * 0.93) { step = Math.max(0, step - 1); settled = true; resize(); } was = 0; late = 0; } else if (was) was = 0; else if (!settled && late > 30 && step < STEPS.length - 1) { was = mean; late = 0; do step++; while (step < STEPS.length - 1 && STEPS[step] >= (devicePixelRatio || 1)); resize(); } }
    const s = Math.min(0.05, dt / 1000); update(s, null); const on = mode === 'play' && !sim.over && !paused; sound.run(paused ? 0 : sim.running, on && sim.kettle.pouring ? 1 : 0, on ? lerp(104, 168, clamp(((sim.chain ? sim.tier : 0) + (sim.left < 10 * HZ ? 1 : 0)) / 5)) : 0, sim.chain ? Math.min(5, sim.tier) : 0, on ? stage.near : 0); meter.time(() => draw(s)); meter.frame(dt, now, `${canvas.width} by ${canvas.height}`); requestAnimationFrame(tick);
  }; requestAnimationFrame(tick);
}
