import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startBrowser} from './browser-helper.mjs';
let browser,origin,proofs;
const id=(kind,name)=>kind+'-bound-'+name;
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=3e-11*Math.max(1,Math.abs(y)),`${x} != ${y}`);
const text=(kind,name)=>browser.evaluate(`document.getElementById(${JSON.stringify(id(kind,name))}).textContent`);
async function open(){await browser.send('Page.navigate',{url:origin+'/homework-11/'});await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'&&typeof StochasticProcessesHW10!=='undefined'&&StochasticProcessesHW10.lastGBMResult&&StochasticProcessesHW10.lastOUResult&&!document.getElementById('gbm-run').disabled&&!document.getElementById('ou-run').disabled");}
async function set(kind,p){for(const [key,value]of Object.entries(p))await browser.set(id(kind,key),String(value));}
async function run(kind,p={}){await set(kind,p);await browser.click(id(kind,'run'));assert.equal(await text(kind,'operation-status'),'Valid');}
async function result(kind){return browser.evaluate(`(()=>{const r=StochasticProcessesHW10.last${kind==='markov'?'Markov':'Chebyshev'}Result;return r?{parameters:r.parameters,moments:r.moments,actual:r.actualProbability,raw:r.rawBound,effective:r.effectiveBound,gap:r.gap,equality:r.rawEquality,diagnostic:r.probabilityDiagnostics.status}:null;})()`);}
async function state(){return browser.evaluate("Object.fromEntries(['GBM','OU','Comparison','PoissonLimit'].map(k=>{const r=StochasticProcessesHW10['last'+k+'Result'];return[k,r?{parameters:r.parameters,summary:r.summary}:null]}))");}
async function coherent(kind){const r=await result(kind),rows=await browser.evaluate(`[...document.querySelectorAll('#${id(kind,'results-body')} tr')].map(e=>[...e.cells].map(c=>c.textContent))`),values=Object.fromEntries(rows);
 near(Number(values['Theoretical mean']),r.moments.mean);near(Number(values['Theoretical variance']),r.moments.variance);near(Number(values['Actual probability']),r.actual);near(Number(values['Raw '+(kind==='markov'?'Markov':'Chebyshev')+' bound']),r.raw);near(Number(values['Effective upper bound']),r.effective);near(Number(values['Effective bound − actual probability']),r.gap);assert.equal(values['Verification status'],'Verified');assert.doesNotMatch(rows.flat().join(' '),/NaN|Infinity/);
 const chart=await browser.evaluate(`(()=>{const c=typeof Chart==='function'?Chart.getChart('${id(kind,'chart')}'):null;return c?{data:c.data.datasets[0].data,min:c.options.scales.y.min,max:c.options.scales.y.max,type:c.config.type,title:c.options.scales.y.title.text}:null;})()`);
 if(chart){assert.deepEqual(chart.data,[r.actual,r.effective]);assert.deepEqual([chart.min,chart.max,chart.type,chart.title],[0,1,'bar','Probability']);}
}
async function shot(kind,width,name){const dir=process.env.HW10_INEQUALITIES_SCREENSHOT_DIR;if(!dir)return;await mkdir(dir,{recursive:true});await browser.evaluate(`document.getElementById('${id(kind,name)}').scrollIntoView({block:'center'})`);const s=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,`${kind}-${name}-${width}.png`),Buffer.from(s.data,'base64'));}
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await open();proofs=await browser.evaluate("['markov-proof','chebyshev-proof','continuous-extension'].map(id=>document.getElementById(id).textContent)");});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[]);}});

test('Inequalities initial defaults: independent unevaluated forms and no automatic new charts',async()=>{
 for(const kind of ['markov','chebyshev']){assert.equal(await result(kind),null);assert.equal(await text(kind,'operation-status'),'Not run');assert.equal(await browser.evaluate(`document.getElementById('${id(kind,'distribution')}').value`),'exponential');assert.equal(await browser.evaluate(`Number(document.getElementById('${id(kind,'threshold')}').value)`),2);}
 assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),2);
});
test('Default Markov actual exp(-2), raw .5 and chart are coherent with the API',async()=>{const before=await state();await run('markov');const r=await result('markov');near(r.actual,Math.exp(-2));near(r.raw,.5);near(r.gap,.5-Math.exp(-2));await coherent('markov');assert.deepEqual(await state(),before);});
test('Default Chebyshev actual exp(-3), raw .25 and chart use exact analytic probabilities',async()=>{await run('chebyshev');const r=await result('chebyshev');near(r.actual,Math.exp(-3));near(r.raw,.25);await coherent('chebyshev');assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),4);});
test('Bernoulli selector exposes p, inclusive Markov boundary and Chebyshev two tails',async()=>{
 await run('markov',{distribution:'bernoulli',probability:.25,threshold:1});near((await result('markov')).actual,.25);assert.equal((await result('markov')).equality,true);
 await run('chebyshev',{distribution:'bernoulli',probability:.5,threshold:.5});near((await result('chebyshev')).actual,1);near((await result('chebyshev')).raw,1);
 for(const kind of ['markov','chebyshev'])await coherent(kind);
});
test('Both equality presets show normalized discrete laws and attain raw bounds',async()=>{
 for(const kind of ['markov','chebyshev']){await browser.click(id(kind,'equality'));const r=await result(kind);assert.equal(r.equality,true);near(r.actual,.25);near(r.raw,.25);assert.match(await text(kind,'support'),/Total probability = 1/);await coherent(kind);}
 near((await result('chebyshev')).moments.mean,-1);
});
test('Raw bound above one stays textual while chart displays only probabilities',async()=>{
 await run('markov',{distribution:'bernoulli',probability:1,threshold:.5});const r=await result('markov');assert.equal(r.raw,2);assert.equal(r.effective,1);assert.equal(r.equality,false);await coherent('markov');assert.match(await text('markov','interpretation'),/Only the effective bound/);
});
test('Zero variance is valid and produces zero tail and bound',async()=>{await run('chebyshev',{distribution:'bernoulli',probability:1,threshold:2});const r=await result('chebyshev');assert.equal(r.moments.variance,0);assert.equal(r.actual,0);assert.equal(r.raw,0);await coherent('chebyshev');});
test('Rate changes and lower exponential tail follow analytical references',async()=>{await run('chebyshev',{distribution:'exponential',rate:2,threshold:.25});near((await result('chebyshev')).actual,1-Math.exp(-.5)+Math.exp(-1.5));await coherent('chebyshev');});
test('Invalid input and numerical error preserve each result and its displayed values',async()=>{
 for(const kind of ['markov','chebyshev']){await browser.click(id(kind,'reset'));const before=await result(kind),table=await text(kind,'results-body');
  for(const params of [{threshold:0},{threshold:-1},{threshold:''},{rate:0,threshold:2},{rate:1,threshold:'1e-400'},{rate:1,threshold:'1e-310'},{threshold:'1e-300'}]){
   if(kind==='markov'&&params.threshold==='1e-300')continue;
   await set(kind,params);await browser.click(id(kind,'run'));assert.match(await text(kind,'operation-status'),/Invalid|Unavailable/);assert.deepEqual(await result(kind),before);assert.equal(await text(kind,'results-body'),table);
  }
  await browser.click(id(kind,'reset'));await coherent(kind);
 }
});
test('Positive tails lost to underflow are explained alongside their logarithms',async()=>{await run('markov',{threshold:1000});assert.equal((await result('markov')).diagnostic,'Underflow');assert.match(await text('markov','results-body'),/Underflow/);assert.match(await text('markov','results-body'),/-1000/);assert.match(await text('markov','interpretation'),/positive tail/);});
test('Repeated runs and resets retain independent state and replace chart instances',async()=>{
 const before=await state();await browser.click(id('chebyshev','equality'));const c=await result('chebyshev');for(let i=0;i<4;i++){await browser.click(id('markov','reset'));await run('markov',{rate:i+1});assert.deepEqual(await result('chebyshev'),c);assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),4);}
 const m=await result('markov');await browser.click(id('chebyshev','reset'));assert.deepEqual(await result('markov'),m);assert.deepEqual(await state(),before);
});
test('Navigation anchors and original mathematical proofs remain intact',async()=>{
 assert.deepEqual(await browser.evaluate("['markov-proof','chebyshev-proof','continuous-extension'].map(id=>document.getElementById(id).textContent)"),proofs);
 for(const kind of ['markov','chebyshev']){await browser.evaluate(`document.querySelector('nav a[href="#${kind}-inequality"]').click()`);assert.equal(await browser.evaluate('location.hash'),'#'+kind+'-inequality');}
});
for(const width of [320,375,768,1024,1440])test(`Inequality forms, results, errors and charts fit ${width}px without global overflow`,async()=>{
 await browser.viewport(width);
 for(const kind of ['markov','chebyshev']){
  await browser.click(id(kind,'reset'));await coherent(kind);await shot(kind,width,'form');await shot(kind,width,'chart');await shot(kind,width,'results-body');
  await browser.click(id(kind,'equality'));await coherent(kind);await set(kind,{threshold:0});await browser.click(id(kind,'run'));assert.equal(await text(kind,'operation-status'),'Invalid');
  const layout=await browser.evaluate(`(()=>{const visible=e=>e.getBoundingClientRect().width>0;return{scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!e.closest('.accounts-table-wrapper')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1}).map(e=>e.id||e.tagName)};})()`);assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);await shot(kind,width,'support');
 }
});
test('Actual Chart.js constructor failure preserves analytic results and destroys partial charts',async()=>{
 await browser.evaluate("(()=>{window.SavedBoundChart=Chart;window.Chart=class extends SavedBoundChart{constructor(...a){super(...a);if(a[0].id.includes('-bound-'))throw new Error('injected bound rendering failure');}};})()");
 await browser.click(id('markov','reset'));assert.equal(await text('markov','operation-status'),'Valid');assert.match(await text('markov','chart-warning'),/unavailable/);assert.equal(await browser.evaluate("SavedBoundChart.getChart('markov-bound-chart')===undefined"),true);await coherent('markov');
 await browser.evaluate('(()=>{window.Chart=SavedBoundChart;})()');await browser.click(id('markov','reset'));await coherent('markov');
});
test('CDN unavailable: both experiments and tables work without charts or unhandled exceptions',async()=>{
 await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*chart.umd.min.js*']});await open();assert.equal(await browser.evaluate('typeof Chart'),'undefined');
 for(const kind of ['markov','chebyshev']){await run(kind);await coherent(kind);assert.match(await text(kind,'chart-warning'),/unavailable/);await browser.click(id(kind,'equality'));await coherent(kind);}
 await browser.send('Network.setBlockedURLs',{urls:[]});await open();for(const kind of ['markov','chebyshev']){await run(kind);await coherent(kind);}
});
