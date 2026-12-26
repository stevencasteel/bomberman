/** Everyone and everything in the rooms. All drawn from their feet at (0, 0), facing whichever way they last went. */
import { C, disc, ease, fade, hash, mix, oval, rect, type Ctx } from '../../../shared/art/ink.ts';
export { drawKettle, drawLid, type KettlePose } from '../../../shared/art/kettle.ts';

export function drawKeg(ctx: Ctx, time: number, primed: number) {
  const j = primed > 0 ? Math.sin(time * 80) * 2 : 0;
  ctx.save(); ctx.translate(j, 0);
  const barrel = (g: number) => { ctx.beginPath(); ctx.moveTo(-12 - g, 0 + g); ctx.quadraticCurveTo(-19 - g, -16, -12 - g, -32 - g); ctx.lineTo(12 + g, -32 - g); ctx.quadraticCurveTo(19 + g, -16, 12 + g, 0 + g); ctx.closePath(); };
  ctx.fillStyle = C.ink; barrel(2.8); ctx.fill();
  ctx.save(); barrel(0); ctx.clip();
  ctx.fillStyle = primed > 0 ? '#ffb27a' : '#c8413b'; ctx.fillRect(-24, -40, 48, 44);
  rect(ctx, -11, -40, 7, 44, '#ff7a63'); rect(ctx, 8, -40, 16, 44, '#8b2435');
  for (const y of [-27, -8]) { rect(ctx, -24, y, 48, 5.4, C.ink); rect(ctx, -24, y + 1, 48, 3, C.goldDark); }
  ctx.restore();
  oval(ctx, 0, -32.5, 11.4, 3.8, '#5e1a2c');
  disc(ctx, 0, -15, 7.4, C.cream);
  ctx.fillStyle = '#c8413b'; ctx.beginPath(); ctx.moveTo(0, -21.5); ctx.quadraticCurveTo(6.4, -14.5, 3.4, -10.6); ctx.quadraticCurveTo(0, -8.4, -3.4, -10.6); ctx.quadraticCurveTo(-6.2, -14.5, 0, -21.5); ctx.fill();
  ctx.restore();
}

const LATCH = [C.gold, C.mint, C.roseLight];
export const latchTint = (id: number) => LATCH[id % 3];

export function drawPlate(ctx: Ctx, x: number, y: number, id: number, down: boolean) {
  const tint = latchTint(id), d = down ? 3 : 0;
  rect(ctx, x + 5, y + 7, 38, 36, C.ink, 9);
  rect(ctx, x + 8, y + 10, 32, 30, mix(tint, C.ink, 0.62), 7);
  rect(ctx, x + 9, y + 9 + d, 30, 27, down ? tint : mix(tint, C.ink, 0.28), 6);
  // A little boot print: stand here.
  ctx.save(); ctx.translate(x + 24, y + 22 + d); ctx.globalAlpha *= 0.75;
  for (const k of [-1, 1]) { oval(ctx, k * 5, -1.5, 3, 4.6, C.ink); oval(ctx, k * 5, 6, 2.2, 1.9, C.ink); }
  ctx.restore();
}

/** `shut` 1 = closed, 0 = sunk into the floor. `along` true when the wall runs left to right. */
export function drawGate(ctx: Ctx, x: number, y: number, id: number, shut: number, along: boolean) {
  const tint = latchTint(id), n = 4;
  rect(ctx, x + 1, y + 18, 46, 14, C.ink, 5);
  for (let i = 0; i < n; i++) {
    const px = along ? x + 7.5 + i * 11 : x + 7.5 + i * 11, h = 6 + 30 * shut;
    rect(ctx, px - 4.6, y + 30 - h, 9.2, h, C.ink, [4.6, 4.6, 2, 2]);
    rect(ctx, px - 2.4, y + 32 - h, 4.8, h - 4, mix(tint, C.ink, 0.12), [2.4, 2.4, 1, 1]);
    rect(ctx, px - 2.4, y + 32 - h, 1.8, h - 4, '#ffffff77', 1);
  }
  if (shut > 0.5) { rect(ctx, x + 1, y + 6, 46, 9, C.ink, 4.5); rect(ctx, x + 3.4, y + 8, 41.2, 4.6, tint, 2.3); }
}

/** Poses used by the ending and the cover. */
export function cup(ctx: Ctx, time: number, seed = 0) {
  rect(ctx, -9, -13, 18, 14, C.ink, [3, 3, 8, 8]); rect(ctx, -6.6, -10.6, 13.2, 9.4, C.cream, [2, 2, 6, 6]);
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(10, -6.5, 4, -1.4, 1.4); ctx.stroke();
  oval(ctx, 0, -10.8, 6.2, 1.8, '#a5562c');
  for (let i = 0; i < 2; i++) { const u = (time * 0.4 + i * 0.5 + hash(seed)) % 1; disc(ctx, Math.sin(u * 6 + i) * 2.5, -14 - u * 14, 1.5 + u * 2.6, fade(C.steam, (1 - ease(u)) * 0.6)); }
}
