/** An alphabet bent out of pipe. Each glyph is a few polylines on a 4 x 6 grid; round joins do the rest. */
import { C, type Ctx } from './ink.ts';

const G: Record<string, string> = {
  A: '06 01 10 30 41 46|04 44', B: '03 33 43 45 36 06 00 30 41 42 33', C: '41 30 10 01 05 16 36 45',
  D: '00 20 42 44 26 06 00', E: '40 00 06 46|03 33', F: '40 00 06|03 33', G: '41 30 10 01 05 16 36 45 43 23',
  H: '00 06|40 46|03 43', I: '00 06', J: '40 45 36 16 05 04', K: '00 06|40 03 46', L: '00 06 46',
  M: '06 00 23 40 46', N: '06 00 46 40', O: '20 10 01 05 16 36 45 41 30 20', P: '06 00 30 41 42 33 03',
  Q: '20 10 01 05 16 36 45 41 30 20|24 46', R: '06 00 30 41 42 33 03|23 46', S: '41 30 10 01 02 13 33 44 45 36 16 05',
  T: '00 40|20 26', U: '00 05 16 36 45 40', V: '00 26 40', W: '00 06 23 46 40', X: '00 46|40 06', Y: '00 23 40|23 26', Z: '00 40 06 46',
  0: '20 10 01 05 16 36 45 41 30 20', 1: '11 20 26', 2: '01 10 30 41 42 06 46', 3: '00 40 22 32 43 45 36 16 05',
  4: '30 04 44|32 36', 5: '40 00 02 32 43 45 36 16 05', 6: '30 10 01 05 16 36 45 44 33 03', 7: '00 40 16', 8: '13 02 01 10 30 41 42 33 13 04 05 16 36 45 44 33',
  9: '43 13 02 01 10 30 41 45 36 16', '×': '02 35|32 05', '.': '16 16', ',': '16 07', '!': '20 24|26 26', '?': '01 10 30 41 42 23 24|26 26',
  "'": '20 11', '-': '13 33', '+': '03 43|21 25', ':': '12 12|15 15', '/': '40 06', '·': '13 13',
  '←': '43 03|21 03 25', '→': '03 43|21 43 25', '↑': '26 20|02 20 42', '↓': '20 26|04 26 44', '(': '30 12 14 36', ')': '10 32 34 16',
  '%': '40 06|00 11|45 36', '*': '21 25|02 44|42 04',
};
const NARROW: Record<string, number> = { I: 0, '.': 1, ',': 1, '!': 1, "'": 1, ':': 1, '·': 1.4, 1: 2, '(': 2, ')': 2 };
/** Glyphs whose ink starts to the right of the grid's left edge. */
const INSET: Record<string, number> = { '!': 2, "'": 1, '.': 1, ',': 0, ':': 1, '·': 1, 1: 1, '(': 1, ')': 1 };
type Glyph = { strokes: number[][]; w: number };
const cache = new Map<string, Glyph>();
function glyph(ch: string): Glyph | null {
  const hit = cache.get(ch);
  if (hit) return hit;
  const src = G[ch];
  if (src === undefined) return null;
  const off = INSET[ch] ?? 0;
  const g = { strokes: src.split('|').map(s => s.split(' ').flatMap(p => [+p[0] - off, +p[1]])), w: NARROW[ch] ?? 4 };
  cache.set(ch, g);
  return g;
}

export type Style = {
  size?: number; weight?: number; color?: string; align?: 'left' | 'center' | 'right';
  /** Dark casing around each stroke, in stroke widths. */
  casing?: number; casingColor?: string; track?: number; alpha?: number;
  /** Per-letter vertical offset. */
  wave?: (i: number) => number;
};

export function measure(text: string, { size = 14, track = 1.7 }: Style = {}): number {
  const u = size / 6;
  let w = 0;
  for (const ch of text.toUpperCase()) w += ch === ' ' ? 3.2 * u : ((glyph(ch)?.w ?? 0) + track) * u;
  return Math.max(0, w - track * u);
}

/** Draw text with its cap-height box starting at y. */
export function letter(ctx: Ctx, text: string, x: number, y: number, style: Style = {}) {
  const { size = 14, weight = size / 6.5, color = C.cream, align = 'left', casing = 0, casingColor = C.ink, track = 1.7, alpha = 1, wave } = style;
  const u = size / 6;
  let cx = align === 'left' ? x : x - measure(text, style) * (align === 'center' ? 0.5 : 1);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  [...text.toUpperCase()].forEach((ch, n) => {
    if (ch === ' ') { cx += 3.2 * u; return; }
    const g = glyph(ch);
    if (!g) return;
    const dy = wave ? wave(n) : 0;
    for (const s of g.strokes) {
      ctx.moveTo(cx + s[0] * u, y + dy + s[1] * u);
      for (let i = 2; i < s.length; i += 2) ctx.lineTo(cx + s[i] * u, y + dy + s[i + 1] * u + (s.length === 4 && s[0] === s[2] && s[1] === s[3] ? 0.01 : 0));
    }
    cx += (g.w + track) * u;
  });
  if (casing) { ctx.strokeStyle = casingColor; ctx.lineWidth = weight * (1 + casing * 2); ctx.stroke(); }
  ctx.strokeStyle = color; ctx.lineWidth = weight; ctx.stroke();
  ctx.restore();
}

/** A keycap with a label, returns its width. */
export function key(ctx: Ctx, label: string, x: number, y: number, lit = false, size = 11): number {
  const w = Math.max(size * 2.1, measure(label, { size }) + size * 1.3), h = size * 2.1;
  ctx.fillStyle = lit ? C.goldDark : '#00000055';
  ctx.beginPath(); ctx.roundRect(x, y + 3, w, h, 6); ctx.fill();
  ctx.fillStyle = lit ? C.gold : '#ffffff22';
  ctx.beginPath(); ctx.roundRect(x, y + (lit ? 2 : 0), w, h, 6); ctx.fill();
  letter(ctx, label, x + w / 2, y + (h - size) / 2 + (lit ? 2 : 0), { size, align: 'center', color: lit ? C.ink : C.cream });
  return w;
}
