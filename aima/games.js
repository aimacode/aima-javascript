// Games or adversarial search (Chapter 5).

import { argmax } from './utils.js';

/** A seeded pseudo-random generator of numbers in [0, 1) (mulberry32), for reproducible runs. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomChoice(xs, rng) {
  return xs[Math.floor(rng() * xs.length)];
}

// ______________________________________________________________________________
// Minimax search

/** [Figure 5.3] The best move of the player to move in state, searching all the way to the leaves. */
export function minmaxDecision(state, game) {
  const player = game.toMove(state);
  const maxValue = (s) => {
    if (game.terminalTest(s)) return game.utility(s, player);
    let v = -Infinity;
    for (const a of game.actions(s)) v = Math.max(v, minValue(game.result(s, a)));
    return v;
  };
  const minValue = (s) => {
    if (game.terminalTest(s)) return game.utility(s, player);
    let v = Infinity;
    for (const a of game.actions(s)) v = Math.min(v, maxValue(game.result(s, a)));
    return v;
  };
  if (game.terminalTest(state)) return null; // the game is over: no move
  const actions = game.actions(state);
  return actions.length ? argmax(actions, (a) => minValue(game.result(state, a))) : null;
}

/** [Section 5.5] Expectiminimax: the best move in a stochastic game, averaging over the chance nodes. */
export function expectMinmax(state, game) {
  const player = game.toMove(state);
  const maxValue = (s) => {
    if (game.terminalTest(s)) return game.utility(s, player);
    let v = -Infinity;
    for (const a of game.actions(s)) v = Math.max(v, chanceNode(s, a));
    return v;
  };
  const minValue = (s) => {
    if (game.terminalTest(s)) return game.utility(s, player);
    let v = Infinity;
    for (const a of game.actions(s)) v = Math.min(v, chanceNode(s, a));
    return v;
  };
  const chanceNode = (s, action) => {
    const resState = game.result(s, action);
    if (game.terminalTest(resState)) return game.utility(resState, player);
    let sum = 0;
    for (const chance of game.chances(resState)) {
      const outState = game.outcome(resState, chance);
      const util = game.toMove(outState) === player ? maxValue(outState) : minValue(outState);
      sum += util * game.probability(chance);
    }
    return sum;
  };
  if (game.terminalTest(state)) return null;
  const actions = game.actions(state);
  return actions.length ? argmax(actions, (a) => chanceNode(state, a)) : null;
}

/** [Figure 5.7] Alpha-beta search all the way to the leaves: the best move of the player to move. */
export function alphaBetaSearch(state, game) {
  const player = game.toMove(state);
  const maxValue = (s, alpha, beta) => {
    if (game.terminalTest(s)) return game.utility(s, player);
    let v = -Infinity;
    for (const a of game.actions(s)) {
      v = Math.max(v, minValue(game.result(s, a), alpha, beta));
      if (v >= beta) return v;
      alpha = Math.max(alpha, v);
    }
    return v;
  };
  const minValue = (s, alpha, beta) => {
    if (game.terminalTest(s)) return game.utility(s, player);
    let v = Infinity;
    for (const a of game.actions(s)) {
      v = Math.min(v, maxValue(game.result(s, a), alpha, beta));
      if (v <= alpha) return v;
      beta = Math.min(beta, v);
    }
    return v;
  };
  let bestScore = -Infinity, bestAction = null;
  if (game.terminalTest(state)) return null;
  for (const a of game.actions(state)) {
    const v = minValue(game.result(state, a), bestScore, Infinity);
    if (v > bestScore) { bestScore = v; bestAction = a; }
  }
  return bestAction;
}

/** [Section 5.3] Alpha-beta search cut off at depth d (or by cutoffTest), with evalFn at the cut. */
export function alphaBetaCutoffSearch(state, game, d = 4, cutoffTest = null, evalFn = null) {
  const player = game.toMove(state);
  cutoffTest = cutoffTest || ((s, depth) => depth > d || game.terminalTest(s));
  evalFn = evalFn || ((s) => game.utility(s, player));
  const maxValue = (s, alpha, beta, depth) => {
    if (cutoffTest(s, depth)) return evalFn(s);
    let v = -Infinity;
    for (const a of game.actions(s)) {
      v = Math.max(v, minValue(game.result(s, a), alpha, beta, depth + 1));
      if (v >= beta) return v;
      alpha = Math.max(alpha, v);
    }
    return v;
  };
  const minValue = (s, alpha, beta, depth) => {
    if (cutoffTest(s, depth)) return evalFn(s);
    let v = Infinity;
    for (const a of game.actions(s)) {
      v = Math.min(v, maxValue(game.result(s, a), alpha, beta, depth + 1));
      if (v <= alpha) return v;
      beta = Math.min(beta, v);
    }
    return v;
  };
  let bestScore = -Infinity, bestAction = null;
  if (game.terminalTest(state)) return null;
  for (const a of game.actions(state)) {
    const v = minValue(game.result(state, a), bestScore, Infinity, 1);
    if (v > bestScore) { bestScore = v; bestAction = a; }
  }
  return bestAction;
}

/** [Section 5.3.2] Alpha-beta cut off at depths 1, 2, 3, ...: the move of the deepest search
 * completed when timeLimit seconds have passed or maxDepth is reached. */
export function iterativeDeepeningAlphaBetaSearch(state, game, timeLimit = 1.0, maxDepth = 50, evalFn = null) {
  const start = Date.now();
  let bestAction = null;
  for (let d = 1; d <= maxDepth; d++) {
    bestAction = alphaBetaCutoffSearch(state, game, d, null, evalFn);
    if ((Date.now() - start) / 1000 > timeLimit) break;
  }
  return bestAction;
}

// ______________________________________________________________________________
// Monte Carlo tree search

/** A node of the Monte Carlo search tree: U wins out of N playouts, children mapped to their moves. */
export class MCTNode {
  constructor(parent = null, state = null, U = 0, N = 0) {
    Object.assign(this, { parent, state, U, N });
    this.children = new Map();
  }
}

/** The UCB1 score of node n (infinite for an unvisited node). */
export function ucb(n, C = 1.4) {
  return n.N === 0 ? Infinity : n.U / n.N + C * Math.sqrt(Math.log(n.parent.N) / n.N);
}

/** [Figure 5.11] Choose a move by N iterations of select, expand, simulate and back up;
 * return the move of the most visited child of the root. */
export function monteCarloTreeSearch(state, game, N = 1000, rng = Math.random) {
  const select = (n) => (n.children.size ? select(argmax([...n.children.keys()], (c) => ucb(c))) : n);
  const expand = (n) => {
    if (!n.children.size && !game.terminalTest(n.state)) {
      for (const action of game.actions(n.state)) n.children.set(new MCTNode(n, game.result(n.state, action)), action);
    }
    return select(n);
  };
  const simulate = (s) => {
    const player = game.toMove(s);
    while (!game.terminalTest(s)) s = game.result(s, randomChoice(game.actions(s), rng));
    return -game.utility(s, player);
  };
  const backprop = (n, utility) => {
    if (utility > 0) n.U += utility;
    n.N += 1;
    if (n.parent) backprop(n.parent, -utility);
  };
  const root = new MCTNode(null, state);
  if (game.terminalTest(state)) return null;
  // the root is expanded first, so that with N = 0 playouts (all the moves tied at 0) the
  // first legal move is returned
  expand(root);
  for (let i = 0; i < N; i++) {
    const child = expand(select(root));
    backprop(child, simulate(child.state));
  }
  return root.children.get(argmax([...root.children.keys()], (c) => c.N));
}

// ______________________________________________________________________________
// Players for games

/** A player that chooses a legal move at random. */
export function randomPlayer(game, state, rng = Math.random) {
  const actions = game.actions(state);
  return actions.length ? randomChoice(actions, rng) : null;
}

/** A player that picks its move by full alpha-beta search. */
export function alphaBetaPlayer(game, state) { return alphaBetaSearch(state, game); }

/** A player that picks its move by full minimax search. */
export function minmaxPlayer(game, state) { return minmaxDecision(state, game); }

/** A player for stochastic games that picks its move by expectiminimax. */
export function expectMinmaxPlayer(game, state) { return expectMinmax(state, game); }

/** A player that picks its move by Monte Carlo tree search. */
export function mctsPlayer(game, state) { return monteCarloTreeSearch(state, game); }

// ______________________________________________________________________________
// Games

/** [Section 5.1] A game: subclasses give actions, result and utility (and the initial state);
 * terminalTest defaults to "no moves left" and toMove to the state's toMove field. */
export class Game {
  /** The legal moves in state. */
  actions(state) { throw new Error('not implemented'); }
  /** The state that results from making move in state. */
  result(state, move) { throw new Error('not implemented'); }
  /** The value of the final state to player. */
  utility(state, player) { throw new Error('not implemented'); }
  /** Whether state ends the game. */
  terminalTest(state) { return this.actions(state).length === 0; }
  /** The player whose move it is in state. */
  toMove(state) { return state.toMove; }
  /** Print the state. */
  display(state) { console.log(state); }

  /** Play an n-person, move-alternating game; return the final utility for the first player to
   * move (at once, with no move, when the initial state is terminal). */
  playGame(...players) {
    let state = this.initial;
    if (this.terminalTest(state)) return this.utility(state, this.toMove(this.initial));
    for (;;) {
      for (const player of players) {
        state = this.result(state, player(this, state));
        if (this.terminalTest(state)) return this.utility(state, this.toMove(this.initial));
      }
    }
  }
}

/** [Section 5.5] A game with chance nodes: subclasses also give chances, outcome and probability. */
export class StochasticGame extends Game {
  /** The possible chance events at state. */
  chances(state) { throw new Error('not implemented'); }
  /** The state that results from the chance event at state. */
  outcome(state, chance) { throw new Error('not implemented'); }
  /** The probability of the chance event. */
  probability(chance) { throw new Error('not implemented'); }

  /** Play a stochastic game: a chance event is drawn (with this.rng, if set) before each move. */
  playGame(...players) {
    const rng = this.rng || Math.random;
    let state = this.initial;
    if (this.terminalTest(state)) return this.utility(state, this.toMove(this.initial));
    for (;;) {
      for (const player of players) {
        state = this.outcome(state, randomChoice(this.chances(state), rng));
        state = this.result(state, player(this, state));
        if (this.terminalTest(state)) return this.utility(state, this.toMove(this.initial));
      }
    }
  }
}

/** [Figure 5.2] The two-ply game of the book: MAX moves at A, MIN at B, C and D. */
export class Fig52Game extends Game {
  constructor() {
    super();
    this.succs = {
      A: { a1: 'B', a2: 'C', a3: 'D' }, B: { b1: 'B1', b2: 'B2', b3: 'B3' },
      C: { c1: 'C1', c2: 'C2', c3: 'C3' }, D: { d1: 'D1', d2: 'D2', d3: 'D3' },
    };
    this.utils = { B1: 3, B2: 12, B3: 8, C1: 2, C2: 4, C3: 6, D1: 14, D2: 5, D3: 2 };
    this.initial = 'A';
  }
  actions(state) { return Object.keys(this.succs[state] || {}); }
  result(state, move) { return this.succs[state][move]; }
  utility(state, player) { return player === 'MAX' ? this.utils[state] : -this.utils[state]; }
  terminalTest(state) { return !['A', 'B', 'C', 'D'].includes(state); }
  toMove(state) { return ['B', 'C', 'D'].includes(state) ? 'MIN' : 'MAX'; }
}

/** [Section 5.1] Tic-tac-toe on an h x v board, k in a row to win, X moving first. A state has
 * toMove, a cached utility (1 when X has won, -1 when O has), the board as an object from
 * "x,y" to 'X' or 'O', and the legal moves as [x, y] pairs. */
export class TicTacToe extends Game {
  constructor(h = 3, v = 3, k = 3) {
    super();
    Object.assign(this, { h, v, k });
    const moves = [];
    for (let x = 1; x <= h; x++) for (let y = 1; y <= v; y++) moves.push([x, y]);
    this.initial = { toMove: 'X', utility: 0, board: {}, moves };
  }

  actions(state) { return state.moves; }

  result(state, move) {
    const i = state.moves.findIndex(([x, y]) => x === move[0] && y === move[1]);
    if (i < 0) return state; // an illegal move has no effect
    const board = { ...state.board, [move.join(',')]: state.toMove };
    const moves = state.moves.filter((_, j) => j !== i);
    return {
      toMove: state.toMove === 'X' ? 'O' : 'X',
      utility: this.computeUtility(board, move, state.toMove),
      board, moves,
    };
  }

  utility(state, player) { return player === 'X' ? state.utility : -state.utility; }

  terminalTest(state) { return state.utility !== 0 || state.moves.length === 0; }

  display(state) {
    for (let y = 1; y <= this.v; y++) {
      let line = '';
      for (let x = 1; x <= this.h; x++) line += (state.board[`${x},${y}`] || '.') + ' ';
      console.log(line);
    }
  }

  /** 1 if X wins with this move, -1 if O does, 0 otherwise. */
  computeUtility(board, move, player) {
    const win = [[0, 1], [1, 0], [1, -1], [1, 1]].some((d) => this.kInRow(board, move, player, d));
    return win ? (player === 'X' ? 1 : -1) : 0;
  }

  /** Whether there is a line of k marks of player through move along direction [dx, dy]. */
  kInRow(board, move, player, [dx, dy]) {
    let n = 0;
    let [x, y] = move;
    while (board[`${x},${y}`] === player) { n++; x += dx; y += dy; }
    [x, y] = move;
    while (board[`${x},${y}`] === player) { n++; x -= dx; y -= dy; }
    return n - 1 >= this.k;
  }
}
