import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, minmaxDecision, expectMinmax, alphaBetaSearch, alphaBetaCutoffSearch, randomPlayer,
  Game, StochasticGame, Fig52Game, TicTacToe,
} from '../games.js';

/** The exact minimax value of state to player, searching to the leaves. */
function minimaxValue(game, state, player) {
  if (game.terminalTest(state)) return game.utility(state, player);
  const vs = game.actions(state).map((a) => minimaxValue(game, game.result(state, a), player));
  return game.toMove(state) === player ? Math.max(...vs) : Math.min(...vs);
}

/** A tic-tac-toe state with the given marks and player to move. */
function genState(toMove, xs, os, h = 3, v = 3) {
  const board = {};
  for (const p of xs) board[p.join(',')] = 'X';
  for (const p of os) board[p.join(',')] = 'O';
  const moves = [];
  for (let x = 1; x <= h; x++) for (let y = 1; y <= v; y++) if (!board[`${x},${y}`]) moves.push([x, y]);
  return { toMove, utility: 0, board, moves };
}

/** Pursuit-evasion on an undirected unit-cost map: P moves first, the game ends when P and E
 * meet (payoff to P minus the number of moves) or after maxDepth moves (payoff -(maxDepth + 1)). */
class PursuitEvasion extends Game {
  constructor(edges, p, e, maxDepth) {
    super();
    this.nbrs = {};
    for (const [a, b] of edges) {
      (this.nbrs[a] ||= []).push(b);
      (this.nbrs[b] ||= []).push(a);
    }
    this.maxDepth = maxDepth;
    this.initial = { p, e, toMove: 'P', depth: 0 };
  }
  actions(s) { return this.terminalTest(s) ? [] : this.nbrs[s.toMove === 'P' ? s.p : s.e]; }
  result(s, n) {
    return s.toMove === 'P' ? { ...s, p: n, toMove: 'E', depth: s.depth + 1 }
      : { ...s, e: n, toMove: 'P', depth: s.depth + 1 };
  }
  terminalTest(s) { return s.p === s.e || s.depth >= this.maxDepth; }
  utility(s, player) {
    const u = s.p === s.e ? -s.depth : -(this.maxDepth + 1);
    return player === 'P' ? u : -u;
  }
}

// 5-Adversarial-Search/ex_3
test('ch05_ex3: pursuit-evasion, alpha-beta and minimax agree; on a tree the pursuer always catches', () => {
  const cyclic = new PursuitEvasion([['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a'], ['b', 'e'], ['e', 'd']], 'b', 'd', 7);
  const path = new PursuitEvasion([['a', 'b'], ['b', 'c'], ['c', 'd'], ['c', 'e']], 'a', 'd', 9);
  for (const g of [cyclic, path]) {
    const root = minimaxValue(g, g.initial, 'P');
    for (const choose of [minmaxDecision, alphaBetaSearch]) {
      assert.equal(minimaxValue(g, g.result(g.initial, choose(g.initial, g)), 'P'), root);
    }
  }
  // on the tree map the pursuer catches the evader within the bound
  assert.ok(minimaxValue(path, path.initial, 'P') > -(path.maxDepth + 1));
});

// 5-Adversarial-Search/ex_7
test('ch05_ex7: against any random MIN policy, minimax play gets at least the minimax value', () => {
  const rng = mulberry32(5);
  const ttt = new TicTacToe();
  ttt.initial = genState('X', [[1, 1]], [[2, 1]]);
  const rootT = minimaxValue(ttt, ttt.initial, 'X');
  const f52 = new Fig52Game();
  const rootF = minimaxValue(f52, f52.initial, 'MAX');
  for (let i = 0; i < 10; i++) {
    const randomMin = (g, s) => randomPlayer(g, s, rng);
    assert.ok(ttt.playGame((g, s) => minmaxDecision(s, g), randomMin) >= rootT);
    assert.ok(f52.playGame((g, s) => minmaxDecision(s, g), randomMin) >= rootF);
  }
});

/** A game on 1..n: A starts on 1, B on n, each moves to an open adjacent square or jumps over
 * the other token; A reaching n is worth +1 to A, B reaching 1 is worth -1. */
class LineGame extends Game {
  constructor(n) { super(); this.n = n; this.initial = { a: 1, b: n, toMove: 'A' }; }
  actions(s) {
    if (this.terminalTest(s)) return [];
    const [me, other] = s.toMove === 'A' ? [s.a, s.b] : [s.b, s.a];
    const moves = [];
    for (const d of [-1, 1]) {
      let to = me + d;
      if (to === other) to += d;
      if (to >= 1 && to <= this.n) moves.push(to);
    }
    return moves;
  }
  result(s, to) { return s.toMove === 'A' ? { ...s, a: to, toMove: 'B' } : { ...s, b: to, toMove: 'A' }; }
  terminalTest(s) { return s.a === this.n || s.b === 1; }
  utility(s, player) { const u = s.a === this.n ? 1 : -1; return player === 'A' ? u : -u; }
}

/** The value to A of every state reachable in a game with loops, by retrograde analysis
 * (states never resolved are draws by endless play, value 0). */
function loopAwareValue(game) {
  const key = (s) => JSON.stringify(s);
  const states = new Map(), stack = [game.initial];
  while (stack.length) {
    const s = stack.pop();
    if (states.has(key(s))) continue;
    states.set(key(s), s);
    for (const a of game.actions(s)) stack.push(game.result(s, a));
  }
  const value = new Map();
  for (const [k, s] of states) if (game.terminalTest(s)) value.set(k, game.utility(s, 'A'));
  for (let changed = true; changed;) {
    changed = false;
    for (const [k, s] of states) {
      if (value.has(k)) continue;
      const vs = game.actions(s).map((a) => value.get(key(game.result(s, a))));
      const good = s.toMove === 'A' ? 1 : -1;
      if (vs.includes(good)) value.set(k, good);
      else if (vs.every((v) => v === -good)) value.set(k, -good);
      else continue;
      changed = true;
    }
  }
  return value.get(key(game.initial)) ?? 0;
}

// 5-Adversarial-Search/ex_8
test('ch05_ex8: the n-square line game is won by A for even n and lost for odd n', () => {
  for (let n = 3; n <= 8; n++) assert.equal(loopAwareValue(new LineGame(n)), n % 2 === 0 ? 1 : -1, `n = ${n}`);
});

/** 3X2 + X1 - (3O2 + O1) on a 3x3 tic-tac-toe board, +-100 when a side has three in a row. */
function evalXO(s) {
  if (s.utility) return 100 * s.utility;
  const lines = [];
  for (let i = 1; i <= 3; i++) {
    lines.push([[i, 1], [i, 2], [i, 3]], [[1, i], [2, i], [3, i]]);
  }
  lines.push([[1, 1], [2, 2], [3, 3]], [[1, 3], [2, 2], [3, 1]]);
  let e = 0;
  for (const line of lines) {
    const marks = line.map((p) => s.board[p.join(',')]);
    const x = marks.filter((m) => m === 'X').length, o = marks.filter((m) => m === 'O').length;
    if (o === 0 && x) e += x === 2 ? 3 : x === 1 ? 1 : 0;
    if (x === 0 && o) e -= o === 2 ? 3 : o === 1 ? 1 : 0;
  }
  return e;
}

// 5-Adversarial-Search/ex_9
test('ch05_ex9: depth-2 alpha-beta with the X1/X2/O1/O2 evaluation, and the count of games', () => {
  const ttt = new TicTacToe();
  const s0 = ttt.initial;
  // depth-2 minimax: the value of each first move is the minimum over O's replies
  const backed = (a) => Math.min(...ttt.actions(ttt.result(s0, a)).map((b) => evalXO(ttt.result(ttt.result(s0, a), b))));
  const best = Math.max(...ttt.actions(s0).map(backed));
  const move = alphaBetaCutoffSearch(s0, ttt, 1, null, evalXO);
  assert.equal(backed(move), best);
  assert.deepEqual(move, [2, 2]);
  // the number of distinct games, counted by full enumeration (memoised on the board)
  const memo = new Map();
  const count = (s) => {
    if (ttt.terminalTest(s)) return [1, s.utility > 0 ? 1 : 0, s.utility < 0 ? 1 : 0];
    const k = JSON.stringify(Object.entries(s.board).sort());
    if (memo.has(k)) return memo.get(k);
    const r = [0, 0, 0];
    for (const a of ttt.actions(s)) count(ttt.result(s, a)).forEach((c, i) => { r[i] += c; });
    memo.set(k, r);
    return r;
  };
  assert.deepEqual(count(s0), [255168, 131184, 77904]);
});

// 5-Adversarial-Search/ex_10
test('ch05_ex10: with no winning sets the game tree has sum over k of N!/(N-k)! nodes', () => {
  for (let N = 1; N <= 6; N++) {
    const g = new TicTacToe(N, 1, N + 1); // no line can ever be long enough
    const nodes = (s) => 1 + g.actions(s).reduce((t, a) => t + (g.terminalTest(s) ? 0 : nodes(g.result(s, a))), 0);
    let expected = 0, term = 1;
    for (let k = 0; k <= N; k++) { expected += term; term *= N - k; }
    assert.equal(nodes(g.initial), expected, `N = ${N}`);
  }
});

// 5-Adversarial-Search/ex_11
test('ch05_ex11: alpha-beta cutoff search backs up the depth-limited minimax value in any move order', () => {
  const evalFn = (player) => (s) => {
    if (s.utility) return 100 * (player === 'X' ? s.utility : -s.utility);
    let e = 0;
    for (const [k, m] of Object.entries(s.board)) {
      const [x, y] = k.split(',').map(Number);
      e += ((x * 7 + y * 3) % 5) * (m === player ? 1 : -1);
    }
    return e;
  };
  /** Depth-limited minimax with the cutoff convention of alphaBetaCutoffSearch. */
  const dlValue = (g, s, depth, d, player, ev) => {
    if (depth > d || g.terminalTest(s)) return ev(s);
    const vs = g.actions(s).map((a) => dlValue(g, g.result(s, a), depth + 1, d, player, ev));
    return g.toMove(s) === player ? Math.max(...vs) : Math.min(...vs);
  };
  class Reversed extends TicTacToe { actions(s) { return [...s.moves].reverse(); } }
  const cases = [
    [new TicTacToe(4, 4, 3), new Reversed(4, 4, 3), genState('X', [[2, 2], [1, 1]], [[2, 3], [4, 4]], 4, 4)],
    [new TicTacToe(5, 5, 4), new Reversed(5, 5, 4), genState('O', [[3, 3], [3, 4], [2, 2]], [[1, 1], [4, 4]], 5, 5)],
  ];
  for (const [g, rev, s] of cases) {
    const player = s.toMove, ev = evalFn(player), d = 2;
    const root = Math.max(...g.actions(s).map((a) => dlValue(g, g.result(s, a), 1, d, player, ev)));
    for (const game of [g, rev]) {
      const a = alphaBetaCutoffSearch(s, game, d, null, ev);
      assert.equal(dlValue(g, g.result(s, a), 1, d, player, ev), root);
    }
  }
});

/** An explicit game tree with chance nodes as a StochasticGame: max/min nodes have children,
 * chance nodes [probability, child] outcomes, leaves a value to MAX. */
class ChanceTree extends StochasticGame {
  constructor(root) { super(); this.initial = root; }
  actions(s) { return s.children ? s.children.map((_, i) => i) : []; }
  result(s, i) { return s.children[i]; }
  terminalTest(s) { return s.type === 'leaf'; }
  utility(s, player) { return player === 'MAX' ? s.value : -s.value; }
  toMove(s) { return s.type === 'min' ? 'MIN' : 'MAX'; }
  chances(s) { return s.outcomes; }
  outcome(s, c) { return c[1]; }
  probability(c) { return c[0]; }
}

const leaf = (value) => ({ type: 'leaf', value });
const chance = (...outcomes) => ({ type: 'chance', outcomes });
const maxN = (...children) => ({ type: 'max', children });
const minN = (...children) => ({ type: 'min', children });

/** The expectiminimax value of a node, by plain recursion. */
function emmValue(n) {
  if (n.type === 'leaf') return n.value;
  if (n.type === 'chance') return n.outcomes.reduce((t, [p, c]) => t + p * emmValue(c), 0);
  const vs = n.children.map(emmValue);
  return n.type === 'max' ? Math.max(...vs) : Math.min(...vs);
}

/** *-alpha-beta (Ballard's Star1): expectiminimax with alpha-beta windows carried through the
 * chance nodes thanks to the leaf bounds [L, U]; counter.leaves counts the evaluated leaves. */
function star1(n, alpha, beta, L, U, counter) {
  if (n.type === 'leaf') { counter.leaves++; return n.value; }
  if (n.type === 'max') {
    let v = -Infinity;
    for (const c of n.children) {
      v = Math.max(v, star1(c, Math.max(alpha, v), beta, L, U, counter));
      if (v >= beta) return v;
    }
    return v;
  }
  if (n.type === 'min') {
    let v = Infinity;
    for (const c of n.children) {
      v = Math.min(v, star1(c, alpha, Math.min(beta, v), L, U, counter));
      if (v <= alpha) return v;
    }
    return v;
  }
  // rest(R, X) is R * X, the bound on the unseen outcomes, with 0 when none is left
  const rest = (R, X) => (R === 0 ? 0 : R * X);
  let A = 0;
  for (let i = 0; i < n.outcomes.length; i++) {
    const [p, c] = n.outcomes[i];
    const R = n.outcomes.slice(i + 1).reduce((t, [q]) => t + q, 0);
    const lo = (alpha - A - rest(R, U)) / p, hi = (beta - A - rest(R, L)) / p;
    A += p * star1(c, Math.max(lo, L), Math.min(hi, U), L, U, counter);
    if (A + rest(R, U) <= alpha) return A + rest(R, U);
    if (A + rest(R, L) >= beta) return A + rest(R, L);
  }
  return A;
}

// 5-Adversarial-Search/ex_18
test('ch05_ex18: expectiminimax on the trivial chance game, and pruning with bounded leaves', () => {
  const half = (a, b) => chance([0.5, a], [0.5, b]);
  const tree = maxN(half(minN(leaf(2), leaf(2)), minN(leaf(1), leaf(2))),
    half(minN(leaf(0), leaf(2)), minN(leaf(-1), leaf(0))));
  const game = new ChanceTree(tree);
  const values = tree.children.map(emmValue);
  assert.equal(expectMinmax(tree, game), values.indexOf(Math.max(...values)));
  const free = { leaves: 0 }, bounded = { leaves: 0 };
  assert.equal(star1(tree, -Infinity, Infinity, -Infinity, Infinity, free), emmValue(tree));
  assert.equal(star1(tree, -Infinity, Infinity, -2, 2, bounded), emmValue(tree));
  // without bounds only the eighth leaf is pruned (by the min node), with values in [-2, 2] more are
  assert.equal(free.leaves, 7);
  assert.ok(bounded.leaves < 7);
});

/** A seeded random tree: max over chance over min over chance over leaves in [-1, 1]. */
function randomChanceTree(rng, b = 3) {
  const probs = () => { const w = Array.from({ length: 2 }, () => rng() + 0.1); const t = w[0] + w[1]; return w.map((x) => x / t); };
  const ch = (mk) => { const [p, q] = probs(); return chance([p, mk()], [q, mk()]); };
  const lf = () => leaf(Math.round((rng() * 2 - 1) * 100) / 100);
  const mn = () => minN(...Array.from({ length: b }, () => ch(lf)));
  return maxN(...Array.from({ length: b }, () => ch(mn)));
}

// 5-Adversarial-Search/ex_19
test('ch05_ex19: *-alpha-beta returns the expectiminimax value evaluating no more leaves', () => {
  const rng = mulberry32(19);
  for (let i = 0; i < 20; i++) {
    const t = randomChanceTree(rng);
    const full = { leaves: 0 }, pruned = { leaves: 0 };
    const exact = star1(t, -Infinity, Infinity, -Infinity, Infinity, full);
    assert.ok(Math.abs(exact - emmValue(t)) < 1e-12);
    assert.ok(Math.abs(star1(t, -Infinity, Infinity, -1, 1, pruned) - exact) < 1e-12);
    assert.ok(pruned.leaves <= full.leaves);
  }
});

// 5-Adversarial-Search/ex_20
test('ch05_ex20: a positive linear transformation of the leaves keeps the expectiminimax move', () => {
  const rng = mulberry32(20);
  const transform = (n, a, b) => (n.type === 'leaf' ? leaf(a * n.value + b)
    : n.type === 'chance' ? chance(...n.outcomes.map(([p, c]) => [p, transform(c, a, b)]))
      : { type: n.type, children: n.children.map((c) => transform(c, a, b)) });
  for (let i = 0; i < 20; i++) {
    const t = randomChanceTree(rng);
    const move = expectMinmax(t, new ChanceTree(t));
    const a = 0.1 + rng() * 5, b = rng() * 20 - 10;
    const t2 = transform(t, a, b);
    assert.equal(expectMinmax(t2, new ChanceTree(t2)), move);
  }
});
