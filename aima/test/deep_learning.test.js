import test from 'node:test';
import assert from 'node:assert/strict';
import {
  conv1D, gaussianKernel, ConvLayer1D, MaxPoolingLayer1D, BatchNormalizationLayer, DenseLayer, InputLayer,
  OutputLayer, Sigmoid, NeuralNetworkLearner, PerceptronLearner, stochasticGradientDescent, adam, backPropagation,
  meanSquaredErrorLoss, SimpleRNNLearner, AutoencoderLearner, Node,
} from '../deep_learning.js';
import { irisDataSet, errRatio, gradeLearner, mulberry32, DataSet } from '../learning.js';

const irisNumbers = () => {
  const iris = irisDataSet();
  iris.classesToNumbers(['setosa', 'versicolor', 'virginica']);
  return iris;
};

const irisTests = [
  [[5.0, 3.1, 0.9, 0.1], 0], [[5.1, 3.5, 1.0, 0.0], 0], [[4.9, 3.3, 1.1, 0.1], 0],
  [[6.0, 3.0, 4.0, 1.1], 1], [[6.1, 2.2, 3.5, 1.0], 1], [[5.9, 2.5, 3.3, 1.1], 1],
  [[7.5, 4.1, 6.2, 2.3], 2], [[7.3, 4.0, 6.1, 2.4], 2], [[7.0, 3.3, 6.1, 2.5], 2],
];

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('Convolution-Pooling-Batch-Normalization layers', () => {
  // [Equation 21.8] the kernel is not flipped: with [1, 0, -1] each output is x[i - 1] - x[i + 1]
  assert.deepEqual(conv1D([1, 2, 3, 4, 5], [1, 0, -1]), [-2, -2, -2, -2, 4]);
  assert.deepEqual(conv1D([1, 2, 3, 4], [1, 0, -1]), [-2, -2, -2, 3]);
  // an even kernel covers one element more to the right of x_i than to the left
  assert.deepEqual(conv1D([1, 2, 3, 4], [1, -1]), [-1, -1, -1, 4]);
  const k = gaussianKernel(3);
  assert.ok(k[1] > k[0] && close(k[0], k[2]));
  const conv = new ConvLayer1D(2, 3);
  for (const node of conv.nodes) node.weights = [1, 0, -1];
  const out = conv.forward([[1, 2, 3, 4, 5], [0, 0, 1, 0, 0]]);
  assert.deepEqual(out, [[-2, -2, -2, -2, 4], [0, -1, 0, 1, 0]]);
  assert.deepEqual(conv.nodes[1].value, [0, -1, 0, 1, 0]);
  assert.deepEqual(new MaxPoolingLayer1D(2, 3).forward([[1, 3, 2, 5, 4], [0, -1, -2, -3, -4]]), [[3, 5, 5], [0, -1, -2]]);
  const bn = new BatchNormalizationLayer(3);
  const r = Math.sqrt(1.001);
  bn.forward([1, 2, 3]).forEach(([v], i) => assert.ok(close(v, [-1 / r, 0, 1 / r][i])));
  bn.weights = [2, 5];
  bn.forward([1, 2, 3]).forEach(([v], i) => assert.ok(close(v, [5 - 2 / r, 5, 5 + 2 / r][i])));
  const soft = new OutputLayer(3).forward([1, 1, 1]);
  soft.forEach((p) => assert.ok(close(p, 1 / 3)));
});

test('back-propagation gradients match finite differences', () => {
  const rng = mulberry32(1);
  const net = [new InputLayer(2), new DenseLayer(2, 3, Sigmoid, rng), new DenseLayer(3, 2, Sigmoid, rng)];
  const theta = net.map((l) => l.nodes.map((n) => [...n.weights]));
  const x = [0.3, -0.7], t = [1, 0];
  const [g] = backPropagation([x], [t], theta, net, meanSquaredErrorLoss);
  const lossAt = () => { let o = x; for (const l of net.slice(1)) o = l.forward(o); return o.reduce((s, v, i) => s + (v - t[i]) ** 2, 0) / 2; };
  const h = 1e-6, w = net[1].nodes[2].weights;
  w[1] += h; const up = lossAt(); w[1] -= 2 * h; const down = lossAt(); w[1] += h;
  assert.ok(close(g[1][2][1], (up - down) / (2 * h), 1e-6));
});

test('Dense-Network on iris with SGD', () => {
  const iris = irisNumbers();
  const nn = new NeuralNetworkLearner(iris, [4], { lRate: 0.15, epochs: 100, optimizer: stochasticGradientDescent, rng: mulberry32(2) }).fit();
  assert.ok(gradeLearner(nn, irisTests) > 0.7);
  assert.ok(errRatio(nn, iris) < 0.15);
});

test('Stochastic-Gradient-Descent trains a perceptron on iris', () => {
  const iris = irisNumbers();
  const pl = new PerceptronLearner(iris, { lRate: 0.01, epochs: 100, optimizer: stochasticGradientDescent, rng: mulberry32(3) }).fit();
  assert.ok(gradeLearner(pl, irisTests) >= 8 / 9);
  assert.ok(errRatio(pl, iris) < 0.2);
});

test('Adam-Optimizer trains a perceptron and a network on iris', () => {
  const iris = irisNumbers();
  const pl = new PerceptronLearner(iris, { lRate: 0.01, epochs: 100, optimizer: adam, rng: mulberry32(4) }).fit();
  assert.ok(gradeLearner(pl, irisTests) >= 8 / 9);
  assert.ok(errRatio(pl, iris) < 0.2);
  const nn = new NeuralNetworkLearner(iris, [4], { lRate: 0.001, epochs: 200, optimizer: adam, rng: mulberry32(5) }).fit();
  assert.ok(errRatio(nn, iris) < 0.15);
});

test('Recurrent-Neural-Network remembers the first element of a sequence', () => {
  const X = [], y = [];
  for (let b = 0; b < 64; b++) {
    const bits = [5, 4, 3, 2, 1, 0].map((s) => (b >> s) & 1);
    X.push(bits.map((v) => [v]));
    y.push(bits[0]);
  }
  const rnn = SimpleRNNLearner([X, y], [X, y], { hiddenSize: 8, epochs: 60, lRate: 0.1, rng: mulberry32(6) });
  assert.ok(rnn.evaluate(X, y) >= 0.95);
  assert.ok(rnn.history[rnn.history.length - 1] >= rnn.history[0]);
});

test('Autoencoder compresses points on a line into one unit', () => {
  const rng = mulberry32(7);
  const inputs = Array.from({ length: 50 }, () => {
    const t = 2 * rng() - 1;
    return [0.5 + 0.5 * t, t, 1 - 0.5 * t];
  });
  const untrained = AutoencoderLearner(inputs, 1, { epochs: 0, rng: mulberry32(8) }).loss(inputs);
  const ae = AutoencoderLearner(inputs, 1, { epochs: 300, lRate: 0.05, rng: mulberry32(8) });
  assert.equal(ae.encode(inputs[0]).length, 1);
  assert.ok(ae.loss(inputs) < 0.01);
  assert.ok(ae.loss(inputs) < untrained / 10);
});

test('edge cases: a kernel of one element, a single unit and zero inputs', () => {
  assert.deepEqual(conv1D([1, 2, 3], [1]), [1, 2, 3]);
  const s = new Sigmoid();
  assert.ok(close(s.function(0), 0.5));
  assert.ok(close(s.derivative(0.5), 0.25));
  assert.ok(close(meanSquaredErrorLoss([1, 2], [1, 2]), 0));
});

test('network edge cases: no inputs, zero weights, constant inputs and a long kernel', () => {
  assert.deepEqual(new Node([0.3]).weights, [0.3]);
  // no inputs: every sigmoid unit sees 0 and outputs 1/2
  assert.deepEqual(new DenseLayer(0, 2).forward([]), [0.5, 0.5]);
  // zero weights: the same 1/2 everywhere, and the hidden units get equal gradients
  const net = [new InputLayer(2), new DenseLayer(2, 2), new DenseLayer(2, 1)];
  for (const layer of net.slice(1)) for (const node of layer.nodes) node.weights = node.weights.map(() => 0);
  const theta = net.map((layer) => layer.nodes.map((node) => [...node.weights]));
  const [grads] = backPropagation([[1, 2]], [[1]], theta, net, meanSquaredErrorLoss);
  assert.deepEqual(net[2].nodes[0].value, 0.5);
  assert.deepEqual(grads[1][0], grads[1][1]);
  // a constant signal: the convolution with a derivative kernel is 0 away from the borders,
  // and batch normalization maps every value to the shift beta = 0
  assert.deepEqual(conv1D([2, 2, 2, 2, 2], [1, 0, -1]).slice(1, 4), [0, 0, 0]);
  assert.deepEqual(new BatchNormalizationLayer(3).forward([4, 4, 4]), [[0], [0], [0]]);
  // a kernel longer than the input: equation 21.8 with zero padding still gives one value
  // for each input
  assert.deepEqual(conv1D([1, 2], [1, 1, 1]), [3, 3]);
  assert.deepEqual(conv1D([1, 2, 3], [1, 2, 3, 4, 5]), [26, 20, 14]);
  assert.deepEqual(new MaxPoolingLayer1D(1, 3).forward([[1, 2]]), [[]]);
});

test('training edge cases: zero epochs and a single example', () => {
  const one = new DataSet({ examples: [[1, 0, 1]] });
  for (const optimizer of [stochasticGradientDescent, adam]) {
    const fresh = () => [new InputLayer(2), new DenseLayer(2, 1, Sigmoid, mulberry32(5))];
    const before = fresh()[1].nodes[0].weights;
    // no epoch leaves the weights as they were
    assert.deepEqual(optimizer(one, fresh(), meanSquaredErrorLoss, 0)[1].nodes[0].weights, before);
    // one example is learned: the output moves towards its target 1
    const trained = optimizer === adam ? adam(one, fresh(), meanSquaredErrorLoss, 300, undefined, undefined, 0.05)
      : stochasticGradientDescent(one, fresh(), meanSquaredErrorLoss, 300, 1);
    assert.ok(trained[1].forward([1, 0])[0] > 0.8);
  }
  // an autoencoder of one example reproduces it; with no epoch its loss is the initial one
  const x = [[0.5, -0.5, 1]];
  const ae = AutoencoderLearner(x, 1, { epochs: 500, lRate: 0.05, rng: mulberry32(6) });
  assert.ok(ae.loss(x) < 1e-3);
  const idle = AutoencoderLearner(x, 1, { epochs: 0, rng: mulberry32(6) });
  assert.equal(idle.loss(x), AutoencoderLearner(x, 1, { epochs: 0, rng: mulberry32(6) }).loss(x));
  assert.ok(idle.loss(x) > ae.loss(x));
  // a recurrent network on sequences of one step, and on the empty sequence (the bias alone)
  const seqs = [[[1]], [[0]]], ys = [1, 0];
  const rnn = SimpleRNNLearner([seqs, ys], null, { hiddenSize: 2, epochs: 300, lRate: 0.5, rng: mulberry32(7) });
  assert.equal(rnn.evaluate(seqs, ys), 1);
  const untrained = SimpleRNNLearner([seqs, ys], null, { epochs: 0, rng: mulberry32(8) });
  assert.equal(untrained.predict([]), 0.5);
});
