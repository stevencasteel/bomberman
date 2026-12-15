import { BINDINGS, type Action, type Direction } from './config';

const CODE_TO_ACTION = new Map<string, Action>(
  (Object.keys(BINDINGS) as Action[]).map(action => [BINDINGS[action], action]),
);
const DIRECTION_ACTIONS: ReadonlySet<Action> = new Set<Action>(['up', 'down', 'left', 'right']);

export class Input {
  /** Held actions with the order they were pressed in; the newest direction wins. */
  private held = new Map<Action, number>();
  private presses = new Set<Action>();
  private sequence = 0;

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
