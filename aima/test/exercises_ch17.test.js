import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MDP, GridMDP, sequentialDecisionEnvironment, valueIteration, bestPolicy, policyIteration, policyEvaluation,
  expectedUtility, POMDP, pomdpValueIteration, updateBelief, mulberry32, EAST, NORTH, WEST, SOUTH,
} from '../mdp.js';
import {
  dominantStrategy, transpose, iteratedDominance, pureNashEquilibria, solveZeroSumGame,
} from '../game_theory.js';

const env = sequentialDecisionEnvironment;

/** The next state drawn from the list of [probability, state] pairs. */
function sample(outcomes, rng) {
  let r = rng();
  for (const [p, s] of outcomes) { if (r < p) return s; r -= p; }
  return outcomes[outcomes.length - 1][1];
}

/** The distribution over states after the action sequence from start (terminals absorb). */
function propagate(mdp, start, actions) {
  let dist = new Map([[start, 1]]);
  for (const a of actions) {
    const next = new Map();
    for (const [s, p] of dist) {
      const outs = mdp.terminals.has(s) ? [[1, s]] : mdp.T(s, a);
      for (const [q, s1] of outs) next.set(s1, (next.get(s1) || 0) + p * q);
    }
    dist = next;
  }
  return dist;
}

/** propagate against the frequencies of n seeded runs of the same action sequence. */
function checkPropagation(actions, seed) {
  const dist = propagate(env, '0,0', actions);
  assert.ok(Math.abs([...dist.values()].reduce((a, b) => a + b, 0) - 1) < 1e-12);
  const rng = mulberry32(seed), n = 20000, freq = new Map();
  for (let i = 0; i < n; i++) {
    let s = '0,0';
    for (const a of actions) if (!env.terminals.has(s)) s = sample(env.T(s, a), rng);
    freq.set(s, (freq.get(s) || 0) + 1);
  }
  for (const s of new Set([...dist.keys(), ...freq.keys()])) {
    assert.ok(Math.abs((dist.get(s) || 0) - (freq.get(s) || 0) / n) < 0.015, s);
  }
  return dist;
}

// 17-Making-Complex-Decision/ex_1
test('ch17_ex1: Up, Up, Right, Right, Right from (1,1), exact and simulated', () => {
  const dist = checkPropagation([NORTH, NORTH, EAST, EAST, EAST], 1);
  // the intended path reaches the +1 square with probability at least 0.8^5
  assert.ok(dist.get('3,2') >= 0.8 ** 5);
  // straight up and right (0.8^5) or around the bottom by four slips and a final move
  assert.ok(Math.abs(dist.get('3,2') - (0.8 ** 5 + 0.1 ** 4 * 0.8)) < 1e-12);
  // as in the community answer, in the (column, row) coordinates of the book, from (1,1)
  const expected = { '1,1': '0.02462', '1,2': '0.18054', '1,3': '0.02524', '2,1': '0.02824', '2,3': '0.06224', '3,1': '0.02627',
    '3,2': '0.04443', '3,3': '0.17994', '4,1': '0.08672', '4,2': '0.01400', '4,3': '0.32776' };
  assert.deepEqual(Object.fromEntries([...dist].map(([st, p]) => [st.split(',').map((v) => Number(v) + 1).join(','), p.toFixed(5)])), expected);
});

// 17-Making-Complex-Decision/ex_4
test('ch17_ex4: the maximum reward of a sequence is not additive, but it is on augmented states', () => {
  const R = { a: 5, b: 1, c: 3 }, uMax = (seq) => Math.max(...seq.map((x) => R[x]));
  const first = ['a', ...Array(10).fill('b')], second = ['a', ...Array(10).fill('c')];
  assert.ok(uMax(first) === 5 && uMax(second) === 5); // as in the community answer: indifferent
  assert.ok(uMax(first.slice(1)) === 1 && uMax(second.slice(1)) === 3); // as in the community answer: tails differ
  // on augmented states (s, max so far), additive rewards m' - m telescope to the maximum
  for (const seq of [first, second, ['b', 'c', 'a', 'b'], ['c', 'b', 'b']]) {
    let m = R[seq[0]], total = R[seq[0]];
    for (const x of seq.slice(1)) { const mNew = Math.max(m, R[x]); total += mNew - m; m = mNew; }
    assert.equal(total, uMax(seq)); // as in the community answer
  }
});

// 17-Making-Complex-Decision/ex_2
test('ch17_ex2: Right, Right, Right, Up, Up from (1,1), exact and simulated', () => {
  const dist = checkPropagation([EAST, EAST, EAST, NORTH, NORTH], 2);
  assert.ok(dist.get('3,1') > 0); // the path along the bottom passes by the -1 square
});

// 17-Making-Complex-Decision/ex_3
test('ch17_ex3: with a positive living reward the occupancy of the optimal policy is stationary', () => {
  const grid = [[0.5, 0.5, 0.5, +1], [0.5, null, 0.5, -1], [0.5, 0.5, 0.5, 0.5]];
  const mdp = new GridMDP(grid, [[3, 2], [3, 1]]);
  const pi = bestPolicy(mdp, valueIteration(mdp, 1e-6));
  const states = [...mdp.states];
  const P = (s) => (mdp.terminals.has(s) ? [[1, s]] : mdp.T(s, pi.get(s)));
  // power iteration of the lazy chain (P + I) / 2, which has the same stationary vectors
  let x = new Map(states.map((s) => [s, mdp.terminals.has(s) ? 0 : 1 / (states.length - 2)]));
  const step = (v) => {
    const y = new Map(states.map((s) => [s, 0]));
    for (const [s, p] of v) for (const [q, s1] of P(s)) y.set(s1, y.get(s1) + p * q);
    return y;
  };
  for (let i = 0; i < 3000; i++) { const y = step(x); x = new Map(states.map((s) => [s, (x.get(s) + y.get(s)) / 2])); }
  assert.ok(Math.abs([...x.values()].reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok([...x.values()].every((p) => p >= 0));
  const y = step(x);
  for (const s of states) assert.ok(Math.abs(x.get(s) - y.get(s)) < 1e-9, s);
  // the policy never leaves the grid through an exit
  assert.ok(x.get('3,2') + x.get('3,1') < 1e-9);
});

// 17-Making-Complex-Decision/ex_6
test('ch17_ex6: R(s,a,s\'), R(s,a) and R(s) formulations share the optimal policy', () => {
  const rng = mulberry32(6), S = ['a', 'b', 'c'], A = ['x', 'y'], gamma = 0.9;
  for (let trial = 0; trial < 5; trial++) {
    const T = {}, R3 = {};
    for (const s of S) {
      T[s] = {}; R3[s] = {};
      for (const a of A) {
        const w = S.map(() => rng() + 0.05), tot = w.reduce((p, q) => p + q, 0);
        T[s][a] = S.map((s1, i) => [w[i] / tot, s1]);
        R3[s][a] = Object.fromEntries(S.map((s1) => [s1, rng() * 2 - 1]));
      }
    }
    const solve = (q) => {
      let V = Object.fromEntries(S.map((s) => [s, 0]));
      for (let i = 0; i < 2000; i++) V = Object.fromEntries(S.map((s) => [s, Math.max(...A.map((a) => q(s, a, V)))]));
      return Object.fromEntries(S.map((s) => [s, A.reduce((b, a) => (q(s, a, V) > q(s, b, V) ? a : b))]));
    };
    const R2 = (s, a) => T[s][a].reduce((t, [p, s1]) => t + p * R3[s][a][s1], 0);
    const pi3 = solve((s, a, V) => T[s][a].reduce((t, [p, s1]) => t + p * (R3[s][a][s1] + gamma * V[s1]), 0));
    const pi2 = solve((s, a, V) => R2(s, a) + gamma * T[s][a].reduce((t, [p, s1]) => t + p * V[s1], 0));
    assert.deepEqual(pi2, pi3);
    // R(s): a post-decision state s|a carries R(s, a), and every step is split in two of discount sqrt(gamma)
    const transitions = {}, actlist = {}, reward = {};
    for (const s of S) {
      transitions[s] = {}; actlist[s] = A; reward[s] = 0;
      for (const a of A) {
        transitions[s][a] = [[1, `${s}|${a}`]];
        transitions[`${s}|${a}`] = { go: T[s][a] };
        actlist[`${s}|${a}`] = ['go'];
        reward[`${s}|${a}`] = R2(s, a);
      }
    }
    const mdp = new MDP('a', actlist, [], transitions, reward, null, Math.sqrt(gamma));
    const pi1 = bestPolicy(mdp, valueIteration(mdp, 1e-9));
    assert.deepEqual(Object.fromEntries(S.map((s) => [s, pi1.get(s)])), pi3);
  }
});

const policyKey = (mdp, pi) => JSON.stringify(mdp.toArrows(pi));

// 17-Making-Complex-Decision/ex_8
test('ch17_ex8: the max is a non-expansion, so the Bellman update is a contraction by gamma', () => {
  const mdp = env, rng = mulberry32(8), u = (a, b) => a + (b - a) * rng();
  const bellman = (U) => new Map([...mdp.states].map((s) => [s, mdp.R(s) + mdp.gamma * Math.max(...[...mdp.actions(s)]
    .map((a) => mdp.T(s, a).reduce((sum, [p, s1]) => sum + p * U.get(s1), 0)))]));
  for (let i = 0; i < 100; i++) {
    const f = [0, 1, 2, 3].map(() => u(-5, 5)), g = [0, 1, 2, 3].map(() => u(-5, 5));
    assert.ok(Math.abs(Math.max(...f) - Math.max(...g)) <= Math.max(...f.map((x, k) => Math.abs(x - g[k]))) + 1e-12); // part (a)
    const U = new Map([...mdp.states].map((s) => [s, u(-3, 3)])), V = new Map([...mdp.states].map((s) => [s, u(-3, 3)]));
    const BU = bellman(U), BV = bellman(V), dist = Math.max(...[...mdp.states].map((s) => Math.abs(U.get(s) - V.get(s))));
    assert.ok(Math.max(...[...mdp.states].map((s) => Math.abs(BU.get(s) - BV.get(s)))) <= mdp.gamma * dist + 1e-12); // as in the community answer
  }
});

// 17-Making-Complex-Decision/ex_7
test('ch17_ex7: the optimal 4x3 policy changes only at a few thresholds of the living reward', () => {
  const policy = (r) => {
    const mdp = new GridMDP([[r, r, r, +1], [r, null, r, -1], [r, r, r, r]], [[3, 2], [3, 1]]);
    return policyKey(mdp, bestPolicy(mdp, valueIteration(mdp, 1e-7)));
  };
  const lo = -2, hi = -0.05, h = 0.02; // above, the utilities saturate and ties make the policy arbitrary
  const thresholds = [];
  let prev = policy(lo);
  for (let r = lo + h; r <= hi + 1e-9; r += h) {
    const cur = policy(r);
    if (cur !== prev) {
      let a = r - h, b = r;
      while (b - a > 1e-4) { const m = (a + b) / 2; if (policy(m) === prev) a = m; else b = m; }
      thresholds.push((a + b) / 2);
      assert.notEqual(policy(a), policy(b));
    }
    prev = cur;
  }
  assert.ok(thresholds.length >= 3, `${thresholds}`);
  // between two consecutive thresholds the policy does not change
  const cuts = [lo, ...thresholds, hi];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i] + 2e-3, cuts[i + 1] - 2e-3];
    if (b <= a) continue;
    const p = policy(a);
    for (let k = 1; k <= 3; k++) assert.equal(policy(a + ((b - a) * k) / 3), p);
  }
  // as in the community answer: the policy in (1,1), (2,1), (3,1), (4,1), (3,2) inside each range of R
  // (thresholds -1.6497, -1.5643, -0.7311, -0.4526, -0.0850, -0.0448, -0.0274, -0.0221), with gamma ~ 1
  const names = new Map([[NORTH, 'Up'], [SOUTH, 'Down'], [WEST, 'Left'], [EAST, 'Right']]);
  const grid = (r) => new GridMDP([[r, r, r, +1], [r, null, r, -1], [r, r, r, r]], [[3, 2], [3, 1]], [0, 0], 0.999999);
  const table = [[-1.8, 'Right Right Right Up Right'], [-1.6, 'Right Right Right Up Up'], [-1.1, 'Right Right Up Up Up'],
    [-0.6, 'Up Right Up Up Up'], [-0.27, 'Up Right Up Left Up'], [-0.065, 'Up Left Up Left Up'], [-0.036, 'Up Left Left Left Up'],
    [-0.025, 'Up Left Left Left Left'], [-0.012, 'Up Left Left Down Left']];
  for (const [r, row] of table) {
    const mdp = grid(r), pi = bestPolicy(mdp, valueIteration(mdp, 1e-6));
    assert.equal(['0,0', '1,0', '2,0', '3,0', '2,1'].map((st) => names.get(pi.get(st))).join(' '), row, String(r));
    assert.deepEqual(['0,1', '0,2', '1,2', '2,2'].map((st) => names.get(pi.get(st))), ['Up', 'Right', 'Right', 'Right']);
  }
  const mdp = grid(-0.06), U = valueIteration(mdp, 1e-6);
  assert.deepEqual([NORTH, WEST].map((a) => expectedUtility(a, '2,0', U, mdp).toFixed(3)), ['0.568', '0.509']);
});

/** The game of the line from Figure 5.17 generalised to n squares (see ch05_ex8). */
function lineGameStates(n) {
  const moves = (s) => {
    if (s.a === n || s.b === 1) return [];
    const [me, other] = s.turn === 'A' ? [s.a, s.b] : [s.b, s.a];
    const out = [];
    for (const d of [-1, 1]) {
      let to = me + d;
      if (to === other) to += d;
      if (to >= 1 && to <= n) out.push(s.turn === 'A' ? { a: to, b: s.b, turn: 'B' } : { a: s.a, b: to, turn: 'A' });
    }
    return out;
  };
  const states = [];
  for (let a = 1; a <= n; a++) for (let b = 1; b <= n; b++) if (a !== b) for (const turn of ['A', 'B']) states.push({ a, b, turn });
  return [states, moves];
}

// 17-Making-Complex-Decision/ex_9
test('ch17_ex9: two-player value iteration on the line game reaches the minimax result', () => {
  for (let n = 3; n <= 6; n++) {
    const [states, moves] = lineGameStates(n);
    const key = (s) => `${s.a},${s.b},${s.turn}`;
    const R = (s) => (s.a === n ? 1 : s.b === 1 ? -1 : 0);
    let U = new Map(states.map((s) => [key(s), R(s)]));
    for (let it = 0; ; it++) {
      const U1 = new Map(states.map((s) => {
        const next = moves(s).map((t) => U.get(key(t)));
        if (!next.length) return [key(s), R(s)];
        return [key(s), s.turn === 'A' ? Math.max(...next) : Math.min(...next)];
      }));
      const delta = Math.max(...states.map((s) => Math.abs(U1.get(key(s)) - U.get(key(s)))));
      U = U1;
      if (delta === 0) break;
      assert.ok(it < 1000);
    }
    const start = { a: 1, b: n, turn: 'A' };
    assert.equal(U.get(key(start)), n % 2 === 0 ? 1 : -1, `n = ${n}`);
    // the greedy policy at the start keeps that value
    const best = moves(start).reduce((x, y) => (U.get(key(y)) > U.get(key(x)) ? y : x));
    assert.equal(U.get(key(best)), U.get(key(start)));
    // as in the community answer: the final U_A / U_B of the nonterminal states for n = 4
    if (n === 4) {
      const expected = { '1,4': [1, -1], '2,4': [1, 1], '3,4': [1, 1], '1,3': [-1, -1], '2,3': [1, -1], '1,2': [-1, -1], '3,2': [1, -1] };
      for (const [ab, values] of Object.entries(expected)) assert.deepEqual([U.get(`${ab},A`), U.get(`${ab},B`)], values, ab);
    }
  }
});

// 17-Making-Complex-Decision/ex_10
test('ch17_ex10: value and policy iteration agree on the 3x3 world for every r', () => {
  for (const r of [-100, -3, 0, 3]) {
    const mdp = new GridMDP([[r, -1, +10], [-1, -1, -1], [-1, -1, -1]], [[2, 2]], [0, 0], 0.99);
    const U = valueIteration(mdp, 1e-4);
    const vi = bestPolicy(mdp, U), pi = policyIteration(mdp, mulberry32(10));
    for (const s of mdp.states) {
      // the two policies pick actions of the same expected utility (equal up to ties)
      const q = (a) => expectedUtility(a, s, U, mdp);
      assert.ok(Math.abs(q(vi.get(s)) - q(pi.get(s))) < 1e-3, `r = ${r}, ${s}`);
    }
  }
  // as in the community answer: policies (top row first) and utilities
  const arrows = new Map([[NORTH, '^'], [SOUTH, 'v'], [WEST, '<'], [EAST, '>'], [null, '.'], [undefined, '.']]);
  const table = [[-100, '> > . v > ^ > > ^', [-103.16, 8.46, 10, 3.51, 7.11, 8.46, 4.37, 5.79, 6.97]],
    [-3, '> > . > > ^ > > ^', [4.72, 8.46, 10, 5.56, 7.11, 8.46, 4.59, 5.79, 6.97]],
    [0, '> > . ^ ^ ^ ^ ^ ^', [8.21, 8.48, 10, 6.90, 7.23, 8.48, 5.61, 5.98, 7.00]],
    [3, '^ < . ^ < v ^ < <', [251.36, 246.45, 10, 246.45, 242.14, 230.64, 241.67, 237.93, 233.38]]];
  const cells = [2, 1, 0].flatMap((y) => [0, 1, 2].map((x) => `${x},${y}`));
  for (const [r, policy, utilities] of table) {
    const mdp = new GridMDP([[r, -1, +10], [-1, -1, -1], [-1, -1, -1]], [[2, 2]], [0, 0], 0.99);
    const U = valueIteration(mdp, 1e-8), pi = bestPolicy(mdp, U);
    if (r === 3 && pi.get('0,2') === WEST) pi.set('0,2', NORTH); // Up and Left into the corner tie
    assert.equal(cells.map((c) => arrows.get(pi.get(c))).join(' '), policy, String(r));
    assert.deepEqual(cells.map((c) => U.get(c).toFixed(2)), utilities.map((u) => u.toFixed(2)));
  }
});

/** The 101 x 3 world: from S, Up leads to +50 then n squares of -1, Down to -50 then n of +1. */
function world101(gamma, n = 100) {
  const transitions = { S: { up: [[1, 'U0']], down: [[1, 'D0']] } }, reward = { S: 0 };
  for (const [row, first, rest] of [['U', 50, -1], ['D', -50, 1]]) {
    for (let i = 0; i <= n; i++) {
      reward[row + i] = i === 0 ? first : rest;
      if (i < n) transitions[row + i] = { right: [[1, row + (i + 1)]] };
    }
  }
  const actlist = (s) => (s === 'S' ? ['up', 'down'] : ['right']);
  const acts = new Proxy({}, { get: (_, s) => actlist(s) });
  return new MDP('S', acts, [`U${n}`, `D${n}`], transitions, reward, null, gamma);
}

// 17-Making-Complex-Decision/ex_11
test('ch17_ex11: Up against Down in the 101 x 3 world as a function of gamma', () => {
  const tail = (g) => { let t = 0; for (let k = 1; k <= 100; k++) t += g ** k; return t; };
  for (const g of [0.5, 0.9, 0.98, 0.99]) {
    const U = valueIteration(world101(g), 1e-9);
    assert.ok(Math.abs(U.get('U0') - (50 - tail(g))) < 1e-6);
    assert.ok(Math.abs(U.get('D0') - (-50 + tail(g))) < 1e-6);
  }
  // Up is better while the tail sum is below 50: find the switch by bisection
  let a = 0.5, b = 0.9999;
  while (b - a > 1e-9) { const m = (a + b) / 2; if (tail(m) < 50) a = m; else b = m; }
  const choice = (g) => { const mdp = world101(g); return bestPolicy(mdp, valueIteration(mdp, 1e-9)).get('S'); };
  assert.equal(choice(a - 1e-4), 'up');
  assert.equal(choice(b + 1e-4), 'down');
  assert.ok(a > 0.98 && a < 0.99);
});

// 17-Making-Complex-Decision/ex_12
test('ch17_ex12: policy iteration from b everywhere agrees with value iteration on the three-state MDP', () => {
  const transitions = {
    1: { a: [[0.8, '2'], [0.2, '1']], b: [[0.1, '3'], [0.9, '1']] },
    2: { a: [[0.8, '1'], [0.2, '2']], b: [[0.1, '3'], [0.9, '2']] },
  };
  const mdp = new MDP('1', ['a', 'b'], ['3'], transitions, { 1: -1, 2: -2, 3: 0 }, null, 0.999);
  const pi = policyIteration(mdp, () => 0.99); // the second action, b, in every state
  const U = valueIteration(mdp, 1e-6);
  const vi = bestPolicy(mdp, U);
  for (const s of ['1', '2']) assert.equal(pi.get(s), vi.get(s));
  assert.deepEqual([vi.get('1'), vi.get('2')], ['b', 'a']);
  const Upi = policyEvaluation(pi, new Map([...mdp.states].map((s) => [s, 0])), mdp, 5000);
  for (const s of ['1', '2', '3']) assert.ok(Math.abs(Upi.get(s) - U.get(s)) < 1e-2, s);
  // as in the community answer: the steps of exact policy iteration (a 2x2 linear system per evaluation)
  const steps = (gamma, start) => {
    const out = [];
    let policy = { ...start };
    for (;;) {
      const A = [[1, 0], [0, 1]], rhs = [-1, -2];
      [1, 2].forEach((st, i) => { for (const [p, s1] of transitions[st][policy[st]]) if (s1 !== '3') A[i][Number(s1) - 1] -= gamma * p; });
      const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
      const u = [(rhs[0] * A[1][1] - A[0][1] * rhs[1]) / det, (A[0][0] * rhs[1] - A[1][0] * rhs[0]) / det];
      out.push([policy[1] + policy[2], u.map((x) => Math.round(x * 100) / 100)]);
      const Uv = { 1: u[0], 2: u[1], 3: 0 };
      const next = Object.fromEntries([1, 2].map((st) => [st, ['a', 'b'].reduce((x, y) => {
        const q = (act) => transitions[st][act].reduce((sum, [p, s1]) => sum + p * Uv[s1], 0);
        return q(y) > q(x) ? y : x;
      })]));
      if (next[1] === policy[1] && next[2] === policy[2]) return out;
      policy = next;
    }
  };
  assert.deepEqual(steps(1, { 1: 'b', 2: 'b' }), [['bb', [-10, -20]], ['ba', [-10, -12.5]]]);
  assert.deepEqual(steps(0.9, { 1: 'a', 2: 'a' }), [['aa', [-14.68, -15.32]], ['bb', [-5.26, -10.53]], ['ba', [-5.26, -7.06]]]);
  // with gamma = 1 the evaluation of (a, a) is singular
  assert.ok(Math.abs((1 - 0.2) * (1 - 0.2) - 0.8 * 0.8) < 1e-12);
});

// 17-Making-Complex-Decision/ex_13
test('ch17_ex13: simulated returns of the policy-iteration policy match the utilities', () => {
  const pi = policyIteration(env, mulberry32(13));
  const U = policyEvaluation(pi, new Map([...env.states].map((s) => [s, 0])), env, 500);
  const rng = mulberry32(31), runs = 1500;
  for (const start of env.states) {
    if (env.terminals.has(start)) continue;
    let total = 0;
    for (let i = 0; i < runs; i++) {
      let s = start, discount = 1;
      for (let t = 0; t < 1000; t++) {
        total += discount * env.R(s);
        if (env.terminals.has(s)) break;
        discount *= env.gamma;
        s = sample(env.T(s, pi.get(s)), rng);
      }
    }
    assert.ok(Math.abs(total / runs - U.get(start)) < 0.05, `${start}: ${total / runs} vs ${U.get(start)}`);
  }  // as in the community answer: the utilities of the book (gamma = 1), in book coordinates
  const book = new GridMDP([[-0.04, -0.04, -0.04, +1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]], [[3, 2], [3, 1]], [0, 0], 0.999999);
  const Ub = valueIteration(book, 1e-7);
  const expected = { '1,1': '0.705', '1,2': '0.762', '1,3': '0.812', '2,1': '0.655', '2,3': '0.868', '3,1': '0.611',
    '3,2': '0.660', '3,3': '0.918', '4,1': '0.388' };
  assert.deepEqual(Object.fromEntries([...book.states].filter((st) => !book.terminals.has(st))
    .map((st) => [st.split(',').map((v) => Number(v) + 1).join(','), Ub.get(st).toFixed(3)])), expected);
});

// 17-Making-Complex-Decision/ex_15
test('ch17_ex15: belief update of the 4x3 POMDP with the wall-count sensor', () => {
  const states = [...env.states];
  const walls = (s) => [[1, 0], [0, 1], [-1, 0], [0, -1]].filter((d) => env.go(s, d) === s).length;
  const actions = [EAST, NORTH, WEST, SOUTH];
  const row = (s, a) => {
    const out = states.map(() => 0);
    for (const [p, s1] of env.terminals.has(s) ? [[1, s]] : env.T(s, a)) out[states.indexOf(s1)] += p;
    return out;
  };
  const tProb = actions.map((a) => states.map((s) => row(s, a)));
  const eProb = actions.map(() => states.map((s) => [0, 1, 2, 3, 4].map((o) => (walls(s) === o ? 1 : 0))));
  const pomdp = new POMDP(['0', '1', '2', '3'], tProb, eProb, actions.map(() => states.map((s) => env.R(s))), states, 0.95);
  const b0 = states.map((s) => (env.terminals.has(s) ? 0 : 1 / 9));
  // Bayes by hand: predict with the transition model of Left, weigh by the sensor, normalise
  const bayes = (b) => {
    const pred = new Map(states.map((s) => [s, 0]));
    states.forEach((s, i) => { for (const [p, s1] of env.terminals.has(s) ? [[1, s]] : env.T(s, WEST)) pred.set(s1, pred.get(s1) + p * b[i]); });
    const w = states.map((s) => (walls(s) === 1 ? pred.get(s) : 0));
    const z = w.reduce((x, y) => x + y, 0);
    return w.map((x) => x / z);
  };
  const b1 = updateBelief(pomdp, b0, '2', 1);
  const b2 = updateBelief(pomdp, b1, '2', 1);
  for (const [got, want] of [[b1, bayes(b0)], [b2, bayes(bayes(b0))]]) {
    assert.ok(Math.abs(got.reduce((x, y) => x + y, 0) - 1) < 1e-12);
    got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-12));
    // one wall is seen only in the third column, so the belief lives there
    states.forEach((s, i) => { if (walls(s) !== 1) assert.equal(got[i], 0); });
  }
});

// 17-Making-Complex-Decision/ex_17
test('ch17_ex17: value iteration on the two-state POMDP with an asymmetric sensor', () => {
  const T = [[[0.9, 0.1], [0.1, 0.9]], [[0.1, 0.9], [0.9, 0.1]]]; // stay, go
  const E = [[[0.9, 0.1], [0.5, 0.5]], [[0.9, 0.1], [0.5, 0.5]]];
  const pomdp = new POMDP(['0', '1'], T, E, [[0, 1], [0, 1]], ['0', '1'], 0.8);
  const U = pomdpValueIteration(pomdp, 0.1);
  const alphas = [...U.values()].flat();
  const envelope = (x) => Math.max(...alphas.map(([u0, u1]) => (1 - x) * u0 + x * u1));
  // the upper envelope is convex
  for (let i = 1; i < 100; i++) assert.ok(envelope(i / 100) <= (envelope((i - 1) / 100) + envelope((i + 1) / 100)) / 2 + 1e-9);
  // and it is at least the value of always doing the same action
  for (const a of [0, 1]) {
    let alpha = [0, 0];
    for (let k = 0; k < 2000; k++) alpha = [0, 1].map((s) => pomdp.rewards[a][s] + pomdp.gamma * (T[a][s][0] * alpha[0] + T[a][s][1] * alpha[1]));
    for (let i = 0; i <= 10; i++) {
      const x = i / 10;
      assert.ok(envelope(x) >= (1 - x) * alpha[0] + x * alpha[1] - 0.1, `${a} ${x}`);
    }
  }
});

// 17-Making-Complex-Decision/ex_18
test('ch17_ex18: a dominant strategy equilibrium is a Nash equilibrium, not vice versa', () => {
  const rng = mulberry32(18);
  let withDominant = 0;
  for (let i = 0; i < 300; i++) {
    const m = () => [0, 1].map(() => [0, 1].map(() => Math.floor(rng() * 10)));
    const [p1, p2] = [m(), m()];
    const r = dominantStrategy(p1), c = dominantStrategy(transpose(p2));
    if (r !== null && c !== null) {
      withDominant++;
      assert.ok(pureNashEquilibria(p1, p2).some(([x, y]) => x === r && y === c));
    }
  }
  assert.ok(withDominant > 10);
  const coord1 = [[2, 0], [0, 1]], coord2 = [[1, 0], [0, 2]];
  assert.deepEqual(pureNashEquilibria(coord1, coord2), [[0, 0], [1, 1]]);
  assert.equal(dominantStrategy(coord1), null);
  assert.equal(dominantStrategy(transpose(coord2)), null);
});

/** Whether the mixed row strategy earns at least value against every pure column. */
function guarantees(payoff, row, value) {
  return payoff[0].every((_, j) => row.reduce((t, p, i) => t + p * payoff[i][j], 0) >= value - 1e-9) &&
    row.every((p) => p >= -1e-12) && Math.abs(row.reduce((a, b) => a + b, 0) - 1) < 1e-9;
}

// 17-Making-Complex-Decision/ex_19
test('ch17_ex19: rock-paper-scissors-fire-water has value 0', () => {
  const names = ['rock', 'paper', 'scissors', 'fire', 'water'];
  const beats = { rock: ['scissors', 'water'], paper: ['rock', 'water'], scissors: ['paper', 'water'],
    fire: ['rock', 'paper', 'scissors'], water: ['fire'] };
  const payoff = names.map((x) => names.map((y) => (beats[x].includes(y) ? 1 : beats[y].includes(x) ? -1 : 0)));
  const [value, row, col] = solveZeroSumGame(payoff);
  assert.ok(Math.abs(value) < 1e-9);
  assert.ok(guarantees(payoff, row, value));
  // the game is symmetric, so the column strategy also guarantees 0 to the other player
  assert.ok(guarantees(transpose(payoff).map((r) => r.map((x) => -x)), col, -value));
  // as in the community answer: 1/9 for rock, paper and scissors, 1/3 for fire and water
  [1 / 9, 1 / 9, 1 / 9, 1 / 3, 1 / 3].forEach((x, i) => assert.ok(Math.abs(row[i] - x) < 1e-6));
});

// 17-Making-Complex-Decision/ex_20
test('ch17_ex20: three-finger Morra has value 0', () => {
  const f = [1, 2, 3];
  const payoff = f.map((i) => f.map((j) => ((i + j) % 2 === 0 ? i + j : -(i + j))));
  const [value, row, col] = solveZeroSumGame(payoff);
  assert.ok(Math.abs(value) < 1e-9);
  assert.ok(guarantees(payoff, row, value));
  assert.ok(guarantees(transpose(payoff).map((r) => r.map((x) => -x)), col, -value));
});

// 17-Making-Complex-Decision/ex_22
test('ch17_ex22: the Fed and the politicians, pure Nash equilibrium and iterated dominance', () => {
  // rows: politicians contract, do nothing, expand; columns: the Fed, the same
  const pol = [[1, 4, 6], [2, 5, 9], [3, 7, 8]];
  const fed = [[7, 9, 6], [8, 5, 4], [3, 2, 1]];
  const eq = pureNashEquilibria(pol, fed);
  for (const [i, j] of eq) {
    assert.ok(pol.every((r) => r[j] <= pol[i][j]));
    assert.ok(fed[i].every((x) => x <= fed[i][j]));
  }
  assert.deepEqual(eq, [[2, 0]]);
  assert.deepEqual(iteratedDominance(pol, fed), [[2], [0]]);
  // as in the community answer: (3, 3) is not Pareto optimal, the outcomes better for both are these
  const better = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (fed[i][j] > 3 && pol[i][j] > 3) better.push(`${fed[i][j]},${pol[i][j]}`);
  assert.deepEqual(better.sort(), ['4,9', '5,5', '6,6', '9,4']);
});

// 17-Making-Complex-Decision/ex_21
test('ch17_ex21: the repeated prisoner dilemma with continuation probability X', () => {
  const refuse = (X) => -1 / (1 - X), testify = (X) => (-5 * X) / (1 - X);
  const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
  close(refuse(0.2), -1.25); // as in the community answer
  close(testify(0.2), -1.25); // as in the community answer
  assert.ok(refuse(0.05).toFixed(3) === '-1.053' && testify(0.05).toFixed(3) === '-0.263'); // as in the community answer
  // the same values by summing the discounted streams of payoffs
  for (const X of [0.05, 0.2, 0.5]) {
    let r = 0, t = 0;
    for (let k = 0; k < 2000; k++) { r += X ** k * -1; if (k) t += X ** k * -5; }
    close(r, refuse(X));
    close(t, testify(X));
  }
  // the X at which the two are worth the same, by bisection: as in the community answer
  let a = 0.01, b = 0.9;
  for (let i = 0; i < 100; i++) { const m = (a + b) / 2; if ((refuse(m) - testify(m) < 0) === (refuse(a) - testify(a) < 0)) a = m; else b = m; }
  close((a + b) / 2, 0.2);
});

// 17-Making-Complex-Decision/ex_25
test('ch17_ex25: the home and visitor teams in the pact of the community answer', () => {
  const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9, `${a} != ${b}`);
  const expected = (p, q) => [2 * p + 0.22 * (2 * q + (0.9 - q) + 0.1), 2 * (0.78 - p) + 0.22 * (2 * (0.9 - q) + q + 0.1)];
  const rng = mulberry32(25);
  for (let i = 0; i < 200; i++) {
    const p = 0.78 * rng(), q = 0.9 * rng(), [home, visitor] = expected(p, q);
    close(home, 2 * p + 0.22 * (1 + q)); // as in the community answer
    close(visitor, 1.56 - 2 * p + 0.22 * (1.9 - q)); // as in the community answer
    close(home + visitor, 2.198); // as in the community answer
    const pact = 1 + q > home && 1.9 - q > visitor;
    assert.equal(pact, 0.039 + 0.39 * q < p && p < 0.39 + 0.39 * q); // as in the community answer
  }
  assert.ok((0.039 + 0.39 * 0.45).toFixed(2) === '0.21' && (0.39 * 1.45).toFixed(2) === '0.57'); // as in the community answer
});
