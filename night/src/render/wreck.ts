/**
 * The King's death set piece: after the final burst a scorched wreck stays slumped where he fell,
 * recognizable machine parts fly in deterministic arcs, and the crown tumbles to the floor.
 */
import { blit, bossSprites, circ, deviceScale, ell, flat, INK, inked, mix, pts, rr, sprite, strokeInk } from '../../../shared/art/brush.ts';
import { drawCrown, drawPart, K, LAYER, type PartKind } from '../../../shared/art/king.ts';
import { PALETTE as P } from '../config.ts';
import type { Game } from '../game.ts';
import { ARENA_H, ARENA_W, clamp01, lerp, oval, T, type Ctx } from './draw.ts';
import { BODY_BURST, BOSS_SCALE, CROWN_POP, FEET,  } from './king.ts';
import { puffSprite, bloom, smooth, WHITE } from './paint.ts';

/** Scorched, cracked husk: slumped barrel, one snapped smokestack, bent gauge, limp arm, torn stump. */
function drawWreckArmor(c: Ctx) {
  // Left smokestack, bent outward but whole.
  c.save();
  c.translate(-38, -30);
  c.rotate(-0.34);
  rr(c, -6.5, -46, 13, 46, 2); inked(c, K.iron, 2.5);
  rr(c, -9.5, -51, 19, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -4.5, -43, 3, 38, 1.5); flat(c, '#6b7680');
  rr(c, -6.5, -32, 13, 3, 0); flat(c, K.ironDark);
  c.restore();
  // Right smokestack snapped off: jagged stump with a dark bore.
  pts(c, [31, -24, 31, -50, 34, -55, 37, -50, 40, -58, 43, -51, 45, -54, 45, -24]);
  inked(c, K.iron, 2.5);
  rr(c, 33, -48, 3, 22, 1.5); flat(c, '#6b7680');
  ell(c, 38, -51.5, 5.5, 2.2); flat(c, '#0d0a0b');
  // Splayed, buckled feet.
  for (const [fx, fy, a] of [[-31, 31, 0.2], [31, 32, -0.12]] as const) {
    c.save();
    c.translate(fx, fy);
    c.rotate(a);
    rr(c, -17, -6, 34, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
    rr(c, -14, -4, 28, 3, 1.5); flat(c, '#5c656e');
    c.restore();
  }
  // Left arm slumped: piston drooping out, clamp fist resting on the floor.
  c.save();
  c.translate(-47, -10);
  c.rotate(0.55);
  rr(c, -6.5, -4, 13, 30, 3); inked(c, K.iron, 2.5);
  rr(c, -2.5, -2, 5, 25, 2); flat(c, '#7f8a92');
  c.restore();
  rr(c, -79, 17, 27, 18, 7); inked(c, K.copperDark, 2.5);
  rr(c, -76, 19, 9, 5, 2.5); flat(c, '#8a4a30');
  pts(c, [-77, 32, -72, 41, -67, 32]); inked(c, K.ironDark, 2);
  pts(c, [-64, 32, -59, 41, -54, 32]); inked(c, K.ironDark, 2);
  // Right arm torn away at the shoulder: stump with frayed cables.
  rr(c, 40, -24, 15, 13, 3); inked(c, K.ironDark, 2.2);
  for (const [x1, y1, x2, y2, col] of [[54, -20, 63, -12, '#c4322a'], [54, -16, 66, -18, K.copperLight], [52, -13, 59, -4, '#7d8a95']] as const) {
    c.beginPath();
    c.moveTo(x1, y1);
    c.quadraticCurveTo((x1 + x2) / 2 + 2, y1 - 2, x2, y2);
    strokeInk(c, col, 2, 1.2);
  }
  // Slumped, scorched boiler barrel (shorter and wider than the living hull).
  const g = c.createLinearGradient(0, -46, 0, 32);
  g.addColorStop(0, '#93553a');
  g.addColorStop(0.35, '#6a3828');
  g.addColorStop(1, '#2e1714');
  rr(c, -46, -46, 92, 78, [28, 30, 18, 18]);
  inked(c, g, 2.5);
  rr(c, -41, -36, 5, 50, 2.5); flat(c, 'rgba(255,214,180,0.16)');
  // Dents and soot.
  for (const [dx, dy, rx, ry] of [[-22, -34, 9, 4], [26, 4, 8, 5], [-30, 8, 7, 4]] as const) {
    ell(c, dx, dy, rx, ry, -0.3); flat(c, 'rgba(20,8,6,0.35)');
    c.beginPath(); c.ellipse(dx, dy - 1, rx, ry, -0.3, Math.PI * 1.1, Math.PI * 1.8);
    c.strokeStyle = 'rgba(255,200,160,0.22)'; c.lineWidth = 1.2; c.stroke();
  }
  // Torn hole in the upper hull (glows from inside, live).
  pts(c, [12, -40, 24, -45, 34, -37, 30, -28, 36, -21, 21, -18, 15, -27]);
  inked(c, '#120a0b', 1.6);
  // Riveted skirt band, a few rivets popped.
  rr(c, -46, 21, 92, 7, 2); inked(c, K.iron, 1.6);
  for (let i = 0; i < 9; i++) if (i !== 2 && i !== 6) { circ(c, -36 + i * 9, 24.5, 1.4); flat(c, '#6b7680'); }
  // Brow plate sagging to one side, dead eye sockets.
  c.save();
  c.translate(0, -28);
  c.rotate(-0.1);
  pts(c, [-32, -10, -7, -10, 0, -16, 7, -10, 32, -10, 32, 8, 7, 14, -7, 14, -32, 8]);
  inked(c, K.face, 2.2);
  pts(c, [-28, -6, -8, 2, -8, 9, -28, 3]); flat(c, '#0b0809');
  pts(c, [28, -6, 8, 2, 8, 9, 28, 3]); flat(c, '#0b0809');
  c.beginPath(); c.moveTo(-4, -12); c.lineTo(2, -2); c.lineTo(-1, 6); c.lineTo(4, 13);
  c.strokeStyle = '#05050a'; c.lineWidth = 1.6; c.stroke();
  c.restore();
  // Furnace mouth gone cold: bent grate, broken fangs.
  rr(c, -30, -8, 60, 29, 10);
  inked(c, '#140c0d', 2.2);
  for (let i = 0; i < 6; i++) {
    c.save();
    c.translate(-22 + i * 9, 6);
    c.rotate(i === 2 ? 0.35 : i === 4 ? -0.25 : 0);
    rr(c, -1.6, -14, 3.2, 28, 1.2); flat(c, '#2a1a1a');
    c.restore();
  }
  const fang = '#8a5a40';
  for (const i of [0, 1, 3, 5]) {
    pts(c, [-28 + i * 11.2, -9, -22.4 + i * 11.2, i === 3 ? -4 : 1, -16.8 + i * 11.2, -9]);
    c.fillStyle = fang; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  for (const i of [1, 4]) {
    pts(c, [-22 + i * 11, 21, -17 + i * 11, 14, -12 + i * 11, 21]);
    c.fillStyle = fang; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  // Left shoulder: one spike left, and the pressure gauge dented with its needle bent past the stop.
  pts(c, [-52, -36, -64, -50, -61, -30]); inked(c, K.ironDark, 2);
  c.save();
  c.translate(-49, -22);
  c.rotate(-0.4);
  ell(c, 0, 0, 15.5, 12.5); inked(c, K.iron, 2.5);
  ell(c, 0, 0, 11.6, 9.2); flat(c, '#cdbf9f');
  c.beginPath(); c.ellipse(0, 0, 8, 6.4, 0, -0.25, 0.8);
  c.strokeStyle = '#9a3a2a'; c.lineWidth = 2.6; c.lineCap = 'butt'; c.stroke();
  c.beginPath(); c.moveTo(-9, -5); c.lineTo(-2, -1); c.lineTo(-5, 6); c.moveTo(3, -8); c.lineTo(5, -2);
  c.strokeStyle = 'rgba(30,20,16,0.75)'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.moveTo(0, 0); c.lineTo(7, 4); c.lineTo(17, 13);
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = INK; c.lineWidth = 4.4; c.stroke();
  c.strokeStyle = '#d4483a'; c.lineWidth = 2.2; c.stroke();
  circ(c, 0, 0, 2.4); flat(c, K.face);
  c.restore();
  // Scorch: soot wash over the whole husk.
  c.globalCompositeOperation = 'source-atop';
  const s = c.createRadialGradient(4, -12, 8, 0, -10, 90);
  s.addColorStop(0, 'rgba(18,8,6,0.15)');
  s.addColorStop(1, 'rgba(18,8,6,0.55)');
  c.fillStyle = s;
  c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER);
  c.globalCompositeOperation = 'source-over';
}

const WRECK_CRACKS: readonly (readonly number[])[] = [
  [-36, -20, -30, -14, -33, -8, -27, -2],
  [20, -12, 27, -6, 24, 0, 31, 6],
  [-14, 22, -10, 16, -4, 18],
  [36, -32, 40, -26, 38, -20],
];

/** Live parts of the wreck in its local space: dim furnace embers, cooling cracks, stump sparks. */
function drawWreckEmbers(c: Ctx, t: number, d: number) {
  const cool = 1 - 0.45 * smooth(1.2, 3.2, d);
  const flick = (0.75 + 0.25 * Math.sin(t * 9.3) * Math.sin(t * 4.1 + 1)) * cool;
  c.save();
  rr(c, -27, -4, 54, 22, 8);
  c.clip();
  c.fillStyle = `rgba(255,86,24,${0.16 + 0.12 * flick})`;
  c.fillRect(-28, -6, 56, 26);
  for (let i = 0; i < 7; i++) {
    const ex = -20 + i * 6.7, ey = 14 - (i % 3) * 3;
    const a = 0.55 + 0.45 * Math.sin(t * (3 + i) + i * 2.1);
    circ(c, ex, ey, 1.4 + (i % 2) * 0.8);
    c.fillStyle = a > 0.5 ? '#ffb347' : '#ff5a1a';
    c.globalAlpha = (0.45 + 0.55 * a) * cool;
    c.fill();
  }
  c.restore();
  // The torn hole smoulders.
  pts(c, [14, -39, 24, -43, 32, -36, 29, -28, 34, -22, 21, -20, 16, -27]);
  c.fillStyle = `rgba(255,96,30,${0.22 * flick})`;
  c.fill();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const p of WRECK_CRACKS) {
    c.beginPath();
    c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.strokeStyle = '#1e0804';
    c.lineWidth = 3.2;
    c.stroke();
    c.strokeStyle = mix('#9a2a10', '#ff7a2a', flick);
    c.lineWidth = 1.7;
    c.stroke();
  }
  // Firelight catching the top of the hull.
  c.beginPath();
  c.moveTo(-42, -20);
  c.quadraticCurveTo(-42, -43, -18, -43);
  c.lineTo(10, -43);
  c.strokeStyle = `rgba(255,170,90,${0.55 * cool + 0.2 * flick})`;
  c.lineWidth = 2;
  c.stroke();
  bloom(c, 0, 8, 30, '#ff6a2a', 0.2 * flick);
  // Sparks spitting from the torn shoulder.
  const sp = (t * 2.3) % 1;
  if (sp < 0.2) {
    const u = sp / 0.2;
    c.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = -0.9 + i * 0.45;
      c.moveTo(58 + Math.cos(a) * (3 + u * 8), -16 + Math.sin(a) * (3 + u * 8));
      c.lineTo(58 + Math.cos(a) * (7 + u * 14), -16 + Math.sin(a) * (7 + u * 14));
    }
    c.strokeStyle = `rgba(255,236,170,${1 - u})`;
    c.lineWidth = 1.6;
    c.stroke();
  }
}

export function drawBossWreck(ctx: Ctx, game: Game, bx: number, by: number, d: number) {
  const t = game.time;
  // The swollen hull collapses into the husk, then settles with a small bounce.
  const k = smooth(BODY_BURST, BODY_BURST + 0.16, d);
  const s0 = BODY_BURST + 0.16;
  const settle = d > s0 && d < s0 + 0.18 ? Math.sin((d - s0) / 0.18 * Math.PI) : 0;
  const sx = BOSS_SCALE * lerp(1.24, 1, k) * (1 + 0.04 * settle);
  const sy = BOSS_SCALE * lerp(1.2, 1, k) * (1 - 0.06 * settle);
  const jolt = (1 - k) * 5;
  const x = bx + Math.sin(d * 97) * jolt, y = by + Math.cos(d * 83) * jolt * 0.6;
  oval(ctx, bx, by + FEET + 3, 70 * sx / BOSS_SCALE, 16, P.shadow);
  const scale = deviceScale(ctx, sx);
  const husk = sprite('boss-wreck', scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, drawWreckArmor, bossSprites, 24);
  ctx.save();
  ctx.translate(x, y + FEET);
  ctx.rotate(-0.05);
  ctx.scale(sx, sy);
  ctx.translate(0, -FEET);
  blit(ctx, husk, 0, 0);
  drawWreckEmbers(ctx, t, d);
  ctx.restore();
  // Thin dark smoke curling out of the snapped stack.
  const alpha = ctx.globalAlpha;
  const sxp = x + 38 * sx, syp = y + FEET + (-56 - FEET) * sy;
  for (let i = 0; i < 4; i++) {
    const u = (t * 0.55 + i / 4) % 1;
    ctx.globalAlpha = alpha * (1 - u) * 0.5 * smooth(BODY_BURST, BODY_BURST + 0.3, d);
    const r = 5 + u * 12;
    ctx.drawImage(puffSprite('#3e3638'), sxp + Math.sin(u * 5 + i) * 5 + u * 10 - r * 1.4, syp - u * 46 - r * 1.4, r * 2.8, r * 2.8);
  }
  ctx.globalAlpha = alpha;
  // The final burst's flash over the collapse.
  const f = (d - BODY_BURST) / 0.3;
  if (f < 1) bloom(ctx, bx, by - 10, 110 * (1 + f), '#ffb347', 0.85 * (1 - f) * (1 - f));
}

const WRECK_PARTS: readonly (readonly [PartKind, number, number, number, number, number, number, number])[] = [
  ['stack', 40, 140, 160, -30, 250, 7, 1],
  ['wheel', 56, 75, 220, 50, 290, 15, 1],
  ['gauge', -50, 70, -220, 60, 270, -9, 1],
  ['plate', -24, 60, -150, 120, 240, 7, 1],
  ['plate', 22, 50, 130, 140, 210, -8, 0.85],
  ['fist', 58, 40, 250, 100, 190, 11, 1],
  ['spike', -64, 80, -270, -40, 310, 13, 1],
  ['pipe', -34, 110, -120, -80, 320, -10, 1],
  ['plate', 4, 90, 30, -120, 340, 9, 0.8],
  ['bolt', -10, 60, -60, 160, 250, 20, 1],
  ['bolt', 14, 70, 90, 170, 230, -20, 1],
  ['bolt', 30, 80, 200, -90, 270, 20, 1],
  ['bolt', -30, 50, -190, 140, 220, -20, 1],
];
const GRAVITY = 1400;
type Toss = { at: number; vx: number; vy: number; vz: number; spin: number };

/** Ground position, height and spin at time d of something thrown by `tosses` (each ends with one bounce). */
function tossState(d: number, x: number, y: number, z: number, rot: number, tosses: readonly Toss[]) {
  for (const s of tosses) {
    if (d < s.at) break;
    let vx = s.vx, vy = s.vy, vz = s.vz, spin = s.spin, t0 = s.at;
    for (let hop = 0; hop < 2; hop++) {
      const impact = Math.sqrt(vz * vz + 2 * GRAVITY * z);
      const dur = (vz + impact) / GRAVITY;
      const u = Math.min(d - t0, dur);
      x += vx * u; y += vy * u; rot += spin * u;
      if (u < dur) return { x, y, z: z + vz * u - 0.5 * GRAVITY * u * u, rot, air: true };
      z = 0; t0 += dur;
      vz = impact * 0.22; vx *= 0.35; vy *= 0.35; spin *= 0.3;
    }
  }
  return { x, y, z, rot, air: false };
}

/** Crown, parts and glints of the death sequence, drawn above the actors. */
export function drawBossDeathOverlays(ctx: Ctx, game: Game, bx: number, by: number) {
  const d = Math.max(0, game.clearAge);
  const t = game.time;
  const side = bx > ARENA_W / 2 + 1 ? -1 : 1;
  const ground = by + FEET;
  const minX = T + 14, maxX = ARENA_W - T - 14, minY = T + 12, maxY = ARENA_H - T - 14;
  const scale = deviceScale(ctx, 1.1);
  if (d >= BODY_BURST) {
    for (let i = 0; i < WRECK_PARTS.length; i++) {
      const [kind, px, pz, vx, vy, vz, spin, s] = WRECK_PARTS[i];
      const st = tossState(d, bx + px * side, ground, pz, i * 0.9, [{ at: BODY_BURST, vx: vx * side, vy, vz, spin: spin * side }]);
      const gx = Math.max(minX, Math.min(maxX, st.x)), gy = Math.max(minY, Math.min(maxY, st.y));
      const lift = Math.min(st.z, 180) / 180;
      oval(ctx, gx, gy + 3, (kind === 'bolt' ? 5 : 12) * s * (1 - lift * 0.5), 3.4 * (1 - lift * 0.4), P.shadow);
      const hot = 1 - clamp01((d - BODY_BURST) / 0.5);
      if (hot > 0) bloom(ctx, gx, gy - st.z - 4, 16 * s, '#ff8a3a', 0.55 * hot);
      ctx.save();
      ctx.translate(gx, gy - st.z - (kind === 'bolt' ? 3 : 7) * s);
      ctx.rotate(st.rot);
      ctx.scale(s, s);
      blit(ctx, sprite(`part-${kind}`, scale, -24, -24, 48, 48, c => drawPart(c, kind)), 0, 0);
      ctx.restore();
    }
  }
  // The crown: knocked off at the first burst, lands beside the King, hops again at the final blast.
  if (d >= CROWN_POP) {
    const head = (FEET + 62) * BOSS_SCALE;
    const tosses: Toss[] = [
      { at: CROWN_POP, vx: 120 * side, vy: 45, vz: 240, spin: 9.6 * side },
      { at: BODY_BURST, vx: 80 * side, vy: 24, vz: 230, spin: -15 * side },
    ];
    const rest = tossState(99, 0, 0, head, 0, tosses).rot;
    const st = tossState(d, bx, ground, head, -0.42 * side - rest, tosses);
    const gx = Math.max(minX, Math.min(maxX, st.x)), gy = Math.max(minY, Math.min(maxY, st.y));
    const lying = clamp01(1 - st.z / 40);
    oval(ctx, gx, gy + 2, 32 * (0.6 + 0.4 * lying), 7 * (0.6 + 0.4 * lying), P.shadow);
    bloom(ctx, gx, gy - st.z - 12, 44, K.goldLight, 0.3 + 0.15 * Math.sin(t * 5));
    ctx.save();
    ctx.translate(gx, gy - st.z - 12);
    ctx.rotate(st.rot);
    ctx.scale(1.08, 1.08 * (1 - 0.18 * lying));
    // The same dented crown he wore through phase 3.
    blit(ctx, sprite('crown-dented', deviceScale(ctx, 1.2), -40, -34, 80, 46, c => drawCrown(c, 0, 0, 0, true)), 0, 0);
    ctx.restore();
    // Glints dancing over the gold.
    const spots = [[-34, -18], [-10, -26], [16, -21], [33, -11], [0, 1]] as const;
    for (let i = 0; i < 2; i++) {
      const g = (t * 1.3 + i * 0.5) % 1;
      if (g > 0.3) continue;
      const u = g / 0.3;
      const [sx0, sy0] = spots[(Math.floor(t * 1.3 + i * 0.5) * 3 + i) % spots.length];
      const c = Math.cos(st.rot), s = Math.sin(st.rot);
      const gxp = gx + (sx0 * c - sy0 * s) * 1.08, gyp = gy - st.z - 12 + (sx0 * s + sy0 * c) * 1.08 * (1 - 0.18 * lying);
      drawGlint(ctx, gxp, gyp, 9 * Math.sin(u * Math.PI), t);
    }
  }
}

/** Four-point star sparkle. */
function drawGlint(ctx: Ctx, x: number, y: number, r: number, t: number) {
  if (r < 0.5) return;
  bloom(ctx, x, y, r * 2.2, '#fff3c0', 0.6);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 0.8);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - 0.22) * r * 0.28, Math.sin(a - 0.22) * r * 0.28);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(a + 0.22) * r * 0.28, Math.sin(a + 0.22) * r * 0.28);
  }
  ctx.closePath();
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.restore();
}
