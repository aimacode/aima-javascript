import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seed, mulberry32, stateKey, Problem, Node, Graph, GraphProblem, GraphProblemStochastic, vacuumWorld,
  PeakFindingProblem, TravelingSalesman, distance, breadthFirstGraphSearch, astarSearch, hillClimbing,
  randomRestartHillClimbing, localBeamSearch, simulatedAnnealing, andOrGraphSearch, geneticAlgorithm,
  initPopulation, OnlineSearchProblem, OnlineDFSAgent, LRTAStarAgent, PolygonNavigationProblem,
  PolygonNavigationAgentProgram, directions4,
} from '../search.js';
import { Agent, PolygonWorld } from '../agents.js';

// Exercise tests of chapter 4 (Beyond Classical Search).

// 4-Beyond-Classical-Search/ex_1
test('ch04_ex1: beam search with k = 1 is hill climbing, annealing at T -> 0 never goes down', () => {
  seed(1);
  // distinct values, so hill climbing has no ties to break
  const grid = [[1, 4, 9, 2], [3, 8, 6, 15], [5, 7, 11, 10], [0, 12, 13, 14]];
  for (const start of [[0, 0], [3, 0], [1, 2], [2, 3]]) {
    const p = new PeakFindingProblem(start, grid);
    assert.deepEqual(localBeamSearch(p, 1), hillClimbing(p));
  }
  const p = new PeakFindingProblem([2, 2], grid);
  assert.deepEqual(simulatedAnnealing(p, () => 0), [2, 2]);
  // with a vanishing temperature only uphill moves are accepted: the current node, expanded
  // at each step, never loses value within a run
  const original = Node.prototype.expand;
  let values;
  Node.prototype.expand = function (problem) { values.push(problem.value(this.state)); return original.call(this, problem); };
  try {
    for (let i = 0; i < 20; i++) {
      values = [];
      simulatedAnnealing(p, (t) => (t < 50 ? 1e-9 : 0));
      assert.equal(values.length, 50);
      for (let j = 1; j < values.length; j++) assert.ok(values[j] >= values[j - 1]);
    }
  } finally { Node.prototype.expand = original; }
});

/** A tour as a permutation: neighbors reverse a segment (2-opt), value is minus the length. */
class TourProblem extends Problem {
  constructor(tsp, initial) { super(initial); this.tsp = tsp; }
  actions(s) {
    const acts = [];
    for (let i = 1; i < s.length - 1; i++) for (let j = i + 1; j < s.length; j++) acts.push([i, j]);
    return acts;
  }
  result(s, [i, j]) { return [...s.slice(0, i), ...s.slice(i, j + 1).reverse(), ...s.slice(j + 1)]; }
  value(s) { return -this.tsp.value([...s, s[0]]); }
}

// 4-Beyond-Classical-Search/ex_3
test('ch04_ex3: hill climbing and the genetic algorithm on small TSPs', () => {
  seed(3);
  const rng = mulberry32(3);
  for (let k = 0; k < 2; k++) {
    const n = 7, cities = new Map(Array.from({ length: n }, (_, i) => [i, [rng() * 10, rng() * 10]]));
    const tsp = new TravelingSalesman(cities, [0]);
    const optimal = astarSearch(tsp).pathCost;
    const valid = (tour) => tour.length === n && new Set(tour).size === n;
    const climbed = hillClimbing(new TourProblem(tsp, [0, 1, 2, 3, 4, 5, 6]));
    assert.ok(valid(climbed));
    assert.ok(tsp.value([...climbed, climbed[0]]) >= optimal - 1e-9);
    // the ordinal encoding: gene i picks (gene mod remaining) among the cities not yet visited,
    // so crossover and mutation always give a valid tour
    const decode = (genes) => {
      const rest = [...Array(n).keys()];
      return genes.map((g) => rest.splice(g % rest.length, 1)[0]);
    };
    const fitness = (genes) => 100 - tsp.value([...decode(genes), decode(genes)[0]]);
    const pool = [...Array(n).keys()];
    const best = decode(geneticAlgorithm(initPopulation(30, pool, n), fitness, pool, null, 30));
    assert.ok(valid(best));
    assert.ok(tsp.value([...best, best[0]]) >= optimal - 1e-9);
  }
  // the 7 cities of the three instances of the community answer: their optimal tours, as in the community
  // answer, and hill climbing from the tour 0, 1, ..., 6 finds them
  const instances = [
    [[0.23796462709189137, 0.5442292252959519], [0.36995516654807925, 0.6039200385961945], [0.625720304108054, 0.06552885923981311],
      [0.013167991554874137, 0.83746908209646], [0.25935401432800764, 0.23433096104669637], [0.9956448355104628, 0.47026350752244794],
      [0.8364614512743888, 0.47635320869933495]],
    [[0.7953777363901549, 0.7710533444242457], [0.2936375589891831, 0.3999248364301772], [0.7572331227919857, 0.373923000357958],
      [0.35061715748682687, 0.536956842403011], [0.07617061945251735, 0.2614725429393774], [0.9867893552508322, 0.2487353446641133],
      [0.806722542500113, 0.005807666171849912]],
    [[0.05889783655064684, 0.20075055214988602], [0.44029332129081866, 0.5713271788858642], [0.41979170818884726, 0.6723452075327679],
      [0.9906606717844875, 0.1260285590323753], [0.1624145537526681, 0.4821152789124664], [0.644515434616931, 0.7563054392595282],
      [0.4996130806972451, 0.8830574894234556]]];
  const optima = instances.map((points) => {
    const tsp = new TravelingSalesman(new Map(points.map((p, i) => [i, p])), [0]);
    const optimum = astarSearch(tsp).pathCost, climbed = hillClimbing(new TourProblem(tsp, [0, 1, 2, 3, 4, 5, 6]));
    assert.ok(Math.abs(tsp.value([...climbed, climbed[0]]) - optimum) < 1e-9);
    return optimum.toFixed(4);
  });
  assert.deepEqual(optima, ['2.7012', '2.6456', '2.7664']);
});

/** Complete-state 8 queens: queen c in row s[c]; actions move one queen in its column. */
class QueensLocal extends Problem {
  actions(s) {
    const acts = [];
    s.forEach((r, c) => { for (let row = 0; row < s.length; row++) if (row !== r) acts.push([c, row]); });
    return acts;
  }
  result(s, [c, row]) { const t = [...s]; t[c] = row; return t; }
  value(s) { return -attackingPairs(s); }
}
function attackingPairs(s) {
  let n = 0;
  for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) if (s[a] === s[b] || Math.abs(s[a] - s[b]) === b - a) n++;
  return n;
}

// 4-Beyond-Classical-Search/ex_4
test('ch04_ex4: hill climbing on 8 queens, with random restarts', () => {
  seed(4);
  const rng = mulberry32(4), randomState = () => Array.from({ length: 8 }, () => Math.floor(rng() * 8));
  for (let i = 0; i < 10; i++) {
    const p = new QueensLocal(randomState()), s = hillClimbing(p);
    // a local maximum: no neighbor is strictly better
    assert.ok(p.actions(s).every((a) => p.value(p.result(s, a)) <= p.value(s)));
  }
  const best = randomRestartHillClimbing(new QueensLocal(null), randomState, 100);
  assert.equal(attackingPairs(best), 0);
  // every state has 56 neighbors, as in the community answer
  assert.equal(new QueensLocal(null).actions(randomState()).length, 56);
});

/** Run an AND-OR plan against every outcome: true if every branch reaches a goal. */
function planWorks(problem, state, plan) {
  if (problem.goalTest(state)) return true;
  if (!plan || plan.length !== 2) return false;
  return problem.result(state, plan[0]).every((s) => planWorks(problem, s, plan[1].get(s)));
}

// 4-Beyond-Classical-Search/ex_5
test('ch04_ex5: AND-OR search with a table of solved states', () => {
  /** AND-OR search remembering the plan of every state it solved. */
  function andOrWithTable(problem) {
    const solved = new Map();
    let calls = 0;
    function orSearch(state, path) {
      calls++;
      if (problem.goalTest(state)) return [];
      if (solved.has(state)) return solved.get(state);
      if (path.includes(state)) return null;
      for (const action of problem.actions(state)) {
        const plan = andSearch(problem.result(state, action), [...path, state]);
        if (plan !== null) { solved.set(state, [action, plan]); return [action, plan]; }
      }
      return null;
    }
    function andSearch(states, path) {
      const plan = new Map();
      for (const s of states) { const p = orSearch(s, path); if (p === null) return null; plan.set(s, p); }
      return plan;
    }
    return [orSearch(problem.initial, []), solved];
  }
  for (let i = 1; i <= 8; i++) {
    const p = new GraphProblemStochastic(`State_${i}`, ['State_7', 'State_8'], vacuumWorld);
    const [plan, solved] = andOrWithTable(p);
    assert.ok(planWorks(p, p.initial, plan));
    assert.ok(planWorks(p, p.initial, andOrGraphSearch(p)));
    // every remembered plan works from its own state
    for (const [s, sp] of solved) assert.ok(planWorks(p, s, sp));
  }
});

// 4-Beyond-Classical-Search/ex_6
test('ch04_ex6: a cyclic plan for the slippery vacuum world', () => {
  // state [location, dirtA, dirtB]; Left and Right may fail and leave the agent where it is
  class Slippery extends Problem {
    actions() { return ['Suck', 'Left', 'Right']; }
    result([loc, a, b], action) {
      if (action === 'Suck') return [loc === 'A' ? [loc, 0, b] : [loc, a, 0]];
      const to = action === 'Left' ? 'A' : 'B';
      return to === loc ? [[loc, a, b]] : [[to, a, b], [loc, a, b]];
    }
    goalTest([, a, b]) { return !a && !b; }
  }
  const p = new Slippery(['A', 1, 1]);
  assert.equal(andOrGraphSearch(p), null);
  // strong cyclic planning: keep the states from which every outcome stays in the set and some
  // outcome gets closer to the goal; the plan labels each state with its action
  const states = [];
  for (const loc of ['A', 'B']) for (const a of [0, 1]) for (const b of [0, 1]) states.push([loc, a, b]);
  const policy = new Map(), dist = new Map(states.filter((s) => p.goalTest(s)).map((s) => [stateKey(s), 0]));
  for (let changed = true; changed;) {
    changed = false;
    for (const s of states) {
      if (dist.has(stateKey(s))) continue;
      for (const a of p.actions(s)) {
        const outs = p.result(s, a);
        const known = outs.filter((o) => dist.has(stateKey(o)));
        if (known.length && outs.every((o) => stateKey(o) === stateKey(s) || dist.has(stateKey(o)))) {
          dist.set(stateKey(s), 1 + Math.min(...known.map((o) => dist.get(stateKey(o)))));
          policy.set(stateKey(s), a);
          changed = true;
          break;
        }
      }
    }
  }
  assert.equal(dist.size, states.length);
  // [Suck, L: Right, if State = 5 then L else Suck], as in the community answer
  assert.equal(policy.get(stateKey(['A', 1, 1])), 'Suck');
  assert.equal(policy.get(stateKey(['A', 0, 1])), 'Right');
  assert.equal(policy.get(stateKey(['B', 0, 1])), 'Suck');
  // from every state reachable under the plan the goal stays reachable: it terminates with probability 1
  const reach = new Set([stateKey(p.initial)]), queue = [p.initial];
  for (let h = 0; h < queue.length; h++) {
    const s = queue[h];
    if (p.goalTest(s)) continue;
    assert.ok(policy.has(stateKey(s)));
    for (const o of p.result(s, policy.get(stateKey(s)))) if (!reach.has(stateKey(o))) { reach.add(stateKey(o)); queue.push(o); }
  }
  // and a run where the moves slip a few times still ends clean
  const rng = mulberry32(6);
  let s = p.initial, steps = 0;
  while (!p.goalTest(s)) { const outs = p.result(s, policy.get(stateKey(s))); s = outs[Math.floor(rng() * outs.length)]; steps++; }
  assert.ok(steps >= 3);
});

/** Sensorless search over sets of physical states (sorted lists of keys). */
class Sensorless extends Problem {
  constructor(initial, actions, result, goalTest) { super([...initial].sort()); this.acts = actions; this.res = result; this.goalTestState = goalTest; }
  actions() { return this.acts; }
  result(belief, a) { return [...new Set(belief.flatMap((s) => this.res(s, a)))].sort(); }
  goalTest(belief) { return belief.every((s) => this.goalTestState(s)); }
}

// 4-Beyond-Classical-Search/ex_7
test('ch04_ex7: sensorless vacuum world with h(b) = max over b of h*(s)', () => {
  // deterministic two-square vacuum world: 'L' or 'R', then dirt in A and B
  const states = [];
  for (const l of 'LR') for (const a of '01') for (const b of '01') states.push(l + a + b);
  const result = (s, act) => {
    if (act === 'Left') return ['L' + s.slice(1)];
    if (act === 'Right') return ['R' + s.slice(1)];
    return [s[0] === 'L' ? s[0] + '0' + s[2] : s.slice(0, 2) + '0'];
  };
  const goal = (s) => s.endsWith('00');
  class Physical extends Problem {
    actions() { return ['Left', 'Right', 'Suck']; }
    result(s, a) { return result(s, a)[0]; }
    goalTest(s) { return goal(s); }
  }
  const hStar = Object.fromEntries(states.map((s) => [s, breadthFirstGraphSearch(new Physical(s)).depth]));
  const make = (init) => new Sensorless(init, ['Left', 'Right', 'Suck'], result, goal);
  const h = (node) => Math.max(...node.state.map((s) => hStar[s]));
  for (const init of [states, ['L11', 'R11'], ['L10', 'R01', 'L00']]) {
    const cost = breadthFirstGraphSearch(make(init)).depth;
    assert.ok(h(new Node([...init].sort())) <= cost);
    assert.equal(astarSearch(make(init), h).pathCost, cost);
  }
  assert.equal(breadthFirstGraphSearch(make(states)).depth, 4);
  // as in the community answer
  assert.deepEqual(Object.values(hStar).sort(), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.equal(h(new Node([...states].sort())), 3);
  let exact = 0;
  for (let mask = 1; mask < 2 ** states.length; mask++) {
    const belief = states.filter((_, i) => mask & (1 << i));
    exact += h(new Node([...belief].sort())) === breadthFirstGraphSearch(make(belief)).depth;
  }
  assert.equal(exact, 95);
  const expanded = [h, () => 0].map((heuristic) => {
    const p = make(states);
    let count = 0;
    p.actions = () => { count++; return p.acts; };
    astarSearch(p, heuristic);
    return count;
  });
  assert.deepEqual(expanded, [10, 10]);
});

/** The erratic vacuum world with the agent's actions applied blindly: a missing action
 * leaves the state unchanged. */
const erratic = (s, a) => vacuumWorld.get(s, a) ?? [s];
const erraticGoal = (s) => s === 'State_7' || s === 'State_8';

/** Breadth-first search over belief states, counting the beliefs it reaches. */
function exhaust(problem) {
  const [node] = [breadthFirstGraphSearch(problem)];
  const seen = new Set([stateKey(problem.initial)]), queue = [problem.initial];
  for (let h = 0; h < queue.length; h++) {
    for (const a of problem.actions(queue[h])) {
      const b = problem.result(queue[h], a);
      if (!seen.has(stateKey(b))) { seen.add(stateKey(b)); queue.push(b); }
    }
  }
  return [node, [...seen].map((k) => JSON.parse(k))];
}

// 4-Beyond-Classical-Search/ex_10
test('ch04_ex10: sensorless erratic vacuum world from all eight states', () => {
  const states = Array.from({ length: 8 }, (_, i) => `State_${i + 1}`);
  const p = new Sensorless(states, ['Left', 'Right', 'Suck'], erratic, erraticGoal);
  const [node, beliefs] = exhaust(p);
  assert.equal(node, null);
  assert.ok(beliefs.length > 1);
  assert.ok(beliefs.every((b) => !p.goalTest(b)));
  // as in the community answer: only three belief states are reachable
  const left = ['State_1', 'State_3', 'State_5', 'State_7'], right = ['State_2', 'State_4', 'State_6', 'State_8'];
  assert.deepEqual(beliefs.map(String).sort(), [states, left, right].map(String).sort());
  for (const b of [states, left, right]) assert.deepEqual(p.result(b, 'Suck'), b);
});

// 4-Beyond-Classical-Search/ex_11
test('ch04_ex11: sensorless erratic vacuum world from the left-square states', () => {
  const p = new Sensorless(['State_1', 'State_3', 'State_5', 'State_7'], ['Left', 'Right', 'Suck'], erratic, erraticGoal);
  const [node, beliefs] = exhaust(p);
  assert.equal(node, null);
  assert.ok(beliefs.every((b) => !p.goalTest(b)));
  // two belief states, Suck leaves each unchanged, as in the community answer
  const left = ['State_1', 'State_3', 'State_5', 'State_7'], right = ['State_2', 'State_4', 'State_6', 'State_8'];
  assert.deepEqual(beliefs.map(String).sort(), [left, right].map(String).sort());
  assert.deepEqual(p.result(left, 'Suck'), left);
  assert.deepEqual(p.result(right, 'Suck'), right);
  assert.deepEqual(p.result(left, 'Right'), right);
  assert.deepEqual(p.result(right, 'Left'), left);
});

// 4-Beyond-Classical-Search/ex_13
test('ch04_ex13: the 3x3 maze with unknown internal walls', () => {
  const squares = [];
  for (let x = 1; x <= 3; x++) for (let y = 1; y <= 3; y++) squares.push([x, y]);
  const edges = [];
  squares.forEach((a, i) => squares.slice(i + 1).forEach((b) => { if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1) edges.push([a, b]); }));
  assert.equal(edges.length, 12); // as in the community answer
  assert.equal(2 ** edges.length, 4096); // as in the community answer
  assert.equal(squares.length * 2 ** edges.length, 36864); // as in the community answer
  assert.equal(squares.length * 3 ** edges.length, 4782969); // as in the community answer
  // the moves out of (1, 1) that may be blocked by an internal wall
  const openMoves = Object.values(directions4).filter(([dx, dy]) => squares.some(([x, y]) => x === 1 + dx && y === 1 + dy));
  assert.ok(openMoves.length === 2 && 2 ** openMoves.length === 4); // as in the community answer
});

// 4-Beyond-Classical-Search/ex_14
test('ch04_ex14: the depth-first contingency plan of the maze with unknown walls', () => {
  // as in the community answer: the depth-first contingency plan from (3,3) to (1,1) in the 3x3 maze
  // with unknown internal walls, trying Left, Down, Right, Up, over all 2^12 wall configurations
  const cells = [];
  for (const x of [1, 2, 3]) for (const y of [1, 2, 3]) cells.push([x, y]);
  const edges = [...cells.filter(([x]) => x < 3).map(([x, y]) => [[x, y], [x + 1, y]]),
    ...cells.filter(([, y]) => y < 3).map(([x, y]) => [[x, y], [x, y + 1]])];
  const moves = [[-1, 0], [0, -1], [1, 0], [0, 1]]; // Left, Down, Right, Up
  const inside = ([x, y]) => x >= 1 && x <= 3 && y >= 1 && y <= 3;
  const run = (walls) => {
    const legal = ([x, y]) => moves.filter(([dx, dy]) => inside([x + dx, y + dy]) && !walls.has([[x, y], [x + dx, y + dy]].map(String).sort().join('|')))
      .map(String).join(' ');
    let c = [3, 3], nMoves = 0;
    const visited = new Set([String(c)]), path = [c], percepts = [legal(c)];
    while (String(c) !== '1,1') {
      const next = moves.filter(([dx, dy]) => legal(c).split(' ').includes(String([dx, dy])))
        .map(([dx, dy]) => [c[0] + dx, c[1] + dy]).filter((n) => !visited.has(String(n)));
      if (next.length) { c = next[0]; visited.add(String(c)); path.push(c); }
      else {
        path.pop();
        if (!path.length) break;
        c = path.at(-1);
      }
      nMoves++;
      percepts.push(legal(c));
    }
    return [percepts, nMoves];
  };
  assert.equal(edges.length, 12);
  const runs = [];
  for (let bits = 0; bits < 2 ** 12; bits++) {
    runs.push(run(new Set(edges.filter((_, i) => bits & (1 << i)).map((e) => e.map(String).sort().join('|')))));
  }
  const leaves = new Set(runs.map(([p]) => p.join(';'))), nodes = new Set();
  for (const [p] of runs) for (let i = 0; i <= p.length; i++) nodes.add(p.slice(0, i).join(';') + '#' + i);
  assert.equal(new Set(runs.map(([p]) => p[0])).size, 4);
  assert.equal(leaves.size, 706);
  assert.equal(nodes.size, 2989);
  assert.equal(Math.max(...runs.map(([, n]) => n)), 14);
});

// 4-Beyond-Classical-Search/ex_15
test('ch04_ex15: hill climbing stops in a pocket, LRTA* gets out', () => {
  // a U-shaped obstacle opening towards the start: P is the bottom of the pocket
  const at = { S: [0, 0], P: [5, 0], A: [2, 5], B: [8, 5], G: [10, 0] };
  const edges = { S: ['P', 'A'], P: ['S'], A: ['S', 'B'], B: ['A', 'G'], G: ['B'] };
  class Scene extends Problem {
    actions(v) { return edges[v]; }
    result(v, w) { return w; }
    value(v) { return -distance(at[v], at.G); }
  }
  assert.equal(hillClimbing(new Scene('S', 'G')), 'P');
  const graph = new Graph(Object.fromEntries(Object.entries(edges).map(([v, ws]) => [v, Object.fromEntries(ws.map((w) => [w, w]))])));
  graph.leastCosts = Object.fromEntries(Object.keys(at).map((v) => [v, Math.round(distance(at[v], at.G))]));
  const agent = new LRTAStarAgent(new OnlineSearchProblem('S', 'G', graph));
  let state = 'S', steps = 0;
  for (let a = agent.program(state); a !== null && steps < 50; a = agent.program(state), steps++) state = graph.get(state)[a];
  assert.equal(state, 'G');
  assert.ok(steps < 50);
});

// 4-Beyond-Classical-Search/ex_16
test('ch04_ex16: online DFS on the infinite grid, and a complete variant', () => {
  const moves = { right: [1, 0], up: [0, 1], left: [-1, 0], down: [0, -1] };
  const step = ([x, y], a) => [x + moves[a][0], y + moves[a][1]];
  class Plane extends Problem {
    // OnlineDFSAgent tries the last untried action first, so this order tries right, up, left, down
    actions() { return ['down', 'left', 'up', 'right']; }
    goalTest(s) { return s[0] === 1 && s[1] === -1; }
  }
  const N = 200;
  const dfs = new OnlineDFSAgent(new Plane([0, 0]));
  let s = [0, 0];
  for (let i = 0; i < N; i++) { const a = dfs.program(s); if (a === null) break; s = step(s, a); }
  assert.deepEqual(s, [N, 0]);
  // online iterative deepening: depth-bounded DFS from the start, walking back after each branch
  function* deepening(goalTest) {
    const back = { right: 'left', left: 'right', up: 'down', down: 'up' };
    function* dls(pos, depth, onPath) {
      if (goalTest(pos)) return true;
      if (depth === 0) return false;
      for (const a of Object.keys(moves)) {
        const next = step(pos, a);
        if (onPath.has(stateKey(next))) continue;
        yield a;
        onPath.add(stateKey(next));
        if (yield* dls(next, depth - 1, onPath)) return true;
        onPath.delete(stateKey(next));
        yield back[a];
      }
      return false;
    }
    for (let d = 0; ; d++) if (yield* dls([0, 0], d, new Set(['[0,0]']))) return;
  }
  const p = new Plane([0, 0]);
  s = [0, 0];
  let n = 0;
  for (const a of deepening((pos) => p.goalTest(pos))) { s = step(s, a); if (++n > N) break; }
  assert.deepEqual(s, [1, -1]);
  assert.ok(n <= N);
  // online DFS only walks along the positive x axis, as in the community answer
  const agent = new OnlineDFSAgent(new Plane([0, 0])), seen = new Set();
  s = [0, 0];
  for (let i = 0; i < 50; i++) { seen.add(String(s)); s = step(s, agent.program(s)); }
  assert.deepEqual([...seen], Array.from({ length: 50 }, (_, x) => String([x, 0])));
  // the complete agent of the community answer goal-tests the observed successors before walking: it
  // visits (0, 0), (1, 0), (1, -1), as in the community answer
  const visited = [[0, 0]];
  const dls = (pos, limit, onPath) => {
    for (const a of Object.keys(moves)) if (p.goalTest(step(pos, a))) { visited.push(step(pos, a)); return true; }
    if (limit === 0) return false;
    for (const a of Object.keys(moves)) {
      const next = step(pos, a);
      if (onPath.has(String(next))) continue;
      visited.push(next);
      if (dls(next, limit - 1, new Set([...onPath, String(next)]))) return true;
      visited.push(pos);
    }
    return false;
  };
  for (let limit = 0; !dls([0, 0], limit, new Set(['0,0'])); limit++);
  assert.deepEqual(visited, [[0, 0], [1, 0], [1, -1]]);
});

// The world of exercise 3.9, with the goal in the top right corner
const POLYGONS = [[[2, 1], [4, 1], [4, 4], [2, 4]], [[5, 2], [7, 3], [6, 6]], [[1, 5], [3, 5], [3, 7], [1, 7]]];
const GOAL = [8, 7];

// Run the agent until it has reached the goal `episodes` times; the world, the agent, its program
// and, per episode, the start and the distance travelled
function navigate(error, recovery, s, episodes = 20, maxSteps = 1000) {
  const world = new PolygonWorld(POLYGONS, GOAL, { error, rand: mulberry32(s) });
  const program = new PolygonNavigationAgentProgram(world.obstacles(), GOAL, recovery);
  const agent = new Agent((percept) => program.program(percept));
  world.addThing(agent);
  const runs = [];
  let start = agent.location, travelled = 0;
  for (let k = 0; k < maxSteps && world.goalsReached < episodes; k++) {
    const goals = world.goalsReached;
    world.step();
    if (world.goalsReached > goals) { runs.push([start, world.distance - travelled]); start = agent.location; travelled = world.distance; }
  }
  return { world, agent, program, runs };
}

// 4-Beyond-Classical-Search/ex_12
test('ch04_ex12: the polygon-world agent localises, reaches the goal, and recovers from motion errors', () => {
  const { world, agent, runs } = navigate(0, 'replan', 12);
  assert.equal(world.goalsReached, 20);
  assert.equal(runs.length, 20);
  assert.ok(Math.abs(agent.performance - (1000 * 20 - world.distance)) < 1e-6);
  for (const [start, travelled] of runs) { // each run is a shortest path from where the agent landed
    const best = astarSearch(new PolygonNavigationProblem(start, GOAL, world.obstacles())).pathCost;
    assert.ok(Math.abs(travelled - best) < 1e-6 && travelled >= distance(start, GOAL) - 1e-9);
  }
  // with motion errors every recovery scheme still reaches the goal every time
  const totals = {};
  for (const recovery of ['back', 'route', 'replan']) {
    totals[recovery] = 0;
    let twoErrors = 0;
    for (let s = 0; s < 10; s++) {
      const r = navigate(0.3, recovery, s);
      assert.equal(r.world.goalsReached, 20);
      assert.ok(Math.abs(r.agent.performance - (1000 * 20 - r.world.distance)) < 1e-6);
      totals[recovery] += r.world.distance;
      twoErrors += r.program.log.join(' ').split('at the goal').filter((e) => e.split('motion error').length > 2).length;
    }
    assert.ok(twoErrors > 0); // the agent overcomes two motion errors in a run
  }
  // going back to where the error happened costs more than replanning from where one is
  assert.ok(totals.replan < totals.back);
  // the community answer measures 11.63, 7.29 and 6.61 per episode over 200 episodes with numpy's
  // generator; with this one the distances differ by less than 15% and keep their order
  const answer = { back: 11.63, route: 7.29, replan: 6.61 };
  for (const r of Object.keys(answer)) assert.ok(Math.abs(totals[r] / 200 / answer[r] - 1) < 0.15, r);
  assert.ok(totals.back > totals.route && totals.route > totals.replan);
  // without errors, 100 episodes: 501.9 in the community answer, within 5% here
  const free = navigate(0, 'replan', 12, 100);
  assert.equal(free.world.goalsReached, 100);
  assert.ok(Math.abs(free.world.distance / 501.9 - 1) < 0.05);
  assert.ok(Math.abs(free.agent.performance - (1000 * 100 - free.world.distance)) < 1e-6);
});

// The scene of the figure (geometric-scene), in the units of its drawing
const FIGURE_POLYGONS = [
  [[1255.16, 585.992], [1073.1, 1214.09], [909.242, 585.992]],
  [[1592.2, 792.758], [1716.1, 221.57], [1979.44, 470.551]],
  [[1878.71, 672.465], [1878.71, 1491.73], [2402.12, 1491.73], [2402.12, 672.465]],
  [[281.148, 26.1602], [281.148, 422.141], [1532.79, 422.141], [1532.79, 26.1602]],
  [[221.973, 717.98], [656.637, 617.848], [893.313, 1136.71], [602.016, 1537.24], [146.875, 1127.61]],
  [[2677.48, 444.898], [2679.76, 133.121], [2424.87, 5.67969], [2179.1, 151.328], [2179.1, 442.621], [2461.29, 633.781]],
  [[2661.84, 1505.6], [2807.69, 1350.64], [2734.77, 584.961], [2470.41, 1387.1]],
  [[1590.6, 1537.33], [1809.38, 1309.44], [1280.67, 999.52], [1280.67, 1500.86]]];
const FIGURE_S = [165.02, 204.059], FIGURE_G = [2880.02, 1479.07];

test('ch04_ex15: greedy descent on the straight-line distance in the scene of the figure', () => {
  const world = new PolygonWorld(FIGURE_POLYGONS, FIGURE_G, { width: 3000, height: 1600 });
  const problem = new PolygonNavigationProblem(FIGURE_S, FIGURE_G, world.obstacles());
  let state = FIGURE_S;
  const path = [FIGURE_S];
  while (String(state) !== String(FIGURE_G)) {
    const best = problem.actions(state).reduce((a, b) => (distance(b, FIGURE_G) < distance(a, FIGURE_G) ? b : a));
    assert.ok(distance(best, FIGURE_G) < distance(state, FIGURE_G)); // never stuck here
    state = best;
    path.push(state);
  }
  // as in the community answer: pentagon left and top vertices, quadrilateral top-left corner, top of
  // the thin quadrilateral, G; about 3816 against 3344
  assert.deepEqual(path, [FIGURE_S, [146.875, 1127.61], [602.016, 1537.24], [1590.6, 1537.33], [2661.84, 1505.6], FIGURE_G]);
  const length = path.slice(1).reduce((sum, q, i) => sum + distance(path[i], q), 0);
  const shortest = astarSearch(problem).pathCost;
  assert.equal(Math.round(length), 3816);
  assert.equal(Math.round(shortest), 3344);
  assert.equal((length / shortest - 1).toFixed(2), '0.14');
});
