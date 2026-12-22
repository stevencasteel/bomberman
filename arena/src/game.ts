import { type Feedback, type Cue } from './feedback';
import { BOSS, BOSS_BURSTS, createBoss, bossBoard, updateBoss, type Boss } from './boss';
import { createRivals, dangerMap, timedRoutes, travelRival, footprint, occupied, key, RIVAL, type Rival } from './rivals';
import { createMinion, createMinions, updateMinion } from './ai';
import { CONFIG as C, LOOP, STAGING, DIRECTIONS, type Direction } from './config';
import { FLOORS, KING_FLOOR, boardOf, dropsOf } from './floors';
import { sweep, overlapsTile, type Body, type Tile } from './collision';
import type { Input } from './input';
export type Bomb = { id: number; owner: number; escape: number[]; col: number; row: number; fuse: number; initialFuse?: number; kickSpeed?: number; pass: boolean; direction: Direction | null; travel: number; remote: boolean; range: number; minionEscape?: number[]; chained?: boolean; placedAt?: number; combo?: Combo };
export type Flame = { id: number; cells: { col: number; row: number }[]; age: number; combo?: Combo };
/** One chain reaction shared by its bombs and flames: links so far and when the last one blew. */
export type Combo = { count: number; at: number };
type PickupKind = 'bomb' | 'fire' | 'speed' | 'heart' | 'remote';
export type Pickup = { col: number; row: number; kind: PickupKind; visible: boolean; revealedAt?: number };
export const PICKED = { bomb: 'ONE MORE OF YOU', fire: 'STEAM REACHES FURTHER', speed: 'QUICKER BOOTS', heart: 'SPARE KETTLE', remote: 'WHISTLE · C SETS EVERYONE OFF' } as const;
/** A take you've already lived, going round again. */
export type Echo = {
  id: number; x: number[]; y: number[]; face: Direction[]; walk: number[]; len: number;
  /** Tick it next goes off if nobody sets it off sooner. Always on a beat. */
  popAt: number; period: number; primedAt: number; primedPower: number; lastPop: number; primedBy: Set<number> | null;
  /** Steps a lone bang covers: however hard you'd boiled when you lived it. */
  reach: number;
};
/** Your steam. Floods round corners, breaks crates, scalds imps, and sets off every one of you it touches. */
export type Steam = { id: number; col: number; row: number; cells: { col: number; row: number; d: number }[]; reach: number; power: number; born: number; from: number; /** Everyone this chain has already set off. Nobody goes twice. */ chain: Set<number> };
export class Game {
  events: Feedback[] = [];
  soundEnabled=true;
  hitStop=0;
  epoch=0;
  placementAge=1;
  kickAge=1;
  private stepDistance=0;
  emit(cue:Cue,x:number,y:number,variant?:number){if(this.events.length<128)this.events.push({cue,x,y,variant});}
  private trigger(b:Bomb,combo?:Combo){if(!b.chained){b.chained=true;const p=this.bombPosition(b);this.emit('chain',p.x,p.y);}if(combo&&!b.combo)b.combo=combo;b.fuse=Math.min(b.fuse,C.chainDelay);}

  /** Which floor of the shift; the last one is the King's. */
  floor = 1;
  tick = 0;
  echoes: Echo[] = [];
  steams: Steam[] = [];
  take: { x: number[]; y: number[]; face: Direction[]; walk: number[] } = { x: [], y: [], face: [], walk: [] };
  /** Ticks left of not minding anything, just after going off. */
  popFrames = 0;
  private primedAt = Infinity; private primedPower = 0; private primedBy: Set<number> | null = null; private immuneUntil = 0;
  private linked = new Map<number, { at: number; power: number; by: Set<number> }>();
  whistleAt = 0;
  /** Imps still down in the vents. */
  reserve = FLOORS[0].reserve; private nextImp = 0;
  pops = 0; bestChain = 1; retries = 0;
  hero: 'kettle' | 'stoker' = 'kettle';
  board: Tile[][] = boardOf(1);
  minions = createMinions();
  rivals = createRivals(1);
  clearAge = -1;
  stage: 1 | 2 = 1;
  boss: Boss | null = null;
  rng: number = C.seed;
  rivalPockets = [{ col: 1, row: 1, active: false, activation: 4 }, { col: 13, row: 1, active: false, activation: 10 }];
  private random = () => { this.rng = (Math.imul(1664525, this.rng) + 1013904223) >>> 0; return this.rng / 4294967296; };
  private dangerCells() {
    const cells = new Set<string>();
    for (const f of this.flames) if (f.age < C.lethalLife) for (const c of f.cells) cells.add(`${c.col},${c.row}`);
    for (const b of this.hazards(.55)) if (b.fuse < .8 || b.remote) {
      cells.add(`${b.col},${b.row}`);
      for (const [dx,dy] of Object.values(DIRECTIONS)) for (let n=1;n<=b.range;n++) {
        const col=b.col+dx*n,row=b.row+dy*n;
        if(this.board[row]?.[col] !== 'floor') break;
        cells.add(`${col},${row}`);
        if(this.bombs.some(other=>other!==b&&other.col===col&&other.row===row)) break;
      }
    }
    return cells;
  }
  player = { x: 72, y: 552, previousX: 72, previousY: 552, facing: 'up' as Direction, walk: 0, moving: false };
  bombs: Bomb[] = [];
  flames: Flame[] = [];
  debris: { col: number; row: number; age: number }[] = [];
  pickups: Pickup[] = dropsOf(1);
  /** How many past selves you can keep going. */
  capacity: number = LOOP.selves;
  /** Extra steps from pickups. */
  range = 0;
  speed: number = C.speed;
  remote = false;
  notice = '';
  noticeUntil = 0;
  lives = 3;
  dead = false;
  deathAge = 0;
  protection: number = C.protection;
  moved = false;
  placed = false;
  nextId = 1;
  time = 0;
  hintStarted = 0;
  /** Simulation time the current stage began; stage age = time - stageStartedAt. */
  stageStartedAt = 0;
  /** Fastest full clear in seconds; main.ts loads and persists it. */
  bestTime: number | null = null;
  /** This run's clear time, set when the King falls. */
  finalTime: number | null = null;
  newBest = false;
  update(input: Input) {
    if (input.take('restart')) { this.reset(); input.clear(); return; }
    if(input.take('mute'))this.soundEnabled=!this.soundEnabled;
    if(this.hitStop>0){this.hitStop=Math.max(0,this.hitStop-C.step);this.sync();return;}
    this.placementAge+=C.step;this.kickAge+=C.step;
    this.time += C.step;
    if (input.take('hint')) this.hintStarted = this.time;
    for (const d of this.debris) d.age += C.step;
    this.debris = this.debris.filter(d => d.age < 0.32);
    this.tick++;
    this.popFrames = Math.max(0, this.popFrames - 1);
    this.runLoops(!this.dead && this.clearAge < 0 ? input : null);
    if (this.dead) {
      this.deathAge += C.step;
      for(const flame of this.flames)flame.age+=C.step;
      this.flames=this.flames.filter(f=>f.age<C.flameLife);
      if (this.deathAge >= C.respawnDelay) {
        if (this.lives === 0) this.retry();
        else if (this.clearAge >= 0 && this.stage === 1) {
          // The final enemy fell on the same tick as the player: go straight to the boss.
          this.dead = false; this.nextFloor();
        } else { this.dead = false; this.protection = C.protection; this.respawn(); }
      }
      input.endTick(); return;
    }
    if (this.clearAge >= 0) {
      const before=this.clearAge;this.clearAge += C.step;
      // The King's death sequence: staggered bursts around the body, then the final blast at its heart.
      if(this.stage===2&&this.boss)BOSS_BURSTS.forEach(([at,dx,dy],i)=>{if(before<at&&this.clearAge>=at)this.emit('bossBurst',this.boss!.x+dx,this.boss!.y+dy,i);});
      if(this.clearAge>=.25)for (const f of this.flames) f.age += C.step;
      this.flames = this.flames.filter(f => f.age < C.flameLife);
      if(this.stage===1&&this.clearAge>=1.4){this.nextFloor();input.clear();return;}
      if(this.stage===2&&this.clearAge>=STAGING.victoryHold){this.reset();input.clear();return;}
      if (this.clearAge >= .25) { this.player.moving = false; this.sync(); input.endTick(); return; }
    }
    this.protection = Math.max(0, this.protection - C.step);
    this.advanceBombs();
    const blockers = this.bombBlockers();
    // Rivals block as round bodies so neither side can be pinned on a tile seam.
    const bodies: Body[] = this.rivals.filter(r => r.hp > 0).map(r => ({ x: r.x, y: r.y, radius: C.radius }));
    const p = this.player;
    p.previousX = p.x; p.previousY = p.y; p.moving = false;
    for (const direction of input.directions()) {
      const [dx, dy] = DIRECTIONS[direction];
      const perpendicular = dx ? p.y : p.x;
      const distance = this.speed * C.step;
      const direct = sweep(this.board, p.x, p.y, dx * distance, dy * distance, blockers, bodies);
      const obstructed = Math.hypot(direct.x - p.x, direct.y - p.y) < distance - 0.001;
      // Look in adjacent lanes too: at a tile edge the nearest center may belong to a pillar.
      // Only assist blocked movement, and sweep both the lateral route and forward clearance.
      if (obstructed) {
        const lane = Math.floor(perpendicular / C.tile);
        const candidates = [lane - 1, lane, lane + 1]
          .map(index => (index + 0.5) * C.tile)
          .filter(center => Math.abs(center - perpendicular) > 0.01 && Math.abs(center - perpendicular) <= C.cornerTolerance)
          .sort((a, b) => Math.abs(a - perpendicular) - Math.abs(b - perpendicular) || a - b);
        let assisted = false;
        for (const center of candidates) {
          const offset = center - perpendicular;
          const aligned = sweep(this.board, p.x, p.y, dx ? 0 : offset, dx ? offset : 0, blockers, bodies);
          const targetX = dx ? p.x : center, targetY = dx ? center : p.y;
          if (Math.hypot(aligned.x - targetX, aligned.y - targetY) > 0.01) continue;
          const probeDistance = C.radius + C.tile / 2;
          const forward = sweep(this.board, targetX, targetY, dx * probeDistance, dy * probeDistance, blockers, bodies);
          if (Math.hypot(forward.x - targetX, forward.y - targetY) < probeDistance - 0.01) continue;
          const shift = Math.sign(offset) * Math.min(Math.abs(offset), C.centerSpeed * C.step);
          const next = sweep(this.board, p.x, p.y, dx ? 0 : shift, dx ? shift : 0, blockers, bodies);
          if (Math.hypot(next.x - p.x, next.y - p.y) > 0.001) {
            this.move(next.x, next.y, direction); assisted = true; break;
          }
        }
        if (assisted) break;
      }
      const contacted = this.bombs.find(b => !b.pass && !b.direction && overlapsTile(p.x + dx * distance, p.y + dy * distance, b.col, b.row));
      if (contacted && Math.abs((dx ? p.y : p.x) - ((dx ? contacted.row : contacted.col) + 0.5) * C.tile) <= C.tile / 2 + C.radius) this.kick(contacted, direction);
      const next = sweep(this.board, p.x, p.y, dx * distance, dy * distance, blockers, bodies);
      if (Math.hypot(next.x - p.x, next.y - p.y) > 0.001) { this.move(next.x, next.y, direction); break; }
    }
    if (p.moving) this.moved = true;
    if (this.clearAge < 0) { this.take.x.push(p.x); this.take.y.push(p.y); this.take.face.push(p.facing); this.take.walk.push(p.walk); }
    for (const pocket of this.rivalPockets) if (this.time >= pocket.activation || Math.abs(p.x / C.tile - pocket.col - .5) + Math.abs(p.y / C.tile - pocket.row - .5) < 2) pocket.active = true;
    if (this.clearAge < 0) { if(this.stage===1)this.updateRivals(); else if(this.boss){const state=this.boss.state;updateBoss(this,this.random);if(this.boss.state==='telegraph'&&state!=='telegraph')this.emit(this.boss.attack==='forge'?'forge':this.boss.attack==='kick'?'bossKick':'charge',this.boss.x,this.boss.y);} }
    if (this.clearAge < 0) this.vents();
    const danger = this.dangerCells();
    for(const bomb of this.bombs){
      if(!bomb.minionEscape)bomb.minionEscape=this.minions.filter(m=>!m.dead&&overlapsTile(m.x,m.y,bomb.col,bomb.row,C.radius+.5)).map(m=>m.id);
      bomb.minionEscape=bomb.minionEscape.filter(id=>{const m=this.minions.find(m=>m.id===id);return m&&!m.dead&&overlapsTile(m.x,m.y,bomb.col,bomb.row,C.radius+.5);});
    }
    for (const minion of this.minions) updateMinion(minion, this.board, this.bombs.filter(b=>!b.minionEscape?.includes(minion.id)).flatMap(occupied), p, danger, this.time, this.random);
    for (const bomb of this.bombs) {
      if (bomb.pass && !overlapsTile(p.x, p.y, bomb.col, bomb.row, C.radius + 0.5)) bomb.pass = false;
      bomb.escape = bomb.escape.filter(id => { const r = this.rivals.find(r => r.id === id); return r && overlapsTile(r.x,r.y,bomb.col,bomb.row,C.radius+.5); });
      bomb.fuse -= C.step;
    }
    for (const flame of this.flames) flame.age += C.step;
    this.flames = this.flames.filter(f => f.age < C.flameLife);
    for (const bomb of [...this.bombs]) if (bomb.fuse <= 0) this.detonate(bomb);
    for (const minion of this.minions) if (!minion.dead && minion.hatch <= 0 && this.flames.some(f => f.age < C.lethalLife && f.cells.some(c => overlapsTile(minion.x, minion.y, c.col, c.row)))) { minion.dead = true; minion.deathAge = 0; this.emit('minion',minion.x,minion.y); }
    for (const r of this.rivals) if (r.hp > 0 && r.invulnerability <= 0) {
      const hit = this.flames.find(f => f.age < C.lethalLife && !r.hitIds.has(f.id) && f.cells.some(c => overlapsTile(r.x,r.y,c.col,c.row)));
      if(hit){r.hitIds.add(hit.id);this.hurtRival(r,1);}
    }
    const bossContact=this.boss&&this.boss.hp>0&&Math.hypot(this.boss.x-p.x,this.boss.y-p.y)<BOSS.radius+C.radius;
    if(this.boss&&this.boss.hp>0&&this.boss.invulnerability<=0){
      const b=this.boss; b.hitIds=new Set([...b.hitIds].filter(id=>this.flames.some(f=>f.id===id)||this.steams.some(f=>f.id===id)));
      const hit=this.flames.find(f=>f.age<C.lethalLife&&!b.hitIds.has(f.id)&&f.cells.some(c=>overlapsTile(b.x,b.y,c.col,c.row,BOSS.radius)));
      if(hit){b.hitIds.add(hit.id);this.hurtBoss(1);}
    }
    if(this.safe===false&&bossContact)this.die();
    if (!this.safe && this.minions.some(m => !m.dead && m.hatch <= 0 && Math.hypot(m.x-p.x,m.y-p.y) < C.radius * 2)) this.die();
    for (const flame of this.flames) if (this.clearAge < 0 && flame.age < C.lethalLife) {
      for (const bomb of this.bombs) if (flame.cells.some(c => c.col === bomb.col && c.row === bomb.row)) this.trigger(bomb, flame.combo);
      if (!this.safe && flame.cells.some(c => overlapsTile(p.x, p.y, c.col, c.row))) { this.die(); break; }
    }
    if (!this.dead) this.updatePickups();
    // A last-life death on the clearing tick restarts the run instead of celebrating.
    if (this.clearAge < 0 && !(this.dead && this.lives === 0) && (this.stage===1?this.reserve === 0 && this.minions.every(m => m.dead) && this.rivals.every(r => r.hp === 0):this.boss?.hp===0)) {
      this.clearAge = 0; this.emit('clear',360,312);
      if (this.stage === 2) {
        this.finalTime = this.time;
        this.newBest = this.bestTime === null || this.time < this.bestTime;
        if (this.newBest) this.bestTime = this.time;
      } this.bombs = []; // All remaining hazards become visual-only after the damage tick.
      this.notice = ''; this.noticeUntil = 0;
    }
    input.endTick();
  }
  /** True while nothing can touch you: fresh spawn, or mid-bang. */
  get safe() { return this.protection > 0 || this.popFrames > 0; }
  /** 0..1 through the eight seconds. */
  get pressure() { return Math.min(1, this.take.x.length / LOOP.maxTake); }
  /** Caught, and about to go off. */
  get primed() { return this.primedAt !== Infinity; }
  get ready() { return this.take.x.length >= LOOP.minTake; }
  private say(text: string, seconds = 2.6) { this.notice = text; this.noticeUntil = this.time + seconds; }
  private clearLoops() { this.echoes = []; this.steams = []; this.take = { x: [], y: [], face: [], walk: [] }; this.primedAt = Infinity; this.linked.clear(); }

  private nextFloor() {
    if (this.floor + 1 >= KING_FLOOR) return this.startBoss();
    this.floor++; this.setFloor();
  }
  /** Puts the current floor back the way it was at the start of the shift. */
  private setFloor() {
    this.stage = 1; this.boss = null;
    this.reserve = FLOORS[this.floor - 1].reserve; this.nextImp = this.time + 3;
    this.clearLoops();
    this.board = boardOf(this.floor); this.minions = createMinions(this.floor); this.rivals = createRivals(this.floor);
    this.bombs = []; this.flames = []; this.debris = []; this.pickups = dropsOf(this.floor); this.clearAge = -1;
    for (const pocket of this.rivalPockets) pocket.active = false;
    Object.assign(this.player, { x: 72, y: 552, moving: false }); this.protection = 1.6; this.stageStartedAt = this.time; this.sync();
    const say = FLOORS[this.floor - 1].say; if (say) this.say(say, 3.6);
  }

  /** Imps still to deal with, up here and down there. */
  get impsLeft() { return this.reserve + this.minions.filter(m => !m.dead).length; }
  /** Out of kettles: same floor again, full set of lives. The clock keeps running, which is punishment enough. */
  private retry() {
    this.lives = 3; this.dead = false; this.deathAge = 0; this.retries++;
    if (this.boss) this.startBoss(); else this.setFloor();
  }

  /** Where a past self is right now. `form` below 1 means it is still condensing and can't be set off. */
  poseOf(e: Echo, tick = this.tick) {
    const k = e.len - (e.popAt - tick), i = Math.max(0, Math.min(e.len - 1, Math.floor(k)));
    return { x: e.x[i], y: e.y[i], face: e.face[i], walk: e.walk[i], moving: k > 0 && k < e.len && (e.x[i] !== e.x[Math.max(0, i - 1)] || e.y[i] !== e.y[Math.max(0, i - 1)]), form: Math.max(0, Math.min(1, 1 + k / LOOP.reform)), k };
  }
  cell(x: number, y: number) { return { col: Math.floor(x / C.tile), row: Math.floor(y / C.tile) }; }
  /** Every cell steam fills from here, and how many steps away it is. */
  flood(col: number, row: number, reach: number) {
    const cells = [{ col, row, d: 0 }], seen = new Set([col * 64 + row]);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.d >= reach || (i > 0 && this.board[c.row][c.col] === 'soft')) continue;
      for (const [dx, dy] of Object.values(DIRECTIONS)) {
        const n = { col: c.col + dx, row: c.row + dy, d: c.d + 1 }, k = n.col * 64 + n.row, tile = this.board[n.row]?.[n.col];
        if (!tile || tile === 'hard' || seen.has(k)) continue;
        seen.add(k); cells.push(n);
      }
    }
    return cells;
  }
  /** Steps your steam covers from a standing start, by how long you've been on the boil. */
  get boil() { const n = this.take.x.length; return 1 + LOOP.boil.filter(t => n >= t).length; }
  get reach() { return this.boil + this.range; }
  /** How strong you'd be if you went off here within the next moment: one more than whoever is about to catch you. */
  get lift() {
    const { col, row } = this.cell(this.player.x, this.player.y);
    let best = 0;
    for (const e of this.echoes) {
      if (e.popAt - this.tick > 75) continue;
      const end = this.cell(e.x[e.len - 1], e.y[e.len - 1]);
      if (this.flood(end.col, end.row, e.reach).some(c => c.col === col && c.row === row)) best = Math.max(best, 1);
    }
    for (const s of this.steams) if (!s.chain.has(0) && this.tick - s.born <= s.reach * LOOP.wave + LOOP.linger && s.cells.some(c => c.col === col && c.row === row)) best = Math.max(best, s.power);
    return best + 1;
  }

  /** `input` is null while you are down or the floor is won: everyone else carries on without you. */
  private runLoops(input: Input | null) {
    const p = this.player;
    // You.
    if (!input) this.primedAt = Infinity;
    else if (this.primedAt <= this.tick) this.blow(this.primedPower, this.primedBy);
    else if (input.take('bomb')) { if (this.ready) this.blow(1); else this.emit('dud', p.x, p.y); }
    else if (this.take.x.length >= LOOP.maxTake) this.blow(1);
    if (input?.take('detonate') && this.remote && this.tick >= this.whistleAt && this.echoes.length) {
      this.whistleAt = this.tick + LOOP.whistle; this.emit('whistle', p.x, p.y);
      for (const e of this.echoes) if (this.poseOf(e).k >= 0 && e.primedAt === Infinity) { e.primedAt = this.tick + 3; e.primedPower = 1; e.primedBy = null; }
    }
    // Everyone you've been.
    for (const e of this.echoes) {
      const due = e.primedAt <= this.tick, natural = this.tick >= e.popAt;
      if (!due && !natural) continue;
      const pose = this.poseOf(e), at = this.cell(pose.x, pose.y);
      this.steam(at.col, at.row, due ? e.primedPower : 1, e.id, e.reach, due ? e.primedBy : null);
      e.primedAt = Infinity; e.lastPop = this.tick;
      e.popAt += natural ? e.period : 0;
      while (e.popAt - this.tick < e.len + LOOP.reform) e.popAt += LOOP.beat;
    }
    // Their bombs, passing it on.
    for (const [id, l] of this.linked) if (l.at <= this.tick) {
      this.linked.delete(id);
      const b = this.bombs.find(o => o.id === id);
      if (!b) continue;
      this.bombs = this.bombs.filter(o => o !== b);
      this.steam(b.col, b.row, l.power, -b.id, 2, l.by);
    }
    this.scald(!!input);
  }

  /** You go off. What you just did becomes a loop. */
  private blow(power: number, by: Set<number> | null = null) {
    const p = this.player, at = this.cell(p.x, p.y), t = this.take;
    this.primedAt = Infinity; this.popFrames = 26; this.immuneUntil = this.tick + 32; this.placementAge = 0; this.placed = true; this.pops++;
    const reach = this.reach;
    this.steam(at.col, at.row, power, 0, reach, by);
    if (t.x.length >= LOOP.beat) {
      const len = t.x.length, period = Math.ceil((len + LOOP.reform) / LOOP.beat) * LOOP.beat;
      let popAt = Math.ceil((this.tick + len + LOOP.reform) / LOOP.beat) * LOOP.beat;
      if (popAt - this.tick < len + LOOP.reform) popAt += LOOP.beat;
      this.echoes.push({ id: this.nextId++, x: t.x, y: t.y, face: t.face, walk: t.walk, len, popAt, period, primedAt: Infinity, primedPower: 0, lastPop: this.tick, primedBy: null, reach });
      while (this.echoes.length > this.capacity) this.echoes.shift();
      this.emit('echo', t.x[0], t.y[0]);
    }
    this.take = { x: [], y: [], face: [], walk: [] };
    if (this.floor === 1) { if (this.pops === 1) this.say('THAT TAKE LOOPS BEHIND YOU NOW', 3.4); else if (this.pops === 3) this.say('GET CAUGHT IN YOUR OWN STEAM: STRONGER BANG', 3.6); }
  }

  private steam(col: number, row: number, power: number, from: number, base: number, by: Set<number> | null) {
    const reach = Math.min(9, base + power - 1), x = (col + .5) * C.tile, y = (row + .5) * C.tile;
    this.steams.push({ id: this.nextId++, col, row, cells: this.flood(col, row, reach), reach, power, born: this.tick, from, chain: (by ?? new Set()).add(from) });
    this.emit('blow', x, y, power);
    // The number over your lid says ×2 already; save the banner for something worth a banner.
    if (power > 2) this.emit('combo', x, y, power);
    if (power > 1) { this.bestChain = Math.max(this.bestChain, power); }
    if (power > 2) this.hitStop = Math.max(this.hitStop, .02 + power * .008);
  }

  private scald(live: boolean) {
    const p = this.player, me = this.cell(p.x, p.y);
    this.steams = this.steams.filter(s => this.tick - s.born < 110);
    for (const s of this.steams) {
      const age = this.tick - s.born;
      if (age > s.reach * LOOP.wave + LOOP.linger) continue;
      const hot = s.cells.filter(c => age >= c.d * LOOP.wave && age <= c.d * LOOP.wave + LOOP.linger);
      if (!hot.length) continue;
      const has = (col: number, row: number) => hot.some(c => c.col === col && c.row === row), over = (x: number, y: number, r?: number) => hot.some(c => overlapsTile(x, y, c.col, c.row, r));
      for (const c of hot) if (this.board[c.row][c.col] === 'soft' && age === c.d * LOOP.wave) {
        this.board[c.row][c.col] = 'floor'; this.emit('block', (c.col + .5) * C.tile, (c.row + .5) * C.tile);
        if (this.debris.length < 32) this.debris.push({ col: c.col, row: c.row, age: 0 });
      }
      for (const m of this.minions) if (!m.dead && m.hatch <= 0 && over(m.x, m.y)) { m.dead = true; m.deathAge = 0; this.emit('minion', m.x, m.y); }
      for (const r of this.rivals) if (r.hp > 0 && !r.hitIds.has(s.id) && over(r.x, r.y)) { r.hitIds.add(s.id); this.hurtRival(r, s.power); }
      const b = this.boss;
      if (b && b.hp > 0 && !b.hitIds.has(s.id) && over(b.x, b.y, BOSS.radius)) { b.hitIds.add(s.id); this.hurtBoss(s.power); }
      for (const o of this.bombs) if (!this.linked.has(o.id) && has(o.col, o.row)) { this.linked.set(o.id, { at: this.tick + LOOP.link, power: s.power + 1, by: s.chain }); o.chained = true; o.fuse = Math.max(o.fuse, .3); }
      for (const e of this.echoes) if (!s.chain.has(e.id) && e.primedAt === Infinity && this.tick - e.lastPop > 20) {
        const pose = this.poseOf(e); if (pose.k < 0) continue;
        const c = this.cell(pose.x, pose.y);
        if (has(c.col, c.row)) { e.primedAt = this.tick + LOOP.link; e.primedPower = s.power + 1; e.primedBy = s.chain; }
      }
      if (!s.chain.has(0) && live && this.primedAt === Infinity && this.tick >= this.immuneUntil && has(me.col, me.row)) { this.primedAt = this.tick + LOOP.link; this.primedPower = s.power + 1; this.primedBy = s.chain; this.popFrames = Math.max(this.popFrames, LOOP.link + 2); }
    }
    // Their fire sets your past selves off too. Very kind of them.
    for (const f of this.flames) if (f.age < C.lethalLife) for (const e of this.echoes) if (e.primedAt === Infinity && this.tick - e.lastPop > 20) {
      const pose = this.poseOf(e); if (pose.k < 0) continue;
      const c = this.cell(pose.x, pose.y);
      if (f.cells.some(o => o.col === c.col && o.row === c.row)) { e.primedAt = this.tick + LOOP.link; e.primedPower = 2; e.primedBy = null; }
    }
  }

  /** A chain lands as one blow: later links top it up to what the strongest one is worth. */
  private worth(foe: { invulnerability: number; hurtBy?: number }, power: number, table: readonly number[]) {
    const full = table[Math.min(5, power)], had = foe.invulnerability > 0 ? table[Math.min(5, foe.hurtBy ?? 0)] : 0;
    foe.hurtBy = foe.invulnerability > 0 ? Math.max(power, foe.hurtBy ?? 0) : power;
    return Math.max(0, full - had);
  }
  private hurtRival(r: Rival, power: number) {
    const damage = this.worth(r, power, LOOP.hurt.rival); if (!damage) return;
    r.hp = Math.max(0, r.hp - damage); this.emit(r.hp === 0 ? 'rivalDefeat' : 'rivalHit', r.x, r.y);
    r.invulnerability = RIVAL.invulnerability; r.stun = RIVAL.stun; r.bombLock = RIVAL.bombLock; r.route = [this.cell(r.x, r.y)]; r.wait = 0; r.escapeUntil = 0; r.goal = null;
  }
  private hurtBoss(power: number) {
    const b = this.boss!, was = b.hp;
    if (was <= 0) return;
    const damage = this.worth(b, power, LOOP.hurt.king); if (!damage) return;
    b.hp = Math.max(0, b.hp - damage); this.emit(b.hp === 0 ? 'bossDefeat' : 'bossHit', b.x, b.y); b.invulnerability = BOSS.invulnerability;
    if (b.hp === 0) { this.hitStop = Math.max(this.hitStop, .14); b.state = 'defeated'; }
    for (const line of [8, 4]) if (was > line && b.hp <= line && b.hp > 0) { b.phaseFlash = .35; this.emit('phase', b.x, b.y); }
  }
  /** More imps, whenever the floor gets quiet. In the furnace they come up through the grates once he's angry. */
  private vents() {
    const up = this.minions.filter(m => !m.dead).length, king = this.boss, furious = king && king.hp > 0 && king.hp <= 8;
    if (king ? !furious || up >= (king.hp <= 4 ? 3 : 2) : !this.reserve || up >= FLOORS[this.floor - 1].crowd) return;
    if (this.time < this.nextImp) return;
    this.nextImp = this.time + (king ? 4.5 : up < 2 ? .7 : 2.6);
    const p = this.cell(this.player.x, this.player.y), spots: { col: number; row: number }[] = [];
    if (king) for (const [col, row] of [[4, 2], [10, 2], [4, 10], [10, 10]]) spots.push({ col, row });
    else this.board.forEach((line, row) => line.forEach((t, col) => { if (t === 'floor') spots.push({ col, row }); }));
    const free = spots.filter(c => this.board[c.row][c.col] === 'floor' && Math.abs(c.col - p.col) + Math.abs(c.row - p.row) >= 5 && !this.bombs.some(b => b.col === c.col && b.row === c.row));
    if (!free.length) return;
    const at = free[Math.floor(this.random() * free.length)], slot = this.minions.findIndex(m => m.dead && m.deathAge > .5);
    if (slot < 0 && this.minions.length >= 6) return;
    let spare = 1; while (this.minions.some(m => m.id === spare)) spare++;
    const id = slot < 0 ? spare : this.minions[slot].id, imp = createMinion(id, at.col, at.row, this.floor, LOOP.hatch);
    if (slot < 0) this.minions.push(imp); else this.minions[slot] = imp;
    if (!king) this.reserve--;
    this.emit('hatch', imp.x, imp.y);
  }
  /** What the Welder and the Hood should be afraid of: real bombs, plus your past selves about to go off. */
  private hazards(within = 1.5): Bomb[] {
    return [...this.bombs, ...this.echoes.flatMap(e => {
      const left = (e.popAt - this.tick) * C.step; if (left > within) return [];
      const at = this.cell(e.x[e.len - 1], e.y[e.len - 1]);
      return [{ id: -e.id, owner: 0, escape: [], ...at, fuse: Math.max(.05, left), pass: true, direction: null, travel: 0, remote: false, range: e.reach } as Bomb];
    })];
  }
  private startBoss() {
    this.stage=2;this.floor=KING_FLOOR;this.reserve=0;this.clearLoops();this.board=bossBoard();this.minions=[];this.rivals=[];this.bombs=[];this.flames=[];this.debris=[];this.boss=createBoss();this.clearAge=-1;
    this.pickups=[];
    if(this.capacity<LOOP.selvesCap)this.pickups.push({col:5,row:10,kind:'bomb',visible:false});
    if(this.range<2)this.pickups.push({col:9,row:10,kind:'fire',visible:false});
    // Protection outlasts the intro hold so the opening beat is never a cheap hit.
    Object.assign(this.player,{x:72,y:552,moving:false});this.protection=Math.max(C.protection,STAGING.bossIntro+.5);this.sync();this.hintStarted=this.time;this.notice='CHAINS HURT HIM MOST';this.noticeUntil=this.time+3;this.stageStartedAt=this.time;
    this.emit('bossIntro',this.boss.x,this.boss.y);
  }
  private updateRivals() {
    for (const r of this.rivals) {
      r.previousX=r.x;r.previousY=r.y;
      r.invulnerability=Math.max(0,r.invulnerability-C.step);r.stun=Math.max(0,r.stun-C.step);r.bombLock=Math.max(0,r.bombLock-C.step);r.decision=Math.max(0,r.decision-C.step);
      r.hitIds = new Set([...r.hitIds].filter(id=>this.flames.some(f=>f.id===id)));
      if(r.hp<=0){r.deathAge+=C.step;continue;}
      if(!this.rivalPockets[r.id-1].active||r.stun>0)continue;
      const here={col:Math.floor(r.x/C.tile),row:Math.floor(r.y/C.tile)};
      const others=[...this.rivals.filter(o=>o!==r&&o.hp>0),this.player].map(o=>({col:Math.floor(o.x/C.tile),row:Math.floor(o.y/C.tile)}));
      const bodies:Body[]=[...this.rivals.filter(o=>o!==r&&o.hp>0),...(this.dead?[]:[this.player])].map(o=>({x:o.x,y:o.y,radius:C.radius}));
      const centered=Math.abs(r.x-(here.col+.5)*C.tile)<.01&&Math.abs(r.y-(here.row+.5)*C.tile)<.01;
      if(centered&&r.decision<=0&&r.wait<=0){
        r.decision=RIVAL.reaction;
        const oldest=this.bombs.find(b=>b.owner===r.id&&b.remote);
        if(oldest&&this.time>=r.escapeUntil){
          const blast=footprint(this.board,this.bombs,oldest,oldest.range,oldest.id);
          const projected=dangerMap(this.board,this.bombs.map(b=>b===oldest?{...b,fuse:0}:b),this.flames);
          const threatened=(projected.intervals.get(key(here))??[]).some(i=>i.start<.5);
          const hitsPlayer=blast.some(c=>overlapsTile(this.player.x,this.player.y,c.col,c.row));
          const useful=blast.some(c=>this.board[c.row]?.[c.col]==='soft')||(hitsPlayer&&this.protection<=0);
          // A remote bomb that has sat for a full fuse is spent pressure: clear it so it frees capacity.
          const stale=this.time-(oldest.placedAt??this.time)>=C.bombFuse;
          if(!threatened&&(useful||stale)&&!(hitsPlayer&&this.protection>0))this.detonate(oldest);
        }
        const danger=dangerMap(this.board,this.hazards(),this.flames);
        if(this.time<r.escapeUntil){
          let elapsed=0;let prior=here;let valid=true;
          for(const cell of r.route){const end=elapsed+(cell.wait??C.tile/r.speed);
            for(const c of [prior,cell])if(danger.remote.has(key(c))||(danger.intervals.get(key(c))??[]).some(i=>i.start<end+RIVAL.margin&&i.end>elapsed))valid=false;
            if(danger.blocked.has(key(cell))&&key(cell)!==key(here))valid=false;
            elapsed=end;prior=cell;
          }
          if((danger.intervals.get(key(prior))??[]).some(i=>i.start<r.escapeUntil-this.time&&i.end>elapsed)||danger.remote.has(key(prior)))valid=false;
          if(valid){travelRival(r,this.board,this.bombs,bodies);continue;}
          r.escapeUntil=0;r.route=[];
        }
        const urgent=(danger.intervals.get(key(here))??[]).some(i=>i.start<.9)||danger.remote.has(key(here));
        const routes=timedRoutes(r,this.board,danger,others,urgent?Math.min(3,Math.max(.9,...(danger.intervals.get(key(here))??[]).map(i=>i.end))):0);
        const viable=routes.filter(p=>p.route.length>0);
        // Strong safety priorities precede aggression. Unknown remote timing is never guessed.
        if(urgent){
          const escapes=viable.length?viable:timedRoutes(r,this.board,danger,others,0,true).filter(p=>p.route.length>0&&!danger.remote.has(key(p.cell)));
          escapes.sort((a,b)=>a.time-b.time||key(a.cell).localeCompare(key(b.cell)));
          r.route=escapes[0]?.route??[];r.goal=null;
        } else {
          let acted=false;
          if(r.bombLock<=0){
            for(const direction of Object.keys(DIRECTIONS) as Direction[]){
              const [dx,dy]=DIRECTIONS[direction];const bomb=this.bombs.find(b=>!b.direction&&b.col===here.col+dx&&b.row===here.row+dy);
              if(!bomb||!this.laneFree(bomb,direction)||bomb.fuse<.6)continue;
              const moved={...bomb,direction,pass:false,escape:[]};
              const possible=this.bombs.map(b=>b===bomb?moved:b);
              const escape=timedRoutes(r,this.board,dangerMap(this.board,possible,this.flames),others,Math.min(3,bomb.fuse+C.lethalLife+RIVAL.margin)).filter(p=>p.route.length>0).sort((a,b)=>a.time-b.time);
              const pressure=footprint(this.board,possible,{col:bomb.col+dx,row:bomb.row+dy},bomb.range,bomb.id).some(c=>this.board[c.row]?.[c.col]==='soft'||overlapsTile(this.player.x,this.player.y,c.col,c.row));
              if(pressure&&escape.length){this.kick(bomb,direction);r.route=escape[0].route;r.escapeUntil=this.time+Math.min(3,bomb.fuse+C.lethalLife+RIVAL.margin);r.bombLock=.45;acted=true;break;}
            }
            if(!acted&&this.bombs.filter(b=>b.owner===r.id).length<r.capacity&&!this.bombBlockers(true).some(c=>key(c)===key(here))&&this.bombs.length+this.flames.length<24){
              const proposed:Bomb={id:this.nextId,owner:r.id,escape:[r.id],...here,fuse:C.bombFuse,remote:false,range:r.range,pass:overlapsTile(this.player.x,this.player.y,here.col,here.row),direction:null,travel:0};
              const targets=footprint(this.board,this.bombs,here,r.range);
              const playerDistance=(c:{col:number;row:number})=>Math.abs(c.col-Math.floor(this.player.x/C.tile))+Math.abs(c.row-Math.floor(this.player.y/C.tile));
              const visibleGoals=this.pickups.filter(p=>p.visible&&this.rivalWants(r,p.kind));
              const useful=targets.some(c=>overlapsTile(this.player.x,this.player.y,c.col,c.row)||this.board[c.row]?.[c.col]==='soft'&&(playerDistance(c)<playerDistance(here)||visibleGoals.some(p=>Math.abs(c.col-p.col)+Math.abs(c.row-p.row)<Math.abs(here.col-p.col)+Math.abs(here.row-p.row))));
              const threatensProtected=this.protection>0&&targets.some(c=>overlapsTile(this.player.x,this.player.y,c.col,c.row));
              if(useful&&!threatensProtected){
                const escape=timedRoutes(r,this.board,dangerMap(this.board,[...this.hazards(),proposed],this.flames),others,C.bombFuse+C.lethalLife+RIVAL.margin).filter(p=>p.route.length>0).sort((a,b)=>a.time-b.time);
                if(escape.length){this.nextId++;if(r.remote){proposed.remote=true;proposed.fuse=Infinity;}proposed.placedAt=this.time;this.bombs.push(proposed);this.emit('place',r.x,r.y);r.route=escape[0].route;r.escapeUntil=this.time+C.bombFuse+C.lethalLife+RIVAL.margin;r.bombLock=.45;acted=true;}
              }
            }
          }
          if(!acted){
            const playerCell={col:Math.floor(this.player.x/C.tile),row:Math.floor(this.player.y/C.tile)};
            const rank=(p:typeof viable[number])=>{
              const distance=Math.abs(p.cell.col-playerCell.col)+Math.abs(p.cell.row-playerCell.row);
              const pickup=this.pickups.some(item=>item.visible&&this.rivalWants(r,item.kind)&&key(item)===key(p.cell))?6:0;
              const recent=r.recent.includes(key(p.cell))?3:0;
              const held=r.goal&&key(r.goal)===key(p.cell)&&this.time<r.goalUntil?-6:0;
              return distance*2-pickup+(r.id===2&&p.cell.col!==playerCell.col&&p.cell.row!==playerCell.row?-1:0)+p.time+recent+held;
            };
            viable.sort((a,b)=>rank(a)-rank(b)||a.time-b.time||key(a.cell).localeCompare(key(b.cell)));
            const unique=viable.filter((p,i)=>viable.findIndex(o=>key(o.cell)===key(p.cell))===i);
            const choice=unique[this.random()<.125&&unique.length>1?1:0];
            if(choice){r.route=choice.route;r.goal=choice.cell;r.goalUntil=this.time+RIVAL.goalHold;}
            else r.route=[];
          }
        }
      }
      travelRival(r,this.board,this.bombs,bodies);
    }
  }
  private rivalWants(r:Rival, kind:PickupKind) {
    return kind==='bomb'?r.capacity<4:kind==='fire'?r.range<5:kind==='speed'?r.speed<201:kind==='heart'?r.hp<RIVAL.hp:!r.remote;
  }
  private updatePickups() {
    this.pickups = this.pickups.filter(pickup => {
      const flames = this.flames.filter(f => f.cells.some(c => c.col === pickup.col && c.row === pickup.row));
      if (!pickup.visible) {
        if (this.board[pickup.row][pickup.col] === 'floor' && flames.length === 0) {pickup.visible = true;pickup.revealedAt=this.time;this.emit('reveal',(pickup.col+.5)*48,(pickup.row+.5)*48);}
        return true;
      }
      if (flames.some(f => f.age < C.lethalLife)) return false;
      const playerEligible=overlapsTile(this.player.x,this.player.y,pickup.col,pickup.row)&&!(pickup.kind==='heart'&&this.lives===3);
      if(!playerEligible){
        const rival=this.rivals.find(r=>r.hp>0&&this.rivalWants(r,pickup.kind)&&overlapsTile(r.x,r.y,pickup.col,pickup.row));
        if(!rival)return true;
        if(pickup.kind==='bomb')rival.capacity=Math.min(4,rival.capacity+1);
        if(pickup.kind==='fire')rival.range=Math.min(5,rival.range+1);
        if(pickup.kind==='speed')rival.speed=Math.min(201,rival.speed+12);
        if(pickup.kind==='heart')rival.hp=Math.min(RIVAL.hp,rival.hp+1);
        if(pickup.kind==='remote')rival.remote=true;
        this.emit('collect',(pickup.col+.5)*48,(pickup.row+.5)*48,['bomb','fire','speed','heart','remote'].indexOf(pickup.kind));
        this.notice=`THE ${rival.id===1?'WELDER':'HOOD'} TOOK THAT ONE`;this.noticeUntil=this.time+2;
        return false;
      }
      if (pickup.kind === 'heart' && this.lives === 3) return true;
      if (pickup.kind === 'bomb') this.capacity = Math.min(LOOP.selvesCap, this.capacity + 1);
      if (pickup.kind === 'fire') this.range = Math.min(2, this.range + 1);
      if (pickup.kind === 'speed') this.speed = Math.min(201, this.speed + 12);
      if (pickup.kind === 'heart') this.lives = Math.min(3, this.lives + 1);
      if (pickup.kind === 'remote') { this.remote = true; this.hintStarted = this.time; }
      this.emit('collect',(pickup.col+.5)*48,(pickup.row+.5)*48,['bomb','fire','speed','heart','remote'].indexOf(pickup.kind));
      this.notice = PICKED[pickup.kind];
      this.noticeUntil = this.time + 2;
      return false;
    });
  }
  bombPosition(b: Bomb) {
    const [dx, dy] = b.direction ? DIRECTIONS[b.direction] : [0, 0];
    return { x: (b.col + 0.5) * C.tile + dx * b.travel, y: (b.row + 0.5) * C.tile + dy * b.travel };
  }
  private bombBlockers(includePass = false) {
    return this.bombs.flatMap(b => {
      if (b.pass && !includePass) return [];
      const cells = [{ col: b.col, row: b.row }];
      if (b.direction) { const [dx, dy] = DIRECTIONS[b.direction]; cells.push({ col: b.col + dx, row: b.row + dy }); }
      return cells;
    });
  }
  private laneFree(b: Bomb, direction: Direction) {
    const [dx, dy] = DIRECTIONS[direction], col = b.col + dx, row = b.row + dy;
    return this.board[row]?.[col] === 'floor' && !this.bombs.some(other => {
      if (other === b) return false;
      if (other.col === col && other.row === row) return true;
      if (!other.direction) return false;
      const [ox, oy] = DIRECTIONS[other.direction];
      return other.col + ox === col && other.row + oy === row;
    }) && !overlapsTile(this.player.x, this.player.y, col, row) && !this.minions.some(m => !m.dead && overlapsTile(m.x, m.y, col, row)) && !this.rivals.some(r=>r.hp>0&&overlapsTile(r.x,r.y,col,row)) && !(this.boss&&this.boss.hp>0&&overlapsTile(this.boss.x,this.boss.y,col,row,BOSS.radius));
  }
  private kick(b: Bomb, direction: Direction) {
    if (this.laneFree(b, direction)) { b.direction = direction; b.pass = false; this.kickAge=0;const p=this.bombPosition(b);this.emit('kick',p.x,p.y); }
  }
  private advanceBombs() {
    // Stable time-to-center ordering; destination reservations prevent opposing bombs overlapping.
    const moving = this.bombs.filter(b => b.direction).sort((a, b) => (C.tile - a.travel) - (C.tile - b.travel) || a.id - b.id);
    for (const b of moving) {
      b.travel += (b.kickSpeed??C.kickSpeed) * C.step;
      if (b.travel >= C.tile && b.direction) {
        const [dx, dy] = DIRECTIONS[b.direction];
        // Something may have claimed the reserved tile mid-slide; stop short instead of stacking.
        if (this.bombs.some(o => o !== b && o.col === b.col + dx && o.row === b.row + dy)) { b.direction = null; b.travel = 0; }
        else {
          b.col += dx; b.row += dy; b.travel -= C.tile;
          if (!this.laneFree(b, b.direction)) { b.direction = null; b.travel = 0; }
        }
      }
      // Trigger against every reserved tile so a moving bomb cannot cross a live flame unnoticed.
      const hot = this.flames.find(f => f.age < C.lethalLife && f.cells.some(c => c.col === b.col && c.row === b.row || b.direction && c.col === b.col + DIRECTIONS[b.direction][0] && c.row === b.row + DIRECTIONS[b.direction][1]));
      if (hot) this.trigger(b, hot.combo);
    }
  }
  /** Kept for the AI's sake: nobody but the Welder, the Hood and the King drops bombs any more. */
  placeBomb() {
    const col = Math.floor(this.player.x / C.tile), row = Math.floor(this.player.y / C.tile);
    if (this.bombs.length + this.flames.length >= 24 || this.bombs.filter(b => b.owner === 0).length >= this.capacity || this.board[row]?.[col] !== 'floor' || this.bombBlockers(true).some(b => b.col === col && b.row === row)) return;
    this.bombs.push({ id: this.nextId++, owner: 0, placedAt:this.time, escape: this.rivals.filter(r=>r.hp>0&&overlapsTile(r.x,r.y,col,row)).map(r=>r.id), col, row, fuse: this.remote ? Infinity : C.bombFuse, remote: this.remote, range: this.range, pass: true, direction: null, travel: 0 }); this.placed = true;this.placementAge=0;this.emit('place',(col+.5)*48,(row+.5)*48);
  }
  private detonate(bomb: Bomb) {
    const x=(bomb.col+.5)*48,y=(bomb.row+.5)*48;
    this.emit('explode',x,y,bomb.id%5);
    // A flame-triggered bomb extends its chain if the previous link blew within the window; otherwise it starts one.
    const combo:Combo=bomb.combo&&this.time-bomb.combo.at<=C.comboWindow?bomb.combo:{count:0,at:0};
    combo.count++;combo.at=this.time;if(combo.count>=2)this.emit('combo',x,y,combo.count);
    this.bombs = this.bombs.filter(b => b.id !== bomb.id);
    const cells = [{ col: bomb.col, row: bomb.row }];
    for (const [dx, dy] of Object.values(DIRECTIONS)) for (let n = 1; n <= bomb.range; n++) {
      const col = bomb.col + dx * n, row = bomb.row + dy * n;
      if (!this.board[row]?.[col] || this.board[row][col] === 'hard') break;
      cells.push({ col, row });
      if (this.board[row][col] === 'soft') {
        this.board[row][col] = 'floor';this.emit('block',(col+.5)*48,(row+.5)*48);
        if (this.debris.length < 32) this.debris.push({ col, row, age: 0 });
        break;
      }
      const hit = this.bombs.find(b => occupied(b).some(c=>c.col===col&&c.row===row));
      if (hit) { this.trigger(hit, combo); break; }
    }
    this.flames.push({ id: this.nextId++, cells, age: 0, combo });
  }
  private respawn() {
    const pockets = [[1,11],[13,11],[1,1],[13,1]].filter(([col,row]) => {
      if(this.board[row][col]!=='floor')return false;
      const origin={col,row};const blast=new Set(footprint(this.board,[],origin,2).map(key));
      const queue=[{col,row,steps:0}],seen=new Set([key(origin)]);
      for(let i=0;i<queue.length;i++){
        const c=queue[i];if(!blast.has(key(c)))return true;
        if((c.steps+1)*C.tile/this.speed>C.bombFuse-RIVAL.margin)continue;
        for(const [dx,dy] of Object.values(DIRECTIONS)){
          const next={col:c.col+dx,row:c.row+dy,steps:c.steps+1};
          if(this.board[next.row]?.[next.col]==='floor'&&!seen.has(key(next))){seen.add(key(next));queue.push(next);}
        }
      }
      return false;
    });
    pockets.sort((a,b) => {
      const safety = ([col,row]: number[]) => Math.min(10000,...[...this.minions.filter(m=>!m.dead),...this.rivals.filter(r=>r.hp>0),...(this.boss&&this.boss.hp>0?[this.boss]:[])].map(m=>Math.hypot(m.x-(col+.5)*C.tile,m.y-(row+.5)*C.tile)));
      return safety(b)-safety(a);
    });
    const [col,row]=pockets[0] ?? [1,11];
    Object.assign(this.player,{x:(col+.5)*C.tile,y:(row+.5)*C.tile,moving:false});this.sync();
  }
  private die() { if (this.dead || this.popFrames > 0) return; this.take = { x: [], y: [], face: [], walk: [] }; this.primedAt = Infinity; this.lives--; this.dead = true;this.hitStop=Math.max(this.hitStop,.05);this.emit('death',this.player.x,this.player.y); this.deathAge = 0; this.player.moving = false; this.bombs = []; if(this.boss&&this.boss.hp>0){this.boss.state='recover';this.boss.timer=.5;this.boss.marks=[];this.boss.target={x:this.boss.anchorX,y:this.boss.anchorY};} }

  private move(x: number, y: number, facing: Direction) {
    const p = this.player;const distance=Math.hypot(x-p.x,y-p.y);this.stepDistance+=distance;if(this.stepDistance>=24){this.stepDistance%=24;this.emit('step',x,y);} p.walk += distance / 13; p.x = x; p.y = y; p.facing = facing; p.moving = true;
  }
  reset() { this.events=[];this.epoch++;this.hitStop=0;this.placementAge=1;this.kickAge=1;this.stepDistance=0;this.floor=1;this.reserve=FLOORS[0].reserve;this.nextImp=3;this.tick=0;this.clearLoops();this.popFrames=0;this.immuneUntil=0;this.whistleAt=0;this.pops=0;this.bestChain=1;this.retries=0;this.board = boardOf(1); this.minions = createMinions(1); this.rivals = createRivals(1); this.clearAge = -1; this.stage=1; this.boss=null; this.rng = C.seed; for (const pocket of this.rivalPockets) pocket.active = false; Object.assign(this.player, { x: 72, y: 552, previousX: 72, previousY: 552, facing: 'up', walk: 0, moving: false }); this.time = 0; this.hintStarted = 0; this.stageStartedAt = 0; this.bombs = []; this.flames = []; this.debris = []; this.lives = 3; this.dead = false; this.deathAge = 0; this.protection = C.protection; this.moved = false; this.placed = false; this.nextId = 1; this.pickups = dropsOf(1); this.capacity = LOOP.selves; this.range = 0; this.speed = C.speed; this.remote = false; this.notice = ''; this.noticeUntil = 0; this.finalTime = null; this.newBest = false; }
  sync() { this.player.previousX = this.player.x; this.player.previousY = this.player.y; if(this.boss){this.boss.previousX=this.boss.x;this.boss.previousY=this.boss.y;} for(const r of this.rivals){r.previousX=r.x;r.previousY=r.y;} for(const m of this.minions){m.previousX=m.x;m.previousY=m.y;} }
}
