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
});

// 10-Classical-Planning/ex_16
test('ch10_ex16: an illegal Shoot leaves the state unchanged under the successor-state axioms', () => {
  const axioms = '(HaveArrow1 <=> (HaveArrow0 & ~Shoot0)) & (WumpusAlive1 <=> (WumpusAlive0 & ~(Shoot0 & HaveArrow0)))';
  assert.ok(ttEntails(expr(`${axioms} & ~HaveArrow0 & Shoot0 & WumpusAlive0`), expr('~HaveArrow1 & WumpusAlive1')));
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
});
