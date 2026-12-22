import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RNG, BayesNet, DynamicBayesNet, HiddenMarkovModel, KalmanFilter, dSeparated, eliminationAsk, enumerationAsk, forward,
  forwardLikelihood, kalmanFilter,
} from '../probability.js';

const T = true, F = false;
const close = (x, y, tol = 1e-9) => Math.abs(x - y) <= tol;
const allClose = (xs, ys, tol = 1e-8) => xs.length === ys.length && xs.every((x, i) => Math.abs(x - ys[i]) <= tol + 1e-5 * Math.abs(ys[i]));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const prod = (xs) => xs.reduce((a, b) => a * b, 1);
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const bools = (n) => range(0, 2 ** n).map((m) => range(0, n).map((k) => !((m >> (n - 1 - k)) & 1)));
const bern = (p, v) => (v ? p : 1 - p);

function booleanCpt(rng, parents) {
  if (!parents.length) return rng.uniform(0.1, 0.9);
  return Object.fromEntries(bools(parents.length).map((k) => [k.join(','), rng.uniform(0.1, 0.9)]));
}

const evidenceOf = (observations) => Object.fromEntries(observations.flatMap((obs, t) => Object.entries(obs).map(([v, x]) => [`${v}_${t + 1}`, x])));

const matMul = (A, B) => A.map((row) => B[0].map((_, j) => sum(row.map((a, k) => a * B[k][j]))));
const identity = (n) => range(0, n).map((i) => range(0, n).map((j) => (i === j ? 1 : 0)));
const matPow = (M, n) => range(0, n).reduce((P) => matMul(P, M), identity(M.length));

// 4e/14/OBJT
test('ch4e14_ex1: the distribution of the three-state chain and its first passages', () => {
  const p = 0.6, q = 0.3;
  const M = [[p, 1 - p, 0], [0, q, 1 - q], [0, 0, 1]];
  const chain = new HiddenMarkovModel(M, { null: [1, 1, 1] }, [1, 0, 0]);
  // the distribution at time n, by forward steps with no evidence
  let belief = [1.0, 0.0, 0.0];
  const beliefs = [[1.0, 0.0, 0.0]];
  for (let n = 1; n < 8; n++) {
    belief = forward(chain, belief, null);
    beliefs.push([...belief]);
  }
  assert.ok(beliefs.every((b) => close(sum(b), 1)));
  // they are the powers of the transition matrix
  beliefs.forEach((b, n) => assert.ok(allClose(matPow(M, n)[0], b)));
  // the first passages: make the target absorbing, and the probability of first reaching it at
  // time n is the increase of the probability of being there
  for (const target of [1, 2]) {
    const absorbing = M.map((row) => [...row]);
    absorbing[target] = identity(3)[target];
    if (target === 2) absorbing[1] = M[1];
    const reached = range(0, 30).map((n) => matPow(absorbing, n)[0][target]);
    const first = reached.slice(1).map((b, i) => b - reached[i]);
    assert.ok(first.every((f) => f >= 0) && close(sum(first), 1, 1e-6));
  }
  // the state is A only at the start, so A is left at most once and never re-entered
  assert.ok(beliefs.slice(1).every((c, i) => beliefs[i][0] >= c[0]));
  assert.ok(beliefs.slice(1).every((c, i) => beliefs[i][2] <= c[2]));
});

// 4e/14/STAD
test('ch4e14_ex2: the stationary distribution of the three-state chain', () => {
  const M = [[0.25, 0.75, 0], [0.75, 0, 0.25], [0, 0.5, 0.5]];
  const chain = new HiddenMarkovModel(M, { null: [1, 1, 1] });
  let belief = [1.0, 0.0, 0.0];
  for (let i = 0; i < 200; i++) belief = forward(chain, belief, null);
  // as in the authors' answer
  assert.ok(allClose(belief, [0.4, 0.4, 0.2]));
  assert.ok(allClose(matMul([belief], M)[0], belief));
});

const umbrella = () => new DynamicBayesNet([['R', '', 0.5]], [['R', 'R_prev', { true: 0.7, false: 0.3 }]],
  [['U', 'R', { true: 0.9, false: 0.2 }]]);

// 4e/14/LIKL
test('ch4e14_ex3: the likelihood of the evidence by the unnormalized forward message', () => {
  const hmm = new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0.2], [0.1, 0.8]]);
  const dbn = umbrella();
  for (const ev of [[T], [T, T], [T, F, T], [F, F, T, T]]) {
    // the unnormalized forward message gives P(e_1:t), as enumeration on the unrolled net
    const net = dbn.unroll(ev.length);
    const e = evidenceOf(ev.map((u) => ({ U: u })));
    let likelihood = 1.0;
    for (let t = 1; t <= ev.length; t++) {
      const prefix = Object.fromEntries(Object.entries(e).filter(([k]) => Number(k.split('_')[1]) < t));
      likelihood *= enumerationAsk(`U_${t}`, prefix, net).get(ev[t - 1]);
    }
    assert.ok(close(forwardLikelihood(hmm, ev), likelihood));
    // and its normalization is the filtering message of forward
    let message = hmm.prior;
    for (const u of ev) message = hmm.sensorDist(u).map((s, j) => s * sum(message.map((m, i) => m * hmm.transitionModel[i][j])));
    let belief = hmm.prior;
    for (const u of ev) belief = forward(hmm, belief, u);
    assert.ok(allClose(message.map((m) => m / sum(message)), belief));
  }
});

/** Filtering over the pairs (X, Z), each step a forward step of an HMM whose transition (built from
 * the CPTs, and given the previous evidence) and sensor are the arguments. */
function pairFilter(observations, prior, transition, sensor, previous = null) {
  const pairs = bools(2);
  let belief = prior;
  for (const e of observations) {
    const row = pairs.map((b) => sensor(e, b));
    const hmm = new HiddenMarkovModel(pairs.map((a) => pairs.map((b) => transition(a, b, previous))), e ? [row, null] : [null, row]);
    belief = forward(hmm, belief, e);
    previous = e;
  }
  return pairs.map((ab, i) => [ab, belief[i]]);
}

// 4e/14/ELPS
test('ch4e14_ex5: filtering over the pair (X, Z) agrees with the unrolled nets', () => {
  const rng = new RNG(5);
  const observations = [T, F, F, T];
  // (i) X_t depends on X_t-1 and Z_t-1, Z_t on nothing, E_t on X_t and Z_t
  const px = booleanCpt(rng, 'XZ'), pz = booleanCpt(rng, ''), pe = booleanCpt(rng, 'XZ');
  const first = new DynamicBayesNet([['X', '', 0.5], ['Z', '', pz]], [['X', 'X_prev Z_prev', px], ['Z', '', pz]], [['E', 'X Z', pe]]);
  const transitionI = (a, b) => bern(px[String(a)], b[0]) * bern(pz, b[1]);
  // (ii) Z_t depends on E_t-1, X_t on X_t-1 and Z_t, E_t on X_t and Z_t
  const qz = booleanCpt(rng, 'E'), qx = booleanCpt(rng, 'XZ'), qe = booleanCpt(rng, 'XZ');
  const qz0 = rng.uniform(0.1, 0.9);
  const second = new DynamicBayesNet([['Z', '', qz0], ['X', 'Z', booleanCpt(rng, 'Z')], ['E', 'X Z', qe]],
    [['Z', 'E_prev', qz], ['X', 'X_prev Z', qx]], [['E', 'X Z', qe]]);
  const transitionII = (a, b, previous) => bern(qz[String(previous)], b[1]) * bern(qx[`${a[0]},${b[1]}`], b[0]);
  for (const [dbn, transition, sensorCpt, e0] of [[first, transitionI, pe, null], [second, transitionII, qe, T]]) {
    const net = dbn.unroll(observations.length);
    const e = evidenceOf(observations.map((v) => ({ E: v })));
    if (e0 !== null) e.E_0 = e0;
    // the prior belief over the pair at slice 0, by enumeration
    const given0 = e0 !== null ? { E_0: e0 } : {};
    const prior = bools(2).map(([a, b]) => enumerationAsk('X_0', { ...given0, Z_0: b }, dbn.unroll(0)).get(a)
      * enumerationAsk('Z_0', given0, dbn.unroll(0)).get(b));
    const steps = observations.length;
    const belief = pairFilter(observations, prior, transition, (v, b) => bern(sensorCpt[String(b)], v), e0);
    // the filtered beliefs over the pair agree with enumeration on the unrolled net
    for (const [[a, b], p] of belief) {
      const exact = enumerationAsk(`X_${steps}`, { ...e, [`Z_${steps}`]: b }, net).get(a) * enumerationAsk(`Z_${steps}`, e, net).get(b);
      assert.ok(close(p, exact));
    }
    assert.ok(close(sum(belief.map(([, p]) => p)), 1));
  }
});

// 4e/14/TRFC
test('ch4e14_ex6: the forward and Viterbi updates with a sensor that depends on two slices', () => {
  const rng = new RNG(6);
  const px = booleanCpt(rng, 'X'), ps = booleanCpt(rng, 'XY'), pg = booleanCpt(rng, 'X');
  const dbn = new DynamicBayesNet([['X', '', 0.5]], [['X', 'X_prev', px]], [['S', 'X_prev X', ps], ['G', 'X', pg]]);
  const observations = [{ S: T, G: F }, { S: F, G: F }, { S: T, G: T }];
  // (a) the forward update of the authors' answer, normalized, agrees with enumeration
  let belief = { true: 0.5, false: 0.5 };
  observations.forEach((obs, i) => {
    const update = Object.fromEntries([T, F].map((x) => [x, sum([T, F].map((y) => bern(ps[`${y},${x}`], obs.S) * bern(pg[x], obs.G)
      * bern(px[y], x) * belief[y]))]));
    const total = update.true + update.false;
    belief = { true: update.true / total, false: update.false / total };
    const t = i + 1;
    assert.ok(close(belief.true, enumerationAsk(`X_${t}`, evidenceOf(observations.slice(0, t)), dbn.unroll(t)).get(T)));
  });
  // (b) the Viterbi update of the authors' answer gives the most likely sequence
  const steps = observations.length;
  let m = { true: 0.5, false: 0.5 };
  const back = [];
  const argmax = (xs, f) => xs.reduce((a, b) => (f(b) > f(a) ? b : a));
  for (const obs of observations) {
    const best = Object.fromEntries([T, F].map((x) => [x, argmax([T, F], (y) => bern(ps[`${y},${x}`], obs.S) * bern(px[y], x) * m[y])]));
    m = Object.fromEntries([T, F].map((x) => [x, bern(ps[`${best[x]},${x}`], obs.S) * bern(pg[x], obs.G) * bern(px[best[x]], x) * m[best[x]]]));
    back.push(best);
  }
  const path = [argmax([T, F], (x) => m[x])];
  for (const best of back.slice(1).reverse()) path.unshift(best[path[0]]);
  const net = dbn.unroll(steps), e = evidenceOf(observations);
  const joint = (xs) => {
    const world = { ...e, ...Object.fromEntries(xs.map((x, t) => [`X_${t}`, x])) };
    return prod(net.nodes.map((n) => n.p(world[n.variable], world)));
  };
  const brute = argmax(bools(steps + 1), joint);
  assert.deepEqual(path, brute.slice(1));
});

/** The net of the figure over slices 1..steps, with two policies and two states. */
function policyNet(steps, rng) {
  const specs = [['Pi', '', rng.uniform(0.2, 0.8)], ['S_1', '', rng.uniform(0.2, 0.8)]];
  const pa = booleanCpt(rng, 'PS'), ps = booleanCpt(rng, 'SA');
  for (let t = 1; t <= steps; t++) {
    if (t > 1) specs.push([`S_${t}`, `S_${t - 1} A_${t - 1}`, ps]);
    specs.push([`A_${t}`, `Pi S_${t}`, pa]);
  }
  return [new BayesNet(specs), pa, ps];
}

/** k draws from xs with the given weights, by bisection on the cumulative weights. */
function choices(rng, xs, weights, k) {
  const totals = [];
  weights.reduce((s, w) => { totals.push(s + w); return s + w; }, 0);
  const total = totals[totals.length - 1];
  return range(0, k).map(() => {
    const r = rng.random() * total;
    let lo = 0, hi = totals.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (totals[mid] > r) hi = mid; else lo = mid + 1; }
    return xs[lo];
  });
}

// 4e/14/PFDP
test('ch4e14_ex12: filtering the policy from the actions, exactly and by particles', () => {
  const rng = new RNG(12);
  const [net, pa, ps] = policyNet(5, rng);
  // (a) the three sets of the authors' answer make S_4 independent of S_2, S_3 alone not
  const actions = ['A_1', 'A_2', 'A_3'];
  for (const given of [['S_3', ...actions], ['Pi', 'S_3'], ['Pi', 'S_3', ...actions]]) assert.ok(dSeparated(net, 'S_4', 'S_2', given));
  assert.ok(!dSeparated(net, 'S_4', 'S_2', ['S_3']));
  const a = [T, F, F, T, T];
  const slice = (v) => (v.includes('_') ? Number(v.split('_')[1]) : 0);
  /** P(Pi, S_t | a_1:t) by enumeration. */
  const exact = (t) => {
    const e = Object.fromEntries(range(1, t + 1).map((i) => [`A_${i}`, a[i - 1]]));
    const sub = new BayesNet(net.nodes.filter((n) => slice(n.variable) <= t).map((n) => [n.variable, n.parents, n.cpt]));
    const out = {};
    for (const p of [T, F]) for (const s of [T, F]) out[`${p},${s}`] = enumerationAsk('Pi', { ...e, [`S_${t}`]: s }, sub).get(p) * enumerationAsk(`S_${t}`, e, sub).get(s);
    return out;
  };
  // (b) the recursion of the authors' answer
  let message = exact(1);
  for (let t = 2; t < 6; t++) {
    const update = {};
    for (const p of [T, F]) {
      for (const s of [T, F]) update[`${p},${s}`] = sum([T, F].map((y) => message[`${p},${y}`] * bern(pa[`${p},${s}`], a[t - 1]) * bern(ps[`${y},${a[t - 2]}`], s)));
    }
    const total = sum(Object.values(update));
    message = Object.fromEntries(Object.entries(update).map(([k, v]) => [k, v / total]));
    const target = exact(t);
    assert.ok(Object.keys(message).every((k) => close(message[k], target[k])));
  }
  // (c) the adapted particle filter of the authors' answer comes close to it
  const sampler = new RNG(120);
  const priorPi = net.variableNode('Pi').cpt.get(''), priorS = net.variableNode('S_1').cpt.get('');
  const N = 20000;
  let particles = range(0, N).map(() => [sampler.random() < priorPi, sampler.random() < priorS]);
  particles = choices(sampler, particles, particles.map(([p, s]) => bern(pa[`${p},${s}`], a[0])), N);
  for (let t = 2; t < 6; t++) {
    particles = particles.map(([p, s]) => [p, sampler.random() < ps[`${s},${a[t - 2]}`]]);
    particles = choices(sampler, particles, particles.map(([p, s]) => bern(pa[`${p},${s}`], a[t - 1])), N);
  }
  const estimate = particles.filter(([p]) => p).length / N;
  assert.ok(Math.abs(estimate - (message['true,true'] + message['true,false'])) < 0.02);
});

// 4e/14/BATT
test('ch4e14_ex13: a Kalman filter tracks the draining battery better than the meter', () => {
  // a linear-Gaussian version of the battery: the state is (Battery, 1), the battery drains at the
  // rate r, and the meter reads it with standard deviation 0.1
  const r = 0.01, drift = 0.005, noise = 0.1;
  const kf = new KalmanFilter([[1, -r], [0, 1]], [[1, 0]], [[drift ** 2, 0], [0, 0]], [[noise ** 2]]);
  const rng = new RNG(13);
  let level = 1.0;
  const levels = [], readings = [];
  for (let i = 0; i < 60; i++) {
    level = Math.max(level - r + rng.normal(0, drift), 0);
    levels.push(level);
    readings.push(level + rng.normal(0, noise));
  }
  const estimates = kalmanFilter(kf, [0.9, 1], [[0.05, 0], [0, 0]], readings);
  const filtered = estimates.map(([mean]) => mean[0]);
  const meanAbs = (xs) => sum(xs.slice(10).map((x, i) => Math.abs(x - levels[i + 10]))) / (xs.length - 10);
  // the filter tracks the level better than the meter alone, and its variance shrinks
  assert.ok(meanAbs(filtered) < meanAbs(readings) / 2);
  assert.ok(estimates[estimates.length - 1][1][0][0] < estimates[0][1][0][0]);
});

// 4e/14/DRGT
test('ch4e14_ex16: the two prediction steps of the drought net agree with enumeration', () => {
  // the CPTs read from the state diagrams
  const drought = { true: 0.9, false: 0.1 };
  const rain = { 'true,true': 0.2, 'true,false': 0.1, 'false,true': 0.4, 'false,false': 0.2 }; // P(+r_t | d_t, r_t-1)
  const dbn = new DynamicBayesNet([['D', '', 0.5], ['R', '', 0.5]], [['D', 'D_prev', drought], ['R', 'D R_prev', rain]], []);
  const rains = [T, F, F, T], t = rains.length;
  const e = Object.fromEntries(rains.map((v, i) => [`R_${i + 1}`, v]));
  // the two prediction steps, from the filtered drought, agree with enumeration
  const pd = enumerationAsk(`D_${t}`, e, dbn.unroll(t));
  const net = dbn.unroll(t + 1);
  const pNext = Object.fromEntries([T, F].map((d) => [d, sum([T, F].map((y) => enumerationAsk(`D_${t + 1}`, { [`D_${t}`]: y }, net).get(d) * pd.get(y)))]));
  assert.ok(close(pNext.true, enumerationAsk(`D_${t + 1}`, e, net).get(T)));
  const rNext = sum([T, F].map((d) => pNext[d] * enumerationAsk(`R_${t + 1}`, { [`D_${t + 1}`]: d, [`R_${t}`]: rains[t - 1] }, net).get(T)));
  assert.ok(close(rNext, enumerationAsk(`R_${t + 1}`, e, net).get(T)));
  assert.ok(close(rNext, eliminationAsk(`R_${t + 1}`, e, net).get(T)));
});
