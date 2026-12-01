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
const rows = () => browser.evaluate("[...document.querySelectorAll('#observations-body tr')].map(r => [...r.cells].map(c => c.textContent))");
const apply = async input => {
  await browser.set('dataset-input', input);
  await browser.click('apply-dataset');
};
const snapshot = () => browser.evaluate(`({
  dataset: CorrelationRegression.dataset, statistics: CorrelationRegression.statistics,
  table: document.getElementById('observations-body').textContent,
  panel: document.getElementById('dataset-statistics').textContent,
  chartNote: document.getElementById('chart-warning').textContent,
  chartId: typeof Chart === 'undefined' ? null : Chart.getChart('dataset-scatter')?.id
})`);
const chart = () => browser.evaluate(`(() => {
  const c = Chart.getChart('dataset-scatter');
  return { id: c.id, type: c.config.type, datasets: c.data.datasets.filter(d => d.label === 'Active observations (X, Y)').map(d => ({ data: d.data, showLine: d.showLine })),
    xType: c.options.scales.x.type, yType: c.options.scales.y.type,
    xLabel: c.options.scales.x.title.text, yLabel: c.options.scales.y.title.text,
    xMin: c.scales.x.min, yMin: c.scales.y.min, instances: Object.keys(Chart.instances).length,
    visiblePoints: c.getDatasetMeta(0).data.filter(p => !p.skip && Number.isFinite(p.x) && Number.isFinite(p.y)).length };
})()`);

test('HW8 dataset UI: initial eight pairs, full sample panel, accessible editor and one real scatter', async () => {
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  assert.deepEqual(await rows(), [['1', '1', '2'], ['2', '2', '3'], ['3', '3', '5'], ['4', '4', '4'],
    ['5', '5', '6'], ['6', '6', '8'], ['7', '7', '7'], ['8', '8', '9']]);
  const expected = { n: '8', meanX: '4.5', meanY: '5.5', varianceX: '6', varianceY: '6',
    covariance: '5.71428571429', standardDeviationX: '2.44948974278', standardDeviationY: '2.44948974278',
    Sxx: '42', Syy: '42', Sxy: '40' };
  for (const [key, value] of Object.entries(expected)) assert.equal(await text('stat-' + key), value);
  assert.equal((await snapshot()).statistics.covariance, 40 / 7);
  assert.match(await browser.evaluate("document.querySelector('section[aria-labelledby=\"dataset\"]').textContent"), /denominator n − 1/);
  assert.match(await text('input-help'), /first nonempty line/);
  assert.match(await text('input-help'), /Quoted fields and internal separators are not supported/);
  assert.match(await text('numeric-limits'), /2–5,000/);
  assert.equal(await browser.evaluate("document.querySelector('label[for=\"dataset-input\"]').textContent"), 'Paired observations (X,Y)');
  const c = await chart();
  assert.equal(c.type, 'scatter'); assert.equal(c.datasets.length, 1);
  assert.equal(c.datasets[0].showLine, false); assert.equal(c.instances, 1); assert.equal(c.visiblePoints, 8);
  assert.equal(c.xType, 'linear'); assert.equal(c.yType, 'linear');
  assert.equal(c.xLabel, 'X'); assert.equal(c.yLabel, 'Y');
  assert.deepEqual(c.datasets[0].data, (await snapshot()).dataset);
});

test('HW8 scatter: real pointer hover displays original observation coordinates', async () => {
  await browser.evaluate("document.getElementById('dataset-scatter').scrollIntoView({block:'center'})");
  const point = await browser.evaluate(`(() => {
    const canvas = document.getElementById('dataset-scatter');
    const rect = canvas.getBoundingClientRect();
    const point = Chart.getChart(canvas).getDatasetMeta(0).data[0];
    return { x: rect.left + point.x, y: rect.top + point.y };
  })()`);
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await browser.waitFor("Chart.getChart('dataset-scatter').tooltip.opacity > 0");
  const tip = await browser.evaluate(`(() => {
    const c = Chart.getChart('dataset-scatter');
    const item = c.tooltip.dataPoints[0];
    return { raw: item.raw, label: c.options.plugins.tooltip.callbacks.label(item) };
  })()`);
  assert.deepEqual(tip.raw, { x: 1, y: 2 });
  assert.equal(tip.label, 'X: 1, Y: 2');
});

test('HW8 dataset UI: editing is inert; apply accepts scientific decimals and negative coordinates', async () => {
  const before = await snapshot();
  await browser.set('dataset-input', 'x,y\n-1.5,2.5\n2.5,-1.5\n1e-1,-2e-1');
  assert.deepEqual(await snapshot(), before);
  await browser.click('apply-dataset');
  assert.equal(await text('stat-n'), '3');
  assert.deepEqual(await rows(), [['1', '-1.5', '2.5'], ['2', '2.5', '-1.5'], ['3', '0.1', '-0.2']]);
  const c = await chart();
  assert.deepEqual(c.datasets[0].data, [{ x: -1.5, y: 2.5 }, { x: 2.5, y: -1.5 }, { x: 0.1, y: -0.2 }]);
  assert.ok(c.xMin < 0 && c.yMin < 0); assert.equal(c.visiblePoints, 3);
  assert.match(await text('dataset-feedback'), /Applied 3 observations/);
});

test('HW8 dataset UI: malformed, unsafe and underflowing input preserves all previous results and chart', async () => {
  const before = await snapshot();
  for (const input of ['x,y\nx,y\n1,2\n3,4', '1,2\n3', 'NaN,2\n3,4',
    '1e308,2\n3,4', '1e-200,1\n-1e-200,2', '1.0000000000000001,1\n2,3', '<img src=x onerror=alert(1)>,2\n3,4']) {
    await apply(input);
    assert.deepEqual(await snapshot(), before, input);
    assert.doesNotMatch(await text('dataset-feedback'), /^Applied/);
    assert.ok((await text('dataset-feedback')).length > 0);
  }
  assert.equal(await browser.evaluate("document.querySelectorAll('main img, main script').length"), 0);
});

test('HW8 dataset UI: constant variables, two observations and high-offset dispersion', async () => {
  await apply('7,2\n7,4');
  assert.equal(await text('stat-varianceX'), '0'); assert.equal(await text('stat-standardDeviationX'), '0');
  assert.equal(await text('stat-covariance'), '0'); assert.equal((await chart()).visiblePoints, 2);
  await apply('-3,7\n-3,7');
  assert.equal(await text('stat-varianceX'), '0'); assert.equal(await text('stat-varianceY'), '0');
  assert.equal(await text('stat-standardDeviationY'), '0'); assert.equal((await chart()).visiblePoints, 2);
  await apply('-1e-150,-2e-150\n1e-150,2e-150');
  assert.equal(await text('stat-Sxx'), '2e-300'); assert.equal(await text('stat-Sxy'), '4e-300');
  assert.deepEqual((await chart()).datasets[0].data, [{ x: -1e-150, y: -2e-150 }, { x: 1e-150, y: 2e-150 }]);
  await apply('-1,4\n3,-2');
  assert.equal(await text('stat-n'), '2'); assert.equal(await text('stat-Sxx'), '8');
  assert.equal(await text('stat-Syy'), '18'); assert.equal(await text('stat-Sxy'), '-12');
  await apply('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000002,1000000000000004');
  assert.equal(await text('stat-Sxx'), '2'); assert.equal(await text('stat-Syy'), '8');
  assert.equal(await text('stat-Sxy'), '4');
  assert.equal((await rows())[1][1], '1000000000000001', 'Table preserves original coordinates');
});

test('HW8 dataset UI: 5,000 observations use every point for moments and chart, table limited explicitly', async () => {
  await apply(Array.from({ length: 5000 }, (_, i) => `${i + 1},${2 * (i + 1)}`).join('\n'));
  assert.equal(await text('stat-n'), '5000'); assert.equal(await text('stat-meanX'), '2500.5');
  assert.equal(await text('stat-Sxx'), '10416666250'); assert.equal(await text('stat-Sxy'), '20833332500');
  const table = await rows(); assert.equal(table.length, 100); assert.deepEqual(table[99], ['100', '100', '200']);
  assert.match(await text('table-note'), /Showing 100 of 5000/);
  const c = await chart();
  assert.equal(c.datasets[0].data.length, 5000); assert.equal(c.visiblePoints, 5000);
  assert.deepEqual(c.datasets[0].data[4999], { x: 5000, y: 10000 });
  const before = await snapshot();
  await apply(Array(5001).fill('1,2').join('\n'));
  assert.deepEqual(await snapshot(), before);
});

test('HW8 dataset UI: repeated apply/reset and external chart destruction leave one live instance', async () => {
  for (let i = 0; i < 3; i++) {
    const previousId = (await chart()).id;
    await apply('1,2\n3,4');
    const c = await chart(); assert.notEqual(c.id, previousId); assert.equal(c.instances, 1);
    assert.equal(await browser.evaluate(`Chart.instances[${previousId}] === undefined`), true);
    await browser.click('reset-dataset');
    assert.equal(await text('stat-n'), '8'); assert.equal(await text('stat-Sxy'), '40');
    assert.equal((await rows()).length, 8); assert.equal((await chart()).instances, 1);
    assert.match(await browser.evaluate("document.getElementById('dataset-input').value"), /^x,y\n1,2/);
  }
  await browser.evaluate("Chart.getChart('dataset-scatter').destroy()");
  await apply('1,2\n3,4');
  assert.equal((await chart()).instances, 1);
});

test('HW8 dataset UI: real constructor failure cleans up its registered chart and recovers', async () => {
  await browser.evaluate(`window.NativeChart = Chart;
    window.Chart = class extends NativeChart { constructor(...args) { super(...args); throw Error('Test chart failure'); } }; void 0;`);
  await apply('0,0\n2,4');
  assert.equal(await text('stat-Sxx'), '2'); assert.equal(await text('stat-Sxy'), '4');
  assert.match(await text('chart-warning'), /could not be rendered/);
  assert.equal(await browser.evaluate('Object.keys(NativeChart.instances).length'), 0);
  await browser.evaluate('window.Chart = NativeChart; void 0');
  await browser.click('reset-dataset');
  assert.equal((await chart()).instances, 1); assert.equal(await text('chart-warning'), '');
});

test('HW8 dataset UI: missing Chart.js during startup preserves editor, statistics, table and retry', async () => {
  await browser.send('Network.enable');
  await browser.send('Network.setBlockedURLs', { urls: ['*cdn.jsdelivr.net*'] });
  await browser.navigate(9);
  assert.equal(await browser.evaluate('typeof Chart'), 'undefined');
  assert.equal(await text('stat-n'), '8'); assert.equal((await rows()).length, 8);
  assert.match(await text('chart-warning'), /Chart.js is unavailable/);
  await apply('-1,4\n3,-2');
  assert.equal(await text('stat-covariance'), '-12'); assert.equal((await rows()).length, 2);
  const before = await snapshot();
  await apply('not,a\nvalid,dataset');
  assert.deepEqual(await snapshot(), before);
  await browser.click('reset-dataset'); assert.equal(await text('stat-n'), '8');
  await browser.send('Network.setBlockedURLs', { urls: [] });
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  assert.equal(await text('chart-warning'), ''); assert.equal((await chart()).instances, 1);
});

for (const width of [320, 768, 1440]) {
  test(`HW8 dataset UI: editor, results, table and actual scatter fit ${width}px after apply/reset`, async () => {
    await browser.viewport(width);
    await apply('1000000000000000,-1000000000000000\n1000000000000001,-999999999999998\n1000000000000002,-999999999999996');
    for (const reset of [false, true]) {
      if (reset) await browser.click('reset-dataset');
      const state = await browser.evaluate(`(() => {
        const width = document.documentElement.clientWidth;
        return { width, scroll: document.documentElement.scrollWidth,
          overflow: [...document.querySelectorAll('body *')].filter(e => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && (r.left < -1 || r.right > width + 1 || e.scrollWidth > e.clientWidth + 1);
          }).map(e => e.tagName + '#' + e.id),
          chartWidth: Chart.getChart('dataset-scatter').width,
          chartHeight: Chart.getChart('dataset-scatter').height
        };
      })()`);
      assert.ok(state.scroll <= state.width, JSON.stringify(state)); assert.deepEqual(state.overflow, []);
      assert.ok(state.chartWidth > 0 && state.chartHeight > 0);
    }
  });
}
