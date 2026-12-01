import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rules, Lexicon, Grammar, ProbRules, ProbLexicon, ProbGrammar, Chart, CYKParse } from '../nlp.js';
import { expr, FolKB, folBcAsk } from '../logic.js';
import { words, E0, toCnfGrammar } from '../nlp.js';
import { HiddenMarkovModel, viterbi } from '../probability.js';
import { openData, mulberry32 } from '../learning.js';

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// The words at the leaves of a chart edge
const leaves = (edge) => edge[3].flatMap((x) => (x.length === 2 ? [x[1]] : leaves(x)));

// The probability of the tree of a chart edge: the product of its rule and word probabilities
function treeProb(edge, P) {
  return edge[3].reduce((p, x) => p * (x.length === 2 ? P[`${x[0]} -> ${x[1]}`] : treeProb(x, P)),
    P[`${edge[2]} -> ${edge[3].map((x) => (x.length === 2 ? x[0] : x[2])).join(' ')}`]);
}

// A grammar and the probability table of its rules from lines 'p: X -> Y Z' (lowercase words are terminals)
function pcfg(lines) {
  const rules = {}, lexicon = {}, P = {};
  for (const line of lines) {
    const [p, rule] = line.split(': '), [lhs, rhs] = rule.split(' -> ');
    const syms = (rhs ?? '').trim().split(/\s+/).filter(Boolean);
    P[`${lhs} -> ${syms.join(' ')}`] = Number(p);
    if (syms.length === 1 && /^[a-z]/.test(syms[0])) (lexicon[lhs] ??= []).push(syms[0]);
    else (rules[lhs] ??= []).push(syms);
  }
  return [new Grammar('g', rules, lexicon), P];
}

// 23-Natural-Language-For-Communication/ex_3
test('ch23_ex3: the VP grammar: which phrases are VPs, and P("is well well")', () => {
  const [g, P] = pcfg(['0.1: VP -> Verb', '0.2: VP -> Copula Adjective', '0.5: VP -> Verb The Noun', '0.2: VP -> VP Adverb',
    '1: The -> the', '0.5: Verb -> is', '0.5: Verb -> shoots', '0.8: Copula -> is', '0.2: Copula -> seems',
    '0.5: Adjective -> unwell', '0.5: Adjective -> well', '0.5: Adverb -> well', '0.5: Adverb -> badly',
    '0.6: Noun -> duck', '0.4: Noun -> well']);
  const vp = (s) => new Chart(g).parses(s, 'VP');
  assert.deepEqual(['shoots the duck well well well', 'seems the well well', 'shoots the unwell well badly'].map((s) => vp(s).length > 0),
    [true, false, false]);
  const parses = vp('is well well');
  for (const e of parses) assert.equal(leaves(e).join(' '), 'is well well');
  assert.equal(parses.length, 2);
  const p = parses.reduce((s, e) => s + treeProb(e, P), 0);
  close(p, 0.2 * 0.2 * 0.1 * 0.5 * 0.5 * 0.5 + 0.2 * 0.2 * 0.8 * 0.5 * 0.5);
});

// 23-Natural-Language-For-Communication/ex_4
test('ch23_ex4: the NP grammar with an empty AdjString: which phrases are NPs, and P("the green green")', () => {
  const [g, P] = pcfg(['0.6: NP -> Det AdjString Noun', '0.4: NP -> Det NounNounCompound', '0.5: AdjString -> Adj AdjString',
    '0.5: AdjString -> ', '1: NounNounCompound -> Noun Noun', '0.8: Det -> the', '0.2: Det -> a', '0.5: Adj -> small',
    '0.5: Adj -> green', '0.6: Noun -> village', '0.4: Noun -> green']);
  const np = (s) => new Chart(g).parses(s, 'NP');
  assert.deepEqual(['a small green village', 'a green green green', 'a small village green'].map((s) => np(s).length > 0),
    [true, true, false]);
  const parses = np('the green green');
  for (const e of parses) assert.equal(leaves(e).join(' '), 'the green green');
  assert.equal(parses.length, 2);
  const p = parses.reduce((s, e) => s + treeProb(e, P), 0);
  close(p, 0.6 * 0.8 * (0.5 * 0.5 * 0.5) * 0.4 + 0.4 * 0.8 * 1 * 0.4 * 0.4);
});

// All the strings over the letters up to the given length
const strings = (letters, n) => (n === 0 ? [[]] : [...strings(letters, n - 1), ...strings(letters, n - 1)
  .filter((s) => s.length === n - 1).flatMap((s) => letters.map((l) => [...s, l]))]);

// 23-Natural-Language-For-Communication/ex_6
test('ch23_ex6: grammars for a^n b^n and for even palindromes', () => {
  const lex = Lexicon({ A: 'a', B: 'b' });
  const anbn = new Grammar('anbn', Rules({ S: 'A S B | A B' }), lex);
  const pal = new Grammar('pal', Rules({ S: 'A S A | B S B | A A | B B' }), lex);
  for (const s of strings(['a', 'b'], 6).filter((x) => x.length)) {
    const n = s.length / 2, isAnbn = s.length % 2 === 0 && s.every((c, i) => c === (i < n ? 'a' : 'b'));
    const isPal = s.length % 2 === 0 && s.every((c, i) => c === s[s.length - 1 - i]);
    assert.equal(new Chart(anbn).parses(s).length > 0, isAnbn, s.join(''));
    assert.equal(new Chart(pal).parses(s).length > 0, isPal, s.join(''));
  }
});

// 23-Natural-Language-For-Communication/ex_7
test('ch23_ex7: grammars (B) and (C) generate the sentence, (A) does not', () => {
  const lex = Lexicon({ Pronoun: 'someone', Verb: 'walked', Adv: 'slowly', Prep: 'to', Article: 'the', Noun: 'supermarket' });
  const grammars = [
    Rules({ S: 'NP VP', NP: 'Pronoun | Article Noun | Noun', VP: 'VP PP | VP Adv Adv | Verb', PP: 'Prep NP' }),
    Rules({ S: 'NP VP', NP: 'Pronoun | Noun | Article NP', VP: 'Verb Vmod', Vmod: 'Adv Vmod | Adv', Adv: 'PP', PP: 'Prep NP' }),
    Rules({ S: 'NP VP', NP: 'Pronoun | Article NP | Noun', VP: 'Verb Adv', Adv: 'Adv Adv | PP', PP: 'Prep NP' }),
  ];
  const sentence = 'someone walked slowly to the supermarket';
  const parses = grammars.map((r) => new Chart(new Grammar('g', r, lex)).parses(sentence));
  assert.deepEqual(parses.map((p) => p.length > 0), [false, true, true]);
  for (const p of parses) for (const e of p) assert.equal(leaves(e).join(' '), sentence);
});

// 23-Natural-Language-For-Communication/ex_11
test('ch23_ex11: the parses of "Sally swims in streams and pools" match a brute-force count', () => {
  const rules = Rules({ S: 'NP VP', NP: 'Noun | NP And NP | NP PP', VP: 'Verb | VP And VP | VP PP', PP: 'Prep NP' });
  const lex = Lexicon({ Noun: 'Sally | pools | streams | swims', Prep: 'in', Verb: 'pools | streams | swims', And: 'and' });
  const g = new Grammar('toy', rules, lex), ws = 'Sally swims in streams and pools'.split(' ');
  // the number of derivations of ws[i..j) from X, by splitting the span over the right-hand sides
  const memo = new Map();
  const count = (X, i, j) => {
    const k = `${X},${i},${j}`;
    if (memo.has(k)) return memo.get(k);
    let n = X in lex ? (j === i + 1 && g.isa(ws[i], X) ? 1 : 0) : 0;
    const splits = (syms, a) => {
      if (!syms.length) return a === j ? 1 : 0;
      let s = 0;
      for (let b = a + 1; b <= j - syms.length + 1; b++) s += count(syms[0], a, b) * splits(syms.slice(1), b);
      return s;
    };
    for (const rhs of rules[X] ?? []) n += splits(rhs, i);
    memo.set(k, n);
    return n;
  };
  const parses = new Chart(g).parses(ws);
  for (const e of parses) assert.equal(leaves(e).join(' '), ws.join(' '));
  assert.equal(parses.length, count('S', 0, ws.length));
  assert.ok(parses.length >= 2);
});

// 23-Natural-Language-For-Communication/ex_12
test('ch23_ex12: subject-verb agreement accepts "I smell the wumpus" and rejects "I smells the wumpus"', () => {
  const g = new Grammar('agree', Rules({ S: 'NP1 VP1 | NP3 VP3', VP1: 'Verb1 NP1 | Verb1 NP3', VP3: 'Verb3 NP1 | Verb3 NP3',
    NP3: 'Article Noun' }), Lexicon({ NP1: 'I', Verb1: 'smell', Verb3: 'smells', Article: 'the', Noun: 'wumpus' }));
  assert.equal(new Chart(g).parses('I smell the wumpus').length, 1);
  assert.equal(new Chart(g).parses('I smells the wumpus').length, 0);
  assert.equal(new Chart(g).parses('the wumpus smells I').length, 1);
});

// 23-Natural-Language-For-Communication/ex_13
test('ch23_ex13: CYK picks the more probable of the two parses of "I can fish"', () => {
  // NP -> Noun | Pronoun folded into the lexicon to get Chomsky normal form
  const g = new ProbGrammar('fish', ProbRules({ S: 'NP VP [1]', VP: 'Verb NP [0.8] | Modal Verb [0.2]' }),
    ProbLexicon({ NP: 'can [0.06] | fish [0.18] | I [0.16]', Verb: 'can [0.01] | fish [0.1]', Modal: 'can [0.3]' }));
  const verbNp = 1 * 0.16 * 0.8 * 0.01 * 0.18, modalVerb = 1 * 0.16 * 0.2 * 0.3 * 0.1;
  close(CYKParse(['I', 'can', 'fish'], g).get('S,0,3'), Math.max(verbNp, modalVerb));
  assert.ok(modalVerb > verbNp);
});

// 23-Natural-Language-For-Communication/ex_15
test('ch23_ex15: article-noun agreement: "agents" and "an agent" are NPs, "agent" and "an agents" are not', () => {
  const g = new Grammar('E1', Rules({ NP: 'NounPl | ArticleSg NounSg | ArticleAny NounSg | ArticleAny NounPl' }),
    Lexicon({ NounSg: 'agent', NounPl: 'agents', ArticleSg: 'a | an', ArticleAny: 'the' }));
  const np = (s) => new Chart(g).parses(s, 'NP').length > 0;
  assert.deepEqual(['agents', 'an agent', 'agent', 'an agents', 'the agent', 'the agents'].map(np), [true, true, false, false, true, true]);
});

// 23-Natural-Language-For-Communication/ex_14
test('ch23_ex14: an augmented grammar, as definite clauses, accepts exactly a^n b^n c^n', () => {
  // As(n, s0, s) holds when s0 starts with n a's followed by s, n in successor notation
  const kb = new FolKB(['(As(n, s0, s1) & Bs(n, s1, s2) & Cs(n, s2, s)) ==> S(s0, s)',
    ...['A', 'B', 'C'].flatMap((x) => [`${x}s(Succ(Zero), Cons(T${x}, r), r)`, `${x}s(n, r0, r) ==> ${x}s(Succ(n), Cons(T${x}, r0), r)`])]);
  const accepts = (s) => !folBcAsk(kb, expr(`S(${[...s].reduceRight((t, c) => `Cons(T${c.toUpperCase()}, ${t})`, 'Nil')}, Nil)`)).next().done;
  const all = (n) => (n === 0 ? [''] : all(n - 1).flatMap((s) => ['a', 'b', 'c'].map((c) => s + c)));
  for (let n = 1; n <= 5; n++) {
    for (const s of all(n)) {
      const k = n / 3;
      assert.equal(accepts(s), n % 3 === 0 && s === 'a'.repeat(k) + 'b'.repeat(k) + 'c'.repeat(k), s);
    }
  }
  for (const k of [3, 4, 5]) {
    assert.ok(accepts('a'.repeat(k) + 'b'.repeat(k) + 'c'.repeat(k)));
    assert.ok(!accepts('a'.repeat(k + 1) + 'b'.repeat(k - 1) + 'c'.repeat(k)));
    assert.ok(!accepts('a'.repeat(k) + 'c'.repeat(k) + 'b'.repeat(k)));
  }
});

// The probability that start generates the words, for a PCFG {lhs: [[rhs, p], ...]} whose symbols
// with no rules are words (empty right-hand sides allowed): the inside algorithm
function insideProbability(rules, start, sentence) {
  const nullable = new Set();
  for (;;) {
    const fresh = Object.entries(rules).filter(([lhs, alts]) => !nullable.has(lhs) && alts.some(([rhs]) => rhs.every((x) => nullable.has(x))));
    if (!fresh.length) break;
    for (const [lhs] of fresh) nullable.add(lhs);
  }
  const memo = new Map();
  const inside = (symbol, i, j) => {
    if (!(symbol in rules)) return j === i + 1 && sentence[i] === symbol ? 1 : 0;
    const k = `${symbol},${i},${j}`;
    if (!memo.has(k)) memo.set(k, rules[symbol].reduce((s, [rhs, p]) => s + p * sequence(rhs, i, j), 0));
    return memo.get(k);
  };
  const sequence = (rhs, i, j) => {
    if (!rhs.length) return i === j ? 1 : 0;
    let total = 0;
    for (let k = i; k <= j; k++) {
      if (k === i && !nullable.has(rhs[0])) continue;
      if (k === j && !rhs.slice(1).every((x) => nullable.has(x))) continue;
      const first = inside(rhs[0], i, k);
      if (first) total += first * sequence(rhs.slice(1), k, j);
    }
    return total;
  };
  return inside(start, 0, sentence.length);
}

// 23-Natural-Language-For-Communication/ex_2
test('ch23_ex2: the PCFG made from an HMM gives each string its forward probability', () => {
  const prior = { A: 0.6, B: 0.4 }, T = { A: { A: 0.7, B: 0.3 }, B: { A: 0.2, B: 0.8 } };
  const O = { A: { x: 0.9, y: 0.1 }, B: { x: 0.3, y: 0.7 } };
  // S -> N_s with the prior; N_s -> w N_t emits w and moves to t; N_s -> w emits the last word
  const rules = { S: ['A', 'B'].map((s) => [[`N_${s}`], prior[s]]) };
  for (const s of ['A', 'B']) {
    rules[`N_${s}`] = [...['x', 'y'].flatMap((w) => ['A', 'B'].map((t) => [[w, `N_${t}`], O[s][w] * T[s][t]])),
      ...['x', 'y'].map((w) => [[w], O[s][w]])];
  }
  for (let n = 1; n <= 4; n++) {
    for (let m = 0; m < 2 ** n; m++) {
      const sentence = Array.from({ length: n }, (_, k) => ((m >> k) & 1 ? 'y' : 'x'));
      let f = ['A', 'B'].map((s) => prior[s] * O[s][sentence[0]]);
      for (const w of sentence.slice(1)) f = ['A', 'B'].map((t) => f.reduce((acc, fi, i) => acc + fi * T['AB'[i]][t], 0) * O[t][w]);
      close(insideProbability(rules, 'S', sentence), f[0] + f[1], 1e-12);
    }
  }
});

// 23-Natural-Language-For-Communication/ex_20
test('ch23_ex20: the most probable order of four-word phrases under a bigram model recovers many', () => {
  const text = words(openData('EN-text/pride.txt')), train = text.slice(0, 100000), heldOut = text.slice(100000);
  const bigrams = new Map(), unigrams = new Map();
  for (let i = 0; i < train.length; i++) {
    unigrams.set(train[i], (unigrams.get(train[i]) ?? 0) + 1);
    if (i) { const k = `${train[i - 1]} ${train[i]}`; bigrams.set(k, (bigrams.get(k) ?? 0) + 1); }
  }
  const V = unigrams.size + 1;
  const logp = (seq) => seq.slice(1).reduce((s, b, i) => s + Math.log(((bigrams.get(`${seq[i]} ${b}`) ?? 0) + 1) / ((unigrams.get(seq[i]) ?? 0) + V)), 0);
  const perms = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
  const rng = mulberry32(20);
  let recovered = 0;
  for (let k = 0; k < 100; k++) {
    const s = Math.floor(rng() * (heldOut.length - 4)), phrase = heldOut.slice(s, s + 4);
    const best = perms(phrase).reduce((a, b) => (logp(b) > logp(a) ? b : a));
    if (best.join(' ') === phrase.join(' ')) recovered += 1;
  }
  // six times the 1 in 24 of a random order
  assert.ok(recovered >= 25, String(recovered));
});

// 23-Natural-Language-For-Communication/ex_10
test('ch23_ex10: E0 in Chomsky normal form accepts the same sentences, by chart parsing and by CYK', () => {
  const cnf = toCnfGrammar(E0);
  for (const alts of Object.values(cnf.rules)) {
    for (const rhs of alts) assert.ok(rhs.length === 2 && rhs.every((x) => x in cnf.rules || x in cnf.lexicon));
    assert.ok(!alts.some((rhs) => rhs.includes('S')));
  }
  // CYK needs probabilities: 1 for every rule turns it into a recogniser
  const asPcfg = new ProbGrammar('E0 CNF', Object.fromEntries(Object.entries(cnf.rules).map(([lhs, alts]) => [lhs, alts.map((r) => [r, 1])])),
    Object.fromEntries(Object.entries(cnf.lexicon).map(([cat, ws]) => [cat, ws.map((w) => [w, 1])])));
  // words with the same categories are interchangeable: one of each kind, all strings up to 3
  const kinds = new Map();
  for (const [word, cats] of E0.categories) { const k = [...new Set(cats)].sort().join(','); if (!kinds.has(k)) kinds.set(k, word); }
  const reps = [...kinds.values()].sort();
  let sentences = 0, all = [[]];
  for (let n = 1; n <= 3; n++) {
    all = all.flatMap((s) => reps.map((w) => [...s, w]));
    for (const s of all) {
      const accepted = new Chart(E0).parses(s).length > 0;
      assert.equal(new Chart(cnf).parses(s).length > 0, accepted, s.join(' '));
      assert.equal((CYKParse(s, asPcfg).get(`S,0,${n}`) ?? 0) > 0, accepted, s.join(' '));
      if (accepted) sentences += 1;
    }
  }
  assert.ok(sentences > 20, String(sentences));
  // longer random sentences of E0, generated with a depth bound
  const rng = mulberry32(10), pick = (xs) => xs[Math.floor(rng() * xs.length)];
  const generate = (symbol, depth) => {
    if (symbol in E0.lexicon && (!(symbol in E0.rules) || rng() < 0.5)) return [pick(E0.lexicon[symbol])];
    if (depth === 0) return null;
    const out = [];
    for (const x of pick(E0.rules[symbol])) {
      const part = generate(x, depth - 1);
      if (part === null) return null;
      out.push(...part);
    }
    return out;
  };
  const longer = [];
  for (let i = 0; i < 500 && longer.length < 10; i++) { const s = generate('S', 6); if (s && s.length >= 5 && s.length <= 8) longer.push(s); }
  assert.equal(longer.length, 10);
  for (const s of longer) {
    assert.ok(new Chart(cnf).parses(s).length > 0, s.join(' '));
    assert.ok(CYKParse(s, asPcfg).get(`S,0,${s.length}`) > 0, s.join(' '));
  }
});

// 23-Natural-Language-For-Communication/ex_21
test('ch23_ex21: the most probable path of the phone HMM for [m]', () => {
  // the HMM starts from X_0, so a silent Start state enters Onset
  const states = ['Start', 'Onset', 'Mid', 'End', 'Final'];
  const transition = [[0, 1, 0, 0, 0], [0, 0.3, 0.7, 0, 0], [0, 0, 0.9, 0.1, 0], [0, 0, 0, 0.4, 0.6], [0, 0, 0, 0, 1]];
  const emission = { Onset: { C1: 0.5, C2: 0.2, C3: 0.3 }, Mid: { C3: 0.2, C4: 0.7, C5: 0.1 }, End: { C4: 0.1, C6: 0.5, C7: 0.4 } };
  const sensor = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((k) => [`C${k}`, states.map((st) => emission[st]?.[`C${k}`] ?? 0)]));
  const hmm = new HiddenMarkovModel(transition, sensor, [1, 0, 0, 0, 0], states);
  const ev = ['C1', 'C2', 'C3', 'C4', 'C4', 'C6', 'C7'];
  const joint = (path) => {
    let p = 1, previous = 0;
    path.forEach((st, i) => { const j = states.indexOf(st); p *= transition[previous][j] * sensor[ev[i]][j]; previous = j; });
    return p;
  };
  const [path, probabilities] = viterbi(hmm, ev);
  let best = 0;
  for (let m = 0; m < 5 ** ev.length; m++) best = Math.max(best, joint(ev.map((_, i) => states[Math.floor(m / 5 ** i) % 5])));
  assert.equal(joint(path), best);
  assert.deepEqual(path, ['Onset', 'Onset', 'Mid', 'Mid', 'Mid', 'End', 'End']);
  const expected = (0.5 * 0.2 * 0.2 * 0.7 * 0.7 * 0.5 * 0.4) * (0.3 * 0.7 * 0.9 * 0.9 * 0.1 * 0.4);
  close(best, expected);
  assert.ok(Math.abs(expected - 1.33358e-5) < 1e-10);
  // viterbi gives the probability of the best path divided by P(C1) = 0.5
  close(probabilities.at(-1) * 0.5, expected);
  // as in the community answer: the Viterbi messages, the 5 possible paths, the second best, the total
  // probability, and the best path ending in Final
  assert.deepEqual(probabilities.map((m) => Math.round(m * 0.5 * 1e9) / 1e9), [0.5, 0.03, 0.0042, 0.002646, 0.00166698, 0.000083349, 0.000013336]);
  const paths = [];
  for (let m = 0; m < 5 ** ev.length; m++) { const p = joint(ev.map((_, i) => states[Math.floor(m / 5 ** i) % 5])); if (p > 0) paths.push(p); }
  paths.sort((a, b) => b - a);
  assert.equal(paths.length, 5);
  assert.equal(paths[1].toFixed(8), '0.00000667');
  assert.equal(paths.reduce((a, b) => a + b).toFixed(7), '0.0000213');
  assert.equal((best * 0.6).toFixed(8), '0.00000800');
});

// 23-Natural-Language-For-Communication/ex_19
test('ch23_ex19: the distortions of a phrase-based translation sum to END(f_n) - N', () => {
  // d_i = START(f_i) - END(f_{i-1}) - 1, for the French spans [start, end] of the phrases f_1..f_n listed in
  // the order of the English phrases
  const distortions = (spans) => { const ends = [0, ...spans.map(([, e]) => e)]; return spans.map(([st], i) => st - ends[i] - 1); };
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  // Figure 23.13: Il y a un (1-4), malodorant (6), wumpus (5), qui dort (7-8), à 2 2 (9-11)
  const figure = [[1, 4], [6, 6], [5, 5], [7, 8], [9, 11]];
  assert.ok(String(distortions(figure)) === '0,1,-2,1,0' && sum(distortions(figure)) === 0);
  // "the red car" -> "la voiture rouge": la (1), rouge (3), voiture (2)
  const redCar = [[1, 1], [3, 3], [2, 2]];
  assert.ok(String(distortions(redCar)) === '0,1,-2' && sum(distortions(redCar)) === -1); // as in the community answer
  // in general the sum is END(f_n) - N
  const lengths = [1, 2, 1, 3];
  const permutations = (xs) => (xs.length ? xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])) : [[]]);
  for (const perm of permutations([0, 1, 2, 3])) {
    const starts = {};
    let pos = 1;
    for (const k of perm) { starts[k] = pos; pos += lengths[k]; } // French order
    const spans = [0, 1, 2, 3].map((k) => [starts[k], starts[k] + lengths[k] - 1]);
    assert.equal(sum(distortions(spans)), spans[3][1] - sum(lengths)); // as in the community answer
  }
});
