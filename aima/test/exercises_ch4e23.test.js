import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CountingProbDist } from '../learning.js';

const close = (x, y, tol = 1e-12) => Math.abs(x - y) <= tol;

// 4e/23/LPCS
test('ch4e23_ex1: add-alpha smoothing of the unigram counts', () => {
  const corpus = 'the cat sat on the mat and the dog sat on the log'.split(' ');
  const vocabulary = [...new Set([...corpus, 'bird', 'tree'])];
  const N = corpus.length, d = vocabulary.length;
  const count = (w) => corpus.filter((x) => x === w).length;
  for (const alpha of [0, 1, 2, 5]) {
    const dist = new CountingProbDist([], alpha);
    for (const w of vocabulary) dist.smoothFor(w);
    for (const w of corpus) dist.add(w);
    // CountingProbDist with default alpha gives (x_w + alpha) / (N + alpha d)
    for (const w of vocabulary) assert.ok(close(dist.get(w), (count(w) + alpha) / (N + alpha * d)));
  }
  // a larger alpha moves every estimate towards the uniform 1 / d
  for (const w of vocabulary) {
    const gaps = [0, 1, 2, 5, 100].map((a) => Math.abs((count(w) + a) / (N + a * d) - 1 / d));
    assert.ok(gaps.every((x, i) => i === 0 || gaps[i - 1] >= x));
  }
});
