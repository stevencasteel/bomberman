import { CONFIG as C } from './config';
import { FX, type Cue, type Feedback } from './feedback';

type Voice = { source: AudioScheduledSourceNode; nodes: AudioNode[]; priority: number; end: number };
type Tone = {
  from: number; to: number; duration: number; volume: number;
  noise?: boolean; delay?: number; wave?: OscillatorType; pan?: number;
};

const MASTER = 0.28;
const PRIORITY: Partial<Record<Cue, number>> = {
  death: 4, forge: 4, charge: 4, bossKick: 4, bossDefeat: 4,
  explode: 3, rivalHit: 3, bossHit: 3, clear: 3,
  step: 0,
};

export class Sound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices: Voice[] = [];
  private last = new Map<Cue, number>();
  private fuseAt = 0;
  enabled = true;
  private active = true;
  private disposed = false;

  async unlock() {
    if (this.disposed) return;
    try {
      if (!this.context) {
        const ctx = new AudioContext();
        this.context = ctx;
        this.master = ctx.createGain();
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -18;
        this.compressor.ratio.value = 5;
        this.master.connect(this.compressor);
        this.compressor.connect(ctx.destination);
        this.master.gain.value = this.enabled && this.active ? MASTER : 0;
        const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), data = buffer.getChannelData(0);
        let seed = 14;
        for (let i = 0; i < data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          data[i] = seed / 2147483648 - 1;
        }
        this.noise = buffer;
      }
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      /* A later input gesture retries; game logic never depends on audio. */
    }
  }

  state(enabled: boolean, active: boolean) {
    if (this.enabled === enabled && this.active === active) return;
    this.enabled = enabled;
    this.active = active;
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(enabled && active ? MASTER : 0, t, 0.015);
    if (!active || !enabled) this.stopVoices();
  }

  private tone(t: Tone, priority: number) {
    const ctx = this.context;
    if (!ctx || !this.master || ctx.state !== 'running' || !this.enabled || !this.active) return;
    this.voices = this.voices.filter(v => v.end > ctx.currentTime);
    if (this.voices.length >= FX.voices) {
      const low = this.voices.reduce((a, b) => (a.priority < b.priority ? a : b));
      if (low.priority >= priority) return;
      low.source.stop();
      this.voices = this.voices.filter(v => v !== low);
    }
    const start = ctx.currentTime + (t.delay ?? 0);
    const end = start + t.duration;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(t.volume, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    const nodes: AudioNode[] = [gain];
    let out: AudioNode = gain;
    if (t.pan) {
      // Sounds sit where they happen in the arena, kept subtle so nothing feels lopsided.
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, t.pan));
      gain.connect(panner);
      out = panner;
      nodes.push(panner);
    }
    out.connect(this.master);

    let source: AudioScheduledSourceNode;
    if (t.noise) {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(t.from, start);
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, t.to), end);
      n.connect(filter);
      filter.connect(gain);
      nodes.push(filter);
      source = n;
    } else {
      const o = ctx.createOscillator();
      o.type = t.wave ?? (priority >= 3 ? 'triangle' : 'sine');
      o.frequency.setValueAtTime(t.from, start);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, t.to), end);
      o.connect(gain);
      source = o;
    }
    const voice: Voice = { source, nodes, priority, end };
    this.voices.push(voice);
    source.onended = () => {
      source.disconnect();
      for (const node of nodes) node.disconnect();
      this.voices = this.voices.filter(v => v !== voice);
    };
    source.start(start);
    source.stop(end + 0.01);
  }

  accept(events: Feedback[]) {
    const sorted = [...events].sort((a, b) => this.priority(b.cue) - this.priority(a.cue));
    for (const e of sorted) {
      const t = this.context?.currentTime ?? 0;
      const gap = e.cue === 'step' ? 0.12 : e.cue === 'block' ? 0.035 : 0.015;
      if (t - (this.last.get(e.cue) ?? -100) < gap) continue;
      this.last.set(e.cue, t);
      this.play(e);
    }
  }

  private priority(c: Cue) {
    return PRIORITY[c] ?? 1;
  }

  private play(e: Feedback) {
    const p = this.priority(e.cue);
    const pan = (e.x / (C.columns * C.tile) - 0.5) * 1.1;
    const t = (tone: Tone) => this.tone({ pan, ...tone }, p);
    switch (e.cue) {
      case 'step': t({ from: 170, to: 90, duration: 0.035, volume: 0.04 }); break;
      case 'place': t({ from: 260, to: 110, duration: 0.08, volume: 0.3 }); break;
      case 'kick': t({ from: 180, to: 70, duration: 0.07, volume: 0.23, noise: true }); break;
      case 'chain': t({ from: 600, to: 1400, duration: 0.055, volume: 0.17 }); break;
      case 'explode':
        // Sub thump + body + crackle.
        t({ from: 95 + (e.variant ?? 0) * 4, to: 32, duration: 0.3, volume: 0.5, wave: 'sine' });
        t({ from: 170 + (e.variant ?? 0) * 7, to: 38, duration: 0.22, volume: 0.35 });
        t({ from: 2400, to: 140, duration: 0.26, volume: 0.32, noise: true });
        break;
      case 'block': t({ from: 1100, to: 200, duration: 0.12, volume: 0.14, noise: true }); break;
      case 'reveal': t({ from: 640, to: 820, duration: 0.12, volume: 0.12 }); break;
      case 'collect': {
        const f = 440 + (e.variant ?? 0) * 80;
        t({ from: f, to: f, duration: 0.1, volume: 0.25 });
        t({ from: f * 1.5, to: f * 1.5, duration: 0.16, volume: 0.2, delay: 0.09 });
        break;
      }
      case 'minion': t({ from: 390, to: 70, duration: 0.16, volume: 0.25 }); break;
      case 'rivalHit':
      case 'bossHit':
        t({ from: e.cue === 'bossHit' ? 110 : 240, to: 65, duration: 0.14, volume: 0.35 });
        t({ from: 1800, to: 300, duration: 0.07, volume: 0.2, noise: true });
        if (e.cue === 'bossHit') t({ from: 3200, to: 900, duration: 0.3, volume: 0.08, noise: true, delay: 0.05 });
        break;
      case 'rivalDefeat':
        t({ from: 280, to: 50, duration: 0.3, volume: 0.3 });
        t({ from: 130, to: 40, duration: 0.2, volume: 0.2, delay: 0.12 });
        break;
      case 'death':
        t({ from: 350, to: 40, duration: 0.4, volume: 0.4 });
        t({ from: 1600, to: 160, duration: 0.22, volume: 0.25, noise: true });
        break;
      case 'forge': t({ from: 150, to: 500, duration: 0.5, volume: 0.3, wave: 'sawtooth' }); break;
      case 'charge':
        t({ from: 90, to: 300, duration: 0.6, volume: 0.35 });
        t({ from: 600, to: 2000, duration: 0.55, volume: 0.15, noise: true });
        break;
      case 'bossKick':
        t({ from: 330, to: 660, duration: 0.15, volume: 0.25 });
        t({ from: 330, to: 660, duration: 0.15, volume: 0.25, delay: 0.18 });
        break;
      case 'phase':
        t({ from: 1800, to: 100, duration: 0.3, volume: 0.25, noise: true });
        t({ from: 220, to: 440, duration: 0.35, volume: 0.2, wave: 'square', delay: 0.05 });
        break;
      case 'bossDefeat':
        t({ from: 180, to: 30, duration: 0.6, volume: 0.5 });
        t({ from: 2500, to: 80, duration: 0.55, volume: 0.4, noise: true });
        break;
      case 'clear':
        [440, 554, 659, 880].forEach((f, i) =>
          this.tone({ from: f, to: f, duration: i === 3 ? 0.4 : 0.18, volume: 0.22, delay: i * 0.12 }, 3));
        break;
    }
  }

  fuse(imminent: boolean, hasTimedBomb: boolean) {
    const t = this.context?.currentTime ?? 0;
    if (hasTimedBomb && t >= this.fuseAt) {
      this.fuseAt = t + (imminent ? 0.1 : 0.28);
      this.tone({ from: 1000, to: 1200, duration: 0.025, volume: 0.025, noise: true }, 0);
    }
  }

  private stopVoices() {
    for (const v of this.voices) {
      try {
        v.source.stop((this.context?.currentTime ?? 0) + 0.04);
      } catch {
        /* already stopped */
      }
    }
    this.last.clear();
  }

  reset() {
    this.stopVoices();
    this.fuseAt = 0;
  }

  dispose() {
    this.disposed = true;
    this.stopVoices();
    void this.context?.close().catch(() => {});
    this.master?.disconnect();
    this.compressor?.disconnect();
    this.context = null;
  }
}
