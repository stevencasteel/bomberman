/** Runs a page's clock, and draws a step coarser if frames keep coming late. If that didn't help, the pixels weren't the problem, so it puts them back and leaves it. */
import { Meter } from './meter.ts';

/** How finely to draw: device pixels per page pixel, at most. */
const STEPS = [1.5, 1.25, 1, 0.8, 0.6];
/** Frames to judge by, and what counts as late, in milliseconds. */
const SAMPLE = 45, LATE = 21;

export class Pace {
  private step = 0; private late = 0; private sum = 0; private n = 0; private before = 0; private settled = false;
  private readonly resize: () => void;
  constructor(resize: () => void) { this.resize = resize; }
  get sharpness() { return Math.min(devicePixelRatio || 1, STEPS[this.step]); }

  private judge(dt: number) {
    this.late = Math.max(0, this.late + (dt > LATE ? 1 : -1)); this.sum += dt;
    if (++this.n < SAMPLE) return;
    const mean = this.sum / this.n; this.sum = this.n = 0;
    if (this.before) {
      if (mean > LATE) { if (mean > this.before * 0.93) { this.step = Math.max(0, this.step - 1); this.settled = true; this.resize(); } this.late = 0; }
      this.before = 0;
    } else if (!this.settled && this.late > 30 && this.step < STEPS.length - 1) {
      this.before = mean; this.late = 0;
      do this.step++; while (this.step < STEPS.length - 1 && STEPS[this.step] >= (devicePixelRatio || 1));
      this.resize();
    }
  }

  /** `update` gets seconds, never more than a twentieth; `draw` gets the same and the time of day. */
  run(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, update: (dt: number) => void, draw: (dt: number, now: number) => void) {
    const meter = new Meter(gl); let last = performance.now();
    const tick = (now: number) => {
      const ms = now - last, dt = Math.min(0.05, ms / 1000); last = now;
      if (ms < 250 && !document.hidden) this.judge(ms);
      update(dt); meter.time(() => draw(dt, now / 1000)); meter.frame(ms, now, `${canvas.width} by ${canvas.height}`);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
