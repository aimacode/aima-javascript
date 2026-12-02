// Multiagent decision making: game theory and social choice (Chapter 18).

/** True if strategy s dominates strategy t for the player whose payoff rows are its own strategies [Section 18.2]. */
export function dominates(payoff, s, t, strongly = true) {
  const a = payoff[s], b = payoff[t];
  if (strongly) return a.every((x, j) => x > b[j]);
  return a.every((x, j) => x >= b[j]) && a.some((x, j) => x > b[j]);
}

/** The row that dominates every other row of payoff, or null [Section 18.2]. */
export function dominantStrategy(payoff, strongly = true) {
  for (let s = 0; s < payoff.length; s++) {
    let all = true;
    for (let t = 0; t < payoff.length; t++) if (t !== s && !dominates(payoff, s, t, strongly)) { all = false; break; }
    if (all) return s;
  }
  return null;
}

/** Transpose of a matrix given as an array of rows. */
export function transpose(m) {
  return m[0].map((_, j) => m.map((row) => row[j]));
}

/**
 * Iterated elimination of dominated strategies [Section 18.2]; returns the
 * surviving [rows, cols] of the game with payoff matrices payoff1 and payoff2.
 */
export function iteratedDominance(payoff1, payoff2, strongly = true) {
  const A = payoff1, BT = transpose(payoff2);
  const rows = A.map((_, i) => i), cols = A[0].map((_, j) => j);
  const findDominated = (payoff, own, opponent) => {
    for (const s of own) {
      for (const t of own) {
        if (s === t) continue;
        const better = opponent.map((j) => payoff[t][j]), worse = opponent.map((j) => payoff[s][j]);
        const dom = strongly ? better.every((x, k) => x > worse[k])
          : better.every((x, k) => x >= worse[k]) && better.some((x, k) => x > worse[k]);
        if (dom) return s;
      }
    }
    return null;
  };
  let eliminated = true;
  while (eliminated) {
    const row = findDominated(A, rows, cols);
    if (row !== null) rows.splice(rows.indexOf(row), 1);
    const col = findDominated(BT, cols, rows);
    if (col !== null) cols.splice(cols.indexOf(col), 1);
    eliminated = row !== null || col !== null;
  }
  return [rows, cols];
}

/** All pure-strategy Nash equilibria [i, j] of a two-player game [Section 18.2]. */
export function pureNashEquilibria(payoff1, payoff2) {
  const m = payoff1.length, n = payoff1[0].length, result = [];
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      const colMax = Math.max(...payoff1.map((row) => row[j]));
      const rowMax = Math.max(...payoff2[i]);
      if (payoff1[i][j] >= colMax && payoff2[i][j] >= rowMax) result.push([i, j]);
    }
  }
  return result;
}

/**
 * Maximize sum(w) subject to A w <= 1, w >= 0 by the simplex method with
 * Bland's rule; returns the primal solution w and the dual solution u.
 */
function simplexMaxOnes(A) {
  const m = A.length, n = A[0].length, eps = 1e-12;
  // tableau rows: [A | I | 1]; objective row: [-1 ... -1 | 0 ... 0 | 0]
  const T = A.map((row, i) => [...row, ...Array.from({ length: m }, (_, k) => (k === i ? 1 : 0)), 1]);
  const z = [...Array(n).fill(-1), ...Array(m).fill(0), 0];
  const basis = Array.from({ length: m }, (_, i) => n + i);
  for (;;) {
    let e = -1;
    for (let j = 0; j < n + m; j++) if (z[j] < -eps) { e = j; break; }
    if (e < 0) break;
    let r = -1, best = Infinity;
    for (let i = 0; i < m; i++) {
      if (T[i][e] > eps) {
        const ratio = T[i][n + m] / T[i][e];
        if (ratio < best - eps || (Math.abs(ratio - best) <= eps && basis[i] < basis[r])) { best = ratio; r = i; }
      }
    }
    const p = T[r][e];
    for (let j = 0; j <= n + m; j++) T[r][j] /= p;
    for (const row of [...T.filter((_, i) => i !== r), z]) {
      const f = row[e];
      if (f !== 0) for (let j = 0; j <= n + m; j++) row[j] -= f * T[r][j];
    }
    basis[r] = e;
  }
  const w = Array(n).fill(0);
  basis.forEach((b, i) => { if (b < n) w[b] = T[i][n + m]; });
  return { w, u: z.slice(n, n + m), value: z[n + m] };
}

/**
 * Solve a two-player zero-sum game by linear programming [Section 18.2]:
 * returns [value, rowStrategy, colStrategy] for the row player's payoff matrix.
 */
export function solveZeroSumGame(payoff) {
  const shift = 1 - Math.min(...payoff.flat());
  const A = payoff.map((row) => row.map((x) => x + shift));
  const { w, u, value } = simplexMaxOnes(A);
  const v = 1 / value;
  return [v - shift, u.map((x) => x * v), w.map((x) => x * v)];
}

// 18.3 Cooperative game theory

function permutations(xs) {
  if (xs.length <= 1) return [xs.slice()];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

function combinations(xs, k, start = 0) {
  if (k === 0) return [[]];
  const out = [];
  for (let i = start; i <= xs.length - k; i++) for (const c of combinations(xs, k - 1, i + 1)) out.push([xs[i], ...c]);
  return out;
}

/**
 * The Shapley value of the cooperative game (players, v) [Section 18.3]:
 * v maps a Set of players to its value; returns a Map player -> share.
 */
export function shapleyValue(players, v) {
  const phi = new Map(players.map((i) => [i, 0]));
  const orders = permutations([...players]);
  for (const order of orders) {
    const preceding = new Set();
    for (const i of order) {
      const before = v(new Set(preceding));
      preceding.add(i);
      phi.set(i, phi.get(i) + v(new Set(preceding)) - before);
    }
  }
  for (const i of players) phi.set(i, phi.get(i) / orders.length);
  return phi;
}

/** True if payoff (a Map player -> share) is in the core of the game (players, v) [Section 18.3]. */
export function isInCore(players, v, payoff) {
  const total = (c) => c.reduce((s, i) => s + payoff.get(i), 0);
  if (Math.abs(total(players) - v(new Set(players))) > 1e-9) return false;
  for (let size = 1; size < players.length; size++) {
    for (const c of combinations(players, size)) if (total(c) < v(new Set(c)) - 1e-9) return false;
  }
  return true;
}

// 18.4 Making collective decisions

function maxKey(scores) {
  let best = null, bestScore = -Infinity;
  for (const [k, s] of scores) if (s > bestScore) { best = k; bestScore = s; }
  return best;
}

/** Plurality voting [Section 18.4]: the candidate ranked first by most ballots. */
export function pluralityWinner(preferences) {
  const counts = new Map();
  for (const ballot of preferences) counts.set(ballot[0], (counts.get(ballot[0]) || 0) + 1);
  return maxKey(counts);
}

/** The Borda count [Section 18.4]: k points to a top choice, down to 1 for the last. */
export function bordaWinner(preferences) {
  const scores = new Map();
  for (const ballot of preferences) {
    ballot.forEach((c, rank) => scores.set(c, (scores.get(c) || 0) + ballot.length - rank));
  }
  return maxKey(scores);
}

/** The Condorcet winner [Section 18.4], who beats every other candidate pairwise, or null. */
export function condorcetWinner(preferences) {
  const candidates = preferences[0] || [];
  const beats = (a, b) =>
    preferences.filter((ballot) => ballot.indexOf(a) < ballot.indexOf(b)).length > preferences.length / 2;
  return candidates.find((a) => candidates.every((b) => a === b || beats(a, b))) ?? null;
}

/**
 * Sealed-bid second-price auction [Section 18.4]: bids is a Map bidder -> bid, a bid below the
 * reserve price is not taken, and the winner pays the second highest bid, but never less than the
 * reserve (so a single bidder pays the reserve, 0 by default); returns [winner, price], or
 * [null, null] if no bid is left.
 */
export function vickreyAuction(bids, reserve = 0) {
  const valid = new Map([...bids].filter(([, b]) => b >= reserve));
  if (valid.size === 0) return [null, null];
  const ranked = [...valid.values()].sort((a, b) => b - a);
  return [maxKey(valid), ranked.length > 1 ? Math.max(reserve, ranked[1]) : reserve];
}

/**
 * The contract net protocol [Section 18.4.1]: each task goes to the agent
 * with the best bid(agent, task) (null = no bid); returns a Map task -> [agent, bid] or null.
 */
export function contractNet(tasks, agents, bid, select = 'min') {
  const allocation = new Map();
  for (const task of tasks) {
    let best = null;
    for (const agent of agents) {
      const b = bid(agent, task);
      if (b === null || b === undefined) continue;
      if (best === null || (select === 'min' ? b < best[1] : b > best[1])) best = [agent, b];
    }
    allocation.set(task, best);
  }
  return allocation;
}

/** Rubinstein's alternating-offers bargaining [Section 18.4.4]: the subgame-perfect [shareA, shareB]. */
export function alternatingOffersBargaining(discountA, discountB) {
  const shareA = (1 - discountB) / (1 - discountA * discountB);
  return [shareA, 1 - shareA];
}
