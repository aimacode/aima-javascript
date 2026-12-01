import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RNG, ProbDist, JointProbDist, enumerateJointAsk, enumerateJoint, BayesNet, enumerationAsk, enumerateAll } from '../probability.js';
import { DataSet, NaiveBayesLearner } from '../learning.js';
import { ProbabilisticWumpusAgent } from '../probability.js';
import { WumpusEnvironment, mulberry32 } from '../logic.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const T = true, F = false;
const bools = (n) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, k) => Boolean((m >> k) & 1)));

// The dentist joint distribution of Figure 12.3 over Toothache, Cavity, Catch
function dentist() {
  const P = new JointProbDist(['Toothache', 'Cavity', 'Catch']);
  P.set([T, T, T], 0.108); P.set([T, T, F], 0.012); P.set([F, T, T], 0.072); P.set([F, T, F], 0.008);
  P.set([T, F, T], 0.016); P.set([T, F, F], 0.064); P.set([F, F, T], 0.144); P.set([F, F, F], 0.576);
  return P;
}

// The sum of the entries of the table that satisfy pred
const tableSum = (P, pred) => bools(3).filter(([t, cav, c]) => pred(t, cav, c)).reduce((s, x) => s + P.get(x), 0);

// P(Cavity | toothache or catch): a joint over Cavity and the disjunction, built from the table
function disjunctionJoint(P) {
  const Q = new JointProbDist(['Cavity', 'TorC']);
  for (const cav of [T, F]) for (const d of [T, F]) Q.set([cav, d], tableSum(P, (t, c, k) => c === cav && (t || k) === d));
  return Q;
}

// A random joint distribution over three Boolean variables A, B, C
function randomJoint(rng) {
  const P = new JointProbDist(['A', 'B', 'C']), ws = bools(3).map(() => rng.uniform(0.05, 1));
  const total = ws.reduce((a, b) => a + b, 0);
  bools(3).forEach((x, i) => P.set(x, ws[i] / total));
  return P;
}

const cond = (P, X, e) => enumerateJointAsk(X, e, P).get(true);

// 13-Quantifying-Uncertainity/ex_3
test('ch13_ex3: the true statement holds on random joints, the false ones have counterexamples', () => {
  const rng = new RNG(13);
  for (let i = 0; i < 20; i++) {
    const P = randomJoint(rng);
    // P(a | b, c) P(b | c) = P(b | a, c) P(a | c), so (1) holds
    close(cond(P, 'A', { B: T, C: T }) * cond(P, 'B', { C: T }), cond(P, 'B', { A: T, C: T }) * cond(P, 'A', { C: T }), 1e-12);
  }
  // (2): A independent of B, C but B = C
  const P2 = new JointProbDist(['A', 'B', 'C']);
  for (const [a, b, c] of bools(3)) P2.set([a, b, c], b === c ? 0.25 : 0);
  close(cond(P2, 'A', { B: T, C: T }), cond(P2, 'A', {}));
  assert.notEqual(cond(P2, 'B', { C: T }), cond(P2, 'B', {}));
  // (3): A and B independent fair coins and C = A xor B
  const P3 = new JointProbDist(['A', 'B', 'C']);
  for (const [a, b, c] of bools(3)) P3.set([a, b, c], c === (a !== b) ? 0.25 : 0);
  close(cond(P3, 'A', { B: T }), cond(P3, 'A', {}));
  assert.notEqual(cond(P3, 'A', { B: T, C: T }), cond(P3, 'A', { C: T }));
});

// 13-Quantifying-Uncertainity/ex_8
test('ch13_ex8: dentist queries equal the normalised sums of the table', () => {
  const P = dentist();
  close(enumerateJoint(['Cavity', 'Catch'], { Toothache: T }, P), tableSum(P, (t) => t));
  close(enumerateJoint(['Cavity', 'Catch'], { Toothache: T }, P), 0.2);
  close(enumerateJointAsk('Cavity', {}, P).get(T), tableSum(P, (t, c) => c));
  close(enumerateJointAsk('Toothache', { Cavity: T }, P).get(T), tableSum(P, (t, c) => t && c) / tableSum(P, (t, c) => c));
  close(enumerateJointAsk('Toothache', { Cavity: T }, P).get(T), 0.6);
  const expected = tableSum(P, (t, c, k) => c && (t || k)) / tableSum(P, (t, c, k) => t || k);
  close(enumerateJointAsk('Cavity', { TorC: T }, disjunctionJoint(P)).get(T), expected);
  close(expected, 0.192 / 0.416);
});

// 13-Quantifying-Uncertainity/ex_9
test('ch13_ex9: dentist queries with Catch equal the normalised sums of the table', () => {
  const P = dentist();
  close(enumerateJointAsk('Toothache', {}, P).get(T), 0.2);
  close(enumerateJointAsk('Catch', {}, P).get(T), tableSum(P, (t, c, k) => k));
  close(enumerateJointAsk('Catch', {}, P).get(T), 0.34);
  close(enumerateJointAsk('Cavity', { Catch: T }, P).get(T), tableSum(P, (t, c, k) => c && k) / tableSum(P, (t, c, k) => k));
  close(enumerateJointAsk('Cavity', { TorC: T }, disjunctionJoint(P)).get(T),
    tableSum(P, (t, c, k) => c && (t || k)) / tableSum(P, (t, c, k) => t || k));
});

// P(disease | positive) by Bayes' rule
const bayes = (prior, tp, fp) => (tp * prior) / (tp * prior + fp * (1 - prior));
const testNet = (prior, tp, fp) => new BayesNet([['Disease', '', prior], ['Positive', 'Disease', { T: tp, F: fp }]]);

// 13-Quantifying-Uncertainity/ex_16
test('ch13_ex16: a positive test B is more indicative than a positive test A', () => {
  const net = new BayesNet([['Virus', '', 0.01], ['A', 'Virus', { T: 0.95, F: 0.10 }], ['B', 'Virus', { T: 0.90, F: 0.05 }]]);
  const pa = enumerationAsk('Virus', { A: T }, net).get(T), pb = enumerationAsk('Virus', { B: T }, net).get(T);
  close(pa, bayes(0.01, 0.95, 0.10));
  close(pb, bayes(0.01, 0.90, 0.05));
  assert.ok(pb > pa);
});

// 13-Quantifying-Uncertainity/ex_18
test('ch13_ex18: posterior of a rare disease (1 in 10000) after a 99% accurate test', () => {
  const p = enumerationAsk('Disease', { Positive: T }, testNet(1e-4, 0.99, 0.01)).get(T);
  close(p, bayes(1e-4, 0.99, 0.01), 1e-12);
  assert.ok(p < 0.01);
});

// 13-Quantifying-Uncertainity/ex_19
test('ch13_ex19: posterior of a rare disease (1 in 100000) after a 99% accurate test', () => {
  const p = enumerationAsk('Disease', { Positive: T }, testNet(1e-5, 0.99, 0.01)).get(T);
  close(p, bayes(1e-5, 0.99, 0.01), 1e-12);
  assert.ok(p < enumerationAsk('Disease', { Positive: T }, testNet(1e-4, 0.99, 0.01)).get(T));
});

// 13-Quantifying-Uncertainity/ex_22
test('ch13_ex22: the fake coin after k heads among n coins', () => {
  for (const n of [2, 5, 10]) {
    for (const k of [1, 2, 4]) {
      const specs = [['Fake', '', 1 / n]];
      const e = {};
      for (let i = 1; i <= k; i++) { specs.push([`H${i}`, 'Fake', { T: 1, F: 0.5 }]); e[`H${i}`] = T; }
      const net = new BayesNet(specs);
      close(enumerationAsk('Fake', e, net).get(T), 2 ** k / (2 ** k + n - 1), 1e-12);
      // the procedure errs when a normal coin gives k heads
      close(enumerateAll(net.variables, { ...e, Fake: F }, net), ((n - 1) / n) * 2 ** -k, 1e-12);
    }
  }
});

// 13-Quantifying-Uncertainity/ex_23
test('ch13_ex23: normalizing the unnormalised meningitis values', () => {
  const pm = 1 / 50000, psm = 0.7, psnm = 0.01;
  const D = new ProbDist('M', { m: psm * pm, notm: psnm * (1 - pm) });
  close(D.get('m') + D.get('notm'), 1, 1e-12);
  close(D.get('m') / D.get('notm'), (psm * pm) / (psnm * (1 - pm)), 1e-9);
});

// 13-Quantifying-Uncertainity/ex_26
test('ch13_ex26: the taxi is more likely green with a 0.1 blue prior and 75% reliability', () => {
  const net = (prior) => new BayesNet([['Blue', '', prior], ['LooksBlue', 'Blue', { T: 0.75, F: 0.25 }]]);
  const p = enumerationAsk('Blue', { LooksBlue: T }, net(0.1)).get(T);
  close(p, bayes(0.1, 0.75, 0.25));
  assert.ok(p < 0.5);
  close(enumerationAsk('Blue', { LooksBlue: T }, net(0.5)).get(T), 0.75);
});

// 13-Quantifying-Uncertainity/ex_27
test('ch13_ex27: naive Bayes query with evidence on a subset of the effects', () => {
  const prior = 0.3, likes = [[0.8, 0.1], [0.4, 0.5], [0.7, 0.2]];
  const net = new BayesNet([['Cause', '', prior], ...likes.map(([t, f], i) => [`E${i}`, 'Cause', { T: t, F: f }])]);
  for (const e of [{ E0: T }, { E0: T, E2: F }, { E1: F }, {}]) {
    const score = (c) => Object.entries(e).reduce((s, [v, val]) => {
      const p = likes[Number(v.slice(1))][c ? 0 : 1];
      return s * (val ? p : 1 - p);
    }, c ? prior : 1 - prior);
    close(enumerationAsk('Cause', e, net).get(T), score(true) / (score(true) + score(false)));
  }
});

// 13-Quantifying-Uncertainity/ex_28
test('ch13_ex28: naive Bayes text categorization on a toy bag-of-words corpus', () => {
  // words: ball goal team vote law party; the last attribute is the category
  const docs = [
    [1, 1, 0, 0, 0, 0, 'sport'], [1, 0, 1, 0, 0, 0, 'sport'], [0, 1, 1, 0, 0, 1, 'sport'], [1, 1, 1, 0, 0, 0, 'sport'],
    [0, 0, 0, 1, 1, 0, 'politics'], [0, 0, 0, 1, 0, 1, 'politics'], [1, 0, 0, 0, 1, 1, 'politics'], [0, 0, 0, 1, 1, 1, 'politics'],
  ];
  const h = NaiveBayesLearner(new DataSet({ examples: docs }), false);
  assert.equal(h([1, 1, 0, 0, 0, 0]), 'sport');
  assert.equal(h([0, 0, 1, 0, 0, 0]), 'sport');
  assert.equal(h([0, 0, 0, 1, 1, 0]), 'politics');
  assert.equal(h([0, 0, 0, 0, 0, 1]), 'politics');
});

// The 4x4 wumpus world after [1,1], [1,2], [2,1] are visited with breezes in [1,2] and [2,1]
const unknown = [];
for (let x = 1; x <= 4; x++) for (let y = 1; y <= 4; y++) if (!['1,1', '1,2', '2,1'].includes(`${x},${y}`)) unknown.push(`P${x}${y}`);

// A joint distribution over the pits of the unknown squares and the two breezes, with weight(pits) the prior
function pitJoint(squares, weight) {
  const P = new JointProbDist([...squares, 'B12', 'B21']);
  for (const pits of bools(squares.length)) {
    const w = weight(pits);
    if (w === 0) continue;
    const has = (s) => pits[squares.indexOf(s)] ?? false;
    P.set([...pits, has('P13') || has('P22'), has('P22') || has('P31')], w);
  }
  return P;
}

// P(pit | breezes) by counting the consistent models directly
function countPits(squares, weight, target) {
  let num = 0, den = 0;
  for (const pits of bools(squares.length)) {
    const has = (s) => pits[squares.indexOf(s)];
    if (!((has('P13') || has('P22')) && (has('P22') || has('P31')))) continue;
    den += weight(pits);
    if (has(target)) num += weight(pits);
  }
  return num / den;
}

const independent = (p) => (pits) => pits.reduce((s, x) => s * (x ? p : 1 - p), 1);

// 13-Quantifying-Uncertainity/ex_29
test('ch13_ex29: exactly 3 pits among the 15 squares makes the pits dependent', () => {
  const exact = (pits) => (pits.filter(Boolean).length === 3 ? 1 : 0);
  const P = pitJoint(unknown, exact);
  const e = { B12: T, B21: T };
  const p13 = enumerateJointAsk('P13', e, P).get(T), p22 = enumerateJointAsk('P22', e, P).get(T);
  close(p13, countPits(unknown, exact, 'P13'));
  close(p22, countPits(unknown, exact, 'P22'));
  close(enumerateJointAsk('P31', e, P).get(T), p13);
  // the prior is no longer a product: P(p13, p22) != P(p13) P(p22)
  const prior = (x) => enumerateJointAsk(x, {}, P).get(T);
  const both = enumerateJointAsk('P13', { P22: T }, P).get(T) * prior('P22');
  assert.ok(Math.abs(both - prior('P13') * prior('P22')) > 1e-3);
  // and the answers differ from those of the independent 0.2 prior (0.31 and 0.86)
  const front = ['P13', 'P22', 'P31'];
  const Q = pitJoint(front, independent(0.2));
  assert.ok(Math.abs(p13 - enumerateJointAsk('P13', e, Q).get(T)) > 1e-3);
  assert.ok(Math.abs(p22 - enumerateJointAsk('P22', e, Q).get(T)) > 1e-3);
  close(enumerateJointAsk('P13', e, Q).get(T), 0.31, 0.005);
  close(enumerateJointAsk('P22', e, Q).get(T), 0.86, 0.005);
});

// 13-Quantifying-Uncertainity/ex_30
test('ch13_ex30: with pit prior 0.01, [2,2] almost surely has a pit and [1,3] almost surely not', () => {
  const front = ['P13', 'P22', 'P31'], w = independent(0.01);
  const P = pitJoint(front, w), e = { B12: T, B21: T };
  const p13 = enumerateJointAsk('P13', e, P).get(T), p22 = enumerateJointAsk('P22', e, P).get(T);
  close(p13, countPits(front, w, 'P13'));
  close(p22, countPits(front, w, 'P22'));
  assert.ok(p22 > 0.98 && p13 < 0.02);
});

const neighbours = ([x, y]) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].filter(([a, b]) => a >= 1 && a <= 4 && b >= 1 && b <= 4);

// P(pit or wumpus) of each candidate square, from the full joint distribution of the pits of the
// frontier (Section 13.6) and by counting the wumpus squares
function dangerByEnumeration(observations, candidates) {
  const seen = new Set(observations.keys());
  const frontier = [...new Set([...seen].flatMap((s) => neighbours(s.split(',').map(Number)).map(String)))].filter((s) => !seen.has(s)).sort();
  const names = frontier.map((s) => `P${s.replace(',', '')}`), P = new JointProbDist(names);
  for (const pits of bools(frontier.length)) {
    const holes = new Set(frontier.filter((_, i) => pits[i]));
    const agrees = [...observations].every(([s, [b]]) => b === neighbours(s.split(',').map(Number)).some((n) => holes.has(`${n}`)));
    P.set(pits, agrees ? pits.reduce((w, p) => w * (p ? 0.2 : 0.8), 1) : 0);
  }
  const wumpus = [];
  for (let x = 1; x <= 4; x++) {
    for (let y = 1; y <= 4; y++) {
      const w = `${x},${y}`;
      if (w !== '1,1' && !seen.has(w) && [...observations].every(([s, [, st]]) => st === neighbours(s.split(',').map(Number)).some((n) => `${n}` === w))) wumpus.push(w);
    }
  }
  const result = new Map();
  for (const square of candidates) {
    const k = `${square}`, i = frontier.indexOf(k);
    const pPit = i >= 0 ? enumerateJointAsk(names[i], {}, P).get(true) : 0.2;
    result.set(k, 1 - (1 - pPit) * (1 - (wumpus.includes(k) ? 1 : 0) / wumpus.length));
  }
  return result;
}

// 13-Quantifying-Uncertainity/ex_31
test('ch13_ex31: with no safe square left, the agent risks the square least likely to kill it', () => {
  let risks = 0;
  for (let seed = 0; seed < 30; seed++) {
    const env = new WumpusEnvironment({ size: 4, rng: mulberry32(seed) }), agent = new ProbabilisticWumpusAgent(4);
    for (let step = 0; step < 200 && !env.isDone(); step++) {
      const taken = agent.risks.length;
      env.executeAction(agent.program(env.percept()));
      if (agent.risks.length > taken) { // no unvisited square was provably safe
        risks += 1;
        const [target, candidates] = agent.risks.at(-1);
        assert.ok(!agent.squares().some((s) => !agent.visited.has(`${s}`) && agent.safe(s)));
        const danger = dangerByEnumeration(agent.observations, candidates);
        close(danger.get(`${target}`), Math.min(...danger.values()), 1e-9);
      }
    }
  }
  assert.ok(risks > 10, String(risks));
});
