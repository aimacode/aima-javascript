import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MDP, GridMDP, sequentialDecisionEnvironment, valueIteration, policyEvaluation, PassiveDUEAgent, PassiveADPAgent,
  PassiveTDAgent, ExploratoryADPAgent, QLearningAgent, SARSALearningAgent, runSingleTrial, NORTH, SOUTH, EAST, WEST,
} from '../reinforcement_learning.js';
import { mulberry32 } from '../learning.js';

const policy = new Map([
  ['0,2', EAST], ['1,2', EAST], ['2,2', EAST], ['3,2', null],
  ['0,1', NORTH], ['2,1', NORTH], ['3,1', null],
  ['0,0', NORTH], ['1,0', WEST], ['2,0', WEST], ['3,0', WEST],
]);

// the utilities of the fixed policy, solved by many sweeps of policy evaluation
const mdp = sequentialDecisionEnvironment();
const truth = policyEvaluation(policy, new Map(), mdp, 1000);

test('the 4x3 world and the utilities of its policy', () => {
  assert.equal(mdp.states.length, 11);
  assert.deepEqual(mdp.T([0, 0], NORTH).map(([p, s]) => [p, String(s)]), [[0.8, '0,1'], [0.1, '1,0'], [0.1, '0,0']]);
  const U = valueIteration(mdp, 0.0001);
  assert.ok(Math.abs(U.get('0,0') - 0.2962) < 1e-3);
  // the fixed policy is optimal in the upper part of the world, not at (2, 0) and (1, 0)
  for (const s of ['0,1', '0,2', '2,2']) assert.ok(Math.abs(truth.get(s) - U.get(s)) < 1e-3);
  assert.ok(truth.get('2,0') < U.get('2,0') - 0.1);
});

test('Direct-Utility-Estimation approaches the utilities of the policy', () => {
  const rng = mulberry32(1);
  const agent = new PassiveDUEAgent(policy, mdp);
  for (let i = 0; i < 200; i++) { runSingleTrial(agent, mdp, rng); agent.estimateU(); }
  // the reward-to-go is not discounted: the estimates are the utilities for gamma = 1
  const undiscounted = new GridMDP([[-0.04, -0.04, -0.04, +1], [-0.04, null, -0.04, -1], [-0.04, -0.04, -0.04, -0.04]],
    [[3, 2], [3, 1]], [0, 0], 1);
  const truth1 = policyEvaluation(policy, new Map(), undiscounted, 1000);
  for (const s of ['0,0', '0,1', '0,2', '2,2']) assert.ok(Math.abs(agent.U.get(s) - truth1.get(s)) < 0.15, s);
});

test('PASSIVE-ADP-AGENT learns the model and the utilities', () => {
  const rng = mulberry32(2);
  const agent = new PassiveADPAgent(policy, mdp);
  for (let i = 0; i < 100; i++) runSingleTrial(agent, mdp, rng);
  for (const s of ['0,0', '0,1', '1,0', '2,2']) assert.ok(Math.abs(agent.U.get(s) - truth.get(s)) < 0.1, s);
  // the learned model of moving north from (0, 0)
  const [[p]] = agent.mdp.T([0, 0], NORTH).filter(([, s1]) => String(s1) === '0,1');
  assert.ok(Math.abs(p - 0.8) < 0.1);
});

test('PASSIVE-TD-AGENT converges towards the utilities', () => {
  const rng = mulberry32(3);
  const agent = new PassiveTDAgent(policy, mdp, (n) => 60 / (59 + n));
  for (let i = 0; i < 500; i++) runSingleTrial(agent, mdp, rng);
  for (const s of ['0,0', '0,1', '0,2', '2,2']) assert.ok(Math.abs(agent.U.get(s) - truth.get(s)) < 0.15, s);
});

test('Exploratory-ADP-Agent tries every action and finds near-optimal utilities', () => {
  const rng = mulberry32(4);
  const agent = new ExploratoryADPAgent(mdp, 5, 2);
  for (let i = 0; i < 100; i++) runSingleTrial(agent, mdp, rng);
  for (const a of mdp.actlist) assert.ok(agent.Nsa.get(`0,0|${a}`) >= 5);
  const U = valueIteration(mdp, 0.0001);
  assert.ok(Math.abs(agent.U.get('0,0') - U.get('0,0')) < 0.1);
});

function greedy(agent, s) {
  let best = null;
  for (const a of mdp.actlist) if (best === null || agent.q(s, a) > agent.q(s, best)) best = a;
  return best;
}

test('Q-LEARNING-AGENT learns to go up from the start', () => {
  const rng = mulberry32(5);
  const agent = new QLearningAgent(mdp, 5, 2, (n) => 60 / (59 + n));
  for (let i = 0; i < 1000; i++) runSingleTrial(agent, mdp, rng);
  assert.equal(agent.q([3, 2], null), 1);
  assert.equal(agent.q([3, 1], null), -1);
  assert.equal(String(greedy(agent, [0, 0])), String(NORTH));
  assert.equal(String(greedy(agent, [2, 2])), String(EAST));
  assert.ok(agent.q([0, 1], NORTH) > agent.q([0, 1], SOUTH));
});

test('SARSA-Agent learns on-policy values in a corridor', () => {
  // states 0..3 in a row, 3 terminal with reward 1; actions move left or right deterministically
  const corridor = new MDP({ init: 0, actlist: [-1, 1], terminals: [3], states: [0, 1, 2, 3], gamma: 0.9,
    reward: [['0', -0.04], ['1', -0.04], ['2', -0.04], ['3', 1]],
    transitions: (s, a) => [[1, Math.min(Math.max(s + a, 0), 3)]] });
  const rng = mulberry32(6);
  const agent = new SARSALearningAgent(corridor, 3, 2, (n) => 60 / (59 + n));
  for (let i = 0; i < 300; i++) runSingleTrial(agent, corridor, rng);
  assert.equal(agent.q(3, null), 1);
  for (const s of [0, 1, 2]) assert.ok(agent.q(s, 1) > agent.q(s, -1), String(s));
  assert.ok(Math.abs(agent.q(2, 1) - (-0.04 + 0.9)) < 0.01);
  assert.ok(Math.abs(agent.q(1, 1) - (-0.04 + 0.9 * (-0.04 + 0.9))) < 0.02);
});
