import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataSet, CountingProbDist, NaiveBayesLearner } from '../learning.js';
import { BayesNet, enumerationAsk } from '../probability.js';
import { mulberry32 } from '../mdp.js';

const T = true, F = false;
const close = (x, y, tol = 1e-9) => Math.abs(x - y) <= tol;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const prod = (xs) => xs.reduce((a, b) => a * b, 1);
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

/** P(Y = values[0] | x) of the naive Bayes model counted on examples (features first, class last),
 * as NaiveBayesDiscrete counts it. */
function naiveBayesPosterior(examples, x, smoothing = 0, values = [1, -1]) {
  const prior = new CountingProbDist([], smoothing), dists = new Map();
  for (const v of values) {
    prior.smoothFor(v);
    for (let i = 0; i < x.length; i++) {
      const d = new CountingProbDist([], smoothing);
      for (const f of values) d.smoothFor(f);
      dists.set(`${v},${i}`, d);
    }
  }
  for (const e of examples) {
    prior.add(e[e.length - 1]);
    e.slice(0, -1).forEach((f, i) => dists.get(`${e[e.length - 1]},${i}`).add(f));
  }
  const score = values.map((v) => prior.get(v) * prod(x.map((f, i) => dists.get(`${v},${i}`).get(f))));
  return score[0] / sum(score);
}

// 4e/20/MISC.A
test('ch4e20_ex1: what doubling the features does to naive Bayes', () => {
  const rng = mulberry32(1), K = 2;
  const example = () => {
    const y = rng() < 0.7 ? 1 : -1;
    return [...range(0, K).map(() => (rng() < 0.65 ? y : -y)), y];
  };
  const doubled = (e) => [...e.slice(0, K), ...e.slice(0, K), e[e.length - 1]];
  const accuracy = (train, testSet, double) => {
    if (double) { train = train.map(doubled); testSet = testSet.map(doubled); }
    const n = train[0].length - 1;
    const h = NaiveBayesLearner(new DataSet({ examples: train, values: Array(n + 1).fill([1, -1]) }), false, false, 1);
    return testSet.filter((e) => h(e.slice(0, -1)) === e[e.length - 1]).length;
  };
  const verdicts = { i: false, ii: false, iv: false, v: false, vi: true };
  for (let t = 0; t < 200; t++) {
    const train = range(0, 12).map(example), testSet = range(0, 30).map(example);
    const original = accuracy(train, testSet, false), twice = accuracy(train, testSet, true);
    verdicts.i ||= original > twice;
    verdicts.ii ||= twice > original;
    for (const e of train) {
      const p = naiveBayesPosterior(train, e.slice(0, K), 1);
      const q = naiveBayesPosterior(train.map(doubled), [...e.slice(0, K), ...e.slice(0, K)], 1);
      verdicts.iv ||= Math.abs(p - 0.5) > Math.abs(q - 0.5) + 1e-9;
      verdicts.v ||= Math.abs(q - 0.5) > Math.abs(p - 0.5) + 1e-9;
      verdicts.vi &&= close(p, q);
    }
  }
  // (i), (v) true and (vi) false, as in the authors' answer; (iii) is false since (i) is true. But
  // (ii) and (iv) are true as well, while the authors' answer says false: doubling the features
  // doubles their log-likelihood ratio and not the log prior odds, so when the prior and the
  // features disagree the doubled features can turn a wrong prediction of the prior into a right
  // one, and the posterior of the original features, nearer to the prior, can be the more extreme
  assert.deepEqual(verdicts, { i: true, ii: true, iv: true, v: true, vi: false });
});

// 4e/20/MISC.F
test('ch4e20_ex2: the estimate of CountingProbDist is the frequency', () => {
  const F1 = [0, 0, 1, 0, 1, 1, 1, 1];
  const Y = [0, 0, 0, 1, 1, 0, 0, 1];
  // the estimate of CountingProbDist on the examples with Y = 0 is their frequency
  const dist = new CountingProbDist(F1.filter((f, i) => Y[i] === 0));
  const zeros = Y.filter((y) => y === 0).length;
  assert.ok(close(dist.get(1), F1.filter((f, i) => f === 1 && Y[i] === 0).length / zeros));
  assert.ok(close(dist.get(0) + dist.get(1), 1));
});

// 4e/20/NBSP
test('ch4e20_ex3: the parameters and the estimates of the spam naive Bayes model', () => {
  const hours = range(1, 25), words = ['yes', 'no'], senders = ['K', 'S', 'U'];
  const examples = [[3, 'yes', 'S', 'spam'], [14, 'no', 'K', 'ham'], [15, 'no', 'K', 'ham']];
  // (a) the free parameters: 1 for the class, (24 - 1) * 2, (2 - 1) * 2 and (3 - 1) * 2
  assert.equal(1 + (hours.length - 1) * 2 + (words.length - 1) * 2 + (senders.length - 1) * 2, 53);
  // (b) the maximum-likelihood estimates, as in the authors' answer
  const prior = new CountingProbDist(examples.map((e) => e[3]));
  assert.ok(close(prior.get('spam'), 1 / 3));
  const given = (c, i) => new CountingProbDist(examples.filter((e) => e[3] === c).map((e) => e[i]));
  assert.ok(close(given('spam', 0).get(3), 1) && close(given('ham', 0).get(14), 1 / 2));
  assert.ok(close(given('ham', 0).get(15), 1 / 2) && close(given('spam', 1).get('yes'), 1));
  assert.ok(close(given('spam', 2).get('S'), 1) && close(given('ham', 2).get('K'), 1));
  // (c) both classes give (H = 3, W = no, E = U) the likelihood 0
  const x = [3, 'no', 'U'];
  assert.ok(['spam', 'ham'].every((c) => prior.get(c) * prod(x.map((v, i) => given(c, i).get(v))) === 0));
});

const STOP = [...Array(3).fill(['g', 'r', 'w']), ...Array(3).fill(['r', 'g', 'w']), ['r', 'r', 'b']];

// 4e/20/STOP
test('ch4e20_ex4: the naive Bayes model of the broken traffic lights', () => {
  const frequency = (event, given = () => true) => {
    const chosen = STOP.filter(given);
    return chosen.filter(event).length / chosen.length;
  };
  const pw = frequency((d) => d[2] === 'w');
  const s1 = Object.fromEntries([...'wb'].map((w) => [w, frequency((d) => d[0] === 'r', (d) => d[2] === w)]));
  const s2 = Object.fromEntries([...'wb'].map((w) => [w, frequency((d) => d[1] === 'r', (d) => d[2] === w)]));
  // (a) the counts are those of the naive Bayes learner (maximum likelihood, no smoothing)
  const dataset = new DataSet({ examples: STOP.map((d) => [...d]), values: [['g', 'r'], ['g', 'r'], ['w', 'b']] });
  const h = NaiveBayesLearner(dataset, false, false, 0);
  assert.equal(h(['g', 'r']), 'w');
  // (b) the posterior of the naive Bayes net, by enumeration, is Bayes' rule on the counts
  const net = new BayesNet([['W', '', pw], ['S1', 'W', { true: s1.w, false: s1.b }], ['S2', 'W', { true: s2.w, false: s2.b }]]);
  const broken = enumerationAsk('W', { S1: T, S2: T }, net).get(F);
  const bayes = ((1 - pw) * s1.b * s2.b) / ((1 - pw) * s1.b * s2.b + pw * s1.w * s2.w);
  assert.ok(close(broken, bayes));
  // (c) the full model gives the frequency among the days with both lights red, which differs from
  // the naive Bayes posterior: the lights are not independent given W
  const full = frequency((d) => d[2] === 'b', (d) => d[0] === 'r' && d[1] === 'r');
  assert.ok(!close(full, broken));
});

// 4e/20/BOWS
test('ch4e20_ex6: the threshold of the prior, and the bag-of-words estimates', () => {
  const spam = { note: 1 / 6, to: 1 / 8, self: 1 / 4, become: 1 / 4, perfect: 1 / 8 };
  const ham = { note: 1 / 8, to: 1 / 3, self: 1 / 4, become: 1 / 12, perfect: 1 / 12 };
  const label = (prior, email) => (prior * prod(email.map((w) => spam[w])) > (1 - prior) * prod(email.map((w) => ham[w])) ? 'spam' : 'ham');
  // (a) the threshold, by bisection, is where the two scores are equal
  let low = 0, high = 1;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (label(middle, ['perfect', 'note']) === 'spam') high = middle; else low = middle;
  }
  assert.ok(close(high * spam.perfect * spam.note, (1 - high) * ham.perfect * ham.note, 1e-12));
  // (b) the word estimates of CountingProbDist are the word frequencies in each class
  const training = [['dear sir i write to you in hope of recovering my gold watch', 'spam'],
    ['hey lunch at 12', 'ham'], ['fine watch it tomorrow night', 'ham']];
  const tokensOf = (c) => training.filter(([, d]) => d === c).flatMap(([text]) => text.split(' '));
  const words = Object.fromEntries(['spam', 'ham'].map((c) => [c, new CountingProbDist(tokensOf(c))]));
  for (const c of ['spam', 'ham']) {
    const tokens = tokensOf(c);
    assert.ok([...new Set(tokens)].every((w) => close(words[c].get(w), tokens.filter((t) => t === w).length / tokens.length)));
  }
  assert.equal(words.ham.get('gauntlet'), 0);
  const classes = new CountingProbDist(training.map(([, c]) => c));
  assert.ok(close(classes.get('ham') + classes.get('spam'), 1));
});

function hierarchical(p1, p2, q0, q1, r) {
  const x = (p) => ({ true: p, false: 1 - p }); // P(X = 1 | Y)
  return new BayesNet([['Z', '', r], ['Y1', 'Z', { true: q1, false: q0 }], ['Y2', 'Z', { true: q1, false: q0 }],
    ['X11', 'Y1', x(p1)], ['X21', 'Y1', x(p2)], ['X12', 'Y2', x(p1)], ['X22', 'Y2', x(p2)]]);
}

// 4e/20/HNBM
test('ch4e20_ex8: the maximum-likelihood counts of the hierarchical naive Bayes model', () => {
  const rows = {
    X11: [0, 1, 1, 0, 1, 0, 1, 1, 1, 0], X21: [0, 0, 0, 1, 1, 1, 0, 1, 0, 0],
    X12: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0], X22: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
    Y1: [0, 0, 0, 0, 1, 1, 1, 1, 1, 0], Y2: [0, 0, 0, 1, 1, 1, 1, 1, 0, 0],
    Z: [0, 0, 0, 0, 1, 1, 1, 1, 0, 0],
  };
  const vars = Object.keys(rows);
  const samples = range(0, 10).map((k) => Object.fromEntries(vars.map((v) => [v, rows[v][k]])));
  const likelihood = (...params) => {
    const net = hierarchical(...params);
    return sum(samples.flatMap((s) => vars.map((v) => {
      const event = Object.fromEntries(Object.entries(s).map(([k, x]) => [k, Boolean(x)]));
      return Math.log(Math.max(net.variableNode(v).p(Boolean(s[v]), event), 1e-300));
    })));
  };
  // (a) the counts maximize the likelihood: no move on a grid around them does better
  const n = samples.length, count = (match) => samples.filter(match).length;
  const p1 = (count((s) => s.X11 === s.Y1) + count((s) => s.X12 === s.Y2)) / (2 * n);
  const p2 = (count((s) => s.X21 === s.Y1) + count((s) => s.X22 === s.Y2)) / (2 * n);
  const r = count((s) => s.Z === 1) / n;
  const q0 = sum(samples.filter((s) => s.Z === 0).map((s) => s.Y1 + s.Y2)) / (2 * count((s) => s.Z === 0));
  const q1 = sum(samples.filter((s) => s.Z === 1).map((s) => s.Y1 + s.Y2)) / (2 * count((s) => s.Z === 1));
  const best = [p1, p2, q0, q1, r], top = likelihood(...best);
  for (let i = 0; i < 5; i++) {
    for (const step of [-0.02, 0.02]) {
      const moved = [...best];
      moved[i] = Math.min(Math.max(moved[i] + step, 1e-6), 1 - 1e-6);
      assert.ok(likelihood(...moved) <= top + 1e-9);
    }
  }
  // (b) the posterior of Y2 depends on p1 and p2 through the evidence on X^2
  const e = { X12: T, X22: T, Y1: T };
  const posteriors = new Set([[0.6, 0.8], [0.6, 0.9], [0.7, 0.7]].map(([a, b]) => (
    Math.round(enumerationAsk('Y2', e, hierarchical(a, b, 0.3, 0.9, 0.4)).get(T) * 1e9))));
  assert.equal(posteriors.size, 3);
});

// 4e/20/NBLP
test('ch4e20_ex11: the estimates of the naive Bayes models with tied and free parameters', () => {
  const rng = mulberry32(11);
  const keys = [];
  for (const x1 of [0, 1]) for (const x2 of [0, 1]) for (const y of [0, 1]) keys.push([x1, x2, y]);
  for (let t = 0; t < 20; t++) {
    const n = new Map(keys.map((k) => [String(k), Math.floor(rng() * 10)])); // (x1, x2, y)
    const c = (x1, x2, y) => n.get(String([x1, x2, y])), total = sum([...n.values()]);
    const logLikelihood = (lam, a, b) => sum(keys.map(([x1, x2, y]) => c(x1, x2, y) * (Math.log(y === 0 ? lam : 1 - lam)
      + Math.log(x1 === y ? a : 1 - a) + Math.log(x2 === y ? b : 1 - b))));
    // the counting estimates of M2, where each feature has its own parameter
    const lam = sum(keys.filter(([, , y]) => y === 0).map((k) => c(...k))) / total;
    const a = sum(keys.filter(([x1, , y]) => x1 === y).map((k) => c(...k))) / total;
    const b = sum(keys.filter(([, x2, y]) => x2 === y).map((k) => c(...k))) / total;
    if (!(lam > 0 && lam < 1 && a > 0 && a < 1 && b > 0 && b < 1)) continue;
    const top = logLikelihood(lam, a, b);
    const grid = range(1, 200).map((k) => k / 200);
    // they maximize the likelihood of M2, one parameter at a time
    assert.ok(grid.every((q) => Math.max(logLikelihood(q, a, b), logLikelihood(lam, q, b), logLikelihood(lam, a, q))
      <= top + 1e-9));
    // (c) and its likelihood is at least that of M1, the case p1 = p2, at every p
    assert.ok(grid.every((q) => logLikelihood(lam, q, q) <= top + 1e-9));
  }
  // (b) the class of largest joint probability is the sign of the log odds of naive Bayes
  const classify = (lam, q, x1, x2) => {
    const joint = (y) => (y === 0 ? lam : 1 - lam) * (x1 === y ? q : 1 - q) * (x2 === y ? q : 1 - q);
    return joint(1) > joint(0) ? 1 : 0;
  };
  // log P(Y = 0 | x1, x2) - log P(Y = 1 | x1, x2)
  const logOdds = (lam, q, x1, x2) => Math.log(lam / (1 - lam))
    + sum([x1, x2].map((x) => (x === 0 ? 1 : -1) * Math.log(q / (1 - q))));
  for (const [lam, q] of [[3 / 4, 5 / 8], [3 / 5, 3 / 7]]) {
    for (const x1 of [0, 1]) {
      for (const x2 of [0, 1]) assert.equal(classify(lam, q, x1, x2), logOdds(lam, q, x1, x2) >= 0 ? 0 : 1);
    }
  }
});
