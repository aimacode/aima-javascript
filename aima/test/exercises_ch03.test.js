import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, stateKey, Problem, Node, Graph, UndirectedGraph, GraphProblem, romaniaMap, EightPuzzle,
  PourProblem, TravelingSalesman, distance, breadthFirstTreeSearch, breadthFirstGraphSearch,
  depthFirstGraphSearch, depthLimitedSearch, iterativeDeepeningSearch, bidirectionalBreadthFirstSearch,
  NQueensProblem, uniformCostSearch, bestFirstGraphSearch, greedyBestFirstGraphSearch, astarSearch, recursiveBestFirstSearch,
} from '../search.js';
import { PriorityQueue } from '../utils.js';

// Exercise tests of chapter 3 (Solving Problems by Searching).

/** Run fn while counting (and optionally recording) the nodes expanded by any search. */
function expansions(fn, record = null) {
  const original = Node.prototype.expand;
  let count = 0;
  Node.prototype.expand = function (problem) { count++; if (record) record.push(this); return original.call(this, problem); };
  try { return [fn(), count]; } finally { Node.prototype.expand = original; }
}

const goal8 = [1, 2, 3, 4, 5, 6, 7, 8, 0];

/** The Manhattan distance of the 8-puzzle tiles from their goal squares. */
function manhattan(state) {
  let d = 0;
  state.forEach((t, i) => {
    if (t !== 0) { const g = goal8.indexOf(t); d += Math.abs((i % 3) - (g % 3)) + Math.abs(Math.floor(i / 3) - Math.floor(g / 3)); }
  });
  return d;
}
const misplaced = (state) => state.filter((t, i) => t !== 0 && t !== goal8[i]).length;

/** 8-puzzle instances made by n random moves from the goal (solvable by construction). */
function randomPuzzles(count, moves, seedValue) {
  const rng = mulberry32(seedValue), p = new EightPuzzle(goal8), out = [];
  while (out.length < count) {
    let s = goal8;
    for (let i = 0; i < moves; i++) { const as = p.actions(s); s = p.result(s, as[Math.floor(rng() * as.length)]); }
    if (!out.some((x) => stateKey(x) === stateKey(s))) out.push(s);
  }
  return out;
}

/** Solvable 8-puzzle instances drawn uniformly (deep on average). */
function randomSolvable(count, seedValue) {
  const rng = mulberry32(seedValue), p = new EightPuzzle(goal8), out = [];
  while (out.length < count) {
    const s = [...goal8];
    for (let i = 8; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; }
    if (p.checkSolvability(s)) out.push(s);
  }
  return out;
}

/** Brute-force reachable set from the 8-puzzle goal, states as strings. */
function reachableFromGoal() {
  const moves = (b) => [b % 3 ? b - 1 : -1, b % 3 < 2 ? b + 1 : -1, b - 3, b + 3].filter((n) => n >= 0 && n < 9);
  const start = goal8.join(''), seen = new Set([start]), queue = [start];
  for (let h = 0; h < queue.length; h++) {
    const s = queue[h], b = s.indexOf('0');
    for (const n of moves(b)) {
      const a = s.split('');
      [a[b], a[n]] = [a[n], a[b]];
      const t = a.join('');
      if (!seen.has(t)) { seen.add(t); queue.push(t); }
    }
  }
  return seen;
}

/** The states reachable from the initial state of the problem, as stateKey strings. */
function reachableStates(problem) {
  const seen = new Set([stateKey(problem.initial)]), frontier = [problem.initial];
  while (frontier.length) {
    const s = frontier.pop();
    for (const a of problem.actions(s)) {
      const t = problem.result(s, a);
      if (!seen.has(stateKey(t))) { seen.add(stateKey(t)); frontier.push(t); }
    }
  }
  return seen;
}

/** Run fn on a copy of the problem that counts the states it generates (calls to result). */
function generated(problem, fn) {
  let count = 0;
  const counted = Object.create(problem);
  counted.result = (state, action) => { count++; return problem.result(state, action); };
  fn(counted);
  return count;
}

// 3-Solving-Problems-By-Searching/ex_2
test('ch03_ex2: the sequence-rewriting puzzle', () => {
  // the equalities used left to right (and AB = BC both ways), so a sequence never grows
  const rules = [['AC', 'E'], ['AB', 'BC'], ['BB', 'E'], ['BC', 'AB']];
  class Rewriting extends Problem {
    actions(s) {
      const acts = [];
      for (const [from, to] of rules) for (let i = s.indexOf(from); i >= 0; i = s.indexOf(from, i + 1)) acts.push([i, from, to]);
      for (let i = 0; i + 1 < s.length; i++) if (s[i] === 'E') acts.push([i, 'E' + s[i + 1], s[i + 1]]);
      return acts;
    }
    result(s, [i, from, to]) { return s.slice(0, i) + to + s.slice(i + from.length); }
  }
  const p = new Rewriting('ABBC', 'E');
  const node = breadthFirstGraphSearch(p);
  assert.deepEqual(node.pathStates(), ['ABBC', 'AEC', 'AC', 'E']);
  for (const n of node.path().slice(1)) {
    assert.ok(p.actions(n.parent.state).some((a) => p.result(n.parent.state, a) === n.state));
  }
  // the space reachable from ABABAECCEC is finite and does not contain E
  assert.equal(breadthFirstGraphSearch(new Rewriting('ABABAECCEC', 'E')), null);
  // as in the community answer: with the equalities used left to right only, 58 strings are reachable
  class LeftToRight extends Rewriting {
    actions(s) { return super.actions(s).filter(([, from]) => from !== 'BC'); }
  }
  assert.equal(reachableStates(new LeftToRight('ABABAECCEC', 'E')).size, 58);
  // painting a row of 3 floor squares, where a painted square cannot be entered again: from an end the
  // squares are painted along a Hamiltonian path (2|F| - 1 = 5 actions), from the middle there is none
  // and the optimal solution takes 6 actions, as in the community answer; a disconnected floor has no solution
  class Painting extends Problem {
    constructor(initial, floor) { super(initial); this.floor = floor; }
    actions([p, painted]) {
      return [...(painted.includes(p) ? [] : ['Paint']), ...[p - 1, p + 1].filter((q) => this.floor.includes(q) && !painted.includes(q))];
    }
    result([p, painted], a) { return a === 'Paint' ? [p, [...painted, p].sort()] : [a, painted]; }
    goalTest([, painted]) { return painted.length === this.floor.length; }
  }
  const steps = (p) => breadthFirstGraphSearch(p)?.depth ?? null;
  assert.equal(steps(new Painting([0, []], [0, 1, 2])), 5);
  assert.equal(steps(new Painting([1, []], [0, 1, 2])), 6);
  assert.equal(steps(new Painting([0, []], [0, 2])), null);
});

// 3-Solving-Problems-By-Searching/ex_3
test('ch03_ex3: maze, cell formulation versus turning points', () => {
  const maze = [
    '#########',
    '#.......#',
    '#.#####.#',
    '#.#...#.#',
    '#.#.#.#..',
    '#...#...#',
    '#########',
  ];
  const open = (x, y) => y >= 0 && y < maze.length && x >= 0 && x < maze[0].length && maze[y][x] === '.';
  const dirs = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  const start = [3, 3], exit = [8, 4];
  class Cells extends Problem {
    actions([x, y]) { return Object.keys(dirs).filter((d) => open(x + dirs[d][0], y + dirs[d][1])); }
    result([x, y], d) { return [x + dirs[d][0], y + dirs[d][1]]; }
  }
  // a turning point is a cell that is not the middle of a straight corridor
  const cells = [];
  maze.forEach((row, y) => [...row].forEach((c, x) => { if (c === '.') cells.push([x, y]); }));
  const straight = ([x, y]) => {
    const n = Object.keys(dirs).filter((d) => open(x + dirs[d][0], y + dirs[d][1]));
    return n.length === 2 && (n.join() === 'N,S' || n.join() === 'E,W');
  };
  const isPoint = (c) => !straight(c) || stateKey(c) === stateKey(start) || stateKey(c) === stateKey(exit);
  const points = cells.filter(isPoint);
  const graph = new Graph();
  for (const [x, y] of points) {
    for (const [dx, dy] of Object.values(dirs)) {
      let cx = x + dx, cy = y + dy, d = 1;
      if (!open(cx, cy)) continue;
      while (!isPoint([cx, cy])) { cx += dx; cy += dy; d++; }
      graph.connect1(String([x, y]), String([cx, cy]), d);
    }
  }
  const full = uniformCostSearch(new Cells(start, exit));
  const reduced = uniformCostSearch(new GraphProblem(String(start), String(exit), graph));
  assert.equal(reduced.pathCost, full.pathCost);
  assert.equal(full.pathCost, 8);
  assert.ok(points.length < cells.length);
});

// 3-Solving-Problems-By-Searching/ex_4
test('ch03_ex4: uniformly colored sub-squares have two solutions', () => {
  // state: the colors of the nine 3x3 sub-squares, colored in order
  const neighbors = (i) => [i - 3, i + 3, i % 3 ? i - 1 : -1, i % 3 < 2 ? i + 1 : -1].filter((j) => j >= 0 && j < 9);
  class Coloring extends Problem {
    actions(s) { return s.length < 9 ? ['R', 'B'] : []; }
    result(s, c) { return s + c; }
    goalTest(s) { return s.length === 9 && [...s].every((c, i) => neighbors(i).every((j) => s[j] !== c)); }
  }
  const p = new Coloring('');
  const solutions = [];
  let states = 0;
  for (const frontier = [new Node('')]; frontier.length;) {
    const n = frontier.pop();
    states++;
    if (p.goalTest(n.state)) solutions.push(n.state);
    frontier.push(...n.expand(p));
  }
  assert.equal(states, 2 ** 10 - 1);
  assert.deepEqual(solutions.sort(), ['BRBRBRBRB', 'RBRBRBRBR']);
  // the two checkerboards, with 5 and 4 red sub-squares (45 and 36 recolorings of the all-blue grid),
  // as in the community answer
  assert.deepEqual(solutions.map((x) => 9 * [...x].filter((c) => c === 'R').length).sort((a, b) => a - b), [36, 45]);
  assert.equal(breadthFirstTreeSearch(p).depth, 9);
});

// 3-Solving-Problems-By-Searching/ex_5
test('ch03_ex5: two friends meeting on the Romania map', () => {
  const locs = romaniaMap.locations, D = (i, j) => distance(locs[i], locs[j]);
  class Meeting extends Problem {
    actions([i, j]) {
      const acts = [];
      for (const a of Object.keys(romaniaMap.get(i))) for (const b of Object.keys(romaniaMap.get(j))) acts.push([a, b]);
      return acts;
    }
    result(s, a) { return a; }
    pathCost(c, [i, j], [a, b]) { return c + Math.max(romaniaMap.get(i, a), romaniaMap.get(j, b)); }
    goalTest([i, j]) { return i === j; }
  }
  // the straight-line distances never exceed the road distances
  for (const a of romaniaMap.nodes()) for (const [b, d] of Object.entries(romaniaMap.get(a))) assert.ok(D(a, b) <= d);
  for (const [i, j] of [['Arad', 'Bucharest'], ['Oradea', 'Eforie'], ['Timisoara', 'Neamt']]) {
    const ucs = uniformCostSearch(new Meeting([i, j]));
    const half = astarSearch(new Meeting([i, j]), (n) => D(...n.state) / 2);
    assert.equal(half.pathCost, ucs.pathCost);
  }
  // 2D overestimates the true cost of some state
  const over = [['Arad', 'Oradea'], ['Arad', 'Zerind'], ['Pitesti', 'Bucharest'], ['Sibiu', 'Rimnicu'], ['Urziceni', 'Hirsova']]
    .filter(([i, j]) => 2 * D(i, j) > uniformCostSearch(new Meeting([i, j])).pathCost);
  assert.ok(over.length > 0);
  // a chain A-B-C-D and a triangle D-E-F, friends in D and A: they meet after 3 turns, and only if
  // some friend visits a city twice, as in the community answer
  const roads = { A: 'B', B: 'AC', C: 'BD', D: 'CEF', E: 'DF', F: 'DE' };
  class ChainTriangle extends Problem {
    actions([i, j, seenI, seenJ]) {
      const acts = [];
      for (const a of roads[i]) for (const b of roads[j]) if (this.goal === null || (!seenI.includes(a) && !seenJ.includes(b))) acts.push([a, b]);
      return acts;
    }
    result([, , seenI, seenJ], [a, b]) {
      const add = (seen, c) => [...new Set([...seen, c])].sort().join('');
      return [a, b, add(seenI, a), add(seenJ, b)];
    }
    goalTest([i, j]) { return i === j; }
  }
  assert.equal(breadthFirstGraphSearch(new ChainTriangle(['D', 'A', 'D', 'A'])).depth, 3);
  assert.equal(breadthFirstGraphSearch(new ChainTriangle(['D', 'A', 'D', 'A'], 'no revisits')), null);
});

// 3-Solving-Problems-By-Searching/ex_6
test('ch03_ex6: inversion parity is reachability from the goal', () => {
  const reachable = reachableFromGoal();
  assert.equal(reachable.size, 362880 / 2);
  const p = new EightPuzzle(goal8), rng = mulberry32(6);
  for (let k = 0; k < 300; k++) {
    const s = [...goal8];
    for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; }
    assert.equal(p.checkSolvability(s), reachable.has(s.join('')), s.join(''));
  }
});

// 3-Solving-Problems-By-Searching/ex_7
test('ch03_ex7: the incremental 8- and 10-queens state spaces and the bound on n!', () => {
  const countStates = (p) => {
    let count = 0;
    for (const stack = [p.initial]; stack.length; count++) {
      const s = stack.pop();
      for (const row of p.actions(s)) stack.push(p.result(s, row));
    }
    return count;
  };
  let factorial = 1;
  const factorials = [1];
  for (let n = 1; n <= 40; n++) factorials.push(factorial *= n);
  const lowerBound = (n) => Array.from({ length: Math.floor((n + 2) / 3) }, (_, i) => n - 3 * i).reduce((a, b) => a * b, 1);
  assert.equal(countStates(new NQueensProblem(8)), 2057); // as in the community answer
  assert.equal(countStates(new NQueensProblem(10)), 35539); // as in the community answer
  assert.equal(Math.round(factorials[8] ** (1 / 3)), 34); // as in the community answer
  assert.equal(Math.round(factorials[10] ** (1 / 3)), 154); // as in the community answer
  for (let n = 1; n < 40; n++) assert.ok(lowerBound(n) ** 3 >= factorials[n], String(n));
  assert.equal((factorials[28] ** (1 / 3)).toExponential(1), '6.7e+9'); // as in the community answer
  assert.equal((factorials[30] ** (1 / 3)).toExponential(1), '6.4e+10'); // as in the community answer
  assert.equal((factorials[32] ** (1 / 3)).toExponential(1), '6.4e+11'); // as in the community answer
});

// 3-Solving-Problems-By-Searching/ex_8
test('ch03_ex8: three jugs measure one gallon, four colors color a map', () => {
  const node = breadthFirstGraphSearch(new PourProblem([0, 0, 0], [1], [12, 8, 3]));
  assert.ok(node.state.includes(1));
  // at most 13 * 9 * 4 = 468 states and a 3-action solution, as in the community answer
  assert.ok(reachableStates(new PourProblem([0, 0, 0], [1], [12, 8, 3])).size <= 468);
  assert.deepEqual(node.pathStates(), [[0, 0, 0], [12, 0, 0], [4, 8, 0], [1, 8, 3]]);
  // the four-color formulation: assign the regions in order, a color unused by colored neighbors
  const map = { WA: ['NT', 'SA'], NT: ['WA', 'SA', 'Q'], SA: ['WA', 'NT', 'Q', 'NSW', 'V'], Q: ['NT', 'SA', 'NSW'],
    NSW: ['Q', 'SA', 'V'], V: ['SA', 'NSW'], T: [] };
  const regions = Object.keys(map);
  class FourColors extends Problem {
    actions(s) {
      const r = regions[s.length];
      return r === undefined ? [] : [0, 1, 2, 3].filter((c) => !map[r].some((n) => s[regions.indexOf(n)] === c));
    }
    result(s, c) { return [...s, c]; }
    goalTest(s) { return s.length === regions.length; }
  }
  const coloring = depthFirstGraphSearch(new FourColors([])).state;
  regions.forEach((r, i) => map[r].forEach((n) => assert.notEqual(coloring[i], coloring[regions.indexOf(n)])));
});

// 3-Solving-Problems-By-Searching/ex_9
test('ch03_ex9: shortest path among convex polygons on the visibility graph', () => {
  const polygons = [
    [[2, 1], [5, 1], [5, 4], [2, 4]],
    [[6, 3], [9, 2], [8, 6]],
    [[3, 6], [6, 7], [4, 9]],
  ];
  const start = [0, 0], goal = [10, 8];
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const properCross = (p, q, r, s) => cross(p, q, r) * cross(p, q, s) < 0 && cross(r, s, p) * cross(r, s, q) < 0;
  const inside = (pt, poly) => poly.every((a, i) => cross(a, poly[(i + 1) % poly.length], pt) > 0);
  const visible = (a, b) => {
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return polygons.every((poly) => !inside(mid, poly) && poly.every((v, i) => !properCross(a, b, v, poly[(i + 1) % poly.length])));
  };
  const vertices = [start, goal, ...polygons.flat()];
  class Visibility extends Problem {
    actions(v) { return vertices.filter((w) => stateKey(w) !== stateKey(v) && visible(v, w)); }
    result(v, w) { return w; }
    pathCost(c, v, w) { return c + distance(v, w); }
    h(node) { return distance(node.state, goal); }
  }
  // polygons are counterclockwise, so a vertex is not inside its own polygon
  assert.ok(polygons.every((poly) => !inside(poly[0], poly)) && inside([3, 2], polygons[0]));
  const astar = astarSearch(new Visibility(start, goal)), ucs = uniformCostSearch(new Visibility(start, goal));
  assert.ok(Math.abs(astar.pathCost - ucs.pathCost) < 1e-9);
  assert.ok(astar.pathCost > distance(start, goal));
  for (const n of astar.path().slice(1)) assert.ok(visible(n.parent.state, n.state));
});

// 3-Solving-Problems-By-Searching/ex_11
test('ch03_ex11: missionaries and cannibals in 11 crossings', () => {
  // state [missionaries, cannibals, boat] on the starting bank
  const safe = ([m, c]) => (m === 0 || m >= c) && (m === 3 || 3 - m >= 3 - c);
  class Missionaries extends Problem {
    actions([m, c, b]) {
      const loads = [[1, 0], [2, 0], [0, 1], [0, 2], [1, 1]], sign = b ? -1 : 1;
      return loads.filter(([dm, dc]) => {
        const s = [m + sign * dm, c + sign * dc];
        return s[0] >= 0 && s[0] <= 3 && s[1] >= 0 && s[1] <= 3 && safe(s);
      });
    }
    result([m, c, b], [dm, dc]) { const sign = b ? -1 : 1; return [m + sign * dm, c + sign * dc, 1 - b]; }
  }
  const p = new Missionaries([3, 3, 1], [0, 0, 0]);
  const bfs = breadthFirstGraphSearch(p);
  assert.equal(bfs.depth, 11);
  assert.ok(bfs.pathStates().every(safe));
  assert.equal(uniformCostSearch(p).pathCost, 11);
  // as in the community answer: 20 safe states, 16 reachable, and this optimal path
  let safeStates = 0;
  for (let m = 0; m <= 3; m++) for (let c = 0; c <= 3; c++) safeStates += 2 * safe([m, c]);
  assert.equal(safeStates, 20);
  assert.equal(reachableStates(p).size, 16);
  assert.deepEqual(bfs.pathStates(), [[3, 3, 1], [3, 1, 0], [3, 2, 1], [3, 0, 0], [3, 1, 1], [1, 1, 0],
    [2, 2, 1], [0, 2, 0], [0, 3, 1], [0, 1, 0], [1, 1, 1], [0, 0, 0]]);
});

// 3-Solving-Problems-By-Searching/ex_17
test('ch03_ex17: depth-first can expand fewer nodes than A*; h = 0 and Manhattan agree on cost', () => {
  const g = new Graph({ S: { A: 1, G: 10 }, A: { B: 1 }, B: { C: 1 }, C: { D: 1 }, D: {} });
  const p = () => new GraphProblem('S', 'G', g);
  const [dfs, dfsCount] = expansions(() => depthFirstGraphSearch(p()));
  const [astar, astarCount] = expansions(() => astarSearch(p(), () => 0));
  assert.equal(dfs.state, 'G');
  assert.equal(astar.state, 'G');
  assert.ok(dfsCount < astarCount);
  for (const s of randomPuzzles(3, 14, 17)) {
    const zero = astarSearch(new EightPuzzle(s), () => 0), m = astarSearch(new EightPuzzle(s), (n) => manhattan(n.state));
    assert.equal(zero.pathCost, m.pathCost);
  }
});

// 3-Solving-Problems-By-Searching/ex_18
test('ch03_ex18: the 2k, 2k+1 state space with goal 11', () => {
  const visited = [];
  class Binary extends Problem {
    // the successors 2k and 2k+1, and the parent for the backward search, within 1..15
    actions(k) { return [2 * k, 2 * k + 1, ...(this.back && k > 1 ? [k >> 1] : [])].filter((x) => x <= 15); }
    result(k, a) { return a; }
    goalTest(k) { visited.push(k); return k === 11; }
  }
  const path = [1, 2, 5, 11];
  assert.deepEqual(breadthFirstTreeSearch(new Binary(1, 11)).pathStates(), path);
  assert.deepEqual(visited, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  visited.length = 0;
  assert.deepEqual(depthLimitedSearch(new Binary(1, 11), 3).pathStates(), path);
  assert.deepEqual(visited, [1, 2, 4, 8, 9, 5, 10, 11]);
  visited.length = 0;
  assert.deepEqual(iterativeDeepeningSearch(new Binary(1, 11)).pathStates(), path);
  assert.deepEqual(visited, [1, 1, 2, 3, 1, 2, 4, 5, 3, 6, 7, 1, 2, 4, 8, 9, 5, 10, 11]);
  const both = new Binary(1, 11);
  both.back = true;
  assert.deepEqual(bidirectionalBreadthFirstSearch(both).pathStates(), path);
});

// 3-Solving-Problems-By-Searching/ex_19
test('ch03_ex19: the pieces of the wooden railway and the bound on the state space', () => {
  // the number of pieces, pegs and holes of each kind
  const pieces = { straight: [12, 1, 1], curved: [16, 1, 1], fork1: [2, 2, 1], fork2: [2, 1, 2] };
  const pegs = Object.values(pieces).reduce((s, [n, p]) => s + n * p, 0);
  const holes = Object.values(pieces).reduce((s, [n, , h]) => s + n * h, 0);
  assert.deepEqual([pegs, holes], [34, 34]); // as in the community answer
  assert.deepEqual([pegs - 2, holes - 1], [32, 33]); // as in the community answer
  assert.deepEqual([pegs - 1, holes - 2], [33, 32]); // as in the community answer
  const openConnectors = 2 + pieces.fork1[0] + pieces.fork2[0];
  assert.equal(openConnectors, 6); // as in the community answer
  const fact = (n) => (n <= 1n ? 1n : n * fact(n - 1n));
  let bound = 1n;
  for (let k = 1n; k < 32n; k++) bound *= BigInt(openConnectors) * 4n * (32n - k);
  assert.equal(bound, 24n ** 31n * fact(31n));
  assert.equal(Number(bound).toExponential(0), '5e+76'); // as in the community answer
  const identical = fact(12n) * fact(16n) * 2n * 2n;
  assert.equal(Number(identical).toExponential(0), '4e+22'); // as in the community answer
  assert.equal((Number(bound) / Number(identical)).toExponential(0), '1e+54'); // as in the community answer
});

// 3-Solving-Problems-By-Searching/ex_20
test('ch03_ex20: iterative deepening with in-place RESULT and undo', () => {
  const p = new EightPuzzle(goal8);
  const delta = { UP: -3, DOWN: 3, LEFT: -1, RIGHT: 1 };
  function inPlaceIds(state) {
    const s = [...state];
    const dls = (limit) => {
      if (stateKey(s) === stateKey(goal8)) return 0;
      if (limit === 0) return -1;
      for (const a of p.actions(s)) {
        const b = s.indexOf(0), n = b + delta[a];
        [s[b], s[n]] = [s[n], s[b]];
        const r = dls(limit - 1);
        [s[b], s[n]] = [s[n], s[b]];
        if (r >= 0) return r + 1;
      }
      return -1;
    };
    for (let d = 0; ; d++) { const r = dls(d); if (r >= 0) return r; }
  }
  for (const s of randomPuzzles(4, 8, 20)) assert.equal(inPlaceIds(s), iterativeDeepeningSearch(new EightPuzzle(s)).depth);
});

/** [Exercise 3.21] Iterative lengthening: depth-first search bounded by path cost, the
 * bound raised to the lowest cost that exceeded it. */
function iterativeLengthening(problem) {
  iterativeLengthening.iterations = 0;
  for (let bound = 0; ;) {
    iterativeLengthening.iterations++;
    let next = Infinity;
    const dfs = (node) => {
      if (node.pathCost > bound) { next = Math.min(next, node.pathCost); return null; }
      if (problem.goalTest(node.state)) return node;
      for (const child of node.expand(problem)) { const r = dfs(child); if (r) return r; }
      return null;
    };
    const r = dfs(new Node(problem.initial));
    if (r) return r;
    if (next === Infinity) return null;
    bound = next;
  }
}

// 3-Solving-Problems-By-Searching/ex_21
test('ch03_ex21: iterative lengthening is optimal like uniform-cost search', () => {
  for (const s of randomPuzzles(3, 6, 21)) {
    assert.equal(iterativeLengthening(new EightPuzzle(s)).pathCost, uniformCostSearch(new EightPuzzle(s)).pathCost);
  }
  const cities = new Map([['a', [0, 0]], ['b', [4, 0]], ['c', [4, 3]], ['d', [1, 5]], ['e', [2, 2]]]);
  const tsp = () => new TravelingSalesman(cities, ['a']);
  assert.ok(Math.abs(iterativeLengthening(tsp()).pathCost - uniformCostSearch(tsp()).pathCost) < 1e-9);
  // as in the community answer: d + 1 iterations with unit costs, and about one iteration per node with
  // real-valued costs; the two puzzles (6 random moves from the goal) and the 5 cities are those of the answer
  const found = [[1, 2, 3, 4, 5, 6, 0, 7, 8], [4, 1, 3, 7, 2, 5, 0, 8, 6]].map((s) => {
    const [, il] = expansions(() => iterativeLengthening(new EightPuzzle(s)));
    return [iterativeLengthening.iterations, il, expansions(() => uniformCostSearch(new EightPuzzle(s)))[1]];
  });
  assert.deepEqual(found, [[3, 12, 6], [7, 367, 56]]);
  const answerCities = new Map([[0, [0.16494947983319797, 0.6897669242175674]], [1, [0.6349999404047206, 0.4791004720574512]],
    [2, [0.21601434789390284, 0.7926333582002464]], [3, [0.8078543019534277, 0.5124562396375931]],
    [4, [0.5050841534700117, 0.2360563634962105]]]);
  const answerTsp = () => new TravelingSalesman(answerCities, [0]);
  assert.equal(uniformCostSearch(answerTsp()).pathCost.toFixed(3), '1.788');
  assert.equal(expansions(() => iterativeLengthening(answerTsp()))[1], 1197);
  assert.equal(iterativeLengthening.iterations, 49);
  assert.equal(expansions(() => uniformCostSearch(answerTsp()))[1], 48);
});

// 3-Solving-Problems-By-Searching/ex_22
test('ch03_ex22: on a chain iterative deepening expands quadratically many nodes', () => {
  class Chain extends Problem {
    actions(k) { return k < this.goal ? ['next'] : []; }
    result(k) { return k + 1; }
  }
  for (const n of [10, 40]) {
    const [dfs, dfsCount] = expansions(() => depthFirstGraphSearch(new Chain(0, n)));
    const [ids, idsCount] = expansions(() => iterativeDeepeningSearch(new Chain(0, n)));
    assert.equal(dfs.depth, n);
    assert.equal(ids.depth, n);
    assert.equal(dfsCount, n);
    assert.equal(idsCount, n * (n + 1) / 2);
  }
});

// 3-Solving-Problems-By-Searching/ex_24
test('ch03_ex24: the 3x3 vacuum world with dirt in the top row', () => {
  // state [[row, column], dirt], dirt a sorted list of 'row,column'; row 0 is the top row
  const moves = { Up: [-1, 0], Down: [1, 0], Left: [0, -1], Right: [0, 1] };
  class Vacuum3 extends Problem {
    actions([[r, c], dirt]) {
      const acts = Object.keys(moves).filter((m) => [r + moves[m][0], c + moves[m][1]].every((x) => x >= 0 && x < 3));
      return dirt.includes(`${r},${c}`) ? ['Suck', ...acts] : acts;
    }
    result([[r, c], dirt], a) {
      if (a === 'Suck') return [[r, c], dirt.filter((d) => d !== `${r},${c}`)];
      return [[r + moves[a][0], c + moves[a][1]], dirt];
    }
    goalTest(s) { return s[1].length === 0; }
    // one Suck per dirty square plus the distance to the farthest one
    h(node) {
      const [[r, c], dirt] = node.state;
      return dirt.length + Math.max(0, ...dirt.map((d) => { const [x, y] = d.split(',').map(Number); return Math.abs(r - x) + Math.abs(c - y); }));
    }
  }
  const p = new Vacuum3([[1, 1], ['0,0', '0,1', '0,2']]);
  const ucs = uniformCostSearch(p), astar = astarSearch(p);
  assert.equal(ucs.pathCost, astar.pathCost);
  assert.equal(ucs.pathCost, 7);
  // executing the plan leaves every square clean
  let s = p.initial;
  for (const a of astar.solution()) { assert.ok(p.actions(s).includes(a)); s = p.result(s, a); }
  assert.deepEqual(s[1], []);
  // as in the community answer: the plan, and the nodes generated by each search
  assert.deepEqual(astar.solution(), ['Up', 'Suck', 'Left', 'Suck', 'Right', 'Right', 'Suck']);
  assert.deepEqual([astarSearch, breadthFirstGraphSearch, uniformCostSearch].map((search) => generated(p, (q) => search(q))), [64, 114, 145]);
});

// 3-Solving-Problems-By-Searching/ex_26
test('ch03_ex26: RBFS and A* agree on random 8-puzzles', () => {
  for (const s of randomPuzzles(4, 16, 26)) {
    const h = (n) => manhattan(n.state);
    assert.equal(recursiveBestFirstSearch(new EightPuzzle(s), h).pathCost, astarSearch(new EightPuzzle(s), h).pathCost);
  }
  // as in the community answer: (optimal cost, A* expansions, RBFS expansions) on the puzzles of the
  // answer (14 random moves from the goal), and A* and RBFS on its 5 cities
  const h = (n) => manhattan(n.state);
  const table = [[1, 2, 3, 4, 8, 5, 0, 7, 6], [7, 4, 3, 8, 1, 5, 0, 2, 6], [1, 3, 5, 4, 2, 6, 7, 8, 0], [1, 3, 0, 4, 2, 8, 7, 6, 5]]
    .map((s) => {
      const [astar, a] = expansions(() => astarSearch(new EightPuzzle(s), h));
      return [astar.pathCost, a, expansions(() => recursiveBestFirstSearch(new EightPuzzle(s), h))[1]];
    });
  assert.deepEqual(table, [[4, 4, 4], [12, 20, 12], [6, 7, 6], [8, 13, 8]]);
  const cities = new Map([[0, [0.7472912662232836, 0.20275263234590968]], [1, [0.20515865409715361, 0.6007571260930179]],
    [2, [0.056757287143710644, 0.7763286005792798]], [3, [0.7644111475143869, 0.04173628039785637]],
    [4, [0.6833949433521145, 0.5027374637992491]]]);
  const tsp = () => new TravelingSalesman(cities, [0]);
  assert.ok(Math.abs(recursiveBestFirstSearch(tsp()).pathCost - astarSearch(tsp()).pathCost) < 1e-9);
  assert.equal(astarSearch(tsp()).pathCost.toFixed(3), '2.173');
  // RBFS expands 136 nodes in the community answer, and also here under Node; the f of a tour equals that
  // of the reverse tour, and the last bit of Math.hypot, which differs between JavaScript engines, breaks
  // these ties (SpiderMonkey gives 132), so only the order of magnitude against A* is asserted
  const rbfsCount = expansions(() => recursiveBestFirstSearch(tsp()))[1];
  assert.ok(rbfsCount >= 130 && rbfsCount <= 140, String(rbfsCount));
  assert.equal(expansions(() => astarSearch(tsp()))[1], 42);
});

// 3-Solving-Problems-By-Searching/ex_27
test('ch03_ex27: A* from Lugoj to Bucharest', () => {
  const p = new GraphProblem('Lugoj', 'Bucharest', romaniaMap);
  const expanded = [];
  const [node] = expansions(() => astarSearch(p), expanded);
  assert.equal(node.pathCost, uniformCostSearch(new GraphProblem('Lugoj', 'Bucharest', romaniaMap)).pathCost);
  assert.deepEqual(node.pathStates(), ['Lugoj', 'Mehadia', 'Drobeta', 'Craiova', 'Pitesti', 'Bucharest']);
  const f = expanded.map((n) => n.pathCost + p.h(n));
  for (let i = 1; i < f.length; i++) assert.ok(f[i] >= f[i - 1]);
  // as in the community answer: the order of expansion, and the cost
  assert.deepEqual(expanded.map((n) => n.state), ['Lugoj', 'Mehadia', 'Drobeta', 'Craiova', 'Timisoara', 'Pitesti']);
  assert.equal(node.pathCost, 504);
});

// 3-Solving-Problems-By-Searching/ex_29
test('ch03_ex29: an admissible inconsistent heuristic misleads A* graph search', () => {
  const g = new Graph({ S: { A: 1, B: 1 }, A: { C: 1 }, B: { C: 2 }, C: { G: 3 }, G: {} });
  const hv = { S: 0, A: 4, B: 1, C: 0, G: 0 };
  const p = () => new GraphProblem('S', 'G', g);
  const optimal = uniformCostSearch(p()).pathCost;
  // admissible everywhere, inconsistent on the edge A-C
  for (const s of Object.keys(hv)) assert.ok(hv[s] <= uniformCostSearch(new GraphProblem(s, 'G', g)).pathCost);
  assert.ok(hv.A > g.get('A', 'C') + hv.C);
  assert.equal(optimal, 5);
  assert.ok(astarSearch(p(), (n) => hv[n.state]).pathCost > optimal);
  // the graph of the community answer, as in the community answer
  const g2 = new Graph({ S: { A: 1, B: 1 }, A: { C: 1 }, B: { C: 3 }, C: { G: 10 }, G: {} });
  const h2 = { S: 0, A: 11, B: 0, C: 0, G: 0 };
  for (const s of Object.keys(h2)) assert.ok(h2[s] <= uniformCostSearch(new GraphProblem(s, 'G', g2)).pathCost);
  assert.ok(h2.A > g2.get('A', 'C') + h2.C);
  const a2 = astarSearch(new GraphProblem('S', 'G', g2), (n) => h2[n.state]);
  assert.equal(uniformCostSearch(new GraphProblem('S', 'G', g2)).pathCost, 12);
  assert.equal(a2.pathCost, 14);
  assert.deepEqual(a2.pathStates(), ['S', 'B', 'C', 'G']);
});

// 3-Solving-Problems-By-Searching/ex_31
test('ch03_ex31: weighted best-first search f = (2 - w) g + w h', () => {
  const p = () => new GraphProblem('Arad', 'Bucharest', romaniaMap);
  const weighted = (w) => { const q = p(); return bestFirstGraphSearch(q, (n) => (2 - w) * n.pathCost + w * q.h(n)); };
  assert.deepEqual(weighted(0).solution(), uniformCostSearch(p()).solution());
  assert.deepEqual(weighted(1).solution(), astarSearch(p()).solution());
  const q = p();
  assert.deepEqual(weighted(2).solution(), greedyBestFirstGraphSearch(q, (n) => q.h(n)).solution());
});

// 3-Solving-Problems-By-Searching/ex_32
test('ch03_ex32: A* on the unbounded grid stays in the bounding rectangle', () => {
  const moves = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  class Plane extends Problem {
    actions() { return [0, 1, 2, 3]; }
    result([x, y], a) { return [x + moves[a][0], y + moves[a][1]]; }
    h(node) { return Math.abs(node.state[0] - this.goal[0]) + Math.abs(node.state[1] - this.goal[1]); }
  }
  const start = [0, 0], goal = [4, -3], expanded = [];
  const [node] = expansions(() => astarSearch(new Plane(start, goal)), expanded);
  assert.equal(node.pathCost, 7);
  assert.equal(breadthFirstGraphSearch(new Plane(start, goal)).depth, 7);
  for (const { state: [x, y] } of expanded) assert.ok(x >= 0 && x <= 4 && y >= -3 && y <= 0);
});

// 3-Solving-Problems-By-Searching/ex_33
test('ch03_ex33: n vehicles, A* with the max of single-vehicle distances', () => {
  // vehicles move one square or stay; one vehicle may hop over an adjacent one that stays
  const steps = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
  class Vehicles extends Problem {
    constructor(n) {
      super(Array.from({ length: n }, (_, i) => [i, 0]), Array.from({ length: n }, (_, i) => [n - 1 - i, n - 1]));
      this.n = n;
    }
    actions(state) {
      const n = this.n, inside = ([x, y]) => x >= 0 && x < n && y >= 0 && y < n, acts = [];
      const options = state.map(([x, y], i) => {
        const opts = steps.map(([dx, dy]) => [x + dx, y + dy]).filter(inside);
        for (const [dx, dy] of steps.slice(1)) {
          const over = [x + dx, y + dy], land = [x + 2 * dx, y + 2 * dy];
          const j = state.findIndex((p) => p[0] === over[0] && p[1] === over[1]);
          if (j >= 0 && inside(land)) opts.push([...land, j]);
        }
        return opts;
      });
      const rec = (i, chosen) => {
        if (i === state.length) {
          const keys = chosen.map(([x, y]) => `${x},${y}`);
          if (new Set(keys).size < keys.length) return;
          // a hop needs the jumped vehicle to stay, and only one hop over each
          const jumped = chosen.filter((c) => c.length === 3).map((c) => c[2]);
          if (new Set(jumped).size < jumped.length) return;
          if (jumped.some((j) => chosen[j][0] !== state[j][0] || chosen[j][1] !== state[j][1])) return;
          // no two vehicles swap squares
          for (let a = 0; a < state.length; a++) for (let b = a + 1; b < state.length; b++) {
            if (stateKey(chosen[a].slice(0, 2)) === stateKey(state[b]) && stateKey(chosen[b].slice(0, 2)) === stateKey(state[a])) return;
          }
          acts.push(chosen.map((c) => c.slice(0, 2)));
          return;
        }
        for (const o of options[i]) rec(i + 1, [...chosen, o]);
      };
      rec(0, []);
      return acts;
    }
    result(state, a) { return a; }
  }
  // a vehicle covers at most two squares per step (when hopping), so half its Manhattan distance
  // rounded up is admissible; the Manhattan distance itself is not
  const manhattan = (p, state) => state.map(([x, y], i) => Math.abs(x - p.goal[i][0]) + Math.abs(y - p.goal[i][1]));
  const hMax = (p) => (node) => Math.max(...manhattan(p, node.state).map((d) => Math.ceil(d / 2)));
  for (const n of [2, 3]) {
    const p = new Vehicles(n);
    const bfs = breadthFirstGraphSearch(p), astar = astarSearch(p, hMax(p));
    assert.equal(astar.pathCost, bfs.depth);
  }
  // the true cost of every state for n = 3, by breadth-first search from the goal (every move can be undone)
  const p = new Vehicles(3), cost = new Map([[stateKey(p.goal), 0]]);
  for (let frontier = [p.goal]; frontier.length;) {
    const next = [];
    for (const s of frontier) {
      for (const a of p.actions(s)) {
        const t = p.result(s, a);
        if (!cost.has(stateKey(t))) { cost.set(stateKey(t), cost.get(stateKey(s)) + 1); next.push(t); }
      }
    }
    frontier = next;
  }
  const states = [...cost.keys()].map((k) => JSON.parse(k));
  assert.ok(states.every((s) => hMax(p)({ state: s }) <= cost.get(stateKey(s))));
  assert.ok(states.some((s) => Math.max(...manhattan(p, s)) > cost.get(stateKey(s))));
  // as in the community answer (with x and y from 0): with vehicle 2 on its goal, vehicle 1 hops over it
  // while vehicle 3 moves up, so the true cost 1 is below max h_i = 2
  const state = [[0, 2], [1, 2], [0, 1]];
  assert.ok(p.actions(state).some((a) => stateKey(a) === stateKey(p.goal)));
  assert.deepEqual(manhattan(p, state), [2, 0, 1]);
  // over the 504 states, max h_i overestimates in 126 of them (130 if two vehicles may swap squares,
  // which this formulation forbids) and min h_i never does
  assert.equal(states.length, 504);
  assert.equal(states.filter((s) => Math.max(...manhattan(p, s)) > cost.get(stateKey(s))).length, 126);
  assert.ok(states.every((s) => Math.min(...manhattan(p, s)) <= cost.get(stateKey(s))));
});

// 3-Solving-Problems-By-Searching/ex_34
test('ch03_ex34: two knights, A* with the max of single-knight distances', () => {
  const size = 5, jumps = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1], [0, 0]];
  const inside = ([x, y]) => x >= 0 && x < size && y >= 0 && y < size;
  // the distance of one knight alone, by breadth-first search
  const cache = new Map();
  const single = (from, to) => cache.get(stateKey([from, to])) ?? cache.set(stateKey([from, to]), bfsSingle(from, to)).get(stateKey([from, to]));
  const bfsSingle = (from, to) => breadthFirstGraphSearch(new (class extends Problem {
    actions(s) { return jumps.slice(0, 8).filter(([dx, dy]) => inside([s[0] + dx, s[1] + dy])); }
    result(s, [dx, dy]) { return [s[0] + dx, s[1] + dy]; }
  })(from, to)).depth;
  class Knights extends Problem {
    actions([a, b]) {
      const acts = [];
      for (const [ax, ay] of jumps) for (const [bx, by] of jumps) {
        const na = [a[0] + ax, a[1] + ay], nb = [b[0] + bx, b[1] + by];
        if ((ax || ay || bx || by) && inside(na) && inside(nb) && stateKey(na) !== stateKey(nb)) acts.push([na, nb]);
      }
      return acts;
    }
    result(s, a) { return a; }
  }
  for (const [start, goal] of [[[[0, 0], [4, 4]], [[4, 4], [0, 0]]], [[[0, 0], [1, 0]], [[2, 2], [3, 3]]]]) {
    const p = new Knights(start, goal);
    const h = (node) => Math.max(single(node.state[0], goal[0]), single(node.state[1], goal[1]));
    assert.equal(astarSearch(p, h).pathCost, breadthFirstGraphSearch(new Knights(start, goal)).depth);
  }
  // as in the community answer: both instances take 4 actions, and the sum of the single-knight
  // costs overestimates
  for (const [start, goal] of [[[[0, 0], [1, 0]], [[4, 4], [3, 4]]], [[[0, 0], [4, 4]], [[4, 4], [0, 0]]]]) {
    assert.equal(breadthFirstGraphSearch(new Knights(start, goal)).depth, 4);
  }
  assert.equal(single([0, 0], [4, 4]) + single([1, 0], [3, 4]), 6);
});

// 3-Solving-Problems-By-Searching/ex_35
test('ch03_ex35: greedy best-first between Iasi and Fagaras', () => {
  const ucs = (a, b) => uniformCostSearch(new GraphProblem(a, b, romaniaMap)).pathCost;
  // greedy tree search, at most limit expansions; the expanded states and the goal node
  const greedyTree = (a, b, limit) => {
    const p = new GraphProblem(a, b, romaniaMap), frontier = new PriorityQueue((n) => p.h(n)), expanded = [];
    frontier.push(new Node(a));
    while (frontier.length && expanded.length < limit) {
      const node = frontier.pop();
      if (p.goalTest(node.state)) return [node, expanded];
      expanded.push(node.state);
      for (const child of node.expand(p)) frontier.push(child);
    }
    return [null, expanded];
  };
  // from Iasi the tree search oscillates between Iasi and Neamt
  const [lost, expanded] = greedyTree('Iasi', 'Fagaras', 50);
  assert.equal(lost, null);
  assert.deepEqual(new Set(expanded), new Set(['Iasi', 'Neamt']));
  const [back] = greedyTree('Fagaras', 'Iasi', 50);
  assert.deepEqual(back.pathStates(), ['Fagaras', 'Bucharest', 'Urziceni', 'Vaslui', 'Iasi']);
  assert.equal(back.pathCost, ucs('Fagaras', 'Iasi'));
  // graph search avoids the loop, here along the cheapest path
  for (const [a, b] of [['Iasi', 'Fagaras'], ['Fagaras', 'Iasi']]) {
    const p = new GraphProblem(a, b, romaniaMap);
    assert.equal(greedyBestFirstGraphSearch(p, (n) => p.h(n)).pathCost, ucs(a, b));
  }
  // as in the community answer: graph search still finds the optimal 530
  const iasi = new GraphProblem('Iasi', 'Fagaras', romaniaMap);
  assert.equal(greedyBestFirstGraphSearch(iasi, (n) => iasi.h(n)).pathCost, 530);
  assert.equal(ucs('Iasi', 'Fagaras'), 530);
  // and between Arad and Bucharest greedy search is misled in both directions
  const greedy = (a, b) => { const q = new GraphProblem(a, b, romaniaMap); return greedyBestFirstGraphSearch(q, (n) => q.h(n)).pathCost; };
  for (const [a, b] of [['Arad', 'Bucharest'], ['Bucharest', 'Arad']]) {
    assert.equal(greedy(a, b), 450);
    assert.equal(ucs(a, b), 418);
  }
  const cities = Object.keys(romaniaMap.locations).sort();
  let misled = 0;
  for (let i = 0; i < cities.length; i++) for (let j = i + 1; j < cities.length; j++) {
    const [a, b] = [cities[i], cities[j]];
    misled += greedy(a, b) > ucs(a, b) && greedy(b, a) > ucs(b, a);
  }
  assert.equal(misled, 41);
});

// 3-Solving-Problems-By-Searching/ex_36
test('ch03_ex36: A* with twice the Manhattan distance', () => {
  let worse = 0;
  for (const s of randomSolvable(3, 36)) {
    const optimal = astarSearch(new EightPuzzle(s), (n) => manhattan(n.state)).pathCost;
    const doubled = astarSearch(new EightPuzzle(s), (n) => 2 * manhattan(n.state)).pathCost;
    // h <= 2 h*, so the cost is at most twice the optimum
    assert.ok(doubled >= optimal && doubled <= 2 * optimal);
    if (doubled > optimal) worse++;
  }
  assert.ok(worse > 0);
  // twice the Manhattan distance misleads A* on this instance, as in the community answer
  const s = [4, 3, 0, 5, 2, 8, 7, 6, 1];
  assert.equal(manhattan(s), 12);
  assert.equal(astarSearch(new EightPuzzle(s), (n) => manhattan(n.state)).pathCost, 16);
  assert.equal(astarSearch(new EightPuzzle(s), (n) => 2 * manhattan(n.state)).pathCost, 18);
});

// 3-Solving-Problems-By-Searching/ex_37
test('ch03_ex37: straight-line distance is consistent and admissible on Romania', () => {
  const p = new GraphProblem('Arad', 'Bucharest', romaniaMap);
  const hStar = Object.fromEntries(romaniaMap.nodes().map((c) => [c, uniformCostSearch(new GraphProblem(c, 'Bucharest', romaniaMap)).pathCost]));
  for (const a of romaniaMap.nodes()) {
    assert.ok(p.h(a) <= hStar[a]);
    for (const [b, d] of Object.entries(romaniaMap.get(a))) assert.ok(p.h(a) <= d + p.h(b), `${a}-${b}`);
  }
  // the true cost at one city, the straight-line distance elsewhere: admissible, not consistent
  const city = romaniaMap.nodes().find((a) => Object.entries(romaniaMap.get(a)).some(([b, d]) => hStar[a] > d + p.h(b)));
  assert.ok(city);
  const h = (n) => (n.state === city ? hStar[city] : p.h(n));
  assert.ok(romaniaMap.nodes().every((a) => h(new Node(a)) <= hStar[a]));
  assert.ok(Object.entries(romaniaMap.get(city)).some(([b, d]) => h(new Node(city)) > d + h(new Node(b))));
});

// 3-Solving-Problems-By-Searching/ex_38
test('ch03_ex38: A* with the MST heuristic on random TSPs', () => {
  const rng = mulberry32(38);
  for (let k = 0; k < 3; k++) {
    const cities = new Map(Array.from({ length: 6 }, (_, i) => [i, [rng() * 10, rng() * 10]]));
    const tsp = new TravelingSalesman(cities, [0]);
    let best = Infinity;
    const perm = (rest, tour) => {
      if (!rest.length) { best = Math.min(best, tsp.value([...tour, 0])); return; }
      rest.forEach((c, i) => perm(rest.filter((_, j) => j !== i), [...tour, c]));
    };
    perm([1, 2, 3, 4, 5], [0]);
    assert.ok(Math.abs(astarSearch(tsp).pathCost - best) < 1e-9);
    // the MST of the unvisited cities with the current one and the start covers the way back
    const mst = (node) => {
      const s = node.state, set = [...new Set([...tsp.getUnvisitedCities(s), s.at(-1), s[0]])];
      return set.length > 1 ? tsp.tspKruskal(set) : 0;
    };
    const check = (node) => {
      assert.ok(mst(node) >= tsp.citiesMatrix.get(node.state.at(-1)).get(node.state[0]) - 1e-9);
      if (node.depth < 3) node.expand(tsp).forEach(check);
    };
    check(new Node(tsp.initial));
  }
});

/** Gaschnig's heuristic: moves needed when any tile may swap with the blank. */
function gaschnig(state) {
  const s = [...state];
  let moves = 0;
  for (;;) {
    const b = s.indexOf(0);
    if (b === 8) {
      const wrong = s.findIndex((t, i) => t !== goal8[i]);
      if (wrong < 0) return moves;
      [s[b], s[wrong]] = [s[wrong], s[b]];
    } else {
      // the blank sits on the square of tile b + 1: move that tile there
      const i = s.indexOf(b + 1);
      [s[b], s[i]] = [s[i], s[b]];
    }
    moves++;
  }
}

/** Manhattan distance plus two moves for each pair of tiles in linear conflict. */
function linearConflict(state) {
  let extra = 0;
  for (let line = 0; line < 3; line++) {
    for (const row of [true, false]) {
      const tiles = [0, 1, 2].map((k) => (row ? line * 3 + k : k * 3 + line)).map((i) => state[i])
        .filter((t) => t !== 0 && (row ? Math.floor(goal8.indexOf(t) / 3) === line : goal8.indexOf(t) % 3 === line))
        .map((t) => (row ? goal8.indexOf(t) % 3 : Math.floor(goal8.indexOf(t) / 3)));
      // the minimum number of tiles to remove so that the rest are in order, at most 2 here
      let conflicts = 0;
      if (tiles.length === 2 && tiles[0] > tiles[1]) conflicts = 1;
      if (tiles.length === 3) {
        const inv = (tiles[0] > tiles[1]) + (tiles[0] > tiles[2]) + (tiles[1] > tiles[2]);
        conflicts = inv === 0 ? 0 : inv === 3 ? 2 : 1;
      }
      extra += 2 * conflicts;
    }
  }
  return manhattan(state) + extra;
}

// 3-Solving-Problems-By-Searching/ex_39
test('ch03_ex39: Gaschnig lies between misplaced tiles and the true cost', () => {
  assert.equal(gaschnig(goal8), 0);
  for (const s of randomPuzzles(8, 20, 39)) {
    const cost = astarSearch(new EightPuzzle(s), (n) => manhattan(n.state)).pathCost;
    assert.ok(misplaced(s) <= gaschnig(s) && gaschnig(s) <= cost, s.join(''));
  }
  // as in the community answer
  const s = [1, 5, 6, 4, 2, 3, 7, 0, 8];
  assert.deepEqual([misplaced(s), manhattan(s), gaschnig(s), astarSearch(new EightPuzzle(s), (n) => manhattan(n.state)).pathCost], [5, 5, 7, 13]);
});

// 3-Solving-Problems-By-Searching/ex_40
test('ch03_ex40: 8-puzzle heuristics are optimal and better informed ones expand fewer nodes', () => {
  const heuristics = { misplaced, gaschnig, manhattan, linearConflict };
  const total = Object.fromEntries(Object.keys(heuristics).map((k) => [k, 0]));
  for (const s of randomPuzzles(4, 24, 40)) {
    const costs = [];
    for (const [name, h] of Object.entries(heuristics)) {
      const [node, count] = expansions(() => astarSearch(new EightPuzzle(s), (n) => h(n.state)));
      costs.push(node.pathCost);
      total[name] += count;
    }
    assert.equal(new Set(costs).size, 1);
  }
  assert.ok(total.linearConflict <= total.manhattan && total.manhattan <= total.misplaced);
  assert.ok(total.gaschnig <= total.misplaced);
  // with the goal of Nilsson's sequence score (blank in the center), 181440 states are reachable and the
  // farthest are 30 moves away, as in the community answer
  const center = [1, 2, 3, 8, 0, 4, 7, 6, 5], p = new EightPuzzle(center);
  const depth = new Map([[center.join(''), 0]]), queue = [center];
  for (let h = 0; h < queue.length; h++) {
    const s = queue[h];
    for (const a of p.actions(s)) {
      const t = p.result(s, a);
      if (!depth.has(t.join(''))) { depth.set(t.join(''), depth.get(s.join('')) + 1); queue.push(t); }
    }
  }
  assert.equal(depth.size, 181440);
  assert.equal([...depth.values()].reduce((a, b) => Math.max(a, b)), 30);
});

// 3-Solving-Problems-By-Searching/ex_30
test('ch03_ex30: A* with an error of 1 expands the whole binary tree above the goals', () => {
  // as in the community answer: a binary tree of depth d with steps of cost 2 and every leaf a goal;
  // with h = h* - 1 off the goals, A* expands all the 2^d - 1 nodes above them
  class BinaryTree extends Problem {
    constructor(d) { super([]); this.d = d; }
    actions(s) { return s.length < this.d ? [0, 1] : []; }
    result(s, a) { return [...s, a]; }
    goalTest(s) { return s.length === this.d; }
    pathCost(c) { return c + 2; }
  }
  for (let d = 1; d < 8; d++) {
    // h* - 1 off the goals, 0 on them; the error 1 is within log2 h*
    const h = (node) => Math.max(2 * (d - node.state.length) - 1, 0);
    for (let k = 0; k < d; k++) assert.ok(Math.log2(2 * (d - k)) >= 1);
    const [goal, count] = expansions(() => astarSearch(new BinaryTree(d), h));
    assert.equal(goal.pathCost, 2 * d);
    assert.equal(count, 2 ** d - 1);
  }
});
