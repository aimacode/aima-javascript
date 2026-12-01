import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, DataSet, RestaurantDataSet, LinearLearner, NaiveBayesLearner, CountingProbDist, adaBoost,
  WeightedLearner, errRatio, naiveBayesEM,
} from '../learning.js';
import { ProbDist } from '../probability.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// The candy hypotheses h1..h5: their lime fractions and priors
const limes = [0, 0.25, 0.5, 0.75, 1], priors = [0.1, 0.2, 0.4, 0.2, 0.1];

// Sequential Bayesian updating: the posteriors after each candy and the predictive P(next = lime)
function bayesCandy(data) {
  let post = new ProbDist('H', Object.fromEntries(priors.map((p, i) => [i, p])));
  const history = [];
  for (const lime of data) {
    post = new ProbDist('H', Object.fromEntries(limes.map((q, i) => [i, post.get(String(i)) * (lime ? q : 1 - q)])));
    history.push({ post: limes.map((_, i) => post.get(String(i))), lime: limes.reduce((s, q, i) => s + q * post.get(String(i)), 0) });
  }
  return history;
}

const candies = (q, n, rng) => Array.from({ length: n }, () => rng() < q);

// 20-Learning-Probabilistic-Models/ex_1
test('ch20_ex1: Bayesian learning concentrates on the generating hypothesis', () => {
  const rng = mulberry32(20);
  for (let i = 0; i < 5; i++) {
    const history = bayesCandy(candies(limes[i], 100, rng));
    const last = history.at(-1);
    assert.ok(last.post[i] > 0.9, `h${i + 1}: ${last.post[i]}`);
    close(last.post.reduce((a, b) => a + b, 0), 1, 1e-4);
    close(last.lime, limes[i], 0.05);
  }
});

// 20-Learning-Probabilistic-Models/ex_2
test('ch20_ex2: MAP and ML predictions converge to the Bayesian one', () => {
  const rng = mulberry32(21);
  for (let i = 0; i < 5; i++) {
    const data = candies(limes[i], 100, rng), history = bayesCandy(data);
    const last = history.at(-1), map = last.post.indexOf(Math.max(...last.post));
    const nl = data.filter(Boolean).length;
    // the likelihood q^nl (1 - q)^(N - nl), in logarithms
    const ll = limes.map((q) => (nl ? nl * Math.log(q) : 0) + (data.length - nl ? (data.length - nl) * Math.log(1 - q) : 0));
    const ml = ll.indexOf(Math.max(...ll));
    assert.equal(map, i);
    assert.equal(ml, i);
    close(limes[map], last.lime, 0.05);
    close(limes[ml], last.lime, 0.05);
  }
});

// 20-Learning-Probabilistic-Models/ex_5
test('ch20_ex5: boosted naive Bayes on the restaurant data', () => {
  const restaurant = RestaurantDataSet();
  const nb = (ds) => NaiveBayesLearner(ds, false);
  const single = errRatio(nb(restaurant), restaurant);
  const boosted = errRatio(adaBoost(restaurant, WeightedLearner(nb, mulberry32(5)), 5), restaurant);
  assert.ok(single < 0.5 && boosted < 0.5);
  assert.ok(boosted <= single, `${boosted} > ${single}`);
});

// 20-Learning-Probabilistic-Models/ex_6
test('ch20_ex6: linear regression by gradient descent reaches the normal-equation solution', () => {
  const rng = mulberry32(6), examples = [];
  for (let j = 0; j < 30; j++) {
    const x = rng() * 2 - 1;
    // Box-Muller noise of deviation 0.1
    const noise = 0.1 * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    examples.push([x, 1.5 * x - 0.5 + noise]);
  }
  const h = LinearLearner(new DataSet({ examples, target: 1 }), 0.5, 3000, rng);
  // theta = (X'X)^-1 X'y for the rows [1, x]
  const n = examples.length, sx = examples.reduce((s, [x]) => s + x, 0), sxx = examples.reduce((s, [x]) => s + x * x, 0);
  const sy = examples.reduce((s, [, y]) => s + y, 0), sxy = examples.reduce((s, [x, y]) => s + x * y, 0);
  const det = n * sxx - sx * sx;
  const b = (sxx * sy - sx * sxy) / det, w = (n * sxy - sx * sy) / det;
  close(h.weights[0], b, 1e-6);
  close(h.weights[1], w, 1e-6);
  // the maximum-likelihood deviation is the root mean squared residual
  const sigma = Math.sqrt(examples.reduce((s, [x, y]) => s + (y - b - w * x) ** 2, 0) / n);
  assert.ok(sigma > 0.05 && sigma < 0.2);
});

// 20-Learning-Probabilistic-Models/ex_10
test('ch20_ex10: naive Bayes on XOR estimates P(Y | x1, x2) = 1/2 everywhere', () => {
  const examples = [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 0]];
  const ds = new DataSet({ examples, target: 2 });
  const h = NaiveBayesLearner(ds, false);
  // the counts the learner uses: each value seen once to start, then the examples
  const prior = new CountingProbDist([0, 1]);
  const cond = new Map();
  for (const y of [0, 1]) for (const a of [0, 1]) cond.set(`${y},${a}`, new CountingProbDist([0, 1]));
  for (const e of examples) { prior.add(e[2]); for (const a of [0, 1]) cond.get(`${e[2]},${a}`).add(e[a]); }
  close(prior.get(1), 0.5);
  for (const e of examples) {
    const score = (y) => prior.get(y) * cond.get(`${y},0`).get(e[0]) * cond.get(`${y},1`).get(e[1]);
    close(score(1) / (score(0) + score(1)), 0.5);
  }
  // with every class tied the prediction is the same for all four examples
  assert.equal(new Set(examples.map((e) => h(e))).size, 1);
  // the maximum-likelihood prior is p / N
  const ml = new CountingProbDist([1, 1, 1, 0]);
  close(ml.get(1), 0.75);
});

// The candy counts of section 20.3.2: [flavor cherry, wrapper red, holes] and how many
const candyCounts = [[[1, 1, 1], 273], [[1, 1, 0], 93], [[1, 0, 1], 104], [[1, 0, 0], 90],
  [[0, 1, 1], 79], [[0, 1, 0], 100], [[0, 0, 1], 94], [[0, 0, 0], 167]];
const candyData = candyCounts.flatMap(([x, n]) => Array.from({ length: n }, () => x));

const logLikelihood = ({ weights, probabilities }, data) => data.reduce((s, x) => s + Math.log(weights.reduce(
  (p, w, i) => p + x.reduce((q, v, f) => q * (v ? probabilities[i][f] : 1 - probabilities[i][f]), w), 0)), 0);

// 20-Learning-Probabilistic-Models/ex_11
test('ch20_ex11: EM on the candy counts never lowers the likelihood; equal parameters stay symmetric', () => {
  let previous = -Infinity;
  for (let it = 1; it <= 8; it++) {
    const ll = logLikelihood(naiveBayesEM(candyData, 2, 0, it, mulberry32(11)), candyData);
    assert.ok(ll >= previous - 1e-9);
    previous = ll;
  }
  const sym = naiveBayesEM(candyData, 2, 0, 10, () => 0.5);
  close(sym.weights[0], 0.5);
  sym.probabilities[0].forEach((p, f) => {
    close(p, sym.probabilities[1][f]);
    close(p, candyData.filter((x) => x[f]).length / candyData.length);
  });
});
