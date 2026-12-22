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

/** The solution of the square system A x = b by Gaussian elimination with partial pivoting, or
 * null when A is singular. */
function solveLinear(A, b, eps = 1e-12) {
  const n = A.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let r = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[r][c])) r = i;
    if (Math.abs(M[r][c]) <= eps) return null;
    [M[c], M[r]] = [M[r], M[c]];
    for (let i = c + 1; i < n; i++) {
      const f = M[i][c] / M[c][c];
      if (f !== 0) for (let j = c; j <= n; j++) M[i][j] -= f * M[c][j];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
    x[i] = sum / M[i][i];
  }
  return x;
}

/**
 * The Nash equilibria, in mixed strategies, of a two-player general-sum game with the payoff
 * matrices payoff1[i][j] and payoff2[i][j] of the row and the column player, by support
 * enumeration [Section 18.2]. For each pair of supports I and J of the same size k, the column
 * strategy y on J must make the row player indifferent among the rows of I
 * (sum_j payoff1[i][j] y_j = u for i in I) and the row strategy x on I must make the column
 * player indifferent among the columns of J; the solution of these linear systems is an
 * equilibrium if x and y are positive on I and J and no row (column) outside I (J) pays more
 * than u (than w). Every equilibrium of a nondegenerate game, where a strategy with support of
 * size k has at most k pure best responses, has supports of the same size, and so is found; in
 * a degenerate game the equilibria are found only at the extreme points of the sets where they
 * lie. Returns an array of [x, y] pairs, the pure equilibria included.
 */
export function mixedNashEquilibria(payoff1, payoff2, tol = 1e-9) {
  const m = payoff1.length, n = payoff1[0].length, payoff2T = transpose(payoff2), equilibria = [];
  // the mix over cols that makes the player of payoff indifferent among rows, and the payoff u
  const indifferent = (payoff, rows, cols) => {
    const k = rows.length;
    const A = rows.map((i) => [...cols.map((j) => payoff[i][j]), -1]);
    A.push([...Array(k).fill(1), 0]);
    const solution = solveLinear(A, [...Array(k).fill(0), 1]);
    return solution && [solution.slice(0, k), solution[k]];
  };
  const indices = (len) => Array.from({ length: len }, (_, i) => i);
  for (let k = 1; k <= Math.min(m, n); k++) {
    for (const I of combinations(indices(m), k)) {
      for (const J of combinations(indices(n), k)) {
        const row = indifferent(payoff1, I, J), col = indifferent(payoff2T, J, I);
        if (!row || !col || Math.min(...row[0], ...col[0]) <= tol) continue;
        const x = Array(m).fill(0), y = Array(n).fill(0);
        I.forEach((i, r) => { x[i] = col[0][r]; });
        J.forEach((j, c) => { y[j] = row[0][c]; });
        // no pure strategy outside the supports is a better response
        const rowPayoffs = payoff1.map((r) => r.reduce((s, a, j) => s + a * y[j], 0));
        const colPayoffs = payoff2T.map((c) => c.reduce((s, b, i) => s + b * x[i], 0));
        if (Math.max(...rowPayoffs) <= row[1] + tol && Math.max(...colPayoffs) <= col[1] + tol) equilibria.push([x, y]);
      }
    }
  }
  return equilibria;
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

/**
 * A payoff vector in the core of the cooperative game (players, v) [Section 18.3], as a Map
 * player -> share, or null if the core is empty. It solves the linear program that minimizes
 * sum_i x_i subject to x(C) >= v(C) for every nonempty coalition C, the grand coalition included:
 * the core is nonempty if and only if the minimum is v(N), and then every optimal x is in the
 * core. The constraints of the singletons bound each x_i from below, so the minimum is attained at
 * a vertex, where n of the constraints are tight; the program is solved exactly by enumerating
 * these vertices, which takes C(2^n - 1, n) linear systems and so suits the games of a few
 * players of the book.
 */
export function corePoint(players, v) {
  const n = players.length;
  const coalitions = [];
  for (let size = 1; size <= n; size++) coalitions.push(...combinations(players, size));
  const rows = coalitions.map((c) => players.map((i) => (c.includes(i) ? 1 : 0)));
  const values = coalitions.map((c) => v(new Set(c)));
  const tol = 1e-9 * Math.max(1, ...values.map(Math.abs));
  let best = null, bestSum = Infinity;
  for (const tight of combinations(coalitions.map((_, k) => k), n)) {
    const x = solveLinear(tight.map((k) => rows[k]), tight.map((k) => values[k]));
    if (!x || !rows.every((row, k) => row.reduce((s, a, i) => s + a * x[i], 0) >= values[k] - tol)) continue;
    const sum = x.reduce((a, b) => a + b, 0);
    if (sum < bestSum - tol) { best = x; bestSum = sum; }
  }
  if (best === null || bestSum > v(new Set(players)) + tol) return null;
  return new Map(players.map((i, k) => [i, best[k] + 0]));
}

/**
 * True if the core of the cooperative game (players, v) is empty [Section 18.3], i.e., if every
 * division of v(N) leaves some coalition that would be better off on its own.
 */
export function isCoreEmpty(players, v) {
  return corePoint(players, v) === null;
}

// 18.2.4 Extensive-form games

/**
 * Solve a finite extensive-form game of perfect information by backward induction
 * [Section 18.2.4]. A leaf of tree is an array of payoffs, one per player (the players being
 * numbered from 0); a decision node is a pair [player, moves], moves being an object or a Map
 * from each action to its subtree, where player chooses the action. At each node the player
 * picks the action whose subtree gives it the largest payoff (the first such action, on ties),
 * so the choices make up a subgame-perfect equilibrium. Returns [payoffs, strategy], the payoffs
 * of the equilibrium and the strategy as a Map from the history of a decision node (the actions
 * that lead to it from the root, joined by commas, '' for the root) to the action chosen there;
 * the equilibrium path is the sequence of the actions chosen from the root on.
 */
export function backwardInduction(tree, history = []) {
  const isNode = tree.length === 2 && typeof tree[1] === 'object' && !Array.isArray(tree[1]);
  if (!isNode) return [[...tree], new Map()];
  const [player, moves] = tree, strategy = new Map();
  let best = null;
  for (const [action, subtree] of moves instanceof Map ? moves : Object.entries(moves)) {
    const [payoffs, substrategy] = backwardInduction(subtree, [...history, action]);
    for (const [h, a] of substrategy) strategy.set(h, a);
    if (best === null || payoffs[player] > best[1][player]) best = [action, payoffs];
  }
  strategy.set(history.join(','), best[0]);
  return [best[1], strategy];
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
