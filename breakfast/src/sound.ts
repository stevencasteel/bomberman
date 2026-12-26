/** Everything you hear is made here: tin, steam, fire and a very small band. */
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
/** Sixteen steps of bass and tune, four bars, in D minor. */
const BASS = [38, 0, 45, 0, 38, 0, 45, 44, 43, 0, 50, 0, 45, 0, 40, 37], TUNE = [[74, 0, 77, 0, 81, 0, 80, 81, 0, 77, 0, 74, 0, 0, 73, 0], [74, 0, 77, 0, 81, 0, 82, 81, 0, 79, 77, 76, 0, 73, 0, 0], [82, 0, 81, 0, 79, 0, 77, 79, 0, 76, 0, 73, 0, 0, 69, 0], [74, 0, 73, 74, 77, 0, 76, 0, 74, 0, 69, 0, 74, 0, 0, 0]];

/** The run up the keyboard that a chain plays, one note a pop, in the same key as the band. */
const SCALE = [0, 2, 3, 5, 7, 9, 10], CLIMB = (n: number) => { const i = n < 24 ? n : 17 + (n - 24) % 7; return 62 + 12 * Math.floor(i / 7) + SCALE[i % 7]; };

export class Sound {
  muted = false; private ctx: AudioContext | null = null; private out!: GainNode; private band!: GainNode; private fx!: GainNode; private hiss!: AudioBuffer; private fizz!: GainNode; private pour!: GainNode; private rumble!: GainNode; private step = 0; private next = 0; private live: number[] = []; private popAt = 0; private plinkAt = 0;
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; } let c: AudioContext; try { c = new AudioContext(); } catch { return; } this.ctx = c;
    const squash = c.createDynamicsCompressor(); squash.threshold.value = -16; squash.ratio.value = 5; this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; const stop = c.createDynamicsCompressor(); stop.threshold.value = -5; stop.ratio.value = 20; stop.attack.value = 0.001; stop.release.value = 0.08; const trim = c.createGain(); trim.gain.value = 0.62; this.out.connect(squash).connect(stop).connect(trim).connect(c.destination); this.band = c.createGain(); this.band.gain.value = 0.34; this.band.connect(this.out); this.fx = c.createGain(); this.fx.connect(this.out);
    this.hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const tail = c.createBuffer(2, c.sampleRate, c.sampleRate); for (let k = 0; k < 2; k++) { const t = tail.getChannelData(k); for (let i = 0; i < t.length; i++) t[i] = (Math.random() * 2 - 1) * (1 - i / t.length) ** 3.4; } const room = c.createConvolver(), wet = c.createGain(); room.buffer = tail; wet.gain.value = 0.2; room.connect(wet).connect(this.out); this.band.connect(room); this.fx.connect(room);
    const loop = (f: number, q: number) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.hiss; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(this.fx); s.start(); return g; }; this.fizz = loop(2600, 0.7); this.pour = loop(950, 2.4);
    // The growl of something large and hungry: rumbling noise with a slow shudder in it.
    const s = c.createBufferSource(), l = c.createBiquadFilter(), o = c.createOscillator(), wob = c.createOscillator(), depth = c.createGain(), og = c.createGain(), shake = c.createGain(); this.rumble = c.createGain(); this.rumble.gain.value = 0; s.buffer = this.hiss; s.loop = true; s.playbackRate.value = 0.5; l.type = 'lowpass'; l.frequency.value = 170; l.Q.value = 2; o.type = 'sawtooth'; o.frequency.value = 49; og.gain.value = 0.16; wob.frequency.value = 7.5; depth.gain.value = 0.4; shake.gain.value = 0.7; wob.connect(depth).connect(shake.gain); s.connect(l); o.connect(og).connect(l); l.connect(shake).connect(this.rumble).connect(this.fx); s.start(); o.start(); wob.start();
  }
  mute(on: boolean) { this.muted = on; if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : 0.8, this.ctx.currentTime, 0.02); }
  /** Called every frame: how much is on fire, how much is being poured, whether the band should play and how fast, how many of them (0 is tiptoe, 5 is everybody), and how close the fire is, 0 to 1. */
  run(fire: number, pouring: number, tempo: number, tier = 1, near = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime; this.fizz.gain.setTargetAtTime(Math.min(1, fire / 5) * 0.15, t, 0.03); this.pour.gain.setTargetAtTime(pouring * (0.09 + Math.sin(t * 31) * 0.03), t, 0.04); this.rumble.gain.setTargetAtTime(near * near * 0.7, t, 0.08); if (tempo <= 0) { this.next = 0; return; } if (this.next < t) this.next = t + 0.05;
    while (this.next < t + 0.12) {
      const s = this.step % 16, bar = Math.floor(this.step / 16) % 4, at = this.next + (s % 2 ? 0.022 : 0), up = tier >= 5 ? 3 : tier >= 4 ? 2 : 0, B = this.band, n = TUNE[bar][s]; this.step++; this.next += 60 / tempo / 4;
      // Nothing burning: on tiptoe, just the bass and the odd note.
      if (tier <= 0) { if (BASS[s] && s % 4 === 0) this.pluck(hz(BASS[s] + 12), at, 0.14, 0.62, 'triangle', B); if (n && (s === 0 || s === 6 || s === 7)) this.pluck(hz(n), at, 0.12, 0.26, 'triangle', B); if (s % 8 === 4) this.noise(at, 0.02, 5200, 0.12, B, 'highpass'); continue; }
      if (BASS[s]) this.pluck(hz(BASS[s] + up), at, 0.24, 0.5, 'triangle', B); if (n) { this.pluck(hz(n + up), at, 0.16, 0.18, 'square', B); this.pluck(hz(n + 12 + up), at, 0.07, 0.08, 'sine', B); } if (s % 4 === 2) this.noise(at, 0.03, 6500, 0.10, B, 'highpass'); if (s % 8 === 4) this.noise(at, 0.07, 1900, 0.20, B);
      // One more of them joins in at every tier: brushes, then stabs on the off beat, then a kick and a tune on top, then a run of bells.
      if (tier >= 2 && s % 2) this.noise(at, 0.022, 8200, 0.07, B, 'highpass'); if (tier >= 3 && s % 4 === 2) for (const k of [57, 62, 65]) this.pluck(hz(k + up), at, 0.09, 0.10, 'sawtooth', B); if (tier >= 4) { if (s % 4 === 0) this.pluck(110, at, 0.11, 0.55, 'sine', B, 0.4); if (n) this.pluck(hz(n + 7 + up), at, 0.10, 0.07, 'square', B); } if (tier >= 5 && s % 2 === 0) this.pluck(hz(86 + SCALE[(s / 2) % 7] + up), at, 0.08, 0.07, 'sine', B);
    }
  }
  /** Room for one more? Counts whatever is still ringing, so a hundred pops at once can't pile up. */
  private room(len: number, most = 26) { const t = this.ctx!.currentTime; this.live = this.live.filter(e => e > t); if (this.live.length >= most) return 0; this.live.push(t + len); return 1 / Math.sqrt(1 + this.live.length * 0.22); }
  /** Something small and light landing in an enamel bowl. */
  private plink(at: number, f: number, v: number) { this.pluck(f, at, 0.09, v, 'sine', this.fx); this.pluck(f * 2.71, at, 0.05, v * 0.4, 'sine', this.fx); this.noise(at, 0.025, 3400, v * 0.8, this.fx); }
  private pluck(f: number, at: number, len: number, v: number, type: OscillatorType, to: AudioNode, slide = 1) { const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = 2600; o.type = type; o.frequency.setValueAtTime(f, at); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, at + len); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.004); g.gain.exponentialRampToValueAtTime(0.001, at + len); o.connect(l).connect(g).connect(to); o.start(at); o.stop(at + len + 0.02); }
  private noise(at: number, len: number, f: number, v: number, to: AudioNode, type: BiquadFilterType = 'bandpass', slide = 1) { const c = this.ctx!, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.hiss; b.type = type; b.frequency.setValueAtTime(f, at); if (slide !== 1) b.frequency.exponentialRampToValueAtTime(f * slide, at + len); g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.001, at + len); s.connect(b).connect(g).connect(to); s.start(at, Math.random()); s.stop(at + len + 0.02); }
  private tin(f: number, v: number, len = 0.3) { const t = this.ctx!.currentTime; for (const [k, a] of [[1, 1], [2.76, 0.5], [5.4, 0.28]]) this.pluck(f * k, t, len / k ** 0.4, v * a, 'sine', this.fx); }
  play(kind: string, who?: string, n = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, fx = this.fx;
    if (kind === 'pop') {
      // Never two at quite the same moment, and never more than a quarter of a second behind.
      const at = Math.max(t, this.popAt + 0.034), v = at > t + 0.26 ? 0 : this.room(0.22); if (!v) return; this.popAt = at; const f = hz(CLIMB(n - 1)); this.noise(at, 0.035, 1500, 0.42 * v, fx); this.pluck(260, at, 0.06, 0.34 * v, 'sine', fx, 2.6); this.pluck(f, at, 0.22, 0.46 * v, 'triangle', fx); this.pluck(f * 4, at, 0.05, 0.07 * v, 'sine', fx); if (n >= 24) this.pluck(f * 1.5, at, 0.12, 0.10 * v, 'triangle', fx); return;
    }
    if (kind === 'land') { if (t - this.plinkAt > 0.03) { const v = this.room(0.05, 14); this.plinkAt = t; if (v) this.pluck(1500 + Math.random() * 900, t, 0.03, 0.055 * v, 'sine', fx, 0.7); } return; }
    if (kind === 'bank') {
      // It pours in as the first pieces land, brighter as the bowl fills, and the more there was the grander the last chord.
      const m = Math.round(Math.min(30, 4 + Math.sqrt(n) * 2.6)), t0 = t + 0.52, gap = 0.042; for (let i = 0; i < m; i++) this.plink(t0 + i * gap + Math.random() * 0.018, 620 + 1000 * (i / 30) + Math.random() * 180, 0.17 * (1 - i / m * 0.3)); const end = t0 + m * gap + 0.04, notes = n < 12 ? [74, 78] : n < 40 ? [74, 78, 81] : n < 110 ? [74, 78, 81, 86] : [74, 78, 81, 86, 90, 93]; notes.forEach((k, i) => { this.pluck(hz(k), end + i * 0.055, 0.5, 0.24, 'triangle', fx); this.pluck(hz(k + 12), end + i * 0.055, 0.25, 0.06, 'sine', fx); }); return;
    }
    if (kind === 'spoilt') { this.band.gain.cancelScheduledValues(t); this.band.gain.setTargetAtTime(0.03, t, 0.02); this.band.gain.setTargetAtTime(0.34, t + 1.7, 0.4); this.noise(t + 0.12, 1.5, 5200, 0.30, fx, 'bandpass', 0.18); [57, 56, 55, 50].forEach((k, i) => this.pluck(hz(k), t + 0.55 + i * 0.24, i === 3 ? 0.8 : 0.22, 0.30, 'sawtooth', fx, i === 3 ? 0.80 : 0.96)); return; }
    if (kind === 'tier') { for (let i = 0; i < 5; i++) this.pluck(hz(62 + 12 * Math.min(2, n - 1) * 0.5 + [0, 4, 7, 12, 16][i]), t + i * 0.035, 0.26, 0.17, 'square', fx); this.noise(t, 0.35, 2500, 0.16, fx, 'bandpass', 3); return; }
    if (kind === 'gold') { for (let i = 0; i < 9; i++) this.pluck(hz(86 + [0, 4, 7, 12, 11, 7, 12, 16, 19][i]), t + i * 0.045, 0.22, 0.12, 'sine', fx); this.tin(1320, 0.14, 0.7); return; }
    if (kind === 'thud') { const v = this.room(0.12, 18); if (v) { this.pluck(150, t, 0.10, 0.30 * v, 'sine', fx, 0.5); this.noise(t, 0.05, 1100, 0.14 * v, fx); } return; }
    if (kind === 'bell') { for (const d of [0, 0.17, 0.34]) for (const [k, v] of [[1, 0.20], [2.41, 0.10], [4.1, 0.05]]) this.pluck(1480 * k, t + d, 0.9 / k ** 0.5, v, 'sine', fx); return; }
    if (kind === 'treat') { [74, 79, 83, 86, 91].forEach((k, i) => { this.pluck(hz(k), t + i * 0.06, 0.24, 0.20, 'triangle', fx); this.pluck(hz(k + 12), t + i * 0.06, 0.12, 0.07, 'sine', fx); }); return; }
    if (kind === 'gulp') { const v = this.room(0.16, 20); if (v) { this.pluck(170 + n * 7, t, 0.10, 0.42 * v, 'sine', fx, 2.3); this.pluck(120 + n * 4, t + 0.10, 0.09, 0.34 * v, 'sine', fx, 0.55); } return; }
    if (kind === 'spill') { this.noise(t, 0.7, 6000, 0.34, fx, 'highpass', 0.5); this.pluck(95, t, 0.4, 0.8, 'sine', fx, 0.4); for (let i = 0; i < 9; i++) this.plink(t + 0.05 + i * 0.045, 900 + Math.random() * 1100, 0.13); return; }
    if (kind === 'fling') { this.pluck(240, t + 0.02, 0.34, 0.26, 'triangle', fx, 4.2); this.pluck(243, t + 0.02, 0.34, 0.14, 'sine', fx, 4.2); this.tin(520, 0.14, 0.35); this.pluck(170, t + 0.38, 0.09, 0.34, 'sine', fx, 0.55); return; }
    if (kind === 'shave') { this.pluck(1900, t, 0.26, 0.20, 'sine', fx, 0.42); this.noise(t + 0.05, 0.30, 2600, 0.10, fx, 'bandpass', 0.6); this.pluck(hz(81), t + 0.32, 0.14, 0.18, 'triangle', fx); this.pluck(hz(86), t + 0.42, 0.26, 0.20, 'triangle', fx); return; }
    if (kind === 'drop') { this.tin(who === 'pot' ? 420 : 660, 0.16); this.noise(t, 0.05, 2400, 0.2, fx); }
    else if (kind === 'nothing') this.tin(300, 0.07, 0.1);
    else if (kind === 'bang') { this.noise(t, 0.9, 900, 0.95, fx, 'lowpass', 0.12); this.noise(t, 0.10, 3000, 0.5, fx); this.pluck(120, t, 0.5, 0.95, 'sine', fx, 0.28); }
    else if (kind === 'sugar') for (let i = 0; i < 7; i++) this.noise(t + i * 0.022 * (1 + Math.random()), 0.05, 3000 + Math.random() * 3500, 0.16, fx);
    else if (kind === 'splash') this.noise(t, 0.09, 1300, 0.11, fx, 'bandpass', 1.9);
    else if (kind === 'hit') { this.tin(who === 'pot' ? 250 : 330, 0.42, 0.9); this.pluck(520, t, 0.5, 0.25, 'triangle', fx, 0.25); for (let i = 0; i < 5; i++) this.pluck(900 - i * 90, t + 0.7 + i * (0.10 - i * 0.012), 0.08, 0.10, 'sine', fx); }
    else if (kind === 'whistle' && who === 'kettle') { for (const [k, v] of [[1, 0.22], [1.006, 0.16], [2, 0.05]]) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(900 * k, t); o.frequency.exponentialRampToValueAtTime(2050 * k, t + 0.16); o.frequency.setValueAtTime(2050 * k, t + 0.34); o.frequency.exponentialRampToValueAtTime(1500 * k, t + 0.48); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.05); g.gain.setValueAtTime(v, t + 0.34); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); o.connect(g).connect(fx); o.start(t); o.stop(t + 0.52); } this.noise(t, 0.45, 3600, 0.12, fx); }
    else if (kind === 'whistle') { this.pluck(170, t, 0.40, 0.3, 'sawtooth', fx, 2.1); for (let i = 0; i < 8; i++) { const at = t + 0.43 + i * 0.085, f = (i % 2 ? 330 : 420) * (1 - i * 0.035); this.pluck(f, at, 0.07, 0.36, 'sawtooth', fx, 0.7); this.noise(at, 0.05, 1500, 0.12, fx); } }
    else if (kind === 'win') (who === 'kettle' ? [74, 78, 81, 86] : [62, 61, 60, 56]).forEach((n, i) => { this.pluck(hz(n), t + 0.5 + i * 0.13, 0.4, 0.3, 'triangle', fx); this.pluck(hz(n + 7), t + 0.5 + i * 0.13, 0.3, 0.12, 'square', fx); });
  }
}
