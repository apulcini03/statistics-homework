import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../homework-09/script.js', import.meta.url), 'utf8');
const fresh = () => vm.runInNewContext(source + '\nCorrelationRegression');
const plain = value => JSON.parse(JSON.stringify(value));
const close = (actual, expected, tolerance = 3e-15) => {
  assert.ok(Number.isFinite(actual), `Expected a finite coefficient, received ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), Number.MIN_VALUE), `${actual} != ${expected}`);
};
const summary = (Sxx, Syy, Sxy) => ({ n: 4, Sxx, Syy, Sxy });

test('HW8 Pearson: original hand-verified sums give r = 20/21 without rounding state', () => {
  const api = fresh();
  const result = api.computePearsonCorrelation(summary(42, 42, 40));
  close(result.r, 20 / 21);
  assert.equal(result.status, 'defined'); assert.equal(result.sign, 1);
  assert.equal(result.direction, 'Positive'); assert.equal(result.absolute, result.r);
  assert.equal(result.roundingCorrected, false);
  assert.deepEqual(plain(api.pearson), plain(result));
  assert.notEqual(result.r, Number(api.formatNumber(result.r)), 'Display rounding does not enter the state');
  assert.match(result.interpretation, /observed linear association is positive/);
  assert.match(result.interpretation, /does not establish causality/);
});

for (const [id, sums, expected] of [['B', [5, 20, 10], 1], ['C', [5, 45, -15], -1], ['D', [10, 14, 0], 0]]) {
  test(`HW8 Pearson example ${id}: independently known centered sums and coefficient ${expected}`, () => {
    const api = fresh();
    api.loadExample(id);
    assert.deepEqual([api.statistics.Sxx, api.statistics.Syy, api.statistics.Sxy], sums);
    if (expected === 0) assert.equal(api.pearson.r, 0); else close(api.pearson.r, expected);
    assert.equal(api.pearson.sign, Math.sign(expected));
    assert.equal(api.pearson.absolute, Math.abs(api.pearson.r));
    assert.equal(api.pearson.status, 'defined');
    assert.equal(api.activeExample, id);
    assert.ok(Object.isFrozen(api.examples[id].dataset));
    assert.ok(api.examples[id].dataset.every(Object.isFrozen));
    assert.match(api.examples[id].description, /Synthetic illustrative data/);
    if (id === 'B' || id === 'C') {
      assert.ok(new Set(api.dataset.map(p => p.x)).size >= 4);
      for (const p of api.dataset) assert.equal(p.y, id === 'B' ? 2 * p.x + 1 : -3 * p.x + 5);
    } else {
      assert.deepEqual(plain(api.dataset), [{ x: -2, y: 4 }, { x: -1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 4 }]);
      assert.equal(api.pearson.direction, 'No linear correlation');
      assert.match(api.pearson.interpretation, /r = 0 does not imply independence/);
      assert.match(api.examples.D.description, /dependent despite zero linear correlation/);
    }
  });
}

for (const [label, pairs] of [
  ['X constant', [{ x: 7, y: 1 }, { x: 7, y: 3 }]],
  ['Y constant', [{ x: 1, y: 7 }, { x: 3, y: 7 }]],
  ['both constant', [{ x: 7, y: -2 }, { x: 7, y: -2 }]]
]) {
  test(`HW8 Pearson: ${label} is undefined, never a zero coefficient`, () => {
    const api = fresh();
    const result = api.computePearsonCorrelation(api.describeDataset(pairs));
    assert.equal(result.status, 'undefined'); assert.equal(result.r, null);
    assert.equal(result.absolute, null); assert.equal(result.sign, null);
    assert.equal(result.direction, 'Undefined'); assert.match(result.reason, /constant/);
  });
}

test('HW8 Pearson: two distinct observations give the sign of their exact linear relationship', () => {
  const api = fresh();
  close(api.computePearsonCorrelation(api.describeDataset([{ x: -1, y: 4 }, { x: 3, y: -2 }])).r, -1);
  close(api.computePearsonCorrelation(api.describeDataset([{ x: -1, y: -2 }, { x: 3, y: 4 }])).r, 1);
});

test('HW8 Pearson: only stored n and centered sums are read, without recomputing descriptions', () => {
  const stats = { n: 8, Sxx: 42, Syy: 42, Sxy: 40,
    get dataset() { throw Error('Must not inspect observations'); },
    get meanX() { throw Error('Must not recompute centered sums'); } };
  close(fresh().computePearsonCorrelation(stats).r, 20 / 21);
  assert.deepEqual(Object.keys(stats), ['n', 'Sxx', 'Syy', 'Sxy', 'dataset', 'meanX']);
});

test('HW8 Pearson: symmetry, translation and rescaling have independently known effects', () => {
  const api = fresh();
  const calculate = pairs => api.computePearsonCorrelation(api.describeDataset(pairs)).r;
  const original = api.defaultDataset;
  const r = calculate(original);
  assert.equal(calculate(original.map(p => ({ x: p.y, y: p.x }))), r);
  assert.equal(calculate(original.map(p => ({ x: p.x + 1e12, y: p.y - 1e12 }))), r);
  close(calculate(original.map(p => ({ x: p.x * 3, y: p.y * 5 }))), 20 / 21);
  close(calculate(original.map(p => ({ x: p.x * 1e6, y: p.y * 1e-6 }))), 20 / 21);
  close(calculate(original.map(p => ({ x: p.x * -3, y: p.y * 5 }))), -20 / 21);
  close(calculate(original.map(p => ({ x: p.x * -3, y: p.y * -5 }))), 20 / 21);
});

test('HW8 Pearson: verified descriptive algorithm supports tiny data and large offsets unchanged', () => {
  const api = fresh();
  // A binary scale preserves exact input relationships and avoids subnormal
  // compensation terms rejected by the existing descriptive precision contract.
  const scale = 2 ** -500;
  const small = api.describeDataset(api.defaultDataset.map(p => ({ x: p.x * scale, y: p.y * scale })));
  assert.equal(small.Sxx * small.Syy, 0, 'Naive denominator product underflows');
  close(api.computePearsonCorrelation(small).r, 20 / 21);
  const large = api.describeDataset(api.defaultDataset.map(p => ({ x: p.x * 1e15, y: p.y * 1e15 })));
  close(api.computePearsonCorrelation(large).r, 20 / 21);
  const offset = api.describeDataset([0, 1, 2].map(x => ({ x: 1e15 + x, y: -1e15 + 2 * x })));
  close(api.computePearsonCorrelation(offset).r, 1);
});

test('HW8 Pearson arithmetic: finite extreme summaries avoid overflowing or underflowing variance products', () => {
  const api = fresh();
  // These are direct summary fixtures beyond the editor's coordinate range, not real training runs.
  assert.equal(1e300 * 1e300, Infinity); assert.equal(1e-300 * 1e-300, 0);
  close(api.computePearsonCorrelation(summary(1e300, 1e300, 5e299)).r, 0.5);
  close(api.computePearsonCorrelation(summary(1e-300, 1e-300, -5e-301)).r, -0.5);
  close(api.computePearsonCorrelation(summary(Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE / 2)).r, 0.5);
  close(api.computePearsonCorrelation(summary(2 ** -1022, 2 ** -1022, 2 ** -1022)).r, 1);
});

test('HW8 Pearson arithmetic: divide smaller root first to preserve tiny normal r with mixed scales', () => {
  const api = fresh();
  assert.equal(1e-300 / Math.sqrt(1e300), 0, 'Wrong division order loses a representable coefficient');
  const result = api.computePearsonCorrelation(summary(1e300, 1e-300, 1e-300));
  close(result.r, 1e-300); assert.equal(result.status, 'defined'); assert.equal(result.sign, 1);
  assert.equal(api.computePearsonCorrelation(summary(1e-300, 1e300, 1e-300)).r, result.r);
});

test('HW8 Pearson arithmetic: unrepresentable or subnormal nonzero r is unavailable, not zero', () => {
  const api = fresh();
  for (const stats of [summary(1e300, 1e300, 1e-300), summary(1e300, 1e300, 1e-10),
    summary(1e-300, 1e-300, 1e300)]) {
    const result = api.computePearsonCorrelation(stats);
    assert.equal(result.status, 'unavailable'); assert.equal(result.r, null);
    assert.equal(result.absolute, null); assert.equal(result.sign, null);
  }
});

test('HW8 Pearson rounding: explicit outward tolerance, no blanket clipping or interior snapping', () => {
  const api = fresh();
  assert.equal(api.pearsonTolerance, 32 * Number.EPSILON);
  for (const sign of [-1, 1]) {
    for (const overshoot of [4, 32]) {
      const result = api.computePearsonCorrelation(summary(1, 1, sign * (1 + overshoot * Number.EPSILON)));
      assert.equal(result.r, sign); assert.equal(result.roundingCorrected, true);
    }
    for (const value of [1 + 33 * Number.EPSILON, 1.01, 2]) {
      const result = api.computePearsonCorrelation(summary(1, 1, sign * value));
      assert.equal(result.status, 'unavailable'); assert.equal(result.r, null);
    }
    const interior = sign * (1 - 4 * Number.EPSILON);
    const result = api.computePearsonCorrelation(summary(1, 1, interior));
    assert.equal(result.r, interior); assert.equal(result.roundingCorrected, false);
  }
});

test('HW8 Pearson: zero covariance and arbitrarily small nonzero values have no qualitative thresholds', () => {
  const api = fresh();
  const zero = api.computePearsonCorrelation(summary(1, 1, -0));
  assert.equal(zero.r, 0); assert.equal(zero.direction, 'No linear correlation');
  for (const value of [1e-250, -1e-250, 0.1, -0.1, 0.7, -0.7]) {
    const result = api.computePearsonCorrelation(summary(1, 1, value));
    assert.equal(result.r, value);
    assert.equal(result.direction, value > 0 ? 'Positive' : 'Negative');
    assert.doesNotMatch(result.interpretation, /\bweak\b|\bmoderate\b|\bstrong\b/i);
  }
});

for (const stats of [null, {}, summary(-1, 2, 0), summary(1, -2, 0), summary(1, 2, NaN),
  summary(NaN, 2, 0), summary(1, Infinity, 0), summary('1', 2, 0), summary(1, 2, undefined),
  summary(Number.MIN_VALUE, 1, 0), summary(0, 2, 1), summary(2, 0, 1),
  { n: 1, Sxx: 1, Syy: 1, Sxy: 1 }, { n: 2.5, Sxx: 1, Syy: 1, Sxy: 1 }]) {
  test(`HW8 Pearson rejects invalid or inconsistent summary: ${JSON.stringify(stats)}`, () => {
    const result = fresh().computePearsonCorrelation(stats);
    assert.equal(result.status, 'unavailable'); assert.equal(result.r, null);
    assert.ok(result.reason.length > 0);
  });
}

test('HW8 Pearson state: examples, manual edits, invalid input and reset share one atomic state', () => {
  const api = fresh();
  const original = plain(api.defaultDataset);
  for (const id of ['D', 'C', 'B', 'A', 'D']) {
    api.loadExample(id);
    assert.equal(api.activeExample, id);
    assert.deepEqual(plain(api.dataset), plain(api.examples[id].dataset));
    assert.deepEqual(plain(api.pearson), plain(api.computePearsonCorrelation(api.statistics)));
  }
  const dataset = api.dataset, stats = api.statistics, pearson = api.pearson;
  for (const bad of ['x,y\nNaN,2\n3,4', '1e-200,1\n-1e-200,2', '1e308,1\n2,3']) {
    assert.throws(() => api.applyDataset(bad));
    assert.equal(api.dataset, dataset); assert.equal(api.statistics, stats); assert.equal(api.pearson, pearson);
    assert.equal(api.activeExample, 'D');
  }
  for (const id of ['invalid', '__proto__', 'toString', '']) assert.throws(() => api.loadExample(id));
  assert.equal(api.dataset, dataset); assert.equal(api.activeExample, 'D');
  api.applyDataset('-1,4\n3,-2'); assert.equal(api.activeExample, null); close(api.pearson.r, -1);
  api.applyDataset('7,1\n7,3'); assert.equal(api.pearson.status, 'undefined'); assert.equal(api.pearson.r, null);
  api.resetDataset(); assert.equal(api.activeExample, 'A'); assert.deepEqual(plain(api.dataset), original);
  close(api.pearson.r, 20 / 21); assert.ok(Object.isFrozen(api.pearson));
  assert.throws(() => { api.pearson.r = 0; });
});
