/** The Boiler King. */
import { blit, bossSprites, deviceScale, sprite } from '../../../shared/art/brush.ts';
import { bossCanvas, bossRig, CORE, drawBossArmor, drawBossEmissive, drawBossFoot, drawBossWheel, KB, kickSide, LAYER, SNAP, type BossLook } from '../../../shared/art/king.ts';
import { BOSS, type Boss } from '../boss.ts';
import { DIRECTIONS, PALETTE as P, STAGING } from '../config.ts';
import type { Game } from '../game.ts';
import { clamp01, oval, type Ctx } from './draw.ts';
import { puffSprite, bloom, smooth } from './paint.ts';
import { drawBossWreck } from './wreck.ts';

export const bossPhase = (b: Boss) => (b.hp > 8 ? 1 : b.hp > 4 ? 2 : 3);

/** Burst beats of the death sequence on clearAge (mirrors Track D's BOSS_BURSTS timing). */
const BURST_TIMES = [0.133, 0.333, 0.533, 0.733, 0.95] as const;
export const CROWN_POP = 0.14;
export const BODY_BURST = 0.95;

/** Boss reveal beats on stage age: eyes flicker on, the furnace catches in a flare, fully lit after. */
const REVEAL = { eyesOn: 0.12, eyesFull: 0.3, ignite: 0.34, flarePeak: 0.46, lit: 0.56 } as const;

/** Cached armor (plus baked phase heat) for the current pose; the wheel, needle and glow are live. */
function bossArmorSprite(look: BossLook, scale: number) {
  const stomp = Math.round(look.stomp * 2) / 2, lift = Math.round(look.armLift / 2) * 2, heat = Math.round(look.vents * 4) / 4;
  const pose = look.pose === 'none' || look.poseK <= 0 ? 'n' : `${look.pose}${look.poseK}${look.dirX}${look.dirY}`;
  const key = `boss-${look.phase}-${look.crown ? 1 : 0}-${stomp}-${lift}-${heat}-${pose}`;
  return sprite(key, scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, c => {
    const posed = { ...look, stomp, armLift: lift };
    drawBossArmor(c, posed);
    if (heat > 0) {
      // Heat creeping up the lower hull from phase 2.
      c.globalCompositeOperation = 'source-atop';
      const g = c.createLinearGradient(0, 38, 0, -24);
      g.addColorStop(0, `rgba(255,70,30,${0.42 * heat})`);
      g.addColorStop(1, 'rgba(255,70,30,0)');
      c.fillStyle = g;
      c.fillRect(-66, -24, 132, 64);
      c.globalCompositeOperation = 'source-over';
    }
    // Braced / raised feet stand in front of the crouched barrel, cold steel against the hot hull.
    for (const f of bossRig(posed).feet) if (f.front) drawBossFoot(c, f);
  }, bossSprites, 24);
}

function bossLookFor(game: Game, b: Boss, dying: number): BossLook {
  const t = game.time;
  const phase = bossPhase(b);
  const moving = Math.hypot(b.x - b.previousX, b.y - b.previousY) > 0.01;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && b.hp > 0 && stageAge < STAGING.bossIntro ? stageAge : -1;
  const [dirX, dirY] = DIRECTIONS[b.direction];
  const look: BossLook = {
    phase, t, stomp: moving ? Math.sin(t * 15) : 0, armLift: 0,
    eyes: 1, furnace: b.state === 'telegraph' && b.attack === 'forge' ? 1.2 : 1,
    cracks: phase >= 2 ? 1 : 0, vents: phase >= 2 ? (phase === 3 ? 1 : 0.7) : 0,
    crown: true, lookX: Math.sign(game.player.x - b.x) * 2, dim: 0, flash: null, flashAlpha: 0,
    flare: 0, backlight: 0,
    pose: 'none', poseK: 0, dirX, dirY, bodyX: 0, bodyY: 0, jaw: 0, squint: 0,
  };
  if (dying < 0 && intro < 0) {
    // Each attack winds up in its own anticipation pose, snapping in over the first ~0.12 s.
    if (b.state === 'telegraph') {
      const duration = b.attack === 'forge' ? BOSS.forgeWarning : b.attack === 'kick' ? BOSS.kickWarning : BOSS.chargeWarning;
      look.pose = b.attack;
      look.poseK = smooth(0, 0.12, duration - b.timer);
    } else if (b.state === 'flight') {
      // The forged bombs leave the fists: arms come down as they fly.
      look.pose = 'forge';
      look.poseK = clamp01(b.timer / BOSS.flight);
    } else if (b.state === 'rush' && b.attack === 'charge') {
      look.pose = 'charge';
      look.poseK = 0.5;
    }
    // Three pose steps keep the armor sprite cache small (each pose is one baked sprite).
    look.poseK = Math.round(look.poseK * 2) / 2;
    if (look.poseK <= 0) look.pose = 'none';
    const k = look.poseK;
    if (look.pose === 'charge') {
      // Crouch low and lean into the lane.
      look.bodyX = dirX * 7 * k;
      look.bodyY = (5 + Math.max(0, dirY) * 3) * k;
      look.squint = k;
      look.stomp = 0;
    } else if (look.pose === 'forge') {
      look.bodyY = -3 * k;
      look.jaw = k;
      look.furnace = 1.2 + 0.5 * k;
      look.stomp = 0;
    } else if (look.pose === 'kick') {
      look.bodyX = -kickSide(look) * 5 * k;
      look.bodyY = 2 * k;
      look.squint = 0.5 * k;
      look.stomp = 0;
    }
  }
  if (intro >= 0) {
    // Power-up: dark hulk -> eyes flicker on -> the furnace catches in a bright flare beat -> the
    // whole King stands lit (crown and stacks crisp) from ~0.55 s while the title card plays.
    const R = REVEAL;
    const flicker = intro < R.ignite ? (Math.sin(intro * 70) > 0.2 ? 1 : 0.2) : 1;
    look.eyes = smooth(R.eyesOn, R.eyesFull, intro) * flicker;
    look.flare = intro < R.flarePeak ? smooth(R.ignite, R.flarePeak, intro) : Math.exp(-(intro - R.flarePeak) * 15);
    look.furnace = smooth(R.ignite, R.flarePeak, intro) * (1 + 0.3 * look.flare);
    look.dim = 1 - smooth(R.ignite + 0.04, R.lit, intro);
    look.backlight = smooth(R.ignite, R.flarePeak, intro) * (1 - smooth(1.0, STAGING.bossIntro, intro));
    if (look.flare > 0.04) { look.flash = '#ffe2b0'; look.flashAlpha = 0.45 * look.flare; }
    look.stomp = 0;
  }
  if (dying >= 0) {
    look.crown = dying < CROWN_POP;
    look.cracks = 1;
    look.vents = 1;
    look.eyes = Math.sin(t * 50) > -0.3 ? 1 : 0.3;
    look.furnace = 1.3;
    look.armLift = 6 * Math.sin(dying * 40);
    look.stomp = 0;
    const k = Math.floor(dying / 0.045) % 3;
    look.flash = k === 0 ? '#fff4dc' : k === 1 ? '#ff7a1a' : null;
    look.flashAlpha = k === 0 ? 0.85 : 0.55;
  } else if (b.invulnerability > BOSS.invulnerability - 0.12) {
    const age = BOSS.invulnerability - b.invulnerability;
    look.flash = age < 0.06 ? '#fff4dc' : '#ff8a3a';
    look.flashAlpha = age < 0.06 ? 0.9 : 0.55;
  } else if (b.phaseFlash > 0) {
    look.flash = '#ff8a3a';
    look.flashAlpha = 0.5 * (b.phaseFlash / 0.35);
  }
  return look;
}

/** The King is drawn a little larger than its 30-unit collision body; feet sit at FEET below center. */
export const BOSS_SCALE = 1.08;
export const FEET = 36;

export function drawBoss(ctx: Ctx, game: Game, b: Boss, bx: number, by: number) {
  const dying = b.hp <= 0 ? Math.max(0, game.clearAge) : -1;
  if (dying >= BODY_BURST) { drawBossWreck(ctx, game, bx, by, dying); return; }
  const t = game.time;
  const look = bossLookFor(game, b, dying);
  // Body offsets: lean into attacks, phase-3 rattle, death jitter and swelling.
  let ox = 0, oy = 0, sx = BOSS_SCALE, sy = BOSS_SCALE, rot = 0;
  const [ddx, ddy] = DIRECTIONS[b.direction];
  const pk = look.poseK;
  if (look.pose === 'charge') {
    // Squat, wide and rattling with held pressure, the whole frame tipped toward the lane.
    ox = ddx * 4 * pk + Math.sin(t * 60) * 1.4 * pk;
    oy = ddy * 3 * pk + Math.cos(t * 55) * 1.1 * pk;
    rot = ddx * 0.12 * pk;
    sx *= 1 + 0.06 * pk; sy *= 1 - 0.07 * pk;
  } else if (look.pose === 'kick') {
    rot = -kickSide(look) * 0.07 * pk;
  } else if (look.pose === 'forge') {
    sy *= 1 + 0.04 * pk;
  } else if (b.state === 'recover') {
    oy = 2;
  }
  if (look.phase === 3 && dying < 0) {
    ox += Math.sin(t * 71) * 1.3;
    oy += Math.cos(t * 63) * 1;
    const throb = 1 + 0.03 * Math.abs(Math.sin(t * 9));
    sx *= throb; sy *= throb;
  }
  if (b.invulnerability > BOSS.invulnerability - 0.2 && dying < 0) {
    const k = clamp01(1 - (BOSS.invulnerability - b.invulnerability) / 0.2);
    sx *= 1 + 0.08 * k; sy *= 1 - 0.08 * k;
  }
  if (dying >= 0) {
    const a = 2 + 6 * clamp01(dying / BODY_BURST);
    ox += (Math.sin(dying * 131.7) + Math.sin(dying * 57.3)) * a * 0.5;
    oy += (Math.cos(dying * 113.1) + Math.sin(dying * 71.9)) * a * 0.5;
    const swell = 1 + 0.24 * clamp01(dying / BODY_BURST) ** 2 + 0.03 * Math.sin(dying * 45);
    sx *= swell; sy *= swell;
    // Each burst beat jolts the hull.
    for (const at of BURST_TIMES) if (dying >= at && dying < at + 0.06) { sx *= 1.05; sy *= 0.96; }
  }
  const pressure = dying >= 0 ? 1 : 1 - b.hp / BOSS.hp;
  const armor = bossArmorSprite(look, deviceScale(ctx, BOSS_SCALE));
  const x = bx + ox, y = by + oy;
  oval(ctx, bx, by + FEET, 56 * sx, 15, P.shadow);
  if (look.backlight > 0) {
    // Reveal: furnace light floods the wall and floor behind the King so the crown, stacks and
    // shoulder spikes stand out as a crisp dark-ink silhouette against a warm glow.
    const k = look.backlight;
    bloom(ctx, x, y - 44 * sy, 150 * sx, '#ff9a3a', 0.34 * k + 0.4 * look.flare);
    bloom(ctx, x, y - 88 * sy, 70 * sx, '#ffd58a', 0.22 * k + 0.3 * look.flare);
  }
  if (look.dim > 0 || look.flash) {
    // Composite in a layer so dimming and flashes act on the whole silhouette.
    const layer = bossCanvas(deviceScale(ctx, sx));
    const c = layer.ctx;
    blit(c, armor, 0, 0);
    drawBossWheel(c, look);
    if (look.dim > 0) {
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = `rgba(8,6,9,${0.86 * look.dim})`;
      c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER);
      c.globalCompositeOperation = 'source-over';
    }
    drawBossEmissive(c, look, pressure, dying >= 0 ? 1 : 0);
    if (look.flash) {
      c.globalCompositeOperation = 'source-atop';
      c.globalAlpha = look.flashAlpha;
      c.fillStyle = look.flash;
      c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    ctx.save();
    ctx.translate(x, y + FEET);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.drawImage(layer.canvas, -LAYER / 2, -LAYER / 2 - FEET, LAYER, LAYER);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(x, y + FEET);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.translate(0, -FEET);
    blit(ctx, armor, 0, 0);
    drawBossWheel(ctx, look);
    drawBossEmissive(ctx, look, pressure, dying >= 0 ? 1 : 0);
    ctx.restore();
  }
  // Upper-body point (boss-local, before the crouch/lean offset) to world space.
  const cr = Math.cos(rot), sn = Math.sin(rot);
  const at: At = (lx, ly) => {
    const ux = (lx + look.bodyX) * sx, uy = (ly + look.bodyY - FEET) * sy;
    return [x + ux * cr - uy * sn, y + FEET + ux * sn + uy * cr];
  };
  // Light blooms on the emissive parts.
  if (look.eyes > 0) {
    const eye = look.phase === 1 ? '#ffc35a' : look.phase === 2 ? '#ff9a2a' : '#ff3a2a';
    const e = clamp01(look.eyes) * (1 - 0.25 * look.squint);
    bloom(ctx, ...at(-18 + look.lookX, KB.eyeY + look.squint * 2), 22, eye, 0.75 * e);
    bloom(ctx, ...at(18 + look.lookX, KB.eyeY + look.squint * 2), 22, eye, 0.75 * e);
  }
  bloom(ctx, ...at(0, KB.mouthY), 46, '#ff8a2a', 0.5 * clamp01(look.furnace));
  if (look.jaw > 0) {
    // Forge wind-up: the open furnace blazes white-hot.
    bloom(ctx, ...at(0, KB.mouthY + 6), 74, '#ffc46a', 0.6 * look.jaw);
    bloom(ctx, ...at(0, KB.mouthY + 6), 34, '#fff6e0', 0.85 * look.jaw);
  }
  if (look.flare > 0.02) {
    // Ignition beat: the furnace catches with a white-hot burst through the grate and eyes.
    bloom(ctx, ...at(0, KB.mouthY), 60 + 70 * look.flare, '#ffc46a', 0.75 * look.flare);
    bloom(ctx, ...at(0, KB.mouthY), 28, '#fff2d0', 0.8 * look.flare);
  }
  if (look.phase === 3) {
    // The bared core and the snapped stack's mouth throw hot light.
    const pulse = 0.85 + 0.15 * Math.sin(t * 11);
    bloom(ctx, ...at(CORE.x, CORE.y), 44, '#ff9a3a', 0.6 * pulse);
    bloom(ctx, ...at(CORE.x, CORE.y), 18, '#fff2d0', 0.7 * pulse);
    bloom(ctx, ...at(SNAP.x, SNAP.y), 26, '#ff8a2a', 0.6 * pulse);
  } else if (look.cracks > 0) {
    bloom(ctx, ...at(-21, -40), 16, '#ff6a2a', 0.35);
    bloom(ctx, ...at(29, -16), 16, '#ff6a2a', 0.35);
  }
  drawBossSteam(ctx, game, b, look, at, dying);
}
type At = (lx: number, ly: number) => [number, number];

function drawBossSteam(ctx: Ctx, game: Game, b: Boss, look: BossLook, at: At, dying: number) {
  const t = game.time;
  const stageAge = game.time - game.stageStartedAt;
  const intro = game.stage === 2 && b.hp > 0 && stageAge < STAGING.bossIntro ? stageAge : -1;
  const alpha = ctx.globalAlpha;
  const puff = (x: number, y: number, r: number, a: number, color: string = P.steam) => {
    if (a <= 0.01) return;
    ctx.globalAlpha = Math.min(1, a) * alpha;
    ctx.drawImage(puffSprite(color), x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
  };
  // Chimney smoke (phase 3: the right stack vents from its snapped stub).
  const stacks: [number, number][] = [[-38.5, -96], look.phase === 3 ? [SNAP.x, SNAP.y - 2] : [38, -106]];
  if (look.phase === 3 && dying < 0) {
    // The snapped stub hisses a ragged jet, leaning off the bent pipe, dark smoke over hot steam.
    const [mx, my] = at(SNAP.x, SNAP.y - 2);
    for (let k = 0; k < 5; k++) {
      const u = (t * 2.2 + k / 5) % 1;
      puff(mx - u * 10 + Math.sin(u * 8 + k) * 3, my - 3 - u * 34, 3.5 + u * 9, (1 - u) * 0.75, k % 2 ? '#6c7278' : '#d8dde0');
    }
  }
  const rate = intro >= 0 ? 0.6 : 0.9 + look.phase * 0.35 + (dying >= 0 ? 2 : 0);
  // During the reveal only small, thin puffs leave the stack tops: nothing veils the face or crown.
  const smokeOn = (intro >= 0 ? smooth(0.5, 0.8, intro) * 0.55 : 1) * (look.pose === 'charge' ? 1 - look.poseK : 1);
  const size = intro >= 0 ? 0.6 : 1;
  const smoke = look.phase === 3 || dying >= 0 ? '#8f969c' : P.steam;
  for (const [i, [sxp, syp]] of stacks.entries()) {
    const [mx, my] = at(sxp, syp);
    for (let k = 0; k < 3; k++) {
      const u = (t * rate + k / 3 + i * 0.17) % 1;
      puff(mx + Math.sin(u * 6 + k + i) * 4, my - u * 36, (4 + u * 10) * size, (1 - u) * 0.6 * smokeOn, smoke);
    }
  }
  if (look.pose === 'charge') {
    // Charge wind-up: both stacks vent hard, dense white jets driven straight up from glowing mouths,
    // and the braced feet scuff grit off the floor.
    const k = look.poseK;
    for (const [i, [sxp, syp]] of stacks.entries()) {
      const [mx, my] = at(sxp, syp - 2);
      bloom(ctx, mx, my, 26, '#ffd08a', 0.7 * k);
      for (let n = 0; n < 10; n++) {
        const u = (t * 3.4 + n / 10 + i * 0.37) % 1;
        puff(mx + Math.sin(u * 9 + n + i * 2) * (1 + u * 6), my - 2 - u * 70, 5.5 + u * 13, (1 - u * u) * k, '#f6fafc');
      }
      // Hot white core of the jet right at the stack mouth.
      puff(mx, my - 6, 6, 0.95 * k, '#ffffff');
    }
    const [gx, gy] = at(0, FEET - look.bodyY);
    for (const side of [-1, 1]) {
      for (let n = 0; n < 3; n++) {
        const u = (t * 2.6 + n / 3 + (side > 0 ? 0.5 : 0)) % 1;
        puff(gx + side * (42 + u * 22), gy - 2 - u * 8, 3 + u * 6, (1 - u) * 0.55 * k, '#8a7f78');
      }
    }
  }
  // Intro: each stack coughs once as the furnace catches.
  if (intro >= 0) {
    for (const [when, ax, ay] of [[0.5, -38.5, -96], [0.58, 38, -106]] as const) {
      const u = (intro - when) / 0.45;
      if (u < 0 || u > 1) continue;
      for (let k = 0; k < 3; k++) {
        const d = u * (18 + k * 7);
        const [mx, my] = at(ax, ay);
        puff(mx + Math.sin(k * 2.1) * 3, my - d, 3.5 + u * 6 + k, (1 - u) * 0.6);
      }
    }
  }
  // Charge wind-up: the side vents blast continuously.
  if (look.pose === 'charge') {
    for (const side of [-1, 1]) {
      const [vx, vy] = at(side * 43, 2);
      for (let k = 0; k < 4; k++) {
        const u = (t * 3 + k / 4 + (side > 0 ? 0.13 : 0)) % 1;
        puff(vx + side * (6 + u * 40), vy - u * 12, 3.5 + u * 9, (1 - u) * 0.8 * look.poseK, '#f4f8fa');
      }
    }
  }
  // Phase 2+: periodic steam jets from the side vents.
  if (look.vents > 0 && intro < 0 && look.pose !== 'charge') {
    const period = look.phase === 3 ? 0.9 : 1.6;
    const u = ((t + 0.3) % period) / 0.5;
    if (u < 1) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const d = 8 + u * (30 + k * 9);
          const [vx, vy] = at(side * 43, 0);
          puff(vx + side * d, vy - k * 2 - u * 8, 3.5 + u * 7 + k, (1 - u) * 0.7);
        }
      }
    }
  }
  // Phase 3 / dying: steam hissing from the cracks.
  if (look.cracks > 0) {
    for (const [cx, cy, s] of [[-37, 6, -1], [30, -14, 1], [-20, -46, -0.3]] as const) {
      for (let k = 0; k < 2; k++) {
        const u = (t * 2.4 + k * 0.5 + cx * 0.01) % 1;
        const [hx, hy] = at(cx, cy);
        puff(hx + s * u * 18, hy - u * 18, 2.5 + u * 6, (1 - u) * 0.55);
      }
    }
  }
  ctx.globalAlpha = alpha;
}
