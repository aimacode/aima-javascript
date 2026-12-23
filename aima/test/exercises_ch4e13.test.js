import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expr, plTrue, propSymbols } from '../logic.js';
import {
  RNG, BayesNet, DecisionNetwork, DiscreteBayesNet, Factor, JointProbDist, consistentWith, dSeparated, eliminationAsk,
  enumerateJoint, enumerationAsk, gibbsAsk, isIndependent, likelihoodWeighting, markovBlanket, priorSample,
  rejectionSampling,
} from '../probability.js';
import { Problem, uniformCostSearch } from '../search.js';

const T = true, F = false;
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const prod = (xs) => xs.reduce((a, b) => a * b, 1);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const isClose = (a, b, tol = 1e-9) => Math.abs(a - b) <= Math.max(tol * Math.max(Math.abs(a), Math.abs(b)), tol);
const round = (x, k) => Math.round(x * 10 ** k) / 10 ** k;
const sorted = (xs) => [...xs].sort();

/** All the assignments of true and false to n variables, true first. */
const bools = (n) => range(0, 2 ** n).map((m) => range(0, n).map((k) => !((m >> (n - 1 - k)) & 1)));
const zip = (names, values) => Object.fromEntries([...names].map((v, i) => [v, values[i]]));

function* combinations(xs, k, start = 0) {
  if (k === 0) { yield []; return; }
  for (let i = start; i <= xs.length - k; i++) for (const c of combinations(xs, k - 1, i + 1)) yield [xs[i], ...c];
}

function* permutations(xs, k = xs.length) {
  if (k === 0) { yield []; return; }
  for (let i = 0; i < xs.length; i++) {
    for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)], k - 1)) yield [xs[i], ...p];
  }
}

/** The cartesian product of xs with itself, n times. */
const power = (xs, n) => range(0, n).reduce((acc) => acc.flatMap((p) => xs.map((x) => [...p, x])), [[]]);

// helpers _____________________________________________________________________

/** A BayesNet with the edges 'A->B C->B ...' (and the isolated nodes), its CPTs taken from cpts or
 * else drawn from rng; the nodes are added parents first. */
function dag(edges, nodes = '', rng = null, cpts = null) {
  const pairs = edges.split(' ').filter(Boolean).map((e) => e.split('->'));
  const names = [];
  for (const v of [...pairs.flat(), ...nodes.split(' ').filter(Boolean)]) if (!names.includes(v)) names.push(v);
  const parents = Object.fromEntries(names.map((v) => [v, pairs.filter(([, b]) => b === v).map(([a]) => a)]));
  rng = rng || new RNG(0);
  const order = [];
  while (order.length < names.length) {
    const ready = names.filter((v) => !order.includes(v) && parents[v].every((p) => order.includes(p)));
    if (!ready.length) throw new Error(`the edges make a cycle: ${edges}`);
    order.push(...ready);
  }
  return new BayesNet(order.map((v) => {
    const cpt = cpts && v in cpts ? cpts[v]
      : parents[v].length ? Object.fromEntries(bools(parents[v].length).map((k) => [k.join(','), rng.uniform(0.1, 0.9)]))
        : rng.uniform(0.1, 0.9);
    return [v, parents[v].join(' '), cpt];
  }));
}

const edgesOf = (bn) => new Set(bn.nodes.flatMap((n) => n.parents.map((p) => `${p}->${n.variable}`)));

/** Every [X, Y, Z] with X before Y in variables and Z a subset of the others, each Z extended with
 * the variables of given. */
function statements(variables, given = []) {
  const result = [];
  for (const [X, Y] of combinations(variables, 2)) {
    const rest = variables.filter((v) => v !== X && v !== Y);
    for (let k = 0; k <= rest.length; k++) for (const Z of combinations(rest, k)) result.push([X, Y, [...Z, ...given]]);
  }
  return result;
}

/** The [X, Y, Z] over variables (all of bn's by default) that bn's structure asserts by
 * d-separation, as strings; the variables of given are added to every Z. */
function independences(bn, variables = null, given = []) {
  variables = sorted(variables || bn.variables);
  return new Set(statements(variables, given).filter(([X, Y, Z]) => dSeparated(bn, X, Y, Z))
    .map(([X, Y, Z]) => `${X}|${Y}|${Z.slice(0, Z.length - given.length).join('')}`));
}

const subset = (a, b) => [...a].every((x) => b.has(x));

/** Whether G can represent every distribution of H: G asserts no independence that H does not. */
const canRepresent = (G, H, variables = null, given = []) => subset(independences(G, variables), independences(H, variables, given));

/** The joint distribution of bn as a JointProbDist. */
function joint(bn) {
  const P = new JointProbDist(bn.variables);
  for (const values of bools(bn.variables.length)) {
    const e = zip(bn.variables, values);
    P.set(values, prod(bn.nodes.map((n) => n.p(e[n.variable], e))));
  }
  return P;
}

const prob = (P, event) => enumerateJoint(P.variables.filter((v) => !(v in event)), { ...event }, P);

/** Whether X and Y are independent given Z in the JointProbDist P, by isIndependent on each slice
 * of P with the values of Z fixed. */
function independent(P, X, Y, Z = []) {
  for (const zs of bools(Z.length)) {
    const z = zip(Z, zs);
    const S = new JointProbDist([X, Y]);
    for (const [x, y] of bools(2)) S.set([x, y], prob(P, { [X]: x, [Y]: y, ...z }) / prob(P, z));
    if (!isIndependent([X, Y], S)) return false;
  }
  return true;
}

/** Whether P factorizes as the product of its conditionals P(X | parents in G). */
function fits(G, P) {
  const parents = Object.fromEntries(G.nodes.map((n) => [n.variable, n.parents]));
  return bools(P.variables.length).every((values) => {
    const e = zip(P.variables, values);
    const q = prod(Object.keys(parents).map((X) => prob(P, zip([X, ...parents[X]], [X, ...parents[X]].map((v) => e[v])))
      / prob(P, zip(parents[X], parents[X].map((v) => e[v])))));
    return isClose(P.get(values), q);
  });
}

const pick = (e, names) => Object.fromEntries([...names].map((v) => [v, e[v]]));

// 4e/13/DAGS
const DAGS = { 1: '', 2: 'A->C', 3: 'B->A B->C', 4: 'A->B A->C B->C', 5: 'A->B B->C', 6: 'A->B C->B' };

test('ch4e13_ex2: d-separation and fitting the CPTs agree on which graphs represent the net', () => {
  const rng = new RNG(2);
  for (const given of ['C->B C->A B->A', 'A->B B->C']) {
    const H = dag(given, '', rng), P = joint(H);
    const byDsep = Object.keys(DAGS).filter((g) => canRepresent(dag(DAGS[g], 'A B C'), H));
    // d-separation and fitting the CPTs of the graph to a generic P agree
    assert.deepEqual(byDsep, Object.keys(DAGS).filter((g) => fits(dag(DAGS[g], 'A B C'), P)));
  }
});

/** Whether G satisfies ok and loses it when any one of its edges is removed. */
function minimal(G, ok) {
  if (!ok(G)) return false;
  const edges = edgesOf(G);
  for (const edge of edges) {
    const rest = [...edges].filter((e) => e !== edge).join(' ');
    if (ok(dag(rest, G.variables.join(' ')))) return false;
  }
  return true;
}

// 4e/13/ABDE
test('ch4e13_ex3: the minimal nets of the marginal and of the conditionals', () => {
  const rng = new RNG(3);
  const N = dag('A->C B->C C->D C->E', '', rng), P = joint(N);
  // (a) P(A, B, D, E), (b) given A = a, (c) given D = d, E = e: the nets of the authors' answer
  // represent it and no edge can be removed
  const marginal = dag('A->D A->E B->D B->E D->E');
  assert.ok(minimal(marginal, (G) => canRepresent(G, N, [...'ABDE'])));
  const Q = new JointProbDist([...'ABDE']);
  for (const values of bools(4)) Q.set(values, prob(P, zip('ABDE', values)));
  assert.ok(fits(marginal, Q));
  assert.ok(minimal(dag('B->C C->D C->E'), (G) => canRepresent(G, N, [...'BCDE'], ['A'])));
  assert.ok(minimal(dag('A->B A->C B->C'), (G) => canRepresent(G, N, [...'ABC'], ['D', 'E'])));
});

const RMVE = [['A->D B->D B->F C->F D->E E->F', [['A', 'B', 'F'], ['A', 'F', 'D'], ['B', 'C', '']]],
  ['A->B A->D B->C B->D B->E C->E C->F D->E E->F', [['A', 'D', 'B'], ['A', 'F', 'C'], ['C', 'D', 'B']]]];

const nodesOf = (edges) => [...new Set(edges.split(' ').flatMap((e) => e.split('->')))].join(' ');
const without = (edges, cut) => edges.split(' ').filter((e) => !cut.has(e)).join(' ');

/** The smallest sets of edges whose removal makes every relation [X, Y, Z] hold. */
function removals(edges, relations) {
  const list = edges.split(' '), nodes = nodesOf(edges);
  for (let k = 0; k <= list.length; k++) {
    const found = [...combinations(list, k)].map((c) => new Set(c))
      .filter((cut) => relations.every(([X, Y, Z]) => dSeparated(dag(without(edges, cut), nodes), X, Y, [...Z])));
    if (found.length) return found;
  }
  return null;
}

// 4e/13/RMVE
test('ch4e13_ex4: the fewest edges to remove for the independences asked', () => {
  const rng = new RNG(4);
  for (const [edges, relations] of RMVE) {
    const nodes = nodesOf(edges);
    for (const cut of removals(edges, relations)) {
      const P = joint(dag(without(edges, cut), nodes, rng));
      // the relations hold in the numbers too
      assert.ok(relations.every(([X, Y, Z]) => independent(P, X, Y, [...Z])));
      // and no smaller cut would do
      for (const c of cut) {
        const smaller = without(edges, new Set([...cut].filter((x) => x !== c)));
        assert.ok(!relations.every(([X, Y, Z]) => dSeparated(dag(smaller, nodes), X, Y, [...Z])));
      }
    }
  }
});

const reverse = (edges) => edges.split(' ').map((e) => e.split('->').reverse().join('->')).join(' ');

function acyclic(edges) {
  const pairs = edges.split(' ').filter(Boolean).map((e) => e.split('->'));
  const nodes = new Set(pairs.flat()), done = new Set();
  while (done.size < nodes.size) {
    const ready = [...nodes].filter((v) => !done.has(v) && pairs.every(([a, b]) => b !== v || done.has(a)));
    if (!ready.length) return false;
    ready.forEach((v) => done.add(v));
  }
  return true;
}

/** The fewest arrows to add to the reversed net so that it can represent every distribution of the
 * original one. */
function fewestArrows(original, nodes) {
  const target = independences(dag(original, nodes));
  const reversedEdges = reverse(original), rev = reversedEdges.split(' ');
  const candidates = [...permutations(nodes.split(' '), 2)].map(([a, b]) => [`${a}->${b}`, `${b}->${a}`])
    .filter(([ab, ba]) => !rev.includes(ab) && !rev.includes(ba)).map(([ab]) => ab);
  for (let k = 0; k <= candidates.length; k++) {
    for (const extra of combinations(candidates, k)) {
      const edges = [reversedEdges, ...extra].join(' ');
      if (acyclic(edges) && subset(independences(dag(edges, nodes)), target)) return k;
    }
  }
  return null;
}

// 4e/13/REVB
test('ch4e13_ex5: reversing the arrows needs the arrows of the authors\' answer', () => {
  const pairs = [['A->B', 'A B C', 'B->A'], ['A->B C->B', 'A B C', 'B->A B->C A->C'],
    ['D->A B->D B->E B->C', 'A B C D E', 'A->D D->B E->B C->B D->C D->E E->C']];
  for (const [original, nodes, answer] of pairs) {
    // the nets of the authors' answer can represent the original, with the fewest arrows
    assert.ok(canRepresent(dag(answer, nodes), dag(original, nodes)));
    assert.equal(fewestArrows(original, nodes), answer.split(' ').length - original.split(' ').length);
  }
});

/** Every DAG over nodes, as a string of edges, fewest edges first. */
function allDags(nodes) {
  const pairs = [...combinations(nodes.split(' '), 2)];
  const found = power([null, 0, 1], pairs.length)
    .map((choice) => pairs.map(([a, b], i) => (choice[i] === null ? null : choice[i] === 0 ? `${a}->${b}` : `${b}->${a}`))
      .filter(Boolean).join(' '))
    .filter(acyclic);
  const count = (e) => e.split(' ').filter(Boolean).length;
  return found.map((e, i) => [e, i]).sort((a, b) => count(a[0]) - count(b[0]) || a[1] - b[1]).map(([e]) => e);
}

const satisfies = (G, holds, fails) => holds.every(([X, Y, Z]) => dSeparated(G, X, Y, [...Z]))
  && !fails.some(([X, Y, Z]) => dSeparated(G, X, Y, [...Z]));

// 4e/13/MINB
test('ch4e13_ex6: the structures with the fewest arrows that meet the constraints', () => {
  const rng = new RNG(6);
  const parts = [['A B C', [['A', 'B', '']], [['A', 'B', 'C']]],
    ['A B C D', [['A', 'D', 'C'], ['A', 'B', ''], ['B', 'C', '']], [['A', 'B', 'D']]],
    ['A B C D', [['A', 'B', ''], ['C', 'D', 'AB']], [['C', 'D', 'A'], ['C', 'D', 'B']]]];
  const count = (e) => e.split(' ').filter(Boolean).length;
  for (const [nodes, holds, fails] of parts) {
    const good = allDags(nodes).filter((e) => satisfies(dag(e, nodes), holds, fails));
    const fewest = good.length ? good.filter((e) => count(e) === count(good[0])) : [];
    // each structure with the fewest arrows meets the constraints in the numbers too
    for (const edges of fewest) {
      const P = joint(dag(edges, nodes, rng));
      assert.ok(holds.every(([X, Y, Z]) => independent(P, X, Y, [...Z])));
      assert.ok(!fails.some(([X, Y, Z]) => independent(P, X, Y, [...Z])));
    }
  }
});

/** P(cls | e) under the naive Bayes model with the class prior and the P(feature | cls) of P, the
 * features in flat given the same conditional for both classes. */
function naiveBayesPosterior(P, cls, features, e, flat = '') {
  const scores = [T, F].map((c) => {
    let score = prob(P, { [cls]: c });
    for (const f of features) score *= flat.includes(f) ? 0.5 : prob(P, { [f]: e[f], [cls]: c }) / prob(P, { [cls]: c });
    return score;
  });
  return scores[0] / sum(scores);
}

// 4e/13/BFSH
test('ch4e13_ex7: naive Bayes with a flat feature, and where it fails', () => {
  const rng = new RNG(7);
  const first = dag('F->W F->C W->R', '', rng);
  const second = dag('F->A F->B A->W B->R B->C', '', rng);
  // (a) the naive Bayes assumption fails, but P(F | W, C, R) = P(F | W, C), so naive Bayes with a
  // flat P(R | F) gives the true posterior, as in the authors' answer
  assert.ok(!dSeparated(first, 'W', 'R', 'F'));
  assert.ok(dSeparated(first, 'F', 'R', ['W', 'C']));
  const P = joint(first);
  for (const [w, c, r] of bools(3)) {
    const e = { W: w, C: c, R: r };
    assert.ok(isClose(enumerationAsk('F', e, first).get(T), naiveBayesPosterior(P, 'F', 'WCR', e, 'R')));
  }
  // (b) R and C are dependent given F, and naive Bayes cannot represent the posterior
  assert.ok(!dSeparated(second, 'R', 'C', 'F'));
  const Q = new JointProbDist(['F', 'W', 'C', 'R']), PQ = joint(second);
  for (const values of bools(4)) Q.set(values, prob(PQ, zip('FWCR', values)));
  assert.ok(bools(3).some(([w, c, r]) => ['', 'W', 'C', 'R'].some((flat) => {
    const e = { W: w, C: c, R: r };
    return !isClose(enumerationAsk('F', e, second).get(T), naiveBayesPosterior(Q, 'F', 'WCR', e, flat));
  })));
});

// 4e/13/MRBL
test('ch4e13_ex8: given its Markov blanket, removing Y changes no other posterior', () => {
  const rng = new RNG(8);
  const edges = 'A->B A->Y Y->C B->C Y->D E->D D->F C->G';
  const net = dag(edges, '', rng);
  const blanket = sorted(markovBlanket(net, 'Y'));
  const others = net.variables.filter((v) => !blanket.includes(v) && v !== 'Y');
  // without Y, its children's CPTs (now given fewer parents) reset at random
  const cpts = Object.fromEntries(net.nodes.filter((n) => n.variable !== 'Y' && !n.parents.includes('Y')).map((n) => [n.variable, n.cpt]));
  const reduced = dag(edges.split(' ').filter((e) => !e.includes('Y')).join(' '), 'Y', rng, cpts);
  for (const values of bools(blanket.length)) {
    const mb = zip(blanket, values);
    for (const X of others) assert.ok(isClose(enumerationAsk(X, mb, net).get(T), enumerationAsk(X, mb, reduced).get(T)));
  }
});

// 4e/13/BNCI
test('ch4e13_ex10: d-separation and the numbers of a generic net agree', () => {
  const net = dag('A->B A->C B->D B->F C->D D->E', '', new RNG(10)), P = joint(net);
  for (const [X, Y, Z] of [['A', 'E', ''], ['B', 'C', 'A'], ['F', 'C', 'A'], ['B', 'C', 'AE']]) {
    // d-separation and the numbers of a generic net agree
    assert.equal(dSeparated(net, X, Y, [...Z]), independent(P, X, Y, [...Z]));
  }
});

// 4e/13/CIBN
test('ch4e13_ex11: only the last independence is guaranteed by the net', () => {
  const net = dag('A->B A->C B->D C->D C->F D->F D->E E->G F->H', '', new RNG(11));
  const queries = [['B', 'C', ''], ['B', 'C', 'G'], ['B', 'C', 'H'], ['A', 'D', 'G'], ['A', 'D', 'H'], ['B', 'C', 'AF'],
    ['F', 'B', 'DA'], ['F', 'B', 'DC']];
  // only (viii) is guaranteed, the rest undetermined, as in the authors' answer
  assert.deepEqual(queries.map(([X, Y, Z]) => dSeparated(net, X, Y, [...Z])), [F, F, F, F, F, F, F, T]);
});

// 4e/13/TFBN
test('ch4e13_ex12: d-separation agrees with variable elimination on a generic net', () => {
  const net = dag('A->D A->E B->D B->E B->F C->E C->F D->G D->H E->G E->H E->K F->H F->K', '', new RNG(12));
  const queries = [['A', 'C', ''], ['A', 'C', 'E'], ['A', 'C', 'G'], ['A', 'K', ''], ['A', 'G', 'DEF'], ['A', 'B', 'DEF'],
    ['A', 'C', 'DFK'], ['A', 'G', 'D']];
  for (const [X, Y, Z] of queries) {
    // d-separation agrees with variable elimination on a generic net
    const same = bools(Z.length).map((zs) => {
      const e = zip(Z, zs);
      return isClose(eliminationAsk(X, { ...e, [Y]: T }, net).get(T), eliminationAsk(X, { ...e, [Y]: F }, net).get(T));
    });
    if (dSeparated(net, X, Y, [...Z])) assert.ok(same.every(Boolean));
    else assert.ok(same.some((s) => !s));
  }
});

// 4e/13/BNNT
test('ch4e13_ex13: the factorizations of the chain X -> Y -> Z', () => {
  const P = joint(dag('X->Y Y->Z', '', new RNG(13)));
  const c = (event, given = '') => (e) => prob(P, pick(e, event + given)) / prob(P, pick(e, given));
  const product = (...fs) => (e) => prod(fs.map((f) => f(e)));
  const factorizations = [product(c('X'), c('Y', 'X'), c('Z', 'XY')), product(c('X'), c('Y', 'X'), c('Z', 'Y')),
    product(c('X'), c('Y', 'Z'), c('Z', 'X')), product(c('Z'), c('Y', 'Z'), c('X', 'YZ')), product(c('Z'), c('Y', 'Z'), c('X', 'Y'))];
  // (i), (ii), (iv), (v) true and (iii) false, as in the authors' answer
  assert.deepEqual(factorizations.map((f) => bools(3).every((v) => isClose(f(zip('XYZ', v)), P.get(v)))), [T, T, F, T, T]);
});

// 4e/13/PRRV
test('ch4e13_ex14: the net B <- A -> C with the conditionals of P gives them back', () => {
  const rng = new RNG(14);
  const P = joint(dag('A->B A->C B->C', '', rng));
  // Q is the net B <- A -> C with the conditionals of P, and it gives them back
  const givenA = (P, X, a) => prob(P, { A: a, [X]: T }) / prob(P, { A: a });
  const makeQ = (P) => new BayesNet([['A', '', prob(P, { A: T })],
    ['B', 'A', { true: givenA(P, 'B', T), false: givenA(P, 'B', F) }],
    ['C', 'A', { true: givenA(P, 'C', T), false: givenA(P, 'C', F) }]]);
  const Q = makeQ(P);
  for (const a of [T, F]) {
    assert.ok(isClose(enumerationAsk('B', { A: a }, Q).get(T), givenA(P, 'B', a)));
    assert.ok(isClose(enumerationAsk('C', { A: a }, Q).get(T), givenA(P, 'C', a)));
  }
  assert.ok(independent(joint(Q), 'B', 'C', ['A']));
  // when B and C are independent given A in P as well, Q is P
  const P2 = joint(dag('A->B A->C', '', rng)), Q2 = joint(makeQ(P2));
  assert.ok(bools(3).every((v) => isClose(Q2.get(v), P2.get(v))));
});

const CDBV = { 1: 'X->Y Y->Z', 2: 'X->Z W->Y', 3: 'X->Y W->Y Z->Y', 4: 'Y->X W->X Z->W', 5: 'X->Y Z->W', 6: 'X->Y W->Z' };

// 4e/13/CDBV
test('ch4e13_ex15: the nets that can represent the tables, and the minimal ones', () => {
  // a joint consistent with the tables (1 is true): P(W) = .6 whatever X, and P(W | Z) fixes
  // P(Z = 0) = 2/3
  const net = new BayesNet([['X', '', 0.25], ['Y', 'X', { false: 0.7, true: 0.9 }], ['Z', '', 1 / 3], ['W', 'Z', { false: 0.8, true: 0.2 }]]);
  for (const x of [T, F]) assert.ok(isClose(enumerationAsk('W', { X: x }, net).get(T), 0.6));
  for (const [z, w] of [[F, 0.8], [T, 0.2]]) assert.ok(isClose(enumerationAsk('W', { Z: z }, net).get(T), w));
  const P = joint(net);
  // W is independent of X, and the dependences X-Y and W-Z are what a net must keep
  assert.ok(independent(P, 'W', 'X'));
  assert.ok(!independent(P, 'X', 'Y') && !independent(P, 'W', 'Z'));
  const ok = (G) => !dSeparated(G, 'X', 'Y') && !dSeparated(G, 'W', 'Z');
  // 4, 5, 6 can represent it, and 5, 6 are minimal, as in the authors' answer
  assert.deepEqual(Object.keys(CDBV).filter((g) => ok(dag(CDBV[g], 'W X Y Z'))).map(Number), [4, 5, 6]);
  assert.deepEqual(Object.keys(CDBV).filter((g) => minimal(dag(CDBV[g], 'W X Y Z'), ok)).map(Number), [5, 6]);
});

// 4e/13/ABCE
test('ch4e13_ex16: the labelings of the figure that meet the assertions', () => {
  // the figure: centre -> top right, centre -> bottom left, top right -> top left, top right -> D,
  // D -> bottom left, bottom left -> top left
  const rng = new RNG(16);
  const assertions = [['A', 'B', 'DE'], ['E', 'D', 'B'], ['E', 'C', 'AB'], ['C', 'D', 'AB']];
  const labelings = [];
  for (const [centre, tr, tl, bl] of permutations([...'ABCE'])) {
    const edges = [[centre, tr], [centre, bl], [tr, tl], [tr, 'D'], ['D', bl], [bl, tl]].map(([a, b]) => `${a}->${b}`).join(' ');
    if (assertions.every(([X, Y, Z]) => dSeparated(dag(edges), X, Y, [...Z]))) labelings.push(edges);
  }
  assert.ok(labelings.length);
  for (const edges of labelings) {
    const P = joint(dag(edges, '', rng));
    assert.ok(assertions.every(([X, Y, Z]) => independent(P, X, Y, [...Z])));
  }
});

/** The search problem of the authors' answer: a state is a node and the direction, 'up' (entered
 * from a child) or 'down' (entered from a parent), of an active trail from X; the goal is any
 * state at Y. */
class DSeparationProblem extends Problem {
  constructor(bn, X, Y, Z) {
    super([X, 'up']);
    this.Y = Y;
    this.Z = new Set(Z);
    this.parents = Object.fromEntries(bn.nodes.map((n) => [n.variable, n.parents]));
    this.children = Object.fromEntries(bn.variables.map((v) => [v, bn.variables.filter((w) => this.parents[w].includes(v))]));
    this.ancestors = new Set();
    const frontier = [...this.Z];
    while (frontier.length) {
      const v = frontier.pop();
      if (!this.ancestors.has(v)) { this.ancestors.add(v); frontier.push(...this.parents[v]); }
    }
  }
  actions([v, direction]) {
    const moves = [];
    if (!this.Z.has(v)) {
      if (direction === 'up') moves.push(...this.parents[v].map((p) => [p, 'up']));
      moves.push(...this.children[v].map((c) => [c, 'down']));
    } else if (direction === 'down') moves.push(...this.parents[v].map((p) => [p, 'up']));
    if (direction === 'down' && !this.Z.has(v) && this.ancestors.has(v)) moves.push(...this.parents[v].map((p) => [p, 'up']));
    return moves;
  }
  result(state, action) { return action; }
  goalTest(state) { return state[0] === this.Y && !this.Z.has(state[0]); }
}

// 4e/13/DSEP
test('ch4e13_ex17: d-separation, and the search problem that decides it', () => {
  const net = dag('A->B B->C B->D C->E C->F D->F D->G');
  // (a) as in the authors' answer
  assert.deepEqual([...'ACDFG'].filter((v) => dSeparated(net, 'E', v, ['B'])), ['A', 'D', 'G']);
  assert.deepEqual([...'ACDE'].filter((v) => dSeparated(net, 'G', v, ['B', 'F'])), ['A']);
  // (b) the search problem finds Y exactly when X and Y are not d-separated
  for (const [X, Y] of permutations(net.variables, 2)) {
    for (let k = 0; k < 3; k++) {
      for (const Z of combinations(net.variables.filter((v) => v !== X && v !== Y), k)) {
        assert.equal(uniformCostSearch(new DSeparationProblem(net, X, Y, Z)) === null, dSeparated(net, X, Y, Z));
      }
    }
  }
});

// 4e/13/MUMP
test('ch4e13_ex18: the mumps table, and d-separation on the second net', () => {
  // the CPTs of the figure: P(+i) = .8, P(+r) = .4, P(+m | I, R)
  const net = new BayesNet([['I', '', 0.8], ['R', '', 0.4], ['M', 'I R', { 'true,true': 0.0, 'true,false': 0.0, 'false,true': 0.7, 'false,false': 0.2 }]]);
  const P = joint(net);
  // (a) the rows given in the question, and the completed table sums to 1
  const given = [[[F, T, T], 0.056], [[F, T, F], 0.024], [[F, F, T], 0.024], [[F, F, F], 0.096]];
  for (const [[i, r, m], p] of given) assert.ok(isClose(P.get({ I: i, R: r, M: m }), p));
  assert.ok(isClose(sum([...P.prob.values()]), 1));
  // (b), (c) enumeration agrees with the sums over the table and with elimination
  assert.ok(isClose(enumerationAsk('M', {}, net).get(T), prob(P, { M: T })));
  assert.ok(isClose(enumerationAsk('R', { M: T }, net).get(T), prob(P, { R: T, M: T }) / prob(P, { M: T })));
  assert.ok(isClose(enumerationAsk('R', { M: T }, net).get(T), eliminationAsk('R', { M: T }, net).get(T)));
  // (d) on the net of the second figure, d-separation agrees with a generic net
  const big = dag('V->I V->R F->R I->M R->M', '', new RNG(18)), Q = joint(big);
  for (const [X, Y, Z] of [['V', 'M', 'IR'], ['V', 'M', 'R'], ['M', 'F', 'R'], ['V', 'F', ''], ['V', 'F', 'M'], ['V', 'F', 'I']]) {
    assert.equal(dSeparated(big, X, Y, [...Z]), independent(Q, X, Y, [...Z]));
  }
});

// 4e/13/NINE
test('ch4e13_ex19: what X31 is d-separated from on the 3 x 3 grid', () => {
  const edges = [];
  for (const i of [1, 2, 3]) for (const j of [1, 2]) edges.push(`X${i}${j}->X${i}${j + 1}`);
  for (const i of [1, 2]) for (const j of [1, 2, 3]) edges.push(`X${i}${j}->X${i + 1}${j}`);
  const net = dag(edges.join(' '));
  const others = net.variables.filter((v) => v !== 'X31');
  const separated = (Z) => sorted(others.filter((v) => !Z.includes(v) && dSeparated(net, 'X31', v, Z)));
  // as in the authors' answer (which marks (c) to be checked: it is right)
  assert.deepEqual(separated([]), []);
  assert.deepEqual(separated(['X11']), ['X12', 'X13']);
  assert.deepEqual(separated(['X11', 'X33']), []);
});

/** Every acyclic orientation of the undirected edges 'A-B B-C ...'. */
function* orientations(skeleton) {
  const pairs = skeleton.split(' ').map((e) => e.split('-'));
  for (const flips of power([0, 1], pairs.length)) {
    const edges = pairs.map(([a, b], i) => (flips[i] === 0 ? `${a}->${b}` : `${b}->${a}`)).join(' ');
    if (acyclic(edges)) yield edges;
  }
}

// 4e/13/EDGD
test('ch4e13_ex20: the orientations of the skeleton that meet the independences', () => {
  const rng = new RNG(20);
  const parts = [['A-B B-C C-D C-E B-F F-G G-H', [['D', 'G', ''], ['D', 'E', ''], ['H', 'F', '']], [['D', 'A', '']]],
    ['B-C C-D C-E B-F F-G G-C', [['D', 'F', ''], ['D', 'E', '']], [['D', 'G', '']]]];
  for (const [skeleton, holds, fails] of parts) {
    const found = [...orientations(skeleton)].filter((e) => satisfies(dag(e), holds, fails));
    assert.ok(found.length);
    for (const edges of found) {
      const P = joint(dag(edges, '', rng));
      assert.ok(holds.every(([X, Y, Z]) => independent(P, X, Y, [...Z])));
      assert.ok(!fails.some(([X, Y, Z]) => independent(P, X, Y, [...Z])));
    }
  }
});

const PABC = { 1: '', 2: 'A->B', 3: 'A->C', 4: 'C->A', 5: 'A->B A->C C->B', 6: 'A->B A->C', 7: 'A->C C->B', 8: 'B->C C->A' };

// 4e/13/PABC
test('ch4e13_ex21: the graphs where P(A, B) P(C) = P(A) P(B, C)', () => {
  const rng = new RNG(21), holds = [];
  for (const [g, edges] of Object.entries(PABC)) {
    const P = joint(dag(edges, 'A B C', rng));
    const numbers = bools(3).every(([a, b, c]) => isClose(prob(P, { A: a, B: b }) * prob(P, { C: c }), prob(P, { A: a }) * prob(P, { B: b, C: c })));
    // the equation holds exactly when B is independent of A and C
    assert.equal(numbers, dSeparated(dag(edges, 'A B C'), 'B', ['A', 'C']));
    if (numbers) holds.push(Number(g));
  }
  assert.deepEqual(holds, [1, 3, 4]); // as in the authors' answer
});

const GTEN = { 1: '', 2: 'A->B', 3: 'B->C', 4: 'A->C B->C', 5: 'C->A C->B', 6: 'B->A B->C', 7: 'C->A A->B', 8: 'C->B B->A',
  9: 'A->B A->C B->C', 10: 'B->A C->A B->C' };
const BTEN = { 1: 'C->A', 2: 'A->B B->C', 3: 'A->B C->B' };

// 4e/13/GTEN
test('ch4e13_ex22: which graphs can represent each of the three nets', () => {
  const rng = new RNG(22);
  for (const edges of Object.values(BTEN)) {
    // d-separation and fitting each G to a generic distribution of B agree
    const P = joint(dag(edges, 'A B C', rng));
    assert.deepEqual(Object.keys(GTEN).filter((g) => canRepresent(dag(GTEN[g], 'A B C'), dag(edges, 'A B C'))),
      Object.keys(GTEN).filter((g) => fits(dag(GTEN[g], 'A B C'), P)));
  }
});

const doom = () => new BayesNet([['E', '', 0.4], ['M', '', 0.1],
  ['S', 'E M', { 'true,true': 1.0, 'true,false': 0.8, 'false,true': 0.3, 'false,false': 0.1 }], ['B', 'M', { true: 1.0, false: 0.1 }]]);

// 4e/13/DOOM
test('ch4e13_ex23: the posteriors of the doom net', () => {
  const net = doom(), P = joint(net);
  // as in the authors' answer
  assert.equal(round(P.get({ E: F, S: F, M: F, B: F }), 4), 0.4374);
  assert.equal(round(enumerationAsk('B', {}, net).get(T), 4), 0.19);
  assert.equal(round(enumerationAsk('M', { B: T }, net).get(T), 4), 0.5263);
  assert.equal(round(enumerationAsk('M', { S: T, B: T, E: T }, net).get(T), 4), 0.5814);
  assert.equal(round(enumerationAsk('E', { M: T }, net).get(T), 4), 0.4);
  assert.ok(isClose(eliminationAsk('M', { S: T, B: T, E: T }, net).get(T), enumerationAsk('M', { S: T, B: T, E: T }, net).get(T)));
});

// 4e/13/BGEN
test('ch4e13_ex24: enumeration and elimination agree on the gene net', () => {
  const cpt = { G: 0.1, A: { true: 1.0, false: 0.1 }, B: 0.4, S: { 'true,true': 1.0, 'true,false': 0.9, 'false,true': 0.8, 'false,false': 0.1 } };
  const net = new BayesNet([['G', '', cpt.G], ['A', 'G', cpt.A], ['B', '', cpt.B], ['S', 'A B', cpt.S]]);
  const queries = [['A', {}], ['A', { B: T }], ['A', { S: T, B: T }], ['G', { A: T }], ['G', { B: T }]];
  // enumeration and elimination agree, and (a) is the product of the CPT entries
  for (const [X, e] of queries) assert.ok(isClose(enumerationAsk(X, e, net).get(T), eliminationAsk(X, e, net).get(T)));
  assert.ok(isClose(joint(net).get({ G: T, A: T, B: T, S: T }), cpt.G * cpt.A.true * cpt.B * cpt.S['true,true']));
  // G and B are d-separated, and the numbers agree
  assert.ok(dSeparated(net, 'G', 'B') && dSeparated(net, 'A', 'B'));
  assert.ok(isClose(enumerationAsk('G', { B: T }, net).get(T), enumerationAsk('G', {}, net).get(T)));
});

// 4e/13/BTST
test('ch4e13_ex25: the test net, and the guaranteed independence of the second net', () => {
  const net = new BayesNet([['A', '', 0.1], ['B', '', 0.5], ['T', 'A', { true: 1.0, false: 0.2 }],
    ['S', 'A B', { 'true,true': 1.0, 'true,false': 0.8, 'false,true': 1.0, 'false,false': 0.0 }]]);
  // as in the authors' answer
  assert.ok(isClose(joint(net).get({ A: F, B: T, T: F, S: T }), 0.36));
  assert.ok(isClose(enumerationAsk('A', { B: T }, net).get(T), 0.1));
  assert.ok(isClose(enumerationAsk('A', { T: T, S: T, B: T }, net).get(T), 5 / 14));
  assert.ok(isClose(enumerationAsk('A', { T: T, S: T }, net).get(T), 0.5));
  // (e) a common cause G of A and B removes A independent of B, and B of T
  const aged = dag('G->A G->B A->T A->S B->S');
  assert.ok(!dSeparated(aged, 'A', 'B') && !dSeparated(aged, 'B', 'T'));
  // (f) on the net of the second figure: only (ii) guaranteed, as in the authors' answer
  const second = dag('U->V U->W V->X W->X X->Y X->Z W->Z');
  const queries = [['V', 'W', ''], ['V', 'W', 'U'], ['V', 'W', 'UY'], ['V', 'Z', 'UX'], ['X', 'Z', 'W']];
  assert.deepEqual(queries.map(([X, Y, Z]) => dSeparated(second, X, Y, [...Z])), [F, T, F, F, F]);
});

// 4e/13/BJNT
test('ch4e13_ex26: the joint of A, B and C, and its sums', () => {
  const pa = 0.25, pb = 0.75, pc = { 'true,true': 1.0, 'true,false': 0.0, 'false,true': 0.5, 'false,false': 0.0 };
  const net = new BayesNet([['A', '', pa], ['B', '', pb], ['C', 'A B', pc]]), P = joint(net);
  // (a) the joint is P(A) P(B) P(C | A, B)
  for (const [a, b, c] of bools(3)) {
    const q = pc[`${a},${b}`];
    assert.ok(isClose(P.get({ A: a, B: b, C: c }), (a ? pa : 1 - pa) * (b ? pb : 1 - pb) * (c ? q : 1 - q)));
  }
  // (b)-(d) enumeration agrees with the sums over the joint and with elimination
  assert.ok(isClose(enumerationAsk('C', {}, net).get(T), prob(P, { C: T })));
  assert.ok(isClose(enumerationAsk('A', { B: T }, net).get(T) * enumerationAsk('B', {}, net).get(T), prob(P, { A: T, B: T })));
  assert.ok(isClose(enumerationAsk('A', { B: T, C: T }, net).get(T) * eliminationAsk('B', { C: T }, net).get(T),
    prob(P, { A: T, B: T, C: T }) / prob(P, { C: T })));
});

// 4e/13/BJTW
test('ch4e13_ex27: the posterior of A on the chain with a fork', () => {
  const net = new BayesNet([['A', '', 0.8], ['B', 'A', { true: 0.8, false: 0.5 }], ['C', 'B', { true: 0.8, false: 0.5 }],
    ['D', 'B', { true: 0.7, false: 0.1 }]]);
  // as in the authors' answer
  assert.ok(isClose(enumerationAsk('A', {}, net).get(T), 0.8));
  assert.ok(isClose(joint(net).get({ A: T, B: F, C: F, D: T }), 0.008));
  assert.equal(round(enumerationAsk('A', { B: F, C: F, D: T }, net).get(T), 3), 0.615);
});

// 4e/13/PACL
test('ch4e13_ex28: the Pac-Man nets, the half table and the decision to fight', () => {
  // (a), (b) P -> W with 5 pellets out of 20
  const small = new BayesNet([['P', '', 5 / 20], ['W', 'P', { true: 0.7, false: 0.2 }]]);
  assert.ok(isClose(enumerationAsk('W', {}, small).get(T), eliminationAsk('W', {}, small).get(T)));
  assert.ok(isClose(enumerationAsk('P', { W: T }, small).get(T), eliminationAsk('P', { W: T }, small).get(T)));
  // (c), (d) the net of the figure
  const net = new BayesNet([['M', '', 0.5], ['P', '', 0.25],
    ['W', 'M P', { 'true,true': 0.6, 'true,false': 0.1, 'false,true': 0.8, 'false,false': 0.3 }], ['B', 'P', { true: 0.8, false: 0.4 }]]);
  const P = joint(net);
  assert.ok(isClose(P.get({ M: F, P: T, W: T, B: F }), enumerationAsk('M', {}, net).get(F) * enumerationAsk('P', { M: F }, net).get(T)
    * enumerationAsk('W', { M: F, P: T }, net).get(T) * enumerationAsk('B', { M: F, P: T, W: T }, net).get(F)));
  for (const [X, Y, Z] of [['W', 'B', ''], ['W', 'B', 'P'], ['M', 'P', ''], ['M', 'P', 'W'], ['M', 'B', ''], ['M', 'B', 'P'], ['M', 'B', 'W']]) {
    assert.equal(dSeparated(net, X, Y, [...Z]), independent(P, X, Y, [...Z]));
  }
  // (e)-(g) the half table of the question is the joint of the net but for its first entry, .08,
  // where the CPTs of the figure give .5 * .25 * .6 * .8 = .06
  const half = [[[T, T, T, T], 0.08], [[T, T, T, F], 0.015], [[T, T, F, T], 0.04], [[T, T, F, F], 0.01],
    [[T, F, T, T], 0.015], [[T, F, T, F], 0.0225], [[T, F, F, T], 0.135], [[T, F, F, F], 0.2025]];
  for (const [[m, p, w, b], q] of half) assert.equal(isClose(P.get({ M: m, P: p, W: w, B: b }), q), !(m && p && w && b));
  assert.ok(isClose(P.get({ M: T, P: T, W: T, B: T }), 0.06));
  // and fighting or running is decided by a decision network on it
  const decision = new DecisionNetwork('Fight', enumerationAsk, ['fight', 'run'],
    (a, s) => (a === 'run' ? -1 : s.W ? 10 : -5), ['W'], net.nodes.map((n) => [n.variable, n.parents, n.cpt]));
  const e = { M: T, B: T };
  const win = enumerationAsk('W', e, net).get(T);
  assert.ok(isClose(decision.getExpectedUtility('fight', e), 10 * win - 5 * (1 - win)));
  const eu = (a) => decision.getExpectedUtility(a, e);
  assert.equal(decision.bestAction(e), eu('fight') >= eu('run') ? 'fight' : 'run');
});

const ELIM = 'A->G B->G G->M C->H M->H M->I I->D I->E M->L L->F L->K M->N N->J N->O J->O M->P M->Q P->R Q->R';

function ancestors(bn, variables) {
  const parents = Object.fromEntries(bn.nodes.map((n) => [n.variable, n.parents]));
  const found = new Set(), frontier = [...variables];
  while (frontier.length) {
    const v = frontier.pop();
    if (!found.has(v)) { found.add(v); frontier.push(...parents[v]); }
  }
  return found;
}

// 4e/13/ELIM
test('ch4e13_ex30: the variables that are not ancestors of the query or the evidence can be dropped', () => {
  const net = dag(ELIM, '', new RNG(30));
  const keep = ancestors(net, ['Q', 'E']);
  const pruned = new BayesNet(net.nodes.filter((n) => keep.has(n.variable)).map((n) => [n.variable, n.parents, n.cpt]));
  // the variables that are not ancestors of the query or of the evidence can be dropped
  assert.ok(isClose(eliminationAsk('Q', { E: T }, net).get(T), enumerationAsk('Q', { E: T }, pruned).get(T)));
  assert.ok(keep.size < net.variables.length);
});

const largest = (trace) => Math.max(...trace.map(([, scope]) => scope.size));

// 4e/13/ELMU
test('ch4e13_ex31: the factors of elimination in the order U, V, W, T, X, and the best order', () => {
  const net = dag('U->W V->W V->X V->T W->Y X->Y T->Z', '', new RNG(31));
  let trace = [];
  const posterior = eliminationAsk('Z', { Y: T }, net, { order: [...'UVWTX'], trace });
  // the factors of the authors' answer, +y left out
  assert.deepEqual(trace.map(([v, s]) => [v, sorted(s)]),
    [['U', ['V', 'W']], ['V', ['T', 'W', 'X']], ['W', ['T', 'X']], ['T', ['X', 'Z']], ['X', ['Z']]]);
  assert.ok(isClose(posterior.get(T), enumerationAsk('Z', { Y: T }, net).get(T)));
  // (d) T, X, W, U, V keeps every factor at 2 variables, the fewest of any order
  trace = [];
  eliminationAsk('Z', { Y: T }, net, { order: [...'TXWUV'], trace });
  assert.equal(largest(trace), 2);
  const best = [...permutations([...'UVWTX'])].map((order) => {
    const steps = [];
    eliminationAsk('Z', { Y: T }, net, { order, trace: steps });
    return largest(steps);
  });
  assert.equal(Math.min(...best), 2);
});

/** The search of the authors' answer: a state is the list of the variables eliminated so far, an
 * action eliminates one more, and its cost is the size of the table that the join step creates,
 * i.e., of the product of the factors that mention the variable, before it is summed out. */
class EliminationOrder extends Problem {
  constructor(bn, X, e) {
    super([]);
    Object.assign(this, { bn, X, e });
    this.hidden = bn.variables.filter((v) => v !== X && !(v in e));
  }
  actions(state) { return this.hidden.filter((v) => !state.includes(v)); }
  result(state, action) { return [...state, action]; }
  goalTest(state) { return state.length === this.hidden.length; }
  pathCost(c, state1, action, state2) {
    const trace = [], rest = this.hidden.filter((v) => !state2.includes(v));
    eliminationAsk(this.X, this.e, this.bn, { order: [...state2, ...rest], trace });
    const [v, scope] = trace[state1.length];
    return c + 2 ** new Set([...scope, v]).size;
  }
}

// 4e/13/ELMO
test('ch4e13_ex33: the cheapest elimination order, found by uniform-cost search', () => {
  const net = dag('A->B B->C B->D C->E D->E', '', new RNG(33));
  const problem = new EliminationOrder(net, 'D', { E: T, C: T });
  const node = uniformCostSearch(problem);
  // first A and then B, with cost 4 + 4 = 8, as in the authors' answer
  assert.deepEqual(node.state, ['A', 'B']);
  assert.equal(node.pathCost, 8);
  // first B and then A costs 8 + 4 = 12
  const cost = problem.pathCost(0, [], 'B', ['B']);
  assert.equal(problem.pathCost(cost, ['B'], 'A', ['B', 'A']), 12);
});

// 4e/13/TANB
test('ch4e13_ex34: the tree-augmented naive Bayes net, and the orders of elimination', () => {
  const net = dag('Y->X1 Y->X2 Y->X3 Y->X4 Y->X5 Y->X6 X1->X2 X2->X3 X2->X4 X4->X5 X4->X6', '', new RNG(34));
  const features = range(1, 7).map((i) => `X${i}`);
  // (a), (b) the class of largest posterior, with no evidence and with all the features
  assert.ok(isClose(enumerationAsk('Y', {}, net).get(T), eliminationAsk('Y', {}, net).get(T)));
  for (const values of bools(6)) {
    const e = zip(features, values);
    assert.ok(isClose(enumerationAsk('Y', e, net).get(T), eliminationAsk('Y', e, net).get(T)));
  }
  // (c), (d) every order gives the same posterior; the best ones keep the factors smallest
  for (const [X, e] of [['Y', { X5: T }], ['X3', { X5: T }]]) {
    const exact = enumerationAsk(X, e, net).get(T);
    const hidden = net.variables.filter((v) => v !== X && !(v in e));
    const sizes = [];
    for (const order of permutations(hidden)) {
      const trace = [];
      assert.ok(isClose(eliminationAsk(X, e, net, { order, trace }).get(T), exact));
      sizes.push(largest(trace));
    }
    assert.ok(Math.min(...sizes) < Math.max(...sizes));
  }
});

// 4e/13/CHEA
test('ch4e13_ex35: the cheater net, its decision network and the value of information', () => {
  const pHonest = 4 / 5;
  const deal = { true: [1 / 3, 1 / 3, 1 / 3], false: [1 / 4, 1 / 2, 1 / 4] };
  const camera = { true: 1 / 4, false: 4 / 5 };
  const net = new DiscreteBayesNet([['H', '', [T, F], { '': [pHonest, 1 - pHonest] }],
    ['D', 'H', [5, 10, 11], deal], ['C', 'H', [T, F], { true: [camera.true, 1 - camera.true], false: [camera.false, 1 - camera.false] }]]);
  // (a), (d) enumeration agrees with elimination
  assert.ok(isClose(enumerationAsk('H', { D: 11 }, net).get(F), eliminationAsk('H', { D: 11 }, net).get(F)));
  const e = { D: 10, C: T };
  const honest = enumerationAsk('H', e, net).get(T);
  assert.ok(isClose(honest, eliminationAsk('H', e, net).get(T)));
  // (c) the net asserts D independent of C given H, and nothing else
  for (const h of [T, F]) {
    for (const c of [T, F]) {
      for (const d of [5, 10, 11]) assert.ok(isClose(enumerationAsk('D', { H: h, C: c }, net).get(d), enumerationAsk('D', { H: h }, net).get(d)));
    }
  }
  // (e), (f) the decision network and the value of perfect information on H
  const payoff = { 'arrest,false': 4, 'arrest,true': -10, 'continue,false': -2, 'continue,true': 1 };
  const decision = new DecisionNetwork('Act', enumerationAsk, ['arrest', 'continue'], (a, s) => payoff[`${a},${s.H}`], ['H'],
    net.nodes.map((n) => [n.variable, n.parents, n.values, n.cpt]));
  for (const a of ['arrest', 'continue']) {
    assert.ok(isClose(decision.getExpectedUtility(a, e), honest * payoff[`${a},true`] + (1 - honest) * payoff[`${a},false`]));
  }
  const withInfo = honest * decision.meu({ ...e, H: T }) + (1 - honest) * decision.meu({ ...e, H: F });
  assert.ok(withInfo - decision.meu(e) >= 0);
});

// 4e/13/VELT
test('ch4e13_ex36: the pointwise product of two factors, and summing out B', () => {
  const f1 = new Factor(['A', 'B'], [[[T, T], 0.1], [[T, F], 0.5], [[F, T], 0.2], [[F, F], 0.5]]);
  const f3 = new Factor(['B', 'D'], [[[T, T], 0.2], [[T, F], 0.2], [[F, T], 0.5], [[F, F], 0.1]]);
  const bn = new BayesNet();
  const joined = f1.pointwiseProduct(f3, bn);
  const table = bools(3).map(([a, b, d]) => round(joined.p({ A: a, B: b, D: d }), 4));
  // as in the authors' answer
  assert.deepEqual(table, [0.02, 0.02, 0.25, 0.05, 0.04, 0.04, 0.25, 0.05]);
  const f4 = joined.sumOut('B', bn);
  assert.deepEqual(bools(2).map(([a, d]) => round(f4.p({ A: a, D: d }), 4)), [0.27, 0.07, 0.29, 0.09]);
});

// 4e/13/BPAH
test('ch4e13_ex37: eliminating B, E, C, F, D leaves factors over the variables still to go', () => {
  const net = dag('A->D B->E C->F D->H E->H F->H', '', new RNG(37));
  const trace = [];
  const posterior = eliminationAsk('A', { H: T }, net, { order: [...'BECFD'], trace });
  assert.deepEqual(trace.map(([v]) => v), [...'BECFD']);
  assert.ok(isClose(posterior.get(T), enumerationAsk('A', { H: T }, net).get(T)));
  // each factor is over variables still to be eliminated, or the query
  trace.forEach(([, scope], i) => assert.ok([...scope].every((v) => 'BECFD'.slice(i + 1).includes(v) || v === 'A')));
});

function lattice(m, n, rng) {
  const edges = [];
  for (let i = 1; i <= m; i++) for (let j = 1; j < n; j++) edges.push(`V${i}${j}->V${i}${j + 1}`);
  for (let i = 1; i < m; i++) for (let j = 1; j <= n; j++) edges.push(`V${i}${j}->V${i + 1}${j}`);
  return dag(edges.join(' '), '', rng);
}

// 4e/13/LATT
test('ch4e13_ex38: eliminating row by row from the evidence keeps the factors small', () => {
  const m = 4, n = 5, net = lattice(m, n, new RNG(38));
  const e = { [`V${m}${n}`]: T };
  const hidden = net.variables.filter((v) => v !== 'V11' && !(v in e));
  // eliminating row by row from the corner of the evidence keeps the factors small, and gives the
  // posterior of the default order of eliminationAsk
  const order = [...hidden].sort((a, b) => Number(b[1]) - Number(a[1]) || Number(b[2]) - Number(a[2]));
  const trace = [], fallback = [];
  const posterior = eliminationAsk('V11', e, net, { order, trace });
  assert.ok(isClose(posterior.get(T), eliminationAsk('V11', e, net, { trace: fallback }).get(T)));
  assert.ok(largest(trace) <= largest(fallback));
});

// 4e/13/CUTS
test('ch4e13_ex39: instantiating A, the cutset, leaves the factors of N\'', () => {
  const rng = new RNG(39);
  const N = dag('A->B A->C A->D A->E A->G B->E C->F D->G E->H F->H G->H', '', rng);
  const N1 = dag('B->E C->F D->G E->H F->H G->H', '', rng);
  const widest = (trace) => sorted(trace.reduce((a, b) => (b[1].size > a[1].size ? b : a))[1]);
  // (a) alphabetical elimination, as in the authors' answer
  let trace = [];
  eliminationAsk('H', { F: T }, N, { order: [...'ABCDEG'], trace });
  assert.deepEqual(widest(trace), [...'BCDEG']);
  trace = [];
  eliminationAsk('H', { F: T }, N1, { order: [...'BCDEG'], trace });
  assert.deepEqual(widest(trace), ['G', 'H']);
  // (b) with A instantiated the factors are those of N'
  for (const a of [T, F]) {
    trace = [];
    eliminationAsk('H', { F: T, A: a }, N, { order: [...'BCDEG'], trace });
    assert.equal(largest(trace), 2);
  }
  // (c) the two instantiated results, weighted by P(a | +f), give P(H | +f)
  const combined = sum([T, F].map((a) => eliminationAsk('H', { F: T, A: a }, N).get(T) * enumerationAsk('A', { F: T }, N).get(a)));
  assert.ok(isClose(combined, enumerationAsk('H', { F: T }, N).get(T)));
});

/** Weighted model count: the sum over the models of sentence of the product of the weights of their
 * literals (weight maps each symbol to its weight when true and when false). */
function wmc(sentence, weight) {
  const symbols = propSymbols(sentence).map(String).sort();
  let total = 0;
  for (const values of bools(symbols.length)) {
    const model = zip(symbols, values);
    if (plTrue(sentence, model)) total += prod(symbols.map((s) => weight[s][model[s]]));
  }
  return total;
}

// 4e/13/WMCX
test('ch4e13_ex40: weighted model counting, and the translation of a net', () => {
  // (a) the value given in the question
  const S0 = expr('(A | B) & (~B | ~C) & (~B | C)');
  assert.ok(isClose(wmc(S0, Object.fromEntries([...'ABC'].map((s) => [s, { true: 0.7, false: 0.3 }]))), 0.21));
  // (b) a translation of the chain A -> B -> C: a parameter symbol R for each row of each CPT, true
  // exactly in the worlds that use that row, weighted by its entry
  const net = dag('A->B B->C', '', new RNG(40));
  const clauses = [], weight = {};
  const TF = (b) => (b ? 'T' : 'F');
  for (const node of net.nodes) {
    weight[node.variable] = { true: 1, false: 1 };
    for (const row of bools(node.parents.length)) {
      for (const value of [T, F]) {
        const R = `R${node.variable}${TF(value)}${row.map(TF).join('')}`;
        const world = [(value ? '' : '~') + node.variable, ...node.parents.map((p, i) => (row[i] ? '' : '~') + p)].join(' & ');
        clauses.push(`(${R} <=> (${world}))`);
        const p = node.cpt.get(row.join(','));
        weight[R] = { true: value ? p : 1 - p, false: 1 };
      }
    }
  }
  const S = clauses.join(' & ');
  for (const evidence of [{}, { C: T }, { A: F, C: T }]) {
    const e = Object.entries(evidence).map(([k, v]) => ` & ${v ? '' : '~'}${k}`).join('');
    const pTrue = wmc(expr(`${S} & B${e}`), weight), pFalse = wmc(expr(`${S} & ~B${e}`), weight);
    assert.ok(isClose(pTrue / (pTrue + pFalse), enumerationAsk('B', evidence, net).get(T)));
  }
});

// 4e/13/BLNK
test('ch4e13_ex41: the Markov blankets of the net', () => {
  const net = dag('A->E A->B B->C B->E B->F B->I C->D C->F C->G D->G D->K E->H E->I F->G F->I F->J G->J G->K');
  const blankets = Object.fromEntries(net.variables.map((v) => [v, sorted(markovBlanket(net, v)).join('')]));
  // as in the authors' answer for A, C, G, H, I, J, K; for B, D, E, F the authors' answer leaves out
  // the other parents of a child (B: I, via E -> I and F -> I; D: F, via F -> G; E: F, via F -> I;
  // F: D and E, via D -> G and E -> I)
  assert.deepEqual(blankets, { A: 'BE', B: 'ACEFI', C: 'BDFG', D: 'CFGK', E: 'ABFHI', F: 'BCDEGIJ', G: 'CDFJK', H: 'E', I: 'BEF',
    J: 'FG', K: 'DG' });
  // given its blanket, each variable is d-separated from the rest
  for (const [v, mb] of Object.entries(blankets)) {
    const rest = net.variables.filter((w) => w !== v && !mb.includes(w));
    assert.ok(!rest.length || dSeparated(net, v, rest, [...mb]));
  }
});

const xyz = () => new BayesNet([['X', '', 2 / 5], ['Y', 'X', { true: 2 / 3, false: 3 / 4 }], ['Z', 'Y', { true: 1 / 3, false: 1 / 5 }]]);

// 4e/13/XYZS
test('ch4e13_ex42: rejection sampling and likelihood weighting on X -> Y -> Z', () => {
  const net = xyz(), e = { X: T, Z: T };
  const exact = enumerationAsk('Y', e, net).get(T);
  // rejection keeps exactly the samples consistent with the evidence
  const samples = [{ X: T, Y: T, Z: T }, { X: F, Y: T, Z: T }, { X: F, Y: F, Z: T }, { X: T, Y: F, Z: F }, { X: T, Y: F, Z: T }];
  assert.ok(samples.every((s) => consistentWith(s, e) === (s.X && s.Z)));
  // both samplers converge to the exact posterior
  const rng = new RNG(42);
  assert.ok(Math.abs(rejectionSampling('Y', e, net, 20000, rng).get(T) - exact) < 0.03);
  assert.ok(Math.abs(likelihoodWeighting('Y', e, net, 20000, rng).get(T) - exact) < 0.02);
  assert.ok(isClose(exact, eliminationAsk('Y', e, net).get(T)));
});

// 4e/13/HIJK
test('ch4e13_ex43: the Markov blankets of A, F, K and their Gibbs distributions', () => {
  const net = dag('A->E B->E B->F C->F C->G D->G E->H E->I F->I F->J G->J G->K', '', new RNG(43));
  // as in the authors' answer
  assert.deepEqual(sorted(markovBlanket(net, 'A')), ['B', 'E']);
  assert.deepEqual(sorted(markovBlanket(net, 'F')), ['B', 'C', 'E', 'G', 'I', 'J']);
  assert.deepEqual(sorted(markovBlanket(net, 'K')), ['G']);
  // and the Gibbs distribution of each, P(X | all the others), is the product of the answer:
  // P(A | +b, +e) ~ P(A) P(+e | A, +b), P(F | ...) ~ P(F | +b, +c) P(+i | +e, F) P(+j | F, +g),
  // P(K | +g)
  const state = Object.fromEntries(net.variables.map((v) => [v, T]));
  const p = (X, value, event) => net.variableNode(X).p(value, { ...event, [X]: value });
  const normalized = (f) => f(T) / (f(T) + f(F));
  const expected = {
    A: normalized((a) => p('A', a, state) * p('E', T, { ...state, A: a })),
    F: normalized((f) => p('F', f, state) * p('I', T, { ...state, F: f }) * p('J', T, { ...state, F: f })),
    K: normalized((k) => p('K', k, state)),
  };
  for (const [X, value] of Object.entries(expected)) {
    const rest = Object.fromEntries(net.variables.filter((v) => v !== X).map((v) => [v, T]));
    assert.ok(isClose(enumerationAsk(X, rest, net).get(T), value));
  }
});

const dancing = () => new BayesNet([['S', '', 0.9], ['C', '', 0.5], ['M', 'S', { true: 0.8, false: 0.1 }], ['N', 'S', { true: 0.7, false: 0.9 }],
  ['D', 'C M N', { 'true,true,true': 0.9, 'true,true,false': 0.8, 'true,false,true': 0.8, 'true,false,false': 0.2,
    'false,true,true': 0.8, 'false,true,false': 0.5, 'false,false,true': 0.6, 'false,false,false': 0.1 }]]);

// 4e/13/DANC
test('ch4e13_ex44: likelihood weights and the samplers on the dancing net', () => {
  const net = dancing();
  // the likelihood weight of a sample is the product of the CPT entries of the evidence
  const e = { S: F, D: F };
  for (const sample of [{ S: F, C: T, M: T, N: T, D: F }, { S: F, C: T, M: F, N: F, D: F }]) {
    const weight = prod(Object.entries(e).map(([v, x]) => net.variableNode(v).p(x, sample)));
    assert.ok(weight > 0 && weight < 1);
  }
  // the samplers converge to the exact posteriors
  const rng = new RNG(44);
  let exact = enumerationAsk('M', e, net).get(T);
  assert.ok(Math.abs(likelihoodWeighting('M', e, net, 20000, rng).get(T) - exact) < 0.02);
  exact = enumerationAsk('M', { D: T, S: T }, net).get(T);
  assert.ok(Math.abs(rejectionSampling('M', { D: T, S: T }, net, 20000, rng).get(T) - exact) < 0.02);
  assert.ok(isClose(exact, eliminationAsk('M', { D: T, S: T }, net).get(T)));
});

function money() {
  const values = range(1, 101);
  const uniformBelow = (k) => Object.fromEntries(values.map((v) => [v, v <= k ? 1 / k : 0.0]));
  const below = Object.fromEntries(values.map((a) => [a, uniformBelow(a)]));
  return new DiscreteBayesNet([['A', '', values, { '': values.map(() => 1 / 100) }], ['B', 'A', values, below],
    ['C', 'B', values, below], ['D', 'C', values, below]]);
}

// 4e/13/MONY
test('ch4e13_ex45: the money chain, rejection and likelihood weighting by hand', () => {
  const net = money();
  let PB = eliminationAsk('B', {}, net);
  // (b), (c) as in the authors' answer
  for (const b of [1, 7, 50, 100]) assert.ok(isClose(PB.get(b), sum(range(b, 101).map((a) => 1 / a)) / 100));
  const PA = eliminationAsk('A', { B: 30 }, net);
  for (let a = 30; a <= 100; a++) assert.ok(isClose(PA.get(a) * a, PA.get(30) * 30));
  // (d) rejection keeps only the first sample, with A > 50: estimate 1
  let samples = [[52, 21, 10, 5], [34, 21, 6, 3], [96, 48, 12, 2], [13, 12, 10, 1], [54, 12, 11, 6], [91, 32, 31, 29]];
  const kept = samples.filter((s) => consistentWith(zip('ABCD', s), { D: 5 }));
  assert.deepEqual(kept, [samples[0]]);
  // (e) the weights P(D = 5 | c) and the estimate, as in the authors' answer (whose question renames
  // A, B, C, D to S, J, B, X)
  samples = [[52, 21, 10, 5], [34, 21, 4, 5], [87, 12, 10, 5], [41, 12, 5, 5], [91, 32, 4, 5]];
  const weights = samples.map((s) => net.variableNode('D').p(5, zip('ABCD', s)));
  assert.deepEqual(weights.map((w) => round(w, 4)), [0.1, 0.0, 0.1, 0.2, 0.0]);
  assert.ok(isClose(sum(weights.filter((w, i) => samples[i][0] > 50)) / sum(weights), 0.5));
  // and the exact value, for comparison
  PB = eliminationAsk('A', { D: 5 }, net);
  assert.equal(round(sum(range(51, 101).map((a) => PB.get(a))), 3), 0.511);
});

// 4e/13/SMPL
test('ch4e13_ex46: the probability of a sample, and prior sampling', () => {
  const net = new BayesNet([['R', '', 0.4], ['E', 'R', { true: 0.3, false: 0.6 }], ['W', 'R', { true: 0.9, false: 0.2 }],
    ['M', 'E W', { 'true,true': 0.1, 'true,false': 0.45, 'false,true': 0.35, 'false,false': 0.9 }], ['F', 'W', { true: 0.15, false: 0.75 }]]);
  const P = joint(net);
  // the hint of the question, P(f, m) = .181, is not what the CPTs of the figure give
  assert.equal(round(prob(P, { F: T, M: T }), 4), 0.2682);
  assert.ok(isClose(prob(P, { F: T, M: T }), enumerationAsk('M', { F: T }, net).get(T) * enumerationAsk('F', {}, net).get(T)));
  // the prior probability of a sample is the product of the CPT entries along it
  for (const sample of [{ R: T, E: T, W: F, M: T, F: T }, { R: T, E: F, W: T, M: F, F: T }]) {
    assert.ok(isClose(P.get(sample), prod(net.nodes.map((n) => n.p(sample[n.variable], sample)))));
  }
  // and prior sampling draws them with that frequency
  const rng = new RNG(46), sample = { R: T, E: F, W: T, M: F, F: T };
  let hits = 0;
  for (let i = 0; i < 20000; i++) {
    const s = priorSample(net, rng);
    if (net.variables.every((v) => s[v] === sample[v])) hits++;
  }
  assert.ok(Math.abs(hits / 20000 - P.get(sample)) < 0.005);
});

// 4e/13/SMP2
test('ch4e13_ex48: rejection, likelihood weighting and Gibbs sampling on the second net', () => {
  const net = new BayesNet([['A', '', 0.1], ['B', '', 0.7],
    ['C', 'A B', { 'true,true': 0.25, 'false,true': 0.6, 'true,false': 0.5, 'false,false': 0.2 }], ['D', 'C', { true: 0.5, false: 0.8 }]]);
  // (a) the fraction of rejected samples is 1 - P(+a)
  const rng = new RNG(48);
  let kept = 0;
  for (let i = 0; i < 20000; i++) if (priorSample(net, rng).A) kept++;
  assert.ok(Math.abs((1 - kept / 20000) - (1 - enumerationAsk('A', {}, net).get(T))) < 0.01);
  // (b), (c) likelihood weighting converges to the exact posterior
  const e = { A: T, D: T };
  let exact = enumerationAsk('B', e, net).get(F);
  assert.ok(Math.abs(likelihoodWeighting('B', e, net, 20000, rng).get(F) - exact) < 0.02);
  // (d) Gibbs sampling handles the downstream evidence of P(C | +d)
  exact = enumerationAsk('C', { D: T }, net).get(T);
  assert.ok(Math.abs(gibbsAsk('C', { D: T }, net, 5000, rng).get(T) - exact) < 0.03);
});

// 4e/13/ZGZG
test('ch4e13_ex49: the zigzag net of diseases and symptoms', () => {
  const k = 3;
  const edges = range(1, k + 1).map((i) => `D${i}->S${i} D${i}->S${i + 1}`).join(' ');
  const net = dag(edges, '', new RNG(49));
  const symptoms = range(1, k + 2).map((j) => `S${j}`);
  // (a) D1 is independent of S4, as in the authors' answer, also in the numbers
  assert.ok(dSeparated(net, 'D1', 'S4'));
  assert.ok(isClose(enumerationAsk('D1', { S4: T }, net).get(T), enumerationAsk('D1', {}, net).get(T)));
  // (b) P(s1, -s2 | D1) = P(s1 | D1) sum_d2 P(d2) P(-s2 | D1, d2), as in the authors' answer
  const P = joint(net);
  for (const d1 of [T, F]) {
    const lhs = prob(P, { S1: T, S2: F, D1: d1 }) / prob(P, { D1: d1 });
    const s1 = net.variableNode('S1').p(T, { D1: d1 });
    const rhs = s1 * sum([T, F].map((d2) => net.variableNode('D2').p(d2, {}) * net.variableNode('S2').p(F, { D1: d1, D2: d2 })));
    assert.ok(isClose(lhs, rhs));
  }
  // (d) with the symptoms observed, the blanket of a disease has at most two diseases
  for (let i = 1; i <= k; i++) assert.ok([...markovBlanket(net, `D${i}`)].filter((v) => !symptoms.includes(v)).length <= 2);
  // (g) D1 is not independent of S3 given S1, S2: the expert is wrong
  assert.ok(!dSeparated(net, 'D1', 'S3', ['S1', 'S2']));
});

const DOOR = { 1: 'Z->X Z->Y X->Y', 2: 'Z->X X->Y U->Z U->Y', 3: 'Z->Y X->Y U->Z U->X', 4: 'Z->X Z->A X->A A->Y',
  5: 'Z->X X->A A->Y U->Z U->A', 6: 'Z->A X->A A->Y U->Z U->X', 7: 'X->Y U->Z V->Z U->X V->Y', 8: 'Z->Y X->Y', 9: 'Z->X X->Y',
  10: 'Z->X X->Y U->X U->Y', 11: 'Z->Y X->Z', 12: 'A->Z X->A A->Y', 13: 'Z->A X->A A->Y', 14: 'X->Z X->Y',
  15: 'X->Z Z->A X->Y U->A U->Y', 16: 'X->Z X->Y U->Z U->Y', 17: 'X->Z Y->Z X->Y', 18: 'Y->Z X->Y' };

// 4e/13/DOOR
test('ch4e13_ex52: d-separation in the back-door graphs agrees with the numbers', () => {
  const rng = new RNG(52);
  for (const edges of Object.values(DOOR)) {
    // the back-door graph: the arrows out of X removed
    const backDoor = edges.split(' ').filter((e) => !e.startsWith('X->')).join(' ');
    const net = dag(backDoor, 'X Y Z', rng), P = joint(net);
    // d-separation of X and Y, with and without Z, agrees with the numbers
    for (const Z of [[], ['Z']]) assert.equal(dSeparated(net, 'X', 'Y', Z), independent(P, 'X', 'Y', Z));
  }
});
