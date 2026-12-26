/**
 * Minions: one soot-gremlin family in two silhouettes and two hue families. Valve-imps are squat,
 * wide and hot magenta-pink with a spinning brass valve-wheel crest and stubby horns; piston-imps are
 * tall, narrow and acid lime with piston rings and twin exhaust pipes that puff smoke.
 */
import { blit, circ, deviceScale, inked, rr, sprite } from '../../../shared/art/brush.ts';
import { drawImpSpring, drawPistonImpBody, drawValveImpBody, drawValveWheel, MINION_COLORS, MINION_DARK, MINION_FEET } from '../../../shared/art/imps.ts';
import type { Minion } from '../ai.ts';
import { PALETTE as P } from '../config.ts';
import type { Game } from '../game.ts';
import { clamp01, oval, TAU, type Ctx } from './draw.ts';
import { puffSprite } from './paint.ts';

/** Per-variant eye height (body-local, origin at the body's bottom center) and cached sprite box. */
const MINION_LAYOUT = [
  { eyeY: -14, eyeR: 7.4, box: [-24, -36, 48, 40] },
  { eyeY: -19, eyeR: 6.2, box: [-20, -48, 40, 54] },
] as const;
/** Piston-imp spring: rest length under the canister and how far a hop stretches it. */
const SPRING = { rest: 7, stretch: 8 } as const;

export function drawMinion(ctx: Ctx, game: Game, m: Minion, mx: number, my: number) {
  const v = m.id % 2;
  const body = MINION_COLORS[v], dark = MINION_DARK[v], L = MINION_LAYOUT[v];
  if (m.dead) {
    const t = m.deathAge;
    if (t < 0.07) {
      // Squashed flat with a hot rim, then it pops.
      const k = t / 0.07;
      const w = v === 0 ? 34 : 26;
      rr(ctx, mx - w / 2 - k * 4, my - 6 + k * 8, w + k * 8, Math.max(3, (v === 0 ? 18 : 24) * (1 - k)), 6);
      inked(ctx, body, 2);
      return;
    }
    const u = (t - 0.07) / 0.35;
    ctx.save();
    ctx.globalAlpha = clamp01(1 - u);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + m.id;
      const d = u * (60 + (i % 3) * 22);
      const x = mx + Math.cos(a) * d, y = my + Math.sin(a) * d - Math.sin(u * Math.PI) * 14;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(u * 7 * (i % 2 ? 1 : -1));
      rr(ctx, -4, -3, 8, 6, 2);
      inked(ctx, i % 3 === 0 ? dark : body, 1.4);
      ctx.restore();
    }
    // Its crest spins off upward: the valve wheel, or an exhaust pipe.
    const wy = my - 20 - u * 46 + u * u * 40;
    ctx.save();
    ctx.translate(mx + u * 18, wy);
    ctx.rotate(u * 14);
    if (v === 0) drawValveWheel(ctx, 0, 0, 5);
    else { rr(ctx, -3, -7, 6, 14, 2); inked(ctx, '#4a525c', 1.4); }
    ctx.restore();
    ctx.restore();
    return;
  }
  const hop = Math.abs(Math.sin(game.time * (v === 0 ? 9 : 7) + m.id * 1.3));
  const bob = -hop * (v === 0 ? 4 : 5);
  const sq = 1 + (1 - hop) * (v === 0 ? 0.12 : 0.08);
  const step = Math.sin(game.time * 18 + m.id) * 2;
  const scale = deviceScale(ctx, 1.1);
  oval(ctx, mx, my + 12, (v === 0 ? 16 : 11) - hop * 3, 4.5, P.shadow);
  let baseY = my + 10 + bob * 0.6;
  if (v === 0) {
    // Stubby feet stay planted while the blob hops.
    const feet = sprite('minion-foot-0', scale, -5, -4, 10, 8, c => { rr(c, -4, -3, 8, 6, [2, 2, 3, 3]); inked(c, MINION_FEET[0], 1.6); });
    blit(ctx, feet, mx - 7, my + 10 + step * 0.4);
    blit(ctx, feet, mx + 7, my + 10 - step * 0.4);
  } else {
    // The canister bounces on one coiled spring over a round foot pad.
    const len = SPRING.rest + hop * SPRING.stretch;
    baseY = my + 9 - len;
    drawImpSpring(ctx, mx, my + 10, len);
  }
  // Body (cached), squashed around its base.
  ctx.save();
  ctx.translate(mx, baseY);
  ctx.scale(sq, 1 / Math.sqrt(sq));
  const [bx0, by0, bw, bh] = L.box;
  blit(ctx, sprite(`minion-${v}`, scale, bx0, by0, bw, bh, c => (v === 0 ? drawValveImpBody : drawPistonImpBody)(c, body, dark)), 0, 0);
  // One big eye that tracks the player.
  const dx = game.player.x - mx, dy = game.player.y - my, d = Math.max(1, Math.hypot(dx, dy));
  const ex = (dx / d) * 2.4, ey = L.eyeY + (dy / d) * 2.4;
  circ(ctx, ex, ey, 3.3);
  ctx.fillStyle = v === 0 ? '#1e0818' : '#0c1806';
  ctx.fill();
  circ(ctx, ex - 1.2, ey - 1.3, 1.1);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  if (v === 0) {
    // Spinning valve-wheel crest.
    ctx.translate(0, -33);
    ctx.rotate(game.time * 4 + m.id);
    blit(ctx, sprite('valve-wheel', scale, -8, -8, 16, 16, c => drawValveWheel(c, 0, 0, 5.4)), 0, 0);
  } else {
    // Exhaust puffs from both pipes.
    const alpha = ctx.globalAlpha;
    for (const [px, side] of [[-6.5, -1], [6.5, 1]] as const) {
      for (let k = 0; k < 2; k++) {
        const u = (game.time * 1.6 + k * 0.5 + m.id * 0.31 + (side > 0 ? 0.25 : 0)) % 1;
        const r = 2.5 + u * 5;
        ctx.globalAlpha = alpha * (1 - u) * 0.75;
        ctx.drawImage(puffSprite('#5e5257'), px + side * u * 4 - r * 1.4, -46 - u * 12 - r * 1.4, r * 2.8, r * 2.8);
      }
    }
    ctx.globalAlpha = alpha;
  }
  ctx.restore();
}
