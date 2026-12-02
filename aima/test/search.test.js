import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seed, Problem, Node, KeyedPriorityQueue, Graph, GraphProblem, GraphProblemStochastic, UndirectedGraph,
  romaniaMap, vacuumWorld, oneDimStateSpace, EightPuzzle, NQueensProblem, TravelingSalesman, PourProblem,
  GridProblem, PeakFindingProblem, directions4, directions8, SimpleProblemSolvingAgentProgram,
  breadthFirstTreeSearch, depthFirstTreeSearch, breadthFirstGraphSearch, depthFirstGraphSearch,
  bestFirstGraphSearch, uniformCostSearch, uniformCostTreeSearch, depthLimitedSearch, iterativeDeepeningSearch,
  bidirectionalBreadthFirstSearch, bidirectionalSearch, greedyBestFirstGraphSearch, astarSearch, astarTreeSearch,
  iterativeDeepeningAstarSearch, recursiveBestFirstSearch, smaStarSearch, hillClimbing, stochasticHillClimbing,
  firstChoiceHillClimbing, randomRestartHillClimbing, localBeamSearch, simulatedAnnealing, andOrGraphSearch,
  geneticAlgorithm, initPopulation, OnlineSearchProblem, OnlineDFSAgent, LRTAStarAgent, SlidingManipulatorsProblem,
  PolygonNavigationProblem, PolygonNavigationAgentProgram,
} from '../search.js';
import { PolygonObstacle } from '../agents.js';

const romania = () => new GraphProblem('Arad', 'Bucharest', romaniaMap);
const optimal = ['Sibiu', 'Rimnicu', 'Pitesti', 'Bucharest'];
const eightPuzzle = () => new EightPuzzle([1, 2, 3, 4, 5, 7, 8, 6, 0]);

test('Problem: goal test, path cost, abstract methods', () => {
  const p = new Problem('A', 'B');
  assert.ok(p.goalTest('B') && !p.goalTest('A'));
  assert.ok(new Problem('A', ['B', 'C']).goalTest('C'));
  assert.equal(p.pathCost(3, 'A', 'go', 'B'), 4);
  assert.throws(() => p.actions('A'));
  assert.throws(() => p.result('A', 'go'));
});

test('Node: child, path, solution, expand', () => {
  const root = new Node('Arad');
  const child = root.childNode(romania(), 'Sibiu');
  const grandchild = child.childNode(romania(), 'Fagaras');
  assert.deepEqual([child.state, child.action, child.pathCost, child.depth], ['Sibiu', 'Sibiu', 140, 1]);
  assert.equal(grandchild.pathCost, 239);
  assert.equal(grandchild.depth, 2);
  assert.deepEqual(grandchild.path(), [root, child, grandchild]);
  assert.deepEqual(grandchild.solution(), ['Sibiu', 'Fagaras']);
  assert.deepEqual(grandchild.pathStates(), ['Arad', 'Sibiu', 'Fagaras']);
  assert.deepEqual(root.expand(romania()).map((n) => n.state).sort(), ['Sibiu', 'Timisoara', 'Zerind']);
  assert.equal(new Node('Sibiu').key, child.key);
});

test('Node edge cases: the root alone', () => {
  // the root has no parent and no action, depth and path cost 0, and a path of itself only
  const root = new Node('Arad');
  assert.deepEqual([root.parent, root.action, root.depth, root.pathCost], [null, null, 0, 0]);
  assert.deepEqual(root.path(), [root]);
  assert.deepEqual(root.solution(), []);
  assert.deepEqual(root.pathStates(), ['Arad']);
});

test('KeyedPriorityQueue: lowest f first, FIFO on ties, keyed by state', () => {
  const q = new KeyedPriorityQueue((n) => n.pathCost);
  for (const [s, c] of [['a', 3], ['b', 1], ['c', 3], ['d', 2]]) q.push(new Node(s, null, null, c));
  assert.equal(q.length, 4);
  assert.ok(q.has(new Node('c')));
  assert.equal(q.get(new Node('d')), 2);
  q.delete(new Node('d'));
  q.push(new Node('d', null, null, 5));
  assert.deepEqual([q.pop(), q.pop(), q.pop(), q.pop()].map((n) => n.state), ['b', 'a', 'c', 'd']);
  assert.equal(q.length, 0);
});

test('romaniaMap (Figure 3.1) is undirected and has locations', () => {
  assert.equal(romaniaMap.get('Bucharest', 'Pitesti'), 101);
  assert.equal(romaniaMap.get('Pitesti', 'Bucharest'), 101);
  assert.equal(romaniaMap.nodes().length, 20);
  assert.equal(romania().findMinEdge(), 70);
  // the straight-line distances to Bucharest of Figure 3.16, from the coordinates for other goals
  assert.equal(romania().h(new Node('Arad')), 366);
  assert.equal(new GraphProblem('Arad', 'Sibiu', romaniaMap).h(new Node('Arad')), 121);
});

test('A* from Arad expands Rimnicu before Fagaras, as in Figure 3.18', () => {
  const expanded = [], original = Node.prototype.expand, p = romania();
  Node.prototype.expand = function (problem) { expanded.push([this.state, this.pathCost + p.h(this)]); return original.call(this, problem); };
  try { astarSearch(p); } finally { Node.prototype.expand = original; }
  assert.deepEqual(expanded, [['Arad', 366], ['Sibiu', 393], ['Rimnicu', 413], ['Fagaras', 415], ['Pitesti', 417]]);
});

test('breadthFirstTreeSearch and depthFirstTreeSearch (tree search)', () => {
  assert.deepEqual(breadthFirstTreeSearch(romania()).solution(), ['Sibiu', 'Fagaras', 'Bucharest']);
  assert.deepEqual(depthFirstTreeSearch(new NQueensProblem(8)).solution(), [7, 3, 0, 2, 5, 1, 6, 4]);
});

test('breadthFirstGraphSearch and depthFirstGraphSearch (graph search)', () => {
  assert.deepEqual(breadthFirstGraphSearch(romania()).solution(), ['Sibiu', 'Fagaras', 'Bucharest']);
  assert.deepEqual(breadthFirstGraphSearch(new NQueensProblem(8)).solution(), [0, 4, 7, 5, 2, 6, 1, 3]);
  const dfs = depthFirstGraphSearch(romania());
  assert.equal(dfs.state, 'Bucharest');
  assert.equal(dfs.pathStates()[0], 'Arad');
  assert.equal(new Set(dfs.pathStates()).size, dfs.depth + 1);
  assert.equal(breadthFirstGraphSearch(new GraphProblem('A', 'C', UndirectedGraph({ A: { B: 1 }, C: { D: 1 } }))), null);
});

test('bestFirstGraphSearch orders the frontier by f', () => {
  assert.deepEqual(bestFirstGraphSearch(romania(), (n) => n.state).solution(), ['Sibiu', 'Fagaras', 'Bucharest']);
  const reversed = (n) => [...n.state].reverse().join('');
  assert.deepEqual(bestFirstGraphSearch(romania(), reversed).solution(),
    ['Timisoara', 'Lugoj', 'Mehadia', 'Drobeta', 'Craiova', 'Pitesti', 'Bucharest']);
});

test('uniformCostSearch finds the cheapest path', () => {
  const node = uniformCostSearch(romania());
  assert.deepEqual(node.solution(), optimal);
  assert.equal(node.pathCost, 418);
  assert.deepEqual(uniformCostSearch(new NQueensProblem(8)).solution(), [0, 4, 7, 5, 2, 6, 1, 3]);
  assert.equal(uniformCostTreeSearch(romania()).pathCost, 418);
});

test('depthLimitedSearch and iterativeDeepeningSearch', () => {
  assert.equal(depthLimitedSearch(romania(), 3).state, 'Bucharest');
  assert.equal(depthLimitedSearch(romania(), 2), 'cutoff');
  assert.equal(depthLimitedSearch(romania()).state, 'Bucharest');
  assert.deepEqual(iterativeDeepeningSearch(romania()).solution(), ['Sibiu', 'Fagaras', 'Bucharest']);
});

test('bidirectionalBreadthFirstSearch meets in the middle with the fewest steps', () => {
  const node = bidirectionalBreadthFirstSearch(romania());
  assert.deepEqual(node.pathStates(), ['Arad', 'Sibiu', 'Fagaras', 'Bucharest']);
  assert.equal(node.pathCost, 450);
  for (const [start, goal] of [['Zerind', 'Eforie'], ['Neamt', 'Timisoara'], ['Oradea', 'Mehadia']]) {
    const p = new GraphProblem(start, goal, romaniaMap);
    const n = bidirectionalBreadthFirstSearch(p);
    assert.equal(n.pathStates()[0], start);
    assert.equal(n.state, goal);
    assert.equal(n.depth, breadthFirstGraphSearch(p).depth);
  }
  assert.deepEqual(bidirectionalBreadthFirstSearch(new EightPuzzle([1, 2, 3, 4, 5, 6, 0, 7, 8])).solution(), ['RIGHT', 'RIGHT']);
  assert.equal(bidirectionalBreadthFirstSearch(eightPuzzle()).depth, breadthFirstGraphSearch(eightPuzzle()).depth);
  assert.equal(bidirectionalBreadthFirstSearch(new GraphProblem('A', 'C', UndirectedGraph({ A: { B: 1 }, C: { D: 1 } }))), null);
});

test('bidirectionalSearch (MM) returns the goal node of an optimal path', () => {
  const node = bidirectionalSearch(romania());
  assert.deepEqual(node.pathStates(), ['Arad', ...optimal]);
  assert.equal(node.pathCost, 418);
  const p = new GraphProblem('Oradea', 'Eforie', romaniaMap);
  const n = bidirectionalSearch(p);
  assert.equal(n.pathStates()[0], 'Oradea');
  assert.equal(n.state, 'Eforie');
  assert.equal(n.pathCost, uniformCostSearch(p).pathCost);
  assert.equal(bidirectionalSearch(eightPuzzle()).pathCost, 12);
  assert.deepEqual(bidirectionalSearch(new EightPuzzle([1, 2, 3, 4, 5, 6, 0, 7, 8])).solution(), ['RIGHT', 'RIGHT']);
});

test('greedyBestFirstGraphSearch goes through Fagaras', () => {
  const p = romania();
  const node = greedyBestFirstGraphSearch(p, (n) => p.h(n));
  assert.deepEqual(node.solution(), ['Sibiu', 'Fagaras', 'Bucharest']);
  assert.equal(node.pathCost, 450);
});

test('astarSearch is optimal', () => {
  assert.deepEqual(astarSearch(romania()).solution(), optimal);
  assert.deepEqual(astarSearch(eightPuzzle()).solution(),
    ['LEFT', 'LEFT', 'UP', 'RIGHT', 'RIGHT', 'DOWN', 'LEFT', 'UP', 'LEFT', 'DOWN', 'RIGHT', 'RIGHT']);
  assert.deepEqual(astarSearch(new NQueensProblem(8)).solution(), [7, 1, 3, 0, 6, 4, 2, 5]);
  assert.equal(astarTreeSearch(romania()).pathCost, 418);
});

test('iterativeDeepeningAstarSearch is optimal', () => {
  assert.deepEqual(iterativeDeepeningAstarSearch(romania()).solution(), optimal);
  assert.equal(iterativeDeepeningAstarSearch(eightPuzzle()).pathCost, 12);
});

test('recursiveBestFirstSearch (Figure 3.22)', () => {
  assert.deepEqual(recursiveBestFirstSearch(romania()).solution(), optimal);
  assert.deepEqual(recursiveBestFirstSearch(new EightPuzzle([2, 4, 3, 1, 5, 6, 7, 8, 0])).solution(),
    ['UP', 'LEFT', 'UP', 'LEFT', 'DOWN', 'RIGHT', 'RIGHT', 'DOWN']);
});

test('smaStarSearch finds the best path that fits in memory', () => {
  assert.deepEqual(smaStarSearch(romania(), 100).solution(), optimal);
  assert.equal(smaStarSearch(new EightPuzzle([2, 4, 3, 1, 5, 6, 7, 8, 0]), 100).pathCost, 8);
  assert.equal(smaStarSearch(romania(), 8).pathCost, 418);
  assert.deepEqual(smaStarSearch(romania(), 4).solution(), ['Sibiu', 'Fagaras', 'Bucharest']);
  assert.equal(smaStarSearch(romania(), 3), null);
});

test('EightPuzzle: actions, result, goal test, solvability', () => {
  const p = eightPuzzle();
  assert.deepEqual(p.actions([0, 1, 2, 3, 4, 5, 6, 7, 8]), ['DOWN', 'RIGHT']);
  assert.deepEqual(p.actions([4, 8, 1, 6, 0, 2, 3, 5, 7]), ['UP', 'DOWN', 'LEFT', 'RIGHT']);
  assert.deepEqual(p.result([0, 1, 2, 3, 4, 5, 6, 7, 8], 'DOWN'), [3, 1, 2, 0, 4, 5, 6, 7, 8]);
  assert.ok(p.goalTest([1, 2, 3, 4, 5, 6, 7, 8, 0]));
  assert.ok(p.checkSolvability([6, 3, 5, 1, 8, 4, 2, 0, 7]));
  assert.ok(!p.checkSolvability([1, 2, 3, 4, 5, 6, 8, 7, 0]));
  assert.equal(p.h(new Node([1, 2, 3, 4, 5, 7, 8, 6, 0])), 3);
});

test('NQueensProblem: conflicts and goal test', () => {
  const q = new NQueensProblem(8);
  assert.ok(q.goalTest([7, 3, 0, 2, 5, 1, 6, 4]));
  assert.ok(!q.goalTest([0, 1, 2, 3, 4, 5, 6, 7]));
  assert.ok(q.conflict(0, 0, 1, 1) && !q.conflict(7, 0, 1, 1));
  assert.deepEqual(q.actions([0, -1, -1, -1, -1, -1, -1, -1]), [2, 3, 4, 5, 6, 7]);
  assert.equal(q.h(new Node([0, 1, 2, 3, 4, 5, 6, 7])), 56);
});

test('TravelingSalesman: A* with the MST heuristic finds the optimal tour', () => {
  const cities = new Map([[0, [0, 0]], [1, [0, 1]], [2, [1, 1]], [3, [1, 0]], [4, [0.5, 2]]]);
  const tsp = new TravelingSalesman(cities, [0]);
  const tour = astarSearch(tsp).state;
  assert.equal(tour[0], 0);
  assert.equal(tour.at(-1), 0);
  assert.equal(new Set(tour).size, 5);
  assert.ok(Math.abs(tsp.value(tour) - (3 + Math.sqrt(5))) < 1e-9);
  assert.ok(Math.abs(tsp.tspKruskal([0, 1, 2, 3]) - 3) < 1e-9);
});

test('PourProblem: measure 4 with jugs of 3 and 5', () => {
  const p = new PourProblem([0, 0], [4], [3, 5]);
  const node = breadthFirstGraphSearch(p);
  assert.ok(node.state.includes(4));
  assert.equal(node.depth, 6);
  assert.deepEqual(p.result([3, 4], ['Pour', 0, 1]), [2, 5]);
});

test('GridProblem: A* around obstacles', () => {
  const p = new GridProblem([0, 0], [2, 0], 3, 3, [[1, 0], [1, 1]]);
  const node = astarSearch(p);
  assert.equal(node.pathCost, 6);
  assert.ok(node.pathStates().every((c) => p.passable(c)));
  assert.equal(astarSearch(new GridProblem([0, 0], [2, 2], 3, 3, [], directions8)).pathCost, 2);
});

test('SimpleProblemSolvingAgentProgram follows its plan and replans', () => {
  class Agent extends SimpleProblemSolvingAgentProgram {
    updateState(state, percept) { return percept; }
    formulateGoal(state) { return 'Bucharest'; }
    formulateProblem(state, goal) { return new GraphProblem(state, goal, romaniaMap); }
    search(problem) { const n = astarSearch(problem); return n ? n.solution() : null; }
  }
  const a = new Agent();
  assert.equal(a.program('Arad'), 'Sibiu');
  assert.deepEqual(a.seq, ['Rimnicu', 'Pitesti', 'Bucharest']);
  assert.equal(a.program('Sibiu'), 'Rimnicu');
  assert.equal(new Agent().program('Bucharest'), null);
});

// ______________________________________________________________________________
// Local search

const peaks = () => new PeakFindingProblem([0, 0], [[0, 5, 10, 20], [-3, 7, 11, 5]]);
const unimodal = () => new PeakFindingProblem([0, 0], [[1, 2, 3], [2, 3, 4], [3, 4, 9]]);

test('PeakFindingProblem and hillClimbing (Figure 4.2)', () => {
  seed(1);
  assert.deepEqual(peaks().actions([0, 0]), ['N', 'E']);
  assert.deepEqual(hillClimbing(peaks()), [0, 3]);
  assert.deepEqual(hillClimbing(new PeakFindingProblem([0, 0], [[0, 5, 10, 8], [-3, 7, 9, 999], [1, 2, 5, 11]])), [0, 2]);
  assert.deepEqual(hillClimbing(new PeakFindingProblem([2, 0], [[0, 5, 10, 8], [-3, 7, 9, 999], [1, 2, 5, 11]])), [1, 3]);
  // from (1, 0) the steepest ascent stops on the local maximum 11
  assert.deepEqual(hillClimbing(new PeakFindingProblem([1, 0], [[0, 5, 10, 20], [-3, 7, 11, 5]])), [1, 2]);
});

test('stochasticHillClimbing and firstChoiceHillClimbing reach the single peak', () => {
  seed(2);
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(stochasticHillClimbing(unimodal()), [2, 2]);
    assert.deepEqual(firstChoiceHillClimbing(unimodal()), [2, 2]);
  }
  const from11 = new PeakFindingProblem([1, 2], [[0, 5, 10, 20], [-3, 7, 11, 5]]);
  assert.deepEqual(stochasticHillClimbing(from11), [1, 2]);
});

test('randomRestartHillClimbing escapes the local maximum', () => {
  seed(3);
  const starts = [[1, 0], [1, 1], [0, 0]];
  let i = 0;
  const p = peaks();
  assert.deepEqual(randomRestartHillClimbing(p, () => starts[i++], 3), [0, 3]);
  assert.deepEqual(randomRestartHillClimbing(p, () => [1, 0], 3), [1, 2]);
});

test('localBeamSearch climbs with k states', () => {
  seed(4);
  assert.deepEqual(localBeamSearch(unimodal(), 2), [2, 2]);
  assert.deepEqual(localBeamSearch(peaks(), 3), [0, 3]);
});

test('simulatedAnnealing (Figure 4.4) finds the global maxima', () => {
  seed(5);
  const p = new PeakFindingProblem([0, 0], [[0, 5, 10, 20], [-3, 7, 11, 5]], directions4);
  const values = Array.from({ length: 100 }, () => p.value(simulatedAnnealing(p)));
  assert.equal(Math.max(...values), 20);
  const q = new PeakFindingProblem([0, 0], [[0, 5, 10, 8], [-3, 7, 9, 999], [1, 2, 5, 11]], directions8);
  assert.equal(Math.max(...Array.from({ length: 100 }, () => q.value(simulatedAnnealing(q)))), 999);
});

test('geneticAlgorithm (Figure 4.7) colors a 4-cycle and solves 8 queens', () => {
  seed(6);
  const edges = [[0, 1], [0, 3], [1, 2], [2, 3]];
  const fitness = (c) => edges.filter(([a, b]) => c[a] !== c[b]).length;
  const coloring = geneticAlgorithm(initPopulation(8, ['R', 'G'], 4), fitness, ['R', 'G']);
  assert.ok(['RGRG', 'GRGR'].includes(coloring.join('')));
  const queens = (q) => {
    let n = 0;
    for (let r1 = 0; r1 < 8; r1++) for (let r2 = r1 + 1; r2 < 8; r2++) {
      if (q[r1] !== q[r2] && r1 - r2 !== q[r1] - q[r2] && r1 - r2 !== q[r2] - q[r1]) n++;
    }
    return n;
  };
  const pool = [0, 1, 2, 3, 4, 5, 6, 7];
  const solution = geneticAlgorithm(initPopulation(100, pool, 8), queens, pool, 25);
  assert.ok(queens(solution) >= 25);
});

// ______________________________________________________________________________
// Nondeterministic and online search

test('andOrGraphSearch (Figure 4.10) solves the erratic vacuum world', () => {
  const problem = new GraphProblemStochastic('State_1', ['State_7', 'State_8'], vacuumWorld);
  assert.deepEqual(problem.result('State_2', 'Left'), ['State_1']);
  const plan = andOrGraphSearch(problem);
  assert.equal(plan[0], 'Suck');
  const runPlan = (state, plan) => {
    if (problem.goalTest(state)) return true;
    if (plan.length !== 2) return false;
    return problem.result(state, plan[0]).every((s) => runPlan(s, plan[1].get(s)));
  };
  for (const s of ['State_1', 'State_2', 'State_3', 'State_4', 'State_5', 'State_6']) {
    problem.initial = s;
    assert.ok(runPlan(s, andOrGraphSearch(problem)), s);
  }
  assert.deepEqual(andOrGraphSearch(new GraphProblemStochastic('State_7', ['State_7'], vacuumWorld)), []);
});

const lrtaProblem = () => new OnlineSearchProblem('State_3', 'State_5', oneDimStateSpace);

test('OnlineSearchProblem and the one-dimensional state space', () => {
  const p = lrtaProblem();
  assert.deepEqual(p.actions('State_3'), ['Right', 'Left']);
  assert.equal(p.output('State_3', 'Left'), 'State_2');
  assert.equal(p.h('State_2'), 9);
  assert.equal(p.c('State_3', 'Right', 'State_4'), 1);
  assert.ok(p.goalTest('State_5'));
  assert.deepEqual(oneDimStateSpace.get('State_6'), { Left: 'State_5' });
});

test('OnlineDFSAgent (Figure 4.20) reaches the goal with legal actions', () => {
  const agent = new OnlineDFSAgent(lrtaProblem());
  assert.ok(['Right', 'Left'].includes(agent.program('State_3')));
  assert.equal(agent.program('State_5'), null);
  const p = lrtaProblem(), graph = oneDimStateSpace.graphDict, explorer = new OnlineDFSAgent(p);
  let state = p.initial, action = explorer.program(state), steps = 0;
  while (action !== null && steps++ < 40) {
    assert.ok(action in graph[state]);
    state = graph[state][action];
    action = explorer.program(state);
  }
  assert.equal(state, 'State_5');
  assert.equal(action, null);
});

test('LRTAStarAgent (Figure 4.23) learns its way to the goal', () => {
  const agent = new LRTAStarAgent(lrtaProblem());
  assert.equal(agent.program('State_3'), 'Right');
  assert.equal(agent.program('State_4'), 'Left');
  assert.equal(agent.program('State_3'), 'Right');
  assert.equal(agent.program('State_4'), 'Right');
  assert.equal(agent.program('State_5'), null);
  assert.equal(agent.H.get('State_3'), 5);
  assert.equal(new LRTAStarAgent(lrtaProblem()).program('State_4'), 'Left');
});

// ______________________________________________________________________________
// Edge cases

const deadEnd = () => {
  const g = new Graph({ A: { B: 1 }, B: {}, C: {} });
  g.locations = { A: [0, 0], B: [1, 0], C: [2, 0] };
  return new GraphProblem('A', 'C', g);
};

test('search edge cases: the start is already a goal', () => {
  const solved = () => new GraphProblem('Arad', 'Arad', romaniaMap);
  for (const search of [breadthFirstTreeSearch, depthFirstTreeSearch, breadthFirstGraphSearch, depthFirstGraphSearch,
    uniformCostSearch, uniformCostTreeSearch, iterativeDeepeningSearch, bidirectionalBreadthFirstSearch, astarSearch,
    astarTreeSearch, iterativeDeepeningAstarSearch, recursiveBestFirstSearch, (p) => smaStarSearch(p, 3),
    (p) => depthLimitedSearch(p, 0), (p) => greedyBestFirstGraphSearch(p, (n) => p.h(n)), bidirectionalSearch]) {
    const node = search(solved());
    assert.equal(node.state, 'Arad');
    assert.equal(node.depth, 0);
    assert.equal(node.pathCost, 0);
  }
  const goal = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  assert.ok(new EightPuzzle(goal).checkSolvability(goal));
  assert.equal(new EightPuzzle(goal).h(new Node(goal)), 0);
  assert.equal(breadthFirstGraphSearch(new PourProblem([0, 4], [4], [3, 5])).depth, 0);
  assert.equal(astarSearch(new GridProblem([1, 1], [1, 1], 3, 3)).pathCost, 0);
  assert.equal(new LRTAStarAgent(new OnlineSearchProblem('State_5', 'State_5', oneDimStateSpace)).program('State_5'), null);
  assert.equal(new OnlineDFSAgent(new OnlineSearchProblem('State_5', 'State_5', oneDimStateSpace)).program('State_5'), null);
});

test('search edge cases: no solution and depth limit 0', () => {
  for (const search of [breadthFirstTreeSearch, depthFirstTreeSearch, breadthFirstGraphSearch, depthFirstGraphSearch,
    uniformCostSearch, iterativeDeepeningSearch, astarSearch, iterativeDeepeningAstarSearch, recursiveBestFirstSearch,
    (p) => smaStarSearch(p, 10), (p) => depthLimitedSearch(p, 5), bidirectionalSearch,
    bidirectionalBreadthFirstSearch]) {
    assert.equal(search(deadEnd()), null);
  }
  assert.equal(depthLimitedSearch(romania(), 0), 'cutoff');
  assert.equal(depthLimitedSearch(deadEnd(), 1), 'cutoff');
  assert.equal(depthLimitedSearch(deadEnd(), 2), null);
  assert.equal(new NQueensProblem(3).actions([0, 2, -1]).length, 0);
  assert.equal(depthFirstTreeSearch(new NQueensProblem(3)), null);
  assert.deepEqual(depthFirstTreeSearch(new NQueensProblem(1)).state, [0]);
  assert.equal(astarSearch(new GridProblem([0, 0], [2, 0], 3, 3, [[1, 0], [1, 1], [1, 2]])), null);
  assert.equal(breadthFirstGraphSearch(new PourProblem([0, 0], [1], [2, 4])), null);
  assert.equal(andOrGraphSearch(new GraphProblemStochastic('State_1', ['State_9'], vacuumWorld)), null);
});

test('search edge cases: a single city, ties, one state, zero generations', () => {
  const one = new TravelingSalesman(new Map([['a', [0, 0]]]), ['a']);
  const tour = astarSearch(one);
  assert.deepEqual(tour.state, ['a', 'a']);
  assert.equal(tour.pathCost, 0);
  // equal costs: the first path generated wins
  const tie = new GraphProblem('S', 'G', new Graph({ S: { A: 1, B: 1 }, A: { G: 1 }, B: { G: 1 }, G: {} }));
  assert.deepEqual(uniformCostSearch(tie).pathStates(), ['S', 'A', 'G']);
  seed(7);
  const single = new PeakFindingProblem([0, 0], [[5]]);
  assert.deepEqual(single.actions([0, 0]), []);
  assert.deepEqual(hillClimbing(single), [0, 0]);
  assert.deepEqual(stochasticHillClimbing(single), [0, 0]);
  assert.deepEqual(localBeamSearch(single, 1), [0, 0]);
  assert.deepEqual(simulatedAnnealing(peaks(), () => 0), [0, 0]);
  const population = [[0, 0], [1, 1], [1, 0]];
  assert.deepEqual(geneticAlgorithm(population, (x) => x[0] + x[1], [0, 1], null, 0), [1, 1]);
  assert.deepEqual(initPopulation(0, [0, 1], 3), []);
});

test('SlidingManipulatorsProblem (exercises 25.3 and 25.4)', () => {
  const problem = new SlidingManipulatorsProblem([-0.5, 7], [-0.5, -7]);
  assert.ok(problem.free([0, 2]) && !problem.free([1.5, -1.5]));
  assert.equal(SlidingManipulatorsProblem.blocksDistance([-0.5, 7]), 5);
  assert.equal(SlidingManipulatorsProblem.blocksDistance([5, 6]), 5);
  assert.equal(problem.defaultPotential([0, 2]), Infinity);
  assert.equal(problem.value([-0.5, -7]), -1 / 25);
  const sorted = (xs) => xs.map(String).sort();
  assert.deepEqual(sorted(problem.actions([-0.5, 2])), sorted([[-0.5, 0], [0, 0.5], [0.5, 0]])); // B cannot go down
  assert.deepEqual(sorted(problem.actions([10, 10])), sorted([[-0.5, 0], [0, -0.5]]));
});

test('PolygonNavigationProblem and PolygonNavigationAgentProgram (exercises 3.9 and 4.12)', () => {
  const square = new PolygonObstacle([[1, 1], [3, 1], [3, 3], [1, 3]]);
  const problem = new PolygonNavigationProblem([0, 2], [4, 2], [square]);
  const acts = problem.actions([0, 2]).map(String);
  assert.ok(!acts.includes('4,2') && acts.includes('1,1'));
  assert.ok(Math.abs(astarSearch(problem).pathCost - (2 * Math.SQRT2 + 2)) < 1e-9);
  // from (0, 2) the agent sees the two near vertices; it localises and heads for one
  const program = new PolygonNavigationAgentProgram([square], [4, 2]);
  const action = program.program([[1, -1], [1, 1]]);
  assert.deepEqual(program.state, [0, 2]);
  assert.ok(['1,-1', '1,1'].includes(String(action)));
  // with no obstacle in the way it goes straight to the goal, and then stays
  const free = new PolygonNavigationAgentProgram([square], [0, 5]);
  assert.deepEqual(free.program([[1, -1], [1, 1]]), [0, 3]);
  const view = square.coordinates.filter((v) => problem.visible([0, 5], v)).map(([x, y]) => [x, y - 5]);
  assert.deepEqual(free.program(view), [0, 0]);
  assert.deepEqual(free.state, [0, 5]);
});

test('local search edge cases: a start at the peak, plateaus, one cell, no restarts, empty grids', () => {
  const peak = () => new PeakFindingProblem([0, 3], [[0, 5, 10, 20], [-3, 7, 11, 5]]);
  const plateau = () => new PeakFindingProblem([1, 1], [[4, 4, 4], [4, 4, 4], [4, 4, 4]], directions8);
  const cell = () => new PeakFindingProblem([0, 0], [[7]]);
  for (const local of [hillClimbing, stochasticHillClimbing, firstChoiceHillClimbing,
    (p) => simulatedAnnealing(p, () => 0)]) {
    assert.deepEqual(local(peak()), [0, 3]);
    // no neighbor is strictly higher on a plateau, so the climb stops at the start (at
    // temperature 0 simulated annealing returns the start at once)
    assert.deepEqual(local(plateau()), [1, 1]);
    assert.deepEqual(local(cell()), [0, 0]);
  }
  // simulated annealing from a cell without neighbors returns it at any temperature
  assert.deepEqual(simulatedAnnealing(cell(), () => 100), [0, 0]);
  assert.deepEqual(randomRestartHillClimbing(peak(), () => [0, 3], 3), [0, 3]);
  assert.equal(randomRestartHillClimbing(peak(), () => [0, 0], 0), null);
  assert.throws(() => new PeakFindingProblem([0, 0], []), /grid is empty/);
  assert.throws(() => new PeakFindingProblem([0, 0], [[]]), /grid is empty/);
});

test('genetic algorithm edge cases: a fit initial population, one individual, no generations', () => {
  seed(31);
  const fitness = (x) => x.reduce((a, b) => a + b, 0);
  // the individual is chosen twice, recombined with itself and never mutated
  assert.deepEqual(geneticAlgorithm([[1, 0, 1]], fitness, [0, 1], null, 5, 0), [1, 0, 1]);
  // no generation: the fittest individual of the initial population
  assert.deepEqual(geneticAlgorithm([[0, 0], [1, 1], [1, 0]], fitness, [0, 1], null, 0), [1, 1]);
  // a population that is all fit already stays fit: the first generation reaches the threshold
  assert.deepEqual(geneticAlgorithm([[1, 1], [1, 1]], fitness, [0, 1], 2, 10, 0), [1, 1]);
});

test('search agents edge cases: no solution for the problem-solving, greedy and online agents', () => {
  assert.equal(greedyBestFirstGraphSearch(deadEnd(), (n) => deadEnd().h(n)), null);
  class Stuck extends SimpleProblemSolvingAgentProgram {
    updateState(state, percept) { return percept; }
    formulateGoal() { return 'C'; }
    formulateProblem() { return deadEnd(); }
    search(problem) { this.searches = (this.searches ?? 0) + 1; return breadthFirstGraphSearch(problem)?.solution() ?? null; }
  }
  const agent = new Stuck();
  assert.equal(agent.program('A'), null);
  assert.equal(agent.program('A'), null);
  assert.equal(agent.searches, 2);
  // the online agent explores every state of a space without the goal, then stops
  const missing = new OnlineSearchProblem('State_1', 'State_9', oneDimStateSpace);
  const dfs = new OnlineDFSAgent(missing);
  let state = 'State_1', steps = 0;
  const visited = new Set([state]);
  for (let a = dfs.program(state); a !== null && steps < 100; a = dfs.program(state), steps++) {
    state = missing.output(state, a);
    visited.add(state);
  }
  assert.ok(steps < 100);
  assert.equal(visited.size, 6);
  // the erratic vacuum world: sucking on a clean square may deposit dirt (Figure 4.9)
  const erratic = new GraphProblemStochastic('State_4', ['State_7'], vacuumWorld);
  assert.deepEqual(erratic.result('State_4', 'Suck'), ['State_4', 'State_2']);
  assert.deepEqual(erratic.result('State_5', 'Suck'), ['State_5', 'State_1']);
  assert.deepEqual(erratic.result('State_1', 'Suck'), ['State_7', 'State_5']);
});
