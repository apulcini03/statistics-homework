import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../homework-09/script.js', import.meta.url), 'utf8');
const fresh = () => vm.runInNewContext(source + '\nCorrelationRegression');
const plain = value => JSON.parse(JSON.stringify(value));
const close = (actual, expected, tolerance = 2e-14) => {
  if (expected === 0) assert.equal(actual, 0);
  else assert.ok(Math.abs((actual - expected) / expected) <= tolerance, `${actual} != ${expected}`);
};
const original = [
  { x: 1, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 5 }, { x: 4, y: 4 },
  { x: 5, y: 6 }, { x: 6, y: 8 }, { x: 7, y: 7 }, { x: 8, y: 9 }
];

test('HW8 descriptive: original eight pairs and independently hand-calculated moments', () => {
  const api = fresh();
  assert.deepEqual(plain(api.dataset), original);
  const expected = { n: 8, meanX: 4.5, meanY: 5.5, Sxx: 42, Syy: 42, Sxy: 40,
    varianceX: 6, varianceY: 6, covariance: 40 / 7,
    standardDeviationX: Math.sqrt(6), standardDeviationY: Math.sqrt(6) };
  assert.deepEqual(Object.keys(api.statistics).sort(), Object.keys(expected).sort());
  for (const [key, value] of Object.entries(expected)) close(api.statistics[key], value);
  assert.equal(api.statistics.covariance, 40 / 7, 'State retains full precision');
});

for (const input of ['1,2\n2,3', 'x,y\n1,2\n2,3', '\n x , y \r\n\n 1 , 2 \r\n 2, 3 \n']) {
  test(`HW8 parser accepts optional first exact lowercase header and whitespace: ${JSON.stringify(input)}`, () => {
    assert.deepEqual(plain(fresh().parseDataset(input)), [{ x: 1, y: 2 }, { x: 2, y: 3 }]);
  });
}

test('HW8 parser: signs, decimal forms, scientific notation and genuine zero mantissas', () => {
  assert.deepEqual(plain(fresh().parseDataset('x,y\n -1.5, +.25\n+2., -2E-3\n0e99,-0.000e-999')),
    [{ x: -1.5, y: 0.25 }, { x: 2, y: -0.002 }, { x: 0, y: 0 }]);
});

test('HW8 parser: significant decimal digits survive conversion; equivalent spellings are accepted', () => {
  const api = fresh();
  for (const token of ['1.0000000000000001', '0.10000000000000001', '9007199254740991.1',
    '1.234567890123456789', '1.00000000000000001e-150']) {
    assert.throws(() => api.parseDataset(`${token},1\n2,3`), /significant decimal digits/);
  }
  assert.deepEqual(plain(api.parseDataset('+00012.00E-2,-0.000e-999\n.2500,2.5000e+1')),
    [{ x: 0.12, y: 0 }, { x: 0.25, y: 25 }]);
  assert.equal(api.parseDataset('9007199254740991,1\n2,3')[0].x, Number.MAX_SAFE_INTEGER);
  assert.equal(api.parseDataset('1.2345678901234567,1\n2,3')[0].x, 1.2345678901234567);
});

const invalid = [
  '', 'x,y', '1,2', '1,2\n3', '1,2\n3,4,5', '1,2\n,4', '1,2\n3,',
  '1,2\ncat,4', '1,2\nNaN,4', '1,2\nInfinity,4', '1,2\n-Infinity,4',
  '1,2\n0x10,4', '1,2\n1_000,4', '1,2\n1foo,4', '1,2\n1e,4',
  'x,y\nx,y\n1,2\n3,4', '1,2\nx,y\n3,4', 'y,x\n1,2\n3,4',
  'X,Y\n1,2\n3,4', 'x,z\n1,2\n3,4', '"x","y"\n1,2\n3,4',
  '"1",2\n3,4', '"1,2",3\n3,4', '1;2\n3;4', '1,2\n<script>,4',
  '1e309,1\n2,3', '1e-999,1\n2,3', '1e-320,1\n2,3',
  '9007199254740993,1\n2,3', '1e308,1\n-1e308,2'
];
for (const input of invalid) {
  test(`HW8 parser rejects malformed, unsafe or underflowing input: ${JSON.stringify(input)}`, () => {
    assert.throws(() => fresh().parseDataset(input));
  });
}

test('HW8 parser: documented 5,000 pairs and text size limits are enforced', () => {
  const api = fresh();
  assert.equal(api.parseDataset(Array(5000).fill('1,2').join('\n')).length, 5000);
  assert.throws(() => api.parseDataset(Array(5001).fill('1,2').join('\n')), /5,000/);
  assert.throws(() => api.parseDataset(' '.repeat(1000001)), /1,000,000/);
  assert.throws(() => api.parseDataset(null), /must be text/);
});

test('HW8 validation: pure API rejects invalid pairs, sparse arrays, nonnumbers and unsafe magnitudes', () => {
  const api = fresh();
  for (const pairs of [null, [], [{ x: 1, y: 2 }], [null, null], new Array(2),
    [{ x: '1', y: 2 }, { x: 3, y: 4 }], [{ x: 1, y: NaN }, { x: 3, y: 4 }],
    [{ x: 1, y: Infinity }, { x: 3, y: 4 }], [{ x: 1e308, y: 1 }, { x: -1e308, y: 2 }]]) {
    assert.throws(() => api.validateDataset(pairs));
    assert.throws(() => api.describeDataset(pairs));
  }
});

test('HW8 descriptive: two observations, negative covariance and n−1 convention', () => {
  const s = fresh().describeDataset([{ x: -1, y: 4 }, { x: 3, y: -2 }]);
  assert.deepEqual(plain(s), { n: 2, meanX: 1, meanY: 1, Sxx: 8, Syy: 18, Sxy: -12,
    varianceX: 8, varianceY: 18, covariance: -12,
    standardDeviationX: Math.sqrt(8), standardDeviationY: Math.sqrt(18) });
});

test('HW8 descriptive: decimals and negative values have independently known centered sums', () => {
  const s = fresh().describeDataset([{ x: -1.5, y: 0.5 }, { x: -0.5, y: 2.5 }, { x: 0.5, y: 4.5 }]);
  for (const [key, expected] of Object.entries({ n: 3, meanX: -0.5, meanY: 2.5, Sxx: 2,
    Syy: 8, Sxy: 4, varianceX: 1, varianceY: 4, covariance: 2, standardDeviationX: 1, standardDeviationY: 2 })) {
    assert.equal(s[key], expected, key);
  }
});

test('HW8 descriptive: constant X, constant Y and both constant give exact zero dispersions', () => {
  const api = fresh();
  const x = api.describeDataset([{ x: 7, y: 2 }, { x: 7, y: 4 }]);
  assert.equal(x.Sxx, 0); assert.equal(x.Sxy, 0); assert.equal(x.varianceX, 0);
  assert.equal(x.standardDeviationX, 0); assert.equal(x.covariance, 0); assert.equal(x.Syy, 2);
  const y = api.describeDataset([{ x: 2, y: -7 }, { x: 4, y: -7 }]);
  assert.equal(y.Syy, 0); assert.equal(y.Sxy, 0); assert.equal(y.varianceY, 0);
  assert.equal(y.standardDeviationY, 0); assert.equal(y.covariance, 0); assert.equal(y.Sxx, 2);
  const both = api.describeDataset([{ x: -7, y: 1e-200 }, { x: -7, y: 1e-200 }]);
  assert.equal(both.meanX, -7); assert.equal(both.meanY, 1e-200);
  for (const key of ['Sxx', 'Syy', 'Sxy', 'varianceX', 'varianceY', 'covariance', 'standardDeviationX', 'standardDeviationY']) {
    assert.equal(both[key], 0, key);
  }
});

test('HW8 numerical stability: large offset with unit-scale dispersion retains exact moments', () => {
  const api = fresh();
  const points = [0, 1, 2].map(v => ({ x: 1e15 + v, y: -1e15 + 2 * v }));
  const s = api.describeDataset(points);
  assert.equal(s.meanX, 1e15 + 1); assert.equal(s.meanY, -1e15 + 2);
  assert.equal(s.Sxx, 2); assert.equal(s.Syy, 8); assert.equal(s.Sxy, 4);
  assert.equal(s.varianceX, 1); assert.equal(s.varianceY, 4); assert.equal(s.covariance, 2);
  assert.deepEqual(plain(s), plain(api.describeDataset([...points].reverse())));
});

test('HW8 numerical stability: compensated means and large opposite coordinates', () => {
  const s = fresh().describeDataset([{ x: -1e15, y: 1e15 }, { x: 0, y: 0 }, { x: 1e15, y: -1e15 }]);
  assert.equal(s.meanX, 0); assert.equal(s.meanY, 0);
  close(s.Sxx, 2e30); close(s.Syy, 2e30); close(s.Sxy, -2e30);
  close(s.varianceX, 1e30); close(s.standardDeviationY, 1e15);
});

test('HW8 numerical stability: tiny representable dispersions, zero covariance and underflow rejection', () => {
  const api = fresh();
  const tiny = api.describeDataset([{ x: -1e-150, y: -2e-150 }, { x: 1e-150, y: 2e-150 }]);
  close(tiny.Sxx, 2e-300); close(tiny.Syy, 8e-300); close(tiny.Sxy, 4e-300);
  close(tiny.standardDeviationX, Math.sqrt(2) * 1e-150);
  const zero = api.describeDataset([{ x: -1, y: 1 }, { x: 0, y: -2 }, { x: 1, y: 1 }]);
  assert.equal(zero.Sxy, 0); assert.equal(zero.covariance, 0);
  for (const magnitude of [1e-160, 1e-200]) {
    assert.throws(() => api.describeDataset([{ x: magnitude, y: 0 }, { x: -magnitude, y: 1 }]), /Numerical/);
  }
});

test('HW8 descriptive: normalized moments agree with unnormalized sums for all 5,000 observations', () => {
  const api = fresh();
  const points = Array.from({ length: 5000 }, (_, i) => ({ x: i + 1, y: 2 * (i + 1) }));
  const s = api.describeDataset(points);
  assert.equal(s.n, 5000); assert.equal(s.meanX, 2500.5); assert.equal(s.meanY, 5001);
  // Sum (i − (n+1)/2)² = n(n²−1)/12, independent of production calculations.
  assert.equal(s.Sxx, 10416666250); assert.equal(s.Sxy, 20833332500);
  assert.equal(s.Syy, 41666665000);
  assert.equal(s.Sxx, s.varianceX * 4999);
  assert.equal(s.Syy, s.varianceY * 4999);
  assert.equal(s.Sxy, s.covariance * 4999);
});

test('HW8 state: pure methods do not mutate inputs; apply/reset are atomic and protect public data', () => {
  const api = fresh();
  const input = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
  const before = JSON.stringify(input);
  api.validateDataset(input); api.describeDataset(input); api.parseDataset('1,2\n3,4');
  assert.equal(JSON.stringify(input), before);
  api.applyDataset('-1,4\n3,-2');
  const dataset = api.dataset, stats = api.statistics;
  for (const bad of ['1,2\nno,4', '1e308,0\n2,3', '1e-200,1\n-1e-200,2', '1.0000000000000001,1\n2,3']) {
    assert.throws(() => api.applyDataset(bad));
    assert.equal(api.dataset, dataset); assert.equal(api.statistics, stats);
  }
  assert.ok(Object.isFrozen(api.dataset)); assert.ok(Object.isFrozen(api.dataset[0]));
  assert.throws(() => { api.dataset[0].x = 100; });
  assert.throws(() => { api.statistics.Sxx = -1; });
  api.resetDataset(); assert.deepEqual(plain(api.dataset), original);
  assert.equal(api.statistics.Sxx, 42);
});

test('HW8 formatting: readable finite precision never alters numerical state', () => {
  const api = fresh();
  assert.equal(api.formatNumber(0), '0'); assert.equal(api.formatNumber(-0), '0');
  assert.equal(api.formatNumber(40 / 7), '5.71428571429');
  assert.equal(api.statistics.covariance, 40 / 7);
  assert.equal(api.formatNumber(1e-150), '1e-150');
  assert.equal(api.formatNumber(Number.MAX_VALUE), '1.79769313486e+308');
  assert.throws(() => api.formatNumber(Infinity)); assert.throws(() => api.formatNumber(NaN));
});
