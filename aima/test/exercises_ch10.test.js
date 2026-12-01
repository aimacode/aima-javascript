import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Action, PlanningProblem, airCargo, threeBlockTower, spareTire, haveCakeAndEatCakeToo, simpleBlocksWorld, blocksWorld,
  ForwardPlan, Graph, GraphPlan, linearize, PartialOrderPlanner,
} from '../planning.js';
import { expr, ttEntails, dpllSatisfiable } from '../logic.js';

// Execute the plan on the problem; check every precondition on the way and return the states
function execute(problem, plan) {
  const states = [[...problem.initial]];
  for (const a of plan) {
    problem.act(String(a));
    states.push([...problem.initial]);
  }
  return states;
}

// The plan found by breadth-first graph search over the states, with the goal test on generation
function bfsPlan(problem) {
  const fp = new ForwardPlan(problem), key = (st) => [...st].sort().join(' & ');
  if (fp.goalTest(fp.initial)) return [];
  const seen = new Set([key(fp.initial)]), queue = [[fp.initial, []]];
  for (let h = 0; h < queue.length; h++) {
    const [st, plan] = queue[h];
    for (const a of fp.actions(st)) {
      const child = fp.result(st, a);
      if (seen.has(key(child))) continue;
      if (fp.goalTest(child)) return [...plan, a];
      seen.add(key(child));
      queue.push([child, [...plan, a]]);
    }
  }
  return null;
}

// 10-Classical-Planning/ex_1
test('ch10_ex1: with EmptyHand the robot never holds two objects', () => {
  const robot = () => new PlanningProblem('At(Robot, R1) & At(O1, R1) & At(O2, R1) & EmptyHand',
    'At(O1, R2) & At(O2, R2)', [
      new Action('Go(x, y)', 'At(Robot, x)', '~At(Robot, x) & At(Robot, y)', 'Room(x) & Room(y)'),
      new Action('Pick(o, x)', 'At(Robot, x) & At(o, x) & EmptyHand', '~At(o, x) & Holding(o) & ~EmptyHand', 'Obj(o) & Room(x)'),
      new Action('Drop(o, x)', 'At(Robot, x) & Holding(o)', 'At(o, x) & ~Holding(o) & EmptyHand', 'Obj(o) & Room(x)')],
    'Room(R1) & Room(R2) & Obj(O1) & Obj(O2)');
  const plan = new ForwardPlan(robot()).search();
  assert.ok(plan);
  const p = robot(), states = execute(p, plan);
  assert.ok(p.goalTest());
  for (const s of states) assert.ok(s.filter((l) => l.startsWith('Holding(')).length <= 1);
  // as in the community answer: one object at a time, so three trips
  const shortest = bfsPlan(robot());
  assert.equal(shortest.length, 7);
  assert.deepEqual(shortest.map((a) => a.name).sort(), ['Drop', 'Drop', 'Go', 'Go', 'Go', 'Pick', 'Pick']);
});

// 10-Classical-Planning/ex_3
test('ch10_ex3: the applicable Fly actions in the given state', () => {
  const facts = ['At(P1, JFK)', 'At(P2, SFO)', 'Plane(P1)', 'Plane(P2)', 'Airport(JFK)', 'Airport(SFO)'];
  const p = new PlanningProblem(facts.join(' & '), 'At(P1, SFO)', airCargo().actions);
  const applicable = p.expandActions().filter((a) => a.name === 'Fly' && a.precond.every((c) => facts.includes(c)))
    .map(String).sort();
  // every plane at an airport flies to every other airport
  const expected = [];
  for (const [pl, from] of [['P1', 'JFK'], ['P2', 'SFO']]) for (const to of ['JFK', 'SFO']) if (to !== from) expected.push(`Fly(${pl}, ${from}, ${to})`);
  assert.deepEqual(applicable, expected.sort());
  // as in the community answer: two flights, and two more with from = to
  const fly = airCargo().actions.find((a) => a.name === 'Fly'), objects = ['P1', 'P2', 'JFK', 'SFO'], found = [];
  for (const a of objects) for (const b of objects) for (const c of objects) if (fly.checkPrecond(facts, [a, b, c])) found.push(`${a} ${b} ${c}`);
  assert.deepEqual(found.sort(), ['P1 JFK JFK', 'P1 JFK SFO', 'P2 SFO JFK', 'P2 SFO SFO']);
});

// 10-Classical-Planning/ex_4
test('ch10_ex4: the monkey gets the bananas', () => {
  const monkey = () => new PlanningProblem('At(Monkey, A) & At(Bananas, B) & At(Box, C) & Low', 'Have(Bananas)', [
    new Action('Go(x, y)', 'At(Monkey, x) & Low', 'At(Monkey, y) & ~At(Monkey, x)', 'Place(x) & Place(y)'),
    new Action('Push(b, x, y)', 'At(Monkey, x) & At(b, x) & Low', 'At(Monkey, y) & At(b, y) & ~At(Monkey, x) & ~At(b, x)',
      'Box(b) & Place(x) & Place(y)'),
    new Action('ClimbUp(b, x)', 'At(Monkey, x) & At(b, x) & Low', 'High & ~Low', 'Box(b) & Place(x)'),
    new Action('ClimbDown(b, x)', 'At(Monkey, x) & At(b, x) & High', 'Low & ~High', 'Box(b) & Place(x)'),
    new Action('Grasp(o, x)', 'At(Monkey, x) & At(o, x) & High', 'Have(o)', 'Bananas(o) & Place(x)')],
  'Place(A) & Place(B) & Place(C) & Box(Box) & Bananas(Bananas)');
  const plan = new ForwardPlan(monkey()).search();
  const p = monkey();
  execute(p, plan);
  assert.ok(p.goalTest());
  assert.deepEqual(plan.map((a) => a.name), ['Go', 'Push', 'ClimbUp', 'Grasp']);
  // the formulation of the community answer, with the heights of the objects: grab the bananas and
  // leave the box where it was, as in the community answer
  const heights = (goals, extra = []) => new PlanningProblem('At(Monkey, A) & At(Bananas, B) & At(Box, C) & Height(Monkey, Low)'
    + ' & Height(Box, Low) & Height(Bananas, High) & Pushable(Box) & Climbable(Box) & OnFloor', goals, [...extra,
    new Action('Go(x, y)', 'At(Monkey, x) & OnFloor', 'At(Monkey, y) & ~At(Monkey, x)', 'Place(x) & Place(y)'),
    new Action('Push(b, x, y)', 'At(Monkey, x) & At(b, x) & Pushable(b) & OnFloor', 'At(b, y) & At(Monkey, y) & ~At(b, x) & ~At(Monkey, x)',
      'Place(x) & Place(y)'),
    new Action('ClimbUp(b, x)', 'At(Monkey, x) & At(b, x) & Climbable(b) & OnFloor',
      'On(Monkey, b) & Height(Monkey, High) & ~Height(Monkey, Low) & ~OnFloor', 'Place(x)'),
    new Action('Grasp(o, x, h)', 'At(Monkey, x) & At(o, x) & Height(Monkey, h) & Height(o, h)', 'Have(o)', 'Place(x) & Level(h)')],
  'Place(A) & Place(B) & Place(C) & Level(Low) & Level(High)');
  assert.deepEqual(bfsPlan(heights('Have(Bananas)')).map((a) => a.name), ['Go', 'Push', 'ClimbUp', 'Grasp']);
  const climbDown = new Action('ClimbDown(b)', 'On(Monkey, b)', '~On(Monkey, b) & ~Height(Monkey, High) & Height(Monkey, Low) & OnFloor',
    'Climbable(b)');
  assert.deepEqual(bfsPlan(heights('Have(Bananas) & At(Box, C)', [climbDown])).map(String),
    ['Go(A, C)', 'Push(Box, C, B)', 'ClimbUp(Box, B)', 'Grasp(Bananas, B, High)', 'ClimbDown(Box)', 'Push(Box, B, C)']);
});

const blocks = ['A', 'B', 'C'];
const sussmanFrom = (state, goals) => blocksWorld(state.filter((l) => !l.startsWith('Block(')).join(' & '), goals, blocks);

// 10-Classical-Planning/ex_8
test('ch10_ex8: planners solve the Sussman anomaly, a noninterleaved plan does not', () => {
  for (const plan of [new ForwardPlan(threeBlockTower()).search(), linearize(new GraphPlan(threeBlockTower()).execute())]) {
    const p = threeBlockTower();
    execute(p, plan);
    assert.ok(p.goalTest());
  }
  const pop = new PartialOrderPlanner(threeBlockTower());
  assert.ok(pop.execute());
  const p = threeBlockTower();
  execute(p, pop.plan().flatMap((l) => [...l]).filter((a) => a.name !== 'Start' && a.name !== 'Finish'));
  assert.ok(p.goalTest());
  // one subgoal planned and done first, then the other from the state reached: the first is undone
  // as in the community answer: the three-step plan, and the subplans of the noninterleaved planner
  assert.deepEqual(bfsPlan(threeBlockTower()).map(String), ['MoveToTable(C, A)', 'Move(B, Table, C)', 'Move(A, Table, B)']);
  const subplans = {};
  for (const [g1, g2] of [['On(A, B)', 'On(B, C)'], ['On(B, C)', 'On(A, B)']]) {
    const q = threeBlockTower();
    subplans[g1] = [];
    for (const goal of [g1, g2]) {
      const plan = bfsPlan(new PlanningProblem(q.initial.join(' & '), goal, q.actions));
      subplans[g1].push(plan.map(String));
      execute(q, plan);
    }
  }
  assert.deepEqual(subplans, {
    'On(A, B)': [['MoveToTable(C, A)', 'Move(A, Table, B)'], ['MoveToTable(A, B)', 'Move(B, Table, C)']],
    'On(B, C)': [['Move(B, Table, C)'], ['MoveToTable(B, C)', 'MoveToTable(C, A)', 'Move(A, Table, B)']],
  });
  for (const [g1, g2] of [['On(A, B)', 'On(B, C)'], ['On(B, C)', 'On(A, B)']]) {
    const first = sussmanFrom(threeBlockTower().initial, g1);
    execute(first, new ForwardPlan(sussmanFrom(threeBlockTower().initial, g1)).search());
    const second = sussmanFrom(first.initial, g2);
    execute(second, new ForwardPlan(sussmanFrom(first.initial, g2)).search());
    assert.ok(second.initial.includes(g2));
    assert.ok(!second.initial.includes(g1));
  }
});

// 10-Classical-Planning/ex_10
test('ch10_ex10: levels 0, 1, 2 of the air-cargo planning graph', () => {
  const g = new Graph(airCargo());
  g.expandGraph();
  g.expandGraph();
  const [l0, l1, l2] = g.levels.map((l) => new Set(l.currentState));
  assert.deepEqual([...l0].sort(), [...airCargo().initial].sort());
  for (const [a, b] of [[l0, l1], [l1, l2]]) for (const x of a) assert.ok(b.has(x));
  assert.ok(l1.has('In(C1, P1)') && l1.has('At(P1, JFK)') && !l1.has('At(C1, JFK)'));
  // the cargo needs Load, Fly and Unload: it is at JFK only from level 3
  assert.ok(!l2.has('At(C1, JFK)'));
  g.expandGraph();
  assert.ok(g.levels[3].currentState.includes('At(C1, JFK)'));
  // Load(C1, P1, SFO) deletes At(C1, SFO), which persists from level 0 (inconsistent
  // support), every literal is mutex with its negation, independent literals are not
  assert.ok(g.levels[1].stateMutexes.has('At(C1, SFO)\nIn(C1, P1)'));
  assert.ok(g.levels[1].stateMutexes.has('At(C1, SFO)\nNotAt(C1, SFO)'));
  assert.ok(!g.levels[1].stateMutexes.has('At(C1, SFO)\nAt(C2, JFK)'));
  for (const level of g.levels.slice(1)) {
    for (const pair of level.stateMutexes) {
      const [a, b] = pair.split('\n');
      assert.notEqual(a, b);
      assert.ok(level.currentState.includes(a) && level.currentState.includes(b));
    }
  }
  // as in the community answer: literals per level, actions per level (besides the persistence
  // actions, named P...), the 16 mutexes of S1, and the goal first in S3
  assert.deepEqual(g.levels.slice(0, 3).map((l) => l.currentState.length), [10, 18, 24]);
  assert.deepEqual(g.levels.slice(0, 2).map((l) => [...l.currentActionLinks.keys()].filter((a) => !String(a).startsWith('P')).length), [4, 10]);
  assert.equal(g.levels[1].stateMutexes.size, 16);
});

// The depth at which breadth-first search over the states first reaches each literal
function bfsDepths(problem) {
  const fp = new ForwardPlan(problem), depth = new Map(), seen = new Set();
  let frontier = [problem.initial];
  for (let d = 0; frontier.length; d++) {
    const next = [];
    for (const s of frontier) {
      const k = [...s].sort().join('&');
      if (seen.has(k)) continue;
      seen.add(k);
      for (const l of s) if (!depth.has(l)) depth.set(l, d);
      for (const a of fp.actions(s)) next.push(fp.result(s, a));
    }
    frontier = next;
  }
  return depth;
}

// 10-Classical-Planning/ex_11
test('ch10_ex11: literals missing from the levelled-off graph are unreachable, levels bound plan lengths', () => {
  for (const f of [spareTire, haveCakeAndEatCakeToo, simpleBlocksWorld, threeBlockTower]) {
    const g = new Graph(f());
    let size = -1;
    while (g.levels.at(-1).currentState.length !== size) { size = g.levels.at(-1).currentState.length; g.expandGraph(); }
    const levelOf = (l) => g.levels.findIndex((lv) => lv.currentState.includes(l));
    for (const [l, d] of bfsDepths(f())) {
      assert.ok(levelOf(l) >= 0, l);
      assert.ok(levelOf(l) <= d, `${l}: ${levelOf(l)} > ${d}`);
    }
  }
  // as in the community answer
  const g = new Graph(haveCakeAndEatCakeToo());
  for (let i = 0; i < 4; i++) g.expandGraph();
  assert.deepEqual([...g.levels.at(-1).currentState].sort(), ['Eaten(Cake)', 'Have(Cake)', 'NotHave(Cake)']);
  assert.equal(bfsDepths(haveCakeAndEatCakeToo()).get('Eaten(Cake)'), 1);
});

// 10-Classical-Planning/ex_5
test('ch10_ex5: Shakey puts Box2 in Room2', () => {
  const rooms = ['Room1', 'Room2', 'Room3', 'Room4'];
  const shakey = () => new PlanningProblem(['At(Shakey, Room3)', 'On(Shakey, Floor)', 'At(Box1, Room1)', 'At(Box2, Room1)',
    'At(Box3, Room4)', 'Box(Box1)', 'Box(Box2)', 'Box(Box3)', 'Switch(S2, Room2)',
    ...rooms.flatMap((r) => [`Connected(${r}, Corridor)`, `Connected(Corridor, ${r})`])].join(' & '), 'At(Box2, Room2)', [
    new Action('Go(x, y)', 'At(Shakey, x) & Connected(x, y) & On(Shakey, Floor)', 'At(Shakey, y) & ~At(Shakey, x)'),
    new Action('Push(b, x, y)', 'At(Shakey, x) & At(b, x) & Box(b) & Connected(x, y) & On(Shakey, Floor)',
      'At(b, y) & At(Shakey, y) & ~At(b, x) & ~At(Shakey, x)'),
    new Action('ClimbUp(b, x)', 'At(Shakey, x) & At(b, x) & Box(b) & On(Shakey, Floor)', 'On(Shakey, b) & ~On(Shakey, Floor)'),
    new Action('ClimbDown(b)', 'On(Shakey, b) & Box(b)', 'On(Shakey, Floor) & ~On(Shakey, b)'),
    new Action('TurnOn(s, b, x)', 'On(Shakey, b) & Box(b) & At(b, x) & Switch(s, x)', 'LightOn(s)')]);
  // breadth-first forward search over the ground actions
  const fp = new ForwardPlan(shakey()), seen = new Set();
  let frontier = [[fp.initial, []]], plan = null;
  while (frontier.length && !plan) {
    const next = [];
    for (const [s, p] of frontier) {
      if (fp.goalTest(s)) { plan = p; break; }
      const k = [...s].sort().join('&');
      if (seen.has(k)) continue;
      seen.add(k);
      for (const a of fp.actions(s)) next.push([fp.result(s, a), [...p, a]]);
    }
    frontier = next;
  }
  assert.ok(plan);
  const p = shakey();
  for (const a of plan) p.act(String(a));
  assert.ok(p.goalTest());
  assert.equal(plan.length, 4);
  // the formulation of the community answer, with locations in rooms: two pushes through the door,
  // as in the community answer
  const shakey2 = new PlanningProblem('At(Shakey, L1) & At(Box2, L1) & In(L1, R1) & In(D12, R1) & In(D12, R2) & In(L2, R2) & Box(Box2) & OnFloor',
    'At(Box2, L2)', [
      new Action('Go(x, y, r)', 'At(Shakey, x) & In(x, r) & In(y, r) & OnFloor', 'At(Shakey, y) & ~At(Shakey, x)', 'Loc(x) & Loc(y) & Room(r)'),
      new Action('Push(b, x, y, r)', 'At(Shakey, x) & At(b, x) & Box(b) & In(x, r) & In(y, r) & OnFloor',
        'At(b, y) & At(Shakey, y) & ~At(b, x) & ~At(Shakey, x)', 'Loc(x) & Loc(y) & Room(r)')],
    'Loc(L1) & Loc(D12) & Loc(L2) & Room(R1) & Room(R2)');
  assert.deepEqual(bfsPlan(shakey2).map(String), ['Push(Box2, L1, D12, R1)', 'Push(Box2, D12, L2, R2)']);
});

// 10-Classical-Planning/ex_16
test('ch10_ex16: an illegal Shoot leaves the state unchanged under the successor-state axioms', () => {
  const axioms = '(HaveArrow1 <=> (HaveArrow0 & ~Shoot0)) & (WumpusAlive1 <=> (WumpusAlive0 & ~(Shoot0 & HaveArrow0)))';
  assert.ok(ttEntails(expr(`${axioms} & ~HaveArrow0 & Shoot0 & WumpusAlive0`), expr('~HaveArrow1 & WumpusAlive1')));
  // as in the community answer: with the arrow the same axioms kill the wumpus
  assert.ok(ttEntails(expr(`${axioms} & HaveArrow0 & Shoot0 & WumpusAlive0`), expr('~HaveArrow1 & ~WumpusAlive1')));
});

// One SAT call: states S_x_t and actions A_x_t, with the goal holding at some step up to tMax
function satPlanDisjunctive(transitions, init, goal, tMax) {
  const states = Object.keys(transitions).sort();
  const actions = [...new Set(Object.values(transitions).flatMap((d) => Object.keys(d)))].sort();
  const s = (x, t) => `S_${x}_${t}`, a = (x, t) => `A_${x}_${t}`;
  const pairs = (xs) => xs.flatMap((x, i) => xs.slice(i + 1).map((y) => [x, y]));
  const clauses = [s(init, 0), ...states.filter((x) => x !== init).map((x) => `~${s(x, 0)}`)];
  for (let t = 0; t < tMax; t++) {
    clauses.push(`(${actions.map((x) => a(x, t)).join(' | ')})`);
    clauses.push(...pairs(actions).map(([x, y]) => `(~${a(x, t)} | ~${a(y, t)})`));
    for (const x of states) {
      for (const act of actions) {
        clauses.push(act in transitions[x] ? `(~${s(x, t)} | ~${a(act, t)} | ${s(transitions[x][act], t + 1)})` : `(~${s(x, t)} | ~${a(act, t)})`);
      }
    }
    clauses.push(...pairs(states).map(([x, y]) => `(~${s(x, t + 1)} | ~${s(y, t + 1)})`));
  }
  clauses.push(`(${Array.from({ length: tMax + 1 }, (_, t) => s(goal, t)).join(' | ')})`);
  const model = dpllSatisfiable(clauses.join(' & '));
  if (!model) return null;
  return Array.from({ length: tMax }, (_, t) => actions.find((x) => model[a(x, t)]));
}

// 10-Classical-Planning/ex_18
test('ch10_ex18: one SAT call with a disjunctive goal returns a plan reaching the goal within T_max', () => {
  const transitions = { A: { Left: 'A', Right: 'B' }, B: { Left: 'A', Right: 'C' }, C: { Left: 'B', Right: 'C' } };
  const plan = satPlanDisjunctive(transitions, 'A', 'C', 4), visited = ['A'];
  let state = 'A';
  for (const action of plan) { state = transitions[state][action]; visited.push(state); }
  assert.ok(visited.includes('C'));
  assert.equal(satPlanDisjunctive(transitions, 'A', 'C', 1), null);
  // as in the community answer: with T_max = 2 the plan is Right, Right
  assert.deepEqual(satPlanDisjunctive(transitions, 'A', 'C', 2), ['Right', 'Right']);
});
