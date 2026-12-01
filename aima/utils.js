// Utilities shared by the algorithms of the aima library.

/** Index of the largest key(x) among the elements of xs (the first one on ties). */
export function argmax(xs, key = (x) => x) {
  let best, bestKey = -Infinity;
  for (const x of xs) {
    const k = key(x);
    if (best === undefined || k > bestKey) { best = x; bestKey = k; }
  }
  return best;
}

/** The element of xs with the smallest key(x) (the first one on ties). */
export function argmin(xs, key = (x) => x) {
  return argmax(xs, (x) => -key(x));
}

/** A FIFO queue. */
export class FIFOQueue {
  constructor(items = []) { this.items = [...items]; this.head = 0; }
  get length() { return this.items.length - this.head; }
  push(x) { this.items.push(x); }
  pop() { return this.items[this.head++]; }
}

/** A priority queue ordered by key(x), smallest first, FIFO on ties. */
export class PriorityQueue {
  constructor(key = (x) => x) { this.key = key; this.heap = []; this.count = 0; }
  get length() { return this.heap.length; }
  push(x) {
    const h = this.heap; h.push([this.key(x), this.count++, x]);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(h[p], h[i])) break;
      [h[p], h[i]] = [h[i], h[p]]; i = p;
    }
  }
  pop() {
    const h = this.heap, top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && less(h[l], h[m])) m = l;
        if (r < h.length && less(h[r], h[m])) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]]; i = m;
      }
    }
    return top[2];
  }
}

function less(a, b) { return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]); }
