import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backwardInduction, dominantStrategy, isCoreEmpty, isInCore, mixedNashEquilibria, pureNashEquilibria, shapleyValue,
  solveZeroSumGame, transpose,
} from '../game_theory.js';
import { mulberry32 } from '../mdp.js';

const close = (x, y, tol = 1e-9) => Math.abs(x - y) <= tol;
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const dot = (x, y) => sum(x.map((a, i) => a * y[i]));
const vecMat = (x, M) => M[0].map((_, j) => dot(x, M.map((row) => row[j])));
const matVec = (M, y) => M.map((row) => dot(row, y));
const allClose = (xs, ys, tol = 1e-8) => xs.length === ys.length && xs.every((x, i) => Math.abs(x - ys[i]) <= tol + 1e-5 * Math.abs(ys[i]));
const pairs = (xs) => xs.map(([i, j]) => `${i},${j}`).sort();

function* combinations(xs, k, start = 0) {
  if (k === 0) { yield []; return; }
  for (let i = start; i <= xs.length - k; i++) for (const c of combinations(xs, k - 1, i + 1)) yield [xs[i], ...c];
}

const outcomes = (A) => range(0, A.length).flatMap((i) => range(0, A[0].length).map((j) => [i, j]));

const paretoEfficient = (A, B, [oi, oj]) => !outcomes(A).some(([i, j]) => A[i][j] >= A[oi][oj] && B[i][j] >= B[oi][oj]
  && !(A[i][j] === A[oi][oj] && B[i][j] === B[oi][oj]));

function maximizers(A, B, welfare) {
  const best = Math.max(...outcomes(A).map(([i, j]) => welfare(A[i][j], B[i][j])));
  return outcomes(A).filter(([i, j]) => close(welfare(A[i][j], B[i][j]), best));
}

// 4e/18/GLDB
test('ch4e18_ex3: Golden Balls, its dominant strategy, equilibria and social welfare', () => {
  const A = [[50, 0], [100, 0]]; // rows and columns: split, steal
  const B = [[50, 100], [0, 0]];
  // as in the authors' answer: steal is (weakly) dominant, and every outcome but (split, split) is
  // a Nash equilibrium
  assert.equal(dominantStrategy(A, false), 1);
  assert.equal(dominantStrategy(transpose(B), false), 1);
  assert.equal(dominantStrategy(A), null);
  assert.deepEqual(pairs(pureNashEquilibria(A, B)), ['0,1', '1,0', '1,1']);
  // every outcome but (steal, steal) maximizes the utilitarian social welfare
  assert.deepEqual(maximizers(A, B, (a, b) => a + b), [[0, 0], [0, 1], [1, 0]]);
  // the egalitarian social welfare, the utility of the worse off, is maximized only by
  // (split, split): the authors' answer adds (steal, steal), where both get 0
  assert.deepEqual(maximizers(A, B, Math.min), [[0, 0]]);
});

const has = (xs, [i, j]) => xs.some(([a, b]) => a === i && b === j);

/** The truth of the seven statements on the 2 x 2 game (A, B). */
function statements(A, B) {
  const ne = pureNashEquilibria(A, B);
  const d1 = dominantStrategy(A), d2 = dominantStrategy(transpose(B));
  const pe = outcomes(A).filter((o) => paretoEfficient(A, B, o));
  const usw = maximizers(A, B, (a, b) => a + b), prod = maximizers(A, B, (a, b) => a * b);
  const positive = [...A, ...B].flat().every((x) => x > 0);
  return [d1 !== null ? ne.every(([i]) => i === d1) : true,
    d1 !== null && d2 !== null ? has(ne, [d1, d2]) : true,
    ne.every(([i, j]) => i === d1 && j === d2),
    usw.every((o) => has(pe, o)),
    pe.every((o) => has(usw, o)),
    positive ? prod.every((o) => has(pe, o)) : true,
    positive ? pe.every((o) => has(prod, o)) : true];
}

/** Whether each statement holds on all the games. */
const holdsOnAll = (games) => games.reduce((acc, [A, B]) => statements(A, B).map((s, k) => acc[k] && s), Array(7).fill(true));

// 4e/18/SWGT
test('ch4e18_ex4: the statements on social welfare that hold on every 2 x 2 game', () => {
  const small = [];
  for (let m = 0; m < 3 ** 8; m++) {
    const [a, b, c, d, e, f, g, h] = range(0, 8).map((k) => 1 + (Math.floor(m / 3 ** (7 - k)) % 3));
    small.push([[[a, b], [c, d]], [[e, f], [g, h]]]);
  }
  // the statements that hold on every game with payoffs 1..3 are those that hold on random games
  // with real payoffs, and some statements fail
  const rng = mulberry32(4);
  const u = () => 0.1 + 4.9 * rng();
  const games = range(0, 3000).map(() => [[[u(), u()], [u(), u()]], [[u(), u()], [u(), u()]]]);
  const all = holdsOnAll(small);
  assert.deepEqual(all, holdsOnAll(games));
  assert.ok(!all.every(Boolean));
});

/** The proposal of the fiercest of n pirates, by backward induction: a pirate votes for it only if
 * it gives him more gold than the next proposal (if he is indifferent he votes against, for the
 * pleasure of throwing the proposer overboard). */
function pirates(n, gold = 100) {
  if (n === 1) return [gold];
  const following = pirates(n - 1, gold);
  const votes = Math.ceil(n / 2) - 1;
  const bribed = range(1, n).sort((i, j) => following[i - 1] - following[j - 1]).slice(0, votes);
  const proposal = Array(n).fill(0);
  for (const i of bribed) proposal[i] = following[i - 1] + 1;
  proposal[0] = gold - sum(proposal);
  return proposal;
}

// 4e/18/PIRT
test('ch4e18_ex5: the proposals of the pirates by backward induction', () => {
  // as in the authors' answer, for 5, 4, 3, 2 and 1 pirates
  assert.deepEqual(pirates(5), [98, 0, 1, 0, 1]);
  assert.deepEqual(pirates(4), [99, 0, 1, 0]);
  assert.deepEqual(pirates(3), [99, 0, 1]);
  assert.deepEqual(pirates(2), [100, 0]);
});

// 4e/18/FBPK
test('ch4e18_ex6: the two penalty-kick games solved by linear programming', () => {
  const first = [[65, 80, 85], [50, 55, 90], [90, 55, 50], [85, 80, 65]];
  let [value, S, G] = solveZeroSumGame(first);
  // as in the authors' answer: [0.5 LC, 0.5 RC] against [0.5 L, 0.5 R], outcome 75
  assert.ok(close(value, 75, 1e-6));
  assert.ok(allClose(S, [0.5, 0, 0, 0.5], 1e-6) && allClose(G, [0.5, 0, 0.5], 1e-6));
  const second = [[67, 80, 85], [60, 60, 94], [94, 60, 60], [85, 80, 67]];
  [value, S, G] = solveZeroSumGame(second);
  assert.equal(Math.round(value * 100) / 100, 76.19);
  // both players use three actions, and the strategies of the authors' answer, rounded to 2 digits,
  // guarantee the value within the rounding
  assert.ok(S.filter((x) => x > 1e-6).length >= 3 && G.filter((x) => x > 1e-6).length === 3);
  assert.ok(Math.min(...vecMat([0.58, 0, 0.19, 0.23], second)) > value - 0.5);
  assert.ok(Math.max(...matVec(second, [0.48, 0.04, 0.48])) < value + 0.5);
});

// the equilibria found are exactly the profiles where each player plays a best response
function assertPureEquilibria(A, B, equilibria) {
  const best = outcomes(A).filter(([i, j]) => A[i][j] === Math.max(...A.map((row) => row[j]))
    && B[i][j] === Math.max(...B[i]));
  assert.equal(new Set(pairs(equilibria)).size, equilibria.length);
  assert.deepEqual(pairs(equilibria), pairs(best));
}

const isDecision = (node) => typeof node[1] === 'object' && !Array.isArray(node[1]);

// the payoffs of playing strategy from node, reached by history
function follow(node, strategy, history) {
  let h = [...history];
  while (isDecision(node)) {
    const action = strategy.get(h.join(','));
    node = node[1][action];
    h = [...h, action];
  }
  return node;
}

// at each decision node, the action of strategy is a best one for its player
function assertSubgamePerfect(node, strategy, history) {
  if (!isDecision(node)) return;
  const [player, moves] = node;
  assert.ok(strategy.get(history.join(',')) in moves);
  const value = follow(node, strategy, history)[player];
  for (const [action, subtree] of Object.entries(moves)) {
    assert.ok(follow(subtree, strategy, [...history, action])[player] <= value);
    assertSubgamePerfect(subtree, strategy, [...history, action]);
  }
}

// 4e/18/XFPS
test('ch4e18_ex7: the normal form of the extensive game, and backward induction', () => {
  const tree = [0, { A: [2, 0], B: [1, { C: [3, 1], D: [0, { E: [0, 0], F: [1, 2] }] }] }];
  // the normal form: rows AE, AF, BE, BF, columns C, D
  const rows = ['AE', 'AF', 'BE', 'BF'], columns = ['C', 'D'];
  const play = (first, second) => {
    let node = tree;
    const choices = { 0: [...first], 1: [...second] };
    while (isDecision(node)) {
      const [player, moves] = node;
      node = moves[choices[player].shift()];
    }
    return node;
  };
  const A = rows.map((r) => columns.map((c) => play(r, c)[0]));
  const B = rows.map((r) => columns.map((c) => play(r, c)[1]));
  // the equilibria found are exactly the profiles of mutual best responses
  const equilibria = pureNashEquilibria(A, B);
  assertPureEquilibria(A, B, equilibria);
  // the plan of backward induction is subgame perfect, and gives the payoffs it returns
  const [payoffs, strategy] = backwardInduction(tree);
  assertSubgamePerfect(tree, strategy, []);
  assert.deepEqual(payoffs, follow(tree, strategy, []));
  // and, in the normal form, it is a Nash equilibrium
  const plan = [rows.indexOf(strategy.get('') + strategy.get('B,D')), columns.indexOf(strategy.get('B'))];
  assert.ok(pairs(equilibria).includes(`${plan[0]},${plan[1]}`));
});

// 4e/18/XFTP
test('ch4e18_ex8: the veto game by backward induction', () => {
  const u = { a: [3, 1], b: [2, 2], c: [1, 3] };
  const tree = [0, Object.fromEntries([...'abc'].map((veto) => [veto, [1, Object.fromEntries([...'abc'].filter((o) => o !== veto).map((o) => [o, u[o]]))]]))];
  const [payoffs, strategy] = backwardInduction(tree);
  // as in the authors' answer: veto c, then b, with payoffs (2, 2)
  assert.ok(strategy.get('') === 'c' && strategy.get('c') === 'b');
  assert.deepEqual(payoffs, [2, 2]);
});

// 4e/18/PIRI
test('ch4e18_ex9: the cyclic game has only the uniform mixed equilibrium', () => {
  const A = [[0, 4, 5], [5, 0, 4], [4, 5, 0]];
  const B = [[0, 5, 4], [4, 0, 5], [5, 4, 0]];
  assertPureEquilibria(A, B, pureNashEquilibria(A, B));
  const equilibria = mixedNashEquilibria(A, B);
  assert.ok(equilibria.length > 0);
  for (const [x, y] of equilibria) {
    // x and y are distributions, each a best response to the other, so that each player is indifferent among the
    // actions it plays
    assert.ok(x.every((p) => p >= -1e-9) && close(sum(x), 1) && y.every((p) => p >= -1e-9) && close(sum(y), 1));
    const row = matVec(A, y), column = vecMat(x, B);
    assert.ok(range(0, 3).every((i) => x[i] <= 1e-9 || close(row[i], Math.max(...row))));
    assert.ok(range(0, 3).every((j) => y[j] <= 1e-9 || close(column[j], Math.max(...column))));
    // the value of each player is the expected payoff of the two strategies
    assert.ok(close(dot(vecMat(x, A), y), Math.max(...row)) && close(dot(vecMat(x, B), y), Math.max(...column)));
  }
});

// 4e/18/TURO
test('ch4e18_ex10: the mixed equilibrium of Turf and Rose', () => {
  const A = [[1, 0], [0, 2]]; // Avi, rows and columns: Turf, Rose
  const B = [[5, 0], [0, 1]]; // Bailey
  assert.deepEqual(pairs(pureNashEquilibria(A, B)), ['0,0', '1,1']);
  const mixed = mixedNashEquilibria(A, B).filter(([x]) => x[0] > 0 && x[0] < 1);
  assert.equal(mixed.length, 1);
  const [x, y] = mixed[0];
  // as in the authors' answer: Avi T with 1/6, Bailey T with 2/3, payoffs 2/3 and 5/6
  assert.ok(close(x[0], 1 / 6) && close(y[0], 2 / 3));
  assert.ok(close(dot(vecMat(x, A), y), 2 / 3) && close(dot(vecMat(x, B), y), 5 / 6));
});

const setKey = (C) => [...C].sort().join(',');

/** Every monotone game on n players with values 0 and 1 and v(N) = 1, as a function of a Set. */
function* simpleGames(n) {
  const players = range(0, n);
  const coalitions = range(0, n + 1).flatMap((k) => [...combinations(players, k)]);
  const subsetOf = (c, d) => c.every((x) => d.includes(x));
  for (let m = 0; m < 2 ** coalitions.length; m++) {
    const bits = coalitions.map((_, k) => (m >> (coalitions.length - 1 - k)) & 1);
    const v = new Map(coalitions.map((c, k) => [setKey(c), bits[k]]));
    if (v.get(setKey(players)) === 1 && v.get('') === 0
      && coalitions.every((c) => coalitions.every((d) => !subsetOf(c, d) || v.get(setKey(c)) <= v.get(setKey(d))))) {
      yield (C) => v.get(setKey(C));
    }
  }
}

// 4e/18/CGNE
test('ch4e18_ex11: isCoreEmpty agrees with a search of the payoff vectors on a grid', () => {
  const players = [0, 1, 2];
  const grid = [];
  for (let a = 0; a < 7; a++) for (let b = 0; b < 7 - a; b++) grid.push([a / 6, b / 6, (6 - a - b) / 6]);
  let empty = 0;
  for (const v of simpleGames(3)) {
    // isCoreEmpty agrees with a search of the payoff vectors on a grid
    const found = grid.some((p) => isInCore(players, v, new Map(p.map((x, i) => [i, x]))));
    assert.equal(isCoreEmpty(players, v), !found);
    if (!found) empty++;
  }
  assert.ok(empty > 0);
});

const weightedVoting = (q, weights) => (C) => (sum([...C].map((i) => weights[i])) >= q ? 1 : 0);

// 4e/18/WVCG
test('ch4e18_ex12: the Shapley values of the weighted voting games, and their empty cores', () => {
  for (const [q, weights, values] of [[13, [7, 7, 3, 3], [1 / 3, 1 / 3, 1 / 6, 1 / 6]],
    [10, [3, 3, 3, 3, 1, 1], [13 / 60, 13 / 60, 13 / 60, 13 / 60, 1 / 15, 1 / 15]]]) {
    const players = range(0, weights.length), v = weightedVoting(q, weights);
    const phi = shapleyValue(players, v);
    // as in the authors' answer
    assert.ok(players.every((i) => close(phi.get(i), values[i])));
    // the authors' answer does not describe the cores: both are empty, since no player is in every
    // winning coalition
    assert.ok(isCoreEmpty(players, v));
    assert.ok(players.every((i) => v(new Set(players.filter((j) => j !== i))) === 1));
  }
});

// 4e/18/CGOT
test('ch4e18_ex13: no weighted voting game of two players is the singleton game', () => {
  const singleton = (C) => (C.size === 1 ? 1 : 0);
  const coalitions = [[], [0], [1], [0, 1]].map((c) => new Set(c));
  // no quota and weights in -5..5 give the singleton game
  for (let q = -5; q <= 5; q++) {
    for (let w1 = -5; w1 <= 5; w1++) {
      for (let w2 = -5; w2 <= 5; w2++) {
        const v = weightedVoting(q, [w1, w2]);
        assert.ok(coalitions.some((C) => v(C) !== singleton(C)));
      }
    }
  }
});

// 4e/18/LOWG
test('ch4e18_ex14: the Shapley values of the landowner and the workers', () => {
  for (const [n, f] of [[3, (k) => k * k], [4, (k) => 2 * k], [3, (k) => Math.sqrt(k)]]) {
    const players = ['L', ...range(0, n).map((i) => `w${i}`)];
    const phi = shapleyValue(players, (C) => (C.has('L') ? f(C.size - 1) : 0));
    const landowner = sum(range(0, n + 1).map(f)) / (n + 1);
    // as in the authors' answer
    assert.ok(close(phi.get('L'), landowner));
    assert.ok(range(0, n).every((i) => close(phi.get(`w${i}`), (f(n) - landowner) / n)));
  }
  const phi = shapleyValue(['L', 'w0', 'w1', 'w2'], (C) => (C.has('L') ? (C.size - 1) ** 2 : 0));
  assert.ok(close(phi.get('L'), 3.5));
  assert.equal(Math.round(phi.get('w0') * 1e4) / 1e4, 1.8333);
});
