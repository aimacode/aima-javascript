import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mulberry32, DataSet, RestaurantDataSet, irisDataSet, parseCsv, openData, errRatio, gradeLearner,
  crossValidation, crossValidationWrapper, learningCurve, PluralityLearner, DecisionTreeLearner,
  DecisionListLearner, informationContent, NearestNeighborLearner, euclideanDistance, LinearLearner,
  LogisticLinearLearner, PerceptronLearner, BackPropagationLearner, NeuralNetLearner, network, findMaxNode,
  SVC, SVR, MultiClassLearner, rbfKernel, EnsembleLearner, weightedMode, weightedMajority, adaBoost,
  WeightedLearner, weightedReplicate, RandomForest, currentBestLearning, guessValue, versionSpaceLearning,
  minimalConsistentDet, FOILContainer, literal, CountingProbDist, NaiveBayesLearner, NaiveBayesContinuous,
  gaussian, gaussianMixtureEM, naiveBayesEM, HiddenMarkovModel, baumWelch, sequenceLogLikelihood,
} from '../learning.js';

const irisNumbers = () => {
  const iris = irisDataSet();
  iris.classesToNumbers(['setosa', 'versicolor', 'virginica']);
  return iris;
};

const irisTests = [
  [[5.0, 3.1, 0.9, 0.1], 0], [[5.1, 3.5, 1.0, 0.0], 0], [[4.9, 3.3, 1.1, 0.1], 0],
  [[6.0, 3.0, 4.0, 1.1], 1], [[6.1, 2.2, 3.5, 1.0], 1], [[5.9, 2.5, 3.3, 1.1], 1],
  [[7.5, 4.1, 6.2, 2.3], 2], [[7.3, 4.0, 6.1, 2.4], 2], [[7.0, 3.3, 6.1, 2.5], 2],
];

const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('DataSet: parsing, attributes, inputs and per-class statistics', () => {
  assert.deepEqual(parseCsv('1, 2, 3 \n\n 0, 2, na'), [[1, 2, 3], [0, 2, 'na']]);
  const iris = new DataSet({ name: 'iris', exclude: [3] });
  assert.deepEqual(iris.inputs, [0, 1, 2]);
  assert.deepEqual(iris.examples[0], [5.1, 3.5, 1.4, 0.2, 'setosa']);
  assert.equal(iris.examples.length, 150);
  const { means, deviations } = irisDataSet().findMeansAndDeviations();
  assert.equal(Math.round(means.setosa[0] * 1000) / 1000, 5.006);
  assert.equal(Math.round(means.virginica[0] * 1000) / 1000, 6.588);
  assert.equal(Math.round(deviations.versicolor[0] * 1000) / 1000, 0.516);
  const zoo = new DataSet({ name: 'zoo', target: 'type', exclude: ['name'],
    attrNames: 'name hair feathers eggs milk airborne aquatic predator toothed backbone breathes venomous fins legs tail domestic catsize type' });
  assert.equal(PluralityLearner(zoo)([]), 'mammal');
  assert.ok(!zoo.inputs.includes(0) && !zoo.inputs.includes(zoo.target));
});

test('Restaurant-Data: the 12 examples of the book', () => {
  const restaurant = RestaurantDataSet();
  assert.equal(restaurant.examples.length, 12);
  assert.equal(restaurant.inputs.length, 10);
  assert.equal(restaurant.attrNames[restaurant.target], 'Wait');
  assert.equal(restaurant.examples.filter((e) => e[restaurant.target] === 'Yes').length, 6);
  assert.deepEqual(restaurant.values[restaurant.attrNum('Patrons')], ['Some', 'Full', 'None']);
});

test('LEARN-DECISION-TREE: the restaurant tree tests Patrons, then Hungry', () => {
  assert.equal(informationContent([]), 0);
  assert.ok(close(informationContent([1.5, 2.5]), 0.954434, 1e-6));
  const restaurant = RestaurantDataSet();
  const tree = DecisionTreeLearner(restaurant);
  assert.equal(tree.attrName, 'Patrons');
  assert.equal(tree.branches.get('Full').attrName, 'Hungry');
  assert.equal(tree.branches.get('None').predict([]), 'No');
  assert.equal(tree.branches.get('Some').predict([]), 'Yes');
  assert.equal(errRatio(tree, restaurant), 0);
  const iris = irisDataSet();
  const dtl = DecisionTreeLearner(iris);
  assert.equal(dtl.predict([5, 3, 1, 0.1]), 'setosa');
  assert.equal(dtl.predict([6, 5, 3, 1.5]), 'versicolor');
  assert.equal(dtl.predict([7.5, 4, 6, 2]), 'virginica');
});

test('DECISION-LIST-LEARNING: a list consistent with the restaurant examples', () => {
  const restaurant = RestaurantDataSet();
  const dll = DecisionListLearner(restaurant);
  assert.equal(errRatio(dll, restaurant), 0);
  assert.deepEqual(dll.decisionList[dll.decisionList.length - 1][0], []);
  // the first test is a single literal selecting examples of one outcome only
  const [test0, outcome0] = dll.decisionList[0];
  assert.equal(test0.length, 1);
  const selected = restaurant.examples.filter((e) => e[test0[0][0]] === test0[0][1]);
  assert.ok(selected.length > 0 && selected.every((e) => e[restaurant.target] === outcome0));
});

test('K-Nearest-Neighbors on iris', () => {
  const iris = irisDataSet();
  iris.distance = euclideanDistance;
  const knn = NearestNeighborLearner(iris, 3);
  assert.equal(knn([5, 3, 1, 0.1]), 'setosa');
  assert.equal(knn([6, 2.8, 4.5, 1.4]), 'versicolor');
  assert.equal(knn([7.5, 4, 6, 2]), 'virginica');
});

test('Linear-Regression recovers y = 2x + 1', () => {
  const data = new DataSet({ examples: [0, 0.25, 0.5, 0.75, 1].map((x) => [x, 2 * x + 1]) });
  const h = LinearLearner(data, 0.5, 2000, mulberry32(1));
  assert.ok(close(h([0.5]), 2, 1e-3));
  assert.ok(close(h.weights[0], 1, 1e-3) && close(h.weights[1], 2, 1e-3));
});

test('Logistic-Regression separates a threshold', () => {
  const data = new DataSet({ examples: [-2, -1.5, -1, -0.5, 0.5, 1, 1.5, 2].map((x) => [x, x > 0 ? 1 : 0]) });
  const h = LogisticLinearLearner(data, 1, 2000, mulberry32(2));
  for (const [x, t] of data.examples) assert.equal(h([x]) > 0.5 ? 1 : 0, t);
  assert.ok(h([3]) > 0.9 && h([-3]) < 0.1);
});

test('Perceptron-Learning on iris', () => {
  const iris = irisNumbers();
  const pl = PerceptronLearner(iris, 0.01, 100, mulberry32(3));
  assert.ok(gradeLearner(pl, irisTests) > 0.5);
  assert.ok(errRatio(pl, iris) < 0.4);
});

test('BACK-PROP-LEARNING learns OR with a hidden layer', () => {
  const data = new DataSet({ examples: [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]], target: 2 });
  const net = BackPropagationLearner(data, network(2, [3], 2), 0.5, 1000, mulberry32(4));
  for (const e of data.examples) {
    net[0].forEach((n, i) => { n.value = e[i]; });
    for (const layer of net.slice(1)) {
      for (const node of layer) node.value = node.activation(node.inputs.reduce((s, n, k) => s + n.value * node.weights[k], 0));
    }
    assert.equal(findMaxNode(net[2]), e[2]);
  }
  const nnl = NeuralNetLearner(irisNumbers(), [5], 0.15, 75, mulberry32(5));
  assert.ok(errRatio(nnl, irisNumbers()) < 0.21);
});

test('BACK-PROP-LEARNING edge cases: a single example, zero epochs', () => {
  const output = (net, input) => {
    net[0].forEach((n, i) => { n.value = input[i]; });
    for (const layer of net.slice(1)) {
      for (const node of layer) node.value = node.activation(node.inputs.reduce((s, n, k) => s + n.value * node.weights[k], 0));
    }
    return net[net.length - 1][0].value;
  };
  // a single example with target 1 is learned: the output unit moves close to it
  const one = new DataSet({ examples: [[1, 0, 1]], target: 2 });
  assert.ok(output(BackPropagationLearner(one, network(2, [2], 1), 0.5, 500, mulberry32(9)), [1, 0]) > 0.9);
  // zero epochs only draw the initial weights in [-0.5, 0.5], whatever the examples
  const weights = (net) => net.slice(1).map((layer) => layer.map((node) => node.weights));
  const idle = weights(BackPropagationLearner(one, network(2, [2], 1), 0.5, 0, mulberry32(10)));
  const other = new DataSet({ examples: [[0, 1, 0], [1, 1, 1]], target: 2 });
  assert.deepEqual(idle, weights(BackPropagationLearner(other, network(2, [2], 1), 0.5, 0, mulberry32(10))));
  assert.ok(idle.flat(2).every((w) => w >= -0.5 && w <= 0.5));
});

test('Support-Vector-Machine: linear SVC one-vs-rest and one-vs-one on iris', () => {
  const iris = irisNumbers();
  const X = iris.examples.map((e) => e.slice(0, 4)), y = iris.examples.map((e) => e[4]);
  for (const df of ['ovr', 'ovo']) {
    const svm = new MultiClassLearner(() => new SVC(), df).fit(X, y);
    assert.deepEqual(svm.predict(irisTests.map(([x]) => x)), irisTests.map(([, c]) => c));
  }
  // a separable pair of points: the maximum margin hyperplane is x = 1
  const svc = new SVC(undefined, 100).fit([[0, 0], [2, 0]], [-1, 1]);
  assert.ok(close(svc.w[0], 1, 1e-6) && close(svc.w[1], 0, 1e-9) && close(svc.b, -1, 1e-6));
});

test('Support-Vector-Regression: the flattest line within the epsilon tube', () => {
  const X = Array.from({ length: 9 }, (_, i) => [i / 2]), y = X.map(([x]) => 2 * x + 1);
  const svr = new SVR(undefined, 100, 0.1).fit(X, y);
  svr.predict(X).forEach((p, i) => assert.ok(Math.abs(p - y[i]) <= 0.1 + 1e-4));
  assert.ok(close(svr.w[0], 1.95, 1e-4) && close(svr.b, 1.1, 1e-4));
  const sine = X.map(([x]) => Math.sin(x));
  const rbf = new SVR(rbfKernel, 100, 0.1).fit(X, sine);
  rbf.predict(X).forEach((p, i) => assert.ok(Math.abs(p - sine[i]) <= 0.1 + 1e-4));
});

test('Ensemble-Learning: majority vote of three learners', () => {
  const constant = (v) => () => () => v;
  assert.equal(EnsembleLearner([constant('yes'), constant('no'), constant('yes')])(null)([0]), 'yes');
  const iris = irisDataSet();
  const vote = EnsembleLearner([DecisionTreeLearner, NearestNeighborLearner, PluralityLearner])(iris);
  assert.ok(errRatio(vote, iris) < 0.1);
});

test('Weighted-Majority: the weighted vote decides', () => {
  assert.equal(weightedMode('abbaa', [1, 2, 3, 1, 2]), 'b');
  const ps = [() => 'a', () => 'b', () => 'b'];
  assert.equal(weightedMajority(ps, [1, 0.6, 0.6])([0]), 'b');
  assert.equal(weightedMajority(ps, [2, 0.6, 0.6])([0]), 'a');
});

test('Weighted-Replicate: copies in proportion to the weights', () => {
  assert.deepEqual(weightedReplicate('ABC', [1, 2, 1], 4), ['A', 'B', 'B', 'C']);
  const r = weightedReplicate([1, 2], [3, 1], 10, mulberry32(6));
  assert.equal(r.length, 10);
  assert.ok(r.filter((x) => x === 1).length >= 7 && r.filter((x) => x === 2).length >= 2);
});

test('ADABOOST boosts weighted perceptrons on iris', () => {
  const rng = mulberry32(7);
  const iris = irisNumbers();
  const wl = WeightedLearner((d) => PerceptronLearner(d, 0.01, 100, rng), rng);
  const ab = adaBoost(iris, wl, 5);
  assert.ok(gradeLearner(ab, irisTests) > 2 / 3);
  assert.ok(errRatio(ab, iris) < 0.25);
  // with a perfect weak learner the first hypothesis carries the vote
  const restaurant = RestaurantDataSet();
  const perfect = adaBoost(restaurant, (d) => DecisionTreeLearner(d), 3);
  assert.equal(errRatio(perfect, restaurant), 0);
});

test('Random-Forest on iris', () => {
  const iris = irisDataSet();
  const rf = RandomForest(iris, 5, mulberry32(8));
  assert.ok(gradeLearner(rf, [[[5.0, 3.0, 1.0, 0.1], 'setosa'], [[5.1, 3.3, 1.1, 0.1], 'setosa'],
    [[6.1, 2.2, 3.5, 1.0], 'versicolor'], [[7.3, 3.7, 6.1, 2.5], 'virginica']]) >= 0.75);
  assert.ok(errRatio(rf, iris) < 0.15);
});

function lookupLearner(dataset, size) {
  const table = new Map();
  for (const e of dataset.examples) {
    const k = e.slice(0, size).join();
    table.set(k, [...(table.get(k) ?? []), e[dataset.target]]);
  }
  const counts = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const modeOf = (xs) => [...counts(xs)].sort((a, b) => b[1] - a[1])[0][0];
  const dflt = modeOf(dataset.examples.map((e) => e[dataset.target]));
  return (e) => (table.has(e.slice(0, size).join()) ? modeOf(table.get(e.slice(0, size).join())) : dflt);
}

test('MODEL-SELECTION: cross-validation picks the size that makes XOR learnable', () => {
  const rng = mulberry32(9);
  const examples = [];
  for (let b = 0; b < 32; b++) {
    const bits = [4, 3, 2, 1, 0].map((s) => (b >> s) & 1);
    for (let r = 0; r < 3; r++) examples.push([...bits, bits[0] ^ bits[1]]);
  }
  const xor = new DataSet({ examples, target: 5 });
  assert.ok(crossValidation(lookupLearner, xor, 1, 5, 1, rng)[1] > 0.3);
  assert.deepEqual(crossValidation(lookupLearner, xor, 2, 5, 1, rng), [0, 0]);
  const h = crossValidationWrapper(lookupLearner, xor, 5, 1, rng);
  assert.equal(errRatio(h, xor), 0);
});

test('Learning-Curve: more examples, better accuracy', () => {
  const examples = [];
  for (let r = 0; r < 4; r++) for (const a of [0, 1]) for (let b = 0; b < 5; b++) examples.push([a, b, a]);
  const data = new DataSet({ examples, target: 2 });
  const curve = learningCurve(DecisionTreeLearner, data, 5, [1, 20], mulberry32(10));
  assert.deepEqual(curve.map(([s]) => s), [1, 20]);
  assert.ok(curve[0][1] < 0.75 && curve[1][1] === 1);
  assert.equal(data.examples.length, 40);
});

const party = [
  { Pizza: 'Yes', Soda: 'No', GOAL: true },
  { Pizza: 'Yes', Soda: 'Yes', GOAL: true },
  { Pizza: 'No', Soda: 'No', GOAL: false }];

const animalsUmbrellas = [
  { Species: 'Cat', Rain: 'Yes', Coat: 'No', GOAL: true },
  { Species: 'Cat', Rain: 'Yes', Coat: 'Yes', GOAL: true },
  { Species: 'Dog', Rain: 'Yes', Coat: 'Yes', GOAL: true },
  { Species: 'Dog', Rain: 'Yes', Coat: 'No', GOAL: false },
  { Species: 'Dog', Rain: 'No', Coat: 'No', GOAL: false },
  { Species: 'Cat', Rain: 'No', Coat: 'No', GOAL: false },
  { Species: 'Cat', Rain: 'No', Coat: 'Yes', GOAL: true }];

const restaurantGoals = () => {
  const names = ['Alt', 'Bar', 'Fri', 'Hun', 'Pat', 'Price', 'Rain', 'Res', 'Type', 'Est'];
  return RestaurantDataSet().examples.map((e) =>
    ({ ...Object.fromEntries(names.map((n, i) => [n, e[i]])), GOAL: e[10] === 'Yes' }));
};

test('CURRENT-BEST-LEARNING finds hypotheses consistent with every example', () => {
  const cases = [[restaurantGoals(), [{ Alt: 'Yes' }]], [animalsUmbrellas, [{ Species: 'Cat' }]], [party, [{ Pizza: 'Yes' }]]];
  for (const [examples, h0] of cases) {
    const h = currentBestLearning(examples, h0, [], mulberry32(11));
    assert.notEqual(h, 'FAIL');
    assert.deepEqual(examples.map((e) => guessValue(e, h)), examples.map((e) => e.GOAL));
  }
});

test('VERSION-SPACE-LEARNING keeps only the consistent hypotheses', () => {
  const V = versionSpaceLearning(party);
  assert.ok(V.length > 0);
  for (const h of V) assert.deepEqual(party.map((e) => guessValue(e, h)), [true, true, false]);
  assert.ok(V.some((h) => JSON.stringify(h) === JSON.stringify([{ Pizza: 'Yes' }])));
  assert.ok(!V.some((h) => JSON.stringify(h) === JSON.stringify([{ Soda: 'No' }])));
});

test('MINIMAL-CONSISTENT-DET: the smallest determinations', () => {
  const conductance = [
    [12, 26, 'Cu', 3, 0.59], [12, 100, 'Cu', 3, 0.57], [24, 26, 'Cu', 6, 0.59], [12, 26, 'Pb', 2, 0.05],
    [12, 100, 'Pb', 2, 0.04], [18, 100, 'Pb', 3, 0.04], [18, 100, 'Pb', 3, 0.04], [24, 100, 'Pb', 4, 0.04],
    [36, 26, 'Pb', 6, 0.05]].map(([Mass, Temp, Material, Size, GOAL]) => ({ Mass, Temp, Material, Size, GOAL }));
  assert.deepEqual(minimalConsistentDet(party, ['Pizza', 'Soda']), new Set(['Pizza']));
  assert.deepEqual(minimalConsistentDet(party.slice(0, 2), ['Pizza', 'Soda']), new Set());
  assert.deepEqual(minimalConsistentDet(animalsUmbrellas, ['Species', 'Rain', 'Coat']), new Set(['Species', 'Rain', 'Coat']));
  assert.deepEqual(minimalConsistentDet(conductance, ['Mass', 'Temp', 'Material', 'Size']), new Set(['Temp', 'Material']));
  assert.deepEqual(minimalConsistentDet(conductance, ['Mass', 'Temp', 'Size']), new Set(['Mass', 'Temp', 'Size']));
});

test('FOIL learns Parent and then Grandparent', () => {
  const family = new FOILContainer(['Mother(Anne, Peter)', 'Mother(Anne, Zara)', 'Mother(Sarah, Beatrice)',
    'Mother(Sarah, Eugenie)', 'Father(Mark, Peter)', 'Father(Mark, Zara)', 'Father(Andrew, Beatrice)',
    'Father(Andrew, Eugenie)', 'Father(Philip, Anne)', 'Father(Philip, Andrew)', 'Mother(Elizabeth, Anne)',
    'Mother(Elizabeth, Andrew)', 'Male(Philip)', 'Male(Mark)', 'Male(Andrew)', 'Male(Peter)',
    'Female(Elizabeth)', 'Female(Anne)', 'Female(Sarah)', 'Female(Zara)', 'Female(Beatrice)', 'Female(Eugenie)']);
  const ex = (pairs) => pairs.map(([x, y]) => ({ x, y }));
  const pos = ex([['Elizabeth', 'Anne'], ['Elizabeth', 'Andrew'], ['Philip', 'Anne'], ['Philip', 'Andrew'],
    ['Anne', 'Peter'], ['Anne', 'Zara'], ['Mark', 'Peter'], ['Mark', 'Zara'], ['Andrew', 'Beatrice'],
    ['Andrew', 'Eugenie'], ['Sarah', 'Beatrice'], ['Sarah', 'Eugenie']]);
  const neg = ex([['Anne', 'Eugenie'], ['Beatrice', 'Eugenie'], ['Mark', 'Elizabeth'], ['Beatrice', 'Philip']]);
  assert.equal([...family.extendExample({ x: 'Andrew' }, literal('Father(x, y)'))].length, 2);
  assert.equal([...family.extendExample({ x: 'Andrew' }, literal('Female(y)'))].length, 6);
  assert.equal(Math.round(family.gain(literal('Father(x, y)'), [pos, neg]) * 100) / 100, 2.49);
  assert.equal(Math.round(family.gain(literal('Male(x)'), [pos, neg]) * 100) / 100, 1.16);
  const clauses = family.foil([pos, neg], 'Parent(x, y)');
  assert.equal(clauses.length, 2);
  assert.deepEqual(clauses.map((c) => c[1].map((l) => `${l.op}(${l.args})`)).sort(), [['Father(x,y)'], ['Mother(x,y)']]);
  const posG = ex([['Elizabeth', 'Peter'], ['Elizabeth', 'Zara'], ['Elizabeth', 'Beatrice'], ['Elizabeth', 'Eugenie'],
    ['Philip', 'Peter'], ['Philip', 'Zara'], ['Philip', 'Beatrice'], ['Philip', 'Eugenie']]);
  const negG = ex([['Anne', 'Eugenie'], ['Beatrice', 'Eugenie'], ['Elizabeth', 'Andrew'], ['Elizabeth', 'Anne'],
    ['Elizabeth', 'Mark'], ['Elizabeth', 'Sarah'], ['Philip', 'Anne'], ['Philip', 'Andrew'], ['Anne', 'Peter'],
    ['Anne', 'Zara'], ['Mark', 'Peter'], ['Mark', 'Zara'], ['Andrew', 'Beatrice'], ['Andrew', 'Eugenie'],
    ['Sarah', 'Beatrice'], ['Mark', 'Elizabeth'], ['Beatrice', 'Philip'], ['Peter', 'Andrew'], ['Zara', 'Mark'],
    ['Peter', 'Anne'], ['Zara', 'Eugenie']]);
  const [clause] = family.foil([posG, negG], 'Grandparent(x, y)');
  const body = clause[1];
  assert.equal(body.length, 2);
  assert.ok(body.every((l) => l.op === 'Parent'));
  assert.equal(body[0].args[0], 'x');
  assert.equal(body[1].args[1], 'y');
  assert.equal(body[0].args[1], body[1].args[0]);
});

test('Counting-Probability-Distribution: counts, smoothing and samples', () => {
  const D = new CountingProbDist();
  const rng = mulberry32(12);
  for (let i = 0; i < 10000; i++) D.add('123456'[Math.floor(rng() * 6)]);
  const ps = [...'123456'].map((c) => D.get(c));
  assert.ok(Math.min(...ps) >= 1 / 7 && Math.max(...ps) <= 1 / 5);
  const smooth = new CountingProbDist('aab', 1);
  assert.equal(smooth.get('a'), 3 / 5);
  assert.equal(smooth.get('z'), 1 / 6);
  assert.deepEqual(new CountingProbDist([['a', 'b'], ['a', 'b'], ['c', 'd']]).top(1), [[2, ['a', 'b']]]);
  assert.ok('ab'.includes(new CountingProbDist('aab').sample(rng)));
});

test('Naive-Bayes: discrete, continuous and simple', () => {
  const iris = irisDataSet();
  const nbd = NaiveBayesLearner(iris, false);
  assert.equal(nbd([5, 3, 1, 0.1]), 'setosa');
  assert.equal(nbd([6, 3, 4, 1.1]), 'versicolor');
  assert.equal(nbd([7.7, 3, 6, 2]), 'virginica');
  const dist = new Map([[['First', 0.5], new CountingProbDist('a'.repeat(50) + 'b'.repeat(30) + 'c'.repeat(15))],
    [['Second', 0.3], new CountingProbDist('a'.repeat(30) + 'b'.repeat(45) + 'c'.repeat(20))],
    [['Third', 0.2], new CountingProbDist('a'.repeat(20) + 'b'.repeat(20) + 'c'.repeat(35))]]);
  const nbs = NaiveBayesLearner(dist, true, true);
  assert.equal(nbs('aab'), 'First');
  assert.equal(nbs(['b', 'b']), 'Second');
  assert.equal(nbs('ccbcc'), 'Third');
  // a product of 2000 probabilities underflows to 0 for every class; the sum of logarithms does not
  assert.equal(nbs('c'.repeat(2000)), 'Third');
});

test('Gaussian-Naive-Bayes: densities and priors', () => {
  const nbc = NaiveBayesLearner(irisDataSet());
  assert.equal(nbc([5, 3, 1, 0.1]), 'setosa');
  assert.equal(nbc([6, 5, 3, 1.5]), 'versicolor');
  assert.equal(nbc([7, 3, 6.5, 2]), 'virginica');
  const examples = [];
  for (let i = 0; i < 9; i++) examples.push([-1, 'A'], [1, 'A']);
  examples.push([1, 'B'], [3, 'B']);
  const data = new DataSet({ examples, target: 1 });
  const { means, deviations } = data.findMeansAndDeviations();
  assert.equal(means.A[0], 0);
  assert.equal(means.B[0], 2);
  const nb = NaiveBayesContinuous(data);
  assert.equal(nb([-0.5]), 'A');
  assert.equal(nb([3.5]), 'B');
  // at 1.2 the density of B is larger, but A is 9 times more frequent
  assert.ok(gaussian(2, deviations.B[0], 1.2) > gaussian(0, deviations.A[0], 1.2));
  assert.equal(nb([1.2]), 'A');
});

function normalPair(rng) {
  const u = 1 - rng(), v = rng();
  const r = Math.sqrt(-2 * Math.log(u));
  return [r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v)];
}

test('EM-Gaussian-Mixture separates two blobs', () => {
  const rng = mulberry32(13);
  const data = [];
  for (let i = 0; i < 100; i++) data.push(normalPair(rng));
  for (let i = 0; i < 100; i++) data.push(normalPair(rng).map((x) => x + 10));
  const model = gaussianMixtureEM(data, 2, 1e-4, 100, rng);
  const means = [...model.means].sort((a, b) => a[0] - b[0]);
  assert.ok(means[0].every((m) => Math.abs(m) < 0.5));
  assert.ok(means[1].every((m) => Math.abs(m - 10) < 0.5));
  assert.ok(close(model.weights[0] + model.weights[1], 1, 1e-9));
  const label = (r) => (r[0] > r[1] ? 0 : 1);
  const labels = model.responsibilities.map(label);
  assert.ok(labels.slice(0, 100).every((l) => l === labels[0]));
  assert.ok(labels.slice(100).every((l) => l === labels[100]) && labels[0] !== labels[100]);
});

test('EM-Bayes-Net-Hidden-Variable recovers the two bags of candy', () => {
  const rng = mulberry32(14);
  const candies = [];
  for (let i = 0; i < 1000; i++) candies.push([0, 1, 2].map(() => (rng() < 0.8 ? 1 : 0)));
  for (let i = 0; i < 1000; i++) candies.push([0, 1, 2].map(() => (rng() < 0.3 ? 1 : 0)));
  const model = naiveBayesEM(candies, 2, 1e-4, 100, rng);
  const components = [...model.probabilities].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
  assert.ok(components[0].every((p) => Math.abs(p - 0.3) < 0.1));
  assert.ok(components[1].every((p) => Math.abs(p - 0.8) < 0.1));
  assert.ok(model.weights.every((w) => Math.abs(w - 0.5) < 0.1));
});

test('Baum-Welch never decreases the likelihood of the umbrella sequence', () => {
  const T = true, F = false;
  const umbrella = new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0.2], [0.1, 0.8]]);
  const obs = [T, T, F, T, T, F, F, F, T, F, T, T];
  const lls = [0, 1, 2, 5, 10, 20].map((k) => sequenceLogLikelihood(baumWelch(umbrella, obs, k), obs));
  for (let i = 1; i < lls.length; i++) assert.ok(lls[i] >= lls[i - 1] - 1e-9);
  assert.ok(lls[lls.length - 1] > lls[0] + 0.1);
  const learned = baumWelch(umbrella, obs, 20);
  learned.transitionModel.forEach((row) => assert.ok(close(row[0] + row[1], 1, 1e-9)));
  assert.ok(close(learned.prior[0] + learned.prior[1], 1, 1e-9));
  [0, 1].forEach((i) => assert.ok(close(learned.sensorModel[0][i] + learned.sensorModel[1][i], 1, 1e-9)));
});

test('edge cases: a single example, one class, ties and empty counts', () => {
  const one = new DataSet({ examples: [[1, 0, 'yes']] });
  assert.equal(DecisionTreeLearner(one).predict([1, 0]), 'yes');
  assert.equal(PluralityLearner(one)([0, 1]), 'yes');
  assert.equal(NearestNeighborLearner(one, 1)([5, 5]), 'yes');
  const same = new DataSet({ examples: [[0, 'a'], [1, 'a'], [2, 'a']] });
  assert.equal(DecisionTreeLearner(same).predict([7]), 'a');
  assert.equal(informationContent([]), 0);
  assert.equal(informationContent([5]), 0);
  assert.equal(informationContent([0, 3]), 0);
  assert.equal(informationContent([2, 2]), 1);
  const d = new CountingProbDist();
  assert.equal(d.count('x'), 0);
  assert.deepEqual(d.top(3), []);
  const s = new CountingProbDist(['a'], 1);
  assert.equal(s.get('a'), 1);
  assert.equal(weightedMode(['a', 'b'], [1, 1]), 'a');
  assert.equal(euclideanDistance([], []), 0);
  assert.deepEqual(weightedReplicate(['a'], [1], 3), ['a', 'a', 'a']);
});

test('edge cases: decision trees and decision lists with no examples, one example, ties or no consistent list', () => {
  const restaurant = RestaurantDataSet();
  // no consistent decision list: two equal inputs with different outcomes give failure
  assert.equal(DecisionListLearner(new DataSet({ examples: [[1, 'yes'], [1, 'no']] })), null);
  // with tests of one literal the XOR examples have no consistent list, with two they have one
  const xor = new DataSet({ examples: [[0, 0, 'no'], [0, 1, 'yes'], [1, 0, 'yes'], [1, 1, 'no']] });
  assert.equal(DecisionListLearner(xor, 1), null);
  assert.equal(errRatio(DecisionListLearner(xor, 2), xor), 0);
  // a single example: one test of one literal, then the trivial test
  const one = new DataSet({ examples: [[1, 0, 'yes']] });
  const dll = DecisionListLearner(one);
  assert.deepEqual(dll.decisionList, [[[[0, 1]], 'yes'], [[], null]]);
  assert.equal(dll([1, 5]), 'yes');
  // no examples: the trivial decision list, and the tree of the plurality of the parent (none here)
  const empty = new DataSet({ examples: [], attrs: [0, 1], values: [[0, 1], ['a', 'b']], target: 1 });
  assert.deepEqual(DecisionListLearner(empty).decisionList, [[[], null]]);
  assert.equal(DecisionTreeLearner(empty).predict([0]), 'a');
  // an attribute with an empty domain gives no branch; the fork falls back to the plurality
  const noValues = new DataSet({ examples: [[0, 'a'], [1, 'b']], target: 1 });
  noValues.values[0] = [];
  const tree = DecisionTreeLearner(noValues);
  assert.equal(tree.branches.size, 0);
  assert.equal(tree.predict([1]), 'a');
  // ties of information gain: the first attribute of the inputs is chosen
  const tied = new DataSet({ examples: [[0, 0, 'a'], [1, 1, 'b']] });
  assert.equal(DecisionTreeLearner(tied).attr, 0);
  assert.equal(errRatio(DecisionTreeLearner(restaurant), restaurant), 0);
});

test('edge cases: data sets and model selection with no or one example and ties', () => {
  const empty = new DataSet({ examples: [] });
  assert.deepEqual([empty.attrs, empty.values, empty.examples], [[], [], []]);
  const one = new DataSet({ examples: [[1, 2, 'x']] });
  assert.deepEqual(one.values, [[1], [2], ['x']]);
  assert.deepEqual(one.inputs, [0, 1]);
  assert.equal(one.target, 2);
  assert.deepEqual(one.sanitize([1, 2, 'x']), [1, 2, null]);
  // a learner whose error does not depend on the size: every size ties and the smallest wins
  const sizes = [];
  const data = new DataSet({ examples: Array.from({ length: 10 }, (_, i) => [i, i % 2]) });
  const constant = (d, size) => { sizes.push(size); return () => 0; };
  crossValidationWrapper(constant, data, 5, 1, mulberry32(15));
  assert.equal(sizes[sizes.length - 1], 1);
  assert.equal(Math.max(...sizes), 2);
});

test('edge cases: logical learners with no examples, one example or no consistent hypothesis', () => {
  const pizza = { Pizza: 'Yes', GOAL: true };
  assert.deepEqual(currentBestLearning([], [{ Pizza: 'Yes' }]), [{ Pizza: 'Yes' }]);
  assert.deepEqual(guessValue(pizza, currentBestLearning([pizza], [], [], mulberry32(16))), true);
  const contradiction = [pizza, { Pizza: 'Yes', GOAL: false }];
  assert.equal(currentBestLearning(contradiction, [], [], mulberry32(17)), 'FAIL');
  assert.deepEqual(versionSpaceLearning([]), []);
  const V = versionSpaceLearning([pizza]);
  assert.ok(V.length > 0 && V.every((h) => guessValue(pizza, h)));
  assert.deepEqual(versionSpaceLearning(contradiction), []);
  // no examples: the empty set of attributes is a consistent determination
  assert.deepEqual(minimalConsistentDet([], ['Pizza']), new Set());
  assert.equal(minimalConsistentDet(contradiction, ['Pizza']), null);
});

test('edge cases: FOIL with no positive examples, or with no negative ones', () => {
  const family = new FOILContainer(['Father(Mark, Peter)', 'Mother(Anne, Peter)']);
  assert.deepEqual(family.foil([[], [{ x: 'Peter', y: 'Mark' }]], 'Parent(x, y)'), []);
  // no negative example to exclude: the clause has an empty body and covers every positive one
  const clauses = family.foil([[{ x: 'Mark', y: 'Peter' }, { x: 'Anne', y: 'Peter' }], []], 'Parent(x, y)');
  assert.equal(clauses.length, 1);
  assert.deepEqual(clauses[0][1], []);
});

test('edge cases: linear models, neighbors and ensembles with one example, no epochs and ties', () => {
  const rng = mulberry32(18);
  // a single example is fitted exactly by the regression line
  const line = LinearLearner(new DataSet({ examples: [[2, 5]] }), 0.1, 500, rng);
  assert.ok(close(line([2]), 5, 1e-6));
  // zero epochs leave the initial random weights in [-0.5, 0.5]
  const untrained = LinearLearner(new DataSet({ examples: [[2, 5], [1, 3]] }), 0.1, 0, mulberry32(19));
  assert.ok(untrained.weights.every((w) => w >= -0.5 && w <= 0.5));
  assert.deepEqual(untrained.weights, LinearLearner(new DataSet({ examples: [[0, 0]] }), 0.1, 0, mulberry32(19)).weights);
  const logistic = LogisticLinearLearner(new DataSet({ examples: [[1, 1]] }), 1, 2000, rng);
  assert.ok(logistic([1]) > 0.9);
  const flat = LogisticLinearLearner(new DataSet({ examples: [[1, 1], [0, 0]] }), 1, 0, mulberry32(20));
  assert.ok(flat.weights.every((w) => w >= -0.5 && w <= 0.5));
  // a perceptron with one example, or with a single input unit and output class
  assert.equal(PerceptronLearner(new DataSet({ examples: [[2, 1, 0]] }), 0.1, 100, rng)([2, 1]), 0);
  assert.equal(PerceptronLearner(new DataSet({ examples: [[3, 0], [1, 0]] }), 0.1, 0, rng)([2]), 0);
  // k-NN: an equidistant tie goes to the example listed first, k = 1 on a single example
  const twoPoints = new DataSet({ examples: [[0, 'a'], [2, 'b']] });
  assert.equal(NearestNeighborLearner(twoPoints, 1)([1]), 'a');
  assert.equal(NearestNeighborLearner(twoPoints, 2)([1]), 'a');
  assert.equal(NearestNeighborLearner(new DataSet({ examples: [[0, 'z']] }), 1)([9]), 'z');
  // ensembles of one learner, and a tied vote that keeps the first prediction
  const one = new DataSet({ examples: [[1, 0, 'yes']] });
  assert.equal(EnsembleLearner([PluralityLearner])(one)([0, 0]), 'yes');
  assert.equal(EnsembleLearner([() => () => 'x', () => () => 'y'])(one)([0, 0]), 'x');
  assert.equal(weightedMajority([() => 'a'], [0.3])([0]), 'a');
  assert.equal(weightedMajority([() => 'a', () => 'b'], [1, 1])([0]), 'a');
  assert.equal(RandomForest(one, 3, rng)([1, 0]), 'yes');
  const restaurant = RestaurantDataSet();
  const lone = RandomForest(restaurant, 1, mulberry32(21));
  assert.ok(['Yes', 'No'].includes(lone(restaurant.examples[0])));
});

test('edge cases: support vector regression with one example or every example in the tube', () => {
  const single = new SVR(undefined, 100, 0.1).fit([[1]], [2]);
  assert.deepEqual(single.w, [0]);
  assert.ok(close(single.b, 2));
  assert.deepEqual(new SVR(rbfKernel, 100, 0.1).fit([[1]], [2]).predict([[1], [3]]), [2, 2]);
  // the constant 1.1 is already within 0.5 of every y: the flattest function, no support vector
  const tube = new SVR(undefined, 100, 0.5).fit([[0], [1], [2]], [1, 1.2, 1.1]);
  assert.deepEqual(tube.w, [0]);
  assert.ok(close(tube.b, 1.1, 1e-9));
});

test('edge cases: AdaBoost with a perfect learner or one round, weighted replication with zero weights', () => {
  const restaurant = RestaurantDataSet();
  // error 0 is raised to eps = 1/(2N), so the hypothesis gets the finite weight log(2N - 1)
  const one = adaBoost(restaurant, (d) => DecisionTreeLearner(d), 1);
  assert.equal(errRatio(one, restaurant), 0);
  assert.deepEqual(weightedReplicate('ABC', [0, 1, 0], 3, mulberry32(22)), ['B', 'B', 'B']);
  assert.deepEqual(weightedReplicate('ABC', [1, 0, 1], 4, mulberry32(23)), ['A', 'A', 'C', 'C']);
  assert.deepEqual(weightedReplicate('ABC', [1, 1, 1], 0, mulberry32(24)), []);
  // weights that are all 0 have no normalization: an Error, not NaN
  assert.throws(() => weightedReplicate('ABC', [0, 0, 0], 3, mulberry32(25)), /sum to 0/);
});

test('edge cases: naive Bayes with one example, one value, zero counts and unknown values', () => {
  const one = new DataSet({ examples: [[1, 'x']] });
  assert.equal(NaiveBayesLearner(one, false)([1]), 'x');
  assert.equal(NaiveBayesLearner(one, false)([7]), 'x');
  const two = new DataSet({ examples: [[1, 'x'], [2, 'y']] });
  // an input value never seen has probability 0 under every class: the first class is kept
  assert.equal(NaiveBayesLearner(two, false)([7]), 'x');
  assert.equal(NaiveBayesLearner(two, false)([2]), 'y');
  // the maximum-likelihood estimates (smoothing 0) are the observed frequencies, so a value
  // never seen with a class rules it out: both classes have probability 0 on [1, 2] and the
  // first is kept, while add-one smoothing prefers the more frequent y
  const pairs = new DataSet({ examples: [[1, 1, 'x'], ...Array(5).fill([2, 2, 'y'])] });
  assert.equal(NaiveBayesLearner(pairs, false, false, 0)([1, 2]), 'x');
  assert.equal(NaiveBayesLearner(pairs, false, false, 1)([1, 2]), 'y');
  assert.equal(NaiveBayesLearner(pairs, false)([1, 2]), 'y');
  // a Gaussian class from one value per class still classifies by the nearer mean
  const g = new DataSet({ examples: [[0, 'a'], [0.2, 'a'], [10, 'b'], [10.2, 'b']] });
  assert.equal(NaiveBayesLearner(g)([1]), 'a');
  assert.equal(NaiveBayesLearner(new DataSet({ examples: [[1, 'x'], [3, 'x']] }))([100]), 'x');
  // one example per class leaves the deviations undefined: the nearer example decides
  const single = NaiveBayesLearner(new DataSet({ examples: [[0, 'a'], [10, 'b']] }));
  assert.deepEqual([single([1]), single([9])], ['a', 'b']);
  // a symbol that one class has never produced rules that class out
  const dist = new Map([[['A', 0.9], new CountingProbDist('aa')], [['B', 0.1], new CountingProbDist('ab')]]);
  const nb = NaiveBayesLearner(dist, true, true);
  assert.equal(nb('a'), 'A');
  assert.equal(nb('b'), 'B');
  const smoothed = new CountingProbDist('aa', 1);
  assert.equal(smoothed.get('b'), 1 / 4);
});

test('edge cases: EM with one component or no iterations, Baum-Welch on short sequences', () => {
  const rng = mulberry32(25);
  const points = [[0, 0], [2, 0], [1, 3]];
  const single = gaussianMixtureEM(points, 1, 1e-4, 100, rng);
  assert.deepEqual(single.weights, [1]);
  assert.ok(single.means[0].every((m, f) => close(m, [1, 1][f], 1e-9)));
  assert.ok(single.responsibilities.every((r) => r[0] === 1));
  // no iteration: the initial uniform weights and means picked among the points
  const idle = gaussianMixtureEM([[0, 0], [2, 2], [1, 1], [5, 5]], 2, 1e-4, 0, mulberry32(26));
  assert.deepEqual(idle.weights, [0.5, 0.5]);
  assert.ok(idle.means.every((m) => [[0, 0], [2, 2], [1, 1], [5, 5]].some((p) => p[0] === m[0] && p[1] === m[1])));
  const bags = naiveBayesEM([[1, 0], [1, 1], [0, 1], [1, 1]], 1, 1e-4, 100, rng);
  assert.deepEqual(bags.weights, [1]);
  assert.ok(close(bags.probabilities[0][0], 0.75, 1e-9) && close(bags.probabilities[0][1], 0.75, 1e-9));
  assert.deepEqual(naiveBayesEM([[1, 0], [1, 1]], 2, 1e-4, 0, mulberry32(27)).weights, [0.5, 0.5]);
  const umbrella = new HiddenMarkovModel([[0.7, 0.3], [0.3, 0.7]], [[0.9, 0.2], [0.1, 0.8]]);
  assert.equal(sequenceLogLikelihood(umbrella, []), 0);
  assert.ok(close(sequenceLogLikelihood(umbrella, [true]), Math.log(0.5 * 0.9 + 0.5 * 0.2), 1e-12));
  for (const [obs, iterations] of [[[], 5], [[true, false], 0]]) {
    const same = baumWelch(umbrella, obs, iterations);
    assert.deepEqual([same.transitionModel, same.sensorModel, same.prior],
      [umbrella.transitionModel, umbrella.sensorModel, umbrella.prior]);
  }
  // one observation shows no transition: the transition model is kept, the rest is re-estimated
  const once = baumWelch(umbrella, [true], 5);
  assert.deepEqual(once.transitionModel, umbrella.transitionModel);
  assert.ok(close(once.prior[0], 0.45 / 0.55, 1e-12));
  assert.deepEqual(once.sensorModel, [[1, 1], [0, 0]]);
});
