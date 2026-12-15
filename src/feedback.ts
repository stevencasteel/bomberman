import { PALETTE as P } from './config';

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
export const FX = { particles: 500, voices: 20, shake: 5 } as const;

type Particle = {
  x: number; y: number; vx: number; vy: number; gravity: number; drag: number;
  age: number; life: number; size: number; grow: number; color: string; round: boolean;
};
type Ring = { x: number; y: number; age: number; life: number; radius: number; width: number; color: string };
type Impulse = { age: number; life: number; strength: number };

/** Pickup kinds in 'collect' variant order (see Game.updatePickups). */
const COLLECT_COLORS = [P.pickupBomb, P.pickupFire, P.pickupSpeed, P.pickupHeart, P.pickupRemote];

const SHAKE: Partial<Record<Cue, [number, number]>> = {
  bossDefeat: [5, 0.35], death: [3, 0.24], rivalDefeat: [1.5, 0.16], explode: [1, 0.16],
  bossHit: [1.2, 0.16], rivalHit: [0.6, 0.16], block: [0.4, 0.16], phase: [1.5, 0.2],
};

export class Effects {
  particles: Particle[] = [];
  rings: Ring[] = [];
  impulses: Impulse[] = [];
  time = 0;
  private seed = 77;

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private burst(
    x: number, y: number, count: number, color: string,
    opts: { speed?: [number, number]; life?: [number, number]; size?: [number, number]; gravity?: number;
      drag?: number; grow?: number; round?: boolean; up?: number } = {},
  ) {
    const [s0, s1] = opts.speed ?? [30, 130];
    const [l0, l1] = opts.life ?? [0.2, 0.45];
    const [z0, z1] = opts.size ?? [2, 5];
    for (let i = 0; i < count && this.particles.length < FX.particles; i++) {
      const angle = this.random() * Math.PI * 2, speed = s0 + this.random() * (s1 - s0);
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (opts.up ?? 0),
        gravity: opts.gravity ?? 90,
        drag: opts.drag ?? 0,
        age: 0,
        life: l0 + this.random() * (l1 - l0),
        size: z0 + this.random() * (z1 - z0),
        grow: opts.grow ?? 0,
        color,
        round: opts.round ?? false,
      });
    }
  }

  private ring(x: number, y: number, radius: number, life: number, color: string, width = 2) {
    if (this.rings.length < 32) this.rings.push({ x, y, age: 0, life, radius, width, color });
  }

  accept(events: Feedback[]) {
    for (const e of events) {
      const shake = SHAKE[e.cue];
      if (shake && this.impulses.length < 24) this.impulses.push({ age: 0, life: shake[1], strength: shake[0] });
      switch (e.cue) {
        case 'place':
          this.ring(e.x, e.y, 8, 0.12, P.playerSuit);
          break;
        case 'kick':
          this.burst(e.x, e.y + 10, 4, P.spark, { speed: [30, 70], life: [0.1, 0.18], size: [2, 3], gravity: 0 });
          break;
        case 'explode':
          this.burst(e.x, e.y, 10, P.flameCore, { speed: [60, 170], life: [0.15, 0.35], size: [2, 4] });
          // Smoke lingers and drifts up after the fire is gone.
          this.burst(e.x, e.y, 5, '#5d6a72', {
            speed: [10, 35], life: [0.45, 0.8], size: [6, 10], gravity: -30, drag: 2, grow: 14, round: true,
          });
          this.ring(e.x, e.y, 34, 0.18, P.flameCore, 3);
          break;
        case 'block':
          this.burst(e.x, e.y, 6, '#c99a6b', { speed: [40, 110], life: [0.2, 0.4], size: [2, 4], up: 40, gravity: 260 });
          break;
        case 'collect': {
          const color = COLLECT_COLORS[e.variant ?? 0] ?? P.notice;
          this.burst(e.x, e.y, 12, color, { speed: [40, 120], life: [0.2, 0.4], round: true, gravity: 0, drag: 3 });
          this.ring(e.x, e.y, 26, 0.22, color, 3);
          break;
        }
        case 'reveal':
          this.ring(e.x, e.y, 20, 0.2, '#ffffff', 2);
          break;
        case 'minion':
          this.burst(e.x, e.y, 6, P.minionEye, { speed: [40, 100], life: [0.15, 0.3] });
          break;
        case 'rivalHit':
          this.burst(e.x, e.y, 6, '#ffffff', { speed: [60, 140], life: [0.12, 0.2], size: [2, 3], gravity: 0 });
          break;
        case 'rivalDefeat':
          this.burst(e.x, e.y, 14, P.alert, { speed: [50, 150] });
          this.ring(e.x, e.y, 46, 0.3, P.alert, 3);
          break;
        case 'death':
          this.ring(e.x, e.y, 60, 0.45, P.shield, 3);
          break;
        case 'bossHit':
          this.burst(e.x, e.y - 10, 10, P.bossFurnace, { speed: [60, 160], up: 40, gravity: 220 });
          this.burst(e.x + 25, e.y - 55, 4, P.steam, {
            speed: [10, 30], life: [0.4, 0.7], size: [6, 9], gravity: -40, drag: 2, grow: 12, round: true,
          });
          break;
        case 'phase':
          this.burst(e.x, e.y, 16, P.steam, { speed: [40, 120], life: [0.4, 0.7], size: [5, 9], gravity: -20, drag: 2, grow: 10, round: true });
          this.ring(e.x, e.y, 70, 0.5, P.alert, 3);
          break;
        case 'bossDefeat':
          this.burst(e.x, e.y, 30, P.bossCrown, { speed: [80, 220], life: [0.4, 0.8], size: [3, 6], up: 60, gravity: 200 });
          this.burst(e.x, e.y, 14, P.steam, { speed: [20, 70], life: [0.7, 1.2], size: [8, 14], gravity: -30, drag: 1.5, grow: 18, round: true });
          this.ring(e.x, e.y, 120, 0.6, P.bossEye, 4);
          break;
        case 'clear':
          this.burst(e.x, e.y, 24, P.gold, { speed: [80, 240], life: [0.5, 0.9], round: true, up: 80, gravity: 260 });
          break;
        default:
          break;
      }
    }
  }

  update(dt: number) {
    this.time += dt;
    for (const p of this.particles) {
      p.age += dt;
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
    }
    this.particles = this.particles.filter(p => p.age < p.life);
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter(r => r.age < r.life);
    for (const i of this.impulses) i.age += dt;
    this.impulses = this.impulses.filter(i => i.age < i.life);
  }

  shake() {
    const a = Math.min(FX.shake, this.impulses.reduce((v, i) => v + i.strength * (1 - i.age / i.life), 0));
    return { x: Math.sin(this.time * 109) * a, y: Math.cos(this.time * 137) * a * 0.65 };
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      const t = p.age / p.life;
      ctx.globalAlpha = p.round ? (1 - t) * 0.55 : 1 - t;
      ctx.fillStyle = p.color;
      if (p.round) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
    for (const r of this.rings) {
      const t = r.age / r.life;
      ctx.globalAlpha = (1 - t) * 0.7;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(0.1, r.radius * (0.25 + 0.75 * t)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  reset() {
    this.particles = [];
    this.rings = [];
    this.impulses = [];
    this.time = 0;
    this.seed = 77;
  }
}
