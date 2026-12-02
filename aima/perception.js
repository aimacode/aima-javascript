// Computer vision (chapter 25): edge detection, optical flow, segmentation, histograms
// of oriented gradients and ROI pooling. Images are arrays of rows of numbers.

const zeros = (h, w) => Array.from({ length: h }, () => new Array(w).fill(0));
const rows = (img) => img.length, cols = (img) => img[0].length;

/** Rescale the values of an array (or an image) linearly to the range [min, max]. */
export function arrayNormalization(array, rangeMin, rangeMax) {
  const flat = array.flat(), lo = Math.min(...flat), hi = Math.max(...flat) - lo;
  // a constant array has no range: every value goes to rangeMin
  const f = (v) => (hi === 0 ? rangeMin : ((v - lo) * (rangeMax - rangeMin)) / hi + rangeMin);
  return array.map((v) => (Array.isArray(v) ? v.map(f) : f(v)));
}

/**
 * The 2D convolution of the image with the kernel of equation (21.8) along both dimensions, i.e.,
 * z_{i,j} = sum_{a,b} k_{a,b} x_{a+i-(kh+1)/2, b+j-(kw+1)/2} for a kernel of kh rows and kw columns, with
 * the conventions of conv1D in deep_learning.js: the kernel is not flipped, the image is padded with
 * zeros, the result has the size of the image, and the extra element of an even side of the kernel lies
 * below and to the right.
 */
export function convolve2d(image, kernel) {
  const H = rows(image), W = cols(image), kh = rows(kernel), kw = cols(kernel);
  const top = Math.floor((kh - 1) / 2), left = Math.floor((kw - 1) / 2), out = zeros(H, W);
  for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
    for (let a = 0; a < kh; a++) for (let b = 0; b < kw; b++) {
      const r = i + a - top, c = j + b - left;
      if (r >= 0 && r < H && c >= 0 && c < W) out[i][j] += kernel[a][b] * image[r][c];
    }
  }
  return out;
}

// the full 2D convolution (the kernel flipped), of size (H + kh - 1) x (W + kw - 1), which builds the
// derivatives of a Gaussian
function fullConvolution2d(image, kernel) {
  const H = rows(image), W = cols(image), kh = rows(kernel), kw = cols(kernel);
  const full = zeros(H + kh - 1, W + kw - 1);
  for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
    for (let a = 0; a < kh; a++) for (let b = 0; b < kw; b++) full[i + a][j + b] += image[i][j] * kernel[a][b];
  }
  return full;
}

const add = (A, B) => A.map((row, i) => row.map((v, j) => v + B[i][j]));

/** A size x size Gaussian kernel with standard deviation sigma, normalized to sum 1. */
export function gaussianKernel2D(size = 3, sigma = 0.5) {
  const lo = Math.floor(-size / 2) + 1, g = [];
  for (let x = lo; x < lo + size; x++) {
    g.push([]);
    for (let y = lo; y < lo + size; y++) g[g.length - 1].push(Math.exp(-(x * x + y * y) / (2 * sigma * sigma)));
  }
  const s = g.flat().reduce((a, b) => a + b, 0);
  return g.map((row) => row.map((v) => v / s));
}

/** [Section 25.3.1] Edges as the sum of the horizontal and vertical finite differences, scaled to [0, 255]. */
export function gradientEdgeDetector(image) {
  const y = convolve2d(image, [[1, -1]]), x = convolve2d(image, [[1], [-1]]);
  return arrayNormalization(add(x, y), 0, 255);
}

/** [Section 25.3.1] Edges by convolution with the derivatives of a Gaussian, scaled to [0, 255]. */
export function gaussianDerivativeEdgeDetector(image) {
  const g = gaussianKernel2D();
  const xFilter = fullConvolution2d(g, [[1, -1]]), yFilter = fullConvolution2d(g, [[1], [-1]]);
  return arrayNormalization(add(convolve2d(image, xFilter), convolve2d(image, yFilter)), 0, 255);
}

/** [Section 25.3.1] Edges by the Laplacian filter, scaled to [0, 255]. */
export function laplacianEdgeDetector(image) {
  return arrayNormalization(convolve2d(image, [[0, -1, 0], [-1, 4, -1], [0, -1, 0]]), 0, 255);
}

function gradient(image) {
  const H = rows(image), W = cols(image), gy = zeros(H, W), gx = zeros(H, W);
  const d = (get, n, i) => (n === 1 ? 0 : i === 0 ? get(1) - get(0) : i === n - 1 ? get(n - 1) - get(n - 2) : (get(i + 1) - get(i - 1)) / 2);
  for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
    gy[i][j] = d((k) => image[k][j], H, i);
    gx[i][j] = d((k) => image[i][k], W, j);
  }
  return [gy, gx];
}

/**
 * Histogram of oriented gradients (Dalal and Triggs, 2005): per cell of cellSize x cellSize
 * pixels, a histogram of the unsigned gradient orientations weighted by magnitude;
 * blocks of blockSize x blockSize cells L2-normalized and concatenated.
 */
export function hog(image, cellSize = 8, bins = 9, blockSize = 2) {
  if (Array.isArray(image[0][0])) image = image.map((row) => row.map((px) => px.reduce((a, b) => a + b, 0) / px.length));
  const [gy, gx] = gradient(image);
  const cy = Math.floor(rows(image) / cellSize), cx = Math.floor(cols(image) / cellSize), width = 180 / bins;
  const hist = Array.from({ length: cy }, () => Array.from({ length: cx }, () => new Array(bins).fill(0)));
  for (let i = 0; i < cy * cellSize; i++) for (let j = 0; j < cx * cellSize; j++) {
    const mag = Math.hypot(gx[i][j], gy[i][j]);
    const angle = (((Math.atan2(gy[i][j], gx[i][j]) * 180) / Math.PI) % 180 + 180) % 180;
    hist[Math.floor(i / cellSize)][Math.floor(j / cellSize)][Math.floor(angle / width) % bins] += mag;
  }
  const features = [];
  for (let by = 0; by + blockSize <= cy; by++) for (let bx = 0; bx + blockSize <= cx; bx++) {
    const block = [];
    for (let a = 0; a < blockSize; a++) for (let b = 0; b < blockSize; b++) block.push(...hist[by + a][bx + b]);
    const norm = Math.sqrt(block.reduce((s, v) => s + v * v, 0) + 1e-10);
    features.push(...block.map((v) => v / norm));
  }
  return features.length ? features : hist.flat(2);
}

/**
 * [Section 25.3.3] Optical flow by the sum of squared differences: the shift [dx, dy] (with
 * wrap-around, |dx|, |dy| <= maxShift) of the second frame that best matches the first,
 * with its SSD.
 */
export function sumSquaredDifference(pic1, pic2, maxShift = 30) {
  const H = rows(pic1), W = cols(pic1);
  let best = [Infinity, Infinity], minSsd = Infinity;
  const mod = (a, n) => ((a % n) + n) % n;
  // 0 - maxShift, not -maxShift: no shift is [0, 0] and not [-0, -0]
  for (let dx = 0 - maxShift; dx <= maxShift; dx++) for (let dy = 0 - maxShift; dy <= maxShift; dy++) {
    let ssd = 0;
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) ssd += (pic1[i][j] - pic2[mod(i - dx, H)][mod(j - dy, W)]) ** 2;
    if (ssd < minSsd) { minSsd = ssd; best = [dx, dy]; }
  }
  return [best, minSsd];
}

/** A size x size picture with the given number of gray levels in nested squares from the top-left corner. */
export function genGrayScalePicture(size, level = 3) {
  const image = zeros(size, size);
  if (level === 1) return image;
  for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) {
    image[x][y] += Math.floor(250 / (level - 1)) * Math.floor((Math.max(x, y) * level) / size);
  }
  return image;
}

/** Pairs of half discs of size initScale * (m + 1), m < scales, split along four directions. */
export function genDiscs(initScale, scales = 1) {
  const discs = [];
  for (let m = 0; m < scales; m++) {
    const scale = initScale * (m + 1), center = (scale - 1) / 2;
    const white = Array.from({ length: scale }, (_, i) => Array.from({ length: scale }, (_, j) =>
      ((i - center) ** 2 + (j - center) ** 2 <= center ** 2 ? 255 : 0)));
    const lower = white.map((row, i) => (i < Math.floor((scale - 1) / 2) ? row.map(() => 0) : [...row]));
    const upper = [...lower].reverse().map((row) => [...row].reverse());
    const T = (A) => A[0].map((_, j) => A.map((row) => row[j]));
    const tril = white.map((row, i) => row.map((v, j) => (j <= i ? v : 0)));
    const triu = white.map((row, i) => row.map((v, j) => (j >= i ? v : 0)));
    discs.push([lower, upper, T(lower), T(upper), tril, triu, [...tril].reverse(), [...triu].reverse()]);
  }
  return discs;
}

/**
 * [Section 25.3.4] Contours by pairs of half discs: a pixel is on a boundary when the two
 * halves of some pair, centred on it, see regions differing by more than the threshold.
 */
export function probabilityContourDetection(image, discs, threshold = 0) {
  const res = zeros(rows(image), cols(image)), step = discs[0].length;
  for (let x = 0; x + step <= rows(image); x++) for (let y = 0; y + step <= cols(image); y++) {
    let maxDiff = -Infinity;
    for (let d = 0; d < discs.length; d += 2) {
      let s1 = 0, s2 = 0;
      for (let a = 0; a < step; a++) for (let b = 0; b < step; b++) {
        s1 += image[x + a][y + b] * discs[d][a][b];
        s2 += image[x + a][y + b] * discs[d + 1][a][b];
      }
      maxDiff = Math.max(maxDiff, Math.abs(s1 - s2));
    }
    if (maxDiff > threshold) res[x + Math.floor(step / 2)][y + Math.floor(step / 2)] = 255;
  }
  return res;
}

/**
 * [Section 25.3.4] Segmentation by k-means clustering of the pixel values: each pixel is
 * replaced by the (truncated) centre of its cluster; the best of `attempts` random starts.
 */
export function groupContourDetection(image, clusterNum = 2, rng = Math.random, attempts = 10) {
  const px = image.flat().map((v) => (Array.isArray(v) ? v : [v]));
  const dist = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  let best = null;
  for (let t = 0; t < attempts; t++) {
    const distinct = [...new Map(px.map((p) => [String(p), p])).values()];
    for (let i = distinct.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [distinct[i], distinct[j]] = [distinct[j], distinct[i]]; }
    let centers = distinct.slice(0, clusterNum).map((c) => [...c]);
    let labels = [];
    for (let it = 0; it < 100; it++) {
      labels = px.map((p) => centers.reduce((bi, c, i) => (dist(p, c) < dist(p, centers[bi]) ? i : bi), 0));
      const next = centers.map((c, i) => {
        const members = px.filter((_, k) => labels[k] === i);
        return members.length ? c.map((_, f) => members.reduce((s, m) => s + m[f], 0) / members.length) : c;
      });
      const moved = next.some((c, i) => dist(c, centers[i]) > 0);
      centers = next;
      if (!moved) break;
    }
    const compactness = px.reduce((s, p, k) => s + dist(p, centers[labels[k]]), 0);
    if (!best || compactness < best.compactness) best = { compactness, centers, labels };
  }
  const W = cols(image), scalar = !Array.isArray(image[0][0]);
  return image.map((row, i) => row.map((_, j) => {
    const c = best.centers[best.labels[i * W + j]].map(Math.trunc);
    return scalar ? c[0] : c;
  }));
}

/** The graph of an image: each pixel 'x,y' linked to the pixel below and the one on its right (null past the border). */
export function imageToGraph(image) {
  const graph = {};
  for (let x = 0; x < rows(image); x++) for (let y = 0; y < cols(image); y++) {
    graph[`${x},${y}`] = [x + 1 < rows(image) ? [x + 1, y] : null, y + 1 < cols(image) ? [x, y + 1] : null];
  }
  return graph;
}

/** The weight of the edge between two pixels: 255 minus the difference of their values. */
export function generateEdgeWeight(image, v1, v2) {
  return 255 - Math.abs(image[v1[0]][v1[1]] - image[v2[0]][v2[1]]);
}

/** [Section 25.3.4] The graph of an image with edge capacities, for segmentation by minimum cut. */
export class Graph {
  constructor(image) {
    this.graph = imageToGraph(image);
    this.image = image;
    this.flow = {};
    for (const [s, ts] of Object.entries(this.graph)) {
      this.flow[s] = new Map();
      const sv = s.split(',').map(Number);
      for (const t of ts) if (t) this.flow[s].set(String(t), generateEdgeWeight(image, sv, t));
    }
  }

  /** Breadth-first search along edges of positive flow; the edges explored go into parent. */
  bfs(s, t, parent) {
    const queue = [String(s)], visited = new Set();
    while (queue.length) {
      const u = queue.shift();
      for (const node of this.graph[u]) {
        if (!node) continue;
        const k = String(node);
        if (!visited.has(k) && this.flow[u].get(k) > 0) { queue.push(k); visited.add(k); parent.push([u, k]); }
      }
    }
    return visited.has(String(t));
  }

  /** The edges of a minimum cut between source and sink (as aima-python computes it). */
  minCut(source, sink) {
    let parent = [];
    while (this.bfs(source, sink, parent)) {
      const pathFlow = Math.min(...parent.map(([s, t]) => this.flow[s].get(t)));
      for (const m of Object.values(this.flow)) {
        for (const [t, f] of m) {
          const [tx, ty] = t.split(',').map(Number);
          if (tx <= sink[0] && ty <= sink[1]) m.set(t, f - pathFlow);
        }
      }
      parent = [];
    }
    const res = [];
    for (const [i, m] of Object.entries(this.flow)) {
      for (const [j, f] of m) {
        const a = i.split(',').map(Number), b = j.split(',').map(Number);
        if (f === 0 && generateEdgeWeight(this.image, a, b) > 0) res.push([a, b]);
      }
    }
    return res;
  }
}

/**
 * [Section 25.5] Region-of-interest pooling for one feature map of shape [height][width][channels]:
 * each roi [yMin, xMin, yMax, xMax] (fractions of the map) is divided into pooledHeight x
 * pooledWidth areas and each area is replaced by its maximum.
 */
export function poolRoi(featureMap, roi, pooledHeight, pooledWidth) {
  const H = featureMap.length, W = featureMap[0].length;
  const hStart = Math.trunc(H * roi[0]), wStart = Math.trunc(W * roi[1]);
  const hEnd = Math.trunc(H * roi[2]), wEnd = Math.trunc(W * roi[3]);
  const rh = hEnd - hStart, rw = wEnd - wStart;
  const hStep = Math.floor(rh / pooledHeight), wStep = Math.floor(rw / pooledWidth);
  return Array.from({ length: pooledHeight }, (_, i) => Array.from({ length: pooledWidth }, (_, j) => {
    const r1 = i * hStep, c1 = j * wStep;
    const r2 = i + 1 < pooledHeight ? (i + 1) * hStep : rh, c2 = j + 1 < pooledWidth ? (j + 1) * wStep : rw;
    let m = -Infinity;
    for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) for (const v of featureMap[hStart + r][wStart + c]) m = Math.max(m, v);
    return m;
  }));
}

/** [Section 25.5] ROI pooling of several regions of interest of one feature map. */
export function poolRois(featureMap, rois, pooledHeight, pooledWidth) {
  return rois.map((roi) => poolRoi(featureMap, roi, pooledHeight, pooledWidth));
}
