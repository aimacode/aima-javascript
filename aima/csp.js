// Constraint satisfaction problems and their solvers (Chapter 6).

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** A seeded pseudo-random generator of numbers in [0, 1) (mulberry32), for reproducible runs. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The element of xs with the smallest key, ties broken at random. */
function argminRandomTie(xs, key, rng = Math.random) {
  let best = [], bestKey = Infinity;
  for (const x of xs) {
    const k = key(x);
    if (k < bestKey) { best = [x]; bestKey = k; } else if (k === bestKey) best.push(x);
  }
  return best[Math.floor(rng() * best.length)];
}

/** A set of tuples (arcs, or [variable, constraint] pairs) with value equality given by keyFn;
 * pop removes the most recently added element. */
export class KeyedSet {
  constructor(items = [], keyFn = (x) => JSON.stringify(x)) {
    this.keyFn = keyFn; this.items = []; this.keys = new Set();
    for (const x of items) this.add(x);
  }
  get size() { return this.keys.size; }
  has(x) { return this.keys.has(this.keyFn(x)); }
  add(x) {
    const k = this.keyFn(x);
    if (!this.keys.has(k)) { this.keys.add(k); this.items.push(x); }
    return this;
  }
  delete(x) { return this.keys.delete(this.keyFn(x)); }
  pop() {
    while (this.items.length) {
      const x = this.items.pop(), k = this.keyFn(x);
      if (this.keys.has(k)) { this.keys.delete(k); return x; }
    }
    return undefined;
  }
  *[Symbol.iterator]() {
    const seen = new Set();
    for (const x of this.items) {
      const k = this.keyFn(x);
      if (this.keys.has(k) && !seen.has(k)) { seen.add(k); yield x; }
    }
  }
}

/** A KeyedSet whose pop removes the element of largest score (computed when it is added),
 * the most recently added one on ties, like a SortedSet popped from its end. */
export class SortedKeyedSet extends KeyedSet {
  constructor(items, scoreFn, keyFn) {
    super([], keyFn);
    this.scoreFn = scoreFn; this.scores = new Map(); this.count = 0;
    for (const x of items) this.add(x);
  }
  add(x) {
    const k = this.keyFn(x);
    if (!this.keys.has(k)) { this.keys.add(k); this.scores.set(k, [this.scoreFn(x), this.count++, x]); }
    return this;
  }
  delete(x) { const k = this.keyFn(x); this.scores.delete(k); return this.keys.delete(k); }
  pop() {
    let bestK, best;
    for (const [k, e] of this.scores) {
      if (!best || e[0] > best[0] || (e[0] === best[0] && e[1] > best[1])) { best = e; bestK = k; }
    }
    if (!best) return undefined;
    this.scores.delete(bestK); this.keys.delete(bestK);
    return best[2];
  }
  *[Symbol.iterator]() { for (const e of this.scores.values()) yield e[2]; }
}

/** [Section 6.1] A finite-domain CSP: variables, domains {var: [values]}, neighbors {var: [vars]}
 * and constraints(A, a, B, b), true when neighbors A=a and B=b are compatible. An assignment is
 * an object {var: value}; curr_domains holds the values left by constraint propagation. As a
 * search problem a state is an array of [var, value] pairs. */
export class CSP {
  constructor(variables, domains, neighbors, constraints) {
    this.variables = variables || Object.keys(domains);
    this.domains = domains;
    this.neighbors = neighbors;
    this.constraintRelation = constraints;
    this.initial = [];
    this.currDomains = null;
    this.nassigns = 0;
    this.nchecks = 0;
  }

  /** Whether A=a and B=b satisfy the constraint; every call is counted in nchecks. */
  constraints(A, a, B, b) {
    this.nchecks += 1;
    return this.constraintRelation(A, a, B, b);
  }

  /** Add {var: val} to assignment, discarding the old value if any. */
  assign(v, val, assignment) {
    assignment[v] = val;
    this.nassigns += 1;
  }

  /** Remove var from assignment. */
  unassign(v, assignment) { delete assignment[v]; }

  /** The number of conflicts var=val has with the other assigned variables. */
  nconflicts(v, val, assignment) {
    let n = 0;
    for (const v2 of this.neighbors[v]) if (has(assignment, v2) && !this.constraints(v, val, v2, assignment[v2])) n++;
    return n;
  }

  /** How many values of the unassigned neighbors var=val would rule out (used by lcv). */
  countLostValues(v, val, assignment) {
    let n = 0;
    for (const nb of this.neighbors[v]) {
      if (has(assignment, nb)) continue;
      for (const dval of this.domains[nb]) if (!this.constraints(v, val, nb, dval)) n++;
    }
    return n;
  }

  /** Print the assignment. */
  display(assignment) { console.log(assignment); }

  /** The consistent assignments of the first unassigned variable (search-problem interface). */
  actions(state) {
    if (state.length === this.variables.length) return [];
    const assignment = Object.fromEntries(state);
    const v = this.variables.find((x) => !has(assignment, x));
    return [...this.domains[v]].filter((val) => this.nconflicts(v, val, assignment) === 0).map((val) => [v, val]);
  }

  /** The state after the action [var, val]. */
  result(state, action) { return [...state, action]; }

  /** All variables assigned and every constraint satisfied. */
  goalTest(state) {
    const assignment = Array.isArray(state) ? Object.fromEntries(state) : state;
    return Object.keys(assignment).length === this.variables.length &&
      this.variables.every((v) => this.nconflicts(v, assignment[v], assignment) === 0);
  }

  /** Make sure the values can be pruned (currDomains is a copy of the domains). */
  supportPruning() {
    if (this.currDomains === null) {
      this.currDomains = {};
      for (const v of this.variables) this.currDomains[v] = [...this.domains[v]];
    }
  }

  /** Start accumulating inferences from assuming var=value; return the removals. */
  suppose(v, value) {
    this.supportPruning();
    const removals = this.currDomains[v].filter((a) => a !== value).map((a) => [v, a]);
    this.currDomains[v] = [value];
    return removals;
  }

  /** Rule out var=value, recording it in removals (if not null). */
  prune(v, value, removals) {
    const d = this.currDomains[v];
    d.splice(d.indexOf(value), 1);
    if (removals) removals.push([v, value]);
  }

  /** The values of var not ruled out yet. */
  choices(v) { return (this.currDomains || this.domains)[v]; }

  /** The partial assignment of the variables whose domain is reduced to one value. */
  inferAssignment() {
    this.supportPruning();
    const a = {};
    for (const v of this.variables) if (this.currDomains[v].length === 1) a[v] = this.currDomains[v][0];
    return a;
  }

  /** Undo a supposition and the inferences made from it. */
  restore(removals) { for (const [B, b] of removals) this.currDomains[B].push(b); }

  /** The variables in conflict in the complete assignment current. */
  conflictedVars(current) { return this.variables.filter((v) => this.nconflicts(v, current[v], current) > 0); }
}

// ______________________________________________________________________________
// Constraint propagation with AC-3, AC-3b and AC-4

const allArcs = (csp) => {
  const q = new KeyedSet();
  for (const Xi of csp.variables) for (const Xk of csp.neighbors[Xi]) q.add([Xi, Xk]);
  return q;
};

/** The arc queue unchanged: no ordering heuristic. */
export function noArcHeuristic(csp, queue) { return queue; }

/** The dom/j heuristic: the arc whose second variable has the smallest domain is popped first. */
export function domJUp(csp, queue) {
  return new SortedKeyedSet(queue, (arc) => -csp.currDomains[arc[1]].length);
}

/** A variable with an empty domain makes the CSP inconsistent before any arc is revised. */
const hasEmptyDomain = (csp) => csp.variables.some((v) => !csp.currDomains[v].length);

/** [Figure 6.3] Make the CSP arc consistent; return [consistent, checks]. */
export function AC3(csp, queue = null, removals = null, arcHeuristic = domJUp) {
  queue = queue === null ? allArcs(csp) : (queue instanceof KeyedSet ? queue : new KeyedSet(queue));
  csp.supportPruning();
  if (hasEmptyDomain(csp)) return [false, 0];
  queue = arcHeuristic(csp, queue);
  let checks = 0, revised;
  while (queue.size) {
    const [Xi, Xj] = queue.pop();
    [revised, checks] = revise(csp, Xi, Xj, removals, checks);
    if (revised) {
      if (!csp.currDomains[Xi].length) return [false, checks];
      for (const Xk of csp.neighbors[Xi]) if (Xk !== Xj) queue.add([Xk, Xi]);
    }
  }
  return [true, checks];
}

/** [Figure 6.3] Remove the values of Xi with no support in Xj; return [revised, checks]. */
export function revise(csp, Xi, Xj, removals, checks = 0) {
  let revised = false;
  for (const x of [...csp.currDomains[Xi]]) {
    let conflict = true;
    for (const y of csp.currDomains[Xj]) {
      checks++;
      if (csp.constraints(Xi, x, Xj, y)) { conflict = false; break; }
    }
    if (conflict) { csp.prune(Xi, x, removals); revised = true; }
  }
  return [revised, checks];
}

/** AC-3b: AC-3 with double-support checks, which revises an arc and its reverse together;
 * return [consistent, checks]. */
export function AC3b(csp, queue = null, removals = null, arcHeuristic = domJUp) {
  queue = queue === null ? allArcs(csp) : (queue instanceof KeyedSet ? queue : new KeyedSet(queue));
  csp.supportPruning();
  if (hasEmptyDomain(csp)) return [false, 0];
  queue = arcHeuristic(csp, queue);
  let checks = 0;
  while (queue.size) {
    const [Xi, Xj] = queue.pop();
    // Sip: values of Xi supported by Xj; Sjp: values of Xj supported by Xi; Sju: not known yet
    let Sip, Sjp, Sju;
    [Sip, Sjp, Sju, checks] = partition(csp, Xi, Xj, checks);
    if (!Sip.size) return [false, checks];
    let revised = false;
    for (const x of csp.currDomains[Xi].filter((v) => !Sip.has(v))) { csp.prune(Xi, x, removals); revised = true; }
    if (revised) for (const Xk of csp.neighbors[Xi]) if (Xk !== Xj) queue.add([Xk, Xi]);
    if (queue.has([Xj, Xi])) {
      queue.delete([Xj, Xi]);
      // the values of Xj supported by Xi are Sjp plus those of Sju with a support in Sip
      for (const vj of Sju) {
        for (const vi of Sip) {
          checks++;
          if (csp.constraints(Xj, vj, Xi, vi)) { Sjp.add(vj); break; }
        }
      }
      revised = false;
      for (const x of csp.currDomains[Xj].filter((v) => !Sjp.has(v))) { csp.prune(Xj, x, removals); revised = true; }
      if (revised) for (const Xk of csp.neighbors[Xj]) if (Xk !== Xi) queue.add([Xk, Xj]);
    }
  }
  return [true, checks];
}

/** The double-support partition of AC-3b: [Sip, Sjp, Sju, checks]. */
export function partition(csp, Xi, Xj, checks = 0) {
  const Sip = new Set(), Sjp = new Set(), Sju = new Set(csp.currDomains[Xj]);
  for (const vi of csp.currDomains[Xi]) {
    let conflict = true;
    // a support among the values not yet known to be supported is a double-support check
    for (const vj of [...Sju].filter((v) => !Sjp.has(v))) {
      checks++;
      if (csp.constraints(Xi, vi, Xj, vj)) { conflict = false; Sip.add(vi); Sjp.add(vj); break; }
    }
    if (conflict) {
      for (const vj of Sjp) {
        checks++;
        if (csp.constraints(Xi, vi, Xj, vj)) { Sip.add(vi); break; }
      }
    }
  }
  return [Sip, Sjp, new Set([...Sju].filter((v) => !Sjp.has(v))), checks];
}

/** AC-4: arc consistency with support counters, so that removing a value only revisits the
 * values it supported; return [consistent, checks]. */
export function AC4(csp, queue = null, removals = null, arcHeuristic = domJUp) {
  queue = queue === null ? allArcs(csp) : (queue instanceof KeyedSet ? queue : new KeyedSet(queue));
  csp.supportPruning();
  if (hasEmptyDomain(csp)) return [false, 0];
  queue = arcHeuristic(csp, queue);
  const key = JSON.stringify;
  const counter = new Map(), supported = new Map(), unsupported = [];
  let checks = 0;
  while (queue.size) {
    const [Xi, Xj] = queue.pop();
    let revised = false;
    for (const x of [...csp.currDomains[Xi]]) {
      const kx = key([Xi, x, Xj]);
      for (const y of csp.currDomains[Xj]) {
        if (csp.constraints(Xi, x, Xj, y)) {
          counter.set(kx, (counter.get(kx) || 0) + 1);
          const ky = key([Xj, y]);
          if (!supported.has(ky)) supported.set(ky, new Map());
          supported.get(ky).set(key([Xi, x]), [Xi, x]);
        }
        checks++;
      }
      if (!counter.get(kx)) { csp.prune(Xi, x, removals); revised = true; unsupported.push([Xi, x]); }
    }
    if (revised && !csp.currDomains[Xi].length) return [false, checks];
  }
  while (unsupported.length) {
    const [Xj, y] = unsupported.pop();
    for (const [Xi, x] of (supported.get(key([Xj, y])) || new Map()).values()) {
      if (csp.currDomains[Xi].includes(x)) {
        const kx = key([Xi, x, Xj]);
        counter.set(kx, counter.get(kx) - 1);
        if (counter.get(kx) === 0) {
          csp.prune(Xi, x, removals);
          unsupported.push([Xi, x]);
          if (!csp.currDomains[Xi].length) return [false, checks];
        }
      }
    }
  }
  return [true, checks];
}

// ______________________________________________________________________________
// Backtracking search: variable ordering, value ordering and inference

/** The default variable order: the first unassigned variable. */
export function firstUnassignedVariable(assignment, csp) {
  return csp.variables.find((v) => !has(assignment, v));
}

/** [Section 6.3.1] Minimum-remaining-values heuristic (ties broken at random). */
export function mrv(assignment, csp, rng = Math.random) {
  return argminRandomTie(csp.variables.filter((v) => !has(assignment, v)),
    (v) => numLegalValues(csp, v, assignment), rng);
}

/** [Section 6.3.1] Degree heuristic: the unassigned variable with the most unassigned neighbors
 * (ties broken at random). */
export function degree(assignment, csp, rng = Math.random) {
  return argminRandomTie(csp.variables.filter((v) => !has(assignment, v)),
    (v) => -numUnassignedNeighbors(csp, v, assignment), rng);
}

/** [Section 6.3.1] Minimum-remaining-values with the degree heuristic as tie-breaker. */
export function mrvDegree(assignment, csp, rng = Math.random) {
  const legal = new Map(csp.variables.filter((v) => !has(assignment, v))
    .map((v) => [v, numLegalValues(csp, v, assignment)]));
  const fewest = Math.min(...legal.values());
  return argminRandomTie([...legal.keys()].filter((v) => legal.get(v) === fewest),
    (v) => -numUnassignedNeighbors(csp, v, assignment), rng);
}

/** How many neighbors of var are still unassigned. */
export function numUnassignedNeighbors(csp, v, assignment) {
  return csp.neighbors[v].filter((B) => !has(assignment, B)).length;
}

/** How many values are still legal for var: not pruned, and consistent with the assignment (without
 * inference the search prunes nothing, so the domain alone would count values already ruled out). */
export function numLegalValues(csp, v, assignment) {
  return [...csp.choices(v)].filter((val) => csp.nconflicts(v, val, assignment) === 0).length;
}

/** The default value order: the values left in the domain. */
export function unorderedDomainValues(v, assignment, csp) { return csp.choices(v); }

/** [Section 6.3.1] Least-constraining-value heuristic. */
export function lcv(v, assignment, csp) {
  return [...csp.choices(v)].map((val) => [csp.countLostValues(v, val, assignment), val])
    .sort((a, b) => a[0] - b[0]).map((p) => p[1]);
}

/** The default inference: none. */
export function noInference(csp, v, value, assignment, removals) { return true; }

/** [Section 6.3.2] Forward checking: prune the values of the neighbors inconsistent with var=value. */
export function forwardChecking(csp, v, value, assignment, removals) {
  csp.supportPruning();
  for (const B of csp.neighbors[v]) {
    if (has(assignment, B)) continue;
    for (const b of [...csp.currDomains[B]]) if (!csp.constraints(v, value, B, b)) csp.prune(B, b, removals);
    if (!csp.currDomains[B].length) return false;
  }
  return true;
}

/** [Section 6.3.2] Maintaining arc consistency: propagate var=value from the arcs into var. */
export function mac(csp, v, value, assignment, removals, constraintPropagation = AC3b) {
  return constraintPropagation(csp, new KeyedSet(csp.neighbors[v].map((X) => [X, v])), removals)[0];
}

/** [Figure 6.5] Backtracking search; return a solution or null. */
export function backtrackingSearch(csp, selectUnassignedVariable = firstUnassignedVariable,
  orderDomainValues = unorderedDomainValues, inference = noInference) {
  const backtrack = (assignment) => {
    if (Object.keys(assignment).length === csp.variables.length) return assignment;
    const v = selectUnassignedVariable(assignment, csp);
    for (const value of [...orderDomainValues(v, assignment, csp)]) {
      if (csp.nconflicts(v, value, assignment) === 0) {
        csp.assign(v, value, assignment);
        const removals = csp.suppose(v, value);
        if (inference(csp, v, value, assignment, removals)) {
          const result = backtrack(assignment);
          if (result !== null) return result;
        }
        csp.restore(removals);
      }
    }
    csp.unassign(v, assignment);
    return null;
  };
  return backtrack({});
}

// ______________________________________________________________________________
// Min-conflicts local search

/** [Figure 6.8] Min-conflicts hill climbing; return a solution or null after maxSteps. */
export function minConflicts(csp, maxSteps = 100000, rng = Math.random) {
  const current = {};
  csp.current = current;
  for (const v of csp.variables) csp.assign(v, minConflictsValue(csp, v, current, rng), current);
  for (let i = 0; i < maxSteps; i++) {
    const conflicted = csp.conflictedVars(current);
    if (!conflicted.length) return current;
    const v = conflicted[Math.floor(rng() * conflicted.length)];
    csp.assign(v, minConflictsValue(csp, v, current, rng), current);
  }
  return null;
}

/** The value of var with the fewest conflicts, ties broken at random. */
export function minConflictsValue(csp, v, current, rng = Math.random) {
  return argminRandomTie(csp.domains[v], (val) => csp.nconflicts(v, val, current), rng);
}

// ______________________________________________________________________________
// Tree-structured CSPs

/** [Figure 6.10] Solve a tree-structured CSP in linear time: order the variables from the root,
 * make each arc parent -> child consistent from the leaves up, then assign from the root down. */
export function treeCspSolver(csp) {
  const root = csp.variables[0];
  const [X, parent] = topologicalSort(csp, root);
  csp.supportPruning();
  for (const Xj of X.slice(1).reverse()) {
    if (!makeArcConsistent(parent[Xj], Xj, csp).length) return null;
  }
  if (!csp.currDomains[root].length) return null;
  const assignment = { [root]: csp.currDomains[root][0] };
  for (const Xi of X.slice(1)) {
    assignment[Xi] = assignValue(parent[Xi], Xi, csp, assignment);
    if (assignment[Xi] === null) return null;
  }
  return assignment;
}

/** The variables of the tree in depth-first order from root, and the parent of each. */
export function topologicalSort(csp, root) {
  const visited = new Set(), stack = [], parents = {};
  const build = (node, parent) => {
    visited.add(node);
    for (const n of csp.neighbors[node]) if (!visited.has(n)) build(n, node);
    parents[node] = parent;
    stack.unshift(node);
  };
  build(root, null);
  return [stack, parents];
}

/** Remove the values of the parent Xj with no support among the values left to the child Xk;
 * return the values left to Xj. */
export function makeArcConsistent(Xj, Xk, csp) {
  for (const val1 of [...csp.currDomains[Xj]]) {
    if (!csp.currDomains[Xk].some((val2) => csp.constraints(Xj, val1, Xk, val2))) csp.prune(Xj, val1, null);
  }
  return csp.currDomains[Xj];
}

/** The first value of Xk consistent with the value of its parent Xj, or null. */
export function assignValue(Xj, Xk, csp, assignment) {
  const val = csp.currDomains[Xk].find((v) => csp.constraints(Xj, assignment[Xj], Xk, v));
  return val === undefined ? null : val;
}

// ______________________________________________________________________________
// Map coloring

/** A dict that maps every key to the same value (the domains of a CSP whose variables share one). */
export function UniversalDict(value) {
  return new Proxy({}, { get: (target, key) => (key === Symbol.toPrimitive ? undefined : value) });
}

/** The constraint that two neighbors take different values. */
export function differentValuesConstraint(A, a, B, b) { return a !== b; }

/** [Figure 6.1] The CSP of coloring a map with colors so that neighboring regions differ;
 * neighbors is {region: [regions]} or a string such as 'X: Y Z; Y: Z'. */
export function MapColoringCSP(colors, neighbors) {
  if (typeof neighbors === 'string') neighbors = parseNeighbors(neighbors);
  return new CSP(Object.keys(neighbors), UniversalDict(colors), neighbors, differentValuesConstraint);
}

/** Read a string like 'X: Y Z; Y: Z' into {X: [Y, Z], Y: [X, Z], Z: [X, Y]}. */
export function parseNeighbors(neighbors) {
  const dic = {};
  for (const spec of neighbors.split(';')) {
    const [A0, rest = ''] = spec.split(':');
    const A = A0.trim();
    if (!A) continue;
    dic[A] = dic[A] || [];
    for (const B of rest.split(/\s+/).filter(Boolean)) {
      dic[A].push(B);
      (dic[B] = dic[B] || []).push(A);
    }
  }
  return dic;
}

/** The map of Australia of Figure 6.1, with three colors. */
export const australiaCsp = () => MapColoringCSP([...'RGB'], 'SA: WA NT Q NSW V; NT: WA Q; NSW: Q V; T: ');

/** The map of the USA, with four colors. */
export const usaCsp = () => MapColoringCSP([...'RGBY'],
  `WA: OR ID; OR: ID NV CA; CA: NV AZ; NV: ID UT AZ; ID: MT WY UT;
  UT: WY CO AZ; MT: ND SD WY; WY: SD NE CO; CO: NE KA OK NM; NM: OK TX AZ;
  ND: MN SD; SD: MN IA NE; NE: IA MO KA; KA: MO OK; OK: MO AR TX;
  TX: AR LA; MN: WI IA; IA: WI IL MO; MO: IL KY TN AR; AR: MS TN LA;
  LA: MS; WI: MI IL; IL: IN KY; IN: OH KY; MS: TN AL; AL: TN GA FL;
  MI: OH IN; OH: PA WV KY; KY: WV VA TN; TN: VA NC GA; GA: NC SC FL;
  PA: NY NJ DE MD WV; WV: MD VA; VA: MD DC NC; NC: SC; NY: VT MA CT NJ;
  NJ: DE; DE: MD; MD: DC; VT: NH MA; MA: NH RI CT; CT: RI; ME: NH;
  HI: ; AK: `);

// ______________________________________________________________________________
// n-queens

/** The constraint of n-queens: different rows and diagonals (or the same variable). */
export function queenConstraint(A, a, B, b) {
  return A === B || (a !== b && A + a !== B + b && A - a !== B - b);
}

/** [Section 6.4] n-queens as a CSP, one queen per column, which counts the queens in each row
 * and diagonal so that nconflicts takes O(1) (suited to minConflicts on large n). */
export class NQueensCSP extends CSP {
  constructor(n) {
    const range = [...Array(n).keys()];
    super(range, UniversalDict(range), UniversalDict(range), queenConstraint);
    this.rows = new Array(n).fill(0);
    this.ups = new Array(2 * n - 1).fill(0);
    this.downs = new Array(2 * n - 1).fill(0);
  }

  /** The queens attacking (var, val), from the counts. */
  nconflicts(v, val, assignment) {
    const n = this.variables.length;
    let c = this.rows[val] + this.downs[v + val] + this.ups[v - val + n - 1];
    if (has(assignment, v) && assignment[v] === val) c -= 3;
    return c;
  }

  /** Assign var and update the counts. */
  assign(v, val, assignment) {
    const old = has(assignment, v) ? assignment[v] : null;
    if (val !== old) {
      if (old !== null) this.recordConflict(assignment, v, old, -1);
      this.recordConflict(assignment, v, val, +1);
      super.assign(v, val, assignment);
    }
  }

  /** Unassign var and update the counts. */
  unassign(v, assignment) {
    if (has(assignment, v)) this.recordConflict(assignment, v, assignment[v], -1);
    super.unassign(v, assignment);
  }

  /** Add delta to the counts of the row and diagonals of (var, val). */
  recordConflict(assignment, v, val, delta) {
    const n = this.variables.length;
    this.rows[val] += delta;
    this.downs[v + val] += delta;
    this.ups[v - val + n - 1] += delta;
  }
}

// ______________________________________________________________________________
// Sudoku

export const easy1 = '..3.2.6..9..3.5..1..18.64....81.29..7.......8..67.82....26.95..8..2.3..9..5.1.3..';
export const harder1 = '4173698.5.3..........7......2.....6.....8.4......1.......6.3.7.5..2.....1.4......';

/** [Section 6.2.6] A Sudoku: 81 cells numbered row by row, each with the digits '1'-'9', all
 * different in each row, column and 3x3 box; the grid string has a digit or '.' (or '0') per cell. */
export class Sudoku extends CSP {
  constructor(grid) {
    const squares = grid.match(/\d|\./g) || [];
    if (squares.length !== 81) throw new Error('Not a Sudoku grid');
    const cells = [...Array(81).keys()];
    const units = [];
    for (let i = 0; i < 9; i++) {
      units.push(cells.filter((c) => Math.floor(c / 9) === i));
      units.push(cells.filter((c) => c % 9 === i));
      units.push(cells.filter((c) => Math.floor(c / 27) * 3 + Math.floor((c % 9) / 3) === i));
    }
    const neighbors = {};
    for (const c of cells) {
      const ns = new Set();
      for (const u of units) if (u.includes(c)) for (const d of u) if (d !== c) ns.add(d);
      neighbors[c] = [...ns];
    }
    const domains = {};
    cells.forEach((c) => { domains[c] = '123456789'.includes(squares[c]) ? [squares[c]] : [...'123456789']; });
    super(cells, domains, neighbors, differentValuesConstraint);
  }

  /** Print the grid of the assignment. */
  display(assignment) {
    for (let r = 0; r < 9; r++) {
      if (r && r % 3 === 0) console.log('------+-------+------');
      const row = [];
      for (let c = 0; c < 9; c++) row.push((c && c % 3 === 0 ? '| ' : '') + (assignment[r * 9 + c] ?? '.'));
      console.log(row.join(' '));
    }
  }
}

// ______________________________________________________________________________
// The zebra puzzle

/** [Exercise 6.7] The zebra puzzle as a CSP: each variable is the house (1-5) of an attribute. */
export function Zebra() {
  const Colors = 'Red Yellow Blue Green Ivory'.split(' ');
  const Pets = 'Dog Fox Snails Horse Zebra'.split(' ');
  const Drinks = 'OJ Tea Coffee Milk Water'.split(' ');
  const Countries = 'Englishman Spaniard Norwegian Ukrainian Japanese'.split(' ');
  const Smokes = 'Kools Chesterfields Winston LuckyStrike Parliaments'.split(' ');
  const types = [Colors, Pets, Drinks, Countries, Smokes];
  const variables = types.flat();
  const domains = {};
  for (const v of variables) domains[v] = [1, 2, 3, 4, 5];
  domains.Norwegian = [1];
  domains.Milk = [3];
  const neighbors = parseNeighbors(`Englishman: Red; Spaniard: Dog; Kools: Yellow; Chesterfields: Fox;
    Norwegian: Blue; Winston: Snails; LuckyStrike: OJ; Ukrainian: Tea; Japanese: Parliaments;
    Kools: Horse; Coffee: Green; Green: Ivory`);
  for (const type of types) {
    for (const A of type) {
      for (const B of type) {
        if (A === B) continue;
        neighbors[A] = neighbors[A] || [];
        neighbors[B] = neighbors[B] || [];
        if (!neighbors[A].includes(B)) neighbors[A].push(B);
        if (!neighbors[B].includes(A)) neighbors[B].push(A);
      }
    }
  }
  const sameType = (A, B) => types.some((t) => t.includes(A) && t.includes(B));
  const zebraConstraint = (A, a, B, b, recurse = 0) => {
    const same = a === b, nextTo = Math.abs(a - b) === 1;
    const rules = {
      'Englishman Red': same, 'Spaniard Dog': same, 'Chesterfields Fox': nextTo,
      'Norwegian Blue': nextTo, 'Kools Yellow': same, 'Winston Snails': same, 'LuckyStrike OJ': same,
      'Ukrainian Tea': same, 'Japanese Parliaments': same, 'Kools Horse': nextTo, 'Coffee Green': same,
      'Green Ivory': a - 1 === b,
    };
    const r = rules[`${A} ${B}`];
    if (r !== undefined) return r;
    if (recurse === 0) return zebraConstraint(B, b, A, a, 1);
    if (sameType(A, B)) return !same;
    throw new Error('error');
  };
  return new CSP(variables, domains, neighbors, zebraConstraint);
}

// ______________________________________________________________________________
// n-ary CSPs, generalized arc consistency and domain splitting

let constraintIds = 0;

/** A constraint of an n-ary CSP: the condition applied to the values of the variables of scope. */
export class Constraint {
  constructor(scope, condition) {
    this.scope = [...scope];
    this.condition = condition;
    this.id = constraintIds++;
  }
  toString() { return `${this.condition.name || 'constraint'}(${this.scope.join(', ')})`; }
  /** Whether the constraint holds in assignment (which assigns every variable of the scope). */
  holds(assignment) { return this.condition(...this.scope.map((v) => assignment[v])); }
}

/** [Section 6.1.3] An n-ary CSP: domains {var: Set of values} and a list of Constraint;
 * varToConst maps each variable to the constraints on it. */
export class NaryCSP {
  constructor(domains, constraints) {
    this.domains = {};
    for (const v of Object.keys(domains)) this.domains[v] = new Set(domains[v]);
    this.variables = new Set(Object.keys(domains));
    this.constraints = constraints;
    this.varToConst = {};
    for (const v of this.variables) this.varToConst[v] = new Set();
    for (const con of constraints) for (const v of con.scope) this.varToConst[v].add(con);
  }
  /** Print the assignment. */
  display(assignment = {}) { console.log(assignment); }
  /** Whether every constraint whose variables are all assigned holds. */
  consistent(assignment) {
    return this.constraints.every((con) => !con.scope.every((v) => has(assignment, v)) || con.holds(assignment));
  }
}

/** True when all values differ. */
export function allDiffConstraint(...values) { return values.length === new Set(values).size; }

/** A condition true when the letters spell one of words. */
export function isWordConstraint(words) {
  const set = new Set(words);
  return function isWord(...letters) { return set.has(letters.join('')); };
}

/** A condition true when the two words meet at their positions p1 and p2. */
export function meetAtConstraint(p1, p2) {
  const meets = (w1, w2) => w1[p1] === w2[p2];
  Object.defineProperty(meets, 'name', { value: `meet_at(${p1},${p2})` });
  return meets;
}

/** True when x and y are adjacent numbers. */
export function adjacentConstraint(x, y) { return Math.abs(x - y) === 1; }

/** A condition true when the values sum to n. */
export function sumConstraint(n) {
  const sumv = (...values) => values.reduce((s, v) => s + v, 0) === n;
  Object.defineProperty(sumv, 'name', { value: `${n}==sum` });
  return sumv;
}

/** A condition true when its argument equals val. */
export function isConstraint(val) {
  const isv = (x) => x === val;
  Object.defineProperty(isv, 'name', { value: `${val}==` });
  return isv;
}

/** A condition true when its argument differs from val. */
export function neConstraint(val) {
  const nev = (x) => x !== val;
  Object.defineProperty(nev, 'name', { value: `${val}!=` });
  return nev;
}

const pairKey = ([v, con]) => `${v}\u0000${con.id}`;

/** The to-do set of generalized arc consistency unchanged: no ordering heuristic. */
export function noHeuristic(toDo) { return toDo; }

/** The [variable, constraint] pair whose constraint has the smallest scope is popped first. */
export function satUp(toDo) { return new SortedKeyedSet(toDo, ([, con]) => 1 / con.scope.length, pairKey); }

/** [Section 6.2.5] Solve an n-ary CSP with generalized arc consistency and domain splitting. */
export class ACSolver {
  constructor(csp) { this.csp = csp; }

  /** Generalized arc consistency from origDomains, starting from the [var, constraint] pairs of
   * toDo; return [consistent, reduced domains, checks]. */
  GAC(origDomains = null, toDo = null, arcHeuristic = satUp) {
    origDomains = origDomains || this.csp.domains;
    if (toDo === null) {
      toDo = new KeyedSet([], pairKey);
      for (const con of this.csp.constraints) for (const v of con.scope) toDo.add([v, con]);
    } else toDo = new KeyedSet(toDo, pairKey);
    const domains = { ...origDomains };
    toDo = arcHeuristic(toDo);
    let checks = 0;
    while (toDo.size) {
      const [v, con] = toDo.pop();
      const others = con.scope.filter((ov) => ov !== v);
      const newDomain = new Set();
      if (others.length === 0) {
        for (const val of domains[v]) { checks++; if (con.holds({ [v]: val })) newDomain.add(val); }
      } else if (others.length === 1) {
        const other = others[0];
        for (const val of domains[v]) {
          for (const ov of domains[other]) {
            checks++;
            if (con.holds({ [v]: val, [other]: ov })) { newDomain.add(val); break; }
          }
        }
      } else {
        for (const val of domains[v]) {
          let holds;
          [holds, checks] = this.anyHolds(domains, con, { [v]: val }, others, 0, checks);
          if (holds) newDomain.add(val);
        }
      }
      if (newDomain.size !== domains[v].size) {
        domains[v] = newDomain;
        if (!newDomain.size) return [false, domains, checks];
        for (const p of this.newToDo(v, con)) toDo.add(p);
      }
    }
    return [true, domains, checks];
  }

  /** The [var', constraint'] pairs to revisit after the domain of var changed through const. */
  newToDo(v, con) {
    const out = [];
    for (const nconst of this.csp.varToConst[v]) {
      if (nconst === con) continue;
      for (const nvar of nconst.scope) if (nvar !== v) out.push([nvar, nconst]);
    }
    return out;
  }

  /** Whether con holds for some extension of env to otherVars[ind:]; return [holds, checks]. */
  anyHolds(domains, con, env, otherVars, ind = 0, checks = 0) {
    if (ind === otherVars.length) return [con.holds(env), checks + 1];
    const v = otherVars[ind];
    for (const val of domains[v]) {
      env[v] = val;
      let holds;
      [holds, checks] = this.anyHolds(domains, con, env, otherVars, ind + 1, checks);
      if (holds) return [true, checks];
    }
    return [false, checks];
  }

  /** A solution found by GAC and splitting the domains in two, or false. */
  domainSplitting(domains = null, toDo = null, arcHeuristic = satUp) {
    domains = domains || this.csp.domains;
    const [consistent, nd] = this.GAC(domains, toDo, arcHeuristic);
    if (!consistent) return false;
    const vars = Object.keys(domains);
    if (vars.every((v) => nd[v].size === 1)) return Object.fromEntries(vars.map((v) => [v, first(nd[v])]));
    const v = [...this.csp.variables].find((x) => nd[x].size > 1);
    const [dom1, dom2] = partitionDomain(nd[v]);
    const todo = this.newToDo(v, null);
    return this.domainSplitting({ ...nd, [v]: dom1 }, todo, arcHeuristic) ||
      this.domainSplitting({ ...nd, [v]: dom2 }, todo, arcHeuristic);
  }
}

const first = (set) => set.values().next().value;

/** Split a domain (a Set) in two halves. */
export function partitionDomain(dom) {
  const values = [...dom], split = Math.floor(values.length / 2);
  return [new Set(values.slice(0, split)), new Set(values.slice(split))];
}

/** [Section 6.2.5] Arc consistency and domain splitting as a search problem whose states are
 * arc-consistent domains; a goal leaves one value per variable. */
export class ACSearchSolver {
  constructor(csp, arcHeuristic = satUp) {
    this.cons = new ACSolver(csp);
    const [consistent, domains] = this.cons.GAC(null, null, arcHeuristic);
    if (!consistent) throw new Error('CSP is inconsistent');
    this.heuristic = arcHeuristic;
    this.initial = domains;
  }
  /** Every domain has one value. */
  goalTest(state) { return Object.keys(state).every((v) => state[v].size === 1); }
  /** The arc-consistent halves of a split of the first domain with more than one value. */
  actions(state) {
    const v = Object.keys(state).find((x) => state[x].size > 1);
    const neighs = [];
    if (v !== undefined) {
      const toDo = this.cons.newToDo(v, null);
      for (const dom of partitionDomain(state[v])) {
        const [consistent, doms] = this.cons.GAC({ ...state, [v]: dom }, toDo, this.heuristic);
        if (consistent) neighs.push(doms);
      }
    }
    return neighs;
  }
  /** The successor is the action itself. */
  result(state, action) { return action; }
}

/** Solve an n-ary CSP with GAC and domain splitting (null if it has no solution). */
export function acSolver(csp, arcHeuristic = satUp) {
  return new ACSolver(csp).domainSplitting(null, null, arcHeuristic) || null;
}

/** Depth-first tree search (a private copy of the one of search.js). */
function depthFirstTreeSearch(problem) {
  const frontier = [problem.initial];
  while (frontier.length) {
    const state = frontier.pop();
    if (problem.goalTest(state)) return state;
    for (const a of problem.actions(state)) frontier.push(problem.result(state, a));
  }
  return null;
}

/** Solve an n-ary CSP by depth-first search over ACSearchSolver (null if it has no solution). */
export function acSearchSolver(csp, arcHeuristic = satUp) {
  let solution;
  try { solution = depthFirstTreeSearch(new ACSearchSolver(csp, arcHeuristic)); } catch (e) { return null; }
  return solution && Object.fromEntries(Object.keys(solution).map((v) => [v, first(solution[v])]));
}

// ______________________________________________________________________________
// Crossword

/** A small crossword as an n-ary CSP whose variables are the words. */
export const cspCrossword = () => new NaryCSP({
  one_across: ['ant', 'big', 'bus', 'car', 'has'],
  one_down: ['book', 'buys', 'hold', 'lane', 'year'],
  two_down: ['ginger', 'search', 'symbol', 'syntax'],
  three_across: ['book', 'buys', 'hold', 'land', 'year'],
  four_across: ['ant', 'big', 'bus', 'car', 'has'],
}, [
  new Constraint(['one_across', 'one_down'], meetAtConstraint(0, 0)),
  new Constraint(['one_across', 'two_down'], meetAtConstraint(2, 0)),
  new Constraint(['three_across', 'two_down'], meetAtConstraint(2, 2)),
  new Constraint(['three_across', 'one_down'], meetAtConstraint(0, 2)),
  new Constraint(['four_across', 'two_down'], meetAtConstraint(0, 4)),
]);

export const crossword1 = [
  ['_', '_', '_', '*', '*'],
  ['_', '*', '_', '*', '*'],
  ['_', '_', '_', '_', '*'],
  ['_', '*', '_', '*', '*'],
  ['*', '*', '_', '_', '_'],
  ['*', '*', '_', '*', '*']];

export const words1 = ['ant', 'big', 'bus', 'car', 'has', 'book', 'buys', 'hold',
  'lane', 'year', 'ginger', 'search', 'symbol', 'syntax'];

/** A crossword as an n-ary CSP: '_' is a cell (a variable with the letters as domain), '*' a
 * blocked cell, and every run of two or more cells across or down must spell one of words. */
export class Crossword extends NaryCSP {
  /** The variable of the cell in row and col. */
  static cell(row, col) { return `p${col}_${row}`; }

  constructor(puzzle, words) {
    const domains = {}, constraints = [];
    const runs = (lines, name) => {
      lines.forEach((line, i) => {
        let scope = [];
        line.forEach((element, j) => {
          if (element === '_') scope.push(name(i, j));
          else {
            if (scope.length > 1) constraints.push(new Constraint(scope, isWordConstraint(words)));
            scope = [];
          }
        });
        if (scope.length > 1) constraints.push(new Constraint(scope, isWordConstraint(words)));
      });
    };
    puzzle.forEach((line, i) => line.forEach((element, j) => {
      if (element === '_') domains[Crossword.cell(i, j)] = [...'abcdefghijklmnopqrstuvwxyz'];
    }));
    runs(puzzle, (i, j) => Crossword.cell(i, j));
    const transposed = puzzle[0].map((_, j) => puzzle.map((row) => row[j]));
    runs(transposed, (i, j) => Crossword.cell(j, i));
    super(domains, constraints);
    this.puzzle = puzzle;
  }

  /** Print the grid with the letters of assignment. */
  display(assignment = null) {
    this.puzzle.forEach((line, i) => console.log(line.map((element, j) => {
      if (element === '*') return '[*]';
      const val = assignment && assignment[Crossword.cell(i, j)];
      const letter = val instanceof Set ? (val.size === 1 ? first(val) : null) : val;
      return `[${letter ? letter.toUpperCase() : '_'}]`;
    }).join(' ')));
  }
}

// ______________________________________________________________________________
// Kakuro

export const kakuro1 = [
  ['*', '*', '*', [6, ''], [3, '']],
  ['*', [4, ''], [3, 3], '_', '_'],
  [['', 10], '_', '_', '_', '_'],
  [['', 3], '_', '_', '*', '*']];

export const kakuro2 = [
  ['*', [10, ''], [13, ''], '*'],
  [['', 3], '_', '_', [13, '']],
  [['', 12], '_', '_', '_'],
  [['', 21], '_', '_', '_']];

export const kakuro3 = [
  ['*', [17, ''], [28, ''], '*', [42, ''], [22, '']],
  [['', 9], '_', '_', [31, 14], '_', '_'],
  [['', 20], '_', '_', '_', '_', '_'],
  ['*', ['', 30], '_', '_', '_', '_'],
  ['*', [22, 24], '_', '_', '_', '*'],
  [['', 25], '_', '_', '_', '_', [11, '']],
  [['', 20], '_', '_', '_', '_', '_'],
  [['', 14], '_', '_', ['', 17], '_', '_']];

/** A Kakuro as an n-ary CSP: '_' is a cell with domain 1-9, [down, right] a clue, and every run of
 * cells holds different digits summing to its clue; the variable of row i, column j is Xiijj. */
export class Kakuro extends NaryCSP {
  static cell(i, j) { return `X${String(i).padStart(2, '0')}${String(j).padStart(2, '0')}`; }

  constructor(puzzle) {
    const domains = {}, constraints = [];
    puzzle.forEach((line, i) => line.forEach((element, j) => {
      if (element === '_') domains[Kakuro.cell(i, j)] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    }));
    const addRun = (x, total) => {
      constraints.push(new Constraint(x, sumConstraint(total)));
      constraints.push(new Constraint(x, allDiffConstraint));
    };
    puzzle.forEach((line, i) => line.forEach((element, j) => {
      if (element === '_' || element === '*') return;
      if (element[0] !== '') {
        const x = [];
        for (let k = i + 1; k < puzzle.length && puzzle[k][j] === '_'; k++) x.push(Kakuro.cell(k, j));
        addRun(x, element[0]);
      }
      if (element[1] !== '') {
        const x = [];
        for (let k = j + 1; k < line.length && line[k] === '_'; k++) x.push(Kakuro.cell(i, k));
        addRun(x, element[1]);
      }
    }));
    super(domains, constraints);
    this.puzzle = puzzle;
  }
}

// ______________________________________________________________________________
// Cryptarithmetic

const digits = (lo) => [...Array(10 - lo).keys()].map((d) => d + lo);

/** [Figure 6.2] TWO + TWO = FOUR as an n-ary CSP with the carries C1, C2, C3. */
export const twoTwoFour = () => new NaryCSP({
  T: digits(1), F: digits(1), W: digits(0), O: digits(0), U: digits(0), R: digits(0),
  C1: [0, 1], C2: [0, 1], C3: [0, 1],
}, [
  new Constraint(['T', 'F', 'W', 'O', 'U', 'R'], allDiffConstraint),
  new Constraint(['O', 'R', 'C1'], (o, r, c1) => o + o === r + 10 * c1),
  new Constraint(['W', 'U', 'C1', 'C2'], (w, u, c1, c2) => c1 + w + w === u + 10 * c2),
  new Constraint(['T', 'O', 'C2', 'C3'], (t, o, c2, c3) => c2 + t + t === o + 10 * c3),
  new Constraint(['F', 'C3'], (f, c3) => f === c3),
]);

/** SEND + MORE = MONEY as an n-ary CSP with the carries C1-C4. */
export const sendMoreMoney = () => new NaryCSP({
  S: digits(1), M: digits(1), E: digits(0), N: digits(0), D: digits(0), O: digits(0), R: digits(0),
  Y: digits(0), C1: [0, 1], C2: [0, 1], C3: [0, 1], C4: [0, 1],
}, [
  new Constraint(['S', 'E', 'N', 'D', 'M', 'O', 'R', 'Y'], allDiffConstraint),
  new Constraint(['D', 'E', 'Y', 'C1'], (d, e, y, c1) => d + e === y + 10 * c1),
  new Constraint(['N', 'R', 'E', 'C1', 'C2'], (n, r, e, c1, c2) => c1 + n + r === e + 10 * c2),
  new Constraint(['E', 'O', 'N', 'C2', 'C3'], (e, o, n, c2, c3) => c2 + e + o === n + 10 * c3),
  new Constraint(['S', 'M', 'O', 'C3', 'C4'], (s, m, o, c3, c4) => c3 + s + m === o + 10 * c4),
  new Constraint(['M', 'C4'], (m, c4) => m === c4),
]);
