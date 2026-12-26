import { CONFIG as C } from './config.ts';

export type Tile = 'floor' | 'hard' | 'soft';
/** A whole tile that blocks movement (bombs). */
export type Blocker = { col: number; row: number };
/** A round actor that blocks movement (rivals, the player). */
export type Body = { x: number; y: number; radius: number };

/** True when a circle at (x, y) overlaps the given tile. */
export function overlapsTile(x: number, y: number, col: number, row: number, radius: number = C.radius): boolean {
  const nearX = Math.max(col * C.tile, Math.min(x, (col + 1) * C.tile));
  const nearY = Math.max(row * C.tile, Math.min(y, (row + 1) * C.tile));
  return (x - nearX) ** 2 + (y - nearY) ** 2 < radius ** 2 - 0.0001;
}

export function clearCircle(
  board: Tile[][],
  x: number,
  y: number,
  radius: number = C.radius,
  blockers: readonly Blocker[] = [],
  ignoreSoft = false,
): boolean {
  const minRow = Math.floor((y - radius) / C.tile), maxRow = Math.floor((y + radius) / C.tile);
  const minCol = Math.floor((x - radius) / C.tile), maxCol = Math.floor((x + radius) / C.tile);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const tile = board[row]?.[col];
      if (tile === 'floor' || (ignoreSoft && tile === 'soft')) continue;
      if (overlapsTile(x, y, col, row, radius)) return false;
    }
  }
  for (const b of blockers) if (overlapsTile(x, y, b.col, b.row, radius)) return false;
  return true;
}

/**
 * Round actors block each other, but never lock: a step that would overlap another body is refused
 * only if it also brings the two closer together. Bodies that already overlap can always separate.
 */
function bodiesAllow(x: number, y: number, nx: number, ny: number, radius: number, bodies: readonly Body[]): boolean {
  for (const o of bodies) {
    const min = (radius + o.radius) ** 2;
    const next = (nx - o.x) ** 2 + (ny - o.y) ** 2;
    if (next >= min) continue;
    const now = (x - o.x) ** 2 + (y - o.y) ** 2;
    if (next < now - 0.0001) return false;
  }
  return true;
}

/** Process short swept intervals along a single axis. Return the exact last legal position. */
export function sweep(
  board: Tile[][],
  x: number,
  y: number,
  dx: number,
  dy: number,
  blockers: readonly Blocker[] = [],
  bodies: readonly Body[] = [],
  radius: number = C.radius,
): { x: number; y: number } {
  const legal = (fx: number, fy: number, tx: number, ty: number) =>
    clearCircle(board, tx, ty, radius, blockers) && bodiesAllow(fx, fy, tx, ty, radius, bodies);
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2));
  const sx = dx / steps, sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    if (legal(x, y, x + sx, y + sy)) {
      x += sx;
      y += sy;
      continue;
    }
    let low = 0, high = 1;
    for (let j = 0; j < 12; j++) {
      const middle = (low + high) / 2;
      if (legal(x, y, x + sx * middle, y + sy * middle)) low = middle;
      else high = middle;
    }
    x += sx * low;
    y += sy * low;
    break;
  }
  return { x, y };
}
