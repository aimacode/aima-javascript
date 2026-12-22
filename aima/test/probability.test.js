import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RNG, DTAgentProgram, ProbDist, JointProbDist, eventValues, enumerateJointAsk, enumerateJoint, BayesNode, BayesNet,
  DiscreteBayesNet, readBif, insurance, burglary, sprinkler, gaussianProbability, logisticProbability,
  ContinuousBayesNode, enumerationAsk, enumerateAll, eliminationAsk, priorSample, consistentWith, rejectionSampling,
  likelihoodWeighting, gibbsAsk, HiddenMarkovModel, forward, forwardBackward, viterbi, fixedLagSmoothing,
  particleFiltering, KalmanFilter, kalmanFilter, DynamicBayesNet, om, generateCitationWorld, generateSeismicWorld,
  generateRadarWorld, FONT, render, generateImage, letterBigramModel, generateMarkovLetters, DecisionNetwork,
  InformationGatheringAgent, generateLetters, uniformEarth, markovBlanket, dSeparated,
  forwardLikelihood, isIndependent, Factor,
} from '../probability.js';
import { hmmSample, hmmMixture, mazeHmm } from '../probability.js';
import { ProbabilisticWumpusAgent } from '../probability.js';
import { pit as pitAt, wumpus as wumpusAt, breeze as breezeAt, stench as stenchAt } from '../logic.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const closeAll = (xs, ys, tol = 1e-4) => { assert.equal(xs.length, ys.length); xs.forEach((x, i) => close(x, ys[i], tol)); };

test('DTAgentProgram picks the action of maximum expected utility (Figure 12.1)', () => {
  const belief = {
    history: [], pRain: 0.5,
    observe(action, percept) { this.history.push([action, percept]); this.pRain = percept === 'cloudy' ? 0.9 : 0.1; },
    actions: () => ['take', 'leave'],
    expectedOutcomeUtility(a) { return a === 'take' ? 0.8 : 1 - this.pRain; },
  };
  const program = DTAgentProgram(belief);
  assert.equal(program('cloudy'), 'take');
  assert.equal(program('sunny'), 'leave');
  assert.deepEqual(belief.history, [[null, 'cloudy'], ['take', 'sunny']]);
});

test('ProbDist', () => {
  const P = new ProbDist('Flip');
  P.set('H', 0.25); P.set('T', 0.75);
  assert.equal(P.get('H'), 0.25);
  assert.equal(P.get('X'), 0);
  const Q = new ProbDist('X', { lo: 125, med: 375, hi: 500 });
  assert.deepEqual([Q.get('lo'), Q.get('med'), Q.get('hi')], [0.125, 0.375, 0.5]);
});

test('enumerateJointAsk on the dentist joint distribution (Figure 12.3)', () => {
  const P = new JointProbDist(['Toothache', 'Cavity', 'Catch']);
  const T = true, F = false;
  P.set([T, T, T], 0.108); P.set([T, T, F], 0.012); P.set([F, T, T], 0.072); P.set([F, T, F], 0.008);
  P.set([T, F, T], 0.016); P.set([T, F, F], 0.064); P.set([F, F, T], 0.144); P.set([F, F, F], 0.576);
  const PC = enumerateJointAsk('Cavity', { Toothache: T }, P);
  close(PC.get(true), 0.6);
  close(PC.get(false), 0.4);
  close(enumerateJoint(['Catch'], { Toothache: T, Cavity: T }, P), 0.12);
  assert.deepEqual(eventValues({ A: 10, B: 9, C: 8 }, ['C', 'A']), [8, 10]);
});

test('isIndependent', () => {
  const P = new JointProbDist(['X', 'Y']);
  for (const x of [0, 1]) for (const y of [0, 1]) P.set([x, y], 0.25);
  assert.equal(enumerateJointAsk('X', { Y: 1 }, P).showApprox(), '0: 0.5, 1: 0.5');
  assert.ok(isIndependent(['X', 'Y'], P));
  const Q = new JointProbDist(['X', 'Y']);
  Q.set([0, 0], 0.25); Q.set([0, 1], 0.5); Q.set([1, 0], 0.125); Q.set([1, 1], 0.125);
  assert.ok(!isIndependent(['X', 'Y'], Q));
});

test('isIndependent with a tolerance', () => {
  // Weather is independent of Cavity [Section 12.4]: each entry of the joint is a product such as
  // 0.2 * 0.6, which the conditional distributions match only up to rounding
  const weather = { sunny: 0.6, rain: 0.1, cloudy: 0.29, snow: 0.01 };
  const P = new JointProbDist(['Cavity', 'Weather']);
  for (const [cavity, p] of [[true, 0.2], [false, 0.8]]) for (const [w, q] of Object.entries(weather)) P.set([cavity, w], p * q);
  assert.ok(isIndependent(['Cavity', 'Weather'], P));
  P.set([true, 'sunny'], 0.2 * 0.6 + 0.01); P.set([true, 'rain'], 0.2 * 0.1 - 0.01);
  assert.ok(!isIndependent(['Cavity', 'Weather'], P));
});

test('Factor given by hand, its pointwise product and summing out (Figure 13.12)', () => {
  const T = true, F = false, bn = new BayesNet();
  const f1 = new Factor(['A', 'B'], [[[T, T], 0.3], [[T, F], 0.7], [[F, T], 0.9], [[F, F], 0.1]]);
  const f2 = new Factor(['B', 'C'], [[[T, T], 0.2], [[T, F], 0.8], [[F, T], 0.6], [[F, F], 0.4]]);
  const f3 = f1.pointwiseProduct(f2, bn);
  const table = [[T, T, T, 0.06], [T, T, F, 0.24], [T, F, T, 0.42], [T, F, F, 0.28],
    [F, T, T, 0.18], [F, T, F, 0.72], [F, F, T, 0.06], [F, F, F, 0.04]];
  for (const [a, b, c, p] of table) close(f3.p({ A: a, B: b, C: c }), p, 1e-12);
  const f4 = f3.sumOut('A', bn);
  for (const [b, c, p] of [[T, T, 0.24], [T, F, 0.96], [F, T, 0.48], [F, F, 0.32]]) close(f4.p({ B: b, C: c }), p, 1e-12);
});

test('BayesNet and BayesNode', () => {
  const alarm = burglary.variableNode('Alarm');
  assert.equal(alarm.p(true, { Burglary: true, Earthquake: true }), 0.95);
  close(alarm.p(false, { Burglary: false, Earthquake: true }), 0.71);
  assert.equal(new BayesNode('W', '', 0.75).p(false, {}), 0.25);
  const net = new BayesNet([['Rain', '', 0.2], ['Sprinkler', 'Rain', { T: 0.01, F: 0.4 }],
    ['WetGrass', 'Sprinkler Rain', { 'T,T': 0.99, 'T,F': 0.9, 'F,T': 0.8, 'F,F': 0.0 }]]);
  assert.deepEqual(net.variableNode('Rain').children.map((n) => n.variable), ['Sprinkler', 'WetGrass']);
  assert.throws(() => net.add(['Mud', 'Cloudy', { T: 0.5, F: 0.1 }]));
  close(enumerationAsk('Rain', { WetGrass: true }, net).get(true), 0.16038 / 0.44838);
});

test('enumerationAsk and eliminationAsk agree with the book (Section 13.3)', () => {
  for (const ask of [enumerationAsk, eliminationAsk]) {
    const P = ask('Burglary', { JohnCalls: true, MaryCalls: true }, burglary);
    assert.equal(P.showApprox(), 'false: 0.716, true: 0.284');
    assert.equal(ask('Burglary', { JohnCalls: true }, burglary).showApprox(), 'false: 0.984, true: 0.0163');
    close(ask('Cloudy', { Rain: true }, sprinkler).get(true), 0.8);
  }
});

test('eliminationAsk with an elimination order and a trace of the factor scopes (Section 13.3.2)', () => {
  const e = { JohnCalls: true, MaryCalls: true };
  // the default order sums out Alarm, which makes f(B, E), and then Earthquake, which makes f(B)
  let trace = [];
  assert.equal(eliminationAsk('Burglary', e, burglary, { trace }).showApprox(), 'false: 0.716, true: 0.284');
  assert.deepEqual(trace, [['Alarm', new Set(['Burglary', 'Earthquake'])], ['Earthquake', new Set(['Burglary'])]]);
  // summing out Earthquake first makes f(A, B) instead, with the same answer
  trace = [];
  assert.equal(eliminationAsk('Burglary', e, burglary, { order: ['Earthquake', 'Alarm'], trace }).showApprox(),
    'false: 0.716, true: 0.284');
  assert.deepEqual(trace, [['Earthquake', new Set(['Alarm', 'Burglary'])], ['Alarm', new Set(['Burglary'])]]);
  // with no evidence the calls are hidden too: summed out first they leave factors of Alarm
  // alone, and every order gives the prior
  const permutations = (xs) => (xs.length <= 1 ? [xs]
    : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
  for (const order of permutations(['Earthquake', 'Alarm', 'JohnCalls', 'MaryCalls'])) {
    trace = [];
    close(eliminationAsk('Burglary', {}, burglary, { order, trace }).get(true), 0.001);
    assert.deepEqual(trace.map(([v]) => v), order);
  }
  trace = [];
  eliminationAsk('Burglary', {}, burglary, { order: ['JohnCalls', 'MaryCalls', 'Alarm', 'Earthquake'], trace });
  assert.deepEqual(trace.map(([, scope]) => scope),
    [new Set(['Alarm']), new Set(['Alarm']), new Set(['Burglary', 'Earthquake']), new Set(['Burglary'])]);
  assert.throws(() => eliminationAsk('Burglary', { JohnCalls: true }, burglary, { order: ['Alarm'] }));
});

test('markovBlanket (Section 13.2.1)', () => {
  // [Figure 13.2] the alarm screens the burglary from the calls
  assert.deepEqual(markovBlanket(burglary, 'Alarm'), new Set(['Burglary', 'Earthquake', 'JohnCalls', 'MaryCalls']));
  assert.deepEqual(markovBlanket(burglary, 'Burglary'), new Set(['Earthquake', 'Alarm']));
  assert.deepEqual(markovBlanket(burglary, 'JohnCalls'), new Set(['Alarm']));
  // [Figure 13.15a] Rain is in the blanket of Sprinkler as the other parent of WetGrass
  assert.deepEqual(markovBlanket(sprinkler, 'Sprinkler'), new Set(['Cloudy', 'Rain', 'WetGrass']));
});

test('dSeparated (Section 13.2.1)', () => {
  // [Figure 13.2] the causes of the alarm are independent until it, or a call it makes, is observed
  assert.ok(dSeparated(burglary, 'Burglary', 'Earthquake'));
  assert.ok(!dSeparated(burglary, 'Burglary', 'Earthquake', 'Alarm'));
  assert.ok(!dSeparated(burglary, 'Burglary', 'Earthquake', ['MaryCalls']));
  assert.ok(!dSeparated(burglary, 'JohnCalls', 'MaryCalls'));
  assert.ok(dSeparated(burglary, 'JohnCalls', 'MaryCalls', 'Alarm'));
  assert.ok(dSeparated(burglary, ['Burglary', 'Earthquake'], ['JohnCalls', 'MaryCalls'], 'Alarm'));
  // [Figure 13.15a] Sprinkler and Rain have the common cause Cloudy and the common effect WetGrass
  assert.ok(!dSeparated(sprinkler, 'Sprinkler', 'Rain'));
  assert.ok(dSeparated(sprinkler, 'Sprinkler', 'Rain', 'Cloudy'));
  assert.ok(!dSeparated(sprinkler, 'Sprinkler', 'Rain', ['Cloudy', 'WetGrass']));
  assert.ok(dSeparated(sprinkler, 'Cloudy', 'WetGrass', ['Sprinkler', 'Rain']));
});

test('d-separation implies conditional independence', () => {
  // whenever X and Y are d-separated by Z, P(X | y, z) = P(X | z) for all the values of positive probability
  const subsets = (xs) => xs.reduce((acc, x) => [...acc, ...acc.map((s) => [...s, x])], [[]]);
  const assignments = (n) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, i) => Boolean((m >> i) & 1)));
  let checked = 0;
  for (const bn of [burglary, sprinkler]) {
    bn.variables.forEach((X, i) => bn.variables.slice(i + 1).forEach((Y) => {
      for (const Z of subsets(bn.variables.filter((v) => v !== X && v !== Y))) {
        if (!dSeparated(bn, X, Y, Z)) continue;
        for (const [y, ...zs] of assignments(Z.length + 1)) {
          const z = Object.fromEntries(Z.map((v, k) => [v, zs[k]])), yz = { ...z, [Y]: y };
          // impossible evidence, e.g., wet grass with no sprinkler and no rain
          if (enumerateAll(bn.variables, yz, bn) === 0) continue;
          close(enumerationAsk(X, yz, bn).get(true), enumerationAsk(X, z, bn).get(true));
          checked++;
        }
      }
    }));
  }
  assert.ok(checked > 0);
});

test('discrete networks, BIF reading and the insurance network', () => {
  const net = new DiscreteBayesNet([
    ['Rain', '', ['none', 'light', 'heavy'], { '': [0.6, 0.3, 0.1] }],
    ['Traffic', 'Rain', ['low', 'high'], { none: [0.9, 0.1], light: [0.6, 0.4], heavy: [0.2, 0.8] }]]);
  for (const ask of [enumerationAsk, eliminationAsk]) {
    const q = ask('Rain', { Traffic: 'high' }, net);
    close(q.get('none'), 0.06 / 0.26); close(q.get('light'), 0.12 / 0.26); close(q.get('heavy'), 0.08 / 0.26);
  }
  const bif = readBif(`network n { }
    variable A { type discrete [ 2 ] { yes, no }; }
    variable B { type discrete [ 3 ] { lo, mid, hi }; }
    probability ( A ) { table 0.3, 0.7; }
    probability ( B | A ) {
      (yes) 0.2, 0.3, 0.5;
      (no)  0.1, 0.1, 0.8;
    }`);
  assert.deepEqual(bif.variableValues('B'), ['lo', 'mid', 'hi']);
  assert.deepEqual(bif.variableNode('B').parents, ['A']);
  assert.equal(bif.variableNode('A').p('yes', {}), 0.3);
  assert.equal(bif.variableNode('B').p('hi', { A: 'no' }), 0.8);
  const ins = insurance();
  assert.equal(ins.variables.length, 27);
  assert.deepEqual(ins.variableValues('Age'), ['Adolescent', 'Adult', 'Senior']);
  const age = eliminationAsk('Age', {}, ins);
  closeAll([age.get('Adolescent'), age.get('Adult'), age.get('Senior')], [0.2, 0.6, 0.2], 1e-3);
});

test('hybrid Bayesian network nodes (Section 13.2.3)', () => {
  close(gaussianProbability({ sigma: 0.5, b: 1, a: { h1: 0.5, h2: 1.5 } }, { h1: 0.6, h2: 0.3 }, 1), 0.2590351913317835);
  const p = logisticProbability({ mu: 0.5, sigma: 0.5 }, { h1: 0.6, h2: 0.3 }, true);
  close(p + logisticProbability({ mu: 0.5, sigma: 0.5 }, { h1: 0.6, h2: 0.3 }, false), 1);
  const cost = new ContinuousBayesNode('Cost', 'Subsidy', 'Harvest',
    { true: { a: { Harvest: -0.5 }, b: 5, sigma: 1 }, false: { a: { Harvest: -0.5 }, b: 10, sigma: 1 } }, 'c');
  assert.deepEqual(cost.parents, ['Subsidy', 'Harvest']);
  close(cost.continuousP(4, { Harvest: 2 }, { Subsidy: true }), 1 / Math.sqrt(2 * Math.PI));
  assert.ok(cost.continuousP(4, { Harvest: 2 }, { Subsidy: false }) < 1e-5);
  const buys = new ContinuousBayesNode('Buys', '', 'Cost', { '': { mu: 6, sigma: 1 } }, 'd');
  close(buys.continuousP(true, { Cost: 6 }, {}), 0.5);
  assert.ok(buys.continuousP(true, { Cost: 3 }, {}) > 0.9 && buys.continuousP(true, { Cost: 9 }, {}) < 0.1);
});

test('priorSample follows the joint distribution (Figure 13.16)', () => {
  const rng = new RNG(42), n = 20000;
  const samples = Array.from({ length: n }, () => priorSample(sprinkler, rng));
  close(samples.filter((s) => s.Rain).length / n, 0.5, 0.02);
  close(samples.filter((s) => s.Sprinkler).length / n, 0.3, 0.02);
  assert.ok(consistentWith(samples[0], {}) && consistentWith(samples[0], samples[0]));
  assert.ok(!consistentWith({ A: true }, { A: false }));
});

test('rejectionSampling, likelihoodWeighting and gibbsAsk approach the exact posterior', () => {
  const exact = enumerationAsk('Rain', { Sprinkler: true }, sprinkler).get(true);
  close(rejectionSampling('Rain', { Sprinkler: true }, sprinkler, 10000, new RNG(47)).get(true), exact, 0.05);
  close(likelihoodWeighting('Rain', { Sprinkler: true }, sprinkler, 10000, new RNG(1017)).get(true), exact, 0.05);
  close(likelihoodWeighting('Burglary', { JohnCalls: true, MaryCalls: true }, burglary, 20000, new RNG(3)).get(true),
    0.284, 0.06);
  close(gibbsAsk('Cloudy', { Rain: true }, sprinkler, 5000, new RNG(7)).get(true), 0.8, 0.05);
});

const umbrella = () => new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0.2], [0.1, 0.8]]);

// P(X_k = rain | e_1:t) by summing over all the state sequences
function bruteSmoothing(hmm, ev) {
  const t = ev.length, sums = Array.from({ length: t + 1 }, () => [0, 0]);
  for (let mask = 0; mask < 2 ** (t + 1); mask++) {
    const x = Array.from({ length: t + 1 }, (_, k) => (mask >> k) & 1);
    let p = hmm.prior[x[0]];
    for (let k = 1; k <= t; k++) p *= hmm.transitionModel[x[k - 1]][x[k]] * hmm.sensorDist(ev[k - 1])[x[k]];
    x.forEach((s, k) => { sums[k][s] += p; });
  }
  return sums.map(([a, b]) => a / (a + b));
}

test('forwardBackward smooths in time order (Figure 14.4)', () => {
  const hmm = umbrella();
  const sv = forwardBackward(hmm, [true, true, false, true, true]);
  closeAll(sv.map((v) => v[0]), [0.8673, 0.8204, 0.3075, 0.8204, 0.8673]);
  const ev = [true, true, false];
  closeAll(forwardBackward(hmm, ev).map((v) => v[0]), bruteSmoothing(hmm, ev).slice(1), 1e-9);
});

test('forwardLikelihood (Section 14.2.1)', () => {
  // [Figure 14.2] the umbrella world, with the prior <0.5, 0.5> of Rain_0
  const hmm = umbrella();
  close(forwardLikelihood(hmm, []), 1);
  close(forwardLikelihood(hmm, [true]), 0.55);
  // the unnormalized message after day 1 is <0.45, 0.1>, its prediction <0.345, 0.205>, and the
  // umbrella of day 2 weights it to <0.3105, 0.041>
  close(forwardLikelihood(hmm, [true, true]), 0.3515);
  // the likelihoods of all the evidence sequences of a given length sum to 1, and each is the
  // sum over the hidden sequences of the joint probability
  const sequences = (t) => Array.from({ length: 2 ** t }, (_, m) => Array.from({ length: t }, (_, i) => Boolean((m >> i) & 1)));
  for (let t = 1; t <= 4; t++) close(sequences(t).reduce((s, ev) => s + forwardLikelihood(hmm, ev), 0), 1);
  const ev = [true, true, false, true];
  let joint = 0;
  for (const bits of sequences(ev.length + 1)) {
    const x = bits.map((b) => (b ? 0 : 1));
    let p = hmm.prior[x[0]];
    ev.forEach((e, i) => { p *= hmm.transitionModel[x[i]][x[i + 1]] * hmm.sensorDist(e)[x[i + 1]]; });
    joint += p;
  }
  close(forwardLikelihood(hmm, ev), joint);
});

test('viterbi finds the most likely sequence (Figure 14.5)', () => {
  let [path, probs] = viterbi(umbrella(), [true, true, false, true, true]);
  assert.deepEqual(path, [true, true, false, true, true]);
  closeAll(probs, [0.8182, 0.5155, 0.1237, 0.0334, 0.0210]);
  [path, probs] = viterbi(umbrella(), [true, false, true, false, true]);
  assert.deepEqual(path, [true, false, false, false, true]);
  closeAll(probs, [0.8182, 0.1964, 0.0275, 0.0154, 0.0042]);
});

test('fixedLagSmoothing (Figure 14.6)', () => {
  closeAll(fixedLagSmoothing(false, umbrella(), 2, [true, false, true, false, true], 4), [0.2259, 0.7741]);
  assert.equal(fixedLagSmoothing(false, umbrella(), 5, [true, false, true, false, true], 4), null);
  closeAll(fixedLagSmoothing(true, umbrella(), 1, [true, true, false, true, true], 4), [0.2839, 0.7161]);
});

test('particleFiltering resamples towards the likely state (Figure 14.17)', () => {
  const s = particleFiltering(true, 2000, umbrella(), new RNG(5));
  assert.equal(s.length, 2000);
  assert.ok(s.every((x) => x === 'A' || x === 'B'));
  // the posterior of rain after one umbrella is 0.818
  close(s.filter((x) => x === 'A').length / 2000, 0.818, 0.05);
});

test('kalmanFilter (Section 14.4)', () => {
  let kf = new KalmanFilter([[1]], [[1]], [[2]], [[1]]);
  const [[mean, cov]] = kalmanFilter(kf, [0], [[1]], [2.5]);
  close(mean[0], 1.875);
  close(cov[0][0], 0.75);
  kf = new KalmanFilter([[1, 1], [0, 1]], [[1, 0]], [[0.01, 0], [0, 0.01]], [[1]]);
  const est = kalmanFilter(kf, [0, 0], [[1, 0], [0, 1]], [1, 2, 3, 4, 5]);
  assert.equal(est.length, 5);
  assert.ok(est[4][0][1] > 0);
  kf = new KalmanFilter([[1]], [[1]], [[1]], [[1]]);
  close(kalmanFilter(kf, [0], [[1]], Array(60).fill(0))[59][1][0][0], (Math.sqrt(5) - 1) / 2, 1e-6);
});

test('DynamicBayesNet unrolls and filters like the HMM (Section 14.5)', () => {
  const dbn = new DynamicBayesNet([['Rain', '', 0.5]], [['Rain', 'Rain_prev', { T: 0.7, F: 0.3 }]],
    [['Umbrella', 'Rain', { T: 0.9, F: 0.2 }]]);
  assert.deepEqual(dbn.unroll(2).variables, ['Rain_0', 'Rain_1', 'Umbrella_1', 'Rain_2', 'Umbrella_2']);
  close(dbn.filter([{ Umbrella: true }], 'Rain').get(true), 0.8182, 1e-4);
  close(dbn.filter([{ Umbrella: true }, { Umbrella: true }], 'Rain').get(true), 0.8834, 1e-4);
  const seq = [true, true, false, true, true], hmm = umbrella();
  let fv = hmm.prior;
  for (const e of seq) fv = forward(hmm, fv, e);
  close(dbn.filter(seq.map((e) => ({ Umbrella: e })), 'Rain').get(true), fv[0]);
});

test('chapter 15 generative programs', () => {
  const rng = new RNG(0);
  const xs = Array.from({ length: 2001 }, () => om(3, 1, rng)).sort((a, b) => a - b);
  assert.ok(xs[1000] > 500 && xs[1000] < 2000);
  const [researchers, papers, citations] = generateCitationWorld(20, new RNG(1));
  assert.ok(citations.length === 20 && papers.length > 0);
  assert.ok(citations.every((c) => papers.includes(c.citedPaper) && researchers.includes(c.citedPaper.author)));
  const [events, detections] = generateSeismicWorld([[0, 0], [45, 90]], 36000, 1 / 1800, 1 / 600, undefined, new RNG(2));
  assert.ok(events.length > 0 && detections.length > 0);
  assert.ok(detections.every((d) => d.event === null || d.onsetTime > d.event.time - 20));
  assert.ok(detections.some((d) => d.event === null) && detections.some((d) => d.event !== null));
  const [aircraft, blips] = generateRadarWorld(30, { rng: new RNG(3) });
  assert.ok(aircraft.length > 0 && blips.every((b) => b.time >= 0 && b.time < 30));
  for (const a of aircraft) {
    const times = [...a.track.keys()].sort((x, y) => x - y);
    assert.equal(times[0], a.entryTime);
    times.forEach((t, i) => assert.equal(t, times[0] + i));
  }
  assert.ok(blips.some((b) => b.source === null) && blips.some((b) => b.source !== null));
  const clean = render(['l'], 32, 128), ones = [...FONT.l].filter((c) => c === '1').length;
  assert.equal(clean.flat().reduce((a, b) => a + b, 0), ones);
  assert.equal(clean.slice(10, 15).flatMap((row) => row.slice(10, 13)).reduce((a, b) => a + b, 0), ones);
  const [letters, image] = generateImage(new RNG(4));
  assert.equal(image.length, 32);
  assert.equal(image[0].length, 128);
  const ref = render(letters, 32, 128);
  const meanDiff = image.flat().reduce((s, x, i) => s + x - ref.flat()[i], 0) / (32 * 128);
  assert.ok(Math.abs(meanDiff) < 0.05);
  const [initial, transition] = letterBigramModel(['ab', 'ab']);
  assert.deepEqual([...initial], [['a', 1]]);
  assert.deepEqual([...transition.get('a')], [['b', 1]]);
  const gen = generateMarkovLetters(20, initial, transition, new RNG(5));
  assert.ok(gen.length > 0);
  gen.forEach((c, i) => assert.equal(c, i % 2 ? 'b' : 'a'));
});

/** Drill (+10 with oil, -10 without) or pass (0); P(oil) = 0.5, and a survey reports oil with
 * probability hit if there is oil and falseAlarm if there is none. */
class OilNetwork extends DecisionNetwork {
  constructor(hit = 0.9, falseAlarm = 0.2) {
    super('Drill', enumerationAsk, ['drill', 'pass'],
      (action, state) => (action === 'drill' ? (state.Oil ? 10 : -10) : 0), ['Oil'],
      [['Oil', '', 0.5], ['Survey', 'Oil', { true: hit, false: falseAlarm }]]);
  }
}

test('DecisionNetwork expected utility (Section 16.5)', () => {
  const net = new OilNetwork();
  // without evidence both actions are worth 0, and the first one is kept
  close(net.getExpectedUtility('drill'), 0);
  assert.equal(net.getExpectedUtility('pass'), 0);
  assert.equal(net.bestAction(), 'drill');
  // P(oil | survey) = 0.45 / 0.55 and P(oil | no survey) = 0.05 / 0.45
  close(net.getExpectedUtility('drill', { Survey: true }), (10 * 0.35) / 0.55, 1e-9);
  close(net.getExpectedUtility('drill', { Survey: false }), (-10 * 0.35) / 0.45, 1e-9);
  assert.equal(net.bestAction({ Survey: true }), 'drill');
  assert.equal(net.bestAction({ Survey: false }), 'pass');
  assert.equal(net.meu({ Survey: false }), 0);
  assert.throws(() => new DecisionNetwork('Drill', null).getUtility('drill', { Oil: true }));
});

test('DecisionNetwork with an action that affects a chance node (Section 16.5.2)', () => {
  // the action is set as evidence, and the posterior of the parents of the utility node depends on
  // it: P(recover) = 0.3 * 0.8 + 0.7 * 0.95 = 0.905 if treated (at a cost of 10) and
  // 0.3 * 0.3 + 0.7 * 0.99 = 0.783 if not
  const recoverCpt = (treatIll, treatWell, waitIll, waitWell) => ({
    'treat,true': [treatIll, 1 - treatIll], 'treat,false': [treatWell, 1 - treatWell],
    'wait,true': [waitIll, 1 - waitIll], 'wait,false': [waitWell, 1 - waitWell],
  });
  for (const infer of [enumerationAsk, eliminationAsk]) {
    const net = new DecisionNetwork('Treat', infer, ['treat', 'wait'],
      (action, state) => 100 * state.Recover - (action === 'treat' ? 10 : 0), ['Recover'],
      [['Ill', '', 0.3], ['Recover', 'Treat Ill', [true, false], recoverCpt(0.8, 0.95, 0.3, 0.99)]]);
    assert.deepEqual(net.variableValues('Treat'), ['treat', 'wait']);
    assert.deepEqual(net.variableValues('Ill'), [true, false]);
    close(net.getExpectedUtility('treat'), 80.5, 1e-9);
    close(net.getExpectedUtility('wait'), 78.3, 1e-9);
    assert.equal(net.bestAction(), 'treat');
    close(net.meu(), 80.5, 1e-9);
    // once the patient is known to be well, treating is not worth its cost
    close(net.getExpectedUtility('treat', { Ill: false }), 85, 1e-9);
    assert.equal(net.bestAction({ Ill: false }), 'wait');
  }
});

test('InformationGatheringAgent requests information worth its cost (Figure 16.9)', () => {
  // knowing whether there is oil is worth 0.5 * 10 + 0.5 * 0 - 0 = 5, the survey
  // 0.55 * 10 * 0.35 / 0.55 + 0.45 * 0 - 0 = 3.5
  let costs = { Oil: 4, Survey: 2 };
  class Prospector extends InformationGatheringAgent {
    integratePercept(percept) { return percept; }
    cost(v) { return costs[v.variable]; }
    request(v) { return `ask ${v.variable}`; }
  }
  const agent = new Prospector(new OilNetwork(), enumerationAsk);
  close(agent.vpi(agent.variables[0]), 5);
  close(agent.vpi(agent.variables[1]), 3.5);
  closeAll(agent.vpiCostRatio(agent.variables), [1.25, 1.75]);
  // the observation of best value/cost ratio is requested while it is worth its cost
  assert.equal(agent.execute({}), 'ask Survey');
  costs = { Oil: 8, Survey: 6 };
  assert.equal(agent.execute({}), 'drill');
  // after the survey, the oil is still worth knowing; once it is known, nothing is
  costs = { Oil: 1, Survey: 1 };
  assert.equal(agent.execute({ Survey: false }), 'ask Oil');
  assert.equal(agent.execute({ Oil: true }), 'drill');
  assert.equal(agent.vpi(agent.variables[0]), 0);
  close(agent.vpi(agent.variables[1]), 0);
  // nothing to observe: the agent acts at once
  const blind = new Prospector(new OilNetwork(), enumerationAsk);
  blind.variables = [];
  assert.equal(blind.execute({}), 'drill');
});

test('edge cases: a single variable, deterministic CPTs and evidence equal to the query', () => {
  const one = new BayesNet([['A', '', 0.3]]);
  close(enumerationAsk('A', {}, one).get(true), 0.3);
  close(eliminationAsk('A', {}, one).get(true), 0.3);
  // evidence on the query variable: a point mass on the observed value
  for (const ask of [enumerationAsk, eliminationAsk]) {
    assert.equal(ask('A', { A: true }, one).get(true), 1);
    assert.equal(ask('A', { A: false }, one).get(true), 0);
    const b = ask('Burglary', { Burglary: true, JohnCalls: true }, burglary);
    assert.deepEqual([b.get(true), b.get(false)], [1, 0]);
  }
  assert.equal(gibbsAsk('A', { A: true }, one, 10, new RNG(1)).get(true), 1);
  assert.equal(gibbsAsk('Rain', { Rain: false, Sprinkler: true }, sprinkler, 50, new RNG(1)).get(false), 1);
  assert.equal(rejectionSampling('Rain', { Rain: true }, sprinkler, 200, new RNG(2)).get(true), 1);
  assert.equal(likelihoodWeighting('Rain', { Rain: true, WetGrass: true }, sprinkler, 200, new RNG(3)).get(true), 1);
  // a single variable: the samplers estimate its prior
  close(rejectionSampling('A', {}, one, 20000, new RNG(9)).get(true), 0.3, 0.02);
  close(likelihoodWeighting('A', {}, one, 20000, new RNG(10)).get(true), 0.3, 0.02);
  close(gibbsAsk('A', {}, one, 20000, new RNG(11)).get(true), 0.3, 0.02);
  assert.deepEqual(Object.keys(priorSample(one, new RNG(0))), ['A']);
  const rngOne = new RNG(12);
  close(Array.from({ length: 20000 }, () => priorSample(one, rngOne).A).filter(Boolean).length / 20000, 0.3, 0.02);
  const det = new BayesNet([['A', '', 1], ['B', 'A', { T: 0, F: 1 }]]);
  assert.equal(enumerationAsk('B', {}, det).get(true), 0);
  assert.equal(eliminationAsk('A', { B: false }, det).get(true), 1);
  const rng = new RNG(2);
  for (let i = 0; i < 20; i++) assert.deepEqual(priorSample(det, rng), { A: true, B: false });
  assert.equal(rejectionSampling('B', {}, det, 50, new RNG(3)).get(false), 1);
  assert.equal(likelihoodWeighting('A', { B: false }, det, 50, new RNG(4)).get(true), 1);
  assert.equal(gibbsAsk('B', { A: true }, det, 50, new RNG(5)).get(false), 1);
  // a single sample still gives a distribution
  const s = likelihoodWeighting('Burglary', {}, burglary, 1, new RNG(6));
  assert.equal(s.get(true) + s.get(false), 1);
});

test('edge cases: distributions with one value and already normalized ones', () => {
  const P = new ProbDist('X', { only: 7 });
  assert.equal(P.get('only'), 1);
  assert.equal(P.get('other'), 0);
  const Q = new ProbDist('Y', { a: 0.25, b: 0.75 });
  assert.deepEqual([Q.get('a'), Q.get('b')], [0.25, 0.75]);
  const J = new JointProbDist(['A']);
  J.set([true], 0.4); J.set([false], 0.6);
  close(enumerateJointAsk('A', {}, J).get(true), 0.4);
  assert.deepEqual([enumerateJointAsk('A', { A: true }, J).get(true), enumerateJointAsk('A', { A: false }, J).get(true)], [1, 0]);
  // evidence of probability 0: the book leaves NORMALIZE of a zero vector undefined, and
  // an Error is thrown instead of a distribution of NaN
  const K = new JointProbDist(['A', 'B']);
  K.set([true, true], 0.5); K.set([false, false], 0.5); K.set([true, false], 0); K.set([false, true], 0);
  close(enumerateJointAsk('A', { B: true }, K).get(true), 1);
  assert.throws(() => enumerateJointAsk('A', { B: 'maybe' }, K), /cannot normalize/);
  assert.throws(() => new ProbDist('Z', { a: 0, b: 0 }), /sum to 0/);
  assert.equal(new ProbDist('E').normalize().values.length, 0);
});

test('edge cases: the samplers and the temporal models on evidence of probability 0', () => {
  const net = new BayesNet([['A', '', 1], ['B', 'A', { T: 0, F: 1 }]]);
  assert.throws(() => rejectionSampling('A', { B: true }, net, 50, new RNG(3)), /inconsistent with the evidence/);
  assert.throws(() => likelihoodWeighting('A', { B: true }, net, 50, new RNG(4)), /weight 0/);
  assert.throws(() => enumerationAsk('A', { B: true }, net), /cannot normalize/);
  // a random initial state of probability 0: Gibbs picks a value uniformly and then B is
  // always False
  const g = gibbsAsk('B', {}, net, 200, new RNG(4));
  assert.ok(g.get(false) > 0.95 && !Number.isNaN(g.get(true)));
  // no state can produce the evidence: forward has nothing to normalize, and the
  // propagated particles are kept
  const never = new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0, 0], [1, 1]]);
  assert.throws(() => forward(never, never.prior, true), /cannot normalize/);
  const particles = particleFiltering(true, 20, never, new RNG(8));
  assert.ok(particles.length === 20 && particles.every((p) => p === 'A' || p === 'B'));
});

test('edge cases: BIF texts and hybrid nodes that are empty, have one variable or unknown names', () => {
  assert.deepEqual(readBif('').variables, []);
  assert.deepEqual(readBif('network empty { }').nodes, []);
  const single = readBif(`variable Coin { type discrete [ 2 ] { heads, tails }; }
    probability ( Coin ) { table 0.4, 0.6; }`);
  assert.deepEqual(single.variables, ['Coin']);
  assert.deepEqual(single.variableNode('Coin').parents, []);
  close(enumerationAsk('Coin', {}, single).get('tails'), 0.6);
  // a parent that has no block of its own
  assert.throws(() => readBif(`variable B { type discrete [ 2 ] { yes, no }; }
    probability ( B | Ghost ) { (yes) 0.5, 0.5; (no) 0.5, 0.5; }`), /No probability or variable block for Ghost/);
  // a continuous node without parents is a Gaussian around b, a soft threshold at its mean is 1/2
  const alone = new ContinuousBayesNode('Cost', '', '', { '': { a: {}, b: 5, sigma: 2 } }, 'c');
  assert.deepEqual(alone.parents, []);
  close(alone.continuousP(5, {}, {}), 1 / (2 * Math.sqrt(2 * Math.PI)));
  const cost = new ContinuousBayesNode('Cost', 'Subsidy', 'Harvest', { true: { a: { Harvest: -0.5 }, b: 5, sigma: 1 } }, 'c');
  assert.throws(() => cost.continuousP(4, { Harvest: 2 }, { Subsidy: false }), /No parameters of Cost/);
  assert.throws(() => cost.continuousP(4, { Harvest: 2 }, {}), /No parameters of Cost/);
});

test('edge cases: DT-AGENT with a single action and with ties', () => {
  const belief = (utilities) => ({ observe() {}, actions: () => Object.keys(utilities), expectedOutcomeUtility: (a) => utilities[a] });
  assert.equal(DTAgentProgram(belief({ only: -5 }))('p'), 'only');
  // equal expected utilities: the first action listed is kept
  assert.equal(DTAgentProgram(belief({ left: 1, right: 1 }))('p'), 'left');
  assert.equal(DTAgentProgram(belief({ right: 1, left: 1 }))('p'), 'right');
});

test('edge cases: empty evidence, one step, lag 0 and asymmetric transitions in temporal models', () => {
  const hmm = umbrella();
  // no evidence: the vector of smoothed estimates for steps 1..t is empty
  assert.deepEqual(forwardBackward(hmm, []), []);
  // one observation: smoothing equals filtering
  closeAll(forwardBackward(hmm, [true])[0], forward(hmm, hmm.prior, true), 1e-12);
  // a certain prior with no transition away stays certain
  const stuck = new HiddenMarkovModel([[1, 0], [0, 1]], [[0.9, 0.2], [0.1, 0.8]], [1, 0]);
  for (const v of forwardBackward(stuck, [false, true, false])) assert.deepEqual(v, [1, 0]);
  // ties everywhere: Viterbi keeps the first state at each step
  const flat = new HiddenMarkovModel([[0.5, 0.5], [0.5, 0.5]], [[0.5, 0.5], [0.5, 0.5]]);
  assert.deepEqual(viterbi(flat, [true, false, true])[0], [true, true, true]);
  // a sensor that rules out the second state leaves only particles of the first
  const sure = new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0], [0.1, 1]]);
  assert.deepEqual(particleFiltering(true, 50, sure, new RNG(13)), Array(50).fill('A'));
  // a noiseless sensor pins the Kalman estimate to the observation
  const [[mean, cov]] = kalmanFilter(new KalmanFilter([[1]], [[1]], [[1]], [[0]]), [0], [[1]], [3]);
  close(mean[0], 3, 1e-12);
  close(cov[0][0], 0, 1e-12);
  assert.deepEqual(viterbi(hmm, []), [[], []]);
  const [path, probs] = viterbi(hmm, [false]);
  assert.deepEqual(path, [false]);
  closeAll(probs, [forward(hmm, hmm.prior, false)[1]]);
  closeAll(fixedLagSmoothing(true, hmm, 0, [true, false], 2), forward(hmm, forward(hmm, hmm.prior, true), false));
  assert.equal(fixedLagSmoothing(true, hmm, 0, [], 0), null);
  assert.equal(particleFiltering(true, 1, hmm, new RNG(8)).length, 1);
  assert.deepEqual(kalmanFilter(new KalmanFilter([[1]], [[1]], [[1]], [[1]]), [0], [[1]], []), []);
  const dbn = new DynamicBayesNet([['Rain', '', 0.3]], [['Rain', 'Rain_prev', { T: 0.7, F: 0.3 }]], [['Umbrella', 'Rain', { T: 0.9, F: 0.2 }]]);
  assert.deepEqual(dbn.unroll(0).variables, ['Rain_0']);
  close(dbn.filter([], 'Rain').get(true), 0.3);
  // transitions that are not symmetric: smoothing and Viterbi against brute force
  const lop = new HiddenMarkovModel([[0.9, 0.1], [0.4, 0.6]], [[0.75, 0.3], [0.25, 0.7]], [0.3, 0.7]);
  const ev = [true, false, false, true];
  closeAll(forwardBackward(lop, ev).map((v) => v[0]), bruteSmoothing(lop, ev).slice(1), 1e-9);
  let best = -1, bestPath;
  for (let mask = 0; mask < 16; mask++) {
    const x = [0, 1, 2, 3].map((k) => (mask >> k) & 1);
    let p = 1, prev = null;
    x.forEach((s, k) => {
      p *= (k === 0 ? lop.prior[0] * lop.transitionModel[0][s] + lop.prior[1] * lop.transitionModel[1][s] : lop.transitionModel[prev][s]) * lop.sensorDist(ev[k])[s];
      prev = s;
    });
    if (p > best) { best = p; bestPath = x.map((s) => s === 0); }
  }
  assert.deepEqual(viterbi(lop, ev)[0], bestPath);
  // three states: the default prior is uniform and the states are numbered
  const three = new HiddenMarkovModel([[1, 0, 0], [0, 1, 0], [0, 0, 1]], { a: [1, 0.5, 0] });
  assert.deepEqual(three.prior, [1 / 3, 1 / 3, 1 / 3]);
  assert.deepEqual(viterbi(three, ['a', 'a'])[0], [0, 0]);
});

test('hmmSample and hmmMixture (Exercise 15.9)', () => {
  const hmm = new HiddenMarkovModel([[0, 1], [1, 0]], { x: [1, 0], y: [0, 1] }, [1, 0], ['A', 'B']);
  assert.deepEqual(hmmSample(hmm, 4, new RNG(0)), [['B', 'A', 'B', 'A'], ['y', 'x', 'y', 'x']]);
  const other = new HiddenMarkovModel([[1]], { z: [1] }, null, ['C']);
  const mix = hmmMixture([hmm, other], [0.25, 0.75]);
  assert.deepEqual(mix.states, [[0, 'A'], [0, 'B'], [1, 'C']]);
  assert.deepEqual(mix.prior, [0.25, 0, 0.75]);
  assert.deepEqual(mix.transitionModel, [[0, 1, 0], [1, 0, 0], [0, 0, 1]]);
  assert.deepEqual(mix.sensorDist('z'), [0, 0, 1]);
  // the filtered mass of each block is the posterior of its model
  close(forward(mix, mix.prior, 'y')[1], 1);
});

test('mazeHmm: random walk, southeast bias and bump-and-turn (Section 14.3.2)', () => {
  const maze = ['#####', '#...#', '#.#.#', '#####'];
  const walk = mazeHmm(maze, 0.1);
  assert.deepEqual(walk.states, [[1, 1], [1, 2], [1, 3], [2, 1], [2, 3]]);
  walk.transitionModel.forEach((row) => close(row.reduce((a, b) => a + b, 0), 1));
  close(walk.transitionModel[1][0], 0.5);
  // (2, 1) has walls south, west and east (headings N, S, W, E)
  close(walk.sensorDist('FTTT')[3], 0.9 ** 4);
  walk.states.forEach((_, i) => close(Object.values(walk.sensorModel).reduce((a, row) => a + row[i], 0), 1));
  const southeast = mazeHmm(maze, 0.1, 'southeast', 1);
  close(southeast.transitionModel[0][1] + southeast.transitionModel[0][3], 1);
  close(southeast.transitionModel[1][2], 1);
  const bump = mazeHmm(maze, 0.1, 'bump'), at = (cell, h) => bump.states.findIndex(([c, d]) => c[0] === cell[0] && c[1] === cell[1] && d === h);
  assert.equal(bump.transitionModel[at([1, 2], 'E')][at([1, 3], 'E')], 1);
  close(bump.transitionModel[at([1, 3], 'E')][at([2, 3], 'S')], 0.5);
});

test('ProbabilisticWumpusAgent: the danger of the squares (Section 13.6, Exercise 13.31)', () => {
  // breezes in [1,2] and [2,1]: the pit probabilities of Section 13.6, 0.31 and 0.86
  const agent = new ProbabilisticWumpusAgent(4);
  const set = ([x, y], b) => Object.assign(agent.belief, { [String(pitAt(x, y))]: false, [String(wumpusAt(x, y))]: false,
    [String(breezeAt(x, y))]: b, [String(stenchAt(x, y))]: false });
  set([1, 1], false); set([1, 2], true); set([2, 1], true);
  const danger = agent.danger();
  close(danger.get('1,3'), 0.31, 0.005);
  close(danger.get('2,2'), 0.86, 0.005);
  assert.deepEqual(agent.chooseRisk([[2, 2], [3, 1]]), [3, 1]);
});

test('edge cases of the generative programs: nothing to generate, one item, certain detections', () => {
  const rng = new RNG(21);
  // no letters: a blank image; the bigram model of no words is empty, and lambda = 0 gives no letters
  assert.deepEqual(generateLetters(0, rng), []);
  assert.ok(render([], 8, 12).flat().every((x) => x === 0));
  const [initial, transition] = letterBigramModel([]);
  assert.equal(initial.size + transition.size, 0);
  assert.deepEqual(generateMarkovLetters(0, initial, transition, rng), []);
  // a single one-letter word: every letter is that one (no transition, so back to the initial)
  const [i1, t1] = letterBigramModel(['a']);
  assert.ok(generateMarkovLetters(20, i1, t1, rng).every((c) => c === 'a'));
  // the citation world with no citations, or exactly one
  assert.deepEqual(generateCitationWorld(0, new RNG(22))[2], []);
  const [, papers, [only, ...rest]] = generateCitationWorld(1, new RNG(23));
  assert.ok(papers.length === 0 || (only && rest.length === 0 && papers.includes(only.citedPaper)));
  // no stations detect nothing; no events and no noise give an empty world
  assert.deepEqual(generateSeismicWorld([], 3600, 1 / 1800, 1 / 600, uniformEarth, new RNG(24))[1], []);
  assert.deepEqual(generateSeismicWorld([[0, 0]], 3600, 0, 0, uniformEarth, new RNG(25)), [[], []]);
  const [events, detections] = generateSeismicWorld([[0, 0]], 3600, 1 / 1800, 0, uniformEarth, new RNG(26));
  assert.ok(detections.every((d) => d.station === 0 && events.includes(d.event)));
  // radar: no time steps, and detection of probability 1 or 0 without false alarms
  assert.deepEqual(generateRadarWorld(0), [[], []]);
  const always = generateRadarWorld(20, { falseAlarmRate: 0, detectionProb: () => 1, rng: new RNG(27) });
  const steps = always[0].reduce((s, a) => s + a.track.size, 0);
  assert.equal(always[1].length, steps);
  const never = generateRadarWorld(20, { falseAlarmRate: 0, detectionProb: () => 0, rng: new RNG(28) });
  assert.deepEqual(never[1], []);
});

test('edge cases: an empty Bayesian network, a dynamic network of one step', () => {
  const empty = new BayesNet([]);
  assert.deepEqual(empty.variables, []);
  assert.deepEqual(priorSample(empty, new RNG(29)), {});
  // one step of evidence: the same filtered estimate as the forward step of the umbrella HMM
  const dbn = new DynamicBayesNet([['Rain', '', 0.3]], [['Rain', 'Rain_prev', { T: 0.7, F: 0.3 }]],
    [['Umbrella', 'Rain', { T: 0.9, F: 0.2 }]]);
  const hmm = new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0.2], [0.1, 0.8]], [0.3, 0.7]);
  close(dbn.filter([{ Umbrella: true }], 'Rain').get(true), forward(hmm, hmm.prior, true)[0], 1e-12);
  assert.deepEqual(dbn.unroll(1).variables, ['Rain_0', 'Rain_1', 'Umbrella_1']);
});
