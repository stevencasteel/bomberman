/** The only readout: eight seconds of tape, one track per self. Past takes play back; you are recording. */
import { C, clamp, disc, fade, heat, line, rect, type Ctx } from '../../../shared/art/ink.ts';
import { letter } from '../../../shared/art/letters.ts';
import { GAPE, LOOP, type Forecast, type Sim } from '../sim.ts';

export function drawTape(ctx: Ctx, sim: Sim, t: number, x: number, y: number, w: number, opts: { mode: string; time: number; forecast: Forecast[] }): number {
  const rows = sim.level.selves, gap = 13, h = rows * gap, at = (k: number) => x + (clamp(k / LOOP, 0, 1.02)) * w;
  // Four bars of four.
  for (let i = 0; i <= 16; i++) line(ctx, [x + (i / 16) * w, y - (i % 4 ? 2 : 6), x + (i / 16) * w, y + h - gap + (i % 4 ? 2 : 6)], fade(C.cream, i % 4 ? 0.07 : 0.2), 1.5);
  // When the King stomps, and how long he gapes afterwards.
  if (sim.level.king) for (const s of sim.level.slams ?? []) {
    rect(ctx, at(s.at), y - 9, at(s.at + GAPE) - at(s.at), h - gap + 18, fade(C.gold, 0.13), 4);
    line(ctx, [at(s.at), y - 9, at(s.at), y + h - gap + 9], C.hazard, 3);
  }
  // Everybody boils over at the end, whether they press anything or not.
  { const ex = x + w, ey = y + (h - gap) / 2; ctx.fillStyle = fade(C.copper, 0.8); ctx.beginPath(); for (let i = 0; i < 16; i++) { const r = i % 2 ? 4 : 8, a = (i / 16) * Math.PI * 2; ctx.lineTo(ex + 12 + Math.cos(a) * r, ey + Math.sin(a) * r); } ctx.fill(); }
  const chains = new Map<number, { x: number; y: number; p: number }[]>();
  for (let n = 0; n < rows; n++) {
    const s = sim.selves[n], ry = y + n * gap, live = s?.live;
    const tint = !s ? '#6b5a70' : live || opts.mode === 'replay' ? C.copper : C.mint;
    letter(ctx, String(n + 1), x - 16, ry - 4, { size: 8, align: 'center', color: tint });
    if (!s) { ctx.setLineDash([1, 7]); line(ctx, [x, ry, x + w, ry], tint, 2); ctx.setLineDash([]); continue; }
    const f = opts.forecast[n], due = Math.min(s.popAt, f?.at ?? s.track.end);
    const popped = s.popAt <= t, end = popped ? s.popAt : live ? Math.min(t, LOOP) : due;
    if (!live || opts.mode === 'replay') line(ctx, [x, ry, at(popped ? end : due), ry], fade(tint, 0.35), 3);
    if (Math.min(t, end) > 0) line(ctx, [x, ry, at(Math.min(t, end)), ry], tint, 4);
    if (popped) {
      const list = chains.get(s.chain) ?? []; list.push({ x: at(s.popAt), y: ry, p: s.power }); chains.set(s.chain, list);
    } else if (!live) disc(ctx, at(due), ry, 4, f && f.power > 1 ? heat(f.power)[1] : fade(C.mint, 0.8));
  }
  for (const list of chains.values()) {
    if (list.length > 1) for (let i = 1; i < list.length; i++) line(ctx, [list[i - 1].x, list[i - 1].y, list[i].x, list[i].y], heat(list[i].p)[1], 2);
    for (const m of list) { disc(ctx, m.x, m.y, 5.4 + m.p * 0.5, C.ink); disc(ctx, m.x, m.y, 3.6 + m.p * 0.5, heat(m.p)[1]); disc(ctx, m.x, m.y, 1.6, heat(m.p)[2]); }
  }
  // Playhead.
  const px = at(t), hot = clamp((t / LOOP - 0.7) / 0.3);
  line(ctx, [px, y - 8, px, y + h - gap + 8], hot > 0 && Math.sin(opts.time * 26) > 0 && opts.mode === 'run' ? C.hot : C.cream, 2.4);
  rect(ctx, px - 5, y - 15, 10, 8, C.cream, [3, 3, 5, 5]);
  return h;
}
