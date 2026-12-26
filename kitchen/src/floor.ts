/** Marks on the enamel: wax pencil for what you need to know, soot for what has happened. */
import * as THREE from 'three';
import { LOOP, STEP, TILE, WAVE, reachOf, type Sim } from '../../rooms/src/sim.ts';
import { TAU, clamp, hash } from '../../shared/film/motion.ts';
import { Stage, type Frame } from './stage.ts';

const PX = 72;
type Ctx = CanvasRenderingContext2D;
const alpha = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

export class Floor {
  readonly canvas = document.createElement('canvas'); private readonly ctx = this.canvas.getContext('2d')!; private readonly map = new THREE.CanvasTexture(this.canvas);
  readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  private key = ''; private shown = ''; private drawn = -1; private readonly wax: CanvasPattern;
  constructor() {
    const g = document.createElement('canvas'); g.width = g.height = 256; const c = g.getContext('2d')!, d = c.createImageData(256, 256); for (let i = 0; i < 65536; i++) { const x = i & 255, y = i >> 8, n = hash(x, y) * 0.6 + hash(x >> 1, y >> 1, 3) * 0.4; d.data[i * 4 + 3] = n > 0.68 ? 165 : n > 0.5 ? 60 : 0; } c.putImageData(d, 0, 0); this.wax = this.ctx.createPattern(g, 'repeat')!;
    this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 8; }

  draw(sim: Sim, t: number, o: Frame, shot: { cx: number; cy: number }, act: number) {
    const { w, h, tiles } = sim.board, c = this.ctx, key = `${w}x${h}:${shot.cx}`;
    if (key !== this.key) { this.key = key; this.canvas.width = w * PX; this.canvas.height = h * PX; this.map.dispose(); this.mesh.scale.set(w, 1, h); this.mesh.position.set((w - 1) / 2 - shot.cx, 0.007, (h - 1) / 2 - shot.cy); }
    // Every other frame is plenty, unless something about the room has changed.
    const now = `${key}:${o.mode}:${sim.blasts.length}`; if (now === this.shown && o.time >= this.drawn && o.time - this.drawn < 0.024) return; this.shown = now; this.drawn = o.time;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height); c.setTransform(PX, 0, 0, PX, 0, 0); c.lineCap = c.lineJoin = 'round';
    const pen = act === 1 ? '#26406f' : '#f1e4c6', mint = act === 1 ? '#0b5c47' : '#b6f5dc', hot = act === 1 ? '#c2410c' : '#ffc04d', mid = (cell: number) => [cell % w + 0.5, Math.floor(cell / w) + 0.5];
    // Soot stays where it fell for the rest of the loop.
    for (const b of sim.blasts) if (b.t <= t) b.cells.forEach((cell, i) => {
      const a = t - b.t - b.dist[i] * WAVE; if (a < 3 || tiles[cell] !== TILE.floor) return; const k = 1 - b.dist[i] / (reachOf(b.power) + 1.2), [x, y] = mid(cell);
      for (let n = 0; n < 3; n++) { const r = 0.34 + k * 0.42 + hash(cell, n) * 0.2, px = x + (hash(cell, n, 1) - 0.5) * 0.6, py = y + (hash(cell, n, 2) - 0.5) * 0.6, g = c.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(22,11,8,${(0.1 + k * 0.3) * clamp((a - 3) / 6)})`); g.addColorStop(1, 'rgba(22,11,8,0)'); c.fillStyle = g; c.fillRect(px - r, py - r, r * 2, r * 2); }
    });
    if (o.mode !== 'replay') this.futures(sim, t, o, mint, hot);
    if ((o.mode === 'ready' || o.mode === 'run') && sim.live.popAt > t && sim.snuffedAt > t) {
      const lift = Stage.lift(sim, t, o.forecast), cells = sim.flood(sim.liveCell, lift).cells;
      this.ring(c, cells, w, lift > 1 ? hot : pen, lift > 1 ? 0.95 : 0.7, lift > 1 ? 0.055 : 0.036);
    }
    for (const q of o.hints) { const [x, y] = mid(q.cell); c.strokeStyle = hot; c.lineWidth = 0.05; c.setLineDash([0.12, 0.12]); c.lineDashOffset = -o.time * 0.4; c.beginPath(); c.arc(x, y, 0.4, 0, TAU); c.stroke(); c.setLineDash([]); this.word(c, q.label, x, y, 0.34, hot); }
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-out'; c.fillStyle = this.wax; c.fillRect(0, 0, this.canvas.width, this.canvas.height); c.restore();
    this.map.needsUpdate = true;
  }
  private word(c: Ctx, s: string, x: number, y: number, size: number, color: string) { c.save(); c.translate(x, y); c.scale(size / 40, size / 40); c.font = '40px Caprasimo'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(s, 0, 3); c.restore(); }

  /** One continuous hand-drawn line round a set of cells: corners rounded, never quite straight. */
  private ring(c: Ctx, cells: number[], w: number, color: string, a: number, width: number) {
    const set = new Set(cells), next = new Map<string, [number, number]>(), I = 0.11;
    for (const k of set) { const x = k % w, y = Math.floor(k / w), e = (ax: number, ay: number, bx: number, by: number) => next.set(`${ax},${ay},${Math.sign(bx - ax)},${Math.sign(by - ay)}`, [bx, by]); if (!set.has(k - w)) e(x, y, x + 1, y); if (!set.has(k + 1)) e(x + 1, y, x + 1, y + 1); if (!set.has(k + w)) e(x + 1, y + 1, x, y + 1); if (!set.has(k - 1)) e(x, y + 1, x, y); }
    c.strokeStyle = alpha(color, a); c.lineWidth = width; c.fillStyle = alpha(color, a * 0.10);
    while (next.size) {
      const first = next.keys().next().value!, pts: [number, number][] = []; let [x, y, dx, dy] = first.split(',').map(Number); const [ox, oy, ix, iy] = [x, y, dx, dy];
      for (;;) {
        const id = `${x},${y},${dx},${dy}`, to = next.get(id); if (!to) break; next.delete(id); const px = dx, py = dy; [x, y] = to;
        // Right turns are outside corners, left turns inside ones.
        const turn = [[-dy, dx], [dx, dy], [dy, -dx]].find(([nx, ny]) => next.has(`${x},${y},${nx},${ny}`)); if (turn) [dx, dy] = turn; else if (x === ox && y === oy) [dx, dy] = [ix, iy]; const n1 = [-py, px], n2 = [-dy, dx];
        if (px !== dx || py !== dy) pts.push([x + (n1[0] + n2[0]) * I, y + (n1[1] + n2[1]) * I]);
      }
      if (pts.length < 3) continue; c.beginPath(); const L = pts.length, m = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as const; c.moveTo(...m(pts[L - 1], pts[0]));
      for (let i = 0; i < L; i++) { const p = pts[i], q = pts[(i + 1) % L], j = (hash(i, L) - 0.5) * 0.03; c.arcTo(p[0], p[1], ...m(p, q), 0.2); const e = m(p, q); c.lineTo(e[0] + j, e[1] + j); }
      c.closePath(); c.fill(); c.stroke();
    }
  }

  /** Where each past self is about to walk, and where, when and how hard they go off. */
  private futures(sim: Sim, t: number, o: Frame, mint: string, hot: string) {
    const c = this.ctx, { w } = sim.board;     sim.selves.forEach((s, n) => {
      const f = o.forecast[n]; if (s.live || !f || s.popAt <= t) return; const ready = o.mode === 'ready', left = f.at - t, tint = f.power > 1 ? hot : mint;
      c.fillStyle = alpha(mint, ready ? 1 : 0.6); let lx = NaN, ly = NaN; c.beginPath();
      for (let k = Math.ceil(t / 4) * 4; k < Math.min(f.at, s.track.end); k += 4) { const x = s.track.x[k] / STEP + 0.5, y = s.track.y[k] / STEP + 0.5; if (x === lx && y === ly) continue; c.moveTo(x + 0.045, y); c.arc(x, y, 0.045, 0, TAU); lx = x; ly = y; } c.fill();
      this.ring(c, f.cells, w, tint, ready ? 0.85 : 0.35 + 0.3 * clamp(1 - left / 90), 0.036);
      const x = f.cell % w + 0.5, y = Math.floor(f.cell / w) + 0.5; c.lineWidth = 0.075; c.strokeStyle = alpha(tint, 0.34); c.beginPath(); c.arc(x, y, 0.43, 0, TAU); c.stroke(); c.strokeStyle = alpha(tint, 0.95); c.beginPath(); c.arc(x, y, 0.43, -TAU / 4, -TAU / 4 + TAU * clamp(left / LOOP)); c.stroke();
      this.word(c, String(n + 1), x, y, 0.42, tint);
    });
  }
}
