import { PALETTE as P, OWNER_COLORS } from './config';

export type Cue =
  | 'step' | 'place' | 'kick' | 'chain' | 'explode' | 'block' | 'reveal' | 'collect' | 'minion'
  | 'rivalHit' | 'rivalDefeat' | 'death' | 'forge' | 'charge' | 'bossKick' | 'bossHit' | 'phase'
  | 'bossDefeat' | 'clear'
  /** Boss stage begins (at the King). */
  | 'bossIntro'
  /** Boss death-sequence burst; variant = burst index 0-4, 4 = final. */
  | 'bossBurst'
  /** Chain reaction step; variant = chain count (>= 2). */
  | 'combo';
export type Feedback = { cue: Cue; x: number; y: number; variant?: number };
export const FX = { particles: 500, voices: 20, shake: 10 } as const;

/**
 * spark: additive streak along its velocity · chunk: tumbling debris with height, bounce and shadow ·
 * puff: soft smoke/steam sprite · ember: additive rising mote · fire: additive fireball bloom ·
 * dot: small solid speck.
 */
type Kind = 'spark' | 'chunk' | 'puff' | 'ember' | 'fire' | 'dot';
/** Chunk silhouettes: plain splinter/plate, or recognizable machine parts for the King's wreck. */
type Shape = 'rect' | 'pipe' | 'gauge' | 'gear' | 'rivet' | 'plate' | 'crown' | 'plank' | 'splinter' | 'nail';
type Particle = {
  kind: Kind; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  gravity: number; drag: number; age: number; life: number; delay: number;
  size: number; grow: number; color: string; angle: number; spin: number; aspect: number; opacity: number; shape: Shape;
  /** Drawn in the ground pass (behind the actors) instead of the air pass. */
  ground: boolean;
};
/** glow: soft additive band · ink: dark-outlined colored ring · shock: crisp blast front with a dark compression band. */
type RingStyle = 'glow' | 'ink' | 'shock';
type Ring = { x: number; y: number; age: number; life: number; radius: number; width: number; color: string; style: RingStyle; delay: number };
type Impulse = { age: number; life: number; strength: number; delay: number };
type Popup = { x: number; y: number; tx: number; ty: number; ox: number; oy: number; age: number; life: number; count: number; bump: number; below: boolean };
type World = { rivals: { id: number; x: number; y: number }[]; flames?: { cells: { col: number; row: number }[]; age?: number }[] };
const UI_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';
const PLATE_H = 34;
/** Inner playfield (arena world units): effects fade out before the wall frame instead of being sliced by it. */
const FIELD = { x0: 48, y0: 48, x1: 672, y1: 576 } as const;
const smoothstep = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };

/** Pickup kinds in 'collect' variant order (see Game.updatePickups). */
const COLLECT_COLORS = [P.pickupBomb, P.pickupFire, P.pickupSpeed, P.pickupHeart, P.pickupRemote];

const SHAKE: Partial<Record<Cue, [number, number]>> = {
  bossDefeat: [6, 0.45], death: [3.5, 0.3], rivalDefeat: [2.5, 0.25], explode: [1.7, 0.22],
  bossHit: [2, 0.22], rivalHit: [1.2, 0.18], block: [0.5, 0.14], phase: [3, 0.35],
  bossIntro: [2.4, 0.8],
};

const SPRITES = new Map<string, HTMLCanvasElement>();
function softSprite(hex: string, hot: boolean): HTMLCanvasElement {
  const id = `${hex}:${hot}`;
  let s = SPRITES.get(id);
  if (!s) {
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d')!;
    const n = parseInt(hex.slice(1, 7), 16);
    const c = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    if (hot) {
      grad.addColorStop(0, `rgba(${c},1)`); grad.addColorStop(0.35, `rgba(${c},0.75)`);
      grad.addColorStop(0.7, `rgba(${c},0.22)`); grad.addColorStop(1, `rgba(${c},0)`);
    } else {
      grad.addColorStop(0, `rgba(${c},0.9)`); grad.addColorStop(0.55, `rgba(${c},0.65)`);
      grad.addColorStop(0.85, `rgba(${c},0.18)`); grad.addColorStop(1, `rgba(${c},0)`);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    SPRITES.set(id, s);
  }
  return s;
}

/** Additive fireball sprites: 'hot' is a white core through yellow and orange; 'cool' is orange into red. */
const FIRE_SPRITES = new Map<string, HTMLCanvasElement>();
function fireSprite(kind: 'hot' | 'cool'): HTMLCanvasElement {
  let s = FIRE_SPRITES.get(kind);
  if (!s) {
    s = document.createElement('canvas');
    s.width = s.height = 96;
    const g = s.getContext('2d')!;
    const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    const stops: [number, string][] = kind === 'hot'
      ? [[0, 'rgba(255,251,232,1)'], [0.16, 'rgba(255,232,140,0.95)'], [0.4, 'rgba(255,168,64,0.72)'], [0.7, 'rgba(255,104,32,0.26)'], [1, 'rgba(255,80,20,0)']]
      : [[0, 'rgba(255,170,72,0.9)'], [0.35, 'rgba(255,118,38,0.62)'], [0.7, 'rgba(206,62,24,0.22)'], [1, 'rgba(160,40,16,0)']];
    for (const [o, c] of stops) grad.addColorStop(o, c);
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    FIRE_SPRITES.set(kind, s);
  }
  return s;
}
const WOOD = ['#b57c4c', '#dca570', '#7d4f34', '#c98d58'];
const BOSS_PLATES = [P.bossShell, P.bossShellDark, P.bossShellLight];
const BOSS_IRON = [P.bossIron, P.bossIronLight, '#6d7b82'];
const BOSS_BRASS = ['#c99365', '#d8a85a', P.bossIronLight];

export class Effects {
  particles: Particle[] = [];
  rings: Ring[] = [];
  impulses: Impulse[] = [];
  popups: Popup[] = [];
  time = 0;
  private flash = { age: 1, life: 1, peak: 0, x: 360, y: 312 };
  private punches: { age: number; life: number; strength: number; x: number; y: number }[] = [];
  private world: World | null = null;
  private observer: (() => void) | null = null;
  private seed = 77;

  /**
   * Render binds the live game each frame: hit sparks pick up the struck rival's accent, and the
   * optional observer runs once per simulation tick (world memory such as scorch decals).
   */
  bindWorld(world: World, observer?: () => void) {
    this.world = world;
    if (observer) this.observer = observer;
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  private range(a: number, b: number) { return a + this.random() * (b - a); }

  private emit(
    kind: Kind, x: number, y: number, count: number, color: string | readonly string[],
    o: { speed?: [number, number]; life?: [number, number]; size?: [number, number]; gravity?: number; drag?: number;
      grow?: number; up?: number; vz?: [number, number]; delay?: [number, number]; spin?: number; aspect?: [number, number];
      opacity?: number; spread?: number; angle?: [number, number]; priority?: boolean; shape?: Shape; ground?: boolean;
      /** Start this far out along the emission angle (launch from around a body, not over it). */
      ring?: number } = {},
  ) {
    const [s0, s1] = o.speed ?? [30, 130];
    const [l0, l1] = o.life ?? [0.2, 0.45];
    const [z0, z1] = o.size ?? [2, 5];
    const [a0, a1] = o.angle ?? [0, Math.PI * 2];
    if (o.priority) {
      const excess = this.particles.length + count - FX.particles;
      if (excess > 0) this.particles.splice(0, excess);
    }
    for (let i = 0; i < count && this.particles.length < FX.particles; i++) {
      const angle = this.range(a0, a1), speed = this.range(s0, s1);
      const spread = o.spread ?? 0, out = o.ring ?? 0;
      this.particles.push({
        kind,
        x: x + (spread ? this.range(-spread, spread) : 0) + Math.cos(angle) * out,
        y: y + (spread ? this.range(-spread, spread) * 0.8 : 0) + Math.sin(angle) * out * 0.9,
        z: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (o.up ?? 0),
        vz: o.vz ? this.range(o.vz[0], o.vz[1]) : 0,
        gravity: o.gravity ?? (kind === 'chunk' ? 900 : 90),
        drag: o.drag ?? 0,
        age: 0,
        life: this.range(l0, l1),
        delay: o.delay ? this.range(o.delay[0], o.delay[1]) : 0,
        size: this.range(z0, z1),
        grow: o.grow ?? 0,
        color: typeof color === 'string' ? color : color[Math.floor(this.random() * color.length)],
        angle: this.range(0, Math.PI * 2),
        spin: (o.spin ?? 0) * this.range(-1, 1),
        aspect: o.aspect ? this.range(o.aspect[0], o.aspect[1]) : 1,
        opacity: o.opacity ?? 1,
        shape: o.shape ?? 'rect',
        ground: o.ground ?? false,
      });
    }
  }

  private ring(x: number, y: number, radius: number, life: number, color: string, width = 2, additive = true, delay = 0) {
    this.pushRing({ x, y, age: 0, life, radius, width, color, style: additive ? 'glow' : 'ink', delay });
  }

  /** A crisp, clearly visible blast front racing outward from a detonation. */
  private shock(x: number, y: number, radius: number, life: number, width: number, delay = 0, color = '#fff1d0') {
    this.pushRing({ x, y, age: 0, life, radius, width, color, style: 'shock', delay });
  }

  private pushRing(r: Ring) {
    if (this.rings.length >= 40) this.rings.shift();
    this.rings.push(r);
  }

  private shakeImpulse(strength: number, life: number, delay = 0) {
    if (this.impulses.length >= 24) this.impulses.shift();
    this.impulses.push({ age: 0, life, strength, delay });
  }

  private flashScreen(peak: number, life: number, x: number, y: number) {
    const current = this.flash.peak * (1 - Math.min(1, this.flash.age / this.flash.life)) ** 2;
    if (peak >= current) this.flash = { age: 0, life, peak, x, y };
  }

  private rivalColor(x: number, y: number, variant?: number) {
    if (variant === 1 || variant === 2) return OWNER_COLORS[variant];
    let best: string = P.rivalA, d = Infinity;
    for (const r of this.world?.rivals ?? []) {
      const dd = Math.hypot(r.x - x, r.y - y);
      if (dd < d) { d = dd; best = OWNER_COLORS[r.id] ?? P.rivalA; }
    }
    return best;
  }

  private explosion(x: number, y: number, scale: number) {
    // White-hot streaks burst out of the origin.
    this.emit('spark', x, y, Math.round(10 * scale), ['#ffffff', '#fff3c4', '#ffd36b'], { speed: [220, 480], life: [0.14, 0.3], size: [1.6, 2.6], drag: 3.2, gravity: 120 });
    // Ember sparks thrown up out of the blast that arc back down under gravity, streaking as they fall.
    this.emit('spark', x, y - 6, Math.round(10 * scale), ['#ffe08a', '#ffb04a', '#ff8a3c'], { speed: [70, 210], life: [0.55, 0.95], size: [1.4, 2.3], drag: 0.9, gravity: 560, up: 200 });
    // Each lane spits sparks out of its tip.
    const col = Math.floor(x / 48), row = Math.floor(y / 48);
    const flame = (this.world?.flames ?? []).find(f => f.cells[0].col === col && f.cells[0].row === row && (f.age ?? 0) < 0.05);
    if (flame) {
      const reach = new Map<number, { dx: number; dy: number; n: number }>();
      for (const c of flame.cells) {
        const dx = Math.sign(c.col - col), dy = Math.sign(c.row - row), n = Math.abs(c.col - col) + Math.abs(c.row - row);
        if (n === 0) continue;
        const k = dx * 3 + dy;
        if ((reach.get(k)?.n ?? 0) < n) reach.set(k, { dx, dy, n });
      }
      for (const { dx, dy, n } of reach.values()) {
        const a = Math.atan2(dy, dx);
        this.emit('spark', x + dx * n * 48, y + dy * n * 48, 2, ['#fff3c4', '#ffc35a'], { speed: [240, 420], angle: [a - 0.35, a + 0.35], life: [0.16, 0.3], size: [1.5, 2.2], drag: 3, gravity: 200 });
      }
    }
    this.emit('ember', x, y, Math.round(5 * scale), ['#ffcf6a', '#ff8a2a'], { speed: [20, 70], life: [0.6, 1.1], size: [1.6, 2.6], gravity: -50, drag: 1.5, spread: 10 });
    // Smoke is delayed until the fire core has cooled.
    this.emit('puff', x, y - 6, Math.round(4 * scale), ['#3c4549', '#4d585d'], { speed: [8, 26], life: [0.7, 1.1], size: [16, 22], gravity: -26, drag: 1.5, grow: 26, delay: [0.34, 0.42], spread: 8, opacity: 0.55 });
    this.shock(x, y, 104 * scale, 0.38, 5);
  }

  private bossBurst(x: number, y: number, variant: number) {
    const final = variant >= 4;
    const k = final ? 1 : 0.55 + variant * 0.08;
    if (final) {
      // Fireball: a white-hot heart that reads huge for ~0.2 s and is gone by clearAge ~1.2, then a
      // ring of fire racing outward. The ring burns behind the actors (ground pass), so the wreck,
      // its crown and the player always read in front of it.
      this.emit('fire', x, y, 12, '#ffffff', { speed: [40, 150], life: [0.17, 0.26], size: [34, 50], grow: 60, drag: 2.6, gravity: -30, spread: 16, priority: true });
      this.emit('fire', x, y, 30, '#ffffff', { speed: [560, 820], life: [0.55, 1.1], size: [18, 28], grow: 26, drag: 2.7, gravity: -40, spread: 12, priority: true, ground: true });
    } else {
      this.emit('fire', x, y, 11, '#ffffff', { speed: [40, 140], life: [0.4, 0.55], size: [18, 30], grow: 38, drag: 2.6, gravity: -40, spread: 8, priority: true });
    }
    // The King comes apart as recognizable machinery: armor plates, pipe runs, gears, gauge dials,
    // rivets and (at the end) shards of his crown.
    const parts: [Shape, number, number, readonly string[], [number, number]][] = final
      ? [['plate', 12, 0, BOSS_PLATES, [13, 20]], ['pipe', 9, 0, BOSS_IRON, [12, 17]], ['gear', 8, 0, BOSS_BRASS, [15, 21]],
        ['gauge', 5, 0, [P.gaugeFace], [16, 20]], ['rivet', 8, 0, BOSS_IRON, [8, 10]], ['crown', 7, 0, [P.bossCrown, P.bossCrownLight], [14, 19]]]
      : [['plate', 4, 0, BOSS_PLATES, [10, 15]], ['pipe', 3, 0, BOSS_IRON, [10, 14]], ['gear', 2, 0, BOSS_BRASS, [11, 15]],
        ['rivet', 3, 0, BOSS_IRON, [7, 9]], ['gauge', variant % 2, 0, [P.gaugeFace], [12, 15]]];
    for (const [shape, n, , colors, size] of parts) {
      if (n <= 0) continue;
      this.emit('chunk', x, y, n, colors, {
        speed: final ? [120, 380] : [90, 240], life: final ? [1.4, 2.2] : [0.9, 1.5], size, vz: final ? [220, 520] : [160, 360],
        spin: shape === 'gear' || shape === 'gauge' ? 10 : 16, aspect: [0.45, 0.9], priority: true, shape,
      });
    }
    this.emit('spark', x, y, final ? 60 : 18, ['#ffffff', '#fff0b0', '#ffc35a', '#ff8a3c'], {
      speed: final ? [260, 720] : [180, 460], life: [0.3, 0.7], size: [1.8, 3.2], drag: 2.4, gravity: 160, priority: true,
    });
    this.emit('puff', x, y - 10, final ? 22 : 6, [P.steam, '#c9d4d8', '#8f999d'], {
      speed: final ? [240, 400] : [30, 80], life: final ? [1.6, 2.6] : [1.1, 1.6], size: final ? [20, 30] : [18, 28], grow: final ? 30 : 40, gravity: -40, drag: 1.8, opacity: final ? 0.26 : 0.6, delay: final ? [0.05, 0.25] : [0.05, 0.15], priority: true,
    });
    this.emit('ember', x, y, final ? 60 : 14, ['#ffe39a', '#ffab4a', '#ff7a2a'], { speed: [40, 200], life: [0.9, 1.8], size: [1.8, 3], gravity: -60, drag: 1.2, priority: true });
    this.ring(x, y, final ? 560 : 120 * k + 60, final ? 0.95 : 0.42, '#fff1c8', final ? 16 : 8);
    this.shock(x, y, final ? 620 : 150 * k + 50, final ? 1.15 : 0.45, final ? 9 : 6);
    this.ring(x, y, final ? 380 : 90 * k + 40, final ? 0.75 : 0.36, '#ff8a3c', final ? 10 : 5, true, final ? 0.06 : 0);
    if (final) {
      this.ring(x, y, 240, 0.6, '#ffffff', 22, true, 0.0);
      // Secondary blast fronts chase the first.
      this.shock(x, y, 430, 1.0, 7, 0.1, '#ffe2b0');
      this.shock(x, y, 270, 0.85, 6, 0.2, '#ffd08a');
      this.flashScreen(1, 0.55, x, y);
      this.emit('puff', x, y - 6, 10, ['#2a1d1b', '#3a2a26', '#1f1615'], {
        speed: [300, 440], life: [1.4, 2.2], size: [20, 30], grow: 30, drag: 2.2, gravity: -26, opacity: 0.45, delay: [0.12, 0.3], priority: true,
      });
      this.shakeImpulse(9, 0.75);
      this.shakeImpulse(3.5, 1.8);
      // Aftershocks roll on after the blast.
      [[5, 0.2], [4, 0.42], [3, 0.66], [2.2, 0.92], [1.6, 1.2]].forEach(([k, d]) => this.shakeImpulse(k, 0.36, d));
      this.punches.push({ age: 0, life: 0.6, strength: 0.07, x, y });
    } else {
      this.flashScreen(0.35, 0.22, x, y);
      this.shakeImpulse(4.5, 0.6);
      this.shakeImpulse(1.4, 1.3);
      this.punches.push({ age: 0, life: 0.3, strength: 0.018, x, y });
    }
  }

  accept(events: Feedback[]) {
    for (const e of events) {
      const shake = SHAKE[e.cue];
      if (shake) this.shakeImpulse(shake[0], shake[1]);
      switch (e.cue) {
        case 'place':
          this.ring(e.x, e.y, 16, 0.16, P.playerSuit, 2.5, false);
          break;
        case 'kick':
          this.emit('puff', e.x, e.y + 12, 3, '#8a979c', { speed: [20, 50], life: [0.3, 0.5], size: [8, 12], grow: 18, drag: 3, gravity: -10, opacity: 0.45 });
          this.emit('spark', e.x, e.y + 8, 5, P.spark, { speed: [80, 160], life: [0.1, 0.2], size: [1.5, 2], drag: 4, gravity: 0 });
          break;
        case 'chain':
          // The chained bomb's own detonation front (explode) carries this beat.
          break;
        case 'explode':
          this.explosion(e.x, e.y, 1);
          break;
        case 'block':
          // The crate bursts into long planks, short boards, splinters, nails and band scraps that
          // tumble, bounce and settle, plus a dust puff. All of it lives on the ground layer (drawn
          // before the actors), so crate debris never covers a character.
          this.emit('chunk', e.x, e.y, 5, WOOD, { shape: 'plank', speed: [50, 130], life: [0.8, 1.2], size: [15, 22], vz: [150, 300], spin: 11, aspect: [0.2, 0.28], spread: 10, drag: 1.2, ground: true });
          this.emit('chunk', e.x, e.y, 4, WOOD, { shape: 'plank', speed: [60, 150], life: [0.7, 1.0], size: [8, 12], vz: [160, 320], spin: 16, aspect: [0.3, 0.42], spread: 8, drag: 1.2, ground: true });
          this.emit('chunk', e.x, e.y, 6, ['#f0cc96', '#c98d58', '#e2b27a'], { shape: 'splinter', speed: [90, 210], life: [0.5, 0.8], size: [6, 10], vz: [120, 260], spin: 20, spread: 8, ground: true });
          this.emit('chunk', e.x, e.y, 3, ['#aab4b8', '#d4dcde'], { shape: 'nail', speed: [70, 170], life: [0.6, 0.9], size: [5, 7], vz: [180, 320], spin: 22, ground: true });
          this.emit('chunk', e.x, e.y, 2, ['#3d4448', '#5b6468'], { speed: [30, 100], life: [0.7, 1.0], size: [8, 12], vz: [140, 260], spin: 12, aspect: [0.3, 0.4], ground: true });
          this.emit('spark', e.x, e.y, 4, ['#f2cf9a', '#dca570'], { speed: [120, 260], life: [0.1, 0.2], size: [1.2, 1.8], drag: 4, gravity: 200, ground: true });
          this.emit('puff', e.x, e.y + 4, 4, ['#b49477', '#9a8068'], { speed: [24, 70], life: [0.5, 0.8], size: [14, 22], grow: 26, drag: 3, gravity: -12, opacity: 0.45, ground: true });
          break;
        case 'collect': {
          const color = COLLECT_COLORS[e.variant ?? 0] ?? P.notice;
          this.emit('ember', e.x, e.y, 14, color, { speed: [50, 150], life: [0.25, 0.5], size: [2, 3.4], gravity: 0, drag: 3.5 });
          this.ring(e.x, e.y, 30, 0.26, color, 3.5);
          break;
        }
        case 'reveal':
          this.ring(e.x, e.y, 24, 0.24, '#ffffff', 2.5);
          this.emit('ember', e.x, e.y, 6, '#ffffff', { speed: [30, 70], life: [0.25, 0.45], size: [1.6, 2.4], gravity: -30, drag: 2 });
          break;
        case 'minion':
          this.emit('spark', e.x, e.y, 10, ['#ff7a8f', '#ffd36b', '#ff4fa0'], { speed: [120, 260], life: [0.15, 0.32], size: [1.8, 2.6], drag: 3.5, gravity: 60 });
          this.emit('puff', e.x, e.y - 6, 4, '#3a2f35', { speed: [15, 45], life: [0.5, 0.8], size: [12, 18], grow: 20, drag: 2, gravity: -20, opacity: 0.55 });
          this.ring(e.x, e.y, 28, 0.2, '#ff7a8f', 3);
          break;
        case 'rivalHit': {
          const color = this.rivalColor(e.x, e.y, e.variant);
          // Sparks and chips burst from around the struck rival, never over its face.
          this.emit('spark', e.x, e.y - 14, 12, [color, color, '#ffffff'], { speed: [160, 340], life: [0.14, 0.3], size: [2, 3], drag: 3.5, gravity: 40, ring: 24 });
          this.emit('chunk', e.x, e.y - 12, 6, [color], { speed: [70, 150], life: [0.45, 0.7], size: [4, 6], vz: [120, 220], spin: 18, aspect: [0.8, 1], ring: 22 });
          this.ring(e.x, e.y - 12, 38, 0.24, color, 4, false);
          break;
        }
        case 'rivalDefeat': {
          const color = this.rivalColor(e.x, e.y, e.variant);
          this.emit('spark', e.x, e.y - 12, 22, [color, '#ffffff', P.alert], { speed: [160, 380], life: [0.2, 0.45], size: [2, 3], drag: 3, gravity: 80, ring: 20 });
          this.emit('chunk', e.x, e.y - 8, 6, [color, '#2a3440', '#54606a'], { speed: [60, 160], life: [0.7, 1.0], size: [6, 10], vz: [160, 300], spin: 14, aspect: [0.5, 0.9] });
          this.emit('puff', e.x, e.y - 10, 5, '#3c4549', { speed: [20, 60], life: [0.6, 0.9], size: [14, 20], grow: 24, drag: 2, gravity: -24, opacity: 0.5, delay: [0.05, 0.15] });
          this.ring(e.x, e.y, 56, 0.32, color, 4, false);
          break;
        }
        case 'death':
          this.ring(e.x, e.y, 70, 0.5, P.shield, 4);
          this.emit('spark', e.x, e.y - 14, 16, [P.shield, '#ffffff', P.playerSuit], { speed: [140, 320], life: [0.2, 0.45], size: [2, 3], drag: 3, gravity: 60 });
          this.emit('puff', e.x, e.y - 10, 5, '#3c4549', { speed: [20, 60], life: [0.6, 1.0], size: [14, 22], grow: 24, drag: 2, gravity: -24, opacity: 0.55 });
          break;
        case 'bossHit':
          this.emit('spark', e.x, e.y - 10, 16, [P.bossFurnace, '#ffe3a0', '#ffffff'], { speed: [180, 380], life: [0.2, 0.45], size: [2, 3], drag: 2.6, gravity: 200, up: 60 });
          this.emit('chunk', e.x, e.y - 10, 2, BOSS_PLATES, { speed: [80, 180], life: [0.7, 1.0], size: [7, 11], vz: [180, 300], spin: 14, aspect: [0.5, 0.9], shape: 'plate' });
          this.emit('chunk', e.x, e.y - 10, 2, BOSS_IRON, { speed: [80, 180], life: [0.7, 1.0], size: [6, 8], vz: [180, 300], spin: 14, shape: 'rivet' });
          this.emit('puff', e.x + 25, e.y - 55, 5, P.steam, { speed: [10, 40], life: [0.5, 0.9], size: [12, 18], gravity: -40, drag: 2, grow: 20, opacity: 0.55 });
          this.ring(e.x, e.y, 64, 0.26, '#ffe3a0', 5);
          break;
        case 'phase':
          this.emit('puff', e.x, e.y, 18, P.steam, { speed: [60, 160], life: [0.6, 1.0], size: [14, 22], gravity: -20, drag: 2.2, grow: 22, opacity: 0.55 });
          this.ring(e.x, e.y, 110, 0.5, P.alert, 5);
          this.flashScreen(0.2, 0.25, e.x, e.y);
          break;
        case 'bossDefeat':
          this.emit('spark', e.x, e.y, 40, ['#ffffff', P.bossCrownLight, P.bossCrown], { speed: [200, 560], life: [0.3, 0.7], size: [2, 3.2], drag: 2.2, gravity: 140, priority: true });
          this.emit('chunk', e.x, e.y, 5, [P.bossCrown, P.bossCrownLight], { speed: [80, 220], life: [0.9, 1.4], size: [9, 13], vz: [200, 380], spin: 16, priority: true, shape: 'crown' });
          this.emit('chunk', e.x, e.y, 5, BOSS_PLATES, { speed: [80, 220], life: [0.9, 1.4], size: [8, 12], vz: [200, 380], spin: 16, aspect: [0.5, 0.9], priority: true, shape: 'plate' });
          this.emit('puff', e.x, e.y, 10, P.steam, { speed: [30, 90], life: [1.0, 1.6], size: [18, 28], gravity: -30, drag: 1.5, grow: 30, opacity: 0.55, priority: true });
          this.ring(e.x, e.y, 150, 0.5, '#fff1c8', 8);
          this.flashScreen(0.55, 0.3, e.x, e.y);
          this.shakeImpulse(2, 1.45);
          this.punches.push({ age: 0, life: 0.35, strength: 0.03, x: e.x, y: e.y });
          break;
        case 'bossIntro': {
          // The furnace lights: staggered steam jets vent from the King's flanks and base while a
          // fountain of embers rises from the firebox.
          // Jets only go sideways and down, fast and thin, so the crown and stacks stay clear.
          const jets: [number, number, number, number][] = [
            // angle, x offset, y offset, delay
            [Math.PI, -40, 16, 0], [0, 40, 16, 0], [Math.PI * 0.78, -30, 30, 0.12], [Math.PI * 0.22, 30, 30, 0.12],
          ];
          for (const [a, ox, oy, d] of jets) {
            this.emit('puff', e.x + ox, e.y + oy, 4, [P.steam, '#c9d4d8', '#b4c0c4'], {
              speed: [260, 400], angle: [a - 0.12, a + 0.12], life: [0.55, 0.9], size: [6, 10], grow: 18, drag: 3.4, gravity: -10,
              opacity: 0.24, delay: [d, d + 0.3],
            });
          }
          this.emit('ember', e.x, e.y - 6, 56, ['#ffe39a', '#ffab4a', '#ff7a2a'], { speed: [40, 160], life: [1.1, 2.0], size: [1.8, 3.2], gravity: -40, drag: 1.2, up: 120, delay: [0, 0.6], spread: 22 });
          this.emit('spark', e.x, e.y, 18, ['#fff0b0', '#ffb04a'], { speed: [200, 420], life: [0.25, 0.45], size: [1.6, 2.4], drag: 3, gravity: 60, delay: [0.05, 0.12] });
          this.ring(e.x, e.y + 10, 130, 0.38, '#ffb04a', 7, true, 0.04);
          this.flashScreen(0.18, 0.4, e.x, e.y);
          break;
        }
        case 'bossBurst':
          this.bossBurst(e.x, e.y, e.variant ?? 0);
          break;
        case 'combo': {
          const count = Math.max(2, e.variant ?? 2);
          this.shakeImpulse(Math.min(6, 0.6 + 0.7 * count), 0.28);
          const live = this.popups.find(p => p.age < 0.7);
          if (live) {
            live.count = Math.max(live.count, count); live.bump = 0; live.age = Math.min(live.age, 0.12);
            live.ox = (live.ox + e.x) / 2; live.oy = (live.oy + e.y) / 2;
            this.placePopup(live, false);
          } else {
            const p: Popup = { x: e.x, y: e.y, tx: e.x, ty: e.y, ox: e.x, oy: e.y, age: 0, life: 1.15, count, bump: 0, below: false };
            this.placePopup(p, true);
            this.popups.push(p);
            if (this.popups.length > 4) this.popups.shift();
          }
          break;
        }
        case 'clear':
          this.emit('ember', e.x, e.y, 28, [P.gold, '#ffffff', P.notice], { speed: [100, 280], life: [0.6, 1.0], size: [2, 3.4], up: 80, gravity: 220, drag: 1 });
          break;
        default:
          break;
      }
    }
  }

  update(dt: number) {
    this.time += dt;
    this.observer?.();
    for (const p of this.particles) {
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.age += dt;
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      if (p.kind === 'chunk') {
        p.vz -= p.gravity * dt;
        p.z += p.vz * dt;
        if (p.z < 0) {
          p.z = 0;
          p.vz = Math.abs(p.vz) > 60 ? -p.vz * 0.38 : 0;
          p.vx *= 0.55; p.vy *= 0.55; p.spin *= 0.5;
        }
        p.angle += p.spin * dt;
      } else {
        p.vy += p.gravity * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
    }
    this.particles = this.particles.filter(p => p.age < p.life);
    for (const r of this.rings) { if (r.delay > 0) r.delay -= dt; else r.age += dt; }
    this.rings = this.rings.filter(r => r.age < r.life);
    for (const i of this.impulses) { if (i.delay > 0) i.delay -= dt; else i.age += dt; }
    this.impulses = this.impulses.filter(i => i.age < i.life);
    for (const p of this.popups) {
      p.age += dt; p.bump += dt;
      const k = Math.min(1, dt * 14);
      p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
    }
    this.popups = this.popups.filter(p => p.age < p.life);
    for (const p of this.punches) p.age += dt;
    this.punches = this.punches.filter(p => p.age < p.life);
    this.flash.age += dt;
  }

  shake() {
    let a = 0;
    for (const i of this.impulses) if (i.delay <= 0) a += i.strength * (1 - i.age / i.life) ** 1.5;
    a = Math.min(FX.shake, a);
    return { x: Math.sin(this.time * 109) * a, y: Math.cos(this.time * 137) * a * 0.65 };
  }

  /** Camera zoom punch (fraction of scale, e.g. 0.05) and its focus point. */
  punch() {
    let s = 0, x = 360, y = 312, w = 0;
    for (const p of this.punches) {
      const t = p.age / p.life;
      const k = p.strength * (t < 0.15 ? t / 0.15 : (1 - (t - 0.15) / 0.85) ** 2);
      s += k; x += p.x * k; y += p.y * k; w += k;
    }
    return w > 0 ? { amount: s, x: (x - 360) / w, y: (y - 312) / w } : { amount: 0, x: 360, y: 312 };
  }

  /** Full-arena white-orange flash. Call inside the world clip. */
  drawFlash(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const f = this.flash;
    if (f.age >= f.life) return;
    const k = f.peak * (1 - f.age / f.life) ** 2;
    if (k <= 0.004) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, Math.max(w, h));
    g.addColorStop(0, `rgba(255,250,235,${k})`);
    g.addColorStop(0.35, `rgba(255,214,150,${k * 0.85})`);
    g.addColorStop(1, `rgba(255,140,60,${k * 0.6})`);
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, w + 40, h + 40);
    ctx.restore();
  }

  /**
   * Chain popup placement: a plate beside the burning lanes, never over them. It sits above the
   * bounding box of nearby fire (below it when the top wall is too close, beside it as a last resort).
   */
  private placePopup(p: Popup, snap: boolean) {
    const W = 720, H = 624, T = 48, halfW = 66, halfH = PLATE_H / 2;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const f of this.world?.flames ?? []) for (const c of f.cells) {
      const cx = (c.col + 0.5) * T, cy = (c.row + 0.5) * T;
      if (Math.abs(cx - p.ox) > 300 || Math.abs(cy - p.oy) > 300) continue;
      x0 = Math.min(x0, cx - T / 2); x1 = Math.max(x1, cx + T / 2);
      y0 = Math.min(y0, cy - T / 2); y1 = Math.max(y1, cy + T / 2);
    }
    if (!Number.isFinite(x0)) { x0 = p.ox - T / 2; x1 = p.ox + T / 2; y0 = p.oy - T / 2; y1 = p.oy + T / 2; }
    let tx = Math.max(T + halfW + 4, Math.min(W - T - halfW - 4, (x0 + x1) / 2));
    let ty = y0 - 14 - halfH;
    p.below = false;
    if (ty - halfH < T + 6) {
      ty = y1 + 14 + halfH;
      p.below = true;
      if (ty + halfH > H - T - 6) {
        // No room above or below: tuck it beside the fire on the roomier side.
        ty = Math.max(T + halfH + 6, Math.min(H - T - halfH - 6, (y0 + y1) / 2));
        tx = x0 - T > W - T - x1 ? x0 - 12 - halfW : x1 + 12 + halfW;
        tx = Math.max(T + halfW + 4, Math.min(W - T - halfW - 4, tx));
      }
    }
    p.tx = tx; p.ty = ty;
    if (snap) { p.x = tx; p.y = ty; }
  }

  /**
   * Ground pass (before actors): debris shadows, crate debris, dust, blast fronts and the ring of fire
   * all lie on the floor, so every character stays on top of them.
   */
  drawGround(ctx: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'chunk') continue;
      const t = p.age / p.life;
      const alpha = t > 0.75 ? (1 - t) / 0.25 : 1;
      ctx.globalAlpha = alpha * 0.35;
      ctx.fillStyle = '#05090c';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 3, p.size * 0.5, p.size * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawPuffs(ctx, true);
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'chunk' || !p.ground) continue;
      const t = p.age / p.life;
      ctx.globalAlpha = (t > 0.75 ? (1 - t) / 0.25 : 1) * this.edge(p.x, p.y, 4);
      this.drawChunk(ctx, p);
    }
    ctx.globalAlpha = 1;
    for (const r of this.rings) {
      if (r.style !== 'ink' || r.delay > 0) continue;
      const t = r.age / r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0.1, r.radius * (1 - (1 - t) ** 3)), 0, Math.PI * 2);
      ctx.globalAlpha = (1 - t) * 0.7;
      ctx.strokeStyle = '#0b0a0c';
      ctx.lineWidth = r.width * (1 - t * 0.6) + 3;
      ctx.stroke();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - t * 0.6);
      ctx.stroke();
    }
    // Blast fronts: a dark compression band trailing a crisp, near-white front.
    for (const r of this.rings) {
      if (r.style !== 'shock' || r.delay > 0) continue;
      const t = r.age / r.life;
      const radius = r.radius * (0.1 + 0.9 * (1 - (1 - t) ** 3));
      const fade = (1 - t) ** 1.3;
      const w = r.width * (1 - 0.5 * t);
      ctx.globalAlpha = 0.34 * fade;
      ctx.strokeStyle = '#140804';
      ctx.lineWidth = w * 1.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0.1, radius - w * 1.05), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.95 * fade;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.4, w * 0.55);
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0.1, radius), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      if (r.style === 'ink' || r.delay > 0) continue;
      const t = r.age / r.life;
      if (r.style === 'shock') {
        const radius = r.radius * (0.1 + 0.9 * (1 - (1 - t) ** 3));
        ctx.strokeStyle = '#ffa850';
        ctx.globalAlpha = 0.32 * (1 - t) ** 1.5;
        ctx.lineWidth = r.width * 2.6 * (1 - 0.4 * t);
        ctx.beginPath();
        ctx.arc(r.x, r.y, Math.max(0.1, radius), 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      const radius = Math.max(0.1, r.radius * (1 - (1 - t) ** 3));
      const fade = (1 - t) ** 2;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = fade * 0.3;
      ctx.lineWidth = r.width * 2.2 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = fade * 0.5;
      ctx.lineWidth = Math.max(1, r.width * 0.55 * (1 - t * 0.7));
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    this.drawFire(ctx, true);
    this.drawSparks(ctx, true);
  }

  /** 0 at the wall frame, 1 a little inside it: effects fade before the frame instead of being sliced. */
  private edge(x: number, y: number, margin: number) {
    const d = Math.min(x - FIELD.x0, FIELD.x1 - x, y - FIELD.y0, FIELD.y1 - y);
    return Math.max(0, Math.min(1, (d + margin * 0.25) / Math.max(1, margin)));
  }

  private drawPuffs(ctx: CanvasRenderingContext2D, ground: boolean) {
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'puff' || p.ground !== ground) continue;
      const t = p.age / p.life;
      const alpha = Math.min(1, p.age / 0.12) * (1 - t) * p.opacity * this.edge(p.x, p.y, p.size * 0.8);
      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      const r = p.size;
      ctx.drawImage(softSprite(p.color, false), p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  /** Additive light particles: streaking sparks and flickering embers. */
  private drawSparks(ctx: CanvasRenderingContext2D, ground: boolean) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const p of this.particles) {
      if (p.delay > 0 || p.ground !== ground) continue;
      const t = p.age / p.life;
      if (p.kind === 'spark') {
        const len = 0.028 + 0.02 * (1 - t);
        ctx.globalAlpha = 1 - t * t;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * (1 - t * 0.5);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * len, p.y - p.vy * len);
        ctx.stroke();
      } else if (p.kind === 'ember') {
        const fl = 0.65 + 0.35 * Math.sin(this.time * 30 + p.angle * 7);
        ctx.globalAlpha = (1 - t) * fl;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private drawChunk(ctx: CanvasRenderingContext2D, p: Particle) {
    const ink = '#0c0706', s = p.size;
    ctx.save();
    ctx.translate(p.x, p.y - p.z);
    ctx.rotate(p.angle);
    ctx.fillStyle = ink;
    switch (p.shape) {
      case 'pipe': {
        // Pipe segment with flanged ends.
        const w = s * 1.6, h = Math.max(4, s * 0.48);
        ctx.fillRect(-w / 2 - 1.2, -h / 2 - 1.2, w + 2.4, h + 2.4);
        ctx.fillRect(-w / 2 - 1.2, -h / 2 - 2.6, 4.4, h + 5.2);
        ctx.fillRect(w / 2 - 3.2, -h / 2 - 2.6, 4.4, h + 5.2);
        ctx.fillStyle = p.color; ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = '#c9d4d8'; ctx.fillRect(-w / 2 + 2, -h / 2 + 1, w - 4, Math.max(1, h * 0.22));
        ctx.fillStyle = '#3a4448'; ctx.fillRect(-w / 2, -h / 2 - 1.4, 2, h + 2.8); ctx.fillRect(w / 2 - 2, -h / 2 - 1.4, 2, h + 2.8);
        break;
      }
      case 'gauge': {
        const r = s * 0.55;
        ctx.beginPath(); ctx.arc(0, 0, r + 1.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c99365'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#4a5052'; ctx.lineWidth = 0.9;
        for (let i = 0; i < 5; i++) {
          const a = Math.PI * (0.8 + i * 0.35);
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5); ctx.lineTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); ctx.stroke();
        }
        ctx.strokeStyle = P.gaugeNeedle; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.62, -r * 0.3); ctx.stroke();
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, 1.2, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'gear': {
        const R = s * 0.62, r = R * 0.74, teeth = 8;
        const path = () => {
          ctx.beginPath();
          for (let i = 0; i < teeth * 2; i++) {
            const a0 = (i / (teeth * 2)) * Math.PI * 2, a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2;
            const rr = i % 2 ? r : R;
            ctx.lineTo(Math.cos(a0 + 0.08) * rr, Math.sin(a0 + 0.08) * rr);
            ctx.lineTo(Math.cos(a1 - 0.08) * rr, Math.sin(a1 - 0.08) * rr);
          }
          ctx.closePath();
        };
        path(); ctx.lineWidth = 3; ctx.strokeStyle = ink; ctx.lineJoin = 'round'; ctx.stroke();
        ctx.fillStyle = p.color; path(); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,210,0.35)'; ctx.beginPath(); ctx.arc(-R * 0.18, -R * 0.18, r * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, R * 0.26, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'rivet': {
        const r = s * 0.36;
        ctx.beginPath(); ctx.arc(0, 0, r + 1.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e6eef0'; ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.35, r * 0.35, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'plate': {
        const w = s * 1.15, h = Math.max(4, s * p.aspect * 0.9);
        ctx.beginPath(); ctx.moveTo(-w / 2 - 1.3, -h / 2 - 1.3); ctx.lineTo(w / 2 + 1.3, -h / 2 - 1.3); ctx.lineTo(w / 2 - w * 0.12 + 1.3, h / 2 + 1.3); ctx.lineTo(-w / 2 + 1.3 * 0, h / 2 + 1.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, -h / 2); ctx.lineTo(w / 2 - w * 0.12, h / 2); ctx.lineTo(-w / 2 + 1, h / 2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-w / 2 + 1, h / 2 - Math.max(1.2, h * 0.25), w - w * 0.12 - 1, Math.max(1.2, h * 0.25));
        ctx.fillStyle = '#e8d2b0';
        ctx.beginPath(); ctx.arc(-w * 0.3, -h * 0.12, 1.1, 0, Math.PI * 2); ctx.arc(w * 0.26, -h * 0.12, 1.1, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'crown': {
        // A gold crown spike, snapped off with its band stub.
        const w = s * 0.9, h = s * 1.05;
        ctx.beginPath(); ctx.moveTo(-w / 2 - 1.5, h * 0.45 + 1.5); ctx.lineTo(0, -h / 2 - 2); ctx.lineTo(w / 2 + 1.5, h * 0.45 + 1.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(-w / 2, h * 0.45); ctx.lineTo(0, -h / 2); ctx.lineTo(w / 2, h * 0.45); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff0c0';
        ctx.beginPath(); ctx.moveTo(-w * 0.12, h * 0.3); ctx.lineTo(0, -h / 2 + 2); ctx.lineTo(w * 0.06, h * 0.3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#9a6a2a'; ctx.fillRect(-w / 2, h * 0.3, w, h * 0.15);
        ctx.fillStyle = '#ff5a6a'; ctx.beginPath(); ctx.arc(0, h * 0.12, 1.4, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'plank': {
        // Broken board: grain line, a lighter sawn edge and a nail hole near one end.
        const w = s, h = Math.max(3, s * p.aspect);
        ctx.fillRect(-w / 2 - 1.1, -h / 2 - 1.1, w + 2.2, h + 2.2);
        ctx.fillStyle = p.color; ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = 'rgba(255,236,200,0.45)'; ctx.fillRect(-w / 2, -h / 2, w, Math.max(0.8, h * 0.22));
        ctx.fillStyle = 'rgba(60,30,14,0.45)'; ctx.fillRect(-w / 2 + 1.5, -h * 0.05, w - 3, Math.max(0.7, h * 0.14));
        // Splintered end.
        ctx.fillStyle = ink;
        ctx.beginPath(); ctx.moveTo(w / 2 + 1, -h / 2 - 1); ctx.lineTo(w / 2 - 2.5, 0); ctx.lineTo(w / 2 + 1, h / 2 + 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2b1a10'; ctx.fillRect(-w / 2 + 2, -0.8, 1.6, 1.6);
        break;
      }
      case 'splinter': {
        const w = s, h = Math.max(1.6, s * 0.22);
        ctx.beginPath(); ctx.moveTo(-w / 2 - 1, -h - 1); ctx.lineTo(w / 2 + 1.5, 0); ctx.lineTo(-w / 2 - 1, h + 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(-w / 2, -h); ctx.lineTo(w / 2, 0); ctx.lineTo(-w / 2, h); ctx.closePath(); ctx.fill();
        break;
      }
      case 'nail': {
        const w = s;
        ctx.fillRect(-w / 2 - 0.8, -1.5, w + 1.6, 3);
        ctx.fillRect(-w / 2 - 1.2, -2.6, 2.8, 5.2);
        ctx.fillStyle = p.color; ctx.fillRect(-w / 2, -0.7, w, 1.4);
        ctx.fillStyle = '#e6eef0'; ctx.fillRect(-w / 2 - 0.4, -1.8, 1.4, 3.6);
        break;
      }
      default: {
        const w = s, h = Math.max(2.5, s * p.aspect);
        ctx.fillRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
    }
    ctx.restore();
  }

  /** Air pass (after actors): debris in flight, smoke, fireballs, sparks and embers. */
  draw(ctx: CanvasRenderingContext2D) {
    this.drawPuffs(ctx, false);
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'dot' || p.ground) continue;
      ctx.globalAlpha = 1 - p.age / p.life;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    this.drawFire(ctx, false);
    // Debris flies in front of the fire, so parts read as dark-outlined silhouettes against it.
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'chunk' || p.ground) continue;
      const t = p.age / p.life;
      ctx.globalAlpha = t > 0.75 ? (1 - t) / 0.25 : 1;
      this.drawChunk(ctx, p);
    }
    ctx.globalAlpha = 1;
    this.drawSparks(ctx, false);
  }

  /**
   * Fireballs as light: each is an additive glow puff (white-hot core -> orange -> transparent) that
   * cools to orange-red and swells into dark smoke as it fades. `ground` selects the behind-actors set.
   */
  private drawFire(ctx: CanvasRenderingContext2D, ground: boolean) {
    const soot = softSprite('#2a1f1c', false);
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'fire' || p.ground !== ground) continue;
      const t = p.age / p.life;
      const k = smoothstep(0.2, 0.6, t) * (1 - smoothstep(0.82, 1, t));
      if (k <= 0.02) continue;
      const r = p.size * (1.0 + 0.7 * t);
      ctx.globalAlpha = k * 0.75 * this.edge(p.x, p.y, r * 0.8);
      ctx.drawImage(soot, p.x - r, p.y - r - t * 10, r * 2, r * 2);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const hotS = fireSprite('hot'), coolS = fireSprite('cool');
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'fire' || p.ground !== ground) continue;
      const t = p.age / p.life;
      const a = (1 - smoothstep(0.25, 0.85, t)) * this.edge(p.x, p.y, p.size);
      if (a <= 0.01) continue;
      const hot = 1 - smoothstep(0.05, 0.55, t);
      const r = p.size * (1.5 - 0.3 * t);
      if (hot > 0.02) { ctx.globalAlpha = a * hot; ctx.drawImage(hotS, p.x - r, p.y - r, r * 2, r * 2); }
      if (hot < 0.98) { ctx.globalAlpha = a * (1 - hot) * 0.9; ctx.drawImage(coolS, p.x - r * 1.1, p.y - r * 1.1, r * 2.2, r * 2.2); }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** Chain popups (UI plates in world space). Draw after the clipped effect passes. */
  drawPopups(ctx: CanvasRenderingContext2D) {
    for (const p of this.popups) this.drawPopup(ctx, p);
    ctx.globalAlpha = 1;
  }

  private drawPopup(ctx: CanvasRenderingContext2D, p: Popup) {
    const t = p.age / p.life;
    const pop = p.bump < 0.16 ? 1.32 - 0.32 * (p.bump / 0.16) + Math.sin((p.bump / 0.16) * Math.PI) * 0.1 : 1;
    const enter = Math.min(1, p.age / 0.1);
    const rise = Math.min(1, p.age / 0.45) * 6 + p.age * 5;
    const n = p.count;
    const accent = n >= 4 ? '#ff6a3c' : n === 3 ? '#ff9a3c' : '#ffc552';
    const label = 'CHAIN', value = `×${n}`;
    ctx.save();
    ctx.globalAlpha = (t > 0.72 ? (1 - t) / 0.28 : 1) * enter;
    ctx.translate(p.x, p.y - rise);
    ctx.scale(pop, pop);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    // Measure: letter-spaced caption + the count.
    ctx.font = `800 12px ${UI_FONT}`;
    const track = 2.2;
    const glyphs = [...label].map(ch => ctx.measureText(ch).width);
    const capW = glyphs.reduce((a, b) => a + b, 0) + track * (glyphs.length - 1);
    ctx.font = `800 22px ${UI_FONT}`;
    const valW = ctx.measureText(value).width;
    const w = Math.round(capW + valW + 34), h = PLATE_H, x = -w / 2, y = -h / 2;
    // Plate: drop shadow, dark panel, accent stroke and top bar (the HUD banner language) + pointer.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.roundRect(x, y + 3, w, h, 5); ctx.fill();
    ctx.fillStyle = '#0b141bf2';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
    const tip = p.below ? y : y + h;
    ctx.beginPath(); ctx.moveTo(-7, tip); ctx.lineTo(0, tip + (p.below ? -7 : 7)); ctx.lineTo(7, tip); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5, 4.5); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.roundRect(x, y, w, 3, [5, 5, 0, 0]); ctx.fill();
    // Divider tick between caption and count.
    const divX = x + 12 + capW + 8;
    ctx.fillStyle = '#ffffff22'; ctx.fillRect(divX, y + 9, 1, h - 14);
    // Caption.
    ctx.font = `800 12px ${UI_FONT}`;
    ctx.fillStyle = '#ffe0b2';
    let cx = x + 12;
    for (let i = 0; i < glyphs.length; i++) { ctx.fillText(label[i], cx, 2); cx += glyphs[i] + track; }
    // Count with a dark outline in the accent color.
    ctx.font = `800 22px ${UI_FONT}`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#04080b';
    ctx.strokeText(value, divX + 8, 2.5);
    ctx.fillStyle = accent;
    ctx.fillText(value, divX + 8, 2.5);
    ctx.restore();
  }

  reset() {
    this.particles = [];
    this.rings = [];
    this.impulses = [];
    this.popups = [];
    this.punches = [];
    this.flash = { age: 1, life: 1, peak: 0, x: 360, y: 312 };
    this.time = 0;
    this.seed = 77;
  }
}
