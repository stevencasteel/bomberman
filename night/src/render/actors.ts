/** Actors (depth sorted by feet position). */
import { INK, pen } from '../../../shared/art/brush.ts';
import { drawEcho, drawHatch, drawHero } from '../art/steam.ts';
import type { Game } from '../game.ts';
import { drawBomb } from './bombs.ts';
import { ARENA_H, ARENA_W, lerp, type Ctx } from './draw.ts';
import { drawMinion } from './imps.ts';
import { drawBoss } from './king.ts';
import { drawRival } from './rivals.ts';

/**
 * Everything an actor paints (bodies, bombs, fuse sparks, HP bars) stays inside the arena frame: the
 * pipe header band (y < 16) and the outer rails belong to the wall, which actors stand in front of.
 */
const ACTOR_CLIP = { x0: 16, y0: 16, x1: ARENA_W - 16, y1: ARENA_H - 16 } as const;

export function drawActors(ctx: Ctx, game: Game, alpha: number) {
  const list: { y: number; draw: () => void }[] = [];
  /** Drawn after every body (HP bars under the feet must never be hidden by a neighbour). */
  const above: (() => void)[] = [];
  for (const bomb of game.bombs) {
    const p = game.bombPosition(bomb);
    list.push({ y: p.y, draw: () => drawBomb(ctx, game, bomb, p.x, p.y) });
  }
  for (const m of game.minions) {
    if (m.dead && m.deathAge >= 0.42) continue;
    if (m.hatch > 0) { list.push({ y: m.y - 40, draw: () => drawHatch(ctx, m.x, m.y, m.hatch, game.time) }); continue; }
    const x = lerp(m.previousX, m.x, alpha), y = lerp(m.previousY, m.y, alpha);
    list.push({ y: y + 1, draw: () => drawMinion(ctx, game, m, x, y) });
  }
  for (const r of game.rivals) {
    if (r.hp <= 0 && r.deathAge >= 0.5) continue;
    const x = lerp(r.previousX, r.x, alpha), y = lerp(r.previousY, r.y, alpha);
    // A rival reeling from a hit draws over every other body so the hit always reads.
    const reeling = r.hp > 0 && r.invulnerability > 0;
    list.push({ y: reeling ? 1e6 + y : y + 2, draw: () => drawRival(ctx, game, r, x, y, above) });
  }
  for (const e of game.echoes) list.push({ y: game.poseOf(e, game.tick + alpha).y, draw: () => drawEcho(ctx, game, e, alpha) });
  const p = game.player;
  const px = lerp(p.previousX, p.x, alpha), py = lerp(p.previousY, p.y, alpha);
  list.push({ y: py + 3, draw: () => drawHero(ctx, game, px, py) });
  if (game.boss) {
    const b = game.boss;
    const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
    list.push({ y: by + 6, draw: () => drawBoss(ctx, game, b, bx, by) });
  }
  list.sort((a, b) => a.y - b.y);
  ctx.save();
  ctx.beginPath();
  ctx.rect(ACTOR_CLIP.x0, ACTOR_CLIP.y0, ACTOR_CLIP.x1 - ACTOR_CLIP.x0, ACTOR_CLIP.y1 - ACTOR_CLIP.y0);
  ctx.clip();
  for (const item of list) item.draw();
  for (const draw of above) draw();
  ctx.restore();
  pen.ink = INK;
  pen.thicker = 0;
  pen.tint = null;
  pen.shift = 0;
}
