import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Action, PlanningProblem, goalTest, airCargo, spareTire, threeBlockTower, simpleBlocksWorld, haveCakeAndEatCakeToo,
  shoppingProblem, socksAndShoes, blocksWorld, doubleTennisProblem, ForwardPlan, BackwardPlan, Graph, GraphPlan,
  linearize, Linearize, CSPlan, SATPlan, satPlan, dpllSatisfiable, PartialOrderPlanner, HLA, AngelicHLA, AngelicNode,
  RealWorldPlanningProblem, jobShopProblem, goToSFO,
} from '../planning.js';

const factories = { airCargo, spareTire, threeBlockTower, simpleBlocksWorld, haveCakeAndEatCakeToo, shoppingProblem,
  socksAndShoes };

/** Execute a plan of ground actions on a fresh problem and check that it reaches the goals. */
function reachesGoal(factory, plan) {
  const p = factory();
  for (const a of plan) p.act(String(a));
  return p.goalTest();
}

test('Action substitutes, checks and applies (Section 11.1)', () => {
  const a = new Action('Load(c, p, a)', 'At(c, a) & At(p, a) & Cargo(c) & Plane(p) & Airport(a)', 'In(c, p) & ~At(c, a)');
  const args = ['C1', 'P1', 'SFO'];
  assert.equal(a.substitute('Load(c, p, a)', args), 'Load(C1, P1, SFO)');
  const state = ['At(C1, SFO)', 'At(C2, JFK)', 'At(P1, SFO)', 'At(P2, JFK)', 'Cargo(C1)', 'Cargo(C2)', 'Plane(P1)',
    'Plane(P2)', 'Airport(SFO)', 'Airport(JFK)'];
  assert.ok(a.checkPrecond(state, args));
  const next = a.act(state, args);
  assert.ok(next.includes('In(C1, P1)') && next.includes('NotAt(C1, SFO)') && !next.includes('At(C1, SFO)'));
  assert.ok(!a.checkPrecond(next, args));
});

test('the problems of the chapter are solved by their book plans (Figures 11.1-11.3, 11.12)', () => {
  assert.ok(!airCargo().goalTest());
  assert.ok(reachesGoal(airCargo, ['Load(C1 , P1, SFO)', 'Fly(P1, SFO, JFK)', 'Unload(C1, P1, JFK)',
    'Load(C2, P2, JFK)', 'Fly(P2, JFK, SFO)', 'Unload(C2, P2, SFO)']));
  assert.ok(reachesGoal(spareTire, ['Remove(Flat, Axle)', 'Remove(Spare, Trunk)', 'PutOn(Spare, Axle)']));
  assert.throws(() => reachesGoal(spareTire, ['PutOn(Spare, Axle)']));
  assert.ok(reachesGoal(threeBlockTower, ['MoveToTable(C, A)', 'Move(B, Table, C)', 'Move(A, Table, B)']));
  assert.ok(reachesGoal(simpleBlocksWorld, ['ToTable(A, B)', 'FromTable(B, A)', 'FromTable(C, B)']));
  assert.ok(reachesGoal(haveCakeAndEatCakeToo, ['Eat(Cake)', 'Bake(Cake)']));
  assert.ok(reachesGoal(shoppingProblem, ['Go(Home, HW)', 'Buy(Drill, HW)', 'Go(HW, SM)', 'Buy(Banana, SM)', 'Buy(Milk, SM)']));
  assert.ok(reachesGoal(() => blocksWorld('On(A, Table) & On(B, A) & Clear(B)', 'On(A, B)', ['A', 'B']),
    ['MoveToTable(B, A)', 'Move(A, Table, B)']));
});

test('doubleTennisProblem (Figure 18.1) is solved by the joint plan of Figure 18.2', () => {
  // A goes to the right baseline and hits the ball, while B stays at the right net
  const p = doubleTennisProblem();
  assert.ok(!goalTest(p.goals, p.initial));
  p.act('Go(A, RightBaseLine, LeftBaseLine)');
  assert.ok(!goalTest(p.goals, p.initial));
  p.act('Hit(A, Ball, RightBaseLine)');
  assert.ok(goalTest(p.goals, p.initial) && p.goalTest());
});

test('expandActions and expandFluents ground the schemas over the objects', () => {
  const counts = (f) => [f().expandActions().length, f().expandFluents().length];
  assert.deepEqual(counts(spareTire), [9, 10]);
  assert.deepEqual(counts(airCargo), [20, 18]);
  assert.deepEqual(counts(haveCakeAndEatCakeToo), [2, 2]);
  assert.deepEqual(counts(socksAndShoes), [4, 4]);
  assert.deepEqual(counts(simpleBlocksWorld), [12, 12]);
  assert.deepEqual(counts(threeBlockTower), [18, 16]);
  assert.deepEqual(counts(shoppingProblem), [12, 20]);
});

test('ForwardPlan with A* and the ignore-delete-lists heuristic (Sections 11.2.1, 11.3)', () => {
  for (const [f, n] of [[spareTire, 3], [haveCakeAndEatCakeToo, 2], [threeBlockTower, 3], [simpleBlocksWorld, 3],
    [airCargo, 6]]) {
    const plan = new ForwardPlan(f()).search();
    assert.equal(plan.length, n);
    assert.ok(reachesGoal(f, plan));
  }
  // the relaxed cake problem is solved by eating; the relaxed spare tire drops the negative
  // precondition of PutOn, so h is the 3 actions of the real plan and stays admissible
  const cake = new ForwardPlan(haveCakeAndEatCakeToo());
  assert.equal(cake.h(cake.initial), 1);
  const tire = new ForwardPlan(spareTire());
  assert.equal(tire.h(tire.initial), 3);
  assert.equal(new BackwardPlan(spareTire()).h(spareTire().goals), 3);
  // h is 0 on a goal state, Infinity only when even the relaxed goal is unreachable
  assert.equal(tire.h(['At(Spare, Axle)', 'At(Flat, Ground)', 'Tire(Flat)', 'Tire(Spare)']), 0);
  assert.equal(new ForwardPlan(new PlanningProblem('Have(Cake)', 'Eaten(Pie)', [
    new Action('Eat(Cake)', 'Have(Cake)', 'Eaten(Cake) & ~Have(Cake)')])).h(['Have(Cake)']), Infinity);
});

test('BackwardPlan with A* (Section 11.2.2)', () => {
  for (const [f, n] of [[spareTire, 3], [haveCakeAndEatCakeToo, 2], [threeBlockTower, 3], [simpleBlocksWorld, 3]]) {
    const plan = new BackwardPlan(f()).search();
    assert.equal(plan.length, n);
    assert.ok(reachesGoal(f, [...plan].reverse()));
  }
});

test('Graph adds one level per expansion', () => {
  const g = new Graph(spareTire());
  g.expandGraph();
  assert.equal(g.levels.length, 2);
  assert.ok(g.levels[1].currentState.includes('At(Flat, Ground)'));
  assert.ok(g.levels[0].currentActionLinks.has('Remove(Flat, Axle)'));
});

test('GraphPlan (Figure 11.11) and Linearize', () => {
  const expect = { spareTire: ['Remove(Flat, Axle)', 'Remove(Spare, Trunk)', 'PutOn(Spare, Axle)'],
    haveCakeAndEatCakeToo: ['Eat(Cake)', 'Bake(Cake)'],
    airCargo: ['Load(C1, P1, SFO)', 'Load(C2, P2, JFK)', 'Fly(P1, SFO, JFK)', 'Fly(P2, JFK, SFO)', 'Unload(C1, P1, JFK)',
      'Unload(C2, P2, SFO)'],
    threeBlockTower: ['MoveToTable(C, A)', 'Move(B, Table, C)', 'Move(A, Table, B)'],
    simpleBlocksWorld: ['ToTable(A, B)', 'FromTable(B, A)', 'FromTable(C, B)'] };
  for (const [name, actions] of Object.entries(expect)) {
    const plan = linearize(new GraphPlan(factories[name]()).execute());
    for (const a of actions) assert.ok(plan.includes(a), `${name}: ${a} not in ${plan}`);
  }
  const shopping = linearize(new GraphPlan(shoppingProblem()).execute());
  for (const a of ['Buy(Drill, HW)', 'Buy(Banana, SM)', 'Buy(Milk, SM)']) assert.ok(shopping.includes(a));
  for (const name of ['spareTire', 'airCargo', 'socksAndShoes', 'haveCakeAndEatCakeToo']) {
    const order = new Linearize(factories[name]()).execute();
    assert.ok(reachesGoal(factories[name], order), `${name}: ${order}`);
  }
  // unsolvable: the cake cannot be eaten without having it
  assert.equal(new GraphPlan(new PlanningProblem('', 'Eaten(Cake)', [new Action('Eat(Cake)', 'Have(Cake)', 'Eaten(Cake)')])).execute(), null);
});

test('CSPlan (Section 11.2.3)', () => {
  for (const [f, n] of [[spareTire, 3], [haveCakeAndEatCakeToo, 2], [threeBlockTower, 3], [simpleBlocksWorld, 3]]) {
    const plan = CSPlan(f(), n);
    assert.equal(plan.length, n);
    assert.ok(reachesGoal(f, plan), String(plan));
  }
  assert.equal(CSPlan(spareTire(), 2), null);
  // plan length 0 admits only the empty plan, a solution iff the goal holds initially
  const solved = () => new PlanningProblem('Have(Cake)', 'Have(Cake)', haveCakeAndEatCakeToo().actions);
  assert.deepEqual(CSPlan(solved(), 3), []);
  assert.deepEqual(CSPlan(solved(), 0), []);
  assert.equal(CSPlan(spareTire(), 0), null);
});

test('dpllSatisfiable and satPlan on a small transition graph', () => {
  assert.deepEqual(dpllSatisfiable(2, [[1, 2], [-1], [-2, 1]]), null);
  const model = dpllSatisfiable(3, [[1, 2], [-1], [-2, 3]]);
  assert.ok(!model[1] && model[2] && model[3]);
  const t = new Map([['A', new Map([['Left', 'A'], ['Right', 'B']])], ['B', new Map([['Left', 'A'], ['Right', 'C']])],
    ['C', new Map([['Left', 'B'], ['Right', 'C']])]]);
  assert.equal(satPlan('A', t, (s) => s === 'C', 1), null);
  assert.deepEqual(satPlan('A', t, (s) => s === 'C', 2), ['Right', 'Right']);
  // t = 0 is tried: the empty plan, distinct from failure, when init is a goal
  assert.deepEqual(satPlan('A', t, (s) => s === 'A', 0), []);
  assert.deepEqual(satPlan('A', t, (s) => s === 'A', 2), []);
  assert.equal(satPlan('A', t, (s) => s === 'B', 0), null);
  assert.equal(satPlan('A', t, () => false, 3), null);
  // with several goal states the nearest one is reached
  assert.deepEqual(satPlan('A', t, (s) => s !== 'A', 2), ['Right']);
});

test('SATPlan (Section 11.2.3)', () => {
  for (const [f, n] of [[spareTire, 3], [haveCakeAndEatCakeToo, 2], [threeBlockTower, 3], [simpleBlocksWorld, 3]]) {
    const plan = SATPlan(f(), n);
    assert.equal(plan.length, n);
    assert.ok(reachesGoal(f, plan), String(plan));
  }
  assert.equal(SATPlan(spareTire(), 2), null);
  const solved = () => new PlanningProblem('Have(Cake)', 'Have(Cake)', haveCakeAndEatCakeToo().actions);
  assert.deepEqual(SATPlan(solved(), 0), []);
  assert.deepEqual(SATPlan(solved(), 2), []);
  assert.equal(SATPlan(spareTire(), 0), null);
});

test('PartialOrderPlanner selects the most constrained open precondition', () => {
  let pop = new PartialOrderPlanner(spareTire());
  let [G, act, achievers] = pop.findOpenPrecondition();
  assert.equal(G, 'At(Spare, Axle)');
  assert.equal(act, pop.finish);
  assert.equal(achievers[0].name, 'PutOn');
  pop = new PartialOrderPlanner(haveCakeAndEatCakeToo());
  [G, act, achievers] = pop.findOpenPrecondition();
  assert.equal(G, 'Eaten(Cake)');
  assert.equal(achievers[0].name, 'Eat');
  const edges = [['a', 'b'], ['a', 'c'], ['b', 'c'], ['b', 'd'], ['d', 'e'], ['e', 'c']];
  assert.ok(!pop.cyclic(edges));
  assert.ok(pop.cyclic([...edges, ['e', 'b']]));
});

test('PartialOrderPlanner finds valid partial-order plans (Section 11.2.4)', () => {
  const pop = new PartialOrderPlanner(socksAndShoes());
  assert.ok(pop.execute());
  const levels = pop.plan().map((level) => [...level].map((a) => a.name).sort());
  assert.deepEqual(levels, [['Start'], ['LeftSock', 'RightSock'], ['LeftShoe', 'RightShoe'], ['Finish']]);
  for (const [name, f] of Object.entries(factories)) {
    const planner = new PartialOrderPlanner(f());
    assert.ok(planner.execute(), name);
    const plan = planner.plan().flatMap((level) => [...level]).filter((a) => a.name !== 'Start' && a.name !== 'Finish');
    assert.ok(plan.length && reachesGoal(f, plan), name);
  }
});

test('jobShopProblem respects job order and resources (Figure 11.13)', () => {
  const p = jobShopProblem();
  assert.ok(!p.goalTest());
  assert.throws(() => jobShopProblem().act(jobShopProblem().jobs[0][1]));
  for (const job of [p.jobs[1][0], p.jobs[0][0], p.jobs[0][1], p.jobs[0][2], p.jobs[1][1], p.jobs[1][2]]) p.act(job);
  assert.ok(p.goalTest());
  assert.equal(p.resources.LugNuts, 460);
});

const library1 = {
  HLA: ['Go(Home,SFO)', 'Go(Home,SFO)', 'Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)', 'Taxi(Home, SFO)'],
  steps: [['Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)'], ['Taxi(Home, SFO)'], [], [], []],
  precond: [['At(Home) & Have(Car)'], ['At(Home)'], ['At(Home) & Have(Car)'], ['At(SFOLongTermParking)'], ['At(Home)']],
  effect: [['At(SFO) & ~At(Home)'], ['At(SFO) & ~At(Home) & ~Have(Cash)'], ['At(SFOLongTermParking) & ~At(Home)'],
    ['At(SFO) & ~At(LongTermParking)'], ['At(SFO) & ~At(Home) & ~Have(Cash)']],
};
const library2 = {
  HLA: ['Go(Home,SFO)', 'Go(Home,SFO)', 'Bus(Home, MetroStop)', 'Metro(MetroStop, SFO)', 'Metro(MetroStop, SFO)',
    'Metro1(MetroStop, SFO)', 'Metro2(MetroStop, SFO)', 'Taxi(Home, SFO)'],
  steps: [['Bus(Home, MetroStop)', 'Metro(MetroStop, SFO)'], ['Taxi(Home, SFO)'], [], ['Metro1(MetroStop, SFO)'],
    ['Metro2(MetroStop, SFO)'], [], [], []],
  precond: [['At(Home)'], ['At(Home)'], ['At(Home)'], ['At(MetroStop)'], ['At(MetroStop)'], ['At(MetroStop)'],
    ['At(MetroStop)'], ['At(Home) & Have(Cash)']],
  effect: [['At(SFO) & ~At(Home)'], ['At(SFO) & ~At(Home) & ~Have(Cash)'], ['At(MetroStop) & ~At(Home)'],
    ['At(SFO) & ~At(MetroStop)'], ['At(SFO) & ~At(MetroStop)'], ['At(SFO) & ~At(MetroStop)'], ['At(SFO) & ~At(MetroStop)'],
    ['At(SFO) & ~At(Home) & ~Have(Cash)']],
};
const goSFO = () => new HLA('Go(Home,SFO)', 'At(Home)', 'At(SFO) & ~At(Home)');
const names = (plan) => plan.map(String);

test('RealWorldPlanningProblem.refinements (Figure 11.4)', () => {
  const r = RealWorldPlanningProblem.refinements(goSFO(), library1);
  assert.deepEqual(r.map(names), [['Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)'], ['Taxi(Home, SFO)']]);
  assert.deepEqual(r[0][0].precond, ['At(Home)', 'Have(Car)']);
  assert.deepEqual(r[1][0].effect, ['At(SFO)', 'NotAt(Home)', 'NotHave(Cash)']);
});

test('RealWorldPlanningProblem.hierarchicalSearch (Figure 11.5)', () => {
  const prob = new RealWorldPlanningProblem('At(Home) & Have(Cash) & Have(Car)', 'At(SFO) & Have(Cash)', [goSFO()]);
  assert.deepEqual(names(RealWorldPlanningProblem.hierarchicalSearch(prob, library1)),
    ['Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)']);
  assert.deepEqual(names(RealWorldPlanningProblem.hierarchicalSearch(prob, library2)),
    ['Bus(Home, MetroStop)', 'Metro1(MetroStop, SFO)']);
  const [p, lib] = goToSFO();
  assert.deepEqual(names(RealWorldPlanningProblem.hierarchicalSearch(p, lib)), ['Taxi(Home, SFO)']);
  const recursive = { HLA: ['Walk()', 'Walk()', 'Step()'], steps: [['Step()', 'Walk()'], [], []],
    precond: [['At(Home)'], ['At(Home)'], ['At(Home)']], effect: [['At(Home)'], ['At(Home)'], ['At(Home)']] };
  const walk = new HLA('Walk()', 'At(Home)', 'At(Home)');
  assert.equal(RealWorldPlanningProblem.hierarchicalSearch(new RealWorldPlanningProblem('At(Home)', 'At(Mars)', [walk]),
    recursive, 8), null);
  // the goal holds at the start: the empty refinement of Walk is the plan
  assert.deepEqual(RealWorldPlanningProblem.hierarchicalSearch(new RealWorldPlanningProblem('At(Home)', 'At(Home)', [walk]),
    recursive, 8), []);
});

test('AngelicHLA descriptions and reachable sets (Section 11.4.3)', () => {
  assert.deepEqual(new AngelicHLA('Test', null, '$$A').effect, ['PosYesNotA']);
  assert.deepEqual(new AngelicHLA('h1', 'B', 'A & $-B').angelicAction().map((h) => h.effect), [['A', 'NotB'], ['A']]);
  assert.deepEqual(new AngelicHLA('h2', 'A', '$$A & $$C').angelicAction().map((h) => h.effect),
    [['A', 'C'], ['NotA', 'C'], ['C'], ['A', 'NotC'], ['NotA', 'NotC'], ['NotC'], ['A'], ['NotA'], [null]]);
  const h1 = new AngelicHLA('h1', 'B', '$+A & $-B '), h2 = new AngelicHLA('h2', 'A', '$$A & $$C');
  const problem = new RealWorldPlanningProblem('B', 'A', [new HLA('h1', 'B', 'A & ~B'), new HLA('h2', 'A', 'A & C')]);
  const plan = new AngelicNode(problem.initial, null, [h1, h2], [h1, h2]);
  const opt = RealWorldPlanningProblem.reachOpt(problem.initial, plan);
  assert.deepEqual(opt[1], [['A', 'NotB'], ['NotB'], ['B', 'A'], ['B']]);
  assert.ok(problem.intersectsGoal(opt).length);
  assert.ok(RealWorldPlanningProblem.isPrimitive(new AngelicNode('At(Home)', null, [new HLA('Taxi(Home,SFO)')]), library1));
  assert.ok(!RealWorldPlanningProblem.isPrimitive(new AngelicNode('At(Home)', null, [goSFO()]), library1));
});

test('RealWorldPlanningProblem.angelicSearch (Figure 11.8)', () => {
  const prob = new RealWorldPlanningProblem('At(Home) & Have(Cash) & Have(Car)', 'At(SFO) & Have(Cash)', [goSFO()]);
  const initialPlan = () => [new AngelicNode(prob.initial, null,
    [new AngelicHLA('Go(Home, SFO)', 'At(Home)', '$+At(SFO) & $-At(Home)')],
    [new AngelicHLA('Go(Home, SFO)', 'At(Home)', '$+At(SFO) & ~At(Home)')])];
  const plans = initialPlan();
  assert.ok(!RealWorldPlanningProblem.makingProgress(plans[0], plans));
  assert.deepEqual(names(RealWorldPlanningProblem.angelicSearch(prob, library1, initialPlan())),
    ['Drive(Home, SFOLongTermParking)', 'Shuttle(SFOLongTermParking, SFO)']);
  assert.deepEqual(names(RealWorldPlanningProblem.angelicSearch(prob, library2, initialPlan())),
    ['Bus(Home, MetroStop)', 'Metro1(MetroStop, SFO)']);
});

test('edge cases: goals already true, no actions, unsolvable problems', () => {
  const done = new PlanningProblem('Have(Cake)', 'Have(Cake)', [new Action('Eat(Cake)', 'Have(Cake)', 'Eaten(Cake) & ~Have(Cake)')]);
  assert.ok(done.goalTest());
  assert.deepEqual(new ForwardPlan(done).search(), []);
  const stuck = () => new PlanningProblem('Have(Cake)', 'Eaten(Pie)', [new Action('Eat(Cake)', 'Have(Cake)', 'Eaten(Cake) & ~Have(Cake)')]);
  assert.equal(new ForwardPlan(stuck()).search(), null);
  assert.equal(new GraphPlan(stuck()).execute(), null);
  const none = new PlanningProblem('A', 'B', []);
  assert.deepEqual(none.expandActions(), []);
  assert.equal(new ForwardPlan(none).search(), null);
  assert.throws(() => none.act('Fly(P1, SFO, JFK)'), /Action 'Fly' not found/);
  assert.throws(() => spareTire().act('PutOn(Spare, Axle)'), /pre-conditions not satisfied/);
  assert.equal(goalTest(['A'], ['A', 'B']), true);
  assert.equal(goalTest([], ['A']), true);
});

/** The problem of factory with its goals as the initial state. */
const solvedVersion = (factory) => {
  const p = factory();
  return new PlanningProblem(p.goals, p.goals, p.actions, p.domain);
};

/** A plan of the partial-order planner as a list of actions, without Start and Finish. */
const popPlan = (problem) => {
  const planner = new PartialOrderPlanner(problem);
  if (!planner.execute()) return null;
  return planner.plan().flatMap((level) => [...level]).map(String).filter((a) => a !== 'Start' && a !== 'Finish');
};

test('planning edge cases: the problems of the chapter with their goals already true', () => {
  for (const f of [airCargo, spareTire, threeBlockTower, simpleBlocksWorld]) {
    const p = solvedVersion(f);
    assert.ok(p.goalTest(), f.name);
    const solution = new GraphPlan(solvedVersion(f)).execute();
    assert.equal(solution[0].length, 1, f.name); // level 0 holds only persistence actions
    assert.deepEqual(linearize(solution), [], f.name);
    assert.deepEqual(new Linearize(solvedVersion(f)).execute(), [], f.name);
    assert.deepEqual(new ForwardPlan(solvedVersion(f)).search(), [], f.name);
    assert.deepEqual(new BackwardPlan(solvedVersion(f)).search(), [], f.name);
    assert.deepEqual(popPlan(solvedVersion(f)), [], f.name);
    assert.deepEqual(CSPlan(solvedVersion(f), 2), [], f.name);
    assert.deepEqual(SATPlan(solvedVersion(f), 2), [], f.name);
    const forward = new ForwardPlan(solvedVersion(f));
    assert.equal(forward.h(forward.initial), 0, f.name);
  }
});

test('planning edge cases: goals that no plan reaches', () => {
  // the cargo cannot fly, the tires cannot go back to the trunk, the table is not a block
  const grounded = () => {
    const p = airCargo();
    return new PlanningProblem(p.initial, p.goals, p.actions.filter((a) => a.name !== 'Fly'));
  };
  const trunk = () => {
    const p = spareTire();
    return new PlanningProblem(p.initial, 'At(Spare, Trunk) & At(Flat, Trunk)', p.actions);
  };
  const table = () => {
    const p = threeBlockTower();
    return new PlanningProblem(p.initial, 'On(Table, A)', p.actions);
  };
  for (const f of [grounded, trunk, table]) {
    assert.equal(new GraphPlan(f()).execute(), null, f.name);
    assert.equal(new Linearize(f()).execute(), null, f.name);
    assert.equal(new ForwardPlan(f()).search(), null, f.name);
    assert.equal(new BackwardPlan(f()).search(), null, f.name);
    const forward = new ForwardPlan(f());
    assert.equal(forward.h(forward.initial), Infinity, f.name);
  }
  for (const f of [trunk, table]) {
    assert.equal(CSPlan(f(), 2), null, f.name);
    assert.equal(SATPlan(f(), 3), null, f.name);
  }
  const pop = new PartialOrderPlanner(trunk());
  pop.maxPlanActions = 3;
  assert.equal(pop.execute(), null);
  assert.deepEqual(linearize([[]]), []);
});

test('planning edge cases: doubles tennis with the goal already true, or out of reach', () => {
  const p = doubleTennisProblem();
  const done = new PlanningProblem(['Returned(Ball)', 'At(A, LeftNet)', 'At(B, RightNet)', 'Partner(A, B)'], p.goals, p.actions);
  assert.ok(goalTest(done.goals, done.initial));
  // without the approaching ball no Hit is ever applicable, so no reachable state returns it
  const still = new PlanningProblem('At(A, LeftBaseLine) & At(B, RightNet) & Partner(A, B) & Partner(B, A)', p.goals, p.actions);
  const actions = still.expandActions(), seen = new Set(), stateKeyOf = (s) => [...s].sort().join(' & ');
  let frontier = [still.initial];
  while (frontier.length) {
    const next = [];
    for (const state of frontier) {
      if (seen.has(stateKeyOf(state))) continue;
      seen.add(stateKeyOf(state));
      assert.ok(!goalTest(still.goals, state));
      for (const a of actions) if (a.checkPrecond(state, a.args)) next.push(a.act(state, a.args));
    }
    frontier = next;
  }
  assert.ok(seen.size > 1);
});

test('hierarchical planning edge cases: empty libraries, unknown HLAs, goals true or out of reach', () => {
  const empty = { HLA: [], steps: [], precond: [], effect: [] };
  assert.deepEqual(RealWorldPlanningProblem.refinements(goSFO(), empty), []);
  assert.deepEqual(RealWorldPlanningProblem.refinements(new HLA('Fly(Home, Mars)'), library1), []);
  // a library where Go may also be refined into the empty plan
  const lib = { HLA: [...library1.HLA, 'Go(Home,SFO)'], steps: [...library1.steps, []],
    precond: [...library1.precond, ['At(Home)']], effect: [...library1.effect, ['At(Home)']] };
  const problem = (goal) => new RealWorldPlanningProblem('At(Home) & Have(Cash) & Have(Car)', goal, [goSFO()]);
  const initialPlan = (prob) => [new AngelicNode(prob.initial, null,
    [new AngelicHLA('Go(Home, SFO)', 'At(Home)', '$+At(SFO) & $-At(Home)')],
    [new AngelicHLA('Go(Home, SFO)', 'At(Home)', '$+At(SFO) & ~At(Home)')])];
  const home = problem('At(Home)'), mars = problem('At(Mars)');
  assert.deepEqual(RealWorldPlanningProblem.hierarchicalSearch(home, lib), []);
  assert.deepEqual(RealWorldPlanningProblem.angelicSearch(home, lib, initialPlan(home)), []);
  // without the empty refinement every plan leaves home, so none achieves At(Home)
  assert.equal(RealWorldPlanningProblem.angelicSearch(home, library1, initialPlan(home)), null);
  assert.equal(RealWorldPlanningProblem.hierarchicalSearch(mars, lib), null);
  assert.equal(RealWorldPlanningProblem.angelicSearch(mars, lib, initialPlan(mars)), null);
});

test('job-shop edge cases: no jobs, a single job, not enough resources', () => {
  const engine = () => new HLA('AddEngine1', '~Has(C1, E1)', 'Has(C1, E1)', 30, {}, { EngineHoists: 1 });
  const none = new RealWorldPlanningProblem('Car(C1)', 'Car(C1)', [], [], {});
  assert.ok(none.goalTest());
  assert.throws(() => none.act(engine()), /not found/);
  const e = engine();
  const one = new RealWorldPlanningProblem('~Has(C1, E1)', 'Has(C1, E1)', [e], [[e]], { EngineHoists: 1 });
  assert.ok(!one.goalTest());
  one.act(e);
  assert.ok(one.goalTest());
  const f = engine();
  const noHoist = new RealWorldPlanningProblem('~Has(C1, E1)', 'Has(C1, E1)', [f], [[f]], { EngineHoists: 0 });
  assert.throws(() => noHoist.act(f), /Not enough usable resources/);
  const nuts = new HLA('AddWheels1', '~Has(C1, W1)', 'Has(C1, W1)', 30, { LugNuts: 20 }, { WheelStations: 1 });
  const fewNuts = new RealWorldPlanningProblem('~Has(C1, W1)', 'Has(C1, W1)', [nuts], [[nuts]], { WheelStations: 1, LugNuts: 10 });
  assert.throws(() => fewNuts.act(nuts), /Not enough consumable resources/);
  assert.ok(!fewNuts.goalTest());
});
