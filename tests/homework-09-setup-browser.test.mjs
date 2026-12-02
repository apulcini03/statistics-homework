import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startBrowser } from './browser-helper.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
after(async () => {
  if (browser) {
    await browser.close();
    assert.deepEqual(browser.exceptions, [], 'No unhandled JavaScript exceptions');
  }
});

test('HW8 browser: English semantic structure, shared blue header, dataset and completed theory sections', async () => {
  await browser.navigate(9);
  const state = await browser.evaluate(`({
    language: document.documentElement.lang,
    headings: [...document.querySelectorAll('main > section > h2')].map(e => e.textContent),
    statuses: [...document.querySelectorAll('.status')].map(e => e.textContent),
    header: getComputedStyle(document.querySelector('header')).backgroundImage,
    styles: [...document.styleSheets].map(s => s.href),
    active: document.querySelectorAll('canvas, svg, input, select, button, output, form').length,
    resources: performance.getEntriesByType('resource').map(e => new URL(e.name).pathname),
    dataset: CorrelationRegression.dataset,
    api: Object.keys(CorrelationRegression)
  })`);
  assert.equal(state.language, 'en');
  assert.deepEqual(state.headings, ['Assignment', '1. Dataset & Descriptive Statistics', '2. Pearson Correlation',
    '3. Regression of Y on X', '4. Regression of X on Y', '5. Correlation–Regression Identity',
    '6. Independence & Uncorrelation', '7. Results & Conclusions']);
  assert.equal(state.statuses.length, 0);
  assert.equal(await browser.evaluate("document.querySelectorAll('#independence-proof, #nonlinear-counterexample, #original-reference-scope').length"), 3);
  assert.match(state.header, /linear-gradient.*22, 59, 115.*37, 99, 166/);
  assert.ok(state.styles.some(s => s?.endsWith('/css/style.css')));
  assert.equal(state.active, 8);
  assert.ok(state.resources.includes('/css/style.css'));
  assert.ok(state.resources.includes('/homework-09/script.js'));
  assert.ok(state.api.includes('describeDataset'));
  assert.ok(state.api.includes('verifyCorrelationRegressionIdentity'));
  assert.ok(state.api.includes('identity'));
  assert.ok(state.dataset.length >= 8);
  assert.ok(state.dataset.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

for (const width of [320, 768, 1440]) {
  test(`HW8 browser: all content and formulas fit at ${width}px`, async () => {
    await browser.navigate(9);
    await browser.viewport(width);
    const layout = await browser.evaluate(`(() => {
      const available = document.documentElement.clientWidth;
      return {
        available, scroll: document.documentElement.scrollWidth,
        overflowing: [...document.querySelectorAll('body *')].filter(e => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && (r.left < -1 || r.right > available + 1 || e.scrollWidth > e.clientWidth + 1);
        }).map(e => e.tagName + '#' + e.id),
        formulas: [...document.querySelectorAll('.formula')].every(e => e.getBoundingClientRect().height > 0),
        hiddenOverflow: [...document.querySelectorAll('html, body, main, section, .formula')]
          .some(e => ['hidden', 'clip'].includes(getComputedStyle(e).overflowX))
      };
    })()`);
    assert.ok(layout.scroll <= layout.available, JSON.stringify(layout));
    assert.deepEqual(layout.overflowing, []);
    assert.equal(layout.formulas, true);
    assert.equal(layout.hiddenOverflow, false, 'No clipping to conceal overflow');
  });
}

test('HW8 browser: all section links and return to homepage work', async () => {
  await browser.navigate(9);
  const ids = await browser.evaluate("[...document.querySelectorAll('nav a')].map(e => e.hash.slice(1))");
  assert.equal(ids.length, 7);
  for (const id of ids) {
    await browser.evaluate(`document.querySelector('nav a[href="#${id}"]').click()`);
    await browser.waitFor(`location.hash === '#${id}'`);
    assert.equal(await browser.evaluate(`document.getElementById('${id}').getBoundingClientRect().height > 0`), true);
  }
  await browser.evaluate("document.querySelector('a.homework-button').click()");
  await browser.waitFor("location.pathname === '/index.html' && document.readyState === 'complete'");
  assert.equal(await browser.evaluate("document.querySelector('h1').textContent.length > 0"), true);
  assert.equal(await browser.evaluate("document.querySelector('a[href=\"homework-09/index.html\"]') === null"), true,
    'This step does not publish an HW8 homepage link');
});
