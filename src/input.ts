/** Keyboard, gamepad and touch, boiled down to: which way, blow, and a few one-shot actions. */
import type { Dir, Input } from './sim.ts';

export type Action = 'pop' | 'undo' | 'reset' | 'hint' | 'mute' | 'rooms' | 'skip' | 'night' | 'breakfast' | 'kitchen';
const DIRS: Record<string, Dir> = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
const ACTIONS: Record<string, Action> = {
  KeyX: 'pop', Space: 'pop', Enter: 'pop', KeyZ: 'undo', Backspace: 'undo', KeyR: 'reset', KeyH: 'hint', KeyM: 'mute', Escape: 'rooms', KeyP: 'rooms', KeyN: 'skip', KeyG: 'night', KeyB: 'breakfast', KeyK: 'kitchen',
};

export class Controls {
  /** Fast-forward is held, not pressed. */
  hurry = false;
  touch = matchMedia('(pointer: coarse)').matches;
  any = false;
  private dirs: Dir[] = [];
  private tap: Dir | null = null;
  private fired = new Set<Action>();
  private padDir: Dir | null = null;
  private padDown = new Set<number>();
  private drag: { id: number; x: number; y: number; dir: Dir | null; at: number } | null = null;

  constructor(target: HTMLElement, onGesture: () => void) {
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code in DIRS || e.code in ACTIONS || e.key === 'Shift') e.preventDefault(); else return;
      onGesture(); this.any = true; this.touch = false;
      if (e.key === 'Shift') { this.hurry = true; return; }
      if (e.repeat) return;
      if (e.code in DIRS) this.press(DIRS[e.code]); else this.fired.add(ACTIONS[e.code]);
    });
    addEventListener('keyup', e => {
      if (e.key === 'Shift') this.hurry = false;
      if (e.code in DIRS) this.release(DIRS[e.code]);
    });
    addEventListener('blur', () => this.clear());
    // Touch: drag anywhere to walk, tap to blow, second finger to hurry.
    target.addEventListener('pointerdown', e => {
      onGesture(); this.any = true;
      if (e.pointerType === 'mouse') return;
      this.touch = true;
      if (this.drag) { this.hurry = true; return; }
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dir: null, at: performance.now() };
    });
    target.addEventListener('pointermove', e => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
      const dir: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
      if (dir !== d.dir) { if (d.dir !== null) this.release(d.dir); this.press(dir); d.dir = dir; }
      d.x += dx * 0.25; d.y += dy * 0.25;
    });
    const up = (e: PointerEvent) => {
      this.hurry = false;
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      if (d.dir !== null) this.release(d.dir); else if (performance.now() - d.at < 350) this.fired.add('pop');
      this.drag = null;
    };
    target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  }

  private press(d: Dir) { this.dirs = [d, ...this.dirs.filter(o => o !== d)]; this.tap = d; }
  private release(d: Dir) { this.dirs = this.dirs.filter(o => o !== d); }
  clear() { this.dirs = []; this.tap = null; this.fired.clear(); this.hurry = false; this.drag = null; }

  /** Coming back from somewhere else: whatever is still held on the gamepad was meant for there. */
  wake() { this.clear(); const pad = navigator.getGamepads?.().find(p => p?.connected); pad?.buttons.forEach((b, i) => { if (b.pressed) this.padDown.add(i); }); }

  poll() {
    const pad = navigator.getGamepads?.().find(p => p?.connected);
    if (!pad) return;
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0, b = (i: number) => pad.buttons[i]?.pressed ?? false;
    const dir: Dir | null = b(12) || ay < -0.5 ? 0 : b(15) || ax > 0.5 ? 1 : b(13) || ay > 0.5 ? 2 : b(14) || ax < -0.5 ? 3 : null;
    if (dir !== this.padDir) { if (this.padDir !== null) this.release(this.padDir); if (dir !== null) this.press(dir); this.padDir = dir; }
    for (const [i, a] of [[0, 'pop'], [1, 'undo'], [3, 'hint'], [8, 'reset'], [9, 'rooms']] as [number, Action][]) {
      if (b(i) && !this.padDown.has(i)) { this.padDown.add(i); this.fired.add(a); this.any = true; }
      if (!b(i)) this.padDown.delete(i);
    }
    if (b(5) || b(7)) { this.hurry = true; this.padDown.add(99); } else if (this.padDown.delete(99)) this.hurry = false;
  }

  /** For on-screen buttons: acts as a key, and forgets the finger that pressed it. */
  fire(a: Action | null) { this.drag = null; this.dirs = []; this.tap = null; if (a) this.fired.add(a); }
  took(a: Action) { return this.fired.delete(a); }
  peek(a: Action) { return this.fired.has(a); }
  get wantsToMove() { return this.dirs.length > 0 || this.tap !== null; }
  /** Direction pressed since last asked, for menus. */
  nudge(): Dir | null { const t = this.tap; this.tap = null; return t; }
  isDown(d: Dir) { return this.dirs.includes(d); }
  next(): Input { const i: Input = { held: this.dirs, tap: this.tap, pop: this.fired.delete('pop') }; this.tap = null; return i; }
  flush() { this.fired.clear(); this.tap = null; }
  /** Forget what's held. Keys count again once they're pressed again, so a mistake can't repeat itself. */
  letGo() { this.dirs = []; this.tap = null; this.fired.clear(); this.padDir = null; }
}
