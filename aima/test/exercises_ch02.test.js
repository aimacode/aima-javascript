import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, seed, sameLocation, Agent, Direction, Obstacle, Wall, Dirt, VacuumEnvironment,
  TrivialVacuumEnvironment, ReflexVacuumAgent, RandomVacuumAgent, ModelBasedVacuumAgent, locA, locB,
} from '../agents.js';

// Exercise tests of chapter 2 (Intelligent Agents).

/** The two-square world scored as in section 2.2.1: one point per clean square at each
 * time step, minus movePenalty per Left or Right. It records the status after each step. */
class ScoredVacuumEnvironment extends TrivialVacuumEnvironment {
  constructor(status, movePenalty = 0) {
    super();
    this.status = { [locA]: status[0], [locB]: status[1] };
    this.movePenalty = movePenalty;
    this.history = [];
  }
  executeAction(agent, action) {
    if (action === 'Right' || action === 'Left') { agent.location = action === 'Right' ? locB : locA; agent.performance -= this.movePenalty; }
    else if (action === 'Suck') this.status[agent.location] = 'Clean';
    agent.performance += Object.values(this.status).filter((s) => s === 'Clean').length;
    this.history.push({ ...this.status, at: agent.location, action });
  }
}

/** The 8 initial configurations: agent location, status of A and of B. */
const configurations = [];
for (const at of [locA, locB]) for (const a of ['Clean', 'Dirty']) for (const b of ['Clean', 'Dirty']) configurations.push([at, a, b]);

function run(agent, [at, a, b], steps, movePenalty = 0) {
  const env = new ScoredVacuumEnvironment([a, b], movePenalty);
  env.addThing(agent, at);
  env.run(steps);
  return env;
}

/** The score of an action sequence in the world model, computed without the environment. */
function simulate([at, a, b], actions, movePenalty = 0) {
  let loc = at === locA ? 'A' : 'B', dirt = { A: a === 'Dirty', B: b === 'Dirty' }, score = 0;
  for (const act of actions) {
    if (act === 'Suck') dirt[loc] = false;
    else if (act === 'Left' || act === 'Right') { loc = act === 'Left' ? 'A' : 'B'; score -= movePenalty; }
    score += !dirt.A + !dirt.B;
  }
  return score;
}

// 2-Intelligent-Agent/ex_2
test('ch02_ex2: the reflex vacuum agent scores the best possible', () => {
  const T = 5, acts = ['Left', 'Right', 'Suck', 'NoOp'];
  for (const config of configurations) {
    let best = -Infinity;
    for (let code = 0; code < acts.length ** T; code++) {
      const seq = Array.from({ length: T }, (_, i) => acts[Math.floor(code / acts.length ** i) % acts.length]);
      best = Math.max(best, simulate(config, seq));
    }
    assert.equal(run(ReflexVacuumAgent(), config, T).agents[0].performance, best, String(config));
  }
  // over 1000 steps, starting in A, as in the community answer
  for (const [a, b, expected] of [['Clean', 'Clean', 2000], ['Dirty', 'Clean', 2000], ['Clean', 'Dirty', 1999], ['Dirty', 'Dirty', 1998]]) {
    assert.equal(run(ReflexVacuumAgent(), [locA, a, b], 1000).agents[0].performance, expected);
  }
  // going to B first when both are dirty scores 1996, as in the community answer
  const plan = ['Right', 'Suck', 'Left', 'Suck'];
  assert.equal(run(new Agent(() => plan.shift() ?? 'NoOp'), [locA, 'Dirty', 'Dirty'], 1000).agents[0].performance, 1996);
});

// 2-Intelligent-Agent/ex_11
test('ch02_ex11: the score is the sum of clean squares over the recorded history', () => {
  seed(11);
  for (const factory of [ReflexVacuumAgent, RandomVacuumAgent]) {
    for (const config of configurations) {
      const env = run(factory(), config, 30);
      assert.equal(env.history.length, 30);
      const recomputed = env.history.reduce((sum, h) => sum + (h[locA] === 'Clean') + (h[locB] === 'Clean'), 0);
      assert.equal(env.agents[0].performance, recomputed);
      assert.equal(simulate(config, env.history.map((h) => h.action)), recomputed);
    }
  }
  // the reflex agent averages 1999.25 over the 8 configurations, as in the community answer
  const scores = configurations.map((config) => run(ReflexVacuumAgent(), config, 1000).agents[0].performance);
  assert.equal(scores.reduce((a, b) => a + b) / 8, 1999.25);
});

// 2-Intelligent-Agent/ex_12
test('ch02_ex12: the reflex agent over the 8 initial configurations', () => {
  const T = 20, scores = [];
  for (const config of configurations) {
    const env = run(ReflexVacuumAgent(), config, T);
    assert.deepEqual(env.status, { [locA]: 'Clean', [locB]: 'Clean' });
    // the agent's actions replayed in the world model give the same score
    assert.equal(simulate(config, env.history.map((h) => h.action)), env.agents[0].performance);
    scores.push(env.agents[0].performance);
  }
  // one point lost per step with dirt: 0 + 1 + 0 + 2 on each side, so the mean is 2T - 6/8
  assert.equal(scores.reduce((a, b) => a + b) / scores.length, 2 * T - 0.75);
  assert.equal(scores.filter((s) => s === 2 * T).length, 4);
  // over 1000 steps, configurations ordered by status of A, status of B, location; as in the community answer
  const ordered = [];
  for (const a of ['Clean', 'Dirty']) for (const b of ['Clean', 'Dirty']) for (const at of [locA, locB]) ordered.push([at, a, b]);
  const long = ordered.map((config) => run(ReflexVacuumAgent(), config, 1000).agents[0].performance);
  assert.deepEqual(long, [2000, 2000, 1999, 2000, 2000, 1999, 1998, 1998]);
  assert.equal(long.reduce((a, b) => a + b) / 8, 1999.25);
});

// 2-Intelligent-Agent/ex_13
test('ch02_ex13: with a move penalty the model-based agent stops and does better', () => {
  const T = 20;
  for (const config of configurations) {
    const model = run(ModelBasedVacuumAgent(), config, T, 1), reflex = run(ReflexVacuumAgent(), config, T, 1);
    assert.ok(model.agents[0].performance >= reflex.agents[0].performance);
    // within 4 steps it has seen both squares clean, and from then on it stays put
    const stop = model.history.findIndex((h) => h.action === 'NoOp');
    assert.ok(stop >= 1 && stop < 4);
    assert.equal(model.history[stop - 1][locA], 'Clean');
    assert.equal(model.history[stop - 1][locB], 'Clean');
    assert.ok(model.history.slice(stop).every((h) => h.action === 'NoOp' && sameLocation(h.at, model.history[stop].at)));
  }
  // the reflex agent keeps paying for moves
  assert.ok(run(ReflexVacuumAgent(), [locA, 'Clean', 'Clean'], T, 1).agents[0].performance < 2 * T - 5);
});

/** A walled room with the given obstacles and dirt; the agent starts at [1, 1] facing right. */
function room(size, obstacles, dirt, program) {
  const env = new VacuumEnvironment(size, size);
  for (const o of obstacles) env.addThing(new Obstacle(), o);
  for (const d of dirt) env.addThing(new Dirt(), d);
  const agent = new Agent(program);
  agent.direction = new Direction(Direction.R);
  env.addThing(agent, [1, 1]);
  return [env, agent];
}

/** A reflex agent that sucks, and otherwise moves forward or turns at random. */
function randomizedReflex(rng) {
  return ([dirt, bump]) => {
    if (dirt === 'Dirty') return 'Suck';
    const r = rng();
    if (bump === 'Bump') return r < 0.5 ? 'TurnLeft' : 'TurnRight';
    return r < 0.7 ? 'Forward' : r < 0.85 ? 'TurnLeft' : 'TurnRight';
  };
}

// 2-Intelligent-Agent/ex_14
test('ch02_ex14: a randomized reflex agent cleans unknown rooms, a deterministic one loops', () => {
  const layouts = [
    [6, [], [[2, 2], [3, 3], [4, 1]]],
    [7, [[3, 2], [3, 3]], [[2, 3], [4, 3], [5, 5], [2, 5]]],
  ];
  const deterministic = ([dirt, bump]) => (dirt === 'Dirty' ? 'Suck' : bump === 'Bump' ? 'TurnRight' : 'Forward');
  for (const [size, obstacles, dirt] of layouts) {
    const [env] = room(size, obstacles, dirt, randomizedReflex(mulberry32(14)));
    for (let t = 0; t < 5000 && env.things.some((x) => x instanceof Dirt); t++) env.step();
    assert.equal(env.things.filter((x) => x instanceof Dirt).length, 0);
    // the deterministic agent goes round the walls and never reaches the inner dirt
    const [loop] = room(size, obstacles, dirt, deterministic);
    const seen = new Set();
    for (let t = 0; t < 500; t++) { loop.step(); seen.add(String(loop.agents[0].location)); }
    assert.ok(loop.things.some((x) => x instanceof Dirt));
    assert.ok(!seen.has(String(dirt[0])));
  }
});

/** A reflex agent with state that uses only the dirt and bump percepts: it keeps its position
 * relative to the start by dead reckoning and explores depth first, backtracking along its path. */
function bumpOnlyExplorer() {
  const moves = { [Direction.R]: [1, 0], [Direction.L]: [-1, 0], [Direction.U]: [0, -1], [Direction.D]: [0, 1] };
  const order = [Direction.U, Direction.R, Direction.D, Direction.L];
  const st = { pos: [0, 0], heading: Direction.R, visited: new Set(['0,0']), blocked: new Set(), path: [], pending: null, plan: [] };
  const go = (direction, backtracking) => {
    const k = (order.indexOf(direction) - order.indexOf(st.heading) + 4) % 4;
    st.plan = [...(k === 3 ? ['TurnLeft'] : Array(k).fill('TurnRight')), 'Forward'];
    st.pending = [direction, backtracking];
  };
  const program = ([status, bump]) => {
    if (status === 'Dirty') return 'Suck';
    if (st.plan.length) {
      const action = st.plan.shift();
      if (action !== 'Forward') st.heading = new Direction(st.heading).add(action === 'TurnRight' ? Direction.R : Direction.L).direction;
      return action;
    }
    if (st.pending) {
      const [direction, backtracking] = st.pending, [dx, dy] = moves[direction];
      const target = [st.pos[0] + dx, st.pos[1] + dy];
      st.pending = null;
      if (bump === 'Bump') st.blocked.add(String(target));
      else {
        if (!backtracking) st.path.push(st.pos);
        st.pos = target;
        st.visited.add(String(target));
      }
    }
    const [x, y] = st.pos;
    for (const [direction, [dx, dy]] of Object.entries(moves)) {
      const n = String([x + dx, y + dy]);
      if (!st.visited.has(n) && !st.blocked.has(n)) { go(direction, false); return program([status, bump]); }
    }
    if (!st.path.length) return 'NoOp';
    const [px, py] = st.path.pop();
    go(Object.keys(moves).find((d) => moves[d][0] === px - x && moves[d][1] === py - y), true);
    return program([status, bump]);
  };
  return program;
}

// 2-Intelligent-Agent/ex_15
test('ch02_ex15: a bump-only agent visits every reachable square', () => {
  const size = 7, obstacles = [[3, 2], [3, 3], [2, 4]];
  const rng = mulberry32(15);
  const [env, agent] = room(size, obstacles, [], ([, bump]) => (bump === 'Bump' ? (rng() < 0.5 ? 'TurnLeft' : 'TurnRight') : randomizedReflex(rng)(['Clean', 'None'])));
  const blocked = (c) => env.someThingsAt(c, Obstacle) || env.someThingsAt(c, Wall);
  const reachable = new Set(['1,1']), queue = [[1, 1]];
  for (let h = 0; h < queue.length; h++) {
    const [x, y] = queue[h];
    for (const c of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (!blocked(c) && !reachable.has(String(c))) { reachable.add(String(c)); queue.push(c); }
  }
  assert.equal(reachable.size, (size - 2) ** 2 - obstacles.length);
  const visited = new Set([String(agent.location)]);
  for (let t = 0; t < 3000 && visited.size < reachable.size; t++) { env.step(); visited.add(String(agent.location)); }
  assert.deepEqual([...visited].sort(), [...reachable].sort());
});

test('ch02_ex15: dead reckoning on the bump percept explores and cleans three rooms', () => {
  // [width, height, inner walls, dirt] of rooms walled on their border
  const layouts = [[6, 6, [], [[2, 2], [3, 3], [1, 4]]],
    [7, 5, [[3, 1], [3, 2]], [[4, 1], [2, 3], [5, 3]]],
    [8, 6, [[2, 2], [3, 2], [5, 3], [5, 4]], [[4, 3], [6, 1], [1, 4]]]];
  const finished = [];
  for (const [width, height, walls, dirt] of layouts) {
    const env = new VacuumEnvironment(width, height);
    for (const w of walls) env.addThing(new Wall(), w);
    for (const d of dirt) env.addThing(new Dirt(), d);
    const agent = new Agent(bumpOnlyExplorer());
    agent.direction = new Direction(Direction.R);
    env.addThing(agent, [1, 1]);
    const cells = new Set(), queue = [[1, 1]];
    cells.add('1,1');
    for (let h = 0; h < queue.length; h++) {
      const [x, y] = queue[h];
      for (const c of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!env.someThingsAt(c, Wall) && !cells.has(String(c))) { cells.add(String(c)); queue.push(c); }
      }
    }
    const visited = new Set(['1,1']), dirty = () => dirt.some((d) => env.someThingsAt(d, Dirt));
    let done = null;
    for (let t = 1; t <= 16 * cells.size; t++) {
      env.step();
      visited.add(String(agent.location));
      if (done === null && visited.size === cells.size && !dirty()) done = t;
    }
    assert.deepEqual([...visited].sort(), [...cells].sort());
    assert.ok(!dirty());
    finished.push([cells.size, done]);
  }
  // as in the community answer
  assert.deepEqual(finished, [[16, 36], [13, 35], [20, 79]]);
});
