/** Everyone in the building. All drawn from their feet at (0, 0), facing whichever way they last went. */
import { C, TAU, clamp, disc, ease, fade, hash, line, mix, oval, rect, type Ctx } from './ink.ts';

type Skin = { body: string; light: string; dark: string; hot: string; face: string; ink: string; boot: string; handle: string };
const LIVE: Skin = { body: C.copper, light: C.copperLight, dark: C.copperDark, hot: C.hot, face: C.cream, ink: C.ink, boot: '#43273c', handle: '#6b3a35' };
const ECHO: Skin = { body: '#54cdb8', light: '#b9ffea', dark: C.mintDark, hot: '#d6fff0', face: '#e4fff6', ink: C.mintDeep, boot: '#1d6a66', handle: '#1f7a74' };

export type KettlePose = {
  /** 0 up, 1 right, 2 down, 3 left. */
  face: number;
  /** Last sideways facing, so the spout doesn't flicker when walking up or down. */
  side: 1 | -1;
  walk: number; moving: boolean;
  /** 0..1, how close to blowing. */
  pressure: number;
  time: number;
  echo?: boolean; snuffed?: number; happy?: boolean; blink?: boolean;
};

const bodyPath = (ctx: Ctx, g = 0) => {
  ctx.beginPath();
  ctx.moveTo(-13 - g, -3 + g);
  ctx.bezierCurveTo(-21 - g, -8, -19 - g, -27 - g, -8, -28 - g);
  ctx.lineTo(8, -28 - g);
  ctx.bezierCurveTo(19 + g, -27 - g, 21 + g, -8, 13 + g, -3 + g);
  ctx.quadraticCurveTo(0, 0.5 + g, -13 - g, -3 + g);
  ctx.closePath();
};

export function drawLid(ctx: Ctx, echo = false) {
  const s = echo ? ECHO : LIVE;
  ctx.fillStyle = s.ink; ctx.beginPath(); ctx.ellipse(0, 0, 13, 7.5, 0, Math.PI, TAU); ctx.lineTo(13, 3); ctx.lineTo(-13, 3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = s.body; ctx.beginPath(); ctx.ellipse(0, 0, 10.6, 5.2, 0, Math.PI, TAU); ctx.lineTo(10.6, 0.8); ctx.lineTo(-10.6, 0.8); ctx.closePath(); ctx.fill();
  oval(ctx, -3.5, -2.6, 3.4, 1.2, s.light, -0.25);
  disc(ctx, 0, -8.4, 4.6, s.ink); disc(ctx, 0, -8.4, 2.6, s.light);
}

export function drawKettle(ctx: Ctx, p: KettlePose) {
  const s = p.echo ? ECHO : LIVE, side = p.side;
  const heat = p.snuffed ? 0 : p.pressure;
  const fizz = heat > 0.55 ? (heat - 0.55) / 0.45 : 0;
  const jx = fizz * Math.sin(p.time * 71) * 1.7, squash = 1 + fizz * Math.sin(p.time * 34) * 0.05;
  const stride = p.moving ? Math.sin(p.walk * TAU) : 0;
  const bob = p.moving ? Math.abs(Math.cos(p.walk * TAU)) * 2.4 : p.happy ? Math.abs(Math.sin(p.time * 9)) * 9 : Math.sin(p.time * 2.6) * 0.5 + 0.5;

  // Boots first: the shadow is the caller's job because it belongs to the floor.
  for (const k of [-1, 1]) {
    const lift = Math.max(0, stride * k) * 3.4, swing = p.face === 1 || p.face === 3 ? stride * k * 3.2 : 0;
    rect(ctx, k * 6.5 - 6 + swing, -6.5 - lift - (p.happy ? bob : 0), 12, 9, s.ink, 4);
    rect(ctx, k * 6.5 - 4 + swing, -4.7 - lift - (p.happy ? bob : 0), 8, 5, s.boot, 2.5);
  }

  ctx.save();
  ctx.translate(jx, -4 - bob);
  ctx.scale(squash * (1 + fizz * 0.05), 2 - squash);
  ctx.rotate(stride * 0.05);

  // Spout.
  ctx.save(); ctx.scale(side, 1);
  ctx.fillStyle = s.ink; ctx.beginPath(); ctx.moveTo(11, -18); ctx.quadraticCurveTo(19, -17, 20.5, -30); ctx.lineTo(29.5, -28); ctx.quadraticCurveTo(28, -8, 13, -4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = mix(s.dark, s.hot, heat * 0.5); ctx.beginPath(); ctx.moveTo(12, -15); ctx.quadraticCurveTo(21, -14.5, 22.6, -27.4); ctx.lineTo(26.9, -26.4); ctx.quadraticCurveTo(25.5, -10.5, 13, -6.8); ctx.closePath(); ctx.fill();
  oval(ctx, 25, -28.6, 4.6, 2, s.ink, 0.2);
  ctx.restore();

  // Handle, standing up behind the lid.
  ctx.lineCap = 'round';
  ctx.strokeStyle = s.ink; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(0, -26, 12.5, 18, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.strokeStyle = s.handle; ctx.lineWidth = 3.4; ctx.stroke();

  // Lid: starts to rattle well before it goes.
  const hop = fizz * (2 + 5 * fizz) * Math.abs(Math.sin(p.time * (18 + fizz * 14)));
  ctx.save(); ctx.translate(fizz * Math.sin(p.time * 53) * 1.6, -28 - hop); ctx.rotate(fizz * Math.sin(p.time * 41) * 0.16); drawLid(ctx, p.echo); ctx.restore();

  // Belly.
  ctx.fillStyle = s.ink; bodyPath(ctx, 2.8); ctx.fill();
  ctx.save(); bodyPath(ctx); ctx.clip();
  const base = p.snuffed ? '#8d7f8c' : s.body;
  ctx.fillStyle = base; ctx.fillRect(-24, -32, 48, 36);
  ctx.fillStyle = p.snuffed ? '#655a68' : s.dark; ctx.beginPath(); ctx.ellipse(-side * 3, -21, 21, 21, 0, 0, TAU); ctx.rect(-26, -40, 52, 50); ctx.fill('evenodd');
  if (heat > 0.02) {
    // The boil climbs the belly as the eight seconds run out.
    const g = ctx.createLinearGradient(0, 0, 0, -30), top = clamp(heat * 1.1);
    g.addColorStop(0, s.hot); g.addColorStop(clamp(top * 0.75), fade(p.echo ? '#d6fff0' : '#ff4a2e', 0.75)); g.addColorStop(clamp(top), fade(p.echo ? '#d6fff0' : '#ff4a2e', 0)); g.addColorStop(1, fade('#ff4a2e', 0));
    ctx.fillStyle = g; ctx.fillRect(-24, -32, 48, 36);
  }
  ctx.fillStyle = p.snuffed ? '#a99ba8' : s.light; ctx.beginPath(); ctx.ellipse(-side * 9.5, -21, 3, 5.4, side * 0.5, 0, TAU); ctx.fill();
  rect(ctx, -24, -28, 48, 3.2, p.snuffed ? '#a99ba8' : s.light);
  ctx.restore();

  // Face.
  if (p.face !== 0) {
    const lx = p.face === 1 ? 5.5 : p.face === 3 ? -5.5 : 0, ly = -15.5;
    const wide = 1 + fizz * 0.25, shut = p.blink || (p.snuffed ?? 0) > 0;
    for (const k of [-1, 1]) {
      const ex = lx + k * 5.8;
      if (shut || p.happy) { line(ctx, p.happy ? [ex - 3, ly + 1.5, ex, ly - 1.8, ex + 3, ly + 1.5] : [ex - 3, ly, ex + 3, ly], s.ink, 2.4); continue; }
      oval(ctx, ex, ly, 4.4 * wide, 5.6 * wide, s.face);
      disc(ctx, ex + (p.face === 1 ? 1.5 : p.face === 3 ? -1.5 : 0) + jx * 0.4, ly + (p.face === 2 ? 1.2 : 0.4), 2.5 - fizz * 0.7, s.ink);
    }
    if (fizz > 0.25) { oval(ctx, lx, ly + 9.2, 2.6, 1.2 + fizz * 2.2, s.ink); }
    else if (!shut) { ctx.strokeStyle = s.ink; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(lx, ly + 6.2, 2.4, 0.3, Math.PI - 0.3); ctx.stroke(); }
    oval(ctx, lx - 11, ly + 5.5, 2.4, 1.6, fade(p.echo ? '#ffffff' : '#ff5a4a', 0.4)); oval(ctx, lx + 11, ly + 5.5, 2.4, 1.6, fade(p.echo ? '#ffffff' : '#ff5a4a', 0.4));
  } else {
    disc(ctx, 0, -14, 2.2, s.dark); line(ctx, [-7, -9, 7, -9], s.dark, 1.8);
  }
  ctx.restore();

  // Whistle: wisps from the spout, thicker as the pressure climbs.
  if (!p.snuffed && heat > 0.12) for (let i = 0; i < 3; i++) {
    const u = (p.time * (1.1 + heat) + i / 3) % 1;
    disc(ctx, side * (25 + u * (6 + heat * 12)), -36 - bob - u * (12 + heat * 14), (1.5 + u * 5) * (0.5 + heat * 0.8), fade(p.echo ? C.mint : C.steam, (1 - u) * 0.6 * heat));
  }
}

export function drawKeg(ctx: Ctx, time: number, primed: number) {
  const j = primed > 0 ? Math.sin(time * 80) * 2 : 0;
  ctx.save(); ctx.translate(j, 0);
  const barrel = (g: number) => { ctx.beginPath(); ctx.moveTo(-12 - g, 0 + g); ctx.quadraticCurveTo(-19 - g, -16, -12 - g, -32 - g); ctx.lineTo(12 + g, -32 - g); ctx.quadraticCurveTo(19 + g, -16, 12 + g, 0 + g); ctx.closePath(); };
  ctx.fillStyle = C.ink; barrel(2.8); ctx.fill();
  ctx.save(); barrel(0); ctx.clip();
  ctx.fillStyle = primed > 0 ? '#ffb27a' : '#c8413b'; ctx.fillRect(-24, -40, 48, 44);
  rect(ctx, -11, -40, 7, 44, '#ff7a63'); rect(ctx, 8, -40, 16, 44, '#8b2435');
  for (const y of [-27, -8]) { rect(ctx, -24, y, 48, 5.4, C.ink); rect(ctx, -24, y + 1, 48, 3, C.goldDark); }
  ctx.restore();
  oval(ctx, 0, -32.5, 11.4, 3.8, '#5e1a2c');
  disc(ctx, 0, -15, 7.4, C.cream);
  ctx.fillStyle = '#c8413b'; ctx.beginPath(); ctx.moveTo(0, -21.5); ctx.quadraticCurveTo(6.4, -14.5, 3.4, -10.6); ctx.quadraticCurveTo(0, -8.4, -3.4, -10.6); ctx.quadraticCurveTo(-6.2, -14.5, 0, -21.5); ctx.fill();
  ctx.restore();
}

const LATCH = [C.gold, C.mint, C.roseLight];
export const latchTint = (id: number) => LATCH[id % 3];

export function drawPlate(ctx: Ctx, x: number, y: number, id: number, down: boolean) {
  const tint = latchTint(id), d = down ? 3 : 0;
  rect(ctx, x + 5, y + 7, 38, 36, C.ink, 9);
  rect(ctx, x + 8, y + 10, 32, 30, mix(tint, C.ink, 0.62), 7);
  rect(ctx, x + 9, y + 9 + d, 30, 27, down ? tint : mix(tint, C.ink, 0.28), 6);
  // A little boot print: stand here.
  ctx.save(); ctx.translate(x + 24, y + 22 + d); ctx.globalAlpha *= 0.75;
  for (const k of [-1, 1]) { oval(ctx, k * 5, -1.5, 3, 4.6, C.ink); oval(ctx, k * 5, 6, 2.2, 1.9, C.ink); }
  ctx.restore();
}

/** `shut` 1 = closed, 0 = sunk into the floor. `along` true when the wall runs left to right. */
export function drawGate(ctx: Ctx, x: number, y: number, id: number, shut: number, along: boolean) {
  const tint = latchTint(id), n = 4;
  rect(ctx, x + 1, y + 18, 46, 14, C.ink, 5);
  for (let i = 0; i < n; i++) {
    const px = along ? x + 7.5 + i * 11 : x + 7.5 + i * 11, h = 6 + 30 * shut;
    rect(ctx, px - 4.6, y + 30 - h, 9.2, h, C.ink, [4.6, 4.6, 2, 2]);
    rect(ctx, px - 2.4, y + 32 - h, 4.8, h - 4, mix(tint, C.ink, 0.12), [2.4, 2.4, 1, 1]);
    rect(ctx, px - 2.4, y + 32 - h, 1.8, h - 4, '#ffffff77', 1);
  }
  if (shut > 0.5) { rect(ctx, x + 1, y + 6, 46, 9, C.ink, 4.5); rect(ctx, x + 3.4, y + 8, 41.2, 4.6, tint, 2.3); }
}

/** Poses used by the ending and the cover. */
export function cup(ctx: Ctx, time: number, seed = 0) {
  rect(ctx, -9, -13, 18, 14, C.ink, [3, 3, 8, 8]); rect(ctx, -6.6, -10.6, 13.2, 9.4, C.cream, [2, 2, 6, 6]);
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(10, -6.5, 4, -1.4, 1.4); ctx.stroke();
  oval(ctx, 0, -10.8, 6.2, 1.8, '#a5562c');
  for (let i = 0; i < 2; i++) { const u = (time * 0.4 + i * 0.5 + hash(seed)) % 1; disc(ctx, Math.sin(u * 6 + i) * 2.5, -14 - u * 14, 1.5 + u * 2.6, fade(C.steam, (1 - ease(u)) * 0.6)); }
}
