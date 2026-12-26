/** Small pure functions of time, so everything that flies out can fly back in. */
export const TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
export const backOut = (t: number) => { t = clamp(t) - 1; return 1 + 2.7 * t * t * t + 1.7 * t * t; };
export const hash = (a: number, b = 0, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Thrown up at speed v, bounces twice, stops. Returns height and how much of the journey is spent (for spin and drift). */
export function toss(s: number, v: number, g = 9, bounce = 0.36) {
  if (s <= 0) return { y: 0, go: 0 };
  const T = (2 * v) / g; let left = s, up = v, go = 0, span = T;
  for (let i = 0; i < 3; i++) { if (left < span) return { y: up * left - (g / 2) * left * left, go: go + left * bounce ** i }; left -= span; go += span * bounce ** i; up *= bounce; span *= bounce; }
  return { y: 0, go };
}
