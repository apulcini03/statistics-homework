import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startBrowser} from './browser-helper.mjs';
let browser,origin,proofs;
const defaults={lambda1:2,lambda2:3,n:100,count1:1,count2:2},fields={lambda1:'lambda1',lambda2:'lambda2',n:'trials',count1:'count1',count2:'count2'};
const near=(a,b,tol=3e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const text=id=>browser.evaluate(`document.getElementById('limit-'+${JSON.stringify(id)}).textContent`);
async function open(){await browser.send('Page.navigate',{url:origin+'/homework-11/'});await browser.waitFor("location.pathname==='/homework-11/'&&document.readyState==='complete'&&typeof StochasticProcessesHW10!=='undefined'&&StochasticProcessesHW10.lastGBMResult&&StochasticProcessesHW10.lastOUResult&&!document.getElementById('gbm-run').disabled&&!document.getElementById('ou-run').disabled");}
async function set(p){for(const [key,value]of Object.entries(p))await browser.set('limit-'+fields[key],String(value));}
async function apply(p){await set(p);await browser.click('limit-run');assert.equal(await text('operation-status'),'Valid');}
async function otherStates(){return browser.evaluate(`Object.fromEntries(['GBM','OU','Comparison'].map(kind=>{const r=StochasticProcessesHW10['last'+kind+'Result'];return[kind,r?{parameters:r.parameters,summary:r.summary}:null]}))`);}
async function snapshot(){return browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastPoissonLimitResult,c=typeof Chart==='function'?Chart.getChart('limit-chart'):null;return{parameters:r.parameters,summary:r.summary,active:document.getElementById('limit-active').textContent,
 tables:['selected','moments','convergence','joint','marginal'].map(name=>document.getElementById('limit-'+name+'-body').textContent),
 chart:c?{id:c.id,count:Object.keys(Chart.instances).length}:null};})()`);}
async function coherent(){const r=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastPoissonLimitResult;const table=name=>[...document.querySelectorAll('#limit-'+name+'-body tr')].map(e=>[...e.cells].map(c=>c.textContent));return{parameters:r.parameters,summary:r.summary,convergence:r.convergenceRows,joint:r.jointRows,marginal:r.marginal,selected:table('selected'),moments:table('moments'),grid:table('convergence'),pairs:table('joint'),pmf:table('marginal')};})()`);
 const mass=(actual,record)=>{near(Number(actual.split(' ')[0]),record.value);if(record.status==='Underflow')assert.match(actual,/underflow/);else if(record.status==='Impossible')assert.match(actual,/impossible/);else if(record.status==='Subnormal')assert.match(actual,/limited precision/);};
 const s=r.summary.selected,m=r.summary.moments;assert.equal(r.selected.length,9);[s.multinomial,s.marginalProduct,s.poissonLimit,s.absoluteError].forEach((value,i)=>mass(r.selected[i][1],value));
 for(const [i,value]of [[4,s.relativeError],[5,s.ratio]]){if(value===null)assert.equal(r.selected[i][1],i===4?s.relativeErrorStatus:s.ratioStatus);else near(Number(r.selected[i][1]),value);}
 mass(r.selected[6][1],s.finiteFactorizationError);assert.equal(r.moments.length,5);
 const expectedMoments=[[m.means[0],r.parameters.lambda1],[m.means[1],r.parameters.lambda2],[m.variances[0],r.parameters.lambda1],[m.variances[1],r.parameters.lambda2],[m.covariance,0]];
 expectedMoments.forEach((row,i)=>row.forEach((value,j)=>near(Number(r.moments[i][j+1]),value)));
 assert.equal(r.grid.length,r.convergence.length);r.grid.forEach((row,i)=>{const a=r.convergence[i];near(Number(row[0]),a.n);near(Number(row[1]),a.p1);near(Number(row[2]),a.p2);mass(row[3],a.multinomial);mass(row[4],a.poissonLimit);mass(row[5],a.absoluteError);if(a.relativeError===null)assert.equal(row[6],a.relativeErrorStatus);else near(Number(row[6]),a.relativeError);near(Number(row[7]),a.covariance);});
 assert.equal(r.pairs.length,r.joint.length);r.pairs.forEach((row,i)=>{assert.equal(row[0],'('+r.joint[i].counts.join(', ')+')');mass(row[1],r.joint[i].multinomial);mass(row[2],r.joint[i].poissonLimit);mass(row[3],r.joint[i].absoluteError);});
 assert.equal(r.pmf.length,r.marginal.length);r.pmf.forEach((row,i)=>{assert.equal(Number(row[0]),i);mass(row[1],r.marginal[i].binomial);mass(row[2],r.marginal[i].poisson);});
 assert.doesNotMatch((await snapshot()).tables.join(' '),/NaN|Infinity/);assert.equal(await text('model-status'),'Valid');
}
async function shot(name,id){const dir=process.env.HW10_POISSON_LIMIT_SCREENSHOT_DIR;if(!dir)return;await browser.evaluate(`(()=>{const e=document.getElementById('limit-${id}');(e.tagName==='TBODY'?e.closest('table'):e).scrollIntoView({block:e.tagName==='TBODY'?'start':'center'});})()`);await mkdir(dir,{recursive:true});const s=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,name+'.png'),Buffer.from(s.data,'base64'));}
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await open();proofs=await browser.evaluate("Object.fromEntries(['multinomial-definition','rare-event-regime','joint-limit-proof','binomial-marginal'].map(id=>[id,document.getElementById(id).textContent]))");});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});

test('Poisson-limit initial page: defaults, no automatic calculation and untouched stochastic results',async()=>{
 assert.equal(await browser.evaluate('StochasticProcessesHW10.lastPoissonLimitResult'),null);assert.equal(await text('operation-status'),'Not run');assert.equal(await text('selected-body'),'');assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),2);
 for(const [key,id]of Object.entries(fields))assert.equal(Number(await browser.evaluate(`document.getElementById('limit-${id}').value`)),defaults[key]);
});
test('Poisson-limit default Run: exact independent references, computed probabilities and all tables',async()=>{
 const before=await otherStates();await browser.click('limit-run');const s=await snapshot();assert.deepEqual(s.parameters,defaults);near(s.summary.selected.multinomial.value,.060296692866146836);near(s.summary.selected.poissonLimit.value,9*Math.exp(-5));near(s.summary.moments.covariance,-.06);assert.deepEqual(await otherStates(),before);await coherent();
});
test('Poisson-limit chart: two discrete PMFs, integer count labels and actual unnormalized API probabilities',async()=>{
 const r=await browser.evaluate(`(()=>{const r=StochasticProcessesHW10.lastPoissonLimitResult,c=Chart.getChart('limit-chart');return{count:Object.keys(Chart.instances).length,type:c.config.type,x:c.options.scales.x.type,y:c.options.scales.y.type,labels:c.data.labels,sets:c.data.datasets.map(d=>({label:d.label,data:d.data,color:d.backgroundColor})),points:r.marginal,max:r.maximumCount,titles:[c.options.scales.x.title.text,c.options.scales.y.title.text],finite:c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))};})()`);
 assert.equal(r.count,3);assert.equal(r.type,'bar');assert.deepEqual([r.x,r.y],['category','linear']);assert.deepEqual(r.titles,['Event count','Probability']);assert.equal(r.finite,true);assert.notEqual(r.sets[0].color,r.sets[1].color);
 assert.deepEqual(r.labels,Array.from({length:28},(_,i)=>String(i)));r.points.forEach((row,i)=>{near(r.sets[0].data[i],row.binomial.value);near(r.sets[1].data[i],row.poisson.value);});near(r.sets[0].data[0],.98**100);near(r.sets[1].data[0],Math.exp(-2));assert.match(await text('tail-note'),/never renormalized/);
});
test('Poisson-limit n grid preserves fixed lambdas/counts and includes independent reference errors',async()=>{
 const r=await browser.evaluate('StochasticProcessesHW10.lastPoissonLimitResult.convergenceRows.map(row=>({n:row.n,p1:row.p1,p2:row.p2,lambdas:row.lambdas,j:row.counts,mass:row.multinomial.value,cov:row.covariance}))');assert.deepEqual(r.map(row=>row.n),[10,20,50,100,500,1000]);
 r.forEach(row=>{assert.deepEqual(row.lambdas,[2,3]);assert.deepEqual(row.j,[1,2]);near(row.p1,2/row.n);near(row.p2,3/row.n);near(row.cov,-6/row.n);});near(r[0].mass,.050625);near(r.at(-1).mass,.060610803650122443);await coherent();
});
test('Editing lambda1, lambda2 and n regenerates coherent data without conflating the first marginal',async()=>{
 await apply({lambda1:4,lambda2:3,n:100,count1:1,count2:2});const first=await browser.evaluate('Chart.getChart("limit-chart").data.datasets.map(d=>d.data)');
 await apply({lambda2:7});const second=await browser.evaluate('Chart.getChart("limit-chart").data.datasets.map(d=>d.data)');assert.deepEqual(second,first);near((await snapshot()).summary.moments.covariance,-.28);
 await apply({n:1000});const third=await browser.evaluate('Chart.getChart("limit-chart").data.datasets.map(d=>d.data)');assert.notDeepEqual(third[0],first[0]);assert.deepEqual(third[1],first[1]);await coherent();
});
test('Selected counts and grid adaptation: impossible counts are exact zeros and the adjusted grid is explicit',async()=>{
 await apply({lambda1:30,lambda2:40,n:100,count1:100,count2:50});const r=await browser.evaluate('({grid:StochasticProcessesHW10.lastPoissonLimitResult.grid,rows:StochasticProcessesHW10.lastPoissonLimitResult.convergenceRows.map(r=>r.n)})');assert.equal(r.grid.minimum,150);assert.equal(r.grid.adapted,true);assert.equal(r.grid.selectedIncluded,false);assert.ok(r.rows.every(n=>n>=150));assert.match(await text('grid-note'),/omitted/);assert.match(await text('selected-body'),/impossible/);await coherent();
});
test('Residual probability p0=0: zero residual counts remain valid without NaN or fabricated probabilities',async()=>{
 await apply({lambda1:2,lambda2:3,n:5,count1:2,count2:3});const s=await snapshot();near(s.summary.selected.multinomial.value,.3456);assert.equal(s.summary.moments.residualProbability,0);await coherent();
 await apply({count1:1,count2:2});assert.equal((await snapshot()).summary.selected.multinomial.status,'Impossible');await coherent();
});
test('Underflow and subnormal records are explicitly labelled, with Unavailable unreliable ratios',async()=>{
 await apply({lambda1:2,lambda2:3,n:1000,count1:1000,count2:0});let s=await snapshot();assert.equal(s.summary.selected.multinomial.status,'Underflow');assert.ok(Number.isFinite(s.summary.selected.multinomial.logProbability));assert.match(await text('selected-body'),/underflow/);assert.match(await text('selected-body'),/Unavailable/);await coherent();
 await apply({lambda1:1,lambda2:1,n:1000,count1:171,count2:0});s=await snapshot();assert.equal(s.summary.selected.poissonLimit.status,'Subnormal');assert.match(await text('selected-body'),/limited precision/);await coherent();
});
test('Poisson-limit invalid inputs preserve the full previous result, chart and all other states',async()=>{
 const before=await snapshot(),others=await otherStates();for(const extra of [{lambda1:0},{lambda2:0},{lambda1:-1},{lambda1:101},{n:1},{n:1.5},{n:1000000001},{count1:-1},{count2:.5},{count1:1001},{lambda1:''}]){
  await set({...before.parameters,...extra});await browser.click('limit-run');assert.equal(await text('operation-status'),'Invalid');assert.deepEqual(await snapshot(),before);
 }
 assert.deepEqual(await otherStates(),others);await coherent();
});
test('Poisson-limit numerical failure is atomic and does not publish partly calculated tables',async()=>{
 const before=await snapshot(),others=await otherStates();await set(defaults);
 await browser.evaluate('(()=>{window.limitOriginalLog1p=Math.log1p;Math.log1p=()=>NaN;})()');
 try{await browser.click('limit-run');assert.equal(await text('operation-status'),'Unavailable');assert.deepEqual(await snapshot(),before);assert.deepEqual(await otherStates(),others);}
 finally{await browser.evaluate('(()=>{Math.log1p=window.limitOriginalLog1p;delete window.limitOriginalLog1p;})()');}
 await apply(defaults);await coherent();
});
test('Poisson-limit repeated Reset restores only its defaults and owns exactly one chart',async()=>{
 const before=await otherStates();for(let i=0;i<2;i++){await apply({lambda1:.75,lambda2:1.25,n:40,count1:0,count2:2});await browser.click('limit-reset');assert.deepEqual((await snapshot()).parameters,defaults);assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),3);await coherent();}assert.deepEqual(await otherStates(),before);
});
test('Poisson-limit and all three original experiments retain independent result objects and controls',async()=>{
 await browser.click('comparison-run');await browser.waitFor("document.getElementById('comparison-operation-status').textContent==='Valid'&&!document.getElementById('comparison-run').disabled");const before=await otherStates();
 await apply({lambda1:4,lambda2:5,n:1000,count1:3,count2:4});await browser.click('limit-reset');assert.deepEqual(await otherStates(),before);const limit=await snapshot();
 for(const kind of ['gbm','ou']){await browser.click(kind+'-reset');await browser.waitFor(`!document.getElementById('${kind}-run').disabled`);}await browser.click('comparison-reset');await browser.waitFor("document.getElementById('comparison-operation-status').textContent==='Valid'&&!document.getElementById('comparison-run').disabled");assert.deepEqual(await snapshot(),limit);assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),5);
});
test('Probability calculations do not cancel simultaneous stochastic simulations',async()=>{
 for(const kind of ['gbm','ou']){await browser.set(kind+'-steps','10000');await browser.set(kind+'-paths','100');await browser.evaluate(`document.getElementById('${kind}-form').requestSubmit()`);}
 await browser.set('comparison-steps','10000');await browser.set('comparison-paths','50');await browser.evaluate("document.getElementById('comparison-form').requestSubmit()");
 await apply({lambda1:2,lambda2:3,n:1000000000,count1:1,count2:2});near((await snapshot()).summary.selected.multinomial.value,.060641522961448442);
 for(const kind of ['gbm','ou','comparison']){assert.equal(await browser.evaluate(`document.getElementById('${kind}-operation-status').textContent`),'Running');await browser.evaluate(`document.getElementById('${kind}-cancel').click()`);}
 await coherent();
});
test('Poisson-limit CDN fallback keeps probabilities, moments, joint/marginal tables and reset usable',async()=>{
 await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*chart.umd.min.js*']});await open();assert.equal(await browser.evaluate('typeof Chart'),'undefined');const others=await otherStates();await apply(defaults);assert.match(await text('chart-warning'),/unavailable/);assert.equal((await snapshot()).chart,null);await coherent();await browser.click('limit-reset');assert.deepEqual(await otherStates(),others);
 await browser.send('Network.setBlockedURLs',{urls:[]});await open();await apply(defaults);assert.equal((await snapshot()).chart.count,3);
});
test('Poisson-limit chart construction failure cleans its partial instance and preserves original charts',async()=>{
 const others=await otherStates();await browser.evaluate("(()=>{window.limitOriginalChart=Chart;window.Chart=class extends Chart{constructor(...args){super(...args);throw Error('Simulated limit chart failure')}};})()");
 try{await apply({n:1000});assert.match(await text('chart-warning'),/unavailable/);assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),2);assert.deepEqual(await otherStates(),others);await coherent();}
 finally{await browser.evaluate('(()=>{window.Chart=window.limitOriginalChart;delete window.limitOriginalChart;})()');}
 await browser.click('limit-reset');assert.equal((await snapshot()).chart.count,3);
});
test('Poisson-limit preserves the full proof, distinguishes numerical illustration and keeps navigation intact',async()=>{
 assert.deepEqual(await browser.evaluate("Object.fromEntries(['multinomial-definition','rare-event-regime','joint-limit-proof','binomial-marginal'].map(id=>[id,document.getElementById(id).textContent]))"),proofs);
 assert.match(await text('interpretation'),/not from zero covariance alone/);assert.match(await text('interpretation'),/not its proof/);assert.equal(await browser.evaluate("['buildMarkovExperiment','buildChebyshevExperiment'].some(k=>typeof StochasticProcessesHW10[k]!=='function')"),false);
 await browser.evaluate("document.querySelector('nav a[href=\"#poisson-limit\"]').click()");assert.equal(await browser.evaluate('location.hash'),'#poisson-limit');await browser.evaluate("document.querySelector('header a.homework-button').click()");await browser.waitFor("location.pathname==='/index.html'&&document.readyState==='complete'");await open();await apply(defaults);
});
for(const width of [320,375,768,1024,1440]){
 test(`Poisson-limit responsive: discrete chart, fixed-count tables and invalid states fit ${width}px`,async()=>{
  await browser.viewport(width);
  for(const params of [defaults,{...defaults,n:1},{...defaults,lambda2:0}]){
   await set(params);await browser.click('limit-run');const layout=await browser.evaluate(`(()=>{const visible=e=>e.getBoundingClientRect().width>0,e=document.getElementById('limit-chart');return{width:innerWidth,scroll:document.documentElement.scrollWidth,canvas:e.getBoundingClientRect().width,parent:e.parentElement.clientWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>visible(e)&&!e.closest('.accounts-table-wrapper')).filter(e=>{const r=e.getBoundingClientRect();return r.left< -1||r.right>innerWidth+1||e.scrollWidth>e.clientWidth+1;}).map(e=>e.id||e.tagName)};})()`);
   assert.ok(layout.scroll<=width);assert.deepEqual(layout.overflow,[]);assert.ok(layout.canvas<=layout.parent+1);await coherent();
  }
  await shot('limit-chart-'+width,'chart');await shot('limit-selected-'+width,'selected-body');await shot('limit-convergence-'+width,'convergence-body');await shot('limit-moments-'+width,'moments-body');
 });
}
