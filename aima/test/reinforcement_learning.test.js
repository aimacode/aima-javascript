import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MDP, GridMDP, sequentialDecisionEnvironment, valueIteration, policyEvaluation, PassiveDUEAgent, PassiveADPAgent,
  PassiveTDAgent, ExploratoryADPAgent, QLearningAgent, SARSALearningAgent, runSingleTrial, NORTH, SOUTH, EAST, WEST,
} from '../reinforcement_learning.js';
import { mulberry32 } from '../learning.js';
import { ticTacToeFeatures, linearEvaluation, linearEvaluationPlayer, tdSelfPlay } from '../reinforcement_learning.js';
import { TicTacToe } from '../games.js';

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

test('edge cases: a start in a terminal state, empty trials, a zero step size, k = 0 and one state', () => {
  // starting on the +1 square the trial ends at once and every agent only sees that reward
  const atGoal = new GridMDP([[-0.04, +1]], [[1, 0]], [1, 0]);
  const pi = new Map([['0,0', EAST], ['1,0', null]]);
  const q = new QLearningAgent(atGoal, 2, 2);
  runSingleTrial(q, atGoal, mulberry32(1));
  assert.equal(q.q([1, 0], null), 1);
  assert.equal(q.Nsa.size, 0);
  const due = new PassiveDUEAgent(pi, atGoal);
  runSingleTrial(due, atGoal, mulberry32(1));
  assert.deepEqual([...due.estimateU()], [['1,0', 1]]);
  // no trial: nothing to estimate; an unfinished trial cannot be estimated
  assert.equal(new PassiveDUEAgent(pi, atGoal).estimateU().size, 0);
  const running = new PassiveDUEAgent(pi, atGoal);
  running.program([[0, 0], -0.04]);
  assert.throws(() => running.estimateU());
  // a step size of zero leaves the utilities at the first rewards seen
  const td = new PassiveTDAgent(pi, atGoal, () => 0);
  atGoal.init = [0, 0];
  for (let i = 0; i < 5; i++) runSingleTrial(td, atGoal, mulberry32(i));
  assert.equal(td.U.get('0,0'), -0.04);
  // no sweep of policy evaluation leaves the utilities, a lone terminal state is worth its reward
  const U0 = new Map([['0,0', 0], ['1,0', 0]]);
  assert.deepEqual(policyEvaluation(pi, new Map(U0), atGoal, 0), U0);
  const lone = new MDP({ init: 's', actlist: ['go'], terminals: ['s'], states: ['s'], reward: [['s', 5]],
    transitions: () => [] });
  assert.equal(valueIteration(lone).get('s'), 5);
  // with Ne = 0 the agent exploits at once: on ties the first action is taken
  const greedyAgent = new QLearningAgent(atGoal, 0, 2);
  assert.equal(greedyAgent.explore([0, 0]), atGoal.actlist[0]);
});

test('tdSelfPlay learns a linear tic-tac-toe evaluation (Exercise 21.9)', () => {
  const game = new TicTacToe(), play = (...moves) => moves.reduce((s, m) => game.result(s, m), game.initial);
  // X in the centre and in a corner, O in the opposite corner: no pairs yet
  assert.deepEqual(ticTacToeFeatures(play([2, 2], [1, 1], [3, 3])), [5, 2, 1, 0, 0, 0, 0, 0]);
  const state = play([2, 2], [1, 1], [3, 2]);
  assert.equal(ticTacToeFeatures(state)[6], 1); // a pair of X, with O to move
  const weights = tdSelfPlay(game, ticTacToeFeatures, { episodes: 20, rng: mulberry32(0) });
  assert.equal(weights.length, 8);
  const player = linearEvaluationPlayer(weights, ticTacToeFeatures);
  assert.ok(game.actions(state).some((m) => m === player(game, state)));
  assert.ok(Number.isFinite(linearEvaluation(game, weights, ticTacToeFeatures, play([1, 1]))));
  // a final state has its true utility
  assert.equal(linearEvaluation(game, weights, ticTacToeFeatures, play([1, 1], [2, 1], [1, 2], [2, 2], [1, 3])), 1);
});

/** s --go--> g in one deterministic step: R(s) = -0.04, R(g) = 1. */
const chain = (gamma = 0.9, init = 's') => new MDP({ init, actlist: ['go'], terminals: ['g'], states: ['s', 'g'],
  reward: [['s', -0.04], ['g', 1]], transitions: () => [[1, 'g']], gamma });
const chainPolicy = new Map([['s', 'go'], ['g', null]]);

test('edge cases: agents that start in a terminal state', () => {
  const atGoal = chain(0.9, 'g');
  for (const agent of [new PassiveADPAgent(chainPolicy, atGoal), new PassiveTDAgent(chainPolicy, atGoal),
    new ExploratoryADPAgent(atGoal, 2, 2)]) {
    assert.equal(agent.program(['g', 1]), null);
    assert.equal(agent.U.get('g'), 1);
    assert.equal(agent.s, null);
  }
});

test('edge cases: a single step to the goal, and no discount of the future', () => {
  const mdp = chain();
  const adp = new PassiveADPAgent(chainPolicy, mdp), td = new PassiveTDAgent(chainPolicy, mdp);
  const due = new PassiveDUEAgent(chainPolicy, mdp), explorer = new ExploratoryADPAgent(mdp, 1, 2);
  for (const agent of [adp, td, due, explorer]) runSingleTrial(agent, mdp, mulberry32(1));
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  // ADP solves U(s) = R(s) + gamma U(g); TD moves U(s) halfway (alpha = 1/2) to that target;
  // DUE averages the reward-to-go of the single trial
  close(adp.U.get('s'), -0.04 + 0.9);
  close(td.U.get('s'), (-0.04 + (-0.04 + 0.9)) / 2);
  close(due.estimateU().get('s'), 0.96);
  // the exploratory agent has a single action to try, and learns the same utility
  assert.equal(explorer.bestAction('s')[0], 'go');
  close(explorer.U.get('s'), -0.04 + 0.9);
  // with gamma = 0 the future does not count: the utility of a state is its reward
  const myopic = chain(0);
  const adp0 = new PassiveADPAgent(chainPolicy, myopic), td0 = new PassiveTDAgent(chainPolicy, myopic, () => 1);
  for (const agent of [adp0, td0]) runSingleTrial(agent, myopic, mulberry32(2));
  close(adp0.U.get('s'), -0.04);
  close(td0.U.get('s'), -0.04);
});

test('edge cases: SARSA and Q-learning on ties of the exploration function', () => {
  const grid = new GridMDP([[-0.04, +1]], [[1, 0]]);
  // every action is untried, so f gives Rplus to all of them and the first one is taken
  for (const Agent of [SARSALearningAgent, QLearningAgent]) {
    assert.equal(new Agent(grid, 2, 2).explore([0, 0]), grid.actlist[0]);
    assert.equal(new Agent(grid, 0, 2).explore([0, 0]), grid.actlist[0]);
  }
});
