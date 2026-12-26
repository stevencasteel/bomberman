/** Light, hazard tape and other touches the whole cast shares. */
import { INK, pen } from '../../../shared/art/brush.ts';
import { clamp01, rgb, type Ctx } from './draw.ts';

const puffSprites = new Map<string, HTMLCanvasElement>();
/** Soft steam/smoke puff sprite (cached). */
export function puffSprite(hex: string) {
  let c = puffSprites.get(hex);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(28, 28, 0, 32, 32, 32);
    const v = rgb(hex);
    grad.addColorStop(0, `rgba(${v},0.95)`);
    grad.addColorStop(0.5, `rgba(${v},0.7)`);
    grad.addColorStop(1, `rgba(${v},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    puffSprites.set(hex, c);
  }
  return c;
}

/**
 * Boss body/movement threat language (binding across tracks): hazard yellow with black diagonal
 * stripes and a white outline, black/white chevrons. Blast footprints own red; decoration owns amber.
 */
export const HAZ = '#ffd23a';
export const HAZ_GLOW = '#ffcf3a';
export const WHITE = '#ffffff';

/** Fill the current path regardless of tint (identity details that must survive a hit flash). */
export function solid(ctx: Ctx, fill: string) {
  ctx.fillStyle = fill;
  ctx.fill();
}

export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Cached additive light sprites (no per-frame gradients).
const glowSprites = new Map<string, HTMLCanvasElement>();
function glowSprite(hex: string) {
  let c = glowSprites.get(hex);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    const v = rgb(hex);
    grad.addColorStop(0, `rgba(${v},1)`);
    grad.addColorStop(0.3, `rgba(${v},0.5)`);
    grad.addColorStop(1, `rgba(${v},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowSprites.set(hex, c);
  }
  return c;
}
export function bloom(ctx: Ctx, x: number, y: number, r: number, hex: string, a: number) {
  if (a <= 0.004 || r <= 0 || pen.tint || pen.baking) return;
  const op = ctx.globalCompositeOperation, alpha = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.min(1, a) * alpha;
  ctx.drawImage(glowSprite(hex), x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = alpha;
}
// Hazard tape: yellow with 45° black stripes, one seamless tile rasterized once.
const HAZ_PERIOD = 20;
const HAZ_RES = 3;
let hazardTile: HTMLCanvasElement | null = null;
const hazardPatterns = new WeakMap<Ctx, CanvasPattern>();
/** Hazard-stripe fill for world-space paths; `shift` scrolls the stripes (world units). */
export function hazardPattern(ctx: Ctx, shift = 0): CanvasPattern {
  let p = hazardPatterns.get(ctx);
  if (!p) {
    if (!hazardTile) {
      hazardTile = document.createElement('canvas');
      hazardTile.width = hazardTile.height = HAZ_PERIOD * HAZ_RES;
      const g = hazardTile.getContext('2d')!;
      g.scale(HAZ_RES, HAZ_RES);
      g.fillStyle = HAZ;
      g.fillRect(0, 0, HAZ_PERIOD, HAZ_PERIOD);
      const P2 = HAZ_PERIOD, H = P2 / 2;
      g.fillStyle = '#111318';
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(H, 0); g.lineTo(0, H); g.closePath();
      g.moveTo(P2, 0); g.lineTo(0, P2); g.lineTo(H, P2); g.lineTo(P2, H); g.closePath();
      g.fill();
    }
    p = ctx.createPattern(hazardTile, 'repeat')!;
    hazardPatterns.set(ctx, p);
  }
  p.setTransform(new DOMMatrix([1 / HAZ_RES, 0, 0, 1 / HAZ_RES, ((shift % HAZ_PERIOD) + HAZ_PERIOD) % HAZ_PERIOD, 0]));
  return p;
}
/** Ink under a white rim along the current path: the outline every boss threat shape wears. */
export function hazardOutline(ctx: Ctx, w = 2.4) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = w + 3.4;
  ctx.stroke();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = w;
  ctx.stroke();
}

/** Run `draw` mirrored horizontally around x (profile views are authored facing right). */
export function mirrored(ctx: Ctx, x: number, flip: boolean, draw: () => void) {
  if (!flip) { draw(); return; }
  ctx.save();
  ctx.translate(x * 2, 0);
  ctx.scale(-1, 1);
  draw();
  ctx.restore();
}
