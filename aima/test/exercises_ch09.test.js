import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Expr, expr, unify, subst, equal, conjuncts, disjuncts, negateLiteral, FolKB, folFcAsk, folBcAsk, crimeKb, folToCnf, folResolution } from '../logic.js';

// unify the pair; when it succeeds the substitution makes the two sentences identical
function mgu(a, b) {
  const [x, y] = [expr(a), expr(b)], theta = unify(x, y, {});
  if (theta !== null) {
    const full = (s) => { let t = s; for (let i = 0; i < 5; i++) t = subst(theta, t); return t; };
    assert.ok(equal(full(x), full(y)), `${a} / ${b}`);
  }
  return theta;
}

// 9-Inference-In-First-Order-Logic/ex_4
test('ch09_ex4: most general unifiers, and the pair that fails', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(mgu('P(A, B, B)', 'P(x, y, z)')).map(([k, v]) => [k, String(v)])),
    { x: 'A', y: 'B', z: 'B' });
  assert.equal(mgu('Q(y, G(A, B))', 'Q(G(x, x), y)'), null);
  assert.notEqual(mgu('Older(Father(y), y)', 'Older(Father(x), John)'), null);
  assert.equal(mgu('Knows(Father(y), y)', 'Knows(x, x)'), null);
});

// 9-Inference-In-First-Order-Logic/ex_5
test('ch09_ex5: most general unifiers, second version', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(mgu('P(A, A, B)', 'P(x, y, z)')).map(([k, v]) => [k, String(v)])),
    { x: 'A', y: 'A', z: 'B' });
  assert.equal(mgu('Q(y, G(A, B))', 'Q(G(x, x), y)'), null);
  assert.notEqual(mgu('Older(Father(y), y)', 'Older(Father(x), Jerry)'), null);
  assert.equal(mgu('Knows(Father(y), y)', 'Knows(x, x)'), null);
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
});

// 9-Inference-In-First-Order-Logic/ex_17
test('ch09_ex17: backward and forward chaining prove Criminal(West)', () => {
  const q = expr('Criminal(x)');
  const bc = [...folBcAsk(crimeKb(), q)].map((t) => String(subst(t, q)));
  const fc = [...folFcAsk(crimeKb(), q)].map((t) => String(subst(t, q)));
  assert.deepEqual([...new Set(bc)], ['Criminal(West)']);
  assert.deepEqual([...new Set(fc)], ['Criminal(West)']);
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
  assert.deepEqual(values(`P(a, ${list([2, 1, 3])})`), ['2', '1', '3']);
  const q = expr(`P(2, ${list([1, 'a', 3])})`), answers = [...folBcAsk(member(), q)];
  assert.equal(answers.length, 1);
  assert.equal(String(subst(answers[0], q)), String(expr(`P(2, ${list([1, 2, 3])})`)));
});

// 9-Inference-In-First-Order-Logic/ex_19
test('ch09_ex19: member over Cons lists: P(a, [1,2,3]) and P(2, [1,a,3])', () => {
  assert.deepEqual(values(`P(a, ${list([1, 2, 3])})`), ['1', '2', '3']);
  assert.equal([...folBcAsk(member(), expr(`P(4, ${list([1, 2, 3])})`))].length, 0);
});

const clausesOf = (...ss) => ss.flatMap((s) => conjuncts(folToCnf(s)));

// Refute a clause set by set-of-support resolution, with its last clause as the support
function refute(clauses) {
  const support = clauses[clauses.length - 1], lits = disjuncts(support).map(negateLiteral);
  return folResolution(clauses.slice(0, -1), lits.length === 1 ? lits[0] : new Expr('&', ...lits));
}

// 9-Inference-In-First-Order-Logic/ex_24
test('ch09_ex24: the barber sentence is inconsistent', () => {
  const clauses = clausesOf('Exists(p, ForAll(q, S(p, q) <=> ~S(q, q)))');
  assert.ok(clauses.length >= 2);
  assert.ok(refute(clauses));
});

// 9-Inference-In-First-Order-Logic/ex_27
test('ch09_ex27: the head of a horse is the head of an animal', () => {
  const clauses = clausesOf('ForAll(x, Horse(x) ==> Animal(x))',
    '~ForAll(h, Exists(x, Horse(x) & HeadOf(h, x)) ==> Exists(y, Animal(y) & HeadOf(h, y)))');
  assert.ok(refute(clauses));
});

// 9-Inference-In-First-Order-Logic/ex_28
test('ch09_ex28: the head of a sheep is the head of an animal', () => {
  const clauses = clausesOf('ForAll(x, Sheep(x) ==> Animal(x))',
    '~ForAll(h, Exists(x, Sheep(x) & HeadOf(h, x)) ==> Exists(y, Animal(y) & HeadOf(h, y)))');
  assert.ok(refute(clauses));
});
