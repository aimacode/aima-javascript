import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  conjuncts, disjuncts, dpllSatisfiable, expr, findPureSymbol, plTrue, propSymbols, toCnf, ttEntails, ttTrue,
} from '../logic.js';

const bools = (n) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, k) => Boolean((m >> (n - 1 - k)) & 1)));
const equivalent = (a, b) => ttTrue(expr(`(${a}) <=> (${b})`));
const SAT = (s) => dpllSatisfiable(expr(s)) !== false;

// 4e/7/PENG
test('ch4e7_ex2: each English sentence matches exactly one sentence of logic', () => {
  const logic = ['(C | B) & (~C | ~B)', 'C & ~D', '~A | ~(B & D)', 'D'];
  // A = alive, B = at (0, 1), C = at (0, 0), D = Wumpus at (0, 1), as in the authors' answer
  const english = {
    'Wumpus at (0, 1)': 'D',
    'at (0, 1) and Wumpus at (0, 1) implies not alive': '(B & D) ==> ~A',
    'at (0, 0) and no Wumpus at (0, 1)': 'C & ~D',
    'at (0, 0) or at (0, 1), not both': '(C | B) & ~(C & B)',
  };
  const matches = Object.values(english).map((s) => logic.filter((f) => equivalent(s, f)));
  assert.ok(matches.every((m) => m.length === 1));
  assert.deepEqual(matches.map((m) => m[0]).sort(), [...logic].sort());
});

// 4e/7/CNFZ
test('ch4e7_ex3: the valid conversion steps, and the CNF-ish procedure', () => {
  const steps = {
    '1a': '(P <=> Q) <=> ((P ==> Q) & (Q ==> P))',
    '1b': '(P <=> Q) <=> ((P ==> Q) | (Q ==> P))',
    '1c': '(P <=> Q) <=> (P & Q)',
    '2a': '(P ==> Q) <=> (P | ~Q)',
    '2b': '(P ==> Q) <=> (~P | Q)',
    '2c': '(P ==> Q) <=> (~P & Q)',
    '3a': '~(P | Q) <=> (~P & ~Q)',
    '3b': '~(P | Q) <=> (~P | ~Q)',
    '3c': '~(P & Q) <=> (~P | ~Q)',
    '4a': '(P | (Q & R)) <=> (P | Q | R)',
    '4b': '(P | (Q & R)) <=> ((P | Q) & (P | R))',
    '4c': '(P | (Q & R)) <=> ((P & Q) | (P & R))',
  };
  const valid = Object.keys(steps).filter((k) => ttTrue(steps[k])).sort();
  // as in the authors' answer
  assert.deepEqual(valid, ['1a', '2b', '3a', '3c', '4b']);
  // (b) the stages of Convert-to-CNF-ish, each equivalent to the previous one but the last
  const stages = [
    'A <=> (C | D)',
    '(A ==> (C | D)) & ((C | D) ==> A)',
    '(A | ~(C | D)) & ((C | D) | ~A)',
    '(A | (~C & ~D)) & ((C | D) | ~A)',
    '(A | ~C | ~D) & (C | D | ~A)',
  ];
  assert.deepEqual(stages.slice(1).map((t, i) => equivalent(stages[i], t)), [true, true, true, false]);
  // (c) the worlds where input and output differ, as in the authors' answer
  const differ = bools(3).map(([A, C, D]) => ({ A, C, D }))
    .filter((m) => plTrue(expr(stages[0]), m) !== plTrue(expr(stages[stages.length - 1]), m));
  assert.deepEqual(differ, [{ A: false, C: false, D: true }, { A: false, C: true, D: false }]);
  // the library's toCnf, unlike the -ish procedure, is equivalent to the input
  assert.ok(equivalent(stages[0], toCnf(stages[0])));
});

// 4e/7/UNCL
test('ch4e7_ex4: the eight clauses over A, B, C are unsatisfiable, any seven are not', () => {
  const clauses = [];
  for (const a of ['A', '~A']) for (const b of ['B', '~B']) for (const c of ['C', '~C']) clauses.push(`${a} | ${b} | ${c}`);
  const kb = expr(clauses.map((c) => `(${c})`).join(' & '));
  assert.equal(dpllSatisfiable(kb), false);
  assert.ok(ttEntails(kb, expr('A & ~A')));
  // without any one of the clauses the set is satisfiable
  for (const c of clauses) assert.ok(SAT(clauses.filter((d) => d !== c).map((d) => `(${d})`).join(' & ')));
});

// 4e/7/DCSP
test('ch4e7_ex5: the pure symbols of the clause set', () => {
  const clauses = conjuncts(expr('(C | D) & (C | ~A) & (~D | A) & (~B | A)'));
  const symbols = propSymbols(expr('A & B & C & D')).sort((a, b) => String(a).localeCompare(String(b)));
  const literals = new Set(clauses.flatMap((c) => disjuncts(c).map(String)));
  const pure = {};
  for (const s of symbols) if (literals.has(String(s)) !== literals.has(`~${s}`)) pure[s] = literals.has(String(s));
  assert.deepEqual(pure, { B: false, C: true }); // as in the authors' answer
  const [s, value] = findPureSymbol(symbols, clauses);
  assert.equal(pure[String(s)], value);
});

// 4e/7/LOGS
test('ch4e7_ex6: logical learning by entailment of the examples', () => {
  const H0 = expr('Y <=> (X1 | X2)');
  const E = [expr('(X1 & X2) ==> Y'), expr('(X1 & ~X2) ==> Y'), expr('(~X1 & ~X2) ==> ~Y')];
  const models = bools(3).map(([X1, X2, Y]) => ({ X1, X2, Y }));
  // (i) every labeled example is false in exactly one model
  assert.ok(E.every((e) => models.filter((m) => !plTrue(e, m)).length === 1));
  // (j) the truth table of the authors' answer, and H0 entails the examples
  const table = models.map((m) => [...E, H0].map((s) => plTrue(s, m)));
  const T = true, F = false;
  assert.deepEqual(table, [[T, T, T, T], [T, T, F, F], [T, T, T, F], [T, T, T, T],
    [T, F, T, F], [T, T, T, T], [F, T, T, F], [T, T, T, T]]);
  const examples = E[0].and(E[1]).and(E[2]);
  assert.ok(ttEntails(H0, examples));
  // (k) only (iii) implements G, as in the authors' answer: it is true exactly when H entails the
  // examples, here for H0 and for a hypothesis that misses E2
  let right = new Set([0, 1, 2, 3]);
  for (const H of [H0, expr('Y <=> X2'), expr('Y <=> ~X1')]) {
    const G = ttEntails(H, examples);
    const options = [SAT(H.and(examples)), SAT(H.and(examples.not())), !SAT(H.and(examples.not())), !SAT(H.and(examples))];
    right = new Set([...right].filter((i) => options[i] === G));
  }
  assert.deepEqual([...right], [2]);
  // (l) the authors' answer says only (iv); (i) gives the label as well, since H and the inputs of
  // U fix Y: checked on U4 (label true under H0) and on a negative example
  const Y = expr('Y');
  for (const [U, label] of [[expr('~X1 & X2'), true], [expr('~X1 & ~X2'), false]]) {
    const UY = expr(`(${U}) ==> Y`);
    assert.ok(ttEntails(H0.and(U), label ? Y : Y.not()));
    assert.deepEqual([SAT(H0.and(U).and(Y)), !SAT(H0.or(UY)), !SAT(H0.and(UY)), !SAT(H0.and(UY.not()))],
      [label, false, false, label]);
  }
});
