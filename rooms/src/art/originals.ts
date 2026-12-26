/**
 * The first game's cast and sets, posed for a room whose clock can run backwards. The parts themselves are in
 * shared/art, where the night shift draws from them too.
 */
import { C as INKS, T, TAU, clamp, disc as dot, fade, glow, hash, type Ctx } from '../../../shared/art/ink.ts';
import { INK, blit, bossSprites, box, circ, deviceScale, disc, ell, inked, mix, rr, sprite } from '../../../shared/art/brush.ts';
import { MINION_COLORS, MINION_DARK, MINION_FEET, drawImpSpring, drawPistonImpBody, drawValveImpBody, drawValveWheel } from '../../../shared/art/imps.ts';
import { CORE, KB, LAYER, SNAP, bossCanvas, drawBossArmor, drawBossEmissive, drawBossWheel, type BossLook } from '../../../shared/art/king.ts';
import { paintCrate, paintOreBin } from '../../../shared/art/blocks.ts';
import { letter } from '../../../shared/art/letters.ts';

export type Metal = { pillarTop: string; pillarLight: string; pillarFace: string; pillarDark: string; pillarTrim: string };
export function paintMachine(g: Ctx, x: number, y: number, pal: Metal) {
  const px = x * T, py = y * T;
  const v = hash(x, y, 31);
  // Silhouette outline, face, top.
  box(g, px + 1, py + 1, 46, 47, '#06090c', 8);
  box(g, px + 2, py + 29, 44, 17, pal.pillarFace, [0, 0, 6, 6]);
  box(g, px + 2, py + 42, 44, 4, pal.pillarDark, [0, 0, 6, 6]);
  box(g, px + 2, py + 2, 44, 30, pal.pillarTop, 6);
  box(g, px + 4, py + 3, 40, 3, pal.pillarLight, 2);
  box(g, px + 2, py + 30, 44, 1.5, pal.pillarDark);
  // Recessed inspection panel or gauge on top.
  if (v < 0.28) {
    disc(g, px + 24, py + 17, 9, pal.pillarDark);
    disc(g, px + 24, py + 17, 7.5, '#d9d2bf');
    g.strokeStyle = '#2a3236'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(px + 24, py + 17); g.lineTo(px + 24 + Math.cos(-0.6 - v * 6) * 6, py + 17 + Math.sin(-0.6 - v * 6) * 6); g.stroke();
  } else {
    g.strokeStyle = pal.pillarDark; g.globalAlpha = 0.7; g.lineWidth = 1.5;
    g.strokeRect(px + 10.5, py + 10.5, 27, 14);
    g.globalAlpha = 1;
    box(g, px + 12, py + 12, 24, 2, pal.pillarLight, 1);
  }
  for (const [rx, ry] of [[7, 8], [41, 8], [7, 26], [41, 26]]) {
    disc(g, px + rx, py + ry + 0.8, 2.1, pal.pillarDark);
    disc(g, px + rx, py + ry, 1.7, pal.pillarTrim);
  }
  if (v > 0.72) {
    box(g, px + 9, py + 34, 30, 7, '#14202a', 2);
    box(g, px + 10, py + 35, 28, 5, '#7c6a42', 1.5);
    box(g, px + 10, py + 35, 28, 1.2, '#b09a64');
    for (const rx of [13, 35]) disc(g, px + rx, py + 37.5, 1.1, '#3a3222');
  }
  else for (let n = 0; n < 4; n++) box(g, px + 9 + n * 8, py + 34, 4, 8, pal.pillarDark, 1);
}

// --- Posing them for the rooms ------------------------------------------------------------------

type ImpPose = { time: number; id: number; asleep: boolean; dir: number; armor: number; flinch: number };
const HATCH = [[0, -2.4], [2.4, 0.4], [0, 2.4], [-2.4, 0.4]];

/** Drawn from between its feet. Sleepers are valve-imps; anything on a beat is a piston-imp. */
export function drawImp(ctx: Ctx, p: ImpPose) {
  const v = p.asleep ? 0 : 1, t = p.time + p.id * 1.7, scale = deviceScale(ctx, 1.1), body = MINION_COLORS[v], dark = MINION_DARK[v];
  ctx.save();
  if (p.flinch > 0) ctx.translate(Math.sin(p.flinch * 40) * p.flinch * 5, 0);
  if (v === 0) {
    const breath = Math.sin(t * 1.9), feet = sprite('imp-foot', scale, -6, -5, 12, 10, c => { rr(c, -4, -3, 8, 6, [2, 2, 3, 3]); inked(c, MINION_FEET[0], 1.6); });
    blit(ctx, feet, -8, -2); blit(ctx, feet, 8, -2);
    ctx.translate(0, -1.5); ctx.scale(1 - breath * 0.018, 1 + breath * 0.04);
    blit(ctx, sprite('imp-valve', scale, -24, -36, 48, 40, c => drawValveImpBody(c, body, dark)), 0, 0);
    // Fast asleep.
    circ(ctx, 0, -14, 7.8); ctx.fillStyle = mix(body, dark, 0.2); ctx.fill(); ell(ctx, -2.5, -18, 3, 1.5, -0.4); ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, -17, 7.4, 0.35, Math.PI - 0.35); ctx.moveTo(-3.6, -9.2); ctx.lineTo(-4.6, -7.4); ctx.moveTo(3.6, -9.2); ctx.lineTo(4.6, -7.4); ctx.stroke();
    if (p.armor > 1) drawHat(ctx, 0, -20.5, 19, p.armor);
    else { ctx.translate(0, -33); ctx.rotate(breath * 0.35); blit(ctx, sprite('valve-wheel', scale, -9, -9, 18, 18, c => drawValveWheel(c, 0, 0, 5.4)), 0, 0); }
  } else {
    const hop = Math.abs(Math.sin(t * 7)), len = 7 + hop * 8, [lx, ly] = HATCH[p.dir] ?? HATCH[2];
    drawImpSpring(ctx, 0, -2, len);
    ctx.translate(0, -3 - len); ctx.scale(1 + (1 - hop) * 0.08, 1 - (1 - hop) * 0.04);
    blit(ctx, sprite('imp-piston', scale, -20, -48, 40, 54, c => drawPistonImpBody(c, body, dark)), 0, 0);
    if (p.dir === 0) { circ(ctx, 0, -19, 6.6); ctx.fillStyle = mix(body, dark, 0.45); ctx.fill(); }
    else { circ(ctx, lx, -19 + ly, 3.3); ctx.fillStyle = '#0c1806'; ctx.fill(); circ(ctx, lx - 1.2, -20.3 + ly, 1.1); ctx.fillStyle = '#ffffff'; ctx.fill(); }
    if (p.armor > 1) drawHat(ctx, 0, -28, 14, p.armor);
    else for (const s of [-1, 1]) for (let k = 0; k < 2; k++) { const u = (t * 1.6 + k * 0.5 + (s > 0 ? 0.25 : 0)) % 1; dot(ctx, s * (6.5 + u * 4), -46 - u * 12, 2 + u * 4, fade('#cbb8c4', (1 - u) * 0.4)); }
  }
  ctx.restore();
  if (p.asleep && p.armor < 2) for (let i = 0; i < 2; i++) {
    const u = (t * 0.32 + i * 0.5) % 1;
    letter(ctx, 'z', 15 + u * 9, -32 - u * 16, { size: 5 + u * 4, color: '#ffa8e8', alpha: Math.sin(u * Math.PI) * 0.9, weight: 1.6 });
  }
}

/** The number says it all: how strong a blast has to be. */
function drawHat(ctx: Ctx, x: number, y: number, w: number, armor: number) {
  ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(x, y, w + 3, 23, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
  box(ctx, x - w - 6, y - 3, w * 2 + 12, 9, INK, 4.5);
  ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, w, 20, 0, Math.PI, TAU); ctx.closePath(); ctx.clip();
  box(ctx, x - 40, y - 40, 80, 50, INKS.iron);
  for (const [dx, dy, rx, ry, tone] of [[8, 4, w, 26, INKS.ironDark], [-2, 2, w - 1, 25, INKS.iron], [-w * 0.5, -12, 4, 5, INKS.ironLight]] as const) { ell(ctx, x + dx, y + dy, rx, ry, 0); ctx.fillStyle = tone; ctx.fill(); }
  ctx.restore();
  box(ctx, x - w - 3.4, y - 0.6, w * 2 + 6.8, 4.4, INKS.ironLight, 2.2);
  for (const k of [-1, 1]) disc(ctx, x + k * (w - 1), y + 1.6, 1.3, INKS.ironDark);
  letter(ctx, String(armor), x, y - 15.5, { size: 13, weight: 3.4, align: 'center', color: INK });
}

export function drawCrate(ctx: Ctx, x: number, y: number, furnace: boolean) {
  const v = hash(Math.round(x), Math.round(y), 77);
  blit(ctx, sprite(furnace ? `ore-${v < 0.5 ? 0 : 1}` : 'crate', deviceScale(ctx), 0, 0, 48, 50, c => (furnace ? paintOreBin(c, 0, 0, v, hash) : paintCrate(c, 0, 0))), x, y - 2);
}

type KingPose = { time: number; armor: number; /** 0, 1, 2: how much of him is already broken. */ stage: number; flinch: number; /** 0 on the floor, 1 top of the jump. */ jump: number; /** 0 teeth clenched, 1 wide open. */ gape: number; lookX: number; lookY: number; dying: number };
const SIZE = 1.1, SOLE = 38;

/** His Majesty. Three cells wide, drawn from the middle of his feet. */
export function drawKing(ctx: Ctx, p: KingPose) {
  const t = p.time, phase = Math.min(3, p.stage + 1), lift = Math.round(p.jump * 3) / 3, jaw = Math.round(clamp(p.gape) * 4) / 4;
  const look: BossLook = {
    phase, t, stomp: 0, armLift: 0, eyes: 1, furnace: 1 + 0.6 * p.gape, cracks: phase >= 2 || p.dying > 0 ? 1 : 0, vents: phase === 3 ? 1 : phase === 2 ? 0.7 : 0,
    crown: true, lookX: Math.round(p.lookX * 2), dim: 0, flash: null, flashAlpha: 0, flare: 0, backlight: 0,
    // He throws both fists up to jump, and brings them down with him.
    pose: lift > 0 ? 'forge' : 'none', poseK: lift, dirX: 0, dirY: 1, bodyX: 0, bodyY: -3 * lift, jaw, squint: 0,
  };
  if (p.dying > 0) { const k = Math.floor(t / 0.045) % 3; look.flash = k === 0 ? '#fff4dc' : k === 1 ? '#ff7a1a' : null; look.flashAlpha = (k === 0 ? 0.8 : 0.5) * p.dying; }
  else if (p.flinch > 0.8) { look.flash = '#fff4dc'; look.flashAlpha = (p.flinch - 0.8) * 4; }
  const rattle = phase === 3 ? 1.2 : 0, shake = p.flinch * 6 + p.dying * 5;
  const ox = Math.sin(t * 71) * rattle + Math.sin(t * 57 + p.flinch * 44) * shake, oy = Math.cos(t * 63) * rattle * 0.6;
  const swell = 1 + p.dying * 0.14, breathe = 1 + Math.sin(t * 2.2) * 0.012, scale = deviceScale(ctx, SIZE);
  const armor = sprite(`king-${phase}-${lift}-${jaw}`, scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, c => {
    drawBossArmor(c, look);
    if (look.vents > 0) {
      // Heat creeping up the lower hull.
      c.globalCompositeOperation = 'source-atop';
      const g = c.createLinearGradient(0, 38, 0, -24); g.addColorStop(0, `rgba(255,70,30,${0.42 * look.vents})`); g.addColorStop(1, 'rgba(255,70,30,0)');
      c.fillStyle = g; c.fillRect(-66, -24, 132, 64); c.globalCompositeOperation = 'source-over';
    }
  }, bossSprites, 18);
  ctx.save();
  ctx.translate(ox, oy - p.jump * 34); ctx.scale(SIZE * swell, SIZE * swell * breathe); ctx.translate(0, -SOLE);
  // Smoke, before him so it never hides his face.
  for (const [sx, sy] of [[-38.5, -96], phase === 3 ? [38, -72] : [38, -106]]) for (let i = 0; i < 4; i++) {
    const u = (t * (0.5 + phase * 0.2) + i / 4 + (sx > 0 ? 0.13 : 0)) % 1;
    dot(ctx, sx + Math.sin(u * 5 + i) * 7, sy - u * 46, 5 + u * 13, fade(INKS.steam, (1 - u) * 0.36));
  }
  if (look.flash) {
    const layer = bossCanvas(scale), c = layer.ctx;
    blit(c, armor, 0, 0); drawBossWheel(c, look); drawBossEmissive(c, look, 1, p.dying);
    c.globalCompositeOperation = 'source-atop'; c.globalAlpha = clamp(look.flashAlpha); c.fillStyle = look.flash; c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    ctx.drawImage(layer.canvas, -LAYER / 2, -LAYER / 2, LAYER, LAYER);
  } else { blit(ctx, armor, 0, 0); drawBossWheel(ctx, look); drawBossEmissive(ctx, look, phase / 3 - 0.15, 0); }
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const eye = ['#ffc35a', '#ff9a2a', '#ff3a2a'][phase - 1];
  for (const k of [-18, 18]) glow(ctx, k + look.lookX, KB.eyeY + look.bodyY, 22, eye, 0.6);
  glow(ctx, 0, KB.mouthY + look.bodyY, 46 + jaw * 34, jaw > 0 ? '#ffc46a' : '#ff8a2a', 0.36 + jaw * 0.3);
  if (phase === 3) { glow(ctx, CORE.x, CORE.y + look.bodyY, 40, '#ff9a3a', 0.5); glow(ctx, SNAP.x, SNAP.y + look.bodyY, 24, '#ff8a2a', 0.5); }
  ctx.restore();
  // The number to beat, set in his crown where the ruby was.
  ctx.translate(phase === 3 ? -4 : 0, -61 + look.bodyY + (phase === 3 ? 2 : 0)); ctx.rotate(phase === 3 ? -0.22 : 0);
  disc(ctx, 0, 0, 14.5, INK); disc(ctx, 0, 0, 12, jaw > 0.4 ? '#ffe08a' : '#e0283a'); if (jaw <= 0.4) { ell(ctx, -4, -6, 4, 2.2, -0.5); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill(); }
  letter(ctx, String(p.armor), 0, -7, { size: 14, weight: 3.6, align: 'center', color: jaw > 0.4 ? INK : '#fff4dc' });
  ctx.restore();
}
