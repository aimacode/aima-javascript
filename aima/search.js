// Search (chapters 3-4), after aima-python's search.py. Subclass Problem, then
// solve its instances with the search functions; they return the goal Node.

import { FIFOQueue } from './utils.js';

let rng = Math.random;

/** A seeded pseudo-random generator returning floats in [0, 1) (mulberry32). */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Make the random choices of this module reproducible. */
export function seed(s) { rng = mulberry32(s); }

function choice(xs) { return xs[Math.floor(rng() * xs.length)]; }
function randrange(n) { return Math.floor(rng() * n); }
function shuffled(xs) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = randrange(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** The first element with the largest key. */
function maxBy(xs, key) {
  let best, bestKey;
  for (const x of xs) { const k = key(x); if (best === undefined || k > bestKey) { best = x; bestKey = k; } }
  return best;
}
/** The first element with the smallest key. */
function minBy(xs, key) {
  let best, bestKey;
  for (const x of xs) { const k = key(x); if (best === undefined || k < bestKey) { best = x; bestKey = k; } }
  return best;
}
/** Euclidean distance between two points. */
export function distance(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function vectorAdd(a, b) { return a.map((x, i) => x + b[i]); }
/** Store fn(node) in node[slot] the first time it is computed. */
function memoize(fn, slot) {
  return (node) => (node[slot] !== undefined ? node[slot] : (node[slot] = fn(node)));
}

/** The key that identifies a state in sets and maps (states compare by value). */
export function stateKey(state) { return JSON.stringify(state); }

// ______________________________________________________________________________

/** [Section 3.1.1] A formal problem: subclass it and define actions and result,
 * and possibly goalTest, pathCost, value and h. */
export class Problem {
  constructor(initial, goal = null) { this.initial = initial; this.goal = goal; }
  /** The actions executable in the state (abstract). */
  actions(state) { throw new Error('not implemented'); }
  /** The state reached by executing the action in the state (abstract). */
  result(state, action) { throw new Error('not implemented'); }
  /** True if the state equals the goal, or (for a non-array state) is in a goal list. */
  goalTest(state) {
    if (Array.isArray(this.goal) && !Array.isArray(state)) return this.goal.some((g) => stateKey(g) === stateKey(state));
    return stateKey(state) === stateKey(this.goal);
  }
  /** Cost of a path reaching state2 from state1 by action, given cost c to state1. */
  pathCost(c, state1, action, state2) { return c + 1; }
  /** The value of a state, maximized by the local search algorithms (abstract). */
  value(state) { throw new Error('not implemented'); }
}

/** [Section 3.3.1] A node of a search tree: a state, its parent, the action from the
 * parent, the path cost g and the depth. Nodes with equal states share key. */
export class Node {
  constructor(state, parent = null, action = null, pathCost = 0) {
    this.state = state; this.parent = parent; this.action = action; this.pathCost = pathCost;
    this.depth = parent ? parent.depth + 1 : 0;
  }
  get key() { return stateKey(this.state); }
  toString() { return `<Node ${stateKey(this.state)}>`; }
  /** The nodes reachable in one step. */
  expand(problem) { return [...problem.actions(this.state)].map((a) => this.childNode(problem, a)); }
  /** [Figure 3.10] The child reached by the action. */
  childNode(problem, action) {
    const next = problem.result(this.state, action);
    return new Node(next, this, action, problem.pathCost(this.pathCost, this.state, action, next));
  }
  /** The actions from the root to this node. */
  solution() { return this.path().slice(1).map((n) => n.action); }
  /** The nodes from the root to this node. */
  path() {
    const back = [];
    for (let n = this; n; n = n.parent) back.push(n);
    return back.reverse();
  }
  /** The states from the root to this node. */
  pathStates() { return this.path().map((n) => n.state); }
}

/** [Section 3.3.2] A priority queue of nodes, smallest f first and FIFO on ties, that
 * also finds, reads and removes the entry of a state (the frontier of best-first search). */
export class KeyedPriorityQueue {
  constructor(f = (x) => x) { this.f = f; this.heap = []; this.count = 0; this.entries = new Map(); }
  get length() { return this.entries.size; }
  push(node) {
    const e = [this.f(node), this.count++, node, false];
    if (!this.entries.has(node.key)) this.entries.set(node.key, e);
    heapPush(this.heap, e);
  }
  pop() {
    for (;;) {
      const e = heapPop(this.heap);
      if (e[3]) continue;
      if (this.entries.get(e[2].key) === e) this.entries.delete(e[2].key);
      return e[2];
    }
  }
  /** True if a node with this node's state is queued. */
  has(node) { return this.entries.has(node.key); }
  /** The priority of the queued node with this node's state. */
  get(node) { return this.entries.get(node.key)[0]; }
  /** Remove the queued node with this node's state. */
  delete(node) { const e = this.entries.get(node.key); e[3] = true; this.entries.delete(node.key); }
}

function entryLess(a, b) { return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]); }
function heapPush(h, e) {
  h.push(e);
  for (let i = h.length - 1; i > 0;) {
    const p = (i - 1) >> 1;
    if (!entryLess(h[i], h[p])) break;
    [h[p], h[i]] = [h[i], h[p]]; i = p;
  }
}
function heapPop(h) {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last;
    for (let i = 0; ;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && entryLess(h[l], h[m])) m = l;
      if (r < h.length && entryLess(h[r], h[m])) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]]; i = m;
    }
  }
  return top;
}

// ______________________________________________________________________________

/** [Figure 3.1, 3rd edition] A problem-solving agent: subclass it and define updateState,
 * formulateGoal, formulateProblem and search; program(percept) returns the next action. */
export class SimpleProblemSolvingAgentProgram {
  constructor(initialState = null) { this.state = initialState; this.seq = []; }
  program(percept) {
    this.state = this.updateState(this.state, percept);
    if (!this.seq.length) {
      const goal = this.formulateGoal(this.state);
      const problem = this.formulateProblem(this.state, goal);
      // a failed search gives the null action, and the next percept formulates again
      this.seq = this.search(problem) ?? [];
      if (!this.seq.length) return null;
    }
    return this.seq.shift();
  }
  updateState(state, percept) { throw new Error('not implemented'); }
  formulateGoal(state) { throw new Error('not implemented'); }
  formulateProblem(state, goal) { throw new Error('not implemented'); }
  search(problem) { throw new Error('not implemented'); }
}

// ______________________________________________________________________________
// Uninformed search

/** [Figure 3.7, 3rd edition] Tree search, shallowest nodes first (loops forever on cycles). */
export function breadthFirstTreeSearch(problem) {
  const frontier = new FIFOQueue([new Node(problem.initial)]);
  while (frontier.length) {
    const node = frontier.pop();
    if (problem.goalTest(node.state)) return node;
    for (const child of node.expand(problem)) frontier.push(child);
  }
  return null;
}

/** [Figure 3.7, 3rd edition] Tree search, deepest nodes first (loops forever on cycles). */
export function depthFirstTreeSearch(problem) {
  const frontier = [new Node(problem.initial)];
  while (frontier.length) {
    const node = frontier.pop();
    if (problem.goalTest(node.state)) return node;
    frontier.push(...node.expand(problem));
  }
  return null;
}

/** [Section 3.4.3; Figure 3.7, 3rd edition] Graph search, deepest nodes first. */
export function depthFirstGraphSearch(problem) {
  const frontier = [new Node(problem.initial)], inFrontier = new Set([frontier[0].key]);
  const explored = new Set();
  while (frontier.length) {
    const node = frontier.pop();
    inFrontier.delete(node.key);
    if (problem.goalTest(node.state)) return node;
    explored.add(node.key);
    for (const child of node.expand(problem)) {
      if (!explored.has(child.key) && !inFrontier.has(child.key)) { frontier.push(child); inFrontier.add(child.key); }
    }
  }
  return null;
}

/** [Figure 3.9] Breadth-first graph search, with the goal test on generation. */
export function breadthFirstGraphSearch(problem) {
  let node = new Node(problem.initial);
  if (problem.goalTest(node.state)) return node;
  const frontier = new FIFOQueue([node]), inFrontier = new Set([node.key]), explored = new Set();
  while (frontier.length) {
    node = frontier.pop();
    inFrontier.delete(node.key);
    explored.add(node.key);
    for (const child of node.expand(problem)) {
      if (!explored.has(child.key) && !inFrontier.has(child.key)) {
        if (problem.goalTest(child.state)) return child;
        frontier.push(child); inFrontier.add(child.key);
      }
    }
  }
  return null;
}

/** [Figure 3.7] Best-first graph search: expand the node of lowest f(node), keeping
 * for each state only the frontier node of lowest f. f is cached in node.f. */
export function bestFirstGraphSearch(problem, f) {
  f = memoize(f, 'f');
  const frontier = new KeyedPriorityQueue(f), explored = new Set();
  frontier.push(new Node(problem.initial));
  while (frontier.length) {
    const node = frontier.pop();
    if (problem.goalTest(node.state)) return node;
    explored.add(node.key);
    for (const child of node.expand(problem)) {
      if (!explored.has(child.key) && !frontier.has(child)) frontier.push(child);
      else if (frontier.has(child) && f(child) < frontier.get(child)) {
        frontier.delete(child);
        frontier.push(child);
      }
    }
  }
  return null;
}

/** Best-first tree search: no explored set (it terminates on cycles only if f grows). */
export function bestFirstTreeSearch(problem, f) {
  f = memoize(f, 'f');
  const frontier = new KeyedPriorityQueue(f);
  frontier.push(new Node(problem.initial));
  while (frontier.heap.length) {
    const node = heapPop(frontier.heap)[2];
    if (problem.goalTest(node.state)) return node;
    for (const child of node.expand(problem)) heapPush(frontier.heap, [f(child), frontier.count++, child, false]);
  }
  return null;
}

/** [Section 3.5.1] Greedy best-first search is best-first search with f = h. */
export const greedyBestFirstGraphSearch = bestFirstGraphSearch;

/** [Figure 3.9] Uniform-cost search: best-first search with f = g. */
export function uniformCostSearch(problem) { return bestFirstGraphSearch(problem, (n) => n.pathCost); }

/** Tree-search version of uniform-cost search. */
export function uniformCostTreeSearch(problem) { return bestFirstTreeSearch(problem, (n) => n.pathCost); }

/** [Figure 3.12] Depth-limited search: a goal node, 'cutoff', or null. */
export function depthLimitedSearch(problem, limit = 50) {
  function recursiveDls(node, limit) {
    if (problem.goalTest(node.state)) return node;
    if (limit === 0) return 'cutoff';
    let cutoff = false;
    for (const child of node.expand(problem)) {
      const result = recursiveDls(child, limit - 1);
      if (result === 'cutoff') cutoff = true;
      else if (result !== null) return result;
    }
    return cutoff ? 'cutoff' : null;
  }
  return recursiveDls(new Node(problem.initial), limit);
}

/** [Figure 3.12] Iterative deepening search. */
export function iterativeDeepeningSearch(problem) {
  for (let depth = 0; ; depth++) {
    const result = depthLimitedSearch(problem, depth);
    if (result !== 'cutoff') return result;
  }
}

/** Extends the forward node along the states of the backward path, which ends at the
 * goal, and returns the goal Node of the whole path; actions must be reversible. */
function joinPaths(problem, forward, backward) {
  let node = forward;
  for (const b of backward.path().slice(0, -1).reverse()) {
    const action = [...problem.actions(node.state)].find((a) => stateKey(problem.result(node.state, a)) === b.key);
    node = node.childNode(problem, action);
  }
  return node;
}

/** [Section 3.4.5] Uninformed bidirectional search: breadth-first from the initial
 * state and backward from the single goal state, a whole level of the smaller
 * frontier at a time, until the two meet. Actions must be reversible. Returns the
 * goal Node of a path with the fewest steps, or null. */
export function bidirectionalBreadthFirstSearch(problem) {
  const join = (forward, backward) => joinPaths(problem, forward, backward);
  if (problem.goalTest(problem.initial)) return new Node(problem.initial);
  const start = new Node(problem.initial), end = new Node(problem.goal);
  const reachedF = new Map([[start.key, start]]), reachedB = new Map([[end.key, end]]);
  let frontierF = [start], frontierB = [end];
  while (frontierF.length && frontierB.length) {
    const forward = frontierF.length <= frontierB.length;
    const [frontier, reached, other] = forward ? [frontierF, reachedF, reachedB] : [frontierB, reachedB, reachedF];
    const level = [];
    let best = null;
    for (const node of frontier) {
      for (const child of node.expand(problem)) {
        if (reached.has(child.key)) continue;
        reached.set(child.key, child);
        level.push(child);
        if (other.has(child.key)) {
          const pair = forward ? [child, other.get(child.key)] : [other.get(child.key), child];
          if (!best || pair[0].depth + pair[1].depth < best[0].depth + best[1].depth) best = pair;
        }
      }
    }
    if (best) return join(...best);
    if (forward) frontierF = level; else frontierB = level;
  }
  return null;
}

/** [Figure 3.14] Bidirectional best-first search, as the meet-in-the-middle (MM)
 * algorithm of Holte et al. (2016): as in the figure, it returns the goal Node of an
 * optimal path (the root when the start is a goal), or null (failure) if there is
 * none. The backward heuristic is problem.h with initial and goal swapped, and the
 * actions must be reversible with equal costs. */
export function bidirectionalSearch(problem) {
  if (problem.goalTest(problem.initial)) return new Node(problem.initial);
  const e = problem instanceof GraphProblem ? problem.findMinEdge() : 0;
  const reversed = Object.create(problem);
  reversed.initial = problem.goal; reversed.goal = problem.initial;
  const sides = [
    { h: (n) => problem.h(n), g: new Map(), open: new Map(), closed: new Map() },
    { h: (n) => reversed.h(n), g: new Map(), open: new Map(), closed: new Map() },
  ];
  for (const [side, s] of [[sides[0], problem.initial], [sides[1], problem.goal]]) {
    const n = new Node(s);
    side.g.set(n.key, 0); side.open.set(n.key, n);
  }
  const pr = (side, n) => Math.max(side.g.get(n.key) + side.h(n), 2 * side.g.get(n.key));
  function findMin(side) {
    let prMin = Infinity, fMin = Infinity, gMin = Infinity;
    for (const n of side.open.values()) {
      const g = side.g.get(n.key);
      prMin = Math.min(prMin, pr(side, n)); fMin = Math.min(fMin, g + side.h(n)); gMin = Math.min(gMin, g);
    }
    return [prMin, fMin, gMin];
  }
  let U = Infinity, best = null;
  const solution = () => (best ? joinPaths(problem, ...best) : null);
  while (sides[0].open.size && sides[1].open.size) {
    const [prF, fF, gF] = findMin(sides[0]), [prB, fB, gB] = findMin(sides[1]);
    const C = Math.min(prF, prB);
    if (U <= Math.max(C, fF, fB, gF + gB + e)) return solution();
    const [side, other] = C === prF ? [sides[0], sides[1]] : [sides[1], sides[0]];
    // the open node of priority C with the smallest g
    let n = null;
    for (const m of side.open.values()) {
      if (pr(side, m) === C && (n === null || side.g.get(m.key) < side.g.get(n.key))) n = m;
    }
    side.open.delete(n.key); side.closed.set(n.key, n);
    for (const c of n.expand(problem)) {
      const g = problem.pathCost(side.g.get(n.key), n.state, c.action, c.state);
      if (side.open.has(c.key) || side.closed.has(c.key)) {
        if (side.g.get(c.key) <= g) continue;
        side.open.delete(c.key); side.closed.delete(c.key);
      }
      side.g.set(c.key, g); side.open.set(c.key, c);
      if (other.open.has(c.key) && g + other.g.get(c.key) < U) {
        U = g + other.g.get(c.key);
        best = side === sides[0] ? [c, other.open.get(c.key)] : [other.open.get(c.key), c];
      }
    }
  }
  return solution();
}

// ______________________________________________________________________________
// Informed search

/** [Section 3.5.2] A* search: best-first graph search with f = g + h (h defaults to
 * problem.h, cached in node.h). */
export function astarSearch(problem, h = null) {
  h = memoize(h ?? ((n) => problem.h(n)), 'h');
  return bestFirstGraphSearch(problem, (n) => n.pathCost + h(n));
}

/** Tree-search version of A*. */
export function astarTreeSearch(problem, h = null) {
  h = memoize(h ?? ((n) => problem.h(n)), 'h');
  return bestFirstTreeSearch(problem, (n) => n.pathCost + h(n));
}

/** [Section 3.5.5] Iterative-deepening A*: depth-first contours bounded by f = g + h,
 * raising the bound to the smallest f that exceeded it. */
export function iterativeDeepeningAstarSearch(problem, h = null) {
  h = memoize(h ?? ((n) => problem.h(n)), 'h');
  const f = (n) => n.pathCost + h(n);
  function contour(node, bound) {
    if (f(node) > bound) return f(node);
    if (problem.goalTest(node.state)) return node;
    let minimum = Infinity;
    const onPath = new Set(node.path().map((n) => n.key));
    for (const child of node.expand(problem)) {
      if (onPath.has(child.key)) continue;
      const result = contour(child, bound);
      if (result instanceof Node) return result;
      minimum = Math.min(minimum, result);
    }
    return minimum;
  }
  const root = new Node(problem.initial);
  let bound = f(root);
  for (;;) {
    const result = contour(root, bound);
    if (result instanceof Node) return result;
    if (result === Infinity) return null;
    bound = result;
  }
}

/** [Figure 3.22] Recursive best-first search: linear-space best-first search that
 * backs up the best f of each forgotten subtree. */
export function recursiveBestFirstSearch(problem, h = null) {
  h = memoize(h ?? ((n) => problem.h(n)), 'h');
  function rbfs(node, flimit) {
    if (problem.goalTest(node.state)) return [node, 0];
    const successors = node.expand(problem);
    if (!successors.length) return [null, Infinity];
    for (const s of successors) s.f = Math.max(s.pathCost + h(s), node.f);
    for (;;) {
      successors.sort((a, b) => a.f - b.f);
      const best = successors[0];
      // a dead end (f = Infinity) fails even when flimit is Infinity
      if (best.f > flimit || best.f === Infinity) return [null, best.f];
      const alternative = successors.length > 1 ? successors[1].f : Infinity;
      let result;
      [result, best.f] = rbfs(best, Math.min(flimit, alternative));
      if (result !== null) return [result, best.f];
    }
  }
  const root = new Node(problem.initial);
  root.f = h(root);
  return rbfs(root, Infinity)[0];
}

/** [Section 3.5.5] Simplified memory-bounded A*: like A* until the tree holds memory
 * nodes, then it drops the worst leaf (highest f, oldest on ties) and backs its f up
 * to the parent. The goal node of the best solution that fits, or null. */
export function smaStarSearch(problem, memory, h = null) {
  h = memoize(h ?? ((n) => problem.h(n)), 'h');
  let clock = 0;
  function make(node, parentF = 0, remembered = null) {
    node.children = [];
    node.pending = [...problem.actions(node.state)].reverse();
    node.forgotten = new Map();
    node.time = clock++;
    if (problem.goalTest(node.state)) node.f = Math.max(parentF, node.pathCost + h(node));
    else if (node.depth >= memory - 1 || !node.pending.length) node.f = Infinity;
    else node.f = Math.max(parentF, node.pathCost + h(node), remembered || 0);
    return node;
  }
  const complete = (n) => !n.pending.length && !n.forgotten.size;
  function backup(node) {
    while (node && !node.pending.length) {
      const f = Math.min(Infinity, ...node.children.map((c) => c.f), ...[...node.forgotten.values()].map(([, g]) => g));
      if (f === node.f) break;
      node.f = f;
      node = node.parent;
    }
  }
  const priority = (n) => (n.pending.length || problem.goalTest(n.state) ? n.f : Math.min(...[...n.forgotten.values()].map(([, g]) => g)));
  const root = make(new Node(problem.initial));
  let tree = [root];
  for (;;) {
    const leaves = tree.filter((n) => !complete(n) || problem.goalTest(n.state));
    if (!leaves.length) return null;
    let n = leaves[0];
    for (const x of leaves) {
      const px = priority(x), pn = priority(n);
      if (px < pn || (px === pn && x.time > n.time)) n = x;
    }
    if (priority(n) === Infinity) return null;
    if (problem.goalTest(n.state)) return n;
    if (tree.length >= memory) {
      const droppable = tree.filter((x) => !x.children.length && x !== root && x !== n);
      if (!droppable.length) {
        n.f = Infinity; n.pending = []; n.forgotten = new Map();
        backup(n.parent);
        continue;
      }
      let worst = droppable[0];
      for (const x of droppable) if (x.f > worst.f || (x.f === worst.f && x.time < worst.time)) worst = x;
      tree = tree.filter((x) => x !== worst);
      const parent = worst.parent;
      parent.children = parent.children.filter((c) => c !== worst);
      parent.forgotten.set(stateKey(worst.action), [worst.action, worst.f]);
      backup(parent);
    }
    let action, remembered = null;
    if (n.pending.length) action = n.pending.pop();
    else {
      let bestKey = null;
      for (const [k, [, f]] of n.forgotten) if (bestKey === null || f < n.forgotten.get(bestKey)[1]) bestKey = k;
      [action, remembered] = n.forgotten.get(bestKey);
      n.forgotten.delete(bestKey);
    }
    const s = make(n.childNode(problem, action), n.f, remembered);
    n.children.push(s);
    tree.push(s);
    backup(n);
  }
}

// ______________________________________________________________________________
// Problems

/** [Section 3.2.1] The 8-puzzle: a state is an array of 9 tiles, 0 the blank;
 * h counts the misplaced tiles. */
export class EightPuzzle extends Problem {
  constructor(initial, goal = [1, 2, 3, 4, 5, 6, 7, 8, 0]) { super(initial, goal); }
  findBlankSquare(state) { return state.indexOf(0); }
  actions(state) {
    const b = this.findBlankSquare(state);
    return ['UP', 'DOWN', 'LEFT', 'RIGHT'].filter((a) =>
      !(a === 'LEFT' && b % 3 === 0) && !(a === 'UP' && b < 3) && !(a === 'RIGHT' && b % 3 === 2) && !(a === 'DOWN' && b > 5));
  }
  result(state, action) {
    const b = this.findBlankSquare(state), n = b + { UP: -3, DOWN: 3, LEFT: -1, RIGHT: 1 }[action];
    const s = [...state];
    [s[b], s[n]] = [s[n], s[b]];
    return s;
  }
  goalTest(state) { return stateKey(state) === stateKey(this.goal); }
  /** True if the state has an even number of inversions. */
  checkSolvability(state) {
    let inv = 0;
    for (let i = 0; i < state.length; i++)
      for (let j = i + 1; j < state.length; j++) if (state[i] > state[j] && state[i] !== 0 && state[j] !== 0) inv++;
    return inv % 2 === 0;
  }
  h(node) { return node.state.filter((s, i) => s !== this.goal[i]).length; }
}

/** [Section 3.2.1] The n-queens problem, incremental formulation: a state has one
 * row per column, -1 for the columns still empty, filled from the left. */
export class NQueensProblem extends Problem {
  constructor(N) { super(new Array(N).fill(-1)); this.N = N; }
  actions(state) {
    if (state[state.length - 1] !== -1) return [];
    const col = state.indexOf(-1), rows = [];
    for (let row = 0; row < this.N; row++) if (!this.conflicted(state, row, col)) rows.push(row);
    return rows;
  }
  result(state, row) { const s = [...state]; s[state.indexOf(-1)] = row; return s; }
  /** Would a queen at (row, col) conflict with the queens left of it? */
  conflicted(state, row, col) {
    for (let c = 0; c < col; c++) if (this.conflict(row, col, state[c], c)) return true;
    return false;
  }
  /** Do queens at (row1, col1) and (row2, col2) attack each other? */
  conflict(row1, col1, row2, col2) {
    return row1 === row2 || col1 === col2 || row1 - col1 === row2 - col2 || row1 + col1 === row2 + col2;
  }
  goalTest(state) {
    if (state[state.length - 1] === -1) return false;
    return !state.some((row, col) => this.conflicted(state, row, col));
  }
  /** The number of ordered pairs of attacking queens. */
  h(node) {
    let n = 0;
    node.state.forEach((c1, r1) => node.state.forEach((c2, r2) => {
      if (r1 !== r2 || c1 !== c2) n += this.conflict(r1, c1, r2, c2) ? 1 : 0;
    }));
    return n;
  }
}

/** Union-find with union by rank (Kruskal's algorithm for the TSP heuristic). */
export class DisjointSets {
  constructor() { this.parent = new Map(); this.rank = new Map(); }
  makeSet(v) { this.parent.set(v, v); this.rank.set(v, 0); }
  find(v) { return this.parent.get(v) === v ? v : this.find(this.parent.get(v)); }
  union(u, v) {
    const ru = this.find(u), rv = this.find(v);
    if (this.rank.get(ru) > this.rank.get(rv)) this.parent.set(rv, ru);
    else if (this.rank.get(ru) < this.rank.get(rv)) this.parent.set(ru, rv);
    else { this.parent.set(ru, rv); this.rank.set(rv, this.rank.get(rv) + 1); }
  }
}

/** [Section 3.2.2] The traveling salesperson problem: a state is the list of cities
 * visited from the start, a goal returns to it; allCities maps a city to [x, y], and
 * h is the weight of a minimum spanning tree of the unvisited cities. */
export class TravelingSalesman extends Problem {
  constructor(allCities, initial, goal = null) {
    super(initial, goal);
    const cities = allCities instanceof Map ? allCities : new Map(Object.entries(allCities));
    this.cities = [...cities.keys()];
    this.citiesMatrix = new Map(this.cities.map((a) => [a, new Map(this.cities.map((b) => [b, distance(cities.get(a), cities.get(b))]))]));
    this.citiesAmount = this.cities.length;
  }
  /** The length of the path through the cities of the state. */
  value(state) {
    let d = 0;
    for (let i = 0; i < state.length - 1; i++) d += this.citiesMatrix.get(state[i]).get(state[i + 1]);
    return d;
  }
  actions(state) { return state.length === this.citiesAmount ? [state[0]] : this.getUnvisitedCities(state); }
  result(state, action) { return [...state, action]; }
  goalTest(state) { return state.length === this.citiesAmount + 1 && state[0] === state[this.citiesAmount]; }
  getUnvisitedCities(state) { return this.cities.filter((c) => !state.includes(c)); }
  pathCost(c, state1, action, state2) { return c + this.citiesMatrix.get(state1.at(-1)).get(state2.at(-1)); }
  h(node) {
    const unvisited = this.getUnvisitedCities(node.state);
    return unvisited.length ? this.tspKruskal(unvisited) : 0;
  }
  /** Weight of a minimum spanning tree of the cities. */
  tspKruskal(nodes) {
    const sets = new DisjointSets(), edges = [];
    for (const x of nodes) {
      sets.makeSet(x);
      for (const y of nodes) if (x < y) edges.push([x, y]);
    }
    edges.sort((a, b) => this.citiesMatrix.get(a[0]).get(a[1]) - this.citiesMatrix.get(b[0]).get(b[1]));
    let forest = 0;
    for (const [u, v] of edges) {
      if (sets.find(u) !== sets.find(v)) { forest += this.citiesMatrix.get(u).get(v); sets.union(v, u); }
    }
    return forest;
  }
}

/** The four compass moves on a grid, and the eight with the diagonals. */
export const directions4 = { W: [-1, 0], N: [0, 1], E: [1, 0], S: [0, -1] };
export const directions8 = { ...directions4, NW: [-1, 1], NE: [1, 1], SE: [1, -1], SW: [-1, -1] };

/** Pouring water between jugs until one holds a goal level: a state is the array of
 * levels, actions are ['Fill', i], ['Dump', i] and ['Pour', i, j]. */
export class PourProblem extends Problem {
  constructor(initial = null, goals = [], capacities = null) {
    super(initial, goals);
    this.goals = new Set(goals); this.capacities = capacities;
  }
  actions(state) {
    const jugs = state.map((_, i) => i), acts = [];
    for (const i of jugs) if (state[i] !== this.capacities[i]) acts.push(['Fill', i]);
    for (const i of jugs) if (state[i] !== 0) acts.push(['Dump', i]);
    for (const i of jugs) for (const j of jugs) if (i !== j) acts.push(['Pour', i, j]);
    return acts;
  }
  result(state, action) {
    const r = [...state], [act, i] = action, j = action.at(-1);
    if (act === 'Fill') r[i] = this.capacities[i];
    else if (act === 'Dump') r[i] = 0;
    else if (act === 'Pour') {
      const a = state[i], b = state[j];
      [r[i], r[j]] = a + b <= this.capacities[j] ? [0, a + b] : [a + b - this.capacities[j], this.capacities[j]];
    } else throw new Error(`unknown action ${action}`);
    return r;
  }
  goalTest(state) { return state.some((level) => this.goals.has(level)); }
}

/** Finding the highest cell of a grid by local search: a state is [x, y] and its value
 * is grid[x][y]. */
export class PeakFindingProblem extends Problem {
  constructor(initial, grid, definedActions = directions4) {
    super(initial);
    if (!grid.length || !grid[0].length) throw new Error('PeakFindingProblem: the grid is empty');
    this.grid = grid; this.definedActions = definedActions;
    this.n = grid.length; this.m = grid[0].length;
  }
  actions(state) {
    return Object.keys(this.definedActions).filter((a) => {
      const [x, y] = vectorAdd(state, this.definedActions[a]);
      return x >= 0 && x < this.n && y >= 0 && y < this.m;
    });
  }
  result(state, action) { return vectorAdd(state, this.definedActions[action]); }
  value([x, y]) { return this.grid[x][y]; }
}

/**
 * [Exercises 25.3 and 25.4] The configuration space of two square blocks of side 2: A slides
 * along the x-axis and B along the y-axis, both between -limit and limit, and a configuration
 * [x, y] puts the centre of A at (x, 0) and that of B at (0, y). The blocks may touch but not
 * overlap. The space is discretised with the given step, and hill climbing descends the
 * potential, by default that of exercise 25.4: D(A, Goal)^2 + D(B, Goal)^2 + 1 / D(A, B)^2.
 */
export class SlidingManipulatorsProblem extends Problem {
  constructor(initial, goal, { step = 0.5, potential = null, limit = 10 } = {}) {
    super(initial, goal);
    this.step = step; this.limit = limit;
    this.potential = potential ?? ((s) => this.defaultPotential(s));
  }
  /** The blocks do not overlap (touching is allowed). */
  free([x, y]) { return Math.abs(x) >= 2 || Math.abs(y) >= 2; }
  /** The distance between the closest points of A and B. */
  static blocksDistance([x, y]) { return Math.hypot(Math.max(0, Math.abs(x) - 2), Math.max(0, Math.abs(y) - 2)); }
  /** D(A, Goal)^2 + D(B, Goal)^2 + 1 / D(A, B)^2, infinite when the blocks touch. */
  defaultPotential(state) {
    const d = SlidingManipulatorsProblem.blocksDistance(state);
    return (state[0] - this.goal[0]) ** 2 + (state[1] - this.goal[1]) ** 2 + (d > 0 ? 1 / d ** 2 : Infinity);
  }
  /** Move A or B by one step, staying on the rods and in free space. */
  actions(state) {
    const s = this.step;
    return [[s, 0], [-s, 0], [0, s], [0, -s]].filter((m) => {
      const t = vectorAdd(state, m);
      return t.every((c) => Math.abs(c) <= this.limit) && this.free(t);
    });
  }
  result(state, action) { return vectorAdd(state, action); }
  /** Hill climbing maximises, so the value is minus the potential. */
  value(state) { return -this.potential(state); }
}

/**
 * [Exercise 3.9] The shortest path between two points of a plane with convex polygonal
 * obstacles: the states are the start, the goal and the vertices of the obstacles, and an
 * action goes straight to a state visible from the current one. The obstacles have
 * coordinates and entry(p, q), as the PolygonObstacles of agents.js.
 */
export class PolygonNavigationProblem extends Problem {
  constructor(initial, goal, obstacles) {
    super(initial, goal);
    this.obstacles = obstacles;
    this.points = [goal, ...obstacles.flatMap((o) => o.coordinates)];
  }
  /** Can one go from p to q without entering an obstacle? */
  visible(p, q) { return this.obstacles.every((o) => o.entry(p, q) === null); }
  actions(state) { return this.points.filter((q) => stateKey(q) !== stateKey(state) && this.visible(state, q)); }
  result(state, action) { return action; }
  pathCost(c, state1, action, state2) { return c + distance(state1, state2); }
  h(node) { return distance(node.state, this.goal); }
}

/**
 * [Exercise 4.12] A problem-solving agent for the PolygonWorld of agents.js. It knows the
 * obstacles and the goal but not its own position, which it finds by matching the percept (the
 * visible vertices, relative to itself) with the map; it then follows the shortest path to the
 * goal, and at the goal returns [0, 0]. When it finds itself where it did not plan to be (a
 * motion error) it recovers by one of three schemes: 'back' goes back to where the failed move
 * started and resumes the old plan, 'route' heads for the closest point of the old route and
 * resumes from there, 'replan' plans a new route to the goal. Its commentary is in this.log.
 */
export class PolygonNavigationAgentProgram extends SimpleProblemSolvingAgentProgram {
  constructor(obstacles, goal, recovery = 'replan', tolerance = 1e-6) {
    super();
    Object.assign(this, { obstacles, goal, recovery, tolerance });
    this.vertices = obstacles.flatMap((o) => o.coordinates);
    this.route = []; // the points still to visit
    this.expected = null; // where the last move should have taken the agent
    this.previous = null; // where the last move started
    this.log = [];
  }
  /** Localise: the position p such that the vertices visible from p, relative to p, are exactly
   * the percept (each location is assumed to have a different view). */
  updateState(state, percept) {
    if (!percept.length) return state;
    const order = (a, b) => a[0] - b[0] || a[1] - b[1], seen = [...percept].sort(order);
    for (const v of this.vertices) {
      const p = [v[0] - seen[0][0], v[1] - seen[0][1]];
      const view = this.vertices.filter((w) => this.obstacles.every((o) => o.entry(p, w) === null))
        .map((w) => [w[0] - p[0], w[1] - p[1]]).sort(order);
      if (view.length === seen.length && view.every((a, i) => distance(a, seen[i]) < this.tolerance)) return p;
    }
    return state;
  }
  /** The points after start on the shortest path from start to goal. */
  path(start, goal) {
    const node = astarSearch(new PolygonNavigationProblem(start, goal, this.obstacles));
    return node ? node.pathStates().slice(1) : [];
  }
  at(p, q) { return q !== null && distance(p, q) < this.tolerance; }
  /** Rebuild the route after a motion error, by the chosen scheme. */
  recover(position) {
    const old = [this.expected, ...this.route];
    if (this.recovery === 'back') this.route = [...this.path(position, this.previous), ...old];
    else if (this.recovery === 'route') {
      const closest = old.reduce((b, q, i) => (distance(position, q) < distance(position, old[b]) ? i : b), 0);
      this.route = [...this.path(position, old[closest]), ...old.slice(closest + 1)];
    } else this.route = this.path(position, this.goal);
    this.log.push(`motion error: at ${position} instead of ${this.expected}, ${this.recovery}`);
  }
  program(percept) {
    this.state = this.updateState(this.state, percept);
    const position = this.state;
    if (this.at(position, this.goal)) {
      this.log.push('at the goal');
      this.route = []; this.expected = null;
      return [0, 0];
    }
    if (this.expected !== null && !this.at(position, this.expected)) this.recover(position);
    if (!this.route.length) {
      this.log.push(`localised at ${position}, planning`);
      this.route = this.path(position, this.goal);
    }
    this.previous = position;
    this.expected = this.route.shift();
    return [this.expected[0] - position[0], this.expected[1] - position[1]];
  }
}

/** Shortest path on a grid with obstacles: unit steps along directions (4 by default),
 * h is the Manhattan distance to the goal. */
export class GridProblem extends Problem {
  constructor(initial, goal, width, height, obstacles = [], directions = directions4) {
    super(initial, goal);
    this.width = width; this.height = height; this.directions = directions;
    this.obstacles = new Set(obstacles.map(stateKey));
  }
  passable(cell) {
    const [x, y] = cell;
    return x >= 0 && x < this.width && y >= 0 && y < this.height && !this.obstacles.has(stateKey(cell));
  }
  actions(state) { return Object.keys(this.directions).filter((a) => this.passable(vectorAdd(state, this.directions[a]))); }
  result(state, action) { return vectorAdd(state, this.directions[action]); }
  h(node) {
    const [x, y] = node instanceof Node ? node.state : node;
    return Math.abs(x - this.goal[0]) + Math.abs(y - this.goal[1]);
  }
}

// ______________________________________________________________________________
// Graphs

/** A graph of nodes linked by edges with lengths: new Graph({A: {B: 1, C: 2}});
 * undirected graphs add the inverse links. */
export class Graph {
  constructor(graphDict = null, directed = true) {
    this.graphDict = graphDict ?? {};
    this.directed = directed;
    if (!directed) this.makeUndirected();
  }
  makeUndirected() {
    for (const a of Object.keys(this.graphDict)) {
      for (const [b, d] of Object.entries(this.graphDict[a])) this.connect1(b, a, d);
    }
  }
  /** Link A to B (and B to A if undirected). */
  connect(A, B, distance = 1) { this.connect1(A, B, distance); if (!this.directed) this.connect1(B, A, distance); }
  connect1(A, B, distance) { (this.graphDict[A] ??= {})[B] = distance; }
  /** The length of the link a-b (undefined if none), or the links out of a. */
  get(a, b = null) {
    const links = (this.graphDict[a] ??= {});
    return b === null ? links : links[b];
  }
  nodes() {
    const s = new Set(Object.keys(this.graphDict));
    for (const links of Object.values(this.graphDict)) for (const k of Object.keys(links)) s.add(k);
    return [...s];
  }
}

/** A graph whose edges go both ways. */
export function UndirectedGraph(graphDict = null) { return new Graph(graphDict, false); }

/** [Figure 3.1] The simplified road map of Romania, with the city locations. */
export const romaniaMap = UndirectedGraph({
  Arad: { Zerind: 75, Sibiu: 140, Timisoara: 118 },
  Bucharest: { Urziceni: 85, Pitesti: 101, Giurgiu: 90, Fagaras: 211 },
  Craiova: { Drobeta: 120, Rimnicu: 146, Pitesti: 138 },
  Drobeta: { Mehadia: 75 },
  Eforie: { Hirsova: 86 },
  Fagaras: { Sibiu: 99 },
  Hirsova: { Urziceni: 98 },
  Iasi: { Vaslui: 92, Neamt: 87 },
  Lugoj: { Timisoara: 111, Mehadia: 70 },
  Oradea: { Zerind: 71, Sibiu: 151 },
  Pitesti: { Rimnicu: 97 },
  Rimnicu: { Sibiu: 80 },
  Urziceni: { Vaslui: 142 },
});
romaniaMap.locations = {
  Arad: [91, 492], Bucharest: [400, 327], Craiova: [253, 288], Drobeta: [165, 299], Eforie: [562, 293],
  Fagaras: [305, 449], Giurgiu: [375, 270], Hirsova: [534, 350], Iasi: [473, 506], Lugoj: [165, 379],
  Mehadia: [168, 339], Neamt: [406, 537], Oradea: [131, 571], Pitesti: [320, 368], Rimnicu: [233, 410],
  Sibiu: [207, 457], Timisoara: [94, 410], Urziceni: [456, 350], Vaslui: [509, 444], Zerind: [108, 531],
};
/** [Figure 3.16] The straight-line distances to Bucharest of the book, the heuristic of the problems
 * with that goal (the coordinates above round them differently). */
romaniaMap.straightLineDistances = {
  Bucharest: {
    Arad: 366, Bucharest: 0, Craiova: 160, Drobeta: 242, Eforie: 161, Fagaras: 176, Giurgiu: 77, Hirsova: 151,
    Iasi: 226, Lugoj: 244, Mehadia: 241, Neamt: 234, Oradea: 380, Pitesti: 100, Rimnicu: 193, Sibiu: 253,
    Timisoara: 329, Urziceni: 80, Vaslui: 199, Zerind: 374,
  },
};

/** [Section 4.3.1] The erratic vacuum world: State_1..State_8 are DDL, DDR, DCL, DCR,
 * CDL, CDR, CCL, CCR (left square, right square, agent position); each action maps
 * to the list of its possible outcomes. */
export const vacuumWorld = new Graph({
  State_1: { Suck: ['State_7', 'State_5'], Right: ['State_2'] },
  State_2: { Suck: ['State_8', 'State_4'], Left: ['State_1'] },
  State_3: { Suck: ['State_7'], Right: ['State_4'] },
  State_4: { Suck: ['State_4', 'State_2'], Left: ['State_3'] },
  State_5: { Suck: ['State_5', 'State_1'], Right: ['State_6'] },
  State_6: { Suck: ['State_8'], Left: ['State_5'] },
  State_7: { Suck: ['State_7', 'State_3'], Right: ['State_8'] },
  State_8: { Suck: ['State_8', 'State_6'], Left: ['State_7'] },
});

/** [Section 4.5.3] A one-dimensional state space, with the least costs to the goal. */
export const oneDimStateSpace = new Graph({
  State_1: { Right: 'State_2' },
  State_2: { Right: 'State_3', Left: 'State_1' },
  State_3: { Right: 'State_4', Left: 'State_2' },
  State_4: { Right: 'State_5', Left: 'State_3' },
  State_5: { Right: 'State_6', Left: 'State_4' },
  State_6: { Left: 'State_5' },
});
oneDimStateSpace.leastCosts = { State_1: 8, State_2: 9, State_3: 2, State_4: 2, State_5: 4, State_6: 3 };

/** [Section 3.1] Going from one node of a graph to another: actions are the
 * neighbors, h is the straight-line distance when the graph has locations. */
export class GraphProblem extends Problem {
  constructor(initial, goal, graph) { super(initial, goal); this.graph = graph; }
  actions(A) { return Object.keys(this.graph.get(A)); }
  result(state, action) { return action; }
  pathCost(c, A, action, B) { return c + (this.graph.get(A, B) || Infinity); }
  /** The length of the shortest edge. */
  findMinEdge() {
    let m = Infinity;
    for (const d of Object.values(this.graph.graphDict)) m = Math.min(m, ...Object.values(d));
    return m;
  }
  /** The straight-line distance to the goal: from the graph's table of distances to the goal when it
   * has one, otherwise from the locations of the cities. */
  h(node) {
    const s = node instanceof Node ? node.state : node;
    const table = this.graph.straightLineDistances?.[this.goal];
    if (table && s in table) return table[s];
    const locs = this.graph.locations;
    if (!locs) return Infinity;
    return Math.trunc(distance(locs[s], locs[this.goal]));
  }
}

/** A graph problem whose actions have several possible outcomes: result is the list of them. */
export class GraphProblemStochastic extends GraphProblem {
  result(state, action) { return this.graph.get(state, action); }
  pathCost() { throw new Error('not implemented'); }
}

// ______________________________________________________________________________
// Local search

/** [Figure 4.2] Steepest-ascent hill climbing (ties broken at random); returns a state. */
export function hillClimbing(problem) {
  let current = new Node(problem.initial);
  for (;;) {
    const neighbors = current.expand(problem);
    if (!neighbors.length) break;
    const neighbor = maxBy(shuffled(neighbors), (n) => problem.value(n.state));
    if (problem.value(neighbor.state) <= problem.value(current.state)) break;
    current = neighbor;
  }
  return current.state;
}

/** [Section 4.1.1] Stochastic hill climbing: a random uphill neighbor at each step. */
export function stochasticHillClimbing(problem) {
  let current = new Node(problem.initial);
  for (;;) {
    const uphill = current.expand(problem).filter((n) => problem.value(n.state) > problem.value(current.state));
    if (!uphill.length) break;
    current = choice(uphill);
  }
  return current.state;
}

/** [Section 4.1.1] First-choice hill climbing: random successors until one is better
 * (at most tries of them). */
export function firstChoiceHillClimbing(problem, tries = 100) {
  let current = new Node(problem.initial);
  for (;;) {
    const neighbors = current.expand(problem);
    if (!neighbors.length) break;
    let better = null;
    for (let i = 0; i < tries && !better; i++) {
      const candidate = choice(neighbors);
      if (problem.value(candidate.state) > problem.value(current.state)) better = candidate;
    }
    if (!better) break;
    current = better;
  }
  return current.state;
}

/** [Section 4.1.1] Random-restart hill climbing from restarts initial states given by
 * newState(); the best state found. It sets problem.initial. */
export function randomRestartHillClimbing(problem, newState, restarts = 10) {
  let best = null;
  for (let i = 0; i < restarts; i++) {
    problem.initial = newState();
    const state = hillClimbing(problem);
    if (best === null || problem.value(state) > problem.value(best)) best = state;
  }
  return best;
}

/** [Section 4.1.3] Local beam search: keep the k best successors of the k states
 * until none improves on the best current one. */
export function localBeamSearch(problem, k = 4, newState = null, iterations = 1000) {
  let current = Array.from({ length: k }, () => new Node(newState ? newState() : problem.initial));
  for (let it = 0; it < iterations; it++) {
    const neighbors = current.flatMap((n) => n.expand(problem));
    if (!neighbors.length) break;
    const best = neighbors.sort((a, b) => problem.value(b.state) - problem.value(a.state)).slice(0, k);
    if (problem.value(best[0].state) <= Math.max(...current.map((n) => problem.value(n.state)))) break;
    current = best;
  }
  return maxBy(current, (n) => problem.value(n.state)).state;
}

/** An exponentially decaying temperature, 0 from time limit on. */
export function expSchedule(k = 20, lam = 0.005, limit = 100) {
  return (t) => (t < limit ? k * Math.exp(-lam * t) : 0);
}

/** [Figure 4.4] Simulated annealing; returns a state. */
export function simulatedAnnealing(problem, schedule = expSchedule()) {
  let current = new Node(problem.initial);
  for (let t = 0; ; t++) {
    const T = schedule(t);
    if (T === 0) return current.state;
    const neighbors = current.expand(problem);
    if (!neighbors.length) return current.state;
    const next = choice(neighbors);
    const deltaE = problem.value(next.state) - problem.value(current.state);
    if (deltaE > 0 || Math.exp(deltaE / T) > rng()) current = next;
  }
}

/** [Figure 4.10] AND-OR search for nondeterministic problems (result returns the list
 * of possible states): a conditional plan [action, Map(state -> plan)], [] at a goal,
 * or null. */
export function andOrGraphSearch(problem) {
  function orSearch(state, path) {
    if (problem.goalTest(state)) return [];
    if (path.includes(stateKey(state))) return null;
    for (const action of problem.actions(state)) {
      const plan = andSearch(problem.result(state, action), [...path, stateKey(state)]);
      if (plan !== null) return [action, plan];
    }
    return null;
  }
  function andSearch(states, path) {
    const plan = new Map();
    for (const s of states) {
      const p = orSearch(s, path);
      if (p === null) return null;
      plan.set(s, p);
    }
    return plan;
  }
  return orSearch(problem.initial, []);
}

// ______________________________________________________________________________
// Genetic algorithm

/** [Figure 4.7] The genetic algorithm: the individual of the population (arrays of
 * genes) that first reaches fitness fThres, or the fittest after ngen generations. */
export function geneticAlgorithm(population, fitnessFn, genePool = [0, 1], fThres = null, ngen = 1000, pmut = 0.1) {
  for (let i = 0; i < ngen; i++) {
    population = population.map(() => mutate(recombine(...select(2, population, fitnessFn)), genePool, pmut));
    const fittest = fitnessThreshold(fitnessFn, fThres, population);
    if (fittest) return fittest;
  }
  return maxBy(population, fitnessFn);
}

/** The fittest individual if it reaches fThres, else null. */
export function fitnessThreshold(fitnessFn, fThres, population) {
  if (!fThres) return null;
  const fittest = maxBy(population, fitnessFn);
  return fitnessFn(fittest) >= fThres ? fittest : null;
}

/** popNumber random individuals of stateLength genes from genePool. */
export function initPopulation(popNumber, genePool, stateLength) {
  return Array.from({ length: popNumber }, () => Array.from({ length: stateLength }, () => choice(genePool)));
}

/** r individuals sampled with probability proportional to fitness. */
export function select(r, population, fitnessFn) {
  const totals = [];
  for (const x of population) totals.push(fitnessFn(x) + (totals.length ? totals.at(-1) : 0));
  const sample = () => {
    const u = rng() * totals.at(-1);
    let i = totals.findIndex((t) => t > u);
    if (i < 0) i = totals.length - 1;
    return population[i];
  };
  return Array.from({ length: r }, sample);
}

/** Single-point crossover of x and y. */
export function recombine(x, y) {
  const c = randrange(x.length);
  return x.slice(0, c).concat(y.slice(c));
}

/** With probability pmut, replace a random gene of x with one from genePool. */
export function mutate(x, genePool, pmut) {
  if (rng() >= pmut) return x;
  const c = randrange(x.length);
  return [...x.slice(0, c), choice(genePool), ...x.slice(c + 1)];
}

// ______________________________________________________________________________
// Online search

/** [Section 4.5.1] An online search problem on a graph: the agent learns the
 * outcome of an action by executing it; h is graph.leastCosts and every step costs 1. */
export class OnlineSearchProblem extends Problem {
  constructor(initial, goal, graph) { super(initial, goal); this.graph = graph; }
  actions(state) { return Object.keys(this.graph.graphDict[state]); }
  /** The state reached by taking the action in the state. */
  output(state, action) { return this.graph.graphDict[state][action]; }
  h(state) { return this.graph.leastCosts[state]; }
  c(s, a, s1) { return 1; }
  goalTest(state) { return state === this.goal; }
}

/** [Figure 4.20] The online depth-first exploration agent: program(percept) returns
 * the next action, null to stop. Override updateState to map percepts to states. */
export class OnlineDFSAgent {
  constructor(problem) {
    this.problem = problem;
    this.s = null; this.a = null;
    this.untried = new Map(); this.unbacktracked = new Map(); this.result = new Map();
    this.backtracking = false;
  }
  program(percept) {
    const s1 = this.updateState(percept), k1 = stateKey(s1);
    if (this.problem.goalTest(s1)) this.a = null;
    else {
      if (!this.untried.has(k1)) { this.untried.set(k1, [...this.problem.actions(s1)]); this.unbacktracked.set(k1, []); }
      if (this.s !== null) {
        this.result.set(stateKey([this.s, this.a]), [this.s, this.a, s1]);
        // a move made to backtrack is not a new step forward, or the agent would go back and
        // forth between two states
        if (!this.backtracking) this.unbacktracked.get(k1).unshift(this.s);
      }
      this.backtracking = false;
      if (!this.untried.get(k1).length) {
        if (!this.unbacktracked.get(k1).length) this.a = null;
        else {
          const back = stateKey(this.unbacktracked.get(k1).shift());
          this.a = null;
          for (const [s, b, r] of this.result.values()) {
            if (stateKey(s) === k1 && stateKey(r) === back) { this.a = b; this.backtracking = true; break; }
          }
        }
      } else this.a = this.untried.get(k1).pop();
    }
    this.s = s1;
    return this.a;
  }
  /** By default the percept is the state. */
  updateState(percept) { return percept; }
}

/** [Figure 4.23] The LRTA* agent: program(state) returns the next action, null at the
 * goal; H holds the learned cost-to-goal estimates. */
export class LRTAStarAgent {
  constructor(problem) { this.problem = problem; this.H = new Map(); this.s = null; this.a = null; }
  program(s1) {
    const p = this.problem;
    if (p.goalTest(s1)) { this.a = null; return null; }
    if (!this.H.has(s1)) this.H.set(s1, p.h(s1));
    if (this.s !== null) {
      this.H.set(this.s, Math.min(...[...p.actions(this.s)].map((b) => this.lrtaCost(this.s, b, p.output(this.s, b)))));
    }
    this.a = minBy([...p.actions(s1)], (b) => this.lrtaCost(s1, b, p.output(s1, b)));
    this.s = s1;
    return this.a;
  }
  /** The cost of the step plus the estimated cost to the goal from s1 (h(s) if s1 is unknown). */
  lrtaCost(s, a, s1) {
    const p = this.problem;
    if (s1 === null || s1 === undefined) return p.h(s);
    return p.c(s, a, s1) + (this.H.has(s1) ? this.H.get(s1) : p.h(s1));
  }
}
