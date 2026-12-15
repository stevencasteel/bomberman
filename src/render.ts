import type { Effects } from './feedback';
import { CONFIG as C, PALETTE as P, STAGING, THEMES } from './config';
import type { Game } from './game';
import type { Input } from './input';
import { type Ctx, ARENA_W, ARENA_H, clamp01, lerp } from './render/draw';
import {
  beginWorldFrame, observeWorld, drawFloor, drawDangerPreview, drawBlocks, drawFlames, drawAftermath, drawDebris,
  drawFloorLight, drawLighting, drawVignette,
} from './render/world';
import { drawActors, drawPickup, drawBossFloorWarnings, drawBossOverlays } from './render/actors';
import { drawHud, drawFooter, drawOverlays } from './render/hud';

export { formatTime } from './render/hud';

const smooth = (k: number) => k * k * (3 - 2 * k);

/** World camera: push-in on the King during the intro, a slow push + punches through his death. */
function camera(game: Game, alpha: number, effects: Effects) {
  let zoom = 1, fx = ARENA_W / 2, fy = ARENA_H / 2;
  const b = game.boss;
  if (game.stage === 2 && b) {
    const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
    const age = game.time - game.stageStartedAt;
    if (game.clearAge < 0 && age < STAGING.bossIntro) {
      const k = clamp01((age / STAGING.bossIntro - 0.12) / 0.88);
      zoom = 1 + 0.18 * (1 - smooth(k));
      fx = bx; fy = by;
    }
    if (b.hp <= 0 && game.clearAge >= 0) {
      const k = game.clearAge;
      const push = k < STAGING.bossDeath
        ? 0.045 * smooth(clamp01(k / 0.45))
        : 0.045 * (1 - smooth(clamp01((k - STAGING.bossDeath) / 0.6)));
      if (push > 0) { zoom += push; fx = bx; fy = by; }
    }
  }
  const punch = effects.punch();
  if (punch.amount > 0) {
    const w = punch.amount / (zoom - 1 + punch.amount);
    fx = lerp(fx, punch.x, w); fy = lerp(fy, punch.y, w);
    zoom += punch.amount;
  }
  const vw = ARENA_W / zoom, vh = ARENA_H / zoom;
  const x = Math.max(0, Math.min(ARENA_W - vw, fx - vw / 2));
  const y = Math.max(0, Math.min(ARENA_H - vh, fy - vh / 2));
  return { zoom, x, y };
}

export function render(
  ctx: Ctx, game: Game, input: Input, alpha: number, suspended: boolean, effects: Effects,
) {
  const theme = THEMES[game.stage];
  const base = ctx.getTransform();
  beginWorldFrame(game, Math.hypot(base.a, base.b) || 1);
  effects.bindWorld(game, () => observeWorld(game));
  ctx.fillStyle = P.void;
  ctx.fillRect(0, 0, C.size, C.size);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, C.hud, ARENA_W, ARENA_H);
  ctx.clip();
  const shake = effects.shake();
  const cam = camera(game, alpha, effects);
  ctx.translate(shake.x, C.hud + shake.y);
  if (cam.zoom > 1.0005) {
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
  }

  drawFloor(ctx, game, theme);
  drawBlocks(ctx, game, theme);
  // Vignette darkens only the static set; threats, fire and actors stay at full strength.
  drawVignette(ctx, game);
  drawFloorLight(ctx, game, alpha);
  drawDangerPreview(ctx, game);
  if (game.boss) drawBossFloorWarnings(ctx, game, game.boss, alpha);
  for (const pickup of game.pickups) if (pickup.visible) drawPickup(ctx, game, pickup);
  drawFlames(ctx, game);
  drawDebris(ctx, game, theme);
  drawActors(ctx, game, alpha);
  drawAftermath(ctx, game);
  if (game.boss) drawBossOverlays(ctx, game, game.boss, alpha);
  drawLighting(ctx, game, theme, alpha);
  effects.draw(ctx);

  // Screen-space (unzoomed) arena treatments.
  ctx.setTransform(base);
  ctx.translate(shake.x * 0.5, C.hud + shake.y * 0.5);
  effects.drawFlash(ctx, ARENA_W, ARENA_H);
  ctx.restore();

  drawHud(ctx, game, theme);
  drawFooter(ctx, game, input, theme);
  drawOverlays(ctx, game, suspended);
}
