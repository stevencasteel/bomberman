/** Boss death: arena-wide light wash and the wreck venting steam. */
import { BOSS_BURSTS } from '../boss.ts';
import { PALETTE as P } from '../config.ts';
import type { Game } from '../game.ts';
import { ARENA_H, ARENA_W, clamp01, hash, lerp, sprite, type Ctx } from './draw.ts';

export const FINAL_BURST = BOSS_BURSTS[BOSS_BURSTS.length - 1][0];

/** Jets of steam venting from the wreck through the victory beat (clearAge ~1.0 -> 3.2). */
const WRECK_VENTS: [number, number, number, number][] = [
  // dx, dy, lean (px/s sideways), rate
  [-22, -34, -14, 1.3], [24, -30, 16, 1.15], [0, 6, 4, 0.9], [-34, 8, -22, 1.05], [36, 10, 20, 0.95],
];
export function drawAftermath(ctx: Ctx, game: Game, alpha: number) {
  const b = game.boss;
  if (!b || b.hp > 0 || game.clearAge < 0.9) return;
  const k = game.clearAge;
  const env = clamp01((k - 0.9) / 0.3) * clamp01((3.4 - k) / 0.8);
  if (env <= 0) return;
  const bx = lerp(b.previousX, b.x, alpha), by = lerp(b.previousY, b.y, alpha);
  const steam = sprite(P.steam, 'puff'), grey = sprite('#aab6ba', 'puff');
  for (let v = 0; v < WRECK_VENTS.length; v++) {
    const [dx, dy, lean, rate] = WRECK_VENTS[v];
    // Each vent sputters: pressure surges on its own rhythm.
    const surge = 0.6 + 0.4 * Math.sin(k * (5 + v) + v * 1.7);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const u = (k * rate + i / n + hash(v, i, 5) * 0.08) % 1;
      const born = k - u / rate;
      if (born < 0.95) continue;
      const x = bx + dx + lean * u * 1.4 + Math.sin(u * 5 + v + i) * 5 * u;
      const y = by + dy - u * (62 + 18 * hash(v, i, 6));
      const r = 5 + u * 18;
      const a = env * surge * (1 - u) ** 1.4 * clamp01(u / 0.08) * 0.26;
      ctx.globalAlpha = a;
      ctx.drawImage(i % 3 ? steam : grey, x - r, y - r, r * 2, r * 2);
    }
  }
  ctx.globalAlpha = 1;
}

let vignetteCache: { ctx: Ctx; stage: number; gradient: CanvasGradient } | null = null;
export function drawVignette(ctx: Ctx, game: Game) {
  if (!vignetteCache || vignetteCache.ctx !== ctx || vignetteCache.stage !== game.stage) {
    const two = game.stage === 2;
    const g = ctx.createRadialGradient(ARENA_W / 2, ARENA_H / 2 - (two ? 40 : 0), two ? 170 : 230, ARENA_W / 2, ARENA_H / 2, two ? 500 : 540);
    g.addColorStop(0, 'rgba(5,10,16,0)');
    g.addColorStop(1, two ? 'rgba(22,4,2,0.5)' : 'rgba(2,8,14,0.5)');
    vignetteCache = { ctx, stage: game.stage, gradient: g };
  }
  ctx.fillStyle = vignetteCache.gradient;
  ctx.fillRect(-10, -10, ARENA_W + 20, ARENA_H + 20);
}
