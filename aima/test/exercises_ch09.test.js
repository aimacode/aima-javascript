import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Expr, expr, unify, subst, equal, conjuncts, disjuncts, negateLiteral, FolKB, folFcAsk, folBcAsk, crimeKb, folToCnf,
  folResolution, folResolvents, canonicalClause, demodulate, parseDefiniteClause, standardizeVariables, isVariable,
  subsumes, fullSubst, d,
} from '../logic.js';

// unify the pair; when it succeeds the substitution makes the two sentences identical
function mgu(a, b) {
  const [x, y] = [expr(a), expr(b)], theta = unify(x, y, {});
  if (theta !== null) {
    const full = (s) => { let t = s; for (let i = 0; i < 5; i++) t = subst(theta, t); return t; };
    assert.ok(equal(full(x), full(y)), `${a} / ${b}`);
  }
  return theta;
}

// The bindings of theta, each applied until nothing changes, as strings
const bindings = (theta) => Object.fromEntries(Object.keys(theta).map((v) => [v, String(fullSubst(theta, theta[v]))]));

// 9-Inference-In-First-Order-Logic/ex_4
test('ch09_ex4: most general unifiers, and the pair that fails', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(mgu('P(A, B, B)', 'P(x, y, z)')).map(([k, v]) => [k, String(v)])),
    { x: 'A', y: 'B', z: 'B' });
  assert.equal(mgu('Q(y, G(A, B))', 'Q(G(x, x), y)'), null);
  assert.notEqual(mgu('Older(Father(y), y)', 'Older(Father(x), John)'), null);
  assert.equal(mgu('Knows(Father(y), y)', 'Knows(x, x)'), null);
  // as in the community answer
  assert.deepEqual(bindings(mgu('Older(Father(y), y)', 'Older(Father(x), John)')), { x: 'John', y: 'John' });
});

// 9-Inference-In-First-Order-Logic/ex_5
test('ch09_ex5: most general unifiers, second version', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(mgu('P(A, A, B)', 'P(x, y, z)')).map(([k, v]) => [k, String(v)])),
    { x: 'A', y: 'A', z: 'B' });
  assert.equal(mgu('Q(y, G(A, B))', 'Q(G(x, x), y)'), null);
  assert.notEqual(mgu('Older(Father(y), y)', 'Older(Father(x), Jerry)'), null);
  assert.equal(mgu('Knows(Father(y), y)', 'Knows(x, x)'), null);
  // as in the community answer: the most general unifiers
  assert.deepEqual(bindings(mgu('P(A, A, B)', 'P(x, y, z)')), { x: 'A', y: 'A', z: 'B' });
  assert.deepEqual(bindings(mgu('Older(Father(y), y)', 'Older(Father(x), Jerry)')), { x: 'Jerry', y: 'Jerry' });
});

// A FolKB whose backward chaining gives up after a number of rule fetches
class BoundedKB extends FolKB {
  constructor(clauses, bound) { super(clauses); this.bound = bound; this.fetches = 0; }
  fetchRulesForGoal(goal) {
    if (++this.fetches > this.bound) throw new Error('bound exceeded');
    return this.clauses;
  }
}

// 9-Inference-In-First-Order-Logic/ex_9
test('ch09_ex9: forward chaining infers P(B) and never Q(A); backward chaining on P(B) does not stop', () => {
  const clauses = ['P(F(x)) ==> P(x)', 'Q(x) ==> P(F(x))', 'P(A)', 'Q(B)'];
  assert.ok([...folFcAsk(new FolKB(clauses), expr('P(B)'))].length > 0);
  assert.equal([...folFcAsk(new FolKB(clauses), expr('Q(A)'))].length, 0);
  assert.throws(() => folBcAsk(new BoundedKB(clauses, 40), expr('P(B)')).next(), /bound exceeded/);
  // as in the community answer: FC stops with these facts
  const forward = new FolKB(clauses);
  [...folFcAsk(forward, expr('P(B)'))];
  [...folFcAsk(forward, expr('Q(A)'))];
  assert.deepEqual(forward.clauses.filter((c) => c.op !== '==>').map(String).sort(), ['P(A)', 'P(B)', 'P(F(B))', 'Q(B)']);
  // depth-first backward chaining keeps rewriting P(B) into P(F(B)), P(F(F(B))), ...
  const goals = [];
  class Recording extends BoundedKB { fetchRulesForGoal(goal) { goals.push(String(goal)); return super.fetchRulesForGoal(goal); } }
  assert.throws(() => folBcAsk(new Recording(clauses, 50), expr('P(B)')).next(), /bound exceeded/);
  assert.equal(goals[3], 'P(F(F(F(B))))');
});

// 9-Inference-In-First-Order-Logic/ex_17
test('ch09_ex17: backward and forward chaining prove Criminal(West)', () => {
  const q = expr('Criminal(x)');
  const bc = [...folBcAsk(crimeKb(), q)].map((t) => String(subst(t, q)));
  const fc = [...folFcAsk(crimeKb(), q)].map((t) => String(subst(t, q)));
  assert.deepEqual([...new Set(bc)], ['Criminal(West)']);
  assert.deepEqual([...new Set(fc)], ['Criminal(West)']);
  // as in the community answer: the first of the nonempty values of goals, in order (the goals whose
  // rules backward chaining fetches, after the query; v_n are standardized variables)
  const fetched = [];
  class Recording extends FolKB { fetchRulesForGoal(goal) { fetched.push(String(goal).replace(/v_\d+/g, '_')); return this.clauses; } }
  folBcAsk(new Recording(crimeKb().clauses), q).next();
  assert.deepEqual(fetched, ['Criminal(x)', 'American(x)', 'Weapon(_)', 'Missile(_)', 'Sells(West, M1, _)', 'Missile(M1)',
    'Owns(Nono, M1)', 'Hostile(Nono)', 'Enemy(Nono, America)']);
});

const member = () => new FolKB(['P(x, Cons(x, y))', 'P(x, z) ==> P(x, Cons(y, z))']);
const list = (xs) => xs.reduceRight((t, x) => `Cons(${x}, ${t})`, 'Nil');

// The values of the variable a in the answers to the query, in order
function values(query) {
  const q = expr(query);
  return [...folBcAsk(member(), q)].map((t) => {
    let s = q;
    for (let i = 0; i < 10; i++) s = subst(t, s);
    return String(s.args[0]);
  });
}

// 9-Inference-In-First-Order-Logic/ex_18
test('ch09_ex18: member over Cons lists: P(a, [2,1,3]) and P(2, [1,a,3])', () => {
  // as in the community answer: the solutions in order, and none for the empty list
  assert.deepEqual(values('P(a, Nil)'), []);
  assert.deepEqual(values(`P(a, ${list([2, 1, 3])})`), ['2', '1', '3']);
  const q = expr(`P(2, ${list([1, 'a', 3])})`), answers = [...folBcAsk(member(), q)];
  assert.equal(answers.length, 1);
  assert.equal(String(subst(answers[0], q)), String(expr(`P(2, ${list([1, 2, 3])})`)));
});

// 9-Inference-In-First-Order-Logic/ex_19
test('ch09_ex19: member over Cons lists: P(a, [1,2,3]) and P(2, [1,a,3])', () => {
  // as in the community answer: the solutions in order, and none for the empty list
  assert.deepEqual(values('P(a, Nil)'), []);
  assert.deepEqual(values(`P(a, ${list([1, 2, 3])})`), ['1', '2', '3']);
  const answers = [...folBcAsk(member(), expr(`P(2, ${list([1, 'a', 3])})`))];
  assert.deepEqual(answers.map((t) => String(fullSubst(t, expr('a')))), ['2']);
  assert.equal([...folBcAsk(member(), expr(`P(4, ${list([1, 2, 3])})`))].length, 0);
});

const clausesOf = (...ss) => ss.flatMap((s) => conjuncts(folToCnf(s)));

// Refute a clause set by set-of-support resolution, with its last clause as the support
function refute(clauses, maxClauses = 5000) {
  const support = clauses[clauses.length - 1], lits = disjuncts(support).map(negateLiteral);
  return folResolution(clauses.slice(0, -1), lits.length === 1 ? lits[0] : new Expr('&', ...lits), false, maxClauses);
}

// 9-Inference-In-First-Order-Logic/ex_24
test('ch09_ex24: the barber sentence is inconsistent', () => {
  const clauses = clausesOf('Exists(p, ForAll(q, S(p, q) <=> ~S(q, q)))');
  assert.ok(clauses.length >= 2);
  assert.ok(refute(clauses));
  // as in the community answer: S(P, q) | S(q, q) and ~S(P, q) | ~S(q, q), with P the Skolem constant
  assert.equal(clauses.length, 2);
  const P = clauses[0].args[0].args[0];
  assert.deepEqual(clauses.map(canonicalClause).sort(), [new Expr('|', new Expr('S', P, expr('q')), expr('S(q, q)')),
    new Expr('|', new Expr('~', new Expr('S', P, expr('q'))), expr('~S(q, q)'))].map(canonicalClause).sort());
});

// The clauses of the premise and of the negated conclusion of exercises 9.27 and 9.28, with the
// standardized variables renamed v and the Skolem constants Sk
const headClauses = (kind) => clausesOf(`ForAll(x, ${kind}(x) ==> Animal(x))`,
  `~ForAll(h, Exists(x, ${kind}(x) & HeadOf(h, x)) ==> Exists(y, Animal(y) & HeadOf(h, y)))`)
  .map((c) => String(c).replace(/v_\d+/g, 'v').replace(/Sk\d+/g, 'Sk')).sort();

// 9-Inference-In-First-Order-Logic/ex_27
test('ch09_ex27: the head of a horse is the head of an animal', () => {
  const clauses = clausesOf('ForAll(x, Horse(x) ==> Animal(x))',
    '~ForAll(h, Exists(x, Horse(x) & HeadOf(h, x)) ==> Exists(y, Animal(y) & HeadOf(h, y)))');
  assert.ok(refute(clauses));
  // as in the community answer: one clause for the premise, three for the negated conclusion
  assert.deepEqual(headClauses('Horse'), ['(Animal(v) | ~Horse(v))', '(~Animal(v) | ~HeadOf(Sk, v))', 'HeadOf(Sk, Sk)', 'Horse(Sk)']);
});

// 9-Inference-In-First-Order-Logic/ex_28
test('ch09_ex28: the head of a sheep is the head of an animal', () => {
  const clauses = clausesOf('ForAll(x, Sheep(x) ==> Animal(x))',
    '~ForAll(h, Exists(x, Sheep(x) & HeadOf(h, x)) ==> Exists(y, Animal(y) & HeadOf(h, y)))');
  assert.ok(refute(clauses));
  // as in the community answer
  assert.deepEqual(headClauses('Sheep'), ['(Animal(v) | ~Sheep(v))', '(~Animal(v) | ~HeadOf(Sk, v))', 'HeadOf(Sk, Sk)', 'Sheep(Sk)']);
});

// The term t with the bindings of theta applied until nothing changes
function resolve(theta, t) {
  for (let i = 0; i < 50; i++) {
    const u = subst(theta, t);
    if (equal(u, t)) return u;
    t = u;
  }
  return t;
}

// Depth-bounded backward chaining: yield the substitutions proving the goals, each goal a [goal, depth] pair;
// cut.off becomes true when a branch reaches depth 0
function* bc(kb, goals, theta, cut) {
  if (theta === null) return;
  if (!goals.length) { yield theta; return; }
  const [[goal, depth], ...rest] = goals;
  if (depth <= 0) { cut.off = true; return; }
  for (const rule of kb.clauses) {
    const [lhs, rhs] = parseDefiniteClause(standardizeVariables(rule));
    yield* bc(kb, [...lhs.map((g) => [g, depth - 1]), ...rest], unify(rhs, subst(theta, goal), theta), cut);
  }
}

// The first proof of query by iterative deepening up to maxDepth, or null
function idProve(kb, query, maxDepth) {
  for (let d = 1; d <= maxDepth; d++) {
    const r = bc(kb, [[expr(query), d]], {}, {}).next();
    if (!r.done) return r.value;
  }
  return null;
}

const horseClauses = ['Horse(x) ==> Mammal(x)', 'Cow(x) ==> Mammal(x)', 'Pig(x) ==> Mammal(x)',
  '(Offspring(x, y) & Horse(y)) ==> Horse(x)', 'Horse(Bluebeard)', 'Parent(Bluebeard, Charlie)',
  'Offspring(x, y) ==> Parent(y, x)', 'Parent(x, y) ==> Offspring(y, x)',
  // every mammal has a parent: G is the Skolem function
  'Mammal(x) ==> Parent(G(x), x)'];
const fcProves = (clauses, q) => !folFcAsk(new FolKB(clauses), expr(q)).next().done;

// 9-Inference-In-First-Order-Logic/ex_7
test('ch09_ex7: forward chaining on the horse sentences derives Mammal(Bluebeard) and Horse(Charlie)', () => {
  assert.ok(fcProves(horseClauses, 'Mammal(Bluebeard)'));
  assert.ok(fcProves(horseClauses, 'Horse(Charlie)'));
  assert.ok(fcProves(horseClauses, 'Mammal(Charlie)'));
  assert.ok(!fcProves(horseClauses, 'Cow(Charlie)'));
});

// 9-Inference-In-First-Order-Logic/ex_8
test('ch09_ex8: the occurs check and the Skolem function block P(q, q)', () => {
  assert.equal(unify(expr('P(x, F(x))'), expr('P(q, q)'), {}), null);
  const [clause] = conjuncts(folToCnf('ForAll(x, Exists(y, P(x, y)))'));
  // the existential became a function of x
  assert.ok(clause.args[1] instanceof Expr && clause.args[1].args.some((a) => equal(a, clause.args[0])));
  assert.ok(!folResolution([clause], expr('P(q, q)'), false, 500));
  // a Skolem constant in place of the function would let resolution derive P(q, q)
  assert.ok(folResolution([expr('P(x, Sk0)')], expr('P(q, q)')));
});

const leqKb = (a, b) => new FolKB([`Leq(0, ${a})`, `Leq(${b}, 9)`, 'Leq(x, x)', 'Leq(x, Plus(x, 0))', 'Leq(Plus(x, 0), x)',
  'Leq(Plus(x, y), Plus(y, x))', '(Leq(w, y) & Leq(x, z)) ==> Leq(Plus(w, x), Plus(y, z))', '(Leq(x, y) & Leq(y, z)) ==> Leq(x, z)']);

// 9-Inference-In-First-Order-Logic/ex_11
test('ch09_ex11: depth-bounded backward chaining proves 7 <= 3 + 9', () => {
  assert.notEqual(idProve(leqKb(3, 7), 'Leq(7, Plus(3, 9))', 5), null);
});

// 9-Inference-In-First-Order-Logic/ex_12
test('ch09_ex12: depth-bounded backward chaining proves 5 <= 4 + 9', () => {
  assert.notEqual(idProve(leqKb(4, 5), 'Leq(5, Plus(4, 9))', 5), null);
  // as in the community answer: the three forward-chaining steps
  const steps = [['(Leq(w, y) & Leq(x, z)) ==> Leq(Plus(w, x), Plus(y, z))', ['Leq(N0, N4)', 'Leq(N5, N9)'], 'Leq(Plus(N0, N5), Plus(N4, N9))'],
    ['(Leq(x, y) & Leq(y, z)) ==> Leq(x, z)', ['Leq(N5, Plus(N5, N0))', 'Leq(Plus(N5, N0), Plus(N0, N5))'], 'Leq(N5, Plus(N0, N5))'],
    ['(Leq(x, y) & Leq(y, z)) ==> Leq(x, z)', ['Leq(N5, Plus(N0, N5))', 'Leq(Plus(N0, N5), Plus(N4, N9))'], 'Leq(N5, Plus(N4, N9))']];
  for (const [rule, premises, conclusion] of steps) {
    const r = expr(rule), theta = unify(r.args[0], new Expr('&', ...premises.map(expr)), {});
    assert.equal(String(fullSubst(theta, r.args[1])), conclusion);
  }
  // the premises of the second step are instances of axioms 4 and 6
  assert.notEqual(unify(expr('Leq(x, Plus(x, N0))'), expr('Leq(N5, Plus(N5, N0))'), {}), null);
  assert.notEqual(unify(expr('Leq(Plus(x, y), Plus(y, x))'), expr('Leq(Plus(N5, N0), Plus(N0, N5))'), {}), null);
});

// 9-Inference-In-First-Order-Logic/ex_13
test('ch09_ex13: with no siblings, the father of the man is the speaker', () => {
  const clauses = ['Father(HisFather, Man)', 'Father(MyFather, Me)', 'Son(HisFather, MyFather)', '~Son(x, y) | Child(x, y)',
    '~Father(p, Me) | ~Child(x, p) | Equal(x, Me)'].map(expr);
  assert.ok(folResolution(clauses, expr('Father(Me, Man)'), true));
});

// 9-Inference-In-First-Order-Logic/ex_16
test('ch09_ex16: bounded backward chaining enumerates horses, each entailed by forward chaining', () => {
  const kb = new FolKB(horseClauses), cut = {}, q = expr('Horse(h)');
  const found = new Set([...bc(kb, [[q, 4]], {}, cut)].map((t) => String(resolve(t, q).args[0])));
  assert.ok(found.has('Bluebeard') && found.has('Charlie'));
  for (const h of found) assert.ok(fcProves(horseClauses, `Horse(${h})`), h);
  // the search is infinite: the bound cut some branch
  assert.equal(cut.off, true);
  // as in the community answer: forward chaining finds exactly these two
  const fc = [...folFcAsk(new FolKB(horseClauses), q)].map((t) => String(fullSubst(t, expr('h'))));
  assert.deepEqual(fc.sort(), ['Bluebeard', 'Charlie']);
});

// 9-Inference-In-First-Order-Logic/ex_20
test('ch09_ex20: sorting by definite clauses agrees with sort', () => {
  const clauses = ['Select(x, Cons(x, t), t)', 'Select(x, t, r) ==> Select(x, Cons(h, t), Cons(h, r))', 'Perm(Nil, Nil)',
    '(Select(h, l, r) & Perm(r, t)) ==> Perm(l, Cons(h, t))', 'Sorted(Nil)', 'Sorted(Cons(x, Nil))',
    '(Leq(x, y) & Sorted(Cons(y, t))) ==> Sorted(Cons(x, Cons(y, t)))', '(Perm(l, s) & Sorted(s)) ==> Sort(l, s)'];
  for (let i = 1; i <= 5; i++) for (let j = i; j <= 5; j++) clauses.push(`Leq(N${i}, N${j})`);
  const kb = new FolKB(clauses);
  const toTerm = (xs) => xs.reduceRight((t, x) => `Cons(N${x}, ${t})`, 'Nil');
  const toList = (t) => (t.op === 'Nil' ? [] : [Number(t.args[0].op.slice(1)), ...toList(t.args[1])]);
  for (const l of [[3, 1, 2], [5, 4, 3, 2], [1, 2, 3], [2, 5, 1, 4], [4]]) {
    const q = expr(`Sort(${toTerm(l)}, s)`), theta = folBcAsk(kb, q).next().value;
    assert.deepEqual(toList(resolve(theta, q).args[1]), [...l].sort((a, b) => a - b));
  }
});

// 9-Inference-In-First-Order-Logic/ex_21
test('ch09_ex21: demodulation rewrites x + 0 to x', () => {
  const rule = expr('Equal(Plus(x, 0), x)');
  assert.ok(equal(demodulate(rule, expr('Q(Plus(Plus(A, 0), 0))')), expr('Q(A)')));
  assert.ok(equal(demodulate(rule, expr('Q(Times(Plus(B, 0), A))')), expr('Q(Times(B, A))')));
  assert.ok(equal(demodulate(rule, expr('Q(Plus(A, B))')), expr('Q(Plus(A, B))')));
  // as in the community answer: the derivatives of the rewrite rules for d, simplified
  const x = expr('x');
  assert.equal(String(d(expr('x * x - x'), x)), '((2 * x) - 1)');
  assert.equal(String(d(expr('x ** 3 + 2 * x'), x)), '((3 * (x ** 2)) + 2)');
  assert.equal(String(d(expr('x ** x'), x)), '((x * (x ** (x - 1))) + ((x ** x) * log(x)))');
  assert.equal(String(d(expr('log(x * x)'), x)), '((2 * x) / (x ** 2))');
  const evaluate = (e, v) => {
    if (typeof e === 'number') return e;
    if (!e.args.length) return v;
    const vs = e.args.map((a) => evaluate(a, v));
    if (e.op === 'log') return Math.log(vs[0]);
    if (e.op === '-' && vs.length === 1) return -vs[0];
    return { '+': vs[0] + vs[1], '-': vs[0] - vs[1], '*': vs[0] * vs[1], '/': vs[0] / vs[1], '**': vs[0] ** vs[1] }[e.op];
  };
  for (const f of ['x * x - x', 'x ** 3 + 2 * x', '(x + 1) / (x * x)', 'log(x * x)', 'x ** x', 'x - (-x)', '(x * 2) / (-(x * 2))', 'x ** 2 / x']) {
    const derivative = d(expr(f), x);
    for (const point of [0.7, 1.3, 2.5]) {
      const h = 1e-6, numeric = (evaluate(expr(f), point + h) - evaluate(expr(f), point - h)) / (2 * h);
      assert.ok(Math.abs(evaluate(derivative, point) - numeric) <= Math.max(1e-4 * Math.abs(numeric), 1e-6), f);
    }
  }
});

// 9-Inference-In-First-Order-Logic/ex_22
test('ch09_ex22: Solve returns a path of successors ending in a goal', () => {
  const facts = [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'E'], ['D', 'F']];
  const kb = new FolKB([...facts.map(([a, b]) => `Successor(${a}, ${b})`), 'Goal(E)', 'Goal(x) ==> Solve(x, Cons(x, Nil))',
    '(Successor(x, y) & Solve(y, p)) ==> Solve(x, Cons(x, p))']);
  const q = expr('Solve(A, p)'), path = [];
  for (let t = resolve(folBcAsk(kb, q).next().value, q).args[1]; t.op !== 'Nil'; t = t.args[1]) path.push(t.args[0].op);
  assert.equal(path[0], 'A');
  assert.equal(path.at(-1), 'E');
  for (let i = 1; i < path.length; i++) assert.ok(facts.some(([a, b]) => a === path[i - 1] && b === path[i]));
  // the graph of the community answer: the path found, as in the community answer
  const edges = [['S', 'A'], ['S', 'B'], ['A', 'C'], ['B', 'C'], ['C', 'G'], ['A', 'D']];
  const kb2 = new FolKB([...edges.map(([a, b]) => `Successor(${a}, ${b})`), 'Goal(G)', 'Goal(x) ==> Solve(x, Cons(x, Nil))',
    '(Successor(x, y) & Solve(y, p)) ==> Solve(x, Cons(x, p))']);
  const q2 = expr('Solve(S, p)'), states = [];
  for (let t = resolve(folBcAsk(kb2, q2).next().value, q2).args[1]; t.op !== 'Nil'; t = t.args[1]) states.push(t.args[0].op);
  assert.deepEqual(states, ['S', 'A', 'C', 'G']);
});

// A string of s with its variables renamed in order of appearance, equal for variants
function variantKey(s) {
  const names = new Map();
  const walk = (x) => {
    if (isVariable(x)) { if (!names.has(x.op)) names.set(x.op, `V${names.size}`); return names.get(x.op); }
    if (!(x instanceof Expr)) return String(x);
    return x.args.length ? `${x.op}(${x.args.map(walk).join(',')})` : x.op;
  };
  return walk(s);
}

// Forward chaining in rounds over facts that may contain variables: the bindings for query, or 'bound'
function boundedFc(facts, rules, query, maxRounds) {
  facts = facts.map(expr);
  for (let round = 0; round < maxRounds; round++) {
    for (const f of facts) {
      const theta = unify(expr(query), standardizeVariables(f), {});
      if (theta !== null) return theta;
    }
    const fresh = [], keys = new Set(facts.map(variantKey));
    for (const rule of rules) {
      const [lhs, rhs] = parseDefiniteClause(standardizeVariables(expr(rule)));
      const match = (ps, theta) => {
        if (theta === null) return;
        if (!ps.length) {
          const q = resolve(theta, rhs), k = variantKey(q);
          if (!keys.has(k)) { keys.add(k); fresh.push(q); }
          return;
        }
        for (const f of facts) match(ps.slice(1), unify(subst(theta, ps[0]), standardizeVariables(f), theta));
      };
      match(lhs, {});
    }
    facts = [...facts, ...fresh];
  }
  return 'bound';
}

// 9-Inference-In-First-Order-Logic/ex_23
test('ch09_ex23: bounded forward chaining answers Ancestor(Mother(y), John) with y/John', () => {
  const facts = ['Ancestor(Mother(x), x)'], rules = ['(Ancestor(x, y) & Ancestor(y, z)) ==> Ancestor(x, z)'];
  const y = (q) => String(resolve(boundedFc(facts, rules, q, 5), expr('y')));
  assert.equal(y('Ancestor(Mother(y), John)'), 'John');
  assert.equal(y('Ancestor(Mother(Mother(y)), John)'), 'John');
  assert.equal(boundedFc(facts, rules, 'Ancestor(Mother(John), Mother(Mother(John)))', 5), 'bound');
  // as in the community answer: (1) at once, (2) and (3) after one iteration, (3) with y unbound
  assert.notEqual(boundedFc(facts, rules, 'Ancestor(Mother(y), John)', 1), 'bound');
  assert.equal(boundedFc(facts, rules, 'Ancestor(Mother(Mother(y)), John)', 1), 'bound');
  assert.equal(y('Ancestor(Mother(Mother(y)), John)'), 'John');
  assert.notEqual(boundedFc(facts, rules, 'Ancestor(Mother(Mother(y)), John)', 2), 'bound');
  const q3 = 'Ancestor(Mother(Mother(Mother(y))), Mother(y))';
  assert.equal(boundedFc(facts, rules, q3, 1), 'bound');
  const theta = boundedFc(facts, rules, q3, 2);
  assert.notEqual(theta, 'bound');
  assert.ok(isVariable(resolve(theta, expr('y'))));
});

// 9-Inference-In-First-Order-Logic/ex_26
test('ch09_ex26: two clauses with two resolvents that are not variants', () => {
  const rs = folResolvents(expr('P(x) | Q(x)'), expr('~P(A) | ~Q(B)'));
  assert.equal(rs.length, 2);
  assert.notEqual(canonicalClause(rs[0]), canonicalClause(rs[1]));
  const keys = rs.map(canonicalClause).sort();
  assert.deepEqual(keys, [canonicalClause(expr('Q(A) | ~Q(B)')), canonicalClause(expr('P(B) | ~P(A)'))].sort());
  // as in the community answer
  assert.deepEqual(folResolvents(expr('P(x) | Q(x)'), expr('~P(A) | ~P(B)')).map(canonicalClause).sort(),
    [canonicalClause(expr('Q(A) | ~P(B)')), canonicalClause(expr('Q(B) | ~P(A)'))].sort());
});

// 9-Inference-In-First-Order-Logic/ex_29
test('ch09_ex29: resolution proves (A) from (B) but not (B) from (A)', () => {
  const a = 'ForAll(x, Exists(y, Geq(x, y)))', b = 'Exists(y, ForAll(x, Geq(x, y)))';
  assert.ok(refute(clausesOf(b, `~${a}`)));
  assert.ok(!refute(clausesOf(a, `~${b}`), 500));
  // as in the community answer: one step with {x/X, y/Y} in (f), the occurs check in (g)
  assert.deepEqual(bindings(unify(expr('Geq(x, Y)'), expr('Geq(X, y)'), {})), { x: 'X', y: 'Y' });
  assert.equal(unify(expr('Geq(x, F(x))'), expr('Geq(G(y), y)'), {}), null);
});

// 9-Inference-In-First-Order-Logic/ex_10
test('ch09_ex10: one definite clause and 9 ground facts encode any 3-SAT problem', () => {
  // as in the community answer: one definite clause and 9 ground facts encode any 3-SAT problem
  const facts = ['Not(T, F)', 'Not(F, T)'];
  for (const a of 'TF') for (const b of 'TF') for (const c of 'TF') if (a + b + c !== 'FFF') facts.push(`Or(${a}, ${b}, ${c})`);
  assert.equal(facts.length, 9);
  // the single definite clause of the community answer for a 3-SAT problem over X1..Xn
  const satClause = (clauses, n) => {
    const lit = (l) => (l > 0 ? `x${l}` : `n${-l}`);
    const body = [...Array.from({ length: n }, (_, i) => `Not(x${i + 1}, n${i + 1})`), ...clauses.map((c) => `Or(${c.map(lit).join(', ')})`)];
    return `${body.join(' & ')} ==> Satisfiable`;
  };
  const satisfiable = [[1, 2, -3], [-1, 2, 3], [-2, -3, 1], [-1, -2, -3]];
  assert.ok(!folBcAsk(new FolKB([...facts, satClause(satisfiable, 3)]), expr('Satisfiable')).next().done);
  const allSigns = [];
  for (const s1 of [1, -1]) for (const s2 of [1, -1]) for (const s3 of [1, -1]) allSigns.push([s1, 2 * s2, 3 * s3]);
  assert.ok(folBcAsk(new FolKB([...facts, satClause(allSigns, 3)]), expr('Satisfiable')).next().done);
});

// Every term obtained from term by replacing some subterms with fresh variables
function generalizations(term, fresh) {
  const options = [new Expr(`v${fresh.n++}`)];
  if (term instanceof Expr && term.args.length) {
    let combos = [[]];
    for (const a of term.args) combos = combos.flatMap((c) => generalizations(a, fresh).map((g) => [...c, g]));
    options.push(...combos.map((args) => new Expr(term.op, ...args)));
  } else options.push(term);
  return options;
}

// 9-Inference-In-First-Order-Logic/ex_6
test('ch09_ex6: the subsumption lattice of Employs(Mother(John), Father(Richard))', () => {
  const base = expr('Employs(Mother(John), Father(Richard))'), fresh = { n: 0 };
  let combos = [[]];
  for (const a of base.args) combos = combos.flatMap((c) => generalizations(a, fresh).map((g) => [...c, g]));
  const lattice = combos.map((args) => new Expr(base.op, ...args));
  assert.equal(lattice.length, 9);
  for (const node of lattice) {
    assert.notEqual(unify(node, base, {}), null);
    assert.ok(subsumes(node, base));
  }
  for (const p of lattice) {
    for (const c of lattice) {
      if (p !== c && subsumes(p, c) && !subsumes(c, p)) assert.notEqual(unify(p, c, {}), null);
    }
  }
  const top = lattice.filter((n) => lattice.every((m) => subsumes(n, m)));
  assert.equal(top.length, 1);
  assert.ok(top[0].args.every((a) => !a.args.length && isVariable(a)));
});
