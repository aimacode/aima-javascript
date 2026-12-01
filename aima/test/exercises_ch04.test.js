import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seed, mulberry32, stateKey, Problem, Node, Graph, GraphProblem, GraphProblemStochastic, vacuumWorld,
  PeakFindingProblem, TravelingSalesman, distance, breadthFirstGraphSearch, astarSearch, hillClimbing,
  randomRestartHillClimbing, localBeamSearch, simulatedAnnealing, andOrGraphSearch, geneticAlgorithm,
  initPopulation, OnlineSearchProblem, OnlineDFSAgent, LRTAStarAgent, PolygonNavigationProblem,
  PolygonNavigationAgentProgram,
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
});

// 4-Beyond-Classical-Search/ex_11
test('ch04_ex11: sensorless erratic vacuum world from the left-square states', () => {
  const p = new Sensorless(['State_1', 'State_3', 'State_5', 'State_7'], ['Left', 'Right', 'Suck'], erratic, erraticGoal);
  const [node, beliefs] = exhaust(p);
  assert.equal(node, null);
  assert.ok(beliefs.every((b) => !p.goalTest(b)));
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
});
