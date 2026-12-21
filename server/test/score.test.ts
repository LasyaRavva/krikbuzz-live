import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSimulator } from '../src/simulator.js';
import { scoreOf } from '../src/score.js';

test('wide adds a run but not a legal ball', () => {
  const sim = createSimulator(() => 0.01);
  sim.bowl();
  const s = scoreOf(sim.balls, 1);
  assert.equal(s.runs, 1);
  assert.equal(s.overs, '0.0');
});

test('replay returns only later balls, in order', () => {
  const sim = createSimulator();
  for (let i = 0; i < 10; i++) sim.bowl();
  assert.deepEqual(sim.since(7).map((b) => b.seq), [8, 9, 10]);
});
