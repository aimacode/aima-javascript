import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expr, subst, FolKB, folFcAsk, folBcAsk } from '../logic.js';

// The values of the variable v in the answers to query, as a sorted list without repetitions
function answers(gen, query, v) {
  const q = expr(query), out = new Set();
  for (const theta of gen) {
    let t = theta[v];
    for (let i = 0; i < 10 && t !== undefined; i++) t = subst(theta, t);
    out.add(String(t));
  }
  return [...out].sort();
}

const family = () => new FolKB([
  ...[['George', 'Elizabeth'], ['George', 'Margaret'], ['Mum', 'Elizabeth'], ['Mum', 'Margaret'],
    ['Elizabeth', 'Charles'], ['Elizabeth', 'Anne'], ['Elizabeth', 'Andrew'], ['Elizabeth', 'Edward'],
    ['Philip', 'Charles'], ['Philip', 'Anne'], ['Philip', 'Andrew'], ['Philip', 'Edward'],
    ['Spencer', 'Diana'], ['Kydd', 'Diana'], ['Diana', 'William'], ['Diana', 'Harry'], ['Charles', 'William'],
    ['Charles', 'Harry'], ['Anne', 'Peter'], ['Anne', 'Zara'], ['Mark', 'Peter'], ['Mark', 'Zara'],
    ['Andrew', 'Beatrice'], ['Andrew', 'Eugenie'], ['Sarah', 'Beatrice'], ['Sarah', 'Eugenie'],
    ['Edward', 'Louise'], ['Edward', 'James'], ['Sophie', 'Louise'], ['Sophie', 'James']].map(([p, c]) => `Parent(${p}, ${c})`),
  '(Parent(x, y) & Parent(y, z)) ==> Grandparent(x, z)',
  '(Parent(x, y) & Grandparent(y, z)) ==> GreatGrandparent(x, z)',
  'Parent(x, y) ==> Ancestor(x, y)',
  '(Parent(x, y) & Ancestor(y, z)) ==> Ancestor(x, z)',
]);

// 8-First-Order-Logic/ex_6
test('ch08_ex6: the number of models of a vocabulary over D objects', () => {
  // the arities k of p[k] relations and f[k] functions (a function may be undefined), c constants
  const formula = (D, c, p, f) => D ** c * Object.keys(p).reduce((t, k) => t * 2 ** (p[k] * D ** k) * (D + 1) ** (f[k] * D ** k), 1);
  const enumerateModels = (D, c, p, f) => {
    // the choices of each symbol: an object for a constant, a truth table of D^k rows for a
    // relation, a table of D^k rows with D + 1 entries for a function
    const tuples = (n, values) => (n === 0 ? [[]] : tuples(n - 1, values).flatMap((t) => values.map((v) => [...t, v])));
    const objects = [...Array(D).keys()];
    const choices = [...Array(c).fill(objects),
      ...Object.keys(p).flatMap((k) => Array(p[k]).fill(tuples(D ** k, [true, false]))),
      ...Object.keys(f).flatMap((k) => Array(f[k]).fill(tuples(D ** k, [...objects, null])))];
    let count = 0;
    const walk = (i) => { if (i === choices.length) { count++; return; } for (let j = 0; j < choices[i].length; j++) walk(i + 1); };
    walk(0);
    return count;
  };
  for (const [D, c, p, f] of [[2, 1, { 1: 1 }, { 1: 1 }], [2, 2, { 1: 1, 2: 1 }, { 1: 0, 2: 0 }],
    [3, 1, { 1: 1 }, { 1: 1 }], [2, 0, { 1: 0, 2: 1 }, { 1: 1, 2: 0 }]]) {
    assert.equal(enumerateModels(D, c, p, f), formula(D, c, p, f)); // as in the community answer
  }
});

// 8-First-Order-Logic/ex_13
test('ch08_ex13: a common language makes people understand each other, and friendship propagates', () => {
  // as in the community answer: the one-directional sentence (b) gives understanding both ways,
  // and with mutual understanding leading to friendship and transitivity, friendship propagates
  const kb = new FolKB(['SpeaksLanguage(x, l) & SpeaksLanguage(y, l) ==> Understands(x, y)',
    'Understands(x, y) & Understands(y, x) ==> Friend(x, y)', 'Friend(x, y) & Friend(y, z) ==> Friend(x, z)',
    'SpeaksLanguage(Ann, Italian)', 'SpeaksLanguage(Bob, Italian)', 'SpeaksLanguage(Bob, Greek)', 'SpeaksLanguage(Cid, Greek)']);
  const proves = (q) => folFcAsk(kb, expr(q)).next().value !== undefined;
  assert.ok(proves('Understands(Bob, Ann)'));
  assert.ok(proves('Understands(Ann, Bob)'));
  assert.ok(proves('Friend(Ann, Cid)'));
  assert.ok(!proves('Understands(Ann, Cid)'));
});

// 8-First-Order-Logic/ex_17
test('ch08_ex17: backward and forward chaining agree on the family tree', () => {
  const both = (query, v, expected) => {
    const bc = answers(folBcAsk(family(), expr(query)), query, v), fc = answers(folFcAsk(family(), expr(query)), query, v);
    assert.deepEqual(bc, fc);
    assert.deepEqual(bc, expected);
  };
  // as in the community answer: Elizabeth has 8 grandchildren
  both('Grandparent(Elizabeth, g)', 'g', ['Beatrice', 'Eugenie', 'Harry', 'James', 'Louise', 'Peter', 'William', 'Zara']);
  both('GreatGrandparent(g, Zara)', 'g', ['George', 'Mum']);
  both('Ancestor(a, Eugenie)', 'a', ['Andrew', 'Elizabeth', 'George', 'Mum', 'Philip', 'Sarah']);
});

// Truth tables of the gates and the full adder, as definite clauses over the constants O and I
const gates = [];
for (const [a, b] of [['O', 'O'], ['O', 'I'], ['I', 'O'], ['I', 'I']]) {
  const bit = (x) => x === 'I';
  const c = (v) => (v ? 'I' : 'O');
  gates.push(`And(${a}, ${b}, ${c(bit(a) && bit(b))})`, `Or(${a}, ${b}, ${c(bit(a) || bit(b))})`, `Xor(${a}, ${b}, ${c(bit(a) !== bit(b))})`);
}
const adder = () => new FolKB([...gates,
  '(Xor(a, b, x) & Xor(x, c, s) & And(a, b, y) & And(x, c, z) & Or(y, z, co)) ==> FullAdder(a, b, c, s, co)',
  '(FullAdder(a0, b0, O, s0, c1) & FullAdder(a1, b1, c1, s1, c2) & FullAdder(a2, b2, c2, s2, c3)'
  + ' & FullAdder(a3, b3, c3, s3, c4)) ==> Add4(a3, a2, a1, a0, b3, b2, b1, b0, c4, s3, s2, s1, s0)']);

const bits = (n, k) => Array.from({ length: k }, (_, i) => ((n >> (k - 1 - i)) & 1 ? 'I' : 'O'));
const value = (bs) => bs.reduce((s, b) => 2 * s + (b === 'I' ? 1 : 0), 0);

// The output bits of the first answer of the adder query
function outputs(kb, query, vars) {
  const theta = folBcAsk(kb, expr(query)).next().value;
  assert.ok(theta, query);
  return vars.map((v) => { let t = theta[v]; for (let i = 0; i < 10; i++) t = subst(theta, t); return String(t); });
}

// 8-First-Order-Logic/ex_18
test('ch08_ex18: the Peano axioms do not entail the commutativity of addition', () => {
  // the counter-model of the community answer, restricted to a finite slice: naturals ['n', k] and
  // extra numbers ['a', k], all NatNum
  const N = 12, S = ([kind, k]) => [kind, k + 1];
  const plus = (x, y) => { if (x[0] === 'a') return x; for (let i = 0; i < x[1]; i++) y = S(y); return y; };
  const same = (x, y) => x[0] === y[0] && x[1] === y[1];
  const domain = [...'na'].flatMap((kind) => [...Array(N).keys()].map((k) => [kind, k]));
  const zero = ['n', 0];
  assert.ok(domain.every((x) => !same(S(x), zero)));
  assert.ok(domain.every((x) => domain.every((y) => same(x, y) || !same(S(x), S(y)))));
  assert.ok(domain.every((m) => same(plus(zero, m), m)));
  assert.ok(domain.every((m) => domain.every((n) => same(plus(S(m), n), S(plus(m, n))))));
  const one = ['n', 1], a0 = ['a', 0];
  assert.ok(same(plus(a0, one), a0) && same(plus(one, a0), ['a', 1])); // as in the community answer
});

// 8-First-Order-Logic/ex_34
test('ch08_ex34: the one-bit and four-bit adders made of gate predicates add', () => {
  const kb = adder();
  for (let a = 0; a < 2; a++) {
    for (let b = 0; b < 2; b++) {
      for (let c = 0; c < 2; c++) {
        const [s, co] = outputs(kb, `FullAdder(${bits(a, 1)}, ${bits(b, 1)}, ${bits(c, 1)}, s, co)`, ['s', 'co']);
        assert.equal(value([co, s]), a + b + c);
      }
    }
  }
  for (const [a, b] of [[0, 0], [5, 9], [15, 15], [7, 8], [12, 6], [3, 14]]) {
    const out = outputs(kb, `Add4(${bits(a, 4).join(', ')}, ${bits(b, 4).join(', ')}, c4, s3, s2, s1, s0)`, ['c4', 's3', 's2', 's1', 's0']);
    assert.equal(value(out), a + b);
  }
});

// 8-First-Order-Logic/ex_33
test('ch08_ex33: the four-bit adder circuit adds every pair of 4-bit numbers', () => {
  const kb = adder();
  for (let a = 0; a < 16; a++) {
    for (let b = 0; b < 16; b++) {
      const out = outputs(kb, `Add4(${bits(a, 4).join(', ')}, ${bits(b, 4).join(', ')}, c4, s3, s2, s1, s0)`, ['c4', 's3', 's2', 's1', 's0']);
      assert.equal(value(out), a + b);
    }
  }
  // as in the community answer: 11 + 6 = 17
  assert.deepEqual(outputs(kb, `Add4(${bits(11, 4).join(', ')}, ${bits(6, 4).join(', ')}, c4, s3, s2, s1, s0)`, ['c4', 's3', 's2', 's1', 's0']),
    ['I', 'O', 'O', 'O', 'I']);
});
