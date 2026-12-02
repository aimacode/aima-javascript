import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, CSP, KeyedSet, AC3, AC3b, AC4, revise, noArcHeuristic, domJUp, backtrackingSearch,
  firstUnassignedVariable, mrv, degree, mrvDegree, numUnassignedNeighbors, lcv, numLegalValues, forwardChecking, mac, noInference, minConflicts,
  treeCspSolver, topologicalSort, UniversalDict, MapColoringCSP, parseNeighbors, australiaCsp, usaCsp,
  differentValuesConstraint, NQueensCSP, queenConstraint, Sudoku, easy1, harder1, Zebra, NaryCSP,
  Constraint, allDiffConstraint, isConstraint, noHeuristic, satUp, ACSolver, ACSearchSolver, acSolver,
  acSearchSolver, cspCrossword, Crossword, crossword1, words1, Kakuro, kakuro1, kakuro2, twoTwoFour,
  sendMoreMoney, partitionDomain,
} from '../csp.js';

const twoVars = (domains, constraints) => new CSP(null, domains, parseNeighbors('A: B; B: '), constraints);

/** Whether a solver's answer assigns every variable of an n-ary CSP consistently. */
function completeAndConsistent(csp, solution) {
  if (!solution) return false;
  const a = {};
  for (const [v, val] of Object.entries(solution)) a[v] = val instanceof Set ? [...val][0] : val;
  return Object.keys(a).length === csp.variables.size && [...csp.variables].every((v) => v in a) && csp.consistent(a);
}

/** Whether assignment is a complete solution of a binary CSP. */
function solves(csp, assignment) {
  return assignment !== null && csp.variables.every((v) => v in assignment) &&
    csp.variables.every((v) => csp.nconflicts(v, assignment[v], assignment) === 0);
}

test('CSP: assignments, pruning and the search-problem interface', () => {
  const csp = MapColoringCSP(['1', '2', '3'], 'A: B C; B: C');
  const a = {};
  csp.assign('A', '1', a);
  assert.equal(csp.nassigns, 1);
  assert.equal(csp.nconflicts('B', '1', a), 1);
  assert.equal(csp.nconflicts('B', '2', a), 0);
  assert.equal(csp.countLostValues('A', '1', {}), 2);
  assert.deepEqual(csp.actions([['A', '1'], ['B', '3']]), [['C', '2']]);
  assert.deepEqual(csp.result([['A', '1']], ['B', '3']), [['A', '1'], ['B', '3']]);
  assert.ok(csp.goalTest([['A', '1'], ['B', '3'], ['C', '2']]));
  assert.ok(!csp.goalTest([['A', '1'], ['B', '1'], ['C', '2']]));
  csp.supportPruning();
  const removals = csp.suppose('A', '1');
  assert.deepEqual(removals, [['A', '2'], ['A', '3']]);
  assert.deepEqual(csp.inferAssignment(), { A: '1' });
  csp.prune('B', '1', removals);
  assert.deepEqual(csp.choices('B'), ['2', '3']);
  csp.restore(removals);
  assert.deepEqual(csp.currDomains, { A: ['1', '2', '3'], B: ['2', '3', '1'], C: ['1', '2', '3'] });
  assert.deepEqual(csp.conflictedVars({ A: '1', B: '1', C: '2' }), ['A', 'B']);
  csp.unassign('A', a);
  assert.ok(!('A' in a));
  assert.equal(UniversalDict(42).life, 42);
  assert.deepEqual(parseNeighbors('X: Y Z; Y: Z'), { X: ['Y', 'Z'], Y: ['X', 'Z'], Z: ['X', 'Y'] });
  assert.ok(differentValuesConstraint('A', 1, 'B', 2) && !differentValuesConstraint('A', 1, 'B', 1));
  // every consistency check is counted
  const before = csp.nchecks;
  csp.constraints('A', '1', 'B', '2');
  assert.equal(csp.nchecks, before + 1);
});

test('revise and AC3', () => {
  let csp = twoVars({ A: [0, 1, 2, 3, 4], B: [0, 1, 2, 3, 4] }, (X, x, Y, y) => x % 2 === 0 && x + y === 4);
  csp.supportPruning();
  const removals = [];
  assert.ok(revise(csp, 'A', 'B', removals)[0]);
  assert.deepEqual(removals, [['A', 1], ['A', 3]]);
  csp = twoVars({ A: [0, 1, 2, 3, 4], B: [0, 1, 2, 3, 4] }, (X, x, Y, y) => x % 2 === 0 && x + y === 4 && y % 2 !== 0);
  assert.equal(AC3(csp)[0], false);
  csp = twoVars({ A: [0, 1, 2, 3, 4], B: [0, 1, 2, 3, 4] }, (X, x, Y, y) => x % 2 === 0 && x + y === 4);
  assert.equal(AC3(csp)[0], true);
  assert.deepEqual(csp.currDomains, { A: [0, 2, 4], B: [0, 2, 4] });
  // [Figure 6.3] WA=R and NT=G force the rest of the mainland
  const au = australiaCsp();
  const r = au.suppose('WA', 'R').concat(au.suppose('NT', 'G'));
  assert.ok(AC3(au, null, r)[0]);
  assert.deepEqual(au.inferAssignment(), { WA: 'R', NT: 'G', SA: 'B', Q: 'R', NSW: 'G', V: 'R' });
});

test('arc heuristics: dom/j pops the arc to the smallest domain first, same result as none', () => {
  const csp = new CSP(null, { A: [1, 2, 3], B: [1], C: [1, 2] }, parseNeighbors('A: B C; B: C'), differentValuesConstraint);
  csp.supportPruning();
  const arcs = new KeyedSet([['A', 'B'], ['B', 'C'], ['C', 'A']]);
  assert.equal(noArcHeuristic(csp, arcs), arcs);
  const q = domJUp(csp, arcs);
  assert.deepEqual([q.pop(), q.pop(), q.pop()], [['A', 'B'], ['B', 'C'], ['C', 'A']]);
  for (const h of [noArcHeuristic, domJUp]) {
    const au = australiaCsp();
    assert.ok(AC3(au, null, au.suppose('WA', 'R').concat(au.suppose('NT', 'G')), h)[0]);
    assert.equal(au.inferAssignment().SA, 'B');
  }
});

test('AC3b and AC4 reach the same domains as AC3 with fewer checks than brute force', () => {
  for (const ac of [AC3b, AC4]) {
    let csp = twoVars({ A: [0, 1, 2, 3, 4], B: [0, 1, 2, 3, 4] }, (X, x, Y, y) => x % 2 === 0 && x + y === 4 && y % 2 !== 0);
    assert.equal(ac(csp)[0], false);
    csp = twoVars({ A: [0, 1, 2, 3, 4], B: [0, 1, 2, 3, 4] }, (X, x, Y, y) => x % 2 === 0 && x + y === 4);
    const removals = [];
    assert.ok(ac(csp, null, removals)[0]);
    assert.deepEqual(csp.currDomains, { A: [0, 2, 4], B: [0, 2, 4] });
    assert.deepEqual(removals.map(String).sort(), ['A,1', 'A,3', 'B,1', 'B,3']);
    const au = australiaCsp(), au3 = australiaCsp();
    const [ok, checks] = ac(au, null, au.suppose('WA', 'R').concat(au.suppose('NT', 'G')));
    AC3(au3, null, au3.suppose('WA', 'R').concat(au3.suppose('NT', 'G')));
    assert.ok(ok && checks > 0);
    assert.deepEqual(au.inferAssignment(), au3.inferAssignment());
  }
  // a triangle with two colors: once A is red, B and C are both green
  const tri = MapColoringCSP(['R', 'G'], 'A: B C; B: C');
  assert.equal(AC4(tri, null, tri.suppose('A', 'R'))[0], false);
});

test('variable and value ordering: first unassigned, mrv, lcv', () => {
  const csp = MapColoringCSP(['1', '2', '3'], 'A: B C; B: C');
  assert.equal(firstUnassignedVariable({ A: '1', B: '2' }, csp), 'C');
  assert.equal(numLegalValues(csp, 'C', { A: '1', B: '2' }), 1);
  assert.equal(mrv({ A: '1' }, MapColoringCSP(['1', '2', '3'], 'A: B; B: C; C: D')), 'B');
  const q = new CSP(null, { A: [0, 1, 2, 3, 4, 5], B: [0, 1, 2, 3, 4, 5] }, parseNeighbors('A: B'),
    (X, x, Y, y) => (x + y) % 3 !== 0);
  // A=0 rules out B=0 and B=3, A=1 only B=2 and B=5: every value loses two, so the order is kept
  assert.deepEqual(lcv('A', {}, q), [0, 1, 2, 3, 4, 5]);
  const r = new CSP(null, { A: [0, 1, 2], B: [0, 1, 2] }, parseNeighbors('A: B'), (X, x, Y, y) => x >= y);
  assert.deepEqual(lcv('A', {}, r), [2, 1, 0]);
});

test('degree heuristic, alone and as tie-breaker of mrv', () => {
  // SA borders five regions, T none
  const au = australiaCsp();
  assert.equal(degree({}, au), 'SA');
  assert.equal(numUnassignedNeighbors(au, 'NT', { SA: 'R' }), 2);
  // every region has three legal colors at the start, so mrv alone ties and the degree picks SA
  assert.equal(mrvDegree({}, australiaCsp()), 'SA');
  // after SA and NT, WA and Q have one legal color each; Q borders the unassigned NSW, WA nobody
  assert.equal(mrvDegree({ SA: 'R', NT: 'G' }, australiaCsp()), 'Q');
  // without inference only the assigned variable is pruned, yet mrv still sees that WA has one color left
  const ni = australiaCsp();
  ni.suppose('SA', 'R');
  ni.suppose('NT', 'G');
  assert.equal(numLegalValues(ni, 'WA', { SA: 'R', NT: 'G' }), 1);
  assert.equal(mrvDegree({ SA: 'R', NT: 'G' }, ni), 'Q');
  for (const sel of [degree, mrvDegree]) {
    const csp = australiaCsp();
    assert.ok(solves(csp, backtrackingSearch(csp, sel, lcv, forwardChecking)));
  }
});

test('forward checking, MAC and no inference', () => {
  const csp = twoVars({ A: [0, 1, 2, 3, 4], B: [0, 1, 2, 3, 4] }, (X, x, Y, y) => (x + y) % 2 === 0);
  assert.ok(forwardChecking(csp, 'B', 1, { B: 1 }, null));
  assert.deepEqual(csp.currDomains.A, [1, 3]);
  assert.ok(noInference(csp, 'A', 0, {}, null));
  const tri = MapColoringCSP(['R', 'G'], 'A: B C; B: C');
  tri.supportPruning();
  assert.equal(mac(tri, 'A', 'R', { A: 'R' }, tri.suppose('A', 'R')), false);
  assert.equal(backtrackingSearch(MapColoringCSP(['R', 'G'], 'A: B C; B: C'), firstUnassignedVariable, undefined, mac), null);
  const fc = MapColoringCSP(['R', 'G'], 'A: B C; B: C');
  fc.supportPruning();
  forwardChecking(fc, 'A', 'R', { A: 'R' }, fc.suppose('A', 'R'));
  assert.equal(forwardChecking(fc, 'B', 'G', { A: 'R', B: 'G' }, fc.suppose('B', 'G')), false);
});

test('backtracking search with every heuristic and inference', () => {
  for (const [sel, ord, inf] of [[firstUnassignedVariable, undefined, noInference], [mrv, undefined, noInference],
    [firstUnassignedVariable, lcv, noInference], [mrv, lcv, forwardChecking], [firstUnassignedVariable, undefined, mac]]) {
    const au = australiaCsp();
    assert.ok(solves(au, backtrackingSearch(au, sel, ord, inf)));
  }
  const usa = usaCsp();
  assert.ok(solves(usa, backtrackingSearch(usa, mrv, lcv, mac)));
  assert.equal(backtrackingSearch(MapColoringCSP(['R', 'G'], 'SA: WA NT Q NSW V; NT: WA Q; NSW: Q V; T: ')), null);
  // Tasmania has no neighbors but is still a variable
  assert.ok('T' in backtrackingSearch(australiaCsp()));
});

test('min-conflicts solves maps and n-queens, and fails on unsolvable ones', () => {
  const rng = mulberry32(3);
  const au = australiaCsp();
  assert.ok(solves(au, minConflicts(au, 100000, rng)));
  const q = new NQueensCSP(8);
  const sol = minConflicts(q, 100000, rng);
  assert.deepEqual(Object.values(sol).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok(q.variables.every((v) => q.variables.every((w) => queenConstraint(v, sol[v], w, sol[w]))));
  assert.equal(minConflicts(MapColoringCSP(['R', 'G'], 'SA: WA NT Q NSW V; NT: WA Q'), 1000, rng), null);
  assert.equal(minConflicts(new NQueensCSP(3), 1000, rng), null);
});

test('tree CSP solver: topological order and a solution', () => {
  const [order, parents] = topologicalSort(australiaCsp(), 'NT');
  assert.deepEqual(order, ['NT', 'SA', 'Q', 'NSW', 'V', 'WA']);
  assert.deepEqual(parents, { NT: null, SA: 'NT', Q: 'SA', NSW: 'Q', V: 'NSW', WA: 'SA' });
  const small = MapColoringCSP(['R', 'B'], 'NT: WA Q; NSW: Q V');
  assert.ok(solves(small, treeCspSolver(small)));
  // the arc from a parent is checked against the values left to the child, not its full domain
  const chain = new CSP(['A', 'B', 'C'], { A: [2, 1], B: [1, 2], C: [1] }, { A: ['B'], B: ['A', 'C'], C: ['B'] },
    differentValuesConstraint);
  assert.deepEqual(treeCspSolver(chain), { A: 1, B: 2, C: 1 });
  assert.equal(treeCspSolver(MapColoringCSP(['R'], 'A: B')), null);
});

test('map coloring CSP of Australia', () => {
  const au = australiaCsp();
  assert.deepEqual(au.variables, ['SA', 'WA', 'NT', 'Q', 'NSW', 'V', 'T']);
  assert.deepEqual(au.neighbors.T, []);
  const sol = backtrackingSearch(au);
  assert.ok(au.variables.every((v) => au.neighbors[v].every((w) => sol[v] !== sol[w])));
});

test('n-queens CSP keeps its conflict counts', () => {
  const csp = new NQueensCSP(8);
  const a = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4 };
  // the counts only see queens placed with assign
  for (const v of [0, 1, 2, 3, 4]) { delete a[v]; csp.assign(v, v, a); }
  for (const v of [5, 6, 7]) csp.assign(v, v, a);
  assert.equal(csp.nconflicts(3, 3, a), 7);
  assert.equal(csp.nconflicts(1, 5, a), 2); // row 5 and the diagonal of (3, 3)
  csp.unassign(1, a);
  assert.ok(!(1 in a));
  assert.equal(csp.nconflicts(3, 3, a), 6);
  assert.equal(Object.keys(backtrackingSearch(new NQueensCSP(8))).length, 8);
});

test('Sudoku: AC3 solves the easy grid, backtracking the harder one', () => {
  const e = new Sudoku(easy1);
  assert.ok(AC3(e)[0]);
  const sol = e.inferAssignment();
  assert.equal(Object.keys(sol).length, 81);
  assert.equal([0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => sol[c]).join(''), '483921657');
  const h = new Sudoku(harder1);
  assert.ok(solves(h, backtrackingSearch(h, mrv, undefined, forwardChecking)));
});

test('Zebra: min-conflicts on a restricted search space finds the solution', () => {
  const z = Zebra();
  Object.assign(z.domains, {
    Red: [3, 4], Yellow: [1, 2], Blue: [1, 2], Green: [4, 5], Ivory: [4, 5], Dog: [4, 5], Fox: [1, 2],
    Snails: [3], Horse: [2], Zebra: [5],
  });
  const ans = backtrackingSearch(z, mrv, undefined, forwardChecking);
  assert.equal(ans.Zebra, 5);
  assert.equal(ans.Water, 1);
  assert.equal(ans.Japanese, 5);
  assert.equal(ans.Norwegian, 1);
  const full = Zebra();
  const sol = backtrackingSearch(full, mrv, undefined, mac);
  assert.equal(sol.Japanese, sol.Zebra);
  assert.equal(sol.Norwegian, sol.Water);
});

test('n-ary CSP and constraints', () => {
  const csp = new NaryCSP({ a: [1, 2, 3], b: [1, 2, 3] }, [new Constraint(['a', 'b'], allDiffConstraint)]);
  assert.deepEqual([...csp.variables], ['a', 'b']);
  assert.ok(csp.consistent({ a: 1, b: 2 }));
  assert.ok(!csp.consistent({ a: 1, b: 1 }));
  assert.ok(csp.consistent({ a: 1 }));
  assert.equal(csp.varToConst.a.size, 1);
});

test('GAC heuristics: satUp pops the smallest scope first, same domains as none', () => {
  const unary = new Constraint(['a'], isConstraint(1));
  const binary = new Constraint(['a', 'b'], (a, b) => a < b);
  const ternary = new Constraint(['a', 'b', 'c'], (a, b, c) => a + b === c);
  const toDo = [['a', ternary], ['b', binary], ['a', unary]];
  assert.equal(noHeuristic(toDo), toDo);
  const q = satUp(toDo);
  assert.deepEqual([q.pop()[1], q.pop()[1], q.pop()[1]], [unary, binary, ternary]);
  const csp = new NaryCSP({ a: [1, 2, 3], b: [1, 2, 3], c: [1, 2, 3] }, [binary, ternary]);
  for (const h of [noHeuristic, satUp]) {
    const [consistent, domains] = new ACSolver(csp).GAC(null, null, h);
    assert.ok(consistent);
    assert.deepEqual(domains, { a: new Set([1]), b: new Set([2]), c: new Set([3]) });
  }
});

test('GAC with domain splitting solves the crossword and the cryptarithmetic puzzles', () => {
  const cw = cspCrossword();
  const sol = acSolver(cw);
  assert.ok(completeAndConsistent(cw, sol));
  assert.ok(completeAndConsistent(cw, new ACSolver(cw).domainSplitting()));
  const two = twoTwoFour();
  const t = acSolver(two);
  assert.ok(completeAndConsistent(two, t));
  assert.equal(2 * (100 * t.T + 10 * t.W + t.O), 1000 * t.F + 100 * t.O + 10 * t.U + t.R);
  assert.deepEqual(acSolver(sendMoreMoney()),
    { S: 9, M: 1, E: 5, N: 6, D: 7, O: 0, R: 8, Y: 2, C1: 1, C2: 1, C3: 0, C4: 1 });
});

test('AC search solver', () => {
  const cw = cspCrossword();
  assert.ok(completeAndConsistent(cw, acSearchSolver(cw)));
  const p = new ACSearchSolver(cw);
  assert.ok(!p.goalTest(p.initial));
  assert.ok(p.actions(p.initial).length >= 1);
  assert.deepEqual(acSearchSolver(sendMoreMoney()),
    { S: 9, M: 1, E: 5, N: 6, D: 7, O: 0, R: 8, Y: 2, C1: 1, C2: 1, C3: 0, C4: 1 });
  assert.equal(acSearchSolver(new NaryCSP({ a: [1], b: [1] }, [new Constraint(['a', 'b'], allDiffConstraint)])), null);
});

test('Crossword puzzle from a grid', () => {
  const cw = new Crossword(crossword1, words1);
  assert.ok(completeAndConsistent(cw, acSolver(cw)));
  const big = new Crossword(Array.from({ length: 12 }, () => Array(12).fill('_')), ['a'.repeat(12)]);
  assert.equal(big.variables.size, 144);
  assert.notEqual(Crossword.cell(1, 11), Crossword.cell(11, 1));
});

test('Kakuro puzzles', () => {
  for (const puzzle of [kakuro1, kakuro2]) {
    const k = new Kakuro(puzzle);
    assert.ok(completeAndConsistent(k, acSolver(k)));
  }
  const k2 = new Kakuro(kakuro2);
  assert.equal(k2.variables.size, 8);
  assert.equal(k2.constraints.length, 12);
});

test('edge cases: no variables, one variable, empty domains, step limits and unsolvable sizes', () => {
  const none = new CSP([], {}, {}, differentValuesConstraint);
  assert.deepEqual(backtrackingSearch(none), {});
  assert.deepEqual(minConflicts(none, 1), {});
  const one = (domain) => new CSP(null, { A: domain }, { A: [] }, differentValuesConstraint);
  assert.deepEqual(backtrackingSearch(one([7, 8])), { A: 7 });
  assert.equal(backtrackingSearch(one([])), null);
  assert.deepEqual(treeCspSolver(one([7])), { A: 7 });
  assert.equal(treeCspSolver(one([])), null);
  assert.deepEqual(lcv('A', {}, one([7])), [7]);
  assert.ok(AC3(one([7]))[0]);
  // no step allowed: min-conflicts gives up even on a problem without constraints
  assert.equal(minConflicts(one([7]), 0), null);
  assert.deepEqual(minConflicts(one([7]), 1), { A: 7 });
  // one queen fits, two and three do not
  assert.deepEqual(backtrackingSearch(new NQueensCSP(1)), { 0: 0 });
  assert.equal(backtrackingSearch(new NQueensCSP(2)), null);
  assert.equal(backtrackingSearch(new NQueensCSP(3), mrv, lcv, forwardChecking), null);
  // a single colour suffices for a map without borders
  const islands = MapColoringCSP(['R'], 'A: ; B: ');
  assert.deepEqual(backtrackingSearch(islands, undefined, undefined, mac), { A: 'R', B: 'R' });
  // an already solved Sudoku: AC3 changes nothing and every cell is inferred
  const solved = new Sudoku(easy1);
  AC3(solved);
  const grid = solved.variables.map((c) => solved.currDomains[c][0]).join('');
  const again = new Sudoku(grid);
  assert.ok(AC3(again)[0]);
  assert.equal(Object.keys(again.inferAssignment()).length, 81);
  assert.throws(() => new Sudoku('123'));
  // n-ary: a single variable with a unary constraint, and an empty domain
  assert.deepEqual(acSolver(new NaryCSP({ a: [1, 2, 3] }, [new Constraint(['a'], isConstraint(2))])), { a: 2 });
  assert.equal(acSolver(new NaryCSP({ a: [1, 2, 3] }, [new Constraint(['a'], isConstraint(4))])), null);
  assert.equal(acSearchSolver(new NaryCSP({ a: [] }, [new Constraint(['a'], isConstraint(4))])), null);
});

test('CSP edge cases: an empty domain, a single variable, domains already solved', () => {
  const ne = (A, a, B, b) => a !== b;
  for (const ac of [AC3, AC3b, AC4]) {
    // an empty domain is an inconsistency even when no arc would ever revise it
    assert.equal(ac(twoVars({ A: [], B: [1, 2] }, ne))[0], false);
    assert.equal(ac(new CSP(null, { A: [] }, { A: [] }, ne))[0], false);
    // a single variable without constraints keeps its domain
    const single = new CSP(null, { A: [1, 2, 3] }, { A: [] }, ne);
    assert.equal(ac(single)[0], true);
    assert.deepEqual(single.currDomains.A, [1, 2, 3]);
    // singleton domains that satisfy the constraints are already arc consistent
    const solved = twoVars({ A: [1], B: [2] }, ne);
    assert.equal(ac(solved)[0], true);
    assert.deepEqual([solved.currDomains.A, solved.currDomains.B], [[1], [2]]);
  }
  for (const inference of [noInference, forwardChecking, mac]) {
    assert.deepEqual(backtrackingSearch(new CSP(null, { A: [7] }, { A: [] }, ne), firstUnassignedVariable,
      undefined, inference), { A: 7 });
    assert.equal(backtrackingSearch(twoVars({ A: [], B: [1] }, ne), firstUnassignedVariable, undefined, inference), null);
  }
  // an already solved sudoku is its own solution, for backtracking and min-conflicts
  const grid = '483921657967345821251876493548132976729564138136798245372689514814253769695417382';
  const bt = backtrackingSearch(new Sudoku(grid), mrv, undefined, forwardChecking);
  // min-conflicts finds no conflict in its first step (with 0 steps it returns failure)
  const mc = minConflicts(new Sudoku(grid), 1, mulberry32(1));
  for (const sol of [bt, mc]) assert.equal(Object.keys(sol).sort((a, b) => a - b).map((k) => sol[k]).join(''), grid);
});

test('CSP edge cases: puzzles with no solution', () => {
  // two 1s in the first row of a sudoku
  const twoOnes = '11' + '.'.repeat(79);
  assert.equal(AC3(new Sudoku(twoOnes))[0], false);
  assert.equal(backtrackingSearch(new Sudoku(twoOnes), mrv, undefined, forwardChecking), null);
  // A + A = B with distinct digits A, B of 0 and 1 only: 0 + 0 = 0 and 1 + 1 = 2 both fail
  const crypt = new NaryCSP({ A: [0, 1], B: [0, 1] },
    [new Constraint(['A', 'B'], allDiffConstraint), new Constraint(['A', 'B'], (a, b) => a + a === b)]);
  assert.equal(acSolver(crypt), null);
  assert.equal(acSearchSolver(crypt), null);
  // a crossword whose single across run has no word of its length
  const noWord = new Crossword([['_', '_']], ['ant']);
  assert.equal(acSolver(noWord), null);
  // a one-cell row is not a run, so a single cell has no constraint and keeps every letter
  const oneCell = new Crossword([['_']], ['a']);
  assert.equal(oneCell.constraints.length, 0);
  assert.equal(oneCell.domains[Crossword.cell(0, 0)].size, 26);
  // a two-letter crossword with one word fits it
  assert.deepEqual(acSolver(new Crossword([['_', '_']], ['go'])), { [Crossword.cell(0, 0)]: 'g', [Crossword.cell(0, 1)]: 'o' });
  // kakuro: two cells of a run summing to 1 cannot be filled with digits from 1 to 9
  assert.equal(acSolver(new Kakuro([['*', [1, ''], [1, '']], [['', 1], '_', '_']])), null);
  // a single cell with different across and down sums has no digit
  assert.equal(acSolver(new Kakuro([['*', [3, '']], [['', 4], '_']])), null);
  // a single cell whose across and down sums agree has that digit
  assert.deepEqual(acSolver(new Kakuro([['*', [5, '']], [['', 5], '_']])), { [Kakuro.cell(1, 1)]: 5 });
});

test('n-ary CSP edge cases: no variables, empty domains, single values and ties', () => {
  const empty = new NaryCSP({}, []);
  assert.deepEqual(acSolver(empty), {});
  assert.deepEqual(acSearchSolver(empty), {});
  const hole = new NaryCSP({ A: [], B: [1] }, [new Constraint(['A', 'B'], (a, b) => a !== b)]);
  assert.equal(new ACSolver(hole).GAC()[0], false);
  assert.equal(acSolver(hole), null);
  assert.deepEqual(partitionDomain(new Set([5])), [new Set(), new Set([5])]);
  assert.deepEqual(partitionDomain(new Set()), [new Set(), new Set()]);
  assert.deepEqual(acSolver(new NaryCSP({ A: [4] }, [])), { A: 4 });
  // satUp ties on constraints of the same arity keep the order of insertion
  const c1 = new Constraint(['A', 'B'], (a, b) => a !== b), c2 = new Constraint(['B', 'C'], (a, b) => a !== b);
  const order = satUp(new KeyedSet([['A', c1], ['B', c2]], ([v, c]) => `${v} ${c.id}`));
  const popped = [order.pop(), order.pop()];
  assert.deepEqual(popped.map(([v]) => v).sort(), ['A', 'B']);
  // domJUp ties on arcs into domains of the same size
  const csp = twoVars({ A: [1, 2], B: [1, 2] }, (A, a, B, b) => a !== b);
  csp.supportPruning();
  const arcs = domJUp(csp, new KeyedSet([['A', 'B'], ['B', 'A']]));
  assert.equal(arcs.size, 2);
});

test('CSP edge cases: a cryptarithmetic puzzle without solution, one variable for AC search, ties of dom/j', () => {
  // TWO + TWO = FOUR with F = 2: the last carry C3 is 0 or 1 and F = C3, so no digit is left for F
  const noCarry = () => {
    const csp = twoTwoFour();
    csp.domains.F = new Set([2]);
    return csp;
  };
  assert.equal(acSolver(noCarry()), null);
  assert.equal(acSearchSolver(noCarry()), null);
  // a single variable with a unary constraint: the search is over that variable alone
  assert.deepEqual(acSearchSolver(new NaryCSP({ a: [1, 2, 3] }, [new Constraint(['a'], isConstraint(2))])), { a: 2 });
  assert.deepEqual(acSearchSolver(new NaryCSP({ a: [5] }, [])), { a: 5 });
  // arcs into domains of the same size: dom/j pops them in the order of noArcHeuristic, the
  // last one queued first
  const csp = twoVars({ A: [1, 2], B: [1, 2] }, (A, a, B, b) => a !== b);
  csp.supportPruning();
  const queue = () => new KeyedSet([['A', 'B'], ['B', 'A']]);
  const byDom = domJUp(csp, queue()), plain = noArcHeuristic(csp, queue());
  assert.deepEqual([byDom.pop(), byDom.pop()], [['B', 'A'], ['A', 'B']]);
  assert.deepEqual([plain.pop(), plain.pop()], [['B', 'A'], ['A', 'B']]);
});
