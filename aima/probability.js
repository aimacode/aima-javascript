// Probabilistic reasoning (Chapters 12-16): distributions, Bayesian networks,
// temporal models, generative programs and decision networks.

import { readFileSync } from 'node:fs';
import { OneCNFWumpusAgent, wumpusModels, pit } from './logic.js';

// ______________________________________________________________________________
// Random numbers

/**
 * A seeded random generator (mulberry32) with the samplers used by the
 * algorithms: random, uniform, integers, choice, normal, poisson, exponential, laplace.
 */
export class RNG {
  constructor(seed = 1) { this.state = seed >>> 0; this.spare = null; }

  /** A uniform number in [0, 1). */
  random() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniform(a = 0, b = 1) { return a + (b - a) * this.random(); }

  /** A uniform integer in [lo, hi). */
  integers(lo, hi) { return lo + Math.floor(this.random() * (hi - lo)); }

  choice(xs) { return xs[Math.floor(this.random() * xs.length)]; }

  /** A normal sample (Box-Muller). */
  normal(mu = 0, sigma = 1) {
    if (this.spare !== null) { const z = this.spare; this.spare = null; return mu + sigma * z; }
    let u = 0;
    while (u === 0) u = this.random();
    const r = Math.sqrt(-2 * Math.log(u)), th = 2 * Math.PI * this.random();
    this.spare = r * Math.sin(th);
    return mu + sigma * r * Math.cos(th);
  }

  /** A Poisson sample (Knuth's method, by halves for a large mean). */
  poisson(lam) {
    if (lam > 30) return this.poisson(lam / 2) + this.poisson(lam / 2);
    const L = Math.exp(-lam);
    let k = 0, p = 1;
    do { k += 1; p *= this.random(); } while (p > L);
    return k - 1;
  }

  exponential(scale = 1) { return -scale * Math.log(1 - this.random()); }

  laplace(loc = 0, scale = 1) {
    const u = this.random() - 0.5;
    return loc - scale * Math.sign(u) * Math.log(1 - 2 * Math.abs(u));
  }

  /** A sample of the multivariate normal N(mean, cov) (Cholesky factor). */
  multivariateNormal(mean, cov) {
    const n = mean.length, L = cholesky(cov), z = mean.map(() => this.normal());
    return mean.map((m, i) => m + L[i].slice(0, i + 1).reduce((s, l, k) => s + l * z[k], 0));
  }
}

function cholesky(A) {
  const n = A.length, L = A.map(() => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 0)) : (L[j][j] ? s / L[j][j] : 0);
    }
  }
  return L;
}

const defaultRng = new RNG(Date.now());
const rand = (rng) => (rng ? rng.random() : defaultRng.random());
const probability = (p, rng) => p > rand(rng);

// ______________________________________________________________________________
// [Figure 12.1] A decision-theoretic agent

/**
 * DT-AGENT [Figure 12.1]: the belief state is updated with the last action
 * and the percept, then the action of highest expected utility is chosen.
 */
export function DTAgentProgram(beliefState) {
  const program = (percept) => {
    beliefState.observe(program.action, percept);
    let best, bestU = -Infinity;
    for (const a of beliefState.actions()) {
      const u = beliefState.expectedOutcomeUtility(a);
      if (best === undefined || u > bestU) { best = a; bestU = u; }
    }
    program.action = best;
    return best;
  };
  program.action = null;
  return program;
}

// ______________________________________________________________________________
// Distributions

const isClose = (a, b) => Math.abs(a - b) <= 1e-8 + 1e-5 * Math.abs(b);

/**
 * A discrete probability distribution over the values of one variable
 * [Section 12.2]; freq (a Map or an object) is normalized when given.
 */
export class ProbDist {
  constructor(varName = '?', freq = null) {
    this.prob = new Map();
    this.varName = varName;
    this.values = [];
    if (freq) {
      for (const [v, p] of freq instanceof Map ? freq : Object.entries(freq)) this.set(v, p);
      this.normalize();
    }
  }

  get(val) { return this.prob.has(val) ? this.prob.get(val) : 0; }

  set(val, p) {
    if (!this.values.includes(val)) this.values.push(val);
    this.prob.set(val, p);
  }

  /**
   * Make the probabilities sum to 1. The book leaves NORMALIZE of a vector of zeros
   * undefined (it arises from evidence of probability 0): an Error is thrown, as in
   * aima-python, instead of leaving NaN in every entry.
   */
  normalize() {
    let total = 0;
    for (const p of this.prob.values()) total += p;
    if (this.prob.size && !(total > 0)) {
      throw new Error(`cannot normalize the distribution of ${this.varName}: its values sum to ${total}`);
    }
    if (!isClose(total, 1)) for (const [v, p] of this.prob) this.prob.set(v, p / total);
    return this;
  }

  /** The probabilities rounded to 3 digits and sorted by value, e.g. 'false: 0.716, true: 0.284'. */
  showApprox() {
    return [...this.prob].map(([v, p]) => [String(v), p]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([v, p]) => `${v}: ${Number(p.toPrecision(3))}`).join(', ');
  }
}

/** The values of the variables in an event (an object) or the event itself when it is an array. */
export function eventValues(event, variables) {
  if (Array.isArray(event) && event.length === variables.length) return event;
  return variables.map((v) => event[v]);
}

const key = (values) => values.map(String).join('\u0001');

/** A joint distribution over several variables [Figure 12.3]. */
export class JointProbDist extends ProbDist {
  constructor(variables) {
    super('joint');
    this.variables = variables;
    this.vals = new Map(variables.map((v) => [v, []]));
  }

  get(values) { const k = key(eventValues(values, this.variables)); return this.prob.has(k) ? this.prob.get(k) : 0; }

  set(values, p) {
    values = eventValues(values, this.variables);
    this.prob.set(key(values), p);
    this.variables.forEach((v, i) => { if (!this.vals.get(v).includes(values[i])) this.vals.get(v).push(values[i]); });
  }

  /** The values seen so far for a variable. */
  valuesOf(v) { return this.vals.get(v); }
}

const extend = (e, v, val) => ({ ...e, [v]: val });

/** True when the value xi of X contradicts the evidence e, which may observe X itself. */
const contradicts = (X, xi, e) => X in e && e[X] !== xi;

/** ENUMERATE-JOINT-ASK [Section 12.3]: P(X | e) from a full joint distribution P; when e
 * observes X, every other value of X has probability 0 and the result is a point mass. */
export function enumerateJointAsk(X, e, P) {
  const Q = new ProbDist(X);
  const Y = P.variables.filter((v) => v !== X && !(v in e));
  for (const xi of P.valuesOf(X)) Q.set(xi, contradicts(X, xi, e) ? 0 : enumerateJoint(Y, extend(e, X, xi), P));
  return Q.normalize();
}

/** The sum of the entries of P consistent with e, summing out the remaining variables. */
export function enumerateJoint(variables, e, P) {
  if (!variables.length) return P.get(e);
  const [Y, ...rest] = variables;
  return P.valuesOf(Y).reduce((s, y) => s + enumerateJoint(rest, extend(e, Y, y), P), 0);
}

/** Whether the variables are mutually independent in the joint distribution P: the distribution
 * of each of them given every event of the others is its marginal. Two probabilities are taken as
 * equal when they differ by at most tol, since a product such as 0.8 * 0.75 is not exactly 0.6 in
 * floating point. */
export function isIndependent(variables, P, tol = 1e-9) {
  for (const v of variables) {
    const marginal = enumerateJointAsk(v, {}, P);
    for (const e of possibleEvents(variables.filter((x) => x !== v), P)) {
      const conditional = enumerateJointAsk(v, e, P);
      if (P.valuesOf(v).some((x) => Math.abs(conditional.get(x) - marginal.get(x)) > tol)) return false;
    }
  }
  return true;
}

/** Every event of the variables over the values that P gives them. */
function possibleEvents(variables, P) {
  return variables.reduce((events, v) => events.flatMap((e) => P.valuesOf(v).map((x) => extend(e, v, x))), [{}]);
}

// ______________________________________________________________________________
// Bayesian networks

const parseBool = (s) => s === true || s === 'true' || s === 'T';

/**
 * A node of a Boolean Bayesian network [Section 13.2]: P(X = true | parents).
 * cpt is a number (no parents) or an object/Map from the parent values
 * ('true', 'true,false', ...) to P(X = true).
 */
export class BayesNode {
  constructor(X, parents, cpt) {
    this.variable = X;
    this.parents = typeof parents === 'string' ? parents.split(/\s+/).filter(Boolean) : parents;
    this.cpt = new Map();
    if (typeof cpt === 'number') cpt = { '': cpt };
    for (const [k, p] of cpt instanceof Map ? cpt : Object.entries(cpt)) {
      const vs = Array.isArray(k) ? k : typeof k === 'boolean' ? [k] : k === '' ? [] : String(k).split(',');
      if (vs.length !== this.parents.length || !(p >= 0 && p <= 1)) throw new Error(`Bad CPT entry for ${X}`);
      this.cpt.set(vs.map(parseBool).join(','), p);
    }
    this.children = [];
  }

  /** P(X = value | parents = their values in event). */
  p(value, event) {
    const ptrue = this.cpt.get(this.parents.map((v) => event[v]).join(','));
    return value ? ptrue : 1 - ptrue;
  }

  /** A random value given the parents' values in event. */
  sample(event, rng) { return probability(this.p(true, event), rng); }
}

/** A Bayesian network of Boolean nodes [Section 13.2]; nodes are given parents first. */
export class BayesNet {
  constructor(nodeSpecs = []) {
    this.nodes = [];
    this.variables = [];
    for (const spec of nodeSpecs) this.add(spec);
  }

  /** Add a node [variable, parents, cpt] whose parents are already in the net. */
  add(spec) {
    const node = spec instanceof BayesNode || spec instanceof DiscreteBayesNode ? spec : this.makeNode(spec);
    if (this.variables.includes(node.variable)) throw new Error(`Duplicate variable ${node.variable}`);
    if (!node.parents.every((p) => this.variables.includes(p))) throw new Error(`Parents of ${node.variable} must come first`);
    this.nodes.push(node);
    this.variables.push(node.variable);
    for (const p of node.parents) this.variableNode(p).children.push(node);
  }

  makeNode(spec) { return new BayesNode(...spec); }

  variableNode(v) {
    const node = this.nodes.find((n) => n.variable === v);
    if (!node) throw new Error(`No such variable: ${v}`);
    return node;
  }

  /** The domain of a variable. */
  variableValues() { return [true, false]; }
}

/** A node of a discrete Bayesian network with any finite domain; cpt maps 'v1,v2' (parent values) to a list or an object. */
export class DiscreteBayesNode {
  constructor(X, parents, values, cpt) {
    this.variable = X;
    this.parents = typeof parents === 'string' ? parents.split(/\s+/).filter(Boolean) : parents;
    this.values = [...values];
    this.cpt = new Map();
    for (const [k, dist] of cpt instanceof Map ? cpt : Object.entries(cpt)) {
      const ks = Array.isArray(k) ? k.join(',') : String(k);
      this.cpt.set(ks, Array.isArray(dist) ? Object.fromEntries(this.values.map((v, i) => [v, dist[i]])) : dist);
    }
    this.children = [];
  }

  p(value, event) { return this.cpt.get(this.parents.map((v) => event[v]).join(','))[value]; }

  sample(event, rng) {
    let u = rand(rng);
    for (const v of this.values) { u -= this.p(v, event); if (u < 0) return v; }
    return this.values[this.values.length - 1];
  }
}

/** A Bayesian network of DiscreteBayesNodes (multi-valued variables). */
export class DiscreteBayesNet extends BayesNet {
  makeNode(spec) { return new DiscreteBayesNode(...spec); }

  variableValues(v) { return this.variableNode(v).values; }
}

/** Parse a network in the Bayesian Interchange Format (BIF) into a DiscreteBayesNet. */
export function readBif(text) {
  const domains = new Map();
  for (const [, name, vals] of text.matchAll(/variable\s+(\w+)\s*\{[^}]*?\{([^}]*)\}/g)) {
    domains.set(name, vals.split(',').map((v) => v.trim()).filter(Boolean));
  }
  const specs = new Map();
  for (const [, header, body] of text.matchAll(/probability\s*\(\s*([^)]*?)\s*\)\s*\{(.*?)\}/gs)) {
    let v = header.trim(), parents = [];
    if (header.includes('|')) {
      const [a, b] = header.split('|');
      v = a.trim();
      parents = b.split(',').map((p) => p.trim()).filter(Boolean);
    }
    const cpt = new Map(), table = body.match(/table\s+([^;]+);/);
    if (table) cpt.set('', table[1].split(',').map(Number));
    else {
      for (const [, k, probs] of body.matchAll(/\(([^)]*)\)\s*([^;]+);/g)) {
        cpt.set(k.split(',').map((s) => s.trim()).filter(Boolean).join(','), probs.split(',').map(Number));
      }
    }
    specs.set(v, [parents, domains.get(v), cpt]);
  }
  const net = new DiscreteBayesNet(), added = new Set();
  const addNode = (name) => {
    if (added.has(name)) return;
    if (!specs.has(name) || !domains.has(name)) throw new Error(`No probability or variable block for ${name}`);
    const [parents, values, cpt] = specs.get(name);
    parents.forEach(addNode);
    net.add(new DiscreteBayesNode(name, parents, values, cpt));
    added.add(name);
  };
  for (const name of specs.keys()) addNode(name);
  return net;
}

/** The car-insurance network of Binder et al. (1997), read from aima-data/insurance.bif. */
export function insurance() {
  return readBif(readFileSync(new URL('../aima-data/insurance.bif', import.meta.url), 'utf8'));
}

/** The burglary network of Figure 13.2. */
export const burglary = new BayesNet([
  ['Burglary', '', 0.001],
  ['Earthquake', '', 0.002],
  ['Alarm', 'Burglary Earthquake', { 'T,T': 0.95, 'T,F': 0.94, 'F,T': 0.29, 'F,F': 0.001 }],
  ['JohnCalls', 'Alarm', { T: 0.90, F: 0.05 }],
  ['MaryCalls', 'Alarm', { T: 0.70, F: 0.01 }],
]);

/** The sprinkler network of Figure 13.15(a). */
export const sprinkler = new BayesNet([
  ['Cloudy', '', 0.5],
  ['Sprinkler', 'Cloudy', { T: 0.10, F: 0.50 }],
  ['Rain', 'Cloudy', { T: 0.80, F: 0.20 }],
  ['WetGrass', 'Sprinkler Rain', { 'T,T': 0.99, 'T,F': 0.90, 'F,T': 0.90, 'F,F': 0.00 }],
]);

// ______________________________________________________________________________
// [Section 13.2.1] Conditional independence in Bayesian networks

// a single variable name or a collection of names, as a Set
const variableSet = (vs) => new Set(typeof vs === 'string' ? [vs] : vs);

/**
 * [Section 13.2.1] The Markov blanket of X in bn, as a Set: its parents, its children and the
 * other parents of its children. Given its Markov blanket, X is conditionally independent of
 * every other variable of the network.
 */
export function markovBlanket(bn, X) {
  const node = bn.variableNode(X), blanket = new Set(node.parents);
  for (const child of node.children) {
    blanket.add(child.variable);
    for (const p of child.parents) blanket.add(p);
  }
  blanket.delete(X);
  return blanket;
}

/**
 * [Section 13.2.1] Whether the variables X and Y of bn are d-separated by the variables Z (each
 * a name or a collection of names), in which case X and Y are conditionally independent given Z
 * in every distribution the network can carry. The search is the reachability one of Koller and
 * Friedman (2009, Algorithm 3.1), a form of the Bayes ball of Shachter (1998): a trail from X is
 * followed node by node, remembering whether it entered the node from a child (going up) or from
 * a parent (going down). A node not in Z lets the trail through, except that a trail going down
 * cannot turn up again; a node in Z blocks it, except that a trail going down into a node with a
 * descendant in Z (a v-structure X -> W <- Y whose common effect W, or one of its descendants, is
 * observed) turns up to the parents. X and Y are d-separated when no node of Y is reached.
 */
export function dSeparated(bn, X, Y, Z = []) {
  X = variableSet(X); Y = variableSet(Y); Z = variableSet(Z);
  // the nodes of Z and their ancestors: those through which a v-structure is active
  const ancestors = new Set(), stack = [...Z];
  while (stack.length) {
    const v = stack.pop();
    if (!ancestors.has(v)) { ancestors.add(v); stack.push(...bn.variableNode(v).parents); }
  }
  const visited = new Set(), frontier = [...X].map((x) => [x, 'up']);
  while (frontier.length) {
    const [v, direction] = frontier.pop();
    if (visited.has(`${direction} ${v}`)) continue;
    visited.add(`${direction} ${v}`);
    if (!Z.has(v) && Y.has(v)) return false;
    const node = bn.variableNode(v), children = node.children.map((c) => c.variable);
    if (direction === 'up' && !Z.has(v)) {
      for (const p of node.parents) frontier.push([p, 'up']);
      for (const c of children) frontier.push([c, 'down']);
    } else if (direction === 'down') {
      if (!Z.has(v)) for (const c of children) frontier.push([c, 'down']);
      if (ancestors.has(v)) for (const p of node.parents) frontier.push([p, 'up']);
    }
  }
  return true;
}

// ______________________________________________________________________________
// [Section 13.2.3] Hybrid Bayesian networks

/** Density of a linear-Gaussian node: N(b + sum_k a_k h_k, sigma^2) at value. */
export function gaussianProbability(param, event, value) {
  let buff = 0;
  for (const [k, v] of Object.entries(event)) buff += param.a[k] * v;
  return (1 / (param.sigma * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * ((value - buff - param.b) / param.sigma) ** 2);
}

/** A logistic (soft threshold) probability of a Boolean node with continuous parents. */
export function logisticProbability(param, event, value) {
  let buff = 1;
  for (const v of Object.values(event)) buff *= (v - param.mu) / param.sigma;
  const p = 1 - 1 / (1 + Math.exp((-4 / Math.sqrt(2 * Math.PI)) * buff));
  return value ? p : 1 - p;
}

/**
 * A node of a hybrid Bayesian network [Section 13.2.3]: type 'c' is a
 * continuous linear-Gaussian node, 'd' a discrete node with continuous parents.
 */
export class ContinuousBayesNode {
  constructor(name, dParents, cParents, parameters, type) {
    this.parameters = parameters;
    this.type = type;
    this.dParents = dParents.split(/\s+/).filter(Boolean);
    this.cParents = cParents.split(/\s+/).filter(Boolean);
    this.parents = [...this.dParents, ...this.cParents];
    this.variable = name;
    this.children = [];
  }

  /** The density (or probability) of value given the continuous and discrete parent events. */
  continuousP(value, cEvent, dEvent) {
    const param = this.parameters[this.dParents.map((v) => dEvent[v]).join(',')];
    if (!param) throw new Error(`No parameters of ${this.variable} for the discrete parents ${JSON.stringify(dEvent)}`);
    return this.type === 'c' ? gaussianProbability(param, cEvent, value) : logisticProbability(param, cEvent, value);
  }
}

// ______________________________________________________________________________
// Exact inference

/** ENUMERATION-ASK [Figure 13.11]: P(X | e) in the network bn; when e observes X, e
 * extended with X = xi is contradictory for every other xi, so the result is a point mass
 * on the observed value. */
export function enumerationAsk(X, e, bn) {
  const Q = new ProbDist(X);
  for (const xi of bn.variableValues(X)) {
    Q.set(xi, contradicts(X, xi, e) ? 0 : enumerateAll(bn.variables, extend(e, X, xi), bn));
  }
  return Q.normalize();
}

/** ENUMERATE-ALL of Figure 13.11. */
export function enumerateAll(variables, e, bn) {
  if (!variables.length) return 1.0;
  const [Y, ...rest] = variables, node = bn.variableNode(Y);
  if (Y in e) return node.p(e[Y], e) * enumerateAll(rest, e, bn);
  return bn.variableValues(Y).reduce((s, y) => s + node.p(y, e) * enumerateAll(rest, extend(e, Y, y), bn), 0);
}

/** A factor over some variables of a joint distribution [Section 13.4.2]; cpt is a Map from the
 * keys of the events or, to give a factor by hand, a list of [values, p] with the values of the
 * variables in order. */
export class Factor {
  constructor(variables, cpt) {
    this.variables = variables;
    this.cpt = cpt instanceof Map ? cpt : new Map([...cpt].map(([values, p]) => [key(values), p]));
  }

  /** The product of two factors over the union of their variables. */
  pointwiseProduct(other, bn) {
    const variables = [...new Set([...this.variables, ...other.variables])];
    const cpt = new Map();
    for (const e of allEvents(variables, bn, {})) cpt.set(key(eventValues(e, variables)), this.p(e) * other.p(e));
    return new Factor(variables, cpt);
  }

  /** The factor obtained by summing out a variable. */
  sumOut(v, bn) {
    const variables = this.variables.filter((x) => x !== v);
    const cpt = new Map();
    for (const e of allEvents(variables, bn, {})) {
      cpt.set(key(eventValues(e, variables)), bn.variableValues(v).reduce((s, val) => s + this.p(extend(e, v, val)), 0));
    }
    return new Factor(variables, cpt);
  }

  /** The distribution of a factor over one variable. */
  normalize() {
    if (this.variables.length !== 1) throw new Error('Factor must be down to one variable');
    const d = new ProbDist(this.variables[0]);
    for (const [k, p] of this.cpt) d.set(this.values ? this.values.get(k) : k, p);
    return d.normalize();
  }

  p(e) { return this.cpt.get(key(eventValues(e, this.variables))); }
}

/** Every extension of e with values for the variables. */
export function* allEvents(variables, bn, e) {
  if (!variables.length) { yield e; return; }
  const [X, ...rest] = variables;
  for (const e1 of allEvents(rest, bn, e)) for (const x of bn.variableValues(X)) yield extend(e1, X, x);
}

/** The factor of a variable given the evidence e. */
export function makeFactor(v, e, bn) {
  const node = bn.variableNode(v);
  const variables = [v, ...node.parents].filter((x) => !(x in e));
  const cpt = new Map();
  for (const e1 of allEvents(variables, bn, e)) cpt.set(key(eventValues(e1, variables)), node.p(e1[v], e1));
  return new Factor(variables, cpt);
}

/** The product of a list of factors. */
export function pointwiseProduct(factors, bn) {
  return factors.reduce((f, g) => f.pointwiseProduct(g, bn));
}

/** Eliminate a variable from the factors that mention it; if trace is an array, push onto it the
 * pair [v, scope], scope being the Set of the variables of the new factor. */
export function sumOut(v, factors, bn, trace = null) {
  const result = [], varFactors = [];
  for (const f of factors) (f.variables.includes(v) ? varFactors : result).push(f);
  result.push(pointwiseProduct(varFactors, bn).sumOut(v, bn));
  if (trace) trace.push([v, new Set(result[result.length - 1].variables)]);
  return result;
}

/** ELIMINATION-ASK [Figure 13.13]: P(X | e) by variable elimination; when e observes X,
 * the factors are built without that observation and the values of X that contradict it
 * get probability 0, so the result is a point mass on the observed value.
 * By default the hidden variables are summed out in the reverse of the order of bn.variables,
 * as in the figure; options.order, an array of the hidden variables, gives another elimination
 * order (the product, then the sum, of section 13.3.2), and then the factors of all the variables
 * are made first. If options.trace is an array, each elimination pushes onto it the pair
 * [v, scope], where scope is the Set of the variables of the factor that summing out v creates. */
export function eliminationAsk(X, e, bn, { order = null, trace = null } = {}) {
  if (X in e) {
    const { [X]: observed, ...rest } = e;
    const Q = eliminationAsk(X, rest, bn, { order, trace });
    for (const xi of Q.values) if (xi !== observed) Q.set(xi, 0);
    return Q.normalize();
  }
  const isHidden = (v) => v !== X && !(v in e);
  let factors = [];
  if (order === null) {
    for (const v of [...bn.variables].reverse()) {
      factors.push(makeFactor(v, e, bn));
      if (isHidden(v)) factors = sumOut(v, factors, bn, trace);
    }
  } else {
    const hidden = bn.variables.filter(isHidden);
    if (order.length !== hidden.length || !hidden.every((v) => order.includes(v))) {
      throw new Error(`the order must list each hidden variable once: ${hidden.join(', ')}`);
    }
    factors = bn.variables.map((v) => makeFactor(v, e, bn));
    for (const v of order) factors = sumOut(v, factors, bn, trace);
  }
  const f = pointwiseProduct(factors, bn);
  // map the string keys back to the values of X
  f.values = new Map(bn.variableValues(X).map((x) => [key([x]), x]));
  return f.normalize();
}

// ______________________________________________________________________________
// Approximate inference

/** PRIOR-SAMPLE [Figure 13.16]: an event sampled from the joint distribution of bn. */
export function priorSample(bn, rng) {
  const event = {};
  for (const node of bn.nodes) event[node.variable] = node.sample(event, rng);
  return event;
}

/** Is event consistent with the evidence? */
export function consistentWith(event, evidence) {
  return Object.entries(event).every(([k, v]) => !(k in evidence) || evidence[k] === v);
}

/** REJECTION-SAMPLING [Figure 13.17]: P(X | e) estimated from N prior samples. */
export function rejectionSampling(X, e, bn, N = 10000, rng) {
  const counts = new Map(bn.variableValues(X).map((x) => [x, 0]));
  for (let j = 0; j < N; j++) {
    const sample = priorSample(bn, rng);
    if (consistentWith(sample, e)) counts.set(sample[X], counts.get(sample[X]) + 1);
  }
  // NORMALIZE(N) is undefined when every sample is rejected (always so when P(e) = 0)
  if (![...counts.values()].some((c) => c > 0)) {
    throw new Error(`rejectionSampling: all the ${N} samples are inconsistent with the evidence, whose probability may be 0`);
  }
  return new ProbDist(X, counts);
}

/** An event consistent with e and its weight, the likelihood of the evidence. */
export function weightedSample(bn, e, rng) {
  let w = 1;
  const event = { ...e };
  for (const node of bn.nodes) {
    const Xi = node.variable;
    if (Xi in e) w *= node.p(e[Xi], event);
    else event[Xi] = node.sample(event, rng);
  }
  return [event, w];
}

/** LIKELIHOOD-WEIGHTING [Figure 13.18]: P(X | e) from N weighted samples. */
export function likelihoodWeighting(X, e, bn, N = 10000, rng) {
  const W = new Map(bn.variableValues(X).map((x) => [x, 0]));
  for (let j = 0; j < N; j++) {
    const [sample, weight] = weightedSample(bn, e, rng);
    W.set(sample[X], W.get(sample[X]) + weight);
  }
  // NORMALIZE(W) is undefined when every sample has weight 0 (always so when P(e) = 0)
  if (![...W.values()].some((w) => w > 0)) {
    throw new Error(`likelihoodWeighting: all the ${N} samples have weight 0 given the evidence, whose probability may be 0`);
  }
  return new ProbDist(X, W);
}

/** A sample of X given its Markov blanket in e [Equation 13.12]. */
export function markovBlanketSample(X, e, bn, rng) {
  const node = bn.variableNode(X), Q = new ProbDist(X);
  for (const xi of bn.variableValues(X)) {
    const ei = extend(e, X, xi);
    Q.set(xi, node.p(xi, e) * node.children.reduce((s, Y) => s * Y.p(ei[Y.variable], ei), 1));
  }
  const values = bn.variableValues(X);
  // the rest of the state has probability 0 (e.g., a random initial state that a
  // deterministic CPT rules out): no value is better, so pick one uniformly, as aima-python does
  if (!values.some((v) => Q.get(v) > 0)) return values[Math.floor(rand(rng) * values.length)];
  Q.normalize();
  if (values.length === 2 && values.includes(true) && values.includes(false)) return probability(Q.get(true), rng);
  let u = rand(rng);
  for (const v of values) { u -= Q.get(v); if (u < 0) return v; }
  return values[values.length - 1];
}

/** GIBBS-ASK [Figure 13.19]: P(X | e) by Gibbs sampling over N sweeps; when e observes X,
 * X is not in Z and keeps its observed value, so every count goes to that value. */
export function gibbsAsk(X, e, bn, N = 1000, rng) {
  const counts = new Map(bn.variableValues(X).map((x) => [x, 0]));
  const Z = bn.variables.filter((v) => !(v in e));
  if (!Z.length) counts.set(e[X], N); // every variable is observed, so no state changes
  const state = { ...e };
  for (const Zi of Z) { const vals = bn.variableValues(Zi); state[Zi] = vals[Math.floor(rand(rng) * vals.length)]; }
  for (let j = 0; j < N; j++) {
    for (const Zi of Z) {
      state[Zi] = markovBlanketSample(Zi, state, bn, rng);
      counts.set(state[X], counts.get(state[X]) + 1);
    }
  }
  return new ProbDist(X, counts);
}

// ______________________________________________________________________________
// Temporal models (Chapter 14)

// evidence of probability 0 leaves a vector of zeros, which has no normalization
const normalize = (xs) => {
  const s = xs.reduce((a, b) => a + b, 0);
  if (xs.length && !(s > 0)) throw new Error(`cannot normalize a vector that sums to ${s}: the evidence may have probability 0`);
  return xs.map((x) => x / s);
};
const vectorAdd = (a, b) => a.map((x, i) => x + b[i]);
const scalarVectorProduct = (k, v) => v.map((x) => k * x);
const elementWiseProduct = (a, b) => a.map((x, i) => x * b[i]);

/**
 * A hidden Markov model [Section 14.3]: transitionModel[i][j] = P(X_t = j | X_t-1 = i),
 * the sensor rows (sensorModel[0] for evidence true and [1] for false, or
 * sensorModel[e] for any other evidence symbol e) and the prior; states names the
 * states in the paths of viterbi (true and false by default for two states).
 */
export class HiddenMarkovModel {
  constructor(transitionModel, sensorModel, prior = null, states = null) {
    this.transitionModel = transitionModel;
    this.sensorModel = sensorModel;
    const n = transitionModel.length;
    this.prior = prior || Array(n).fill(1 / n);
    this.states = states || (n === 2 ? [true, false] : transitionModel.map((_, i) => i));
  }

  sensorDist(ev) {
    if (ev === true) return this.sensorModel[0];
    if (ev === false) return this.sensorModel[1];
    return this.sensorModel[ev];
  }
}

// sum_i v[i] T[i], the prediction of the next state from the distribution v
function predict(T, v) {
  const out = new Array(T[0].length).fill(0);
  v.forEach((x, i) => { if (x) for (let j = 0; j < out.length; j++) out[j] += x * T[i][j]; });
  return out;
}

/** One filtering step [Equation 14.5]: the forward message after evidence ev. */
export function forward(HMM, fv, ev) {
  return normalize(elementWiseProduct(HMM.sensorDist(ev), predict(HMM.transitionModel, fv)));
}

/** One backward step [Equation 14.9]: the backward message before evidence ev. */
export function backward(HMM, b, ev) {
  const prediction = elementWiseProduct(HMM.sensorDist(ev), b);
  return normalize(HMM.transitionModel.map((row) => row.reduce((s, t, j) => s + t * prediction[j], 0)));
}

/**
 * FORWARD-BACKWARD [Figure 14.4]: the smoothed distributions of the state at
 * times 1, ..., t given the evidence e_1, ..., e_t, as the vector sv of the figure
 * (sv[0] is the estimate of step 1); without evidence the vector is empty.
 */
export function forwardBackward(HMM, ev) {
  const t = ev.length, e = [null, ...ev];
  const fv = [HMM.prior], sv = Array(t);
  for (let i = 1; i <= t; i++) fv.push(forward(HMM, fv[i - 1], e[i]));
  let b = HMM.prior.map(() => 1.0);
  for (let i = t; i >= 1; i--) {
    sv[i - 1] = normalize(elementWiseProduct(fv[i], b));
    b = backward(HMM, b, e[i]);
  }
  return sv;
}

/**
 * [Section 14.2.1] The likelihood P(e_1:t) of the evidence sequence ev under the HMM, by the
 * forward recursion without the normalization: the message l_1:t(x_t) = P(x_t, e_1:t) follows
 * l_1:t+1 = P(e_t+1 | X_t+1) sum_x_t P(X_t+1 | x_t) l_1:t(x_t), starting from the prior of X_0,
 * and the likelihood is the sum of the entries of the last message (1 when ev is empty). With the
 * umbrella world of Figure 14.2 and the prior <0.5, 0.5>, P(u_1) = 0.5 * 0.9 + 0.5 * 0.2 = 0.55.
 */
export function forwardLikelihood(HMM, ev) {
  let message = HMM.prior;
  for (const e of ev) message = elementWiseProduct(HMM.sensorDist(e), predict(HMM.transitionModel, message));
  return message.reduce((a, b) => a + b, 0);
}

/**
 * The Viterbi algorithm [Section 14.2.3]: the most likely state sequence
 * (in HMM.states, true = first state for two states) and the probabilities of its prefixes.
 */
export function viterbi(HMM, ev) {
  const t = ev.length, T = HMM.transitionModel, n = T.length;
  if (!t) return [[], []];
  const m = [forward(HMM, HMM.prior, ev[0])];
  const back = [];
  for (let i = 1; i < t; i++) {
    const best = [], arg = [];
    for (let j = 0; j < n; j++) {
      let k = 0;
      for (let s = 1; s < n; s++) if (m[i - 1][s] * T[s][j] > m[i - 1][k] * T[k][j]) k = s;
      best.push(m[i - 1][k] * T[k][j]);
      arg.push(k);
    }
    m.push(elementWiseProduct(HMM.sensorDist(ev[i]), best));
    back.push(arg);
  }
  const probs = Array(t).fill(0), path = Array(t);
  let iMax = 0;
  for (let s = 1; s < n; s++) if (m[t - 1][s] > m[t - 1][iMax]) iMax = s;
  for (let i = t - 1; i >= 0; i--) {
    probs[i] = m[i][iMax];
    path[i] = HMM.states[iMax];
    if (i > 0) iMax = back[i - 1][iMax];
  }
  return [path, probs];
}

// A random index drawn with probability proportional to the weights
function drawIndex(weights, rng) {
  let u = rand(rng) * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) { u -= weights[i]; if (u < 0) return i; }
  return weights.length - 1;
}

/**
 * A run of an HMM with a sensor model keyed by evidence symbol: X_0 from the prior (or the given
 * distribution), then for t = 1..steps a transition and an evidence symbol; returns
 * [states X_1..X_steps, evidence e_1..e_steps].
 */
export function hmmSample(HMM, steps, rng, prior = null) {
  const symbols = Object.keys(HMM.sensorModel), states = [], evidence = [];
  let i = drawIndex(prior ?? HMM.prior, rng);
  for (let t = 0; t < steps; t++) {
    i = drawIndex(HMM.transitionModel[i], rng);
    states.push(HMM.states[i]);
    evidence.push(symbols[drawIndex(symbols.map((e) => HMM.sensorModel[e][i]), rng)]);
  }
  return [states, evidence];
}

/**
 * [Exercise 15.9] The HMM of a process that follows one of several HMMs (with sensor models
 * keyed by symbol), chosen at the start with the given probabilities and kept for ever: its
 * states are the pairs [k, state of hmms[k]], its transition model is block diagonal, and its
 * filtered distribution summed over each block is the posterior of each model.
 */
export function hmmMixture(hmms, weights = null) {
  weights = weights ?? hmms.map(() => 1 / hmms.length);
  const sizes = hmms.map((h) => h.transitionModel.length), n = sizes.reduce((a, b) => a + b, 0);
  const offsets = sizes.map((_, k) => sizes.slice(0, k).reduce((a, b) => a + b, 0));
  const transition = Array.from({ length: n }, () => Array(n).fill(0));
  hmms.forEach((h, k) => h.transitionModel.forEach((row, i) => row.forEach((p, j) => { transition[offsets[k] + i][offsets[k] + j] = p; })));
  const symbols = [...new Set(hmms.flatMap((h) => Object.keys(h.sensorModel)))];
  const sensor = Object.fromEntries(symbols.map((e) => [e, hmms.flatMap((h, k) => h.sensorModel[e] ?? Array(sizes[k]).fill(0))]));
  const prior = hmms.flatMap((h, k) => h.prior.map((p) => weights[k] * p));
  return new HiddenMarkovModel(transition, sensor, prior, hmms.flatMap((h, k) => h.states.map((s) => [k, s])));
}

// The vacuum robot of Section 14.3.2 in a maze: a list of strings where '#' is a wall; a cell
// is [row, column], north is up, and the sensor reports a wall bit per heading
export const MAZE_HEADINGS = { N: [-1, 0], S: [1, 0], W: [0, -1], E: [0, 1] };

/** The free squares of the maze. */
export function mazeCells(maze) {
  const cells = [];
  maze.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '#') cells.push([r, c]); }));
  return cells;
}

/** Is the square next to cell in the direction of heading free? */
export function mazeFree(maze, [r, c], heading) {
  const [dr, dc] = MAZE_HEADINGS[heading], rr = r + dr, cc = c + dc;
  return rr >= 0 && rr < maze.length && cc >= 0 && cc < maze[rr].length && maze[rr][cc] !== '#';
}

/**
 * [Section 14.3.2] The localisation HMM of the vacuum robot in a maze: the sensor reports a
 * wall bit per heading (N, S, W, E, as a string such as 'TFFT'), each wrong with probability
 * epsilon, and the transition model follows the policy of the robot: 'random', a move to a
 * free neighbour chosen uniformly; 'southeast' (exercise 15.7), with probability bias a move to
 * the south or east neighbours if any, else a random move; 'bump' (exercise 15.8), going
 * straight while it can and taking a random free heading at an obstacle, with states
 * [cell, heading]. The prior is uniform.
 */
export function mazeHmm(maze, epsilon, policy = 'random', bias = 0) {
  const cells = mazeCells(maze), headings = Object.keys(MAZE_HEADINGS);
  const states = policy === 'bump' ? cells.flatMap((cell) => headings.map((h) => [cell, h])) : cells;
  const index = new Map(states.map((s, i) => [JSON.stringify(s), i]));
  const move = ([r, c], h) => [r + MAZE_HEADINGS[h][0], c + MAZE_HEADINGS[h][1]];
  const cellOf = (s) => (policy === 'bump' ? s[0] : s);
  const transition = states.map((s) => {
    const row = Array(states.length).fill(0), cell = cellOf(s), free = headings.filter((h) => mazeFree(maze, cell, h));
    if (policy === 'bump') {
      const moves = free.includes(s[1]) ? { [s[1]]: 1 } : Object.fromEntries(free.map((h) => [h, 1 / free.length]));
      for (const [h, p] of Object.entries(moves)) row[index.get(JSON.stringify([move(cell, h), h]))] += p;
      return row;
    }
    const southeast = free.filter((h) => h === 'S' || h === 'E');
    for (const h of free) {
      const p = policy === 'southeast' && southeast.length
        ? (1 - bias) / free.length + (southeast.includes(h) ? bias / southeast.length : 0) : 1 / free.length;
      row[index.get(JSON.stringify(move(cell, h)))] += p;
    }
    return row;
  });
  const walls = states.map((s) => headings.map((h) => !mazeFree(maze, cellOf(s), h)));
  const sensor = {};
  for (let m = 0; m < 16; m++) {
    const bits = [0, 1, 2, 3].map((k) => Boolean((m >> (3 - k)) & 1));
    sensor[bits.map((b) => (b ? 'T' : 'F')).join('')] = walls.map((w) => {
      const d = bits.filter((b, k) => b !== w[k]).length;
      return epsilon ** d * (1 - epsilon) ** (4 - d);
    });
  }
  return new HiddenMarkovModel(transition, sensor, null, states);
}

const matMul = (A, B) => A.map((row) => B[0].map((_, j) => row.reduce((s, a, k) => s + a * B[k][j], 0)));
const matVec = (A, v) => A.map((row) => row.reduce((s, a, k) => s + a * v[k], 0));
const identity = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
const diag = (v) => v.map((x, i) => v.map((_, j) => (i === j ? x : 0)));
const transposeM = (A) => A[0].map((_, j) => A.map((row) => row[j]));
const matAdd = (A, B) => A.map((row, i) => row.map((a, j) => a + B[i][j]));

/**
 * FIXED-LAG-SMOOTHING [Figure 14.6]: P(X_{t-d} | e_1:t) for the evidence
 * ev = [e_1, ..., e_t]; null while t <= d.
 */
export function fixedLagSmoothing(et, HMM, d, ev, t) {
  if (t <= d) return null;
  let f = HMM.prior;
  for (let i = 0; i < t - d; i++) f = forward(HMM, f, ev[i]);
  let B = identity(f.length);
  for (let i = t - d; i < t; i++) B = matMul(matMul(B, HMM.transitionModel), diag(HMM.sensorDist(ev[i])));
  return normalize(elementWiseProduct(f, matVec(B, f.map(() => 1))));
}

/** N samples of seq drawn with replacement with the given weights. */
export function weightedSampleWithReplacement(n, seq, weights, rng) {
  const totals = [];
  weights.reduce((s, w) => { totals.push(s + w); return s + w; }, 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = rand(rng) * totals[totals.length - 1];
    let k = 0;
    while (k < totals.length - 1 && totals[k] <= r) k++;
    out.push(seq[k]);
  }
  return out;
}

/**
 * PARTICLE-FILTERING [Figure 14.17] for a two-state HMM: N particles ('A'
 * or 'B') propagated one step, weighted by the evidence e and resampled.
 */
export function particleFiltering(e, N, HMM, rng) {
  let dist = [0.5, 0.5];
  dist = vectorAdd(scalarVectorProduct(dist[0], HMM.transitionModel[0]), scalarVectorProduct(dist[1], HMM.transitionModel[1]));
  const s = Array.from({ length: N }, () => (probability(dist[0], rng) ? 'A' : 'B'));
  const w = s.map((x) => (x === 'A' ? HMM.sensorDist(e)[0] * dist[0] : HMM.sensorDist(e)[1] * dist[1]));
  const total = w.reduce((a, b) => a + b, 0);
  // no state can produce the evidence: the propagated particles are kept, as in aima-python
  if (total === 0) return s;
  return weightedSampleWithReplacement(N, s, w.map((x) => Number((x / total).toFixed(4))), rng);
}

function inverse(A) {
  const n = A.length, M = A.map((row, i) => [...row, ...identity(n)[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r !== c && M[r][c] !== 0) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
    }
  }
  return M.map((row) => row.slice(n));
}

/**
 * A Kalman filter [Section 14.4] for x' = F x + noise(Sigma_x) and
 * z = H x + noise(Sigma_z); means are arrays and covariances matrices.
 */
export class KalmanFilter {
  constructor(transitionModel, sensorModel, transitionNoise, sensorNoise) {
    this.F = transitionModel;
    this.H = sensorModel;
    this.SigmaX = transitionNoise;
    this.SigmaZ = sensorNoise;
  }

  /** The time update: [F mean, F cov F^T + Sigma_x]. */
  predict(mean, cov) {
    return [matVec(this.F, mean), matAdd(matMul(matMul(this.F, cov), transposeM(this.F)), this.SigmaX)];
  }

  /** The measurement update with the Kalman gain of Equation 14.22. */
  update(mean, cov, z) {
    const HT = transposeM(this.H);
    const K = matMul(matMul(cov, HT), inverse(matAdd(matMul(matMul(this.H, cov), HT), this.SigmaZ)));
    const zv = Array.isArray(z) ? z : [z];
    const innovation = zv.map((x, i) => x - matVec(this.H, mean)[i]);
    const newMean = vectorAdd(mean, matVec(K, innovation));
    const n = cov.length, KH = matMul(K, this.H);
    const newCov = matMul(identity(n).map((row, i) => row.map((x, j) => x - KH[i][j])), cov);
    return [newMean, newCov];
  }

  filter(mean, cov, z) { const [m, c] = this.predict(mean, cov); return this.update(m, c, z); }
}

/** Run the Kalman filter over the observations from N(mean0, cov0); returns [mean, cov] per step. */
export function kalmanFilter(KF, mean0, cov0, observations) {
  let mean = mean0, cov = cov0;
  const estimates = [];
  for (const z of observations) { [mean, cov] = KF.filter(mean, cov, z); estimates.push([mean, cov]); }
  return estimates;
}

/**
 * A dynamic Bayesian network [Section 14.5]: prior, transition and sensor
 * specs [variable, parents, cpt]; a parent 'X_prev' is X at the previous slice.
 */
export class DynamicBayesNet {
  constructor(prior, transition, sensors) {
    this.prior = prior;
    this.transition = transition;
    this.sensors = sensors;
    this.stateVariables = prior.map((s) => s[0]);
    this.evidenceVariables = sensors.map((s) => s[0]);
  }

  static rename(parents, t, tPrev) {
    const ps = typeof parents === 'string' ? parents.split(/\s+/).filter(Boolean) : parents;
    return ps.map((p) => (p.endsWith('_prev') ? `${p.slice(0, -5)}_${tPrev}` : `${p}_${t}`));
  }

  /** The BayesNet over slices 0..steps (evidence at slices 1..steps). */
  unroll(steps) {
    const specs = this.prior.map(([v, parents, cpt]) => [`${v}_0`, DynamicBayesNet.rename(parents, 0, 0), cpt]);
    for (let t = 1; t <= steps; t++) {
      for (const [v, parents, cpt] of [...this.transition, ...this.sensors]) {
        specs.push([`${v}_${t}`, DynamicBayesNet.rename(parents, t, t - 1), cpt]);
      }
    }
    return new BayesNet(specs);
  }

  /** Filtering: the distribution of query at the last slice given one evidence object per step. */
  filter(evidence, query, infer = eliminationAsk) {
    const steps = evidence.length, e = {};
    evidence.forEach((obs, i) => { for (const [v, val] of Object.entries(obs)) e[`${v}_${i + 1}`] = val; });
    return infer(`${query}_${steps}`, e, this.unroll(steps));
  }
}

// ______________________________________________________________________________
// Chapter 15: generative programs of probabilistic programming

/** The order-of-magnitude distribution OM(a, b) of Section 15.2. */
export function om(a, b, rng) { return Math.round(10 ** rng.normal(a, b)); }

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const randomWord = (rng, lo, hi) => Array.from({ length: rng.integers(lo, hi) }, () => rng.choice(LOWER)).join('');

/** NamePrior(): a capitalized name of 4 to 9 letters. */
export function randomName(rng) { return capitalize(randomWord(rng, 4, 10)); }

/** PaperTitlePrior(): 2 to 6 words of 3 to 8 letters. */
export function randomTitle(rng) {
  return capitalize(Array.from({ length: rng.integers(2, 7) }, () => randomWord(rng, 3, 9)).join(' '));
}

/** Replace each letter by a random one with probability pTypo. */
export function noisyText(text, rng, pTypo = 0.02) {
  return [...text].map((c) => (/[a-zA-Z]/.test(c) && rng.random() < pTypo ? rng.choice(LOWER) : c)).join('');
}

/**
 * A world of the citation OUPM of Figure 15.5: researchers, their papers and
 * nCitations citations, each a noisy text of the cited paper.
 */
export function generateCitationWorld(nCitations = 10, rng = new RNG(1)) {
  const researchers = Array.from({ length: Math.max(1, om(3, 1, rng)) },
    () => ({ name: randomName(rng), professor: rng.random() < 0.2 }));
  const papers = [];
  for (const r of researchers) {
    const n = Math.max(0, r.professor ? om(1.5, 0.5, rng) : om(1, 0.5, rng));
    for (let i = 0; i < n; i++) papers.push({ author: r, title: randomTitle(rng) });
  }
  const citations = [];
  for (let i = 0; i < (papers.length ? nCitations : 0); i++) {
    const p = papers[rng.integers(0, papers.length)];
    citations.push({ citedPaper: p, text: noisyText(`${p.author.name}. ${p.title}.`, rng) });
  }
  return [researchers, papers, citations];
}

export const EARTH_RADIUS = 6371.0;
export const P_WAVE_SPEED = 8.0;

/** Great-circle distance in km between two [latitude, longitude] points in degrees. */
export function greatCircleDistance([lat1, lon1], [lat2, lon2]) {
  const r = Math.PI / 180;
  const c = Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon1 - lon2) * r);
  return EARTH_RADIUS * Math.acos(Math.min(1, Math.max(-1, c)));
}

/** A point uniformly distributed on the earth. */
export function uniformEarth(rng) {
  return [(Math.asin(rng.uniform(-1, 1)) * 180) / Math.PI, rng.uniform(-180, 180)];
}

/**
 * A world of the simplified NET-VISA model of Figure 15.6 over T seconds:
 * seismic events and the detections (true and noise) at the stations.
 */
export function generateSeismicWorld(stations, T = 3600.0, eventRate = 1 / 1800, noiseRate = 1 / 600,
  spatialPrior = uniformEarth, rng = new RNG(2)) {
  const events = [];
  const nEvents = rng.poisson(T * eventRate);
  for (let i = 0; i < nEvents; i++) {
    const earthquake = rng.random() < 0.999;
    events.push({ time: rng.uniform(0, T), earthquake,
      location: earthquake ? spatialPrior(rng) : uniformEarth(rng),
      depth: earthquake ? rng.uniform(0, 700) : 0.0, magnitude: rng.exponential(1 / Math.log(10)) });
  }
  const detections = [];
  stations.forEach((site, s) => {
    for (const e of events) {
      const dist = greatCircleDistance(e.location, site);
      const pDetect = 1 / (1 + Math.exp(-(2.0 * e.magnitude - 0.001 * e.depth - 0.0005 * dist)));
      if (rng.random() < pDetect) {
        detections.push({ station: s, event: e, onsetTime: e.time + dist / P_WAVE_SPEED + rng.laplace(0, 1),
          amplitude: Math.exp(e.magnitude - dist / 5000 + rng.normal(0, 0.5)) });
      }
    }
    const nNoise = rng.poisson(T * noiseRate);
    for (let i = 0; i < nNoise; i++) {
      detections.push({ station: s, event: null, onsetTime: rng.uniform(0, T), amplitude: Math.exp(rng.normal(-1, 0.5)) });
    }
  });
  return [events, detections];
}

/**
 * T steps of the radar-tracking OUPM of Figure 15.9: aircraft enter, move
 * by a linear-Gaussian model, exit, and produce blips among false alarms.
 */
export function generateRadarWorld(T, { aircraftRate = 0.3, exitProb = 0.1, falseAlarmRate = 1.0,
  F = [[1, 0, 1, 0], [0, 1, 0, 1], [0, 0, 1, 0], [0, 0, 0, 1]], sigmaX = diag([0.1, 0.1, 0.5, 0.5]),
  H = [[1, 0, 0, 0], [0, 1, 0, 0]], sigmaZ = identity(2), region = [[0, 100], [0, 100]],
  detectionProb = () => 0.9, rng = new RNG(3) } = {}) {
  const [[x0, x1], [y0, y1]] = region;
  const aircraft = [], blips = [];
  let inFlight = [];
  for (let t = 0; t < T; t++) {
    for (const a of [...inFlight]) {
      if (rng.random() < exitProb) inFlight = inFlight.filter((b) => b !== a);
      else a.track.set(t, rng.multivariateNormal(matVec(F, a.track.get(t - 1)), sigmaX));
    }
    const n = rng.poisson(aircraftRate);
    for (let i = 0; i < n; i++) {
      const a = { entryTime: t, track: new Map([[t, [rng.uniform(x0, x1), rng.uniform(y0, y1), 0, 0]]]) };
      aircraft.push(a);
      inFlight.push(a);
    }
    for (const a of inFlight) {
      if (rng.random() < detectionProb(a.track.get(t))) {
        blips.push({ time: t, source: a, z: rng.multivariateNormal(matVec(H, a.track.get(t)), sigmaZ) });
      }
    }
    const nFalse = rng.poisson(falseAlarmRate);
    for (let i = 0; i < nFalse; i++) blips.push({ time: t, source: null, z: [rng.uniform(x0, x1), rng.uniform(y0, y1)] });
  }
  return [aircraft, blips];
}

/** A 3 x 5 pixel font of the lowercase letters, 15 bits per letter row by row. */
export const FONT = Object.fromEntries([...LOWER].map((c, i) => [c, [
  '010101111101101', '110101110101110', '011100100100011', '110101101101110', '111100110100111',
  '111100110100100', '011100101101011', '101101111101101', '111010010010111', '001001001101010',
  '101101110101101', '100100100100111', '101111111101101', '110101101101101', '010101101101010',
  '110101110100100', '010101101011001', '110101110101101', '011100010001110', '111010010010010',
  '101101101101111', '101101101101010', '101101111111101', '101101010101101', '101101010010010',
  '111001010100111'][i]]));

/** GENERATE-LETTERS of Figure 15.11: n ~ Poisson(lam) uniform letters. */
export function generateLetters(lam, rng, alphabet = LOWER) {
  return Array.from({ length: rng.poisson(lam) }, () => rng.choice(alphabet));
}

/** RENDER of Figure 15.11: a clean width x height image (rows x columns) of the letters. */
export function render(letters, width, height, textTop = 10, textLeft = 10) {
  const image = Array.from({ length: width }, () => Array(height).fill(0));
  letters.forEach((letter, k) => {
    const left = textLeft + 4 * k;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (textTop + r < width && left + c < height) image[textTop + r][left + c] = Number(FONT[letter][3 * r + c]);
      }
    }
  });
  return image;
}

/** RENDER-NOISY-IMAGE of Figure 15.11: Gaussian noise of variance in [0.1, 1] on the clean image. */
export function renderNoisyImage(letters, width, height, rng) {
  const sd = Math.sqrt(rng.uniform(0.1, 1));
  return render(letters, width, height).map((row) => row.map((x) => rng.normal(x, sd)));
}

/** GENERATE-IMAGE of Figure 15.11: about 10 letters as a noisy 32 x 128 image; returns [letters, image]. */
export function generateImage(rng = new RNG(4)) {
  const letters = generateLetters(10, rng);
  return [letters, renderNoisyImage(letters, 32, 128, rng)];
}

/** MARKOV-INITIAL and MARKOV-TRANSITION estimated from a list of words. */
export function letterBigramModel(words) {
  const ws = words.map((w) => w.toLowerCase()).filter((w) => /^[a-z]+$/.test(w));
  const count = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const initial = new Map(), transition = new Map();
  for (const w of ws) {
    count(initial, w[0]);
    for (let i = 0; i + 1 < w.length; i++) {
      if (!transition.has(w[i])) transition.set(w[i], new Map());
      count(transition.get(w[i]), w[i + 1]);
    }
  }
  const norm = (m) => { const total = [...m.values()].reduce((a, b) => a + b, 0); return new Map([...m].map(([k, n]) => [k, n / total])); };
  return [norm(initial), new Map([...transition].map(([a, m]) => [a, norm(m)]))];
}

/** GENERATE-MARKOV-LETTERS of Figure 15.15: n ~ Poisson(lam) letters from a bigram model. */
export function generateMarkovLetters(lam, initial, transition, rng = new RNG(5)) {
  const letters = [];
  let probs = initial;
  const n = rng.poisson(lam);
  for (let i = 0; i < n; i++) {
    let u = rng.random(), pick;
    for (const [c, p] of probs) { pick = c; u -= p; if (u < 0) break; }
    letters.push(pick);
    probs = transition.get(pick) || initial;
  }
  return letters;
}

// ______________________________________________________________________________
// Chapter 16: decision networks and information gathering

/**
 * A decision network [Section 16.5]: a Bayesian network of chance nodes, extended with a decision
 * node, whose value is the action chosen by the agent, and a utility node, whose utility depends on
 * the action and on the values of its chance parents. action is the name of the decision node and
 * actions its values; the chance nodes, given as nodeSpecs or added later with add, may have the
 * decision node among their parents, and those whose parents take other values than true and false
 * (a decision node with other actions, for one) are given as the [name, parents, values, cpt] specs
 * of DiscreteBayesNode. The utility is utility(action, state), where state maps each of
 * utilityParents to its value; a subclass may override getUtility instead. infer(X, e, net) is the
 * exact or approximate inference algorithm (e.g., enumerationAsk) that gives the posterior
 * distribution of the chance variable X given the evidence e, the decision node included in e.
 */
export class DecisionNetwork extends BayesNet {
  constructor(action, infer, actions = [true, false], utility = null, utilityParents = [], nodeSpecs = null) {
    super();
    this.action = action;
    this.actions = [...actions];
    this.infer = infer;
    this.utility = utility;
    this.utilityParents = [...utilityParents];
    for (const spec of nodeSpecs || []) this.add(spec);
  }

  /** Add a chance node, given as a BayesNode spec or as a 4-element spec (or an instance) of
   * DiscreteBayesNode; its parents must be the decision node or chance nodes already in the net. */
  add(spec) {
    const node = spec instanceof BayesNode || spec instanceof DiscreteBayesNode ? spec
      : spec.length === 4 ? new DiscreteBayesNode(...spec) : new BayesNode(...spec);
    if (this.variables.includes(node.variable) || node.variable === this.action) throw new Error(`Duplicate variable ${node.variable}`);
    if (!node.parents.every((p) => p === this.action || this.variables.includes(p))) {
      throw new Error(`Parents of ${node.variable} must come first`);
    }
    this.nodes.push(node);
    this.variables.push(node.variable);
    for (const p of node.parents) if (p !== this.action) this.variableNode(p).children.push(node);
  }

  /** The domain of v: the actions for the decision node, the values of a discrete node, true and
   * false for a Boolean one. */
  variableValues(v) {
    if (v === this.action) return this.actions;
    return this.variableNode(v).values || [true, false];
  }

  /** The utility of the action when the parents of the utility node take the values in state. */
  getUtility(action, state) {
    if (this.utility === null) throw new Error('getUtility is not implemented');
    return this.utility(action, state);
  }

  /** Each assignment of values to variables with its posterior probability given evidence, as
   * [state, p], by the chain rule P(x1, ..., xk | e) = P(x1 | e) P(x2 | e, x1) ...
   * P(xk | e, x1, ..., x(k-1)), each factor by infer. */
  *posterior(variables, evidence) {
    if (!variables.length) { yield [{}, 1.0]; return; }
    const [X, ...rest] = variables;
    const dist = X in evidence ? new Map([[evidence[X], 1.0]]) : this.infer(X, evidence, this).prob;
    for (const [x, p] of dist) {
      if (p > 0) for (const [state, q] of this.posterior(rest, extend(evidence, X, x))) yield [extend(state, X, x), p * q];
    }
  }

  /** The expected utility EU(a | e) of Section 16.5.2: the decision node is set to the action, as
   * evidence, the posterior distribution of the parents of the utility node is computed by
   * inference, and the utility is averaged over it. */
  getExpectedUtility(action, evidence = {}) {
    let u = 0;
    for (const [state, p] of this.posterior(this.utilityParents, extend(evidence, this.action, action))) {
      u += p * this.getUtility(action, state);
    }
    return u;
  }

  /** The action of maximum expected utility given the evidence (the first one, in the order of
   * actions, in a tie). */
  bestAction(evidence = {}) {
    let best = this.actions[0], bestU = -Infinity;
    for (const a of this.actions) {
      const u = this.getExpectedUtility(a, evidence);
      if (u > bestU) { best = a; bestU = u; }
    }
    return best;
  }

  /** The maximum expected utility MEU(e) of the actions given the evidence. */
  meu(evidence = {}) { return Math.max(...this.actions.map((a) => this.getExpectedUtility(a, evidence))); }
}

/**
 * INFORMATION-GATHERING-AGENT [Figure 16.9]: it requests the observation of best value of
 * information per cost while that value exceeds the cost. The evidence is an object from the
 * variables to their values; subclasses give integratePercept, request and cost.
 */
export class InformationGatheringAgent {
  constructor(decnet, infer, initialEvidence = {}) {
    this.decnet = decnet;
    this.infer = infer;
    this.observation = { ...initialEvidence };
    this.variables = decnet.nodes;
  }

  /** Integrate the percept into the evidence, and return the new evidence. */
  integratePercept() { throw new Error('integratePercept is not implemented'); }

  /** The value of the random variable as the next percept. */
  request() { throw new Error('request is not implemented'); }

  /** The cost of obtaining the evidence through tests, consultants or questions. */
  cost() { throw new Error('cost is not implemented'); }

  /** Without variables to observe there is no request to make, and the agent takes the best action. */
  execute(percept) {
    this.observation = this.integratePercept(percept);
    if (!this.variables.length) return this.decnet.bestAction(this.observation);
    const ratios = this.vpiCostRatio(this.variables);
    let j = 0;
    ratios.forEach((r, i) => { if (r > ratios[j]) j = i; });
    const variable = this.variables[j];
    if (this.vpi(variable) > this.cost(variable)) return this.request(variable);
    return this.decnet.bestAction(this.observation);
  }

  /** The value of information to cost ratio of each variable. */
  vpiCostRatio(variables) { return variables.map((v) => this.vpi(v) / this.cost(v)); }

  /** The value of perfect information of the node variable given the current evidence e
   * [Section 16.6.2], VPI_e(E) = sum_k P(E = e_k | e) MEU(e, E = e_k) - MEU(e); it is 0 if the
   * variable has been observed already. */
  vpi(variable) {
    const name = variable.variable;
    if (name in this.observation) return 0;
    let value = 0;
    for (const [x, p] of this.infer(name, this.observation, this.decnet).prob) {
      if (p > 0) value += p * this.decnet.meu(extend(this.observation, name, x));
    }
    return value - this.decnet.meu(this.observation);
  }
}

// ______________________________________________________________________________
// [Exercise 13.31] A probabilistic wumpus agent

/**
 * [Exercise 13.31] A hybrid wumpus agent that, when no unvisited square is provably safe, takes
 * the risk with the least probability of death, computed as in Section 13.6: the pits are
 * independent a priori, each with probability pitProbability, the wumpus is equally likely in
 * every square but [1,1], and the posterior of a pit sums the prior of the pit configurations of
 * the frontier that agree with the breezes perceived, while that of the wumpus counts the squares
 * that agree with the stenches. The logical part is OneCNFWumpusAgent with the extra symbols,
 * i.e., everything the percepts entail.
 */
export class ProbabilisticWumpusAgent extends OneCNFWumpusAgent {
  constructor(dimrow = 4, pitProbability = 0.2) {
    super(dimrow, true);
    this.pitProbability = pitProbability;
  }

  /** P(pit or wumpus) for every square ('x,y'), given the percepts. */
  danger() {
    const [pits, models, wumpusSquares] = wumpusModels(this.dimrow, this.belief), p = this.pitProbability;
    const weights = models.map((m) => m.reduce((w, v) => w * (v ? p : 1 - p), 1));
    const total = weights.reduce((a, b) => a + b, 0), result = new Map();
    for (const square of this.squares()) {
      const i = pits.findIndex((s) => s[0] === square[0] && s[1] === square[1]);
      const known = this.belief[String(pit(...square))];
      const pPit = i >= 0 ? weights.reduce((a, w, k) => a + (models[k][i] ? w : 0), 0) / total
        : known === true ? 1 : known === false ? 0 : p;
      const pWumpus = wumpusSquares.some((w) => w[0] === square[0] && w[1] === square[1]) ? 1 / wumpusSquares.length : 0;
      result.set(`${square}`, 1 - (1 - pPit) * (1 - pWumpus));
    }
    return result;
  }

  chooseRisk(candidates) {
    const danger = this.danger();
    return candidates.reduce((a, b) => (danger.get(`${b}`) < danger.get(`${a}`) ? b : a));
  }
}
