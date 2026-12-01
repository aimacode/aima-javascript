// A* search of the aima library on a grid with a wall, with a choice of heuristics.
// The problem records the cells in the order A* expands them, and the f = g + h of
// each one; the diagram colors the expanded cells by f and draws the contours
// between the bands of f.
import { GridProblem, astarSearch, stateKey } from '../aima/search.js';

const WIDTH = 50, HEIGHT = 30, CELL = 11, BAND = 5;
const START = [8, 20], GOAL = [44, 8];
// A cup open toward the start, between the start and the goal
const WALLS = [];
for (let y = 4; y <= 25; y++) WALLS.push([30, y]);
for (let x = 18; x < 30; x++) WALLS.push([x, 4], [x, 25]);

const colors = {
  empty: 'hsl(0, 2%, 92%)',
  wall: 'hsl(0, 2%, 45%)',
  contour: 'hsl(209, 100%, 20%)',
  path: 'Crimson',
  end: 'hsl(209, 100%, 20%)',
};
// Expanded cells: the larger f, the darker
const fill = (f, fMax) => `hsl(200, 50%, ${88 - 43 * Math.min(f / fMax, 1)}%)`;

// Runs A* with h = weight * Manhattan distance; returns the expanded cells with
// their f in expansion order, and the goal node.
function search(weight) {
  const problem = new GridProblem(START, GOAL, WIDTH, HEIGHT, WALLS);
  const best = new Map(), expanded = [];
  const h = (node) => {
    const v = weight * problem.h(node);
    const key = stateKey(node.state);
    best.set(key, Math.min(best.get(key) ?? Infinity, node.pathCost + v));
    return v;
  };
  const actions = problem.actions.bind(problem);
  problem.actions = (state) => {
    // The node expanded is the one of least f among those generated for the cell
    expanded.push({ cell: state, f: best.get(stateKey(state)) });
    return actions(state);
  };
  const goal = astarSearch(problem, h);
  return { expanded, goal };
}

const SCALE = 2;

function draw(canvas, result, count, fMax) {
  const ctx = canvas.getContext('2d');
  // the canvas has SCALE pixels per unit, so that it stays sharp when shown larger
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  const px = (x) => x * CELL, py = (y) => (HEIGHT - 1 - y) * CELL;
  ctx.fillStyle = colors.empty;
  ctx.fillRect(0, 0, WIDTH * CELL, HEIGHT * CELL);
  ctx.fillStyle = colors.wall;
  for (const [x, y] of WALLS) ctx.fillRect(px(x), py(y), CELL, CELL);
  const band = new Map();
  for (const { cell, f } of result.expanded.slice(0, count)) {
    ctx.fillStyle = fill(f, fMax);
    ctx.fillRect(px(cell[0]), py(cell[1]), CELL, CELL);
    band.set(stateKey(cell), Math.floor(f / BAND));
  }
  // A contour runs between two expanded cells in different bands of f
  ctx.strokeStyle = colors.contour;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [key, b] of band) {
    const [x, y] = JSON.parse(key);
    const right = band.get(stateKey([x + 1, y])), below = band.get(stateKey([x, y - 1]));
    if (right !== undefined && right !== b) { ctx.moveTo(px(x + 1), py(y)); ctx.lineTo(px(x + 1), py(y) + CELL); }
    if (below !== undefined && below !== b) { ctx.moveTo(px(x), py(y) + CELL); ctx.lineTo(px(x) + CELL, py(y) + CELL); }
  }
  ctx.stroke();
  if (count >= result.expanded.length) {
    ctx.strokeStyle = colors.path;
    ctx.lineWidth = 3;
    ctx.beginPath();
    result.goal.pathStates().forEach(([x, y], i) => {
      const cx = px(x) + CELL / 2, cy = py(y) + CELL / 2;
      if (i) ctx.lineTo(cx, cy); else ctx.moveTo(cx, cy);
    });
    ctx.stroke();
  }
  ctx.fillStyle = colors.end;
  for (const [x, y] of [START, GOAL]) {
    ctx.beginPath(); ctx.arc(px(x) + CELL / 2, py(y) + CELL / 2, CELL / 2 + 1, 0, 2 * Math.PI); ctx.fill();
  }
}

$(document).ready(function() {
  const canvas = document.getElementById('aStarHeuristicsCanvas');
  canvas.width = WIDTH * CELL * SCALE;
  canvas.height = HEIGHT * CELL * SCALE;
  // The cost of a shortest path, found with the admissible Manhattan distance
  const shortest = search(1).goal.pathCost;

  function init() {
    const weight = Number($('#aStarHeuristicsSelect').val());
    const result = search(weight);
    const total = result.expanded.length;
    const fMax = Math.max(...result.expanded.map((e) => e.f));
    const render = function(count) {
      draw(canvas, result, count, fMax);
      const last = count > 0 ? result.expanded[count - 1].f : 0;
      $('#aStarHeuristicsText').text(`${count} of ${total} nodes expanded, f of the last one: ${last}` +
        (count >= total ? `; path cost ${result.goal.pathCost} (shortest ${shortest})` : ''));
    };
    const ac = new AnimationController({
      selector: '#aStarHeuristicsAC',
      min: 0,
      max: total,
      renderer: render
    });
    // Start from the end of the search, the slider goes back through it
    ac.slider.property('value', total);
    render(total);
  }

  $('#aStarHeuristicsSelect').change(init);
  $('#aStarHeuristicsLegendLow').css('background-color', fill(0, 1));
  $('#aStarHeuristicsLegendHigh').css('background-color', fill(1, 1));
  $('#aStarHeuristicsLegendWall').css('background-color', colors.wall);
  $('#aStarHeuristicsLegendPath').css('background-color', colors.path);
  init();
});
