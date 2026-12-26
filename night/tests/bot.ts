/** A middling player: walks to somewhere useful, blows, keeps off lit fuses. Used for soak tests, balance and screenshots, never shipped. */
import { DIRECTIONS, type Action, type Direction } from '../src/config.ts';
import type { Game } from '../src/game.ts';

const DIRS = Object.keys(DIRECTIONS) as Direction[];
/** `reaction` = ticks between decisions; `care` = 0..1, how often it notices danger at all. */
export function makeBot(reaction = 10, care = 0.9, seed = 7) {
  let hold: Direction | null = null, wait = 0, rng = seed, plan = new Map<number, Direction>();
  const random = () => { rng = (Math.imul(1664525, rng) + 1013904223) >>> 0; return rng / 4294967296; };
  return (g: Game): { hold: Direction | null; tap: Action | null } => {
    if (g.dead || g.clearAge >= 0) return { hold: null, tap: null };
    const p = g.player, me = g.cell(p.x, p.y), id = (c: number, r: number) => c * 64 + r;
    // Slow to change its mind, but it does take the turnings it already planned.
    if (wait-- > 0) { const turn = plan.get(id(me.col, me.row)); if (turn) hold = turn; return { hold, tap: null }; }
    wait = reaction;
    const notice = random() < care;
    const hot = new Map<number, number>();
    if (notice) {
      for (const b of g.bombs) {
        const cells = [[b.col, b.row]];
        for (const d of DIRS) for (let n = 1; n <= b.range; n++) { const c = b.col + DIRECTIONS[d][0] * n, r = b.row + DIRECTIONS[d][1] * n; if (g.board[r]?.[c] !== 'floor') break; cells.push([c, r]); }
        for (const [c, r] of cells) hot.set(id(c, r), Math.min(hot.get(id(c, r)) ?? 9, b.fuse));
      }
      for (const f of g.flames) for (const c of f.cells) hot.set(id(c.col, c.row), 0);
      for (const m of g.minions) if (!m.dead) { const c = g.cell(m.x, m.y); for (const [dx, dy] of [[0, 0], ...Object.values(DIRECTIONS)]) hot.set(id(c.col + dx, c.row + dy), 0); }
      const b = g.boss; if (b && b.hp > 0) { const c = g.cell(b.x, b.y); for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) hot.set(id(c.col + x, c.row + y), 0); for (const m of b.marks) hot.set(id(m.col, m.row), 0.3); }
    }
    // Everywhere reachable, with how far.
    const dist = new Map([[id(me.col, me.row), 0]]), step = new Map<number, Direction>(), queue = [me];
    const blocked = new Set(g.bombs.filter(b => !b.pass).map(b => id(b.col, b.row)));
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i], d = dist.get(id(c.col, c.row))!;
      for (const dir of DIRS) {
        const n = { col: c.col + DIRECTIONS[dir][0], row: c.row + DIRECTIONS[dir][1] }, k = id(n.col, n.row);
        if (dist.has(k) || g.board[n.row]?.[n.col] !== 'floor' || blocked.has(k)) continue;
        const heat = hot.get(k); if (heat !== undefined && heat < 0.35 + d * 0.3 && heat < 1.1) continue;
        dist.set(k, d + 1); step.set(k, dir); queue.push(n);
      }
    }
    const worth = (c: { col: number; row: number }, power: number) => {
      let v = 0;
      for (const f of g.flood(c.col, c.row, g.reach + power - 1)) {
        if (g.board[f.row][f.col] === 'soft') v += 1;
        const on = (x: number, y: number) => { const q = g.cell(x, y); return q.col === f.col && q.row === f.row; };
        if (g.minions.some(m => !m.dead && m.hatch <= 0 && on(m.x, m.y))) v += 5;
        if (g.rivals.some(r => r.hp > 0 && on(r.x, r.y))) v += 6;
        if (g.boss && g.boss.hp > 0 && on(g.boss.x, g.boss.y)) v += 5;
      }
      return v;
    };
    // Nothing worth doing nearby is no reason to stand about: lean towards whoever is left.
    const foes = [...g.minions.filter(m => !m.dead), ...g.rivals.filter(r => r.hp > 0)].map(f => g.cell(f.x, f.y));
    const far = (c: { col: number; row: number }) => foes.length ? Math.min(...foes.map(f => Math.abs(f.col - c.col) + Math.abs(f.row - c.row))) : 0;
    let best = me, top = -1e9;
    for (const c of queue) {
      const d = dist.get(id(c.col, c.row))!, heat = hot.get(id(c.col, c.row));
      const pick = g.pickups.some(q => q.visible && q.col === c.col && q.row === c.row && !(q.kind === 'heart' && g.lives === 3)) ? 8 : 0;
      const s = worth(c, 1) + pick - d * 0.55 - far(c) * 0.8 - (heat !== undefined ? 30 : 0) + random() * 0.8;
      if (s > top) { top = s; best = c; }
    }
    const here = worth(me, g.lift), danger = hot.get(id(me.col, me.row)) ?? 9;
    plan = new Map();
    for (let c = best; c !== me && step.has(id(c.col, c.row));) { const d = step.get(id(c.col, c.row))!; c = { col: c.col - DIRECTIONS[d][0], row: c.row - DIRECTIONS[d][1] }; plan.set(id(c.col, c.row), d); if (c.col === me.col && c.row === me.row) break; }
    hold = plan.get(id(me.col, me.row)) ?? null;
    const go = g.ready && here >= (g.lift > 1 ? 1 : 3) && (random() < 0.8 || danger < 0.4);
    return { hold, tap: go ? 'bomb' : null };
  };
}
