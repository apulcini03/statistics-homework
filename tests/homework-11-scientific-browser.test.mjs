import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startBrowser} from './browser-helper.mjs';
let browser,origin,proofs,baseline;
const names=['processes','reversion','poisson','markov','chebyshev','equality'];
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=3e-10*Math.max(1,Math.abs(y)),`${x} != ${y}`);
const text=name=>browser.evaluate(`document.getElementById('scientific-'+${JSON.stringify(name)}).textContent`);
async function open(){await browser.send('Page.navigate',{url:origin+'/homework-11/'});await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'&&typeof StochasticProcessesHW10!=='undefined'&&StochasticProcessesHW10.lastGBMResult&&StochasticProcessesHW10.lastOUResult&&!document.getElementById('gbm-run').disabled&&!document.getElementById('ou-run').disabled");}
async function states(){return browser.evaluate("Object.fromEntries(['GBM','OU','Comparison','PoissonLimit','Markov','Chebyshev'].map(k=>{const r=StochasticProcessesHW10['last'+k+'Result'];return[k,r?{parameters:r.parameters,summary:r.summary,moments:r.moments,actual:r.actualProbability}:null]}))");}
async function snapshot(){return browser.evaluate(`({result:StochasticProcessesHW10.lastScientificResult,rows:${JSON.stringify(names)}.map(n=>document.getElementById('scientific-'+n+'-body').textContent),observation:document.getElementById('scientific-observations').textContent})`);}
async function run(){await browser.click('scientific-run');assert.equal(await text('operation-status'),'Valid');}
async function coherent(){const r=await browser.evaluate('StochasticProcessesHW10.lastScientificResult');const rows=await browser.evaluate(`Object.fromEntries(${JSON.stringify(names)}.map(n=>[n,[...document.querySelectorAll('#scientific-'+n+'-body tr')].map(tr=>[...tr.cells].map(c=>c.textContent))]))`);
 assert.deepEqual(names.map(n=>rows[n].length),[4,2,6,4,4,2]);
 for(let i=0;i<2;i++){const p=r.processes[i];for(const [j,k]of ['gbm','ou'].entries()){const x=p[k],row=rows.processes[2*i+j];assert.equal(row[1],k.toUpperCase());[x.mean,x.theoreticalMean,x.variance,x.theoreticalVariance].forEach((v,a)=>near(Number(row[a+2]),v));}
 const o=p.ou;[p.parameters.ou.meanReversion,o.halfLife,o.theoreticalMean,o.theoreticalVariance,o.stationaryVariance,o.mean,o.variance].forEach((v,j)=>near(Number(rows.reversion[i][j]),v));}
 r.poisson.rows.forEach((row,i)=>[row.n,row.multinomial.value,row.poissonLimit.value,row.absoluteError.value,row.covariance].forEach((v,j)=>near(Number(rows.poisson[i][j]),v)));
 for(const kind of ['markov','chebyshev'])r.thresholds.forEach((row,i)=>[row.threshold,row[kind].actualProbability,row[kind].rawBound,row[kind].effectiveBound,row[kind].gap].forEach((v,j)=>near(Number(rows[kind][i][j]),v)));
 for(const [i,kind]of ['markov','chebyshev'].entries()){const x=r.equality[kind];[x.actualProbability,x.rawBound,x.effectiveBound].forEach((v,j)=>near(Number(rows.equality[i][j+1]),v));assert.equal(rows.equality[i][4],'Verified');}
 assert.doesNotMatch(Object.values(rows).flat(2).join(' '),/NaN|Infinity|undefined/);return r;
}
async function shot(width,name){const dir=process.env.HW10_SCIENTIFIC_SCREENSHOT_DIR;if(!dir)return;await mkdir(dir,{recursive:true});await browser.evaluate(`document.getElementById(${JSON.stringify(name)}).scrollIntoView({block:'center'})`);const s=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,`${name}-${width}.png`),Buffer.from(s.data,'base64'));}
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await open();proofs=await browser.evaluate("['gbm-proof','ou-proof','joint-limit-proof','markov-proof','chebyshev-proof','continuous-extension'].map(id=>document.getElementById(id).textContent)");});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[]);}});

test('Scientific conclusions are readable before Run, with no automatic scientific simulation or new chart',async()=>{
 assert.equal(await browser.evaluate('StochasticProcessesHW10.lastScientificResult'),null);assert.equal(await text('operation-status'),'Not run');assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),2);
 for(const name of names)assert.equal(await text(name+'-body'),'');
 const titles=await browser.evaluate("[...document.querySelectorAll('section[aria-labelledby=conclusions] h3')].map(e=>e.textContent)");assert.equal(titles.length,4);assert.match(titles[0],/GBM/);assert.match(titles[1],/Poisson/);assert.match(titles[2],/Chebyshev/);assert.match(titles[3],/Limitations/);
});
test('Cancellation before first completion is responsive and publishes no partial tables',async()=>{
 await browser.evaluate("document.getElementById('scientific-run').click()");await browser.waitFor("document.getElementById('scientific-operation-status').textContent==='Running'");await browser.evaluate("document.getElementById('scientific-cancel').click()");assert.equal(await text('operation-status'),'Cancelled');assert.equal(await browser.evaluate('StochasticProcessesHW10.lastScientificResult'),null);for(const n of names)assert.equal(await text(n+'-body'),'');
});
test('Run populates six coherent tables while preserving all six populated original experiments',async()=>{
 await browser.set('comparison-steps','2');await browser.set('comparison-paths','2');await browser.click('comparison-run');await browser.click('limit-run');await browser.click('markov-bound-run');await browser.click('chebyshev-bound-run');const before=await states();assert.ok(Object.values(before).every(Boolean));
 await run();await coherent();assert.deepEqual(await states(),before);baseline=await snapshot();assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),7);
});
test('Displayed seeded moments match independent regression references and theoretical formulas',async()=>{
 const r=(await snapshot()).result,a=r.processes[0],b=r.processes[1];near(a.gbm.mean,128.75202512964626);near(a.gbm.variance,4046.4703860629243);near(a.gbm.theoreticalMean,100*Math.exp(.25));near(a.gbm.theoreticalVariance,10000*Math.exp(.5)*(Math.exp(.2)-1));near(a.ou.mean,-.023312937032503207);near(a.ou.variance,.3491624666163191);near(a.ou.theoreticalMean,5*Math.exp(-7.5));near(b.ou.halfLife,Math.log(2)/3);near(b.ou.stationaryVariance,1/6);
});
test('Finite-n PMF and threshold tables contain analytic API values, not sampled frequencies',async()=>{
 const r=(await snapshot()).result;near(r.poisson.rows[0].multinomial.value,.050625);near(r.poisson.rows[5].poissonLimit.value,9*Math.exp(-5));near(r.poisson.rows[5].covariance,-.006);near(r.thresholds[2].markov.actualProbability,Math.exp(-2));near(r.thresholds[2].chebyshev.actualProbability,Math.exp(-3));assert.equal(r.thresholds[0].chebyshev.rawBound,4);assert.equal(r.thresholds[0].chebyshev.effectiveBound,1);near(r.equality.markov.actualProbability,.25);near(r.equality.chebyshev.rawBound,.25);assert.match(await text('observations'),/decreases at every listed n/);assert.match(await text('observations'),/not a universal monotonicity theorem/);assert.match(await text('observations'),/not Monte Carlo estimates/);
});
test('Cancellation after a complete run preserves all prior results and displayed rows',async()=>{
 const old=await snapshot();await browser.evaluate("document.getElementById('scientific-run').click()");await browser.waitFor("document.getElementById('scientific-operation-status').textContent==='Running'");await browser.evaluate("document.getElementById('scientific-cancel').click()");assert.equal(await text('operation-status'),'Cancelled');assert.deepEqual(await snapshot(),old);
});
test('A scheduler failure preserves the previous complete synthesis and is visibly explained',async()=>{
 const old=await snapshot();await browser.evaluate("(()=>{const original=setTimeout;window.setTimeout=()=>{throw new Error('injected scientific scheduler failure');};document.getElementById('scientific-run').click();window.setTimeout=original;})()");await browser.waitFor("document.getElementById('scientific-operation-status').textContent==='Unavailable'");assert.match(await text('feedback'),/scheduler failure/);assert.deepEqual(await snapshot(),old);
});
test('Reset during work clears only scientific tables and prevents stale completion',async()=>{
 const before=await states();await browser.evaluate("document.getElementById('scientific-run').click()");await browser.waitFor("document.getElementById('scientific-operation-status').textContent==='Running'");await browser.click('scientific-reset');assert.equal(await text('operation-status'),'Not run');assert.equal(await browser.evaluate('StochasticProcessesHW10.lastScientificResult'),null);for(const n of names)assert.equal(await text(n+'-body'),'');assert.deepEqual(await states(),before);
});
test('Repeated scientific runs reproduce results and original edits/resets cannot change fixed comparisons',async()=>{
 await run();assert.deepEqual((await snapshot()).result,baseline.result);const old=await snapshot();await browser.set('markov-bound-rate','2');await browser.click('markov-bound-run');await browser.click('chebyshev-bound-reset');await browser.set('limit-trials','1000');await browser.click('limit-run');assert.deepEqual(await snapshot(),old);await run();assert.deepEqual((await snapshot()).result,baseline.result);await coherent();
});
test('Scientific navigation and all original proofs remain intact after comparisons',async()=>{
 assert.deepEqual(await browser.evaluate("['gbm-proof','ou-proof','joint-limit-proof','markov-proof','chebyshev-proof','continuous-extension'].map(id=>document.getElementById(id).textContent)"),proofs);await browser.evaluate("document.querySelector('nav a[href=\"#conclusions\"]').click()");assert.equal(await browser.evaluate('location.hash'),'#conclusions');
});
for(const width of [320,375,768,1024,1440])test(`Scientific conclusions and six populated tables remain readable at ${width}px`,async()=>{
 await browser.viewport(width);await coherent();const wrapped=await browser.evaluate("[...document.querySelectorAll('#scientific-tables td')].filter(td=>{const r=document.createRange();r.selectNodeContents(td);return [...r.getClientRects()].filter(x=>x.width>0).length!==1||td.scrollWidth>td.clientWidth+1;}).map(td=>td.textContent)");assert.deepEqual(wrapped,[],'Every value remains on one complete line inside its table cell');const layout=await browser.evaluate(`(()=>{const visible=e=>e.getBoundingClientRect().width>0;return{scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!e.closest('.accounts-table-wrapper')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1}).map(e=>e.id||e.tagName)};})()`);assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);
 for(const n of ['conclusions-processes','scientific-processes-body','scientific-reversion-body','scientific-poisson-body','scientific-markov-body','scientific-chebyshev-body','scientific-equality-body','conclusions-limitations'])await shot(width,n);
 // Scrolling is local and preserves access to the rightmost numerical columns.
 const scroll=await browser.evaluate("(()=>{const e=document.getElementById('scientific-processes-body').closest('.accounts-table-wrapper');e.scrollLeft=e.scrollWidth;const result={scroll:e.scrollLeft,width:e.clientWidth,total:e.scrollWidth};e.scrollLeft=0;return result;})()");if(width<=768)assert.ok(scroll.scroll>0);
});
test('Chart.js unavailable: conclusions, all scientific comparisons and reset remain operational',async()=>{
 await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*chart.umd.min.js*']});await open();assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal(await browser.evaluate('StochasticProcessesHW10.lastScientificResult'),null);await run();await coherent();const result=(await snapshot()).result;assert.deepEqual(result,baseline.result);await browser.click('scientific-reset');assert.equal(await browser.evaluate('StochasticProcessesHW10.lastScientificResult'),null);await browser.send('Network.setBlockedURLs',{urls:[]});await open();
});
