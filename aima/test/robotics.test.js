import test from 'node:test';
import assert from 'node:assert/strict';
import { MCLmap, monteCarloLocalization, powersOf2 } from '../robotics.js';
import { mulberry32 } from '../learning.js';

const m = new MCLmap([
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0],
  [1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0],
  [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0],
  [0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0],
  [0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0],
  [0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0]]);

// no uncertainty in the motion: rotate by w quarter turns, then move by v (given as for orientation 0)
function PMotionSample([x, y, orient], v, w) {
  orient = (orient + w) % 4;
  for (let k = 0; k < orient; k++) v = [v[1], -v[0]];
  return [x + v[0], y + v[1], orient];
}

function PSensor(x, y) {
  if (x === y) return 0.8;
  return Math.abs(x - y) <= 2 ? 0.05 : 0;
}

test('the range sensors of the map', () => {
  // from (6, 7) facing north: 2 free cells up to row 4, 3 to the obstacle at column 10, 5 down to the border, 8 to the left one
  assert.deepEqual([0, 1, 2, 3].map((j) => m.rayCast(j, [6, 7, 0])), [2, 3, 5, 8]);
  // facing east the sensors turn with the robot
  assert.deepEqual([0, 1, 2, 3].map((j) => m.rayCast(j, [6, 7, 1])), [3, 5, 8, 2]);
  // the columns past the number of rows are inside the map
  assert.equal(m.rayCast(1, [9, 7, 0]), 7);
});

test('MONTE-CARLO-LOCALIZATION concentrates the particles on the robot', () => {
  const rng = mulberry32(1);
  const truth0 = [6, 6, 0], truth1 = [6, 7, 0];
  const read = (s) => [0, 1, 2, 3].map((j) => m.rayCast(j, s));
  let S = monteCarloLocalization({ v: [0, 0], w: 0 }, read(truth0), 1000, PMotionSample, PSensor, m, undefined, rng);
  S = monteCarloLocalization({ v: [0, 1], w: 0 }, read(truth1), 1000, PMotionSample, PSensor, m, S, rng);
  const atTruth = S.filter(([x, y, o]) => x === 6 && y === 7 && o === 0).length;
  assert.ok(atTruth > 700, String(atTruth));
});

test('POWERS-OF-2 yields 1, 2, 4, 8, ...', () => {
  const gen = powersOf2(), first = [];
  for (const p of gen) { if (first.length === 11) break; first.push(p); }
  assert.deepEqual(first, [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]);
});

test('edge cases: a one-cell map and a single particle', () => {
  const tiny = new MCLmap([[0]]);
  assert.deepEqual([0, 1, 2, 3].map((j) => tiny.rayCast(j, [0, 0, 0])), [1, 1, 1, 1]);
  const S = monteCarloLocalization({ v: [0, 0], w: 0 }, [1, 1, 1, 1], 1, PMotionSample, PSensor, tiny, undefined, mulberry32(3));
  assert.deepEqual(S, [[0, 0, S[0][2]]]);
  assert.equal(new MCLmap([[1, 1]]).empty.length, 0);
});
