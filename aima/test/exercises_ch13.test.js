import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RNG, ProbDist, JointProbDist, enumerateJointAsk, enumerateJoint, BayesNet, enumerationAsk, enumerateAll } from '../probability.js';
import { DataSet, NaiveBayesLearner } from '../learning.js';
import { ProbabilisticWumpusAgent } from '../probability.js';
import { WumpusEnvironment, mulberry32, Expr, expr, ttEntails, ttTrue, associate } from '../logic.js';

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
  // as in the community answer
  close(cond(P2, 'A', { B: T, C: T }), 0.5);
  close(cond(P2, 'B', { C: T }), 1);
  close(cond(P2, 'B', {}), 0.5);
  // statement 1 fails for a and b mutually exclusive, P(a) = 0.3, P(b) = 0.5, c always true,
  // as in the community answer
  const P1 = new JointProbDist(['A', 'B', 'C']);
  const ab = { 'true,false': 0.3, 'false,true': 0.5, 'false,false': 0.2, 'true,true': 0 };
  for (const [a, b, c] of bools(3)) P1.set([a, b, c], c ? ab[`${a},${b}`] : 0);
  assert.ok(cond(P1, 'A', { B: T, C: T }) === 0 && cond(P1, 'B', { A: T, C: T }) === 0);
  close(cond(P1, 'A', { C: T }), 0.3);
  close(cond(P1, 'B', { C: T }), 0.5);
  // (3): A and B independent fair coins and C = A xor B
  const P3 = new JointProbDist(['A', 'B', 'C']);
  for (const [a, b, c] of bools(3)) P3.set([a, b, c], c === (a !== b) ? 0.25 : 0);
  close(cond(P3, 'A', { B: T }), cond(P3, 'A', {}));
  assert.notEqual(cond(P3, 'A', { B: T, C: T }), cond(P3, 'A', { C: T }));
  // the same with A = B xor C: as in the community answer
  const P4 = new JointProbDist(['A', 'B', 'C']);
  for (const [a, b, c] of bools(3)) P4.set([a, b, c], a === (b !== c) ? 0.25 : 0);
  close(cond(P4, 'A', { B: T }), 0.5);
  close(cond(P4, 'A', { C: T }), 0.5);
  assert.equal(cond(P4, 'A', { B: T, C: T }), 0);
});

// 13-Quantifying-Uncertainity/ex_4
test('ch13_ex4: de Finetti bets against inconsistent beliefs', () => {
  // the payoffs to Agent 1, who believes P(a) = 0.4, P(b) = 0.3 and P(a or b) = pOr, when Agent 2 bets on
  // a and on b, and on not (a or b), at the odds that Agent 1 considers fair (Figure 13.2)
  const payoffs = (pOr, stake = 10) => {
    const out = {};
    for (const [a, b] of [[T, T], [T, F], [F, T], [F, F]]) {
      let total = 0;
      for (const [holds, p] of [[a, 0.4], [b, 0.3]]) total += holds ? -stake * (1 - p) : stake * p;
      total += a || b ? stake * (1 - pOr) : -stake * pOr;
      out[`${a},${b}`] = Math.round(total * 1e9) / 1e9;
    }
    return out;
  };
  // as in the community answer: P(a & b) = 0.2, the two tables of payoffs, and zero expectation
  close(0.4 + 0.3 - 0.5, 0.2);
  assert.deepEqual(payoffs(0.5), { 'true,true': -8, 'true,false': 2, 'false,true': 2, 'false,false': 2 });
  assert.deepEqual(payoffs(0.7), { 'true,true': -10, 'true,false': 0, 'false,true': 0, 'false,false': 0 });
  for (const [pOr, joint] of [[0.5, { 'true,true': 0.2, 'true,false': 0.2, 'false,true': 0.1, 'false,false': 0.5 }],
    [0.7, { 'true,true': 0, 'true,false': 0.4, 'false,true': 0.3, 'false,false': 0.3 }]]) {
    const P = new JointProbDist(['A', 'B']);
    for (const [k, v] of Object.entries(joint)) P.set(k.split(',').map((x) => x === 'true'), v);
    close(enumerateJointAsk('A', {}, P).get(T), 0.4);
    close(enumerateJointAsk('B', {}, P).get(T), 0.3);
    close(1 - P.get([F, F]), pOr);
    const pay = payoffs(pOr);
    close(Object.keys(joint).reduce((sum, k) => sum + joint[k] * pay[k], 0), 0);
  }
});

// 13-Quantifying-Uncertainity/ex_5
test('ch13_ex5: the atomic events are exclusive and exhaustive, and every sentence is a disjunction of them', () => {
  // as in the community answer: atomic events exclude each other, cover everything, and their
  // disjunction over the models of a proposition is equivalent to it
  const atoms = bools(3).map((vs) => associate('&', ['X1', 'X2', 'X3'].map((x, i) => expr(vs[i] ? x : `~${x}`))));
  atoms.forEach((a, i) => atoms.slice(i + 1).forEach((b) => assert.ok(ttEntails(new Expr('&', a, b), expr('A & ~A')))));
  assert.ok(ttTrue(associate('|', atoms)));
  for (const phi of ['X1 ==> (X2 | ~X3)', '(X1 <=> X2) & X3', 'X1 | X2 | X3']) {
    const dnf = associate('|', atoms.filter((a) => ttEntails(a, expr(phi))));
    assert.ok(ttTrue(new Expr('<=>', dnf, expr(phi))));
  }
});

// 13-Quantifying-Uncertainity/ex_7
test('ch13_ex7: poker hands, royal flushes and fours of a kind', () => {
  // as in the community answer: hands, royal flushes and fours of a kind
  const comb = (n, k) => (k === 0 ? 1 : (comb(n - 1, k - 1) * n) / k);
  const hands = comb(52, 5);
  assert.equal(hands, 2598960);
  assert.ok(hands / 4 === 649740 && hands % 4 === 0);
  let fours = 0;
  for (let r = 0; r < 13; r++) for (let kicker = 0; kicker < 52; kicker++) if (Math.floor(kicker / 4) !== r) fours++;
  assert.ok(fours === 624 && hands / fours === 4165 && hands % fours === 0);
});

// 13-Quantifying-Uncertainity/ex_10
test('ch13_ex10: the problem of points', () => {
  // as in the community answer: E, needing 3 points against 5, wins with probability 99/128
  const pWin = (a, b) => (a === 0 ? 1 : b === 0 ? 0 : (pWin(a - 1, b) + pWin(a, b - 1)) / 2);
  assert.equal(pWin(3, 5), 99 / 128);
  const comb = (n, k) => (k === 0 ? 1 : (comb(n - 1, k - 1) * n) / k);
  for (let a = 1; a <= 6; a++) {
    for (let b = 1; b <= 6; b++) {
      const n = a + b - 1;
      let wins = 0;
      for (let k = a; k <= n; k++) wins += comb(n, k);
      assert.equal(pWin(a, b), wins / 2 ** n);
    }
  }
});

// The payouts of the slot machine of exercises 13.11 and 13.12 for the three reels, in coins
function slotPayout(reels, payouts) {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return payouts[reels[0]];
  if (reels[0] === 'cherry' && reels[1] === 'cherry') return 2;
  return reels[0] === 'cherry' ? 1 : 0;
}
const slotOutcomes = [];
for (const a of ['bar', 'bell', 'lemon', 'cherry']) for (const b of ['bar', 'bell', 'lemon', 'cherry']) for (const c of ['bar', 'bell', 'lemon', 'cherry']) slotOutcomes.push([a, b, c]);

// 13-Quantifying-Uncertainity/ex_11
test('ch13_ex11: the payback of the slot machine and the plays before going broke', () => {
  const payout = (w) => slotPayout(w, { bar: 20, bell: 15, lemon: 5, cherry: 3 });
  // in 64ths
  assert.equal(slotOutcomes.reduce((sum, w) => sum + payout(w), 0), 61); // as in the community answer
  assert.equal(slotOutcomes.filter((w) => payout(w) > 0).length, 19); // as in the community answer
  assert.equal(slotOutcomes.filter((w) => payout(w) > 1).length, 7); // as in the community answer
  // Wald's identity: the coins decrease by at most 1 per play, so the player goes broke exactly at 0,
  // after 10 / (1 - 61/64) = 640/3 plays on average, as in the community answer
  assert.equal(10 * 64 / (64 - 61), 640 / 3);
});

// 13-Quantifying-Uncertainity/ex_12
test('ch13_ex12: the slot machine of the 4th edition, mean and median plays from 8 coins', () => {
  // as in the community answer: payback 63/64, a payout with probability 19/64 (7/64 a net gain),
  // mean 512 plays (Wald) and median 15 plays from 8 coins
  const payout = new Map();
  for (const w of slotOutcomes) {
    const win = slotPayout(w, { bar: 21, bell: 16, lemon: 5, cherry: 3 });
    payout.set(win, (payout.get(win) ?? 0) + 1 / 64);
  }
  const dist = new ProbDist('Payout', payout);
  assert.equal([...payout].reduce((sum, [w, p]) => sum + w * p, 0), 63 / 64);
  assert.equal(1 - dist.get(0), 19 / 64);
  assert.equal([...payout].filter(([w]) => w > 1).reduce((sum, [, p]) => sum + p, 0), 7 / 64);
  assert.equal(8 / (1 - 63 / 64), 512);
  let coins = new Map([[8, 1]]), broke = 0, t = 0;
  while (broke < 0.5) {
    t++;
    const next = new Map();
    for (const [c, p] of coins) {
      for (const [w, q] of payout) {
        if (c - 1 + w === 0) broke += p * q;
        else next.set(c - 1 + w, (next.get(c - 1 + w) ?? 0) + p * q);
      }
    }
    coins = next;
  }
  assert.equal(t, 15);
  close(broke, 0.514, 5e-4);
});

// The largest n for which a code correcting one error in n + 1 bits succeeds with probability 1 - delta
function largestN(eps, delta) {
  const correct = (n) => (1 - eps) ** (n + 1) + (n + 1) * eps * (1 - eps) ** n;
  let n = 0;
  while (correct(n + 1) >= 1 - delta) n++;
  return [n, correct];
}

// 13-Quantifying-Uncertainity/ex_13
test('ch13_ex13: the longest message that one parity bit protects, eps = 0.001', () => {
  const [n, correct] = largestN(0.001, 0.01);
  assert.equal(n, 147); // as in the community answer
  assert.ok(correct(147).toFixed(6) === '0.990125' && correct(148).toFixed(6) === '0.989998'); // as in the community answer
});

// 13-Quantifying-Uncertainity/ex_14
test('ch13_ex14: the longest message that one parity bit protects, eps = 0.002', () => {
  // as in the community answer: with eps = 0.002 and delta = 0.01 the largest n is 73
  const [n, correct] = largestN(0.002, 0.01);
  assert.equal(n, 73);
  close(correct(73), 0.99018, 1e-5);
  close(correct(74), 0.98992, 1e-5);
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
  // as in the community answer
  close(enumerateJointAsk('Cavity', {}, P).get(T), 0.2);
  close(tableSum(P, (t, c, k) => c && (t || k)), 0.192);
  close(tableSum(P, (t, c, k) => !c && (t || k)), 0.224);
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
  // as in the community answer
  assert.equal(enumerateJointAsk('Cavity', { Catch: T }, P).get(T).toFixed(4), '0.5294');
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
  assert.deepEqual([pa.toFixed(4), pb.toFixed(4)], ['0.0876', '0.1538']); // as in the community answer
});

// 13-Quantifying-Uncertainity/ex_17
test('ch13_ex17: a coin of unknown bias, 0.9 or 0.1', () => {
  // as in the community answer: with x equal to 0.9 or 0.1, P(H2) = 0.5 but P(H2 | H1) = 0.82
  const net = new BayesNet([['Bias', '', 0.5], ['H1', 'Bias', { T: 0.9, F: 0.1 }], ['H2', 'Bias', { T: 0.9, F: 0.1 }]]);
  close(enumerationAsk('H2', {}, net).get(T), 0.5);
  close(enumerationAsk('H2', { H1: T }, net).get(T), 0.82);
  for (const bias of [T, F]) close(enumerationAsk('H2', { H1: T, Bias: bias }, net).get(T), bias ? 0.9 : 0.1);
});

// 13-Quantifying-Uncertainity/ex_18
test('ch13_ex18: posterior of a rare disease (1 in 10000) after a 99% accurate test', () => {
  const p = enumerationAsk('Disease', { Positive: T }, testNet(1e-4, 0.99, 0.01)).get(T);
  close(p, bayes(1e-4, 0.99, 0.01), 1e-12);
  assert.ok(p < 0.01);
  assert.equal(p.toFixed(4), '0.0098'); // as in the community answer
});

// 13-Quantifying-Uncertainity/ex_19
test('ch13_ex19: posterior of a rare disease (1 in 100000) after a 99% accurate test', () => {
  const p = enumerationAsk('Disease', { Positive: T }, testNet(1e-5, 0.99, 0.01)).get(T);
  close(p, bayes(1e-5, 0.99, 0.01), 1e-12);
  assert.ok(p < enumerationAsk('Disease', { Positive: T }, testNet(1e-4, 0.99, 0.01)).get(T));
  assert.equal(p.toFixed(5), '0.00099'); // as in the community answer
});

// 13-Quantifying-Uncertainity/ex_22
test('ch13_ex22: the fake coin after k heads among n coins', () => {
  for (const n of [2, 5, 10]) {
    for (const k of [1, 2, 4, 6]) {
      const specs = [['Fake', '', 1 / n]];
      const e = {};
      for (let i = 1; i <= k; i++) { specs.push([`H${i}`, 'Fake', { T: 1, F: 0.5 }]); e[`H${i}`] = T; }
      const net = new BayesNet(specs);
      close(enumerationAsk('Fake', e, net).get(T), 2 ** k / (2 ** k + n - 1), 1e-12);
      // the procedure errs when a normal coin gives k heads
      close(enumerateAll(net.variables, { ...e, Fake: F }, net), ((n - 1) / n) * 2 ** -k, 1e-12);
      // as in the community answer: 2^k / (2^k + n - 1), and an error of 0.014 for n = 10, k = 6
      if (n === 10 && k === 6) assert.equal(enumerateAll(net.variables, { ...e, Fake: F }, net).toFixed(3), '0.014');
    }
  }
});

// 13-Quantifying-Uncertainity/ex_23
test('ch13_ex23: normalizing the unnormalised meningitis values', () => {
  const pm = 1 / 50000, psm = 0.7, psnm = 0.01;
  const D = new ProbDist('M', { m: psm * pm, notm: psnm * (1 - pm) });
  close(D.get('m') + D.get('notm'), 1, 1e-12);
  close(D.get('m') / D.get('notm'), (psm * pm) / (psnm * (1 - pm)), 1e-9);
  // as in the community answer
  close(psm * pm, 0.000014, 1e-15);
  close(psnm * (1 - pm), 0.0099998, 1e-15);
  assert.equal(D.get('m').toFixed(4), '0.0014');
});

// 13-Quantifying-Uncertainity/ex_26
test('ch13_ex26: the taxi is more likely green with a 0.1 blue prior and 75% reliability', () => {
  const net = (prior) => new BayesNet([['Blue', '', prior], ['LooksBlue', 'Blue', { T: 0.75, F: 0.25 }]]);
  const p = enumerationAsk('Blue', { LooksBlue: T }, net(0.1)).get(T);
  close(p, bayes(0.1, 0.75, 0.25));
  assert.ok(p < 0.5);
  close(enumerationAsk('Blue', { LooksBlue: T }, net(0.5)).get(T), 0.75);
  close(p, 0.25); // as in the community answer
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
  // the likelihoods of the community answer, with E1 true, E3 false and E2 unobserved: as in the community answer
  const net2 = new BayesNet([['Cause', '', 0.3], ['E1', 'Cause', { T: 0.8, F: 0.3 }], ['E2', 'Cause', { T: 0.4, F: 0.9 }],
    ['E3', 'Cause', { T: 0.6, F: 0.5 }]]);
  close(0.3 * 0.8 * 0.4, 0.096);
  close(0.7 * 0.3 * 0.5, 0.105);
  assert.equal(enumerationAsk('Cause', { E1: T, E3: F }, net2).get(T).toFixed(3), '0.478');
});

// 13-Quantifying-Uncertainity/ex_28
test('ch13_ex28: naive Bayes text categorization on a toy bag-of-words corpus', () => {
  // words: ball goal team vote law party; the last attribute is the category
  const docs = [
    [1, 1, 0, 0, 0, 0, 'sport'], [1, 0, 1, 0, 0, 0, 'sport'], [0, 1, 1, 0, 0, 1, 'sport'], [1, 1, 1, 0, 0, 0, 'sport'],
    [0, 0, 0, 1, 1, 0, 'politics'], [0, 0, 0, 1, 0, 1, 'politics'], [1, 0, 0, 0, 1, 1, 'politics'], [0, 0, 0, 1, 1, 1, 'politics'],
  ];
  const h = NaiveBayesLearner(new DataSet({ examples: docs }), false);
  assert.equal(h([1, 1, 0, 0, 0, 0]), 'sport'); // "ball goal", as in the community answer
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
  // as in the community answer: the remaining pits fall among the 10 squares off the frontier, so
  // 21/76 and 66/76, and 13/455 for two given squares among the 15 other than [1,1]
  close(p13, 21 / 76);
  close(p22, 66 / 76);
  const comb = (n, k) => (k === 0 ? 1 : (comb(n - 1, k - 1) * n) / k);
  assert.equal(comb(15, 3), 455);
  close(comb(13, 1) / comb(15, 3), 13 / 455);
  close(comb(14, 2) / comb(15, 3), 0.2);
});

// 13-Quantifying-Uncertainity/ex_30
test('ch13_ex30: with pit prior 0.01, [2,2] almost surely has a pit and [1,3] almost surely not', () => {
  const front = ['P13', 'P22', 'P31'], w = independent(0.01);
  const P = pitJoint(front, w), e = { B12: T, B21: T };
  const p13 = enumerateJointAsk('P13', e, P).get(T), p22 = enumerateJointAsk('P22', e, P).get(T);
  close(p13, countPits(front, w, 'P13'));
  close(p22, countPits(front, w, 'P22'));
  assert.ok(p22 > 0.98 && p13 < 0.02);
  assert.deepEqual([p13.toFixed(4), p22.toFixed(4)], ['0.0197', '0.9902']); // as in the community answer
});

// 13-Quantifying-Uncertainity/ex_25
test('ch13_ex25: X and Y are independent given Z iff ag = ce and bh = df', () => {
  // as in the community answer: X and Y are independent given Z iff ag = ce and bh = df
  const order = [[T, T, T], [T, T, F], [T, F, T], [T, F, F], [F, T, T], [F, T, F], [F, F, T], [F, F, F]];
  const joint = (entries) => { const P = new JointProbDist(['X', 'Y', 'Z']); order.forEach((k, i) => P.set(k, entries[i])); return P; };
  const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  const condIndep = (P) => [T, F].every((y) => [T, F].every((z) => near(cond(P, 'X', { Y: y, Z: z }), cond(P, 'X', { Z: z }))));
  const rng = mulberry32(25);
  for (let i = 0; i < 50; i++) {
    const pz = rng(), px = [rng(), rng()], py = [rng(), rng()];
    const ent = order.map(([x, y, z]) => { const j = z ? 0 : 1; return (z ? pz : 1 - pz) * (x ? px[j] : 1 - px[j]) * (y ? py[j] : 1 - py[j]); });
    let [a, b, c, d, e, f, g, h] = ent;
    assert.ok(condIndep(joint(ent)));
    assert.ok(Math.abs(a * g - c * e) < 1e-12 && Math.abs(b * h - d * f) < 1e-12);
    const noisy = ent.map((v) => v + rng()), total = noisy.reduce((s, v) => s + v, 0);
    [a, b, c, d, e, f, g, h] = noisy.map((v) => v / total);
    assert.equal(condIndep(joint(noisy.map((v) => v / total))), near(a * g, c * e) && near(b * h, d * f));
  }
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
