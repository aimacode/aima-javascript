import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seed, Agent, Thing, Environment, XYEnvironment, Direction, Wall, Obstacle, Dirt,
  VacuumEnvironment, TrivialVacuumEnvironment, TableDrivenAgentProgram, RandomAgentProgram,
  SimpleReflexAgentProgram, ModelBasedReflexAgentProgram, RandomVacuumAgent, TableDrivenVacuumAgent,
  ReflexVacuumAgent, ModelBasedVacuumAgent, compareAgents, locA, locB, ruleMatch, mulberry32, PolygonObstacle,
  PolygonWorld,
} from '../agents.js';

const allClean = { '0,0': 'Clean', '1,0': 'Clean' };

function dirtyWorld(agent, location = locA) {
  const env = new TrivialVacuumEnvironment();
  env.status = { [locA]: 'Dirty', [locB]: 'Dirty' };
  env.addThing(agent, location);
  return env;
}

test('TableDrivenAgentProgram follows the percept sequence', () => {
  const table = new Map([
    [JSON.stringify([[locB, 'Dirty']]), 'Suck'],
    [JSON.stringify([[locB, 'Dirty'], [locB, 'Clean']]), 'Left'],
    [JSON.stringify([[locB, 'Dirty'], [locB, 'Clean'], [locA, 'Dirty']]), 'Suck'],
  ]);
  const env = dirtyWorld(new Agent(TableDrivenAgentProgram(table)), locB);
  env.run(1);
  assert.deepEqual(env.status, { '0,0': 'Dirty', '1,0': 'Clean' });
  env.run(1);
  assert.deepEqual(env.status, { '0,0': 'Dirty', '1,0': 'Clean' });
  env.run(1);
  assert.deepEqual(env.status, allClean);
  // a sequence that is not in the table gives no action
  assert.equal(TableDrivenAgentProgram(table)([locA, 'Clean']), null);
});

test('TableDrivenVacuumAgent cleans both squares', () => {
  const env = dirtyWorld(TableDrivenVacuumAgent());
  env.run(3);
  assert.deepEqual(env.status, allClean);
  assert.equal(env.agents[0].performance, 19);
});

test('ReflexVacuumAgent (Figure 2.8)', () => {
  const a = ReflexVacuumAgent();
  assert.equal(a.program([locA, 'Clean']), 'Right');
  assert.equal(a.program([locB, 'Clean']), 'Left');
  assert.equal(a.program([locA, 'Dirty']), 'Suck');
  const env = dirtyWorld(ReflexVacuumAgent());
  env.run(3);
  assert.deepEqual(env.status, allClean);
  assert.equal(env.agents[0].performance, 19);
});

test('RandomAgentProgram and RandomVacuumAgent eventually clean', () => {
  seed(1);
  const program = RandomAgentProgram(['Right', 'Left', 'Suck', 'NoOp']);
  for (let i = 0; i < 20; i++) assert.ok(['Right', 'Left', 'Suck', 'NoOp'].includes(program(null)));
  for (const agent of [new Agent(program), RandomVacuumAgent()]) {
    const env = dirtyWorld(agent);
    env.run();
    assert.deepEqual(env.status, allClean);
  }
});

test('SimpleReflexAgentProgram (Figure 2.10) acts on the matching rule', () => {
  const rules = [
    { matches: (s) => s.status === 'Dirty', action: 'Suck' },
    { matches: (s) => s.location === 'A', action: 'Right' },
    { matches: (s) => s.location === 'B', action: 'Left' },
  ];
  const program = SimpleReflexAgentProgram(rules, ([location, status]) => ({ location, status }));
  assert.equal(program(['A', 'Dirty']), 'Suck');
  assert.equal(program(['A', 'Clean']), 'Right');
  assert.equal(program(['B', 'Clean']), 'Left');
});

test('ModelBasedReflexAgentProgram (Figure 2.12) updates its state with the last action', () => {
  const seen = [];
  const update = (state, action, percept, model) => {
    seen.push(action);
    const s = { ...(state ?? model), [percept[0]]: percept[1], at: percept[0] };
    return s;
  };
  const rules = [
    { matches: (s) => s.A === 'Clean' && s.B === 'Clean', action: 'NoOp' },
    { matches: (s) => s[s.at] === 'Dirty', action: 'Suck' },
    { matches: (s) => s.at === 'A', action: 'Right' },
    { matches: (s) => s.at === 'B', action: 'Left' },
  ];
  const program = ModelBasedReflexAgentProgram(rules, update, { A: null, B: null });
  assert.equal(program(['A', 'Dirty']), 'Suck');
  assert.equal(program(['A', 'Clean']), 'Right');
  assert.equal(program(['B', 'Clean']), 'NoOp');
  assert.deepEqual(seen, [null, 'Suck', 'Right']);
});

test('ModelBasedVacuumAgent stops when both squares are clean', () => {
  const env = dirtyWorld(ModelBasedVacuumAgent());
  env.run(10);
  assert.deepEqual(env.status, allClean);
  assert.equal(env.agents[0].performance, 19);
});

test('Environment.run is the environment simulator', () => {
  class Counter extends Environment {
    percept(agent) { return this.things.length; }
    executeAction(agent, action) { agent.performance += action; if (agent.performance >= 5) agent.alive = false; }
  }
  const env = new Counter();
  const agent = new Agent((n) => n);
  env.addThing(new Thing(), 0);
  env.addThing(agent, 0);
  assert.equal(env.agents.length, 1);
  assert.equal(env.things.length, 2);
  env.run(100);
  // 2 per step until the agent dies after the third step
  assert.equal(agent.performance, 6);
  assert.ok(env.isDone());
  assert.equal(env.listThingsAt(0, Agent).length, 1);
  env.deleteThing(agent);
  assert.equal(env.agents.length, 0);
});

test('Agent requires a program', () => {
  assert.throws(() => new Agent());
  assert.equal(new Agent((p) => p).program(5), 5);
});

test('Direction turns and moves', () => {
  const d = new Direction(Direction.R);
  assert.equal(d.add(Direction.L).direction, 'up');
  assert.equal(d.add(Direction.R).direction, 'down');
  assert.deepEqual(new Direction('up').moveForward([0, 0]), [0, -1]);
  assert.deepEqual(new Direction('left').moveForward([1, 0]), [0, 0]);
});

test('XYEnvironment moves, bumps and perceives nearby things', () => {
  seed(2);
  const env = new XYEnvironment(5, 5);
  const agent = new Agent(() => 'Forward');
  agent.direction = new Direction(Direction.R);
  env.addThing(agent, [1, 1]);
  env.addThing(new Obstacle(), [3, 1]);
  env.step();
  assert.deepEqual(agent.location, [2, 1]);
  env.step();
  assert.ok(agent.bump);
  assert.deepEqual(agent.location, [2, 1]);
  assert.equal(env.percept(agent).length, 2);
  env.addThing(new Thing(), [7, 7]);
  assert.equal(env.things.length, 2);
  const loc = env.defaultLocation(new Thing());
  assert.ok(env.isInbounds(loc) && !env.someThingsAt(loc, Obstacle));
});

test('VacuumEnvironment and TrivialVacuumEnvironment (vacuum world)', () => {
  const env = new VacuumEnvironment(5, 5);
  assert.ok(env.someThingsAt([0, 2], Wall) && env.someThingsAt([4, 4], Wall));
  const actions = ['Forward', 'Suck', 'Forward', 'Forward'];
  const percepts = [];
  const agent = new Agent((p) => { percepts.push(p); return actions.shift() ?? 'NoOp'; });
  agent.direction = new Direction(Direction.R);
  env.addThing(agent, [1, 1]);
  env.addThing(new Dirt(), [2, 1]);
  env.run(5);
  assert.deepEqual(percepts, [['Clean', 'None'], ['Dirty', 'None'], ['Clean', 'None'], ['Clean', 'None'], ['Clean', 'Bump']]);
  assert.equal(agent.performance, 100 - 4);
  assert.equal(env.listThingsAt([2, 1], Dirt).length, 0);

  seed(3);
  const trivial = new TrivialVacuumEnvironment();
  trivial.addThing(ModelBasedVacuumAgent());
  assert.ok([locA, locB].includes(trivial.agents[0].location));
  trivial.run();
  assert.deepEqual(trivial.status, allClean);
});

test('compareAgents: the model-based agent beats the reflex one', () => {
  seed(4);
  const [[, model], [, reflex]] = compareAgents(() => new TrivialVacuumEnvironment(),
    [ModelBasedVacuumAgent, ReflexVacuumAgent], 10, 100);
  assert.ok(model > reflex);
});

test('agents edge cases: empty table, clean world, no steps, no agents', () => {
  assert.equal(TableDrivenAgentProgram(new Map())([locA, 'Dirty']), null);
  // no matching rule: ruleMatch gives null and the reflex program has no action to take
  assert.equal(ruleMatch('x', []), null);
  assert.equal(SimpleReflexAgentProgram([], (p) => p)('x'), null);
  const onlyDirty = [{ matches: (s) => s.status === 'Dirty', action: 'Suck' }];
  assert.equal(SimpleReflexAgentProgram(onlyDirty, ([, status]) => ({ status }))([locA, 'Clean']), null);
  // the model-based program takes no action and passes null as the last action
  const seen = [];
  const update = (state, action, percept) => { seen.push(action); return { status: percept[1] }; };
  const model = ModelBasedReflexAgentProgram(onlyDirty, update, {});
  assert.equal(model([locA, 'Clean']), null);
  assert.equal(model([locA, 'Dirty']), 'Suck');
  assert.equal(model([locA, 'Clean']), null);
  assert.deepEqual(seen, [null, null, 'Suck']);
  assert.equal(RandomAgentProgram(['NoOp'])(null), 'NoOp');
  assert.equal(RandomAgentProgram([])(null), null);
  // the table of Figure 2.3 has no row for these sequences, so the agent takes no action
  const table = TableDrivenVacuumAgent().program;
  assert.equal(table([locA, 'Clean']), 'Right');
  assert.equal(table([locB, 'Clean']), null);
  const unknown = TableDrivenVacuumAgent().program;
  assert.equal(unknown(['C', 'Dirty']), null);
  const clean = (agent) => {
    const env = new TrivialVacuumEnvironment();
    env.status = { ...allClean };
    env.addThing(agent, locA);
    return env;
  };
  // in a clean world the reflex agent only pays for moving, the model-based one stops
  const reflex = clean(ReflexVacuumAgent());
  reflex.run(4);
  assert.equal(reflex.agents[0].performance, -4);
  const modelBased = clean(ModelBasedVacuumAgent());
  modelBased.run(4);
  assert.equal(modelBased.agents[0].performance, -1);
  // the table-driven agent moves once, then finds no row and stays where it is
  const tableDriven = clean(TableDrivenVacuumAgent());
  tableDriven.run(4);
  assert.equal(tableDriven.agents[0].performance, -1);
  assert.deepEqual(tableDriven.agents[0].location, locB);
  assert.deepEqual(tableDriven.status, allClean);
  // zero steps change nothing, an environment without agents is done
  const idle = dirtyWorld(ReflexVacuumAgent());
  idle.run(0);
  assert.deepEqual(idle.status, { '0,0': 'Dirty', '1,0': 'Dirty' });
  assert.equal(idle.agents[0].performance, 0);
  assert.ok(new TrivialVacuumEnvironment().isDone());
  // a single environment and a single agent factory
  seed(5);
  const [[, score]] = compareAgents(() => new TrivialVacuumEnvironment(), [ModelBasedVacuumAgent], 1, 10);
  assert.ok([-1, 9, 19].includes(score));
});

test('PolygonObstacle and PolygonWorld (exercise 4.12)', () => {
  const near = (a, b) => Math.abs(a - b) <= 1e-9;
  const square = new PolygonObstacle([[1, 1], [3, 1], [3, 3], [1, 3]]);
  assert.ok(square.contains([2, 2]) && !square.contains([1, 2]) && !square.contains([4, 2]));
  assert.ok(near(square.entry([0, 2], [4, 2]), 0.25));
  assert.equal(square.entry([1, 1], [3, 1]), null);
  assert.equal(square.entry([0, 0], [1, 1]), null);
  // the same square with the vertices clockwise
  assert.ok(near(new PolygonObstacle([[1, 1], [1, 3], [3, 3], [3, 1]]).entry([0, 2], [4, 2]), 0.25));
  const world = new PolygonWorld([[[1, 1], [3, 1], [3, 3], [1, 3]]], [4, 2], { rand: mulberry32(1) });
  const agent = new Agent(() => null);
  world.addThing(agent, [0, 2]);
  assert.deepEqual(world.percept(agent).sort((a, b) => a[1] - b[1]), [[1, -1], [1, 1]]);
  world.executeAction(agent, [4, 0]); // stopped by the square
  assert.ok(near(agent.location[0], 1) && near(agent.location[1], 2) && near(agent.performance, -1));
  agent.location = [4, 2];
  world.executeAction(agent, [0, 0]); // at the goal: reward and teleport
  assert.equal(world.goalsReached, 1);
  assert.ok(near(agent.performance, 999));
  assert.ok(!square.contains(agent.location) && (agent.location[0] !== 4 || agent.location[1] !== 2));
  // away from the goal the zero vector does nothing
  const before = [...agent.location];
  world.executeAction(agent, [0, 0]);
  assert.deepEqual(agent.location, before);
  assert.equal(world.goalsReached, 1);
});
