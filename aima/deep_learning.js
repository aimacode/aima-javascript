// Deep learning (chapter 21): layers of a computation graph, back-propagation, stochastic
// gradient descent and Adam, a recurrent network and an autoencoder.

function uniform(min, max, n, rng) { return Array.from({ length: n }, () => min + (max - min) * rng()); }
const dot = (x, y) => x.reduce((s, xi, i) => s + xi * y[i], 0);

/** The mean squared error between the vectors x and y. */
export function meanSquaredErrorLoss(x, y) {
  return x.reduce((s, xi, i) => s + (xi - y[i]) ** 2, 0) / x.length;
}

/** The density at x of the normal distribution with the given mean and standard deviation. */
function gaussian(mu, sigma, x) { return Math.exp(-0.5 * ((x - mu) / sigma) ** 2) / (Math.sqrt(2 * Math.PI) * sigma); }

/** A 1D Gaussian kernel of the given size, centred at the middle (standard deviation 0.1). */
export function gaussianKernel(size = 3) {
  return Array.from({ length: size }, (_, x) => gaussian((size - 1) / 2, 0.1, x));
}

/**
 * The 1D convolution of x with the kernel k of equation (21.8), z_i = sum_{j=1..l} k_j x_{j+i-(l+1)/2},
 * where l is the length of k. As in the book (footnote 4 of chapter 21), the kernel is not flipped, i.e.,
 * this is the cross-correlation of signal processing, and as in figure 21.5 x is padded with zeros, so
 * that z is as long as x also when k is longer than x. For an even l, (l+1)/2 is rounded down: the kernel
 * covers one element more to the right of x_i than to the left, as the 'same' padding of the
 * deep-learning libraries.
 */
export function conv1D(x, k) {
  const n = x.length, l = k.length, left = Math.floor((l - 1) / 2);
  return Array.from({ length: n }, (_, i) => {
    let z = 0;
    for (let j = 0; j < l; j++) if (i + j - left >= 0 && i + j - left < n) z += k[j] * x[i + j - left];
    return z;
  });
}

// ______________________________________________________________________________
// Activation functions: function(x) and derivative, the latter given the output value.

/** The activation functions of a unit. */
export class Activation {
  function() { throw new Error('not implemented'); }
  derivative() { throw new Error('not implemented'); }
}

/** The logistic sigmoid. */
export class Sigmoid extends Activation {
  function(x) { return 1 / (1 + Math.exp(-x)); }
  derivative(value) { return value * (1 - value); }
}

/** The rectified linear unit max(0, x). */
export class ReLU extends Activation {
  function(x) { return Math.max(0, x); }
  derivative(value) { return value > 0 ? 1 : 0; }
}

/** The exponential linear unit. */
export class ELU extends Activation {
  constructor(alpha = 0.01) { super(); this.alpha = alpha; }
  function(x) { return x > 0 ? x : this.alpha * (Math.exp(x) - 1); }
  derivative(value) { return value > 0 ? 1 : this.alpha * Math.exp(value); }
}

/** The leaky rectified linear unit. */
export class LeakyReLU extends Activation {
  constructor(alpha = 0.01) { super(); this.alpha = alpha; }
  function(x) { return Math.max(x, this.alpha * x); }
  derivative(value) { return value > 0 ? 1 : this.alpha; }
}

/** The hyperbolic tangent. */
export class Tanh extends Activation {
  function(x) { return Math.tanh(x); }
  derivative(value) { return 1 - value ** 2; }
}

/** The softmax of a vector. */
export class SoftMax extends Activation {
  function(x) {
    const m = Math.max(...x), e = x.map((v) => Math.exp(v - m)), s = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / s);
  }
  derivative(x) { return x.map(() => 1); }
}

/** The softplus log(1 + e^x). */
export class SoftPlus extends Activation {
  function(x) { return Math.log(1 + Math.exp(x)); }
  derivative(x) { return 1 / (1 + Math.exp(-x)); }
}

/** The identity. */
export class Linear extends Activation {
  function(x) { return x; }
  derivative() { return 1; }
}

// ______________________________________________________________________________
// Layers

/** A unit of a layer: the weights of its incoming connections and its value. */
export class Node {
  constructor(weights = [], value = null) { this.weights = weights; this.value = value; }
}

/** A layer of a computation graph, a list of units. */
export class Layer {
  constructor(size) { this.nodes = Array.from({ length: size }, () => new Node()); }
  forward() { throw new Error('not implemented'); }
}

/** The input layer: each unit takes one value of the input vector. */
export class InputLayer extends Layer {
  forward(inputs) {
    this.nodes.forEach((node, i) => { node.value = inputs[i]; });
    return inputs;
  }
}

/** [Section 21.3.2] A softmax output layer. */
export class OutputLayer extends Layer {
  forward(inputs, activation = SoftMax) {
    const res = new activation().function(inputs);
    this.nodes.forEach((node, i) => { node.value = res[i]; });
    return res;
  }
}

/** [Section 21.1] A dense (fully connected) layer with random initial weights in [-0.5, 0.5). */
export class DenseLayer extends Layer {
  constructor(inSize = 3, outSize = 3, activation = Sigmoid, rng = Math.random) {
    super(outSize);
    this.outSize = outSize;
    this.inputs = null;
    this.activation = new activation();
    for (const node of this.nodes) node.weights = uniform(-0.5, 0.5, inSize, rng);
  }

  forward(inputs) {
    this.inputs = inputs;
    return this.nodes.map((unit) => (unit.value = this.activation.function(dot(unit.weights, inputs))));
  }
}

/** [Section 21.3] A 1D convolution layer: each unit convolves one channel with its kernel (Gaussian at first). */
export class ConvLayer1D extends Layer {
  constructor(size = 3, kernelSize = 3) {
    super(size);
    for (const node of this.nodes) node.weights = gaussianKernel(kernelSize);
  }

  forward(features) {
    return this.nodes.map((node, i) => (node.value = conv1D(features[i], node.weights)));
  }
}

/** [Section 21.3.1] A 1D max-pooling layer over windows of kernelSize values, with stride 1. */
export class MaxPoolingLayer1D extends Layer {
  constructor(size = 3, kernelSize = 3) {
    super(size);
    this.kernelSize = kernelSize;
    this.inputs = null;
  }

  forward(features) {
    this.inputs = features;
    return this.nodes.map((node, c) => {
      const f = features[c], out = [];
      for (let i = 0; i + this.kernelSize <= f.length; i++) out.push(Math.max(...f.slice(i, i + this.kernelSize)));
      return (node.value = out);
    });
  }
}

/** [Section 21.3.3] Batch normalization: standardize the inputs, then scale by gamma and shift by beta. */
export class BatchNormalizationLayer extends Layer {
  constructor(size, eps = 0.001) {
    super(size);
    this.eps = eps;
    this.weights = [1, 0];
    this.inputs = null;
  }

  forward(inputs) {
    const n = inputs.length, mu = inputs.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(inputs.reduce((s, x) => s + (x - mu) ** 2, 0) / (n - 1));
    this.inputs = inputs;
    return this.nodes.map((node, i) =>
      (node.value = [(inputs[i] - mu) * this.weights[0] / Math.sqrt(this.eps + sd ** 2) + this.weights[1]]));
  }
}

// ______________________________________________________________________________
// Learning

function initExamples(examples, idxI, idxT, oUnits) {
  const inputs = examples.map((e) => idxI.map((i) => e[i]));
  const targets = examples.map((e) => {
    if (oUnits === 1) return [e[idxT]];
    const t = new Array(oUnits).fill(0);
    t[e[idxT]] = 1;
    return t;
  });
  return [inputs, targets];
}

function* getBatch(examples, batchSize = 1) {
  for (let i = 0; i < examples.length; i += batchSize) yield examples.slice(i, i + batchSize);
}

const weightsOf = (net) => net.map((layer) => layer.nodes.map((node) => [...node.weights]));
const setWeights = (net, weights) => net.forEach((layer, i) => layer.nodes.forEach((node, j) => { node.weights = weights[i][j]; }));

function shuffleCopy(xs, rng) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * [Section 21.4] Back-propagation over a batch: the gradients of the loss with respect to
 * the weights theta of the layers of net, summed over the batch, and the batch loss.
 */
export function backPropagation(inputs, targets, theta, net, loss) {
  const nLayers = net.length;
  let total = theta.map((layer) => layer.map((w) => new Array(w.length).fill(0)));
  let batchLoss = 0;
  for (let e = 0; e < inputs.length; e++) {
    let out = inputs[e];
    for (let i = 1; i < nLayers; i++) out = net[i].forward(out);
    batchLoss += loss(targets[e], out);
    let previous = out.map((o, i) => o - targets[e][i]);
    for (let i = nLayers - 1; i > 0; i--) {
      const layer = net[i];
      const delta = layer.nodes.map((node, j) => previous[j] * layer.activation.derivative(node.value));
      previous = theta[i][0].map((_, k) => delta.reduce((s, d, j) => s + d * theta[i][j][k], 0));
      total[i] = total[i].map((row, j) => row.map((g, k) => g + delta[j] * layer.inputs[k]));
    }
  }
  return [total, batchLoss];
}

/**
 * [Section 21.4] Stochastic gradient descent on mini-batches of the examples (shuffled at
 * each epoch); returns the trained network.
 */
export function stochasticGradientDescent(dataset, net, loss = meanSquaredErrorLoss, epochs = 1000, lRate = 0.01,
  batchSize = 1, rng = Math.random) {
  for (let epoch = 0; epoch < epochs; epoch++) {
    let weights = weightsOf(net);
    for (const batch of getBatch(shuffleCopy(dataset.examples, rng), batchSize)) {
      const [inputs, targets] = initExamples(batch, dataset.inputs, dataset.target, net[net.length - 1].nodes.length);
      const [gs] = backPropagation(inputs, targets, weights, net, loss);
      weights = weights.map((layer, i) => layer.map((w, j) => w.map((x, k) => x - lRate * gs[i][j][k])));
      setWeights(net, weights);
    }
  }
  return net;
}

/**
 * [Section 21.4] The Adam optimizer: gradient steps rescaled by bias-corrected
 * running estimates of the first and second moments of the gradient.
 */
export function adam(dataset, net, loss = meanSquaredErrorLoss, epochs = 1000, rho = [0.9, 0.999], delta = 1e-8,
  lRate = 0.001, batchSize = 1, rng = Math.random) {
  let s = net.map((layer) => layer.nodes.map((node) => new Array(node.weights.length).fill(0)));
  let r = s.map((layer) => layer.map((w) => [...w]));
  let t = 0;
  for (let epoch = 0; epoch < epochs; epoch++) {
    let weights = weightsOf(net);
    for (const batch of getBatch(shuffleCopy(dataset.examples, rng), batchSize)) {
      t += 1;
      const [inputs, targets] = initExamples(batch, dataset.inputs, dataset.target, net[net.length - 1].nodes.length);
      const [gs] = backPropagation(inputs, targets, weights, net, loss);
      s = s.map((layer, i) => layer.map((w, j) => w.map((x, k) => rho[0] * x + (1 - rho[0]) * gs[i][j][k])));
      r = r.map((layer, i) => layer.map((w, j) => w.map((x, k) => rho[1] * x + (1 - rho[1]) * gs[i][j][k] ** 2)));
      weights = weights.map((layer, i) => layer.map((w, j) => w.map((x, k) => {
        const sHat = s[i][j][k] / (1 - rho[0] ** t), rHat = r[i][j][k] / (1 - rho[1] ** t);
        return x - lRate * sHat / (Math.sqrt(rHat) + delta);
      })));
      setWeights(net, weights);
    }
  }
  return net;
}

const optimize = (learner) => {
  const o = learner.optimizer;
  return o === adam
    ? adam(learner.dataset, learner.rawNet, learner.loss, learner.epochs, undefined, undefined, learner.lRate, learner.batchSize, learner.rng)
    : o(learner.dataset, learner.rawNet, learner.loss, learner.epochs, learner.lRate, learner.batchSize, learner.rng);
};

/** [Section 21.1] A dense multilayer network of sigmoid units, trained by fit(); predict returns the class index. */
export class NeuralNetworkLearner {
  constructor(dataset, hiddenLayerSizes, { lRate = 0.01, epochs = 1000, batchSize = 10,
    optimizer = stochasticGradientDescent, loss = meanSquaredErrorLoss, rng = Math.random } = {}) {
    Object.assign(this, { dataset, lRate, epochs, batchSize, optimizer, loss, rng });
    const inputSize = dataset.inputs.length, outputSize = dataset.values[dataset.target].length;
    this.rawNet = [new InputLayer(inputSize)];
    let size = inputSize;
    for (const h of hiddenLayerSizes) { this.rawNet.push(new DenseLayer(size, h, Sigmoid, rng)); size = h; }
    this.rawNet.push(new DenseLayer(size, outputSize, Sigmoid, rng));
  }

  fit() { this.learnedNet = optimize(this); return this; }

  predict(example) {
    let out = this.dataset.inputs.map((i) => example[i]);
    for (let i = 1; i < this.learnedNet.length; i++) out = this.learnedNet[i].forward(out);
    return out.indexOf(Math.max(...out));
  }
}

/** A perceptron network: one dense layer of sigmoid units; predict returns the class index. */
export class PerceptronLearner {
  constructor(dataset, { lRate = 0.01, epochs = 1000, batchSize = 10, optimizer = stochasticGradientDescent,
    loss = meanSquaredErrorLoss, rng = Math.random } = {}) {
    Object.assign(this, { dataset, lRate, epochs, batchSize, optimizer, loss, rng });
    this.rawNet = [new InputLayer(dataset.inputs.length),
      new DenseLayer(dataset.inputs.length, dataset.values[dataset.target].length, Sigmoid, rng)];
  }

  fit() { this.learnedNet = optimize(this); return this; }

  predict(example) {
    const out = this.learnedNet[1].forward(this.dataset.inputs.map((i) => example[i]));
    return out.indexOf(Math.max(...out));
  }
}

// ______________________________________________________________________________
// Recurrent networks and autoencoders

/**
 * [Section 21.6] A simple (Elman) recurrent network for binary classification of
 * sequences: h_t = tanh(Wx x_t + Wh h_t-1 + b), output sigmoid(Wy h_T + c), trained
 * with back-propagation through time on the cross-entropy loss. trainData and
 * valData are [sequences, targets], each sequence a list of input vectors.
 */
export function SimpleRNNLearner(trainData, valData, { hiddenSize = 8, epochs = 50, lRate = 0.1, rng = Math.random } = {}) {
  const [X, y] = trainData, inSize = X[0][0].length, H = hiddenSize;
  const Wx = Array.from({ length: H }, () => uniform(-0.5, 0.5, inSize, rng));
  const Wh = Array.from({ length: H }, () => uniform(-0.5, 0.5, H, rng));
  const b = new Array(H).fill(0), Wy = uniform(-0.5, 0.5, H, rng);
  let c = 0;

  const run = (seq) => {
    const hs = [new Array(H).fill(0)];
    for (const x of seq) {
      const prev = hs[hs.length - 1];
      hs.push(Array.from({ length: H }, (_, i) => Math.tanh(dot(Wx[i], x) + dot(Wh[i], prev) + b[i])));
    }
    return [hs, 1 / (1 + Math.exp(-(dot(Wy, hs[hs.length - 1]) + c)))];
  };

  const model = {
    history: [],
    predict: (seq) => run(seq)[1],
    evaluate: (Xs, ys) => Xs.reduce((s, seq, n) => s + ((run(seq)[1] > 0.5 ? 1 : 0) === ys[n] ? 1 : 0), 0) / Xs.length,
  };

  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const n of shuffleCopy([...X.keys()], rng)) {
      const seq = X[n], [hs, out] = run(seq), dz = out - y[n], T = seq.length;
      let dh = Wy.map((w) => dz * w);
      for (let i = 0; i < H; i++) Wy[i] -= lRate * dz * hs[T][i];
      c -= lRate * dz;
      const gWx = Wx.map((r) => r.map(() => 0)), gWh = Wh.map((r) => r.map(() => 0)), gb = new Array(H).fill(0);
      for (let t = T; t >= 1; t--) {
        const da = dh.map((d, i) => d * (1 - hs[t][i] ** 2));
        for (let i = 0; i < H; i++) {
          gb[i] += da[i];
          for (let k = 0; k < inSize; k++) gWx[i][k] += da[i] * seq[t - 1][k];
          for (let k = 0; k < H; k++) gWh[i][k] += da[i] * hs[t - 1][k];
        }
        dh = Array.from({ length: H }, (_, k) => da.reduce((s, d, i) => s + d * Wh[i][k], 0));
      }
      for (let i = 0; i < H; i++) {
        b[i] -= lRate * gb[i];
        for (let k = 0; k < inSize; k++) Wx[i][k] -= lRate * gWx[i][k];
        for (let k = 0; k < H; k++) Wh[i][k] -= lRate * gWh[i][k];
      }
    }
    if (valData) model.history.push(model.evaluate(valData[0], valData[1]));
  }
  return model;
}

/**
 * [Section 21.7.1] An autoencoder: a tanh encoding layer of encodingSize units and a linear
 * decoding layer, trained by stochastic gradient descent to reproduce its inputs.
 * The model has encode(x), predict(x) (the reconstruction) and loss(inputs).
 */
export function AutoencoderLearner(inputs, encodingSize, { epochs = 200, lRate = 0.01, rng = Math.random } = {}) {
  const d = inputs[0].length, E = encodingSize;
  const W1 = Array.from({ length: E }, () => uniform(-0.5, 0.5, d, rng)), b1 = new Array(E).fill(0);
  const W2 = Array.from({ length: d }, () => uniform(-0.5, 0.5, E, rng)), b2 = new Array(d).fill(0);
  const encode = (x) => W1.map((w, i) => Math.tanh(dot(w, x) + b1[i]));
  const decode = (h) => W2.map((w, i) => dot(w, h) + b2[i]);
  const model = {
    encode,
    predict: (x) => decode(encode(x)),
    loss: (xs) => xs.reduce((s, x) => s + meanSquaredErrorLoss(decode(encode(x)), x), 0) / xs.length,
  };
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const n of shuffleCopy([...inputs.keys()], rng)) {
      const x = inputs[n], h = encode(x), out = decode(h);
      const dOut = out.map((o, i) => (2 * (o - x[i])) / d);
      const dh = h.map((hi, j) => (1 - hi ** 2) * dOut.reduce((s, g, i) => s + g * W2[i][j], 0));
      for (let i = 0; i < d; i++) {
        for (let j = 0; j < E; j++) W2[i][j] -= lRate * dOut[i] * h[j];
        b2[i] -= lRate * dOut[i];
      }
      for (let j = 0; j < E; j++) {
        for (let k = 0; k < d; k++) W1[j][k] -= lRate * dh[j] * x[k];
        b1[j] -= lRate * dh[j];
      }
    }
  }
  return model;
}

