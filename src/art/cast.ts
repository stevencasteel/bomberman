/** Everyone in the building. All drawn from their feet at (0, 0), facing whichever way they last went. */
import { C, TAU, clamp, disc, ease, fade, hash, line, mix, oval, rect, type Ctx } from './ink.ts';
import { letter } from './letters.ts';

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

export type ImpPose = { time: number; id: number; asleep: boolean; dir: number; armor: number; flinch: number; lookX?: number };

export function drawImp(ctx: Ctx, p: ImpPose) {
  const t = p.time + p.id * 1.7, breath = Math.sin(t * (p.asleep ? 1.9 : 9)) * (p.asleep ? 1.2 : 1.1);
  const side = p.dir === 3 ? -1 : p.dir === 1 ? 1 : 0, away = p.dir === 0;
  ctx.save();
  if (p.flinch > 0) { ctx.translate(Math.sin(p.flinch * 40) * p.flinch * 5, 0); }
  if (!p.asleep) for (const k of [-1, 1]) {
    const lift = Math.max(0, Math.sin(t * 9 + (k > 0 ? Math.PI : 0))) * 4;
    rect(ctx, k * 7 - 5, -5 - lift, 10, 7, C.ink, 3.5); rect(ctx, k * 7 - 3, -3.5 - lift, 6, 3.6, C.roseDark, 1.8);
  }
  const h = 24 + breath, w = 17 - breath * 0.5, by = p.asleep ? 0 : -3;
  // Horns.
  if (p.armor < 2) for (const k of [-1, 1]) {
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(k * 5, by - h + 4); ctx.quadraticCurveTo(k * 15, by - h - 2, k * 14, by - h - 12); ctx.quadraticCurveTo(k * 20, by - h, k * 15, by - h + 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.cream; ctx.beginPath(); ctx.moveTo(k * 8, by - h + 4); ctx.quadraticCurveTo(k * 14.5, by - h, k * 14.3, by - h - 7); ctx.quadraticCurveTo(k * 17.5, by - h, k * 13.6, by - h + 6); ctx.closePath(); ctx.fill();
  }
  const blob = (g: number) => { ctx.beginPath(); ctx.moveTo(-w - g, by + g); ctx.bezierCurveTo(-w - 2 - g, by - h * 1.3 - g, w + 2 + g, by - h * 1.3 - g, w + g, by + g); ctx.quadraticCurveTo(0, by + 3 + g, -w - g, by + g); ctx.closePath(); };
  ctx.fillStyle = C.ink; blob(2.8); ctx.fill();
  ctx.save(); blob(0); ctx.clip();
  ctx.fillStyle = C.rose; ctx.fillRect(-30, -50, 60, 60);
  oval(ctx, 0, by + 4, w * 1.1, 9, C.roseDark); oval(ctx, -7, by - h * 0.72, 5, 3.4, C.roseLight, -0.5);
  ctx.restore();
  const ey = by - h * (p.armor > 1 ? 0.34 : 0.48);
  if (p.asleep) {
    for (const k of [-1, 1]) { ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(k * 6.5, ey - 1, 3.4, 0.25, Math.PI - 0.25); ctx.stroke(); }
    oval(ctx, 0, ey + 6.5, 2.2, 1.6 + Math.max(0, breath), C.ink);
  } else if (away) {
    for (const k of [-1, 1]) line(ctx, [k * 3, ey + 2, k * 8, ey + 4], C.roseDark, 2.4);
  } else {
    for (const k of [-1, 1]) { oval(ctx, k * 6 + side * 2, ey, 4.4, 5, C.cream); disc(ctx, k * 6 + side * 3.6, ey + (side ? 0.6 : 2), 2.2, C.ink); line(ctx, [k * 11 + side * 2, ey - 7.5, k * 3 + side * 2, ey - 4], C.ink, 2.4); }
    line(ctx, [-4 + side * 2, ey + 8.5, -1 + side * 2, ey + 6.8, 2 + side * 2, ey + 8.5, 5 + side * 2, ey + 6.8], C.ink, 2);
  }
  if (p.armor > 1) drawHat(ctx, 0, by - h * 0.56, w + 2, p.armor);
  if (p.asleep && p.armor < 2) for (let i = 0; i < 2; i++) {
    const u = (t * 0.32 + i * 0.5) % 1;
    letter(ctx, 'z', 12 + u * 9, by - h - 8 - u * 16, { size: 5 + u * 4, color: C.roseLight, alpha: Math.sin(u * Math.PI) * 0.9, weight: 1.6 });
  }
  ctx.restore();
}

/** The number says it all: how strong a blast has to be. */
function drawHat(ctx: Ctx, x: number, y: number, w: number, armor: number) {
  ctx.fillStyle = C.ink; ctx.beginPath(); ctx.ellipse(x, y, w + 3, 23, 0, Math.PI, TAU); ctx.closePath(); ctx.fill();
  rect(ctx, x - w - 6, y - 3, w * 2 + 12, 9, C.ink, 4.5);
  ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, w, 20, 0, Math.PI, TAU); ctx.closePath(); ctx.clip();
  ctx.fillStyle = C.iron; ctx.fillRect(x - 40, y - 40, 80, 50);
  oval(ctx, x + 8, y + 4, w, 26, C.ironDark); oval(ctx, x - 2, y + 2, w - 1, 25, C.iron); oval(ctx, x - w * 0.5, y - 12, 4, 5, C.ironLight, 0.6);
  ctx.restore();
  rect(ctx, x - w - 3.4, y - 0.6, w * 2 + 6.8, 4.4, C.ironLight, 2.2);
  letter(ctx, String(armor), x, y - 15.5, { size: 13, weight: 3.4, align: 'center', color: C.ink });
}

export function drawCrate(ctx: Ctx, x: number, y: number) {
  rect(ctx, x + 2, y - 4, 44, 50, C.ink, 7);
  rect(ctx, x + 5, y + 30, 38, 13, C.woodDark, [0, 0, 4, 4]);
  rect(ctx, x + 5, y - 1, 38, 31, C.wood, 4);
  rect(ctx, x + 5, y - 1, 38, 4, C.woodLight, [4, 4, 0, 0]);
  line(ctx, [x + 10, y + 5, x + 38, y + 26], C.woodDark, 5.4); line(ctx, [x + 38, y + 5, x + 10, y + 26], C.woodDark, 5.4);
  line(ctx, [x + 10, y + 4, x + 38, y + 25], C.woodLight, 3); line(ctx, [x + 38, y + 4, x + 10, y + 25], C.woodLight, 3);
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

export type KingPose = { time: number; armor: number; stage: number; flinch: number; /** 0 on the floor, 1 top of the jump. */ jump: number; /** 0 teeth clenched, 1 wide open. */ gape: number; lookX: number; lookY: number; dying: number; rage: number };

/** His Majesty. Three cells wide, drawn from the middle of his feet. */
export function drawKing(ctx: Ctx, p: KingPose) {
  const t = p.time, rage = Math.max(p.rage, p.stage / 3);
  ctx.save();
  if (p.flinch > 0) ctx.translate(Math.sin(p.flinch * 44) * p.flinch * 7, 0);
  if (p.dying > 0) ctx.translate(Math.sin(t * 90) * 4 * p.dying, Math.sin(t * 77) * 3 * p.dying);
  const breathe = Math.sin(t * 2.2) * 1.5, land = 1 - p.jump;
  ctx.translate(0, -p.jump * 32);
  // Legs.
  for (const k of [-1, 1]) { rect(ctx, k * 34 - 17, -20, 34, 26, C.ink, 9); rect(ctx, k * 34 - 13, -16, 26, 18, '#4a4460', 6); rect(ctx, k * 34 - 13, -4, 26, 6, '#322d47', [0, 0, 6, 6]); }
  // Stacks.
  for (const [k, tall] of [[-1, 34], [1, 24]] as const) {
    const bent = p.stage >= 2 && k === 1 ? 0.45 : 0;
    ctx.save(); ctx.translate(k * 43, -116); ctx.rotate(bent);
    rect(ctx, -12, -tall - 4, 24, tall + 26, C.ink, 6); rect(ctx, -8.6, -tall, 17.2, tall + 22, '#5d5676'); rect(ctx, -8.6, -tall, 5, tall + 22, '#8c86a6');
    rect(ctx, -15.5, -tall - 10, 31, 12, C.ink, 5); rect(ctx, -12.5, -tall - 7, 25, 6, C.goldDark, 3);
    for (let i = 0; i < 4; i++) { const u = (t * (0.5 + rage * 0.7) + i / 4 + (k > 0 ? 0.13 : 0)) % 1; disc(ctx, Math.sin(u * 5 + i) * 7, -tall - 12 - u * 46, 5 + u * 13, fade(C.steam, (1 - u) * 0.42)); }
    ctx.restore();
  }
  // Boiler.
  const drum = (g: number) => { ctx.beginPath(); ctx.roundRect(-66 - g, -126 + breathe - g, 132 + g * 2, 116 - breathe + g * 2, [54 + g, 54 + g, 26 + g, 26 + g]); };
  ctx.fillStyle = C.ink; drum(4); ctx.fill();
  ctx.save(); drum(0); ctx.clip();
  ctx.fillStyle = '#6b5f84'; ctx.fillRect(-80, -140, 160, 150);
  oval(ctx, 26, -40, 78, 110, '#50466a'); oval(ctx, 0, -56, 70, 96, '#6b5f84'); oval(ctx, -38, -100, 13, 20, '#a79fc2', 0.7);
  rect(ctx, -80, -24, 160, 7, '#3c3452');
  for (let i = -3; i <= 3; i++) disc(ctx, i * 19, -20.5, 2.4, '#a79fc2');
  // Cracks glow brighter every time you get to him.
  const cracks = [[-60, -84, -42, -76, -46, -62, -30, -52], [58, -96, 44, -84, 52, -70, 38, -60, 46, -46], [-14, -124, -8, -112, -20, -104], [20, -20, 28, -32, 18, -40, 30, -50]];
  for (let i = 0; i < Math.ceil((p.stage / 3 + p.dying) * cracks.length); i++) if (cracks[i]) { line(ctx, cracks[i], C.ink, 7); line(ctx, cracks[i], mix('#ff6a2a', '#fff0b0', 0.5 + 0.5 * Math.sin(t * 7 + i)), 3); }
  ctx.restore();
  // Arms: fists rest on the floor, and leave it when he jumps.
  for (const k of [-1, 1]) {
    const fy = -14 + land * 0 - p.jump * 26, fx = k * (76 + p.jump * 6);
    line(ctx, [k * 60, -72, k * 80, -54 - p.jump * 14, fx, fy - 12], C.ink, 17); line(ctx, [k * 60, -72, k * 80, -54 - p.jump * 14, fx, fy - 12], '#7a7296', 9.5);
    disc(ctx, fx, fy, 18, C.ink); disc(ctx, fx, fy, 14.4, '#5d5676'); oval(ctx, fx - 4, fy - 5, 5, 3.6, '#a79fc2', -0.4);
  }
  // Eyes.
  for (const k of [-1, 1]) {
    ctx.save(); ctx.translate(k * 22, -84 + breathe); ctx.scale(k, 1);
    ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(-15, -4); ctx.lineTo(16, -15); ctx.quadraticCurveTo(20, 11, 0, 12); ctx.quadraticCurveTo(-13, 11, -15, -4); ctx.fill();
    ctx.fillStyle = mix('#ffe07a', '#ff5436', rage); ctx.beginPath(); ctx.moveTo(-11, -1.6); ctx.lineTo(12.6, -9.6); ctx.quadraticCurveTo(15, 7.6, 0, 8.4); ctx.quadraticCurveTo(-9.6, 7.6, -11, -1.6); ctx.fill();
    ctx.restore();
    disc(ctx, k * 22 + p.lookX * 4, -84 + breathe + p.lookY * 3 + 1, 3.6, C.ink);
  }
  // Mouth: a clenched grille until he's winded, then a furnace door hanging open.
  const mh = 24 + p.gape * 22, my = -63 + breathe - p.gape * 3, bite = (1 - p.gape * 0.62) * mh * 0.62;
  rect(ctx, -42, my - 4, 84, mh + 8, C.ink, 14);
  rect(ctx, -38, my, 76, mh, p.gape > 0.05 ? mix('#ff7a2a', '#fff3b8', 0.45 + 0.35 * Math.sin(t * 8)) : '#7a3d3a', 10);
  if (p.gape > 0.05) { oval(ctx, 0, my + mh - 6, 22 * p.gape, 9 * p.gape, '#f0407f'); }
  for (let i = 0; i < 6; i++) {
    const gx = -31 + i * 12.4;
    for (const [x0, y0, dir] of [[gx, my - 1, 1], [gx + 6.2, my + mh + 1, -1]] as const) {
      if (dir < 0 && i === 5) continue;
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(x0 - 6.4, y0); ctx.lineTo(x0 + 6.4, y0); ctx.lineTo(x0, y0 + dir * bite); ctx.fill();
      ctx.fillStyle = C.cream; ctx.beginPath(); ctx.moveTo(x0 - 4, y0 + dir); ctx.lineTo(x0 + 4, y0 + dir); ctx.lineTo(x0, y0 + dir * (bite - 4.5)); ctx.fill();
    }
  }
  // Crown, slipping a little further each round.
  ctx.save(); ctx.translate(-4 + p.stage * 5, -122 + breathe - p.jump * 7); ctx.rotate(-0.05 + p.stage * 0.09);
  const crown = [-33, 4, -38, -30, -20, -14, 0, -38, 20, -14, 38, -30, 33, 4];
  const cpath = () => { ctx.beginPath(); for (let i = 0; i < crown.length; i += 2) ctx.lineTo(crown[i], crown[i + 1]); ctx.closePath(); };
  ctx.lineJoin = 'round'; ctx.strokeStyle = C.ink; ctx.lineWidth = 8; cpath(); ctx.stroke(); ctx.fillStyle = C.gold; ctx.fill();
  rect(ctx, -33, -4, 66, 8.5, C.goldDark, 3);
  for (const [x, y] of [[-38, -31], [0, -39], [38, -31]]) { disc(ctx, x, y, 6.4, C.ink); disc(ctx, x, y, 3.8, C.cream); }
  disc(ctx, 0, -10, 6, C.ink); disc(ctx, 0, -10, 3.8, C.rose);
  ctx.restore();
  // The number to beat, riveted to his belly.
  const lit2 = p.gape > 0.4;
  disc(ctx, 0, -9, 19, C.ink); disc(ctx, 0, -9, 15.4, lit2 ? C.gold : '#8f87a8');
  letter(ctx, String(p.armor), 0, -18, { size: 18, weight: 4.4, align: 'center', color: C.ink });
  ctx.restore();
}

/** Poses used by the ending and the cover. */
export function cup(ctx: Ctx, time: number, seed = 0) {
  rect(ctx, -9, -13, 18, 14, C.ink, [3, 3, 8, 8]); rect(ctx, -6.6, -10.6, 13.2, 9.4, C.cream, [2, 2, 6, 6]);
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(10, -6.5, 4, -1.4, 1.4); ctx.stroke();
  oval(ctx, 0, -10.8, 6.2, 1.8, '#a5562c');
  for (let i = 0; i < 2; i++) { const u = (time * 0.4 + i * 0.5 + hash(seed)) % 1; disc(ctx, Math.sin(u * 6 + i) * 2.5, -14 - u * 14, 1.5 + u * 2.6, fade(C.steam, (1 - ease(u)) * 0.6)); }
}
