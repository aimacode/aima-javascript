// Markov decision processes (Chapter 17): MDPs, value and policy iteration, POMDPs.

import { solveZeroSumGame } from './game_theory.js';

/** Seeded pseudo-random generator in [0, 1) (mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A Markov decision process [Section 17.1]: an initial state, the actions,
 * the terminal states, a transition model T(s, a) = [[p, s'], ...] given as
 * transitions[s][a], a reward R(s) per state and a discount gamma.
 */
export class MDP {
  constructor(init, actlist, terminals, transitions = null, reward = null, states = null, gamma = 0.9) {
    if (!(gamma > 0 && gamma <= 1)) throw new Error('An MDP must have 0 < gamma <= 1');
    this.states = new Set(states || MDP.statesFromTransitions(transitions));
    this.init = init;
    this.actlist = actlist instanceof Set ? [...actlist] : actlist;
    this.terminals = new Set(terminals);
    this.transitions = transitions || {};
    this.gamma = gamma;
    this.reward = reward || Object.fromEntries([...this.states].map((s) => [s, 0]));
  }

  /** The states mentioned in a transitions table, as sources or as results. */
  static statesFromTransitions(transitions) {
    const states = new Set(Object.keys(transitions || {}));
    for (const acts of Object.values(transitions || {})) {
      for (const outcomes of Object.values(acts)) for (const [, s1] of outcomes) states.add(s1);
    }
    return states;
  }

  /** The reward of a state. */
  R(state) { return this.reward instanceof Map ? this.reward.get(state) : this.reward[state]; }

  /** The list of [probability, next state] pairs for an action in a state; the null action of a
   * terminal state stays in place with probability 0. */
  T(state, action) { return action === null || action === undefined ? [[0, state]] : this.transitions[state][action]; }

  /** The actions of a state: [null] in a terminal state. */
  actions(state) {
    if (this.terminals.has(state)) return [null];
    return Array.isArray(this.actlist) ? this.actlist : this.actlist[state];
  }
}

/** The four headings (east, north, west, south) as unit vectors. */
export const EAST = [1, 0], NORTH = [0, 1], WEST = [-1, 0], SOUTH = [0, -1];
export const orientations = [EAST, NORTH, WEST, SOUTH];
const turnHeading = (h, inc) => orientations[(((orientations.indexOf(h) + inc) % 4) + 4) % 4];
/** The heading 90 degrees to the right of h. */
export const turnRight = (h) => turnHeading(h, -1);
/** The heading 90 degrees to the left of h. */
export const turnLeft = (h) => turnHeading(h, 1);

/**
 * A grid MDP as in Figure 17.1: grid is a list of rows of rewards, top row
 * first, with null for an obstacle (a reward of 0 is a state like any other); a state is the
 * string "x,y" with row 0 at the bottom.
 */
export class GridMDP extends MDP {
  constructor(grid, terminals, init = [0, 0], gamma = 0.9) {
    const rows = [...grid].reverse();
    const reward = new Map(), states = [];
    for (let x = 0; x < rows[0].length; x++) {
      for (let y = 0; y < rows.length; y++) {
        if (rows[y][x] !== null) { states.push(`${x},${y}`); reward.set(`${x},${y}`, rows[y][x]); }
      }
    }
    super(`${init[0]},${init[1]}`, orientations, terminals.map(([x, y]) => `${x},${y}`), {}, reward, states, gamma);
    this.rows = rows.length;
    this.cols = rows[0].length;
    this.grid = rows;
    this.transitions = new Map();
    for (const s of this.states) {
      this.transitions.set(s, new Map(orientations.map((a) => [a, this.calculateT(s, a)])));
    }
  }

  /** 0.8 of moving as intended and 0.1 each of veering right or left. */
  calculateT(state, action) {
    return [[0.8, this.go(state, action)], [0.1, this.go(state, turnRight(action))],
      [0.1, this.go(state, turnLeft(action))]];
  }

  T(state, action) { return action ? this.transitions.get(state).get(action) : [[0, state]]; }

  /** The state reached by moving from state in a direction (the same state at a wall). */
  go(state, direction) {
    const [x, y] = state.split(',').map(Number);
    const s1 = `${x + direction[0]},${y + direction[1]}`;
    return this.states.has(s1) ? s1 : state;
  }

  /** A grid (top row first) of the values of a Map from state to value. */
  toGrid(mapping) {
    const out = [];
    for (let y = this.rows - 1; y >= 0; y--) {
      const row = [];
      for (let x = 0; x < this.cols; x++) row.push(mapping.has(`${x},${y}`) ? mapping.get(`${x},${y}`) : null);
      out.push(row);
    }
    return out;
  }

  /** A grid of arrows ('>', '^', '<', 'v', '.' for no action) for a policy. */
  toArrows(policy) {
    const chars = (a) => (a === null ? '.' : { '1,0': '>', '0,1': '^', '-1,0': '<', '0,-1': 'v' }[a.join(',')]);
    return this.toGrid(new Map([...policy].map(([s, a]) => [s, chars(a)])));
  }
}

/** A grid of rewards in the format of GridMDP, with terminals and obstacles given as [x, y]. */
export function genGrid(nRows = 3, nCols = 4, terminals = [[3, 2], [3, 1]], mainReward = -0.04,
  terminalRewards = [1, -1], blockCoords = [[1, 1]]) {
  const grid = Array.from({ length: nRows }, () => Array(nCols).fill(mainReward));
  terminals.forEach(([x, y], i) => { grid[y][x] = terminalRewards[i]; });
  for (const [x, y] of blockCoords) grid[y][x] = null;
  return grid.reverse();
}

/** The 4x3 environment of Figure 17.1. */
export const sequentialDecisionEnvironment = new GridMDP(
  [[-0.04, -0.04, -0.04, +1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]], [[3, 2], [3, 1]]);

/** The Q-value of action a in state s for the utilities U. */
export function qValue(mdp, s, a, U) {
  if (!a) return mdp.R(s);
  let res = 0;
  for (const [p, s1] of mdp.T(s, a)) res += p * (mdp.R(s) + mdp.gamma * U.get(s1));
  return res;
}

/** Value iteration [Figure 17.6]: the utilities of the states as a Map. */
export function valueIteration(mdp, epsilon = 0.001) {
  let U1 = new Map([...mdp.states].map((s) => [s, 0]));
  const gamma = mdp.gamma;
  for (;;) {
    const U = new Map(U1);
    let delta = 0;
    for (const s of mdp.states) {
      let best = -Infinity;
      for (const a of mdp.actions(s)) {
        let sum = 0;
        for (const [p, s1] of mdp.T(s, a)) sum += p * U.get(s1);
        if (sum > best) best = sum;
      }
      U1.set(s, mdp.R(s) + gamma * best);
      delta = Math.max(delta, Math.abs(U1.get(s) - U.get(s)));
    }
    if (delta <= (epsilon * (1 - gamma)) / gamma) return U;
  }
}

/**
 * [Figure 17.6] The first k steps of value iteration, as the array [V_0, ..., V_k] of the
 * utility estimates, each a Map from states to numbers. Each step is the Bellman update of the
 * 4th edition, with the reward on the transitions:
 * V_i+1(s) = max_a sum_s' P(s' | s, a) [R(s, a, s') + gamma V_i(s')].
 * reward is the function R(s, a, s'); by default it is mdp.R(s), the reward of the state that is
 * left, and then the update is the one of valueIteration, so that V_k tends to its result. A
 * terminal state, where no action applies, has value R(s) with the default reward and 0 with a
 * given one (the reward of reaching it being on the transitions into it). V_0 is U0, or 0 in
 * every state.
 */
export function valueIterationSequence(mdp, k, reward = null, U0 = null) {
  const gamma = mdp.gamma;
  const V = [U0 ? new Map(U0) : new Map([...mdp.states].map((s) => [s, 0]))];
  for (let i = 0; i < k; i++) {
    const U = V[V.length - 1], U1 = new Map();
    for (const s of mdp.states) {
      const actions = mdp.actions(s).filter((a) => a !== null && a !== undefined);
      if (!actions.length) { U1.set(s, reward ? 0 : mdp.R(s)); continue; }
      let best = -Infinity;
      for (const a of actions) {
        let sum = 0;
        for (const [p, s1] of mdp.T(s, a)) sum += p * (reward ? reward(s, a, s1) + gamma * U.get(s1) : U.get(s1));
        if (sum > best) best = sum;
      }
      U1.set(s, reward ? best : mdp.R(s) + gamma * best);
    }
    V.push(U1);
  }
  return V;
}

/** The expected utility of doing a in state s according to U. */
export function expectedUtility(a, s, U, mdp) {
  let sum = 0;
  for (const [p, s1] of mdp.T(s, a)) sum += p * U.get(s1);
  return sum;
}

function bestAction(mdp, s, U) {
  let best, bestU = -Infinity;
  for (const a of mdp.actions(s)) {
    const u = expectedUtility(a, s, U, mdp);
    if (best === undefined || u > bestU) { best = a; bestU = u; }
  }
  return best;
}

/** The best policy for the utilities U [Equation 17.4], as a Map state -> action. */
export function bestPolicy(mdp, U) {
  return new Map([...mdp.states].map((s) => [s, bestAction(mdp, s, U)]));
}

/** Policy iteration [Figure 17.9]; rng chooses the initial random policy. The evaluation is
 * approximate (k sweeps at a time), so the policy is returned once it is unchanged and its
 * utilities have also settled, within epsilon. */
export function policyIteration(mdp, rng = Math.random, epsilon = 1e-6) {
  let U = new Map([...mdp.states].map((s) => [s, 0]));
  const pi = new Map([...mdp.states].map((s) => {
    const acts = mdp.actions(s);
    return [s, acts[Math.floor(rng() * acts.length)]];
  }));
  for (;;) {
    const previous = new Map(U);
    U = policyEvaluation(pi, U, mdp);
    let unchanged = true;
    for (const s of mdp.states) {
      // as in Figure 17.9, the action changes only when another one is strictly better, so
      // that ties keep the current policy
      const a = bestAction(mdp, s, U);
      if (a !== pi.get(s) && expectedUtility(a, s, U, mdp) > expectedUtility(pi.get(s), s, U, mdp)) {
        pi.set(s, a);
        unchanged = false;
      }
    }
    if (unchanged && [...mdp.states].every((s) => Math.abs(U.get(s) - previous.get(s)) <= epsilon)) return pi;
  }
}

/** Approximate policy evaluation by k sweeps of the simplified Bellman update [Section 17.2.2]. */
export function policyEvaluation(pi, U, mdp, k = 20) {
  for (let i = 0; i < k; i++) {
    for (const s of mdp.states) {
      let sum = 0;
      for (const [p, s1] of mdp.T(s, pi.get(s))) sum += p * U.get(s1);
      U.set(s, mdp.R(s) + mdp.gamma * sum);
    }
  }
  return U;
}

/**
 * A partially observable MDP [Section 17.4] with matrices indexed by the
 * action number: transitions[a][s][s'], evidences[a][s'][o] (after the action a) and
 * rewards[a][s] = R(s, a) or rewards[a][s][s'] = R(s, a, s').
 */
export class POMDP {
  constructor(actions, transitions, evidences, rewards, states, gamma = 0.95) {
    if (!(gamma > 0 && gamma <= 1)) throw new Error('A POMDP must have 0 < gamma <= 1');
    this.actions = actions;
    this.tProb = transitions;
    this.eProb = evidences;
    this.rewards = rewards;
    this.states = states;
    this.gamma = gamma;
  }

  /**
   * Keep the plans on the upper surface of the utility, sampling the beliefs
   * (1 - x, x) at 101 points (two-state POMDPs); returns a Map action -> plans.
   */
  removeDominatedPlansFast(inputValues) {
    const values = [...inputValues.values()].flat().sort((a, b) => b[0] - a[0]);
    const best = [];
    for (let i = 0; i <= 100; i++) {
      const x = i / 100;
      let maximum = (values[0][1] - values[0][0]) * x + values[0][0], tgt = values[0];
      for (const value of values) {
        const val = (value[1] - value[0]) * x + value[0];
        if (val > maximum) { maximum = val; tgt = value; }
      }
      if (best.every((v) => tgt.some((t, k) => t !== v[k]))) best.push(tgt);
    }
    return this.generateMapping(best, inputValues);
  }

  /** Map each surviving plan back to the actions that generated it. */
  generateMapping(best, inputValues) {
    const mapping = new Map();
    for (const value of best) {
      for (const [action, plans] of inputValues) {
        if (plans.some((v) => v.every((x, k) => x === value[k]))) {
          if (!mapping.has(action)) mapping.set(action, []);
          mapping.get(action).push(value);
        }
      }
    }
    return mapping;
  }

  /**
   * REMOVE-DOMINATED-PLANS of Figure 17.16: inputValues maps each action to the utility
   * vectors of the plans that start with it, and the plans kept are those whose vector is
   * the best one on some belief state (see removeDominated), in a Map with the same keys.
   */
  removeDominatedPlans(inputValues) {
    const plans = [...inputValues].flatMap(([action, alphas]) => alphas.map((alpha) => [action, alpha]));
    const kept = removeDominated(plans.map(([, alpha]) => alpha)).map((k) => plans[k])
      .sort((p, q) => q[1][0] - p[1][0]);
    const mapping = new Map();
    for (const [action, alpha] of kept) {
      if (!mapping.has(action)) mapping.set(action, []);
      mapping.get(action).push(alpha);
    }
    return mapping;
  }

  /**
   * MAX-DIFFERENCE(U, U') of Figure 17.16: the largest difference, over the belief states b,
   * between the two utility functions, each the maximum over its plans of alpha . b; for
   * two states it is attained at 0, at 1 or at a breakpoint of one of the two upper
   * envelopes, and otherwise it is computed by the linear programs of alphaAdvantage.
   */
  maxDifference(U1, U2) {
    const A1 = [...U1.values()].flat(), A2 = [...U2.values()].flat();
    if (A1[0].length === 2) {
      const xs = [0, 1, ...upperEnvelope2(A1)[1], ...upperEnvelope2(A2)[1]];
      const utility = (A, x) => Math.max(...A.map((alpha) => (1 - x) * alpha[0] + x * alpha[1]));
      return Math.max(...xs.map((x) => Math.abs(utility(A1, x) - utility(A2, x))));
    }
    return Math.max(0, ...A1.map((alpha) => alphaAdvantage(alpha, A2)), ...A2.map((alpha) => alphaAdvantage(alpha, A1)));
  }
}

/**
 * The largest amount, over the belief states b, by which alpha . b exceeds the maximum of
 * beta . b over the vectors beta of others, i.e., the value of the zero-sum game in which
 * the maximizer picks the state s and the minimizer the vector beta, with payoff
 * alpha(s) - beta(s); it is positive if and only if alpha is better than all the others on
 * some belief state, and without others it is the largest component of alpha.
 */
export function alphaAdvantage(alpha, others) {
  if (!others.length) return Math.max(...alpha);
  return solveZeroSumGame(alpha.map((a, s) => others.map((beta) => a - beta[s])))[0];
}

/**
 * For two states, where the belief state is b = (1 - x, x) and each utility vector alpha
 * is the line alpha(0) + (alpha(1) - alpha(0)) x on [0, 1], the indices of the lines of the
 * upper envelope, from left to right, and the abscissae of the breakpoints between
 * consecutive ones; a line is kept only if it is the best one on an interval longer than
 * the tolerance (of two equal lines, the first is kept).
 */
export function upperEnvelope2(alphas, tolerance = 1e-12) {
  const intercepts = alphas.map((a) => a[0]), slopes = alphas.map((a) => a[1] - a[0]);
  // by increasing slope, and for equal slopes by decreasing intercept (first index first)
  const order = alphas.map((_, i) => i)
    .sort((i, j) => slopes[i] - slopes[j] || intercepts[j] - intercepts[i] || i - j);
  const hull = [], starts = [];
  const meet = (i, j) => (intercepts[i] - intercepts[j]) / (slopes[j] - slopes[i]);
  for (const i of order) {
    if (hull.length && slopes[i] === slopes[hull[hull.length - 1]]) continue;
    let x;
    while (hull.length) {
      x = meet(hull[hull.length - 1], i);
      if (x <= starts[starts.length - 1] + tolerance) { hull.pop(); starts.pop(); } else break;
    }
    if (!hull.length) { hull.push(i); starts.push(-Infinity); }
    else if (x < 1 - tolerance) { hull.push(i); starts.push(x); }
  }
  // the lines that start before 0 and are overtaken there are not on [0, 1]
  while (hull.length > 1 && starts[1] <= tolerance) { hull.shift(); starts.shift(); }
  return [hull, starts.slice(1)];
}

/**
 * The indices of the utility vectors that are the best one on some belief state: the upper
 * envelope for two states, and otherwise the vectors whose alphaAdvantage against all the
 * others exceeds the tolerance (after discarding the duplicates and the vectors dominated
 * componentwise, which is cheap).
 */
export function removeDominated(alphas, tolerance = 1e-9) {
  if (alphas[0].length === 2) return upperEnvelope2(alphas)[0];
  const leq = (u, v) => u.every((x, s) => x <= v[s] + tolerance);
  let candidates = [];
  alphas.forEach((alpha, k) => {
    if (!candidates.some((j) => leq(alpha, alphas[j]))) {
      candidates = candidates.filter((j) => !leq(alphas[j], alpha));
      candidates.push(k);
    }
  });
  return candidates.filter((k) => alphaAdvantage(alphas[k], candidates.filter((j) => j !== k).map((j) => alphas[j])) > tolerance);
}

/**
 * POMDP value iteration [Figure 17.16] on conditional plans. Each iteration builds, from
 * the set U of plans, the plans made of an action a and, for each percept e, a plan p_e of
 * U, whose utility vector is that of [Equation 17.18]
 *
 *   alpha(s) = sum_s' P(s' | s, a) [R(s, a, s') + gamma sum_e P(e | s') alpha_{p_e}(s')],
 *
 * removes the dominated plans (removeDominatedPlans) and stops when MAX-DIFFERENCE(U, U')
 * <= epsilon (1 - gamma) / gamma. It returns U' (a Map from each action to the utility
 * vectors of the plans that start with it) rather than the U of the figure, since by the
 * contraction property U' is within epsilon of the true utility function, while U is only
 * within epsilon / gamma of it.
 *
 * The rewards can be R(s, a, s') or R(s, a) (rewards[a][s][s'] or rewards[a][s]); the empty
 * plan of the first iteration has utility R(s) if the rewards do not depend on the action,
 * as in the figure, and 0 otherwise. Any numbers of states, actions and percepts are
 * handled, as in aima-python: REMOVE-DOMINATED-PLANS and MAX-DIFFERENCE are solved exactly,
 * through the upper envelope of the lines on the belief segment for two states and by
 * linear programs (zero-sum games) otherwise, and the plans are combined one percept at a
 * time, removing the dominated partial sums after each one (incremental pruning). Of
 * course, the number of plans can grow exponentially with the iterations, so that only
 * small POMDPs are solved in practice.
 */
export function pomdpValueIteration(pomdp, epsilon = 0.1) {
  const T = pomdp.tProb, E = pomdp.eProb, gamma = pomdp.gamma;
  // R(s, a, s') gives the expected reward R(s, a) = sum_s' P(s' | s, a) R(s, a, s')
  const R = pomdp.rewards.map((Ra, a) => Ra.map((r, s) => (Array.isArray(r) ? r.reduce((t, x, s1) => t + T[a][s][s1] * x, 0) : r)));
  const n = R[0].length, percepts = E[0][0].length;
  const sameRewards = R.every((Ra) => Ra.every((r, s) => Math.abs(r - R[0][s]) <= 1e-8 + 1e-5 * Math.abs(R[0][s])));
  let U1 = new Map([['', [sameRewards ? [...R[0]] : Array(n).fill(0)]]]);
  for (;;) {
    const U = U1;
    const alphas = [...U.values()].flat();
    U1 = new Map();
    pomdp.actions.forEach((action, a) => {
      // the sums R(s, a) + gamma sum_e sum_s' P(s' | s, a) P(e | s') alpha_e(s'), one e at a time
      let partial = [R[a]];
      for (let e = 0; e < percepts; e++) {
        const future = alphas.map((alpha) => T[a].map((row) => gamma * row.reduce((t, p, s1) => t + p * E[a][s1][e] * alpha[s1], 0)));
        partial = partial.flatMap((p) => future.map((f) => p.map((x, s) => x + f[s])));
        partial = removeDominated(partial).map((k) => partial[k]);
      }
      U1.set(action, partial);
    });
    U1 = pomdp.removeDominatedPlans(U1);
    if (pomdp.maxDifference(U, U1) <= (epsilon * (1 - gamma)) / gamma) return U1;
  }
}

/** POMDP filtering [Equation 17.17]: the belief after doing action and perceiving observation. */
export function updateBelief(pomdp, belief, action, observation) {
  const T = pomdp.tProb[Number(action)], E = pomdp.eProb[Number(action)], n = belief.length;
  const predicted = [];
  for (let s1 = 0; s1 < n; s1++) {
    let sum = 0;
    for (let s = 0; s < n; s++) sum += belief[s] * T[s][s1];
    predicted.push(sum);
  }
  const updated = predicted.map((p, s1) => E[s1][observation] * p);
  const total = updated.reduce((a, b) => a + b, 0);
  return total ? updated.map((b) => b / total) : predicted;
}

/**
 * Online POMDP decisions with a dynamic decision network [Section 17.5]:
 * belief-state expectimax to the given depth; returns the best action.
 */
export function pomdpLookahead(pomdp, belief, depth) {
  const utility = (b, d) => (d <= 0 ? 0 : Math.max(...pomdp.actions.map((a) => q(b, a, d))));
  const q = (b, action, d) => {
    const a = Number(action), n = b.length, E = pomdp.eProb[a];
    let reward = 0;
    for (let s = 0; s < n; s++) reward += b[s] * pomdp.rewards[a][s];
    const predicted = [];
    for (let s1 = 0; s1 < n; s1++) {
      let sum = 0;
      for (let s = 0; s < n; s++) sum += b[s] * pomdp.tProb[a][s][s1];
      predicted.push(sum);
    }
    let future = 0;
    for (let o = 0; o < E[0].length; o++) {
      let pO = 0;
      for (let s1 = 0; s1 < n; s1++) pO += predicted[s1] * E[s1][o];
      if (pO > 0) future += pO * utility(updateBelief(pomdp, b, action, o), d - 1);
    }
    return reward + pomdp.gamma * future;
  };
  let best, bestQ = -Infinity;
  for (const a of pomdp.actions) {
    const v = q(belief, a, depth);
    if (best === undefined || v > bestQ) { best = a; bestQ = v; }
  }
  return best;
}
