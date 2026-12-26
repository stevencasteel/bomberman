/**
 * The rooms.
 *
 *   #  wall        .  floor        @  start         :  grating: steam passes, kettles don't
 *   +  crate       k  powder keg   o  imp           2-9  imp in an iron hat, needs a blast that strong
 *   ^>v<  pacing imp               a b  plates      A B  the gates they hold open
 *   p q   pipe mouths, in pairs: steam goes in one and comes out of the other
 *
 * `solution` is one script per self, oldest first: R3 = walk right three cells, w2 = wait two steps,
 * x = blow now, ~ = stand there until the eight seconds are up. tests/levels.test.ts plays them all.
 */
export type Slam = { at: number; rows?: number[]; cols?: number[] };
export type Level = {
  name: string;
  act: 1 | 2 | 3;
  map: string[];
  /** How many of you there are, including the live one. */
  selves: number;
  solution: string[];
  /** One line of teaching, shown while the clock is stopped. Index = number of past selves so far. */
  say?: string[];
  king?: { x: number; y: number; armor: number };
  slams?: Slam[];
};

export const LEVELS: Level[] = [
  {
    name: 'Put the kettle on', act: 1, selves: 1,
    map: [
      '#########',
      '#.......#',
      '#.@...o.#',
      '#.......#',
      '#########',
    ],
    say: ["arrows to walk. X to blow your top."],
    solution: ['R3 x'],
  },
  {
    name: 'Two cups', act: 1, selves: 2,
    map: [
      '#############',
      '#o.........o#',
      '#.....@.....#',
      '#...........#',
      '#############',
    ],
    say: ["two imps, one of you", "that's you, a moment ago. get the other one."],
    solution: ['L4 x', 'R4 x'],
  },
  {
    name: 'After you', act: 1, selves: 2,
    map: [
      '###############',
      '#......########',
      '#......###....#',
      '#..@...+......#',
      '#......###..o.#',
      '#......########',
      '###############',
    ],
    say: ["there's a crate in the way", "stand clear, then go through after yourself"],
    solution: ['R3 x', 'w5 R8 x'],
  },
  {
    name: 'Run into it', act: 1, selves: 2,
    map: [
      '###########',
      '#.....#####',
      '#.@...::o##',
      '#.....#####',
      '###########',
    ],
    say: ["one blast won't reach", "don't run from the blast. run into it."],
    solution: ['R1 w4 x', 'R3 ~'],
  },
  {
    name: 'Hard hat', act: 1, selves: 2,
    map: [
      '#############',
      '###.......###',
      '#.o......2..#',
      '#.....@.....#',
      '#############',
    ],
    say: ["an iron hat needs a chain that long"],
    solution: ['U1 L2 w4 x', 'U1 ~'],
  },
  {
    name: 'Mind the imp', act: 2, selves: 2,
    map: [
      '################',
      '#......####....#',
      '#......####....#',
      '#.@.........<..#',
      '#......####..o.#',
      '#......####....#',
      '################',
    ],
    say: ["the ones with legs will snuff you out"],
    solution: ['U1 R3 w10 x', 'D1 w15 U1 R10 x'],
  },
  {
    name: 'Dominoes', act: 2, selves: 3,
    map: [
      '#############',
      '#o......2####',
      '#..........##',
      '####......3##',
      '####..@...###',
      '#############',
    ],
    say: ["caught by the same blast, you only count once. spread out."],
    solution: ['U3 L3 w6 x', 'U3 L1 ~', 'U2 R1 ~'],
  },
  {
    name: 'Hold the door', act: 2, selves: 2,
    map: [
      '################',
      '#...#####......#',
      '#o..#####......#',
      '#.a......A...o.#',
      '#...#####......#',
      '#.@.#####......#',
      '################',
    ],
    say: ["somebody has to hold the door", "no need to wait about. shift hurries time along."],
    solution: ['U2 ~', 'R1 U2 R9 ~'],
  },
  {
    name: 'Powder room', act: 2, selves: 1,
    map: [
      '##############',
      '#.k..k....####',
      '#..........4.#',
      '####...k..####',
      '####..@...####',
      '##############',
    ],
    say: ["kegs pass it on, one stronger"],
    solution: ['U2 L5 x'],
  },
  {
    name: 'Slow boil', act: 2, selves: 2,
    map: [
      '############',
      '#2..#.o.####',
      '#..a:...####',
      '#...#...####',
      '#.####A#####',
      '#.@.....####',
      '############',
    ],
    say: ["one of you has to wait to be asked"],
    solution: ['L1 U3 R2 ~', 'w2 R4 U3 L1 x'],
  },
  {
    name: 'Rush hour', act: 2, selves: 2,
    map: [
      '###############',
      '#......<......#',
      '#:::::::::::::#',
      '#......@......#',
      '#::::#####::::#',
      '#>...#####...<#',
      '###############',
    ],
    say: ["steam goes through a grating. you don't."],
    solution: ['L4 w4 x', 'R4 w4 x'],
  },
  {
    name: 'Plumbing', act: 2, selves: 2,
    map: [
      '################',
      '#..o.###.......#',
      '#....p#p.......#',
      '#....###..2...##',
      '#....########.##',
      '#.@...........##',
      '################',
    ],
    say: ["in one end, out of the other"],
    solution: ['U3 R2 w20 x', 'R11 U3 L5 ~'],
  },
  {
    name: 'Relay', act: 3, selves: 3,
    map: [
      '################',
      '#...#...:....###',
      '#.a.A..b:...2###',
      '#...#...:....###',
      '#.@.#.#####B####',
      '#...#.......####',
      '################',
    ],
    say: ["everyone gets a job"],
    solution: ['U2 ~', 'R1 U2 R4 ~', 'R1 U2 R2 D3 R6 U3 L2 ~'],
  },
  {
    name: 'Draught', act: 3, selves: 3,
    map: [
      '################',
      '#....###########',
      '#.a..###########',
      '#....#....#...##',
      '#....#....Ak..3#',
      '#.@.......#...##',
      '#....#....######',
      '################',
    ],
    say: ["steam needs the door open too"],
    solution: ['U3 ~', 'R5 U1 w4 x', 'R7 U1 ~'],
  },
  {
    name: 'Party line', act: 3, selves: 3,
    map: [
      '################',
      '#.....p#p......#',
      '#.....##q......#',
      '#.....###......#',
      '###.######.....#',
      '#3....q#######.#',
      '#.....########.#',
      '#.@............#',
      '################',
    ],
    say: ["put yourselves through to each other"],
    solution: ['R1 U6 R2 w16 x', 'R12 U6 L5 ~', 'R3 U2 ~'],
  },
  {
    name: 'Everybody now', act: 3, selves: 4,
    map: [
      '###############',
      '#.............#',
      '#.............#',
      '##4....v....4##',
      '#.............#',
      '#..@..........#',
      '###############',
    ],
    say: ["there is one spot that reaches both"],
    solution: ['L1 w12 x', 'R1 ~', 'R3 ~', 'R3 U2 w6 R1 ~'],
  },
  {
    name: 'His Majesty', act: 3, selves: 3,
    map: [
      '#############',
      '#...........#',
      '#...........#',
      '#...........#',
      '#...........#',
      '#...........#',
      '#.....@.....#',
      '#############',
    ],
    say: ["he only opens his mouth after a stomp"],
    solution: ['R5 w8 x', 'R3 ~', 'R2 U2 ~'],
    king: { x: 5, y: 1, armor: 3 },
    slams: [{ at: 120, cols: [1, 2, 3, 4, 5, 6] }, { at: 300, cols: [6, 7, 8, 9, 10, 11] }],
  },
  {
    name: 'Temper, temper', act: 3, selves: 4,
    map: [
      '#############',
      '#...........#',
      '#...........#',
      '#...........#',
      '#####+#+#####',
      '#...........#',
      '#.....@.....#',
      '#############',
    ],
    say: ["break a way in, then catch him gaping"],
    solution: ['R5 U1 w7 x', 'R5 ~', 'R3 ~', 'R1 ~'],
    king: { x: 5, y: 1, armor: 4 },
    slams: [{ at: 120, cols: [1, 2, 3, 4, 5, 6] }, { at: 300, cols: [6, 7, 8, 9, 10, 11] }],
  },
  {
    name: 'Full steam', act: 3, selves: 5,
    map: [
      '###############',
      '#......k......#',
      '#.............#',
      '#.............#',
      '#.............#',
      '#.............#',
      '#.............#',
      '#......@......#',
      '###############',
    ],
    say: ["he wants six. there are only five of you."],
    solution: ['w12 L4 U1 w13 x', 'w12 L4 U3 ~', 'L2 U5 R1 w5 L2 ~', 'R2 U5 L1 w23 R3 ~', 'R1 U1 w29 R3 ~'],
    king: { x: 6, y: 3, armor: 6 },
    slams: [{ at: 120, cols: [1, 2, 3, 4, 5] }, { at: 300, cols: [9, 10, 11, 12, 13] }],
  },
];
