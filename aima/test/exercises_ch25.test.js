import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MCLmap, monteCarloLocalization } from '../robotics.js';
import { mulberry32 } from '../learning.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// A corridor of four cells: facing north, the right range sensor reads 4, 3, 2, 1 in columns 0..3
const corridor = new MCLmap([[0, 0, 0, 0]]);
const pz = [0.8, 0.4, 0.1, 0.1];
const stay = ([x, y]) => [x, y, 0];
const sensor = (z, ray) => (z ? pz[4 - ray] : 1 - pz[4 - ray]);

// The exact distribution of one resampled particle after weighting N uniform samples by z = true
function exact(N) {
  const out = [0, 0, 0, 0];
  for (let m = 0; m < 4 ** N; m++) {
    const xs = Array.from({ length: N }, (_, k) => Math.floor(m / 4 ** k) % 4), total = xs.reduce((s, x) => s + pz[x], 0);
    for (const x of xs) out[x] += pz[x] / total / 4 ** N;
  }
  return out;
}

// 25-Robotics/ex_1
test('ch25_ex1: one MCL resample is biased for finite N and tends to the posterior', () => {
  const posterior = pz.map((p) => p / pz.reduce((a, b) => a + b, 0));
  const kl = (P) => P.reduce((s, p, i) => s + (p ? p * Math.log(p / posterior[i]) : 0), 0);
  const dists = [1, 2, 3, 4, 5, 6].map(exact);
  dists[0].forEach((p) => close(p, 0.25, 1e-12));
  for (const d of dists) close(d.reduce((a, b) => a + b, 0), 1, 1e-12);
  for (let i = 1; i < dists.length; i++) assert.ok(kl(dists[i]) < kl(dists[i - 1]));
  assert.ok(kl(dists[5]) > 0);
  // the first particle MCL resamples from N = 2 uniform samples follows the exact distribution
  const rng = mulberry32(25), counts = [0, 0, 0, 0], runs = 4000;
  for (let r = 0; r < runs; r++) {
    // the sensor reads z = true; the dummy reading 1 of the other sensors is ignored
    const S = monteCarloLocalization({ v: [0, 0], w: 0 }, [-1, true], 2, stay, (z, ray) => (z === -1 ? 1 : sensor(z, ray)), corridor, undefined, rng);
    counts[S[0][1]] += 1;
  }
  counts.forEach((c, i) => close(c / runs, dists[1][i], 0.03));
});

// 25-Robotics/ex_2
test('ch25_ex2: MCL concentrates the particles near the true pose after a few moves', () => {
  const m = new MCLmap([
    [0, 0, 0, 0, 0, 1, 0, 0],
    [0, 1, 1, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 1, 1, 0, 1],
    [1, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 1, 0, 0]]);
  const move = ([x, y, o], v, w) => {
    o = (o + w) % 4;
    for (let k = 0; k < o; k++) v = [v[1], -v[0]];
    return [x + v[0], y + v[1], o];
  };
  const sensor = (z, ray) => (z === ray ? 0.8 : Math.abs(z - ray) <= 1 ? 0.05 : 0.001);
  const read = (s) => [0, 1, 2, 3].map((j) => m.rayCast(j, s));
  const rng = mulberry32(2), path = [[3, 1, 0], [3, 2, 0], [3, 3, 0], [3, 4, 0]];
  let S = monteCarloLocalization({ v: [0, 0], w: 0 }, read(path[0]), 2000, move, sensor, m, undefined, rng);
  for (const s of path.slice(1)) S = monteCarloLocalization({ v: [0, 1], w: 0 }, read(s), 2000, move, sensor, m, S, rng);
  const [tx, ty] = path.at(-1);
  const near = S.filter(([x, y]) => Math.abs(x - tx) + Math.abs(y - ty) <= 1).length;
  assert.ok(near > 0.7 * S.length, String(near));
});
