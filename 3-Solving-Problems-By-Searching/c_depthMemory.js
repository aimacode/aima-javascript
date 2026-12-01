// Nodes kept in memory by breadth-first search and by iterative deepening search
// on a tree with branching factor 3 and depth 5. Both searches are the ones of the
// aima library; the problem records the order in which they visit (goal-test) and
// expand the nodes, and the diagram replays that record one visited node per step.
import { Problem, breadthFirstGraphSearch, iterativeDeepeningSearch } from '../aima/search.js';

const BRANCHING = 3, DEPTH = 5;

// A node of the tree is the string of the child indices on the path from the root.
class TreeProblem extends Problem {
  constructor(goal) { super('', goal); this.record = []; }
  actions(state) {
    this.record.push(['expand', state]);
    return state.length < DEPTH ? [...Array(BRANCHING).keys()].map(String) : [];
  }
  result(state, action) { return state + action; }
  goalTest(state) {
    this.record.push(['visit', state]);
    return state === this.goal;
  }
}

// The record of a search, cut into steps: steps[k] lists the events up to the k-th visit.
function steps(record) {
  const out = [];
  record.forEach((event, i) => { if (event[0] === 'visit') out.push(i + 1); });
  return out;
}

// What breadth-first search holds after `count` events: the expanded nodes and the
// frontier (generated but not yet expanded).
function bfsState(record, count) {
  const expanded = new Set(), frontier = new Set();
  for (const [kind, state] of record.slice(0, count)) {
    if (kind === 'visit') frontier.add(state);
    else { frontier.delete(state); expanded.add(state); }
  }
  return { expanded, frontier, memory: frontier.size };
}

// What depth-limited search holds after `count` events: the path to the node it
// is visiting and the children of that path not visited yet, which recursion keeps
// on the stack. The nodes visited before in the same iteration are forgotten.
function idsState(record, count) {
  const visited = new Set();
  let current = '', iteration = -1;
  for (const [kind, state] of record.slice(0, count)) {
    if (kind !== 'visit') continue;
    if (state === '') { iteration++; visited.clear(); }
    visited.add(state);
    current = state;
  }
  const path = new Set(), frontier = new Set();
  for (let d = 0; d <= current.length; d++) path.add(current.slice(0, d));
  for (let d = 0; d < current.length; d++) {
    for (let c = Number(current[d]) + 1; c < BRANCHING; c++) frontier.add(current.slice(0, d) + c);
  }
  return { expanded: visited, path, frontier, memory: path.size + frontier.size, limit: iteration };
}

const colors = {
  unexplored: 'hsl(0, 2%, 76%)',
  expanded: 'hsl(200,50%,70%)',
  frontier: 'hsl(0,50%,75%)',
  path: 'hsl(126, 100%, 69%)',
  goal: 'hsl(209, 100%, 20%)',
  edge: 'hsl(0, 2%, 80%)',
  bfsLine: 'hsl(200,50%,45%)',
  idsLine: 'hsl(0,50%,55%)',
};

// Radial layout: the root in the middle, depth d on the circle of radius d * ring.
function layout(size) {
  const pos = {}, ring = (size / 2 - 10) / DEPTH;
  const place = (state) => {
    const d = state.length;
    let index = 0;
    for (const c of state) index = index * BRANCHING + Number(c);
    const angle = (index + 0.5) / Math.pow(BRANCHING, d) * 2 * Math.PI;
    pos[state] = [size / 2 + d * ring * Math.cos(angle), size / 2 + d * ring * Math.sin(angle)];
    if (d < DEPTH) for (let c = 0; c < BRANCHING; c++) place(state + c);
  };
  place('');
  return pos;
}

function drawTree(canvas, pos, goal, state) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = 1;
  for (const s in pos) {
    if (s === '') continue;
    const [x1, y1] = pos[s.slice(0, -1)], [x2, y2] = pos[s];
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  for (const s in pos) {
    let color = colors.unexplored;
    if (state.expanded.has(s)) color = colors.expanded;
    if (state.frontier.has(s)) color = colors.frontier;
    if (state.path && state.path.has(s)) color = colors.path;
    const r = s === goal ? 7 : 6 - s.length * 0.6;
    ctx.fillStyle = s === goal ? colors.goal : color;
    ctx.beginPath(); ctx.arc(pos[s][0], pos[s][1], r, 0, 2 * Math.PI); ctx.fill();
  }
}

// Nodes in memory against the step, one line per search, a mark at the current step.
function drawChart(canvas, bfsMemory, idsMemory, step) {
  const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  const left = 40, bottom = h - 25, top = 10, right = w - 10;
  const n = Math.max(bfsMemory.length, idsMemory.length) - 1;
  const max = Math.max(...bfsMemory, ...idsMemory);
  const x = (i) => left + (right - left) * i / n, y = (v) => bottom - (bottom - top) * v / max;
  ctx.clearRect(0, 0, w, h);
  ctx.font = '12px sans-serif';
  ctx.fillStyle = 'black';
  ctx.strokeStyle = 'hsl(0, 0%, 70%)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(left, top); ctx.lineTo(left, bottom); ctx.lineTo(right, bottom); ctx.stroke();
  ctx.textAlign = 'right';
  ctx.fillText(max, left - 4, top + 8);
  ctx.textAlign = 'left';
  ctx.fillText('nodes in memory', left + 6, top + 8);
  ctx.fillText(0, left - 4, bottom);
  ctx.textAlign = 'center';
  ctx.fillText('step (nodes visited)', (left + right) / 2, h - 5);
  for (const [series, color] of [[bfsMemory, colors.bfsLine], [idsMemory, colors.idsLine]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    series.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
    ctx.stroke();
  }
  ctx.strokeStyle = 'black';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x(step), top); ctx.lineTo(x(step), bottom); ctx.stroke();
}

const nodes = (n) => `${n} node${n === 1 ? '' : 's'}`;

$(document).ready(function() {
  const root = document.getElementById('depthMemory');
  const bfsCanvas = root.querySelector('#memoryBfsCanvas');
  const idsCanvas = root.querySelector('#memoryIdsCanvas');
  const chart = root.querySelector('#memoryChartCanvas');
  const pos = layout(bfsCanvas.width);

  function init() {
    // The goal is a random node at the deepest level
    let goal = '';
    for (let d = 0; d < DEPTH; d++) goal += Math.floor(Math.random() * BRANCHING);
    const bfs = new TreeProblem(goal), ids = new TreeProblem(goal);
    breadthFirstGraphSearch(bfs);
    iterativeDeepeningSearch(ids);
    const bfsSteps = steps(bfs.record), idsSteps = steps(ids.record);
    const bfsMemory = bfsSteps.map((count) => bfsState(bfs.record, count).memory);
    const idsMemory = idsSteps.map((count) => idsState(ids.record, count).memory);

    const render = function(step) {
      const b = bfsState(bfs.record, bfsSteps[Math.min(step, bfsSteps.length - 1)]);
      const i = idsState(ids.record, idsSteps[Math.min(step, idsSteps.length - 1)]);
      drawTree(bfsCanvas, pos, goal, b);
      drawTree(idsCanvas, pos, goal, i);
      drawChart(chart, bfsMemory, idsMemory, step);
      const bfsDone = step >= bfsSteps.length - 1, idsDone = step >= idsSteps.length - 1;
      $('#memoryBfsText').text(`${nodes(b.memory)} in memory (at most ${Math.max(...bfsMemory.slice(0, step + 1))})` +
        (bfsDone ? `, goal found after ${bfsSteps.length} visits` : ''));
      $('#memoryIdsText').text(`depth limit ${i.limit}: ${nodes(i.memory)} in memory ` +
        `(at most ${Math.max(...idsMemory.slice(0, step + 1))})` +
        (idsDone ? `, goal found after ${idsSteps.length} visits` : ''));
    };
    const ac = new AnimationController({
      selector: '#memoryAC',
      min: 0,
      max: Math.max(bfsSteps.length, idsSteps.length) - 1,
      renderer: render
    });
    ac.renderFirst();
  }

  $('#memoryRestartButton').click(init);
  $('#memoryExpanded').css('background-color', colors.expanded);
  $('#memoryFrontier').css('background-color', colors.frontier);
  $('#memoryPath').css('background-color', colors.path);
  $('#memoryGoal').css('background-color', colors.goal);
  $('#memoryBfsLine').css('background-color', colors.bfsLine);
  $('#memoryIdsLine').css('background-color', colors.idsLine);
  init();
});
