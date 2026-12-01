// Agents and environments (chapters 1-2), after aima-python's agents.py.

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
function randint(a, b) { return a + Math.floor(rng() * (b - a + 1)); }

/** True if two locations (numbers or [x, y] arrays) are the same. */
export function sameLocation(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i]);
  return a === b;
}

// ______________________________________________________________________________

/** Any physical object that can appear in an Environment. */
export class Thing {
  toString() { return `<${this.constructor.name}>`; }
  /** Things that are alive should return true. */
  isAlive() { return Boolean(this.alive); }
}

/** A Thing with a program (percept -> action) and a performance measure (section 2.4). */
export class Agent extends Thing {
  constructor(program) {
    super();
    if (typeof program !== 'function') throw new TypeError(`${this.constructor.name} needs a program function`);
    this.alive = true;
    this.bump = false;
    this.holding = [];
    this.performance = 0;
    this.program = program;
  }
  /** True if this agent can grab the thing (override in subclasses). */
  canGrab(thing) { return false; }
}

/** [Figure 2.7] An agent program that looks up the whole percept sequence in a table
 * whose keys are JSON.stringify(perceptSequence); it returns null for a missing entry. */
export function TableDrivenAgentProgram(table) {
  const percepts = [];
  return function program(percept) {
    percepts.push(percept);
    const key = JSON.stringify(percepts);
    const action = table instanceof Map ? table.get(key) : table[key];
    return action === undefined ? null : action;
  };
}

/** [Section 2.4.2] An agent program that picks an action at random, ignoring percepts
 * (null, i.e., no action, when the list of actions is empty). */
export function RandomAgentProgram(actions) {
  return (percept) => (actions.length ? choice(actions) : null);
}

/** [Figure 2.10] An agent program that acts on the rule matching the current percept;
 * the figure assumes that some rule matches, and when none does the program returns
 * null (no action), as TableDrivenAgentProgram does on a missing entry. */
export function SimpleReflexAgentProgram(rules, interpretInput) {
  return function program(percept) {
    const state = interpretInput(percept);
    return ruleMatch(state, rules)?.action ?? null;
  };
}

/** [Figure 2.12] An agent program that keeps a model of the world, updated by
 * updateState(state, lastAction, percept, model), and acts on the matching rule (null,
 * i.e., no action, when no rule matches). */
export function ModelBasedReflexAgentProgram(rules, updateState, model) {
  const program = function (percept) {
    program.state = updateState(program.state, program.action, percept, model);
    program.action = ruleMatch(program.state, rules)?.action ?? null;
    return program.action;
  };
  program.state = program.action = null;
  return program;
}

/** The first rule whose matches(state) is true. */
export function ruleMatch(state, rules) {
  for (const rule of rules) if (rule.matches(state)) return rule;
  return null;
}

// ______________________________________________________________________________
// The two-location vacuum world of Figure 2.2.

/** The two locations A and B of the vacuum world. */
export const locA = Object.freeze([0, 0]);
export const locB = Object.freeze([1, 0]);

/** [Section 2.4.2] A vacuum agent that chooses its actions at random. */
export function RandomVacuumAgent() {
  return new Agent(RandomAgentProgram(['Right', 'Left', 'Suck', 'NoOp']));
}

/** [Section 2.1, Figure 2.3] The vacuum agent driven by a table of percept sequences. */
export function TableDrivenVacuumAgent() {
  const A = locA, B = locB, t = new Map();
  const rows = [
    [[[A, 'Clean']], 'Right'], [[[A, 'Dirty']], 'Suck'],
    [[[B, 'Clean']], 'Left'], [[[B, 'Dirty']], 'Suck'],
    [[[A, 'Dirty'], [A, 'Clean']], 'Right'], [[[A, 'Clean'], [B, 'Dirty']], 'Suck'],
    [[[B, 'Clean'], [A, 'Dirty']], 'Suck'], [[[B, 'Dirty'], [B, 'Clean']], 'Left'],
    [[[A, 'Dirty'], [A, 'Clean'], [B, 'Dirty']], 'Suck'],
    [[[B, 'Dirty'], [B, 'Clean'], [A, 'Dirty']], 'Suck'],
  ];
  for (const [seq, action] of rows) t.set(JSON.stringify(seq), action);
  return new Agent(TableDrivenAgentProgram(t));
}

/** [Figure 2.8] The reflex agent of the two-location vacuum world. */
export function ReflexVacuumAgent() {
  return new Agent(([location, status]) => {
    if (status === 'Dirty') return 'Suck';
    if (sameLocation(location, locA)) return 'Right';
    if (sameLocation(location, locB)) return 'Left';
    return null;
  });
}

/** [Section 2.4.3] A vacuum agent that remembers which locations are clean and stops
 * (NoOp) once both are. */
export function ModelBasedVacuumAgent() {
  const model = { [locA]: null, [locB]: null };
  return new Agent(([location, status]) => {
    model[location] = status;
    if (model[locA] === 'Clean' && model[locB] === 'Clean') return 'NoOp';
    if (status === 'Dirty') return 'Suck';
    if (sameLocation(location, locA)) return 'Right';
    if (sameLocation(location, locB)) return 'Left';
    return null;
  });
}

// ______________________________________________________________________________

/** An environment holding things and agents; subclasses define percept and
 * executeAction (section 2.3). */
export class Environment {
  constructor() { this.things = []; this.agents = []; }
  /** The percept the agent sees now (abstract). */
  percept(agent) { throw new Error('not implemented'); }
  /** Change the world to reflect the action (abstract). */
  executeAction(agent, action) { throw new Error('not implemented'); }
  /** Location of a new thing whose location is not given. */
  defaultLocation(thing) { return null; }
  /** Spontaneous change in the world, if any. */
  exogenousChange() {}
  /** By default, done when no agent is alive. */
  isDone() { return !this.agents.some((a) => a.isAlive()); }
  /** Run the environment for one time step: every live agent perceives, then all act. */
  step() {
    if (this.isDone()) return;
    const actions = this.agents.map((a) => (a.alive ? a.program(this.percept(a)) : ''));
    this.agents.forEach((a, i) => this.executeAction(a, actions[i]));
    this.exogenousChange();
  }
  /** The environment simulator: run for the given number of steps, or until done. */
  run(steps = 1000) {
    for (let i = 0; i < steps; i++) {
      if (this.isDone()) return;
      this.step();
    }
  }
  /** All things exactly at the location that are instances of tclass. */
  listThingsAt(location, tclass = Thing) {
    return this.things.filter((t) => sameLocation(t.location, location) && t instanceof tclass);
  }
  /** True if at least one thing at the location is an instance of tclass. */
  someThingsAt(location, tclass = Thing) { return this.listThingsAt(location, tclass).length > 0; }
  /** Add a thing (or an agent program, wrapped in an Agent) at the location. */
  addThing(thing, location = null) {
    if (!(thing instanceof Thing)) thing = new Agent(thing);
    if (this.things.includes(thing)) return;
    thing.location = location !== null && location !== undefined ? location : this.defaultLocation(thing);
    this.things.push(thing);
    if (thing instanceof Agent) { thing.performance = 0; this.agents.push(thing); }
  }
  /** Remove a thing from the environment. */
  deleteThing(thing) {
    this.things = this.things.filter((t) => t !== thing);
    this.agents = this.agents.filter((t) => t !== thing);
  }
}

/** A heading on a 2D grid that turns right or left and moves forward (y grows downwards). */
export class Direction {
  static R = 'right';
  static L = 'left';
  static U = 'up';
  static D = 'down';
  constructor(direction) { this.direction = direction; }
  /** The direction after turning 'right' or 'left'. */
  add(heading) {
    const turns = {
      right: { right: 'down', left: 'up' }, left: { right: 'up', left: 'down' },
      up: { right: 'right', left: 'left' }, down: { right: 'left', left: 'right' },
    };
    const d = turns[this.direction]?.[heading];
    return d ? new Direction(d) : null;
  }
  /** The location one step ahead. */
  moveForward([x, y]) {
    return { right: [x + 1, y], left: [x - 1, y], up: [x, y - 1], down: [x, y + 1] }[this.direction];
  }
}

/** Something that causes a bump and cannot be entered. */
export class Obstacle extends Thing {}
/** An impassable obstacle bounding the grid. */
export class Wall extends Obstacle {}

/** An obstacle of the plane shaped as a convex polygon, given by its vertices [[x, y], ...]. */
export class PolygonObstacle extends Obstacle {
  constructor(coordinates) { super(); this.coordinates = coordinates; }
  /** The sides of the polygon, as pairs of consecutive vertices. */
  edges() { return this.coordinates.map((v, i) => [v, this.coordinates[(i + 1) % this.coordinates.length]]); }
  /** 1 if the vertices go counterclockwise, -1 otherwise. */
  orientation() {
    return this.edges().reduce((s, [[x1, y1], [x2, y2]]) => s + x1 * y2 - x2 * y1, 0) > 0 ? 1 : -1;
  }
  /** The fraction t of the segment p -> q at which it first enters the interior of the polygon,
   * or null if it never does (touching a side or a vertex is not entering): Cyrus-Beck clipping. */
  entry(p, q, eps = 1e-9) {
    const o = this.orientation(), d = [q[0] - p[0], q[1] - p[1]];
    let lo = 0, hi = 1;
    for (const [[x1, y1], [x2, y2]] of this.edges()) {
      const ex = x2 - x1, ey = y2 - y1;
      const a = o * (ex * (p[1] - y1) - ey * (p[0] - x1)), b = o * (ex * d[1] - ey * d[0]);
      if (Math.abs(b) < 1e-12) { if (a <= eps) return null; }
      else if (b > 0) lo = Math.max(lo, (eps - a) / b);
      else hi = Math.min(hi, (eps - a) / b);
    }
    return lo < hi - 1e-9 ? lo : null;
  }
  /** Is the point strictly inside the polygon? */
  contains(point) {
    const o = this.orientation();
    return this.edges().every(([[x1, y1], [x2, y2]]) => o * ((x2 - x1) * (point[1] - y1) - (y2 - y1) * (point[0] - x1)) > 1e-9);
  }
}

const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;

/**
 * [Exercise 4.12] The navigation problem of exercise 3.9 as an environment: convex polygonal
 * obstacles in a width x height plane and a fixed goal. The percept is the list of the visible
 * vertices relative to the agent, and an action is a vector: the agent moves along it until it
 * first meets an obstacle. With probability error it ends instead at another visible vertex
 * chosen at random (or stays, if there is none). An agent at the goal that returns [0, 0] gains
 * 1000 and is teleported to a random point outside the obstacles; each unit of distance costs 1.
 * The world counts goalsReached and the distance travelled; rand is a generator of [0, 1) floats.
 */
export class PolygonWorld extends Environment {
  constructor(polygons, goal, { width = 10, height = 10, error = 0, rand = Math.random } = {}) {
    super();
    Object.assign(this, { width, height, goal, error, rand, goalsReached: 0, distance: 0 });
    for (const polygon of polygons) this.addThing(new PolygonObstacle(polygon), [0, 0]);
  }
  /** The PolygonObstacles of the world. */
  obstacles() { return this.things.filter((t) => t instanceof PolygonObstacle); }
  /** All the vertices of the obstacles. */
  vertices() { return this.obstacles().flatMap((o) => o.coordinates); }
  /** Can one go from p to q in a straight line without entering an obstacle? */
  visible(p, q) { return this.obstacles().every((o) => o.entry(p, q) === null); }
  /** The vertices that can be seen from p. */
  visibleVertices(p) { return this.vertices().filter((v) => this.visible(p, v)); }
  /** A random point of the world that is not inside an obstacle. */
  randomLocation() {
    for (;;) {
      const point = [this.rand() * this.width, this.rand() * this.height];
      if (!this.obstacles().some((o) => o.contains(point))) return point;
    }
  }
  defaultLocation() { return this.randomLocation(); }
  percept(agent) {
    const [x, y] = agent.location;
    return this.visibleVertices(agent.location).map(([vx, vy]) => [vx - x, vy - y]);
  }
  executeAction(agent, action) {
    if (!action) return;
    const p = agent.location;
    if (action[0] === 0 && action[1] === 0) {
      if (dist2(p, this.goal) < 1e-12) {
        agent.performance += 1000;
        this.goalsReached += 1;
        agent.location = this.randomLocation();
      }
      return;
    }
    let q = [p[0] + action[0], p[1] + action[1]];
    if (this.rand() < this.error) {
      const others = this.visibleVertices(p).filter((v) => dist2(v, q) > 1e-12 && !sameLocation(v, p));
      q = others.length ? others[Math.floor(this.rand() * others.length)] : p;
    }
    const t = Math.min(1, ...this.obstacles().map((o) => o.entry(p, q)).filter((e) => e !== null));
    const destination = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
    const travelled = Math.sqrt(dist2(p, destination));
    agent.performance -= travelled;
    this.distance += travelled;
    agent.location = destination;
  }
}

/** An environment on a 2D grid of (x, y) locations, where agents perceive the
 * things within a radius and can turn, move forward, grab and release. */
export class XYEnvironment extends Environment {
  constructor(width = 10, height = 10) {
    super();
    this.width = width; this.height = height;
    this.observers = [];
    this.perceptibleDistance = 1;
    [this.xStart, this.yStart] = [0, 0];
    [this.xEnd, this.yEnd] = [width - 1, height - 1];
  }
  /** Pairs [thing, radius^2 - distance^2] for the things within radius of location. */
  thingsNear(location, radius = this.perceptibleDistance) {
    const r2 = radius * radius, d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
    return this.things.filter((t) => d2(location, t.location) <= r2).map((t) => [t, r2 - d2(location, t.location)]);
  }
  /** By default an agent perceives the things near it. */
  percept(agent) { return this.thingsNear(agent.location); }
  /** TurnRight, TurnLeft, Forward (setting agent.bump), Grab and Release. */
  executeAction(agent, action) {
    agent.bump = false;
    if (action === 'TurnRight') agent.direction = agent.direction.add(Direction.R);
    else if (action === 'TurnLeft') agent.direction = agent.direction.add(Direction.L);
    else if (action === 'Forward') agent.bump = this.moveTo(agent, agent.direction.moveForward(agent.location));
    else if (action === 'Grab') {
      const things = this.listThingsAt(agent.location).filter((t) => agent.canGrab(t));
      if (things.length) { agent.holding.push(things[0]); this.deleteThing(things[0]); }
    } else if (action === 'Release') {
      if (agent.holding.length) this.addThing(agent.holding.pop(), agent.location);
    }
  }
  /** A random in-bounds location with no obstacle. */
  defaultLocation(thing) {
    let location = this.randomLocationInbounds();
    while (this.someThingsAt(location, Obstacle)) location = this.randomLocationInbounds();
    return location;
  }
  /** Move a thing (and what it holds) unless an obstacle is there; return true on a bump. */
  moveTo(thing, destination) {
    thing.bump = this.someThingsAt(destination, Obstacle);
    if (!thing.bump) {
      thing.location = destination;
      for (const o of this.observers) o.thingMoved?.(thing);
      for (const t of thing.holding ?? []) t.location = destination;
    }
    return thing.bump;
  }
  /** Add a thing at an in-bounds location, optionally not if one of its class is already there. */
  addThing(thing, location = null, excludeDuplicateClassItems = false) {
    if (location === null || location === undefined) return super.addThing(thing);
    if (!this.isInbounds(location)) return;
    if (excludeDuplicateClassItems && this.listThingsAt(location).some((t) => t.constructor === thing.constructor)) return;
    super.addThing(thing, location);
  }
  /** True if the location is within the walls. */
  isInbounds([x, y]) { return !(x < this.xStart || x > this.xEnd || y < this.yStart || y > this.yEnd); }
  /** A random in-bounds location, different from exclude if given. */
  randomLocationInbounds(exclude = null) {
    let loc;
    do loc = [randint(this.xStart, this.xEnd), randint(this.yStart, this.yEnd)];
    while (exclude && sameLocation(loc, exclude));
    return loc;
  }
  /** Delete a thing, and what it holds if it is an agent. */
  deleteThing(thing) {
    if (thing instanceof Agent) thing.holding = [];
    super.deleteThing(thing);
    for (const o of this.observers) o.thingDeleted?.(thing);
  }
  /** Put walls around the perimeter of the grid. */
  addWalls() {
    for (let x = 0; x < this.width; x++) {
      this.addThing(new Wall(), [x, 0]);
      this.addThing(new Wall(), [x, this.height - 1]);
    }
    for (let y = 1; y < this.height - 1; y++) {
      this.addThing(new Wall(), [0, y]);
      this.addThing(new Wall(), [this.width - 1, y]);
    }
    [this.xStart, this.yStart] = [1, 1];
    [this.xEnd, this.yEnd] = [this.width - 1, this.height - 1];
  }
  /** Add an observer notified by thingMoved(thing) and thingDeleted(thing). */
  addObserver(observer) { this.observers.push(observer); }
}

/** A piece of dirt. */
export class Dirt extends Thing {}

/** [Exercise 2.12] A walled grid vacuum world: the agent perceives [Dirty|Clean,
 * Bump|None]; +100 per dirt sucked and -1 per action other than NoOp. */
export class VacuumEnvironment extends XYEnvironment {
  constructor(width = 10, height = 10) { super(width, height); this.addWalls(); }
  percept(agent) {
    return [this.someThingsAt(agent.location, Dirt) ? 'Dirty' : 'Clean', agent.bump ? 'Bump' : 'None'];
  }
  executeAction(agent, action) {
    agent.bump = false;
    if (action === 'Suck') {
      const dirt = this.listThingsAt(agent.location, Dirt);
      if (dirt.length) { agent.performance += 100; this.deleteThing(dirt[0]); }
    } else super.executeAction(agent, action);
    if (action !== 'NoOp') agent.performance -= 1;
  }
}

/** [Figure 2.2] The two-location vacuum world: the agent perceives [location,
 * status]; +10 per dirt sucked and -1 per move. status is keyed by String(location). */
export class TrivialVacuumEnvironment extends Environment {
  constructor() {
    super();
    this.status = { [locA]: choice(['Clean', 'Dirty']), [locB]: choice(['Clean', 'Dirty']) };
  }
  percept(agent) { return [agent.location, this.status[agent.location]]; }
  executeAction(agent, action) {
    if (action === 'Right') { agent.location = locB; agent.performance -= 1; }
    else if (action === 'Left') { agent.location = locA; agent.performance -= 1; }
    else if (action === 'Suck') {
      if (this.status[agent.location] === 'Dirty') agent.performance += 10;
      this.status[agent.location] = 'Clean';
    }
  }
  /** Agents start in either location at random. */
  defaultLocation(thing) { return choice([locA, locB]); }
}

// ______________________________________________________________________________

/** Mean score of each agent factory over the same n environments, run for steps:
 * a list of [AgentFactory, meanScore]. */
export function compareAgents(EnvFactory, AgentFactories, n = 10, steps = 1000) {
  const seeds = Array.from({ length: n }, () => Math.floor(rng() * 2 ** 32));
  return AgentFactories.map((A) => [A, testAgent(A, steps, seeds.map((s) => () => { rng = mulberry32(s); return EnvFactory(); }))]);
}

/** Mean performance of an agent run for steps in each environment (environments or
 * functions returning one). */
export function testAgent(AgentFactory, steps, envs) {
  let total = 0;
  for (let env of envs) {
    if (typeof env === 'function') env = env();
    const agent = AgentFactory();
    env.addThing(agent);
    env.run(steps);
    total += agent.performance;
  }
  return total / envs.length;
}
