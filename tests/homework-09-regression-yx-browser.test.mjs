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
const rows = () => browser.evaluate("[...document.querySelectorAll('#regression-body tr')].map(r => [...r.cells].map(c => c.textContent))");
const snapshot = () => browser.evaluate(`({
  dataset: CorrelationRegression.dataset, model: CorrelationRegression.regressionYOnX,
  panel: document.getElementById('regression-results').textContent,
  equation: document.getElementById('regression-equation').textContent,
  table: document.getElementById('regression-body').textContent,
  checked: document.getElementById('show-residuals').checked,
  disabled: document.getElementById('show-residuals').disabled,
  chart: typeof Chart === 'undefined' ? null : (() => {
    const c = Chart.getChart('dataset-scatter');
    return { id: c.id, datasets: c.data.datasets.filter(d => !['OLS X on Y', 'Horizontal residuals'].includes(d.label)).map(d => ({ label:d.label, data:d.data, type:d.type,
      showLine:d.showLine, spanGaps:d.spanGaps })), count:Object.keys(Chart.instances).length };
  })()
})`);

test('HW8 OLS YX UI: exact original references drive the equation, metrics and prediction table', async () => {
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  const expected = { status:'Defined', a:'1.21428571429', b:'0.952380952381', SSE:'3.90476190476',
    SST:'42', SSR:'38.0952380952', rSquared:'0.907029478458' };
  for (const [key, value] of Object.entries(expected)) assert.equal(await text('regression-' + key), value);
  assert.equal(await text('regression-equation'), 'Ŷ = 1.21428571429 + 0.952380952381 X');
  const table = await rows(); assert.equal(table.length, 8);
  assert.deepEqual(table[0], ['1','1','2','2.16666666667','-0.166666666667']);
  assert.deepEqual(table[7], ['8','8','9','8.83333333333','0.166666666667']);
  assert.match(await text('regression-checks'), /SST ≈ SSR \+ SSE: verified; R² ≈ r²: verified/);
  assert.match(await text('regression-interpretation'), /one-unit increase/);
  assert.match(await text('regression-interpretation'), /zero is outside the observed X range/);
  assert.match(await text('regression-interpretation'), /squared vertical deviations/);
  assert.match(await text('regression-interpretation'), /does not establish causality/);
});

test('HW8 OLS YX chart: one fit line spans only observed X and one chart instance remains', async () => {
  const state = await snapshot(), sets = state.chart.datasets;
  assert.equal(state.chart.count, 1); assert.equal(sets.length, 2);
  assert.equal(sets[0].label, 'Active observations (X, Y)'); assert.deepEqual(sets[0].data, state.dataset);
  assert.equal(sets[0].showLine, false); assert.equal(sets[1].label, 'OLS Y on X');
  assert.equal(sets[1].type, 'line'); assert.equal(sets[1].showLine, true);
  assert.deepEqual(sets[1].data, [{ x:1,y:state.model.predictions[0] },{ x:8,y:state.model.predictions[7] }]);
  const rendered = await browser.evaluate(`(() => {
    const c=Chart.getChart('dataset-scatter'), p=c.getDatasetMeta(1).data;
    return { endpoints:p.map(v=>({x:v.x,y:v.y,skip:v.skip})), segments:c.getDatasetMeta(1).dataset.segments.length };
  })()`);
  assert.equal(rendered.segments, 1); assert.ok(rendered.endpoints.every(p => !p.skip && Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.equal(await browser.evaluate("document.querySelectorAll('canvas').length"), 1);
});

test('HW8 OLS YX chart: toggled residuals are separate vertical segments with exact data endpoints', async () => {
  const before = await snapshot();
  await browser.click('show-residuals');
  const state = await snapshot();
  assert.deepEqual(state.model, before.model); assert.equal(state.checked, true); assert.equal(state.chart.datasets.length, 3);
  assert.equal(state.chart.count, 1); assert.notEqual(state.chart.id, before.chart.id);
  const segments = state.chart.datasets[2];
  assert.equal(segments.label, 'Vertical residuals'); assert.equal(segments.spanGaps, false);
  for (let i=0;i<8;i++) {
    assert.deepEqual(segments.data[3*i], state.dataset[i]);
    assert.deepEqual(segments.data[3*i+1], {x:state.dataset[i].x,y:state.model.predictions[i]});
    assert.deepEqual(segments.data[3*i+2], {x:state.dataset[i].x,y:null});
  }
  const geometry = await browser.evaluate(`(() => {
    const c=Chart.getChart('dataset-scatter');
    const meta=c.getDatasetMeta(c.data.datasets.findIndex(d=>d.label==='Vertical residuals'));
    return { segments:meta.dataset.segments.map(s=>({start:s.start,end:s.end})),
      pairs:Array.from({length:8},(_,i)=>({x0:meta.data[3*i].x,x1:meta.data[3*i+1].x,
        y0:meta.data[3*i].y,y1:meta.data[3*i+1].y, gap:meta.data[3*i+2].skip})) };
  })()`);
  assert.equal(geometry.segments.length, 8);
  assert.deepEqual(geometry.segments, Array.from({length:8},(_,i)=>({start:3*i,end:3*i+1})));
  assert.ok(geometry.pairs.every(p=>p.x0===p.x1 && Number.isFinite(p.y0) && Number.isFinite(p.y1) && p.gap));
  await browser.click('show-residuals');
  const hidden = await snapshot(); assert.equal(hidden.checked, false); assert.equal(hidden.chart.datasets.length, 2);
  assert.deepEqual(hidden.model, before.model);
});

test('HW8 OLS YX UI: Pearson examples update coefficients, predictions, residuals and line without stale data', async () => {
  await browser.click('show-residuals');
  for (const [id,a,b,SSE,R2,n] of [['B',1,2,0,1,4],['C',5,-3,0,1,4],['D',2,0,14,0,5],['A',17/14,20/21,82/21,400/441,8]]) {
    const old = (await snapshot()).chart.id;
    await load(id); const state = await snapshot();
    assert.ok(Math.abs(state.model.a-a)<1e-14); assert.ok(Math.abs(state.model.b-b)<1e-14);
    assert.ok(Math.abs(state.model.SSE-SSE)<1e-14); assert.ok(Math.abs(state.model.rSquared-R2)<1e-14);
    assert.equal((await rows()).length,n); assert.equal(state.chart.datasets[2].data.length,3*n);
    assert.equal(state.chart.datasets[0].data.length,n); assert.notEqual(state.chart.id,old); assert.equal(state.chart.count,1);
    assert.deepEqual(state.chart.datasets[1].data,state.model.linePoints);
  }
});

test('HW8 OLS YX UI: invalid edits preserve all results, valid manual apply replaces them and reset restores defaults', async () => {
  const before = await snapshot();
  await browser.set('dataset-input','-1,4\n3,-2'); assert.deepEqual(await snapshot(),before);
  for (const bad of ['x,y\nNaN,2\n3,4','1e308,2\n3,4','1e-200,1\n-1e-200,2']) {
    await apply(bad); assert.deepEqual(await snapshot(),before);
  }
  await apply('-1,4\n3,-2'); let state=await snapshot();
  assert.equal(state.model.a,2.5); assert.equal(state.model.b,-1.5); assert.equal(state.model.SSE,0);
  assert.equal((await rows()).length,2); assert.equal(state.chart.datasets[2].data.length,6);
  assert.match(await text('active-dataset-source'),/Custom data/);
  await browser.click('reset-dataset'); state=await snapshot();
  assert.equal(state.model.n,8); assert.equal(state.checked,false); assert.equal(state.chart.datasets.length,2);
  assert.equal(await text('regression-rSquared'),'0.907029478458');
});

test('HW8 OLS YX UI: constant X removes old fit/table/segments; constant Y keeps a line with undefined R²', async () => {
  await browser.click('show-residuals'); await apply('7,1\n7,3');
  let state=await snapshot(); assert.equal(state.model.status,'undefined');
  assert.equal(await text('regression-a'),'Undefined'); assert.equal(await text('regression-b'),'Undefined');
  assert.equal(state.chart.datasets.length,1); assert.equal((await rows()).length,0);
  assert.equal(state.checked,false); assert.equal(state.disabled,true);
  assert.match(await text('regression-interpretation'),/not uniquely identifiable/);
  await apply('-1,7\n1,7\n3,7'); state=await snapshot();
  assert.equal(state.model.status,'defined'); assert.equal(state.model.a,7); assert.equal(state.model.b,0);
  assert.equal(await text('regression-rSquared'),'Undefined'); assert.equal(await text('regression-SSE'),'0');
  assert.equal(state.chart.datasets.length,2); assert.equal(state.disabled,false);
  assert.match(await text('regression-interpretation'),/SST = 0/);
});

test('HW8 OLS YX UI: large-offset residuals retain precision; unsupported mean rounding clears old results', async () => {
  const originalY=[2,3,5,4,6,8,7,9];
  await apply(originalY.map((y,i)=>`${1e15+i+1},${1e15+y}`).join('\n'));
  let state=await snapshot(); assert.equal(state.model.status,'defined');
  assert.ok(Math.abs(state.model.SSE-82/21)<1e-14);
  assert.equal((await rows())[0][4],'-0.166666666667');
  await apply('1000000000000000,1000000000000000\n1000000000000001,1000000000000002\n1000000000000003,1000000000000006');
  state=await snapshot(); assert.equal(state.model.status,'unavailable');
  assert.equal(await text('regression-a'),'Unavailable'); assert.equal((await rows()).length,0);
  assert.equal(state.chart.datasets.length,1); assert.match(await text('regression-interpretation'),/normal equations/);
  await browser.click('reset-dataset'); assert.equal(await text('regression-status'),'Defined');
});

test('HW8 OLS YX UI: 5,000 predictions and residual segments use all points despite the table cap', async () => {
  await apply(Array.from({length:5000},(_,i)=>`${i+1},${2*(i+1)+1}`).join('\n'));
  await browser.click('show-residuals');
  const state=await snapshot(); assert.equal(state.model.n,5000); assert.equal(state.model.predictions[4999],10001);
  assert.equal(state.model.SSE,0); assert.equal(state.model.rSquared,1); assert.equal((await rows()).length,100);
  assert.match(await text('regression-table-note'),/Showing 100 of 5000/);
  assert.equal(state.chart.datasets[0].data.length,5000); assert.equal(state.chart.datasets[2].data.length,15000);
  assert.deepEqual(state.chart.datasets[2].data[14998],{x:5000,y:10001});
  await browser.click('reset-dataset'); assert.equal((await rows()).length,8);
});

test('HW8 OLS YX UI: missing Chart.js preserves coefficients, residual table and example/reset updates', async () => {
  await browser.send('Network.enable'); await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});
  await browser.navigate(9); assert.equal(await browser.evaluate('typeof Chart'),'undefined');
  assert.equal(await text('regression-SSE'),'3.90476190476'); assert.equal((await rows()).length,8);
  await load('C'); assert.equal(await text('regression-b'),'-3'); assert.equal(await text('regression-SSE'),'0');
  await browser.click('show-residuals'); assert.match(await text('chart-warning'),/Chart.js is unavailable/);
  await apply('-1,7\n1,7'); assert.equal(await text('regression-rSquared'),'Undefined');
  await browser.click('reset-dataset'); assert.equal(await text('regression-a'),'1.21428571429');
  await browser.send('Network.setBlockedURLs',{urls:[]}); await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  assert.equal((await snapshot()).chart.datasets.length,2);
});

for (const width of [320,768,1440]) {
  test(`HW8 OLS YX UI: coefficients, mobile prediction rows and residual plot fit ${width}px`, async () => {
    await browser.viewport(width);
    for (const id of ['A','C','D','constant','reset']) {
      if (id==='constant') await apply('7,1\n7,3');
      else if (id==='reset') await browser.click('reset-dataset');
      else { await load(id); if (!(await snapshot()).checked) await browser.click('show-residuals'); }
      const state=await browser.evaluate(`(() => {
        const width=document.documentElement.clientWidth;
        return {width,scroll:document.documentElement.scrollWidth,
          overflow:[...document.querySelectorAll('body *')].filter(e=>{
            const r=e.getBoundingClientRect();return r.width>0 && (r.left < -1 || r.right>width+1 || e.scrollWidth>e.clientWidth+1);
          }).map(e=>e.tagName+'#'+e.id),
          clipped:[...document.querySelectorAll('main,section,#regression-results,#regression-table')]
            .some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};
      })()`);
      assert.ok(state.scroll<=state.width,JSON.stringify(state)); assert.deepEqual(state.overflow,[],id); assert.equal(state.clipped,false);
    }
  });
}
