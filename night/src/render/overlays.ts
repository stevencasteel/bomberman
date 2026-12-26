/** Overlays: boss-intro shutters + title card, clear/victory panels, notices, respawn. */
import { CONFIG as C, LABELS, PALETTE as P, STAGING } from '../config.ts';
import { FLOORS, KING_FLOOR } from '../floors.ts';
import { PICKED, type Game } from '../game.ts';
import { formatTime, ARENA_BOTTOM, ARENA_TOP, banner, cachedLayer, easeIn, easeOut, easeOutBack, headline, measure, MID, say, span, sparkle, STAGE_ACCENT, strokeRound, sweep, vgrad, well, X_RED } from './banner.ts';
import { ARENA_H, ARENA_W, box, clamp01, disc, lerp, poly, TAU, type Ctx } from './draw.ts';
import { crownGlyph, keycap } from './icons.ts';

/** Boss-intro shutter height: slim enough to sit over the border wall rows only. */
const SHUTTER = 22;
/** Room under/over each shutter for the light its accent edge spills into the arena. */
const SHUTTER_SPILL = 12;

/**
 * Boss-intro shutters: slim machined bars that slide out from under the HUD and the footer (flush, no
 * gap) and cover only the arena's border wall rows. open runs 0 -> 1.
 */
function letterbox(ctx: Ctx, open: number, accent: string) {
  if (open <= 0.01) return;
  const shift = (1 - open) * (SHUTTER + SHUTTER_SPILL);
  const h = SHUTTER + SHUTTER_SPILL;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  cachedLayer(ctx, 'shutterTop', 0, ARENA_TOP, ARENA_W, h, accent,
    c => paintShutter(c, ARENA_TOP, true, accent), 0, ARENA_TOP - shift);
  cachedLayer(ctx, 'shutterBottom', 0, ARENA_BOTTOM - h, ARENA_W, h, accent,
    c => paintShutter(c, ARENA_BOTTOM - h, false, accent), 0, ARENA_BOTTOM - h + shift);
  ctx.restore();
}

function paintShutter(ctx: Ctx, y0: number, top: boolean, accent: string) {
  const y = top ? y0 : y0 + SHUTTER_SPILL;
  const inner = top ? y + SHUTTER : y;
  // Light the accent edge spills onto the arena, under a short contact shadow.
  const spillY = top ? inner : inner - SHUTTER_SPILL;
  ctx.fillStyle = vgrad(ctx, spillY, spillY + SHUTTER_SPILL, top
    ? [[0, '#000000a0'], [0.18, `${accent}38`], [1, `${accent}00`]]
    : [[0, `${accent}00`], [0.82, `${accent}38`], [1, '#000000a0']]);
  ctx.fillRect(0, spillY, ARENA_W, SHUTTER_SPILL);
  // Body: the HUD band's steel continuing into the arena, lit from the accent edge.
  ctx.fillStyle = vgrad(ctx, y, y + SHUTTER, top
    ? [[0, '#0a1218'], [0.55, '#0e1a21'], [1, '#16232b']]
    : [[0, '#16232b'], [0.45, '#0e1a21'], [1, '#0a1218']]);
  ctx.fillRect(0, y, ARENA_W, SHUTTER);
  ctx.fillStyle = vgrad(ctx, y, y + SHUTTER, top
    ? [[0, `${accent}00`], [1, `${accent}22`]]
    : [[0, `${accent}22`], [1, `${accent}00`]]);
  ctx.fillRect(0, y, ARENA_W, SHUTTER);
  // Machined grain, matching the HUD band.
  ctx.fillStyle = '#ffffff07';
  for (let gx = 3; gx < ARENA_W; gx += 6) ctx.fillRect(gx, y + 3, 1, SHUTTER - 7);
  // Accent edge: dark lip, then a bright line that peaks at the center.
  box(ctx, 0, top ? inner - 3.5 : inner, ARENA_W, 3.5, '#04080b');
  const line = ctx.createLinearGradient(0, 0, ARENA_W, 0);
  line.addColorStop(0, `${accent}66`); line.addColorStop(0.5, '#ffd2a6'); line.addColorStop(1, `${accent}66`);
  ctx.fillStyle = accent;
  ctx.fillRect(0, top ? inner - 2 : inner + 0.5, ARENA_W, 1.5);
  ctx.fillStyle = line;
  ctx.fillRect(ARENA_W * 0.2, top ? inner - 2 : inner + 0.5, ARENA_W * 0.6, 1.5);
  // Bolts and engraved cinematic captions.
  const mid = top ? y + SHUTTER / 2 - 1.5 : y + SHUTTER / 2 + 1.5;
  for (const bx of [10, ARENA_W - 10]) {
    disc(ctx, bx, mid, 2.4, '#04080b');
    disc(ctx, bx - 0.3, mid - 0.3, 1.5, '#4a5a62');
  }
  const caption = top ? ['LAST ORDERS', 'FLOOR 05 / 05'] : ['DOORS SEALED', 'PRESSURE RISING'];
  for (const [i, label] of caption.entries()) {
    const tx = i === 0 ? 32 : ARENA_W - 24 - measure(ctx, label, 11, 800, 2.5);
    poly(ctx, [tx - 8, mid - 3.5, tx - 4.5, mid, tx - 8, mid + 3.5, tx - 11.5, mid], accent);
    say(ctx, label, tx, mid + 4, 11, '#d9a581', 'left', 800, 2.5);
  }
}

/** Intro title plate: a riveted furnace nameplate under a crown medallion, centered below the King. */
const CARD_CY = 446, CARD_W = 508, CARD_H = 108, CARD_TOP = 106, CARD_BOTTOM = 86;

function bossTitleCard(ctx: Ctx, game: Game, stageAge: number) {
  const inT = span(stageAge, 0.08, 0.42);
  const outT = span(stageAge, 1.22, STAGING.bossIntro - 0.04);
  if (inT <= 0 || outT >= 1) return;
  const wipe = easeOut(inT);
  const fade = 1 - easeIn(outT);
  const cy = CARD_CY;
  const spacing = lerp(16, 3, easeOut(span(stageAge, 0.08, 0.55)));
  const shine = span(stageAge, 0.45, 1.05);
  // The medallion lands with a small overshoot once the plate is open.
  const pop = easeOutBack(span(stageAge, 0.22, 0.48));
  ctx.save();
  ctx.globalAlpha = fade;
  const half = ARENA_W / 2 * wipe;
  ctx.beginPath();
  ctx.rect(MID - half, cy - CARD_TOP, half * 2, CARD_TOP + CARD_BOTTOM);
  ctx.clip();
  cachedLayer(ctx, 'titleCard', 0, cy - CARD_TOP, ARENA_W, CARD_TOP + CARD_BOTTOM,
    `${Math.round(spacing * 8)}|${Math.round(shine * 45)}|${Math.round(pop * 30)}`,
    c => paintTitleCard(c, cy, spacing, shine, pop));
  ctx.restore();
  void game;
}

function chamfer(ctx: Ctx, x: number, y: number, w: number, h: number, k: number) {
  ctx.beginPath();
  ctx.moveTo(x + k, y); ctx.lineTo(x + w - k, y); ctx.lineTo(x + w, y + k); ctx.lineTo(x + w, y + h - k);
  ctx.lineTo(x + w - k, y + h); ctx.lineTo(x + k, y + h); ctx.lineTo(x, y + h - k); ctx.lineTo(x, y + k);
  ctx.closePath();
}

function paintTitleCard(ctx: Ctx, cy: number, spacing: number, shine: number, pop: number) {
  const w = CARD_W, h = CARD_H, x = MID - w / 2, y = cy - h / 2 + 8, k = 16;
  // Furnace light pooled behind the plate (the room stays visible around it).
  // An ellipse that fades out inside the layer, so no edge of it ever shows.
  ctx.save();
  ctx.translate(MID, cy);
  ctx.scale(1, 0.27);
  const halo = ctx.createRadialGradient(0, 0, 10, 0, 0, w * 0.62);
  halo.addColorStop(0, 'rgba(255,120,40,0.36)'); halo.addColorStop(0.55, 'rgba(255,90,30,0.13)'); halo.addColorStop(1, 'rgba(255,90,30,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-w * 0.62, -w * 0.62, w * 1.24, w * 1.24);
  ctx.restore();
  // Wings: short pointed stubs on the plate's flanks. They stay inside the plate's own column (the
  // crates beside it start 10 px out), so the card never sits on the arena's crates.
  for (const s of [-1, 1]) {
    const root = s < 0 ? x : x + w, tip = root + s * 8;
    const fin = [root, cy - 7, tip, cy + 4, root, cy + 15];
    poly(ctx, fin.map((v, i) => (i % 2 ? v + 1.5 : v)), '#05080a');
    poly(ctx, fin, '#3a2620');
    poly(ctx, [root, cy - 7, tip, cy + 4, root, cy + 4], '#5a3a2c');
    poly(ctx, [tip + s * -0.5, cy + 4, root + s * 2, cy + 1, root + s * 2, cy + 7], 'rgba(255,138,60,0.95)');
  }
  // Plate: drop shadow, hot glowing rim, dark furnace-steel face.
  ctx.save();
  chamfer(ctx, x, y + 6, w, h, k);
  ctx.fillStyle = '#000000a0';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.shadowColor = 'rgba(255,110,40,0.85)';
  ctx.shadowBlur = 22;
  chamfer(ctx, x - 3, y - 3, w + 6, h + 6, k + 1.5);
  ctx.fillStyle = '#ff8a3c';
  ctx.fill();
  ctx.restore();
  chamfer(ctx, x - 1.5, y - 1.5, w + 3, h + 3, k + 0.75);
  ctx.fillStyle = vgrad(ctx, y, y + h, [[0, '#ffd2a6'], [0.35, '#ff8a3c'], [1, '#b8461c']]);
  ctx.fill();
  chamfer(ctx, x + 1.5, y + 1.5, w - 3, h - 3, k - 0.75);
  ctx.fillStyle = vgrad(ctx, y, y + h, [[0, '#2c1914'], [0.45, '#1a0e0c'], [1, '#0d0706']]);
  ctx.fill();
  // Ember heat rising from the plate's lower edge, brushed grain, inner engraved line.
  ctx.save();
  chamfer(ctx, x + 1.5, y + 1.5, w - 3, h - 3, k - 0.75);
  ctx.clip();
  ctx.fillStyle = vgrad(ctx, y + h - 34, y + h, [[0, 'rgba(255,90,30,0)'], [1, 'rgba(255,90,30,0.28)']]);
  ctx.fillRect(x, y + h - 34, w, 34);
  ctx.fillStyle = '#ffffff07';
  for (let gx = x + 4; gx < x + w; gx += 5) ctx.fillRect(gx, y + 4, 1, h - 8);
  ctx.restore();
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = 'rgba(255,170,110,0.32)';
  ctx.lineWidth = 1;
  chamfer(ctx, x + 6.5, y + 6.5, w - 13, h - 13, k - 4);
  ctx.stroke();
  // Rivets at the chamfers.
  for (const [rx, ry] of [[x + 14, y + 12], [x + w - 14, y + 12], [x + 14, y + h - 12], [x + w - 14, y + h - 12]]) {
    disc(ctx, rx, ry, 3, '#05080a');
    disc(ctx, rx - 0.4, ry - 0.4, 2, '#c2774a');
    disc(ctx, rx - 0.9, ry - 0.9, 0.8, '#ffd9b8');
  }

  // Kicker with flanking rules.
  const kicker = 'FLOOR 05 · THE FURNACE';
  const ky = y + 37;
  const kw = measure(ctx, kicker, 12, 800, 4);
  say(ctx, kicker, MID, ky, 12, '#ffc79a', 'center', 800, 4);
  for (const s of [-1, 1]) {
    const x0 = MID + s * (kw / 2 + 12), x1 = MID + s * (w / 2 - 34);
    box(ctx, Math.min(x0, x1), ky - 5, Math.abs(x1 - x0), 1.5, '#ff8a3c88');
    poly(ctx, [x0, ky - 8.5, x0 + s * 3.5, ky - 4.25, x0, ky, x0 - s * 3.5, ky - 4.25], '#ff8a3c');
  }

  // The name, tracking in from wide spacing.
  const ty = y + 80;
  const face = vgrad(ctx, ty - 36, ty + 2, [[0, '#fffbe8'], [0.3, '#ffe08a'], [0.62, '#ff8a3c'], [1, '#c2321c']]);
  ctx.save();
  ctx.shadowColor = 'rgba(255,120,40,0.7)';
  ctx.shadowBlur = 16;
  headline(ctx, 'THE BOILER KING', MID, ty, 44, face, spacing, '#1a0804', 7);
  ctx.restore();
  headline(ctx, 'THE BOILER KING', MID, ty, 44, face, spacing, '#1a0804', 7);
  sweep(ctx, 'THE BOILER KING', MID, ty, 44, spacing, shine, 0.75);

  // Crown medallion riding the plate's top edge.
  if (pop > 0) {
    ctx.save();
    ctx.translate(MID, y - 6);
    ctx.scale(pop, pop);
    ctx.save();
    ctx.shadowColor = 'rgba(255,170,60,0.9)';
    ctx.shadowBlur = 18;
    disc(ctx, 0, 0, 30.5, '#ff8a3c');
    ctx.restore();
    disc(ctx, 0, 0, 30, '#05080a');
    ctx.fillStyle = vgrad(ctx, -28, 28, [[0, '#ffe7b0'], [0.45, '#f2b84b'], [1, '#a8601a']]);
    ctx.beginPath(); ctx.arc(0, 0, 28, 0, TAU); ctx.fill();
    disc(ctx, 0, 0, 24, '#05080a');
    ctx.fillStyle = vgrad(ctx, -23, 23, [[0, '#4a2619'], [1, '#160b09']]);
    ctx.beginPath(); ctx.arc(0, 0, 23, 0, TAU); ctx.fill();
    for (let i = 0; i < 12; i++) {
      const a = TAU * i / 12;
      disc(ctx, Math.cos(a) * 26, Math.sin(a) * 26, 1.1, '#7a4214');
    }
    ctx.scale(2.2, 2.2);
    crownGlyph(ctx, 0, 1.2, P.gold);
    ctx.restore();
  }

  // Call to action chip on the plate's lower edge.
  const cta = 'CHAIN HIM TO BITS';
  const cw = measure(ctx, cta, 12, 800, 2.5) + 50;
  const chipY = y + h - 12;
  banner(ctx, MID - cw / 2, chipY, cw, 26, '#ff8a3c', 5);
  keycap(ctx, MID - cw / 2 + 8, chipY + 5, 18, 17, false, LABELS.bomb, 11);
  say(ctx, cta, MID - cw / 2 + 34, chipY + 18, 12, '#ffe6cf', 'left', 800, 2.5);
}

/** True while a clear/victory result panel is on screen (it carries the run's times). */
export function resultPanelUp(game: Game) {
  if (game.clearAge < 0) return false;
  return game.stage === 2 ? game.clearAge >= STAGING.victoryBanner : game.clearAge >= 0.02;
}

type PanelSpec = {
  accent: string; kicker: string; title: string; face: (c: Ctx, y: number) => CanvasGradient; subtitle: string;
  subtitleColor: string; t: number; shine: number; sash?: number;
};
/** Compact result panel: short enough to sit in the lower arena (or under the HUD) without hiding the player. */
const PANEL_W = 520, PANEL_H = 132, PANEL_GAP = 20;
/** The player's sprite reaches this far below its center (feet, ground ring), plus breathing room. */
const PLAYER_FOOT = 40;

/**
 * Where the result panel rests: bottom-anchored in the arena by default; when the player stands in
 * the lower arena it flips to just under the HUD, so the panel never covers the player.
 */
function resultPanelPlacement(game: Game) {
  const low = ARENA_BOTTOM - PANEL_GAP - PANEL_H;
  const feet = ARENA_TOP + game.player.y + PLAYER_FOOT;
  return feet < low ? { y: low, from: 1 } : { y: ARENA_TOP + 14, from: -1 };
}

/** Clear/victory panel: slides in from its nearer edge and rests clear of the player. */
function resultPanel(
  ctx: Ctx, game: Game, spec: PanelSpec, stats: (c: Ctx, x: number, y: number, w: number) => void, statsKey: string,
) {
  if (spec.t <= 0) return;
  const w = PANEL_W, h = PANEL_H;
  const x = MID - w / 2;
  const place = resultPanelPlacement(game);
  const rest = place.y;
  const slide = (1 - easeOutBack(spec.t)) * 44 * place.from;
  const key = [
    rest, Math.round(spec.shine * 45), spec.sash === undefined ? -1 : Math.round(spec.sash * 45),
    spec.sash === undefined ? 0 : Math.floor(game.time * 15), statsKey,
  ].join('|');
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  ctx.globalAlpha = clamp01(spec.t * 3);
  cachedLayer(ctx, `panel:${spec.title}`, x - 14, rest - 12, w + 28, h + 28, key,
    c => paintPanel(c, game, spec, stats, x, rest, w, h), x - 14, rest - 12 + slide);
  ctx.restore();
}

function paintPanel(
  ctx: Ctx, game: Game, spec: PanelSpec, stats: (c: Ctx, x: number, y: number, w: number) => void,
  x: number, y: number, w: number, h: number,
) {
  // Outer glow in the accent.
  ctx.globalAlpha = 0.35;
  strokeRound(ctx, x - 3, y - 3, w + 6, h + 6, 9, spec.accent, 2);
  ctx.globalAlpha = 1;
  banner(ctx, x, y, w, h, spec.accent, 6);
  // Corner rivets.
  for (const [cx, cy] of [[x + 9, y + 11], [x + w - 9, y + 11], [x + 9, y + h - 9], [x + w - 9, y + h - 9]]) {
    disc(ctx, cx, cy, 2.2, '#04080b');
    disc(ctx, cx - 0.3, cy - 0.3, 1.4, `${spec.accent}aa`);
  }
  // Kicker flanked by sparkles.
  const kw = measure(ctx, spec.kicker, 11, 800, 5);
  say(ctx, spec.kicker, MID, y + 21, 11, spec.accent, 'center', 800, 5);
  sparkle(ctx, MID - kw / 2 - 14, y + 17, 4.5, spec.accent);
  sparkle(ctx, MID + kw / 2 + 14, y + 17, 4.5, spec.accent);
  // Title.
  const ty = y + 52;
  headline(ctx, spec.title, MID, ty, 29, spec.face(ctx, ty), 2, '#05090c', 5.5);
  sweep(ctx, spec.title, MID, ty, 29, 2, spec.shine, 0.75);
  // Subtitle with rules.
  const sw = measure(ctx, spec.subtitle, 11, 800, 4);
  say(ctx, spec.subtitle, MID, y + 72, 11, spec.subtitleColor, 'center', 800, 4);
  for (const s of [-1, 1]) box(ctx, MID + s * (sw / 2 + 12) - (s < 0 ? 60 : 0), y + 67.5, 60, 1.5, `${spec.accent}66`);
  stats(ctx, x, y + 84, w);
  if (spec.sash !== undefined) cornerSash(ctx, x, y, w, h, spec.sash, game.time);
}

/** NEW BEST: a gold sash across the panel's top-right corner. */
function cornerSash(ctx: Ctx, x: number, y: number, w: number, h: number, pop: number, time: number) {
  if (pop <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.clip();
  ctx.translate(x + w, y);
  ctx.rotate(Math.PI / 4);
  const d = 35 + (1 - easeOutBack(pop)) * -28;
  ctx.globalAlpha *= clamp01(pop * 3);
  box(ctx, -90, d - 11, 180, 22, '#00000080');
  box(ctx, -90, d - 10, 180, 20, vgrad(ctx, d - 10, d + 10, [[0, '#fff3c4'], [0.45, '#ffd27d'], [1, '#d38f2c']]));
  box(ctx, -90, d - 10, 180, 1.5, '#fffbe8');
  box(ctx, -90, d + 8.5, 180, 1.5, '#7a4a12');
  say(ctx, 'NEW BEST', 0, d + 4, 11, '#3a2306', 'center', 800, 1);
  sweep(ctx, 'NEW BEST', 0, d + 4, 11, 1, (time * 0.7) % 1.6, 0.8);
  ctx.restore();
  const tw = time * 5;
  sparkle(ctx, x + w - 58, y + 10, 3.6 + Math.sin(tw) * 1.2, '#fff6cf');
  sparkle(ctx, x + w - 10, y + 60, 3 + Math.cos(tw * 1.3) * 1.1, '#fff6cf');
}

/** One-row readout: caption left, value right, both comfortably above the minimum type size. */
function statWell(ctx: Ctx, x: number, y: number, w: number, label: string, value: string, color: string, labelColor: string) {
  well(ctx, x, y, w, 34, 5);
  say(ctx, label, x + 11, y + 21.5, 11, labelColor, 'left', 800, 1.5);
  say(ctx, value, x + w - 11, y + 24.5, 19, color, 'right', 800, 0.5);
}

function noticeColor(notice: string) {
  if (notice.startsWith('RIVAL A')) return P.rivalA;
  if (notice.startsWith('RIVAL B')) return P.rivalB;
  if (notice === PICKED.bomb) return '#7df2d0';
  if (notice === PICKED.fire) return P.pickupFire;
  if (notice.startsWith('SPEED')) return P.pickupSpeed;
  if (notice.startsWith('LIFE')) return P.pickupHeart;
  if (notice.startsWith('REMOTE')) return P.pickupRemote;
  if (notice.includes('BOSS')) return STAGE_ACCENT[2];
  return P.notice;
}

/** A tab that drops out from under the HUD band; never over the arena's bottom wall. */
function hudTab(ctx: Ctx, label: string, accent: string, drop: number, alpha: number, progress = -1, textColor = '#eef6f2') {
  if (alpha <= 0 || drop <= 0) return;
  const tw = measure(ctx, label, 12, 800, 1.5);
  const w = tw + 36, h = progress >= 0 ? 32 : 28;
  const x = MID - w / 2;
  const y = ARENA_TOP - h + h * easeOut(drop);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  ctx.globalAlpha = alpha;
  banner(ctx, x, y, w, h, accent, [0, 0, 6, 6]);
  sparkle(ctx, x + 12, y + 16, 4, accent);
  say(ctx, label, x + 22, y + 19.5, 12, textColor, 'left', 800, 1.5);
  if (progress >= 0) {
    box(ctx, x + 10, y + h - 7, w - 20, 3, '#1b2830', 1.5);
    box(ctx, x + 10, y + h - 7, (w - 20) * clamp01(progress), 3, accent, 1.5);
  }
  ctx.restore();
}

export function drawOverlays(ctx: Ctx, game: Game, suspended: boolean) {
  ctx.save();
  const stageAge = game.time - game.stageStartedAt;
  const introLive = game.stage === 2 && !!game.boss && game.clearAge < 0 && stageAge < STAGING.bossIntro;

  // Boss intro: letterbox + title card.
  if (introLive) {
    const open = easeOut(span(stageAge, 0, 0.3)) * (1 - easeIn(span(stageAge, 1.28, STAGING.bossIntro)));
    letterbox(ctx, open, STAGE_ACCENT[2]);
    bossTitleCard(ctx, game, stageAge);
  }

  if (game.clearAge >= 0) {
    if (game.stage === 2) {
      // The death sequence plays full-frame (no letterbox); then the victory panel clear of the player.
      const t = span(game.clearAge, STAGING.victoryBanner, STAGING.victoryBanner + 0.24);
      const runTime = game.finalTime ?? game.time;
      const best = game.bestTime ?? runTime;
      const left = clamp01((game.clearAge - STAGING.victoryBanner) / (STAGING.victoryHold - STAGING.victoryBanner));
      resultPanel(ctx, game, {
        accent: P.gold,
        kicker: 'VICTORY',
        title: 'BOILER KING DEFEATED',
        face: (c, y) => vgrad(c, y - 26, y + 4, [[0, '#fffbe8'], [0.4, '#ffe08a'], [0.75, '#f0a43a'], [1, '#b8661c']]),
        subtitle: `BIGGEST CHAIN ×${game.bestChain}`,
        subtitleColor: '#ffe0b2',
        t,
        shine: span(game.clearAge, STAGING.victoryBanner + 0.12, STAGING.victoryBanner + 0.75),
        sash: game.newBest ? span(game.clearAge, STAGING.victoryBanner + 0.08, STAGING.victoryBanner + 0.3) : undefined,
      }, (c, x, y, w) => {
        statWell(c, x + 20, y, 170, 'RUN TIME', formatTime(runTime), '#f4f8f5', '#9bb2b7');
        statWell(c, x + 198, y, 170, 'BEST', formatTime(best), P.gold, '#c9ad76');
        if (game.newBest) strokeRound(c, x + 198.5, y + 0.5, 169, 33, 5, P.gold, 1.5);
        // Next run countdown with the instant-restart key.
        const kx = x + 382;
        keycap(c, kx, y + 1, 22, 20, false, LABELS.restart, 12);
        say(c, 'NEW RUN', kx + 30, y + 15.5, 11, '#c6d6d8', 'left', 800, 1.5);
        box(c, kx, y + 28, w - (kx - x) - 20, 4, '#1b2830', 2);
        box(c, kx, y + 28, (w - (kx - x) - 20) * left, 4, P.gold, 2);
      }, `${formatTime(runTime)}|${formatTime(best)}|${game.newBest}|${Math.round(left * 120)}`);
    } else {
      const t = span(game.clearAge, 0.02, 0.26);
      const go = clamp01(game.clearAge / 1.1);
      resultPanel(ctx, game, {
        accent: STAGE_ACCENT[1],
        kicker: `FLOOR 0${game.floor}`,
        title: 'ALL CLEAR',
        face: (c, y) => vgrad(c, y - 26, y + 4, [[0, '#ffffff'], [0.45, '#c9fbf0'], [1, '#5fd4c8']]),
        subtitle: game.floor + 1 === KING_FLOOR ? 'HE HEARD YOU COMING' : `BIGGEST CHAIN ×${game.bestChain}`,
        subtitleColor: '#ffb07a',
        t,
        shine: span(game.clearAge, 0.15, 0.8),
      }, (c, x, y, w) => {
        statWell(c, x + 20, y, 170, 'TIME', formatTime(game.time), '#f4f8f5', '#9bb2b7');
        const kx = x + 210;
        say(c, `NEXT · ${game.floor + 1 === KING_FLOOR ? 'THE FURNACE' : FLOORS[game.floor].name}`, kx, y + 15.5, 11, '#ffb07a', 'left', 800, 1.5);
        box(c, kx, y + 26, w - (kx - x) - 20, 4, '#1b2830', 2);
        box(c, kx, y + 26, (w - (kx - x) - 20) * go, 4, '#ff8a3c', 2);
      }, `${game.floor}|${formatTime(game.time)}|${Math.round(go * 120)}`);
    }
  } else if (game.dead) {
    const out = game.lives === 0;
    const k = clamp01(game.deathAge / C.respawnDelay);
    const pulse = out && Math.sin(game.time * 22) > 0;
    hudTab(ctx, out ? 'OUT OF KETTLES · SAME FLOOR AGAIN' : 'ANOTHER KETTLE', out ? X_RED : P.alert, span(game.deathAge, 0, 0.12), 1, k, out ? (pulse ? '#ffffff' : '#ffb4a8') : '#ffe6c8');
  } else if (game.time < game.noticeUntil && game.notice && !introLive) {
    const duration = game.notice === 'CHAINS HURT HIM MOST' ? 3 : 2;
    let start = game.noticeUntil - duration;
    if (game.stage === 2 && game.notice === 'CHAINS HURT HIM MOST') start = Math.max(start, game.stageStartedAt + STAGING.bossIntro);
    const drop = span(game.time - start, 0, 0.2);
    const fade = clamp01((game.noticeUntil - game.time) / 0.3);
    hudTab(ctx, game.notice, noticeColor(game.notice), drop, fade);
  }

  if (suspended) {
    ctx.fillStyle = '#060b10b8';
    ctx.fillRect(0, ARENA_TOP, ARENA_W, ARENA_H);
    const cy = ARENA_TOP + ARENA_H / 2;
    banner(ctx, MID - 160, cy - 44, 320, 88, P.notice, 6);
    headline(ctx, 'PAUSED', MID, cy + 2, 28, '#eef6f2', 4, '#05090c', 5);
    say(ctx, 'CLICK TO GET BACK TO WORK', MID, cy + 28, 11, '#a9bfc3', 'center', 700, 1.5);
  }
  ctx.restore();
  ctx.letterSpacing = '0px';
}
