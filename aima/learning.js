// Learning from examples (chapter 19), knowledge in learning (section 19.4 of the
// 3rd edition, chapter 19 in the 4th) and learning probabilistic models (chapter 20).

import { readFileSync } from 'node:fs';
import { argmax } from './utils.js';

// ______________________________________________________________________________
// Helpers

/** A seeded pseudo-random generator (mulberry32): returns a function giving floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shuffle the array xs in place with the generator rng (Fisher-Yates). */
export function shuffle(xs, rng = Math.random) {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/** The arithmetic mean of the numbers in xs. */
export function mean(xs) {
  xs = [...xs];
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

/** The sample standard deviation of the numbers in xs. */
export function stdev(xs) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** The most common element of xs (the first one met on ties). */
export function mode(xs) {
  const counts = new Map();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  let best, bestCount = -1;
  for (const [x, c] of counts) if (c > bestCount) { best = x; bestCount = c; }
  return best;
}

/**
 * Scale the numbers in xs so that they sum to 1. Numbers that sum to 0 (e.g., weights
 * that are all 0) have no such scaling: an Error is thrown instead of returning NaN.
 */
export function normalize(xs) {
  const total = xs.reduce((s, x) => s + x, 0);
  if (xs.length && !(total > 0)) throw new Error(`cannot normalize numbers that sum to ${total}`);
  return xs.map((x) => x / total);
}

/** The dot product of the vectors x and y (over the shorter of the two). */
export function dotProduct(x, y) {
  let s = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) s += x[i] * y[i];
  return s;
}

/** The logistic function. */
export function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }

/** The derivative of the sigmoid, given its output value. */
export function sigmoidDerivative(value) { return value * (1 - value); }

/** The density at x of the normal distribution with the given mean and standard deviation. */
export function gaussian(mu, sigma, x) {
  return Math.exp(-0.5 * ((x - mu) / sigma) ** 2) / (Math.sqrt(2 * Math.PI) * sigma);
}

/** The fraction of positions at which the vectors x and y differ. */
export function meanBooleanError(x, y) {
  const n = Math.min(x.length, y.length);
  let wrong = 0;
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) wrong++;
  return wrong / n;
}

/** The Euclidean distance between the vectors x and y (over the shorter of the two). */
export function euclideanDistance(x, y) {
  let s = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) s += (x[i] - y[i]) ** 2;
  return Math.sqrt(s);
}

/** A list of n random weights drawn uniformly from [min, max). */
export function randomWeights(min, max, n, rng = Math.random) {
  return Array.from({ length: n }, () => min + (max - min) * rng());
}

/** A function that draws an element of seq with probability proportional to its weight. */
export function weightedSampler(seq, weights, rng = Math.random) {
  const totals = [];
  for (const w of weights) totals.push(w + (totals.length ? totals[totals.length - 1] : 0));
  return () => {
    const r = rng() * totals[totals.length - 1];
    let i = 0;
    while (i < totals.length - 1 && totals[i] <= r) i++;
    return seq[i];
  };
}

/** n draws with replacement from seq, each with probability proportional to its weight. */
export function weightedSampleWithReplacement(n, seq, weights, rng = Math.random) {
  const sample = weightedSampler(seq, weights, rng);
  return Array.from({ length: n }, sample);
}

/** All the subsets of size k of the array xs, in lexicographic order of positions. */
export function* combinations(xs, k) {
  const idx = Array.from({ length: k }, (_, i) => i);
  if (k > xs.length) return;
  for (;;) {
    yield idx.map((i) => xs[i]);
    let i = k - 1;
    while (i >= 0 && idx[i] === xs.length - k + i) i--;
    if (i < 0) return;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
}

/** All the non-empty subsets of xs, by increasing size (as aima-python's power_set). */
export function powerSet(xs) {
  const out = [];
  for (let k = 1; k <= xs.length; k++) for (const c of combinations(xs, k)) out.push(c);
  return out;
}

/** Convert a field read from a file to a number when it looks like one, else trim it. */
export function numOrStr(x) {
  const t = String(x).trim();
  return t !== '' && !Number.isNaN(Number(t)) ? Number(t) : t;
}

/** Parse comma-separated lines into a list of lists, skipping blank lines and converting numbers. */
export function parseCsv(input, delim = ',') {
  return input.split(/\r?\n/).filter((line) => line.trim())
    .map((line) => line.split(delim).map(numOrStr));
}

/** The text of a file of the aima-data submodule. */
export function openData(name) {
  return readFileSync(new URL('../aima-data/' + name, import.meta.url), 'utf8');
}

function asPredict(h) { return typeof h === 'function' ? h : (x) => h.predict(x); }

// ______________________________________________________________________________
// Data sets

/**
 * A data set for a machine learning problem (section 19.3): a list of examples, the
 * attributes, the target attribute to predict and the inputs used to predict it.
 * When examples is not given it is read from aima-data/<name>.csv.
 */
export class DataSet {
  constructor({ examples, attrs, attrNames, target = -1, inputs, values, distance = meanBooleanError,
    name = '', source = '', exclude = [] } = {}) {
    this.name = name;
    this.source = source;
    this.values = values;
    this.distance = distance;
    this.gotValuesFlag = Boolean(values);
    if (typeof examples === 'string') this.examples = parseCsv(examples);
    else if (examples === undefined) this.examples = parseCsv(openData(name + '.csv'));
    else this.examples = examples;
    this.attrs = attrs ?? (this.examples.length ? this.examples[0].map((_, i) => i) : []);
    if (typeof attrNames === 'string') this.attrNames = attrNames.split(/\s+/);
    else this.attrNames = attrNames ?? this.attrs;
    this.setProblem(target, inputs, exclude);
  }

  /** Set the target and the inputs (by default every attribute but the target and the excluded ones). */
  setProblem(target, inputs, exclude = []) {
    this.target = this.attrNum(target);
    exclude = exclude.map((a) => this.attrNum(a));
    if (inputs) this.inputs = inputs.filter((a) => a !== this.target);
    else this.inputs = this.attrs.filter((a) => a !== this.target && !exclude.includes(a));
    if (!this.values) this.updateValues();
    if (this.gotValuesFlag) this.examples.forEach((e) => this.checkExample(e));
  }

  /** Add an example, checking its values first. */
  addExample(example) {
    this.checkExample(example);
    this.examples.push(example);
  }

  /** Throw if the example has a value not among the known values of its attribute. */
  checkExample(example) {
    if (!this.values) return;
    for (const a of this.attrs) {
      if (!this.values[a].includes(example[a])) {
        throw new Error(`Bad value ${example[a]} for attribute ${this.attrNames[a]} in ${example}`);
      }
    }
  }

  /** The index of an attribute given by index, by negative index or by name. */
  attrNum(attr) {
    if (typeof attr === 'string') return this.attrNames.indexOf(attr);
    return attr < 0 ? this.attrs.length + attr : attr;
  }

  /** Recompute the distinct values of each attribute, in order of appearance. */
  updateValues() {
    this.values = this.attrs.map((_, i) => [...new Set(this.examples.map((e) => e[i]))]);
  }

  /** A copy of the example with the non-input attributes replaced by null. */
  sanitize(example) {
    return example.map((v, i) => (this.inputs.includes(i) ? v : null));
  }

  /** Replace the class names of the target by their index in classes (sorted values by default). */
  classesToNumbers(classes) {
    classes = classes ?? [...this.values[this.target]].sort();
    for (const e of this.examples) e[this.target] = classes.indexOf(e[this.target]);
    this.updateValues();
  }

  /** Remove the examples that contain the given value. */
  removeExamples(value = '') {
    this.examples = this.examples.filter((e) => !e.includes(value));
    this.updateValues();
  }

  /** Map each class to the list of the input vectors of its examples. */
  splitValuesByClasses() {
    const buckets = new Map();
    for (const e of this.examples) {
      const c = e[this.target];
      if (!buckets.has(c)) buckets.set(c, []);
      buckets.get(c).push(this.inputs.map((i) => e[i]));
    }
    return buckets;
  }

  /** The mean and the sample standard deviation of every input, per class, indexed by attribute. */
  findMeansAndDeviations() {
    const means = {}, deviations = {};
    for (const [c, items] of this.splitValuesByClasses()) {
      means[c] = {}; deviations[c] = {};
      this.inputs.forEach((attr, k) => {
        const column = items.map((item) => item[k]);
        means[c][attr] = mean(column);
        deviations[c][attr] = stdev(column);
      });
    }
    return { means, deviations };
  }

  toString() {
    return `<DataSet(${this.name}): ${this.examples.length} examples, ${this.attrs.length} attributes>`;
  }
}

/** [Section 19.2.1] The restaurant waiting examples of the book, from aima-data/restaurant.csv. */
export function RestaurantDataSet(examples) {
  return new DataSet({
    name: 'restaurant', target: 'Wait', examples,
    attrNames: 'Alternate Bar Fri/Sat Hungry Patrons Price Raining Reservation Type WaitEstimate Wait',
  });
}

/** The iris data set of aima-data, with named attributes. */
export function irisDataSet() {
  return new DataSet({ name: 'iris', target: 'class', attrNames: 'sepal-len sepal-width petal-len petal-width class' });
}

/** The fraction of the examples that the hypothesis does not predict correctly. */
export function errRatio(h, dataset, examples) {
  const predict = asPredict(h);
  examples = examples ?? dataset.examples;
  if (examples.length === 0) return 0;
  let right = 0;
  for (const e of examples) if (predict(dataset.sanitize(e)) === e[dataset.target]) right++;
  return 1 - right / examples.length;
}

/** The fraction of the [input, output] tests that the hypothesis gets right. */
export function gradeLearner(h, tests) {
  const predict = asPredict(h);
  return mean(tests.map(([x, y]) => (predict(x) === y ? 1 : 0)));
}

/** Split the examples into [train, validation]: the slice [start, end) or the last testSplit fraction. */
export function trainTestSplit(dataset, start, end, testSplit) {
  const examples = dataset.examples;
  if (testSplit === undefined) {
    return [[...examples.slice(0, start), ...examples.slice(end)], examples.slice(start, end)];
  }
  const trainSize = examples.length - Math.floor(examples.length * testSplit);
  return [examples.slice(0, trainSize), examples.slice(trainSize)];
}

/**
 * k-fold cross-validation (section 19.4.1): return the mean [training error, validation
 * error] of learner(dataset, size) over the k folds, averaged over trials shuffles.
 */
export function crossValidation(learner, dataset, size, k = 10, trials = 1, rng = Math.random) {
  k = k || dataset.examples.length;
  if (trials > 1) {
    let errT = 0, errV = 0;
    for (let t = 0; t < trials; t++) {
      const [a, b] = crossValidation(learner, dataset, size, k, 1, rng);
      errT += a; errV += b;
    }
    return [errT / trials, errV / trials];
  }
  let foldErrT = 0, foldErrV = 0;
  const examples = dataset.examples;
  const n = examples.length;
  shuffle(examples, rng);
  for (let fold = 0; fold < k; fold++) {
    const [train, val] = trainTestSplit(dataset, fold * Math.floor(n / k), (fold + 1) * Math.floor(n / k));
    dataset.examples = train;
    const h = size === undefined || size === null ? learner(dataset) : learner(dataset, size);
    foldErrT += errRatio(h, dataset, train);
    foldErrV += errRatio(h, dataset, val);
    dataset.examples = examples;
  }
  return [foldErrT / k, foldErrV / k];
}

/** Leave-one-out cross-validation. */
export function leaveOneOut(learner, dataset, size, rng = Math.random) {
  return crossValidation(learner, dataset, size, dataset.examples.length, 1, rng);
}

/**
 * [Figure 19.8] Model selection by cross-validation: grow the size until the training
 * error converges, then return learner(dataset, bestSize) for the size of least
 * validation error.
 */
export function crossValidationWrapper(learner, dataset, k = 10, trials = 1, rng = Math.random) {
  const errT = [], errV = [];
  for (let size = 1; ; size++) {
    const [t, v] = crossValidation(learner, dataset, size, k, trials, rng);
    errT.push(t); errV.push(v);
    if (errT.length > 1 && Math.abs(errT[errT.length - 1] - errT[errT.length - 2]) <= 1e-6 * Math.abs(errT[errT.length - 2]) + 1e-8) {
      let best = 0;
      for (let i = 1; i < errV.length; i++) if (errV[i] < errV[best]) best = i;
      return learner(dataset, best + 1);
    }
  }
}

/**
 * Learning curve (section 19.4): a list of [training-set size, mean accuracy] pairs,
 * the learner being trained on that many random examples and scored on the others.
 */
export function learningCurve(learner, dataset, trials = 10, sizes, rng = Math.random) {
  if (!sizes) {
    sizes = [];
    for (let s = 2; s < dataset.examples.length - trials; s += 2) sizes.push(s);
  }
  const score = (size) => {
    const examples = dataset.examples;
    const shuffled = shuffle([...examples], rng);
    dataset.examples = shuffled.slice(0, size);
    const h = learner(dataset);
    dataset.examples = examples;
    return 1 - errRatio(h, dataset, shuffled.slice(size));
  };
  return sizes.map((size) => [size, mean(Array.from({ length: trials }, () => score(size)))]);
}

// ______________________________________________________________________________
// Decision trees and decision lists

/** A baseline learner: always predict the most popular target value of the training data. */
export function PluralityLearner(dataset) {
  const mostPopular = mode(dataset.examples.map((e) => e[dataset.target]));
  return () => mostPopular;
}

/** A fork of a decision tree: the attribute it tests and one branch per value. */
export class DecisionFork {
  constructor(attr, attrName, defaultChild, branches = new Map()) {
    this.attr = attr;
    this.attrName = attrName ?? attr;
    this.defaultChild = defaultChild;
    this.branches = branches;
  }

  /** Classify the example by following the branch of its value (the default one if unknown). */
  predict(example) {
    const v = example[this.attr];
    return this.branches.has(v) ? this.branches.get(v).predict(example) : this.defaultChild.predict(example);
  }

  /** Add the subtree followed when the attribute has value val. */
  add(val, subtree) { this.branches.set(val, subtree); }
}

/** A leaf of a decision tree, holding a result. */
export class DecisionLeaf {
  constructor(result) { this.result = result; }
  predict() { return this.result; }
}

/** The entropy, in bits, of the distribution proportional to the counts in values. */
export function informationContent(values) {
  const nonzero = values.filter((v) => v !== 0);
  if (nonzero.length === 0) return 0;
  return normalize(nonzero).reduce((s, p) => s - p * Math.log2(p), 0);
}

/**
 * [Figure 19.5] Decision-tree learning: split the examples on the attribute of highest
 * information gain until each branch is pure, falling back to the plurality value.
 * Returns the tree (a DecisionFork or a DecisionLeaf, both with a predict method).
 */
export function DecisionTreeLearner(dataset) {
  const { target, values } = dataset;
  const count = (attr, val, examples) => examples.filter((e) => e[attr] === val).length;
  const pluralityValue = (examples) =>
    new DecisionLeaf(argmax(values[target], (v) => count(target, v, examples)));
  const allSameClass = (examples) => examples.every((e) => e[target] === examples[0][target]);
  const splitBy = (attr, examples) => values[attr].map((v) => [v, examples.filter((e) => e[attr] === v)]);
  const I = (examples) => informationContent(values[target].map((v) => count(target, v, examples)));
  const informationGain = (attr, examples) => {
    const n = examples.length;
    const remainder = splitBy(attr, examples).reduce((s, [, ex]) => s + (ex.length / n) * I(ex), 0);
    return I(examples) - remainder;
  };

  function decisionTreeLearning(examples, attrs, parentExamples = []) {
    if (examples.length === 0) return pluralityValue(parentExamples);
    if (allSameClass(examples)) return new DecisionLeaf(examples[0][target]);
    if (attrs.length === 0) return pluralityValue(examples);
    const A = argmax(attrs, (a) => informationGain(a, examples));
    const tree = new DecisionFork(A, dataset.attrNames[A], pluralityValue(examples));
    for (const [v, exs] of splitBy(A, examples)) {
      tree.add(v, decisionTreeLearning(exs, attrs.filter((a) => a !== A), examples));
    }
    return tree;
  }

  return decisionTreeLearning(dataset.examples, dataset.inputs);
}

/**
 * [Figure 19.11] Decision-list learning: repeatedly find the smallest conjunctive test that
 * selects a non-empty set of the remaining examples all with one outcome. The predictor
 * returned has the list in its decisionList property; as in the figure, the result is
 * failure (null) when no test of at most maxTestSize literals selects such a set.
 */
export function DecisionListLearner(dataset, maxTestSize) {
  const attrs = dataset.inputs, target = dataset.target;
  const maxSize = maxTestSize || attrs.length;
  const passes = (example, test) => test.every(([attr, val]) => example[attr] === val);

  function findExamples(examples) {
    const seen = new Map();
    for (const e of examples) for (const attr of attrs) seen.set(`${attr}\u0000${e[attr]}`, [attr, e[attr]]);
    const literals = [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, l]) => l);
    for (let size = 1; size <= maxSize; size++) {
      for (const test of combinations(literals, size)) {
        if (new Set(test.map(([attr]) => attr)).size !== size) continue;
        const matched = examples.filter((e) => passes(e, test));
        if (matched.length && matched.every((e) => e[target] === matched[0][target])) {
          return [test, matched[0][target], matched];
        }
      }
    }
    return [null, null, null];
  }

  function decisionListLearning(examples) {
    if (examples.length === 0) return [[[], null]];
    const [test, outcome, matched] = findExamples(examples);
    if (test === null) return null;
    const rest = decisionListLearning(examples.filter((e) => !matched.includes(e)));
    return rest && [[test, outcome], ...rest];
  }

  const decisionList = decisionListLearning([...dataset.examples]);
  if (decisionList === null) return null;
  const predict = (example) => {
    for (const [test, outcome] of predict.decisionList) if (passes(example, test)) return outcome;
  };
  predict.decisionList = decisionList;
  return predict;
}

// ______________________________________________________________________________
// k-nearest neighbors, linear models and neural networks

/** [Section 19.7.1] k-nearest neighbors: the k closest examples (by dataset.distance) vote. */
export function NearestNeighborLearner(dataset, k = 1) {
  return (example) => {
    const best = dataset.examples.map((e, i) => [dataset.distance(e, example), i, e])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, k);
    return mode(best.map(([, , e]) => e[dataset.target]));
  };
}

/** [Section 19.6.1] Linear regression by batch gradient descent on the squared error. */
export function LinearLearner(dataset, learningRate = 0.01, epochs = 100, rng = Math.random) {
  const idxI = dataset.inputs, idxT = dataset.target, examples = dataset.examples;
  const xs = examples.map((e) => [1, ...idxI.map((i) => e[i])]);
  const w = randomWeights(-0.5, 0.5, idxI.length + 1, rng);
  for (let epoch = 0; epoch < epochs; epoch++) {
    const err = examples.map((e, n) => e[idxT] - dotProduct(w, xs[n]));
    for (let i = 0; i < w.length; i++) {
      w[i] += learningRate * err.reduce((s, r, n) => s + r * xs[n][i], 0) / examples.length;
    }
  }
  const predict = (example) => dotProduct(w, [1, ...idxI.map((i) => example[i])]);
  predict.weights = w;
  return predict;
}

/** [Section 19.6.5] Logistic regression by batch gradient descent on the squared error. */
export function LogisticLinearLearner(dataset, learningRate = 0.01, epochs = 100, rng = Math.random) {
  const idxI = dataset.inputs, idxT = dataset.target, examples = dataset.examples;
  const xs = examples.map((e) => [1, ...idxI.map((i) => e[i])]);
  const w = randomWeights(-0.5, 0.5, idxI.length + 1, rng);
  for (let epoch = 0; epoch < epochs; epoch++) {
    const ys = xs.map((x) => sigmoid(dotProduct(w, x)));
    const buffer = examples.map((e, n) => (e[idxT] - ys[n]) * sigmoidDerivative(ys[n]));
    for (let i = 0; i < w.length; i++) {
      w[i] += learningRate * buffer.reduce((s, r, n) => s + r * xs[n][i], 0) / examples.length;
    }
  }
  const predict = (example) => sigmoid(dotProduct(w, [1, ...idxI.map((i) => example[i])]));
  predict.weights = w;
  return predict;
}

/** A unit of a multilayer network: its incoming units and their weights. */
export class NNUnit {
  constructor(activation = sigmoid, weights = [], inputs = []) {
    this.weights = weights;
    this.inputs = inputs;
    this.value = null;
    this.activation = activation;
  }
}

/** A fully connected network with the given layer sizes, as a list of layers of NNUnit. */
export function network(inputUnits, hiddenLayerSizes, outputUnits, activation = sigmoid) {
  const sizes = [inputUnits, ...hiddenLayerSizes, outputUnits];
  const net = sizes.map((size) => Array.from({ length: size }, () => new NNUnit(activation)));
  for (let i = 1; i < net.length; i++) {
    for (const n of net[i]) for (const k of net[i - 1]) { n.inputs.push(k); n.weights.push(0); }
  }
  return net;
}

function forwardPass(net, x) {
  net[0].forEach((n, i) => { n.value = x[i]; });
  for (const layer of net.slice(1)) {
    for (const node of layer) {
      node.value = node.activation(dotProduct(node.inputs.map((n) => n.value), node.weights));
    }
  }
  return net[net.length - 1].map((n) => n.value);
}

/** The index of the unit of largest value. */
export function findMaxNode(nodes) {
  return nodes.indexOf(argmax(nodes, (n) => n.value));
}

/**
 * [Figure 18.24 of the 3rd edition] Back-propagation learning of the
 * weights of a sigmoid network, one example at a time. The target is one-hot encoded
 * over the output units when there are more than one. Returns the trained network.
 */
export function BackPropagationLearner(dataset, net, learningRate, epochs, rng = Math.random) {
  for (const layer of net) for (const node of layer) node.weights = randomWeights(-0.5, 0.5, node.weights.length, rng);
  const examples = dataset.examples, oNodes = net[net.length - 1], oUnits = oNodes.length, nLayers = net.length;
  const inputs = examples.map((e) => dataset.inputs.map((i) => e[i]));
  const targets = examples.map((e) => {
    if (oUnits === 1) return [e[dataset.target]];
    const t = new Array(oUnits).fill(0);
    t[e[dataset.target]] = 1;
    return t;
  });
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let e = 0; e < examples.length; e++) {
      forwardPass(net, inputs[e]);
      const delta = new Array(nLayers);
      delta[nLayers - 1] = oNodes.map((n, i) => sigmoidDerivative(n.value) * (targets[e][i] - n.value));
      for (let i = nLayers - 2; i > 0; i--) {
        const layer = net[i], next = net[i + 1];
        delta[i] = layer.map((node, j) =>
          sigmoidDerivative(node.value) * next.reduce((s, n, k) => s + n.weights[j] * delta[i + 1][k], 0));
      }
      for (let i = 1; i < nLayers; i++) {
        const inc = net[i - 1].map((n) => n.value);
        net[i].forEach((node, j) => {
          node.weights = node.weights.map((w, k) => w + learningRate * delta[i][j] * inc[k]);
        });
      }
    }
  }
  return net;
}

/** A sigmoid network with the given hidden layers, trained by back-propagation; predicts the class index. */
export function NeuralNetLearner(dataset, hiddenLayerSizes = [3], learningRate = 0.01, epochs = 100, rng = Math.random) {
  const net = network(dataset.inputs.length, hiddenLayerSizes, dataset.values[dataset.target].length);
  BackPropagationLearner(dataset, net, learningRate, epochs, rng);
  return (example) => {
    forwardPass(net, dataset.inputs.map((i) => example[i]));
    return findMaxNode(net[net.length - 1]);
  };
}

/** [Section 19.6.4] A single layer of sigmoid units (no hidden layer) trained by gradient descent. */
export function PerceptronLearner(dataset, learningRate = 0.01, epochs = 100, rng = Math.random) {
  const net = network(dataset.inputs.length, [], dataset.values[dataset.target].length);
  BackPropagationLearner(dataset, net, learningRate, epochs, rng);
  return (example) => {
    forwardPass(net, dataset.inputs.map((i) => example[i]));
    return findMaxNode(net[1]);
  };
}

// ______________________________________________________________________________
// Support vector machines

/** The linear kernel matrix between the rows of X and of Y (X by default). */
export function linearKernel(X, Y = X) {
  return X.map((x) => Y.map((y) => dotProduct(x, y)));
}

/** The polynomial kernel (1 + x.y)^degree. */
export function polynomialKernel(X, Y = X, degree = 2) {
  return X.map((x) => Y.map((y) => (1 + dotProduct(x, y)) ** degree));
}

/** The radial-basis kernel exp(-gamma |x - y|^2), gamma being 1 / (number of features) by default. */
export function rbfKernel(X, Y = X, gamma) {
  gamma = gamma ?? 1 / X[0].length;
  return X.map((x) => Y.map((y) => Math.exp(-gamma * euclideanDistance(x, y) ** 2)));
}

/**
 * Solve min 1/2 a'Qa + p'a subject to y'a = 0 and 0 <= a <= C, with y in {-1, +1}, by
 * sequential minimal optimization on the maximal violating pair (as LIBSVM does).
 */
export function smo(Q, p, y, C, tol = 1e-10, maxIter = 1000000) {
  const n = p.length, a = new Array(n).fill(0), G = [...p];
  for (let iter = 0; iter < maxIter; iter++) {
    let gmax = -Infinity, gmax2 = -Infinity, i = -1, j = -1;
    for (let t = 0; t < n; t++) {
      if (y[t] === 1) {
        if (a[t] < C && -G[t] >= gmax) { gmax = -G[t]; i = t; }
        if (a[t] > 0 && G[t] >= gmax2) { gmax2 = G[t]; j = t; }
      } else {
        if (a[t] > 0 && G[t] >= gmax) { gmax = G[t]; i = t; }
        if (a[t] < C && -G[t] >= gmax2) { gmax2 = -G[t]; j = t; }
      }
    }
    if (i < 0 || j < 0 || gmax + gmax2 < tol) break;
    const oldI = a[i], oldJ = a[j];
    if (y[i] !== y[j]) {
      let quad = Q[i][i] + Q[j][j] + 2 * Q[i][j];
      if (quad <= 0) quad = 1e-12;
      const delta = (-G[i] - G[j]) / quad, diff = a[i] - a[j];
      a[i] += delta; a[j] += delta;
      if (diff > 0) { if (a[j] < 0) { a[j] = 0; a[i] = diff; } } else if (a[i] < 0) { a[i] = 0; a[j] = -diff; }
      if (diff > 0) { if (a[i] > C) { a[i] = C; a[j] = C - diff; } } else if (a[j] > C) { a[j] = C; a[i] = C + diff; }
    } else {
      let quad = Q[i][i] + Q[j][j] - 2 * Q[i][j];
      if (quad <= 0) quad = 1e-12;
      const delta = (G[i] - G[j]) / quad, sum = a[i] + a[j];
      a[i] -= delta; a[j] += delta;
      if (sum > C) { if (a[i] > C) { a[i] = C; a[j] = sum - C; } } else if (a[j] < 0) { a[j] = 0; a[i] = sum; }
      if (sum > C) { if (a[j] > C) { a[j] = C; a[i] = sum - C; } } else if (a[i] < 0) { a[i] = 0; a[j] = sum; }
    }
    const dI = a[i] - oldI, dJ = a[j] - oldJ;
    for (let t = 0; t < n; t++) G[t] += Q[i][t] * dI + Q[j][t] * dJ;
  }
  return a;
}

/**
 * Support vector classifier (section 19.7.5) trained in dual form with a soft margin C;
 * labels are -1 and +1. fit(X, y) returns this; predict(X) returns the signs.
 */
export class SVC {
  constructor(kernel = linearKernel, C = 1.0) {
    this.kernel = kernel;
    this.C = C;
    this.w = null;
    this.b = 0;
  }

  fit(X, y) {
    const m = y.length, K = this.kernel(X);
    const Q = K.map((row, i) => row.map((k, j) => y[i] * y[j] * k));
    const alphas = smo(Q, new Array(m).fill(-1), y, this.C);
    const sv = alphas.map((a, i) => i).filter((i) => alphas[i] > 1e-5);
    this.svIdx = sv;
    this.sv = sv.map((i) => X[i]);
    this.svY = sv.map((i) => y[i]);
    this.alphas = sv.map((i) => alphas[i]);
    if (this.kernel === linearKernel) {
      this.w = X[0].map((_, f) => sv.reduce((s, i) => s + alphas[i] * y[i] * X[i][f], 0));
    }
    this.b = 0;
    for (const n of sv) this.b += y[n] - sv.reduce((s, i) => s + alphas[i] * y[i] * K[n][i], 0);
    this.b /= sv.length;
    return this;
  }

  /** The signed distance score of each row of X. */
  predictScore(X) {
    if (this.w) return X.map((x) => dotProduct(x, this.w) + this.b);
    const K = this.kernel(this.sv, X);
    return X.map((_, c) => this.alphas.reduce((s, a, i) => s + a * this.svY[i] * K[i][c], 0) + this.b);
  }

  predict(X) { return this.predictScore(X).map(Math.sign); }
}

/**
 * Support vector regression with the epsilon-insensitive loss, trained in dual form.
 * fit(X, y) returns this; predict(X) returns the predicted values.
 */
export class SVR {
  constructor(kernel = linearKernel, C = 1.0, epsilon = 0.1) {
    this.kernel = kernel;
    this.C = C;
    this.epsilon = epsilon;
    this.w = null;
    this.b = 0;
  }

  fit(X, y) {
    const m = y.length, K = this.kernel(X);
    // variables (alpha+, alpha-) with signs (+1, -1): Q = [[K, -K], [-K, K]]
    const sign = (i) => (i < m ? 1 : -1);
    const Q = Array.from({ length: 2 * m }, (_, i) =>
      Array.from({ length: 2 * m }, (_, j) => sign(i) * sign(j) * K[i % m][j % m]));
    const p = [...y.map((v) => this.epsilon - v), ...y.map((v) => this.epsilon + v)];
    const alphas = smo(Q, p, [...new Array(m).fill(1), ...new Array(m).fill(-1)], this.C);
    const ap = alphas.slice(0, m), an = alphas.slice(m);
    const sv = ap.map((_, i) => i).filter((i) => ap[i] > 1e-5 || an[i] > 1e-5);
    this.sv = sv.map((i) => X[i]);
    this.coef = sv.map((i) => ap[i] - an[i]);
    if (this.kernel === linearKernel) {
      this.w = X[0].map((_, f) => sv.reduce((s, i, k) => s + this.coef[k] * X[i][f], 0));
    }
    this.b = 0;
    for (const n of sv) {
      this.b += y[n] - sv.reduce((s, i, k) => s + this.coef[k] * K[n][i], 0);
      this.b -= ap[n] > an[n] ? this.epsilon : -this.epsilon;
    }
    this.b /= sv.length;
    // every example inside the tube (e.g., a single one): no support vector fixes b, which
    // is any value keeping the constant function within epsilon of every y; take the middle
    if (!sv.length) this.b = (Math.max(...y) - this.epsilon + Math.min(...y) + this.epsilon) / 2;
    return this;
  }

  predict(X) {
    if (this.w) return X.map((x) => dotProduct(x, this.w) + this.b);
    if (!this.sv.length) return X.map(() => this.b);
    const K = this.kernel(this.sv, X);
    return X.map((_, c) => this.coef.reduce((s, a, i) => s + a * K[i][c], 0) + this.b);
  }
}

/** A multiclass classifier from a binary one, by one-vs-rest ('ovr') or one-vs-one ('ovo'). */
export class MultiClassLearner {
  constructor(makeClassifier, decisionFunction = 'ovr') {
    this.makeClassifier = makeClassifier;
    this.decisionFunction = decisionFunction;
    this.classifiers = [];
  }

  fit(X, y) {
    this.labels = [...new Set(y)].sort((a, b) => a - b);
    if (this.decisionFunction === 'ovr') {
      for (const label of this.labels) this.classifiers.push(this.makeClassifier().fit(X, y.map((v) => (v === label ? 1 : -1))));
    } else if (this.decisionFunction === 'ovo') {
      for (let i = 0; i < this.labels.length; i++) {
        for (let j = i + 1; j < this.labels.length; j++) {
          const idx = y.map((v, k) => k).filter((k) => y[k] === this.labels[i] || y[k] === this.labels[j]);
          this.classifiers.push(this.makeClassifier().fit(idx.map((k) => X[k]),
            idx.map((k) => (y[k] === this.labels[j] ? 1 : -1))));
        }
      }
    } else throw new Error("The decision function must be either 'ovr' or 'ovo'");
    return this;
  }

  predict(X) {
    const n = this.labels.length;
    if (this.decisionFunction === 'ovr') {
      const scores = this.classifiers.map((c) => c.predictScore(X));
      return X.map((_, r) => this.labels[argmax([...Array(n).keys()], (i) => scores[i][r])]);
    }
    const votes = X.map(() => new Array(n).fill(0));
    let id = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        this.classifiers[id++].predict(X).forEach((s, r) => { if (s < 0) votes[r][i]++; else if (s > 0) votes[r][j]++; });
      }
    }
    return votes.map((v) => this.labels[argmax([...Array(n).keys()], (i) => v[i])]);
  }
}

// ______________________________________________________________________________
// Ensembles

/** [Section 19.8] Ensemble learning: train every learner and let their predictions vote. */
export function EnsembleLearner(learners) {
  return (dataset) => {
    const predictors = learners.map((learner) => asPredict(learner(dataset)));
    return (example) => mode(predictors.map((p) => p(example)));
  };
}

/** The value with the greatest total weight. */
export function weightedMode(values, weights) {
  const totals = new Map();
  [...values].forEach((v, i) => totals.set(v, (totals.get(v) ?? 0) + weights[i]));
  return argmax([...totals.keys()], (v) => totals.get(v));
}

/** [Section 19.8.6] A predictor that takes the vote of the predictors, weighted by weights. */
export function weightedMajority(predictors, weights) {
  const ps = predictors.map(asPredict);
  return (example) => weightedMode(ps.map((p) => p(example)), weights);
}

/**
 * [Figure 19.25] AdaBoost: train K hypotheses with the weighted learner L, lowering the
 * weight of the examples each one gets right, and return their weighted majority.
 */
export function adaBoost(dataset, L, K) {
  const { examples, target } = dataset, n = examples.length, eps = 1 / (2 * n);
  let w = new Array(n).fill(1 / n);
  const h = [], z = [];
  for (let k = 0; k < K; k++) {
    const hk = asPredict(L(dataset, w));
    h.push(hk);
    let error = 0;
    examples.forEach((e, j) => { if (e[target] !== hk(e)) error += w[j]; });
    error = Math.min(Math.max(error, eps), 1 - eps);
    examples.forEach((e, j) => { if (e[target] === hk(e)) w[j] *= error / (1 - error); });
    w = normalize(w);
    z.push(Math.log((1 - error) / error));
  }
  return weightedMajority(h, z);
}

/** n selections from seq, each element in proportion to its weight, the fractions filled at random. */
export function weightedReplicate(seq, weights, n, rng = Math.random) {
  weights = normalize(weights);
  const wholes = weights.map((w) => Math.floor(w * n));
  const fractions = weights.map((w) => (w * n) % 1);
  const out = [];
  [...seq].forEach((x, i) => { for (let k = 0; k < wholes[i]; k++) out.push(x); });
  const rest = n - wholes.reduce((s, x) => s + x, 0);
  return rest > 0 ? out.concat(weightedSampleWithReplacement(rest, [...seq], fractions, rng)) : out;
}

/** A copy of the data set whose examples are replicated in proportion to the weights. */
export function replicatedDataset(dataset, weights, n, rng = Math.random) {
  const result = Object.assign(Object.create(Object.getPrototypeOf(dataset)), dataset);
  result.examples = weightedReplicate(dataset.examples, weights, n || dataset.examples.length, rng);
  return result;
}

/** Turn a learner of unweighted data sets into one that also takes a weight per example. */
export function WeightedLearner(unweightedLearner, rng = Math.random) {
  return (dataset, weights) => unweightedLearner(replicatedDataset(dataset, weights, undefined, rng));
}

/** [Section 19.8.2] Random forest: n decision trees, each on a bagged sample of examples and attributes. */
export function RandomForest(dataset, n = 5, rng = Math.random) {
  const predictors = Array.from({ length: n }, () => {
    const examples = weightedSampleWithReplacement(dataset.examples.length, dataset.examples,
      new Array(dataset.examples.length).fill(1), rng);
    let inputs = dataset.inputs.filter(() => rng() < 0.7);
    if (inputs.length === 0) inputs = dataset.inputs;
    return DecisionTreeLearner(new DataSet({ examples, attrs: dataset.attrs, attrNames: dataset.attrNames,
      target: dataset.target, inputs, values: dataset.values }));
  });
  return (example) => mode(predictors.map((p) => p.predict(example)));
}

// ______________________________________________________________________________
// Knowledge in learning: attribute-based hypotheses are lists of disjuncts, each a
// map {attribute: value}, where a value '!v' means "not v"; examples carry a GOAL.

function disjunctionValue(e, d) {
  for (const [k, v] of Object.entries(d)) {
    if (v[0] === '!') { if (e[k] === v.slice(1)) return false; } else if (e[k] !== v) return false;
  }
  return true;
}

/** The value that hypothesis h (a list of disjuncts) predicts for example e. */
export function guessValue(e, h) { return h.some((d) => disjunctionValue(e, d)); }

/** Is hypothesis h consistent with the GOAL of example e? */
export function isConsistent(e, h) { return e.GOAL === guessValue(e, h); }

function falsePositive(e, h) { return guessValue(e, h) && !e.GOAL; }
function falseNegative(e, h) { return e.GOAL && !guessValue(e, h); }
const checkAllConsistency = (examples, h) => examples.every((e) => isConsistent(e, h));
const checkNegativeConsistency = (examples, d) => examples.every((e) => e.GOAL || isConsistent(e, [d]));

function specializations(examplesSoFar, h, rng) {
  const hypotheses = [];
  h.forEach((disj, i) => {
    for (const e of examplesSoFar) {
      for (const [k, v] of Object.entries(e)) {
        if (k in disj || k === 'GOAL') continue;
        const h3 = [...h];
        h3[i] = { ...h[i], [k]: '!' + v };
        if (checkAllConsistency(examplesSoFar, h3)) hypotheses.push(h3);
      }
    }
  });
  return shuffle(hypotheses, rng);
}

function addOr(examplesSoFar, h) {
  const e = examplesSoFar[examplesSoFar.length - 1];
  const attrs = Object.keys(e).filter((k) => k !== 'GOAL');
  const ors = [];
  for (const c of powerSet(attrs)) {
    const d = Object.fromEntries(c.map((k) => [k, e[k]]));
    if (checkNegativeConsistency(examplesSoFar, d)) ors.push([...h, d]);
  }
  return ors;
}

function generalizations(examplesSoFar, h, rng) {
  let hypotheses = [];
  // delete disjuncts
  for (const disjs of powerSet([...h.keys()])) {
    const h2 = h.filter((_, i) => !disjs.includes(i));
    if (checkAllConsistency(examplesSoFar, h2)) hypotheses.push(h2);
  }
  // delete conjuncts inside a disjunct
  h.forEach((disj, i) => {
    for (const attrs of powerSet(Object.keys(disj))) {
      const d = Object.fromEntries(Object.entries(disj).filter(([k]) => !attrs.includes(k)));
      if (checkAllConsistency(examplesSoFar, [d])) {
        const h3 = [...h];
        h3[i] = d;
        hypotheses.push(h3);
      }
    }
  });
  hypotheses = hypotheses.concat(addOr(examplesSoFar, h));
  return shuffle(hypotheses, rng);
}

/**
 * [Figure 19.2 of the 3rd edition] Current-best-hypothesis learning: keep one hypothesis consistent with the
 * examples seen so far, specializing it on false positives and generalizing it on false
 * negatives, backtracking when no choice works. Returns the hypothesis or 'FAIL'.
 */
export function currentBestLearning(examples, h, examplesSoFar = [], rng = Math.random) {
  if (examples.length === 0) return h;
  const e = examples[0], seen = [...examplesSoFar, e];
  if (isConsistent(e, h)) return currentBestLearning(examples.slice(1), h, seen, rng);
  const candidates = falsePositive(e, h) ? specializations(seen, h, rng)
    : falseNegative(e, h) ? generalizations(seen, h, rng) : [];
  for (const h2 of candidates) {
    const h3 = currentBestLearning(examples.slice(1), h2, seen, rng);
    if (h3 !== 'FAIL') return h3;
  }
  return 'FAIL';
}

function valuesTable(examples) {
  const values = {};
  for (const e of examples) {
    for (const [k, v] of Object.entries(e)) {
      if (k === 'GOAL') continue;
      const val = (e.GOAL ? '' : '!') + v;
      values[k] = values[k] ?? [];
      if (!values[k].includes(val)) values[k].push(val);
    }
  }
  return values;
}

function buildAttrCombinations(s, values) {
  if (s.length === 1) return values[s[0]].map((v) => [{ [s[0]]: v }]);
  const h = [];
  s.forEach((a, i) => {
    const rest = buildAttrCombinations(s.slice(i + 1), values);
    for (const v of values[a]) for (const r of rest) h.push([Object.assign({ [a]: v }, ...r)]);
  });
  return h;
}

/** Every hypothesis over the attribute values of the examples (as aima-python builds them). */
export function allHypotheses(examples) {
  const values = valuesTable(examples);
  let hypotheses = [];
  for (const s of powerSet(Object.keys(values))) hypotheses = hypotheses.concat(buildAttrCombinations(s, values));
  const combos = powerSet([...hypotheses.keys()]).map((idx) => idx.flatMap((i) => hypotheses[i]));
  return hypotheses.concat(combos);
}

/** The hypotheses of the version space V that remain consistent with the example e. */
export function versionSpaceUpdate(V, e) { return V.filter((h) => isConsistent(e, h)); }

/** [Figure 19.3 of the 3rd edition] Version-space learning: filter all hypotheses through each example in turn. */
export function versionSpaceLearning(examples) {
  let V = allHypotheses(examples);
  for (const e of examples) if (V.length) V = versionSpaceUpdate(V, e);
  return V;
}

/** Do the attributes A determine the GOAL of every example of E consistently? */
export function consistentDet(A, E) {
  const H = new Map();
  for (const e of E) {
    const key = JSON.stringify(A.map((a) => e[a]));
    if (H.has(key) && H.get(key) !== e.GOAL) return false;
    H.set(key, e.GOAL);
  }
  return true;
}

/** [Figure 19.8 of the 3rd edition] A smallest subset of the attributes A that is a consistent determination for E. */
export function minimalConsistentDet(E, A) {
  A = [...A];
  for (let i = 0; i <= A.length; i++) {
    for (const Ai of (i === 0 ? [[]] : combinations(A, i))) if (consistentDet(Ai, E)) return new Set(Ai);
  }
  return null;
}

// FOIL works on first-order literals {op, args}: an argument starting with a lowercase
// letter is a variable, any other is a constant; examples are substitutions {var: const}.

const isVariable = (t) => typeof t === 'string' && /^[a-z]/.test(t);

/** Parse an atom such as 'Mother(Anne, Peter)' into a literal {op, args}. */
export function literal(text) {
  const m = /^\s*(\w+)\s*(?:\((.*)\))?\s*$/.exec(text);
  return { op: m[1], args: m[2] ? m[2].split(',').map((s) => s.trim()) : [] };
}

/** The textual form of a literal. */
export function literalToString(l) { return `${l.op}(${l.args.join(', ')})`; }

function substLiteral(s, l) { return { op: l.op, args: l.args.map((a) => (isVariable(a) && a in s ? s[a] : a)) }; }

let freshCounter = 0;

/**
 * [Figure 19.12 of the 3rd edition] The FOIL learner of first-order Horn clauses, on a knowledge base of
 * ground facts. foil([positives, negatives], target) returns a list of clauses
 * [head, [body literals]] covering the positives and none of the negatives.
 */
export class FOILContainer {
  constructor(clauses = []) {
    this.clauses = [];
    this.constSyms = new Set();
    this.predSyms = new Map();
    for (const c of clauses) this.tell(c);
  }

  /** Add a ground fact (a literal or its textual form). */
  tell(sentence) {
    const l = typeof sentence === 'string' ? literal(sentence) : sentence;
    if (l.args.some(isVariable)) throw new Error(`Not a ground fact: ${literalToString(l)}`);
    this.clauses.push(l);
    l.args.forEach((a) => this.constSyms.add(a));
    this.predSyms.set(`${l.op}/${l.args.length}`, [l.op, l.args.length]);
  }

  /** Every substitution of the variables of the literal that makes it a fact of the knowledge base. */
  *askGenerator(query) {
    for (const fact of this.clauses) {
      if (fact.op !== query.op || fact.args.length !== query.args.length) continue;
      const s = {};
      let ok = true;
      query.args.forEach((a, i) => {
        if (!ok) return;
        if (isVariable(a)) { if (a in s && s[a] !== fact.args[i]) ok = false; else s[a] = fact.args[i]; }
        else if (a !== fact.args[i]) ok = false;
      });
      if (ok) yield s;
    }
  }

  /** Is the literal (or its textual form) entailed by the facts? */
  ask(query) {
    const l = typeof query === 'string' ? literal(query) : query;
    for (const s of this.askGenerator(l)) return s;
    return false;
  }

  /** The extensions of the example that satisfy the literal. */
  *extendExample(example, l) {
    for (const s of this.askGenerator(substLiteral(example, l))) yield { ...s, ...example };
  }

  /** The candidate literals for the clause: every predicate over its variables and new ones, sharing at least one. */
  *newLiterals(clause) {
    const share = new Set([clause[0], ...clause[1]].flatMap((l) => l.args.filter(isVariable)));
    for (const [pred, arity] of this.predSyms.values()) {
      const newVars = Array.from({ length: arity - 1 }, () => `v_${++freshCounter}`);
      const pool = [...share, ...newVars];
      const tuples = arity === 0 ? [[]] : [[]];
      let args = tuples;
      for (let k = 0; k < arity; k++) args = args.flatMap((t) => pool.map((v) => [...t, v]));
      for (const a of args) {
        if (!a.some((v) => share.has(v))) continue;
        const l = { op: pred, args: a };
        if (!clause[1].some((b) => literalToString(b) === literalToString(l))) yield l;
      }
    }
  }

  /** The literal of greatest FOIL gain. */
  chooseLiteral(literals, examples) {
    return argmax([...literals], (l) => this.gain(l, examples));
  }

  /** The FOIL information gain of adding the literal to the clause covering the examples. */
  gain(l, examples) {
    const [pos, neg] = examples;
    const postPos = pos.flatMap((e) => [...this.extendExample(e, l)]);
    const postNeg = neg.flatMap((e) => [...this.extendExample(e, l)]);
    if (pos.length + neg.length === 0 || postPos.length + postNeg.length === 0) return -1;
    const T = pos.filter((e) => postPos.some((d) => Object.keys(e).every((x) => d[x] === e[x]))).length;
    return T * (Math.log2(postPos.length / (postPos.length + postNeg.length) + 1e-12) -
      Math.log2(pos.length / (pos.length + neg.length)));
  }

  /** A clause covering some of the positives and none of the negatives, with the positives it covers. */
  newClause(examples, target) {
    const clause = [target, []];
    let extended = examples;
    while (extended[1].length) {
      const l = this.chooseLiteral(this.newLiterals(clause), extended);
      clause[1].push(l);
      extended = extended.map((exs) => exs.flatMap((e) => [...this.extendExample(e, l)]));
    }
    return [clause, extended[0]];
  }

  /** Tell the facts of the examples covered by the extended examples; return the uncovered ones. */
  updateExamples(target, examples, extended) {
    const uncovered = [];
    for (const e of examples) {
      if (extended.some((d) => Object.keys(e).every((x) => d[x] === e[x]))) this.tell(substLiteral(e, target));
      else uncovered.push(e);
    }
    return uncovered;
  }

  /** Learn the clauses defining the target from [positive, negative] example substitutions. */
  foil(examples, target) {
    target = typeof target === 'string' ? literal(target) : target;
    const clauses = [];
    let [pos] = examples;
    const neg = examples[1];
    while (pos.length) {
      const [clause, extendedPos] = this.newClause([pos, neg], target);
      pos = this.updateExamples(target, pos, extendedPos);
      clauses.push(clause);
    }
    return clauses;
  }
}

// ______________________________________________________________________________
// Learning probabilistic models

/**
 * A probability distribution formed by counting observations (section 20.2): add(o) counts
 * o, get(o) is its estimated probability, sample() draws from it. A default of 1 gives
 * add-one smoothing. Arrays are counted by value.
 */
export class CountingProbDist {
  constructor(observations = [], defaultCount = 0) {
    this.dictionary = new Map();
    this.objects = new Map();
    this.nObs = 0;
    this.default = defaultCount;
    for (const o of observations) this.add(o);
  }

  static key(o) { return Array.isArray(o) ? JSON.stringify(o) : o; }

  /** Count one more observation of o. */
  add(o) {
    this.smoothFor(o);
    const k = CountingProbDist.key(o);
    this.dictionary.set(k, this.dictionary.get(k) + 1);
    this.nObs += 1;
  }

  /** Include o among the possible observations, with the default count if new. */
  smoothFor(o) {
    const k = CountingProbDist.key(o);
    if (!this.dictionary.has(k)) {
      this.dictionary.set(k, this.default);
      this.objects.set(k, o);
      this.nObs += this.default;
    }
  }

  /** The estimated probability of o (0 when nothing has been observed, rather than 0 / 0). */
  get(o) {
    this.smoothFor(o);
    return this.nObs ? this.dictionary.get(CountingProbDist.key(o)) / this.nObs : 0;
  }

  /** The count of o (0 if never seen). */
  count(o) { return this.dictionary.get(CountingProbDist.key(o)) ?? 0; }

  /** The n most frequent observations, as [count, observation] pairs. */
  top(n) {
    return [...this.dictionary.entries()]
      .sort(([ka, a], [kb, b]) => b - a || (String(ka) < String(kb) ? 1 : String(ka) > String(kb) ? -1 : 0))
      .slice(0, n).map(([k, c]) => [c, this.objects.get(k)]);
  }

  /** A random observation drawn from the distribution. */
  sample(rng = Math.random) {
    const keys = [...this.dictionary.keys()];
    return this.objects.get(weightedSampler(keys, keys.map((k) => this.dictionary.get(k)), rng)());
  }
}

/** [Section 20.2.2] A naive Bayes classifier: simple, Gaussian (continuous) or discrete. */
export function NaiveBayesLearner(dataset, continuous = true, simple = false, smoothing = 1) {
  if (simple) return NaiveBayesSimple(dataset);
  return continuous ? NaiveBayesContinuous(dataset) : NaiveBayesDiscrete(dataset, smoothing);
}

/** Naive Bayes over a Map from [className, classProbability] to a CountingProbDist of the features;
 * the probabilities are summed as logarithms, so that a long example does not underflow to 0. */
export function NaiveBayesSimple(distribution) {
  const classes = [...distribution.entries()].map(([[name, p], dist]) => ({ name, p, dist }));
  return (example) => argmax(classes, (c) => [...example].reduce((s, a) => s + Math.log(c.dist.get(a)), Math.log(c.p))).name;
}

/**
 * [Section 20.2.2] Naive Bayes with discrete attributes: count each value of each input given
 * the target value, adding smoothing pseudocounts to every value. The default smoothing = 1
 * is Laplace (add-one) smoothing, which keeps the probability of a value never observed with
 * a class away from 0; smoothing = 0 gives the maximum-likelihood estimates of the book, the
 * observed frequencies (the default of aima-python).
 */
export function NaiveBayesDiscrete(dataset, smoothing = 1) {
  const counter = (values) => {
    const dist = new CountingProbDist([], smoothing);
    for (const v of values) dist.smoothFor(v);
    return dist;
  };
  const targetVals = dataset.values[dataset.target];
  const targetDist = counter(targetVals);
  const attrDists = new Map();
  for (const gv of targetVals) for (const attr of dataset.inputs) attrDists.set(`${gv}\u0000${attr}`, counter(dataset.values[attr]));
  for (const e of dataset.examples) {
    targetDist.add(e[dataset.target]);
    for (const attr of dataset.inputs) attrDists.get(`${e[dataset.target]}\u0000${attr}`).add(e[attr]);
  }
  return (example) => argmax(targetVals, (tv) => dataset.inputs.reduce(
    (p, attr) => p * attrDists.get(`${tv}\u0000${attr}`).get(example[attr]), targetDist.get(tv)));
}

/** Naive Bayes with Gaussian inputs: the mean and deviation of each input given the target value.
 * The densities are summed as logarithms, and a deviation that one example (NaN) or equal values
 * (0) leave undefined is raised to 1e-9, so that the nearest mean still decides. */
export function NaiveBayesContinuous(dataset) {
  const { means, deviations } = dataset.findMeansAndDeviations();
  const targetVals = dataset.values[dataset.target];
  const targetDist = new CountingProbDist(targetVals);
  for (const e of dataset.examples) targetDist.add(e[dataset.target]);
  const logDensity = (mu, sigma, x) => {
    const s = sigma > 1e-9 ? sigma : 1e-9;
    return -0.5 * ((x - mu) / s) ** 2 - Math.log(Math.sqrt(2 * Math.PI) * s);
  };
  return (example) => argmax(targetVals, (tv) => dataset.inputs.reduce(
    (l, attr) => l + logDensity(means[tv][attr], deviations[tv][attr], example[attr]), Math.log(targetDist.get(tv))));
}

function invert(M) {
  const n = M.length, A = M.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  let det = 1;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; det = -det; }
    const piv = A[c][c];
    det *= piv;
    for (let j = 0; j < 2 * n; j++) A[c][j] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j];
    }
  }
  return [A.map((row) => row.slice(n)), det];
}

/**
 * [Section 20.3.1] EM for a mixture of k Gaussians over the points of data: alternate the
 * responsibilities (E-step) and the weighted refit of weights, means and covariances
 * (M-step) until the log likelihood improves by less than epsilon.
 */
export function gaussianMixtureEM(data, k, epsilon = 1e-4, maxIterations = 100, rng = Math.random) {
  const n = data.length, d = data[0].length;
  const mu0 = data[0].map((_, f) => mean(data.map((x) => x[f])));
  const cov0 = Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) =>
    data.reduce((s, x) => s + (x[a] - mu0[a]) * (x[b] - mu0[b]), 0) / (n - 1)));
  let weights = new Array(k).fill(1 / k);
  const picks = shuffle([...data.keys()], rng).slice(0, k);
  let means = picks.map((i) => [...data[i]]);
  let covariances = Array.from({ length: k }, () => cov0.map((r) => [...r]));
  const resp = data.map(() => new Array(k).fill(0));
  let logLikelihood = -Infinity;
  for (let it = 0; it < maxIterations; it++) {
    const inv = covariances.map(invert);
    const lik = data.map((x, j) => {
      let total = 0;
      for (let i = 0; i < k; i++) {
        const [S, det] = inv[i], diff = x.map((v, f) => v - means[i][f]);
        const q = diff.reduce((s, a, r) => s + a * diff.reduce((t, b, c) => t + S[r][c] * b, 0), 0);
        resp[j][i] = weights[i] * Math.exp(-0.5 * q) / Math.sqrt((2 * Math.PI) ** d * det);
        total += resp[j][i];
      }
      for (let i = 0; i < k; i++) resp[j][i] /= total;
      return total;
    });
    const counts = Array.from({ length: k }, (_, i) => resp.reduce((s, r) => s + r[i], 0));
    weights = counts.map((c) => c / n);
    means = counts.map((c, i) => Array.from({ length: d }, (_, f) => resp.reduce((s, r, j) => s + r[i] * data[j][f], 0) / c));
    covariances = counts.map((c, i) => Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) =>
      resp.reduce((s, r, j) => s + r[i] * (data[j][a] - means[i][a]) * (data[j][b] - means[i][b]), 0) / c + (a === b ? 1e-6 : 0))));
    const newLL = lik.reduce((s, l) => s + Math.log(l), 0);
    if (Math.abs(newLL - logLikelihood) < epsilon) break;
    logLikelihood = newLL;
  }
  return { weights, means, covariances, responsibilities: resp };
}

/**
 * [Section 20.3.2] EM for a Bayes net with a hidden variable, a naive Bayes model with a hidden k-valued class over binary
 * feature vectors (the bags of candy): returns the class weights, the matrix of
 * probabilities P(feature f = 1 | class i) and the responsibilities.
 */
export function naiveBayesEM(data, k, epsilon = 1e-4, maxIterations = 100, rng = Math.random) {
  const n = data.length, d = data[0].length;
  let weights = new Array(k).fill(1 / k);
  let theta = Array.from({ length: k }, () => Array.from({ length: d }, () => 0.25 + 0.5 * rng()));
  const resp = data.map(() => new Array(k).fill(0));
  let logLikelihood = -Infinity;
  for (let it = 0; it < maxIterations; it++) {
    const lik = data.map((x, j) => {
      let total = 0;
      for (let i = 0; i < k; i++) {
        resp[j][i] = x.reduce((p, v, f) => p * (v ? theta[i][f] : 1 - theta[i][f]), weights[i]);
        total += resp[j][i];
      }
      for (let i = 0; i < k; i++) resp[j][i] /= total;
      return total;
    });
    const counts = Array.from({ length: k }, (_, i) => resp.reduce((s, r) => s + r[i], 0));
    weights = counts.map((c) => c / n);
    theta = counts.map((c, i) => Array.from({ length: d }, (_, f) =>
      Math.min(Math.max(resp.reduce((s, r, j) => s + r[i] * data[j][f], 0) / c, 1e-9), 1 - 1e-9)));
    const newLL = lik.reduce((s, l) => s + Math.log(l), 0);
    if (Math.abs(newLL - logLikelihood) < epsilon) break;
    logLikelihood = newLL;
  }
  return { weights, probabilities: theta, responsibilities: resp };
}

/** A two-state hidden Markov model with boolean evidence (sensorModel[0] = P(e = true | X)). */
export class HiddenMarkovModel {
  constructor(transitionModel, sensorModel, prior = [0.5, 0.5]) {
    this.transitionModel = transitionModel;
    this.sensorModel = sensorModel;
    this.prior = prior;
  }
}

/** The log likelihood of a boolean observation sequence under the HMM (scaled forward pass). */
export function sequenceLogLikelihood(hmm, observations) {
  if (!observations.length) return 0; // the empty sequence has probability 1
  const A = hmm.transitionModel, n = hmm.prior.length;
  const b = (e) => (e ? hmm.sensorModel[0] : hmm.sensorModel[1]);
  let alpha = hmm.prior.map((p, i) => p * b(observations[0])[i]);
  let ll = 0;
  for (let t = 0; ; t++) {
    const c = alpha.reduce((s, x) => s + x, 0);
    ll += Math.log(c);
    alpha = alpha.map((x) => x / c);
    if (t === observations.length - 1) return ll;
    alpha = Array.from({ length: n }, (_, j) => b(observations[t + 1])[j] * alpha.reduce((s, x, i) => s + x * A[i][j], 0));
  }
}

/**
 * [Section 20.3.3] The Baum-Welch algorithm: EM for the parameters (transition model,
 * sensor model and prior) of an HMM from one sequence of boolean observations.
 */
export function baumWelch(hmm, observations, iterations = 100) {
  let A = hmm.transitionModel.map((r) => [...r]);
  let prior = [...hmm.prior];
  let sensor = hmm.sensorModel.map((r) => [...r]);
  const obs = [...observations], n = prior.length, T = obs.length;
  // without observations there is nothing to re-estimate
  for (let it = 0; it < iterations && T > 0; it++) {
    const B = obs.map((e) => (e ? sensor[0] : sensor[1]));
    const alpha = [], c = [];
    for (let t = 0; t < T; t++) {
      const a = t === 0 ? prior.map((p, i) => p * B[0][i])
        : Array.from({ length: n }, (_, j) => B[t][j] * alpha[t - 1].reduce((s, x, i) => s + x * A[i][j], 0));
      c[t] = a.reduce((s, x) => s + x, 0);
      alpha.push(a.map((x) => x / c[t]));
    }
    const beta = new Array(T);
    beta[T - 1] = new Array(n).fill(1);
    for (let t = T - 2; t >= 0; t--) {
      beta[t] = Array.from({ length: n }, (_, i) =>
        A[i].reduce((s, aij, j) => s + aij * B[t + 1][j] * beta[t + 1][j], 0) / c[t + 1]);
    }
    const gamma = alpha.map((a, t) => normalize(a.map((x, i) => x * beta[t][i])));
    const xi = [];
    for (let t = 0; t < T - 1; t++) {
      const m = A.map((row, i) => row.map((aij, j) => alpha[t][i] * aij * B[t + 1][j] * beta[t + 1][j]));
      const z = m.flat().reduce((s, x) => s + x, 0);
      xi.push(m.map((row) => row.map((x) => x / z)));
    }
    prior = gamma[0];
    // a single observation shows no transition: the transition model is kept
    if (T > 1) A = Array.from({ length: n }, (_, i) => {
      const den = gamma.slice(0, -1).reduce((s, g) => s + g[i], 0);
      return Array.from({ length: n }, (_, j) => xi.reduce((s, x) => s + x[i][j], 0) / den);
    });
    const pTrue = Array.from({ length: n }, (_, i) =>
      gamma.reduce((s, g, t) => s + (obs[t] ? g[i] : 0), 0) / gamma.reduce((s, g) => s + g[i], 0));
    sensor = [pTrue, pTrue.map((p) => 1 - p)];
  }
  return new HiddenMarkovModel(A, sensor, prior);
}
