import { CONFIG as C, DIRECTIONS, type Direction } from './config.ts';
import { impsOf } from './floors.ts';
import { sweep, type Tile, type Blocker } from './collision.ts';

export type Minion = {
  id: number;
  x: number;
  y: number;
  previousX: number;
  previousY: number;
  direction: Direction;
  targetX: number;
  targetY: number;
  speed: number;
  dead: boolean;
  /** Seconds left climbing out of the floor. Harmless, and out of reach, until then. */
  hatch: number;
  deathAge: number;
  wait: number;
  /** Stalled-movement detection: where we were when the current window started, and its age. */
  stallX: number;
  stallY: number;
  stallAge: number;
  /** A direction that just stalled; avoided at the next decision when any other turn is legal. */
  avoid: Direction | null;
};

const STALL_WINDOW = 0.5;
const STALL_DISTANCE = 4;
const DIRECTION_ORDER: Direction[] = ['up', 'down', 'left', 'right'];

export function createMinions(floor = 1): Minion[] {
  // Piston-imps take the odd numbers, valve-imps the even ones; everything that draws them goes by that.
  let odd = 1, even = 2;
  return impsOf(floor).map(c => { const id = c.ch === 'p' ? odd : even; if (c.ch === 'p') odd += 2; else even += 2; return createMinion(id, c.col, c.row, floor); });
}
/** Odd ones are piston-imps: quicker, and they come for you. Even ones are valve-imps and wander. */
export function createMinion(id: number, col: number, row: number, floor: number, hatch = 0): Minion {
  const i = id - 1, x = (col + 0.5) * C.tile, y = (row + 0.5) * C.tile;
  return {
      id, x, y, previousX: x, previousY: y, targetX: x, targetY: y,
      direction: 'down', speed: (id % 2 ? 112 : 90) + (i % 3) * 3 + floor * 5, hatch, dead: false, deathAge: 0, wait: 0,
      stallX: x, stallY: y, stallAge: 0, avoid: null,
  };
}

export function updateMinion(
  m: Minion,
  board: Tile[][],
  blockers: Blocker[],
  player: { x: number; y: number },
  danger: Set<string>,
  time: number,
  random: () => number,
) {
  m.previousX = m.x;
  m.previousY = m.y;
  if (m.dead) {
    m.deathAge += C.step;
    return;
  }
  if (m.hatch > 0) { m.hatch -= C.step; return; }
  m.wait = Math.max(0, m.wait - C.step);

  if (Math.hypot(m.targetX - m.x, m.targetY - m.y) < 0.01) {
    if (m.wait > 0) return;
    chooseDirection(m, board, blockers, player, danger, random);
    m.stallX = m.x;
    m.stallY = m.y;
    m.stallAge = 0;
    if (m.wait > 0) return;
  }

  const [dx, dy] = DIRECTIONS[m.direction];
  // Minions start sluggish so the opening seconds belong to the player.
  const ramp = time < 4 ? 0.45 : time < 8 ? 0.75 : 1;
  const step = Math.min(m.speed * ramp * C.step, Math.hypot(m.targetX - m.x, m.targetY - m.y));
  const next = sweep(board, m.x, m.y, dx * step, dy * step, blockers);
  const progress = Math.hypot(next.x - m.x, next.y - m.y);
  m.x = next.x;
  m.y = next.y;

  if (progress < step - 0.01) {
    // Retreat to the last center when a new bomb invalidates the committed lane.
    m.targetX = (Math.floor(m.previousX / C.tile) + 0.5) * C.tile;
    m.targetY = (Math.floor(m.previousY / C.tile) + 0.5) * C.tile;
    const tx = m.targetX - m.x, ty = m.targetY - m.y;
    m.direction = Math.abs(tx) > 0.01 ? (tx > 0 ? 'right' : 'left') : ty > 0 ? 'down' : 'up';
  }

  // Stalled-movement recovery: under 4 units of travel in 0.5 s means the lane is jammed.
  m.stallAge += C.step;
  if (Math.hypot(m.x - m.stallX, m.y - m.stallY) >= STALL_DISTANCE) {
    m.stallX = m.x;
    m.stallY = m.y;
    m.stallAge = 0;
  } else if (m.stallAge >= STALL_WINDOW) {
    m.avoid = m.direction;
    const col = Math.floor(m.x / C.tile), row = Math.floor(m.y / C.tile);
    m.targetX = (col + 0.5) * C.tile;
    m.targetY = (row + 0.5) * C.tile;
    // Snap the last sliver so the next tick makes a fresh decision at the tile center.
    const free = sweep(board, m.x, m.y, m.targetX - m.x, m.targetY - m.y, blockers);
    m.x = free.x;
    m.y = free.y;
    if (Math.hypot(m.targetX - m.x, m.targetY - m.y) >= 0.01) {
      m.targetX = m.x;
      m.targetY = m.y;
    }
    m.stallX = m.x;
    m.stallY = m.y;
    m.stallAge = 0;
  }
}

function chooseDirection(
  m: Minion,
  board: Tile[][],
  blockers: Blocker[],
  player: { x: number; y: number },
  danger: Set<string>,
  random: () => number,
) {
  const col = Math.floor(m.x / C.tile), row = Math.floor(m.y / C.tile);
  const playerCol = Math.floor(player.x / C.tile), playerRow = Math.floor(player.y / C.tile);
  const [oldX, oldY] = DIRECTIONS[m.direction];
  let choices = DIRECTION_ORDER.flatMap((direction, order) => {
    const [dx, dy] = DIRECTIONS[direction], c = col + dx, r = row + dy;
    if (board[r]?.[c] !== 'floor' || blockers.some(b => b.col === c && b.row === r)) return [];
    return [{
      direction, order,
      x: (c + 0.5) * C.tile,
      y: (r + 0.5) * C.tile,
      reverse: dx === -oldX && dy === -oldY,
      unsafe: danger.has(`${c},${r}`),
      // Mild Manhattan bias toward the player, loosened with seeded noise.
      rank: Math.abs(c - playerCol) + Math.abs(r - playerRow) + random() * (m.id % 2 ? 1.6 : 5),
    }];
  });
  if (choices.some(c => !c.unsafe)) choices = choices.filter(c => !c.unsafe);
  if (m.avoid && choices.some(c => c.direction !== m.avoid)) choices = choices.filter(c => c.direction !== m.avoid);
  m.avoid = null;
  const playerBehind = playerCol === col - oldX && playerRow === row - oldY;
  if (!playerBehind && choices.some(c => !c.reverse)) choices = choices.filter(c => !c.reverse);
  choices.sort((a, b) => a.rank - b.rank || a.order - b.order);
  if (!choices.length) {
    m.wait = 0.14;
    return;
  }
  const chosen = choices[0];
  m.direction = chosen.direction;
  m.targetX = chosen.x;
  m.targetY = chosen.y;
}
