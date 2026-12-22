import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels.ts';
import { play } from './play.ts';

for (const [i, level] of LEVELS.entries()) test(`${i + 1}. ${level.name}: the authored solution clears it`, () => {
  assert.equal(level.solution.length, level.selves, 'solution uses every self');
  const { sim, wonOn } = play(level);
  assert.ok(sim.won, `not cleared; imps left: ${sim.imps.filter(m => m.diedAt === Infinity).length}`);
  assert.equal(wonOn, level.selves, 'cleared on the last self, not before');
});
