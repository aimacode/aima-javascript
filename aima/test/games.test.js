import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, minmaxDecision, expectMinmax, alphaBetaSearch, alphaBetaCutoffSearch,
  iterativeDeepeningAlphaBetaSearch, monteCarloTreeSearch, randomPlayer, alphaBetaPlayer,
  Game, StochasticGame, Fig52Game, TicTacToe,
} from '../games.js';

const f52 = new Fig52Game();
const ttt = new TicTacToe();

/** A tic-tac-toe state with the given marks and player to move. */
function genState(toMove, xs, os, h = 3, v = 3) {
  const board = {};
  for (const p of xs) board[p.join(',')] = 'X';
  for (const p of os) board[p.join(',')] = 'O';
  const moves = [];
  for (let x = 1; x <= h; x++) for (let y = 1; y <= v; y++) if (!board[`${x},${y}`]) moves.push([x, y]);
  return { toMove, utility: 0, board, moves };
}

test('minmaxDecision on Figure 5.2', () => {
  assert.deepEqual(['A', 'B', 'C', 'D'].map((s) => minmaxDecision(s, f52)), ['a1', 'b1', 'c1', 'd3']);
});

test('alphaBetaSearch on Figure 5.2 and tic-tac-toe', () => {
  assert.deepEqual(['A', 'B', 'C', 'D'].map((s) => alphaBetaSearch(s, f52)), ['a1', 'b1', 'c1', 'd3']);
  assert.deepEqual(alphaBetaSearch(genState('X', [[1, 1], [3, 3]], [[1, 2], [3, 2]]), ttt), [2, 2]);
  assert.deepEqual(alphaBetaSearch(genState('O', [[1, 1], [3, 1], [3, 3]], [[1, 2], [3, 2]]), ttt), [2, 2]);
  assert.deepEqual(alphaBetaSearch(genState('O', [[1, 1]], []), ttt), [2, 2]);
  assert.deepEqual(alphaBetaSearch(genState('X', [[1, 1], [3, 1]], [[2, 2], [3, 1]]), ttt), [1, 3]);
});

test('alphaBetaCutoffSearch agrees with full search when deep enough and follows evalFn at the cut', () => {
  assert.deepEqual(['A', 'B', 'C', 'D'].map((s) => alphaBetaCutoffSearch(s, f52, 3)), ['a1', 'b1', 'c1', 'd3']);
  assert.deepEqual(alphaBetaCutoffSearch(genState('X', [[1, 1], [3, 3]], [[1, 2], [3, 2]]), ttt, 9), [2, 2]);
  const estimate = { B: 1, C: 5, D: 2 };
  assert.equal(alphaBetaCutoffSearch('A', f52, 0, null, (s) => estimate[s]), 'a2');
  assert.equal(alphaBetaCutoffSearch('A', f52, 4, (s, depth) => depth >= 1, (s) => -estimate[s]), 'a1');
});

test('iterativeDeepeningAlphaBetaSearch', () => {
  assert.deepEqual(['A', 'B', 'C', 'D'].map((s) => iterativeDeepeningAlphaBetaSearch(s, f52, 1, 3)),
    ['a1', 'b1', 'c1', 'd3']);
  const state = genState('X', [[1, 1], [3, 3]], [[1, 2], [3, 2]]);
  assert.deepEqual(iterativeDeepeningAlphaBetaSearch(state, ttt, 10, 9), [2, 2]);
  // with no time left it still returns the move of the depth-1 search
  assert.ok(state.moves.includes(iterativeDeepeningAlphaBetaSearch(state, ttt, 0)));
});

/** MAX either takes 0.4 for sure, or lets a coin with P(heads) = p decide between 1 and 0. */
class CoinGame extends StochasticGame {
  constructor(p) { super(); this.p = p; this.initial = { toMove: 'MAX', utility: 0, board: 'S' }; }
  actions(s) { return { S: ['safe', 'risky'], RH: ['end'], RT: ['end'] }[s.board] || []; }
  result(s, move) {
    if (move === 'safe') return { toMove: 'MIN', utility: 0.4, board: 'over' };
    if (move === 'risky') return { toMove: 'MIN', utility: 0, board: 'R' };
    return { toMove: 'MAX', utility: s.board === 'RH' ? 1 : 0, board: 'over' };
  }
  terminalTest(s) { return s.board === 'over'; }
  utility(s, player) { return player === 'MAX' ? s.utility : -s.utility; }
  chances() { return ['H', 'T']; }
  outcome(s, chance) { return { ...s, board: 'R' + chance }; }
  probability(chance) { return chance === 'H' ? this.p : 1 - this.p; }
}

test('expectMinmax weighs the chance node', () => {
  // the risky move is worth p, the expectation over the coin
  assert.equal(expectMinmax(new CoinGame(0.5).initial, new CoinGame(0.5)), 'risky');
  assert.equal(expectMinmax(new CoinGame(0.3).initial, new CoinGame(0.3)), 'safe');
  assert.equal(expectMinmax(new CoinGame(0.45).initial, new CoinGame(0.45)), 'risky');
});

test('Game: abstract methods, defaults and playGame', () => {
  assert.throws(() => new Game().actions('A'));
  assert.throws(() => new Game().utility('A', 'MAX'));
  class Countdown extends Game { actions(n) { return [1, 2].filter((k) => k <= n); } }
  assert.ok(new Countdown().terminalTest(0) && !new Countdown().terminalTest(1));
  assert.equal(new Game().toMove({ toMove: 'O' }), 'O');
  // two optimal players reach B1, of utility 3 for MAX
  assert.equal(new Fig52Game().playGame(alphaBetaPlayer, alphaBetaPlayer), 3);
});

test('StochasticGame: abstract methods and chance-driven play', () => {
  const g = new StochasticGame();
  assert.throws(() => g.chances('S'));
  assert.throws(() => g.outcome('S', 'H'));
  assert.throws(() => g.probability('H'));
  const game = new CoinGame(0.5);
  game.rng = mulberry32(1);
  const risky = (gm, s) => (gm.actions(s).includes('risky') ? 'risky' : gm.actions(s)[0]);
  const results = new Set();
  for (let i = 0; i < 50; i++) results.add(game.playGame(risky, (gm, s) => gm.actions(s)[0]));
  assert.deepEqual([...results].sort(), [0, 1]);
});

test('TicTacToe: moves, wins and optimal play is a draw', () => {
  let s = ttt.initial;
  assert.equal(ttt.actions(s).length, 9);
  for (const m of [[1, 1], [1, 2], [2, 2], [1, 3]]) s = ttt.result(s, m);
  assert.equal(ttt.result(s, [1, 1]), s); // illegal move
  s = ttt.result(s, [3, 3]);
  assert.ok(ttt.terminalTest(s));
  assert.equal(ttt.utility(s, 'X'), 1);
  assert.equal(ttt.utility(s, 'O'), -1);
  assert.equal(ttt.playGame(alphaBetaPlayer, alphaBetaPlayer), 0);
});

test('randomPlayer picks legal moves and never beats alpha-beta', () => {
  const rng = mulberry32(42);
  const s = genState('X', [[1, 1]], [[2, 2]]);
  for (let i = 0; i < 20; i++) assert.ok(s.moves.includes(randomPlayer(ttt, s, rng)));
  assert.equal(randomPlayer(ttt, { moves: [] }, rng), null);
  for (let i = 0; i < 5; i++) assert.ok(ttt.playGame(alphaBetaPlayer, (g, st) => randomPlayer(g, st, rng)) >= 0);
});

test('monteCarloTreeSearch finds the winning and the blocking moves', () => {
  const rng = mulberry32(7);
  assert.deepEqual(monteCarloTreeSearch(genState('X', [[1, 1], [3, 3]], [[1, 2], [3, 2]]), ttt, 1000, rng), [2, 2]);
  assert.deepEqual(monteCarloTreeSearch(genState('O', [[1, 1], [3, 1], [3, 3]], [[1, 2], [3, 2]]), ttt, 1000, rng), [2, 2]);
  assert.deepEqual(monteCarloTreeSearch(genState('X', [[1, 1], [3, 1]], [[2, 2], [3, 1]]), ttt, 1000, rng), [1, 3]);
  const mcts = (g, st) => monteCarloTreeSearch(st, g, 1000, rng);
  assert.ok(ttt.playGame(mcts, (g, st) => randomPlayer(g, st, rng)) >= 0);
});

test('edge cases: terminal states, ties, depth 0, sure chances and one-square boards', () => {
  // no move is returned from a state that already ends the game
  const won = genState('O', [[1, 1], [2, 2], [3, 3]], [[1, 2], [1, 3]]);
  won.utility = 1;
  for (const choose of [minmaxDecision, alphaBetaSearch, alphaBetaCutoffSearch, expectMinmax]) {
    assert.equal(choose('B1', f52), null);
  }
  assert.equal(iterativeDeepeningAlphaBetaSearch('B1', f52), null);
  // the won board still has empty squares, so only the terminal test stops the searches
  for (const choose of [minmaxDecision, alphaBetaSearch, alphaBetaCutoffSearch, iterativeDeepeningAlphaBetaSearch]) {
    assert.equal(choose(won, ttt), null);
  }
  assert.equal(monteCarloTreeSearch(won, ttt, 10, mulberry32(1)), null);
  // a game that starts finished asks no player for a move and scores the initial state
  const over = new TicTacToe();
  over.initial = won;
  assert.equal(over.playGame(() => { throw new Error('no move is asked in a finished game'); }), -1);
  // depth limit 0: no depth is searched, so no move is chosen
  assert.equal(iterativeDeepeningAlphaBetaSearch('A', f52, 1, 0), null);
  // on ties the first move is kept
  class Flat extends Fig52Game { utility() { return 0; } }
  assert.equal(minmaxDecision('A', new Flat()), 'a1');
  assert.equal(alphaBetaSearch('A', new Flat()), 'a1');
  // chances of probability 1 and 0 make the coin game deterministic
  assert.equal(expectMinmax(new CoinGame(1).initial, new CoinGame(1)), 'risky');
  assert.equal(expectMinmax(new CoinGame(0).initial, new CoinGame(0)), 'safe');
  // a chance event that ends the game is scored, not searched
  class EndOnTails extends CoinGame {
    outcome(s, c) { return c === 'T' ? { toMove: 'MAX', utility: 0, board: 'over' } : super.outcome(s, c); }
  }
  assert.equal(expectMinmax(new EndOnTails(0.5).initial, new EndOnTails(0.5)), 'risky');
  // one square, one in a row: the first mark wins and it is the only legal move
  const tiny = new TicTacToe(1, 1, 1);
  assert.deepEqual(randomPlayer(tiny, tiny.initial, mulberry32(2)), [1, 1]);
  assert.equal(tiny.playGame((g, s) => randomPlayer(g, s), (g, s) => randomPlayer(g, s)), 1);
  for (const choose of [minmaxDecision, alphaBetaSearch, alphaBetaCutoffSearch, iterativeDeepeningAlphaBetaSearch,
    (s, g) => monteCarloTreeSearch(s, g, 5, mulberry32(3))]) {
    assert.deepEqual(choose(tiny.initial, tiny), [1, 1]);
  }
  // no playouts: the root is expanded and the first legal move is returned
  assert.deepEqual(monteCarloTreeSearch(tiny.initial, tiny, 0), [1, 1]);
  assert.deepEqual(monteCarloTreeSearch(ttt.initial, ttt, 0), [1, 1]);
  // expectiminimax with a single move, and with two moves of equal value (0.4) keeping the first
  class OnlyRisky extends CoinGame { actions(s) { return s.board === 'S' ? ['risky'] : super.actions(s); } }
  assert.equal(expectMinmax(new OnlyRisky(0.1).initial, new OnlyRisky(0.1)), 'risky');
  assert.equal(expectMinmax(new CoinGame(0.4).initial, new CoinGame(0.4)), 'safe');
});
