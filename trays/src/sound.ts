/** Everything you hear is made here: tin, steam, fire and a very small band. */
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
/** Sixteen steps of bass and tune, four bars, in D minor. */
const BASS = [38, 0, 45, 0, 38, 0, 45, 44, 43, 0, 50, 0, 45, 0, 40, 37], TUNE = [[74, 0, 77, 0, 81, 0, 80, 81, 0, 77, 0, 74, 0, 0, 73, 0], [74, 0, 77, 0, 81, 0, 82, 81, 0, 79, 77, 76, 0, 73, 0, 0], [82, 0, 81, 0, 79, 0, 77, 79, 0, 76, 0, 73, 0, 0, 69, 0], [74, 0, 73, 74, 77, 0, 76, 0, 74, 0, 69, 0, 74, 0, 0, 0]];

export class Sound {
  muted = false; private ctx: AudioContext | null = null; private out!: GainNode; private band!: GainNode; private fx!: GainNode; private hiss!: AudioBuffer; private fizz!: GainNode; private pour!: GainNode; private step = 0; private next = 0;
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; } let c: AudioContext; try { c = new AudioContext(); } catch { return; } this.ctx = c;
    const squash = c.createDynamicsCompressor(); squash.threshold.value = -16; squash.ratio.value = 5; this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; this.out.connect(squash).connect(c.destination); this.band = c.createGain(); this.band.gain.value = 0.34; this.band.connect(this.out); this.fx = c.createGain(); this.fx.connect(this.out);
    this.hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const tail = c.createBuffer(2, c.sampleRate, c.sampleRate); for (let k = 0; k < 2; k++) { const t = tail.getChannelData(k); for (let i = 0; i < t.length; i++) t[i] = (Math.random() * 2 - 1) * (1 - i / t.length) ** 3.4; } const room = c.createConvolver(), wet = c.createGain(); room.buffer = tail; wet.gain.value = 0.2; room.connect(wet).connect(this.out); this.band.connect(room); this.fx.connect(room);
    const loop = (f: number, q: number) => { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.hiss; s.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(this.fx); s.start(); return g; }; this.fizz = loop(2600, 0.7); this.pour = loop(950, 2.4);
  }
  mute(on: boolean) { this.muted = on; if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : 0.8, this.ctx.currentTime, 0.02); }
  /** Called every frame: how much is on fire, how much is being poured, and whether the band should play. */
  run(fire: number, pouring: number, tempo: number) {
    const c = this.ctx; if (!c) return; const t = c.currentTime; this.fizz.gain.setTargetAtTime(Math.min(1, fire / 5) * 0.5, t, 0.03); this.pour.gain.setTargetAtTime(pouring * (0.09 + Math.sin(t * 31) * 0.03), t, 0.04); if (tempo <= 0) { this.next = 0; return; } if (this.next < t) this.next = t + 0.05;
    while (this.next < t + 0.12) { const s = this.step % 16, bar = Math.floor(this.step / 16) % 4, at = this.next + (s % 2 ? 0.022 : 0); if (BASS[s]) this.pluck(hz(BASS[s]), at, 0.24, 0.5, 'triangle', this.band); const n = TUNE[bar][s]; if (n) { this.pluck(hz(n), at, 0.16, 0.20, 'square', this.band); this.pluck(hz(n + 12), at, 0.07, 0.08, 'sine', this.band); } if (s % 4 === 2) this.noise(at, 0.03, 6500, 0.10, this.band, 'highpass'); if (s % 8 === 4) this.noise(at, 0.07, 1900, 0.20, this.band); this.step++; this.next += 60 / tempo / 4; }
  }
  private pluck(f: number, at: number, len: number, v: number, type: OscillatorType, to: AudioNode, slide = 1) { const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = 2600; o.type = type; o.frequency.setValueAtTime(f, at); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, at + len); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.004); g.gain.exponentialRampToValueAtTime(0.001, at + len); o.connect(l).connect(g).connect(to); o.start(at); o.stop(at + len + 0.02); }
  private noise(at: number, len: number, f: number, v: number, to: AudioNode, type: BiquadFilterType = 'bandpass', slide = 1) { const c = this.ctx!, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.hiss; b.type = type; b.frequency.setValueAtTime(f, at); if (slide !== 1) b.frequency.exponentialRampToValueAtTime(f * slide, at + len); g.gain.setValueAtTime(v, at); g.gain.exponentialRampToValueAtTime(0.001, at + len); s.connect(b).connect(g).connect(to); s.start(at, Math.random()); s.stop(at + len + 0.02); }
  private tin(f: number, v: number, len = 0.3) { const t = this.ctx!.currentTime; for (const [k, a] of [[1, 1], [2.76, 0.5], [5.4, 0.28]]) this.pluck(f * k, t, len / k ** 0.4, v * a, 'sine', this.fx); }
  play(kind: string, who?: string) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, fx = this.fx;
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
