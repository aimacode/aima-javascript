import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, CSP, AC3, AC4, backtrackingSearch, differentValuesConstraint, forwardChecking, lcv,
  minConflicts, minConflictsValue, mrv, noArcHeuristic, revise, treeCspSolver, firstUnassignedVariable,
  unorderedDomainValues,
} from '../csp.js';
import { GraphProblem, breadthFirstGraphSearch, romaniaMap } from '../search.js';

const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const allNeighbors = (variables) => Object.fromEntries([...variables].map((v) => [v, [...variables].filter((w) => w !== v)]));

/** The cartesian product of the lists in xss. */
const product = (xss) => xss.reduce((acc, xs) => acc.flatMap((p) => xs.map((x) => [...p, x])), [[]]);

/** All the complete consistent assignments, by enumeration. */
function solutions(csp) {
  return product(csp.variables.map((v) => csp.domains[v]))
    .map((values) => Object.fromEntries(csp.variables.map((v, i) => [v, values[i]])))
    .filter((a) => csp.goalTest(a));
}

function isArcConsistent(csp) {
  return csp.variables.every((X) => csp.neighbors[X].every((Y) => csp.currDomains[X]
    .every((x) => csp.currDomains[Y].some((y) => csp.constraints(X, x, Y, y)))));
}

/** n distinct elements of xs in random order. */
function sample(rng, xs, n) {
  xs = [...xs];
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rng() * (xs.length - i));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs.slice(0, n);
}

const shuffle = (rng, xs) => { const s = sample(rng, xs, xs.length); xs.splice(0, xs.length, ...s); };

// 4e/6/MDBS
test('ch4e6_ex1: the seating CSP has a solution with B between M and D', () => {
  const people = ['M', 'D', 'B', 'S', 'T', 'G'];
  const constraint = (A, a, B, b) => {
    if (a === b) return false;
    for (const [X, x] of [[A, a], [B, b]]) if (X === 'G' && x !== 1 && x !== 6) return false; // the unary constraint, as a constraint
    const pair = [A, B].sort().join('');
    if (['BM', 'BD', 'ST'].includes(pair)) return Math.abs(a - b) === 1;
    return true;
  };
  const csp = new CSP(people, Object.fromEntries(people.map((p) => [p, range(1, 7)])), allNeighbors(people), constraint);
  const solution = backtrackingSearch(csp);
  assert.ok(solutions(csp).some((s) => people.every((p) => s[p] === solution[p])));
  assert.ok([1, 6].includes(solution.G) && Math.abs(solution.S - solution.T) === 1);
  assert.ok(Math.min(solution.M, solution.D) < solution.B && solution.B < Math.max(solution.M, solution.D));
});

// 4e/6/XYAC
test('ch4e6_ex2: revising X against Y keeps exactly the values of X with a support', () => {
  const constraint = (A, a, B, b) => {
    const [x, y] = A === 'X' ? [a, b] : [b, a];
    return x < y && x + y > 8;
  };
  const csp = new CSP(['X', 'Y'], { X: range(1, 7), Y: [2, 4, 6] }, { X: ['Y'], Y: ['X'] }, constraint);
  csp.supportPruning();
  revise(csp, 'X', 'Y', []);
  // what is left of X is exactly the values with a support in Y, and Y is untouched
  assert.deepEqual(csp.currDomains.X, range(1, 7).filter((x) => [2, 4, 6].some((y) => constraint('X', x, 'Y', y))));
  assert.deepEqual(csp.currDomains.Y, [2, 4, 6]);
});

/** A random binary CSP: each pair of variables is constrained with probability density, and each
 * constraint forbids a fraction tightness of the value pairs. */
function randomCsp(rng, n = 6, d = 3, density = 0.5, tightness = 0.4) {
  const variables = range(0, n), allowed = new Map(), neighbors = Object.fromEntries(variables.map((v) => [v, []]));
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (rng() < density) {
        const pairs = product([range(0, d), range(0, d)]);
        const ok = sample(rng, pairs, Math.round(pairs.length * (1 - tightness)));
        allowed.set(`${a},${b}`, new Set(ok.map(([x, y]) => `${x},${y}`)));
        allowed.set(`${b},${a}`, new Set(ok.map(([x, y]) => `${y},${x}`)));
        neighbors[a].push(b);
        neighbors[b].push(a);
      }
    }
  }
  return new CSP(variables, Object.fromEntries(variables.map((v) => [v, range(0, d)])), neighbors,
    (A, a, B, b) => allowed.get(`${A},${B}`).has(`${a},${b}`));
}

/** The domains left by AC3 with the queue in the given order, null if it finds the CSP inconsistent
 * (it then stops at once, with domains that depend on the order). */
function ac3Domains(csp, arcs = null) {
  csp.currDomains = null;
  if (!AC3(csp, arcs, null, noArcHeuristic)[0]) return null;
  return Object.fromEntries(csp.variables.map((v) => [v, [...csp.currDomains[v]].sort((a, b) => a - b)]));
}

const sortedEntries = (a) => JSON.stringify(Object.entries(a).sort());

// 4e/6/CPTF
test('ch4e6_ex3: true and false statements on arc consistency and forward checking', () => {
  const rng = mulberry32(3);
  for (let i = 0; i < 50; i++) {
    const csp = randomCsp(rng);
    const arcs = csp.variables.flatMap((X) => csp.neighbors[X].map((Y) => [X, Y]));
    const domains = ac3Domains(csp, arcs);
    // (viii) false: any order of the queue gives the same domains, as in the authors' answer
    for (let k = 0; k < 3; k++) {
      shuffle(rng, arcs);
      assert.deepEqual(ac3Domains(csp, arcs), domains);
    }
    // (vi) true: what forward checking removes after X0 = x, arc consistency removes too
    for (const x of csp.domains[0]) {
      csp.currDomains = null;
      csp.supportPruning();
      forwardChecking(csp, 0, x, { 0: x }, []);
      const fc = Object.fromEntries(csp.variables.map((v) => [v, new Set(csp.currDomains[v])]));
      csp.currDomains = null;
      csp.supportPruning();
      csp.currDomains[0] = [x];
      if (AC3(csp, null, null, noArcHeuristic)[0]) {
        assert.ok(csp.variables.every((v) => csp.currDomains[v].every((y) => fc[v].has(y))));
      }
    }
  }
  // (vii) false: on the chain X - Y - Z with X != Y and Y != Z, after X = 1 arc consistency
  // removes 1 from Z (through Y = {2}), forward checking does not
  const chain = new CSP([...'XYZ'], { X: [1, 2], Y: [1, 2], Z: [1, 2] }, { X: ['Y'], Y: ['X', 'Z'], Z: ['Y'] },
    differentValuesConstraint);
  chain.supportPruning();
  forwardChecking(chain, 'X', 1, { X: 1 }, []);
  assert.deepEqual(chain.currDomains.Z, [1, 2]);
  // (i) false: so the CSP is not arc consistent after forward checking
  assert.ok(!isArcConsistent(chain));
  chain.currDomains.X = [1];
  AC3(chain, null, null, noArcHeuristic);
  assert.deepEqual(chain.currDomains.Z, [1]);
  // (iv) true: two search algorithms can return different solutions
  const colors = new CSP([...'ABC'], { A: [1, 2, 3], B: [1, 2, 3], C: [1, 2, 3] }, { A: ['B'], B: ['A'], C: [] },
    differentValuesConstraint);
  const found = new Set([sortedEntries(backtrackingSearch(colors)),
    sortedEntries(backtrackingSearch(colors, firstUnassignedVariable, lcv))]);
  const r = mulberry32(3);
  for (let k = 0; k < 20; k++) found.add(sortedEntries(minConflicts(colors, 100000, r)));
  assert.ok(found.size > 1);
});

/** The 4x4 Futoshiki of the figure: X11 < X12, X13 < X23, X14 < X24, X32 < X22, X32 < X42, with
 * X34 = 3 and X43 = 2 as unary constraints on the domains. */
function futoshiki() {
  const cells = [];
  for (let i = 1; i <= 4; i++) for (let j = 1; j <= 4; j++) cells.push(`X${i}${j}`);
  const less = new Set(['X11,X12', 'X13,X23', 'X14,X24', 'X32,X22', 'X32,X42']);
  const neighbors = Object.fromEntries(cells.map((c) => [c, cells.filter((d) => d !== c && (d[1] === c[1] || d[2] === c[2]))]));
  const constraint = (A, a, B, b) => {
    if ((A[1] === B[1] || A[2] === B[2]) && a === b) return false;
    return !((less.has(`${A},${B}`) && a >= b) || (less.has(`${B},${A}`) && b >= a));
  };
  const domains = Object.fromEntries(cells.map((c) => [c, [1, 2, 3, 4]]));
  Object.assign(domains, { X34: [3], X43: [2] });
  return new CSP(cells, domains, neighbors, constraint);
}

// 4e/6/FUTO
test('ch4e6_ex4: the Futoshiki is solved, and arc consistency agrees with AC4', () => {
  const csp = futoshiki();
  const solution = backtrackingSearch(futoshiki(), mrv, unorderedDomainValues, forwardChecking);
  assert.ok(futoshiki().goalTest(solution));
  // (b) the two arcs between X14 and X24 alone keep the values AC3 keeps there
  const local = futoshiki();
  local.supportPruning();
  for (let i = 0; i < 2; i++) {
    revise(local, 'X14', 'X24', []);
    revise(local, 'X24', 'X14', []);
  }
  assert.ok(AC3(csp)[0] && isArcConsistent(csp));
  for (const v of ['X14', 'X24']) assert.ok(csp.currDomains[v].every((x) => local.currDomains[v].includes(x)));
  // (c)-(e) arc consistency keeps the solution and agrees with AC4
  assert.ok(csp.variables.every((v) => csp.currDomains[v].includes(solution[v])));
  const other = futoshiki();
  AC4(other);
  const sorted = (xs) => [...xs].sort((a, b) => a - b);
  assert.ok(csp.variables.every((v) => JSON.stringify(sorted(other.currDomains[v])) === JSON.stringify(sorted(csp.currDomains[v]))));
});

// 4e/6/ABCT
test('ch4e6_ex5: arc consistency on the triangle of differences', () => {
  const triangle = (domains) => new CSP([...'ABC'], domains, allNeighbors('ABC'), differentValuesConstraint);
  const twoColors = () => ({ A: [1, 2], B: [1, 2], C: [1, 2] });
  let csp = triangle(twoColors());
  const [consistent] = AC3(csp);
  const other = triangle(twoColors());
  assert.equal(AC4(other)[0], consistent);
  const sorted = (xs) => [...xs].sort((a, b) => a - b);
  for (const v of 'ABC') assert.deepEqual(sorted(csp.currDomains[v]), sorted(other.currDomains[v]));
  assert.equal(isArcConsistent(csp), consistent);
  assert.equal(backtrackingSearch(triangle(twoColors())) !== null, solutions(triangle(twoColors())).length > 0);
  // on another instance, A = 1 makes arc consistency solve the triangle
  csp = triangle({ A: [1], B: [1, 2, 3], C: [2, 3] });
  assert.ok(AC3(csp)[0]);
  assert.deepEqual({ A: csp.currDomains.A, B: csp.currDomains.B, C: csp.currDomains.C }, { A: [1], B: [2, 3], C: [2, 3] });
});

// 4e/6/RCSP
test('ch4e6_ex7: the effort of backtracking peaks between the easy ends of the ratio', () => {
  const effort = (ratio, rng) => {
    const n = 15;
    const csp = randomCsp(rng, n, 3, Math.min(1, ratio / ((n - 1) / 2)), 0.33);
    backtrackingSearch(csp);
    return csp.nassigns;
  };
  const rng = mulberry32(7);
  const ratios = [0.5, 1, 1.5, 2, 3, 4, 7];
  // the median over 20 instances, since the sum is ruled by the rare instances on which
  // chronological backtracking thrashes, at any ratio
  const work = ratios.map((r) => {
    const xs = range(0, 20).map(() => effort(r, rng)).sort((a, b) => a - b);
    return (xs[9] + xs[10]) / 2;
  });
  const most = Math.max(...work), peak = work.indexOf(most);
  // the solving effort is low at both ends and peaks in a critical range, as in the authors' answer
  assert.ok(peak > 0 && peak < ratios.length - 1);
  assert.ok(work[0] < most / 2 && work[work.length - 1] < most / 2);
});

/** Unary constraints as domains: B in {P, R}, C != S, D != Q. */
function restaurant() {
  const constraint = (A, a, B, b) => ([A, B].sort().join('') === 'AC' ? a === b : a !== b);
  return new CSP([...'ABCD'], { A: [...'PQRS'], B: [...'PR'], C: [...'PQR'], D: [...'PRS'] },
    { A: ['B', 'C'], B: ['A', 'C'], C: ['A', 'B', 'D'], D: ['C'] }, constraint);
}

// 4e/6/BCTA
test('ch4e6_ex8: backtracking, forward checking and min-conflicts on the restaurant CSP', () => {
  // (b) backtracking in alphabetical order returns the first solution in that order
  let csp = restaurant();
  assert.deepEqual(backtrackingSearch(csp), solutions(restaurant())[0]);
  // (c) forward checking after A = P removes exactly the values that clash with it
  csp = restaurant();
  csp.supportPruning();
  const removals = [];
  forwardChecking(csp, 'A', 'P', { A: 'P' }, removals);
  const clashes = csp.neighbors.A.flatMap((B) => csp.domains[B].filter((b) => !csp.constraints('A', 'P', B, b)).map((b) => [B, b]));
  assert.deepEqual(removals.map(String).sort(), clashes.map(String).sort());
  // (d) the conflicts of B are the violated constraints, and min-conflicts takes the fewest
  const current = { A: 'P', B: 'P', C: 'P', D: 'P' };
  csp = restaurant();
  for (const b of csp.domains.B) {
    assert.equal(csp.nconflicts('B', b, current), csp.neighbors.B.filter((X) => !csp.constraints('B', b, X, current[X])).length);
  }
  const best = minConflictsValue(csp, 'B', current, mulberry32(8));
  assert.equal(csp.nconflicts('B', best, current), Math.min(...csp.domains.B.map((b) => csp.nconflicts('B', b, current))));
});

/** Solve a CSP whose graph is a tree once X is removed: for each value of X, keep the values of its
 * neighbors consistent with it and solve the rest as a tree. */
function cutsetConditioning(csp, X) {
  const rest = csp.variables.filter((v) => v !== X);
  for (const x of csp.domains[X]) {
    const domains = Object.fromEntries(rest.map((v) => [v, csp.domains[v]
      .filter((y) => !csp.neighbors[X].includes(v) || csp.constraints(X, x, v, y))]));
    const tree = new CSP(rest, domains, Object.fromEntries(rest.map((v) => [v, csp.neighbors[v].filter((w) => w !== X)])),
      (A, a, B, b) => csp.constraints(A, a, B, b));
    const assignment = treeCspSolver(tree);
    if (assignment !== null) {
      assignment[X] = x;
      return assignment;
    }
  }
  return null;
}

// 4e/6/CGCS
test('ch4e6_ex9: cutset conditioning on a cycle agrees with backtracking', () => {
  const rng = mulberry32(9);
  for (let n = 3; n < 9; n++) {
    for (const d of [2, 3]) {
      const cycle = Object.fromEntries(range(0, n).map((i) => [i, [(i - 1 + n) % n, (i + 1) % n]]));
      const allowed = new Map();
      for (let i = 0; i < n; i++) {
        const ok = product([range(0, d), range(0, d)]).filter(() => rng() < 0.6);
        allowed.set(`${i},${(i + 1) % n}`, new Set(ok.map(([a, b]) => `${a},${b}`)));
        allowed.set(`${(i + 1) % n},${i}`, new Set(ok.map(([a, b]) => `${b},${a}`)));
      }
      const csp = new CSP(range(0, n), Object.fromEntries(range(0, n).map((i) => [i, range(0, d)])), cycle,
        (A, a, B, b) => allowed.get(`${A},${B}`).has(`${a},${b}`));
      const result = cutsetConditioning(csp, 0);
      // the same answer as backtracking: a solution exactly when there is one
      assert.equal(result === null, backtrackingSearch(csp) === null);
      assert.ok(result === null || csp.goalTest(result));
    }
  }
  // the odd cycle with two colors has no solution, the one with three has
  for (const [d, expected] of [[2, false], [3, true]]) {
    const odd = new CSP(range(0, 5), Object.fromEntries(range(0, 5).map((i) => [i, range(0, d)])),
      Object.fromEntries(range(0, 5).map((i) => [i, [(i + 4) % 5, (i + 1) % 5]])), differentValuesConstraint);
    assert.equal(cutsetConditioning(odd, 0) !== null, expected);
  }
});

/** The CSP of the authors' answer with S_{t+1} = Result(S_t, A_t) made binary: Z_t is the pair
 * (S_t, A_t), Z_0 starts in the initial state and Z_{T-1} reaches a goal. */
function planAsCsp(problem, states, T) {
  const result = (state, action) => (action === 'NoOp' ? state : problem.result(state, action));
  const pairs = (t) => states.flatMap((s) => [...problem.actions(s), 'NoOp'].map((a) => [s, a]))
    .filter(([s, a]) => (t > 0 || s === problem.initial) && (t < T - 1 || problem.goalTest(result(s, a))));
  const constraint = (A, a, B, b) => {
    if (A > B) [A, a, B, b] = [B, b, A, a];
    return b[0] === result(...a);
  };
  const variables = range(0, T);
  const neighbors = Object.fromEntries(variables.map((t) => [t, [t - 1, t + 1].filter((u) => u >= 0 && u < T)]));
  const csp = new CSP(variables, Object.fromEntries(variables.map((t) => [t, pairs(t)])), neighbors, constraint);
  const solution = backtrackingSearch(csp, firstUnassignedVariable, unorderedDomainValues, forwardChecking);
  return solution === null ? null : variables.map((t) => solution[t][1]);
}

// 4e/6/SPCS
test('ch4e6_ex11: planning as a CSP finds a plan exactly from the shortest length on', () => {
  const problem = new GraphProblem('Arad', 'Bucharest', romaniaMap);
  const states = [...romaniaMap.nodes()].sort();
  const shortest = breadthFirstGraphSearch(problem).solution().length;
  for (let T = 1; T < shortest + 2; T++) {
    const plan = planAsCsp(problem, states, T);
    // a plan of T steps (padded with NoOp) exists exactly from the shortest length on, as in the
    // authors' answer
    assert.equal(plan !== null, T >= shortest);
    if (plan !== null) {
      let state = problem.initial;
      for (const action of plan) state = action === 'NoOp' ? state : problem.result(state, action);
      assert.ok(problem.goalTest(state));
      assert.ok(plan.filter((a) => a !== 'NoOp').length >= shortest);
    }
  }
});
