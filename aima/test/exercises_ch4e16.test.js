import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RNG, DecisionNetwork, InformationGatheringAgent, dSeparated, enumerationAsk } from '../probability.js';

const T = true, F = false;
const close = (x, y, tol = 1e-9) => Math.abs(x - y) <= tol;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const bools = (n) => range(0, 2 ** n).map((m) => range(0, n).map((k) => !((m >> (n - 1 - k)) & 1)));

function* permutations(xs) {
  if (!xs.length) { yield []; return; }
  for (let i = 0; i < xs.length; i++) for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) yield [xs[i], ...p];
}

function* combinations(xs, k, start = 0) {
  if (k === 0) { yield []; return; }
  for (let i = start; i <= xs.length - k; i++) for (const c of combinations(xs, k - 1, i + 1)) yield [xs[i], ...c];
}

/** An information-gathering agent for the tests: only vpi is used. */
class Agent extends InformationGatheringAgent {
  constructor(decnet, evidence = {}) { super(decnet, enumerationAsk, evidence); }
  integratePercept(percept) { return { ...this.observation, ...percept }; }
  request(variable) { return variable.variable; }
  cost() { return 1; }
}

const vpi = (decnet, name, evidence = {}) => new Agent(decnet, evidence).vpi(decnet.variableNode(name));

// 4e/16/188-VALE
test('ch4e16_ex5: the expectimax tree of the cookie, and the value of smelling it', () => {
  const payoff = { 'true,true': -100, 'true,false': 10, 'false,true': 0, 'false,false': 0 };
  const cookie = new DecisionNetwork('Eat', enumerationAsk, [T, F], (a, s) => payoff[`${a},${s.R}`], ['R'],
    [['R', '', 0.1], ['S', 'R', { true: 0.7, false: 0.2 }]]);
  // (a), (b) the expectimax tree: the chance nodes average the leaves with P(R)
  for (const a of [T, F]) {
    assert.ok(close(cookie.getExpectedUtility(a), sum([T, F].map((r) => enumerationAsk('R', {}, cookie).get(r) * payoff[`${a},${r}`]))));
  }
  assert.equal(cookie.meu(), Math.max(...[T, F].map((a) => cookie.getExpectedUtility(a))));
  // (c)-(e) the posterior by Bayes' rule, and the VPI from the MEU after each reading
  const S = cookie.variableNode('S');
  for (const s of [T, F]) {
    const p = enumerationAsk('R', { S: s }, cookie).get(T);
    assert.ok(close(p, (S.p(s, { R: T }) * 0.1) / sum([T, F].map((r) => S.p(s, { R: r }) * (r ? 0.1 : 0.9)))));
  }
  const value = sum([T, F].map((s) => enumerationAsk('S', {}, cookie).get(s) * cookie.meu({ S: s }))) - cookie.meu();
  assert.ok(close(vpi(cookie, 'S'), value) && value >= 0);
  // observing R itself is worth at least as much as smelling
  assert.ok(vpi(cookie, 'R') >= vpi(cookie, 'S'));
});

/** The expected cost of digging the sites in order until the treasure is found. */
function expectedCost(order, p, c) {
  let total = 0, left = 1;
  for (const j of order) { total += left * c[j]; left -= p[j]; }
  return total;
}

// 4e/16/HUNT
test('ch4e16_ex6: digging by P(E_j) / C(E_j) minimizes the expected cost', () => {
  const rng = new RNG(6);
  for (let i = 0; i < 30; i++) {
    const n = 5;
    const weights = range(0, n).map(() => rng.random());
    const p = weights.map((w) => w / sum(weights)), c = range(0, n).map(() => rng.uniform(1, 10));
    const best = Math.min(...[...permutations(range(0, n))].map((order) => expectedCost(order, p, c)));
    // the order of the treasure-hunt algorithm, by P(E_j) / C(E_j), is optimal
    const ratio = range(0, n).sort((a, b) => p[b] / c[b] - p[a] / c[a]);
    assert.ok(close(expectedCost(ratio, p, c), best));
  }
});

// 4e/16/188-DSEP
test('ch4e16_ex7: the nodes d-separated from the parents of U are worth no information', () => {
  const rng = new RNG(7);
  const cpt = (parents) => (parents.length
    ? Object.fromEntries(bools(parents.length).map((k) => [k.join(','), rng.uniform(0.1, 0.9)])) : rng.uniform(0.1, 0.9));
  const table = Object.fromEntries(bools(3).map((k) => [k.join(','), rng.uniform(-10, 10)]));
  const decnet = new DecisionNetwork('Act', enumerationAsk, [T, F], (a, s) => table[`${a},${s.B},${s.C}`], ['B', 'C'],
    [['A', '', cpt('')], ['B', 'A', cpt('A')], ['C', 'A', cpt('A')], ['D', '', cpt('')], ['E', 'A D', cpt('AD')]]);
  const parents = ['B', 'C'];
  // the nodes d-separated from the parents of U have VPI 0
  for (const [X, given] of [['D', {}], ['E', { A: T }], ['A', { B: T, C: F }]]) {
    assert.ok(dSeparated(decnet, X, parents.filter((p) => !(p in given)), Object.keys(given)));
    assert.ok(close(vpi(decnet, X, given), 0));
  }
  // (b) with a constant utility every VPI is 0
  const flat = new DecisionNetwork('Act', enumerationAsk, [T, F], () => 0, ['B', 'C'],
    decnet.nodes.map((n) => [n.variable, n.parents, n.cpt]));
  assert.ok([...'ABCDE'].every((X) => close(vpi(flat, X), 0)));
});

// Exact fractions, so that equal gains compare equal
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const frac = (n, d = 1) => { const g = gcd(n, d) || 1; return [n / g, d / g]; };
const add = ([a, b], [c, d]) => frac(a * d + c * b, b * d);
const sub = (x, [c, d]) => add(x, [-c, d]);
const mul = ([a, b], [c, d]) => frac(a * c, b * d);
const value = ([a, b]) => a / b;
const same = (x, y) => x[0] === y[0] && x[1] === y[1];

/** By enumeration over the door of the car (my first choice is door 0, and Monty opens k goat doors
 * among the others, uniformly), the expected utilities of keeping and of switching to a uniformly
 * chosen closed door, with car 1000 and goat 10. */
function monty(n, k) {
  let keep = frac(0), change = frac(0);
  for (let car = 0; car < n; car++) {
    const goats = range(1, n).filter((d) => d !== car);
    const opened = [...combinations(goats, k)];
    for (const doors of opened) {
      const weight = frac(1, n * opened.length);
      const closed = range(1, n).filter((d) => !doors.includes(d));
      keep = add(keep, mul(weight, frac(car === 0 ? 1000 : 10)));
      change = add(change, mul(weight, closed.reduce((s, d) => add(s, frac(d === car ? 1000 : 10, closed.length)), frac(0))));
    }
  }
  return [keep, change];
}

/** The expected utility of opening d more doors and keeping the best one seen. */
const secondDoors = (n, d) => range(0, n).reduce((s, car) => add(s, frac(car <= d ? 1000 : 10, n)), frac(0));

// 4e/16/188-MONT
test('ch4e16_ex9: the value of Monty\'s offer, and of opening more doors', () => {
  const n = 6, k = 2;
  const noOffer = range(0, n).reduce((s, car) => add(s, frac(car === 0 ? 1000 : 10, n)), frac(0));
  const [keep, change] = monty(n, k);
  // (b) keeping is worth what it was worth without the offer, and switching more
  assert.ok(same(keep, noOffer) && value(change) > value(keep));
  // (c) the value of the information is that of the best action after it
  assert.ok(Math.max(value(keep), value(change)) - value(noOffer) > 0);
  // (d), (e) each door opened adds the same value, so its total grows linearly in d
  const gains = range(1, n).map((d) => sub(secondDoors(n, d), secondDoors(n, d - 1)));
  assert.ok(gains.every((g) => same(g, gains[0])));
  // and the largest d worth its price d^3 is the one where the cube passes the value
  const worth = range(0, n).filter((d) => d * value(gains[0]) >= d ** 3);
  assert.ok(range(Math.max(...worth) + 1, n).every((d) => d * value(gains[0]) < d ** 3));
  assert.ok(close(value(gains[0]), value(sub(secondDoors(n, 1), noOffer))));
});
