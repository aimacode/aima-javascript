class SimulatedAnnealing {
  constructor(hill, initial, k) {
    this.states = hill.getStates();
    this.initial = initial;
    this.current = this.initial;
    this.k = k;
  }

  // Probability of accepting a move from the current state to nextState: 1 uphill,
  // exp(diff / (k T)) downhill, 0 when the temperature is 0.
  acceptanceProbability(nextState, temperature) {
    let diff = this.states[nextState] - this.states[this.current];
    if (diff > 0) {
      return 1;
    }
    let t = this.k * temperature;
    return (t > 0) ? Math.exp(diff / t) : 0;
  }

  anneal(temperature) {
    let nextState = this.getRandomState();
    if (Math.random() < this.acceptanceProbability(nextState, temperature)) {
      this.current = nextState;
    }
    return {
      state: this.current,
      temp: temperature
    };
  }
  /**
   * @see https://developer.mozilla.org/nl/docs/Web/JavaScript/Reference/Global_Objects/Math/random#Getting_a_random_integer_between_two_values
   * @returns {Number}
   */
  getRandomState() {
    let mini = 0;
    let maxi = this.states.length;
    return  Math.floor(Math.random() * (maxi - mini)) + mini;
  }
}
