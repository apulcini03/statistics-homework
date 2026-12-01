import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../homework-09/script.js', import.meta.url), 'utf8');
const fresh = () => vm.runInNewContext(source + '\nCorrelationRegression');
const plain = value => JSON.parse(JSON.stringify(value));
const close = (actual, expected, tolerance = 3e-14) => {
  assert.ok(Number.isFinite(actual), `Expected a finite value, received ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), 1e-300), `${actual} != ${expected}`);
};
const fit = (api, points) => api.computeRegressionYOnX(points, api.describeDataset(points));
// Exact rational predictions and residuals, obtained independently on paper.
const predictedNumerators = [91, 131, 171, 211, 251, 291, 331, 371];
const residualNumerators = [-7, -5, 39, -43, 1, 45, -37, 7];

test('HW8 OLS YX: original coefficients, residual SSE, SSR, SST and R² match exact references', () => {
  const api = fresh(), m = api.regressionYOnX;
  assert.equal(m.status, 'defined'); assert.equal(m.n, 8);
  close(m.a, 17 / 14); close(m.b, 20 / 21);
  close(m.SSE, 82 / 21); assert.equal(m.SST, 42); close(m.SSR, 800 / 21);
  close(m.rSquared, 400 / 441);
  assert.equal(m.rSquaredStatus, 'defined');
  for (let i = 0; i < 8; i++) {
    close(m.predictions[i], predictedNumerators[i] / 42);
    close(m.residuals[i], residualNumerators[i] / 42);
    close(m.predictions[i], m.a + m.b * api.dataset[i].x);
    assert.ok(Math.abs(m.residuals[i] - (api.dataset[i].y - m.predictions[i])) < 2e-15);
  }
  assert.equal(m.checks.decomposition, 'pass'); assert.equal(m.checks.pearson, 'pass');
  assert.equal(api.regressionTolerance, 256 * Number.EPSILON);
});

test('HW8 OLS YX: normal equations, mean point and decomposition independently verify the fit', () => {
  const api = fresh(), m = api.regressionYOnX, s = api.statistics;
  assert.ok(Math.abs(m.residuals.reduce((sum, r) => sum + r, 0)) < 5e-15);
  assert.ok(Math.abs(m.residuals.reduce((sum, r, i) => sum + (api.dataset[i].x - 4.5) * r, 0)) < 1e-14);
  close(m.a + m.b * 4.5, 5.5);
  close(m.SSR + m.SSE, 42);
  close(m.SSE, m.residuals.reduce((sum, r) => sum + r * r, 0));
  close(m.rSquared, (20 / 21) ** 2);
  close(m.rSquared, api.pearson.r ** 2);
  close(m.SSE, s.Syy - s.Sxy ** 2 / s.Sxx, 1e-13);
  assert.deepEqual(plain(m.linePoints), [
    { x: 1, y: m.predictions[0] }, { x: 8, y: m.predictions[7] }
  ]);
});

for (const [id, a, b, SST] of [['B', 1, 2, 20], ['C', 5, -3, 45]]) {
  test(`HW8 OLS YX: exact synthetic example ${id} is fitted without residuals`, () => {
    const api = fresh(); api.loadExample(id); const m = api.regressionYOnX;
    assert.equal(m.status, 'defined'); assert.equal(m.a, a); assert.equal(m.b, b);
    assert.equal(m.SSE, 0); assert.equal(m.SST, SST); assert.equal(m.SSR, SST); assert.equal(m.rSquared, 1);
    assert.deepEqual(plain(m.predictions), plain(api.dataset.map(p => p.y)));
    assert.deepEqual(plain(m.residuals), [0, 0, 0, 0]);
  });
}

test('HW8 OLS YX: nonlinear Y = X² has a horizontal least-squares fit, not a quadratic fit', () => {
  const api = fresh(); api.loadExample('D'); const m = api.regressionYOnX;
  assert.equal(m.a, 2); assert.equal(m.b, 0); assert.equal(m.SSE, 14);
  assert.equal(m.SST, 14); assert.equal(m.SSR, 0); assert.equal(m.rSquared, 0);
  assert.deepEqual(plain(m.predictions), [2, 2, 2, 2, 2]);
  assert.deepEqual(plain(m.residuals), [2, -1, -2, -1, 2]);
});

test('HW8 OLS YX: other zero covariance gives a horizontal mean response', () => {
  const api = fresh(); const m = fit(api, [{ x: -1, y: 1 }, { x: 0, y: -2 }, { x: 1, y: 1 }]);
  assert.equal(m.status, 'defined'); assert.equal(m.b, 0); assert.equal(m.a, 0);
  assert.equal(m.SSE, 6); assert.equal(m.rSquared, 0);
});

for (const points of [[{ x: 7, y: 2 }, { x: 7, y: 4 }], [{ x: 7, y: 7 }, { x: 7, y: 7 }]]) {
  test(`HW8 OLS YX: constant X gives Undefined, including both variables constant: ${JSON.stringify(points)}`, () => {
    const m = fit(fresh(), points);
    assert.equal(m.status, 'undefined'); assert.equal(m.a, null); assert.equal(m.b, null);
    assert.equal(m.SSE, null); assert.equal(m.rSquared, null);
    assert.deepEqual(plain(m.predictions), []); assert.deepEqual(plain(m.residuals), []);
    assert.deepEqual(plain(m.linePoints), []); assert.match(m.reason, /not uniquely identifiable/);
  });
}

test('HW8 OLS YX: constant Y has a defined horizontal line and undefined R²', () => {
  const m = fit(fresh(), [{ x: -1, y: 7 }, { x: 1, y: 7 }, { x: 3, y: 7 }]);
  assert.equal(m.status, 'defined'); assert.equal(m.a, 7); assert.equal(m.b, 0);
  assert.equal(m.SSE, 0); assert.equal(m.SST, 0); assert.equal(m.SSR, 0);
  assert.equal(m.rSquared, null); assert.equal(m.rSquaredStatus, 'undefined');
  assert.equal(m.checks.pearson, 'not-applicable'); assert.match(m.rSquaredReason, /SST = 0/);
  assert.deepEqual(plain(m.predictions), [7, 7, 7]);
});

test('HW8 OLS YX: two observations define an exact line with independently known coefficients', () => {
  const m = fit(fresh(), [{ x: -1, y: 4 }, { x: 3, y: -2 }]);
  assert.equal(m.a, 2.5); assert.equal(m.b, -1.5); assert.equal(m.SSE, 0);
  assert.equal(m.rSquared, 1); assert.deepEqual(plain(m.predictions), [4, -2]);
});

test('HW8 OLS YX: every one of 5,000 observations contributes to predictions and metrics', () => {
  const points = Array.from({ length: 5000 }, (_, i) => ({ x: i + 1, y: 2 * (i + 1) + 1 }));
  const m = fit(fresh(), points);
  assert.equal(m.status, 'defined'); assert.equal(m.n, 5000); assert.equal(m.a, 1); assert.equal(m.b, 2);
  assert.equal(m.predictions.length, 5000); assert.equal(m.residuals.length, 5000);
  assert.equal(m.predictions[4999], 10001); assert.equal(m.SSE, 0); assert.equal(m.rSquared, 1);
  assert.equal(m.SST, 41666665000); assert.equal(m.SSR, 41666665000);
});

test('HW8 OLS YX: centered residuals retain precision around large offsets', () => {
  const api = fresh();
  const points = api.defaultDataset.map(p => ({ x: p.x + 1e15, y: p.y + 1e15 }));
  const m = fit(api, points);
  assert.equal(m.status, 'defined'); close(m.b, 20 / 21); close(m.SSE, 82 / 21);
  for (let i = 0; i < points.length; i++) close(m.residuals[i], residualNumerators[i] / 42);
  assert.ok(Math.abs(m.residuals[0] - (points[0].y - m.predictions[0])) > 0.01,
    'Subtracting a rounded fitted value would lose meaningful residual precision');
  assert.equal(m.checks.decomposition, 'pass');
});

test('HW8 OLS YX: small nonperfect data preserve the reference fit when metric terms are normal', () => {
  const api = fresh(), scale = 2 ** -500;
  const m = fit(api, api.defaultDataset.map(p => ({ x: p.x * scale, y: p.y * scale })));
  assert.equal(m.status, 'defined'); close(m.b, 20 / 21);
  close(m.a, (17 / 14) * scale); close(m.SSE, (82 / 21) * scale * scale);
  close(m.rSquared, 400 / 441);
});

test('HW8 OLS YX: tiny perfect data fit exactly without artificial nonzero residuals', () => {
  const m = fit(fresh(), [{ x: -1e-150, y: -2e-150 }, { x: 1e-150, y: 2e-150 }]);
  assert.equal(m.status, 'defined'); assert.equal(m.a, 0); assert.equal(m.b, 2);
  assert.equal(m.SSE, 0); assert.equal(m.rSquared, 1); close(m.SSR, 8e-300);
});

test('HW8 OLS YX: directly accumulated SSE survives near-perfect algebraic cancellation', () => {
  const api = fresh(), delta = 2 ** -25;
  const points = [-2, -1, 0, 1, 2].map(x => ({ x, y: 2 * x + (x === 0 ? delta : 0) }));
  const s = api.describeDataset(points), m = api.computeRegressionYOnX(points, s);
  assert.equal(m.status, 'defined'); assert.ok(m.SSE > 0);
  close(m.SSE, (4 / 5) * delta ** 2, 1e-6);
  assert.ok(Math.abs((s.Syy - s.Sxy ** 2 / s.Sxx) - m.SSE) > m.SSE / 2,
    'The algebraic difference loses most or all of the residual information');
  const decimalPoints = [{x:-2,y:-0.5},{x:-1,y:-0.19999999999999998},{x:0,y:0.1},{x:1,y:0.4},{x:2,y:0.7}];
  const ds = api.describeDataset(decimalPoints), direct = api.computeRegressionYOnX(decimalPoints, ds);
  assert.ok(ds.Syy - ds.Sxy ** 2 / ds.Sxx < 0, 'Algebraic SSE can be slightly negative from rounding');
  assert.equal(direct.status, 'defined'); assert.ok(direct.SSE > 0, 'Residual SSE is neither negative nor clamped to zero');
});

test('HW8 OLS YX: excessive rounding of stored means is explicitly unavailable', () => {
  const api = fresh();
  const points = [0, 1, 3].map(x => ({ x: 1e15 + x, y: 1e15 + 2 * x }));
  const m = fit(api, points);
  assert.equal(m.status, 'unavailable'); assert.equal(m.a, null);
  assert.match(m.reason, /normal equations/); assert.deepEqual(plain(m.predictions), []);
});

test('HW8 OLS YX: unsupported nonzero squared residuals are unavailable, never forced to zero', () => {
  const api = fresh(), scale = 2 ** -510;
  const points = api.defaultDataset.map(p => ({ x: p.x * scale, y: p.y * scale }));
  const m = fit(api, points);
  assert.equal(m.status, 'unavailable'); assert.equal(m.SSE, null);
  assert.match(m.reason, /underflows|subnormal/);
});

test('HW8 OLS YX: coefficient, prediction, squared-error overflow and slope underflow are guarded', () => {
  const api = fresh(), points = [{ x: -2, y: -1 }, { x: 2, y: 1 }];
  // Deliberately inconsistent summaries exercise guards outside real editor states.
  const fixtures = [
    { n: 2, meanX: 0, meanY: 0, Sxx: 2 ** -1022, Syy: 2, Sxy: 10 },
    { n: 2, meanX: 0, meanY: 0, Sxx: 2 ** -1022, Syy: 2, Sxy: 3 },
    { n: 2, meanX: 0, meanY: 0, Sxx: 1, Syy: 2, Sxy: 1e200 },
    { n: 2, meanX: 0, meanY: 0, Sxx: 1e300, Syy: 2, Sxy: 1e-300 }
  ];
  for (const stats of fixtures) {
    const m = api.computeRegressionYOnX(points, stats);
    assert.equal(m.status, 'unavailable'); assert.equal(m.b, null); assert.equal(m.SSE, null);
    assert.match(m.reason, /overflows|underflows/);
  }
});

test('HW8 OLS YX: invalid datasets or mismatched summaries produce explanatory states', () => {
  const api = fresh(), points = [{ x: -1, y: 4 }, { x: 3, y: -2 }];
  const s = api.describeDataset(points);
  for (const bad of [null, [], [{ x: 1, y: 2 }], [{ x: NaN, y: 1 }, { x: 2, y: 3 }],
    [{ x: 1e308, y: 1 }, { x: 2, y: 3 }]]) assert.equal(api.computeRegressionYOnX(bad, s).status, 'unavailable');
  for (const stats of [null, {}, { ...s, n: 3 }, { ...s, Sxx: -1 }, { ...s, Sxy: Infinity },
    { ...s, meanY: NaN }, { ...s, meanX: 100 }, { ...s, Sxy: 0 }, { ...s, Syy: 1 }]) {
    const m = api.computeRegressionYOnX(points, stats);
    assert.equal(m.status, 'unavailable'); assert.ok(m.reason.length > 0); assert.equal(m.rSquared, null);
  }
});

test('HW8 OLS YX: pure API preserves inputs, returns frozen arrays and integrates atomic state updates', () => {
  const api = fresh(), points = plain(api.dataset), s = plain(api.statistics);
  const before = JSON.stringify({ points, s });
  const m = api.computeRegressionYOnX(points, s);
  assert.equal(JSON.stringify({ points, s }), before);
  assert.ok(Object.isFrozen(m)); assert.ok(Object.isFrozen(m.predictions)); assert.ok(Object.isFrozen(m.linePoints[0]));
  assert.throws(() => { m.predictions[0] = 100; });
  for (const id of ['D', 'B', 'C', 'A']) {
    api.loadExample(id);
    assert.deepEqual(plain(api.regressionYOnX), plain(api.computeRegressionYOnX(api.dataset, api.statistics)));
  }
  const previous = api.regressionYOnX;
  assert.throws(() => api.applyDataset('x,y\nNaN,2\n3,4')); assert.equal(api.regressionYOnX, previous);
  api.applyDataset('7,1\n7,3'); assert.equal(api.regressionYOnX.status, 'undefined');
  api.resetDataset(); close(api.regressionYOnX.a, 17 / 14);
  const forward = plain(api.regressionYOnX);
  assert.equal(api.computeRegressionXOnY(api.dataset, api.statistics).status, 'defined');
  assert.deepEqual(plain(api.regressionYOnX), forward, 'Inverse calculations do not alter the forward fit');
});
