import {
  backtrackingSearch, firstUnassignedVariable, mrv, degree, mrvDegree,
  unorderedDomainValues, lcv, noInference, forwardChecking
} from '../aima/csp.js';

//Basic implementation of Fisher-Yates (aka Knuth) Array Shuffle algorithm
export function shuffleArray(original) {
  let arr = original.slice();
  let count = arr.length;
  let temp, rIndex;
  while (count > 0) {
    rIndex = Math.floor(Math.random() * count);
    count = count - 1;
    temp = arr[count];
    arr[count] = arr[rIndex];
    arr[rIndex] = temp;
  }
  return arr;
}

//Runs the backtracking search of aima/csp.js on csp with the chosen heuristics
//({mrv, degree, lcv, fc}) and records a frame after every assignment (once the
//inference is done) and every backtrack.
export function traceBacktracking(csp, heuristics) {
  const select = heuristics.mrv ? (heuristics.degree ? mrvDegree : mrv) :
    (heuristics.degree ? degree : firstUnassignedVariable);
  const order = heuristics.lcv ? lcv : unorderedDomainValues;
  const inference = heuristics.fc ? forwardChecking : noInference;
  const frames = [];
  const record = (assignment, frame) => {
    let domains = {};
    for (const v of csp.variables) {
      domains[v] = csp.currDomains[v].slice();
    }
    frames.push(Object.assign({
      assignment: Object.entries(assignment),
      domains: domains,
      assignments: csp.nassigns
    }, frame));
  };
  const tracedInference = (c, variable, value, assignment, removals) => {
    const ok = inference(c, variable, value, assignment, removals);
    record(assignment, { variable: variable, value: value, wipeout: !ok });
    return ok;
  };
  //The search calls unassign when no value of the variable leads to a solution
  const unassign = csp.unassign.bind(csp);
  csp.unassign = (variable, assignment) => {
    unassign(variable, assignment);
    record(assignment, { variable: variable, backtrack: true });
  };
  csp.supportPruning();
  record({}, {});
  const solution = backtrackingSearch(csp, select, order, tracedInference);
  if (solution) {
    record(solution, { solved: true });
  }
  return frames;
}
