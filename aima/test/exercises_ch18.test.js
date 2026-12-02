import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, DataSet, RestaurantDataSet, DecisionTreeLearner, DecisionFork, DecisionLeaf, DecisionListLearner, informationContent,
  PluralityLearner, leaveOneOut, crossValidation, crossValidationWrapper, errRatio, PerceptronLearner,
  BackPropagationLearner, NeuralNetLearner, network, findMaxNode, SVC, weightedMajority,
} from '../learning.js';
import { InputLayer, DenseLayer, Linear, Sigmoid } from '../deep_learning.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const bits = (n) => Array.from({ length: 2 ** n }, (_, b) => Array.from({ length: n }, (_, k) => (b >> (n - 1 - k)) & 1));
const binary = (n) => Array.from({ length: n + 1 }, () => [0, 1]);

// The number of forks, the depth and the number of leaves of a decision tree
const forks = (t) => (t instanceof DecisionFork ? 1 + [...t.branches.values()].reduce((s, b) => s + forks(b), 0) : 0);
const depth = (t) => (t instanceof DecisionFork ? 1 + Math.max(...[...t.branches.values()].map(depth)) : 0);
const leaves = (t) => (t instanceof DecisionFork ? [...t.branches.values()].reduce((s, b) => s + leaves(b), 0) : 1);

// A hard-threshold perceptron trained by the perceptron rule; returns [weights, epochs to converge or -1]
function hardPerceptron(X, y, w0 = 0, epochs = 1000, alpha = 1) {
  let w = X[0].map(() => w0);
  for (let ep = 0; ep < epochs; ep++) {
    let errors = 0;
    X.forEach((x, j) => {
      const h = x.reduce((s, v, k) => s + v * w[k], 0) > 0 ? 1 : 0;
      if (h !== y[j]) { errors++; w = w.map((wk, k) => wk + alpha * (y[j] - h) * x[k]); }
    });
    if (!errors) return [w, ep];
  }
  return [w, -1];
}

// A decision tree as a string: attr{value: subtree, ...} for a fork, the result for a leaf
const show = (t) => (t instanceof DecisionFork
  ? `${t.attr}{${[...t.branches].sort(([a], [b]) => a - b).map(([v, b]) => `${v}: ${show(b)}`).join(', ')}}` : String(t.result));

// Is the hard-threshold perceptron rule separating the examples within the given epochs? (it converges
// on every linearly separable set; for the small sets here 1000 epochs are far more than enough)
const separable = (X, y, epochs = 1000) => hardPerceptron(X, y, 0, epochs)[1] >= 0;

// 18-Learning-From-Examples/ex_8
test('ch18_ex8: the root of the learned tree has the largest information gain', () => {
  const examples = [[1, 0, 0, 0], [1, 0, 1, 0], [0, 1, 0, 0], [1, 1, 1, 1], [1, 1, 0, 1]];
  const ds = new DataSet({ examples, target: 3 });
  const tree = DecisionTreeLearner(ds);
  for (const e of examples) assert.equal(tree.predict(e), e[3]);
  const I = (exs) => informationContent([0, 1].map((v) => exs.filter((e) => e[3] === v).length));
  const gain = (a) => I(examples) - [0, 1].reduce((s, v) => {
    const sub = examples.filter((e) => e[a] === v);
    return s + (sub.length / examples.length) * I(sub);
  }, 0);
  const gains = [0, 1, 2].map(gain);
  assert.equal(tree.attr, gains.indexOf(Math.max(...gains)));
  assert.equal(tree.attr, 1);
  // as in the community answer: the gains at the root and at the node A2 = 1, and y = A1 and A2
  assert.deepEqual(gains.map((g) => g.toFixed(3)), ['0.171', '0.420', '0.020']);
  const below = examples.filter((e) => e[1] === 1);
  const gainBelow = (a) => I(below) - [0, 1].reduce((sum, v) => {
    const sub = below.filter((e) => e[a] === v);
    return sum + (sub.length / below.length) * I(sub);
  }, 0);
  assert.deepEqual([0, 2].map((a) => gainBelow(a).toFixed(3)), ['0.918', '0.252']);
  assert.equal(show(tree), '1{0: 0, 1: 0{0: 0, 1: 1}}');
});

// 18-Learning-From-Examples/ex_5
test('ch18_ex5: on (A and B) or (not A and C) the greedy tree does not start from A', () => {
  const examples = [];
  for (let k = 0; k < 4; k++) for (const [a, b, c] of bits(3)) examples.push([a, b, c, (a && b) || (!a && c) ? 1 : 0]);
  const tree = DecisionTreeLearner(new DataSet({ examples, target: 3 }));
  assert.ok([1, 2].includes(tree.attr)); // as in the community answer: A has gain 0
  assert.equal(leaves(tree), 6); // as in the community answer, against 4 for the tree rooted at A
  for (const e of examples) assert.equal(tree.predict(e), e[3]);
});

// 18-Learning-From-Examples/ex_6
test('ch18_ex6: the constant that minimizes the absolute and the squared error', () => {
  for (const [p, n] of [[3, 1], [1, 4], [2, 2], [7, 3]]) {
    const grid = Array.from({ length: 10001 }, (_, i) => i / 10000);
    const abs = grid.map((x) => p * (1 - x) + n * x), sq = grid.map((x) => p * (1 - x) ** 2 + n * x ** 2);
    close(Math.min(...abs), Math.min(p, n)); // as in the community answer
    assert.ok(Math.abs(grid[sq.indexOf(Math.min(...sq))] - p / (p + n)) < 1e-4); // as in the community answer
    close(Math.min(...sq), (p * n) / (p + n), 1e-6 * p); // as in the community answer
  }
});

// The least number of forks of a tree consistent with the examples (Boolean attributes)
function minimalTree(examples, attrs, target) {
  if (examples.every((e) => e[target] === examples[0][target])) return 0;
  let best = Infinity;
  for (const a of attrs) {
    const parts = [0, 1].map((v) => examples.filter((e) => e[a] === v));
    if (parts.some((p) => !p.length)) continue;
    const rest = attrs.filter((b) => b !== a);
    best = Math.min(best, 1 + parts.reduce((s, p) => s + minimalTree(p, rest, target), 0));
  }
  return best;
}

// 18-Learning-From-Examples/ex_9
test('ch18_ex9: the greedy tree can be larger than the smallest consistent tree', () => {
  const examples = [[0, 1, 0, 0, 1], [1, 1, 0, 0, 1], [1, 1, 1, 0, 0], [1, 1, 0, 1, 0]];
  const tree = DecisionTreeLearner(new DataSet({ examples, target: 4, values: binary(4) }));
  for (const e of examples) assert.equal(tree.predict(e), e[4]);
  assert.equal(minimalTree(examples, [0, 1, 2, 3], 4), 2);
  assert.ok(forks(tree) > 2);
});

// 18-Learning-From-Examples/ex_10
test('ch18_ex10: the tree of three-input XOR has depth 3 and 8 leaves', () => {
  const examples = bits(3).map((x) => [...x, x[0] ^ x[1] ^ x[2]]);
  const tree = DecisionTreeLearner(new DataSet({ examples, target: 3 }));
  for (const e of examples) assert.equal(tree.predict(e), e[3]);
  assert.equal(depth(tree), 3);
  assert.equal(leaves(tree), 8);
  assert.equal(minimalTree(examples, [0, 1, 2], 3), 7);
});

// 18-Learning-From-Examples/ex_14
test('ch18_ex14: leave-one-out of the majority classifier on 100 + 100 examples scores zero', () => {
  const examples = Array.from({ length: 200 }, (_, i) => [i, i < 100 ? 'yes' : 'no']);
  const [, errV] = leaveOneOut(PluralityLearner, new DataSet({ examples, target: 1 }), undefined, mulberry32(14));
  assert.equal(errV, 1);
});

// 18-Learning-From-Examples/ex_15
test('ch18_ex15: the number of random examples before a contradiction', () => {
  // the smallest m with P(contradiction among m random examples) >= 1/2, tracking the distribution of the
  // number of distinct inputs seen without contradiction
  const examplesToContradiction = (n) => {
    const size = 2 ** n;
    let dist = new Map([[0, 1]]), m = 0;
    while (1 - [...dist.values()].reduce((a, b) => a + b, 0) < 0.5) {
      const next = new Map();
      for (const [k, p] of dist) {
        next.set(k + 1, (next.get(k + 1) ?? 0) + (p * (size - k)) / size);
        next.set(k, (next.get(k) ?? 0) + (p * k) / size / 2);
      }
      dist = next;
      m++;
    }
    return m;
  };
  for (const [n, exact, approx] of [[4, 8, '6.7'], [6, 14, '13.3'], [8, 28, '26.6'], [10, 54, '53.3'], [12, 108, '106.6'],
    [16, 427, '426.3'], [20, 1706, '1705.1']]) {
    assert.equal(examplesToContradiction(n), exact); // as in the community answer
    assert.equal(Math.sqrt(2 ** (n + 2) * Math.log(2)).toFixed(1), approx); // as in the community answer
  }
});

// 18-Learning-From-Examples/ex_16
test('ch18_ex16: a decision list consistent with the eight examples', () => {
  const examples = [[1, 0, 0, 0, 1], [1, 0, 1, 1, 1], [0, 1, 0, 0, 1], [0, 1, 1, 0, 0],
    [1, 1, 0, 1, 1], [0, 1, 0, 1, 0], [0, 0, 1, 1, 1], [0, 0, 1, 0, 0]];
  const h = DecisionListLearner(new DataSet({ examples, target: 4 }));
  for (const e of examples) assert.equal(h(e), e[4]);
  // every test of the list but the final default has at most two attributes
  assert.ok(h.decisionList.every(([t]) => t.length <= 2));
});

// 18-Learning-From-Examples/ex_17
test('ch18_ex17: or as a decision tree and as a decision list', () => {
  const examples = bits(2).map(([a, b]) => [a, b, a || b ? 1 : 0]);
  assert.equal(leaves(DecisionTreeLearner(new DataSet({ examples, target: 2 }))), 3); // as in the community answer
  const list = [[(x) => !x[0] && !x[1], 0], [() => true, 1]];
  const firstMatch = (x) => list.find(([t]) => t(x))[1];
  assert.ok(list.length === 2 && examples.every((e) => firstMatch(e) === e[2])); // as in the community answer
});

// 18-Learning-From-Examples/ex_19
test('ch18_ex19: the median minimizes the absolute loss', () => {
  const ys = [7, 6, 8, 4, 7, 11, 100], l1 = (c) => ys.reduce((sum, y) => sum + Math.abs(y - c), 0);
  const grid = Array.from({ length: 120001 }, (_, i) => i / 1000), losses = grid.map(l1);
  assert.ok([...ys].sort((a, b) => a - b)[3] === 7 && grid[losses.indexOf(Math.min(...losses))] === 7 && Math.min(...losses) === 102); // as in the community answer
  assert.ok(ys.reduce((a, b) => a + b) === 143 && (143 / 7).toFixed(2) === '20.43'); // as in the community answer
});

// 18-Learning-From-Examples/ex_20
test('ch18_ex20: the median minimizes the absolute loss, second version', () => {
  const ys = [4, 2, 8, 4, 9, 11, 100], l1 = (c) => ys.reduce((sum, y) => sum + Math.abs(y - c), 0);
  const grid = Array.from({ length: 120001 }, (_, i) => i / 1000), losses = grid.map(l1);
  assert.ok([...ys].sort((a, b) => a - b)[3] === 8 && grid[losses.indexOf(Math.min(...losses))] === 8 && Math.min(...losses) === 110); // as in the community answer
  assert.ok(ys.reduce((a, b) => a + b) === 138 && (138 / 7).toFixed(2) === '19.71'); // as in the community answer
});

// 18-Learning-From-Examples/ex_21
test('ch18_ex21: off-centre circles and ellipses are linearly separable in the squared features', () => {
  const shapes = [(x1, x2) => (x1 - 1) ** 2 + (x2 + 0.5) ** 2 - 0.8 ** 2, (x1, x2) => 2 * (x1 - 0.5) ** 2 + 0.5 * (x2 - 1) ** 2 - 1];
  for (const [s, f] of shapes.entries()) {
    const X = [], y = [];
    for (let i = -10; i <= 10; i++) {
      for (let j = -10; j <= 10; j++) {
        const x1 = (i / 10) * 2 + 0.5, x2 = (j / 10) * 2 + 0.25, v = f(x1, x2);
        if (Math.abs(v) < 0.1) continue; // keep a margin
        const features = [1, x1, x2, x1 * x1, x2 * x2];
        if (s === 1) features.push(x1 * x2);
        X.push(features);
        y.push(v < 0 ? 1 : 0);
      }
    }
    const [w, epochs] = hardPerceptron(X, y, 0, 2000, 0.1);
    assert.ok(epochs >= 0);
    X.forEach((x, j) => assert.equal(x.reduce((acc, v, k) => acc + v * w[k], 0) > 0 ? 1 : 0, y[j]));
  }
});

// 18-Learning-From-Examples/ex_22
test('ch18_ex22: a linear SVM computes XOR in the space (x1, x1 x2), with margin 1', () => {
  const pts = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const y = pts.map(([a, b]) => (a !== b ? 1 : -1));
  const X = pts.map(([a, b]) => [a, a * b]);
  const svc = new SVC(undefined, 1000).fit(X, y);
  assert.deepEqual(svc.predict(X), y);
  const norm = Math.hypot(...svc.w), margin = 1 / norm;
  close(margin, 1, 1e-4);
  for (const x of X) close(Math.abs(svc.predictScore([x])[0]) / norm, margin, 1e-4);
});

// P(majority of K voters wrong), a tie counting as wrong with probability 1/2
function binomialTail(K, eps) {
  const choose = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = (c * (n - i + 1)) / i; return c; };
  let p = 0;
  for (let k = 0; k <= K; k++) {
    const pk = choose(K, k) * eps ** k * (1 - eps) ** (K - k);
    if (2 * k > K) p += pk; else if (2 * k === K) p += pk / 2;
  }
  return p;
}

// 18-Learning-From-Examples/ex_23
test('ch18_ex23: the error of a majority vote of K independent hypotheses', () => {
  const rng = mulberry32(23), trials = 3000;
  for (const K of [5, 10, 20]) {
    for (const eps of [0.1, 0.2, 0.4]) {
      let wrong = 0;
      for (let t = 0; t < trials; t++) {
        // hypotheses answer 1 (right) or 0 (wrong); a random tiny weight breaks ties
        const votes = Array.from({ length: K }, () => (rng() < eps ? 0 : 1));
        const weights = votes.map(() => 1 + 1e-6 * rng());
        if (weightedMajority(votes.map((v) => () => v), weights)(null) === 0) wrong++;
      }
      const p = binomialTail(K, eps);
      close(wrong / trials, p, 4 * Math.sqrt(p * (1 - p) / trials) + 1e-3);
      assert.ok(p < eps);
    }
  }
});

// The outputs of a network of NNUnit (learning.js) on the input x
function outputs(net, x) {
  net[0].forEach((n, i) => { n.value = x[i]; });
  for (const layer of net.slice(1)) {
    for (const node of layer) node.value = node.activation(node.inputs.reduce((s, n, k) => s + n.value * node.weights[k], 0));
  }
  return net[net.length - 1];
}

// 18-Learning-From-Examples/ex_24
test('ch18_ex24: a hand-made threshold network computes XOR, and back-propagation learns it', () => {
  const step = (z) => (z > 0 ? 1 : 0), xor = bits(2).map(([a, b]) => [a, b, 1, a ^ b]);
  // inputs x1, x2 and a constant 1; hidden OR and AND units; output OR - 2 AND
  const net = network(3, [2], 1, step);
  net[1][0].weights = [1, 1, -0.5];
  net[1][1].weights = [1, 1, -1.5];
  net[2][0].weights = [1, -2];
  for (const e of xor) assert.equal(outputs(net, e)[0].value, e[3]);
  const data = new DataSet({ examples: xor, target: 3 });
  const learned = BackPropagationLearner(data, network(3, [4], 2), 0.5, 2000, mulberry32(24));
  for (const e of xor) assert.equal(findMaxNode(outputs(learned, e)), e[3]);
});

// 18-Learning-From-Examples/ex_25
test('ch18_ex25: a perceptron never classifies four-input parity', () => {
  const X = bits(4), y = X.map((x) => x.reduce((a, b) => a ^ b, 0));
  const withBias = X.map((x) => [1, ...x]);
  const [w, epochs] = hardPerceptron(withBias, y, 0.1, 500, 0.1);
  assert.equal(epochs, -1);
  assert.ok(withBias.some((x, j) => (x.reduce((s, v, k) => s + v * w[k], 0) > 0 ? 1 : 0) !== y[j]));
  const pl = PerceptronLearner(new DataSet({ examples: withBias.map((x, j) => [...x, y[j]]), target: 5 }), 0.1, 200, mulberry32(25));
  assert.ok(errRatio(pl, new DataSet({ examples: withBias.map((x, j) => [...x, y[j]]), target: 5 })) > 0);
});

// 18-Learning-From-Examples/ex_27
test('ch18_ex27: the 14 examples: a consistent tree, and a perceptron that separates them', () => {
  const rows = [[1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1],
    [1, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1], [0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1],
    [0, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 0, 1, 0], [0, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 0]];
  const T = [1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0];
  const examples = T.map((t, j) => [...rows.map((r) => r[j]), t]);
  const tree = DecisionTreeLearner(new DataSet({ examples, target: 6 }));
  for (const e of examples) assert.equal(tree.predict(e), e[6]);
  // the perceptron rule converges, so a separator exists, and its weights are one
  const X = examples.map((e) => [1, ...e.slice(0, 6)]);
  const [w, epochs] = hardPerceptron(X, T);
  assert.ok(epochs >= 0);
  X.forEach((x, j) => assert.equal(x.reduce((s, v, k) => s + v * w[k], 0) > 0 ? 1 : 0, T[j]));
  // as in the community answer: output 1 when w.x > 0, zero initial weights; the epoch error-free is the
  // 4th with rate 1 and the 10th with rate 0.1
  assert.deepEqual([w, epochs], [[0, 2, 0, 1, -1, -2, 1], 3]);
  const [w01, epochs01] = hardPerceptron(X, T, 0, 1000, 0.1);
  [-0.1, 0.4, 0, 0.2, -0.1, -0.3, 0.1].forEach((x, k) => close(w01[k], x, 1e-12));
  assert.equal(epochs01, 9);
  // the tree of the answer (under I1 = 0, I3 and I5 tie) and the information gains at the root
  assert.ok(tree.attr === 0 && [2, 4].includes(tree.branches.get(0).attr));
  assert.equal(show(tree.branches.get(1)), '2{0: 5{0: 0, 1: 1}, 1: 1}');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((a) => gain(examples, a).toFixed(3)), ['0.408', '0.015', '0.061', '0.015', '0.015', '0.015']);
});

// 18-Learning-From-Examples/ex_26
test('ch18_ex26: the number of threshold functions of n Boolean inputs', () => {
  const thresholdFunctions = (n) => {
    const inputs = bits(n).map((x) => [1, ...x]);
    return bits(2 ** n).filter((f) => separable(inputs, f)).length;
  };
  assert.deepEqual([1, 2, 3].map(thresholdFunctions), [4, 14, 104]); // as in the community answer
});

// 18-Learning-From-Examples/ex_28
test('ch18_ex28: the gradient of the log likelihood of logistic regression', () => {
  const rng = mulberry32(28), normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const sigmoid = (z) => 1 / (1 + Math.exp(-z));
  for (let t = 0; t < 20; t++) {
    const w = [0, 1, 2, 3].map(normal), x = [1, normal(), normal(), normal()];
    const p = (v) => sigmoid(v.reduce((sum, vi, i) => sum + vi * x[i], 0)), h = 1e-6;
    for (let i = 0; i < 4; i++) {
      const plus = w.map((v, k) => (k === i ? v + h : v)), minus = w.map((v, k) => (k === i ? v - h : v));
      const dLogP = (Math.log(p(plus)) - Math.log(p(minus))) / (2 * h);
      const dLog1mP = (Math.log(1 - p(plus)) - Math.log(1 - p(minus))) / (2 * h);
      const near = (a, b) => Math.abs(a - b) <= Math.max(1e-5 * Math.abs(b), 1e-8);
      assert.ok(near(dLogP, (1 - p(w)) * x[i])); // as in the community answer
      assert.ok(near(dLog1mP, -p(w) * x[i])); // as in the community answer
    }
  }
});

// 18-Learning-From-Examples/ex_29
test('ch18_ex29: linear layers compose into a single linear layer', () => {
  const rng = mulberry32(29);
  const l1 = new DenseLayer(3, 4, Linear, rng), l2 = new DenseLayer(4, 2, Linear, rng);
  const W1 = l1.nodes.map((n) => n.weights), W2 = l2.nodes.map((n) => n.weights);
  const W = W2.map((row) => W1[0].map((_, k) => row.reduce((s, w, j) => s + w * W1[j][k], 0)));
  const single = new DenseLayer(3, 2, Linear, rng);
  single.nodes.forEach((n, i) => { n.weights = W[i]; });
  for (let t = 0; t < 5; t++) {
    const x = [rng() * 4 - 2, rng() * 4 - 2, rng() * 4 - 2];
    const deep = l2.forward(l1.forward(new InputLayer(3).forward(x)));
    single.forward(x).forEach((v, i) => close(v, deep[i], 1e-12));
  }
});

// 18-Learning-From-Examples/ex_30
test('ch18_ex30: the forward pass of a network equals the matrix computation', () => {
  const W1 = [[0.5, -1, 0.25], [1, 1, -2]], W2 = [[1, -1], [0.3, 0.7]];
  const l1 = new DenseLayer(3, 2, Sigmoid), l2 = new DenseLayer(2, 2, Sigmoid);
  l1.nodes.forEach((n, i) => { n.weights = W1[i]; });
  l2.nodes.forEach((n, i) => { n.weights = W2[i]; });
  const g = (z) => 1 / (1 + Math.exp(-z)), mv = (M, v) => M.map((r) => r.reduce((s, w, k) => s + w * v[k], 0));
  const x = [1, 2, -1];
  const expected = mv(W2, mv(W1, x).map(g)).map(g);
  l2.forward(l1.forward(x)).forEach((v, i) => close(v, expected[i], 1e-12));
  // the same with the units of learning.js
  const net = network(3, [2], 2);
  net[1].forEach((n, i) => { n.weights = W1[i]; });
  net[2].forEach((n, i) => { n.weights = W2[i]; });
  outputs(net, x).forEach((n, i) => close(n.value, expected[i], 1e-12));
});

// 18-Learning-From-Examples/ex_31
test('ch18_ex31: one input with 80 positive and 20 negative labels is predicted 0.8', () => {
  const examples = [];
  for (let k = 0; k < 20; k++) examples.push([1, 1], [1, 1], [1, 0], [1, 1], [1, 1]);
  const net = BackPropagationLearner(new DataSet({ examples, target: 1 }), network(1, [], 1), 0.05, 100, mulberry32(31));
  close(outputs(net, [1])[0].value, 0.8, 0.03);
});

// 18-Learning-From-Examples/ex_32
test('ch18_ex32: cross-validation chooses the number of hidden units of least validation error', () => {
  const restaurant = RestaurantDataSet();
  const examples = restaurant.examples.map((e) => e.map((v, a) => restaurant.values[a].indexOf(v)));
  const data = new DataSet({ examples, target: restaurant.target });
  const noShuffle = () => 0.9999999;
  const learner = (ds, size) => { learner.sizes.push(size); return NeuralNetLearner(ds, [size], 0.2, 30, mulberry32(size)); };
  learner.sizes = [];
  crossValidationWrapper(learner, data, 4, 1, noShuffle);
  const tried = learner.sizes.slice(0, -1).filter((s, i, xs) => xs.indexOf(s) === i), chosen = learner.sizes.at(-1);
  const errV = tried.map((s) => crossValidation(learner, data, s, 4, 1, noShuffle)[1]);
  assert.equal(chosen, tried[errV.indexOf(Math.min(...errV))]);
  // the errors that mulberry32 gives with these seeds; the book fixes no outcome
  assert.deepEqual(tried, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(errV, [0.5000000000000001, 0.6666666666666667, 0.6666666666666667, 0.5833333333333335, 0.25, 0.41666666666666674]);
  assert.equal(chosen, 5);
});

// 18-Learning-From-Examples/ex_33
test('ch18_ex33: three points in the plane are always separable, the XOR four are not', () => {
  const three = [[1, 0, 0], [1, 1, 0], [1, 0, 1]];
  for (const y of bits(3)) {
    const [w, epochs] = hardPerceptron(three, y);
    assert.ok(epochs >= 0);
    three.forEach((x, j) => assert.equal(x.reduce((s, v, k) => s + v * w[k], 0) > 0 ? 1 : 0, y[j]));
  }
  const four = bits(2).map((x) => [1, ...x]);
  assert.equal(hardPerceptron(four, bits(2).map(([a, b]) => a ^ b), 0, 500)[1], -1);
  // as in the community answer: 4 non-coplanar points in space are always separable, while the
  // bipyramid with the apexes positive and the middle triangle negative is not
  const tetrahedron = [[1, 0, 0, 0], [1, 1, 0, 0], [1, 0, 1, 0], [1, 0, 0, 1]];
  assert.ok(bits(4).every((y) => separable(tetrahedron, y)));
  assert.ok(!separable([[1, 0, 0, 1], [1, 0, 0, -1], [1, 1, 0, 0], [1, -1, 1, 0], [1, -1, -1, 0]], [1, 1, 0, 0, 0]));
  // and a point inside the triangle of the other three, labelled differently from them
  assert.ok(!separable([[1, 0, 0], [1, 3, 0], [1, 0, 3], [1, 1, 1]], [0, 0, 0, 1]));
});

const distinct = (xs) => [...new Set(xs)];

// The information gain of splitting the examples on attr
function gain(examples, attr, target = -1) {
  const t = (e) => e.at(target), classes = distinct(examples.map(t));
  const entropy = (exs) => informationContent(classes.map((c) => exs.filter((e) => t(e) === c).length));
  const split = distinct(examples.map((e) => e[attr])).map((v) => examples.filter((e) => e[attr] === v));
  return entropy(examples) - split.reduce((s, part) => s + (part.length / examples.length) * entropy(part), 0);
}

// Decision trees with chi-squared pruning: refuse an insignificant split (top down), or grow the
// full tree and cut the insignificant splits whose children are all leaves (bottom up)
function chi2Tree(examples, attrs, topDown, critical = 3.841) {
  const t = (e) => e.at(-1), classes = distinct(examples.map(t)).sort();
  const deviation = (exs, attr) => {
    let d = 0;
    for (const v of distinct(exs.map((e) => e[attr]))) {
      const part = exs.filter((e) => e[attr] === v);
      for (const c of classes) {
        const expected = (exs.filter((e) => t(e) === c).length * part.length) / exs.length;
        if (expected) d += (part.filter((e) => t(e) === c).length - expected) ** 2 / expected;
      }
    }
    return d;
  };
  const majority = (exs) => new DecisionLeaf(classes.reduce((a, b) => (exs.filter((e) => t(e) === b).length > exs.filter((e) => t(e) === a).length ? b : a)));
  const grow = (exs, as) => {
    if (distinct(exs.map(t)).length === 1 || !as.length) return majority(exs);
    const a = as.reduce((x, y) => (gain(exs, y) > gain(exs, x) ? y : x));
    if (topDown && deviation(exs, a) < critical) return majority(exs);
    const fork = new DecisionFork(a, a, majority(exs));
    for (const v of distinct(exs.map((e) => e[a]))) fork.add(v, grow(exs.filter((e) => e[a] === v), as.filter((b) => b !== a)));
    if (!topDown && [...fork.branches.values()].every((x) => x instanceof DecisionLeaf) && deviation(exs, a) < critical) return majority(exs);
    return fork;
  };
  return grow(examples, attrs);
}

// 18-Learning-From-Examples/ex_11
test('ch18_ex11: on XOR, top-down chi-squared pruning stops at the root, bottom-up keeps the tree', () => {
  const examples = [];
  for (let i = 0; i < 10; i++) for (const a of [0, 1]) for (const b of [0, 1]) examples.push([a, b, a ^ b]);
  assert.equal(gain(examples, 0), 0);
  assert.equal(gain(examples, 1), 0);
  assert.ok(chi2Tree(examples, [0, 1], true) instanceof DecisionLeaf);
  const bottomUp = chi2Tree(examples, [0, 1], false);
  assert.equal(depth(bottomUp), 2);
  assert.ok(examples.every((e) => bottomUp.predict(e) === e[2]));
});

// The class weights of an example whose missing values are null: at a test on a missing attribute,
// every branch is followed, weighted by the frequency of its value among the examples reaching it
function classifyWithMissing(tree, example, examples) {
  if (tree instanceof DecisionLeaf) return new Map([[tree.result, 1]]);
  const v = example[tree.attr];
  if (v !== null) return classifyWithMissing(tree.branches.get(v), example, examples.filter((e) => e[tree.attr] === v));
  const weights = new Map();
  for (const [val, sub] of tree.branches) {
    const reaching = examples.filter((e) => e[tree.attr] === val);
    if (!reaching.length) continue;
    for (const [c, w] of classifyWithMissing(sub, example, reaching)) weights.set(c, (weights.get(c) ?? 0) + (w * reaching.length) / examples.length);
  }
  return weights;
}

// 18-Learning-From-Examples/ex_12
test('ch18_ex12: classification with missing values gives class weights summing to 1', () => {
  const restaurant = RestaurantDataSet(), tree = DecisionTreeLearner(restaurant), examples = restaurant.examples;
  for (const e of examples) assert.deepEqual(classifyWithMissing(tree, e, examples), new Map([[tree.predict(e), 1]]));
  const rng = mulberry32(12);
  for (const e of examples) {
    const damaged = [...e], inputs = [...restaurant.inputs];
    for (let k = 0; k < 3; k++) damaged[inputs.splice(Math.floor(rng() * inputs.length), 1)[0]] = null;
    const total = [...classifyWithMissing(tree, damaged, examples).values()].reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, String(total));
  }
});

// ID3 with the given attribute selection criterion
function id3(examples, attrs, criterion) {
  if (distinct(examples.map((e) => e.at(-1))).length === 1 || !attrs.length) return new DecisionLeaf(examples[0].at(-1));
  const a = attrs.reduce((x, y) => (criterion(examples, y) > criterion(examples, x) ? y : x));
  const fork = new DecisionFork(a, a, null);
  for (const v of distinct(examples.map((e) => e[a]))) fork.add(v, id3(examples.filter((e) => e[a] === v), attrs.filter((b) => b !== a), criterion));
  return fork;
}

function gainRatio(examples, attr) {
  const intrinsic = informationContent(distinct(examples.map((e) => e[attr])).map((v) => examples.filter((e) => e[attr] === v).length));
  return intrinsic ? gain(examples, attr) / intrinsic : 0;
}

// 18-Learning-From-Examples/ex_13
test('ch18_ex13: a unique ID attribute wins on gain but not on gain ratio', () => {
  const restaurant = RestaurantDataSet();
  const examples = restaurant.examples.map((e, i) => [i, ...e]), attrs = [0, ...restaurant.inputs.map((i) => i + 1)];
  assert.equal(id3(examples, attrs, gain).attr, 0);
  assert.notEqual(id3(examples, attrs, gainRatio).attr, 0);
});
