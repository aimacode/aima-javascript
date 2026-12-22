import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, MDP, POMDP, pomdpLookahead, updateBelief, valueIterationSequence } from '../mdp.js';

const close = (x, y, tol = 1e-9) => Math.abs(x - y) <= tol;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const choice = (rng, xs) => xs[Math.floor(rng() * xs.length)];
const argmax = (xs, f) => xs.reduce((a, b) => (f(b) > f(a) ? b : a));

/** A draw from 0..weights.length-1 with the given weights. */
function weighted(rng, weights) {
  let r = rng() * sum(weights);
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0) return i; }
  return weights.length - 1;
}

/** An MDP from transitions[s][a] = [[p, s', r], ...], with the reward function R(s, a, s') that
 * valueIterationSequence takes; the states are strings. */
function mdpWithRewards(transitions, gamma, terminals = []) {
  const rewards = new Map(), table = {};
  for (const [s, acts] of Object.entries(transitions)) {
    table[s] = {};
    for (const [a, out] of Object.entries(acts)) {
      table[s][a] = out.map(([p, s1, r]) => { rewards.set(`${s}|${a}|${s1}`, r); return [p, s1]; });
    }
  }
  const actlist = Object.fromEntries(Object.entries(table).map(([s, acts]) => [s, Object.keys(acts)]));
  const mdp = new MDP(null, actlist, terminals, table, null, [...Object.keys(table), ...terminals], gamma);
  return [mdp, (s, a, s1) => rewards.get(`${s}|${a}|${s1}`)];
}

/** The first k from which V_k stays equal to the last V (in state s, or everywhere). */
function convergedAt(V, s = null) {
  const last = V[V.length - 1], keys = s !== null ? [s] : [...last.keys()];
  return range(0, V.length).find((k) => range(k, V.length).every((j) => keys.every((x) => close(V[j].get(x), last.get(x), 1e-9))));
}

const WIDTH = 4, HEIGHT = 4, PIECES = [[1], [1, 1]]; // a square and a horizontal domino

/** The board (a sorted list of the filled cells [x, y]) after the piece falls at column, the lines
 * cleared, and whether the game is over. */
function drop(board, piece, column) {
  const cols = range(column, column + piece.length);
  const base = Math.max(...cols.map((c) => Math.max(0, ...board.filter(([x]) => x === c).map(([, y]) => y + 1))));
  if (base >= HEIGHT) return [board, 0, true];
  const cells = [...board, ...cols.map((c) => [c, base])];
  const has = new Set(cells.map(String));
  const full = range(0, HEIGHT).filter((y) => range(0, WIDTH).every((x) => has.has(`${x},${y}`)));
  const left = cells.filter(([, y]) => !full.includes(y)).map(([x, y]) => [x, y - full.filter((f) => f < y).length]);
  left.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return [left, full.length, false];
}

const placements = (piece) => range(0, WIDTH - piece.length + 1);

function play(choose, rng, pieces = 30) {
  let board = [], total = 0;
  for (let i = 0; i < pieces; i++) {
    const piece = choice(rng, PIECES);
    let lines, over;
    [board, lines, over] = drop(board, piece, choose(board, piece));
    total += lines;
    if (over) break;
  }
  return total;
}

/** UCT for the Tetris MDP: decision nodes are (board, piece), the next piece is the chance outcome,
 * and the rollouts are random. */
function uct(board, piece, rng, simulations = 40, depth = 8, C = Math.sqrt(2)) {
  const N = new Map(), Q = new Map();
  const nodeKey = (b, p) => `${JSON.stringify(b)}|${p.length}`;
  const rollout = (b, d) => {
    let total = 0;
    for (let i = 0; i < d; i++) {
      const p = choice(rng, PIECES);
      let lines, over;
      [b, lines, over] = drop(b, p, choice(rng, placements(p)));
      total += lines;
      if (over) break;
    }
    return total;
  };
  const simulate = (b, p, d) => {
    if (d === 0) return 0;
    const node = nodeKey(b, p);
    if (!N.has(node)) {
      N.set(node, 0);
      for (const a of placements(p)) Q.set(`${node}|${a}`, [0, 0.0]);
      const [after, lines, over] = drop(b, p, choice(rng, placements(p)));
      return lines + (over ? 0 : rollout(after, d - 1));
    }
    const a = argmax(placements(p), (x) => {
      const [n, w] = Q.get(`${node}|${x}`);
      return n === 0 ? Infinity : w / n + C * Math.sqrt(Math.log(N.get(node)) / n);
    });
    const [after, lines, over] = drop(b, p, a);
    const value = lines + (over ? 0 : simulate(after, choice(rng, PIECES), d - 1));
    N.set(node, N.get(node) + 1);
    const q = Q.get(`${node}|${a}`);
    q[0] += 1;
    q[1] += value;
    return value;
  };
  for (let i = 0; i < simulations; i++) simulate(board, piece, depth);
  return argmax(placements(piece), (a) => Q.get(`${nodeKey(board, piece)}|${a}`)[0]);
}

// 4e/17/UCTT
test('ch4e17_ex1: UCT clears more lines of Tetris than the random policy', () => {
  // dropping and clearing lines
  let [board, lines, over] = drop([], [1, 1], 0);
  [board, lines, over] = drop(board, [1, 1], 2);
  assert.ok(lines === 1 && board.length === 0 && !over);
  // UCT clears more lines than the random policy, on the same sequences of pieces
  const chooser = mulberry32(0), planner = mulberry32(1);
  const randomPolicy = range(0, 4).map((s) => play((b, p) => choice(chooser, placements(p)), mulberry32(100 + s), 20));
  const withUct = range(0, 4).map((s) => play((b, p) => uct(b, p, planner), mulberry32(100 + s), 20));
  assert.ok(sum(withUct) > sum(randomPolicy));
});

function cube(N, p, gamma) {
  const cells = [];
  for (let x = 0; x <= N; x++) for (let y = 0; y <= N; y++) for (let z = 0; z <= N; z++) cells.push([x, y, z]);
  const goal = `${N},${N},${N}`;
  const steps = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const transitions = {};
  for (const c of cells) {
    const s = String(c);
    if (s === goal) continue;
    transitions[s] = { stay: [[1, s, 0]] };
    for (const d of steps) {
      const c1 = c.map((x, i) => x + d[i]);
      if (c1.every((x) => x >= 0 && x <= N)) transitions[s][String(d)] = [[p, String(c1), String(c1) === goal ? 1 : 0], [1 - p, s, 0]];
    }
  }
  return mdpWithRewards(transitions, gamma, [goal]);
}

// 4e/17/CUGD
test('ch4e17_ex4: value iteration on the cube reaches the origin at k = 3N', () => {
  const N = 1, p = 0.5, gamma = 0.9;
  const [mdp, reward] = cube(N, p, gamma);
  const V = valueIterationSequence(mdp, 400, reward);
  const k = range(0, V.length).find((i) => V[i].get('0,0,0') > 0);
  // as in the authors' answer: k = 3N, then (gamma p)^3N / gamma, and V*
  assert.equal(k, 3 * N);
  assert.ok(close(V[k].get('0,0,0'), (gamma * p) ** (3 * N) / gamma));
  assert.ok(close(V[V.length - 1].get('0,0,0'), ((gamma * p) / (1 - gamma + gamma * p)) ** (3 * N) / gamma));
});

// 4e/17/VALG
test('ch4e17_ex5: with nonnegative rewards V_k never decreases and never passes V*', () => {
  const rng = mulberry32(5);
  for (let i = 0; i < 20; i++) {
    const states = ['0', '1', '2', '3'], actions = ['a', 'b'], transitions = {};
    for (const s of states) {
      transitions[s] = {};
      for (const a of actions) {
        const w = states.map(() => rng());
        transitions[s][a] = w.map((x, j) => [x / sum(w), states[j], 5 * rng()]);
      }
    }
    const [mdp, reward] = mdpWithRewards(transitions, 0.8);
    const V = valueIterationSequence(mdp, 150, reward), last = V[V.length - 1];
    // V_1 is the best expected reward of one step
    assert.ok(states.every((s) => close(V[1].get(s), Math.max(...actions.map((a) => sum(transitions[s][a].map(([p, , r]) => p * r)))))));
    // with nonnegative rewards, V_k never decreases and never passes V*
    V.slice(1).forEach((Vk1, j) => assert.ok(states.every((s) => V[j].get(s) <= Vk1.get(s) + 1e-12 && V[j].get(s) <= last.get(s) + 1e-9)));
  }
});

const MOVES = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

/** A deterministic grid world: moves into a wall stay, the cells in exits have the action exit, with
 * their reward, to the terminal T; every other reward is 0, and the rewards are changed to
 * scale * R + shift. */
function exitGrid(cells, exits, gamma, shift = 0, scale = 1) {
  const names = new Set(cells.map(String)), transitions = {};
  for (const c of cells) {
    const s = String(c);
    transitions[s] = {};
    for (const [a, [dx, dy]] of Object.entries(MOVES)) {
      const c1 = String([c[0] + dx, c[1] + dy]);
      transitions[s][a] = [[1, names.has(c1) ? c1 : s, shift]];
    }
    if (s in exits) transitions[s].exit = [[1, 'T', scale * exits[s] + shift]];
  }
  return [mdpWithRewards(transitions, gamma, ['T']), transitions];
}

/** The set of the optimal actions of each state, as a sorted string. */
function optimalActions(transitions, V, gamma) {
  const q = (s, a) => sum(transitions[s][a].map(([p, s1, r]) => p * (r + gamma * V.get(s1))));
  return Object.fromEntries(Object.entries(transitions).map(([s, acts]) => {
    const best = Math.max(...Object.keys(acts).map((b) => q(s, b)));
    return [s, Object.keys(acts).filter((a) => close(q(s, a), best, 1e-9)).sort().join(' ')];
  }));
}

const GMDP = [];
for (let x = 0; x < 4; x++) for (let y = 0; y < 3; y++) if (!(x === 1 && y === 1)) GMDP.push([x, y]);

const lastOf = (V) => V[V.length - 1];

// 4e/17/GMDP
test('ch4e17_ex6: discounting, reward changes and convergence on the exit grids', () => {
  // (a)(ii) a discount factor can change the optimal policy: two states with a reward of 1 for each
  // move between them, and an exit from B worth 100
  for (const [gamma, best] of [[0.5, 'exit'], [0.999, 'move']]) {
    const transitions = { A: { move: [[1, 'B', 1]] }, B: { move: [[1, 'A', 1]], exit: [[1, 'T', 100]] } };
    const [mdp, reward] = mdpWithRewards(transitions, gamma, ['T']);
    const V = valueIterationSequence(mdp, 20000, reward);
    assert.equal(optimalActions(transitions, lastOf(V), gamma).B, best);
  }
  // (b) the first grid, with A = (1, 0) and B = (0, 2)
  const exits = { '3,2': 1, '3,0': 100 };
  let [[mdp, reward], transitions] = exitGrid(GMDP, exits, 0.5);
  let V = valueIterationSequence(mdp, 40, reward);
  // as in the authors' answer
  assert.ok(close(lastOf(V).get('1,0'), 25) && close(lastOf(V).get('0,2'), 25 / 8));
  assert.equal(convergedAt(V), 6);
  const policy = optimalActions(transitions, lastOf(V), 0.5);
  const same = [];
  const squared = Object.fromEntries(Object.entries(exits).map(([c, r]) => [c, r ** 2]));
  for (const [name, ex, shift, scale] of [['I', exits, 0, 10], ['II', exits, 1, 1], ['III', squared, 0, 1], ['IV', exits, -1, 0]]) {
    const [[m, rw], t] = exitGrid(GMDP, ex, 0.5, shift, scale);
    if (JSON.stringify(optimalActions(t, lastOf(valueIterationSequence(m, 200, rw)), 0.5)) === JSON.stringify(policy)) same.push(name);
  }
  assert.deepEqual(same, ['I', 'II', 'III']);
  // (c) the second grid, with an exit worth x at (0, 0); C = (1, 2)
  for (const x of [40, 49, 50, 51, 100, 200, 201, 250]) {
    [[mdp, reward], transitions] = exitGrid(GMDP, { ...exits, '0,0': x }, 0.5);
    V = valueIterationSequence(mdp, 60, reward);
    const left = optimalActions(transitions, lastOf(V), 0.5)['1,2'] === 'left';
    assert.equal(left, x > 50);
    assert.equal(convergedAt(V) === 4, x >= 50 && x <= 200);
    assert.ok(convergedAt(V) >= 4);
  }
});

/** The grid of the figure: S = (0, 1), A at the end of the top row, B = (1, 0), and extra cells
 * added between C = (1, 2) and A. */
function pacman(extra = 0, RA = 64, gamma = 0.5, shift = 0, scale = 1) {
  const top = range(0, 3 + extra).map((x) => [x, 2]);
  const cells = [...top, [0, 1], [0, 0], [1, 0]];
  const A = String(top[top.length - 1]);
  return [exitGrid(cells, { [A]: RA, '1,0': 16 }, gamma, shift, scale), A];
}

// 4e/17/DLR
test('ch4e17_ex8: discount, living reward and the exit Pacman takes', () => {
  const run = ({ extra = 0, iterations = 300, RA = 64, gamma = 0.5, shift = 0, scale = 1 } = {}) => {
    const [[[mdp, reward], transitions], A] = pacman(extra, RA, gamma, shift, scale);
    const V = valueIterationSequence(mdp, iterations, reward);
    const policy = optimalActions(transitions, lastOf(V), gamma);
    // follow the optimal policy from S, when it is unique
    let s = '0,1';
    const seen = new Set();
    while (!seen.has(s) && !policy[s].includes(' ')) {
      seen.add(s);
      const a = policy[s];
      if (a === 'exit') return [V, s === A ? 'A' : 'B'];
      s = transitions[s][a][0][1];
    }
    return [V, policy[s].includes(' ') ? 'tie' : 'never'];
  };
  const [V, exitCell] = run();
  const S = '0,1';
  // (a) as in the authors' answer: up, towards A, with V*(S) = 8 from k = 4, through 0, 4, 8
  assert.ok(exitCell === 'A' && close(lastOf(V).get(S), 8));
  assert.equal(convergedAt(V, S), 4);
  assert.deepEqual([...new Set(V.map((v) => Math.round(v.get(S) * 1e9) / 1e9))].sort((a, b) => a - b), [0, 4, 8]);
  // (b)(i), (ii) exit from B for gamma < 1/4 and for R(A) < 32
  assert.deepEqual([0.2, 0.24, 0.26, 0.3].map((g) => run({ gamma: g })[1]), ['B', 'B', 'A', 'A']);
  assert.deepEqual([16, 31, 33, 64].map((r) => run({ RA: r })[1]), ['B', 'B', 'A', 'A']);
  // (iii) the changes that stop the exit from A: (B), (D), (E)
  const changes = { A: { shift: 1 }, B: { shift: 100 }, C: { shift: -1 }, D: { shift: -100 }, E: { scale: -1 }, F: { scale: 2 } };
  assert.deepEqual(Object.keys(changes).filter((k) => run(changes[k])[1] !== 'A'), ['B', 'D', 'E']);
  // (iv) one cell more makes a tie, two make Pacman exit from B: x >= 2
  assert.deepEqual([0, 1, 2, 3].map((x) => run({ extra: x })[1]), ['A', 'tie', 'B', 'B']);
  // (c) only (D), +1 with gamma = 1, never converges
  for (const [name, change] of [['A', { shift: 100, gamma: 0.9 }], ['B', { shift: -100, gamma: 0.9 }],
    ['C', { shift: -1, gamma: 1 }], ['D', { shift: 1, gamma: 1 }]]) {
    const W = run({ iterations: 400, ...change })[0];
    assert.equal(Math.abs(W[W.length - 1].get(S) - W[W.length - 2].get(S)) > 1e-6, name === 'D');
  }
});

function voicemail() {
  // [Section 17.4] action 0 saves, 1 deletes and 2 asks
  const tProb = [[[0.65, 0.35], [0.65, 0.35]], [[0.65, 0.35], [0.65, 0.35]], [[1.0, 0.0], [0.0, 1.0]]];
  const eProb = [[[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]], [[0.8, 0.2], [0.3, 0.7]]];
  const rewards = [[5, -10], [-20, 5], [-1, -1]];
  return new POMDP(['0', '1', '2'], tProb, eProb, rewards, ['0', '1'], 0.95);
}

/** The value of the depth-step look-ahead of pomdpLookahead. */
function exactValue(pomdp, belief, depth) {
  if (depth === 0) return 0;
  let best = -Infinity;
  for (const a of pomdp.actions) {
    const i = Number(a);
    let value = sum(belief.map((b, s) => b * pomdp.rewards[i][s]));
    const predicted = [0, 1].map((s1) => sum([0, 1].map((s) => belief[s] * pomdp.tProb[i][s][s1])));
    for (const o of [0, 1]) {
      const p = sum([0, 1].map((s1) => predicted[s1] * pomdp.eProb[i][s1][o]));
      if (p > 0) value += pomdp.gamma * p * exactValue(pomdp, updateBelief(pomdp, belief, a, o), depth - 1);
    }
    best = Math.max(best, value);
  }
  return best;
}

/** POMCP with the POMDP as a generative model: each simulation samples a state from the particles of
 * the root, and UCT runs over the histories of actions and percepts. */
function pomcp(pomdp, particles, depth, simulations, rng, C = 30) {
  const N = new Map(), Q = new Map();
  const step = (s, a) => {
    const i = Number(a), s1 = weighted(rng, pomdp.tProb[i][s]), o = weighted(rng, pomdp.eProb[i][s1]);
    return [s1, o, pomdp.rewards[i][s]];
  };
  const simulate = (s, h, d) => {
    if (d === 0) return 0;
    if (!N.has(h)) {
      N.set(h, 0);
      for (const a of pomdp.actions) Q.set(`${h}|${a}`, [0, 0.0]);
    }
    const a = argmax(pomdp.actions, (x) => {
      const [n, w] = Q.get(`${h}|${x}`);
      return n === 0 ? Infinity : w / n + C * Math.sqrt(Math.log(N.get(h)) / n);
    });
    const [s1, o, r] = step(s, a);
    const value = r + pomdp.gamma * simulate(s1, `${h}(${a},${o})`, d - 1);
    N.set(h, N.get(h) + 1);
    const q = Q.get(`${h}|${a}`);
    q[0] += 1;
    q[1] += value;
    return value;
  };
  for (let i = 0; i < simulations; i++) simulate(choice(rng, particles), '', depth);
  const best = argmax(pomdp.actions, (a) => Q.get(`|${a}`)[0]);
  const [n, w] = Q.get(`|${best}`);
  return [best, w / n];
}

// 4e/17/POMC
test('ch4e17_ex11: POMCP chooses the action of the exact look-ahead and estimates its value', () => {
  const pomdp = voicemail(), rng = mulberry32(11);
  for (const belief of [[0.5, 0.5], [0.9, 0.1], [0.1, 0.9]]) {
    const particles = range(0, 1000).map(() => weighted(rng, belief));
    const [action, value] = pomcp(pomdp, particles, 3, 20000, rng);
    // POMCP chooses the action of the exact look-ahead, and estimates its value
    assert.equal(action, pomdpLookahead(pomdp, belief, 3));
    assert.ok(Math.abs(value - exactValue(pomdp, belief, 3)) < 1.5);
  }
});
