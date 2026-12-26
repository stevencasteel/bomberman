/** Pickups. */
import { blit, circ, deviceScale, ell, flat, inked, rr, sprite, strokeInk } from '../../../shared/art/brush.ts';
import { drawKettle } from '../../../shared/art/kettle.ts';
import { PALETTE as P } from '../config.ts';
import type { Game, Pickup } from '../game.ts';
import { clamp01, lerp, oval, rgb, T, type Ctx } from './draw.ts';
import { bloom } from './paint.ts';

export const PICKUP_COLORS: Record<Pickup['kind'], string> = {
  bomb: '#7df2d0', fire: P.pickupFire, speed: P.pickupSpeed, heart: P.pickupHeart, remote: P.pickupRemote,
};

export function drawPickup(ctx: Ctx, game: Game, pickup: Pickup) {
  const age = game.time - (pickup.revealedAt ?? 0);
  const pop = age < 0.32 ? 1 + Math.sin(clamp01(age / 0.32) * Math.PI) * 0.28 : 1;
  const bob = Math.sin(game.time * 3.2 + pickup.col) * 1.8;
  const px = (pickup.col + 0.5) * T, cy = (pickup.row + 0.5) * T, py = cy - 2 + bob;
  const color = PICKUP_COLORS[pickup.kind];
  oval(ctx, px, cy + 17, 14 - bob * 0.5, 4.5, P.shadow);
  bloom(ctx, px, py, 34, color, 0.28);
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(pop, pop);
  // Badge: thick colored rim, dark well, bright icon.
  blit(ctx, sprite(`pickup-${pickup.kind}`, deviceScale(ctx), -21, -21, 42, 42, c => {
    rr(c, -18, -18, 36, 36, 9);
    inked(c, color, 2);
    rr(c, -13.5, -13.5, 27, 27, 6);
    flat(c, '#0e1a22');
    rr(c, -13.5, -13.5, 27, 12, [6, 6, 2, 2]);
    flat(c, `rgba(${rgb(color)},0.2)`);
    rr(c, -14, -16.5, 28, 2.6, 1.3);
    flat(c, 'rgba(255,255,255,0.55)');
    for (const [sx, sy] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
      circ(c, sx, sy, 1.4);
      flat(c, 'rgba(10,13,18,0.55)');
    }
    drawPickupIcon(c, pickup.kind, 0, 0.5, color, 0.95);
  }), 0, 0);
  // Glint sweep.
  const sweep = ((game.time + pickup.col * 0.37) % 2.4) / 0.5;
  if (sweep < 1) {
    ctx.save();
    rr(ctx, -18, -18, 36, 36, 9);
    ctx.clip();
    ctx.globalAlpha = 0.45 * Math.sin(sweep * Math.PI);
    ctx.fillStyle = '#ffffff';
    const sx = lerp(-34, 34, sweep);
    ctx.beginPath();
    ctx.moveTo(sx - 6, -20); ctx.lineTo(sx + 4, -20); ctx.lineTo(sx - 8, 20); ctx.lineTo(sx - 18, 20);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawPickupIcon(ctx: Ctx, kind: Pickup['kind'], px: number, py: number, color: string, scale: number) {
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (kind === 'bomb') {
    // Another you: a small mint kettle.
    ctx.translate(-1.5, 12); ctx.scale(0.62, 0.62);
    drawKettle(ctx, { face: 2, side: 1, walk: 0, moving: false, pressure: 0, time: 0, echo: true });
  } else if (kind === 'fire') {
    ctx.beginPath();
    ctx.moveTo(0, -12.5);
    ctx.quadraticCurveTo(4, -6, 8.5, -3);
    ctx.quadraticCurveTo(11, 4, 6, 9);
    ctx.quadraticCurveTo(0, 13, -6, 9);
    ctx.quadraticCurveTo(-11, 4, -8, -2);
    ctx.quadraticCurveTo(-6, 1, -4, 1);
    ctx.quadraticCurveTo(-6, -7, 0, -12.5);
    ctx.closePath();
    inked(ctx, color, 1.4);
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(5, 3, 3.5, 7);
    ctx.quadraticCurveTo(0, 10, -3.5, 7);
    ctx.quadraticCurveTo(-5, 3, 0, -2);
    flat(ctx, P.flameCore);
  } else if (kind === 'speed') {
    for (const off of [-5, 4]) {
      ctx.beginPath();
      ctx.moveTo(off - 4.5, -8.5);
      ctx.lineTo(off + 4, 0);
      ctx.lineTo(off - 4.5, 8.5);
      strokeInk(ctx, color, 4, 1.4);
    }
  } else if (kind === 'heart') {
    ctx.beginPath();
    ctx.moveTo(0, 10);
    ctx.bezierCurveTo(-15, -1, -8.5, -14, 0, -5.5);
    ctx.bezierCurveTo(8.5, -14, 15, -1, 0, 10);
    ctx.closePath();
    inked(ctx, color, 1.4);
    ell(ctx, -5, -4, 2.4, 1.7, -0.5); flat(ctx, '#ffffffbb');
  } else {
    // A steam whistle, mid-shriek.
    rr(ctx, -8, 5, 9, 6, 2); inked(ctx, color, 1.4);
    rr(ctx, -8, -9, 9, 12, 3.5); inked(ctx, color, 1.4);
    rr(ctx, -8, -2.5, 9, 2.6, 0); flat(ctx, '#112835');
    for (const [y0, y1] of [[-6, -9], [-2, -2], [2, 5]]) { ctx.beginPath(); ctx.moveTo(4.5, y0); ctx.lineTo(10, y1); strokeInk(ctx, '#ffffff', 2, 1.1); }
  }
  ctx.restore();
}
