import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, Expr, expr, symbols, equal, key, KB, PropKB, KBAgentProgram, isSymbol, isVarSymbol, isPropSymbol,
  gensym, variables, isDefiniteClause, parseDefiniteClause, ttEntails, ttTrue, propSymbols, constantSymbols,
  predicateSymbols, plTrue, toCnf, eliminateImplications, moveNotInwards, distributeAndOverOr, associate,
  dissociate, conjuncts, disjuncts, plResolution, PropDefiniteKB, plFcEntails, hornClausesKB, definiteClausesKB,
  wumpusKb, wumpusWorldInference, noBranchingHeuristic, moms, momsf, posit, zm, dlis, dlcs, jw, jw2,
  dpllSatisfiable, dpll, findPureSymbol, findUnitClause, unitClauseAssign, inspectLiteral, noRestart, luby, glucose,
  simplifyClauses, cdclSatisfiable, SATSolver, WalkSAT, MapColoringSAT, WumpusKB, WumpusPosition,
  HybridWumpusAgent, WumpusEnvironment, PlanRoute, location, perceptStench, perceptBreeze, perceptGlitter,
  okToMove, wumpus, satPlan, unify, unifyMm, subst, cascadeSubstitution, standardizeVariables, isVariable,
  FolKB, folFcAsk, folBcAsk, testKb, crimeKb, LogicVariable, TRAIL, appendSolutions, append, demodulate,
  paramodulate, folToCnf, canonicalClause, subsumes, folResolution, diff, simp, d, plResolve, atom,
} from '../logic.js';
import {
  wumpusNeighbours, wumpusEntailedLiterals, OneCNFWumpusAgent, pit as pitAt, wumpus as wumpusAt, breeze as breezeAt,
  stench as stenchAt, equiv, newDisjunction,
} from '../logic.js';

const [A, B, C, D, E, F, P, Q, x, y, z, u] = symbols('A B C D E F P Q x y z u');
const show = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));

test('Expr, expr and the symbol predicates', () => {
  assert.equal(String(expr('P <=> Q(1)')), '(P <=> Q(1))');
  assert.equal(String(expr('P & Q | ~R(x, F(x))')), '((P & Q) | ~R(x, F(x)))');
  assert.equal(String(expr('A ==> B | C')), '((A ==> B) | C)');
  assert.equal(String(expr('~A ^ B & C')), '(~A ^ (B & C))');
  assert.equal(String(expr('x + y * 2 - 1')), '((x + (y * 2)) - 1)');
  assert.equal(String(expr('-x**2')), '-(x ** 2)');
  assert.deepEqual(expr('P11, P12').map(String), ['P11', 'P12']);
  assert.ok(equal(F.call(x), new Expr('F', x)));
  assert.ok(equal(A.and(B).or(C.not()), expr('A & B | ~C')));
  assert.ok(isSymbol('N245') && !isSymbol('1L') && !isSymbol(''));
  assert.ok(isVarSymbol('xt') && !isVarSymbol('Txt'));
  assert.ok(isPropSymbol('Txt') && !isPropSymbol('xt'));
  assert.deepEqual(variables(expr('F(x, x) & G(x, y) & H(y, z) & R(A, z, 2)')).map(String), ['x', 'y', 'z']);
  const [s1, s2] = [gensym(), gensym()];
  assert.ok(!equal(s1, s2) && isVariable(s1) && gensym('v_').op.startsWith('v_'));
});

test('KB: the abstract class and ask', () => {
  assert.throws(() => new KB().tell(expr('P')));
  class ListKB extends KB {
    constructor(s) { super(); this.facts = []; if (s) this.tell(s); }
    tell(s) { this.facts.push(s); }
    * askGenerator(q) { for (const f of this.facts) { const t = unify(q, f, {}); if (t !== null) yield t; } }
  }
  const kb = new ListKB(expr('Brother(Cain, Abel)'));
  kb.tell(expr('Brother(Abel, Cain)'));
  assert.deepEqual(show(kb.ask(expr('Brother(x, Abel)'))), { x: 'Cain' });
  assert.deepEqual([...kb.askGenerator(expr('Brother(x, y)'))].map(show), [{ x: 'Cain', y: 'Abel' }, { x: 'Abel', y: 'Cain' }]);
  assert.equal(kb.ask(expr('Sister(x, Abel)')), false);
});

test('PropKB: tell, ask, retract and the wumpus KB of Figure 7.4', () => {
  const kb = new PropKB();
  assert.ok([A, C, D, E, Q].every((s) => kb.ask(s) === false));
  kb.tell(A.and(E));
  assert.deepEqual(kb.ask(A), {});
  kb.tell(E.implies(C));
  assert.deepEqual(kb.ask(C), {});
  kb.retract(E);
  assert.equal(kb.ask(E), false);
  assert.equal(kb.ask(C), false);
  assert.ok(new PropKB(expr('A & B')).askIfTrue(B));
  const w = wumpusKb();
  assert.deepEqual(w.ask(expr('~P12 & ~P21')), {});
  assert.deepEqual(w.ask(expr('P22 | P31')), {});
  assert.equal(w.ask(expr('P22')), false);
});

test('KBAgentProgram: tell the percept, ask the action, tell the action', () => {
  const kb = new FolKB(['Percept(Dirty, t) ==> ShouldDo(Suck, t)', 'Percept(Clean, t) ==> ShouldDo(Right, t)']);
  const program = KBAgentProgram(kb);
  assert.deepEqual([expr('Dirty'), expr('Clean'), expr('Dirty')].map((p) => String(program(p))), ['Suck', 'Right', 'Suck']);
  assert.deepEqual(kb.clauses.slice(-2).map(String), ['Percept(Dirty, 2)', 'Did(Suck, 2)']);
});

test('definite clauses', () => {
  assert.ok(isDefiniteClause(expr('A & B & C & D ==> E')));
  assert.ok(isDefiniteClause(expr('Farmer(Mac)')));
  assert.ok(!isDefiniteClause(expr('~Farmer(Mac)')));
  assert.ok(!isDefiniteClause(expr('(Farmer(f) | Rabbit(r)) ==> Hates(f, r)')));
  const [lhs, rhs] = parseDefiniteClause(expr('(Farmer(f) & Rabbit(r)) ==> Hates(f, r)'));
  assert.deepEqual([lhs.map(String), String(rhs)], [['Farmer(f)', 'Rabbit(r)'], 'Hates(f, r)']);
});

test('plTrue, ttEntails and ttTrue', () => {
  assert.equal(plTrue(P, {}), null);
  assert.equal(plTrue(P.or(Q), { P: true }), true);
  assert.equal(plTrue(expr('(A | B) & (C | D)'), { A: false, B: true, D: true }), true);
  assert.equal(plTrue(expr('(A | B) & (C | D)'), { A: true, D: false }), null);
  assert.ok(ttEntails(P.and(Q), Q));
  assert.ok(!ttEntails(P.or(Q), Q));
  assert.ok(ttEntails(expr('(P ==> Q) & P'), Q));
  assert.ok(!ttEntails(expr('(P <=> Q) & ~P'), Q));
  for (const s of ['P | ~P', '~~P <=> P', '(A ==> B) <=> (~B ==> ~A)', '~(A & B) <=> (~A | ~B)',
    '(A | (B & C)) <=> ((A | B) & (A | C))']) assert.ok(ttTrue(s), s);
  assert.ok(!ttTrue('P & Q'));
  assert.deepEqual(propSymbols(expr('(x & B(z)) ==> Farmer(y) | A')).map(String).sort(), ['A', 'B(z)', 'Farmer(y)']);
  assert.deepEqual(constantSymbols(expr('(x & B(z)) & Father(John) ==> Farmer(y) | A')).map(String).sort(), ['A', 'John']);
  assert.deepEqual(predicateSymbols(expr('F(G(x, y), x) ==> P(x)')).map(String).sort(), ['F,2', 'G,2', 'P,1']);
});

test('conversion to CNF', () => {
  assert.equal(String(eliminateImplications('A ==> (~B <== C)')), '((~B | ~C) | ~A)');
  assert.equal(String(eliminateImplications(expr('A ^ B'))), '((A & ~B) | (~A & B))');
  assert.equal(String(moveNotInwards(expr('~(~(A | ~B) | ~~C)'))), '((A | ~B) & ~C)');
  assert.equal(String(distributeAndOverOr(expr('(A & B) | C'))), '((A | C) & (B | C))');
  assert.equal(String(associate('&', [A.and(B), B.or(C), B.and(C)])), '(A & B & (B | C) & B & C)');
  assert.deepEqual(dissociate('|', [A, B, C.and(D), P.or(Q)]).map(String), ['A', 'B', '(C & D)', 'P', 'Q']);
  assert.deepEqual(conjuncts(A.or(B)).map(String), ['(A | B)']);
  assert.deepEqual(disjuncts(A.or(B)).map(String), ['A', 'B']);
  assert.equal(String(toCnf(wumpusWorldInference().and(expr('~~P12')))),
    '((~P12 | B11) & (~P21 | B11) & (P12 | P21 | ~B11) & ~B11 & P12)');
  assert.equal(String(toCnf('A <=> (B & C)')), '((A | ~B | ~C) & (B | ~A) & (C | ~A))');
  assert.equal(String(toCnf('a | (b & c) | d')), '((b | a | d) & (c | a | d))');
  assert.equal(String(toCnf('(A <=> ~B) ==> (C | ~D)')),
    '((B | ~A | C | ~D) & (A | ~A | C | ~D) & (B | ~B | C | ~D) & (A | ~B | C | ~D))');
});

test('propositional resolution', () => {
  const w = wumpusKb();
  assert.ok(plResolution(w, expr('~P11')));
  assert.ok(plResolution(w, expr('P22 | P31')));
  assert.ok(!plResolution(new PropKB(expr('(A | B) & (~B | C)')), expr('C')));
  assert.ok(plResolution(hornClausesKB(), A));
  assert.ok(!plResolution(hornClausesKB(), P));
});

test('forward chaining on definite clauses', () => {
  assert.ok(plFcEntails(hornClausesKB(), Q));
  const kb = definiteClausesKB();
  assert.ok(plFcEntails(kb, expr('G')) && plFcEntails(kb, expr('H')));
  assert.ok(!plFcEntails(kb, expr('I')) && !plFcEntails(kb, expr('J')));
  assert.deepEqual(kb.ask(expr('G')), {});
  assert.ok(kb instanceof PropDefiniteKB);
  assert.throws(() => kb.tell(expr('A | B')));
});

const bigSat = expr('A & ~B & C & (A | ~D) & (~E | ~D) & (C | ~D) & (~A | ~F) & (E | ~F) & (~D | ~F) & (B | ~C | D) & (A | ~E | F) & (~A | E | D)');

test('DPLL and its helpers', () => {
  assert.deepEqual(dpllSatisfiable(bigSat), { A: true, B: false, C: true, D: true, E: false, F: false });
  assert.deepEqual(dpllSatisfiable(expr('A <=> B')), { A: true, B: true });
  assert.equal(dpllSatisfiable(expr('P & ~P')), false);
  assert.deepEqual(findPureSymbol([A, B, C], [expr('A | ~B'), expr('~B | ~C'), expr('C | A')]).map(String), ['A', 'true']);
  assert.deepEqual(findPureSymbol([A, B, C], [expr('~A | B'), expr('~B | ~C'), expr('C | A')]), [null, null]);
  assert.deepEqual(unitClauseAssign(expr('B | ~A'), { A: true }).map(String), ['B', 'true']);
  assert.deepEqual(unitClauseAssign(expr('A | B | C'), { A: true }), [null, null]);
  assert.deepEqual(findUnitClause([expr('A | B | C'), expr('B | ~C'), expr('~A | ~B')], { A: true }).map(String), ['B', 'false']);
  assert.deepEqual(inspectLiteral(expr('~P')).map(String), ['P', 'false']);
});

test('DPLL branching heuristics keep it sound', () => {
  const sat = expr('(A | B | C) & (~A | ~B) & (~B | ~C) & (A | C)');
  for (const h of [noBranchingHeuristic, moms, momsf, posit, zm, dlis, dlcs, jw, jw2]) {
    const model = dpllSatisfiable(sat, h);
    assert.ok(model && plTrue(sat, model), h.name);
    assert.equal(dpllSatisfiable(expr('P & ~P'), h), false);
  }
  // the two-sided Jeroslow-Wang picks B, in two binary clauses, and the sign of its majority
  assert.deepEqual(jw2([A, B, C], [expr('~B | C'), expr('~B | A'), associate('|', [A, C, D])]).map(String), ['B', 'false']);
  assert.deepEqual(dlis([A, B], [expr('A | B'), expr('~B'), expr('~B | A'), expr('A')]).map(String), ['A', 'true']);
});

test('CDCL with two watched literals and restarts', () => {
  assert.deepEqual(cdclSatisfiable(bigSat), { A: true, B: false, C: true, D: true, E: false, F: false });
  assert.deepEqual(cdclSatisfiable(expr('A & B & ~C & D')), { A: true, B: true, C: false, D: true });
  assert.equal(cdclSatisfiable(expr('P & ~P')), false);
  assert.deepEqual(cdclSatisfiable(expr('A | ~A')), { A: true });
  assert.equal(cdclSatisfiable(expr('(A | A) & ~A')), false);
  assert.deepEqual(simplifyClauses([expr('A | A | B'), expr('A | ~A'), expr('~B')]).map(String), ['(A | B)', '~B']);
  // a repeated literal would put both watches on one symbol: the clause must still propagate
  assert.deepEqual(cdclSatisfiable(expr('(A | A | B) & ~A')), { A: false, B: true });
  assert.equal(cdclSatisfiable(expr('(A | A | B) & (~A | ~A | B) & (A | ~B | ~B) & (~A | ~B)')), false);
  const twice = new SATSolver();
  const [x, y] = [twice.newVar(), twice.newVar()];
  assert.ok(twice.addClause([x, x, y]) && twice.addClause([x, -x]) && twice.addClause([-x, -x]));
  assert.deepEqual(twice.solve(), [0, -1, 1]);
  // pigeonhole: 4 pigeons in 3 holes needs learning to refute
  const ph = [];
  for (let i = 0; i < 4; i++) ph.push([0, 1, 2].map((h) => `P${i}${h}`).join(' | '));
  for (let h = 0; h < 3; h++) for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) ph.push(`~P${i}${h} | ~P${j}${h}`);
  const pigeons = expr(ph.map((c) => `(${c})`).join(' & '));
  const random3sat = (seed, n, m) => {
    const rng = mulberry32(seed), cs = [];
    for (let i = 0; i < m; i++) cs.push('(' + [0, 1, 2].map(() => (rng() < 0.5 ? '~' : '') + 'X' + Math.floor(rng() * n)).join(' | ') + ')');
    return expr(cs.join(' & '));
  };
  for (const strategy of [noRestart, luby, glucose]) {
    const sat = expr('(A | B | C) & (~A | ~B) & (~B | ~C) & (A | C) & (D | ~A) & (~D | B)');
    const model = cdclSatisfiable(sat, 0.95, strategy);
    assert.ok(model && plTrue(sat, model));
    assert.equal(cdclSatisfiable(pigeons, 0.95, strategy), false);
    for (let seed = 1; seed <= 5; seed++) {
      const s = random3sat(seed, 12, 50), m = cdclSatisfiable(s, 0.95, strategy);
      assert.equal(m !== false, dpllSatisfiable(s) !== false);
      if (m) assert.ok(plTrue(s, m));
    }
  }
  assert.ok(luby(0, 1, new Array(512), 0) && !luby(0, 3, new Array(512), 0) && luby(0, 3, new Array(1024), 0));
  assert.ok(glucose(100, 1, new Array(100).fill(10), 500) && !glucose(100, 1, new Array(100).fill(1), 500));
  // the incremental solver answers under assumptions and keeps what it learnt
  const s = new SATSolver();
  const [a, b] = [s.newVar(), s.newVar()];
  s.addClause([-a, b]);
  assert.equal(s.solve([a, -b]), null);
  assert.equal(s.solve([a])[b], 1);
});

test('WalkSAT', () => {
  const rng = mulberry32(5);
  for (const cs of [[expr('A & B'), expr('A & C')], [expr('A | B'), expr('P & Q'), expr('P & B')]]) {
    const m = WalkSAT(cs, 0.5, 10000, rng);
    assert.ok(cs.every((c) => plTrue(c, m)));
  }
  assert.deepEqual(WalkSAT([expr('A & B'), expr('C | D'), expr('~(D | P)')], 0.5, 10000, rng),
    { A: true, B: true, C: true, D: false, P: false });
  assert.equal(WalkSAT([expr('A & ~A')], 0.5, 100, rng), null);
  assert.equal(WalkSAT([expr('A | B'), expr('~A'), expr('~(B | C)'), expr('C | D'), expr('P | Q')], 0.5, 100, rng), null);
});

test('map coloring as SAT', () => {
  const neighbors = { SA: ['WA', 'NT', 'Q', 'NSW', 'V'], WA: ['SA', 'NT'], NT: ['SA', 'WA', 'Q'], Q: ['SA', 'NT', 'NSW'],
    NSW: ['SA', 'Q', 'V'], V: ['SA', 'NSW'], T: [] };
  const model = cdclSatisfiable(MapColoringSAT([...'RGB'], 'SA: WA NT Q NSW V; NT: WA Q; NSW: Q V; T: '));
  const colour = {};
  for (const r of Object.keys(neighbors)) {
    const chosen = [...'RGB'].filter((c) => model[`${r}_${c}`]);
    assert.equal(chosen.length, 1);
    colour[r] = chosen[0];
  }
  assert.ok(Object.keys(neighbors).every((r) => neighbors[r].every((n) => colour[r] !== colour[n])));
  assert.equal(dpllSatisfiable(MapColoringSAT(['R', 'G'], 'A: B C; B: C; C: ')), false);
  assert.ok(dpllSatisfiable(MapColoringSAT([...'RGB'], 'A: B C; B: C; C: ')));
});

test('WumpusKB: percepts and inference at time 0', () => {
  const kb = new WumpusKB(2);
  kb.makePerceptSentence(['Stench', 'Breeze'], 0);
  assert.ok(kb.askIfTrue(perceptStench(0)) && kb.askIfTrue(perceptBreeze(0)) && kb.askIfTrue(perceptGlitter(0).not()));
  assert.ok(kb.askIfTrue(location(1, 1, 0)));
  // a stench in [1,1] of a 2x2 cave puts the wumpus in [1,2] or [2,1], not in [2,2]
  assert.ok(kb.askIfTrue(wumpus(2, 2).not()));
  assert.ok(!kb.askIfTrue(wumpus(1, 2)));
  assert.ok(kb.askIfTrue(expr('W(1, 2) | W(2, 1)')));
  assert.ok(kb.askIfTrue(okToMove(1, 1, 0)));
});

test('PlanRoute and the plans of the hybrid agent', () => {
  const agent = new HybridWumpusAgent(2);
  const all = [[1, 1], [2, 1], [1, 2], [2, 2]];
  assert.deepEqual(agent.planRoute(new WumpusPosition(1, 1, 'RIGHT'), [[2, 2]], all), ['Forward', 'TurnLeft', 'Forward']);
  assert.deepEqual(agent.planRoute(new WumpusPosition(1, 1, 'RIGHT'), [], [[1, 1]]), []);
  const shot = agent.planShot(new WumpusPosition(1, 1, 'RIGHT'), [[2, 2]], all);
  assert.equal(shot[shot.length - 1], 'Shoot');
  const p = new PlanRoute(new WumpusPosition(1, 1, 'LEFT'), [[2, 1]], all, 2);
  assert.deepEqual(p.actions(p.initial), ['TurnLeft', 'TurnRight']);
});

test('the hybrid wumpus agent brings the gold home in the world of Figure 7.2', () => {
  const env = new WumpusEnvironment({ size: 4, pits: [[3, 1], [3, 3], [4, 4]], wumpus: [1, 3], gold: [2, 3] });
  const agent = new HybridWumpusAgent(4);
  const performance = env.run(agent.program, 60);
  assert.ok(env.agent.alive && env.agent.climbedOut && env.agent.holding);
  assert.ok(performance > 900);
});

test('WumpusEnvironment: percepts, death and the arrow', () => {
  const env = new WumpusEnvironment({ size: 4, pits: [[3, 1]], wumpus: [1, 3], gold: [4, 4] });
  assert.deepEqual(env.percept(), []);
  env.executeAction('Forward');
  assert.deepEqual(env.percept(), ['Breeze']);
  env.executeAction('TurnLeft'); env.executeAction('TurnLeft'); env.executeAction('Forward');
  env.executeAction('TurnRight');
  env.executeAction('Shoot');
  assert.deepEqual(env.percept(), ['Scream']);
  env.executeAction('Forward'); env.executeAction('Forward');
  assert.ok(env.agent.alive);
  const env2 = new WumpusEnvironment({ size: 4, pits: [[2, 1]], wumpus: [4, 4], gold: [4, 3] });
  env2.executeAction('Forward');
  assert.ok(env2.isDone() && env2.agent.performance === -1001);
});

test('SATPlan', () => {
  const t = { A: { Left: 'A', Right: 'B' }, B: { Left: 'A', Right: 'C' }, C: { Left: 'B', Right: 'C' } };
  assert.equal(satPlan('A', t, 'C', 1), null);
  assert.deepEqual(satPlan('A', t, 'B', 2), ['Right']);
  assert.deepEqual(satPlan('C', t, 'A', 2), ['Left', 'Left']);
  const grid = { '00': { Right: '01', Down: '10' }, '01': { Left: '10', Down: '11' },
    10: { Right: '10', Up: '10', Left: '10', Down: '10' }, 11: { Left: '10', Up: '01' } };
  assert.deepEqual(satPlan('00', grid, '11', 4), ['Right', 'Down']);
  // t = 0 is tried: the empty plan, distinct from failure (null), when init is the goal
  assert.deepEqual(satPlan('A', t, 'A', 0), []);
  assert.deepEqual(satPlan('A', t, 'A', 3), []);
  assert.equal(satPlan('A', t, 'B', 0), null);
});

test('unify and subst', () => {
  assert.deepEqual(unify(x, x, {}), {});
  assert.deepEqual(unify(x, 3, {}), { x: 3 });
  assert.deepEqual(show(unify(expr('x & 4 & y'), expr('6 & y & 4'), {})), { x: '6', y: '4' });
  assert.deepEqual(show(unify(expr('American(x) & Weapon(B)'), expr('American(A) & Weapon(y)'))), { x: 'A', y: 'B' });
  assert.deepEqual(show(unify(expr('P(F(x,z), G(u, z))'), expr('P(F(y,a), y)'))), { x: 'G(u, a)', z: 'a', y: 'G(u, a)' });
  assert.deepEqual(show(unify(expr('P(A, x, F(G(y)))'), expr('P(z, F(z), F(u))'))), { z: 'A', x: 'F(A)', u: 'G(y)' });
  assert.equal(unify(x, expr('F(x)'), {}), null);
  assert.equal(unify(expr('P(A)'), expr('P(B)'), {}), null);
  assert.equal(String(subst({ x: 42, y: 0 }, expr('F(x) + y'))), '(F(42) + 0)');
  const s = { x: y, y: expr('G(z)') };
  cascadeSubstitution(s);
  assert.deepEqual(show(s), { x: 'G(z)', y: 'G(z)' });
  assert.equal(variables(standardizeVariables(expr('F(a, b, c) & G(c, A, 23)'))).length, 3);
});

test('unifyMm (Martelli-Montanari)', () => {
  assert.deepEqual(unifyMm(x, x), {});
  assert.deepEqual(unifyMm(x, 3), { x: 3 });
  assert.deepEqual(show(unifyMm(expr('x & 4 & y'), expr('6 & y & 4'))), { x: '6', y: '4' });
  assert.deepEqual(show(unifyMm(expr('P(F(x,z), G(u, z))'), expr('P(F(y,a), y)'))), { x: 'G(u, a)', z: 'a', y: 'G(u, a)' });
  assert.deepEqual(show(unifyMm(expr('P(x, A, F(G(y)))'), expr('P(F(z), z, F(u))'))), { x: 'F(A)', z: 'A', u: 'G(y)' });
  assert.equal(unifyMm(expr('P(0)'), expr('P(1)')), null);
  assert.equal(unifyMm(x, expr('F(x)')), null);
  assert.deepEqual(unifyMm(expr('P(x, 1)'), expr('P(0, 1)')), { x: 0 });
});

const answers = (gen, q) => [...gen].map((a) => Object.fromEntries(variables(q).map((v) => [v.op, String(a[v.op])])))
  .map((a) => JSON.stringify(a)).sort();

test('backward chaining', () => {
  const ask = (q, kb = testKb()) => answers(folBcAsk(kb, expr(q)), expr(q));
  assert.deepEqual(ask('Farmer(x)'), ['{"x":"Mac"}']);
  assert.deepEqual(ask('Human(x)'), ['{"x":"Mac"}', '{"x":"MrsMac"}']);
  assert.deepEqual(ask('Rabbit(x)'), ['{"x":"MrsRabbit"}', '{"x":"Pete"}']);
  assert.deepEqual(ask('Criminal(x)', crimeKb()), ['{"x":"West"}']);
  const kb = new FolKB(['Farmer(Mac)', 'Rabbit(Pete)', '(Rabbit(r) & Farmer(f)) ==> Hates(f, r)']);
  kb.tell(expr('Rabbit(Flopsie)'));
  kb.retract(expr('Rabbit(Pete)'));
  assert.equal(String(kb.ask(expr('Hates(Mac, x)')).x), 'Flopsie');
  assert.equal(kb.ask(expr('Wife(Pete, x)')), false);
});

test('forward chaining', () => {
  const ask = (q, kb = testKb()) => answers(folFcAsk(kb, expr(q)), expr(q));
  assert.deepEqual(ask('Criminal(x)', crimeKb()), ['{"x":"West"}']);
  assert.deepEqual(ask('Enemy(x, America)', crimeKb()), ['{"x":"Nono"}']);
  assert.deepEqual(ask('Human(x)'), ['{"x":"Mac"}', '{"x":"MrsMac"}']);
  assert.deepEqual(ask('Rabbit(x)'), ['{"x":"MrsRabbit"}', '{"x":"Pete"}']);
});

test('compiled Append with a trail (Figure 9.8)', () => {
  const [p, q] = [new LogicVariable(), new LogicVariable()];
  assert.deepEqual(appendSolutions(p, q, [1, 2, 3]),
    [[[], [1, 2, 3], [1, 2, 3]], [[1], [2, 3], [1, 2, 3]], [[1, 2], [3], [1, 2, 3]], [[1, 2, 3], [], [1, 2, 3]]]);
  assert.deepEqual(appendSolutions([1, 2], [3], new LogicVariable()), [[[1, 2], [3], [1, 2, 3]]]);
  assert.deepEqual(appendSolutions([1], [2], [1, 3]), []);
  assert.equal(TRAIL.length, 0);
  assert.equal(typeof append, 'function');
});

const cat = ['Animal(F(x)) | Loves(G(x), x)', '~Loves(x, F(x)) | Loves(G(x), x)',
  '~Loves(y, x) | ~Animal(z) | ~Kills(x, z)', '~Animal(x) | Loves(Jack, x)',
  'Kills(Jack, Tuna) | Kills(Curiosity, Tuna)', 'Cat(Tuna)', '~Cat(x) | Animal(x)'].map(expr);
const west = ['~American(x) | ~Weapon(y) | ~Sells(x, y, z) | ~Hostile(z) | Criminal(x)',
  '~Missile(x) | ~Owns(Nono, x) | Sells(West, x, Nono)', '~Enemy(x, America) | Hostile(x)',
  '~Missile(x) | Weapon(x)', 'Owns(Nono, M1)', 'Missile(M1)', 'American(West)', 'Enemy(Nono, America)'].map(expr);

test('first-order resolution (Figures 9.11 and 9.12)', () => {
  assert.ok(folResolution(cat, expr('Kills(Curiosity, Tuna)')));
  assert.ok(!folResolution(cat, expr('Kills(Jack, Tuna)'), false, 800));
  assert.ok(folResolution(west, expr('Criminal(West)')) && folResolution(west, expr('Criminal(x)')));
  assert.ok(!folResolution(west, expr('Criminal(Nono)')));
});

test('conversion of first-order sentences to CNF', () => {
  const cnf = folToCnf('ForAll(x, ForAll(y, Animal(y) ==> Loves(x, y)) ==> Exists(y, Loves(y, x)))');
  const clauses = conjuncts(cnf);
  assert.equal(clauses.length, 2);
  const lits = clauses.flatMap(disjuncts);
  const names = { [lits.find((l) => l.op === 'Animal').args[0].op]: 'F', [lits.find((l) => l.op === 'Loves').args[0].op]: 'G' };
  const rename = (e) => (e instanceof Expr ? new Expr(names[e.op] || e.op, ...e.args.map(rename)) : e);
  assert.deepEqual(clauses.map((c) => canonicalClause(rename(c))).sort(),
    [canonicalClause(expr('Animal(F(x)) | Loves(G(x), x)')), canonicalClause(expr('~Loves(x, F(x)) | Loves(G(x), x)'))].sort());
  const crown = folToCnf('Exists(x, Crown(x) & OnHead(x, John))');
  assert.equal(crown.args[0].args[0].args.length, 0);
  const kb = ['ForAll(x, ForAll(y, Animal(y) ==> Loves(x, y)) ==> Exists(y, Loves(y, x)))',
    'ForAll(x, Exists(z, Animal(z) & Kills(x, z)) ==> ForAll(y, ~Loves(y, x)))',
    'ForAll(x, Animal(x) ==> Loves(Jack, x))', 'Kills(Jack, Tuna) | Kills(Curiosity, Tuna)',
    'Cat(Tuna)', 'ForAll(x, Cat(x) ==> Animal(x))'].flatMap((s) => conjuncts(folToCnf(s)));
  assert.equal(kb.length, 7);
  assert.ok(folResolution(kb, expr('Kills(Curiosity, Tuna)')));
});

test('demodulation and paramodulation (Section 9.5.5)', () => {
  assert.ok(equal(demodulate(expr('Equal(Father(Father(x)), PaternalGrandfather(x))'), expr('Birthdate(Father(Father(Bella)), 1926)')),
    expr('Birthdate(PaternalGrandfather(Bella), 1926)')));
  const results = paramodulate(expr('Equal(F(A, y), y) | R(y)'), expr('P(F(x, B), x) | Q(x)'));
  assert.ok(results.some((r) => disjuncts(r).map(String).sort().join() === 'P(B, A),Q(A),R(B)'));
  const kb = [expr('Equal(F(A), B)'), expr('P(F(A))')];
  assert.ok(!folResolution(kb, expr('P(B)')));
  assert.ok(folResolution(kb, expr('P(B)'), true));
});

test('subsumption (Section 9.5.6)', () => {
  assert.ok(subsumes(expr('P(x)'), expr('P(A)')));
  assert.ok(subsumes(expr('P(x)'), expr('P(A) | Q(B)')));
  assert.ok(!subsumes(expr('P(A)'), expr('P(x)')));
  assert.ok(subsumes(expr('P(x) | Q(x)'), expr('P(A) | Q(A) | R(B)')));
  assert.ok(!subsumes(expr('P(x) | Q(x)'), expr('P(A) | Q(B)')));
  assert.ok(!subsumes(expr('P(x)'), expr('~P(A)')));
  assert.ok(folResolution(cat, expr('Kills(Curiosity, Tuna)'), false, 5000, true));
  assert.ok(folResolution(west, expr('Criminal(x)'), false, 5000, true));
  assert.ok(!folResolution(west, expr('Criminal(Nono)'), false, 5000, true));
  assert.equal(key(1), '#number:1');
});

test('edge cases: truth constants, empty KBs, single symbols and unsatisfiable sentences', () => {
  assert.equal(ttEntails(expr('False'), expr('True')), true);
  assert.equal(ttEntails(expr('True'), expr('False')), false);
  assert.equal(ttEntails(expr('False'), expr('A & ~A')), true);
  assert.equal(plTrue(expr('True | A')), true);
  assert.deepEqual(propSymbols(expr('True & A')).map(String), ['A']);
  assert.ok(ttTrue('A | ~A') && !ttTrue('A'));
  assert.equal(plResolution(new PropKB(), 'A | ~A'), true);
  assert.equal(plResolution(new PropKB(), 'A'), false);
  assert.equal(plResolution(new PropKB(expr('A')), 'A'), true);
  assert.equal(plResolution(new PropKB(expr('False')), 'B'), true);
  assert.equal(dpllSatisfiable('A & ~A'), false);
  assert.deepEqual(dpllSatisfiable('A'), { A: true });
  assert.equal(cdclSatisfiable(expr('A & ~A')), false);
  const kb = new PropDefiniteKB();
  assert.equal(plFcEntails(kb, expr('Q')), false);
  kb.tell(expr('Q'));
  assert.equal(plFcEntails(kb, expr('Q')), true);
  assert.equal([...folBcAsk(new FolKB([]), expr('P(x)'))].length, 0);
  assert.equal([...folFcAsk(new FolKB([]), expr('P(x)'))].length, 0);
  assert.equal(unify(expr('P(x)'), expr('Q(x)'), {}), null);
  // factoring of the input clauses: the barber clauses are refuted
  assert.ok(folResolution([expr('S(Sk, v) | S(v, v)')], expr('S(w, w) & S(Sk, w)')));
});

test('CDCL with symbols that have arguments', () => {
  // a unit clause P(1, 1) has two arguments but one literal
  assert.deepEqual(show(cdclSatisfiable(expr('P(1, 1) & ~Q(1, 2) & (P(1, 1) ==> R(2, 3))'))),
    { 'P(1, 1)': 'true', 'Q(1, 2)': 'false', 'R(2, 3)': 'true' });
  assert.equal(cdclSatisfiable(expr('P(1, 1) & ~P(1, 1)')), false);
});

test('wumpusEntailedLiterals agrees with a SAT solver (Section 7.7.3)', () => {
  // the atemporal physics of a 3 x 3 cave
  const n = 3, squares = [];
  for (let x = 1; x <= n; x++) for (let y = 1; y <= n; y++) squares.push([x, y]);
  const axioms = [newDisjunction(squares.map((s) => wumpusAt(...s)))];
  squares.forEach((a, i) => squares.slice(i + 1).forEach((b) => axioms.push(expr(`~${wumpusAt(...a)} | ~${wumpusAt(...b)}`))));
  for (const s of squares) {
    axioms.push(equiv(breezeAt(...s), newDisjunction(wumpusNeighbours(s, n).map((m) => pitAt(...m)))));
    axioms.push(equiv(stenchAt(...s), newDisjunction(wumpusNeighbours(s, n).map((m) => wumpusAt(...m)))));
  }
  const rng = mulberry32(7);
  for (let trial = 0; trial < 3; trial++) {
    const pits = squares.slice(1).filter(() => rng() < 0.3), w = squares[1 + Math.floor(rng() * (squares.length - 1))];
    const near = (s, t) => wumpusNeighbours(s, n).some((m) => m[0] === t[0] && m[1] === t[1]);
    const literals = { [String(pitAt(1, 1))]: false, [String(wumpusAt(1, 1))]: false };
    for (const s of [...squares].sort(() => rng() - 0.5).slice(0, 3)) {
      literals[String(breezeAt(...s))] = pits.some((p) => near(s, p));
      literals[String(stenchAt(...s))] = near(s, w);
    }
    const kb = [...axioms, ...Object.entries(literals).map(([k, v]) => expr(v ? k : `~${k}`))];
    const entailed = wumpusEntailedLiterals(n, literals);
    for (const s of squares) {
      for (const q of [pitAt(...s), wumpusAt(...s)]) {
        const k = String(q);
        if (!cdclSatisfiable(new Expr('&', ...kb, expr(`~${k}`)))) assert.equal(entailed[k], true, k);
        else if (!cdclSatisfiable(new Expr('&', ...kb, q))) assert.equal(entailed[k], false, k);
        else assert.ok(!(k in entailed), k);
      }
    }
  }
});

test('OneCNFWumpusAgent: the first moves and what 1-CNF loses (Exercise 7.35)', () => {
  let agent = new OneCNFWumpusAgent(4);
  assert.equal(agent.program([]), 'Forward'); // nothing here: [2,1] is safe
  assert.deepEqual(agent.location, [2, 1]);
  assert.ok(agent.safe([1, 2]));
  agent.program(['Breeze']); // breeze in [2,1]: P(3,1) | P(2,2), lost in 1-CNF
  assert.ok(!(String(pitAt(3, 1)) in agent.belief) && !(String(pitAt(2, 2)) in agent.belief));
  agent = new OneCNFWumpusAgent(4, true);
  agent.program([]);
  agent.program(['Breeze']);
  assert.equal(agent.belief[String(breezeAt(2, 1))], true);
});

test('propositional edge cases: no clauses, a single symbol, no flips, ties of the heuristics', () => {
  const heuristics = [noBranchingHeuristic, moms, momsf, posit, zm, dlis, dlcs, jw, jw2];
  // a valid sentence has every model, a single symbol is satisfied by making it true
  for (const h of heuristics) {
    assert.deepEqual(dpllSatisfiable('P', h), { P: true });
    assert.equal(dpllSatisfiable('P & ~P', h), false);
    assert.deepEqual(h([P], [P]), [P, true]);
    // ties of the counts: the first symbol is chosen, with the value true
    assert.deepEqual(h([A, B], [expr('A | B')]), [A, true]);
  }
  for (const strategy of [noRestart, luby, glucose]) {
    assert.deepEqual(cdclSatisfiable('P', 0.95, strategy), { P: true });
    assert.equal(cdclSatisfiable('P & ~P', 0.95, strategy), false);
  }
  // restarts: Luby starts at 1, 1, 2 (times the unit), Glucose never restarts on no learnt clauses
  assert.deepEqual([1, 2, 3, 4].map((r) => [1, 2, 3, 4].find((u) => luby(0, r, new Array(u), 0, 1))), [1, 1, 2, 1]);
  assert.equal(glucose(10, 1, [], 5), false);
  // WalkSAT: no clauses are satisfied by the empty model, a single symbol by making it true,
  // no flips give failure, and p = 0 or 1 (greedy or random moves only) still find a model
  assert.deepEqual(WalkSAT([], 0.5, 100, mulberry32(1)), {});
  assert.deepEqual(WalkSAT([P], 0.5, 100, mulberry32(1)), { P: true });
  assert.equal(WalkSAT([P, Q], 0.5, 0, mulberry32(2)), null);
  const clauses = [expr('A | B'), expr('~A | C'), expr('~B | ~C')];
  for (const p of [0, 1]) {
    const model = WalkSAT(clauses, p, 1000, mulberry32(3));
    assert.ok(clauses.every((c) => plTrue(c, model)));
  }
  // CNF of a single symbol, and of a sentence already in CNF
  assert.equal(String(toCnf('P')), 'P');
  assert.equal(String(toCnf('(A | B) & ~C')), '((A | B) & ~C)');
  assert.equal(expr('P').op, 'P');
  assert.deepEqual(expr('P').args, []);
  // map coloring: one region with one color, two neighbors with one color, no region at all
  assert.deepEqual(cdclSatisfiable(MapColoringSAT(['R'], 'A: ')), { A_R: true });
  assert.equal(cdclSatisfiable(MapColoringSAT(['R'], 'A: B; B: ')), false);
  assert.equal(String(MapColoringSAT(['R', 'G'], {})), 'true');
});

test('agents edge cases: a KB that entails no action, the gold in the start square', () => {
  // no ShouldDo sentence is entailed, so the knowledge-based agent does nothing
  assert.equal(KBAgentProgram(new FolKB())('Glitter'), null);
  const agent = new HybridWumpusAgent(2);
  assert.equal(agent.program(['Glitter']), 'Grab');
  assert.equal(agent.program([]), 'Climb');
});

test('first-order edge cases: empty substitutions and KBs, facts, no match', () => {
  assert.equal(String(subst({}, expr('P(x, A)'))), 'P(x, A)');
  // a binding of a variable that does not occur changes nothing
  assert.equal(String(subst({ y: expr('B') }, expr('P(x, A)'))), 'P(x, A)');
  assert.equal(String(folToCnf('P(A)')), 'P(A)');
  assert.equal(String(folToCnf('P(x) | Q(x)')), '(P(x) | Q(x))');
  // forward and backward chaining: a fact is proved with the empty substitution, a query the
  // KB does not entail and a query to an empty KB give no answer
  assert.deepEqual([...folFcAsk(crimeKb(), expr('Enemy(Nono, America)'))], [{}]);
  assert.deepEqual([...folBcAsk(crimeKb(), expr('Enemy(Nono, America)'))], [{}]);
  assert.equal([...folFcAsk(crimeKb(), expr('Criminal(Nono)'))].length, 0);
  assert.equal([...folFcAsk(new FolKB(), expr('P(A)'))].length, 0);
  assert.equal([...folBcAsk(new FolKB(), expr('P(A)'))].length, 0);
  // APPEND of empty lists, and the only split of the empty list
  assert.deepEqual(appendSolutions([], [], new LogicVariable()), [[[], [], []]]);
  assert.deepEqual(appendSolutions(new LogicVariable(), new LogicVariable(), []), [[[], [], []]]);
  // resolution: no clauses prove nothing, a fact proves itself
  assert.equal(folResolution([], 'P(A)'), false);
  assert.equal(folResolution(['P(A)'], 'P(A)'), true);
  assert.equal(folResolution(['P(x)'], 'P(A)'), true);
  // a contradictory KB entails every query, even one with a predicate it never mentions
  assert.equal(folResolution(['P(A)', '~P(A)'], 'Q(B)'), true);
  assert.equal(folResolution(['P(x) | R(x)', '~P(A)', '~R(y)'], 'Q(B)'), true);
  assert.equal(folResolution(['P(A)', '~P(B)'], 'Q(B)'), false);
  // demodulation and paramodulation with nothing to rewrite
  assert.equal(String(demodulate(expr('Equal(F(x), G(x))'), expr('P(H(A))'))), 'P(H(A))');
  assert.deepEqual(paramodulate(expr('P(A)'), expr('Q(B)')), []);
  // subsumption: a clause subsumes itself, a more general clause subsumes a longer one, not back
  assert.ok(subsumes(expr('P(A)'), expr('P(A)')));
  assert.ok(subsumes(expr('P(x)'), expr('P(A) | Q(B)')));
  assert.ok(!subsumes(expr('P(A) | Q(B)'), expr('P(x)')));
  // two variants subsume each other
  assert.ok(subsumes(expr('P(x)'), expr('P(y)')) && subsumes(expr('P(y)'), expr('P(x)')));
});

test('SAT edge cases: no clauses for DPLL, its branching heuristics and CDCL, subsumption on no clauses', () => {
  // [Figure 7.17] with no clauses every clause is true in the empty model, so DPLL returns it
  // at once whatever the branching heuristic; the constant True converts to no clause either
  for (const h of [noBranchingHeuristic, moms, momsf, posit, zm, dlis, dlcs, jw, jw2]) {
    assert.deepEqual(dpll([], [], {}, h), {});
    assert.deepEqual(dpllSatisfiable('True', h), {});
    assert.equal(dpllSatisfiable('False', h), false);
  }
  for (const strategy of [noRestart, luby, glucose]) {
    assert.deepEqual(cdclSatisfiable('True', 0.95, strategy), {});
    assert.equal(cdclSatisfiable('False', 0.95, strategy), false);
  }
  // the constants are not variables of the CDCL solver: False is dropped from a clause, True
  // satisfies it
  const model = cdclSatisfiable('(A | False) & (B | True)');
  assert.deepEqual([model.A, Object.keys(model).sort()], [true, ['A', 'B']]);
  assert.equal(cdclSatisfiable('~A & (A | False)'), false);
  // resolution with subsumption on no clauses proves nothing, on a single clause its instances
  assert.equal(folResolution([], 'P(A)', false, 5000, true), false);
  assert.equal(folResolution(['P(x)'], 'P(A)', false, 5000, true), true);
  assert.equal(folResolution(['P(x)'], 'Q(A)', false, 5000, true), false);
});

test('proof traces of forward and backward chaining on the crime KB (Figure 9.4)', () => {
  const q = expr('Criminal(x)'), kb = crimeKb(), trace = [];
  assert.deepEqual(answers(folFcAsk(kb, q, { trace }), q), answers(folFcAsk(crimeKb(), q), q));
  assert.deepEqual(trace.map((t) => String(t.fact)), ['Sells(West, M1, Nono)', 'Weapon(M1)', 'Hostile(Nono)', 'Criminal(West)']);
  assert.deepEqual(show(trace[3].theta), { x: 'West', y: 'M1', z: 'Nono' });
  // each fact is the conclusion of a rule of the KB, fired by premises known before it
  const known = new Set(crimeKb().clauses.filter((c) => !parseDefiniteClause(c)[0].length).map(String));
  for (const t of trace) {
    const [p, c] = parseDefiniteClause(t.rule);
    assert.ok(crimeKb().clauses.some((r) => equal(r, t.rule)) && equal(subst(t.theta, c), t.fact));
    assert.deepEqual(t.premises.map(String), subst(t.theta, p).map(String));
    assert.ok(t.premises.every((f) => known.has(String(f))));
    known.add(String(t.fact));
  }
  const tree = [];
  assert.deepEqual(answers(folBcAsk(crimeKb(), q, { trace: tree }), q), answers(folBcAsk(crimeKb(), q), q));
  assert.equal(tree.length, 1);
  assert.equal(String(subst(tree[0].theta, tree[0].goal)), 'Criminal(West)');
  // every node is proved, a leaf by a fact of the KB, an inner node by its premises
  const facts = crimeKb().clauses.filter((c) => !parseDefiniteClause(c)[0].length).map(String);
  const leaves = [];
  const visit = (n) => {
    assert.equal(n.status, 'proved');
    const [p, c] = parseDefiniteClause(n.rule);
    assert.ok(equal(subst(n.theta, c), subst(n.theta, n.goal)));
    assert.deepEqual(n.children.map((m) => String(subst(m.theta, m.goal))), subst(n.theta, p).map(String));
    if (!n.children.length) leaves.push(String(n.rule));
    n.children.forEach(visit);
  };
  visit(tree[0]);
  assert.deepEqual(leaves, ['American(West)', 'Missile(M1)', 'Missile(M1)', 'Owns(Nono, M1)', 'Enemy(Nono, America)']);
  assert.ok(leaves.every((l) => facts.includes(l)));
  // a failed proof: no rule concludes American(Nono)
  const failed = [];
  assert.equal([...folBcAsk(crimeKb(), expr('Criminal(Nono)'), { trace: failed })].length, 0);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].status, 'failed');
  assert.deepEqual(failed[0].children.map((n) => [String(n.goal), n.rule, n.status]), [['American(Nono)', null, 'failed']]);
});

test('proof traces of resolution: a refutation DAG down to the empty clause', () => {
  // every derived clause has earlier parents, and the empty clause descends from the query
  const checkDag = (trace) => {
    trace.forEach((t, i) => {
      if (t.parents === null) assert.ok(['kb', 'query'].includes(t.from));
      else assert.ok(t.parents.length && t.parents.every((j) => Number.isInteger(j) && j < i));
    });
    assert.equal(trace.at(-1).clause, false);
    const ancestors = new Set(), stack = [trace.length - 1];
    while (stack.length) {
      const i = stack.pop();
      if (!ancestors.has(i)) { ancestors.add(i); stack.push(...(trace[i].parents || [])); }
    }
    assert.ok([...ancestors].some((i) => trace[i].from === 'query'));
  };
  const kb = new PropKB(expr('(A | B) & (~A | C) & (~B | C)')), trace = [];
  assert.equal(plResolution(kb, 'C', { trace }), true);
  checkDag(trace);
  assert.deepEqual(trace.slice(0, 4).map((t) => [String(t.clause), t.from]),
    [['(A | B)', 'kb'], ['(~A | C)', 'kb'], ['(~B | C)', 'kb'], ['~C', 'query']]);
  for (const t of trace.filter((u) => u.from === 'resolution')) {
    const [ci, cj] = t.parents.map((j) => trace[j].clause);
    assert.ok(plResolve(ci, cj).some((r) => (r === false ? t.clause === false : key(r) === key(t.clause))));
  }
  const w = wumpusKb(), wt = [];
  assert.equal(plResolution(w, expr('~P11'), { trace: wt }), plResolution(wumpusKb(), expr('~P11')));
  checkDag(wt);
  const none = [];
  assert.equal(plResolution(new PropKB(expr('(A | B) & (~B | C)')), expr('C'), { trace: none }), false);
  assert.ok(none.every((t) => t.clause !== false));

  for (const [clauses, query] of [[west, 'Criminal(West)'], [west, 'Criminal(x)'], [cat, 'Kills(Curiosity, Tuna)']]) {
    const ft = [];
    assert.equal(folResolution(clauses, expr(query), false, 5000, false, { trace: ft }), folResolution(clauses, expr(query)));
    checkDag(ft);
    for (const t of ft.filter((u) => u.parents)) {
      assert.ok(t.theta !== null && typeof t.theta === 'object');
      assert.equal(t.parents.length, t.from === 'factor' ? 1 : 2);
      // the literals of a resolvent come from its parents, up to the unifier
      const preds = new Set(t.parents.flatMap((j) => disjuncts(ft[j].clause).map((l) => `${l.op === '~'}${atom(l).op}`)));
      if (t.clause !== false) assert.ok(disjuncts(t.clause).every((l) => preds.has(`${l.op === '~'}${atom(l).op}`)));
    }
  }
  const barber = [], eq = [];
  assert.ok(folResolution([expr('S(Sk, v) | S(v, v)')], expr('S(w, w) & S(Sk, w)'), false, 5000, false, { trace: barber }));
  checkDag(barber);
  assert.deepEqual(barber.slice(2).map((t) => [String(t.clause), t.from]),
    [['S(Sk, Sk)', 'factor'], ['~S(Sk, Sk)', 'factor'], ['false', 'resolution']]);
  assert.ok(folResolution([expr('Equal(F(A), B)'), expr('P(F(A))')], expr('P(B)'), true, 5000, false, { trace: eq }));
  checkDag(eq);
  assert.ok(eq.some((t) => t.from === 'paramodulation'));
  const nt = [];
  assert.equal(folResolution(west, expr('Criminal(Nono)'), false, 5000, false, { trace: nt }), false);
  assert.ok(nt.length && nt.every((t) => t.clause !== false));
});

test('DPLL and CDCL traces agree with their results', () => {
  const lit = (l) => inspectLiteral(l);
  const pigeonhole = (n, m) => {
    const cs = [];
    for (let i = 0; i < n; i++) cs.push([...Array(m).keys()].map((h) => `P${i}${h}`).join(' | '));
    for (let h = 0; h < m; h++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) cs.push(`~P${i}${h} | ~P${j}${h}`);
    return expr(cs.map((c) => `(${c})`).join(' & '));
  };
  const unsat = [expr('(A | B) & (~A | B) & (A | ~B) & (~A | ~B)'), pigeonhole(3, 2), pigeonhole(4, 3)];
  const sat = [bigSat, expr('(A | B | C) & (~A | ~B) & (~B | ~C) & (A | C)'), pigeonhole(3, 3)];
  for (const s of [...unsat, ...sat]) {
    // DPLL: the assignments of the last path are the model; when unsatisfiable, every decision
    // is flipped and every leaf is a conflict
    const trace = [], model = dpllSatisfiable(s, noBranchingHeuristic, { trace });
    assert.deepEqual(model, dpllSatisfiable(s));
    let path = [];
    for (const t of trace) {
      if (t.type === 'conflict') { assert.equal(plTrue(t.clause, Object.fromEntries(path.map((a) => [a.k, a.v]))), false); continue; }
      path = path.filter((a) => a.level <= t.depth);
      path.push({ k: key(t.symbol), v: t.value, level: ['decide', 'flip'].includes(t.type) ? t.depth + 1 : t.depth });
    }
    const count = (type) => trace.filter((t) => t.type === type).length;
    if (model) assert.deepEqual(Object.fromEntries(path.map((a) => [a.k, a.v])), model);
    else {
      assert.equal(trace.at(-1).type, 'conflict');
      assert.equal(count('flip'), count('decide'));
      assert.equal(count('conflict'), count('decide') + 1);
    }
    // CDCL: every propagation is forced by its reason, every conflict clause and learnt clause
    // is false, the learnt clause has one literal (the first) at the conflict level
    const ct = [], cm = cdclSatisfiable(s, 0.95, noRestart, { trace: ct });
    assert.deepEqual(cm, cdclSatisfiable(s));
    const assign = new Map();
    const isFalse = (l) => { const [p, v] = lit(l); return assign.has(key(p)) && assign.get(key(p)).value !== v; };
    const levelOf = (l) => assign.get(key(lit(l)[0])).level;
    const backtrack = (level) => { for (const [k, a] of assign) if (a.level > level) assign.delete(k); };
    for (const t of ct) {
      if (t.type === 'restart') backtrack(0);
      else if (t.type === 'decide') { backtrack(t.level - 1); assign.set(key(lit(t.literal)[0]), { value: lit(t.literal)[1], level: t.level }); }
      else if (t.type === 'propagate') {
        assert.ok(t.reason.some((l) => equal(l, t.literal)));
        assert.ok(t.reason.filter((l) => !equal(l, t.literal)).every(isFalse));
        assign.set(key(lit(t.literal)[0]), { value: lit(t.literal)[1], level: t.level });
      } else {
        assert.ok(t.clause.every(isFalse));
        if (t.learnt === null) { assert.equal(t.level, 0); continue; }
        assert.ok(t.learnt.every(isFalse));
        assert.equal(levelOf(t.learnt[0]), t.level);
        assert.ok(t.learnt.slice(1).every((l) => levelOf(l) < t.level));
        assert.equal(t.backjump, Math.max(0, ...t.learnt.slice(1).map(levelOf)));
        backtrack(t.backjump);
      }
    }
    if (cm) assert.deepEqual(Object.fromEntries([...assign].map(([k, a]) => [k, a.value])), cm);
    else assert.ok(ct.at(-1).type === 'conflict' && ct.at(-1).learnt === null);
  }
  const ct = [];
  assert.equal(cdclSatisfiable(pigeonhole(4, 3), 0.95, noRestart, { trace: ct }), false);
  assert.ok(ct.some((t) => t.type === 'conflict' && t.learnt && t.learnt.length > 1));
});

test('symbolic differentiation: diff, simp and d', () => {
  const x = expr('x');
  assert.equal(String(diff(expr('x * x'), x)), '((x * 1) + (x * 1))');
  assert.equal(String(simp(expr('(x * 1) + (x * 1)'))), '(2 * x)');
  assert.equal(String(d(expr('x * x - x'), x)), '((2 * x) - 1)');
  assert.equal(d(expr('y'), x), 0);
  assert.equal(String(d(expr('log(x)'), x)), '(1 / x)');
  assert.equal(simp(expr('x / x')), 1);
  assert.throws(() => diff(expr('F(x)'), x), /Unknown op/);
});
