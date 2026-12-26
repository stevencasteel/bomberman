/** Bombs. */
import { blit, circ, deviceScale, ell, inked, mix, rr, sprite, strokeInk } from '../../../shared/art/brush.ts';
import { CONFIG as C, OWNER_COLORS, PALETTE as P } from '../config.ts';
import type { Bomb, Game } from '../game.ts';
import { clamp01, oval, rgb, TAU, type Ctx } from './draw.ts';
import { bloom } from './paint.ts';

/** Cached bomb body (cap, cord, shell, band) centered at (bx, by), scaled to radius R. */
export function drawBombShell(ctx: Ctx, bx: number, by: number, R: number, owner: string, heat: number) {
  const hq = Math.round(clamp01(heat) * 8) / 8;
  const spr = sprite(`shell-${owner}-${hq}`, deviceScale(ctx, 1.1), -19, -30, 38, 50, c => {
    rr(c, 2, -19, 8, 6, 2);
    inked(c, '#8b9aa0', 1.5);
    c.beginPath();
    c.moveTo(6, -18);
    c.quadraticCurveTo(8, -25, 13, -25);
    strokeInk(c, P.fuseCord, 2.4, 1.4);
    drawBombShellRaw(c, 0, 0, 15, owner, hq);
  });
  const k = R / 15;
  ctx.save();
  ctx.translate(bx, by);
  ctx.scale(k, k);
  blit(ctx, spr, 0, 0);
  ctx.restore();
}

/** Shell + owner band + rim light, centered at (bx, by). `heat` 0..1 turns the shell red-hot. */
function drawBombShellRaw(ctx: Ctx, bx: number, by: number, R: number, owner: string, heat: number) {
  const g = ctx.createRadialGradient(bx - R * 0.35, by - R * 0.4, 1, bx, by, R);
  g.addColorStop(0, mix('#7f99aa', '#ffd08a', heat));
  g.addColorStop(0.5, mix('#364b58', '#e0452e', heat));
  g.addColorStop(1, mix('#151f27', '#6e1410', heat));
  circ(ctx, bx, by, R);
  inked(ctx, g, 2);
  // Owner band wrapped around the shell (curves with the sphere).
  ctx.save();
  circ(ctx, bx, by, R);
  ctx.clip();
  const o = by - R * 0.02, th = R * 0.36, ry = R * 0.34;
  ctx.beginPath();
  ctx.ellipse(bx, o, R + 2, ry, 0, 0, Math.PI);
  ctx.ellipse(bx, o + th, R + 2, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fillStyle = owner;
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,13,18,0.8)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(bx, o + th * 0.35, R + 2, ry, 0, Math.PI * 0.62, Math.PI * 0.82);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Brushed-steel top: a broad pale sheen across the upper dome so the shell's shape reads even
  // where the floor is as dark as the iron.
  const sheen = ctx.createLinearGradient(bx, by - R, bx, by - R * 0.15);
  sheen.addColorStop(0, heat > 0.5 ? 'rgba(255,236,200,0.7)' : 'rgba(226,238,246,0.72)');
  sheen.addColorStop(1, 'rgba(226,238,246,0)');
  ell(ctx, bx - R * 0.08, by - R * 0.5, R * 0.8, R * 0.46);
  ctx.fillStyle = sheen;
  ctx.fill();
  ctx.restore();
  // Pale rim all round, just inside the ink, brightest along the lit upper edge.
  ctx.lineCap = 'round';
  circ(ctx, bx, by, R - 1.1);
  ctx.strokeStyle = heat > 0.5 ? 'rgba(255,214,170,0.8)' : 'rgba(196,214,226,0.9)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = heat > 0.5 ? '#ffe7b8' : '#e8f3fa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, by, R - 1.6, Math.PI * 0.95, Math.PI * 1.75);
  ctx.stroke();
  ctx.strokeStyle = `rgba(${rgb(owner)},0.9)`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(bx, by, R - 1.6, Math.PI * 0.08, Math.PI * 0.55);
  ctx.stroke();
  ell(ctx, bx - R * 0.38, by - R * 0.44, R * 0.24, R * 0.14, -0.7);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();
}

export function drawBomb(ctx: Ctx, game: Game, bomb: Bomb, bx: number, by: number) {
  const placement = Math.max(0, 1 - (game.time - (bomb.placedAt ?? -10)) / 0.14);
  const timed = Number.isFinite(bomb.fuse);
  const urgent = timed && (bomb.chained || bomb.fuse < 0.7);
  const total = bomb.initialFuse ?? C.bombFuse;
  const progress = timed ? clamp01(bomb.fuse / total) : 1;
  const owner = OWNER_COLORS[bomb.owner] ?? P.bossFurnace;
  const throb = urgent ? 1 + 0.09 * Math.abs(Math.sin(game.time * 24)) : 1 + 0.025 * Math.sin(game.time * 7 + bomb.id);
  const R = 15 * (1 - placement * 0.25) * throb;
  const heat = urgent ? 0.55 + 0.45 * Math.abs(Math.sin(game.time * 24)) : timed ? (1 - progress) * 0.28 : 0;
  const cy = by + 1;

  oval(ctx, bx, by + 15, 16, 5, P.shadow);
  if (urgent) bloom(ctx, bx, cy, 40, '#ff5a2a', 0.5);
  // Fuse ring: dark track + remaining time in the owner's color.
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(8,12,16,0.82)';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.arc(bx, cy, 21.5, 0, TAU);
  ctx.stroke();
  if (timed) {
    const hot = urgent && Math.sin(game.time * 30) > 0;
    ctx.strokeStyle = urgent ? (hot ? '#fff3b0' : '#ff5a3c') : owner;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.arc(bx, cy, 21.5, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
    ctx.stroke();
    // Tick at the leading end of the arc.
    const a = -Math.PI / 2 + TAU * progress;
    circ(ctx, bx + Math.cos(a) * 21.5, cy + Math.sin(a) * 21.5, 2.6);
    ctx.fillStyle = urgent ? '#fff3b0' : '#ffffff';
    ctx.fill();
  } else {
    ctx.strokeStyle = P.remote;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4.2]);
    ctx.lineDashOffset = -game.time * 14;
    ctx.beginPath();
    ctx.arc(bx, cy, 21.5, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  drawBombShell(ctx, bx, cy, R, owner, heat);
  if (timed) {
    const flick = 0.75 + 0.35 * Math.abs(Math.sin(game.time * 53 + bomb.id));
    const sr = (urgent ? 4.6 : 3) * flick;
    const sx = bx + 13 * R / 15, sy = cy - 25 * R / 15;
    bloom(ctx, sx, sy, urgent ? 20 : 13, '#ffcf6a', urgent ? 0.9 : 0.6);
    ctx.strokeStyle = P.spark;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 4 + game.time * 9;
      ctx.moveTo(sx + Math.cos(a) * sr * 0.6, sy + Math.sin(a) * sr * 0.6);
      ctx.lineTo(sx + Math.cos(a) * sr * 1.9, sy + Math.sin(a) * sr * 1.9);
      ctx.moveTo(sx - Math.cos(a) * sr * 0.6, sy - Math.sin(a) * sr * 0.6);
      ctx.lineTo(sx - Math.cos(a) * sr * 1.9, sy - Math.sin(a) * sr * 1.9);
    }
    ctx.stroke();
    circ(ctx, sx, sy, sr);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  if (bomb.remote) {
    ctx.beginPath();
    ctx.moveTo(bx - 3, cy - R + 2);
    ctx.lineTo(bx - 3, cy - R - 10);
    strokeInk(ctx, '#9fb2b8', 2, 1.2);
    const on = Math.sin(game.time * 6) > 0;
    circ(ctx, bx - 3, cy - R - 12, 3.4);
    inked(ctx, on ? P.remote : '#2f6150', 1.2);
    if (on) bloom(ctx, bx - 3, cy - R - 12, 12, P.remote, 0.6);
  }
}
