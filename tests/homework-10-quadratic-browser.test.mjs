import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';
let browser,origin;
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await openPage();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
async function openPage(){await browser.send('Page.navigate',{url:origin+'/homework-10/'});await browser.waitFor("location.pathname==='/homework-10/'&&document.readyState==='complete'");}
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const apply=async raw=>{await browser.set('quadratic-input',raw);await browser.click('quadratic-apply');};
const load=async id=>{await browser.set('quadratic-example',id);await browser.click('quadratic-load-example');};
const near=(a,b,tol=1e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const others=()=>browser.evaluate(`({p:JSON.stringify(PoissonQuadratic.lastResult),w:JSON.stringify(PoissonQuadratic.lastInterarrivalResult),t:JSON.stringify(PoissonQuadratic.lastArrivalResult),
  charts:typeof Chart==='undefined'?null:['poisson-count-chart','interarrival-density-chart','interarrival-cdf-chart','arrival-density-chart','arrival-cdf-chart'].map(id=>Chart.getChart(id)?.id),
  panels:['poisson-statistics','interarrival-statistics','arrival-statistics'].map(id=>document.getElementById(id).textContent)})`);
const snapshot=()=>browser.evaluate(`(()=>{const r=PoissonQuadratic.lastQuadraticResult,c=typeof Chart==='undefined'?null:Chart.getChart('quadratic-chart');return{
  dataset:r.dataset,model:r.model,curve:r.curve,example:r.example,
  rows:[...document.querySelectorAll('#quadratic-body tr')].map(r=>[...r.cells].map(c=>c.textContent)),
  equation:document.getElementById('quadratic-equation').textContent,active:document.getElementById('quadratic-active').textContent,residuals:document.getElementById('quadratic-residuals').checked,
  chart:c?{id:c.id,count:Object.values(Chart.instances).filter(c=>c.canvas.id==='quadratic-chart').length,
    sets:c.data.datasets.map(d=>({label:d.label,data:d.data,tension:d.tension,spanGaps:d.spanGaps})),
    axes:[c.scales.x.type,c.scales.y.type],bounds:[c.options.scales.x.min,c.options.scales.x.max],
    finite:c.data.datasets.every((_,n)=>c.getDatasetMeta(n).data.every(p=>p.skip||Number.isFinite(p.x)&&Number.isFinite(p.y)))}:null};})()`);
async function coherent(){
  const a=await snapshot(),m=a.model;assert.equal(m.status,'Valid');assert.equal(await text('quadratic-status'),'Valid');assert.equal(a.dataset.length,m.n);
  assert.equal(a.rows.length,Math.min(m.n,100));a.rows.forEach((row,i)=>{assert.deepEqual(row.slice(0,3),[String(i+1),String(a.dataset[i].x),String(a.dataset[i].y)]);near(Number(row[3]),m.predictions[i]);near(Number(row[4]),m.residuals[i]);});
  for(const key of ['n','a','b','c','SSE','SST','SSR','rSquared']){const output=await text('quadratic-stat-'+key);if(m[key]===null)assert.equal(output,'Undefined');else near(Number(output),m[key]);}
  const equation=a.equation.match(/^Ŷ = (\S+) ([+−]) (\S+) X ([+−]) (\S+) X²$/);assert.ok(equation,a.equation);
  near(Number(equation[1]),m.a);near(Number(equation[3])*(equation[2]==='−'?-1:1),m.b);near(Number(equation[5])*(equation[4]==='−'?-1:1),m.c);
  assert.doesNotMatch(await text('quadratic-results'),/NaN|Infinity/);assert.match(await text('quadratic-checks'),/verified/);
  if(a.chart){
    assert.equal(a.chart.count,1);assert.equal(a.chart.finite,true);assert.deepEqual(a.chart.axes,['linear','linear']);
    assert.deepEqual(a.chart.bounds,[m.normalization.minX,m.normalization.maxX]);assert.deepEqual(a.chart.sets[0].data,a.dataset);assert.deepEqual(a.chart.sets[1].data,a.curve);assert.equal(a.chart.sets[1].tension,0);
    assert.equal(a.chart.sets.length,a.residuals?4:3);if(a.residuals){
      const points=a.chart.sets[3].data;assert.equal(points.length,3*m.n);assert.equal(a.chart.sets[3].spanGaps,false);
      for(let i=0;i<m.n;i++){assert.deepEqual(points[3*i],a.dataset[i]);assert.deepEqual(points[3*i+1],{x:a.dataset[i].x,y:m.predictions[i]});assert.equal(points[3*i+2].y,null);}
    }
  }
  return a;
}
test('HW9 quadratic UI: exact initial parabola, computed coefficients and complete observation table',async()=>{
  await browser.waitFor("typeof Chart==='function'&&Object.keys(Chart.instances).length===6");const a=await coherent();
  assert.deepEqual(a.dataset,[{x:-2,y:4},{x:-1,y:1},{x:0,y:0},{x:1,y:1},{x:2,y:4}]);assert.equal(a.model.a,0);assert.equal(a.model.b,0);assert.equal(a.model.c,1);
  assert.equal(a.model.SSE,0);assert.equal(a.model.SST,14);assert.equal(a.model.SSR,14);assert.equal(a.model.rSquared,1);assert.match(a.active,/Synthetic exact parabola/);
  assert.equal(a.curve.length,201);a.curve.forEach(p=>near(p.y,p.x*p.x));assert.equal(a.curve[0].x,-2);assert.equal(a.curve.at(-1).x,2);
});
test('HW9 quadratic synthetic noisy example: independent rational coefficients, predictions and residuals',async()=>{
  const o=await others();await load('noisy');const a=await coherent();near(a.model.a,17/35);near(a.model.b,-.2);near(a.model.c,6/7);
  near(a.model.SSE,144/35);near(a.model.SST,74/5);near(a.model.SSR,374/35);near(a.model.rSquared,187/259);
  near(Number(a.rows[0][3]),151/35);near(Number(a.rows[1][4]),-54/35);assert.deepEqual(await others(),o);
});
test('HW9 quadratic residual display: actual rendered segments remain vertical, independent of fit state',async()=>{
  const before=await snapshot();await browser.click('quadratic-residuals');const a=await coherent();assert.deepEqual(a.model,before.model);
  const geometry=await browser.evaluate(`(()=>{const c=Chart.getChart('quadratic-chart'),m=c.getDatasetMeta(3),n=PoissonQuadratic.lastQuadraticResult.dataset.length;return{
    segments:m.dataset.segments.map(s=>({start:s.start,end:s.end})),vertical:Array.from({length:n},(_,i)=>m.data[3*i].x===m.data[3*i+1].x&&m.data[3*i+2].skip)};})()`);
  assert.deepEqual(geometry.segments,Array.from({length:5},(_,i)=>({start:3*i,end:3*i+1})));assert.ok(geometry.vertical.every(Boolean));
  await browser.click('quadratic-residuals');assert.equal((await coherent()).chart.sets.length,3);
});
test('HW9 quadratic Apply and Reset: general polynomial, linear form and constant Y have correct metrics',async()=>{
  const xs=[-2,-1,0,1,2];
  for(const [fn,a,b,c]of [[x=>3-2*x+.5*x*x,3,-2,.5],[x=>2*x+1,1,2,0],[()=>5,5,0,0]]){
    await apply(xs.map(x=>`${x},${fn(x)}`).join('\n'));const r=await coherent();near(r.model.a,a);near(r.model.b,b);near(r.model.c,c);assert.ok(r.model.SSE<1e-24);
    assert.match(r.active,/Custom/);if(c===0&&b===0){assert.equal(r.model.rSquared,null);assert.match(await text('quadratic-interpretation'),/SST = 0/);}
  }
  await browser.click('quadratic-reset');const r=await coherent();assert.equal(r.model.c,1);assert.equal(r.model.SSE,0);assert.equal(r.example,'exact');assert.equal(r.residuals,false);
});
test('HW9 quadratic invalid edits: parsing, distinct-X rank, near rank loss and unreliable coefficient reconstruction preserve all results',async()=>{
  await load('noisy');await browser.click('quadratic-residuals');const before=await snapshot(),o=await others();
  await browser.set('quadratic-input','0,0\n1,1\n2,4');assert.deepEqual(await snapshot(),before);
  const bad=['','x,y\n0,0\n1,1','0,0\n0,1\n1,2','1,0\n1,1\n1,2','0,0\n1,NaN\n2,4','x,y\nx,y\n0,0\n1,1\n2,4',
    '0,0\n1,1,1\n2,4','0,0\n1e309,1\n2,4','0,0\n1e-999,1\n2,4','0,0\n1.0000000000000001,1\n2,4','0,0\n1e-16,1\n1,2',
    [-2,-1,0,1,2].map(x=>`${1e12+x},${x*x}`).join('\n')];
  for(const raw of bad){await apply(raw);assert.deepEqual(await snapshot(),before);assert.deepEqual(await others(),o);assert.match(await text('quadratic-feedback'),/previous valid dataset and results are unchanged/);}
  assert.match(await text('quadratic-feedback'),/Unavailable/);await browser.click('quadratic-reset');
});
test('HW9 quadratic numeric scales: moderate offsets and very small X render finite curves in real coordinates',async()=>{
  const xs=[-2,-1,0,1,2];
  await apply(xs.map(x=>`${1000+x},${x*x}`).join('\n'));let a=await coherent();near(a.model.a,1e6);near(a.model.b,-2000);near(a.model.c,1);assert.equal(a.model.SSE,0);
  await apply(xs.map(x=>`${x*1e-150},${x*x}`).join('\n'));a=await coherent();near(a.model.c/1e300,1);assert.equal(a.model.SSE,0);assert.equal(a.curve[0].x,-2e-150);
  await browser.click('quadratic-reset');
});
test('HW9 quadratic 5000-row dataset: all data enter QR, scatter and residuals; only table rows are capped',async()=>{
  const xs=[-2,-1,0,1,2];await apply(Array.from({length:5000},(_,i)=>`${xs[i%5]},${xs[i%5]**2}`).join('\n'));await browser.click('quadratic-residuals');
  const a=await coherent();assert.equal(a.model.n,5000);assert.equal(a.model.predictions.length,5000);assert.equal(a.rows.length,100);assert.equal(a.chart.sets[0].data.length,5000);
  assert.equal(a.chart.sets[3].data.length,15000);near(a.model.SST,14000);assert.equal(a.model.SSE,0);assert.match(await text('quadratic-table-note'),/Showing 100 of 5000/);
  await apply(Array.from({length:5001},(_,i)=>`${i},${i}`).join('\n'));assert.equal((await snapshot()).model.n,5000);await browser.click('quadratic-reset');
});
test('HW9 quadratic isolation: every Poisson reset preserves the fit; fitting and reset preserve all three Poisson experiments',async()=>{
  await load('noisy');const before=await snapshot();
  for(const id of ['poisson-reset','interarrival-reset','arrival-reset']){await browser.click(id);assert.deepEqual(await snapshot(),before);}
  const o=await others();await apply('-1,6\n0,1\n1,2\n2,9');await coherent();assert.deepEqual(await others(),o);await browser.click('quadratic-reset');assert.deepEqual(await others(),o);
  assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),6);
});
test('HW9 quadratic chart failure: numeric fit survives and only its owned chart is cleaned up',async()=>{
  const o=await others();await browser.evaluate("window.savedQuadraticChart=Chart;window.Chart=class extends savedQuadraticChart{constructor(...a){super(...a);throw Error('Controlled quadratic chart failure');}};void 0");
  await browser.click('quadratic-reset');const a=await coherent();assert.equal(a.chart,null);assert.equal(a.model.c,1);assert.match(await text('quadratic-chart-warning'),/Controlled quadratic/);
  assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),5);assert.deepEqual(await others(),o);
  await browser.evaluate('window.Chart=window.savedQuadraticChart;delete window.savedQuadraticChart;void 0');await browser.click('quadratic-reset');assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),6);
});
test('HW9 quadratic CDN fallback: editor, coefficients, metrics, tables and residual switch work without Chart.js',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();assert.equal(await browser.evaluate('typeof Chart'),'undefined');
  assert.equal((await coherent()).chart,null);await load('noisy');await browser.click('quadratic-residuals');const a=await coherent();near(a.model.SSE,144/35);assert.equal(a.rows.length,5);
  await apply('-1,6\n0,1\n1,2\n2,9');await coherent();assert.match(await text('quadratic-chart-warning'),/Chart.js is unavailable/);
  const o=await others();await browser.click('quadratic-reset');assert.deepEqual(await others(),o);assert.equal((await coherent()).model.c,1);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();await browser.waitFor("typeof Chart==='function'&&Object.keys(Chart.instances).length===6");
});
for(const width of [320,768,1440]){
  test(`HW9 quadratic UI: editor, full-precision values, parabola and table fit ${width}px`,async()=>{
    await browser.viewport(width);
    for(const id of ['exact','noisy','constant','offset']){
      if(id==='constant')await apply('-1,5\n0,5\n1,5');else if(id==='offset')await apply('-2e-150,4\n-1e-150,1\n0,0\n1e-150,1\n2e-150,4');else await load(id);
      if(!await browser.evaluate("document.getElementById('quadratic-residuals').checked"))await browser.click('quadratic-residuals');
      await coherent();await browser.evaluate("document.getElementById('quadratic-numerics').open=true;void 0");
      const a=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
        overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        hidden:[...document.querySelectorAll('html,body,main,section,table,.interarrival-chart')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.deepEqual(a,{overflow:false,elements:[],hidden:false});
    }
    await load('noisy');
    if(process.env.HW9_QUADRATIC_SCREENSHOT_DIR){
      const directory=process.env.HW9_QUADRATIC_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
      for(const [name,id]of [['editor','quadratic-form'],['results','quadratic-results'],['chart','quadratic-residual-control'],['table','quadratic-table']]){
        await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(directory,`${name}-${width}.png`),Buffer.from(shot.data,'base64'));
      }
    }
    await browser.click('quadratic-reset');
  });
}
