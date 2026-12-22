import './style.css';
import { Audio } from './audio.ts';
import { Controls } from './input.ts';
import { Game } from './game.ts';
import { drawFrame, roomTile, touchButtons, unit } from './art/screen.ts';
import { LEVELS } from './levels.ts';
import * as cast from './art/cast.ts';
import * as originals from './art/originals.ts';
import * as ink from './art/ink.ts';
import * as room from './art/room.ts';
import * as screen from './art/screen.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ctx = canvas.getContext('2d', { alpha: false })!;
const audio = new Audio();
const controls = new Controls(canvas, () => audio.unlock());
const game = new Game(controls, audio);

let w = 0, h = 0, dpr = 1;
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1); w = innerWidth; h = innerHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
}
addEventListener('resize', resize); resize();

canvas.addEventListener('pointerdown', e => {
  const u = unit(w, h);
  if (game.picking) {
    const hit = LEVELS.findIndex((_, i) => { const r = roomTile(game, i, w, h, u); return e.clientX >= r.x && e.clientY >= r.y && e.clientX <= r.x + r.s && e.clientY <= r.y + r.s; });
    controls.fire(hit < 0 ? 'rooms' : null);
    if (hit >= 0) game.go(hit);
  } else if (e.pointerType !== 'mouse') {
    const button = touchButtons(w, u).find(o => Math.hypot(e.clientX - o.x, e.clientY - o.y) < o.r * 1.35);
    if (button) controls.fire(button.action);
  }
});

function draw(seconds: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawFrame(ctx, game, { w, h, dpr, time: seconds });
}

// `?bench` hands the clock to the caller so captures and tests are exact, and lends out the art. See scripts/.
if (new URLSearchParams(location.search).has('bench')) {
  let now = 0;
  Object.assign(window, {
    bench: { game, controls, art: { ...cast, ...originals, ...ink, ...room, ...screen }, advance(seconds: number) { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) { now += 1 / 60; game.update(1 / 60); } draw(now); return now; } },
  });
  draw(0);
} else {
  let last = performance.now();
  const frame = (now: number) => {
    game.update(Math.min(0.05, (now - last) / 1000)); last = now;
    draw(now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
