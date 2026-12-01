import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MDP, GridMDP, genGrid, sequentialDecisionEnvironment, valueIteration, bestPolicy, policyIteration,
  policyEvaluation, POMDP, pomdpValueIteration, updateBelief, pomdpLookahead, mulberry32, WEST,
} from '../mdp.js';

const env1 = new GridMDP([[-0.1, -0.1, -0.1, +1], [-0.1, null, -0.1, -1], [-0.1, -0.1, -0.1, -0.1]], [[3, 2], [3, 1]]);
const env2 = new GridMDP([[-2, -2, -2, +1], [-2, null, -2, -1], [-2, -2, -2, -2]], [[3, 2], [3, 1]]);
const env3 = new GridMDP([[-1.0, -0.1, -0.1, -0.1, -0.1, 0.5], [-0.1, null, null, -0.5, -0.1, -0.1],
  [-0.1, null, 1.0, 3.0, null, -0.1], [-0.1, -0.1, -0.1, null, null, -0.1], [0.5, -0.1, -0.1, -0.1, -0.1, -1.0]],
[[2, 2], [3, 2], [0, 4], [5, 0]]);

const approxMap = (U, expected, tol = 1e-6) => {
  assert.equal(U.size, Object.keys(expected).length);
  for (const [s, v] of Object.entries(expected)) assert.ok(Math.abs(U.get(s) - v) <= tol, `${s}: ${U.get(s)} != ${v}`);
};

test('genGrid reproduces Figure 17.1 and places obstacles', () => {
  assert.deepEqual(genGrid(), [[-0.04, -0.04, -0.04, 1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]]);
  assert.deepEqual(genGrid(5, 5, [[4, 3], [4, 2]], 0.04, [1, -1], [[0, 3], [2, 3], [3, 1]]), [
    [0.04, 0.04, 0.04, 0.04, 0.04], [null, 0.04, null, 0.04, 1], [0.04, 0.04, 0.04, 0.04, -1],
    [0.04, 0.04, 0.04, null, 0.04], [0.04, 0.04, 0.04, 0.04, 0.04]]);
});

test('valueIteration on the 4x3 world (Figure 17.3)', () => {
  approxMap(valueIteration(sequentialDecisionEnvironment, 0.01), {
    '3,2': 1.0, '3,1': -1.0, '3,0': 0.12958868267972745, '0,1': 0.39810203830605462,
    '0,2': 0.50928545646220924, '1,0': 0.25348746162470537, '0,0': 0.29543540628363629,
    '1,2': 0.64958064617168676, '2,0': 0.34461306281476806, '2,1': 0.48643676237737926,
    '2,2': 0.79536093684710951 });
  approxMap(valueIteration(env2, 0.01), {
    '3,2': 1.0, '3,1': -1.0, '3,0': -3.5141584808407855, '0,1': -7.8000009574737180,
    '0,2': -6.1064293596058830, '1,0': -7.1012549580376760, '0,0': -8.5872244532783200,
    '1,2': -3.9653547121245810, '2,0': -5.3099468802901630, '2,1': -3.3543366255753995,
    '2,2': -1.7383376462930498 });
});

test('bestPolicy follows the utilities (Figure 17.2)', () => {
  const arrows = (env) => env.toArrows(bestPolicy(env, valueIteration(env, 0.01)));
  assert.deepEqual(arrows(sequentialDecisionEnvironment), [['>', '>', '>', '.'], ['^', null, '^', '.'], ['^', '>', '^', '<']]);
  assert.deepEqual(arrows(env1), [['>', '>', '>', '.'], ['^', null, '^', '.'], ['^', '>', '^', '<']]);
  assert.deepEqual(arrows(env2), [['>', '>', '>', '.'], ['^', null, '>', '.'], ['>', '>', '>', '^']]);
  assert.deepEqual(arrows(env3), [['.', '>', '>', '>', '>', '>'], ['v', null, null, '>', '>', '^'],
    ['v', null, '.', '.', null, '^'], ['v', '<', 'v', null, null, '^'], ['<', '<', '<', '<', '<', '.']]);
});

test('policyIteration finds the optimal policy', () => {
  for (const seed of [1, 2, 3]) {
    const env = sequentialDecisionEnvironment;
    assert.deepEqual(env.toArrows(policyIteration(env, mulberry32(seed))),
      [['>', '>', '>', '.'], ['^', null, '^', '.'], ['^', '>', '^', '<']]);
  }
  assert.deepEqual(env2.toArrows(policyIteration(env2, mulberry32(7))),
    [['>', '>', '>', '.'], ['^', null, '>', '.'], ['>', '>', '>', '^']]);
});

test('policyEvaluation solves the Bellman equations of a fixed policy', () => {
  const mdp = sequentialDecisionEnvironment;
  const pi = bestPolicy(mdp, valueIteration(mdp, 0.001));
  const U = policyEvaluation(pi, new Map([...mdp.states].map((s) => [s, 0])), mdp, 200);
  for (const s of mdp.states) {
    const rhs = mdp.R(s) + mdp.gamma * mdp.T(s, pi.get(s)).reduce((acc, [p, s1]) => acc + p * U.get(s1), 0);
    assert.ok(Math.abs(U.get(s) - rhs) < 1e-9);
  }
  const Ustar = valueIteration(mdp, 0.0001);
  for (const s of mdp.states) assert.ok(Math.abs(U.get(s) - Ustar.get(s)) < 1e-4);
  const left = new Map([...pi].map(([s, a]) => [s, a === null ? null : WEST]));
  assert.ok(policyEvaluation(left, new Map([...mdp.states].map((s) => [s, 0])), mdp, 200).get('0,0') < U.get('0,0'));
});

test('MDP with an explicit transition model', () => {
  const t = { a: { plan1: [[0.2, 'a'], [0.3, 'b'], [0.3, 'c'], [0.2, 'd']], plan2: [[0.4, 'a'], [0.15, 'b'], [0.45, 'c']],
    plan3: [[0.2, 'a'], [0.5, 'b'], [0.3, 'c']] },
  b: { plan1: [[0.2, 'a'], [0.6, 'b'], [0.2, 'c'], [0.1, 'd']], plan2: [[0.6, 'a'], [0.2, 'b'], [0.1, 'c'], [0.1, 'd']],
    plan3: [[0.3, 'a'], [0.3, 'b'], [0.4, 'c']] },
  c: { plan1: [[0.3, 'a'], [0.5, 'b'], [0.1, 'c'], [0.1, 'd']], plan2: [[0.5, 'a'], [0.3, 'b'], [0.1, 'c'], [0.1, 'd']],
    plan3: [[0.1, 'a'], [0.3, 'b'], [0.1, 'c'], [0.5, 'd']] } };
  const mdp = new MDP('a', new Set(['plan1', 'plan2', 'plan3']), ['d'], t);
  assert.deepEqual(mdp.states, new Set(['a', 'b', 'c', 'd']));
  assert.deepEqual(mdp.T('a', 'plan3'), [[0.2, 'a'], [0.5, 'b'], [0.3, 'c']]);
  assert.deepEqual(new Set(mdp.actions('a')), new Set(['plan1', 'plan2', 'plan3']));
  assert.deepEqual(mdp.actions('d'), [null]);
});

const tiger = (t = [[[0.65, 0.35], [0.65, 0.35]], [[0.65, 0.35], [0.65, 0.35]], [[1.0, 0.0], [0.0, 1.0]]],
  e = [[[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]], [[0.8, 0.2], [0.3, 0.7]]],
  r = [[5, -10], [-20, 5], [-1, -1]]) => new POMDP(['0', '1', '2'], t, e, r, ['0', '1'], 0.95);

const lastPlanSum = (U) => {
  let sum = 0;
  for (const plans of U.values()) { sum = 0; for (const plan of plans) sum += plan.reduce((a, b) => a + b, 0); }
  return sum;
};

test('pomdpValueIteration (Figure 17.16)', () => {
  const s1 = lastPlanSum(pomdpValueIteration(tiger(), 5));
  assert.ok(s1 > -12.77 && s1 < -12.75, `${s1}`);
  const pomdp = tiger([[[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]], [[1.0, 0.0], [0.0, 1.0]]],
    [[[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]], [[0.85, 0.15], [0.15, 0.85]]],
    [[-100, 10], [10, -100], [-1, -1]]);
  const s2 = lastPlanSum(pomdpValueIteration(pomdp, 100));
  assert.ok((s2 > -77.31 && s2 < -77.25) || (s2 > 799 && s2 < 800), `${s2}`);
});

test('updateBelief (Equation 17.17)', () => {
  const b = updateBelief(tiger(), [0.5, 0.5], '2', 0);
  assert.ok(Math.abs(b[0] - 0.8 / 1.1) < 1e-12 && Math.abs(b[1] - 0.3 / 1.1) < 1e-12);
});

test('pomdpLookahead gathers information when the state is unknown', () => {
  assert.equal(pomdpLookahead(tiger(), [0.9, 0.1], 1), '0');
  assert.equal(pomdpLookahead(tiger(), [0.1, 0.9], 1), '1');
  assert.equal(pomdpLookahead(tiger(), [0.5, 0.5], 2), '2');
});

test('edge cases: zero rewards, terminal-only and one-state MDPs, k = 0, impossible observations, depth 0', () => {
  // a square of reward 0 is a state, not an obstacle
  const flat = new GridMDP([[0, 0, +1], [0, null, -1]], [[2, 1], [2, 0]]);
  assert.equal(flat.states.size, 5);
  assert.deepEqual(flat.T('0,0', flat.actions('0,0')[1])[0], [0.8, '0,1']);
  assert.equal(bestPolicy(flat, valueIteration(flat, 1e-6)).get('1,1').join(','), '1,0');
  // an explicit MDP whose terminal state has no transitions: its null action stays put with probability 0
  const t = { a: { go: [[1, 'b']], stay: [[1, 'a']] } };
  const mdp = new MDP('a', ['go', 'stay'], ['b'], t, { a: -1, b: 10 });
  assert.deepEqual(mdp.T('b', null), [[0, 'b']]);
  const U = valueIteration(mdp, 1e-9);
  assert.equal(U.get('b'), 10);
  assert.ok(Math.abs(U.get('a') - (-1 + 0.9 * 10)) < 1e-9);
  assert.equal(policyIteration(mdp, () => 0.99).get('a'), 'go');
  // a single terminal state is worth its reward
  const one = new MDP('s', ['x'], ['s'], {}, { s: 3 }, ['s']);
  assert.equal(valueIteration(one).get('s'), 3);
  assert.equal(bestPolicy(one, valueIteration(one)).get('s'), null);
  assert.throws(() => new MDP('s', ['x'], ['s'], {}, { s: 3 }, ['s'], 0));
  assert.throws(() => new MDP('s', ['x'], ['s'], {}, { s: 3 }, ['s'], 1.5));
  // no sweep leaves the utilities as they were
  const U0 = new Map([...env1.states].map((s) => [s, 0]));
  assert.deepEqual(policyEvaluation(bestPolicy(env1, valueIteration(env1)), U0, env1, 0), U0);
  // an observation of probability zero leaves the predicted belief
  const certain = tiger(undefined, [[[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]], [[1, 0], [1, 0]]]);
  assert.deepEqual(updateBelief(certain, [0.5, 0.5], '2', 1), [0.5, 0.5]);
  // a lookahead of depth 0 is the greedy choice of depth 1
  assert.equal(pomdpLookahead(tiger(), [0.9, 0.1], 0), pomdpLookahead(tiger(), [0.9, 0.1], 1));
});

test('edge cases: policy iteration and evaluation on terminal states, ties and empty policies', () => {
  // the only state is terminal: its action is null and its utility its reward
  const one = new MDP('s', ['x'], ['s'], {}, { s: 3 }, ['s']);
  assert.deepEqual([...policyIteration(one, mulberry32(1))], [['s', null]]);
  assert.equal(policyEvaluation(new Map([['s', null]]), new Map([['s', 0]]), one, 5).get('s'), 3);
  // an empty policy takes no action anywhere, so every state is worth its reward
  const t = { a: { go: [[1, 'b']], stay: [[1, 'a']] } };
  const mdp = new MDP('a', ['go', 'stay'], ['b'], t, { a: -1, b: 10 });
  const U = policyEvaluation(new Map(), new Map([['a', 0], ['b', 0]]), mdp, 5);
  assert.deepEqual([U.get('a'), U.get('b')], [-1, 10]);
  // two actions with the same effect: the policy it starts from is kept, whichever it is
  const same = new MDP('a', ['left', 'right'], ['b'], { a: { left: [[1, 'b']], right: [[1, 'b']] } }, { a: 0, b: 1 });
  assert.equal(policyIteration(same, () => 0).get('a'), 'left');
  assert.equal(policyIteration(same, () => 0.99).get('a'), 'right');
});

test('edge cases: POMDP value iteration with a perfect sensor and a short horizon', () => {
  // a perfect sensor and gamma near 0: the utility of a corner of the belief simplex is the
  // best immediate reward in that state (5 for opening the first door when the tiger is behind
  // the second), and the middle is worth the best expected reward, -1 for listening
  const perfect = tiger(undefined, [[[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]], [[1, 0], [0, 1]]]);
  perfect.gamma = 1e-9;
  const plans = [...pomdpValueIteration(perfect, 0.1).values()].flat();
  const utility = (b) => Math.max(...plans.map((alpha) => alpha[0] * b[0] + alpha[1] * b[1]));
  assert.ok(Math.abs(utility([1, 0]) - 5) < 1e-6);
  assert.ok(Math.abs(utility([0, 1]) - 5) < 1e-6);
  assert.ok(Math.abs(utility([0.5, 0.5]) + 1) < 1e-6);
  assert.deepEqual(updateBelief(perfect, [0.5, 0.5], '2', 0), [1, 0]);
  // a dynamic decision network with a single action has nothing to choose
  const listenOnly = tiger();
  listenOnly.actions = ['2'];
  assert.equal(pomdpLookahead(listenOnly, [0.9, 0.1], 2), '2');
});
