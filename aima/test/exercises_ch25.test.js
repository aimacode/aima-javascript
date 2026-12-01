import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MCLmap, monteCarloLocalization } from '../robotics.js';
import { mulberry32 } from '../learning.js';
import { Problem, OnlineDFSAgent, SlidingManipulatorsProblem, hillClimbing, seed } from '../search.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// A corridor of four cells: facing north, the right range sensor reads 4, 3, 2, 1 in columns 0..3
const corridor = new MCLmap([[0, 0, 0, 0]]);
const pz = [0.8, 0.4, 0.1, 0.1];
const stay = ([x, y]) => [x, y, 0];
const sensor = (z, ray) => (z ? pz[4 - ray] : 1 - pz[4 - ray]);

// The exact distribution of one resampled particle after weighting N uniform samples by z = true
function exact(N) {
  const out = [0, 0, 0, 0];
  for (let m = 0; m < 4 ** N; m++) {
    const xs = Array.from({ length: N }, (_, k) => Math.floor(m / 4 ** k) % 4), total = xs.reduce((s, x) => s + pz[x], 0);
    for (const x of xs) out[x] += pz[x] / total / 4 ** N;
  }
  return out;
}

// 25-Robotics/ex_1
test('ch25_ex1: one MCL resample is biased for finite N and tends to the posterior', () => {
  const posterior = pz.map((p) => p / pz.reduce((a, b) => a + b, 0));
  const kl = (P) => P.reduce((s, p, i) => s + (p ? p * Math.log(p / posterior[i]) : 0), 0);
  const dists = [1, 2, 3, 4, 5, 6].map(exact);
  dists[0].forEach((p) => close(p, 0.25, 1e-12));
  for (const d of dists) close(d.reduce((a, b) => a + b, 0), 1, 1e-12);
  for (let i = 1; i < dists.length; i++) assert.ok(kl(dists[i]) < kl(dists[i - 1]));
  assert.ok(kl(dists[5]) > 0);
  // the first particle MCL resamples from N = 2 uniform samples follows the exact distribution
  const rng = mulberry32(25), counts = [0, 0, 0, 0], runs = 4000;
  for (let r = 0; r < runs; r++) {
    // the sensor reads z = true; the dummy reading 1 of the other sensors is ignored
    const S = monteCarloLocalization({ v: [0, 0], w: 0 }, [-1, true], 2, stay, (z, ray) => (z === -1 ? 1 : sensor(z, ray)), corridor, undefined, rng);
    counts[S[0][1]] += 1;
  }
  counts.forEach((c, i) => close(c / runs, dists[1][i], 0.03));  // as in the community answer: Q_N and KL(Q_N, P), KL(P, Q_N) for N = 2, 5, 10
  const table = [[2, ['0.3681', '0.3042', '0.1639', '0.1639'], '0.1293', '0.1149'], [5, ['0.4886', '0.3115', '0.1000', '0.1000'], '0.0176', '0.0168'],
    [10, ['0.5328', '0.3006', '0.0833', '0.0833'], '0.0036', '0.0035']];
  for (const [n, row, klQP, klPQ] of table) {
    const q = exact(n);
    assert.deepEqual(q.map((x) => x.toFixed(4)), row);
    assert.equal(q.reduce((sum, a, i) => sum + a * Math.log(a / posterior[i]), 0).toFixed(4), klQP);
    assert.equal(q.reduce((sum, a, i) => sum + posterior[i] * Math.log(posterior[i] / a), 0).toFixed(4), klPQ);
  }
});

// 25-Robotics/ex_5
test('ch25_ex5: the inverse kinematics of the two-link arm has two solutions inside its reach', () => {
  // base 60 cm, upper arm and forearm 40 cm each
  const forward = (s, e) => [40 * Math.cos(s) + 40 * Math.cos(s + e), 60 + 40 * Math.sin(s) + 40 * Math.sin(s + e)];
  const inverse = (x, z) => {
    const rho = Math.hypot(x, z - 60), gamma = Math.atan2(z - 60, x);
    if (rho > 80) return [];
    // at full reach (up to the rounding of the coordinates) the elbow is straight and the two solutions coincide
    const e = rho > 80 - 1e-9 ? 0 : 2 * Math.acos(rho / 80);
    return e === 0 ? [[gamma, 0]] : [[gamma - e / 2, e], [gamma + e / 2, -e]];
  };
  const rng = mulberry32(5);
  for (let i = 0; i < 200; i++) {
    const [x, z] = forward(-Math.PI + 2 * Math.PI * rng(), -3 + 6 * rng()), solutions = inverse(x, z);
    assert.equal(solutions.length, 2); // as in the community answer: elbow up and elbow down
    for (const [s, e] of solutions) forward(s, e).forEach((v, k) => close(v, [x, z][k], 1e-9));
  }
  assert.equal(inverse(80 * Math.cos(0.3), 60 + 80 * Math.sin(0.3)).length, 1); // as in the community answer: rho = 80
  assert.deepEqual(inverse(81, 60), []);
});

// 25-Robotics/ex_9
test('ch25_ex9: the reachable positions of two noisy rotations are not a Gaussian ellipse', () => {
  // orientations in degrees after the two rotations
  const rad = (d) => (d * Math.PI) / 180;
  const final = (p1, p2) => [Math.cos(rad(p1)) + 2 * Math.cos(rad(p2)), Math.sin(rad(p1)) + 2 * Math.sin(rad(p2))];
  const [x, y] = final(60, 85);
  assert.ok(x.toFixed(3) === '0.674' && y.toFixed(3) === '2.858'); // as in the community answer
  let [xmin, xmax, ymin, ymax, pmin, pmax] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let a = -100; a <= 100; a++) {
    for (let b = -100; b <= 100; b++) {
      const phi = 85 + a / 10 + b / 10, [fx, fy] = final(60 + a / 10, phi);
      [xmin, xmax, ymin, ymax] = [Math.min(xmin, fx), Math.max(xmax, fx), Math.min(ymin, fy), Math.max(ymax, fy)];
      [pmin, pmax] = [Math.min(pmin, phi), Math.max(pmax, phi)];
    }
  }
  assert.deepEqual([xmin, xmax].map((v) => v.toFixed(3)), ['-0.176', '1.488']); // as in the community answer
  assert.deepEqual([ymin, ymax].map((v) => v.toFixed(3)), ['2.579', '2.940']); // as in the community answer
  assert.deepEqual([pmin, pmax], [65, 105]); // as in the community answer
  assert.deepEqual([[50, 65], [50, 85], [70, 85], [70, 105]].map(([p1, p2]) => final(p1, p2)[1].toFixed(3)), ['2.579', '2.758', '2.932', '2.872']); // as in the community answer
  // part (c): the mean of points of the unit circle lies inside it
  const rng = mulberry32(9);
  let cx = 0, cy = 0;
  for (let i = 0; i < 20000; i++) {
    const t = Math.PI / 2 + rad(10) * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    cx += Math.cos(t) / 20000;
    cy += Math.sin(t) / 20000;
  }
  assert.ok(Math.hypot(cx, cy) < 0.99);
});

// 25-Robotics/ex_2
test('ch25_ex2: MCL concentrates the particles near the true pose after a few moves', () => {
  const m = new MCLmap([
    [0, 0, 0, 0, 0, 1, 0, 0],
    [0, 1, 1, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 1, 1, 0, 1],
    [1, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 1, 0, 0]]);
  const move = ([x, y, o], v, w) => {
    o = (o + w) % 4;
    for (let k = 0; k < o; k++) v = [v[1], -v[0]];
    return [x + v[0], y + v[1], o];
  };
  const sensor = (z, ray) => (z === ray ? 0.8 : Math.abs(z - ray) <= 1 ? 0.05 : 0.001);
  const read = (s) => [0, 1, 2, 3].map((j) => m.rayCast(j, s));
  const rng = mulberry32(2), path = [[3, 1, 0], [3, 2, 0], [3, 3, 0], [3, 4, 0]];
  let S = monteCarloLocalization({ v: [0, 0], w: 0 }, read(path[0]), 2000, move, sensor, m, undefined, rng);
  for (const s of path.slice(1)) S = monteCarloLocalization({ v: [0, 1], w: 0 }, read(s), 2000, move, sensor, m, S, rng);
  const [tx, ty] = path.at(-1);
  const near = S.filter(([x, y]) => Math.abs(x - tx) + Math.abs(y - ty) <= 1).length;
  assert.ok(near > 0.7 * S.length, String(near));
});

const steps4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const inGrid = (grid, r, c) => r >= 0 && r < grid.length && c >= 0 && c < grid[0].length;

// The connected obstacles of a Boolean grid: a Map from 'r,c' to the label of its obstacle
function components(grid) {
  const labels = new Map();
  let k = 0;
  grid.forEach((row, r) => row.forEach((x, c) => {
    if (!x || labels.has(`${r},${c}`)) return;
    k += 1;
    const frontier = [[r, c]];
    labels.set(`${r},${c}`, k);
    while (frontier.length) {
      const [a, b] = frontier.pop();
      for (const [dr, dc] of steps4) {
        const n = [a + dr, b + dc];
        if (inGrid(grid, ...n) && grid[n[0]][n[1]] && !labels.has(`${n}`)) { labels.set(`${n}`, k); frontier.push(n); }
      }
    }
  }));
  return labels;
}

// The free cells as far (in grid steps) from two different obstacles as from the nearest: a
// wavefront from every obstacle cell, labelled by obstacle
function voronoi(grid) {
  const dist = new Map(), owner = new Map(), frontier = [];
  for (const [cell, k] of components(grid)) { dist.set(cell, 0); owner.set(cell, new Set([k])); frontier.push(cell.split(',').map(Number)); }
  for (let i = 0; i < frontier.length; i++) {
    const [r, c] = frontier[i], here = `${r},${c}`;
    for (const [dr, dc] of steps4) {
      const n = [r + dr, c + dc], key = `${n}`;
      if (!inGrid(grid, ...n)) continue;
      if (!dist.has(key)) { dist.set(key, dist.get(here) + 1); owner.set(key, new Set(owner.get(here))); frontier.push(n); }
      else if (dist.get(key) === dist.get(here) + 1) for (const o of owner.get(here)) owner.get(key).add(o);
    }
  }
  return new Set([...dist.keys()].filter((key) => { const [r, c] = key.split(',').map(Number); return !grid[r][c] && owner.get(key).size > 1; }));
}

// 25-Robotics/ex_7
test('ch25_ex7: the Voronoi cells of a grid are equidistant from two obstacles', () => {
  const rng = mulberry32(7);
  let tested = 0;
  for (let trial = 0; trial < 20; trial++) {
    const grid = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => rng() < 0.15));
    const labels = components(grid);
    if (new Set(labels.values()).size < 2) continue;
    tested += 1;
    const cells = voronoi(grid);
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (grid[r][c]) continue;
        const nearest = new Map();
        for (const [cell, k] of labels) {
          const [orow, ocol] = cell.split(',').map(Number), d = Math.abs(orow - r) + Math.abs(ocol - c);
          nearest.set(k, Math.min(nearest.get(k) ?? d, d));
        }
        const best = [...nearest.values()].sort((a, b) => a - b);
        assert.equal(cells.has(`${r},${c}`), best.length > 1 && best[0] === best[1]);
      }
    }
  }
  assert.ok(tested >= 5);
});

// An unknown grid maze: at each cell the robot senses which neighbours are free
class Maze extends Problem {
  constructor(grid, start, goal) { super(start, goal); this.grid = grid; }
  actions(state) {
    const [r, c] = state.split(',').map(Number);
    return ['D', 'U', 'R', 'L'].filter((_, i) => inGrid(this.grid, r + steps4[i][0], c + steps4[i][1]) && !this.grid[r + steps4[i][0]][c + steps4[i][1]]);
  }
}

// 25-Robotics/ex_10
test('ch25_ex10: an online depth-first agent explores unknown mazes to the goal', () => {
  const rng = mulberry32(10), move = (s, a) => { const [r, c] = s.split(',').map(Number), [dr, dc] = steps4['DURL'.indexOf(a)]; return `${r + dr},${c + dc}`; };
  let tested = 0;
  while (tested < 10) {
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => rng() < 0.3));
    grid[0][0] = grid[7][7] = false;
    const maze = new Maze(grid, '0,0', '7,7');
    // the cells reachable from the start
    const free = new Set(['0,0']), stack = ['0,0'];
    while (stack.length) { const s = stack.pop(); for (const a of maze.actions(s)) { const n = move(s, a); if (!free.has(n)) { free.add(n); stack.push(n); } } }
    if (!free.has('7,7')) continue;
    tested += 1;
    const agent = new OnlineDFSAgent(maze);
    // every action of every cell is tried once, and each try is undone at most once by backtracking
    const bound = 2 * [...free].reduce((n, c) => n + maze.actions(c).length, 0);
    let state = '0,0';
    for (let k = 0; k < bound; k++) {
      const action = agent.program(state);
      if (action === null) break;
      assert.ok(maze.actions(state).includes(action));
      state = move(state, action);
    }
    assert.equal(state, '7,7');
  }
});

// 25-Robotics/ex_4
test('ch25_ex4: hill climbing on the potential stops with B above A; an extra term reaches the goal', () => {
  const start = [-0.5, 7], goal = [-0.5, -7], plain = new SlidingManipulatorsProblem(start, goal);
  // rewards A for leaving the path of B (|x| >= 2.5) while B has not gone past A
  const outOfTheWay = ([x, y]) => plain.defaultPotential([x, y]) + (y > -2 ? 10 * Math.max(0, 2.5 - Math.abs(x)) : 0);
  const helped = new SlidingManipulatorsProblem(start, goal, { potential: outOfTheWay });
  for (let s = 0; s < 50; s++) { // hillClimbing breaks ties at random
    seed(s);
    const stuck = hillClimbing(plain);
    assert.ok(String(stuck) !== String(goal) && stuck[1] > 2); // B stops above A
    assert.ok(plain.actions(stuck).every((a) => plain.value(plain.result(stuck, a)) < plain.value(stuck)));
    assert.deepEqual(hillClimbing(helped), goal);
  }
});
