import type { Effects } from './feedback';
import { CONFIG as C, PALETTE as P, THEMES } from './config';
import type { Game } from './game';
import type { Input } from './input';
import { type Ctx, ARENA_W, ARENA_H } from './render/draw';
import {
  drawFloor, drawDangerPreview, drawBlocks, drawFlames, drawDebris, drawLighting, drawVignette,
} from './render/world';
import { drawActors, drawPickup, drawBossFloorWarnings, drawBossOverlays } from './render/actors';
import { drawHud, drawFooter, drawOverlays } from './render/hud';

export { formatTime } from './render/hud';

export function render(
  ctx: Ctx, game: Game, input: Input, alpha: number, suspended: boolean, effects: Effects,
) {
  const theme = THEMES[game.stage];
  ctx.fillStyle = P.void;
  ctx.fillRect(0, 0, C.size, C.size);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, C.hud, ARENA_W, ARENA_H);
  ctx.clip();
  const shake = effects.shake();
  ctx.translate(shake.x, C.hud + shake.y);

  drawFloor(ctx, game, theme);
  drawDangerPreview(ctx, game);
  drawBlocks(ctx, game, theme);
  if (game.boss) drawBossFloorWarnings(ctx, game, game.boss, alpha);
  for (const pickup of game.pickups) if (pickup.visible) drawPickup(ctx, game, pickup);
  drawFlames(ctx, game);
  drawDebris(ctx, game, theme);
  drawActors(ctx, game, alpha);
  if (game.boss) drawBossOverlays(ctx, game, game.boss, alpha);
  drawLighting(ctx, game, theme, alpha);
  effects.draw(ctx);
  drawVignette(ctx, game);
  ctx.restore();

  drawHud(ctx, game, theme);
  drawFooter(ctx, game, input, theme);
  drawOverlays(ctx, game, suspended);
}
