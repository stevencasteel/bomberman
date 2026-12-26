/**
 * The original cast and sets: the Boiler King, both kinds of imp, the machine blocks, the crates and the ore
 * bins, moved over stroke for stroke from the first game (classic/src/render). The wrappers at the bottom
 * pose them for a room whose clock can run backwards.
 */
import { C as INKS, T, TAU, clamp, disc as dot, fade, glow, hash, lerp, type Ctx } from '../../../shared/art/ink.ts';
import { letter } from '../../../shared/art/letters.ts';

type Fill = string | CanvasGradient;
const clamp01 = (v: number) => clamp(v);
const rgb = (hex: string) => { const n = parseInt(hex.slice(1, 7), 16); return `${n >> 16},${(n >> 8) & 255},${n & 255}`; };
function box(g: Ctx, x: number, y: number, w: number, h: number, fill: Fill, r: number | number[] = 0) { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }
function disc(g: Ctx, x: number, y: number, r: number, fill: Fill) { g.fillStyle = fill; g.beginPath(); g.arc(x, y, Math.max(0.1, r), 0, TAU); g.fill(); }

const INK = '#0a0d12';

let inkColor = INK;

let inkBoost = 0;

let tintColor: string | null = null;

/** Partial tint: every hex fill shifts this far toward `shiftColor` while the ink stays black. */
let shiftK = 0;

let shiftColor = INK;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function circ(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
}

function ell(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
}

function pts(ctx: Ctx, p: readonly number[]) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.closePath();
}

/** Outline the current path in ink, then fill it (or the active tint). */
function inked(ctx: Ctx, fill: string | CanvasGradient, w = 2) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = w * 2 + inkBoost;
  ctx.stroke();
  ctx.fillStyle = tintColor ?? shifted(fill);
  ctx.fill();
}

function shifted<F extends string | CanvasGradient>(fill: F): F | string {
  return shiftK > 0 && typeof fill === 'string' && fill[0] === '#' ? mix(fill, shiftColor, shiftK) : fill;
}

/** Fill the current path without an outline (details); skipped under a tint so flashes stay solid. */
function flat(ctx: Ctx, fill: string | CanvasGradient) {
  if (tintColor) return;
  ctx.fillStyle = shifted(fill);
  ctx.fill();
}

function strokeInk(ctx: Ctx, color: string, w: number, under = 2) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = w + under * 2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.stroke();
}

const mixCache = new Map<string, number>();

function hexNum(hex: string) {
  let v = mixCache.get(hex);
  if (v === undefined) { v = parseInt(hex.slice(1, 7), 16); mixCache.set(hex, v); }
  return v;
}

function mix(a: string, b: string, t: number): string {
  const x = hexNum(a), y = hexNum(b), k = clamp01(t);
  const r = Math.round(lerp((x >> 16) & 255, (y >> 16) & 255, k));
  const g = Math.round(lerp((x >> 8) & 255, (y >> 8) & 255, k));
  const bl = Math.round(lerp(x & 255, y & 255, k));
  return `rgb(${r},${g},${bl})`;
}

type Sprite = { canvas: HTMLCanvasElement; x0: number; y0: number; w: number; h: number };

const sprites = new Map<string, Sprite>();

const bossSprites = new Map<string, Sprite>();

/** Effective device pixels per world unit for the current transform, quantized to quarter steps. */
function deviceScale(ctx: Ctx, extra = 1) {
  const m = ctx.getTransform();
  return Math.min(4, Math.max(1, Math.ceil(Math.hypot(m.a, m.b) * extra * 4) / 4));
}

function sprite(
  key: string, scale: number, x0: number, y0: number, w: number, h: number, draw: (c: Ctx) => void,
  store = sprites, limit = 220,
): Sprite {
  const k = `${key}@${scale}`;
  let spr = store.get(k);
  if (!spr) {
    if (store.size >= limit) store.clear();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    const c = canvas.getContext('2d')!;
    c.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    const ink = inkColor, tint = tintColor, boost = inkBoost, sk = shiftK;
    inkColor = INK; tintColor = null; inkBoost = 0; shiftK = 0;
    draw(c);
    inkColor = ink; tintColor = tint; inkBoost = boost; shiftK = sk;
    spr = { canvas, x0, y0, w, h };
    store.set(k, spr);
  }
  return spr;
}

/** Draw a sprite with its local origin at (x, y) in the current transform. */
function blit(ctx: Ctx, spr: Sprite, x: number, y: number) {
  ctx.drawImage(spr.canvas, x + spr.x0, y + spr.y0, spr.w, spr.h);
}


// --- The imps ---------------------------------------------------------------------------------

/**
 * Valve-imps are hot magenta-pink (never the red of a blast hatch); piston-imps are acid lime. Both
 * hues belong to no other entity, pickup or decoration.
 */
export const MINION_COLORS = ['#ff4fd0', '#9be34a'] as const;

const MINION_DARK = ['#8a1f6e', '#3f7a1c'] as const;

/** Mouth well and feet, tinted per family so each imp keeps a dark core of its own hue. */
const MINION_SOOT = ['#2a0a22', '#0f1f08'] as const;

const MINION_FEET = ['#2a1026', '#16240d'] as const;

/** Squat round valve-imp blob (origin at the body's bottom center): stubby horns, wide fanged grin. */
function drawValveImpBody(c: Ctx, body: string, dark: string) {
  pts(c, [-8, -22, -14, -31, -3, -25]); inked(c, '#f3d2a2', 1.4);
  pts(c, [8, -22, 14, -31, 3, -25]); inked(c, '#f3d2a2', 1.4);
  rr(c, -1.8, -33, 3.6, 8, 1); inked(c, '#3b4148', 1.3);
  ell(c, 0, -12.5, 18.5, 13.5);
  inked(c, body, 2);
  c.save();
  ell(c, 0, -12.5, 18.5, 13.5);
  c.clip();
  // Thin white highlight edge along the lit top-left rim (the body minus a copy nudged off the light),
  // a soot-dark belly underneath.
  flat(c, '#ffffff');
  ell(c, 2, -11, 18.5, 13.5);
  flat(c, body);
  ell(c, 0, 1, 20, 6);
  flat(c, dark);
  c.restore();
  ell(c, -9, -20, 4.5, 2.2, -0.4);
  flat(c, 'rgba(255,255,255,0.5)');
  // Wide soot grin with fangs.
  rr(c, -10, -5.5, 20, 5, 2.5);
  flat(c, MINION_SOOT[0]);
  for (const fx of [-8, -3, 2]) { pts(c, [fx, -5.5, fx + 2.2, -2.2, fx + 4.4, -5.5]); flat(c, '#ffeccc'); }
  circ(c, 0, -14, 7.4);
  inked(c, '#fff4cf', 1.6);
  pts(c, [-9.5, -23.5, 9.5, -23.5, 7.5, -20.2, 0, -21.6, -7.5, -20.2]);
  inked(c, dark, 1);
}

/**
 * Piston-imp canister bot (origin at the canister's bottom center, where its spring attaches): an
 * upright cylinder with a lid, banded with steel piston rings, twin exhaust stacks straight up.
 */
function drawPistonImpBody(c: Ctx, body: string, dark: string) {
  // Twin exhaust stacks out of the lid.
  for (const side of [-1, 1]) {
    rr(c, side * 6.5 - 2.6, -44, 5.2, 16, 1.5); inked(c, '#4a525c', 1.5);
    rr(c, side * 6.5 - 1.6, -42, 1.4, 12, 0.7); flat(c, '#8d98a2');
    ell(c, side * 6.5, -44.5, 4, 1.8); inked(c, '#6b7480', 1.2);
    ell(c, side * 6.5, -44.5, 2.2, 0.9); flat(c, '#140c10');
  }
  // Cylinder: straight sides, elliptical lid and base.
  const W = 12, TOP = -32, RY = 3.6;
  c.beginPath();
  c.moveTo(-W, TOP);
  c.lineTo(-W, 0);
  c.ellipse(0, 0, W, RY, 0, Math.PI, 0, true);
  c.lineTo(W, TOP);
  c.ellipse(0, TOP, W, RY, 0, 0, Math.PI, true);
  c.closePath();
  inked(c, body, 2.2);
  // Shaded flank, lit edge, then the ring bands round the barrel.
  rr(c, 5, TOP + 1, 6.5, 31, [0, 4, 4, 0]);
  flat(c, `rgba(${rgb(dark)},0.55)`);
  rr(c, -10, TOP + 2, 3, 28, 1.5);
  flat(c, 'rgba(255,255,255,0.4)');
  for (const ry of [-26.5, -4.5]) {
    c.beginPath();
    c.ellipse(0, ry, W + 0.6, RY, 0, 0, Math.PI);
    c.lineTo(-W - 0.6, ry - 2.6);
    c.ellipse(0, ry - 2.6, W + 0.6, RY, 0, Math.PI, 0, true);
    c.closePath();
    inked(c, '#7d8a95', 1.1);
  }
  // Lid: a lit rim round the dark open top.
  ell(c, 0, TOP, W, RY);
  inked(c, mix(body, '#ffffff', 0.35), 1.4);
  ell(c, 0, TOP, W - 3.5, RY - 1.4);
  flat(c, dark);
  // Slot mouth with two fangs.
  rr(c, -4.5, -11.5, 9, 4, 2);
  flat(c, MINION_SOOT[1]);
  pts(c, [-3, -11.5, -1.5, -8.8, 0, -11.5]); flat(c, '#ffeccc');
  pts(c, [0.5, -11.5, 2, -8.8, 3.5, -11.5]); flat(c, '#ffeccc');
  circ(c, 0, -19, 6.2);
  inked(c, '#fff4cf', 1.6);
  pts(c, [-7.5, -26.6, 7.5, -26.6, 6, -24, 0, -25.3, -6, -24]);
  inked(c, dark, 1);
}

/** The piston-imp's coil spring (live: it stretches with each hop), standing on a round foot pad. */
function drawImpSpring(ctx: Ctx, x: number, floor: number, len: number) {
  ell(ctx, x, floor, 7.5, 2.8);
  inked(ctx, MINION_FEET[1], 1.6);
  ctx.beginPath();
  const coils = 4, top = floor - 1 - len;
  ctx.moveTo(x, floor - 1);
  for (let i = 0; i < coils * 2; i++) {
    const y = floor - 1 - (len * (i + 0.5)) / (coils * 2);
    ctx.lineTo(x + (i % 2 ? 5.5 : -5.5), y);
  }
  ctx.lineTo(x, top);
  strokeInk(ctx, '#aab6c0', 2, 1.4);
}

export function drawValveWheel(ctx: Ctx, x: number, y: number, r: number) {
  circ(ctx, x, y, r);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.6;
  ctx.stroke();
  ctx.strokeStyle = '#ffcc66';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3;
    ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.strokeStyle = '#e0a54f';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  circ(ctx, x, y, 1.6);
  ctx.fillStyle = '#ffe2a0';
  ctx.fill();
}


// --- The Boiler King --------------------------------------------------------------------------

const K = {
  copper: '#b46a3e', copperLight: '#e09f6c', copperDark: '#6e3628', copperDeep: '#3c1a1a',
  iron: '#4b5560', ironLight: '#7d8a95', ironDark: '#2c3036', face: '#22262d',
  gold: '#f2b84b', goldLight: '#ffe08a', goldDark: '#a86a1e', ruby: '#e0283a',
} as const;

type BossPose = 'none' | 'charge' | 'forge' | 'kick';

type BossLook = {
  phase: number; t: number; stomp: number; armLift: number; eyes: number; furnace: number; cracks: number;
  vents: number; crown: boolean; lookX: number; dim: number; flash: string | null; flashAlpha: number;
  /** Intro ignition beat 0..1 (peaks as the furnace catches) and the warm backlight it leaves. */
  flare: number; backlight: number;
  /**
   * Attack anticipation: which wind-up pose and how far into it (0..1, quantized for the sprite cache),
   * the attack direction, and the upper body's offset over the planted feet (crouch / lean).
   */
  pose: BossPose; poseK: number; dirX: number; dirY: number; bodyX: number; bodyY: number;
  /** Furnace mouth thrown open (forge) and eyes narrowed to slits (charge), 0..1. */
  jaw: number; squint: number;
};

type Limb = { ax: number; ay: number; fx: number; fy: number; ang: number; s: number };

type Foot = { x: number; lift: number; rot: number; front: boolean };

function lerpAngle(a: number, b: number, k: number) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * k;
}

/** Kicking side for a kick wind-up: the foot nearer the bomb (right foot for vertical kicks). */
const kickSide = (look: BossLook) => (look.dirX !== 0 ? Math.sign(look.dirX) : 1);

/**
 * Limb layout for the current pose (body-local; arms relative to the upper body, feet to the floor).
 * Idle: piston arms hang at the sides. Forge: both fists hoisted high over the crown. Charge: fists
 * cocked back and out, elbows wide, feet spread and turned out. Kick: the kicking foot drawn back and
 * up, its arm swung back, the other arm thrown out for balance.
 */
function bossRig(look: BossLook): { arms: Limb[]; feet: Foot[] } {
  const k = look.poseK, lift = look.armLift, ks = kickSide(look);
  const arms: Limb[] = [], feet: Foot[] = [];
  for (const side of [-1, 1]) {
    // Phase 3: the left arm hangs limp, out past the torn flank (the wound stays in view).
    const limp = look.phase === 3 && side < 0;
    const idle: Limb = limp
      ? { ax: -53, ay: -26 - lift, fx: -61, fy: 12 - lift, ang: Math.PI / 2 + 0.25, s: 1 }
      : { ax: side * 50, ay: -26 - lift, fx: side * 50, fy: 7.5 - lift, ang: Math.PI / 2, s: 1 };
    let to = idle;
    if (look.pose === 'forge') to = { ax: side * 46, ay: -38, fx: side * 66, fy: -86, ang: -Math.PI / 2 + side * 0.4, s: 1.05 };
    else if (look.pose === 'charge') {
      // Pistons retracted, fists cocked back and out past the shoulder spikes (for a sideways charge
      // both fists sweep back behind the lean).
      const back = look.dirX !== 0 ? -look.dirX : side;
      to = look.dirX !== 0 && side === look.dirX
        ? { ax: side * 40, ay: -28, fx: side * 30, fy: -8, ang: Math.PI / 2 + back * 0.9, s: 0.9 }
        : { ax: side * 42, ay: -28, fx: back * 78, fy: -18, ang: back > 0 ? -0.15 : -Math.PI + 0.15, s: 0.95 };
    }
    else if (look.pose === 'kick') {
      // Winding up: the kicking side's arm swings back (up the screen), the other drops forward.
      to = side === ks
        ? { ax: side * 46, ay: -30, fx: side * 74, fy: -52, ang: side > 0 ? -0.9 : -Math.PI + 0.9, s: 0.95 }
        : { ax: side * 50, ay: -24, fx: side * 66, fy: 12, ang: Math.PI / 2 - side * 0.6, s: 1 };
    }
    arms.push({
      ax: lerp(idle.ax, to.ax, k), ay: lerp(idle.ay, to.ay, k), fx: lerp(idle.fx, to.fx, k), fy: lerp(idle.fy, to.fy, k),
      ang: lerpAngle(idle.ang, to.ang, k), s: lerp(1, to.s, k),
    });
    let x = side * 24.5, rot = 0, front = false;
    let fl = (side < 0 ? Math.max(0, look.stomp) : Math.max(0, -look.stomp)) * 5;
    if (look.pose === 'charge') { x += side * 16 * k; rot = side * 0.22 * k; front = k > 0.3; }
    else if (look.pose === 'forge') x += side * 4 * k;
    else if (look.pose === 'kick' && side === ks) { x += side * 30 * k; fl += 20 * k; rot = side * 0.55 * k; front = k > 0.3; }
    feet.push({ x, lift: fl, rot, front });
  }
  return { arms, feet };
}

function drawBossArm(c: Ctx, a: Limb) {
  const dx = a.fx - a.ax, dy = a.fy - a.ay, len = Math.hypot(dx, dy);
  c.save();
  c.translate(a.ax, a.ay);
  c.rotate(Math.atan2(dy, dx) - Math.PI / 2);
  rr(c, -6.5, 0, 13, len, 3); inked(c, K.iron, 2.5);
  rr(c, -2.5, 2, 5, Math.max(2, len - 6), 2); flat(c, '#b9c6cf');
  c.restore();
  c.save();
  c.translate(a.fx, a.fy);
  c.rotate(a.ang - Math.PI / 2);
  c.scale(a.s, a.s);
  rr(c, -13, -9.5, 26, 19, 7); inked(c, K.copperDark, 2.5);
  rr(c, -10, -7.5, 9, 5, 2.5); flat(c, K.copper);
  pts(c, [-12, 5.5, -7, 18.5, -2, 5.5]); inked(c, K.ironDark, 2);
  pts(c, [2, 5.5, 7, 18.5, 12, 5.5]); inked(c, K.ironDark, 2);
  c.restore();
}

function drawBossFoot(c: Ctx, f: Foot) {
  c.save();
  c.translate(f.x, 31.5 - f.lift);
  c.rotate(f.rot);
  rr(c, -17.5, -6.5, 35, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
  rr(c, -14.5, -4.5, 29, 3, 1.5); flat(c, K.ironLight);
  c.restore();
}

let bossLayer: { canvas: HTMLCanvasElement; ctx: Ctx; scale: number } | null = null;

const LAYER = 240;

function bossCanvas(scale: number) {
  const s = Math.min(3, Math.max(1.5, Math.ceil(scale * 2) / 2));
  if (!bossLayer || bossLayer.scale < s) {
    const canvas = bossLayer?.canvas ?? document.createElement('canvas');
    canvas.width = canvas.height = Math.ceil(LAYER * s);
    bossLayer = { canvas, ctx: canvas.getContext('2d')!, scale: s };
  }
  const { ctx, scale: sc } = bossLayer;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, bossLayer.canvas.width, bossLayer.canvas.height);
  ctx.setTransform(sc, 0, 0, sc, (LAYER / 2) * sc, (LAYER / 2) * sc);
  return bossLayer;
}

export function drawCrown(c: Ctx, x: number, y: number, rot: number, dented = false) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  // Dented (phase 3): the right inner point is knocked sideways, the right outer point folded down,
  // the band creased and one jewel lost.
  const tips = dented
    ? [[-34, -18], [-10, -26], [16, -21], [33, -11]] as const
    : [[-34, -18], [-10, -26], [10, -26], [34, -18]] as const;
  pts(c, [-30, 4, ...tips[0], -21, -8, ...tips[1], 0, -12, ...tips[2], dented ? 22 : 21, dented ? -6 : -8, ...tips[3], 30, 4]);
  inked(c, K.gold, 2.5);
  pts(c, [-30, 4, -34, -18, -28, -6, -10, -26, -12, -6]);
  flat(c, K.goldLight);
  if (dented) {
    // Crumpled right side: a shadowed fold down the bent points.
    pts(c, [6, -10, 16, -21, 15, -8]); flat(c, K.goldDark);
    pts(c, [23, -5, 33, -11, 29, 0]); flat(c, K.goldDark);
  }
  if (dented) pts(c, [-32, -4, 10, -4, 15, 0, 20, -4, 32, -4, 32, 6, 20, 6, 15, 2, 10, 6, -32, 6]);
  else rr(c, -32, -4, 64, 10, 3);
  inked(c, K.goldLight, 2);
  rr(c, -31, 1.5, 62, 3.5, 1.5);
  flat(c, K.goldDark);
  if (dented) {
    // The crease in the band.
    c.beginPath(); c.moveTo(10, -4); c.lineTo(15, 1); c.lineTo(20, -4);
    if (!tintColor) { c.strokeStyle = K.goldDark; c.lineWidth = 1.6; c.stroke(); }
  }
  for (const [px, py] of tips) {
    circ(c, px, py, 2.8);
    inked(c, K.goldLight, 1.4);
  }
  circ(c, 0, 1, 4.6);
  inked(c, K.ruby, 1.6);
  circ(c, -1.3, -0.4, 1.4);
  flat(c, '#ffd0c4');
  for (const sx of [-18, 18]) {
    circ(c, sx, 1, 2.6);
    if (dented && sx > 0) inked(c, '#1a0c08', 1.2);
    else inked(c, '#45d8c8', 1.2);
  }
  c.restore();
}

/** Shoulder/gauge/mouth layout shared by the armor, emissive and bloom passes (boss-local units). */
const KB = { shoulderX: 50, shoulderY: -30, eyeY: -35, mouthY: 3 } as const;

/**
 * Phase-3 damage geometry (body-local). The right smokestack is snapped at SNAP: a jagged stub stays
 * on the body venting fire, the capped top hangs bent over to the right. A plate is torn off the left
 * flank (HOLE, cutting into the barrel's outline) exposing the white-hot boiler core.
 */
const SNAP = { x: 38, y: -70, hingeX: 45, bend: 0.95 } as const;

const HOLE = [-50, -15, -44, -11, -38, -16, -33, -8, -35, 0, -32, 8, -34, 16, -31, 25, -38, 29, -43, 25, -49, 29, -53, 18, -57, 9, -52, 0, -56, -8] as const;

const CORE = { x: -44, y: 6, r: 10 } as const;

function drawSnappedStack(c: Ctx) {
  // Bent-over top: the capped section folds out to the right about a torn hinge on the stub's rim.
  c.save();
  c.translate(SNAP.hingeX, SNAP.y - 2);
  c.rotate(SNAP.bend);
  pts(c, [-14, 0, -12, -4, -9, -1, -6, -5, -3, -2, 0, -4, 0, -30, -14, -30]); inked(c, K.iron, 2.5);
  rr(c, -17, -35, 20, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -12, -28, 3, 24, 1.5); flat(c, K.ironLight);
  rr(c, -14, -18, 14, 3, 0); flat(c, K.ironDark);
  c.restore();
  // Jagged stub still riveted to the body; its torn mouth glows (live pass) and vents.
  pts(c, [31, -46, 31, -68, 34, -73, 37, -69, 40, -74, 42, -70, 45, -72, 45, -46]); inked(c, K.iron, 2.5);
  rr(c, 33, -66, 3, 18, 1.5); flat(c, K.ironLight);
  pts(c, [32, -69, 34, -71.5, 37, -68, 40, -72, 42, -69, 44, -70.5, 44, -67, 32, -66]); flat(c, '#1a0c08');
}

/** Torn flank plate (baked): the dark cavity and the plate edges curled back around it. */
function drawFlankWound(c: Ctx) {
  pts(c, HOLE); inked(c, '#1a0a08', 2.4);
  // Plate edges peeled back around the wound (lit copper lips); the outer one bends out past the hull.
  pts(c, [-44, -11, -38, -16, -33, -8, -29, -13, -33, -20, -41, -19]); inked(c, K.copperLight, 1.6);
  pts(c, [-31, 25, -38, 29, -43, 25, -41, 33, -30, 32]); inked(c, K.copper, 1.6);
  pts(c, [-53, 18, -57, 9, -64, 12, -62, 21]); inked(c, K.copperDark, 1.6);
}

/**
 * Glowing seams (live): plates splitting along their joins. Phase 2 splits the visor seam beside a few
 * plate cracks; phase 3 also splits the skirt band, the right flank and the brow.
 */
const SEAMS: readonly (readonly number[])[] = [
  [-27, -28, -7, -21, 7, -21, 31, -28],
  [-24, 20.5, 30, 20.5],
  [34, -13, 33, -2, 35, 6, 34, 17],
  [-20, -52, 26, -52],
];

/** Non-emissive armor, drawn at the origin into the boss layer. */
function drawBossArmor(c: Ctx, look: BossLook) {
  const rig = bossRig(look);
  const bx = look.bodyX, by = look.bodyY;
  // Smoke stacks behind the body.
  c.save();
  c.translate(bx, by);
  rr(c, -45, -90, 13, 44, 2); inked(c, K.iron, 2.5);
  rr(c, -48, -95, 19, 7, 2); inked(c, K.ironLight, 2);
  rr(c, -43, -88, 3, 38, 1.5); flat(c, K.ironLight);
  rr(c, -45, -80, 13, 3, 0); flat(c, K.ironDark);
  if (look.phase === 3) drawSnappedStack(c);
  else {
    rr(c, 31, -100, 14, 54, 2); inked(c, K.iron, 2.5);
    rr(c, 28, -105, 20, 7, 2); inked(c, K.ironLight, 2);
    rr(c, 33, -98, 3, 48, 1.5); flat(c, K.ironLight);
    rr(c, 31, -86, 14, 3, 0); flat(c, K.ironDark);
  }
  c.restore();
  // Legs (hip rides with the body, foot planted or drawn up) and big riveted feet.
  for (const [i, side] of [-1, 1].entries()) {
    const f = rig.feet[i], hx = side * 22.5 + bx, hy = 10 + by, fy = 30 - f.lift;
    pts(c, [hx - 9.5, hy, hx + 9.5, hy, f.x + 9.5, fy, f.x - 9.5, fy]); inked(c, K.iron, 2.5);
    if (!f.front) drawBossFoot(c, f);
  }
  c.save();
  c.translate(bx, by);
  // Piston arms with clamp fists.
  for (const a of rig.arms) drawBossArm(c, a);
  // Boiler barrel.
  const g = c.createLinearGradient(0, -62, 0, 30);
  g.addColorStop(0, K.copperLight);
  g.addColorStop(0.3, K.copper);
  g.addColorStop(0.75, K.copperDark);
  g.addColorStop(1, K.copperDeep);
  rr(c, -44, -62, 88, 92, [30, 30, 20, 20]);
  inked(c, g, 2.5);
  rr(c, -39, -48, 6, 66, 3); flat(c, 'rgba(255,226,190,0.3)');
  rr(c, 28, -52, 12, 76, [0, 18, 16, 0]); flat(c, 'rgba(40,10,10,0.3)');
  // Forehead seam rivets and the riveted skirt band.
  for (let i = 0; i < 7; i++) { circ(c, -27 + i * 9, -51, 1.5); flat(c, K.copperDark); }
  rr(c, -44, 20, 88, 7, 2); inked(c, K.iron, 1.6);
  for (let i = 0; i < 9; i++) { circ(c, -36 + i * 9, 23.5, 1.4); flat(c, K.ironLight); }
  // Angry brow plate (peaked) with eye sockets.
  pts(c, [-32, -47, -7, -47, 0, -54, 7, -47, 32, -47, 32, -27, 7, -20, -7, -20, -32, -27]);
  inked(c, K.face, 2.2);
  pts(c, [-2.5, -47, 0, -51, 2.5, -47, 1.5, -30, -1.5, -30]); flat(c, '#3d434c');
  rr(c, -28, -45, 22, 2.4, 1.2); flat(c, '#3d434c');
  pts(c, [-28, -42, -8, -34, -8, -26, -28, -32]); flat(c, '#0b0809');
  pts(c, [28, -42, 8, -34, 8, -26, 28, -32]); flat(c, '#0b0809');
  // Furnace mouth recess (the jaw drops open for the forge).
  rr(c, -31, -13 - 2 * look.jaw, 62, 31 + 11 * look.jaw, 11);
  inked(c, '#170e10', 2.2);
  // Side vents (phase 3 tears the left one away with its plate).
  for (const side of [-1, 1]) {
    if (look.phase === 3 && side < 0) continue;
    rr(c, side * 39 - 4, -10, 8, 22, 2);
    inked(c, K.ironDark, 1.6);
  }
  if (look.phase === 3) drawFlankWound(c);
  // Shoulders: left is the pressure gauge, right a riveted pauldron with a valve wheel; iron spikes on both.
  const sx = KB.shoulderX, sy = KB.shoulderY;
  for (const side of [-1, 1]) {
    pts(c, [side * (sx + 2), sy - 12, side * (sx + 14), sy - 27, side * (sx + 11), sy - 6]); inked(c, K.ironDark, 2);
    pts(c, [side * (sx + 11), sy - 3, side * (sx + 26), sy - 8, side * (sx + 12), sy + 6]); inked(c, K.ironDark, 2);
    pts(c, [side * (sx + 4), sy - 13, side * (sx + 12), sy - 23, side * (sx + 9), sy - 9]); flat(c, K.ironLight);
  }
  circ(c, -sx, sy, 15.5); inked(c, K.iron, 2.5);
  circ(c, -sx, sy, 12); flat(c, '#f4ead7');
  c.beginPath(); c.arc(-sx, sy, 9, -0.25, 0.8);
  if (!tintColor) { c.strokeStyle = '#d4483a'; c.lineWidth = 3; c.lineCap = 'butt'; c.stroke(); }
  for (let i = 0; i < 5; i++) {
    const a = lerp(-2.6, 0.6, i / 4);
    c.beginPath();
    c.moveTo(-sx + Math.cos(a) * 9.5, sy + Math.sin(a) * 9.5);
    c.lineTo(-sx + Math.cos(a) * 11.5, sy + Math.sin(a) * 11.5);
    if (!tintColor) { c.strokeStyle = '#3a3a3a'; c.lineWidth = 1.2; c.stroke(); }
  }
  circ(c, sx, sy, 15.5); inked(c, K.copper, 2.5);
  circ(c, sx, sy, 15.5);
  c.save(); c.clip();
  rr(c, sx - 16, sy + 3, 32, 14, 0); flat(c, K.copperDark);
  c.restore();
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    circ(c, sx + Math.cos(a) * 11.5, sy + Math.sin(a) * 11.5, 1.4);
    flat(c, K.copperLight);
  }
  if (look.crown) {
    // Charging, the King ducks his head like a bull: the crown sinks and tips toward the lane.
    const duck = look.pose === 'charge' ? look.poseK : 0;
    c.save();
    c.translate(0, -62 + 5 * duck);
    c.scale(1, 1 - 0.14 * duck);
    // Phase 3: the dented crown sits knocked askew.
    if (look.phase === 3) drawCrown(c, -4, 2, -0.22, true);
    else drawCrown(c, 0, 0, 0);
    c.restore();
  }
  c.restore();
}

function drawBossWheel(c: Ctx, look: BossLook) {
  c.save();
  c.translate(KB.shoulderX + look.bodyX, KB.shoulderY - 1 + look.bodyY);
  c.rotate(look.t * (0.6 + look.phase * 0.8));
  drawValveWheel(c, 0, 0, 6.5);
  c.restore();
}

/** Which plate cracks open per phase (indices into CRACKS); phase 3 adds the split seams on top. */
const CRACK_SETS: readonly (readonly number[])[] = [[0, 2, 4], [0, 2, 4], [0, 2, 4, 5]];

const CRACKS: readonly (readonly number[])[] = [
  [-22, -47, -19, -41, -23, -37, -20, -33],
  [-40, -2, -34, 3, -37, 9, -31, 14],
  [24, -24, 29, -18, 27, -13, 33, -9],
  [33, 4, 38, 9, 35, 13],
  [10, -60, 15, -55, 13, -50],
  [-36, -50, -31, -47, -34, -43],
];

/** Pressure needle, eyes, furnace fire, grate, vents and cracks: the parts that glow. */
function drawBossEmissive(c: Ctx, look: BossLook, pressure: number, dying: number) {
  const { t, phase, jaw } = look;
  const sx = KB.shoulderX, sy = KB.shoulderY;
  c.save();
  c.translate(look.bodyX, look.bodyY);
  // Gauge needle (climbs toward red as the King takes damage).
  const angle = lerp(-2.6, 0.6, pressure) + Math.sin(t * (18 + phase * 12)) * 0.05 * phase + dying * Math.sin(t * 60) * 0.5;
  c.beginPath();
  c.moveTo(-sx, sy);
  c.lineTo(-sx + Math.cos(angle) * 10, sy + Math.sin(angle) * 10);
  c.strokeStyle = '#c4322a';
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  c.stroke();
  circ(c, -sx, sy, 2.2); c.fillStyle = K.face; c.fill();
  // Furnace fire.
  const f = look.furnace;
  const my = KB.mouthY;
  // The forge throws the jaw open: the mouth grows downward, the grate swings away and the fire
  // goes white-hot.
  const top = my - 13 - 2 * jaw, h = 26 + 11 * jaw;
  if (f > 0) {
    const flick = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
    c.save();
    rr(c, -28, top, 56, h, 9);
    c.clip();
    c.globalAlpha = clamp01(f);
    const g = c.createLinearGradient(0, top, 0, top + h);
    g.addColorStop(0, mix(phase === 3 ? '#ff3a1a' : '#e2401c', '#ffb347', jaw));
    g.addColorStop(0.45, mix(phase === 1 ? '#ff9a3a' : '#ffb347', '#fff0c0', jaw));
    g.addColorStop(1, mix(phase === 3 ? '#fffbe0' : '#ffe9a0', '#ffffff', jaw));
    c.fillStyle = g;
    c.fillRect(-28, top, 56, h);
    // Licking tongues.
    c.fillStyle = jaw > 0.5 ? '#ffffff' : phase === 3 ? '#fff6d0' : '#ffd36a';
    c.globalAlpha = clamp01(f) * 0.85 * flick;
    const base = top + h + 1;
    for (let i = 0; i < 5; i++) {
      const x0 = -22 + i * 11, th = (9 + 6 * Math.abs(Math.sin(t * (9 + i) + i * 1.7))) * (1 + jaw);
      c.beginPath();
      c.moveTo(x0 - 5, base);
      c.quadraticCurveTo(x0 - 4, base - th * 0.6, x0 + Math.sin(t * 11 + i) * 2, base - th);
      c.quadraticCurveTo(x0 + 4, base - th * 0.6, x0 + 5, base);
      c.fill();
    }
    c.restore();
  }
  // Grate bars (retracting as the jaw opens) and copper fangs over the fire.
  const bar = 30 * (1 - jaw);
  if (bar > 1) for (let i = 0; i < 6; i++) { rr(c, -23 + i * 9, my - 15 - 2 * jaw, 3.4, bar, 1.2); c.fillStyle = '#2a1a1a'; c.fill(); }
  const fang = mix(K.copperLight, '#20120c', look.dim * 0.8);
  for (let i = 0; i < 6; i++) {
    pts(c, [-28 + i * 11.2, top - 3, -22.4 + i * 11.2, top + 8, -16.8 + i * 11.2, top - 3]);
    c.fillStyle = fang; c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  const low = top + h + 2;
  for (let i = 0; i < 5; i++) {
    pts(c, [-22 + i * 11, low, -17 + i * 11, low - 7, -12 + i * 11, low]);
    c.fillStyle = fang; c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke();
  }
  // Eyes (narrowed to hot slits while a charge winds up).
  if (look.eyes > 0) {
    const eye = phase === 1 ? '#ffd98a' : phase === 2 ? '#ffa23a' : '#ff4a3a';
    const core = phase === 3 ? '#fff2d6' : '#fff8e2';
    c.globalAlpha = clamp01(look.eyes);
    const lx = look.lookX, sq = look.squint * 5;
    for (const side of [-1, 1]) {
      pts(c, [side * 27 + lx, -41 + sq, side * 9 + lx, -33.5 + sq * 0.6, side * 9 + lx, -27, side * 27 + lx, -32.5]);
      c.fillStyle = eye; c.fill();
      pts(c, [side * 23 + lx, -37.5 + sq * 0.8, side * 11 + lx, -32 + sq * 0.4, side * 11 + lx, -29.5, side * 23 + lx, -33.5]);
      c.fillStyle = core; c.fill();
    }
    c.globalAlpha = 1;
  }
  // Vents glow hot from phase 2.
  if (look.vents > 0) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        rr(c, side * 39 - 2.5, -7 + i * 6.5, 5, 2.8, 1);
        c.fillStyle = mix('#5a2a1a', '#ffb347', look.vents * (0.75 + 0.25 * Math.sin(t * 10 + i)));
        c.fill();
      }
    }
  }
  // Overpressure: phase 2 cracks a few plates; phase 3 splits the plate seams too.
  if (look.cracks > 0) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const hot = 0.8 + 0.2 * Math.sin(t * 13);
    const cracks = CRACK_SETS[phase - 1], n = cracks.length;
    const lines = [...cracks.map(i => CRACKS[i]), ...SEAMS.slice(0, phase === 3 ? SEAMS.length : 1)];
    for (const [k, p] of lines.entries()) {
      const seam = k >= n;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.strokeStyle = '#1e0804';
      c.lineWidth = seam ? 4.6 : 3.4;
      c.stroke();
      c.strokeStyle = mix('#ff4a12', '#ff9a3a', hot);
      c.lineWidth = seam ? 2.8 : 1.9;
      c.stroke();
      c.strokeStyle = '#ffd59a';
      c.lineWidth = seam ? 1.1 : 0.7;
      c.stroke();
    }
  }
  if (phase === 3) drawBossWounds(c, t);
  c.restore();
}

/** Phase-3 live glow: the bared core behind the torn flank and the snapped stack's burning mouth. */
function drawBossWounds(c: Ctx, t: number) {
  const pulse = 0.88 + 0.12 * Math.sin(t * 11) * Math.sin(t * 4.3);
  c.save();
  pts(c, HOLE);
  c.clip();
  // Hot cavity wall, then the round white-hot core inside its cage.
  const g = c.createRadialGradient(CORE.x, CORE.y, CORE.r * 0.6, CORE.x, CORE.y, CORE.r * 2.8);
  g.addColorStop(0, '#ff7a22');
  g.addColorStop(0.5, '#9a2410');
  g.addColorStop(1, '#2a0a06');
  c.fillStyle = g;
  c.fillRect(CORE.x - 16, CORE.y - 26, 32, 52);
  circ(c, CORE.x, CORE.y, CORE.r + 2);
  c.fillStyle = '#2a0e08'; c.fill();
  circ(c, CORE.x, CORE.y, CORE.r * (0.94 + 0.06 * pulse));
  const core = c.createRadialGradient(CORE.x - 2, CORE.y - 2, 0, CORE.x, CORE.y, CORE.r);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.45, '#fff0b0');
  core.addColorStop(1, '#ffa23a');
  c.fillStyle = core; c.fill();
  // The boiler cage's straps cross in front of the core.
  c.beginPath();
  c.moveTo(CORE.x - 14, CORE.y - 2); c.lineTo(CORE.x + 14, CORE.y - 2);
  c.moveTo(CORE.x - 2, CORE.y - 16); c.lineTo(CORE.x - 2, CORE.y + 16);
  c.strokeStyle = '#2a120c'; c.lineWidth = 2.6; c.stroke();
  c.restore();
  // The stub's torn mouth burns: a hot opening with flame tongues licking out of the break.
  c.fillStyle = '#ff8a2a';
  for (let i = 0; i < 3; i++) {
    const x0 = 34.5 + i * 3.5, h = 6 + 4 * Math.abs(Math.sin(t * (13 + i * 3) + i));
    c.beginPath();
    c.moveTo(x0 - 2.4, -67);
    c.quadraticCurveTo(x0 - 1.5, -67 - h * 0.6, x0 + Math.sin(t * 17 + i) * 1.2, -67 - h);
    c.quadraticCurveTo(x0 + 1.5, -67 - h * 0.6, x0 + 2.4, -67);
    c.fill();
  }
  ell(c, 38, -67.5, 5.6, 1.9);
  c.fillStyle = mix('#ffd27a', '#ffffff', pulse - 0.76);
  c.fill();
}

type PartKind = 'stack' | 'gauge' | 'plate' | 'fist' | 'spike' | 'wheel' | 'pipe' | 'bolt';

export function drawPart(c: Ctx, kind: PartKind) {
  if (kind === 'stack') {
    pts(c, [-7, -15, 7, -15, 7, 11, 4, 15, 1, 9, -2, 16, -5, 10, -7, 13]);
    inked(c, K.iron, 2.2);
    rr(c, -10, -21, 20, 7, 2); inked(c, K.ironLight, 2);
    rr(c, -5, -13, 3, 22, 1.5); flat(c, '#8d9aa4');
    rr(c, -7, -2, 14, 3, 0); flat(c, K.ironDark);
    ell(c, 0, -21, 6, 1.6); flat(c, '#0d0a0b');
  } else if (kind === 'gauge') {
    circ(c, 0, 0, 12.5); inked(c, K.iron, 2.2);
    circ(c, 0, 0, 9.4); flat(c, '#f4ead7');
    c.beginPath(); c.arc(0, 0, 6.8, -0.25, 0.8);
    c.strokeStyle = '#d4483a'; c.lineWidth = 2.4; c.lineCap = 'butt'; c.stroke();
    for (let i = 0; i < 5; i++) {
      const a = lerp(-2.6, 0.6, i / 4);
      c.beginPath(); c.moveTo(Math.cos(a) * 7.6, Math.sin(a) * 7.6); c.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
      c.strokeStyle = '#3a3a3a'; c.lineWidth = 1.1; c.stroke();
    }
    c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(0.5) * 8, Math.sin(0.5) * 8);
    c.strokeStyle = '#c4322a'; c.lineWidth = 2; c.lineCap = 'round'; c.stroke();
    circ(c, 0, 0, 1.8); flat(c, K.face);
    c.beginPath(); c.arc(0, 0, 8, Math.PI * 1.05, Math.PI * 1.4);
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1.3; c.stroke();
  } else if (kind === 'plate') {
    c.beginPath();
    c.moveTo(-15, -6); c.quadraticCurveTo(0, -13, 15, -6);
    c.lineTo(13, 7); c.quadraticCurveTo(0, 1, -13, 7);
    c.closePath();
    inked(c, K.copper, 2);
    c.beginPath(); c.moveTo(-12, -6); c.quadraticCurveTo(0, -11, 12, -6);
    c.strokeStyle = K.copperLight; c.lineWidth = 1.6; c.stroke();
    for (const rx of [-9, 0, 9]) { circ(c, rx, -1 - (rx === 0 ? 2.5 : 0), 1.4); flat(c, K.copperLight); }
    c.beginPath(); c.moveTo(13, 7); c.quadraticCurveTo(0, 1, -13, 7);
    c.strokeStyle = '#2a1410'; c.lineWidth = 2; c.stroke();
  } else if (kind === 'fist') {
    rr(c, -3.5, -18, 7, 10, 2); inked(c, K.iron, 2);
    rr(c, -11, -9, 22, 15, 6); inked(c, K.copperDark, 2.2);
    rr(c, -8, -7, 8, 4, 2); flat(c, K.copper);
    pts(c, [-10, 5, -6, 15, -2, 5]); inked(c, K.ironDark, 1.8);
    pts(c, [2, 5, 6, 15, 10, 5]); inked(c, K.ironDark, 1.8);
  } else if (kind === 'spike') {
    rr(c, -8, 5, 16, 5, 1.5); inked(c, K.iron, 1.8);
    pts(c, [-6.5, 6, 0, -16, 6.5, 6]); inked(c, K.ironDark, 2);
    pts(c, [-2.5, 4, 0, -11, 1.5, 4]); flat(c, '#8d9aa4');
  } else if (kind === 'wheel') {
    circ(c, 0, 0, 13); inked(c, K.copper, 2.2);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      circ(c, Math.cos(a) * 10, Math.sin(a) * 10, 1.3); flat(c, K.copperLight);
    }
    drawValveWheel(c, 0, 0, 6.6);
  } else if (kind === 'pipe') {
    rr(c, -13, -4.5, 26, 9, 2); inked(c, K.iron, 2);
    rr(c, -11, -3, 22, 2.2, 1); flat(c, '#8d9aa4');
    rr(c, -16, -6.5, 4.5, 13, 1.5); inked(c, K.ironLight, 1.6);
    rr(c, 11.5, -6.5, 4.5, 13, 1.5); inked(c, K.ironLight, 1.6);
  } else {
    pts(c, [4.5, 0, 2.25, 3.9, -2.25, 3.9, -4.5, 0, -2.25, -3.9, 2.25, -3.9]);
    inked(c, '#9aa6ae', 1.4);
    circ(c, 0, 0, 1.5); flat(c, '#2c3036');
  }
}


// --- The sets ---------------------------------------------------------------------------------

export type Metal = { pillarTop: string; pillarLight: string; pillarFace: string; pillarDark: string; pillarTrim: string };
export function paintMachine(g: Ctx, x: number, y: number, pal: Metal) {
  const px = x * T, py = y * T;
  const v = hash(x, y, 31);
  // Silhouette outline, face, top.
  box(g, px + 1, py + 1, 46, 47, '#06090c', 8);
  box(g, px + 2, py + 29, 44, 17, pal.pillarFace, [0, 0, 6, 6]);
  box(g, px + 2, py + 42, 44, 4, pal.pillarDark, [0, 0, 6, 6]);
  box(g, px + 2, py + 2, 44, 30, pal.pillarTop, 6);
  box(g, px + 4, py + 3, 40, 3, pal.pillarLight, 2);
  box(g, px + 2, py + 30, 44, 1.5, pal.pillarDark);
  // Recessed inspection panel or gauge on top.
  if (v < 0.28) {
    disc(g, px + 24, py + 17, 9, pal.pillarDark);
    disc(g, px + 24, py + 17, 7.5, '#d9d2bf');
    g.strokeStyle = '#2a3236'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(px + 24, py + 17); g.lineTo(px + 24 + Math.cos(-0.6 - v * 6) * 6, py + 17 + Math.sin(-0.6 - v * 6) * 6); g.stroke();
  } else {
    g.strokeStyle = pal.pillarDark; g.globalAlpha = 0.7; g.lineWidth = 1.5;
    g.strokeRect(px + 10.5, py + 10.5, 27, 14);
    g.globalAlpha = 1;
    box(g, px + 12, py + 12, 24, 2, pal.pillarLight, 1);
  }
  for (const [rx, ry] of [[7, 8], [41, 8], [7, 26], [41, 26]]) {
    disc(g, px + rx, py + ry + 0.8, 2.1, pal.pillarDark);
    disc(g, px + rx, py + ry, 1.7, pal.pillarTrim);
  }
  if (v > 0.72) {
    box(g, px + 9, py + 34, 30, 7, '#14202a', 2);
    box(g, px + 10, py + 35, 28, 5, '#7c6a42', 1.5);
    box(g, px + 10, py + 35, 28, 1.2, '#b09a64');
    for (const rx of [13, 35]) disc(g, px + rx, py + 37.5, 1.1, '#3a3222');
  }
  else for (let n = 0; n < 4; n++) box(g, px + 9 + n * 8, py + 34, 4, 8, pal.pillarDark, 1);
}

/**
 * Stage-2 hard block: a cool cast-iron furnace block. The brightest value in the furnace set (pale
 * blue-grey top, white bevel, light rim) over a deep drop shadow, so it never sinks into the warm
 * dark deck; cast ribs on the cap and a firebox slot glowing in its face (glow added live).
 */
export function paintFurnaceBlock(g: Ctx, x: number, y: number) {
  const px = x * T, py = y * T, v = hash(x, y, 31);
  // Silhouette.
  box(g, px + 1, py + 1, 46, 47, '#040506', 8);
  // Front face: gunmetal falling into shadow, with a firebox slot and riveted corner straps.
  const face = g.createLinearGradient(0, py + 29, 0, py + 46);
  face.addColorStop(0, '#556270');
  face.addColorStop(1, '#262d35');
  box(g, px + 2, py + 29, 44, 17, face, [0, 0, 6, 6]);
  box(g, px + 8, py + 34, 32, 7, '#0a0605', 2.5);
  box(g, px + 10, py + 36, 28, 3, '#5a2e16', 1);
  for (const sx of [3, 41]) {
    box(g, px + sx, py + 30, 4, 15, '#39424c', 1);
    box(g, px + sx, py + 30, 1.2, 15, '#7d8b98');
    disc(g, px + sx + 2, py + 37.5, 1.1, '#aebbc6');
  }
  // Cap: pale cast iron with a vertical falloff.
  const top = g.createLinearGradient(0, py + 2, 0, py + 31);
  top.addColorStop(0, '#9eacb8');
  top.addColorStop(0.55, '#7c8996');
  top.addColorStop(1, '#63707d');
  box(g, px + 2, py + 2, 44, 29, top, 6);
  // Raised cast panel with three ribs (lit from the top-left).
  box(g, px + 8, py + 8, 32, 18, '#525e6b', 3);
  box(g, px + 9, py + 9, 30, 16, '#6c7986', 2.5);
  for (let n = 0; n < 3; n++) {
    const rx = px + 13 + n * 9;
    box(g, rx, py + 10, 5, 14, '#414b57', 2);
    box(g, rx, py + 10, 3.6, 13, '#95a3b0', 1.8);
    box(g, rx + 0.6, py + 10.6, 1.4, 11, '#c9d5df', 0.7);
  }
  if (v < 0.35) {
    // Hairline heat crack across the cap.
    g.strokeStyle = 'rgba(40,46,54,0.8)'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(px + 6, py + 12 + v * 20); g.lineTo(px + 10, py + 16 + v * 10); g.lineTo(px + 8, py + 22); g.stroke();
  }
  // Bright top bevel, light rim, crisp cap/face break.
  box(g, px + 4, py + 3, 40, 2.6, '#e4eef5', 1.4);
  g.strokeStyle = 'rgba(214,228,238,0.7)'; g.lineWidth = 1;
  g.beginPath(); g.roundRect(px + 2.5, py + 2.5, 43, 28, 5.5); g.stroke();
  box(g, px + 2, py + 30, 44, 1.6, '#151a20');
  // Corner rivets.
  for (const [rx, ry] of [[6, 6], [42, 6], [6, 26.5], [42, 26.5]]) {
    disc(g, px + rx, py + ry + 0.8, 2.2, '#2c333b');
    disc(g, px + rx, py + ry, 1.8, '#dfe8ef');
  }
}

export function paintCrate(g: Ctx, px: number, py: number, two: boolean, v: number) {
  if (two) { paintOreBin(g, px, py, v); return; }
  const top = '#b57c4c', topLight = '#dca570', face = '#7d4f34';
  const brace = '#e7c08f', band = '#3d4448', outline = '#0c0706';
  box(g, px + 2, py + 2, 44, 45, outline, 7);
  box(g, px + 3, py + 29, 42, 16, face, [0, 0, 6, 6]);
  box(g, px + 3, py + 3, 42, 29, top, 6);
  box(g, px + 5, py + 4, 38, 3, topLight, 2);
  g.globalAlpha = 0.4;
  box(g, px + 4, py + 12, 40, 1.5, face);
  box(g, px + 4, py + 21, 40, 1.5, face);
  box(g, px + 4, py + 36, 40, 1.2, '#2b1810');
  g.globalAlpha = 1;
  g.strokeStyle = brace; g.lineWidth = 3.5; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(px + 11, py + 9); g.lineTo(px + 37, py + 26);
  g.moveTo(px + 37, py + 9); g.lineTo(px + 11, py + 26);
  g.stroke();
  g.lineCap = 'butt';
  box(g, px + 6, py + 3, 5, 42, band, 1);
  box(g, px + 37, py + 3, 5, 42, band, 1);
  box(g, px + 6, py + 3, 5, 1.5, '#6f777b');
  box(g, px + 37, py + 3, 5, 1.5, '#6f777b');
  disc(g, px + 8.5, py + 37, 1.5, brace);
  disc(g, px + 39.5, py + 37, 1.5, brace);
}

/** Ore lumps heaped in a bin: [x, y, r, tone] in cell space (tone indexes ORE). */
const ORE = ['#4a2c20', '#7c4a2e', '#a4643a', '#c4884e', '#2c2426'] as const;

const ORE_LUMPS: [number, number, number, number][] = [
  [15, 21, 5.2, 1], [24, 22, 5.6, 2], [33, 21, 5.2, 1], [19, 16, 5, 2], [29, 16, 5.2, 3],
  [24, 12, 4.6, 2], [13, 14, 3.6, 4], [35, 14, 3.8, 1], [24, 18, 3.4, 3], [17, 24.5, 3.4, 4], [31, 25, 3.4, 2],
];

/**
 * Stage-2 breakable: an iron-banded timber ore bin heaped with furnace ore. Mid value (warm timber
 * rim, rust-ore heap) between the dark deck and the pale cast-iron blocks, built from planks so it
 * still reads as the thing a bomb can break.
 */
function paintOreBin(g: Ctx, px: number, py: number, v: number) {
  const outline = '#0b0605';
  box(g, px + 1.5, py + 1.5, 45, 46, outline, 6.5);
  // Front face: horizontal planks.
  box(g, px + 3, py + 29, 42, 16, '#8a5634', [0, 0, 5, 5]);
  box(g, px + 3, py + 34.5, 42, 1.3, '#3e2216');
  box(g, px + 3, py + 40, 42, 1.3, '#3e2216');
  box(g, px + 3, py + 29.5, 42, 1.4, '#c08454');
  box(g, px + 3, py + 35.8, 42, 1, '#a8703f');
  // Rim: a thick, pale sun-bleached timber frame round the open top: the bin's brightest value, well
  // above the lit brown deck, with a near-white top bevel, so the bin pops off the floor.
  box(g, px + 3, py + 3, 42, 28, '#d8a674', 5);
  box(g, px + 3, py + 19, 42, 12, '#c4905e', [0, 0, 5, 5]);
  box(g, px + 4, py + 3.6, 40, 3, '#fde8c4', 1.5);
  box(g, px + 3.6, py + 5, 1.8, 22, '#f2d2a4', 1);
  // Plank joints across the rim.
  for (const jx of [15, 33]) { box(g, px + jx, py + 3.5, 1.2, 6, '#9a6a42'); box(g, px + jx, py + 26, 1.2, 4.5, '#9a6a42'); }
  box(g, px + 3, py + 28.5, 42, 1.6, '#5a341f');
  // The well and its heap of ore (kept inside the frame so the pale rim reads all the way round).
  box(g, px + 9.5, py + 9, 29, 18, '#4a2a18', 3.5);
  box(g, px + 10.5, py + 9.5, 27, 17, '#1e120c', 3);
  for (const [lx, ly, r, tone] of ORE_LUMPS) {
    const jx = (hash(Math.round(px), Math.round(py), lx) - 0.5) * 1.4;
    const x = px + 24 + (lx - 24) * 0.78 + jx, y = py + 18.5 + (ly - 18.5) * 0.72, rr = r * 0.8;
    disc(g, x, y + 0.8, rr + 0.6, '#150c08');
    disc(g, x, y, rr, ORE[tone]);
    if (tone !== 4) disc(g, x - rr * 0.3, y - rr * 0.35, rr * 0.42, tone >= 2 ? '#eab478' : '#b07246');
    else disc(g, x - rr * 0.3, y - rr * 0.35, rr * 0.3, '#6a6266');
  }
  // A hot glint or two deep in the heap.
  disc(g, px + 21 + v * 8, py + 19.5, 1.2, '#ffb466');
  // Iron straps down the front face and riveted corner brackets on the rim.
  for (const sx of [4, 39]) {
    box(g, px + sx, py + 29, 5, 16, '#444a53', 1.5);
    box(g, px + sx, py + 29, 1.3, 16, '#a9b4be');
    disc(g, px + sx + 2.5, py + 37, 1.2, '#d6dee6');
  }
  for (const [bx, by] of [[3, 3], [37, 3], [3, 23], [37, 23]]) {
    box(g, px + bx, py + by, 8, 8, '#3f454e', 2);
    box(g, px + bx + 0.6, py + by + 0.6, 6.8, 1.4, '#dfe7ee', 0.7);
    disc(g, px + bx + 4, py + by + 4.4, 1.3, '#d6dee6');
  }
}

// --- Posing them for the rooms ------------------------------------------------------------------

export type ImpPose = { time: number; id: number; asleep: boolean; dir: number; armor: number; flinch: number };
const HATCH = [[0, -2.4], [2.4, 0.4], [0, 2.4], [-2.4, 0.4]];

/** Drawn from between its feet. Sleepers are valve-imps; anything on a beat is a piston-imp. */
export function drawImp(ctx: Ctx, p: ImpPose) {
  const v = p.asleep ? 0 : 1, t = p.time + p.id * 1.7, scale = deviceScale(ctx, 1.1), body = MINION_COLORS[v], dark = MINION_DARK[v];
  ctx.save();
  if (p.flinch > 0) ctx.translate(Math.sin(p.flinch * 40) * p.flinch * 5, 0);
  if (v === 0) {
    const breath = Math.sin(t * 1.9), feet = sprite('imp-foot', scale, -6, -5, 12, 10, c => { rr(c, -4, -3, 8, 6, [2, 2, 3, 3]); inked(c, MINION_FEET[0], 1.6); });
    blit(ctx, feet, -8, -2); blit(ctx, feet, 8, -2);
    ctx.translate(0, -1.5); ctx.scale(1 - breath * 0.018, 1 + breath * 0.04);
    blit(ctx, sprite('imp-valve', scale, -24, -36, 48, 40, c => drawValveImpBody(c, body, dark)), 0, 0);
    // Fast asleep.
    circ(ctx, 0, -14, 7.8); ctx.fillStyle = mix(body, dark, 0.2); ctx.fill(); ell(ctx, -2.5, -18, 3, 1.5, -0.4); ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, -17, 7.4, 0.35, Math.PI - 0.35); ctx.moveTo(-3.6, -9.2); ctx.lineTo(-4.6, -7.4); ctx.moveTo(3.6, -9.2); ctx.lineTo(4.6, -7.4); ctx.stroke();
    if (p.armor > 1) drawHat(ctx, 0, -20.5, 19, p.armor);
    else { ctx.translate(0, -33); ctx.rotate(breath * 0.35); blit(ctx, sprite('valve-wheel', scale, -9, -9, 18, 18, c => drawValveWheel(c, 0, 0, 5.4)), 0, 0); }
  } else {
    const hop = Math.abs(Math.sin(t * 7)), len = 7 + hop * 8, [lx, ly] = HATCH[p.dir] ?? HATCH[2];
    drawImpSpring(ctx, 0, -2, len);
    ctx.translate(0, -3 - len); ctx.scale(1 + (1 - hop) * 0.08, 1 - (1 - hop) * 0.04);
    blit(ctx, sprite('imp-piston', scale, -20, -48, 40, 54, c => drawPistonImpBody(c, body, dark)), 0, 0);
    if (p.dir === 0) { circ(ctx, 0, -19, 6.6); ctx.fillStyle = mix(body, dark, 0.45); ctx.fill(); }
    else { circ(ctx, lx, -19 + ly, 3.3); ctx.fillStyle = '#0c1806'; ctx.fill(); circ(ctx, lx - 1.2, -20.3 + ly, 1.1); ctx.fillStyle = '#ffffff'; ctx.fill(); }
    if (p.armor > 1) drawHat(ctx, 0, -28, 14, p.armor);
    else for (const s of [-1, 1]) for (let k = 0; k < 2; k++) { const u = (t * 1.6 + k * 0.5 + (s > 0 ? 0.25 : 0)) % 1; dot(ctx, s * (6.5 + u * 4), -46 - u * 12, 2 + u * 4, fade('#cbb8c4', (1 - u) * 0.4)); }
  }
  ctx.restore();
  if (p.asleep && p.armor < 2) for (let i = 0; i < 2; i++) {
    const u = (t * 0.32 + i * 0.5) % 1;
    letter(ctx, 'z', 15 + u * 9, -32 - u * 16, { size: 5 + u * 4, color: '#ffa8e8', alpha: Math.sin(u * Math.PI) * 0.9, weight: 1.6 });
  }
}

/** The number says it all: how strong a blast has to be. */
function drawHat(ctx: Ctx, x: number, y: number, w: number, armor: number) {
  ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(x, y, w + 3, 23, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
  box(ctx, x - w - 6, y - 3, w * 2 + 12, 9, INK, 4.5);
  ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, w, 20, 0, Math.PI, TAU); ctx.closePath(); ctx.clip();
  box(ctx, x - 40, y - 40, 80, 50, INKS.iron);
  for (const [dx, dy, rx, ry, tone] of [[8, 4, w, 26, INKS.ironDark], [-2, 2, w - 1, 25, INKS.iron], [-w * 0.5, -12, 4, 5, INKS.ironLight]] as const) { ell(ctx, x + dx, y + dy, rx, ry, 0); ctx.fillStyle = tone; ctx.fill(); }
  ctx.restore();
  box(ctx, x - w - 3.4, y - 0.6, w * 2 + 6.8, 4.4, INKS.ironLight, 2.2);
  for (const k of [-1, 1]) disc(ctx, x + k * (w - 1), y + 1.6, 1.3, INKS.ironDark);
  letter(ctx, String(armor), x, y - 15.5, { size: 13, weight: 3.4, align: 'center', color: INK });
}

export function drawCrate(ctx: Ctx, x: number, y: number, furnace: boolean) {
  const v = hash(Math.round(x), Math.round(y), 77);
  blit(ctx, sprite(furnace ? `ore-${v < 0.5 ? 0 : 1}` : 'crate', deviceScale(ctx), 0, 0, 48, 50, c => (furnace ? paintOreBin(c, 0, 0, v) : paintCrate(c, 0, 0, false, v))), x, y - 2);
}

export type KingPose = { time: number; armor: number; /** 0, 1, 2: how much of him is already broken. */ stage: number; flinch: number; /** 0 on the floor, 1 top of the jump. */ jump: number; /** 0 teeth clenched, 1 wide open. */ gape: number; lookX: number; lookY: number; dying: number };
const SIZE = 1.1, SOLE = 38;

/** His Majesty. Three cells wide, drawn from the middle of his feet. */
export function drawKing(ctx: Ctx, p: KingPose) {
  const t = p.time, phase = Math.min(3, p.stage + 1), lift = Math.round(p.jump * 3) / 3, jaw = Math.round(clamp(p.gape) * 4) / 4;
  const look: BossLook = {
    phase, t, stomp: 0, armLift: 0, eyes: 1, furnace: 1 + 0.6 * p.gape, cracks: phase >= 2 || p.dying > 0 ? 1 : 0, vents: phase === 3 ? 1 : phase === 2 ? 0.7 : 0,
    crown: true, lookX: Math.round(p.lookX * 2), dim: 0, flash: null, flashAlpha: 0, flare: 0, backlight: 0,
    // He throws both fists up to jump, and brings them down with him.
    pose: lift > 0 ? 'forge' : 'none', poseK: lift, dirX: 0, dirY: 1, bodyX: 0, bodyY: -3 * lift, jaw, squint: 0,
  };
  if (p.dying > 0) { const k = Math.floor(t / 0.045) % 3; look.flash = k === 0 ? '#fff4dc' : k === 1 ? '#ff7a1a' : null; look.flashAlpha = (k === 0 ? 0.8 : 0.5) * p.dying; }
  else if (p.flinch > 0.8) { look.flash = '#fff4dc'; look.flashAlpha = (p.flinch - 0.8) * 4; }
  const rattle = phase === 3 ? 1.2 : 0, shake = p.flinch * 6 + p.dying * 5;
  const ox = Math.sin(t * 71) * rattle + Math.sin(t * 57 + p.flinch * 44) * shake, oy = Math.cos(t * 63) * rattle * 0.6;
  const swell = 1 + p.dying * 0.14, breathe = 1 + Math.sin(t * 2.2) * 0.012, scale = deviceScale(ctx, SIZE);
  const armor = sprite(`king-${phase}-${lift}-${jaw}`, scale, -LAYER / 2, -LAYER / 2, LAYER, LAYER, c => {
    drawBossArmor(c, look);
    if (look.vents > 0) {
      // Heat creeping up the lower hull.
      c.globalCompositeOperation = 'source-atop';
      const g = c.createLinearGradient(0, 38, 0, -24); g.addColorStop(0, `rgba(255,70,30,${0.42 * look.vents})`); g.addColorStop(1, 'rgba(255,70,30,0)');
      c.fillStyle = g; c.fillRect(-66, -24, 132, 64); c.globalCompositeOperation = 'source-over';
    }
  }, bossSprites, 18);
  ctx.save();
  ctx.translate(ox, oy - p.jump * 34); ctx.scale(SIZE * swell, SIZE * swell * breathe); ctx.translate(0, -SOLE);
  // Smoke, before him so it never hides his face.
  for (const [sx, sy] of [[-38.5, -96], phase === 3 ? [38, -72] : [38, -106]]) for (let i = 0; i < 4; i++) {
    const u = (t * (0.5 + phase * 0.2) + i / 4 + (sx > 0 ? 0.13 : 0)) % 1;
    dot(ctx, sx + Math.sin(u * 5 + i) * 7, sy - u * 46, 5 + u * 13, fade(INKS.steam, (1 - u) * 0.36));
  }
  if (look.flash) {
    const layer = bossCanvas(scale), c = layer.ctx;
    blit(c, armor, 0, 0); drawBossWheel(c, look); drawBossEmissive(c, look, 1, p.dying);
    c.globalCompositeOperation = 'source-atop'; c.globalAlpha = clamp(look.flashAlpha); c.fillStyle = look.flash; c.fillRect(-LAYER / 2, -LAYER / 2, LAYER, LAYER); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    ctx.drawImage(layer.canvas, -LAYER / 2, -LAYER / 2, LAYER, LAYER);
  } else { blit(ctx, armor, 0, 0); drawBossWheel(ctx, look); drawBossEmissive(ctx, look, phase / 3 - 0.15, 0); }
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const eye = ['#ffc35a', '#ff9a2a', '#ff3a2a'][phase - 1];
  for (const k of [-18, 18]) glow(ctx, k + look.lookX, KB.eyeY + look.bodyY, 22, eye, 0.6);
  glow(ctx, 0, KB.mouthY + look.bodyY, 46 + jaw * 34, jaw > 0 ? '#ffc46a' : '#ff8a2a', 0.36 + jaw * 0.3);
  if (phase === 3) { glow(ctx, CORE.x, CORE.y + look.bodyY, 40, '#ff9a3a', 0.5); glow(ctx, SNAP.x, SNAP.y + look.bodyY, 24, '#ff8a2a', 0.5); }
  ctx.restore();
  // The number to beat, set in his crown where the ruby was.
  ctx.translate(phase === 3 ? -4 : 0, -61 + look.bodyY + (phase === 3 ? 2 : 0)); ctx.rotate(phase === 3 ? -0.22 : 0);
  disc(ctx, 0, 0, 14.5, INK); disc(ctx, 0, 0, 12, jaw > 0.4 ? '#ffe08a' : '#e0283a'); if (jaw <= 0.4) { ell(ctx, -4, -6, 4, 2.2, -0.5); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill(); }
  letter(ctx, String(p.armor), 0, -7, { size: 14, weight: 3.6, align: 'center', color: jaw > 0.4 ? INK : '#fff4dc' });
  ctx.restore();
}
