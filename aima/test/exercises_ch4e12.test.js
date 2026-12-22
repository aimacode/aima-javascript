import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RNG, BayesNet, DiscreteBayesNet, JointProbDist, eliminationAsk, enumerateJoint, enumerateJointAsk, enumerationAsk,
  isIndependent,
} from '../probability.js';

const T = true, F = false;
const isClose = (a, b, rel = 1e-9) => Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b));
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const prod = (xs) => xs.reduce((a, b) => a * b, 1);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const range = (n) => Array.from({ length: n }, (_, i) => i);

/** All the assignments of true and false to n variables, true first. */
const bools = (n) => range(2 ** n).map((m) => range(n).map((k) => !((m >> (n - 1 - k)) & 1)));

/** The complete events of the Boolean variables. */
const events = (variables) => bools(variables.length).map((vs) => Object.fromEntries(variables.map((v, i) => [v, vs[i]])));

function joint(variables, entries) {
  const P = new JointProbDist(variables);
  for (const [values, p] of entries) P.set(values, p);
  return P;
}

/** A joint over Boolean variables, the normalized product of a random positive factor for each
 * scope (one scope with all the variables, i.e., a generic joint, by default). */
function randomJoint(variables, rng, scopes = null) {
  scopes = scopes || [variables];
  const factors = scopes.map((s) => new Map(bools(s.length).map((v) => [String(v), rng.uniform(0.1, 1)])));
  const table = events(variables).map((e) => [variables.map((v) => e[v]),
    prod(factors.map((f, i) => f.get(String(scopes[i].map((v) => e[v])))))]);
  const total = sum(table.map(([, p]) => p));
  return joint(variables, table.map(([vs, p]) => [vs, p / total]));
}

/** The joint of a network. */
const netJoint = (net) => joint(net.variables, events(net.variables)
  .map((e) => [net.variables.map((v) => e[v]), prod(net.nodes.map((n) => n.p(e[n.variable], e)))]));

/** The joint of a BayesNet with the given [variable, parents] and random CPTs. */
function randomNetJoint(spec, rng) {
  return netJoint(new BayesNet(spec.map(([X, parents]) => {
    const n = parents.split(' ').filter(Boolean).length;
    return [X, parents, n ? Object.fromEntries(bools(n).map((v) => [v.join(','), rng.uniform(0.1, 0.9)])) : rng.uniform(0.1, 0.9)];
  })));
}

/** P(event) for a partial event, by summing out the other variables. */
const prob = (P, event) => enumerateJoint(P.variables.filter((v) => !(v in event)), { ...event }, P);
const cond = (P, event, given) => prob(P, { ...event, ...given }) / prob(P, given);
const pick = (e, names) => Object.fromEntries([...names].map((n) => [n, e[n]]));

/** Whether lhs(e) = rhs(e) for every complete event e of P. */
const holds = (P, lhs, rhs) => events(P.variables).every((e) => isClose(lhs(e), rhs(e)));

/** Whether X and Y are independent given every value of the variables in Z, by isIndependent on the
 * slices of the joint. */
function independentGiven(P, X, Y, Z) {
  for (const z of events(Z)) {
    const S = joint([X, Y], bools(2).map(([x, y]) => [[x, y], cond(P, { [X]: x, [Y]: y }, z)]));
    if (!isIndependent([X, Y], S)) return false;
  }
  return true;
}

// The exact fractions of the Python tests are floating-point numbers here, and isIndependent
// compares them with its default tolerance.

// 4e/12/UXYI
test('ch4e12_ex4: one entry of the grid makes X and Y independent', () => {
  const found = [];
  for (let k = 0; k <= 20; k++) {
    const a = k / 100, b = 1 / 5 - a; // the table sums to 1
    const P = joint(['X', 'Y'], [[[T, T], 3 / 5], [[T, F], 1 / 5], [[F, T], a], [[F, F], b]]);
    if (isIndependent(['X', 'Y'], P)) found.push(P);
  }
  assert.equal(found.length, 1);
  const P = found[0];
  close(sum([...P.prob.values()]), 1);
  close(enumerateJointAsk('X', { Y: T }, P).get(T), enumerateJointAsk('X', {}, P).get(T));
});

// 4e/12/UXYS
test('ch4e12_ex5: the marginals of X and Y from four entries of an independent joint', () => {
  const given = { '1,1': 1 / 4, '1,2': 1 / 16, '2,1': 1 / 6, '2,2': 1 / 24 };
  const x3 = 1 / 6;
  const ratio = given['1,1'] / given['2,1']; // P(X=1) / P(X=2)
  const x2 = (1 - x3) / (ratio + 1);
  const PX = { 1: ratio * x2, 2: x2, 3: x3 };
  const PY = { 1: given['1,1'] / PX[1], 2: given['1,2'] / PX[1] };
  PY[3] = 1 - PY[1] - PY[2];
  // as in the authors' answer
  [1 / 2, 1 / 3, 1 / 6].forEach((p, i) => close(PX[i + 1], p, 1e-12));
  [1 / 2, 1 / 8, 3 / 8].forEach((p, i) => close(PY[i + 1], p, 1e-12));
  const P = joint(['X', 'Y'], [1, 2, 3].flatMap((x) => [1, 2, 3].map((y) => [[x, y], PX[x] * PY[y]])));
  for (const [k, v] of Object.entries(given)) close(P.get(k.split(',').map(Number)), v, 1e-12);
  assert.ok(isIndependent(['X', 'Y'], P));
  [[1, 3], [2, 3], [3, 1], [3, 2], [3, 3]].forEach((xy, i) => close(P.get(xy), [3 / 16, 1 / 8, 1 / 12, 1 / 48, 1 / 16][i], 1e-12));
});

// 4e/12/UAIB
test('ch4e12_ex6: the missing entries that give the independences asked', () => {
  const grid = range(101).map((k) => k / 100);
  // (a) A and B independent, the table summing to 1
  const found = [];
  for (const x of grid) {
    const y = 3 / 5 - x;
    const P = joint(['A', 'B'], [[[0, 0], 1 / 10], [[0, 1], 3 / 10], [[1, 0], x], [[1, 1], y]]);
    if (y >= 0 && isIndependent(['A', 'B'], P)) found.push(P);
  }
  assert.ok(found.length === 1);
  close(sum([...found[0].prob.values()]), 1);
  // (b) B and C independent given A, the table summing to 1: x fixes the slice A = 0, and then y
  // (with z = what is left) the slice A = 1
  const known = { '0,0,0': 1 / 100, '0,0,1': 2 / 100, '0,1,0': 3 / 100, '1,0,0': 1 / 100, '1,0,1': 1 / 10 };
  const independentSlice = (cells) => cells.every(([, p]) => p > 0) && isIndependent(['B', 'C'], joint(['B', 'C'], cells));
  const xs = grid.filter((x) => independentSlice([[[0, 0], known['0,0,0']], [[0, 1], known['0,0,1']],
    [[1, 0], known['0,1,0']], [[1, 1], x]]));
  assert.equal(xs.length, 1);
  const left = 1 - sum(Object.values(known)) - xs[0];
  const ys = grid.filter((y) => independentSlice([[[0, 0], known['1,0,0']], [[0, 1], known['1,0,1']],
    [[1, 0], y], [[1, 1], left - y]]));
  assert.equal(ys.length, 1);
  const P = joint(['A', 'B', 'C'], [...Object.entries(known).map(([k, p]) => [k.split(',').map(Number), p]),
    [[0, 1, 1], xs[0]], [[1, 1, 0], ys[0]], [[1, 1, 1], left - ys[0]]]);
  close(sum([...P.prob.values()]), 1);
  // the events of independentGiven are Boolean, so the slices of A = 0 and A = 1 are checked here
  for (const a of [0, 1]) {
    const S = joint(['B', 'C'], [0, 1].flatMap((b) => [0, 1].map((c) => [[b, c], P.get([a, b, c]) / prob(P, { A: a })])));
    assert.ok(isIndependent(['B', 'C'], S));
  }
});

// 4e/12/UTAB
test('ch4e12_ex7: the chain A -> B -> C -> D, by its joint, enumeration and elimination', () => {
  const chain = new BayesNet([['A', '', 0.8], ['B', 'A', { true: 0.9, false: 0.6 }], ['C', 'B', { true: 0.8, false: 0.8 }],
    ['D', 'C', { true: 0.25, false: 0.5 }]]);
  const P = netJoint(chain);
  // (a), (b) the chain rule and the sum over A, by enumeration, match the joint
  assert.ok(isClose(prob(P, { A: T, B: F }), enumerationAsk('A', {}, chain).get(T) * enumerationAsk('B', { A: T }, chain).get(F)));
  assert.ok(isClose(prob(P, { B: T }), enumerationAsk('B', {}, chain).get(T)));
  // (d) with the independences of the chain, the joint is the product of the CPTs
  const e = { A: T, B: F, C: T, D: T };
  assert.ok(isClose(prob(P, e), prod(chain.nodes.map((n, i) => n.p([T, F, T, T][i], e)))));
  for (const ev of [{}, { D: T }, { A: T, D: F }]) {
    assert.ok([T, F].every((v) => isClose(enumerationAsk('C', ev, chain).get(v), eliminationAsk('C', ev, chain).get(v))));
  }
});

// 4e/12/UTFA
test('ch4e12_ex8: the identities true for every joint of A, B, C', () => {
  const rng = new RNG(8);
  const P = randomJoint(['A', 'B', 'C'], rng);
  const p = (...names) => (e) => prob(P, pick(e, names));
  const c = (names, given) => (e) => cond(P, pick(e, names), pick(e, given));
  const times = (...fs) => (e) => prod(fs.map((f) => f(e)));
  const ABC = p('A', 'B', 'C');
  const identities = {
    i: [p('A', 'B'), times(p('A'), p('B'))],
    ii: [c('A', 'B'), times(p('A'), p('B'))],
    iii: [p('A', 'B'), (e) => p('A')(e) * p('B')(e) - c('A', 'B')(e)],
    iv: [ABC, times(c('A', 'BC'), c('B', 'C'), p('C'))],
    v: [ABC, times(c('C', 'AB'), p('A'), p('B'))],
    vi: [ABC, times(c('A', 'B'), c('B', 'C'), p('C'))],
    vii: [ABC, times(c('A', 'BC'), c('B', 'AC'), c('C', 'AB'))],
    viii: [ABC, times(c('CB', 'A'), p('A'))],
    ix: [ABC, times(c('C', 'AB'), p('A', 'B'))],
    x: [p('A', 'B'), (e) => sum([T, F].map((v) => cond(P, { A: e.A }, { B: e.B, C: v }) * cond(P, { B: e.B }, { C: v }) * prob(P, { C: v })))],
  };
  // as in the authors' answer
  assert.deepEqual(Object.keys(identities).filter((k) => holds(P, ...identities[k])).sort(), ['iv', 'ix', 'viii', 'x']);
  // (vii): the product is P(A,B,C)^3 / (P(A,B) P(A,C) P(B,C)); the authors' answer writes
  // 3 P(A,B,C) in the numerator
  assert.ok(holds(P, identities.vii[1], (e) => ABC(e) ** 3 / (p('A', 'B')(e) * p('A', 'C')(e) * p('B', 'C')(e))));
  // (xi) true, as in the authors' answer; (xii) and (xiii) are true as well (the authors' answer
  // says false): Y independent of (X, Z), or all three independent, gives X independent of Y given Z
  for (const scopes of [[['X', 'Z'], ['Y', 'Z']], [['X', 'Z'], ['Y']], [['X'], ['Y'], ['Z']]]) {
    assert.ok(independentGiven(randomJoint(['X', 'Y', 'Z'], rng, scopes), 'X', 'Y', ['Z']));
  }
  assert.ok(!independentGiven(randomJoint(['X', 'Y', 'Z'], rng), 'X', 'Y', ['Z']));
});

// 4e/12/UABC
test('ch4e12_ex9: the distributions built from factors have the independences assumed', () => {
  const rng = new RNG(9);
  // the distributions of (a), (b) and (e) built from factors satisfy their assumptions, which
  // isIndependent recognizes, and a generic joint does not
  const a = randomJoint(['A', 'B', 'C'], rng, [['A'], ['B', 'C']]);
  assert.ok(independentGiven(a, 'A', 'B', ['C']));
  assert.ok(isIndependent(['A', 'C'], joint(['A', 'C'], bools(2).map(([x, z]) => [[x, z], prob(a, { A: x, C: z })]))));
  const b = randomJoint(['A', 'B', 'C'], rng, [['A', 'C'], ['B', 'C']]);
  assert.ok(independentGiven(b, 'A', 'B', ['C']));
  const generic = randomJoint(['A', 'B', 'C'], rng);
  assert.ok(!independentGiven(generic, 'A', 'B', ['C']));
  assert.ok(!independentGiven(generic, 'A', 'B', []));
  // every conditional distribution of the generic joint sums to 1 over its own variable
  for (const given of events(['B', 'C'])) assert.ok(isClose(sum([T, F].map((v) => cond(generic, { A: v }, given))), 1));
});

// 4e/12/UEQV
test('ch4e12_ex10: P(B | A, C) and P(C) from the given conditionals', () => {
  const rng = new RNG(10);
  const P = randomJoint(['A', 'B', 'C'], rng);
  const p = (event, given = {}) => cond(P, event, given);
  // (b) P(B | A, C) from P(A), P(B | A), P(C | A, B), as in the authors' answer
  const b = (e) => {
    const term = (v) => p({ A: e.A }) * p({ B: v }, { A: e.A }) * p({ C: e.C }, { A: e.A, B: v });
    return term(e.B) / sum([T, F].map(term));
  };
  assert.ok(holds(P, (e) => p({ B: e.B }, { A: e.A, C: e.C }), b));
  // (c) with A and B independent, P(C) = sum_a P(a | B) P(C | a), as in the authors' answer
  const Q = randomNetJoint([['A', ''], ['B', ''], ['C', 'A B']], rng);
  assert.ok(holds(Q, (e) => prob(Q, { C: e.C }),
    (e) => sum([T, F].map((v) => cond(Q, { A: v }, { B: e.B }) * cond(Q, { C: e.C }, { A: v })))));
});

// 4e/12/USRV
test('ch4e12_ex11: the independences of a chain, a fork and a collider', () => {
  const rng = new RNG(11);
  // distributions with the independences of a chain, a fork and a collider: isIndependent tells
  // which of them hold, and none holds on a generic joint
  const chain = randomJoint(['A', 'B', 'C'], rng, [['A', 'B'], ['B', 'C']]);
  const collider = randomNetJoint([['A', ''], ['C', ''], ['B', 'A C']], rng);
  const generic = randomJoint(['A', 'B', 'C'], rng);
  assert.ok(independentGiven(chain, 'A', 'C', ['B']));
  assert.ok(!independentGiven(chain, 'A', 'C', []));
  assert.ok(independentGiven(collider, 'A', 'C', []));
  assert.ok(!independentGiven(collider, 'A', 'C', ['B']));
  assert.ok(!independentGiven(generic, 'A', 'C', ['B']));
  assert.ok(!independentGiven(generic, 'A', 'C', []));
});

// 4e/12/USPT
test('ch4e12_ex12: P(B | D), P(A) and P(A | D) from the chain rule', () => {
  const rng = new RNG(12);
  const P = randomJoint(['A', 'B', 'C', 'D'], rng);
  const p = (event, given = {}) => cond(P, event, given);
  // (i) P(b | D), (ii) P(A), (iii) P(A | D), as in the authors' answer
  assert.ok(holds(P, (e) => sum([T, F].map((a) => p({ A: a }, { D: e.D }) * p({ B: e.B }, { A: a, D: e.D }))),
    (e) => p({ B: e.B }, { D: e.D })));
  assert.ok(holds(P, (e) => sum(bools(3).map(([b, c, d]) => p({ A: e.A }) * p({ B: b }, { A: e.A })
    * p({ C: c }, { A: e.A, B: b }) * p({ D: d }, { A: e.A, B: b, C: c }))), (e) => p({ A: e.A })));
  const ratio = (e) => {
    const num = (a) => sum([T, F].map((b) => p({ A: a }, { B: b, D: e.D }) * p({ B: b }, { D: e.D }) * p({ D: e.D })));
    return num(e.A) / sum([T, F].map(num));
  };
  assert.ok(holds(P, ratio, (e) => p({ A: e.A }, { D: e.D })));
});

// 4e/12/UFPM
test('ch4e12_ex13: the friendly night and the fuzzy attic', () => {
  // (a) Friendly -> Night
  let net = new BayesNet([['Friendly', '', 0.75], ['Night', 'Friendly', { true: 1 - 0.9, false: 1.0 }]]);
  const posterior = enumerationAsk('Friendly', { Night: T }, net);
  assert.ok(isClose(posterior.get(T), eliminationAsk('Friendly', { Night: T }, net).get(T)));
  assert.ok(isClose(posterior.get(T) + posterior.get(F), 1));
  // (b) Attic -> Fuzzy: the P(fuzzy | basement) that gives P(fuzzy) = 0.8, by search
  const found = [];
  for (let k = 0; k <= 100; k++) {
    net = new BayesNet([['Attic', '', 0.5], ['Fuzzy', 'Attic', { true: 1.0, false: k / 100 }]]);
    if (isClose(enumerationAsk('Fuzzy', {}, net).get(T), 0.8)) found.push(net);
  }
  assert.equal(found.length, 1);
  assert.ok(isClose(enumerationAsk('Fuzzy', { Attic: T }, found[0]).get(T), 1));
});

// 4e/12/UBRV2
test('ch4e12_ex14: P(b | not a) that gives P(b) = 3/4', () => {
  const x = (3 / 4 - 1 * (1 / 2)) / (1 / 2);
  assert.equal(x, 1 / 2); // as in the authors' answer
  const net = new BayesNet([['A', '', 0.5], ['B', 'A', { true: 1.0, false: x }]]);
  assert.ok(isClose(enumerationAsk('B', {}, net).get(T), 0.75));
});

// 4e/12/UHHT
test('ch4e12_ex15: the posterior of the third coin after heads, heads, tails', () => {
  const heads = { 1: 0.5, 2: 0.25, 3: 0.75 };
  const flips = [1, 2, 3].map((i) => [`Flip${i}`, 'Coin', [...'HT'],
    Object.fromEntries(Object.entries(heads).map(([c, h]) => [c, [h, 1 - h]]))]);
  const net = new DiscreteBayesNet([['Coin', '', [1, 2, 3], { '': [1 / 3, 1 / 3, 1 / 3] }], ...flips]);
  const evidence = { Flip1: 'H', Flip2: 'H', Flip3: 'T' };
  assert.ok(isClose(enumerationAsk('Coin', evidence, net).get(3), 9 / 20)); // as in the authors' answer
  assert.ok(isClose(eliminationAsk('Coin', evidence, net).get(3), 9 / 20));
});

function fishing() {
  return new DiscreteBayesNet([
    ['F', '', [T, F], { '': { true: 0.1, false: 0.9 } }],
    ['W', 'F', [T, F], { true: { true: 0.2, false: 0.8 }, false: { true: 0.5, false: 0.5 } }],
    ['C', 'F', ['none', 'some', 'lots'], { true: [0.3, 0.4, 0.3], false: [0.7, 0.2, 0.1] }],
    ['R', 'F', [T, F], { true: { true: 0.1, false: 0.9 }, false: { true: 0.4, false: 0.6 } }]]);
}

// 4e/12/FISH
test('ch4e12_ex17: the posterior of a good fishing day', () => {
  const net = fishing();
  const goodDay = (r, c, w) => enumerationAsk('F', { R: r, C: c, W: w }, net).get(T);
  const round4 = (x) => Math.round(x * 1e4) / 1e4;
  // (i) and (ii) as in the authors' answer, which rounds them to .005 and .4
  assert.equal(round4(goodDay(T, 'none', T)), 0.0047);
  assert.equal(round4(goodDay(F, 'lots', F)), 0.4444);
  // (iii) the authors' answer gives .04, taking P(R = true | F = false) = .9 for .4
  assert.equal(round4(goodDay(T, 'some', F)), 0.0816);
  // (b) P(R) and P(R | C, W) as sums over F, as in the authors' answer
  const pf = new Map([[T, 0.1], [F, 0.9]]), pr = new Map([[T, 0.1], [F, 0.4]]);
  assert.ok(isClose(enumerationAsk('R', {}, net).get(T), sum([T, F].map((f) => pr.get(f) * pf.get(f)))));
  const pc = new Map([[T, 0.4], [F, 0.2]]);
  const pw = new Map([[T, 0.8], [F, 0.5]]); // P(W = false | F)
  assert.ok(isClose(enumerationAsk('R', { C: 'some', W: F }, net).get(T),
    sum([T, F].map((f) => pf.get(f) * pr.get(f) * pc.get(f) * pw.get(f))) / sum([T, F].map((f) => pf.get(f) * pc.get(f) * pw.get(f)))));
});
