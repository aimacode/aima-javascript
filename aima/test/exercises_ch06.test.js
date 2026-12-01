import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, CSP, AC3, AC3b, AC4, backtrackingSearch, mrv, lcv, forwardChecking, mac, minConflicts,
  treeCspSolver, MapColoringCSP, parseNeighbors, australiaCsp, differentValuesConstraint, Sudoku, easy1,
  Zebra, NaryCSP, Constraint, acSolver, cspCrossword, Crossword, crossword1, words1, twoTwoFour, revise,
} from '../csp.js';

/** Whether assignment is a complete solution of a binary CSP. */
function solves(csp, assignment) {
  return assignment !== null && csp.variables.every((v) => v in assignment) &&
    csp.variables.every((v) => csp.nconflicts(v, assignment[v], assignment) === 0);
}

/** A binary CSP from a list of variables, their domains and the binary constraints given as
 * [A, B, test(a, b)]; the constraint graph is built from the list. */
function binaryCsp(domains, constraints) {
  const neighbors = {}, rel = {};
  for (const v of Object.keys(domains)) neighbors[v] = [];
  for (const [A, B, f] of constraints) {
    neighbors[A].push(B);
    neighbors[B].push(A);
    rel[`${A}\u0000${B}`] = f;
    rel[`${B}\u0000${A}`] = (b, a) => f(a, b);
  }
  return new CSP(null, domains, neighbors, (A, a, B, b) => rel[`${A}\u0000${B}`](a, b));
}

/** Every solution of a binary CSP, by exhaustive backtracking. */
function allSolutions(csp) {
  const out = [], a = {};
  const go = (i) => {
    if (i === csp.variables.length) { out.push({ ...a }); return; }
    const v = csp.variables[i];
    for (const val of csp.domains[v]) {
      if (csp.nconflicts(v, val, a) === 0) { a[v] = val; go(i + 1); delete a[v]; }
    }
  };
  go(0);
  return out;
}

/** The binary hidden-variable encoding of an n-ary CSP: an all-different constraint becomes
 * pairwise differences, any other constraint of three or more variables a hidden variable whose
 * values are its satisfying tuples, linked to each variable of the scope by projection. */
function binarize(nary) {
  const domains = {}, constraints = [];
  for (const v of nary.variables) domains[v] = [...nary.domains[v]];
  nary.constraints.forEach((con, i) => {
    const s = con.scope;
    if (con.condition.name === 'allDiffConstraint') {
      for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) constraints.push([s[a], s[b], (x, y) => x !== y]);
    } else if (s.length === 1) {
      domains[s[0]] = domains[s[0]].filter((x) => con.condition(x));
    } else if (s.length === 2) {
      constraints.push([s[0], s[1], (x, y) => con.condition(x, y)]);
    } else {
      let tuples = [[]];
      for (const v of s) tuples = tuples.flatMap((t) => domains[v].map((x) => [...t, x]));
      const h = `H${i}`;
      domains[h] = tuples.filter((t) => con.condition(...t));
      s.forEach((v, k) => constraints.push([h, v, (t, x) => t[k] === x]));
    }
  });
  return binaryCsp(domains, constraints);
}

// 6-Constraint-Satisfaction-Problems/ex_1
test('ch06_ex1: colourings of Australia, none with 2 colours, some with 3 and 4', () => {
  const count = (k) => {
    const csp = australiaCsp();
    let n = 0;
    const colors = 'RGBY'.slice(0, k);
    const go = (i, a) => {
      if (i === csp.variables.length) { if (solves(csp, a)) n++; return; }
      for (const c of colors) go(i + 1, { ...a, [csp.variables[i]]: c });
    };
    go(0, {});
    return n;
  };
  const counts = [2, 3, 4].map(count);
  assert.equal(counts[0], 0);
  assert.ok(counts[1] > 0 && counts[2] > counts[1]);
  const au = (colors) => MapColoringCSP(colors, australiaCsp().neighbors);
  assert.equal(backtrackingSearch(au([...'RG'])), null);
  for (const colors of [[...'RGB'], [...'RGBY']]) {
    const csp = au(colors);
    assert.ok(solves(csp, backtrackingSearch(csp, mrv, lcv, forwardChecking)));
  }
});

/** k knights on an n x n board, none attacking another; the knights are ordered by square. */
function knightsCsp(n, k) {
  const squares = [...Array(n * n).keys()];
  const attacks = (a, b) => {
    const dr = Math.abs(Math.floor(a / n) - Math.floor(b / n)), dc = Math.abs((a % n) - (b % n));
    return (dr === 1 && dc === 2) || (dr === 2 && dc === 1);
  };
  const domains = {}, constraints = [];
  for (let i = 0; i < k; i++) domains[`K${i}`] = squares;
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) constraints.push([`K${i}`, `K${j}`, (a, b) => a < b && !attacks(a, b)]);
  }
  return [binaryCsp(domains, constraints), attacks];
}

// 6-Constraint-Satisfaction-Problems/ex_2
test('ch06_ex2: k knights fit exactly up to the brute-force bound', () => {
  const bounds = [];
  for (const n of [2, 3, 4]) {
    const [, attacks] = knightsCsp(n, 1);
    let best = 0;
    for (let mask = 0; mask < 1 << (n * n); mask++) {
      const set = [...Array(n * n).keys()].filter((s) => mask & (1 << s));
      if (set.length > best && set.every((a) => set.every((b) => !attacks(a, b)))) best = set.length;
    }
    const [ok] = knightsCsp(n, best);
    const sol = backtrackingSearch(ok, undefined, undefined, forwardChecking);
    assert.ok(solves(ok, sol));
    const placed = Object.values(sol);
    assert.ok(placed.every((a) => placed.every((b) => !attacks(a, b))));
    assert.equal(backtrackingSearch(knightsCsp(n, best + 1)[0], undefined, undefined, forwardChecking), null);
    bounds.push(best);
  }
  // ceil(n^2 / 2) for n >= 3, and all 4 squares for n = 2, as in the community answer
  assert.deepEqual(bounds, [4, 5, 8]);
});

// 6-Constraint-Satisfaction-Problems/ex_3
test('ch06_ex3: crosswords filled with dictionary words that agree where they cross', () => {
  // word level: the binary encoding of the small crossword, solved by backtracking
  const cw = cspCrossword();
  const csp = binarize(cw);
  const sol = backtrackingSearch(csp, mrv, undefined, forwardChecking);
  assert.ok(solves(csp, sol));
  for (const v of cw.variables) assert.ok(cw.domains[v].has(sol[v]));
  assert.ok(cw.consistent(sol));
  // letter level: every run across and down spells a word of the dictionary
  const grid = new Crossword(crossword1, words1);
  const letters = acSolver(grid);
  const word = (cells) => cells.map(([i, j]) => letters[Crossword.cell(i, j)]).join('');
  const runs = [];
  const collect = (len, at) => {
    for (let i = 0; i < len.rows; i++) {
      let run = [];
      for (let j = 0; j <= len.cols; j++) {
        if (j < len.cols && crossword1[at(i, j)[0]][at(i, j)[1]] === '_') run.push(at(i, j));
        else { if (run.length > 1) runs.push(run); run = []; }
      }
    }
  };
  collect({ rows: 6, cols: 5 }, (i, j) => [i, j]);
  collect({ rows: 5, cols: 6 }, (i, j) => [j, i]);
  assert.ok(runs.length >= 4);
  for (const run of runs) assert.ok(words1.includes(word(run)), word(run));
});

// 6-Constraint-Satisfaction-Problems/ex_4
test('ch06_ex4: floor planning, class scheduling and Hamiltonian tours as CSPs', () => {
  // floor planning: rooms w x h placed by their corner on a W x H plot, without overlapping
  const plan = (W, H, rooms) => {
    const domains = {}, constraints = [];
    rooms.forEach(([w, h], i) => {
      domains[`R${i}`] = [];
      for (let x = 0; x + w <= W; x++) for (let y = 0; y + h <= H; y++) domains[`R${i}`].push([x, y]);
    });
    rooms.forEach(([w1, h1], i) => rooms.forEach(([w2, h2], j) => {
      if (i < j) {
        constraints.push([`R${i}`, `R${j}`, ([x1, y1], [x2, y2]) =>
          x1 + w1 <= x2 || x2 + w2 <= x1 || y1 + h1 <= y2 || y2 + h2 <= y1]);
      }
    }));
    return binaryCsp(domains, constraints);
  };
  const house = plan(4, 3, [[2, 2], [2, 2], [4, 1]]);
  assert.ok(solves(house, backtrackingSearch(house, mrv, undefined, forwardChecking)));
  assert.equal(backtrackingSearch(plan(3, 3, [[2, 2], [2, 2]]), mrv, undefined, forwardChecking), null);
  // class scheduling: each class gets a [time, room]; one class per slot, a professor teaches one at a time
  const schedule = (teachers, times, rooms) => {
    const slots = times.flatMap((t) => rooms.map((r) => [t, r]));
    const domains = {}, constraints = [];
    teachers.forEach((_, i) => { domains[`C${i}`] = slots; });
    teachers.forEach((p, i) => teachers.forEach((q, j) => {
      if (i < j) constraints.push([`C${i}`, `C${j}`, (a, b) => a !== b && (p !== q || a[0] !== b[0])]);
    }));
    return binaryCsp(domains, constraints);
  };
  const week = schedule(['P1', 'P1', 'P2', 'P2', 'P3'], [9, 10], ['r1', 'r2', 'r3']);
  assert.ok(solves(week, backtrackingSearch(week, mrv, undefined, forwardChecking)));
  assert.equal(backtrackingSearch(schedule(['P1', 'P1', 'P1'], [9, 10], ['r1', 'r2'])), null);
  // Hamiltonian tour: position i of the tour holds a city, consecutive positions are connected
  const tour = (graph) => {
    const nb = parseNeighbors(graph), cities = Object.keys(nb), n = cities.length;
    const domains = {}, constraints = [];
    cities.forEach((_, i) => { domains[`P${i}`] = i === 0 ? [cities[0]] : cities; });
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const consecutive = j === i + 1 || (i === 0 && j === n - 1);
        constraints.push([`P${i}`, `P${j}`, (a, b) => a !== b && (!consecutive || nb[a].includes(b))]);
      }
    }
    return binaryCsp(domains, constraints);
  };
  const ring = tour('A: B E; B: C D; C: D; D: E');
  assert.ok(solves(ring, backtrackingSearch(ring, undefined, undefined, forwardChecking)));
  assert.equal(backtrackingSearch(tour('A: B C D; B: C')), null); // D hangs on A alone
});

// 6-Constraint-Satisfaction-Problems/ex_5
test('ch06_ex5: TWO + TWO = FOUR by backtracking with forward checking, MRV and LCV', () => {
  const nary = twoTwoFour();
  const csp = binarize(nary);
  const sol = backtrackingSearch(csp, mrv, lcv, forwardChecking);
  assert.ok(solves(csp, sol));
  const L = ['T', 'W', 'O', 'F', 'U', 'R'];
  assert.equal(new Set(L.map((v) => sol[v])).size, 6);
  const { T, W, O, F, U, R } = sol;
  assert.equal(2 * (100 * T + 10 * W + O), 1000 * F + 100 * O + 10 * U + R);
  assert.ok(T > 0 && F > 0);
  // the puzzle has 7 solutions, among them 734 + 734 = 1468, as in the community answer
  const solutions = [];
  for (let two = 100; two < 1000; two++) {
    const [t, w, o] = [...String(two)].map(Number), four = String(2 * two);
    if (four.length !== 4) continue;
    const [f, o2, u, r] = [...four].map(Number);
    if (o2 === o && new Set([t, w, o, f, u, r]).size === 6) solutions.push(two);
  }
  assert.deepEqual(solutions, [734, 765, 836, 846, 867, 928, 938]);
  assert.ok(solutions.includes(100 * T + 10 * W + O));
});

// 6-Constraint-Satisfaction-Problems/ex_6
test('ch06_ex6: binarising A + B = C keeps the solutions of the n-ary CSP', () => {
  const d = [0, 1, 2, 3];
  const nary = new NaryCSP({ A: d, B: d, C: d }, [new Constraint(['A', 'B', 'C'], (a, b, c) => a + b === c)]);
  const expected = [];
  for (const a of d) for (const b of d) for (const c of d) if (nary.consistent({ A: a, B: b, C: c })) expected.push(`${a}${b}${c}`);
  const projected = allSolutions(binarize(nary)).map((s) => `${s.A}${s.B}${s.C}`);
  assert.deepEqual(projected.sort(), expected.sort());
  assert.equal(expected.length, 10);
});

// 6-Constraint-Satisfaction-Problems/ex_7
test('ch06_ex7: the zebra puzzle has one solution', () => {
  const sol = backtrackingSearch(Zebra(), mrv, undefined, mac);
  assert.ok(solves(Zebra(), sol));
  // the Japanese owns the zebra and the Norwegian drinks water, as in the community answer
  assert.ok(sol.Zebra === sol.Japanese && sol.Japanese === 5);
  assert.ok(sol.Water === sol.Norwegian && sol.Norwegian === 1 && sol.Blue === 2);
  // any other solution differs in some variable, so it would be found with that value removed
  for (const v of Zebra().variables) {
    const z = Zebra();
    z.domains[v] = z.domains[v].filter((x) => x !== sol[v]);
    if (z.domains[v].length) assert.equal(backtrackingSearch(z, mrv, undefined, mac), null, v);
  }
});

/** Conflict-directed backjumping with a fixed variable order and the domain order of values;
 * return [solution or null, number of assignments made]. */
function conflictDirectedBackjumping(csp, order) {
  const assignment = {};
  let nodes = 0;
  const solve = (i) => {
    if (i === order.length) return { solution: { ...assignment } };
    const v = order[i], conflicts = new Set();
    for (const val of csp.domains[v]) {
      const culprit = order.slice(0, i).find((u) => csp.neighbors[v].includes(u) && !csp.constraints(v, val, u, assignment[u]));
      if (culprit !== undefined) { conflicts.add(culprit); continue; }
      assignment[v] = val;
      nodes++;
      const r = solve(i + 1);
      delete assignment[v];
      if (r.solution) return r;
      if (!r.conflicts.has(v)) return r; // jump back over v
      for (const u of r.conflicts) if (u !== v) conflicts.add(u);
    }
    return { conflicts };
  };
  const r = solve(0);
  return [r.solution || null, nodes];
}

// 6-Constraint-Satisfaction-Problems/ex_8
test('ch06_ex8: conflict-directed backjumping colours the graph with no more assignments than backtracking', () => {
  const graph = 'A1: A2 H; A2: A3 H; A3: A4 H; A4: H; H: T; T: F1 F2';
  const order = ['A1', 'H', 'A4', 'F1', 'A2', 'F2', 'A3', 'T'];
  const csp = MapColoringCSP([...'RGB'], graph);
  const [sol, nodes] = conflictDirectedBackjumping(csp, order);
  assert.ok(solves(csp, sol));
  const bt = MapColoringCSP([...'RGB'], graph);
  const inOrder = (a) => order.find((v) => !(v in a));
  assert.ok(solves(bt, backtrackingSearch(bt, inOrder)));
  assert.ok(nodes <= bt.nassigns);
  // with two colours the odd cycle A1 A2 H has no colouring
  assert.equal(conflictDirectedBackjumping(MapColoringCSP([...'RG'], graph), order)[0], null);
});

/** A random planar map: n points in the unit square, each step joins a random point to its
 * nearest point not yet joined whose segment crosses no other, until no join is possible. */
function randomPlanarMap(n, rng) {
  const pts = Array.from({ length: n }, () => [rng(), rng()]);
  const edges = [];
  const cross = ([a, b], [c, d]) => {
    if (a === c || a === d || b === c || b === d) return false;
    const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
    const [A, B, C, D] = [pts[a], pts[b], pts[c], pts[d]];
    return o(A, B, C) !== o(A, B, D) && o(C, D, A) !== o(C, D, B);
  };
  const joined = (a, b) => edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const candidate = (x) => [...Array(n).keys()]
    .filter((y) => y !== x && !joined(x, y) && !edges.some((e) => cross(e, [x, y])))
    .sort((p, q) => Math.hypot(pts[p][0] - pts[x][0], pts[p][1] - pts[x][1]) -
      Math.hypot(pts[q][0] - pts[x][0], pts[q][1] - pts[x][1]))[0];
  for (;;) {
    const open = [...Array(n).keys()].filter((x) => candidate(x) !== undefined);
    if (!open.length) break;
    const x = open[Math.floor(rng() * open.length)];
    edges.push([x, candidate(x)]);
  }
  const neighbors = {};
  for (let i = 0; i < n; i++) neighbors[`R${i}`] = [];
  for (const [a, b] of edges) { neighbors[`R${a}`].push(`R${b}`); neighbors[`R${b}`].push(`R${a}`); }
  return neighbors;
}

// 6-Constraint-Satisfaction-Problems/ex_10
test('ch06_ex10: on random planar maps every solver 4-colours and the complete ones agree on 3 colours', () => {
  const rng = mulberry32(10);
  for (let i = 0; i < 4; i++) {
    const map = randomPlanarMap(10, rng);
    const make = (k) => MapColoringCSP([...'RGBY'].slice(0, k), map);
    for (const solve of [(c) => minConflicts(c, 10000, rng), (c) => backtrackingSearch(c),
      (c) => backtrackingSearch(c, undefined, undefined, forwardChecking), (c) => backtrackingSearch(c, undefined, undefined, mac)]) {
      const c = make(4);
      assert.ok(solves(c, solve(c)));
    }
    const three = [() => backtrackingSearch(make(3)), () => backtrackingSearch(make(3), undefined, undefined, forwardChecking),
      () => backtrackingSearch(make(3), undefined, undefined, mac)].map((f) => f() !== null);
    assert.ok(three.every((x) => x === three[0]));
  }
});

/** The domains of Australia after the assignment and the revisions in the order of the
 * community answer of exercises 6.11 and 6.12. */
function reviseInOrder(assignment) {
  const au = australiaCsp();
  for (const [v, x] of Object.entries(assignment)) au.suppose(v, x);
  for (const [xi, xj] of [['SA', 'WA'], ['SA', 'V'], ['NT', 'WA'], ['NT', 'SA'], ['NSW', 'V'], ['NSW', 'SA'],
    ['Q', 'SA'], ['Q', 'NT'], ['Q', 'NSW']]) revise(au, xi, xj, []);
  return Object.fromEntries(au.variables.map((v) => [v, au.currDomains[v].join('')]));
}

// 6-Constraint-Satisfaction-Problems/ex_11
test('ch06_ex11: AC-3 detects that WA = green, V = red cannot be completed', () => {
  const au = australiaCsp();
  assert.equal(AC3(au, null, au.suppose('WA', 'G').concat(au.suppose('V', 'R')))[0], false);
  // as in the community answer: the revisions in the order of the answer empty Q
  assert.deepEqual(reviseInOrder({ WA: 'G', V: 'R' }), { SA: 'B', WA: 'G', NT: 'R', Q: '', NSW: 'G', V: 'R', T: 'RGB' });
});

// 6-Constraint-Satisfaction-Problems/ex_12
test('ch06_ex12: AC-3 detects that WA = red, V = blue cannot be completed', () => {
  const au = australiaCsp();
  assert.equal(AC3(au, null, au.suppose('WA', 'R').concat(au.suppose('V', 'B')))[0], false);
  // as in the community answer: the revisions in the order of the answer empty Q
  assert.deepEqual(reviseInOrder({ WA: 'R', V: 'B' }), { SA: 'G', WA: 'R', NT: 'B', Q: '', NSW: 'R', V: 'B', T: 'RGB' });
});

/** A seeded random binary CSP with symmetric constraints. */
function randomBinaryCsp(rng, n = 6, d = 4, density = 0.5, tightness = 0.7) {
  const domains = {}, constraints = [];
  for (let i = 0; i < n; i++) domains[`X${i}`] = [...Array(d).keys()];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (rng() >= density) continue;
      const allowed = new Set();
      for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) if (rng() >= tightness) allowed.add(`${a},${b}`);
      constraints.push([`X${i}`, `X${j}`, (a, b) => allowed.has(`${a},${b}`)]);
    }
  }
  return () => binaryCsp(domains, constraints);
}

// 6-Constraint-Satisfaction-Problems/ex_14
test('ch06_ex14: AC-4 prunes the same domains as AC-3 and AC-3b', () => {
  const rng = mulberry32(14);
  const norm = (csp) => JSON.stringify(csp.variables.map((v) => [...csp.currDomains[v]].sort()));
  let wipeouts = 0;
  const checks = [0, 0, 0];
  for (let i = 0; i < 40; i++) {
    const make = randomBinaryCsp(rng);
    const results = [AC3, AC3b, AC4].map((ac, k) => { const c = make(); const [ok, n] = ac(c); checks[k] += n; return [ok, ok ? norm(c) : null]; });
    assert.deepEqual(results[1], results[0]);
    assert.deepEqual(results[2], results[0]);
    if (!results[0][0]) wipeouts++;
  }
  assert.ok(wipeouts > 0 && wipeouts < 40, String(wipeouts));
  // aima-python counts 2612, 1450 and 7036 consistency checks on 30 CSPs drawn with its generator (the
  // community answer, 2616, 1467 and 7026, with another queue order): AC-3b needs the fewest and AC-4
  // the most, as here
  assert.ok(checks[1] < checks[0] && checks[0] < checks[2], String(checks));
});

// 6-Constraint-Satisfaction-Problems/ex_15
test('ch06_ex15: the tree solver needs the arc consistency from the leaves up', () => {
  const chain = () => new CSP(['A', 'B', 'C'], { A: [1, 2], B: [1, 2], C: [2] },
    { A: ['B'], B: ['A', 'C'], C: ['B'] }, differentValuesConstraint);
  const sol = treeCspSolver(chain());
  assert.ok(solves(chain(), sol));
  // root to leaf only: the first value consistent with the parent, no backward consistency
  const naive = (csp) => {
    const a = {};
    for (const v of csp.variables) {
      const val = csp.domains[v].find((x) => csp.nconflicts(v, x, a) === 0);
      if (val === undefined) return null;
      a[v] = val;
    }
    return a;
  };
  assert.equal(naive(chain()), null);
  // the chain of the community answer, as in the community answer
  const answerChain = () => new CSP(['A', 'B', 'C'], { A: [2, 1], B: [1, 2], C: [1] },
    { A: ['B'], B: ['A', 'C'], C: ['B'] }, differentValuesConstraint);
  assert.equal(naive(answerChain()), null);
  assert.deepEqual(treeCspSolver(answerChain()), { A: 1, B: 2, C: 1 });
});

// 6-Constraint-Satisfaction-Problems/ex_16
test('ch06_ex16: min-conflicts on the easy Sudoku keeps the given cells', () => {
  const s = new Sudoku(easy1);
  const sol = minConflicts(s, 300, mulberry32(16));
  if (sol !== null) assert.ok(solves(s, sol));
  const current = sol || s.current;
  for (let c = 0; c < 81; c++) if (easy1[c] !== '.') assert.equal(current[c], easy1[c]);
  // 32 given squares, as in the community answer (whose runs depend on Python's generator)
  assert.equal([...easy1].filter((c) => c !== '.').length, 32);
});

/** Whether the graph restricted to the vertices not in removed has no cycle (union-find). */
function isForest(neighbors, removed = new Set()) {
  const parent = {};
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const v of Object.keys(neighbors)) parent[v] = v;
  for (const [a, ns] of Object.entries(neighbors)) {
    for (const b of ns) {
      if (a >= b || removed.has(a) || removed.has(b)) continue;
      if (find(a) === find(b)) return false;
      parent[find(a)] = find(b);
    }
  }
  return true;
}

/** The subsets of xs of size k. */
function* subsets(xs, k, start = 0) {
  if (k === 0) { yield []; return; }
  for (let i = start; i <= xs.length - k; i++) for (const s of subsets(xs, k - 1, i + 1)) yield [xs[i], ...s];
}

/** A minimal cycle cutset, trying the subsets of size 0, 1, ..., k in turn (O(n^k)). */
function cycleCutset(neighbors) {
  const vs = Object.keys(neighbors);
  for (let k = 0; k <= vs.length; k++) for (const s of subsets(vs, k)) if (isForest(neighbors, new Set(s))) return s;
  return vs;
}

// 6-Constraint-Satisfaction-Problems/ex_19
test('ch06_ex19: a minimal cycle cutset leaves a forest, and fixing it the tree solver finishes', () => {
  const graphs = ['SA: WA NT Q NSW V; NT: WA Q; NSW: Q V; T: ', 'A: B; B: C; C: D; D: E; E: A',
    'A: B C D; B: C D; C: D', 'A: B C; B: C; C: D E; D: E', 'A: B; B: C; D: '];
  for (const g of graphs) {
    const nb = parseNeighbors(g);
    const cut = cycleCutset(nb);
    assert.ok(isForest(nb, new Set(cut)));
    // brute force over every subset: none smaller works
    const vs = Object.keys(nb);
    let min = vs.length;
    for (let mask = 0; mask < 1 << vs.length; mask++) {
      const s = vs.filter((_, i) => mask & (1 << i));
      if (s.length < min && isForest(nb, new Set(s))) min = s.length;
    }
    assert.equal(cut.length, min, g);
  }
  // cutset conditioning on Australia: fix SA, the rest is a forest solved by the tree solver
  const nb = parseNeighbors(graphs[0]);
  assert.deepEqual(cycleCutset(nb), ['SA']);
  // as in the community answer: Australia, the complete graph on 5 vertices, two disjoint triangles
  assert.deepEqual([graphs[0], 'A: B C D E; B: C D E; C: D E; D: E', 'A: B C; B: C; D: E F; E: F']
    .map((g) => cycleCutset(parseNeighbors(g)).length), [1, 3, 2]);
  const rest = {};
  for (const v of Object.keys(nb)) if (v !== 'SA') rest[v] = nb[v].filter((w) => w !== 'SA');
  const domains = {};
  for (const v of Object.keys(rest)) domains[v] = [...'GB']; // SA = R removes red from its neighbours
  const tree = new CSP(['WA', 'NT', 'Q', 'NSW', 'V'], domains, rest, differentValuesConstraint);
  const sol = treeCspSolver(tree);
  assert.ok(solves(australiaCsp(), { ...sol, SA: 'R', T: 'G' }));
});

/** Domino tiling with the squares as variables: the value of a square is the square its
 * domino also covers, and two adjacent squares agree on whether they share a domino. */
function tiling(squares) {
  const key = ([r, c]) => `${r},${c}`, set = new Set(squares.map(key));
  const domains = {}, neighbors = {};
  for (const [r, c] of squares) {
    const ns = [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]].map(key).filter((k) => set.has(k));
    domains[key([r, c])] = ns;
    neighbors[key([r, c])] = ns;
  }
  return new CSP(null, domains, neighbors, (A, a, B, b) => (a === B) === (b === A));
}

const board = (rows, cols, missing = []) => {
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!missing.some(([x, y]) => x === r && y === c)) out.push([r, c]);
  return out;
};

// 6-Constraint-Satisfaction-Problems/ex_20
test('ch06_ex20: domino tiling with the squares as variables', () => {
  const b = tiling(board(2, 5));
  const sol = backtrackingSearch(b, mrv, undefined, forwardChecking);
  assert.ok(solves(b, sol));
  for (const [s, t] of Object.entries(sol)) assert.equal(sol[t], s);
  // two opposite corners removed leave more squares of one colour than of the other
  assert.equal(backtrackingSearch(tiling(board(4, 4, [[0, 0], [3, 3]])), mrv, undefined, forwardChecking), null);
  // six squares in a row: the constraint graph is a path, a tree, and the tree solver tiles it
  const row = tiling(board(1, 6));
  assert.ok(isForest(row.neighbors));
  assert.ok(solves(row, treeCspSolver(row)));
  assert.ok(!isForest(tiling(board(2, 3)).neighbors));
  // as in the community answer: 8 tilings of the 2x5 board, the only tiling of the row of 6 squares,
  // and none of the T of 4 squares
  assert.equal(allSolutions(tiling(board(2, 5))).length, 8);
  assert.deepEqual(allSolutions(tiling(board(1, 6))), [treeCspSolver(tiling(board(1, 6)))]);
  assert.deepEqual(treeCspSolver(tiling(board(1, 6))), Object.fromEntries([0, 1, 2, 3, 4, 5].map((c) => [`0,${c}`, `0,${c ^ 1}`])));
  assert.deepEqual(allSolutions(tiling([[0, 0], [0, 1], [0, 2], [1, 1]])), []);
  // a 2x4 board without two opposite corners has 2 squares of one color and 4 of the other
  assert.equal(backtrackingSearch(tiling(board(2, 4, [[0, 0], [1, 3]])), undefined, undefined, forwardChecking), null);
});
