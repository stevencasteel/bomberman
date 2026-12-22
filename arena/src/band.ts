/**
 * A clockwork band. The loop is eight seconds, which is four bars at 120, and the tune is written so that
 * the pressure peaks on a dominant chord: the only thing that resolves it is starting again.
 * Every past self brings an instrument.
 */
/** Eight seconds in ticks, the same length as the longest take. */
const LOOP = 480;

const SIXTEENTH = LOOP / 64;
/** Resting level of the band against the bangs. */
const BAND = 0.72;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** Am, F, Dm, E7. */
const CHORDS = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 62]];
const ROOTS = [45, 41, 38, 40], FIFTHS = [52, 48, 45, 47];
/** Eighth notes, four bars; 0 is a breath. */
const TUNE = [76, 0, 72, 74, 76, 0, 81, 0, 77, 0, 76, 74, 72, 0, 69, 0, 74, 0, 76, 77, 81, 0, 77, 0, 76, 0, 80, 0, 83, 0, 80, 76];
const UNDER = [69, 0, 0, 0, 72, 0, 0, 0, 69, 0, 0, 0, 65, 0, 0, 0, 65, 0, 0, 0, 74, 0, 0, 0, 71, 0, 0, 0, 74, 0, 0, 0];
/** Each link of a chain climbs the scale. */
const BELLS = [69, 72, 76, 81, 84, 88, 93];

export class Band {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode; private band!: GainNode; private fx!: GainNode; private room!: ConvolverNode;
  private hiss!: AudioBuffer;
  private whistleGain!: GainNode; private whistleOsc: OscillatorNode[] = [];
  private next = 0;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    let ctx: AudioContext;
    try { ctx = new AudioContext(); } catch { return; }
    this.ctx = ctx;
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -16; squash.ratio.value = 5; squash.attack.value = 0.004; squash.release.value = 0.16;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(squash).connect(ctx.destination);
    this.band = ctx.createGain(); this.band.gain.value = BAND; this.band.connect(this.master);
    this.fx = ctx.createGain(); this.fx.gain.value = 0.9; this.fx.connect(this.master);

    this.hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // A small tiled room.
    const tail = ctx.createBuffer(2, ctx.sampleRate * 1.1, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = tail.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.4; }
    this.room = ctx.createConvolver(); this.room.buffer = tail;
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    this.room.connect(wet).connect(this.master);
    this.band.connect(this.room); this.fx.connect(this.room);

    // The whistle is always there, just very, very quiet.
    this.whistleGain = ctx.createGain(); this.whistleGain.gain.value = 0; this.whistleGain.connect(this.master);
    for (const [f, v] of [[1180, 0.5], [1187, 0.4], [2368, 0.12]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = v; o.connect(g).connect(this.whistleGain); o.start(); this.whistleOsc.push(o);
    }
    const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = this.hiss; n.loop = true; bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 1.2; g.gain.value = 0.5; n.connect(bp).connect(g).connect(this.whistleGain); n.start();
  }

  mute(on: boolean) { this.muted = on; if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.8, this.ctx.currentTime, 0.02); }

  /** The last two seconds. 0 = calm, 1 = about to blow. */
  whistle(level: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.max(0, Math.min(1, level));
    this.whistleGain.gain.setTargetAtTime(v * v * 0.075, t, 0.03);
    this.whistleOsc.forEach((o, i) => o.frequency.setTargetAtTime([1180, 1187, 2368][i] * (1 + v * 0.42), t, 0.05));
  }

  // --- Band -------------------------------------------------------------------------------------

  /** Called every frame while time is moving. Schedules whatever falls inside the next slice of loop time. */
  play(tick: number, rate: number, players: number) {
    if (!this.ctx || rate <= 0) return;
    const now = this.ctx.currentTime, ahead = tick + 0.1 * 60 * rate;
    while (this.next * SIXTEENTH < tick - 4) this.next++;
    for (; this.next * SIXTEENTH < ahead && this.next < 64; this.next++) {
      const swing = this.next % 2 ? 1.1 : 0;
      this.beat(this.next, now + Math.max(0, (this.next * SIXTEENTH + swing - tick) / 60 / rate), players, 0.125 / rate);
    }
  }
  rewindBand() { this.next = 0; }
  duck(level: number, over = 0.04) { if (this.ctx) this.band.gain.setTargetAtTime(level * BAND, this.ctx.currentTime, over); }

  private beat(i: number, t: number, players: number, len: number) {
    const bar = i >> 4, s = i & 15, chord = CHORDS[bar], eighth = i >> 1;
    // You: a ticking clock and a heartbeat.
    if (s % 4 === 0) this.ping(t, s % 8 ? 1500 : 1900, 0.03, 0.2, 'square');
    if (s === 0 || s === 8) this.thump(t, 118, 46, 0.14, 0.5);
    if (s === 0 || s === 6) this.tuba(t, ROOTS[bar], 0.2, 0.32);
    if (players >= 2) {
      if (s === 8) this.tuba(t, FIFTHS[bar], 0.2, 0.42); if (s === 0) this.tuba(t, ROOTS[bar], 0.22, 0.3); if (s === 14) this.tuba(t, FIFTHS[bar] - (bar === 3 ? 3 : 5), 0.1, 0.3);
      if (s % 8 === 4) for (const m of chord) this.reed(t, m + 12, len * 1.5, 0.07);
    }
    if (players >= 3) {
      if (s % 2 === 0) this.puff(t, s % 4 === 2 ? 0.08 : 0.035, s % 4 === 2 ? 0.2 : 0.09);
      if (s === 4 || s === 12) this.anvil(t, 0.22); if (s === 11 && bar % 2) this.anvil(t, 0.1);
    }
    if (players >= 4 && s % 2 === 0) { const arp = [0, 1, 2, 1, 0, 2, 1, 2][eighth % 8]; this.box(t, chord[arp] + 24, 0.15); }
    if (players >= 5 && s % 2 === 0 && TUNE[eighth]) this.pipe(t, TUNE[eighth], len * (TUNE[(eighth + 1) % 32] ? 1.9 : 3.6), 0.12);
    if (players >= 6) { if (s % 2 === 0 && UNDER[eighth]) this.pipe(t, UNDER[eighth], len * 6, 0.1); if (s % 4 === 3) this.puff(t, 0.05, 0.08); }
  }

  private env(t: number, peak: number, attack: number, decay: number, out: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(out); return g;
  }
  private osc(t: number, type: OscillatorType, freq: number, dur: number, out: AudioNode, to?: number, detune = 0) {
    const o = this.ctx!.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  private noise(t: number, type: BiquadFilterType, from: number, to: number, dur: number, peak: number, out: AudioNode, q = 0.8, attack = 0.002) {
    const n = this.ctx!.createBufferSource(), f = this.ctx!.createBiquadFilter();
    n.buffer = this.hiss; n.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    n.connect(f).connect(this.env(t, peak, attack, dur, out)); n.start(t, Math.random()); n.stop(t + dur + attack + 0.05);
  }

  private ping(t: number, f: number, dur: number, v: number, type: OscillatorType) { this.osc(t, type, f, dur, this.env(t, v * 0.5, 0.001, dur, this.band)); }
  private thump(t: number, from: number, to: number, dur: number, v: number) { this.osc(t, 'sine', from, dur, this.env(t, v, 0.002, dur, this.band), to); }
  private tuba(t: number, m: number, dur: number, v: number) {
    const f = this.ctx!.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + dur + 0.1); f.connect(this.env(t, v, 0.008, dur + 0.12, this.band));
    this.osc(t, 'sawtooth', hz(m), dur + 0.12, f); this.osc(t, 'sine', hz(m), dur + 0.12, f);
  }
  private reed(t: number, m: number, dur: number, v: number) {
    const f = this.ctx!.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1900; f.connect(this.env(t, v, 0.01, dur, this.band));
    this.osc(t, 'sawtooth', hz(m), dur, f, undefined, 7); this.osc(t, 'square', hz(m), dur, f, undefined, -8);
  }
  private puff(t: number, dur: number, v: number) { this.noise(t, 'highpass', 6200, 5200, dur, v, this.band); }
  private anvil(t: number, v: number) { for (const [f, k] of [[1046, 1], [1571, 0.7], [2793, 0.45]]) this.osc(t, 'triangle', f, 0.16, this.env(t, v * k, 0.001, 0.16, this.band)); }
  private box(t: number, m: number, v: number) { this.osc(t, 'sine', hz(m), 0.35, this.env(t, v, 0.002, 0.33, this.band)); this.osc(t, 'sine', hz(m) * 4, 0.08, this.env(t, v * 0.3, 0.001, 0.07, this.band)); }
  private pipe(t: number, m: number, dur: number, v: number) {
    const g = this.ctx!.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.025); g.gain.setValueAtTime(v, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur); g.connect(this.band);
    const o = this.ctx!.createOscillator(), vib = this.ctx!.createOscillator(), depth = this.ctx!.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(hz(m) * 0.97, t); o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.04);
    vib.frequency.value = 5.6; depth.gain.value = hz(m) * 0.008; vib.connect(depth).connect(o.frequency);
    o.connect(g); o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
    this.noise(t, 'bandpass', hz(m) * 2, hz(m) * 2, dur * 0.5, v * 0.18, this.band, 6, 0.01);
  }

  // --- Things that happen -----------------------------------------------------------------------

  private get now() { return this.ctx!.currentTime; }
  pop(power: number) {
    if (!this.ctx) return;
    const t = this.now, p = Math.min(power, 7), long = 0.3 + p * 0.09;
    this.osc(t, 'sine', 170 + p * 12, long, this.env(t, 0.75, 0.003, long, this.fx), 34);
    this.noise(t, 'lowpass', 3400 + p * 700, 190, long, 0.5, this.fx);
    this.noise(t + 0.02, 'highpass', 5200, 2200, 0.24 + p * 0.06, 0.12, this.fx);
    const bell = hz(BELLS[p - 1]);
    for (const [k, v, d] of [[1, 0.2, 0.9], [2, 0.09, 0.5], [3.01, 0.045, 0.28]]) this.osc(t, 'sine', bell * k, d, this.env(t, v, 0.002, d, this.fx));
    if (p >= 3) this.osc(t, 'triangle', bell * 1.5, 0.7, this.env(t, 0.08, 0.004, 0.7, this.fx));
    // The lid.
    this.osc(t + 0.84, 'triangle', 2100, 0.1, this.env(t + 0.84, 0.05, 0.001, 0.1, this.fx)); this.osc(t + 0.95, 'triangle', 2300, 0.07, this.env(t + 0.95, 0.03, 0.001, 0.07, this.fx));
  }
  /** Tape, backwards. */
  rewind(seconds: number) {
    if (!this.ctx) return;
    const t = this.now;
    this.noise(t, 'bandpass', 420, 3600, seconds, 0.26, this.fx, 2.4, seconds * 0.7);
    for (let i = 0; i < 9; i++) { const u = i / 9; this.osc(t + u * seconds, 'triangle', hz(57 + [0, 3, 7, 12, 15, 19, 24, 27, 31][i]), 0.09, this.env(t + u * seconds, 0.07, 0.03, 0.05, this.fx), hz(60 + [0, 3, 7, 12, 15, 19, 24, 27, 31][i])); }
    this.thumpFx(t + seconds, 0.35);
  }
  private thumpFx(t: number, v: number) { this.osc(t, 'sine', 130, 0.1, this.env(t, v, 0.002, 0.1, this.fx), 60); }
  step(soft: boolean) { if (this.ctx) this.osc(this.now, 'triangle', 300 + Math.random() * 60, 0.03, this.env(this.now, soft ? 0.018 : 0.035, 0.001, 0.03, this.fx), 160); }
  bump() { if (this.ctx) this.thumpFx(this.now, 0.12); }
  crate() { if (this.ctx) { this.noise(this.now, 'bandpass', 1500, 420, 0.16, 0.3, this.fx, 1.4); this.osc(this.now, 'square', 190, 0.07, this.env(this.now, 0.07, 0.001, 0.07, this.fx), 90); } }
  imp() { if (this.ctx) { const t = this.now + 0.03; this.osc(t, 'square', 980, 0.17, this.env(t, 0.07, 0.003, 0.17, this.fx), 240); this.osc(t, 'sine', 1500, 0.1, this.env(t, 0.1, 0.002, 0.1, this.fx), 700); } }
  clank() { if (this.ctx) for (const [f, v] of [[523, 0.16], [789, 0.12], [1417, 0.09], [2203, 0.05]]) this.osc(this.now, 'triangle', f, 0.4, this.env(this.now, v, 0.001, 0.4, this.fx)); }
  gate(open: boolean) { if (this.ctx) { this.noise(this.now, 'bandpass', open ? 500 : 900, open ? 1100 : 380, 0.14, 0.22, this.fx, 3); this.osc(this.now, 'triangle', open ? 330 : 247, 0.16, this.env(this.now, 0.1, 0.002, 0.16, this.fx), open ? 494 : 196); } }
  snuff() { if (this.ctx) { this.noise(this.now, 'bandpass', 5200, 700, 0.5, 0.3, this.fx, 0.9); this.osc(this.now, 'triangle', 420, 0.4, this.env(this.now, 0.16, 0.004, 0.4, this.fx), 92); } }
  slam() { if (this.ctx) { this.osc(this.now, 'sine', 96, 0.42, this.env(this.now, 0.9, 0.002, 0.42, this.fx), 28); this.noise(this.now, 'lowpass', 900, 90, 0.34, 0.5, this.fx); } }
  peel() { if (this.ctx) { this.osc(this.now, 'triangle', 660, 0.12, this.env(this.now, 0.1, 0.004, 0.12, this.fx), 330); this.noise(this.now, 'bandpass', 2600, 700, 0.1, 0.1, this.fx, 3); } }
  blip(up = true) { if (this.ctx) this.osc(this.now, 'triangle', up ? 660 : 440, 0.07, this.env(this.now, 0.09, 0.002, 0.07, this.fx), up ? 880 : 392); }
  fanfare() {
    if (!this.ctx) return;
    [69, 73, 76, 81].forEach((m, i) => { const t = this.now + i * 0.09; for (const k of [1, 2]) this.osc(t, k === 1 ? 'triangle' : 'sine', hz(m) * k, i === 3 ? 0.9 : 0.24, this.env(t, 0.15 / k, 0.004, i === 3 ? 0.9 : 0.24, this.fx)); });
  }
}
