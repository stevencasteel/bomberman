/** The flow around the rules: record a take, rewind, stack it with the others, celebrate, move on. */
import { Band } from '../../shared/band.ts';
import { DOORS, hush, quiet, type Door } from '../../shared/doors.ts';
import { Controls } from './input.ts';
import { LEVELS, type Level } from './levels.ts';
import { HZ, IDLE, LINGER, LOOP, Sim, WAVE, boardOf, forecast, reachOf, type Forecast, type Track } from './sim.ts';
import { clamp, smooth } from '../../shared/art/ink.ts';

export type Phase = 'ready' | 'run' | 'rewind' | 'replay' | 'ending';
type Save = { reached: number; done: number[]; pops: number; chain: number; seconds: number; finished: boolean; muted: boolean };
const KEY = 'full-steam-again.v1';
const FRESH: Save = { reached: 0, done: [], pops: 0, chain: 1, seconds: 0, finished: false, muted: false };

function load(key: string): Save {
  try { return { ...FRESH, ...JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Save> }; } catch { return { ...FRESH }; }
}

export class Game {
  phase: Phase = 'ready';
  index = 0;
  echoes: Track[] = [];
  sim!: Sim;
  /** What the past selves will do this time if nobody interferes. */
  coming: Forecast[] = [];
  /** Loop time being shown, in ticks. Fractional, and not always going forwards. */
  t = 0;
  save: Save;

  /** Room sliding in from the right: 1 = just started, 0 = settled. */
  slide = 0; leaving: { sim: Sim; t: number } | null = null;
  /** Title lettering: 1 while it's up; counts seconds after it has been blown off. */
  titleUp = true; titleGone = 0;
  toast = ''; toastAge = 9;
  tries = 0; hinting = false;
  picking = false; pick = 0;
  endingAge = 0;
  trauma = 0; punch = 0; flash = 0;
  /** Seconds the clock has been stopped, waiting for you. */
  wait = 0;
  /** Seconds you've been standing about while it runs. */
  idle = 0;
  rate = 1;

  /** Set by the page: opens another part of the game over the top of this. */
  onDoor = (_: Door) => {};
  /** Best night-shift time in seconds, if there is one. */
  nightBest = 0;
  /** Biggest breakfast, in pieces of popcorn. */
  breakfastBest = 0;
  /** What else there is to open from here. In the room list they come after the last room. */
  doors: readonly Door[] = DOORS;

  private acc = 0; private freeze = 0; private slow = 0; private hold = 0;
  private from = 0; private over = 1; private age = 0; private keep = false;
  readonly controls: Controls; readonly audio: Band;

  readonly rooms: Level[]; private readonly key: string;

  /** Another front end can bring its own running order and keep its own save. */
  constructor(controls: Controls, audio: Band, rooms = LEVELS, key = KEY) {
    this.controls = controls; this.audio = audio; this.rooms = rooms; this.key = key; this.save = load(key);
    audio.muted = this.save.muted = quiet() ?? this.save.muted;
    this.enter(this.save.finished ? 0 : this.save.reached);
  }

  get level(): Level { return this.rooms[this.index]; }
  /** Is anything worth waiting for still in the air? */
  private get busy() {
    const s = this.sim;
    return s.blasts.some(b => s.t - b.t < reachOf(b.power) * WAVE + LINGER + 26) || s.selves.some(o => o.primedAt <= s.t + 9 && o.popAt > s.t);
  }

  private enter(index: number) {
    this.index = clamp(index, 0, this.rooms.length - 1);
    this.echoes = []; this.tries = 0; this.hinting = false; this.toastAge = 9;
    this.begin();
  }
  private begin() {
    this.sim = new Sim(this.level, this.echoes);
    this.coming = forecast(this.level, this.echoes);
    this.t = 0; this.acc = 0; this.freeze = this.slow = this.hold = 0; this.wait = this.idle = 0; this.rate = 1;
    this.phase = 'ready';
    this.audio.rewindBand(); this.audio.whistle(0);
  }
  private persist() { try { localStorage.setItem(this.key, JSON.stringify(this.save)); } catch { /* private windows keep no secrets */ } }
  private say(text: string) { this.toast = text; this.toastAge = 0; }

  update(dt: number) {
    const c = this.controls;
    c.poll();
    this.trauma = Math.max(0, this.trauma - dt * 1.9); this.punch *= Math.exp(-dt * 9); this.flash = Math.max(0, this.flash - dt * 4.5);
    this.toastAge += dt; if (!this.titleUp) this.titleGone += dt;
    if (this.slide > 0) { this.slide = Math.max(0, this.slide - dt / 0.75); if (this.slide === 0) this.leaving = null; }
    if (this.phase !== 'ending' && !document.hidden) this.save.seconds += dt;
    if (c.took('mute')) { this.save.muted = !this.save.muted; this.audio.mute(this.save.muted); hush(this.save.muted); this.persist(); this.say(this.save.muted ? 'sound off' : 'sound on'); }
    if (this.picking || this.titleUp) for (const d of this.doors) if (c.took(d)) return this.leave(d);
    if (this.picking) return this.choose();
    if (c.took('rooms')) { this.picking = true; this.pick = this.index; c.flush(); this.audio.duck(0); this.audio.whistle(0); this.audio.blip(); return; }

    if (this.phase === 'ending') {
      this.endingAge += dt;
      const tick = (this.endingAge * HZ) % LOOP;
      if (tick < this.t) this.audio.rewindBand();
      this.t = tick; this.audio.duck(1); this.audio.play(tick, 1, 6);
      if (this.endingAge > 2 && c.took('pop')) { this.titleUp = true; this.titleGone = 0; this.enter(0); }
      return;
    }
    if (this.phase === 'replay') return this.replay(dt);
    if (this.phase === 'rewind') return this.rewinding(dt);

    if (c.took('hint')) { this.hinting = !this.hinting; this.audio.blip(this.hinting); }
    if (c.took('skip') && this.tries >= 4 && this.index < this.rooms.length - 1) return this.advance();
    if (c.took('reset') && (this.echoes.length || this.t > 0)) { this.echoes = []; this.audio.peel(); return this.rewind(false, 0.5); }
    if (c.took('undo')) {
      if (this.phase === 'run' && !this.sim.won) return this.rewind(false, 0.5);
      if (this.echoes.length) { this.echoes.pop(); this.audio.peel(); this.begin(); }
    }

    if (this.phase === 'ready') {
      this.wait += dt;
      this.audio.duck(0, 0.02);
      // The button that skipped the encore shouldn't also be the first thing you do in the next room.
      if (this.slide > 0.3 || (this.wait < 1.1 && !this.echoes.length && !this.tries)) c.took('pop');
      if (this.slide > 0.3 || !(c.wantsToMove || c.peek('pop') || c.hurry)) return;
      this.phase = 'run'; this.audio.rewindBand(); this.audio.duck(1, 0.005);
    }
    this.running(dt);
  }

  private running(dt: number) {
    const s = this.sim, c = this.controls;
    if (this.freeze > 0) { this.freeze -= dt; return; }
    if (this.slow > 0) { this.slow -= dt; this.rate = 0.3; }
    else if (c.hurry && !s.won && !s.liveDone) this.rate = 4;
    else this.rate = s.liveDone && !this.busy && !s.won ? 5 : 1;

    this.acc += dt * HZ * this.rate;
    while (this.acc >= 1) {
      this.acc--;
      s.step(s.liveDone || s.won ? IDLE : c.next());
      this.react();
      if (this.freeze > 0) { this.acc = 0; break; }
    }
    this.t = Math.max(0, s.t - 1 + this.acc);
    this.idle = c.wantsToMove || c.hurry || s.liveDone ? 0 : this.idle + dt;
    this.audio.duck(s.won ? 0.35 : 1);
    this.audio.play(this.t, this.rate, this.echoes.length + (s.live.popAt <= s.t ? 0 : 1));
    this.audio.whistle(s.liveDone ? 0 : (this.t - LOOP * 0.68) / (LOOP * 0.32));

    if (s.won) {
      const last = s.level.king && s.level.king.armor >= 6;
      if (s.t - s.wonAt > (last ? 170 : 66) && this.slow <= 0) this.celebrate();
      return;
    }
    if (!s.settled) return;
    if (s.snuffedAt <= s.t) { this.hold += dt; if (this.hold > 0.55) { this.tries++; this.say("snuffed. that take doesn't count."); this.rewind(false); } return; }
    this.tries++;
    const room = this.echoes.length < this.level.selves - 1;
    if (!room && this.level.selves > 1) this.say('no more of you left. try that again, or take one back');
    this.rewind(room);
  }

  /** Turn what just happened into noise and motion. */
  private react() {
    const a = this.audio, s = this.sim;
    for (const n of s.notes) switch (n.kind) {
      case 'pop': {
        a.pop(n.power);
        this.trauma = Math.min(1, this.trauma + 0.22 + n.power * 0.11); this.punch = Math.min(0.1, this.punch + 0.012 + n.power * 0.011);
        this.freeze = Math.max(this.freeze, n.power > 1 ? 0.022 + n.power * 0.014 : 0.015);
        this.flash = Math.max(this.flash, (n.power - 2) * 0.09);
        this.save.chain = Math.max(this.save.chain, n.power);
        if (s.live.popAt === s.t) { this.save.pops++; a.whistle(0); }
        if (this.titleUp) { this.titleUp = false; this.titleGone = 0; }
        break;
      }
      case 'crate': a.crate(); break;
      case 'kill': a.imp(); if (s.imps[n.imp].king) { a.slam(); this.trauma = 1; } break;
      case 'clank': a.clank(); break;
      case 'step': a.step(false); break;
      case 'bump': a.bump(); break;
      case 'gate': a.gate(n.open); break;
      case 'snuff': a.snuff(); a.whistle(0); a.duck(0); this.trauma = Math.max(this.trauma, 0.3); break;
      case 'slam': if (s.imps.some(i => i.king && i.diedAt > s.t)) { a.slam(); this.trauma = Math.min(1, this.trauma + 0.6); } break;
      case 'win': this.slow = s.level.king && s.level.king.armor >= 6 ? 1.3 : 0.55; break;
      default: break;
    }
  }

  private rewind(keep: boolean, speed = 1) {
    this.phase = 'rewind'; this.keep = keep;
    this.controls.letGo();
    this.from = Math.max(this.t, 1); this.age = 0;
    this.over = (0.34 + 0.5 * Math.min(1, this.from / LOOP)) * speed;
    this.audio.duck(0, 0.015); this.audio.whistle(0); this.audio.rewind(this.over);
  }
  private rewinding(dt: number) {
    this.age += dt;
    this.t = this.from * (1 - smooth(this.age / this.over));
    this.rate = -this.from / HZ / this.over;
    if (this.age < this.over) return;
    if (this.keep) this.echoes.push(this.sim.live.track);
    this.begin();
  }

  private celebrate() {
    this.audio.whistle(0);
    if (!this.save.done.includes(this.index)) this.save.done.push(this.index);
    this.save.reached = Math.max(this.save.reached, Math.min(this.rooms.length - 1, this.index + 1));
    this.persist();
    const king = this.level.king;
    this.phase = 'replay'; this.from = king?.armor === 6 ? this.sim.t : Math.min(this.sim.t, this.sim.wonAt + 50); this.t = 0; this.age = -0.45; this.controls.flush();
    this.audio.rewind(0.4); this.audio.rewindBand(); this.audio.duck(0, 0.02);
  }
  /** Everyone at once, with the whole band. */
  private replay(dt: number) {
    const was = this.t;
    this.age += dt;
    this.rate = Math.max(1, this.from / 360);
    if (this.age < 0) this.t = this.from * smooth(-this.age / 0.45);
    else {
      if (was >= this.from - 0.01 && this.age < 0.1) this.audio.rewindBand();
      this.t = Math.min(this.from, this.age * HZ * this.rate);
      this.audio.duck(1, 0.01); this.audio.play(this.t, this.rate, 6);
      for (const b of this.sim.blasts) if (b.t > was && b.t <= this.t) { this.audio.pop(b.power); this.trauma = Math.min(1, this.trauma + 0.2 + b.power * 0.1); this.punch = Math.min(0.1, this.punch + b.power * 0.012); }
      for (const at of this.sim.crateGone.values()) if (at > was && at <= this.t) this.audio.crate();
      for (const i of this.sim.imps) if (i.diedAt > was && i.diedAt <= this.t) this.audio.imp();
    }
    const done = this.t >= this.from;
    if (done) this.hold += dt;
    if ((this.age > 0.2 && (this.controls.took('pop') || this.controls.took('skip'))) || this.hold > 0.35) { this.hold = 0; this.audio.fanfare(); this.advance(); }
  }

  private advance() {
    this.audio.duck(0, 0.05); this.audio.whistle(0);
    if (this.index === this.rooms.length - 1) {
      this.phase = 'ending'; this.endingAge = 0; this.t = 0; this.save.finished = true; this.persist(); this.audio.rewindBand(); this.controls.flush();
      return;
    }
    this.leaving = { sim: this.sim, t: this.t }; this.slide = 1;
    this.save.reached = Math.max(this.save.reached, this.index + 1); this.persist();
    this.enter(this.index + 1);
    this.controls.letGo();
  }

  // --- Room list --------------------------------------------------------------------------------

  readonly columns = 6;
  private choose() {
    const c = this.controls, d = c.nudge(), top = this.save.finished ? this.rooms.length - 1 : this.save.reached;
    if (d !== null) {
      const next = this.beside(d, top);
      if (next >= 0 && next !== this.pick) { this.pick = next; this.audio.blip(); }
    }
    if (c.took('rooms') || c.took('undo')) { this.picking = false; this.audio.blip(false); }
    if (c.took('pop')) this.go(this.pick);
    c.flush();
  }
  /** What's next to the picked tile. The first door finishes the last row of rooms, the others share the row below, and none is ever locked. */
  private beside(d: number, top: number): number {
    const n = this.rooms.length, at = this.pick - n, last = this.doors.length - 1;
    if (at < 0) {
      const to = this.pick + [-this.columns, 1, this.columns, -1][d];
      return to <= top ? to : last >= 0 && (d === 2 || d === 1) ? n : -1;
    }
    if (d === 0) return at ? n : Math.min(top, n + 1 - this.columns);
    if (d === 1) return at < last ? this.pick + 1 : -1;
    if (d === 2) return at === 0 && last > 0 ? n + 1 : -1;
    return at ? this.pick - 1 : top;
  }
  leave(door: Door) { this.picking = false; this.controls.clear(); this.audio.blip(); this.audio.duck(0); this.audio.whistle(0); this.persist(); this.onDoor(door); }
  /** Home again, and somebody may have turned the sound off while you were out. */
  back() { this.controls.wake(); this.save.muted = quiet() ?? this.save.muted; this.audio.mute(this.save.muted); }
  go(index: number) {
    const door = this.doors[index - this.rooms.length]; if (door) return this.leave(door);
    if (index > (this.save.finished ? this.rooms.length - 1 : this.save.reached)) return;
    this.picking = false; this.titleUp = false; this.titleGone = 9; this.slide = 0; this.leaving = null;
    this.enter(index); this.controls.flush(); this.audio.blip();
  }

  /** Where the authored solution blows each self, for players who ask. */
  hints(): { cell: number; label: string }[] {
    if (!this.hinting) return [];
    const { w, start } = boardOf(this.level);
    return this.level.solution.map((script, i) => {
      let cell = start;
      for (const token of script.split(' ')) { const d = 'URDL'.indexOf(token[0]); if (d >= 0) cell += [-w, 1, w, -1][d] * Number(token.slice(1)); }
      return { cell, label: String(i + 1) };
    });
  }
}
