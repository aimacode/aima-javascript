import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BayesNet, enumerationAsk, ProbDist, DecisionNetwork, InformationGatheringAgent,
} from '../probability.js';
import { mulberry32 } from '../mdp.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

/** The posterior joint of the Boolean variables vars given e, as [event, probability] pairs,
 * by the chain rule over enumerationAsk (variables already in e keep their value). */
function joint(vars, e, bn) {
  if (!vars.length) return [[{}, 1]];
  const [X, ...rest] = vars;
  if (X in e) return joint(rest, e, bn).map(([ev, p]) => [{ ...ev, [X]: e[X] }, p]);
  const P = enumerationAsk(X, e, bn);
  return [true, false].filter((x) => P.get(x) > 0)
    .flatMap((x) => joint(rest, { ...e, [X]: x }, bn).map(([ev, p]) => [{ ...ev, [X]: x }, p * P.get(x)]));
}

/** The candy network: Strawberry, then Red (wrapper) and Round given the flavour. */
function candy(pStraw, pRoundGivenStraw, pRedGivenStraw, pSquareGivenAnch, pBrownGivenAnch) {
  return new BayesNet([
    ['Strawberry', '', pStraw],
    ['Round', 'Strawberry', { T: pRoundGivenStraw, F: 1 - pSquareGivenAnch }],
    ['Red', 'Strawberry', { T: pRedGivenStraw, F: 1 - pBrownGivenAnch }],
  ]);
}

/** P(red) and P(strawberry | round, red) from the CPT numbers, by the sum and Bayes' rule. */
function checkCandy(pS, pRS, pWS, pSqA, pBrA) {
  const bn = candy(pS, pRS, pWS, pSqA, pBrA);
  close(enumerationAsk('Red', {}, bn).get(true), pS * pWS + (1 - pS) * (1 - pBrA));
  const num = pS * pRS * pWS, den = num + (1 - pS) * (1 - pSqA) * (1 - pBrA);
  close(enumerationAsk('Strawberry', { Round: true, Red: true }, bn).get(true), num / den);
}

// 16-Making-Simple-Decisions/ex_6
test('ch16_ex6: the candy network with 75% strawberry', () => {
  checkCandy(0.75, 0.7, 0.7, 0.9, 0.9);
  close(enumerationAsk('Red', {}, candy(0.75, 0.7, 0.7, 0.9, 0.9)).get(true), 0.55);
  // as in the community answer
  const net = candy(0.75, 0.7, 0.7, 0.9, 0.9);
  close(enumerationAsk('Red', { Round: true }, net).get(true), 0.37 / 0.55);
  close(enumerationAsk('Strawberry', { Round: true, Red: true }, net).get(true), 0.3675 / 0.37);
  assert.equal((0.3675 / 0.37).toFixed(3), '0.993');
  // the wrapped candies are worth, on average, what the unopened box is worth
  const [red, brown] = [true, false].map((r) => enumerationAsk('Strawberry', { Red: r }, net).get(true));
  close(red, 0.525 / 0.55);
  close(brown, 0.5);
  close(0.55 * red + 0.45 * brown, 0.75);
});

// The integral of f over [a, b] by Simpson's rule with n (even) intervals
function integrate(f, a, b, n = 4000) {
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(a + i * h);
  return (sum * h) / 3;
}

// A root of f in [a, b], where f changes sign, by bisection
function bisect(f, a, b) {
  let fa = f(a);
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2, fm = f(m);
    if ((fm < 0) === (fa < 0)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}

// The standard normal density and distribution function (the latter by integration of the former)
const pdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
const cdf = (x) => 0.5 + Math.sign(x) * integrate(pdf, 0, Math.abs(x), 200);

// The expected maximum of k independent standard normal variables
const expectedMaxNormal = (k) => integrate((x) => x * k * pdf(x) * cdf(x) ** (k - 1), -12, 12, 2000);

// 16-Making-Simple-Decisions/ex_1
test('ch16_ex1: calibration of 20 quartile intervals', () => {
  const comb = (n, k) => (k === 0 ? 1 : (comb(n - 1, k - 1) * n) / k);
  let hits = 0;
  for (let k = 0; k <= 5; k++) hits += comb(20, k);
  // at most 5 of 20 calibrated quartile intervals hit
  assert.equal((hits / 2 ** 20).toFixed(2), '0.02'); // as in the community answer
  assert.equal(Math.sqrt(20 * 0.5 * 0.5).toFixed(1), '2.2'); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_2
test('ch16_ex2: the optimizer curse with 4 and 10 choices', () => {
  const [e4, e10] = [expectedMaxNormal(4), expectedMaxNormal(10)];
  assert.ok(e4.toFixed(2) === '1.03' && e10.toFixed(2) === '1.54'); // as in the community answer
  assert.equal((e10 - e4).toFixed(2), '0.51'); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_3
test('ch16_ex3: the optimizer curse with 5 and 11 choices', () => {
  const [e5, e11] = [expectedMaxNormal(5), expectedMaxNormal(11)];
  assert.ok(e5.toFixed(2) === '1.16' && e11.toFixed(2) === '1.59'); // as in the community answer
  assert.equal((e11 - e5).toFixed(2), '0.42'); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_4
test('ch16_ex4: the St. Petersburg paradox with a logarithmic utility', () => {
  const a = 3, b = 1;
  let eu = 0;
  for (let n = 1; n < 200; n++) eu += 2 ** -n * (a * n + b);
  close(eu, 2 * a + b); // as in the community answer
  close(eu, a * Math.log2(4) + b); // as in the community answer
  const maxPrice = (k) => bisect((c) => {
    let g = 0;
    for (let n = 1; n < 200; n++) g += 2 ** -n * Math.log2(k - c + 2 ** n);
    return g - Math.log2(k);
  }, 0, k + 1.999);
  const table = [[1, '2.82'], [10, '4.97'], [100, '7.79'], [1000, '10.95'], [10000, '14.24'], [1e6, '20.87'], [1e9, '30.84']];
  for (const [k, price] of table) assert.equal(maxPrice(k).toFixed(2), price, String(k)); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_10
test('ch16_ex10: the lottery ticket', () => {
  close(10 / 50 + 1e6 / 2e6 - 1, -0.3); // as in the community answer
  // EU(buy) = (1/50) 10 U1 + U_M / 2e6 > U1  <=>  U_M > 1.6e6 U1 (with U1 = U(S_k+1) = 1)
  const euBuy = (uMillion) => 10 / 50 + uMillion / 2e6;
  close(euBuy(1.6e6), 1); // as in the community answer
  assert.ok(euBuy(1600001) > 1 && 1 > euBuy(1e6));
});

// 16-Making-Simple-Decisions/ex_11
test('ch16_ex11: an exponential utility through the certainty equivalent 3000', () => {
  const M2 = 10000, U = (x, R) => (1 - Math.exp(-x / R)) / (1 - Math.exp(-M2 / R));
  // certainty equivalent 3000 for [0.5, 10000; 0.5, 0]
  const R = bisect((r) => U(3000, r) - 0.5, 100, 1e6);
  assert.equal(Math.round(R / 10) * 10, 5550); // as in the community answer
  for (const [m, p] of [[500, '0.10'], [1000, '0.20'], [2000, '0.36'], [3000, '0.50'], [5000, '0.71'], [7500, '0.89']]) {
    assert.equal(U(m, R).toFixed(2), p); // as in the community answer
  }
});

// [U(sure), EU([p, prize; 1 - p, 0]), certainty equivalent] for U(x) = -exp(-x / R)
function exponentialUtilityLottery(R, sure, p, prize) {
  const U = (x) => -Math.exp(-x / R), eu = p * U(prize) + (1 - p) * U(0);
  return [U(sure), eu, -R * Math.log(-eu)];
}

// The R at which 100 for sure ~ [0.5, 500; 0.5, 0] with U(x) = -exp(-x / R)
const indifferenceR = () => bisect((R) => -Math.exp(-100 / R) + 0.5 * Math.exp(-500 / R) + 0.5, 10, 10000);

// 16-Making-Simple-Decisions/ex_14
test('ch16_ex14: exponential utility with R = 500', () => {
  const [sure, lottery, ce] = exponentialUtilityLottery(500, 500, 0.6, 5000);
  assert.ok(sure.toFixed(4) === '-0.3679' && lottery.toFixed(4) === '-0.4000'); // as in the community answer
  assert.ok(sure > lottery && Math.round(ce) === 458); // as in the community answer
  const R = indifferenceR();
  assert.ok(R.toFixed(2) === '152.38' && Math.exp(-100 / R).toFixed(4) === '0.5188'); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_15
test('ch16_ex15: exponential utility with R = 400', () => {
  const [sure, lottery, ce] = exponentialUtilityLottery(400, 400, 0.6, 5000);
  assert.ok(sure.toFixed(4) === '-0.3679' && lottery.toFixed(4) === '-0.4000'); // as in the community answer
  assert.ok(sure > lottery && Math.round(ce) === 367); // as in the community answer
  assert.equal(Math.round(indifferenceR()), 152); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_16
test('ch16_ex16: two games of equal mean, risk aversion prefers the one of smaller variance', () => {
  const game1 = [[0.5, 100], [0.5, 0]], game2 = [[0.25, 100], [0.5, 50], [0.25, 0]];
  const mean = (g) => g.reduce((s, [p, x]) => s + p * x, 0), variance = (g) => g.reduce((s, [p, x]) => s + p * (x - mean(g)) ** 2, 0);
  assert.ok(mean(game1) === 50 && mean(game2) === 50); // as in the community answer
  assert.ok(variance(game1) === 2500 && variance(game2) === 1250); // as in the community answer
  const eu = (g, U) => g.reduce((s, [p, x]) => s + p * U(x), 0);
  for (const U of [Math.sqrt, (x) => Math.log(1 + x)]) assert.ok(eu(game2, U) > eu(game1, U)); // risk averse: game 2 preferred
  assert.ok(eu(game2, (x) => x * x) < eu(game1, (x) => x * x)); // risk seeking: game 1 preferred
});

// 16-Making-Simple-Decisions/ex_17
test('ch16_ex17: a value function on three binary attributes and mutual preferential independence', () => {
  const g = { '0,0': 0, '0,1': 1, '1,1': 2, '1,0': 3 }, V = (x) => 4 * x[0] + g[`${x[1]},${x[2]}`];
  const outcomes = [];
  for (const a of [0, 1]) for (const b of [0, 1]) for (const c of [0, 1]) outcomes.push([a, b, c]);
  assert.deepEqual([...outcomes].sort((x, y) => V(x) - V(y)).map(String),
    ['0,0,0', '0,0,1', '0,1,1', '0,1,0', '1,0,0', '1,0,1', '1,1,1', '1,1,0']); // as in the community answer
  // is the order of the outcomes differing only on the pair the same for every value of the third?
  const independent = ([i, j]) => {
    const k = 3 - i - j;
    const order = (z) => [[0, 0], [0, 1], [1, 0], [1, 1]].sort(([a1, b1], [a2, b2]) => {
      const out = (a, b) => { const x = [0, 0, 0]; x[i] = a; x[j] = b; x[k] = z; return x; };
      return V(out(a1, b1)) - V(out(a2, b2));
    }).map(String).join(' ');
    return order(0) === order(1);
  };
  assert.ok(independent([0, 1]) && independent([1, 2])); // as in the community answer
  assert.ok(!independent([0, 2])); // as in the community answer
});

// 16-Making-Simple-Decisions/ex_7
test('ch16_ex7: the candy network with 70% strawberry', () => {
  checkCandy(0.7, 0.8, 0.8, 0.9, 0.9);
  close(enumerationAsk('Red', {}, candy(0.7, 0.8, 0.8, 0.9, 0.9)).get(true), 0.59);
});

/** A decision network whose actions fix a root node of the Bayes net: the evidence is a list of
 * 'Variable=value' strings, infer gives the distribution of the outcome (or of an observable)
 * and the expected utility of a "variable" (as InformationGatheringAgent asks) is the MEU. */
class BooleanDecisionNetwork extends DecisionNetwork {
  constructor(bn, decision, outcome, utility) {
    const infer = (target, evidence, net) => {
      const e = Object.fromEntries(evidence.map((s) => s.split('=')).map(([k, v]) => [k, v === 'true']));
      const X = typeof target === 'string' ? target : target.variable;
      const name = X === decision || ['true', 'false'].includes(String(target)) ? outcome : X;
      const actionFixed = typeof target === 'boolean' ? { ...e, [decision]: target } : e;
      const P = enumerationAsk(name, actionFixed, net.bn);
      return new ProbDist(name, new Map([true, false].map((v) => [name === outcome ? v : `${name}=${v}`, P.get(v)])));
    };
    super(null, infer);
    Object.assign(this, { bn, decision, outcome, utility });
    this.nodes = bn.nodes.filter((n) => n.variable !== decision && n.variable !== outcome);
  }

  getUtility(action, outcomeValue) { return this.utility(action, outcomeValue); }

  /** The expected utility of the Boolean action given the evidence list. */
  euOf(action, evidence) { return DecisionNetwork.prototype.getExpectedUtility.call(this, action, evidence); }

  /** The maximum expected utility over the two actions. */
  getExpectedUtility(variable, evidence) {
    return typeof variable === 'boolean' ? this.euOf(variable, evidence) : Math.max(this.euOf(true, evidence), this.euOf(false, evidence));
  }

  bestAction(evidence = []) { return this.euOf(true, evidence) >= this.euOf(false, evidence); }
}

class Observer extends InformationGatheringAgent {
  integratePercept(percept) { return percept; }
  cost() { return 1; }
  request(v) { return v.variable; }
}

// 16-Making-Simple-Decisions/ex_20
test('ch16_ex20: a decision network picks the best action and every VPI is nonnegative', () => {
  const bn = new BayesNet([
    ['Act', '', 0.5], ['Weather', '', 0.3], ['Forecast', 'Weather', { T: 0.8, F: 0.1 }],
    ['Smell', 'Weather', { T: 0.6, F: 0.4 }], ['Wet', 'Act Weather', { 'T,T': 0.1, 'T,F': 0.05, 'F,T': 0.95, 'F,F': 0.05 }],
  ]);
  // Act is taking the umbrella: -1 for carrying it, -10 for getting wet
  const net = new BooleanDecisionNetwork(bn, 'Act', 'Wet', (act, wet) => (act ? -1 : 0) + (wet ? -10 : 0));
  const eu = (act, e) => joint(['Wet'], { Act: act, ...e }, bn).reduce((t, [ev, p]) => t + p * net.utility(act, ev.Wet), 0);
  for (const evidence of [[], ['Forecast=true'], ['Forecast=false']]) {
    const e = Object.fromEntries(evidence.map((s) => [s.split('=')[0], s.endsWith('true')]));
    close(net.euOf(true, evidence), eu(true, e));
    assert.equal(net.bestAction(evidence), eu(true, e) >= eu(false, e));
  }
  assert.equal(net.bestAction(['Forecast=true']), true);
  assert.equal(net.bestAction(['Forecast=false']), false);
  const agent = new Observer(net, net.infer);
  for (const v of agent.variables) assert.ok(agent.vpi(v) >= -1e-12, v.variable);
  assert.ok(agent.vpi(net.nodes.find((n) => n.variable === 'Weather')) > 0);
});

// 16-Making-Simple-Decisions/ex_21
test('ch16_ex21: buying the textbook', () => {
  const bn = new BayesNet([
    ['B', '', 0.5], ['M', 'B', { T: 0.9, F: 0.7 }], ['P', 'B M', { 'T,T': 0.9, 'T,F': 0.5, 'F,T': 0.8, 'F,F': 0.3 }],
  ]);
  const net = new BooleanDecisionNetwork(bn, 'B', 'P', (buy, pass) => (buy ? -100 : 0) + (pass ? 2000 : 0));
  const pPass = (pm, pp, pnp) => pm * pp + (1 - pm) * pnp;
  close(net.euOf(true, []), pPass(0.9, 0.9, 0.5) * 2000 - 100, 1e-6);
  close(net.euOf(false, []), pPass(0.7, 0.8, 0.3) * 2000, 1e-6);
  assert.equal(net.bestAction(), true);
  // as in the community answer
  close(net.euOf(true, []), 1620, 1e-6);
  close(net.euOf(false, []), 1300, 1e-6);
});

// 16-Making-Simple-Decisions/ex_23
test('ch16_ex23: the used car, Bayes for the test and its value of information', () => {
  const bn = new BayesNet([['Buy', '', 0.5], ['Good', '', 0.7], ['Pass', 'Good', { T: 0.8, F: 0.35 }]]);
  // buying a good car gains 2000 - 1500, a bad one needs 700 of repairs
  const net = new BooleanDecisionNetwork(bn, 'Buy', 'Good', (buy, good) => (buy ? (good ? 500 : -200) : 0));
  const pPass = 0.7 * 0.8 + 0.3 * 0.35;
  close(enumerationAsk('Good', { Pass: true }, bn).get(true), (0.7 * 0.8) / pPass);
  close(enumerationAsk('Good', { Pass: false }, bn).get(true), (0.7 * 0.2) / (1 - pPass));
  close(net.euOf(true, []), 0.7 * 500 - 0.3 * 200, 1e-9);
  const meu = (evidence) => Math.max(net.euOf(true, evidence), net.euOf(false, evidence));
  const withTest = pPass * meu(['Pass=true']) + (1 - pPass) * meu(['Pass=false']);
  const agent = new Observer(net, net.infer);
  const vpi = agent.vpi(net.nodes.find((n) => n.variable === 'Pass'));
  close(vpi, withTest - meu([]), 1e-9);
  assert.ok(vpi >= -1e-12);
});

/** The airport-siting model: three sites, the chance nodes AirTraffic, Litigation and
 * Construction, and for each site the outcomes Noise, Deaths and Cost (all Boolean: high). */
const airportParams = () => ({
  AirTraffic: 0.5, Litigation: 0.3, Construction: 0.4,
  sites: {
    A: { Noise: { T: 0.9, F: 0.6 }, Deaths: { T: 0.02, F: 0.01 }, Cost: { 'T,T': 0.5, 'T,F': 0.3, 'F,T': 0.4, 'F,F': 0.1 } },
    B: { Noise: { T: 0.5, F: 0.2 }, Deaths: { T: 0.03, F: 0.02 }, Cost: { 'T,T': 0.7, 'T,F': 0.5, 'F,T': 0.6, 'F,F': 0.3 } },
    C: { Noise: { T: 0.3, F: 0.1 }, Deaths: { T: 0.05, F: 0.03 }, Cost: { 'T,T': 0.9, 'T,F': 0.7, 'F,T': 0.8, 'F,F': 0.5 } },
  },
});

const airportNet = (P, site) => new BayesNet([
  ['AirTraffic', '', P.AirTraffic], ['Litigation', '', P.Litigation], ['Construction', '', P.Construction],
  ['Noise', 'AirTraffic', P.sites[site].Noise], ['Deaths', 'AirTraffic', P.sites[site].Deaths],
  ['Cost', 'Litigation Construction', P.sites[site].Cost],
]);

const airportUtility = (w) => (ev) => -(w.noise * ev.Noise + w.deaths * ev.Deaths + w.cost * ev.Cost);

/** The expected utility of each site given the evidence e (outcome-utility form). */
function siteEUs(P, w, e = {}) {
  const U = airportUtility(w);
  return Object.fromEntries(Object.keys(P.sites).map((s) =>
    [s, joint(['Noise', 'Deaths', 'Cost'], e, airportNet(P, s)).reduce((t, [ev, p]) => t + p * U(ev), 0)]));
}

const bestSite = (eus) => Object.keys(eus).reduce((a, b) => (eus[b] > eus[a] ? b : a));

/** The value of perfect information of a chance node X given e. */
function airportVPI(P, w, X, e = {}) {
  const meu = (ev) => Math.max(...Object.values(siteEUs(P, w, ev)));
  const px = enumerationAsk(X, e, airportNet(P, 'A'));
  return [true, false].reduce((t, x) => t + px.get(x) * meu({ ...e, [X]: x }), 0) - meu(e);
}

const W = { noise: 10, deaths: 200, cost: 40 };

// 16-Making-Simple-Decisions/ex_22
test('ch16_ex22: airport siting, the best site, tripling the noise weight and the VPIs', () => {
  const P = airportParams();
  const eus = siteEUs(P, W);
  // site A by hand: noise 0.75, deaths 0.015, cost 0.268
  close(eus.A, -(10 * 0.75 + 200 * 0.015 + 40 * 0.268));
  assert.equal(bestSite(eus), 'A');
  assert.equal(bestSite(siteEUs(P, { ...W, noise: 30 })), 'B');
  for (const X of ['AirTraffic', 'Litigation', 'Construction']) assert.ok(airportVPI(P, W, X) >= -1e-12, X);
});

// 16-Making-Simple-Decisions/ex_18
test('ch16_ex18: the action-utility form of the airport diagram chooses the same site', () => {
  const P = airportParams();
  const U = airportUtility(W);
  // U(site, at, lit, con): the outcomes summed out given their parents
  const au = (site, ev) => joint(['Noise', 'Deaths', 'Cost'], ev, airportNet(P, site)).reduce((t, [o, p]) => t + p * U(o), 0);
  const roots = joint(['AirTraffic', 'Litigation', 'Construction'], {}, airportNet(P, 'A'));
  const auEUs = Object.fromEntries(Object.keys(P.sites).map((s) => [s, roots.reduce((t, [ev, p]) => t + p * au(s, ev), 0)]));
  const ouEUs = siteEUs(P, W);
  for (const s of Object.keys(P.sites)) close(auEUs[s], ouEUs[s]);
  assert.equal(bestSite(auEUs), bestSite(ouEUs));
});

// 16-Making-Simple-Decisions/ex_19
test('ch16_ex19: the CPT entry to which the utility of the best site is most sensitive', () => {
  const base = airportParams();
  const best = bestSite(siteEUs(base, W)), eu0 = siteEUs(base, W)[best];
  const entries = [];
  for (const root of ['AirTraffic', 'Litigation', 'Construction']) entries.push([root]);
  for (const [site, cpts] of Object.entries(base.sites)) {
    for (const [node, cpt] of Object.entries(cpts)) for (const k of Object.keys(cpt)) entries.push(['sites', site, node, k]);
  }
  const perturbed = (path, d) => {
    const P = airportParams();
    let o = P;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path[path.length - 1]] += d;
    return siteEUs(P, W)[best];
  };
  const changes = entries.map((path) => [path.join('.'), perturbed(path, 0.01) - eu0, perturbed(path, 0.02) - eu0]);
  // the expected utility is linear in each entry, and only the entries of the chosen site's
  // outcomes (or the roots) can change it
  for (const [, d1, d2] of changes) close(d2, 2 * d1, 1e-9);
  for (const [name, d1] of changes) if (name.startsWith('sites.') && !name.startsWith(`sites.${best}.`)) close(d1, 0);
  const top = changes.reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a));
  assert.ok(Math.abs(top[1]) > 0);
  // the most sensitive entry: one of AirTraffic's (through Deaths) or of the chosen site's Deaths
  assert.ok(['AirTraffic', `sites.${best}.Deaths.T`, `sites.${best}.Deaths.F`].includes(top[0]), top[0]);
});

/** VPI of a set of observed variables (all observed before acting) in a decision problem given
 * by a Bayes net, a decision variable, the outcome and a utility of [action, outcome]. */
function vpiSet(bn, decision, outcome, utility, observed, e = {}) {
  const meu = (ev) => Math.max(...[true, false].map((a) =>
    joint([outcome], { ...ev, [decision]: a }, bn).reduce((t, [o, p]) => t + p * utility(a, o[outcome]), 0)));
  return joint(observed, e, bn).reduce((t, [ev, p]) => t + p * meu({ ...e, ...ev }), 0) - meu(e);
}

// 16-Making-Simple-Decisions/ex_24
test('ch16_ex24: VPI is nonnegative and order independent, but not submodular', () => {
  const rng = mulberry32(24);
  const r = () => Math.round(rng() * 100) / 100;
  for (let i = 0; i < 10; i++) {
    const bn = new BayesNet([
      ['D', '', 0.5], ['S', '', r()], ['X', 'S', { T: r(), F: r() }], ['Y', 'S', { T: r(), F: r() }],
      ['O', 'D S', { 'T,T': r(), 'T,F': r(), 'F,T': r(), 'F,F': r() }],
    ]);
    const u = [r() * 10, r() * 10, r() * 10, r() * 10];
    const U = (a, o) => u[(a ? 2 : 0) + (o ? 1 : 0)];
    const vX = vpiSet(bn, 'D', 'O', U, ['X']), vY = vpiSet(bn, 'D', 'O', U, ['Y']);
    const vXY = vpiSet(bn, 'D', 'O', U, ['X', 'Y']), vYX = vpiSet(bn, 'D', 'O', U, ['Y', 'X']);
    for (const v of [vX, vY, vXY]) assert.ok(v >= -1e-12);
    close(vXY, vYX);
    // first X then Y given X adds up to the same as first Y then X given Y
    const pX = enumerationAsk('X', {}, bn), pY = enumerationAsk('Y', {}, bn);
    const yAfterX = [true, false].reduce((t, x) => t + pX.get(x) * vpiSet(bn, 'D', 'O', U, ['Y'], { X: x }), 0);
    const xAfterY = [true, false].reduce((t, y) => t + pY.get(y) * vpiSet(bn, 'D', 'O', U, ['X'], { Y: y }), 0);
    close(vX + yAfterX, vY + xAfterY);
  }
  // guessing Z = X xor Y: X alone is worth nothing, X after Y is worth everything
  const xor = new BayesNet([['D', '', 0.5], ['X', '', 0.5], ['Y', '', 0.5], ['Z', 'X Y', { 'T,T': 0, 'T,F': 1, 'F,T': 1, 'F,F': 0 }]]);
  const U = (a, z) => (a === z ? 1 : 0);
  const f = (A) => vpiSet(xor, 'D', 'Z', U, A);
  const gainEmpty = f(['X']) - f([]), gainWithY = f(['X', 'Y']) - f(['Y']);
  close(gainEmpty, 0);
  close(gainWithY, 0.5);
  assert.ok(gainEmpty < gainWithY);
});
