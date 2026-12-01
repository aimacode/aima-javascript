import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, Expr, expr, key, PropKB, ttEntails, ttTrue, plTrue, propSymbols, toCnf, eliminateImplications,
  moveNotInwards, conjuncts, disjuncts, associate, plResolution, plFcEntails, hornClausesKB, dpllSatisfiable,
} from '../logic.js';
import { CSP, backtrackingSearch } from '../csp.js';
import { OneCNFWumpusAgent, WumpusEnvironment, wumpusEntailedLiterals, pit as pitAt, wumpus as wumpusAt, breeze as breezeAt, stench as stenchAt } from '../logic.js';

const bools = (n) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, k) => Boolean((m >> k) & 1)));
const kbOf = (...sentences) => { const kb = new PropKB(); sentences.forEach((s) => kb.tell(expr(s))); return kb; };
const unsat = (s) => dpllSatisfiable(s) === false;

// The models of s over the symbols syms, by enumeration
const models = (s, syms) => bools(syms.length).filter((vs) => plTrue(expr(s), Object.fromEntries(syms.map((x, i) => [x, vs[i]]))));

// A random sentence over the symbols, of the given depth
function randomSentence(rng, syms, depth) {
  if (depth === 0 || rng() < 0.2) return syms[Math.floor(rng() * syms.length)];
  const op = ['~', '&', '|', '==>', '<=>'][Math.floor(rng() * 5)];
  if (op === '~') return `~(${randomSentence(rng, syms, depth - 1)})`;
  return `(${randomSentence(rng, syms, depth - 1)}) ${op} (${randomSentence(rng, syms, depth - 1)})`;
}

// 7-Logical-Agents/ex_1
test('ch07_ex1: the 32 worlds of [1,3], [2,2], [3,1]: KB entails no pit in [2,2] and a wumpus in [1,3]', () => {
  const kb = '~B12 & B21 & S12 & ~S21 & (B12 <=> (P13 | P22)) & (B21 <=> (P22 | P31)) & (S12 <=> (W13 | W22))'
    + ' & (S21 <=> (W22 | W31)) & ~(W13 & W22) & ~(W13 & W31) & ~(W22 & W31)';
  const percepts = { B12: false, B21: true, S12: true, S21: false };
  // pits anywhere, at most one wumpus: 8 x 4 = 32 worlds
  const worlds = [];
  for (const [p13, p22, p31] of bools(3)) {
    for (const w of [null, 'W13', 'W22', 'W31']) {
      worlds.push({ ...percepts, P13: p13, P22: p22, P31: p31, W13: w === 'W13', W22: w === 'W22', W31: w === 'W31' });
    }
  }
  assert.equal(worlds.length, 32);
  const kbWorlds = worlds.filter((m) => plTrue(expr(kb), m));
  assert.ok(kbWorlds.length > 0);
  for (const alpha of ['~P22', 'W13']) {
    assert.ok(kbWorlds.every((m) => plTrue(expr(alpha), m)));
    assert.equal(ttEntails(expr(kb), expr(alpha)), true);
    assert.equal(plResolution(kbOf(kb), alpha), true);
  }
  assert.equal(ttEntails(expr(kb), expr('P31')), true);
  assert.equal(ttEntails(expr(kb), expr('W22')), false);
});

// 7-Logical-Agents/ex_2
test('ch07_ex2: the unicorn is horned and magical, and not provably mythical', () => {
  const kb = '(Mythical ==> Immortal) & (~Mythical ==> (~Immortal & Mammal)) & ((Immortal | Mammal) ==> Horned)'
    + ' & (Horned ==> Magical)';
  for (const [q, expected] of [['Mythical', false], ['Magical', true], ['Horned', true], ['~Mythical', false]]) {
    assert.equal(ttEntails(expr(kb), expr(q)), expected);
    assert.equal(plResolution(kbOf(kb), q), expected);
  }
});

// 7-Logical-Agents/ex_3
test('ch07_ex3: plTrue on partial models decides only when every completion agrees', () => {
  const rng = mulberry32(7), syms = ['A', 'B', 'C'];
  for (let i = 0; i < 100; i++) {
    const s = expr(randomSentence(rng, syms, 3));
    const partial = {};
    for (const x of syms) if (rng() < 0.5) partial[x] = rng() < 0.5;
    const free = syms.filter((x) => !(x in partial));
    const values = bools(free.length).map((vs) => plTrue(s, { ...partial, ...Object.fromEntries(free.map((x, j) => [x, vs[j]])) }));
    const v = plTrue(s, partial);
    if (v !== null) assert.ok(values.every((w) => w === v));
  }
  // sentences true in every completion that plTrue does not detect
  for (const s of ['P | ~P', '(P ==> Q) | (Q ==> P)', '~(P & ~P)']) {
    assert.equal(plTrue(expr(s), {}), null);
    assert.ok(ttTrue(s));
  }
  // and three that it decides on a partial model
  assert.equal(plTrue(expr('P | Q'), { P: true }), true);
  assert.equal(plTrue(expr('P & Q'), { Q: false }), false);
  assert.equal(plTrue(expr('P ==> Q'), { P: false }), true);
});

// The verdict of a claim with the tools named in the exercise
const entails = (a, b) => {
  const tt = ttEntails(expr(a), expr(b));
  assert.equal(plResolution(kbOf(a), b), tt);
  assert.equal(unsat(`(${a}) & ~(${b})`), tt);
  return tt;
};
const equivalent = (a, b) => { const v = ttTrue(`(${a}) <=> (${b})`); assert.equal(v, entails(a, b) && entails(b, a)); return v; };
const satisfiable = (s) => { const v = !unsat(s); assert.equal(v, !ttEntails(expr(s), expr('False'))); return v; };
const sameCount = (a, b) => models(a, ['A', 'B', 'C']).length === models(b, ['A', 'B', 'C']).length;

// 7-Logical-Agents/ex_4
test('ch07_ex4: the twelve claims on entailment, equivalence and satisfiability', () => {
  const verdicts = [
    entails('False', 'True'), entails('True', 'False'), entails('A & B', 'A <=> B'), entails('A <=> B', 'A | B'),
    entails('A <=> B', '~A | B'), entails('(A & B) ==> C', '(A ==> C) | (B ==> C)'),
    equivalent('C | (~A & ~B)', '(A ==> C) & (B ==> C)'), entails('(A | B) & (~C | ~D | E)', 'A | B'),
    entails('(A | B) & (~C | ~D | E)', '(A | B) & (~D | E)'), satisfiable('(A | B) & ~(A ==> B)'),
    satisfiable('(A <=> B) & (~A | B)'), sameCount('(A <=> B) <=> C', 'A <=> B'),
  ];
  assert.deepEqual(verdicts, [true, false, true, false, true, true, true, true, false, true, true, true]);
});

// 7-Logical-Agents/ex_5
test('ch07_ex5: the twelve claims, second version', () => {
  const verdicts = [
    entails('False', 'True'), entails('True', 'False'), entails('A & B', 'A <=> B'), entails('A <=> B', 'A | B'),
    entails('A <=> B', '~A | B'), entails('(A | B) & (~C | ~D | E)', '(A | B | C) & ((B & C & D) ==> E)'),
    entails('(A | B) & (~C | ~D | E)', '(A | B) & (~D | E)'), satisfiable('(A | B) & ~(A ==> B)'),
    entails('(A & B) ==> C', '(A ==> C) | (B ==> C)'), equivalent('C | (~A & ~B)', '(A ==> C) & (B ==> C)'),
    satisfiable('(A <=> B) & (~A | B)'), sameCount('(A <=> B) <=> C', 'A <=> B'),
  ];
  assert.deepEqual(verdicts, [true, false, true, false, true, true, false, true, true, true, true, true]);
});

// 7-Logical-Agents/ex_6
test('ch07_ex6: entailment, validity of the implication and unsatisfiability agree', () => {
  const rng = mulberry32(6), syms = ['A', 'B', 'C'];
  for (let i = 0; i < 60; i++) {
    const a = randomSentence(rng, syms, 2), b = randomSentence(rng, syms, 2);
    const e = ttEntails(expr(a), expr(b));
    assert.equal(ttTrue(`(${a}) ==> (${b})`), e);
    assert.equal(unsat(`(${a}) & ~(${b})`), e);
    assert.equal(ttEntails(expr('True'), expr(a)), ttTrue(a));
    assert.equal(ttEntails(expr('False'), expr(a)), true);
    assert.equal(ttTrue(`(${a}) <=> (${b})`), e && ttEntails(expr(b), expr(a)));
  }
});

// Random triples of sentences over A, B, C
function* triples(seed, n) {
  const rng = mulberry32(seed), syms = ['A', 'B', 'C'];
  for (let i = 0; i < n; i++) yield [0, 1, 2].map(() => randomSentence(rng, syms, 2));
}
const ent = (a, b) => ttEntails(expr(a), expr(b));

// 7-Logical-Agents/ex_7
test('ch07_ex7: (1) holds on random sentences, (2) and (3) have counterexamples', () => {
  for (const [a, b, g] of triples(71, 80)) if (ent(a, g) || ent(b, g)) assert.ok(ent(`(${a}) & (${b})`, g));
  assert.ok(ent('A & B', 'A & B') && !ent('A', 'A & B') && !ent('B', 'A & B'));
  assert.ok(ent('A | B', 'A | B') && !ent('A | B', 'A') && !ent('A | B', 'B'));
});

// 7-Logical-Agents/ex_8
test('ch07_ex8: (1) and (2) hold on random sentences, (3) has a counterexample', () => {
  for (const [a, b, g] of triples(81, 80)) {
    if (ent(a, g) || ent(b, g)) assert.ok(ent(`(${a}) & (${b})`, g));
    if (ent(a, `(${b}) & (${g})`)) assert.ok(ent(a, b) && ent(a, g));
  }
  assert.ok(ent('A | B', 'A | B') && !ent('A | B', 'A') && !ent('A | B', 'B'));
});

// The number of models of s over syms by DPLL with blocking clauses
function dpllCount(s, syms) {
  let count = 0, sentence = expr(s);
  for (;;) {
    const m = dpllSatisfiable(sentence);
    if (m === false) return count;
    const assigned = Object.keys(m).filter((k) => syms.includes(k));
    count += 2 ** (syms.length - assigned.length);
    const block = assigned.map((k) => (m[k] ? `~${k}` : k)).join(' | ');
    sentence = new Expr('&', sentence, expr(block));
  }
}

// 7-Logical-Agents/ex_9
test('ch07_ex9: model counts over A, B, C, D', () => {
  const syms = ['A', 'B', 'C', 'D'];
  const sentences = ['B | C', '~A | ~B | ~C | ~D', '(A ==> B) & A & ~B & C & D'];
  const counts = sentences.map((s) => models(s, syms).length);
  assert.deepEqual(counts, [12, 15, 0]);
  assert.deepEqual(sentences.map((s) => dpllCount(s, syms)), counts);
});

// 7-Logical-Agents/ex_11
test('ch07_ex11: the standard logical equivalences are valid', () => {
  const table = [
    ['A & B', 'B & A'], ['A | B', 'B | A'], ['(A & B) & C', 'A & (B & C)'], ['(A | B) | C', 'A | (B | C)'],
    ['~~A', 'A'], ['A ==> B', '~B ==> ~A'], ['A ==> B', '~A | B'], ['A <=> B', '(A ==> B) & (B ==> A)'],
    ['~(A & B)', '~A | ~B'], ['~(A | B)', '~A & ~B'], ['A & (B | C)', '(A & B) | (A & C)'], ['A | (B & C)', '(A | B) & (A | C)'],
  ];
  for (const [l, r] of table) assert.ok(ttTrue(`(${l}) <=> (${r})`), `${l} == ${r}`);
  assert.ok(!ttTrue('(A ==> B) <=> (B ==> A)'));
});

// Valid, unsatisfiable or neither, by ttTrue and DPLL
function classify(s) {
  const valid = ttTrue(s), sat = !unsat(s);
  assert.ok(!valid || sat);
  assert.equal(valid, unsat(`~(${s})`));
  return valid ? 'valid' : sat ? 'neither' : 'unsatisfiable';
}

// 7-Logical-Agents/ex_12
test('ch07_ex12: valid, unsatisfiable or neither', () => {
  const ss = ['Smoke ==> Smoke', 'Smoke ==> Fire', '(Smoke ==> Fire) ==> (~Smoke ==> ~Fire)', 'Smoke | Fire | ~Fire',
    '((Smoke & Heat) ==> Fire) <=> ((Smoke ==> Fire) | (Heat ==> Fire))', '(Smoke ==> Fire) ==> ((Smoke & Heat) ==> Fire)',
    'Big | Dumb | (Big ==> Dumb)'];
  assert.deepEqual(ss.map(classify), ['valid', 'neither', 'neither', 'valid', 'valid', 'valid', 'valid']);
});

// 7-Logical-Agents/ex_13
test('ch07_ex13: valid, unsatisfiable or neither, second version', () => {
  const ss = ['Smoke ==> Smoke', 'Smoke ==> Fire', '(Smoke ==> Fire) ==> (~Smoke ==> ~Fire)', 'Smoke | Fire | ~Fire',
    '((Smoke & Heat) ==> Fire) <=> ((Smoke ==> Fire) | (Heat ==> Fire))', 'Big | Dumb | (Big ==> Dumb)', '(Big & Dumb) | ~Dumb'];
  assert.deepEqual(ss.map(classify), ['valid', 'neither', 'neither', 'valid', 'valid', 'valid', 'neither']);
  assert.equal(classify('Smoke & ~Smoke'), 'unsatisfiable');
});

const S25 = ['A <=> (B | E)', 'E ==> D', '(C & F) ==> ~B', 'E ==> B', 'B ==> F', 'B ==> C'];
const S26 = ['A <=> (C | E)', 'E ==> D', '(B & F) ==> ~C', 'E ==> C', 'C ==> F', 'C ==> B'];

// 7-Logical-Agents/ex_15
test('ch07_ex15: resolution proves ~A & ~B from the clauses of exercise 7.25', () => {
  const kb = kbOf(...S25);
  assert.equal(plResolution(kb, '~A & ~B'), true);
  assert.equal(ttEntails(expr(S25.map((s) => `(${s})`).join(' & ')), expr('~A & ~B')), true);
  assert.equal(ttEntails(expr(S25.map((s) => `(${s})`).join(' & ')), expr('D')), false);
});

// 7-Logical-Agents/ex_16
test('ch07_ex16: a clause equals its implicative (Kowalski) form', () => {
  assert.ok(ttTrue('(~P1 | ~P2 | ~P3 | Q) <=> ((P1 & P2 & P3) ==> Q)'));
  assert.ok(ttTrue('(~P1 | ~P2 | Q1 | Q2) <=> ((P1 & P2) ==> (Q1 | Q2))'));
  assert.ok(ttTrue('(Q1 | Q2) <=> (True ==> (Q1 | Q2))'));
  assert.ok(ttTrue('(~P1 | ~P2) <=> ((P1 & P2) ==> False)'));
});

// 7-Logical-Agents/ex_17
test('ch07_ex17: only R ==> (E <=> C) says what the pundits say', () => {
  const reference = 'R ==> (E <=> C)';
  const candidates = ['(R & E) <=> C', 'R ==> (E <=> C)', 'R ==> ((C ==> E) | ~E)'];
  assert.deepEqual(candidates.map((c) => ttTrue(`(${c}) <=> (${reference})`)), [false, true, false]);
  assert.ok(ttTrue(candidates[2]));
});

// Every solution of a CSP, by backtracking that goes on after each solution (false before true)
function allSolutions(csp) {
  const out = [], assignment = {};
  const rec = (i) => {
    if (i === csp.variables.length) { out.push({ ...assignment }); return; }
    const v = csp.variables[i];
    for (const val of csp.domains[v]) {
      if (csp.nconflicts(v, val, assignment) === 0) { assignment[v] = val; rec(i + 1); delete assignment[v]; }
    }
  };
  rec(0);
  return out;
}

function implicationChain(n) {
  const xs = Array.from({ length: n }, (_, i) => `X${i + 1}`);
  const sentence = xs.slice(1).map((x, i) => `(~${xs[i]} | ${x})`).join(' & ');
  const neighbors = Object.fromEntries(xs.map((x, i) => [x, [xs[i - 1], xs[i + 1]].filter(Boolean)]));
  const csp = new CSP(xs, Object.fromEntries(xs.map((x) => [x, [false, true]])), neighbors, (A, a, B, b) => {
    const [i, j] = [Number(A.slice(1)), Number(B.slice(1))];
    return i < j ? !a || b : !b || a;
  });
  const sols = models(sentence, xs);
  assert.equal(sols.length, n + 1);
  const found = allSolutions(csp).map((s) => xs.map((x) => s[x]));
  assert.deepEqual(found.map(String).sort(), sols.map(String).sort());
  const one = backtrackingSearch(csp);
  assert.ok(sols.some((s) => xs.every((x, i) => s[i] === one[x])));
}

// 7-Logical-Agents/ex_18
test('ch07_ex18: the implication chain for n = 5 has n + 1 solutions', () => implicationChain(5));

// 7-Logical-Agents/ex_19
test('ch07_ex19: the implication chain for n = 4 has n + 1 solutions', () => implicationChain(4));

const clause3 = (vars, signs) => vars.map((v, i) => (signs[i] ? v : `~${v}`)).join(' | ');

// 7-Logical-Agents/ex_20
test('ch07_ex20: five 3-literal clauses are always satisfiable, all eight sign patterns are not', () => {
  const all8 = bools(3).map((s) => clause3(['A', 'B', 'C'], s));
  const pick = (k, from) => (k === 0 ? [[]] : from.flatMap((c, i) => pick(k - 1, from.slice(i + 1)).map((r) => [c, ...r])));
  for (const set of pick(5, all8)) assert.notEqual(dpllSatisfiable(set.map((c) => `(${c})`).join(' & ')), false);
  assert.equal(dpllSatisfiable(all8.map((c) => `(${c})`).join(' & ')), false);
  // seven are still satisfiable
  for (const set of pick(7, all8)) assert.notEqual(dpllSatisfiable(set.map((c) => `(${c})`).join(' & ')), false);
  const rng = mulberry32(20), syms = ['A', 'B', 'C', 'D', 'E'];
  for (let i = 0; i < 100; i++) {
    const clauses = Array.from({ length: 5 }, () => {
      const vars = [...syms].sort(() => rng() - 0.5).slice(0, 3);
      return clause3(vars, vars.map(() => rng() < 0.5));
    });
    assert.notEqual(dpllSatisfiable(clauses.map((c) => `(${c})`).join(' & ')), false);
  }
});

// 7-Logical-Agents/ex_21
test('ch07_ex21: resolution on the 2-CNF sentence derives G', () => {
  const s = '(A | B) & (~A | C) & (~B | D) & (~C | G) & (~D | G)';
  assert.equal(plResolution(kbOf(s), 'G'), true);
  assert.equal(ttEntails(expr(s), expr('G')), true);
  assert.equal(plResolution(kbOf(s), 'C'), false);
});

// 7-Logical-Agents/ex_23
test('ch07_ex23: the Food, Drinks, Party sentence is valid', () => {
  const lhs = '(Food ==> Party) | (Drinks ==> Party)', rhs = '(Food & Drinks) ==> Party', s = `(${lhs}) ==> (${rhs})`;
  assert.ok(ttTrue(s));
  assert.notEqual(dpllSatisfiable(s), false);
  assert.equal(dpllSatisfiable(`~(${s})`), false);
  for (const side of [lhs, rhs]) assert.ok(ttTrue(new Expr('<=>', expr(side), toCnf(side))));
  assert.ok(ttTrue(`(${lhs}) <=> (${rhs})`));
  assert.equal(plResolution(new PropKB(), s), true);
});

// Disjunctive normal form: implications out, negations in, & distributed over |
function toDnf(s) {
  const dist = (x) => {
    if (!(x instanceof Expr)) return x;
    if (x.op === '|') return associate('|', x.args.map(dist));
    if (x.op !== '&') return x;
    const parts = x.args.map(dist).map((a) => disjuncts(a));
    let terms = [[]];
    for (const ds of parts) terms = terms.flatMap((t) => ds.map((d) => [...t, d]));
    return associate('|', terms.map((t) => associate('&', t)));
  };
  return dist(moveNotInwards(eliminateImplications(expr(s))));
}

// A model of a DNF sentence: the first disjunct without complementary literals
function dnfSatisfiable(dnf) {
  for (const term of disjuncts(dnf)) {
    const model = {};
    let ok = true;
    for (const lit of conjuncts(term)) {
      const neg = lit instanceof Expr && lit.op === '~', name = key(neg ? lit.args[0] : lit);
      if (name in model && model[name] === neg) { ok = false; break; }
      model[name] = !neg;
    }
    if (ok) return model;
  }
  return false;
}

// 7-Logical-Agents/ex_24
test('ch07_ex24: DNF conversion and satisfiability of A ==> B, B ==> C, C ==> ~A', () => {
  const rng = mulberry32(24);
  for (let i = 0; i < 40; i++) {
    const s = randomSentence(rng, ['A', 'B', 'C'], 3), dnf = toDnf(s);
    assert.ok(ttTrue(new Expr('<=>', expr(s), dnf)));
    assert.equal(dnfSatisfiable(dnf) !== false, dpllSatisfiable(s) !== false);
  }
  const s = '(A ==> B) & (B ==> C) & (C ==> ~A)', m = dnfSatisfiable(toDnf(s));
  assert.notEqual(m, false);
  assert.equal(m.A, false);
  assert.notEqual(dpllSatisfiable(s), false);
});

function clausalForm(ss) {
  const conj = ss.map((s) => `(${s})`).join(' & ');
  assert.ok(ttTrue(new Expr('<=>', expr(conj), toCnf(conj))));
  const m = dpllSatisfiable(conj);
  assert.notEqual(m, false);
  const full = Object.fromEntries(propSymbols(expr(conj)).map((p) => [key(p), m[key(p)] ?? false]));
  for (const s of ss) assert.equal(plTrue(expr(s), full), true, s);
}

// 7-Logical-Agents/ex_25
test('ch07_ex25: the clausal form of S1-S6 and a DPLL model', () => clausalForm(S25));

// 7-Logical-Agents/ex_26
test('ch07_ex26: the clausal form of S1-S6, second version, and a DPLL model', () => clausalForm(S26));

// 7-Logical-Agents/ex_27
test('ch07_ex27: random 4-CNF is satisfiable at least as often as 3-CNF with the same n and m', () => {
  const rng = mulberry32(27), n = 6, m = 30, syms = Array.from({ length: n }, (_, i) => `X${i}`);
  const randomCnf = (k) => Array.from({ length: m }, () => {
    const vars = [...syms].sort(() => rng() - 0.5).slice(0, k);
    return `(${clause3(vars, vars.map(() => rng() < 0.5))})`;
  }).join(' & ');
  const fraction = (k) => Array.from({ length: 30 }, () => dpllSatisfiable(randomCnf(k)) !== false).filter(Boolean).length / 30;
  const f3 = fraction(3), f4 = fraction(4);
  assert.ok(f4 >= f3, `${f4} < ${f3}`);
  assert.ok(f4 > 0.5);
});

// The CNF clauses asserting that exactly k of the symbols are true
function exactly(k, xs) {
  const subsets = (r, from) => (r === 0 ? [[]] : from.flatMap((c, i) => subsets(r - 1, from.slice(i + 1)).map((s) => [c, ...s])));
  const atLeast = subsets(xs.length - k + 1, xs).map((s) => `(${s.join(' | ')})`);
  const atMost = subsets(k + 1, xs).map((s) => `(${s.map((x) => `~${x}`).join(' | ')})`);
  return [...atLeast, ...atMost].filter((c) => c !== '()');
}

// 7-Logical-Agents/ex_28
test('ch07_ex28: the k-of-n encoding has C(n, k) models and DPLL proves a minesweeper square safe', () => {
  const binom = (n, k) => (k === 0 ? 1 : (binom(n - 1, k - 1) * n) / k);
  for (const [k, n] of [[1, 3], [2, 4], [2, 5], [3, 5]]) {
    const xs = Array.from({ length: n }, (_, i) => `X${i}`);
    const clauses = exactly(k, xs);
    assert.ok(clauses.length > 0);
    assert.equal(models(clauses.join(' & '), xs).length, binom(n, k));
  }
  // a 2x3 board: [1,1] and [1,2] probed, each shows 1
  const kb = ['~X11', '~X12', ...exactly(1, ['X21', 'X22']), ...exactly(1, ['X13', 'X21', 'X22', 'X23'])].join(' & ');
  assert.equal(dpllSatisfiable(`${kb} & X13`), false);
  assert.equal(dpllSatisfiable(`${kb} & X23`), false);
  assert.notEqual(dpllSatisfiable(`${kb} & X21`), false);
  assert.notEqual(dpllSatisfiable(`${kb} & ~X21`), false);
});

// 7-Logical-Agents/ex_30
test('ch07_ex30: forward chaining and DPLL both prove Q from the Horn KB', () => {
  const kb = hornClausesKB();
  assert.equal(plFcEntails(kb, expr('Q')), true);
  assert.equal(dpllSatisfiable(new Expr('&', ...kb.clauses, expr('~Q'))), false);
  assert.notEqual(dpllSatisfiable(new Expr('&', ...kb.clauses)), false);
});

// 7-Logical-Agents/ex_33
test('ch07_ex33: the successor-state axiom proves that a keeps the agent in ~S', () => {
  const kb = kbOf('S1 <=> ((S0 & A0) | (~S0 & B0))', '(A0 | B0) & ~(A0 & B0)', '~S0', 'A0');
  assert.equal(plResolution(kb, '~S1'), true);
  assert.equal(ttEntails(new Expr('&', ...kb.clauses), expr('~S1')), true);
  const flip = kbOf('S1 <=> ((S0 & A0) | (~S0 & B0))', '(A0 | B0) & ~(A0 & B0)', '~S0', 'B0');
  assert.equal(plResolution(flip, 'S1'), true);
});

// What the whole history of percepts of the agent entails: the literals of every perceived square
function fullKb(agent) {
  const literals = {};
  for (const [square, [b, s]] of agent.observations) {
    const sq = square.split(',').map(Number);
    Object.assign(literals, { [String(breezeAt(...sq))]: b, [String(stenchAt(...sq))]: s, [String(pitAt(...sq))]: false,
      [String(wumpusAt(...sq))]: false });
  }
  return wumpusEntailedLiterals(4, literals);
}

const pwOnly = (belief) => Object.fromEntries(Object.entries(belief).filter(([k]) => k.startsWith('P(') || k.startsWith('W(')));

// 7-Logical-Agents/ex_35
test('ch07_ex35: a 1-CNF belief state is sound, and complete with the B and S symbols', () => {
  // the world of Figure 7.2: [2,1] is breezy, [1,2] is not, so only the full KB knows P(3,1)
  const beliefs = {};
  for (const extra of [false, true]) {
    const agent = new OneCNFWumpusAgent(4, extra);
    const env = new WumpusEnvironment({ size: 4, pits: [[3, 1], [3, 3], [4, 4]], wumpus: [1, 3], gold: [2, 3] });
    while ([...agent.observations.keys()].sort().join(' ') !== '1,1 1,2 2,1') env.executeAction(agent.program(env.percept()));
    beliefs[extra] = agent.belief;
    assert.equal(fullKb(agent)[String(pitAt(3, 1))], true);
    assert.equal(fullKb(agent)[String(wumpusAt(1, 3))], true);
  }
  assert.ok(!(String(pitAt(3, 1)) in beliefs[false]));
  assert.equal(beliefs[false][String(wumpusAt(1, 3))], true);
  assert.equal(beliefs[true][String(pitAt(3, 1))], true);
  // on seeded worlds the 1-CNF belief state is sound, and with B and S it is complete
  const unsafeEntries = { false: 0, true: 0 };
  for (let seed = 0; seed < 40; seed++) {
    for (const extra of [false, true]) {
      const agent = new OneCNFWumpusAgent(4, extra), env = new WumpusEnvironment({ size: 4, rng: mulberry32(seed) });
      for (let step = 0; step < 200 && !env.isDone(); step++) {
        const known = fullKb(agent), before = `${env.agent.location}`;
        env.executeAction(agent.program(env.percept()));
        const square = env.agent.location;
        if (`${square}` !== before && (known[String(pitAt(...square))] || known[String(wumpusAt(...square))])) unsafeEntries[extra] += 1;
        if (env.isDone()) break;
        const full = pwOnly(fullKb(agent)), belief = pwOnly(agent.belief);
        for (const [k, v] of Object.entries(belief)) assert.equal(full[k], v, k);
        if (extra) assert.deepEqual(belief, full);
      }
    }
  }
  // only the agent without the extra symbols walks into squares the full KB proves unsafe
  assert.equal(unsafeEntries.true, 0);
  assert.ok(unsafeEntries.false > 0);
});
