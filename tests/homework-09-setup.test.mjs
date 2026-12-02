import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const page = new URL('../homework-09/index.html', import.meta.url);
const html = readFileSync(page, 'utf8');
const source = readFileSync(new URL('script.js', page), 'utf8');
const text = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '')
  .replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&').replace(/\s+/g, ' ');
const sections = ['dataset', 'pearson', 'regression-yx', 'regression-xy', 'identity', 'independence', 'conclusions'];
const api = vm.runInNewContext(source + '\nCorrelationRegression');

test('HW8 setup: files, metadata, shared assets and valid local navigation', () => {
  assert.ok(existsSync(page));
  assert.ok(existsSync(new URL('script.js', page)));
  assert.match(html, /^<!DOCTYPE html>/i);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<meta charset="UTF-8">/);
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1.0"/);
  assert.match(html, /href="\.\.\/css\/style.css"/);
  assert.match(html, /<script src="script.js" defer><\/script>/);
  assert.match(html, /href="\.\.\/index.html" class="homework-button">← Back to homepage/);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of html.matchAll(/aria-labelledby="([^"]+)"/g)) assert.ok(ids.includes(id));
  for (const [, ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (ref.startsWith('#')) assert.ok(ids.includes(ref.slice(1)), ref);
    else {
      if (ref.startsWith('https:')) {
        assert.equal(ref, 'https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js');
        continue;
      }
      assert.ok(existsSync(new URL(ref, page)), ref);
    }
  }
});

test('HW8 setup: assignment and seven ordered sections are complete', () => {
  assert.match(text, /HW 8 — Correlation & Linear Regression/);
  assert.match(text, /Step 8 of 8 — Completed/);
  const actual = [...html.matchAll(/<section class="card" aria-labelledby="([^"]+)">/g)].map(m => m[1]);
  assert.deepEqual(actual, ['assignment', ...sections]);
  assert.deepEqual([...html.matchAll(/<li><a href="#([^"]+)">/g)].map(m => m[1]), sections);
  for (const id of sections) {
    const body = html.split(`<section class="card" aria-labelledby="${id}">`)[1].split('</section>')[0];
    assert.match(body, /<h2 id=/);
    assert.doesNotMatch(body, /not yet implemented/i);
  }
  assert.match(html, /id="independence-proof"/);
  assert.match(html, /id="original-reference-scope"/);
});

test('HW8 theory: centered sums, covariance, Pearson and nonzero variability', () => {
  for (const formula of ['Sxx = Σ(x_i − x̄)²', 'Syy = Σ(y_i − ȳ)²',
    'Sxy = Σ(x_i − x̄)(y_i − ȳ)', 's_xy = Sxy / (n − 1)', 'r = Sxy / √(Sxx × Syy)']) {
    assert.ok(text.includes(formula), formula);
  }
  assert.match(text, /all sums below run from i = 1 to n/);
  assert.match(text, /For n > 1, the sample covariance/);
  assert.match(text, /defined only when both variables have nonzero variability: Sxx > 0 and Syy > 0/);
  assert.match(text, /either variable is constant, r is undefined/);
  for (const phrase of ['Positive linear correlation', 'Negative linear correlation', 'Zero linear correlation',
    'nonlinear dependence may still exist', 'Correlation does not establish causation']) assert.ok(text.includes(phrase));
});

test('HW8 theory: both OLS directions, minimization and applicability conditions', () => {
  for (const formula of ['Ŷ = a + bX', 'b = b_YX = Sxy / Sxx', 'a = ȳ − bx̄',
    'X̂ = c + dY', 'd = b_XY = Sxy / Syy', 'c = x̄ − dȳ']) assert.ok(text.includes(formula), formula);
  assert.match(text, /OLS.*with an intercept/);
  assert.match(text, /minimizes the sum of squared vertical deviations/);
  assert.match(text, /minimizing squared deviations in X/);
  assert.match(text, /unique slope and intercept require Sxx > 0/);
  assert.match(text, /unique slope and intercept require Syy > 0/);
  assert.match(text, /not obtained by algebraically inverting the first/);
  assert.match(text, /d is not generally 1\/b/);
});

test('HW8 theory: slope product is squared correlation; square root loses the sign', () => {
  for (const formula of ['b_YX × b_XY = r²', '√(b_YX × b_XY) = |r|',
    'r = sign(b_YX) × √(b_YX × b_XY)', 'sign(0) = 0']) assert.ok(text.includes(formula), formula);
  assert.match(text, /same paired observations, assuming Sxx > 0 and Syy > 0/);
  assert.match(text, /both slopes have the same sign as the covariance/);
  assert.match(text, /covariance is zero, both slopes are zero/);
  assert.match(text, /Mathematical proof/);
  assert.match(text, /Live numerical verification/);
});

test('HW8 theory: population independence, moments, uncorrelation and causality', () => {
  for (const formula of ['P(X ∈ A, Y ∈ B) = P(X ∈ A) P(Y ∈ B)',
    'Cov(X, Y) = E[(X − E[X])(Y − E[Y])]', 'Cov(X, Y) = 0']) assert.ok(text.includes(formula), formula);
  for (const pattern of [/finite second moments/i, /Independence implies zero covariance/i,
    /Zero correlation does not generally imply independence/i,
    /sample covariance[^.]*not[^.]*population independence/i,
    /Statistical association[^.]*not[^.]*causality/i]) assert.match(text, pattern);
  assert.match(html, /id="independence-proof"/);
  assert.match(html, /id="nonlinear-counterexample"/);
  assert.doesNotMatch(text, /not yet implemented/i);
});

test('HW8 dataset: synthetic finite numeric pairs, variable coordinates and imperfect positive association', () => {
  assert.match(text, /Synthetic illustrative data/);
  assert.match(text, /CorrelationRegression.dataset/);
  assert.match(source, /Synthetic illustrative data/);
  assert.ok(Array.isArray(api.dataset));
  assert.ok(api.dataset.length >= 8);
  for (const pair of api.dataset) {
    assert.deepEqual(Object.keys(pair).sort(), ['x', 'y']);
    assert.equal(typeof pair.x, 'number');
    assert.equal(typeof pair.y, 'number');
    assert.ok(Number.isFinite(pair.x) && Number.isFinite(pair.y));
  }
  // Test-only arithmetic checks the fixture contract independently of the descriptive implementation.
  const n = api.dataset.length;
  const mx = api.dataset.reduce((s, p) => s + p.x, 0) / n;
  const my = api.dataset.reduce((s, p) => s + p.y, 0) / n;
  const xx = api.dataset.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  const yy = api.dataset.reduce((s, p) => s + (p.y - my) ** 2, 0);
  const xy = api.dataset.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
  assert.ok(xx > 0 && yy > 0);
  assert.ok(xy > 0 && xy ** 2 < xx * yy);
});

test('HW8 setup: safe rendering and read-only theoretical/conclusion sections', () => {
  assert.deepEqual(Object.keys(api), ['limits', 'defaultDataset', 'examples', 'pearsonTolerance', 'regressionTolerance', 'identityTolerances', 'parseDataset', 'validateDataset',
    'describeDataset', 'computePearsonCorrelation', 'computeRegressionYOnX', 'computeRegressionXOnY', 'verifyCorrelationRegressionIdentity', 'formatNumber', 'dataset', 'statistics',
    'pearson', 'regressionYOnX', 'regressionXOnY', 'identity', 'activeExample', 'applyDataset', 'resetDataset', 'loadExample']);
  assert.doesNotMatch(source, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval)\b/);
  assert.doesNotMatch(html, /\bon\w+\s*=/i);
  const future = html.slice(html.indexOf('<section class="card" aria-labelledby="independence">'));
  assert.doesNotMatch(future, /<(?:canvas|input|button|select|output|form)\b/i);
  const formulas = [...html.matchAll(/<p class="formula">([^<]*)<\/p>/g)].map(m => m[1]);
  for (const formula of formulas) {
    assert.doesNotMatch(formula, /^(?:r|Sxx|Syy|Sxy|b_YX|b_XY|[abcd])\s*=\s*[−-]?\d+(?:\.\d+)?\b/);
  }
  assert.equal((html.match(/<script\b/g) || []).length, 2);
});
