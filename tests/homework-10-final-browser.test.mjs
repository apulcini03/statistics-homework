import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';
let browser,origin;
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
const near=(a,b,tol=2e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const press=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).click();void 0`);
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
async function pointer(selector){
  const point=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
}
async function enter(){await pointer('a[href="homework-10/"]');await browser.waitFor("location.pathname==='/homework-10/'&&document.readyState==='complete'");}
async function set(prefix,values){for(const [key,value]of Object.entries(values))await browser.set(prefix+'-'+key,value);}
async function submit(form,button){await browser.evaluate(`document.getElementById('${form}').requestSubmit();void 0`);await browser.waitFor(`!document.getElementById('${button}').disabled`);}
async function example(id){await browser.set('quadratic-example',id);await press('quadratic-load-example');}
async function comparisons(){await press('scientific-run');await browser.waitFor("!document.getElementById('scientific-run').disabled&&PoissonQuadratic.lastScientificComparisons?.complete");}
const state=()=>browser.evaluate(`({p:PoissonQuadratic.lastResult,w:PoissonQuadratic.lastInterarrivalResult,t:PoissonQuadratic.lastArrivalResult,q:PoissonQuadratic.lastQuadraticResult,
 chartIds:typeof Chart==='undefined'?null:Object.values(Chart.instances).map(c=>({id:c.id,canvas:c.canvas.id}))})`);
async function coherent(){
  const checks=await browser.evaluate(`(()=>{const a=PoissonQuadratic,p=a.lastResult,w=a.lastInterarrivalResult,t=a.lastArrivalResult,q=a.lastQuadraticResult,failures=[];
    const check=(condition,label)=>{if(!condition)failures.push(label);},same=(left,right,label)=>check(JSON.stringify(left)===JSON.stringify(right),label);
    const displayed=(id,value)=>{const s=document.getElementById(id).textContent;check(value===null?s==='Undefined':Number.isFinite(Number(s))&&Math.abs(Number(s)-value)<=2e-10*Math.max(1,Math.abs(value)),id);};
    for(const [key,value]of Object.entries(p.summary)){if(typeof value==='number'||value===null){const id='poisson-stat-'+key;if(document.getElementById(id))displayed(id,value);}}
    for(const [prefix,r]of [['interarrival',w],['arrival',t]]){for(const [key,value]of Object.entries(r.summary)){if((typeof value==='number'||value===null)&&document.getElementById(prefix+'-stat-'+key))displayed(prefix+'-stat-'+key,value);}displayed(prefix+'-stat-D',r.distance.D);check(r.censored===false,prefix+' uncensored');}
    for(const key of ['n','a','b','c','SSE','SST','SSR','rSquared'])displayed('quadratic-stat-'+key,q.model[key]);
    displayed('comparison-pearson',q.comparison.pearson.r);displayed('comparison-fitted-squared',q.comparison.fittedPearson.rSquared);displayed('comparison-delta',q.comparison.deltaRSquared);
    const rows=[...document.querySelectorAll('#comparison-body tr')];same(rows.slice(2,6).map(r=>[...r.cells].slice(1).map(c=>c.textContent)),['SSE','SST','SSR','rSquared'].map(key=>[q.comparison.linear[key],q.model[key]].map(value=>value===null?'Undefined':Number(value.toPrecision(12)).toString())),'comparison metrics');
    check(document.querySelectorAll('#quadratic-body tr').length===Math.min(q.model.n,100),'prediction table');
    if(typeof Chart!=='undefined'){
      check(Object.keys(Chart.instances).length===6,'six owned charts');
      for(const chart of Object.values(Chart.instances))check(chart.data.datasets.every((_,i)=>chart.getDatasetMeta(i).data.every(point=>point.skip||Number.isFinite(point.x)&&Number.isFinite(point.y))),'finite pixels '+chart.canvas.id);
      const count=Chart.getChart('poisson-count-chart');check(count.data.datasets.every(d=>d.stepped==='before'),'right-continuous count steps');count.data.datasets.forEach((d,i)=>same(d.data,a.buildCountingPoints(p.paths[i]),'actual counting path '+i));
      for(const [prefix,r]of [['interarrival',w],['arrival',t]]){
        const density=Chart.getChart(prefix+'-density-chart'),cdf=Chart.getChart(prefix+'-cdf-chart');
        same(density.data.datasets[0].data,r.histogram.bins.map(b=>({x:b.lower+b.width/2,y:b.density})),prefix+' density');
        same(density.data.datasets[1].data,r.theory.map(p=>({x:p.x,y:p.pdf})),prefix+' PDF');
        same(cdf.data.datasets[0].data,[{x:0,y:0},...r.ecdf.points.map(p=>({x:p.x,y:p.right}))],prefix+' ECDF');check(cdf.data.datasets[0].stepped==='before',prefix+' right-continuous ECDF');
        same(cdf.data.datasets[1].data,r.theory.map(p=>({x:p.x,y:p.cdf})),prefix+' CDF');check(Math.abs(r.histogram.area-1)<1e-12,prefix+' normalized area');
      }
      const c=Chart.getChart('quadratic-chart');same(c.data.datasets[0].data,q.dataset,'observations');same(c.data.datasets[1].data,q.curve,'parabola');same(c.data.datasets[2].data,q.comparison.linearCurve,'line');check(c.data.datasets[1].tension===0&&c.data.datasets[2].tension===0,'no spline');
      if(document.getElementById('quadratic-residuals').checked){const d=c.data.datasets[3],m=c.getDatasetMeta(3);check(d.label.includes('Quadratic'),'residual ownership');check(q.dataset.every((p,i)=>d.data[3*i].x===d.data[3*i+1].x&&d.data[3*i+1].y===q.model.predictions[i]&&m.data[3*i].x===m.data[3*i+1].x&&m.data[3*i+2].skip),'vertical residuals');}
    }
    return {failures,chartCount:typeof Chart==='undefined'?0:Object.keys(Chart.instances).length};})()`);
  assert.deepEqual(checks.failures,[]);return state();
}
test('HW9 final navigation: real pointer opens the unique Completed homepage card, returns and re-enters',async()=>{
  const card=await browser.evaluate(`(()=>{const links=document.querySelectorAll('a[href="homework-10/"]'),c=links[0].closest('.card');return{count:links.length,title:c.querySelector('h3').textContent,status:c.querySelector('.status').textContent};})()`);
  assert.deepEqual(card,{count:1,title:'Homework 9 — Poisson Processes & Quadratic Regression',status:'Completed'});
  await enter();assert.match(await browser.evaluate("document.querySelector('header').textContent"),/Step 8 of 8 — Completed/);
  await pointer('a[href="../index.html"]');await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");await enter();
});
test('HW9 final default integration: real curves, complete samples, analytic references and active equations agree',async()=>{
  const s=await coherent();near(s.w.summary.mean,.4982363913,5e-10);near(s.w.summary.variance,.2411270338,5e-10);near(s.w.distance.D,.0076698374,5e-10);
  near(s.t.summary.mean,2.5207876336,5e-10);near(s.t.summary.variance,1.2475584358,5e-10);near(s.t.distance.D,.0148006341,5e-10);
  assert.equal(s.p.summary.theoreticalMean,20);assert.equal(s.q.model.a,0);assert.equal(s.q.model.b,0);assert.equal(s.q.model.c,1);assert.equal(s.q.comparison.deltaRSquared,1);
  assert.equal(await text('quadratic-equation'),'Ŷ = 0 + 0 X + 1 X²');
});
test('HW9 final counting integration: rerun, invalid input and reset preserve all other models',async()=>{
  const before=await state();await set('poisson',{rate:.5,horizon:10,pathCount:1000,seed:42});await submit('poisson-form','poisson-run');let s=await coherent();
  near(s.p.summary.empiricalMean,4.86);assert.deepEqual(s.w,before.w);assert.deepEqual(s.t,before.t);assert.deepEqual(s.q,before.q);
  const previous=s.p;await set('poisson',{rate:0});await submit('poisson-form','poisson-run');s=await coherent();assert.deepEqual(s.p,previous);assert.match(await text('poisson-feedback'),/previous valid/);
  await press('poisson-reset');s=await coherent();assert.equal(s.p.summary.totalEvents,1941);assert.deepEqual(s.w,before.w);assert.deepEqual(s.t,before.t);assert.deepEqual(s.q,before.q);
});
test('HW9 final waiting/arrival integration: separate controls change actual sampling without disturbing counting or fitting',async()=>{
  const before=await state();await set('interarrival',{rate:1,sampleSize:500,seed:42,binCount:20});await submit('interarrival-form','interarrival-generate');let s=await coherent();
  near(s.w.summary.mean,1.0419231214717333);assert.equal(s.w.sample.length,500);assert.deepEqual(s.t,before.t);assert.deepEqual(s.p,before.p);assert.deepEqual(s.q,before.q);
  const w=s.w;await set('arrival',{rate:2,arrivalIndex:2,sampleSize:500,seed:42,binCount:20});await submit('arrival-form','arrival-generate');s=await coherent();
  assert.equal(s.t.arrivalIndex,2);assert.equal(s.t.sample.length,500);assert.equal(s.t.diagnostics.generatedGaps,1000);assert.equal(s.t.summary.theoreticalMean,1);assert.equal(s.t.summary.theoreticalVariance,.5);
  assert.deepEqual(s.w,w);assert.deepEqual(s.p,before.p);assert.deepEqual(s.q,before.q);
});
test('HW9 final cancellation integration: resets invalidate pending work in all three Poisson experiments',async()=>{
  for(const [prefix,parameters,form]of [['poisson',{rate:2,horizon:10,pathCount:5000},'poisson-form'],['interarrival',{sampleSize:50000},'interarrival-form'],['arrival',{arrivalIndex:20,sampleSize:5000},'arrival-form']]){
    const q=(await state()).q;await set(prefix,parameters);
    const cancelled=await browser.evaluate(`(async()=>{document.getElementById('${form}').requestSubmit();const running=document.getElementById('${prefix==='poisson'?'poisson-run':prefix+'-generate'}').disabled;document.getElementById('${prefix}-reset').click();await new Promise(r=>setTimeout(r,60));return running;})()`);
    assert.equal(cancelled,true);assert.deepEqual((await coherent()).q,q);
  }
  const s=await state();assert.equal(s.p.pathCount,100);assert.equal(s.w.sampleSize,5000);assert.equal(s.t.arrivalIndex,5);near(s.w.summary.mean,.4982363913,5e-10);near(s.t.summary.mean,2.5207876336,5e-10);
});
test('HW9 final regression integration: all reference cases, custom fit, residuals and invalid input remain coherent',async()=>{
  const before=await state();for(const [id,r,r2l,r2q]of [['exact',0,0,1],['linearPositive',1,1,1],['linearNegative',-1,1,1],['noisy',-1/Math.sqrt(37),1/37,187/259],['constantResponse',null,null,null],['constantFit',0,0,0]]){
    await example(id);const s=await coherent(),c=s.q.comparison;for(const [value,expected]of [[c.pearson.r,r],[c.linear.rSquared,r2l],[c.quadratic.rSquared,r2q]])expected===null?assert.equal(value,null):near(value,expected);
    assert.deepEqual(s.p,before.p);assert.deepEqual(s.w,before.w);assert.deepEqual(s.t,before.t);
  }
  await browser.set('quadratic-input','x,y\n-2,9\n-1,5.5\n0,3\n1,1.5\n2,1');await press('quadratic-apply');let s=await coherent();near(s.q.model.a,3);near(s.q.model.b,-2);near(s.q.model.c,.5);
  await press('quadratic-residuals');await coherent();const previous=await state();
  for(const raw of ['0,0\n1,1','0,0\n1,NaN\n2,4','0,0\n0,1\n1,2']){await browser.set('quadratic-input',raw);await press('quadratic-apply');assert.deepEqual(await state(),previous);assert.match(await text('quadratic-feedback'),/previous valid/);}
  await press('quadratic-reset');s=await coherent();assert.equal(s.q.model.c,1);assert.equal(await browser.evaluate("document.getElementById('quadratic-residuals').checked"),false);
});
test('HW9 final comparative integration: all fixed experiments publish atomically and preserve interactive data/charts',async()=>{
  const before=await state();await comparisons();assert.deepEqual(await coherent(),before);
  const r=await browser.evaluate('PoissonQuadratic.lastScientificComparisons');assert.equal(r.complete,true);assert.deepEqual(r.counts.map(r=>r.summary.theoreticalMean),[5,10,20,40]);
  assert.equal(r.regressions[0].comparison.deltaRSquared,1);assert.equal(r.regressions[5].comparison.fittedPearson.status,'Undefined');
  assert.deepEqual(await browser.evaluate("['count','wait','arrival','regression'].map(id=>document.querySelectorAll('#scientific-'+id+'-body tr').length)"),[4,4,4,6]);
  await press('scientific-reset');assert.equal(await browser.evaluate('PoissonQuadratic.lastScientificComparisons'),null);assert.deepEqual(await state(),before);
});
test('HW9 final CDN-off integration: homepage navigation, all numerical experiments and comparisons survive without Chart.js',async()=>{
  await pointer('a[href="../index.html"]');await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await enter();assert.equal(await browser.evaluate('typeof Chart'),'undefined');await coherent();
  await set('poisson',{rate:1,horizon:1,pathCount:10,seed:17});await submit('poisson-form','poisson-run');await set('interarrival',{rate:1,sampleSize:100});await submit('interarrival-form','interarrival-generate');
  await set('arrival',{arrivalIndex:1,sampleSize:100});await submit('arrival-form','arrival-generate');await example('noisy');await coherent();await comparisons();await coherent();
  assert.match(await text('poisson-chart-warning'),/Chart.js is unavailable/);assert.match(await text('quadratic-chart-warning'),/Chart.js is unavailable/);
  for(const id of ['poisson-reset','interarrival-reset','arrival-reset','quadratic-reset'])await press(id);await coherent();
  await browser.send('Network.setBlockedURLs',{urls:[]});await browser.send('Page.navigate',{url:origin+'/'});await browser.waitFor("location.pathname==='/'&&document.readyState==='complete'");await enter();await coherent();
});
for(const width of [320,768,1440])test(`HW9 final responsive: real homepage navigation, populated tables, formulas and six charts fit ${width}px`,async()=>{
  await browser.viewport(width);await pointer('a[href="../index.html"]');await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth>document.documentElement.clientWidth'),false);await enter();await comparisons();await example('noisy');await press('quadratic-residuals');await coherent();
  const layout=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
    overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
    clipped:[...document.querySelectorAll('html,body,main,section,table,.formula')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX)),
    readable:[...document.querySelectorAll('.formula')].every(e=>parseFloat(getComputedStyle(e).fontSize)>=14&&e.getBoundingClientRect().height>0)};})()`);
  assert.deepEqual(layout,{overflow:false,elements:[],clipped:false,readable:true});
  if(process.env.HW9_FINAL_SCREENSHOT_DIR){const directory=process.env.HW9_FINAL_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
    for(const id of ['poisson-count-chart','interarrival-density-chart','arrival-cdf-chart','quadratic-chart','scientific-regression-table','conclusions-limitations']){
      await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(directory,`${id}-${width}.png`),Buffer.from(shot.data,'base64'));
    }
  }
});
