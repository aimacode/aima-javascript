import { test } from 'node:test';
import assert from 'node:assert/strict';

// Exercise tests of chapter 24 (Perception).

// 24-Perception/ex_5
test('ch24_ex5: the disparity of a stereo pair and the depth error of one pixel', () => {
  const pixel = 0.1 / 512, f = 0.16, b = 1.0; // meters
  const disparityPixels = (Z) => (f * b) / Z / pixel, depth = (d) => (f * b) / (d * pixel);
  assert.equal(disparityPixels(16).toFixed(1), '51.2'); // as in the community answer
  assert.equal(((16 ** 2 * pixel) / (f * b)).toFixed(2), '0.31'); // as in the community answer
  assert.equal(depth(51.2 - 1).toFixed(2), '16.32'); // as in the community answer
  assert.equal(depth(1).toFixed(1), '819.2'); // as in the community answer
});

// 24-Perception/ex_8
test('ch24_ex8: the points of the bottle scene each camera sees, and their disparities', () => {
  // positions measured on the top view of the figure (bottle-stereo.svg)
  const cameras = { X: [50.8, 895.6], Y: [50.8, 520.8] };
  const points = { A: [1024.8, 862.2], B: [945.5, 704.5], C: [1026.9, 539.6], D: [2356.9, 1020.8], E: [2356.9, 367.3] };
  const center = [1149.5, 699.8], radius = 204;
  // the image coordinate with f = 1, positive toward the top of the figure
  const u = (camera, [x, y]) => { const [cx, cy] = cameras[camera]; return (y - cy) / (x - cx); };
  const bottleInterval = (camera) => {
    const [cx, cy] = cameras[camera], d = Math.hypot(center[0] - cx, center[1] - cy);
    const a = Math.atan2(center[1] - cy, center[0] - cx), h = Math.asin(radius / d);
    return [Math.tan(a - h), Math.tan(a + h)];
  };
  const hidden = (camera, name) => {
    const [lo, hi] = bottleInterval(camera);
    return 'DE'.includes(name) && lo < u(camera, points[name]) && u(camera, points[name]) < hi;
  };
  assert.deepEqual(Object.keys(points).filter((n) => hidden('X', n)), ['E']); // as in the community answer
  assert.deepEqual(Object.keys(points).filter((n) => hidden('Y', n)), ['D']); // as in the community answer
  assert.deepEqual([...'DABC'].map((n) => u('X', points[n]).toFixed(2)), ['0.05', '-0.03', '-0.21', '-0.36']); // as in the community answer
  assert.deepEqual([...'ABCE'].map((n) => u('Y', points[n]).toFixed(2)), ['0.35', '0.21', '0.02', '-0.07']); // as in the community answer
  const disparity = Object.fromEntries([...'ABC'].map((n) => [n, u('Y', points[n]) - u('X', points[n])]));
  assert.ok(disparity.A.toFixed(3) === '0.385' && disparity.C.toFixed(3) === '0.384'); // as in the community answer
  assert.ok(disparity.B.toFixed(2) === '0.42' && Object.keys(disparity).every((n) => disparity[n] <= disparity.B)); // as in the community answer
  assert.equal((disparity.B / disparity.A - 1).toFixed(2), '0.09'); // as in the community answer: 9% farther
  const baseline = cameras.X[1] - cameras.Y[1];
  assert.equal((baseline / (center[0] - cameras.X[0])).toFixed(2), '0.34'); // as in the community answer
});
