import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOILContainer, literal } from '../learning.js';
import { expr, folToCnf, folResolution, folResolvents, conjuncts, unify } from '../logic.js';

// 19-Knowledge-In-Learning/ex_1
test('ch19_ex1: from the nationality-language determination, Fernando speaks Portuguese', () => {
  const kb = ['ForAll(x, ForAll(y, ForAll(n, ForAll(l, (Nationality(x, n) & Nationality(y, n) & Language(x, l)) ==> Language(y, l)))))',
    'Nationality(Fernando, Brazil)', 'Nationality(Jose, Brazil)', 'Language(Jose, Portuguese)']
    .flatMap((s) => conjuncts(folToCnf(s)));
  assert.ok(folResolution(kb, expr('Language(Fernando, Portuguese)')));
  assert.ok(!folResolution(kb, expr('Language(Fernando, Spanish)'), false, 60));
});

// Is some resolvent of c1 and c2 equal to c up to the renaming of variables?
const resolvesTo = (c1, c2, c) => folResolvents(expr(c1), expr(c2)).some((r) => {
  const theta = unify(r, expr(c), {});
  return theta !== null && Object.values(theta).every((v) => /^[a-z]/.test(String(v)));
});

// 19-Knowledge-In-Learning/ex_5
test('ch19_ex5: the given resolvent is obtained from the chosen C1 and C2', () => {
  // (2) C = P(A, B) from C1 = P(A, B) | R and C2 = ~R
  assert.ok(resolvesTo('P(A, B) | R(z)', '~R(w)', 'P(A, B)'));
  assert.ok(resolvesTo('Q(A, B)', '~Q(x, y) | P(x, y)', 'P(A, B)'));
  // (3) C = P(x, y) ==> P(x, f(y)) from C1 = P(x, y) ==> Q(x, f(y)) and C2 = Q(u, v) ==> P(u, v)
  assert.ok(resolvesTo('~P(x, y) | Q(x, F(y))', '~Q(u, v) | P(u, v)', '~P(x, y) | P(x, F(y))'));
});

// 19-Knowledge-In-Learning/ex_7
test('ch19_ex7: a binary predicate and five bound variables give 35 candidate literals', () => {
  const kb = new FOILContainer(['P(A, B)']);
  const clause = [literal('Target(a, b, c, d, e)'), []];
  const generated = [...kb.newLiterals(clause)];
  // argument pairs over the 5 old variables and 1 new one, at least one of them old
  const n = 5, count = (n + 1) ** 2 - 1;
  assert.equal(generated.length, count);
  assert.equal(count, 35);
  assert.ok(generated.every((l) => l.args.some((a) => 'abcde'.includes(a))));
});

// 19-Knowledge-In-Learning/ex_8
test('ch19_ex8: FOIL learns Ancestor covering every positive and no negative example', () => {
  const parents = [['George', 'Elizabeth'], ['Elizabeth', 'Charles'], ['Elizabeth', 'Anne'], ['Charles', 'William'], ['Anne', 'Peter']];
  const people = [...new Set(parents.flat())];
  const kb = new FOILContainer(parents.map(([p, c]) => `Parent(${p}, ${c})`));
  const ancestor = (x, y) => parents.some(([p, c]) => p === x && (c === y || ancestor(c, y)));
  const pos = [], neg = [];
  for (const x of people) for (const y of people) if (x !== y) (ancestor(x, y) ? pos : neg).push({ x, y });
  const clauses = kb.foil([pos, neg], 'Ancestor(x, y)');
  // a clause covers an example when its body can be satisfied extending it
  const covers = (e) => clauses.some(([, body]) => body.reduce((exs, l) => exs.flatMap((s) => [...kb.extendExample(s, l)]), [e]).length > 0);
  assert.ok(pos.every(covers));
  assert.ok(!neg.some(covers));
});
