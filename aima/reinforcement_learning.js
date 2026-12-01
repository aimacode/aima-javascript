// Reinforcement learning (chapter 22): passive agents (direct utility estimation, adaptive
// dynamic programming, temporal differences) and active ones (exploratory ADP,
// Q-learning, SARSA). States and actions may be arrays: tables are keyed by String().

import { alphaBetaCutoffSearch } from './games.js';

const key = (s) => String(s);
const saKey = (s, a) => `${s}|${a}`;

// ______________________________________________________________________________
// A minimal Markov decision process (the mdp module has the full one).

export const EAST = [1, 0], NORTH = [0, 1], WEST = [-1, 0], SOUTH = [0, -1];
const orientations = [EAST, NORTH, WEST, SOUTH];
const turn = (heading, inc) => orientations[(orientations.findIndex((o) => key(o) === key(heading)) + inc + 4) % 4];

/** A Markov decision process with states, actions, rewards R(s) and transitions T(s, a) = [[p, s1], ...]. */
export class MDP {
  constructor({ init, actlist, terminals, states, reward, transitions, gamma = 0.9 }) {
    Object.assign(this, { init, actlist, terminals, states, gamma });
    this.reward = new Map(reward ?? states.map((s) => [key(s), 0]));
    this.transitions = transitions;
  }

  R(s) { return this.reward.get(key(s)) ?? 0; }
  T(s, a) { return a ? this.transitions(s, a) : [[0, s]]; }
  isTerminal(s) { return this.terminals.some((t) => key(t) === key(s)); }
  actions(s) { return this.isTerminal(s) ? [null] : this.actlist; }
}

/**
 * [Figure 17.1] A grid MDP: grid is a list of rows of rewards, top row first, null for an
 * obstacle; an action moves as intended with probability 0.8 and at right angles with 0.1.
 */
export class GridMDP extends MDP {
  constructor(grid, terminals, init = [0, 0], gamma = 0.9) {
    const rows = [...grid].reverse(), states = [], reward = [];
    rows.forEach((row, y) => row.forEach((r, x) => {
      if (r !== null) { states.push([x, y]); reward.push([key([x, y]), r]); }
    }));
    const valid = new Set(states.map(key));
    const go = (s, d) => { const s1 = [s[0] + d[0], s[1] + d[1]]; return valid.has(key(s1)) ? s1 : s; };
    super({ init, actlist: orientations, terminals, states, reward, gamma,
      transitions: (s, a) => [[0.8, go(s, a)], [0.1, go(s, turn(a, -1))], [0.1, go(s, turn(a, 1))]] });
  }
}

/** [Figure 17.1] The 4x3 world of the book. */
export function sequentialDecisionEnvironment() {
  return new GridMDP([[-0.04, -0.04, -0.04, +1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]],
    [[3, 2], [3, 1]]);
}

/** [Figure 17.4] Value iteration: the utility of every state, as a Map keyed by String(state). */
export function valueIteration(mdp, epsilon = 0.001) {
  let U1 = new Map(mdp.states.map((s) => [key(s), 0]));
  for (;;) {
    const U = new Map(U1);
    let delta = 0;
    for (const s of mdp.states) {
      const best = Math.max(...mdp.actions(s).map((a) => mdp.T(s, a).reduce((t, [p, s1]) => t + p * U.get(key(s1)), 0)));
      U1.set(key(s), mdp.R(s) + mdp.gamma * best);
      delta = Math.max(delta, Math.abs(U1.get(key(s)) - U.get(key(s))));
    }
    if (delta <= epsilon * (1 - mdp.gamma) / mdp.gamma) return U;
  }
}

/** [Section 17.2.2] k sweeps of simplified Bellman updates for the fixed policy pi (a Map). */
export function policyEvaluation(pi, U, mdp, k = 20) {
  for (let i = 0; i < k; i++) {
    for (const s of mdp.states) {
      U.set(key(s), mdp.R(s) + mdp.gamma * mdp.T(s, pi.get(key(s))).reduce((t, [p, s1]) => t + p * (U.get(key(s1)) ?? 0), 0));
    }
  }
  return U;
}

/** An MDP whose transition model P is learned from the observed outcomes. */
class ModelMDP extends MDP {
  constructor(mdp) {
    super({ init: mdp.init, actlist: mdp.actlist, terminals: mdp.terminals, states: mdp.states, gamma: mdp.gamma });
    this.P = new Map();
  }

  T(s, a) {
    const outcomes = this.P.get(saKey(s, a));
    return outcomes ? [...outcomes.values()].map(([p, s1]) => [p, s1]) : [];
  }

  learn(s, a, Nsa, Ns1sa) {
    const outcomes = this.P.get(saKey(s, a)) ?? new Map();
    for (const [k, [n, s1]] of Ns1sa.get(saKey(s, a))) outcomes.set(k, [n / Nsa.get(saKey(s, a)), s1]);
    this.P.set(saKey(s, a), outcomes);
  }
}

function countOutcome(Nsa, Ns1sa, s, a, s1) {
  Nsa.set(saKey(s, a), (Nsa.get(saKey(s, a)) ?? 0) + 1);
  const outcomes = Ns1sa.get(saKey(s, a)) ?? new Map();
  outcomes.set(key(s1), [(outcomes.get(key(s1))?.[0] ?? 0) + 1, s1]);
  Ns1sa.set(saKey(s, a), outcomes);
}

const asPolicy = (pi) => (pi instanceof Map ? pi : new Map(Object.entries(pi)));

/**
 * [Section 22.2.1] Passive agent by direct utility estimation: after each trial, the
 * reward-to-go observed from every visited state is averaged into U (call estimateU).
 */
export class PassiveDUEAgent {
  constructor(pi, mdp) {
    this.pi = asPolicy(pi);
    this.mdp = mdp;
    this.U = new Map();
    this.s = this.a = null;
    this.sHistory = [];
    this.rHistory = [];
  }

  program([s1, r1]) {
    this.sHistory.push(s1);
    this.rHistory.push(r1);
    if (this.mdp.isTerminal(s1)) this.s = this.a = null;
    else { this.s = s1; this.a = this.pi.get(key(s1)); }
    return this.a;
  }

  /** Update U from the trial just ended and clear the history. */
  estimateU() {
    if (this.a !== null) throw new Error('The MDP is not in a terminal state');
    const sums = new Map();
    this.sHistory.forEach((s, i) => {
      const togo = this.rHistory.slice(i).reduce((a, b) => a + b, 0);
      const [t, n] = sums.get(key(s)) ?? [0, 0];
      sums.set(key(s), [t + togo, n + 1]);
    });
    this.sHistory = [];
    this.rHistory = [];
    for (const [k, [t, n]] of sums) this.U.set(k, this.U.has(k) ? (this.U.get(k) + t / n) / 2 : t / n);
    return this.U;
  }
}

/**
 * [Figure 22.2] Passive ADP agent: learns the transition model of the fixed policy from the
 * observed outcomes and solves its Bellman equations by policy evaluation.
 */
export class PassiveADPAgent {
  constructor(pi, mdp) {
    this.pi = asPolicy(pi);
    this.mdp = new ModelMDP(mdp);
    this.U = new Map();
    this.Nsa = new Map();
    this.Ns1sa = new Map();
    this.s = this.a = null;
    this.visited = new Set();
  }

  program([s1, r1]) {
    const mdp = this.mdp;
    if (!this.visited.has(key(s1))) {
      this.U.set(key(s1), r1);
      mdp.reward.set(key(s1), r1);
      this.visited.add(key(s1));
    }
    if (this.s !== null) {
      countOutcome(this.Nsa, this.Ns1sa, this.s, this.a, s1);
      mdp.learn(this.s, this.a, this.Nsa, this.Ns1sa);
    }
    this.U = policyEvaluation(this.pi, this.U, mdp);
    if (mdp.isTerminal(s1)) this.s = this.a = null;
    else { this.s = s1; this.a = this.pi.get(key(s1)); }
    return this.a;
  }
}

/**
 * [Section 22.3.1] Exploratory ADP agent: learns the model like the passive one and acts
 * greedily on optimistic utilities U+, the exploration function f giving Rplus to the
 * actions tried fewer than Ne times; U+ is updated by k sweeps of value iteration.
 */
export class ExploratoryADPAgent {
  constructor(mdp, Ne, Rplus, k = 20) {
    this.mdp = new ModelMDP(mdp);
    Object.assign(this, { Ne, Rplus, k });
    this.U = new Map();
    this.Nsa = new Map();
    this.Ns1sa = new Map();
    this.s = this.a = null;
    this.visited = new Map();
  }

  f(u, n) { return n < this.Ne ? this.Rplus : u; }

  expectedUtility(s, a) {
    return this.mdp.T(s, a).reduce((t, [p, s1]) => t + p * (this.U.get(key(s1)) ?? this.Rplus), 0);
  }

  bestAction(s) {
    let best = null, bestValue = -Infinity;
    for (const a of this.mdp.actions(s)) {
      const v = this.f(this.expectedUtility(s, a), this.Nsa.get(saKey(s, a)) ?? 0);
      if (v > bestValue) { bestValue = v; best = a; }
    }
    return [best, bestValue];
  }

  program([s1, r1]) {
    const mdp = this.mdp;
    if (!this.visited.has(key(s1))) { mdp.reward.set(key(s1), r1); this.visited.set(key(s1), s1); }
    if (this.s !== null) {
      countOutcome(this.Nsa, this.Ns1sa, this.s, this.a, s1);
      mdp.learn(this.s, this.a, this.Nsa, this.Ns1sa);
    }
    for (let i = 0; i < this.k; i++) {
      for (const s of this.visited.values()) {
        this.U.set(key(s), mdp.isTerminal(s) ? mdp.R(s) : mdp.R(s) + mdp.gamma * this.bestAction(s)[1]);
      }
    }
    if (mdp.isTerminal(s1)) this.s = this.a = null;
    else { this.s = s1; this.a = this.bestAction(s1)[0]; }
    return this.a;
  }
}

/**
 * [Figure 22.4] Passive TD agent: after each transition, U(s) moves towards
 * r + gamma U(s') by the step size alpha(Ns[s]).
 */
export class PassiveTDAgent {
  constructor(pi, mdp, alpha) {
    this.pi = asPolicy(pi);
    this.mdp = mdp;
    this.U = new Map(mdp.states.map((s) => [key(s), 0]));
    this.Ns = new Map(mdp.states.map((s) => [key(s), 0]));
    this.s = this.a = this.r = null;
    this.gamma = mdp.gamma;
    this.alpha = alpha ?? ((n) => 1 / (1 + n));
  }

  program([s1, r1]) {
    const { U, Ns } = this;
    if (!Ns.get(key(s1))) U.set(key(s1), r1);
    if (this.s !== null) {
      const k = key(this.s);
      Ns.set(k, Ns.get(k) + 1);
      U.set(k, U.get(k) + this.alpha(Ns.get(k)) * (this.r + this.gamma * U.get(key(s1)) - U.get(k)));
    }
    if (this.mdp.isTerminal(s1)) this.s = this.a = this.r = null;
    else { this.s = s1; this.a = this.pi.get(key(s1)); this.r = r1; }
    return this.a;
  }
}

/**
 * [Figure 22.8] Exploratory Q-learning agent: learns Q(s, a) without a model, acting on
 * the exploration function f, which returns Rplus until (s, a) has been tried Ne times.
 * Q is a Map keyed by `${state}|${action}`.
 */
export class QLearningAgent {
  constructor(mdp, Ne, Rplus, alpha) {
    this.mdp = mdp;
    this.gamma = mdp.gamma;
    Object.assign(this, { Ne, Rplus });
    this.Q = new Map();
    this.Nsa = new Map();
    this.s = this.a = this.r = null;
    this.alpha = alpha ?? ((n) => 1 / (1 + n));
  }

  f(u, n) { return n < this.Ne ? this.Rplus : u; }

  q(s, a) { return this.Q.get(saKey(s, a)) ?? 0; }

  n(s, a) { return this.Nsa.get(saKey(s, a)) ?? 0; }

  actionsInState(s) { return this.mdp.actions(s); }

  explore(s1) {
    let best = null, bestValue = -Infinity;
    for (const a1 of this.actionsInState(s1)) {
      const v = this.f(this.q(s1, a1), this.n(s1, a1));
      if (v > bestValue) { bestValue = v; best = a1; }
    }
    return best;
  }

  update(target) {
    const { s, a, r } = this;
    if (s === null) return;
    this.Nsa.set(saKey(s, a), this.n(s, a) + 1);
    this.Q.set(saKey(s, a), this.q(s, a) + this.alpha(this.n(s, a)) * (r + this.gamma * target - this.q(s, a)));
  }

  /** Remember s', r' and a' for the next step, or forget them at the end of a trial. */
  advance(s1, r1, a1) {
    if (this.mdp.isTerminal(s1)) this.s = this.a = this.r = null;
    else { this.s = s1; this.r = r1; this.a = a1; }
    return this.a;
  }

  program([s1, r1]) {
    if (this.mdp.isTerminal(s1)) this.Q.set(saKey(s1, null), r1);
    this.update(Math.max(...this.actionsInState(s1).map((a1) => this.q(s1, a1))));
    return this.advance(s1, r1, this.explore(s1));
  }
}

/**
 * [Section 22.3.3] SARSA: as Q-learning, but the update bootstraps on the Q-value of the
 * action a' that the exploration policy actually takes in s' (on-policy).
 */
export class SARSALearningAgent extends QLearningAgent {
  program([s1, r1]) {
    if (this.mdp.isTerminal(s1)) this.Q.set(saKey(s1, null), r1);
    const a1 = this.explore(s1);
    this.update(this.q(s1, a1));
    return this.advance(s1, r1, a1);
  }
}

/** Run one trial of the agent in the MDP from its initial state until the agent returns no action. */
export function runSingleTrial(agent, mdp, rng = Math.random) {
  let state = mdp.init;
  for (;;) {
    const action = agent.program([state, mdp.R(state)]);
    if (action === null || action === undefined) return;
    const x = rng();
    let cumulative = 0, next = state;
    for (const [p, s1] of mdp.T(state, action)) {
      cumulative += p;
      next = s1;
      if (x < cumulative) break;
    }
    state = next;
  }
}

// ______________________________________________________________________________
// Exercise 21.9: TD learning of an evaluation function by self-play

/**
 * Features of a tic-tac-toe state, for an evaluation from the point of view of X: the number
 * of lines holding one X and no O, and one O and no X; who holds the centre; and the number of
 * lines holding two X and no O, and two O and no X, counted apart when X and when O is to move.
 */
export function ticTacToeFeatures(state) {
  const lines = [];
  for (let i = 1; i <= 3; i++) {
    lines.push([1, 2, 3].map((x) => [x, i]), [1, 2, 3].map((y) => [i, y]));
  }
  lines.push([1, 2, 3].map((i) => [i, i]), [1, 2, 3].map((i) => [i, 4 - i]));
  const f = Array(8).fill(0), turn = state.toMove === 'X' ? 0 : 2;
  for (const line of lines) {
    const marks = line.map((sq) => state.board[sq.join(',')]);
    const x = marks.filter((m) => m === 'X').length, o = marks.filter((m) => m === 'O').length;
    if (x === 1 && o === 0) f[0] += 1;
    else if (x === 0 && o === 1) f[1] += 1;
    else if (x === 2 && o === 0) f[4 + turn] += 1;
    else if (x === 0 && o === 2) f[5 + turn] += 1;
  }
  f[2] = state.board['2,2'] === 'X' ? 1 : 0;
  f[3] = state.board['2,2'] === 'O' ? 1 : 0;
  return f;
}

/** The utility of a state for the first player: the true one if terminal, weights . features(state) otherwise. */
export function linearEvaluation(game, weights, features, state) {
  if (game.terminalTest(state)) return game.utility(state, game.toMove(game.initial));
  return features(state).reduce((s, x, i) => s + weights[i] * x, 0);
}

/**
 * A player that chooses its move by alpha-beta search cut off after depth replies (with depth 0
 * it looks one move ahead), evaluating states with the linear function from its point of view.
 */
export function linearEvaluationPlayer(weights, features, depth = 0) {
  return (game, state) => {
    const sign = game.toMove(state) === game.toMove(game.initial) ? 1 : -1;
    const evaluate = (s) => sign * linearEvaluation(game, weights, features, s);
    if (depth === 0) {
      let best = null, bestValue = -Infinity;
      for (const move of game.actions(state)) {
        const v = evaluate(game.result(state, move));
        if (v > bestValue) { best = move; bestValue = v; }
      }
      return best;
    }
    return alphaBetaCutoffSearch(state, game, depth, null, evaluate);
  };
}

/**
 * [Exercise 21.9] Two agents sharing one linear evaluation play each other, and after every move
 * the weights take the TD step of a linear approximator (gamma = 1) towards the value of the next
 * state: theta_i += alpha (U(s') - U(s)) f_i(s), where a final state has its true utility. Each
 * agent moves greedily, or at random with probability epsilon. Returns the weights.
 */
export function tdSelfPlay(game, features, { episodes = 2000, alpha = 0.01, epsilon = 0.1, weights = null, rng = Math.random } = {}) {
  weights = weights ? [...weights] : features(game.initial).map(() => 0);
  for (let e = 0; e < episodes; e++) {
    let state = game.initial;
    while (!game.terminalTest(state)) {
      const moves = game.actions(state);
      const move = rng() < epsilon ? moves[Math.floor(rng() * moves.length)] : linearEvaluationPlayer(weights, features)(game, state);
      const next = game.result(state, move), f = features(state);
      const delta = linearEvaluation(game, weights, features, next) - linearEvaluation(game, weights, features, state);
      weights = weights.map((w, i) => w + alpha * delta * f[i]);
      state = next;
    }
  }
  return weights;
}
