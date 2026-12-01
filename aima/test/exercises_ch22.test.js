import { test } from 'node:test';
import assert from 'node:assert/strict';
import { words, UnigramWordModel, NgramWordModel, NgramCharModel, viterbiSegment } from '../nlp.js';
import { openData, mulberry32, DataSet, NaiveBayesLearner, PluralityLearner, errRatio } from '../learning.js';

const flatland = words(openData('EN-text/flatland.txt'));

// 22-Natural-Language-Processing/ex_1
test('ch22_ex1: n-gram counts, generated text and training perplexity', () => {
  const ws = flatland.slice(0, 3000);
  const P1 = new UnigramWordModel(ws), P2 = new NgramWordModel(2, ws), P3 = new NgramWordModel(3, ws);
  assert.equal(P1.nObs, ws.length);
  assert.equal(P2.nObs, ws.length - 1);
  assert.equal(P3.nObs, ws.length - 2);
  const vocab = new Set(ws), rng = mulberry32(22);
  for (const P of [P1, P2, P3]) assert.ok(P.samples(20, rng).split(' ').every((w) => vocab.has(w)));
  // perplexity of the training words from the third on
  const perplexity = (p) => {
    let s = 0;
    for (let i = 2; i < ws.length; i++) s += Math.log(p(i));
    return Math.exp(-s / (ws.length - 2));
  };
  const pp1 = perplexity((i) => P1.get(ws[i]));
  const pp2 = perplexity((i) => P2.cond([ws[i - 1]]).get(ws[i]));
  const pp3 = perplexity((i) => P3.cond([ws[i - 2], ws[i - 1]]).get(ws[i]));
  assert.ok(pp1 > pp2 && pp2 > pp3, `${pp1} ${pp2} ${pp3}`);
});

// 22-Natural-Language-Processing/ex_2
test('ch22_ex2: segmenting a URL into words of the vocabulary', () => {
  const P = new UnigramWordModel(flatland), url = 'thesquareandthecircleinspace';
  const [segments, p] = viterbiSegment(url, P);
  assert.equal(segments.join(''), url);
  assert.ok(p > 0);
  assert.ok(segments.every((w) => P.count(w) > 0));
  assert.deepEqual(segments, ['the', 'square', 'and', 'the', 'circle', 'in', 'space']);  // as in the community answer, with the five novels and essays of EN-text
  const all = new UnigramWordModel(['flatland', 'pride', 'sense', 'federalist', 'zola'].flatMap((name) => words(openData(`EN-text/${name}.txt`))));
  const expected = {
    thelongestlistofthelongeststuffatthelongestdomainnameatlonglast: 'the longest list of the longest stuff at the longest domain name at long last',
    itisatruthuniversallyacknowledged: 'it is a truth universally acknowledged',
    wheninthecourseofhumanevents: 'when in the course of human events',
    choosespain: 'choose spain',
  };
  for (const [text, segmented] of Object.entries(expected)) assert.equal(viterbiSegment(text, all)[0].join(' '), segmented);
});

// 22-Natural-Language-Processing/ex_3
test('ch22_ex3: rank-frequency is nonincreasing and Zipf fits with the least-squares alpha', () => {
  const top = new UnigramWordModel(flatland).top(200).map(([c]) => c);
  for (let i = 1; i < top.length; i++) assert.ok(top[i] <= top[i - 1]);
  // log f = c - alpha log r by least squares
  const xs = top.map((_, r) => Math.log(r + 1)), ys = top.map(Math.log), n = xs.length;
  const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  const alpha = -xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const sse = (a) => { const c = my + a * mx; return xs.reduce((s, x, i) => s + (ys[i] - (c - a * x)) ** 2, 0); };
  assert.ok(alpha > 0.5 && alpha < 1.5, String(alpha));
  for (const d of [-0.2, -0.05, 0.05, 0.2]) assert.ok(sse(alpha) < sse(alpha + d));
});

// The log probability of a text under a letter-bigram model with add-one smoothing
function letterLogProb(model, ws) {
  let s = 0;
  for (const w of ws) {
    const text = ' ' + w;
    for (let i = 1; i < text.length; i++) {
      const dist = model.cond([text[i - 1]]);
      const count = dist ? dist.count(text[i]) : 0, total = dist ? dist.nObs : 0;
      s += Math.log((count + 1) / (total + 37));
    }
  }
  return s;
}

// 22-Natural-Language-Processing/ex_4
test('ch22_ex4: letter-bigram models tell two authors apart', () => {
  const zola = words(openData('EN-text/zola.txt')).slice(500);
  const authors = [flatland, zola];
  const models = authors.map((ws) => new NgramCharModel(2, ws.slice(0, 10000)));
  for (const [a, ws] of authors.entries()) {
    for (let k = 0; k < 3; k++) {
      const held = ws.slice(12000 + 1000 * k, 12500 + 1000 * k);
      const scores = models.map((m) => letterLogProb(m, held));
      assert.equal(scores.indexOf(Math.max(...scores)), a);
    }
  }
});

// 22-Natural-Language-Processing/ex_5
test('ch22_ex5: naive Bayes spam filtering beats the majority baseline', () => {
  const spam = ['win money now', 'cheap money offer', 'win a free prize now', 'free offer click now', 'cheap prize win',
    'click for free money', 'limited offer win cash', 'cash prize click'];
  const ham = ['meeting at noon tomorrow', 'lunch with the team', 'project report attached', 'see you at the meeting',
    'notes from the project meeting', 'the report is ready', 'team lunch at noon', 'call me about the report',
    'agenda for tomorrow', 'draft of the project notes'];
  const vocab = [...new Set([...spam, ...ham].flatMap(words))].sort();
  const row = (text, label) => [...vocab.map((w) => (words(text).includes(w) ? 1 : 0)), label];
  const train = [...spam.slice(0, 6).map((t) => row(t, 'spam')), ...ham.slice(0, 8).map((t) => row(t, 'ham'))];
  const testSet = [...spam.slice(6).map((t) => row(t, 'spam')), ...ham.slice(8).map((t) => row(t, 'ham')),
    row('free cash now', 'spam'), row('report for the team meeting', 'ham')];
  const values = [...vocab.map(() => [0, 1]), ['spam', 'ham']];
  const data = new DataSet({ examples: train, target: vocab.length, values });
  const nbErr = errRatio(NaiveBayesLearner(data, false), data, testSet);
  const baseErr = errRatio(PluralityLearner(data), data, testSet);
  assert.ok(nbErr < baseErr, `${nbErr} ${baseErr}`);
});
