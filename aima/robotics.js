// Robotics (chapter 26): Monte Carlo localization; and the powers-of-2 generator of the
// appendix on pseudocode (chapter 29 in the 3rd edition).

/** A grid map for Monte Carlo localization: m[row][col] is 1 for an obstacle, 0 for free space. */
export class MCLmap {
  constructor(m) {
    this.m = m;
    this.nrows = m.length;
    this.ncols = m[0].length;
    this.empty = [];
    m.forEach((row, i) => row.forEach((v, j) => { if (!v) this.empty.push([i, j]); }));
  }

  /** A random kinematic state [row, col, orientation] in free space (orientation 0 N, 1 E, 2 S, 3 W). */
  sample(rng = Math.random) {
    const [i, j] = this.empty[Math.floor(rng() * this.empty.length)];
    return [i, j, Math.floor(rng() * 4)];
  }

  /**
   * The range read by sensor sensorNum (0 ahead, 1 right, 2 behind, 3 left of the robot): the
   * number of steps to the nearest obstacle or border, the robot's cell included.
   */
  rayCast(sensorNum, kinState) {
    let pos = [kinState[0], kinState[1]];
    let delta = [(sensorNum % 2 === 0 ? 1 : 0) * (sensorNum - 1), (sensorNum % 2 === 1 ? 1 : 0) * (2 - sensorNum)];
    for (let k = 0; k < kinState[2]; k++) delta = [delta[1], -delta[0]];
    let count = 0;
    while (pos[0] >= 0 && pos[0] < this.nrows && pos[1] >= 0 && pos[1] < this.ncols && !this.m[pos[0]][pos[1]]) {
      pos = [pos[0] + delta[0], pos[1] + delta[1]];
      count += 1;
    }
    return count;
  }
}

/**
 * [Figure 26.6] Monte Carlo localization, one step: move each of the N particles S (sampled
 * from the map when not given) with the motion model PMotionSample(state, v, w) for the
 * action a = {v, w}, weight it by the likelihood PSensor(z_j, ray_j) of each range reading,
 * and resample N particles in proportion to the weights. The figure leaves the resampling
 * undefined when every weight is 0 (no particle explains the readings): the robot is then
 * lost, and N new particles are sampled from the map, as in the initialization phase.
 */
export function monteCarloLocalization(a, z, N, PMotionSample, PSensor, m, S, rng = Math.random) {
  S = S ?? Array.from({ length: N }, () => m.sample(rng));
  const moved = [], weights = [];
  for (let i = 0; i < N; i++) {
    const s = PMotionSample(S[i], a.v, a.w, rng);
    moved.push(s);
    let w = 1;
    for (let j = 0; j < z.length; j++) w *= PSensor(z[j], m.rayCast(j, s));
    weights.push(w);
  }
  const totals = [];
  for (const w of weights) totals.push(w + (totals.length ? totals[totals.length - 1] : 0));
  const total = totals[totals.length - 1];
  if (!(total > 0)) return Array.from({ length: N }, () => m.sample(rng));
  return Array.from({ length: N }, () => {
    const r = rng() * total;
    let i = 0;
    while (i < N - 1 && totals[i] <= r) i++;
    return moved[i];
  });
}

/** [Figure 29.1 of the 3rd edition] A generator of 1, 2, 4, 8, ... for as long as it is asked;
 * the powers are BigInts, exact for every k (a Number would be Infinity from 2^1024). */
export function* powersOf2() {
  for (let i = 1n; ; i *= 2n) yield i;
}
