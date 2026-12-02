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

test('vickreyAuction with a reserve price', () => {
  // a single bidder pays the reserve price, 0 by default
  assert.deepEqual(vickreyAuction(new Map([['a', 10]])), ['a', 0]);
  assert.deepEqual(vickreyAuction(new Map([['a', 10]]), 5), ['a', 5]);
  // a bid below the reserve price is not taken
  assert.deepEqual(vickreyAuction(new Map([['a', 4]]), 5), [null, null]);
  // the second highest bid is below the reserve price, which the winner pays
  assert.deepEqual(vickreyAuction(new Map([['a', 10], ['b', 3]]), 5), ['a', 5]);
  assert.deepEqual(vickreyAuction(new Map([['a', 10], ['b', 8]]), 5), ['a', 8]);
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

test('edge cases: one strategy, ties, 1 x 1 games, one player, empty elections and auctions', () => {
  // a single strategy dominates vacuously; equal rows dominate only weakly or not at all
  assert.equal(dominantStrategy([[3, 1]]), 0);
  assert.equal(dominantStrategy([[1, 1], [1, 0]]), null);
  assert.equal(dominantStrategy([[1, 1], [1, 0]], false), 0);
  assert.equal(dominantStrategy([[1, 1], [1, 1]], false), null);
  assert.deepEqual(iteratedDominance([[5]], [[2]]), [[0], [0]]);
  // with constant payoffs every profile is an equilibrium
  assert.deepEqual(pureNashEquilibria([[0, 0], [0, 0]], [[0, 0], [0, 0]]), [[0, 0], [0, 1], [1, 0], [1, 1]]);
  let [value, row, col] = solveZeroSumGame([[-4]]);
  close(value, -4);
  closeAll(row, [1]);
  closeAll(col, [1]);
  [value] = solveZeroSumGame([[0, 0], [0, 0]]);
  close(value, 0);
  // a single player gets the value of the grand coalition, which is its only core allocation
  close(shapleyValue([1], (c) => (c.size ? 7 : 0)).get(1), 7);
  assert.ok(isInCore([1], (c) => (c.size ? 7 : 0), new Map([[1, 7]])));
  assert.ok(!isInCore([1], (c) => (c.size ? 7 : 0), new Map([[1, 6]])));
  // one ballot decides every rule; no ballot elects nobody
  for (const rule of [pluralityWinner, bordaWinner, condorcetWinner]) {
    assert.equal(rule([['b', 'a', 'c']]), 'b');
    assert.equal(rule([]), null);
  }
  // a tie for plurality goes to the candidate counted first, a two-way split has no Condorcet winner
  assert.equal(pluralityWinner([['a', 'b'], ['b', 'a']]), 'a');
  assert.equal(condorcetWinner([['a', 'b'], ['b', 'a']]), null);
  // a lone bidder pays the reserve price, 0, equal top bids make the price that bid, no bid sells nothing
  assert.deepEqual(vickreyAuction(new Map([['a', 4]])), ['a', 0]);
  assert.deepEqual(vickreyAuction(new Map([['a', 6], ['b', 6], ['c', 1]])), ['a', 6]);
  assert.deepEqual(vickreyAuction(new Map()), [null, null]);
  assert.equal(contractNet([], ['painter'], () => 1).size, 0);
  assert.deepEqual([...contractNet(['paint'], ['x', 'y'], () => 3)], [['paint', ['x', 3]]]);
  // a fully patient proposer facing an impatient one takes everything
  closeAll(alternatingOffersBargaining(1, 0), [1, 0]);
  closeAll(alternatingOffersBargaining(0, 1), [0, 1]);
});

test('game theory edge cases: ties, one strategy each, zero values and an empty core', () => {
  // identical rows and columns: nothing dominates, strongly or weakly, and nothing is eliminated
  const tie = [[1, 1], [1, 1]];
  assert.deepEqual(iteratedDominance(tie, tie), [[0, 1], [0, 1]]);
  assert.deepEqual(iteratedDominance(tie, tie, false), [[0, 1], [0, 1]]);
  // a game of one strategy each: that profile is the equilibrium, and the only survivor
  assert.deepEqual(pureNashEquilibria([[5]], [[3]]), [[0, 0]]);
  assert.deepEqual(iteratedDominance([[5]], [[3]]), [[0], [0]]);
  // no coalition is worth anything: every share is 0, and the zero payoff is in the core
  const zero = () => 0;
  assert.deepEqual([...shapleyValue(['a', 'b', 'c'], zero)], [['a', 0], ['b', 0], ['c', 0]]);
  assert.ok(isInCore(['a', 'b', 'c'], zero, new Map([['a', 0], ['b', 0], ['c', 0]])));
  // a single player gets the value of the grand coalition
  assert.deepEqual([...shapleyValue(['a'], (S) => (S.size ? 7 : 0))], [['a', 7]]);
  // the three-player majority game (every pair, and the three, are worth 1) has an empty core
  const majority = (S) => (S.size >= 2 ? 1 : 0), players = ['a', 'b', 'c'];
  for (const shares of [[1 / 3, 1 / 3, 1 / 3], [1, 0, 0], [0.5, 0.5, 0], [0, 0.5, 0.5]]) {
    assert.ok(!isInCore(players, majority, new Map(players.map((p, i) => [p, shares[i]]))));
  }
});
