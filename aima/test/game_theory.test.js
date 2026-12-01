import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dominates, dominantStrategy, transpose, iteratedDominance, pureNashEquilibria, solveZeroSumGame,
  shapleyValue, isInCore, pluralityWinner, bordaWinner, condorcetWinner, vickreyAuction, contractNet,
  alternatingOffersBargaining,
} from '../game_theory.js';

// Prisoner's dilemma as utilities; rows/cols: 0 = testify, 1 = refuse
const ALI = [[-5, 0], [-10, -1]];
const BO = [[-5, -10], [0, -1]];
const PENNIES = [[1, -1], [-1, 1]];

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const closeAll = (xs, ys, tol = 1e-9) => { assert.equal(xs.length, ys.length); xs.forEach((x, i) => close(x, ys[i], tol)); };

test('dominates and dominantStrategy', () => {
  assert.ok(dominates(ALI, 0, 1));
  assert.ok(!dominates(ALI, 1, 0));
  assert.equal(dominantStrategy(ALI), 0);
  assert.equal(dominantStrategy(transpose(BO)), 0);
  assert.equal(dominantStrategy(PENNIES), null);
});

test('iteratedDominance', () => {
  assert.deepEqual(iteratedDominance(ALI, BO), [[0], [0]]);
  assert.deepEqual(iteratedDominance(PENNIES, [[-1, 1], [1, -1]]), [[0, 1], [0, 1]]);
});

test('pureNashEquilibria', () => {
  assert.deepEqual(pureNashEquilibria(ALI, BO), [[0, 0]]);
  assert.deepEqual(pureNashEquilibria(PENNIES, [[-1, 1], [1, -1]]), []);
  assert.deepEqual(pureNashEquilibria([[2, 0], [0, 1]], [[1, 0], [0, 2]]), [[0, 0], [1, 1]]);
  assert.deepEqual(pureNashEquilibria([[3, 0], [2, 2]], [[3, 2], [0, 2]]), [[0, 0], [1, 1]]);
});

test('solveZeroSumGame', () => {
  // two-finger Morra: value -1/12, both play [7/12, 5/12]
  let [value, row, col] = solveZeroSumGame([[2, -3], [-3, 4]]);
  close(value, -1 / 12);
  closeAll(row, [7 / 12, 5 / 12]);
  closeAll(col, [7 / 12, 5 / 12]);
  [value, row, col] = solveZeroSumGame(PENNIES);
  close(value, 0);
  closeAll(row, [0.5, 0.5]);
  closeAll(col, [0.5, 0.5]);
  // saddle point: value 3 at row 0, column 1
  [value, row, col] = solveZeroSumGame([[4, 3], [2, 1]]);
  close(value, 3);
  closeAll(row, [1, 0]);
  closeAll(col, [0, 1]);
  // rock-paper-scissors-fire-water (3rd-edition solutions manual, exercise 17.17)
  [value, row, col] = solveZeroSumGame([[0, -1, 1, -1, 1], [1, 0, -1, -1, 1], [-1, 1, 0, -1, 1],
    [1, 1, 1, 0, -1], [-1, -1, -1, 1, 0]]);
  close(value, 0);
  closeAll(row, [1 / 9, 1 / 9, 1 / 9, 1 / 3, 1 / 3]);
  closeAll(col, [1 / 9, 1 / 9, 1 / 9, 1 / 3, 1 / 3]);
});

// glove market: players 1 and 2 hold a left glove, player 3 a right glove
const gloves = (c) => Math.min([1, 2].filter((i) => c.has(i)).length, c.has(3) ? 1 : 0);

test('shapleyValue', () => {
  const phi = shapleyValue([1, 2, 3], gloves);
  close(phi.get(1), 1 / 6);
  close(phi.get(2), 1 / 6);
  close(phi.get(3), 2 / 3);
});

test('isInCore', () => {
  assert.ok(isInCore([1, 2, 3], gloves, new Map([[1, 0], [2, 0], [3, 1]])));
  assert.ok(!isInCore([1, 2, 3], gloves, new Map([[1, 0.5], [2, 0], [3, 0.5]])));
});

const ELECTION = [...Array(4).fill(['a', 'b', 'c']), ...Array(3).fill(['b', 'c', 'a']), ...Array(2).fill(['c', 'b', 'a'])];

test('voting rules disagree', () => {
  assert.equal(pluralityWinner(ELECTION), 'a');
  assert.equal(bordaWinner(ELECTION), 'b');
  assert.equal(condorcetWinner(ELECTION), 'b');
  assert.equal(condorcetWinner([['a', 'b', 'c'], ['c', 'a', 'b'], ['b', 'c', 'a']]), null);
});

test('vickreyAuction', () => {
  assert.deepEqual(vickreyAuction(new Map([['a', 10], ['b', 8], ['c', 5]])), ['a', 8]);
});

test('contractNet', () => {
  const costs = { 'painter,paint': 10, 'painter,wire': null, 'cheap_painter,paint': 7, 'cheap_painter,wire': null,
    'electrician,paint': null, 'electrician,wire': 5 };
  const allocation = contractNet(['paint', 'wire'], ['painter', 'cheap_painter', 'electrician'],
    (agent, task) => costs[`${agent},${task}`]);
  assert.deepEqual([...allocation], [['paint', ['cheap_painter', 7]], ['wire', ['electrician', 5]]]);
  assert.equal(contractNet(['fly'], ['painter'], () => null).get('fly'), null);
});

test('alternatingOffersBargaining', () => {
  closeAll(alternatingOffersBargaining(0.5, 0.5), [1 / 1.5, 0.5 / 1.5]);
  closeAll(alternatingOffersBargaining(0, 0), [1, 0]);
  const [a, b] = alternatingOffersBargaining(0.9, 0.5);
  assert.ok(a > b);
  close(a + b, 1);
});
