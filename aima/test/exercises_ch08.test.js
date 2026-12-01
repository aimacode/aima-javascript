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

// 8-First-Order-Logic/ex_17
test('ch08_ex17: backward and forward chaining agree on the family tree', () => {
  const both = (query, v, expected) => {
    const bc = answers(folBcAsk(family(), expr(query)), query, v), fc = answers(folFcAsk(family(), expr(query)), query, v);
    assert.deepEqual(bc, fc);
    assert.deepEqual(bc, expected);
  };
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
});
