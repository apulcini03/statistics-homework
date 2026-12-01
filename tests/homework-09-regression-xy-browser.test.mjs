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
const load = async id => { await browser.set('pearson-example',id); await browser.click('load-example'); };
const apply = async input => { await browser.set('dataset-input',input); await browser.click('apply-dataset'); };
const rows = () => browser.evaluate("[...document.querySelectorAll('#inverse-regression-body tr')].map(r=>[...r.cells].map(c=>c.textContent))");
const snapshot = () => browser.evaluate(`({
  data:CorrelationRegression.dataset, stats:CorrelationRegression.statistics, pearson:CorrelationRegression.pearson,
  forward:CorrelationRegression.regressionYOnX, inverse:CorrelationRegression.regressionXOnY,
  forwardTable:document.getElementById('regression-body').textContent,
  inverseTable:document.getElementById('inverse-regression-body').textContent,
  inversePanel:document.getElementById('inverse-regression-results').textContent,
  equation:document.getElementById('inverse-regression-equation').textContent,
  source:document.getElementById('active-dataset-source').textContent,
  vertical:document.getElementById('show-residuals').checked,
  horizontal:document.getElementById('show-horizontal-residuals').checked,
  verticalDisabled:document.getElementById('show-residuals').disabled,
  horizontalDisabled:document.getElementById('show-horizontal-residuals').disabled,
  chart:typeof Chart==='undefined'?null:(()=>{const c=Chart.getChart('dataset-scatter');return{
    id:c.id,count:Object.keys(Chart.instances).length,
    datasets:c.data.datasets.map(d=>({label:d.label,data:d.data,type:d.type,showLine:d.showLine,
      spanGaps:d.spanGaps,color:d.borderColor,dash:d.borderDash||[]}))};})()
})`);
const dataset = (state,label) => state.chart.datasets.find(d=>d.label===label);
const setResiduals = async (vertical,horizontal) => {
  const state=await snapshot();
  if (!state.verticalDisabled && state.vertical!==vertical) await browser.click('show-residuals');
  if (!state.horizontalDisabled && state.horizontal!==horizontal) await browser.click('show-horizontal-residuals');
};

test('HW8 OLS XY UI: original inverse coefficients, metrics, table and interpretation match independent references',async()=>{
  await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");
  const expected={status:'Defined',c:'-0.738095238095',d:'0.952380952381',SSE:'3.90476190476',SST:'42',SSR:'38.0952380952',rSquared:'0.907029478458'};
  for(const [key,value] of Object.entries(expected)) assert.equal(await text('inverse-regression-'+key),value);
  assert.equal(await text('inverse-regression-equation'),'X̂ = -0.738095238095 + 0.952380952381 Y');
  const table=await rows();assert.equal(table.length,8);
  assert.deepEqual(table[0],['1','1','2','1.16666666667','-0.166666666667']);
  assert.deepEqual(table[2],['3','3','5','4.02380952381','-1.02380952381']);
  assert.deepEqual(table[7],['8','8','9','7.83333333333','0.166666666667']);
  assert.match(await text('inverse-regression-checks'),/SST_X ≈ SSR_X \+ SSE_X: verified; R²_X ≈ r²: verified/);
  assert.match(await text('inverse-regression-interpretation'),/one-unit increase in Y/);
  assert.match(await text('inverse-regression-interpretation'),/squared horizontal deviations/);
  assert.match(await text('regression-comparison'),/not normally the algebraic inverse/);
  assert.equal(await browser.evaluate("document.querySelector('label[for=\"show-horizontal-residuals\"]').textContent"),'Show horizontal residuals');
});

test('HW8 OLS XY chart: both directional lines use real X/Y axes and observed parameter ranges',async()=>{
  const state=await snapshot(),f=dataset(state,'OLS Y on X'),i=dataset(state,'OLS X on Y');
  assert.equal(state.chart.count,1);assert.equal(state.chart.datasets.length,3);
  assert.deepEqual(dataset(state,'Active observations (X, Y)').data,state.data);
  assert.equal(f.type,'line');assert.equal(i.type,'line');assert.equal(f.showLine,true);assert.equal(i.showLine,true);
  assert.notEqual(f.color,i.color);assert.deepEqual(i.dash,[6,3]);
  assert.deepEqual(f.data,state.forward.linePoints);assert.deepEqual(i.data,state.inverse.linePoints);
  assert.deepEqual(i.data.map(p=>p.y),[2,9]);
  for(const p of i.data) assert.ok(Math.abs(p.y-((21/20)*p.x+31/40))<1e-14);
  const geometry=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return{
    x:c.options.scales.x.title.text,y:c.options.scales.y.title.text,xt:c.scales.x.type,yt:c.scales.y.type,
    lines:['OLS Y on X','OLS X on Y'].map(label=>{const m=c.getDatasetMeta(c.data.datasets.findIndex(d=>d.label===label));
      return{segments:m.dataset.segments.length,points:m.data.map(p=>({x:p.x,y:p.y,skip:p.skip}))};})};})()`);
  assert.equal(geometry.x,'X');assert.equal(geometry.y,'Y');assert.equal(geometry.xt,'linear');assert.equal(geometry.yt,'linear');
  assert.ok(geometry.lines.every(l=>l.segments===1&&l.points.every(p=>!p.skip&&Number.isFinite(p.x)&&Number.isFinite(p.y))));
  assert.equal(await browser.evaluate("document.querySelectorAll('canvas').length"),1);
});

test('HW8 OLS XY chart: horizontal and vertical residual controls are independent and preserve numerical state',async()=>{
  const initial=await snapshot();
  for(const [v,h] of [[false,true],[true,true],[true,false],[false,false]]){
    await setResiduals(v,h);const state=await snapshot();
    assert.equal(state.vertical,v);assert.equal(state.horizontal,h);assert.equal(state.chart.datasets.length,3+Number(v)+Number(h));
    assert.equal(Boolean(dataset(state,'Vertical residuals')),v);assert.equal(Boolean(dataset(state,'Horizontal residuals')),h);
    assert.deepEqual(state.forward,initial.forward);assert.deepEqual(state.inverse,initial.inverse);
    assert.equal(state.chart.count,1);
  }
});

test('HW8 OLS XY chart: horizontal residual segments keep Y constant in data and rendered pixel geometry',async()=>{
  await setResiduals(true,true);const state=await snapshot(),h=dataset(state,'Horizontal residuals');
  assert.equal(h.spanGaps,false);assert.equal(h.data.length,24);
  for(let n=0;n<8;n++){
    assert.deepEqual(h.data[3*n],state.data[n]);
    assert.deepEqual(h.data[3*n+1],{x:state.inverse.predictions[n],y:state.data[n].y});
    assert.deepEqual(h.data[3*n+2],{x:null,y:state.data[n].y});
  }
  const geometry=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');
    const meta=c.getDatasetMeta(c.data.datasets.findIndex(d=>d.label==='Horizontal residuals'));
    return{segments:meta.dataset.segments.map(s=>({start:s.start,end:s.end})),
      pairs:Array.from({length:8},(_,n)=>({x0:meta.data[3*n].x,x1:meta.data[3*n+1].x,
        y0:meta.data[3*n].y,y1:meta.data[3*n+1].y,gap:meta.data[3*n+2].skip}))};})()`);
  assert.deepEqual(geometry.segments,Array.from({length:8},(_,n)=>({start:3*n,end:3*n+1})));
  assert.ok(geometry.pairs.every(p=>p.y0===p.y1&&Number.isFinite(p.x0)&&Number.isFinite(p.x1)&&p.gap));
});

test('HW8 OLS XY UI: repeated Pearson example loads refresh both regressions, tables, lines and segments',async()=>{
  for(const [id,c,d,SSE,R2,n] of [['B',-.5,.5,0,1,4],['C',5/3,-1/3,0,1,4],['D',0,0,10,0,5],['A',-31/42,20/21,82/21,400/441,8]]){
    const previous=(await snapshot()).chart.id;
    await load(id);const state=await snapshot();
    assert.ok(Math.abs(state.inverse.c-c)<1e-14);assert.ok(Math.abs(state.inverse.d-d)<1e-14);
    assert.ok(Math.abs(state.inverse.SSE-SSE)<1e-14);assert.ok(Math.abs(state.inverse.rSquared-R2)<1e-14);
    assert.equal(state.data.length,n);assert.equal((await rows()).length,n);
    assert.equal(await browser.evaluate("document.querySelectorAll('#regression-body tr').length"),n);
    assert.equal(dataset(state,'Horizontal residuals').data.length,3*n);assert.equal(dataset(state,'Vertical residuals').data.length,3*n);
    assert.notEqual(state.chart.id,previous);assert.equal(state.chart.count,1);
    assert.deepEqual(dataset(state,'OLS X on Y').data,state.inverse.linePoints);
  }
});

test('HW8 OLS XY chart: perfect positive, negative and two-observation fits coincide geometrically',async()=>{
  for(const id of ['B','C','two']){
    if(id==='two')await apply('-1,4\n3,-2');else await load(id);
    const points=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return['OLS Y on X','OLS X on Y'].map(label=>
      c.getDatasetMeta(c.data.datasets.findIndex(d=>d.label===label)).data.map(p=>({x:p.x,y:p.y})).sort((a,b)=>a.x-b.x));})()`);
    for(let n=0;n<2;n++){assert.ok(Math.abs(points[0][n].x-points[1][n].x)<1e-8);assert.ok(Math.abs(points[0][n].y-points[1][n].y)<1e-8);}
  }
});

test('HW8 OLS XY chart: zero covariance gives a vertical inverse line and a horizontal forward line',async()=>{
  await load('D');const state=await snapshot();assert.equal(state.inverse.d,0);
  assert.deepEqual(dataset(state,'OLS X on Y').data,[{x:0,y:0},{x:0,y:4}]);
  assert.deepEqual(dataset(state,'OLS Y on X').data,[{x:-2,y:2},{x:2,y:2}]);
  const p=await browser.evaluate(`(()=>{const c=Chart.getChart('dataset-scatter');return['OLS Y on X','OLS X on Y'].map(label=>
    c.getDatasetMeta(c.data.datasets.findIndex(d=>d.label===label)).data.map(p=>({x:p.x,y:p.y})));})()`);
  assert.equal(p[0][0].y,p[0][1].y);assert.notEqual(p[0][0].x,p[0][1].x);
  assert.equal(p[1][0].x,p[1][1].x);assert.notEqual(p[1][0].y,p[1][1].y);
  assert.match(await text('inverse-regression-chart-note'),/vertical line X = 0/);
});

test('HW8 OLS XY UI: constant variables clear only unavailable fits and independently disable residual controls',async()=>{
  await apply('7,1\n7,3');let state=await snapshot();
  assert.equal(state.forward.status,'undefined');assert.equal(state.inverse.status,'defined');
  assert.equal(state.inverse.c,7);assert.equal(state.inverse.d,0);assert.equal(state.inverse.rSquaredStatus,'undefined');
  assert.equal(await text('inverse-regression-rSquared'),'Undefined');assert.equal(state.verticalDisabled,true);assert.equal(state.horizontalDisabled,false);
  assert.equal((await rows()).length,2);assert.equal(Boolean(dataset(state,'OLS Y on X')),false);
  assert.deepEqual(dataset(state,'OLS X on Y').data,[{x:7,y:1},{x:7,y:3}]);
  await setResiduals(false,true);
  await apply('1,7\n3,7');state=await snapshot();
  assert.equal(state.inverse.status,'undefined');assert.equal(state.forward.status,'defined');
  assert.equal(await text('inverse-regression-c'),'Undefined');assert.equal((await rows()).length,0);
  assert.equal(state.horizontalDisabled,true);assert.equal(state.horizontal,false);assert.equal(state.verticalDisabled,false);
  assert.equal(Boolean(dataset(state,'OLS X on Y')),false);assert.equal(Boolean(dataset(state,'OLS Y on X')),true);
  await apply('7,7\n7,7');state=await snapshot();
  assert.equal(state.forward.status,'undefined');assert.equal(state.inverse.status,'undefined');
  assert.equal(state.chart.datasets.length,1);assert.equal(state.verticalDisabled,true);assert.equal(state.horizontalDisabled,true);
});

test('HW8 OLS XY UI: invalid edits preserve both models and graph state; Apply and Reset replace stale results',async()=>{
  await load('A');await setResiduals(true,true);const previous=await snapshot();
  await browser.set('dataset-input','-1,4\n3,-2');assert.deepEqual(await snapshot(),previous);
  for(const bad of ['NaN,2\n3,4','x,y\nx,y\n1,2\n3,4','1e308,2\n3,4','1e-200,1\n-1e-200,2']){
    await apply(bad);assert.deepEqual(await snapshot(),previous);
  }
  await apply('-1,4\n3,-2');let state=await snapshot();
  assert.ok(Math.abs(state.inverse.c-5/3)<1e-14);assert.ok(Math.abs(state.inverse.d+2/3)<1e-14);
  assert.equal((await rows()).length,2);assert.match(state.source,/Custom data/);
  await browser.click('reset-dataset');state=await snapshot();
  assert.equal(state.inverse.n,8);assert.equal(state.vertical,false);assert.equal(state.horizontal,false);assert.equal(state.chart.datasets.length,3);
  assert.equal(await text('inverse-regression-c'),'-0.738095238095');assert.equal((await rows()).length,8);
});

test('HW8 OLS XY UI: offsets, extreme nonzero slopes and unavailable mean rounding never draw nonfinite segments',async()=>{
  const originalY=[2,3,5,4,6,8,7,9];
  await apply(originalY.map((y,n)=>`${1e15+n+1},${1e15+y}`).join('\n'));
  assert.equal(await text('inverse-regression-SSE'),'3.90476190476');
  assert.equal((await rows())[2][4],'-1.02380952381');
  for(const input of ['-1e-150,-2\n1e-150,2','-2,-1e-150\n2,1e-150']){
    await apply(input);await setResiduals(true,true);const state=await snapshot();
    assert.equal(state.inverse.status,'defined');assert.notEqual(state.inverse.d,0);
    assert.ok(dataset(state,'OLS X on Y').data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
  }
  await apply('1000000000000000,1000000000000000\n1000000000000002,1000000000000001\n1000000000000006,1000000000000003');
  const state=await snapshot();assert.equal(state.inverse.status,'unavailable');
  assert.equal(await text('inverse-regression-c'),'Unavailable');assert.equal((await rows()).length,0);
  assert.equal(Boolean(dataset(state,'OLS X on Y')),false);assert.equal(Boolean(dataset(state,'Horizontal residuals')),false);
  assert.match(await text('inverse-regression-interpretation'),/normal equations/);
  await browser.click('reset-dataset');
});

test('HW8 OLS XY UI: 5,000 inverse predictions and both residual collections use all observations',async()=>{
  await apply(Array.from({length:5000},(_,n)=>`${2*(n+1)+1},${n+1}`).join('\n'));
  await setResiduals(true,true);const state=await snapshot();
  assert.equal(state.inverse.c,1);assert.equal(state.inverse.d,2);assert.equal(state.inverse.predictions[4999],10001);
  assert.equal(state.inverse.SSE,0);assert.equal(state.inverse.SST,41666665000);assert.equal(state.inverse.rSquared,1);
  assert.equal((await rows()).length,100);assert.match(await text('inverse-regression-table-note'),/Showing 100 of 5000/);
  assert.equal(dataset(state,'Horizontal residuals').data.length,15000);assert.equal(dataset(state,'Vertical residuals').data.length,15000);
  assert.deepEqual(dataset(state,'Horizontal residuals').data[14998],{x:10001,y:5000});assert.equal(state.chart.count,1);
  await browser.click('reset-dataset');
});

test('HW8 OLS XY UI: blocked Chart.js preserves both result panels, examples, residual tables and reset',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await browser.navigate(9);
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal(await text('inverse-regression-c'),'-0.738095238095');
  for(const [id,c] of [['B','-0.5'],['C','1.66666666667'],['D','0']]){
    await load(id);await setResiduals(true,true);assert.equal(await text('inverse-regression-c'),c);
    assert.match(await text('chart-warning'),/Chart.js is unavailable/);
  }
  await apply('7,1\n7,3');assert.equal(await text('inverse-regression-status'),'Defined');assert.equal(await text('regression-status'),'Undefined');
  await apply('1,7\n3,7');assert.equal(await text('inverse-regression-status'),'Undefined');assert.equal(await text('regression-status'),'Defined');
  await browser.click('reset-dataset');assert.equal(await text('inverse-regression-SSE'),'3.90476190476');assert.equal((await rows()).length,8);
  await browser.send('Network.setBlockedURLs',{urls:[]});await browser.navigate(9);
  await browser.waitFor("typeof Chart === 'function' && !!Chart.getChart('dataset-scatter')");assert.equal((await snapshot()).chart.count,1);
});

for(const width of [320,768,1440]){
  test(`HW8 OLS XY UI: both tables, lines and residual controls fit ${width}px in every model state`,async()=>{
    await browser.viewport(width);
    for(const id of ['A','B','C','D','constantX','constantY','both','reset']){
      if(id==='constantX')await apply('7,1\n7,3');else if(id==='constantY')await apply('1,7\n3,7');
      else if(id==='both')await apply('7,7\n7,7');else if(id==='reset')await browser.click('reset-dataset');else await load(id);
      await setResiduals(true,true);
      const state=await browser.evaluate(`(()=>{const width=document.documentElement.clientWidth;return{
        width,scroll:document.documentElement.scrollWidth,
        overflow:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>width+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        clipped:[...document.querySelectorAll('main,section,#inverse-regression-table,#inverse-regression-results')]
          .some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.ok(state.scroll<=state.width,JSON.stringify(state));assert.deepEqual(state.overflow,[],id);assert.equal(state.clipped,false);
    }
  });
}
