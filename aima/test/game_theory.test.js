import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dominates, dominantStrategy, transpose, iteratedDominance, pureNashEquilibria, solveZeroSumGame,
  shapleyValue, isInCore, pluralityWinner, bordaWinner, condorcetWinner, vickreyAuction, contractNet,
  alternatingOffersBargaining, mixedNashEquilibria, corePoint, isCoreEmpty, backwardInduction,
} from '../game_theory.js';
import { Fig52Game } from '../games.js';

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

test('mixedNashEquilibria', () => {
  // the prisoner's dilemma: only (testify, testify)
  let equilibria = mixedNashEquilibria(ALI, BO);
  assert.equal(equilibria.length, 1);
  closeAll(equilibria[0][0], [1, 0]);
  closeAll(equilibria[0][1], [1, 0]);
  // two-finger Morra as a general-sum game, with the payoff of O the negation of that of E: the
  // unique equilibrium is the maximin one, [7/12, 5/12] for both
  const morra = [[2, -3], [-3, 4]];
  equilibria = mixedNashEquilibria(morra, morra.map((row) => row.map((x) => -x)));
  assert.equal(equilibria.length, 1);
  closeAll(equilibria[0][0], [7 / 12, 5 / 12]);
  closeAll(equilibria[0][1], [7 / 12, 5 / 12]);
  // the coordination game: the two pure equilibria and a mixed one, in which each player is
  // indifferent, 2 y_0 = y_1 and 2 x_0 = x_1
  const A = [[2, 0], [0, 1]];
  equilibria = mixedNashEquilibria(A, A);
  assert.equal(equilibria.length, 3);
  assert.deepEqual(equilibria.slice(0, 2), [[[1, 0], [1, 0]], [[0, 1], [0, 1]]]);
  closeAll(equilibria[2][0], [1 / 3, 2 / 3]);
  closeAll(equilibria[2][1], [1 / 3, 2 / 3]);
  // every equilibrium found is one: no pure deviation pays
  const value = (x, y) => x.reduce((s, xi, i) => s + xi * A[i].reduce((t, a, j) => t + a * y[j], 0), 0);
  for (const [x, y] of equilibria) {
    close(Math.max(value([1, 0], y), value([0, 1], y)), value(x, y));
    close(Math.max(value(x, [1, 0]), value(x, [0, 1])), value(x, y));
  }
});

// the three-player majority game: any two players can split 1 between them
const majority = (c) => (c.size >= 2 ? 1 : 0);

test('corePoint and isCoreEmpty', () => {
  // in the glove market the core is the single point that gives everything to 3
  const x = corePoint([1, 2, 3], gloves);
  closeAll([1, 2, 3].map((i) => x.get(i)), [0, 0, 1]);
  assert.ok(isInCore([1, 2, 3], gloves, x));
  assert.ok(!isCoreEmpty([1, 2, 3], gloves));
  // in the majority game some pair always gets less than 1, so the core is empty
  assert.equal(corePoint([1, 2, 3], majority), null);
  assert.ok(isCoreEmpty([1, 2, 3], majority));
  // a superadditive game with a large core: the point found is in it
  const square = (c) => c.size ** 2;
  assert.ok(isInCore(['a', 'b', 'c'], square, corePoint(['a', 'b', 'c'], square)));
  // games of 6 players, which have 63 coalitions: a weighted majority with an empty core, and the
  // convex game of the squares, whose core is not empty
  const six = [0, 1, 2, 3, 4, 5], weights = [3, 3, 3, 3, 1, 1];
  assert.ok(isCoreEmpty(six, (c) => ([...c].reduce((s, i) => s + weights[i], 0) >= 10 ? 1 : 0)));
  assert.ok(isInCore(six, square, corePoint(six, square)));
});

// the game tree of a two-player zero-sum Game, in the form of backwardInduction
const asTree = (game, state) => (game.terminalTest(state) ? [game.utility(state, 'MAX'), game.utility(state, 'MIN')]
  : [game.toMove(state) === 'MAX' ? 0 : 1,
    Object.fromEntries(game.actions(state).map((a) => [a, asTree(game, game.result(state, a))]))]);

test('backwardInduction', () => {
  // [Figure 5.2] on a zero-sum game backward induction is minimax: MAX plays a1 for the value 3,
  // and MIN answers b1, c1 and d3
  const game = new Fig52Game();
  let [payoffs, strategy] = backwardInduction(asTree(game, game.initial));
  assert.deepEqual(payoffs, [3, -3]);
  assert.deepEqual(strategy, new Map([['', 'a1'], ['a1', 'b1'], ['a2', 'c1'], ['a3', 'd3']]));
  // the prisoner's dilemma played in turn, Ali first: refusing never pays
  const tree = [0, { testify: [1, { testify: [-5, -5], refuse: [0, -10] }],
    refuse: [1, { testify: [-10, 0], refuse: [-1, -1] }] }];
  [payoffs, strategy] = backwardInduction(tree);
  assert.deepEqual(payoffs, [-5, -5]);
  assert.deepEqual(strategy, new Map([['', 'testify'], ['testify', 'testify'], ['refuse', 'testify']]));
  // a leaf is its own solution
  assert.deepEqual(backwardInduction([1, 2]), [[1, 2], new Map()]);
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
