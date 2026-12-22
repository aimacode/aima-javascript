import test from 'node:test';
import assert from 'node:assert/strict';
import {
  words, unicodeWords, canonicalize, UnigramWordModel, NgramWordModel, NgramCharModel, UnigramCharModel, viterbiSegment,
  IRSystem, UnixConsultant, shiftEncode, rot13, bigrams, ShiftDecoder, PermutationDecoder, Page, HITS,
  relevantPages, expandPages, Rules, Lexicon, Grammar, ProbRules, ProbLexicon, ProbGrammar, E0, E_, E_Prob_Chomsky,
  E_Prob_Chomsky_, Chart, CYKParse, insideProbability, subspan, parseTreebank, treeWords, treeTraces, sentenceTree,
  astarSearchParsing, beamSearchParsing,
} from '../nlp.js';
import { E_Prob, toCnfGrammar } from '../nlp.js';
import { openData, mulberry32 } from '../learning.js';

const flatland = openData('EN-text/flatland.txt');
const close = (a, b, rel) => Math.abs(a - b) <= rel * Math.abs(b);

test('N-Gram-Models: the most frequent words and n-grams of Flatland', () => {
  const wordseq = words(flatland);
  const P1 = new UnigramWordModel(wordseq), P2 = new NgramWordModel(2, wordseq), P3 = new NgramWordModel(3, wordseq);
  assert.deepEqual(P1.top(5), [[2081, 'the'], [1479, 'of'], [1021, 'and'], [1008, 'to'], [850, 'a']]);
  assert.deepEqual(P2.top(5), [[368, ['of', 'the']], [152, ['to', 'the']], [152, ['in', 'the']], [86, ['of', 'a']], [80, ['it', 'is']]]);
  assert.deepEqual(P3.top(2), [[30, ['a', 'straight', 'line']], [19, ['of', 'three', 'dimensions']]]);
  assert.ok(close(P1.get('the'), 0.0611, 0.001));
  assert.ok(close(P2.get(['of', 'the']), 0.0108, 0.01));
  assert.ok(close(P3.get(['so', 'as', 'to']), 0.000323, 0.001));
  assert.equal(P2.cond(['went']), undefined);
  assert.deepEqual([...P3.cond(['in', 'order']).dictionary], [['to', 6]]);
  const rng = mulberry32(1);
  assert.equal(P1.samples(10, rng).split(' ').length, 10);
  assert.equal(P3.samples(10, rng).split(' ').length, 10);
  assert.ok(words("``EGAD!'' Edgar cried.").join() === 'egad,edgar,cried' && canonicalize("``EGAD!'' Edgar cried.") === 'egad edgar cried');
});

test('unicodeWords keeps the accented letters that words drops', () => {
  assert.deepEqual(words('Été, Mädchen!'), ['t', 'm', 'dchen']);
  assert.deepEqual(unicodeWords('Été, Mädchen! 3 Äpfel'), ['été', 'mädchen', 'äpfel']);
});

test('N-Gram-Char-Model: characters of words with a start marker', () => {
  const P1 = new UnigramCharModel(words('test unigram'));
  assert.equal(P1.dictionary.size, 10);
  assert.equal(P1.count('t'), 2);
  const P2 = new NgramCharModel(2, words('alpha beta'));
  assert.equal(P2.count([' ', 'a']), 1);
  assert.equal(P2.count(['a', ' ']), 0);
  assert.equal(P2.nObs, 9);
  assert.equal(P2.cond(['a']).count('l'), 1);
});

test('Viterbi-Segmentation splits a text without blanks', () => {
  const P = new UnigramWordModel(words(flatland));
  const [s, p] = viterbiSegment('itiseasytoreadwordswithoutspaces', P);
  assert.deepEqual(s, ['it', 'is', 'easy', 'to', 'read', 'words', 'without', 'spaces']);
  assert.ok(p > 0);
});

test('IR-System: scores and the Unix consultant', () => {
  const ir = new IRSystem('the a of');
  ir.indexDocument('Cats\nthe cat sat on the mat', 'cats.txt');
  ir.indexDocument('Dogs\nthe dog chased the cat and the cat ran', 'dogs.txt');
  ir.indexDocument('Birds\nbirds fly', 'birds.txt');
  assert.deepEqual(ir.documents.map((d) => d.title), ['Cats', 'Dogs', 'Birds']);
  assert.equal(ir.documents[1].nwords, 10);
  assert.deepEqual([...ir.index.get('cat')], [[0, 1], [1, 2]]);
  const results = ir.query('the cat');
  assert.deepEqual(results.map(([, d]) => d), [1, 0]);
  assert.ok(Math.abs(results[0][0] - Math.log(3) / Math.log(11)) < 1e-12);
  assert.deepEqual(ir.query('cat mat').map(([, d]) => d), [0]);
  assert.deepEqual(ir.query('zebra'), []);
  const uc = new UnixConsultant();
  const check = (q, expected) => {
    const r = uc.query(q);
    assert.deepEqual(r.map(([score, d]) => [(score * 100).toFixed(2), uc.documents[d].url.split('/').pop()]), expected);
  };
  check('how do I remove a file', [['76.83', 'rm.txt'], ['67.83', 'tar.txt'], ['67.79', 'cp.txt'], ['66.58', 'zip.txt'],
    ['64.58', 'gzip.txt'], ['63.74', 'pine.txt'], ['62.95', 'shred.txt'], ['57.46', 'pico.txt'], ['43.38', 'login.txt'],
    ['41.93', 'ln.txt']]);
  check('email', [['18.39', 'pine.txt'], ['12.01', 'info.txt'], ['9.89', 'pico.txt'], ['8.73', 'grep.txt'], ['8.07', 'zip.txt']]);
});

test('Shift-Decoder breaks shift ciphers', () => {
  assert.equal(shiftEncode('This is a secret message.', 17), 'Kyzj zj r jvtivk dvjjrxv.');
  assert.equal(rot13('Hello, world!'), 'Uryyb, jbeyq!');
  assert.deepEqual(bigrams('this'), ['th', 'hi', 'is']);
  const ring = new ShiftDecoder(flatland);
  assert.equal(ring.decode('Kyzj zj r jvtivk dvjjrxv.'), 'This is a secret message.');
  assert.equal(ring.decode(rot13('Hello, world!')), 'Hello, world!');
});

test('Permutation-Decoder: a consistent and plausible decoding', () => {
  const pd = new PermutationDecoder(flatland);
  const d = pd.decode('aba');
  assert.equal(d.length, 3);
  assert.equal(d[0], d[2]);
  assert.notEqual(d[0], d[1]);
  assert.ok(['ded', 'did', 'ece', 'ele', 'eme', 'ere', 'eve', 'eye', 'iti', 'mom', 'ses', 'tat', 'tit', 'sas', 'tot'].includes(d), d);
  // a longer ciphertext: the decoding is a one-to-one map of the letters
  const cipher = 'xyz zyx';
  const plain = pd.decode(cipher);
  assert.equal(new Set(plain.replace(' ', '')).size, 3);
  assert.equal(plain[0], plain[6]);
});

test('HITS: hubs and authorities of a small web', () => {
  const html = 'A man is a male human. Like most other male mammals, a man inherits an X from his mom and a Y from his dad.';
  const html2 = 'a mom and a dad';
  const index = new Map([
    ['A', new Page('A', ['B', 'C', 'E'], ['D'])], ['B', new Page('B', ['E'], ['A', 'C', 'D'])],
    ['C', new Page('C', ['B', 'E'], ['A', 'D'])], ['D', new Page('D', ['A', 'B', 'C', 'E'], [])],
    ['E', new Page('E', [], ['A', 'B', 'C', 'D', 'F'])], ['F', new Page('F', ['E'], [])]]);
  const content = new Map([['A', html], ['B', html2], ['C', html], ['D', html2], ['E', html], ['F', html2]]);
  assert.deepEqual([...relevantPages('his dad', index, content).keys()], ['A', 'C', 'E']);
  assert.deepEqual([...expandPages(new Map([['F', index.get('F')]]), index).keys()].sort(), ['E', 'F']);
  const pages = HITS('inherit', index, content);
  const best = (f) => [...pages.values()].reduce((a, b) => (f(b) > f(a) ? b : a)).address;
  assert.equal(best((p) => p.authority), 'D');
  assert.equal(best((p) => p.hub), 'E');
  const norm = (f) => [...pages.values()].reduce((s, p) => s + f(p) ** 2, 0);
  assert.ok(Math.abs(norm((p) => p.hub) - 1) < 1e-9 && Math.abs(norm((p) => p.authority) - 1) < 1e-9);
});

test('HITS edge cases: no relevant page, a single page without links', () => {
  const index = new Map([['A', new Page('A')]]);
  const content = new Map([['A', 'a lonely page']]);
  assert.equal(HITS('wumpus', index, content).size, 0);
  const pages = HITS('lonely', index, content);
  assert.deepEqual([...pages.keys()], ['A']);
  assert.deepEqual([pages.get('A').hub, pages.get('A').authority], [0, 0]);
});

test('Grammar: rules, lexicon and random sentences', () => {
  assert.deepEqual(Rules({ A: 'B C | D E', B: 'E | a | b c' }), { A: [['B', 'C'], ['D', 'E']], B: [['E'], ['a'], ['b', 'c']] });
  assert.deepEqual(Lexicon({ Article: 'the | a | an' }), { Article: ['the', 'a', 'an'] });
  const g = new Grammar('Simplegram', Rules({ S: 'Article | More | Pronoun', More: 'Article Pronoun | Pronoun Pronoun' }),
    Lexicon({ Article: 'the | a | an', Pronoun: 'i | you | he' }));
  assert.deepEqual(g.rewritesFor('More'), [['Article', 'Pronoun'], ['Pronoun', 'Pronoun']]);
  assert.ok(g.isa('the', 'Article') && !g.isa('the', 'Pronoun'));
  const rng = mulberry32(2);
  for (let i = 0; i < 10; i++) {
    for (const t of g.generateRandom('S', rng).split(' ')) assert.ok(['the', 'a', 'an', 'i', 'you', 'he'].includes(t));
  }
  assert.ok(E0.isa('wumpus', 'Noun') && E0.isa('east', 'Adverb'));
});

test('Probabilistic-Grammar: probabilities of rules and sentences', () => {
  assert.deepEqual(ProbRules({ A: 'B C [0.3] | D E [0.7]' }), { A: [[['B', 'C'], 0.3], [['D', 'E'], 0.7]] });
  assert.deepEqual(ProbLexicon({ Article: 'the [0.5] | a [0.25] | an [0.25]' }), { Article: [['the', 0.5], ['a', 0.25], ['an', 0.25]] });
  const g = new ProbGrammar('Simplegram', ProbRules({ S: 'Verb [0.5] | More [0.5]', More: 'Pronoun Verb [1]' }),
    ProbLexicon({ Verb: 'am [0.5] | are [0.5]', Pronoun: 'i [1]' }));
  const [sentence, p] = g.generateRandom('S', mulberry32(3));
  assert.ok((sentence.split(' ').length === 1 && p === 0.25) || (sentence.split(' ').length === 2 && p === 0.25));
  assert.ok(E_Prob_Chomsky.cnfRules().every((r) => r.length === 4));
  assert.ok(E_Prob_Chomsky.isa('robot', 'Noun'));
});

test('CYK-PARSE: the most probable parse of each span', () => {
  const P = CYKParse(['the', 'robot', 'is', 'good'], E_Prob_Chomsky);
  assert.ok(Math.abs(P.get('NP,0,2') - 0.6 * 0.5 * 0.4) < 1e-12);
  assert.ok(Math.abs(P.get('VP,2,2') - 0.5 * 0.5 * 0.5) < 1e-12);
  assert.ok(Math.abs(P.get('S,0,4') - 0.12 * 0.125) < 1e-12);
  assert.equal(P.get('S,0,3'), undefined);
  const P2 = CYKParse(['astronomers', 'saw', 'stars'], E_Prob_Chomsky_);
  assert.ok(Math.abs(P2.get('NP,0,2') - 0.6 * 0.18 * 0.5) < 1e-12);
  assert.deepEqual([...subspan(3)].slice(0, 4), [[1, 1, 2], [2, 2, 3], [1, 1, 3], [1, 2, 3]]);
});

test('insideProbability: the probability of a sentence summed over its parses (Section 23.3)', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) <= 1e-12, `${a} != ${b}`);
  // a sentence with one parse tree: the inside probability is that of CYKParse
  const ws = ['the', 'robot', 'is', 'good'];
  near(insideProbability(ws, E_Prob_Chomsky), CYKParse(ws, E_Prob_Chomsky).get('S,0,4'));
  near(insideProbability(ws, E_Prob_Chomsky), 1 * (0.6 * 0.5 * 0.4) * (0.5 * 0.5 * 0.5));
  // a grammar that is not in CNF is converted first: "he is" has the only parse
  // S -> NP VP, NP -> Pronoun, VP -> Verb
  near(insideProbability(['he', 'is'], E_Prob), 0.6 * (0.2 * 0.3) * (0.3 * 0.5));
  // the PP attaches to the VP or to the NP: the probability is the sum of the two trees
  const he = 0.2 * 0.3, is = 0.3 * 0.5, theRobot = 0.15 * 0.5 * 0.4;
  const pp = 1 * 0.3 * (0.15 * 0.5 * 0.2);
  const vpAttachment = 0.15 * (0.2 * is * theRobot) * pp;
  const npAttachment = 0.2 * is * (0.15 * theRobot * pp);
  near(insideProbability('he is the robot in the fence'.split(' '), E_Prob), 0.6 * he * (vpAttachment + npAttachment));
  // a sentence the grammar does not generate
  assert.equal(insideProbability(['is', 'he'], E_Prob), 0);
});

test('SENTENCE-TREE: the treebank tree with its traces', () => {
  assert.equal(treeWords(sentenceTree).join(' '), "Her eyes were glazed as if she did n't hear or even see him .");
  assert.deepEqual(treeTraces(sentenceTree), { 1: ['him'], 2: ['Her', 'eyes'] });
  assert.equal(sentenceTree.root, 'S');
  const t = parseTreebank('(S (NP I) (VP saw (NP it)))');
  assert.deepEqual(treeWords(t), ['I', 'saw', 'it']);
  assert.deepEqual(treeTraces(t), {});
});

test('Chart-Parse: one parse of E0, two of an ambiguous sentence', () => {
  const chart = new Chart(E0);
  const parses = chart.parses('the stench is in 2 2');
  assert.equal(parses.length, 1);
  assert.equal(parses[0][1], 6);
  assert.equal(new Chart(E_).parses('the man saw the table').length, 1);
  assert.equal(new Chart(E_).parses('the man saw').length, 0);
  // the prepositional phrase can modify "the wumpus" or "see"
  assert.equal(new Chart(E0).parses('I see the wumpus in 2 2').length, 2);
});

test('Parsing-As-Search: A* and beam search recognize sentences', () => {
  assert.equal(astarSearchParsing(['the', 'wumpus', 'is', 'smelly'], E0), 'S');
  assert.equal(beamSearchParsing(['the', 'wumpus', 'is', 'smelly'], E0), 'S');
  assert.equal(astarSearchParsing(['the', 'is', 'wupus', 'smelly'], E0), false);
  assert.equal(beamSearchParsing(['the', 'is', 'wupus', 'smelly'], E0), false);
});

test('edge cases: empty text, one word, the empty string in grammars', () => {
  assert.deepEqual(words(''), []);
  assert.equal(canonicalize('  '), '');
  assert.deepEqual(bigrams('a'), []);
  assert.equal(rot13(rot13('Hello')), 'Hello');
  assert.equal(shiftEncode('abc', 0), 'abc');
  const [seg] = viterbiSegment('', new UnigramWordModel(words('a b')));
  assert.deepEqual(seg, []);
  assert.deepEqual(Rules({ A: 'B | ' }), { A: [['B'], []] });
  const g = new Grammar('eps', Rules({ S: 'A B', B: ' | C' }), Lexicon({ A: 'a', C: 'c' }));
  assert.equal(new Chart(g).parses('a').length, 1);
  assert.equal(new Chart(g).parses('a c').length, 1);
  assert.equal(new Chart(g).parses('c').length, 0);
  assert.equal(new Chart(E_).parses('table').length, 0);
  assert.equal(CYKParse([], E_Prob_Chomsky).size, 0);
});

test('toCnfGrammar: Chomsky normal form keeps the sentences and their probabilities (Exercise 23.10)', () => {
  const cnf = toCnfGrammar(E_Prob);
  for (const [lhs, alts] of Object.entries(cnf.rules)) {
    assert.ok(alts.every(([rhs]) => rhs.length === 2));
    // the probabilities of the rules and words of each symbol still sum to 1
    const total = alts.reduce((a, [, p]) => a + p, 0) + (cnf.lexicon[lhs] ?? []).reduce((a, [, p]) => a + p, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, lhs);
  }
  assert.ok(!Object.values(cnf.rules).some((alts) => alts.some(([rhs]) => rhs.includes('S'))));
  // NP -> Pronoun [0.2], Pronoun -> you [0.4]: NP -> you [0.08]
  assert.ok(Math.abs(Object.fromEntries(cnf.lexicon.NP).you - 0.08) < 1e-12);
  // S -> NP VP [0.6], NP -> you, VP -> is [0.3 * 0.5]
  assert.ok(Math.abs(CYKParse(['you', 'is'], cnf).get('S,0,2') - 0.6 * 0.08 * 0.15) < 1e-12);
  // a word inside a longer right-hand side gets a symbol of its own
  const g = toCnfGrammar(new Grammar('G', Rules({ S: 'NP likes NP' }), Lexicon({ NP: 'John | Mary' })));
  assert.deepEqual(g.lexicon.W_likes, ['likes']);
  assert.deepEqual(g.rules.S, [['NP', 'W_likes_NP']]);
  assert.deepEqual(g.rules.W_likes_NP, [['W_likes', 'NP']]);
  assert.ok(new Chart(g).parses('John likes Mary').length && !new Chart(g).parses('John Mary').length);
  assert.throws(() => toCnfGrammar(new ProbGrammar('loop', ProbRules({ S: 'A [1]', A: 'B [0.5] | x [0.5]', B: 'A [1]' }),
    ProbLexicon({ A: 'x [1]' }))));
});

test('n-gram and segmentation edge cases: no text, one word, unknown words', () => {
  // nothing observed: every probability is 0, and no context has successors
  for (const model of [new NgramWordModel(2, []), new NgramCharModel(2, []), new UnigramWordModel([])]) {
    assert.equal(model.get('a'), 0);
  }
  // fewer words (or characters) than n give no n-grams
  const short = new NgramWordModel(3, ['just', 'two']);
  assert.equal(short.nObs, 0);
  assert.equal(short.condProb.size, 0);
  const chars = new NgramCharModel(3, ['a']); // ' a' is shorter than 3
  assert.equal(chars.nObs, 0);
  // a single word: its unigram has probability 1, an unseen one 0, an unseen context no successors
  const one = new UnigramWordModel(['hello']);
  assert.equal(one.get('hello'), 1);
  assert.equal(one.get('world'), 0);
  const pairs = new NgramWordModel(2, ['a', 'b']);
  assert.equal(pairs.cond(['b']), undefined);
  assert.equal(pairs.cond(['a']).get('b'), 1);
  assert.equal(new NgramCharModel(2, ['ab']).cond(['z']), undefined);
  // segmentation of a single known word, and of letters no word explains (probability 0, still covered)
  const P = new UnigramWordModel(['it', 'is', 'it']);
  assert.deepEqual(viterbiSegment('it', P), [['it'], 2 / 3]);
  const [ws, p] = viterbiSegment('xyz', P);
  assert.equal(ws.join(''), 'xyz');
  assert.equal(p, 0);
  assert.deepEqual(viterbiSegment('', P), [[], 1]);
});

test('IR and decoder edge cases: empty index, no results asked, empty and one-letter texts', () => {
  const empty = new IRSystem();
  assert.deepEqual(empty.query('anything'), []);
  const ir = new IRSystem();
  ir.indexDocument('Learning\nlearning from examples', 'a');
  ir.indexDocument('Search\nsearch and learning', 'b');
  assert.deepEqual(ir.query('learning', 0), []);
  assert.equal(ir.query('learning').length, 2);
  assert.deepEqual(ir.query('the of a'), []);
  const training = 'the quick brown fox jumps over the lazy dog and the dog sleeps';
  assert.equal(new ShiftDecoder(training).decode(''), '');
  assert.equal(new PermutationDecoder(training).decode(''), '');
  // a one-letter text maps to some single letter
  assert.match(new PermutationDecoder(training).decode('q'), /^[a-z]$/);
});

test('grammar and parsing edge cases: unknown words and categories, no words, one word, no parse', () => {
  assert.deepEqual(E0.rewritesFor('Zorp'), []);
  assert.equal(E0.isa('zorp', 'Noun'), false);
  assert.deepEqual(E_Prob_Chomsky.rewritesFor('Zorp'), []);
  assert.equal(E_Prob_Chomsky.categories.get('zorp'), undefined);
  // a word not in the lexicon has no category: no chart parse, no CYK entry
  const chart = new Chart(E0);
  assert.deepEqual(chart.parses(['the', 'zorp', 'smells']), []);
  assert.deepEqual(chart.parses([]), []);
  assert.equal(CYKParse(['zorp'], E_Prob_Chomsky).size, 0);
  // one word gets only its categories, two articles span nothing
  const single = CYKParse(['robot'], E_Prob_Chomsky);
  assert.deepEqual([...single], [['Noun,0,1', 0.4]]);
  const P = CYKParse(['the', 'the'], E_Prob_Chomsky);
  assert.equal([...P.keys()].filter((k) => k.endsWith(',0,2')).length, 0);
  // rules of probability 1: the only derivation has probability 1
  const sure = new ProbGrammar('sure', ProbRules({ S: 'Verb [1]' }), ProbLexicon({ Verb: 'go [1]' }));
  assert.deepEqual(sure.generateRandom('S', mulberry32(1)), ['go', 1]);
  // parsing as search: no words are no sentence, one word that is a sentence is parsed
  const tiny = new Grammar('tiny', Rules({ S: 'Verb' }), Lexicon({ Verb: 'go' }));
  for (const parse of [astarSearchParsing, beamSearchParsing]) {
    assert.equal(parse([], tiny), false);
    assert.equal(parse(['go'], tiny), 'S');
    assert.equal(parse(['stop'], tiny), false);
  }
  // a tree of one word, and no tree at all
  assert.deepEqual(treeWords(parseTreebank('(NP it)')), ['it']);
  assert.throws(() => parseTreebank(''), /a tree starts with/);
});
