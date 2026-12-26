/** Keyboard, gamepad and thumbs, boiled down to one pad. */
import type { Pad } from './sim.ts';
type Act = 'bomb' | 'pour' | 'whistle';
const WAY: Record<string, [number, number]> = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
const DO: Record<string, Act> = { KeyZ: 'whistle', KeyX: 'bomb', KeyC: 'pour', KeyJ: 'whistle', KeyK: 'bomb', KeyL: 'pour', ShiftLeft: 'pour', ShiftRight: 'pour', Space: 'whistle' };

export class Input {
  private readonly held = new Set<string>(); private readonly hit = new Set<Act>(); private readonly thumbs = new Set<Act>(); private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null; private padWas = new Set<number>(); touch = false; private any = false; onMute = () => {}; onGesture = () => {};
  constructor(target: HTMLElement, buttons: HTMLElement[]) {
    addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey || e.altKey) return; this.onGesture(); if (e.code in WAY || e.code in DO || e.code === 'Enter') e.preventDefault(); if (e.repeat) return; if (e.code === 'KeyM') { this.onMute(); return; } this.held.add(e.code); if (e.code in DO) this.hit.add(DO[e.code]); if (e.code in WAY || e.code in DO || e.code === 'Enter') this.any = true; });
    addEventListener('keyup', e => this.held.delete(e.code)); addEventListener('blur', () => { this.held.clear(); this.thumbs.clear(); this.stick = null; });
    target.addEventListener('pointerdown', e => { this.onGesture(); this.any = true; if (e.pointerType === 'mouse') return; this.touch = true; document.body.classList.add('touch'); if (!this.stick) this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; });
    addEventListener('pointermove', e => { const s = this.stick; if (!s || s.id !== e.pointerId) return; let dx = e.clientX - s.x, dy = e.clientY - s.y; const d = Math.hypot(dx, dy); if (d > 52) { s.x += dx * (1 - 52 / d); s.y += dy * (1 - 52 / d); dx *= 52 / d; dy *= 52 / d; } s.dx = Math.abs(d) < 9 ? 0 : dx / 42; s.dy = Math.abs(d) < 9 ? 0 : dy / 42; });
    const up = (e: PointerEvent) => { if (this.stick?.id === e.pointerId) this.stick = null; }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
    for (const b of buttons) { const a = b.dataset.act as Act, off = () => { this.thumbs.delete(a); b.classList.remove('on'); }; b.addEventListener('pointerdown', e => { e.preventDefault(); this.onGesture(); this.any = true; b.setPointerCapture(e.pointerId); this.thumbs.add(a); this.hit.add(a); b.classList.add('on'); }); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('contextmenu', e => e.preventDefault()); }
  }
  /** Has anything at all been pressed since last asked? */
  took() { const a = this.any; this.any = false; return a; }
  read(): Pad {
    let x = 0, y = 0; for (const k of this.held) if (k in WAY) { x += WAY[k][0]; y += WAY[k][1]; } x = Math.sign(x); y = Math.sign(y); if (this.stick) { x = this.stick.dx; y = this.stick.dy; } let pour = this.thumbs.has('pour') || [...this.held].some(k => DO[k] === 'pour');
    const g = navigator.getGamepads?.().find(p => p?.connected); if (g) { const b = (i: number) => g.buttons[i]?.pressed ?? false, ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0; if (Math.hypot(ax, ay) > 0.25) { x = ax; y = ay; } if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) y = -1; if (b(13)) y = 1; if (b(2) || b(7)) pour = true; for (const [i, a] of [[0, 'bomb'], [1, 'whistle'], [3, 'whistle'], [5, 'whistle'], [9, null]] as [number, Act | null][]) { if (b(i) && !this.padWas.has(i)) { this.padWas.add(i); this.any = true; if (a) this.hit.add(a); } if (!b(i)) this.padWas.delete(i); } }
    const d = Math.max(1, Math.hypot(x, y)), out: Pad = { x: x / d, y: y / d, bomb: this.hit.has('bomb'), pour, whistle: this.hit.has('whistle') }; this.hit.clear(); return out;
  }
}
