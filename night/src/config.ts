export const CONFIG = {
  size: 720,
  tile: 48,
  columns: 15,
  rows: 13,
  hud: 48,
  step: 1 / 60,
  maxTicks: 5,
  speed: 165,
  radius: 13,
  cornerTolerance: 30,
  centerSpeed: 180,
  dprCap: 2,
  kickSpeed: 360,
  bombFuse: 2.35,
  chainDelay: 0.055,
  /** A flame-triggered bomb continues its chain combo if the previous link blew this recently. */
  comboWindow: 0.3,
  flameLife: 0.43,
  lethalLife: 0.34,
  respawnDelay: 0.78,
  protection: 1.25,
  seed: 1994,
} as const;

/** Presentation beats shared by gameplay (game.ts/boss.ts) and rendering. Seconds. */
export const STAGING = {
  /** Boss stage opening: letterbox, push-in and title card while the King holds fire. Measured on stage age. */
  bossIntro: 1.6,
  /** Boss death sequence after the final hit (staggered bursts, final shockwave). Measured on clearAge. */
  bossDeath: 1.2,
  /** When the victory panel starts sliding in, measured on clearAge. */
  victoryBanner: 1.0,
  /** Total stage-2 clear hold before the fresh run starts, measured on clearAge. */
  victoryHold: 4.2,
} as const;

/** The loop pedal. All in 60 Hz ticks; a beat is a quarter note at 120 BPM. */
export const LOOP = {
  beat: 30,
  /** You can't blow again until this much steam has built up. */
  minTake: 72,
  /** Build this much and your bang reaches one step further, and again. */
  boil: [168, 300],
  /** Eight seconds, and then you go whether you like it or not. */
  maxTake: 480,
  /** A past self takes this long to condense at the start of its take. */
  reform: 45,
  /** Beat between being caught by steam and going off. */
  link: 5,
  /** Steam spreads one cell per this many ticks, and scalds for `linger` more. */
  wave: 2, linger: 10,
  /** Past selves you can keep going, before pickups. */
  selves: 3, selvesCap: 6,
  /** Whistle: everybody at once. */
  whistle: 480,
  /** What a hit is worth to a rival or the King, by link number. One of you is an insult; three of you is an argument. */
  hurt: { rival: [0, 0.25, 0.5, 1, 1.5, 2], king: [0, 0.25, 0.5, 1, 2, 3] },
  hatch: 0.8,
} as const;

export const DIRECTIONS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
export type Direction = keyof typeof DIRECTIONS;

export const BINDINGS = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  mute: 'KeyM',
  detonate: 'KeyC',
  bomb: 'KeyX',
  restart: 'KeyR',
  hint: 'KeyH',
  rooms: 'Escape',
} as const;
export type Action = keyof typeof BINDINGS;
export const LABELS: Record<Action, string> = {
  up: '↑', down: '↓', left: '←', right: '→', mute: 'M', detonate: 'C', bomb: 'X', restart: 'R', hint: 'H', rooms: 'ESC',
};

/** Per-stage colours the renderer and HUD share; the scenery keeps its own in render/arena.ts. */
export type Theme = { hardTopLight: string; crateTopLight: string; accent: string; title: string; subtitle: string };
export const THEMES: Record<1 | 2, Theme> = {
  1: { hardTopLight: '#8fabb1', crateTopLight: '#d6a06f', accent: '#4f7681', title: '#eef5ef', subtitle: '#a9bfc3' },
  2: { hardTopLight: '#9c7a72', crateTopLight: '#d98b5e', accent: '#b8552f', title: '#fff0e2', subtitle: '#ffad78' },
};

export const PALETTE = {
  void: '#0b1218',
  shadow: '#05101699',

  playerSuit: '#27b8b8',
  shield: '#8de5cf',

  rivalA: '#ffc16f',
  rivalB: '#c39bff',

  fuseCord: '#ffbc69',
  spark: '#fff6c2',
  remote: '#9ef0c4',

  flameCore: '#fff1ad',

  bossShell: '#a36b4b',
  bossShellDark: '#643e3b',
  bossShellLight: '#c99365',
  bossIron: '#536067',
  bossIronLight: '#8b9aa0',
  bossFurnace: '#ff9a48',
  bossCrown: '#e0a54f',
  bossCrownLight: '#ffd27d',
  gaugeFace: '#f4ead7',
  gaugeNeedle: '#c4322a',
  steam: '#dfe9ec',

  pickupBomb: '#91d6ff',
  pickupFire: '#ffab69',
  pickupSpeed: '#e7e684',
  pickupHeart: '#ff8b9d',
  pickupRemote: '#9ef0c4',

  notice: '#9ef0c4',
  alert: '#ffb76e',
  gold: '#ffd27d',
} as const;

/** Bomb owner id -> trim color (0 player, 1-2 rivals, 3 boss). */
export const OWNER_COLORS = [PALETTE.playerSuit, PALETTE.rivalA, PALETTE.rivalB, PALETTE.bossFurnace] as const;
