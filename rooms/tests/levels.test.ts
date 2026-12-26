import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels.ts';
import { play } from './play.ts';
import { solve } from './solve.ts';

for (const [i, level] of LEVELS.entries()) test(`${i + 1}. ${level.name}: the authored solution clears it`, () => {
  assert.equal(level.solution.length, level.selves, 'solution uses every self');
  const { sim, wonOn } = play(level);
  assert.ok(sim.won, `not cleared; imps left: ${sim.imps.filter(m => m.diedAt === Infinity).length}`);
  assert.equal(wonOn, level.selves, 'cleared on the last self, not before');
});

// A blast can't be stronger than the number of things in its chain, so hats already rule out small crews in most rooms.
// These are the rooms where a clever smaller crew is at least conceivable.
for (const [i, level] of LEVELS.entries()) if (level.selves === 2) test(`${i + 1}. ${level.name}: one self is not enough`, () => {
  assert.deepEqual(solve(level, 1, 2), []);
});

test('a rewound timeline is exact: the same takes give the same loop', () => {
  for (const level of LEVELS) {
    const a = play(level).sim, b = play(level).sim;
    assert.deepEqual(a.blasts, b.blasts, level.name);
    assert.equal(a.wonAt, b.wonAt, level.name);
  }
});

test('selves caught by the same blast are the same link', () => {
  const room = { ...LEVELS[0], selves: 3, map: ['###########', '#..@......#', '#........9#', '###########'] };
  const { sim } = play(room, ['R1 w4 x', 'R2 ~', 'R2 ~']);
  assert.deepEqual(sim.blasts.map(b => b.power), [1, 2, 2]);
});
