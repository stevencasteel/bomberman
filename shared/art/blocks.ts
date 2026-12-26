/** The machine blocks, crates and ore bins of the first game. */
import { T, type Ctx } from './ink.ts';
import { box, disc } from './brush.ts';

/** Each mode scatters its scenery with its own noise. */
type Noise = (a: number, b?: number, c?: number) => number;

/**
 * Stage-2 hard block: a cool cast-iron furnace block. The brightest value in the furnace set (pale
 * blue-grey top, white bevel, light rim) over a deep drop shadow, so it never sinks into the warm
 * dark deck; cast ribs on the cap and a firebox slot glowing in its face (glow added live).
 */
export function paintFurnaceBlock(g: Ctx, x: number, y: number, noise: Noise) {
  const px = x * T, py = y * T, v = noise(x, y, 31);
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

export function paintCrate(g: Ctx, px: number, py: number) {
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
export function paintOreBin(g: Ctx, px: number, py: number, v: number, noise: Noise) {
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
    const jx = (noise(Math.round(px), Math.round(py), lx) - 0.5) * 1.4;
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
