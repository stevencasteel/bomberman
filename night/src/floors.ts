/**
 * The night shift, floor by floor. # machine  x crate  . deck  v valve-imp  p piston-imp
 * Capitals sit inside a crate: B one more of you, F reach, S speed, H heart, W whistle.
 * The Welder starts top left, the Hood top right, you bottom left; those corners stay clear.
 */
export type Drop = 'bomb' | 'fire' | 'speed' | 'heart' | 'remote';
export type Floor = {
  name: string; goal: string; say?: string;
  /** Who is on shift. 1 the Welder, 2 the Hood. */
  rivals: number[];
  /** Imps still in the vents when the shift starts, and how many may be up at once. */
  reserve: number; crowd: number;
  /** Colour the lamps throw over the deck and machines. */
  lamp: string; glow: string;
  map: string[];
};

export const FLOORS: Floor[] = [
  {
    name: 'RING MAIN', goal: 'CLEAR THE FLOOR', rivals: [], reserve: 6, crowd: 4, lamp: '#8fb7bb', glow: '#1d4a55',
    map: [
      '###############',
      '#.......x.....#',
      '#.##B#.#.#x##.#',
      '#.#..x.p.x..#.#',
      '#.x.###.###.S.#',
      '#...#..v..#...#',
      '#x#.v.x#x.p.#x#',
      '#...#..v..#...#',
      '#.x.###.###.x.#',
      '#.#..x...x..#.#',
      '#.##x#.#.#F##.#',
      '#.....x.......#',
      '###############',
    ],
  },
  {
    name: 'WELDING SHOP', goal: 'PUT THE WELDER OUT', say: 'HIS BOMBS HURT YOU. SO CHAIN THEM', rivals: [1], reserve: 4, crowd: 3, lamp: '#e0b077', glow: '#6b4420',
    map: [
      '###############',
      '#..x.......B..#',
      '#.###.#x#.###.#',
      '#..x..#.#..x..#',
      '#.#.#..p..#.#.#',
      '#x#.##.x.##.#x#',
      '#....H.v.x..p.#',
      '#x#.##.x.##.#x#',
      '#.#.#.....#.#.#',
      '#..x..#v#..S..#',
      '#.###.#x#.###.#',
      '#..F.......x..#',
      '###############',
    ],
  },
  {
    name: 'THE UNDERCROFT', goal: 'UNMASK THE HOOD', say: 'THE HOOD IS QUICK. BE EVERYWHERE', rivals: [2], reserve: 6, crowd: 4, lamp: '#b59be6', glow: '#43307a',
    map: [
      '###############',
      '#..x...#...x..#',
      '#..#.x.#.B.#..#',
      '#x##...x...##x#',
      '#...x..p..x...#',
      '#.x..##.##..x.#',
      '##.H.#.v.#.x.##',
      '#.x..##.##..F.#',
      '#...x..p..x...#',
      '#x##.v.W...##x#',
      '#..#.x.#.x.#..#',
      '#..S...#...x..#',
      '###############',
    ],
  },
  {
    name: 'SHIFT CHANGE', goal: 'BOTH OF THEM', say: 'NOW THERE ARE TWO OF THEM', rivals: [1, 2], reserve: 6, crowd: 3, lamp: '#e59a92', glow: '#5e2a3a',
    map: [
      '###############',
      '#.............#',
      '#.#x##.#.##x#.#',
      '#.#....#....#.#',
      '#.x.x#...#H.x.#',
      '#.#.#..x..#.#.#',
      '#.v.x.p#p.x...#',
      '#.#.#..x..#.#.#',
      '#.B.x#.v.#x.x.#',
      '#.#....#....#.#',
      '#.#x##.#.##F#.#',
      '#.............#',
      '###############',
    ],
  },
];
/** The King keeps his own room. */
export const KING_FLOOR = FLOORS.length + 1;
const DROP: Record<string, Drop> = { B: 'bomb', F: 'fire', S: 'speed', H: 'heart', W: 'remote' };
const cells = (floor: number, want: (ch: string) => boolean) => (FLOORS[floor - 1]?.map ?? []).flatMap((line, row) => [...line].flatMap((ch, col) => (want(ch) ? [{ ch, col, row }] : [])));
export const boardOf = (floor: number) => FLOORS[floor - 1].map.map(line => [...line].map((ch): 'hard' | 'soft' | 'floor' => (ch === '#' ? 'hard' : ch === 'x' || DROP[ch] ? 'soft' : 'floor')));
export const dropsOf = (floor: number) => cells(floor, ch => !!DROP[ch]).map(c => ({ col: c.col, row: c.row, kind: DROP[c.ch], visible: false }));
export const impsOf = (floor: number) => cells(floor, ch => ch === 'v' || ch === 'p');
