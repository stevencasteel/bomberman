import { CONFIG as C } from './config';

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

export function createBoard(): Tile[][] {
  const board: Tile[][] = Array.from({ length: C.rows }, (_, y) =>
    Array.from({ length: C.columns }, (_, x) =>
      x === 0 || y === 0 || x === C.columns - 1 || y === C.rows - 1 || (x % 2 === 0 && y % 2 === 0) ? 'hard' : 'floor',
    ),
  );
  // Authored terrain; the lower-left pocket includes a corner escape route.
  const softRows: Record<number, number[]> = {
    1: [3, 5, 7, 9, 11],
    2: [3, 7, 11],
    3: [2, 4, 6, 9, 12],
    4: [1, 5, 9, 13],
    5: [3, 6, 8, 11],
    6: [3, 7, 11],
    7: [1, 4, 6, 9, 12],
    8: [5, 9, 13],
    9: [4, 7, 10, 12],
    10: [5, 9, 13],
    11: [4, 6, 8, 10, 12],
  };
  for (const [row, columns] of Object.entries(softRows)) {
    for (const col of columns) if (board[+row][col] === 'floor') board[+row][col] = 'soft';
  }
  const set = (cells: number[][], tile: Tile) => {
    for (const [col, row] of cells) board[row][col] = tile;
  };
  // Reserved rival pockets and minion spawn cells.
  set([[1, 1], [1, 2], [13, 1], [13, 2], [5, 3], [7, 3], [9, 5], [3, 5], [7, 5], [11, 7]], 'floor');
  // Crates that seal the rival pockets so rivals must bomb their way out.
  set([[2, 1], [3, 3], [12, 1], [11, 3], [3, 8]], 'soft');
  // L-shaped escape nooks beside each rival pocket.
  set([[1, 3], [2, 3], [13, 3], [12, 3]], 'floor');
  // Lower-right respawn has a mirrored L-shaped escape nook.
  set([[13, 11], [13, 10], [13, 9], [12, 9]], 'floor');
  return board;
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
