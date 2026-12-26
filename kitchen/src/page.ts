/** Everything written down: the title, the room's name, the strip of paper that keeps time, and the numbers a chain shouts. */
import { LOOP, type Sim } from '../../rooms/src/sim.ts';
import type { Game } from '../../rooms/src/game.ts';
import { heat } from '../../shared/art/ink.ts';
import { backOut, clamp, ease, hash, lerp, smooth } from '../../shared/film/motion.ts';
import { Stage, type Mode } from './stage.ts';

type Ctx = CanvasRenderingContext2D;
const BIG = 'Caprasimo, Georgia, serif', SMALL = '600 1px Fraunces, Georgia, serif', CREAM = '#f6e7c8', DIM = '#b7a284', COPPER = '#ef8b4a';
export const unit = (w: number, h: number) => (w < h ? Math.min(w / 560, h / 900) : Math.min(w / 960, h / 600));

export class Page {
  private readonly ctx: Ctx; private paper: HTMLCanvasElement | null = null; private paperKey = ''; private dpr = 1;
  private readonly canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.ctx = canvas.getContext('2d')!; }
  resize(w: number, h: number, dpr: number) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0); this.paperKey = ''; this.dpr = dpr; this.cut.clear(); }

  /** Each piece of lettering is drawn once, shadow and all, then reused. */
  private readonly cut = new Map<string, { c: HTMLCanvasElement; x: number; y: number }>();
  private text(s: string, x: number, y: number, size: number, o: { color?: string; align?: CanvasTextAlign; big?: boolean; a?: number; soft?: number } = {}) {
    const a = clamp(o.a ?? 1); if (a <= 0.01) return; const { color = CREAM, align = 'left', big = false, soft = 0.5 } = o, key = `${s}|${size}|${color}|${align}|${big}|${soft}`; let k = this.cut.get(key);
    if (!k) {
      const c = document.createElement('canvas').getContext('2d')!, font = big ? `${size}px ${BIG}` : SMALL.replace('1px', `${size}px`), pad = size * (soft + 0.5) + 4; c.font = font; c.textAlign = align; const m = c.measureText(s), left = Math.ceil(m.actualBoundingBoxLeft + pad), up = Math.ceil(m.actualBoundingBoxAscent + pad);
      c.canvas.width = Math.ceil((left + m.actualBoundingBoxRight + pad) * this.dpr); c.canvas.height = Math.ceil((up + m.actualBoundingBoxDescent + pad) * this.dpr); c.scale(this.dpr, this.dpr); c.font = font; c.textAlign = align; c.shadowColor = 'rgba(0,0,0,.75)'; c.shadowBlur = size * soft * this.dpr; c.shadowOffsetY = size * 0.06 * this.dpr; c.fillStyle = color; c.fillText(s, left, up);
      if (this.cut.size > 160) this.cut.clear(); this.cut.set(key, k = { c: c.canvas, x: left, y: up });
    }
    const c = this.ctx, was = c.globalAlpha; c.globalAlpha = was * a; c.drawImage(k.c, x - k.x, y - k.y, k.c.width / this.dpr, k.c.height / this.dpr); c.globalAlpha = was;
  }

  draw(g: Game, stage: Stage, mode: Mode, w: number, h: number, time: number, titleK: number) {
    const c = this.ctx, u = unit(w, h); c.clearRect(0, 0, w, h);
    if (g.picking) return this.shelf(g, w, h, u);
    if (g.phase === 'ending') return this.goodbye(w, h, u, g.endingAge, g.controls.touch);
    const sim = g.sim, shown = smooth(1 - g.slide * 1.6);
    if (g.titleUp || g.titleGone < 1.6) this.title(w, u, time, g.titleUp ? 0 : g.titleGone);
    const k = (1 - titleK) * shown, drop = w < h ? h * 0.12 : 0;
    if (k > 0) { this.text(g.level.name, w / 2, drop + 38 * u, 25 * u, { big: true, align: 'center', a: k }); }
    const line = g.toastAge < 4 ? g.toast : mode === 'ready' || mode === 'run' ? (g.controls.touch && g.index === 0 ? 'Drag to walk. Tap to blow your top.' : cap(g.level.say?.[Math.min(g.echoes.length, g.level.say.length - 1)] ?? '')) : mode === 'replay' ? 'All together now' : '';
    const loud = mode === 'run' && sim.blasts.some(b => b.power > 1 && b.t <= g.t); if (line && !loud) this.text(cap(line), w / 2, lerp(drop + 61 * u, w < h ? h * 0.12 + 128 * u : 143 * u, titleK), 13.5 * u, { align: 'center', color: g.toastAge < 4 || mode === 'replay' ? '#ffc56b' : '#dcc9a6', a: (g.phase === 'ready' ? clamp(g.wait * 3) : 1) * shown });
    this.shouts(sim, g.t, stage, u, mode, g, time);
    this.strip(g, w, h, u, time, mode, shown * (1 - titleK));
    this.keys(g, w, h, u, shown);
  }

  private title(w: number, u: number, time: number, gone: number) {
    const c = this.ctx, s = 'Full Steam Again', size = Math.min(64 * u, w / 9.6), top = this.canvas.height > this.canvas.width ? innerHeight * 0.12 : 0; c.font = `${size}px ${BIG}`; let x = w / 2 - c.measureText(s).width / 2;
    [...s].forEach((ch, i) => {
      c.font = `${size}px ${BIG}`; const cw = c.measureText(ch).width, vx = (x + cw / 2 - w / 2) * 1.5 + (hash(i, 1) - 0.5) * 260, vy = -560 - hash(i, 2) * 320, y = top + 92 * u + (gone ? (vy * gone + 1500 * gone * gone) * u : Math.sin(time * 1.6 + i * 0.6) * 1.6 * u);
      c.save(); c.translate(x + cw / 2 + vx * gone * u, y); c.rotate(gone * (hash(i, 3) - 0.5) * 12); this.text(ch, 0, 0, size, { big: true, align: 'center', soft: 0.35 }); c.restore(); x += cw;
    });
  }

  private shouts(sim: Sim, t: number, stage: Stage, u: number, mode: Mode, g: Game, time: number) {
    const w = sim.board.w, c = this.ctx;
    if ((mode === 'ready' || mode === 'run') && sim.live.popAt > t && sim.live.primedAt > t && sim.snuffedAt > t) { const n = Stage.lift(sim, t, g.coming); if (n > 1) { const tr = sim.live.track, k = Math.max(0, Math.floor(t)), p = stage.onPage(tr.x[k] / 10, tr.y[k] / 10, 1.75); this.text(`×${n}`, p.x, p.y - Math.abs(Math.sin(time * 4)) * 4 * u, 26 * u, { big: true, align: 'center', color: '#ffb84a', soft: 0.3 }); } }
    for (const b of sim.blasts) if (b.power > 1) {
      const a = t - b.t - 2; if (a < 0 || a > 66) continue; const p = stage.onPage(b.cell % w, Math.floor(b.cell / w), 1.1 + ease(a / 66) * 0.9), k = backOut(a / 9), size = (30 + b.power * 15) * u * k, [edge, mid] = heat(b.power);
      c.save(); c.translate(p.x, p.y); c.rotate(-0.09 + 0.05 * (b.power % 2)); c.globalAlpha = clamp((66 - a) / 14); c.font = `${size}px ${BIG}`; c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = size * 0.2; c.strokeStyle = '#1a0a08'; c.strokeText(`×${b.power}`, 0, size * 0.06); c.fillStyle = edge; c.fillText(`×${b.power}`, 0, size * 0.045); c.fillStyle = a < 6 ? '#fff' : mid; c.fillText(`×${b.power}`, 0, 0); c.restore();
    }
    for (const k of sim.clanks) { const a = t - k.t, imp = sim.imps[k.imp]; if (a < 18 || a > 80 || imp.diedAt <= t || sim.blasts.some(b => b.t > k.t && b.t <= t) || sim.clanks.some(o => o !== k && o.imp === k.imp && o.t > k.t && o.t <= t)) continue; const p = stage.onPage(imp.cell % w, Math.floor(imp.cell / w), 1.35); this.text(`Needs ×${k.need}`, p.x, p.y, 17 * u, { big: true, align: 'center', a: clamp((80 - a) / 12) }); }
  }

  /** A strip of till roll: eight seconds, one pencil line per self. */
  private strip(g: Game, w: number, h: number, u: number, time: number, mode: Mode, a: number) {
    const c = this.ctx, sim = g.sim, rows = sim.level.selves, W = 500, H = 27 + rows * 13; if (a <= 0) return;
    const key = `${rows}:${u.toFixed(2)}`; if (key !== this.paperKey) { this.paperKey = key; this.paper = till(W, H, u * this.dpr); }
    c.save(); c.globalAlpha = a; c.translate(w / 2 - (W / 2) * u, h - (H + 14) * u - (w < h ? h * 0.13 : 0)); c.scale(u, u); c.rotate(-0.006); c.drawImage(this.paper!, -EDGE, -EDGE, W + 2 * EDGE, H + 2 * EDGE);
    const x0 = 34, x1 = W - 34, at = (k: number) => x0 + clamp(k / LOOP, 0, 1.015) * (x1 - x0), green = '#2c7f68', red = '#b8431c', chains = new Map<number, { x: number; y: number }[]>();
    for (let n = 0; n < rows; n++) {
      const s = sim.selves[n], y = 23 + n * 13, live = !!s?.live, ink = !s ? '#b9a98a' : live || mode === 'replay' ? red : green, seed = n * 50;
      c.fillStyle = ink; c.font = `11px ${BIG}`; c.textAlign = 'center'; c.fillText(String(n + 1), 20, y + 4); if (!s) { rule(c, x0, x1, y, '#b9a98a', 0.9, seed, 5); continue; }
      const f = g.coming[n], due = Math.min(s.popAt, f?.at ?? s.track.end), popped = s.popAt <= t(g), end = popped ? s.popAt : live ? Math.min(g.t, LOOP) : due;
      if (!live || mode === 'replay') rule(c, x0, at(popped ? end : due), y, ink, 1, seed, 3); if (Math.min(g.t, end) > 0) rule(c, x0, at(Math.min(g.t, end)), y, ink, 3, seed);
      if (popped) { const l = chains.get(s.chain) ?? []; l.push({ x: at(s.popAt), y }); chains.set(s.chain, l); star(c, at(s.popAt), y, 6 + s.power, s.power > 1 ? '#d9480f' : ink); } else if (!live) { c.fillStyle = ink; c.beginPath(); c.arc(at(due), y, 3.4, 0, 7); c.fill(); }
    }
    for (const l of chains.values()) for (let i = 1; i < l.length; i++) { c.strokeStyle = '#d9480f'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(l[i - 1].x, l[i - 1].y); c.lineTo(l[i].x, l[i].y); c.stroke(); }
    star(c, x1 + 13, 23 + (rows - 1) * 6.5, 7, '#8f7a58');
    const px = at(g.t), late = g.t / LOOP > 0.72 && mode === 'run' && Math.sin(time * 26) > 0; c.fillStyle = late ? '#e03131' : '#2a1a12'; c.beginPath(); c.moveTo(px - 6, 2); c.lineTo(px + 6, 2); c.lineTo(px + 1.1, 13); c.lineTo(px + 1.1, H - 6); c.lineTo(px - 1.1, H - 6); c.lineTo(px - 1.1, 13); c.fill();
    c.restore();
  }

  private keys(g: Game, w: number, h: number, u: number, a: number) {
    if (g.controls.touch) { const r = Math.max(20, 20 * u); for (const [s, x, on] of [['↶', w - r - 14, g.echoes.length > 0 || g.phase === 'run'], ['?', w - r * 3.3 - 14, g.tries >= 2], ['☰', r + 14, !g.titleUp]] as const) if (on) { this.ctx.fillStyle = 'rgba(246,231,200,.14)'; this.ctx.beginPath(); this.ctx.arc(x, r + 12, r, 0, 7); this.ctx.fill(); this.text(s, x, r + 12 + r * 0.3, r * 0.95, { align: 'center' }); } return; }
    const left: [string, string][] = [['X', 'Blow'], ['Shift', 'Hurry']], right: [string, string][] = []; if (g.echoes.length || g.phase === 'run') right.push(['Z', g.phase === 'run' ? 'Scrap this take' : 'Take one back']); if (g.tries >= 2) right.push(['H', 'Hint']); if (g.tries >= 4) right.push(['N', 'Skip']); right.push(['Esc', 'Rooms'], ['M', g.save.muted ? 'Sound on' : 'Mute']);
    left.forEach(([k, s], i) => { const y = h - (20 + (left.length - 1 - i) * 21) * u; this.text(k, 24 * u, y, 13.5 * u, { big: true, color: COPPER, a }); this.text(s, (k.length > 1 ? 64 : 42) * u, y, 12.5 * u, { color: DIM, a }); });
    right.forEach(([k, s], i) => { const y = h - (20 + (right.length - 1 - i) * 21) * u; this.text(s, w - 24 * u, y, 12.5 * u, { align: 'right', color: DIM, a }); this.ctx.font = SMALL.replace('1px', `${12.5 * u}px`); this.text(k, w - 32 * u - this.ctx.measureText(s).width, y, 13.5 * u, { big: true, align: 'right', color: k === 'H' ? '#ffc56b' : COPPER, a }); });
  }

  /** Where the cards on the shelf are. Two rows on a phone. */
  static card(i: number, w: number, h: number, u: number) { const n = w < h ? 3 : 6, W = w < h ? 160 : 136, H = 176, G = 14, x = w / 2 - ((n * (W + G) - G) / 2) * u, y = h * 0.5 - (w < h ? H + G : H * 0.5) * u; return { x: x + (i % n) * (W + G) * u, y: y + Math.floor(i / n) * (H + G) * u, w: W * u, h: H * u }; }
  private shelf(g: Game, w: number, h: number, u: number) {
    const c = this.ctx, top = g.save.finished ? g.rooms.length - 1 : g.save.reached; c.fillStyle = 'rgba(8,3,2,.72)'; c.fillRect(0, 0, w, h);
    this.text('Which one?', w / 2, Page.card(0, w, h, u).y - 34 * u, 30 * u, { big: true, align: 'center' });
    g.rooms.forEach((r, i) => {
      const b = Page.card(i, w, h, u), on = g.pick === i, open = i <= top; c.save(); c.translate(b.x + b.w / 2, b.y + b.h / 2 - (on ? 8 * u : 0)); c.rotate((hash(i, 4) - 0.5) * 0.05); c.globalAlpha = open ? 1 : 0.35; c.shadowColor = 'rgba(0,0,0,.7)'; c.shadowBlur = (on ? 24 : 10) * u; c.shadowOffsetY = (on ? 12 : 5) * u;
      c.fillStyle = on ? '#f3e6c6' : '#d5c39c'; c.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); c.shadowColor = 'transparent';
      // The room itself, drawn as its tray.
      const m = r.map, mw = m[0].length, s = Math.min((b.w - 24 * u) / (mw - 1), (b.h * 0.45) / (m.length - 1)); c.fillStyle = r.act === 1 ? '#27406c' : '#3f7f96'; m.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '#') { c.beginPath(); c.roundRect((x - mw / 2) * s, -b.h * 0.2 + (y - m.length / 2) * s, s + 0.7, s + 0.7, 0); c.fill(); } }));
      c.fillStyle = '#c2284a'; m.forEach((row, y) => [...row].forEach((ch, x) => { if (/[o2-9]/.test(ch)) { c.beginPath(); c.arc((x + 0.5 - mw / 2) * s, -b.h * 0.2 + (y + 0.5 - m.length / 2) * s, s * 0.34, 0, 7); c.fill(); } }));
      c.fillStyle = '#2a1a12'; c.textAlign = 'center'; c.font = `${15 * u}px ${BIG}`; const words = open ? r.name.split(' ') : ['?'], lines = ['']; for (const q of words) { const l = lines.length - 1; if (lines[l] && c.measureText(`${lines[l]} ${q}`).width > b.w - 16 * u) lines.push(q); else lines[l] += (lines[l] ? ' ' : '') + q; }
      lines.forEach((q, l) => c.fillText(q, 0, b.h * 0.24 + l * 18 * u)); if (g.save.done.includes(i)) star(c, b.w / 2 - 14 * u, -b.h / 2 + 14 * u, 9 * u, '#d9480f'); c.restore();
    });
  }

  private goodbye(w: number, h: number, u: number, age: number, touch: boolean) { const a = smooth(age / 1.2); this.text("That's the kettle on.", w / 2, h * 0.46, 46 * u, { big: true, align: 'center', a }); this.text(`End of the test kitchen. ${touch ? 'Tap' : 'Press X'} to go round again.`, w / 2, h * 0.46 + 38 * u, 16 * u, { align: 'center', color: '#dcc9a6', a: smooth(age - 0.6) }); }
}
const t = (g: Game) => g.t;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/([.!?] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** A ruled pencil line, not quite steady. */
function rule(c: Ctx, x0: number, x1: number, y: number, color: string, width: number, seed: number, dash = 0) { if (x1 <= x0) return; c.save(); c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; if (dash) c.setLineDash([dash, dash * 1.3]); c.beginPath(); c.moveTo(x0, y); for (let x = x0 + 18; x < x1; x += 18) c.lineTo(x, y + (hash(x, seed) - 0.5) * 1.1); c.lineTo(x1, y); c.stroke(); c.restore(); }
function star(c: Ctx, x: number, y: number, r: number, color: string) { c.fillStyle = color; c.beginPath(); for (let i = 0; i < 16; i++) { const q = i % 2 ? r * 0.48 : r * (0.85 + hash(i, r) * 0.3), a = (i / 16) * Math.PI * 2; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.fill(); }
/** Room round the paper for its shadow. */
const EDGE = 24;
/** Paper with a torn end, a tea stain and faint printing. */
function till(W: number, H: number, k: number) {
  const s = document.createElement('canvas'); s.width = Math.ceil((W + 2 * EDGE) * k); s.height = Math.ceil((H + 2 * EDGE) * k); const c = s.getContext('2d')!; c.scale(k, k); c.translate(EDGE, EDGE); c.beginPath(); c.moveTo(0, 0); for (let x = 0; x <= W; x += 10) c.lineTo(x, (hash(x, 1) - 0.5) * 0.7); for (let i = 0; i <= 12; i++) c.lineTo(W + (i % 2 ? 0 : 4) - 1, (i / 12) * H); for (let x = W; x >= 0; x -= 10) c.lineTo(x, H + (hash(x, 2) - 0.5) * 0.7); for (let i = 12; i >= 0; i--) c.lineTo(i % 2 ? 0 : -4, (i / 12) * H); c.closePath();
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#e9d9b6'); g.addColorStop(0.5, '#e2cfa8'); g.addColorStop(1, '#cdb78c'); c.fillStyle = g; c.shadowColor = 'rgba(0,0,0,.7)'; c.shadowBlur = 12 * k; c.shadowOffsetY = 5 * k; c.fill(); c.shadowColor = 'transparent'; c.clip();
  for (let i = 0; i < 2600; i++) { c.fillStyle = hash(i, 3) > 0.5 ? 'rgba(90,60,30,.055)' : 'rgba(255,250,235,.10)'; c.fillRect(hash(i, 4) * W, hash(i, 5) * H, 1 + hash(i, 6) * 2.5, 0.7); }
  c.strokeStyle = 'rgba(120,70,30,.20)'; c.lineWidth = 3; c.beginPath(); c.arc(W * 0.83, H * 1.1, H * 0.85, 0, 7); c.stroke(); c.lineWidth = 1; c.beginPath(); c.arc(W * 0.83, H * 1.1, H * 0.85 - 3, 0, 7); c.stroke();
  const x0 = 34, x1 = W - 34; for (let i = 0; i <= 16; i++) { const x = x0 + (i / 16) * (x1 - x0); c.fillStyle = `rgba(70,45,25,${i % 2 ? 0.28 : 0.55})`; c.fillRect(x - 0.4, 3, 0.8, i % 2 ? 4 : 8); if (i % 4 === 0) { c.fillStyle = 'rgba(70,45,25,.13)'; c.fillRect(x - 0.4, 12, 0.8, H - 18); } }
  return s;
}
