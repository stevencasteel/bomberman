/** Cached layers. */
import type { Game } from '../game.ts';
import { ARENA_H, ARENA_W, makeCanvas, type Ctx } from './draw.ts';
import { deviceScale } from './memory.ts';

type Layer = { key: string; canvas: HTMLCanvasElement | null };
export const staticLayer: Layer = { key: '', canvas: null };
export const crateLayer: Layer = { key: '', canvas: null };
export const moltenLayer: Layer = { key: '', canvas: null };

export function cached(layer: Layer, key: string, paint: (g: Ctx) => void): HTMLCanvasElement {
  const fullKey = `${key}@${deviceScale.toFixed(3)}`;
  if (layer.key !== fullKey || !layer.canvas) {
    const w = Math.ceil(ARENA_W * deviceScale), h = Math.ceil(ARENA_H * deviceScale);
    const c = layer.canvas && layer.canvas.width === w && layer.canvas.height === h ? layer.canvas : makeCanvas(w, h);
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(deviceScale, 0, 0, deviceScale, 0, 0);
    paint(g);
    layer.canvas = c;
    layer.key = fullKey;
  }
  return layer.canvas;
}

export const boardKey = (game: Game, kinds: string) => {
  let s = `${game.floor}:`;
  for (const row of game.board) for (const t of row) s += kinds.includes(t[0]) ? t[0] : '.';
  return s;
};
