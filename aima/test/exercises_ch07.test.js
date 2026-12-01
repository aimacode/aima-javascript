import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, Expr, expr, key, PropKB, ttEntails, ttTrue, plTrue, propSymbols, toCnf, eliminateImplications,
  moveNotInwards, conjuncts, disjuncts, associate, plResolution, plFcEntails, hornClausesKB, dpllSatisfiable,
  plResolve, dpll, findPureSymbol, findUnitClause, noBranchingHeuristic,
} from '../logic.js';
import { BayesNet, enumerationAsk } from '../probability.js';
import { CSP, backtrackingSearch } from '../csp.js';
import { OneCNFWumpusAgent, WumpusEnvironment, wumpusEntailedLiterals, pit as pitAt, wumpus as wumpusAt, breeze as breezeAt, stench as stenchAt } from '../logic.js';

const bools = (n) => Array.from({ length: 2 ** n }, (_, m) => Array.from({ length: n }, (_, k) => Boolean((m >> k) & 1)));
const kbOf = (...sentences) => { const kb = new PropKB(); sentences.forEach((s) => kb.tell(expr(s))); return kb; };
const unsat = (s) => dpllSatisfiable(s) === false;

// The literals of the single resolvent of two clauses (the empty set for the empty clause)
function resolvent(a, b) {
  const rs = plResolve(expr(a), expr(b));
  assert.equal(rs.length, 1);
  return rs[0] === false ? new Set() : new Set(disjuncts(rs[0]).map(String));
}

// The clauses of the CNF of s, each as a sorted list of literals, sorted
const clauseSet = (s) => conjuncts(toCnf(s)).map((c) => disjuncts(c).map(String).sort().join(' | ')).sort();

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
  // as in the community answer: alpha_2 holds in 16 worlds, alpha_3 in 8, the KB in one
  // (a pit in [3,1] only, the wumpus in [1,3])
  assert.equal(worlds.filter((m) => plTrue(expr('~P22'), m)).length, 16);
  assert.equal(worlds.filter((m) => plTrue(expr('W13'), m)).length, 8);
  assert.deepEqual(kbWorlds.map((m) => Object.keys(m).filter((k) => /^[PW]/.test(k) && m[k])), [['P31', 'W13']]);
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

// 7-Logical-Agents/ex_10
test('ch07_ex10: the 16 binary connectives, 10 of them depending on both arguments', () => {
  const rows = [[true, true], [true, false], [false, true], [false, false]];
  const tables = bools(4);
  assert.equal(tables.length, 16); // as in the community answer
  const dependsOn = (table, i) => rows.some((r, k) => table[k] !== table[rows.findIndex((q) => q.every((v, j) => (j === i ? v !== r[j] : v === r[j])))]);
  const degenerate = tables.filter((t) => !(dependsOn(t, 0) && dependsOn(t, 1)));
  assert.equal(degenerate.length, 6); // as in the community answer
  assert.equal(tables.length - degenerate.length, 10); // as in the community answer
  assert.ok(ttTrue('(A <== B) <=> (B ==> A)')); // as in the community answer
  assert.ok(ttTrue('(A & ~B) <=> ~(A ==> B)')); // as in the community answer
  assert.ok(ttTrue('(A ^ B) <=> ~(A <=> B)')); // as in the community answer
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
  // as in the community answer: the truth table of the distributivity of & over |, rows from TTT to FFF
  const rows = bools(3).map((r) => r.map((v) => !v).reverse());
  const column = (e) => rows.map(([A, B, C]) => plTrue(expr(e), { A, B, C }));
  assert.deepEqual(column('A & (B | C)'), [true, true, true, false, false, false, false, false]);
  assert.deepEqual(column('(A & B) | (A & C)'), column('A & (B | C)'));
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
  // as in the community answer: the number of rows in which each sentence is true
  assert.deepEqual(ss.map((x) => { const syms = propSymbols(expr(x)).map(String); return [models(x, syms).length, 2 ** syms.length]; }),
    [[2, 2], [3, 4], [3, 4], [4, 4], [8, 8], [4, 4], [3, 4]]);
});

// 7-Logical-Agents/ex_14
test('ch07_ex14: a CNF with one clause for each world in which the sentence is false', () => {
  // one clause C_m, true everywhere but in m, for each world m where the sentence is false
  const cnfFromFalseWorlds = (sentence) => {
    const syms = propSymbols(expr(sentence)).map(String).sort();
    return bools(syms.length).filter((vs) => !plTrue(expr(sentence), Object.fromEntries(syms.map((x, i) => [x, vs[i]]))))
      .map((vs) => syms.map((x, i) => (vs[i] ? `~${x}` : x)).join(' | '));
  };
  for (const text of ['(A <=> B) | C', 'A ==> (B & ~C)', '(A ^ B) ^ C', '(A & B) | (C & ~A)']) {
    const clauses = cnfFromFalseWorlds(text);
    assert.equal(clauses.length, 2 ** 3 - models(text, ['A', 'B', 'C']).length);
    assert.ok(ttTrue(`(${clauses.map((c) => `(${c})`).join(' & ')}) <=> (${text})`)); // as in the community answer
  }
  assert.equal(cnfFromFalseWorlds('A & ~A').length, 2); // all 2^n clauses, as in the community answer
  assert.deepEqual(cnfFromFalseWorlds('A | ~A'), []); // empty conjunction, as in the community answer
});

const S25 = ['A <=> (B | E)', 'E ==> D', '(C & F) ==> ~B', 'E ==> B', 'B ==> F', 'B ==> C'];
const S26 = ['A <=> (C | E)', 'E ==> D', '(B & F) ==> ~C', 'E ==> C', 'C ==> F', 'C ==> B'];

// 7-Logical-Agents/ex_15
test('ch07_ex15: resolution proves ~A & ~B from the clauses of exercise 7.25', () => {
  const kb = kbOf(...S25);
  assert.equal(plResolution(kb, '~A & ~B'), true);
  assert.equal(ttEntails(expr(S25.map((s) => `(${s})`).join(' & ')), expr('~A & ~B')), true);
  assert.equal(ttEntails(expr(S25.map((s) => `(${s})`).join(' & ')), expr('D')), false);
  // as in the community answer: the resolution steps
  assert.deepEqual(clauseSet(S25.map((s) => `(${s})`).join(' & ')),
    ['A | ~B', 'A | ~E', 'B | E | ~A', 'D | ~E', '~B | ~C | ~F', 'B | ~E', 'F | ~B', 'C | ~B'].map((c) => c.split(' | ').sort().join(' | ')).sort());
  assert.deepEqual(resolvent('~B | F', '~C | ~F | ~B'), new Set(['~B', '~C']));
  assert.deepEqual(resolvent('~B | ~C', '~B | C'), new Set(['~B']));
  assert.deepEqual(resolvent('~B', '~E | B'), new Set(['~E']));
  assert.deepEqual(resolvent('~A | B | E', '~B'), new Set(['~A', 'E']));
  assert.deepEqual(resolvent('~A | E', '~E'), new Set(['~A']));
  assert.deepEqual(resolvent('A | B', '~A'), new Set(['B']));
  assert.deepEqual(resolvent('B', '~B'), new Set());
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
  // seven are still satisfiable, and exactly one model is left, as in the community answer
  for (const set of pick(7, all8)) {
    assert.notEqual(dpllSatisfiable(set.map((c) => `(${c})`).join(' & ')), false);
    assert.equal(models(set.map((c) => `(${c})`).join(' & '), ['A', 'B', 'C']).length, 1);
  }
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
  // as in the community answer: the resolution chain
  assert.deepEqual(resolvent('A | B', '~A | C'), new Set(['B', 'C']));
  assert.deepEqual(resolvent('B | C', '~B | D'), new Set(['C', 'D']));
  assert.deepEqual(resolvent('C | D', '~C | G'), new Set(['D', 'G']));
  assert.deepEqual(resolvent('D | G', '~D | G'), new Set(['G']));
  assert.deepEqual(resolvent('G', '~G'), new Set());
  // and 2n^2 + 1 semantically distinct clauses of two literals on n symbols
  for (const n of [1, 2, 3]) {
    const names = Array.from({ length: n }, (_, i) => `X${i}`), literals = [...names, ...names.map((x) => `~${x}`)];
    const tables = new Set();
    for (const a of literals) for (const b of literals) {
      tables.add(bools(n).map((vs) => plTrue(expr(`${a} | ${b}`), Object.fromEntries(names.map((x, i) => [x, vs[i]])))).join());
    }
    assert.equal(tables.size, 2 * n * n + 1);
  }
});

// 7-Logical-Agents/ex_22
test('ch07_ex22: resolving on two complementary pairs, and a clause with itself', () => {
  // two complementary pairs: every resolvent is a tautology, as in the community answer
  const resolvents = plResolve(expr('P | Q | R'), expr('~P | ~Q | S'));
  assert.ok(resolvents.length === 2 && resolvents.every((r) => ttTrue(r)));
  // one complementary pair: a single resolvent
  assert.equal(plResolve(expr('P | R'), expr('~P | S')).length, 1);
  // a clause resolved with itself gives back the clause itself, as in the community answer
  for (const clause of ['P | ~P', 'P | ~P | Q', 'P | ~P | ~Q']) {
    const c = expr(clause);
    for (const r of plResolve(c, c)) {
      assert.deepEqual(new Set(disjuncts(r).map(String)), new Set(disjuncts(c).map(String)));
      assert.ok(ttTrue(r)); // never ~P | ~Q, and equivalent to True
    }
  }
  assert.deepEqual(plResolve(expr('~P | ~Q'), expr('~P | ~Q')), []);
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
  // as in the community answer: 8 terms, 4 of them consistent, the first one returned
  const terms = disjuncts(toDnf(s));
  assert.equal(terms.length, 8);
  assert.equal(terms.filter((t) => dnfSatisfiable(t) !== false).length, 4);
  assert.deepEqual(m, { A: false, B: true, C: true });
  const ms = models(s, ['A', 'B', 'C']);
  assert.ok(ms.length === 3 && ms.every(([A]) => !A));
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
test('ch07_ex25: the clausal form of S1-S6 and a DPLL model', () => {
  clausalForm(S25);
  // as in the community answer: 8 clauses, every model has A, B, E false, and DPLL finds
  // A = B = E = false, D = true
  const kb = S25.map((s) => `(${s})`).join(' & ');
  assert.equal(conjuncts(toCnf(kb)).length, 8);
  assert.ok(ttEntails(expr(kb), expr('~A & ~B & ~E')));
  const model = dpllSatisfiable(kb);
  assert.ok(['A', 'B', 'E'].every((x) => model[x] === false) && model.D === true);
});

// 7-Logical-Agents/ex_26
test('ch07_ex26: the clausal form of S1-S6, second version, and a DPLL model', () => {
  clausalForm(S26);
  // as in the community answer: the calls of DPLL, branching on the symbols in alphabetical order; the
  // procedure of logic.js, with a record of the model of each call
  const calls = [];
  const traced = (clauses, syms, model) => {
    calls.push(Object.keys(model).sort().map((k) => (model[k] ? '' : '~') + k).join(''));
    const unknown = [];
    for (const c of clauses) {
      const v = plTrue(c, model);
      if (v === false) return false;
      if (v === null) unknown.push(c);
    }
    if (!unknown.length) return model;
    let [P, value] = findPureSymbol(syms, unknown);
    if (!P) [P, value] = findUnitClause(clauses, model);
    const rest = syms.filter((x) => String(x) !== String(P));
    if (P) return traced(clauses, rest, { ...model, [String(P)]: value });
    [P, value] = noBranchingHeuristic(syms, unknown);
    return traced(clauses, syms.slice(1), { ...model, [String(P)]: value }) || traced(clauses, syms.slice(1), { ...model, [String(P)]: !value });
  };
  const sentence = expr(S26.map((x) => `(${x})`).join(' & '));
  const syms = propSymbols(sentence).sort((a, b) => String(a).localeCompare(String(b)));
  const model = traced(conjuncts(toCnf(sentence)), syms, {});
  assert.deepEqual(calls, ['', 'D', 'AD', 'ABD', 'ABCD', 'ABCD~F', 'AB~CD', 'AB~CDE', 'A~BD', 'A~BDF',
    'A~B~CDF', 'A~B~CDEF', '~AD', '~AD~E', '~A~CD~E']);
  assert.deepEqual(model, { D: true, A: false, E: false, C: false });
  assert.deepEqual(dpll(conjuncts(toCnf(sentence)), syms, {}), model);
});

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
  // C(n, k+1) + C(n, k-1) clauses: 4 for a corner showing 2, at most 112 for 8 neighbors,
  // as in the community answer
  assert.equal(exactly(2, ['X0', 'X1', 'X2']).length, 4);
  const names = Array.from({ length: 8 }, (_, i) => `X${i}`), counts = [...Array(9).keys()].map((k) => exactly(k, names).length);
  assert.equal(Math.max(...counts), 112);
  assert.equal(counts[4], 112);
  // a row of five squares: X1 and X3 were probed and both show 1
  const row = ['~X1', '~X3', ...exactly(1, ['X2']), ...exactly(1, ['X2', 'X4'])].join(' & ');
  assert.equal(dpllSatisfiable(`${row} & X4`), false); // X4 is safe
  assert.equal(dpllSatisfiable(`${row} & ~X2`), false); // X2 has a mine
  assert.ok(dpllSatisfiable(`${row} & X5`) !== false && dpllSatisfiable(`${row} & ~X5`) !== false);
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
  // as in the community answer: the five clauses of the axiom (plus a valid one), and the refutation
  assert.deepEqual(clauseSet('S1 <=> ((S0 & A0) | (~S0 & B0))'),
    ['~S0 | ~A0 | S1', 'S0 | ~B0 | S1', '~S1 | S0 | B0', '~S1 | ~S0 | A0', '~S1 | A0 | B0', '~S1 | S0 | ~S0']
      .map((c) => c.split(' | ').sort().join(' | ')).sort());
  assert.deepEqual(resolvent('S1', '~S1 | S0 | B0'), new Set(['S0', 'B0']));
  assert.deepEqual(resolvent('S0 | B0', '~S0'), new Set(['B0']));
  assert.deepEqual(resolvent('B0', '~A0 | ~B0'), new Set(['~A0']));
  assert.deepEqual(resolvent('~A0', 'A0'), new Set());
});

// 7-Logical-Agents/ex_31
test('ch07_ex31: the successor-state axiom of Locked', () => {
  // as in the community answer: Locked^1 <=> Lock^0 | (Locked^0 & ~Unlock^0)
  const axiom = '(Locked1 <=> (Lock0 | (Locked0 & ~Unlock0)))';
  assert.ok(ttEntails(expr(`${axiom} & Lock0 & ~Unlock0`), expr('Locked1')));
  assert.ok(ttEntails(expr(`${axiom} & Unlock0 & ~Lock0`), expr('~Locked1')));
  assert.ok(ttEntails(expr(`${axiom} & Locked0 & ~Lock0 & ~Unlock0`), expr('Locked1')));
  assert.ok(ttEntails(expr(`${axiom} & ~Locked0 & ~Lock0 & ~Unlock0`), expr('~Locked1')));
});

// 7-Logical-Agents/ex_32
test('ch07_ex32: after a breeze in [1,1] the agent should climb out', () => {
  // as in the community answer: after a breeze in [1,1], P(pit in [2,1]) = 0.2 / (1 - 0.8^2) = 5/9,
  // and moving there is worth at most 4/9 * 1000 - 5/9 * 1000, against -1 for climbing out
  const net = new BayesNet([['P12', '', 0.2], ['P21', '', 0.2],
    ['B11', 'P12 P21', new Map([[[true, true], 1], [[true, false], 1], [[false, true], 1], [[false, false], 0]])]]);
  const p = enumerationAsk('P21', { B11: true }, net).get(true);
  assert.ok(Math.abs(p - 5 / 9) < 1e-12);
  assert.ok((1 - p) * 1000 - p * 1000 < -1);
});

// 7-Logical-Agents/ex_34
test('ch07_ex34: the orientation axioms keep exactly one orientation true', () => {
  // as in the community answer: the orientation axioms keep exactly one orientation true
  const dirs = ['East', 'North', 'West', 'South']; // counterclockwise
  const axioms = dirs.map((d, i) => {
    const rightOf = dirs[(i + 1) % 4], leftOf = dirs[(i + 3) % 4]; // turning right from North gives East
    return `(Facing${d}1 <=> ((Facing${d}0 & ~TurnLeft0 & ~TurnRight0) | (Facing${rightOf}0 & TurnRight0) | (Facing${leftOf}0 & TurnLeft0)))`;
  });
  const exactlyOne = (t) => {
    const syms = dirs.map((d) => `Facing${d}${t}`), pairs = [];
    syms.forEach((a, i) => syms.slice(i + 1).forEach((b) => pairs.push(`~(${a} & ${b})`)));
    return `(${syms.join(' | ')}) & ${pairs.join(' & ')}`;
  };
  const kb = [...axioms, exactlyOne(0), '~(TurnLeft0 & TurnRight0)'].join(' & ');
  assert.ok(ttEntails(expr(kb), expr(exactlyOne(1))));
  assert.ok(ttEntails(expr(`${kb} & FacingNorth0 & TurnLeft0`), expr('FacingWest1')));
  assert.ok(ttEntails(expr(`${kb} & FacingNorth0 & TurnRight0`), expr('FacingEast1')));
  assert.ok(ttEntails(expr(`${kb} & FacingSouth0 & ~TurnLeft0 & ~TurnRight0`), expr('FacingSouth1')));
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
