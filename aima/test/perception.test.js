import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrayNormalization, convolve2d, gradientEdgeDetector, gaussianDerivativeEdgeDetector, laplacianEdgeDetector,
  sumSquaredDifference, genGrayScalePicture, genDiscs, probabilityContourDetection, groupContourDetection,
  imageToGraph, generateEdgeWeight, Graph, poolRoi, poolRois, hog,
} from '../perception.js';
import { mulberry32 } from '../learning.js';

// a vertical step edge between columns 3 and 4
const stepImage = Array.from({ length: 8 }, () => Array.from({ length: 8 }, (_, j) => (j >= 4 ? 100 : 0)));
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('Edge-Detection: the step stands out of the uniform regions', () => {
  assert.deepEqual(arrayNormalization([1, 2, 3, 4, 5], 0, 1), [0, 0.25, 0.5, 0.75, 1]);
  // [Equation 21.8] the kernel is not flipped, and the extra column of [1, -1] lies to the right
  assert.deepEqual(convolve2d([[1, 2, 3]], [[1, -1]]), [[-1, -1, 3]]);
  assert.deepEqual(convolve2d([[1, 2, 3], [4, 5, 6]], [[1], [-1]]), [[-3, -3, -3], [4, 5, 6]]);
  assert.deepEqual(convolve2d([[1, 2]], [[1, 1, 1], [1, 1, 1], [1, 1, 1]]), [[3, 3]]);
  for (const detector of [gradientEdgeDetector, gaussianDerivativeEdgeDetector, laplacianEdgeDetector]) {
    const edges = detector(stepImage);
    assert.equal(edges.length, 8);
    assert.equal(Math.min(...edges.flat()), 0);
    assert.ok(close(Math.max(...edges.flat()), 255));
    // the uniform regions are compared at columns 1 and 5: from column 6 the 4 columns of the
    // derivative of a Gaussian, not flipped, reach the padding
    for (const row of edges.slice(2, 6)) {
      assert.ok(close(row[1], row[5]), detector.name);
      assert.ok(Math.max(Math.abs(row[3] - row[1]), Math.abs(row[4] - row[1])) > 60, detector.name);
    }
    const flat = detector(Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => 1 + (i === 0 && j === 0 ? 1 : 0))));
    const inner = [flat[3][3], flat[3][4], flat[4][3], flat[4][4]];
    assert.ok(inner.every((v) => close(v, inner[0])));
  }
});

test('Optical-Flow: SSD finds the shift between two frames', () => {
  const rng = mulberry32(1);
  const frame = Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => Math.floor(rng() * 256)));
  const mod = (a, n) => ((a % n) + n) % n;
  // the second frame is the first one moved by 2 rows down and 3 columns left
  const moved = frame.map((_, i) => frame[0].map((__, j) => frame[mod(i - 2, 12)][mod(j + 3, 12)]));
  assert.deepEqual(sumSquaredDifference(frame, frame, 5), [[0, 0], 0]);
  const [shift, ssd] = sumSquaredDifference(frame, moved, 5);
  assert.deepEqual(shift, [-2, 3]);
  assert.equal(ssd, 0);
});

test('Segmentation: half discs, k-means and the image graph', () => {
  assert.deepEqual(genGrayScalePicture(3, 3), [[0, 125, 250], [125, 125, 250], [250, 250, 250]]);
  assert.deepEqual(genGrayScalePicture(2, 2), [[0, 250], [250, 250]]);
  const discs = genDiscs(4, 1)[0];
  assert.equal(discs.length, 8);
  for (const image of [stepImage, stepImage.map((r) => r.map((v) => 100 - v))]) {
    const contours = probabilityContourDetection(image, discs);
    const marked = [];
    contours.forEach((row, i) => row.forEach((v, j) => { if (v === 255) marked.push([i, j]); }));
    assert.deepEqual([...new Set(marked.map(([, j]) => j))], [4]);
    for (let i = 2; i < 6; i++) assert.equal(contours[i][4], 255);
  }
  assert.ok(probabilityContourDetection(stepImage.map((r) => r.map(() => 50)), discs).flat().every((v) => v === 0));
  const triangle = Array.from({ length: 6 }, (_, x) => Array.from({ length: 6 }, (_, y) => (y > x ? 200 : 10)));
  assert.deepEqual(groupContourDetection(triangle, 2, mulberry32(2)), triangle);
  const levels = genGrayScalePicture(6, 3);
  assert.deepEqual(groupContourDetection(levels, 3, mulberry32(3)), levels);
  assert.deepEqual(imageToGraph([[0, 0, 0], [0, 0, 0]]), {
    '0,0': [[1, 0], [0, 1]], '0,1': [[1, 1], [0, 2]], '0,2': [[1, 2], null],
    '1,0': [null, [1, 1]], '1,1': [null, [1, 2]], '1,2': [null, null] });
  const gray = genGrayScalePicture(3);
  assert.equal(generateEdgeWeight(gray, [0, 0], [2, 2]), 5);
  assert.equal(generateEdgeWeight(gray, [1, 0], [0, 1]), 255);
  const g = new Graph(gray);
  assert.ok(!g.bfs([1, 1], [0, 0], []));
  const parents = [];
  assert.ok(g.bfs([0, 0], [2, 2], parents));
  assert.equal(parents.length, 8);
  assert.equal(new Graph(genGrayScalePicture(3, 2)).minCut([0, 0], [2, 2]).length, 4);
  assert.equal(new Graph(genGrayScalePicture(10, 2)).minCut([0, 0], [9, 9]).length, 10);
});

test('ROI-Pooling: the maximum of each area of each region', () => {
  const fm = Array.from({ length: 200 }, () => Array.from({ length: 100 }, () => [1]));
  fm[199][97][0] = 50;
  const [a, b] = poolRois(fm, [[0.5, 0.2, 0.7, 0.4], [0, 0, 1, 1]], 3, 7);
  assert.deepEqual(a, Array.from({ length: 3 }, () => new Array(7).fill(1)));
  assert.deepEqual(b, [[1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 50]]);
});

test('Histogram-Of-Oriented-Gradients of a vertical edge', () => {
  const image = Array.from({ length: 16 }, () => Array.from({ length: 16 }, (_, j) => (j >= 8 ? 255 : 0)));
  const features = hog(image, 8, 9, 2);
  assert.equal(features.length, 2 * 2 * 9);
  assert.ok(features.every(Number.isFinite));
  assert.ok(close(Math.hypot(...features), 1, 1e-3));
  // the gradients are horizontal: all the weight is in the first orientation bin
  const firstBins = features.filter((_, i) => i % 9 === 0).reduce((s, v) => s + v * v, 0);
  assert.ok(close(firstBins, 1, 1e-6));
});

test('edge cases: uniform images, a single pixel and no shift', () => {
  const flat = Array.from({ length: 6 }, () => new Array(6).fill(7));
  const edges = gradientEdgeDetector(flat);
  // away from the zero padding of the border there is no edge: the interior is at the bottom
  // of the [0, 255] range, and the corner, where both differences meet the padding, at the top
  // (the lower right one: the kernel [1, -1], not flipped, gives x[i][j] - x[i][j + 1])
  for (const detector of [gradientEdgeDetector, laplacianEdgeDetector]) {
    const response = detector(flat);
    assert.ok(response.slice(1, 5).flatMap((r) => r.slice(1, 5)).every((v) => v === 0));
  }
  assert.equal(edges[5][5], 255);
  // a single pixel has nothing to compare with: every detector gives 0
  for (const detector of [gradientEdgeDetector, gaussianDerivativeEdgeDetector, laplacianEdgeDetector]) {
    assert.deepEqual(detector([[5]]), [[0]]);
  }
  assert.deepEqual(arrayNormalization([[3, 3], [3, 3]], 0, 255), [[0, 0], [0, 0]]);
  assert.deepEqual(convolve2d([[5]], [[1]]), [[5]]);
  const pic = genGrayScalePicture(8, 3);
  assert.deepEqual(sumSquaredDifference(pic, pic, 0), [[0, 0], 0]);
  assert.equal(sumSquaredDifference(pic, pic, 2)[1], 0);
});

test('segmentation, HOG and ROI pooling edge cases: one pixel, uniform images, no regions', () => {
  // k-means on one pixel, or on an image of one value, keeps that value
  assert.deepEqual(groupContourDetection([[9]], 1, mulberry32(1)), [[9]]);
  assert.deepEqual(groupContourDetection([[4, 4], [4, 4]], 2, mulberry32(2)), [[4, 4], [4, 4]]);
  // a uniform image has no gradient: every HOG feature is 0
  const flat = Array.from({ length: 16 }, () => new Array(16).fill(100));
  const features = hog(flat);
  assert.equal(features.length, 36);
  assert.ok(features.every((v) => v === 0));
  // one pixel of one cell: a single histogram of 9 zero bins (no block of 2 x 2 cells fits)
  assert.deepEqual(hog([[3]], 1), new Array(9).fill(0));
  // a 1 x 1 feature map pooled to one value, and no region of interest at all
  assert.deepEqual(poolRoi([[[2, 7]]], [0, 0, 1, 1], 1, 1), [[7]]);
  assert.deepEqual(poolRois([[[2, 7]]], [], 1, 1), []);
});
