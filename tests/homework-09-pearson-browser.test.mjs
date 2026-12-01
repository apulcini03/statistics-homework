import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { startBrowser } from './browser-helper.mjs';

let browser;
before(async () => { browser = await startBrowser(); });
after(async () => {
  if (browser) {
    await browser.close();
    assert.deepEqual(browser.exceptions, [], 'No unhandled JavaScript exceptions');
  }
});
const text = id => browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const load = async id => { await browser.set('pearson-example', id); await browser.click('load-example'); };
const apply = async input => { await browser.set('dataset-input', input); await browser.click('apply-dataset'); };
const snapshot = () => browser.evaluate(`({
  data: CorrelationRegression.dataset, stats: CorrelationRegression.statistics, pearson: CorrelationRegression.pearson,
  example: CorrelationRegression.activeExample,
  source: document.getElementById('active-dataset-source').textContent,
  description: document.getElementById('example-description').textContent,
  panel: document.getElementById('pearson-results').textContent,
  interpretation: document.getElementById('pearson-interpretation').textContent,
  table: document.getElementById('observations-body').textContent,
  chart: typeof Chart === 'undefined' ? null : (() => {
    const c = Chart.getChart('dataset-scatter');
    return { id: c.id, type: c.config.type, data: c.data.datasets.filter(d => d.label === 'Active observations (X, Y)').map(d => d.data),
      lines: c.data.datasets.filter(d => d.label === 'Active observations (X, Y)').map(d => d.showLine), instances: Object.keys(Chart.instances).length };
  })()
})`);

test('HW8 Pearson UI: initial r, absolute value and interpretation reuse the original active data', async () => {
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  const state = await snapshot();
  assert.equal(await text('pearson-status'), 'Defined');
  assert.equal(await text('pearson-r'), '0.952380952381');
  assert.equal(await text('pearson-absolute'), '0.952380952381');
  assert.equal(await text('pearson-direction'), 'Positive');
  assert.ok(Math.abs(state.pearson.r - 20 / 21) < 2e-15);
  assert.notEqual(state.pearson.r, Number(await text('pearson-r')));
  assert.match(state.source, /Synthetic example A/);
  assert.match(state.interpretation, /linear association is positive/);
  assert.match(state.interpretation, /does not establish causality/);
  assert.equal(state.chart.type, 'scatter'); assert.equal(state.chart.instances, 1);
  assert.deepEqual(state.chart.data, [state.data]); assert.deepEqual(state.chart.lines, [false]);
  assert.equal(await browser.evaluate("document.querySelectorAll('canvas').length"), 1);
  assert.equal(await browser.evaluate("document.querySelector('label[for=\"pearson-example\"]').textContent"), 'Choose a synthetic example');
});

test('HW8 Pearson UI: choosing alone is inert; repeated example loads update all views and replace one scatter', async () => {
  const before = await snapshot();
  await browser.set('pearson-example', 'D');
  assert.deepEqual(await snapshot(), before);
  for (const id of ['B', 'C', 'D', 'A', 'D', 'B', 'C', 'A']) {
    const previousId = (await snapshot()).chart.id;
    await load(id);
    const state = await snapshot();
    const expected = { A: 20 / 21, B: 1, C: -1, D: 0 }[id];
    assert.ok(Math.abs(state.pearson.r - expected) < 2e-15);
    assert.equal(state.example, id); assert.match(state.source, new RegExp('Synthetic example ' + id));
    assert.notEqual(state.chart.id, previousId); assert.equal(state.chart.instances, 1);
    assert.equal(await browser.evaluate(`Chart.instances[${previousId}] === undefined`), true);
    assert.deepEqual(state.chart.data, [state.data]); assert.deepEqual(state.chart.lines, [false]);
    assert.equal(state.stats.n, state.data.length);
    assert.equal(await browser.evaluate("document.querySelectorAll('#observations-body tr').length"), state.data.length);
    assert.equal(await browser.evaluate("document.getElementById('dataset-input').value"), 'x,y\n' + state.data.map(p => `${p.x},${p.y}`).join('\n'));
    assert.equal(await text('pearson-direction'), expected > 0 ? 'Positive' : expected < 0 ? 'Negative' : 'No linear correlation');
  }
});

test('HW8 Pearson UI: nonlinear example has r = 0 without an independence or causality claim', async () => {
  await load('D');
  const state = await snapshot();
  assert.equal(state.stats.Sxx, 10); assert.equal(state.stats.Syy, 14); assert.equal(state.stats.Sxy, 0);
  assert.equal(state.pearson.r, 0); assert.equal(await text('pearson-r'), '0');
  assert.equal(await text('pearson-absolute'), '0'); assert.equal(await text('pearson-direction'), 'No linear correlation');
  assert.deepEqual(state.data, [{ x: -2, y: 4 }, { x: -1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 4 }]);
  assert.match(state.description, /Y = X²/); assert.match(state.description, /dependent despite zero linear correlation/);
  assert.match(state.interpretation, /r = 0 does not imply independence/);
});

test('HW8 Pearson UI: unapplied text keeps active results; applying manual data clears example attribution', async () => {
  const before = await snapshot();
  await browser.set('dataset-input', '0,3\n2,1');
  assert.deepEqual(await snapshot(), before);
  assert.match(await text('editor-state'), /Unapplied editor changes/);
  await browser.click('apply-dataset');
  const state = await snapshot();
  assert.equal(state.example, null); assert.equal(await text('pearson-r'), '-1');
  assert.equal(await text('pearson-direction'), 'Negative'); assert.match(state.source, /Custom data/);
  assert.doesNotMatch(state.source, /example D/); assert.doesNotMatch(state.description, /Y = X²/);
  assert.equal(await browser.evaluate("document.getElementById('pearson-example').value"), '');
  assert.deepEqual(state.chart.data, [[{ x: 0, y: 3 }, { x: 2, y: 1 }]]);
  const after = await snapshot();
  await browser.click('load-example');
  assert.deepEqual(await snapshot(), after);
  assert.match(await text('example-feedback'), /Choose a synthetic example/);
});

test('HW8 Pearson UI: malformed, overflowing and underflowing edits preserve Pearson and example state', async () => {
  await load('C');
  const before = await snapshot();
  for (const input of ['x,y\nNaN,2\n3,4', 'x,y\nx,y\n1,2\n3,4',
    '1e308,2\n3,4', '-1e-200,1\n1e-200,2', '1.0000000000000001,1\n2,3']) {
    await apply(input);
    assert.deepEqual(await snapshot(), before, input);
    assert.doesNotMatch(await text('dataset-feedback'), /^Applied/);
  }
});

test('HW8 Pearson UI: constants are Undefined and valid data/reset remove obsolete undefined results', async () => {
  for (const input of ['7,1\n7,3', '1,7\n3,7', '7,7\n7,7']) {
    await apply(input);
    const state = await snapshot();
    assert.equal(state.pearson.status, 'undefined'); assert.equal(state.pearson.r, null);
    for (const id of ['pearson-status', 'pearson-r', 'pearson-absolute', 'pearson-direction']) assert.equal(await text(id), 'Undefined');
    assert.match(state.interpretation, /constant/); assert.match(state.source, /Custom data/);
  }
  await apply('-1,4\n3,-2');
  assert.equal(await text('pearson-status'), 'Defined'); assert.equal(await text('pearson-r'), '-1');
  assert.doesNotMatch(await text('pearson-interpretation'), /constant/);
  await browser.click('reset-dataset');
  const state = await snapshot();
  assert.equal(state.example, 'A'); assert.equal(state.stats.n, 8);
  assert.equal(await text('pearson-r'), '0.952380952381'); assert.match(state.source, /Synthetic example A/);
  assert.equal(state.chart.instances, 1); assert.equal(state.chart.data[0].length, 8);
});

test('HW8 Pearson UI: large offsets and tiny valid data keep coefficients synchronized', async () => {
  await apply('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000002,1000000000000004');
  assert.equal(await text('pearson-r'), '1'); assert.equal((await snapshot()).stats.Sxy, 4);
  await apply('-1e-150,-2e-150\n1e-150,2e-150');
  assert.equal(await text('pearson-r'), '1');
  const state = await snapshot();
  assert.equal(state.stats.Sxx, 2e-300); assert.equal(state.stats.Sxy, 4e-300);
  assert.deepEqual(state.chart.data, [[{ x: -1e-150, y: -2e-150 }, { x: 1e-150, y: 2e-150 }]]);
});

test('HW8 Pearson UI: blocked Chart.js leaves every example, manual apply and reset operational', async () => {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*cdn.jsdelivr.net*'] });
  await browser.navigate(9);
  assert.equal(await browser.evaluate('typeof Chart'), 'undefined');
  for (const [id, r] of [['B', '1'], ['C', '-1'], ['D', '0'], ['A', '0.952380952381']]) {
    await load(id); assert.equal(await text('pearson-r'), r);
    assert.match(await text('chart-warning'), /Chart.js is unavailable/);
  }
  await apply('7,1\n7,3'); assert.equal(await text('pearson-r'), 'Undefined');
  await apply('-1,4\n3,-2'); assert.equal(await text('pearson-r'), '-1');
  assert.match(await text('active-dataset-source'), /Custom data/);
  await browser.click('reset-dataset'); assert.equal(await text('pearson-r'), '0.952380952381');
  await browser.send('Network.setBlockedURLs', { urls: [] });
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  assert.equal((await snapshot()).chart.instances, 1);
});

for (const width of [320, 768, 1440]) {
  test(`HW8 Pearson UI: example, custom/undefined and reset states fit ${width}px without clipping`, async () => {
    await browser.viewport(width);
    for (const action of ['A', 'B', 'C', 'D', 'constant', 'reset']) {
      if (action === 'constant') await apply('7,1\n7,3');
      else if (action === 'reset') await browser.click('reset-dataset');
      else await load(action);
      const layout = await browser.evaluate(`(() => {
        const width = document.documentElement.clientWidth;
        return { width, scroll: document.documentElement.scrollWidth,
          overflowing: [...document.querySelectorAll('body *')].filter(e => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && (r.left < -1 || r.right > width + 1 || e.scrollWidth > e.clientWidth + 1);
          }).map(e => e.tagName + '#' + e.id),
          clipping: [...document.querySelectorAll('main, section, #pearson-results')]
            .some(e => ['hidden', 'clip'].includes(getComputedStyle(e).overflowX)) };
      })()`);
      assert.ok(layout.scroll <= layout.width, JSON.stringify(layout));
      assert.deepEqual(layout.overflowing, [], action); assert.equal(layout.clipping, false);
    }
  });
}
