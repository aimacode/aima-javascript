import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Action, PlanningProblem, ForwardPlan, AngelicHLA, AngelicNode, RealWorldPlanningProblem, blocksWorld } from '../planning.js';
import { Problem, andOrGraphSearch } from '../search.js';
import { expr, ttEntails, plTrue } from '../logic.js';

const stateKey = (s) => [...s].sort().join(' & ');

// 11-Planning-And-Acting-In-The-Real-World/ex_5
test('ch11_ex5: the pessimistic reachable sets are subsets of the optimistic ones', () => {
  const cases = [
    ['B', [new AngelicHLA('h1', 'B', '$+A & $-B'), new AngelicHLA('h2', 'A', '$$A & $$C')],
      [new AngelicHLA('h1', 'B', 'A & ~B'), new AngelicHLA('h2', 'A', 'A & C')]],
    ['At(Home) & Have(Cash)', [new AngelicHLA('Go(Home, SFO)', 'At(Home)', '$+At(SFO) & $-At(Home)')],
      [new AngelicHLA('Go(Home, SFO)', 'At(Home)', '$+At(SFO) & ~At(Home)')]],
  ];
  for (const [init, opt, pes] of cases) {
    const problem = new RealWorldPlanningProblem(init, 'A', []);
    const node = new AngelicNode(problem.initial, null, opt, pes);
    const o = RealWorldPlanningProblem.reachOpt(problem.initial, node), p = RealWorldPlanningProblem.reachPes(problem.initial, node);
    assert.equal(o.length, p.length);
    p.forEach((states, i) => {
      const optimistic = new Set(o[i].map(stateKey));
      for (const s of states) assert.ok(optimistic.has(stateKey(s)), `step ${i}: ${s}`);
    });
    assert.ok(p.at(-1).length > 0);
  }
  // as in the community answer: 4 optimistic and 2 pessimistic states after the HLA, and the
  // pessimistic set contains a goal state
  const problem = new RealWorldPlanningProblem('At(Home) & Have(Cash)', 'At(SFO)', []);
  const node = new AngelicNode(problem.initial, null, cases[1][1], cases[1][2]);
  const o = RealWorldPlanningProblem.reachOpt(problem.initial, node), p = RealWorldPlanningProblem.reachPes(problem.initial, node);
  assert.deepEqual([o[1].length, p[1].length], [4, 2]);
  assert.ok(problem.intersectsGoal(o).length > 0);
  assert.ok(problem.intersectsGoal(p).length > 0);
});

// 11-Planning-And-Acting-In-The-Real-World/ex_7
test('ch11_ex7: swapping two registers takes three assignments through a temporary', () => {
  const swap = () => new PlanningProblem('Value(R1, Va) & Value(R2, Vb) & Value(T, Vz)', 'Value(R1, Vb) & Value(R2, Va)', [
    new Action('Assign(x, y, v, w)', 'Value(y, v) & Value(x, w)', 'Value(x, v) & ~Value(x, w)',
      'Register(x) & Register(y) & Val(v) & Val(w)')],
  'Register(R1) & Register(R2) & Register(T) & Val(Va) & Val(Vb) & Val(Vz)');
  const plan = new ForwardPlan(swap()).search();
  assert.equal(plan.length, 3);
  const p = swap();
  for (const a of plan) p.act(String(a));
  assert.ok(p.goalTest());
  assert.ok(plan.some((a) => a.args[0] === 'T'));
  // the formulation of the community answer: no plan with only the two variables, and T = X; X = Y;
  // Y = T works, as in the community answer
  const assignment = (temporary) => new PlanningProblem(`Value(X, A) & Value(Y, B)${temporary ? ' & Value(T, C)' : ''}`,
    'Value(X, B) & Value(Y, A)', [new Action('Assign(v, w, a, b)', 'Value(v, a) & Value(w, b)', 'Value(v, b) & ~Value(v, a)',
      'Var(v) & Var(w) & Val(a) & Val(b)')],
    [...['X', 'Y', ...(temporary ? ['T'] : [])].map((v) => `Var(${v})`), 'Val(A)', 'Val(B)', 'Val(C)'].join(' & '));
  const fp = new ForwardPlan(assignment(false)), seen = new Set([stateKey(fp.initial)]), queue = [fp.initial];
  for (let h = 0; h < queue.length; h++) {
    assert.ok(!fp.goalTest(queue[h]));
    for (const a of fp.actions(queue[h])) {
      const c = fp.result(queue[h], a);
      if (!seen.has(stateKey(c))) { seen.add(stateKey(c)); queue.push(c); }
    }
  }
  const q = assignment(true);
  for (const a of ['Assign(T, X, C, A)', 'Assign(X, Y, A, B)', 'Assign(Y, T, B, A)']) q.act(a);
  assert.ok(q.goalTest());
});

// The precondition, add list and delete list of a sequence of STRIPS steps taken as one action:
// a precondition is needed unless an earlier step provides it
function summarise(steps) {
  let pre = new Set(), add = new Set(), del = new Set();
  for (const [p, a, d] of steps) {
    for (const x of p) if (!add.has(x)) pre.add(x);
    add = new Set([...[...add].filter((x) => !d.has(x)), ...a]);
    del = new Set([...[...del].filter((x) => !a.has(x)), ...d]);
  }
  return [pre, add, del];
}

// A ground STRIPS step applied to a set of fluents, or null
const apply = (state, [pre, add, del]) => ([...pre].every((x) => state.has(x))
  ? new Set([...[...state].filter((x) => !del.has(x)), ...add]) : null);
const setKey = (s) => (s === null ? 'null' : [...s].sort().join(','));

// 11-Planning-And-Acting-In-The-Real-World/ex_9
test('ch11_ex9: Flip maps a 1-CNF belief state to a 1-CNF one', () => {
  // as in the community answer: Flip (when L: ~L, when ~L: L) maps a 1-CNF belief state to a 1-CNF one,
  // with L negated if it is known and the belief state unchanged if it is not
  const flip = '(L1 <=> ~L0) & (M1 <=> M0)', pairs = [[true, true], [true, false], [false, true], [false, false]];
  const lit = (v, x) => (v ? x : `~${x}`);
  const possibleAfter = (belief) => pairs.filter(([l, m]) => !ttEntails(expr(`${flip} & ${belief}`), expr(`~(${lit(l, 'L1')} & ${lit(m, 'M1')})`))).map(String);
  for (const [belief, after] of [['L0 & M0', '~L1 & M1'], ['~L0 & M0', 'L1 & M1'], ['M0', 'M1'], ['~M0', '~M1']]) {
    assert.deepEqual(possibleAfter(belief), pairs.filter(([l, m]) => plTrue(expr(after), { L1: l, M1: m })).map(String));
  }
});

// 11-Planning-And-Acting-In-The-Real-World/ex_3
test('ch11_ex3: an HLA summarised from its single refinement acts like the primitive sequence', () => {
  const S = (...xs) => new Set(xs);
  const steps = [[S('AtHome', 'HaveCar'), S('AtParking'), S('AtHome')], [S('AtParking'), S('AtSFO'), S('AtParking')],
    [S('AtSFO', 'HaveCash'), S('HaveTicket'), S('HaveCash')]];
  const hla = summarise(steps);
  // as in the community answer: Pre collects the preconditions no earlier step supplies, Eff the net effect
  assert.deepEqual(hla.map((x) => [...x].sort()), [['AtHome', 'HaveCar', 'HaveCash'], ['AtSFO', 'HaveTicket'], ['AtHome', 'AtParking', 'HaveCash']]);
  const fluents = [...new Set(steps.flatMap((st) => st.flatMap((x) => [...x])))].sort();
  for (let mask = 0; mask < 2 ** fluents.length; mask++) {
    const state = new Set(fluents.filter((_, i) => (mask >> i) & 1));
    let primitive = state;
    for (const st of steps) primitive = primitive === null ? null : apply(primitive, st);
    assert.equal(setKey(apply(state, hla)), setKey(primitive));
  }
});

// The successors of a blocks-world state under one Move(b, x, y) schema with conditional effects:
// Clear(x) when x is not the table, ~Clear(y) when y is not
function* moveWithConditionalEffects(state, blocks) {
  const places = [...blocks, 'Table'];
  for (const b of blocks) {
    for (const x of places) {
      for (const y of places) {
        if (new Set([b, x, y]).size < 3 || !state.has(`On(${b}, ${x})`) || !state.has(`Clear(${b})`)) continue;
        if (y !== 'Table' && !state.has(`Clear(${y})`)) continue;
        const next = new Set(state);
        next.delete(`On(${b}, ${x})`);
        next.add(`On(${b}, ${y})`);
        if (x !== 'Table') next.add(`Clear(${x})`);
        if (y !== 'Table') next.delete(`Clear(${y})`);
        yield next;
      }
    }
  }
}

// The length of the shortest plan by breadth-first search, with a successor function
function bfsLength(initial, isGoal, successors) {
  let frontier = [initial];
  const seen = new Set([setKey(initial)]);
  for (let depth = 0; frontier.length; depth++) {
    const next = [];
    for (const s of frontier) {
      if (isGoal(s)) return depth;
      for (const c of successors(s)) if (!seen.has(setKey(c))) { seen.add(setKey(c)); next.push(c); }
    }
    frontier = next;
  }
  return null;
}

// 11-Planning-And-Acting-In-The-Real-World/ex_10
test('ch11_ex10: one Move schema with conditional effects solves blocks problems in as many steps as two schemas', () => {
  const problems = [['On(C, A) & On(A, Table) & On(B, Table) & Clear(C) & Clear(B)', 'On(A, B) & On(B, C)', ['A', 'B', 'C']],
    ['On(A, B) & On(B, Table) & Clear(A)', 'On(B, A)', ['A', 'B']]];
  const lengths = [];
  for (const [initial, goal, blocks] of problems) {
    const p = blocksWorld(initial, goal, blocks), fp = new ForwardPlan(p);
    const two = bfsLength(new Set(p.initial), (s) => fp.goalTest([...s]), (s) => fp.actions([...s]).map((a) => new Set(fp.result([...s], a))));
    const start = new Set(p.initial.filter((f) => f.startsWith('On(') || f.startsWith('Clear(')));
    const one = bfsLength(start, (s) => p.goals.every((g) => s.has(g)), (s) => moveWithConditionalEffects(s, blocks));
    assert.equal(one, two);
    assert.ok(one > 0);
    lengths.push(one);
  }
  assert.deepEqual(lengths, [3, 2]); // as in the community answer
});

// The medication problem: a world is [dehydrated, disease, sideEffect]
const drink = ([, d, s]) => [false, d, s];
const medicate = ([h, , s]) => [h, false, s || h];
const cured = (belief) => belief.every((w) => !w.some(Boolean));

// 11-Planning-And-Acting-In-The-Real-World/ex_14
test('ch11_ex14: drinking then medicating cures both possible worlds without side effects', () => {
  const belief = [[true, false, false], [false, true, false]];
  assert.ok(cured(belief.map(drink).map(medicate)));
  // medicating first gives the dehydrated patient the side effect
  assert.ok(!cured(belief.map(medicate).map(drink)));
  // as in the community answer: Drink gives the two worlds (~Dehydrated, ~Disease) and (~Dehydrated, Disease),
  // and neither action alone cures
  assert.deepEqual(belief.map(drink), [[false, false, false], [false, true, false]]);
  assert.ok(!cured(belief.map(drink)) && !cured(belief.map(medicate)));
});

// Belief states as strings of worlds ('TFF|FTF'); Test splits them by the culture
const enc = (worlds) => [...new Set(worlds.map((w) => w.map((x) => (x ? 'T' : 'F')).join('')))].sort().join('|');
const dec = (b) => b.split('|').map((w) => [...w].map((c) => c === 'T'));
class MedicationWithTest extends Problem {
  actions() { return ['Test', 'Medicate', 'Drink']; }
  result(belief, action) {
    const ws = dec(belief);
    if (action === 'Test') return [ws.filter((w) => w[1]), ws.filter((w) => !w[1])].filter((x) => x.length).map(enc);
    return [enc(ws.map(action === 'Drink' ? drink : medicate))];
  }
  goalTest(belief) { return cured(dec(belief)); }
}

// 11-Planning-And-Acting-In-The-Real-World/ex_15
test('ch11_ex15: AND-OR search with a Test action medicates only in the disease branch', () => {
  const start = enc([[true, false, false], [false, true, false]]), problem = new MedicationWithTest(start);
  const plan = andOrGraphSearch(problem);
  assert.equal(plan[0], 'Test');
  // the actions used along the branch of each belief state Test leads to
  const run = (belief, p, used) => {
    if (cured(dec(belief))) return used;
    const [action, branches] = p;
    return problem.result(belief, action).flatMap((b) => run(b, branches.get(b), [...used, action]));
  };
  const [b1, b2] = problem.result(start, 'Test');
  const diseased = dec(b1).some((w) => w[1]) ? b1 : b2, dehydrated = diseased === b1 ? b2 : b1;
  assert.ok(run(diseased, plan[1].get(diseased), []).includes('Medicate'));
  assert.ok(!run(dehydrated, plan[1].get(dehydrated), []).includes('Medicate'));
  // as in the community answer: Test, then Medicate or Drink
  assert.deepEqual(run(diseased, plan[1].get(diseased), ['Test']), ['Test', 'Medicate']);
  assert.deepEqual(run(dehydrated, plan[1].get(dehydrated), ['Test']), ['Test', 'Drink']);
});
