/**
 * Rivals: A = the Welder (steel-silver hunched body, round welding helmet with an ember-orange visor
 * slit, gas tank on the back, leather apron), B = the Hood (violet cowl, twin horns, cloak). Neither
 * shares the Stoker's head.
 */
import { blit, circ, deviceScale, ell, flat, INK, inked, pen, pts, rr, sprite, strokeInk } from '../../../shared/art/brush.ts';
import { DIRECTIONS, PALETTE as P, type Direction } from '../config.ts';
import type { Game } from '../game.ts';
import { RIVAL, type Rival } from '../rivals.ts';
import { ARENA_H, clamp01, oval, rgb, T, TAU, type Ctx } from './draw.ts';
import { bloom, mirrored, solid } from './paint.ts';

const RIVAL_LOOK = {
  // The Welder: light steel body, gunmetal darks and ember-orange accents (value-separated from the
  // mid-value timber crates; the orange lives only in the visor, tank valve, straps and HP pips).
  // `flash` rims the reeling body; `hitShift`/`hitK` tint its parts (the Welder flashes white-hot so
  // its steel identity survives the hit, the Hood floods violet).
  1: { accent: '#ff8a3d', dark: '#4a5560', flash: '#ff7a2a', suit: '#c9d3dc', suitDark: '#4a5560', hitShift: '#fff4e6', hitK: 0.4 },
  2: { accent: '#ad7bff', dark: '#6b45c8', flash: '#8a3dff', suit: '#4a3383', suitDark: '#2f1f5a', hitShift: '#8a3dff', hitK: 0.62 },
} as const;
const WELDER = {
  steel: '#c9d3dc', steelLight: '#eef3f7', steelMid: '#97a4b0', gunmetal: '#4a5560', gunDark: '#2b323a',
  ember: '#ff8a3d', emberHot: '#ffd2a0', apron: '#2f2a2a', apronEdge: '#4a4140', visor: '#151a20',
} as const;
/** The Welder's glowing visor slit (body-local, origin at the tile center) for a facing. */
function welderSlit(facing: Direction) {
  if (facing === 'left' || facing === 'right') {
    const s = facing === 'left' ? -1 : 1;
    return { x: s * 13, y: -20, w: 5, h: 3.6 };
  }
  return { x: 0, y: -19.5, w: 17, h: 3.8 };
}
/** Tip of the Welder's torch (body-local), or null when the torch hand is out of view. */
function welderTorch(facing: Direction): [number, number] | null {
  if (facing === 'up') return null;
  if (facing === 'left' || facing === 'right') return [(facing === 'left' ? -1 : 1) * 21, -1];
  return [21, 6];
}

function drawWelder(ctx: Ctx, x: number, y: number, facing: Direction, stride: number, bob: number, t: number) {
  const W = WELDER;
  const hy = y + bob;
  const profile = facing === 'left' || facing === 'right';
  const back = facing === 'up';
  mirrored(ctx, x, facing === 'left', () => {
    const l = Math.max(0, stride) * 3, r = Math.max(0, -stride) * 3;
    // Gas tank strapped high on the back: peeks over the right shoulder from the front, dominates
    // the profile and back views (the hunched, round silhouette's signature bump).
    const tank = (tx: number, ty: number, tw: number, th: number) => {
      rr(ctx, tx, ty, tw, th, tw / 2); inked(ctx, W.gunmetal, 1.8);
      rr(ctx, tx + 2, ty + 3, 2.4, th - 7, 1.2); flat(ctx, W.steelMid);
      rr(ctx, tx, ty + th * 0.42, tw, 3, 0); flat(ctx, W.ember);
      rr(ctx, tx + tw / 2 - 3, ty - 3.5, 6, 4.5, 1.5); inked(ctx, W.ember, 1.4);
    };
    if (profile) tank(x - 21, hy - 30, 12, 26);
    else if (!back) tank(x + 6, hy - 32, 11, 18);
    // Boots.
    if (profile) {
      const sx = stride * 4;
      rr(ctx, x - 9 - sx, y + 5, 13, 9, [3, 5, 4, 3]); inked(ctx, '#1a1e24');
      rr(ctx, x - 5 + sx, y + 5 - Math.max(0, stride) * 2, 14, 9, [3, 5, 4, 3]); inked(ctx, W.gunDark);
      rr(ctx, x - 2 + sx, y + 6 - Math.max(0, stride) * 2, 8, 2, 1); flat(ctx, W.gunmetal);
    } else {
      rr(ctx, x - 13, y + 5 - l, 11, 9, [3, 3, 4, 4]); inked(ctx, W.gunDark);
      rr(ctx, x + 2, y + 5 - r, 11, 9, [3, 3, 4, 4]); inked(ctx, W.gunDark);
    }
    // Heavy gauntlets with ember cuffs.
    const glove = (gx: number, gy: number) => {
      circ(ctx, gx, gy, 5); inked(ctx, W.gunmetal, 1.8);
      rr(ctx, gx - 4.5, gy - 6.5, 9, 2.8, 1.2); flat(ctx, W.ember);
    };
    if (profile) glove(x - 8 - stride * 3, hy + 2);
    else if (back) { glove(x - 17, hy + 1 + stride * 2); glove(x + 17, hy + 1 - stride * 2); }
    else glove(x - 17, hy + 1 + stride * 2);
    // Rounded, hunched torso: a steel barrel wider at the shoulders.
    const tx = profile ? x + 1 : x;
    rr(ctx, tx - 15, hy - 13, 30, 21, [13, 13, 8, 8]); inked(ctx, W.steel);
    rr(ctx, tx + 5, hy - 11, 9, 17, [0, 11, 7, 0]); flat(ctx, W.steelMid);
    if (back) {
      // Back: ember harness straps (the tank itself rides over them, drawn after the helmet).
      rr(ctx, tx - 13, hy - 4, 26, 3, 1.5); flat(ctx, W.ember);
    } else {
      // Leather apron down the front with ember stitching.
      const ax = profile ? tx + 5 : tx;
      const aw = profile ? 7 : 10;
      pts(ctx, [ax - aw, hy - 6, ax + aw, hy - 6, ax + aw + 1.5, y + 8, ax - aw - 1.5, y + 8]);
      inked(ctx, W.apron, 1.6);
      rr(ctx, ax - aw + 1.5, hy - 5, aw * 2 - 3, 2, 1); flat(ctx, W.apronEdge);
      ctx.beginPath();
      ctx.moveTo(ax - aw + 2.5, hy - 2); ctx.lineTo(ax - aw + 1.5, y + 6);
      ctx.moveTo(ax + aw - 2.5, hy - 2); ctx.lineTo(ax + aw - 1.5, y + 6);
      if (!pen.tint) { ctx.strokeStyle = W.ember; ctx.lineWidth = 1.1; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]); }
    }
    // Domed shoulder pauldrons the head sinks between.
    const pauldron = (px: number) => {
      ell(ctx, px, hy - 9, 7.5, 6.2); inked(ctx, W.steel, 1.8);
      ell(ctx, px - 1.5, hy - 11, 3.8, 2); flat(ctx, W.steelLight);
      circ(ctx, px, hy - 6.5, 1.1); flat(ctx, W.gunmetal);
    };
    if (profile) pauldron(tx - 3);
    else { pauldron(tx - 13); pauldron(tx + 13); }
    // Torch hand (front / profile): gauntlet gripping a short nozzle with an ember tip.
    const torch = welderTorch(facing === 'left' ? 'right' : facing);
    if (torch) {
      const [ex, ey] = torch;
      const gx = profile ? x + 10 + stride * 3 : x + 15, gy = profile ? hy + 3 : hy + 3 - stride * 2;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(x + ex, hy + ey);
      strokeInk(ctx, W.gunDark, 3.2, 1.6);
      glove(gx, gy);
      circ(ctx, x + ex, hy + ey, 2.2); solid(ctx, W.ember);
    }
    // Gunmetal collar ring separating the helmet from the steel body.
    const hx = profile ? x + 5 : x, hc = hy - 21;
    ell(ctx, hx - (profile ? 2 : 0), hy - 11.5, profile ? 8.5 : 10.5, 3.6); inked(ctx, W.gunmetal, 1.6);
    // Round welding helmet, set low and forward between the shoulders.
    ell(ctx, hx, hc, 13, 12.2); inked(ctx, W.steel);
    ell(ctx, hx - 3, hc + 6, 8, 4.5); flat(ctx, W.steelMid);
    rr(ctx, hx - (profile ? 5 : 2), hc - 12, 4, 9, 2); flat(ctx, W.gunmetal);
    ell(ctx, hx - 6, hc - 6.5, 4.2, 2.4, -0.5); flat(ctx, W.steelLight);
    if (back) {
      // Helmet back: an ember head strap and its buckle.
      rr(ctx, hx - 13, hc - 3, 26, 3.4, 1.2); flat(ctx, W.ember);
      rr(ctx, hx - 2.5, hc - 4, 5, 5.4, 1.2); flat(ctx, W.gunDark);
      // The gas tank rides high on the back, over the nape of the helmet.
      tank(tx - 7, hy - 17, 14, 24);
      return;
    }
    const slit = welderSlit(facing === 'left' ? 'right' : facing);
    if (profile) {
      // Hinge bolt, then the flat mask plate forming the helmet's front face.
      circ(ctx, hx - 5, hc + 1.5, 2); inked(ctx, W.gunmetal, 1.1);
      pts(ctx, [hx + 5, hc - 10, hx + 14.5, hc - 6, hx + 15, hc + 8, hx + 6, hc + 11.5]);
      inked(ctx, W.visor, 1.6); solid(ctx, W.visor);
    } else {
      for (const sd of [-1, 1]) { circ(ctx, hx + sd * 12.5, hc + 1.5, 2); inked(ctx, W.gunmetal, 1.1); }
      rr(ctx, hx - 11.5, hc - 6.5, 23, 13, 5); inked(ctx, W.visor, 1.6); solid(ctx, W.visor);
    }
    rr(ctx, x + slit.x - slit.w / 2, hy + slit.y - slit.h / 2, slit.w, slit.h, slit.h / 2); solid(ctx, W.ember);
    rr(ctx, x + slit.x - slit.w / 2 + 1.5, hy + slit.y - 0.7, Math.max(1.5, slit.w - 3), 1.4, 0.7); solid(ctx, W.emberHot);
    if (!pen.tint) bloom(ctx, x + slit.x, hy + slit.y, 16, W.ember, 0.5 + 0.15 * Math.sin(t * 7));
  });
}

function drawHood(ctx: Ctx, x: number, y: number, facing: Direction, stride: number, bob: number, t: number) {
  const L = RIVAL_LOOK[2];
  const hy = y + bob;
  const profile = facing === 'left' || facing === 'right';
  mirrored(ctx, x, facing === 'left', () => {
    // Boots peeking under the cloak.
    const l = Math.max(0, stride) * 3, r = Math.max(0, -stride) * 3;
    rr(ctx, x - 10, y + 6 - l, 8, 8, [2, 2, 4, 4]); inked(ctx, '#1b1426');
    rr(ctx, x + 2, y + 6 - r, 8, 8, [2, 2, 4, 4]); inked(ctx, '#1b1426');
    // Horns (behind the hood).
    const hx = profile ? -3 : 0;
    ctx.beginPath();
    ctx.moveTo(x - 9 + hx, hy - 29);
    ctx.quadraticCurveTo(x - 21 + hx, hy - 31, x - 21 + hx, hy - 45);
    ctx.quadraticCurveTo(x - 14 + hx, hy - 37, x - 3 + hx, hy - 34);
    ctx.closePath();
    inked(ctx, '#2f1c5e', 1.8);
    ctx.beginPath();
    ctx.moveTo(x + 9 + hx, hy - 29);
    ctx.quadraticCurveTo(x + 21 + hx, hy - 31, x + 21 + hx, hy - 45);
    ctx.quadraticCurveTo(x + 14 + hx, hy - 37, x + 3 + hx, hy - 34);
    ctx.closePath();
    inked(ctx, '#2f1c5e', 1.8);
    circ(ctx, x - 20.5 + hx, hy - 43, 1.6); flat(ctx, '#d9c4ff');
    circ(ctx, x + 20.5 + hx, hy - 43, 1.6); flat(ctx, '#d9c4ff');
    // Cloak with a tattered hem.
    pts(ctx, [
      x - 9, hy - 11, x + 9, hy - 11, x + 16, y + 11, x + 10, y + 8, x + 5, y + 12, x, y + 8.5,
      x - 5, y + 12, x - 10, y + 8, x - 16, y + 11,
    ]);
    inked(ctx, L.suit);
    pts(ctx, [x + 3, hy - 10, x + 9, hy - 11, x + 16, y + 11, x + 10, y + 8, x + 6, y + 10]); flat(ctx, L.suitDark);
    ctx.beginPath(); ctx.moveTo(x - 2, hy - 8); ctx.lineTo(x - 4, y + 9);
    if (!pen.tint) { ctx.strokeStyle = '#8f68e8'; ctx.lineWidth = 1.3; ctx.stroke(); }
    // Clawed hands.
    circ(ctx, x - 13, hy + 1 + stride * 2, 3.6); inked(ctx, '#24183f', 1.6);
    circ(ctx, x + 13, hy + 1 - stride * 2, 3.6); inked(ctx, '#24183f', 1.6);
    // Pointed cowl.
    const cx = profile ? x + 1 : x;
    ctx.beginPath();
    ctx.moveTo(cx - 13, hy - 8);
    ctx.lineTo(cx - 15, hy - 20);
    ctx.quadraticCurveTo(cx - 13, hy - 32, cx + (profile ? -4 : 0), hy - 37);
    ctx.quadraticCurveTo(cx + 13, hy - 32, cx + 15, hy - 20);
    ctx.lineTo(cx + 13, hy - 8);
    ctx.closePath();
    inked(ctx, L.accent);
    ctx.beginPath();
    ctx.moveTo(cx + 5, hy - 33); ctx.quadraticCurveTo(cx + 13, hy - 30, cx + 15, hy - 20); ctx.lineTo(cx + 13, hy - 8); ctx.lineTo(cx + 8, hy - 8);
    ctx.closePath();
    flat(ctx, L.dark);
    rr(ctx, cx - 9, hy - 31, 3, 9, 1.5); flat(ctx, '#d9c4ff');
    if (facing === 'up') {
      ctx.beginPath(); ctx.moveTo(cx, hy - 35); ctx.lineTo(cx, hy - 9);
      if (!pen.tint) { ctx.strokeStyle = L.dark; ctx.lineWidth = 1.6; ctx.stroke(); }
      return;
    }
    // Shadowed face with two slanted glowing eyes.
    const fx = profile ? cx + 5 : cx;
    ell(ctx, fx, hy - 18, profile ? 7 : 9.5, 8.5);
    solid(ctx, '#120a20');
    const glowOn = 0.75 + 0.25 * Math.sin(t * 5 + 1);
    if (!pen.tint) bloom(ctx, fx, hy - 19, 15, '#d46cff', 0.55 * glowOn);
    const e = profile ? [[fx + 2, 2.2]] : [[fx - 4, 2.6], [fx + 4, 2.6]];
    for (const [ex, w] of e) {
      const dir = ex < fx ? 1 : -1;
      ell(ctx, ex, hy - 19, w, 1.4, dir * 0.4);
      solid(ctx, '#ffd6ff');
    }
  });
}

export function drawRival(ctx: Ctx, game: Game, r: Rival, rx: number, ry: number, above: (() => void)[]) {
  const L = RIVAL_LOOK[r.id === 1 ? 1 : 2];
  if (r.hp <= 0) {
    const u = clamp01(r.deathAge / 0.5);
    ctx.save();
    ctx.globalAlpha = clamp01((1 - u) / 0.4);
    if (u < 0.15) bloom(ctx, rx, ry - 10, 50, L.accent, 0.9 * (1 - u / 0.15));
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10 + r.id;
      const d = u * (80 + (i % 3) * 26);
      ctx.save();
      ctx.translate(rx + Math.cos(a) * d, ry - 10 + Math.sin(a) * d - Math.sin(u * Math.PI) * 20);
      ctx.rotate(u * 8 * (i % 2 ? 1 : -1));
      rr(ctx, -5, -4, 10, 8, 2);
      inked(ctx, i % 2 ? L.accent : L.suit, 1.5);
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  const active = game.rivalPockets[r.id - 1].active;
  const moving = Math.hypot(r.x - r.previousX, r.y - r.previousY) > 0.01;
  const bob = Math.sin(game.time * (active ? 8 : 2) + r.id) * 1.2;
  const stride = moving ? Math.sin(game.time * 16 + r.id) : 0;
  const facing: Direction = active ? r.facing : game.player.x < rx ? 'left' : 'right';
  // Hit reaction: accent flash, squash, recoil away from the blast, then an accent-rim blink.
  const hit = r.invulnerability > 0;
  const age = hit ? RIVAL.invulnerability - r.invulnerability : 9;
  const flash = age < 0.12;
  const squash = hit ? clamp01(1 - age / 0.24) : 0;
  let ox = 0, oy = 0;
  if (hit && age < 0.4) {
    const [fx, fy] = recoilFrom(game, r);
    const k = age < 0.06 ? age / 0.06 : clamp01(1 - (age - 0.06) / 0.34);
    ox = fx * 9 * k; oy = fy * 9 * k;
  }
  const x = rx + ox, y = ry + oy;
  oval(ctx, rx, ry + 12, 16, 5.5, P.shadow);
  ctx.save();
  ctx.translate(x, y + 13);
  // The hunched Welder is drawn a touch larger so its round mass matches the Hood's tall cowl.
  const size = r.id === 1 ? 1.1 : 1;
  ctx.scale(size * (1 + squash * 0.16), size * (1 - squash * 0.14));
  ctx.translate(-x, -(y + 13));
  const rim = !flash && hit && Math.floor(age / 0.07) % 2 === 0;
  const strideQ = Math.round(stride * 2) / 2;
  const scale = deviceScale(ctx, 1.2);
  const pose = (c: Ctx) => {
    if (r.id === 1) drawWelder(c, 0, 0, facing, strideQ, 0, 0);
    else drawHood(c, 0, 0, facing, strideQ, 0, 0);
  };
  if (hit) {
    // Sticker outline so the hit body reads over a white-hot blast core and on dark floor alike: a
    // saturated accent rim outside a thick ink halo (no additive wash).
    blit(ctx, sprite(`rival${r.id}-${facing}-${strideQ}-rim`, scale, -36, -60, 72, 84, c => {
      pen.tint = L.flash; pen.ink = L.flash; pen.thicker = 11;
      pose(c);
    }), x, y + bob);
    blit(ctx, sprite(`rival${r.id}-${facing}-${strideQ}-halo`, scale, -36, -60, 72, 84, c => {
      pen.tint = INK; pen.thicker = 7;
      pose(c);
    }), x, y + bob);
  }
  const body = sprite(`rival${r.id}-${facing}-${strideQ}-${flash ? 'f' : rim ? 'r' : 'n'}`, scale, -34, -58, 68, 80, c => {
    // Hit flash: every part shifts hard toward the saturated accent while the ink lines stay black,
    // so the parts (mask, fin, plates / cowl, horns, cloak) still read inside the flash.
    if (flash) { pen.shift = L.hitK; pen.toward = L.hitShift; pen.thicker = 1.2; } else if (rim) { pen.ink = L.accent; pen.thicker = 1.2; }
    pose(c);
    pen.shift = 0;
    if (flash) {
      // Lower body a touch darker so the head silhouette stays the brightest read.
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(10,13,18,0.22)';
      c.fillRect(-34, -6, 68, 40);
      c.globalCompositeOperation = 'source-over';
      // Re-light the eyes / visor slit on top of the flood.
      if (facing !== 'up') {
        const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
        if (r.id === 1) {
          const s = welderSlit(facing);
          rr(c, s.x - s.w / 2 - 1, s.y - s.h / 2 - 0.5, s.w + 2, s.h + 1, s.h / 2); solid(c, WELDER.ember);
          rr(c, s.x - s.w / 2 + 1, s.y - 0.8, s.w - 2, 1.6, 0.8); solid(c, '#fff4dc');
        } else {
          for (const ex of side ? [side * 8] : [-4, 4]) { ell(c, ex, -19, 2.6, 1.5, 0); solid(c, '#fff0ff'); }
        }
      }
    }
  });
  blit(ctx, body, x, y + bob);
  if (facing !== 'up') {
    // Live glow: the Welder's visor slit, the Hood's eyes (brighter while reeling).
    const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
    const k = flash ? 1.5 : 1;
    if (r.id === 1) {
      const s = welderSlit(facing);
      bloom(ctx, x + s.x, y + bob + s.y, 18 * k, WELDER.ember, 0.62 + 0.15 * Math.sin(game.time * 7));
      bloom(ctx, x + s.x, y + bob + s.y, 7 * k, '#ffe0b8', 0.5);
      const tip = welderTorch(facing);
      if (tip) {
        const f = 0.8 + 0.2 * Math.abs(Math.sin(game.time * 41 + r.id));
        bloom(ctx, x + tip[0], y + bob + tip[1], 11 * f, WELDER.ember, 0.75);
        bloom(ctx, x + tip[0], y + bob + tip[1], 4.5 * f, '#fff4dc', 0.9);
      }
    }
    else bloom(ctx, x + side * 6, y + bob - 19, 15 * k, '#d46cff', 0.55 * (0.75 + 0.25 * Math.sin(game.time * 5 + 1)));
  }
  ctx.restore();
  if (hit && age < 0.16) drawImpactStar(ctx, x, y - 14, age / 0.16, L.accent);
  // HP bar anchored under the feet, drawn above every body (never mistaken for a bomb's marker).
  const barY = Math.min(ry + 23, ARENA_H - T - 4);
  above.push(() => drawRivalPips(ctx, r, rx, barY, L.accent, hit ? age : 9));
}

/** Unit vector pointing away from the blast that tagged the rival. */
function recoilFrom(game: Game, r: Rival): [number, number] {
  const col = Math.floor(r.x / T), row = Math.floor(r.y / T);
  let best: { age: number; x: number; y: number } | null = null;
  for (const f of game.flames) {
    if (!f.cells.some(c => c.col === col && c.row === row)) continue;
    if (!best || f.age < best.age) best = { age: f.age, x: (f.cells[0].col + 0.5) * T, y: (f.cells[0].row + 0.5) * T };
  }
  if (best) {
    const dx = r.x - best.x, dy = r.y - best.y, d = Math.hypot(dx, dy);
    if (d > 0.5) return [dx / d, dy / d];
  }
  const [dx, dy] = DIRECTIONS[r.facing];
  return [-dx, -dy];
}

function drawImpactStar(ctx: Ctx, x: number, y: number, u: number, color: string) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6 + 0.5;
    const r0 = 27 + u * 14, r1 = r0 + (i % 2 ? 8 : 13) * (1 - u);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    strokeInk(ctx, color, 3.2 * (1 - u * 0.6), 1.3);
  }
  ctx.restore();
}

/** Compact HP bar centered on (x, y), just under the rival's shadow. */
function drawRivalPips(ctx: Ctx, r: Rival, x: number, y: number, color: string, hitAge: number) {
  const n = RIVAL.hp, pw = 8, ph = 4, gap = 2;
  const w = n * pw + (n - 1) * gap + 6, h = ph + 5;
  rr(ctx, x - w / 2, y - h / 2, w, h, 3);
  ctx.fillStyle = 'rgba(8,12,16,0.92)';
  ctx.fill();
  ctx.strokeStyle = `rgba(${rgb(color)},0.7)`;
  ctx.lineWidth = 1;
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const px = x - w / 2 + 3 + i * (pw + gap);
    rr(ctx, px, y - ph / 2, pw, ph, 1.5);
    ctx.fillStyle = i < r.hp ? color : '#2b3843';
    ctx.fill();
    if (i < r.hp) { rr(ctx, px + 1, y - ph / 2 + 0.5, pw - 2, 1.2, 0.6); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill(); }
  }
  // The pip just lost pops off and fades.
  if (hitAge < 0.45 && r.hp < n) {
    const u = hitAge / 0.45;
    const px = x - w / 2 + 3 + r.hp * (pw + gap) + pw / 2;
    const s = 1 + u * 1.1;
    ctx.save();
    ctx.globalAlpha = 1 - u;
    ctx.translate(px + u * 10, y + u * 6);
    ctx.scale(s, s);
    ctx.rotate(u * 1.2);
    rr(ctx, -pw / 2, -ph / 2, pw, ph, 1.5);
    inked(ctx, color, 1);
    ctx.restore();
    if (u < 0.5) bloom(ctx, px, y, 14, color, 0.8 * (1 - u * 2));
  }
}
