/** Light and atmosphere. */
import { PALETTE as P } from '../config.ts';
import type { Game } from '../game.ts';
import { FINAL_BURST } from './aftermath.ts';
import { channelLit, channelPoint, CHANNELS, drawBeaconBeams, drawBlockEdgeLight, drawFissureGlow, escalation, fireRegion, heatLevel, ignition, introFlare, lightMasks, MOUTHS, paintMolten, VENTS } from './arena.ts';
import { ARENA_H, ARENA_W, beginLight, blob, clamp01, clipPlayfield, endLight, glow, hash, lerp, maskLight, T, TAU, type Ctx } from './draw.ts';
import { flameLife, flameTemp } from './flames.ts';
import { bossPhase } from './king.ts';
import { boardKey, cached, moltenLayer } from './layers.ts';
import { arms, memory, SCORCH_GLOW } from './memory.ts';
import { PICKUP_COLORS } from './pickups.ts';

const FIRE_LIGHT = '#ff7a2c';
const FIRE_POOL = '#ff8c3c';
const FIRE_HOT = '#ffc46a';

/**
 * Pass A, before the flames: every light that lands on the arena (fire pools and halos, the furnace
 * room, ticking bombs, the King's death wash) accumulates in ONE half-resolution buffer that is masked
 * to the open floor and the walls, so light falls off across the floor and block tops keep their own
 * values. Blocks warm only at the edge that faces a fire.
 */
export function drawFloorLight(ctx: Ctx, game: Game, alpha: number) {
  const two = game.stage === 2;
  const fire = game.flames.length > 0 || memory.scorch.size > 0;
  if (!fire && !two && game.bombs.length === 0) return;
  // The buffer is added at `strength`; additive layers are pre-divided so they land at full value.
  const strength = two ? 0.62 : 1, add = 1 / strength;
  const g = beginLight(ctx, 0);
  // Capped pool: overlapping lanes saturate at the fire color instead of summing to white.
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a);
    const o = flame.cells[0];
    const burst = clamp01(1 - a / 0.18);
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    // The pool grows with the blast: a longer reach throws light further across the deck.
    let reach = 0;
    for (const arm of arms(flame)) reach = Math.max(reach, arm.length);
    glow(g, ox, oy, 118 + 40 * reach + burst * 50, FIRE_POOL, 0.9 * life + 0.1 * burst);
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      glow(g, (c.col + 0.5) * T, (c.row + 0.5) * T, 104, FIRE_LIGHT, 0.86 * life);
    }
    glow(g, ox, oy, 70 + 10 * reach, FIRE_HOT, 0.6 * life + 0.3 * burst);
  }
  // Fresh scorch keeps glowing as it cools.
  for (const [k, sc] of memory.scorch) {
    const age = game.time - sc.born;
    if (age < 0.25 || age > SCORCH_GLOW) continue;
    const col = Math.floor(k / 64), row = k % 64;
    glow(g, (col + 0.5) * T, (row + 0.5) * T, sc.heavy ? 40 : 30, '#ff5a1a', 0.55 * (1 - (age - 0.25) / (SCORCH_GLOW - 0.25)) * (sc.heavy ? 1.2 : 1));
  }
  g.globalCompositeOperation = 'lighter';
  // Per-blast halos: each flame's own hot bloom on the floor, flickering and cooling on its own phase,
  // so the bombs of a chain read as separate blooms instead of one merged wash.
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a), temp = flameTemp(a);
    const flick = 0.82 + 0.18 * Math.sin(game.time * (17 + (flame.id % 7) * 2.3) + flame.id * 1.9);
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    glow(g, ox, oy - 4, 70 + 46 * temp, '#ff8a30', (0.22 + 0.42 * temp) * life * flick * add);
    if (a < 0.1) glow(g, ox, oy - 4, 60 + (a / 0.1) * 70, '#fff2d6', 0.6 * (1 - a / 0.1) ** 1.5 * add);
    for (let i = 1; i < flame.cells.length; i++) {
      const c = flame.cells[i];
      const f2 = 0.8 + 0.2 * Math.sin(game.time * 23 + i * 1.7 + flame.id);
      glow(g, (c.col + 0.5) * T, (c.row + 0.5) * T - 2, 38 + 10 * temp, '#ff6a20', (0.1 + 0.14 * temp) * life * f2 * add);
    }
  }
  if (two) drawRoomLight(g, game, alpha, add);
  drawBombLight(g, game, add);
  // Fire light falls on the open floor; the wall frame only catches a little of it (the furnace room's
  // own light still washes its walls).
  maskLight(0, two ? lightMasks(game).room : lightMasks(game).edge, 0, 0, ARENA_W, ARENA_H);
  endLight(ctx, 0, strength);
  if (game.flames.length) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    clipPlayfield(ctx);
    drawBlockEdgeLight(ctx, game);
    ctx.restore();
  }
  if (two) {
    // Molten cracks, lava channels and each furnace block's glowing seam (on top of the blocks).
    const heat = heatLevel(game), flare = introFlare(game), ig = ignition(game);
    const molten = cached(moltenLayer, boardKey(game, 'h') + ':molten', mg => paintMolten(mg, game));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (ig.channel < 1) {
      // Intro: lava has not yet run the whole moat; mask off the unlit channel lengths (even-odd).
      ctx.beginPath();
      ctx.rect(-T, -T, ARENA_W + 2 * T, ARENA_H + 2 * T);
      CHANNELS.forEach((c, ci) => {
        let at = 0;
        for (const [s0, s1] of [...channelLit(ci, ig.channel), [c.len + 6, c.len + 6]]) {
          if (s0 > at) {
            if (c.vertical) ctx.rect(c.x - 6, c.y + at - 2, 22, s0 - at + (s0 >= c.len ? 10 : 0));
            else ctx.rect(c.x + at, c.y - 6, s0 - at, 22);
          }
          at = s1;
        }
      });
      ctx.clip('evenodd');
    }
    ctx.globalAlpha = Math.min(1, (0.42 + 0.16 * heat + 0.08 * Math.sin(game.time * (2.2 + heat * 2.5))) * (0.3 + 0.7 * ig.cracks + 0.35 * flare));
    ctx.drawImage(molten, 0, 0, ARENA_W, ARENA_H);
    ctx.restore();
    drawFissureGlow(ctx, game);
  }
}

/** Furnace-room light (additive, into the floor/wall light buffer). `add` pre-scales for the buffer. */
function drawRoomLight(g: Ctx, game: Game, alpha: number, add: number) {
  const heat = heatLevel(game), level = escalation(game), flare = introFlare(game);
  const t = game.time;
  const ig = ignition(game);
  // Intro ignition boost: each part throws extra light the moment it catches, settling after the beat.
  const intro = ig.show;
  CHANNELS.forEach((c, ci) => {
    const lit = channelLit(ci, ig.channel);
    const inLit = (s0: number) => lit.some(([a, b]) => s0 >= a && s0 <= b);
    for (let i = 0; i < 5; i++) {
      const s0 = (t * (18 + ci * 4) + i * (c.len / 5) + hash(ci, i, 95) * 40) % c.len;
      if (!inLit(s0)) continue;
      const p = channelPoint(c, s0);
      glow(g, p.x, p.y, 14, '#c08048', (0.12 + 0.1 * intro) * add);
    }
    // The lava front running down the moat while it fills.
    if (ig.channel > 0 && ig.channel < 1) {
      for (const [a, b] of lit) {
        for (const s0 of [a, b]) {
          if (s0 <= 1 || s0 >= c.len - 1) continue;
          const p = channelPoint(c, s0);
          glow(g, p.x, p.y, 30, '#ffc070', 0.7 * add);
        }
      }
    }
    // While lit in the intro, the moat throws a long warm band of light across the floor edge.
    if (intro > 0.01) {
      for (const [a, b] of lit) for (let s0 = a + 24; s0 < b; s0 += 48) {
        const p = channelPoint(c, s0);
        glow(g, p.x, p.y, 40, '#e8862e', 0.12 * intro * add);
      }
    }
  });
  // Fireboxes throw more light down the room as the fight escalates (and flare as they ignite).
  for (let i = 0; i < MOUTHS.length; i++) {
    const m = MOUTHS[i];
    const f = 0.85 + 0.15 * Math.sin(t * (9 + 6 * level) + i * 2);
    glow(g, m.x, 40, m.w * (2 + 1.2 * level + 0.8 * intro), '#e8862e', (0.1 + 0.06 * heat + 0.24 * level + 0.14 * intro) * f * ig.box[i] * add);
    // In the intro each firebox pours a pool of light down over the first rows of the floor.
    if (intro > 0.01) glow(g, m.x, 84, 96 + m.w, '#ff9a40', 0.34 * intro * ig.box[i] * f * add);
    if (level > 0.01 || intro > 0.01) glow(g, m.x, 30, m.w * 0.9, '#ffc070', Math.max(0.22 * level, 0.18 * intro * ig.box[i]) * f * add);
    if (ig.flash[i] > 0.01) glow(g, m.x, 34, m.w * 2.6, '#ffd08a', 0.6 * ig.flash[i] * add);
  }
  for (let i = 0; i < VENTS.length; i++) {
    const [vx, vy] = VENTS[i];
    glow(g, (vx + 0.5) * T, (vy + 0.5) * T, 46 + 16 * level + 34 * intro, intro > level ? '#e89a4c' : '#b88a4c', (0.04 + 0.04 * heat + 0.14 * level + 0.3 * intro) * (0.55 + 0.45 * Math.sin(t * (2 + heat * 2) + i * 1.7)) * ig.vent[i] * add);
  }
  g.globalAlpha = 1;
  drawBeaconBeams(g, game, level, ig, add);
  const ignite = 0.55 + 0.45 * ig.cracks + 0.4 * flare;
  const b = game.boss;
  if (!b) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  if (flare > 0.01) {
    // Intro beat: the furnace flares and floods the room with light around stage age ~0.5 s.
    glow(g, bx, by + 40, 380, '#ff9838', 0.55 * flare * add);
    glow(g, bx, by + 10, 170, '#ffd08a', 0.42 * flare * add);
  }
  if (b.hp > 0) {
    const phase = bossPhase(b);
    glow(g, bx, by + 14, 160 + phase * 22, '#ff7a26', (0.2 + phase * 0.08 + 0.04 * Math.sin(t * 7)) * ignite * add);
  } else if (game.clearAge >= 0) {
    // The wreck's dying furnace keeps a low, flickering ember pool.
    const k = game.clearAge;
    const ember = k < 0.95 ? 0.4 : 0.22 + 0.4 * clamp01(1 - (k - 0.95) / 1.4);
    glow(g, bx, by + 18, 150, '#ff7a26', ember * (0.85 + 0.15 * Math.sin(t * 13)) * add);
    if (k >= FINAL_BURST) {
      // Warm wash after the final burst: the whole room flares and then settles over ~1.5 s.
      const u = (k - FINAL_BURST) / 1.5;
      if (u < 1) {
        const w = (1 - u) ** 1.6 * clamp01((k - FINAL_BURST) / 0.06) * add;
        const grad = g.createRadialGradient(bx, by, 0, bx, by, 620);
        grad.addColorStop(0, `rgba(255,214,150,${Math.min(1, 0.5 * w)})`);
        grad.addColorStop(0.3, `rgba(255,170,90,${Math.min(1, 0.3 * w)})`);
        grad.addColorStop(0.7, `rgba(255,120,50,${Math.min(1, 0.17 * w)})`);
        grad.addColorStop(1, `rgba(220,80,30,${Math.min(1, 0.1 * w)})`);
        g.fillStyle = grad;
        g.fillRect(-20, -20, ARENA_W + 40, ARENA_H + 40);
      }
    }
  }
}

/** Each ticking bomb warms the floor around it; a bomb about to blow throws a hot, flickering pool. */
function drawBombLight(g: Ctx, game: Game, add: number) {
  for (const bomb of game.bombs) {
    if (!Number.isFinite(bomb.fuse)) continue;
    const p = game.bombPosition(bomb);
    const urgent = bomb.chained || bomb.fuse < 0.55;
    glow(g, p.x, p.y + 4, urgent ? 56 : 30, urgent ? '#ff5a3a' : '#ffb060', (urgent ? 0.26 + 0.12 * Math.sin(game.time * 30) : 0.1) * add);
  }
}

/**
 * Pass B, after the flames and before the actors: each blast's own hot bloom at its origin (staggered
 * by detonation age) and the white-hot flash of a fresh detonation. Characters are drawn after it, so
 * anyone standing in the blast stays crisp instead of washing out.
 */
export function drawFlameBloom(ctx: Ctx, game: Game) {
  if (game.flames.length === 0) return;
  ctx.save();
  // Bloom lights the burning floor only; it never washes over a block beside the fire.
  ctx.clip(fireRegion(game));
  ctx.globalCompositeOperation = 'lighter';
  for (const flame of game.flames) {
    const a = flame.age, life = flameLife(a);
    const fresh = Math.exp(-a / 0.07);
    const flick = 0.85 + 0.15 * Math.sin(game.time * (21 + (flame.id % 5) * 4) + flame.id * 2.7);
    const o = flame.cells[0];
    const ox = (o.col + 0.5) * T, oy = (o.row + 0.5) * T;
    glow(ctx, ox, oy - 5, 24 + 12 * fresh, '#ffb04a', (0.13 + 0.24 * fresh) * life * flick);
  }
  ctx.globalCompositeOperation = 'source-over';
  // White-hot origin flash: a searing disc that blooms out and burns off in ~0.08 s.
  for (const flame of game.flames) {
    const a = flame.age;
    if (a >= 0.085) continue;
    const k = a / 0.085;
    const o = flame.cells[0];
    const x = (o.col + 0.5) * T, y = (o.row + 0.5) * T - 4;
    blob(ctx, x, y, 26 + 16 * k, '#fffdf2', 0.9 * (1 - k) ** 0.8, 'glow');
    blob(ctx, x, y, 9 + 8 * k, '#ffffff', (1 - k) ** 0.6, 'core');
  }
  ctx.restore();
}

/** Pass C, after the actors: embers, pickup glints, furnace air and the player's lens light. */
export function drawLighting(ctx: Ctx, game: Game, alpha: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // Embers rising from recent blasts.
  for (const m of memory.flames.values()) {
    const age = game.time - m.born;
    if (age < 0.2) continue;
    const la = age - 0.2;
    for (let c = 0; c < m.cells.length; c++) {
      const cell = m.cells[c];
      for (let e = 0; e < 2; e++) {
        const h = hash(m.id, c * 3 + e, 21), h2 = hash(m.id, c * 3 + e, 22);
        const life = 0.7 + h * 0.8;
        if (la > life) continue;
        const k = la / life;
        const x = (cell.col + 0.5) * T + (h - 0.5) * 36 + Math.sin(la * 6 + h * 9) * 5;
        const y = (cell.row + 0.5) * T + (h2 - 0.5) * 30 - la * (34 + h2 * 30);
        const flick = 0.6 + 0.4 * Math.sin(game.time * 31 + h * 40);
        ctx.globalAlpha = (1 - k) * flick;
        ctx.fillStyle = h > 0.6 ? '#ffe39a' : '#ff9a3c';
        ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
    }
  }
  // Sparks spat up out of every blast (origin and lanes) that arc over and fall back under gravity,
  // streaking along their path.
  ctx.lineCap = 'round';
  for (const m of memory.flames.values()) {
    const age = game.time - m.born;
    if (age <= 0 || age > 1.0) continue;
    const n = 8 + Math.min(12, m.cells.length * 2);
    for (let i = 0; i < n; i++) {
      const h = hash(m.id, i, 41), h2 = hash(m.id, i, 42), h3 = hash(m.id, i, 43);
      const life = 0.45 + h2 * 0.5;
      const la = age - h3 * 0.05;
      if (la <= 0 || la > life) continue;
      const c = m.cells[i % m.cells.length];
      const x0 = (c.col + 0.5) * T + (h - 0.5) * 22, y0 = (c.row + 0.5) * T - 6;
      const vx = (h - 0.5) * 320, vy = -(160 + h2 * 240), grav = 780;
      const x = x0 + vx * la, y = y0 + vy * la + 0.5 * grav * la * la;
      const pt = Math.max(0, la - 0.035);
      const px = x0 + vx * pt, py = y0 + vy * pt + 0.5 * grav * pt * pt;
      if (x < T + 3 || x > ARENA_W - T - 3 || y < T + 3 || y > ARENA_H - T - 3) continue;
      ctx.globalAlpha = (1 - la / life) * (0.75 + 0.25 * Math.sin(game.time * 37 + i));
      ctx.strokeStyle = h3 > 0.5 ? '#ffe39a' : '#ffa040';
      ctx.lineWidth = 1.3 + h * 1.2;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
  for (const pickup of game.pickups) {
    if (!pickup.visible) continue;
    glow(ctx, (pickup.col + 0.5) * T, (pickup.row + 0.5) * T, 34, PICKUP_COLORS[pickup.kind], 0.14 + 0.06 * Math.sin(game.time * 3));
  }
  if (game.stage === 2) {
    // Furnace embers drifting up through the room; the air thickens with them as the fight escalates.
    const heat = heatLevel(game), level = escalation(game);
    const n = 30 + Math.round(34 * level);
    for (let i = 0; i < n; i++) {
      const h = hash(i, 7, 70), h2 = hash(i, 8, 70), h3 = hash(i, 9, 70);
      const speed = 22 + h2 * 40 + heat * 16 + level * 18;
      const span = ARENA_H + 40;
      const y = ARENA_H + 10 - ((game.time * speed + h3 * span) % span);
      const x = T + h * (ARENA_W - 2 * T) + Math.sin(game.time * (0.8 + h2) + i) * 14;
      const fl = 0.5 + 0.5 * Math.sin(game.time * (7 + h * 9) + i);
      ctx.globalAlpha = (0.35 + 0.55 * fl) * clamp01((ARENA_H - y) / 80 + 0.2);
      ctx.fillStyle = h3 > 0.7 ? '#ffe7a3' : '#ffab4a';
      const s = 1.4 + h2 * 1.6;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    // Ember rain: sparks pouring out of the furnace windows and falling in arcs across the room,
    // streaking as they fall (a trickle in phase 2, a downpour in phase 3).
    const fall = Math.round(54 * level * level);
    const pos = (m: typeof MOUTHS[number], h: number, h2: number, u: number) => ({
      x: m.x + (h - 0.5) * m.w * 1.2 + (h2 - 0.5) * 220 * u,
      y: 34 + u * u * (240 + 300 * h),
    });
    ctx.lineCap = 'round';
    for (let i = 0; i < fall; i++) {
      const h = hash(i, 11, 71), h2 = hash(i, 12, 71), h3 = hash(i, 13, 71);
      const m = MOUTHS[i % MOUTHS.length];
      const life = 1.5 + h2 * 1.3;
      const u = ((game.time + h3 * life) % life) / life;
      const a = pos(m, h, h2, u), b = pos(m, h, h2, Math.max(0, u - 0.035));
      if (a.y > ARENA_H - T - 4) continue;
      const fl = 0.6 + 0.4 * Math.sin(game.time * (11 + h * 7) + i);
      const k = (1 - u * u) * fl * Math.min(1, level * 1.2);
      ctx.strokeStyle = h3 > 0.55 ? '#ffd88a' : '#ffa040';
      ctx.globalAlpha = k * 0.45;
      ctx.lineWidth = 2.6 + h2 * 1.4;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(a.x, a.y); ctx.stroke();
      ctx.globalAlpha = k;
      ctx.fillStyle = '#ffe9b4';
      const s = 1.8 + h2 * 1.6;
      ctx.fillRect(a.x - s / 2, a.y - s / 2, s, s);
    }
    // The windows glow where the embers spill over their sills.
    if (level > 0.01) for (const m of MOUTHS) glow(ctx, m.x, 40, m.w * 0.9, '#ffb050', 0.22 * level * (0.8 + 0.2 * Math.sin(game.time * 9 + m.x)));
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
    drawHeatShimmer(ctx, game.time, heat, level);
    const b = game.boss;
    if (b) {
      const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
      if (b.hp > 0) {
        const phase = bossPhase(b);
        glow(ctx, bx, by + 4, 64 + phase * 10, '#ff8a3a', 0.14 + phase * 0.05 + 0.04 * Math.sin(game.time * 12));
      } else if (game.clearAge >= 0) {
        // Overpressure glow builds through the death sequence, then dies with the last burst.
        const k = game.clearAge;
        const build = k < FINAL_BURST ? clamp01(k / 0.9) : clamp01(1 - (k - FINAL_BURST) / 0.45) ** 2;
        glow(ctx, bx, by, 90 + build * 120, '#ffb45a', 0.1 + 0.55 * build);
        if (k >= FINAL_BURST) drawWreckCore(ctx, game, bx, by, k - FINAL_BURST);
      }
    }
  }
  if (!game.dead) {
    const p = game.player;
    const px = lerp(p.previousX, p.x, alpha), py = lerp(p.previousY, p.y, alpha);
    glow(ctx, px, py - 26, 22, '#7fe6ff', 0.14);
    if (game.protection > 0) glow(ctx, px, py - 8, 36, P.shield, 0.16);
  }
  ctx.restore();
}

/**
 * The wreck's hot heart after the final burst: a white-hot core remnant pulsing in the gutted furnace,
 * an orange bloom round it and embers spitting up out of the wreck, cooling over a few seconds.
 * Additive (called inside drawLighting's 'lighter' pass, after the actors).
 */
function drawWreckCore(ctx: Ctx, game: Game, bx: number, by: number, since: number) {
  const cool = clamp01(1 - since / 3.2);
  if (cool <= 0) return;
  const t = game.time;
  const beat = 0.82 + 0.18 * Math.sin(t * 9) * Math.sin(t * 4.3 + 1);
  const cx = bx, cy = by + 10;
  glow(ctx, cx, cy, 78, '#ff7a2a', 0.42 * cool * beat);
  glow(ctx, cx, cy, 34, '#ffc46a', 0.7 * cool * beat);
  blob(ctx, cx, cy, 11 + 3 * beat, '#fff6dc', 0.85 * cool, 'core');
  // Hot chunks glowing in the wreck.
  for (let i = 0; i < 7; i++) {
    const a = hash(i, 3, 91) * TAU, r = 14 + hash(i, 4, 91) * 30;
    const fl = 0.6 + 0.4 * Math.sin(t * (7 + i) + i * 2.3);
    glow(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6 + 4, 9 + hash(i, 5, 91) * 6, '#ffb050', 0.55 * cool * fl);
  }
  // Embers spitting up out of the wreck.
  for (let i = 0; i < 26; i++) {
    const h = hash(i, 6, 91), h2 = hash(i, 7, 91), life = 0.6 + h2 * 0.7;
    const u = ((since + h * life) % life) / life;
    const x = cx + (h - 0.5) * 60 + Math.sin(u * 6 + i) * 6 + (h2 - 0.5) * 40 * u;
    const y = cy - 4 - u * (50 + h2 * 60);
    ctx.globalAlpha = (1 - u) * cool * (0.6 + 0.4 * Math.sin(t * 29 + i));
    ctx.fillStyle = h > 0.55 ? '#ffe7a3' : '#ff9a3c';
    const s = 1.6 + h2 * 1.6;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Heat shimmer: faint wavering columns of hot air over the vents and the lava moat. */
function drawHeatShimmer(ctx: Ctx, time: number, heat: number, level: number) {
  const sources: [number, number, number][] = [];
  for (const [vx, vy] of VENTS) sources.push([(vx + 0.5) * T - 9, (vy + 0.5) * T + 10, 46 + 30 * level], [(vx + 0.5) * T + 9, (vy + 0.5) * T + 10, 40 + 30 * level]);
  for (let i = 0; i < 9; i++) sources.push([T + 30 + i * 72 + hash(i, 1, 9) * 20, ARENA_H - 30, 34 + hash(i, 2, 9) * 16 + 30 * level]);
  if (level > 0.01) for (const m of MOUTHS) sources.push([m.x - m.w * 0.25, 70, 40 + 20 * level], [m.x + m.w * 0.25, 74, 36 + 20 * level]);
  ctx.strokeStyle = '#ffb060';
  ctx.lineWidth = 8 + 4 * level;
  ctx.lineCap = 'round';
  for (let i = 0; i < sources.length; i++) {
    const [x0, y0, h] = sources[i];
    const phase = (time * 0.9 + hash(i, 3, 9)) % 1;
    ctx.globalAlpha = (0.02 + 0.025 * heat + 0.06 * level) * Math.sin(phase * Math.PI);
    ctx.beginPath();
    for (let k = 0; k <= 8; k++) {
      const y = y0 - phase * 10 - (k / 8) * h;
      const x = x0 + Math.sin(y * 0.16 + time * 5 + i) * (2 + k * 0.4);
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt';
}
