/**
 * Deterministic QA capture bridge. Loaded only with `?qa=1` (dynamic import in main.ts), so normal
 * players never download or run it. The harness owns the clock: the real-time loop stops advancing
 * the simulation and `step(seconds)` runs exact 60 Hz ticks, so headless captures land on the
 * intended mid-action frame instead of whatever a starved software renderer happened to reach.
 *
 * Scenarios set up a state with plain game-state writes (positions, injected bombs, boss HP) and then
 * advance the real simulation; every pixel comes from the shipping renderer.
 */
import { CONFIG as C, type Action } from './config';
import type { Bomb, Game } from './game';
import type { Input } from './input';
import type { Effects } from './feedback';

type Bridge = {
  game: Game; input: Input; effects: Effects; tick: () => void; draw: () => void;
  canvas: HTMLCanvasElement; reset: () => void;
};
type GameInternals = { startBoss(): void };

const errors: string[] = [];
const originalError = console.error.bind(console);
console.error = (...args: unknown[]) => { errors.push(args.map(String).join(' ')); originalError(...args); };
window.addEventListener('error', e => errors.push(`pageerror: ${e.message}`));
window.addEventListener('unhandledrejection', e => errors.push(`rejection: ${String(e.reason)}`));

export function install(b: Bridge) {
  const { game, input, effects } = b;
  const center = (cell: number) => (cell + 0.5) * C.tile;
  const steps = (seconds: number) => Math.max(0, Math.round(seconds / C.step));

  function step(seconds: number) {
    for (let i = 0, n = steps(seconds); i < n; i++) b.tick();
  }
  function stepUntil(done: () => boolean, maxSeconds: number) {
    for (let i = 0, n = steps(maxSeconds); i < n && !done(); i++) b.tick();
    return done();
  }
  function restore() {
    input.clear();
    game.reset();
    b.reset();
    b.tick();
    input.clear();
  }
  function teleport(col: number, row: number) {
    Object.assign(game.player, { x: center(col), y: center(row), moving: false });
    game.sync();
  }
  function bomb(col: number, row: number, fuse: number, range: number, owner = 0): Bomb {
    const made: Bomb = {
      id: game.nextId++, owner, escape: [], col, row, fuse, initialFuse: C.bombFuse, remote: false, range,
      pass: false, direction: null, travel: 0, placedAt: game.time - (C.bombFuse - fuse),
    };
    game.bombs.push(made);
    return made;
  }
  function hold(action: Action, held: boolean) { input.inject(action, held); }
  function tap(action: Action) { input.tap(action); }
  function open(cells: number[][]) { for (const [col, row] of cells) game.board[row][col] = 'floor'; }

  const scenarios: Record<string, () => void> = {
    /** Fresh boot: the controls strip teaches while the player takes a first step right. */
    '00_opening': () => {
      restore();
      step(1.1);
      hold('right', true);
      step(0.35);
    },
    /** A first bomb breaks a crate: captured at the flame's peak. */
    '01_first_blast': () => {
      restore();
      step(0.5);
      teleport(3, 11);
      tap('bomb');
      step(C.step);
      teleport(2, 9);
      game.player.facing = 'down';
      stepUntil(() => game.flames.length > 0, 3);
      step(0.07);
    },
    /** Four bombs chain through the lower-left pocket and open three crates. */
    '02_chain_reaction': () => {
      restore();
      // Later in the same run: the player has collected Bomb Up and Fire Up pickups.
      game.time = 14.3; game.hintStarted = -20;
      step(0.3);
      game.range = 3; game.capacity = 4;
      teleport(5, 11);
      game.player.facing = 'left';
      bomb(1, 11, 0.05, 3); bomb(3, 11, 1.2, 3); bomb(1, 9, 1.2, 3); bomb(3, 9, 1.2, 3);
      step(0.2);
    },
    /** Mid-run duel: a player bomb tags Rival A while Rival B flanks behind its own ticking bomb. */
    '03_rival_duel': () => {
      restore();
      // Same run as 02: the lower-left chain already went off, so its crates are gone and its soot remains.
      game.time = 14.3; game.hintStarted = -20;
      game.range = 3; game.capacity = 4;
      teleport(5, 11);
      bomb(1, 11, 0.05, 3); bomb(3, 11, 1.2, 3); bomb(1, 9, 1.2, 3); bomb(3, 9, 1.2, 3);
      step(0.9);
      // ~27 s pass: transient effects from the chain have long expired; only world memory (soot) remains.
      effects.reset();
      game.time = 41.6;
      game.bombs = game.bombs.filter(o => o.owner === 0);
      for (const m of game.minions.slice(0, 3)) { m.dead = true; m.deathAge = 9; }
      for (const pocket of game.rivalPockets) pocket.active = true;
      open([[6, 7], [9, 7], [1, 7], [6, 5], [8, 5], [2, 1], [3, 1], [3, 3], [5, 1]]);
      game.capacity = 3; game.range = 3;
      const [a, rb] = game.rivals;
      Object.assign(a, { x: center(6), y: center(9), hp: 2, facing: 'left' });
      Object.assign(rb, { x: center(8), y: center(7), facing: 'left' });
      teleport(3, 10);
      game.player.facing = 'right';
      game.protection = 0;
      const speed = game.pickups.find(p => p.kind === 'speed' && p.col === 1);
      if (speed) { speed.visible = true; speed.revealedAt = game.time - 1; }
      game.sync();
      bomb(5, 9, 0.06, 3);
      // Rival B has a bomb of its own ticking in the flank lane.
      bomb(9, 7, 1.3, 3, 2);
      stepUntil(() => a.invulnerability > 0, 0.5);
      step(C.step * 2);
    },
    /** Arena cleared: the Boiler King's furnace room, opening seconds. */
    '04_boss_intro': () => {
      restore();
      game.time = 78.2;
      (game as unknown as GameInternals).startBoss();
      step(0.7);
    },
    /** Phase 3 King mid-telegraph on a Pressure Charge, with forged bombs ticking down. */
    '05_boss_attack': () => {
      restore();
      game.time = 96.4;
      (game as unknown as GameInternals).startBoss();
      step(0.3);
      game.stageStartedAt = game.time - 20;
      const boss = game.boss!;
      boss.hp = 4;
      teleport(7, 9);
      game.protection = 0;
      Object.assign(boss, { x: center(7), y: center(3), anchorX: center(7), anchorY: center(3), target: null });
      game.sync();
      bomb(5, 7, 0.4, 4, 3); bomb(9, 7, 1.2, 4, 3); bomb(12, 9, 0.9, 3, 0);
      game.noticeUntil = 0;
      Object.assign(boss, { state: 'telegraph', attack: 'charge', direction: 'down', timer: 0.3, marks: [] });
      step(C.step * 3);
    },
    /** The final hit, 1.3 s on: the King's death sequence peaks as the victory panel arrives. */
    '06_boss_defeat': () => {
      restore();
      game.time = 112.4;
      (game as unknown as GameInternals).startBoss();
      step(0.3);
      game.stageStartedAt = game.time - 30;
      const boss = game.boss!;
      boss.hp = 1;
      Object.assign(boss, { x: center(7), y: center(3), anchorX: center(7), anchorY: center(3), target: null, state: 'recover', timer: 2 });
      teleport(5, 8);
      game.player.facing = 'up';
      game.protection = 0;
      game.noticeUntil = 0;
      game.sync();
      bomb(7, 5, 0.05, 3);
      stepUntil(() => game.clearAge >= 1.3, 3);
    },
  };

  function renderMs(samples = 8) {
    const start = performance.now();
    for (let i = 0; i < samples; i++) b.draw();
    return (performance.now() - start) / samples;
  }

  function pixels() {
    const { width, height } = b.canvas;
    // Read back through a scratch canvas flagged for readback so the game canvas stays GPU-friendly.
    const scratch = document.createElement('canvas');
    scratch.width = width; scratch.height = height;
    const ctx = scratch.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(b.canvas, 0, 0);
    const data = ctx.getImageData(0, 0, width, height).data;
    let sum = 0, sumSq = 0, bright = 0, n = 0;
    for (let i = 0; i < data.length; i += 16) {
      const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      sum += l; sumSq += l * l; n++;
      if (l > 200) bright++;
    }
    const mean = sum / n;
    return { width, height, meanLuma: +mean.toFixed(1), lumaStdDev: +Math.sqrt(sumSq / n - mean * mean).toFixed(1), brightFraction: +(bright / n).toFixed(4) };
  }

  function telemetry(scenario: string) {
    const g = game, boss = g.boss;
    const finite = (v: number) => Number.isFinite(v);
    const noticeVisible = g.clearAge < 0 && g.time < g.noticeUntil ? g.notice : null;
    const invariants = [
      { name: 'player position finite', ok: finite(g.player.x) && finite(g.player.y) },
      { name: 'boss banner implies live boss', ok: noticeVisible !== 'BOMB THE BOSS' || (!!boss && boss.hp > 0) },
      { name: 'stage 2 has a boss', ok: g.stage === 1 || !!boss },
      { name: 'clear implies enemies defeated', ok: g.clearAge < 0 || (g.stage === 1 ? g.minions.every(m => m.dead) && g.rivals.every(r => r.hp <= 0) : boss?.hp === 0) },
      { name: 'particle cap respected', ok: effects.particles.length <= 500 },
      { name: 'bomb+flame budget respected', ok: g.bombs.length + g.flames.length <= 24 + 8 },
      { name: 'lives in range', ok: g.lives >= 0 && g.lives <= 3 },
      { name: 'player alive in capture', ok: !g.dead },
    ];
    return {
      scenario,
      stage: g.stage,
      simTime: +g.time.toFixed(3),
      lives: g.lives,
      dead: g.dead,
      protection: +g.protection.toFixed(3),
      player: { x: +g.player.x.toFixed(1), y: +g.player.y.toFixed(1), facing: g.player.facing, moving: g.player.moving },
      loadout: { capacity: g.capacity, range: g.range, speed: g.speed, remote: g.remote },
      bombs: g.bombs.map(o => ({ owner: o.owner, col: o.col, row: o.row, fuse: finite(o.fuse) ? +o.fuse.toFixed(3) : 'remote', chained: !!o.chained })),
      flames: { count: g.flames.length, cells: g.flames.reduce((s, f) => s + f.cells.length, 0), lethal: g.flames.filter(f => f.age < C.lethalLife).length },
      crates: g.board.flat().filter(t => t === 'soft').length,
      pickupsVisible: g.pickups.filter(p => p.visible).map(p => p.kind),
      minionsAlive: g.minions.filter(m => !m.dead).length,
      rivals: g.rivals.map(r => ({ id: r.id, hp: r.hp, active: g.rivalPockets[r.id - 1]?.active ?? false, hitFlash: r.invulnerability > 0 })),
      boss: boss ? { hp: boss.hp, state: boss.state, attack: boss.attack, phase: boss.hp > 8 ? 1 : boss.hp > 4 ? 2 : 3, telegraphTimer: +boss.timer.toFixed(3) } : null,
      notice: noticeVisible,
      clearAge: +g.clearAge.toFixed(3),
      finalTime: g.finalTime,
      fx: { particles: effects.particles.length, rings: effects.rings.length, shakeImpulses: effects.impulses.length },
      renderMsAvg: +renderMs().toFixed(2),
      canvas: pixels(),
      invariants,
    };
  }

  const api = {
    ready: true,
    scenarios: Object.keys(scenarios),
    errors,
    step,
    stepUntil,
    restore,
    hold,
    tap,
    draw: () => b.draw(),
    run(name: string) {
      const scenario = scenarios[name];
      if (!scenario) throw new Error(`Unknown QA scenario ${name}`);
      input.clear();
      scenario();
      b.draw();
      return telemetry(name);
    },
    telemetry: (name = 'manual') => telemetry(name),
  };
  (window as unknown as { __qa: typeof api }).__qa = api;
  // Tell the capture script the bridge is live.
  document.documentElement.dataset.qa = 'ready';
}
