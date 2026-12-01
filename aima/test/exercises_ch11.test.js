import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Action, PlanningProblem, ForwardPlan, AngelicHLA, AngelicNode, RealWorldPlanningProblem } from '../planning.js';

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
});
