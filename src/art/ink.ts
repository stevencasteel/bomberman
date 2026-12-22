/** Palette, small drawing helpers, and seeded noise. Every picture in the game is made from these. */
export type Ctx = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
/** World units per cell. */
export const T = 48;

export const C = {
  ink: '#1b0f1e',
  cream: '#fff0d6',
  copper: '#ea8138', copperLight: '#ffbe78', copperDark: '#a9472a',
  hot: '#ff4a2e',
  mint: '#7df2d0', mintDark: '#2c8f86', mintDeep: '#11403f',
  rose: '#ff4d7d', roseLight: '#ff9db5', roseDark: '#b3245a',
  iron: '#aab4c6', ironLight: '#e6edf5', ironDark: '#5c6580',
  wood: '#c98a52', woodLight: '#eebb82', woodDark: '#85512f',
  gold: '#ffc83d', goldDark: '#c9821d',
  hazard: '#ffd23a',
  steam: '#f3e8f7',
} as const;

export type Act = { sky: string; glow: string; cog: string; floor: string; floorAlt: string; seam: string; top: string; face: string; rim: string; pit: string };
export const ACTS: Record<1 | 2 | 3, Act> = {
  // The scullery: plum and rose, warm and quiet.
  1: { sky: '#1c1026', glow: '#4a2550', cog: '#261633', floor: '#402b4a', floorAlt: '#463050', seam: '#35233f', top: '#7a5479', face: '#553858', rim: '#b98aa8', pit: '#1d1127' },
  // The boilerworks: night blue and verdigris.
  2: { sky: '#0c1626', glow: '#1c4258', cog: '#132236', floor: '#22394f', floorAlt: '#273f56', seam: '#1b2f43', top: '#477089', face: '#2f4e66', rim: '#8fc0c9', pit: '#0b1625' },
  // The furnace: charcoal, lit from below.
  3: { sky: '#190b14', glow: '#6a2222', cog: '#27121b', floor: '#3a2433', floorAlt: '#402838', seam: '#2d1b29', top: '#74454b', face: '#4e2c36', rim: '#e08a5c', pit: '#1a0b13' },
};

/** Chain colours: every link burns hotter. [edge, body, heart] */
const HEAT: [string, string, string][] = [
  ['#e8452f', '#ff9a34', '#fff1c4'],
  ['#ff7a1f', '#ffc933', '#fffbe0'],
  ['#ef3f8f', '#ff9d6b', '#fff6d8'],
  ['#8b4dff', '#ff7fd1', '#fff4fb'],
  ['#2f7dff', '#7fe0ff', '#ffffff'],
  ['#18c9b0', '#c8ffef', '#ffffff'],
];
export const heat = (power: number) => HEAT[Math.min(HEAT.length, Math.max(1, power)) - 1];

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
export const smooth = (t: number) => { const u = clamp(t); return u * u * (3 - 2 * u); };
export const backOut = (t: number) => { const u = clamp(t) - 1; return 1 + 2.7 * u * u * u + 1.7 * u * u; };

/** Stable 0..1 noise from integers, so effects look the same forwards, backwards and on replay. */
export function hash(a: number, b = 0, c = 0): number {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519) ^ Math.imul(c + 1911520717, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function mix(a: string, b: string, t: number): string {
  const p = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16), u = clamp(t);
  const ch = (i: number) => Math.round(lerp(p(a, i), p(b, i), u));
  return `rgb(${ch(1)},${ch(3)},${ch(5)})`;
}
export function fade(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(alpha)})`;
}

export function disc(ctx: Ctx, x: number, y: number, r: number, fill: string) {
  if (r <= 0) return;
  ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
export function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, turn = 0) {
  if (rx <= 0 || ry <= 0) return;
  ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, turn, 0, TAU); ctx.fill();
}
export function rect(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, r: number | number[] = 0) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
}
export function line(ctx: Ctx, pts: number[], stroke: string, width: number) {
  ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

const glows = new Map<string, HTMLCanvasElement>();
/** Soft light. Call with 'lighter' compositing. */
export function glow(ctx: Ctx, x: number, y: number, r: number, hex: string, alpha: number) {
  if (alpha <= 0.004 || r <= 0) return;
  let s = glows.get(hex);
  if (!s) {
    s = document.createElement('canvas'); s.width = s.height = 128;
    const g = s.getContext('2d')!, grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 8; i++) grad.addColorStop(i / 8, fade(hex, (1 - i / 8) ** 2.2));
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    glows.set(hex, s);
  }
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * clamp(alpha);
  ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = a;
}
