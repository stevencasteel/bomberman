import {
  CONFIG as C, LABELS, PALETTE as P, type Direction, type Theme,
} from '../config';
import type { Game } from '../game';
import type { Input } from '../input';
import { BOSS } from '../boss';
import { type Ctx, ARENA_W, ARENA_H, FOOTER_Y, box, disc, text, clamp01 } from './draw';
import { drawPickupIcon, bossPhase } from './actors';

export function formatTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

// ---------------------------------------------------------------------------------------------
// HUD, footer and overlays
// ---------------------------------------------------------------------------------------------

function drawHelmet(ctx: Ctx, x: number, y: number, filled: boolean, alarm: number) {
  if (filled) {
    box(ctx, x - 8, y - 7, 16, 14, P.playerShade, 6);
    box(ctx, x - 8, y - 8, 16, 13, P.player, 5);
    box(ctx, x - 5, y - 4, 10, 5, P.playerVisor, 2);
    disc(ctx, x, y - 10, 2.2, P.playerTrim);
  } else {
    ctx.strokeStyle = alarm > 0 ? `rgba(255,90,60,${0.5 + 0.5 * alarm})` : P.hudSlot;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - 7, y - 7, 14, 13, 5);
    ctx.stroke();
  }
}

export function drawHud(ctx: Ctx, game: Game, theme: Theme) {
  box(ctx, 0, 0, C.size, C.hud, P.hud);
  box(ctx, 0, C.hud - 2, C.size, 2, theme.accent);
  const boss = game.stage === 2;
  text(ctx, boss ? 'BOILER KING' : 'BOILERWORKS', 18, 24, 17, theme.title);
  text(ctx, boss ? '02 / THE FURNACE' : '01 / CLEAR THE FLOOR', 19, 38, 9, theme.subtitle);

  if (game.boss) {
    const b = game.boss;
    const phase = bossPhase(b);
    text(ctx, 'PRESSURE', 268, 21, 9, theme.subtitle);
    for (let i = 0; i < BOSS.hp; i++) {
      const x = 268 + i * 15;
      box(ctx, x, 26, 13, 12, P.hudSlot, 3);
      if (i < b.hp) box(ctx, x + 1, 27, 11, 10, phase === 3 ? P.bossFurnaceHot : phase === 2 ? P.bossFurnace : P.bossCrown, 2);
    }
  } else {
    const minions = game.minions.filter(m => !m.dead).length;
    const rivals = game.rivals.filter(r => r.hp > 0).length;
    text(ctx, 'ENEMIES', 268, 21, 9, theme.subtitle);
    for (let i = 0; i < game.minions.length; i++) {
      disc(ctx, 274 + i * 16, 32, 5.5, P.hudSlot);
      if (i < minions) disc(ctx, 274 + i * 16, 32, 4.5, P.minionA);
    }
    for (let i = 0; i < game.rivals.length; i++) {
      const alive = i < rivals;
      const x = 274 + (game.minions.length + i) * 16 + 4;
      box(ctx, x - 6, 26, 12, 12, P.hudSlot, 4);
      if (alive) box(ctx, x - 5, 27, 10, 10, i === 0 ? P.rivalA : P.rivalB, 3);
    }
  }

  const alarm = game.dead && game.lives === 0 ? 0.5 + 0.5 * Math.sin(game.time * 22) : 0;
  for (let i = 0; i < 3; i++) drawHelmet(ctx, 498 + i * 21, 26, i < game.lives, alarm);

  const available = game.capacity - game.bombs.filter(b => b.owner === 0).length;
  drawPickupIcon(ctx, 'bomb', 576, 24, P.pickupBomb, 0.75);
  text(ctx, `${available}/${game.capacity}`, 588, 29, 12, P.text);
  drawPickupIcon(ctx, game.remote ? 'remote' : 'fire', 640, 24, game.remote ? P.pickupRemote : P.pickupFire, 0.75);
  text(ctx, game.remote ? `${game.range}·C` : `${game.range}`, 652, 29, 12, P.text);
}

function keycap(ctx: Ctx, label: string, x: number, y: number, lit: boolean, w = 26) {
  box(ctx, x, y + 2, w, 25, '#0a1218', 5);
  box(ctx, x, y, w, 25, lit ? P.keycapLit : P.keycap, 5);
  text(ctx, label, x + w / 2, y + 18, 15, lit ? P.keycapTextLit : P.keycapText, 'center');
}

export function drawFooter(ctx: Ctx, game: Game, input: Input, theme: Theme) {
  const y = FOOTER_Y;
  box(ctx, 0, y, C.size, C.hud, P.hud);
  box(ctx, 0, y, C.size, 2, theme.accent);
  const age = game.time - game.hintStarted;
  const teach = clamp01((game.moved && game.placed ? 5 : 10) - age);
  if (teach > 0) {
    ctx.globalAlpha = teach;
    const dirs: Direction[] = ['left', 'up', 'down', 'right'];
    dirs.forEach((d, i) => keycap(ctx, LABELS[d], 14 + i * 29, y + 10, input.down(d)));
    text(ctx, 'MOVE', 134, y + 28, 11, P.textMuted);
    keycap(ctx, LABELS.bomb, 178, y + 10, input.down('bomb'));
    text(ctx, 'BOMB', 210, y + 28, 11, P.textMuted);
    ctx.globalAlpha = 1;
  }
  if (game.remote) {
    keycap(ctx, LABELS.detonate, 258, y + 10, input.down('detonate'));
    text(ctx, 'DETONATE', 290, y + 28, 11, P.pickupRemote);
  }
  const time = game.finalTime ?? game.time;
  text(ctx, 'TIME', 392, y + 22, 9, P.textMuted);
  text(ctx, formatTime(time), 392, y + 37, 14, P.text);
  if (game.bestTime !== null) {
    text(ctx, 'BEST', 466, y + 22, 9, P.textMuted);
    text(ctx, formatTime(game.bestTime), 466, y + 37, 14, P.gold);
  }
  text(ctx, 'H HELP', 560, y + 30, 10, P.textMuted);
  text(ctx, game.soundEnabled ? 'M SOUND' : 'M MUTED', 614, y + 30, 10, game.soundEnabled ? P.textMuted : P.alert);
  text(ctx, 'R RESET', 706, y + 30, 10, P.textMuted, 'right');
}

export function drawOverlays(ctx: Ctx, game: Game, suspended: boolean) {
  const cy = C.hud + ARENA_H / 2;
  if (game.clearAge >= 0) {
    const t = clamp01(game.clearAge / 0.25);
    const slide = (1 - t) * 16;
    ctx.globalAlpha = t;
    const tall = game.stage === 2;
    const h = tall ? 112 : 78;
    box(ctx, 160, cy - h / 2 + slide, 400, h, '#0c161ef2', 10);
    box(ctx, 160, cy - h / 2 + slide, 400, 3, game.stage === 2 ? P.bossFurnace : P.notice, [10, 10, 0, 0]);
    if (game.stage === 1) {
      text(ctx, 'ARENA CLEAR', 360, cy - 2 + slide, 26, P.text, 'center', 800);
      text(ctx, 'THE BOILER KING AWAITS', 360, cy + 22 + slide, 11, P.textMuted, 'center');
    } else {
      text(ctx, 'SLICE CLEAR', 360, cy - 18 + slide, 26, P.text, 'center', 800);
      text(ctx, `TIME ${formatTime(game.finalTime ?? game.time)}`, 360, cy + 10 + slide, 15, P.text, 'center');
      const best = game.newBest ? 'NEW BEST' : game.bestTime !== null ? `BEST ${formatTime(game.bestTime)}` : '';
      text(ctx, best, 360, cy + 34 + slide, 12, P.gold, 'center');
    }
    ctx.globalAlpha = 1;
  } else if (game.time < game.noticeUntil) {
    const fade = clamp01((game.noticeUntil - game.time) / 0.25);
    ctx.globalAlpha = fade;
    box(ctx, 160, C.hud + ARENA_H - 50, 400, 34, '#0c161eee', 8);
    text(ctx, game.notice, 360, C.hud + ARENA_H - 28, 14, P.notice, 'center');
    ctx.globalAlpha = 1;
  }
  if (game.dead) {
    box(ctx, 262, C.hud + 10, 196, 30, '#0c161eee', 6);
    text(ctx, game.lives ? 'RESPAWNING' : 'OUT OF LIVES · NEW RUN', 360, C.hud + 30, 12, P.alert, 'center');
  }
  if (suspended) {
    ctx.fillStyle = '#060b10b0';
    ctx.fillRect(0, C.hud, ARENA_W, ARENA_H);
    box(ctx, 220, cy - 38, 280, 76, '#0c161ef5', 10);
    text(ctx, 'PAUSED', 360, cy - 4, 24, P.text, 'center', 800);
    text(ctx, 'CLICK TO RETURN TO THE ARENA', 360, cy + 22, 11, P.textMuted, 'center');
  }
}
