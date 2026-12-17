import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startBrowser} from './browser-helper.mjs';
let browser,origin,theory;
const defaults={initialValue:5,meanReversion:1.5,equilibrium:0,volatility:1,horizon:5,steps:500,pathCount:1000,seed:42};
const fields={initialValue:'ou-initial',meanReversion:'ou-theta',equilibrium:'ou-equilibrium',volatility:'ou-volatility',horizon:'ou-horizon',steps:'ou-steps',pathCount:'ou-paths',seed:'ou-seed'};
const near=(a,b,tol=3e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const staticTheory=()=>browser.evaluate("[...document.querySelectorAll('section.card')].filter(e=>!['assignment','gbm-simulation','ou-simulation'].includes(e.getAttribute('aria-labelledby'))).map(e=>e.textContent)");
async function ready(){await browser.waitFor("typeof StochasticProcessesHW10!=='undefined'&&StochasticProcessesHW10.lastOUResult&&StochasticProcessesHW10.lastGBMResult&&!document.getElementById('ou-run').disabled&&!document.getElementById('gbm-run').disabled");}
async function open(){await browser.send('Page.navigate',{url:origin+'/homework-11/'});await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'");await ready();}
async function set(p){for(const [key,value]of Object.entries(p))await browser.set(fields[key],String(value));}
async function apply(p){await set(p);await browser.click('ou-run');await ready();}
async function snapshot(){return browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastOUResult,c=typeof Chart==='function'?Chart.getChart('ou-chart'):null;return{
 parameters:r.parameters,summary:r.summary,first:r.paths[0].values.slice(0,6),last:r.paths[0].finalValue,
 active:document.getElementById('ou-active').textContent,statistics:document.getElementById('ou-summary').textContent,
 rows:document.getElementById('ou-observations-body').textContent,terminal:document.getElementById('ou-terminal-body').textContent,
 chart:c?{id:c.id,count:Object.keys(Chart.instances).length,sets:c.data.datasets.length}:null};})()`);}
async function gbmSnapshot(){return browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastGBMResult,c=typeof Chart==='function'?Chart.getChart('gbm-chart'):null;return{parameters:r.parameters,summary:r.summary,first:r.paths[0].values.slice(0,6),last:r.paths[0].finalValue,statistics:document.getElementById('gbm-summary').textContent,rows:document.getElementById('gbm-observations-body').textContent,chart:c?c.id:null};})()`);}
async function coherent(){
 const r=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastOUResult;return{summary:r.summary,n:r.parameters.steps,m:r.parameters.pathCount,
 first:r.paths[0].values.slice(0,100),times:r.times.slice(0,100),terminals:r.paths.slice(0,50).map(p=>p.finalValue),
 table:[...document.querySelectorAll('#ou-observations-body tr')].map(e=>[...e.cells].map(c=>c.textContent)),
 terminal:[...document.querySelectorAll('#ou-terminal-body tr')].map(e=>[...e.cells].map(c=>c.textContent))};})()`);
 for(const [key,value]of Object.entries(r.summary))if(typeof value==='number'||value===null){const actual=await text('ou-stat-'+key);if(value===null)assert.equal(actual,'Undefined');else near(Number(actual),value);}
 assert.equal(r.table.length,Math.min(100,r.n+1));assert.equal(r.terminal.length,Math.min(50,r.m));
 r.table.forEach((row,i)=>{assert.equal(Number(row[0]),i);near(Number(row[1]),r.times[i]);near(Number(row[2]),r.first[i]);});
 r.terminal.forEach((row,i)=>{assert.equal(Number(row[0]),i+1);near(Number(row[2]),r.terminals[i]);});
 assert.doesNotMatch(await text('ou-summary'),/NaN|Infinity/);assert.equal(await text('ou-model-status'),'Valid');
}
async function shot(name,id){const dir=process.env.HW10_OU_SCREENSHOT_DIR;if(!dir)return;await browser.evaluate(`(()=>{const e=document.getElementById('${id}');(e.tagName==='TBODY'?e.closest('table'):e).scrollIntoView({block:e.tagName==='TBODY'?'start':'center'});})()`);await mkdir(dir,{recursive:true});const s=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,name+'.png'),Buffer.from(s.data,'base64'));}
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await open();theory=await staticTheory();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});

test('OU UI defaults: computed seed-42 results, finite/stationary moments and complete table caps',async()=>{
 const s=await snapshot();assert.deepEqual(s.parameters,defaults);assert.equal(await text('ou-operation-status'),'Valid');
 for(const [key,id]of Object.entries(fields))assert.equal(Number(await browser.evaluate(`document.getElementById('${id}').value`)),defaults[key]);
 near(s.summary.mean,-0.009622690608586086);near(s.summary.variance,0.3249226869964628);near(s.last,-0.7521580284882563);
 near(s.summary.theoreticalMean,5*Math.exp(-7.5));near(s.summary.theoreticalVariance,(1-Math.exp(-15))/3);near(s.summary.stationaryVariance,1/3);
 assert.match(await text('ou-table-note'),/100 of 501/);assert.match(await text('ou-terminal-note'),/50 of 1000/);assert.match(await text('ou-interpretation'),/not their proof/);await coherent();
});
test('OU chart: real signed paths, both means and horizontal equilibrium use the complete linear grid',async()=>{
 const state=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastOUResult,c=Chart.getChart('ou-chart');return{
 count:Object.keys(Chart.instances).length,sets:c.data.datasets.map((d,i)=>({label:d.label,tension:d.tension,role:r.chartSeries[i].role,exact:JSON.stringify(d.data)===JSON.stringify(r.chartSeries[i].data),n:d.data.length,first:d.data[0],color:d.borderColor,dash:d.borderDash})),
 scales:[c.options.scales.x.type,c.options.scales.y.type],negative:c.data.datasets[0].data.some(p=>p.y<0),finite:c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))};})()`);
 assert.equal(state.count,2);assert.equal(state.sets.length,13);assert.deepEqual(state.scales,['linear','linear']);assert.equal(state.negative,true);assert.equal(state.finite,true);
 assert.equal(new Set(state.sets.slice(0,10).map(d=>d.color)).size,10);
 for(const s of state.sets){assert.equal(s.exact,true);assert.equal(s.tension,0);assert.equal(s.n,501);assert.equal(s.first.x,0);if(s.role!=='equilibrium')assert.equal(s.first.y,5);}
 assert.deepEqual(state.sets.slice(-3).map(s=>s.role),['theory','empirical','equilibrium']);assert.notDeepEqual(state.sets.at(-3).dash,state.sets.at(-1).dash);
});
test('OU run: signed initial value and equilibrium update every metric, grid and chart without touching GBM',async()=>{
 const gbm=await gbmSnapshot(),before=await snapshot(),params={initialValue:-5,meanReversion:0.5,equilibrium:-2,volatility:0.7,horizon:2,steps:16,pathCount:12,seed:7};await apply(params);
 const s=await snapshot();assert.deepEqual(s.parameters,params);assert.notEqual(s.chart.id,before.chart.id);assert.equal(s.chart.count,2);assert.equal(s.first[0],-5);
 near(s.summary.theoreticalMean,-2-3*Math.exp(-1));assert.deepEqual(await gbmSnapshot(),gbm);await coherent();
});
test('OU deterministic sigma=0 and M=1 distinguish zero variance from Undefined sample moments',async()=>{
 await apply({...defaults,volatility:0,steps:8,pathCount:3});const s=await snapshot();assert.equal(s.summary.variance,0);assert.equal(s.summary.theoreticalVariance,0);assert.equal(s.summary.stationaryVariance,0);
 const same=await browser.evaluate('StochasticProcessesHW10.lastOUResult.paths.every(p=>JSON.stringify(p.values)===JSON.stringify(StochasticProcessesHW10.lastOUResult.paths[0].values))');assert.equal(same,true);assert.match(await text('ou-interpretation'),/deterministic/);await coherent();
 await apply({volatility:1,pathCount:1});assert.equal(await text('ou-stat-variance'),'Undefined');assert.equal(await text('ou-stat-standardDeviation'),'Undefined');await coherent();
});
test('OU initial equilibrium preserves the theoretical mean while noisy realizations keep fluctuating',async()=>{
 await apply({...defaults,initialValue:-2,equilibrium:-2,steps:16,pathCount:5});
 const state=await browser.evaluate('({mean:StochasticProcessesHW10.lastOUResult.theoreticalMeans.every(x=>x===-2),noise:StochasticProcessesHW10.lastOUResult.paths[0].values.some(x=>x!==-2)})');assert.deepEqual(state,{mean:true,noise:true});await coherent();
});
test('OU theta controls mean decay, stationary variance and half-life with real recomputation',async()=>{
 await apply({...defaults,steps:8,pathCount:4,meanReversion:0.5});const slow=(await snapshot()).summary;
 await apply({meanReversion:2});const fast=(await snapshot()).summary;
 assert.ok(slow.theoreticalMean>fast.theoreticalMean);near(slow.stationaryVariance,1);near(fast.stationaryVariance,0.25);near(slow.halfLife/fast.halfLife,4);await coherent();
});
test('OU invalid and unavailable operations preserve the exact last valid state and rendered chart',async()=>{
 const before=await snapshot(),gbm=await gbmSnapshot();
 for(const [key,value]of [['meanReversion',0],['meanReversion',-1],['volatility',-1],['initialValue',''],['steps',1.5],['pathCount',5001],['seed',2**32]]){
  await set({...before.parameters,[key]:value});await browser.click('ou-run');assert.equal(await text('ou-operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);
 }
 await set({...before.parameters,steps:10000,pathCount:101});await browser.click('ou-run');assert.equal(await text('ou-operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);
 for(const extra of [{volatility:1e-200},{volatility:1e-20},{meanReversion:1e6,equilibrium:0,initialValue:5}]){
  await set({...before.parameters,...extra});await browser.click('ou-run');assert.equal(await text('ou-operation-status'),'Unavailable');assert.deepEqual(await snapshot(),before);
 }
 assert.deepEqual(await gbmSnapshot(),gbm);await coherent();
});
test('OU reset and repeated runs restore defaults and own exactly one OU chart instance',async()=>{
 const gbm=await gbmSnapshot();for(let i=0;i<2;i++){
  await browser.click('ou-reset');await ready();const s=await snapshot();assert.deepEqual(s.parameters,defaults);near(s.summary.mean,-0.009622690608586086);assert.equal(s.chart.count,2);
  await apply({steps:8,pathCount:3,seed:99});assert.equal((await snapshot()).chart.count,2);
 }
 assert.deepEqual(await gbmSnapshot(),gbm);
});
test('OU cancellation and edits yield to timers and preserve the previous complete ensemble',async()=>{
 const before=await snapshot(),gbm=await gbmSnapshot();await set({...defaults,steps:10000,pathCount:100});
 await browser.evaluate("document.getElementById('ou-form').requestSubmit()");await browser.waitFor("!document.getElementById('ou-cancel').disabled");
 assert.equal(await browser.evaluate('new Promise(resolve=>setTimeout(()=>resolve(true),0))'),true);
 await browser.evaluate("document.getElementById('ou-cancel').click()");assert.equal(await text('ou-operation-status'),'Cancelled');assert.deepEqual(await snapshot(),before);
 await browser.evaluate("document.getElementById('ou-form').requestSubmit()");await browser.waitFor("!document.getElementById('ou-cancel').disabled");await browser.set('ou-seed','8');
 assert.equal(await text('ou-operation-status'),'Cancelled');await browser.evaluate('new Promise(resolve=>setTimeout(resolve,30))');assert.deepEqual(await snapshot(),before);assert.deepEqual(await gbmSnapshot(),gbm);
});
test('OU and GBM cancellation controls do not cancel the other experiment in progress',async()=>{
 const gbm=await gbmSnapshot(),ou=await snapshot();
 await browser.set('gbm-steps','10000');await browser.set('gbm-paths','100');await browser.evaluate("document.getElementById('gbm-form').requestSubmit()");
 await set({...defaults,steps:10000,pathCount:100});await browser.evaluate("document.getElementById('ou-form').requestSubmit()");await browser.waitFor("!document.getElementById('ou-cancel').disabled");
 await browser.evaluate("document.getElementById('ou-cancel').click()");assert.equal(await text('gbm-operation-status'),'Running');
 await browser.evaluate("document.getElementById('gbm-cancel').click()");assert.deepEqual(await snapshot(),ou);assert.deepEqual(await gbmSnapshot(),gbm);
 await browser.click('ou-reset');await ready();assert.deepEqual(await gbmSnapshot(),gbm);
});
test('OU CDN fallback keeps both experiments usable and numeric results accessible',async()=>{
 await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*chart.umd.min.js*']});await open();
 assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.match(await text('ou-chart-warning'),/unavailable/);assert.match(await text('gbm-chart-warning'),/unavailable/);await coherent();
 const gbm=await gbmSnapshot();await apply({...defaults,initialValue:-5,equilibrium:-2,steps:8,pathCount:4});assert.equal((await snapshot()).chart,null);assert.deepEqual(await gbmSnapshot(),gbm);await coherent();
 await browser.click('ou-reset');await ready();assert.deepEqual((await snapshot()).parameters,defaults);await coherent();
 await browser.send('Network.setBlockedURLs',{urls:[]});await open();assert.equal((await snapshot()).chart.count,2);
});
test('OU chart failure destroys only its partial instance and leaves the GBM chart intact',async()=>{
 const gbm=await gbmSnapshot();await browser.evaluate("(()=>{window.OUOriginalChart=Chart;window.Chart=class extends Chart{constructor(...args){super(...args);throw Error('Simulated OU chart failure')}};})()");
 await apply({...defaults,steps:8,pathCount:3});assert.match(await text('ou-chart-warning'),/unavailable/);await coherent();assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),1);assert.deepEqual(await gbmSnapshot(),gbm);
 await browser.evaluate('(()=>{window.Chart=window.OUOriginalChart;})()');await browser.click('ou-reset');await ready();assert.equal((await snapshot()).chart.count,2);
});
test('OU leaves all theory and future experiments unchanged; internal and Back navigation work',async()=>{
 assert.deepEqual(await staticTheory(),theory);assert.equal(await browser.evaluate("['buildMarkovExperiment','buildChebyshevExperiment'].some(k=>typeof StochasticProcessesHW10[k]!=='function')"),false);
 await browser.evaluate("document.querySelector('nav a[href=\"#ou-simulation\"]').click()");assert.equal(await browser.evaluate('location.hash'),'#ou-simulation');
 await browser.evaluate("document.querySelector('header a.homework-button').click()");await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");await open();
});
for(const width of [320,375,768,1024,1440]){
 test(`OU responsive: real results, signed states and preserved errors fit ${width}px without global overflow`,async()=>{
  await browser.viewport(width);
  for(const params of [{...defaults,initialValue:-5,equilibrium:-2,steps:32,pathCount:10},{...defaults,meanReversion:0},{...defaults,volatility:1e-200}]){
   await set(params);await browser.click('ou-run');await ready();
   const layout=await browser.evaluate(`(()=>{const visible=e=>e.getBoundingClientRect().width>0;return{
    scroll:document.documentElement.scrollWidth,width:innerWidth,
    overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!e.closest('.accounts-table-wrapper')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1;}).map(e=>e.id||e.tagName),
    canvas:document.getElementById('ou-chart').getBoundingClientRect().width,parent:document.getElementById('ou-chart').parentElement.clientWidth};})()`);
   assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);assert.ok(layout.canvas<=layout.parent+1);await coherent();
  }
  await shot('ou-chart-'+width,'ou-chart');await shot('ou-summary-'+width,'ou-summary');await shot('ou-table-'+width,'ou-observations-body');
 });
}
