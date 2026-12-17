import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';
let browser,origin,theory;
const fields={initialValue:'gbm-initial',drift:'gbm-drift',volatility:'gbm-volatility',horizon:'gbm-horizon',steps:'gbm-steps',pathCount:'gbm-paths',seed:'gbm-seed'};
const defaults={initialValue:100,drift:0.05,volatility:0.2,horizon:1,steps:252,pathCount:1000,seed:42};
const near=(a,b,tol=2e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const theoryText=()=>browser.evaluate("[...document.querySelectorAll('section.card')].filter(e=>!['assignment','gbm-simulation','ou-simulation'].includes(e.getAttribute('aria-labelledby'))).map(e=>e.textContent)");
async function open(){await browser.send('Page.navigate',{url:origin+'/homework-11/'});await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'");await ready();}
async function ready(){await browser.waitFor("typeof StochasticProcessesHW10!=='undefined'&&StochasticProcessesHW10.lastGBMResult&&StochasticProcessesHW10.lastOUResult&&!document.getElementById('ou-run').disabled&&!document.getElementById('gbm-run').disabled");}
async function set(p){for(const [key,value]of Object.entries(p))await browser.set(fields[key],String(value));}
async function apply(p){await set(p);await browser.click('gbm-run');await ready();}
async function snapshot(){return browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastGBMResult,c=typeof Chart==='function'?Chart.getChart('gbm-chart'):null;
 return{parameters:r.parameters,summary:r.summary,first:r.paths[0].values.slice(0,6),last:r.paths[0].finalValue,
 active:document.getElementById('gbm-active').textContent,statistics:document.getElementById('gbm-summary').textContent,
 rows:document.getElementById('gbm-observations-body').textContent,terminal:document.getElementById('gbm-terminal-body').textContent,
 chart:c?{id:c.id,count:Object.keys(Chart.instances).length,sets:c.data.datasets.length}:null};})()`);}
async function coherent(){
 const r=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastGBMResult;return{summary:r.summary,n:r.parameters.steps,m:r.parameters.pathCount,
   first:r.paths[0].values.slice(0,100),times:r.times.slice(0,100),terminals:r.paths.slice(0,50).map(p=>p.finalValue),
   table:[...document.querySelectorAll('#gbm-observations-body tr')].map(e=>[...e.cells].map(c=>c.textContent)),
   terminal:[...document.querySelectorAll('#gbm-terminal-body tr')].map(e=>[...e.cells].map(c=>c.textContent))};})()`);
 for(const [key,value]of Object.entries(r.summary))if(['pathCount','mean','variance','standardDeviation','minimum','maximum','theoreticalMean','theoreticalVariance','theoreticalStandardDeviation','relativeMeanError','relativeVarianceError'].includes(key)){
  const actual=await text('gbm-stat-'+key);if(value===null)assert.equal(actual,'Undefined');else near(Number(actual),value);
 }
 assert.equal(r.table.length,Math.min(100,r.n+1));assert.equal(r.terminal.length,Math.min(50,r.m));
 r.table.forEach((row,i)=>{assert.equal(Number(row[0]),i);near(Number(row[1]),r.times[i]);near(Number(row[2]),r.first[i]);});
 r.terminal.forEach((row,i)=>{assert.equal(Number(row[0]),i+1);near(Number(row[2]),r.terminals[i]);});
 assert.doesNotMatch(await text('gbm-summary'),/NaN|Infinity/);assert.equal(await text('gbm-model-status'),'Valid');
}
async function shot(name,id){const dir=process.env.HW10_GBM_SCREENSHOT_DIR;if(!dir)return;if(id)await browser.evaluate(`(()=>{const e=document.getElementById('${id}');(e.tagName==='TBODY'?e.closest('table'):e).scrollIntoView({block:e.tagName==='TBODY'?'start':'center'});})()`);await mkdir(dir,{recursive:true});const s=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,name+'.png'),Buffer.from(s.data,'base64'));}
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await open();theory=await theoryText();await browser.evaluate('(()=>{window.initialOUResult=StochasticProcessesHW10.lastOUResult;})()');});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});

test('GBM UI defaults: seeded complete ensemble, real terminal statistics and capped tables',async()=>{
 const s=await snapshot();assert.deepEqual(s.parameters,defaults);assert.equal(await text('gbm-operation-status'),'Valid');
 for(const [key,id]of Object.entries(fields))assert.equal(Number(await browser.evaluate(`document.getElementById('${id}').value`)),defaults[key]);
 near(s.summary.mean,107.36838791529455);near(s.summary.variance,464.61781815822445);near(s.last,67.01326027322341);
 assert.match(await text('gbm-table-note'),/100 of 253/);assert.match(await text('gbm-terminal-note'),/50 of 1000/);
 assert.match(await text('gbm-interpretation'),/not their proof/);await coherent();
});
test('GBM chart: actual paths and both means use the full exact grid, linear axes and no splines',async()=>{
 const state=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastGBMResult,c=Chart.getChart('gbm-chart');return{
 count:Object.keys(Chart.instances).length,sets:c.data.datasets.map((d,i)=>({label:d.label,tension:d.tension,role:r.chartSeries[i].role,
 exact:JSON.stringify(d.data)===JSON.stringify(r.chartSeries[i].data),n:d.data.length,first:d.data[0],color:d.borderColor,dash:d.borderDash})),
 scales:[c.options.scales.x.type,c.options.scales.y.type],finite:c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))};})()`);
 assert.equal(state.count,2);assert.equal(state.sets.length,12);assert.deepEqual(state.scales,['linear','linear']);assert.equal(state.finite,true);
 assert.equal(new Set(state.sets.slice(0,10).map(d=>d.color)).size,10);
 for(const s of state.sets){assert.equal(s.exact,true);assert.equal(s.tension,0);assert.equal(s.n,253);assert.deepEqual(s.first,{x:0,y:100});}
 assert.equal(state.sets.at(-2).label,'Theoretical mean');assert.ok(state.sets.at(-2).dash.length>0);assert.equal(state.sets.at(-1).label,'Empirical mean (all paths)');
});
test('GBM UI apply: every output and chart instance follows the same new parameters',async()=>{
 const before=await snapshot();const params={initialValue:80,drift:-0.02,volatility:0.1,horizon:2,steps:16,pathCount:12,seed:7};await apply(params);
 const after=await snapshot();assert.deepEqual(after.parameters,params);assert.notEqual(after.chart.id,before.chart.id);assert.equal(after.chart.count,2);assert.equal(after.first[0],80);
 near(after.summary.theoreticalMean,80*Math.exp(-0.04));await coherent();
});
test('GBM UI deterministic and single-path cases show zero and Undefined for the appropriate metrics',async()=>{
 await apply({drift:0,volatility:0,pathCount:3});const s=await snapshot();assert.equal(s.summary.variance,0);assert.equal(s.summary.theoreticalVariance,0);assert.equal(s.summary.relativeVarianceError,null);assert.ok(s.first.every(v=>v===80));
 assert.match(await text('gbm-interpretation'),/no random variability/);await coherent();
 await apply({volatility:0.2,pathCount:1});assert.equal(await text('gbm-stat-variance'),'Undefined');assert.equal(await text('gbm-stat-standardDeviation'),'Undefined');await coherent();
});
test('GBM UI extreme permitted scales retain finite real coordinates and readable statistics',async()=>{
 for(const [initialValue,volatility]of [[1e-100,0.2],[1e100,0]]){
  await apply({...defaults,initialValue,volatility,drift:0,steps:8,pathCount:4});await coherent();
  const state=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastGBMResult,c=Chart.getChart('gbm-chart');return{positive:r.paths.every(p=>p.values.every(x=>Number.isFinite(x)&&x>0)),finite:c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))),mean:r.summary.mean,variance:r.summary.variance};})()`);
  assert.equal(state.positive,true);assert.equal(state.finite,true);assert.ok(state.mean>0);if(volatility>0)assert.ok(state.variance>0);else assert.equal(state.variance,0);
 }
});
test('GBM UI invalid and numerical errors preserve the complete prior data, statistics, tables and chart',async()=>{
 const before=await snapshot();
 for(const [field,value]of [['initialValue',0],['drift',''],['volatility',-1],['steps',1.5],['seed',2**32]]){
  await set({[field]:value});await browser.click('gbm-run');assert.equal(await text('gbm-operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);await set(before.parameters);
 }
 await set({pathCount:5000,steps:10000});await browser.click('gbm-run');assert.equal(await text('gbm-operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);
 await set({...defaults,volatility:5,horizon:100});await browser.click('gbm-run');assert.equal(await text('gbm-operation-status'),'Unavailable');assert.deepEqual(await snapshot(),before);assert.match(await text('gbm-feedback'),/preserved/);
 await set({...defaults,volatility:1e-18});await browser.click('gbm-run');assert.equal(await text('gbm-operation-status'),'Unavailable');assert.deepEqual(await snapshot(),before);assert.match(await text('gbm-feedback'),/dispersion/);
});
test('GBM UI reset and repeated simulations reproduce defaults without leaking Chart instances',async()=>{
 for(let i=0;i<2;i++){
  await browser.click('gbm-reset');await ready();const s=await snapshot();assert.deepEqual(s.parameters,defaults);near(s.summary.mean,107.36838791529455);assert.equal(s.chart.count,2);
  await apply({steps:8,pathCount:5,seed:99});const changed=await snapshot();assert.equal(changed.chart.count,2);assert.notEqual(changed.chart.id,s.chart.id);
 }
});
test('GBM UI cancellation yields to browser timers and never publishes partial or stale results',async()=>{
 const before=await snapshot();await set({...defaults,steps:10000,pathCount:100});
 await browser.evaluate("document.getElementById('gbm-form').requestSubmit()");await browser.waitFor("!document.getElementById('gbm-cancel').disabled");
 assert.equal(await browser.evaluate('new Promise(resolve=>setTimeout(()=>resolve(true),0))'),true);
 await browser.evaluate("document.getElementById('gbm-cancel').click()");await browser.waitFor("!document.getElementById('gbm-run').disabled");
 assert.equal(await text('gbm-operation-status'),'Cancelled');assert.deepEqual(await snapshot(),before);
 await browser.evaluate('new Promise(resolve=>setTimeout(resolve,30))');assert.deepEqual(await snapshot(),before);
 await browser.evaluate("document.getElementById('gbm-form').requestSubmit()");await browser.waitFor("!document.getElementById('gbm-cancel').disabled");
 await browser.click('gbm-reset');await ready();assert.deepEqual((await snapshot()).parameters,defaults);await coherent();
});
test('GBM UI edits cancel a pending run while the active-result label retains the committed parameters',async()=>{
 const before=await snapshot();await set({steps:10000,pathCount:100});await browser.evaluate("document.getElementById('gbm-form').requestSubmit()");
 await browser.waitFor("!document.getElementById('gbm-cancel').disabled");await browser.set('gbm-seed','8');
 assert.equal(await text('gbm-operation-status'),'Cancelled');assert.deepEqual(await snapshot(),before);
 await browser.evaluate('new Promise(resolve=>setTimeout(resolve,30))');assert.deepEqual(await snapshot(),before);
});
test('GBM CDN fallback: real blocked Chart.js preserves simulation, statistics, tables and reset',async()=>{
 await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*chart.umd.min.js*']});await open();
 assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.match(await text('gbm-chart-warning'),/unavailable/);await coherent();
 await apply({...defaults,steps:8,pathCount:4,seed:7});await coherent();assert.equal((await snapshot()).chart,null);
 await browser.click('gbm-reset');await ready();assert.deepEqual((await snapshot()).parameters,defaults);await coherent();
 await browser.send('Network.setBlockedURLs',{urls:[]});await open();assert.equal((await snapshot()).chart.count,2);await browser.evaluate('(()=>{window.initialOUResult=StochasticProcessesHW10.lastOUResult;})()');
});
test('GBM chart construction failure cleans partial instances while complete numerical results remain available',async()=>{
 await browser.evaluate("(()=>{window.GBMOriginalChart=Chart;window.Chart=class extends Chart{constructor(...args){super(...args);throw Error('Simulated chart failure')}};})()");
 await apply({...defaults,steps:8,pathCount:3});assert.match(await text('gbm-chart-warning'),/unavailable/);await coherent();
 assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),1);
 await browser.evaluate('(()=>{window.Chart=window.GBMOriginalChart;})()');await browser.click('gbm-reset');await ready();assert.equal((await snapshot()).chart.count,2);
});
test('GBM experiment cannot alter OU state, theoretical comparison, Poisson or probability-inequality sections',async()=>{
 assert.deepEqual(await theoryText(),theory);assert.equal(await browser.evaluate('StochasticProcessesHW10.lastOUResult===window.initialOUResult'),true);
 assert.equal(await browser.evaluate("[...document.querySelectorAll('canvas,input,button,form')].filter(e=>!e.closest('section[aria-labelledby=\"gbm-simulation\"],section[aria-labelledby=\"ou-simulation\"],section[aria-labelledby=\"trajectory-comparison\"],section[aria-labelledby=\"poisson-limit\"],section[aria-labelledby=\"markov-inequality\"],section[aria-labelledby=\"chebyshev-inequality\"],section[aria-labelledby=\"conclusions\"]')).length"),0);
 assert.equal(await browser.evaluate("['buildMarkovExperiment','buildChebyshevExperiment'].some(k=>typeof StochasticProcessesHW10[k]!=='function')"),false);
});
for(const width of [320,375,768,1024,1440]){
 test(`GBM responsive: valid, invalid and Unavailable states fit ${width}px with readable chart and tables`,async()=>{
  await browser.viewport(width);
  for(const [state,parameters]of [['valid',defaults],['invalid',{...defaults,initialValue:0}],['numeric',{...defaults,volatility:5,horizon:100}]]){
   if(state!=='valid'){await set(parameters);await browser.click('gbm-run');}
   const layout=await browser.evaluate(`(()=>{const visible=e=>e.getBoundingClientRect().width>0;return{
    scroll:document.documentElement.scrollWidth,width:innerWidth,
    overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!e.closest('.accounts-table-wrapper')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1;}).map(e=>e.id||e.tagName),
    canvas:document.getElementById('gbm-chart').getBoundingClientRect().width,parent:document.getElementById('gbm-chart').parentElement.clientWidth,
    regions:[...document.querySelectorAll('.accounts-table-wrapper')].map(e=>e.getBoundingClientRect().right)};})()`);
   assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);assert.ok(layout.canvas<=layout.parent+1);assert.ok(layout.regions.every(r=>r<=width+1));await coherent();
  }
  await set(defaults);
  await shot('gbm-chart-'+width,'gbm-chart');await shot('gbm-summary-'+width,'gbm-summary');await shot('gbm-table-'+width,'gbm-observations-body');
 });
}
