import test from 'node:test';
import assert from 'node:assert/strict';
import {
  conv1D, gaussianKernel, ConvLayer1D, MaxPoolingLayer1D, BatchNormalizationLayer, DenseLayer, InputLayer,
  OutputLayer, Sigmoid, NeuralNetworkLearner, PerceptronLearner, stochasticGradientDescent, adam, backPropagation,
  meanSquaredErrorLoss, SimpleRNNLearner, AutoencoderLearner,
} from '../deep_learning.js';
import { irisDataSet, errRatio, gradeLearner, mulberry32 } from '../learning.js';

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
  assert.deepEqual(conv1D([1, 2, 3, 4, 5], [1, 0, -1]), [2, 2, 2, 2, -4]);
  const k = gaussianKernel(3);
  assert.ok(k[1] > k[0] && close(k[0], k[2]));
  const conv = new ConvLayer1D(2, 3);
  for (const node of conv.nodes) node.weights = [1, 0, -1];
  const out = conv.forward([[1, 2, 3, 4, 5], [0, 0, 1, 0, 0]]);
  assert.deepEqual(out, [[2, 2, 2, 2, -4], [0, 1, 0, -1, 0]]);
  assert.deepEqual(conv.nodes[1].value, [0, 1, 0, -1, 0]);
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
