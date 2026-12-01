import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RNG, HiddenMarkovModel, forward, backward, forwardBackward, viterbi, KalmanFilter, kalmanFilter, DynamicBayesNet,
  enumerationAsk, eliminationAsk, enumerateAll, makeFactor, sumOut, pointwiseProduct,
} from '../probability.js';
import { hmmSample, hmmMixture, mazeHmm as vacuumMazeHmm } from '../probability.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const closeAll = (xs, ys, tol = 1e-9) => { assert.equal(xs.length, ys.length); xs.forEach((x, i) => close(x, ys[i], tol)); };
const T = true, F = false;

const umbrella = () => new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0.2], [0.1, 0.8]]);
const umbrellaDbn = () => new DynamicBayesNet([['Rain', '', 0.5]], [['Rain', 'Rain_prev', { T: 0.7, F: 0.3 }]],
  [['Umbrella', 'Rain', { T: 0.9, F: 0.2 }]]);

// The positive root of a x^2 + b x + c = 0
const root = (a, b, c) => (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);

// 15-Probabilistic-Reasoning-Over-Time/ex_2
test('ch15_ex2: rain under endless umbrellas rises to a fixed point; forecasts converge to 0.5', () => {
  const hmm = umbrella();
  let f = hmm.prior, prev = 0;
  for (let t = 0; t < 30; t++) {
    f = forward(hmm, f, true);
    assert.ok(f[0] >= prev - 1e-15);
    prev = f[0];
  }
  // p = 0.9 (0.3 + 0.4 p) / (0.9 (0.3 + 0.4 p) + 0.2 (0.7 - 0.4 p)), i.e. 0.28 p^2 + 0.05 p - 0.27 = 0
  const p = root(0.28, 0.05, -0.27);
  close(f[0], p, 1e-9);
  closeAll(forward(hmm, [p, 1 - p], true), [p, 1 - p], 1e-12);
  // forecasting P(r_2+k | u_1, u_2) with empty evidence slices
  const dbn = umbrellaDbn(), ev = [{ Umbrella: T }, { Umbrella: T }];
  let gap = Infinity;
  for (let k = 1; k <= 8; k++) {
    ev.push({});
    const pk = dbn.filter(ev, 'Rain').get(T);
    assert.ok(Math.abs(pk - 0.5) < gap);
    gap = Math.abs(pk - 0.5);
  }
  assert.ok(gap < 1e-3);
  // as in the community answer: the filtered values, the fixed point and the forecasts
  let g = hmm.prior;
  const firsts = [1, 2, 3].map(() => (g = forward(hmm, g, true))[0].toFixed(3));
  assert.deepEqual(firsts, ['0.818', '0.883', '0.895']);
  assert.equal(p.toFixed(4), '0.8967');
  close(p, (-0.05 + Math.sqrt(0.3049)) / 0.56, 1e-12);
  let h = forward(hmm, forward(hmm, [0.5, 0.5], true), true);
  assert.equal(h[0].toFixed(4), '0.8834');
  const forecast = [];
  for (let k = 0; k < 20; k++) { h = [h[0] * 0.7 + h[1] * 0.3, h[0] * 0.3 + h[1] * 0.7]; forecast.push(h[0]); }
  assert.deepEqual(forecast.slice(0, 8).map((x) => x.toFixed(4)), ['0.6533', '0.5613', '0.5245', '0.5098', '0.5039', '0.5016', '0.5006', '0.5003']);
  forecast.forEach((x, i) => close(x, 0.5 + 0.38336 * 0.4 ** (i + 1), 1e-5));
});

// An HMM whose transitions are not symmetric
const lopsided = () => new HiddenMarkovModel([[0.9, 0.1], [0.4, 0.6]], [[0.75, 0.3], [0.25, 0.7]], [0.3, 0.7]);

// P(X_k | e_1:t) for k = 1..t by summing over all the state sequences
function brute(hmm, ev) {
  const t = ev.length, n = hmm.prior.length, sums = Array.from({ length: t }, () => Array(n).fill(0));
  const rec = (k, prev, p, xs) => {
    if (k === t) { xs.forEach((x, i) => { sums[i][x] += p; }); return; }
    for (let x = 0; x < n; x++) {
      const step = (k === 0 ? hmm.prior.reduce((s, q, i) => s + q * hmm.transitionModel[i][x], 0) : hmm.transitionModel[prev][x]);
      rec(k + 1, x, p * step * hmm.sensorDist(ev[k])[x], [...xs, x]);
    }
  };
  rec(0, null, 1, []);
  return sums.map((s) => { const z = s.reduce((a, b) => a + b, 0); return s.map((x) => x / z); });
}

// The space-efficient smoother: forward message at the start, backward message at the end, halves recursively
function divideSmooth(hmm, ev, lo, hi, f, b, out) {
  if (hi - lo === 1) {
    const s = forward(hmm, f, ev[lo]).map((x, i) => x * b[i]);
    const z = s.reduce((a, c) => a + c, 0);
    out[lo] = s.map((x) => x / z);
    return;
  }
  const mid = (lo + hi) >> 1;
  let fm = f;
  for (let k = lo; k < mid; k++) fm = forward(hmm, fm, ev[k]);
  let bm = b;
  for (let k = hi - 1; k >= mid; k--) bm = backward(hmm, bm, ev[k]);
  divideSmooth(hmm, ev, lo, mid, f, bm, out);
  divideSmooth(hmm, ev, mid, hi, fm, b, out);
}

// 15-Probabilistic-Reasoning-Over-Time/ex_3
test('ch15_ex3: the divide-and-conquer smoother equals forwardBackward', () => {
  const rng = new RNG(15);
  for (const hmm of [umbrella(), lopsided()]) {
    for (let trial = 0; trial < 5; trial++) {
      const ev = Array.from({ length: 2 + trial * 2 }, () => rng.random() < 0.5);
      const out = [];
      divideSmooth(hmm, ev, 0, ev.length, hmm.prior, hmm.prior.map(() => 1), out);
      const sv = forwardBackward(hmm, ev);
      out.forEach((d, k) => closeAll(d, sv[k], 1e-12));
      out.forEach((d, k) => closeAll(d, brute(hmm, ev)[k], 1e-12));
    }
  }
});

// The probability of a state sequence (indices) and the evidence
const seqProb = (hmm, xs, ev) => xs.reduce((p, x, k) => p * (k === 0
  ? hmm.prior.reduce((s, q, i) => s + q * hmm.transitionModel[i][x], 0) : hmm.transitionModel[xs[k - 1]][x])
  * hmm.sensorDist(ev[k])[x], 1);

// 15-Probabilistic-Reasoning-Over-Time/ex_4
test('ch15_ex4: the most likely state at each step can make an impossible sequence', () => {
  // A stays in A, B and C go to C, and the start state D goes to A, B, C with 0.4, 0.3, 0.3
  const hmm = new HiddenMarkovModel([[1, 0, 0, 0], [0, 0, 1, 0], [0, 0, 1, 0], [0.4, 0.3, 0.3, 0]],
    { y: [0.5, 0.5, 0.5, 0.5] }, [0, 0, 0, 1], ['A', 'B', 'C', 'D']);
  const ev = ['y', 'y'];
  const sv = forwardBackward(hmm, ev);
  const argmax = (v) => v.indexOf(Math.max(...v));
  const flawed = sv.map(argmax);
  assert.deepEqual(flawed.map((i) => hmm.states[i]), ['A', 'C']);
  assert.equal(seqProb(hmm, flawed, ev), 0);
  closeAll(sv.map((v) => v.reduce((a, b) => a + b, 0)), [1, 1]);
  const [path] = viterbi(hmm, ev);
  const idx = path.map((s) => hmm.states.indexOf(s));
  assert.ok(seqProb(hmm, idx, ev) > 0);
  // viterbi is the best sequence among all
  let best = 0;
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) best = Math.max(best, seqProb(hmm, [a, b], ev));
  close(seqProb(hmm, idx, ev), best);
});

// 15-Probabilistic-Reasoning-Over-Time/ex_5
test('ch15_ex5: the unnormalised forward message sums to the likelihood of the evidence', () => {
  const ev = [T, T, F, T];
  const hmm = umbrella();
  // f_1:t+1 = O_t+1 T^T f_1:t without normalization; the prior is Rain_0
  let f = hmm.prior;
  for (const e of ev) {
    const pred = [0, 1].map((j) => f.reduce((s, x, i) => s + x * hmm.transitionModel[i][j], 0));
    f = pred.map((x, j) => x * hmm.sensorDist(e)[j]);
  }
  const likelihood = f[0] + f[1];
  const bn = umbrellaDbn().unroll(ev.length), e = {};
  ev.forEach((u, i) => { e[`Umbrella_${i + 1}`] = u; });
  close(likelihood, enumerateAll(bn.variables, e, bn), 1e-12);
  close(likelihood, seqSum(hmm, ev), 1e-12);
});

// The likelihood of the evidence by summing over every state sequence
function seqSum(hmm, ev) {
  let s = 0;
  const n = hmm.prior.length;
  for (let m = 0; m < n ** ev.length; m++) {
    const xs = Array.from({ length: ev.length }, (_, k) => Math.floor(m / n ** k) % n);
    s += seqProb(hmm, xs, ev);
  }
  return s;
}

// 15-Probabilistic-Reasoning-Over-Time/ex_14
test('ch15_ex14: the Kalman variance converges to the positive fixed point', () => {
  for (const [sx, sz] of [[1, 1], [2, 0.5], [0.1, 3], [5, 5]]) {
    const kf = new KalmanFilter([[1]], [[1]], [[sx]], [[sz]]);
    const est = kalmanFilter(kf, [0], [[1]], Array(200).fill(0));
    // s = (s + sx) sz / (s + sx + sz), i.e. s^2 + sx s - sx sz = 0
    close(est[199][1][0][0], root(1, sx, -sx * sz), 1e-9);
    // the update is monotone from s_0 = 1 towards the fixed point
    const vs = est.map(([, c]) => c[0][0]), target = root(1, sx, -sx * sz);
    for (let i = 1; i < vs.length; i++) assert.ok(Math.abs(vs[i] - target) <= Math.abs(vs[i - 1] - target) + 1e-15);
  }
  // as in the community answer: sigma_t^2 from sigma_0^2 = 1 at t = 1, 2, 3, 5, 10, and the limit
  const table = [[[1, 1], [0.667, 0.625, 0.619, 0.618, 0.618, 0.618]], [[4, 1], [0.833, 0.829, 0.828, 0.828, 0.828, 0.828]],
    [[1, 4], [1.333, 1.474, 1.528, 1.557, 1.562, 1.562]], [[0.01, 1], [0.502, 0.339, 0.259, 0.181, 0.120, 0.095]],
    [[1, 0.01], [0.00995, 0.00990, 0.00990, 0.00990, 0.00990, 0.00990]]];
  for (const [[sx, sz], row] of table) {
    const est = kalmanFilter(new KalmanFilter([[1]], [[1]], [[sx]], [[sz]]), [0], [[1]], Array(10).fill(0));
    const vs = est.map(([, c]) => c[0][0]), digits = sz < 0.1 ? 5 : 3;
    assert.deepEqual([vs[0], vs[1], vs[2], vs[4], vs[9], root(1, sx, -sx * sz)].map((v) => v.toFixed(digits)), row.map((v) => v.toFixed(digits)));
  }
});

// The sleep DBN of exercise 15.15 and its HMM with one observation of four symbols
const sleepDbn = () => new DynamicBayesNet([['Sleep', '', 0.7]], [['Sleep', 'Sleep_prev', { T: 0.8, F: 0.3 }]],
  [['RedEyes', 'Sleep', { T: 0.2, F: 0.7 }], ['InClass', 'Sleep', { T: 0.1, F: 0.3 }]]);
const pr = [0.2, 0.7], pc = [0.1, 0.3];
const symbol = (r, c) => `${r ? 'r' : '-'}${c ? 'c' : '-'}`;
function sleepHmm() {
  const sensor = {};
  for (const r of [T, F]) for (const c of [T, F]) sensor[symbol(r, c)] = [0, 1].map((s) => (r ? pr[s] : 1 - pr[s]) * (c ? pc[s] : 1 - pc[s]));
  return new HiddenMarkovModel([[0.8, 0.2], [0.3, 0.7]], sensor, [0.7, 0.3]);
}

function sleepFilterAgrees() {
  const dbn = sleepDbn(), hmm = sleepHmm(), obs = [[F, F], [T, F], [T, T], [F, T], [T, T]];
  let f = hmm.prior;
  obs.forEach(([r, c], t) => {
    f = forward(hmm, f, symbol(r, c));
    const ev = obs.slice(0, t + 1).map(([rr, cc]) => ({ RedEyes: rr, InClass: cc }));
    close(dbn.filter(ev, 'Sleep').get(T), f[0], 1e-12);
  });
  // the four symbols of each state are a distribution
  for (const s of [0, 1]) close(Object.values(hmm.sensorModel).reduce((a, row) => a + row[s], 0), 1);
}

// 15-Probabilistic-Reasoning-Over-Time/ex_15
test('ch15_ex15: the sleep DBN and its four-symbol HMM filter alike', sleepFilterAgrees);

// 15-Probabilistic-Reasoning-Over-Time/ex_16
test('ch15_ex16: the sleep DBN and its four-symbol HMM filter alike', sleepFilterAgrees);

// 15-Probabilistic-Reasoning-Over-Time/ex_17
test('ch15_ex17: filtering and smoothing the sleep DBN on the three given slices', () => {
  const dbn = sleepDbn();
  const ev = [{ RedEyes: F, InClass: F }, { RedEyes: T, InClass: F }, { RedEyes: T, InClass: T }];
  const filtered = [1, 2, 3].map((t) => {
    const en = dbn.filter(ev.slice(0, t), 'Sleep', enumerationAsk).get(T);
    close(dbn.filter(ev.slice(0, t), 'Sleep').get(T), en, 1e-12);
    return en;
  });
  const bn = dbn.unroll(3), e = {};
  ev.forEach((o, i) => { for (const [v, val] of Object.entries(o)) e[`${v}_${i + 1}`] = val; });
  const smoothed = [1, 2, 3].map((t) => eliminationAsk(`Sleep_${t}`, e, bn).get(T));
  close(smoothed[2], filtered[2], 1e-12);
  const sv = forwardBackward(sleepHmm(), [symbol(F, F), symbol(T, F), symbol(T, T)]);
  closeAll(smoothed, sv.map((v) => v[0]), 1e-12);
  // the later red eyes and sleeping lower the belief of enough sleep at t = 1 and 2
  assert.ok(smoothed[0] < filtered[0] && smoothed[1] < filtered[1]);
});

// 15-Probabilistic-Reasoning-Over-Time/ex_18
test('ch15_ex18: red eyes and sleeping in class every day: filtering converges to a fixed point', () => {
  const dbn = sleepDbn(), hmm = sleepHmm(), ev = [];
  const values = [];
  for (let t = 1; t <= 10; t++) {
    ev.push({ RedEyes: T, InClass: T });
    values.push(dbn.filter(ev, 'Sleep').get(T));
  }
  // p = 0.02 (0.3 + 0.5 p) / (0.02 (0.3 + 0.5 p) + 0.21 (0.7 - 0.5 p)), i.e. 0.095 p^2 - 0.143 p + 0.006 = 0
  const a = 0.095, b = -0.143, c = 0.006, p = (-b - Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  closeAll(forward(hmm, [p, 1 - p], symbol(T, T)), [p, 1 - p], 1e-12);
  close(values[9], p, 1e-6);
  for (let i = 1; i < values.length; i++) assert.ok(Math.abs(values[i] - p) <= Math.abs(values[i - 1] - p));
  // as in the community answer: the filtered values from P(es_0) = 0.7, and the fixed point
  assert.deepEqual(values.slice(0, 4).map((v) => v.toFixed(4)), ['0.1503', '0.0541', '0.0442', '0.0433']);
  assert.equal(p.toFixed(4), '0.0432');
  close(p, (0.143 - Math.sqrt(0.018169)) / 0.19, 1e-12);
});

// Variable elimination in the given order; returns P(X = true | e) and the size of the largest factor made
function eliminate(X, e, bn, order) {
  let factors = bn.variables.map((v) => makeFactor(v, e, bn)), largest = 0;
  for (const v of order) {
    largest = Math.max(largest, new Set(factors.filter((f) => f.variables.includes(v)).flatMap((f) => f.variables)).size);
    factors = sumOut(v, factors, bn);
  }
  const f = pointwiseProduct(factors, bn), pt = f.p({ [X]: T }), pf = f.p({ [X]: F });
  return [pt / (pt + pf), largest];
}

// 15-Probabilistic-Reasoning-Over-Time/ex_20
test('ch15_ex20: forward and backward elimination orders on the umbrella DBN', () => {
  const sizes = [];
  for (const t of [3, 4, 5, 6]) {
    const bn = umbrellaDbn().unroll(t), e = {};
    for (let i = 1; i <= t; i++) e[`Umbrella_${i}`] = T;
    const order = Array.from({ length: t }, (_, i) => `Rain_${i}`);
    const [pf, sf] = eliminate(`Rain_${t}`, e, bn, order);
    const [pb, sb] = eliminate(`Rain_${t}`, e, bn, [...order].reverse());
    close(pf, pb, 1e-12);
    close(pf, eliminationAsk(`Rain_${t}`, e, bn).get(T), 1e-12);
    sizes.push([sf, sb]);
  }
  // the largest factor (in variables) does not grow with the number of slices in either order
  assert.ok(sizes.every(([f, b]) => f === sizes[0][0] && b === sizes[0][1] && f <= 3 && b <= 3));
});

// Filtering with the HMM of the given transition and sensor matrices (the sensor rows indexed by symbol)
function filtering(A, B, prior, observations) {
  const sensor = Object.fromEntries(B[0].map((_, o) => [o, B.map((row) => row[o])]));
  const hmm = new HiddenMarkovModel(A, sensor, prior);
  let f = prior;
  return observations.map((o) => (f = forward(hmm, f, o)));
}

const MAZE = ['#######', '#.....#', '#.#.#.#', '#.....#', '#######'];

// The maze HMM: a random walk to free neighbours, and four wall sensors each wrong with probability epsilon
function mazeHmm(epsilon) {
  const cells = [];
  MAZE.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '.') cells.push([r, c]); }));
  const index = (r, c) => cells.findIndex(([a, b]) => a === r && b === c);
  const moves = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const A = cells.map(([r, c]) => {
    const row = Array(cells.length).fill(0), nbrs = moves.filter(([dr, dc]) => MAZE[r + dr][c + dc] === '.');
    for (const [dr, dc] of nbrs) row[index(r + dr, c + dc)] = 1 / nbrs.length;
    return row;
  });
  const walls = cells.map(([r, c]) => moves.map(([dr, dc]) => MAZE[r + dr][c + dc] === '#'));
  const symbols = Array.from({ length: 16 }, (_, m) => [0, 1, 2, 3].map((k) => Boolean((m >> (3 - k)) & 1)));
  const B = walls.map((w) => symbols.map((s) => {
    const wrong = s.filter((x, k) => x !== w[k]).length;
    return epsilon ** wrong * (1 - epsilon) ** (4 - wrong);
  }));
  const trueSymbol = walls.map((w) => symbols.findIndex((s) => s.every((x, k) => x === w[k])));
  return [cells, A, B, trueSymbol, index];
}

const argmax = (v) => v.indexOf(Math.max(...v));

// 15-Probabilistic-Reasoning-Over-Time/ex_6
test('ch15_ex6: the location singled out by perfect sensing stays the most probable for small noise', () => {
  const [cells, A, B, trueSymbol, index] = mazeHmm(0);
  const path = [index(1, 1), index(1, 2), index(1, 3), index(2, 3)];
  const observations = path.map((i) => trueSymbol[i]), prior = cells.map(() => 1 / cells.length);
  const exact = filtering(A, B, prior, observations).at(-1);
  assert.equal(exact.filter((p) => p > 0).length, 1);
  for (const epsilon of [0.01, 0.001]) {
    const [, A2, B2] = mazeHmm(epsilon);
    assert.equal(argmax(filtering(A2, B2, prior, observations).at(-1)), argmax(exact));
  }
});

// The n x m grid HMM with heading: the robot keeps its heading with probability keep, otherwise
// (or at a wall) it picks a new one at random; the sensor reports the true cell w.p. .1, each of
// the 8 around it w.p. .05, each of the 16 around those w.p. .025, and nothing otherwise
function gridHeadingHmm(n, m, keep) {
  const headings = [[0, 1], [1, 0], [0, -1], [-1, 0]], states = [];
  for (let x = 0; x < n; x++) for (let y = 0; y < m; y++) for (let h = 0; h < 4; h++) states.push([x, y, h]);
  const index = (x, y, h) => (x * m + y) * 4 + h;
  const A = states.map(([x, y, h]) => {
    const row = Array(states.length).fill(0);
    const inside = (d) => x + headings[d][0] >= 0 && x + headings[d][0] < n && y + headings[d][1] >= 0 && y + headings[d][1] < m;
    const options = [0, 1, 2, 3].filter(inside);
    const weights = new Map(options.map((d) => [d, inside(h) ? (1 - keep) / options.length : 1 / options.length]));
    if (inside(h)) weights.set(h, weights.get(h) + keep);
    for (const [d, w] of weights) row[index(x + headings[d][0], y + headings[d][1], d)] += w;
    return row;
  });
  const cells = [];
  for (let x = 0; x < n; x++) for (let y = 0; y < m; y++) cells.push([x, y]);
  const B = states.map(([x, y]) => {
    const row = cells.map(([cx, cy]) => ({ 0: 0.1, 1: 0.05, 2: 0.025 })[Math.max(Math.abs(cx - x), Math.abs(cy - y))] ?? 0);
    row.push(1 - row.reduce((a, b) => a + b, 0));
    return row;
  });
  return [states, A, B];
}

// The mean Manhattan error, after the first 5 steps, of the posterior mode of the location and of a
// fixed guess of a central cell
function track(n, m, keep, steps, seed) {
  const [states, A, B] = gridHeadingHmm(n, m, keep), rng = new RNG(seed);
  const draw = (p) => { let u = rng.random(); for (let i = 0; i < p.length; i++) { u -= p[i]; if (u < 0) return i; } return p.length - 1; };
  let state = Math.floor(rng.random() * states.length);
  const truth = [], observations = [];
  for (let t = 0; t < steps; t++) {
    state = draw(A[state]);
    truth.push(states[state]);
    observations.push(draw(B[state]));
  }
  const errors = filtering(A, B, states.map(() => 1 / states.length), observations).map((f, t) => {
    const loc = Array(n * m).fill(0);
    f.forEach((p, i) => { loc[states[i][0] * m + states[i][1]] += p; });
    const k = argmax(loc);
    const [x, y] = truth[t], cx = Math.floor((n - 1) / 2), cy = Math.floor((m - 1) / 2);
    return [Math.abs(Math.floor(k / m) - x) + Math.abs((k % m) - y), Math.abs(cx - x) + Math.abs(cy - y)];
  }).slice(5);
  return [0, 1].map((i) => errors.reduce((a, e) => a + e[i], 0) / errors.length);
}

// Over 6 seeded runs the filter is within 2 cells on average and beats the fixed guess
function checkTracking(keep, seed) {
  const runs = Array.from({ length: 6 }, (_, i) => track(6, 6, keep, 40, seed + 100 * i));
  const mean = (i) => runs.reduce((a, r) => a + r[i], 0) / runs.length;
  assert.ok(mean(0) <= 2, String(mean(0)));
  assert.ok(mean(0) < mean(1) - 0.5, `${mean(0)} ${mean(1)}`);
}

// 15-Probabilistic-Reasoning-Over-Time/ex_10
test('ch15_ex10: filtering the grid robot with heading keeps the location error small (keep 0.8)', () => {
  checkTracking(0.8, 10);
});

// 15-Probabilistic-Reasoning-Over-Time/ex_11
test('ch15_ex11: filtering the grid robot with heading keeps the location error small (keep 0.7)', () => {
  checkTracking(0.7, 11);
});

const ROOM = ['##################', '#....#.....##....#', '#.##...#.#....#..#', '#..#.#...#.##...##', '#....#.#......#..#',
  '##################'];

// The square of a state of vacuumMazeHmm, with or without a heading or a mixture index
function location(state) {
  while (Array.isArray(state[1]) || typeof state[0] !== 'number') state = typeof state[0] === 'number' ? state[1] : state[0];
  return state;
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// The mean Manhattan distance between the squares of two state sequences
const pathError = (path, truth) => mean(path.map((a, i) => {
  const [p, q] = [location(a), location(truth[i])];
  return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
}));

// The errors of the most likely square of the filtered distribution, step by step
function localisationErrors(model, truth, evidence) {
  let f = model.prior;
  return evidence.map((e, t) => {
    f = forward(model, f, e);
    return pathError([model.states[f.indexOf(Math.max(...f))]], [truth[t]]);
  });
}

// The mean localisation error of the fixed HMM (uniform prior, random walk) minus that of the
// true model, for a robot that starts in the northwest and moves southeast with the given bias
function excessLocalisationError(bias, seeds, epsilon = 0.2, steps = 30) {
  const fixed = vacuumMazeHmm(ROOM, epsilon), robot = vacuumMazeHmm(ROOM, epsilon, 'southeast', bias);
  const northwest = robot.states.map(([r, c]) => (r <= 2 && c <= 8 ? 1 : 0)), z = northwest.reduce((a, b) => a + b, 0);
  const trueModel = new HiddenMarkovModel(robot.transitionModel, robot.sensorModel, northwest.map((p) => p / z), robot.states);
  return mean(seeds.map((seed) => {
    const [truth, evidence] = hmmSample(robot, steps, new RNG(seed), northwest);
    return mean(localisationErrors(fixed, truth, evidence)) - mean(localisationErrors(trueModel, truth, evidence));
  }));
}

const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

// 15-Probabilistic-Reasoning-Over-Time/ex_7
test('ch15_ex7: the fixed random-walk HMM localises a southeast-biased robot worse than an unbiased one', () => {
  for (const start of [0, 1000]) {
    const seeds = range(start, start + 60);
    assert.ok(excessLocalisationError(0.9, seeds) > excessLocalisationError(0, seeds));
  }
});

// 15-Probabilistic-Reasoning-Over-Time/ex_8
test('ch15_ex8: Viterbi with the heading of the bump-and-turn robot tracks it better than a random walk', () => {
  const bump = vacuumMazeHmm(ROOM, 0.2, 'bump'), walk = vacuumMazeHmm(ROOM, 0.2), withHeading = [], without = [];
  for (const seed of range(0, 20)) {
    const [truth, evidence] = hmmSample(bump, 30, new RNG(seed));
    withHeading.push(pathError(viterbi(bump, evidence)[0], truth));
    without.push(pathError(viterbi(walk, evidence)[0], truth));
  }
  assert.ok(mean(withHeading) < 0.5 * mean(without), `${mean(withHeading)} ${mean(without)}`);
});

// 15-Probabilistic-Reasoning-Over-Time/ex_9
test('ch15_ex9: an observer mixing the three policies identifies the robot and tracks it almost as well', () => {
  const policies = [vacuumMazeHmm(ROOM, 0.2), vacuumMazeHmm(ROOM, 0.2, 'southeast', 0.9), vacuumMazeHmm(ROOM, 0.2, 'bump')];
  const observer = hmmMixture(policies), known = [], guessed = [];
  policies.forEach((robot, k) => {
    let identified = 0;
    for (const seed of range(0, 15)) {
      const [truth, evidence] = hmmSample(robot, 40, new RNG(seed));
      // the filtered distribution of the mixture, summed over each policy, is its posterior
      let f = observer.prior;
      for (const e of evidence) f = forward(observer, f, e);
      const posterior = [0, 1, 2].map((j) => f.reduce((s, p, i) => s + (observer.states[i][0] === j ? p : 0), 0));
      const best = posterior.indexOf(Math.max(...posterior));
      if (best === k) identified += 1;
      known.push(pathError(viterbi(robot, evidence)[0], truth));
      guessed.push(pathError(viterbi(policies[best], evidence)[0], truth));
    }
    assert.ok(identified >= 0.8 * 15, `policy ${k}: ${identified}`);
  });
  assert.ok(mean(guessed) <= mean(known) + 0.5);
});
