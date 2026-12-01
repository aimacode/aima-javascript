import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argmax, argmin, FIFOQueue, PriorityQueue } from '../utils.js';

test('argmax and argmin', () => {
  assert.equal(argmax(['a', 'bbb', 'cc'], (s) => s.length), 'bbb');
  assert.equal(argmin([3, 1, 2]), 1);
});

test('FIFOQueue', () => {
  const q = new FIFOQueue([1, 2]);
  q.push(3);
  assert.deepEqual([q.pop(), q.pop(), q.pop()], [1, 2, 3]);
  assert.equal(q.length, 0);
});

test('PriorityQueue pops the smallest key first, FIFO on ties', () => {
  const q = new PriorityQueue((x) => x.k);
  for (const x of [{ k: 3, n: 'a' }, { k: 1, n: 'b' }, { k: 3, n: 'c' }, { k: 2, n: 'd' }]) q.push(x);
  assert.deepEqual([q.pop(), q.pop(), q.pop(), q.pop()].map((x) => x.n), ['b', 'd', 'a', 'c']);
});

test('utils edge cases: empty input, ties, a single element', () => {
  assert.equal(argmax([]), undefined);
  assert.equal(argmin([]), undefined);
  assert.equal(argmax(['ab', 'cd', 'e'], (s) => s.length), 'ab');
  assert.equal(argmin(['ab', 'c', 'd'], (s) => s.length), 'c');
  assert.equal(argmax([-Infinity]), -Infinity);
  assert.equal(new FIFOQueue().length, 0);
  const q = new PriorityQueue();
  assert.equal(q.length, 0);
  q.push(7);
  assert.equal(q.pop(), 7);
  assert.equal(q.length, 0);
  assert.throws(() => q.pop());
});
