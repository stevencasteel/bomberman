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
type Particle = {
  kind: Kind; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  gravity: number; drag: number; age: number; life: number; delay: number;
  size: number; grow: number; color: string; angle: number; spin: number; aspect: number; opacity: number;
};
type Ring = { x: number; y: number; age: number; life: number; radius: number; width: number; color: string; additive: boolean; delay: number };
type Impulse = { age: number; life: number; strength: number; delay: number };
type Popup = { x: number; y: number; age: number; life: number; count: number; bump: number };
type World = { rivals: { id: number; x: number; y: number }[] };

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

/** Fireball temperature ramp, hottest first (white -> yellow -> orange -> red -> soot). */
const FIRE_RAMP = ['#fffbe8', '#ffe27a', '#ffb53a', '#ff7a22', '#e0441a', '#8a2a16', '#3a2420'];
const WOOD = ['#b57c4c', '#dca570', '#7d4f34', '#c98d58'];
const BOSS_DEBRIS = [P.bossShell, P.bossShellDark, P.bossShellLight, P.bossIron, P.bossIronLight, P.bossCrown];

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
      opacity?: number; spread?: number; angle?: [number, number]; priority?: boolean } = {},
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
      const spread = o.spread ?? 0;
      this.particles.push({
        kind,
        x: x + (spread ? this.range(-spread, spread) : 0),
        y: y + (spread ? this.range(-spread, spread) * 0.8 : 0),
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
      });
    }
  }

  private ring(x: number, y: number, radius: number, life: number, color: string, width = 2, additive = true, delay = 0) {
    if (this.rings.length >= 40) this.rings.shift();
    this.rings.push({ x, y, age: 0, life, radius, width, color, additive, delay });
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
    // Hot streaks first; smoke is delayed until the fire core has cooled.
    this.emit('spark', x, y, Math.round(14 * scale), ['#fff3c4', '#ffd36b', '#ff9a3c'], { speed: [160, 420], life: [0.18, 0.42], size: [1.6, 2.6], drag: 3.5, gravity: 120 });
    this.emit('ember', x, y, Math.round(6 * scale), ['#ffcf6a', '#ff8a2a'], { speed: [20, 70], life: [0.6, 1.1], size: [1.6, 2.6], gravity: -50, drag: 1.5, spread: 10 });
    this.emit('puff', x, y - 6, Math.round(4 * scale), ['#3c4549', '#4d585d'], { speed: [8, 26], life: [0.7, 1.1], size: [16, 22], gravity: -26, drag: 1.5, grow: 26, delay: [0.34, 0.42], spread: 8, opacity: 0.55 });
    this.ring(x, y, 84 * scale, 0.24, '#ffcf7a', 10);
  }

  private bossBurst(x: number, y: number, variant: number) {
    const final = variant >= 4;
    const k = final ? 1 : 0.55 + variant * 0.08;
    this.emit('fire', x, y, final ? 30 : 11, '#ffffff', {
      speed: final ? [70, 260] : [40, 140], life: final ? [0.75, 1.2] : [0.5, 0.75], size: final ? [26, 46] : [18, 30], grow: final ? 44 : 34, drag: 2.6, gravity: -40, spread: final ? 16 : 8, priority: true,
    });
    this.emit('chunk', x, y, final ? 46 : 12, BOSS_DEBRIS, {
      speed: final ? [120, 380] : [90, 240], life: final ? [1.3, 2.1] : [0.9, 1.5], size: [7, 15], vz: final ? [220, 520] : [160, 360], spin: 16, aspect: [0.45, 0.9], priority: true,
    });
    this.emit('spark', x, y, final ? 60 : 18, ['#ffffff', '#fff0b0', '#ffc35a', '#ff8a3c'], {
      speed: final ? [260, 720] : [180, 460], life: [0.3, 0.7], size: [1.8, 3.2], drag: 2.4, gravity: 160, priority: true,
    });
    this.emit('puff', x, y - 10, final ? 22 : 6, [P.steam, '#c9d4d8', '#8f999d'], {
      speed: final ? [40, 160] : [30, 80], life: final ? [1.6, 2.6] : [1.1, 1.6], size: final ? [26, 40] : [18, 28], grow: 40, gravity: -40, drag: 1.6, opacity: 0.6, delay: final ? [0.05, 0.25] : [0.05, 0.15], priority: true,
    });
    this.emit('ember', x, y, final ? 60 : 14, ['#ffe39a', '#ffab4a', '#ff7a2a'], { speed: [40, 200], life: [0.9, 1.8], size: [1.8, 3], gravity: -60, drag: 1.2, priority: true });
    this.ring(x, y, final ? 560 : 120 * k + 60, final ? 0.95 : 0.42, '#fff1c8', final ? 16 : 8);
    this.ring(x, y, final ? 380 : 90 * k + 40, final ? 0.75 : 0.36, '#ff8a3c', final ? 10 : 5, true, final ? 0.06 : 0);
    if (final) {
      this.ring(x, y, 240, 0.6, '#ffffff', 22, true, 0.0);
      this.flashScreen(1, 0.55, x, y);
      this.emit('puff', x, y - 6, 10, ['#2a1d1b', '#3a2a26', '#1f1615'], {
        speed: [90, 200], life: [1.4, 2.2], size: [22, 34], grow: 36, drag: 2.2, gravity: -26, opacity: 0.7, delay: [0.12, 0.3], priority: true,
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
          this.ring(e.x, e.y, 30, 0.16, '#fff3c4', 4);
          break;
        case 'explode':
          this.explosion(e.x, e.y, 1);
          break;
        case 'block':
          // The crate bursts into planks and splinters that tumble, bounce and settle.
          this.emit('chunk', e.x, e.y, 10, WOOD, { speed: [40, 125], life: [0.7, 1.1], size: [10, 17], vz: [140, 300], spin: 14, aspect: [0.25, 0.42], spread: 10, drag: 1.2 });
          this.emit('chunk', e.x, e.y, 3, ['#3d4448', '#5b6468'], { speed: [30, 100], life: [0.7, 1.0], size: [8, 12], vz: [140, 260], spin: 12, aspect: [0.3, 0.4] });
          this.emit('spark', e.x, e.y, 7, ['#f2cf9a', '#dca570'], { speed: [120, 280], life: [0.15, 0.3], size: [1.4, 2], drag: 4, gravity: 200 });
          this.emit('puff', e.x, e.y, 3, '#b49477', { speed: [20, 60], life: [0.45, 0.7], size: [14, 20], grow: 22, drag: 3, gravity: -12, opacity: 0.35 });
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
          this.emit('spark', e.x, e.y - 14, 12, [color, color, '#ffffff'], { speed: [160, 340], life: [0.14, 0.3], size: [2, 3], drag: 3.5, gravity: 40 });
          this.emit('chunk', e.x, e.y - 12, 6, [color], { speed: [70, 150], life: [0.45, 0.7], size: [4, 6], vz: [120, 220], spin: 18, aspect: [0.8, 1] });
          this.ring(e.x, e.y - 12, 38, 0.24, color, 4, false);
          break;
        }
        case 'rivalDefeat': {
          const color = this.rivalColor(e.x, e.y, e.variant);
          this.emit('spark', e.x, e.y - 12, 22, [color, '#ffffff', P.alert], { speed: [160, 380], life: [0.2, 0.45], size: [2, 3], drag: 3, gravity: 80 });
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
          this.emit('chunk', e.x, e.y - 10, 4, BOSS_DEBRIS, { speed: [80, 180], life: [0.7, 1.0], size: [6, 10], vz: [180, 300], spin: 14, aspect: [0.5, 0.9] });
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
          this.emit('chunk', e.x, e.y, 10, [P.bossCrown, P.bossCrownLight, P.bossShell], { speed: [80, 220], life: [0.9, 1.4], size: [6, 11], vz: [200, 380], spin: 16, aspect: [0.5, 0.9], priority: true });
          this.emit('puff', e.x, e.y, 10, P.steam, { speed: [30, 90], life: [1.0, 1.6], size: [18, 28], gravity: -30, drag: 1.5, grow: 30, opacity: 0.55, priority: true });
          this.ring(e.x, e.y, 150, 0.5, '#fff1c8', 8);
          this.flashScreen(0.55, 0.3, e.x, e.y);
          this.shakeImpulse(2, 1.45);
          this.punches.push({ age: 0, life: 0.35, strength: 0.03, x: e.x, y: e.y });
          break;
        case 'bossIntro': {
          // The furnace lights: staggered steam jets vent from the King's flanks and base while a
          // fountain of embers rises from the firebox.
          const jets: [number, number, number, number][] = [
            // angle, x offset, y offset, delay
            [Math.PI, -30, 4, 0], [0, 30, 4, 0], [Math.PI * 0.8, -22, 22, 0.14], [Math.PI * 0.2, 22, 22, 0.14],
            [Math.PI * 1.18, -26, -10, 0.3], [Math.PI * 1.82, 26, -10, 0.3],
          ];
          for (const [a, ox, oy, d] of jets) {
            this.emit('puff', e.x + ox, e.y + oy, 9, [P.steam, '#c9d4d8', '#b4c0c4'], {
              speed: [150, 320], angle: [a - 0.14, a + 0.14], life: [1.0, 1.7], size: [7, 12], grow: 26, drag: 3.2, gravity: -24,
              opacity: 0.4, delay: [d, d + 0.45],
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
            live.x = (live.x + e.x) / 2; live.y = Math.min(live.y, e.y);
          } else {
            this.popups.push({ x: e.x, y: e.y, age: 0, life: 1.1, count, bump: 0 });
            if (this.popups.length > 4) this.popups.shift();
          }
          this.ring(e.x, e.y, 40 + count * 10, 0.3, '#fff3c4', 5);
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
    for (const p of this.popups) { p.age += dt; p.bump += dt; }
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

  draw(ctx: CanvasRenderingContext2D) {
    // Ground debris and smoke (normal blending).
    for (const p of this.particles) {
      if (p.delay > 0 || p.kind !== 'chunk') continue;
      const t = p.age / p.life;
      const alpha = t > 0.75 ? (1 - t) / 0.25 : 1;
      ctx.globalAlpha = alpha * 0.35;
      ctx.fillStyle = '#05090c';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 3, p.size * 0.5, p.size * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(p.x, p.y - p.z);
      ctx.rotate(p.angle);
      const w = p.size, h = Math.max(2.5, p.size * p.aspect);
      ctx.fillStyle = '#0c0706';
      ctx.fillRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
      ctx.fillStyle = p.color;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      const t = p.age / p.life;
      if (p.kind === 'puff') {
        const alpha = Math.min(1, p.age / 0.12) * (1 - t) * p.opacity;
        if (alpha <= 0.01) continue;
        ctx.globalAlpha = alpha;
        const r = p.size;
        ctx.drawImage(softSprite(p.color, false), p.x - r, p.y - r, r * 2, r * 2);
      } else if (p.kind === 'dot') {
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
    // Fireball billows: hard-edged and cooling from white-hot to soot, drawn in passes (rim, body,
    // core) so overlapping puffs merge into one outlined cloud.
    for (let pass = 0; pass < 3; pass++) {
      for (const p of this.particles) {
        if (p.delay > 0 || p.kind !== 'fire') continue;
        const t = p.age / p.life;
        const i = Math.min(FIRE_RAMP.length - 3, Math.floor(t * (FIRE_RAMP.length - 2)));
        const scale = pass === 0 ? 1.08 : pass === 1 ? 0.86 : 0.5;
        if (pass === 2 && t > 0.55) continue;
        ctx.globalAlpha = t > 0.75 ? (1 - t) / 0.25 : 1;
        ctx.fillStyle = FIRE_RAMP[i + 2 - pass];
        ctx.beginPath();
        ctx.arc(p.x - (pass ? p.size * 0.08 * pass : 0), p.y - p.size * 0.12 * pass, p.size * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const r of this.rings) {
      if (r.additive || r.delay > 0) continue;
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
    // Light: sparks, embers, fireballs, shockwaves.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const p of this.particles) {
      if (p.delay > 0) continue;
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
      } else if (p.kind === 'fire') {
        if (t > 0.6) continue;
        const r = p.size * 1.6;
        ctx.globalAlpha = (1 - t / 0.6) * 0.32;
        ctx.drawImage(softSprite('#ff9a40', true), p.x - r, p.y - r, r * 2, r * 2);
      }
    }
    for (const r of this.rings) {
      if (!r.additive || r.delay > 0) continue;
      const t = r.age / r.life;
      const radius = Math.max(0.1, r.radius * (1 - (1 - t) ** 3));
      const fade = (1 - t) ** 2;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = fade * 0.4;
      ctx.lineWidth = r.width * 2.6 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = fade * 0.55;
      ctx.lineWidth = Math.max(1, r.width * 0.6 * (1 - t * 0.7));
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    for (const p of this.popups) this.drawPopup(ctx, p);
    ctx.globalAlpha = 1;
  }

  private drawPopup(ctx: CanvasRenderingContext2D, p: Popup) {
    const t = p.age / p.life;
    const pop = p.bump < 0.14 ? 1.55 - 0.55 * (p.bump / 0.14) + Math.sin(p.bump / 0.14 * Math.PI) * 0.18 : 1;
    const x = Math.max(80, Math.min(640, p.x));
    const y = Math.max(40, p.y - 34 - Math.min(1, p.age / 0.5) * 22 - p.age * 8);
    const n = p.count;
    const size = Math.min(34, 20 + n * 3);
    const fill = n >= 4 ? '#ffffff' : n === 3 ? '#ffe7a0' : '#ffd36b';
    const accent = n >= 4 ? '#ff3a5c' : n === 3 ? '#ff7a2a' : '#ff9a3c';
    ctx.save();
    ctx.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
    ctx.translate(x, y);
    ctx.scale(pop, pop);
    ctx.rotate(-0.06);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = `900 ${size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const label = `CHAIN ×${n}`;
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#1a0805';
    ctx.strokeText(label, 0, 3);
    ctx.fillStyle = accent;
    ctx.fillText(label, 0, 3);
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = fill;
    ctx.fillText(label, 0, 0);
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
