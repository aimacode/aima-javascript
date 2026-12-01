import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RNG, BayesNet, DiscreteBayesNet, burglary, sprinkler, enumerationAsk, enumerateAll, eliminationAsk, gibbsAsk,
  gaussianProbability,
} from '../probability.js';
import { expr, dpllSatisfiable } from '../logic.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const T = true, F = false;
const bools = (n) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, k) => Boolean((m >> k) & 1)));
const fullJoint = (bn, event) => enumerateAll(bn.variables, event, bn);

// A CPT {'T,F,...': p} for a Boolean node with the given number of parents, p computed from the parent values
function cpt(nParents, f) {
  const out = {};
  for (const vs of bools(nParents)) out[vs.map((v) => (v ? 'T' : 'F')).join(',')] = f(vs);
  return nParents ? out : f([]);
}

// The coin network: Coin in {a, b, c} drawn uniformly, then three flips
function coinNet(heads) {
  const coins = Object.keys(heads);
  const flip = Object.fromEntries(coins.map((c) => [c, [heads[c], 1 - heads[c]]]));
  return new DiscreteBayesNet([['Coin', '', coins, { '': coins.map(() => 1 / coins.length) }],
    ...['X1', 'X2', 'X3'].map((x) => [x, 'Coin', ['H', 'T'], flip])]);
}

function checkCoins(heads, best) {
  const net = coinNet(heads), e = { X1: 'H', X2: 'H', X3: 'T' };
  const en = enumerationAsk('Coin', e, net), el = eliminationAsk('Coin', e, net);
  const like = Object.fromEntries(Object.entries(heads).map(([c, p]) => [c, p * p * (1 - p)]));
  const z = Object.values(like).reduce((a, b) => a + b, 0);
  for (const c of Object.keys(heads)) { close(en.get(c), el.get(c)); close(en.get(c), like[c] / z); }
  assert.equal(Object.keys(heads).reduce((a, b) => (en.get(a) >= en.get(b) ? a : b)), best);
  return Object.keys(heads).map((c) => en.get(c).toFixed(3));
}

// 14-Probabilistic-Reasoning/ex_1
test('ch14_ex1: the coin most likely drawn after two heads and one tail (0.2, 0.6, 0.8)', () => {
  assert.deepEqual(checkCoins({ a: 0.2, b: 0.6, c: 0.8 }, 'b'), ['0.105', '0.474', '0.421']); // as in the community answer
});

// 14-Probabilistic-Reasoning/ex_2
test('ch14_ex2: the coin most likely drawn after two heads and one tail (0.3, 0.6, 0.75)', () => {
  assert.deepEqual(checkCoins({ a: 0.3, b: 0.6, c: 0.75 }, 'b'), ['0.181', '0.414', '0.405']); // as in the community answer
});

// 14-Probabilistic-Reasoning/ex_3
test('ch14_ex3: in X -> Y -> Z, P(z | y) is the CPT entry of Z', () => {
  const rng = new RNG(3);
  for (let i = 0; i < 10; i++) {
    const zt = rng.random(), zf = rng.random();
    const net = new BayesNet([['X', '', rng.random()], ['Y', 'X', { T: rng.random(), F: rng.random() }], ['Z', 'Y', { T: zt, F: zf }]]);
    close(enumerationAsk('Z', { Y: T }, net).get(T), zt);
    close(enumerationAsk('Z', { Y: F }, net).get(T), zf);
  }
});

// 14-Probabilistic-Reasoning/ex_4
test('ch14_ex4: arc reversal keeps the joint distribution and does not reduce the parameters', () => {
  const rng = new RNG(4);
  for (let trial = 0; trial < 5; trial++) {
    // U -> X, V -> X, V -> Y, W -> Y, X -> Y
    const r = () => rng.uniform(0.05, 0.95);
    const pX = cpt(2, r), pY = cpt(3, r);
    const net = new BayesNet([['U', '', r()], ['V', '', r()], ['W', '', r()], ['X', 'U V', pX], ['Y', 'X V W', pY]]);
    const key = (...vs) => vs.map((v) => (v ? 'T' : 'F')).join(',');
    const px = (x, u, v) => (x ? pX[key(u, v)] : 1 - pX[key(u, v)]);
    const py = (y, x, v, w) => (y ? pY[key(x, v, w)] : 1 - pY[key(x, v, w)]);
    // the new CPTs: P(Y | U, V, W) = sum_x P(Y | V, W, x) P(x | U, V) and P(X | U, V, W, Y) by Bayes' rule
    const newY = cpt(3, ([u, v, w]) => [T, F].reduce((s, x) => s + py(T, x, v, w) * px(x, u, v), 0));
    const newX = cpt(4, ([u, v, w, y]) => {
      const pyuvw = [T, F].reduce((s, x) => s + py(y, x, v, w) * px(x, u, v), 0);
      return (py(y, T, v, w) * px(T, u, v)) / pyuvw;
    });
    const reversed = new BayesNet([['U', '', net.variableNode('U').cpt.get('')], ['V', '', net.variableNode('V').cpt.get('')],
      ['W', '', net.variableNode('W').cpt.get('')], ['Y', 'U V W', newY], ['X', 'U V W Y', newX]]);
    for (const [u, v, w, x, y] of bools(5)) {
      const e = { U: u, V: v, W: w, X: x, Y: y };
      close(fullJoint(reversed, e), fullJoint(net, e), 1e-12);
    }
    const params = (bn) => bn.nodes.reduce((s, n) => s + n.cpt.size, 0);
    assert.ok(params(reversed) >= params(net));
    assert.deepEqual([params(net), params(reversed)], [15, 27]); // as in the community answer
  }
});

// 14-Probabilistic-Reasoning/ex_5
test('ch14_ex5: Burglary and Earthquake are independent, but not given Alarm', () => {
  const pb = enumerationAsk('Burglary', {}, burglary).get(T);
  close(enumerationAsk('Burglary', { Earthquake: T }, burglary).get(T), pb);
  close(enumerationAsk('Burglary', { Earthquake: F }, burglary).get(T), pb);
  close(pb, 0.001);
  const ga = enumerationAsk('Burglary', { Alarm: T }, burglary).get(T);
  const gae = enumerationAsk('Burglary', { Alarm: T, Earthquake: T }, burglary).get(T);
  assert.ok(Math.abs(ga - gae) > 0.1);
  // as in the community answer
  const quake = enumerationAsk('Earthquake', { Alarm: T }, burglary).get(T);
  assert.deepEqual([ga, quake, gae].map((x) => x.toFixed(4)), ['0.3736', '0.2310', '0.0033']);
  assert.equal((fullJoint(burglary, { Alarm: T, Burglary: T, Earthquake: T }) / fullJoint(burglary, { Alarm: T })).toFixed(5), '0.00076');
});

// 14-Probabilistic-Reasoning/ex_6
test('ch14_ex6: with the Markov blanket of Y observed, Y does not change other posteriors', () => {
  // A -> B -> Y -> C <- D; the Markov blanket of Y is {B, C, D}
  const pyb = { T: 0.7, F: 0.2 }, pc = { 'T,T': 0.9, 'T,F': 0.6, 'F,T': 0.3, 'F,F': 0.05 };
  const net = new BayesNet([['A', '', 0.4], ['B', 'A', { T: 0.8, F: 0.3 }], ['D', '', 0.5], ['Y', 'B', pyb], ['C', 'Y D', pc]]);
  // the same network with Y summed out: C depends on B and D
  const cNoY = cpt(2, ([b, d]) => [T, F].reduce((s, y) => {
    const p = b ? pyb.T : pyb.F;
    return s + (y ? p : 1 - p) * pc[`${y ? 'T' : 'F'},${d ? 'T' : 'F'}`];
  }, 0));
  const without = new BayesNet([['A', '', 0.4], ['B', 'A', { T: 0.8, F: 0.3 }], ['D', '', 0.5], ['C', 'B D', cNoY]]);
  for (const [b, c, d] of bools(3)) {
    const mb = { B: b, C: c, D: d }, pa = enumerationAsk('A', mb, net).get(T);
    close(enumerationAsk('A', { ...mb, Y: T }, net).get(T), pa);
    close(enumerationAsk('A', { ...mb, Y: F }, net).get(T), pa);
    close(enumerationAsk('A', mb, without).get(T), pa);
  }
});

// 14-Probabilistic-Reasoning/ex_7
test('ch14_ex7: the gene of the child in network (a) and the equilibrium q = 1/2', () => {
  const m = 0.05;
  // G_child = l with probability 1 - m from each parent gene l, m from r; one parent chosen at random
  const gChild = cpt(2, ([f, mo]) => 0.5 * (f ? 1 - m : m) + 0.5 * (mo ? 1 - m : m));
  const net = (q) => new BayesNet([['Gf', '', q], ['Gm', '', q], ['Gc', 'Gf Gm', gChild]]);
  const map = (q) => q * q * (1 - m) + 2 * q * (1 - q) * 0.5 + (1 - q) * (1 - q) * m;
  for (const q of [0.1, 0.3, 0.5, 0.9]) close(enumerationAsk('Gc', {}, net(q)).get(T), map(q));
  close(map(0.5), 0.5);
  close(enumerationAsk('Gc', {}, net(0.5)).get(T), 0.5);
  // as in the community answer
  assert.deepEqual([0.1, 0.5, 0.8].map((q) => enumerationAsk('Gc', {}, net(q)).get(T).toFixed(2)), ['0.14', '0.50', '0.77']);
});

// 14-Probabilistic-Reasoning/ex_9
test('ch14_ex9: the car network, its parameters and the noisy-AND of Starts', () => {
  const starts = cpt(3, ([i, g, s]) => (i && g ? (s ? 0.99 : 0.10) : 0));
  const net = new BayesNet([['IcyWeather', '', 0.05], ['Gas', '', 0.95], ['Battery', 'IcyWeather', { T: 0.80, F: 0.95 }],
    ['StarterMotor', 'IcyWeather', { T: 0.90, F: 0.98 }], ['Radio', 'Battery', { T: 0.95, F: 0 }],
    ['Ignition', 'Battery', { T: 0.97, F: 0 }], ['Starts', 'Ignition Gas StarterMotor', starts], ['Moves', 'Starts', { T: 0.90, F: 0 }]]);
  assert.ok(net.variables.length === 8 && 2 ** 8 - 1 === 255); // as in the community answer
  assert.equal(net.variables.reduce((sum, v) => sum + 2 ** net.variableNode(v).parents.length, 0), 20); // as in the community answer
  // Starts is a noisy-AND with r = 0.99, q_Ignition = q_Gas = 0 and q_StarterMotor = 0.1 / 0.99
  const r = 0.99, q = { Ignition: 0, Gas: 0, StarterMotor: 0.1 / 0.99 }, node = net.variableNode('Starts');
  for (const vs of bools(3)) {
    const event = Object.fromEntries(node.parents.map((p, i) => [p, vs[i]]));
    close(node.p(T, event), r * node.parents.reduce((prod, p, i) => prod * (vs[i] ? 1 : q[p]), 1), 1e-12);
  }
});

// The noisy-OR Fever network of Section 13.2.2 and its deterministic version with inhibitors
const causes = ['Cold', 'Flu', 'Malaria'], inhibit = [0.6, 0.2, 0.1], priors = [0.3, 0.1, 0.02];

// 14-Probabilistic-Reasoning/ex_10
test('ch14_ex10: noisy-OR equals the deterministic network with inhibition variables', () => {
  const noisy = new BayesNet([...causes.map((c, i) => [c, '', priors[i]]),
    ['Fever', causes.join(' '), cpt(3, (vs) => 1 - vs.reduce((s, v, i) => s * (v ? inhibit[i] : 1), 1))]]);
  const det = new BayesNet([...causes.map((c, i) => [c, '', priors[i]]), ...causes.map((c, i) => [`I${c}`, '', inhibit[i]]),
    ...causes.map((c) => [`Z${c}`, `${c} I${c}`, cpt(2, ([x, inh]) => (x && !inh ? 1 : 0))]),
    ['Fever', causes.map((c) => `Z${c}`).join(' '), cpt(3, (vs) => (vs.some(Boolean) ? 1 : 0))]]);
  for (const fever of [T, F]) {
    for (const q of causes) {
      const others = causes.filter((c) => c !== q);
      for (const vs of [[], ...bools(2)]) {
        const e = { Fever: fever };
        vs.forEach((v, i) => { e[others[i]] = v; });
        close(enumerationAsk(q, e, det).get(T), enumerationAsk(q, e, noisy).get(T), 1e-12);
      }
    }
  }
  // as in the community answer: with cold and flu and no malaria the fever has probability 1 - 0.6 * 0.2
  close(enumerationAsk('Fever', { Cold: T, Flu: T, Malaria: F }, det).get(T), 0.88);
});

// 14-Probabilistic-Reasoning/ex_11
test('ch14_ex11: a two-node linear Gaussian network has the analytic covariance', () => {
  const mu1 = 1, s1 = 2, a = 0.5, b = -1, s2 = 1;
  const rng = new RNG(11), n = 40000, xs = [], ys = [];
  for (let i = 0; i < n; i++) {
    const x1 = rng.normal(mu1, s1);
    xs.push(x1);
    ys.push(rng.normal(a * x1 + b, s2));
  }
  const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const cov = (u, v) => { const mu = mean(u), mv = mean(v); return u.reduce((s, x, i) => s + (x - mu) * (v[i] - mv), 0) / (u.length - 1); };
  close(cov(xs, xs), s1 * s1, 0.15);
  close(cov(xs, ys), a * s1 * s1, 0.1);
  close(cov(ys, ys), a * a * s1 * s1 + s2 * s2, 0.1);
  assert.deepEqual([s1 ** 2, a * s1 ** 2, a * a * s1 ** 2 + s2 ** 2], [4, 2, 2]); // as in the community answer
  // the density of the linear-Gaussian node is that of the conditional N(a x1 + b, s2^2)
  const x1 = 0.7, x2 = 0.1, z = (x2 - a * x1 - b) / s2;
  close(gaussianProbability({ a: { X1: a }, b, sigma: s2 }, { X1: x1 }, x2), Math.exp(-z * z / 2) / (s2 * Math.sqrt(2 * Math.PI)));
});

// 14-Probabilistic-Reasoning/ex_13
test('ch14_ex13: the nuclear alarm network gives the same P(T | a, not FA, not FG) both ways', () => {
  const x = 0.95, y = 0.4;
  // T true = high core temperature; G true = high reading; FG more likely when T is high
  const net = new BayesNet([['T', '', 0.1], ['FG', 'T', { T: 0.3, F: 0.05 }], ['FA', '', 0.02],
    ['G', 'T FG', cpt(2, ([t, fg]) => { const correct = fg ? y : x; return t ? correct : 1 - correct; })],
    ['A', 'G FA', cpt(2, ([g, fa]) => (!fa && g ? 1 : 0))]]);
  const e = { A: T, FA: F, FG: F };
  const en = enumerationAsk('T', e, net).get(T);
  close(eliminationAsk('T', e, net).get(T), en);
  const h = 0.1 * (1 - 0.3) * x, nrm = 0.9 * (1 - 0.05) * (1 - x);
  close(en, h / (h + nrm));
  // the network of the community answer: y does not appear in the posterior, as in the community answer
  const answerNet = (yHigh, yLow) => new BayesNet([['T', '', 0.05], ['FG', 'T', { T: 0.3, F: 0.01 }], ['FA', '', 0.02],
    ['G', 'T FG', cpt(2, ([t, fg]) => (fg ? (t ? yHigh : yLow) : (t ? x : 1 - x)))], ['A', 'G FA', cpt(2, ([g, fa]) => (!fa && g ? 1 : 0))]]);
  const expected = 0.05 * 0.7 * x / (0.05 * 0.7 * x + 0.95 * 0.99 * (1 - x));
  close(enumerationAsk('T', e, answerNet(y, 1 - y)).get(T), expected);
  close(enumerationAsk('T', e, answerNet(0.9, 0.1)).get(T), expected);
});

// The telescope network (ii): N -> M1 <- F1, N -> M2 <- F2
function telescope(e, f, prior = [1 / 3, 1 / 3, 1 / 3]) {
  const Ns = [1, 2, 3], Ms = [0, 1, 2, 3, 4], mcpt = {};
  for (const n of Ns) {
    for (const focus of [T, F]) {
      const dist = Ms.map((m) => (focus ? (m === 0 ? 1 : 0) : m === n ? 1 - 2 * e : Math.abs(m - n) === 1 ? e : 0));
      mcpt[`${n},${focus}`] = dist;
    }
  }
  const fcpt = { '': [f, 1 - f] };
  return new DiscreteBayesNet([['N', '', Ns, { '': prior }], ['F1', '', [T, F], fcpt], ['F2', '', [T, F], fcpt],
    ['M1', 'N F1', Ms, mcpt], ['M2', 'N F2', Ms, mcpt]]);
}

// 14-Probabilistic-Reasoning/ex_14
test('ch14_ex14: the telescope CPT sums to 1 and M1 = 1, M2 = 3 rule out N = 1 and N = 3', () => {
  const e = 0.05, f = 0.01, net = telescope(e, f);
  for (const n of [1, 2, 3]) {
    const pm = [0, 1, 2, 3, 4].map((m) => enumerationAsk('M1', { N: n }, net).get(m));
    close(pm.reduce((a, b) => a + b, 0), 1);
    close(pm[0], f + (n === 1 ? (1 - f) * e : 0));
  }
  const post = enumerationAsk('N', { M1: 1, M2: 3 }, net);
  assert.equal(post.get(1), 0);
  assert.equal(post.get(3), 0);
  close(post.get(2), 1);
  // as in the community answer: the table of P(M1 | N), with e/2 for each direction of error (e = 0.1, f = 0.05)
  const answer = telescope(0.05, 0.05), ea = 0.1, fa = 0.05;
  const table = { 1: [fa + ea / 2 * (1 - fa), (1 - ea) * (1 - fa), ea / 2 * (1 - fa), 0, 0],
    2: [fa, ea / 2 * (1 - fa), (1 - ea) * (1 - fa), ea / 2 * (1 - fa), 0],
    3: [fa, 0, ea / 2 * (1 - fa), (1 - ea) * (1 - fa), ea / 2 * (1 - fa)] };
  for (const [n, row] of Object.entries(table)) row.forEach((value, m) => close(enumerationAsk('M1', { N: Number(n) }, answer).get(m), value, 1e-12));
  // as in the community answer: the numbers of stars compatible with M1 = 1 and M2 = 3
  const possible = (n, m) => Math.abs(m - n) <= 1 || (n <= 3 ? m === 0 : m <= n - 3);
  assert.deepEqual([...Array(11).keys()].filter((n) => possible(n, 1) && possible(n, 3)), [2, 4, 6, 7, 8, 9, 10]);
});

// 14-Probabilistic-Reasoning/ex_15
test('ch14_ex15: P(N | M1 = 2, M2 = 2) by enumeration and elimination', () => {
  const e = 0.05, f = 0.01, net = telescope(e, f), ev = { M1: 2, M2: 2 };
  const en = enumerationAsk('N', ev, net), el = eliminationAsk('N', ev, net);
  const like = (n) => ((1 - f) * (n === 2 ? 1 - 2 * e : e)) ** 2;
  const z = like(1) + like(2) + like(3);
  for (const n of [1, 2, 3]) { close(en.get(n), el.get(n)); close(en.get(n), like(n) / z); }
  // as in the community answer: <(e/2)^2, (1 - e)^2, (e/2)^2> normalized, with e = 0.1
  const answer = enumerationAsk('N', ev, telescope(0.05, 0.05));
  close(answer.get(2), 0.81 / (0.81 + 2 * 0.0025));
  assert.deepEqual([1, 2, 3].map((n) => answer.get(n).toFixed(4)), ['0.0031', '0.9939', '0.0031']);
});

// The politics network of the exercise: B, I, M, G, J
const politics = new BayesNet([['B', '', 0.9], ['M', '', 0.1],
  ['I', 'B M', { 'T,T': 0.9, 'T,F': 0.5, 'F,T': 0.5, 'F,F': 0.1 }],
  ['G', 'B I M', { 'T,T,T': 0.9, 'T,T,F': 0.8, 'T,F,T': 0, 'T,F,F': 0, 'F,T,T': 0.2, 'F,T,F': 0.1, 'F,F,T': 0, 'F,F,F': 0 }],
  ['J', 'G', { T: 0.9, F: 0 }]]);

// 14-Probabilistic-Reasoning/ex_16
test('ch14_ex16: P(b, i, not m, g, j) and P(J | b, i, m) on the politics network', () => {
  close(fullJoint(politics, { B: T, I: T, M: F, G: T, J: T }), 0.9 * 0.5 * 0.9 * 0.8 * 0.9);
  const e = { B: T, I: T, M: T };
  close(enumerationAsk('J', e, politics).get(T), eliminationAsk('J', e, politics).get(T));
  close(enumerationAsk('J', e, politics).get(T), 0.9 * 0.9);
  // as in the community answer
  close(fullJoint(politics, { B: T, I: T, M: F, G: T, J: T }), 0.2916);
  // (a)(ii) holds, (a)(i) does not, and G is independent of B and M given not I
  for (const [g, i] of [[T, T], [F, T], [F, F]]) close(enumerationAsk('J', { G: g }, politics).get(T), enumerationAsk('J', { G: g, I: i }, politics).get(T));
  assert.ok(Math.abs(fullJoint(politics, { B: T, I: T, M: T }) - 0.9 * enumerationAsk('I', {}, politics).get(T) * 0.1) > 1e-6);
  for (const [b, m] of bools(2)) assert.equal(enumerationAsk('G', { B: b, I: F, M: m }, politics).get(T), 0);
});

// 14-Probabilistic-Reasoning/ex_17
test('ch14_ex17: P(b, i, m, not g, j) = 0 and P(J | b, i, m) on the politics network', () => {
  close(fullJoint(politics, { B: T, I: T, M: T, G: F, J: T }), 0.9 * 0.1 * 0.9 * 0.1 * 0);
  const e = { B: T, I: T, M: T };
  close(enumerationAsk('J', e, politics).get(T), eliminationAsk('J', e, politics).get(T));
  // as in the community answer: 0 and 0.81, and G independent of B and M given ~I
  assert.equal(fullJoint(politics, { B: T, I: T, M: T, G: F, J: T }), 0);
  close(enumerationAsk('J', e, politics).get(T), 0.81);
  for (const [b, m] of bools(2)) assert.equal(enumerationAsk('G', { B: b, I: F, M: m }, politics).get(T), 0);
});

// A copy of bn whose nodes count the calls of p
function counted(bn) {
  const counter = { n: 0 };
  for (const node of bn.nodes) {
    const p = node.p.bind(node);
    node.p = (v, e) => { counter.n += 1; return p(v, e); };
  }
  return counter;
}

const chain = (n) => new BayesNet(Array.from({ length: n }, (_, i) => (i === 0 ? ['X1', '', 0.4] : [`X${i + 1}`, `X${i}`, { T: 0.7, F: 0.2 }])));

// 14-Probabilistic-Reasoning/ex_18
test('ch14_ex18: elimination equals enumeration; on chains it is linear, enumeration exponential', () => {
  const e = { JohnCalls: T, MaryCalls: T };
  close(eliminationAsk('Burglary', e, burglary).get(T), enumerationAsk('Burglary', e, burglary).get(T));
  close(eliminationAsk('Burglary', e, burglary).get(T), 0.2842, 1e-4);
  const en = [], el = [];
  for (let n = 4; n <= 9; n++) {
    let net = chain(n), c = counted(net);
    const pe = enumerationAsk('X1', { [`X${n}`]: T }, net).get(T);
    en.push(c.n);
    net = chain(n); c = counted(net);
    close(eliminationAsk('X1', { [`X${n}`]: T }, net).get(T), pe);
    el.push(c.n);
  }
  for (let i = 1; i < el.length; i++) {
    assert.equal(el[i] - el[i - 1], el[1] - el[0]);
    assert.ok(en[i] / en[i - 1] > 1.9);
  }
  // as in the community answer: CPT lookups, and P(B | j, m)
  assert.equal(eliminationAsk('Burglary', e, burglary).get(T).toFixed(3), '0.284');
  const lookups = (ask) => { const c = counted(burglary); try { ask('Burglary', e, burglary); return c.n; } finally { for (const node of burglary.nodes) delete node.p; } };
  assert.deepEqual([lookups(enumerationAsk), lookups(eliminationAsk)], [30, 16]);
  assert.deepEqual(en, [4, 5, 6, 7, 8, 9].map((n) => 3 * 2 ** (n - 1) - 2));
  assert.deepEqual(en, [22, 46, 94, 190, 382, 766]);
  assert.deepEqual(el, [4, 5, 6, 7, 8, 9].map((n) => 4 * n - 4));
});

// 14-Probabilistic-Reasoning/ex_19
test('ch14_ex19: 3-SAT as a Bayesian network: P(S) > 0 iff satisfiable, 2^n P(S) = model count', () => {
  const lit = (s) => (s.startsWith('~') ? [s.slice(1), false] : [s, true]);
  const instances = [
    [['A', 'B', '~C'], ['~A', 'C', 'D'], ['B', '~D', 'C']],
    [['A', 'A', 'A'], ['~A', '~A', '~A'], ['B', 'C', 'D']],
    [['A', 'B', 'C'], ['~A', '~B', 'C'], ['A', '~B', '~C'], ['~A', 'B', '~C']],
  ];
  for (const clauses of instances) {
    const symbols = [...new Set(clauses.flat().map((l) => lit(l)[0]))].sort();
    const specs = symbols.map((s) => [s, '', 0.5]);
    clauses.forEach((cl, j) => {
      const vars = [...new Set(cl.map((l) => lit(l)[0]))];
      specs.push([`C${j}`, vars, cpt(vars.length, (vs) => (cl.some((l) => { const [s, pos] = lit(l); return vs[vars.indexOf(s)] === pos; }) ? 1 : 0))]);
    });
    specs.push(['S', clauses.map((_, j) => `C${j}`), cpt(clauses.length, (vs) => (vs.every(Boolean) ? 1 : 0))]);
    const net = new BayesNet(specs);
    const ps = enumerateAll(net.variables, { S: T }, net);
    let models = 0;
    for (const vs of bools(symbols.length)) {
      if (clauses.every((cl) => cl.some((l) => { const [s, pos] = lit(l); return vs[symbols.indexOf(s)] === pos; }))) models += 1;
    }
    close(ps * 2 ** symbols.length, models, 1e-9);
    const sentence = expr(clauses.map((cl) => `(${cl.join(' | ')})`).join(' & '));
    assert.equal(ps > 0, dpllSatisfiable(sentence) !== false);
  }
  // as in the community answer: (X1 | X2 | ~X3) & (~X1 | X2 | X3) has 12 models over X0..X3
  const or3 = (signs) => cpt(3, (vs) => (vs.some((v, i) => v === signs[i]) ? 1 : 0));
  const net = new BayesNet([['X0', '', 0.5], ['X1', '', 0.5], ['X2', '', 0.5], ['X3', '', 0.5],
    ['C0', 'X1 X2 X3', or3([T, T, F])], ['C1', 'X1 X2 X3', or3([F, T, T])], ['All', 'C0 C1', cpt(2, (vs) => (vs.every(Boolean) ? 1 : 0))]]);
  close(enumerateAll(net.variables, { All: T }, net), 12 / 16);
});

// 14-Probabilistic-Reasoning/ex_20
test('ch14_ex20: CDF and alias-table samplers match the target distribution', () => {
  const p = [0.1, 0.25, 0.05, 0.4, 0.2], k = p.length, rng = new RNG(20), N = 40000;
  const cdf = p.map((_, i) => p.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const sampleCdf = () => { const u = rng.random(); let lo = 0, hi = k - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] > u) hi = mid; else lo = mid + 1; } return lo; };
  // Vose's alias method: constant time per sample
  const prob = Array(k), alias = Array(k), scaled = p.map((x) => x * k), small = [], large = [];
  scaled.forEach((x, i) => (x < 1 ? small : large).push(i));
  while (small.length && large.length) {
    const s = small.pop(), l = large.pop();
    prob[s] = scaled[s]; alias[s] = l;
    scaled[l] -= 1 - scaled[s];
    (scaled[l] < 1 ? small : large).push(l);
  }
  for (const i of [...small, ...large]) prob[i] = 1;
  const sampleAlias = () => { const i = Math.floor(rng.random() * k); return rng.random() < prob[i] ? i : alias[i]; };
  for (const sample of [sampleCdf, sampleAlias]) {
    const counts = Array(k).fill(0);
    for (let n = 0; n < N; n++) counts[sample()] += 1;
    counts.forEach((c, i) => close(c / N, p[i], 0.015));
  }
  // the alias table of the community answer, built in the same way: as in the community answer
  const aliasTable = (q) => {
    const n = q.length, sc = q.map((x) => x * n), pr = Array(n).fill(1), al = [...Array(n).keys()];
    const sm = [...sc.keys()].filter((i) => sc[i] < 1), lg = [...sc.keys()].filter((i) => sc[i] >= 1);
    while (sm.length && lg.length) {
      const sIdx = sm.pop(), lIdx = lg.pop();
      pr[sIdx] = sc[sIdx]; al[sIdx] = lIdx;
      sc[lIdx] -= 1 - sc[sIdx];
      (sc[lIdx] < 1 ? sm : lg).push(lIdx);
    }
    return [pr, al];
  };
  const [pr, al] = aliasTable([0.1, 0.4, 0.2, 0.3]);
  [0.4, 1, 0.8, 0.4].forEach((x, i) => close(pr[i], x, 1e-12));
  assert.deepEqual(al, [3, 1, 3, 1]);
});

// 14-Probabilistic-Reasoning/ex_21
test('ch14_ex21: the stationary distribution of the Gibbs chain gives P(Rain | s, w)', () => {
  const e = { Sprinkler: T, WetGrass: T };
  // P(X = true | its Markov blanket) in the state
  const mb = (X, state) => {
    const score = (x) => { const s = { ...state, ...e, [X]: x }; return fullJoint(sprinkler, s); };
    return score(T) / (score(T) + score(F));
  };
  const states = bools(2); // [Cloudy, Rain]
  const Q = states.map(() => Array(4).fill(0));
  states.forEach(([c, r], i) => {
    // pick Cloudy or Rain with probability 1/2, then resample it from its Markov blanket
    for (const [v, idx] of [['Cloudy', 0], ['Rain', 1]]) {
      const pt = mb(v, { Cloudy: c, Rain: r });
      for (const x of [T, F]) {
        const next = [c, r];
        next[idx] = x;
        Q[i][states.findIndex((s) => s[0] === next[0] && s[1] === next[1])] += 0.5 * (x ? pt : 1 - pt);
      }
    }
  });
  Q.forEach((row) => close(row.reduce((a, b) => a + b, 0), 1));
  let pi = [0.25, 0.25, 0.25, 0.25];
  for (let n = 0; n < 500; n++) pi = pi.map((_, j) => pi.reduce((s, x, i) => s + x * Q[i][j], 0));
  const rain = states.reduce((s, [, r], i) => s + (r ? pi[i] : 0), 0);
  close(rain, enumerationAsk('Rain', e, sprinkler).get(T), 1e-9);
  // as in the community answer, with the states (Cloudy, Rain) in the order TT, TF, FT, FF
  const order = [[T, T], [T, F], [F, T], [F, F]].map(([c, r]) => states.findIndex((st) => st[0] === c && st[1] === r));
  const answerQ = [[0.6296, 0.0926, 0.2778, 0], [0.4074, 0.1164, 0, 0.4762], [0.2222, 0, 0.3856, 0.3922], [0, 0.0238, 0.1078, 0.8683]];
  order.forEach((i, a) => order.forEach((j, b) => close(Q[i][j], answerQ[a][b], 1e-4)));
  [0.1424, 0.0324, 0.1780, 0.6472].forEach((x, a) => close(pi[order[a]], x, 1e-4));
  assert.equal(rain.toFixed(4), '0.3204');
});

// 14-Probabilistic-Reasoning/ex_24
test('ch14_ex24: the third match given A beats B and draws with C; Gibbs approaches it', () => {
  const Q = [0, 1, 2, 3], outcomes = ['win', 'draw', 'loss'];
  const match = {};
  for (const x of Q) {
    for (const y of Q) {
      const d = x - y, pw = 0.3 + 0.1 * d, pl = 0.3 - 0.1 * d;
      match[`${x},${y}`] = [pw, 1 - pw - pl, pl];
    }
  }
  const prior = { '': [0.25, 0.25, 0.25, 0.25] };
  const net = new DiscreteBayesNet([['A', '', Q, prior], ['B', '', Q, prior], ['C', '', Q, prior],
    ['AB', 'A B', outcomes, match], ['AC', 'A C', outcomes, match], ['BC', 'B C', outcomes, match]]);
  const e = { AB: 'win', AC: 'draw' };
  const exact = enumerationAsk('BC', e, net);
  close(outcomes.reduce((s, o) => s + exact.get(o), 0), 1);
  close(eliminationAsk('BC', e, net).get('loss'), exact.get('loss'));
  assert.ok(exact.get('loss') > exact.get('win'));
  const gibbs = gibbsAsk('BC', e, net, 4000, new RNG(24));
  for (const o of outcomes) close(gibbs.get(o), exact.get(o), 0.03);
  // as in the community answer: its table of P(win | d), with P(loss | d) = P(win | -d)
  const win = { '-3': 0.05, '-2': 0.1, '-1': 0.2, 0: 0.35, 1: 0.5, 2: 0.7, 3: 0.85 }, answerMatch = {};
  for (const x of Q) for (const y of Q) answerMatch[`${x},${y}`] = [win[x - y], 1 - win[x - y] - win[y - x], win[y - x]];
  const answerNet = new DiscreteBayesNet([['A', '', Q, prior], ['B', '', Q, prior], ['C', '', Q, prior],
    ['AB', 'A B', outcomes, answerMatch], ['AC', 'A C', outcomes, answerMatch], ['BC', 'B C', outcomes, answerMatch]]);
  const answer = enumerationAsk('BC', e, answerNet);
  assert.deepEqual(outcomes.map((o) => answer.get(o).toFixed(3)), ['0.290', '0.251', '0.460']);
  assert.deepEqual(['A', 'B', 'C'].map((t) => Q.reduce((sum, q) => sum + q * enumerationAsk(t, e, answerNet).get(q), 0).toFixed(2)),
    ['1.94', '1.02', '1.61']);
});
