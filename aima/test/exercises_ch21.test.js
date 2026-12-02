import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MDP, GridMDP, sequentialDecisionEnvironment, valueIteration, policyEvaluation, PassiveDUEAgent, PassiveADPAgent,
  PassiveTDAgent, QLearningAgent, runSingleTrial, NORTH, SOUTH, EAST, WEST,
} from '../reinforcement_learning.js';
import { mulberry32 } from '../mdp.js';
import { ticTacToeFeatures, linearEvaluationPlayer, tdSelfPlay } from '../reinforcement_learning.js';
import { TicTacToe } from '../games.js';

const key = String;
const mdp = sequentialDecisionEnvironment();

/** The greedy policy (a Map keyed by String(state)) for the utilities U. */
function greedyPolicy(m, U) {
  return new Map(m.states.map((s) => {
    let best = null, bestV = -Infinity;
    for (const a of m.actions(s)) {
      const v = a === null ? 0 : m.T(s, a).reduce((t, [p, s1]) => t + p * U.get(key(s1)), 0);
      if (best === null || v > bestV) { best = a; bestV = v; }
    }
    return [key(s), best];
  }));
}

const optimal = greedyPolicy(mdp, valueIteration(mdp, 1e-6));

// 21-Reinforcement-Learning/ex_1
test('ch21_ex1: ADP, TD and direct estimation learn the utilities of the optimal 4x3 policy', () => {
  const truth = policyEvaluation(optimal, new Map(), mdp, 1000);
  const adp = new PassiveADPAgent(optimal, mdp);
  let rng = mulberry32(1);
  for (let i = 0; i < 60; i++) runSingleTrial(adp, mdp, rng);
  const td = new PassiveTDAgent(optimal, mdp, (n) => 60 / (59 + n));
  rng = mulberry32(2);
  for (let i = 0; i < 400; i++) runSingleTrial(td, mdp, rng);
  // direct estimation sums the rewards without discount: compare it with gamma = 1
  const undiscounted = new GridMDP([[-0.04, -0.04, -0.04, +1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]],
    [[3, 2], [3, 1]], [0, 0], 1);
  const truth1 = policyEvaluation(optimal, new Map(), undiscounted, 1000);
  const due = new PassiveDUEAgent(optimal, mdp);
  rng = mulberry32(3);
  for (let i = 0; i < 300; i++) { runSingleTrial(due, mdp, rng); due.estimateU(); }
  // the states the optimal policy visits from the start
  for (const s of ['0,0', '0,1', '0,2', '1,2', '2,2']) {
    assert.ok(Math.abs(adp.U.get(s) - truth.get(s)) < 0.1, `ADP ${s}`);
    assert.ok(Math.abs(td.U.get(s) - truth.get(s)) < 0.1, `TD ${s}`);
    assert.ok(Math.abs(due.U.get(s) - truth1.get(s)) < 0.1, `DUE ${s}`);
  }
});

/** Passive ADP with prioritized sweeping: after each step at most `budget` Bellman updates,
 * taken from the states whose utility is most likely to change. */
class PrioritizedSweepingADPAgent extends PassiveADPAgent {
  constructor(pi, m, budget = 5) {
    super(pi, m);
    this.budget = budget;
    this.priority = new Map();
    this.updates = 0;
  }

  backup(k, s) {
    const a = this.pi.get(k), m = this.mdp;
    const next = a === null ? 0 : m.T(s, a).reduce((t, [p, s1]) => t + p * (this.U.get(key(s1)) ?? 0), 0);
    return m.R(s) + m.gamma * next;
  }

  program([s1, r1]) {
    const m = this.mdp;
    if (!this.visited.has(key(s1))) { this.U.set(key(s1), r1); m.reward.set(key(s1), r1); this.visited.add(key(s1)); }
    this.states = this.states || new Map();
    this.states.set(key(s1), s1);
    if (this.s !== null) {
      const [Nsa, Ns1sa] = [this.Nsa, this.Ns1sa];
      const sa = `${this.s}|${this.a}`;
      Nsa.set(sa, (Nsa.get(sa) ?? 0) + 1);
      const outcomes = Ns1sa.get(sa) ?? new Map();
      outcomes.set(key(s1), [(outcomes.get(key(s1))?.[0] ?? 0) + 1, s1]);
      Ns1sa.set(sa, outcomes);
      m.learn(this.s, this.a, Nsa, Ns1sa);
      this.priority.set(key(this.s), Infinity);
    }
    for (let i = 0; i < this.budget && this.priority.size; i++) {
      const [k] = [...this.priority].reduce((x, y) => (y[1] > x[1] ? y : x));
      this.priority.delete(k);
      const s = this.states.get(k), old = this.U.get(k), u = this.backup(k, s);
      this.U.set(k, u);
      this.updates++;
      // the predecessors of s get the change times the probability of reaching s
      for (const [k0, s0] of this.states) {
        const a0 = this.pi.get(k0);
        if (a0 === null || a0 === undefined) continue;
        const p = m.T(s0, a0).filter(([, x]) => key(x) === k).reduce((t, [q]) => t + q, 0);
        if (p > 0 && Math.abs(u - old) * p > 1e-6) this.priority.set(k0, Math.max(this.priority.get(k0) ?? 0, Math.abs(u - old) * p));
      }
    }
    if (m.isTerminal(s1)) this.s = this.a = null;
    else { this.s = s1; this.a = this.pi.get(key(s1)); }
    return this.a;
  }
}

// 21-Reinforcement-Learning/ex_3
test('ch21_ex3: prioritized sweeping with few updates per step reaches the utilities of full ADP', () => {
  const full = new PassiveADPAgent(optimal, mdp), swept = new PrioritizedSweepingADPAgent(optimal, mdp, 5);
  const r1 = mulberry32(3), r2 = mulberry32(3);
  for (let i = 0; i < 40; i++) { runSingleTrial(full, mdp, r1); runSingleTrial(swept, mdp, r2); }
  let steps = 0;
  for (const v of full.Nsa.values()) steps += v;
  assert.ok(swept.updates <= 5 * (steps + 40));
  for (const s of ['0,0', '0,1', '0,2', '1,2', '2,2']) assert.ok(Math.abs(swept.U.get(s) - full.U.get(s)) < 0.05, s);
});

/** The two-square vacuum world as an MDP: a state [location, dirt in A, dirt in B], the
 * terminal states are the clean ones (reward 1), every other step costs 0.1. */
function vacuumMDP() {
  const states = [];
  for (const loc of ['A', 'B']) for (const a of [0, 1]) for (const b of [0, 1]) states.push([loc, a, b]);
  return new MDP({
    init: ['A', 1, 1], actlist: ['Left', 'Right', 'Suck'], gamma: 0.9, states,
    terminals: [['A', 0, 0], ['B', 0, 0]],
    reward: states.map((s) => [key(s), s[1] + s[2] === 0 ? 1 : -0.1]),
    transitions: ([loc, a, b], act) => [[1, act === 'Left' ? ['A', a, b] : act === 'Right' ? ['B', a, b]
      : loc === 'A' ? ['A', 0, b] : ['B', a, 0]]],
  });
}

// 21-Reinforcement-Learning/ex_6
test('ch21_ex6: Q-learning on the observable vacuum world learns to clean both squares', () => {
  const m = vacuumMDP(), rng = mulberry32(6);
  const agent = new QLearningAgent(m, 3, 2, (n) => 60 / (59 + n));
  const starts = m.states.filter((s) => !m.isTerminal(s));
  for (let i = 0; i < 400; i++) { m.init = starts[i % starts.length]; runSingleTrial(agent, m, rng); }
  for (const start of starts) {
    let s = start, steps = 0;
    while (!m.isTerminal(s)) {
      const a = m.actlist.reduce((x, y) => (agent.q(s, y) > agent.q(s, x) ? y : x));
      s = m.T(s, a)[0][1];
      assert.ok(++steps <= 3, key(start));
    }
  }
});

/** The least-squares fit of ys on the feature rows X; returns the residual sum of squares. */
function leastSquaresResidual(X, ys) {
  const n = X[0].length;
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => X.reduce((t, r) => t + r[i] * r[j], 0)));
  const b = Array.from({ length: n }, (_, i) => X.reduce((t, r, k) => t + r[i] * ys[k], 0));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p], b[c], b[p]] = [A[p], A[c], b[p], b[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const theta = b.map((x, i) => x / A[i][i]);
  return X.reduce((t, r, k) => t + (r.reduce((u, x, i) => u + x * theta[i], 0) - ys[k]) ** 2, 0);
}

const grid10 = (goal, gamma = 0.9) => {
  const g = Array.from({ length: 10 }, () => Array(10).fill(-0.04));
  g[9 - goal[1]][goal[0]] = 1;
  return new GridMDP(g, [goal], [0, 0], gamma);
};

/** Direct utility estimation with U(s) = theta . features(s): at the end of each trial theta moves by
 * Widrow-Hoff on the reward-to-go of each state of the trial (as LinearDUEAgent of aima-python). */
class LinearDUEAgent extends PassiveDUEAgent {
  constructor(pi, m, features, alpha) {
    super(pi, m);
    Object.assign(this, { features, alpha, theta: features(m.init).map(() => 0) });
  }

  utility(s) { return this.features(s).reduce((t, f, i) => t + this.theta[i] * f, 0); }

  estimateU() {
    if (this.a !== null) throw new Error('The MDP is not in a terminal state');
    this.sHistory.forEach((s, i) => {
      const error = this.rHistory.slice(i).reduce((a, b) => a + b, 0) - this.utility(s);
      this.theta = this.theta.map((t, j) => t + this.alpha * error * this.features(s)[j]);
    });
    this.sHistory = [];
    this.rHistory = [];
  }
}

/** The mean absolute errors of the tabular and of the linear DUE estimates w.r.t. the true utilities,
 * and their mean gap, over the visited nonterminal states, after 300 trials from random starts. */
function dueErrors(m, pi, truth, features, rng) {
  const tabular = new PassiveDUEAgent(pi, m), linear = new LinearDUEAgent(pi, m, features, 0.05);
  const starts = m.states.filter((s) => !m.isTerminal(s));
  for (let i = 0; i < 300; i++) {
    m.init = starts[Math.floor(rng() * starts.length)];
    for (const agent of [tabular, linear]) { runSingleTrial(agent, m, rng); agent.estimateU(); }
  }
  const seen = starts.filter((s) => tabular.U.has(key(s)));
  const mean = (f) => seen.reduce((t, s) => t + f(s), 0) / seen.length;
  return [mean((s) => Math.abs(tabular.U.get(key(s)) - truth.get(key(s)))),
    mean((s) => Math.abs(linear.utility(s) - truth.get(key(s)))),
    mean((s) => Math.abs(linear.utility(s) - tabular.U.get(key(s))))];
}

// 21-Reinforcement-Learning/ex_7
test('ch21_ex7: tabular and linear direct utility estimation on 10x10 worlds', () => {
  const residual = {};
  for (const [name, goal] of [['corner', [9, 9]], ['centre', [4, 4]]]) {
    const m = grid10(goal), pi = greedyPolicy(m, valueIteration(m, 1e-4));
    const agent = new PassiveDUEAgent(pi, m), rng = mulberry32(7);
    const starts = m.states.filter((s) => !m.isTerminal(s));
    for (let i = 0; i < 150; i++) {
      m.init = starts[Math.floor(rng() * starts.length)];
      runSingleTrial(agent, m, rng);
      // every trial ends on the +1 square, the only terminal
      assert.equal(key(agent.sHistory[agent.sHistory.length - 1]), key(goal));
      agent.estimateU();
    }
    const seen = [...agent.U.keys()].map((k) => k.split(',').map(Number));
    residual[name] = leastSquaresResidual(seen.map(([x, y]) => [1, x, y]), seen.map((s) => agent.U.get(key(s)))) / seen.length;
  }
  // U = theta0 + theta1 x + theta2 y fits the tabular estimates when the goal is in a corner only
  assert.ok(residual.corner < residual.centre / 4, JSON.stringify(residual));
  // the residuals that mulberry32 gives with this seed; the book fixes no outcome
  assert.deepEqual(residual, { corner: 0.002279157392112793, centre: 0.01015627514270162 });
  // as in the community answer: the mean absolute errors (tabular, linear) w.r.t. the true utilities,
  // with the features (1, x, y) scaled to [0, 1]
  const rng = mulberry32(7), errors = {};
  for (const [name, goal] of [['corner', [9, 9]], ['centre', [4, 4]]]) {
    const m = grid10(goal, 1), planning = grid10(goal, 0.999);
    const pi = greedyPolicy(m, valueIteration(planning, 1e-4));
    errors[name] = dueErrors(m, pi, policyEvaluation(pi, new Map(), m, 2000), ([x, y]) => [1, x / 9, y / 9], rng);
  }
  const m = new GridMDP([[-0.04, -0.04, -0.04, +1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]],
    [[3, 2], [3, 1]], [0, 0], 1);
  errors['4x3'] = dueErrors(m, optimal, policyEvaluation(optimal, new Map(), m, 1000),
    ([x, y]) => [1, x / 3, y / 2], rng);
  // U is about linear in x and y with the goal in the corner, not in the middle: there the linear
  // estimates are close to the tabular ones and to the true utilities, elsewhere worse than the
  // tabular ones; unlike the community answer they are not better than the tabular ones in the
  // corner, as the step 0.05 leaves them noisy after 300 trials with this seed (0.021 with 0.01)
  assert.ok(errors.corner[1] < errors.centre[1] / 2);
  assert.ok(errors.centre[1] > errors.centre[0] && errors['4x3'][1] > errors['4x3'][0]);
  assert.ok(errors.corner[2] < errors.centre[2] / 2);
  // the errors that mulberry32 gives with this seed; they cannot equal those of aima-python,
  // (0.044, 0.020), (0.030, 0.145) and (0.076, 0.117)
  assert.deepEqual(Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, v.slice(0, 2)])), {
    corner: [0.04090075777776446, 0.06635721468539432],
    centre: [0.037883696997391185, 0.16227239698368634],
    '4x3': [0.11029344707864386, 0.11551480737637648],
  });
});

/** A 10x10 world with deterministic moves, reward r per step and the given terminals. */
function deterministicGrid(terminals, r = -0.04, gamma = 0.9) {
  const states = [];
  for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) states.push([x, y]);
  const reward = states.map((s) => [key(s), terminals.find(([t]) => key(t) === key(s))?.[1] ?? r]);
  const clamp = (v) => Math.min(9, Math.max(0, v));
  return new MDP({ init: [0, 0], actlist: [EAST, NORTH, WEST, SOUTH], terminals: terminals.map(([t]) => t), states,
    reward, gamma, transitions: ([x, y], [dx, dy]) => [[1, [clamp(x + dx), clamp(y + dy)]]] });
}

// 21-Reinforcement-Learning/ex_10
test('ch21_ex10: true utilities of deterministic 10x10 worlds and their linear approximations', () => {
  const geometric = (d, r, g, final) => { let u = 0; for (let t = 0; t < d; t++) u += g ** t * r; return u + g ** d * final; };
  const fits = {};
  for (const [name, goal] of [['corner', [9, 9]], ['centre', [4, 4]]]) {
    const m = deterministicGrid([[goal, 1]]);
    const U = valueIteration(m, 1e-8);
    const dist = ([x, y]) => Math.abs(x - goal[0]) + Math.abs(y - goal[1]);
    for (const s of m.states) assert.ok(Math.abs(U.get(key(s)) - geometric(dist(s), -0.04, 0.9, 1)) < 1e-6, key(s));
    const ys = m.states.map((s) => U.get(key(s)));
    fits[name] = [leastSquaresResidual(m.states.map(([x, y]) => [1, x, y]), ys),
      leastSquaresResidual(m.states.map((s) => [1, s[0], s[1], dist(s), 0.9 ** dist(s)]), ys)];
  }
  // x and y fit the corner world better than the centre one, and the distance to the goal helps both
  assert.ok(fits.corner[0] < fits.centre[0]);
  for (const [xy, withDistance] of Object.values(fits)) assert.ok(withDistance < xy / 10);
});

/** The discounted return of a softmax policy theta from start, drawing from the random numbers
 * rs (a fixed sequence makes the estimate deterministic, as in PEGASUS); also the trajectory
 * as [state, action index, action probabilities] and the rewards of the visited states. */
function rollout(theta, m, rs, cap = 60) {
  let s = m.init, g = 0, discount = 1, i = 0;
  const steps = [], rewards = [];
  for (let t = 0; t < cap; t++) {
    g += discount * m.R(s);
    rewards.push(m.R(s));
    if (m.isTerminal(s)) break;
    const pref = m.actlist.map((a) => theta.get(`${s}|${a}`) ?? 0), mx = Math.max(...pref);
    const w = pref.map((p) => Math.exp(p - mx)), z = w.reduce((a, b) => a + b, 0);
    let r = rs[i++ % rs.length] * z, k = 0;
    while (k < w.length - 1 && r >= w[k]) { r -= w[k]; k++; }
    steps.push([s, k, w.map((x) => x / z)]);
    let x = rs[i++ % rs.length], next = s;
    for (const [p, s1] of m.T(s, m.actlist[k])) { next = s1; if (x < p) break; x -= p; }
    discount *= m.gamma;
    s = next;
  }
  return [g, steps, rewards];
}

// 21-Reinforcement-Learning/ex_11
test('ch21_ex11: REINFORCE and PEGASUS improve on the uniform random policy of the 4x3 world', () => {
  const rng = mulberry32(11);
  const scenarios = Array.from({ length: 20 }, () => Array.from({ length: 200 }, rng));
  const value = (theta) => scenarios.reduce((t, rs) => t + rollout(theta, mdp, rs)[0], 0) / scenarios.length;
  const initial = value(new Map());
  // REINFORCE: theta += alpha G_t grad log pi(a_t | s_t), on fresh episodes
  const reinforce = new Map();
  for (let ep = 0; ep < 200; ep++) {
    const [, steps, rewards] = rollout(reinforce, mdp, Array.from({ length: 200 }, rng));
    for (let t = 0; t < steps.length; t++) {
      const [s, k, probs] = steps[t];
      let G = 0;
      for (let u = rewards.length - 1; u >= t; u--) G = rewards[u] + mdp.gamma * G;
      mdp.actlist.forEach((a, j) => {
        const k2 = `${s}|${a}`;
        reinforce.set(k2, (reinforce.get(k2) ?? 0) + 0.1 * G * ((j === k ? 1 : 0) - probs[j]));
      });
    }
  }
  // PEGASUS: hill climbing on the deterministic value of the fixed scenarios
  const pegasus = new Map();
  let best = initial;
  for (let it = 0; it < 80; it++) {
    const s = mdp.states[Math.floor(rng() * mdp.states.length)], a = mdp.actlist[Math.floor(rng() * 4)];
    const k = `${s}|${a}`, old = pegasus.get(k) ?? 0;
    pegasus.set(k, old + (rng() < 0.5 ? 1 : -1));
    const v = value(pegasus);
    if (v > best) best = v; else pegasus.set(k, old);
  }
  assert.ok(value(reinforce) > initial + 0.1, `${value(reinforce)} vs ${initial}`);
  assert.ok(best > initial + 0.1 && Math.abs(value(pegasus) - best) < 1e-12);
});

function playTicTacToe(game, x, o) {
  let state = game.initial;
  while (!game.terminalTest(state)) state = game.result(state, (state.toMove === 'X' ? x : o)(game, state));
  return game.utility(state, 'X');
}

// 21-Reinforcement-Learning/ex_9
test('ch21_ex9: TD self-play learns a tic-tac-toe evaluation that beats an untrained one against random play', () => {
  const game = new TicTacToe(), rng = mulberry32(9);
  const weights = tdSelfPlay(game, ticTacToeFeatures, { episodes: 1500, alpha: 0.02, rng });
  assert.ok(weights[2] > 0 && weights[3] < 0); // the centre is worth having
  assert.ok(weights[7] < 0 && weights[4] > 0); // a pair of the player to move wins
  const learned = linearEvaluationPlayer(weights, ticTacToeFeatures, 2);
  const untrained = linearEvaluationPlayer(weights.map(() => 0), ticTacToeFeatures, 2);
  const random = (g, s) => { const moves = g.actions(s); return moves[Math.floor(rng() * moves.length)]; };
  // the games won, drawn and lost as X and as O against the random player
  const outcomes = (player, games = 100) => {
    const results = [[0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < games; i++) {
      results[0][1 - Math.sign(playTicTacToe(game, player, random))] += 1;
      results[1][1 + Math.sign(playTicTacToe(game, random, player))] += 1;
    }
    return results;
  };
  const learnedResults = outcomes(learned), untrainedResults = outcomes(untrained);
  const [learnedX, learnedO] = learnedResults.map((r) => r[2]), [untrainedX, untrainedO] = untrainedResults.map((r) => r[2]);
  assert.equal(learnedX, 0);
  assert.ok(learnedX + learnedO < untrainedX + untrainedO, `${learnedX + learnedO} ${untrainedX + untrainedO}`);
  // the weights and the games that mulberry32 gives with this seed; the book fixes no outcome
  assert.deepEqual(weights, [0.004180542885824114, 0.10071354755475531, 0.33241521310116123, -0.15343450923726404,
    0.5790564008398837, -0.11662348608496145, 0.058702530714642834, -1.191511725445082]);
  assert.deepEqual(learnedResults, [[98, 2, 0], [87, 13, 0]]);
  assert.deepEqual(untrainedResults, [[95, 3, 2], [72, 18, 10]]);
});
