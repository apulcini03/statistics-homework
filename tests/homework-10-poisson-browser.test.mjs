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
const set=async values=>{for(const [key,value]of Object.entries(values))await browser.set('poisson-'+key,value);};
const run=async values=>{await set(values);await browser.click('poisson-run');};
const snapshot=()=>browser.evaluate(`(()=>{const r=PoissonQuadratic.lastResult,c=typeof Chart==='undefined'?null:Chart.getChart('poisson-count-chart'),p=r.paths[0];return{
  parameters:{rate:r.rate,horizon:r.horizon,pathCount:r.pathCount,seed:r.seed},summary:r.summary,totalDraws:r.totalDraws,
  counts:r.paths.map(p=>p.observedCount),first:{n:p.observedCount,times:p.arrivalTimes.slice(0,100),gaps:p.interarrivalTimes.slice(0,100),censoring:p.censoring},
  table:[...document.querySelectorAll('#poisson-events-body tr')].map(r=>[...r.cells].map(c=>c.textContent)),
  active:document.getElementById('poisson-active').textContent,
  outputs:document.getElementById('poisson-statistics').textContent,
  censoring:document.getElementById('poisson-censoring').textContent,
  chart:c?{id:c.id,count:Object.values(Chart.instances).filter(c=>c.canvas.id==='poisson-count-chart').length,sets:c.data.datasets.map(d=>({label:d.label,data:d.data,stepped:d.stepped})),
    axes:[c.scales.x.type,c.scales.y.type],max:c.options.scales.x.max,finite:c.data.datasets.every((_,n)=>c.getDatasetMeta(n).data.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))}:null};})()`);
const defaults={rate:2,horizon:10,pathCount:100,seed:42};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10*Math.max(1,Math.abs(b)),`${a} != ${b}`);
async function coherent(){
  const a=await snapshot(),s=a.summary,p=a.first;
  assert.equal(s.pathCount,a.parameters.pathCount);assert.equal(s.totalEvents,a.counts.reduce((x,y)=>x+y,0));
  assert.equal(a.table.length,Math.min(100,p.n));
  assert.deepEqual(a.table,p.times.map((t,i)=>[String(i+1),String(p.gaps[i]),String(t),String(i+1)]));
  for(const key of ['pathCount','totalEvents','empiricalMean','empiricalVariance','theoreticalMean','theoreticalVariance','meanDifference','varianceDifference']){
    const actual=await text('poisson-stat-'+key);if(s[key]===null)assert.equal(actual,'Undefined');else near(Number(actual),s[key]);
  }
  assert.doesNotMatch(a.outputs,/NaN|Infinity/);assert.match(a.censoring,/right-censored/);
  if(a.chart){
    assert.equal(a.chart.count,1);assert.equal(a.chart.finite,true);assert.deepEqual(a.chart.axes,['linear','linear']);assert.equal(a.chart.max,a.parameters.horizon);
    assert.equal(a.chart.sets.length,Math.min(a.parameters.pathCount,5));
    assert.ok(a.chart.sets.every(d=>d.stepped==='before'));
    assert.equal(await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastResult,c=Chart.getChart('poisson-count-chart');return c.data.datasets.every((d,i)=>
      JSON.stringify(d.data)===JSON.stringify(PoissonQuadratic.buildCountingPoints(r.paths[i])));})()`),true);
  }
  return a;
}

test('HW9 simulation UI: seeded initial result, real table and empirical/theoretical count panel',async()=>{
  await browser.waitFor("typeof Chart==='function'&&!!Chart.getChart('poisson-count-chart')");
  const a=await coherent();assert.deepEqual(a.parameters,defaults);assert.equal(a.summary.totalEvents,1941);near(a.summary.empiricalMean,19.41);
  near(a.summary.empiricalVariance,13.153434343434334);assert.equal(a.summary.theoreticalMean,20);assert.equal(a.summary.theoreticalVariance,20);
  assert.equal(a.first.n,16);near(a.first.times[0],.08502337262701694);assert.notEqual(a.summary.empiricalMean,a.summary.theoreticalMean);
  assert.match(await text('poisson-chart-note'),/first 5 complete paths/);assert.match(await text('poisson-chart-note'),/all 100 paths/);
});
test('HW9 chart geometry: actual Chart.js path is horizontal/vertical with unit jumps at arrival X coordinates',async()=>{
  const geometry=await browser.evaluate(`(()=>{const c=Chart.getChart('poisson-count-chart');return c.data.datasets.map((d,i)=>{
    const m=c.getDatasetMeta(i),operations=[];m.dataset.path({moveTo:(x,y)=>operations.push({x,y}),lineTo:(x,y)=>operations.push({x,y}),closePath:()=>{}});
    const jumps=[];for(let j=1;j<operations.length;j++){
      const p=operations[j-1],q=operations[j];if(p.x!==q.x&&p.y!==q.y)return{diagonal:true};if(p.y!==q.y)jumps.push({x:q.x,dy:q.y-p.y});
    }
    return{diagonal:false,jumps,expected:m.data.slice(1,-1).map(p=>p.x),unit:c.scales.y.getPixelForValue(1)-c.scales.y.getPixelForValue(0)};
  });})()`);
  for(const g of geometry){assert.equal(g.diagonal,false);assert.equal(g.jumps.length,g.expected.length);g.jumps.forEach((p,i)=>{near(p.x,g.expected[i]);near(p.dy,g.unit);});}
});
test('HW9 simulation UI: repeated runs and seed changes replace all results and leave one chart',async()=>{
  const initial=await snapshot();await run(defaults);const repeated=await coherent();
  assert.deepEqual(repeated.summary,initial.summary);assert.deepEqual(repeated.first,initial.first);assert.notEqual(repeated.chart.id,initial.chart.id);
  await run({seed:43});const changed=await coherent();assert.notDeepEqual(changed.first,repeated.first);assert.match(changed.active,/seed 43/);
  await browser.click('poisson-reset');const reset=await coherent();assert.deepEqual(reset.parameters,defaults);assert.deepEqual(reset.summary,initial.summary);assert.deepEqual(reset.first,initial.first);
  assert.deepEqual(await browser.evaluate("Object.fromEntries(['rate','horizon','pathCount','seed'].map(k=>[k,Number(document.getElementById('poisson-'+k).value)]))"),defaults);
});
test('HW9 simulation UI: edits are inert and invalid input preserves the whole previous simulation and chart',async()=>{
  const previous=await snapshot();await set({seed:17});assert.deepEqual(await snapshot(),previous);
  for(const values of [{rate:0},{rate:-1},{rate:'1e309'},{rate:2,horizon:0},{horizon:-1},{horizon:10,pathCount:0},
    {pathCount:5001},{pathCount:1.5},{pathCount:100,seed:-1},{seed:1.5},{seed:4294967296},{seed:''},
    {seed:42,rate:1e6,horizon:1e6,pathCount:1}]){
    await run(values);assert.deepEqual(await snapshot(),previous);assert.match(await text('poisson-feedback'),/previous valid simulation is unchanged/);
  }
  await browser.click('poisson-reset');await coherent();
});
test('HW9 simulation UI: zero events, one event and close arrivals retain count geometry and censoring',async()=>{
  for(const [parameters,expected]of [[{rate:1e-6,horizon:1e-6,pathCount:1,seed:42},0],[{rate:1,horizon:1,pathCount:1,seed:42},1],
    [{rate:1e6,horizon:.00001,pathCount:5,seed:42},null]]){
    await run(parameters);const a=await coherent();if(expected!==null)assert.equal(a.first.n,expected);
    if(a.parameters.pathCount===1)assert.equal(a.summary.empiricalVariance,null);
    assert.deepEqual(a.chart.sets[0].data[0],{x:0,y:0});assert.deepEqual(a.chart.sets[0].data.at(-1),{x:a.parameters.horizon,y:a.first.n});
    assert.ok(a.first.times.every((t,i)=>t>0&&t<=a.parameters.horizon&&(i===0||t>a.first.times[i-1])));
    assert.ok(a.first.censoring.nextArrivalTime>a.parameters.horizon);assert.equal(a.chart.count,1);
  }
});
test('HW9 simulation UI: 5000 paths use every count but display only five full paths',async()=>{
  await run({rate:1,horizon:1,pathCount:5000,seed:42});const a=await coherent();
  assert.equal(a.counts.length,5000);assert.equal(a.chart.sets.length,5);assert.equal(a.summary.pathCount,5000);
  assert.match(await text('poisson-chart-note'),/all 5000 paths/);await browser.click('poisson-reset');
});
test('HW9 simulation UI: long first path retains all events while the table and graph enforce disclosed display limits',async()=>{
  await run({rate:100000,horizon:1,pathCount:1,seed:42});const a=await coherent();
  assert.ok(a.first.n>20000);assert.equal(a.table.length,100);assert.equal(a.chart,null);
  assert.match(await text('poisson-table-note'),/Showing|showing/);assert.match(await text('poisson-chart-warning'),/20000-point chart limit/);
  assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id==='poisson-count-chart').length"),0);
  assert.equal(await browser.evaluate('PoissonQuadratic.lastResult.paths[0].arrivalTimes.length'),a.first.n);
  await browser.click('poisson-reset');assert.equal((await coherent()).chart.count,1);
});
test('HW9 simulation UI: asynchronous edits and reset cancel pending work without stale commits',async()=>{
  await browser.click('poisson-reset');const previous=await snapshot();await set({rate:2,horizon:10,pathCount:5000});
  const responsive=await browser.evaluate(`(async()=>{document.getElementById('poisson-form').requestSubmit();
    const running=document.getElementById('poisson-run').disabled;await new Promise(r=>setTimeout(r,0));
    const input=document.getElementById('poisson-seed');input.value='17';input.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,30));return running&&!document.getElementById('poisson-run').disabled;})()`);
  assert.equal(responsive,true);assert.deepEqual(await snapshot(),previous);
  await browser.evaluate(`(async()=>{document.getElementById('poisson-form').requestSubmit();document.getElementById('poisson-reset').click();await new Promise(r=>setTimeout(r,30));})()`);
  const reset=await coherent();assert.deepEqual(reset.parameters,defaults);assert.deepEqual(reset.summary,previous.summary);
});
test('HW9 chart failure: failed construction cleans registered instances and preserves numeric results',async()=>{
  await browser.evaluate("window.savedPoissonChart=Chart;window.Chart=class extends savedPoissonChart{constructor(...a){super(...a);throw Error('Controlled chart failure');}};void 0");
  await browser.click('poisson-reset');const a=await coherent();assert.equal(a.chart,null);assert.match(await text('poisson-chart-warning'),/Controlled chart failure/);
  assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id==='poisson-count-chart').length"),0);
  await browser.evaluate('window.Chart=window.savedPoissonChart;delete window.savedPoissonChart;void 0');await browser.click('poisson-reset');assert.equal((await coherent()).chart.count,1);
});
test('HW9 CDN fallback: real blocked Chart.js preserves simulation, counts, event table and reset',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');let a=await coherent();assert.equal(a.chart,null);assert.equal(a.summary.totalEvents,1941);
  await run({rate:1,horizon:1,pathCount:10,seed:17});a=await coherent();assert.equal(a.parameters.seed,17);assert.match(await text('poisson-chart-warning'),/Chart.js is unavailable/);
  await browser.click('poisson-reset');assert.equal((await coherent()).summary.totalEvents,1941);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();await browser.waitFor("typeof Chart==='function'&&!!Chart.getChart('poisson-count-chart')");
});
for(const width of [320,768,1440]){
  test(`HW9 simulation UI: controls, real graph, long tables and every state fit ${width}px`,async()=>{
    await browser.viewport(width);
    for(const parameters of [defaults,{rate:1e-6,horizon:1e-6,pathCount:1,seed:42},{rate:100,horizon:10,pathCount:1,seed:42}]){
      await run(parameters);await coherent();
      const layout=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
        overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        hidden:[...document.querySelectorAll('html,body,main,section,table')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.deepEqual(layout,{overflow:false,elements:[],hidden:false});
    }
    await browser.click('poisson-reset');
    if(process.env.HW9_POISSON_SCREENSHOT_DIR){
      const directory=process.env.HW9_POISSON_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
      for(const [name,id]of [['controls','poisson-form'],['chart','poisson-chart-note'],['table','poisson-event-table']]){
        await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);
        const shot=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(directory,`${name}-${width}.png`),Buffer.from(shot.data,'base64'));
      }
    }
  });
}
