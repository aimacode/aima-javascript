// Planning (Chapter 11): planning problems, state-space search, Graphplan,
// SATPlan and CSP encodings, partial-order planning, hierarchical planning.
//
// A literal is a string such as 'At(C1, SFO)' or 'NotAt(C1, SFO)' (a negative
// literal carries the prefix 'Not', as in aima-python); an argument starting
// with a lowercase letter is a variable. A state is an array of literals.

import { PriorityQueue } from './utils.js';

// ______________________________________________________________________________
// Literals

const litCache = new Map();

/** The predicate and the arguments of a literal: 'At(C1, SFO)' -> {op: 'At', args: ['C1', 'SFO']}. */
export function parseLiteral(s) {
  let r = litCache.get(s);
  if (!r) {
    const m = s.trim().match(/^([\w$]+)\s*(?:\((.*)\))?$/);
    if (!m) throw new Error(`Bad literal: ${s}`);
    r = { op: m[1], args: m[2] === undefined || m[2].trim() === '' ? [] : m[2].split(',').map((a) => a.trim()) };
    litCache.set(s, r);
  }
  return r;
}

/** The literal with predicate op and arguments args. */
export function literal(op, args = []) { return args.length ? `${op}(${args.join(', ')})` : op; }

const canon = (s) => { const { op, args } = parseLiteral(s); return literal(op, args); };
const isVariable = (x) => /^[a-z]/.test(x);
const isNegative = (l) => l.startsWith('Not');

/** The negation of a literal: At(x) <-> NotAt(x). */
export function negate(l) { return isNegative(l) ? l.slice(3) : `Not${l}`; }

/** A conjunction such as 'At(C1, SFO) & ~At(C2, SFO)' as an array of literals ('~' becomes 'Not'). */
export function conjuncts(s) {
  if (Array.isArray(s)) return s.map((l) => (l === null ? null : canon(l)));
  if (!s || !s.trim()) return [];
  return s.split('&').map((l) => l.trim()).filter(Boolean).map((l) => canon(l.replace(/^~\s*/, 'Not')));
}

/** The ordered k-permutations of xs, in the order of itertools.permutations. */
function* permutations(xs, k) {
  if (k === 0) { yield []; return; }
  for (let i = 0; i < xs.length; i++) {
    const rest = [...xs.slice(0, i), ...xs.slice(i + 1)];
    for (const p of permutations(rest, k - 1)) yield [xs[i], ...p];
  }
}

const uniqueArgs = (lits) => [...new Set(lits.flatMap((l) => parseLiteral(l).args))];

/** Bind the parameters of a schema to a tuple of objects: constants must match. */
function bindParams(params, values) {
  const theta = {};
  for (let i = 0; i < params.length; i++) {
    if (isVariable(params[i])) {
      if (params[i] in theta && theta[params[i]] !== values[i]) return null;
      theta[params[i]] = values[i];
    } else if (params[i] !== values[i]) return null;
  }
  return theta;
}

const subst = (l, theta) => { const { op, args } = parseLiteral(l); return literal(op, args.map((a) => theta[a] ?? a)); };

/** Unify a literal with variables against a ground literal, extending theta (or null). */
function matchLiteral(pattern, ground, theta) {
  const p = parseLiteral(pattern), g = parseLiteral(ground);
  if (p.op !== g.op || p.args.length !== g.args.length) return null;
  const t = { ...theta };
  for (let i = 0; i < p.args.length; i++) {
    const a = t[p.args[i]] ?? p.args[i];
    if (isVariable(a)) t[a] = g.args[i];
    else if (a !== g.args[i]) return null;
  }
  return t;
}

/** Can all the literals be matched (with backtracking) against the facts? */
function matchAll(lits, facts, theta = {}) {
  if (!lits.length) return true;
  const [first, ...rest] = lits;
  return facts.some((f) => { const t = matchLiteral(first, f, theta); return t !== null && matchAll(rest, facts, t); });
}

/** Do all the goals (possibly with variables, each matched on its own) hold in the state? */
export function goalTest(goals, state) {
  return conjuncts(goals).every((g) => state.some((f) => matchLiteral(g, f, {}) !== null));
}

// ______________________________________________________________________________
// Actions and planning problems

let actionIds = 0;

/**
 * An action schema [Section 11.1]: a name with parameters, a precondition and
 * an effect (conjunctions of literals); the domain literals are added to the precondition.
 */
export class Action {
  constructor(action, precond, effect, domain = null) {
    const { op, args } = parseLiteral(action);
    this.name = op;
    this.args = args;
    this.precond = [...this.convert(precond), ...(domain ? this.convert(domain) : [])];
    this.effect = this.convert(effect);
    this.domain = domain;
    this.id = actionIds++;
  }

  convert(clauses) { return conjuncts(clauses); }

  toString() { return literal(this.name, this.args); }

  /** The action without its delete list (the negative literals of the effect) and without
   * the negative literals of its precondition, which no relaxed action could ever add. */
  relaxed() {
    const positive = (l) => l === null || !isNegative(l);
    return new Action(this.toString(), this.precond.filter(positive), this.effect.filter(positive));
  }

  /** A literal with the parameters of the schema replaced by args. */
  substitute(l, args) {
    const { op, args: largs } = parseLiteral(l);
    return literal(op, largs.map((x) => { const i = this.args.lastIndexOf(x); return i >= 0 ? args[i] : x; }));
  }

  /** Does the precondition hold in the state for the arguments? */
  checkPrecond(state, args) {
    const s = state instanceof Set ? state : new Set(state);
    return this.precond.every((c) => c === null || s.has(this.substitute(c, args)));
  }

  /** The state after doing the action: each effect is added and its negation removed. */
  act(state, args) {
    if (!this.checkPrecond(state, args)) throw new Error(`Action ${this} pre-conditions not satisfied`);
    let result = [...state];
    for (const clause of this.effect) {
      if (clause === null) continue;
      const e = this.substitute(clause, args), ne = negate(e);
      if (!result.includes(e)) result.push(e);
      result = result.filter((l) => l !== ne);
    }
    return result;
  }
}

/**
 * A planning problem in PDDL style [Section 11.1]: the initial state, the
 * goals and the action schemas; domain literals (static facts) join the initial state.
 */
export class PlanningProblem {
  constructor(initial, goals, actions, domain = null) {
    this.initial = [...conjuncts(initial), ...(domain ? conjuncts(domain) : [])];
    this.goals = conjuncts(goals);
    this.actions = actions;
    this.domain = domain;
  }

  /** Do all the goals hold in the current state? */
  goalTest() { return this.goals.every((g) => this.initial.includes(g)); }

  /** Do an action given as a ground literal such as 'Load(C1, P1, SFO)'. */
  act(action) {
    const { op, args } = parseLiteral(action);
    const schema = this.actions.find((a) => a.name === op);
    if (!schema) throw new Error(`Action '${op}' not found`);
    if (!schema.checkPrecond(this.initial, args)) throw new Error(`Action '${action}' pre-conditions not satisfied`);
    this.initial = schema.act(this.initial, args);
  }

  /** True if the goals and the preconditions have no negative literal. */
  isStrips() {
    return this.goals.every((g) => !isNegative(g)) && this.actions.every((a) => a.precond.every((p) => p === null || !isNegative(p)));
  }

  /** All the ground actions whose parameters are objects of the problem satisfying the action domain. */
  expandActions() {
    const hasDomains = this.actions.filter((a) => a.precond.length).every((a) => a.domain);
    const facts = new Set(this.initial), objects = uniqueArgs(this.initial), expansions = [];
    for (const a of this.actions) {
      const dom = a.domain ? conjuncts(a.domain) : [];
      for (const perm of permutations(objects, a.args.length)) {
        const theta = bindParams(a.args, perm);
        if (theta === null) continue;
        if (hasDomains && a.precond.length && !dom.every((d) => facts.has(subst(d, theta)))) continue;
        expansions.push(new Action(literal(a.name, a.args.map((x) => theta[x] ?? x)),
          a.precond.map((p) => subst(p, theta)), a.effect.map((e) => subst(e, theta))));
      }
    }
    return expansions;
  }

  /**
   * All the ground fluents over the objects of the problem; with a domain,
   * only those an action domain allows (one per predicate of the problem).
   */
  expandFluents() {
    const facts = this.domain ? conjuncts(this.domain) : [];
    const rules = [];
    if (this.domain) {
      for (const a of this.actions) {
        if (!a.precond.length) continue;
        const dom = a.domain ? conjuncts(a.domain) : [];
        for (const l of new Set([...a.precond, ...a.effect])) {
          if (l !== null && !dom.includes(l) && !isNegative(l)) rules.push([dom, l]);
        }
      }
    }
    const derivable = (f) => facts.includes(f) || rules.some(([premises, conclusion]) => {
      const theta = matchLiteral(conclusion, f, {});
      return theta !== null && matchAll(premises, facts, theta);
    });
    const objects = uniqueArgs([...this.initial, ...this.goals]);
    const arity = new Map();
    for (const l of [...this.initial, ...this.goals, ...this.actions.flatMap((a) => a.effect.filter((e) => e && !isNegative(e)))]) {
      const { op, args } = parseLiteral(l);
      arity.set(op, args.length);
    }
    const expansions = [];
    for (const [op, n] of arity) {
      for (const perm of permutations(objects, n)) {
        const f = literal(op, perm);
        if (!this.domain || derivable(f)) expansions.push(f);
      }
    }
    return expansions;
  }
}

/** The air cargo transport problem of Figure 11.1. */
export function airCargo() {
  return new PlanningProblem('At(C1, SFO) & At(C2, JFK) & At(P1, SFO) & At(P2, JFK)', 'At(C1, JFK) & At(C2, SFO)', [
    new Action('Load(c, p, a)', 'At(c, a) & At(p, a)', 'In(c, p) & ~At(c, a)', 'Cargo(c) & Plane(p) & Airport(a)'),
    new Action('Unload(c, p, a)', 'In(c, p) & At(p, a)', 'At(c, a) & ~In(c, p)', 'Cargo(c) & Plane(p) & Airport(a)'),
    new Action('Fly(p, f, to)', 'At(p, f)', 'At(p, to) & ~At(p, f)', 'Plane(p) & Airport(f) & Airport(to)')],
  'Cargo(C1) & Cargo(C2) & Plane(P1) & Plane(P2) & Airport(SFO) & Airport(JFK)');
}

/** The spare tire problem of Figure 11.2. */
export function spareTire() {
  return new PlanningProblem('At(Flat, Axle) & At(Spare, Trunk)', 'At(Spare, Axle) & At(Flat, Ground)', [
    new Action('Remove(obj, loc)', 'At(obj, loc)', 'At(obj, Ground) & ~At(obj, loc)', 'Tire(obj)'),
    new Action('PutOn(t, Axle)', 'At(t, Ground) & ~At(Flat, Axle)', 'At(t, Axle) & ~At(t, Ground)', 'Tire(t)'),
    new Action('LeaveOvernight', '', '~At(Spare, Ground) & ~At(Spare, Axle) & ~At(Spare, Trunk) & '
      + '~At(Flat, Ground) & ~At(Flat, Axle) & ~At(Flat, Trunk)')],
  'Tire(Flat) & Tire(Spare)');
}

const blocksActions = () => [
  new Action('Move(b, x, y)', 'On(b, x) & Clear(b) & Clear(y)', 'On(b, y) & Clear(x) & ~On(b, x) & ~Clear(y)',
    'Block(b) & Block(y)'),
  new Action('MoveToTable(b, x)', 'On(b, x) & Clear(b)', 'On(b, Table) & Clear(x) & ~On(b, x)', 'Block(b) & Block(x)')];

/** The blocks-world problem of Figure 11.3 (the Sussman anomaly). */
export function threeBlockTower() {
  return new PlanningProblem('On(A, Table) & On(B, Table) & On(C, A) & Clear(B) & Clear(C)', 'On(A, B) & On(B, C)',
    blocksActions(), 'Block(A) & Block(B) & Block(C)');
}

/** A blocks world with any initial state and goals over the given blocks. */
export function blocksWorld(initial, goals, blocks) {
  return new PlanningProblem(initial, goals, blocksActions(), blocks.map((b) => `Block(${b})`).join(' & '));
}

/** A simplified Sussman anomaly with ToTable and FromTable actions. */
export function simpleBlocksWorld() {
  return new PlanningProblem('On(A, B) & Clear(A) & OnTable(B) & OnTable(C) & Clear(C)', 'On(B, A) & On(C, B)', [
    new Action('ToTable(x, y)', 'On(x, y) & Clear(x)', '~On(x, y) & Clear(y) & OnTable(x)'),
    new Action('FromTable(y, x)', 'OnTable(y) & Clear(y) & Clear(x)', '~OnTable(y) & ~Clear(x) & On(y, x)')]);
}

/** The have-cake-and-eat-cake-too problem of Figure 11.12. */
export function haveCakeAndEatCakeToo() {
  return new PlanningProblem('Have(Cake)', 'Have(Cake) & Eaten(Cake)', [
    new Action('Eat(Cake)', 'Have(Cake)', 'Eaten(Cake) & ~Have(Cake)'),
    new Action('Bake(Cake)', '~Have(Cake)', 'Have(Cake)')]);
}

/** A shopping problem: buy items at the stores that sell them. */
export function shoppingProblem() {
  return new PlanningProblem('At(Home) & Sells(SM, Milk) & Sells(SM, Banana) & Sells(HW, Drill)',
    'Have(Milk) & Have(Banana) & Have(Drill)', [
      new Action('Buy(x, store)', 'At(store) & Sells(store, x)', 'Have(x)', 'Store(store) & Item(x)'),
      new Action('Go(x, y)', 'At(x)', 'At(y) & ~At(x)', 'Place(x) & Place(y)')],
    'Place(Home) & Place(SM) & Place(HW) & Store(SM) & Store(HW) & Item(Milk) & Item(Banana) & Item(Drill)');
}

/** Putting on socks and shoes, the partial-order example of Section 11.2.4. */
export function socksAndShoes() {
  return new PlanningProblem('', 'RightShoeOn & LeftShoeOn', [
    new Action('RightShoe', 'RightSockOn', 'RightShoeOn'), new Action('RightSock', '', 'RightSockOn'),
    new Action('LeftShoe', 'LeftSockOn', 'LeftShoeOn'), new Action('LeftSock', '', 'LeftSockOn')]);
}

/**
 * The doubles tennis problem of Figure 18.1 (multiagent planning). The goal of the book is
 * Returned(Ball) & (At(x, RightNet) | At(x, LeftNet)), i.e., some player at either net; the goals
 * here are a conjunction of literals, so the disjunct At(B, RightNet) stands for the disjunction.
 */
export function doubleTennisProblem() {
  return new PlanningProblem(
    'At(A, LeftBaseLine) & At(B, RightNet) & Approaching(Ball, RightBaseLine) & Partner(A, B) & Partner(B, A)',
    'Returned(Ball) & At(B, RightNet)', [
      new Action('Hit(actor, Ball, loc)', 'Approaching(Ball, loc) & At(actor, loc)', 'Returned(Ball)'),
      new Action('Go(actor, to, loc)', 'At(actor, loc)', 'At(actor, to) & ~At(actor, loc)')]);
}

// ______________________________________________________________________________
// State-space search [Section 11.2]

const stateKey = (state) => [...new Set(state)].sort().join(' & ');

/** A* search over a planning search problem; returns the list of actions or null. */
function astarSearch(problem) {
  const start = { state: problem.initial, g: 0, parent: null, action: null };
  start.f = problem.h(start.state);
  const frontier = new PriorityQueue((n) => n.f), best = new Map([[stateKey(start.state), 0]]), explored = new Set();
  frontier.push(start);
  while (frontier.length) {
    const node = frontier.pop(), k = stateKey(node.state);
    if (explored.has(k)) continue;
    if (problem.goalTest(node.state)) {
      const plan = [];
      for (let n = node; n.parent; n = n.parent) plan.unshift(n.action);
      return plan;
    }
    explored.add(k);
    for (const a of problem.actions(node.state)) {
      const s = problem.result(node.state, a), ks = stateKey(s), g = node.g + 1;
      if (explored.has(ks) || (best.has(ks) && best.get(ks) <= g)) continue;
      best.set(ks, g);
      frontier.push({ state: s, g, f: g + problem.h(s), parent: node, action: a });
    }
  }
  return null;
}

/** The length of the relaxed plan found by Graphplan, or Infinity when even the relaxed
 * problem has no solution: the relaxation drops the delete lists and, as Section 11.3.1
 * assumes positive preconditions and goals, the negative literals of preconditions and
 * goals, so that h stays admissible and finite whenever the goal is reachable. */
function ignoreDeleteListsHeuristic(initial, goals, actions) {
  const positive = conjuncts(goals).filter((g) => g !== null && !isNegative(g));
  const solution = new GraphPlan(new PlanningProblem(initial, positive, actions.map((a) => a.relaxed()))).execute();
  return solution ? linearize(solution).length : Infinity;
}

/** Forward (progression) state-space search [Section 11.2.1], solved by A* with the ignore-delete-lists heuristic. */
export class ForwardPlan {
  constructor(planningProblem) {
    this.planningProblem = planningProblem;
    this.initial = planningProblem.initial;
    this.expandedActions = planningProblem.expandActions();
  }

  actions(state) { const s = new Set(state); return this.expandedActions.filter((a) => a.precond.every((p) => s.has(p))); }

  result(state, action) { return action.act(state, action.args); }

  goalTest(state) { return this.planningProblem.goals.every((g) => state.includes(g)); }

  /** The ignore-delete-lists heuristic of Section 11.3.1. */
  h(state) { return ignoreDeleteListsHeuristic(state, this.planningProblem.goals, this.planningProblem.actions); }

  /** The plan found by A*, as a list of ground actions. */
  search() { return astarSearch(this); }
}

/** Backward (regression) relevant-states search [Section 11.2.2]; the plan lists the actions from the goal back. */
export class BackwardPlan {
  constructor(planningProblem) {
    this.planningProblem = planningProblem;
    this.initial = planningProblem.goals;
    this.expandedActions = planningProblem.expandActions();
  }

  /** The relevant actions: they achieve a subgoal and undo none, with consistent preconditions. */
  actions(subgoal) {
    const g = new Set(subgoal);
    return this.expandedActions.filter((a) => a.effect.some((e) => g.has(e)) && !a.effect.some((e) => g.has(negate(e)))
      && !a.precond.some((p) => g.has(negate(p)) && !a.effect.includes(negate(p))));
  }

  /** Regression: g' = (g - effects(a)) + preconditions(a). */
  result(subgoal, action) {
    return [...new Set([...subgoal.filter((l) => !action.effect.includes(l)), ...action.precond])];
  }

  goalTest(subgoal) { return subgoal.every((l) => this.planningProblem.initial.includes(l)); }

  h(subgoal) { return ignoreDeleteListsHeuristic(this.planningProblem.initial, subgoal, this.planningProblem.actions); }

  search() { return astarSearch(this); }
}

// ______________________________________________________________________________
// Planning graphs and Graphplan [Section 11.3.1]

const pairKey = (a, b) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);
const isPersistence = (a) => /^P[A-Z]/.test(a);

/** A level of a planning graph: a state level, the actions it enables and their mutexes. */
export class Level {
  constructor(state) {
    this.currentState = state;
    this.currentActionLinks = new Map(); // action -> preconditions
    this.currentStateLinks = new Map(); // precondition -> actions
    this.nextActionLinks = new Map(); // action -> effects
    this.nextStateLinks = new Map(); // effect -> actions
    this.actionMutexes = new Set();
    this.stateMutexes = new Set();
  }

  /** Add the persistence actions and every ground action whose precondition holds. */
  build(actions, objects) {
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    for (const clause of this.currentState) {
      const p = `P${clause}`;
      this.currentActionLinks.set(p, [clause]);
      this.nextActionLinks.set(p, [clause]);
      push(this.currentStateLinks, clause, p);
      push(this.nextStateLinks, clause, p);
    }
    const state = new Set(this.currentState);
    for (const a of actions) {
      for (const perm of permutations(objects, a.args.length)) {
        const theta = bindParams(a.args, perm);
        if (theta === null) continue;
        const pre = a.precond.filter((p) => p !== null).map((p) => subst(p, theta));
        if (!pre.every((p) => state.has(p))) continue;
        const name = literal(a.name, a.args.map((x) => theta[x] ?? x));
        this.currentActionLinks.set(name, pre);
        for (const p of pre) push(this.currentStateLinks, p, name);
        const eff = a.effect.filter((e) => e !== null).map((e) => subst(e, theta));
        this.nextActionLinks.set(name, eff);
        for (const e of eff) push(this.nextStateLinks, e, name);
      }
    }
  }

  /** Mutex actions: competing needs, interference and inconsistent effects. */
  findMutex() {
    this.actionMutexes = new Set();
    const acts = [...this.currentActionLinks.keys()];
    for (let i = 0; i < acts.length; i++) {
      for (let j = i + 1; j < acts.length; j++) {
        const a1 = acts[i], a2 = acts[j];
        const p1 = this.currentActionLinks.get(a1), p2 = this.currentActionLinks.get(a2);
        const e1 = new Set(this.nextActionLinks.get(a1) || []), e2 = new Set(this.nextActionLinks.get(a2) || []);
        const mutex = p1.some((p) => p2.some((q) => this.stateMutexes.has(pairKey(p, q))))
          || p1.some((p) => e2.has(negate(p))) || p2.some((p) => e1.has(negate(p)))
          || [...e1].some((e) => e2.has(negate(e)));
        if (mutex) this.actionMutexes.add(pairKey(a1, a2));
      }
    }
  }

  /** Mutex literals of the next level: inconsistent support, and literals with their negations. */
  populatePropMutexes() {
    const mutexes = new Set(), lits = [...this.nextStateLinks.keys()];
    for (let i = 0; i < lits.length; i++) {
      for (let j = i + 1; j < lits.length; j++) {
        const acts1 = this.nextStateLinks.get(lits[i]), acts2 = this.nextStateLinks.get(lits[j]);
        if (acts1.every((a1) => acts2.every((a2) => this.actionMutexes.has(pairKey(a1, a2))))) {
          mutexes.add(pairKey(lits[i], lits[j]));
        }
      }
    }
    const current = new Set(this.currentState);
    for (const s of current) if (current.has(negate(s))) mutexes.add(pairKey(s, negate(s)));
    return mutexes;
  }

  /** Remove the actions whose preconditions are mutex. */
  pruneInvalidActions() {
    for (const [action, pre] of [...this.currentActionLinks]) {
      if (!pre.some((p, i) => pre.slice(i + 1).some((q) => this.stateMutexes.has(pairKey(p, q))))) continue;
      this.currentActionLinks.delete(action);
      this.nextActionLinks.delete(action);
      for (const links of [this.currentStateLinks, this.nextStateLinks]) {
        for (const [l, acts] of [...links]) {
          const rest = acts.filter((a) => a !== action);
          if (rest.length) links.set(l, rest); else links.delete(l);
        }
      }
    }
  }

  /** The next state level. */
  performActions() { return new Level([...this.nextStateLinks.keys()]); }
}

/** A planning graph [Section 11.3.1]: a sequence of levels from the initial state. */
export class Graph {
  constructor(planningProblem) {
    this.planningProblem = planningProblem;
    this.levels = [new Level(planningProblem.initial)];
    this.objects = uniqueArgs(planningProblem.initial);
  }

  /** Add a level to the graph. */
  expandGraph() {
    const last = this.levels[this.levels.length - 1];
    last.build(this.planningProblem.actions, this.objects);
    last.findMutex();
    last.pruneInvalidActions();
    const next = last.performActions();
    next.stateMutexes = last.populatePropMutexes();
    this.levels.push(next);
  }

  /** Are the goals pairwise non-mutex at the level of the given index? */
  nonMutexGoals(goals, index) {
    const level = this.levels.at(index);
    return goals.every((g, i) => goals.slice(i + 1).every((h) => !level.stateMutexes.has(pairKey(g, h))));
  }
}

/**
 * GRAPHPLAN [Figure 11.11]: expand the planning graph until the goals are
 * present and non-mutex, then extract a solution backwards with no-goods.
 */
export class GraphPlan {
  constructor(planningProblem) {
    this.graph = new Graph(planningProblem);
    this.noGoods = new Set();
  }

  /** Has the graph leveled off (same literals and mutexes in the last two levels)? */
  checkLeveloff() {
    const n = this.graph.levels.length;
    if (n < 2) return false;
    const a = this.graph.levels[n - 1], b = this.graph.levels[n - 2];
    const same = (x, y) => x.size === y.size && [...x].every((v) => y.has(v));
    return same(new Set(a.currentState), new Set(b.currentState)) && same(a.stateMutexes, b.stateMutexes);
  }

  /** The non-mutex sets of actions of a level that achieve all the goals. */
  findValidActionSets(goals, level) {
    const gs = [...goals], sets = [], seen = new Set();
    const extend = (i, chosen) => {
      if (i === gs.length) {
        const k = [...chosen].sort().join('\n');
        if (!seen.has(k)) { seen.add(k); sets.push(new Set(chosen)); }
        return;
      }
      for (const a of level.nextStateLinks.get(gs[i]) || []) {
        if ([...chosen].some((b) => level.actionMutexes.has(pairKey(a, b)))) continue;
        const added = !chosen.has(a);
        chosen.add(a);
        extend(i + 1, chosen);
        if (added) chosen.delete(a);
      }
    };
    extend(0, new Set());
    return sets;
  }

  /** The solution as a list of action sets, one per level, or null. */
  extractSolution(goals) { return this.extractSolutionRecursive(new Set(goals), this.graph.levels.length - 1); }

  extractSolutionRecursive(goals, index) {
    if (index === 0) {
      const initial = new Set(this.graph.levels[0].currentState);
      return [...goals].every((g) => initial.has(g)) ? [] : null;
    }
    const k = `${index}:${[...goals].sort().join('\n')}`;
    if (this.noGoods.has(k)) return null;
    const level = this.graph.levels[index - 1];
    for (const actionSet of this.findValidActionSets(goals, level)) {
      const newGoals = new Set([...actionSet].flatMap((a) => level.currentActionLinks.get(a) || []));
      const sub = this.extractSolutionRecursive(newGoals, index - 1);
      if (sub !== null) return [...sub, [...actionSet]];
    }
    this.noGoods.add(k);
    return null;
  }

  /** Run Graphplan: [levels of actions] or null when the graph levels off. */
  execute() {
    const goals = this.graph.planningProblem.goals;
    for (;;) {
      this.graph.expandGraph();
      const last = this.graph.levels[this.graph.levels.length - 1], state = new Set(last.currentState);
      if (goals.every((g) => state.has(g)) && this.graph.nonMutexGoals(goals, -1)) {
        const solution = this.extractSolution(goals);
        if (solution) return [solution];
      }
      if (this.checkLeveloff()) return null;
    }
  }
}

/** The actions of a Graphplan solution level by level, without the persistence actions. */
export function linearize(solution) {
  return solution[0].flatMap((level) => level.filter((a) => !isPersistence(a)));
}

/** A total order of a Graphplan solution: each level is ordered so that its actions can be executed. */
export class Linearize {
  constructor(planningProblem) { this.planningProblem = planningProblem; }

  filter(solution) {
    return solution.map((level) => level.filter((a) => !isPersistence(a))).filter((level) => level.length);
  }

  /** An executable order of the actions of a level from the state, with the resulting state. */
  orderLevel(level, state) {
    for (const perm of permutations(level, level.length)) {
      const p = new PlanningProblem([], [], this.planningProblem.actions);
      p.initial = [...state];
      try {
        for (const a of perm) p.act(a);
        return [perm, p.initial];
      } catch (e) { /* try the next order */ }
    }
    return [null, state];
  }

  execute() {
    const solution = new GraphPlan(this.planningProblem).execute();
    if (!solution) return null;
    let state = this.planningProblem.initial;
    const ordered = [];
    for (const level of this.filter(solution[0])) {
      const [order, next] = this.orderLevel(level, state);
      if (!order) return null;
      ordered.push(...order);
      state = next;
    }
    return ordered;
  }
}

// ______________________________________________________________________________
// Planning as constraint satisfaction [Section 11.2.3]

/** A small CSP solver: generalized arc consistency plus backtracking with MRV. */
function solveCSP(domains, constraints) {
  const byVar = new Map([...domains.keys()].map((v) => [v, []]));
  for (const c of constraints) for (const v of c.scope) byVar.get(v).push(c);
  const supported = (c, i, val, doms) => {
    const vals = c.scope.map((v) => doms.get(v));
    const tuple = Array(c.scope.length);
    tuple[i] = val;
    const rec = (j) => {
      if (j === c.scope.length) return c.test(...tuple);
      if (j === i) return rec(j + 1);
      return vals[j].some((x) => { tuple[j] = x; return rec(j + 1); });
    };
    return rec(0);
  };
  const propagate = (doms, queue) => {
    const inQueue = new Set(queue);
    while (queue.length) {
      const c = queue.pop();
      inQueue.delete(c);
      for (let i = 0; i < c.scope.length; i++) {
        const v = c.scope[i], d = doms.get(v), nd = d.filter((x) => supported(c, i, x, doms));
        if (nd.length === d.length) continue;
        if (!nd.length) return false;
        doms.set(v, nd);
        for (const c2 of byVar.get(v)) if (c2 !== c && !inQueue.has(c2)) { inQueue.add(c2); queue.push(c2); }
      }
    }
    return true;
  };
  const search = (doms) => {
    let pick = null;
    for (const [v, d] of doms) if (d.length > 1 && (pick === null || d.length < doms.get(pick).length)) pick = v;
    if (pick === null) return new Map([...doms].map(([v, d]) => [v, d[0]]));
    for (const val of doms.get(pick)) {
      const nd = new Map(doms);
      nd.set(pick, [val]);
      if (propagate(nd, [...byVar.get(pick)])) { const r = search(nd); if (r) return r; }
    }
    return null;
  };
  const doms = new Map(domains);
  return propagate(doms, [...constraints]) ? search(doms) : null;
}

/**
 * Planning as a CSP [Section 11.2.3]: for plan lengths 0 to solutionLength, as
 * SATPLAN does, one action variable per step and one Boolean variable per fluent
 * and step; the empty plan when the goal holds initially, null if no plan is found.
 */
export function CSPlan(planningProblem, solutionLength) {
  // plan length 0: the empty plan, if the goal already holds
  if (goalTest(planningProblem.goals, planningProblem.initial)) return [];
  const expanded = planningProblem.expandActions(), fluents = planningProblem.expandFluents();
  const positive = (l) => (isNegative(l) ? l.slice(3) : l), value = (l) => !isNegative(l);
  const valuesOf = (lits) => { const m = new Map(); for (const l of lits) if (l !== null) m.set(positive(l), value(l)); return m; };
  for (let horizon = 0; horizon < solutionLength; horizon++) {
    const domains = new Map(), constraints = [];
    const act = (k) => `action_${k}`, fv = (f, k) => `${f}_${k}`;
    for (let k = 0; k <= horizon; k++) domains.set(act(k), expanded.map(String));
    const boolVar = (f, k) => { if (!domains.has(fv(f, k))) domains.set(fv(f, k), [true, false]); return fv(f, k); };
    for (const f of fluents) for (let k = 0; k <= horizon + 1; k++) boolVar(f, k);
    const unary = (v, val) => constraints.push({ scope: [v], test: (x) => x === val });
    const init = valuesOf(planningProblem.initial);
    for (const [f, val] of init) unary(boolVar(f, 0), val);
    for (const f of fluents) if (!init.has(f)) unary(boolVar(f, 0), false);
    for (const [f, val] of valuesOf(planningProblem.goals)) unary(boolVar(f, horizon + 1), val);
    for (const a of expanded) {
      const name = String(a);
      for (let k = 0; k <= horizon; k++) {
        for (const [f, val] of valuesOf(a.precond)) {
          constraints.push({ scope: [boolVar(f, k), act(k)], test: (x, y) => (y === name ? x === val : true) });
        }
        for (const [f, val] of valuesOf(a.effect)) {
          constraints.push({ scope: [boolVar(f, k + 1), act(k)], test: (x, y) => (y === name ? x === val : true) });
        }
      }
    }
    for (const f of fluents) {
      const changers = new Set(expanded.filter((a) => a.effect.includes(f) || a.effect.includes(`Not${f}`)).map(String));
      for (let k = 0; k <= horizon; k++) {
        constraints.push({ scope: [fv(f, k), act(k), fv(f, k + 1)], test: (x1, a, x2) => (changers.has(a) ? true : x1 === x2) });
      }
    }
    const sol = solveCSP(domains, constraints);
    if (sol) return Array.from({ length: horizon + 1 }, (_, k) => sol.get(act(k)));
  }
  return null;
}

// ______________________________________________________________________________
// Planning as satisfiability [Section 11.2.3]

/**
 * A DPLL satisfiability solver with unit propagation on clauses of nonzero
 * integers (DIMACS style); returns the model as an array of booleans or null.
 */
export function dpllSatisfiable(nVars, clauses) {
  const value = new Int8Array(nVars + 1), occ = new Map(), trail = [];
  for (const c of clauses) for (const l of c) { if (!occ.has(-l)) occ.set(-l, []); occ.get(-l).push(c); }
  const litValue = (l) => (l > 0 ? value[l] : -value[-l]);
  const assign = (l) => { value[Math.abs(l)] = l > 0 ? 1 : -1; trail.push(Math.abs(l)); };
  const propagate = (queue) => {
    while (queue.length) {
      const l = queue.pop();
      for (const c of occ.get(l) || []) { // clauses where l is now false
        let unassigned = 0, last = 0, sat = false;
        for (const x of c) {
          const v = litValue(x);
          if (v === 1) { sat = true; break; }
          if (v === 0) { unassigned += 1; last = x; }
        }
        if (sat) continue;
        if (unassigned === 0) return false;
        if (unassigned === 1) { assign(last); queue.push(last); }
      }
    }
    return true;
  };
  const undo = (mark) => { while (trail.length > mark) value[trail.pop()] = 0; };
  const units = [];
  for (const c of clauses) {
    if (!c.length) return null;
    if (c.length === 1) {
      const v = litValue(c[0]);
      if (v === -1) return null;
      if (v === 0) { assign(c[0]); units.push(c[0]); }
    }
  }
  if (!propagate(units)) return null;
  let next = 1;
  const solve = () => {
    let v = next;
    while (v <= nVars && value[v] !== 0) v++;
    if (v > nVars) return true;
    for (const l of [v, -v]) {
      const mark = trail.length;
      assign(l);
      if (propagate([l]) && solve()) return true;
      undo(mark);
    }
    return false;
  };
  return solve() ? Array.from(value, (x) => x === 1) : null;
}

/**
 * SATPLAN [Figure 7.22] on an explicit transition graph: transitions maps a
 * state to a Map action -> next state; for t = 0 to tMax it returns the actions of
 * the first plan of length t (the empty plan when init is a goal), or null.
 */
export function satPlan(init, transitions, isGoal, tMax) {
  const states = [...transitions.keys()];
  for (let t = 0; t <= tMax; t++) {
    let n = 0;
    const S = new Map(), A = [], clauses = [];
    for (const s of states) for (let k = 0; k <= t; k++) S.set(`${s}@${k}`, ++n);
    // the goal is reached at step t in any of the goal states
    const goals = states.filter(isGoal);
    if (!goals.length) return null;
    clauses.push([S.get(`${init}@0`)], goals.map((g) => S.get(`${g}@${t}`)));
    for (const s of states) {
      for (const [action, s1] of transitions.get(s)) {
        for (let k = 0; k < t; k++) {
          const v = ++n;
          A.push({ v, action, k });
          clauses.push([-v, S.get(`${s}@${k}`)], [-v, S.get(`${s1}@${k + 1}`)]);
        }
      }
    }
    for (let k = 0; k <= t; k++) {
      const vs = states.map((s) => S.get(`${s}@${k}`));
      clauses.push(vs);
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) clauses.push([-vs[i], -vs[j]]);
    }
    for (let k = 0; k < t; k++) {
      const vs = A.filter((a) => a.k === k).map((a) => a.v);
      clauses.push(vs);
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) clauses.push([-vs[i], -vs[j]]);
    }
    const model = dpllSatisfiable(n, clauses);
    if (model) return A.filter((a) => model[a.v]).sort((a, b) => a.k - b.k).map((a) => a.action);
  }
  return null;
}

/** Planning as satisfiability [Section 11.2.3] over the reachable states of the problem, up to solutionLength steps. */
export function SATPlan(planningProblem, solutionLength) {
  const actions = planningProblem.expandActions(), strips = planningProblem.isStrips();
  const transitions = new Map();
  const expand = (state) => {
    const key = stateKey(state), out = new Map();
    transitions.set(key, out);
    const sorted = key ? key.split(' & ') : [];
    for (const a of actions) {
      if (!a.checkPrecond(sorted, a.args)) continue;
      const next = a.act(sorted, a.args);
      out.set(String(a), stateKey(strips ? next.filter((l) => !isNegative(l)) : next));
    }
    for (const s of out.values()) if (!transitions.has(s)) expand(s ? s.split(' & ') : []);
  };
  expand(planningProblem.initial);
  const goals = planningProblem.goals;
  return satPlan(stateKey(planningProblem.initial), transitions,
    (s) => { const lits = new Set(s.split(' & ')); return goals.every((g) => lits.has(g)); }, solutionLength);
}

// ______________________________________________________________________________
// Partial-order planning [Section 11.2.4]

/**
 * A partial-order planner: a backtracking search in the space of partial plans
 * (actions, ordering constraints, causal links and open preconditions), with
 * iterative deepening on the number of actions.
 */
export class PartialOrderPlanner {
  constructor(planningProblem) {
    this.maxPlanActions = 12;
    this.maxExpansions = 20000;
    this.planningProblem = planningProblem;
    this.causalLinks = [];
    this.start = new Action('Start', [], planningProblem.initial);
    this.finish = new Action('Finish', planningProblem.goals, []);
    this.actions = new Set([this.start, this.finish]);
    this.constraints = new Map();
    this.addPair(this.constraints, [this.start, this.finish]);
    this.agenda = new Map();
    for (const p of this.finish.precond) this.agenda.set(`${p}@${this.finish.id}`, [p, this.finish]);
    this.expandedActions = planningProblem.expandActions();
  }

  addPair(constraints, [a, b]) { constraints.set(`${a.id}>${b.id}`, [a, b]); }

  /**
   * The open precondition with the fewest achievers, as [precondition,
   * action needing it, achievers]; [null, null, null] at a dead end.
   */
  findOpenPrecondition() {
    const possible = [...this.actions, ...this.expandedActions], ways = new Map();
    const agenda = [...this.agenda.values()].sort((x, y) => (`(${x[0]}, ${x[1]})` < `(${y[0]}, ${y[1]})` ? -1 : 1));
    for (const [p] of agenda) {
      if (ways.has(p)) continue;
      const achievers = possible.filter((a) => a.effect.includes(p));
      if (!achievers.length) return [null, null, null];
      ways.set(p, achievers);
    }
    if (!ways.size) return [null, null, null];
    let chosen = null;
    for (const [p, a] of ways) {
      if (chosen === null || a.length < ways.get(chosen).length || (a.length === ways.get(chosen).length && p < chosen)) chosen = p;
    }
    return [chosen, agenda.find(([p]) => p === chosen)[1], ways.get(chosen)];
  }

  /** Does a directed graph, given as a list of [from, to] edges, have a cycle? */
  cyclic(graph) {
    const g = new Map();
    for (const [a, b] of graph) { if (!g.has(a)) g.set(a, []); g.get(a).push(b); }
    const path = new Set();
    const visit = (v) => {
      path.add(v);
      for (const w of g.get(v) || []) if (path.has(w) || visit(w)) return true;
      path.delete(v);
      return false;
    };
    return [...g.keys()].some((v) => visit(v));
  }

  /** The constraints with [a, b] added, unless it makes a cycle or puts something before Start or after Finish. */
  addConst(constraint, constraints) {
    if (constraint[0] === this.finish || constraint[1] === this.start) return constraints;
    const next = new Map(constraints);
    this.addPair(next, constraint);
    return this.cyclic(next.values()) ? constraints : next;
  }

  /** Does the effect negate the precondition? */
  isAThreat(precondition, effect) { return effect === `Not${precondition}` || `Not${effect}` === precondition; }

  /** The constraints as a Map from an action to the set of the actions after it. */
  convert(constraints) {
    const graph = new Map();
    for (const [a, b] of constraints.values()) { if (!graph.has(a)) graph.set(a, new Set()); graph.get(a).add(b); }
    return graph;
  }

  /** The levels of a topological order, the actions with no successor first. */
  *toposort(graph) {
    let g = new Map([...graph].map(([k, v]) => [k, new Set([...v].filter((x) => x !== k))]));
    for (const deps of [...g.values()]) for (const d of deps) if (!g.has(d)) g.set(d, new Set());
    for (;;) {
      const ordered = new Set([...g].filter(([, d]) => d.size === 0).map(([k]) => k));
      if (!ordered.size) break;
      yield ordered;
      g = new Map([...g].filter(([k]) => !ordered.has(k)).map(([k, d]) => [k, new Set([...d].filter((x) => !ordered.has(x)))]));
    }
    if (g.size) throw new Error('The graph is not acyclic and cannot be linearly ordered');
  }

  reachable(source, target) {
    const stack = [source], seen = new Set();
    while (stack.length) {
      const n = stack.pop();
      if (n === target) return true;
      if (seen.has(n)) continue;
      seen.add(n);
      for (const [a, b] of this.constraints.values()) if (a === n) stack.push(b);
    }
    return false;
  }

  openThreat() {
    for (const [a0, p, a1] of this.causalLinks) {
      for (const action of this.actions) {
        if (action === a0 || action === a1) continue;
        if (action.effect.some((e) => this.isAThreat(p, e)) && !(this.reachable(action, a0) || this.reachable(a1, action))) {
          return [action, [a0, p, a1]];
        }
      }
    }
    return null;
  }

  snapshot() { return [new Set(this.actions), new Map(this.constraints), [...this.causalLinks], new Map(this.agenda)]; }

  restore(s) {
    this.actions = new Set(s[0]); this.constraints = new Map(s[1]); this.causalLinks = [...s[2]]; this.agenda = new Map(s[3]);
  }

  search(budget, limit) {
    if (budget.left <= 0) return false;
    budget.left -= 1;
    const threat = this.openThreat();
    if (threat) {
      const [action, [a0, , a1]] = threat, snap = this.snapshot();
      for (const ordering of [[action, a0], [a1, action]]) { // promotion, then demotion
        const next = this.addConst(ordering, this.constraints);
        if (next.has(`${ordering[0].id}>${ordering[1].id}`)) {
          this.constraints = next;
          if (this.search(budget, limit)) return true;
        }
        this.restore(snap);
      }
      return false;
    }
    if (!this.agenda.size) return true;
    const [G, act1, possible] = this.findOpenPrecondition();
    if (G === null) return false;
    const introduced = this.actions.size - 2, snap = this.snapshot();
    const candidates = [...new Set(possible)].sort((x, y) => {
      const nx = !this.actions.has(x), ny = !this.actions.has(y);
      if (nx !== ny) return nx ? 1 : -1;
      return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
    });
    for (const act0 of candidates) {
      const isNew = !this.actions.has(act0);
      if (isNew && introduced >= limit) continue;
      this.agenda.delete(`${G}@${act1.id}`);
      this.actions.add(act0);
      this.constraints = this.addConst([this.start, act0], this.constraints);
      this.constraints = this.addConst([act0, act1], this.constraints);
      if ((act0 === act1 || this.reachable(act0, act1)) && (act0 === this.start || this.reachable(this.start, act0))) {
        if (!this.causalLinks.some(([a, p, b]) => a === act0 && p === G && b === act1)) this.causalLinks.push([act0, G, act1]);
        if (isNew) for (const p of act0.precond) this.agenda.set(`${p}@${act0.id}`, [p, act0]);
        if (this.search(budget, limit)) return true;
      }
      this.restore(snap);
    }
    return false;
  }

  /** Run the planner: [constraints, causal links] of a complete partial-order plan, or null. */
  execute() {
    const pristine = this.snapshot();
    for (let limit = 1; limit <= this.maxPlanActions; limit++) {
      this.restore(pristine);
      if (this.search({ left: this.maxExpansions }, limit)) return [[...this.constraints.values()], this.causalLinks];
    }
    return null;
  }

  /** The actions of the plan level by level from Start to Finish. */
  plan() { return [...this.toposort(this.convert(this.constraints))].reverse(); }
}

// ______________________________________________________________________________
// Hierarchical planning and scheduling [Sections 11.4 and 11.5]

/**
 * A high-level action [Section 11.4] that may be refined, with a duration and
 * the resources it consumes and uses.
 */
export class HLA extends Action {
  constructor(action, precond = null, effect = null, duration = 0, consume = {}, use = {}) {
    super(action, precond || [null], effect || [null]);
    this.duration = duration;
    this.consumes = consume;
    this.uses = use;
    this.completed = false;
  }

  /** Do the action checking resources and job order, and consume the resources. */
  doAction(jobOrder, availableResources, state, args) {
    if (!this.hasUsableResource(availableResources)) throw new Error(`Not enough usable resources to execute ${this.name}`);
    if (!this.hasConsumableResource(availableResources)) throw new Error(`Not enough consumable resources to execute ${this.name}`);
    if (!this.inorder(jobOrder)) throw new Error(`Can't execute ${this.name} - execute prerequisite actions first`);
    const next = this.act(state, args);
    for (const [r, n] of Object.entries(this.consumes)) availableResources[r] -= n;
    this.completed = true;
    return next;
  }

  hasConsumableResource(available) { return Object.entries(this.consumes).every(([r, n]) => r in available && available[r] >= n); }

  hasUsableResource(available) { return Object.entries(this.uses).every(([r, n]) => r in available && available[r] >= n); }

  /** Have the jobs before this one in its job group been completed? */
  inorder(jobOrder) {
    for (const jobs of jobOrder || []) {
      if (!jobs.includes(this)) continue;
      for (const job of jobs) { if (job === this) return true; if (!job.completed) return false; }
    }
    return true;
  }
}

/** A plan node of hierarchical search: the optimistic (action) and pessimistic (actionPes) descriptions. */
export class AngelicNode {
  constructor(state, parent = null, actionOpt = null, actionPes = null) {
    this.state = state;
    this.parent = parent;
    this.action = actionOpt;
    this.actionPes = actionPes;
  }
}

const sameState = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * A planning problem with resources and job orders [Section 11.4.1]; it
 * performs HLAs and holds the hierarchical and angelic search algorithms.
 */
export class RealWorldPlanningProblem extends PlanningProblem {
  constructor(initial, goals, actions, jobs = null, resources = {}) {
    super(initial, goals, actions);
    this.jobs = jobs;
    this.resources = resources;
  }

  /** Perform an HLA, checking its resources and job order. */
  act(action) {
    const schema = this.actions.find((a) => a.name === action.name);
    if (!schema) throw new Error(`Action '${action.name}' not found`);
    this.initial = schema.doAction(this.jobs, this.resources, this.initial, action.args);
  }

  /** The refinements of an HLA in a library {HLA, steps, precond, effect} [Figure 11.5]. */
  static refinements(hla, library) {
    const result = [];
    library.HLA.forEach((x, i) => {
      if (parseLiteral(x).op !== hla.name) return;
      result.push(library.steps[i].map((step) => {
        const k = library.HLA.indexOf(step);
        return new HLA(step, library.precond[k][0], library.effect[k][0]);
      }));
    });
    return result;
  }

  /** The state after the actions whose preconditions hold, in order. */
  static result(state, actions) {
    for (const a of actions) if (a.checkPrecond(state, a.args)) state = a.act(state, a.args);
    return state;
  }

  /** Is every action of the plan primitive (without refinements in the library)? */
  static isPrimitive(plan, library) {
    return plan.action.every((hla) => !library.HLA.some((x, i) => parseLiteral(x).op === hla.name && library.steps[i].length));
  }

  /** The first non-primitive action of the plan and its index ([null, length] if none). */
  static findHla(plan, hierarchy) {
    for (let i = 0; i < plan.action.length; i++) {
      if (!RealWorldPlanningProblem.isPrimitive(new AngelicNode(plan.state, plan.parent, [plan.action[i]]), hierarchy)) {
        return [plan.action[i], i];
      }
    }
    return [null, plan.action.length];
  }

  /**
   * HIERARCHICAL-SEARCH [Figure 11.5]: breadth-first search over refinements
   * of the first action of the problem; maxDepth bounds the plan length.
   */
  static hierarchicalSearch(problem, hierarchy, maxDepth = null) {
    const frontier = [new AngelicNode(problem.initial, null, [problem.actions[0]])];
    while (frontier.length) {
      const plan = frontier.shift();
      const [hla, index] = RealWorldPlanningProblem.findHla(plan, hierarchy);
      const prefix = plan.action.slice(0, index), suffix = plan.action.slice(index + 1);
      const outcome = new RealWorldPlanningProblem(RealWorldPlanningProblem.result(problem.initial, prefix), problem.goals,
        problem.actions);
      if (!hla) {
        if (outcome.goalTest()) return plan.action;
      } else {
        for (const sequence of RealWorldPlanningProblem.refinements(hla, hierarchy)) {
          const refined = [...prefix, ...sequence, ...suffix];
          if (maxDepth === null || refined.length <= maxDepth) frontier.push(new AngelicNode(outcome.initial, plan, refined));
        }
      }
    }
    return null;
  }

  /** The states at the end of a reachable set (a list of lists of states, one per step)
   * that satisfy the goals: Figure 11.8 intersects REACH(s, plan), the states reachable
   * after the whole plan, with the goal, not the states met along the way. */
  intersectsGoal(reachableSet) {
    return reachableSet[reachableSet.length - 1].filter((y) => this.goals.every((g) => y.includes(g)));
  }

  /** The reachable sets of the steps of a description, from reachableSet[0] [Section 11.4.3]. */
  static findReachableSet(reachableSet, description) {
    for (let i = 0; i < description.length; i++) {
      reachableSet[i + 1] = [];
      const possible = description[i] instanceof AngelicHLA ? description[i].angelicAction() : [description[i]];
      for (const action of possible) {
        for (const state of reachableSet[i]) {
          if (action.checkPrecond(state, action.args)) {
            reachableSet[i + 1].push(action.effect[0] ? action.act(state, action.args) : state);
          }
        }
      }
    }
    return reachableSet;
  }

  /** The optimistic reachable sets of a plan. */
  static reachOpt(init, plan) { return RealWorldPlanningProblem.findReachableSet([[init]], plan.action); }

  /** The pessimistic reachable sets of a plan. */
  static reachPes(init, plan) { return RealWorldPlanningProblem.findReachableSet([[init]], plan.actionPes); }

  /** False for one of the initial plans, which would regress forever. */
  static makingProgress(plan, initialPlan) { return !initialPlan.includes(plan); }

  /**
   * ANGELIC-SEARCH [Figure 11.8]: commit to a high-level plan whose
   * pessimistic reachable set meets the goal, refine those that may reach it.
   */
  static angelicSearch(problem, hierarchy, initialPlan) {
    const frontier = [...initialPlan];
    while (frontier.length) {
      const plan = frontier.shift();
      const opt = RealWorldPlanningProblem.reachOpt(problem.initial, plan);
      const pes = RealWorldPlanningProblem.reachPes(problem.initial, plan);
      if (!problem.intersectsGoal(opt).length) continue;
      if (RealWorldPlanningProblem.isPrimitive(plan, hierarchy)) return [...plan.action];
      const guaranteed = problem.intersectsGoal(pes);
      if (guaranteed.length && RealWorldPlanningProblem.makingProgress(plan, initialPlan)) {
        return RealWorldPlanningProblem.decompose(hierarchy, plan, guaranteed[0], pes);
      }
      const [hla, index] = RealWorldPlanningProblem.findHla(plan, hierarchy);
      const prefix = plan.action.slice(0, index), suffix = plan.action.slice(index + 1);
      const pesPlan = plan.actionPes ?? plan.action;
      const prefixPes = pesPlan.slice(0, index), suffixPes = pesPlan.slice(index + 1);
      const outcome = RealWorldPlanningProblem.result(problem.initial, prefix);
      for (const sequence of RealWorldPlanningProblem.refinements(hla, hierarchy)) {
        frontier.push(new AngelicNode(outcome, plan, [...prefix, ...sequence, ...suffix], [...prefixPes, ...sequence, ...suffixPes]));
      }
    }
    return null;
  }

  /** DECOMPOSE of Figure 11.8: refine the steps of a guaranteed plan backwards from the final state. */
  static decompose(hierarchy, plan, sF, reachableSet) {
    const solution = [];
    let i = reachableSet.length - 1;
    while (plan.actionPes.length) {
      const action = plan.actionPes.pop();
      if (i === 0) return solution;
      const sI = RealWorldPlanningProblem.findPreviousState(sF, reachableSet, i, action);
      const problem = new RealWorldPlanningProblem(sI, sF, plan.action);
      const found = RealWorldPlanningProblem.angelicSearch(problem, hierarchy, [new AngelicNode(sI, null, [action], [action])]);
      if (!found) return null;
      solution.unshift(...found);
      sF = sI;
      i -= 1;
    }
    return solution;
  }

  /** A state of reachableSet[i - 1] from which the action reaches sF. */
  static findPreviousState(sF, reachableSet, i, action) {
    for (const state of reachableSet[i - 1]) {
      const reach = RealWorldPlanningProblem.reachPes(state, new AngelicNode(state, null, [action], [action]))[1];
      if (reach.some((s) => sameState(s, sF))) return state;
    }
    return reachableSet[i - 1][0];
  }
}

/** The job-shop scheduling problem of Figure 11.13: assembling two cars. */
export function jobShopProblem() {
  const resources = { EngineHoists: 1, WheelStations: 2, Inspectors: 2, LugNuts: 500 };
  const addEngine1 = new HLA('AddEngine1', '~Has(C1, E1)', 'Has(C1, E1)', 30, {}, { EngineHoists: 1 });
  const addEngine2 = new HLA('AddEngine2', '~Has(C2, E2)', 'Has(C2, E2)', 60, {}, { EngineHoists: 1 });
  const addWheels1 = new HLA('AddWheels1', '~Has(C1, W1)', 'Has(C1, W1)', 30, { LugNuts: 20 }, { WheelStations: 1 });
  const addWheels2 = new HLA('AddWheels2', '~Has(C2, W2)', 'Has(C2, W2)', 15, { LugNuts: 20 }, { WheelStations: 1 });
  const inspect1 = new HLA('Inspect1', '~Inspected(C1)', 'Inspected(C1)', 10, {}, { Inspectors: 1 });
  const inspect2 = new HLA('Inspect2', '~Inspected(C2)', 'Inspected(C2)', 10, {}, { Inspectors: 1 });
  return new RealWorldPlanningProblem(
    'Car(C1) & Car(C2) & Wheels(W1) & Wheels(W2) & Engine(E2) & Engine(E2) & ~Has(C1, E1) & ~Has(C2, E2) & '
    + '~Has(C1, W1) & ~Has(C2, W2) & ~Inspected(C1) & ~Inspected(C2)',
    'Has(C1, W1) & Has(C1, E1) & Inspected(C1) & Has(C2, W2) & Has(C2, E2) & Inspected(C2)',
    [addEngine1, addEngine2, addWheels1, addWheels2, inspect1, inspect2],
    [[addEngine1, addWheels1, inspect1], [addEngine2, addWheels2, inspect2]], resources);
}

/** The go-to-SFO problem of Figure 11.4 with its refinement library; returns [problem, library]. */
export function goToSFO() {
  const actions = [
    new HLA('Go(Home, SFO)', 'At(Home) & Have(Car)', 'At(SFO) & ~At(Home)'),
    new HLA('Go(Home, SFO)', 'At(Home)', 'At(SFO) & ~At(Home)'),
    new HLA('Drive(Home, SFOLongTermParking)', 'At(Home) & Have(Car)', 'At(SFOLongTermParking) & ~At(Home)'),
    new HLA('Shuttle(SFOLongTermParking, SFO)', 'At(SFOLongTermParking)', 'At(SFO) & ~At(SFOLongTermParking)'),
    new HLA('Taxi(Home, SFO)', 'At(Home)', 'At(SFO) & ~At(Home)')];
  const library = {
    HLA: ['Go(Home, SFO)', 'Go(Home, SFO)', 'Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)',
      'Taxi(Home, SFO)'],
    steps: [['Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)'], ['Taxi(Home, SFO)'], [], [], []],
    precond: [['At(Home) & Have(Car)'], ['At(Home)'], ['At(Home) & Have(Car)'], ['At(SFOLongTermParking)'], ['At(Home)']],
    effect: [['At(SFO) & ~At(Home)'], ['At(SFO) & ~At(Home)'], ['At(SFOLongTermParking) & ~At(Home)'],
      ['At(SFO) & ~At(SFOLongTermParking)'], ['At(SFO) & ~At(Home)']],
  };
  return [new RealWorldPlanningProblem('At(Home)', 'At(SFO)', actions), library];
}

/**
 * An HLA with angelic semantics [Section 11.4.3]: an effect may be '$+X'
 * (possibly add X), '$-X' (possibly delete X) or '$$X' (possibly add or delete X).
 */
export class AngelicHLA extends HLA {
  convert(clauses) {
    if (typeof clauses === 'string') {
      clauses = clauses.replace(/~/g, 'Not').replace(/\$\+/g, 'PosYes').replace(/\$-/g, 'PosNot').replace(/\$\$/g, 'PosYesNot');
    }
    return conjuncts(clauses);
  }

  /** The plain HLAs, one per combination of the possible effects. */
  angelicAction() {
    let effects = [[]];
    for (const clause of this.effect) {
      if (clause === null) continue;
      let options;
      if (clause.startsWith('PosYesNot')) options = [clause.slice(9), `Not${clause.slice(9)}`, null];
      else if (clause.startsWith('PosYes')) options = [clause.slice(6), null];
      else if (clause.startsWith('PosNot')) options = [clause.slice(3), null];
      else options = [clause];
      effects = options.flatMap((o) => effects.map((e) => (o === null ? e : [...e, o])));
    }
    return effects.map((e) => new HLA(this.toString(), this.precond, e.length ? e : null));
  }
}
