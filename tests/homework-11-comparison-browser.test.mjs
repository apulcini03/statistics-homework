import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startBrowser} from './browser-helper.mjs';
let browser,origin,theory;
const defaults={horizon:5,steps:500,pathCount:200,seed:42,gbm:{initialValue:100,drift:.05,volatility:.2},ou:{initialValue:5,meanReversion:1.5,equilibrium:0,volatility:1}};
const fields={horizon:'horizon',steps:'steps',pathCount:'paths',seed:'seed','gbm.initialValue':'gbm-initial','gbm.drift':'gbm-drift','gbm.volatility':'gbm-volatility','ou.initialValue':'ou-initial','ou.meanReversion':'ou-theta','ou.equilibrium':'ou-equilibrium','ou.volatility':'ou-volatility'};
const keys=['pathCount','initialValue','mean','theoreticalMean','variance','theoreticalVariance','standardDeviation','theoreticalStandardDeviation','minimum','maximum','equilibrium','stationaryVariance','halfLife'];
const near=(a,b,tol=3e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const text=id=>browser.evaluate(`document.getElementById('comparison-'+${JSON.stringify(id)}).textContent`);
const staticTheory=()=>browser.evaluate("[...document.querySelectorAll('section.card')].filter(e=>!['assignment','gbm-simulation','ou-simulation','trajectory-comparison'].includes(e.getAttribute('aria-labelledby'))).map(e=>e.textContent)");
async function open(){await browser.send('Page.navigate',{url:origin+'/homework-11/'});await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'&&typeof StochasticProcessesHW10!=='undefined'&&StochasticProcessesHW10.lastGBMResult&&StochasticProcessesHW10.lastOUResult&&!document.getElementById('gbm-run').disabled&&!document.getElementById('ou-run').disabled");}
async function ready(){await browser.waitFor("StochasticProcessesHW10.lastComparisonResult&&!document.getElementById('comparison-run').disabled&&document.getElementById('comparison-operation-status').textContent==='Valid'");}
async function set(p){for(const [key,id]of Object.entries(fields)){const parts=key.split('.'),value=parts.length===1?p[key]:p[parts[0]]?.[parts[1]];if(value!==undefined)await browser.set('comparison-'+id,String(value));}}
async function apply(p){await set(p);await browser.click('comparison-run');await ready();}
async function standalone(){return browser.evaluate(`Object.fromEntries(['GBM','OU'].map(kind=>{const r=StochasticProcessesHW10['last'+kind+'Result'],k=kind.toLowerCase(),c=typeof Chart==='function'?Chart.getChart(k+'-chart'):null;return[k,{parameters:r.parameters,summary:r.summary,first:r.paths[0].values.slice(0,6),last:r.paths[0].finalValue,fields:[...document.querySelectorAll('#'+k+'-form input')].map(e=>e.value),table:document.getElementById(k+'-observations-body').textContent,chart:c?.id??null}]}))`);}
async function snapshot(){return browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastComparisonResult;return{parameters:r.parameters,summary:r.summary,first:r.pairs[0].normals.slice(0,4),terminals:r.pairs.slice(0,5).map(p=>[p.gbm.finalValue,p.ou.finalValue]),active:document.getElementById('comparison-active').textContent,
 tables:['statistics','moments','observations','terminal'].map(name=>document.getElementById('comparison-'+name+'-body').textContent),charts:['gbm','ou'].map(kind=>typeof Chart==='function'?Chart.getChart('comparison-'+kind+'-chart')?.id??null:null)};})()`);}
async function coherent(){const r=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastComparisonResult;return{parameters:r.parameters,summary:r.summary,moments:r.momentRows,
 stats:[...document.querySelectorAll('#comparison-statistics-body tr')].map(e=>[...e.cells].map(c=>c.textContent)),
 table:[...document.querySelectorAll('#comparison-moments-body tr')].map(e=>[...e.cells].map(c=>c.textContent)),
 first:r.pairs[0].gbm.values.slice(0,100),ou:r.pairs[0].ou.values.slice(0,100),z:r.pairs[0].normals.slice(0,99),times:r.times.slice(0,100),
 observations:[...document.querySelectorAll('#comparison-observations-body tr')].map(e=>[...e.cells].map(c=>c.textContent)),
 terminals:r.pairs.slice(0,50).map(pair=>[pair.id+1,pair.gbm.finalValue,pair.ou.finalValue]),terminal:[...document.querySelectorAll('#comparison-terminal-body tr')].map(e=>[...e.cells].map(c=>c.textContent))};})()`);
 assert.equal(r.stats.length,13);r.stats.forEach((row,i)=>['gbm','ou'].forEach((kind,j)=>{const value=r.summary[kind][keys[i]];if(value===undefined)assert.equal(row[j+1],'Not applicable');else if(value===null)assert.equal(row[j+1],'Undefined');else near(Number(row[j+1]),value);}));
 assert.equal(r.table.length,5);r.table.forEach((row,i)=>{const m=r.moments[i];[m.time,m.gbm.mean,m.gbm.variance,m.ou.mean,m.ou.variance].forEach((value,j)=>near(Number(row[j]),value));});
 assert.equal(r.observations.length,Math.min(100,r.parameters.steps+1));r.observations.forEach((row,i)=>{assert.equal(Number(row[0]),i);near(Number(row[1]),r.times[i]);if(i===0)assert.equal(row[2],'—');else near(Number(row[2]),r.z[i-1]);near(Number(row[3]),r.first[i]);near(Number(row[4]),r.ou[i]);});
 assert.equal(r.terminal.length,Math.min(50,r.parameters.pathCount));r.terminal.forEach((row,i)=>row.forEach((value,j)=>near(Number(value),r.terminals[i][j])));
 assert.doesNotMatch((await snapshot()).tables.join(' '),/NaN|Infinity/);assert.equal(await text('model-status'),'Valid');}
async function shot(name,id){const dir=process.env.HW10_COMPARISON_SCREENSHOT_DIR;if(!dir)return;await browser.evaluate(`document.getElementById('comparison-${id}').scrollIntoView({block:'center'})`);await mkdir(dir,{recursive:true});const s=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,name+'.png'),Buffer.from(s.data,'base64'));}
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await open();theory=await staticTheory();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});

test('Comparison initial rendering: explicit defaults, no automatic experiment and no invented data',async()=>{
 assert.equal(await browser.evaluate('StochasticProcessesHW10.lastComparisonResult'),null);assert.equal(await text('operation-status'),'Not run');assert.equal(await text('model-status'),'Not run');
 assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),2);assert.equal(await text('statistics-body'),'');
 for(const [key,id]of Object.entries(fields)){const parts=key.split('.'),value=parts.length===1?defaults[key]:defaults[parts[0]][parts[1]];assert.equal(Number(await browser.evaluate(`document.getElementById('comparison-${id}').value`)),value);}
});
test('Run Comparison: default results are computed, statistically distinct and isolated from standalone experiments',async()=>{
 const before=await standalone();await browser.click('comparison-run');await ready();const s=await snapshot();assert.deepEqual(s.parameters,defaults);
 near(s.summary.gbm.mean,128.75202512964628);near(s.summary.gbm.variance,4046.4703860629184);near(s.summary.ou.mean,-0.023312937032503152);near(s.summary.ou.variance,0.3491624666163187);
 near(s.summary.gbm.theoreticalMean,100*Math.exp(.25));near(s.summary.ou.theoreticalVariance,(1-Math.exp(-15))/3);assert.deepEqual(await standalone(),before);await coherent();
});
test('Comparison charts: paired IDs/colors, exact API coordinates, separate linear axes, means and equilibrium',async()=>{
 const s=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastComparisonResult;return{count:Object.keys(Chart.instances).length,charts:['gbm','ou'].map(kind=>{const c=Chart.getChart('comparison-'+kind+'-chart');return{sets:c.data.datasets.map((d,i)=>({label:d.label,role:r.series[kind][i].role,color:d.borderColor,dash:d.borderDash,tension:d.tension,exact:JSON.stringify(d.data)===JSON.stringify(r.series[kind][i].data),n:d.data.length,first:d.data[0]})),scales:[c.options.scales.x.type,c.options.scales.y.type],domain:[c.options.scales.x.min,c.options.scales.x.max],finite:c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))}})};})()`);
 assert.equal(s.count,4);assert.deepEqual(s.charts.map(c=>c.sets.length),[7,8]);
 for(const chart of s.charts){assert.deepEqual(chart.scales,['linear','linear']);assert.deepEqual(chart.domain,[0,5]);assert.equal(chart.finite,true);for(const d of chart.sets){assert.equal(d.exact,true);assert.equal(d.n,501);assert.equal(d.tension,0);}}
 for(let id=0;id<5;id++){assert.equal(s.charts[0].sets[id].color,s.charts[1].sets[id].color);assert.equal(s.charts[0].sets[id].label,'Pair '+(id+1));assert.equal(s.charts[0].sets[id].first.y,100);assert.equal(s.charts[1].sets[id].first.y,5);}
 assert.equal(s.charts[1].sets.at(-1).role,'equilibrium');assert.notDeepEqual(s.charts[1].sets.at(-1).dash,s.charts[1].sets.at(-3).dash);
});
test('Configurations A/B: theta=3 changes only OU, with lower half-life and stationary variance',async()=>{
 const before=await standalone();await browser.evaluate('(()=>{window.comparisonAGBM=JSON.stringify(StochasticProcessesHW10.lastComparisonResult.pairs.map(p=>p.gbm.values));})()');
 await browser.set('comparison-configuration','faster');await browser.click('comparison-load');await ready();const b=await snapshot();assert.equal(b.parameters.ou.meanReversion,3);near(b.summary.ou.stationaryVariance,1/6);near(b.summary.ou.halfLife,Math.LN2/3);near(b.summary.ou.mean,-0.006390066842453233);near(b.summary.ou.theoreticalMean,5*Math.exp(-15));
 assert.equal(await browser.evaluate('JSON.stringify(StochasticProcessesHW10.lastComparisonResult.pairs.map(p=>p.gbm.values))===window.comparisonAGBM'),true);assert.deepEqual(await standalone(),before);await coherent();
 await browser.set('comparison-configuration','default');await browser.click('comparison-load');await ready();assert.deepEqual((await snapshot()).parameters,defaults);
});
test('Custom comparison parameters: negative OU states, shared grid and all results update together',async()=>{
 const before=await standalone();await apply({horizon:2,steps:7,pathCount:12,seed:7,gbm:{initialValue:80,drift:-.02,volatility:.1},ou:{initialValue:-5,meanReversion:.5,equilibrium:-2,volatility:.7}});
 const s=await snapshot();assert.equal(s.parameters.steps,7);assert.equal(s.parameters.ou.initialValue,-5);near(s.summary.gbm.theoreticalMean,80*Math.exp(-.04));near(s.summary.ou.theoreticalMean,-2-3*Math.exp(-1));assert.deepEqual(await standalone(),before);await coherent();
});
test('Comparison deterministic and single-pair cases distinguish zero population variance from Undefined samples',async()=>{
 await apply({...defaults,steps:8,pathCount:3,gbm:{...defaults.gbm,volatility:0},ou:{...defaults.ou,volatility:0}});const s=await snapshot();for(const kind of ['gbm','ou']){assert.equal(s.summary[kind].variance,0);assert.equal(s.summary[kind].theoreticalVariance,0);}assert.match(await text('interpretation'),/grow deterministically/);await coherent();
 await apply({pathCount:1});const one=await snapshot();assert.equal(one.summary.gbm.variance,null);assert.equal(one.summary.ou.standardDeviation,null);await coherent();
});
test('Comparison invalid and numerical errors preserve the complete prior ensemble and both chart instances',async()=>{
 const before=await snapshot(),original=await standalone();
 for(const change of [{horizon:0},{steps:1.5},{pathCount:0},{seed:2**32},{gbm:{initialValue:0}},{gbm:{volatility:-1}},{ou:{meanReversion:0}},{ou:{volatility:-1}}]){
  const p={...before.parameters,...change,gbm:{...before.parameters.gbm,...change.gbm},ou:{...before.parameters.ou,...change.ou}};await set(p);await browser.click('comparison-run');assert.equal(await text('operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);
 }
 await set({...defaults,steps:10000,pathCount:51});await browser.click('comparison-run');assert.equal(await text('operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);
 for(const change of [{gbm:{volatility:5},horizon:100},{gbm:{volatility:1e-18}},{ou:{volatility:1e-200}}]){await set({...defaults,...change,gbm:{...defaults.gbm,...change.gbm},ou:{...defaults.ou,...change.ou}});await browser.click('comparison-run');assert.equal(await text('operation-status'),'Unavailable');assert.deepEqual(await snapshot(),before);}
 assert.deepEqual(await standalone(),original);await coherent();
});
test('Comparison reset and repeated updates restore only comparison defaults with four live charts',async()=>{
 const original=await standalone();for(let i=0;i<2;i++){await browser.click('comparison-reset');await ready();assert.deepEqual((await snapshot()).parameters,defaults);assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),4);await apply({steps:8,pathCount:4,seed:99});}
 assert.deepEqual(await standalone(),original);await coherent();
});
test('Comparison cancellation, edits and reset during work are responsive and atomic',async()=>{
 const before=await snapshot();await set({...defaults,steps:10000,pathCount:50});await browser.evaluate("document.getElementById('comparison-form').requestSubmit()");await browser.waitFor("!document.getElementById('comparison-cancel').disabled");
 assert.equal(await browser.evaluate('new Promise(resolve=>setTimeout(()=>resolve(true),0))'),true);await browser.evaluate("document.getElementById('comparison-cancel').click()");assert.equal(await text('operation-status'),'Cancelled');assert.deepEqual(await snapshot(),before);
 await browser.evaluate("document.getElementById('comparison-form').requestSubmit()");await browser.waitFor("!document.getElementById('comparison-cancel').disabled");await browser.set('comparison-seed','8');assert.equal(await text('operation-status'),'Cancelled');await browser.evaluate('new Promise(resolve=>setTimeout(resolve,30))');assert.deepEqual(await snapshot(),before);
 await browser.evaluate("document.getElementById('comparison-form').requestSubmit()");await browser.waitFor("!document.getElementById('comparison-cancel').disabled");await browser.click('comparison-reset');await ready();assert.deepEqual((await snapshot()).parameters,defaults);
});
test('Concurrent work: cancelling comparison leaves standalone GBM and OU running',async()=>{
 const original=await standalone(),before=await snapshot();for(const kind of ['gbm','ou']){await browser.set(kind+'-steps','10000');await browser.set(kind+'-paths','100');await browser.evaluate(`document.getElementById('${kind}-form').requestSubmit()`);}
 await set({...defaults,steps:10000,pathCount:50});await browser.evaluate("document.getElementById('comparison-form').requestSubmit()");await browser.waitFor("!document.getElementById('comparison-cancel').disabled");await browser.evaluate("document.getElementById('comparison-cancel').click()");
 for(const kind of ['gbm','ou']){assert.equal(await browser.evaluate(`document.getElementById('${kind}-operation-status').textContent`),'Running');await browser.evaluate(`document.getElementById('${kind}-cancel').click()`);}
 assert.deepEqual(await snapshot(),before);
 // Draft form values intentionally remain edited; reset the originals before comparing their complete state.
 for(const kind of ['gbm','ou']){await browser.click(kind+'-reset');await browser.waitFor(`!document.getElementById('${kind}-run').disabled`);}
 const restored=await standalone();for(const kind of ['gbm','ou']){assert.deepEqual(restored[kind].parameters,original[kind].parameters);assert.deepEqual(restored[kind].summary,original[kind].summary);}
});
test('Standalone Run and Reset cannot mutate a completed comparison or its charts',async()=>{
 const before=await snapshot();await browser.set('gbm-steps','8');await browser.set('gbm-paths','3');await browser.click('gbm-run');await browser.set('ou-steps','8');await browser.set('ou-paths','3');await browser.click('ou-run');assert.deepEqual(await snapshot(),before);
 for(const kind of ['gbm','ou']){await browser.click(kind+'-reset');await browser.waitFor(`!document.getElementById('${kind}-run').disabled`);}assert.deepEqual(await snapshot(),before);
});
test('Comparison CDN fallback: actual blocked Chart.js preserves computations and trajectory/moment tables',async()=>{
 await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*chart.umd.min.js*']});await open();assert.equal(await browser.evaluate('typeof Chart'),'undefined');
 const original=await standalone();await apply({...defaults,steps:8,pathCount:4});assert.match(await text('gbm-warning'),/unavailable/);assert.match(await text('ou-warning'),/unavailable/);assert.deepEqual((await snapshot()).charts,[null,null]);await coherent();assert.deepEqual(await standalone(),original);
 await browser.click('comparison-reset');await ready();assert.deepEqual((await snapshot()).parameters,defaults);await coherent();await browser.send('Network.setBlockedURLs',{urls:[]});await open();await browser.click('comparison-run');await ready();assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),4);
});
test('Comparison chart failures clean only owned partial charts and leave all numerical results valid',async()=>{
 const original=await standalone();await browser.evaluate("(()=>{window.ComparisonChart=Chart;window.Chart=class extends Chart{constructor(...args){super(...args);throw Error('Simulated comparison chart failure')}};})()");
 await apply({...defaults,steps:8,pathCount:3});assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),2);assert.match(await text('gbm-warning'),/unavailable/);assert.match(await text('ou-warning'),/unavailable/);await coherent();assert.deepEqual(await standalone(),original);
 await browser.evaluate('(()=>{window.Chart=window.ComparisonChart;})()');await browser.click('comparison-reset');await ready();assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),4);
});
test('Comparison preserves theory/future experiments and supports internal and real Back navigation',async()=>{
 assert.deepEqual(await staticTheory(),theory);assert.equal(await browser.evaluate("['buildMarkovExperiment','buildChebyshevExperiment'].some(k=>typeof StochasticProcessesHW10[k]!=='function')"),false);
 assert.match(await text('interpretation'),/not independent in general/);assert.match(await text('interpretation'),/not interchangeable/);
 await browser.evaluate("document.querySelector('nav a[href=\"#trajectory-comparison\"]').click()");assert.equal(await browser.evaluate('location.hash'),'#trajectory-comparison');
 await browser.evaluate("document.querySelector('header a.homework-button').click()");await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");await open();await apply({...defaults,steps:32,pathCount:8,ou:{...defaults.ou,initialValue:-5,equilibrium:-2}});
});
for(const width of [320,375,768,1024,1440]){
 test(`Comparison responsive: coordinated panels, readable values and preserved errors fit ${width}px`,async()=>{
  await browser.viewport(width);
  for(const params of [{...defaults,steps:32,pathCount:8,ou:{...defaults.ou,initialValue:-5,equilibrium:-2}},{...defaults,pathCount:0},{...defaults,ou:{...defaults.ou,volatility:1e-200}}]){
   await set(params);await browser.click('comparison-run');
   const layout=await browser.evaluate(`(()=>{const visible=e=>e.getBoundingClientRect().width>0,panels=[...document.querySelectorAll('.comparison-panel')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,width:r.width};});return{scroll:document.documentElement.scrollWidth,width:innerWidth,panels,
   overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!e.closest('.accounts-table-wrapper')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1;}).map(e=>e.id||e.tagName),
   canvases:['gbm','ou'].map(k=>{const e=document.getElementById('comparison-'+k+'-chart');return{width:e.getBoundingClientRect().width,parent:e.parentElement.clientWidth};})};})()`);
   assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);assert.ok(layout.canvases.every(c=>c.width<=c.parent+1));
   if(width>=1024){near(layout.panels[0].y,layout.panels[1].y);assert.ok(layout.panels[0].right<=layout.panels[1].x);}else{near(layout.panels[0].x,layout.panels[1].x);assert.ok(layout.panels[0].y<layout.panels[1].y);}
   await coherent();
  }
  await shot('comparison-gbm-'+width,'gbm-chart');await shot('comparison-ou-'+width,'ou-chart');await shot('comparison-statistics-'+width,'statistics-body');await shot('comparison-moments-'+width,'moments-body');
 });
}
