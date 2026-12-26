import { BINDINGS, type Action, type Direction } from './config.ts';

const CODE_TO_ACTION = new Map<string, Action>([
  ...(Object.keys(BINDINGS) as Action[]).map(action => [BINDINGS[action], action] as [string, Action]),
  ['KeyW', 'up'], ['KeyA', 'left'], ['KeyS', 'down'], ['KeyD', 'right'], ['Space', 'bomb'], ['Enter', 'bomb'], ['KeyV', 'detonate'],
]);
const PAD: [number, Action][] = [[0, 'bomb'], [2, 'detonate'], [1, 'detonate'], [3, 'hint'], [8, 'restart'], [9, 'rooms']];
const DIRECTION_ACTIONS: ReadonlySet<Action> = new Set<Action>(['up', 'down', 'left', 'right']);

export class Input {
  /** Held actions with the order they were pressed in; the newest direction wins. */
  private held = new Map<Action, number>();
  private presses = new Set<Action>();
  private sequence = 0;
  /** A finger, a thumbstick: each can hold one direction at a time. */
  private steer: Record<'touch' | 'pad', Direction | null> = { touch: null, pad: null };
  private padDown = new Set<number>();
  /** Played with fingers, so hints should not talk about keys. */
  touched = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  private drag: { id: number; x: number; y: number; at: number; moved: boolean } | null = null;

  private keydown = (event: KeyboardEvent) => {
    const action = CODE_TO_ACTION.get(event.code);
    if (!action || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    if (event.repeat || this.held.has(action)) return;
    this.held.set(action, ++this.sequence);
    this.presses.add(action);
  };

  private keyup = (event: KeyboardEvent) => {
    const action = CODE_TO_ACTION.get(event.code);
    if (!action) return;
    event.preventDefault();
    this.held.delete(action);
  };

  constructor() {
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
  }

  private point(source: 'touch' | 'pad', dir: Direction | null) {
    if (this.steer[source] === dir) return;
    if (this.steer[source]) this.held.delete(this.steer[source]!);
    if (dir) { this.held.set(dir, ++this.sequence); this.presses.add(dir); }
    this.steer[source] = dir;
  }

  /** Drag anywhere to walk, tap to blow, tap with a second finger to whistle. */
  touch(target: HTMLElement) {
    target.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      this.touched = true;
      if (this.drag) { this.presses.add('detonate'); this.presses.add('bomb'); return; }
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), moved: false };
    });
    target.addEventListener('pointermove', e => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
      d.moved = true;
      this.point('touch', Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
      // The stick's centre trails the finger, so turning back is a flick and not a long haul.
      d.x += dx * 0.3; d.y += dy * 0.3;
    });
    const up = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      if (!d.moved && performance.now() - d.at < 350) this.presses.add('bomb');
      this.point('touch', null); this.drag = null;
    };
    target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  }

  /** Read the gamepad, once a tick. */
  poll() {
    const pad = navigator.getGamepads?.().find(p => p?.connected);
    if (!pad) return;
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0, b = (i: number) => pad.buttons[i]?.pressed ?? false;
    this.point('pad', b(12) || ay < -0.5 ? 'up' : b(13) || ay > 0.5 ? 'down' : b(14) || ax < -0.5 ? 'left' : b(15) || ax > 0.5 ? 'right' : null);
    for (const [i, action] of PAD) { if (b(i) && !this.padDown.has(i)) { this.padDown.add(i); this.presses.add(action); } if (!b(i)) this.padDown.delete(i); }
  }

  down(action: Action) {
    return this.held.has(action);
  }

  /** Consume a one-shot press latched since the last tick. */
  take(action: Action) {
    return this.presses.delete(action);
  }

  /** Held directions, most recently pressed first. */
  directions(): Direction[] {
    const dirs: [Direction, number][] = [];
    for (const [action, order] of this.held) if (DIRECTION_ACTIONS.has(action)) dirs.push([action as Direction, order]);
    return dirs.sort((a, b) => b[1] - a[1]).map(([d]) => d);
  }

  /** QA bridge only: hold or release an action as if its key changed. */
  inject(action: Action, held: boolean) {
    if (held && !this.held.has(action)) { this.held.set(action, ++this.sequence); this.presses.add(action); }
    if (!held) this.held.delete(action);
  }

  /** QA bridge only: latch a one-shot press for the next tick. */
  tap(action: Action) {
    this.presses.add(action);
  }

  clear() {
    this.held.clear();
    this.presses.clear();
    this.steer.touch = this.steer.pad = null; this.drag = null;
  }

  endTick() {
    this.presses.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    this.clear();
  }
}
