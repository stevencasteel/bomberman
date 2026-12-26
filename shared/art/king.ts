/** The Boiler King, part by part, whole or coming to pieces. */
import { TAU, lerp, type Ctx } from './ink.ts';
import { INK, circ, clamp01, ell, flat, inked, mix, pen, pts, rr } from './brush.ts';
import { drawValveWheel } from './imps.ts';

export const K = {
  copper: '#b46a3e', copperLight: '#e09f6c', copperDark: '#6e3628', copperDeep: '#3c1a1a',
  iron: '#4b5560', ironLight: '#7d8a95', ironDark: '#2c3036', face: '#22262d',
  gold: '#f2b84b', goldLight: '#ffe08a', goldDark: '#a86a1e', ruby: '#e0283a',
} as const;

type BossPose = 'none' | 'charge' | 'forge' | 'kick';

export type BossLook = {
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
export const kickSide = (look: BossLook) => (look.dirX !== 0 ? Math.sign(look.dirX) : 1);

/**
 * Limb layout for the current pose (body-local; arms relative to the upper body, feet to the floor).
 * Idle: piston arms hang at the sides. Forge: both fists hoisted high over the crown. Charge: fists
 * cocked back and out, elbows wide, feet spread and turned out. Kick: the kicking foot drawn back and
 * up, its arm swung back, the other arm thrown out for balance.
 */
export function bossRig(look: BossLook): { arms: Limb[]; feet: Foot[] } {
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

export function drawBossFoot(c: Ctx, f: Foot) {
  c.save();
  c.translate(f.x, 31.5 - f.lift);
  c.rotate(f.rot);
  rr(c, -17.5, -6.5, 35, 13, [7, 7, 4, 4]); inked(c, K.ironDark, 2.5);
  rr(c, -14.5, -4.5, 29, 3, 1.5); flat(c, K.ironLight);
  c.restore();
}

let bossLayer: { canvas: HTMLCanvasElement; ctx: Ctx; scale: number } | null = null;

export const LAYER = 240;

export function bossCanvas(scale: number) {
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
    if (!pen.tint) { c.strokeStyle = K.goldDark; c.lineWidth = 1.6; c.stroke(); }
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
export const KB = { shoulderX: 50, shoulderY: -30, eyeY: -35, mouthY: 3 } as const;

/**
 * Phase-3 damage geometry (body-local). The right smokestack is snapped at SNAP: a jagged stub stays
 * on the body venting fire, the capped top hangs bent over to the right. A plate is torn off the left
 * flank (HOLE, cutting into the barrel's outline) exposing the white-hot boiler core.
 */
export const SNAP = { x: 38, y: -70, hingeX: 45, bend: 0.95 } as const;

const HOLE = [-50, -15, -44, -11, -38, -16, -33, -8, -35, 0, -32, 8, -34, 16, -31, 25, -38, 29, -43, 25, -49, 29, -53, 18, -57, 9, -52, 0, -56, -8] as const;

export const CORE = { x: -44, y: 6, r: 10 } as const;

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
export function drawBossArmor(c: Ctx, look: BossLook) {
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
  if (!pen.tint) { c.strokeStyle = '#d4483a'; c.lineWidth = 3; c.lineCap = 'butt'; c.stroke(); }
  for (let i = 0; i < 5; i++) {
    const a = lerp(-2.6, 0.6, i / 4);
    c.beginPath();
    c.moveTo(-sx + Math.cos(a) * 9.5, sy + Math.sin(a) * 9.5);
    c.lineTo(-sx + Math.cos(a) * 11.5, sy + Math.sin(a) * 11.5);
    if (!pen.tint) { c.strokeStyle = '#3a3a3a'; c.lineWidth = 1.2; c.stroke(); }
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

export function drawBossWheel(c: Ctx, look: BossLook) {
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
export function drawBossEmissive(c: Ctx, look: BossLook, pressure: number, dying: number) {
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

// Thrown parts: [kind, launch x offset, launch height, ground velocity x/y, upward velocity, spin, scale].
export type PartKind = 'stack' | 'gauge' | 'plate' | 'fist' | 'spike' | 'wheel' | 'pipe' | 'bolt';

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
