import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, minmaxDecision, alphaBetaSearch, alphaBetaPlayer, monteCarloTreeSearch, Game, TicTacToe,
} from '../games.js';

/** A tree of branching factor B and depth D whose leaves, left to right, carry the given values;
 * MAX moves first and every utility call is counted. */
class UniformTree extends Game {
  constructor(B, D, leaves) {
    super();
    Object.assign(this, { B, D, leaves, count: 0, initial: [] });
  }
  actions(state) { return state.length === this.D ? [] : Array.from({ length: this.B }, (_, i) => i); }
  result(state, move) { return [...state, move]; }
  terminalTest(state) { return state.length === this.D; }
  toMove(state) { return state.length % 2 === 0 ? 'MAX' : 'MIN'; }
  utility(state, player) {
    this.count += 1;
    return this.leaves[state.reduce((index, a) => index * this.B + a, 0)];
  }
}

function evaluatedLeaves(B, D, leaves) {
  const game = new UniformTree(B, D, leaves);
  alphaBetaSearch([], game);
  return game.count;
}

/** All the permutations of xs, in lexicographic order of the positions. */
function* permutations(xs) {
  if (xs.length <= 1) { yield [...xs]; return; }
  for (let i = 0; i < xs.length; i++) {
    const rest = [...xs.slice(0, i), ...xs.slice(i + 1)];
    for (const p of permutations(rest)) yield [xs[i], ...p];
  }
}

const range = (n) => Array.from({ length: n }, (_, i) => i);

/** Leaves evaluated by alpha-beta for every ordering of the leaf values 0..B^D-1. */
const countsCache = new Map();
function allCounts(B, D) {
  const k = `${B},${D}`;
  if (!countsCache.has(k)) countsCache.set(k, [...permutations(range(B ** D))].map((p) => evaluatedLeaves(B, D, p)));
  return countsCache.get(k);
}

/** n distinct values drawn from 0..m-1 in random order. */
function sample(rng, m, n) {
  const xs = range(m);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rng() * (m - i));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs.slice(0, n);
}

/** The same tree with the children of every node sorted best first for the player to move
 * (MAX descending, MIN ascending), as leaf values left to right. */
function bestFirst(B, D, leaves) {
  const subtree = (depth, offset) => {
    if (depth === D) return [leaves[offset], [leaves[offset]]];
    const size = B ** (D - depth - 1);
    const children = range(B).map((i) => subtree(depth + 1, offset + i * size));
    children.sort((a, b) => (depth % 2 === 0 ? b[0] - a[0] : a[0] - b[0]));
    return [children[0][0], children.flatMap((c) => c[1])];
  };
  return subtree(0, 0)[1];
}

// 4e/5/MMBD
test('ch4e5_ex2: the best-first ordering reaches the fewest evaluated leaves, and it prunes', () => {
  for (const [B, D] of [[3, 2], [2, 3]]) {
    const counts = allCounts(B, D), least = counts.reduce((a, b) => Math.min(a, b));
    assert.ok(least < B ** D);
    const rng = mulberry32(2);
    for (let i = 0; i < 200; i++) {
      const leaves = sample(rng, B ** D, B ** D);
      assert.equal(evaluatedLeaves(B, D, bestFirst(B, D, leaves)), least);
    }
  }
});

// 4e/5/MMTD
test('ch4e5_ex3: alpha-beta prunes at most four and at least no leaf of the 3 x 2 tree', () => {
  const counts = allCounts(3, 2);
  assert.equal(9 - counts.reduce((a, b) => Math.min(a, b)), 4); // as in the authors' answer
  assert.equal(9 - counts.reduce((a, b) => Math.max(a, b)), 0);
});

// 4e/5/ABTF
test('ch4e5_ex4: alpha-beta and minimax agree, and the pruning depends on the order', () => {
  const rng = mulberry32(4);
  for (let i = 0; i < 30; i++) {
    const leaves = sample(rng, 100, 9);
    assert.equal(alphaBetaSearch([], new UniformTree(3, 2, leaves)), minmaxDecision([], new UniformTree(3, 2, leaves)));
  }
  // the number of evaluated leaves depends on the order of the children
  const counts = new Set(allCounts(3, 2));
  assert.ok(counts.size > 1);
  // and alpha-beta never evaluates more leaves than minimax
  assert.ok(Math.max(...counts) <= 9);
});

// 4e/5/MCTG
test('ch4e5_ex6: Monte Carlo tree search never loses tic-tac-toe against alpha-beta', () => {
  const ttt = new TicTacToe(), rng = mulberry32(6);
  const mcts = (game, state) => monteCarloTreeSearch(state, game, 1000, rng);
  for (let i = 0; i < 2; i++) {
    assert.ok(ttt.playGame(mcts, alphaBetaPlayer) >= 0);
    assert.ok(ttt.playGame(alphaBetaPlayer, mcts) <= 0);
  }
});

const SYMMETRIES = [(x, y) => [x, y], (x, y) => [4 - x, y], (x, y) => [x, 4 - y], (x, y) => [4 - x, 4 - y],
  (x, y) => [y, x], (x, y) => [4 - y, x], (x, y) => [y, 4 - x], (x, y) => [4 - y, 4 - x]];

/** Tic-tac-toe that counts the expanded states and, if symmetric is set, offers one move for
 * each class of moves that the symmetries of the board make equivalent. */
class CountingTicTacToe extends TicTacToe {
  constructor(symmetric) {
    super();
    Object.assign(this, { symmetric, expanded: 0 });
  }
  actions(state) {
    this.expanded += 1;
    if (!this.symmetric) return state.moves;
    const fixing = SYMMETRIES.filter((s) => Object.entries(state.board)
      .every(([c, p]) => state.board[s(...c.split(',').map(Number)).join(',')] === p));
    const moves = [], seen = new Set();
    for (const m of state.moves) {
      if (!seen.has(m.join(','))) {
        moves.push(m);
        for (const s of fixing) seen.add(s(...m).join(','));
      }
    }
    return moves;
  }
}

const TTT_VALUES = new Map();
const boardKey = (state) => Object.keys(state.board).sort().map((c) => c + state.board[c]).join(' ');

/** Minimax value of a tic-tac-toe state for X, memoized on the board. */
function tttValue(game, state) {
  const key = `${boardKey(state)}|${state.toMove}`;
  if (!TTT_VALUES.has(key)) {
    if (game.terminalTest(state)) TTT_VALUES.set(key, game.utility(state, 'X'));
    else {
      const values = state.moves.map((m) => tttValue(game, game.result(state, m)));
      TTT_VALUES.set(key, state.toMove === 'X' ? Math.max(...values) : Math.min(...values));
    }
  }
  return TTT_VALUES.get(key);
}

// 4e/5/LIMG
test('ch4e5_ex13: pruning the symmetric moves keeps the value and expands fewer states', () => {
  const full = new CountingTicTacToe(false), reduced = new CountingTicTacToe(true);
  const state = full.result(full.initial, [1, 1]);
  const move = alphaBetaSearch(state, full), reducedMove = alphaBetaSearch(state, reduced);
  // the same value with fewer expanded states, as in the authors' answer
  assert.equal(tttValue(full, full.result(state, move)), tttValue(full, full.result(state, reducedMove)));
  assert.ok(reduced.expanded < full.expanded);
});

/** A choice from xs with the given weights. */
function weightedChoice(rng, xs, weights) {
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < xs.length; i++) { r -= weights[i]; if (r < 0) return xs[i]; }
  return xs[xs.length - 1];
}

// 4e/5/MENA
test('ch4e5_ex14: MENACE never beats the optimal opponent and learns to stop losing', () => {
  const game = new TicTacToe(), rng = mulberry32(14), boxes = new Map();
  const menaceMove = (state) => {
    const k = boardKey(state);
    if (!boxes.has(k)) boxes.set(k, new Map(state.moves.map((m) => [m.join(','), 4])));
    const beads = boxes.get(k);
    if (![...beads.values()].some((b) => b > 0)) for (const m of beads.keys()) beads.set(m, 1); // an empty box is restocked
    const moves = [...beads.keys()];
    return weightedChoice(rng, moves, moves.map((m) => beads.get(m)));
  };
  const optimalMove = (state) => {
    const best = Math.min(...state.moves.map((m) => tttValue(game, game.result(state, m))));
    return state.moves.find((m) => tttValue(game, game.result(state, m)) === best);
  };
  const results = [];
  for (let g = 0; g < 2000; g++) {
    let state = game.initial;
    const history = [];
    while (!game.terminalTest(state)) {
      let m;
      if (state.toMove === 'X') {
        const c = menaceMove(state);
        history.push([boardKey(state), c]);
        m = c.split(',').map(Number);
      } else m = optimalMove(state);
      state = game.result(state, m);
    }
    const outcome = game.utility(state, 'X');
    for (const [k, m] of history) {
      const beads = boxes.get(k);
      beads.set(m, Math.max(0, beads.get(m) + { 1: 3, 0: 1, '-1': -1 }[outcome]));
    }
    results.push(outcome);
  }
  const losses = (xs) => xs.filter((r) => r === -1).length;
  // MENACE can never beat the optimal opponent, and it learns to stop losing: whether it still
  // loses a game of the last 200 depends on the draws, so at most 5% of them, and ten times fewer
  // than in the first 200
  assert.ok(Math.max(...results) <= 0);
  assert.ok(losses(results.slice(0, 50)) > 0);
  assert.ok(losses(results.slice(-200)) <= 10);
  assert.ok(10 * losses(results.slice(-200)) < losses(results.slice(0, 200)));
});
