class Hill {

  getRandomValues() {
    this.spacing = 10;
    this.random = [];
    for (let i = 0; i < this.spacing + 1; i++) {
      this.random.push(Math.floor(Math.random() * (100 - 5 + 1) + 5));
    }
  }
  f(i) {
    let x1 = Math.floor(i / this.spacing);
    let x2 = Math.ceil(i / this.spacing);
    let interAmount = (i % this.spacing) / this.spacing;
    let n1 = this.random[x1];
    let n2 = this.random[x2];
    let k = 0.5 - 0.5 * Math.cos(interAmount * Math.PI);
    let ans = (1 - k) * n1 + k * n2;
    return ans;
  }

  generateRandomHill() {
    this.getRandomValues();
    let states = [];
    for (let i = 0; i < 100; i++) {
      states.push(this.f(i));
    }
    return states;
  }

  constructor(states) {
    this.states = (states !== undefined) ? states : this.generateRandomHill();
  }

  getStates() {
    return this.states;
  }
  getObjective(i) {
    return this.states[i];
  }

  getBestStates() {
    let bestStates = [];
    let max = Math.max.apply(Math, this.states);
    for (let i = 0; i < this.states.length; i++) {
      if (this.states[i] == max) {
        bestStates.push(i);
      }
    }
    return bestStates;
  }

}

class HillClimber {

  constructor(hill) {
    this.hill = hill;
    this.currentState = Math.floor(Math.random() * (this.hill.getStates().length));
  }

  changeState(i) {
    this.currentState = i;
  }
  getCurrentState() {
    return this.currentState;
  }

  decideNewState(options) {
    let answer = options[0];
    for (let i = 1; i < options.length; i++) {
      let option = options[i];
      if (this.hill.getObjective(answer) < this.hill.getObjective(option)) {
        answer = option;
      }
    }
    return answer;
  }

  //For hillclimbSearch
  getNewState() {
    let currentState = this.currentState;
    let options = [];
    options.push(currentState);
    if (currentState + 1 < this.hill.getStates().length) {
      options.push(currentState + 1);
    }
    if (currentState - 1 >= 0) {
      options.push(currentState - 1);
    }
    return this.decideNewState(options);
  }

  * climb() {
    let newState = this.getNewState();
    while (this.currentState != newState) {
      yield newState;
      newState = this.getNewState();
    }
    return newState;
  }
}

// Steepest-ascent hill climbing from start on any state space: neighbors(s) is the
// list of the neighbors of s, value(s) its objective. Yields every state it visits,
// ties broken at random, and stops when no neighbor is strictly better.
function* steepestAscent(start, neighbors, value) {
  let current = start;
  yield current;
  for (;;) {
    let best = [];
    let bestValue = -Infinity;
    for (let n of neighbors(current)) {
      let v = value(n);
      if (v > bestValue) {
        best = [n];
        bestValue = v;
      } else if (v == bestValue) {
        best.push(n);
      }
    }
    if (best.length == 0 || bestValue <= value(current)) {
      return;
    }
    current = best[Math.floor(Math.random() * best.length)];
    yield current;
  }
}

// The variants of hill climbing on a Hill, where the neighbors of a state are the
// radius states on each side of it. Each variant is a generator of steps
// {state, restart}; evaluated counts the objective values computed so far.
class HillClimbingVariants {
  constructor(hill, radius) {
    this.hill = hill;
    this.radius = radius;
    this.evaluated = 0;
  }

  neighbors(state) {
    let n = this.hill.getStates().length;
    let neighbors = [];
    for (let i = Math.max(0, state - this.radius); i <= Math.min(n - 1, state + this.radius); i++) {
      if (i != state) {
        neighbors.push(i);
      }
    }
    return neighbors;
  }

  value(state) {
    this.evaluated++;
    return this.hill.getObjective(state);
  }

  // Best neighbor at each step.
  * steepest(start, restart = 0) {
    let current = start;
    yield { state: current, restart: restart };
    for (;;) {
      let next = null;
      for (let n of this.neighbors(current)) {
        if (this.value(n) > this.hill.getObjective(next === null ? current : next)) {
          next = n;
        }
      }
      if (next === null) {
        return;
      }
      current = next;
      yield { state: current, restart: restart };
    }
  }

  // A random uphill neighbor at each step.
  * stochastic(start) {
    let current = start;
    yield { state: current, restart: 0 };
    for (;;) {
      let uphill = this.neighbors(current)
        .filter(n => this.value(n) > this.hill.getObjective(current));
      if (uphill.length == 0) {
        return;
      }
      current = uphill[Math.floor(Math.random() * uphill.length)];
      yield { state: current, restart: 0 };
    }
  }

  // Random neighbors until one is better than the current state (at most tries).
  * firstChoice(start, tries) {
    let current = start;
    yield { state: current, restart: 0 };
    for (;;) {
      let neighbors = this.neighbors(current);
      let next = null;
      for (let i = 0; i < tries && next === null; i++) {
        let n = neighbors[Math.floor(Math.random() * neighbors.length)];
        if (this.value(n) > this.hill.getObjective(current)) {
          next = n;
        }
      }
      if (next === null) {
        return;
      }
      current = next;
      yield { state: current, restart: 0 };
    }
  }

  // Steepest ascent from start, then from restarts - 1 random states.
  * randomRestart(start, restarts) {
    let n = this.hill.getStates().length;
    for (let r = 0; r < restarts; r++) {
      let s = (r == 0) ? start : Math.floor(Math.random() * n);
      yield* this.steepest(s, r);
    }
  }
}
