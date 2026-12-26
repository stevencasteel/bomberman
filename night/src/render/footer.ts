/** Footer: controls, run clock, system keys. */
import { CONFIG as C, LABELS, PALETTE as P, type Action, type Direction } from '../config.ts';
import type { Game } from '../game.ts';
import type { Input } from '../input.ts';
import { formatTime, ARENA_TOP, cachedGradient, cachedLayer, INK, measure, say, span, STAGE_ACCENT, strokeRound, vgrad, well } from './banner.ts';
import { ARENA_H, ARENA_W, box, clamp01, disc, FOOTER_Y, lerp, poly, type Ctx } from './draw.ts';
import { bandBackground, cabinets, furnaceHeat } from './hud.ts';
import { crownGlyph, keycap } from './icons.ts';
import { resultPanelUp } from './overlays.ts';

export function drawFooter(ctx: Ctx, game: Game, input: Input) {
  ctx.save();
  const y = FOOTER_Y;
  ctx.fillStyle = cachedGradient('footShadow', () => vgrad(ctx, y - 12, y, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.5)']]));
  ctx.fillRect(0, y - 12, ARENA_W, 12);
  const keys = (['up', 'left', 'down', 'right', 'bomb', 'detonate'] as const).map(a => (input.down(a) ? 1 : 0)).join('');
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - (game.time - game.hintStarted));
  const key = [
    cabinets, game.stage, keys, Math.round(teach * 30), Math.round(calloutAlpha(game) * 30), game.remote, game.soundEnabled,
    cabinets ? '' : formatTime(game.finalTime ?? game.time), cabinets || game.bestTime === null ? '-' : formatTime(game.bestTime),
    Math.round(furnaceHeat(game) * 30), resultPanelUp(game),
  ].join('|');
  cachedLayer(ctx, 'footer', 0, y, C.size, C.hud, key, c => paintFooter(c, game, input));
  teachCallout(ctx, game, input);
  ctx.restore();
  ctx.letterSpacing = '0px';
}

/** The Stoker's sprite (pilot flame included) reaches this far above its center. */
const PLAYER_HEAD = 61;
const CALLOUT_H = 30, CALLOUT_TAIL = 8;

/** Opacity of the opening teach bubble (0 when it is not up); the footer steps back while it shows. */
function calloutAlpha(game: Game) {
  if (game.stage !== 1 || game.clearAge >= 0 || game.dead) return 0;
  const age = game.time - game.hintStarted;
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - age);
  const bombed = game.placed && game.placementAge < age;
  return teach * span(age, 0.1, 0.4) * (bombed ? 1 - span(game.placementAge, 0.25, 0.55) : 1);
}

/**
 * Opening teach: a speech bubble with the controls' keycaps that points at the Stoker in stage 1
 * (no camera there, so arena coords + the HUD offset are screen coords). It shares the footer's teach
 * window and bows out once a bomb has gone down since the hint started; it sits above the Stoker (or
 * below near the top wall) and never covers it.
 */
function teachCallout(ctx: Ctx, game: Game, input: Input) {
  const alpha = calloutAlpha(game);
  if (alpha <= 0.01) return;

  // Content: ← ↑ ↓ → MOVE · X BLOW (· C WHISTLE once it is found).
  const cap = 17, capH = 16, capGap = 2;
  const items: { w: number; draw: (x: number, y: number) => void }[] = [];
  const word = (label: string, color: string) => {
    const w = measure(ctx, label, 12, 800, 1);
    items.push({ w, draw: (x, y) => say(ctx, label, x, y + 12.5, 12, color, 'left', 800, 1) });
  };
  const key = (glyph: string | Direction, action: 'left' | 'up' | 'down' | 'right' | 'bomb' | 'detonate', w = cap) =>
    items.push({ w, draw: (x, y) => keycap(ctx, x, y + 0.5, w, capH, input.down(action), glyph, 11) });
  const space = (w: number) => items.push({ w, draw: () => undefined });
  const dot = () => items.push({ w: 14, draw: (x, y) => disc(ctx, x + 7, y + 8.5, 1.6, '#5fd4c8') });
  if (input.touched) { word('DRAG TO WALK', '#e3eeea'); dot(); word('TAP TO BLOW YOUR TOP', '#e3eeea'); }
  else {
    for (const [i, d] of (['left', 'up', 'down', 'right'] as const).entries()) { if (i) space(capGap); key(d, d); }
    space(6); word('MOVE', '#e3eeea');
    dot();
    key(LABELS.bomb, 'bomb', 19); space(6); word('BLOW YOUR TOP', '#e3eeea');
  }
  if (game.remote && !input.touched) { dot(); key(LABELS.detonate, 'detonate', 19); space(6); word('WHISTLE', P.pickupRemote); }
  const padX = 9;
  const w = items.reduce((t, it) => t + it.w, 0) + padX * 2;
  const h = CALLOUT_H;

  const px = game.player.x, py = ARENA_TOP + game.player.y;
  const above = py - PLAYER_HEAD - CALLOUT_TAIL - h >= ARENA_TOP + C.tile;
  const by = above ? py - PLAYER_HEAD - CALLOUT_TAIL - h : py + 30 + CALLOUT_TAIL;
  const bx = Math.max(C.tile + 4, Math.min(ARENA_W - C.tile - 4 - w, px - w / 2));
  const tx = Math.max(bx + 14, Math.min(bx + w - 14, px));
  const accent = STAGE_ACCENT[1];

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ARENA_TOP, ARENA_W, ARENA_H);
  ctx.clip();
  ctx.globalAlpha = alpha;
  const outline = () => {
    ctx.beginPath();
    ctx.roundRect(bx, by, w, h, 7);
    if (above) { ctx.moveTo(tx - 7, by + h); ctx.lineTo(tx, by + h + CALLOUT_TAIL); ctx.lineTo(tx + 7, by + h); }
    else { ctx.moveTo(tx - 7, by); ctx.lineTo(tx, by - CALLOUT_TAIL); ctx.lineTo(tx + 7, by); }
  };
  // Drop shadow, soft accent halo, body, then the accent rim drawn over the tail seam.
  ctx.save();
  ctx.translate(0, 3);
  outline();
  ctx.fillStyle = '#00000066';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.shadowColor = `${accent}88`;
  ctx.shadowBlur = 12;
  outline();
  ctx.fillStyle = '#0b141bf2';
  ctx.fill();
  ctx.restore();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(bx + 0.75, by + 0.75, w - 1.5, h - 1.5, 6.25);
  ctx.stroke();
  // Re-fill the tail over the rim so it reads as one shape, then outline the tail's two edges.
  const tipY = above ? by + h + CALLOUT_TAIL : by - CALLOUT_TAIL, baseY = above ? by + h - 1.5 : by + 1.5;
  poly(ctx, [tx - 7, baseY, tx, tipY, tx + 7, baseY], '#0b141b');
  ctx.beginPath();
  ctx.moveTo(tx - 7.5, baseY + (above ? 0.75 : -0.75)); ctx.lineTo(tx, tipY); ctx.lineTo(tx + 7.5, baseY + (above ? 0.75 : -0.75));
  ctx.stroke();
  box(ctx, bx + 8, by + (above ? 0 : h - 2), w - 16, 2, accent, 1);
  let x = bx + padX;
  const cy = by + (h - capH) / 2 - 1;
  for (const it of items) { it.draw(x, cy); x += it.w; }
  ctx.restore();
  ctx.letterSpacing = '0px';
}

const footerKeys: [number, number, Action][] = [];
/** Which of the footer's keys is under this x, for fingers and mice. */
export const footerKeyAt = (x: number): Action | null => footerKeys.find(([l, r]) => x >= l && x <= r)?.[2] ?? null;

function paintFooter(ctx: Ctx, game: Game, input: Input) {
  const y = FOOTER_Y;
  bandBackground(ctx, y, false, game.stage, furnaceHeat(game));

  // Controls: a readable legend. In stage 1 the bubble over the Stoker is the one teacher, so the
  // footer's controls are gone entirely while it shows (they fade back in as it bows out); in the
  // furnace (H brings the hint back) the footer teaches.
  const age = game.time - game.hintStarted;
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - age);
  const away = game.stage === 1 ? calloutAlpha(game) : 0;
  const shown = 1 - away;
  if (shown > 0.01) {
    ctx.globalAlpha = shown * (game.stage === 1 ? 0.78 : lerp(0.78, 1, teach));
    const kx = 12, ky = y + 6;
    if (input.touched) {
      say(ctx, 'DRAG TO WALK', kx, y + 21, 11, '#d6e5e4', 'left', 800, 0.8);
      say(ctx, game.remote ? 'TAP TO BLOW · 2ND FINGER WHISTLES' : 'TAP TO BLOW', kx, y + 38, 11, '#d6e5e4', 'left', 800, 0.8);
    } else {
    keycap(ctx, kx + 22, ky, 20, 17, input.down('up'), 'up');
    keycap(ctx, kx, ky + 19, 20, 17, input.down('left'), 'left');
    keycap(ctx, kx + 22, ky + 19, 20, 17, input.down('down'), 'down');
    keycap(ctx, kx + 44, ky + 19, 20, 17, input.down('right'), 'right');
    const legend = '#d6e5e4';
    say(ctx, 'MOVE', kx + 72, y + 30, 12, legend, 'left', 800, 1);
    keycap(ctx, kx + 116, y + 10, 28, 26, input.down('bomb'), LABELS.bomb, 15);
    say(ctx, 'BLOW', kx + 150, y + 30, 12, legend, 'left', 800, 1);
    ctx.globalAlpha = shown;
    if (game.remote) {
      keycap(ctx, kx + 198, y + 10, 28, 26, input.down('detonate'), LABELS.detonate, 15);
      say(ctx, 'WHISTLE', kx + 232, y + 30, 11, P.pickupRemote, 'left', 800, 0.5);
    }
    }
    ctx.globalAlpha = 1;
  }

  // Run clock (and best, once there is one). While a result panel shows the times, the footer
  // states the outcome instead of repeating them.
  const time = game.finalTime ?? game.time;
  const tx = 318;
  if (resultPanelUp(game)) {
    const boss = game.stage === 2;
    const accent = boss ? P.gold : STAGE_ACCENT[1];
    const label = boss ? 'SHIFT OVER' : 'FLOOR CLEARED';
    well(ctx, tx, y + 8, 190, 34, 5);
    strokeRound(ctx, tx + 0.75, y + 8.75, 188.5, 32.5, 5, `${accent}99`, 1.5);
    disc(ctx, tx + 20, y + 25, 9, INK);
    disc(ctx, tx + 20, y + 25, 7.5, accent);
    ctx.strokeStyle = '#1a1206';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(tx + 16.2, y + 25.2); ctx.lineTo(tx + 19.2, y + 28.2); ctx.lineTo(tx + 24.2, y + 21.8);
    ctx.stroke();
    say(ctx, label, tx + 107, y + 30, 14, accent, 'center', 800, 2);
  } else if (!cabinets) {
    // No cabinets on this window: the footer carries the run clock (and best).
    well(ctx, tx, y + 8, 92, 34, 5);
    say(ctx, 'TIME', tx + 8, y + 21, 11, '#b3c7cb', 'left', 800, 1.5);
    say(ctx, formatTime(time), tx + 84, y + 38, 17, '#f2f7f4', 'right', 800, 0.5);
    if (game.bestTime !== null) {
      const bx = tx + 98;
      well(ctx, bx, y + 8, 92, 34, 5);
      crownGlyph(ctx, bx + 13, y + 17.5, P.gold);
      say(ctx, 'BEST', bx + 25, y + 21, 11, '#c9ad76', 'left', 800, 1.5);
      say(ctx, formatTime(game.bestTime), bx + 84, y + 38, 17, P.gold, 'right', 800, 0.5);
    }
  }

  // System keys, right-aligned.
  const sys: [string, string, string][] = [
    [LABELS.rooms, 'ROOMS', '#b3c7cb'],
    [LABELS.hint, 'HELP', '#b3c7cb'],
    [LABELS.mute, game.soundEnabled ? 'SOUND' : 'MUTED', game.soundEnabled ? '#b3c7cb' : P.alert],
    [LABELS.restart, 'RESET', '#b3c7cb'],
  ];
  let sx = C.size - 10;
  footerKeys.length = 0;
  for (let i = sys.length - 1; i >= 0; i--) {
    const [key, label, color] = sys[i], right = sx;
    sx -= measure(ctx, label, 11, 700, 0.5);
    say(ctx, label, sx, y + 29, 11, color, 'left', 700, 0.5);
    const wide = key.length > 1 ? 28 : 18;
    sx -= wide + 4;
    keycap(ctx, sx, y + 15, wide, 18, key === LABELS.mute && !game.soundEnabled, key, wide > 18 ? 9.5 : 11);
    footerKeys.push([sx - 5, right + 5, (['rooms', 'hint', 'mute', 'restart'] as const)[i]]);
    sx -= 11;
  }
}
