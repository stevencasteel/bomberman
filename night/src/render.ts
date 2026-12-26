import type { Effects } from './feedback.ts';
import { CONFIG as C, PALETTE as P, STAGING, THEMES } from './config.ts';
import type { Game } from './game.ts';
import type { Input } from './input.ts';
import { type Ctx, ARENA_W, ARENA_H, clamp01, lerp, clipPlayfield } from './render/draw.ts';
import { beginWorldFrame, observeWorld } from './render/memory.ts';
import { drawFloor, drawBlocks } from './render/arena.ts';
import { drawDangerPreview, drawLethalOutline } from './render/footprints.ts';
import { drawFlames, drawSmoke, drawDebris } from './render/flames.ts';
import { drawFlameBloom, drawFloorLight, drawLighting } from './render/light.ts';
import { drawAftermath, drawVignette } from './render/aftermath.ts';
import { drawActors } from './render/actors.ts';
import { drawPickup } from './render/pickups.ts';
import { drawBossFloorWarnings, drawBossOverlays } from './render/telegraphs.ts';
import { drawHud } from './render/hud.ts';
import { drawFooter } from './render/footer.ts';
import { drawOverlays } from './render/overlays.ts';
import { drawFutures, drawSoot, drawSteam, drawSteamLight, drawSteamPuffs } from './art/steam.ts';

const smooth = (k: number) => k * k * (3 - 2 * k);

/** Most the intro push-in may zoom; it eases back to 1.0 by the end of the intro beat. */
const INTRO_ZOOM = 1.08;
/** Screen rows the intro letterbox may cover at the top and bottom of the arena. */
const INTRO_BARS = 24;

type Box = { x0: number; y0: number; x1: number; y1: number };
/** The player's body with a ~48 px safety margin: every camera move keeps this in frame. */
function playerBox(game: Game, alpha: number): Box {
  const p = game.player;
  const x = lerp(p.previousX, p.x, alpha), y = lerp(p.previousY, p.y, alpha);
  return { x0: x - 48, y0: y - 72, x1: x + 48, y1: y + 44 };
}

/**
 * World camera: a framed push-in during the boss intro (King and player both in view), a slow push
 * and burst punches through his death; every move is constrained to keep the player in frame.
 */
function camera(game: Game, alpha: number, effects: Effects) {
  let zoom = 1, fx = ARENA_W / 2, fy = ARENA_H / 2, bars = 0, centered = false;
  const b = game.boss;
  const keep: Box[] = [playerBox(game, alpha)];
  if (game.stage === 2 && b) {
    const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
    const king: Box = { x0: bx - 80, y0: by - 116, x1: bx + 80, y1: by + 56 };
    const age = game.time - game.stageStartedAt;
    if (game.clearAge < 0 && age < STAGING.bossIntro) {
      const k = clamp01(age / STAGING.bossIntro);
      zoom = 1 + (INTRO_ZOOM - 1) * (1 - smooth(k));
      bars = INTRO_BARS;
      keep.push(king);
      const all = union(keep);
      // Horizontally centred on the arena (no lopsided crop); vertically framed on King + player.
      fx = ARENA_W / 2; fy = (all.y0 + all.y1) / 2;
      centered = true;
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
  // Never zoom so far that the kept boxes can't fit (clear of any letterbox), then slide the view
  // to contain them.
  const all = union(keep);
  zoom = Math.max(1, Math.min(zoom, ARENA_W / Math.max(1, all.x1 - all.x0), (ARENA_H - 2 * bars) / Math.max(1, all.y1 - all.y0)));
  // A centred frame must hold the kept boxes symmetrically, so the view never has to slide sideways.
  if (centered) zoom = Math.max(1, Math.min(zoom, (ARENA_W / 2) / Math.max(1, ARENA_W / 2 - all.x0, all.x1 - ARENA_W / 2)));
  const vw = ARENA_W / zoom, vh = ARENA_H / zoom, m = bars / zoom;
  let x = fx - vw / 2, y = fy - vh / 2;
  x = Math.min(Math.max(x, all.x1 - vw), all.x0);
  y = Math.min(Math.max(y, all.y1 - vh + m), all.y0 - m);
  x = Math.max(0, Math.min(ARENA_W - vw, x));
  y = Math.max(0, Math.min(ARENA_H - vh, y));
  return { zoom, x, y };
}

function union(list: Box[]): Box {
  const out = { ...list[0] };
  for (const b of list) { out.x0 = Math.min(out.x0, b.x0); out.y0 = Math.min(out.y0, b.y0); out.x1 = Math.max(out.x1, b.x1); out.y1 = Math.max(out.y1, b.y1); }
  return out;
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

  drawFloor(ctx, game);
  drawBlocks(ctx, game);
  // Vignette darkens only the static set; threats, fire and actors stay at full strength.
  drawVignette(ctx, game);
  // Fire light pools on the floor before anything stands on it.
  drawFloorLight(ctx, game, alpha);
  drawSoot(ctx, game, alpha);
  drawFutures(ctx, game, alpha);
  drawDangerPreview(ctx, game);
  if (game.boss) drawBossFloorWarnings(ctx, game, game.boss, alpha);
  // Lethal tiles stay outlined on top of the King's hazard-yellow lanes.
  drawLethalOutline(ctx, game);
  for (const pickup of game.pickups) if (pickup.visible) drawPickup(ctx, game, pickup);
  // Fire, its smoke, bloom and debris stay inside the playfield (never over the wall frame).
  ctx.save();
  clipPlayfield(ctx);
  drawSmoke(ctx, game, 'under');
  drawFlames(ctx, game);
  drawFlameBloom(ctx, game);
  drawSteam(ctx, game, alpha);
  drawSmoke(ctx, game, 'over');
  drawDebris(ctx, game, theme);
  effects.drawGround(ctx);
  ctx.restore();
  drawSteamLight(ctx, game, alpha);
  // Characters draw after all fire light so anyone standing in a blast stays crisp.
  drawActors(ctx, game, alpha);
  ctx.save();
  clipPlayfield(ctx);
  drawAftermath(ctx, game, alpha);
  drawSteamPuffs(ctx, game, alpha);
  ctx.restore();
  if (game.boss) drawBossOverlays(ctx, game, game.boss, alpha);
  drawLighting(ctx, game, alpha);
  ctx.save();
  clipPlayfield(ctx);
  effects.draw(ctx);
  ctx.restore();
  effects.drawPopups(ctx);

  // Screen-space (unzoomed) arena treatments.
  ctx.setTransform(base);
  ctx.translate(shake.x * 0.5, C.hud + shake.y * 0.5);
  effects.drawFlash(ctx, ARENA_W, ARENA_H);
  ctx.restore();

  drawHud(ctx, game, theme);
  drawFooter(ctx, game, input);
  drawOverlays(ctx, game, suspended);
}
